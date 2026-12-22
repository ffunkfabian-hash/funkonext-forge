import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SELECTABLE_LOCALES, friendlyErrorMessage, issueUserText, resolveSelectableLocale } from "../packages/contracts/src/i18n.js";
import {
  CHUNK_RELOAD_KEY,
  CHUNK_RELOAD_WINDOW_MS,
  buildShareLinkPath,
  claimChunkAutoReload,
  contrastRatio,
  evaluateNumberInput,
  formatLongDateDe,
  formatNumberInput,
  isChunkLoadError,
  isKnownRoute,
  parseNumberInput,
  readShareCode,
  resolveNumberBlur,
  resolveNumberTyping,
  resolveThumbnailUrl,
  withThumbnailSize,
} from "../packages/ui/src/helpers.js";

const ROOT = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const webSources = readdirSync(join(ROOT, "apps/web/src"))
  .filter((f) => /\.(tsx?|css)$/.test(f))
  .map((f) => ({ file: f, text: read(`apps/web/src/${f}`) }));

describe("G11 Zahlenfeld: leere und ungültige Eingaben werden nie zu 0 oder zum Minimum", () => {
  it("liest Komma und Punkt, lehnt Leeres und Unsinn ab", () => {
    expect(parseNumberInput("12,5")).toBe(12.5);
    expect(parseNumberInput(" 12.5 ")).toBe(12.5);
    expect(parseNumberInput("-3")).toBe(-3);
    expect(parseNumberInput("7,")).toBe(7);
    expect(parseNumberInput("")).toBeNull();
    expect(parseNumberInput("   ")).toBeNull();
    expect(parseNumberInput("abc")).toBeNull();
    expect(parseNumberInput("1,2,3")).toBeNull();
    expect(parseNumberInput("1e5")).toBeNull();
    expect(parseNumberInput("-")).toBeNull();
  });

  it("übernimmt beim Tippen nur gültige Werte im Bereich", () => {
    expect(resolveNumberTyping("", 14, 120)).toBeNull();
    expect(resolveNumberTyping("1", 14, 120)).toBeNull(); // auf dem Weg zu 14 oder 120: noch nichts übernehmen
    expect(resolveNumberTyping("14", 14, 120)).toBe(14);
    expect(resolveNumberTyping("99,5", 14, 120)).toBe(99.5);
    expect(resolveNumberTyping("121", 14, 120)).toBeNull();
  });

  it("begrenzt erst beim Verlassen; leer/ungültig behält den bisherigen Wert (nicht das Minimum)", () => {
    expect(resolveNumberBlur("", 62, 28, 200)).toEqual({ value: 62, text: "62", changed: false });
    expect(resolveNumberBlur("abc", 62, 28, 200).value).toBe(62);
    expect(resolveNumberBlur("5", 62, 28, 200)).toEqual({ value: 28, text: "28", changed: true });
    expect(resolveNumberBlur("999", 62, 28, 200).value).toBe(200);
    expect(resolveNumberBlur("0,35", 0.3, 0.2, 0.6)).toEqual({ value: 0.35, text: "0,35", changed: true });
  });

  it("bewertet den Feldzustand", () => {
    expect(evaluateNumberInput("", 1, 5).kind).toBe("empty");
    expect(evaluateNumberInput("x", 1, 5).kind).toBe("invalid");
    expect(evaluateNumberInput("9", 1, 5).kind).toBe("out_of_range");
    expect(evaluateNumberInput("3", 1, 5).kind).toBe("ok");
    expect(formatNumberInput(0.3500001)).toBe("0,35");
  });

  it("kein Studio-Feld rechnet mehr Number('') zu 0", () => {
    for (const { file, text } of webSources.filter((s) => s.file.endsWith(".tsx"))) {
      expect(text, file).not.toMatch(/const (num|parseNum) = \(raw: string/);
      expect(text, file).not.toContain('type="number"');
    }
  });
});

describe("F2 Vorschaubild-Adresse kommt vom Server", () => {
  it("nutzt thumbnailUrl des Eintrags und hängt size korrekt an", () => {
    const item = { slug: "a-b", thumbnailUrl: "/api/v1/public/collections/a-b/thumbnail.png?v=abc123" };
    expect(resolveThumbnailUrl(item, "collection")).toBe("/api/v1/public/collections/a-b/thumbnail.png?v=abc123");
    expect(resolveThumbnailUrl(item, "collection", "lg")).toBe("/api/v1/public/collections/a-b/thumbnail.png?v=abc123&size=lg");
    expect(withThumbnailSize("/x.png?v=1&size=sm", "lg")).toBe("/x.png?v=1&size=lg");
  });

  it("Rückfall ohne v-Kennung, Studio und Katalog getrennt", () => {
    expect(resolveThumbnailUrl({ slug: "mein slug" }, "collection")).toBe("/api/v1/public/collections/mein%20slug/thumbnail.png");
    expect(resolveThumbnailUrl({ slug: "x" }, "studio", "lg")).toBe("/api/v1/studio/templates/x/thumbnail.png?size=lg");
    expect(resolveThumbnailUrl({ slug: "x", thumbnailUrl: "" }, "studio")).not.toContain("v=");
  });

  it("im Web steht kein fest verdrahtetes v5 mehr", () => {
    for (const { file, text } of webSources) {
      expect(text, file).not.toMatch(/thumbnail\.png\?v=/);
      expect(text, file).not.toMatch(/\bv=v5\b/);
    }
  });
});

describe("F1 Neuladen nach fehlendem Chunk: genau einmal", () => {
  const makeStorage = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  it("erkennt Chunk-Ladefehler der gängigen Browser", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://x/assets/a.js"))).toBe(true);
    expect(isChunkLoadError(new Error("error loading dynamically imported module"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError({ name: "ChunkLoadError", message: "x" })).toBe(true);
    expect(isChunkLoadError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it("lädt einmal automatisch neu, dann nie in einer Schleife", () => {
    const st = makeStorage();
    expect(claimChunkAutoReload(st, 1_000_000)).toBe(true);
    expect(st.getItem(CHUNK_RELOAD_KEY)).toBe("1000000");
    expect(claimChunkAutoReload(st, 1_000_000 + 5_000)).toBe(false);
    expect(claimChunkAutoReload(st, 1_000_000 + CHUNK_RELOAD_WINDOW_MS - 1)).toBe(false);
    expect(claimChunkAutoReload(st, 1_000_000 + CHUNK_RELOAD_WINDOW_MS + 1)).toBe(true);
  });

  it("ohne nutzbaren sessionStorage wird nie automatisch neu geladen", () => {
    expect(claimChunkAutoReload(null)).toBe(false);
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(claimChunkAutoReload(broken as never)).toBe(false);
  });

  it("unbekannte Pfade sind keine Ansicht (404), bekannte schon", () => {
    expect(isKnownRoute("/")).toBe(true);
    expect(isKnownRoute("/collections/hinge-box")).toBe(true);
    expect(isKnownRoute("/app/projects/p1")).toBe(true);
    expect(isKnownRoute("/app/create/hinge-box")).toBe(true);
    expect(isKnownRoute("/faq/")).toBe(true);
    expect(isKnownRoute("/gibt-es-nicht")).toBe(false);
    expect(isKnownRoute("/collections/a/b")).toBe(false);
    expect(isKnownRoute("/app/zzz")).toBe(false);
  });

  it("jeder Generator im Menü führt auf eine bekannte Ansicht", () => {
    const paths = [...read("apps/web/src/generators.tsx").matchAll(/path: "([^"]+)"/g)].map((m) => m[1]!);
    expect(paths.length).toBeGreaterThanOrEqual(11);
    expect(paths.filter((path) => !isKnownRoute(path))).toEqual([]);
  });
});

describe("F4/F7 Gestaltung: Kontrast und mobile Fußleiste", () => {
  const css = read("packages/ui/src/tokens.css");
  const block = (selector: string) => {
    const start = css.indexOf(selector);
    return css.slice(start, css.indexOf("\n}", start));
  };
  const light = block(":root {");
  const dark = block(':root[data-theme="dark"] {');
  const token = (b: string, name: string) => b.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]?.trim() ?? "";
  const stops = (b: string, name: string) => token(b, name).match(/#[0-9a-fA-F]{6}/g) ?? [];

  it("Rechenhilfe stimmt (alter Stand: Weiß auf #f97316 war 2,8:1)", () => {
    expect(contrastRatio("#ffffff", "#f97316")).toBeCloseTo(2.8, 1);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
  });

  it.each([
    ["hell", light],
    ["dunkel", dark],
  ])("orange Flächen erreichen 4,5:1 (%s), normal und beim Überfahren", (_name, b) => {
    const ink = token(b, "--fnx-on-accent");
    expect(ink).toMatch(/^#[0-9a-fA-F]{6}$/);
    for (const prop of ["--fnx-grad-accent", "--fnx-grad-accent-hover"]) {
      const s = stops(b, prop);
      expect(s.length, prop).toBeGreaterThanOrEqual(2);
      for (const color of s) expect(contrastRatio(ink, color), `${prop} ${color}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("Akzentfarbe als Text und Rand erreicht 4,5:1 auf Fläche und Hintergrund", () => {
    for (const [b, surface, bg] of [
      [light, token(light, "--fnx-surface"), token(light, "--fnx-bg")],
      [dark, token(dark, "--fnx-surface"), token(dark, "--fnx-bg")],
    ] as const) {
      const accent = token(b, "--fnx-accent");
      expect(contrastRatio(accent, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(accent, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keine harte Weiß-auf-Orange-Kombination mehr im Stylesheet", () => {
    expect(css).not.toMatch(/linear-gradient\(135deg, #f97316 0%, #ea580c 100%\)/);
  });

  it("die mobile Fußzeilen-Regel steht NACH der Grunddefinition (sonst überschreibt sie deren Padding)", () => {
    const base = css.indexOf("\n.fnx-footer {");
    const mobile = css.search(/@media \(max-width: 768px\) \{\s*\.fnx-footer \{\s*padding-bottom: calc\(/);
    expect(base).toBeGreaterThan(-1);
    expect(mobile).toBeGreaterThan(base);
    // und es gibt keine zweite, früher stehende mobile Fußzeilen-Regel mehr
    expect(css.match(/\.fnx-footer \{\s*padding-bottom/g)?.length).toBe(1);
  });
});

describe("F7 Texte und Sprachen", () => {
  it("Nutzer sehen nie einen Rohcode, wenn es eine Empfehlung oder Tabelle gibt", () => {
    const hinge = { code: "BOX.HINGE_CLEARANCE", messageKey: "BOX.HINGE_CLEARANCE" };
    const text = issueUserText(hinge);
    expect(text).not.toBe("BOX.HINGE_CLEARANCE");
    expect(text).toContain("Scharnierspiel");
    expect(issueUserText({ code: "X.Y", messageKey: "X.Y", suggestedAction: "Wähle eine dickere Wand." })).toBe("Wähle eine dickere Wand.");
    expect(issueUserText({ code: "X.UNBEKANNT", messageKey: "X.UNBEKANNT" })).not.toMatch(/X\.UNBEKANNT/);
    expect(issueUserText({ code: "BOX.WALL_RANGE", messageKey: "Wandstärke muss zwischen 1,2 und 6 mm liegen." })).toContain("Wandstärke");
  });

  it.each(["CORE.RATE_LIMIT_MFA", "CORE.MFA_REQUIRED", "CORE.REVISION_NOT_FOUND", "LABEL.SVG_TOO_COMPLEX", "LABEL.SVG_TOO_LARGE", "CORE.BATCH_TOO_LARGE"])(
    "neuer Code %s hat einen deutschen Text",
    (code) => {
      const t = friendlyErrorMessage(code, "RAW_ENGLISH");
      expect(t).not.toBe("RAW_ENGLISH");
      expect(t).not.toBe(code);
      expect(t.length).toBeGreaterThan(20);
    }
  );

  it("eine Meldung, die nur aus dem Rohcode besteht, wird nie angezeigt", () => {
    expect(friendlyErrorMessage("CORE.INTERNAL_ERROR", "CORE.PROJECT_NOT_FOUND")).toMatch(/Projekt/);
    expect(friendlyErrorMessage("CORE.INTERNAL_ERROR", "CORE.IRGENDWAS_NEUES")).not.toMatch(/IRGENDWAS/);
  });

  it("unbekannte Codes behalten die Servermeldung", () => {
    expect(friendlyErrorMessage("CORE.NIE_GEHOERT", "Server sagt etwas")).toBe("Server sagt etwas");
    expect(friendlyErrorMessage(undefined, "")).toMatch(/Fehler/);
  });

  it("nur vollständig übersetzte Sprachen werden angeboten; andere gespeicherte Wahl fällt auf Deutsch zurück", () => {
    expect(SELECTABLE_LOCALES).toEqual(["de", "en"]);
    expect(resolveSelectableLocale("en")).toBe("en");
    expect(resolveSelectableLocale("nl")).toBe("de");
    expect(resolveSelectableLocale(null)).toBe("de");
    expect(resolveSelectableLocale("de")).toBe("de");
  });
});

describe("Freigabe-Links und Löschfrist", () => {
  it("baut und liest den Link", () => {
    const path = buildShareLinkPath("proj-1", "FF-ABCDE12345");
    expect(path).toBe("/app/projects/proj-1?shareCode=FF-ABCDE12345");
    expect(readShareCode("?shareCode=FF-ABCDE12345")).toBe("FF-ABCDE12345");
    expect(readShareCode("?shareCode=<script>")).toBeNull();
    expect(readShareCode("")).toBeNull();
  });

  it("der Rückkehr-Pfad besteht die serverseitige Prüfung", async () => {
    const { sanitizeInternalReturnTarget } = await import("../packages/core/src/identity.js");
    expect(sanitizeInternalReturnTarget(buildShareLinkPath("proj-1", "FF-ABCDE12345"))).toBe("/app/projects/proj-1?shareCode=FF-ABCDE12345");
  });

  it("zeigt das Löschdatum auf Deutsch", () => {
    expect(formatLongDateDe("2027-01-17T10:00:00.000Z")).toMatch(/17\. Januar 2027/);
    expect(formatLongDateDe(null)).toBe("");
    expect(formatLongDateDe("kaputt")).toBe("");
  });
});

describe("K3 toter Code ist entfernt", () => {
  it("MemberCommunityView, TemplatePicker und GLOSSARY_DE kommen nirgends mehr vor", () => {
    const files = [
      ...webSources.map((s) => s.text),
      read("packages/ui/src/EditorShell.tsx"),
      read("packages/ui/src/primitives.tsx"),
      read("packages/contracts/src/i18n.ts"),
    ].join("\n");
    expect(files).not.toMatch(/MemberCommunityView|TemplatePicker|GLOSSARY_DE/);
  });
});
