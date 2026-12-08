/**
 * CT-EST-06: Pico Simultâneo de Autenticação (Login)
 * Requisitos: RNF-DES-01, RF-PA-01
 * Técnica: Suposição de Erro (Error Guessing) | Prioridade: Alta
 *
 * Pré-condições:
 *   - Lista de 50 usuários participantes ativos (e-mail e senha válidos) cadastrados em homologação
 *
 * Cenário no k6:
 *   - Alvo: POST /api/auth/login (cada VU utiliza uma credencial válida)
 *   - Estágios: 0 -> 50 VUs (15s) | 50 VUs (1m) | 50 -> 0 VUs (15s)
 *
 * Thresholds:
 *   - HTTP 200 com geração de token JWT e definição do cookie access_token
 *   - http_req_duration p(95) < 3000ms (considerando custo de hash da senha)
 *   - http_req_failed < 1%
 */
import { check, sleep } from "k6";
import {
  SUMMARY_TREND_STATS,
  getSyntheticUser,
  login,
} from "./config.js";

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  stages: [
    { duration: "15s", target: 50 },
    { duration: "1m", target: 50 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    http_req_duration: ["p(95)<3000"],
    http_req_failed: ["rate<0.01"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export default function () {
  // Cada VU (1..50) utiliza uma credencial válida distinta da massa de 50 participantes
  const userIndex = ((__VU - 1) % 50) + 1;
  const synthetic = getSyntheticUser(userIndex);
  const email = __ENV.USE_SINGLE_USER === "true" && __ENV.PART_EMAIL
    ? __ENV.PART_EMAIL
    : synthetic.email;
  const pass = __ENV.USE_SINGLE_USER === "true" && __ENV.PART_PASS
    ? __ENV.PART_PASS
    : synthetic.password;

  const { res, token, hasCookie } = login(email, pass, {
    context: "ct-est-06-login",
    tags: { endpoint: "auth_login" },
  });

  check(res, {
    "CT-EST-06 login retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-06 token JWT gerado": () => Boolean(token),
    "CT-EST-06 cookie access_token definido": () => hasCookie,
  });

  sleep(1);
}
