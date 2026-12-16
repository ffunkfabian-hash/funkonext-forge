import React from "react";
import type { GeometryResult, LocaleCode } from "@funkonext/contracts";
import { Badge, Button, Card, DataTable, DimensionInput, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

/**
 * Authenticated entry route `/app/create/labels` — lets members pick one of the 7 curated
 * parametric starter templates or start a fresh sign project (Section 18 & 25).
 */
export function LabelsCreateView({
  onCreated,
  onBack,
}: {
  onCreated: (projectId: string) => void;
  onBack: () => void;
}) {
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    apiRequest("/labels/templates")
      .then((r) => setTemplates(r.items || []))
      .catch((e) => setError(e.message));
  }, []);

  const startFromTemplate = async (tpl: any) => {
    setBusyId(tpl.templateId);
    setError("");
    try {
      const created = await apiRequest("/projects", {
        method: "POST",
        body: JSON.stringify({
          title: tpl.title,
          moduleId: "labels",
          moduleVersion: "1.0.0",
          parameters: tpl.parameters,
        }),
      });
      onCreated(created.projectId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <Button size="sm" onClick={onBack}>← Zurück zu Projekten</Button>
          <h1 style={{ margin: "8px 0 4px" }}>Beschriftungen &amp; Schilder erstellen</h1>
          <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
            Wähle eine der 7 kuratierten Startvorlagen (flach, Einsteckschild, Tischschild, Anhängeschild, QR oder Schablone). Alle Maße in mm.
          </p>
        </div>
      </div>

      {error && <Card role="alert">{error}</Card>}

      <div className="fnx-grid fnx-grid-3">
        {templates.map((tpl) => {
          const baseHex = tpl.parameters.materials?.baseHex || "#243447";
          const markHex = tpl.parameters.materials?.markingHex || "#F8FAFC";
          const txt = (String(tpl.parameters.textBlocks?.[0]?.text || tpl.parameters.family).split("\n")[0] ?? "").slice(0, 16);
          const hasQr = (tpl.parameters.qrBlocks?.length || 0) > 0;
          const isStencil = tpl.parameters.family === "stencil";
          return (
            <Card key={tpl.templateId} className="fnx-card--interactive">
              <div style={{ display: "grid", gap: 10 }}>
                <div className="fnx-preview-box" style={{ minHeight: 156 }}>
                  <svg viewBox="0 0 240 120" width="240" height="120" role="img" aria-label={`Vorschau ${tpl.title}`}>
                    <rect x="18" y="22" width="204" height="76" rx="10" fill={baseHex} stroke="#64748b" strokeWidth="2" />
                    {tpl.parameters.mounting?.kind === "screw" && (
                      <>
                        <circle cx="34" cy="60" r="6" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.5" />
                        <circle cx="206" cy="60" r="6" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.5" />
                      </>
                    )}
                    {tpl.parameters.mounting?.kind === "hanging" && (
                      <circle cx="38" cy="60" r="7" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.5" />
                    )}
                    {hasQr && (
                      <g transform="translate(34,34)">
                        <rect width="52" height="52" rx="4" fill="#ffffff" />
                        <rect x="6" y="6" width="14" height="14" fill="#0f172a" />
                        <rect x="32" y="6" width="14" height="14" fill="#0f172a" />
                        <rect x="6" y="32" width="14" height="14" fill="#0f172a" />
                        <rect x="26" y="26" width="10" height="10" fill="#0f172a" />
                        <rect x="38" y="38" width="8" height="8" fill="#0f172a" />
                      </g>
                    )}
                    <text
                      x={hasQr ? "148" : "120"}
                      y="66"
                      textAnchor="middle"
                      fill={isStencil ? "#e2e8f0" : markHex}
                      fontFamily="sans-serif"
                      fontSize={hasQr ? "14" : "18"}
                      fontWeight="800"
                      letterSpacing={isStencil ? "4" : "0.5"}
                    >
                      {txt}
                    </text>
                  </svg>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <Badge>{tpl.category}</Badge>
                  <span className="fnx-tabular" style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>
                    {tpl.parameters.size.widthMm} × {tpl.parameters.size.heightMm} × {tpl.parameters.size.thicknessMm} mm
                  </span>
                </div>
                <h3 style={{ margin: 0 }}>{tpl.title}</h3>
                <p style={{ margin: 0, fontSize: 14, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
                <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Einsatz: {tpl.useCase}</div>
                <div>
                  <Button
                    variant="primary"
                    disabled={busyId === tpl.templateId}
                    onClick={() => startFromTemplate(tpl)}
                  >
                    {busyId === tpl.templateId ? "Wird angelegt …" : "Mit dieser Vorlage starten →"}
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Shared parameter panel for `moduleId === "labels"` rendered inside the common `EditorShell`.
 * Simple and Advanced modes always mutate the exact same parameter object (no hidden state reset — Abnahme #20).
 */
export function LabelsParameterPanel({
  params,
  locale,
  advancedMode,
  geometry,
  onChange,
}: {
  params: any;
  locale: LocaleCode;
  advancedMode: boolean;
  geometry: GeometryResult | null;
  onChange: (next: any) => void;
}) {
  const [fonts, setFonts] = React.useState<any[]>([]);
  const [svgReport, setSvgReport] = React.useState<any>(null);
  const [uploadStatus, setUploadStatus] = React.useState("");
  const [svgRightsConfirmed, setSvgRightsConfirmed] = React.useState(false);

  React.useEffect(() => {
    apiRequest("/labels/fonts")
      .then((r) => setFonts(r.items || []))
      .catch(() => {});
  }, []);

  const patch = (updater: (draft: any) => void) => {
    const next = JSON.parse(JSON.stringify(params));
    updater(next);
    onChange(next);
  };

  const handleFamilyChange = (family: string) => {
    patch((d) => {
      d.family = family;
      if (family === "stencil") {
        d.marking = { mode: "through_cut" };
        d.layout.border = null;
        d.stencil = d.stencil || { bridgeWidthMm: 1.4, automaticBridges: true, manualBridges: [] };
        if (d.mounting.kind !== "none" && d.mounting.kind !== "screw") d.mounting = { kind: "none" };
      } else {
        d.stencil = null;
        if (d.marking.mode === "through_cut") d.marking = { mode: "raised", heightMm: 0.6 };
        if (family === "insert_sign") {
          d.outline = d.outline.kind === "rectangle" || d.outline.kind === "rounded_rectangle" ? d.outline : { kind: "rounded_rectangle", cornerRadiusMm: 2 };
          d.mounting = { kind: "insert_holder", clearanceNormalMm: 0.2, railOverlapMm: 3.0, wallMm: 2.0, backThicknessMm: 2.0 };
        } else if (family === "desk_sign") {
          d.mounting = { kind: "stand", angleDeg: 75, baseDepthMm: 32, baseThicknessMm: 4.0, slotDepthMm: 9.0, clearanceNormalMm: 0.2, wallMm: 3.0 };
        } else if (family === "hanging_sign") {
          d.mounting = { kind: "hanging", holes: [{ xMm: -(d.size.widthMm / 2 - 6), yMm: 0, diameterMm: 4.5 }] };
        } else if (family === "flat_sign" && !["none", "adhesive", "screw", "magnet"].includes(d.mounting.kind)) {
          d.mounting = { kind: "adhesive" };
        }
      }
    });
  };

  const handleOutlineChange = (kind: string) => {
    patch((d) => {
      if (kind === "rectangle") d.outline = { kind: "rectangle" };
      else if (kind === "rounded_rectangle") d.outline = { kind: "rounded_rectangle", cornerRadiusMm: 3 };
      else if (kind === "circle") {
        d.outline = { kind: "circle" };
        d.size.heightMm = d.size.widthMm;
      } else if (kind === "ellipse") d.outline = { kind: "ellipse" };
      else if (kind === "hexagon") {
        d.outline = { kind: "hexagon" };
        d.size.heightMm = Number((d.size.widthMm * (Math.sqrt(3) / 2)).toFixed(2));
      }
    });
  };

  const handleMarkingModeChange = (mode: string) => {
    patch((d) => {
      if (mode === "raised") d.marking = { mode: "raised", heightMm: 0.6 };
      else if (mode === "engraved") d.marking = { mode: "engraved", depthMm: 0.6 };
      else if (mode === "flush_inlay") d.marking = { mode: "flush_inlay", depthMm: 0.8, clearanceNormalMm: 0.15 };
      else if (mode === "through_cut") d.marking = { mode: "through_cut" };
    });
  };

  const handleSvgUpload = async (file: File, target: "logo" | "outline") => {
    if (!svgRightsConfirmed) {
      setUploadStatus("Bitte bestätige zuerst per Checkbox deine Rechte an der SVG-Datei.");
      return;
    }
    setUploadStatus("SVG wird geprüft & hochgeladen …");
    try {
      const form = new FormData();
      form.append("rightsConfirmed", "true");
      form.append("file", file);
      const uploaded = await apiRequest("/assets", {
        method: "POST",
        headers: { "X-Rights-Confirmed": "true" },
        body: form,
      });
      const repRes = await apiRequest("/labels/svg-report", {
        method: "POST",
        body: JSON.stringify({ assetId: uploaded.assetId }),
      });
      setSvgReport(repRes.report);
      if (repRes.report?.ok) {
        patch((d) => {
          if (target === "outline") {
            d.outline = { kind: "custom_svg", assetId: uploaded.assetId };
          } else {
            d.logoBlocks.push({
              id: `logo-${d.logoBlocks.length + 1}`,
              assetId: uploaded.assetId,
              frame: { xMm: 0, yMm: 0, widthMm: Math.min(20, d.size.widthMm * 0.3), heightMm: Math.min(20, d.size.heightMm * 0.6), rotationDeg: 0 },
            });
          }
        });
        const noticeText =
          Array.isArray(uploaded.safetyNotices) && uploaded.safetyNotices.length > 0
            ? ` · Hinweis: ${uploaded.safetyNotices.map((n: any) => n.messageKey || n.message || "").join(" ")}`
            : "";
        setUploadStatus(`SVG übernommen (${uploaded.originalFilename}).${noticeText}`);
      } else {
        setUploadStatus("SVG abgelehnt — Details im Importbericht.");
      }
    } catch (err: any) {
      setUploadStatus(`Upload fehlgeschlagen: ${err.message}`);
    }
  };

  const qrChecks = (geometry?.metadata?.qrChecks as Array<any> | undefined) ?? [];

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>1. Schildfamilie &amp; Maße (mm)</h2>

      <ParameterField id="lbl-family" label="Schildfamilie">
        <select id="lbl-family" className="fnx-select" value={params.family} onChange={(e) => handleFamilyChange(e.target.value)}>
          <option value="flat_sign">Flaches Schild</option>
          <option value="insert_sign">Einsteckschild + Einschubhalter</option>
          <option value="desk_sign">Tischschild + geneigter Ständer</option>
          <option value="hanging_sign">Anhängeschild</option>
          <option value="stencil">Schablone (durchbrochen mit Stegen)</option>
        </select>
      </ParameterField>

      <ParameterField id="lbl-outline" label="Außenkontur">
        <select id="lbl-outline" className="fnx-select" value={params.outline.kind} onChange={(e) => handleOutlineChange(e.target.value)}>
          <option value="rectangle">Rechteck</option>
          <option value="rounded_rectangle">Abgerundetes Rechteck</option>
          {params.family !== "insert_sign" && <option value="circle">Kreis</option>}
          {params.family !== "insert_sign" && <option value="ellipse">Ellipse</option>}
          {params.family !== "insert_sign" && <option value="hexagon">Sechseck (flach oben/unten)</option>}
          {params.outline.kind === "custom_svg" && <option value="custom_svg">Eigene SVG-Kontur</option>}
        </select>
      </ParameterField>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <DimensionInput
          id="lbl-w"
          label="Breite"
          fieldPath="/parameters/size/widthMm"
          valueMm={params.size.widthMm}
          locale={locale}
          min={15}
          max={300}
          onChangeMm={(v) =>
            patch((d) => {
              d.size.widthMm = v;
              if (d.outline.kind === "circle") d.size.heightMm = v;
              if (d.outline.kind === "hexagon") d.size.heightMm = Number((v * (Math.sqrt(3) / 2)).toFixed(2));
            })
          }
        />
        <DimensionInput
          id="lbl-h"
          label="Höhe"
          fieldPath="/parameters/size/heightMm"
          valueMm={params.size.heightMm}
          locale={locale}
          min={12}
          max={300}
          onChangeMm={(v) =>
            patch((d) => {
              d.size.heightMm = v;
              if (d.outline.kind === "circle") d.size.widthMm = v;
            })
          }
        />
      </div>

      <DimensionInput
        id="lbl-t"
        label="Plattendicke"
        fieldPath="/parameters/size/thicknessMm"
        valueMm={params.size.thicknessMm}
        locale={locale}
        min={0.8}
        max={25}
        step={0.2}
        onChangeMm={(v) => patch((d) => { d.size.thicknessMm = v; })}
      />

      {params.outline.kind === "rounded_rectangle" && (
        <DimensionInput
          id="lbl-cr"
          label="Eckradius"
          fieldPath="/parameters/outline/cornerRadiusMm"
          valueMm={params.outline.cornerRadiusMm}
          locale={locale}
          min={0}
          max={50}
          step={0.5}
          onChangeMm={(v) => patch((d) => { d.outline.cornerRadiusMm = v; })}
        />
      )}

      <hr style={{ border: 0, borderTop: "1px solid var(--fnx-border)", margin: "4px 0" }} />
      <h2 style={{ margin: 0, fontSize: 16 }}>2. Beschriftungsart</h2>

      {params.family !== "stencil" && (
        <ParameterField id="lbl-mode" label="Verfahren">
          <select id="lbl-mode" className="fnx-select" value={params.marking.mode} onChange={(e) => handleMarkingModeChange(e.target.value)}>
            <option value="raised">Erhabene Schrift (Mehrfarb-Körper)</option>
            <option value="engraved">Vertiefte Gravur</option>
            <option value="flush_inlay">Bündige Einlage (Normal-Konturspiel)</option>
          </select>
        </ParameterField>
      )}

      {params.marking.mode === "raised" && (
        <DimensionInput
          id="lbl-mh"
          label="Schrifthöhe (erhaben)"
          fieldPath="/parameters/marking/heightMm"
          valueMm={params.marking.heightMm}
          locale={locale}
          min={0.2}
          max={5}
          step={0.1}
          onChangeMm={(v) => patch((d) => { d.marking.heightMm = v; })}
        />
      )}

      {(params.marking.mode === "engraved" || params.marking.mode === "flush_inlay") && (
        <DimensionInput
          id="lbl-md"
          label="Gravur- / Einlagentiefe"
          fieldPath="/parameters/marking/depthMm"
          valueMm={params.marking.depthMm}
          locale={locale}
          min={0.2}
          max={10}
          step={0.1}
          onChangeMm={(v) => patch((d) => { d.marking.depthMm = v; })}
        />
      )}

      {params.marking.mode === "flush_inlay" && (
        <div>
          <DimensionInput
            id="lbl-mc"
            label="Konturspiel pro Seite (normal_offset)"
            fieldPath="/parameters/marking/clearanceNormalMm"
            valueMm={params.marking.clearanceNormalMm}
            locale={locale}
            min={0}
            max={1.5}
            step={0.05}
            onChangeMm={(v) => patch((d) => { d.marking.clearanceNormalMm = v; })}
          />
          <div style={{ fontSize: 12, color: "var(--fnx-text-muted)", marginTop: 4 }} className="fnx-tabular">
            Gesamtspiel über die Breite: {(params.marking.clearanceNormalMm * 2).toFixed(2)} mm
          </div>
        </div>
      )}

      {params.family === "stencil" && params.stencil && (
        <div style={{ display: "grid", gap: 8 }}>
          <DimensionInput
            id="lbl-bw"
            label="Stegbreite (Schablone)"
            fieldPath="/parameters/stencil/bridgeWidthMm"
            valueMm={params.stencil.bridgeWidthMm}
            locale={locale}
            min={0.6}
            max={10}
            step={0.2}
            onChangeMm={(v) => patch((d) => { d.stencil.bridgeWidthMm = v; })}
          />
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
            <input
              type="checkbox"
              checked={params.stencil.automaticBridges}
              onChange={(e) => patch((d) => { d.stencil.automaticBridges = e.target.checked; })}
            />
            <span>Automatische Stege für Inneninseln (z. B. A, B, O)</span>
          </label>
        </div>
      )}

      <hr style={{ border: 0, borderTop: "1px solid var(--fnx-border)", margin: "4px 0" }} />
      <h2 style={{ margin: 0, fontSize: 16 }}>3. Textblöcke ({params.textBlocks.length})</h2>

      {params.textBlocks.map((tb: any, idx: number) => (
        <div key={tb.id} style={{ padding: 10, border: "1px solid var(--fnx-border)", borderRadius: 10, display: "grid", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>Text #{idx + 1} ({tb.id})</strong>
            {params.textBlocks.length > 1 && (
              <Button size="sm" onClick={() => patch((d) => { d.textBlocks.splice(idx, 1); })}>Entfernen</Button>
            )}
          </div>
          <ParameterField id={`tb-txt-${idx}`} label="Inhalt (Umlaute & Mehrzeilig)">
            <textarea
              id={`tb-txt-${idx}`}
              className="fnx-input"
              rows={2}
              value={tb.text}
              onChange={(e) => patch((d) => { d.textBlocks[idx].text = e.target.value; })}
            />
          </ParameterField>
          <ParameterField id={`tb-font-${idx}`} label="Kuratierte Druckschrift">
            <select
              id={`tb-font-${idx}`}
              className="fnx-select"
              value={tb.fontAssetId}
              onChange={(e) => patch((d) => { d.textBlocks[idx].fontAssetId = e.target.value; })}
            >
              {(fonts.length ? fonts : [{ fontAssetId: "font-dejavu-sans-bold", family: "DejaVu Sans", style: "Bold" }]).map((f) => (
                <option key={f.fontAssetId} value={f.fontAssetId}>
                  {f.family} {f.style}
                </option>
              ))}
            </select>
          </ParameterField>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <DimensionInput
              id={`tb-sz-${idx}`}
              label="Schriftgröße"
              fieldPath={`/parameters/textBlocks/${idx}/fontSizeMm`}
              valueMm={tb.fontSizeMm}
              locale={locale}
              min={3}
              max={60}
              step={0.5}
              onChangeMm={(v) => patch((d) => { d.textBlocks[idx].fontSizeMm = v; })}
            />
            <ParameterField id={`tb-fit-${idx}`} label="Anpassung">
              <select
                id={`tb-fit-${idx}`}
                className="fnx-select"
                value={tb.fitMode}
                onChange={(e) =>
                  patch((d) => {
                    d.textBlocks[idx].fitMode = e.target.value;
                    d.textBlocks[idx].minFontSizeMm = e.target.value === "shrink_to_fit" ? Math.min(5, d.textBlocks[idx].fontSizeMm) : null;
                  })
                }
              >
                <option value="shrink_to_fit">Automatisch verkleinern</option>
                <option value="fixed">Fest</option>
              </select>
            </ParameterField>
          </div>

          {advancedMode && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <DimensionInput id={`tb-x-${idx}`} label="X-Position" fieldPath={`/parameters/textBlocks/${idx}/frame/xMm`} valueMm={tb.frame.xMm} locale={locale} min={-150} max={150} onChangeMm={(v) => patch((d) => { d.textBlocks[idx].frame.xMm = v; })} />
              <DimensionInput id={`tb-y-${idx}`} label="Y-Position" fieldPath={`/parameters/textBlocks/${idx}/frame/yMm`} valueMm={tb.frame.yMm} locale={locale} min={-150} max={150} onChangeMm={(v) => patch((d) => { d.textBlocks[idx].frame.yMm = v; })} />
              <DimensionInput id={`tb-fw-${idx}`} label="Rahmenbreite" fieldPath={`/parameters/textBlocks/${idx}/frame/widthMm`} valueMm={tb.frame.widthMm} locale={locale} min={5} max={300} onChangeMm={(v) => patch((d) => { d.textBlocks[idx].frame.widthMm = v; })} />
              <DimensionInput id={`tb-fh-${idx}`} label="Rahmenhöhe" fieldPath={`/parameters/textBlocks/${idx}/frame/heightMm`} valueMm={tb.frame.heightMm} locale={locale} min={4} max={300} onChangeMm={(v) => patch((d) => { d.textBlocks[idx].frame.heightMm = v; })} />
            </div>
          )}
        </div>
      ))}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button
          size="sm"
          onClick={() =>
            patch((d) => {
              d.textBlocks.push({
                id: `text-${d.textBlocks.length + 1}`,
                text: "NEUER TEXT",
                fontAssetId: "font-dejavu-sans-bold",
                fontSizeMm: 7,
                letterSpacingMm: 0.1,
                lineHeightFactor: 1.2,
                horizontalAlign: "center",
                verticalAlign: "center",
                wrapMode: "explicit",
                fitMode: "shrink_to_fit",
                minFontSizeMm: 4.5,
                languageTag: "de",
                direction: "ltr",
                frame: { xMm: 0, yMm: 0, widthMm: Math.max(20, d.size.widthMm - 20), heightMm: 12, rotationDeg: 0 },
              });
            })
          }
        >
          + Textblock
        </Button>
        {(params.marking.mode === "raised" || params.marking.mode === "flush_inlay") && (
          <Button
            size="sm"
            onClick={() =>
              patch((d) => {
                d.qrBlocks.push({
                  id: `qr-${d.qrBlocks.length + 1}`,
                  payloadKind: "https_url",
                  payload: "https://funkonext.example",
                  errorCorrection: "M",
                  frame: { xMm: 0, yMm: 0, widthMm: Math.min(30, d.size.heightMm - 6), heightMm: Math.min(30, d.size.heightMm - 6), rotationDeg: 0 },
                });
              })
            }
          >
            + QR-Code
          </Button>
        )}
      </div>

      {/* QR BLOCKS */}
      {params.qrBlocks.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>QR-Codes ({params.qrBlocks.length})</h3>
          {params.qrBlocks.map((qb: any, idx: number) => {
            const chk = qrChecks.find((c) => c.id === qb.id);
            return (
              <div key={qb.id} style={{ padding: 10, border: "1px solid var(--fnx-border)", borderRadius: 10, display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>QR #{idx + 1} ({qb.id})</strong>
                  <Button size="sm" onClick={() => patch((d) => { d.qrBlocks.splice(idx, 1); })}>Entfernen</Button>
                </div>
                <ParameterField id={`qr-p-${idx}`} label="QR-Nutzlast">
                  <input
                    id={`qr-p-${idx}`}
                    className="fnx-input"
                    value={qb.payload}
                    onChange={(e) => patch((d) => { d.qrBlocks[idx].payload = e.target.value; })}
                  />
                </ParameterField>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <DimensionInput
                    id={`qr-sz-${idx}`}
                    label="Größe inkl. Ruhezone"
                    fieldPath={`/parameters/qrBlocks/${idx}/frame/widthMm`}
                    valueMm={qb.frame.widthMm}
                    locale={locale}
                    min={16}
                    max={150}
                    onChangeMm={(v) =>
                      patch((d) => {
                        d.qrBlocks[idx].frame.widthMm = v;
                        d.qrBlocks[idx].frame.heightMm = v;
                      })
                    }
                  />
                  <ParameterField id={`qr-ec-${idx}`} label="Fehlerkorrektur">
                    <select
                      id={`qr-ec-${idx}`}
                      className="fnx-select"
                      value={qb.errorCorrection}
                      onChange={(e) => patch((d) => { d.qrBlocks[idx].errorCorrection = e.target.value; })}
                    >
                      <option value="L">L (7 %)</option>
                      <option value="M">M (15 %)</option>
                      <option value="Q">Q (25 %)</option>
                      <option value="H">H (30 %)</option>
                    </select>
                  </ParameterField>
                </div>
                {chk && (
                  <div style={{ fontSize: 12 }}>
                    <Badge tone={chk.digitalDecodePassed ? "ok" : "error"}>
                      Digitaler Rücklesetest: {chk.digitalDecodePassed ? "Bestanden" : "Fehlgeschlagen"}
                    </Badge>{" "}
                    <span className="fnx-tabular">
                      ({chk.moduleCountN}×{chk.moduleCountN} Module · {chk.moduleWidthMm} mm/Modul · 4-Modul-Ruhezone · Physischer Druckscan: nicht ausgeführt)
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* SVG UPLOAD + IMPORT REPORT */}
      {advancedMode && (
        <div style={{ padding: 10, border: "1px solid var(--fnx-border)", borderRadius: 10, display: "grid", gap: 8 }}>
          <strong>SVG-Logo oder eigene Kontur (geprüfte Teilmenge)</strong>
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: "var(--fnx-text-muted)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={svgRightsConfirmed}
              onChange={(e) => setSvgRightsConfirmed(e.target.checked)}
              style={{ marginTop: 2 }}
            />
            <span>
              Ich bestätige, dass ich über die erforderlichen Rechte an der SVG-Datei verfüge (z. B. Eigenwerk oder
              Vereinsfreigabe) und keine verbotenen Symbole (§ 86a StGB) hochlade.
            </span>
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <label
              className="fnx-btn fnx-btn--sm"
              style={{ cursor: svgRightsConfirmed ? "pointer" : "not-allowed", opacity: svgRightsConfirmed ? 1 : 0.55 }}
            >
              SVG als Logo hochladen
              <input
                type="file"
                accept=".svg,image/svg+xml"
                hidden
                disabled={!svgRightsConfirmed}
                onChange={(e) => e.target.files?.[0] && handleSvgUpload(e.target.files[0], "logo")}
              />
            </label>
            <label
              className="fnx-btn fnx-btn--sm"
              style={{ cursor: svgRightsConfirmed ? "pointer" : "not-allowed", opacity: svgRightsConfirmed ? 1 : 0.55 }}
            >
              SVG als Schildkontur
              <input
                type="file"
                accept=".svg,image/svg+xml"
                hidden
                disabled={!svgRightsConfirmed}
                onChange={(e) => e.target.files?.[0] && handleSvgUpload(e.target.files[0], "outline")}
              />
            </label>
          </div>
          {uploadStatus && <div style={{ fontSize: 12 }}>{uploadStatus}</div>}
          {svgReport && (
            <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>
              <div>Übernommen: {svgReport.imported?.join(", ") || "—"}</div>
              <div>Umgewandelt: {svgReport.converted?.join(", ") || "—"}</div>
              <div>Abgelehnt: {svgReport.rejected?.join(", ") || "keine"}</div>
            </div>
          )}
        </div>
      )}

      {/* MOUNTING */}
      {params.mounting.kind === "insert_holder" && (
        <div style={{ display: "grid", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>4. Einschubhalter (Normal-Konturspiel)</h3>
          <DimensionInput
            id="lbl-ih-clr"
            label="Konturspiel pro Seite"
            fieldPath="/parameters/mounting/clearanceNormalMm"
            valueMm={params.mounting.clearanceNormalMm}
            locale={locale}
            min={0}
            max={1.5}
            step={0.05}
            onChangeMm={(v) => patch((d) => { d.mounting.clearanceNormalMm = v; })}
          />
          <DimensionInput
            id="lbl-ih-lip"
            label="Lippenüberdeckung (railOverlapMm)"
            fieldPath="/parameters/mounting/railOverlapMm"
            valueMm={params.mounting.railOverlapMm}
            locale={locale}
            min={1}
            max={12}
            step={0.5}
            onChangeMm={(v) => patch((d) => { d.mounting.railOverlapMm = v; })}
          />
        </div>
      )}

      {params.mounting.kind === "stand" && (
        <div style={{ display: "grid", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>4. Tischständer (geneigter Schlitz)</h3>
          <DimensionInput
            id="lbl-st-ang"
            label="Neigungswinkel (°)"
            fieldPath="/parameters/mounting/angleDeg"
            valueMm={params.mounting.angleDeg}
            locale={locale}
            min={45}
            max={90}
            step={1}
            onChangeMm={(v) => patch((d) => { d.mounting.angleDeg = v; })}
          />
          <DimensionInput
            id="lbl-st-dep"
            label="Schlitztiefe entlang Einschubachse"
            fieldPath="/parameters/mounting/slotDepthMm"
            valueMm={params.mounting.slotDepthMm}
            locale={locale}
            min={3}
            max={30}
            step={0.5}
            onChangeMm={(v) => patch((d) => { d.mounting.slotDepthMm = v; })}
          />
          <DimensionInput
            id="lbl-st-clr"
            label="Konturspiel pro Seite"
            fieldPath="/parameters/mounting/clearanceNormalMm"
            valueMm={params.mounting.clearanceNormalMm}
            locale={locale}
            min={0}
            max={1.5}
            step={0.05}
            onChangeMm={(v) => patch((d) => { d.mounting.clearanceNormalMm = v; })}
          />
        </div>
      )}
    </div>
  );
}

/**
 * CSV Batch panel using the shared Core BatchService via `/api/v1/labels/batches/*` (Section 17, Abnahme #15 & #16).
 */
export function LabelsCsvBatchPanel({ projectId, textBlockId }: { projectId: string; textBlockId: string }) {
  const [csvText, setCsvText] = React.useState("Nummer;Beschriftung;Menge\n01;SCHRAUBEN M4;2\n02;DÜBEL 6MM;1\n03;WERKZEUG;1");
  const [preview, setPreview] = React.useState<any>(null);
  const [batchResult, setBatchResult] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  const mapping = {
    columns: {
      Nummer: "filename",
      Beschriftung: `text:${textBlockId}`,
      Menge: "quantity",
    },
  };

  const runPreview = async () => {
    setBusy(true);
    setErr("");
    try {
      const res = await apiRequest("/labels/batches/csv-preview", {
        method: "POST",
        body: JSON.stringify({ projectId, csvText, mapping, format: "stl", rowKeyColumn: "Nummer" }),
      });
      setPreview(res);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const runBatch = async () => {
    setBusy(true);
    setErr("");
    try {
      const res = await apiRequest("/labels/batches/csv-run", {
        method: "POST",
        body: JSON.stringify({ projectId, title: "CSV-Schilderserie", format: "stl", csvText, mapping, rowKeyColumn: "Nummer" }),
      });
      setBatchResult(res);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: "grid", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 17 }}>CSV-Serienerstellung (gemeinsamer Seriendienst)</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--fnx-text-muted)" }}>
            Erzeugt geprüfte Einzelschilder mit kollisionsfreien Dateinamen, Teilfehler-Isolation und Exportmanifest.
          </p>
        </div>
        <textarea className="fnx-input" rows={4} value={csvText} onChange={(e) => setCsvText(e.target.value)} aria-label="CSV-Seriendaten" />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button size="sm" disabled={busy} onClick={runPreview}>Vorschau &amp; Zeilenprüfung</Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={runBatch}>Serie als ZIP erzeugen</Button>
          {batchResult?.batchId && (
            <Button size="sm" onClick={() => { window.location.href = `/api/v1/batches/${encodeURIComponent(batchResult.batchId)}/download`; }}>
              Batch-ZIP herunterladen ({batchResult.succeededCount} OK / {batchResult.failedCount} Fehler)
            </Button>
          )}
        </div>
        {err && <div role="alert" style={{ color: "var(--fnx-error)" }}>{err}</div>}
        {preview && (
          <DataTable
            rows={preview.rows || []}
            columns={[
              { key: "row", header: "Zeile", render: (r: any) => `#${r.rowIndex}` },
              { key: "file", header: "Dateiname", render: (r: any) => <code>{r.filename}</code> },
              { key: "qty", header: "Menge", render: (r: any) => r.quantity },
              { key: "status", header: "Status", render: (r: any) => <Badge tone={r.status === "valid" ? "ok" : "error"}>{r.status}</Badge> },
            ]}
          />
        )}
      </div>
    </Card>
  );
}
