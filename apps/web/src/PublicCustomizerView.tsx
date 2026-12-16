import React from "react";
import { Badge, Button, Card, ParameterField, Viewport3D } from "@funkonext/ui";
import { apiRequest } from "./api.js";
import { DownloadIcon } from "./Icons.js";
import { SwapTagsParameterPanel } from "./SwapTagsStudioView.js";
import { GadgetsParameterPanel } from "./GadgetsStudioView.js";
import { DinSignsParameterPanel, OrganizerParameterPanel } from "./DinAndOrganizerStudioViews.js";
import {
  BrickBuilderParameterPanel,
  HingeBoxParameterPanel,
  QualityGateBanner,
  StampCraftParameterPanel,
} from "./ExpansionStudioViews.js";

/**
 * Lazy-loaded free Guest & Member Public Collection Customizer (/collections/:slug).
 * Allows editing parameters + downloading STL/3MF directly without an account.
 * Changes are stateless & temporary unless saved to a member account.
 */
export function PublicCustomizerView({
  slug,
  isMember,
  onSaveToAccount,
  onClose,
}: {
  slug: string;
  isMember: boolean;
  onSaveToAccount: () => void;
  onClose: () => void;
}) {
  const [meta, setMeta] = React.useState<{ title: string; moduleId: string; moduleVersion: string } | null>(null);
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
  const [viewportPinned, setViewportPinned] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    setError("");
    apiRequest(`/public/collections/${encodeURIComponent(slug)}/customizer`)
      .then((res) => {
        const c = res.customizer;
        setMeta({ title: c.title, moduleId: c.moduleId, moduleVersion: c.moduleVersion });
        setParams(structuredClone(c.parameters));
        setDefaultParams(structuredClone(c.parameters));
      })
      .catch((err: any) => setError(err.message));
  }, [slug]);

  const runPreview = React.useCallback(
    async (nextParams: Record<string, any>) => {
      setBusy(true);
      setError("");
      try {
        const res = await apiRequest(`/public/collections/${encodeURIComponent(slug)}/preview`, {
          method: "POST",
          body: JSON.stringify({ parameters: nextParams }),
        });
        setPreview({
          parts: res.parts || [],
          svgTopView: res.svgTopView,
          issues: res.issues || [],
          status: res.status || "succeeded",
          metadata: res.metadata,
        });
      } catch (err: any) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    },
    [slug]
  );

  React.useEffect(() => {
    if (!params) return;
    const t = setTimeout(() => {
      runPreview(params);
    }, 180);
    return () => clearTimeout(t);
  }, [params, runPreview]);

  const downloadFormat = async (format: "stl" | "3mf") => {
    if (!params) return;
    setExporting(format);
    setError("");
    try {
      const res = await fetch(`/api/v1/public/collections/${encodeURIComponent(slug)}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, parameters: params }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
        throw new Error(errJson.message || "Export fehlgeschlagen.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setExporting(null);
    }
  };

  if (error && !params) {
    return (
      <Card>
        <p role="alert">{error}</p>
        <Button size="sm" onClick={onClose}>Schließen</Button>
      </Card>
    );
  }
  if (!meta || !params) {
    return <Card>Kostenloser Live-Editor wird geladen …</Card>;
  }

  const updateField = (key: string, val: unknown) => {
    setParams((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const updateNested = (path: string[], val: unknown) => {
    setParams((prev) => {
      if (!prev) return prev;
      const clone = structuredClone(prev);
      let cur: any = clone;
      for (let i = 0; i < path.length - 1; i++) {
        cur = cur[path[i]!];
        if (!cur) return prev;
      }
      cur[path[path.length - 1]!] = val;
      return clone;
    });
  };

  const parseNum = (raw: string, fallback: number) => {
    const n = Number(raw.replace(",", "."));
    return Number.isFinite(n) ? n : fallback;
  };

  const blockers = (preview?.issues || []).filter((i) => i.severity === "error" || i.severity === "blocker");

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="fnx-editor-bar">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Button size="sm" onClick={onClose}>← Übersicht</Button>
          <strong className="fnx-editor-bar-title">{meta.title}</strong>
          <span className="fnx-editor-bar-badge">
            <Badge tone="ok">{isMember ? "Live-Anpassung" : "Kostenloser Gast-Editor"}</Badge>
          </span>
          {busy && <Badge tone="warn">Berechne …</Badge>}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <Button size="sm" disabled={Boolean(exporting) || blockers.length > 0} onClick={() => downloadFormat("stl")}>
            <DownloadIcon size={14} />
            <span>{exporting === "stl" ? "STL …" : "STL"}</span>
          </Button>
          <Button size="sm" variant="primary" disabled={Boolean(exporting) || blockers.length > 0} onClick={() => downloadFormat("3mf")}>
            <DownloadIcon size={14} />
            <span>{exporting === "3mf" ? "3MF …" : "3MF"}</span>
          </Button>
          <Button size="sm" onClick={onSaveToAccount}>
            {isMember ? "Speichern" : "Konto / Speichern"}
          </Button>
        </div>
      </div>

      {!isMember && (
        <div
          style={{
            padding: "8px 12px",
            borderRadius: 10,
            background: "var(--fnx-accent-soft)",
            border: "1px solid rgba(249, 115, 22, 0.35)",
            fontSize: 12.5,
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
          }}
        >
          <span>
            <span className="fnx-guest-banner-long">
              <strong>Gast-Modus (100 % kostenlos):</strong> Du kannst diese Kollektionsvorlage frei anpassen und direkt als STL/3MF herunterladen. Ohne Konto gehen Änderungen beim Schließen verloren; Share-Codes &amp; eigene Projekte sind für registrierte Nutzer.
            </span>
            <span className="fnx-guest-banner-short">
              <strong>Gast-Modus:</strong> Kostenlos anpassen &amp; STL/3MF laden ·{" "}
              <button
                type="button"
                onClick={onSaveToAccount}
                style={{ border: 0, background: "transparent", color: "var(--fnx-accent)", fontWeight: 700, padding: 0, cursor: "pointer", textDecoration: "underline", font: "inherit" }}
              >
                Konto zum Speichern
              </button>
            </span>
          </span>
          <span className="fnx-guest-banner-long">
            <Button size="sm" variant="primary" onClick={onSaveToAccount}>Kostenlos registrieren</Button>
          </span>
        </div>
      )}

      {error && <Card role="alert">{error}</Card>}

      <div className="fnx-editor-shell fnx-editor-shell--two-col">
        <aside>
          <Card>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>Parameter anpassen</h2>
              {defaultParams && (
                <Button size="sm" onClick={() => setParams(structuredClone(defaultParams))}>Zurücksetzen</Button>
              )}
            </div>

            <div style={{ display: "grid", gap: 12 }}>
              {/* Module 1: Reference Coupon / Keychain Tag */}
              {meta.moduleId === "core-reference-coupon" && (
                <>
                  <ParameterField id="g-text" label="Prägetext">
                    <input id="g-text" className="fnx-input" maxLength={24} value={params.labelText || ""} onChange={(e) => updateField("labelText", e.target.value)} />
                  </ParameterField>
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="g-len" label="Länge (mm)">
                      <input id="g-len" type="number" step="1" min="25" max="140" className="fnx-input fnx-tabular" value={params.lengthMm ?? 50} onChange={(e) => updateField("lengthMm", parseNum(e.target.value, 50))} />
                    </ParameterField>
                    <ParameterField id="g-wid" label="Breite (mm)">
                      <input id="g-wid" type="number" step="1" min="16" max="80" className="fnx-input fnx-tabular" value={params.widthMm ?? 26} onChange={(e) => updateField("widthMm", parseNum(e.target.value, 26))} />
                    </ParameterField>
                  </div>
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="g-h" label="Dicke (mm)">
                      <input id="g-h" type="number" step="0.2" min="2" max="16" className="fnx-input fnx-tabular" value={params.heightMm ?? 5} onChange={(e) => updateField("heightMm", parseNum(e.target.value, 5))} />
                    </ParameterField>
                    <ParameterField id="g-hole" label="Bohrung Ø (mm)">
                      <input id="g-hole" type="number" step="0.5" min="0" max="16" className="fnx-input fnx-tabular" value={params.holeDiameterMm ?? 6} onChange={(e) => updateField("holeDiameterMm", parseNum(e.target.value, 6))} />
                    </ParameterField>
                  </div>
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="g-c1" label="Grundfarbe">
                      <input id="g-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={params.baseColorHex || "#2A3B4C"} onChange={(e) => updateField("baseColorHex", e.target.value)} />
                    </ParameterField>
                    <ParameterField id="g-c2" label="Textfarbe">
                      <input id="g-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={params.accentColorHex || "#E87A3E"} onChange={(e) => updateField("accentColorHex", e.target.value)} />
                    </ParameterField>
                  </div>
                </>
              )}

              {/* Module 2: Labels & Signs */}
              {meta.moduleId === "labels" && (
                <>
                  {Array.isArray(params.textBlocks) && params.textBlocks[0] && (
                    <ParameterField id="gl-text" label="Beschriftungstext">
                      <input
                        id="gl-text"
                        className="fnx-input"
                        maxLength={40}
                        value={params.textBlocks[0].text || ""}
                        onChange={(e) => updateNested(["textBlocks", "0", "text"], e.target.value)}
                      />
                    </ParameterField>
                  )}
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="gl-w" label="Breite (mm)">
                      <input id="gl-w" type="number" step="1" min="20" max="260" className="fnx-input fnx-tabular" value={params.plate?.widthMm ?? 80} onChange={(e) => updateNested(["plate", "widthMm"], parseNum(e.target.value, 80))} />
                    </ParameterField>
                    <ParameterField id="gl-h" label="Höhe (mm)">
                      <input id="gl-h" type="number" step="1" min="12" max="180" className="fnx-input fnx-tabular" value={params.plate?.heightMm ?? 28} onChange={(e) => updateNested(["plate", "heightMm"], parseNum(e.target.value, 28))} />
                    </ParameterField>
                  </div>
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="gl-t" label="Basisdicke (mm)">
                      <input id="gl-t" type="number" step="0.2" min="1.2" max="12" className="fnx-input fnx-tabular" value={params.plate?.thicknessMm ?? 2.4} onChange={(e) => updateNested(["plate", "thicknessMm"], parseNum(e.target.value, 2.4))} />
                    </ParameterField>
                    <ParameterField id="gl-r" label="Eckenradius (mm)">
                      <input id="gl-r" type="number" step="0.5" min="0" max="30" className="fnx-input fnx-tabular" value={params.plate?.cornerRadiusMm ?? 3} onChange={(e) => updateNested(["plate", "cornerRadiusMm"], parseNum(e.target.value, 3))} />
                    </ParameterField>
                  </div>
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="gl-c1" label="Schildfarbe">
                      <input id="gl-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.baseHex || "#243447"} onChange={(e) => updateNested(["materials", "baseHex"], e.target.value)} />
                    </ParameterField>
                    <ParameterField id="gl-c2" label="Schriftfarbe">
                      <input id="gl-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.markingHex || "#F8FAFC"} onChange={(e) => updateNested(["materials", "markingHex"], e.target.value)} />
                    </ParameterField>
                  </div>
                </>
              )}

              {/* Module 3: Spare Parts */}
              {meta.moduleId === "spare-parts" && (
                <>
                  {params.measurement?.outerDiameterMm !== undefined && (
                    <ParameterField id="gs-od" label="Gemessener Außen-Ø (mm)">
                      <input id="gs-od" type="number" step="0.1" min="4" max="120" className="fnx-input fnx-tabular" value={params.measurement.outerDiameterMm} onChange={(e) => updateNested(["measurement", "outerDiameterMm"], parseNum(e.target.value, 12))} />
                    </ParameterField>
                  )}
                  {params.measurement?.openingDiameterMm !== undefined && (
                    <ParameterField id="gs-id" label="Gemessener Öffnungs-Ø (mm)">
                      <input id="gs-id" type="number" step="0.1" min="4" max="120" className="fnx-input fnx-tabular" value={params.measurement.openingDiameterMm} onChange={(e) => updateNested(["measurement", "openingDiameterMm"], parseNum(e.target.value, 12))} />
                    </ParameterField>
                  )}
                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="gs-clr" label="Passungsspiel (mm)">
                      <input id="gs-clr" type="number" step="0.05" min="-0.5" max="2" className="fnx-input fnx-tabular" value={params.fit?.clearanceMm ?? 0.3} onChange={(e) => updateNested(["fit", "clearanceMm"], parseNum(e.target.value, 0.3))} />
                    </ParameterField>
                    <ParameterField id="gs-wall" label="Wandstärke (mm)">
                      <input id="gs-wall" type="number" step="0.2" min="1.2" max="12" className="fnx-input fnx-tabular" value={params.design?.wallThicknessMm ?? 2.4} onChange={(e) => updateNested(["design", "wallThicknessMm"], parseNum(e.target.value, 2.4))} />
                    </ParameterField>
                  </div>
                  <ParameterField id="gs-c1" label="Filamentfarbe">
                    <input id="gs-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.primaryHex || "#334155"} onChange={(e) => updateNested(["materials", "primaryHex"], e.target.value)} />
                  </ParameterField>
                </>
              )}

              {/* Module 4: Swap Tags & Interlocking Systems (Pilzkopf, Dovetail, Snap-Pin, Magnet) */}
              {meta.moduleId === "swap-tags" && (
                <SwapTagsParameterPanel params={params} onChange={(next) => setParams(next)} />
              )}

              {/* Module 5: Stamp, Craft, Garden, Barista, Pattern Rollers & Door Signs */}
              {meta.moduleId === "stamp-craft" && (
                <StampCraftParameterPanel params={params} onChange={(next) => setParams(next)} />
              )}

              {/* Module 6: Hinge Boxes */}
              {meta.moduleId === "hinge-box" && (
                <HingeBoxParameterPanel params={params} onChange={(next) => setParams(next)} />
              )}

              {/* Module 7: 8-mm Brick Builder */}
              {meta.moduleId === "brick-builder" && (
                <BrickBuilderParameterPanel params={params} geometry={preview as any} onChange={(next) => setParams(next)} />
              )}

              {/* Module 8: 3D Gadgets & Removable Holders (Dice, Chess, Tokens, Whistles, Gyro, Stands) */}
              {meta.moduleId === "gadgets-3d" && (
                <GadgetsParameterPanel params={params} onChange={(next) => setParams(next)} />
              )}

              {/* Module 9: DIN / ISO-7010 Warning, Prohibition, Mandatory, Rescue & Info Signs */}
              {meta.moduleId === "din-signs" && (
                <DinSignsParameterPanel params={params} geometry={preview as any} onChange={(next) => setParams(next)} />
              )}

              {/* Module 10: Organizer Systems (Gridfinity, IKEA Skådis, Cable Clips, Tags & Drawer Clips) */}
              {meta.moduleId === "organizer-systems" && (
                <OrganizerParameterPanel params={params} onChange={(next) => setParams(next)} />
              )}

              {/* Validation summary */}
              {preview && preview.issues.length > 0 && (
                <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
                  {preview.issues.map((iss, idx) => (
                    <Badge key={idx} tone={iss.severity === "error" || iss.severity === "blocker" ? "error" : "warn"}>
                      {iss.message}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </aside>

        <section
          className={viewportPinned ? "is-pinned-mobile" : undefined}
          style={{ display: "grid", gap: 12, alignContent: "start" }}
        >
          <Viewport3D
            parts={preview?.parts || []}
            svgTopView={preview?.svgTopView}
            title={meta.title}
            pinned={viewportPinned}
            onTogglePin={() => setViewportPinned((v) => !v)}
          />
          {!viewportPinned && <QualityGateBanner geometry={preview as any} filePrefix={slug} />}
        </section>
      </div>
    </div>
  );
}
