import { resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { tr, type LocaleCode } from "@funkonext/contracts";

/**
 * Client-side SPA SEO Synchronizer:
 * Keeps document.title, <html lang>, <meta name="description|robots">, <link rel="canonical">,
 * Open Graph / Twitter tags, and JSON-LD structured data cleanly synced across every client navigation.
 */

export interface ClientSeoUpdate {
  locale: LocaleCode;
  title: string;
  description: string;
  canonicalPath: string;
  robots?: string;
  ogType?: "website" | "product";
  ogImagePath?: string;
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>> | null;
}

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href: string): void {
  let el = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function applyClientSeo(update: ClientSeoUpdate): void {
  const opts = { ...update, title: tr(update.title), description: tr(update.description) };
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const origin = window.location.origin;
  const canonicalUrl = opts.canonicalPath.startsWith("http")
    ? opts.canonicalPath
    : `${origin}${opts.canonicalPath.startsWith("/") ? opts.canonicalPath : `/${opts.canonicalPath}`}`;
  const ogImg = opts.ogImagePath
    ? opts.ogImagePath.startsWith("http")
      ? opts.ogImagePath
      : `${origin}${opts.ogImagePath}`
    : `${origin}${resolveThumbnailUrl({ slug: "hinge-box-klassisch" }, "collection", "lg")}`;

  document.documentElement.lang = opts.locale;
  document.title = opts.title;
  upsertCanonical(canonicalUrl);
  upsertMeta("name", "description", opts.description);
  upsertMeta("name", "robots", opts.robots || "index, follow, max-image-preview:large, max-snippet:-1");
  upsertMeta("property", "og:type", opts.ogType || "website");
  upsertMeta("property", "og:title", opts.title);
  upsertMeta("property", "og:description", opts.description);
  upsertMeta("property", "og:url", canonicalUrl);
  upsertMeta("property", "og:image", ogImg);
  upsertMeta("name", "twitter:title", opts.title);
  upsertMeta("name", "twitter:description", opts.description);
  upsertMeta("name", "twitter:image", ogImg);

  const existingLd = document.getElementById("fnx-seo-jsonld");
  if (!opts.jsonLd) {
    existingLd?.remove();
    return;
  }
  const script = existingLd || document.createElement("script");
  script.id = "fnx-seo-jsonld";
  script.setAttribute("type", "application/ld+json");
  script.textContent = JSON.stringify(opts.jsonLd);
  if (!existingLd) document.head.appendChild(script);
}
