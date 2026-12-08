/**
 * CT-EST-03: Validação Pública de Certificados sob Carga Moderada
 * Requisitos: RNF-DES-01, RF-VI-02
 * Técnica: Particionamento de Equivalência (EP) | Prioridade: Média
 *
 * Pré-condições:
 *   - Pelo menos 1 certificado válido previamente emitido e seu código em mãos (-e CERT_CODE=...)
 *
 * Cenário no k6:
 *   - Alvo: GET /api/certificates/validate/:codigo
 *   - Estágios: 0 -> 30 VUs (30s) | 30 VUs (2m) | 30 -> 0 VUs (30s)
 *
 * Thresholds:
 *   - HTTP 200 contendo título do evento, carga horária e data de emissão
 *   - http_req_duration p(95) < 1500ms
 *   - http_req_failed < 1%
 */
import http from "k6/http";
import { check, sleep } from "k6";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  trackStatus,
} from "./config.js";

const CERT_CODE = __ENV.CERT_CODE || "";

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  stages: [
    { duration: "30s", target: 30 },
    { duration: "2m", target: 30 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_duration: ["p(95)<1500"],
    http_req_failed: ["rate<0.01"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  if (!CERT_CODE) {
    throw new Error(
      "[CT-EST-03] Informe um código de certificado válido via -e CERT_CODE=<codigo>."
    );
  }
  return { certCode: CERT_CODE };
}

function pickCertData(res) {
  try {
    const json = res.json();
    return json?.data || json?.certificate || json || {};
  } catch {
    return {};
  }
}

export default function (data) {
  const res = http.get(`${BASE_URL}${ROUTES.validateCert(data.certCode)}`, {
    tags: { endpoint: "certificate_validate" },
  });
  trackStatus(res, "ct-est-03-validate-cert");

  const payload = pickCertData(res);
  const hasEventTitle = Boolean(
    payload?.event?.title ||
      payload?.event?.titulo ||
      payload?.eventTitle ||
      payload?.event_title ||
      payload?.tituloEvento ||
      payload?.title
  );
  const hasWorkload =
    (payload?.workload ??
      payload?.workloadHours ??
      payload?.workload_hours ??
      payload?.cargaHoraria ??
      payload?.carga_horaria ??
      payload?.hours ??
      payload?.event?.workload ??
      payload?.event?.workloadHours ??
      payload?.event?.cargaHoraria) !== undefined;
  const hasIssuedAt = Boolean(
    payload?.issuedAt ||
      payload?.issued_at ||
      payload?.dataEmissao ||
      payload?.data_emissao ||
      payload?.createdAt ||
      payload?.created_at
  );

  check(res, {
    "CT-EST-03 validação retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-03 resposta contém título do evento": () => hasEventTitle,
    "CT-EST-03 resposta contém carga horária": () => hasWorkload,
    "CT-EST-03 resposta contém data de emissão": () => hasIssuedAt,
  });

  sleep(1);
}
