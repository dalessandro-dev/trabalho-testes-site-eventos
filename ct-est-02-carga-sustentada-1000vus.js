/**
 * CT-EST-02: Carga Sustentada de 1.000 VUs por 10 Minutos
 * Requisitos: RNF-DES-02, RF-VI-01
 * Técnica: Análise de Valor Limite (BVA) | Prioridade: Alta
 *
 * Pré-condições:
 *   - Ambiente de homologação estável
 *   - Eventos publicados cadastrados na base para consultas públicas
 *
 * Cenário no k6:
 *   - Alvo: fluxo de leitura pública em GET /api/events (listagem paginada e detalhe do evento)
 *   - Estágios: 0 -> 1.000 VUs (2m) | 1.000 VUs (10m) | 1.000 -> 0 VUs (1m)
 *
 * Thresholds:
 *   - http_req_duration p(95) < 5000ms (atendendo diretamente ao RNF-DES-02)
 *   - http_req_failed < 1% (sem erros HTTP 5xx)
 */
import http from "k6/http";
import { check, sleep } from "k6";
import {
  BASE_URL,
  ROUTES,
  SUMMARY_TREND_STATS,
  discoverEvents,
  trackStatus,
} from "./config.js";

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  stages: [
    { duration: "2m", target: 1000 },
    { duration: "10m", target: 1000 },
    { duration: "1m", target: 0 },
  ],
  thresholds: {
    http_req_duration: ["p(95)<5000"],
    http_req_failed: ["rate<0.01"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  return discoverEvents();
}

export default function (data) {
  // 1. Listagem paginada pública de eventos (RF-VI-01)
  const page = (__ITER % 5) + 1;
  const resList = http.get(
    `${BASE_URL}${ROUTES.eventsQuery({ page, perPage: 20 })}`,
    { tags: { endpoint: "events_list" } }
  );
  trackStatus(resList);
  check(resList, {
    "CT-EST-02 listagem paginada retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-02 listagem sem erro 5xx": (r) => r.status < 500,
  });

  // 2. Consulta de detalhe de evento publicado (RF-VI-01)
  const eventId = data.eventIds[(__VU + __ITER) % data.eventIds.length];
  const resDetail = http.get(`${BASE_URL}${ROUTES.eventDetail(eventId)}`, {
    tags: { endpoint: "event_detail" },
  });
  trackStatus(resDetail, "ct-est-02-event-detail");
  check(resDetail, {
    "CT-EST-02 detalhe do evento retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-02 detalhe sem erro 5xx": (r) => r.status < 500,
  });

  sleep(1);
}
