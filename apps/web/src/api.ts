import { friendlyErrorMessage } from "@funkonext/contracts";

let csrfToken = "";
let sessionUserId: string | null = null;
let onSessionChanged: () => void = () => {};

/** Takes the answer of `/auth/me`, or nothing after signing out. */
export function setSession(me?: { csrfToken?: string; user?: { id: string } }) {
  csrfToken = me?.csrfToken || "";
  sessionUserId = me?.user?.id ?? null;
}

/** Called when the server no longer knows the session this page works with. */
export function setSessionChangedHandler(handler: () => void) {
  onSessionChanged = handler;
}

/** For answers that do not come through `apiRequest`, such as files. */
export function noticeLostSession(status: number, code?: string) {
  if (status === 401 && code === "CORE.AUTH_REQUIRED" && sessionUserId) onSessionChanged();
}

/** Signing in again in another tab replaces the token. Returns whether this page may go on with the new one. */
async function renewCsrfToken(anyAccount: boolean): Promise<boolean> {
  const me = await fetch("/api/v1/auth/me", { credentials: "include" }).then((r) => r.json()).catch(() => null);
  if (!me?.csrfToken) return false;
  if (!anyAccount && me.user?.id !== sessionUserId) {
    onSessionChanged();
    return false;
  }
  csrfToken = me.csrfToken;
  return true;
}

const pendingWrites = new Map<string, Promise<any>>();

/** A double click must not create two projects: while a change is on its way, asking for exactly the same one again waits for its answer. */
export async function apiRequest<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const comparable = init.body == null || typeof init.body === "string";
  if (method === "GET" || method === "HEAD" || init.signal || !comparable) return send<T>(path, init, true);
  const key = `${method} ${path} ${init.body ?? ""}`;
  const pending = pendingWrites.get(key);
  if (pending) return pending;
  const request = send<T>(path, init, true).finally(() => pendingWrites.delete(key));
  pendingWrites.set(key, request);
  return request;
}

async function send<T>(path: string, init: RequestInit, mayRenew: boolean): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (csrfToken && init.method && !["GET", "HEAD"].includes(init.method.toUpperCase())) {
    headers.set("x-csrf-token", csrfToken);
  }
  let res: Response;
  let text: string;
  try {
    res = await fetch(`/api/v1${path}`, { ...init, headers, credentials: "include" });
    text = await res.text();
  } catch (err) {
    // The browser's own message is English and says nothing about what to do
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new Error("Keine Verbindung zum Server. Prüfe deine Internetverbindung und versuche es noch einmal.");
  }
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // A proxy in between answers with a page of its own while the server restarts
    throw new Error("Der Server ist gerade nicht erreichbar. Bitte versuche es gleich noch einmal.");
  }
  if (!res.ok) {
    if (res.status === 403 && data.code === "CORE.CSRF_INVALID" && mayRenew && (await renewCsrfToken(path === "/auth/logout"))) {
      return send<T>(path, init, false);
    }
    noticeLostSession(res.status, data.code);
    const err = new Error(friendlyErrorMessage(data.code, data.message) || `HTTP ${res.status}`);
    (err as Error & { code?: string; status?: number; serverState?: unknown }).code = data.code;
    (err as Error & { status?: number }).status = res.status;
    (err as Error & { serverState?: unknown }).serverState = data.serverState;
    throw err;
  }
  return data as T;
}

/** Unsaved values of this member and of templates adapted without an account. Those of other accounts are not touched. */
function ownDraftKeys(userId: string): string[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(`fnx-draft:${userId}:`) || k.startsWith("fnx-draft:guest"));
  } catch {
    return [];
  }
}

export function countUnsavedDrafts(userId: string): number {
  return ownDraftKeys(userId).filter((k) => !k.startsWith("fnx-draft:guest-")).length;
}

export function clearUserLocalRecovery(userId: string) {
  for (const k of ownDraftKeys(userId)) {
    try {
      localStorage.removeItem(k);
    } catch {}
  }
}

/** Creates a copy of a project and returns its id. */
export async function duplicateProject(source: { title: string; moduleId: string; parameters: unknown }): Promise<string> {
  const title = `${source.title.replace(/ \(Kopie\)$/, "").slice(0, 70)} (Kopie)`;
  const created = await apiRequest("/projects", { method: "POST", body: JSON.stringify({ title, moduleId: source.moduleId, parameters: source.parameters }) });
  return created.projectId;
}
