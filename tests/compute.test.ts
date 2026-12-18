import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { GeometryResult } from "@funkonext/contracts";
import { GeometryCache, type AuthActor } from "@funkonext/core";
import { CURATED_LABEL_TEMPLATES } from "@funkonext/module-labels";
import { CURATED_SPARE_PART_TEMPLATES } from "@funkonext/module-spare-parts";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";
import { ThreadedCompute, type ComputeTasks } from "../apps/api/src/compute.js";
import { ThumbnailStore } from "../apps/api/src/thumbnails.js";

const dir = mkdtempSync(join(tmpdir(), "fnx-compute-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const copy = <T>(value: T) => structuredClone(value) as any;
const codes = (result: GeometryResult) => result.issues.map((i) => i.code);
/** Without what differs from run to run */
const shape = ({ parts, issues, dimensionsMm, svgTopView, metadata }: GeometryResult) => ({ parts, issues, dimensionsMm, svgTopView, metadata });

describe("Berechnung im eigenen Thread", () => {
  let api: ApiAppResult;
  let here: ApiAppResult;
  let alice: AuthActor;
  let bob: AuthActor;

  beforeAll(async () => {
    api = createApiApp({ computeThreads: 1 });
    here = createApiApp();
    await Promise.all([api.app.ready(), here.app.ready()]);
    const member = async (email: string) => {
      const password = "Password1234!";
      const reg = await api.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { email, password, displayName: "Mitglied" } });
      await api.app.inject({ method: "POST", url: "/api/v1/auth/verify-email", payload: { token: reg.json().devVerificationToken } });
      const login = await api.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });
      return api.platform.identity.authenticateSession(login.cookies.find((c) => c.name === "fnx_session")!.value)!.actor;
    };
    [alice, bob] = [await member("alice@thread.test"), await member("bob@thread.test")];
  });
  afterAll(async () => {
    await Promise.all([api.app.close(), here.app.close()]);
  });

  const build = (parameters: unknown, over: Record<string, unknown> = {}) =>
    api.platform.geometry.execute({
      purpose: "preview", moduleId: "labels", moduleVersion: "1.1.0", qualityProfile: "preview", parameters: parameters as Record<string, unknown>, ...over,
    });

  it("liefert für jeden Generator dasselbe Modell und Bild wie der Server selbst", async () => {
    for (const { moduleId, moduleVersion } of api.platform.registry.listAllReleases()) {
      const input = {
        purpose: "export" as const, moduleId, moduleVersion, qualityProfile: "preview" as const,
        parameters: api.platform.registry.get(moduleId, moduleVersion)!.defaultParameters,
      };
      const [there, local] = [await api.platform.geometry.execute(input), await here.platform.geometry.execute(input)];
      expect(there.parts.length, moduleId).toBeGreaterThan(0);
      expect(shape(there), moduleId).toEqual(shape(local));
    }
    const url = "/api/v1/public/collections/hinge-box-klassisch/thumbnail.png";
    const [a, b] = [await api.app.inject({ url }), await here.app.inject({ url })];
    expect(a.statusCode).toBe(200);
    expect(a.rawPayload.equals(b.rawPayload)).toBe(true);
  });

  it("gibt Fehler unverändert weiter und verbindet Formen", async () => {
    await expect(build({}, { moduleVersion: "0.0.1" })).rejects.toThrow(/CORE\.ENGINE_UNAVAILABLE/);
    const square = (x: number) => [[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]]];
    const res = await api.app.inject({ method: "POST", url: "/api/v1/public/design/combine", payload: { operation: "union", shapes: [square(0), square(5)] } });
    expect(res.json().shapes).toHaveLength(1);
  });

  it("antwortet anderen, während ein Modell berechnet wird", async () => {
    const parameters = { size: { widthMm: 85.3, heightMm: 55, thicknessMm: 2.2 } };
    let done = false;
    const slow = api.app.inject({ method: "POST", url: "/api/v1/public/collections/visitenkarte-nfc/preview", payload: { parameters } }).finally(() => (done = true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    for (let i = 0; i < 3; i++) expect((await api.app.inject({ url: "/api/v1/health" })).statusCode).toBe(200);
    expect(done).toBe(false);
    expect((await slow).statusCode).toBe(200);
  });

  it("zeigt ein privates Logo nur dem Besitzer, auch wenn er dasselbe Schild gerade berechnet hat", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect x="2" y="2" width="32" height="32"/></svg>`;
    const { assetId } = api.platform.assets.upload(alice, { bytes: new TextEncoder().encode(svg), originalFilename: "a.svg", declaredMediaType: "image/svg+xml" });
    const label = copy(CURATED_LABEL_TEMPLATES[0]!.parameters);
    const logo = { id: "logo", assetId, frame: { xMm: 0, yMm: 0, widthMm: 10, heightMm: 10, rotationDeg: 0 } };
    const withLogo = { ...label, mounting: { kind: "adhesive" }, textBlocks: [], logoBlocks: [logo] };
    const withOutline = { ...label, mounting: { kind: "adhesive" }, textBlocks: [], outline: { kind: "custom_svg", assetId } };
    for (const parameters of [withLogo, withOutline]) {
      for (let i = 0; i < 2; i++) {
        expect((await build(parameters, { actorUserId: alice.userId })).checks.geometry.status).toBe("passed");
        expect(codes(await build(parameters, { actorUserId: bob.userId }))).toContain("CORE.ASSET_FORBIDDEN");
        expect(codes(await build(parameters))).toContain("CORE.ASSET_FORBIDDEN");
      }
    }
    // Takes effect at once when the file is gone
    api.platform.db.db.prepare("DELETE FROM assets WHERE id = ?").run(assetId);
    expect(codes(await build(withLogo, { actorUserId: alice.userId }))).toContain("CORE.ASSET_NOT_FOUND");
  });

  it("verwendet eigene Messobjekte nur für den Besitzer", async () => {
    const { revisionId } = api.platform.referenceObjects.create(alice, {
      name: "Stab", measurementSchemaId: "spare-parts.round-shaft.v1", measuredValues: { outerDiameterMm: 12, availableLengthMm: 18 },
      measurementMethod: "Messschieber", uncertaintyMm: 0.05,
    });
    const parameters = copy(CURATED_SPARE_PART_TEMPLATES[0]!.parameters);
    parameters.interface.source = { kind: "reference_object", referenceObjectRevisionId: revisionId, diameterKey: "outerDiameterMm" };
    const spare = (actorUserId?: string | null) => build(parameters, { moduleId: "spare-parts", actorUserId: actorUserId ?? undefined });
    const own = await spare(alice.userId);
    expect(own.checks.geometry.status).toBe("passed");
    expect((own.metadata?.derived as any).innerDiameterMm).toBeCloseTo(12.3, 4);
    expect(codes(await spare(bob.userId))).toContain("CORE.REF_OBJECT_FORBIDDEN");
    expect(codes(await spare())).toContain("CORE.REF_OBJECT_FORBIDDEN");
  });

  it("kommt mit unsinnigen Angaben zu Logos und Maßen zurecht", async () => {
    for (const bad of [{ logoBlocks: 5, outline: null }, { logoBlocks: [null, 3, { assetId: 7 }] }, { logoBlocks: [{ assetId: "__proto__" }], outline: "x" }]) {
      expect((await build({ ...copy(CURATED_LABEL_TEMPLATES[0]!.parameters), ...bad })).checks.geometry.status).not.toBe("passed");
    }
  });
});

describe("Fertige Modelle merken", () => {
  it("berechnet dasselbe Modell nur einmal und nennt jedem nur seine eigene Anfrage", async () => {
    const { app, platform } = createApiApp();
    const run = vi.fn(platform.geometry.runner);
    platform.geometry.runner = run;
    const ask = (over: Record<string, unknown> = {}) =>
      platform.geometry.execute({
        purpose: "preview", moduleId: "labels", moduleVersion: "1.1.0", qualityProfile: "preview",
        parameters: copy(CURATED_LABEL_TEMPLATES[0]!.parameters), ...over,
      });
    const [a, b] = await Promise.all([ask({ requestId: "a", revisionId: "projekt-a", actorUserId: "konto-a", workingCopyToken: "w" }), ask({ requestId: "b" })]);
    const c = await ask({ requestId: "c", revisionId: "projekt-c" });
    expect(run).toHaveBeenCalledTimes(1);
    expect([a, b, c].map((r) => [r.requestId, r.revisionId, r.workingCopyToken])).toEqual([["a", "projekt-a", "w"], ["b", undefined, undefined], ["c", "projekt-c", undefined]]);
    expect(JSON.stringify([b, c])).not.toMatch(/projekt-a|konto-a/);
    await ask({ qualityProfile: "standard" });
    await ask({ purpose: "fit_test" });
    await ask({ purpose: "export" });
    await ask({ purpose: "export" });
    expect(run).toHaveBeenCalledTimes(5);
    // A failed attempt is not remembered
    run.mockRejectedValueOnce(new Error("einmal"));
    const other = { parameters: { ...copy(CURATED_LABEL_TEMPLATES[1]!.parameters) } };
    await expect(ask(other)).rejects.toThrow("einmal");
    expect((await ask(other)).parts.length).toBeGreaterThan(0);
    await app.close();
  });

  it("hält höchstens die eingestellte Menge und wirft das Älteste zuerst weg", () => {
    const model = (numbers: number) => ({ parts: [{ mesh: { positions: new Array(numbers).fill(0), indices: [] } }] }) as unknown as GeometryResult;
    const cache = new GeometryCache(101_000);
    for (const key of ["a", "b", "c", "d", "e"]) cache.set(key, model(2000));
    expect(cache.get("a")).toBeTruthy();
    cache.set("f", model(2000));
    expect(["a", "b", "c", "d", "e", "f"].filter((k) => cache.get(k))).not.toContain("b");
    expect(cache.get("a")).toBeTruthy();
    cache.set("riesig", model(20_000));
    expect(cache.get("riesig")).toBeUndefined();
  });
});

describe("Rechen-Threads, die ausfallen", () => {
  const tasks = { combine: async () => "selbst" } as unknown as ComputeTasks;
  const thread = (name: string, code: string) => {
    const file = join(dir, `${name}.mjs`);
    writeFileSync(file, `import { parentPort } from "node:worker_threads";\n${code}`);
    return pathToFileURL(file);
  };
  const ask = (compute: ThreadedCompute, what: string, priority?: "interactive" | "picture" | "background") => compute.run("combine", [what as never, []], priority) as Promise<unknown>;
  const working = `
    const log = [];
    parentPort.on("message", ({ input: [what] }) => {
      if (what === "crash") process.exit(1);
      if (what === "hang") for (;;);
      log.push(what);
      setTimeout(() => parentPort.postMessage({ value: log.join() }), 20);
    });
    parentPort.postMessage({ ready: true });`;

  beforeAll(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("verliert nur die eine Berechnung und macht danach weiter", async () => {
    const compute = new ThreadedCompute(1, tasks, { entry: thread("arbeitet", working), timeoutMs: 1500 });
    for (const trouble of ["crash", "hang"]) {
      const [bad, next] = await Promise.allSettled([ask(compute, trouble), ask(compute, "weiter")]);
      expect(String((bad as PromiseRejectedResult).reason)).toContain("CORE.GEOMETRY_FAILED");
      expect(next).toMatchObject({ value: "weiter" });
    }
    await compute.close();
    await expect(ask(compute, "zu spät")).rejects.toThrow("CORE.GEOMETRY_ABORTED");
  });

  it("nimmt Eiliges zuerst", async () => {
    const compute = new ThreadedCompute(1, tasks, { entry: thread("reihenfolge", working) });
    const all = [ask(compute, "erstes"), ask(compute, "hintergrund", "background"), ask(compute, "bild", "picture"), ask(compute, "eilig")];
    await Promise.all(all);
    expect(await all[1]).toBe("erstes,eilig,bild,hintergrund");
    await compute.close();
  });

  it("rechnet selbst, wenn Threads gar nicht starten", async () => {
    const compute = new ThreadedCompute(2, tasks, { entry: thread("kaputt", `throw new Error("geht nicht");`) });
    expect(await Promise.all([ask(compute, "a"), ask(compute, "b", "background")])).toEqual(["selbst", "selbst"]);
    expect(await ask(compute, "c")).toBe("selbst");
    await compute.close();
  });
});

describe("Vorschaubilder auf der Festplatte", () => {
  const url = "/api/v1/public/collections/hinge-box-klassisch/thumbnail.png";

  it("überstehen einen Neustart, Veraltetes verschwindet", async () => {
    const thumbnailDir = join(dir, "bilder");
    const first = createApiApp({ thumbnailDir });
    const drawn = await first.app.inject({ url });
    await first.app.close();
    const [file] = readdirSync(thumbnailDir);
    expect(file).toBe(`${first.platform.catalog.getThumbnailKey("hinge-box-klassisch")}-sm.png`);

    // Anything else in the file shows that it is really read
    writeFileSync(join(thumbnailDir, file!), "von der Platte");
    writeFileSync(join(thumbnailDir, "0000000000000000-sm.png"), "alt");
    writeFileSync(join(thumbnailDir, "halb.tmp"), "Absturz");
    const second = createApiApp({ thumbnailDir });
    const again = await second.app.inject({ url });
    expect(again.body).toBe("von der Platte");
    expect(again.headers.etag).toBe(drawn.headers.etag);
    expect(await second.maintainThumbnails({ prerender: false })).toEqual({ removed: 2, drawn: 0 });
    expect(readdirSync(thumbnailDir)).toEqual([file]);
    await second.app.close();
  });

  it("werden vorab gezeichnet, fehlende zuerst, bis der Server endet", async () => {
    const thumbnailDir = join(dir, "vorab");
    const { app, platform, maintainThumbnails } = createApiApp({ thumbnailDir });
    const stop = new AbortController();
    const slugs = platform.catalog.queryPublicCollections({ limit: "all" }).items.map((i) => i.slug);
    const keyOf = platform.catalog.getThumbnailKey.bind(platform.catalog);
    await app.inject({ url: `/api/v1/public/collections/${slugs[0]}/thumbnail.png` });
    const work = maintainThumbnails({ prerender: true, signal: stop.signal });
    await vi.waitFor(() => expect(readdirSync(thumbnailDir).filter((f) => f.endsWith(".png")).length).toBeGreaterThan(3), { timeout: 15_000 });
    stop.abort();
    const { drawn } = await work;
    expect(new Set(readdirSync(thumbnailDir))).toEqual(new Set(slugs.slice(0, drawn + 1).map((slug) => `${keyOf(slug)}-sm.png`)));
    await app.close();
  });

  it("fehlen nicht, wenn der Ordner nicht beschreibbar ist", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const blocked = join(dir, "datei");
    writeFileSync(blocked, "");
    const store = new ThumbnailStore(blocked);
    await store.put("a", Buffer.from("bild"), true);
    await store.put("b", Buffer.from("bild"), true);
    expect(String(await store.get("a"))).toBe("bild");
    expect(report).toHaveBeenCalledTimes(1);
    report.mockRestore();
  });

  it("enthalten nie etwas aus der Mitglieder-Community", async () => {
    const thumbnailDir = join(dir, "community");
    const store = new ThumbnailStore(thumbnailDir);
    await store.put("beitrag-sm", Buffer.from("privat"), false);
    expect([...(await store.storedKeys())]).toEqual([]);
    expect(await new ThumbnailStore(thumbnailDir).get("beitrag-sm")).toBeNull();
  });
});
