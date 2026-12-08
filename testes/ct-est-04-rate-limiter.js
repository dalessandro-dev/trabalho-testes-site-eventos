/**
 * CT-EST-04: Estresse Progressivo para Verificação do Rate Limiter
 * Requisitos: RNF-SEG-01
 * Técnica: Análise de Valor Limite (BVA) | Prioridade: Alta
 *
 * Pré-condições:
 *   - Ambiente de homologação ativo com o middleware hono-rate-limiter habilitado
 *
 * Cenário no k6:
 *   - Alvo: GET /api/v1/events com disparos contínuos a partir da mesma origem sem sleep
 *   - Estágios: rampa de 10 até 150 VUs em 1 min
 *
 * Thresholds:
 *   - Requisições dentro do limite retornam HTTP 200
 *   - Ao exceder o limite, retorna HTTP 429 Too Many Requests + cabeçalhos de limite
 *   - Zero ocorrências de erro interno (HTTP 500)
 */
import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  trackStatus,
} from "./config.js";

const metric429 = new Counter("status_429_rate_limit");
let loggedFirst429 = false;

// Tanto HTTP 200 (dentro do limite) quanto HTTP 429 (recusa esperada) são válidos aqui
http.setResponseCallback(http.expectedStatuses(200, 429));

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  scenarios: {
    rate_limit_ramp: {
      executor: "ramping-vus",
      startVUs: 10,
      stages: [{ duration: "1m", target: 150 }],
      gracefulRampDown: "5s",
    },
  },
  thresholds: {
    status_2xx_sucesso: ["count>0"],
    status_429_rate_limit: ["count>0"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

function getHeader(res, candidates) {
  if (!res?.headers) return null;
  const lower = {};
  for (const [k, v] of Object.entries(res.headers)) {
    lower[k.toLowerCase()] = v;
  }
  for (const name of candidates) {
    const val = lower[name.toLowerCase()];
    if (val !== undefined && val !== null && val !== "") return val;
  }
  return null;
}

export default function () {
  // Disparos contínuos sem intervalo (sleep)
  const res = http.get(`${BASE_URL}${ROUTES.eventsList}`, {
    tags: { endpoint: "events_rate_limit" },
  });
  trackStatus(res);

  const limit = getHeader(res, ["RateLimit-Limit", "X-RateLimit-Limit"]);
  const remaining = getHeader(res, ["RateLimit-Remaining", "X-RateLimit-Remaining"]);
  const reset = getHeader(res, ["RateLimit-Reset", "X-RateLimit-Reset", "Retry-After"]);
  const policy = getHeader(res, ["RateLimit-Policy", "X-RateLimit-Policy"]);

  if (res.status === 429) {
    metric429.add(1);
    if (!loggedFirst429) {
      loggedFirst429 = true;
      console.warn(
        `[CT-EST-04 BLOQUEIO 429] Limit=${limit} | Remaining=${remaining} | Reset=${reset}s | Policy=${policy}`
      );
    }
  }

  check(res, {
    "CT-EST-04 retornou HTTP 200 ou 429 (sem 5xx)": (r) =>
      r.status === 200 || r.status === 429,
    "CT-EST-04 cabeçalho RateLimit-Limit presente": () => Boolean(limit),
    "CT-EST-04 cabeçalho RateLimit-Remaining presente": () =>
      remaining !== null && remaining !== undefined,
    "CT-EST-04 zero erro interno (5xx)": (r) => r.status < 500,
  });
}
