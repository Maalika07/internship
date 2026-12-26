/**
 * Shared API/session helpers.
 *
 * The backend URL can be overridden with NEXT_PUBLIC_API_BASE_URL; the legacy
 * NEXT_PUBLIC_API_URL name is still honoured so existing .env.local files keep
 * working. The WebSocket base defaults to the API base with an http->ws swap.
 */

const RAW_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:8000";

export const API_BASE_URL = RAW_API_BASE.replace(/\/+$/, "");

const RAW_WS_BASE =
  process.env.NEXT_PUBLIC_WS_BASE_URL ||
  API_BASE_URL.replace(/^http(s?)/i, (_match, secure: string) =>
    secure ? "wss" : "ws"
  );

export const WS_BASE_URL = RAW_WS_BASE.replace(/\/+$/, "");

export type UserRole = "passenger" | "crew" | "admin";

export interface Session {
  token: string;
  role: string;
  name?: string;
  department?: string;
}

const TOKEN_KEY = "ugocc_token";
const ROLE_KEY = "ugocc_role";
const NAME_KEY = "ugocc_name";
const DEPARTMENT_KEY = "ugocc_department";

const LEGACY_TOKEN_KEY = "token";
const LEGACY_ROLE_KEY = "user_role";
const LEGACY_DEPARTMENT_KEY = "department";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveSession(session: Session): void {
  const store = storage();
  if (!store) return;
  store.setItem(TOKEN_KEY, session.token);
  store.setItem(ROLE_KEY, session.role);
  if (session.name) store.setItem(NAME_KEY, session.name);
  else store.removeItem(NAME_KEY);
  if (session.department) store.setItem(DEPARTMENT_KEY, session.department);
  else store.removeItem(DEPARTMENT_KEY);

  // Drop keys written by the legacy portals so there is a single source of truth.
  store.removeItem(LEGACY_TOKEN_KEY);
  store.removeItem(LEGACY_ROLE_KEY);
  store.removeItem(LEGACY_DEPARTMENT_KEY);
}

export function loadSession(): Session | null {
  const store = storage();
  if (!store) return null;

  const token =
    store.getItem(TOKEN_KEY) || store.getItem(LEGACY_TOKEN_KEY) || "";
  const role = store.getItem(ROLE_KEY) || store.getItem(LEGACY_ROLE_KEY) || "";
  if (!token || !role) return null;

  const session: Session = {
    token,
    role,
    name: store.getItem(NAME_KEY) || undefined,
    department:
      store.getItem(DEPARTMENT_KEY) ||
      store.getItem(LEGACY_DEPARTMENT_KEY) ||
      undefined,
  };

  // Normalise legacy keys on first read.
  saveSession(session);
  return session;
}

export function clearSession(): void {
  const store = storage();
  if (!store) return;
  [
    TOKEN_KEY,
    ROLE_KEY,
    NAME_KEY,
    DEPARTMENT_KEY,
    LEGACY_TOKEN_KEY,
    LEGACY_ROLE_KEY,
    LEGACY_DEPARTMENT_KEY,
  ].forEach((key) => store.removeItem(key));
}

export function isAuthenticated(allowedRoles?: string[]): boolean {
  const session = loadSession();
  if (!session) return false;
  if (!allowedRoles || allowedRoles.length === 0) return true;
  const role = session.role.toLowerCase();
  return allowedRoles.some((candidate) => candidate.toLowerCase() === role);
}

export function apiUrl(path: string): string {
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${suffix}`;
}

export function wsUrl(path: string): string {
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${WS_BASE_URL}${suffix}`;
}

export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const session = loadSession();
  return session?.token
    ? { ...extra, Authorization: `Bearer ${session.token}` }
    : { ...extra };
}

/** fetch() against the API base that automatically attaches the bearer token. */
export async function apiFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const session = loadSession();
  if (session?.token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${session.token}`);
  }
  return fetch(apiUrl(path), { ...init, headers });
}

/** Extract a human-readable message from a FastAPI error response. */
export async function readError(
  response: Response,
  fallback = "Request failed."
): Promise<string> {
  try {
    const data = await response.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail) && data.detail.length > 0) {
      const first = data.detail[0];
      if (typeof first?.msg === "string") return first.msg;
    }
    if (typeof data?.message === "string") return data.message;
  } catch {
    /* non-JSON error body */
  }
  return fallback;
}

/** Normalise an unknown thrown value into a displayable message. */
export function errorMessage(
  err: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return fallback;
}
