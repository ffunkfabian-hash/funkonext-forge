import React from "react";
import type { ExportFormat, GeometryResult, LocaleCode, ReferenceCouponParameters } from "@funkonext/contracts";
import { Badge, Button, Card, DimensionInput, EditorShell, ExportDialog, ParameterField } from "@funkonext/ui";
import { apiRequest } from "./api.js";
import { LabelsCsvBatchPanel, LabelsParameterPanel } from "./LabelsStudioView.js";
import { SparePartsFitTestPanel, SparePartsParameterPanel } from "./SparePartsStudioView.js";
import { SwapTagsParameterPanel } from "./SwapTagsStudioView.js";
import { GadgetsParameterPanel } from "./GadgetsStudioView.js";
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
}: {
  projectId: string;
  userId: string;
  locale: LocaleCode;
  onBack: () => void;
}) {
  const [project, setProject] = React.useState<any>(null);
  const [params, setParams] = React.useState<any>(null);
  const [revisionCounter, setRevisionCounter] = React.useState(0);
  const [geometry, setGeometry] = React.useState<GeometryResult | null>(null);
  const [saveStatus, setSaveStatus] = React.useState<"idle" | "dirty" | "saving" | "saved" | "offline" | "conflict">("idle");
  const [advancedMode, setAdvancedMode] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [exportBusy, setExportBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [conflictState, setConflictState] = React.useState<any>(null);
  const [submitOpen, setSubmitOpen] = React.useState(false);
  const [submitRightsConfirmed, setSubmitRightsConfirmed] = React.useState(false);
  const previewAbort = React.useRef<AbortController | null>(null);

  const draftKey = `fnx-draft:${userId}:${projectId}`;

  const loadProject = React.useCallback(async () => {
    const res = await apiRequest(`/projects/${encodeURIComponent(projectId)}`);
    setProject(res.project);
    setRevisionCounter(res.project.revisionCounter);
    const currentRev = res.project.revisions.find((r: any) => r.revisionId === res.project.currentRevisionId) || res.project.revisions[0];
    if (currentRev) {
      setParams(currentRev.parameters);
    }
  }, [projectId]);

  React.useEffect(() => {
    loadProject().catch((e) => setMessage(e.message));
  }, [loadProject]);

  React.useEffect(() => {
    if (!params) return;
    previewAbort.current?.abort();
    const ctrl = new AbortController();
    previewAbort.current = ctrl;
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<GeometryResult>(`/projects/${encodeURIComponent(projectId)}/geometry/preview`, {
          method: "POST",
          body: JSON.stringify({ parameters: params, qualityProfile: "preview" }),
          signal: ctrl.signal,
        });
        if (!ctrl.signal.aborted) setGeometry(res);
      } catch (err: any) {
        if (err.name !== "AbortError") setMessage(err.message);
      }
    }, 140);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [params, projectId]);

  const updateParam = <K extends keyof ReferenceCouponParameters>(key: K, value: ReferenceCouponParameters[K]) => {
    setParams((prev: any) => {
      if (!prev) return prev;
      const next = { ...prev, [key]: value };
      try {
        localStorage.setItem(draftKey, JSON.stringify({ parameters: next, revisionCounter }));
      } catch {}
      return next;
    });
    setSaveStatus("dirty");
  };

  const replaceParams = (next: any) => {
    setParams(next);
    try {
      localStorage.setItem(draftKey, JSON.stringify({ parameters: next, revisionCounter }));
    } catch {}
    setSaveStatus("dirty");
  };

  const saveRevision = async (milestoneLabel?: string) => {
    if (!params) return;
    setSaveStatus("saving");
    setConflictState(null);
    try {
      const saved = await apiRequest(`/projects/${encodeURIComponent(projectId)}/revisions`, {
        method: "POST",
        body: JSON.stringify({
          expectedRevisionCounter: revisionCounter,
          parameters: params,
          milestoneLabel: milestoneLabel || "Manueller Stand",
        }),
      });
      setRevisionCounter(saved.revisionCounter);
      setSaveStatus("saved");
      try {
        localStorage.removeItem(draftKey);
      } catch {}
      await loadProject();
    } catch (err: any) {
      if (err.code === "CORE.REVISION_CONFLICT") {
        setSaveStatus("conflict");
        setConflictState(err.serverState);
      } else {
        setSaveStatus("offline");
        setMessage(err.message);
      }
    }
  };

  const handleExport = async (format: ExportFormat) => {
    setExportBusy(true);
    setMessage("");
    try {
      const job = await apiRequest(`/projects/${encodeURIComponent(projectId)}/exports`, {
        method: "POST",
        body: JSON.stringify({ format, qualityProfile: "export" }),
      });
      setExportOpen(false);
      if (job.status === "succeeded") {
        window.location.href = `/api/v1/exports/${encodeURIComponent(job.jobId)}/download`;
        setMessage(`Export (${job.filename}) erfolgreich erzeugt.`);
      } else {
        setMessage(`Export fehlgeschlagen: ${job.error?.message || job.status}`);
      }
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setExportBusy(false);
    }
  };

  const handleRestore = async (revId: string) => {
    try {
      await apiRequest(`/projects/${encodeURIComponent(projectId)}/restore/${encodeURIComponent(revId)}`, { method: "POST" });
      await loadProject();
      setSaveStatus("saved");
      setMessage("Historische Revision als neue Revision wiederhergestellt.");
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
      const res = await apiRequest("/community/submissions", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          title: project.title,
          description: "Aus dem persönlichen Studio eingereichte geprüfte Revision.",
          category: "referenz",
          license: "CC-BY-4.0",
          rightsConfirmed: true,
        }),
      });
      const notices =
        Array.isArray(res.safetyNotices) && res.safetyNotices.length > 0
          ? ` Hinweis: ${res.safetyNotices.map((n: any) => n.messageKey || n.message || "").join(" ")}`
          : "";
      setSubmitOpen(false);
      setSubmitRightsConfirmed(false);
      setMessage(`Einreichung ${res.submissionId.slice(0, 8)} zur unabhängigen Moderation übermittelt.${notices}`);
    } catch (err: any) {
      setMessage(err.message);
    }
  };

  if (!project || !params) {
    return <Card>Projekt wird geladen … {message && <p role="alert">{message}</p>}</Card>;
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Button size="sm" onClick={onBack}>← Zurück zu Projekten</Button>
        <div style={{ display: "flex", gap: 8 }}>
          <Button size="sm" onClick={() => setSubmitOpen((v) => !v)}>Zur Community einreichen</Button>
        </div>
      </div>

      {submitOpen && (
        <Card>
          <div style={{ display: "grid", gap: 10 }}>
            <strong>Veröffentlichung in der Community · Rechtebestätigung</strong>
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
              <Button size="sm" variant="primary" disabled={!submitRightsConfirmed} onClick={handleSubmitCommunity}>
                Verbindlich zur Moderation einreichen →
              </Button>
              <Button size="sm" onClick={() => setSubmitOpen(false)}>Abbrechen</Button>
            </div>
          </div>
        </Card>
      )}

      {message && (
        <div className="fnx-card" role="status" style={{ padding: 12, borderColor: "var(--fnx-accent)" }}>
          {message}
        </div>
      )}

      <EditorShell
        title={project.title}
        moduleLabel={`Modul: ${project.moduleId} · Stand #${revisionCounter}`}
        locale={locale}
        saveStatus={saveStatus}
        geometry={geometry}
        advancedMode={advancedMode}
        onToggleAdvanced={() => setAdvancedMode((v) => !v)}
        onSaveRevision={() => saveRevision()}
        onOpenExport={() => setExportOpen(true)}
        conflictNotice={
          conflictState && (
            <div className="fnx-card" role="alert" style={{ marginBottom: 16, borderColor: "var(--fnx-error)" }}>
              <strong>Speicherkonflikt erkannt</strong>
              <p>Ein anderer Tab hat zwischenzeitlich Stand #{conflictState.revisionCounter} gespeichert. Beide Stände bleiben erhalten.</p>
              <div style={{ display: "flex", gap: 8 }}>
                <Button size="sm" onClick={() => loadProject()}>Server-Stand übernehmen</Button>
                <Button size="sm" variant="primary" onClick={() => { setRevisionCounter(conflictState.revisionCounter); }}>
                  Eigene Werte behalten &amp; erneut speichern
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
          ) : project.moduleId === "din-signs" ? (
            <DinSignsParameterPanel params={params} geometry={geometry} onChange={replaceParams} />
          ) : project.moduleId === "organizer-systems" ? (
            <OrganizerParameterPanel params={params} onChange={replaceParams} />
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
              <h2 style={{ margin: 0, fontSize: 16 }}>Konstruktionsmaße (mm)</h2>
              <DimensionInput id="p-len" label="Länge" fieldPath="/parameters/lengthMm" valueMm={params.lengthMm} locale={locale} min={12} max={220} onChangeMm={(v) => updateParam("lengthMm", v)} />
              <DimensionInput id="p-wid" label="Breite" fieldPath="/parameters/widthMm" valueMm={params.widthMm} locale={locale} min={10} max={180} onChangeMm={(v) => updateParam("widthMm", v)} />
              <DimensionInput id="p-hei" label="Höhe" fieldPath="/parameters/heightMm" valueMm={params.heightMm} locale={locale} min={2} max={60} onChangeMm={(v) => updateParam("heightMm", v)} />
              <DimensionInput id="p-hole" label="Bohrungs-Ø (Referenz)" fieldPath="/parameters/holeDiameterMm" valueMm={params.holeDiameterMm} locale={locale} min={0} max={40} onChangeMm={(v) => updateParam("holeDiameterMm", v)} />
              <ParameterField id="p-text" label="Beschriftung (mit Umlauten)">
                <input id="p-text" className="fnx-input" maxLength={24} value={params.labelText} onChange={(e) => updateParam("labelText", e.target.value)} />
              </ParameterField>
              {advancedMode && (
                <>
                  <DimensionInput id="p-depth" label="Prägehöhe" fieldPath="/parameters/labelDepthMm" valueMm={params.labelDepthMm} locale={locale} min={0.2} max={3} step={0.1} onChangeMm={(v) => updateParam("labelDepthMm", v)} />
                  <ParameterField id="p-hw" label="Referenzschraube (hardware_reference) anzeigen">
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

      <QualityGateBanner geometry={geometry} filePrefix={project.title.replace(/[^a-zA-Z0-9_-]/g, "_")} />

      {project.moduleId === "labels" && (
        <LabelsCsvBatchPanel projectId={projectId} textBlockId={params.textBlocks?.[0]?.id || "text-main"} />
      )}

      {(project.moduleId === "organizer-systems" || project.moduleId === "din-signs") && (
        <ModuleCsvBatchPanel projectId={projectId} moduleId={project.moduleId} params={params} />
      )}

      {project.moduleId === "spare-parts" && (
        <SparePartsFitTestPanel projectId={projectId} params={params} onRevisionApplied={loadProject} />
      )}

      <Card>
        <h2 style={{ marginTop: 0, fontSize: 17 }}>Unveränderliche Revisionen ({project.revisions.length})</h2>
        <div style={{ display: "grid", gap: 8 }}>
          {project.revisions.map((r: any) => (
            <div key={r.revisionId} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, padding: 10, border: "1px solid var(--fnx-border)", borderRadius: 10 }}>
              <div>
                <strong>{r.revisionId.slice(0, 12)}</strong> · <Badge>{r.moduleId}@{r.moduleVersion}</Badge>
                <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>
                  {r.units} · {r.coordinateSystem} · {new Date(r.createdAt).toLocaleString("de-DE")}
                </div>
              </div>
              {r.revisionId === project.currentRevisionId ? (
                <Badge tone="ok">Aktueller Stand</Badge>
              ) : (
                <Button size="sm" onClick={() => handleRestore(r.revisionId)}>Als neue Revision wiederherstellen</Button>
              )}
            </div>
          ))}
        </div>
      </Card>

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} onExport={handleExport} busy={exportBusy} />
    </div>
  );
}
