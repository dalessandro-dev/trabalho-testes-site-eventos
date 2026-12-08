/**
 * CT-EST-07: Inscrição Simultânea em Evento Publicado (Concorrência de Vagas)
 * Requisitos: RF-PA-03, RNF-DES-01
 * Técnica: Suposição de Erro (Error Guessing) | Prioridade: Alta
 *
 * Pré-condições:
 *   - 50 participantes autenticados (tokens JWT válidos)
 *   - 1 evento publicado com inscrições abertas e capacidade limitada a 30 vagas (-e EVENT_ID=...)
 *
 * Cenário no k6:
 *   - Alvo: endpoint de inscrição em evento (POST /api/events/:id/registrations ou override)
 *   - Estágios: 50 VUs disparando 1 requisição simultânea cada (per-vu-iterations, 1 iteração por VU)
 *
 * Thresholds:
 *   - Exatamente 30 inscrições confirmadas (HTTP 201/200)
 *   - Exatamente 20 recusadas de forma controlada por falta de vagas (HTTP 400/409)
 *   - Zero erros HTTP 500
 *   - http_req_duration p(95) < 3000ms
 */
import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  authHeaders,
  batchLoginUsers,
  createTestEvent,
  discoverEventId,
  login,
  registrationBody,
  trackStatus,
} from "./config.js";

const TOTAL_VUS = 50;
const MAX_SEATS = Number(__ENV.MAX_SEATS || 30);
const EXPECTED_REJECTED = TOTAL_VUS - MAX_SEATS;

const confirmed = new Counter("inscricoes_confirmadas");
const rejectedSeats = new Counter("inscricoes_recusadas_vagas");

const registrationExpected = http.expectedStatuses(200, 201, 400, 409);

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  setupTimeout: "3m",
  scenarios: {
    concorrencia_vagas: {
      executor: "per-vu-iterations",
      vus: TOTAL_VUS,
      iterations: 1,
      maxDuration: "1m",
    },
  },
  thresholds: {
    inscricoes_confirmadas: [`count==${MAX_SEATS}`],
    inscricoes_recusadas_vagas: [`count==${EXPECTED_REJECTED}`],
    "http_req_duration{req_type:registration}": ["p(95)<3000"],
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
        `[CT-EST-07] Falha ao autenticar organizador ${__ENV.ORG_EMAIL} (HTTP ${orgAuth.res.status}).`
      );
    }
    eventId = createTestEvent(orgAuth.token, {
      title: `Disputa ${MAX_SEATS} Vagas ${String(Date.now()).slice(-6)}`,
      capacity: MAX_SEATS,
      capacityExtern: 0,
    });
  } else if (!eventId) {
    eventId = discoverEventId("EVENT_ID");
  }

  const startIndex = Number(__ENV.USER_START_INDEX || 1);
  const tokens = batchLoginUsers(TOTAL_VUS, startIndex);
  return { eventId, tokens };
}

export default function (data) {
  const token = data.tokens[__VU - 1];
  if (!token) {
    console.error(`[CT-EST-07] VU=${__VU} sem token JWT no setup.`);
    return;
  }

  const res = http.post(
    `${BASE_URL}${ROUTES.eventRegister(data.eventId)}`,
    registrationBody(data.eventId),
    authHeaders(token, {
      tags: { req_type: "registration" },
      responseCallback: registrationExpected,
    })
  );
  trackStatus(res, "ct-est-07-registration");

  if (res.status === 200 || res.status === 201) {
    confirmed.add(1);
  } else if (res.status === 400 || res.status === 409) {
    rejectedSeats.add(1);
  }

  check(res, {
    "CT-EST-07 resposta controlada (200/201 confirmada ou 400/409 sem vagas)": (
      r
    ) => [200, 201, 400, 409].includes(r.status),
    "CT-EST-07 zero erro interno (5xx)": (r) => r.status < 500,
  });
}
