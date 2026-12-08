import http from "k6/http";
import { check } from "k6";
import exec from "k6/execution";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  getSyntheticUser,
  trackStatus,
} from "./config.js";

// Seção 7.6 do Plano de Testes: 50 contas de participantes de teste
const TOTAL_USERS = Number(__ENV.TOTAL_USERS || 50);

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  scenarios: {
    seed: {
      executor: "shared-iterations",
      vus: 5,
      iterations: TOTAL_USERS,
      maxDuration: "5m",
    },
  },
  thresholds: {
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  // Critério de Entrada (Seção 7.4): GET /health e GET /api respondendo HTTP 200
  const resHealth = http.get(`${BASE_URL}${ROUTES.health}`, {
    tags: { req_type: "entry_check" },
  });
  const resApi = http.get(`${BASE_URL}${ROUTES.apiRoot}`, {
    tags: { req_type: "entry_check" },
  });

  const okHealth = check(resHealth, {
    "Critério de Entrada: GET /health retorna 200": (r) => r.status === 200,
  });
  const okApi = check(resApi, {
    "Critério de Entrada: GET /api/v1 retorna 200": (r) => r.status === 200,
  });

  if (!okHealth || !okApi) {
    console.warn(
      `[CRITÉRIO DE ENTRADA] /health=${resHealth.status}, /api=${resApi.status} (${resApi.body})`
    );
  }
}

let loggedSampleError = false;

export default function () {
  const index = exec.scenario.iterationInTest + 1;
  const user = getSyntheticUser(index);

  const res = http.post(`${BASE_URL}${ROUTES.register}`, JSON.stringify(user), {
    headers: { "Content-Type": "application/json" },
  });
  trackStatus(res);

  if (![200, 201, 409].includes(res.status) && !loggedSampleError) {
    loggedSampleError = true;
    console.error(
      `[ERRO CADASTRO] HTTP ${res.status} -> ${res.body}`
    );
  }

  check(res, {
    "Participante de teste criado ou já existente (201/200/409)": (r) =>
      [200, 201, 409].includes(r.status),
  });
}
