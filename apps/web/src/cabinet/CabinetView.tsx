import { SpinView } from "../SpinView.js";
import React from "react";
import {
  CABINET_BOUNDS,
  CABINET_COLORS,
  CABINET_MODULE_ID,
  CABINET_MODULES,
  CABINET_TEMPLATES,
  MAX_CABINET_ITEMS,
  MAX_CABINET_LABEL_CHARS,
  MAX_CABINET_NAME_CHARS,
  MAX_CABINET_PIECES,
  MAX_CABINET_TRIANGLES,
  MIN_CABINET_BED_MM,
  PRINTER_CHOICES,
  cabinetBed,
  cabinetBomCsv,
  cabinetColorText,
  cabinetFileName,
  cabinetInterior,
  cabinetKit,
  cabinetModule,
  cabinetModuleProblem,
  cabinetPieceCount,
  cabinetTriangleEstimate,
  cabinetSummary,
  checkCabinetPlan,
  footprint,
  friendlyErrorMessage,
  layCabinetLiner,
  parseCabinetPlan,
  readCabinetFile,
  writeCabinetFile,
  type CabinetCategory,
  type CabinetField,
  type CabinetItem,
  type CabinetPlan,
  type CabinetRoom,
  type GeometryPart,
  type GeometryResult,
  textLocale,
  tr,
  withCabinetFloor,
} from "@funkonext/contracts";
import { Button, Dialog, NumberField, ParameterField, Viewport3D } from "@funkonext/ui";
import { ViewOnly, type AskForAccount } from "../AccountGate.js";
import { apiRequest, noticeLostSession } from "../api.js";
import { clearGuestDraft, loadGuestDraft, saveGuestDraft } from "../guest-draft.js";
import {
  acceptPlan,
  addModule,
  browserHasWebGL,
  commitPlan,
  copyModule,
  moveModule,
  patchItem,
  redoPlan,
  removeModule,
  snapTo,
  startHistory,
  undoPlan,
  type CabinetHistory,
} from "./cabinet-view-model.js";
import "./cabinet.css";

const DRAFT_SLUG = "schrank";
const DRAFT_VERSION = "schema-1";

const FIELD_LABELS: Record<CabinetField, { label: string; unit?: string; step: number; integer?: boolean }> = {
  wall: { label: "Wand und Boden", unit: "mm", step: 0.2 },
  cols: { label: "Spalten", step: 1, integer: true },
  rows: { label: "Reihen", step: 1, integer: true },
  hole: { label: "Lochmaß", unit: "mm", step: 1 },
  label: { label: "Text", step: 1 },
  play: { label: "Spiel", unit: "mm", step: 0.05 },
};
const holeLabel = (type: CabinetItem["type"]) => (type === "cables" ? "Schlitzbreite" : type === "bottles" ? "Durchmesser" : "Lochmaß");
const mm = (v: number) => String(Number(v.toFixed(1))).replace(".", ",");

function saveBlob(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function fileNameFrom(disposition: string | null, fallback: string) {
  const star = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (star) {
    try {
      return decodeURIComponent(star);
    } catch {}
  }
  return disposition?.match(/filename="([^"]+)"/i)?.[1] ?? fallback;
}

async function postCabinet(path: "preview" | "package", body: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/public/cabinet/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Keine Verbindung zum Server. Prüfe deine Internetverbindung und versuche es noch einmal.");
  }
  if (!res.ok) {
    let data: { code?: string; message?: string } = {};
    try {
      data = await res.json();
    } catch {}
    noticeLostSession(res.status, data.code);
    throw Object.assign(new Error(friendlyErrorMessage(data.code, data.message) || `HTTP ${res.status}`), { status: res.status });
  }
  return res;
}

function readProjectId(): string | null {
  const id = new URLSearchParams(window.location.search).get("projekt");
  return id && /^[A-Za-z0-9-]{8,64}$/.test(id) ? id : null;
}

interface CabinetDraft {
  parameters: unknown;
  revisionCounter: number;
}

/** Unsaved values of a plan from the account, kept in this browser under the same key as in the studio. */
const draftKey = (userId: string, projectId: string) => `fnx-draft:${userId}:${projectId}`;
function readPlanDraft(userId: string, projectId: string): CabinetDraft | null {
  try {
    return JSON.parse(localStorage.getItem(draftKey(userId, projectId)) ?? "null");
  } catch {
    return null;
  }
}
function writePlanDraft(userId: string, projectId: string, draft: CabinetDraft | null) {
  try {
    if (draft) localStorage.setItem(draftKey(userId, projectId), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(userId, projectId));
  } catch {}
}

/** `userId` is null for visitors without an account: they look at the templates, everything else asks for an account. */
export function CabinetView({ userId, onNavigate, onNeedAccount }: { userId: string | null; onNavigate: (path: string) => void; onNeedAccount: AskForAccount }) {
  const isMember = userId !== null;
  const askForAccount = () => onNeedAccount(window.location.pathname + window.location.search);
  const [history, setHistory] = React.useState<CabinetHistory>(() => {
    const draft = isMember ? loadGuestDraft(DRAFT_SLUG, { moduleId: CABINET_MODULE_ID, moduleVersion: DRAFT_VERSION }) : null;
    const restored = draft ? parseCabinetPlan(draft.parameters) : null;
    return startHistory(restored?.ok ? restored.plan : CABINET_TEMPLATES[0]!.plan());
  });
  const plan = history.present;
  const [selected, setSelected] = React.useState<number | null>(() => history.present.items.find((it) => it.type !== "liner")?.id ?? null);
  const [isolated, setIsolated] = React.useState<number | null>(null);
  const [drag, setDrag] = React.useState<{ id: number; x: number; y: number } | null>(null);
  const [status, setStatus] = React.useState("");
  const [error, setError] = React.useState("");
  const [view, setView] = React.useState<"plan" | "3d">("plan");
  const [libraryTab, setLibraryTab] = React.useState<"modules" | "templates">("modules");
  const [category, setCategory] = React.useState<"Alle" | CabinetCategory>("Alle");
  const [query, setQuery] = React.useState("");
  const [roomOpen, setRoomOpen] = React.useState(false);
  const [printOpen, setPrintOpen] = React.useState(false);
  const [templateAsk, setTemplateAsk] = React.useState<string | null>(null);
  /** The opened project with the plan as the account has it. `owner` stays when the session ends, so that later changes are kept too. */
  const [project, setProject] = React.useState<{ id: string; owner: string; revision: number; saved: string } | null>(null);
  /** Version in the account that is newer than the one this plan started from. */
  const [conflict, setConflict] = React.useState<number | null>(null);
  const planJson = JSON.stringify(plan);
  const unsaved = project !== null && project.saved !== planJson;
  const [busy, setBusy] = React.useState("");
  // Visitors see pictures of the templates, which every browser can show
  const webgl = React.useMemo(() => browserHasWebGL(), []) || !isMember;
  const fileInput = React.useRef<HTMLInputElement | null>(null);
  const boardRef = React.useRef<SVGSVGElement | null>(null);
  const dragRef = React.useRef<{ id: number; dx: number; dy: number; startX: number; startY: number; pointer: number } | null>(null);

  const shown = React.useMemo(
    () => (drag ? { ...plan, items: plan.items.map((it) => (it.id === drag.id ? { ...it, x: drag.x, y: drag.y } : it)) } : plan),
    [plan, drag]
  );
  const problems = React.useMemo(() => checkCabinetPlan(shown), [shown]);
  const problemsOf = (id: number) => problems.filter((p) => p.itemId === id);
  const summary = cabinetSummary(plan);
  const pieceCount = cabinetPieceCount(plan);
  const detailPercent = Math.ceil((cabinetTriangleEstimate(plan) / MAX_CABINET_TRIANGLES) * 100);
  const interior = cabinetInterior(plan.room);
  const current = plan.items.find((it) => it.id === selected) ?? null;

  /**
   * Jede Änderung geht durch dieselbe Prüfung wie eine geöffnete Datei (Grenzen, Mindestbett, höchstens
   * MAX_CABINET_PIECES Teile und MAX_CABINET_TRIANGLES Dreiecke). Ungültiges lässt den bisherigen Plan stehen und sagt warum.
   */
  const commit = React.useCallback((next: CabinetPlan, mergeKey: string | null = null) => {
    if (!isMember) {
      askForAccount();
      return false;
    }
    const accepted = acceptPlan(next);
    if (!accepted.ok) {
      setError(`${accepted.error} Der bisherige Plan bleibt unverändert.`);
      return false;
    }
    setHistory((h) => commitPlan(h, accepted.plan, mergeKey));
    setError("");
    return true;
  }, [isMember]);
  const commitChecked = commit;

  // Noch nicht gespeicherte Pläne bleiben im Browser erhalten. Der unveränderte Startplan ist kein Entwurf.
  const untouched = history.past.length === 0 && history.future.length === 0;
  React.useEffect(() => {
    if (project || untouched) return;
    const timer = setTimeout(() => saveGuestDraft(DRAFT_SLUG, { moduleId: CABINET_MODULE_ID, moduleVersion: DRAFT_VERSION, parameters: plan as unknown as Record<string, unknown> }), 400);
    return () => clearTimeout(timer);
  }, [plan, project, untouched]);

  // Signed in on this page: the draft from before takes the place of the template that was only looked at
  const wasMember = React.useRef(isMember);
  React.useEffect(() => {
    const signedInHere = isMember && !wasMember.current;
    wasMember.current = isMember;
    if (!signedInHere || project || !untouched || readProjectId()) return;
    const draft = loadGuestDraft(DRAFT_SLUG, { moduleId: CABINET_MODULE_ID, moduleVersion: DRAFT_VERSION });
    const restored = draft ? parseCabinetPlan(draft.parameters) : null;
    if (restored?.ok) setHistory(startHistory(restored.plan));
  }, [isMember]);

  // Nicht gespeicherte Änderungen an einem Projekt aus dem Konto ebenso
  const signedIn = React.useRef(isMember);
  signedIn.current = isMember;
  const draftDiscarded = React.useRef(false);
  React.useEffect(() => {
    if (!project) return;
    draftDiscarded.current = false;
    const key = draftKey(project.owner, project.id);
    // Only other tabs send this event: there the member signed out and discarded the changes
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) draftDiscarded.current = e.newValue === null;
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [project?.owner, project?.id]);
  React.useEffect(() => {
    if (!project || (draftDiscarded.current && !signedIn.current)) return;
    writePlanDraft(project.owner, project.id, unsaved ? { parameters: plan, revisionCounter: project.revision } : null);
  }, [plan, project, unsaved]);

  // Ein Projekt aus dem Konto öffnen
  React.useEffect(() => {
    const id = readProjectId();
    if (!id) return;
    if (userId === null) {
      setStatus("Melde dich an, um dieses Projekt aus deinem Konto zu öffnen.");
      return;
    }
    let cancelled = false;
    setBusy("load");
    apiRequest(`/projects/${encodeURIComponent(id)}`)
      .then((res) => {
        if (cancelled) return;
        if (res.project.moduleId !== CABINET_MODULE_ID) throw new Error("Dieses Projekt ist kein Schrankplan.");
        const rev = res.project.revisions.find((r: { revisionId: string }) => r.revisionId === res.project.currentRevisionId) ?? res.project.revisions[0];
        const read = parseCabinetPlan(rev?.parameters);
        if (!read.ok) throw new Error(read.error);
        const revision = Number(res.project.revisionCounter);
        const draft = readPlanDraft(userId, id);
        const mine = draft ? parseCabinetPlan(draft.parameters) : null;
        const edited = mine?.ok && JSON.stringify(mine.plan) !== JSON.stringify(read.plan) ? mine.plan : null;
        // „Rückgängig“ führt zur gespeicherten Fassung zurück
        setHistory(edited ? commitPlan(startHistory(read.plan), edited) : startHistory(read.plan));
        setSelected((edited ?? read.plan).items.find((it) => it.type !== "liner")?.id ?? null);
        setProject({ id, owner: userId, revision: edited ? draft!.revisionCounter : revision, saved: JSON.stringify(read.plan) });
        setConflict(edited && draft!.revisionCounter !== revision ? revision : null);
        setStatus(
          edited
            ? `Projekt „${read.plan.name}“ geladen, mit deinen letzten, noch nicht gespeicherten Änderungen.`
            : `Projekt „${read.plan.name}“ geladen (Version ${revision}).`
        );
      })
      .catch((err: Error) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setBusy(""));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const undo = React.useCallback(() => setHistory(undoPlan), []);
  const redo = React.useCallback(() => setHistory(redoPlan), []);

  // Strg+Z / Strg+Y (auch Umschalt+Strg+Z); in Textfeldern behält der Browser sein eigenes Rückgängig
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select, [contenteditable]") || document.querySelector(".fnx-dialog-backdrop")) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  // ---------------------------------------------------------------- 2D-Plan: Ziehen, Tastatur, Touch
  const toPlan = (e: { clientX: number; clientY: number }) => {
    const svg = boardRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return { x: 0, y: 0 };
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  };
  const onItemPointerDown = (e: React.PointerEvent, it: CabinetItem) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setSelected(it.id);
    if (!isMember) return;
    const p = toPlan(e);
    dragRef.current = { id: it.id, dx: p.x - it.x, dy: p.y - it.y, startX: it.x, startY: it.y, pointer: e.pointerId };
    (e.currentTarget as SVGGElement).focus({ preventScroll: true });
  };
  const onItemPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.pointer !== e.pointerId) return;
    const p = toPlan(e);
    const x = snapTo(p.x - d.dx, plan.room.snap);
    const y = snapTo(p.y - d.dy, plan.room.snap);
    if (x !== d.startX || y !== d.startY || drag) setDrag({ id: d.id, x, y });
  };
  const onItemPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.pointer !== e.pointerId) return;
    dragRef.current = null;
    // Die Lage am Ende zählt, nicht der letzte gezeichnete Zwischenstand
    const p = toPlan(e);
    const x = snapTo(p.x - d.dx, plan.room.snap);
    const y = snapTo(p.y - d.dy, plan.room.snap);
    if (x !== d.startX || y !== d.startY) commit(moveModule(plan, d.id, x, y));
    setDrag(null);
  };
  const onItemKey = (e: React.KeyboardEvent, it: CabinetItem) => {
    const step = e.shiftKey ? 1 : plan.room.snap;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key]!;
      commit(moveModule(plan, it.id, it.x + dx, it.y + dy), `move:${it.id}`);
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      commit(patchItem(plan, it.id, { turn: !it.turn }));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove(it.id);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSelected(it.id);
      document.getElementById("fnx-cab-props")?.focus();
    } else if (e.key === "Escape") {
      setSelected(null);
    }
  };

  // ---------------------------------------------------------------- Module
  const add = (type: CabinetItem["type"]) => {
    const added = addModule(plan, type);
    if (!added) {
      setError(`Ein Plan hat höchstens ${MAX_CABINET_ITEMS} Module.`);
      return;
    }
    if (!commit(added.plan)) return;
    setSelected(added.id);
    setStatus(`${cabinetModule(type).label} hinzugefügt.`);
  };
  const duplicate = (id: number) => {
    const copied = copyModule(plan, id);
    if (!copied) return setError(`Ein Plan hat höchstens ${MAX_CABINET_ITEMS} Module.`);
    if (!commit(copied.plan)) return;
    setSelected(copied.id);
  };
  const remove = (id: number) => {
    const it = plan.items.find((x) => x.id === id);
    if (!commit(removeModule(plan, id))) return;
    if (selected === id) setSelected(null);
    if (isolated === id) setIsolated(null);
    if (it) setStatus(`${it.name} gelöscht. Rückgängig holt es zurück.`);
  };
  const setField = (it: CabinetItem, patch: Partial<CabinetItem>, field: string) => commitChecked(patchItem(plan, it.id, patch), `${field}:${it.id}`);

  const loadTemplate = (id: string) => {
    const tpl = CABINET_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    const next = tpl.plan();
    if (isMember) commit(next);
    else {
      // After the session ended this may still be a member's plan: its draft stays as it is and is back after signing in
      setProject(null);
      setConflict(null);
      setHistory(startHistory(next));
    }
    setSelected(next.items.find((it) => it.type !== "liner")?.id ?? null);
    setIsolated(null);
    setTemplateAsk(null);
    setStatus(isMember ? `Vorlage „${tpl.title}“ geladen. Rückgängig stellt den vorigen Plan wieder her.` : `Vorlage „${tpl.title}“ geladen.`);
  };

  // ---------------------------------------------------------------- Datei und Speichern
  const openFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text().catch(() => "");
    const read = readCabinetFile(text);
    if (!read.ok) {
      setError(`${file.name}: ${read.error} Der bisherige Plan bleibt unverändert.`);
      return;
    }
    commit(read.plan);
    setSelected(read.plan.items.find((it) => it.type !== "liner")?.id ?? null);
    setIsolated(null);
    setStatus([`„${read.plan.name}“ geöffnet: ${read.plan.items.length} Module.`, ...read.notes].join(" "));
  };
  const downloadFile = () => {
    saveBlob(cabinetFileName(plan), new Blob([writeCabinetFile(plan)], { type: "application/json" }));
    setStatus(`${cabinetFileName(plan)} heruntergeladen.`);
  };
  const loadSavedVersion = async () => {
    if (!project) return;
    setBusy("load");
    setError("");
    try {
      const res = await apiRequest(`/projects/${encodeURIComponent(project.id)}`);
      const rev = res.project.revisions.find((r: { revisionId: string }) => r.revisionId === res.project.currentRevisionId) ?? res.project.revisions[0];
      const read = parseCabinetPlan(rev?.parameters);
      if (!read.ok) throw new Error(read.error);
      setHistory((h) => commitPlan(h, read.plan));
      setProject({ ...project, revision: res.project.revisionCounter, saved: JSON.stringify(read.plan) });
      setConflict(null);
      setStatus("Die Fassung aus deinem Konto ist geladen. Rückgängig holt deine Änderungen zurück.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Laden fehlgeschlagen.");
    } finally {
      setBusy("");
    }
  };
  /** `basis` is the version in the account that the plan replaces. */
  const saveProject = async (basis = project?.revision) => {
    if (!isMember) return askForAccount();
    setBusy("save");
    setError("");
    setStatus("");
    try {
      const parameters = JSON.parse(writeCabinetFile(plan));
      if (project) {
        const res = await apiRequest(`/projects/${encodeURIComponent(project.id)}/revisions`, {
          method: "POST",
          body: JSON.stringify({ expectedRevisionCounter: basis, parameters }),
        });
        setProject({ ...project, revision: res.revisionCounter, saved: JSON.stringify(plan) });
        setConflict(null);
        setStatus(`Im Konto gespeichert (Version ${res.revisionCounter}).`);
      } else {
        const res = await apiRequest("/projects", { method: "POST", body: JSON.stringify({ title: plan.name, moduleId: CABINET_MODULE_ID, parameters }) });
        setProject({ id: res.projectId, owner: userId!, revision: res.revisionCounter ?? 1, saved: JSON.stringify(plan) });
        clearGuestDraft(DRAFT_SLUG);
        window.history.replaceState(null, "", `/schrank?projekt=${encodeURIComponent(res.projectId)}`);
        setStatus("Im Konto gespeichert. Du findest den Plan unter „Meine Projekte“.");
      }
    } catch (err) {
      const newer = (err as { serverState?: { revisionCounter?: number } }).serverState?.revisionCounter;
      if (project && newer) setConflict(newer);
      else setError(err instanceof Error ? err.message : "Speichern fehlgeschlagen.");
    } finally {
      setBusy("");
    }
  };

  // ---------------------------------------------------------------- 3D-Montage
  // Neu gerechnet wird erst, wenn die 3D-Montage offen ist und der Plan sich geändert hat
  const shapeJson = JSON.stringify(plan);
  const [preview, setPreview] = React.useState<{ key: string; result: GeometryResult } | null>(null);
  const [previewError, setPreviewError] = React.useState("");
  // Nach „zu viele Ansichten“ fragt die Seite von selbst noch einmal, sonst bliebe die Montage bis zur nächsten Änderung alt
  const [previewRetry, setPreviewRetry] = React.useState(0);
  React.useEffect(() => {
    if (!isMember || view !== "3d" || !webgl || preview?.key === shapeJson) return;
    const controller = { cancelled: false };
    let retry: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      setBusy("preview");
      postCabinet("preview", { plan: JSON.parse(shapeJson) })
        .then((res) => res.json())
        .then((result: GeometryResult) => {
          if (controller.cancelled) return;
          setPreview({ key: shapeJson, result });
          setPreviewError("");
        })
        .catch((err: Error & { status?: number }) => {
          if (controller.cancelled) return;
          setPreviewError(err.message);
          if (err.status === 429) retry = setTimeout(() => setPreviewRetry((n) => n + 1), 15_000);
        })
        .finally(() => !controller.cancelled && setBusy(""));
    }, 350);
    return () => {
      controller.cancelled = true;
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [isMember, view, webgl, shapeJson, preview?.key, previewRetry]);
  const guestTemplate = isMember ? undefined : CABINET_TEMPLATES.find((t) => JSON.stringify(t.plan()) === shapeJson);
  const placedParts = React.useMemo<GeometryPart[]>(() => {
    if (!preview) return [];
    const all = withCabinetFloor(plan, preview.result.parts);
    return isolated === null ? all : all.filter((p) => p.partId.split("-")[0] === String(isolated));
  }, [preview, plan, isolated]);
  const selectedParts = React.useMemo(
    () => placedParts.filter((p) => p.partId !== "schrank" && p.partId.split("-")[0] === String(selected)).map((p) => p.partId),
    [placedParts, selected]
  );

  // ---------------------------------------------------------------- Ansicht
  const filteredModules = CABINET_MODULES.filter(
    (m) => (category === "Alle" || m.category === category) && `${tr(m.label)} ${tr(m.summary)}`.toLowerCase().includes(query.trim().toLowerCase())
  );
  const readyText = problems.length === 0 ? "Bereit" : `${new Set(problems.map((p) => p.itemId)).size} prüfen`;
  const pad = Math.max(8, Math.round(Math.max(interior.w, interior.d) * 0.035));
  const fontFor = (w: number, d: number) => Math.max(6, Math.min(14, Math.min(w, d) / 4.5, (w / 7) * 1.1));

  return (
    <div className="fnx-cab-page">
      <header className="fnx-cab-hero">
        <div>
          <p className="fnx-cab-kicker">Werkzeug · Schrank Forge</p>
          <h1>Schrank Forge</h1>
          <p>Schubladen und Schränke mit druckbaren Einsätzen planen: Module frei platzieren, prüfen und als Druckpaket für jeden Drucker exportieren.</p>
        </div>
        <div className="fnx-cab-toolbar" role="toolbar" aria-label="Plan">
          <Button onClick={undo} disabled={history.past.length === 0} aria-label="Rückgängig (Strg+Z)" title="Rückgängig (Strg+Z)">↶ Rückgängig</Button>
          <Button onClick={redo} disabled={history.future.length === 0} aria-label="Wiederholen (Strg+Y)" title="Wiederholen (Strg+Y)">↷ Wiederholen</Button>
          <Button onClick={() => (isMember ? setRoomOpen(true) : askForAccount())}>Schrankmaße</Button>
          <Button variant="primary" data-action="print" onClick={() => (isMember ? setPrintOpen(true) : askForAccount())}>Druck vorbereiten</Button>
        </div>
      </header>

      <section className="fnx-cab-filebar" aria-label="Projekt">
        <div className="fnx-cab-name">
          <ViewOnly locked={!isMember} onAsk={askForAccount}>
          <ParameterField id="fnx-cab-name" label="Projektname">
            <input
              id="fnx-cab-name"
              className="fnx-input"
              value={plan.name}
              maxLength={MAX_CABINET_NAME_CHARS}
              onChange={(e) => commitChecked({ ...plan, name: e.target.value }, "name")}
            />
          </ParameterField>
          </ViewOnly>
        </div>
        <div className="fnx-cab-filebuttons">
          <Button onClick={() => (isMember ? fileInput.current?.click() : askForAccount())}>Datei öffnen</Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            data-cabinet-file
            onChange={(e) => {
              void openFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button onClick={isMember ? downloadFile : askForAccount}>Datei herunterladen</Button>
          {project && <span className="fnx-cab-savestate">{unsaved ? "Nicht gespeicherte Änderungen" : "Gespeichert"}</span>}
          <Button variant="primary" onClick={() => void saveProject()} disabled={busy === "save" || busy === "load"}>
            {busy === "save" ? "Speichert …" : "Projekt speichern"}
          </Button>
          {isMember ? (
            <Button onClick={() => onNavigate("/app")}>Meine Projekte</Button>
          ) : (
            <Button onClick={askForAccount}>Anmelden</Button>
          )}
        </div>
      </section>

      <div className="fnx-cab-stats" aria-live="polite">
        <div><strong>{summary.modules}</strong><span>Module im Plan</span></div>
        <div><strong>{summary.usedPercent} %</strong><span>Fläche belegt</span></div>
        <div className={problems.length ? "is-warn" : "is-ok"}><strong>{readyText}</strong><span>Druckprüfung</span></div>
        <div><strong>{mm(interior.w)} × {mm(interior.d)} mm</strong><span>nutzbar · {mm(plan.room.h)} mm hoch · {pieceCount} von höchstens {MAX_CABINET_PIECES} Teilen · {detailPercent} % der Dreiecksgrenze</span></div>
      </div>

      {!isMember && (
        <p className="fnx-cab-message">Schau dir die Vorlagen als Plan und von allen Seiten an. Zum Ändern, Speichern und Herunterladen brauchst du ein kostenloses Konto.</p>
      )}

      {conflict !== null && (
        <div className="fnx-cab-message is-error" role="alert">
          <p style={{ margin: "0 0 8px" }}>
            Dieser Plan wurde inzwischen anderswo gespeichert (Version {conflict}). Welche Fassung soll gelten? Die andere bleibt als frühere Version oder über „Rückgängig“ erhalten.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Button size="sm" variant="primary" disabled={busy !== ""} onClick={() => void saveProject(conflict)}>Meine Fassung speichern</Button>
            <Button size="sm" disabled={busy !== ""} onClick={() => void loadSavedVersion()}>Fassung aus dem Konto laden</Button>
          </div>
        </div>
      )}

      {(status || error) && (
        <p className={`fnx-cab-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
          {error || status}
        </p>
      )}

      <div className="fnx-cab-layout">
        <aside className="fnx-cab-panel fnx-cab-library" aria-label="Bibliothek">
          <div className="fnx-cab-tabs" role="tablist" aria-label="Bibliothek">
            <button type="button" role="tab" aria-selected={libraryTab === "modules"} onClick={() => setLibraryTab("modules")}>Module</button>
            <button type="button" role="tab" aria-selected={libraryTab === "templates"} onClick={() => setLibraryTab("templates")}>Vorlagen</button>
          </div>
          {libraryTab === "modules" ? (
            <div role="tabpanel" aria-label="Module">
              <label className="fnx-cab-search">
                <span className="fnx-sr-only">Module suchen</span>
                <input className="fnx-input" type="search" placeholder="Module suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <div className="fnx-cab-chips" role="group" aria-label="Kategorie">
                {(["Alle", "Behälter", "Halter", "Zubehör"] as const).map((c) => (
                  <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>
                ))}
              </div>
              <ul className="fnx-cab-modules">
                {filteredModules.map((m) => (
                  <li key={m.type}>
                    <button type="button" data-module={m.type} onClick={() => add(m.type)} disabled={plan.items.length >= MAX_CABINET_ITEMS} aria-label={`${m.label} hinzufügen: ${m.summary}`}>
                      <strong>{m.label}</strong>
                      <span>{m.summary}</span>
                    </button>
                  </li>
                ))}
                {filteredModules.length === 0 && <li className="fnx-cab-empty">Kein Modul passt zur Suche.</li>}
              </ul>
            </div>
          ) : (
            <ul className="fnx-cab-modules" role="tabpanel" aria-label="Vorlagen">
              {CABINET_TEMPLATES.map((t) => (
                <li key={t.id}>
                  <button type="button" data-template={t.id} onClick={() => (isMember && plan.items.length ? setTemplateAsk(t.id) : loadTemplate(t.id))}>
                    <strong>{t.title}</strong>
                    <span>{t.note}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="fnx-cab-panel fnx-cab-stage" aria-label="Schrank">
          <div className="fnx-cab-tabs" role="tablist" aria-label="Ansicht">
            <button type="button" role="tab" aria-selected={view === "plan"} onClick={() => setView("plan")}>2D-Plan</button>
            <button type="button" role="tab" aria-selected={view === "3d"} onClick={() => setView("3d")} disabled={!webgl} title={webgl ? undefined : "Dieser Browser kann kein 3D zeichnen"}>
              3D-Montage
            </button>
          </div>
          {!webgl && <p className="fnx-cab-help">Dieser Browser zeichnet kein 3D (WebGL fehlt). Plan, Prüfung und Export funktionieren trotzdem.</p>}
          {view === "plan" || !webgl ? (
            <>
              <svg
                ref={boardRef}
                className="fnx-cab-board"
                viewBox={`${-pad} ${-pad * 2.2} ${interior.w + 2 * pad} ${interior.d + pad * 3.2}`}
                role="group"
                aria-label={
                  isMember
                    ? `2D-Plan des Schranks, ${mm(interior.w)} × ${mm(interior.d)} mm. Module mit Tab wählen, mit Pfeiltasten verschieben, R dreht, Entf löscht.`
                    : `2D-Plan des Schranks, ${mm(interior.w)} × ${mm(interior.d)} mm. Module mit Tab wählen.`
                }
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) setSelected(null);
                }}
              >
                <text x={interior.w / 2} y={-pad * 0.8} className="fnx-cab-back" fontSize={pad * 0.9} textAnchor="middle">HINTEN</text>
                <rect x={0} y={0} width={interior.w} height={interior.d} className="fnx-cab-room" />
                {plan.room.snap >= 5 &&
                  Array.from({ length: Math.floor(interior.w / (plan.room.snap * 5)) }, (_, i) => (
                    <line key={`gx${i}`} x1={(i + 1) * plan.room.snap * 5} y1={0} x2={(i + 1) * plan.room.snap * 5} y2={interior.d} className="fnx-cab-grid" />
                  ))}
                {plan.room.snap >= 5 &&
                  Array.from({ length: Math.floor(interior.d / (plan.room.snap * 5)) }, (_, i) => (
                    <line key={`gy${i}`} x1={0} y1={(i + 1) * plan.room.snap * 5} x2={interior.w} y2={(i + 1) * plan.room.snap * 5} className="fnx-cab-grid" />
                  ))}
                {[...shown.items].sort((a, b) => Number(b.type === "liner") - Number(a.type === "liner")).map((it) => {
                  const f = footprint(it);
                  const bad = problemsOf(it.id).length > 0;
                  const size = fontFor(f.w, f.d);
                  return (
                    <g
                      key={it.id}
                      data-part={it.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={selected === it.id}
                      aria-label={`${it.name}, ${cabinetModule(it.type).label}, ${mm(f.w)} × ${mm(f.d)} × ${mm(it.h)} mm, Position ${mm(it.x)} / ${mm(it.y)} mm${bad ? ", hat Probleme" : ""}`}
                      className={`fnx-cab-item is-${it.type}${selected === it.id ? " is-selected" : ""}${bad ? " is-bad" : ""}`}
                      transform={`translate(${it.x} ${it.y})`}
                      onPointerDown={(e) => onItemPointerDown(e, it)}
                      onPointerMove={onItemPointerMove}
                      onPointerUp={onItemPointerUp}
                      onPointerCancel={() => {
                        dragRef.current = null;
                        setDrag(null);
                      }}
                      onKeyDown={(e) => onItemKey(e, it)}
                      onFocus={() => setSelected(it.id)}
                    >
                      <rect width={f.w} height={f.d} rx={Math.min(3, f.w / 4)} style={{ fill: CABINET_COLORS[it.slot]?.hex }} />
                      {it.type !== "liner" && (
                        <>
                          <text x={f.w / 2} y={f.d / 2} fontSize={size} textAnchor="middle" dominantBaseline="middle">{it.name.slice(0, Math.max(3, Math.floor(f.w / (size * 0.62))))}</text>
                          {f.d > size * 3.2 && (
                            <text x={f.w / 2} y={f.d / 2 + size * 1.2} fontSize={size * 0.72} textAnchor="middle" dominantBaseline="middle" className="fnx-cab-dim">
                              {mm(f.w)} × {mm(f.d)}
                            </text>
                          )}
                        </>
                      )}
                    </g>
                  );
                })}
              </svg>
              {isMember && <p className="fnx-cab-help">Module ziehen oder mit den Pfeiltasten verschieben (Umschalt: 1 mm). R dreht, Entf löscht, Strg+Z macht rückgängig.</p>}
            </>
          ) : !isMember ? (
            guestTemplate ? (
              <SpinView key={guestTemplate.id} title={guestTemplate.title} stripUrl={(strip) => `/api/v1/public/cabinet/templates/${guestTemplate.id}/spin/${strip}`} />
            ) : (
              <p className="fnx-cab-help">Melde dich an, um deinen eigenen Plan in 3D zu sehen.</p>
            )
          ) : (
            <div className="fnx-cab-3d">
              {previewError && <p className="fnx-cab-message is-error" role="alert">{previewError}</p>}
              {preview ? (
                <Viewport3D
                  parts={placedParts}
                  title={isolated === null ? `Schrank „${plan.name}“` : `Isoliert: ${plan.items.find((it) => it.id === isolated)?.name ?? ""}`}
                  onPickPart={(partId) => {
                    const id = partId && partId !== "schrank" ? Number(partId.split("-")[0]) : null;
                    setSelected(id);
                    if (id !== null) document.getElementById("fnx-cab-props")?.scrollIntoView({ block: "nearest" });
                  }}
                  selectedPartIds={selectedParts}
                />
              ) : (
                !previewError && <p className="fnx-cab-help" role="status">3D-Montage wird berechnet …</p>
              )}
              {busy === "preview" && preview && <p className="fnx-cab-help" role="status">Aktualisiert …</p>}
              <p className="fnx-cab-help">Klick auf ein Modul öffnet seine Eigenschaften.</p>
            </div>
          )}
        </section>

        <aside className="fnx-cab-side">
          <section className="fnx-cab-panel" id="fnx-cab-props" tabIndex={-1} aria-label="Eigenschaften">
            <h2>Eigenschaften</h2>
            <ParameterField id="fnx-cab-pick" label="Modul">
              <select id="fnx-cab-pick" className="fnx-input" value={current?.id ?? ""} onChange={(e) => setSelected(e.target.value ? Number(e.target.value) : null)}>
                <option value="">– keins gewählt –</option>
                {plan.items.map((it) => (
                  <option key={it.id} value={it.id}>{it.id} · {it.name}</option>
                ))}
              </select>
            </ParameterField>
            {current ? (
              <ViewOnly locked={!isMember} onAsk={askForAccount}>
              <ItemProperties
                key={current.id}
                item={current}
                plan={plan}
                problems={problemsOf(current.id).map((p) => p.message)}
                onField={(patch, field) => setField(current, patch, field)}
                onTurn={() => commit(patchItem(plan, current.id, { turn: !current.turn }))}
                onCopy={() => duplicate(current.id)}
                onDelete={() => remove(current.id)}
              />
              </ViewOnly>
            ) : (
              <p className="fnx-cab-help">Wähle ein Modul im Plan, in der 3D-Montage oder in der Teileliste.</p>
            )}
          </section>

          <section className="fnx-cab-panel" aria-label="Teileliste">
            <h2>Teileliste</h2>
            {isolated !== null && <Button size="sm" onClick={() => setIsolated(null)}>Alle zeigen</Button>}
            <ul className="fnx-cab-parts">
              {plan.items.map((it) => {
                const bad = problemsOf(it.id).length > 0;
                const f = footprint(it);
                return (
                  <li key={it.id} className={selected === it.id ? "is-selected" : ""}>
                    <button type="button" className="fnx-cab-part" data-part-row={it.id} aria-pressed={selected === it.id} onClick={() => setSelected(it.id)}>
                      <span className="fnx-cab-swatch" style={{ background: CABINET_COLORS[it.slot]?.hex }} aria-hidden="true" />
                      <span>
                        <strong>{it.name}</strong>
                        <small>{cabinetModule(it.type).label} · {mm(f.w)} × {mm(f.d)} × {mm(it.h)} mm{bad ? " · prüfen" : ""}</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="fnx-cab-isolate"
                      aria-pressed={isolated === it.id}
                      aria-label={`„${it.name}“ isolieren`}
                      title="In der 3D-Montage nur dieses Modul zeigen"
                      onClick={() => {
                        setIsolated(isolated === it.id ? null : it.id);
                        setSelected(it.id);
                        if (webgl) setView("3d");
                      }}
                    >
                      ◎
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
      </div>

      {templateAsk && (
        <Dialog onClose={() => setTemplateAsk(null)} labelledBy="fnx-cab-tpl-title" className="fnx-cab-dialog">
          <h2 id="fnx-cab-tpl-title">Vorlage laden?</h2>
          <p>„{CABINET_TEMPLATES.find((t) => t.id === templateAsk)?.title}“ ersetzt den aktuellen Plan. Mit Rückgängig holst du ihn zurück.</p>
          <div className="fnx-cab-actions">
            <Button onClick={() => setTemplateAsk(null)}>Abbrechen</Button>
            <Button variant="primary" data-autofocus onClick={() => loadTemplate(templateAsk)}>Vorlage laden</Button>
          </div>
        </Dialog>
      )}

      {roomOpen && (
        <RoomDialog
          plan={plan}
          onClose={() => setRoomOpen(false)}
          onApply={(room) => {
            const ok = commitChecked({ ...plan, room });
            if (ok) {
              setRoomOpen(false);
              setStatus(`Schrankmaße übernommen: ${mm(room.w)} × ${mm(room.d)} × ${mm(room.h)} mm.`);
            }
            return ok;
          }}
          onLine={(room) => {
            const accepted = acceptPlan(layCabinetLiner({ ...plan, room }));
            if (!accepted.ok) return accepted.error;
            commit(accepted.plan);
            setRoomOpen(false);
            const liner = accepted.plan.items.at(-1)!;
            setSelected(liner.id);
            setStatus(`Boden ausgelegt: Bodenmatte ${mm(liner.w)} × ${mm(liner.d)} mm, gekachelt passend zum Druckbett.`);
            return null;
          }}
          error={error}
        />
      )}

      {printOpen && (
        <PrintDialog
          plan={plan}
          onPlan={(next) => commitChecked(next)}
          onClose={() => setPrintOpen(false)}
          onEdit={(id) => {
            setPrintOpen(false);
            setSelected(id);
            setView("plan");
            setTimeout(() => (document.querySelector(`[data-part="${id}"]`) as SVGGElement | null)?.focus(), 30);
          }}
        />
      )}
    </div>
  );
}

function ItemProperties({
  item,
  plan,
  problems,
  onField,
  onTurn,
  onCopy,
  onDelete,
}: {
  item: CabinetItem;
  plan: CabinetPlan;
  problems: string[];
  onField: (patch: Partial<CabinetItem>, field: string) => void;
  onTurn: () => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const info = cabinetModule(item.type);
  const b = CABINET_BOUNDS.item;
  const id = (k: string) => `fnx-cab-${k}`;
  const moduleProblem = cabinetModuleProblem(item);
  const num = (key: "w" | "d" | "h" | "x" | "y", label: string, step = 1) => (
    <ParameterField id={id(key)} label={label}>
      <NumberField id={id(key)} value={item[key]} min={b[key][0]} max={b[key][1]} step={step} unit="mm" showRange={false} onValue={(v) => onField({ [key]: v }, key)} />
    </ParameterField>
  );
  return (
    <div className="fnx-cab-props">
      <ParameterField id={id("item-name")} label="Name">
        <input id={id("item-name")} className="fnx-input" value={item.name} maxLength={MAX_CABINET_NAME_CHARS} onChange={(e) => onField({ name: e.target.value }, "name")} />
      </ParameterField>
      <p className="fnx-cab-help">{info.label} · {info.summary}</p>
      <div className="fnx-cab-grid3">
        {num("w", "Breite")}
        {num("d", "Tiefe")}
        {num("h", "Höhe", item.type === "liner" || item.type === "label" ? 0.2 : 1)}
      </div>
      <div className="fnx-cab-grid2">
        {num("x", "Position X", plan.room.snap)}
        {num("y", "Position Y", plan.room.snap)}
      </div>
      {info.fields.map((field) => {
        const meta = FIELD_LABELS[field];
        if (field === "label") {
          return (
            <React.Fragment key={field}>
              <ParameterField id={id("label")} label="Text">
                <input id={id("label")} className="fnx-input" value={item.label} maxLength={MAX_CABINET_LABEL_CHARS} onChange={(e) => onField({ label: e.target.value }, "label")} />
              </ParameterField>
              <ParameterField id={id("relief")} label="Oberfläche">
                <select id={id("relief")} className="fnx-select" value={item.flatMarking ? "flat" : "raised"} onChange={(e) => onField({ flatMarking: e.target.value === "flat" ? true : undefined }, "flatMarking")}>
                  <option value="raised">Mit Relief (erhaben)</option>
                  <option value="flat">Ohne Relief (Schrift vertieft)</option>
                </select>
              </ParameterField>
            </React.Fragment>
          );
        }
        const [lo, hi] = b[field];
        return (
          <ParameterField key={field} id={id(field)} label={field === "hole" ? holeLabel(item.type) : meta.label}>
            <NumberField id={id(field)} value={item[field]} min={lo} max={hi} step={meta.step} unit={meta.unit} integer={meta.integer} showRange={false} onValue={(v) => onField({ [field]: v }, field)} />
          </ParameterField>
        );
      })}
      <fieldset className="fnx-cab-colors">
        <legend>Farbe</legend>
        {CABINET_COLORS.map((c, i) => (
          <label key={c.hex}>
            <input type="radio" name="fnx-cab-slot" checked={item.slot === i} onChange={() => onField({ slot: i }, "slot")} />
            <span className="fnx-cab-swatch" style={{ background: c.hex }} aria-hidden="true" />
            {cabinetColorText(i)}
          </label>
        ))}
      </fieldset>
      <div className="fnx-cab-actions">
        <Button onClick={onTurn} aria-pressed={item.turn}>Drehen</Button>
        <Button onClick={onCopy}>Kopie</Button>
        <Button variant="danger" onClick={onDelete}>Löschen</Button>
      </div>
      <div className={`fnx-cab-check${problems.length ? " is-bad" : ""}`} role="status">
        {problems.length === 0 ? (
          <span>Passt in Schrank und Druckprofil.</span>
        ) : (
          <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        )}
        {moduleProblem && !problems.includes(moduleProblem) && <span>{moduleProblem}</span>}
      </div>
    </div>
  );
}

function RoomDialog({
  plan,
  onClose,
  onApply,
  onLine,
  error,
}: {
  plan: CabinetPlan;
  onClose: () => void;
  onApply: (room: CabinetRoom) => boolean;
  onLine: (room: CabinetRoom) => string | null;
  error: string;
}) {
  const [room, setRoom] = React.useState<CabinetRoom>(plan.room);
  const [note, setNote] = React.useState("");
  const b = CABINET_BOUNDS.room;
  const field = (key: keyof CabinetRoom, label: string, step = 1) => (
    <ParameterField id={`fnx-cab-room-${key}`} label={label}>
      <NumberField id={`fnx-cab-room-${key}`} value={room[key]} min={b[key][0]} max={b[key][1]} step={step} unit="mm" onValue={(v) => setRoom((r) => ({ ...r, [key]: v }))} />
    </ParameterField>
  );
  const interior = cabinetInterior(room);
  return (
    <Dialog onClose={onClose} labelledBy="fnx-cab-room-title" className="fnx-cab-dialog">
      <h2 id="fnx-cab-room-title">Schrankmaße</h2>
      <p className="fnx-cab-help">Innenmaße der Schublade oder des Fachs. Das Randspiel bleibt an jeder Seite frei.</p>
      <div className="fnx-cab-grid2">
        {field("w", "Breite")}
        {field("d", "Tiefe")}
        {field("h", "Lichte Höhe")}
        {field("clearance", "Randspiel", 0.5)}
        {field("snap", "Raster")}
      </div>
      <p className="fnx-cab-help">Nutzbar: {mm(interior.w)} × {mm(interior.d)} mm.</p>
      {(note || error) && <p className="fnx-cab-message is-error" role="alert">{note || error}</p>}
      <div className="fnx-cab-actions">
        <Button
          data-action="line-room"
          onClick={() => setNote(onLine(room) ?? "")}
          title="Legt eine Bodenmatte über den ganzen Innenraum, in Kacheln passend zum Druckbett"
        >
          Boden auslegen
        </Button>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button variant="primary" data-autofocus onClick={() => onApply(room)}>Übernehmen</Button>
      </div>
    </Dialog>
  );
}

function PrintDialog({
  plan,
  onPlan,
  onClose,
  onEdit,
}: {
  plan: CabinetPlan;
  onPlan: (next: CabinetPlan) => boolean;
  onClose: () => void;
  onEdit: (id: number) => void;
}) {
  const kit = React.useMemo(() => cabinetKit(plan), [plan]);
  const bed = cabinetBed(plan);
  const [partial, setPartial] = React.useState(false);
  const [busy, setBusy] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [failed, setFailed] = React.useState("");
  const clip = plan.items.find((it) => it.type === "clip");
  const probeWall = clip?.wall ?? plan.items.find((it) => it.type !== "liner")?.wall ?? 2.4;
  const pieceById = new Map(kit.pieces.map((p) => [p.pieceId, p]));
  /** Profil, Rand und Gruppierung: Ungültiges (z. B. zu kleines Druckbett) meldet der Dialog selbst. */
  const change = (next: CabinetPlan) => {
    const accepted = acceptPlan(next);
    if (!accepted.ok) {
      setFailed(`${accepted.error} Der bisherige Plan bleibt unverändert.`);
      return;
    }
    setFailed("");
    onPlan(accepted.plan);
  };
  const modules = plan.items.length;

  const fetchFile = async (key: string, body: Record<string, unknown>, fallback: string) => {
    setBusy(key);
    setFailed("");
    setMessage("");
    try {
      const res = await postCabinet("package", { plan, ...body });
      const blob = await res.blob();
      const name = fileNameFrom(res.headers.get("content-disposition"), fallback);
      saveBlob(name, blob);
      setMessage(`${name} heruntergeladen.`);
    } catch (err) {
      setFailed(err instanceof Error ? err.message : "Export fehlgeschlagen.");
    } finally {
      setBusy("");
    }
  };

  return (
    <Dialog onClose={onClose} labelledBy="fnx-cab-print-title" className="fnx-cab-dialog fnx-cab-print">
      <h2 id="fnx-cab-print-title">Druck vorbereiten</h2>
      <div className="fnx-cab-grid2">
        <ParameterField id="fnx-cab-printer" label="Druckerprofil">
          <select id="fnx-cab-printer" className="fnx-input" value={plan.printer} onChange={(e) => change({ ...plan, printer: e.target.value as CabinetPlan["printer"] })}>
            {PRINTER_CHOICES.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </ParameterField>
        <ParameterField id="fnx-cab-margin" label="Rand pro Seite">
          <NumberField id="fnx-cab-margin" value={plan.margin} min={CABINET_BOUNDS.margin[0]} max={CABINET_BOUNDS.margin[1]} step={1} unit="mm" showRange={false} onValue={(v) => change({ ...plan, margin: v })} />
        </ParameterField>
      </div>
      <fieldset className="fnx-cab-choice">
        <legend>Filamentwechsel</legend>
        <label>
          <input type="radio" name="fnx-cab-group" checked={!plan.groupSlots} onChange={() => change({ ...plan, groupSlots: false })} />
          Teile mischen (wenigste Platten)
        </label>
        <label>
          <input type="radio" name="fnx-cab-group" checked={plan.groupSlots} onChange={() => change({ ...plan, groupSlots: true })} />
          Nach Farbe gruppieren (eine Farbe je Platte)
        </label>
      </fieldset>
      <p className="fnx-cab-help">
        Druckfläche {mm(bed.w)} × {mm(bed.d)} mm nutzbar · {kit.pieces.length} Teile auf {kit.plates.length} {kit.plates.length === 1 ? "Platte" : "Platten"}. Farbe 1–4 ordnest du im Slicer deinen Filamenten zu.
        {" "}Ein Plan ergibt höchstens {MAX_CABINET_PIECES} Teile (Kacheln der Bodenmatte mitgezählt) und {MAX_CABINET_TRIANGLES.toLocaleString(textLocale())} Dreiecke (viele Fächer, Mulden und lange Schildtexte brauchen am meisten), das Druckbett muss nach Abzug des Rands mindestens {MIN_CABINET_BED_MM} × {MIN_CABINET_BED_MM} mm groß sein.
      </p>

      {kit.missing.length > 0 && (
        <div className="fnx-cab-warn" role="alert" data-missing={kit.missing.length}>
          <strong>{kit.missing.length} von {modules} Modulen fehlen im Export.</strong>
          <ul>
            {kit.missing.map((m) => (
              <li key={m.itemId}>
                <Button size="sm" onClick={() => onEdit(m.itemId)}>{m.name} · {m.itemId} bearbeiten</Button>
                <small>{m.reasons.join(" ")}</small>
              </li>
            ))}
          </ul>
          <label className="fnx-cab-partial">
            <input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} data-partial />
            Nur die passenden Module als Teilpaket exportieren
          </label>
        </div>
      )}

      <div className="fnx-cab-plates">
        {kit.plates.map((plate) => (
          <details key={plate.index} className="fnx-cab-plate">
            <summary>
              Platte {plate.index} · {plate.placements.length} {plate.placements.length === 1 ? "Teil" : "Teile"}
              {plate.slot !== null ? ` · ${cabinetColorText(plate.slot)}` : ""}
            </summary>
            <svg viewBox={`0 0 ${bed.nominal[0]} ${bed.nominal[1]}`} className="fnx-cab-bed" role="img" aria-label={`Belegung von Platte ${plate.index}`}>
              <rect width={bed.nominal[0]} height={bed.nominal[1]} className="fnx-cab-bed-area" />
              {plate.placements.map((q) => {
                const piece = pieceById.get(q.pieceId)!;
                return (
                  <g key={q.pieceId} transform={`translate(${q.x} ${bed.nominal[1] - q.y - q.d})`}>
                    <rect width={q.w} height={q.d} style={{ fill: CABINET_COLORS[piece.slot]?.hex }} />
                    <text x={q.w / 2} y={q.d / 2} fontSize={Math.max(5, Math.min(12, q.w / 5))} textAnchor="middle" dominantBaseline="middle">{q.pieceId}</text>
                  </g>
                );
              })}
            </svg>
            <div className="fnx-cab-actions">
              <Button size="sm" disabled={Boolean(busy)} onClick={() => fetchFile(`plate:${plate.index}`, { partial: true, entry: `plate:${plate.index}` }, `Platte-${plate.index}.3mf`)}>
                Platte als 3MF
              </Button>
              {plate.placements.map((q) => (
                <Button key={q.pieceId} size="sm" disabled={Boolean(busy)} onClick={() => fetchFile(`part:${q.pieceId}`, { partial: true, entry: `part:${q.pieceId}` }, `${q.pieceId}.stl`)}>
                  STL {q.pieceId} · {pieceById.get(q.pieceId)?.name}
                </Button>
              ))}
            </div>
          </details>
        ))}
        {kit.plates.length === 0 && <p className="fnx-cab-help">Noch nichts zu drucken.</p>}
      </div>

      {(message || failed) && (
        <p className={`fnx-cab-message${failed ? " is-error" : ""}`} role={failed ? "alert" : "status"}>{failed || message}</p>
      )}
      <div className="fnx-cab-actions fnx-cab-export">
        <Button disabled={Boolean(busy)} data-action="clip-probe" onClick={() => fetchFile("probe", { probe: { wall: probeWall } }, "Clip-Passprobe.zip")}>
          Clip-Passprobe · {mm(probeWall)} mm Wand
        </Button>
        <Button
          onClick={() => {
            saveBlob(cabinetFileName(plan).replace(/\.schrank\.json$/, "-Stueckliste.csv"), new Blob([cabinetBomCsv(plan, kit)], { type: "text/csv;charset=utf-8" }));
            setMessage("Stückliste heruntergeladen.");
          }}
          disabled={kit.pieces.length === 0}
        >
          Stückliste
        </Button>
        <Button
          variant="primary"
          data-action="package"
          disabled={Boolean(busy) || kit.pieces.length === 0 || (kit.missing.length > 0 && !partial)}
          onClick={() => fetchFile("zip", { partial: kit.missing.length > 0 }, "Druckpaket.zip")}
        >
          {busy === "zip" ? "Wird gepackt …" : kit.missing.length > 0 ? "Teilpaket · ZIP" : "Druckpaket · ZIP"}
        </Button>
        <Button onClick={onClose}>Schließen</Button>
      </div>
    </Dialog>
  );
}
