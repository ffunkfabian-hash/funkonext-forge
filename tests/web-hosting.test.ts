import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const dir = mkdtempSync(path.join(os.tmpdir(), "forge-web-"));
let server: ChildProcess;
let base = "";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  const dist = path.join(dir, "dist");
  mkdirSync(path.join(dist, "assets"), { recursive: true });
  writeFileSync(
    path.join(dist, "index.html"),
    '<!doctype html><html lang="de"><head><title>x</title><script type="module" src="/assets/index-abc.js"></script></head><body><div id="root"></div></body></html>'
  );
  writeFileSync(path.join(dist, "assets", "index-abc.js"), "export {};");
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["--import", "tsx", "apps/api/src/server.ts"], {
    cwd: root,
    stdio: "ignore",
    env: {
      ...process.env,
      NODE_ENV: "development",
      HOST: "127.0.0.1",
      PORT: String(port),
      FORGE_WEB_DIST: dist,
      FORGE_DB_PATH: path.join(dir, "forge.db"),
      FORGE_STORAGE_DIR: path.join(dir, "storage"),
      FORGE_THUMBNAIL_DIR: path.join(dir, "thumbnails"),
      FORGE_COMPUTE_THREADS: "0",
      // Never reach real services, whatever the developer's shell has set.
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      BREVO_API_KEY: "",
      RESEND_API_KEY: "",
      PUBLIC_APP_URL: "",
      RENDER_EXTERNAL_URL: ""
    }
  });
  for (let i = 0; i < 200; i++) {
    if (server.exitCode !== null) throw new Error(`Server beendet mit Code ${server.exitCode}`);
    if (await fetch(`${base}/assets/index-abc.js`).then((r) => r.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Server startet nicht");
}, 60_000);

afterAll(async () => {
  if (server && server.exitCode === null) {
    const closed = new Promise((resolve) => server.once("exit", resolve));
    server.kill();
    await closed;
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe("Auslieferung der Weboberfläche", () => {
  it("lässt Browser die Seite vor jeder Wiederverwendung nachfragen, damit sie nach einem Update nicht weiß bleibt", async () => {
    for (const route of ["/", "/collections", "/faq"]) {
      const res = await fetch(base + route);
      expect(res.status, route).toBe(200);
      expect(await res.text(), route).toContain("/assets/index-abc.js");
      expect(res.headers.get("cache-control"), route).toBe("no-cache");
    }
  });

  it("behält Dateien mit Prüfsumme im Namen lange und meldet fehlende als 404 ohne Zwischenspeichern", async () => {
    expect((await fetch(`${base}/assets/index-abc.js`)).headers.get("cache-control")).toContain("immutable");
    const missing = await fetch(`${base}/assets/index-alt.js`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("no-store");
  });
});
