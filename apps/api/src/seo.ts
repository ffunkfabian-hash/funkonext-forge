import { createHash } from "node:crypto";
import { categoryLabel } from "@funkonext/contracts";
import type { ForgePlatform } from "@funkonext/core";

/**
 * Technical SEO & Structured Data Engine for Funkonext Forge:
 * - Dynamic robots.txt (allows public catalog/FAQ/legal, blocks /api, /app, /auth)
 * - Dynamic XML Sitemap 0.9 + Google Image Sitemap extensions covering all public routes, categories & 4,855+ models
 * - Server-side HTML meta / Open Graph / Twitter Card / canonical / JSON-LD injection for search crawlers & social shares
 */

/**
 * Only scripts from this server run, plus those written into index.html itself. Markup that gets into the page in
 * some other way can therefore not execute anything.
 */
export function buildContentSecurityPolicy(indexHtml: string, cloudinaryCloudName?: string): string {
  const inline = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${createHash("sha256").update(code!.replace(/\r\n/g, "\n")).digest("base64")}'`
  );
  const images = cloudinaryCloudName ? ` https://res.cloudinary.com/${encodeURIComponent(cloudinaryCloudName)}/` : "";
  return [
    "default-src 'self'",
    ["script-src 'self'", ...inline].join(" "),
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${images}`,
    "connect-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export interface SeoMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType: "website" | "article" | "product";
  ogImage: string;
  ogImageAlt: string;
  jsonLd: Array<Record<string, unknown>>;
  statusCode: number;
}

function escapeHtmlAttr(input: string): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeXml(input: string): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const DEFAULT_PUBLIC_BASE_URL = "https://funkonext-forge.onrender.com";

export function parseValidHttpOrigin(candidate?: string | null): string | null {
  const raw = candidate?.trim();
  if (!raw) return null;
  if (/[<>\s"'`]|dein-|your-/i.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname || parsed.hostname.includes("<") || parsed.hostname.includes(">")) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function safeDecodeUriComponent(input: string): string {
  try {
    return decodeURIComponent(input);
  } catch {
    return input;
  }
}

export function resolvePublicBaseUrl(
  headers: Record<string, string | string[] | undefined>,
  configuredPublicUrl?: string
): string {
  const configuredOrigin = parseValidHttpOrigin(configuredPublicUrl);
  if (configuredOrigin && !/localhost|127\.0\.0\.1/i.test(configuredOrigin)) {
    return configuredOrigin;
  }
  const protoRaw = String(headers["x-forwarded-proto"] || "https").split(",")[0]!.trim().toLowerCase();
  const hostRaw = String(headers["x-forwarded-host"] || headers["host"] || "").split(",")[0]!.trim();
  if (hostRaw) {
    const proto =
      hostRaw.startsWith("localhost") || hostRaw.startsWith("127.0.0.1")
        ? "http"
        : protoRaw === "http" || protoRaw === "https"
          ? protoRaw
          : "https";
    const headerOrigin = parseValidHttpOrigin(`${proto}://${hostRaw}`);
    if (headerOrigin) return headerOrigin;
  }
  const renderOrigin = parseValidHttpOrigin(process.env.RENDER_EXTERNAL_URL);
  if (renderOrigin) return renderOrigin;
  return configuredOrigin || DEFAULT_PUBLIC_BASE_URL;
}

export function buildRobotsTxt(baseUrl: string): string {
  return [
    "User-agent: *",
    "Allow: /",
    "Allow: /collections",
    "Allow: /faq",
    "Allow: /imprint",
    "Allow: /privacy",
    "Allow: /terms",
    "Allow: /licenses",
    "Allow: /report-abuse",
    "Allow: /paracord",
    "Allow: /schrank",
    "Allow: /api/v1/public/collections/",
    "Disallow: /api/",
    "Disallow: /app/",
    "Disallow: /auth/",
    "",
    `Sitemap: ${baseUrl}/sitemap.xml`,
    "",
  ].join("\n");
}

export function buildSitemapXml(platform: ForgePlatform, baseUrl: string): string {
  const today = new Date().toISOString().slice(0, 10);
  // One query for everything: each one sorts the whole catalog, and the server answers nobody else meanwhile
  const query = platform.catalog.queryPublicCollections({ limit: "all", sort: "recommended" });

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">`,
  ];

  const pushUrl = (
    loc: string,
    changefreq: "daily" | "weekly" | "monthly",
    priority: string,
    lastmod = today,
    image?: { loc: string; title: string }
  ) => {
    lines.push("  <url>");
    lines.push(`    <loc>${escapeXml(loc)}</loc>`);
    lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
    lines.push(`    <changefreq>${changefreq}</changefreq>`);
    lines.push(`    <priority>${priority}</priority>`);
    if (image) {
      lines.push("    <image:image>");
      lines.push(`      <image:loc>${escapeXml(image.loc)}</image:loc>`);
      lines.push(`      <image:title>${escapeXml(image.title)}</image:title>`);
      lines.push("    </image:image>");
    }
    lines.push("  </url>");
  };

  // Static core & legal routes
  pushUrl(`${baseUrl}/`, "daily", "1.0");
  pushUrl(`${baseUrl}/collections`, "daily", "0.95");
  pushUrl(`${baseUrl}/faq`, "weekly", "0.8");
  pushUrl(`${baseUrl}/paracord`, "monthly", "0.6");
  pushUrl(`${baseUrl}/schrank`, "monthly", "0.6");
  pushUrl(`${baseUrl}/imprint`, "monthly", "0.3");
  pushUrl(`${baseUrl}/privacy`, "monthly", "0.3");
  pushUrl(`${baseUrl}/terms`, "monthly", "0.3");
  pushUrl(`${baseUrl}/licenses`, "monthly", "0.3");
  pushUrl(`${baseUrl}/report-abuse`, "monthly", "0.3");

  // Category discovery landing URLs (all 8 canonical categories)
  for (const cat of query.categories) {
    pushUrl(`${baseUrl}/collections?category=${encodeURIComponent(cat.name)}`, "weekly", "0.85");
  }

  // All published public catalog model detail pages with real 3D studio image metadata
  query.items.forEach((item, i) => {
    const lastmod = item.publishedAt ? String(item.publishedAt).slice(0, 10) : today;
    pushUrl(`${baseUrl}/collections/${encodeURIComponent(item.slug)}`, "weekly", i < 100 ? "0.8" : "0.65", lastmod, {
      loc: `${baseUrl}${item.thumbnailUrl}`,
      title: item.title,
    });
  });

  lines.push("</urlset>");
  return lines.join("\n");
}

export function resolveRouteSeo(platform: ForgePlatform, rawUrl: string, baseUrl: string): SeoMetadata {
  const safeBaseUrl = parseValidHttpOrigin(baseUrl) || DEFAULT_PUBLIC_BASE_URL;
  let parsed: URL;
  try {
    const normalizedRaw = typeof rawUrl === "string" && rawUrl.startsWith("//")
      ? `/${rawUrl.replace(/^\/+/, "")}`
      : rawUrl || "/";
    parsed = new URL(normalizedRaw, safeBaseUrl);
  } catch {
    parsed = new URL("/", safeBaseUrl);
  }
  baseUrl = safeBaseUrl;
  const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  const defaultHeroImg = `${baseUrl}${platform.catalog.getThumbnailUrl("hinge-box-klassisch")}&size=lg`;

  const orgSchema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Funkonext Forge",
    url: `${baseUrl}/`,
    logo: `${baseUrl}/favicon.svg`,
  };

  // Private / auth routes -> strictly noindex, nofollow
  if (/^\/(?:app|auth|moderation|admin)(?:\/|$)/.test(pathname)) {
    return {
      title: pathname.startsWith("/auth") ? "Anmelden · Funkonext Forge" : "Mein Arbeitsbereich · Funkonext Forge",
      description: "Persönlicher 3D-Druck-Arbeitsbereich von Funkonext Forge.",
      canonicalUrl: `${baseUrl}${pathname}`,
      robots: "noindex, nofollow",
      ogType: "website",
      ogImage: defaultHeroImg,
      ogImageAlt: "Funkonext Forge",
      jsonLd: [],
      statusCode: 200,
    };
  }

  // Home page (/)
  if (pathname === "/") {
    const home = platform.catalog.queryPublicCollections({ page: 1, limit: 6, sort: "recommended" });
    return {
      title: `Funkonext Forge · Kostenlose 3D-Druck-Generatoren & ${home.totalAll.toLocaleString("de-DE")} STL/3MF-Vorlagen`,
      description:
        "100 % kostenlose parametrische 3D-Druck-Plattform für FDM-Drucker: Echte 3D-Gadgets (Würfel, Schachfiguren, Gyro-Fidgets, Signalpfeifen, Einkaufs-Chips mit herausnehmbarem Halter), Schilder, Klappboxen, 8-mm-Klemmbausteine, Stempel & Ersatzteile direkt im Browser anpassen und als STL/3MF herunterladen.",
      canonicalUrl: `${baseUrl}/`,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogType: "website",
      ogImage: defaultHeroImg,
      ogImageAlt: "Funkonext Forge 3D-Druck-Modelle Vorschau",
      statusCode: 200,
      jsonLd: [
        orgSchema,
        {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "Funkonext Forge",
          url: `${baseUrl}/`,
          inLanguage: ["de", "en", "fr", "es", "nl"],
          potentialAction: {
            "@type": "SearchAction",
            target: `${baseUrl}/collections?q={search_term_string}`,
            "query-input": "required name=search_term_string",
          },
        },
        {
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "Funkonext Forge",
          url: `${baseUrl}/`,
          applicationCategory: "DesignApplication",
          operatingSystem: "Web",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
          description:
            "Modulare, kostenlose 3D-Druck-Plattform mit parametrischen Generatoren für Schilder, Klappboxen, Klemmbausteine, Stempel, Ersatzteile und Stecksysteme.",
        },
      ],
    };
  }

  // Public Collections List (/collections)
  if (pathname === "/collections") {
    const askedCategory = (parsed.searchParams.get("category")?.trim() || "").replace(/^all$/, "");
    const qParam = parsed.searchParams.get("q")?.trim() || "";
    const res = platform.catalog.queryPublicCollections({
      category: askedCategory || undefined,
      q: qParam || undefined,
      page: 1,
      limit: 12,
      sort: "recommended",
    });
    const catParam = res.categories.some((c) => c.name === askedCategory) ? askedCategory : "";
    const isFilteredSearch = Boolean(qParam);
    // Anybody can invent a category. Its name must appear neither in the page nor in a search engine.
    const isUnknownCategory = Boolean(askedCategory) && !catParam;
    const title = catParam
      ? `${categoryLabel(catParam)} (${res.total.toLocaleString("de-DE")} 3D-Modelle) · Funkonext Forge`
      : `Öffentliche 3D-Druck-Kollektionen (${res.totalAll.toLocaleString("de-DE")} STL/3MF-Vorlagen) · Funkonext Forge`;
    const description = catParam
      ? `Entdecke ${res.total.toLocaleString("de-DE")} kostenlose parametrische 3D-Druck-Vorlagen in der Kategorie ${categoryLabel(catParam)}. Direkt im Browser anpassen und als druckfertige STL/3MF exportieren.`
      : `Durchsuche ${res.totalAll.toLocaleString("de-DE")} kostenlose druckfertige 3D-Modelle aus ${res.categories.length} Kategorien: 3D-Gadgets (Würfel, Schach, Gyro), Klappboxen, Klemmbausteine, Stempel, Schilder, Ersatzteile, Wechselsysteme & Sport/Verein.`;
    const canonicalUrl = catParam
      ? `${baseUrl}/collections?category=${encodeURIComponent(catParam)}`
      : `${baseUrl}/collections`;
    const heroThumb = res.items[0]
      ? `${baseUrl}${res.items[0].thumbnailUrl}&size=lg`
      : defaultHeroImg;

    const crumbs: Array<Record<string, unknown>> = [
      { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
      { "@type": "ListItem", position: 2, name: "Kollektionen", item: `${baseUrl}/collections` },
    ];
    if (catParam) {
      crumbs.push({ "@type": "ListItem", position: 3, name: categoryLabel(catParam), item: canonicalUrl });
    }

    return {
      title,
      description,
      canonicalUrl,
      robots: isFilteredSearch || isUnknownCategory ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1",
      ogType: "website",
      ogImage: heroThumb,
      ogImageAlt: catParam ? `3D-Druck-Vorlagen: ${categoryLabel(catParam)}` : "Funkonext Forge 3D-Kollektionen",
      statusCode: 200,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: title,
          description,
          url: canonicalUrl,
          isAccessibleForFree: true,
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: res.total,
            itemListElement: res.items.slice(0, 12).map((it, idx) => ({
              "@type": "ListItem",
              position: idx + 1,
              name: it.title,
              url: `${baseUrl}/collections/${encodeURIComponent(it.slug)}`,
            })),
          },
        },
        { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: crumbs },
      ],
    };
  }

  // Public Collection Model Detail (/collections/:slug)
  if (pathname.startsWith("/collections/")) {
    const slug = safeDecodeUriComponent(pathname.slice("/collections/".length));
    const item = platform.catalog.getPublicCollectionDetail(slug);
    if (!item) {
      return {
        title: "Vorlage nicht gefunden · Funkonext Forge",
        description: "Die angeforderte 3D-Druck-Vorlage wurde nicht gefunden oder zurückgezogen.",
        canonicalUrl: `${baseUrl}/collections`,
        robots: "noindex, follow",
        ogType: "website",
        ogImage: defaultHeroImg,
        ogImageAlt: "Funkonext Forge",
        jsonLd: [],
        statusCode: 404,
      };
    }
    const canonicalUrl = `${baseUrl}/collections/${encodeURIComponent(item.slug)}`;
    const thumbLg = `${baseUrl}${item.thumbnailUrl}&size=lg`;
    const description = `${item.summary} Maße: ${item.approximateDimensionsMm}. Kostenlos direkt im Browser anpassen und als druckfertige STL/3MF-Datei exportieren.`;

    return {
      title: `${item.title} · Kostenlose 3D-Vorlage (STL/3MF) · Funkonext Forge`,
      description: description.slice(0, 290),
      canonicalUrl,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogType: "product",
      ogImage: thumbLg,
      ogImageAlt: `3D-Druck-Vorschau: ${item.title}`,
      statusCode: 200,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "3DModel",
          name: item.title,
          description: item.summary,
          url: canonicalUrl,
          image: thumbLg,
          isAccessibleForFree: true,
          license: item.license === "CC-BY-4.0" ? "https://creativecommons.org/licenses/by/4.0/" : item.license,
          encoding: [
            { "@type": "MediaObject", encodingFormat: "model/stl" },
            { "@type": "MediaObject", encodingFormat: "model/3mf" },
          ],
          offers: { "@type": "Offer", price: "0", priceCurrency: "EUR", availability: "https://schema.org/InStock" },
          category: categoryLabel(item.category),
          creator: { "@type": "Organization", name: "Funkonext Forge" },
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
            { "@type": "ListItem", position: 2, name: "Kollektionen", item: `${baseUrl}/collections` },
            { "@type": "ListItem", position: 3, name: categoryLabel(item.category), item: `${baseUrl}/collections?category=${encodeURIComponent(item.category)}` },
            { "@type": "ListItem", position: 4, name: item.title, item: canonicalUrl },
          ],
        },
      ],
    };
  }

  // FAQ (/faq) with rich FAQPage JSON-LD!
  if (pathname === "/faq") {
    const faqs = platform.listFaq("de");
    return {
      title: "Häufige Fragen (FAQ) · Funkonext Forge 3D-Druck-Plattform",
      description:
        "Antworten rund um kostenlose 3D-Druck-Generatoren, STL- und Mehrfarb-3MF-Exporte, FDM-Passproben, Datenschutz, Lizenzen und Urheberrecht auf Funkonext Forge.",
      canonicalUrl: `${baseUrl}/faq`,
      robots: "index, follow, max-image-preview:large, max-snippet:-1",
      ogType: "website",
      ogImage: defaultHeroImg,
      ogImageAlt: "Funkonext Forge FAQ",
      statusCode: 200,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: { "@type": "Answer", text: f.answer },
          })),
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
            { "@type": "ListItem", position: 2, name: "FAQ", item: `${baseUrl}/faq` },
          ],
        },
      ],
    };
  }

  // Schrank Forge (/schrank): plans drawer inserts and writes the print package in the browser, no account needed
  if (pathname === "/schrank") {
    return {
      title: "Schrank Forge · Schubladen-Einsätze planen und drucken · Funkonext Forge",
      description:
        "Schubladen und Schränke mit druckbaren Einsätzen planen: zehn Modultypen, Vorlagen, Prüfung von Platz und Druckbett, Bodenmatte in Kacheln und Druckpaket mit 3MF, STL und Stückliste für jeden Drucker.",
      canonicalUrl: `${baseUrl}/schrank`,
      robots: "index, follow",
      ogType: "website",
      ogImage: defaultHeroImg,
      ogImageAlt: "Schrank Forge",
      statusCode: 200,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
            { "@type": "ListItem", position: 2, name: "Schrank Forge", item: `${baseUrl}/schrank` },
          ],
        },
      ],
    };
  }

  // Paracord workshop (/paracord): lessons, practice board and calculator in the browser, no account needed
  if (pathname === "/paracord") {
    return {
      title: "Paracord-Werkstatt · Knoten und Flechtmuster in 3D · Funkonext Forge",
      description:
        "13 Paracord-Techniken Schritt für Schritt in 3D, Übungsbrett, freies Flechten und Schnurrechner für Zuschnitt und Musterzettel. Kostenlos und ohne Anmeldung.",
      canonicalUrl: `${baseUrl}/paracord`,
      robots: "index, follow",
      ogType: "website",
      ogImage: defaultHeroImg,
      ogImageAlt: "Paracord-Werkstatt",
      statusCode: 200,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
            { "@type": "ListItem", position: 2, name: "Paracord-Werkstatt", item: `${baseUrl}/paracord` },
          ],
        },
      ],
    };
  }

  // Legal & DSA Notice-and-Takedown pages
  const legalMap: Record<string, { title: string; desc: string; crumb: string }> = {
    "/imprint": {
      title: "Impressum · Funkonext Forge",
      desc: "Gesetzliche Anbieterkennzeichnung nach § 5 DDG für Funkonext Forge.",
      crumb: "Impressum",
    },
    "/privacy": {
      title: "Datenschutzerklärung (DSGVO) · Funkonext Forge",
      desc: "Informationen zur Datenverarbeitung, Cookies, Hosting in der EU und Betroffenenrechten nach DSGVO.",
      crumb: "Datenschutz",
    },
    "/terms": {
      title: "Nutzungsbedingungen · Funkonext Forge",
      desc: "Regeln zur kostenlosen Nutzung der 3D-Generatoren, Community-Einreichungen und Rechtebestätigung.",
      crumb: "Nutzungsbedingungen",
    },
    "/licenses": {
      title: "Open-Source-, Schrift- & Icon-Lizenzen · Funkonext Forge",
      desc: "Übersicht über verwendete Bibliotheken, Schriften (DejaVu) und CC0-1.0-Vektor-Icons.",
      crumb: "Lizenzen",
    },
    "/report-abuse": {
      title: "Rechtsverstoß oder Markenverletzung melden (EU-DSA Art. 16) · Funkonext Forge",
      desc: "Öffentliches Notice-and-Takedown-Formular nach Art. 16 EU-DSA zur Meldung von Marken-, Urheberrechts- oder Inhaltsverstößen ohne Anmeldung.",
      crumb: "Verstoß melden (DSA)",
    },
  };
  const legal = legalMap[pathname];
  if (legal) {
    return {
      title: legal.title,
      description: legal.desc,
      canonicalUrl: `${baseUrl}${pathname}`,
      robots: "index, follow",
      ogType: "website",
      ogImage: defaultHeroImg,
      ogImageAlt: legal.crumb,
      statusCode: 200,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
            { "@type": "ListItem", position: 2, name: legal.crumb, item: `${baseUrl}${pathname}` },
          ],
        },
      ],
    };
  }

  return {
    title: "Seite nicht gefunden · Funkonext Forge",
    description: "Kostenlose parametrische 3D-Druck-Generatoren und über 7.500 druckfertige STL/3MF-Vorlagen.",
    canonicalUrl: `${baseUrl}/`,
    robots: "noindex, follow",
    ogType: "website",
    ogImage: defaultHeroImg,
    ogImageAlt: "Funkonext Forge",
    jsonLd: [orgSchema],
    statusCode: 404,
  };
}

/** Inject route-specific title, meta, canonical, OG, Twitter & JSON-LD cleanly into built index.html */
export function injectSeoIntoHtml(indexHtml: string, seo: SeoMetadata): string {
  const safeTitle = escapeHtmlAttr(seo.title);
  const safeDesc = escapeHtmlAttr(seo.description);
  const safeCanon = escapeHtmlAttr(seo.canonicalUrl);
  const safeImg = escapeHtmlAttr(seo.ogImage);
  const safeImgAlt = escapeHtmlAttr(seo.ogImageAlt);
  const safeRobots = escapeHtmlAttr(seo.robots);

  const jsonLdTag =
    seo.jsonLd.length > 0
      ? `<script id="fnx-seo-jsonld" type="application/ld+json">${JSON.stringify(
          seo.jsonLd.length === 1 ? seo.jsonLd[0] : seo.jsonLd
        ).replace(/</g, "\\u003c")}</script>`
      : "";

  // Replacements as functions: in a plain string "$'" and the like would insert parts of the page itself
  let html = indexHtml;
  html = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${safeTitle}</title>`);
  html = html.replace(/<meta name="description" content="[^"]*"\s*\/?>/i, () => `<meta name="description" content="${safeDesc}" />`);
  html = html.replace(/<meta name="robots" content="[^"]*"\s*\/?>/i, () => `<meta name="robots" content="${safeRobots}" />`);
  html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/i, () => `<link rel="canonical" href="${safeCanon}" />`);
  html = html.replace(/<meta property="og:type" content="[^"]*"\s*\/?>/i, () => `<meta property="og:type" content="${seo.ogType}" />`);
  html = html.replace(/<meta property="og:title" content="[^"]*"\s*\/?>/i, () => `<meta property="og:title" content="${safeTitle}" />`);
  html = html.replace(/<meta property="og:description" content="[^"]*"\s*\/?>/i, () => `<meta property="og:description" content="${safeDesc}" />`);
  html = html.replace(/<meta property="og:url" content="[^"]*"\s*\/?>/i, () => `<meta property="og:url" content="${safeCanon}" />`);
  html = html.replace(/<meta property="og:image" content="[^"]*"\s*\/?>/i, () => `<meta property="og:image" content="${safeImg}" />`);
  html = html.replace(/<meta property="og:image:alt" content="[^"]*"\s*\/?>/i, () => `<meta property="og:image:alt" content="${safeImgAlt}" />`);
  html = html.replace(/<meta name="twitter:title" content="[^"]*"\s*\/?>/i, () => `<meta name="twitter:title" content="${safeTitle}" />`);
  html = html.replace(/<meta name="twitter:description" content="[^"]*"\s*\/?>/i, () => `<meta name="twitter:description" content="${safeDesc}" />`);
  html = html.replace(/<meta name="twitter:image" content="[^"]*"\s*\/?>/i, () => `<meta name="twitter:image" content="${safeImg}" />`);
  if (html.includes("<!--FNX_SEO_JSONLD-->")) {
    html = html.replace("<!--FNX_SEO_JSONLD-->", () => jsonLdTag);
  } else if (jsonLdTag) {
    html = html.replace("</head>", () => `  ${jsonLdTag}\n</head>`);
  }
  return html;
}
