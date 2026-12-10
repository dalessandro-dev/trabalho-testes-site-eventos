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
