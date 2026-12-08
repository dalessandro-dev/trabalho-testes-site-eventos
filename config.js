import http from "k6/http";
import { Counter } from "k6/metrics";

export const BASE_URL = __ENV.BASE_URL || "http://10.0.9.211";
export const API_PREFIX = __ENV.API_PREFIX || "/api/v1";
export const GROUP = __ENV.GROUP || "01"; // Substituir pelo número do grupo (01 a 06)
export const STRESS_PASS = __ENV.STRESS_PASS || "TesteStress@2026";

// Categorias e status oficiais conforme Documentação Técnica (Seções 1.3 e 8.2)
export const EVENT_CATEGORIES = [
  "pet",
  "monitoria",
  "extensao",
  "institucional",
  "curso",
  "outros",
];
export const EVENT_PUBLIC_STATUSES = ["published", "cancelled", "finished"];

// Estatísticas exigidas na seção 7.5 do Plano de Testes (média, p90 e p95)
export const SUMMARY_TREND_STATS = ["avg", "min", "med", "max", "p(90)", "p(95)"];

function resolveIdRoute(override, defaultPath, id) {
  if (!override) return defaultPath;
  if (override.includes(":id")) return override.replace(":id", String(id));
  return override;
}

function resolveCodeRoute(override, defaultPath, code) {
  if (!override) return defaultPath;
  if (override.includes(":codigo")) return override.replace(":codigo", String(code));
  if (override.includes(":code")) return override.replace(":code", String(code));
  return `${override.replace(/\/$/, "")}/${code}`;
}

// Rotas confirmadas em homologação: /health, /api e /api/v1/events
// Todas as rotas aceitam override via variável de ambiente (-e) caso necessário
export const ROUTES = {
  health: __ENV.HEALTH_PATH || "/health",
  apiRoot: __ENV.API_ROOT_PATH || API_PREFIX,
  register: __ENV.REGISTER_PATH || `${API_PREFIX}/users`,
  login: __ENV.LOGIN_PATH || `${API_PREFIX}/auth/sign-in`,
  eventsBase: __ENV.EVENTS_PATH || `${API_PREFIX}/events`,
  eventsList: __ENV.EVENTS_LIST_PATH || `${API_PREFIX}/events?page=1&perPage=50`,
  eventsQuery: (params = {}) => {
    const base = __ENV.EVENTS_PATH || `${API_PREFIX}/events`;
    const parts = [];
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") {
        parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
      }
    }
    return parts.length > 0 ? `${base}?${parts.join("&")}` : base;
  },
  eventDetail: (id) =>
    __ENV.EVENT_DETAIL_PATH
      ? __ENV.EVENT_DETAIL_PATH.includes(":id")
        ? __ENV.EVENT_DETAIL_PATH.replace(":id", String(id))
        : `${__ENV.EVENT_DETAIL_PATH.replace(/\/$/, "")}/${id}`
      : `${API_PREFIX}/events/${id}`,
  eventRegister: (id) =>
    resolveIdRoute(
      __ENV.EVENT_REGISTER_PATH,
      `${API_PREFIX}/events/${id}/enroll`,
      id
    ),
  myRegistrations: __ENV.MY_REGISTRATIONS_PATH || `${API_PREFIX}/registrations/me`,
  checkin: (id) =>
    resolveIdRoute(
      __ENV.CHECKIN_PATH,
      `${API_PREFIX}/events/${id}/checkin`,
      id
    ),
  rotateToken: (id) =>
    resolveIdRoute(
      __ENV.ROTATE_TOKEN_PATH,
      `${API_PREFIX}/events/${id}/attendance-token`,
      id
    ),
  validateCert: (code) =>
    resolveCodeRoute(
      __ENV.VALIDATE_CERT_PATH,
      `${API_PREFIX}/registrations/validate/${code}`,
      code
    ),
  issueCertificatesBatch: (id) =>
    resolveIdRoute(
      __ENV.CERTIFICATES_BATCH_PATH,
      `${API_PREFIX}/events/${id}/certificates/batch`,
      id
    ),
  reportsSummary: __ENV.REPORTS_SUMMARY_PATH || `${API_PREFIX}/reports`,
  reportsEvent: (id) =>
    resolveIdRoute(
      __ENV.REPORTS_EVENT_PATH,
      `${API_PREFIX}/reports/events/${id}`,
      id
    ),
};

// Métricas separadas por faixa de status HTTP para diagnóstico no relatório final
export const metric2xx = new Counter("status_2xx_sucesso");
export const metric404 = new Counter("status_404_nao_encontrado");
export const metric4xxOther = new Counter("status_4xx_outros");
export const metric5xx = new Counter("status_5xx_erro_servidor");

export function getHeader(res, candidates) {
  if (!res || !res.headers) return null;
  const list = Array.isArray(candidates) ? candidates : [candidates];
  const lowerMap = {};
  for (const [k, v] of Object.entries(res.headers)) {
    lowerMap[k.toLowerCase()] = v;
  }
  for (const name of list) {
    const val = lowerMap[name.toLowerCase()];
    if (val !== undefined && val !== null && val !== "") {
      return val;
    }
  }
  return null;
}

export function trackStatus(res) {
  if (!res) return;

  if (res.status >= 200 && res.status < 300) {
    metric2xx.add(1);
  } else if (res.status === 404) {
    metric404.add(1);
  } else if (res.status >= 400 && res.status < 500) {
    metric4xxOther.add(1);
  } else if (res.status >= 500) {
    metric5xx.add(1);
  }
}

export function getSyntheticUser(index) {
  const num = String(index).padStart(4, "0");
  return {
    fullName: `Participante Stress G${GROUP} ${num}`,
    email: `g${GROUP}.stress.${num}@alu.ufc.br`,
    password: STRESS_PASS,
    userType: "internal",
    enrollment: `55${GROUP}${num}`,
  };
}

export function extractToken(res) {
  try {
    const body = res.json();
    return (
      body?.token ||
      body?.access_token ||
      body?.accessToken ||
      body?.data?.token ||
      body?.data?.access_token ||
      body?.data?.accessToken ||
      null
    );
  } catch {
    return null;
  }
}

export function hasAccessTokenCookie(res) {
  if (!res) return false;
  if (res.cookies?.access_token?.[0]?.value) return true;
  const setCookie = getHeader(res, ["Set-Cookie"]);
  if (Array.isArray(setCookie)) {
    return setCookie.some((c) => String(c).includes("access_token="));
  }
  return Boolean(setCookie && String(setCookie).includes("access_token="));
}

export function login(email, password, extraParams = {}) {
  const params = {
    ...extraParams,
    headers: {
      "Content-Type": "application/json",
      ...(extraParams.headers || {}),
    },
  };
  const res = http.post(
    `${BASE_URL}${ROUTES.login}`,
    JSON.stringify({ email, password }),
    params
  );
  if (extraParams.track !== false) {
    trackStatus(res, extraParams.context || "login");
  }

  const bodyToken = extractToken(res);
  const cookieToken = res.cookies?.access_token?.[0]?.value || null;
  return {
    res,
    token: bodyToken || cookieToken,
    bodyToken,
    cookieToken,
    hasCookie: hasAccessTokenCookie(res),
  };
}

export function authHeaders(token, extraParams = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(extraParams.headers || {}),
  };
  const params = { ...extraParams, headers };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
    params.cookies = {
      ...(extraParams.cookies || {}),
      access_token: token,
    };
  }
  return params;
}

export function extractItems(res) {
  try {
    const body = res.json();
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    if (Array.isArray(body?.events)) return body.events;
    if (Array.isArray(body?.items)) return body.items;
    if (Array.isArray(body?.data?.items)) return body.data.items;
    if (Array.isArray(body?.data?.events)) return body.data.events;
    return [];
  } catch {
    return [];
  }
}

export function discoverEvents() {
  const res = http.get(`${BASE_URL}${ROUTES.eventsList}`, {
    tags: { req_type: "setup" },
  });

  const items = res.status === 200 ? extractItems(res) : [];
  const eventIds = items
    .map((e) => (e && e.id !== undefined ? String(e.id) : null))
    .filter(Boolean);

  const first = items[0] || {};
  const category =
    __ENV.EVENT_CATEGORY ||
    first.category ||
    first.categoria ||
    first.categoryId ||
    "";
  const rawTitle = first.title || first.titulo || first.name || "";
  const searchTerm =
    __ENV.SEARCH_TERM ||
    (rawTitle ? String(rawTitle).split(/\s+/)[0] : "UFC");

  return {
    eventId: __ENV.EVENT_ID || eventIds[0] || "1",
    eventIds: eventIds.length > 0 ? eventIds : [__ENV.EVENT_ID || "1"],
    category: String(category),
    searchTerm: String(searchTerm),
  };
}

export function discoverEventId(overrideEnvKey = "EVENT_ID") {
  if (__ENV[overrideEnvKey]) return String(__ENV[overrideEnvKey]);
  if (__ENV.EVENT_ID) return String(__ENV.EVENT_ID);
  return discoverEvents().eventId;
}

export function registrationBody(eventId) {
  const customPath = __ENV.EVENT_REGISTER_PATH || "";
  if (customPath && !customPath.includes(":id")) {
    return JSON.stringify({ eventId });
  }
  return JSON.stringify({});
}

export function checkinBody(eventId, token) {
  const customPath = __ENV.CHECKIN_PATH || "";
  if (customPath && !customPath.includes(":id")) {
    return JSON.stringify({ eventId, token });
  }
  return JSON.stringify({ token });
}

export function batchLoginUsers(count, startIndex = 1) {
  const tokens = [];
  const chunkSize = Number(__ENV.LOGIN_CHUNK_SIZE || 10);

  for (let i = startIndex; i < startIndex + count; i += chunkSize) {
    const reqs = [];
    for (let j = i; j < Math.min(i + chunkSize, startIndex + count); j++) {
      const u = getSyntheticUser(j);
      reqs.push([
        "POST",
        `${BASE_URL}${ROUTES.login}`,
        JSON.stringify({ email: u.email, password: u.password }),
        {
          headers: { "Content-Type": "application/json" },
          tags: { req_type: "setup" },
        },
      ]);
    }
    const responses = http.batch(reqs);
    for (const r of responses) {
      const tk = extractToken(r) || r.cookies?.access_token?.[0]?.value || null;
      tokens.push(tk);
    }
  }

  const validCount = tokens.filter(Boolean).length;
  if (validCount < count) {
    console.warn(
      `[SETUP LOGIN] Apenas ${validCount}/${count} usuários autenticados com sucesso. ` +
        `Verifique se 00-setup-usuarios.js foi executado antes.`
    );
  }
  return tokens;
}
