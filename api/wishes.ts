import { IDEMPOTENCY_PROTOCOL, isSubmissionId, isValidRsvp, type Rsvp } from "../shared/rsvp.js";

const GOOGLE_SCRIPT_URL = process.env.GOOGLE_WISHES_SCRIPT_URL;
const GOOGLE_WRITE_SECRET = process.env.GOOGLE_WISHES_WRITE_SECRET;
const IS_LOCAL_DEVELOPMENT = process.env.VERCEL_ENV !== "production"
  && (process.env.VERCEL_ENV === "development" || process.env.NODE_ENV === "development");
const STORAGE_MODE = process.env.VERCEL_ENV === "production" ? "google"
  : IS_LOCAL_DEVELOPMENT ? "mock" : process.env.WISHES_STORAGE_MODE || "google";
const MAX_NAME_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 500;
const MAX_RELATIONSHIP_LENGTH = 80;
const MAX_PUBLIC_WISHES = 50;
const MAX_REQUEST_BYTES = 4_096;
const DEFAULT_ALLOWED_ORIGINS = [
  "https://erni-amirul.vercel.app",
  "https://amirulyusoffstudy-droid.github.io",
];
const LOCAL_ALLOWED_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];

interface Wish {
  id: string;
  name: string;
  message: string;
  relationship?: string;
  createdAt: string;
}

interface UpstreamResponse {
  success?: boolean;
  data?: unknown;
  capabilities?: { rsvp?: boolean; idempotency?: string };
  rsvpSaved?: boolean;
  submissionId?: string;
  protocol?: string;
  errorCode?: string;
}

class PublicApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const allowedOrigins = new Set(
  (process.env.WISHES_ALLOWED_ORIGINS || DEFAULT_ALLOWED_ORIGINS.join(","))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);
const vercelDeploymentHost = process.env.VERCEL_URL?.trim().toLowerCase();
if (vercelDeploymentHost && /^[a-z0-9.-]+\.vercel\.app$/.test(vercelDeploymentHost)) {
  allowedOrigins.add(`https://${vercelDeploymentHost}`);
}
if (IS_LOCAL_DEVELOPMENT) LOCAL_ALLOWED_ORIGINS.forEach((origin) => allowedOrigins.add(origin));

let mockWishes: Wish[] = [
  {
    id: "mock-wish-1",
    name: "Tetamu Contoh",
    message: "Semoga majlis dipermudahkan dan rumah tangga sentiasa diberkati.",
    createdAt: "2026-08-21T00:00:00.000Z",
  },
];
let mockRsvps: Array<Rsvp & { name: string; createdAt: string }> = [];
const mockReceipts = new Map<string, { fingerprint: string; response: object }>();
const PUBLIC_CACHE_MS = 30_000;
let publicCache: { data: Wish[]; expiresAt: number } | null = null;
let publicRead: Promise<Wish[]> | null = null;
let capabilityExpiresAt = 0;
let capabilityRead: Promise<void> | null = null;

function isOriginAllowed(request: Request) {
  const origin = request.headers.get("Origin");
  return !origin || allowedOrigins.has(origin);
}

function responseHeaders(request: Request, cacheControl = "no-store") {
  const headers = new Headers({
    "Cache-Control": cacheControl,
    "Content-Type": "application/json; charset=utf-8",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
  });
  const origin = request.headers.get("Origin");
  if (origin && allowedOrigins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function jsonResponse(request: Request, body: unknown, status = 200, cacheControl = "no-store", extraHeaders?: Record<string, string>) {
  const headers = responseHeaders(request, cacheControl);
  Object.entries(extraHeaders || {}).forEach(([key, value]) => headers.set(key, value));
  return new Response(JSON.stringify(body), {
    status,
    headers,
  });
}

function cleanSingleLine(value: unknown) {
  return typeof value === "string"
    // Public input must not retain browser control characters.
    // eslint-disable-next-line no-control-regex
    ? value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim()
    : "";
}

function cleanMessage(value: unknown) {
  return typeof value === "string"
    // Preserve line breaks while removing the remaining control characters.
    // eslint-disable-next-line no-control-regex
    ? value.replace(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g, "").trim()
    : "";
}

function normalizeWish(value: unknown): Wish | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const id = cleanSingleLine(record.id).slice(0, 100);
  const name = cleanSingleLine(record.name).slice(0, MAX_NAME_LENGTH);
  const message = cleanMessage(record.message).slice(0, MAX_MESSAGE_LENGTH);
  const relationship = cleanSingleLine(record.relationship).slice(0, MAX_RELATIONSHIP_LENGTH);
  const createdAt = cleanSingleLine(record.createdAt).slice(0, 64);
  if (!id || !name || !message) return null;
  return { id, name, message, relationship: relationship || undefined, createdAt };
}

function getGoogleScriptUrl() {
  if (!GOOGLE_SCRIPT_URL) throw new Error("Guestbook is not configured");
  const url = new URL(GOOGLE_SCRIPT_URL);
  if (url.protocol !== "https:" || url.hostname !== "script.google.com"
    || !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname)) {
    throw new Error("Guestbook upstream is invalid");
  }
  return url;
}

async function requestGoogleScript(init?: RequestInit, capabilitiesOnly = false) {
  const url = getGoogleScriptUrl();
  if (capabilitiesOnly) url.searchParams.set("capabilities", "1");
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(init?.method === "POST" ? 20_000 : 5_000),
    ...init,
  });
  if (!response.ok) throw new Error(`Google Apps Script returned ${response.status}`);
  return await response.json() as UpstreamResponse;
}

async function parseJsonBody(request: Request) {
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new PublicApiError(415, "Gunakan format JSON.");
  }

  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    throw new PublicApiError(413, "Permintaan terlalu besar.");
  }

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REQUEST_BYTES) {
      await reader.cancel();
      throw new PublicApiError(413, "Permintaan terlalu besar.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  chunks.forEach((chunk) => { bytes.set(chunk, offset); offset += chunk.length; });
  const rawBody = new TextDecoder().decode(bytes);

  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON object required");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new PublicApiError(400, "Format permintaan tidak sah.");
  }
}

async function listWishes(request: Request) {
  try {
    if (STORAGE_MODE === "mock") {
      return jsonResponse(request, { success: true, data: mockWishes.slice(0, MAX_PUBLIC_WISHES) });
    }
    if (!publicCache || publicCache.expiresAt <= Date.now()) {
      publicRead ??= requestGoogleScript().then((upstream) => {
        if (!upstream.success || !Array.isArray(upstream.data)) throw new Error("Invalid response");
        const data = upstream.data.map(normalizeWish).filter((wish): wish is Wish => wish !== null).slice(0, MAX_PUBLIC_WISHES);
        publicCache = { data, expiresAt: Date.now() + PUBLIC_CACHE_MS };
        return data;
      }).finally(() => { publicRead = null; });
      await publicRead;
    }
    return jsonResponse(request, { success: true, data: publicCache!.data }, 200, "public, max-age=15, stale-while-revalidate=30", {
      "Vercel-CDN-Cache-Control": "public, s-maxage=30, stale-while-revalidate=30",
    });
  } catch {
    if (publicCache && Date.now() - publicCache.expiresAt < 300_000) {
      return jsonResponse(request, { success: true, data: publicCache.data, stale: true });
    }
    return jsonResponse(request, { success: false, error: "Ucapan belum dapat dimuatkan." }, 502);
  }
}

async function requireIdempotentAdapter() {
  if (process.env.WISHES_ADAPTER_PROTOCOL !== IDEMPOTENCY_PROTOCOL) {
    throw new PublicApiError(503, "RSVP sedang diselenggara. Sila hubungi pengantin.");
  }
  if (capabilityExpiresAt > Date.now()) return;
  capabilityRead ??= requestGoogleScript(undefined, true).then((upstream) => {
    if (upstream.success !== true || upstream.capabilities?.rsvp !== true
      || upstream.capabilities.idempotency !== IDEMPOTENCY_PROTOCOL) {
      throw new PublicApiError(503, "RSVP sedang diselenggara. Sila hubungi pengantin.");
    }
    capabilityExpiresAt = Date.now() + 300_000;
  }).finally(() => { capabilityRead = null; });
  await capabilityRead;
}

async function createWish(request: Request) {
  const requestId = crypto.randomUUID();
  const started = Date.now();
  try {
    const body = await parseJsonBody(request);
    if (cleanSingleLine(body.website)) {
      throw new PublicApiError(400, "Permintaan tidak sah.");
    }

    const name = cleanSingleLine(body.name);
    const message = cleanMessage(body.message);
    const relationship = cleanSingleLine(body.relationship);
    const hasRsvp = body.attendance !== undefined || body.guestCount !== undefined;
    const rsvp = { attendance: body.attendance, guestCount: body.guestCount };
    if (hasRsvp && !isValidRsvp(rsvp)) {
      throw new PublicApiError(400, "Status kehadiran atau bilangan tetamu tidak sah.");
    }
    if (!name || (!hasRsvp && !message)) throw new PublicApiError(400, "Nama dan ucapan diperlukan.");
    if (name.length > MAX_NAME_LENGTH || message.length > MAX_MESSAGE_LENGTH
      || relationship.length > MAX_RELATIONSHIP_LENGTH) {
      throw new PublicApiError(400, "Ucapan melebihi had aksara.");
    }
    if (!isSubmissionId(body.submissionId)) throw new PublicApiError(400, "ID penghantaran tidak sah. Muat semula borang.");
    const submissionId = body.submissionId.toLowerCase();
    const payload = { name, message, relationship, ...(hasRsvp ? rsvp : {}) };

    if (STORAGE_MODE === "mock") {
      const fingerprint = JSON.stringify(payload);
      const previous = mockReceipts.get(submissionId);
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new PublicApiError(409, "Maklumat penghantaran telah berubah.");
        return jsonResponse(request, previous.response, 201);
      }
      const wish: Wish = {
        id: `mock-wish-${crypto.randomUUID()}`,
        name,
        message,
        relationship: relationship || undefined,
        createdAt: new Date().toISOString(),
      };
      if (message) mockWishes = [wish, ...mockWishes].slice(0, MAX_PUBLIC_WISHES);
      if (hasRsvp && isValidRsvp(rsvp)) {
        mockRsvps = [{ ...rsvp, name, createdAt: wish.createdAt }, ...mockRsvps].slice(0, 5000);
      }
      const response = { success: true, data: message ? wish : undefined, rsvpSaved: hasRsvp, submissionId, protocol: IDEMPOTENCY_PROTOCOL };
      mockReceipts.set(submissionId, { fingerprint, response });
      return jsonResponse(request, response, 201);
    }

    if (!GOOGLE_WRITE_SECRET) throw new Error("Guestbook write secret is not configured");
    await requireIdempotentAdapter();
    const upstream = await requestGoogleScript({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, submissionId, writeSecret: GOOGLE_WRITE_SECRET }),
    });
    if (!upstream.success && (upstream.errorCode === "busy" || upstream.errorCode === "rate_limited")) {
      return jsonResponse(request, { success: false, error: "Sistem sibuk. Cuba lagi dengan maklumat yang sama sebentar lagi." }, 429, "no-store", { "Retry-After": "10" });
    }
    if (!upstream.success && upstream.errorCode === "id_conflict") throw new PublicApiError(409, "Maklumat penghantaran telah berubah. Sila hubungi pengantin.");
    const wish = normalizeWish(upstream.data);
    if (upstream.success !== true || (message && (!wish || wish.name !== name || wish.message !== message))
      || (hasRsvp && upstream.rsvpSaved !== true)
      || upstream.submissionId !== submissionId || upstream.protocol !== IDEMPOTENCY_PROTOCOL) throw new Error("Invalid acknowledgement");
    publicCache = null;
    return jsonResponse(request, { success: true, data: wish || undefined, rsvpSaved: upstream.rsvpSaved, submissionId, protocol: upstream.protocol }, 201);
  } catch (error) {
    if (error instanceof PublicApiError) {
      return jsonResponse(request, { success: false, error: error.message }, error.status);
    }
    console.warn("rsvp_upstream_failure", { requestId, elapsedMs: Date.now() - started, reason: error instanceof Error ? error.name : "UnknownError" });
    return jsonResponse(request, { success: false, error: "RSVP belum dapat disahkan. Cuba lagi dengan maklumat yang sama atau hubungi pengantin.", requestId }, 502);
  }
}

function preflightResponse(request: Request) {
  if (!isOriginAllowed(request)) {
    return jsonResponse(request, { success: false, error: "Origin tidak dibenarkan." }, 403);
  }
  const headers = responseHeaders(request);
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type");
  headers.set("Access-Control-Max-Age", "600");
  return new Response(null, { status: 204, headers });
}

export default {
  async fetch(request: Request) {
    if (request.method === "OPTIONS") return preflightResponse(request);
    if (!isOriginAllowed(request)) {
      return jsonResponse(request, { success: false, error: "Origin tidak dibenarkan." }, 403);
    }
    if (request.method === "GET") return listWishes(request);
    if (request.method === "POST") return createWish(request);
    return jsonResponse(request, { success: false, error: "Kaedah tidak disokong." }, 405);
  },
};
