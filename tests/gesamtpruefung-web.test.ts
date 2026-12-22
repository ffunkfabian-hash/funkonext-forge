import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  clearUserLocalRecovery,
  countUnsavedDrafts,
  setSession,
  setSessionChangedHandler,
} from "../apps/web/src/api.js";
import { readSetting, writeSetting } from "../apps/web/src/browser-settings.js";
import { createOnce } from "../apps/web/src/once.js";
import { decodeText } from "../apps/web/src/read-text-file.js";

describe("CSV-Dateien aus Excel", () => {
  const text = "Name;Raum\nMüller;KÜCHE\nGröße;ß";

  it("liest UTF-8 mit und ohne Kennung", () => {
    expect(decodeText(new TextEncoder().encode(text))).toBe(text);
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)]))).toBe(text);
  });

  it("liest den Windows-Zeichensatz mit richtigen Umlauten", () => {
    expect(decodeText(Uint8Array.from(Buffer.from(text, "latin1")))).toBe(text);
  });
});

describe("Doppelklick", () => {
  it("führt dieselbe Aktion erst wieder aus, wenn die erste fertig ist, auch nach einem Fehler", async () => {
    const once = createOnce();
    let finish = () => {};
    const action = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const first = once("save", action);
    await once("save", action);
    expect(action).toHaveBeenCalledTimes(1);
    finish();
    await first;
    await expect(once("save", async () => { throw new Error("kaputt"); })).rejects.toThrow("kaputt");
    const again = vi.fn(async () => {});
    await once("save", again);
    expect(again).toHaveBeenCalledTimes(1);
  });
});

describe("Einstellungen im Browser", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gesperrter Speicher bringt die Seite nicht zum Absturz", () => {
    vi.stubGlobal("window", { get localStorage() { throw new Error("denied"); } });
    expect(readSetting("fnx-theme")).toBeNull();
    expect(() => writeSetting("fnx-theme", "dark")).not.toThrow();
  });
});

describe("Zwischenstände beim Abmelden", () => {
  beforeEach(() => {
    const store: Record<string, unknown> = {
      "fnx-draft:u1:p1": "{}",
      "fnx-draft:u1:p2": "{}",
      "fnx-draft:u2:p9": "{}",
      "fnx-draft:guest:schrank": "{}",
      "fnx-draft:guest-pending": "{}",
      "fnx-theme": "dark",
    };
    Object.defineProperty(store, "removeItem", { value: (k: string) => { delete store[k]; }, enumerable: false });
    vi.stubGlobal("localStorage", store);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("zählt und löscht nur die eigenen, nie die eines anderen Kontos", () => {
    expect(countUnsavedDrafts("u1")).toBe(3);
    clearUserLocalRecovery("u1");
    expect(Object.keys(localStorage).sort()).toEqual(["fnx-draft:u2:p9", "fnx-theme"]);
    expect(countUnsavedDrafts("u1")).toBe(0);
  });
});

describe("Sitzung in mehreren Tabs", () => {
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const calls: Array<{ url: string; csrf: string | null }> = [];
  const serve = (handler: (url: string, csrf: string | null) => Response) =>
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const csrf = new Headers(init.headers).get("x-csrf-token");
      calls.push({ url, csrf });
      return handler(url, csrf);
    });
  const changed = vi.fn();

  beforeEach(() => {
    calls.length = 0;
    changed.mockClear();
    setSession({ csrfToken: "alt", user: { id: "u1" } });
    setSessionChangedHandler(changed);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setSession();
  });

  const csrfServer = (userId: string) => (url: string, csrf: string | null) => {
    if (url.endsWith("/auth/me")) return answer(200, { authenticated: true, csrfToken: "neu", user: { id: userId } });
    return csrf === "neu" ? answer(200, { ok: true }) : answer(403, { code: "CORE.CSRF_INVALID", message: "x" });
  };

  it("holt ein neues Token und wiederholt die Anfrage einmal", async () => {
    serve(csrfServer("u1"));
    await expect(apiRequest("/projects", { method: "POST" })).resolves.toEqual({ ok: true });
    expect(calls.map((c) => c.csrf)).toEqual(["alt", null, "neu"]);
    expect(changed).not.toHaveBeenCalled();
  });

  it("wiederholt nichts unter einem anderen Konto, meldet aber zuverlässig ab", async () => {
    serve(csrfServer("u2"));
    await expect(apiRequest("/projects", { method: "POST" })).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(2);
    expect(changed).toHaveBeenCalledTimes(1);
    await expect(apiRequest("/auth/logout", { method: "POST" })).resolves.toEqual({ ok: true });
  });

  it("legt bei einem Doppelklick nur ein Projekt an, verschiedene Anfragen laufen weiter nebeneinander", async () => {
    let n = 0;
    serve(() => answer(201, { projectId: `p${++n}` }));
    const create = (title: string) => apiRequest("/projects", { method: "POST", body: JSON.stringify({ title }) });
    const [a, b, c] = await Promise.all([create("A"), create("A"), create("B")]);
    expect(a).toEqual(b);
    expect(c).not.toEqual(a);
    expect(calls).toHaveLength(2);
    expect(await create("A")).not.toEqual(a);
  });

  it("wiederholt höchstens einmal", async () => {
    serve((url) => (url.endsWith("/auth/me") ? answer(200, { csrfToken: "neu", user: { id: "u1" } }) : answer(403, { code: "CORE.CSRF_INVALID" })));
    await expect(apiRequest("/projects", { method: "POST" })).rejects.toMatchObject({ code: "CORE.CSRF_INVALID" });
    expect(calls).toHaveLength(3);
  });

  it("meldet eine abgelaufene Sitzung, aber kein falsches Passwort", async () => {
    serve(() => answer(401, { code: "CORE.AUTH_REQUIRED", message: "Anmeldung erforderlich." }));
    await expect(apiRequest("/projects")).rejects.toMatchObject({ status: 401 });
    expect(changed).toHaveBeenCalledTimes(1);
    serve(() => answer(401, { code: "CORE.INVALID_CREDENTIALS", message: "falsch" }));
    await expect(apiRequest("/auth/login", { method: "POST" })).rejects.toMatchObject({ status: 401 });
    setSession();
    serve(() => answer(401, { code: "CORE.AUTH_REQUIRED" }));
    await expect(apiRequest("/projects")).rejects.toMatchObject({ status: 401 });
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe("Lesbarkeit der Farben (WCAG AA)", () => {
  type Color = [number, number, number, number];
  const css = readFileSync(new URL("../packages/ui/src/tokens.css", import.meta.url), "utf8");
  const vars = (selector: string) => {
    const from = css.indexOf(selector);
    return Object.fromEntries([...css.slice(from, css.indexOf("}", from)).matchAll(/(--fnx-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
  };
  const light = vars(":root {");
  const themes = { hell: light, dunkel: { ...light, ...vars(':root[data-theme="dark"]') } };
  const parse = (s: string): Color => {
    const n = s[0] === "#" ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : s.match(/[\d.]+/g)!.map(Number);
    return [n[0]!, n[1]!, n[2]!, n[3] ?? 1];
  };
  const over = (a: Color, b: Color): Color => [0, 1, 2].map((i) => a[i]! * a[3] + b[i]! * (1 - a[3])).concat(1) as Color;
  const luminance = (c: Color) => {
    const f = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const contrast = (a: Color, b: Color) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
    return (x + 0.05) / (y + 0.05);
  };

  it.each(Object.entries(themes))("%s: Text mindestens 4,5:1, Feldrand mindestens 3:1", (_name, theme) => {
    const color = (name: string) => parse(theme[`--fnx-${name}`]!);
    for (const base of ["bg", "surface", "surface-muted"]) {
      for (const text of ["text", "text-muted", "accent", "success", "warn", "error"]) {
        expect(contrast(color(text), color(base)), `${text} auf ${base}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const tone of ["accent", "success", "warn", "error"]) {
        expect(contrast(color(tone), over(color(`${tone}-soft`), color(base))), `${tone} auf ${tone}-soft/${base}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(over(color("border-field"), color(base)), color(base)), `Feldrand auf ${base}`).toBeGreaterThanOrEqual(3);
    }
  });
});
