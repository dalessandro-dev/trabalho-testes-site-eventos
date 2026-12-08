import http from "k6/http";
import { Counter } from "k6/metrics";

// =============================================================================
// 1. CONFIGURAÇÕES GERAIS E ROTAS DA API
// =============================================================================

export const BASE_URL = __ENV.BASE_URL || "http://10.0.9.211";
export const API_PREFIX = __ENV.API_PREFIX || "/api/v1";
export const GROUP = __ENV.GROUP || "01";
export const STRESS_PASS = __ENV.STRESS_PASS || "TesteStress@2026";

// Categorias e status oficiais (Documentação Técnica, Seções 1.3 e 8.2)
export const EVENT_CATEGORIES = [
  "pet",
  "monitoria",
  "extensao",
  "institucional",
  "curso",
  "outros",
];
export const EVENT_PUBLIC_STATUSES = ["published", "cancelled", "finished"];

// Estatísticas exigidas no Plano de Testes (Seção 7.5: média, p90 e p95)
export const SUMMARY_TREND_STATS = ["avg", "min", "med", "max", "p(90)", "p(95)"];

function buildQuery(basePath, params = {}) {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length > 0 ? `${basePath}?${parts.join("&")}` : basePath;
}

export const ROUTES = {
  // Saúde
  health: `${API_PREFIX}/health`,
  apiRoot: API_PREFIX,

  // Autenticação e Usuários
  register: `${API_PREFIX}/users`,
  login: `${API_PREFIX}/auth/sign-in`,

  // Eventos
  eventsBase: `${API_PREFIX}/events`,
  eventsList: `${API_PREFIX}/events?page=1&perPage=50`,
  eventsQuery: (params = {}) => buildQuery(`${API_PREFIX}/events`, params),
  eventDetail: (id) => `${API_PREFIX}/events/${id}`,

  // Inscrição e Auto Check-in
  eventRegister: (id) => `${API_PREFIX}/events/${id}/enroll`,
  rotateToken: (id) => `${API_PREFIX}/events/${id}/generate-presence-token`,
  checkin: (id) => `${API_PREFIX}/events/${id}/self-checkin`,

  // Certificados
  issueCertificatesBatch: (id) => `${API_PREFIX}/events/${id}/certificates`,
  validateCert: (code) => `${API_PREFIX}/registrations/validate/${code}`,

  // Relatórios Administrativos
  reportsSummary: `${API_PREFIX}/events/reports/summary`,
  reportsEvent: () => `${API_PREFIX}/events/reports/events-list`,
};

// =============================================================================
// 2. MÉTRICAS DE STATUS HTTP
// =============================================================================

export const metric2xx = new Counter("status_2xx_sucesso");
export const metric404 = new Counter("status_404_nao_encontrado");
export const metric4xxOther = new Counter("status_4xx_outros");
export const metric5xx = new Counter("status_5xx_erro_servidor");

export function trackStatus(res) {
  if (!res) return;
  if (res.status >= 200 && res.status < 300) metric2xx.add(1);
  else if (res.status === 404) metric404.add(1);
  else if (res.status >= 400 && res.status < 500) metric4xxOther.add(1);
  else if (res.status >= 500) metric5xx.add(1);
}

// =============================================================================
// 3. USUÁRIOS E AUTENTICAÇÃO
// =============================================================================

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
    return body?.token || body?.access_token || body?.accessToken || null;
  } catch {
    return null;
  }
}

export function hasAccessTokenCookie(res) {
  if (!res) return false;
  if (res.cookies?.access_token?.[0]?.value) return true;
  const setCookie = res.headers?.["Set-Cookie"] || res.headers?.["set-cookie"];
  if (Array.isArray(setCookie)) {
    return setCookie.some((c) => String(c).includes("access_token="));
  }
  return Boolean(setCookie && String(setCookie).includes("access_token="));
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

export function login(email, password, extraParams = {}) {
  const res = http.post(
    `${BASE_URL}${ROUTES.login}`,
    JSON.stringify({ email, password }),
    {
      ...extraParams,
      headers: {
        "Content-Type": "application/json",
        ...(extraParams.headers || {}),
      },
    }
  );
  if (extraParams.track !== false) trackStatus(res);

  const bodyToken = extractToken(res);
  const cookieToken = res.cookies?.access_token?.[0]?.value || null;
  return {
    res,
    token: bodyToken || cookieToken,
    hasCookie: hasAccessTokenCookie(res),
  };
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
    for (const r of http.batch(reqs)) {
      tokens.push(extractToken(r) || r.cookies?.access_token?.[0]?.value || null);
    }
  }

  const validCount = tokens.filter(Boolean).length;
  if (validCount < count) {
    console.warn(
      `[SETUP LOGIN] Apenas ${validCount}/${count} usuários autenticados. Verifique se 00-setup-usuarios.js foi executado.`
    );
  }
  return tokens;
}

// =============================================================================
// 4. LEITURA DE RESPOSTAS DE EVENTOS
// =============================================================================

export function extractItems(res) {
  try {
    const body = res.json();
    return Array.isArray(body?.events) ? body.events : [];
  } catch {
    return [];
  }
}

export function extractEvent(res) {
  try {
    const body = res.json();
    if (body?.event?.id) return body.event;
    if (body?.id) return body;
    return null;
  } catch {
    return null;
  }
}

export function discoverEvents() {
  const res = http.get(`${BASE_URL}${ROUTES.eventsList}`, {
    tags: { req_type: "setup" },
  });

  const items = res.status === 200 ? extractItems(res) : [];
  const eventIds = items.map((e) => e?.id).filter(Boolean).map(String);
  const first = items[0] || {};
  const rawTitle = first.title || "";

  return {
    eventId: __ENV.EVENT_ID || eventIds[0] || "1",
    eventIds: eventIds.length > 0 ? eventIds : [__ENV.EVENT_ID || "1"],
    category: String(__ENV.EVENT_CATEGORY || first.category || ""),
    searchTerm: String(
      __ENV.SEARCH_TERM || (rawTitle ? rawTitle.split(/\s+/)[0] : "UFC")
    ),
  };
}

export function discoverEventId(overrideEnvKey = "EVENT_ID") {
  if (__ENV[overrideEnvKey]) return String(__ENV[overrideEnvKey]);
  if (__ENV.EVENT_ID) return String(__ENV.EVENT_ID);
  return discoverEvents().eventId;
}

// =============================================================================
// 5. PREPARAÇÃO AUTOMÁTICA DE MASSA (SETUP)
// =============================================================================

export function registrationBody() {
  return JSON.stringify({});
}

export function checkinBody(_eventId, token) {
  return JSON.stringify({ token });
}

export function createTestEvent(orgToken, overrides = {}) {
  const now = Date.now();
  const payload = {
    imagePath: "/img1.avif",
    title: overrides.title || `Teste Carga ${String(now).slice(-6)}`,
    description:
      overrides.description || "Evento criado automaticamente para teste k6",
    location: overrides.location || "Sala 4",
    category: overrides.category || "curso",
    capacity: overrides.capacity ?? 30,
    capacityExtern: overrides.capacityExtern ?? 0,
    duration: overrides.duration ?? 12,
    startAt: overrides.startAt || new Date(now + 24 * 60 * 60 * 1000).toISOString(),
    endAt: overrides.endAt || new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
    time: overrides.time || "02:02",
    organizerSignatureName: overrides.organizerSignatureName || "Organizador Teste",
    status: overrides.status || "published",
    subevents: overrides.subevents || [],
  };

  const res = http.post(
    `${BASE_URL}${ROUTES.eventsBase}`,
    JSON.stringify(payload),
    authHeaders(orgToken, { tags: { req_type: "setup" } })
  );

  const created = extractEvent(res);
  if (![200, 201].includes(res.status) || !created?.id) {
    throw new Error(
      `[SETUP EVENTO] Falha ao criar evento (HTTP ${res.status}): ${res.body}`
    );
  }

  console.log(
    `[SETUP EVENTO] Evento criado automaticamente: id=${created.id} | vagas=${payload.capacity} | status=${created.status || payload.status}`
  );
  return String(created.id);
}

export function generatePresenceToken(orgToken, eventId) {
  const res = http.post(
    `${BASE_URL}${ROUTES.rotateToken(eventId)}`,
    JSON.stringify({}),
    authHeaders(orgToken, { tags: { req_type: "setup" } })
  );

  let token = null;
  try {
    token = res.json()?.token || null;
  } catch {
    token = null;
  }

  if (![200, 201].includes(res.status) || !token) {
    throw new Error(
      `[SETUP TOKEN] Falha ao gerar token de presença para ${eventId} (HTTP ${res.status}): ${res.body}`
    );
  }

  console.log(
    `[SETUP TOKEN] Token de presença gerado automaticamente para ${eventId}: ${token}`
  );
  return String(token);
}
