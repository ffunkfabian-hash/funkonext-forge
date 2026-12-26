import React from "react";
import { Badge, Button, Card, ExportBlockNotice, NumberField, ParameterField, PrintHelp, startsWithPinnedViewport, Viewport3D } from "@funkonext/ui";
import { exportFileBase, friendlyErrorMessage, issueUserText, modelNotice } from "@funkonext/contracts";
import { ViewOnly } from "./AccountGate.js";
import { apiRequest, noticeLostSession } from "./api.js";
import { withUniqueBlockIds } from "./design-model.js";
import { issuesAfterPause } from "./full-check.js";
import { clearGuestDraft, loadGuestDraft, saveGuestDraft } from "./guest-draft.js";
import { GuestLabelPanel, GuestSparePartPanel } from "./GuestParameterPanels.js";
import { HistoryButtons, HistoryProvider, useHistory, useHistoryShortcuts } from "./history.js";
import { TextFontField } from "./FontPicker.js";
import { SpinView } from "./SpinView.js";
import { ReliefField } from "./ReliefField.js";
import { DownloadIcon } from "./Icons.js";
import { SwapTagsParameterPanel } from "./SwapTagsStudioView.js";
import { GadgetsParameterPanel } from "./GadgetsStudioView.js";
import { GamesParameterPanel } from "./GamesStudioView.js";
import { KeychainParameterPanel } from "./KeychainStudioView.js";
import { DinSignsParameterPanel, OrganizerParameterPanel } from "./DinAndOrganizerStudioViews.js";
import {
  BrickBuilderParameterPanel,
  HingeBoxParameterPanel,
  QualityGateBanner,
  StampCraftParameterPanel,
} from "./ExpansionStudioViews.js";

/**
 * Lazy-loaded customizer for public templates (/collections/:slug). Members change values and download STL/3MF;
 * their changes stay in this browser (see guest-draft.ts) until they are reset or saved as a project.
 * Without an account the template and all its settings can be looked at.
 */
export function PublicCustomizerView({
  slug,
  isMember,
  onNeedAccount,
  onSaveToAccount,
  onClose,
}: {
  slug: string;
  isMember: boolean;
  onNeedAccount: () => void;
  /** Speichert die aktuellen Werte als Projekt; Gäste führt der Aufruf zuerst zur Anmeldung. */
  onSaveToAccount: (parameters: Record<string, any> | null) => Promise<void>;
  onClose: () => void;
}) {
  const [meta, setMeta] = React.useState<{ title: string; moduleId: string; moduleVersion: string; pictureKey: string; forMember: boolean } | null>(null);
  const [params, setParams] = React.useState<Record<string, any> | null>(null);
  const [defaultParams, setDefaultParams] = React.useState<Record<string, any> | null>(null);
  const [preview, setPreview] = React.useState<{
    parts: any[];
    svgTopView?: string;
    issues: any[];
    status: string;
    metadata?: Record<string, unknown>;
  } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [exporting, setExporting] = React.useState<"stl" | "3mf" | null>(null);
  const [pinWanted, setViewportPinned] = React.useState(startsWithPinnedViewport);
  const viewportPinned = pinWanted && isMember;
  const [restored, setRestored] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    setError("");
    setMeta(null);
    setParams(null);
    setPreview(null);
    setRestored(false);
    apiRequest(`/public/collections/${encodeURIComponent(slug)}/customizer`)
      .then((res) => {
        if (cancelled) return;
        const c = res.customizer;
        setMeta({ title: c.title, moduleId: c.moduleId, moduleVersion: c.moduleVersion, pictureKey: c.pictureKey ?? "", forMember: isMember });
        const draft = isMember ? loadGuestDraft(slug, { moduleId: c.moduleId, moduleVersion: c.moduleVersion }) : null;
        setRestored(Boolean(draft));
        setParams(withUniqueBlockIds(structuredClone(draft?.parameters ?? c.parameters)));
        setDefaultParams(structuredClone(c.parameters));
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, isMember]);

  const changed = React.useMemo(
    () => Boolean(params && defaultParams && JSON.stringify(params) !== JSON.stringify(defaultParams)),
    [params, defaultParams]
  );

  // Jede Änderung sofort sichern: Zurückgehen, Neuladen und Anmelden verlieren dann nichts.
  React.useEffect(() => {
    // Values still on screen from before signing in say nothing about the draft
    if (!isMember || !meta?.forMember || !params || !defaultParams) return;
    if (changed) saveGuestDraft(slug, { moduleId: meta.moduleId, moduleVersion: meta.moduleVersion, parameters: params });
    else clearGuestDraft(slug);
  }, [changed, params, defaultParams, meta, slug, isMember]);

  // Vorschau: entprellt, und eine späte Antwort darf eine neuere nie überschreiben (AbortController je Anfrage).
  React.useEffect(() => {
    if (!params) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setBusy(true);
      setError("");
      try {
        const request = (fullCheck: boolean) =>
          apiRequest(`/public/collections/${encodeURIComponent(slug)}/preview`, {
            method: "POST",
            body: JSON.stringify({ ...(isMember ? { parameters: params } : {}), ...(fullCheck ? { fullCheck } : {}) }),
            signal: ctrl.signal,
          });
        // Visitors get notes and figures only, so there is no quick model to wait for
        const res = await request(!isMember);
        if (ctrl.signal.aborted) return;
        setPreview({
          parts: res.parts || [],
          svgTopView: res.svgTopView,
          issues: res.issues || [],
          status: res.status || "succeeded",
          metadata: res.metadata,
        });
        setBusy(false);
        if (!isMember) return;
        const issues = await issuesAfterPause(res.parts || [], ctrl.signal, () => request(true));
        if (issues) setPreview((shown) => shown && { ...shown, issues });
      } catch (err: any) {
        if (ctrl.signal.aborted || err?.name === "AbortError") return;
        setError(err.message);
      } finally {
        if (!ctrl.signal.aborted) setBusy(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [params, slug, isMember]);

  const fileBase = exportFileBase(meta?.moduleId ?? "", params, meta?.title ?? slug);
  const downloadFormat = async (format: "stl" | "3mf") => {
    if (!isMember) return onNeedAccount();
    if (!params) return;
    setExporting(format);
    setError("");
    try {
      const res = await fetch(`/api/v1/public/collections/${encodeURIComponent(slug)}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, parameters: params }),
      }).catch(() => {
        throw new Error("Keine Verbindung zum Server. Prüfe deine Internetverbindung und versuche es noch einmal.");
      });
      if (!res.ok) {
        const answer = await res.json().catch(() => ({}));
        noticeLostSession(res.status, answer.code);
        throw new Error(friendlyErrorMessage(answer.code, answer.message));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileBase}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setExporting(null);
    }
  };

  const { record, ...history } = useHistory<Record<string, any>>(params, setParams, slug);
  const changeParams = (next: Record<string, any>) => {
    if (!isMember) return onNeedAccount();
    record();
    setParams(next);
  };

  const resetToTemplate = () => {
    if (defaultParams) changeParams(withUniqueBlockIds(structuredClone(defaultParams)));
    setRestored(false);
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await onSaveToAccount(changed ? params : null);
    } catch (err: any) {
      setError(`Speichern hat nicht geklappt: ${err.message} Deine Anpassung bleibt hier erhalten.`);
    } finally {
      setSaving(false);
    }
  };

  useHistoryShortcuts(history, () => { if (params && !saving) void save(); });

  if (error && !params) {
    return (
      <Card>
        <p role="alert">{error}</p>
        <Button size="sm" onClick={onClose}>← Zurück</Button>
      </Card>
    );
  }
  if (!meta || !params) {
    return <Card>Editor wird geladen …</Card>;
  }

  const updateField = (key: string, val: unknown) => {
    changeParams({ ...params, [key]: val });
  };

  const pictures = `/api/v1/public/collections/${encodeURIComponent(slug)}`;
  const isBlocking = (i: any) => i.severity === "error" || i.severity === "blocker";
  const blockers = (preview?.issues || []).filter(isBlocking);
  const hints = [...new Set((preview?.issues || []).filter((i) => !isBlocking(i)).map((i) => issueUserText(i)))];
  const qualityCard = (
    <div style={{ display: "grid", gap: 12 }}>
      <QualityGateBanner geometry={preview as any} filePrefix={fileBase} />
      <PrintHelp parts={preview?.parts ?? []} />
    </div>
  );

  return (
    <HistoryProvider value={history}>
    <div style={{ display: "grid", gap: 14 }}>
      <div className="fnx-editor-bar">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Button size="sm" onClick={onClose} title="Zurück zur Vorlage. Deine Änderungen bleiben erhalten.">← Zurück</Button>
          <h1 className="fnx-editor-bar-title">{meta.title}</h1>
          {busy && <Badge tone="warn">Berechne …</Badge>}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <HistoryButtons history={history} />
          <Button
            size="sm"
            disabled={Boolean(exporting) || blockers.length > 0}
            aria-describedby={blockers.length > 0 ? "guest-block" : undefined}
            onClick={() => downloadFormat("stl")}
          >
            <DownloadIcon size={14} />
            <span>{exporting === "stl" ? "STL …" : "STL"}</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={Boolean(exporting) || blockers.length > 0}
            aria-describedby={blockers.length > 0 ? "guest-block" : undefined}
            onClick={() => downloadFormat("3mf")}
          >
            <DownloadIcon size={14} />
            <span>{exporting === "3mf" ? "3MF …" : "3MF"}</span>
          </Button>
          <Button size="sm" disabled={saving} onClick={save}>
            {saving ? "Speichert …" : "Als Projekt speichern"}
          </Button>
        </div>
      </div>

      <ExportBlockNotice id="guest-block" issues={blockers} />

      {restored && changed && (
        <div className="fnx-restore-notice" role="status">
          <span>Deine letzte Anpassung ist wieder da.</span>
          <Button size="sm" onClick={resetToTemplate}>Vorlage neu beginnen</Button>
        </div>
      )}

      {!isMember && (
        <Card style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <span>Schau dich in Ruhe um. Zum Anpassen und Herunterladen brauchst du ein kostenloses Konto.</span>
          <Button size="sm" variant="primary" onClick={onNeedAccount}>Anpassen freischalten</Button>
        </Card>
      )}

      {modelNotice(meta.moduleId, meta.title) && (
        <p className="fnx-guest-hint">{modelNotice(meta.moduleId, meta.title)}</p>
      )}

      {error && <Card role="alert">{error}</Card>}

      <div className="fnx-editor-shell fnx-editor-shell--two-col">
        <aside>
          <Card>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>Anpassen</h2>
              <Button size="sm" disabled={!changed} onClick={resetToTemplate}>Zurücksetzen</Button>
            </div>

            <ViewOnly locked={!isMember} onAsk={onNeedAccount}>
            <div style={{ display: "grid", gap: 12 }}>
              {/* Module 1: Reference Coupon / Keychain Tag */}
              {meta.moduleId === "core-reference-coupon" && (
                <>
                  <ParameterField id="g-text" label="Text">
                    <input id="g-text" className="fnx-input" maxLength={24} value={params.labelText || ""} onChange={(e) => updateField("labelText", e.target.value)} />
                  </ParameterField>
                  <TextFontField id="g-font" params={params} show={Boolean(params.labelText)} onChange={changeParams} />
                  {Boolean(params.labelText) && <ReliefField id="g-relief" params={params} onChange={changeParams} />}
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="g-len" label="Länge">
                      <NumberField id="g-len" min={25} max={140} step={1} unit="mm" value={params.lengthMm ?? 50} onValue={(v) => updateField("lengthMm", v)} />
                    </ParameterField>
                    <ParameterField id="g-wid" label="Breite">
                      <NumberField id="g-wid" min={16} max={80} step={1} unit="mm" value={params.widthMm ?? 26} onValue={(v) => updateField("widthMm", v)} />
                    </ParameterField>
                  </div>
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="g-h" label="Dicke">
                      <NumberField id="g-h" min={2} max={16} step={0.2} unit="mm" value={params.heightMm ?? 5} onValue={(v) => updateField("heightMm", v)} />
                    </ParameterField>
                    <ParameterField id="g-hole" label="Bohrung Ø">
                      <NumberField id="g-hole" min={0} max={16} step={0.5} unit="mm" value={params.holeDiameterMm ?? 6} onValue={(v) => updateField("holeDiameterMm", v)} />
                    </ParameterField>
                  </div>
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="g-c1" label="Grundfarbe">
                      <input id="g-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={params.colorHex || "#2A3B4C"} onChange={(e) => updateField("colorHex", e.target.value)} />
                    </ParameterField>
                    <ParameterField id="g-c2" label="Textfarbe">
                      <input id="g-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={params.accentColorHex || "#E87A3E"} onChange={(e) => updateField("accentColorHex", e.target.value)} />
                    </ParameterField>
                  </div>
                </>
              )}

              {/* Module 2: Labels & Signs */}
              {meta.moduleId === "labels" && (
                <GuestLabelPanel params={params} geometry={preview} base={defaultParams ?? params} onChange={changeParams} />
              )}

              {/* Module 3: Spare Parts */}
              {meta.moduleId === "spare-parts" && (
                <GuestSparePartPanel params={params} base={defaultParams ?? params} onChange={changeParams} />
              )}

              {/* Module 4: Swap Tags & Interlocking Systems (Pilzkopf, Dovetail, Snap-Pin, Magnet) */}
              {meta.moduleId === "swap-tags" && (
                <SwapTagsParameterPanel params={params} onChange={changeParams} />
              )}

              {/* Module 5: Stamp, Craft, Garden, Barista, Pattern Rollers & Door Signs */}
              {meta.moduleId === "stamp-craft" && (
                <StampCraftParameterPanel params={params} onChange={changeParams} />
              )}

              {/* Module 6: Hinge Boxes */}
              {meta.moduleId === "hinge-box" && (
                <HingeBoxParameterPanel params={params} onChange={changeParams} />
              )}

              {/* Module 7: 8-mm Brick Builder */}
              {meta.moduleId === "brick-builder" && (
                <BrickBuilderParameterPanel params={params} geometry={preview as any} onChange={changeParams} />
              )}

              {/* Module 8: 3D Gadgets & Removable Holders (Dice, Chess, Tokens, Whistles, Gyro, Stands) */}
              {meta.moduleId === "gadgets-3d" && (
                <GadgetsParameterPanel params={params} onChange={changeParams} />
              )}

              {/* Chips, pieces, figures, dice and accessories */}
              {meta.moduleId === "tabletop-games" && (
                <GamesParameterPanel params={params} geometry={preview as any} onChange={changeParams} />
              )}

              {meta.moduleId === "keychain-tags" && (
                <KeychainParameterPanel params={params} geometry={preview as any} onChange={changeParams} />
              )}

              {/* Module 9: DIN / ISO-7010 Warning, Prohibition, Mandatory, Rescue & Info Signs */}
              {meta.moduleId === "din-signs" && (
                <DinSignsParameterPanel params={params} geometry={preview as any} onChange={changeParams} />
              )}

              {/* Module 10: Organizer Systems (Gridfinity, IKEA Skådis, Cable Clips, Tags & Drawer Clips) */}
              {meta.moduleId === "organizer-systems" && (
                <OrganizerParameterPanel params={params} geometry={preview as any} onChange={changeParams} />
              )}

              {/* Hinweise; Gründe für eine Sperre stehen oben neben den Knöpfen. */}
              {hints.length > 0 && (
                <ul className="fnx-hint-list" aria-label="Hinweise zum Druck">
                  {hints.map((text) => <li key={text}>{text}</li>)}
                </ul>
              )}
            </div>
            </ViewOnly>
          </Card>
        </aside>

        <section
          className={viewportPinned ? "is-pinned-mobile" : undefined}
          style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12, alignContent: "start", gridAutoRows: "max-content" }}
        >
          {isMember ? (
            <Viewport3D
              parts={preview?.parts || []}
              svgTopView={preview?.svgTopView}
              title={meta.title}
              pinned={viewportPinned}
              onTogglePin={() => setViewportPinned((v) => !v)}
            />
          ) : (
            <SpinView
              title={meta.title}
              stillUrl={`${pictures}/thumbnail.png?size=lg&v=${meta.pictureKey}`}
              stripUrl={(strip) => `${pictures}/spin/${strip}?v=${meta.pictureKey}`}
            />
          )}
          {!viewportPinned && qualityCard}
        </section>
        {viewportPinned && <div>{qualityCard}</div>}
      </div>
    </div>
    </HistoryProvider>
  );
}
