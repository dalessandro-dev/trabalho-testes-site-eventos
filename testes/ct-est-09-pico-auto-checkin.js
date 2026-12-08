/**
 * CT-EST-09: Pico de Auto Check-in Simultâneo via Token / QR Code
 * Requisitos: RF-PA-05, RNF-DES-01
 * Técnica: Suposição de Erro (Error Guessing) | Prioridade: Alta
 *
 * Pré-condições:
 *   - 50 participantes previamente inscritos no evento publicado (sem presença registrada)
 *   - Token de presença vigente gerado pelo organizador (-e CHECKIN_TOKEN=... -e EVENT_ID=...)
 *
 * Cenário no k6:
 *   - Alvo: endpoint de auto check-in por QR Code/token
 *   - Estágios: rampa rápida de 0 para 50 VUs em 10s; cada VU envia o check-in com o token vigente
 *
 * Thresholds:
 *   - Todos os 50 participantes têm a presença registrada com sucesso (HTTP 200)
 *   - http_req_duration p(95) < 2500ms
 *   - http_req_failed < 1%
 */
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  authHeaders,
  batchLoginUsers,
  checkinBody,
  createTestEvent,
  discoverEventId,
  generatePresenceToken,
  login,
  registrationBody,
  trackStatus,
} from "./config.js";

const TOTAL_PARTICIPANTS = 50;
const checkinSuccess = new Counter("checkin_sucesso");

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  setupTimeout: "3m",
  scenarios: {
    pico_checkin: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "10s", target: TOTAL_PARTICIPANTS },
        { duration: "3s", target: TOTAL_PARTICIPANTS },
      ],
      gracefulRampDown: "10s",
      gracefulStop: "15s",
    },
  },
  thresholds: {
    checkin_sucesso: [`count==${TOTAL_PARTICIPANTS}`],
    "http_req_duration{req_type:checkin}": ["p(95)<2500"],
    "http_req_failed{req_type:checkin}": ["rate<0.01"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  const startIndex = Number(__ENV.USER_START_INDEX || 1);
  const tokens = batchLoginUsers(TOTAL_PARTICIPANTS, startIndex);

  let eventId = __ENV.EVENT_ID ? String(__ENV.EVENT_ID) : "";
  let checkinToken = __ENV.CHECKIN_TOKEN || "";

  if ((!eventId || !checkinToken) && __ENV.ORG_EMAIL && __ENV.ORG_PASS) {
    const orgAuth = login(__ENV.ORG_EMAIL, __ENV.ORG_PASS, {
      track: false,
      tags: { req_type: "setup" },
    });
    if (!orgAuth.token) {
      throw new Error(
        `[CT-EST-09] Falha ao autenticar organizador ${__ENV.ORG_EMAIL} (HTTP ${orgAuth.res.status}).`
      );
    }

    if (!eventId) {
      eventId = createTestEvent(orgAuth.token, {
        title: `Pico Checkin 50 ${String(Date.now()).slice(-6)}`,
        capacity: TOTAL_PARTICIPANTS,
        capacityExtern: 0,
      });

      const chunkSize = 10;
      for (let i = 0; i < tokens.length; i += chunkSize) {
        const slice = tokens.slice(i, i + chunkSize).filter(Boolean);
        http.batch(
          slice.map((tk) => [
            "POST",
            `${BASE_URL}${ROUTES.eventRegister(eventId)}`,
            registrationBody(eventId),
            authHeaders(tk, { tags: { req_type: "setup" } }),
          ])
        );
      }
    }

    if (!checkinToken) {
      checkinToken = generatePresenceToken(orgAuth.token, eventId);
    }
  } else if (!eventId) {
    eventId = discoverEventId("EVENT_ID");
  }

  if (!checkinToken) {
    throw new Error(
      "[CT-EST-09] Informe -e CHECKIN_TOKEN=<token> ou -e ORG_EMAIL=... -e ORG_PASS=... para preparar automaticamente."
    );
  }

  return { eventId, checkinToken, tokens };
}

// Estado por VU: garante que cada um dos 50 participantes envie exatamente 1 check-in durante a rampa
let alreadySent = false;

export default function (data) {
  if (alreadySent) {
    sleep(1);
    return;
  }
  alreadySent = true;

  const userToken = data.tokens[__VU - 1];
  if (!userToken) {
    console.error(`[CT-EST-09] VU=${__VU} sem token JWT no setup.`);
    return;
  }

  const res = http.post(
    `${BASE_URL}${ROUTES.checkin(data.eventId)}`,
    checkinBody(data.eventId, data.checkinToken),
    authHeaders(userToken, { tags: { req_type: "checkin" } })
  );
  trackStatus(res, "ct-est-09-checkin");

  if (res.status === 200 || res.status === 201) {
    checkinSuccess.add(1);
  }

  check(res, {
    "CT-EST-09 presença registrada com sucesso (HTTP 200)": (r) =>
      r.status === 200 || r.status === 201,
    "CT-EST-09 zero erro interno (5xx)": (r) => r.status < 500,
  });
}
