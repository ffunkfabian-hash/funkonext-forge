import React from "react";
import { categoryLabel, textLocale } from "@funkonext/contracts";
import { resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { Button } from "@funkonext/ui/primitives";

export interface CategoryMeta {
  icon: string;
  color: string;
  shortTag: string;
  description: string;
}

export const CATEGORY_META: Record<string, CategoryMeta> = {
  "3D-Körper & Gadgets": {
    icon: "🎲",
    color: "#ef4444",
    shortTag: "Gadgets & 3D",
    description:
      "Spielwürfel, alle 6 Schachfiguren, Einkaufschips, Signalpfeifen, Gyro-Fidgets und Handyständer, auf Wunsch mit herausnehmbarem Halter.",
  },
  "Spiele & Würfel": {
    icon: "♟️",
    color: "#b45309",
    shortTag: "Spiele",
    description:
      "Pokerchips, Spielsteine, Figuren, Würfel mit 4 bis 20 Seiten, Würfeltürme, Kartenboxen und Sortiereinsätze, einzeln oder als ganzes Set.",
  },
  "Schlüsselanhänger": {
    icon: "🔑",
    color: "#0f766e",
    shortTag: "Anhänger",
    description:
      "Namen, Motive, QR-Codes, Industrial Shield und FORGE Klassiker, dazu Kabelhalter, Messhilfen und Gepäckmarken. Text, Form und Farben sind frei wählbar.",
  },
  "Beschriftungen & Schilder": {
    icon: "🏷️",
    color: "#3b82f6",
    shortTag: "Schilder",
    description:
      "Warn-, Verbots-, Gebots-, Rettungs- und Hinweisschilder (angelehnt an ISO 7010) sowie Tür-, Werkstatt-, QR-, Tisch- & Frei/Besetzt-Schilder.",
  },
  "Ordnung, Gridfinity, Skådis & Kabel": {
    icon: "📐",
    color: "#0ea5e9",
    shortTag: "Gridfinity & Skådis",
    description:
      "42-mm-Gridfinity-Boxen & Grundplatten, Haken & Ablagen passend für IKEA Skådis, Snap-In-Kabelkämme, Kabel-Markierer, Labelclips und Pillendosen von 1 × 7 bis 4 × 7 Tage.",
  },
  "Kleine Ersatzteile": {
    icon: "⚙️",
    color: "#64748b",
    shortTag: "Ersatzteile",
    description:
      "Kappen, Hülsen, Stopfen, Möbelfüße, Abstandshalter, Drehknöpfe und Griffe nach deinen Maßen.",
  },
  "Steck- & Wechselsysteme": {
    icon: "🧩",
    color: "#f97316",
    shortTag: "Wechselsystem",
    description:
      "Ein Träger, viele Motive zum Wechseln: mit Pilzkopf-Klett, Schiebeführung, Schlüsselloch oder Magnet.",
  },
  "Stempel, Walzen & Craft": {
    icon: "🎨",
    color: "#a855f7",
    shortTag: "Stempel & Craft",
    description:
      "Handstempel, Musterwalzen, Prägeformen, Plätzchen-Ausstecher und Knetformen sowie Frei/Besetzt-Schiebeschilder.",
  },
  "Garten, Pflanzen & Barista": {
    icon: "🌱",
    color: "#10b981",
    shortTag: "Garten & Barista",
    description:
      "Wetterfeste Kräuter-, Gemüse- & Hochbeet-Steckschilder mit Symbolen sowie Kakaopulver- & Cappuccino-Schablonen.",
  },
  "Hinge Boxes (Klappboxen)": {
    icon: "📦",
    color: "#6366f1",
    shortTag: "Klappboxen",
    description:
      "Klappboxen mit fertigem Scharnier, in einem Stück ohne Stützen gedruckt: klassisch, rund, Sechseck, Herz, Puzzle und Bonbon, auch mit Fächern.",
  },
  "Klemmbausteine & Sets": {
    icon: "🧱",
    color: "#eab308",
    shortTag: "Klemmbausteine",
    description:
      "Steine im 8-mm-Raster: Basissteine, Platten, Fliesen, Dachschrägen, Lochsteine und komplette Bausets.",
  },
  "Sport, Verein & Fan-Wappen": {
    icon: "🏆",
    color: "#16a34a",
    shortTag: "Sport & Verein",
    description:
      "Vereinsfarben-Podeste, Fan-Stiftehalter, Trikotnummern-Fliesen, Kapitäns-Tags & freie Sport-Wappen (CC0-Symbole, frei anpassbar).",
  },
};

export function getCategoryMeta(categoryName: string): CategoryMeta {
  return (
    CATEGORY_META[categoryName] || {
      icon: "📦",
      color: "#ea580c",
      shortTag: "3D-Vorlage",
      description: "3D-Druck-Vorlagen, die du direkt im Browser anpasst.",
    }
  );
}

export type CatalogSortKey = "for_you" | "top" | "popular" | "newest";
export type CatalogViewMode = "grid" | "list";

export interface CategorySummary {
  name: string;
  count: number;
  sampleSlug?: string;
  sampleThumbnailUrl?: string;
  subcategories?: Array<{ name: string; count: number }>;
}

export interface CatalogModelItem {
  slug: string;
  title: string;
  summary: string;
  category: string;
  subcategory?: string;
  approximateDimensionsMm: string;
  thumbnailUrl?: string;
  likesCount?: number;
  likedByMe?: boolean;
  savedByMe?: boolean;
}

export function DiscoveryToolbar({
  showSortTabs = true,
  sort,
  onSortChange,
  search,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  categories,
  selectedCategory,
  onCategoryChange,
  categoryAriaLabel,
  allCategoryLabel,
  randomBusy,
  onRandomClick,
  randomLabel = "🎲 Zufällig",
  viewMode,
  onViewModeChange,
  extraRight,
}: {
  showSortTabs?: boolean;
  sort?: CatalogSortKey;
  onSortChange?: (next: CatalogSortKey) => void;
  search: string;
  onSearchChange: (next: string) => void;
  searchPlaceholder: string;
  searchAriaLabel: string;
  categories?: CategorySummary[];
  selectedCategory?: string;
  onCategoryChange?: (next: string) => void;
  categoryAriaLabel?: string;
  allCategoryLabel?: string;
  randomBusy: boolean;
  onRandomClick: () => void;
  randomLabel?: string;
  viewMode: CatalogViewMode;
  onViewModeChange: (next: CatalogViewMode) => void;
  extraRight?: React.ReactNode;
}) {
  const viewToggle = (
    <div className="fnx-view-toggle" role="group" aria-label="Ansicht umschalten">
      <button
        type="button"
        className={`fnx-view-btn${viewMode === "grid" ? " is-active" : ""}`}
        aria-pressed={viewMode === "grid"}
        onClick={() => onViewModeChange("grid")}
      >
        ⊞ Kacheln
      </button>
      <button
        type="button"
        className={`fnx-view-btn${viewMode === "list" ? " is-active" : ""}`}
        aria-pressed={viewMode === "list"}
        onClick={() => onViewModeChange("list")}
      >
        ☰ Liste
      </button>
    </div>
  );

  const randomBtn = (
    <button
      type="button"
      className="fnx-random-pill"
      disabled={randomBusy}
      onClick={onRandomClick}
    >
      {randomBusy ? "🎲 Würfle …" : randomLabel}
    </button>
  );

  if (showSortTabs && sort && onSortChange) {
    return (
      <div className="fnx-discovery-bar fnx-discovery-bar--two-tier" role="region" aria-label="Filter, Suche und Darstellung">
        <div className="fnx-discovery-row">
          <div className="fnx-seg-tabs" role="tablist" aria-label="Sortierung">
            {(
              [
                ["for_you", "✨ Für dich"],
                ["top", "🔥 Top"],
                ["popular", "⭐ Beliebt"],
                ["newest", "🆕 Neuste"],
              ] as const
            ).map(([sKey, sLabel]) => (
              <button
                key={sKey}
                type="button"
                role="tab"
                aria-selected={sort === sKey}
                className={`fnx-seg-tab${sort === sKey ? " is-active" : ""}`}
                onClick={() => onSortChange(sKey)}
              >
                {sLabel}
              </button>
            ))}
          </div>
          <div className="fnx-discovery-controls">
            {randomBtn}
            {extraRight}
            {viewToggle}
          </div>
        </div>

        <div className="fnx-discovery-row fnx-discovery-row--secondary">
          <div className="fnx-search-box">
            <span className="fnx-search-box-icon" aria-hidden="true">🔍</span>
            <input
              type="search"
              placeholder={searchPlaceholder}
              aria-label={searchAriaLabel}
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>

          {categories && onCategoryChange && (
            <select
              className="fnx-select fnx-cat-select"
              aria-label={categoryAriaLabel || "Kategorie filtern"}
              value={selectedCategory ?? "all"}
              onChange={(e) => onCategoryChange(e.target.value)}
            >
              <option value="all">{allCategoryLabel || `Alle ${categories.length || 9} Kategorien`}</option>
              {categories.map((cat) => (
                <option key={cat.name} value={cat.name}>
                  {getCategoryMeta(cat.name).icon} {categoryLabel(cat.name)} ({cat.count.toLocaleString(textLocale())})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fnx-discovery-bar" role="region" aria-label="Filter, Suche und Darstellung">
      <div className="fnx-search-box">
        <span className="fnx-search-box-icon" aria-hidden="true">🔍</span>
        <input
          type="search"
          placeholder={searchPlaceholder}
          aria-label={searchAriaLabel}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      {categories && onCategoryChange && (
        <select
          className="fnx-select fnx-cat-select"
          aria-label={categoryAriaLabel || "Kategorie filtern"}
          value={selectedCategory ?? "all"}
          onChange={(e) => onCategoryChange(e.target.value)}
        >
          <option value="all">{allCategoryLabel || `Alle ${categories.length || 9} Kategorien`}</option>
          {categories.map((cat) => (
            <option key={cat.name} value={cat.name}>
              {getCategoryMeta(cat.name).icon} {categoryLabel(cat.name)} ({cat.count.toLocaleString(textLocale())})
            </option>
          ))}
        </select>
      )}

      {randomBtn}
      {extraRight}
      <div style={{ marginLeft: "auto" }}>{viewToggle}</div>
    </div>
  );
}

export function SubcategoryRail({
  categoryName,
  subcategories,
  activeSubcategory,
  totalInCategory,
  onSelectSubcategory,
}: {
  categoryName: string;
  subcategories: Array<{ name: string; count: number }>;
  activeSubcategory: string;
  totalInCategory: number;
  onSelectSubcategory: (sub: string) => void;
}) {
  if (!subcategories.length) return null;
  const meta = getCategoryMeta(categoryName);
  return (
    <div
      className="fnx-subcat-rail"
      role="group"
      aria-label={`Unterkategorien von ${categoryLabel(categoryName)}`}
      style={{ ["--fnx-cat-color" as string]: meta.color }}
    >
      <button
        type="button"
        className={`fnx-subcat-pill${activeSubcategory === "all" ? " is-active" : ""}`}
        aria-pressed={activeSubcategory === "all"}
        onClick={() => onSelectSubcategory("all")}
      >
        <span>Alle</span>
        <span className="fnx-subcat-count fnx-tabular">{totalInCategory.toLocaleString(textLocale())}</span>
      </button>
      {subcategories.map((sub) => (
        <button
          key={sub.name}
          type="button"
          className={`fnx-subcat-pill${activeSubcategory === sub.name ? " is-active" : ""}`}
          aria-pressed={activeSubcategory === sub.name}
          onClick={() => onSelectSubcategory(sub.name)}
        >
          <span>{sub.name}</span>
          <span className="fnx-subcat-count fnx-tabular">{sub.count.toLocaleString(textLocale())}</span>
        </button>
      ))}
    </div>
  );
}

export function CollectionCategoryView({
  categories,
  viewMode,
  onSelectCategory,
}: {
  categories: CategorySummary[];
  viewMode: CatalogViewMode;
  onSelectCategory: (name: string) => void;
}) {
  if (viewMode === "list") {
    return (
      <div className="fnx-model-list" aria-label="Kollektionen als Liste">
        {categories.map((cat) => {
          const meta = getCategoryMeta(cat.name);
          const thumb = resolveThumbnailUrl({ slug: cat.sampleSlug || "hinge-box-klassisch", thumbnailUrl: cat.sampleThumbnailUrl }, "collection");
          return (
            <article
              key={cat.name}
              role="button"
              tabIndex={0}
              className="fnx-model-row fnx-card--interactive fnx-collection-card"
              style={{ cursor: "pointer", ["--fnx-cat-color" as string]: meta.color }}
              onClick={() => onSelectCategory(cat.name)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectCategory(cat.name);
                }
              }}
            >
              <div className="fnx-model-row-thumb">
                <img src={thumb} alt={`Beispielbild ${categoryLabel(cat.name)}`} loading="lazy" decoding="async" />
              </div>
              <div className="fnx-model-row-body">
                <div className="fnx-tile-eyebrow">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--fnx-text)" }}>
                    <span className="fnx-cat-dot" aria-hidden="true" />
                    <span>{meta.icon}</span>
                    <span className="fnx-tabular">{cat.count.toLocaleString(textLocale())} Modelle</span>
                  </span>
                  <span className="fnx-tile-dims">
                    {cat.subcategories?.length ? `${cat.subcategories.length} Unterkategorien · ` : ""}STL · 3MF
                  </span>
                </div>
                <h2 className="fnx-tile-title" style={{ fontSize: 18 }}>{categoryLabel(cat.name)}</h2>
                <p className="fnx-tile-desc">{meta.description}</p>
              </div>
              <div className="fnx-model-row-actions">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectCategory(cat.name);
                  }}
                >
                  Kollektion öffnen →
                </Button>
                <span className="fnx-tile-meta-tag">Kostenlos anpassbar</span>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  return (
    <div className="fnx-tile-grid" aria-label="Kollektionen als Kacheln">
      {categories.map((cat) => {
        const meta = getCategoryMeta(cat.name);
        const thumb = resolveThumbnailUrl({ slug: cat.sampleSlug || "hinge-box-klassisch", thumbnailUrl: cat.sampleThumbnailUrl }, "collection");
        return (
          <article
            key={cat.name}
            role="button"
            tabIndex={0}
            className="fnx-tile fnx-collection-tile fnx-card--interactive fnx-collection-card"
            style={{ cursor: "pointer", ["--fnx-cat-color" as string]: meta.color }}
            onClick={() => onSelectCategory(cat.name)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectCategory(cat.name);
              }
            }}
          >
            <div className="fnx-tile-media">
              <img src={thumb} alt={`Beispielbild ${categoryLabel(cat.name)}`} loading="lazy" decoding="async" />
              <div className="fnx-media-overlay">
                <span className="fnx-glass-pill">
                  <span className="fnx-cat-dot" aria-hidden="true" />
                  {meta.icon} {meta.shortTag}
                </span>
                <span className="fnx-glass-pill fnx-glass-pill--accent fnx-tabular">
                  {cat.count.toLocaleString(textLocale())} Modelle
                </span>
              </div>
            </div>
            <div className="fnx-tile-body">
              <h2 className="fnx-tile-title">{categoryLabel(cat.name)}</h2>
              <p className="fnx-tile-desc">{meta.description}</p>
              <div className="fnx-tile-footer">
                <span className="fnx-tile-meta-tag">
                  {cat.subcategories?.length ? `${cat.subcategories.length} Unterkategorien` : "Kostenlos · STL & 3MF"}
                </span>
                <span className="fnx-tile-cta-arrow">Entdecken →</span>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

const showLikes = (item: CatalogModelItem) => (item.likesCount ?? 0) > 0;
const likeLabel = (item: CatalogModelItem) => (showLikes(item) ? `Gefällt mir (${item.likesCount})` : "Gefällt mir");

/** Suche oder Filter ohne Ergebnis: sagt es klar und bietet den nächsten Schritt an. */
export function CatalogEmptyState({
  search,
  categoryName,
  onResetSearch,
  onSearchEverywhere,
}: {
  search: string;
  categoryName: string | null;
  onResetSearch: () => void;
  onSearchEverywhere: () => void;
}) {
  const term = search.trim();
  return (
    <div className="fnx-card fnx-empty-state" role="status">
      <strong>
        {term ? `Nichts gefunden für „${term}“` : "Hier gibt es noch keine Modelle"}
        {categoryName ? ` in „${categoryName}“` : ""}
      </strong>
      {term && <span>Prüfe die Schreibweise oder versuche einen kürzeren Begriff.</span>}
      <div>
        {categoryName && (
          <Button size="sm" variant="primary" onClick={onSearchEverywhere}>
            {term ? "In allen Kollektionen suchen" : "Alle Modelle zeigen"}
          </Button>
        )}
        {term && <Button size="sm" onClick={onResetSearch}>Suche zurücksetzen</Button>}
      </div>
    </div>
  );
}

export function CatalogModelsView({
  items,
  viewMode,
  isMember,
  showFullMemberActions = false,
  onOpenModel,
  onToggleLike,
  onToggleSave,
  onShare,
  onAddToCollection,
  onReport,
}: {
  items: CatalogModelItem[];
  viewMode: CatalogViewMode;
  isMember: boolean;
  showFullMemberActions?: boolean;
  onOpenModel: (slug: string) => void;
  onToggleLike: (slug: string) => void;
  onToggleSave: (slug: string) => void;
  onShare?: (item: CatalogModelItem) => void;
  onAddToCollection?: (item: CatalogModelItem) => void;
  onReport?: (item: CatalogModelItem) => void;
}) {
  if (viewMode === "list") {
    return (
      <div className="fnx-model-list">
        {items.map((c) => {
          const meta = getCategoryMeta(c.category);
          const thumb = resolveThumbnailUrl(c, "collection");
          return (
            <article
              key={c.slug}
              className="fnx-model-row fnx-card--interactive"
              style={{ ["--fnx-cat-color" as string]: meta.color }}
            >
              <div className="fnx-model-row-thumb" onClick={() => onOpenModel(c.slug)}>
                <img src={thumb} alt={`3D-Vorschau: ${c.title}`} loading="lazy" decoding="async" />
              </div>
              <div className="fnx-model-row-body">
                <div className="fnx-tile-eyebrow">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <span className="fnx-cat-dot" aria-hidden="true" />
                    <span>{c.subcategory || categoryLabel(c.category)}</span>
                  </span>
                  <span className="fnx-tile-dims fnx-tabular">{c.approximateDimensionsMm}</span>
                </div>
                <h3
                  className="fnx-tile-title"
                  style={{ cursor: "pointer" }}
                  onClick={() => onOpenModel(c.slug)}
                >
                  {c.title}
                </h3>
                <p className="fnx-tile-desc">{c.summary}</p>
              </div>
              <div className="fnx-model-row-actions">
                <Button size="sm" variant="primary" onClick={() => onOpenModel(c.slug)}>
                  3D &amp; Anpassen
                </Button>
                <div className="fnx-model-row-subactions">
                  {(isMember || showLikes(c)) && (
                    <button
                      type="button"
                      className={`fnx-icon-action${c.likedByMe ? " is-active" : ""}`}
                      title="Gefällt mir"
                      aria-label={likeLabel(c)}
                      aria-pressed={Boolean(c.likedByMe)}
                      onClick={() => onToggleLike(c.slug)}
                    >
                      ♥{showLikes(c) && <span className="fnx-tabular"> {c.likesCount}</span>}
                    </button>
                  )}
                  {onShare && (
                    <button
                      type="button"
                      className="fnx-icon-action"
                      title="Modell teilen & Direktlink kopieren"
                      aria-label={`„${c.title}“ teilen`}
                      onClick={() => onShare(c)}
                    >
                      🔗
                    </button>
                  )}
                  {isMember && (
                    <button
                      type="button"
                      className={`fnx-icon-action${c.savedByMe ? " is-active" : ""}`}
                      title="In Merkliste speichern"
                      aria-label="In Merkliste speichern"
                      aria-pressed={Boolean(c.savedByMe)}
                      onClick={() => onToggleSave(c.slug)}
                    >
                      {c.savedByMe ? "🔖" : "☆"}
                    </button>
                  )}
                  {isMember && showFullMemberActions && onAddToCollection && (
                    <button
                      type="button"
                      className="fnx-icon-action"
                      title="In eigene Kollektion aufnehmen"
                      aria-label="In eigene Kollektion aufnehmen"
                      onClick={() => onAddToCollection(c)}
                    >
                      ➕
                    </button>
                  )}
                  {isMember && showFullMemberActions && onReport && (
                    <button
                      type="button"
                      className="fnx-icon-action"
                      title="Verstoß melden"
                      aria-label="Verstoß melden"
                      onClick={() => onReport(c)}
                    >
                      🚩
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  return (
    <div className="fnx-tile-grid">
      {items.map((c) => {
        const meta = getCategoryMeta(c.category);
        const thumb = resolveThumbnailUrl(c, "collection");
        return (
          <article
            key={c.slug}
            className="fnx-tile fnx-card--interactive"
            style={{ ["--fnx-cat-color" as string]: meta.color }}
          >
            <div className="fnx-tile-media" onClick={() => onOpenModel(c.slug)}>
              <img src={thumb} alt={`3D-Vorschau: ${c.title}`} loading="lazy" decoding="async" />
              <div className="fnx-media-overlay">
                <span className="fnx-glass-pill">
                  <span className="fnx-cat-dot" aria-hidden="true" />
                  {c.subcategory || meta.shortTag}
                </span>
                {(isMember || showLikes(c)) && (
                  <button
                    type="button"
                    className={`fnx-glass-like${c.likedByMe ? " is-liked" : ""}`}
                    title="Gefällt mir"
                    aria-label={likeLabel(c)}
                    aria-pressed={Boolean(c.likedByMe)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleLike(c.slug);
                    }}
                  >
                    ♥{showLikes(c) && <span className="fnx-tabular"> {c.likesCount}</span>}
                  </button>
                )}
              </div>
            </div>
            <div className="fnx-tile-body">
              <div className="fnx-tile-eyebrow" style={{ justifyContent: "flex-start" }}>
                <span className="fnx-tile-dims fnx-tabular" title={c.approximateDimensionsMm}>
                  {c.approximateDimensionsMm}
                </span>
              </div>
              <h3
                className="fnx-tile-title"
                style={{ cursor: "pointer" }}
                onClick={() => onOpenModel(c.slug)}
              >
                {c.title}
              </h3>
              <p className="fnx-tile-desc">{c.summary}</p>
              <div className="fnx-tile-footer">
                <Button size="sm" variant="primary" onClick={() => onOpenModel(c.slug)}>
                  3D &amp; Anpassen
                </Button>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  {onShare && (
                    <button
                      type="button"
                      className="fnx-icon-action"
                      title="Modell teilen & Direktlink kopieren"
                      aria-label={`„${c.title}“ teilen`}
                      onClick={() => onShare(c)}
                    >
                      🔗
                    </button>
                  )}
                  {isMember ? (
                    <>
                      <button
                        type="button"
                        className={`fnx-icon-action${c.savedByMe ? " is-active" : ""}`}
                        title="In Merkliste speichern"
                        aria-label="In Merkliste speichern"
                        aria-pressed={Boolean(c.savedByMe)}
                        onClick={() => onToggleSave(c.slug)}
                      >
                        {c.savedByMe ? "🔖" : "☆"}
                      </button>
                      {showFullMemberActions && onAddToCollection && (
                        <button
                          type="button"
                          className="fnx-icon-action"
                          title="In eigene Kollektion aufnehmen"
                          aria-label="In eigene Kollektion aufnehmen"
                          onClick={() => onAddToCollection(c)}
                        >
                          ➕
                        </button>
                      )}
                      {showFullMemberActions && onReport && (
                        <button
                          type="button"
                          className="fnx-icon-action"
                          title="Verstoß melden"
                          aria-label="Verstoß melden"
                          onClick={() => onReport(c)}
                        >
                          🚩
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="fnx-tile-meta-tag">STL · 3MF</span>
                  )}
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function CatalogPagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (next: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="fnx-pagination" role="navigation" aria-label="Seitennavigation">
      <Button
        size="sm"
        disabled={page <= 1}
        onClick={() => {
          onPageChange(Math.max(1, page - 1));
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        ← Vorherige Seite
      </Button>
      <span className="fnx-tabular" style={{ fontSize: 13.5, fontWeight: 700, padding: "0 6px" }}>
        Seite {page} / {totalPages}
      </span>
      <Button
        size="sm"
        variant="primary"
        disabled={page >= totalPages}
        onClick={() => {
          onPageChange(Math.min(totalPages, page + 1));
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        Nächste Seite →
      </Button>
    </div>
  );
}
