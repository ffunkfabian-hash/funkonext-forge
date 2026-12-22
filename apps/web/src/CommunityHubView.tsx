import React from "react";
import { categoryLabel, isTranslating, mmText, moduleLabel } from "@funkonext/contracts";
import { resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { Badge, Button, Card, Dialog, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { ConfirmDelete } from "./DeleteContent.js";
import { useOnce } from "./once.js";
import { uploadCompressedExternalImage } from "./image-upload.js";

const REPORT_REASONS = [
  "Verfassungsfeindliche / extremistische Inhalte oder Hassrede",
  "Urheberrechts- oder Markenrechtsverletzung",
  "Sicherheitsrisiko / Irreführende Angaben",
  "Spam, Werbung oder defektes Modell",
  "Sonstiger Verstoß gegen die Nutzungsbedingungen",
];

const CATEGORIES = [
  "3D-Körper & Gadgets",
  "Spiele & Würfel",
  "Schlüsselanhänger",
  "Beschriftungen & Schilder",
  "Ordnung, Gridfinity, Skådis & Kabel",
  "Kleine Ersatzteile",
  "Steck- & Wechselsysteme",
  "Stempel, Walzen & Craft",
  "Garten, Pflanzen & Barista",
  "Hinge Boxes (Klappboxen)",
  "Klemmbausteine & Sets",
  "Sport, Verein & Fan-Wappen",
  "Allgemein",
];

const FIT_RATING_LABELS: Record<string, { label: string; tone: "ok" | "warn" | "error" | "neutral" }> = {
  perfect: { label: "✓ Passt perfekt", tone: "ok" },
  slightly_tight: { label: "Etwas stramm", tone: "warn" },
  slightly_loose: { label: "Etwas locker", tone: "warn" },
  needs_tuning: { label: "Nachjustieren nötig", tone: "error" },
};

export interface ReportTarget {
  targetType: "post" | "collection" | "catalog_model" | "profile" | "make" | "comment";
  targetId: string;
  label: string;
}

export interface LogMakeTarget {
  targetType: "catalog_model" | "community_post";
  targetId: string;
  title: string;
}

export function LogMakeModal({
  target,
  onClose,
  onLogged,
}: {
  target: LogMakeTarget | null;
  onClose: () => void;
  onLogged?: (msg: string) => void;
}) {
  const [printerName, setPrinterName] = React.useState("");
  const [materialName, setMaterialName] = React.useState("PLA");
  const [nozzleMm, setNozzleMm] = React.useState("0.4");
  const [fitRating, setFitRating] = React.useState<"perfect" | "slightly_tight" | "slightly_loose" | "needs_tuning">("perfect");
  const [printNote, setPrintNote] = React.useState("");
  const [photo, setPhoto] = React.useState<File | null>(null);
  /** Already uploaded by an attempt that failed afterwards */
  const uploaded = React.useRef<{ photo: File; url: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  if (!target) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (photo && uploaded.current?.photo !== photo) {
        uploaded.current = { photo, url: (await uploadCompressedExternalImage(photo, "community_photo")).url };
      }
      const photoUrl = photo ? uploaded.current!.url : "";
      await apiRequest("/community/makes", {
        method: "POST",
        body: JSON.stringify({
          targetType: target.targetType,
          targetId: target.targetId,
          printerName: printerName.trim(),
          materialName: materialName.trim(),
          nozzleMm: Number(nozzleMm.replace(",", ".")) || 0.4,
          fitRating,
          printNote: printNote.trim(),
          photoUrl,
        }),
      });
      onLogged?.(`Nachdruck (Make) für „${target.title}“ in der Druck-Galerie gespeichert!`);
      setPrintNote("");
      setPhoto(null);
      uploaded.current = null;
      onClose();
    } catch (err: any) {
      setError(err.message || "Nachdruck konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog onClose={onClose} labelledBy="fnx-make-modal-title">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <h2 id="fnx-make-modal-title" style={{ margin: 0, fontSize: 19 }}>🖨️ Ich habe das gedruckt (Make)</h2>
          <Button size="sm" onClick={onClose} aria-label="Schließen">✕</Button>
        </div>
        <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
          Teile deine echten Druckwerte für <strong>{target.title}</strong> mit der Community.
        </p>
        {error && <p role="alert" style={{ color: "var(--fnx-error)", fontSize: 13 }}>{error}</p>}
        <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="mk-printer" label="3D-Drucker">
              <input id="mk-printer" className="fnx-input" required maxLength={60} placeholder="z. B. Ender-3 V3, Prusa MK4" value={printerName} onChange={(e) => setPrinterName(e.target.value)} />
            </ParameterField>
            <ParameterField id="mk-mat" label="Filament / Material">
              <select id="mk-mat" className="fnx-select" value={materialName} onChange={(e) => setMaterialName(e.target.value)}>
                <option value="PLA">PLA</option>
                <option value="PLA+">PLA+ / Matte PLA</option>
                <option value="PETG">PETG</option>
                <option value="TPU 95A">TPU 95A</option>
                <option value="ASA">ASA</option>
                <option value="ABS">ABS</option>
              </select>
            </ParameterField>
          </div>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="mk-nozzle" label="Düse (mm)">
              <select id="mk-nozzle" className="fnx-select" value={nozzleMm} onChange={(e) => setNozzleMm(e.target.value)}>
                <option value="0.2">0,2 mm</option>
                <option value="0.4">0,4 mm (Standard)</option>
                <option value="0.6">0,6 mm</option>
                <option value="0.8">0,8 mm</option>
              </select>
            </ParameterField>
            <ParameterField id="mk-fit" label="Passform & Druckergebnis">
              <select id="mk-fit" className="fnx-select" value={fitRating} onChange={(e) => setFitRating(e.target.value as any)}>
                <option value="perfect">✓ Passt perfekt</option>
                <option value="slightly_tight">Etwas stramm</option>
                <option value="slightly_loose">Etwas locker</option>
                <option value="needs_tuning">Nachjustieren nötig</option>
              </select>
            </ParameterField>
          </div>
          <ParameterField id="mk-photo" label="Druckfoto (optional)" hint="Wird im Browser verkleinert. Aufnahmeort und Kameradaten werden dabei entfernt.">
            <input id="mk-photo" type="file" accept="image/*" className="fnx-input" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </ParameterField>
          <ParameterField id="mk-note" label="Kurze Drucknotiz (optional, max. 240 Zeichen)">
            <input
              id="mk-note"
              className="fnx-input"
              maxLength={240}
              placeholder="z. B. 0,16 mm Schichthöhe, 3 Wände, ohne Support sauber gelöst"
              value={printNote}
              onChange={(e) => setPrintNote(e.target.value)}
            />
          </ParameterField>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Speichere …" : "Make veröffentlichen"}
            </Button>
          </div>
        </form>
    </Dialog>
  );
}

export function ReportContentModal({
  target,
  onClose,
  onSubmitted,
}: {
  target: ReportTarget | null;
  onClose: () => void;
  onSubmitted?: (msg: string) => void;
}) {
  const [reason, setReason] = React.useState(REPORT_REASONS[0]!);
  const [details, setDetails] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  if (!target) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await apiRequest("/community/reports", {
        method: "POST",
        body: JSON.stringify({
          targetType: target.targetType,
          targetId: target.targetId,
          reason,
          details,
        }),
      });
      onSubmitted?.(`Meldung eingegangen (Fall ${String(res.caseId).slice(0, 8)}). Unser Moderationsteam prüft den Inhalt.`);
      setDetails("");
      onClose();
    } catch (err: any) {
      setError(err.message || "Meldung konnte nicht gesendet werden.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog onClose={onClose} labelledBy="fnx-report-title">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <h2 id="fnx-report-title" style={{ margin: 0, fontSize: 19 }}>🚩 Inhalt melden</h2>
          <Button size="sm" onClick={onClose} aria-label="Schließen">✕</Button>
        </div>
        <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
          Betroffener Inhalt: <strong>{target.label}</strong>
        </p>
        {error && <p role="alert" style={{ color: "var(--fnx-error)", fontSize: 13 }}>{error}</p>}
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <ParameterField id="rep-reason" label="Grund der Meldung">
            <select id="rep-reason" className="fnx-select" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REPORT_REASONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </ParameterField>
          <ParameterField id="rep-details" label="Optionale Hinweise für die Moderation">
            <textarea
              id="rep-details"
              className="fnx-textarea"
              maxLength={800}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Beschreibe kurz, warum dieser Inhalt geprüft werden sollte …"
            />
          </ParameterField>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
            <Button type="submit" variant="danger" disabled={busy}>
              {busy ? "Sende Meldung …" : "Verstoß melden"}
            </Button>
          </div>
        </form>
    </Dialog>
  );
}

export interface AddToCollectionTarget {
  itemType: "catalog_model" | "community_post";
  targetId: string;
  title: string;
}

export function AddToCollectionModal({
  target,
  onClose,
  onAdded,
}: {
  target: AddToCollectionTarget | null;
  onClose: () => void;
  onAdded?: (msg: string) => void;
}) {
  const [collections, setCollections] = React.useState<any[]>([]);
  const [newTitle, setNewTitle] = React.useState("");
  const [newCat, setNewCat] = React.useState(CATEGORIES[0]!);
  const [newVis, setNewVis] = React.useState<"public" | "private">("public");
  const [newRightsConfirmed, setNewRightsConfirmed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!target) return;
    apiRequest("/community/collections?scope=own")
      .then((r) => setCollections(r.items || []))
      .catch((e: any) => setError(e.message));
  }, [target]);

  if (!target) return null;

  const addToExisting = async (colId: string, colTitle: string) => {
    setBusy(true);
    setError("");
    try {
      await apiRequest(`/community/collections/${encodeURIComponent(colId)}/items`, {
        method: "POST",
        body: JSON.stringify({ itemType: target.itemType, targetId: target.targetId }),
      });
      onAdded?.(`„${target.title}“ zur Kollektion „${colTitle}“ hinzugefügt.`);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const createAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    if (newVis === "public" && !newRightsConfirmed) {
      setError("Bitte bestätige zuerst per Checkbox die Rechte für öffentliche Kollektionen.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await apiRequest("/community/collections", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          category: newCat,
          visibility: newVis,
          rightsConfirmed: newVis === "public" ? true : undefined,
        }),
      });
      await apiRequest(`/community/collections/${encodeURIComponent(created.id)}/items`, {
        method: "POST",
        body: JSON.stringify({ itemType: target.itemType, targetId: target.targetId }),
      });
      const reviewNote =
        created.moderationStatus === "under_review"
          ? " (Hinweis: Wird vor öffentlicher Anzeige kurz durch die Moderation geprüft.)"
          : "";
      onAdded?.(`Neue Kollektion „${created.title}“ erstellt und „${target.title}“ gespeichert.${reviewNote}`);
      setNewTitle("");
      setNewRightsConfirmed(false);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog onClose={onClose} labelledBy="fnx-col-modal-title">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <h2 id="fnx-col-modal-title" style={{ margin: 0, fontSize: 19 }}>➕ In eigene Kollektion</h2>
          <Button size="sm" onClick={onClose} aria-label="Schließen">✕</Button>
        </div>
        <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
          Modell: <strong>{target.title}</strong>
        </p>
        {error && <p role="alert" style={{ color: "var(--fnx-error)", fontSize: 13 }}>{error}</p>}

        {collections.length > 0 && (
          <div style={{ display: "grid", gap: 6, marginBottom: 14 }}>
            <strong style={{ fontSize: 13 }}>Bestehende Kollektion wählen:</strong>
            {collections.map((c) => (
              <Button key={c.id} size="sm" disabled={busy} onClick={() => addToExisting(c.id, c.title)} style={{ justifyContent: "space-between" }}>
                <span><span translate="no">{c.title}</span> ({c.itemCount} Modelle)</span>
                <Badge tone={c.visibility === "public" ? "ok" : "neutral"}>
                  {c.visibility === "public" ? "Öffentlich" : "Privat"}
                </Badge>
              </Button>
            ))}
          </div>
        )}

        <form onSubmit={createAndAdd} style={{ display: "grid", gap: 10, paddingTop: 10, borderTop: "1px solid var(--fnx-border)" }}>
          <strong style={{ fontSize: 13 }}>Oder neue Kollektion erstellen:</strong>
          <input
            className="fnx-input"
            maxLength={90}
            required
            aria-label="Titel der neuen Kollektion"
            placeholder="z. B. Meine Werkstatt-Favoriten"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <div className="fnx-grid fnx-grid-2">
            <select className="fnx-select" aria-label="Kategorie" value={newCat} onChange={(e) => setNewCat(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select className="fnx-select" aria-label="Sichtbarkeit" value={newVis} onChange={(e) => setNewVis(e.target.value as any)}>
              <option value="public">Öffentlich (Community)</option>
              <option value="private">Privat (nur ich)</option>
            </select>
          </div>
          {newVis === "public" && (
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: "var(--fnx-text-muted)", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={newRightsConfirmed}
                onChange={(e) => setNewRightsConfirmed(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>Ich bestätige, dass Titel &amp; Inhalte keine Marken-, Urheber- oder gesetzlichen Rechte verletzen.</span>
            </label>
          )}
          <Button type="submit" variant="primary" disabled={busy || !newTitle.trim() || (newVis === "public" && !newRightsConfirmed)}>
            {busy ? "Speichere …" : "Kollektion erstellen & Modell hinzufügen"}
          </Button>
        </form>
    </Dialog>
  );
}

type HubTab = "for_you" | "following" | "top" | "makes" | "recommended" | "collections" | "saved";

export function CommunityHubView({
  currentUserId,
  onOpenProject,
  onOpenMember,
  onOpenCatalogSlug,
  onShareOwn,
  onNavigate,
  initialTab = "for_you",
}: {
  currentUserId: string;
  onOpenProject: (projectId: string) => void;
  onOpenMember?: (userId: string) => void;
  onOpenCatalogSlug?: (slug: string) => void;
  onShareOwn?: () => void;
  onNavigate?: (path: string) => void;
  initialTab?: HubTab;
}) {
  const [tab, setTab] = React.useState<HubTab>(initialTab);
  const [search, setSearch] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("all");
  const [moduleFilter, setModuleFilter] = React.useState("all");
  const [makeMaterialFilter, setMakeMaterialFilter] = React.useState("all");
  const [makeFitFilter, setMakeFitFilter] = React.useState("all");

  const [posts, setPosts] = React.useState<any[]>([]);
  const [userCols, setUserCols] = React.useState<any[]>([]);
  const [ownCols, setOwnCols] = React.useState<any[]>([]);
  const [makers, setMakers] = React.useState<any[]>([]);
  const [makesData, setMakesData] = React.useState<{ items: any[]; total: number; perfectPct: number | null }>({
    items: [],
    total: 0,
    perfectPct: null,
  });
  const [savedData, setSavedData] = React.useState<{ catalogModels: any[]; communityPosts: any[]; userCollections: any[] }>({
    catalogModels: [],
    communityPosts: [],
    userCollections: [],
  });
  const [openColDetail, setOpenColDetail] = React.useState<any | null>(null);
  const [createColOpen, setCreateColOpen] = React.useState(false);
  const [colTitle, setColTitle] = React.useState("");
  const [colDesc, setColDesc] = React.useState("");
  const [colCat, setColCat] = React.useState(CATEGORIES[0]!);
  const [colVis, setColVis] = React.useState<"public" | "private">("public");
  const [colRightsConfirmed, setColRightsConfirmed] = React.useState(false);
  const [reportTarget, setReportTarget] = React.useState<ReportTarget | null>(null);
  const [addColTarget, setAddColTarget] = React.useState<AddToCollectionTarget | null>(null);
  const [logMakeTarget, setLogMakeTarget] = React.useState<LogMakeTarget | null>(null);
  const [msg, setMsg] = React.useState("");
  const [toDelete, setToDelete] = React.useState<{ title: string; path: string; done: string } | null>(null);
  const once = useOnce();

  // Nur die zuletzt gestartete Abfrage darf die Anzeige setzen (späte Antworten alter Suchen werden verworfen).
  const loadSeq = React.useRef(0);
  const load = React.useCallback(async () => {
    const seq = ++loadSeq.current;
    const sortParam =
      tab === "for_you"
        ? "for_you"
        : tab === "following"
          ? "following"
          : tab === "top"
            ? "top"
            : tab === "recommended"
              ? "recommended"
              : "newest";
    const colScope = tab === "following" ? "following" : "all";
    const qs = new URLSearchParams({ sort: sortParam });
    if (categoryFilter !== "all") qs.set("category", categoryFilter);
    if (moduleFilter !== "all") qs.set("moduleId", moduleFilter);
    if (search.trim()) qs.set("q", search.trim());

    const makesQs = new URLSearchParams({ limit: "48" });
    if (makeMaterialFilter !== "all") makesQs.set("material", makeMaterialFilter);
    if (makeFitFilter !== "all") makesQs.set("fitRating", makeFitFilter);

    try {
      const [postsRes, colsRes, ownColsRes, savedRes, makersRes, makesRes] = await Promise.all([
        apiRequest(`/community/posts?${qs.toString()}`),
        apiRequest(`/community/collections?scope=${colScope}&sort=${sortParam === "following" ? "newest" : sortParam}${categoryFilter !== "all" ? `&category=${encodeURIComponent(categoryFilter)}` : ""}${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ""}`),
        apiRequest("/community/collections?scope=own"),
        apiRequest("/community/saved"),
        apiRequest("/community/makers?limit=10"),
        apiRequest(`/community/makes?${makesQs.toString()}`),
      ]);
      if (seq !== loadSeq.current) return;
      setPosts(postsRes.items || []);
      setUserCols(colsRes.items || []);
      setOwnCols(ownColsRes.items || []);
      setSavedData(savedRes || { catalogModels: [], communityPosts: [], userCollections: [] });
      setMakers(makersRes.items || []);
      setMakesData(makesRes || { items: [], total: 0, perfectPct: null });
    } catch (err: any) {
      if (seq === loadSeq.current) setMsg(err.message);
    }
  }, [tab, categoryFilter, moduleFilter, search, makeMaterialFilter, makeFitFilter]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      load();
    }, search ? 180 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const openCollection = async (colId: string) => {
    try {
      const res = await apiRequest(`/community/collections/${encodeURIComponent(colId)}`);
      setOpenColDetail(res.collection);
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  /** A second click on the same button waits for the first, and a failure is shown instead of lost. */
  const act = (key: string, action: () => Promise<void>) =>
    once(key, async () => {
      try {
        await action();
      } catch (err: any) {
        setMsg(err.message);
      }
    });

  const handleTogglePostLike = (postId: string) =>
    act(`like:${postId}`, async () => {
      await apiRequest(`/community/posts/${encodeURIComponent(postId)}/reactions`, { method: "POST" });
      await load();
      if (openColDetail) await openCollection(openColDetail.id);
    });

  const handleToggleColLike = (colId: string) =>
    act(`like:${colId}`, async () => {
      await apiRequest(`/community/collections/${encodeURIComponent(colId)}/like`, { method: "POST" });
      await load();
      if (openColDetail?.id === colId) await openCollection(colId);
    });

  const handleToggleSave = (itemType: "catalog_model" | "community_post" | "user_collection", targetId: string) =>
    act(`save:${itemType}:${targetId}`, async () => {
      const res = await apiRequest("/community/saved/toggle", {
        method: "POST",
        body: JSON.stringify({ itemType, targetId }),
      });
      setMsg(res.active ? "In deiner Merkliste gespeichert." : "Aus deiner Merkliste entfernt.");
      await load();
      if (openColDetail) await openCollection(openColDetail.id);
    });

  const handleToggleFollow = (targetUserId: string, name?: string) =>
    act(`follow:${targetUserId}`, async () => {
      const res = await apiRequest(`/community/makers/${encodeURIComponent(targetUserId)}/follow`, { method: "POST" });
      setMsg(res.following ? `Du folgst jetzt ${name || "diesem Maker"}!` : `Du folgst ${name || "diesem Maker"} nicht mehr.`);
      await load();
    });

  const handleOpenRandom = async () => {
    try {
      const qs = new URLSearchParams();
      if (categoryFilter !== "all" && categoryFilter !== "Allgemein") qs.set("category", categoryFilter);
      if (search.trim()) {
        qs.set("q", search.trim());
        if (isTranslating()) qs.set("lang", "en");
      }
      const res = await apiRequest(`/public/collections/random${qs.toString() ? `?${qs.toString()}` : ""}`);
      if (res?.item?.slug && onOpenCatalogSlug) {
        onOpenCatalogSlug(res.item.slug);
      }
    } catch (err: any) {
      setMsg(err.message || "Kein passendes zufälliges Modell gefunden.");
    }
  };

  const handleRemix = (postId: string) =>
    act("remix", async () => {
      const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}/remix`, { method: "POST" });
      onOpenProject(res.projectId);
    });

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colTitle.trim()) return;
    if (colVis === "public" && !colRightsConfirmed) {
      setMsg("Bitte bestätige zuerst per Checkbox die Rechte für öffentliche Kollektionen.");
      return;
    }
    try {
      const res = await apiRequest("/community/collections", {
        method: "POST",
        body: JSON.stringify({
          title: colTitle.trim(),
          description: colDesc.trim(),
          category: colCat,
          visibility: colVis,
          rightsConfirmed: colVis === "public" ? true : undefined,
        }),
      });
      setColTitle("");
      setColDesc("");
      setColRightsConfirmed(false);
      setCreateColOpen(false);
      const reviewNote =
        res.moderationStatus === "under_review"
          ? " Hinweis: Wegen eines Marken- oder Prüfbegriffs wird die Kollektion vor der öffentlichen Anzeige kurz durch die Moderation geprüft."
          : "";
      setMsg(`Kollektion „${res.title}“ erstellt! Du kannst jetzt beliebige Modelle über „➕ Kollektion“ hinzufügen.${reviewNote}`);
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const savedTotal =
    savedData.catalogModels.length + savedData.communityPosts.length + savedData.userCollections.length;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 12 }}>
        <div>
          <h1 style={{ margin: "0 0 4px" }}>Community &amp; Entdecken</h1>
          <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
            Entdecke Modelle und Nachdrucke anderer Mitglieder, sammle sie in Kollektionen oder zeige deine eigenen.
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {onOpenCatalogSlug && (
            <Button size="sm" onClick={handleOpenRandom}>
              🎲 Zufällig
            </Button>
          )}
          {onNavigate && (
            <Button size="sm" onClick={() => onNavigate("/app/decisions")}>
              Entscheidungen zu deinen Inhalten
            </Button>
          )}
          <Button size="sm" onClick={() => setCreateColOpen((v) => !v)}>
            + Eigene Kollektion erstellen
          </Button>
          {onShareOwn && (
            <Button size="sm" variant="primary" onClick={onShareOwn}>
              + Modell veröffentlichen
            </Button>
          )}
        </div>
      </div>

      {msg && (
        <Card role="status" style={{ padding: "10px 14px", borderColor: "var(--fnx-accent)" }}>
          {msg}
        </Card>
      )}

      {toDelete && (
        <ConfirmDelete
          title={toDelete.title}
          confirmLabel="Endgültig löschen"
          onClose={() => setToDelete(null)}
          onConfirm={async () => {
            await apiRequest(toDelete.path, { method: "DELETE" });
            setToDelete(null);
            setMsg(toDelete.done);
            await load();
          }}
        >
          <p>Das lässt sich nicht rückgängig machen. Die Modelle selbst bleiben erhalten.</p>
        </ConfirmDelete>
      )}

      {/* Create Own User Collection Form */}
      {createColOpen && (
        <Card>
          <h2 style={{ margin: "0 0 10px", fontSize: 17 }}>Neue Nutzer-Kollektion erstellen</h2>
          <form onSubmit={handleCreateCollection} style={{ display: "grid", gap: 10 }}>
            <ParameterField id="uc-title" label="Titel der Kollektion">
              <input id="uc-title" className="fnx-input" required maxLength={90} placeholder="z. B. Meine besten Werkstatt-Boxen & Halter" value={colTitle} onChange={(e) => setColTitle(e.target.value)} />
            </ParameterField>
            <ParameterField id="uc-desc" label="Beschreibung">
              <textarea id="uc-desc" className="fnx-textarea" maxLength={1200} placeholder="Wofür ist diese Sammlung gedacht?" value={colDesc} onChange={(e) => setColDesc(e.target.value)} />
            </ParameterField>
            <div className="fnx-grid fnx-grid-2">
              <ParameterField id="uc-cat" label="Kategorie">
                <select id="uc-cat" className="fnx-select" value={colCat} onChange={(e) => setColCat(e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
                </select>
              </ParameterField>
              <ParameterField id="uc-vis" label="Sichtbarkeit">
                <select id="uc-vis" className="fnx-select" value={colVis} onChange={(e) => setColVis(e.target.value as any)}>
                  <option value="public">Öffentlich (für andere sichtbar &amp; speicherbar)</option>
                  <option value="private">Privat (nur für mich sichtbar)</option>
                </select>
              </ParameterField>
            </div>
            {colVis === "public" && (
              <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13.5, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={colRightsConfirmed}
                  onChange={(e) => setColRightsConfirmed(e.target.checked)}
                  style={{ marginTop: 3 }}
                />
                <span>
                  Ich bestätige, dass Titel, Beschreibung und Tags keine fremden Marken-, Vereins- oder Urheberrechte sowie
                  keine gesetzlichen Verbote (§ 86a StGB) verletzen.
                </span>
              </label>
            )}
            <div style={{ display: "flex", gap: 8 }}>
              <Button type="submit" variant="primary" disabled={colVis === "public" && !colRightsConfirmed}>
                {colVis === "public" ? "Kollektion veröffentlichen" : "Private Kollektion speichern"}
              </Button>
              <Button onClick={() => setCreateColOpen(false)}>Abbrechen</Button>
            </div>
          </form>
        </Card>
      )}

      {/* Main Discovery Tabs (swipeable on mobile!) */}
      <div className="fnx-filter-bar" role="tablist" aria-label="Community Ansichten">
        {(
          [
            ["for_you", "✨ Für dich"],
            ["following", "👥 Gefolgt"],
            ["top", "🔥 Top"],
            ["makes", `🖨️ Druck-Galerie (${makesData.total})`],
            ["recommended", "⭐ Empfehlungen"],
            ["collections", `📚 Kollektionen (${userCols.length})`],
            ["saved", `🔖 Gespeichert (${savedTotal})`],
          ] as Array<[HubTab, string]>
        ).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            role="tab"
            aria-selected={tab === id}
            variant={tab === id ? "primary" : "default"}
            onClick={() => {
              setTab(id);
              setOpenColDetail(null);
            }}
          >
            {label}
          </Button>
        ))}
      </div>

      {/* Search & Filter Bar */}
      {tab !== "saved" && tab !== "makes" && !openColDetail && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <input
            type="search"
            className="fnx-input fnx-search-input"
            placeholder="Modell, Autor oder Tag …"
            aria-label="Community durchsuchen"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="fnx-select" style={{ width: "auto", minWidth: 180 }} aria-label="Kategorie filtern" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="all">Alle Kategorien</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
          </select>
          {tab !== "collections" && (
            <select className="fnx-select" style={{ width: "auto", minWidth: 160 }} aria-label="Modul filtern" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
              <option value="all">Alle Generatoren</option>
              <option value="gadgets-3d">3D-Körper &amp; Gadgets</option>
              <option value="tabletop-games">Spiele &amp; Würfel</option>
              <option value="keychain-tags">Schlüsselanhänger</option>
              <option value="labels">Beschriftungen &amp; Schilder</option>
              <option value="spare-parts">Kleine Ersatzteile</option>
              <option value="swap-tags">Wechselsysteme</option>
              <option value="stamp-craft">Stempel, Walzen &amp; Garten</option>
              <option value="hinge-box">Klappboxen</option>
              <option value="brick-builder">Klemmbausteine</option>
            </select>
          )}
        </div>
      )}

      {/* OPEN USER COLLECTION DETAIL VIEW (Browse & save whole collection OR individual models!) */}
      {openColDetail && (
        <Card style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <Button size="sm" onClick={() => setOpenColDetail(null)}>← Zurück</Button>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <Button size="sm" aria-pressed={Boolean(openColDetail.likedByMe)} variant={openColDetail.likedByMe ? "primary" : "default"} onClick={() => handleToggleColLike(openColDetail.id)}>
                ♥ {openColDetail.likesCount}
              </Button>
              <Button size="sm" aria-pressed={Boolean(openColDetail.savedByMe)} variant={openColDetail.savedByMe ? "primary" : "default"} onClick={() => handleToggleSave("user_collection", openColDetail.id)}>
                {openColDetail.savedByMe ? "🔖 Gespeichert" : "🔖 Ganze Kollektion speichern"}
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  setReportTarget({
                    targetType: "collection",
                    targetId: openColDetail.id,
                    label: `Kollektion: ${openColDetail.title}`,
                  })
                }
              >
                🚩 Melden
              </Button>
            </div>
          </div>

          <div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
              <Badge>{openColDetail.category}</Badge>
              <Badge tone="ok">{openColDetail.items?.length || 0} Modelle</Badge>
              <Badge>{openColDetail.visibility === "public" ? "Öffentlich" : "Privat"}</Badge>
            </div>
            <h2 translate="no" style={{ margin: "0 0 4px" }}>{openColDetail.title}</h2>
            <p translate={openColDetail.description ? "no" : undefined} style={{ margin: "0 0 6px", color: "var(--fnx-text-muted)", fontSize: 14 }}>{openColDetail.description || "Kuratierte Nutzer-Sammlung."}</p>
            <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)" }}>
              Erstellt von <strong translate="no">{openColDetail.ownerName}</strong> · ♥ {openColDetail.likesCount} · 🔖 {openColDetail.savesCount}× gespeichert
            </div>
          </div>

          {(!openColDetail.items || openColDetail.items.length === 0) ? (
            <p style={{ color: "var(--fnx-text-muted)", margin: 0 }}>
              Noch keine Modelle in dieser Kollektion. Öffne beliebige Modelle in den Kollektionen oder der Community und klicke auf „➕ Kollektion“.
            </p>
          ) : (
            <div className="fnx-grid fnx-grid-3">
              {openColDetail.items.map((it: any) => (
                <Card key={`${it.itemType}-${it.targetId}`}>
                  {it.coverImageUrl ? (
                    <img className="fnx-cover-photo" src={it.coverImageUrl} alt={it.title} loading="lazy" />
                  ) : it.thumbnailUrl ? (
                    <div className="fnx-preview-box">
                      <img src={it.thumbnailUrl} alt={`3D-Vorschau: ${it.title}`} loading="lazy" decoding="async" />
                    </div>
                  ) : null}
                  <h4 style={{ margin: "10px 0 6px" }}>{it.title}</h4>
                  <p style={{ margin: "0 0 10px", fontSize: 13, color: "var(--fnx-text-muted)" }}>{it.summary}</p>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <Button
                      size="sm"
                      variant={it.savedByMe ? "primary" : "default"}
                      onClick={() => handleToggleSave(it.itemType, it.targetId)}
                    >
                      {it.savedByMe ? "🔖 Gespeichert" : "🔖 Einzeln speichern"}
                    </Button>
                    {it.itemType === "catalog_model" && onOpenCatalogSlug && (
                      <Button size="sm" variant="primary" onClick={() => onOpenCatalogSlug(it.slug)}>
                        Öffnen →
                      </Button>
                    )}
                    {it.itemType === "community_post" && (
                      <Button size="sm" variant="primary" onClick={() => handleRemix(it.postId)}>
                        Remixen
                      </Button>
                    )}
                    {openColDetail.ownerId === currentUserId && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() =>
                          act(`remove:${it.targetId}`, async () => {
                            await apiRequest(`/community/collections/${encodeURIComponent(openColDetail.id)}/items`, {
                              method: "DELETE",
                              body: JSON.stringify({ itemType: it.itemType, targetId: it.targetId }),
                            });
                            await openCollection(openColDetail.id);
                            await load();
                          })
                        }
                      >
                        Entfernen
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TAB: FÜR DICH / GEFOLGT / TOP / EMPFEHLUNGEN (Community Models + Top Makers + Featured Collections) */}
      {!openColDetail && (tab === "for_you" || tab === "following" || tab === "top" || tab === "recommended") && (
        <div style={{ display: "grid", gap: 18 }}>
          {/* Compact Top Makers Discovery Strip */}
          {makers.length > 0 && (tab === "for_you" || tab === "following") && (
            <section style={{ display: "grid", gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>
                {tab === "following" ? "👥 Aktive Maker zum Folgen" : "🏆 Aktive Maker in der Community"}
              </h2>
              <div style={{ display: "flex", gap: 10, overflowX: "auto", paddingBottom: 4 }}>
                {makers.slice(0, 6).map((m) => (
                  <Card key={m.id} style={{ minWidth: 215, flex: "0 0 auto", padding: "12px 14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      {onOpenMember ? (
                        <a href={`/app/members/${m.id}`} style={{ fontWeight: 700, fontSize: 14 }} onClick={(e) => { e.preventDefault(); onOpenMember(m.id); }}>
                          <span translate="no">{m.displayName}</span>
                        </a>
                      ) : (
                        <strong translate="no">{m.displayName}</strong>
                      )}
                      {!m.isSelf && (
                        <Button size="sm" aria-pressed={Boolean(m.followedByMe)} variant={m.followedByMe ? "primary" : "default"} onClick={() => handleToggleFollow(m.id, m.displayName)}>
                          {m.followedByMe ? "✓ Gefolgt" : "+ Folgen"}
                        </Button>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>
                      {m.followersCount} Follower · {m.publishedCount} Modelle · {m.makesCount} Makes
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {posts.length === 0 ? (
            <Card>
              <div style={{ display: "grid", gap: 10 }}>
                <strong>
                  {tab === "following"
                    ? "Noch keine Beiträge von Makern, denen du folgst."
                    : "Noch keine veröffentlichten Community-Modelle in diesem Filter."}
                </strong>
                <span style={{ color: "var(--fnx-text-muted)", fontSize: 14 }}>
                  {tab === "following"
                    ? "Folge oben aktiven Makern oder entdecke neue Entwürfe im „Für dich“-Feed — sobald sie ein Modell teilen, erscheint es hier!"
                    : "Veröffentliche dein erstes eigenes Modell oder entdecke die fertigen Vorlagen. Was dir gefällt und wem du folgst, bestimmt, was du unter „Für dich“ siehst."}
                </span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {onShareOwn && <Button size="sm" variant="primary" onClick={onShareOwn}>+ Eigenes Modell veröffentlichen</Button>}
                  {onOpenCatalogSlug && (
                    <Button size="sm" onClick={() => onOpenCatalogSlug("")}>Vorlagen ansehen</Button>
                  )}
                </div>
              </div>
            </Card>
          ) : (
            <div className="fnx-grid fnx-grid-3">
              {posts.map((p) => (
                <Card key={p.id} className="fnx-card--interactive">
                  {p.coverImageUrl ? (
                    <img className="fnx-cover-photo" src={p.coverImageUrl} alt={`Druckfoto: ${p.title}`} loading="lazy" />
                  ) : p.thumbnailUrl ? (
                    <div className="fnx-preview-box" style={{ marginBottom: 10 }}>
                      <img src={p.thumbnailUrl} alt={`3D-Vorschau: ${p.title}`} loading="lazy" decoding="async" />
                    </div>
                  ) : null}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                    <Badge>{moduleLabel(p.moduleId)}</Badge>
                    {p.category && <Badge>{categoryLabel(p.category)}</Badge>}
                    {p.publicCatalogRecommended && <Badge tone="ok">⭐ Empfohlen</Badge>}
                    {p.originPostId && <Badge tone="neutral">🔀 Remix</Badge>}
                    {p.makesCount > 0 && (
                      <Badge tone="ok">
                        🖨️ {p.makesCount} Make{p.makesCount === 1 ? "" : "s"}
                        {p.perfectFitPct !== null ? ` · ${p.perfectFitPct}% ✓` : ""}
                      </Badge>
                    )}
                  </div>
                  <h3 translate="no" style={{ margin: "0 0 6px" }}>{p.title}</h3>
                  <p translate="no" style={{ fontSize: 13.5, color: "var(--fnx-text-muted)", whiteSpace: "pre-line", margin: "0 0 10px" }}>
                    {p.description}
                  </p>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, fontSize: 12.5, color: "var(--fnx-text-muted)", marginBottom: 10 }}>
                    <span>
                      Von{" "}
                      {onOpenMember ? (
                        <a href={`/app/members/${p.authorId}`} style={{ fontWeight: 700 }} onClick={(e) => { e.preventDefault(); onOpenMember(p.authorId); }}>
                          <span translate="no">{p.authorName}</span>
                        </a>
                      ) : (
                        <strong translate="no">{p.authorName}</strong>
                      )}{" "}
                      · ♥ {p.likesCount} · 🖨️ {p.makesCount || 0} · 🔀 {p.remixesCount}
                    </span>
                    {p.authorId !== currentUserId && (
                      <Button size="sm" aria-pressed={Boolean(p.authorFollowedByMe)} variant={p.authorFollowedByMe ? "primary" : "default"} onClick={() => handleToggleFollow(p.authorId, p.authorName)}>
                        {p.authorFollowedByMe ? "✓ Gefolgt" : "+ Folgen"}
                      </Button>
                    )}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <Button size="sm" aria-pressed={Boolean(p.likedByMe)} variant={p.likedByMe ? "primary" : "default"} onClick={() => handleTogglePostLike(p.id)}>
                      ♥ {p.likesCount}
                    </Button>
                    {onNavigate && (
                      <Button size="sm" aria-label={`Kommentare zu „${p.title}“, bisher ${p.commentsCount}`} onClick={() => onNavigate(`/app/community/posts/${encodeURIComponent(p.id)}`)}>
                        💬 Kommentare ({p.commentsCount})
                      </Button>
                    )}
                    <Button size="sm" onClick={() => setLogMakeTarget({ targetType: "community_post", targetId: p.id, title: p.title })}>
                      🖨️ Gedruckt
                    </Button>
                    <Button size="sm" aria-pressed={Boolean(p.savedByMe)} variant={p.savedByMe ? "primary" : "default"} onClick={() => handleToggleSave("community_post", p.id)}>
                      {p.savedByMe ? "🔖 Gespeichert" : "🔖 Speichern"}
                    </Button>
                    <Button size="sm" onClick={() => setAddColTarget({ itemType: "community_post", targetId: p.id, title: p.title })}>
                      ➕ Kollektion
                    </Button>
                    {p.postKind === "model_recipe" && (
                      <Button size="sm" variant="primary" onClick={() => handleRemix(p.id)}>
                        Remixen
                      </Button>
                    )}
                    <Button
                      size="sm"
                      title="Verstoß melden"
                      onClick={() => setReportTarget({ targetType: "post", targetId: p.id, label: p.title })}
                    >
                      🚩
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {/* Also surface Top/Recommended User Collections directly inside Für dich / Top / Empfehlungen */}
          {userCols.length > 0 && (
            <section style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h2 style={{ margin: 0, fontSize: 19 }}>📚 Empfohlene Nutzer-Kollektionen</h2>
                <Button size="sm" onClick={() => setTab("collections")}>Alle Kollektionen →</Button>
              </div>
              <div className="fnx-grid fnx-grid-3">
                {userCols.slice(0, 3).map((c) => (
                  <Card key={c.id} className="fnx-card--interactive">
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                      <Badge>{c.category}</Badge>
                      <Badge tone="ok">{c.itemCount} Modelle</Badge>
                    </div>
                    <h3 translate="no" style={{ margin: "0 0 6px" }}>{c.title}</h3>
                    <p translate={c.description ? "no" : undefined} style={{ margin: "0 0 10px", fontSize: 13, color: "var(--fnx-text-muted)" }}>{c.description || "Kuratierte Community-Sammlung."}</p>
                    <div style={{ fontSize: 12, color: "var(--fnx-text-muted)", marginBottom: 10 }}>
                      Von <strong translate="no">{c.ownerName}</strong> · ♥ {c.likesCount} · 🔖 {c.savesCount}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <Button size="sm" variant="primary" onClick={() => openCollection(c.id)}>Öffnen</Button>
                      <Button size="sm" aria-pressed={Boolean(c.likedByMe)} variant={c.likedByMe ? "primary" : "default"} onClick={() => handleToggleColLike(c.id)}>♥ {c.likesCount}</Button>
                      <Button size="sm" aria-pressed={Boolean(c.savedByMe)} variant={c.savedByMe ? "primary" : "default"} onClick={() => handleToggleSave("user_collection", c.id)}>
                        {c.savedByMe ? "🔖 Gespeichert" : "🔖 Speichern"}
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB: DRUCK-GALERIE (MAKES — echte Nachdrucke mit Drucker, Material & Passform) */}
      {!openColDetail && tab === "makes" && (
        <div style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <select className="fnx-select" style={{ width: "auto" }} aria-label="Material filtern" value={makeMaterialFilter} onChange={(e) => setMakeMaterialFilter(e.target.value)}>
                <option value="all">Alle Materialien</option>
                <option value="PLA">PLA</option>
                <option value="PLA+">PLA+</option>
                <option value="PETG">PETG</option>
                <option value="TPU 95A">TPU 95A</option>
                <option value="ASA">ASA</option>
                <option value="ABS">ABS</option>
              </select>
              <select className="fnx-select" style={{ width: "auto" }} aria-label="Passform filtern" value={makeFitFilter} onChange={(e) => setMakeFitFilter(e.target.value)}>
                <option value="all">Alle Passform-Wertungen</option>
                <option value="perfect">✓ Passt perfekt</option>
                <option value="slightly_tight">Etwas stramm</option>
                <option value="slightly_loose">Etwas locker</option>
                <option value="needs_tuning">Nachjustieren nötig</option>
              </select>
            </div>
            {makesData.perfectPct !== null && (
              <Badge tone="ok">{makesData.perfectPct} % „Passt perfekt“ aus {makesData.total} Drucken</Badge>
            )}
          </div>

          {makesData.items.length === 0 ? (
            <Card>
              <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
                Noch keine dokumentierten Nachdrucke (Makes) in diesem Filter. Öffne ein beliebiges Katalog- oder Community-Modell und klicke auf „🖨️ Gedruckt“, um dein Druckergebnis mit Drucker &amp; Filament zu teilen!
              </p>
            </Card>
          ) : (
            <div className="fnx-grid fnx-grid-3">
              {makesData.items.map((mk) => {
                const fit = FIT_RATING_LABELS[mk.fitRating] || FIT_RATING_LABELS.perfect!;
                return (
                  <Card key={mk.id} className="fnx-card--interactive">
                    {mk.photoUrl ? (
                      <img className="fnx-cover-photo" src={mk.photoUrl} alt={`Druckfoto: ${mk.targetTitle}`} loading="lazy" />
                    ) : mk.targetThumbnailUrl ? (
                      <div className="fnx-preview-box" style={{ marginBottom: 10 }}>
                        <img src={mk.targetThumbnailUrl} alt={`3D-Vorschau: ${mk.targetTitle}`} loading="lazy" decoding="async" />
                      </div>
                    ) : null}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                      <Badge tone={fit.tone}>{fit.label}</Badge>
                      <Badge>{mk.materialName} · {mmText(mk.nozzleMm)} mm</Badge>
                    </div>
                    <h3 style={{ margin: "0 0 4px", fontSize: 16 }} translate={mk.targetType === "community_post" ? "no" : undefined}>{mk.targetTitle}</h3>
                    <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)", marginBottom: 6 }}>
                      Gedruckt von{" "}
                      {onOpenMember ? (
                        <a href={`/app/members/${mk.authorId}`} style={{ fontWeight: 700 }} onClick={(e) => { e.preventDefault(); onOpenMember(mk.authorId); }}>
                          <span translate="no">{mk.authorName}</span>
                        </a>
                      ) : (
                        <strong translate="no">{mk.authorName}</strong>
                      )}{" "}
                      auf <strong translate="no">{mk.printerName}</strong>
                    </div>
                    {mk.printNote && (
                      <p translate="no" style={{ margin: "0 0 10px", fontSize: 13, color: "var(--fnx-text-muted)" }}>{mk.printNote}</p>
                    )}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {mk.targetExists && mk.targetType === "catalog_model" && onOpenCatalogSlug && (
                        <Button size="sm" variant="primary" onClick={() => onOpenCatalogSlug(mk.targetId)}>Zur Vorlage →</Button>
                      )}
                      {mk.targetExists && mk.targetType === "community_post" && (
                        <Button size="sm" variant="primary" onClick={() => handleRemix(mk.targetId)}>Remixen</Button>
                      )}
                      {mk.canDelete && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            setToDelete({
                              title: `Nachdruck von „${mk.targetTitle}“ löschen?`,
                              path: `/community/makes/${encodeURIComponent(mk.id)}`,
                              done: "Nachdruck entfernt.",
                            })
                          }
                        >
                          Löschen
                        </Button>
                      )}
                      <Button size="sm" title="Nachdruck melden" onClick={() => setReportTarget({ targetType: "make", targetId: mk.id, label: `Make: ${mk.targetTitle}` })}>
                        🚩
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: USER-KOLLEKTIONEN */}
      {!openColDetail && tab === "collections" && (
        <div style={{ display: "grid", gap: 14 }}>
          {userCols.length === 0 ? (
            <Card>
              <p style={{ margin: "0 0 10px", color: "var(--fnx-text-muted)" }}>
                Es gibt noch keine veröffentlichten Nutzer-Kollektionen in dieser Auswahl. Erstelle die erste eigene Kollektion!
              </p>
              <Button size="sm" variant="primary" onClick={() => setCreateColOpen(true)}>+ Erste Kollektion erstellen</Button>
            </Card>
          ) : (
            <div className="fnx-grid fnx-grid-3">
              {userCols.map((c) => (
                <Card key={c.id} className="fnx-card--interactive">
                  {Array.isArray(c.previewItems) && c.previewItems.length > 0 && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 10 }}>
                      {c.previewItems.slice(0, 4).map((pi: any) => (
                        <div key={`${pi.itemType}-${pi.targetId}`} className="fnx-preview-box">
                          {(pi.coverImageUrl || pi.thumbnailUrl) && (
                            <img src={pi.coverImageUrl || pi.thumbnailUrl} alt={pi.title || "Vorschau"} loading="lazy" decoding="async" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                    <Badge>{c.category}</Badge>
                    <Badge tone="ok">{c.itemCount} Modelle</Badge>
                    {c.visibility === "private" && <Badge tone="warn">Privat</Badge>}
                  </div>
                  <h3 translate="no" style={{ margin: "0 0 6px" }}>{c.title}</h3>
                  <p translate={c.description ? "no" : undefined} style={{ margin: "0 0 10px", fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                    {c.description || "Von der Community zusammengestellte Kollektion."}
                  </p>
                  <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)", marginBottom: 10 }}>
                    Von <strong translate="no">{c.ownerName}</strong> · ♥ {c.likesCount} · 🔖 {c.savesCount}× gespeichert
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <Button size="sm" variant="primary" onClick={() => openCollection(c.id)}>Modelle ansehen</Button>
                    <Button size="sm" aria-pressed={Boolean(c.likedByMe)} variant={c.likedByMe ? "primary" : "default"} onClick={() => handleToggleColLike(c.id)}>♥ {c.likesCount}</Button>
                    <Button size="sm" aria-pressed={Boolean(c.savedByMe)} variant={c.savedByMe ? "primary" : "default"} onClick={() => handleToggleSave("user_collection", c.id)}>
                      {c.savedByMe ? "🔖 Gespeichert" : "🔖 Speichern"}
                    </Button>
                    <Button size="sm" title="Kollektion melden" onClick={() => setReportTarget({ targetType: "collection", targetId: c.id, label: `Kollektion: ${c.title}` })}>
                      🚩
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: GESPEICHERT (Saved Models, Saved User Collections & Own Collections) */}
      {!openColDetail && tab === "saved" && (
        <div style={{ display: "grid", gap: 18 }}>
          <section style={{ display: "grid", gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>📚 Meine eigenen Kollektionen ({ownCols.length})</h2>
            {ownCols.length === 0 ? (
              <Card>
                <p style={{ margin: "0 0 8px", color: "var(--fnx-text-muted)" }}>Du hast noch keine eigenen Kollektionen angelegt.</p>
                <Button size="sm" variant="primary" onClick={() => setCreateColOpen(true)}>+ Neue Kollektion anlegen</Button>
              </Card>
            ) : (
              <div className="fnx-grid fnx-grid-3">
                {ownCols.map((c) => (
                  <Card key={c.id}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                      <Badge>{c.visibility === "public" ? "Öffentlich" : "Privat"}</Badge>
                      <Badge tone="ok">{c.itemCount} Modelle</Badge>
                      {c.moderationStatus === "under_review" && <Badge tone="warn">⏳ In Moderationsprüfung</Badge>}
                      {c.moderationStatus === "hidden" && <Badge tone="error">🚫 Ausgeblendet</Badge>}
                    </div>
                    <h3 translate="no" style={{ margin: "0 0 6px" }}>{c.title}</h3>
                    <div style={{ display: "flex", gap: 6 }}>
                      <Button size="sm" variant="primary" onClick={() => openCollection(c.id)}>Verwalten</Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() =>
                          setToDelete({
                            title: `Kollektion „${c.title}“ endgültig löschen?`,
                            path: `/community/collections/${encodeURIComponent(c.id)}`,
                            done: `Kollektion „${c.title}“ gelöscht.`,
                          })
                        }
                      >
                        Löschen
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section style={{ display: "grid", gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>🔖 Gespeicherte Kollektionen anderer Nutzer ({savedData.userCollections.length})</h2>
            {savedData.userCollections.length === 0 ? (
              <Card style={{ color: "var(--fnx-text-muted)" }}>Noch keine fremden Kollektionen gespeichert.</Card>
            ) : (
              <div className="fnx-grid fnx-grid-3">
                {savedData.userCollections.map((c) => (
                  <Card key={c.id}>
                    <h3 translate="no" style={{ margin: "0 0 4px" }}>{c.title}</h3>
                    <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)", marginBottom: 10 }}>
                      Von <strong translate="no">{c.ownerName}</strong> · {c.itemCount} Modelle
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <Button size="sm" variant="primary" onClick={() => openCollection(c.id)}>Öffnen</Button>
                      <Button size="sm" onClick={() => handleToggleSave("user_collection", c.id)}>Entfernen</Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section style={{ display: "grid", gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>
              ⭐ Gespeicherte Einzelmodelle ({savedData.catalogModels.length + savedData.communityPosts.length})
            </h2>
            {savedData.catalogModels.length + savedData.communityPosts.length === 0 ? (
              <Card style={{ color: "var(--fnx-text-muted)" }}>
                Noch keine einzelnen Modelle gespeichert. Klicke bei einem beliebigen Katalog- oder Community-Modell auf „🔖 Speichern“.
              </Card>
            ) : (
              <div className="fnx-grid fnx-grid-3">
                {savedData.catalogModels.map((m) => (
                  <Card key={m.slug}>
                    <div className="fnx-preview-box" style={{ marginBottom: 10 }}>
                      <img
                        src={resolveThumbnailUrl(m, "collection")}
                        alt={`3D-Vorschau: ${m.title}`}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                    <h4 style={{ margin: "0 0 6px" }}>{m.title}</h4>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {onOpenCatalogSlug && <Button size="sm" variant="primary" onClick={() => onOpenCatalogSlug(m.slug)}>Öffnen →</Button>}
                      <Button size="sm" onClick={() => handleToggleSave("catalog_model", m.slug)}>Entfernen</Button>
                    </div>
                  </Card>
                ))}
                {savedData.communityPosts.map((p) => (
                  <Card key={p.id}>
                    {(p.coverImageUrl || p.thumbnailUrl) ? (
                      <div className="fnx-preview-box" style={{ marginBottom: 10 }}>
                        <img src={p.coverImageUrl || p.thumbnailUrl} alt={`3D-Vorschau: ${p.title}`} loading="lazy" decoding="async" />
                      </div>
                    ) : null}
                    <h4 translate="no" style={{ margin: "0 0 6px" }}>{p.title}</h4>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <Button size="sm" variant="primary" onClick={() => handleRemix(p.id)}>Remixen</Button>
                      <Button size="sm" onClick={() => handleToggleSave("community_post", p.id)}>Entfernen</Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <ReportContentModal target={reportTarget} onClose={() => setReportTarget(null)} onSubmitted={(m) => setMsg(m)} />
      <AddToCollectionModal target={addColTarget} onClose={() => setAddColTarget(null)} onAdded={(m) => setMsg(m)} />
      <LogMakeModal target={logMakeTarget} onClose={() => setLogMakeTarget(null)} onLogged={(m) => { setMsg(m); load(); }} />
    </div>
  );
}
