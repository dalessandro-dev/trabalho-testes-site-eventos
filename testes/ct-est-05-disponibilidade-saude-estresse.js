/**
 * CT-EST-05: Disponibilidade dos Endpoints de Saúde Durante e Após Estresse
 * Requisitos: RNF-DIS-01
 * Técnica: Suposição de Erro (Error Guessing) | Prioridade: Alta
 *
 * Pré-condições:
 *   - Ambiente de homologação ativo
 *
 * Cenário no k6 (dois cenários paralelos):
 *   1. estresse: GET /api/events com 200 VUs por 2 min
 *   2. monitoramento_saude: GET /health e GET /api com 1 VU a cada 10s durante os 2 min
 *      de estresse e por mais 1 min após o término (total 3 min)
 *
 * Thresholds:
 *   - GET /health retorna HTTP 200 (status: healthy) e GET /api retorna HTTP 200
 *   - Disponibilidade de 100% no cenário de monitoramento (http_req_failed == 0)
 *   - Tempo de resposta p(95) < 1000ms no monitoramento
 */
import http from "k6/http";
import { check, sleep } from "k6";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  trackStatus,
} from "./config.js";

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  scenarios: {
    estresse: {
      executor: "constant-vus",
      exec: "runStress",
      vus: 200,
      duration: "2m",
    },
    monitoramento_saude: {
      executor: "constant-vus",
      exec: "monitorHealth",
      vus: 1,
      duration: "3m", // 2 min durante o estresse + 1 min após o término
    },
  },
  thresholds: {
    "http_req_failed{scenario:monitoramento_saude}": ["rate==0"],
    "http_req_duration{scenario:monitoramento_saude}": ["p(95)<1000"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function runStress() {
  const res = http.get(`${BASE_URL}${ROUTES.eventsList}`, {
    tags: { endpoint: "stress_events" },
  });
  trackStatus(res, "ct-est-05-stress");
  check(res, {
    "CT-EST-05 carga de estresse sem erro 5xx": (r) => r.status < 500,
  });
  sleep(0.5);
}

export function monitorHealth() {
  const resHealth = http.get(`${BASE_URL}${ROUTES.health}`, {
    tags: { endpoint: "health" },
  });
  trackStatus(resHealth, "ct-est-05-health");

  let isHealthy = false;
  let hasHealthTimestamp = false;
  try {
    const body = resHealth.json();
    isHealthy = String(body?.status || "").toLowerCase() === "healthy";
    hasHealthTimestamp = Boolean(body?.timestamp);
  } catch {
    isHealthy = Boolean(
      resHealth.body && resHealth.body.toLowerCase().includes("healthy"),
    );
  }

  check(resHealth, {
    "CT-EST-05 GET /health retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-05 GET /health indica status healthy": () => isHealthy,
    "CT-EST-05 GET /health retorna timestamp": () => hasHealthTimestamp,
  });

  const resApi = http.get(`${BASE_URL}${ROUTES.apiRoot}`, {
    tags: { endpoint: "api_root" },
  });
  trackStatus(resApi, "ct-est-05-api");

  let hasApiMeta = false;
  try {
    const apiBody = resApi.json();
    hasApiMeta = Boolean(
      apiBody?.message && apiBody?.status && apiBody?.timestamp,
    );
  } catch {
    hasApiMeta = false;
  }

  check(resApi, {
    "CT-EST-05 GET /api retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-05 GET /api retorna message, status e timestamp": () => hasApiMeta,
  });

  sleep(10);
}
