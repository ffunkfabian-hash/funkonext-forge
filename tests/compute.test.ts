import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { GeometryResult } from "@funkonext/contracts";
import { GeometryCache, type AuthActor } from "@funkonext/core";
import { CURATED_LABEL_TEMPLATES } from "@funkonext/module-labels";
import { CURATED_SPARE_PART_TEMPLATES } from "@funkonext/module-spare-parts";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";
import { LocalCompute, ThreadedCompute, defaultComputeThreads, type ComputeTasks } from "../apps/api/src/compute.js";
import { ThumbnailStore } from "../apps/api/src/thumbnails.js";
import { injectAsMember } from "./member.js";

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
    injectAsMember(api);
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

  it("zeigt dieselben Schriftmuster, auch wenn der Server selbst noch kein Modell berechnet hat", async () => {
    // The list is read once per process, hence a process of its own
    const script = join(dir, "schriften.mts");
    const load = (file: string) => JSON.stringify(pathToFileURL(resolve(file)).href);
    writeFileSync(
      script,
      `const { createApiApp } = await import(${load("apps/api/src/app.ts")});
       const { getManifoldWasm, textOutlines, listFontChoices } = await import(${load("packages/geometry/src/index.ts")});
       const { app } = createApiApp({ computeThreads: 1 });
       const first = (await app.inject({ url: "/api/v1/public/fonts" })).json().items;
       await app.close();
       await getManifoldWasm();
       const wrong = first.filter((f) => f.sample && f.sample.d.split("M").length - 1 !== textOutlines("Grüße 123", f.fontAssetId, 2).loops.length);
       console.log(JSON.stringify({ fonts: first.length, wrong: wrong.map((f) => f.family) }));`
    );
    const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx", script], { cwd: resolve(".") });
    expect(JSON.parse(stdout.trim().split("\n").at(-1)!)).toEqual({ fonts: expect.any(Number), wrong: [] });
  });

  it("schließt gleich nach der letzten Antwort, auch wenn der Browser die Verbindung hält", async () => {
    const { app } = createApiApp({ computeThreads: 1 });
    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    const agent = new Agent({ keepAlive: true });
    const answer = new Promise<number>((done, fail) => {
      const req = request(`${address}/api/v1/public/collections/visitenkarte-nfc/preview`, { method: "POST", agent, headers: { "content-type": "application/json" } }, (res) => {
        res.resume().on("end", () => done(res.statusCode!));
      });
      req.on("error", fail).end("{}");
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const closed = app.close();
    expect(await answer).toBe(200);
    const started = performance.now();
    await closed;
    expect(performance.now() - started).toBeLessThan(2000);
    agent.destroy();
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

  it.each([
    ["abstürzen", `throw new Error("geht nicht");`],
    ["hängen", `setInterval(() => {}, 1000);`],
  ])("rechnet selbst, wenn Threads beim Start %s", async (name, code) => {
    const compute = new ThreadedCompute(2, tasks, { entry: thread(name, code), startTimeoutMs: 500 });
    const background = expect(ask(compute, "b", "background")).rejects.toThrow("CORE.GEOMETRY_ABORTED");
    expect(await Promise.all([ask(compute, "a"), ask(compute, "b", "picture")])).toEqual(["selbst", "selbst"]);
    await background;
    expect(compute.parallel).toBe(false);
    expect(await ask(compute, "c")).toBe("selbst");
    await compute.close();
  });

  it("versucht es später wieder mit Threads", async () => {
    const entry = thread("spaeter", `throw new Error("noch nicht");`);
    const compute = new ThreadedCompute(1, tasks, { entry, retryMs: 300 });
    expect(await ask(compute, "a")).toBe("selbst");
    thread("spaeter", working);
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(await ask(compute, "b")).toBe("b");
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
    const before = new Date(Date.now() - 120_000);
    utimesSync(join(thumbnailDir, "halb.tmp"), before, before);
    writeFileSync(join(thumbnailDir, "neu.tmp"), "wird gerade geschrieben");
    const second = createApiApp({ thumbnailDir });
    const again = await second.app.inject({ url });
    expect(again.body).toBe("von der Platte");
    expect(again.headers.etag).toBe(drawn.headers.etag);
    expect(await second.maintainThumbnails({ prerender: false })).toEqual({ removed: 2, drawn: 0, turned: 0 });
    expect(readdirSync(thumbnailDir).sort()).toEqual([file, "neu.tmp"].sort());
    await second.app.close();
  });

  it("werden vorab gezeichnet, fehlende zuerst, bis der Server endet", async () => {
    const thumbnailDir = join(dir, "vorab");
    const { app, platform, maintainThumbnails } = createApiApp({ thumbnailDir, computeThreads: 1 });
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

  it("zeichnen auch die Drehansichten beliebter Vorlagen vorab, nach deren kleinen Bildern und vor dem übrigen Katalog", async () => {
    const thumbnailDir = join(dir, "vorab-drehen");
    const { app, platform, maintainThumbnails } = createApiApp({ thumbnailDir, computeThreads: 1 });
    const popular = platform.catalog.queryPublicCollections({ sort: "for_you", limit: "all" }).items.slice(0, 2).map((i) => i.slug);
    const [first, second] = popular.map((slug) => platform.catalog.getThumbnailKey(slug));
    const files = () => readdirSync(thumbnailDir).filter((f) => !f.endsWith(".tmp"));
    const small = () => files().filter((f) => f.endsWith(".png"));
    const spins = (key: string | null | undefined) => Array.from({ length: 6 }, (_, i) => `${key}-spin${i}.jpg`);
    const stop = new AbortController();
    const work = maintainThumbnails({ prerender: true, turns: 2, signal: stop.signal });
    await vi.waitFor(() => expect(small().length).toBeGreaterThan(2), { timeout: 100_000, interval: 50 });
    stop.abort();
    const { turned } = await work;
    expect(turned).toBe(12);
    expect(files()).toEqual(expect.arrayContaining([`${first}-sm.png`, `${second}-sm.png`, ...spins(first), ...spins(second)]));
    expect(files().filter((f) => f.endsWith(".jpg"))).toHaveLength(12);
    const madeAt = (file: string) => statSync(join(thumbnailDir, file)).mtimeMs;
    expect(Math.max(madeAt(`${first}-sm.png`), madeAt(`${second}-sm.png`))).toBeLessThanOrEqual(madeAt(spins(first)[0]!));
    // What is there already is not drawn again
    const prepare = vi.spyOn(platform.geometry, "prepare");
    const before = small().length;
    utimesSync(join(thumbnailDir, spins(first)[0]!), 1, 1);
    const over = new AbortController();
    const again = maintainThumbnails({ prerender: true, turns: 2, signal: over.signal });
    // By then it is past the popular ones and draws others
    await vi.waitFor(() => expect(small().length).toBeGreaterThan(before), { timeout: 30_000, interval: 50 });
    over.abort();
    expect((await again).turned).toBe(0);
    const drawn = prepare.mock.calls.map(([spec]) => spec.revisionId);
    expect(drawn.length).toBeGreaterThan(0);
    // but counts as used, so that a full folder loses others first
    expect(madeAt(spins(first)[0]!)).toBeGreaterThan(1000);
    for (const slug of popular) expect(drawn).not.toContain(`thumb:pub:${slug}`);
    await app.close();
  }, 120_000);

  it("werden nicht vorab gezeichnet, wenn das den Server aufhält oder nichts gespeichert werden kann", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const alone = createApiApp({ thumbnailDir: join(dir, "ohne-thread") });
    expect(await alone.maintainThumbnails({ prerender: true, turns: 5 })).toEqual({ removed: 0, drawn: 0, turned: 0 });
    await alone.app.close();
    const full = join(dir, "voll");
    writeFileSync(full, "");
    const { app, platform, maintainThumbnails } = createApiApp({ thumbnailDir: full, computeThreads: 1 });
    const prepare = vi.spyOn(platform.geometry, "prepare");
    expect(await maintainThumbnails({ prerender: true })).toEqual({ removed: 0, drawn: 0, turned: 0 });
    expect(prepare).toHaveBeenCalledTimes(1);
    await app.close();
    report.mockRestore();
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

  it("behalten von Drehansichten nur so viel, wie auf die Platte soll, die am längsten nicht gebrauchten gehen zuerst", async () => {
    const thumbnailDir = join(dir, "drehen");
    const store = new ThumbnailStore(thumbnailDir, 1000);
    await store.write("klein-sm", Buffer.alloc(5000));
    for (let i = 0; i < 6; i++) {
      await store.write(`m${i}-spin0`, Buffer.alloc(300));
      utimesSync(join(thumbnailDir, `m${i}-spin0.jpg`), i, i);
    }
    // The fourth and the sixth exceed the limit, each time down to 800 bytes
    expect(readdirSync(thumbnailDir).sort()).toEqual(["klein-sm.png", "m4-spin0.jpg", "m5-spin0.jpg"]);
    // Read from disk, as after a restart: the older one is in use again and stays
    const later = new ThumbnailStore(thumbnailDir, 1000);
    await later.get("m4-spin0");
    await vi.waitFor(() => expect(statSync(join(thumbnailDir, "m4-spin0.jpg")).mtimeMs).toBeGreaterThan(5000));
    await later.write("m6-spin0", Buffer.alloc(250));
    await later.write("m7-spin0", Buffer.alloc(200));
    expect(readdirSync(thumbnailDir)).toContain("m4-spin0.jpg");
    expect(readdirSync(thumbnailDir)).not.toContain("m5-spin0.jpg");
  });

  it("behalten Drehansichten, die ständig aus dem Arbeitsspeicher kommen", async () => {
    const thumbnailDir = join(dir, "drehen-speicher");
    const store = new ThumbnailStore(thumbnailDir, 1000);
    const age = (key: string, at: number) => utimesSync(join(thumbnailDir, `${key}.jpg`), at, at);
    await store.put("beliebt-spin0", Buffer.alloc(300), true);
    await store.write("selten-spin0", Buffer.alloc(300));
    age("beliebt-spin0", 1);
    age("selten-spin0", 2);
    await store.get("beliebt-spin0");
    await vi.waitFor(() => expect(statSync(join(thumbnailDir, "beliebt-spin0.jpg")).mtimeMs).toBeGreaterThan(5000));
    await store.write("neu1-spin0", Buffer.alloc(300));
    await store.write("neu2-spin0", Buffer.alloc(200));
    expect(readdirSync(thumbnailDir).sort()).toEqual(["beliebt-spin0.jpg", "neu1-spin0.jpg", "neu2-spin0.jpg"]);
  });

  it("verlieren beim Vorabzeichnen in einen vollen Ordner zuerst, was nicht beliebt ist", async () => {
    const thumbnailDir = join(dir, "drehen-voll");
    const earlier = new ThumbnailStore(thumbnailDir, 1000);
    for (const [i, key] of ["pop0", "pop1", "besucher"].entries()) {
      await earlier.write(`${key}-spin0`, Buffer.alloc(300));
      utimesSync(join(thumbnailDir, `${key}-spin0.jpg`), i + 1, i + 1);
    }
    const store = new ThumbnailStore(thumbnailDir, 1000);
    await store.keepLongest(["pop0-spin0", "pop1-spin0", "fehlt-spin0"]);
    const at = (key: string) => statSync(join(thumbnailDir, `${key}-spin0.jpg`)).mtimeMs;
    expect(at("pop0")).toBeGreaterThan(at("pop1"));
    await store.write("fehlt-spin0", Buffer.alloc(200));
    expect(readdirSync(thumbnailDir).sort()).toEqual(["fehlt-spin0.jpg", "pop0-spin0.jpg", "pop1-spin0.jpg"]);
  });

  it("Drehansichten lassen Vorschaubildern den Vortritt, auch ohne eigenen Thread", async () => {
    const done: string[] = [];
    const tasks = { build: async (name: string) => { await new Promise((r) => setTimeout(r, 5)); done.push(name); } } as unknown as ConstructorParameters<typeof LocalCompute>[0];
    const compute = new LocalCompute(tasks);
    const run = (name: string, priority: "picture" | "turn") => compute.run("build", [name] as never, priority);
    await Promise.all([run("turn 1", "turn"), run("turn 2", "turn"), run("bild 1", "picture"), run("bild 2", "picture")]);
    expect(done).toEqual(["bild 1", "bild 2", "turn 1", "turn 2"]);
  });

  it("enthalten nie etwas aus der Mitglieder-Community", async () => {
    const thumbnailDir = join(dir, "community");
    const store = new ThumbnailStore(thumbnailDir);
    await store.put("beitrag-sm", Buffer.from("privat"), false);
    expect(await store.sizeOf("beitrag-sm")).toBe(0);
    expect(await new ThumbnailStore(thumbnailDir).get("beitrag-sm")).toBeNull();
  });
});

describe("Vorgabe für Rechen-Threads", () => {
  it("richtet sich nach Kernen und Speicher und lässt einen Kern frei", () => {
    const gb = 1024 ** 3;
    const cases = [[1, 1, 1], [2, 2, 1], [2, 8, 1], [4, 1.9, 1], [4, 3.8, 3], [4, 3, 2], [8, 0.5, 1], [16, 64, 3]] as const;
    for (const [cores, memory, threads] of cases) expect(defaultComputeThreads(cores, memory * gb), `${cores} Kerne, ${memory} GB`).toBe(threads);
  });
});
