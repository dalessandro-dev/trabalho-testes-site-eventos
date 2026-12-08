/**
 * CT-EST-10: Auto Check-in Duplicado sob Concorrência
 * Requisitos: RF-PA-05
 * Técnica: Suposição de Erro (Error Guessing) | Prioridade: Baixa
 *
 * Pré-condições:
 *   - 1 participante inscrito no evento publicado (ainda sem presença registrada)
 *   - Token de presença vigente (-e CHECKIN_TOKEN=... -e EVENT_ID=...)
 *
 * Cenário no k6:
 *   - Alvo: endpoint de auto check-in por QR Code/token
 *   - Estágios: 10 VUs com o mesmo usuário enviando o mesmo token simultaneamente (1 iteração cada)
 *
 * Thresholds:
 *   - Apenas 1 requisição confirma a presença (HTTP 200)
 *   - As demais 9 são recusadas (HTTP 400/409), conforme regra do RF-PA-05
 *   - Zero erros HTTP 500
 */
import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  authHeaders,
  checkinBody,
  createTestEvent,
  discoverEventId,
  generatePresenceToken,
  getSyntheticUser,
  login,
  registrationBody,
  trackStatus,
} from "./config.js";

const dupCheckinAccepted = new Counter("checkin_duplicado_aceitos");
const dupCheckinRejected = new Counter("checkin_duplicado_recusados");

const checkinDuplicateExpected = http.expectedStatuses(200, 201, 400, 409);

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  scenarios: {
    checkin_duplicado: {
      executor: "per-vu-iterations",
      vus: 10,
      iterations: 1,
      maxDuration: "30s",
    },
  },
  thresholds: {
    checkin_duplicado_aceitos: ["count==1"],
    checkin_duplicado_recusados: ["count==9"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  const fallbackUser = getSyntheticUser(Number(__ENV.USER_INDEX || 1));
  const email = __ENV.PART_EMAIL || fallbackUser.email;
  const pass = __ENV.PART_PASS || fallbackUser.password;

  const { res, token } = login(email, pass, {
    track: false,
    tags: { req_type: "setup" },
  });
  if (!token) {
    throw new Error(
      `[CT-EST-10] Falha ao autenticar participante ${email} no setup (HTTP ${res.status}).`
    );
  }

  let eventId = __ENV.EVENT_ID ? String(__ENV.EVENT_ID) : "";
  let checkinToken = __ENV.CHECKIN_TOKEN || "";

  if ((!eventId || !checkinToken) && __ENV.ORG_EMAIL && __ENV.ORG_PASS) {
    const orgAuth = login(__ENV.ORG_EMAIL, __ENV.ORG_PASS, {
      track: false,
      tags: { req_type: "setup" },
    });
    if (!orgAuth.token) {
      throw new Error(
        `[CT-EST-10] Falha ao autenticar organizador ${__ENV.ORG_EMAIL} (HTTP ${orgAuth.res.status}).`
      );
    }

    if (!eventId) {
      eventId = createTestEvent(orgAuth.token, {
        title: `Checkin Duplicado ${String(Date.now()).slice(-6)}`,
        capacity: 30,
        capacityExtern: 0,
      });

      http.post(
        `${BASE_URL}${ROUTES.eventRegister(eventId)}`,
        registrationBody(eventId),
        authHeaders(token, { tags: { req_type: "setup" } })
      );
    }

    if (!checkinToken) {
      checkinToken = generatePresenceToken(orgAuth.token, eventId);
    }
  } else if (!eventId) {
    eventId = discoverEventId("EVENT_ID");
  }

  if (!checkinToken) {
    throw new Error(
      "[CT-EST-10] Informe -e CHECKIN_TOKEN=<token> ou -e ORG_EMAIL=... -e ORG_PASS=... para preparar automaticamente."
    );
  }

  return { eventId, checkinToken, token };
}

export default function (data) {
  const res = http.post(
    `${BASE_URL}${ROUTES.checkin(data.eventId)}`,
    checkinBody(data.eventId, data.checkinToken),
    authHeaders(data.token, {
      tags: { req_type: "duplicate_checkin" },
      responseCallback: checkinDuplicateExpected,
    })
  );
  trackStatus(res, "ct-est-10-duplicate-checkin");

  if (res.status === 200 || res.status === 201) {
    dupCheckinAccepted.add(1);
  } else if (res.status === 400 || res.status === 409) {
    dupCheckinRejected.add(1);
  }

  check(res, {
    "CT-EST-10 resposta controlada (200 confirmado ou 400/409 duplicado)": (
      r
    ) => [200, 201, 400, 409].includes(r.status),
    "CT-EST-10 zero erro interno (5xx)": (r) => r.status < 500,
  });
}
