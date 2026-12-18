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
