import { friendlyErrorMessage } from "@funkonext/contracts";

let csrfToken = "";

export function setCsrfToken(token: string | undefined) {
  csrfToken = token || "";
}

export async function apiRequest<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (csrfToken && init.method && !["GET", "HEAD"].includes(init.method.toUpperCase())) {
    headers.set("x-csrf-token", csrfToken);
  }
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const err = new Error(friendlyErrorMessage(data.code, data.message) || `HTTP ${res.status}`);
    (err as Error & { code?: string; status?: number; serverState?: unknown }).code = data.code;
    (err as Error & { status?: number }).status = res.status;
    (err as Error & { serverState?: unknown }).serverState = data.serverState;
    throw err;
  }
  return data as T;
}

export function clearUserLocalRecovery(userId?: string | null) {
  try {
    const keys = Object.keys(localStorage);
    for (const k of keys) {
      if (k.startsWith("fnx-draft:")) {
        if (!userId || k.startsWith(`fnx-draft:${userId}:`)) {
          localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

/** Creates a copy of a project and returns its id. */
export async function duplicateProject(source: { title: string; moduleId: string; parameters: unknown }): Promise<string> {
  const title = `${source.title.replace(/ \(Kopie\)$/, "").slice(0, 70)} (Kopie)`;
  const created = await apiRequest("/projects", { method: "POST", body: JSON.stringify({ title, moduleId: source.moduleId, parameters: source.parameters }) });
  return created.projectId;
}
