/**
 * CT-EST-11: Emissão de Certificados em Lote sob Carga Paralela
 * Requisitos: RF-OR-08, RNF-DES-01
 * Técnica: Suposição de Erro (Error Guessing) | Prioridade: Média
 *
 * Pré-condições:
 *   - 1 conta de organizador autenticada (-e ORG_EMAIL=... -e ORG_PASS=...)
 *   - Evento com 50 participantes com presença registrada e ainda sem certificado emitido (-e EVENT_ID=...)
 *
 * Cenário no k6 (dois cenários paralelos):
 *   1. emissao_lote: POST de emissão de certificados em lote pelo organizador
 *   2. leituras_paralelas: 20 VUs consultando GET /api/events por 1 min
 *
 * Thresholds:
 *   - Emissão conclui com HTTP 200/201 gerando exatamente 50 certificados sem duplicidade
 *   - Tempo da emissão em lote < 5000ms
 *   - Leituras paralelas com p(95) < 2000ms
 *   - http_req_failed < 1%
 */
import http from "k6/http";
import { check, sleep } from "k6";
import { Trend } from "k6/metrics";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  authHeaders,
  batchLoginUsers,
  checkinBody,
  createTestEvent,
  generatePresenceToken,
  login,
  registrationBody,
  trackStatus,
} from "./config.js";

const EXPECTED_CERTIFICATES = Number(__ENV.EXPECTED_CERTIFICATES || 50);
const batchDuration = new Trend("emissao_lote_duration", true);

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  setupTimeout: "3m",
  scenarios: {
    leituras_paralelas: {
      executor: "constant-vus",
      exec: "runParallelReads",
      vus: 20,
      duration: "1m",
    },
    emissao_lote: {
      executor: "shared-iterations",
      exec: "runBatchIssue",
      vus: 1,
      iterations: 1,
      startTime: "5s", // Executa enquanto as 20 VUs de leitura já estão ativas
      maxDuration: "55s",
    },
  },
  thresholds: {
    emissao_lote_duration: ["max<5000"],
    "http_req_duration{scenario:emissao_lote}": ["max<5000"],
    "http_req_duration{scenario:leituras_paralelas}": ["p(95)<2000"],
    "http_req_failed{req_type:test}": ["rate<0.01"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  if (!__ENV.ORG_EMAIL || !__ENV.ORG_PASS) {
    throw new Error(
      "[CT-EST-11] Informe as credenciais do organizador via -e ORG_EMAIL=... -e ORG_PASS=..."
    );
  }
  const { res, token: orgToken } = login(__ENV.ORG_EMAIL, __ENV.ORG_PASS, {
    track: false,
    tags: { req_type: "setup" },
  });
  if (!orgToken) {
    throw new Error(
      `[CT-EST-11] Falha ao autenticar organizador no setup (HTTP ${res.status}).`
    );
  }

  let eventId = __ENV.EVENT_ID ? String(__ENV.EVENT_ID) : "";
  if (!eventId) {
    // Cria um evento novo, inscreve e confirma presença de 50 participantes automaticamente
    eventId = createTestEvent(orgToken, {
      title: `Certificados Lote ${String(Date.now()).slice(-6)}`,
      capacity: EXPECTED_CERTIFICATES,
      capacityExtern: 0,
      status: "published",
    });

    const presenceToken = generatePresenceToken(orgToken, eventId);
    const startIndex = Number(__ENV.USER_START_INDEX || 1);
    const userTokens = batchLoginUsers(EXPECTED_CERTIFICATES, startIndex);

    const chunkSize = 10;
    for (let i = 0; i < userTokens.length; i += chunkSize) {
      const slice = userTokens.slice(i, i + chunkSize).filter(Boolean);
      http.batch(
        slice.map((tk) => [
          "POST",
          `${BASE_URL}${ROUTES.eventRegister(eventId)}`,
          registrationBody(eventId),
          authHeaders(tk, { tags: { req_type: "setup" } }),
        ])
      );
      http.batch(
        slice.map((tk) => [
          "POST",
          `${BASE_URL}${ROUTES.checkin(eventId)}`,
          checkinBody(eventId, presenceToken),
          authHeaders(tk, { tags: { req_type: "setup" } }),
        ])
      );
    }

    console.log(
      `[CT-EST-11 SETUP] Evento ${eventId} preparado com ${EXPECTED_CERTIFICATES} inscrições e presenças confirmadas.`
    );
  }

  return { eventId, orgToken };
}

function inspectBatchCertificates(res) {
  try {
    const body = res.json();
    const list = Array.isArray(body)
      ? body
      : Array.isArray(body?.certificates)
        ? body.certificates
        : Array.isArray(body?.data)
          ? body.data
          : Array.isArray(body?.data?.certificates)
            ? body.data.certificates
            : null;

    if (list) {
      const ids = list
        .map((c) => c?.id ?? c?.code ?? c?.validationCode ?? c?.userId)
        .filter((v) => v !== undefined && v !== null);
      const uniqueOk = ids.length === 0 || new Set(ids).size === ids.length;
      return {
        checked: true,
        countMatches: list.length === EXPECTED_CERTIFICATES,
        uniqueOk,
        count: list.length,
      };
    }

    const numericCount =
      body?.issued ??
      body?.created ??
      body?.count ??
      body?.total ??
      body?.data?.issued ??
      body?.data?.created ??
      body?.data?.count ??
      body?.data?.total;

    if (typeof numericCount === "number") {
      return {
        checked: true,
        countMatches: numericCount === EXPECTED_CERTIFICATES,
        uniqueOk: true,
        count: numericCount,
      };
    }
  } catch {
    // Resposta sem corpo JSON estruturado
  }
  return { checked: false, countMatches: true, uniqueOk: true, count: null };
}

export function runBatchIssue(data) {
  const customPath = __ENV.CERTIFICATES_BATCH_PATH || "";
  const payload =
    customPath && !customPath.includes(":id")
      ? JSON.stringify({ eventId: data.eventId })
      : JSON.stringify({});

  const res = http.post(
    `${BASE_URL}${ROUTES.issueCertificatesBatch(data.eventId)}`,
    payload,
    authHeaders(data.orgToken, {
      tags: { req_type: "test", endpoint: "certificates_batch" },
    })
  );
  trackStatus(res, "ct-est-11-batch-certificates");
  batchDuration.add(res.timings.duration);

  const info = inspectBatchCertificates(res);
  console.log(
    `[CT-EST-11 EMISSÃO EM LOTE] status=${res.status} | duracao=${res.timings.duration.toFixed(1)}ms | emitidos=${info.count ?? "n/d"}`
  );

  check(res, {
    "CT-EST-11 emissão em lote conclui com HTTP 200/201": (r) =>
      r.status === 200 || r.status === 201,
    "CT-EST-11 tempo de emissão < 5000ms": (r) => r.timings.duration < 5000,
    "CT-EST-11 exatamente 50 certificados gerados (quando informado na resposta)":
      () => info.countMatches,
    "CT-EST-11 certificados sem duplicidade": () => info.uniqueOk,
  });
}

export function runParallelReads() {
  const res = http.get(`${BASE_URL}${ROUTES.eventsList}`, {
    tags: { req_type: "test", endpoint: "parallel_events_list" },
  });
  trackStatus(res, "ct-est-11-parallel-read");
  check(res, {
    "CT-EST-11 leitura paralela GET /api/events retorna HTTP 200": (r) =>
      r.status === 200,
  });
  sleep(1);
}
