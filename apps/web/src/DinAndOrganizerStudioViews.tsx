import React from "react";
import { DIN_SIGN_PARAMETER_BOUNDS, ORGANIZER_PARAMETER_BOUNDS, getPrinterProfile, issueReasonText, modelNotice, seriesKey, tagSeriesFields, tr } from "@funkonext/contracts";
import { NumberField, resolveThumbnailUrl } from "@funkonext/ui/primitives";
import type { GeometryResult } from "@funkonext/contracts";
import { Badge, Button, Card, DataTable, ParameterField } from "@funkonext/ui/primitives";
import { FontPicker, TextFontField } from "./FontPicker.js";
import { apiRequest } from "./api.js";
import { readTextFile } from "./read-text-file.js";
import { PrinterMaterialPicker } from "./PrinterMaterialPicker.js";
import { clearPendingSeriesCsv, pendingSeriesCsv } from "./ForgeFileImport.js";
import { ReliefField } from "./ReliefField.js";
import { SvgUploadControl } from "./SvgUploadControl.js";

const DIN_KIND_LABELS: Record<string, string> = {
  warning: "⚠️ Warnschild (Gelb/Schwarz Dreieck)",
  prohibition: "🚫 Verbotsschild (Roter Kreis + Balken)",
  mandatory: "🔵 Gebotsschild (Blauer Kreis)",
  rescue: "🟢 Rettungs- / Brandschutzschild",
  info: "ℹ️ Hinweisschild & Alltag (Rechteck)",
};

interface DinPictogramOption {
  id: string;
  code: string;
  label: string;
  caption: string;
  sub: string;
  group: "warning" | "prohibition" | "mandatory" | "rescue" | "info";
  rescueColorHex?: string;
}

const DIN_PICTOGRAM_GROUP_TITLES: Record<DinPictogramOption["group"], string> = {
  warning: "⚠️ Warnzeichen (W)",
  prohibition: "🚫 Verbotszeichen (P)",
  mandatory: "🔵 Gebotszeichen (M)",
  rescue: "🟢 Rettungs- & Brandschutzzeichen (E / F)",
  info: "ℹ️ Hinweisschilder & Alltag",
};

const FALLBACK_DIN_PICTOGRAMS: DinPictogramOption[] = [
  { id: "hot_surface", code: "W017", label: "W017 · Heiße Oberfläche / 3D-Düse", caption: "HEISSE DÜSE", sub: "3D-DRUCKER LÄUFT", group: "warning" },
  { id: "electricity", code: "W012", label: "W012 · Elektrische Spannung (Blitz)", caption: "HOCHSPANNUNG", sub: "LEBENSGEFAHR", group: "warning" },
  { id: "laser", code: "W004", label: "W004 · Warnung vor Laserstrahl", caption: "LASERSTRAHL", sub: "SCHUTZBRILLE PFLICHT", group: "warning" },
  { id: "exclamation", code: "W001", label: "W001 · Allgemeines Warnzeichen (!)", caption: "ACHTUNG GEFAHR", sub: "VORSICHT", group: "warning" },
  { id: "no_smoking", code: "P002", label: "P002 · Rauchen verboten", caption: "RAUCHEN VERBOTEN", sub: "NICHTRAUCHERZONE", group: "prohibition" },
  { id: "no_entry", code: "D-P006", label: "D-P006 · Zutritt für Unbefugte verboten", caption: "ZUTRITT VERBOTEN", sub: "NUR FÜR BEFUGTE", group: "prohibition" },
  { id: "goggles", code: "M004", label: "M004 · Augenschutz benutzen", caption: "SCHUTZBRILLE", sub: "TRAGEN PFLICHT", group: "mandatory" },
  { id: "first_aid", code: "E003", label: "E003 · Erste Hilfe", caption: "ERSTE HILFE", sub: "VERBANDKASTEN", group: "rescue" },
  { id: "fire_extinguisher", code: "F001", label: "F001 · Feuerlöschgerät", caption: "FEUERLÖSCHER", sub: "FREIHALTEN", group: "rescue", rescueColorHex: "#DC2626" },
  { id: "printer_3d", code: "H001", label: "H001 · 3D-Drucker in Betrieb", caption: "3D-DRUCK LÄUFT", sub: "NICHT AUSSCHALTEN", group: "info" },
];

let cachedDinPictograms: DinPictogramOption[] | null = null;
let dinPictogramsPromise: Promise<DinPictogramOption[]> | null = null;

function loadAllDinPictograms(): Promise<DinPictogramOption[]> {
  if (cachedDinPictograms) return Promise.resolve(cachedDinPictograms);
  if (!dinPictogramsPromise) {
    dinPictogramsPromise = apiRequest("/public/foundation")
      .then((res) => {
        const list = Array.isArray(res?.dinPictograms) && res.dinPictograms.length > 0
          ? (res.dinPictograms as DinPictogramOption[])
          : FALLBACK_DIN_PICTOGRAMS;
        cachedDinPictograms = list;
        return list;
      })
      .catch(() => FALLBACK_DIN_PICTOGRAMS);
  }
  return dinPictogramsPromise;
}

const DIN_COLOR_PRESETS: Record<string, { plateHex: string; borderHex: string; symbolHex: string }> = {
  warning: { plateHex: "#FACC15", borderHex: "#111827", symbolHex: "#111827" },
  prohibition: { plateHex: "#F8FAFC", borderHex: "#DC2626", symbolHex: "#111827" },
  mandatory: { plateHex: "#1D4ED8", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
  rescue: { plateHex: "#15803D", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
  info: { plateHex: "#1E293B", borderHex: "#F97316", symbolHex: "#F8FAFC" },
};

export function DinSignsCreateView({
  onCreated,
  onBack,
}: {
  onCreated: (projectId: string) => void;
  onBack: () => void;
}) {
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [subFilter, setSubFilter] = React.useState("all");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    apiRequest("/din-signs/templates")
      .then((res) => setTemplates(res.items || []))
      .catch((err: any) => setError(err.message));
  }, []);

  const startTemplate = async (tpl: any) => {
    setBusyId(tpl.templateId);
    setError("");
    try {
      const created = await apiRequest("/projects", {
        method: "POST",
        body: JSON.stringify({
          title: tpl.title,
          moduleId: "din-signs",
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

  const subs = Array.from(new Set(templates.map((t) => t.subcategory)));
  const visible = subFilter === "all" ? templates : templates.filter((t) => t.subcategory === subFilter);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div>
          <Badge tone="ok">⚠️ 104 Piktogramme, angelehnt an ISO 7010 · Mehrfarb-3MF</Badge>
          <h1 style={{ margin: "6px 0 4px" }}>Warn- und Hinweisschilder</h1>
          <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
            104 Zeichen zur Auswahl: Warnung, Verbot, Gebot, Rettung, Brandschutz und Hinweise für den Alltag.
          </p>
        </div>
        <Button size="sm" title="Zurück zu Mein Studio" onClick={onBack}>← Zurück</Button>
      </div>

      <div className="fnx-filter-bar">
        <Button size="sm" variant={subFilter === "all" ? "primary" : "default"} onClick={() => setSubFilter("all")}>
          Alle ({templates.length})
        </Button>
        {subs.map((s) => (
          <Button key={s} size="sm" variant={subFilter === s ? "primary" : "default"} onClick={() => setSubFilter(s)}>
            {s}
          </Button>
        ))}
      </div>

      {error && <Card><p role="alert" style={{ color: "var(--fnx-error)", margin: 0 }}>{error}</p></Card>}

      <div className="fnx-tile-grid">
        {visible.map((tpl) => (
          <article key={tpl.templateId} className="fnx-tile fnx-card--interactive">
            <div className="fnx-tile-media" onClick={() => startTemplate(tpl)}>
              <img
                src={resolveThumbnailUrl(tpl, "studio")}
                alt={`3D-Vorschau: ${tpl.title}`}
                loading="lazy"
              />
              <div className="fnx-media-overlay">
                <span className="fnx-glass-pill">{tpl.subcategory}</span>
              </div>
            </div>
            <div className="fnx-tile-body">
              <div className="fnx-tile-eyebrow" style={{ justifyContent: "flex-start" }}>
                <span className="fnx-tile-dims fnx-tabular">{tpl.approximateDimensionsMm}</span>
              </div>
              <h3 className="fnx-tile-title">{tpl.title}</h3>
              <p className="fnx-tile-desc">{tpl.summary}</p>
              <div className="fnx-tile-footer">
                <Button size="sm" variant="primary" disabled={busyId === tpl.templateId} onClick={() => startTemplate(tpl)}>
                  {busyId === tpl.templateId ? "Wird angelegt …" : "Vorlage anpassen →"}
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export function DinSignsParameterPanel({
  params,
  geometry,
  onChange,
}: {
  params: Record<string, any>;
  geometry?: GeometryResult | null;
  onChange: (next: Record<string, any>) => void;
}) {
  const [pictograms, setPictograms] = React.useState<DinPictogramOption[]>(
    () => cachedDinPictograms || FALLBACK_DIN_PICTOGRAMS
  );
  const [pictoQuery, setPictoQuery] = React.useState("");
  const [autoSyncStyle, setAutoSyncStyle] = React.useState(true);

  React.useEffect(() => {
    let active = true;
    loadAllDinPictograms().then((list) => {
      if (active) setPictograms(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const set = (patch: Record<string, unknown>) => onChange({ ...params, ...patch });
  const setMat = (k: string, v: string) => onChange({ ...params, materials: { ...(params.materials || {}), [k]: v } });

  const q = pictoQuery.trim().toLowerCase();
  const filteredPictos = q
    ? pictograms.filter(
        (p) =>
          tr(p.label).toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q) ||
          p.caption.toLowerCase().includes(q)
      )
    : pictograms;

  const groupedPictos: Array<{ group: DinPictogramOption["group"]; title: string; items: DinPictogramOption[] }> = (
    ["warning", "prohibition", "mandatory", "rescue", "info"] as const
  )
    .map((group) => ({
      group,
      title: DIN_PICTOGRAM_GROUP_TITLES[group],
      items: filteredPictos.filter((p) => p.group === group),
    }))
    .filter((g) => g.items.length > 0);

  const selectedPicto = pictograms.find((p) => p.id === params.pictogram);
  const selectedMissingFromFilter = Boolean(selectedPicto && !filteredPictos.some((p) => p.id === selectedPicto.id));
  const wifiQrCheck = (geometry?.metadata as Record<string, any> | undefined)?.wifiQrCheck as
    | {
        ssid?: string;
        moduleCountN?: number;
        moduleWidthMm?: number;
        quietZoneModules?: number;
        frameMm?: number;
        digitalDecodePassed?: boolean;
      }
    | undefined;

  const handlePictogramChange = (nextId: string) => {
    const spec = pictograms.find((p) => p.id === nextId);
    if (autoSyncStyle && spec) {
      const basePreset = DIN_COLOR_PRESETS[spec.group] || DIN_COLOR_PRESETS.warning;
      const nextMaterials = spec.rescueColorHex
        ? { ...basePreset, plateHex: spec.rescueColorHex }
        : { ...basePreset };
      const isPortrait = spec.group === "warning" || spec.group === "prohibition" || spec.group === "mandatory";
      set({
        pictogram: nextId,
        signKind: spec.group,
        materials: nextMaterials,
        ...(isPortrait && Number(params.widthMm || 92) > 116 ? { widthMm: 96 } : {}),
        ...(spec.group === "warning" || spec.group === "prohibition" ? { wifiQrEnabled: false } : {}),
        customSvg: "",
        customSvgName: "",
      });
      return;
    }
    set({ pictogram: nextId, customSvg: "", customSvgName: "" });
  };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PrinterMaterialPicker
        printerProfileId={params.printerProfileId}
        materialId={params.materialId}
        onPrinterChange={(v) => set({ printerProfileId: v })}
        onMaterialChange={(v) => set({ materialId: v })}
      />

      <ParameterField id="din-kind" label="Schild-Art">
        <select
          id="din-kind"
          className="fnx-select"
          value={params.signKind || "warning"}
          onChange={(e) => {
            const nextKind = e.target.value;
            const isPortrait = nextKind === "warning" || nextKind === "prohibition" || nextKind === "mandatory";
            set({
              signKind: nextKind,
              materials: DIN_COLOR_PRESETS[nextKind] || params.materials,
              ...(isPortrait && Number(params.widthMm || 92) > 116 ? { widthMm: 96 } : {}),
            });
          }}
        >
          {Object.entries(DIN_KIND_LABELS).map(([k, label]) => (
            // The red rim or bar of these two would cover the code
            <option key={k} value={k} disabled={Boolean(params.wifiQrEnabled) && (k === "warning" || k === "prohibition")}>
              {label}{params.wifiQrEnabled && (k === "warning" || k === "prohibition") ? " (nicht mit QR-Code)" : ""}
            </option>
          ))}
        </select>
      </ParameterField>

      <ParameterField id="din-picto-search" label={`Piktogramm suchen (${filteredPictos.length} / ${pictograms.length} Zeichen)`}>
        <input
          id="din-picto-search"
          type="search"
          className="fnx-input"
          placeholder="z. B. W003, P005, M008, Stapler, Brille, Feuer …"
          value={pictoQuery}
          onChange={(e) => setPictoQuery(e.target.value)}
        />
      </ParameterField>

      <ParameterField id="din-picto" label="Piktogramm (angelehnt an ISO 7010, dazu Alltagszeichen)">
        <select
          id="din-picto"
          className="fnx-select"
          value={params.pictogram || "hot_surface"}
          onChange={(e) => handlePictogramChange(e.target.value)}
        >
          {selectedMissingFromFilter && selectedPicto && (
            <option value={selectedPicto.id}>Aktuell: {selectedPicto.label}</option>
          )}
          {groupedPictos.map((g) => (
            <optgroup key={g.group} label={`${g.title} (${g.items.length})`}>
              {g.items.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </ParameterField>

      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--fnx-text-muted)" }}>
        <input
          type="checkbox"
          checked={autoSyncStyle}
          onChange={(e) => setAutoSyncStyle(e.target.checked)}
        />
        Schildform &amp; Sicherheitsfarben beim Zeichenwechsel automatisch anpassen
      </label>

      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: "var(--fnx-text-muted)" }}>
        {modelNotice("din-signs", "Warnschild")}
      </p>

      {/* Echter scannbarer 3D-WLAN-QR-Code */}
      <div
        style={{
          display: "grid",
          gap: 8,
          padding: 10,
          borderRadius: 10,
          border: "1px solid var(--fnx-border)",
          background: "var(--fnx-surface-muted)",
        }}
      >
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700 }}>
          <input
            type="checkbox"
            checked={Boolean(params.wifiQrEnabled)}
            onChange={(e) => {
              const on = e.target.checked;
              if (on) {
                set({
                  wifiQrEnabled: true,
                  signKind: params.signKind === "info" || params.signKind === "rescue" ? params.signKind : "info",
                  widthMm: Math.max(136, Number(params.widthMm || 148)),
                  heightMm: Math.max(68, Number(params.heightMm || 72)),
                  wifiSsid: params.wifiSsid || "Gaeste-WLAN",
                  wifiPassword: params.wifiPassword ?? "Willkommen2026",
                  wifiSecurity: params.wifiSecurity || "WPA",
                  captionText: params.captionText || "GÄSTE-WLAN",
                  subText: params.subText || "EINFACH SCANNEN",
                  materials: { plateHex: "#F8FAFC", borderHex: "#1E293B", symbolHex: "#111827" },
                });
              } else {
                set({ wifiQrEnabled: false });
              }
            }}
          />
          📶 Echten scannbaren 3D-WLAN-QR-Code erzeugen (H004)
        </label>

        {params.wifiQrEnabled && (
          <>
            <div className="fnx-grid fnx-grid-2">
              <ParameterField id="din-wifi-ssid" label="WLAN-Name (SSID)">
                <input
                  id="din-wifi-ssid"
                  className="fnx-input"
                  maxLength={64}
                  placeholder="z. B. Gaeste-WLAN"
                  value={params.wifiSsid ?? ""}
                  onChange={(e) => set({ wifiSsid: e.target.value })}
                />
              </ParameterField>
              <ParameterField id="din-wifi-sec" label="Verschlüsselung">
                <select
                  id="din-wifi-sec"
                  className="fnx-select"
                  value={params.wifiSecurity || "WPA"}
                  onChange={(e) => set({ wifiSecurity: e.target.value })}
                >
                  <option value="WPA">WPA / WPA2 / WPA3</option>
                  <option value="WEP">WEP (älter)</option>
                  <option value="nopass">Offenes WLAN (ohne Passwort)</option>
                </select>
              </ParameterField>
            </div>

            {params.wifiSecurity !== "nopass" && (
              <ParameterField id="din-wifi-pass" label="WLAN-Passwort (wird in den 3D-QR codiert)">
                <input
                  id="din-wifi-pass"
                  className="fnx-input"
                  maxLength={64}
                  placeholder="Passwort eingeben"
                  value={params.wifiPassword ?? ""}
                  onChange={(e) => set({ wifiPassword: e.target.value })}
                />
              </ParameterField>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={Boolean(params.wifiHidden)}
                  onChange={(e) => set({ wifiHidden: e.target.checked })}
                />
                Versteckte SSID
              </label>
              <Button
                size="sm"
                onClick={() =>
                  set({
                    materials: { plateHex: "#F8FAFC", borderHex: "#1E293B", symbolHex: "#111827" },
                  })
                }
              >
                Scan-Kontrast (Weiß/Schwarz)
              </Button>
            </div>

            {wifiQrCheck && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", fontSize: 12 }}>
                <Badge tone={wifiQrCheck.digitalDecodePassed ? "ok" : "error"}>
                  {wifiQrCheck.digitalDecodePassed
                    ? "✓ QR-Code geprüft: lesbar"
                    : "✕ QR-Code nicht lesbar"}
                </Badge>
                <span style={{ color: "var(--fnx-text-muted)" }}>
                  {wifiQrCheck.moduleCountN}×{wifiQrCheck.moduleCountN} Module ·{" "}
                  <strong>{Number(wifiQrCheck.moduleWidthMm ?? 0).toFixed(2).replace(".", ",")} mm</strong>/Modul ·{" "}
                  Ruhezone {wifiQrCheck.quietZoneModules ?? 4} Module
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Eigenes SVG-Logo statt Standard-Piktogramm */}
      {!params.wifiQrEnabled && (
        <SvgUploadControl
          idPrefix="din-sign"
          customSvg={params.customSvg}
          customSvgName={params.customSvgName}
          targetSizeMm={Math.max(20, Math.min(80, Number(params.widthMm || 96) * 0.34))}
          helperText="Ersetzt das Piktogramm auf diesem Schild durch dein eigenes Vektor-Logo (.svg, Pfade/Formen) inkl. Dünnlinien-Prüfung."
          onChange={(svg, name) => set({ customSvg: svg, customSvgName: name })}
        />
      )}

      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600 }}>
        <input
          type="checkbox"
          checked={params.includeCaption !== false}
          onChange={(e) => set({ includeCaption: e.target.checked })}
        />
        Textfeld / Beschriftung anzeigen
      </label>

      {params.includeCaption !== false && (
        <>
          <ParameterField id="din-cap" label="Haupttext">
            <input
              id="din-cap"
              className="fnx-input"
              maxLength={32}
              value={params.captionText ?? ""}
              onChange={(e) => set({ captionText: e.target.value })}
            />
          </ParameterField>
          <ParameterField id="din-sub" label="Unterzeile (optional)">
            <input
              id="din-sub"
              className="fnx-input"
              maxLength={36}
              value={params.subText ?? ""}
              onChange={(e) => set({ subText: e.target.value })}
            />
          </ParameterField>
          <TextFontField id="din-font" params={params} show={Boolean(params.captionText || params.subText)} onChange={onChange} />
        </>
      )}

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="din-w" label="Breite / Ø (mm)">
          <NumberField id="din-w" {...DIN_SIGN_PARAMETER_BOUNDS.widthMm} unit="mm" value={params.widthMm ?? 92} onValue={(v) => set({ widthMm: v })} />
        </ParameterField>
        {(params.signKind === "rescue" || params.signKind === "info") && (
          <ParameterField id="din-h" label="Höhe (mm)">
            <NumberField id="din-h" {...DIN_SIGN_PARAMETER_BOUNDS.heightMm} unit="mm" value={params.heightMm ?? 64} onValue={(v) => set({ heightMm: v })} />
          </ParameterField>
        )}
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="din-pt" label="Plattenstärke (mm)">
          <NumberField id="din-pt" {...DIN_SIGN_PARAMETER_BOUNDS.plateThicknessMm} unit="mm" value={params.plateThicknessMm ?? 2.6} onValue={(v) => set({ plateThicknessMm: v })} />
        </ParameterField>
        {params.flatMarking !== true && (
          <ParameterField id="din-rh" label="Reliefhöhe (mm)">
            <NumberField id="din-rh" {...DIN_SIGN_PARAMETER_BOUNDS.reliefHeightMm} unit="mm" value={params.reliefHeightMm ?? 0.8} onValue={(v) => set({ reliefHeightMm: v })} />
          </ParameterField>
        )}
      </div>
      <ReliefField id="din-relief" params={params} onChange={onChange} />

      <ParameterField id="din-mount" label="Befestigung">
        <select id="din-mount" className="fnx-select" value={params.mountingKind || "corner_holes"} onChange={(e) => set({ mountingKind: e.target.value })}>
          <option value="corner_holes">Schraublöcher (sauber frei vom Rahmen)</option>
          <option value="magnet_pockets">Magnettaschen (Rückseite)</option>
          <option value="hanging_top">Angeformte Aufhängelasche oben</option>
          <option value="none">Glatte Rückseite (Klebeband)</option>
        </select>
      </ParameterField>

      {(params.mountingKind === "corner_holes" || params.mountingKind === "hanging_top" || !params.mountingKind) && (
        <div style={{ display: "grid", gap: 8 }}>
          <ParameterField id="din-hole-d" label="Bohrungs-Ø (mm · z. B. 3,2 M3 · 4,2 M4 · 5,2 M5)">
            <NumberField id="din-hole-d" {...DIN_SIGN_PARAMETER_BOUNDS.holeDiameterMm} unit="mm" value={params.holeDiameterMm ?? 4.0} onValue={(v) => set({ holeDiameterMm: v })} />
          </ParameterField>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={Boolean(params.countersinkHoles)}
              onChange={(e) => set({ countersinkHoles: e.target.checked })}
            />
            90°-Senkbohrung (für bündige Senkkopfschrauben)
          </label>
        </div>
      )}

      {params.mountingKind === "magnet_pockets" && (
        <ParameterField id="din-mag-d" label="Magnet-Ø (mm · inkl. +0,2 mm Spiel)">
          <NumberField id="din-mag-d" {...DIN_SIGN_PARAMETER_BOUNDS.magnetDiameterMm} unit="mm" value={params.magnetDiameterMm ?? 6.2} onValue={(v) => set({ magnetDiameterMm: v })} />
        </ParameterField>
      )}

      <div className="fnx-grid fnx-grid-3">
        <ParameterField id="din-c1" label="Grundplatte">
          <input id="din-c1" type="color" style={{ width: "100%", height: 40 }} value={params.materials?.plateHex || "#FACC15"} onChange={(e) => setMat("plateHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="din-c2" label="Rahmen / Ring">
          <input id="din-c2" type="color" style={{ width: "100%", height: 40 }} value={params.materials?.borderHex || "#111827"} onChange={(e) => setMat("borderHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="din-c3" label="Symbol & Text">
          <input id="din-c3" type="color" style={{ width: "100%", height: 40 }} value={params.materials?.symbolHex || "#111827"} onChange={(e) => setMat("symbolHex", e.target.value)} />
        </ParameterField>
      </div>
    </div>
  );
}

// ============================================================================
// ORGANIZER SYSTEMS STUDIO: GRIDFINITY, IKEA SKÅDIS, KABEL-CLIPS & KISTEN-CLIPS
// ============================================================================

const ORG_FAMILY_LABELS: Record<string, string> = {
  gridfinity_bin: "📦 Gridfinity-Box (42 mm Raster)",
  gridfinity_baseplate: "▦ Gridfinity-Grundplatte",
  skadis_hook: "🪝 Lochwand-Haken für IKEA Skådis (5×15 mm)",
  skadis_shelf: "📥 Ablagebox für IKEA Skådis (40-mm-Raster)",
  cable_clip: "🔌 Kabel-Clip / Kabelkamm",
  cable_tag: "🏷️ Kabel-Markierfahne (Kabelbinder)",
  drawer_label_clip: "📎 Schubladen- & Eurobox-Labelclip",
  pill_box: "💊 Pillendose für die Woche",
  pill_cutter: "✂️ Pillenteiler für Trapezklingen",
};

export function OrganizerCreateView({
  onCreated,
  onBack,
}: {
  onCreated: (projectId: string) => void;
  onBack: () => void;
}) {
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [subFilter, setSubFilter] = React.useState("all");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    apiRequest("/organizer-systems/templates")
      .then((res) => setTemplates(res.items || []))
      .catch((err: any) => setError(err.message));
  }, []);

  const startTemplate = async (tpl: any) => {
    setBusyId(tpl.templateId);
    setError("");
    try {
      const created = await apiRequest("/projects", {
        method: "POST",
        body: JSON.stringify({
          title: tpl.title,
          moduleId: "organizer-systems",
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

  const subs = Array.from(new Set(templates.map((t) => t.subcategory)));
  const visible = subFilter === "all" ? templates : templates.filter((t) => t.subcategory === subFilter);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div>
          <Badge tone="ok">📐 Gridfinity 42 mm · passend für IKEA Skådis · Kabel · Pillendosen</Badge>
          <h1 style={{ margin: "6px 0 4px" }}>Ordnung: Gridfinity, Skådis, Kabel &amp; Pillendosen</h1>
          <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
            Gridfinity-Boxen und Grundplatten, Haken und Ablagen für Skådis-Lochwände, Kabelhalter, Etikettenclips für Kisten und Pillendosen für die Woche.
          </p>
          <p style={{ margin: "6px 0 0", fontSize: 12, lineHeight: 1.45, color: "var(--fnx-text-muted)" }}>
            {modelNotice("organizer-systems", "Skådis")}
          </p>
        </div>
        <Button size="sm" title="Zurück zu Mein Studio" onClick={onBack}>← Zurück</Button>
      </div>

      <div className="fnx-filter-bar">
        <Button size="sm" variant={subFilter === "all" ? "primary" : "default"} onClick={() => setSubFilter("all")}>
          Alle ({templates.length})
        </Button>
        {subs.map((s) => (
          <Button key={s} size="sm" variant={subFilter === s ? "primary" : "default"} onClick={() => setSubFilter(s)}>
            {s}
          </Button>
        ))}
      </div>

      {error && <Card><p role="alert" style={{ color: "var(--fnx-error)", margin: 0 }}>{error}</p></Card>}

      <div className="fnx-tile-grid">
        {visible.map((tpl) => (
          <article key={tpl.templateId} className="fnx-tile fnx-card--interactive">
            <div className="fnx-tile-media" onClick={() => startTemplate(tpl)}>
              <img
                src={resolveThumbnailUrl(tpl, "studio")}
                alt={`3D-Vorschau: ${tpl.title}`}
                loading="lazy"
              />
              <div className="fnx-media-overlay">
                <span className="fnx-glass-pill">{tpl.subcategory}</span>
              </div>
            </div>
            <div className="fnx-tile-body">
              <div className="fnx-tile-eyebrow" style={{ justifyContent: "flex-start" }}>
                <span className="fnx-tile-dims fnx-tabular">{tpl.approximateDimensionsMm}</span>
              </div>
              <h3 className="fnx-tile-title">{tpl.title}</h3>
              <p className="fnx-tile-desc">{tpl.summary}</p>
              <div className="fnx-tile-footer">
                <Button size="sm" variant="primary" disabled={busyId === tpl.templateId} onClick={() => startTemplate(tpl)}>
                  {busyId === tpl.templateId ? "Wird angelegt …" : "Vorlage anpassen →"}
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

const PILL_TIME_LABELS: Array<[string, string]> = [["morning", "🌅 Morgens"], ["noon", "☀️ Mittags"], ["evening", "🌇 Abends"], ["night", "🌙 Nachts"], ["none", "Ohne Symbol"]];
const PILL_DEFAULT_TIMES: Record<number, string[]> = { 1: ["none"], 2: ["morning", "evening"], 3: ["morning", "noon", "evening"], 4: ["morning", "noon", "evening", "night"] };

function PillFields({ params, geometry, set }: { params: Record<string, any>; geometry?: { metadata?: Record<string, any> } | null; set: (patch: Record<string, unknown>) => void }) {
  const number = (key: "pillCellMm" | "pillDepthMm" | "pillFitMm" | "bladeLengthMm" | "bladeHeightMm" | "bladeThicknessMm", label: string, fallback: number, hint?: string) => (
    <ParameterField id={`org-${key}`} label={label} {...(hint ? { hint } : {})}>
      <NumberField id={`org-${key}`} {...ORGANIZER_PARAMETER_BOUNDS[key]} unit="mm" value={params[key] ?? fallback} onValue={(v) => set({ [key]: v })} />
    </ParameterField>
  );
  const note = (text: string) => <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--fnx-text-muted)" }}>{text}</p>;

  if (params.organizerFamily === "pill_cutter") {
    return (
      <>
        <div className="fnx-grid fnx-grid-3">
          {number("bladeLengthMm", "Klinge Länge", 62)}
          {number("bladeHeightMm", "Klinge Höhe", 19)}
          {number("bladeThicknessMm", "Klinge Dicke", 0.65)}
        </div>
        {note("Passt für Trapezklingen aus dem Teppichmesser, üblich sind 60–62 × 19 × 0,6–0,65 mm. Dazu brauchst du eine Schraube M3 × 16. Die Maße weichen je Hersteller etwas ab, miss deine Klinge kurz nach.")}
        {note(modelNotice("organizer-systems", "Pillenteiler"))}
      </>
    );
  }
  const rows = Number(params.pillRows ?? 1);
  const days = Number(params.pillDays ?? 7);
  const times: string[] = Array.isArray(params.pillTimes) && params.pillTimes.length === rows ? params.pillTimes : PILL_DEFAULT_TIMES[rows]!;
  const plate = geometry?.metadata?.pillPlate as { plates: number; plate: number; contents: string } | undefined;
  return (
    <>
      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="org-pill-rows" label="Einnahmen am Tag">
          <select id="org-pill-rows" className="fnx-select" value={rows} onChange={(e) => set({ pillRows: Number(e.target.value), pillTimes: PILL_DEFAULT_TIMES[Number(e.target.value)], pillPlate: 1 })}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{`${n} × ${days} Fächer`}</option>)}
          </select>
        </ParameterField>
        <ParameterField id="org-pill-layout" label="Bauart">
          <select id="org-pill-layout" className="fnx-select" value={params.pillLayout || "block"} onChange={(e) => set({ pillLayout: e.target.value, pillPlate: 1 })}>
            <option value="block">Eine Box für alle Tage</option>
            <option value="single">Einzelne Box je Tag</option>
          </select>
        </ParameterField>
      </div>
      {plate && plate.plates > 1 && (
        <ParameterField id="org-pill-plate" label="Druckplatte" hint={`Diese Platte enthält: ${plate.contents}. Lade jede Platte einzeln herunter.`}>
          <select id="org-pill-plate" className="fnx-select" value={plate.plate} onChange={(e) => set({ pillPlate: Number(e.target.value) })}>
            {Array.from({ length: plate.plates }, (_, i) => <option key={i} value={i + 1}>{`Platte ${i + 1} von ${plate.plates}`}</option>)}
          </select>
        </ParameterField>
      )}
      {rows > 1 && (
        <div className="fnx-grid fnx-grid-2">
          {times.map((time, i) => (
            <ParameterField key={i} id={`org-pill-time-${i}`} label={`${i + 1}. Fach`}>
              <select id={`org-pill-time-${i}`} className="fnx-select" value={time} onChange={(e) => set({ pillTimes: times.map((t, k) => (k === i ? e.target.value : t)) })}>
                {PILL_TIME_LABELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </ParameterField>
          ))}
        </div>
      )}
      <ParameterField id="org-pill-days" label="Beschriftung der Tage" hint="Mit Komma trennen, zum Beispiel Mo, Di, Mi oder Mon, Tue, Wed">
        <input id="org-pill-days" className="fnx-input" maxLength={60} value={params.pillDayLabels ?? "Mo, Di, Mi, Do, Fr, Sa, So"} onChange={(e) => set({ pillDayLabels: e.target.value })} />
      </ParameterField>
      <FontPicker id="org-pill-font" value={params.textFontId} onChange={(textFontId) => set({ textFontId })} />
      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="org-pill-count" label="Anzahl Tage">
          <NumberField id="org-pill-count" {...ORGANIZER_PARAMETER_BOUNDS.pillDays} integer value={days} onValue={(v) => set({ pillDays: v, pillPlate: 1 })} />
        </ParameterField>
        {number("pillCellMm", "Fachgröße", 18, "Breite und Tiefe innen")}
        {number("pillDepthMm", "Fachhöhe", 14)}
        {number("pillFitMm", "Spiel am Deckel", 0.2, "Klemmt der Deckel, den Wert erhöhen.")}
      </div>
      {note("Den Deckel ziehst du zu dir. Er gibt ein Fach nach dem anderen frei, das erste zuerst.")}
      {note(modelNotice("organizer-systems", "Pillendose"))}
    </>
  );
}

export function OrganizerParameterPanel({
  params,
  geometry,
  onChange,
}: {
  params: Record<string, any>;
  geometry?: { metadata?: Record<string, any> } | null;
  onChange: (next: Record<string, any>) => void;
}) {
  const set = (patch: Record<string, unknown>) => onChange({ ...params, ...patch });
  const setMat = (k: string, v: string) => onChange({ ...params, materials: { ...(params.materials || {}), [k]: v } });
  const fam = params.organizerFamily || "gridfinity_bin";

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PrinterMaterialPicker
        printerProfileId={params.printerProfileId}
        materialId={params.materialId}
        onPrinterChange={(v) => set({ printerProfileId: v })}
        onMaterialChange={(v) => set({ materialId: v })}
      />

      <ParameterField id="org-fam" label="Ordnungs-Typ">
        <select id="org-fam" className="fnx-select" value={fam} onChange={(e) => set({ organizerFamily: e.target.value })}>
          {Object.entries(ORG_FAMILY_LABELS).map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
      </ParameterField>

      {(fam === "gridfinity_bin" || fam === "gridfinity_baseplate") && (
        <>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="org-ux" label="Raster X (42 mm)">
              <NumberField id="org-ux" {...ORGANIZER_PARAMETER_BOUNDS.unitsX} value={params.unitsX ?? 2} onValue={(v) => set({ unitsX: v })} />
            </ParameterField>
            <ParameterField id="org-uy" label="Raster Y (42 mm)">
              <NumberField id="org-uy" {...ORGANIZER_PARAMETER_BOUNDS.unitsY} value={params.unitsY ?? 1} onValue={(v) => set({ unitsY: v })} />
            </ParameterField>
          </div>
          {fam === "gridfinity_bin" && (
            <>
              <div className="fnx-grid fnx-grid-3">
                <ParameterField id="org-hu" label="Höhe (U · 7 mm)">
                  <NumberField id="org-hu" {...ORGANIZER_PARAMETER_BOUNDS.heightUnits} value={params.heightUnits ?? 4} onValue={(v) => set({ heightUnits: v })} />
                </ParameterField>
                <ParameterField id="org-dx" label="Trenner X">
                  <NumberField id="org-dx" {...ORGANIZER_PARAMETER_BOUNDS.dividersX} value={params.dividersX ?? 1} onValue={(v) => set({ dividersX: v })} />
                </ParameterField>
                <ParameterField id="org-dy" label="Trenner Y">
                  <NumberField id="org-dy" {...ORGANIZER_PARAMETER_BOUNDS.dividersY} value={params.dividersY ?? 0} onValue={(v) => set({ dividersY: v })} />
                </ParameterField>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600 }}>
                <input type="checkbox" checked={params.stackableLip !== false} onChange={(e) => set({ stackableLip: e.target.checked })} />
                Stapellippe oben
              </label>
            </>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600 }}>
            <input type="checkbox" checked={params.magnetHoles !== false} onChange={(e) => set({ magnetHoles: e.target.checked })} />
            6×2 mm Magnetlöcher im Boden
          </label>
        </>
      )}

      {fam === "skadis_hook" && (
        <>
          <ParameterField id="org-hstyle" label="Haken-Bauform">
            <select id="org-hstyle" className="fnx-select" value={params.hookStyle || "single_j"} onChange={(e) => set({ hookStyle: e.target.value })}>
              <option value="single_j">Universal-J-Haken (liegend)</option>
              <option value="double_fork">Doppel-Gabelhalter (Zangen/Scheren)</option>
              <option value="ring_holder">Werkzeugring (Schraubendreher)</option>
              <option value="dual_slot_heavy">Schwerlast-Konsole (2 Slots · 40 mm)</option>
            </select>
          </ParameterField>
          {params.hookStyle === "ring_holder" ? (
            <ParameterField id="org-ring" label="Ring-Innendurchmesser (mm)">
              <NumberField id="org-ring" {...ORGANIZER_PARAMETER_BOUNDS.ringDiameterMm} unit="mm" value={params.ringDiameterMm ?? 22} onValue={(v) => set({ ringDiameterMm: v })} />
            </ParameterField>
          ) : (
            <ParameterField id="org-hlen" label="Ausladung / Hakenlänge (mm)">
              <NumberField id="org-hlen" {...ORGANIZER_PARAMETER_BOUNDS.hookLengthMm} unit="mm" value={params.hookLengthMm ?? 34} onValue={(v) => set({ hookLengthMm: v })} />
            </ParameterField>
          )}
        </>
      )}

      {fam === "skadis_shelf" && (
        <div className="fnx-grid fnx-grid-3">
          <ParameterField id="org-sw" label="Breite (mm)">
            <NumberField id="org-sw" {...ORGANIZER_PARAMETER_BOUNDS.shelfWidthMm} unit="mm" value={params.shelfWidthMm ?? 92} onValue={(v) => set({ shelfWidthMm: v })} />
          </ParameterField>
          <ParameterField id="org-sd" label="Tiefe (mm)">
            <NumberField id="org-sd" {...ORGANIZER_PARAMETER_BOUNDS.shelfDepthMm} unit="mm" value={params.shelfDepthMm ?? 52} onValue={(v) => set({ shelfDepthMm: v })} />
          </ParameterField>
          <ParameterField id="org-sh" label="Höhe (mm)">
            <NumberField id="org-sh" {...ORGANIZER_PARAMETER_BOUNDS.shelfHeightMm} unit="mm" value={params.shelfHeightMm ?? 42} onValue={(v) => set({ shelfHeightMm: v })} />
          </ParameterField>
        </div>
      )}

      {fam === "cable_clip" && (
        <>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="org-sc" label="Anzahl Kabel-Kanäle">
              <NumberField id="org-sc" {...ORGANIZER_PARAMETER_BOUNDS.slotCount} value={params.slotCount ?? 4} onValue={(v) => set({ slotCount: v })} />
            </ParameterField>
            <ParameterField id="org-cd" label="Kabel-Ø (mm)">
              <NumberField id="org-cd" {...ORGANIZER_PARAMETER_BOUNDS.cableDiameterMm} unit="mm" value={params.cableDiameterMm ?? 5.5} onValue={(v) => set({ cableDiameterMm: v })} />
            </ParameterField>
          </div>
          <ParameterField id="org-ms" label="Befestigung">
            <select id="org-ms" className="fnx-select" value={params.mountStyle || "screw_tabs"} onChange={(e) => set({ mountStyle: e.target.value })}>
              <option value="screw_tabs">M4-Schraublaschen links &amp; rechts</option>
              <option value="adhesive_flat">Glatte Klebebasis (3M VHB)</option>
              <option value="desk_clamp">Tischkanten-Klemme (ohne Bohren)</option>
            </select>
          </ParameterField>
          {params.mountStyle === "desk_clamp" && (
            <ParameterField id="org-dt" label="Tischplattenstärke (mm)">
              <NumberField id="org-dt" {...ORGANIZER_PARAMETER_BOUNDS.deskThicknessMm} unit="mm" value={params.deskThicknessMm ?? 22} onValue={(v) => set({ deskThicknessMm: v })} />
            </ParameterField>
          )}
        </>
      )}

      {(fam === "cable_tag" || fam === "drawer_label_clip") && (
        <div className="fnx-grid fnx-grid-2">
          <ParameterField id="org-lw" label="Schildbreite (mm)">
            <NumberField id="org-lw" {...ORGANIZER_PARAMETER_BOUNDS.labelWidthMm} unit="mm" value={params.labelWidthMm ?? 58} onValue={(v) => set({ labelWidthMm: v })} />
          </ParameterField>
          <ParameterField id="org-lh" label="Schildhöhe (mm)">
            <NumberField id="org-lh" {...ORGANIZER_PARAMETER_BOUNDS.labelHeightMm} unit="mm" value={params.labelHeightMm ?? 20} onValue={(v) => set({ labelHeightMm: v })} />
          </ParameterField>
        </div>
      )}

      {(fam === "pill_box" || fam === "pill_cutter") && <PillFields params={params} geometry={geometry ?? null} set={set} />}

      {fam === "drawer_label_clip" && (
        <ParameterField id="org-cw" label="Kisten- / Regal-Wandstärke (mm)">
          <NumberField id="org-cw" {...ORGANIZER_PARAMETER_BOUNDS.clipWallThicknessMm} unit="mm" value={params.clipWallThicknessMm ?? 3.2} onValue={(v) => set({ clipWallThicknessMm: v })} />
        </ParameterField>
      )}

      {(fam === "gridfinity_bin" || fam === "skadis_shelf" || fam === "cable_tag" || fam === "drawer_label_clip" || fam === "pill_cutter") && (
        <ParameterField id="org-lbl" label="Beschriftung (optional)">
          <input
            id="org-lbl"
            className="fnx-input"
            maxLength={24}
            placeholder="z. B. M3 · M4 oder ROUTER"
            value={params.labelText ?? ""}
            onChange={(e) => set({ labelText: e.target.value })}
          />
        </ParameterField>
      )}
      <TextFontField id="org-font" params={params} show={["gridfinity_bin", "skadis_shelf", "cable_tag", "drawer_label_clip", "pill_cutter"].includes(fam) && Boolean(params.labelText)} onChange={onChange} />
      {/* Pill boxes and tablet splitters always have their label level with the surface; a cable tag never is without one */}
      {(fam === "cable_tag" || (["gridfinity_bin", "skadis_shelf", "drawer_label_clip"].includes(fam) && Boolean(params.labelText))) && (
        <ReliefField id="org-relief" params={params} onChange={onChange} />
      )}

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="org-c1" label="Körperfarbe">
          <input id="org-c1" type="color" style={{ width: "100%", height: 40 }} value={params.materials?.bodyHex || "#1E293B"} onChange={(e) => setMat("bodyHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="org-c2" label="Schriftfarbe">
          <input id="org-c2" type="color" style={{ width: "100%", height: 40 }} value={params.materials?.labelHex || "#F97316"} onChange={(e) => setMat("labelHex", e.target.value)} />
        </ParameterField>
      </div>
    </div>
  );
}

// ============================================================================
// SHARED CSV SERIES PANEL FOR ORGANIZER CLIPS/TAGS & DIN / WIFI-QR SIGNS
// ============================================================================

const ORG_CSV_PRESETS: Array<{ label: string; csv: string }> = [
  {
    label: "🔌 Kabel-Tags (Schreibtisch)",
    csv: "Nummer;Beschriftung;Menge\n01;HDMI 1;1\n02;USB-C DOCK;1\n03;MONITOR L;1\n04;NAS LAN;1\n05;3D-DRUCKER;1\n06;ROUTER;1",
  },
  {
    label: "📦 Eurobox- & Schubladen-Clips",
    csv: "Nummer;Beschriftung;Breite_mm;Menge\n01;M3 SCHRAUBEN;58;2\n02;M4 MUTTERN;58;2\n03;WAGO 221;58;1\n04;DÜBEL 6MM;58;1\n05;KABELBINDER;64;1",
  },
];

const DIN_CSV_PRESETS: Array<{ label: string; csv: string }> = [
  {
    label: "⚠️ Werkstatt-Schilderserie",
    csv: "Nummer;DIN;Haupttext;Unterzeile;Menge\n01;W017;HEISSE DÜSE;3D-DRUCKER LÄUFT;1\n02;W012;HOCHSPANNUNG;SCHALTSCHRANK;1\n03;M004;SCHUTZBRILLE;TRAGEN PFLICHT;1\n04;P002;RAUCHEN VERBOTEN;WERKSTATT;1",
  },
  {
    label: "📶 Gäste-WLAN-QR-Serie",
    csv: "Nummer;WLAN;Passwort;Haupttext;Unterzeile;Menge\n01;Gast-Studio-1;Studio2026!;GÄSTE-WLAN 1;EINFACH SCANNEN;1\n02;Gast-Studio-2;Werkstatt26!;GÄSTE-WLAN 2;EINFACH SCANNEN;1",
  },
];

const TAG_SERIES_SAMPLES: Record<string, string[]> = { name: ["Anna", "Ben", "Clara"], nummer: ["7", "11", "23"], team: ["Blau", "Blau", "Rot"], datum: ["12.06.2027", "12.06.2027", "12.06.2027"] };

/** A table that fits the tag: the columns its texts ask for or, without any, a name or the address of a code. */
function tagSeriesSample(params: Record<string, any>): string {
  const { texts, codes, placeholders } = tagSeriesFields(params);
  const columns = placeholders.length ? placeholders : [...(texts.length || !codes.length ? ["Name"] : []), ...(codes.length ? ["QR"] : [])];
  const cell = (column: string, i: number) => TAG_SERIES_SAMPLES[seriesKey(column)]?.[i] ?? (column === "QR" ? `https://example.org/${i + 1}` : `${column} ${i + 1}`);
  return [[...columns, "Anzahl"].join(";"), ...[0, 1, 2].map((i) => [...columns.map((c) => cell(c, i)), i === 1 ? "2" : "1"].join(";"))].join("\n");
}

const BATCH_TEXTS = {
  "organizer-systems": {
    heading: "Serie aus einer Tabelle (Kabel-Markierer, Schubladen- und Kisten-Clips)",
    intro: "Ein beschrifteter Clip je Zeile. Zeilen mit Fehlern werden übersprungen, alle anderen landen zusammen in einer ZIP-Datei.",
    title: "Organizer-CSV-Serie",
  },
  "din-signs": {
    heading: "Schilderserie aus einer Tabelle (Warn-, Hinweis- und WLAN-Schilder)",
    intro: "Ein Schild je Zeile, entweder mit Zeichen-Code (W001 bis H011) oder mit WLAN-Zugang als QR-Code. Spalten: Nummer;DIN;Haupttext;Unterzeile;WLAN;Passwort;Menge.",
    title: "Schilder-CSV-Serie",
  },
  "keychain-tags": {
    heading: "Namensserie",
    intro: "Ein Anhänger je Zeile. Die Spalte „Name“ ersetzt den Text, „QR“ den Inhalt des QR-Codes, „Anzahl“ druckt mehrere. Für weitere Angaben schreibst du den Spaltennamen in geschweiften Klammern in einen Text des Anhängers, zum Beispiel {Nummer} oder {Team}.",
    title: "Anhänger-Serie",
  },
} as const;

export function ModuleCsvBatchPanel({
  projectId,
  onBeforeRun,
  moduleId,
  params,
}: {
  projectId: string;
  /** The server works with the saved version, so the one on screen has to be saved first. */
  onBeforeRun: () => Promise<boolean>;
  moduleId: keyof typeof BATCH_TEXTS;
  params: Record<string, any>;
}) {
  const isOrg = moduleId === "organizer-systems";
  const isTag = moduleId === "keychain-tags";
  const labels = BATCH_TEXTS[moduleId];
  const presets = isOrg ? ORG_CSV_PRESETS : isTag ? [] : DIN_CSV_PRESETS;
  const sample = isTag ? tagSeriesSample(params) : "";
  const defaultCsv = isTag ? sample : isOrg
    ? params?.organizerFamily === "drawer_label_clip"
      ? ORG_CSV_PRESETS[1]!.csv
      : ORG_CSV_PRESETS[0]!.csv
    : params?.wifiQrEnabled
      ? DIN_CSV_PRESETS[1]!.csv
      : DIN_CSV_PRESETS[0]!.csv;

  // Names that came with an opened project file of the Keychain Forge
  const [typedCsv, setCsvText] = React.useState<string | null>(() => (isTag ? pendingSeriesCsv(projectId) : null));
  React.useEffect(() => clearPendingSeriesCsv(projectId), [projectId]);
  // Until it is changed, the sample follows the texts of the tag
  const csvText = typedCsv ?? defaultCsv;
  const fields = isTag ? tagSeriesFields(params) : null;
  const [plates, setPlates] = React.useState(isTag);
  const bed = getPrinterProfile(params?.printerProfileId).nominalVolumeMm;
  const [format, setFormat] = React.useState<"stl" | "3mf">("3mf");
  const [preview, setPreview] = React.useState<any>(null);
  const [batchResult, setBatchResult] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    readTextFile(file).then(setCsvText, () => setErr("Die Datei konnte nicht gelesen werden."));
  };

  const runPreview = async () => {
    setBusy(true);
    setErr("");
    try {
      if (!(await onBeforeRun())) throw new Error("Bitte speichere zuerst deine Änderungen am Projekt.");
      const res = await apiRequest(`/projects/${encodeURIComponent(projectId)}/csv-batch/preview`, {
        method: "POST",
        body: JSON.stringify({ csvText, format }),
      });
      setPreview(res);
      setBatchResult(null);
    } catch (e: any) {
      setErr(e?.message || "CSV-Vorschau fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  };

  const runBatch = async () => {
    setBusy(true);
    setErr("");
    try {
      if (!(await onBeforeRun())) throw new Error("Bitte speichere zuerst deine Änderungen am Projekt.");
      const res = await apiRequest(`/projects/${encodeURIComponent(projectId)}/csv-batch/run`, {
        method: "POST",
        body: JSON.stringify({
          title: labels.title,
          format,
          csvText,
          plates: plates && format === "3mf",
        }),
      });
      setBatchResult(res);
    } catch (e: any) {
      setErr(e?.message || "CSV-Serienexport fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  };

  const rowRemark = (r: any) => r.issues?.find((i: any) => i.severity === (r.status === "valid" ? "warning" : "blocker"));
  /** Full sentences do not fit into a column of the table; equal ones are named once. */
  const remarks: Array<[string, string]> = [];
  if (preview && !batchResult) {
    const lines = new Map<string, number[]>();
    for (const r of preview.rows ?? []) {
      const issue = rowRemark(r);
      if (!issue) continue;
      const text = issueReasonText(issue);
      lines.set(text, [...(lines.get(text) ?? []), r.rowIndex]);
    }
    for (const [text, rows] of lines) {
      remarks.push([text, `${rows.length === 1 ? "Zeile" : "Zeilen"} ${rows.slice(0, 5).join(", ")}${rows.length > 5 ? ` und ${rows.length - 5} weitere` : ""}: ${text}`]);
    }
  }
  const reports: Array<[string, string, any[]]> = [
    ...(batchResult?.invalidRowReports ?? []).map((r: any) => [r.rowKey, `Zeile ${r.rowIndex} fehlt`, r.issues]),
    ...(batchResult?.rowRemarks ?? []).map((r: any) => [`${r.rowKey}-remark`, `Zeile ${r.rowIndex}`, r.issues]),
    ...(batchResult?.items ?? []).filter((i: any) => i.issues?.length).map((i: any) => [i.itemId, i.status === "failed" ? `${i.filename} fehlt` : i.filename, i.issues]),
  ];

  return (
    <Card>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>
              {labels.heading}
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--fnx-text-muted)" }}>
              {labels.intro}
            </p>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <select
              aria-label="Serien-Exportformat"
              className="fnx-select"
              style={{ width: "auto" }}
              value={format}
              onChange={(e) => setFormat(e.target.value === "stl" ? "stl" : "3mf")}
            >
              <option value="3mf">Mehrfarb-3MF (ZIP)</option>
              <option value="stl">STL (ZIP)</option>
            </select>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,text/csv"
              onChange={handleCsvUpload}
              style={{ display: "none" }}
            />
            <Button size="sm" onClick={() => fileRef.current?.click()}>📂 CSV laden</Button>
          </div>
        </div>

        {fields && !fields.texts.length && !fields.codes.length && (
          <p role="status" style={{ margin: 0, fontSize: 13.5 }}>Dieser Anhänger hat noch keinen Text und keinen QR-Code. Lege im Gestaltungsfenster einen an, dann lässt er sich als Serie drucken.</p>
        )}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {isTag && typedCsv !== null && typedCsv !== sample && <Button size="sm" onClick={() => setCsvText(null)}>Beispieltabelle einsetzen</Button>}
          {presets.map((pr) => (
            <Button key={pr.label} size="sm" onClick={() => setCsvText(pr.csv)}>
              Vorlage: {pr.label}
            </Button>
          ))}
        </div>

        <textarea
          className="fnx-input"
          rows={5}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          aria-label="CSV-Seriendaten"
        />

        {format === "3mf" && (
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 14, cursor: "pointer" }}>
            <input type="checkbox" checked={plates} onChange={(e) => setPlates(e.target.checked)} style={{ marginTop: 3 }} />
            <span>Fertig gefüllte Druckplatten dazulegen ({bed[0]} × {bed[1]} mm, wie im Projekt gewählt)</span>
          </label>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Button size="sm" disabled={busy} onClick={runPreview}>
            Vorschau &amp; Zeilenprüfung
          </Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={runBatch}>
            {busy ? "Erzeuge Serie …" : `Serie als ${format.toUpperCase()}-ZIP erzeugen`}
          </Button>
          {batchResult?.batchId && (
            <Button
              size="sm"
              onClick={() => {
                window.location.href = `/api/v1/batches/${encodeURIComponent(batchResult.batchId)}/download`;
              }}
            >
              {isTag ? "ZIP herunterladen" : `⬇ Batch-ZIP herunterladen (${batchResult.succeededCount} OK / ${batchResult.failedCount} Fehler)`}
            </Button>
          )}
        </div>

        {batchResult && (
          <div role="status" style={{ fontSize: 13.5, display: "grid", gap: 4 }}>
            <span>
              {batchResult.succeededCount === 1 ? "1 Stück fertig" : `${batchResult.succeededCount} Stück fertig`}
              {batchResult.manifest?.plates?.length ? `, verteilt auf ${batchResult.manifest.plates.length === 1 ? "eine Druckplatte" : `${batchResult.manifest.plates.length} Druckplatten`}` : ""}.
            </span>
            {batchResult.manifest?.notOnPlate?.length > 0 && <span>{batchResult.manifest.notOnPlate.length} Stück sind größer als die Druckplatte und liegen nur einzeln bei.</span>}
            {batchResult.manifest?.singleFiles === false && <span>Für die Einzeldateien war im ZIP kein Platz mehr. Enthalten sind die Druckplatten.</span>}
            {reports.slice(0, 12).map(([key, name, issues]: any) => {
              const issue = issues?.find((i: any) => i.severity === "blocker") ?? issues?.[0];
              return <span key={key}>{name}{issue ? `: ${issueReasonText(issue)}` : ""}</span>;
            })}
            {reports.length > 12 && <span>und {reports.length - 12} weitere</span>}
          </div>
        )}

        {err && <div role="alert" style={{ color: "var(--fnx-error)", fontSize: 13 }}>{err}</div>}

        {(batchResult ?? preview) && ((batchResult?.previewSummary ?? preview)?.notes ?? []).map((note: string) => (
          <p key={note} role="status" style={{ margin: 0, fontSize: 13.5 }}>{note}</p>
        ))}

        {remarks.length > 0 && (
          <div role="status" style={{ display: "grid", gap: 4, fontSize: 13.5, overflowWrap: "anywhere" }}>
            {remarks.slice(0, 12).map(([key, text]) => <span key={key}>{text}</span>)}
            {remarks.length > 12 && <span>und {remarks.length - 12} weitere</span>}
          </div>
        )}

        {preview && (
          <DataTable
            rows={preview.rows || []}
            columns={[
              { key: "row", header: "Zeile", render: (r: any) => `#${r.rowIndex}` },
              { key: "file", header: "Dateiname", render: (r: any) => <code>{r.filename}</code> },
              { key: "label", header: "Inhalt", render: (r: any) => r.labelPreview || "—" },
              { key: "qty", header: "Menge", render: (r: any) => r.quantity },
              {
                key: "status",
                header: "Status",
                render: (r: any) => {
                  const valid = r.status === "valid";
                  const remark = rowRemark(r);
                  return <Badge tone={!valid ? "error" : remark ? "warn" : "ok"}>{!valid ? "Fehler" : remark ? "Hinweis" : "OK"}</Badge>;
                },
              },
            ]}
          />
        )}
      </div>
    </Card>
  );
}
