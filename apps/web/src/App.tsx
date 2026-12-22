import React from "react";
import { resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { DeleteProjectDialog } from "./DeleteContent.js";
import {
  categoryLabel,
  modelNotice,
  moduleLabel,
  resolveSelectableLocale,
  translate,
  type Capability,
  type LocaleCode,
  type ThemeMode,
  textLocale
} from "@funkonext/contracts";
import { Badge, Button, Card, DataTable, Dialog, isKnownRoute, readShareCode, claimChunkAutoReload, formatLongDateDe } from "@funkonext/ui/primitives";
import { ErrorBoundary, NotFoundView } from "./ErrorBoundary.js";
import { activateLocale, activeLocale } from "./i18n/index.js";
import { apiRequest, clearUserLocalRecovery, countUnsavedDrafts, duplicateProject, setSession, setSessionChangedHandler } from "./api.js";
import { AuthForm, EmailVerifyLinkView, PasswordResetLinkView, PendingVerificationCard } from "./AuthViews.js";
import { readSetting, writeSetting } from "./browser-settings.js";
import { useOnce } from "./once.js";
import { applyClientSeo } from "./seo-client.js";
import { GENERATORS } from "./generators.js";
import {
  clearGuestDraft,
  clearGuestDraftMemory,
  clearPendingSave,
  interruptPendingSave,
  loadGuestDraft,
  readPendingSave,
  setPendingSave,
  type PendingSave,
} from "./guest-draft.js";
import {
  FolderIcon,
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
  RulerIcon,
  ServerIcon,
  SettingsIcon,
  ShieldIcon,
  SlidersIcon,
  SunIcon,
  UserIcon,
  UsersIcon,
  WrenchIcon,
  MessageIcon,
} from "./Icons.js";
import { NotificationBell } from "./NotificationBell.js";
import { MeshBackground } from "./MeshBackground.js";
import {
  CatalogEmptyState,
  CatalogModelsView,
  CatalogPagination,
  CollectionCategoryView,
  DiscoveryToolbar,
  SubcategoryRail,
  getCategoryMeta,
  type CatalogModelItem,
} from "./CatalogCards.js";
import { ForgeFileImport } from "./ForgeFileImport.js";
import { ShareModal, type ShareTarget } from "./ShareModal.js";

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
const GamesCreateView = React.lazy(() =>
  import("./GamesStudioView.js").then((m) => ({ default: m.GamesCreateView }))
);
const KeychainCreateView = React.lazy(() =>
  import("./KeychainStudioView.js").then((m) => ({ default: m.KeychainCreateView }))
);
const DinSignsCreateView = React.lazy(() =>
  import("./DinAndOrganizerStudioViews.js").then((m) => ({ default: m.DinSignsCreateView }))
);
const OrganizerCreateView = React.lazy(() =>
  import("./DinAndOrganizerStudioViews.js").then((m) => ({ default: m.OrganizerCreateView }))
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
const CommunityPostView = React.lazy(() =>
  import("./CommunityPostView.js").then((m) => ({ default: m.CommunityPostView }))
);
const DecisionsView = React.lazy(() =>
  import("./DecisionsView.js").then((m) => ({ default: m.DecisionsView }))
);
const NotificationsView = React.lazy(() =>
  import("./NotificationsView.js").then((m) => ({ default: m.NotificationsView }))
);
const SupportView = React.lazy(() =>
  import("./SupportView.js").then((m) => ({ default: m.SupportView }))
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
  import("./ModerationWorkspace.js").then((m) => ({ default: m.ModerationWorkspace }))
);
const AdminWorkspace = React.lazy(() =>
  import("./TeamWorkspaces.js").then((m) => ({ default: m.AdminWorkspace }))
);
const LegalPageView = React.lazy(() =>
  import("./LegalPages.js").then((m) => ({ default: m.LegalPageView }))
);
const ParacordView = React.lazy(() =>
  import("./paracord/ParacordView.js").then((m) => ({ default: m.ParacordView }))
);
const CabinetView = React.lazy(() =>
  import("./cabinet/CabinetView.js").then((m) => ({ default: m.CabinetView }))
);

function applyTheme(mode: ThemeMode) {
  writeSetting("fnx-theme", mode);
  const dark = mode === "dark" || (mode === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/** Shown where a list would otherwise look empty although it only could not be loaded. */
function LoadErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card role="alert" style={{ display: "grid", gap: 10, justifyItems: "start" }}>
      <p style={{ margin: 0 }}>{message}</p>
      <Button size="sm" onClick={onRetry}>Erneut versuchen</Button>
    </Card>
  );
}

/** Tab title of the pages behind the sign-in, so that several open tabs can be told apart. */
function memberPageTitle(route: string): string {
  const titles: Record<string, string> = {
    "/auth/login": "Anmelden",
    "/auth/register": "Kostenlos registrieren",
    "/auth/verify": "E-Mail bestätigen",
    "/auth/reset": "Neues Passwort festlegen",
    "/app": "Mein Studio",
    "/app/objects": "Meine Gegenstände",
    "/app/community": "Community",
    "/app/profile": "Mein Profil",
    "/app/settings": "Einstellungen",
    "/app/notifications": "Benachrichtigungen",
    "/app/decisions": "Entscheidungen",
    "/app/support": "Support",
  };
  const generator = GENERATORS.find((g) => g.path === route);
  if (generator) return `${generator.label} erstellen`;
  if (route.startsWith("/app/projects/")) return "Projekt bearbeiten";
  if (route.startsWith("/app/members/")) return "Mitglied";
  if (route.startsWith("/app/community/posts/")) return "Beitrag";
  if (route.startsWith("/moderation")) return "Moderation";
  if (route.startsWith("/admin")) return "Administration";
  return titles[route] ?? "Mein Studio";
}

export function App() {
  const once = useOnce();
  const [route, setRoute] = React.useState(() => window.location.pathname);
  const [search, setSearch] = React.useState(() => window.location.search);
  // Gespeicherte, (noch) nicht angebotene Sprachwahl fällt sauber auf Deutsch zurück.
  const [locale, setLocale] = React.useState<LocaleCode>(activeLocale);
  // Neue Gäste folgen der Systemeinstellung (hell/dunkel); eine bewusste Wahl bleibt gespeichert.
  const [theme, setTheme] = React.useState<ThemeMode>(() => {
    const saved = readSetting("fnx-theme");
    return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
  });
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(() => readSetting("fnx-sidebar-collapsed") === "1");
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [meshBgEnabled, setMeshBgEnabled] = React.useState(() => readSetting("fnx-mesh-bg") !== "0");
  const [activeCustomizerSlug, setActiveCustomizerSlug] = React.useState<string | null>(null);
  const [auth, setAuth] = React.useState<{ authenticated: boolean; user?: any; capabilities: Capability[] }>({
    authenticated: false,
    capabilities: ["public.browse"],
  });
  const [publicCollections, setPublicCollections] = React.useState<any[]>([]);
  const [featuredCollections, setFeaturedCollections] = React.useState<any[]>([]);
  const [collectionCategories, setCollectionCategories] = React.useState<
    Array<{ name: string; count: number; sampleSlug?: string; sampleThumbnailUrl?: string; subcategories?: Array<{ name: string; count: number }> }>
  >([]);
  const [collectionTotal, setCollectionTotal] = React.useState(0);
  const [collectionTotalAll, setCollectionTotalAll] = React.useState(0);
  const [collectionPage, setCollectionPage] = React.useState(1);
  const [collectionTotalPages, setCollectionTotalPages] = React.useState(1);
  const [collectionBusy, setCollectionBusy] = React.useState(false);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [catalogError, setCatalogError] = React.useState("");
  /** Counts up with every "Erneut versuchen"; all lists load again. */
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  const retryLoading = () => setLoadAttempt((n) => n + 1);
  const [randomBusy, setRandomBusy] = React.useState(false);
  const [catalogViewMode, setCatalogViewMode] = React.useState<"grid" | "list">(() => {
    if (typeof window === "undefined") return "grid";
    return readSetting("fnx-catalog-view") === "list" ? "list" : "grid";
  });
  const [collectionSearch, setCollectionSearch] = React.useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("q") || "";
  });
  const [collectionCategory, setCollectionCategory] = React.useState(() => {
    if (typeof window === "undefined") return "all";
    return new URLSearchParams(window.location.search).get("category") || "all";
  });
  const [collectionSubcategory, setCollectionSubcategory] = React.useState(() => {
    if (typeof window === "undefined") return "all";
    return new URLSearchParams(window.location.search).get("subcategory") || "all";
  });
  const [shareTarget, setShareTarget] = React.useState<ShareTarget | null>(null);
  const [collectionSort, setCollectionSort] = React.useState<"for_you" | "top" | "popular" | "newest">("for_you");
  const [detailItem, setDetailItem] = React.useState<any | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [detailError, setDetailError] = React.useState("");
  const [catalogReportTarget, setCatalogReportTarget] = React.useState<{ targetType: "catalog_model"; targetId: string; label: string } | null>(null);
  const [catalogAddColTarget, setCatalogAddColTarget] = React.useState<{ itemType: "catalog_model"; targetId: string; title: string } | null>(null);
  const [catalogMakeTarget, setCatalogMakeTarget] = React.useState<{ targetType: "catalog_model"; targetId: string; title: string } | null>(null);
  const [faqItems, setFaqItems] = React.useState<any[]>([]);
  const [projects, setProjects] = React.useState<any[]>([]);
  const [projectsState, setProjectsState] = React.useState<"loading" | "ready" | "error">("loading");
  const [logoutAsk, setLogoutAsk] = React.useState(0);
  const [projectToDelete, setProjectToDelete] = React.useState<{ id: string; title: string } | null>(null);
  const [returnTo, setReturnTo] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState("");
  const [authChecked, setAuthChecked] = React.useState(false);
  const [pendingClaim, setPendingClaim] = React.useState<PendingSave | null>(null);

  const t = (key: string) => translate(locale, key);
  const changeLocale = React.useCallback((next: LocaleCode) => {
    activateLocale(next).then(
      (current) => {
        if (!current) return;
        setLocale(next);
        writeSetting("fnx-locale", next);
      },
      () => setNotice("Die Sprache ließ sich gerade nicht laden. Bitte versuche es noch einmal.")
    );
  }, []);

  const toggleSidebarCollapsed = React.useCallback((next?: boolean) => {
    setSidebarCollapsed((prev) => {
      const v = typeof next === "boolean" ? next : !prev;
      writeSetting("fnx-sidebar-collapsed", v ? "1" : "0");
      return v;
    });
  }, []);

  const toggleMeshBg = React.useCallback((next: boolean) => {
    setMeshBgEnabled(next);
    writeSetting("fnx-mesh-bg", next ? "1" : "0");
  }, []);

  const navigate = React.useCallback((nextPath: string) => {
    const [rawPath, rawQuery] = nextPath.split("?");
    const cleanPath = rawPath || "/";
    if (window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    // Startseite und Kollektionen teilen sich Suche und Filter; jede Seite beginnt mit ihren eigenen.
    if (cleanPath === "/collections" || cleanPath === "/") {
      const sp = new URLSearchParams(rawQuery || "");
      setCollectionCategory(sp.get("category") || "all");
      setCollectionSubcategory(sp.get("subcategory") || "all");
      setCollectionSearch(sp.get("q") || "");
      setCollectionPage(1);
    }
    setSearch(rawQuery ? `?${rawQuery}` : "");
    setRoute(cleanPath);
    setMobileMenuOpen(false);
    if (!cleanPath.startsWith("/collections/")) setActiveCustomizerSlug(null);
    setNotice("");
  }, []);

  const openCollectionCategory = React.useCallback((catName: string, subName = "all") => {
    setCollectionCategory(catName);
    setCollectionSubcategory(catName === "all" ? "all" : subName);
    setCollectionPage(1);
    const qs = new URLSearchParams();
    if (catName !== "all") qs.set("category", catName);
    if (catName !== "all" && subName && subName !== "all") qs.set("subcategory", subName);
    const nextUrl = qs.toString() ? `/collections?${qs.toString()}` : "/collections";
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.pushState(null, "", nextUrl);
    }
    setRoute("/collections");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openModelShare = React.useCallback((item: CatalogModelItem | any) => {
    setShareTarget({
      path: `/collections/${encodeURIComponent(item.slug)}`,
      title: item.title,
      summary: item.summary,
      badge: item.subcategory || item.category,
      dimensions: item.approximateDimensionsMm,
      thumbnailUrl: resolveThumbnailUrl(item, "collection"),
    });
  }, []);

  React.useEffect(() => {
    const onPop = () => {
      setRoute(window.location.pathname);
      setSearch(window.location.search);
      if (window.location.pathname === "/collections" || window.location.pathname === "/") {
        const sp = new URLSearchParams(window.location.search);
        setCollectionCategory(sp.get("category") || "all");
        setCollectionSubcategory(sp.get("subcategory") || "all");
        setCollectionSearch(sp.get("q") || "");
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Fehlt nach einem Deploy ein Chunk, lädt Vite-Preload dies als Ereignis: einmalig automatisch neu laden.
  React.useEffect(() => {
    const onPreloadError = (event: Event) => {
      let storage: Storage | null = null;
      try {
        storage = window.sessionStorage;
      } catch {}
      if (claimChunkAutoReload(storage)) {
        event.preventDefault();
        window.location.reload();
      }
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => window.removeEventListener("vite:preloadError", onPreloadError);
  }, []);

  const modelCountText = collectionTotalAll.toLocaleString(textLocale());

  // Client-side SPA SEO synchronization (title, description, canonical, robots, Open Graph & JSON-LD)
  React.useEffect(() => {
    if (!isKnownRoute(route)) {
      applyClientSeo({
        locale,
        title: "Seite nicht gefunden · Funkonext Forge",
        description: "Diese Seite gibt es nicht.",
        canonicalPath: "/",
        robots: "noindex, nofollow",
        jsonLd: null,
      });
      return;
    }
    if (/^\/(app|auth|moderation|admin)(\/|$)/.test(route)) {
      applyClientSeo({
        locale,
        title: `${memberPageTitle(route)} · Funkonext Forge`,
        description: "Persönlicher 3D-Druck-Arbeitsbereich von Funkonext Forge.",
        canonicalPath: route,
        robots: "noindex, nofollow",
        jsonLd: null,
      });
      return;
    }
    // Until the number of models is known, the title from the server stays
    if ((route === "/" || route === "/collections") && collectionTotalAll === 0) return;
    if (route === "/") {
      applyClientSeo({
        locale,
        title: `Funkonext Forge · Kostenlose 3D-Druck-Generatoren & ${modelCountText} STL/3MF-Vorlagen`,
        description:
          "100 % kostenlose parametrische 3D-Druck-Plattform für FDM-Drucker: Schilder, Klappboxen, 8-mm-Klemmbausteine, Stempel, Ersatzteile & Wechselsysteme direkt im Browser anpassen und als STL/3MF herunterladen.",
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
          ? `${categoryLabel(collectionCategory)} · 3D-Druck-Vorlagen · Funkonext Forge`
          : `Öffentliche 3D-Druck-Kollektionen (${modelCountText} STL/3MF-Vorlagen) · Funkonext Forge`,
        description: hasCat
          ? `Kostenlose parametrische 3D-Druck-Modelle in der Kategorie ${categoryLabel(collectionCategory)} direkt im Browser anpassen und als STL/3MF herunterladen.`
          : `Durchsuche ${modelCountText} kostenlose druckfertige 3D-Modelle aus ${collectionCategories.length || 11} Kategorien: Klappboxen, Klemmbausteine, Stempel, Schilder, Ersatzteile, Wechselsysteme & Sport/Verein.`,
        canonicalPath: hasCat ? `/collections?category=${encodeURIComponent(collectionCategory)}` : "/collections",
        robots: hasQ ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1",
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: hasCat ? `${categoryLabel(collectionCategory)} · Funkonext Forge` : "Öffentliche 3D-Druck-Kollektionen",
          url: `${window.location.origin}${hasCat ? `/collections?category=${encodeURIComponent(collectionCategory)}` : "/collections"}`,
        },
      });
      return;
    }
    if (route.startsWith("/collections/") && detailItem) {
      const slug = detailItem.slug || route.replace("/collections/", "");
      const thumbPath = resolveThumbnailUrl({ slug, thumbnailUrl: detailItem.thumbnailUrl }, "collection", "lg");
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
    if (route === "/paracord") {
      applyClientSeo({
        locale,
        title: "Paracord-Werkstatt · Knoten und Flechtmuster in 3D · Funkonext Forge",
        description:
          "13 Paracord-Techniken Schritt für Schritt in 3D, Übungsbrett, freies Flechten und Schnurrechner für Zuschnitt und Musterzettel. Kostenlos und ohne Anmeldung.",
        canonicalPath: "/paracord",
        jsonLd: null,
      });
      return;
    }
    if (route === "/schrank") {
      applyClientSeo({
        locale,
        title: "Schrank Forge · Schubladen-Einsätze planen und drucken · Funkonext Forge",
        description:
          "Schubladen und Schränke mit druckbaren Einsätzen planen: zehn Modultypen, Vorlagen, Prüfung von Platz und Druckbett, Bodenmatte in Kacheln und Druckpaket mit 3MF, STL und Stückliste für jeden Drucker.",
        canonicalPath: "/schrank",
        jsonLd: null,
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
  }, [route, locale, collectionCategory, collectionCategories.length, collectionSearch, collectionTotalAll, modelCountText, detailItem, faqItems]);

  const refreshAuth = React.useCallback(async () => {
    try {
      const me = await apiRequest("/auth/me");
      setSession(me);
      setAuth({ authenticated: Boolean(me.authenticated), user: me.user, capabilities: me.capabilities || ["public.browse"] });
      return Boolean(me.authenticated);
    } catch {
      // Not reachable for a moment does not mean signed out
      return null;
    } finally {
      setAuthChecked(true);
    }
  }, []);

  React.useEffect(() => {
    setSessionChangedHandler(() => {
      void refreshAuth().then((signedIn) => {
        if (signedIn === false) setNotice("Deine Sitzung ist abgelaufen. Melde dich wieder an; nicht gespeicherte Änderungen an deinen Projekten sind in diesem Browser noch da.");
        else if (signedIn) setNotice("In einem anderen Tab ist jetzt ein anderes Konto angemeldet. Diese Seite zeigt nun dessen Bereich.");
      });
    });
    return () => setSessionChangedHandler(() => {});
  }, [refreshAuth]);

  React.useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  React.useEffect(() => {
    apiRequest("/public/home")
      .then((r) => {
        setFeaturedCollections(r.featuredCollections || []);
        setCollectionTotalAll(r.publicCollectionsCount || 0);
        if (Array.isArray(r.categories)) setCollectionCategories(r.categories);
      })
      // The list below asks for the same numbers and reports the error
      .catch(() => {});
  }, [loadAttempt]);

  const toggleCatalogViewMode = React.useCallback((next: "grid" | "list") => {
    setCatalogViewMode(next);
    writeSetting("fnx-catalog-view", next);
  }, []);

  const handleOpenRandomModel = React.useCallback(
    async (excludeSlug?: string) => {
      if (randomBusy) return;
      setRandomBusy(true);
      try {
        const qs = new URLSearchParams();
        if (collectionCategory && collectionCategory !== "all") qs.set("category", collectionCategory);
        if (collectionSubcategory && collectionSubcategory !== "all") qs.set("subcategory", collectionSubcategory);
        if (collectionSearch.trim()) {
          qs.set("q", collectionSearch.trim());
          if (locale !== "de") qs.set("lang", locale);
        }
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
    [randomBusy, collectionCategory, collectionSubcategory, collectionSearch, locale, navigate]
  );

  // Server-side paginated & searchable catalog loading across all printable models (Home + Kollektionen)
  React.useEffect(() => {
    if (route !== "/collections" && route !== "/") return;
    let cancelled = false;
    setCollectionBusy(true);
    const timer = setTimeout(() => {
      const qs = new URLSearchParams();
      if (collectionCategory && collectionCategory !== "all") qs.set("category", collectionCategory);
      if (collectionSubcategory && collectionSubcategory !== "all") qs.set("subcategory", collectionSubcategory);
      if (collectionSearch.trim()) {
        qs.set("q", collectionSearch.trim());
        if (locale !== "de") qs.set("lang", locale);
      }
      qs.set("sort", collectionSort);
      qs.set("page", String(collectionPage));
      qs.set("limit", route === "/" ? "12" : "24");
      apiRequest(`/public/collections?${qs.toString()}`)
        .then((r) => {
          if (cancelled) return;
          setPublicCollections(r.items || []);
          setCollectionTotal(r.total ?? (r.items || []).length);
          setCollectionTotalAll(r.totalAll ?? r.total ?? (r.items || []).length);
          setCollectionTotalPages(r.totalPages ?? 1);
          if (Array.isArray(r.categories)) setCollectionCategories(r.categories);
          setCatalogLoaded(true);
          setCatalogError("");
        })
        .catch((err: Error) => {
          if (!cancelled) setCatalogError(err.message);
        })
        .finally(() => {
          if (!cancelled) setCollectionBusy(false);
        });
    }, collectionSearch ? 180 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [route, locale, collectionCategory, collectionSubcategory, collectionSearch, collectionSort, collectionPage, auth.authenticated, loadAttempt]);

  // Direct detail loader for any deep-linked / paginated slug
  React.useEffect(() => {
    if (!route.startsWith("/collections/")) {
      setDetailItem(null);
      return;
    }
    setDetailError("");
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
      .catch((err: Error & { status?: number }) => {
        if (cancelled) return;
        setDetailItem(null);
        if (err.status !== 404) setDetailError(err.message);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [route, publicCollections, featuredCollections, loadAttempt]);

  /** From the menu at the top. Mails are written in the language of the account, so it has to know. */
  const chooseLocale = (next: LocaleCode) => {
    changeLocale(next);
    if (!auth.authenticated || auth.user?.locale === next) return;
    apiRequest("/auth/preferences", { method: "PATCH", body: JSON.stringify({ locale: next }) }).then(refreshAuth, () => {});
  };

  React.useEffect(() => {
    document.documentElement.lang = locale;
    apiRequest("/public/faq").then((r) => setFaqItems(r.items || [])).catch(() => {});
  }, [locale]);

  React.useEffect(() => {
    applyTheme(theme);
    if (theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  // Auf Smartphone/Tablet ist die Seitenleiste ein Schubfach; geschlossen darf sie nicht per Tastatur erreichbar sein.
  const [isMobileNav, setIsMobileNav] = React.useState(() => window.matchMedia?.("(max-width: 960px)").matches ?? false);
  React.useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 960px)");
    const onChange = () => setIsMobileNav(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Arrow keys move between the tabs of a tab list, wherever one is shown
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      const tab = step && e.target instanceof Element ? e.target.closest<HTMLElement>('[role="tab"]') : null;
      const tabs = [...(tab?.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)') ?? [])];
      if (!tab || tabs.length < 2) return;
      e.preventDefault();
      const next = tabs[(tabs.indexOf(tab as HTMLButtonElement) + step + tabs.length) % tabs.length]!;
      next.focus();
      next.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Lock background scroll, allow Escape to close, move focus into the drawer and back when mobile drawer is open
  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.querySelector<HTMLElement>(".fnx-sidebar .fnx-mobile-drawer-close")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [mobileMenuOpen]);

  React.useEffect(() => {
    if (auth.authenticated && auth.user?.accountState === "active" && route.startsWith("/app")) {
      apiRequest("/projects")
        .then((r) => {
          setProjects(r.items || []);
          setProjectsState("ready");
        })
        .catch(() => setProjectsState("error"));
    }
  }, [auth, route, loadAttempt]);

  const logout = () =>
    once("logout", async () => {
      const userId = auth.user?.id;
      setLogoutAsk(0);
      try {
        await apiRequest("/auth/logout", { method: "POST" });
      } catch (err: any) {
        // Already signed out is fine; otherwise the session is still valid and must not look closed
        if (err.status !== 401) {
          setNotice(`Du bist noch angemeldet. Das Abmelden hat nicht geklappt: ${err.message}`);
          return;
        }
      }
      setSession();
      if (userId) clearUserLocalRecovery(userId);
      clearGuestDraftMemory();
      setProjects([]);
      setProjectsState("loading");
      setAuth({ authenticated: false, capabilities: ["public.browse"] });
      await refreshAuth();
      navigate("/");
    });

  /** Signing out removes unsaved values from this browser, so ask before that. */
  const handleLogout = () => {
    const unsaved = auth.user ? countUnsavedDrafts(auth.user.id) : 0;
    if (unsaved > 0) setLogoutAsk(unsaved);
    else void logout();
  };

  const patchCatalogItem = (slug: string, patch: Record<string, unknown>) => {
    const apply = (list: any[]) => list.map((c) => (c.slug === slug ? { ...c, ...patch } : c));
    setPublicCollections(apply);
    setFeaturedCollections(apply);
    setDetailItem((prev: any) => (prev?.slug === slug ? { ...prev, ...patch } : prev));
  };

  const handleToggleCatalogLike = async (slug: string) => {
    if (!isMember) {
      setNotice("Melde dich kostenlos an, um Modelle zu liken, zu speichern und eigene Kollektionen anzulegen.");
      return;
    }
    try {
      const res = await apiRequest(`/catalog/${encodeURIComponent(slug)}/like`, { method: "POST" });
      patchCatalogItem(slug, { likesCount: res.likesCount, likedByMe: res.active });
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
      patchCatalogItem(slug, { savesCount: res.savesCount, savedByMe: res.active });
      setNotice(res.active ? "Modell in deiner Merkliste (Community → Gespeichert) abgelegt." : "Modell aus deiner Merkliste entfernt.");
    } catch (err: any) {
      setNotice(err.message);
    }
  };

  /** Legt aus einer Vorlage ein Projekt an; `parameters` sind die schon angepassten Werte. */
  const createProjectFromTemplate = (slug: string, parameters: Record<string, any> | null) =>
    once("create-project", async () => {
      const created = await apiRequest(`/projects/from-public/${encodeURIComponent(slug)}`, {
        method: "POST",
        body: JSON.stringify(parameters ? { parameters } : {}),
      });
      clearGuestDraft(slug);
      navigate(`/app/projects/${created.projectId}`);
    });

  const saveTemplateAsProject = async (slug: string, parameters: Record<string, any> | null) => {
    if (isMember) return createProjectFromTemplate(slug, parameters);
    const item = detailItem?.slug === slug ? detailItem : publicCollections.find((c) => c.slug === slug);
    setPendingSave(slug, item?.title ?? "");
    setReturnTo(`/collections/${slug}`);
    navigate("/auth/register");
    setNotice("Erstelle ein kostenloses Konto oder melde dich an. Deine Vorlage wird danach automatisch als Projekt gespeichert.");
  };

  const createTestPiece = () =>
    once("create-project", async () => {
      try {
        const created = await apiRequest("/projects", {
          method: "POST",
          body: JSON.stringify({ title: "Prüfkörper", moduleId: "core-reference-coupon" }),
        });
        navigate(`/app/projects/${created.projectId}`);
      } catch (err: any) {
        setNotice(err.message);
      }
    });

  const copyProject = (id: string) =>
    once("create-project", async () => {
      try {
        const { project } = await apiRequest(`/projects/${encodeURIComponent(id)}`);
        const current = project.revisions.find((r: any) => r.revisionId === project.currentRevisionId) ?? project.revisions[0];
        navigate(`/app/projects/${await duplicateProject({ title: project.title, moduleId: project.moduleId, parameters: current.parameters })}`);
      } catch (err: any) {
        setNotice(err.message);
      }
    });

  const openEditor = (slug: string) => {
    setNotice("");
    setActiveCustomizerSlug(slug);
    window.scrollTo({ top: 0 });
  };

  const canMod = auth.capabilities.includes("moderation.access");
  const canAdmin = auth.capabilities.includes("admin.access");
  const isMember = auth.authenticated && auth.user?.accountState === "active";

  const savePendingTemplate = (slug: string) => {
    clearPendingSave();
    setPendingClaim(null);
    const draft = loadGuestDraft(slug);
    createProjectFromTemplate(slug, draft?.parameters ?? null)
      .then(() => setNotice("Deine Vorlage ist jetzt als Projekt gespeichert."))
      .catch((err: any) => {
        navigate(`/collections/${slug}`);
        if (draft) setActiveCustomizerSlug(slug);
        setNotice(`Das Speichern als Projekt hat nicht geklappt: ${err.message}${draft ? " Deine Anpassung ist hier noch vorhanden." : ""}`);
      });
  };

  const discardPendingTemplate = (slug: string) => {
    clearPendingSave();
    setPendingClaim(null);
    clearGuestDraft(slug);
  };

  // Nach Anmeldung, E-Mail-Bestätigung oder Google-Rückkehr die vorgemerkte Vorlage genau einmal speichern.
  // Ist nicht sicher, dass sie von derselben Person stammt, wird vorher gefragt.
  React.useEffect(() => {
    const pending = isMember ? readPendingSave() : null;
    if (pending?.sameVisit) savePendingTemplate(pending.slug);
    else setPendingClaim(pending);
  }, [isMember]);

  const onSignInPath = route.startsWith("/auth/") || ["/privacy", "/terms", "/imprint", "/licenses"].includes(route);
  React.useEffect(() => {
    if (authChecked && !auth.authenticated && !onSignInPath) interruptPendingSave();
  }, [authChecked, auth.authenticated, onSignInPath]);

  // Der aktive Menüpunkt bleibt sichtbar, auch wenn die Liste länger als das Fenster ist.
  React.useEffect(() => {
    const list = document.querySelector<HTMLElement>(".fnx-sidebar-scroll");
    const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !active) return;
    const a = active.getBoundingClientRect();
    const l = list.getBoundingClientRect();
    if (a.top < l.top) list.scrollTop -= l.top - a.top + 8;
    else if (a.bottom > l.bottom) list.scrollTop += a.bottom - l.bottom + 8;
  }, [route, isMember]);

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

  const sideLink = (path: string, label: string, icon: React.ReactNode, active = route === path, locked = false) => (
    <a
      key={path}
      className="fnx-nav-link"
      href={path}
      title={label}
      aria-current={active ? "page" : undefined}
      onClick={(e) => {
        e.preventDefault();
        navigate(path);
      }}
    >
      {icon}
      <span className="fnx-nav-text">{label}</span>
      {locked && <LockIcon size={12} />}
    </a>
  );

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
          inert={isMobileNav && !mobileMenuOpen}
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
              {sideLink("/", t("nav.home"), <HomeIcon />)}
              {sideLink("/collections", t("nav.collections"), <GridIcon />, route.startsWith("/collections"))}
              {sideLink("/faq", t("nav.faq"), <HelpCircleIcon />)}

              {isMember && (
                <>
                  <div className="fnx-sidebar-section">Mein Bereich</div>
                  {sideLink("/app", t("nav.app"), <FolderIcon />, route === "/app" || route.startsWith("/app/projects/"))}
                  {sideLink("/app/objects", t("nav.objects"), <RulerIcon />)}
                  {sideLink("/app/community", t("nav.community"), <UsersIcon />, route.startsWith("/app/community") || route.startsWith("/app/members/") || route === "/app/decisions")}
                </>
              )}
              {auth.authenticated && sideLink("/app/support", t("nav.support"), <MessageIcon />)}

              {(hasModRole || hasAdminRole) && <div className="fnx-sidebar-section">Team</div>}
              {hasModRole && sideLink("/moderation", t("nav.moderation"), <ShieldIcon />, route.startsWith("/moderation"), !canMod)}
              {hasAdminRole && sideLink("/admin", t("nav.admin"), <ServerIcon />, route.startsWith("/admin"), !canAdmin)}

              {isMember && (
                <>
                  <div className="fnx-sidebar-section">Neu erstellen</div>
                  {GENERATORS.map((g) => sideLink(g.path, g.label, <g.Icon />))}
                  <div className="fnx-sidebar-section">Werkzeuge</div>
                  {sideLink("/paracord", "Paracord-Werkstatt", <WrenchIcon />)}
                  {sideLink("/schrank", "Schrank Forge", <GridIcon />)}
                </>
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
                      <span translate="no">{auth.user?.displayName}</span>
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
              {isMember && <NotificationBell key={auth.user.id} route={route} onNavigate={navigate} />}
              <LanguageMenu locale={locale} onChange={chooseLocale} />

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
        <ErrorBoundary resetKey={route}>
        {notice && <Card role="status">{notice}</Card>}
        {logoutAsk > 0 && (
          <Dialog onClose={() => setLogoutAsk(0)} labelledBy="fnx-logout-title">
            <h2 id="fnx-logout-title" style={{ marginTop: 0, fontSize: 20 }}>Abmelden und nicht gespeicherte Änderungen verwerfen?</h2>
            <p>
              {logoutAsk === 1 ? "Ein Entwurf ist" : `${logoutAsk} Entwürfe sind`} nur in diesem Browser gespeichert, noch nicht in deinem Konto.
              Beim Abmelden {logoutAsk === 1 ? "wird er" : "werden sie"} gelöscht.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
              <Button data-autofocus onClick={() => setLogoutAsk(0)}>Angemeldet bleiben</Button>
              <Button variant="danger" onClick={() => void logout()}>Verwerfen und abmelden</Button>
            </div>
          </Dialog>
        )}
        {pendingClaim && (
          <Card role="region" aria-label="Angepasste Vorlage übernehmen">
            <p style={{ margin: "0 0 12px" }}>
              Vor der Anmeldung wurde in diesem Browser {pendingClaim.title ? <strong>„{pendingClaim.title}“</strong> : "eine Vorlage"} zum
              Speichern vorgemerkt. Stammt das von dir?
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Button variant="primary" onClick={() => savePendingTemplate(pendingClaim.slug)}>Ja, als Projekt speichern</Button>
              <Button onClick={() => discardPendingTemplate(pendingClaim.slug)}>Nein, verwerfen</Button>
            </div>
          </Card>
        )}

        {!isKnownRoute(route) && <NotFoundView onNavigate={navigate} />}
        {isKnownRoute(route) && (
        <>
        {auth.authenticated && auth.user?.accountState === "deletion_pending" && (
          <DeletionPendingCard scheduledFor={auth.user?.deletionScheduledFor} onChanged={async () => void (await refreshAuth())} onLogout={handleLogout} />
        )}
        {/* HOME */}
        {route === "/" && (
          <div style={{ display: "grid", gap: 28 }}>
            <section className="fnx-hero">
              <Badge tone="ok">{t("home.free.badge")}</Badge>
              <h1 style={{ fontSize: "clamp(30px, 4.4vw, 48px)", lineHeight: 1.12, letterSpacing: "-0.03em", margin: "14px 0 12px" }}>
                {t("home.hero.title")}
              </h1>
              <p style={{ maxWidth: "66ch", color: "var(--fnx-text-muted)", fontSize: 17, margin: 0 }}>{t("home.hero.subtitle")}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 22 }}>
                <Button variant="primary" onClick={() => navigate("/collections")}>{t("home.hero.ctaPrimary")}</Button>
                {isMember ? (
                  <Button onClick={() => navigate("/app")}>{t("nav.app")}</Button>
                ) : (
                  <Button onClick={() => navigate("/auth/register")}>{t("home.hero.ctaSecondary")}</Button>
                )}
                <Button disabled={randomBusy} onClick={() => handleOpenRandomModel()}>
                  {randomBusy ? "🎲 Würfle …" : "🎲 Zufälliges Modell"}
                </Button>
              </div>
              <div className="fnx-feature-grid">
                <div className="fnx-feature-tile">
                  <strong>🎲 Spiele &amp; Gadgets</strong>
                  <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", marginTop: 4 }}>Pokerchips, Spielfiguren, Würfel bis 20 Seiten, Schachfiguren &amp; Einkaufschips.</div>
                </div>
                <div className="fnx-feature-tile">
                  <strong>🏷️ Schilder, Boxen &amp; Steine</strong>
                  <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", marginTop: 4 }}>Schilder mit QR-Code, Klappboxen, Klemmbausteine &amp; Stempel.</div>
                </div>
                <div className="fnx-feature-tile">
                  <strong>⚙️ Ersatzteile &amp; Wechselsysteme</strong>
                  <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", marginTop: 4 }}>Passgenaue Kappen, Stopfen, Knöpfe, Griffe &amp; Schilder zum Wechseln.</div>
                </div>
                <div className="fnx-feature-tile">
                  <strong>🔒 Kostenlos &amp; privat</strong>
                  <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", marginTop: 4 }}>Druckdateien als STL und mehrfarbiges 3MF. Kein Abo, keine Wasserzeichen, kein Tracking.</div>
                </div>
              </div>
            </section>

            {/* HOME DISCOVERY HUB: Für dich / Top / Beliebt / Neuste + Suche + Kategorie-Filter + Kacheln/Liste + Zufällig */}
            <section aria-label="Entdecken auf der Startseite" style={{ display: "grid", gap: 16, minWidth: 0 }}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 12 }}>
                <div>
                  <h2 style={{ margin: "0 0 4px", fontSize: "clamp(22px, 2.8vw, 28px)", letterSpacing: "-0.025em" }}>
                    Entdecken{" "}
                    {collectionTotalAll > 0 && (
                      <span className="fnx-tabular" style={{ color: "var(--fnx-text-muted)", fontWeight: 600, fontSize: "0.78em" }}>
                        · {collectionTotalAll.toLocaleString(textLocale())} 3D-Modelle
                      </span>
                    )}
                  </h2>
                  <p style={{ margin: 0, fontSize: 14, color: "var(--fnx-text-muted)" }}>
                    Öffne ein Modell, um es anzupassen und herunterzuladen.
                  </p>
                </div>
                <Button size="sm" onClick={() => navigate("/collections")}>
                  Alle {collectionCategories.length || 11} Kollektionen →
                </Button>
              </div>

              <DiscoveryToolbar
                showSortTabs
                sort={collectionSort}
                onSortChange={(next) => {
                  setCollectionSort(next);
                  setCollectionPage(1);
                }}
                search={collectionSearch}
                onSearchChange={(next) => {
                  setCollectionSearch(next);
                  setCollectionPage(1);
                }}
                searchPlaceholder="Modelle durchsuchen, z. B. Würfel oder Türschild"
                searchAriaLabel="Startseite durchsuchen"
                categories={collectionCategories}
                selectedCategory={collectionCategory}
                onCategoryChange={(next) => {
                  setCollectionCategory(next);
                  setCollectionSubcategory("all");
                  setCollectionPage(1);
                }}
                categoryAriaLabel="Kategorie auf Startseite filtern"
                allCategoryLabel={`Alle ${collectionCategories.length || 11} Kategorien`}
                randomBusy={randomBusy}
                onRandomClick={() => handleOpenRandomModel()}
                viewMode={catalogViewMode}
                onViewModeChange={toggleCatalogViewMode}
              />

              <div className="fnx-results-strip">
                <span className="fnx-tabular">
                  {collectionBusy
                    ? "Lade 3D-Vorschauen …"
                    : `${collectionTotal.toLocaleString(textLocale())} Treffer · Seite ${collectionPage} von ${collectionTotalPages}`}
                </span>
                {collectionTotalPages > 1 && (
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <Button size="sm" aria-label="Vorherige Seite" disabled={collectionPage <= 1} onClick={() => setCollectionPage((p) => Math.max(1, p - 1))}>←</Button>
                    <Button size="sm" aria-label="Nächste Seite" disabled={collectionPage >= collectionTotalPages} onClick={() => setCollectionPage((p) => Math.min(collectionTotalPages, p + 1))}>→</Button>
                  </div>
                )}
              </div>

              {(() => {
                // Empfehlungen überbrücken nur die Zeit bis zur ersten Antwort; danach zählt allein das Suchergebnis.
                const homeItems = catalogLoaded ? publicCollections : featuredCollections;
                if (catalogError) return <LoadErrorCard message={catalogError} onRetry={retryLoading} />;
                if (homeItems.length === 0) {
                  if (!catalogLoaded) return <Card>Modelle werden geladen …</Card>;
                  return (
                    <CatalogEmptyState
                      search={collectionSearch}
                      categoryName={collectionCategory === "all" ? null : categoryLabel(collectionCategory)}
                      onResetSearch={() => { setCollectionSearch(""); setCollectionPage(1); }}
                      onSearchEverywhere={() => { setCollectionCategory("all"); setCollectionSubcategory("all"); setCollectionPage(1); }}
                    />
                  );
                }
                return (
                  <CatalogModelsView
                    items={homeItems}
                    viewMode={catalogViewMode}
                    isMember={isMember}
                    onOpenModel={(slug) => navigate(`/collections/${slug}`)}
                    onToggleLike={handleToggleCatalogLike}
                    onToggleSave={handleToggleCatalogSave}
                    onShare={openModelShare}
                  />
                );
              })()}

              <CatalogPagination
                page={collectionPage}
                totalPages={collectionTotalPages}
                onPageChange={setCollectionPage}
              />
            </section>
          </div>
        )}

        {/* PUBLIC COLLECTIONS: Vertical Category Tiles/List with 3D Sample Image -> Click Tile to open Models! */}
        {route === "/collections" && (
          <div style={{ display: "grid", gap: 18, minWidth: 0 }}>
            {collectionCategory === "all" && !collectionSearch.trim() ? (
              /* STEP 1: VERTICAL SCROLLABLE COLLECTION CATEGORY TILES OR LIST */
              <>
                <div className="fnx-collection-banner">
                  <div style={{ display: "grid", gap: 6, maxWidth: "68ch" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                      <Badge tone="ok">📦 {collectionCategories.length || 11} kuratierte Kollektionen</Badge>
                      {collectionTotalAll > 0 && (
                        <Badge>{collectionTotalAll.toLocaleString(textLocale())} druckbare 3D-Modelle</Badge>
                      )}
                    </div>
                    <h1 style={{ margin: 0, fontSize: "clamp(26px, 3.6vw, 36px)", letterSpacing: "-0.025em" }}>
                      {t("collections.title")}
                    </h1>
                    <p style={{ color: "var(--fnx-text-muted)", margin: 0, fontSize: 14.5 }}>
                      Wähle eine Kollektion oder suche direkt nach einem Modell. Jedes Modell kannst du kostenlos anpassen und herunterladen.
                    </p>
                  </div>
                  {isMember && (
                    <Button size="sm" onClick={() => navigate("/app/community")}>
                      📚 Community &amp; User-Kollektionen →
                    </Button>
                  )}
                </div>

                <DiscoveryToolbar
                  showSortTabs={false}
                  search={collectionSearch}
                  onSearchChange={(next) => {
                    setCollectionSearch(next);
                    setCollectionPage(1);
                  }}
                  searchPlaceholder="Alle Modelle durchsuchen, z. B. Würfel oder Türschild"
                  searchAriaLabel="Kollektionen durchsuchen"
                  randomBusy={randomBusy}
                  onRandomClick={() => handleOpenRandomModel()}
                  randomLabel="🎲 Zufälliges Modell"
                  viewMode={catalogViewMode}
                  onViewModeChange={toggleCatalogViewMode}
                />

                {collectionCategories.length === 0 && catalogError && <LoadErrorCard message={catalogError} onRetry={retryLoading} />}
                <CollectionCategoryView
                  categories={collectionCategories}
                  viewMode={catalogViewMode}
                  onSelectCategory={openCollectionCategory}
                />
              </>
            ) : (
              /* STEP 2: MODELS INSIDE CLICKED COLLECTION (OR GLOBAL SEARCH RESULTS) — VERTICAL SCROLLABLE GRID OR LIST */
              (() => {
                const activeMeta = collectionCategory !== "all" ? getCategoryMeta(collectionCategory) : null;
                const activeCatObj = collectionCategories.find((c) => c.name === collectionCategory);
                const activeSubs = activeCatObj?.subcategories || [];
                const collectionShareQs = new URLSearchParams();
                if (collectionCategory !== "all") collectionShareQs.set("category", collectionCategory);
                if (collectionSubcategory !== "all") collectionShareQs.set("subcategory", collectionSubcategory);
                return (
                  <>
                    <div
                      className="fnx-collection-banner"
                      style={activeMeta ? { ["--fnx-cat-color" as string]: activeMeta.color } : undefined}
                    >
                      <div style={{ display: "grid", gap: 8, maxWidth: "70ch" }}>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                          <Button
                            size="sm"
                            title="Zurück zu allen Kollektionen"
                            onClick={() => {
                              setCollectionSearch("");
                              openCollectionCategory("all");
                            }}
                          >
                            ← Zurück
                          </Button>
                          <Badge tone="ok">
                            <span className="fnx-tabular">
                              {collectionTotal.toLocaleString(textLocale())} druckbare 3D-Modelle
                            </span>
                          </Badge>
                          {collectionSubcategory !== "all" && (
                            <Badge>{collectionSubcategory}</Badge>
                          )}
                        </div>
                        <h1 style={{ margin: 0, fontSize: "clamp(24px, 3.2vw, 34px)", letterSpacing: "-0.025em" }}>
                          {activeMeta ? `${activeMeta.icon} ` : "🔍 "}
                          {collectionCategory !== "all" ? categoryLabel(collectionCategory) : `Suchergebnisse: „${collectionSearch}“`}
                        </h1>
                        {activeMeta && (
                          <p style={{ color: "var(--fnx-text-muted)", margin: 0, fontSize: 14.5 }}>
                            {activeMeta.description}
                          </p>
                        )}
                      </div>
                      {collectionCategory !== "all" && (
                        <Button
                          size="sm"
                          onClick={() =>
                            setShareTarget({
                              path: `/collections?${collectionShareQs.toString()}`,
                              title:
                                collectionSubcategory !== "all"
                                  ? `${categoryLabel(collectionCategory)} · ${collectionSubcategory}`
                                  : categoryLabel(collectionCategory),
                              summary: activeMeta?.description || "Kuratierte 3D-Druck-Kollektion bei Funkonext Forge.",
                              badge: `${collectionTotal.toLocaleString(textLocale())} 3D-Modelle`,
                              thumbnailUrl: activeCatObj?.sampleThumbnailUrl,
                            })
                          }
                        >
                          🔗 Kollektion teilen
                        </Button>
                      )}
                    </div>

                    {collectionCategory !== "all" && activeSubs.length > 0 && (
                      <SubcategoryRail
                        categoryName={collectionCategory}
                        subcategories={activeSubs}
                        activeSubcategory={collectionSubcategory}
                        totalInCategory={activeCatObj?.count || collectionTotal}
                        onSelectSubcategory={(sub) => openCollectionCategory(collectionCategory, sub)}
                      />
                    )}

                    <DiscoveryToolbar
                      showSortTabs
                      sort={collectionSort}
                      onSortChange={(next) => {
                        setCollectionSort(next);
                        setCollectionPage(1);
                      }}
                      search={collectionSearch}
                      onSearchChange={(next) => {
                        setCollectionSearch(next);
                        setCollectionPage(1);
                      }}
                      searchPlaceholder={
                        collectionCategory !== "all"
                          ? `In „${categoryLabel(collectionCategory)}“ suchen …`
                          : "Alle Modelle durchsuchen …"
                      }
                      searchAriaLabel="Modelle in Kollektion durchsuchen"
                      categories={collectionCategories}
                      selectedCategory={collectionCategory}
                      onCategoryChange={openCollectionCategory}
                      categoryAriaLabel="Kollektion wechseln"
                      allCategoryLabel="Alle Kollektionen"
                      randomBusy={randomBusy}
                      onRandomClick={() => handleOpenRandomModel()}
                      viewMode={catalogViewMode}
                      onViewModeChange={toggleCatalogViewMode}
                    />

                    <div className="fnx-results-strip">
                      <span className="fnx-tabular">
                        {collectionBusy
                          ? "Lade 3D-Vorschauen …"
                          : `${collectionTotal.toLocaleString(textLocale())} Treffer · Seite ${collectionPage} von ${collectionTotalPages}`}
                      </span>
                      {collectionTotalPages > 1 && (
                        <div style={{ display: "flex", gap: 6 }}>
                          <Button size="sm" disabled={collectionPage <= 1} onClick={() => { setCollectionPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                            ← Vorherige
                          </Button>
                          <Button size="sm" disabled={collectionPage >= collectionTotalPages} onClick={() => { setCollectionPage((p) => Math.min(collectionTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                            Nächste →
                          </Button>
                        </div>
                      )}
                    </div>

                    {catalogError ? (
                      <LoadErrorCard message={catalogError} onRetry={retryLoading} />
                    ) : catalogLoaded && publicCollections.length === 0 ? (
                      <CatalogEmptyState
                      search={collectionSearch}
                      categoryName={collectionCategory === "all" ? null : categoryLabel(collectionCategory)}
                      onResetSearch={() => { setCollectionSearch(""); setCollectionPage(1); }}
                      onSearchEverywhere={() => { setCollectionCategory("all"); setCollectionSubcategory("all"); setCollectionPage(1); }}
                    />
                    ) : (
                      <CatalogModelsView
                        items={publicCollections}
                        viewMode={catalogViewMode}
                        isMember={isMember}
                        showFullMemberActions
                        onOpenModel={(slug) => navigate(`/collections/${slug}`)}
                        onToggleLike={handleToggleCatalogLike}
                        onToggleSave={handleToggleCatalogSave}
                        onShare={openModelShare}
                        onAddToCollection={(item) =>
                          setCatalogAddColTarget({ itemType: "catalog_model", targetId: item.slug, title: item.title })
                        }
                        onReport={(item) =>
                          setCatalogReportTarget({ targetType: "catalog_model", targetId: item.slug, label: item.title })
                        }
                      />
                    )}

                    <CatalogPagination
                      page={collectionPage}
                      totalPages={collectionTotalPages}
                      onPageChange={setCollectionPage}
                    />
                  </>
                );
              })()
            )}
          </div>
        )}

        {/* PUBLIC COLLECTION DETAIL + FREE LIVE GUEST CUSTOMIZER */}
        {route.startsWith("/collections/") && (
          (() => {
            const slug = route.replace("/collections/", "");
            const item = detailItem;
            if (detailLoading) return <Card>Lade 3D-Vorlage …</Card>;
            if (detailError) return <LoadErrorCard message={detailError} onRetry={retryLoading} />;
            if (!item) return <Card>Vorlage nicht gefunden. <Button onClick={() => navigate("/collections")}>{t("collections.back")}</Button></Card>;

            const draft = loadGuestDraft(slug);
            const save = async () => {
              try {
                await saveTemplateAsProject(slug, draft?.parameters ?? null);
              } catch (err: any) {
                setNotice(`Das Speichern als Projekt hat nicht geklappt: ${err.message}`);
              }
            };

            if (activeCustomizerSlug === slug) {
              return (
                <React.Suspense fallback={<Card>Editor wird geladen …</Card>}>
                  <PublicCustomizerView
                    slug={slug}
                    isMember={isMember}
                    onSaveToAccount={(parameters) => saveTemplateAsProject(slug, parameters)}
                    onClose={() => setActiveCustomizerSlug(null)}
                  />
                </React.Suspense>
              );
            }

            return (
              <Card>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div className="fnx-breadcrumb" aria-label="Pfad">
                    <Button size="sm" title={t("collections.back")} onClick={() => navigate("/collections")}>← Zurück</Button>
                    <span>/</span>
                    <button type="button" onClick={() => openCollectionCategory(item.category)}>
                      {categoryLabel(item.category)}
                    </button>
                    {item.subcategory && item.subcategory !== item.category && (
                      <>
                        <span>/</span>
                        <button type="button" onClick={() => openCollectionCategory(item.category, item.subcategory)}>
                          {item.subcategory}
                        </button>
                      </>
                    )}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <Button size="sm" onClick={() => openModelShare(item)}>
                      🔗 Teilen
                    </Button>
                    <Button size="sm" disabled={randomBusy} onClick={() => handleOpenRandomModel(slug)}>
                      {randomBusy ? "🎲 Würfle …" : "🎲 Nächstes zufälliges Modell"}
                    </Button>
                  </div>
                </div>
                <div className="fnx-grid fnx-grid-2" style={{ marginTop: 16, alignItems: "center" }}>
                  <div className="fnx-preview-box" style={{ minHeight: 260 }}>
                    <img
                      src={resolveThumbnailUrl({ slug, thumbnailUrl: item.thumbnailUrl }, "collection", "lg")}
                      alt={`3D-Vorschau: ${item.title}`}
                      decoding="async"
                    />
                  </div>
                  <div style={{ display: "grid", gap: 12 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <Badge>{categoryLabel(item.category)}</Badge>
                      {item.subcategory && item.subcategory !== item.category && (
                        <Badge tone="ok">{item.subcategory}</Badge>
                      )}
                    </div>
                    <h1 style={{ margin: 0 }}>{item.title}</h1>
                    <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>{item.summary}</p>
                    <div><strong>Einsatzbereich:</strong> {item.useCase}</div>
                    <div><strong>Ungefähre Maße:</strong> <span className="fnx-tabular">{item.approximateDimensionsMm}</span></div>
                    <div><strong>Lizenz:</strong> {item.license}</div>
                    {modelNotice(item.moduleId, item.title) && (
                      <p style={{ margin: 0, fontSize: 13, color: "var(--fnx-text-muted)" }}>{modelNotice(item.moduleId, item.title)}</p>
                    )}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <Button variant="primary" onClick={() => openEditor(slug)}>
                        <SlidersIcon size={15} />
                        <span>{t(draft ? "collections.resume" : "collections.customize")}</span>
                      </Button>
                      <Button onClick={save}>{t("collections.saveCopy")}</Button>
                    </div>
                    <p style={{ margin: 0, fontSize: 13, color: "var(--fnx-text-muted)" }}>
                      {isMember
                        ? "Anpassen und herunterladen kannst du direkt. Als Projekt gespeichert findest du das Modell später in „Mein Studio“ wieder."
                        : "Anpassen und herunterladen geht ohne Konto. Zum Speichern als Projekt brauchst du ein kostenloses Konto."}
                    </p>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {(isMember || item.likesCount > 0) && (
                        <Button size="sm" aria-label={item.likesCount > 0 ? `Gefällt mir (${item.likesCount})` : "Gefällt mir"} aria-pressed={Boolean(item.likedByMe)} variant={item.likedByMe ? "primary" : "default"} onClick={() => handleToggleCatalogLike(slug)}>
                          ♥ {item.likesCount > 0 ? item.likesCount : "Gefällt mir"}
                        </Button>
                      )}
                      {isMember && (
                        <>
                          <Button size="sm" variant={item.savedByMe ? "primary" : "default"} onClick={() => handleToggleCatalogSave(slug)}>
                            {item.savedByMe ? "🔖 Gemerkt" : "🔖 Merken"}
                          </Button>
                          <Button size="sm" onClick={() => setCatalogAddColTarget({ itemType: "catalog_model", targetId: slug, title: item.title })}>
                            ➕ Zu Kollektion
                          </Button>
                          <Button size="sm" onClick={() => setCatalogMakeTarget({ targetType: "catalog_model", targetId: slug, title: item.title })}>
                            🖨️ Ich habe es gedruckt
                          </Button>
                          <Button size="sm" onClick={() => setCatalogReportTarget({ targetType: "catalog_model", targetId: slug, label: item.title })}>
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
        {route === "/auth/verify" && <EmailVerifyLinkView onNavigate={navigate} onVerified={async () => void (await refreshAuth())} />}
        {route === "/auth/reset" && <PasswordResetLinkView onNavigate={navigate} />}

        {/* AUTH PAGES */}
        {(route === "/auth/login" || route === "/auth/register") && (
          <AuthForm
            mode={route === "/auth/login" ? "login" : "register"}
            returnTo={returnTo}
            onNavigate={navigate}
            onSuccess={async (nextTarget) => {
              await refreshAuth();
              if (nextTarget && nextTarget !== "/" && nextTarget.startsWith("/") && !nextTarget.startsWith("//") && isKnownRoute(nextTarget.split("?")[0] || "/")) {
                // z. B. Freigabe-Link /app/projects/<id>?shareCode=… : nach der Anmeldung genau dorthin zurück
                setReturnTo(null);
                navigate(nextTarget);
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
              <Button variant="primary" onClick={() => { setReturnTo(route + search); navigate("/auth/login"); }}>Anmelden</Button>
              <Button onClick={() => { setReturnTo(route + search); navigate("/auth/register"); }}>Kostenlos registrieren</Button>
            </div>
          </Card>
        )}

        {isProtectedRoute && route !== "/app/support" && auth.authenticated && auth.user?.accountState === "pending_verification" && (
          <PendingVerificationCard
            email={auth.user.email}
            locale={locale}
            onRefresh={async () => void (await refreshAuth())}
            onLogout={handleLogout}
            onNavigate={navigate}
          />
        )}

        {/* PERSONAL MEMBER STUDIO (/app) */}
        {isMember && route === "/app" && (
          <div style={{ display: "grid", gap: 22 }}>
            <h1 style={{ margin: 0 }}>{t("nav.app")}</h1>

            {projectsState === "error" && (
              <LoadErrorCard message="Deine Projekte konnten nicht geladen werden. Sie sind noch da." onRetry={retryLoading} />
            )}
            {projects.length > 0 && (
              <section style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }} aria-labelledby="studio-projects">
                <h2 id="studio-projects" style={{ margin: 0, fontSize: 19 }}>Deine Projekte</h2>
                {projectToDelete && (
                  <DeleteProjectDialog
                    project={projectToDelete}
                    userId={auth.user!.id}
                    onClose={() => setProjectToDelete(null)}
                    onDeleted={() => {
                      setNotice(`„${projectToDelete.title}“ wurde endgültig gelöscht.`);
                      setProjects((prev) => prev.filter((p) => p.id !== projectToDelete.id));
                      setProjectToDelete(null);
                    }}
                  />
                )}
                <DataTable
                  rows={projects}
                  columns={[
                    { key: "title", header: "Projekt", render: (p) => <strong>{p.title}</strong> },
                    { key: "module", header: "Art", wideOnly: true, render: (p) => <Badge>{moduleLabel(p.moduleId)}</Badge> },
                    { key: "rev", header: "Version", wideOnly: true, render: (p) => <span className="fnx-tabular">{p.revisionCounter}</span> },
                    {
                      key: "open",
                      header: "Aktion",
                      render: (p) => (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          <Button size="sm" variant="primary" onClick={() => navigate(`/app/projects/${p.id}`)}>Öffnen</Button>
                          <Button size="sm" onClick={() => navigate(`/app/profile?tab=share&projectId=${encodeURIComponent(p.id)}`)}>Teilen</Button>
                          <Button size="sm" aria-label={`„${p.title}“ duplizieren`} onClick={() => copyProject(p.id)}>Duplizieren</Button>
                          <Button size="sm" variant="danger" aria-label={`„${p.title}“ löschen`} onClick={() => setProjectToDelete(p)}>Löschen</Button>
                        </div>
                      ),
                    },
                  ]}
                />
              </section>
            )}

            <section style={{ display: "grid", gap: 10 }} aria-labelledby="studio-create">
              <h2 id="studio-create" style={{ margin: 0, fontSize: 19 }}>
                {projects.length > 0 || projectsState !== "ready" ? "Neu erstellen" : "Womit möchtest du anfangen?"}
              </h2>
              <div className="fnx-generator-grid">
                {GENERATORS.map((g) => (
                  <a key={g.path} className="fnx-generator-tile" href={g.path} onClick={(e) => { e.preventDefault(); navigate(g.path); }}>
                    <g.Icon size={22} />
                    <span>
                      <strong>{g.label}</strong>
                      <small>{g.description}</small>
                    </span>
                  </a>
                ))}
              </div>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                Du kannst auch <a href="/collections" onClick={(e) => { e.preventDefault(); navigate("/collections"); }}>eine fertige Vorlage übernehmen</a> oder{" "}
                <button type="button" className="fnx-link-btn" onClick={createTestPiece}>einen Prüfkörper drucken</button>, um zu testen, wie maßhaltig dein Drucker arbeitet.
              </p>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                Entwürfe aus der Keychain Forge holst du herüber, indem du{" "}
                <ForgeFileImport
                  onOpened={(id, notes) => {
                    navigate(`/app/projects/${id}`);
                    setNotice(["Die Projektdatei ist geöffnet.", ...notes].join(" "));
                  }}
                />
              </p>
            </section>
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
          {isMember && route === "/app/create/games" && (
            <GamesCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/keychains" && (
            <KeychainCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/din-signs" && (
            <DinSignsCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/organizer" && (
            <OrganizerCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route.startsWith("/app/projects/") && (
            <StudioProjectView
              key={`${route}${readShareCode(search) ?? ""}`}
              projectId={route.replace("/app/projects/", "")}
              shareCode={readShareCode(search)}
              userId={auth.user.id}
              locale={locale}
              onBack={() => navigate("/app")}
              onOpenProject={(id) => navigate(`/app/projects/${id}`)}
            />
          )}
          {isMember && route === "/app/objects" && <MemberObjectsView />}
          {isMember && route === "/app/community" && (
            <CommunityHubView
              key={search}
              initialTab={new URLSearchParams(search).get("tab") === "saved" ? "saved" : undefined}
              currentUserId={auth.user.id}
              onOpenProject={(id) => navigate(`/app/projects/${id}`)}
              onOpenMember={(uid) => navigate(`/app/members/${uid}`)}
              onOpenCatalogSlug={(slug) => navigate(slug ? `/collections/${slug}` : "/collections")}
              onShareOwn={() => navigate("/app/profile?tab=share")}
              onNavigate={navigate}
            />
          )}
          {isMember && route.startsWith("/app/community/posts/") && (
            <CommunityPostView key={route} postId={route.replace("/app/community/posts/", "")} userId={auth.user.id} onNavigate={navigate} />
          )}
          {isMember && route === "/app/notifications" && <NotificationsView onNavigate={navigate} />}
          {isMember && route === "/app/decisions" && (
            <DecisionsView userId={auth.user.id} focusId={new URLSearchParams(search).get("id")} onNavigate={navigate} />
          )}
          {auth.authenticated && route === "/app/support" && (
            <SupportView userId={auth.user.id} openId={new URLSearchParams(search).get("id")} canShare={isMember} onNavigate={navigate} />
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
          <ShareModal target={shareTarget} onClose={() => setShareTarget(null)} />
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
              onLocaleChange={changeLocale}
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
              onLocaleChange={changeLocale}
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
          {route === "/paracord" && <ParacordView />}
          {route === "/schrank" && <CabinetView userId={isMember ? auth.user.id : null} onNavigate={navigate} />}
        </React.Suspense>
        </>
        )}
        </ErrorBoundary>
      </main>

          <footer className="fnx-footer">
            <div className="fnx-footer-inner">
              <span><strong>{t("brand.name")}</strong> · {t("brand.tagline")} · Core 1.0.0</span>
              <nav className="fnx-footer-links" aria-label="Rechtliches und Hilfe">
                <a href="/faq" onClick={(e) => { e.preventDefault(); navigate("/faq"); }}>{t("nav.faq")}</a>
                <a href="/paracord" onClick={(e) => { e.preventDefault(); navigate("/paracord"); }}>Paracord-Werkstatt</a>
                <a href="/schrank" onClick={(e) => { e.preventDefault(); navigate("/schrank"); }}>Schrank Forge</a>
                <a href="/imprint" onClick={(e) => { e.preventDefault(); navigate("/imprint"); }}>{t("footer.imprint")}</a>
                <a href="/privacy" onClick={(e) => { e.preventDefault(); navigate("/privacy"); }}>{t("footer.privacy")}</a>
                <a href="/terms" onClick={(e) => { e.preventDefault(); navigate("/terms"); }}>Nutzungsbedingungen</a>
                <a href="/licenses" onClick={(e) => { e.preventDefault(); navigate("/licenses"); }}>{t("footer.licenses")}</a>
                <a href="/report-abuse" onClick={(e) => { e.preventDefault(); navigate("/report-abuse"); }}>Rechtsverstoß melden</a>
                {auth.authenticated
                  ? <a href="/app/support" onClick={(e) => { e.preventDefault(); navigate("/app/support"); }}>{t("nav.support")}</a>
                  : <a href="/auth/login" onClick={(e) => { e.preventDefault(); navigate("/auth/login"); }}>{t("footer.support")}</a>}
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
                  <span>Menü</span>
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

/** Konto mit Löschantrag: gesperrt, aber innerhalb der Frist wiederherstellbar. */
function DeletionPendingCard({
  scheduledFor,
  onChanged,
  onLogout,
}: {
  scheduledFor?: string | null;
  onChanged: () => Promise<void> | void;
  onLogout: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const date = formatLongDateDe(scheduledFor);
  const cancel = async () => {
    setBusy(true);
    setErr("");
    try {
      await apiRequest("/privacy/delete-cancel", { method: "POST" });
      await onChanged();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card data-testid="fnx-deletion-pending" role="status" style={{ display: "grid", gap: 12, borderColor: "var(--fnx-warn)" }}>
      <h1 style={{ margin: 0, fontSize: 22 }}>Dein Konto ist zur Löschung vorgemerkt</h1>
      <p style={{ margin: 0 }}>
        Dein Konto ist gesperrt{date ? <> und wird am <strong>{date}</strong> endgültig gelöscht</> : ""}. Bis dahin kannst du es jederzeit wiederherstellen. Danach werden dein Konto, deine Projekte, Dateien und Community-Beiträge endgültig gelöscht und lassen sich nicht zurückholen.
      </p>
      {err && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{err}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant="primary" disabled={busy} onClick={cancel}>{busy ? "Wird wiederhergestellt …" : "Löschung abbrechen und Konto wiederherstellen"}</Button>
        <Button onClick={onLogout}>Abmelden</Button>
      </div>
    </Card>
  );
}
