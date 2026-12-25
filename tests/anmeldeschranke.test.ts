import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import jpeg from "jpeg-js";
import { CABINET_TEMPLATES, SPIN_COLUMNS, SPIN_FRAME, SPIN_STRIPS, guestParameters } from "../packages/contracts/src/index.js";
import { tagBodyBounds } from "../apps/web/src/keychain-adapter.js";
import { estimateMaterial, planColors } from "../packages/ui/src/print-help.js";
import { ForgeDatabase } from "../packages/core/src/db.js";
import { createApiApp } from "../apps/api/src/app.js";
import { memberHeaders } from "./member.js";

const PUBLIC = "/api/v1/public";
const TEMPLATE = `${PUBLIC}/collections/hinge-box-klassisch`;
const PLOTTER = `${PUBLIC}/collections/papier-praege-klappform-visitenkarte`;

describe("Anmeldeschranke: Gäste sehen alles, tun braucht ein Konto", () => {
  /** Everything a visitor used to be able to do. */
  const actions: Array<[string, string, object?]> = [
    ["POST", `${TEMPLATE}/preview`, { parameters: { widthMm: 71 } }],
    ["POST", `${TEMPLATE}/preview`, { parameters: {} }],
    ["POST", `${TEMPLATE}/export`, { format: "stl" }],
    ["POST", `${TEMPLATE}/export`, { format: "3mf", parameters: { widthMm: 71 } }],
    ["POST", `${PLOTTER}/plotter`, { format: "svg" }],
    ["POST", `${PUBLIC}/cabinet/preview`, { plan: CABINET_TEMPLATES[0]!.plan() }],
    ["POST", `${PUBLIC}/cabinet/preview`, { template: CABINET_TEMPLATES[0]!.id }],
    ["POST", `${PUBLIC}/cabinet/package`, { plan: CABINET_TEMPLATES[0]!.plan() }],
    ["POST", `${PUBLIC}/cabinet/package`, { template: CABINET_TEMPLATES[0]!.id }],
    ["POST", `${PUBLIC}/svg/analyze`, { svgText: "<svg/>" }],
    ["POST", `${PUBLIC}/design/text`, { text: "Hallo" }],
    ["POST", `${PUBLIC}/design/trace`, { svg: "<svg/>" }],
    ["POST", `${PUBLIC}/design/combine`, { operation: "union", shapes: [] }],
    ["POST", `${PUBLIC}/text-check`, { texts: ["Hallo"] }],
    ["GET", `${PUBLIC}/keychain-tags/surprise?seed=1`],
    ["POST", "/api/v1/projects/from-public/hinge-box-klassisch", {}],
    ["POST", "/api/v1/catalog/hinge-box-klassisch/like", {}],
  ];

  it("weist Gäste und unbestätigte Konten überall ab, wo etwas geändert, gerechnet oder geladen wird", async () => {
    const api = createApiApp();
    const password = "Testkonto-Passwort-1";
    api.platform.identity.register({ email: "neu@test.local", password, displayName: "Neu" });
    const { sessionToken, csrfToken } = api.platform.identity.login({ email: "neu@test.local", password });
    const unconfirmed = { cookie: `fnx_session=${sessionToken}`, "x-csrf-token": csrfToken };
    for (const [method, url, payload] of actions) {
      const guest = await api.app.inject({ method: method as "GET", url, payload });
      expect([guest.statusCode, guest.json().code], url).toEqual([401, "CORE.AUTH_REQUIRED"]);
      expect((await api.app.inject({ method: method as "GET", url, payload, headers: unconfirmed })).statusCode, url).toBe(403);
    }
    await api.app.close();
  });

  it("zeigt Gästen Vorlagen mit Hinweisen und Kennzahlen, aber ohne Modelldaten", async () => {
    const api = createApiApp();
    const get = (url: string) => api.app.inject({ url });
    for (const url of [`${PUBLIC}/home`, `${PUBLIC}/collections`, TEMPLATE, `${TEMPLATE}/customizer`, `${PUBLIC}/fonts`, `${PUBLIC}/symbols`, `${PUBLIC}/foundation`]) {
      expect((await get(url)).statusCode, url).toBe(200);
    }
    const headers = memberHeaders(api);
    const show = async (as?: typeof headers) => (await api.app.inject({ method: "POST", url: `${PLOTTER}/preview`, headers: as, payload: { fullCheck: true } })).json();
    const [guest, member] = [await show(), await show(headers)];
    expect(member.metadata.plotterSvg).toContain("<svg");
    expect(member.parts[0].mesh.positions.length).toBeGreaterThan(0);
    expect(guest.parts.map((p: { partId: string }) => p.partId)).toEqual(member.parts.map((p: { partId: string }) => p.partId));
    expect(guest.metadata.qualityGates).toEqual(member.metadata.qualityGates);
    // The estimate next to the pictures is the same as with an account
    expect(estimateMaterial(guest.parts, "PLA", 15, 20)).toEqual(estimateMaterial(member.parts, "PLA", 15, 20));
    expect(planColors(guest.parts)).toEqual(planColors(member.parts));

    /** Long rows of numbers and drawings are geometry, whatever they are called. */
    const geometryIn = (value: unknown, path = ""): string[] => {
      if (typeof value === "string") return /<svg|SECTION|[ML]-?[\d.]+[ ,]-?[\d.]+|(?:-?\d+,-?\d+ ){4}/.test(value) ? [path] : [];
      if (Array.isArray(value) && (value.length > 16 || Array.isArray(value[4])) && value.every((v) => typeof v === "number" || Array.isArray(v))) return [path];
      return value && typeof value === "object" ? Object.entries(value).flatMap(([key, v]) => (key === "heights" ? [] : geometryIn(v, `${path}.${key}`))) : [];
    };
    expect(geometryIn(member)).not.toEqual([]);
    // Drawn outlines in the settings: only their size is left
    expect((await api.app.inject({ url: `${PUBLIC}/collections/anhaenger-eigene-form/customizer`, headers })).headers["cache-control"]).toBe("private, no-store");
    const settingsOf = async (slug: string, as?: typeof headers) => (await api.app.inject({ url: `${PUBLIC}/collections/${slug}/customizer`, headers: as })).json().customizer.parameters;
    for (const { slug } of api.platform.catalog.queryPublicCollections({ limit: "all" }).items) {
      const { parameters } = api.platform.catalog.getPublishedRecipeForPublicCustomizer(slug)!;
      expect(geometryIn(guestParameters(parameters)), slug).toEqual([]);
    }
    for (const slug of ["anhaenger-eigene-form", "spiel-pokerchip-klassisch"]) {
      expect(geometryIn(await settingsOf(slug)), slug).toEqual([]);
      expect(geometryIn(await settingsOf(slug, headers)), slug).not.toEqual([]);
      const detail = `${PUBLIC}/collections/${slug}`;
      expect(geometryIn((await api.app.inject({ url: detail })).json()), slug).toEqual([]);
    }
    const [shownLayers, realLayers] = [(await settingsOf("anhaenger-eigene-form")).layers, (await settingsOf("anhaenger-eigene-form", headers)).layers];
    expect(tagBodyBounds(shownLayers).x1).toBeCloseTo(tagBodyBounds(realLayers).x1, 1);

    const oneOfEach = new Map(api.platform.catalog.queryPublicCollections({ limit: "all" }).items.map((item) => [`${item.moduleId}/${item.category}`, item.slug]));
    expect(oneOfEach.size).toBeGreaterThan(9);
    for (const slug of oneOfEach.values()) {
      const res = await api.app.inject({ method: "POST", url: `${PUBLIC}/collections/${slug}/preview`, payload: {} });
      expect(res.json().parts.length, slug).toBeGreaterThan(0);
      expect(geometryIn(res.json()), slug).toEqual([]);
    }
    await api.app.close();
  }, 60_000);

  it("zeigt Gästen eine volle Drehung als Bilder, auch von den Schrankvorlagen", async () => {
    const api = createApiApp();
    const { pictureKey } = (await api.app.inject({ url: `${TEMPLATE}/customizer` })).json().customizer;
    const strip = async (url: string) => {
      const res = await api.app.inject({ url });
      expect([res.statusCode, res.headers["content-type"]], url).toEqual([200, "image/jpeg"]);
      const { width, height } = jpeg.decode(res.rawPayload);
      expect([width, height], url).toEqual([SPIN_FRAME.width * SPIN_COLUMNS, SPIN_FRAME.height]);
      return res;
    };
    const first = await strip(`${TEMPLATE}/spin/0?v=${pictureKey}`);
    expect(first.headers["cache-control"]).toContain("immutable");
    expect((await strip(`${TEMPLATE}/spin/3`)).rawPayload.equals(first.rawPayload)).toBe(false);
    expect((await api.app.inject({ url: `${TEMPLATE}/spin/0`, headers: { "if-none-match": String(first.headers.etag) } })).statusCode).toBe(304);
    await strip(`${PUBLIC}/cabinet/templates/${CABINET_TEMPLATES[0]!.id}/spin/0`);
    for (const url of [`${TEMPLATE}/spin/${SPIN_STRIPS}`, `${TEMPLATE}/spin/x`, `${PUBLIC}/collections/gibt-es-nicht/spin/0`, `${PUBLIC}/cabinet/templates/gibt-es-nicht/spin/0`]) {
      expect((await api.app.inject({ url })).statusCode, url).toBe(404);
    }
    await api.app.close();
  }, 60_000);

  it("lässt bei Drehansichten Platz für andere, wenn ein Gast viele auf einmal will", async () => {
    const api = createApiApp();
    const slugs = api.platform.catalog.queryPublicCollections({ limit: "all" }).items.filter((i) => i.moduleId === "keychain-tags").slice(0, 4).map((i) => i.slug);
    const strip = async (slug: string, n: number, remoteAddress: string) => (await api.app.inject({ url: `${PUBLIC}/collections/${slug}/spin/${n}`, remoteAddress })).statusCode;
    const greedy = slugs.flatMap((slug) => Array.from({ length: SPIN_STRIPS }, (_, n) => strip(slug, n, "203.0.113.1")));
    const other = strip("spiel-pokerchip-klassisch", 0, "203.0.113.2");
    const answers = await Promise.all(greedy);
    expect(answers.filter((s) => s === 200)).toHaveLength(18);
    expect(answers.filter((s) => s === 429)).toHaveLength(6);
    expect(await other).toBe(200);
    // Drawn strips make room again
    expect(await strip(slugs[3]!, 5, "203.0.113.1")).toBe(200);
  }, 120_000);

  it("kennt jeden öffentlichen Weg: entweder zum Ansehen oder hier als gesperrt geprüft", () => {
    const source = readFileSync(join(import.meta.dirname, "../apps/api/src/app.ts"), "utf8");
    const routes = [...source.matchAll(/app\.(get|post|put|patch|delete)\(\s*"\/api\/v1\/public([^"]*)"/g)].map((m) => `${m[1]!.toUpperCase()} ${m[2]}`);
    const looking = [
      "GET /home", "GET /collections", "GET /collections/random", "GET /collections/:slug", "GET /collections/:slug/thumbnail.png",
      "GET /collections/:slug/customizer", "GET /collections/:slug/spin/:strip", "GET /cabinet/templates/:id/spin/:strip", "GET /share-qr.svg", "GET /faq", "GET /fonts", "GET /symbols", "GET /foundation", "GET /services",
      "POST /takedown-reports",
    ];
    const locked = actions.filter(([, url]) => url.startsWith(PUBLIC)).map(([method, url]) => `${method} ${url.slice(PUBLIC.length).split("?")[0]!.replace(/^\/collections\/[^/]+/, "/collections/:slug")}`);
    expect([...routes].sort()).toEqual([...new Set([...looking, ...locked])].sort());
  });

  it("lässt Rechtsverstöße weiter ohne Konto melden", async () => {
    const api = createApiApp();
    const res = await api.app.inject({ method: "POST", url: `${PUBLIC}/takedown-reports`, payload: {
      reporterName: "Musterverein e. V.", reporterEmail: "recht@musterverein.test", reporterRole: "rights_holder",
      targetUrlOrSlug: "/collections/hinge-box-klassisch", reasonCategory: "trademark",
      description: "Unbefugte Nutzung einer eingetragenen Vereinsmarke in einer öffentlichen Sammlung.", goodFaithConfirmed: true,
    } });
    expect(res.statusCode).toBe(201);
    await api.app.close();
  });

  it("ersetzt die alte Antwort zu den Kosten, aber keine selbst geschriebene", () => {
    const db = new ForgeDatabase(":memory:");
    const old = "Ja. Alle normalen Funktionen — einschließlich eigener Projekte, Versionen, Passproben sowie STL- und 3MF-Export — sind ohne Abo, Credits oder Wasserzeichen kostenlos.";
    const add = db.db.prepare("INSERT INTO faq_entries (id, locale, question, answer, sort_order, status, updated_at) VALUES (?, 'de', 'Frage', ?, 1, 'published', '2026-01-01')");
    const answer = () => (db.db.prepare("SELECT answer FROM faq_entries WHERE id = 'faq-free'").get() as { answer: string }).answer;
    const again = () => {
      db.db.prepare("DELETE FROM _migrations WHERE id = '014_faq_account_needed'").run();
      (db as unknown as { migrate(): void }).migrate();
    };
    add.run("faq-free", old);
    again();
    expect(answer()).toContain("Zurzeit nichts.");
    db.db.prepare("UPDATE faq_entries SET answer = 'Eigene Antwort' WHERE id = 'faq-free'").run();
    again();
    expect(answer()).toBe("Eigene Antwort");
    db.close();
  });
});
