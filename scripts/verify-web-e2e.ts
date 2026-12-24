import { spawn } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { mkdir, realpath, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { createApiApp } from "../apps/api/src/app.js";
import { buildContentSecurityPolicy } from "../apps/api/src/seo.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const WEB_DIST = await realpath(path.join(ROOT, "apps/web/dist"));
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const CHROME_DIR = path.join(os.tmpdir(), `fnx-e2e-chrome-${Date.now()}`);

await rm(CHROME_DIR, { recursive: true, force: true });
await mkdir(CHROME_DIR, { recursive: true });

// Start real Fastify API on ephemeral port
const { app, platform } = createApiApp();
const apiAddr = await app.listen({ port: 0, host: "127.0.0.1" });
const apiPort = new URL(apiAddr).port;

// Static + API proxy server simulating production origin
const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};
const loadedAssets = new Set<string>();
// The same policy as in production: whatever it blocks shows up as a console error and fails this run
const contentSecurityPolicy = buildContentSecurityPolicy(readFileSync(path.join(WEB_DIST, "index.html"), "utf8"));

const proxyServer = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (url.pathname.startsWith("/api/")) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      // accept-encoding weglassen: fetch() entpackt selbst, der Proxy würde sonst "content-encoding: br" über Klartext melden
      if (typeof v === "string" && k !== "host" && k !== "content-length" && k !== "accept-encoding") headers[k] = v;
    }
    const upstream = await fetch(`http://127.0.0.1:${apiPort}${url.pathname}${url.search}`, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });
    const outHeaders: Record<string, string | string[]> = {};
    upstream.headers.forEach((v, k) => {
      if (k !== "transfer-encoding" && k !== "content-encoding" && k !== "content-length") outHeaders[k] = v;
    });
    const setCookies = (upstream.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.();
    if (setCookies?.length) outHeaders["set-cookie"] = setCookies;
    res.writeHead(upstream.status, outHeaders);
    res.end(Buffer.from(await upstream.arrayBuffer()));
    return;
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel.startsWith("/assets/")) loadedAssets.add(rel);
  let filePath = path.resolve(WEB_DIST, `.${rel}`);
  try {
    const st = await stat(filePath);
    if (st.isDirectory()) filePath = path.join(WEB_DIST, "index.html");
  } catch {
    filePath = path.join(WEB_DIST, "index.html");
  }
  const info = await stat(filePath);
  res.writeHead(200, {
    "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
    "Content-Length": info.size,
    ...(filePath.endsWith(".html") ? { "Content-Security-Policy": contentSecurityPolicy } : {}),
  });
  createReadStream(filePath).pipe(res);
});
await new Promise<void>((r) => proxyServer.listen(0, "127.0.0.1", r));
const baseUrl = `http://127.0.0.1:${(proxyServer.address() as { port: number }).port}`;

const chrome = spawn(
  CHROME,
  [
    "--headless=new", "--no-sandbox", "--disable-crash-reporter", "--disable-gpu",
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-port=0",
    `--user-data-dir=${CHROME_DIR}`, "about:blank",
  ],
  { stdio: ["ignore", "pipe", "pipe"] }
);

const wsUrl = await new Promise<string>((resolve, reject) => {
  const t = setTimeout(() => reject(new Error("Chrome timeout")), 15000);
  let buf = "";
  chrome.stderr.on("data", (c) => {
    buf += c.toString();
    const m = buf.match(/DevTools listening on (ws:\/\/[^\r\n]+)/);
    if (m) { clearTimeout(t); resolve(m[1]!.trim()); }
  });
});

const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r));
let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const exceptions: string[] = [];
const consoleErrors: string[] = [];

ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(String(ev.data));
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id)!;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  }
  if (msg.method === "Runtime.exceptionThrown") exceptions.push(msg.params.exceptionDetails?.text || "exception");
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
    consoleErrors.push(msg.params.args?.map((a: any) => a.value || a.description).join(" "));
  }
});

const cdp = (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
  new Promise<any>((resolve, reject) => {
    const id = nextId++;
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout on ${method}`)); }, 12000);
    pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

try {
  const { targetId } = await cdp("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  await cdp("Page.enable", {}, sessionId);
  await cdp("Runtime.enable", {}, sessionId);

  const evalJs = async (expression: string) =>
    (await cdp("Runtime.evaluate", { expression, returnByValue: true }, sessionId)).result?.value;
  const waitFor = async (expr: string, ms = 10000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const v = await evalJs(expr);
      if (v) return v;
      await new Promise((r) => setTimeout(r, 120));
    }
    return null;
  };

  // 1. Public Home & Code-Splitting check (F02, Section 24)
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
  await cdp("Page.navigate", { url: `${baseUrl}/` }, sessionId);
  const guestNav = await waitFor(`(() => {
    const links = [...document.querySelectorAll(".fnx-nav-link")].map(a => a.textContent.trim());
    return links.length ? links : null;
  })()`);
  console.log("1. GUEST NAV:", JSON.stringify(guestNav));
  if (JSON.stringify(guestNav) !== JSON.stringify(["Home", "Kollektionen", "FAQ"])) {
    throw new Error("Gast-Navigation nicht exakt Home/Kollektionen/FAQ: " + JSON.stringify(guestNav));
  }
  const threeLoadedOnPublic = [...loadedAssets].some((a) => a.includes("vendor-three"));
  console.log("2. THREE.JS LOADED ON PUBLIC:", threeLoadedOnPublic);
  if (threeLoadedOnPublic) throw new Error("Three.js wurde auf öffentlicher Gastseite geladen!");

  // 1b. Public Legal Pages (/imprint, /privacy, /terms, /licenses, /report-abuse) without Three.js
  for (const [pathUrl, heading] of [
    ["/imprint", "Impressum"],
    ["/privacy", "Datenschutzerklärung"],
    ["/terms", "Nutzungsbedingungen"],
    ["/licenses", "Schriftlizenzen"],
    ["/report-abuse", "Rechtsverstoß"],
  ] as const) {
    await cdp("Page.navigate", { url: `${baseUrl}${pathUrl}` }, sessionId);
    const ok = await waitFor(`document.querySelector("h1")?.textContent?.includes(${JSON.stringify(heading)})`, 6000);
    if (!ok) throw new Error(`Rechtsseite ${pathUrl} zeigt erwartete Überschrift '${heading}' nicht`);
  }
  const threeAfterLegal = [...loadedAssets].some((a) => a.includes("vendor-three"));
  if (threeAfterLegal) throw new Error("Three.js wurde auf einer Rechtsseite geladen!");
  console.log("2b. LEGAL PAGES (/imprint, /privacy, /terms, /licenses, /report-abuse): PASS (no Three.js)");
  await cdp("Page.navigate", { url: `${baseUrl}/` }, sessionId);
  await waitFor(`document.querySelectorAll(".fnx-nav-link").length === 3`);

  // 1c. Verify Home Discovery Hub (Für dich / Top / Beliebt / Neuste + Suche + Kategorie-Filter + Kacheln/Liste + Zufällig)
  const homeDiscovery = await waitFor(`(() => {
    const t = document.body.innerText;
    const catSelect = document.querySelector('select[aria-label="Kategorie auf Startseite filtern"]');
    const hasSearch = Boolean(document.querySelector('input[aria-label="Startseite durchsuchen"]'));
    const hasListBtn = [...document.querySelectorAll(".fnx-view-btn")].some(b => b.textContent.includes("Liste"));
    const hasRandomBtn = [...document.querySelectorAll("button")].some(b => b.textContent.includes("Zufällig"));
    const catOpts = catSelect ? catSelect.querySelectorAll("option").length : 0;
    return t.includes("Für dich") && t.includes("Top") && t.includes("Beliebt") && t.includes("Neuste") && catOpts >= 10 && hasSearch && hasListBtn && hasRandomBtn
      ? { catOpts, hasSearch, hasListBtn, hasRandomBtn }
      : null;
  })()`, 10000);
  console.log("1c. HOME DISCOVERY (FÜR DICH/TOP/BELIEBT/NEUSTE + SUCHE + KATEGORIE-FILTER + LISTE + ZUFÄLLIG):", JSON.stringify(homeDiscovery));
  if (!homeDiscovery) throw new Error("Home-Discovery-Elemente fehlen");

  // Toggle Kacheln -> Liste -> Kacheln on Home and verify List rows render cleanly
  await evalJs(`[...document.querySelectorAll(".fnx-view-btn")].find(b => b.textContent.includes("Liste")).click()`);
  const listRowCount = await waitFor(`document.querySelectorAll(".fnx-model-row").length >= 12 ? document.querySelectorAll(".fnx-model-row").length : null`, 6000);
  console.log("1d. HOME LIST VIEW ROWS:", listRowCount);
  if (!listRowCount) throw new Error("Listenansicht auf Home rendert nicht");
  await evalJs(`[...document.querySelectorAll(".fnx-view-btn")].find(b => b.textContent.includes("Kacheln")).click()`);

  // Click "🎲 Zufällig" on Home and confirm it opens a real /collections/:slug model detail page!
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Zufällig")).click()`);
  const randPath = await waitFor(`location.pathname.startsWith("/collections/") && location.pathname.length > 14 ? location.pathname : null`, 8000);
  console.log("1e. RANDOM BUTTON OPENED MODEL:", randPath);
  if (!randPath) throw new Error("Zufällig-Button hat kein Modell geöffnet");
  await cdp("Page.navigate", { url: `${baseUrl}/` }, sessionId);
  await waitFor(`document.querySelectorAll(".fnx-card--interactive").length >= 12`, 8000);

  // 2. Responsive checks across ALL 5 required widths (320, 390, 768, 1024, 1440) + Sticky Footer (F42)
  for (const width of [320, 390, 768, 1024, 1440]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 }, sessionId);
    await new Promise((r) => setTimeout(r, 80));
    const layout = await evalJs(`({
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      footerBottom: Math.round(document.querySelector(".fnx-footer").getBoundingClientRect().bottom),
      vh: window.innerHeight
    })`);
    if (layout.overflow) throw new Error(`Horizontaler Überlauf bei ${width}px: ${JSON.stringify(layout)}`);
  }
  console.log("3. RESPONSIVE 5 BREAKPOINTS (320/390/768/1024/1440): PASS");

  /** The cards below the preview once ran across the footer, because the editor had a fixed height. */
  const checkFooterBelowEditor = async (where: string) => {
    for (const [width, height] of [[1920, 920], [1440, 900], [1280, 640], [1181, 800], [1100, 800], [1024, 768], [768, 1024], [390, 844]] as const) {
      await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 769 }, sessionId);
      await new Promise((r) => setTimeout(r, 150));
      const found = await evalJs(`(() => {
        const bottom = (e) => Math.round(e.getBoundingClientRect().bottom + window.scrollY);
        const parts = [...document.querySelectorAll(".fnx-editor-shell, .fnx-editor-shell > *, .fnx-editor-shell > section > *")];
        const footer = document.querySelector(".fnx-footer");
        return { parts: parts.length, content: Math.max(...parts.map(bottom)), footerTop: Math.round(footer.getBoundingClientRect().top + window.scrollY), footerBottom: bottom(footer), page: document.documentElement.scrollHeight };
      })()`);
      if (found.parts < 4 || found.content > found.footerTop || found.footerBottom < found.page - 1) {
        throw new Error(`Footer überdeckt den Editor (${where}, ${width}×${height}): ${JSON.stringify(found)}`);
      }
    }
    console.log(`3d. FOOTER UNTER DEM EDITOR (${where}): PASS`);
  };

  // 2b. Smartphone (390px) & Tablet Portrait (768px): what visitors see & Mobile Nav E2E
  const smallScreens = [
    { name: "smartphone-390", width: 390, height: 844, mobile: true },
    { name: "tablet-768", width: 768, height: 1024, mobile: true },
  ];
  for (const bp of smallScreens) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: bp.width, height: bp.height, deviceScaleFactor: 2, mobile: bp.mobile }, sessionId);
    await cdp("Page.navigate", { url: `${baseUrl}/collections` }, sessionId);
    await waitFor(`document.querySelectorAll(".fnx-collection-card").length === 12`, 8000);
    const colLayout = await evalJs(`({
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      bottomNavDisplay: getComputedStyle(document.querySelector(".fnx-mobile-bottom-nav")).display,
      hasFilterBar: Boolean(document.querySelector(".fnx-discovery-bar, .fnx-filter-bar")),
    })`);
    if (colLayout.overflow) throw new Error(`Überlauf auf /collections bei ${bp.name}: ${JSON.stringify(colLayout)}`);
    if (!colLayout.hasFilterBar || colLayout.bottomNavDisplay === "none") {
      throw new Error(`Mobile Bottom Nav oder FilterBar fehlt bei ${bp.name}: ${JSON.stringify(colLayout)}`);
    }

    // Visitors turn pictures of the model, which sit above the parameters
    await cdp("Page.navigate", { url: `${baseUrl}/collections/hinge-box-klassisch` }, sessionId);
    await waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent.includes("Von allen Seiten ansehen"))`, 8000);
    await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Von allen Seiten ansehen")).click()`);
    const spin = await waitFor(`(() => {
      const stage = document.querySelector('[data-testid="fnx-spin"][data-ready="true"] .fnx-spin-stage');
      const aside = document.querySelector(".fnx-editor-shell > aside");
      if (!stage || !aside) return null;
      const r = stage.getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth > window.innerWidth + 1, width: Math.round(r.width), aboveParams: r.top < aside.getBoundingClientRect().top, canvases: document.querySelectorAll(".fnx-viewport-canvas").length };
    })()`, 45000);
    if (!spin || spin.overflow || spin.width < bp.width - 60 || !spin.aboveParams || spin.canvases) throw new Error(`Drehansicht für Gäste fehlerhaft bei ${bp.name}: ${JSON.stringify(spin)}`);
    console.log(`3b. DREHANSICHT FÜR GÄSTE (${bp.name}):`, JSON.stringify(spin));
  }
  await evalJs(`window.scrollTo(0, 0)`);
  await checkFooterBelowEditor("öffentliche Anpassung");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
  await cdp("Page.navigate", { url: `${baseUrl}/` }, sessionId);
  await waitFor(`document.querySelectorAll(".fnx-nav-link").length === 3`);

  // 3. Themes (dark/light/system) & 5 Languages (F42)
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
  await evalJs(`document.querySelector('[data-theme-btn="dark"]').click()`);
  const darkTheme = await evalJs(`document.documentElement.dataset.theme`);
  // Deutsch und Englisch stehen zur Wahl; der Wechsel wirkt sofort und bleibt nach dem Neuladen, eine unbekannte Sprache fällt auf Deutsch zurück.
  await evalJs(`document.querySelector('[data-lang-trigger="true"]').click()`);
  await waitFor(`Boolean(document.querySelector('[data-lang-option="de"]'))`);
  const offeredLangs = await evalJs(`[...document.querySelectorAll('[data-lang-option]')].map(e => e.getAttribute('data-lang-option'))`);
  const navLabel = `[...document.querySelectorAll(".fnx-nav-link")][1]?.textContent?.trim()`;
  await evalJs(`document.querySelector('[data-lang-option="en"]').click()`);
  const enNow = await waitFor(`${navLabel} === "Collections" && document.documentElement.lang === "en"`);
  await cdp("Page.navigate", { url: `${baseUrl}/` }, sessionId);
  const enKept = await waitFor(`${navLabel} === "Collections"`);
  await evalJs(`localStorage.setItem("fnx-locale", "fr")`);
  await cdp("Page.navigate", { url: `${baseUrl}/` }, sessionId);
  const deFallback = await waitFor(`${navLabel} === "Kollektionen"`);
  console.log("4. THEME & I18N:", JSON.stringify({ darkTheme, offeredLangs, enNow: Boolean(enNow), enKept: Boolean(enKept), deFallback: Boolean(deFallback) }));
  if (darkTheme !== "dark" || JSON.stringify(offeredLangs) !== JSON.stringify(["de", "en"]) || !enNow || !enKept || !deFallback) {
    throw new Error("Theme oder Sprachauswahl fehlgeschlagen");
  }

  // 4. Guest accessing /app directly sees gate (F03)
  await cdp("Page.navigate", { url: `${baseUrl}/app` }, sessionId);
  const gateText = await waitFor(`document.querySelector("h1")?.textContent?.includes("Anmeldung erforderlich")`);
  console.log("5. GUEST PROTECTED ROUTE GATE (/app):", Boolean(gateText));
  if (!gateText) throw new Error("Gast sah /app ohne Gate");

  // 5a. Visitors look at everything; whatever they try to do asks for an account
  const clickText = (text: string, scope = "button") => evalJs(`[...document.querySelectorAll(${JSON.stringify(scope)})].find((b) => b.textContent.includes(${JSON.stringify(text)})).click()`);
  const expectGate = async (what: string) => {
    if (!(await waitFor(`Boolean(document.querySelector("#fnx-account-gate-title"))`, 4000))) throw new Error(`Gast: ${what} fragt nicht nach einem Konto`);
    await clickText("Weiter ansehen");
    if (!(await waitFor(`!document.querySelector("#fnx-account-gate-title")`, 4000))) throw new Error(`Gast: ${what}, Fenster schließt nicht`);
  };
  await cdp("Page.navigate", { url: `${baseUrl}/schrank` }, sessionId);
  if (!(await waitFor(`document.querySelectorAll("[data-part]").length === 8`, 12000))) throw new Error("Gast sieht den Schrankplan nicht");
  await evalJs(`document.querySelector('[data-part="3"]').focus()`);
  await evalJs(`document.querySelector('[data-part="3"]').dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }))`);
  await expectGate("Modul verschieben");
  await evalJs(`document.querySelector('[data-action="print"]').click()`);
  await expectGate("Druck vorbereiten");
  await evalJs(`document.querySelector(".fnx-cab-modules button[data-module]").click()`);
  await expectGate("Modul hinzufügen");
  await clickText("3D-Montage", '[role="tab"]');
  if (!(await waitFor(`Boolean(document.querySelector('[data-testid="fnx-spin"][data-ready="true"]'))`, 45000))) throw new Error("Gast sieht die 3D-Montage nicht als Drehansicht");
  await clickText("2D-Plan", '[role="tab"]');
  if ((await evalJs(`document.querySelectorAll("[data-part]").length`)) !== 8 || (await evalJs(`localStorage.getItem("fnx-draft:guest:schrank")`))) throw new Error("Gast konnte den Schrankplan ändern");
  await cdp("Page.navigate", { url: `${baseUrl}/paracord?modus=frei` }, sessionId);
  if (!(await waitFor(`document.querySelectorAll(".fnx-cord-pattern").length === 13 && /Vorbereitung · \\d+ Schritte/.test(document.body.innerText)`, 12000))) throw new Error("Gast sieht die Paracord-Anleitung nicht");
  await clickText("Übungsbrett", ".fnx-cord-mode button");
  await expectGate("Übungsbrett");
  await clickText("Freies Flechten", ".fnx-cord-mode button");
  await expectGate("Freies Flechten");
  console.log("5a. GAST SCHRANK/PARACORD: alles sichtbar, Ändern fragt nach einem Konto");

  // 5. Public template -> Register -> Verify -> Private Studio Project with EditorShell & Viewport3D (F04, F18)
  await cdp("Page.navigate", { url: `${baseUrl}/collections/referenz-pruefkoerper-50x26` }, sessionId);
  const custBtn = await waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent.includes("Von allen Seiten ansehen"))`);
  if (!custBtn) throw new Error("„Von allen Seiten ansehen“ fehlt auf der Detailseite");
  await clickText("Von allen Seiten ansehen");
  // Ohne Konto: Werte sichtbar, aber gesperrt; ein Klick darauf fragt nach einem Konto
  const locked = await waitFor(`document.querySelector("#g-len")?.matches(":disabled") && Boolean(document.querySelector('[data-testid="fnx-spin"][data-ready="true"]'))`, 45000);
  if (!locked) throw new Error("Gast sieht die Vorlage nicht oder kann sie verändern");
  const lenAt = await evalJs(`(() => { const el = document.querySelector("#g-len"); el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x: lenAt.x, y: lenAt.y, button: "left", clickCount: 1 }, sessionId);
  await expectGate("Maß ändern");
  // Dragging turns the pictures
  await evalJs(`document.querySelector(".fnx-spin-stage").scrollIntoView({ block: "center", behavior: "instant" })`);
  await new Promise((r) => setTimeout(r, 400));
  const stageAt = await evalJs(`(() => { const el = document.querySelector(".fnx-spin-stage"); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; })()`);
  await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: stageAt.x, y: stageAt.y, button: "left", clickCount: 1 }, sessionId);
  await new Promise((r) => setTimeout(r, 200));
  const spinFrame = `Number(document.querySelector('[data-testid="fnx-spin"]').dataset.frame)`;
  const frameBefore = (await evalJs(spinFrame)) as number;
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: stageAt.x + stageAt.w / 4, y: stageAt.y, button: "left", buttons: 1 }, sessionId);
  await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: stageAt.x + stageAt.w / 4, y: stageAt.y, button: "left", clickCount: 1 }, sessionId);
  if (!(await waitFor(`${spinFrame} === ${(frameBefore + 9) % 36}`, 4000))) throw new Error(`Drehansicht folgt dem Ziehen nicht: ${frameBefore} → ${await evalJs(spinFrame)}`);
  await clickText("3MF");
  await expectGate("Herunterladen");
  await clickText("Anpassen freischalten");
  await waitFor(`Boolean(document.querySelector("#fnx-account-gate-title"))`);
  await clickText("Kostenlos registrieren", '[role="dialog"] button');
  await waitFor(`Boolean(document.querySelector("#auth-name"))`);
  await evalJs(`(() => {
    const set = (id, val) => { const el = document.querySelector(id); const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; d.call(el, val); el.dispatchEvent(new Event('input', { bubbles: true })); };
    set("#auth-name", "E2E Tester");
    set("#auth-email", "e2e-web@funkonext.test");
    set("#auth-pass", "StrongWebPass123!");
    const cb = document.querySelector("#auth-privacy");
    if (cb && !cb.checked) cb.click();
    document.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  })()`);
  await waitFor(`Boolean(document.querySelector("#auth-vtok")?.value)`);
  // Wie der Link aus der E-Mail: eine frisch geladene Seite, die von der Vorlage nichts weiß
  const mailToken = await evalJs(`document.querySelector("#auth-vtok").value`);
  await cdp("Page.navigate", { url: `${baseUrl}/auth/verify?token=${encodeURIComponent(mailToken)}` }, sessionId);
  await waitFor(`document.body.innerText.includes("erfolgreich bestätigt")`, 8000);
  await clickText("Zur Anmeldung");
  const signIn = async () => {
    await waitFor(`Boolean(document.querySelector("#auth-pass")) && !document.querySelector("#auth-name")`);
    await evalJs(`(() => {
      const set = (id, val) => { const el = document.querySelector(id); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, val); el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("#auth-email", "e2e-web@funkonext.test");
      set("#auth-pass", "StrongWebPass123!");
      document.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    })()`);
  };
  await signIn();
  // Zurück an der Vorlage, jetzt frei: Länge 50 -> 64 mm. Der Wert muss das Zurückgehen überstehen.
  const unlocked = await waitFor(`(() => { const el = document.querySelector("#g-len"); return Boolean(el && !el.matches(":disabled") && !location.search); })()`, 12000);
  if (!unlocked) throw new Error("Nach der Bestätigung öffnet sich die Vorlage nicht zum Anpassen: " + (await evalJs(`location.href`)));
  await evalJs(`(() => {
    const el = document.querySelector("#g-len");
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "64");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.blur();
  })()`);
  await waitFor(`document.querySelector("#g-len")?.value === "64"`);
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("← Zurück")).click()`);
  const resumeBtn = await waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent.includes("Anpassung fortsetzen"))`);
  if (!resumeBtn) throw new Error("Nach dem Zurückgehen wird die Anpassung nicht zum Weitermachen angeboten");
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Anpassung fortsetzen")).click()`);
  const resumed = await waitFor(`document.querySelector("#g-len")?.value === "64"`);
  if (!resumed) throw new Error("Die Anpassung ging beim Zurückgehen verloren");
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Als Projekt speichern")).click()`);

  const studioLoaded = await waitFor(`(() => {
    if (!location.pathname.startsWith("/app/projects/")) return null;
    const h1 = document.querySelector("h1")?.textContent || "";
    const dims = document.querySelector("figure")?.innerText || "";
    const has2d = [...document.querySelectorAll("button")].some(b => b.textContent.trim() === "2D");
    const has3d = [...document.querySelectorAll("button")].some(b => b.textContent.trim() === "3D");
    if (!dims.includes("64 mm") || !has2d || !has3d) return null;
    return { path: location.pathname, h1, has2d, has3d };
  })()`, 12000);
  console.log("6. F04 TEMPLATE -> VERIFY -> STUDIO PROJECT:", JSON.stringify(studioLoaded));
  if (!studioLoaded) throw new Error("Weiterleitung nach Registrierung ins Studio fehlgeschlagen");

  // 6b. Labels Module (/app/create/labels -> Start curated template -> EditorShell with 2D/3D + CSV panel!)
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/labels` }, sessionId);
  const labelsTemplatesLoaded = await waitFor(`(() => {
    const h1 = document.querySelector("h1")?.textContent || "";
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("Vorlage anpassen"));
    return h1.includes("Schilder") && btns.length === 12 ? btns.length : null;
  })()`, 10000);
  console.log("6b. LABELS CREATE ROUTE (/app/create/labels) TEMPLATES:", labelsTemplatesLoaded);
  if (labelsTemplatesLoaded !== 12) throw new Error("Erwartete 12 kuratierte Labels-Vorlagen auf /app/create/labels, erhalten: " + labelsTemplatesLoaded);

  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Vorlage anpassen")).click()`);
  const labelsEditorLoaded = await waitFor(`(() => {
    if (!location.pathname.startsWith("/app/projects/")) return null;
    const dims = document.querySelector("figure")?.innerText || "";
    const hasFamily = Boolean(document.querySelector("#lbl-family"));
    const hasCsv = document.body.innerText.includes("aus einer Tabelle");
    if (!hasFamily || !hasCsv || !dims.includes("80 mm")) return null;
    return { path: location.pathname, hasFamily, hasCsv };
  })()`, 12000);
  console.log("6c. LABELS EDITOR SHELL + LIVE 3D/2D + CSV PANEL:", JSON.stringify(labelsEditorLoaded));
  if (!labelsEditorLoaded) throw new Error("Labels-EditorShell wurde nicht korrekt geladen");

  // Unsaved values survive a reload, saving keeps what is typed meanwhile, and discarding returns to the saved version
  const setWidth = (value: number) => `(() => {
    const el = document.querySelector("#lbl-w");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "${value}");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  })()`;
  const clickButton = (label: string) => `[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "${label}").click()`;
  const widthIs = (value: number, status: string) =>
    `document.querySelector("#lbl-w")?.value === "${value}" && document.body.innerText.includes("${status}")`;
  await evalJs(setWidth(82));
  await waitFor(widthIs(82, "Änderungen"), 5000);
  await cdp("Page.reload", {}, sessionId);
  const draftBack = await waitFor(`${widthIs(82, "Änderungen")} && Boolean(document.querySelector('[data-testid="fnx-draft-notice"]'))`, 10000);
  await evalJs(`${clickButton("Speichern")}; setTimeout(() => ${setWidth(84)}, 0);`);
  const typedWhileSaving = await waitFor(`${widthIs(84, "Änderungen")} && document.body.innerText.includes("Version 2")`, 8000);
  await cdp("Page.reload", {}, sessionId);
  await waitFor(`Boolean(document.querySelector('[data-testid="fnx-draft-notice"]'))`, 10000);
  await evalJs(clickButton("Änderungen verwerfen"));
  const discarded = await waitFor(widthIs(82, "Bereit"), 5000);
  console.log("6c-2. ENTWURF NACH NEULADEN / TIPPEN BEIM SPEICHERN / VERWERFEN:", Boolean(draftBack), Boolean(typedWhileSaving), Boolean(discarded));
  if (!draftBack || !typedWhileSaving || !discarded) throw new Error("Ungespeicherte Änderungen gehen verloren");

  // A download asked for while an earlier save is still running waits for it and saves the rest as a version of its own
  await evalJs(`(() => {
    const send = window.fetch;
    window.fetch = async (url, init) => {
      if (init?.method === "POST" && String(url).endsWith("/revisions")) await new Promise((r) => setTimeout(r, 1200));
      return send(url, init);
    };
  })()`);
  await evalJs(setWidth(86));
  await waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent.startsWith("Exportieren") && !b.disabled)`, 8000);
  await evalJs(`${clickButton("Speichern")}; setTimeout(() => ${setWidth(88)}, 50);`);
  await evalJs(clickButton("Exportieren (STL / 3MF)"));
  await waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Jetzt exportieren")`, 3000);
  await evalJs(clickButton("Jetzt exportieren"));
  const exportedLatest = await waitFor(`${widthIs(88, "Version 4")} && document.body.innerText.includes("erfolgreich erzeugt")`, 15000);
  console.log("6c-3. HERUNTERLADEN WÄHREND DES SPEICHERNS:", Boolean(exportedLatest));
  if (!exportedLatest) throw new Error("Herunterladen während des Speicherns schlägt fehl");

  // Values that no longer fit the saved version stay available until the member has decided about them
  await evalJs(setWidth(89));
  await waitFor(widthIs(89, "Änderungen"), 5000);
  await evalJs(`(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith("fnx-draft:"));
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), revisionCounter: 1 }));
  })()`);
  const undecided = `document.body.innerText.includes("Ältere Änderungen verwerfen")`;
  await cdp("Page.reload", {}, sessionId);
  const asked = await waitFor(`${widthIs(88, "Version 4")} && ${undecided}`, 10000);
  await evalJs(setWidth(90));
  await evalJs(clickButton("Speichern"));
  await waitFor(widthIs(90, "Version 5"), 8000);
  await cdp("Page.reload", {}, sessionId);
  const askedAgain = await waitFor(`${widthIs(90, "Version 5")} && ${undecided}`, 10000);
  await evalJs(clickButton("Ältere Änderungen verwerfen"));
  const forgotten = await waitFor(`!${undecided} && !Object.keys(localStorage).some(k => k.startsWith("fnx-draft:"))`, 3000);
  console.log("6c-4. ÄLTERE ÄNDERUNGEN BLEIBEN BIS ZUR ENTSCHEIDUNG:", Boolean(asked), Boolean(askedAgain), Boolean(forgotten));
  if (!asked || !askedAgain || !forgotten) throw new Error("Ältere ungespeicherte Änderungen werden nicht richtig behandelt");

  // Toggle 2D front view and verify SVG renders cleanly
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "2D").click()`);
  const has2dSvg = await waitFor(`document.querySelector(".fnx-viewport-2d img")?.naturalWidth > 0`, 5000);
  console.log("6d. LABELS 2D FRONT VIEW SVG:", Boolean(has2dSvg));
  if (!has2dSvg) throw new Error("Labels 2D-Ansicht rendert kein SVG");

  // 6e. Spare-Parts Module (/app/create/spare-parts -> 6 family cards -> EditorShell + derived dims + FitTest panel!)
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/spare-parts` }, sessionId);
  const spareTemplatesLoaded = await waitFor(`(() => {
    const h1 = document.querySelector("h1")?.textContent || "";
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("Vorlage anpassen"));
    return h1.includes("Ersatzteile") && btns.length === 6 ? btns.length : null;
  })()`, 10000);
  console.log("6e. SPARE-PARTS CREATE ROUTE (/app/create/spare-parts) TEMPLATES:", spareTemplatesLoaded);
  if (spareTemplatesLoaded !== 6) throw new Error("Erwartete 6 Ersatzteil-Vorlagen, erhalten: " + spareTemplatesLoaded);

  // An own object and an own print profile first: the editor offers both
  const fillAndSave = async (path: string, field: string, value: string, button: string) => {
    await cdp("Page.navigate", { url: `${baseUrl}${path}` }, sessionId);
    await waitFor(`Boolean(document.querySelector("${field}"))`, 8000);
    await evalJs(`(() => {
      const input = document.querySelector("${field}");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "${value}");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await evalJs(`[...document.querySelectorAll("button")].find((b) => b.textContent.includes("${button}")).click()`);
    if (!(await waitFor(`[...document.querySelectorAll("main strong")].some((e) => e.textContent === "${value}")`, 8000))) {
      throw new Error(`„${value}“ ließ sich nicht speichern: ` + (await evalJs(`document.querySelector("main").innerText.slice(0, 300)`)));
    }
  };
  await fillAndSave("/app/objects", "#obj-name", "Prüfstab", "Gegenstand speichern");
  await fillAndSave("/app/settings", "#pp-name", "Prüfdrucker", "Druckprofil speichern");
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/spare-parts` }, sessionId);
  await waitFor(`[...document.querySelectorAll("button")].some((b) => b.textContent.includes("Vorlage anpassen"))`, 10000);

  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Vorlage anpassen")).click()`);
  const spareEditorLoaded = await waitFor(`(() => {
    if (!location.pathname.startsWith("/app/projects/")) return null;
    const text = document.body.innerText;
    const hasVariant = Boolean(document.querySelector("#sp-variant"));
    const hasDerived = text.includes("Innen-Ø: 12,3 mm") && text.includes("Führungslänge: 17,4 mm");
    const hasFitPanel = text.includes("Passung prüfen");
    if (!hasVariant || !hasDerived || !hasFitPanel) return null;
    return { path: location.pathname, hasVariant, hasDerived, hasFitPanel };
  })()`, 12000);
  console.log("6f. SPARE-PARTS EDITOR SHELL + DERIVED DIMS + FIT-TEST PANEL:", JSON.stringify(spareEditorLoaded));
  if (!spareEditorLoaded) throw new Error("Spare-Parts-EditorShell wurde nicht korrekt geladen");
  const ownChoices = await waitFor(`(() => {
    const value = (select, text) => [...(document.querySelector(select)?.options ?? [])].find((o) => o.text.includes(text))?.getAttribute("value");
    return value("#sp-src", "Prüfstab") && value('[aria-label="Druckprofil für Passprobe"]', "Prüfdrucker") ? true : null;
  })()`, 8000);
  console.log("6f-2. EIGENER GEGENSTAND UND EIGENES DRUCKPROFIL WÄHLBAR:", Boolean(ownChoices));
  if (!ownChoices) throw new Error("Eigener Gegenstand oder eigenes Druckprofil fehlt im Ersatzteil-Editor");

  // 6g. Vertical Collection Category Tiles (12 Collections) -> Click Tile -> Subcategory Chips + Share Modal!
  await cdp("Page.navigate", { url: `${baseUrl}/collections` }, sessionId);
  const colOverviewCount = await waitFor(`(() => {
    const cards = document.querySelectorAll(".fnx-collection-card");
    const imgs = document.querySelectorAll(".fnx-collection-card img").length;
    return cards.length === 12 && imgs === 12 ? cards.length : null;
  })()`, 8000);
  console.log("6g-1. VERTICAL COLLECTION CATEGORY TILES (12 COLLECTIONS WITH 3D SAMPLE IMAGES):", colOverviewCount);
  if (!colOverviewCount) throw new Error("Vertikale 12 Kollektions-Kacheln fehlen");

  // Click "Beschriftungen & Schilder" -> verify Subcategory Chips incl. "Warnschilder" & filter works!
  await evalJs(`[...document.querySelectorAll(".fnx-collection-card")].find(c => c.innerText.includes("Beschriftungen & Schilder")).click()`);
  const collectionsOk = await waitFor(`(() => {
    const cards = document.querySelectorAll(".fnx-card--interactive").length;
    const subChips = document.querySelectorAll(".fnx-subcat-pill").length;
    const search = document.querySelector('input[type="search"]');
    const t = document.body.innerText;
    const hasAll =
      Boolean(document.querySelector('[title="Zurück zu allen Kollektionen"]')) &&
      t.includes("Warnschilder") &&
      t.includes("Hinweisschilder & Alltag") &&
      t.includes("druckbare 3D-Modelle") &&
      t.includes("Seite 1 von") &&
      t.includes("Für dich") &&
      t.includes("Top") &&
      t.includes("Beliebt") &&
      t.includes("Neuste") &&
      t.includes("Zufällig") &&
      t.includes("Liste");
    return cards >= 24 && subChips >= 8 && Boolean(search) && hasAll ? { cards, subChips } : null;
  })()`, 8000);
  console.log("6g-2. CLICKED COLLECTION MODELS + SUBCATEGORY CHIPS:", JSON.stringify(collectionsOk));
  if (!collectionsOk) throw new Error("Angeklickte Kollektion zeigt < 24 Modelle oder Unterkategorien fehlen");

  // Click "Warnschilder" subcategory pill and confirm filtered results + URL sync!
  await evalJs(`[...document.querySelectorAll(".fnx-subcat-pill")].find(b => b.textContent.includes("Warnschilder")).click()`);
  const dinFiltered = await waitFor(`(() => {
    const urlOk = location.search.includes("subcategory=Warnschilder");
    const firstTitle = document.querySelector(".fnx-tile-title")?.textContent || "";
    return urlOk && firstTitle.startsWith("Warnschild") ? firstTitle : null;
  })()`, 8000);
  console.log("6g-3. SUBCATEGORY FILTER (WARNSCHILDER):", dinFiltered);
  if (!dinFiltered) throw new Error("Unterkategorie-Filter Warnschilder fehlgeschlagen");

  // Click "🔗 Kollektion teilen" and verify Share Modal with live OG preview card + QR SVG!
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Kollektion teilen")).click()`);
  const shareModalOk = await waitFor(`(() => {
    const dlg = document.querySelector(".fnx-share-dialog");
    const qr = document.querySelector(".fnx-share-qr-box img");
    const input = document.querySelector("#fnx-share-url-input");
    return dlg && qr && input && input.value.includes("/collections?") ? { qrSrc: qr.getAttribute("src"), url: input.value } : null;
  })()`, 6000);
  console.log("6g-4. SHARE MODAL + LIVE PREVIEW + QR SVG:", JSON.stringify(shareModalOk));
  if (!shareModalOk) throw new Error("Share-Modal öffnet nicht korrekt");
  await evalJs(`document.querySelector('[aria-label="Teilen-Dialog schließen"]').click()`);

  // 6h. Stamp & Craft Studio (/app/create/stamp-craft -> QualityGateBanner G1/G2/G3/G4)
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/stamp-craft` }, sessionId);
  const craftLoaded = await waitFor(`(() => {
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("Vorlage anpassen"));
    return btns.length >= 11 ? btns.length : null;
  })()`, 10000);
  console.log("6h. STAMP-CRAFT CREATE ROUTE TEMPLATES:", craftLoaded);
  if (!craftLoaded) throw new Error("Stamp-Craft-Vorlagen nicht geladen: " + craftLoaded);
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Vorlage anpassen")).click()`);
  const craftEditorOk = await waitFor(`(() => {
    if (!location.pathname.startsWith("/app/projects/")) return null;
    const t = document.body.innerText;
    return Boolean(document.querySelector("#sc-kind")) && t.includes("Eigenes SVG-Logo") && t.includes("3D-Modell geprüft") && t.includes("in deinem Slicer") ? true : null;
  })()`, 12000);
  if (!craftEditorOk) throw new Error("Stamp-Craft-Editor, SVG-Logo-Upload oder QualityGateBanner fehlt");

  // 6i. Hinge Box Studio (/app/create/hinge-box -> live 3D + G2 gate)
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/hinge-box` }, sessionId);
  const hboxCount = await waitFor(`(() => {
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("Vorlage anpassen"));
    return btns.length >= 7 ? btns.length : null;
  })()`, 10000);
  console.log("6i. HINGE-BOX CREATE ROUTE TEMPLATES:", hboxCount);
  if (!hboxCount) throw new Error("Hinge-Box-Vorlagen nicht geladen");
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Vorlage anpassen")).click()`);
  const hboxEditorOk = await waitFor(`(() => {
    if (!location.pathname.startsWith("/app/projects/")) return null;
    return Boolean(document.querySelector("#hb-shape")) && document.body.innerText.includes("Passt aufs Druckbett") ? true : null;
  })()`, 12000);
  if (!hboxEditorOk) throw new Error("Hinge-Box-Editor nicht korrekt geladen");

  // 6j. Brick Builder Studio (/app/create/brick-builder -> Open Pen Holder Set -> Interactive Grid + Connector-Graph + BOM!)
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/brick-builder` }, sessionId);
  const brickCount = await waitFor(`(() => {
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("Vorlage anpassen"));
    return btns.length >= 5 ? btns.length : null;
  })()`, 10000);
  console.log("6j. BRICK-BUILDER CREATE ROUTE TEMPLATES:", brickCount);
  if (!brickCount) throw new Error("Brick-Builder-Vorlagen nicht geladen");
  // Open Pen Holder Assembly Set specifically
  await evalJs(`(() => {
    const cards = [...document.querySelectorAll(".fnx-card--interactive")];
    const setCard = cards.find(c => c.innerText.includes("Bauset") || c.innerText.includes("Stiftehalter"));
    const btn = (setCard || cards[0]).querySelector("button");
    btn.click();
  })()`);
  const brickEditorOk = await waitFor(`(() => {
    if (!location.pathname.startsWith("/app/projects/")) return null;
    const t = document.body.innerText;
    const hasGrid = Boolean(document.querySelector('[role="grid"]'));
    const hasBom = t.includes("Stückliste (");
    const hasGraph = t.includes("Verbunden:") && t.includes("Kollisionen: 0");
    return hasGrid && hasBom && hasGraph ? { hasGrid, hasBom, hasGraph } : null;
  })()`, 12000);
  console.log("6k. BRICK BUILDER INTERACTIVE GRID + CONNECTOR GRAPH + BOM:", JSON.stringify(brickEditorOk));
  if (!brickEditorOk) throw new Error("Klemmbaustein-Builder Grid/Connector-Graph/BOM fehlt");

  // 6l. Studio EditorShell + Brick Builder on Smartphone (390px) & Tablet Landscape (1024px)
  for (const bp of [
    { name: "studio-phone-390", width: 390, height: 844, mobile: true },
    { name: "studio-tablet-1024", width: 1024, height: 768, mobile: false },
  ]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: bp.width, height: bp.height, deviceScaleFactor: 1, mobile: bp.mobile }, sessionId);
    await new Promise((r) => setTimeout(r, 120));
    const st = await evalJs(`(() => {
      const vp = document.querySelector(".fnx-viewport-wrap");
      const grid = document.querySelector('[role="grid"]');
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        vpWidth: vp ? Math.round(vp.getBoundingClientRect().width) : 0,
        gridRight: grid ? Math.round(grid.getBoundingClientRect().right) : 0,
        innerW: window.innerWidth,
      };
    })()`);
    if (st.overflow || st.vpWidth < 280 || st.gridRight > st.innerW + 2) {
      throw new Error(`Studio Mobile/Tablet Check fehlgeschlagen bei ${bp.name}: ${JSON.stringify(st)}`);
    }
    console.log(`6l. STUDIO RESPONSIVE (${bp.name}):`, JSON.stringify(st));
  }
  await checkFooterBelowEditor("Projekt");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

  // 6m. 3D Gadgets, DIN Signs & Organizer Create Routes
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/gadgets-3d` }, sessionId);
  const g3dCards = await waitFor(`(() => {
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("Vorlage anpassen"));
    return btns.length >= 55 ? btns.length : null;
  })()`, 10000);
  console.log("6m. GADGETS-3D CREATE ROUTE TEMPLATES:", g3dCards);
  if (!g3dCards) throw new Error("Gadgets-3D Create Route Vorlagen fehlen");

  await cdp("Page.navigate", { url: `${baseUrl}/app/create/din-signs` }, sessionId);
  const dinCards = await waitFor(`(() => {
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("Vorlage anpassen"));
    return btns.length >= 17 ? btns.length : null;
  })()`, 10000);
  console.log("6m-2. DIN-SIGNS CREATE ROUTE TEMPLATES:", dinCards);
  if (!dinCards) throw new Error("DIN-Signs Create Route Vorlagen fehlen");
  await evalJs(`(() => {
    const cards = [...document.querySelectorAll(".fnx-tile")];
    const wifiCard = cards.find(c => c.innerText.includes("3D-QR-Code"));
    (wifiCard || cards[0]).querySelector("button").click();
  })()`);
  const dinWifiStudio = await waitFor(`(() => {
    if (!location.pathname.startsWith("/app/projects/")) return null;
    const t = document.body.innerText;
    const hasQrPass = t.includes("QR-Code geprüft: lesbar");
    const hasCsv = t.includes("aus einer Tabelle");
    return hasQrPass && hasCsv ? { hasQrPass, hasCsv } : null;
  })()`, 12000);
  console.log("6m-2b. DIN WIFI-QR STUDIO + DIGITAL READBACK + CSV BATCH:", JSON.stringify(dinWifiStudio));
  if (!dinWifiStudio) throw new Error("DIN WiFi-QR Studio oder CSV-Batch fehlt");

  // Spielobjekt-Editor: eine Form einfügen muss ein neues, druckbares Modell ergeben
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/games` }, sessionId);
  const gameStarts = await waitFor(`(() => {
    const n = [...document.querySelectorAll("button")].filter(b => /Loslegen|Vorlage anpassen/.test(b.textContent)).length;
    return n >= 23 ? n : null;
  })()`, 10000);
  if (!gameStarts) throw new Error("Vorlagen für Spiele & Figuren fehlen");
  await evalJs(`[...document.querySelectorAll("h3")].find(h => h.textContent === "Eigene Figur zeichnen").parentElement.querySelector("button").click()`);
  const drawingOk = await waitFor(`location.pathname.startsWith("/app/projects/") && !!document.querySelector(".fnx-design-open")`, 12000);
  if (!drawingOk) throw new Error("Zeichnung für eigene Figuren fehlt");
  await evalJs(`document.querySelector(".fnx-design-open").click()`);
  const layerCount = `document.querySelectorAll(".fnx-design-list button").length`;
  const areasBefore = await waitFor(layerCount, 5000);
  if (!areasBefore) throw new Error("Zeichenfenster öffnet nicht");
  await evalJs(`document.querySelector(".fnx-design-shape").click()`);
  const areasAfter = await waitFor(`${layerCount} > ${areasBefore} && ${layerCount}`, 5000);
  if (!areasAfter) throw new Error("Form einfügen ändert die Zeichnung nicht");
  await evalJs(`document.querySelector('.fnx-design [aria-label="Rückgängig"]').click()`);
  if (!(await waitFor(`${layerCount} === ${areasBefore}`, 5000))) throw new Error("Rückgängig nimmt die Form nicht zurück");

  // Auswahl bleibt nach dem Umordnen, Strg+Z während des Ziehens ändert nichts, und der letzte Text geht bei „Fertig“ nicht verloren
  const layerLabels = `[...document.querySelectorAll(".fnx-design-list button span")].map(s => s.textContent).join("|")`;
  const selectedLabel = `document.querySelector('.fnx-design-list button[aria-pressed="true"] span')?.textContent ?? ""`;
  await evalJs(`[...document.querySelectorAll(".fnx-design-insert button")].find(b => b.textContent === "Text einfügen").click()`);
  if (!(await waitFor(`(${selectedLabel}) === "„Text“"`, 8000))) throw new Error("Text einfügen wählt den Text nicht aus");
  await evalJs(`[...document.querySelectorAll(".fnx-design-edit button")].find(b => b.textContent === "Ganz nach hinten").click()`);
  if (!(await waitFor(`(${selectedLabel}) === "„Text“" && (${layerLabels}).endsWith("„Text“")`, 4000))) throw new Error("Auswahl geht beim Umordnen verloren");
  const grab = await evalJs(`(() => {
    const r = document.querySelector(".fnx-design svg[aria-label='Zeichenfläche']").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  const mouse = (type: string, x: number, y: number) => cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, sessionId);
  const framePath = `document.querySelector(".fnx-design-numbers input")?.value`;
  const xBefore = await evalJs(framePath);
  await mouse("mousePressed", grab.x, grab.y);
  await mouse("mouseMoved", grab.x - 40, grab.y);
  await mouse("mouseMoved", grab.x - 60, grab.y);
  await evalJs(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }))`);
  await mouse("mouseReleased", grab.x - 60, grab.y);
  if (!(await waitFor(`(${layerLabels}).includes("„Text“") && ${framePath} !== ${JSON.stringify(xBefore)}`, 4000))) throw new Error("Ziehen mit Strg+Z dazwischen verändert die Zeichnung falsch");
  await evalJs(`(() => {
    const field = document.querySelector("#de-text");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "Ende");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await evalJs(`document.querySelector(".fnx-design-done").click()`);
  if (!(await waitFor(`!document.querySelector(".fnx-design")`, 4000))) throw new Error("Zeichenfenster schließt nicht");
  await new Promise((r) => setTimeout(r, 1500));
  await evalJs(`document.querySelector(".fnx-design-open").click()`);
  if (!(await waitFor(`(${layerLabels}).includes("„Ende“")`, 5000))) throw new Error("Der zuletzt getippte Text fehlt nach „Fertig“");
  await evalJs(`document.querySelector(".fnx-design-done").click()`);
  console.log("6m-2b. SPIELOBJEKT-EDITOR:", gameStarts, "Vorlagen, Flächen", areasBefore, "→", areasAfter);

  // 6m-2c. Key tags: start from the empty tag, add a shape, the model grows by one colour
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/keychains` }, sessionId);
  const tagStarts = await waitFor(`(() => {
    const starts = [...document.querySelectorAll("button")].filter((b) => /Loslegen|Vorlage anpassen/.test(b.textContent));
    return starts.length >= 7 ? starts.length : null;
  })()`, 10000);
  if (!tagStarts) throw new Error("Anhänger-Vorlagen fehlen");
  await evalJs(`[...document.querySelectorAll("button")].filter((b) => b.textContent.includes("Loslegen"))[1].click()`);
  if (!(await waitFor(`Boolean(document.querySelector("#tag-width") && document.querySelector(".fnx-design-open"))`, 12000))) throw new Error("Anhänger-Editor fehlt");
  await evalJs(`document.querySelector(".fnx-design-open").click()`);
  if (!(await waitFor(`Boolean(document.querySelector(".fnx-design-shape"))`, 5000))) throw new Error("Gestaltungsfenster für Anhänger fehlt");
  await evalJs(`document.querySelector('.fnx-design-shape[aria-label="Kreis"]').click()`);
  if (!(await waitFor(`(${layerLabels}).includes("Kreis")`, 4000))) throw new Error("Form auf dem Anhänger fehlt");
  await evalJs(`document.querySelector(".fnx-design-done").click()`);
  if (!(await waitFor(`/2 Körper/.test(document.body.innerText)`, 10000))) throw new Error("Anhänger wird nach dem Gestalten nicht neu berechnet");
  const choose = (id: string, value: string) => evalJs(`(() => {
    const el = document.getElementById(${JSON.stringify(id)});
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await choose("tag-rear", "press");
  if (!(await waitFor(`Boolean(document.getElementById("tag-rear-part") && document.getElementById("tag-rear-play"))`, 5000))) throw new Error("Aufnahme auf der Rückseite fehlt");
  const gaugeLinks = await evalJs(`[...document.querySelectorAll('a[href^="/collections/anhaenger-steckpassprobe-"]')].map((a) => a.getAttribute("href")).join(" ")`);
  if (gaugeLinks !== "/collections/anhaenger-steckpassprobe-leiste /collections/anhaenger-steckpassprobe-stecker" || !(await evalJs(`document.body.innerText.includes("-0,3 / -0,2 / -0,1 / 0 / +0,1 mm Spiel")`))) throw new Error("Hinweis auf die Steckpassprobe fehlt: " + gaugeLinks);
  await choose("tag-rear-part", "hanger");
  if (!(await waitFor(`/3 Körper/.test(document.body.innerText)`, 10000))) throw new Error("Teil für die Rückseite fehlt im Modell");
  await choose("tag-rear", "none");
  const sizeOf = `(document.body.innerText.match(/[\\d.,]+ × [\\d.,]+ × [\\d.,]+ mm/) || [""])[0]`;
  const sizeBefore = await evalJs(sizeOf);
  await choose("tag-mount", "ring");
  if (!(await waitFor(`Boolean(document.getElementById("tag-mount-place")) && ${sizeOf} !== ${JSON.stringify(sizeBefore)}`, 10000))) throw new Error("Außenöse fehlt am Modell");
  await evalJs(`[...document.querySelectorAll("summary")].find((s) => s.textContent.startsWith("Einzelne Kanten")).click()`);
  await evalJs(`[...document.querySelectorAll("button")].find((b) => b.textContent === "Außenrand").click()`);
  if (!(await waitFor(`Boolean(document.getElementById("tag-edge-kind"))`, 4000))) throw new Error("Kantenauswahl fehlt");
  await choose("tag-edge-kind", "round");
  if (!(await waitFor(`Boolean(document.getElementById("tag-edge-size")) && document.querySelectorAll('.fnx-tag-edges g[data-treated="true"]').length > 0`, 5000))) throw new Error("Radius wird nicht übernommen");
  await evalJs(`document.querySelector(".fnx-design-open").click()`);
  if (!(await waitFor(`Boolean(document.querySelector(".fnx-design-shape"))`, 5000))) throw new Error("Gestaltungsfenster öffnet nicht erneut");
  const symbolField = await evalJs(`(() => {
    const el = document.querySelector('.fnx-design input[type="search"]');
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "schildkröte");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  if (!symbolField || !(await waitFor(`[...document.querySelectorAll(".fnx-design-shape")].some((b) => /Schildkröte/.test(b.getAttribute("aria-label")))`, 6000))) throw new Error("Symbolsuche findet die Schildkröte nicht");
  await evalJs(`[...document.querySelectorAll(".fnx-design-shape")].find((b) => /Schildkröte/.test(b.getAttribute("aria-label"))).click()`);
  if (!(await waitFor(`(${layerLabels}).includes("Schildkröte")`, 4000))) throw new Error("Symbol fehlt auf dem Anhänger");
  await evalJs(`document.querySelector(".fnx-design-done").click()`);
  // A name along its letters: the pocket needs a full back, taking it off brings back letters and eye
  await cdp("Page.navigate", { url: `${baseUrl}/app/create/keychains` }, sessionId);
  if (!(await waitFor(`[...document.querySelectorAll("button")].some((b) => b.textContent.includes("Loslegen"))`, 10000))) throw new Error("Anhänger-Vorlagen fehlen beim zweiten Aufruf");
  await evalJs(`[...document.querySelectorAll("button")].filter((b) => b.textContent.includes("Loslegen"))[0].click()`);
  if (!(await waitFor(`Boolean(document.getElementById("tag-word") && document.getElementById("tag-mount"))`, 12000))) throw new Error("Schriftzug-Editor fehlt");
  const wordShape = `[document.getElementById("tag-base").value, document.getElementById("tag-eye").value].join()`;
  const shapeBefore = await evalJs(wordShape);
  await choose("tag-mount", "magnet8");
  if (!(await waitFor(`${wordShape} === "capsule,none"`, 4000))) throw new Error("Magnettasche ändert Grundform und Öse nicht");
  await choose("tag-mount", "none");
  if (!(await waitFor(`${wordShape} === ${JSON.stringify(shapeBefore)}`, 4000))) throw new Error("Grundform und Öse kommen nicht zurück");
  await choose("tag-mount", "magnet8");
  await waitFor(`${wordShape} === "capsule,none"`, 4000);
  await choose("tag-base", "plate");
  await choose("tag-mount", "none");
  if (!(await waitFor(`${wordShape} === ${JSON.stringify(`plate,${String(shapeBefore).split(",")[1]}`)}`, 4000))) throw new Error("Selbst gewählte Grundform geht beim Abwählen verloren");
  console.log("6m-2c. ANHÄNGER-EDITOR:", tagStarts, "Vorlagen, Form, Rückseite mit Teil, Außenöse, Radius und Symbol eingefügt");

  // 6m-2d. Paracord workshop: the tag hands over its eye, lesson, practice board and free workbench answer
  const cordLink = await waitFor(`document.querySelector('a[href^="/paracord?"]')?.getAttribute("href")`, 5000);
  if (!cordLink) throw new Error("Link zur Paracord-Werkstatt fehlt im Anhänger-Editor");
  if (!(await evalJs(`[...document.querySelectorAll(".fnx-nav-link")].some((a) => a.textContent.trim() === "Paracord-Werkstatt")`))) throw new Error("Paracord-Werkstatt fehlt in der Mitglieder-Navigation");
  await cdp("Page.navigate", { url: `${baseUrl}${cordLink}` }, sessionId);
  const cordPage = await waitFor(`(() => {
    const t = document.body.innerText;
    return document.querySelector("h1")?.textContent === "Paracord-Werkstatt" && document.querySelectorAll(".fnx-cord-pattern").length === 13 &&
      t.includes("Öse aus dem Schlüsselanhänger") && /Vorbereitung · \\d+ Schritte/.test(t) ? document.title : null;
  })()`, 12000);
  if (!cordPage) {
    const seen = await evalJs(`JSON.stringify({ path: location.pathname + location.search, h1: document.querySelector("h1")?.textContent, patterns: document.querySelectorAll(".fnx-cord-pattern").length, text: document.body.innerText.slice(0, 600) })`);
    throw new Error("Paracord-Werkstatt lädt nicht mit Öse und 13 Techniken: " + seen + " " + JSON.stringify(exceptions.slice(-3)));
  }
  await evalJs(`[...document.querySelectorAll(".fnx-cord-controls button")].find((b) => b.textContent === "Weiter").click()`);
  if (!(await waitFor(`/Schritt 1 von \\d+/.test(document.body.innerText)`, 4000))) throw new Error("Anleitung geht nicht weiter");
  await evalJs(`[...document.querySelectorAll(".fnx-cord-mode button")].find((b) => b.textContent === "Übungsbrett").click()`);
  await evalJs(`[...document.querySelectorAll(".fnx-cord-pattern")].find((b) => b.textContent.startsWith("Dreier-Zopf")).click()`);
  if (!(await waitFor(`Boolean(document.querySelector('[data-move="cross-left"]'))`, 4000))) throw new Error("Übungsbrett zeigt keine Züge");
  await evalJs(`document.querySelector('[data-move="cross-left"]').click()`);
  if (!(await waitFor(`document.body.innerText.includes("1 Kreuzung")`, 4000))) throw new Error("Übungsbrett nimmt keinen Zug an");
  await evalJs(`[...document.querySelectorAll(".fnx-cord-mode button")].find((b) => b.textContent === "Freies Flechten").click()`);
  if (!(await waitFor(`document.querySelectorAll(".fnx-cord-grip").length === 4 && document.body.innerText.includes("Ein Schnurende greifen")`, 5000))) throw new Error("Freie Werkbank zeigt keine Griffe");
  await evalJs(`document.querySelector(".fnx-cord-grip").click()`);
  await evalJs(`document.querySelectorAll(".fnx-cord-grip")[1].click()`);
  if (!(await waitFor(`Boolean(document.querySelector("[data-bench-apply]"))`, 4000))) throw new Error("Freie Werkbank schlägt keinen Zug vor");
  await evalJs(`document.querySelector("[data-bench-apply]").click()`);
  if (!(await waitFor(`document.querySelectorAll(".fnx-cord-timeline button").length === 2`, 4000))) throw new Error("Flechtverlauf übernimmt den Zug nicht");
  const cordWebgl = await evalJs(`!document.querySelector(".fnx-cord-stage").classList.contains("is-plan-only")`);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
  await new Promise((r) => setTimeout(r, 400));
  const cordOverflow = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
  const smallTargets = await evalJs(`[...document.querySelectorAll(".fnx-cord-page button, .fnx-cord-page input[type=color]")]
    .filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent || b.getAttribute("aria-label"))`);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
  if (cordOverflow > 1) throw new Error("Paracord-Werkstatt läuft bei 390 px seitlich über: " + cordOverflow + " px");
  if (smallTargets.length) throw new Error("Paracord-Werkstatt hat bei 390 px zu kleine Schaltflächen: " + JSON.stringify(smallTargets));
  console.log("6m-2d. PARACORD-WERKSTATT:", JSON.stringify({ title: cordPage, webgl: cordWebgl }), "Öse übernommen, Anleitung, Übungsbrett, freie Werkbank, 390 px ohne Überlauf");

  // 6m-2e. Schrank Forge: plan with 8 modules, drag and keys, undo, checks with partial package, floor liner, broken file, 390 px
  if (!(await evalJs(`[...document.querySelectorAll(".fnx-nav-link")].some((a) => a.textContent.trim() === "Schrank Forge")`))) throw new Error("Schrank Forge fehlt in der Mitglieder-Navigation");
  await evalJs(`localStorage.removeItem("fnx-draft:guest:schrank")`);
  await cdp("Page.navigate", { url: `${baseUrl}/schrank` }, sessionId);
  const cabPage = await waitFor(`document.querySelector("h1")?.textContent === "Schrank Forge" && document.querySelectorAll("[data-part]").length === 8 && document.body.innerText.includes("456 × 356 mm") ? document.title : null`, 12000);
  if (!cabPage) {
    const seen = await evalJs(`JSON.stringify({ path: location.pathname, h1: document.querySelector("h1")?.textContent, parts: document.querySelectorAll("[data-part]").length, text: document.body.innerText.slice(0, 500) })`);
    throw new Error("Schrank Forge lädt nicht mit 8 Modulen: " + seen + " " + JSON.stringify(exceptions.slice(-3)));
  }
  if (!(await evalJs(`document.body.innerText.includes("Bereit") && document.querySelectorAll(".fnx-cab-modules button[data-module]").length === 10`))) throw new Error("Schrank Forge: Bibliothek oder Druckprüfung fehlt");
  const cabPos = (id: number) => evalJs(`document.querySelector('[data-part="${id}"]')?.getAttribute("transform")`);
  // Keyboard: arrow moves by the grid
  await evalJs(`document.querySelector('[data-part="3"]').focus()`);
  await evalJs(`document.querySelector('[data-part="3"]').dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }))`);
  if ((await cabPos(3)) !== "translate(330 30)") throw new Error("Schrank Forge: Pfeiltaste verschiebt nicht im Raster: " + (await cabPos(3)));
  // Drag with the mouse (pointer events, as with touch)
  const cabMouse = (type: string, x: number, y: number) => cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, sessionId);
  const cabGrab = await evalJs(`(() => { const r = document.querySelector('[data-part="5"] rect').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, scale: r.width / 160 }; })()`);
  await cabMouse("mousePressed", cabGrab.x, cabGrab.y);
  await cabMouse("mouseMoved", cabGrab.x + 5 * cabGrab.scale, cabGrab.y);
  await cabMouse("mouseMoved", cabGrab.x + 10 * cabGrab.scale, cabGrab.y - 10 * cabGrab.scale);
  await cabMouse("mouseReleased", cabGrab.x + 10 * cabGrab.scale, cabGrab.y - 10 * cabGrab.scale);
  if (!(await waitFor(`document.querySelector('[data-part="5"]').getAttribute("transform") === "translate(130 150)"`, 3000))) throw new Error("Schrank Forge: Ziehen setzt das Modul nicht im Raster ab: " + (await cabPos(5)));
  await evalJs(`[...document.querySelectorAll(".fnx-cab-toolbar button")].find((b) => b.textContent.includes("Rückgängig")).click()`);
  if (!(await waitFor(`document.querySelector('[data-part="5"]').getAttribute("transform") === "translate(120 160)"`, 3000))) throw new Error("Schrank Forge: Rückgängig holt die Lage nicht zurück");
  await evalJs(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "y", ctrlKey: true, bubbles: true, cancelable: true }))`);
  if (!(await waitFor(`document.querySelector('[data-part="5"]').getAttribute("transform") === "translate(130 150)"`, 3000))) throw new Error("Schrank Forge: Strg+Y wiederholt nicht");
  // Too wide: two modules overlap, the print dialog names them, a partial package needs a tick
  await evalJs(`document.querySelector('[data-part-row="1"]').click()`);
  await evalJs(`(() => {
    const field = document.querySelector("#fnx-cab-w");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "171");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  if (!(await waitFor(`document.querySelector('[data-part="1"]').classList.contains("is-bad") && document.body.innerText.includes("Überlappt Vorrat")`, 3000))) throw new Error("Schrank Forge meldet die Überlappung nicht");
  await evalJs(`document.querySelector('[data-action="print"]').click()`);
  if (!(await waitFor(`document.body.innerText.includes("2 von 8 Modulen fehlen im Export.") && document.querySelector('[data-action="package"]')?.disabled === true`, 4000))) throw new Error("Druckdialog nennt fehlende Module nicht oder exportiert ohne Bestätigung");
  await evalJs(`document.querySelector("[data-partial]").click()`);
  if (!(await waitFor(`document.querySelector('[data-action="package"]')?.disabled === false && document.querySelector('[data-action="package"]').textContent.includes("Teilpaket")`, 3000))) throw new Error("Teilpaket lässt sich nach Bestätigung nicht exportieren");
  await evalJs(`document.querySelector('[data-action="package"]').click()`);
  if (!(await waitFor(`/Teilpaket\\.zip heruntergeladen/.test(document.querySelector(".fnx-cab-print")?.innerText ?? "")`, 15000))) throw new Error("Teilpaket kommt nicht vom Server: " + (await evalJs(`document.querySelector(".fnx-cab-print")?.innerText.slice(-300)`)));
  await evalJs(`[...document.querySelectorAll(".fnx-cab-warn button")].find((b) => b.textContent.includes("Kleinteile · 1 bearbeiten")).click()`);
  if (!(await waitFor(`!document.querySelector(".fnx-cab-print") && document.activeElement?.getAttribute("data-part") === "1"`, 3000))) throw new Error("„bearbeiten“ führt nicht zum Modul");
  // Lay the floor: a liner over the whole interior
  await evalJs(`[...document.querySelectorAll(".fnx-cab-toolbar button")].find((b) => b.textContent === "Schrankmaße").click()`);
  await waitFor(`Boolean(document.querySelector('[data-action="line-room"]'))`, 3000);
  await evalJs(`document.querySelector('[data-action="line-room"]').click()`);
  if (!(await waitFor(`document.querySelectorAll("[data-part]").length === 9 && document.body.innerText.includes("Boden ausgelegt")`, 3000))) throw new Error("Boden auslegen legt keine Bodenmatte");
  // A broken file leaves the plan as it is
  await evalJs(`(() => {
    const input = document.querySelector("[data-cabinet-file]");
    const dt = new DataTransfer();
    dt.items.add(new File(['{"schema":1,"__proto__":{"x":1},"name":"Kaputt"}'], "kaputt.schrank.json", { type: "application/json" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  if (!(await waitFor(`document.body.innerText.includes("Der bisherige Plan bleibt unverändert") && document.querySelectorAll("[data-part]").length === 9`, 3000))) throw new Error("Kaputte Schrankdatei verändert den Plan");
  // Too many triangles: eleven holders with 96 hollows each; the sentence names the limit, the plan stays
  if (!(await evalJs(`/\\d+ % der Dreiecksgrenze/.test(document.body.innerText)`))) throw new Error("Schrank Forge zeigt den Anteil an der Dreiecksgrenze nicht");
  await evalJs(`(() => {
    const items = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, type: "bottles", name: "Rundhalter", w: 240, d: 240, h: 80, x: (i % 4) * 245, y: Math.floor(i / 4) * 245, cols: 12, rows: 8, hole: 15 }));
    const plan = { schema: 1, name: "Zu fein", room: { w: 1000, d: 1000, h: 200 }, printer: "generic-256", items };
    const input = document.querySelector("[data-cabinet-file]");
    const dt = new DataTransfer();
    dt.items.add(new File([JSON.stringify(plan)], "zu-fein.schrank.json", { type: "application/json" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  if (!(await waitFor(`document.body.innerText.includes("153.252 Dreiecke, für 3D-Montage und Druckpaket sind höchstens 150.000 erlaubt") && document.body.innerText.includes("Der bisherige Plan bleibt unverändert") && document.querySelectorAll("[data-part]").length === 9`, 3000))) throw new Error("Plan über der Dreiecksgrenze wird nicht mit Satz abgelehnt oder verändert den Plan: " + (await evalJs(`document.querySelector(".fnx-cab-message.is-error")?.innerText`)));
  // 3D assembly where WebGL exists; without it the 2D plan and export stay
  const cabWebgl = await evalJs(`!document.querySelector('.fnx-cab-stage [role="tab"]:nth-child(2)').disabled`);
  if (cabWebgl) {
    await evalJs(`document.querySelector('.fnx-cab-stage [role="tab"]:nth-child(2)').click()`);
    if (!(await waitFor(`Boolean(document.querySelector(".fnx-cab-3d canvas")) && /Körper/.test(document.querySelector(".fnx-cab-3d").innerText)`, 15000))) throw new Error("3D-Montage erscheint nicht: " + (await evalJs(`document.querySelector(".fnx-cab-3d")?.innerText`)));
    await evalJs(`document.querySelector('[data-part-row="2"] + .fnx-cab-isolate').click()`);
    if (!(await waitFor(`/Isoliert: Vorrat/.test(document.querySelector(".fnx-cab-3d").innerText) || document.querySelector(".fnx-cab-3d canvas")?.getAttribute("aria-label")?.includes("Isoliert: Vorrat")`, 5000))) throw new Error("Isolation in der 3D-Montage greift nicht");
    await evalJs(`[...document.querySelectorAll(".fnx-cab-stage [role=tab]")][0].click()`);
  }
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
  await new Promise((r) => setTimeout(r, 400));
  const cabOverflow = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
  const cabSmall = await evalJs(`[...document.querySelectorAll(".fnx-cab-page button, .fnx-cab-page input:not([type=radio]):not([type=checkbox]), .fnx-cab-page select")]
    .filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent || b.getAttribute("aria-label") || b.id)`);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
  if (cabOverflow > 1) throw new Error("Schrank Forge läuft bei 390 px seitlich über: " + cabOverflow + " px");
  if (cabSmall.length) throw new Error("Schrank Forge hat bei 390 px zu kleine Bedienelemente: " + JSON.stringify(cabSmall));
  console.log("6m-2e. SCHRANK FORGE:", JSON.stringify({ title: cabPage, webgl: cabWebgl }), "8 Module, Pfeiltaste, Ziehen, Rückgängig/Wiederholen, Überlappung → Teilpaket nach Bestätigung, Boden ausgelegt, kaputte Datei abgelehnt, Plan über der Dreiecksgrenze abgelehnt, 390 px ohne Überlauf");

  // 6m-2f. Without WebGL both workshops keep their plan view, and the cabinet its export, without errors
  const { identifier: noWebgl } = await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/i.test(String(type)) ? null : get.call(this, type, ...rest); }; })()`,
  }, sessionId);
  const errorsBefore = exceptions.length + consoleErrors.length;
  try {
    await evalJs(`localStorage.removeItem("fnx-draft:guest:schrank")`);
    await cdp("Page.navigate", { url: `${baseUrl}/schrank` }, sessionId);
    const cabFlat = await waitFor(`document.querySelectorAll("[data-part]").length === 8 && document.body.innerText.includes("WebGL fehlt") &&
      document.querySelector('.fnx-cab-stage [role="tab"]:nth-child(2)')?.disabled`, 12000);
    if (!cabFlat) throw new Error("Schrank Forge ohne WebGL: Plan oder Hinweis fehlen, oder 3D ist wählbar: " + (await evalJs(`document.querySelector(".fnx-cab-stage")?.innerText.slice(0, 300)`)));
    await evalJs(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Druck vorbereiten").click()`);
    if (!(await waitFor(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Druckpaket · ZIP" && !b.disabled)`, 5000))) throw new Error("Schrank Forge ohne WebGL: Druckpaket nicht verfügbar");
    await cdp("Page.navigate", { url: `${baseUrl}/paracord` }, sessionId);
    const cordFlat = await waitFor(`document.querySelector(".fnx-cord-stage.is-plan-only") && document.querySelectorAll(".fnx-cord-pattern").length === 13 &&
      [...document.querySelectorAll(".fnx-hud-btn")].filter((b) => b.textContent === "3D")[0]?.disabled`, 12000);
    if (!cordFlat) throw new Error("Paracord-Werkstatt ohne WebGL: Plan-Ansicht fehlt oder 3D ist wählbar");
  } finally {
    await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: noWebgl }, sessionId);
  }
  if (exceptions.length + consoleErrors.length > errorsBefore) throw new Error("Ohne WebGL entstehen Fehler: " + JSON.stringify({ exceptions: exceptions.slice(-3), consoleErrors: consoleErrors.slice(-3) }));
  console.log("6m-2f. OHNE WEBGL:", "Schrank Forge mit Plan, Hinweis und Druckpaket, Paracord-Werkstatt in der Planansicht, keine Fehler");

  await cdp("Page.navigate", { url: `${baseUrl}/app/create/organizer` }, sessionId);
  const orgCards = await waitFor(`(() => {
    const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("Vorlage anpassen"));
    return btns.length >= 14 ? btns.length : null;
  })()`, 10000);
  console.log("6m-3. ORGANIZER (GRIDFINITY/SKADIS/KABEL) CREATE ROUTE TEMPLATES:", orgCards);
  if (!orgCards) throw new Error("Organizer Create Route Vorlagen fehlen");
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent.includes("Vorlage anpassen")).click()`);
  const orgCsvOk = await waitFor(`(() => {
    if (!location.pathname.startsWith("/app/projects/")) return null;
    const t = document.body.innerText;
    return t.includes("aus einer Tabelle") && t.includes("Kabel-Markierer") ? true : null;
  })()`, 12000);
  console.log("6m-3b. ORGANIZER STUDIO CSV BATCH PANEL:", Boolean(orgCsvOk));
  if (!orgCsvOk) throw new Error("Organizer Studio CSV-Serienpanel fehlt");

  // 6n. Community Hub (/app/community -> Für dich / Gefolgt / Top / Druck-Galerie / Empfehlungen / Kollektionen / Gespeichert)
  await cdp("Page.navigate", { url: `${baseUrl}/app/community` }, sessionId);
  const commOk = await waitFor(`(() => {
    const t = document.body.innerText;
    return t.includes("Für dich") && t.includes("Gefolgt") && t.includes("Druck-Galerie") && t.includes("Empfehlungen") && t.includes("Kollektionen") && t.includes("Gespeichert") ? true : null;
  })()`, 10000);
  console.log("6n. COMMUNITY HUB (FÜR DICH / GEFOLGT / TOP / DRUCK-GALERIE / EMPFEHLUNGEN / KOLLEKTIONEN / GESPEICHERT):", Boolean(commOk));
  if (!commOk) throw new Error("Community-Hub Tabs fehlen");

  // Logout asks because of the unsaved drafts from above, then deletes them, but none of another member (F18)
  const drafts = () => evalJs(`Object.keys(localStorage).filter(k => k.startsWith("fnx-draft:"))`) as Promise<string[]>;
  await evalJs(`localStorage.setItem("fnx-draft:e2e:test", "secret-draft")`);
  const draftsBefore = await drafts();
  const accountMenu = {
    corner: await evalJs(`(() => {
      const box = document.querySelector("[data-account-trigger]").getBoundingClientRect();
      return box.top < 60 && document.documentElement.clientWidth - box.right < 40;
    })()`),
    opened: await evalJs(`document.querySelector("[data-account-trigger]").click()`).then(() => waitFor(`document.querySelector("#fnx-account-menu") ? true : null`, 4000)),
    closed: await evalJs(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`).then(() => waitFor(`document.querySelector("#fnx-account-menu") ? null : true`, 4000)),
    focusBack: await evalJs(`document.activeElement === document.querySelector("[data-account-trigger]")`),
  };
  console.log("7. ACCOUNT MENU IN THE TOP RIGHT CORNER:", JSON.stringify(accountMenu));
  if (!Object.values(accountMenu).every((ok) => ok === true)) throw new Error("Kontomenü oben rechts fehlt oder schließt nicht mit Escape");
  await evalJs(`document.querySelector("[data-account-trigger]").click()`);
  await waitFor(`document.querySelector("#fnx-account-menu") ? true : null`, 4000);
  await evalJs(`[...document.querySelectorAll("#fnx-account-menu button")].find(b => b.textContent.includes("Abmelden")).click()`);
  const logoutAsked = await waitFor(`document.querySelector("#fnx-logout-title") ? true : null`, 4000);
  if (draftsBefore.length < 2 || !logoutAsked) throw new Error("Abmelden fragt trotz ungespeicherter Entwürfe nicht nach");
  await evalJs(`[...document.querySelectorAll("button")].find(b => b.textContent === "Verwerfen und abmelden").click()`);
  const loggedOut = await waitFor(`location.pathname === "/" ? true : null`);
  const draftsAfter = await drafts();
  console.log("7. F18 LOCAL DRAFTS AFTER LOGOUT:", JSON.stringify({ before: draftsBefore.length, after: draftsAfter }));
  if (!loggedOut || draftsAfter.join() !== "fnx-draft:e2e:test") throw new Error("Abmelden löscht nicht genau die eigenen Entwürfe");

  // 8. A visitor saves a template: after signing in it becomes a project by itself
  await cdp("Page.navigate", { url: `${baseUrl}/collections/referenz-pruefkoerper-50x26` }, sessionId);
  await waitFor(`[...document.querySelectorAll("button")].some((b) => b.textContent.includes("Als Projekt speichern"))`, 8000);
  await clickText("Als Projekt speichern");
  await waitFor(`Boolean(document.querySelector("#auth-name"))`);
  await clickText("Anmelden", "main button");
  await signIn();
  if (!(await waitFor(`location.pathname.startsWith("/app/projects/")`, 12000))) throw new Error("Vorlage wird nach der Anmeldung nicht als Projekt gespeichert: " + (await evalJs(`location.href`)));

  // 8b. A member's draft survives a click that is faster than the answer about the account
  await evalJs(`(async () => {
    const c = (await (await fetch("/api/v1/public/collections/referenz-pruefkoerper-50x26/customizer")).json()).customizer;
    localStorage.setItem("fnx-draft:guest:referenz-pruefkoerper-50x26", JSON.stringify({ moduleId: c.moduleId, moduleVersion: c.moduleVersion, parameters: { ...c.parameters, lengthMm: 77 }, savedAt: Date.now() }));
  })()`);
  const { identifier: slowAuth } = await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => { const get = window.fetch; window.fetch = async (url, ...rest) => { if (String(url).includes("/auth/me")) await new Promise((r) => setTimeout(r, 2500)); return get(url, ...rest); }; })()`,
  }, sessionId);
  await cdp("Page.navigate", { url: `${baseUrl}/collections/referenz-pruefkoerper-50x26` }, sessionId);
  await waitFor(`[...document.querySelectorAll("button")].some((b) => b.textContent.includes("Von allen Seiten ansehen"))`, 8000);
  await clickText("Von allen Seiten ansehen");
  const keptDraft = await waitFor(`document.querySelector("#g-len")?.value === "77" && !document.querySelector("#g-len").matches(":disabled")`, 12000);
  await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: slowAuth }, sessionId);
  if (!keptDraft) throw new Error("Entwurf geht verloren, wenn die Antwort zum Konto spät kommt: " + (await evalJs(`document.querySelector("#g-len")?.value`)));

  // 8b-1. Members on small screens: the 3D viewport sits above the parameters and its controls never cover the model
  for (const bp of smallScreens) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: bp.width, height: bp.height, deviceScaleFactor: 2, mobile: bp.mobile }, sessionId);
    await cdp("Page.navigate", { url: `${baseUrl}/collections/hinge-box-klassisch` }, sessionId);
    // Members customize; until the account is known the button still says "Von allen Seiten ansehen"
    const customize = `[...document.querySelectorAll("main button")].find((b) => b.textContent.trim() === "Anpassen")`;
    await waitFor(`Boolean(${customize})`, 8000);
    await evalJs(`${customize}.click()`);
    const custCheck = await waitFor(`(() => {
      const vp = document.querySelector(".fnx-viewport-wrap");
      const hud = document.querySelector(".fnx-hud-top");
      const canvas = document.querySelector(".fnx-viewport-canvas");
      const aside = document.querySelector(".fnx-editor-shell > aside");
      const viewSel = document.querySelector(".fnx-hud-view-select");
      const pinBtn = document.querySelector(".fnx-hud-pin-btn");
      if (!vp || !aside || !hud || !canvas) return null;
      const vpR = vp.getBoundingClientRect();
      const hudR = hud.getBoundingClientRect();
      const cvR = canvas.getBoundingClientRect();
      const asR = aside.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        vpWidth: Math.round(vpR.width),
        canvasHeight: Math.round(cvR.height),
        hudAboveCanvas: hudR.bottom <= cvR.top + 2,
        vpAboveParams: vpR.top < asR.top,
        viewsVisible: viewSel ? getComputedStyle(viewSel).display !== "none" : false,
        pinVisible: pinBtn ? getComputedStyle(pinBtn).display !== "none" : false,
      };
    })()`, 12000);
    if (
      !custCheck ||
      custCheck.overflow ||
      custCheck.vpWidth < bp.width - 60 ||
      custCheck.canvasHeight < 150 ||
      !custCheck.hudAboveCanvas ||
      !custCheck.vpAboveParams ||
      !custCheck.viewsVisible ||
      !custCheck.pinVisible
    ) {
      throw new Error(`Mobile/Tablet Customizer Layout fehlerhaft bei ${bp.name}: ${JSON.stringify(custCheck)}`);
    }
    console.log(`3b. MOBILE/TABLET CUSTOMIZER (${bp.name}):`, JSON.stringify(custCheck));

    // Die fixierte Vorschau bleibt sichtbar, wenn man zu den unteren Feldern scrollt.
    await evalJs(`document.querySelector(".fnx-editor-shell > aside").scrollIntoView({ block: "end" })`);
    await new Promise((r) => setTimeout(r, 200));
    const pinned = await evalJs(`(() => {
      const r = document.querySelector(".fnx-viewport-canvas").getBoundingClientRect();
      return { scrollY: Math.round(window.scrollY), top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight };
    })()`);
    if (pinned.scrollY < 200 || pinned.top < 0 || pinned.bottom > pinned.vh) {
      throw new Error(`Vorschau bleibt beim Scrollen nicht sichtbar bei ${bp.name}: ${JSON.stringify(pinned)}`);
    }
    console.log(`3c. VORSCHAU BLEIBT BEIM SCROLLEN SICHTBAR (${bp.name}):`, JSON.stringify(pinned));
  }
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

  // 8c. The session ends in the cabinet: looking at templates leaves the member's plan alone, signing in brings it back
  await cdp("Page.navigate", { url: `${baseUrl}/schrank` }, sessionId);
  await waitFor(`document.querySelectorAll("[data-part]").length === 8`, 12000);
  await clickText("Projekt speichern");
  await waitFor(`location.search.startsWith("?projekt=")`, 8000);
  await evalJs(`(() => {
    const el = document.querySelector("#fnx-cab-name");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "Mein eigener Schrank");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  const ownPlanKept = `Object.keys(localStorage).some((k) => k.startsWith("fnx-draft:") && localStorage.getItem(k).includes("Mein eigener Schrank"))`;
  await waitFor(ownPlanKept, 4000);
  const errorsBeforeExpiry = consoleErrors.length;
  await cdp("Network.deleteCookies", { name: "fnx_session", url: baseUrl }, sessionId);
  await clickText("Projekt speichern");
  if (!(await waitFor(`document.querySelector("#fnx-cab-name")?.matches(":disabled")`, 8000))) throw new Error("Abgelaufene Sitzung wird in der Schrank Forge nicht bemerkt");
  consoleErrors.length = errorsBeforeExpiry; // the refused request itself
  await clickText("Vorlagen", ".fnx-cab-page [role=tab]");
  await waitFor(`Boolean(document.querySelector("[data-template]"))`);
  await evalJs(`[...document.querySelectorAll("[data-template]")].at(-1).click()`);
  await waitFor(`document.querySelector("#fnx-cab-name")?.value !== "Mein eigener Schrank"`, 4000);
  await new Promise((r) => setTimeout(r, 700));
  if (!(await evalJs(ownPlanKept))) throw new Error("Ansehen einer Vorlage überschreibt den Entwurf des Mitglieds");
  await clickText("Anmelden", ".fnx-cab-filebuttons button");
  await waitFor(`Boolean(document.querySelector("#fnx-account-gate-title"))`);
  await clickText("Anmelden", '[role="dialog"] button');
  await waitFor(`Boolean(document.querySelector("#auth-pass"))`);
  // Reloaded, as after the link in the e-mail: the way back must not depend on this tab
  await cdp("Page.reload", {}, sessionId);
  await signIn();
  if (!(await waitFor(`location.pathname === "/schrank" && document.querySelector("#fnx-cab-name")?.value === "Mein eigener Schrank"`, 12000))) throw new Error("Nach der Anmeldung fehlt der eigene Schrankplan: " + (await evalJs(`location.href`)));
  console.log("8. GAST SPEICHERT NACH ANMELDUNG, ENTWÜRFE BEI SPÄTEM KONTO UND ABGELAUFENER SITZUNG: PASS");

  console.log(`ERRORS SUMMARY: exceptions=${exceptions.length} consoleErrors=${consoleErrors.length}`);
  if (exceptions.length || consoleErrors.length) {
    console.error("EXCEPTIONS:", exceptions);
    console.error("CONSOLE ERRORS:", consoleErrors);
    process.exitCode = 1;
  }
} finally {
  try { ws.close(); } catch {}
  try { chrome.kill(); } catch {}
  try { proxyServer.close(); } catch {}
  await app.close();
  platform.close();
  await rm(CHROME_DIR, { recursive: true, force: true }).catch(() => {});
}
