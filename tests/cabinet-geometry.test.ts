import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readdirSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { afterAll, beforeAll, describe, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import {
  CABINET_MODULES,
  CABINET_TEMPLATES,
  MAX_CABINET_TRIANGLES,
  cabinetClipProbe,
  cabinetItemTriangles,
  cabinetLabelPoints,
  cabinetModuleProblem,
  cabinetTriangleEstimate,
  cabinetTriangleProblem,
  checkCabinetPlan,
  layCabinetLiner,
  newCabinetItem,
  piecesFor,
  readCabinetFile,
  writeCabinetFile,
  type CabinetItem,
  type CabinetPlan,
} from "@funkonext/contracts";
import { extractSolidFromManifold, validate3mf, validateBinaryStl, withManifoldScope } from "@funkonext/geometry";
import { CABINET_TRIANGLE_GUARD, buildCabinetSolid, cabinetLabelContourPoints } from "@funkonext/module-labels";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";
import { buildRobotsTxt, buildSitemapXml, resolveRouteSeo } from "../apps/api/src/seo.js";
import { isKnownRoute } from "../packages/ui/src/helpers.js";
import { CABINET_LABEL_NOTDEF_POINTS, CABINET_LABEL_POINT_RUNS } from "../packages/contracts/src/cabinet-label-costs.js";
import { withCabinetFloor } from "../packages/contracts/src/index.js";
import { acceptPlan, patchItem } from "../apps/web/src/cabinet/cabinet-view-model.js";
import { injectAsMember } from "./member.js";

/** Schrank Forge: Teile gegen die STLs der Abnahmepakete 1.39, geschlossene Netze, Druckpaket über die Schnittstelle. */
const fixture = (name: string) => readFileSync(new URL(`./fixtures/cabinet/${name}`, import.meta.url), "utf8");
const load = (name: string): CabinetPlan => {
  const read = readCabinetFile(fixture(name));
  if (!read.ok) throw new Error(read.error);
  return read.plan;
};

type Mesh = { positions: number[]; indices: number[]; triangleCount: number };
/** Jede Kante genau zweimal, in entgegengesetzter Richtung: das Netz ist dicht und richtig orientiert. */
function openEdges(mesh: Mesh): number {
  const uses = new Map<string, number>();
  for (let t = 0; t < mesh.triangleCount; t++) {
    const tri = [mesh.indices[3 * t]!, mesh.indices[3 * t + 1]!, mesh.indices[3 * t + 2]!];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [tri[k]!, tri[(k + 1) % 3]!];
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      uses.set(key, (uses.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...uses.values()].filter((n) => n !== 0).length;
}

/** Bounding Box einer binären STL. */
function stlBox(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < view.getUint32(80, true); t++) {
    for (let v = 0; v < 3; v++) {
      for (let a = 0; a < 3; a++) {
        const x = view.getFloat32(84 + t * 50 + 12 + v * 12 + a * 4, true);
        lo[a] = Math.min(lo[a]!, x);
        hi[a] = Math.max(hi[a]!, x);
      }
    }
  }
  return [...lo, ...hi].map((v) => Number(v.toFixed(2)));
}

/** Größter erlaubter Plan: knapp unter der Dreiecksgrenze, alle schweren Arten gemischt (Matte in 49 Kacheln, 68 Teile). */
function largestCabinetPlan(): CabinetPlan {
  const items = [newCabinetItem("liner", 1, { w: 1996, d: 1996, h: 3 })];
  const add = (type: CabinetItem["type"], over: Partial<CabinetItem>) => {
    const k = items.length - 1;
    items.push(newCabinetItem(type, items.length + 1, { x: (k % 8) * 245, y: Math.floor(k / 8) * 245, ...over }));
  };
  for (let i = 0; i < 5; i++) add("bottles", { w: 240, d: 240, h: 80, cols: 12, rows: 8, hole: 15 });
  for (let i = 0; i < 4; i++) add("compartments", { w: 240, d: 240, h: 80, cols: 12, rows: 8 });
  for (let i = 0; i < 3; i++) add("label", { w: 240, d: 60, h: 4, label: "ÄÖÜ BÜRO WERKZEUG 123456" });
  add("compartments", { w: 240, d: 240, h: 80, cols: 6, rows: 7 });
  for (let i = 0; i < 4; i++) add("tray", { w: 240, d: 240, h: 80 });
  return { schema: 1, name: "Größter", room: { w: 2000, d: 2000, h: 200, clearance: 2, snap: 10 }, printer: "generic-300", margin: 5, groupSlots: false, items, nextId: items.length + 1 };
}

const measure = (item: CabinetItem, plan: CabinetPlan, pieceIndex = 0) =>
  withManifoldScope((wasm) => {
    const piece = piecesFor(item, plan)[pieceIndex]!;
    const solid = extractSolidFromManifold(buildCabinetSolid(wasm, item, piece));
    return { piece, solid, open: openEdges(solid.mesh) };
  });

describe("Schrank Forge: Teile wie in den Druckpaketen 1.39", () => {
  const reference = JSON.parse(fixture("stl-reference.json")) as {
    pieces: Array<{ plan: string; pieceId: string; size: [number, number, number]; volume: number; triangles: number; openEdges: number }>;
  };

  it("baut jedes Teil der Pakete mit denselben Maßen, demselben Volumen und gleich vielen Dreiecken", async () => {
    const plans: Record<string, CabinetPlan> = { "mini-mit-boden": load("mini-mit-boden.schrank.json"), "clip-passprobe": load("clip-passprobe.schrank.json") };
    assert.equal(reference.pieces.length, 17);
    for (const ref of reference.pieces) {
      const plan = plans[ref.plan]!;
      const [itemId, n] = ref.pieceId.split("-").map(Number) as [number, number];
      const item = plan.items.find((it) => it.id === itemId)!;
      const { solid, open } = await measure(item, plan, n - 1);
      assert.equal(ref.openEdges, 0);
      assert.equal(open, 0, `${ref.pieceId} dicht`);
      assert.equal(solid.componentCount, 1, `${ref.pieceId} ein Körper`);
      if (item.type === "label") {
        // Bewusste Abweichung: Space Mono der Funkonext Forge läuft breiter als die Schrift des Originals, und die
        // Umlautpunkte ragen nicht mehr 0,05 mm über den Rand. Schild und Schrifthöhe stimmen.
        assert.deepEqual(solid.boundsMm.size.map((v) => Number(v.toFixed(2))), [79, 27, 3.8]);
        assert.ok(Math.abs(solid.volumeMm3 / ref.volume - 1) < 0.03, `${ref.pieceId} Volumen ${solid.volumeMm3} ≈ ${ref.volume}`);
        continue;
      }
      solid.boundsMm.size.forEach((v, a) => assert.ok(Math.abs(v - ref.size[a]!) < 0.01, `${ref.pieceId} Maß ${a}: ${v} statt ${ref.size[a]}`));
      assert.ok(Math.abs(solid.volumeMm3 - ref.volume) < 0.5, `${ref.pieceId} Volumen ${solid.volumeMm3} statt ${ref.volume}`);
      assert.equal(solid.mesh.triangleCount, ref.triangles, `${ref.pieceId} Dreiecke`);
    }
  });

  it("baut alle zehn Modultypen mit ihren Vorgaben als geschlossene Körper", async () => {
    const plan = load("schublade-42.schrank.json");
    for (const m of CABINET_MODULES) {
      const item = newCabinetItem(m.type, 1);
      const { solid, open } = await measure(item, plan);
      assert.ok(solid.manifold && solid.volumeMm3 > 0, m.label);
      assert.equal(open, 0, `${m.label} dicht`);
      assert.equal(solid.componentCount, 1, `${m.label} ein Körper`);
      assert.equal(solid.degenerateTriangles, 0, `${m.label} ohne entartete Dreiecke`);
    }
    // Trennsteg (nach Bild): Fuß in Wandstärke und ein Steg über die ganze Breite
    const divider = await measure(newCabinetItem("divider", 1), plan);
    assert.deepEqual(divider.solid.boundsMm.size.map((v) => Number(v.toFixed(2))), [119, 29, 40]);
  });

  it("bleibt in einer Stichprobe zulässiger Maße ohne Netzfehler", async () => {
    // Wie geometry-matrix.mjs aus Abnahme 1.39 (Startwert 139), aber 8 statt 60 Modelle je Typ
    let seed = 139;
    const random = (a: number, b: number, digits = 1) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Number((a + ((b - a) * seed) / 4294967296).toFixed(digits));
    };
    const plan = { ...load("schublade-42.schrank.json"), printer: "generic-300" as const };
    const issues: string[] = [];
    let tested = 0;
    for (const m of CABINET_MODULES) {
      let accepted = 0;
      for (let attempt = 0; accepted < 8 && attempt < 400; attempt++) {
        const item = newCabinetItem(m.type, 1, {
          w: random(22, 256), d: random(14, 195), h: random(8, 140), wall: random(1.6, 6), play: random(0.15, 1.2, 2),
          cols: random(1, 8, 0), rows: random(1, 6, 0), hole: random(2, m.type === "cables" ? 22 : 92),
          label: ["BÜRO", "VORRAT", "ÄÖÜ 123", "Werkzeug!"][attempt % 4]!,
        });
        if (m.type === "liner") Object.assign(item, { h: random(2, 10), w: random(22, 1100) });
        if (m.type === "label") Object.assign(item, { h: random(1.2, 8) });
        if (cabinetModuleProblem(item)) continue;
        accepted++;
        for (const [i] of piecesFor(item, plan).entries()) {
          const { solid, open } = await measure(item, plan, i);
          tested++;
          if (open || !(solid.volumeMm3 > 0) || solid.degenerateTriangles || solid.componentCount !== 1) {
            issues.push(`${m.type} ${JSON.stringify(item)} offen=${open} Volumen=${solid.volumeMm3} Körper=${solid.componentCount}`);
          }
        }
      }
      assert.equal(accepted, 8, `${m.label}: genug zulässige Maße gefunden`);
    }
    assert.ok(tested >= 80);
    assert.deepEqual(issues, []);
  });
});

describe("Schrank Forge: Schnittstelle", () => {
  const api = createApiApp();
  injectAsMember(api);
  afterAll(() => api.app.close());
  const post = (url: string, payload: unknown) => api.app.inject({ method: "POST", url: `/api/v1/public/cabinet/${url}`, payload: payload as object });

  it("liefert die Teile für die 3D-Ansicht samt Platz im Schrank", async () => {
    const plan = load("buero-werkbank.schrank.json");
    const res = await post("preview", { plan });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.parts.length, 9);
    assert.equal(body.metadata.pieces.length, 9);
    assert.deepEqual(body.parts.map((p: { partId: string }) => p.partId), body.metadata.pieces.map((p: { pieceId: string }) => p.pieceId));
    for (const part of body.parts) assert.ok(part.manifold && part.mesh.triangleCount > 0);
    assert.deepEqual(body.parts[0].boundsMm.size, [149, 119, 34]);
    // Kleinteile 150 × 120 bei (20, 20) steht in der Montage ab Randspiel 2 + Feld 20 + 0,5 (y zählt nach hinten)
    assert.deepEqual(body.parts[0].boundsMm.min, [22.5, -141.5, 0]);
    assert.equal(body.issues.filter((i: { severity: string }) => i.severity === "blocker").length, 0);
  });

  it("lehnt manipulierte Pläne und unzulässige Namen ab", async () => {
    const plan = load("schublade-42.schrank.json");
    const nan = await api.app.inject({
      method: "POST",
      url: "/api/v1/public/cabinet/preview",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ plan: { ...plan, room: { ...plan.room, w: "NaN" } } }),
    });
    assert.equal(nan.statusCode, 422);
    assert.match(nan.json().message, /keine Zahl/);
    const proto = await api.app.inject({
      method: "POST",
      url: "/api/v1/public/cabinet/preview",
      headers: { "content-type": "application/json" },
      payload: `{"plan": ${writeCabinetFile(plan).replace('"schema": 1,', '"schema": 1, "__proto__": {"x": 1},')}}`,
    });
    assert.ok([400, 422].includes(proto.statusCode), `__proto__ abgelehnt (${proto.statusCode})`);
    const huge = await post("preview", { plan: { ...plan, items: [{ ...plan.items[0], w: 1e12 }] } });
    assert.equal(huge.statusCode, 422);
    for (const bad of ["Hakenkreuz", "S.i.e.g H.e.i.l"]) {
      const named = structuredClone(plan);
      named.items[0]!.name = bad;
      const res = await post("preview", { plan: named });
      assert.equal(res.statusCode, 400, bad);
      assert.equal(res.json().code, "CORE.CONTENT_BLOCKED");
      const label = structuredClone(plan);
      label.items.push(newCabinetItem("label", 99, { x: 0, y: 300, w: 80, d: 28, label: bad }));
      const pkg = await post("package", { plan: label });
      assert.equal(pkg.statusCode, 400, `Schild ${bad}`);
    }
  });

  it("schreibt das Druckpaket mit STL je Teil, 3MF je Platte, Stückliste, Anleitung und Plan", async () => {
    const plan = load("mini-mit-boden.schrank.json");
    const res = await post("package", { plan });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers["content-disposition"]), /Buero-Werkbank-Druckpaket\.zip/);
    const files = unzipSync(res.rawPayload);
    const names = Object.keys(files);
    const stls = names.filter((n) => n.startsWith("STL/"));
    const plates = names.filter((n) => n.startsWith("Druckplatten/"));
    assert.equal(stls.length, 21, "9 Module und 12 Bodenkacheln wie im Original");
    assert.ok(stls.includes("STL/10-12-F1-Schrankboden-12-12.stl"));
    assert.ok(stls.includes("STL/5-1-F1-Zubehör.stl"));
    for (const n of stls) assert.equal(validateBinaryStl(files[n]!).valid, true, n);
    for (const n of plates) assert.equal(validate3mf(files[n]!).valid, true, n);
    assert.ok(plates.length >= 15, "Kacheln einzeln, nach Farbe getrennt");
    const reopened = readCabinetFile(strFromU8(files["Schrankprojekt.schrank.json"]!));
    assert.ok(reopened.ok);
    assert.deepEqual(reopened.plan, plan);
    assert.match(strFromU8(files["Druckanleitung.txt"]!), /21 Teile auf \d+ Druckplatten, nach Farbe getrennt/);
    assert.match(strFromU8(files["Stueckliste.csv"]!), /"10-12";"Bodenmatte";"1";"Salbei";"140,99";"118,1";"3";"426,51";"239,4";"Nein";"4";"3"/);
  });

  it("gibt ein Teilpaket nur nach Bestätigung heraus und nennt die fehlenden Module", async () => {
    const plan = load("schublade-42.schrank.json");
    plan.items[0]!.w = 171;
    const refused = await post("package", { plan });
    assert.equal(refused.statusCode, 409);
    assert.equal(refused.json().code, "CABINET.MODULES_MISSING");
    assert.deepEqual(refused.json().missing.map((m: { name: string }) => m.name), ["Kleinteile", "Vorrat"]);
    const partial = await post("package", { plan, partial: true });
    assert.equal(partial.statusCode, 200);
    assert.equal(partial.headers["x-cabinet-missing"], "2");
    const files = unzipSync(partial.rawPayload);
    assert.equal(Object.keys(files).filter((n) => n.startsWith("STL/")).length, 6);
    assert.match(strFromU8(files["Druckanleitung.txt"]!), /^TEILPAKET/);
    // Der Plan im Paket enthält weiterhin alle Module
    const inside = readCabinetFile(strFromU8(files["Schrankprojekt.schrank.json"]!));
    assert.ok(inside.ok && inside.plan.items.length === 8);
  });

  it("liefert einzelne Dateien und die Clip-Passprobe", async () => {
    const plan = layCabinetLiner(load("schublade-42.schrank.json"));
    plan.items[2]!.turn = true;
    assert.deepEqual(checkCabinetPlan(plan), []);
    const stl = await post("package", { plan, entry: "part:3-1" });
    assert.equal(stl.statusCode, 200);
    assert.match(decodeURIComponent(String(stl.headers["content-disposition"])), /3-1-F\d-Alltag\.stl/);
    assert.equal(validateBinaryStl(new Uint8Array(stl.rawPayload)).valid, true);
    // Gedreht und auf der Bodenmatte in der Montage, im Druck wieder liegend im Ursprung
    assert.deepEqual(stlBox(new Uint8Array(stl.rawPayload)), [0, 0, 0, 99, 119, 35]);
    const plate = await post("package", { plan, entry: "plate:1" });
    assert.equal(plate.statusCode, 200);
    assert.equal(validate3mf(new Uint8Array(plate.rawPayload)).valid, true);
    assert.equal((await post("package", { plan, entry: "plate:99" })).statusCode, 404);
    assert.equal((await post("package", { plan, entry: "../etc" })).statusCode, 404);

    const probe = await post("package", { plan, probe: { wall: 2.4 } });
    assert.equal(probe.statusCode, 200);
    const files = unzipSync(probe.rawPayload);
    assert.deepEqual(
      Object.keys(files).filter((n) => n.startsWith("STL/")).sort(),
      ["STL/1-1-F1-Probe-A.stl", "STL/2-1-F1-Probe-B.stl", "STL/3-1-F1-Clip-Spiel-0-2-mm.stl", "STL/4-1-F2-Clip-Spiel-0-35-mm.stl", "STL/5-1-F3-Clip-Spiel-0-5-mm.stl", "STL/6-1-F4-Clip-Spiel-0-7-mm.stl"]
    );
    assert.deepEqual(readCabinetFile(strFromU8(files["Schrankprojekt.schrank.json"]!)).ok && cabinetClipProbe(plan).items.length, 6);
    assert.equal((await post("package", { plan, probe: { wall: 50 } })).statusCode, 422);
  });

  it("setzt die Teile in der 3D-Montage an ihren Platz im Schrank", async () => {
    const plan = load("buero-werkbank.schrank.json");
    plan.items[2]!.turn = true;
    const body = (await post("preview", { plan })).json();
    const placed = withCabinetFloor(plan, body.parts);
    assert.equal(placed.length, 10, "9 Teile und der Schrankboden");
    const box = (id: string) => {
      const b = placed.find((p) => p.partId === id)!.boundsMm;
      return [...b.min, ...b.max].map((v) => Number(v.toFixed(2)));
    };
    // Kleinteile 150 × 120 bei (20, 20): Teil 149 × 119 ab Randspiel 2 + Feld 20 + 0,5; y zählt nach hinten positiv
    assert.deepEqual(box("1-1"), [22.5, -141.5, 0, 171.5, -22.5, 34]);
    // Gedrehte Schale 100 × 120 bei (330, 20): liegt 119 breit und 99 tief
    assert.deepEqual(box("3-1"), [332.5, -121.5, 0, 451.5, -22.5, 35]);
    assert.equal(placed.at(-1)!.partId, "schrank");
  });

  it("speichert Schrankpläne im Konto und prüft dabei die Namen", async () => {
    const call = (method: "GET" | "POST", url: string, s: { cookie: string; csrf: string } | null, payload?: unknown) =>
      api.app.inject({ method, url: `/api/v1${url}`, cookies: s ? { fnx_session: s.cookie } : undefined, headers: s ? { "x-csrf-token": s.csrf } : {}, payload: payload as object });
    const email = `schrank-${Date.now()}@example.test`;
    const reg = await call("POST", "/auth/register", null, { email, password: "Password1234!", displayName: "Schrank" });
    await call("POST", "/auth/verify-email", null, { token: reg.json().devVerificationToken });
    const login = await call("POST", "/auth/login", null, { email, password: "Password1234!" });
    const session = { cookie: login.cookies.find((c) => c.name === "fnx_session")!.value, csrf: login.json().csrfToken as string };
    const plan = load("schublade-42.schrank.json");
    const parameters = JSON.parse(writeCabinetFile(plan));
    const created = await call("POST", "/projects", session, { title: plan.name, moduleId: "cabinet-planner", parameters });
    assert.equal(created.statusCode, 201, created.body);
    const id = created.json().projectId;
    plan.items[0]!.x = 300;
    const saved = await call("POST", `/projects/${id}/revisions`, session, { expectedRevisionCounter: 1, parameters: JSON.parse(writeCabinetFile(plan)) });
    assert.equal(saved.statusCode, 201, saved.body);
    assert.equal(saved.json().revisionCounter, 2);
    const loaded = (await call("GET", `/projects/${id}`, session)).json().project;
    assert.equal(loaded.moduleId, "cabinet-planner");
    const current = loaded.revisions.find((r: { revisionId: string }) => r.revisionId === loaded.currentRevisionId);
    const reread = readCabinetFile(JSON.stringify(current.parameters));
    assert.ok(reread.ok);
    assert.deepEqual(reread.plan, plan);
    const named = structuredClone(plan);
    named.items[0]!.name = "Hakenkreuz";
    const blocked = await call("POST", `/projects/${id}/revisions`, session, { expectedRevisionCounter: 2, parameters: JSON.parse(writeCabinetFile(named)) });
    assert.equal(blocked.statusCode, 400);
    assert.equal(blocked.json().code, "CORE.CONTENT_BLOCKED");
  });

  it("ist eine öffentliche Seite mit Titel, Sitemap und robots.txt", () => {
    assert.equal(isKnownRoute("/schrank"), true);
    const seo = resolveRouteSeo(api.platform, "/schrank?projekt=abc", "https://forge.example");
    assert.equal(seo.statusCode, 200);
    assert.equal(seo.canonicalUrl, "https://forge.example/schrank");
    assert.match(seo.title, /^Schrank Forge/);
    assert.match(seo.robots, /^index, follow/);
    assert.ok(buildSitemapXml(api.platform, "https://forge.example").includes("<loc>https://forge.example/schrank</loc>"));
    assert.ok(buildRobotsTxt("https://forge.example").split("\n").includes("Allow: /schrank"));
  });

  it("lehnt überlastende Pläne mit 422 ab und baut den größten erlaubten Plan in vertretbarer Zeit", async () => {
    const mat = (id: number) => newCabinetItem("liner", id, { w: 1996, d: 1996, h: 3 });
    const room = { w: 2000, d: 2000, h: 100, clearance: 2, snap: 10 };
    // Vorher: 9.801 Kacheln, 31 s und 34 MB für das Paket
    const tinyBed = { schema: 1, name: "Last", room, printer: "custom:80x80x80", margin: 30, groupSlots: false, items: [mat(1)], nextId: 2 };
    const manyTiles = { schema: 1, name: "Last", room, printer: "universal-180", margin: 5, groupSlots: false, items: [mat(1), mat(2), mat(3)], nextId: 4 };
    for (const url of ["preview", "package"]) {
      for (const [plan, pattern] of [[tinyBed, /mindestens 100 × 100 mm/], [manyTiles, /432 Druckteile, erlaubt sind höchstens 200/]] as const) {
        const started = Date.now();
        const res = await post(url, { plan, partial: true });
        assert.equal(res.statusCode, 422, url);
        assert.equal(res.json().code, "CABINET.PLAN_INVALID");
        assert.match(res.json().message, pattern);
        assert.ok(Date.now() - started < 1000, "sofort abgelehnt");
      }
    }
    // Anfragen sind auf die Dateigröße begrenzt
    const huge = await api.app.inject({ method: "POST", url: "/api/v1/public/cabinet/preview", headers: { "content-type": "application/json" }, payload: JSON.stringify({ plan: tinyBed, pad: "x".repeat(400_000) }) });
    assert.equal(huge.statusCode, 413);

    // Größter erlaubter Plan mit schweren Modulen: Matte und 59 Fächer-, Mulden- und Schildmodule (108 Teile)
    const items = [newCabinetItem("liner", 1, { w: 1996, d: 1996, h: 3 })];
    for (let id = 2; id <= 60; id++) {
      const at = { x: ((id - 2) % 8) * 245, y: Math.floor((id - 2) / 8) * 245 };
      items.push(
        id % 3 === 0 ? newCabinetItem("bottles", id, { w: 240, d: 240, h: 80, cols: 12, rows: 8, hole: 15, ...at })
          : id % 3 === 1 ? newCabinetItem("compartments", id, { w: 240, d: 240, h: 80, cols: 12, rows: 8, ...at })
          : newCabinetItem("label", id, { w: 240, d: 60, h: 4, label: "ÄÖÜ BÜRO WERKZEUG 123456", ...at })
      );
    }
    const heavy = { schema: 1, name: "Schwer", room: { ...room, h: 200 }, printer: "generic-300", margin: 5, groupSlots: false, items, nextId: 61 };
    // Bis Runde 2 der größte erlaubte Plan (3,5 s Vorschau, 7,9 s Paket, davon 4,4 s im Thread des Servers).
    // Seit der Dreiecksgrenze ist er selbst ein überlastender Plan.
    for (const url of ["preview", "package"]) {
      const started = Date.now();
      const res = await post(url, { plan: heavy });
      assert.equal(res.statusCode, 422, url);
      assert.equal(res.json().code, "CABINET.PLAN_INVALID");
      assert.match(res.json().message, /661\.872 Dreiecke.*höchstens 150\.000/);
      assert.ok(Date.now() - started < 1000, "sofort abgelehnt");
    }
    const largest = largestCabinetPlan();
    assert.ok(cabinetTriangleEstimate(largest) > 0.995 * MAX_CABINET_TRIANGLES && cabinetTriangleEstimate(largest) <= MAX_CABINET_TRIANGLES);
    for (const url of ["preview", "package"]) {
      const started = Date.now();
      const res = await post(url, { plan: largest });
      assert.equal(res.statusCode, 200, url);
      // Gemessen 0,8 s (Vorschau) und 1,9 s (Paket) auf dem Entwicklungsrechner; die Grenze lässt Luft für langsame Rechner
      assert.ok(Date.now() - started < 45_000, `${url} in ${Date.now() - started} ms`);
    }
  }, 120_000);

  it("prüft alle Namen eines Plans in einer Anfrage, ohne den einzelnen Text der Paracord-Werkstatt zu ändern", async () => {
    const check = (payload: unknown) => api.app.inject({ method: "POST", url: "/api/v1/public/text-check", payload: payload as object });
    assert.equal((await check({ texts: ["Schublade 42", "Kleinteile", "BÜRO"] })).statusCode, 200);
    const blocked = await check({ texts: ["Kleinteile", "Hakenkreuz"] });
    assert.equal(blocked.statusCode, 400);
    assert.equal(blocked.json().code, "CORE.CONTENT_BLOCKED");
    assert.equal((await check({ texts: Array.from({ length: 130 }, (_, i) => `Fach ${i}`) })).statusCode, 422);
    assert.equal((await check({ texts: "kein Feld" })).statusCode, 422);
    assert.equal((await check({ text: "Herbstspirale" })).statusCode, 200);
  });

  it("übernimmt Hinweise der Inhaltsprüfung in die Vorschau", async () => {
    const plan = load("schublade-42.schrank.json");
    plan.items[0]!.name = "LEGO Steine";
    const res = await post("preview", { plan });
    assert.equal(res.statusCode, 200);
    assert.ok(res.json().issues.some((i: { code: string }) => i.code === "CORE.TRADEMARK_PRIVATE_ONLY_NOTICE"));
  });
});

describe("Schrank Forge: Dreiecksgrenze", () => {
  const api = createApiApp();
  injectAsMember(api);
  afterAll(() => api.app.close());
  const post = (url: string, payload: unknown, remoteAddress = "10.7.0.1") => api.app.inject({ method: "POST", url: `/api/v1/public/cabinet/${url}`, payload: payload as object, remoteAddress });
  const base = load("schublade-42.schrank.json");
  const planWith = (items: CabinetItem[]): CabinetPlan => ({ ...base, room: { w: 2000, d: 2000, h: 200, clearance: 2, snap: 10 }, printer: "generic-300", items, nextId: items.length + 1 });
  const built = (item: CabinetItem, plan: CabinetPlan) =>
    withManifoldScope((wasm) => ({ triangles: piecesFor(item, plan).reduce((n, piece) => n + extractSolidFromManifold(buildCabinetSolid(wasm, item, piece)).mesh.triangleCount, 0) }));

  it("schätzt die Dreiecke aller zehn Modultypen so, wie die Teile gebaut werden", async () => {
    // Vorgaben jedes Typs; die Matte zerfällt hier in 4 Kacheln zu 108, die Griffbox baut 236, das Schild 2.324
    const plan = { ...base, printer: "generic-300" as const };
    const defaults = Object.fromEntries(CABINET_MODULES.map((m) => [m.type, cabinetItemTriangles(newCabinetItem(m.type, 1), plan)]));
    assert.deepEqual(defaults, { tray: 220, compartments: 780, bin: 240, channel: 220, bottles: 396, cables: 188, divider: 124, liner: 432, label: 2352, clip: 124 });
    assert.equal((await built(newCabinetItem("label", 1), plan)).triangles, 2324);
    assert.equal((await built(newCabinetItem("bin", 1), plan)).triangles, 236);
    let seed = 150;
    const random = (a: number, b: number, digits = 1) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Number((a + ((b - a) * seed) / 4294967296).toFixed(digits));
    };
    const labels = ["BÜRO", "VORRAT", "ÄÖÜ 123", "Werkzeug!", "schrauben m4x20", "@&%§ 8888", "Ωμέγα αβγ", "Привет мир", "☃☎ ✂", "a b  c"];
    const exact = new Set(["tray", "channel", "bottles", "divider", "liner", "clip"]);
    for (const m of CABINET_MODULES) {
      let accepted = 0;
      for (let attempt = 0; accepted < 12 && attempt < 800; attempt++) {
        const item = newCabinetItem(m.type, 1, {
          w: random(12, 300), d: random(10, 300), h: random(3, 140), wall: random(1.2, 6), play: random(0.1, 1.2, 2),
          cols: random(1, 12, 0), rows: random(1, 8, 0), hole: random(2, m.type === "cables" ? 22 : 92), turn: attempt % 3 === 0,
          label: labels[attempt % labels.length]!,
        });
        if (m.type === "liner") Object.assign(item, { h: random(1, 10), w: random(12, 1500), d: random(10, 900) });
        if (m.type === "label") Object.assign(item, { h: random(1.2, 8) });
        if (cabinetModuleProblem(item)) {
          assert.equal(cabinetItemTriangles(item, plan), 0, "ein Modul mit falschen Werten wird nicht gebaut");
          continue;
        }
        accepted++;
        const estimate = cabinetItemTriangles(item, plan);
        const { triangles } = await built(item, plan);
        const what = `${m.type} ${JSON.stringify(item)}: gebaut ${triangles}, geschätzt ${estimate}`;
        if (exact.has(m.type)) assert.equal(estimate, triangles, what);
        // Nie nennenswert zu wenig (Fächerboxen bis ein Promille), nie weit zu viel (Schilder: 4 je Kontur)
        assert.ok(triangles <= Math.ceil(estimate * 1.002), what);
        assert.ok(estimate <= triangles * 1.1 + 16, what);
      }
      assert.equal(accepted, 12, `${m.label}: genug zulässige Maße gefunden`);
    }
  });

  it("kennt die Konturpunkte jedes Zeichens der Schildschrift aus der erzeugten Tabelle", () => {
    const table = new Map<number, number>();
    for (const run of CABINET_LABEL_POINT_RUNS.split(";")) {
      const [start, values] = run.split(":");
      values!.split(",").forEach((v, i) => table.set(parseInt(start!, 36) + i, parseInt(v, 36)));
    }
    assert.ok(table.size > 5000, `${table.size} Zeichen`);
    // Lateinische Zeichen alle, vom Rest jedes neunte: läuft die Schrift der Tabelle davon, hilft `npm run cabinet-label-costs`
    let checked = 0;
    for (const [codePoint, points] of table) {
      const ch = String.fromCodePoint(codePoint);
      if (/\s/.test(ch) || (codePoint >= 0x250 && codePoint % 9 !== 0)) continue;
      assert.equal(cabinetLabelContourPoints(ch), points, `U+${codePoint.toString(16)} ${ch}`);
      assert.equal(cabinetLabelPoints(ch), points);
      checked++;
    }
    assert.ok(checked > 1000, `${checked} Zeichen an der Schrift nachgezählt`);
    for (const text of ["VORRAT", "Schrauben M4", "ÄÖÜ BÜRO WERKZEUG 123456", "  fi fl ffi  ", "A\u0308rger"]) assert.equal(cabinetLabelPoints(text), cabinetLabelContourPoints(text), text);
    // Zeichen ohne Glyphe werden als Kästchen gezeichnet
    assert.equal(cabinetLabelContourPoints("\u{2ffff}"), CABINET_LABEL_NOTDEF_POINTS);
    assert.equal(cabinetLabelPoints("\u{2ffff}\u{2fffe}"), 2 * CABINET_LABEL_NOTDEF_POINTS);
    // Das schwerste Zeichen: ein Schild daraus sprengt allein die Grenze
    assert.equal(cabinetLabelPoints("☃"), 3554);
  });

  it("nimmt jeden Archivplan und jede Vorlage an, weit unter der Grenze", () => {
    assert.equal(MAX_CABINET_TRIANGLES, 150_000);
    const files = readdirSync(new URL("./fixtures/cabinet/", import.meta.url)).filter((n) => n.endsWith(".schrank.json"));
    assert.equal(files.length, 4);
    const plans = [...files.map((n) => [n, load(n)] as const), ...CABINET_TEMPLATES.map((t) => [t.id, t.plan()] as const)];
    assert.equal(plans.length, 10);
    for (const [name, plan] of plans) {
      const read = readCabinetFile(writeCabinetFile(plan));
      assert.ok(read.ok, name);
      assert.ok(cabinetTriangleEstimate(plan) < 9000, `${name}: ${cabinetTriangleEstimate(plan)} Dreiecke`);
      assert.equal(cabinetTriangleProblem(layCabinetLiner(plan)), null, `${name} mit Bodenmatte`);
    }
    assert.equal(cabinetTriangleEstimate(load("mini-mit-boden.schrank.json")), 6368);
    assert.equal(cabinetTriangleEstimate(cabinetClipProbe(base)), 936);
  });

  it("lehnt Pläne über der Grenze mit einem klaren Satz ab: Datei, Seite, Vorschau und Paket", async () => {
    const bottles = (id: number) => newCabinetItem("bottles", id, { w: 240, d: 240, h: 80, cols: 12, rows: 8, hole: 15, x: ((id - 1) % 8) * 245, y: Math.floor((id - 1) / 8) * 245 });
    const ten = planWith(Array.from({ length: 10 }, (_, i) => bottles(i + 1)));
    const eleven = planWith(Array.from({ length: 11 }, (_, i) => bottles(i + 1)));
    assert.equal(cabinetTriangleEstimate(ten), 139_320);
    assert.equal(cabinetTriangleProblem(ten), null);
    const sentence = /^Der Plan ergäbe 153\.252 Dreiecke, für 3D-Montage und Druckpaket sind höchstens 150\.000 erlaubt\. Am meisten braucht „Rundhalter“ \(13\.932\): weniger Fächer oder Mulden wählen/;
    const read = readCabinetFile(writeCabinetFile(eleven));
    assert.ok(!read.ok && sentence.test(read.error), read.ok ? "angenommen" : read.error);
    assert.ok(checkCabinetPlan(eleven).some((p) => p.kind === "module" && sentence.test(p.message)));
    // Die Seite prüft jede Änderung so: der elfte Halter kommt nicht in den Plan, der bisherige bleibt
    const refused = acceptPlan(eleven);
    assert.ok(!refused.ok && sentence.test(refused.error));
    assert.ok(acceptPlan(ten).ok);
    // Ein einziges Schild aus 24 verschnörkelten Zeichen ergab 341.000 Dreiecke
    const label = newCabinetItem("label", 1, { w: 240, d: 60, h: 4 });
    const snow = acceptPlan(patchItem(planWith([label]), 1, { label: "☃".repeat(24) }));
    assert.ok(!snow.ok && /341\.292 Dreiecke.*Am meisten braucht „Schild“.*Schildtexte kürzen/.test(snow.error), snow.ok ? "angenommen" : snow.error);
    assert.ok(acceptPlan(patchItem(planWith([label]), 1, { label: "☃".repeat(10) })).ok);

    for (const plan of [eleven, planWith([{ ...label, label: "☃".repeat(24) }])]) {
      for (const [url, extra] of [["preview", {}], ["package", {}], ["package", { partial: true }], ["package", { entry: "part:1-1" }], ["package", { probe: { wall: 2.4 } }]] as const) {
        const started = performance.now();
        const res = await post(url, { plan, ...extra });
        assert.equal(res.statusCode, 422, url);
        assert.equal(res.json().code, "CABINET.PLAN_INVALID");
        assert.match(res.json().message, /Dreiecke, für 3D-Montage und Druckpaket sind höchstens 150\.000 erlaubt/);
        assert.ok(performance.now() - started < 500, "abgelehnt, ohne zu bauen");
      }
    }
    assert.equal((await post("preview", { plan: ten })).statusCode, 200);
  });

  it("zählt auf dem Server die Schilder mit der Schrift nach, bevor er baut", async () => {
    assert.equal(CABINET_TRIANGLE_GUARD, 165_000);
    const plan = planWith(Array.from({ length: 17 }, (_, i) => newCabinetItem("label", i + 1, { w: 240, d: 60, h: 4, x: (i % 8) * 245, y: Math.floor(i / 8) * 245, label: "ÄÖÜ BÜRO WERKZEUG 123456" })));
    assert.equal(cabinetTriangleProblem(plan), null);
    assert.equal(cabinetTriangleProblem(plan, CABINET_TRIANGLE_GUARD, cabinetLabelContourPoints), null);
    // Eine Tabelle, die der Schrift davonläuft: die Schrift zählt, der Satz nennt die Grenze des Plans
    const stale = cabinetTriangleProblem(plan, CABINET_TRIANGLE_GUARD, (label) => 2 * cabinetLabelContourPoints(label));
    assert.match(stale!.message, /289\.884 Dreiecke.*höchstens 150\.000 erlaubt/);
    // Das Modul selbst baut einen solchen Plan nicht, auch wenn ihn jemand an der Prüfung des Plans vorbei schickt
    const impl = api.platform.registry.get("cabinet-planner", "1.0.0")!;
    const eleven = planWith(Array.from({ length: 12 }, (_, i) => newCabinetItem("bottles", i + 1, { w: 240, d: 240, h: 80, cols: 12, rows: 8, hole: 15, x: (i % 8) * 245, y: Math.floor(i / 8) * 245 })));
    const started = performance.now();
    const result = await impl.buildGeometry({ requestId: "r", purpose: "export", moduleId: "cabinet-planner", moduleVersion: "1.0.0", engineVersion: impl.release.engineVersion, qualityProfile: "standard", parameters: eleven as unknown as Record<string, unknown>, inputDigest: "x" }, null);
    assert.equal(result.parts.length, 0);
    assert.deepEqual(result.issues.map((i) => [i.code, i.severity]), [["CABINET.PLAN_INVALID", "blocker"]]);
    assert.ok(performance.now() - started < 500);
  });
});

describe("Schrank Forge: Last", () => {
  let threaded: ApiAppResult;
  let local: ApiAppResult;
  beforeAll(async () => {
    threaded = createApiApp({ computeThreads: 1 });
    local = createApiApp();
    injectAsMember(threaded);
    injectAsMember(local);
    await Promise.all([threaded.app.ready(), local.app.ready()]);
  });
  afterAll(() => Promise.all([threaded.app.close(), local.app.close()]));
  const post = (api: ApiAppResult, url: string, payload: unknown, remoteAddress: string, more: Record<string, unknown> = {}) =>
    api.app.inject({ method: "POST", url: `/api/v1/public/cabinet/${url}`, payload: payload as object, remoteAddress, ...more });
  const small = load("schublade-42.schrank.json");

  it("rechnet Vorschau und Druckpaket im Rechen-Thread und liefert dasselbe wie der Server selbst", async () => {
    const plan = layCabinetLiner(load("schublade-42.schrank.json"));
    plan.items[2]!.turn = true;
    assert.deepEqual(checkCabinetPlan(plan), []);
    const [there, here] = [await post(threaded, "preview", { plan }, "10.8.0.1"), await post(local, "preview", { plan }, "10.8.0.1")];
    assert.equal(there.statusCode, 200);
    assert.match(String(there.headers["content-type"]), /^application\/json/);
    const strip = ({ requestId: _r, durationMs: _d, ...rest }: Record<string, unknown>) => rest;
    assert.deepEqual(strip(there.json()), strip(here.json()));
    assert.ok(there.json().parts.length > 8 && there.json().requestId);
    // Komprimiert wie jede andere JSON-Antwort
    const packed = await post(threaded, "preview", { plan }, "10.8.0.1", { headers: { "accept-encoding": "br" } });
    assert.equal(packed.headers["content-encoding"], "br");
    assert.ok(packed.rawPayload.length < there.rawPayload.length / 3);
    // Hinweise der Inhaltsprüfung stehen vorn, wie bisher
    const named = structuredClone(plan);
    named.items[1]!.name = "LEGO Steine";
    assert.equal((await post(threaded, "preview", { plan: named }, "10.8.0.1")).json().issues[0].code, "CORE.TRADEMARK_PRIVATE_ONLY_NOTICE");

    for (const entry of [`part:${plan.items[2]!.id}-1`, "plate:1", "plate:2"]) {
      const [a, b] = [await post(threaded, "package", { plan, entry }, "10.8.0.2"), await post(local, "package", { plan, entry }, "10.8.0.2")];
      assert.equal(a.statusCode, 200, entry);
      assert.equal(a.headers["content-disposition"], b.headers["content-disposition"]);
      if (entry.startsWith("part:")) assert.ok(a.rawPayload.equals(b.rawPayload), `${entry} Byte für Byte gleich`);
      else assert.equal(validate3mf(new Uint8Array(a.rawPayload)).valid, true, entry);
    }
    assert.equal((await post(threaded, "package", { plan, entry: "plate:99" }, "10.8.0.2")).statusCode, 404);
    const [zipThere, zipHere] = [await post(threaded, "package", { plan }, "10.8.0.2"), await post(local, "package", { plan }, "10.8.0.2")];
    assert.equal(zipThere.statusCode, 200);
    assert.equal(zipThere.headers["x-cabinet-missing"], "0");
    const [filesThere, filesHere] = [unzipSync(zipThere.rawPayload), unzipSync(zipHere.rawPayload)];
    assert.deepEqual(Object.keys(filesThere), Object.keys(filesHere));
    for (const name of Object.keys(filesThere).filter((n) => n.startsWith("STL/"))) assert.ok(Buffer.from(filesThere[name]!).equals(Buffer.from(filesHere[name]!)), name);
    const probe = await post(threaded, "package", { plan, probe: { wall: 2.4 } }, "10.8.0.2");
    assert.equal(Object.keys(unzipSync(probe.rawPayload)).filter((n) => n.startsWith("STL/")).length, 6);
  });

  it("hält den Thread des Servers beim größten erlaubten Plan unter 100 ms frei", async () => {
    const plan = largestCabinetPlan();
    // Rechen-Thread gestartet und warm
    assert.equal((await post(threaded, "package", { plan: small }, "10.8.1.0")).statusCode, 200);
    const measured: Record<string, { ms: number[]; bytes: number }> = {};
    for (const url of ["preview", "package"] as const) {
      const ms: number[] = [];
      let bytes = 0;
      for (let run = 0; run < 3; run++) {
        const payload = JSON.stringify({ plan: { ...plan, name: `Größter ${url} ${run}` } });
        await new Promise((resolve) => setTimeout(resolve, 20));
        const before = performance.eventLoopUtilization();
        // Als Strom: light-my-request baute sonst aus den ZIP-Bytes einen Text, den kein echter Server baut
        const res = await threaded.app.inject({ method: "POST", url: `/api/v1/public/cabinet/${url}`, headers: { "content-type": "application/json" }, payload, remoteAddress: `10.8.1.${run + 1}`, payloadAsStream: true });
        ms.push(performance.eventLoopUtilization(before).active);
        assert.equal(res.statusCode, 200, url);
        const chunks: Buffer[] = [];
        for await (const chunk of res.stream()) chunks.push(chunk as Buffer);
        const body = Buffer.concat(chunks);
        bytes = body.length;
        if (run > 0) continue;
        if (url === "preview") {
          const result = JSON.parse(body.toString());
          assert.equal(result.parts.length, 66);
          const triangles = result.parts.reduce((n: number, p: { mesh: { triangleCount: number } }) => n + p.mesh.triangleCount, 0);
          assert.ok(triangles > 0.99 * MAX_CABINET_TRIANGLES && triangles <= MAX_CABINET_TRIANGLES, `${triangles} Dreiecke`);
        } else {
          const files = unzipSync(body);
          assert.equal(Object.keys(files).filter((n) => n.startsWith("STL/")).length, 66);
          assert.equal(validateBinaryStl(files["STL/2-1-F1-Rundhalter.stl"]!).valid, true);
        }
      }
      measured[url] = { ms, bytes };
    }
    // Gemessen auf dem Entwicklungsrechner: Vorschau 1 bis 7 ms (5,5 MB), Paket 4 bis 32 ms (2,9 MB).
    // Vor Runde 3 waren es für denselben Plan 83 ms und 1,0 s, für den damals größten Plan 0,4 s und 4,4 s.
    for (const [url, { ms, bytes }] of Object.entries(measured)) {
      assert.ok(Math.min(...ms) < 100, `${url}: ${ms.map((v) => v.toFixed(1)).join(" / ")} ms im Thread des Servers, ${bytes} Bytes`);
    }
    assert.ok(measured.preview!.bytes < 6_500_000 && measured.package!.bytes < 4_000_000);
  }, 120_000);

  it("begrenzt Druckpakete je Anschluss auf 6 in der Minute, leichte Einzeldateien zählen wie andere Exporte", async () => {
    const ip = "10.8.2.1";
    for (let i = 0; i < 6; i++) assert.equal((await post(local, "package", { plan: small }, ip)).statusCode, 200, `Paket ${i + 1}`);
    const seventh = await post(local, "package", { plan: small }, ip);
    assert.equal(seventh.statusCode, 429);
    assert.equal(seventh.json().code, "CABINET.RATE_LIMIT");
    assert.match(seventh.json().message, /^Zu viele Druckpakete in kurzer Zeit\. Bitte warte eine Minute/);
    assert.equal((await post(local, "package", { plan: small, probe: { wall: 2.4 } }, ip)).statusCode, 429, "die Passprobe ist auch ein Paket");
    // Rückfragen und Fehler verbrauchen kein Paket, eine einzelne leichte Datei auch nicht
    const broken = structuredClone(small);
    broken.items[0]!.w = 171;
    assert.equal((await post(local, "package", { plan: broken }, ip)).statusCode, 409);
    assert.equal((await post(local, "package", { plan: small, entry: "part:1-1" }, ip)).statusCode, 200);
    assert.equal((await post(local, "package", { plan: small, entry: "plate:1" }, ip)).statusCode, 200);
    assert.equal((await post(local, "package", { plan: small }, "10.8.2.2")).statusCode, 200, "andere Anschlüsse sind nicht betroffen");

    // Eine einzelne Datei mit mehr als einem Fünftel der Grenze kostet so viel wie ein Paket und zählt als eines
    const heavy: CabinetPlan = { ...small, items: [newCabinetItem("label", 1, { w: 160, d: 40, h: 4, x: 0, y: 0, label: "8".repeat(24) })], nextId: 2 };
    assert.equal(cabinetTriangleEstimate(heavy), 31_116);
    assert.equal((await post(local, "package", { plan: heavy, entry: "part:1-1" }, ip)).statusCode, 429);
    assert.equal((await post(local, "package", { plan: heavy, entry: "part:1-1" }, "10.8.2.3")).statusCode, 200);
  });

  it("begrenzt 3D-Ansichten je Anschluss auf 60 in der Minute", async () => {
    const ip = "10.8.3.1";
    for (let i = 0; i < 60; i++) {
      const res = await post(local, "preview", { plan: { ...small, name: `Ansicht ${i}` } }, ip);
      if (res.statusCode !== 200) assert.fail(`Ansicht ${i + 1}: ${res.statusCode}`);
    }
    const next = await post(local, "preview", { plan: small }, ip);
    assert.equal(next.statusCode, 429);
    assert.equal(next.json().code, "CABINET.RATE_LIMIT");
    assert.match(next.json().message, /^Zu viele 3D-Ansichten in kurzer Zeit/);
    assert.equal((await post(local, "preview", { plan: small }, "10.8.3.2")).statusCode, 200);
    // Die Vorschauen der anderen Generatoren zählen getrennt
    assert.equal((await local.app.inject({ method: "POST", url: "/api/v1/public/collections/visitenkarte-nfc/preview", payload: {}, remoteAddress: ip })).statusCode, 200);
  });

  it("nimmt höchstens zwei Druckpakete zugleich an und sagt dem dritten Bescheid", async () => {
    const plan = largestCabinetPlan();
    const all = await Promise.all(["10.8.4.1", "10.8.4.2", "10.8.4.3", "10.8.4.4"].map((ip, i) => post(threaded, "package", i === 3 ? { plan: small, entry: "part:1-1" } : { plan }, ip)));
    // Die leichte einzelne Datei ist kein Paket und kommt durch
    assert.deepEqual(all.map((res) => res.statusCode), [200, 200, 429, 200]);
    assert.equal(all[2]!.json().code, "CABINET.BUSY");
    assert.match(all[2]!.json().message, /^Der Server schreibt gerade andere Druckpakete\. Bitte versuche es in ein paar Sekunden noch einmal\.$/);
    // Danach ist wieder Platz; wer warten sollte, hat dabei keines seiner sechs Pakete verbraucht
    for (let i = 0; i < 6; i++) assert.equal((await post(threaded, "package", { plan: small }, "10.8.4.3")).statusCode, 200, `Paket ${i + 1} nach dem Warten`);
    assert.equal((await post(threaded, "package", { plan: small }, "10.8.4.3")).json().code, "CABINET.RATE_LIMIT");
    // Der Server antwortet anderen, während ein Paket entsteht
    const busy = post(threaded, "package", { plan }, "10.8.4.5");
    await new Promise((resolve) => setTimeout(resolve, 30));
    const started = performance.now();
    assert.equal((await threaded.app.inject({ url: "/api/v1/health" })).statusCode, 200);
    assert.ok(performance.now() - started < 200, "antwortet, während das Paket entsteht");
    assert.equal((await busy).statusCode, 200);
  }, 120_000);

  it("nimmt bei der Namensprüfung höchstens 16 KB an", async () => {
    const check = (payload: string) => local.app.inject({ method: "POST", url: "/api/v1/public/text-check", headers: { "content-type": "application/json" }, payload, remoteAddress: "10.8.5.1" });
    // Der größte Plan: Projektname, 60 Modulnamen und 60 Schildtexte, jedes Zeichen drei Bytes lang
    const texts = ["€".repeat(60), ...Array.from({ length: 60 }, (_, i) => `${i}`.padEnd(60, "€")), ...Array.from({ length: 60 }, (_, i) => `${i}`.padEnd(24, "€"))];
    const largest = JSON.stringify({ texts });
    assert.ok(Buffer.byteLength(largest) > 15_000 && Buffer.byteLength(largest) < 16 * 1024);
    assert.equal((await check(largest)).statusCode, 200);
    const tooLarge = await check(JSON.stringify({ texts: ["Kleinteile"], pad: "x".repeat(17_000) }));
    assert.equal(tooLarge.statusCode, 413);
    assert.equal(tooLarge.json().message, "Die Datei oder Anfrage ist zu groß.");
    assert.equal((await check(JSON.stringify({ text: "x".repeat(17_000) }))).statusCode, 413);
  });
});
