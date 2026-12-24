import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CABINET_TEMPLATES } from "../packages/contracts/src/index.js";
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
    ["POST", `${PUBLIC}/cabinet/package`, { plan: CABINET_TEMPLATES[0]!.plan() }],
    ["POST", `${PUBLIC}/cabinet/package`, { template: CABINET_TEMPLATES[0]!.id }],
    ["POST", `${PUBLIC}/svg/analyze`, { svgText: "<svg/>" }],
    ["POST", `${PUBLIC}/design/text`, { text: "Hallo" }],
    ["POST", `${PUBLIC}/design/trace`, { svg: "<svg/>" }],
    ["POST", `${PUBLIC}/design/combine`, { operation: "union", shapes: [] }],
    ["POST", `${PUBLIC}/text-check`, { text: "Hallo" }],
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

  it("zeigt Gästen jede Vorlage und jeden Schrankplan in 3D, ohne Schneidedatei", async () => {
    const api = createApiApp();
    const get = (url: string) => api.app.inject({ url });
    for (const url of [`${PUBLIC}/home`, `${PUBLIC}/collections`, TEMPLATE, `${TEMPLATE}/customizer`, `${PUBLIC}/fonts`, `${PUBLIC}/symbols`, `${PUBLIC}/foundation`]) {
      expect((await get(url)).statusCode, url).toBe(200);
    }
    const headers = memberHeaders(api);
    const show = async (as?: typeof headers) => (await api.app.inject({ method: "POST", url: `${PLOTTER}/preview`, headers: as, payload: { fullCheck: true } })).json();
    const [guest, member] = [await show(), await show(headers)];
    expect(guest.parts.length).toBeGreaterThan(0);
    expect(guest.parts).toEqual(member.parts);
    expect(member.metadata.plotterSvg).toContain("<svg");
    expect(JSON.stringify(guest)).not.toContain("plotterSvg");
    expect(JSON.stringify(guest)).not.toContain("plotterDxf");
    for (const template of CABINET_TEMPLATES) {
      const res = await api.app.inject({ method: "POST", url: `${PUBLIC}/cabinet/preview`, payload: { template: template.id } });
      expect(res.statusCode, template.id).toBe(200);
      expect(res.json().parts.length > 0, template.id).toBe(template.plan().items.length > 0);
    }
    await api.app.close();
  });

  it("kennt jeden öffentlichen Weg: entweder zum Ansehen oder hier als gesperrt geprüft", () => {
    const source = readFileSync(join(import.meta.dirname, "../apps/api/src/app.ts"), "utf8");
    const routes = [...source.matchAll(/app\.(get|post|put|patch|delete)\(\s*"\/api\/v1\/public([^"]*)"/g)].map((m) => `${m[1]!.toUpperCase()} ${m[2]}`);
    const looking = [
      "GET /home", "GET /collections", "GET /collections/random", "GET /collections/:slug", "GET /collections/:slug/thumbnail.png",
      "GET /collections/:slug/customizer", "GET /share-qr.svg", "GET /faq", "GET /fonts", "GET /symbols", "GET /foundation", "GET /services",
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
