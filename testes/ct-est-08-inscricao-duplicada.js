/**
 * CT-EST-08: Tentativa Simultânea de Inscrição Duplicada pelo Mesmo Usuário
 * Requisitos: RF-PA-03
 * Técnica: Suposição de Erro (Error Guessing) | Prioridade: Média
 *
 * Pré-condições:
 *   - 1 participante autenticado ainda não inscrito no evento alvo
 *   - 1 evento publicado com inscrições abertas (-e EVENT_ID=...)
 *
 * Cenário no k6:
 *   - Alvo: endpoint de inscrição em evento
 *   - Estágios: 10 VUs usando o mesmo token de usuário disparando simultaneamente (1 iteração cada)
 *
 * Thresholds:
 *   - Apenas 1 requisição aceita (HTTP 201/200)
 *   - As demais 9 recusadas de forma controlada (HTTP 409/400)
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
  createTestEvent,
  discoverEventId,
  getSyntheticUser,
  login,
  registrationBody,
  trackStatus,
} from "./config.js";

const dupAccepted = new Counter("duplicidade_aceitas");
const dupRejected = new Counter("duplicidade_recusadas");

const duplicateExpected = http.expectedStatuses(200, 201, 400, 409);

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  scenarios: {
    inscricao_duplicada: {
      executor: "per-vu-iterations",
      vus: 10,
      iterations: 1,
      maxDuration: "30s",
    },
  },
  thresholds: {
    duplicidade_aceitas: ["count==1"],
    duplicidade_recusadas: ["count==9"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  let eventId = __ENV.EVENT_ID ? String(__ENV.EVENT_ID) : "";
  if (!eventId && __ENV.ORG_EMAIL && __ENV.ORG_PASS) {
    const orgAuth = login(__ENV.ORG_EMAIL, __ENV.ORG_PASS, {
      track: false,
      tags: { req_type: "setup" },
    });
    if (!orgAuth.token) {
      throw new Error(
        `[CT-EST-08] Falha ao autenticar organizador ${__ENV.ORG_EMAIL} (HTTP ${orgAuth.res.status}).`
      );
    }
    eventId = createTestEvent(orgAuth.token, {
      title: `Duplicidade ${String(Date.now()).slice(-6)}`,
      capacity: 30,
      capacityExtern: 0,
    });
  } else if (!eventId) {
    eventId = discoverEventId("EVENT_ID");
  }

  const fallbackUser = getSyntheticUser(Number(__ENV.USER_INDEX || 1));
  const email = __ENV.PART_EMAIL || fallbackUser.email;
  const pass = __ENV.PART_PASS || fallbackUser.password;

  const { res, token } = login(email, pass, {
    track: false,
    tags: { req_type: "setup" },
  });
  if (!token) {
    throw new Error(
      `[CT-EST-08] Falha ao autenticar participante ${email} no setup (HTTP ${res.status}).`
    );
  }
  return { eventId, token };
}

export default function (data) {
  const res = http.post(
    `${BASE_URL}${ROUTES.eventRegister(data.eventId)}`,
    registrationBody(data.eventId),
    authHeaders(data.token, {
      tags: { req_type: "duplicate_registration" },
      responseCallback: duplicateExpected,
    })
  );
  trackStatus(res, "ct-est-08-duplicate-registration");

  if (res.status === 200 || res.status === 201) {
    dupAccepted.add(1);
  } else if (res.status === 400 || res.status === 409) {
    dupRejected.add(1);
  }

  check(res, {
    "CT-EST-08 resposta controlada (200/201 ou 400/409)": (r) =>
      [200, 201, 400, 409].includes(r.status),
    "CT-EST-08 zero erro interno (5xx)": (r) => r.status < 500,
  });
}
