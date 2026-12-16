import React from "react";
import {
  SUPPORTED_LOCALES,
  translate,
  type Capability,
  type LocaleCode,
  type ThemeMode,
} from "@funkonext/contracts";
import { Badge, Button, Card, DataTable, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest, clearUserLocalRecovery, setCsrfToken } from "./api.js";
import { applyClientSeo } from "./seo-client.js";
import {
  FolderIcon,
  GoogleIcon,
  GridIcon,
  HelpCircleIcon,
  HomeIcon,
  LanguageMenu,
  LockIcon,
  LogInIcon,
  LogOutIcon,
  MenuIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  RulerIcon,
  SettingsIcon,
  ShieldIcon,
  SlidersIcon,
  SunIcon,
  TagIcon,
  UserIcon,
  UsersIcon,
  WrenchIcon,
} from "./Icons.js";
import { MeshBackground } from "./MeshBackground.js";

// Code-splitting: public pages NEVER download Three.js or studio/team workspace chunks (Section 15 & 24)
const StudioProjectView = React.lazy(() =>
  import("./StudioProjectView.js").then((m) => ({ default: m.StudioProjectView }))
);
const PublicCustomizerView = React.lazy(() =>
  import("./PublicCustomizerView.js").then((m) => ({ default: m.PublicCustomizerView }))
);
const LabelsCreateView = React.lazy(() =>
  import("./LabelsStudioView.js").then((m) => ({ default: m.LabelsCreateView }))
);
const SparePartsCreateView = React.lazy(() =>
  import("./SparePartsStudioView.js").then((m) => ({ default: m.SparePartsCreateView }))
);
const SwapTagsCreateView = React.lazy(() =>
  import("./SwapTagsStudioView.js").then((m) => ({ default: m.SwapTagsCreateView }))
);
const StampCraftCreateView = React.lazy(() =>
  import("./ExpansionStudioViews.js").then((m) => ({ default: m.StampCraftCreateView }))
);
const HingeBoxCreateView = React.lazy(() =>
  import("./ExpansionStudioViews.js").then((m) => ({ default: m.HingeBoxCreateView }))
);
const BrickBuilderCreateView = React.lazy(() =>
  import("./ExpansionStudioViews.js").then((m) => ({ default: m.BrickBuilderCreateView }))
);
const GadgetsCreateView = React.lazy(() =>
  import("./GadgetsStudioView.js").then((m) => ({ default: m.GadgetsCreateView }))
);
const MemberObjectsView = React.lazy(() =>
  import("./MemberSections.js").then((m) => ({ default: m.MemberObjectsView }))
);
const CommunityHubView = React.lazy(() =>
  import("./CommunityHubView.js").then((m) => ({ default: m.CommunityHubView }))
);
const ReportContentModal = React.lazy(() =>
  import("./CommunityHubView.js").then((m) => ({ default: m.ReportContentModal }))
);
const AddToCollectionModal = React.lazy(() =>
  import("./CommunityHubView.js").then((m) => ({ default: m.AddToCollectionModal }))
);
const LogMakeModal = React.lazy(() =>
  import("./CommunityHubView.js").then((m) => ({ default: m.LogMakeModal }))
);
const MemberSettingsView = React.lazy(() =>
  import("./MemberSections.js").then((m) => ({ default: m.MemberSettingsView }))
);
const MemberAppSettingsView = React.lazy(() =>
  import("./MemberSections.js").then((m) => ({ default: m.MemberAppSettingsView }))
);
const MemberPublicProfileView = React.lazy(() =>
  import("./MemberSections.js").then((m) => ({ default: m.MemberPublicProfileView }))
);
const ModerationWorkspace = React.lazy(() =>
  import("./TeamWorkspaces.js").then((m) => ({ default: m.ModerationWorkspace }))
);
const AdminWorkspace = React.lazy(() =>
  import("./TeamWorkspaces.js").then((m) => ({ default: m.AdminWorkspace }))
);
const LegalPageView = React.lazy(() =>
  import("./LegalPages.js").then((m) => ({ default: m.LegalPageView }))
);

function applyTheme(mode: ThemeMode) {
  localStorage.setItem("fnx-theme", mode);
  const dark = mode === "dark" || (mode === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

const CATEGORY_DESCRIPTIONS: Record<string, string> = {
  "3D-Körper & Gadgets":
    "Spielwürfel D6, alle 6 Staunton-Schachfiguren, Einkaufs-Chips, Signalpfeifen, Print-in-Place Gyro-Fidgets & Handyständer — optional mit herausnehmbarem Halter.",
  "Beschriftungen & Schilder":
    "Türschilder, Werkstatt-Etiketten, Raumnummern, Anhänger, Einsteck- & Tischschilder sowie Schablonen mit QR-Code & Mehrfarb-Einlagen.",
  "Kleine Ersatzteile":
    "Maßhaltige Kappen, Hülsen, Stopfen, Möbelfüße, Distanzstücke, D-Wellen-Drehknöpfe & Bügelgriffe mit Passproben-System.",
  "Steck- & Wechselsysteme":
    "Pilzkopfverschluss (Dual-Lock), 45°-Schwalbenschwanz, Schlüsselloch-Bajonett & Neodym-Magnet — ein Träger, unzählige Wechselmotive.",
  "Stempel, Walzen & Craft":
    "Maker's Mark Handstempel, Struktur- & Musterwalzen, Prägeordner inkl. 2D-Plotter-SVG/DXF, Plätzchen- & Knet-Klappformen sowie Frei/Besetzt-Schiebeschilder.",
  "Garten, Pflanzen & Barista":
    "Wetterfeste Kräuter-, Gemüse- & Hochbeet-Steckschilder mit Symbolen sowie Kakaopulver- & Cappuccino-Schablonen.",
  "Hinge Boxes (Klappboxen)":
    "Supportfreie Print-in-Place Klappboxen in 6 Formen (Klassik, Herz, Rund, Sechseck, Puzzle, Bonbon) mit Fächern, SD-Einsatz & 7-Tage-Box.",
  "Klemmbausteine & Sets":
    "Parametrisches 8-mm-Noppenstein-System: Basissteine, Platten, Fliesen, Dachschrägen, Technic-Steine, 2×2-Kalibrierpaar & komplette Bausets.",
  "Sport, Verein & Fan-Wappen":
    "Vereinsfarben-Podeste, Fan-Stiftehalter, Trikotnummern-Fliesen, Kapitäns-Tags & freie Sport-Wappen (CC0-Symbole, frei anpassbar).",
};

export function App() {
  const [route, setRoute] = React.useState(() => window.location.pathname);
  const [locale, setLocale] = React.useState<LocaleCode>(() => {
    const saved = localStorage.getItem("fnx-locale") as LocaleCode | null;
    return saved && SUPPORTED_LOCALES.includes(saved) ? saved : "de";
  });
  const [theme, setTheme] = React.useState<ThemeMode>(() => (localStorage.getItem("fnx-theme") as ThemeMode) || "dark");
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(() => localStorage.getItem("fnx-sidebar-collapsed") === "1");
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [meshBgEnabled, setMeshBgEnabled] = React.useState(() => localStorage.getItem("fnx-mesh-bg") !== "0");
  const [activeCustomizerSlug, setActiveCustomizerSlug] = React.useState<string | null>(null);
  const [auth, setAuth] = React.useState<{ authenticated: boolean; user?: any; capabilities: Capability[] }>({
    authenticated: false,
    capabilities: ["public.browse"],
  });
  const [publicCollections, setPublicCollections] = React.useState<any[]>([]);
  const [featuredCollections, setFeaturedCollections] = React.useState<any[]>([]);
  const [collectionCategories, setCollectionCategories] = React.useState<
    Array<{ name: string; count: number; sampleSlug?: string; sampleThumbnailUrl?: string }>
  >([]);
  const [collectionTotal, setCollectionTotal] = React.useState(0);
  const [collectionTotalAll, setCollectionTotalAll] = React.useState(0);
  const [collectionPage, setCollectionPage] = React.useState(1);
  const [collectionTotalPages, setCollectionTotalPages] = React.useState(1);
  const [collectionBusy, setCollectionBusy] = React.useState(false);
  const [randomBusy, setRandomBusy] = React.useState(false);
  const [catalogViewMode, setCatalogViewMode] = React.useState<"grid" | "list">(() => {
    if (typeof window === "undefined") return "grid";
    return localStorage.getItem("fnx-catalog-view") === "list" ? "list" : "grid";
  });
  const [collectionSearch, setCollectionSearch] = React.useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("q") || "";
  });
  const [collectionCategory, setCollectionCategory] = React.useState(() => {
    if (typeof window === "undefined") return "all";
    return new URLSearchParams(window.location.search).get("category") || "all";
  });
  const [collectionSort, setCollectionSort] = React.useState<"for_you" | "top" | "popular" | "newest">("for_you");
  const [detailItem, setDetailItem] = React.useState<any | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [catalogReportTarget, setCatalogReportTarget] = React.useState<{ targetType: "catalog_model"; targetId: string; label: string } | null>(null);
  const [catalogAddColTarget, setCatalogAddColTarget] = React.useState<{ itemType: "catalog_model"; targetId: string; title: string } | null>(null);
  const [catalogMakeTarget, setCatalogMakeTarget] = React.useState<{ targetType: "catalog_model"; targetId: string; title: string } | null>(null);
  const [faqItems, setFaqItems] = React.useState<any[]>([]);
  const [projects, setProjects] = React.useState<any[]>([]);
  const [returnTo, setReturnTo] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState("");

  const t = (key: string) => translate(locale, key);

  const toggleSidebarCollapsed = React.useCallback((next?: boolean) => {
    setSidebarCollapsed((prev) => {
      const v = typeof next === "boolean" ? next : !prev;
      localStorage.setItem("fnx-sidebar-collapsed", v ? "1" : "0");
      return v;
    });
  }, []);

  const toggleMeshBg = React.useCallback((next: boolean) => {
    setMeshBgEnabled(next);
    localStorage.setItem("fnx-mesh-bg", next ? "1" : "0");
  }, []);

  const navigate = React.useCallback((nextPath: string) => {
    const [rawPath, rawQuery] = nextPath.split("?");
    const cleanPath = rawPath || "/";
    if (window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    if (cleanPath === "/collections") {
      const sp = new URLSearchParams(rawQuery || "");
      setCollectionCategory(sp.get("category") || "all");
      setCollectionSearch(sp.get("q") || "");
      setCollectionPage(1);
    }
    setRoute(cleanPath);
    setMobileMenuOpen(false);
    if (!cleanPath.startsWith("/collections/")) setActiveCustomizerSlug(null);
    setNotice("");
  }, []);

  const openCollectionCategory = React.useCallback((catName: string) => {
    setCollectionCategory(catName);
    setCollectionPage(1);
    const nextUrl = catName === "all" ? "/collections" : `/collections?category=${encodeURIComponent(catName)}`;
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.pushState(null, "", nextUrl);
    }
    setRoute("/collections");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  React.useEffect(() => {
    const onPop = () => {
      setRoute(window.location.pathname);
      if (window.location.pathname === "/collections") {
        const sp = new URLSearchParams(window.location.search);
        setCollectionCategory(sp.get("category") || "all");
        setCollectionSearch(sp.get("q") || "");
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Client-side SPA SEO synchronization (title, description, canonical, robots, Open Graph & JSON-LD)
  React.useEffect(() => {
    const countLabel = collectionTotalAll > 0 ? collectionTotalAll.toLocaleString("de-DE") : "4.850+";
    if (route.startsWith("/app") || route.startsWith("/auth")) {
      applyClientSeo({
        locale,
        title: route.startsWith("/auth") ? "Anmelden · Funkonext Forge" : "Mein Bereich · Funkonext Forge",
        description: "Persönlicher 3D-Druck-Arbeitsbereich von Funkonext Forge.",
        canonicalPath: route,
        robots: "noindex, nofollow",
        jsonLd: null,
      });
      return;
    }
    if (route === "/") {
      applyClientSeo({
        locale,
        title: `Funkonext Forge · Kostenlose 3D-Druck-Generatoren & ${countLabel} STL/3MF-Vorlagen`,
        description:
          "100 % kostenlose parametrische 3D-Druck-Plattform für FDM-Drucker: Schilder, Print-in-Place Klappboxen, 8-mm-Klemmbausteine, Maker's Mark Stempel, Ersatzteile & Wechselsysteme direkt im Browser anpassen und als STL/3MF herunterladen.",
        canonicalPath: "/",
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "Funkonext Forge",
          url: `${window.location.origin}/`,
          potentialAction: {
            "@type": "SearchAction",
            target: `${window.location.origin}/collections?q={search_term_string}`,
            "query-input": "required name=search_term_string",
          },
        },
      });
      return;
    }
    if (route === "/collections") {
      const hasCat = collectionCategory && collectionCategory !== "all";
      const hasQ = Boolean(collectionSearch.trim());
      applyClientSeo({
        locale,
        title: hasCat
          ? `${collectionCategory} · 3D-Druck-Vorlagen · Funkonext Forge`
          : `Öffentliche 3D-Druck-Kollektionen (${countLabel} STL/3MF-Vorlagen) · Funkonext Forge`,
        description: hasCat
          ? `Kostenlose parametrische 3D-Druck-Modelle in der Kategorie ${collectionCategory} direkt im Browser anpassen und als STL/3MF herunterladen.`
          : `Durchsuche ${countLabel} kostenlose druckfertige 3D-Modelle aus 8 Kategorien: Klappboxen, Klemmbausteine, Stempel, Schilder, Ersatzteile, Wechselsysteme & Sport/Verein.`,
        canonicalPath: hasCat ? `/collections?category=${encodeURIComponent(collectionCategory)}` : "/collections",
        robots: hasQ ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1",
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: hasCat ? `${collectionCategory} · Funkonext Forge` : "Öffentliche 3D-Druck-Kollektionen",
          url: `${window.location.origin}${hasCat ? `/collections?category=${encodeURIComponent(collectionCategory)}` : "/collections"}`,
        },
      });
      return;
    }
    if (route.startsWith("/collections/") && detailItem) {
      const slug = detailItem.slug || route.replace("/collections/", "");
      const thumbPath = `/api/v1/public/collections/${encodeURIComponent(slug)}/thumbnail.png?v=v5&size=lg`;
      applyClientSeo({
        locale,
        title: `${detailItem.title} · Kostenlose 3D-Vorlage (STL/3MF) · Funkonext Forge`,
        description: `${detailItem.summary} Maße: ${detailItem.approximateDimensionsMm}. Direkt im Browser anpassen und kostenlos als STL/3MF herunterladen.`,
        canonicalPath: `/collections/${encodeURIComponent(slug)}`,
        ogType: "product",
        ogImagePath: thumbPath,
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "3DModel",
          name: detailItem.title,
          description: detailItem.summary,
          image: `${window.location.origin}${thumbPath}`,
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        },
      });
      return;
    }
    if (route === "/faq") {
      applyClientSeo({
        locale,
        title: "Häufige Fragen (FAQ) · Funkonext Forge 3D-Druck-Plattform",
        description: "Antworten zu kostenlosen 3D-Druck-Generatoren, STL/3MF-Export, Passproben, Datenschutz & Urheberrecht.",
        canonicalPath: "/faq",
        jsonLd:
          faqItems.length > 0
            ? {
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: faqItems.map((f) => ({
                  "@type": "Question",
                  name: f.question,
                  acceptedAnswer: { "@type": "Answer", text: f.answer },
                })),
              }
            : null,
      });
      return;
    }
    const legalTitles: Record<string, [string, string]> = {
      "/imprint": ["Impressum · Funkonext Forge", "Gesetzliche Anbieterkennzeichnung nach § 5 DDG."],
      "/privacy": ["Datenschutzerklärung (DSGVO) · Funkonext Forge", "Informationen zur Datenverarbeitung nach DSGVO."],
      "/terms": ["Nutzungsbedingungen · Funkonext Forge", "Nutzungsbedingungen & Rechtebestätigung von Funkonext Forge."],
      "/licenses": ["Lizenzen · Funkonext Forge", "Open-Source-, Schrift- und CC0-Icon-Lizenzen."],
      "/report-abuse": ["Rechtsverstoß melden (EU-DSA) · Funkonext Forge", "Öffentliches Notice-and-Takedown-Formular nach Art. 16 EU-DSA."],
    };
    const l = legalTitles[route];
    if (l) {
      applyClientSeo({ locale, title: l[0], description: l[1], canonicalPath: route, jsonLd: null });
    }
  }, [route, locale, collectionCategory, collectionSearch, collectionTotalAll, detailItem, faqItems]);

  const refreshAuth = React.useCallback(async () => {
    try {
      const me = await apiRequest("/auth/me");
      setCsrfToken(me.csrfToken);
      setAuth({ authenticated: Boolean(me.authenticated), user: me.user, capabilities: me.capabilities || ["public.browse"] });
    } catch {
      setAuth({ authenticated: false, capabilities: ["public.browse"] });
    }
  }, []);

  React.useEffect(() => {
    refreshAuth();
    apiRequest("/public/home")
      .then((r) => {
        setFeaturedCollections(r.featuredCollections || []);
        setCollectionTotalAll(r.publicCollectionsCount || 0);
        if (Array.isArray(r.categories)) setCollectionCategories(r.categories);
      })
      .catch(() => {});
  }, [refreshAuth]);

  const toggleCatalogViewMode = React.useCallback((next: "grid" | "list") => {
    setCatalogViewMode(next);
    try {
      localStorage.setItem("fnx-catalog-view", next);
    } catch {}
  }, []);

  const handleOpenRandomModel = React.useCallback(
    async (excludeSlug?: string) => {
      if (randomBusy) return;
      setRandomBusy(true);
      try {
        const qs = new URLSearchParams();
        if (collectionCategory && collectionCategory !== "all") qs.set("category", collectionCategory);
        if (collectionSearch.trim()) qs.set("q", collectionSearch.trim());
        if (excludeSlug) qs.set("exclude", excludeSlug);
        const res = await apiRequest(`/public/collections/random${qs.toString() ? `?${qs.toString()}` : ""}`);
        if (res?.item?.slug) {
          navigate(`/collections/${encodeURIComponent(res.item.slug)}`);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      } catch (err: any) {
        setNotice(err.message || "Kein passendes zufälliges Modell gefunden.");
      } finally {
        setRandomBusy(false);
      }
    },
    [randomBusy, collectionCategory, collectionSearch, navigate]
  );

  // Server-side paginated & searchable catalog loading across ALL 5,400+ real printable models (Home + Kollektionen)
  React.useEffect(() => {
    if (route !== "/collections" && route !== "/") return;
    let cancelled = false;
    setCollectionBusy(true);
    const timer = setTimeout(() => {
      const qs = new URLSearchParams();
      if (collectionCategory && collectionCategory !== "all") qs.set("category", collectionCategory);
      if (collectionSearch.trim()) qs.set("q", collectionSearch.trim());
      qs.set("sort", collectionSort);
      qs.set("page", String(collectionPage));
      qs.set("limit", "24");
      apiRequest(`/public/collections?${qs.toString()}`)
        .then((r) => {
          if (cancelled) return;
          setPublicCollections(r.items || []);
          setCollectionTotal(r.total ?? (r.items || []).length);
          setCollectionTotalAll(r.totalAll ?? r.total ?? (r.items || []).length);
          setCollectionTotalPages(r.totalPages ?? 1);
          if (Array.isArray(r.categories)) setCollectionCategories(r.categories);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setCollectionBusy(false);
        });
    }, collectionSearch ? 180 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [route, collectionCategory, collectionSearch, collectionSort, collectionPage, auth.authenticated]);

  // Direct detail loader for any deep-linked / paginated slug out of all 4,800+ models
  React.useEffect(() => {
    if (!route.startsWith("/collections/")) {
      setDetailItem(null);
      return;
    }
    const slug = route.replace("/collections/", "");
    const cached = publicCollections.find((c) => c.slug === slug) || featuredCollections.find((c) => c.slug === slug);
    if (cached) {
      setDetailItem(cached);
      setDetailLoading(false);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    apiRequest(`/public/collections/${encodeURIComponent(slug)}`)
      .then((r) => {
        if (!cancelled) setDetailItem(r.item || null);
      })
      .catch(() => {
        if (!cancelled) setDetailItem(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [route, publicCollections, featuredCollections]);

  React.useEffect(() => {
    localStorage.setItem("fnx-locale", locale);
    document.documentElement.lang = locale;
    apiRequest(`/public/faq?locale=${locale}`).then((r) => setFaqItems(r.items || [])).catch(() => {});
  }, [locale]);

  React.useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Lock background scroll and allow Escape to close when mobile drawer is open
  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileMenuOpen]);

  React.useEffect(() => {
    if (auth.authenticated && auth.user?.accountState === "active" && route.startsWith("/app")) {
      apiRequest("/projects").then((r) => setProjects(r.items || [])).catch(() => {});
    }
  }, [auth, route]);

  const handleLogout = async () => {
    await apiRequest("/auth/logout", { method: "POST" }).catch(() => {});
    setCsrfToken("");
    clearUserLocalRecovery();
    await refreshAuth();
    navigate("/");
  };

  const handleToggleCatalogLike = async (slug: string) => {
    if (!isMember) {
      setNotice("Melde dich kostenlos an, um Modelle zu liken, zu speichern und eigene Kollektionen anzulegen.");
      return;
    }
    try {
      const res = await apiRequest(`/catalog/${encodeURIComponent(slug)}/like`, { method: "POST" });
      setPublicCollections((prev) =>
        prev.map((c) => (c.slug === slug ? { ...c, likesCount: res.likesCount, likedByMe: res.active } : c))
      );
      setDetailItem((prev: any) => (prev?.slug === slug ? { ...prev, likesCount: res.likesCount, likedByMe: res.active } : prev));
    } catch (err: any) {
      setNotice(err.message);
    }
  };

  const handleToggleCatalogSave = async (slug: string) => {
    if (!isMember) {
      setNotice("Melde dich kostenlos an, um Modelle in deiner Merkliste zu speichern.");
      return;
    }
    try {
      const res = await apiRequest("/community/saved/toggle", {
        method: "POST",
        body: JSON.stringify({ itemType: "catalog_model", targetId: slug }),
      });
      setPublicCollections((prev) =>
        prev.map((c) => (c.slug === slug ? { ...c, savesCount: res.savesCount, savedByMe: res.active } : c))
      );
      setDetailItem((prev: any) => (prev?.slug === slug ? { ...prev, savesCount: res.savesCount, savedByMe: res.active } : prev));
      setNotice(res.active ? "Modell in deiner Merkliste (Community → Gespeichert) abgelegt." : "Modell aus deiner Merkliste entfernt.");
    } catch (err: any) {
      setNotice(err.message);
    }
  };

  const canMod = auth.capabilities.includes("moderation.access");
  const canAdmin = auth.capabilities.includes("admin.access");
  const isMember = auth.authenticated && auth.user?.accountState === "active";
  const hasModRole = isMember && (auth.user?.role === "moderator" || auth.user?.role === "admin");
  const hasAdminRole = isMember && auth.user?.role === "admin";
  const userInitials = (auth.user?.displayName || auth.user?.email || "?")
    .split(/\s+/)
    .map((p: string) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  // Guest guard on protected routes (F03)
  const isProtectedRoute = route.startsWith("/app") || route.startsWith("/moderation") || route.startsWith("/admin");
  const isStudioViewport = route.startsWith("/app/projects/") || Boolean(activeCustomizerSlug && route.startsWith("/collections/"));

  return (
    <>
      <MeshBackground enabled={meshBgEnabled} dimmed={isStudioViewport} />
      <a className="fnx-skip-link" href="#fnx-main">Zum Hauptinhalt springen</a>

      <div className="fnx-shell">
        <div
          className={`fnx-sidebar-backdrop${mobileMenuOpen ? " is-open" : ""}`}
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />

        {/* Collapsible Left Sidebar Navigation */}
        <aside
          className={`fnx-sidebar${sidebarCollapsed ? " is-collapsed" : ""}${mobileMenuOpen ? " is-mobile-open" : ""}`}
          aria-label="Seitenleiste"
        >
          <div className="fnx-sidebar-top">
            <a className="fnx-brand" href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>
              <span className="fnx-brand-mark" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2L2 7l10 5 10-5-10-5z" />
                  <path d="M2 17l10 5 10-5" />
                  <path d="M2 12l10 5 10-5" />
                </svg>
              </span>
              <span className="fnx-brand-label">{t("brand.name")}</span>
            </a>
            <button
              type="button"
              className="fnx-icon-btn fnx-side-hide fnx-sidebar-collapse-desktop"
              title={sidebarCollapsed ? "Navigation ausklappen" : "Navigation einklappen"}
              aria-label={sidebarCollapsed ? "Navigation ausklappen" : "Navigation einklappen"}
              onClick={() => toggleSidebarCollapsed()}
            >
              <PanelLeftIcon />
            </button>
            <button
              type="button"
              className="fnx-icon-btn fnx-mobile-drawer-close"
              title="Menü schließen"
              aria-label="Menü schließen"
              onClick={() => setMobileMenuOpen(false)}
            >
              ✕
            </button>
          </div>

          <div className="fnx-sidebar-scroll">
            <div className="fnx-sidebar-section">Entdecken</div>
            {/* Strict Guest Navigation: ONLY Home, Collections, FAQ (Section 15, F02) */}
            <nav className="fnx-nav" aria-label="Hauptnavigation">
              <a className="fnx-nav-link" href="/" title={t("nav.home")} aria-current={route === "/" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/"); }}>
                <HomeIcon />
                <span className="fnx-nav-text">{t("nav.home")}</span>
              </a>
              <a className="fnx-nav-link" href="/collections" title={t("nav.collections")} aria-current={route.startsWith("/collections") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/collections"); }}>
                <GridIcon />
                <span className="fnx-nav-text">{t("nav.collections")}</span>
              </a>
              <a className="fnx-nav-link" href="/faq" title={t("nav.faq")} aria-current={route === "/faq" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/faq"); }}>
                <HelpCircleIcon />
                <span className="fnx-nav-text">{t("nav.faq")}</span>
              </a>

              {isMember && (
                <>
                  <div className="fnx-sidebar-section">Studio &amp; Generatoren</div>
                  <a className="fnx-nav-link" href="/app" title={t("nav.app")} aria-current={route === "/app" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app"); }}>
                    <FolderIcon />
                    <span className="fnx-nav-text">{t("nav.app")}</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/create/labels" title={t("nav.createLabels")} aria-current={route === "/app/create/labels" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/labels"); }}>
                    <TagIcon />
                    <span className="fnx-nav-text">{t("nav.createLabels")}</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/create/spare-parts" title={t("nav.createSpareParts")} aria-current={route === "/app/create/spare-parts" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/spare-parts"); }}>
                    <WrenchIcon />
                    <span className="fnx-nav-text">{t("nav.createSpareParts")}</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/create/swap-tags" title="Wechselsysteme (Pilzkopf & mehr)" aria-current={route === "/app/create/swap-tags" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/swap-tags"); }}>
                    <SlidersIcon />
                    <span className="fnx-nav-text">Wechselsysteme</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/create/stamp-craft" title="Stempel, Walzen, Garten & Schablonen" aria-current={route === "/app/create/stamp-craft" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/stamp-craft"); }}>
                    <TagIcon />
                    <span className="fnx-nav-text">Stempel &amp; Craft</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/create/hinge-box" title="Hinge Boxen (Print-in-Place)" aria-current={route === "/app/create/hinge-box" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/hinge-box"); }}>
                    <GridIcon />
                    <span className="fnx-nav-text">Hinge Boxen</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/create/brick-builder" title="Klemmbausteine & Bauset-Builder" aria-current={route === "/app/create/brick-builder" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/brick-builder"); }}>
                    <FolderIcon />
                    <span className="fnx-nav-text">Klemmbausteine</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/create/gadgets-3d" title="3D-Körper & Gadgets (Würfel, Schach, Gyro & mehr)" aria-current={route === "/app/create/gadgets-3d" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/gadgets-3d"); }}>
                    <SlidersIcon />
                    <span className="fnx-nav-text">3D-Körper &amp; Gadgets</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/objects" title={t("nav.objects")} aria-current={route === "/app/objects" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/objects"); }}>
                    <RulerIcon />
                    <span className="fnx-nav-text">{t("nav.objects")}</span>
                  </a>
                  <a className="fnx-nav-link" href="/app/community" title={t("nav.community")} aria-current={route === "/app/community" || route.startsWith("/app/members/") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/community"); }}>
                    <UsersIcon />
                    <span className="fnx-nav-text">{t("nav.community")}</span>
                  </a>
                </>
              )}

              {(hasModRole || hasAdminRole) && <div className="fnx-sidebar-section">Team</div>}
              {hasModRole && (
                <a className="fnx-nav-link" href="/moderation" title={t("nav.moderation")} aria-current={route.startsWith("/moderation") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/moderation"); }}>
                  <ShieldIcon />
                  <span className="fnx-nav-text">{t("nav.moderation")}</span>
                  {!canMod && <LockIcon size={12} />}
                </a>
              )}
              {hasAdminRole && (
                <a className="fnx-nav-link" href="/admin" title={t("nav.admin")} aria-current={route.startsWith("/admin") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/admin"); }}>
                  <ShieldIcon />
                  <span className="fnx-nav-text">{t("nav.admin")}</span>
                  {!canAdmin && <LockIcon size={12} />}
                </a>
              )}
            </nav>
          </div>

          {/* Sidebar Footer: Profile + Settings + Auth */}
          <div className="fnx-sidebar-footer">
            {auth.authenticated ? (
              <>
                <a
                  className="fnx-sidebar-profile"
                  href="/app/profile"
                  aria-current={route === "/app/profile" ? "page" : undefined}
                  title="Mein Profil & Projekte teilen"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate("/app/profile");
                  }}
                >
                  <span className="fnx-avatar" aria-hidden="true">
                    {auth.user?.avatarUrl ? <img src={auth.user.avatarUrl} alt="" /> : userInitials}
                  </span>
                  <div className="fnx-side-hide" style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {auth.user?.displayName}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--fnx-text-muted)" }}>
                      {auth.user?.role === "admin" ? "Administrator" : auth.user?.role === "moderator" ? "Moderator" : "Mein Profil"}
                    </div>
                  </div>
                </a>
                <a
                  className="fnx-side-item"
                  href="/app/settings"
                  aria-current={route === "/app/settings" ? "page" : undefined}
                  title="Einstellungen"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate("/app/settings");
                  }}
                >
                  <SettingsIcon />
                  <span className="fnx-nav-text">Einstellungen</span>
                </a>
                <button
                  type="button"
                  className="fnx-side-item"
                  title={t("nav.logout")}
                  onClick={handleLogout}
                >
                  <LogOutIcon />
                  <span className="fnx-nav-text">{t("nav.logout")}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="fnx-side-item"
                  title={t("nav.login")}
                  onClick={() => navigate("/auth/login")}
                >
                  <LogInIcon />
                  <span className="fnx-nav-text">{t("nav.login")}</span>
                </button>
                <Button
                  size="sm"
                  variant="primary"
                  style={{ width: "100%", padding: sidebarCollapsed ? "0 8px" : undefined }}
                  title={t("nav.register")}
                  onClick={() => navigate("/auth/register")}
                >
                  <UserIcon size={15} />
                  <span className="fnx-side-hide">{t("nav.register")}</span>
                </Button>
              </>
            )}
          </div>
        </aside>

        {/* Main Shell Body: Slim Topbar with Floating Language & Theme Badges + Content + Sticky Footer */}
        <div className="fnx-shell-body">
          <header className="fnx-topbar">
            <div className="fnx-topbar-left">
              <button
                type="button"
                className="fnx-icon-btn"
                style={{ border: "1px solid var(--fnx-border)", background: "var(--fnx-surface)" }}
                aria-label="Navigation umschalten"
                title="Seitenleiste ein-/ausblenden"
                onClick={() => {
                  if (window.innerWidth <= 960) setMobileMenuOpen((v) => !v);
                  else toggleSidebarCollapsed();
                }}
              >
                <MenuIcon />
              </button>
              <a className="fnx-brand fnx-mobile-brand" href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>
                <span className="fnx-brand-mark" aria-hidden="true" style={{ width: 30, height: 30 }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2L2 7l10 5 10-5-10-5z" />
                    <path d="M2 17l10 5 10-5" />
                    <path d="M2 12l10 5 10-5" />
                  </svg>
                </span>
                <span className="fnx-brand-full">{t("brand.name")}</span>
                <span className="fnx-brand-short">Forge</span>
              </a>
            </div>

            {/* Top-Right Floating Badges: Language Flags & Theme Switcher */}
            <div className="fnx-topbar-badges">
              <LanguageMenu locale={locale} onChange={setLocale} />

              <div role="group" aria-label="Darstellung" className="fnx-pill-group">
                {(
                  [
                    ["light", <SunIcon key="l" />],
                    ["dark", <MoonIcon key="d" />],
                    ["system", <MonitorIcon key="s" />],
                  ] as const
                ).map(([m, icon]) => (
                  <button
                    key={m}
                    type="button"
                    className="fnx-icon-btn"
                    data-theme-btn={m}
                    aria-pressed={theme === m}
                    aria-label={t(`theme.${m}`)}
                    title={t(`theme.${m}`)}
                    onClick={() => setTheme(m)}
                  >
                    {icon}
                  </button>
                ))}
              </div>
            </div>
          </header>

          <main id="fnx-main" className={isStudioViewport ? "fnx-main fnx-main--fluid" : "fnx-main"}>
        {notice && <Card>{notice}</Card>}

        {/* HOME */}
        {route === "/" && (
          <div style={{ display: "grid", gap: 28 }}>
            <section className="fnx-hero">
              <Badge tone="ok">✨ {t("home.free.badge")}</Badge>
              <h1 style={{ fontSize: "clamp(30px, 4.4vw, 48px)", lineHeight: 1.12, letterSpacing: "-0.03em", margin: "14px 0 12px" }}>
                {t("home.hero.title")}
              </h1>
              <p style={{ maxWidth: "66ch", color: "var(--fnx-text-muted)", fontSize: 17, margin: 0 }}>{t("home.hero.subtitle")}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 22 }}>
                {isMember ? (
                  <>
                    <Button variant="primary" onClick={() => navigate("/app/create/labels")}>🏷️ Beschriftungen &amp; Schilder</Button>
                    <Button variant="primary" onClick={() => navigate("/app/create/spare-parts")}>⚙️ Kleine Ersatzteile</Button>
                    <Button onClick={() => navigate("/app")}>Mein Studio</Button>
                  </>
                ) : (
                  <Button variant="primary" onClick={() => navigate("/auth/register")}>✨ {t("home.hero.ctaPrimary")}</Button>
                )}
                <Button onClick={() => navigate("/collections")}>📦 {t("home.hero.ctaSecondary")}</Button>
                <Button disabled={randomBusy} onClick={() => handleOpenRandomModel()}>
                  {randomBusy ? "🎲 Würfle …" : "🎲 Zufälliges Modell"}
                </Button>
              </div>
              <div className="fnx-feature-grid">
                <div className="fnx-feature-tile">
                  <strong>🎲 3D-Körper &amp; Gadgets</strong>
                  <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", marginTop: 4 }}>Spielwürfel, 6 Schachfiguren, Gyro-Fidgets, Pfeifen &amp; Chips mit herausnehmbarem Halter.</div>
                </div>
                <div className="fnx-feature-tile">
                  <strong>🏷️ Schilder, Boxen &amp; Steine</strong>
                  <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", marginTop: 4 }}>Schilder mit QR/CSV, Print-in-Place Klappboxen, 8-mm-Klemmbausteine &amp; Stempel.</div>
                </div>
                <div className="fnx-feature-tile">
                  <strong>⚙️ Ersatzteile &amp; Wechselsysteme</strong>
                  <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", marginTop: 4 }}>Passgenaue Kappen, Stopfen, Knöpfe, Griffe &amp; Dual-Lock-Pilzkopf-Wechselsysteme.</div>
                </div>
                <div className="fnx-feature-tile">
                  <strong>🔒 100 % Kostenlos &amp; Privat</strong>
                  <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", marginTop: 4 }}>Wasserdichtes STL &amp; Mehrfarb-3MF ohne Abo, ohne Wasserzeichen, ohne Tracking.</div>
                </div>
              </div>
            </section>

            {/* HOME DISCOVERY HUB: Für dich / Top / Beliebt / Neuste + Suche + Kategorie-Filter + Kacheln/Liste + Zufällig */}
            <section aria-label="Entdecken auf der Startseite" style={{ display: "grid", gap: 14, minWidth: 0 }}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 12 }}>
                <div>
                  <h2 style={{ margin: "0 0 4px" }}>
                    Entdecken {collectionTotalAll > 0 ? `(${collectionTotalAll.toLocaleString("de-DE")} druckfertige 3D-Modelle)` : ""}
                  </h2>
                  <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                    Für dich, Top, Beliebt &amp; Neuste — direkt durchsuchbar, filterbar und als Kacheln oder Liste scrollbar.
                  </p>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  <input
                    type="search"
                    className="fnx-input fnx-search-input"
                    placeholder="5.400+ Modelle durchsuchen (Würfel, Schach, Erdbeere …)"
                    aria-label="Startseite durchsuchen"
                    value={collectionSearch}
                    onChange={(e) => {
                      setCollectionSearch(e.target.value);
                      setCollectionPage(1);
                    }}
                  />
                  <select
                    className="fnx-select"
                    style={{ width: "auto", minWidth: 185 }}
                    aria-label="Kategorie auf Startseite filtern"
                    value={collectionCategory}
                    onChange={(e) => {
                      setCollectionCategory(e.target.value);
                      setCollectionPage(1);
                    }}
                  >
                    <option value="all">Alle {collectionCategories.length || 9} Kategorien</option>
                    {collectionCategories.map((cat) => (
                      <option key={cat.name} value={cat.name}>
                        {cat.name} ({cat.count})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="fnx-filter-bar" role="group" aria-label="Sortierung auf Startseite">
                {(
                  [
                    ["for_you", "✨ Für dich"],
                    ["top", "🔥 Top"],
                    ["popular", "⭐ Beliebt"],
                    ["newest", "🆕 Neuste"],
                  ] as const
                ).map(([sKey, sLabel]) => (
                  <Button
                    key={sKey}
                    size="sm"
                    variant={collectionSort === sKey ? "primary" : "default"}
                    onClick={() => {
                      setCollectionSort(sKey);
                      setCollectionPage(1);
                    }}
                  >
                    {sLabel}
                  </Button>
                ))}
                <Button size="sm" disabled={randomBusy} onClick={() => handleOpenRandomModel()}>
                  {randomBusy ? "🎲 …" : "🎲 Zufällig"}
                </Button>
                <div className="fnx-view-toggle" role="group" aria-label="Ansicht umschalten" style={{ marginLeft: "auto" }}>
                  <button
                    type="button"
                    className={`fnx-view-btn${catalogViewMode === "grid" ? " is-active" : ""}`}
                    aria-pressed={catalogViewMode === "grid"}
                    onClick={() => toggleCatalogViewMode("grid")}
                  >
                    ⊞ Kacheln
                  </button>
                  <button
                    type="button"
                    className={`fnx-view-btn${catalogViewMode === "list" ? " is-active" : ""}`}
                    aria-pressed={catalogViewMode === "list"}
                    onClick={() => toggleCatalogViewMode("list")}
                  >
                    ☰ Liste
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                <span>
                  {collectionBusy
                    ? "Lade 3D-Vorschauen …"
                    : `${collectionTotal.toLocaleString("de-DE")} Treffer · Seite ${collectionPage} von ${collectionTotalPages}`}
                </span>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  {collectionTotalPages > 1 && (
                    <>
                      <Button size="sm" disabled={collectionPage <= 1} onClick={() => { setCollectionPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>←</Button>
                      <Button size="sm" disabled={collectionPage >= collectionTotalPages} onClick={() => { setCollectionPage((p) => Math.min(collectionTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>→</Button>
                    </>
                  )}
                  <Button size="sm" onClick={() => navigate("/collections")}>Alle {collectionCategories.length || 9} Kollektionen →</Button>
                </div>
              </div>

              {(() => {
                const homeItems = publicCollections.length > 0 ? publicCollections : featuredCollections;
                if (!collectionBusy && homeItems.length === 0) {
                  return <Card>Keine passende Vorlage für „{collectionSearch}“ gefunden.</Card>;
                }
                return catalogViewMode === "list" ? (
                  <div className="fnx-model-list">
                    {homeItems.map((c) => (
                      <div key={c.slug} className="fnx-model-row fnx-card--interactive">
                        <div className="fnx-model-row-thumb" onClick={() => navigate(`/collections/${c.slug}`)}>
                          <img
                            src={c.thumbnailUrl || `/api/v1/public/collections/${encodeURIComponent(c.slug)}/thumbnail.png?v=v5`}
                            alt={`3D-Vorschau: ${c.title}`}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="fnx-model-row-body">
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            <Badge>{c.subcategory || c.category}</Badge>
                            <Badge tone="ok">{c.approximateDimensionsMm}</Badge>
                          </div>
                          <strong style={{ fontSize: 15.5, cursor: "pointer" }} onClick={() => navigate(`/collections/${c.slug}`)}>
                            {c.title}
                          </strong>
                          <span style={{ fontSize: 13, color: "var(--fnx-text-muted)" }}>{c.summary}</span>
                        </div>
                        <div className="fnx-model-row-actions">
                          <Button size="sm" variant="primary" onClick={() => navigate(`/collections/${c.slug}`)}>3D &amp; Anpassen</Button>
                          <Button size="sm" variant={c.likedByMe ? "primary" : "default"} onClick={() => handleToggleCatalogLike(c.slug)}>
                            ♥ {c.likesCount || 0}
                          </Button>
                          {isMember && (
                            <Button size="sm" variant={c.savedByMe ? "primary" : "default"} onClick={() => handleToggleCatalogSave(c.slug)}>
                              {c.savedByMe ? "🔖" : "☆"}
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="fnx-grid fnx-grid-3">
                    {homeItems.map((c) => (
                      <Card key={c.slug} className="fnx-card--interactive">
                        <div
                          className="fnx-preview-box"
                          style={{ cursor: "pointer" }}
                          onClick={() => navigate(`/collections/${c.slug}`)}
                        >
                          <img
                            src={c.thumbnailUrl || `/api/v1/public/collections/${encodeURIComponent(c.slug)}/thumbnail.png?v=v5`}
                            alt={`3D-Vorschau: ${c.title}`}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                          <Badge>{c.subcategory || c.category}</Badge>
                          <Badge tone="ok">{c.approximateDimensionsMm}</Badge>
                        </div>
                        <h3 style={{ margin: "10px 0 6px" }}>{c.title}</h3>
                        <p style={{ margin: "0 0 12px", color: "var(--fnx-text-muted)", fontSize: 13.5 }}>{c.summary}</p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                          <Button size="sm" variant="primary" onClick={() => navigate(`/collections/${c.slug}`)}>3D &amp; Anpassen</Button>
                          <Button size="sm" variant={c.likedByMe ? "primary" : "default"} onClick={() => handleToggleCatalogLike(c.slug)}>
                            ♥ {c.likesCount || 0}
                          </Button>
                          {isMember && (
                            <Button size="sm" variant={c.savedByMe ? "primary" : "default"} onClick={() => handleToggleCatalogSave(c.slug)}>
                              {c.savedByMe ? "🔖" : "☆"}
                            </Button>
                          )}
                        </div>
                      </Card>
                    ))}
                  </div>
                );
              })()}

              {collectionTotalPages > 1 && (
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 10, paddingTop: 6 }}>
                  <Button size="sm" disabled={collectionPage <= 1} onClick={() => { setCollectionPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                    ← Vorherige Seite
                  </Button>
                  <span className="fnx-tabular" style={{ fontSize: 13.5, fontWeight: 700 }}>
                    Seite {collectionPage} / {collectionTotalPages}
                  </span>
                  <Button size="sm" variant="primary" disabled={collectionPage >= collectionTotalPages} onClick={() => { setCollectionPage((p) => Math.min(collectionTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                    Nächste Seite →
                  </Button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* PUBLIC COLLECTIONS: Vertical Category Tiles/List with 3D Sample Image -> Click Tile to open Models! */}
        {route === "/collections" && (
          <div style={{ display: "grid", gap: 16, minWidth: 0 }}>
            {collectionCategory === "all" && !collectionSearch.trim() ? (
              /* STEP 1: VERTICAL SCROLLABLE COLLECTION CATEGORY TILES OR LIST */
              <>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 12 }}>
                  <div>
                    <h1 style={{ margin: "0 0 4px" }}>{t("collections.title")}</h1>
                    <p style={{ color: "var(--fnx-text-muted)", margin: 0 }}>
                      Wähle eine der <strong>{collectionCategories.length || 9} Kollektionen</strong> (insgesamt{" "}
                      <strong>{collectionTotalAll.toLocaleString("de-DE")} druckbare 3D-Modelle</strong>) — klicke eine Kachel an, um die enthaltenen Modelle zu sehen.
                    </p>
                  </div>
                  <input
                    type="search"
                    className="fnx-input fnx-search-input"
                    placeholder="Alle 5.400+ Modelle durchsuchen (Würfel, Schach, Erdbeere, M4 …)"
                    aria-label="Kollektionen durchsuchen"
                    value={collectionSearch}
                    onChange={(e) => {
                      setCollectionSearch(e.target.value);
                      setCollectionPage(1);
                    }}
                  />
                </div>

                <div className="fnx-filter-bar" role="group" aria-label="Kollektions-Werkzeuge">
                  <Button size="sm" disabled={randomBusy} onClick={() => handleOpenRandomModel()}>
                    {randomBusy ? "🎲 Würfle …" : "🎲 Zufälliges Modell"}
                  </Button>
                  {isMember && (
                    <Button size="sm" onClick={() => navigate("/app/community")}>
                      📚 Community &amp; User-Kollektionen →
                    </Button>
                  )}
                  <div className="fnx-view-toggle" role="group" aria-label="Kollektionen als Kacheln oder Liste anzeigen" style={{ marginLeft: "auto" }}>
                    <button
                      type="button"
                      className={`fnx-view-btn${catalogViewMode === "grid" ? " is-active" : ""}`}
                      aria-pressed={catalogViewMode === "grid"}
                      onClick={() => toggleCatalogViewMode("grid")}
                    >
                      ⊞ Kacheln
                    </button>
                    <button
                      type="button"
                      className={`fnx-view-btn${catalogViewMode === "list" ? " is-active" : ""}`}
                      aria-pressed={catalogViewMode === "list"}
                      onClick={() => toggleCatalogViewMode("list")}
                    >
                      ☰ Liste
                    </button>
                  </div>
                </div>

                {catalogViewMode === "list" ? (
                  <div className="fnx-model-list" aria-label="Kollektionen als Liste">
                    {collectionCategories.map((cat) => (
                      <div
                        key={cat.name}
                        className="fnx-model-row fnx-card--interactive fnx-collection-card"
                        style={{ cursor: "pointer" }}
                        onClick={() => openCollectionCategory(cat.name)}
                      >
                        <div className="fnx-model-row-thumb">
                          <img
                            src={cat.sampleThumbnailUrl || "/api/v1/public/collections/hinge-box-klassisch/thumbnail.png?v=v5"}
                            alt={`Beispielbild ${cat.name}`}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="fnx-model-row-body">
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                            <Badge tone="ok">{cat.count.toLocaleString("de-DE")} Modelle</Badge>
                            <Badge>Kostenlos STL / 3MF</Badge>
                          </div>
                          <strong className="fnx-cat-tile-title">{cat.name}</strong>
                          <span style={{ fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                            {CATEGORY_DESCRIPTIONS[cat.name] || "Parametrische 3D-Druck-Vorlagen direkt im Browser anpassbar."}
                          </span>
                        </div>
                        <div className="fnx-model-row-actions">
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCollectionCategory(cat.name);
                            }}
                          >
                            Modelle öffnen →
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="fnx-grid fnx-grid-3" aria-label="Kollektionen als Kacheln">
                    {collectionCategories.map((cat) => (
                      <Card
                        key={cat.name}
                        className="fnx-card--interactive fnx-collection-card"
                        style={{ cursor: "pointer", display: "grid", gap: 10, alignContent: "start" }}
                        onClick={() => openCollectionCategory(cat.name)}
                      >
                        <div className="fnx-preview-box">
                          <img
                            src={cat.sampleThumbnailUrl || "/api/v1/public/collections/hinge-box-klassisch/thumbnail.png?v=v5"}
                            alt={`Beispielbild ${cat.name}`}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                          <Badge tone="ok">{cat.count.toLocaleString("de-DE")} Modelle</Badge>
                          <Badge>3D-Beispiel</Badge>
                        </div>
                        <h2 style={{ margin: 0, fontSize: 19 }}>{cat.name}</h2>
                        <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)", lineHeight: 1.5 }}>
                          {CATEGORY_DESCRIPTIONS[cat.name] || "Parametrische 3D-Druck-Vorlagen direkt im Browser anpassbar."}
                        </p>
                        <div style={{ paddingTop: 4 }}>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCollectionCategory(cat.name);
                            }}
                          >
                            Kollektion öffnen ({cat.count.toLocaleString("de-DE")}) →
                          </Button>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </>
            ) : (
              /* STEP 2: MODELS INSIDE CLICKED COLLECTION (OR GLOBAL SEARCH RESULTS) — VERTICAL SCROLLABLE GRID OR LIST */
              <>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 12 }}>
                  <div style={{ display: "grid", gap: 6 }}>
                    <div>
                      <Button
                        size="sm"
                        onClick={() => {
                          setCollectionSearch("");
                          openCollectionCategory("all");
                        }}
                      >
                        ← Alle {collectionCategories.length || 9} Kollektionen
                      </Button>
                    </div>
                    <h1 style={{ margin: 0 }}>
                      {collectionCategory !== "all" ? collectionCategory : `Suchergebnisse: „${collectionSearch}“`}
                    </h1>
                    <p style={{ color: "var(--fnx-text-muted)", margin: 0 }}>
                      {collectionCategory !== "all" && CATEGORY_DESCRIPTIONS[collectionCategory]
                        ? `${CATEGORY_DESCRIPTIONS[collectionCategory]} · `
                        : ""}
                      <strong>{collectionTotal.toLocaleString("de-DE")} druckbare 3D-Modelle</strong>
                    </p>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                    <input
                      type="search"
                      className="fnx-input fnx-search-input"
                      placeholder={
                        collectionCategory !== "all"
                          ? `In „${collectionCategory}“ suchen …`
                          : "Alle 5.400+ Modelle durchsuchen …"
                      }
                      aria-label="Modelle in Kollektion durchsuchen"
                      value={collectionSearch}
                      onChange={(e) => {
                        setCollectionSearch(e.target.value);
                        setCollectionPage(1);
                      }}
                    />
                    <select
                      className="fnx-select"
                      style={{ width: "auto", minWidth: 185 }}
                      aria-label="Kollektion wechseln"
                      value={collectionCategory}
                      onChange={(e) => openCollectionCategory(e.target.value)}
                    >
                      <option value="all">Alle Kollektionen</option>
                      {collectionCategories.map((cat) => (
                        <option key={cat.name} value={cat.name}>
                          {cat.name} ({cat.count})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="fnx-filter-bar" role="group" aria-label="Sortierung und Entdecken">
                  {(
                    [
                      ["for_you", "✨ Für dich"],
                      ["top", "🔥 Top"],
                      ["popular", "⭐ Beliebt"],
                      ["newest", "🆕 Neuste"],
                    ] as const
                  ).map(([sKey, sLabel]) => (
                    <Button
                      key={sKey}
                      size="sm"
                      variant={collectionSort === sKey ? "primary" : "default"}
                      onClick={() => {
                        setCollectionSort(sKey);
                        setCollectionPage(1);
                      }}
                    >
                      {sLabel}
                    </Button>
                  ))}
                  <Button size="sm" disabled={randomBusy} onClick={() => handleOpenRandomModel()}>
                    {randomBusy ? "🎲 Würfle …" : "🎲 Zufällig"}
                  </Button>
                  <div className="fnx-view-toggle" role="group" aria-label="Darstellung wechseln" style={{ marginLeft: "auto" }}>
                    <button
                      type="button"
                      className={`fnx-view-btn${catalogViewMode === "grid" ? " is-active" : ""}`}
                      aria-pressed={catalogViewMode === "grid"}
                      onClick={() => toggleCatalogViewMode("grid")}
                    >
                      ⊞ Kacheln
                    </button>
                    <button
                      type="button"
                      className={`fnx-view-btn${catalogViewMode === "list" ? " is-active" : ""}`}
                      aria-pressed={catalogViewMode === "list"}
                      onClick={() => toggleCatalogViewMode("list")}
                    >
                      ☰ Liste
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                  <span>
                    {collectionBusy
                      ? "Lade 3D-Vorschauen …"
                      : `${collectionTotal.toLocaleString("de-DE")} Treffer · Seite ${collectionPage} von ${collectionTotalPages}`}
                  </span>
                  {collectionTotalPages > 1 && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <Button size="sm" disabled={collectionPage <= 1} onClick={() => { setCollectionPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                        ← Zurück
                      </Button>
                      <Button size="sm" disabled={collectionPage >= collectionTotalPages} onClick={() => { setCollectionPage((p) => Math.min(collectionTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                        Weiter →
                      </Button>
                    </div>
                  )}
                </div>

                {!collectionBusy && publicCollections.length === 0 ? (
                  <Card>Keine passende Vorlage für „{collectionSearch}“ gefunden.</Card>
                ) : catalogViewMode === "list" ? (
                  <div className="fnx-model-list">
                    {publicCollections.map((c) => (
                      <div key={c.slug} className="fnx-model-row fnx-card--interactive">
                        <div className="fnx-model-row-thumb" onClick={() => navigate(`/collections/${c.slug}`)}>
                          <img
                            src={c.thumbnailUrl || `/api/v1/public/collections/${encodeURIComponent(c.slug)}/thumbnail.png?v=v5`}
                            alt={`3D-Vorschau: ${c.title}`}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="fnx-model-row-body">
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            <Badge>{c.subcategory || c.category}</Badge>
                            <Badge tone="ok">{c.approximateDimensionsMm}</Badge>
                          </div>
                          <strong style={{ fontSize: 15.5, cursor: "pointer" }} onClick={() => navigate(`/collections/${c.slug}`)}>
                            {c.title}
                          </strong>
                          <span style={{ fontSize: 13, color: "var(--fnx-text-muted)" }}>{c.summary}</span>
                        </div>
                        <div className="fnx-model-row-actions">
                          <Button size="sm" variant="primary" onClick={() => navigate(`/collections/${c.slug}`)}>3D &amp; Anpassen</Button>
                          <Button size="sm" variant={c.likedByMe ? "primary" : "default"} title="Gefällt mir" onClick={() => handleToggleCatalogLike(c.slug)}>
                            ♥ {c.likesCount || 0}
                          </Button>
                          {isMember && (
                            <>
                              <Button size="sm" variant={c.savedByMe ? "primary" : "default"} title="In Merkliste speichern" onClick={() => handleToggleCatalogSave(c.slug)}>
                                {c.savedByMe ? "🔖" : "☆"}
                              </Button>
                              <Button size="sm" title="In eigene Kollektion aufnehmen" onClick={() => setCatalogAddColTarget({ itemType: "catalog_model", targetId: c.slug, title: c.title })}>
                                ➕
                              </Button>
                              <Button size="sm" title="Verstoß melden" onClick={() => setCatalogReportTarget({ targetType: "catalog_model", targetId: c.slug, label: c.title })}>
                                🚩
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="fnx-grid fnx-grid-3">
                    {publicCollections.map((c) => (
                      <Card key={c.slug} className="fnx-card--interactive">
                        <div
                          className="fnx-preview-box"
                          style={{ cursor: "pointer" }}
                          onClick={() => navigate(`/collections/${c.slug}`)}
                        >
                          <img
                            src={c.thumbnailUrl || `/api/v1/public/collections/${encodeURIComponent(c.slug)}/thumbnail.png?v=v5`}
                            alt={`3D-Vorschau: ${c.title}`}
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                          <Badge>{c.subcategory || c.category}</Badge>
                          <Badge tone="ok">{c.approximateDimensionsMm}</Badge>
                        </div>
                        <h3 style={{ margin: "10px 0 6px" }}>{c.title}</h3>
                        <p style={{ fontSize: 13.5, color: "var(--fnx-text-muted)", margin: "0 0 12px" }}>{c.summary}</p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                          <Button size="sm" variant="primary" onClick={() => navigate(`/collections/${c.slug}`)}>3D &amp; Anpassen</Button>
                          <Button size="sm" variant={c.likedByMe ? "primary" : "default"} title="Gefällt mir" onClick={() => handleToggleCatalogLike(c.slug)}>
                            ♥ {c.likesCount || 0}
                          </Button>
                          {isMember && (
                            <>
                              <Button size="sm" variant={c.savedByMe ? "primary" : "default"} title="In Merkliste speichern" onClick={() => handleToggleCatalogSave(c.slug)}>
                                {c.savedByMe ? "🔖" : "☆"}
                              </Button>
                              <Button size="sm" title="In eigene Kollektion aufnehmen" onClick={() => setCatalogAddColTarget({ itemType: "catalog_model", targetId: c.slug, title: c.title })}>
                                ➕
                              </Button>
                              <Button size="sm" title="Verstoß melden" onClick={() => setCatalogReportTarget({ targetType: "catalog_model", targetId: c.slug, label: c.title })}>
                                🚩
                              </Button>
                            </>
                          )}
                        </div>
                      </Card>
                    ))}
                  </div>
                )}

                {collectionTotalPages > 1 && (
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 10, paddingTop: 6 }}>
                    <Button size="sm" disabled={collectionPage <= 1} onClick={() => { setCollectionPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                      ← Vorherige Seite
                    </Button>
                    <span className="fnx-tabular" style={{ fontSize: 13.5, fontWeight: 700 }}>
                      Seite {collectionPage} / {collectionTotalPages}
                    </span>
                    <Button size="sm" variant="primary" disabled={collectionPage >= collectionTotalPages} onClick={() => { setCollectionPage((p) => Math.min(collectionTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                      Nächste Seite →
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* PUBLIC COLLECTION DETAIL + FREE LIVE GUEST CUSTOMIZER */}
        {route.startsWith("/collections/") && (
          (() => {
            const slug = route.replace("/collections/", "");
            const item = detailItem;
            if (detailLoading) return <Card>Lade 3D-Vorlage …</Card>;
            if (!item) return <Card>Vorlage nicht gefunden. <Button onClick={() => navigate("/collections")}>{t("collections.back")}</Button></Card>;

            const handleSaveCopy = async () => {
              if (!isMember) {
                setReturnTo(`/collections/${slug}`);
                navigate("/auth/register");
                return;
              }
              const created = await apiRequest(`/projects/from-public/${encodeURIComponent(slug)}`, { method: "POST" });
              navigate(`/app/projects/${created.projectId}`);
            };

            if (activeCustomizerSlug === slug) {
              return (
                <React.Suspense fallback={<Card>Kostenloser Live-3D-Editor wird geladen …</Card>}>
                  <PublicCustomizerView
                    slug={slug}
                    isMember={isMember}
                    onSaveToAccount={handleSaveCopy}
                    onClose={() => setActiveCustomizerSlug(null)}
                  />
                </React.Suspense>
              );
            }

            return (
              <Card>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <Button size="sm" onClick={() => navigate("/collections")}>← {t("collections.back")}</Button>
                  <Button size="sm" disabled={randomBusy} onClick={() => handleOpenRandomModel(slug)}>
                    {randomBusy ? "🎲 Würfle …" : "🎲 Nächstes zufälliges Modell"}
                  </Button>
                </div>
                <div className="fnx-grid fnx-grid-2" style={{ marginTop: 16, alignItems: "center" }}>
                  <div className="fnx-preview-box" style={{ minHeight: 260 }}>
                    <img
                      src={`${item.thumbnailUrl || `/api/v1/public/collections/${encodeURIComponent(slug)}/thumbnail.png?v=v5`}&size=lg`}
                      alt={`3D-Vorschau: ${item.title}`}
                      decoding="async"
                    />
                  </div>
                  <div style={{ display: "grid", gap: 12 }}>
                    <Badge>{item.category}</Badge>
                    <h1 style={{ margin: 0 }}>{item.title}</h1>
                    <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>{item.summary}</p>
                    <div><strong>Einsatzbereich:</strong> {item.useCase}</div>
                    <div><strong>Ungefähre Maße:</strong> <span className="fnx-tabular">{item.approximateDimensionsMm}</span></div>
                    <div><strong>Lizenz:</strong> {item.license}</div>
                    <p style={{ fontSize: 13, color: "var(--fnx-text-muted)" }}>
                      Du kannst diese Vorlage sofort kostenlos im Browser anpassen und als STL/3MF herunterladen — ohne Konto gehen Änderungen beim Schließen verloren.
                    </p>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <Button variant="primary" onClick={() => setActiveCustomizerSlug(slug)}>
                        <SlidersIcon size={15} />
                        <span>Direkt bearbeiten (ohne Konto)</span>
                      </Button>
                      <Button onClick={handleSaveCopy}>
                        {t("collections.customize")} →
                      </Button>
                      <Button variant={item.likedByMe ? "primary" : "default"} onClick={() => handleToggleCatalogLike(slug)}>
                        ♥ {item.likesCount || 0}
                      </Button>
                      {isMember && (
                        <>
                          <Button variant={item.savedByMe ? "primary" : "default"} onClick={() => handleToggleCatalogSave(slug)}>
                            {item.savedByMe ? "🔖 Gespeichert" : "🔖 Speichern"}
                          </Button>
                          <Button onClick={() => setCatalogAddColTarget({ itemType: "catalog_model", targetId: slug, title: item.title })}>
                            ➕ In Kollektion
                          </Button>
                          <Button onClick={() => setCatalogMakeTarget({ targetType: "catalog_model", targetId: slug, title: item.title })}>
                            🖨️ Gedruckt (Make)
                          </Button>
                          <Button onClick={() => setCatalogReportTarget({ targetType: "catalog_model", targetId: slug, label: item.title })}>
                            🚩 Melden
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })()
        )}

        {/* FAQ */}
        {route === "/faq" && (
          <div className="fnx-faq-wrap">
            <header className="fnx-faq-header">
              <Badge tone="ok">Hilfe &amp; Antworten</Badge>
              <h1 style={{ margin: 0, fontSize: "clamp(26px, 3.6vw, 38px)", letterSpacing: "-0.025em" }}>{t("faq.title")}</h1>
              <p style={{ margin: 0, maxWidth: "56ch", color: "var(--fnx-text-muted)" }}>
                Alles Wichtige zu kostenlosen Druckdateien (STL &amp; 3MF), Maßen in Millimetern, Datenschutz und deinen Projekten.
              </p>
            </header>

            <div style={{ display: "grid", gap: 12 }}>
              {faqItems.map((item, idx) => (
                <details key={item.id} className="fnx-faq-item" open={idx < 2}>
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </div>

            <Card style={{ textAlign: "center", display: "grid", justifyItems: "center", gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 19 }}>Bereit zum Loslegen?</h2>
              <p style={{ margin: 0, color: "var(--fnx-text-muted)", maxWidth: "48ch" }}>
                Schau dir fertige Vorlagen in den Kollektionen an oder starte kostenlos dein eigenes 3D-Projekt.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center", marginTop: 4 }}>
                <Button variant="primary" onClick={() => navigate(isMember ? "/app" : "/auth/register")}>
                  {isMember ? "Zum Studio →" : "Kostenlos registrieren →"}
                </Button>
                <Button onClick={() => navigate("/collections")}>Kollektionen ansehen</Button>
              </div>
            </Card>
          </div>
        )}

        {/* EMAIL VERIFICATION & PASSWORD RESET LINKS FROM PRODUCTION EMAILS */}
        {route === "/auth/verify" && <EmailVerifyLinkView onNavigate={navigate} />}
        {route === "/auth/reset" && <PasswordResetLinkView onNavigate={navigate} />}

        {/* AUTH PAGES */}
        {(route === "/auth/login" || route === "/auth/register") && (
          <AuthForm
            mode={route === "/auth/login" ? "login" : "register"}
            returnTo={returnTo}
            onNavigate={navigate}
            onSuccess={async (nextTarget) => {
              await refreshAuth();
              if (nextTarget && nextTarget.startsWith("/collections/")) {
                const slug = nextTarget.replace("/collections/", "");
                const created = await apiRequest(`/projects/from-public/${encodeURIComponent(slug)}`, { method: "POST" });
                setReturnTo(null);
                navigate(`/app/projects/${created.projectId}`);
              } else {
                navigate("/app");
              }
            }}
          />
        )}

        {/* GUEST GATE ON PROTECTED ROUTES (F03) */}
        {isProtectedRoute && !auth.authenticated && (
          <Card>
            <h1>Anmeldung erforderlich</h1>
            <p>Dieser Bereich steht angemeldeten Mitgliedern kostenlos zur Verfügung.</p>
            <div style={{ display: "flex", gap: 8 }}>
              <Button variant="primary" onClick={() => { setReturnTo(route); navigate("/auth/login"); }}>Anmelden</Button>
              <Button onClick={() => { setReturnTo(route); navigate("/auth/register"); }}>Kostenlos registrieren</Button>
            </div>
          </Card>
        )}

        {isProtectedRoute && auth.authenticated && auth.user?.accountState === "pending_verification" && (
          <Card>
            <h1>E-Mail-Bestätigung ausstehend</h1>
            <p>{t("auth.verify.pending")}</p>
          </Card>
        )}

        {/* PERSONAL MEMBER STUDIO (/app) */}
        {isMember && route === "/app" && (
          <div style={{ display: "grid", gap: 16 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div>
                <h1 style={{ margin: 0 }}>Mein Studio</h1>
                <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>Gemeinsame Projektverwaltung über alle registrierten Fachmodule.</p>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <Button variant="primary" onClick={() => navigate("/app/create/labels")}>
                  + Neues Schild (Beschriftungen)
                </Button>
                <Button variant="primary" onClick={() => navigate("/app/create/spare-parts")}>
                  + Neues Ersatzteil
                </Button>
                <Button variant="primary" onClick={() => navigate("/app/create/swap-tags")}>
                  + Wechselsystem
                </Button>
                <Button variant="primary" onClick={() => navigate("/app/create/stamp-craft")}>
                  + Stempel / Craft / Walze
                </Button>
                <Button variant="primary" onClick={() => navigate("/app/create/hinge-box")}>
                  + Hinge Box
                </Button>
                <Button variant="primary" onClick={() => navigate("/app/create/brick-builder")}>
                  + Klemmbaustein-Set
                </Button>
                <Button variant="primary" onClick={() => navigate("/app/create/gadgets-3d")}>
                  + 3D-Gadget (Würfel, Schach &amp; mehr)
                </Button>
                <Button
                  onClick={async () => {
                    const created = await apiRequest("/projects", {
                      method: "POST",
                      body: JSON.stringify({ title: "Referenz-Prüfkörper", moduleId: "core-reference-coupon" }),
                    });
                    navigate(`/app/projects/${created.projectId}`);
                  }}
                >
                  + Referenz-Prüfkörper
                </Button>
              </div>
            </div>

            <DataTable
              rows={projects}
              emptyText="Noch keine Projekte vorhanden. Erstelle ein neues Projekt oder übernimm eine Vorlage aus den Kollektionen."
              columns={[
                { key: "title", header: "Projekt", render: (p) => <strong>{p.title}</strong> },
                { key: "module", header: "Modul", render: (p) => <Badge>{p.moduleId}</Badge> },
                { key: "rev", header: "Revisionen", render: (p) => <span className="fnx-tabular">#{p.revisionCounter}</span> },
                {
                  key: "open",
                  header: "Aktion",
                  render: (p) => (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <Button size="sm" onClick={() => navigate(`/app/projects/${p.id}`)}>Öffnen</Button>
                      <Button size="sm" variant="primary" onClick={() => navigate(`/app/profile?tab=share&projectId=${encodeURIComponent(p.id)}`)}>
                        Teilen
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )}

        {/* LAZY-LOADED STUDIO, MEMBER SECTIONS & TEAM WORKSPACES */}
        <React.Suspense fallback={<Card>Ansicht wird geladen …</Card>}>
          {isMember && route === "/app/create/labels" && (
            <LabelsCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/spare-parts" && (
            <SparePartsCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/swap-tags" && (
            <SwapTagsCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/stamp-craft" && (
            <StampCraftCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/hinge-box" && (
            <HingeBoxCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/brick-builder" && (
            <BrickBuilderCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/gadgets-3d" && (
            <GadgetsCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route.startsWith("/app/projects/") && (
            <StudioProjectView
              projectId={route.replace("/app/projects/", "")}
              userId={auth.user.id}
              locale={locale}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/objects" && <MemberObjectsView />}
          {isMember && route === "/app/community" && (
            <CommunityHubView
              currentUserId={auth.user.id}
              onOpenProject={(id) => navigate(`/app/projects/${id}`)}
              onOpenMember={(uid) => navigate(`/app/members/${uid}`)}
              onOpenCatalogSlug={(slug) => navigate(slug ? `/collections/${slug}` : "/collections")}
              onShareOwn={() => navigate("/app/profile?tab=share")}
            />
          )}
          {catalogReportTarget && (
            <ReportContentModal
              target={catalogReportTarget}
              onClose={() => setCatalogReportTarget(null)}
              onSubmitted={(m) => setNotice(m)}
            />
          )}
          {catalogAddColTarget && (
            <AddToCollectionModal
              target={catalogAddColTarget}
              onClose={() => setCatalogAddColTarget(null)}
              onAdded={(m) => setNotice(m)}
            />
          )}
          {catalogMakeTarget && (
            <LogMakeModal
              target={catalogMakeTarget}
              onClose={() => setCatalogMakeTarget(null)}
              onLogged={(m) => setNotice(m)}
            />
          )}
          {isMember && route.startsWith("/app/members/") && (
            <MemberPublicProfileView
              memberId={route.replace("/app/members/", "")}
              currentUserId={auth.user.id}
              onOpenProject={(id) => navigate(`/app/projects/${id}`)}
              onNavigate={navigate}
            />
          )}
          {isMember && route === "/app/profile" && (
            <MemberSettingsView
              user={auth.user}
              onRefresh={refreshAuth}
              initialTab={
                (() => {
                  const tParam = new URLSearchParams(window.location.search).get("tab");
                  if (tParam === "share" || tParam === "projects" || tParam === "security" || tParam === "privacy") {
                    return tParam;
                  }
                  return "profile";
                })()
              }
              onLocaleChange={setLocale}
              onThemeChange={setTheme}
              onNavigate={navigate}
            />
          )}
          {isMember && route === "/app/settings" && (
            <MemberAppSettingsView
              user={auth.user}
              locale={locale}
              theme={theme}
              meshBgEnabled={meshBgEnabled}
              sidebarCollapsed={sidebarCollapsed}
              onLocaleChange={setLocale}
              onThemeChange={setTheme}
              onToggleMeshBg={toggleMeshBg}
              onToggleSidebarCollapsed={toggleSidebarCollapsed}
              onNavigate={navigate}
              onRefresh={refreshAuth}
            />
          )}
          {canMod && route.startsWith("/moderation") && <ModerationWorkspace />}
          {hasModRole && !canMod && route.startsWith("/moderation") && (
            <Card>
              <h1 style={{ marginTop: 0 }}>Moderation: MFA-Bestätigung erforderlich</h1>
              <p style={{ color: "var(--fnx-text-muted)" }}>
                Dein Konto hat die Rolle <strong>{auth.user?.role}</strong>. Aus Sicherheitsgründen ist der Moderationsbereich erst nach einmaliger Bestätigung mit Zwei-Faktor-Authentifizierung (TOTP-MFA) in dieser Sitzung zugänglich.
              </p>
              <Button variant="primary" onClick={() => navigate("/app/profile?tab=security")}>
                Jetzt MFA einrichten oder bestätigen →
              </Button>
            </Card>
          )}
          {canAdmin && route.startsWith("/admin") && <AdminWorkspace />}
          {hasAdminRole && !canAdmin && route.startsWith("/admin") && (
            <Card>
              <h1 style={{ marginTop: 0 }}>Administration: MFA-Bestätigung erforderlich</h1>
              <p style={{ color: "var(--fnx-text-muted)" }}>
                Dein Konto ist als <strong>Administrator</strong> registriert. Bitte richte einmalig TOTP-MFA ein (oder gib deinen 6-stelligen Code für diese Sitzung ein), um die Admin-Konsole freizuschalten.
              </p>
              <Button variant="primary" onClick={() => navigate("/app/profile?tab=security")}>
                Jetzt MFA einrichten oder bestätigen →
              </Button>
            </Card>
          )}
          {(route === "/imprint" || route === "/privacy" || route === "/terms" || route === "/licenses" || route === "/report-abuse") && (
            <LegalPageView route={route} onNavigate={navigate} />
          )}
        </React.Suspense>
      </main>

          <footer className="fnx-footer">
            <div className="fnx-footer-inner">
              <span><strong>{t("brand.name")}</strong> · {t("brand.tagline")} · Core 1.0.0</span>
              <nav className="fnx-footer-links" aria-label="Rechtliches und Hilfe">
                <a href="/faq" onClick={(e) => { e.preventDefault(); navigate("/faq"); }}>{t("nav.faq")}</a>
                <a href="/imprint" onClick={(e) => { e.preventDefault(); navigate("/imprint"); }}>{t("footer.imprint")}</a>
                <a href="/privacy" onClick={(e) => { e.preventDefault(); navigate("/privacy"); }}>{t("footer.privacy")}</a>
                <a href="/terms" onClick={(e) => { e.preventDefault(); navigate("/terms"); }}>Nutzungsbedingungen</a>
                <a href="/licenses" onClick={(e) => { e.preventDefault(); navigate("/licenses"); }}>{t("footer.licenses")}</a>
                <a href="/report-abuse" onClick={(e) => { e.preventDefault(); navigate("/report-abuse"); }}>Rechtsverstoß melden</a>
                <a href="/auth/login" onClick={(e) => { e.preventDefault(); navigate("/auth/login"); }}>{t("footer.support")}</a>
              </nav>
            </div>
          </footer>

          {/* Smartphone Bottom Navigation Bar (<= 768px only) */}
          <nav className="fnx-mobile-bottom-nav" aria-label="Schnellnavigation Mobil">
            {isMember ? (
              <>
                <a className="fnx-bottom-tab" href="/app" aria-current={route === "/app" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app"); }}>
                  <FolderIcon size={19} />
                  <span>Studio</span>
                </a>
                <a className="fnx-bottom-tab" href="/collections" aria-current={route.startsWith("/collections") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/collections"); }}>
                  <GridIcon size={19} />
                  <span>Vorlagen</span>
                </a>
                <button type="button" className={`fnx-bottom-tab${mobileMenuOpen ? " is-active" : ""}`} onClick={() => setMobileMenuOpen((v) => !v)}>
                  <MenuIcon size={19} />
                  <span>Module</span>
                </button>
                <a className="fnx-bottom-tab" href="/app/profile" aria-current={route === "/app/profile" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/profile"); }}>
                  <UserIcon size={19} />
                  <span>Profil</span>
                </a>
              </>
            ) : (
              <>
                <a className="fnx-bottom-tab" href="/" aria-current={route === "/" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/"); }}>
                  <HomeIcon size={19} />
                  <span>{t("nav.home")}</span>
                </a>
                <a className="fnx-bottom-tab" href="/collections" aria-current={route.startsWith("/collections") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/collections"); }}>
                  <GridIcon size={19} />
                  <span>{t("nav.collections")}</span>
                </a>
                <a className="fnx-bottom-tab" href="/faq" aria-current={route === "/faq" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/faq"); }}>
                  <HelpCircleIcon size={19} />
                  <span>{t("nav.faq")}</span>
                </a>
                <a className="fnx-bottom-tab" href="/auth/login" aria-current={route.startsWith("/auth/") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/auth/login"); }}>
                  <LogInIcon size={19} />
                  <span>{t("nav.login")}</span>
                </a>
              </>
            )}
          </nav>
        </div>
      </div>
    </>
  );
}

function AuthForm({
  mode,
  returnTo,
  onNavigate,
  onSuccess,
}: {
  mode: "login" | "register";
  returnTo: string | null;
  onNavigate: (path: string) => void;
  onSuccess: (returnTo: string | null) => Promise<void>;
}) {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [acceptedPrivacy, setAcceptedPrivacy] = React.useState(false);
  const [totpCode, setTotpCode] = React.useState("");
  const [verifyToken, setVerifyToken] = React.useState("");
  const [status, setStatus] = React.useState(() => {
    const oauthErr = new URLSearchParams(window.location.search).get("oauthError");
    if (!oauthErr) return "";
    const map: Record<string, string> = {
      google_not_configured: "Google-Anmeldung ist auf dem Server noch nicht konfiguriert (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET fehlen).",
      google_cancelled: "Google-Anmeldung wurde abgebrochen.",
      invalid_state: "Sicherheitsprüfung der Google-Anmeldung abgelaufen. Bitte erneut versuchen.",
      email_unverified: "Deine Google-E-Mail-Adresse ist bei Google nicht verifiziert.",
    };
    return map[oauthErr] || "Google-Anmeldung fehlgeschlagen. Bitte erneut versuchen oder per E-Mail anmelden.";
  });
  const [googleEnabled, setGoogleEnabled] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    apiRequest("/auth/providers")
      .then((r) => setGoogleEnabled(Boolean(r.googleEnabled)))
      .catch(() => setGoogleEnabled(false));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("");
    try {
      if (mode === "register") {
        if (!acceptedPrivacy) {
          setStatus("Bitte bestätige zuerst die Kenntnisnahme von Datenschutzerklärung und Nutzungsbedingungen.");
          return;
        }
        const res = await apiRequest("/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, displayName }),
        });
        if (res.devVerificationToken) {
          setVerifyToken(res.devVerificationToken);
          setStatus("Konto erstellt! Bestätige jetzt deine E-Mail-Adresse (Dev-Token automatisch eingefügt).");
        } else {
          setStatus("Konto erstellt! Bitte bestätige den Link in deinem E-Mail-Postfach.");
        }
      } else {
        const res = await apiRequest("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password, totpCode: totpCode || undefined, returnTo }),
        });
        await onSuccess(res.returnTo || returnTo);
      }
    } catch (err: any) {
      setStatus(err.message);
    }
  };

  const confirmVerify = async () => {
    try {
      await apiRequest("/auth/verify-email", { method: "POST", body: JSON.stringify({ token: verifyToken }) });
      const res = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, returnTo }),
      });
      await onSuccess(res.returnTo || returnTo);
    } catch (err: any) {
      setStatus(err.message);
    }
  };

  return (
    <Card className="fnx-auth-card">
      <div style={{ maxWidth: 460, margin: "0 auto", display: "grid", gap: 14 }}>
        <h1 style={{ margin: 0 }}>{mode === "login" ? "Anmelden" : "Kostenlos registrieren"}</h1>

        {googleEnabled ? (
          <a
            className="fnx-google-btn"
            href={`/api/v1/auth/google${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
          >
            <GoogleIcon />
            <span>{mode === "login" ? "Mit Google anmelden" : "Mit Google registrieren"}</span>
          </a>
        ) : (
          <div style={{ display: "grid", gap: 4 }}>
            <button type="button" className="fnx-google-btn" disabled>
              <GoogleIcon />
              <span>Mit Google anmelden</span>
            </button>
            {googleEnabled === false && (
              <span style={{ fontSize: 12, color: "var(--fnx-text-muted)", textAlign: "center" }}>
                Google-OAuth wird automatisch aktiv, sobald <code>GOOGLE_CLIENT_ID</code> &amp; <code>GOOGLE_CLIENT_SECRET</code> in Render hinterlegt sind.
              </span>
            )}
          </div>
        )}

        <div className="fnx-divider">oder mit E-Mail &amp; Passwort</div>

        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          {mode === "register" && (
            <ParameterField id="auth-name" label="Anzeigename">
              <input id="auth-name" className="fnx-input" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </ParameterField>
          )}
          <ParameterField id="auth-email" label="E-Mail-Adresse">
            <input id="auth-email" type="email" className="fnx-input" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </ParameterField>
          <ParameterField id="auth-pass" label="Passwort (mind. 10 Zeichen)">
            <input id="auth-pass" type="password" className="fnx-input" required minLength={10} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
          </ParameterField>
          {mode === "login" && (
            <ParameterField id="auth-totp" label="MFA-Code (optional für Standard-Nutzer, Pflicht für Team)">
              <input id="auth-totp" className="fnx-input fnx-tabular" inputMode="numeric" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="6-stellig" />
            </ParameterField>
          )}
          {mode === "register" && (
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, color: "var(--fnx-text-muted)" }}>
              <input
                id="auth-privacy"
                type="checkbox"
                checked={acceptedPrivacy}
                onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>
                Ich habe die{" "}
                <a href="/privacy" onClick={(e) => { e.preventDefault(); onNavigate("/privacy"); }}>Datenschutzerklärung</a>{" "}
                und{" "}
                <a href="/terms" onClick={(e) => { e.preventDefault(); onNavigate("/terms"); }}>Nutzungsbedingungen</a>{" "}
                zur Kenntnis genommen (kein Tracking; nach Login wird ein technisch notwendiges Sitzungs-Cookie gesetzt).
              </span>
            </label>
          )}
          <Button type="submit" variant="primary">{mode === "login" ? "Anmelden" : "Konto erstellen"}</Button>
        </form>
        {verifyToken && (
          <div style={{ display: "grid", gap: 8, padding: 12, borderRadius: 10, background: "var(--fnx-surface-muted)" }}>
            <ParameterField id="auth-vtok" label="E-Mail-Bestätigungstoken">
              <input id="auth-vtok" className="fnx-input" value={verifyToken} onChange={(e) => setVerifyToken(e.target.value)} />
            </ParameterField>
            <Button variant="primary" onClick={confirmVerify}>E-Mail bestätigen &amp; direkt anmelden</Button>
          </div>
        )}
        {status && <p role="status" style={{ margin: 0 }}>{status}</p>}
      </div>
    </Card>
  );
}

function EmailVerifyLinkView({ onNavigate }: { onNavigate: (p: string) => void }) {
  const [state, setState] = React.useState<"loading" | "ok" | "error">("loading");
  const [msg, setMsg] = React.useState("E-Mail-Adresse wird bestätigt …");

  React.useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token") || "";
    if (!token) {
      setState("error");
      setMsg("Kein Bestätigungstoken in der URL enthalten.");
      return;
    }
    apiRequest("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) })
      .then(() => {
        setState("ok");
        setMsg("E-Mail-Adresse erfolgreich bestätigt! Du kannst dich jetzt anmelden.");
      })
      .catch((err: any) => {
        setState("error");
        setMsg(err.message || "Bestätigung fehlgeschlagen oder Link abgelaufen.");
      });
  }, []);

  return (
    <Card>
      <div style={{ maxWidth: 480, margin: "0 auto", display: "grid", gap: 12 }}>
        <h1 style={{ margin: 0 }}>E-Mail-Bestätigung</h1>
        <p role="status">{msg}</p>
        <div style={{ display: "flex", gap: 8 }}>
          <Button variant="primary" onClick={() => onNavigate("/auth/login")}>Zur Anmeldung</Button>
          {state === "error" && <Button onClick={() => onNavigate("/auth/register")}>Zur Registrierung</Button>}
        </div>
      </div>
    </Card>
  );
}

function PasswordResetLinkView({ onNavigate }: { onNavigate: (p: string) => void }) {
  const [newPassword, setNewPassword] = React.useState("");
  const [msg, setMsg] = React.useState("");
  const token = new URLSearchParams(window.location.search).get("token") || "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/auth/password/reset-confirm", {
        method: "POST",
        body: JSON.stringify({ token, newPassword }),
      });
      setMsg("Passwort wurde erfolgreich geändert. Du kannst dich jetzt anmelden.");
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <Card>
      <div style={{ maxWidth: 460, margin: "0 auto", display: "grid", gap: 12 }}>
        <h1 style={{ margin: 0 }}>Neues Passwort festlegen</h1>
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <ParameterField id="reset-pass" label="Neues Passwort (mind. 10 Zeichen)">
            <input id="reset-pass" type="password" className="fnx-input" required minLength={10} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </ParameterField>
          <Button type="submit" variant="primary">Passwort speichern</Button>
        </form>
        {msg && <p role="status">{msg}</p>}
        <Button size="sm" onClick={() => onNavigate("/auth/login")}>Zur Anmeldung</Button>
      </div>
    </Card>
  );
}
