import http from "k6/http";
import { check, sleep } from "k6";
import {
  BASE_URL,
  EVENT_CATEGORIES,
  EVENT_PUBLIC_STATUSES,
  ROUTES,
  SUMMARY_TREND_STATS,
  discoverEvents,
  extractItems,
  trackStatus,
} from "./config.js";

const PUBLIC_STATUSES = new Set([
  ...EVENT_PUBLIC_STATUSES,
  "canceled",
  "publicado",
  "finalizado",
  "cancelado",
]);

const DRAFT_STATUSES = new Set(["draft", "rascunho"]);

export const options = {
  summaryTrendStats: SUMMARY_TREND_STATS,
  stages: [
    { duration: "1m", target: 50 },
    { duration: "2m", target: 50 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_duration: ["p(95)<2000"],
    http_req_failed: ["rate<0.01"],
    status_5xx_erro_servidor: ["count==0"],
  },
};

export function setup() {
  return discoverEvents();
}

function onlyPublicEvents(res) {
  const raw = (res.body || "").toLowerCase();
  if (raw.includes('"status":"draft"') || raw.includes('"status":"rascunho"')) {
    return false;
  }
  const items = extractItems(res);
  return items.every((item) => {
    if (!item || !item.status) return true;
    const st = String(item.status).toLowerCase();
    return !DRAFT_STATUSES.has(st) && PUBLIC_STATUSES.has(st);
  });
}

export default function (data) {

  const page = (__ITER % 3) + 1;
  const resPaginated = http.get(
    `${BASE_URL}${ROUTES.eventsQuery({ page, perPage: 10 })}`,
    { tags: { query_type: "paginacao" } }
  );
  trackStatus(resPaginated, "ct-est-01-paginacao");
  check(resPaginated, {
    "CT-EST-01 paginação retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-01 paginação não expõe rascunhos (apenas eventos públicos)": (r) =>
      r.status === 200 && onlyPublicEvents(r),
  });

  const resSearch = http.get(
    `${BASE_URL}${ROUTES.eventsQuery({
      q: data.searchTerm,
      page: 1,
      perPage: 10,
    })}`,
    { tags: { query_type: "busca" } }
  );
  trackStatus(resSearch, "ct-est-01-busca");
  check(resSearch, {
    "CT-EST-01 busca retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-01 busca não expõe rascunhos": (r) =>
      r.status === 200 && onlyPublicEvents(r),
  });

  const selectedCategory =
    __ENV.EVENT_CATEGORY ||
    EVENT_CATEGORIES[__ITER % EVENT_CATEGORIES.length] ||
    data.category;
  const resCategory = http.get(
    `${BASE_URL}${ROUTES.eventsQuery({
      category: selectedCategory,
      page: 1,
      perPage: 10,
    })}`,
    { tags: { query_type: "categoria" } }
  );
  trackStatus(resCategory, "ct-est-01-categoria");
  check(resCategory, {
    "CT-EST-01 filtro categoria retorna HTTP 200": (r) => r.status === 200,
    "CT-EST-01 filtro categoria não expõe rascunhos": (r) =>
      r.status === 200 && onlyPublicEvents(r),
  });

  sleep(1);
}
