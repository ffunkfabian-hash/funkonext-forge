import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { accountStateLabel, moduleLabel, partRoleLabel, SHAPE_CATEGORIES, SHAPE_LIBRARY, SYMBOL_GROUPS, TextTranslator, setActiveTranslator, textLocale, tr, type TextDictionary } from "@funkonext/contracts";
import { describeNumberCorrection, describeNumberRange, formatNumberInput, parseNumberInput } from "../packages/ui/src/helpers.js";
import { MemoryPrivateObjectStore } from "@funkonext/core";
import { createApiApp } from "../apps/api/src/app.js";
import { getParametricCatalogLibrary } from "../apps/api/src/catalog-library.js";
import { mailText } from "../packages/core/src/mail-texts.js";
import { jsx, jsxs } from "../packages/ui/src/i18n/jsx-runtime.js";
import { collectTexts } from "../scripts/i18n-texts.js";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../packages/contracts/src/locales/${name}`, import.meta.url), "utf8")) as TextDictionary;
const texts = read("en.json");
const catalog = read("en-catalog.json");
const slots = (text: string) => [...new Set(text.match(/\{\d\}/g) ?? [])].sort().join();

afterEach(() => setActiveTranslator(null));

describe("Englische Oberfläche", () => {
  it("kennt jeden Text aus dem Quelltext", () => {
    const missing = collectTexts().filter((t) => !(t.text in texts) && !(t.text in catalog)).map((t) => `${t.file}:${t.line} ${t.text}`);
    // Neue Texte in packages/contracts/src/locales/en.json ergänzen, siehe scripts/i18n-texts.ts
    expect(missing).toEqual([]);
  });

  it("behält in jeder Übersetzung die wechselnden Teile und lässt nichts leer", () => {
    for (const [key, text] of [...Object.entries(texts), ...Object.entries(catalog)]) {
      expect(slots(text), key).toBe(slots(key));
      expect(text.trim(), key).not.toBe("");
    }
  });

  it("kennt die Namen der Formen und Symbolgruppen, die erst zur Laufzeit zusammenkommen", () => {
    const translator = new TextTranslator(catalog, texts);
    const names = [...SHAPE_LIBRARY.map((s) => s.label), ...SHAPE_CATEGORIES, ...SYMBOL_GROUPS.flatMap((g) => [g.label, ...g.groups]),
      ...["labels", "spare-parts", "swap-tags", "stamp-craft", "hinge-box", "brick-builder", "gadgets-3d", "din-signs", "organizer-systems", "tabletop-games", "keychain-tags", "core-reference-coupon", "cabinet-planner", "other"].map(moduleLabel),
      ...["active", "pending_verification", "deletion_pending", "suspended", "other"].map(accountStateLabel), ...["body", "insert", "hardware_reference", "fit_coupon", "other"].map(partRoleLabel)];
    expect(names.filter((name) => translator.translate(name) === null)).toEqual([]);
  });

  it("lässt an keiner Auswahl den übersetzten Text als Wert stehen", () => {
    const found = ["apps/web/src", "packages/ui/src"].flatMap((dir) =>
      (readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true }) as string[])
        .filter((file) => file.endsWith(".tsx"))
        .flatMap((file) => (readFileSync(new URL(`../${dir}/${file.replaceAll("\\", "/")}`, import.meta.url), "utf8").match(/<option\b(?![^>]*\bvalue=)[^>]*>/g) ?? []).map((tag) => `${file}: ${tag}`))
    );
    expect(found).toEqual([]);
  });

  it("bleibt bei Texten schnell, die ein Muster mit Absicht ausbremsen sollen", () => {
    const translator = new TextTranslator(catalog, texts);
    const parts = [" ist zu , auf  gesetzt.", "5 abc prüfen · ", "Der Wert 5 ist zu groß, auf 4 gesetzt. ", "Farbe ", " · ", "(("];
    const start = performance.now();
    for (const part of parts) for (const length of [300, 900, 3000]) translator.translate(part.repeat(length / part.length));
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it("nimmt das Muster, das den ganzen Text versteht", () => {
    const translator = new TextTranslator(catalog, texts);
    expect(translator.translate("Gridfinity-Grundplatte 3×3 (126×126 mm, Magnet-Sockel) teilen")).toBe("Share Gridfinity baseplate 3×3 (126×126 mm, magnet base)");
    expect(translator.translate("Gridfinity-Grundplatte 3×4")).toBe("Gridfinity baseplate 3×4");
    // Every catalog title keeps its translation inside the label of a button
    const titles = getParametricCatalogLibrary().map((entry) => entry.title);
    const wrong = titles.filter((title) => translator.translate(`„${title}“ teilen`) !== `Share “${translator.translate(title) ?? title}”`);
    expect(wrong.slice(0, 20)).toEqual([]);
    expect(translator.translate("Erikas Halter teilen")).toBe("Share Erikas Halter");
  });

  it("schreibt Sätze von Mitgliedern nicht mit kurzen Mustern um", () => {
    const translator = new TextTranslator(catalog, texts);
    for (const text of ["Hallo, der Halter bricht nach zwei Tagen. Kannst du bitte die Wandstärke prüfen", "Ich möchte jetzt endlich mein altes Projekt vom Sommer löschen"]) {
      expect(translator.translate(text)).toBeNull();
    }
    // A long title does not keep the words around it from being translated
    expect(translator.translate("„Mein sehr langer Halter für die Bohrer im Keller“ ausblenden?")).toBe("Hide “Mein sehr langer Halter für die Bohrer im Keller”?");
  });

  it("übersetzt Titel und Beschreibung aller Katalogmodelle", () => {
    const translator = new TextTranslator(catalog, texts);
    const german = new Set<string>();
    for (const entry of getParametricCatalogLibrary()) {
      for (const text of [entry.title, entry.summary, entry.useCase, entry.category, entry.subcategory ?? ""]) {
        if (/\p{L}{2,}/u.test(text) && translator.translate(text) === null) german.add(text);
      }
    }
    expect([...german].slice(0, 30)).toEqual([]);
  });
});

describe("Übersetzen beim Zeichnen", () => {
  const dictionary: TextDictionary = {
    "Noch {0} Teile": "{0} parts left",
    "{1} von {0}": "{0}: {1}",
    Rund: "Round",
    Speichern: "Save",
    "Farbe {0}": "Color {0}",
    Rot: "Red",
  };
  const start = () => setActiveTranslator(new TextTranslator(dictionary), "en-US");
  const html = (type: any, props: any) => renderToStaticMarkup((Array.isArray(props.children) ? jsxs : jsx)(type, props, undefined) as any);

  it("lässt auf Deutsch alles, wie es ist", () => {
    expect(html("p", { children: ["Noch ", 3, " Teile"] })).toBe("<p>Noch 3 Teile</p>");
    expect(tr("Speichern")).toBe("Speichern");
    expect(textLocale()).toBe("de-DE");
  });

  it("setzt zerlegte Sätze zusammen, auch neben Elementen und leeren Stellen", () => {
    start();
    expect(html("p", { children: ["Noch ", 3, " Teile"] })).toBe("<p>3 parts left</p>");
    expect(html("p", { children: [false, "Speichern", createElement("b", { key: 1 }, "x"), " Rund"] })).toBe("<p>Save<b>x</b> Round</p>");
    expect(html("p", { children: ["Vorlage ", "Rund"] })).toBe("<p>Vorlage Round</p>");
  });

  it("übersetzt lesbare Attribute, aber weder Werte noch Klassen noch Eigenes von Mitgliedern", () => {
    start();
    expect(html("input", { title: "Speichern", value: "Speichern", className: "Rund", readOnly: true })).toBe('<input title="Save" class="Rund" readOnly="" value="Speichern"/>');
    expect(html("p", { translate: "no", children: "Speichern" })).toBe('<p translate="no">Speichern</p>');
    expect(html("code", { children: "Rund" })).toBe("<code>Rund</code>");
  });

  it("übersetzt eingesetzte Wörter und passt Zahlen an", () => {
    start();
    expect(tr("Farbe Rot")).toBe("Color Red");
    expect(tr("Noch 12,5 Teile")).toBe("12.5 parts left");
    expect(tr("Noch 6.612 Teile")).toBe("6,612 parts left");
    expect(tr("Rund · 12,5 · Unbekannt")).toBe("Round · 12.5 · Unbekannt");
    // "8,139" kommt schon englisch aus dem Browser und darf nicht zu 8.139 werden
    expect(tr("Noch 8,139 Teile")).toBe("8,139 parts left");
    expect(tr("Noch 0,125 Teile")).toBe("0.125 parts left");
    expect(tr("92,7 × 18 × 4,8 mm")).toBe("92.7 × 18 × 4.8 mm");
    expect(tr("24. Dezember 2026 um 15:30 Uhr")).toBe("December 24, 2026 at 15:30");
    expect(tr("a von b")).toBe("b: a");
  });
});

describe("Zahlenfelder", () => {
  it("schreiben und lesen Zahlen in der gewählten Sprache", () => {
    expect([formatNumberInput(12.5), describeNumberRange(5.5, 20.5, "mm"), parseNumberInput("1,500")]).toEqual(["12,5", "5,5–20,5 mm", 1.5]);
    setActiveTranslator(new TextTranslator(texts), "en-US");
    expect([formatNumberInput(12.5), describeNumberRange(5.5, 20.5, "mm"), parseNumberInput("12,5")]).toEqual(["12.5", "5.5–20.5 mm", 12.5]);
    // Fifteen hundred, not one and a half
    expect(parseNumberInput("1,500")).toBeNull();
    expect(tr(describeNumberRange(0.5, undefined, "mm")!)).toBe("from 0.5 mm");
    expect(tr(describeNumberRange(undefined, 12.5, "mm")!)).toBe("up to 12.5 mm");
    expect(tr(describeNumberCorrection("99", 5, 0, 20.5, "mm")!)).toBe("99 mm is too large, set to 20.5 mm.");
  });
});

describe("Sprache auf dem Server", () => {
  it("findet Modelle mit englischen Wörtern nur in der englischen Suche", async () => {
    const { app } = createApiApp({ dbPath: ":memory:", objectStore: new MemoryPrivateObjectStore() } as any);
    const search = async (query: string) => (await app.inject(`/api/v1/public/collections?${query}`)).json().total as number;
    try {
      expect(await search("q=strawberry")).toBe(0);
      expect(await search("q=strawberry&lang=en")).toBeGreaterThan(0);
      // Also in the description, as the German search does
      expect(await search("q=multicolor&lang=en")).toBeGreaterThan(100);
      expect(await search("q=egal&q=erdbeere")).toBe(await search("q=erdbeere"));
      expect(await search("q=erdbeere&lang=en")).toBe(await search("q=erdbeere"));
    } finally {
      await app.close();
    }
  });

  it("schreibt Mails auf Englisch, wenn das Konto die Seite so benutzt", () => {
    expect(mailText("reset_password", "en")?.subject).toMatch(/^Reset/);
    expect(mailText("reset_password", "fr")?.subject).toMatch(/^Passwort/);
    expect(mailText("toString", "en")).toBeNull();
  });
});
