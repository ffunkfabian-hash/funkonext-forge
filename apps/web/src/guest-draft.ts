/**
 * Zwischenstand einer Vorlage, die jemand ohne gespeichertes Projekt anpasst.
 * Bleibt beim Zurückgehen, Neuladen und während der Anmeldung erhalten. Liegt nur in diesem Browser.
 * Der Schlüssel beginnt mit „fnx-draft:“, damit das Abmelden ihn mit löscht.
 */
const DRAFT_PREFIX = "fnx-draft:guest:";
const PENDING_KEY = "fnx-draft:guest-pending";
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Steht nur im Tab, in dem gespeichert werden sollte, und nur solange der Weg zur Anmeldung nicht verlassen wurde. */
const PENDING_VISIT_KEY = "fnx-draft:guest-pending-visit";
const PENDING_AUTO_MS = 30 * 60 * 1000;
const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DRAFT_MAX_COUNT = 5;
/** Only pages anyone may see: links into the account can carry share codes. */
const RETURN_KEY = "fnx-draft:guest-return";
const RETURN_PATHS = /^\/(collections|schrank|paracord)(?=[/?]|$)/;

export interface GuestDraft {
  moduleId: string;
  moduleVersion: string;
  parameters: Record<string, any>;
  savedAt: number;
}

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

// Fängt gesperrten oder vollen Browser-Speicher ab: Innerhalb der geöffneten Seite geht dann trotzdem nichts verloren.
const memory = new Map<string, string>();

function browserStorage(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function tabStorage(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function read(key: string, storage: DraftStorage | null): string | null {
  try {
    return storage?.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string, storage: DraftStorage | null): void {
  try {
    if (!storage) throw new Error("no storage");
    storage.setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
}

function remove(key: string, storage: DraftStorage | null): void {
  memory.delete(key);
  try {
    storage?.removeItem(key);
  } catch {
    // Speicher gesperrt: dann liegt dort auch nichts.
  }
}

function draftKeys(storage: DraftStorage | null): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; storage && i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(DRAFT_PREFIX)) keys.push(key);
    }
  } catch {
    // Speicher gesperrt
  }
  return keys;
}

function parseDraft(raw: string | null): GuestDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as GuestDraft;
    const valid = d && typeof d.parameters === "object" && d.parameters !== null && typeof d.savedAt === "number";
    return valid ? d : null;
  } catch {
    return null;
  }
}

export function saveGuestDraft(
  slug: string,
  draft: Omit<GuestDraft, "savedAt">,
  storage: DraftStorage | null = browserStorage(),
  now = Date.now()
): void {
  const key = DRAFT_PREFIX + slug;
  write(key, JSON.stringify({ ...draft, savedAt: now }), storage);
  const others = draftKeys(storage)
    .filter((k) => k !== key)
    .map((k) => ({ k, savedAt: parseDraft(read(k, storage))?.savedAt ?? 0 }))
    .sort((a, b) => b.savedAt - a.savedAt);
  for (const { k } of others.slice(DRAFT_MAX_COUNT - 1)) remove(k, storage);
}

/** Liefert den Zwischenstand; abgelaufene und (mit `moduleVersion`) zu einem anderen Generatorstand gehörende gelten nicht. */
export function loadGuestDraft(
  slug: string,
  expected?: { moduleId: string; moduleVersion: string },
  storage: DraftStorage | null = browserStorage(),
  now = Date.now()
): GuestDraft | null {
  const draft = parseDraft(read(DRAFT_PREFIX + slug, storage));
  if (!draft) return null;
  const outdated =
    now - draft.savedAt > DRAFT_MAX_AGE_MS ||
    (expected && (draft.moduleId !== expected.moduleId || draft.moduleVersion !== expected.moduleVersion));
  if (outdated) {
    clearGuestDraft(slug, storage);
    return null;
  }
  return draft;
}

export function clearGuestDraft(slug: string, storage: DraftStorage | null = browserStorage()): void {
  remove(DRAFT_PREFIX + slug, storage);
}

/** Beim Abmelden aufrufen: leert auch den Ersatzspeicher dieser Seite. */
export function clearGuestDraftMemory(tab: DraftStorage | null = tabStorage()): void {
  memory.clear();
  remove(PENDING_VISIT_KEY, tab);
}

/** Remembers the page someone left to sign up. The link in the confirmation e-mail opens a new tab that knows nothing of it. */
export function rememberReturnTarget(path: string, storage: DraftStorage | null = browserStorage(), now = Date.now()): void {
  if (RETURN_PATHS.test(path)) write(RETURN_KEY, JSON.stringify({ path, at: now }), storage);
  else clearReturnTarget(storage);
}

export function clearReturnTarget(storage: DraftStorage | null = browserStorage()): void {
  remove(RETURN_KEY, storage);
}

/** Gives the remembered page once. */
export function takeReturnTarget(storage: DraftStorage | null = browserStorage(), now = Date.now()): string | null {
  const path = peekReturnTarget(storage, now);
  clearReturnTarget(storage);
  return path;
}

/** The remembered page, for up to a day. */
export function peekReturnTarget(storage: DraftStorage | null = browserStorage(), now = Date.now()): string | null {
  try {
    const saved = JSON.parse(read(RETURN_KEY, storage) ?? "null") as { path?: unknown; at?: unknown } | null;
    const fresh = typeof saved?.at === "number" && now - saved.at <= PENDING_MAX_AGE_MS;
    return fresh && typeof saved.path === "string" && RETURN_PATHS.test(saved.path) ? saved.path : null;
  } catch {
    return null;
  }
}

export interface PendingSave {
  slug: string;
  title: string;
  /**
   * `true`: Die Anmeldung folgte im selben Tab direkt auf „Als Projekt speichern“, es ist also dieselbe Person.
   * `false`: Anderer Tab oder zwischendurch weitergesurft. An einem gemeinsamen Gerät kann das jemand anderes sein.
   */
  sameVisit: boolean;
}

/** Merkt sich, welche Vorlage nach der Anmeldung als Projekt gespeichert werden soll (auch über den Bestätigungslink hinweg). */
export function setPendingSave(
  slug: string,
  title: string,
  storage: DraftStorage | null = browserStorage(),
  tab: DraftStorage | null = tabStorage(),
  now = Date.now()
): void {
  write(PENDING_KEY, JSON.stringify({ slug, title, at: now }), storage);
  write(PENDING_VISIT_KEY, String(now), tab);
}

/** Aufrufen, sobald jemand ohne Konto den Weg zur Anmeldung verlässt: Danach wird vor dem Speichern gefragt. */
export function interruptPendingSave(tab: DraftStorage | null = tabStorage()): void {
  remove(PENDING_VISIT_KEY, tab);
}

export function readPendingSave(
  storage: DraftStorage | null = browserStorage(),
  tab: DraftStorage | null = tabStorage(),
  now = Date.now()
): PendingSave | null {
  const raw = read(PENDING_KEY, storage);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as { slug?: unknown; title?: unknown; at?: unknown };
    if (typeof p.slug === "string" && typeof p.at === "number" && now - p.at <= PENDING_MAX_AGE_MS) {
      const sameVisit = read(PENDING_VISIT_KEY, tab) === String(p.at) && now - p.at <= PENDING_AUTO_MS;
      return { slug: p.slug, title: typeof p.title === "string" ? p.title : "", sameVisit };
    }
  } catch {
    // unlesbar: wie abgelaufen behandeln
  }
  clearPendingSave(storage, tab);
  return null;
}

/** Vor dem Speichern aufrufen, damit kein zweites Projekt entsteht. */
export function clearPendingSave(storage: DraftStorage | null = browserStorage(), tab: DraftStorage | null = tabStorage()): void {
  remove(PENDING_KEY, storage);
  remove(PENDING_VISIT_KEY, tab);
}
