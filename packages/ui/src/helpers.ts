import { isTranslating, textLocale } from "@funkonext/contracts";
/**
 * Reine Hilfsfunktionen der Oberfläche (ohne React, ohne DOM) – einzeln testbar.
 */

// ---------------------------------------------------------------------------
// Zahlenfelder (G11)
// ---------------------------------------------------------------------------

/**
 * Liest eine getippte Zahl. Akzeptiert Komma und Punkt als Dezimaltrenner.
 * Liefert null für leere oder ungültige Eingaben (nie 0!).
 */
export function parseNumberInput(raw: string): number | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().replace(/\s+/g, "");
  if (s === "") return null;
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return null;
  // In English that is one thousand five hundred, not one and a half. Better ask again than print the wrong size.
  if (isTranslating() && /^[+-]?[1-9]\d{0,2},\d{3}$/.test(s)) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Anzeigetext für einen Zahlenwert (Dezimaltrenner der gewählten Sprache, höchstens `maxDecimals` Nachkommastellen). */
export function formatNumberInput(value: number, maxDecimals = 4, separator: "," | "." = isTranslating() ? "." : ","): string {
  if (!Number.isFinite(value)) return "";
  const rounded = Number(value.toFixed(maxDecimals));
  return String(rounded).replace(".", separator);
}

export function clampNumber(value: number, min?: number, max?: number): number {
  let v = value;
  if (min !== undefined && Number.isFinite(min) && v < min) v = min;
  if (max !== undefined && Number.isFinite(max) && v > max) v = max;
  return v;
}

export type NumberInputState =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "out_of_range"; value: number; clamped: number }
  | { kind: "ok"; value: number };

/** Bewertet den aktuellen Text eines Zahlenfelds gegen die Grenzen. */
export function evaluateNumberInput(raw: string, min?: number, max?: number): NumberInputState {
  if (raw.trim() === "") return { kind: "empty" };
  const n = parseNumberInput(raw);
  if (n === null) return { kind: "invalid" };
  const clamped = clampNumber(n, min, max);
  if (clamped !== n) return { kind: "out_of_range", value: n, clamped };
  return { kind: "ok", value: n };
}

/**
 * Was passiert beim Tippen / beim Verlassen des Felds?
 *  - Tippen: nur gültige Werte im Bereich werden übernommen (sonst `null`).
 *  - Verlassen: leer/ungültig -> `revert` (alter Wert bleibt), sonst begrenzter Wert.
 */
export function resolveNumberTyping(raw: string, min?: number, max?: number): number | null {
  const s = evaluateNumberInput(raw, min, max);
  return s.kind === "ok" ? s.value : null;
}

export function resolveNumberBlur(
  raw: string,
  current: number,
  min?: number,
  max?: number
): { value: number; text: string; changed: boolean } {
  const s = evaluateNumberInput(raw, min, max);
  let value = current;
  if (s.kind === "ok") value = s.value;
  else if (s.kind === "out_of_range") value = s.clamped;
  return { value, text: formatNumberInput(value), changed: value !== current };
}

/** Sagt nach dem Verlassen des Felds, warum dort jetzt ein anderer Wert steht als eingegeben. */
export function describeNumberCorrection(raw: string, current: number, min?: number, max?: number, unit?: string): string | null {
  const s = evaluateNumberInput(raw, min, max);
  const u = unit ? ` ${unit}` : "";
  if (s.kind === "ok") return null;
  if (s.kind === "out_of_range") {
    const tooLarge = max !== undefined && s.clamped === max;
    return `${raw.trim()}${u} ist zu ${tooLarge ? "groß" : "klein"}, auf ${formatNumberInput(s.clamped)}${u} gesetzt.`;
  }
  return `Keine gültige Zahl, ${formatNumberInput(current)}${u} beibehalten.`;
}

export function describeNumberRange(min?: number, max?: number, unit?: string): string | null {
  const u = unit ? ` ${unit}` : "";
  if (min !== undefined && max !== undefined) return `${formatNumberInput(min)}–${formatNumberInput(max)}${u}`;
  if (min !== undefined) return `ab ${formatNumberInput(min)}${u}`;
  if (max !== undefined) return `bis ${formatNumberInput(max)}${u}`;
  return null;
}

// ---------------------------------------------------------------------------
// Vorschaubilder (F2)
// ---------------------------------------------------------------------------

export type ThumbnailKind = "collection" | "studio";

/** Pfad ohne Versionskennung – nur Rückfall, wenn der Server kein `thumbnailUrl` liefert. */
export function thumbnailFallbackPath(kind: ThumbnailKind, slug: string): string {
  const base = kind === "collection" ? "/api/v1/public/collections" : "/api/v1/studio/templates";
  return `${base}/${encodeURIComponent(slug)}/thumbnail.png`;
}

/** Hängt `size=…` korrekt mit `?` oder `&` an (ersetzt ein vorhandenes `size`). */
export function withThumbnailSize(url: string, size?: "lg" | "sm" | string): string {
  if (!size) return url;
  const hashAt = url.indexOf("#");
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const noHash = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const qAt = noHash.indexOf("?");
  const path = qAt >= 0 ? noHash.slice(0, qAt) : noHash;
  const query = qAt >= 0 ? noHash.slice(qAt + 1) : "";
  const parts = query.split("&").filter((p) => p && !p.startsWith("size="));
  parts.push(`size=${encodeURIComponent(size)}`);
  return `${path}?${parts.join("&")}${hash}`;
}

/** Vorschaubild-Adresse eines Katalog- oder Studio-Eintrags: immer `item.thumbnailUrl`, sonst Pfad ohne `v`. */
export function resolveThumbnailUrl(
  item: { slug?: string | null; thumbnailUrl?: string | null } | null | undefined,
  kind: ThumbnailKind,
  size?: string
): string {
  const given = item?.thumbnailUrl;
  const base = given && given.trim() ? given : thumbnailFallbackPath(kind, item?.slug ?? "");
  return withThumbnailSize(base, size);
}

// ---------------------------------------------------------------------------
// Neuladen nach fehlendem Chunk (F1)
// ---------------------------------------------------------------------------

export const CHUNK_RELOAD_KEY = "fnx-chunk-reload-at";
export const CHUNK_RELOAD_WINDOW_MS = 60_000;

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { name?: unknown; message?: unknown };
  const name = typeof e.name === "string" ? e.name : "";
  const msg = typeof e.message === "string" ? e.message : typeof err === "string" ? err : "";
  if (name === "ChunkLoadError") return true;
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading chunk [\w-]+ failed|Loading CSS chunk|Unable to preload CSS/i.test(msg);
}

type SimpleStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * Entscheidet, ob nach einem Chunk-Ladefehler automatisch neu geladen wird – genau einmal je Zeitfenster.
 * Merkt sich den Versuch in `storage` (sessionStorage), damit keine Schleife entsteht.
 */
export function claimChunkAutoReload(storage: SimpleStorage | null | undefined, now = Date.now()): boolean {
  if (!storage) return false;
  try {
    const last = Number(storage.getItem(CHUNK_RELOAD_KEY));
    if (Number.isFinite(last) && last > 0 && now - last < CHUNK_RELOAD_WINDOW_MS) return false;
    storage.setItem(CHUNK_RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Routen (F1: echte 404-Ansicht)
// ---------------------------------------------------------------------------

const STATIC_ROUTES = new Set([
  "/",
  "/collections",
  "/faq",
  "/imprint",
  "/privacy",
  "/terms",
  "/licenses",
  "/report-abuse",
  "/paracord",
  "/schrank",
  "/auth/login",
  "/auth/register",
  "/auth/verify",
  "/auth/reset",
  "/app",
  "/app/objects",
  "/app/community",
  "/app/profile",
  "/app/settings",
  "/app/notifications",
  "/app/decisions",
  "/app/support",
  "/app/create/labels",
  "/app/create/spare-parts",
  "/app/create/swap-tags",
  "/app/create/stamp-craft",
  "/app/create/hinge-box",
  "/app/create/brick-builder",
  "/app/create/gadgets-3d",
  "/app/create/games",
  "/app/create/keychains",
  "/app/create/din-signs",
  "/app/create/organizer",
]);

/** Ist der Pfad eine bekannte Ansicht der Anwendung? (Schrägstrich am Ende wird ignoriert.) */
export function isKnownRoute(pathname: string): boolean {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (STATIC_ROUTES.has(p)) return true;
  if (/^\/collections\/[^/]+$/.test(p)) return true;
  if (/^\/app\/projects\/[^/]+$/.test(p)) return true;
  if (/^\/app\/members\/[^/]+$/.test(p)) return true;
  if (/^\/app\/community\/posts\/[^/]+$/.test(p)) return true;
  if (p === "/moderation" || p.startsWith("/moderation/")) return true;
  if (p === "/admin" || p.startsWith("/admin/")) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Kontrast (WCAG)
// ---------------------------------------------------------------------------

export function relativeLuminance(hex: string): number {
  const s = hex.replace("#", "");
  const full = s.length === 3 ? s.split("").map((c) => c + c).join("") : s;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg: string, bg: string): number {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  const [hi, lo] = a >= b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

// ---------------------------------------------------------------------------
// Freigabe-Links
// ---------------------------------------------------------------------------

export function buildShareLinkPath(projectId: string, shareCode: string): string {
  return `/app/projects/${encodeURIComponent(projectId)}?shareCode=${encodeURIComponent(shareCode)}`;
}

export function readShareCode(search: string): string | null {
  const code = new URLSearchParams(search).get("shareCode");
  return code && /^[A-Za-z0-9-]{3,64}$/.test(code) ? code : null;
}

// ---------------------------------------------------------------------------
// Datum
// ---------------------------------------------------------------------------

/** "17. Januar 2027" aus einer ISO-Zeit; leer, wenn ungültig. */
export function formatLongDateDe(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(textLocale(), { day: "numeric", month: "long", year: "numeric" });
}

/**
 * The 2D drawing as an address for an image. Shortened texts can end in half an emoji and pasted ones can contain
 * control characters; the first cannot be encoded, the second are not allowed in SVG.
 */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/[\p{Cs}\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, ""))}`;
}
