/**
 * CT-EST-12: Consulta de Relatórios Administrativos sob Carga Concorrente
 * Requisitos: RF-AD-03, RNF-DES-01
 * Técnica: Suposição de Erro (Error Guessing) | Prioridade: Média
 *
 * Pré-condições:
 *   - 1 conta de administrador autenticada (-e ADMIN_EMAIL=... -e ADMIN_PASS=...)
 *   - Base populada com eventos, subeventos, inscrições e certificados
 *
 * Cenário no k6:
 *   - Alvo: endpoints de relatório administrativo (GET /api/reports — resumo e métricas por evento)
 *   - Estágios: 0 -> 20 VUs (30s) | 20 VUs (2m) | 20 -> 0 VUs (30s)
 *
 * Thresholds:
 *   - Retorno HTTP 200 com totais e taxa de certificação consistentes
 *   - http_req_duration p(95) < 3000ms
 *   - http_req_failed < 1%
 */
import http from "k6/http";
import { check, sleep } from "k6";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  authHeaders,
  discoverEvents,
  login,
  trackStatus,
} from "./config.js";

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  stages: [
    { duration: "30s", target: 20 },
    { duration: "2m", target: 20 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    "http_req_duration{req_type:reports}": ["p(95)<3000"],
    "http_req_failed{req_type:reports}": ["rate<0.01"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  if (!__ENV.ADMIN_EMAIL || !__ENV.ADMIN_PASS) {
    throw new Error(
      "[CT-EST-12] Informe as credenciais do administrador via -e ADMIN_EMAIL=... -e ADMIN_PASS=..."
    );
  }
  const discovered = discoverEvents();
  const { res, token } = login(__ENV.ADMIN_EMAIL, __ENV.ADMIN_PASS, {
    track: false,
    tags: { req_type: "setup" },
  });
  if (!token) {
    throw new Error(
      `[CT-EST-12] Falha ao autenticar administrador no setup (HTTP ${res.status}).`
    );
  }
  return {
    adminToken: token,
    eventIds: discovered.eventIds,
  };
}

function isConsistentReport(res) {
  try {
    const json = res.json();
    const payload = json?.data || json;
    if (!payload || typeof payload !== "object") return false;

    const rate =
      payload.certificateIssuanceRate ??
      payload.certificationRate ??
      payload.certification_rate ??
      payload.taxaCertificacao ??
      payload.taxa_certificacao;

    if (typeof rate === "number" && (Number.isNaN(rate) || rate < 0 || rate > 100)) {
      return false;
    }

    const totalFields = [
      payload.totalEvents,
      payload.totalEnrolledIntern,
      payload.totalEnrolledExtern,
      payload.attendedRegistrations,
      payload.participantCertificatesIssued,
      payload.totalRegistrations,
      payload.totalCertificates,
      payload.totalAttendance,
    ].filter((v) => typeof v === "number");

    if (totalFields.some((v) => Number.isNaN(v) || v < 0)) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export default function (data) {
  const params = authHeaders(data.adminToken, {
    tags: { req_type: "reports" },
  });

  // 1. Relatório administrativo geral (resumo)
  const resSummary = http.get(`${BASE_URL}${ROUTES.reportsSummary}`, {
    ...params,
    tags: { req_type: "reports", endpoint: "reports_summary" },
  });
  trackStatus(resSummary, "ct-est-12-reports-summary");
  check(resSummary, {
    "CT-EST-12 resumo administrativo retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-12 resumo com totais/taxa consistentes": (r) =>
      r.status === 200 && isConsistentReport(r),
  });

  // 2. Relatório de métricas por evento
  const eventId = data.eventIds[(__VU + __ITER) % data.eventIds.length];
  const resEventReport = http.get(`${BASE_URL}${ROUTES.reportsEvent(eventId)}`, {
    ...params,
    tags: { req_type: "reports", endpoint: "reports_event" },
  });
  trackStatus(resEventReport, "ct-est-12-reports-event");
  check(resEventReport, {
    "CT-EST-12 métricas por evento retornam HTTP 200": (r) => r.status === 200,
    "CT-EST-12 métricas por evento consistentes": (r) =>
      r.status === 200 && isConsistentReport(r),
  });

  sleep(1);
}
