import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import {
  CABINET_MODULE_ID,
  CABINET_TEMPLATES,
  MAX_CABINET_FILE_BYTES,
  MAX_CABINET_TRIANGLES,
  MATERIAL_SPECS,
  OPENAPI_SPEC,
  cabinetClipProbe,
  cabinetKit,
  guestParameters,
  guestPreview,
  SPIN_STRIPS,
  cabinetPieceTriangles,
  parseCabinetPlan,
  PRINTER_PROFILES,
  RISK_CLASS_NOTICES,
  SUPPORTED_LOCALES,
  listConnectorSpecs,
  readSurpriseOptions,
  readSurpriseSeed,
  type LocaleCode,
  type StructuredIssue,
  type ThemeMode,
  exportFileBase,
} from "@funkonext/contracts";
import {
  ForgePlatform,
  GUEST_ACTOR,
  RateLimiter,
  deleteCloudinaryImage,
  describeError,
  extractUserTextFromParameters,
  logUnexpectedError,
  sanitizeInternalReturnTarget,
  thumbnailKey,
  uploadExternalImage,
  withTimeout,
  type AuthActor,
  type CloudinaryConfig,
  type GeometryInput,
  type PlatformOptions,
} from "@funkonext/core";
import {
  CURATED_VECTOR_ICONS,
  OUTLINE_OPERATIONS,
  export3mf,
  exportBinaryStl,
  getManifoldWasm,
  listCuratedFonts,
  listFontChoices,
  searchSymbols,
  parseOutlineShapes,
  parseSafeSvgGeometry,
  MAX_SVG_PARSE_CHARS,
  MAX_TRACE_SIDE,
  type TracedOutline,
  renderShareQrSvg,
  scaleSafeSvgPolygonsMm,
  textOutlines,
} from "@funkonext/geometry";
import {
  CURATED_BRICK_TEMPLATES,
  CURATED_CRAFT_TEMPLATES,
  CURATED_DIN_SIGN_TEMPLATES,
  CURATED_GADGET_TEMPLATES,
  CURATED_GAME_TEMPLATES,
  CURATED_HINGE_BOX_TEMPLATES,
  CURATED_KEYCHAIN_TEMPLATES,
  CURATED_LABEL_TEMPLATES,
  CURATED_ORGANIZER_TEMPLATES,
  CURATED_SWAP_TAG_TEMPLATES,
  DIN_PICTOGRAM_SPECS,
  isCsvBatchModule,
  previewGenericCsvBatch,
  previewLabelsCsvBatch,
  runGenericCsvBatch,
  runLabelsCsvBatch,
  type CsvBatchMapping,
  type CsvManualOverride,
  type LabelParameters,
  MAX_FORGE_FILE_BYTES,
  CABINET_MODULE_VERSION,
  cabinetEntryPieceIds,
} from "@funkonext/module-labels";
import {
  CURATED_SPARE_PART_TEMPLATES,
  SPARE_MEASUREMENT_SCHEMAS,
} from "@funkonext/module-spare-parts";
import { createSearchTranslator } from "./search-translator.js";
import { LIBRARY_MODULE_VERSION, getParametricCatalogLibrary } from "./catalog-library.js";
import { registerCompression } from "./compression.js";
import { LocalCompute, ThreadedCompute, createComputeTasks, type Compute, type Priority } from "./compute.js";
import { registerModules } from "./modules.js";
import { assertBody, describeBodyError, isBodyError, registerBodySchemas } from "./request-bodies.js";
import { buildRobotsTxt, buildSitemapXml, parseValidHttpOrigin, resolvePublicBaseUrl } from "./seo.js";
import { ThumbnailStore } from "./thumbnails.js";

const SESSION_COOKIE = "fnx_session";
const OAUTH_STATE_COOKIE = "fnx_oauth_state";

declare module "fastify" {
  interface FastifyRequest {
    actor: AuthActor;
    sessionId?: string;
    csrfToken?: string;
    requestId: string;
    /** Address of the visitor, also behind the hosting proxy. Use this instead of `ip`. */
    clientIp: string;
  }
}

/**
 * Behind a proxy the socket address is the proxy's. The header with the real address is only trusted when
 * the deployment names it, because anyone can send such a header to a server that is reachable directly.
 * Render sits behind Cloudflare, which always overwrites `cf-connecting-ip`.
 */
function resolveClientIp(req: FastifyRequest): string {
  const header = (process.env.FORGE_CLIENT_IP_HEADER ?? (process.env.RENDER ? "cf-connecting-ip" : "")).trim().toLowerCase();
  const value = header ? String(req.headers[header] ?? "").trim() : "";
  if (header && !isIP(value) && !warnedAboutMissingIp && !req.url.startsWith("/api/v1/health")) {
    warnedAboutMissingIp = true;
    console.warn(`[api] Header '${header}' fehlt. Alle Besucher teilen sich jetzt dieselben Zugriffslimits.`);
  }
  return networkOf(isIP(value) ? value : req.ip);
}
let warnedAboutMissingIp = false;

/** One IPv6 customer owns a whole /64 network, so single addresses say nothing about who is calling. */
function networkOf(ip: string): string {
  if (isIP(ip) !== 6 || ip.includes(".")) return ip;
  const [head, tail] = ip.split("::") as [string, string | undefined];
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(":") : [];
    groups.push(...Array<string>(8 - groups.length - rest.length).fill("0"), ...rest);
  }
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/** Header values are limited to ASCII; browsers take the second name, which knows every character. */
function contentDisposition(kind: "inline" | "attachment", filename: string): string {
  // Imported names can have any length, a header cannot: the beginning and the extension say enough
  const short = filename.length > 255 ? filename.slice(0, 200) + filename.slice(-55) : filename;
  // Halves of a surrogate pair cannot be encoded, control characters do not belong into a name
  const name = short.replace(/\p{Surrogate}|[\x00-\x1f\x7f]/gu, "") || "datei";
  const plain = name.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
  // A name in another script leaves only the extension behind
  const dot = plain.indexOf(".");
  const ascii = /[A-Za-z0-9]/.test(dot < 0 ? plain : plain.slice(0, dot)) ? plain : `datei${/[A-Za-z0-9]/.test(plain) ? plain.slice(dot) : ""}`;
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** The app is served from the same origin as the API; other sites get no access to member data. */
function isAllowedOrigin(origin: string): boolean {
  const own = [process.env.PUBLIC_APP_URL, process.env.RENDER_EXTERNAL_URL, ...(process.env.FORGE_ALLOWED_ORIGINS ?? "").split(",")];
  if (own.some((candidate) => parseValidHttpOrigin(candidate?.trim()) === origin)) return true;
  return process.env.NODE_ENV !== "production" && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin);
}

export interface ApiAppResult {
  app: FastifyInstance;
  platform: ForgePlatform;
  maintainThumbnails(options: { prerender: boolean; turns?: number; signal?: AbortSignal }): Promise<{ removed: number; drawn: number; turned: number }>;
}

export interface ApiAppOptions extends PlatformOptions {
  platform?: ForgePlatform;
  /** Threads that compute models and pictures. With 0 the server does it itself and answers nobody meanwhile. */
  computeThreads?: number;
  /** The geometry kernel in the server's own thread is beyond repair: only a restart brings the models back. */
  onKernelBroken?: () => void;
  /** Folder that keeps the preview pictures of the catalog across restarts. */
  thumbnailDir?: string;
}

export function createApiApp(options: ApiAppOptions = {}): ApiAppResult {
  const platform = options.platform ?? new ForgePlatform(options);
  registerModules(platform);
  const tasks = createComputeTasks(platform);
  const compute: Compute = options.computeThreads
    ? new ThreadedCompute(options.computeThreads, tasks, { onKernelBroken: options.onKernelBroken })
    : new LocalCompute(tasks, options.onKernelBroken);
  platform.geometry.runner = (request, privateData) => compute.run("build", [request, privateData]);
  platform.catalog.registerVirtualCatalogEntries(getParametricCatalogLibrary());
  platform.catalog.setSearchTranslator(createSearchTranslator());
  const app = Fastify({ logger: false, bodyLimit: 12 * 1024 * 1024 });

  app.addHook("onClose", () => compute.close());
  // Fonts and outlines are also drawn outside the compute threads, and differ without the loaded kernel
  app.addHook("onReady", async () => void (await getManifoldWasm()));
  // A browser keeps its connection open after the last answer, and closing the server would wait for it
  let closing = false;
  app.addHook("preClose", async () => void (closing = true));
  app.addHook("onSend", async (_req, reply) => {
    if (closing) reply.header("connection", "close");
  });

  // Sign-in forms are small. Whoever is not signed in yet must not be able to send megabytes there.
  app.addHook("onRoute", (route) => {
    if (route.url.startsWith("/api/v1/auth/")) route.bodyLimit = 16 * 1024;
  });
  registerBodySchemas(app);

  app.register(cookie);
  app.register(cors, { origin: (origin, done) => done(null, origin ? isAllowedOrigin(origin) : false), credentials: true });
  registerCompression(app);
  app.register(multipart, { limits: { fileSize: 9 * 1024 * 1024, files: 1 } });

  const minute = 60_000;
  const limits = {
    preview: new RateLimiter(120, minute, "CORE.RATE_LIMIT", "Zu viele Vorschauen in kurzer Zeit. Bitte warte einen Moment."),
    design: new RateLimiter(120, minute, "CORE.RATE_LIMIT", "Zu viele Änderungen in kurzer Zeit. Bitte warte einen Moment."),
    symbols: new RateLimiter(240, minute, "CORE.RATE_LIMIT", "Zu viele Suchen in kurzer Zeit. Bitte warte einen Moment."),
    combine: new RateLimiter(40, minute, "CORE.RATE_LIMIT", "Zu viele Änderungen in kurzer Zeit. Bitte warte einen Moment."),
    trace: new RateLimiter(60, minute, "CORE.RATE_LIMIT", "Zu viele Bilder in kurzer Zeit. Bitte warte einen Moment."),
    forgeFile: new RateLimiter(10, minute, "CORE.RATE_LIMIT", "Zu viele Projektdateien in kurzer Zeit. Bitte warte einen Moment."),
    export: new RateLimiter(30, minute, "CORE.RATE_LIMIT", "Zu viele Exporte in kurzer Zeit. Bitte warte einen Moment."),
    login: new RateLimiter(60, 5 * minute, "CORE.RATE_LIMIT_LOGIN"),
    thumbnail: new RateLimiter(240, minute, "CORE.RATE_LIMIT", "Zu viele Vorschaubilder in kurzer Zeit. Bitte warte einen Moment."),
    // A strip of a full turn costs six times as much as a small picture; six of them make one model
    spin: new RateLimiter(60, minute, "CORE.RATE_LIMIT", "Zu viele Ansichten in kurzer Zeit. Bitte warte einen Moment."),
    // Browsing the catalog takes a handful of requests per page, and a whole school can share one address
    catalog: new RateLimiter(600, minute, "CORE.RATE_LIMIT", "Zu viele Anfragen in kurzer Zeit. Bitte warte einen Moment."),
    sitemap: new RateLimiter(20, minute, "CORE.RATE_LIMIT", "Zu viele Anfragen in kurzer Zeit. Bitte warte einen Moment."),
    upload: new RateLimiter(60, minute, "CORE.RATE_LIMIT", "Zu viele Dateien in kurzer Zeit. Bitte warte einen Moment."),
    comment: new RateLimiter(20, 5 * minute, "CORE.RATE_LIMIT_COMMENT", "Du schreibst gerade sehr viele Kommentare. Bitte warte ein paar Minuten."),
    report: new RateLimiter(20, 10 * minute, "CORE.RATE_LIMIT_REPORT", "Du hast gerade sehr viel gemeldet. Bitte warte ein paar Minuten, wir sehen uns alles an."),
    support: new RateLimiter(20, 60 * minute, "CORE.RATE_LIMIT_SUPPORT", "Du hast uns gerade sehr oft geschrieben. Bitte warte etwas, wir lesen alle Nachrichten."),
    account: new RateLimiter(30, 60 * minute, "CORE.RATE_LIMIT", "Zu viele Anfragen von deinem Anschluss. Bitte versuche es später erneut."),
    // Schrank Forge: Ein Plan an der Dreiecksgrenze kostet den Rechen-Thread 0,7 s je 3D-Montage und 1,6 s je
    // Druckpaket, der schwerste andere Generator 0,36 s. Mit halb so vielen Ansichten und einem Fünftel der Exporte
    // kann ein Anschluss hier so viel Rechenzeit je Minute binden wie dort (43 s Ansichten, 10 s Exporte), nicht mehr.
    cabinetPreview: new RateLimiter(60, minute, "CABINET.RATE_LIMIT", "Zu viele 3D-Ansichten in kurzer Zeit. Bitte warte einen Moment; der Plan bleibt erhalten."),
    cabinetPackage: new RateLimiter(6, minute, "CABINET.RATE_LIMIT", "Zu viele Druckpakete in kurzer Zeit. Bitte warte eine Minute; einzelne Dateien lassen sich weiter laden."),
  };

  // Members count one by one: several of them can share one address
  const memberKey = (req: FastifyRequest) => (req.actor.userId ? `member:${req.actor.userId}` : req.clientIp);

  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    req.requestId = randomUUID();
    // "?q=a&q=b" arrives as a list, but every route expects one value
    const query = req.query as Record<string, unknown>;
    for (const key of Object.keys(query)) if (Array.isArray(query[key])) query[key] = query[key].at(-1);
    req.clientIp = resolveClientIp(req);
    reply.header("X-Request-Id", req.requestId);
    const token = req.cookies?.[SESSION_COOKIE];
    const auth = platform.identity.authenticateSession(token);
    if (auth) {
      req.actor = auth.actor;
      req.sessionId = auth.sessionId;
      req.csrfToken = auth.csrfToken;
    } else {
      req.actor = GUEST_ACTOR;
    }
    // Never allow shared caches/CDNs to store authenticated or private responses (F40)
    if (!req.url.startsWith("/api/v1/public/") && req.url !== "/api/v1/health" && req.url !== "/api/v1/openapi.json") {
      reply.header("Cache-Control", "private, no-store");
    }
  });

  // CSRF check for mutating authenticated requests
  app.addHook("preHandler", async (req: FastifyRequest, reply: FastifyReply) => {
    const isMutating = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
    const isAuthBootstrapOrLogin =
      req.url.startsWith("/api/v1/auth/login") ||
      req.url.startsWith("/api/v1/auth/register") ||
      req.url.startsWith("/api/v1/auth/verify-email") ||
      req.url.startsWith("/api/v1/auth/resend-verification") ||
      req.url.startsWith("/api/v1/auth/password/reset") ||
      req.url.startsWith("/api/v1/auth/bootstrap-admin") ||
      req.url.startsWith("/api/v1/public/");
    if (isMutating && req.sessionId && !isAuthBootstrapOrLogin) {
      const provided = String(req.headers["x-csrf-token"] || "");
      if (!provided || provided !== req.csrfToken) {
        return reply.code(403).send({
          code: "CORE.CSRF_INVALID",
          message: "Ungültiges oder fehlendes CSRF-Token.",
          requestId: req.requestId,
        });
      }
    }
    assertBody(req);
  });

  /** Fastify answers in English where a request does not even reach a route. */
  const REJECTED_REQUESTS: Record<number, string> = {
    400: "Die Anfrage ließ sich nicht lesen.",
    413: "Die Datei oder Anfrage ist zu groß.",
    415: "Dieses Format wird hier nicht unterstützt.",
  };

  app.setErrorHandler((raw: Error & { statusCode?: number; code?: string }, req, reply) => {
    const err = (isBodyError(raw) ? describeBodyError(raw) : raw) as Error & {
      statusCode?: number;
      code?: string;
      issues?: unknown;
      serverState?: unknown;
    };
    const described = describeError(err);
    let { code, message } = described;
    let status = err.statusCode;
    if (!described.expected && status && status < 500 && err.code?.startsWith("FST_")) {
      code = err.code;
      message = REJECTED_REQUESTS[status] ?? "Diese Anfrage ist so nicht möglich.";
    } else if (!described.expected) {
      status = 500;
      logUnexpectedError(`${req.method} ${req.routeOptions.url ?? "unbekannte Route"} (requestId ${req.requestId})`, err);
    }
    status ??=
      code.includes("AUTH_REQUIRED") || code.includes("INVALID_CREDENTIALS")
        ? 401
        : code.includes("FORBIDDEN") || code.includes("MFA_REQUIRED") || code.includes("CAP_EXCEEDED") || code.includes("LAST_ADMIN")
          ? 403
          : code.includes("NOT_FOUND") || code.includes("WITHDRAWN")
            ? 404
            : code.includes("CONFLICT")
              ? 409
              : code.includes("RATE_LIMIT")
                ? 429
                : code === "CORE.STORAGE_UNAVAILABLE"
                  ? 503
                  : 400;
    // An image address may be kept for a year, but never the error that came instead of the image
    reply.removeHeader("ETag").header("Cache-Control", "no-store");
    reply.code(status).send({
      code,
      message,
      requestId: req.requestId,
      ...(err.issues ? { issues: err.issues } : {}),
      ...(err.serverState ? { serverState: err.serverState } : {}),
    });
  });

  // === TECHNICAL SEO: DYNAMIC ROBOTS.TXT & XML SITEMAP ===
  let cachedSitemap: { baseUrl: string; expiresAt: number; xml: string } | null = null;

  app.get("/robots.txt", async (req, reply) => {
    const baseUrl = resolvePublicBaseUrl(req.headers, process.env.PUBLIC_APP_URL);
    return reply
      .header("Content-Type", "text/plain; charset=utf-8")
      .header("Cache-Control", "public, max-age=3600")
      .send(buildRobotsTxt(baseUrl));
  });

  app.get("/sitemap.xml", async (req, reply) => {
    const baseUrl = resolvePublicBaseUrl(req.headers, process.env.PUBLIC_APP_URL);
    const now = Date.now();
    if (!cachedSitemap || cachedSitemap.baseUrl !== baseUrl || cachedSitemap.expiresAt < now) {
      limits.sitemap.hit(req.clientIp);
      cachedSitemap = {
        baseUrl,
        expiresAt: now + 3600_000, // as long as the Cache-Control below
        xml: buildSitemapXml(platform, baseUrl),
      };
    }
    return reply
      .header("Content-Type", "application/xml; charset=utf-8")
      .header("Cache-Control", "public, max-age=3600")
      .send(cachedSitemap.xml);
  });

  // === HEALTH & OPENAPI ===
  app.get("/api/v1/health", async () => ({
    status: "ok",
    contractVersion: OPENAPI_SPEC.info.version,
    storageAvailable: platform.store.available,
    mailMode: platform.identity.mailTransport.mode,
    timestamp: new Date().toISOString(),
  }));

  app.get("/api/v1/openapi.json", async () => OPENAPI_SPEC);

  // === PUBLIC ROUTES (Guest-safe projection ONLY — F02) ===
  app.get("/api/v1/public/home", async (req) => {
    limits.catalog.hit(memberKey(req));
    const q = platform.catalog.queryPublicCollections({ page: 1, limit: 6 });
    return {
      productName: "Funkonext Forge",
      freeStatement: "Kostenlos mit Konto · Keine Wasserzeichen",
      publicCollectionsCount: q.totalAll,
      categories: q.categories,
      featuredCollections: q.items,
    };
  });

  app.get("/api/v1/public/collections", async (req, reply) => {
    limits.catalog.hit(memberKey(req));
    const query = (req.query || {}) as { category?: string; subcategory?: string; q?: string; lang?: string; sort?: string; page?: string; limit?: string };
    const viewerUserId = req.actor.userId || undefined;
    if (viewerUserId) reply.header("Cache-Control", "private, no-store");
    const sort =
      query.sort === "for_you" ||
      query.sort === "top" ||
      query.sort === "popular" ||
      query.sort === "newest" ||
      query.sort === "recommended"
        ? query.sort
        : "recommended";
    return platform.catalog.queryPublicCollections({
      category: query.category,
      subcategory: query.subcategory,
      q: query.q,
      translated: query.lang === "en",
      sort,
      page: query.page ? Number(query.page) : 1,
      limit: query.limit ? Number(query.limit) : 48,
      viewerUserId,
    });
  });

  app.get("/api/v1/public/collections/random", async (req, reply) => {
    limits.catalog.hit(memberKey(req));
    const query = (req.query || {}) as { category?: string; subcategory?: string; q?: string; lang?: string; exclude?: string };
    reply.header("Cache-Control", "no-store");
    const picked = platform.catalog.getRandomPublicCollection({
      category: query.category,
      subcategory: query.subcategory,
      q: query.q,
      translated: query.lang === "en",
      excludeSlug: query.exclude,
    });
    if (!picked) {
      return reply.code(404).send({
        code: "CORE.TEMPLATE_NOT_FOUND",
        message: "Kein passendes zufälliges Modell gefunden.",
        requestId: req.requestId,
      });
    }
    return { item: picked };
  });

  /** Privacy-safe same-origin QR SVG endpoint for the Share Modal (never allows arbitrary external URLs!) */
  app.get("/api/v1/public/share-qr.svg", async (req, reply) => {
    limits.catalog.hit(memberKey(req));
    const query = (req.query || {}) as { path?: string };
    const rawPath = String(query.path || "/").trim();
    const safePath = rawPath.startsWith("/") && !rawPath.startsWith("//") && !rawPath.includes("://") ? rawPath.slice(0, 260) : "/";
    const baseUrl = resolvePublicBaseUrl(req.headers, process.env.PUBLIC_APP_URL);
    const fullUrl = `${baseUrl}${safePath}`;
    const svg = renderShareQrSvg(fullUrl);
    return reply
      .header("Content-Type", "image/svg+xml; charset=utf-8")
      // Without a configured address the code names the host of this request, which a shared cache must not hand to others
      .header("Cache-Control", "private, max-age=86400")
      .send(svg);
  });

  app.get("/api/v1/public/collections/:slug", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const viewerUserId = req.actor.userId || undefined;
    if (viewerUserId) reply.header("Cache-Control", "private, no-store");
    const item = platform.catalog.getPublicCollectionDetail(slug, viewerUserId);
    if (!item) {
      return reply.code(404).send({
        code: "CORE.TEMPLATE_NOT_FOUND",
        message: "Öffentliche Vorlage nicht gefunden oder zurückgezogen.",
        requestId: req.requestId,
      });
    }
    // The drawing shows outlines, which belong to what an account is needed for
    if (!platform.policy.authorize(req.actor, "project.export.own").allowed) delete (item as { previewSvg?: string }).previewSvg;
    return { item };
  });

  // Preview pictures of models, drawn on the server: pages with many of them need no WebGL
  const thumbnails = new ThumbnailStore(options.thumbnailDir ?? null);
  const thumbInFlight = new Map<string, Promise<Buffer>>();
  /** Strips of full turns being drawn or waiting, of all visitors together. Each takes most of a second. */
  const MAX_SPINS_WAITING = 60;
  /** Of one visitor, three models: the rest of the places stays free for others */
  const MAX_SPINS_PER_VISITOR = 18;
  let spinsWaiting = 0;
  const spinsOfVisitor = new Map<string, number>();
  const countSpin = (clientIp: string, by: 1 | -1) => {
    spinsWaiting += by;
    const own = (spinsOfVisitor.get(clientIp) ?? 0) + by;
    if (own > 0) spinsOfVisitor.set(clientIp, own);
    else spinsOfVisitor.delete(clientIp);
  };

  type ThumbnailSpec = Pick<GeometryInput, "moduleId" | "moduleVersion" | "parameters" | "revisionId">;
  /** Small, large, or a strip of a full turn (see `SPIN_STRIPS`) */
  type PictureKind = "sm" | "lg" | `spin${number}`;
  const spinKinds = Array.from({ length: SPIN_STRIPS }, (_, i): PictureKind => `spin${i}`);
  const isSpin = (kind: PictureKind): kind is `spin${number}` => kind.startsWith("spin");
  const drawThumbnail = async (spec: ThumbnailSpec, sizeMode: PictureKind, priority: Priority): Promise<Buffer> => {
    const { request, privateData } = platform.geometry.prepare({ ...spec, purpose: "preview", qualityProfile: "preview" });
    if (isSpin(sizeMode)) return Buffer.from(await compute.run("spin", [request, privateData, Number(sizeMode.slice(4))], priority));
    const size = sizeMode === "lg" ? { width: 720, height: 450 } : { width: 440, height: 275 };
    return Buffer.from(await compute.run("thumbnail", [request, privateData, size], priority));
  };

  const getOrRenderThumbPng = async (
    key: string,
    spec: ThumbnailSpec,
    sizeMode: PictureKind,
    clientIp: string,
    /** Part of the public catalog, so it may stay on disk */
    isPublic = false
  ): Promise<Buffer> => {
    const cacheKey = `${key}-${sizeMode}`;
    const cached = await thumbnails.get(cacheKey);
    if (cached) return cached;
    const existing = thumbInFlight.get(cacheKey);
    if (existing) return existing;

    const turning = isSpin(sizeMode);
    if (turning) {
      limits.spin.assertBelow(clientIp);
      // Whoever comes later would only wait: better to say so, the page offers to try again
      if (spinsWaiting >= MAX_SPINS_WAITING || (spinsOfVisitor.get(clientIp) ?? 0) >= MAX_SPINS_PER_VISITOR) throw Object.assign(new Error("CORE.RATE_LIMIT: Der Server zeichnet gerade viele Ansichten. Bitte versuche es gleich noch einmal."), { statusCode: 429 });
      limits.spin.hit(clientIp);
      countSpin(clientIp, 1);
    } else limits.thumbnail.hit(clientIp);
    const job = drawThumbnail(spec, sizeMode, turning ? "turn" : "picture")
      .then(async (png) => {
        await thumbnails.put(cacheKey, png, isPublic);
        return png;
      })
      .finally(() => {
        thumbInFlight.delete(cacheKey);
        if (turning) countSpin(clientIp, -1);
      });
    thumbInFlight.set(cacheKey, job);
    return job;
  };

  const catalogThumbnail = (slug: string): { key: string; spec: ThumbnailSpec } | null => {
    const recipe = platform.catalog.getPublishedRecipeForPublicCustomizer(slug);
    const key = platform.catalog.getThumbnailKey(slug);
    if (!recipe || !key) return null;
    const { moduleId, moduleVersion, parameters } = recipe;
    return { key, spec: { moduleId, moduleVersion, parameters, revisionId: `thumb:pub:${slug}` } };
  };

  /** The models visitors come across first: home page and catalog as they open, what search engines are shown, then what members like most. */
  const popularSlugs = async (count: number): Promise<string[]> => {
    const slugs = new Set<string>();
    for (const [sort, n] of [["for_you", 144], ["recommended", 48], ["popular", count]] as const) {
      for (const item of platform.catalog.queryPublicCollections({ sort, limit: "all" }).items.slice(0, n)) slugs.add(item.slug);
      // Each of these takes a while: requests in between
      await new Promise((resolve) => setImmediate(resolve));
    }
    return [...slugs].slice(0, count);
  };

  /**
   * Tidies the stored pictures and, if asked to, draws the missing ones whenever nothing else is to be computed: the
   * small ones of the whole catalog and full turns of the `turns` most popular models.
   */
  const maintainThumbnails = async (options: { prerender: boolean; turns?: number; signal?: AbortSignal }): Promise<{ removed: number; drawn: number; turned: number }> => {
    const done = { removed: 0, drawn: 0, turned: 0 };
    if (!thumbnails.keepsFiles) return done;
    const slugs = platform.catalog.queryPublicCollections({ limit: "all" }).items.map((item) => item.slug);
    const keys = new Map(slugs.map((slug) => [slug, platform.catalog.getThumbnailKey(slug) ?? ""]));
    const kept = [...keys.values()].flatMap((key) => ["sm", "lg", ...spinKinds].map((kind) => `${key}-${kind}`));
    done.removed = await thumbnails.removeAllExcept(new Set([...kept, ...CABINET_TEMPLATES.flatMap((t) => spinKinds.map((kind) => `${cabinetPictureKey(t)}-${kind}`))]));
    if (!options.prerender) return done;

    // Without a thread every picture would keep the visitors waiting
    const over = () => options.signal?.aborted || !compute.parallel;
    /** Bytes of the stored picture, 0 for a model that cannot be drawn, or null when there is no use in going on. */
    const drawAhead = async (slug: string, kind: PictureKind): Promise<number | null> => {
      if (over()) return null;
      // A visitor may be waiting for the same picture right now
      await thumbInFlight.get(`${keys.get(slug)}-${kind}`)?.catch(() => {});
      const stored = await thumbnails.sizeOf(`${keys.get(slug)}-${kind}`);
      const thumb = stored > 0 ? null : catalogThumbnail(slug);
      if (!thumb) return stored;
      const started = performance.now();
      let bytes = 0;
      try {
        const picture = await drawThumbnail(thumb.spec, kind, "background");
        // A full disk: everything else would be drawn for nothing as well
        if (!(await thumbnails.write(`${thumb.key}-${kind}`, picture))) return null;
        bytes = picture.length;
        if (isSpin(kind)) done.turned++;
        else done.drawn++;
      } catch (err) {
        if (over()) return null;
        console.error(`[thumbnails] ${slug}:`, err instanceof Error ? err.message : err);
      }
      // Half the time off, for other things running on the same machine
      await new Promise((resolve) => setTimeout(resolve, performance.now() - started));
      return bytes;
    };

    const popular = options.turns ? await popularSlugs(options.turns) : [];
    // Before anything is drawn: a full folder must not lose the popular ones that are there already
    await thumbnails.keepLongest(popular.flatMap((slug) => spinKinds.map((kind) => `${keys.get(slug)}-${kind}`)));
    for (const slug of popular) if ((await drawAhead(slug, "sm")) === null) return done;
    // Full turns of the whole catalog would take gigabytes and hours
    let room = thumbnails.spinBytesAhead;
    for (const slug of popular) {
      if (room <= 0) break;
      for (const kind of spinKinds) {
        const bytes = await drawAhead(slug, kind);
        if (bytes === null) return done;
        // What fails once would fail with the other strips as well, each time for up to three minutes
        if (bytes === 0) break;
        room -= bytes;
      }
    }
    for (const slug of slugs) if ((await drawAhead(slug, "sm")) === null) break;
    return done;
  };

  const cabinetPictureKey = (template: (typeof CABINET_TEMPLATES)[number]) => thumbnailKey(JSON.stringify(template.plan()));

  const sendCatalogPicture = async (req: FastifyRequest, reply: FastifyReply, sizeMode: PictureKind) => {
    const { slug } = req.params as { slug: string };
    const query = (req.query || {}) as { v?: string };
    const thumb = catalogThumbnail(slug);
    if (!thumb) {
      return reply.code(404).send({
        code: "CORE.TEMPLATE_NOT_FOUND",
        message: "Öffentliche Vorlage nicht gefunden oder zurückgezogen.",
        requestId: req.requestId,
      });
    }
    return sendPublicPicture(req, reply, thumb.key, thumb.spec, sizeMode, query.v);
  };

  /** A picture everybody may see. */
  const sendPublicPicture = async (req: FastifyRequest, reply: FastifyReply, key: string, spec: ThumbnailSpec, sizeMode: PictureKind, version?: string) => {
    const etag = `"${key}-${sizeMode}"`;
    reply.header("ETag", etag);
    // Only an address that names the current content may be kept for good
    reply.header("Cache-Control", version === key ? "public, max-age=604800, immutable" : "public, max-age=300");
    if (req.headers["if-none-match"] !== etag) {
      const picture = await getOrRenderThumbPng(key, spec, sizeMode, req.clientIp, true);
      reply.type(isSpin(sizeMode) ? "image/jpeg" : "image/png").send(picture);
    } else reply.code(304).send();
    return reply;
  };

  app.get("/api/v1/public/collections/:slug/thumbnail.png", (req, reply) =>
    sendCatalogPicture(req, reply, (req.query as { size?: string }).size === "lg" ? "lg" : "sm"));

  const spinKind = (req: FastifyRequest) => spinKinds.find((kind) => kind === `spin${(req.params as { strip: string }).strip}`);
  const noSuchStrip = (req: FastifyRequest, reply: FastifyReply) =>
    reply.code(404).send({ code: "CORE.NOT_FOUND", message: "Dieses Bild gibt es nicht.", requestId: req.requestId });
  app.get("/api/v1/public/collections/:slug/spin/:strip", (req, reply) => {
    const kind = spinKind(req);
    return kind ? sendCatalogPicture(req, reply, kind) : noSuchStrip(req, reply);
  });

  /** The templates of the Schrank Forge, for visitors who may look at them but not plan. */
  app.get("/api/v1/public/cabinet/templates/:id/spin/:strip", async (req, reply) => {
    const { id } = req.params as { id: string };
    const template = CABINET_TEMPLATES.find((t) => t.id === id);
    const kind = spinKind(req);
    if (!kind) return noSuchStrip(req, reply);
    if (!template) return reply.code(404).send({ code: "CORE.TEMPLATE_NOT_FOUND", message: "Diese Vorlage gibt es nicht.", requestId: req.requestId });
    const spec = { moduleId: CABINET_MODULE_ID, moduleVersion: CABINET_MODULE_VERSION, parameters: template.plan() as unknown as Record<string, unknown>, revisionId: `spin:cabinet:${id}` };
    return sendPublicPicture(req, reply, cabinetPictureKey(template), spec, kind);
  });

  // Curated studio template lookup (authenticated members only — covers unpublished calibration/testpad templates too)
  const studioTemplateLookup = new Map<string, { moduleId: string; parameters: Record<string, unknown> }>();
  for (const t of CURATED_LABEL_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "labels", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_SPARE_PART_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "spare-parts", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_SWAP_TAG_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "swap-tags", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_CRAFT_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "stamp-craft", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_HINGE_BOX_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "hinge-box", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_BRICK_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "brick-builder", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_GADGET_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "gadgets-3d", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_GAME_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "tabletop-games", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_KEYCHAIN_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "keychain-tags", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_DIN_SIGN_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "din-signs", parameters: t.parameters as unknown as Record<string, unknown> });
  for (const t of CURATED_ORGANIZER_TEMPLATES) studioTemplateLookup.set(t.slug, { moduleId: "organizer-systems", parameters: t.parameters as unknown as Record<string, unknown> });

  const withThumbnails = <T extends { slug: string; parameters: unknown }>(templates: readonly T[]) => ({
    items: templates.map((tpl) => ({
      ...tpl,
      thumbnailUrl: `/api/v1/studio/templates/${encodeURIComponent(tpl.slug)}/thumbnail.png?v=${thumbnailKey(JSON.stringify(tpl.parameters))}`,
    })),
  });

  app.get("/api/v1/studio/templates/:slug/thumbnail.png", async (req, reply) => {
    if (!req.actor.userId) {
      return reply.code(401).send({ code: "CORE.AUTH_REQUIRED", message: "Anmeldung erforderlich.", requestId: req.requestId });
    }
    const { slug } = req.params as { slug: string };
    const tpl = studioTemplateLookup.get(slug);
    if (!tpl) {
      return reply.code(404).send({ code: "CORE.TEMPLATE_NOT_FOUND", message: "Vorlage nicht gefunden.", requestId: req.requestId });
    }
    const key = thumbnailKey(JSON.stringify(tpl.parameters));
    const etag = `"${key}"`;
    if (req.headers["if-none-match"] === etag) {
      return reply.code(304).send();
    }
    const png = await getOrRenderThumbPng(
      key,
      {
        moduleId: tpl.moduleId,
        moduleVersion: LIBRARY_MODULE_VERSION,
        parameters: tpl.parameters,
        revisionId: `thumb:studio:${slug}`,
      },
      "sm",
      req.clientIp
    );
    return reply
      .header("Content-Type", "image/png")
      .header("Cache-Control", "private, max-age=86400")
      .header("ETag", etag)
      .send(png);
  });

  app.get("/api/v1/community/posts/:postId/thumbnail.png", async (req, reply) => {
    if (!req.actor.userId) {
      return reply.code(401).send({ code: "CORE.AUTH_REQUIRED", message: "Anmeldung erforderlich.", requestId: req.requestId });
    }
    const { postId } = req.params as { postId: string };
    const row = platform.db.db
      .prepare("SELECT id, author_id, module_id, snapshot_json, snapshot_digest, publication_state FROM community_posts WHERE id = ?")
      .get(postId) as Record<string, unknown> | undefined;
    const isStaff = req.actor.role === "admin" || req.actor.role === "moderator";
    if (!row || (String(row.publication_state) !== "published" && String(row.author_id) !== req.actor.userId && !isStaff)) {
      return reply.code(404).send({ code: "CORE.POST_NOT_FOUND", message: "Community-Beitrag nicht gefunden.", requestId: req.requestId });
    }
    const snap = JSON.parse(String(row.snapshot_json || "{}")) as { moduleVersion?: string; parameters?: Record<string, unknown> };
    if (!snap.parameters) {
      return reply.code(404).send({ code: "CORE.POST_NOT_FOUND", message: "Kein 3D-Snapshot vorhanden.", requestId: req.requestId });
    }
    const digest = String(row.snapshot_digest || postId);
    const key = thumbnailKey(digest);
    const etag = `"${key}"`;
    if (req.headers["if-none-match"] === etag) {
      return reply.code(304).send();
    }
    const png = await getOrRenderThumbPng(
      key,
      {
        moduleId: String(row.module_id),
        moduleVersion: snap.moduleVersion || "1.0.0",
        parameters: snap.parameters,
        revisionId: `thumb:post:${postId}`,
      },
      "sm",
      req.clientIp
    );
    return reply
      .header("Content-Type", "image/png")
      .header("Cache-Control", "private, max-age=86400")
      .header("ETag", etag)
      .send(png);
  });

  app.post("/api/v1/catalog/:slug/like", async (req) => {
    const { slug } = req.params as { slug: string };
    return platform.catalog.toggleCatalogLike(req.actor, slug);
  });

  // Customizer for published templates, without DB writes or private data. Guests look at a template as it is;
  // own values, files and drawing tools need an account (checked here, not only in the page).
  app.get("/api/v1/public/collections/:slug/customizer", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const recipe = platform.catalog.getPublishedRecipeForPublicCustomizer(slug);
    if (!recipe) {
      return reply.code(404).send({
        code: "CORE.TEMPLATE_NOT_FOUND",
        message: "Öffentliche Vorlage nicht gefunden oder zurückgezogen.",
        requestId: req.requestId,
      });
    }
    // Differs with the account: a cache in front must not hand a member's answer to a guest
    reply.header("Cache-Control", "private, no-store");
    const parameters = platform.policy.authorize(req.actor, "project.export.own").allowed ? recipe.parameters : guestParameters(recipe.parameters);
    return { customizer: { ...recipe, parameters, pictureKey: platform.catalog.getThumbnailKey(slug) } };
  });

  app.post("/api/v1/public/collections/:slug/preview", async (req, reply) => {
    limits.preview.hit(req.clientIp);
    const body = (req.body || {}) as { parameters?: Record<string, unknown>; fullCheck?: boolean };
    if (body.parameters !== undefined) platform.policy.assert(req.actor, "project.write.own");
    const { slug } = req.params as { slug: string };
    const recipe = platform.catalog.getPublishedRecipeForPublicCustomizer(slug);
    if (!recipe) {
      return reply.code(404).send({
        code: "CORE.TEMPLATE_NOT_FOUND",
        message: "Öffentliche Vorlage nicht gefunden.",
        requestId: req.requestId,
      });
    }
    const mergedParams = body.parameters ? { ...recipe.parameters, ...body.parameters } : recipe.parameters;
    const safety = platform.safety.checkAndLog(
      req.actor,
      "public_preview",
      extractUserTextFromParameters(mergedParams),
      { targetId: slug, ip: req.clientIp, logTrademark: false }
    );
    const geom = await platform.geometry.execute({
      revisionId: `public-sandbox:${slug}`,
      purpose: "preview",
      moduleId: recipe.moduleId,
      moduleVersion: recipe.moduleVersion,
      qualityProfile: body.fullCheck === true ? "standard" : "preview",
      parameters: mergedParams,
    });
    const shown = safety.issues.length > 0 ? { ...geom, issues: [...safety.issues, ...geom.issues] } : geom;
    // A print file can be made from the geometry, so it is a download like any other
    return platform.policy.authorize(req.actor, "project.export.own").allowed ? shown : guestPreview(shown);
  });

  app.post("/api/v1/public/collections/:slug/export", async (req, reply) => {
    platform.policy.assert(req.actor, "project.export.own");
    limits.export.hit(req.clientIp);
    const { slug } = req.params as { slug: string };
    const recipe = platform.catalog.getPublishedRecipeForPublicCustomizer(slug);
    if (!recipe) {
      return reply.code(404).send({
        code: "CORE.TEMPLATE_NOT_FOUND",
        message: "Öffentliche Vorlage nicht gefunden.",
        requestId: req.requestId,
      });
    }
    const body = (req.body || {}) as { format?: "stl" | "3mf"; parameters?: Record<string, unknown> };
    const format = body.format === "3mf" ? "3mf" : "stl";
    const mergedParams = body.parameters ? { ...recipe.parameters, ...body.parameters } : recipe.parameters;
    platform.safety.checkAndLog(
      req.actor,
      "public_export",
      extractUserTextFromParameters(mergedParams),
      { targetId: slug, ip: req.clientIp, logTrademark: false }
    );
    const geom = await platform.geometry.execute({
      revisionId: `public-sandbox:${slug}`,
      purpose: "export",
      moduleId: recipe.moduleId,
      moduleVersion: recipe.moduleVersion,
      qualityProfile: "standard",
      parameters: mergedParams,
    });
    const hasBlocker = geom.issues.some((i) => i.severity === "blocker");
    if (hasBlocker || !geom.parts.length) {
      return reply.code(400).send({
        code: "CORE.GEOMETRY_BLOCKED",
        message: "Export wegen Geometrie-Fehlern blockiert. Bitte Parameter anpassen.",
        issues: geom.issues,
        requestId: req.requestId,
      });
    }
    const bytes =
      format === "3mf"
        ? export3mf(geom.parts, {
            title: recipe.title,
            engineVersion: geom.engineVersion,
            inputDigest: geom.inputDigest,
          })
        : exportBinaryStl(geom.parts, `Funkonext Forge ${slug} (mm)`);
    reply.header("Content-Disposition", contentDisposition("attachment", `${exportFileBase(recipe.moduleId, mergedParams, recipe.title)}.${format}`));
    reply.type("application/octet-stream");
    return reply.send(Buffer.from(bytes));
  });

  /**
   * Schrank Forge (/schrank): Teile eines Schrankplans für die 3D-Ansicht, nur mit Konto; Gäste sehen Bilder der
   * Vorlagen. Der Plan kommt aus dem Browser und wird nicht gespeichert. Namen und Schilder laufen durch die Inhaltsprüfung.
   */
  const cabinetPlanFrom = (req: FastifyRequest, reply: FastifyReply) => {
    platform.policy.assert(req.actor, "project.write.own");
    const read = parseCabinetPlan((req.body as { plan?: unknown } | null)?.plan);
    if (!read.ok) {
      reply.code(422).send({ code: "CABINET.PLAN_INVALID", message: read.error, requestId: req.requestId });
      return null;
    }
    return read.plan;
  };
  // Ein Plan ist höchstens MAX_CABINET_FILE_BYTES groß; dazu kommen Hülle und Exportoptionen
  const cabinetBodyLimit = MAX_CABINET_FILE_BYTES + 16 * 1024;
  /** Fertige Bytes aus dem Rechen-Thread, ohne sie noch einmal zu kopieren. */
  const asBuffer = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  /** Der Server zählt die Schilder mit der Schrift nach; läuft das der Prüfung des Plans davon, lehnt er wie sie ab. */
  const cabinetRejected = (issues: StructuredIssue[]) => issues.find((i) => i.code === "CABINET.PLAN_INVALID");

  /**
   * Die Antwort entsteht samt JSON im Rechen-Thread (`previewJson`) und wird nicht zwischengespeichert: Pläne sind so
   * verschieden wie ihre Besitzer und würden nur die Vorschauen des Katalogs aus dem Speicher drängen.
   */
  app.post("/api/v1/public/cabinet/preview", { bodyLimit: cabinetBodyLimit }, async (req, reply) => {
    limits.cabinetPreview.hit(req.clientIp);
    const plan = cabinetPlanFrom(req, reply);
    if (!plan) return reply;
    const safety = platform.safety.checkAndLog(req.actor, "public_preview", extractUserTextFromParameters(plan), { targetId: "cabinet", ip: req.clientIp, logTrademark: false });
    const { request } = platform.geometry.prepare({
      revisionId: "public-sandbox:cabinet",
      purpose: "preview",
      moduleId: CABINET_MODULE_ID,
      moduleVersion: CABINET_MODULE_VERSION,
      qualityProfile: "preview",
      parameters: plan as unknown as Record<string, unknown>,
    });
    const answer = await compute.run("previewJson", [request, safety.issues]);
    const rejected = cabinetRejected(answer.blocked);
    if (rejected) return reply.code(422).send({ code: "CABINET.PLAN_INVALID", message: rejected.suggestedAction, requestId: req.requestId });
    return reply.type("application/json; charset=utf-8").send(asBuffer(answer.bytes));
  });

  /**
   * Druckpaket der Schrank Forge als ZIP oder eine Datei daraus (`entry`: „part:<Teil-ID>“ oder „plate:<n>“).
   * Fehlen Module wegen eines Problems, gibt es das Paket nur mit `partial: true` (Teilpaket nach Bestätigung).
   * `probe: { wall }` liefert stattdessen die Clip-Passprobe für diese Wandstärke.
   *
   * Teile, STL, 3MF und ZIP entstehen im Rechen-Thread (`cabinetPackage`), hierher kommen nur die Bytes. Ohne
   * Rechen-Thread rechnet der Server selbst; dafür sind Pakete je Anschluss eng begrenzt, und mehr als
   * MAX_CABINET_PACKAGES_AT_ONCE zugleich nimmt der Server nicht an, statt sie zu stapeln (eines rechnet, eines wartet).
   */
  const MAX_CABINET_PACKAGES_AT_ONCE = 2;
  /** Eine einzelne Datei mit mehr als einem Fünftel der Dreiecksgrenze kostet so viel wie ein Paket und zählt als eines. */
  const CABINET_HEAVY_ENTRY_TRIANGLES = MAX_CABINET_TRIANGLES / 5;
  let cabinetPackagesRunning = 0;
  app.post("/api/v1/public/cabinet/package", { bodyLimit: cabinetBodyLimit }, async (req, reply) => {
    platform.policy.assert(req.actor, "project.export.own");
    limits.export.hit(req.clientIp);
    let plan = cabinetPlanFrom(req, reply);
    if (!plan) return reply;
    const body = (req.body || {}) as { partial?: unknown; entry?: unknown; probe?: { wall?: unknown } };
    if (body.probe !== undefined) {
      const wall = Number(body.probe?.wall);
      if (!Number.isFinite(wall) || wall < 1.2 || wall > 6) {
        return reply.code(422).send({ code: "CABINET.PLAN_INVALID", message: "Die Passprobe braucht eine Wandstärke von 1,2 bis 6 mm.", requestId: req.requestId });
      }
      plan = cabinetClipProbe(plan, wall);
    }
    const entry = typeof body.entry === "string" ? body.entry : null;
    platform.safety.checkAndLog(req.actor, "public_export", extractUserTextFromParameters(plan), { targetId: "cabinet", ip: req.clientIp, logTrademark: false });
    const kit = cabinetKit(plan);
    if (!kit.pieces.length) {
      return reply.code(422).send({ code: "CABINET.NOTHING_TO_PRINT", message: "Im Plan ist kein druckbares Modul.", requestId: req.requestId });
    }
    if (kit.missing.length && body.partial !== true && !entry) {
      return reply.code(409).send({
        code: "CABINET.MODULES_MISSING",
        message: `${kit.missing.length} von ${plan.items.length} Modulen fehlen im Export. Bitte korrigieren oder als Teilpaket bestätigen.`,
        missing: kit.missing,
        requestId: req.requestId,
      });
    }
    const entryPieces = entry ? cabinetEntryPieceIds(kit, entry) : null;
    if (entry && !entryPieces) return reply.code(404).send({ code: "CABINET.ENTRY_NOT_FOUND", message: "Diese Datei gibt es im Druckpaket nicht.", requestId: req.requestId });
    // Erst hier gezählt: Wer eine Rückfrage oder einen Fehler im Plan bekommt, hat noch kein Paket verbraucht.
    // Eine einzelne Datei baut nur ihre Teile und zählt wie jeder andere Export, solange sie leicht ist.
    const asPackage = !entryPieces || cabinetPieceTriangles(plan, entryPieces) > CABINET_HEAVY_ENTRY_TRIANGLES;
    if (asPackage) {
      limits.cabinetPackage.assertBelow(req.clientIp);
      if (cabinetPackagesRunning >= MAX_CABINET_PACKAGES_AT_ONCE) {
        throw Object.assign(new Error("CABINET.BUSY: Der Server schreibt gerade andere Druckpakete. Bitte versuche es in ein paar Sekunden noch einmal."), { statusCode: 429 });
      }
      // Wer warten soll, hat noch kein Paket verbraucht
      limits.cabinetPackage.hit(req.clientIp);
      cabinetPackagesRunning++;
    }
    let file: Awaited<ReturnType<typeof tasks.cabinetPackage>>;
    try {
      file = await compute.run("cabinetPackage", [plan, { partial: body.partial === true, entry, kit, ...(body.probe !== undefined ? { fileName: "Clip-Passprobe.zip" } : {}) }]);
    } finally {
      if (asPackage) cabinetPackagesRunning--;
    }
    if (!file.ok) {
      if (file.reason === "not_found") return reply.code(404).send({ code: "CABINET.ENTRY_NOT_FOUND", message: "Diese Datei gibt es im Druckpaket nicht.", requestId: req.requestId });
      const rejected = cabinetRejected(file.issues);
      if (rejected) return reply.code(422).send({ code: "CABINET.PLAN_INVALID", message: rejected.suggestedAction, requestId: req.requestId });
      return reply.code(400).send({ code: "CORE.GEOMETRY_BLOCKED", message: "Export wegen Geometrie-Fehlern blockiert.", issues: file.issues, requestId: req.requestId });
    }
    reply.header("Content-Disposition", contentDisposition("attachment", file.fileName));
    reply.header("X-Cabinet-Missing", String(file.missing));
    reply.type(file.fileName.endsWith(".zip") ? "application/zip" : "application/octet-stream");
    return reply.send(asBuffer(file.bytes));
  });

  app.get("/api/v1/public/faq", async (req) => {
    const { locale } = req.query as { locale?: string };
    const loc = SUPPORTED_LOCALES.includes(locale as LocaleCode) ? (locale as LocaleCode) : "de";
    return { locale: loc, items: platform.listFaq(loc) };
  });

  app.post("/api/v1/public/svg/analyze", async (req) => {
    platform.policy.assert(req.actor, "project.write.own");
    limits.preview.hit(req.clientIp);
    const body = (req.body || {}) as { svgText?: string; targetSizeMm?: number; nozzleMm?: number };
    const targetSizeMm =
      typeof body.targetSizeMm === "number" && Number.isFinite(body.targetSizeMm)
        ? Math.max(8, Math.min(200, body.targetSizeMm))
        : 36;
    const nozzleMm =
      typeof body.nozzleMm === "number" && Number.isFinite(body.nozzleMm)
        ? Math.max(0.2, Math.min(1.2, body.nozzleMm))
        : 0.4;
    const res = scaleSafeSvgPolygonsMm({
      rawSvg: String(body.svgText ?? ""),
      targetBoxMm: targetSizeMm,
      nozzleMm,
      fieldPath: "/parameters/customSvg",
    });
    return {
      ok: res.ok,
      contourCount: res.contourCount,
      minFeatureMm: res.minFeatureMm,
      minRecommendedMm: res.minRecommendedMm,
      fillRule: res.fillRule,
      report: res.report,
      issues: res.issues,
    };
  });

  app.get("/api/v1/public/fonts", async () => ({ items: listFontChoices() }));

  /** One page of the symbol library for the design window. */
  app.get("/api/v1/public/symbols", async (req, reply) => {
    limits.symbols.hit(req.clientIp);
    const { q, group, offset } = req.query as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 60) : "");
    reply.header("Cache-Control", "public, max-age=3600");
    return searchSymbols({ query: text(q), group: text(group), offset: Math.max(0, Math.floor(Number(text(offset))) || 0) });
  });

  /** A key tag by chance; the same seed and choices always give the same one. */
  app.get("/api/v1/public/keychain-tags/surprise", async (req) => {
    platform.policy.assert(req.actor, "project.write.own");
    limits.preview.hit(req.clientIp);
    const query = req.query as Record<string, unknown>;
    return compute.run("surprise", [readSurpriseSeed(query.seed), readSurpriseOptions(query)]);
  });

  /** Outlines of a text for the design window. */
  app.post("/api/v1/public/design/text", async (req, reply) => {
    platform.policy.assert(req.actor, "project.write.own");
    limits.design.hit(req.clientIp);
    const body = (req.body || {}) as { text?: unknown; fontId?: unknown };
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 60) : "";
    platform.safety.checkAndLog(req.actor, "public_preview", [text], { ip: req.clientIp });
    await getManifoldWasm();
    const outlines = text ? textOutlines(text, String(body.fontId ?? "")) : null;
    if (!outlines || outlines.missing.length > 0) {
      return reply.code(422).send({
        code: "DESIGN.TEXT_NOT_DRAWABLE",
        message: outlines ? `Diese Zeichen gibt es in keiner Schrift: ${outlines.missing.join(" ")}` : "Bitte gib einen Text ein.",
        requestId: req.requestId,
      });
    }
    return { loops: outlines.loops, ratio: outlines.ratio };
  });

  /** Outlines of an uploaded picture (already reduced to one bit per pixel in the browser) or SVG for the design window. */
  app.post("/api/v1/public/design/trace", { bodyLimit: MAX_SVG_PARSE_CHARS * 2 + 64 * 1024 }, async (req, reply) => {
    platform.policy.assert(req.actor, "project.write.own");
    limits.trace.hit(req.clientIp);
    const body = (req.body || {}) as { svg?: unknown; bits?: unknown; width?: unknown; height?: unknown };
    let traced: TracedOutline;
    if (typeof body.svg === "string") {
      traced = await compute.run("traceSvg", [body.svg]);
    } else if (typeof body.bits === "string" && body.bits.length <= Math.ceil((MAX_TRACE_SIDE * MAX_TRACE_SIDE) / 6) + 4) {
      const bits = new Uint8Array(Buffer.from(body.bits, "base64"));
      traced = await compute.run("tracePicture", [bits, Number(body.width), Number(body.height)]);
    } else {
      traced = { error: "Bitte wähle ein Bild oder eine SVG-Datei." };
    }
    if ("error" in traced) return reply.code(422).send({ code: "DESIGN.TRACE_FAILED", message: traced.error, requestId: req.requestId });
    return traced;
  });

  /** Joins, cuts, grows or rounds shapes for the design window. */
  app.post("/api/v1/public/design/combine", { bodyLimit: 1024 * 1024 }, async (req, reply) => {
    platform.policy.assert(req.actor, "project.write.own");
    limits.combine.hit(req.clientIp);
    const body = (req.body || {}) as { operation?: unknown; shapes?: unknown; amount?: unknown };
    const operation = OUTLINE_OPERATIONS.find((o) => o === body.operation);
    const shapes = parseOutlineShapes(body.shapes);
    if (!operation || !shapes) {
      return reply.code(422).send({ code: "DESIGN.SHAPES_INVALID", message: "Diese Formen lassen sich nicht bearbeiten.", requestId: req.requestId });
    }
    const amount = typeof body.amount === "number" && Number.isFinite(body.amount) ? Math.max(-50, Math.min(50, body.amount)) : 0;
    const combined = await compute.run("combine", [operation, shapes, amount]);
    if (!combined) {
      return reply.code(422).send({
        code: "DESIGN.SHAPES_TOO_INTRICATE",
        message: "Diese Formen haben zu viele Ecken oder Überschneidungen. Nimm weniger Formen auf einmal, einfachere Formen oder einen kleineren Abstand.",
        requestId: req.requestId,
      });
    }
    return { shapes: combined };
  });

  app.get("/api/v1/public/foundation", async () => ({
    printers: Object.values(PRINTER_PROFILES),
    materials: Object.values(MATERIAL_SPECS),
    connectors: listConnectorSpecs(),
    riskClasses: RISK_CLASS_NOTICES,
    icons: CURATED_VECTOR_ICONS.map(({ polygons: _polys, ...meta }) => meta),
    dinPictograms: DIN_PICTOGRAM_SPECS,
  }));

  app.post("/api/v1/public/collections/:slug/plotter", async (req, reply) => {
    platform.policy.assert(req.actor, "project.export.own");
    limits.export.hit(req.clientIp);
    const { slug } = req.params as { slug: string };
    const recipe = platform.catalog.getPublishedRecipeForPublicCustomizer(slug);
    if (!recipe) {
      return reply.code(404).send({
        code: "CORE.TEMPLATE_NOT_FOUND",
        message: "Öffentliche Vorlage nicht gefunden.",
        requestId: req.requestId,
      });
    }
    const body = (req.body || {}) as { format?: "svg" | "dxf"; parameters?: Record<string, unknown> };
    const format = body.format === "dxf" ? "dxf" : "svg";
    const mergedParams = body.parameters ? { ...recipe.parameters, ...body.parameters } : recipe.parameters;
    platform.safety.checkAndLog(
      req.actor,
      "public_export",
      extractUserTextFromParameters(mergedParams),
      { targetId: slug, ip: req.clientIp, logTrademark: false }
    );
    const geom = await platform.geometry.execute({
      revisionId: `public-plotter:${slug}`,
      purpose: "export",
      moduleId: recipe.moduleId,
      moduleVersion: recipe.moduleVersion,
      qualityProfile: "standard",
      parameters: mergedParams,
    });
    const content = format === "dxf" ? (geom.metadata?.plotterDxf as string | undefined) : (geom.metadata?.plotterSvg as string | undefined);
    if (!content) {
      return reply.code(400).send({
        code: "CRAFT.PLOTTER_NOT_AVAILABLE",
        message: "Für diese Vorlage ist kein 2D-Plotter-Export verfügbar.",
        requestId: req.requestId,
      });
    }
    reply.header("Content-Disposition", contentDisposition("attachment", `${exportFileBase(recipe.moduleId, mergedParams, recipe.title)}-Plotter.${format}`));
    reply.type(format === "dxf" ? "application/dxf" : "image/svg+xml; charset=utf-8");
    return reply.send(content);
  });

  // Public DSA Notice-and-Takedown endpoint (no login required — rights holders, clubs, citizens)
  app.post("/api/v1/public/takedown-reports", async (req, reply) => {
    const body = (req.body || {}) as Parameters<typeof platform.safety.submitPublicTakedownReport>[0];
    return reply.code(201).send(
      platform.safety.submitPublicTakedownReport(body, {
        ip: req.clientIp,
        actorUserId: req.actor.userId,
      })
    );
  });

  // === AUTH & IDENTITY ===
  app.get("/api/v1/auth/providers", async () => ({
    googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  }));

  // The privacy policy names exactly the external services that are switched on
  app.get("/api/v1/public/services", async () => ({
    googleLogin: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    cloudinary: Boolean(getCloudinaryConfig()),
    resend: Boolean(process.env.RESEND_API_KEY?.trim()) && !process.env.BREVO_API_KEY?.trim(),
  }));

  const resolvePublicOrigin = (req: FastifyRequest): string =>
    resolvePublicBaseUrl(req.headers, process.env.PUBLIC_APP_URL);

  const googleFetch = withTimeout(fetch, 10_000);

  app.get("/api/v1/auth/google", async (req, reply) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return reply.redirect("/auth/login?oauthError=google_not_configured");
    }
    const { returnTo, locale } = req.query as { returnTo?: string; locale?: string };
    const safeReturnTo = sanitizeInternalReturnTarget(returnTo) || "/app";
    const state = randomBytes(24).toString("hex");
    const cookiePayload = JSON.stringify({ state, returnTo: safeReturnTo, locale });
    reply.setCookie(OAUTH_STATE_COOKIE, cookiePayload, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/v1/auth/google",
      maxAge: 600,
    });
    const redirectUri = `${resolvePublicOrigin(req)}/api/v1/auth/google/callback`;
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("prompt", "select_account");
    return reply.redirect(authUrl.toString());
  });

  app.get("/api/v1/auth/google/callback", async (req, reply) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    reply.clearCookie(OAUTH_STATE_COOKIE, { path: "/api/v1/auth/google" });
    if (!clientId || !clientSecret) {
      return reply.redirect("/auth/login?oauthError=google_not_configured");
    }

    const { code, state, error } = req.query as { code?: string; state?: string; error?: string };
    if (error || !code || !state) {
      return reply.redirect("/auth/login?oauthError=google_cancelled");
    }

    let expectedState = "";
    let safeReturnTo = "/app";
    let locale: LocaleCode | undefined;
    try {
      const parsed = JSON.parse(req.cookies?.[OAUTH_STATE_COOKIE] || "{}") as { state?: string; returnTo?: string; locale?: LocaleCode };
      expectedState = String(parsed.state || "");
      safeReturnTo = sanitizeInternalReturnTarget(parsed.returnTo) || "/app";
      locale = SUPPORTED_LOCALES.find((known) => known === parsed.locale);
    } catch {
      return reply.redirect("/auth/login?oauthError=invalid_state");
    }

    const a = Buffer.from(state, "utf8");
    const b = Buffer.from(expectedState, "utf8");
    if (!expectedState || a.length !== b.length || !timingSafeEqual(a, b)) {
      return reply.redirect("/auth/login?oauthError=invalid_state");
    }

    try {
      const redirectUri = `${resolvePublicOrigin(req)}/api/v1/auth/google/callback`;
      const tokenRes = await googleFetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      if (!tokenRes.ok) {
        return reply.redirect("/auth/login?oauthError=token_exchange_failed");
      }
      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      if (!tokenJson.access_token) {
        return reply.redirect("/auth/login?oauthError=token_exchange_failed");
      }

      const userRes = await googleFetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (!userRes.ok) {
        return reply.redirect("/auth/login?oauthError=userinfo_failed");
      }
      const profile = (await userRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
      };
      if (!profile.sub || !profile.email || !profile.email_verified) {
        return reply.redirect("/auth/login?oauthError=email_unverified");
      }

      const session = platform.identity.loginOrRegisterWithGoogle({
        email: profile.email,
        displayName: profile.name || profile.email.split("@")[0] || "Mitglied",
        googleSub: profile.sub,
        locale,
        userAgent: String(req.headers["user-agent"] || ""),
      });

      reply.setCookie(SESSION_COOKIE, session.sessionToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 7 * 24 * 3600,
      });
      return reply.redirect(safeReturnTo);
    } catch (err) {
      if (!describeError(err).expected) logUnexpectedError(`Google-Anmeldung (requestId ${req.requestId})`, err);
      return reply.redirect("/auth/login?oauthError=oauth_failed");
    }
  });

  app.post("/api/v1/auth/bootstrap-admin", async (req) => {
    const body = req.body as { email: string; password: string; displayName: string; bootstrapToken: string };
    const expected = process.env.FORGE_ADMIN_BOOTSTRAP_TOKEN || "";
    return platform.identity.bootstrapInitialAdmin({ ...body, expectedBootstrapToken: expected });
  });

  app.post("/api/v1/auth/register", async (req, reply) => {
    const body = req.body as { email: string; password: string; displayName: string; locale?: LocaleCode };
    limits.account.hit(req.clientIp);
    return reply.code(201).send(platform.identity.registerPublic(body));
  });

  app.post("/api/v1/auth/verify-email", async (req) => {
    const body = req.body as { token: string };
    return platform.identity.verifyEmail(body.token);
  });

  app.post("/api/v1/auth/resend-verification", async (req) => {
    const body = req.body as { email: string };
    limits.account.hit(req.clientIp);
    return platform.identity.resendVerification(body.email);
  });

  app.post("/api/v1/auth/login", async (req, reply) => {
    const body = req.body as { email: string; password: string; totpCode?: string; recoveryCode?: string; returnTo?: string };
    limits.login.hit(req.clientIp);
    const session = platform.identity.login({
      ip: req.clientIp,
      email: body.email,
      password: body.password,
      totpCode: body.totpCode,
      recoveryCode: body.recoveryCode,
      userAgent: String(req.headers["user-agent"] || ""),
    });
    reply.setCookie(SESSION_COOKIE, session.sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 7 * 24 * 3600,
    });
    const safeReturnTo = sanitizeInternalReturnTarget(body.returnTo);
    return {
      user: session.user,
      csrfToken: session.csrfToken,
      returnTo: safeReturnTo,
    };
  });

  app.post("/api/v1/auth/logout", async (req, reply) => {
    if (req.actor.userId && req.sessionId) {
      platform.identity.revokeSession(req.actor.userId, req.sessionId);
    }
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/api/v1/auth/me", async (req) => {
    if (!req.actor.userId) {
      return { authenticated: false, role: "guest", capabilities: platform.policy.listCapabilities(GUEST_ACTOR) };
    }
    const row = platform.db.db
      .prepare("SELECT id, email, display_name, role, account_state, locale, theme, mfa_enabled, profile_bio, avatar_url FROM users WHERE id = ?")
      .get(req.actor.userId) as Record<string, unknown> | undefined;
    if (!row) return { authenticated: false, role: "guest", capabilities: ["public.browse"] };
    return {
      authenticated: true,
      csrfToken: req.csrfToken,
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        role: row.role,
        accountState: row.account_state,
        locale: row.locale,
        theme: row.theme,
        mfaEnabled: Boolean(row.mfa_enabled),
        mfaVerified: req.actor.mfaVerified,
        bio: row.profile_bio,
        avatarUrl: String(row.avatar_url || ""),
        deletionScheduledFor: platform.identity.getDeletionSchedule(String(row.id)).deletionScheduledFor,
      },
      capabilities: platform.policy.listCapabilities(req.actor),
    };
  });

  app.get("/api/v1/auth/sessions", async (req) => {
    platform.policy.assert(req.actor, "account.manage.own");
    return { currentSessionId: req.sessionId, sessions: platform.identity.listSessions(req.actor.userId!) };
  });

  app.delete("/api/v1/auth/sessions/:sessionId", async (req) => {
    platform.policy.assert(req.actor, "account.manage.own");
    const { sessionId } = req.params as { sessionId: string };
    platform.identity.revokeSession(req.actor.userId!, sessionId);
    return { ok: true };
  });

  app.post("/api/v1/auth/password/reset-request", async (req) => {
    const body = req.body as { email: string };
    limits.account.hit(req.clientIp);
    return platform.identity.requestPasswordReset(body.email);
  });

  app.post("/api/v1/auth/password/reset-confirm", async (req) => {
    const body = req.body as { token: string; newPassword: string };
    return platform.identity.confirmPasswordReset(body.token, body.newPassword);
  });

  app.post("/api/v1/auth/mfa/enroll", async (req) => {
    platform.policy.assert(req.actor, "account.manage.own");
    return platform.identity.enrollMfa(req.actor.userId!, req.sessionId!);
  });

  app.post("/api/v1/auth/mfa/verify", async (req) => {
    platform.policy.assert(req.actor, "account.manage.own");
    const body = req.body as { code: string };
    return platform.identity.verifyAndActivateMfa(req.actor.userId!, req.sessionId!, body.code, req.clientIp);
  });

  app.patch("/api/v1/auth/preferences", async (req) => {
    platform.policy.assert(req.actor, "account.manage.own");
    const body = req.body as { displayName?: string; locale?: LocaleCode; theme?: ThemeMode; bio?: string };
    return platform.identity.updatePreferences(req.actor.userId!, body);
  });

  // === PROJECTS, REVISIONS, GEOMETRY & EXPORTS ===
  app.get("/api/v1/projects", async (req) => {
    const q = req.query as { query?: string; moduleId?: string; folder?: string; tag?: string; favorite?: string };
    return {
      items: platform.projects.listOwn(req.actor, {
        query: q.query,
        moduleId: q.moduleId,
        folder: q.folder,
        tag: q.tag,
        favorite: q.favorite === "true",
      }),
    };
  });

  app.post("/api/v1/projects", async (req, reply) => {
    const body = req.body as Parameters<typeof platform.projects.create>[1];
    return reply.code(201).send(platform.projects.create(req.actor, body));
  });

  app.post("/api/v1/projects/from-public/:slug", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    // Optional: the values a visitor already changed in the guest editor before signing in.
    const { parameters } = (req.body ?? {}) as { parameters?: unknown };
    if (parameters !== undefined && (typeof parameters !== "object" || parameters === null || Array.isArray(parameters))) {
      return reply.code(400).send({ code: "CORE.VALIDATION_FAILED", message: "Die Werte der Anpassung sind ungültig.", requestId: req.requestId });
    }
    return reply
      .code(201)
      .send(platform.catalog.copyPublicTemplateForMember(req.actor, slug, platform.projects, parameters as Record<string, unknown> | undefined));
  });

  /** Project files of the Keychain Forge (".forge.json") become a project here. */
  app.post("/api/v1/projects/import-keychain-forge", { bodyLimit: 2 * MAX_FORGE_FILE_BYTES }, async (req, reply) => {
    // Only members open files, and only a few at a time: reading them can take a while
    if (!req.actor.userId) {
      return reply.code(401).send({ code: "CORE.AUTH_REQUIRED", message: "Anmeldung erforderlich.", requestId: req.requestId });
    }
    limits.forgeFile.hit(req.actor.userId);
    const { text } = (req.body ?? {}) as { text?: unknown };
    if (typeof text !== "string" || !text.trim()) {
      return reply.code(400).send({ code: "CORE.VALIDATION_FAILED", message: "Bitte wähle eine Projektdatei aus.", requestId: req.requestId });
    }
    const read = await compute.run("forgeFile", [text]);
    if ("error" in read) return reply.code(422).send({ code: "PROJECT.FORGE_FILE_INVALID", message: read.error, requestId: req.requestId });
    const file = read.file;
    const created = platform.projects.create(req.actor, { title: file.title, moduleId: file.moduleId, parameters: file.parameters });
    return reply.code(201).send({ ...created, notes: file.notes, ...(file.seriesCsv ? { seriesCsv: file.seriesCsv } : {}) });
  });

  app.post("/api/v1/projects/import", async (req, reply) => {
    return reply.code(201).send(platform.projects.importTransferPackage(req.actor, req.body));
  });

  app.get("/api/v1/projects/:projectId", async (req) => {
    const { projectId } = req.params as { projectId: string };
    const { shareCode, revisionId } = req.query as { shareCode?: string; revisionId?: string };
    return { project: platform.projects.openProject(req.actor, projectId, { shareCode, revisionId }) };
  });

  app.patch("/api/v1/projects/:projectId", async (req) => {
    const { projectId } = req.params as { projectId: string };
    return platform.projects.updateMeta(req.actor, projectId, req.body as Record<string, unknown>);
  });

  app.get("/api/v1/projects/:projectId/deletion-preview", async (req) => {
    const { projectId } = req.params as { projectId: string };
    return platform.deletion.previewProject(req.actor, projectId);
  });

  app.delete("/api/v1/projects/:projectId", async (req) => {
    const { projectId } = req.params as { projectId: string };
    return platform.deletion.deleteProject(req.actor, projectId);
  });

  app.post("/api/v1/projects/:projectId/revisions", async (req, reply) => {
    const { projectId } = req.params as { projectId: string };
    return reply.code(201).send(platform.projects.saveRevision(req.actor, projectId, req.body as Parameters<typeof platform.projects.saveRevision>[2]));
  });

  app.post("/api/v1/projects/:projectId/restore/:revisionId", async (req, reply) => {
    const { projectId, revisionId } = req.params as { projectId: string; revisionId: string };
    return reply.code(201).send(platform.projects.restoreRevision(req.actor, projectId, revisionId));
  });

  app.post("/api/v1/projects/:projectId/geometry/preview", async (req) => {
    limits.preview.hit(memberKey(req));
    const { projectId } = req.params as { projectId: string };
    const body = (req.body || {}) as {
      parameters?: Record<string, unknown>;
      revisionId?: string;
      shareCode?: string;
      qualityProfile?: "preview" | "standard";
    };
    const proj = platform.projects.openProject(req.actor, projectId, { shareCode: body.shareCode });
    const rev = platform.projects.getAccessibleRevision(proj, body.revisionId);
    const paramsToUse = body.parameters ?? rev.parameters;
    const safety = platform.safety.checkAndLog(
      req.actor,
      "project_save",
      extractUserTextFromParameters(paramsToUse),
      { targetId: projectId, ip: req.clientIp, logTrademark: false }
    );
    const geom = await platform.geometry.execute({
      revisionId: rev.revisionId,
      actorUserId: req.actor.userId ?? undefined,
      purpose: "preview",
      moduleId: rev.moduleId,
      moduleVersion: rev.moduleVersion,
      qualityProfile: body.qualityProfile ?? "preview",
      parameters: paramsToUse,
    });
    if (safety.issues.length > 0) {
      return { ...geom, issues: [...safety.issues, ...geom.issues] };
    }
    return geom;
  });

  app.post("/api/v1/projects/:projectId/exports", async (req, reply) => {
    limits.export.hit(memberKey(req));
    const { projectId } = req.params as { projectId: string };
    const body = req.body as Omit<Parameters<typeof platform.exports.createAndRunExport>[1], "projectId">;
    return reply.code(201).send(await platform.exports.createAndRunExport(req.actor, { ...body, projectId }));
  });

  app.post("/api/v1/projects/:projectId/shares", async (req, reply) => {
    const { projectId } = req.params as { projectId: string };
    return reply.code(201).send(platform.projects.createShare(req.actor, projectId, (req.body || {}) as Record<string, unknown>));
  });

  app.get("/api/v1/shares/own", async (req) => ({
    items: platform.projects.listOwnShares(req.actor),
  }));

  app.delete("/api/v1/shares/:shareId", async (req) => {
    const { shareId } = req.params as { shareId: string };
    return platform.projects.revokeShare(req.actor, shareId);
  });

  app.get("/api/v1/exports", async (req) => ({ items: platform.exports.listOwn(req.actor) }));

  app.post("/api/v1/exports/:jobId/cancel", async (req) => {
    const { jobId } = req.params as { jobId: string };
    return platform.exports.cancelJob(req.actor, jobId);
  });

  app.get("/api/v1/exports/:jobId/download", async (req, reply) => {
    const { jobId } = req.params as { jobId: string };
    const file = platform.exports.downloadExport(req.actor, jobId);
    reply.header("Content-Disposition", contentDisposition("attachment", file.filename));
    reply.header("X-Content-SHA256", file.sha256);
    reply.type("application/octet-stream");
    return reply.send(Buffer.from(file.bytes));
  });

  // === EXTERNAL IMAGE UPLOAD (Cloudinary Free 25 GB primary, external Supabase Storage fallback) ===
  const getCloudinaryConfig = (): CloudinaryConfig | null => {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
    const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
    return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
  };

  platform.accounts.deleteExternalImage = async (url) => {
    const cfg = getCloudinaryConfig();
    if (cfg) await deleteCloudinaryImage(url, cfg);
  };

  app.get("/api/v1/media/status", async () => {
    const hasCloudinary = Boolean(getCloudinaryConfig());
    return {
      provider: hasCloudinary ? "cloudinary" : "supabase_storage",
      maxKb: 600,
    };
  });

  app.post("/api/v1/media/upload", async (req, reply) => {
    platform.policy.assert(req.actor, "account.manage.own");
    limits.upload.hit(memberKey(req));
    const q = req.query as { purpose?: string };
    const purpose = q.purpose === "avatar" ? "avatar" : "community_photo";
    const file = await req.file();
    if (!file) throw new Error("CORE.MEDIA_INVALID: Keine Bilddatei im Upload enthalten.");
    const buf = await file.toBuffer();
    const result = await uploadExternalImage({
      bytes: new Uint8Array(buf),
      purpose,
      userId: req.actor.userId!,
      store: platform.store,
      cloudinary: getCloudinaryConfig(),
    });
    platform.db.db
      .prepare("INSERT OR IGNORE INTO media_uploads (url, owner_id, purpose, created_at) VALUES (?, ?, ?, ?)")
      .run(result.url, req.actor.userId!, purpose, new Date().toISOString());
    if (purpose === "avatar") {
      const { avatar_url: previous } = platform.db.db.prepare("SELECT avatar_url FROM users WHERE id = ?").get(req.actor.userId!) as {
        avatar_url: string;
      };
      platform.db.db
        .prepare("UPDATE users SET avatar_url = ?, updated_at = ? WHERE id = ?")
        .run(result.url, new Date().toISOString(), req.actor.userId!);
      if (previous !== result.url) await platform.deletion.discardImage(req.actor.userId!, previous);
    }
    return reply.code(201).send(result);
  });

  app.get("/api/v1/media/public/:file", async (req, reply) => {
    const { file } = req.params as { file: string };
    const match = file.match(/^([a-zA-Z0-9-]+)\.(webp|png|jpg)$/);
    if (!match) {
      return reply.code(400).send({ code: "CORE.MEDIA_INVALID", message: "Ungültiger Bildpfad." });
    }
    const [, keyId, ext] = match;
    const bytes = platform.store.get(`public-media/${keyId}`);
    if (!bytes) {
      return reply.code(404).send({ code: "CORE.MEDIA_NOT_FOUND", message: "Bild nicht gefunden." });
    }
    const ct = ext === "webp" ? "image/webp" : ext === "png" ? "image/png" : "image/jpeg";
    reply.header("Cache-Control", "public, max-age=604800, immutable");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.type(ct);
    return reply.send(Buffer.from(bytes));
  });

  // === ASSETS, REFERENCE OBJECTS, PROFILES, FIT TESTS, BATCHES, JOURNAL ===
  app.get("/api/v1/assets", async (req) => ({ items: platform.assets.listOwn(req.actor) }));
  app.get("/api/v1/assets/usage", async (req) => ({ items: platform.deletion.listFiles(req.actor) }));
  app.delete("/api/v1/assets/:assetId", async (req) => {
    const { assetId } = req.params as { assetId: string };
    return platform.deletion.deleteFile(req.actor, assetId);
  });
  app.post("/api/v1/assets", async (req, reply) => {
    platform.policy.assert(req.actor, "library.manage.own");
    limits.upload.hit(memberKey(req));
    const file = await req.file();
    if (!file) throw new Error("CORE.ASSET_MISSING: Keine Datei im Upload enthalten.");
    const buf = await file.toBuffer();
    const fieldVal = (file.fields as Record<string, { value?: string } | undefined> | undefined)?.rightsConfirmed?.value;
    const rightsConfirmed =
      String(req.headers["x-rights-confirmed"] || "").toLowerCase() === "true" ||
      String(fieldVal || "").toLowerCase() === "true";
    return reply.code(201).send(
      platform.assets.upload(req.actor, {
        bytes: new Uint8Array(buf),
        originalFilename: file.filename,
        declaredMediaType: file.mimetype,
        rightsConfirmed,
        requireRightsConfirmation: true,
        ip: req.clientIp,
      })
    );
  });

  app.get("/api/v1/assets/:assetId/content", async (req, reply) => {
    const { assetId } = req.params as { assetId: string };
    const asset = platform.assets.readAuthorizedBytes(req.actor, assetId);
    reply.header("Content-Disposition", contentDisposition("inline", asset.filename));
    // Opened on its own, an uploaded drawing is a page of this site. It may show itself, but run and load nothing.
    reply.header("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.type(asset.mediaType);
    return reply.send(Buffer.from(asset.bytes));
  });

  app.get("/api/v1/objects", async (req) => ({ items: platform.referenceObjects.listOwn(req.actor) }));
  app.post("/api/v1/objects", async (req, reply) => {
    return reply.code(201).send(platform.referenceObjects.create(req.actor, req.body as Parameters<typeof platform.referenceObjects.create>[1]));
  });
  app.post("/api/v1/objects/:objectId/revisions", async (req, reply) => {
    const { objectId } = req.params as { objectId: string };
    return reply.code(201).send(
      platform.referenceObjects.createRevision(req.actor, objectId, req.body as Parameters<typeof platform.referenceObjects.createRevision>[2])
    );
  });

  app.get("/api/v1/print-profiles", async (req) => ({ items: platform.printProfiles.listAvailable(req.actor) }));
  app.post("/api/v1/print-profiles", async (req, reply) => {
    return reply.code(201).send(platform.printProfiles.create(req.actor, req.body as Parameters<typeof platform.printProfiles.create>[1]));
  });

  app.post("/api/v1/fit-tests", async (req, reply) => {
    limits.preview.hit(memberKey(req));
    return reply.code(201).send(await platform.fitTests.create(req.actor, req.body as Parameters<typeof platform.fitTests.create>[1]));
  });
  app.post("/api/v1/fit-tests/:fitTestId/result", async (req) => {
    const { fitTestId } = req.params as { fitTestId: string };
    return platform.fitTests.recordPrintedResult(req.actor, fitTestId, req.body as Parameters<typeof platform.fitTests.recordPrintedResult>[2]);
  });
  app.post("/api/v1/fit-tests/:fitTestId/apply", async (req) => {
    const { fitTestId } = req.params as { fitTestId: string };
    const { variantId } = req.body as { variantId: string };
    return platform.fitTests.applyVariantAsNewRevision(req.actor, fitTestId, variantId);
  });

  app.post("/api/v1/batches", async (req, reply) => {
    return reply.code(201).send(await platform.batches.runBatch(req.actor, req.body as Parameters<typeof platform.batches.runBatch>[1]));
  });

  app.get("/api/v1/batches/:batchId/download", async (req, reply) => {
    const { batchId } = req.params as { batchId: string };
    const dl = platform.batches.downloadBatch(req.actor, batchId);
    reply.header("Content-Disposition", contentDisposition("attachment", dl.filename));
    reply.type("application/zip");
    return reply.send(Buffer.from(dl.bytes));
  });

  // === LABELS MODULE ENDPOINTS (Authenticated /api/v1 ONLY — never accessible to guests) ===
  app.get("/api/v1/labels/fonts", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return {
      items: listCuratedFonts().map(({ filePath: _fp, ...meta }) => meta),
    };
  });

  app.get("/api/v1/labels/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_LABEL_TEMPLATES);
  });

  app.get("/api/v1/swap-tags/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_SWAP_TAG_TEMPLATES);
  });

  app.get("/api/v1/stamp-craft/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_CRAFT_TEMPLATES);
  });

  app.get("/api/v1/hinge-box/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_HINGE_BOX_TEMPLATES);
  });

  app.get("/api/v1/brick-builder/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_BRICK_TEMPLATES);
  });

  app.get("/api/v1/gadgets-3d/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_GADGET_TEMPLATES);
  });

  app.get("/api/v1/tabletop-games/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_GAME_TEMPLATES);
  });

  app.get("/api/v1/keychain-tags/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_KEYCHAIN_TEMPLATES);
  });

  app.get("/api/v1/din-signs/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_DIN_SIGN_TEMPLATES);
  });

  app.get("/api/v1/organizer-systems/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_ORGANIZER_TEMPLATES);
  });

  app.post("/api/v1/labels/svg-report", async (req) => {
    platform.policy.assert(req.actor, "library.manage.own");
    const body = (req.body ?? {}) as { assetId?: string | null; svgText?: string | null };
    let svgText = body.svgText ?? "";
    if (body.assetId) {
      const asset = platform.assets.readAuthorizedBytes(req.actor, body.assetId);
      svgText = new TextDecoder("utf-8").decode(asset.bytes);
    }
    const { polygons: _polys, ...report } = parseSafeSvgGeometry(svgText);
    return { report };
  });

  app.post("/api/v1/labels/batches/csv-preview", async (req) => {
    platform.policy.assert(req.actor, "batches.manage.own");
    const body = req.body as {
      projectId: string;
      baseRevisionId?: string;
      csvText: string;
      mapping: CsvBatchMapping;
      format?: "stl" | "3mf";
      manualOverrides?: CsvManualOverride[];
      rowKeyColumn?: string;
    };
    const proj = platform.projects.openProject(req.actor, body.projectId);
    const rev = platform.projects.getAccessibleRevision(proj, body.baseRevisionId);
    return previewLabelsCsvBatch({
      baseParameters: rev.parameters as unknown as LabelParameters,
      csvText: body.csvText,
      mapping: body.mapping,
      format: body.format,
      manualOverrides: body.manualOverrides,
      rowKeyColumn: body.rowKeyColumn,
    });
  });

  app.post("/api/v1/labels/batches/csv-run", async (req, reply) => {
    platform.policy.assert(req.actor, "batches.manage.own");
    const body = req.body as Parameters<typeof runLabelsCsvBatch>[2];
    return reply.code(201).send(await runLabelsCsvBatch(platform, req.actor, body));
  });

  app.post("/api/v1/projects/:id/csv-batch/preview", async (req, reply) => {
    platform.policy.assert(req.actor, "batches.manage.own");
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as {
      baseRevisionId?: string;
      csvText: string;
      format?: "stl" | "3mf";
      mapping?: Record<string, string>;
    };
    const proj = platform.projects.openProject(req.actor, id);
    const rev = platform.projects.getAccessibleRevision(proj, body.baseRevisionId);
    if (!isCsvBatchModule(rev.moduleId)) {
      return reply.code(400).send({
        code: "CORE.BATCH_MODULE_UNSUPPORTED",
        message: "CSV-Serien gibt es für Beschriftungen, Schilder, Organizer-Clips und Schlüsselanhänger.",
        requestId: req.requestId,
      });
    }
    const preview = previewGenericCsvBatch({
      moduleId: rev.moduleId,
      baseParameters: rev.parameters,
      csvText: String(body.csvText ?? ""),
      format: body.format === "3mf" ? "3mf" : "stl",
      mapping: body.mapping,
    });
    // A whole key tag per line would make the answer many megabytes large
    return { ...preview, rows: preview.rows.map(({ parameters: _p, ...row }) => row) };
  });

  app.post("/api/v1/projects/:id/csv-batch/run", async (req, reply) => {
    platform.policy.assert(req.actor, "batches.manage.own");
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as {
      baseRevisionId?: string;
      title?: string;
      format?: "stl" | "3mf";
      csvText: string;
      mapping?: Record<string, string>;
      plates?: boolean;
    };
    return reply.code(201).send(
      await runGenericCsvBatch(platform, req.actor, {
        projectId: id,
        baseRevisionId: body.baseRevisionId,
        title: String(body.title || "CSV-Serie").trim().slice(0, 64),
        format: body.format === "3mf" ? "3mf" : "stl",
        csvText: String(body.csvText ?? ""),
        mapping: body.mapping,
        plates: body.plates === true,
      })
    );
  });

  app.get("/api/v1/moderation/checklist/:moduleId", async (req) => {
    platform.policy.assert(req.actor, "moderation.access");
    const { moduleId } = req.params as { moduleId: string };
    const impl = platform.registry.get(moduleId);
    return { moduleId, items: impl?.moderationChecklist ?? [] };
  });

  // === SPARE-PARTS MODULE ENDPOINTS (Authenticated /api/v1 ONLY — never accessible to guests) ===
  app.get("/api/v1/spare-parts/templates", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return withThumbnails(CURATED_SPARE_PART_TEMPLATES);
  });

  app.get("/api/v1/spare-parts/measurement-schemas", async (req) => {
    platform.policy.assert(req.actor, "project.read.own");
    return { items: SPARE_MEASUREMENT_SCHEMAS };
  });

  app.get("/api/v1/journal", async (req) => ({ items: platform.journal.listOwn(req.actor) }));
  app.post("/api/v1/journal", async (req, reply) => {
    return reply.code(201).send(platform.journal.addEntry(req.actor, req.body as Parameters<typeof platform.journal.addEntry>[1]));
  });

  // === COMMUNITY, MEMBER PROFILES, FOLLOWS, MAKES, NOTIFICATIONS, SUPPORT ===
  app.get("/api/v1/members/:userId/profile", async (req) => {
    const { userId } = req.params as { userId: string };
    return platform.community.getMemberProfile(req.actor, userId, platform.catalog);
  });
  app.get("/api/v1/community/makers", async (req) => {
    const q = (req.query || {}) as { limit?: string };
    return { items: platform.community.listTopMakers(req.actor, Number(q.limit) || 12) };
  });
  app.post("/api/v1/community/makers/:userId/follow", async (req) => {
    const { userId } = req.params as { userId: string };
    return platform.community.toggleFollowMaker(req.actor, userId);
  });
  app.get("/api/v1/community/makes", async (req) => {
    const q = (req.query || {}) as {
      targetType?: "catalog_model" | "community_post";
      targetId?: string;
      authorId?: string;
      material?: string;
      fitRating?: string;
      limit?: string;
    };
    return platform.community.listMakes(req.actor, platform.catalog, {
      targetType: q.targetType === "community_post" ? "community_post" : q.targetType === "catalog_model" ? "catalog_model" : undefined,
      targetId: q.targetId,
      authorId: q.authorId,
      material: q.material,
      fitRating: q.fitRating,
      limit: Number(q.limit) || 40,
    });
  });
  app.post("/api/v1/community/makes", async (req, reply) => {
    const body = (req.body || {}) as Parameters<typeof platform.community.createMake>[2];
    return reply.code(201).send(platform.community.createMake(req.actor, platform.catalog, body));
  });
  app.delete("/api/v1/community/makes/:makeId", async (req) => {
    const { makeId } = req.params as { makeId: string };
    const { photo, ...result } = platform.community.deleteMake(req.actor, makeId);
    await platform.deletion.discardImage(photo.ownerId, photo.url);
    return result;
  });
  app.get("/api/v1/community/posts", async (req) => {
    const q = (req.query || {}) as { sort?: string; category?: string; moduleId?: string; q?: string };
    const sort =
      q.sort === "for_you" ||
      q.sort === "top" ||
      q.sort === "recommended" ||
      q.sort === "newest" ||
      q.sort === "following" ||
      q.sort === "most_printed"
        ? q.sort
        : "newest";
    return {
      items: platform.community.listPublishedPosts(req.actor, {
        sort,
        category: q.category,
        moduleId: q.moduleId,
        q: q.q,
      }),
    };
  });

  // Saved items / Bookmarks (individual catalog models, community models, OR entire user collections)
  app.get("/api/v1/community/saved", async (req) => platform.community.listSavedItems(req.actor, platform.catalog));
  app.post("/api/v1/community/saved/toggle", async (req) => {
    const body = req.body as { itemType: "catalog_model" | "community_post" | "user_collection"; targetId: string };
    return platform.community.toggleSaveItem(req.actor, body.itemType, body.targetId);
  });

  // User-created & published Collections (browse, create, manage items, like, save whole or single items)
  app.get("/api/v1/community/collections", async (req) => {
    const q = (req.query || {}) as { scope?: string; sort?: string; category?: string; q?: string };
    const scope = q.scope === "own" || q.scope === "saved" || q.scope === "following" ? q.scope : "all";
    const sort =
      q.sort === "for_you" || q.sort === "top" || q.sort === "recommended" || q.sort === "newest" ? q.sort : "newest";
    return {
      items: platform.community.listUserCollections(
        req.actor,
        { scope, sort, category: q.category, q: q.q },
        platform.catalog
      ),
    };
  });
  app.get("/api/v1/community/collections/:collectionId", async (req) => {
    const { collectionId } = req.params as { collectionId: string };
    return { collection: platform.community.getUserCollectionDetail(req.actor, collectionId, platform.catalog) };
  });
  app.post("/api/v1/community/collections", async (req, reply) => {
    const body = (req.body || {}) as Parameters<typeof platform.community.createUserCollection>[1];
    return reply.code(201).send(
      platform.community.createUserCollection(req.actor, {
        ...body,
        requireRightsConfirmation: true,
      })
    );
  });
  app.patch("/api/v1/community/collections/:collectionId", async (req) => {
    const { collectionId } = req.params as { collectionId: string };
    const body = (req.body || {}) as Parameters<typeof platform.community.updateUserCollection>[2];
    return platform.community.updateUserCollection(req.actor, collectionId, {
      ...body,
      requireRightsConfirmation: true,
    });
  });
  app.delete("/api/v1/community/collections/:collectionId", async (req) => {
    const { collectionId } = req.params as { collectionId: string };
    return platform.community.deleteUserCollection(req.actor, collectionId);
  });
  app.post("/api/v1/community/collections/:collectionId/items", async (req, reply) => {
    const { collectionId } = req.params as { collectionId: string };
    return reply.code(201).send(
      platform.community.addItemToUserCollection(
        req.actor,
        collectionId,
        req.body as Parameters<typeof platform.community.addItemToUserCollection>[2]
      )
    );
  });
  app.delete("/api/v1/community/collections/:collectionId/items", async (req) => {
    const { collectionId } = req.params as { collectionId: string };
    return platform.community.removeItemFromUserCollection(
      req.actor,
      collectionId,
      req.body as Parameters<typeof platform.community.removeItemFromUserCollection>[2]
    );
  });
  app.post("/api/v1/community/collections/:collectionId/like", async (req) => {
    const { collectionId } = req.params as { collectionId: string };
    return platform.community.toggleUserCollectionLike(req.actor, collectionId);
  });
  app.get("/api/v1/community/submissions/own", async (req) => ({
    items: platform.community.listOwnSubmissions(req.actor),
  }));
  app.post("/api/v1/community/submissions", async (req, reply) => {
    const body = (req.body || {}) as Parameters<typeof platform.community.submitProject>[1];
    return reply.code(201).send(
      platform.community.submitProject(req.actor, {
        ...body,
        requireRightsConfirmation: true,
      })
    );
  });
  app.post("/api/v1/community/submissions/:submissionId/withdraw", async (req) => {
    const { submissionId } = req.params as { submissionId: string };
    return platform.community.withdrawSubmission(req.actor, submissionId);
  });
  app.post("/api/v1/community/posts/:postId/remix", async (req, reply) => {
    const { postId } = req.params as { postId: string };
    return reply.code(201).send(platform.community.remixPost(req.actor, postId));
  });
  app.get("/api/v1/community/posts/:postId", async (req) => {
    const { postId } = req.params as { postId: string };
    return { post: platform.community.getPublishedPost(req.actor, postId) };
  });
  app.get("/api/v1/community/posts/:postId/comments", async (req) => {
    const { postId } = req.params as { postId: string };
    const { cursor } = (req.query || {}) as { cursor?: string };
    return platform.community.listComments(req.actor, postId, cursor ? String(cursor) : undefined);
  });
  app.delete("/api/v1/community/comments/:commentId", async (req) => {
    const { commentId } = req.params as { commentId: string };
    return platform.community.deleteComment(req.actor, commentId);
  });
  app.post("/api/v1/community/posts/:postId/comments", async (req, reply) => {
    const { postId } = req.params as { postId: string };
    const { body } = req.body as { body: string };
    platform.policy.assert(req.actor, "community.comment");
    limits.comment.hit(memberKey(req));
    return reply.code(201).send(platform.community.addComment(req.actor, postId, body));
  });
  app.post("/api/v1/community/posts/:postId/reactions", async (req) => {
    const { postId } = req.params as { postId: string };
    return platform.community.toggleReaction(req.actor, postId);
  });
  app.post("/api/v1/community/reports", async (req, reply) => {
    platform.policy.assert(req.actor, "community.report");
    limits.report.hit(memberKey(req));
    return reply.code(201).send(platform.community.reportContent(req.actor, req.body as Parameters<typeof platform.community.reportContent>[1], platform.catalog));
  });
  app.post("/api/v1/community/appeals", async (req, reply) => {
    const { decisionId, reason } = req.body as { decisionId: string; reason: string };
    return reply.code(201).send(platform.moderation.fileAppeal(req.actor, decisionId, reason));
  });

  app.get("/api/v1/community/decisions/own", async (req) => platform.moderation.listOwnDecisions(req.actor));

  app.get("/api/v1/notifications", async (req) => ({ items: platform.notifications.listOwn(req.actor), ...platform.notifications.countUnread(req.actor) }));
  app.get("/api/v1/notifications/unread", async (req) => platform.notifications.countUnread(req.actor));
  app.post("/api/v1/notifications/read-all", async (req) => {
    const { upTo } = (req.body ?? {}) as { upTo?: string | null };
    return platform.notifications.markAllRead(req.actor, upTo);
  });
  app.post("/api/v1/notifications/:id/read", async (req) => {
    const { id } = req.params as { id: string };
    return platform.notifications.markRead(req.actor, id);
  });

  app.get("/api/v1/support/tickets", async (req) => ({ items: platform.support.listOwnTickets(req.actor) }));
  app.post("/api/v1/support/tickets/:ticketId/messages", async (req, reply) => {
    const { ticketId } = req.params as { ticketId: string };
    platform.policy.assert(req.actor, "support.contact");
    limits.support.hit(memberKey(req));
    return reply.code(201).send(platform.support.replyAsMember(req.actor, ticketId, (req.body as { body: string }).body));
  });
  app.post("/api/v1/support/tickets", async (req, reply) => {
    platform.policy.assert(req.actor, "support.contact");
    limits.support.hit(memberKey(req));
    return reply.code(201).send(platform.support.createTicket(req.actor, req.body as Parameters<typeof platform.support.createTicket>[1]));
  });

  // === MODERATION (Requires moderator/admin + MFA) ===
  app.get("/api/v1/moderation/queue", async (req) => ({
    items: platform.moderation.listQueue(req.actor, req.query as Record<string, string>),
  }));
  app.get("/api/v1/moderation/cases/:caseId", async (req) => {
    const { caseId } = req.params as { caseId: string };
    return platform.moderation.getCase(req.actor, caseId);
  });
  app.post("/api/v1/moderation/cases/:caseId/preview", async (req) => {
    const { caseId } = req.params as { caseId: string };
    const model = platform.moderation.getCaseModel(req.actor, caseId);
    limits.preview.hit(memberKey(req));
    return platform.geometry.execute({
      revisionId: `case:${caseId}`,
      actorUserId: model.authorId,
      purpose: "preview",
      moduleId: model.moduleId,
      moduleVersion: model.moduleVersion,
      qualityProfile: "preview",
      parameters: model.parameters,
      referenceSnapshots: model.referenceObjectSnapshots,
    });
  });
  app.post("/api/v1/moderation/cases/:caseId/claim", async (req) => {
    const { caseId } = req.params as { caseId: string };
    return platform.moderation.claimCase(req.actor, caseId);
  });
  app.post("/api/v1/moderation/cases/:caseId/decide", async (req) => {
    const { caseId } = req.params as { caseId: string };
    return platform.moderation.decideSubmission(req.actor, caseId, req.body as Parameters<typeof platform.moderation.decideSubmission>[2]);
  });
  app.post("/api/v1/moderation/cases/:caseId/resolve", async (req) => {
    const { caseId } = req.params as { caseId: string };
    return platform.moderation.resolveReportCase(req.actor, caseId, req.body as Parameters<typeof platform.moderation.resolveReportCase>[2]);
  });
  app.get("/api/v1/moderation/posts", async (req) => ({
    items: platform.moderation.listPostsForModeration(req.actor),
  }));
  app.post("/api/v1/moderation/posts/:postId/visibility", async (req) => {
    const { postId } = req.params as { postId: string };
    return platform.moderation.setPostVisibility(req.actor, postId, req.body as Parameters<typeof platform.moderation.setPostVisibility>[2]);
  });
  app.post("/api/v1/moderation/restrictions", async (req, reply) => {
    return reply.code(201).send(platform.moderation.issueRestriction(req.actor, req.body as Parameters<typeof platform.moderation.issueRestriction>[1]));
  });
  app.get("/api/v1/moderation/appeals", async (req) => ({ items: platform.moderation.listAppeals(req.actor) }));
  app.post("/api/v1/moderation/appeals/:appealId/decide", async (req) => {
    const { appealId } = req.params as { appealId: string };
    return platform.moderation.decideAppeal(req.actor, appealId, req.body as Parameters<typeof platform.moderation.decideAppeal>[2]);
  });
  app.get("/api/v1/moderation/safety-events", async (req) => ({
    items: platform.safety.listSafetyEvents(req.actor),
  }));
  app.post("/api/v1/moderation/safety-events/:eventId/review", async (req) => {
    const { eventId } = req.params as { eventId: string };
    const { status } = (req.body || {}) as { status: "reviewed" | "dismissed" };
    return platform.safety.reviewSafetyEvent(req.actor, eventId, status);
  });
  app.get("/api/v1/moderation/takedown-reports", async (req) => ({
    items: platform.safety.listTakedownReports(req.actor),
  }));
  app.post("/api/v1/moderation/takedown-reports/:reportId/resolve", async (req) => {
    const { reportId } = req.params as { reportId: string };
    const body = (req.body || {}) as { status: "resolved" | "rejected"; resolutionNote?: string };
    return platform.safety.resolveTakedownReport(req.actor, reportId, body);
  });
  app.get("/api/v1/moderation/user-collections", async (req) => ({
    items: platform.moderation.listUserCollectionsForModeration(req.actor),
  }));
  app.post("/api/v1/moderation/user-collections/:collectionId/moderate", async (req) => {
    const { collectionId } = req.params as { collectionId: string };
    const body = (req.body || {}) as { status: "approved" | "hidden" | "under_review"; reason?: string };
    return platform.moderation.moderateUserCollection(req.actor, collectionId, body);
  });

  // === ADMINISTRATION (Requires admin + MFA) ===
  app.get("/api/v1/admin/users", async (req) => {
    const { query } = req.query as { query?: string };
    return { items: platform.admin.listUsers(req.actor, query) };
  });
  app.post("/api/v1/admin/users/:userId/role", async (req) => {
    const { userId } = req.params as { userId: string };
    const body = req.body as Omit<Parameters<typeof platform.admin.setUserRole>[1], "targetUserId">;
    return platform.admin.setUserRole(req.actor, { ...body, targetUserId: userId });
  });
  app.post("/api/v1/admin/users/:userId/state", async (req) => {
    const { userId } = req.params as { userId: string };
    const body = req.body as { state: "active" | "suspended" | "deletion_pending"; reason: string };
    return platform.admin.setAccountState(req.actor, userId, body.state, body.reason);
  });
  app.get("/api/v1/admin/modules", async (req) => {
    platform.policy.assert(req.actor, "module.manage");
    return { items: platform.registry.listAllReleases() };
  });
  app.post("/api/v1/admin/modules/:moduleId/:moduleVersion/toggle", async (req) => {
    const { moduleId, moduleVersion } = req.params as { moduleId: string; moduleVersion: string };
    const { enabled } = req.body as { enabled: boolean };
    return platform.admin.toggleModuleRelease(req.actor, moduleId, moduleVersion, enabled);
  });
  app.get("/api/v1/admin/standards", async (req) => {
    platform.policy.assert(req.actor, "standards.manage");
    return { items: platform.catalog.listStandards() };
  });
  app.post("/api/v1/admin/standards", async (req, reply) => {
    return reply.code(201).send(platform.catalog.registerStandard(req.actor, req.body as Parameters<typeof platform.catalog.registerStandard>[1]));
  });
  app.post("/api/v1/admin/catalog/public", async (req, reply) => {
    return reply.code(201).send(platform.catalog.publishPublicCatalogEntry(req.actor, req.body as Parameters<typeof platform.catalog.publishPublicCatalogEntry>[1]));
  });
  app.get("/api/v1/admin/support/tickets", async (req) => ({ items: platform.support.listAllTickets(req.actor) }));
  app.post("/api/v1/admin/support/tickets/:ticketId/reply", async (req) => {
    const { ticketId } = req.params as { ticketId: string };
    return platform.support.replyAsAdmin(req.actor, ticketId, req.body as Parameters<typeof platform.support.replyAsAdmin>[2]);
  });
  app.get("/api/v1/admin/settings", async (req) => ({ items: platform.admin.listSettings(req.actor) }));
  app.put("/api/v1/admin/settings/:key", async (req) => {
    const { key } = req.params as { key: string };
    return platform.admin.updateSetting(req.actor, key, req.body as Record<string, unknown>);
  });
  app.put("/api/v1/admin/translations", async (req) => {
    const body = req.body as { locale: LocaleCode; key: string; value: string };
    return platform.admin.setTranslationOverride(req.actor, body.locale, body.key, body.value);
  });
  app.get("/api/v1/admin/operations", async (req) => platform.admin.getOperationsSummary(req.actor));
  app.post("/api/v1/privacy/export", async (req) => platform.accounts.exportOwnData(req.actor));
  app.post("/api/v1/privacy/delete-request", async (req) => {
    platform.policy.assert(req.actor, "account.manage.own");
    return platform.identity.requestAccountDeletion(req.actor.userId!);
  });
  app.post("/api/v1/privacy/delete-cancel", async (req) => {
    platform.policy.assert(req.actor, "account.manage.own");
    return platform.identity.cancelAccountDeletion(req.actor.userId!);
  });
  app.get("/api/v1/admin/audit", async (req) => ({
    items: platform.audit.query(req.actor, req.query as Record<string, string>),
  }));
  app.get("/api/v1/admin/rights-confirmations", async (req) => ({
    items: platform.safety.listRightsConfirmations(req.actor),
  }));

  return { app, platform, maintainThumbnails };
}
