import React from "react";
import { CABINET_MODULE_ID, exportFileBase, moduleLabel, issueUserText, type ExportFormat, type GeometryResult, type LocaleCode, type ReferenceCouponParameters, textLocale } from "@funkonext/contracts";
import { Badge, Button, Card, DimensionInput, EditorShell, ExportDialog, ParameterField } from "@funkonext/ui";
import { apiRequest, duplicateProject } from "./api.js";
import { useOnce } from "./once.js";
import { issuesAfterPause } from "./full-check.js";
import { withUniqueBlockIds } from "./design-model.js";
import { HistoryButtons, HistoryProvider, useHistory, useHistoryShortcuts } from "./history.js";
import { TextFontField } from "./FontPicker.js";
import { ReliefField } from "./ReliefField.js";
import { LabelsCsvBatchPanel, LabelsParameterPanel } from "./LabelsStudioView.js";
import { SparePartsFitTestPanel, SparePartsParameterPanel } from "./SparePartsStudioView.js";
import { SwapTagsParameterPanel } from "./SwapTagsStudioView.js";
import { GadgetsParameterPanel } from "./GadgetsStudioView.js";
import { GamesParameterPanel } from "./GamesStudioView.js";
import { KeychainParameterPanel } from "./KeychainStudioView.js";
import { DinSignsParameterPanel, ModuleCsvBatchPanel, OrganizerParameterPanel } from "./DinAndOrganizerStudioViews.js";
import {
  BrickBuilderParameterPanel,
  HingeBoxParameterPanel,
  QualityGateBanner,
  StampCraftParameterPanel,
} from "./ExpansionStudioViews.js";

export function StudioProjectView({
  projectId,
  userId,
  locale,
  onBack,
  onOpenProject,
  shareCode = null,
}: {
  projectId: string;
  userId: string;
  locale: LocaleCode;
  onBack: () => void;
  onOpenProject: (projectId: string) => void;
  /** Freigabe-Code aus dem Link: Empfänger sehen genau die freigegebene Version, nur lesend. */
  shareCode?: string | null;
}) {
  const [project, setProject] = React.useState<any>(null);
  const [params, setParams] = React.useState<any>(null);
  const [revisionCounter, showRevisionCounter] = React.useState(0);
  /** Also current inside a save that was started before the last one had finished. */
  const revision = React.useRef(0);
  const setRevisionCounter = (counter: number) => {
    revision.current = counter;
    showRevisionCounter(counter);
  };
  const [geometry, setGeometry] = React.useState<GeometryResult | null>(null);
  const [saveStatus, setSaveStatus] = React.useState<"idle" | "dirty" | "saving" | "saved" | "offline" | "failed" | "conflict">("idle");
  const [advancedMode, setAdvancedMode] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [exportBusy, setExportBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [previewError, setPreviewError] = React.useState("");
  const once = useOnce();
  const [conflictState, setConflictState] = React.useState<any>(null);
  const [submitOpen, setSubmitOpen] = React.useState(false);
  const [submitRightsConfirmed, setSubmitRightsConfirmed] = React.useState(false);
  const previewAbort = React.useRef<AbortController | null>(null);
  const [loadError, setLoadError] = React.useState("");
  // Empfänger einer Freigabe (nicht Eigentümer): nur ansehen.
  const readOnly = Boolean(shareCode) && Boolean(project) && project.ownerId !== userId;

  const draftKey = `fnx-draft:${userId}:${projectId}`;
  const [draft, setDraft] = React.useState<{ parameters: any; restored: boolean } | null>(null);
  /** The newest values, also inside a save that started before they were typed. */
  const latest = React.useRef<any>(null);
  latest.current = params;
  /** What the server has. Anything else on screen is unsaved. */
  const savedParams = React.useRef<any>(null);
  /** Earlier unsaved values that do not fit the saved version any more. Kept until the member has decided about them. */
  const undecided = React.useRef<any>(null);
  const storeDraft = (parameters: any | null) => {
    const older = undecided.current;
    try {
      if (parameters) localStorage.setItem(draftKey, JSON.stringify({ parameters, revisionCounter: revision.current, older }));
      else if (older) localStorage.setItem(draftKey, JSON.stringify({ parameters: older }));
      else localStorage.removeItem(draftKey);
    } catch {}
  };
  const saving = React.useRef<Promise<boolean> | null>(null);

  const loadProject = React.useCallback(async (keepEditsSince?: any) => {
    const qs = shareCode ? `?shareCode=${encodeURIComponent(shareCode)}` : "";
    const res = await apiRequest(`/projects/${encodeURIComponent(projectId)}${qs}`);
    setProject(res.project);
    setRevisionCounter(res.project.revisionCounter);
    const currentRev = res.project.revisions.find((r: any) => r.revisionId === res.project.currentRevisionId) || res.project.revisions[0];
    if (!currentRev) return;
    if (keepEditsSince !== undefined && latest.current !== keepEditsSince) return;
    savedParams.current = withUniqueBlockIds(currentRev.parameters);
    setParams(savedParams.current);
    return { parameters: currentRev.parameters, revisionCounter: res.project.revisionCounter, own: res.project.ownerId === userId };
  }, [projectId, shareCode, userId]);

  React.useEffect(() => {
    let cancelled = false;
    setLoadError("");
    setDraft(null);
    undecided.current = null;
    loadProject().then((loaded) => {
      if (cancelled || !loaded?.own) return;
      try {
        const stored = JSON.parse(localStorage.getItem(draftKey) ?? "null");
        if (!stored?.parameters) return;
        const alreadySaved = JSON.stringify(stored.parameters) === JSON.stringify(loaded.parameters);
        if (alreadySaved && !stored.older) return;
        // Continue where the member left off. If the project has changed elsewhere since, ask first.
        const restored = stored.revisionCounter === loaded.revisionCounter;
        if (restored && !alreadySaved) {
          setParams(withUniqueBlockIds(stored.parameters));
          setSaveStatus("dirty");
        }
        undecided.current = restored || alreadySaved ? (stored.older ?? null) : stored.parameters;
        setDraft(undecided.current ? { parameters: undecided.current, restored: false } : { parameters: stored.parameters, restored });
      } catch {}
    }).catch((e) => {
      if (cancelled) return;
      if (shareCode && [403, 404].includes(e?.status)) {
        setLoadError(
          "Dieser Freigabe-Link ist nicht mehr gültig: Er ist abgelaufen, wurde widerrufen oder gehört zu einem anderen Konto. Bitte frage den Absender nach einem neuen Link."
        );
      } else {
        setLoadError(e.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadProject, shareCode, draftKey]);

  React.useEffect(() => {
    if (!params) return;
    previewAbort.current?.abort();
    const ctrl = new AbortController();
    previewAbort.current = ctrl;
    const timer = setTimeout(async () => {
      try {
        const preview = (qualityProfile: "preview" | "standard") =>
          apiRequest<GeometryResult>(`/projects/${encodeURIComponent(projectId)}/geometry/preview`, {
            method: "POST",
            // Empfänger einer Freigabe senden keine eigenen Parameter: der Server rechnet die freigegebene Version.
            body: JSON.stringify(readOnly ? { shareCode, qualityProfile } : { parameters: params, qualityProfile }),
            signal: ctrl.signal,
          });
        const res = await preview("preview");
        if (ctrl.signal.aborted) return;
        setGeometry(res);
        setPreviewError("");
        const issues = await issuesAfterPause(res.parts ?? [], ctrl.signal, () => preview("standard"));
        if (issues) setGeometry({ ...res, issues });
      } catch (err: any) {
        if (!ctrl.signal.aborted && err.name !== "AbortError") setPreviewError(err.message);
      }
    }, 140);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [params, projectId, readOnly, shareCode]);

  const applyParams = (next: any) => {
    setParams(next);
    storeDraft(next);
    setSaveStatus("dirty");
  };
  const { record, ...history } = useHistory(params, applyParams, projectId);
  const replaceParams = (next: any) => {
    record();
    applyParams(next);
  };
  const updateParam = <K extends keyof ReferenceCouponParameters>(key: K, value: ReferenceCouponParameters[K]) => replaceParams({ ...params, [key]: value });

  /** Returns whether everything on screen is saved. A second call waits for the first instead of colliding with it. */
  const saveRevision = (milestoneLabel?: string): Promise<boolean> => {
    if (saving.current) return saving.current;
    const run = storeRevision(milestoneLabel).finally(() => {
      saving.current = null;
    });
    saving.current = run;
    return run;
  };

  /** Downloads, series and submissions are made from the saved version, so it must be the one on screen. */
  const ensureSaved = async (): Promise<boolean> => {
    await saving.current;
    return latest.current === savedParams.current || saveRevision();
  };

  const storeRevision = async (milestoneLabel?: string): Promise<boolean> => {
    const sent = latest.current;
    if (!sent) return false;
    setSaveStatus("saving");
    setConflictState(null);
    try {
      const saved = await apiRequest(`/projects/${encodeURIComponent(projectId)}/revisions`, {
        method: "POST",
        body: JSON.stringify({
          expectedRevisionCounter: revision.current,
          parameters: sent,
          milestoneLabel: milestoneLabel || "Manueller Stand",
        }),
      });
      setRevisionCounter(saved.revisionCounter);
      if (!undecided.current) setDraft(null);
      savedParams.current = sent;
      await loadProject(sent);
      // Typed while saving: that part is still unsaved, and its draft has to name the new version
      const complete = latest.current === sent || latest.current === savedParams.current;
      storeDraft(complete ? null : latest.current);
      setSaveStatus(complete ? "saved" : "dirty");
      return complete;
    } catch (err: any) {
      if (err.code === "CORE.REVISION_CONFLICT") {
        setSaveStatus("conflict");
        setConflictState(err.serverState);
      } else {
        // Without a status there was no answer at all
        setSaveStatus(err.status ? "failed" : "offline");
        setMessage(err.message);
      }
      return false;
    }
  };

  const handleExport = async (format: ExportFormat) => {
    setExportBusy(true);
    setMessage("");
    try {
      if (!(await ensureSaved())) {
        setExportOpen(false);
        setMessage("Deine Änderungen sind noch nicht gespeichert. Bitte speichere sie und lade dann die Datei herunter.");
        return;
      }
      const job = await apiRequest(`/projects/${encodeURIComponent(projectId)}/exports`, {
        method: "POST",
        body: JSON.stringify({ format, qualityProfile: "export" }),
      });
      setExportOpen(false);
      if (job.status === "succeeded") {
        window.location.href = `/api/v1/exports/${encodeURIComponent(job.jobId)}/download`;
        setMessage(`Export (${job.filename}) erfolgreich erzeugt.`);
      } else {
        setMessage(`Export fehlgeschlagen: ${job.error?.message || "Bitte versuche es erneut."}`);
      }
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setExportBusy(false);
    }
  };

  const handleRestore = async (revId: string) => {
    try {
      // Unsaved values become a version of their own, so that going back loses nothing
      if (!(await ensureSaved())) return;
      record();
      await apiRequest(`/projects/${encodeURIComponent(projectId)}/restore/${encodeURIComponent(revId)}`, { method: "POST" });
      await loadProject();
      setSaveStatus("saved");
      setMessage("Die frühere Version ist wiederhergestellt.");
    } catch (err: any) {
      setMessage(err.message);
    }
  };

  const handleSubmitCommunity = async () => {
    if (!project) return;
    if (!submitRightsConfirmed) {
      setMessage("Bitte bestätige zuerst per Checkbox, dass du über alle erforderlichen Rechte für die Veröffentlichung verfügst.");
      return;
    }
    try {
      if (!(await ensureSaved())) return;
      const res = await apiRequest("/community/submissions", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          title: project.title,
          description: "Aus dem persönlichen Studio eingereichte Version.",
          category: "referenz",
          license: "CC-BY-4.0",
          rightsConfirmed: true,
        }),
      });
      const notices =
        Array.isArray(res.safetyNotices) && res.safetyNotices.length > 0
          ? ` Hinweis: ${res.safetyNotices.map((n: any) => issueUserText({ code: String(n.code || ""), messageKey: n.messageKey || n.message, suggestedAction: n.suggestedAction })).join(" ")}`
          : "";
      setSubmitOpen(false);
      setSubmitRightsConfirmed(false);
      setMessage(`Einreichung ${res.submissionId.slice(0, 8)} zur unabhängigen Moderation übermittelt.${notices}`);
    } catch (err: any) {
      setMessage(err.message);
    }
  };

  const duplicate = () =>
    once("duplicate", async () => {
      setMessage("");
      try {
        onOpenProject(await duplicateProject({ title: project.title, moduleId: project.moduleId, parameters: params }));
      } catch (err: any) {
        setMessage(err.message);
      }
    });
  useHistoryShortcuts(history, () => { if (params && !readOnly && saveStatus !== "saving") void saveRevision(); });

  if (loadError) {
    return (
      <Card role="alert" style={{ display: "grid", gap: 10 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>{shareCode ? "Freigabe nicht verfügbar" : "Projekt nicht verfügbar"}</h1>
        <p style={{ margin: 0 }}>{loadError}</p>
        <div>
          <Button size="sm" title="Zurück zu Mein Studio" onClick={onBack}>← Zurück</Button>
        </div>
      </Card>
    );
  }
  if (!project || !params) {
    return <Card>Projekt wird geladen … {message && <p role="alert">{message}</p>}</Card>;
  }
  // Schrankpläne haben ihre eigene Seite mit Plan, Bibliothek und Druckpaket
  if (project.moduleId === CABINET_MODULE_ID) {
    return (
      <Card style={{ display: "grid", gap: 10 }}>
        <h1 translate="no" style={{ margin: 0, fontSize: 22 }}>{project.title}</h1>
        <p style={{ margin: 0 }}>Schrankpläne bearbeitest du in der Schrank Forge.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a className="fnx-btn fnx-btn--primary" href={`/schrank?projekt=${encodeURIComponent(project.id)}`}>In der Schrank Forge öffnen</a>
          <Button size="sm" onClick={onBack}>← Zurück</Button>
        </div>
      </Card>
    );
  }

  return (
    <HistoryProvider value={history}>
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Button size="sm" title="Zurück zu Mein Studio" onClick={onBack}>← Zurück</Button>
        {!readOnly && (
          <div style={{ display: "flex", gap: 8 }}>
            <Button size="sm" onClick={duplicate} title="Legt eine Kopie mit den aktuellen Werten an">Duplizieren</Button>
            <Button size="sm" onClick={() => setSubmitOpen((v) => !v)}>Zur Community einreichen</Button>
          </div>
        )}
      </div>

      {readOnly && (
        <div className="fnx-card" role="status" data-testid="fnx-share-readonly" style={{ padding: 12, borderColor: "var(--fnx-accent)" }}>
          <strong>Freigegebene Version, nur ansehen.</strong>{" "}
          Dieses Projekt wurde mit dir geteilt. Du siehst genau den freigegebenen Stand und kannst ihn nicht ändern, speichern oder exportieren.
        </div>
      )}

      {submitOpen && !readOnly && (
        <Card>
          <div style={{ display: "grid", gap: 10 }}>
            <strong>In der Community veröffentlichen</strong>
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={submitRightsConfirmed}
                onChange={(e) => setSubmitRightsConfirmed(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>
                Ich bestätige, dass ich über alle erforderlichen Rechte an Texten, Logos, SVGs und Design verfüge, keine
                fremden Marken-/Vereinsrechte verletze und die Nutzungsbedingungen einhalte.
              </span>
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <Button size="sm" variant="primary" disabled={!submitRightsConfirmed} onClick={() => void once("submit", handleSubmitCommunity)}>
                Zur Prüfung einreichen →
              </Button>
              <Button size="sm" onClick={() => setSubmitOpen(false)}>Abbrechen</Button>
            </div>
          </div>
        </Card>
      )}

      {previewError && (
        <div className="fnx-card" role="alert" style={{ padding: 12, borderColor: "var(--fnx-error)" }}>
          Die Vorschau zeigt noch den vorigen Stand. {previewError}
        </div>
      )}

      {message && (
        <div className="fnx-card" role="status" style={{ padding: 12, borderColor: "var(--fnx-accent)" }}>
          {message}
        </div>
      )}

      {draft && (
        <div className="fnx-card" role="status" data-testid="fnx-draft-notice" style={{ padding: 12, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <span style={{ flex: "1 1 260px" }}>
            {draft.restored
              ? "Deine letzten Änderungen waren noch nicht gespeichert. Du kannst hier weiterarbeiten."
              : "Du hast noch ältere Änderungen, die nicht gespeichert sind. Das Projekt wurde danach anderswo geändert, deshalb sind sie hier nicht geladen."}
          </span>
          {draft.restored ? (
            <>
              <Button
                size="sm"
                onClick={() => {
                  storeDraft(null);
                  setParams(savedParams.current);
                  setSaveStatus("idle");
                  setDraft(null);
                }}
              >
                Änderungen verwerfen
              </Button>
              <Button size="sm" onClick={() => setDraft(null)}>Weiterarbeiten</Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={() => { undecided.current = null; replaceParams(withUniqueBlockIds(draft.parameters)); setDraft(null); }}>Ältere Änderungen laden</Button>
              <Button
                size="sm"
                onClick={() => {
                  undecided.current = null;
                  storeDraft(latest.current === savedParams.current ? null : latest.current);
                  setDraft(null);
                }}
              >
                Ältere Änderungen verwerfen
              </Button>
            </>
          )}
        </div>
      )}

      <EditorShell
        title={project.title}
        moduleLabel={`${moduleLabel(project.moduleId)} · Version ${revisionCounter}`}
        locale={locale}
        saveStatus={saveStatus}
        geometry={geometry}
        advancedMode={advancedMode}
        onToggleAdvanced={() => setAdvancedMode((v) => !v)}
        onSaveRevision={() => saveRevision()}
        onOpenExport={() => setExportOpen(true)}
        readOnly={readOnly}
        extraActions={readOnly ? null : <HistoryButtons history={history} />}
        conflictNotice={
          conflictState && (
            <div className="fnx-card" role="alert" style={{ marginBottom: 16, borderColor: "var(--fnx-error)" }}>
              <strong>Dieses Projekt wurde anderswo geändert</strong>
              <p>In einem anderen Fenster wurde inzwischen Version {conflictState.revisionCounter} gespeichert. Beide Versionen bleiben erhalten.</p>
              <div style={{ display: "flex", gap: 8 }}>
                <Button size="sm" onClick={() => { setConflictState(null); setSaveStatus("idle"); loadProject().catch((e) => setMessage(e.message)); }}>Gespeicherte Version laden</Button>
                <Button size="sm" variant="primary" onClick={() => { setRevisionCounter(conflictState.revisionCounter); setConflictState(null); setSaveStatus("dirty"); }}>
                  Meine Werte behalten
                </Button>
              </div>
            </div>
          )
        }
        parameterSlot={
          project.moduleId === "labels" ? (
            <LabelsParameterPanel
              params={params}
              locale={locale}
              advancedMode={advancedMode}
              geometry={geometry}
              onChange={replaceParams}
            />
          ) : project.moduleId === "swap-tags" ? (
            <SwapTagsParameterPanel params={params} onChange={replaceParams} />
          ) : project.moduleId === "stamp-craft" ? (
            <StampCraftParameterPanel params={params} onChange={replaceParams} />
          ) : project.moduleId === "hinge-box" ? (
            <HingeBoxParameterPanel params={params} onChange={replaceParams} />
          ) : project.moduleId === "brick-builder" ? (
            <BrickBuilderParameterPanel params={params} geometry={geometry} onChange={replaceParams} />
          ) : project.moduleId === "gadgets-3d" ? (
            <GadgetsParameterPanel params={params} onChange={replaceParams} />
          ) : project.moduleId === "tabletop-games" ? (
            <GamesParameterPanel params={params} geometry={geometry} onChange={replaceParams} />
          ) : project.moduleId === "keychain-tags" ? (
            <KeychainParameterPanel params={params} geometry={geometry} onChange={replaceParams} onOpenProject={onOpenProject} />
          ) : project.moduleId === "din-signs" ? (
            <DinSignsParameterPanel params={params} geometry={geometry} onChange={replaceParams} />
          ) : project.moduleId === "organizer-systems" ? (
            <OrganizerParameterPanel params={params} geometry={geometry} onChange={replaceParams} />
          ) : project.moduleId === "spare-parts" ? (
            <SparePartsParameterPanel
              params={params}
              locale={locale}
              advancedMode={advancedMode}
              geometry={geometry}
              onChange={replaceParams}
            />
          ) : (
            <>
              <h2 style={{ margin: 0, fontSize: 16 }}>Maße</h2>
              <DimensionInput id="p-len" label="Länge" fieldPath="/parameters/lengthMm" valueMm={params.lengthMm} locale={locale} min={12} max={220} onChangeMm={(v) => updateParam("lengthMm", v)} />
              <DimensionInput id="p-wid" label="Breite" fieldPath="/parameters/widthMm" valueMm={params.widthMm} locale={locale} min={10} max={180} onChangeMm={(v) => updateParam("widthMm", v)} />
              <DimensionInput id="p-hei" label="Höhe" fieldPath="/parameters/heightMm" valueMm={params.heightMm} locale={locale} min={2} max={60} onChangeMm={(v) => updateParam("heightMm", v)} />
              <DimensionInput id="p-hole" label="Bohrungs-Ø" fieldPath="/parameters/holeDiameterMm" valueMm={params.holeDiameterMm} locale={locale} min={0} max={40} onChangeMm={(v) => updateParam("holeDiameterMm", v)} />
              <ParameterField id="p-text" label="Beschriftung">
                <input id="p-text" className="fnx-input" maxLength={24} value={params.labelText} onChange={(e) => updateParam("labelText", e.target.value)} />
              </ParameterField>
              <TextFontField id="p-font" params={params} show={Boolean(params.labelText)} onChange={replaceParams} />
              {Boolean(params.labelText) && <ReliefField id="p-relief" params={params} onChange={replaceParams} />}
              {advancedMode && (
                <>
                  {params.flatMarking !== true && <DimensionInput id="p-depth" label="Prägehöhe" fieldPath="/parameters/labelDepthMm" valueMm={params.labelDepthMm} locale={locale} min={0.2} max={3} step={0.1} onChangeMm={(v) => updateParam("labelDepthMm", v)} />}
                  <ParameterField id="p-hw" label="Schraube als Vergleich anzeigen">
                    <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input id="p-hw" type="checkbox" checked={params.includeHardwareReference} onChange={(e) => updateParam("includeHardwareReference", e.target.checked)} />
                      <span>Nur Vorschau (nie im STL/3MF-Export)</span>
                    </label>
                  </ParameterField>
                </>
              )}
            </>
          )
        }
      />

      <QualityGateBanner geometry={geometry} filePrefix={exportFileBase(project.moduleId, params, project.title)} />

      {!readOnly && project.moduleId === "labels" && (
        <LabelsCsvBatchPanel projectId={projectId} onBeforeRun={ensureSaved} textBlockId={params.textBlocks?.[0]?.id || "text-main"} />
      )}

      {!readOnly && (project.moduleId === "din-signs" || project.moduleId === "keychain-tags" || (project.moduleId === "organizer-systems" && !String(params.organizerFamily).startsWith("pill_"))) && (
        <ModuleCsvBatchPanel projectId={projectId} onBeforeRun={ensureSaved} moduleId={project.moduleId} params={params} />
      )}

      {!readOnly && project.moduleId === "spare-parts" && (
        <SparePartsFitTestPanel projectId={projectId} params={params} onBeforeRun={ensureSaved} onRevisionApplied={() => loadProject()} />
      )}

      <Card>
        <h2 style={{ marginTop: 0, fontSize: 17 }}>{readOnly ? "Freigegebene Version" : "Gespeicherte Versionen"} ({project.revisions.length})</h2>
        <div style={{ display: "grid", gap: 8 }}>
          {project.revisions.map((r: any, idx: number) => (
            <div key={r.revisionId} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, padding: 10, border: "1px solid var(--fnx-border)", borderRadius: 10 }}>
              <div>
                <strong>Version {r.revisionNumber ?? project.revisions.length - idx}</strong>
                <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)" }}>
                  {new Date(r.createdAt).toLocaleString(textLocale(), { dateStyle: "medium", timeStyle: "short" })}
                </div>
              </div>
              {r.revisionId === project.currentRevisionId ? (
                <Badge tone="ok">{readOnly ? "Freigegebene Version" : "Aktuelle Version"}</Badge>
              ) : readOnly ? null : (
                <Button size="sm" onClick={() => handleRestore(r.revisionId)}>Wiederherstellen</Button>
              )}
            </div>
          ))}
        </div>
      </Card>

      <ExportDialog open={exportOpen && !readOnly} onClose={() => setExportOpen(false)} onExport={handleExport} busy={exportBusy} />
    </div>
    </HistoryProvider>
  );
}
