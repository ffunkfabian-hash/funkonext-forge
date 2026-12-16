import React from "react";
import type { GeometryResult } from "@funkonext/contracts";
import { Badge, Button, Card, DataTable, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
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
  warning: "⚠️ Warnzeichen (W001–W029)",
  prohibition: "🚫 Verbotszeichen (P001–P031)",
  mandatory: "🔵 Gebotszeichen (M001–M025)",
  rescue: "🟢 Rettungs- & Brandschutzzeichen (E / F)",
  info: "ℹ️ Hinweisschilder & Alltag (H001–H011)",
};

const FALLBACK_DIN_PICTOGRAMS: DinPictogramOption[] = [
  { id: "hot_surface", code: "W017", label: "W017 · Heiße Oberfläche / 3D-Düse", caption: "HEISSE DÜSE", sub: "3D-DRUCKER LÄUFT", group: "warning" },
  { id: "electricity", code: "W012", label: "W012 · Elektrische Spannung (Blitz)", caption: "HOCHSPANNUNG", sub: "LEBENSGEFAHR", group: "warning" },
  { id: "laser", code: "W004", label: "W004 · Warnung vor Laserstrahl", caption: "LASERSTRAHL", sub: "SCHUTZBRILLE PFLICHT", group: "warning" },
  { id: "exclamation", code: "W001", label: "W001 · Allgemeines Warnzeichen (!)", caption: "ACHTUNG GEFAHR", sub: "VORSICHT", group: "warning" },
  { id: "no_smoking", code: "P002", label: "P002 · Rauchen verboten", caption: "RAUCHEN VERBOTEN", sub: "NICHTRAUCHERZONE", group: "prohibition" },
  { id: "no_entry", code: "P006", label: "P006 · Zutritt für Unbefugte verboten", caption: "ZUTRITT VERBOTEN", sub: "NUR FÜR BEFUGTE", group: "prohibition" },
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

  const subs = Array.from(new Set(templates.map((t) => t.subcategory)));
  const visible = subFilter === "all" ? templates : templates.filter((t) => t.subcategory === subFilter);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div>
          <Badge tone="ok">⚠️ ASR A1.3 / ISO 7010 · 104 3D-Piktogramme · Mehrfarb-3MF</Badge>
          <h1 style={{ margin: "6px 0 4px" }}>DIN-, Gefahren- &amp; Hinweisschilder</h1>
          <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
            Komplette 104-Zeichen-Bibliothek: Warnzeichen (W), Verbote (P), Gebote (M), Rettung &amp; Brandschutz (E/F) sowie Alltagshinweise (H) als eigene CC0-3D-Vektorgrafiken.
          </p>
        </div>
        <Button size="sm" onClick={onBack}>← Zur Übersicht</Button>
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
                src={`/api/v1/studio/templates/${encodeURIComponent(tpl.slug)}/thumbnail.png?v=v5`}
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
                  {busyId === tpl.templateId ? "Starte …" : "Schild im Studio öffnen →"}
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
  const num = (raw: string, fb: number) => {
    const n = Number(raw.replace(",", "."));
    return Number.isFinite(n) ? n : fb;
  };

  const q = pictoQuery.trim().toLowerCase();
  const filteredPictos = q
    ? pictograms.filter(
        (p) =>
          p.label.toLowerCase().includes(q) ||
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
      set({
        pictogram: nextId,
        signKind: spec.group,
        materials: nextMaterials,
        customSvg: "",
        customSvgName: "",
      });
      return;
    }
    set({ pictogram: nextId, customSvg: "", customSvgName: "" });
  };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <ParameterField id="din-kind" label="Schild-Art (DIN / ISO 7010)">
        <select
          id="din-kind"
          className="fnx-select"
          value={params.signKind || "warning"}
          onChange={(e) => {
            const nextKind = e.target.value;
            set({ signKind: nextKind, materials: DIN_COLOR_PRESETS[nextKind] || params.materials });
          }}
        >
          {Object.entries(DIN_KIND_LABELS).map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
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

      <ParameterField id="din-picto" label="3D-Piktogramm (ASR A1.3 / ISO 7010 & Alltag)">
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
        Hinweis: Eigene prozedurale CC0-3D-Vektorgrafiken, inspiriert von DIN EN ISO 7010 / ASR A1.3 — ideal für Werkstatt, Hobby &amp; Privatbereich (keine amtlich zertifizierte Sicherheitskennzeichnung).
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
                    ? "✓ Digitaler QR-Rücklesetest bestanden"
                    : "✕ QR-Rücklesetest fehlgeschlagen"}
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
        </>
      )}

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="din-w" label="Breite / Ø (mm)">
          <input id="din-w" className="fnx-input" type="number" min={45} max={220} step={2} value={params.widthMm ?? 92} onChange={(e) => set({ widthMm: num(e.target.value, 92) })} />
        </ParameterField>
        {(params.signKind === "rescue" || params.signKind === "info") && (
          <ParameterField id="din-h" label="Höhe (mm)">
            <input id="din-h" className="fnx-input" type="number" min={36} max={220} step={2} value={params.heightMm ?? 64} onChange={(e) => set({ heightMm: num(e.target.value, 64) })} />
          </ParameterField>
        )}
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="din-pt" label="Plattenstärke (mm)">
          <input id="din-pt" className="fnx-input" type="number" min={1.6} max={8} step={0.2} value={params.plateThicknessMm ?? 2.6} onChange={(e) => set({ plateThicknessMm: num(e.target.value, 2.6) })} />
        </ParameterField>
        <ParameterField id="din-rh" label="Reliefhöhe (mm)">
          <input id="din-rh" className="fnx-input" type="number" min={0.4} max={2.5} step={0.2} value={params.reliefHeightMm ?? 0.8} onChange={(e) => set({ reliefHeightMm: num(e.target.value, 0.8) })} />
        </ParameterField>
      </div>

      <ParameterField id="din-mount" label="Befestigung">
        <select id="din-mount" className="fnx-select" value={params.mountingKind || "corner_holes"} onChange={(e) => set({ mountingKind: e.target.value })}>
          <option value="corner_holes">Schraublöcher (M4 in Ecken)</option>
          <option value="magnet_pockets">Magnettaschen (Rückseite 6×2 mm)</option>
          <option value="hanging_top">Aufhängeloch oben</option>
          <option value="none">Glatte Rückseite (Klebeband)</option>
        </select>
      </ParameterField>

      <div className="fnx-grid fnx-grid-3">
        <ParameterField id="din-c1" label="Grundplatte">
          <input id="din-c1" type="color" style={{ width: "100%", height: 38 }} value={params.materials?.plateHex || "#FACC15"} onChange={(e) => setMat("plateHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="din-c2" label="Rahmen / Ring">
          <input id="din-c2" type="color" style={{ width: "100%", height: 38 }} value={params.materials?.borderHex || "#111827"} onChange={(e) => setMat("borderHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="din-c3" label="Symbol & Text">
          <input id="din-c3" type="color" style={{ width: "100%", height: 38 }} value={params.materials?.symbolHex || "#111827"} onChange={(e) => setMat("symbolHex", e.target.value)} />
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
  skadis_hook: "🪝 Skådis Lochwand-Haken (5×15 mm)",
  skadis_shelf: "📥 Skådis Ablagebox (40 mm Raster)",
  cable_clip: "🔌 Kabel-Clip / Kabelkamm",
  cable_tag: "🏷️ Kabel-Markierfahne (Kabelbinder)",
  drawer_label_clip: "📎 Schubladen- & Eurobox-Labelclip",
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

  const subs = Array.from(new Set(templates.map((t) => t.subcategory)));
  const visible = subFilter === "all" ? templates : templates.filter((t) => t.subcategory === subFilter);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div>
          <Badge tone="ok">📐 Gridfinity 42 mm · IKEA Skådis · Kabel- &amp; Kisten-Clips</Badge>
          <h1 style={{ margin: "6px 0 4px" }}>Ordnung, Gridfinity, Skådis &amp; Kabel</h1>
          <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
            Maßgeschneiderte Gridfinity-Boxen &amp; Grundplatten, liegend druckbare Skådis-Haken &amp; Ablagen, Kabel-Kämme, Kabel-Markierer und Eurobox-Clips.
          </p>
        </div>
        <Button size="sm" onClick={onBack}>← Zur Übersicht</Button>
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
                src={`/api/v1/studio/templates/${encodeURIComponent(tpl.slug)}/thumbnail.png?v=v5`}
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
                  {busyId === tpl.templateId ? "Starte …" : "Im Studio öffnen →"}
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export function OrganizerParameterPanel({
  params,
  onChange,
}: {
  params: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
}) {
  const set = (patch: Record<string, unknown>) => onChange({ ...params, ...patch });
  const setMat = (k: string, v: string) => onChange({ ...params, materials: { ...(params.materials || {}), [k]: v } });
  const num = (raw: string, fb: number) => {
    const n = Number(raw.replace(",", "."));
    return Number.isFinite(n) ? n : fb;
  };
  const fam = params.organizerFamily || "gridfinity_bin";

  return (
    <div style={{ display: "grid", gap: 12 }}>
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
              <input id="org-ux" className="fnx-input" type="number" min={1} max={5} step={1} value={params.unitsX ?? 2} onChange={(e) => set({ unitsX: num(e.target.value, 2) })} />
            </ParameterField>
            <ParameterField id="org-uy" label="Raster Y (42 mm)">
              <input id="org-uy" className="fnx-input" type="number" min={1} max={5} step={1} value={params.unitsY ?? 1} onChange={(e) => set({ unitsY: num(e.target.value, 1) })} />
            </ParameterField>
          </div>
          {fam === "gridfinity_bin" && (
            <>
              <div className="fnx-grid fnx-grid-3">
                <ParameterField id="org-hu" label="Höhe (U · 7 mm)">
                  <input id="org-hu" className="fnx-input" type="number" min={2} max={8} step={1} value={params.heightUnits ?? 4} onChange={(e) => set({ heightUnits: num(e.target.value, 4) })} />
                </ParameterField>
                <ParameterField id="org-dx" label="Trenner X">
                  <input id="org-dx" className="fnx-input" type="number" min={0} max={3} step={1} value={params.dividersX ?? 1} onChange={(e) => set({ dividersX: num(e.target.value, 1) })} />
                </ParameterField>
                <ParameterField id="org-dy" label="Trenner Y">
                  <input id="org-dy" className="fnx-input" type="number" min={0} max={3} step={1} value={params.dividersY ?? 0} onChange={(e) => set({ dividersY: num(e.target.value, 0) })} />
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
              <input id="org-ring" className="fnx-input" type="number" min={12} max={46} step={1} value={params.ringDiameterMm ?? 22} onChange={(e) => set({ ringDiameterMm: num(e.target.value, 22) })} />
            </ParameterField>
          ) : (
            <ParameterField id="org-hlen" label="Ausladung / Hakenlänge (mm)">
              <input id="org-hlen" className="fnx-input" type="number" min={16} max={65} step={2} value={params.hookLengthMm ?? 34} onChange={(e) => set({ hookLengthMm: num(e.target.value, 34) })} />
            </ParameterField>
          )}
        </>
      )}

      {fam === "skadis_shelf" && (
        <div className="fnx-grid fnx-grid-3">
          <ParameterField id="org-sw" label="Breite (mm)">
            <input id="org-sw" className="fnx-input" type="number" min={48} max={160} step={2} value={params.shelfWidthMm ?? 92} onChange={(e) => set({ shelfWidthMm: num(e.target.value, 92) })} />
          </ParameterField>
          <ParameterField id="org-sd" label="Tiefe (mm)">
            <input id="org-sd" className="fnx-input" type="number" min={34} max={80} step={2} value={params.shelfDepthMm ?? 52} onChange={(e) => set({ shelfDepthMm: num(e.target.value, 52) })} />
          </ParameterField>
          <ParameterField id="org-sh" label="Höhe (mm)">
            <input id="org-sh" className="fnx-input" type="number" min={26} max={85} step={2} value={params.shelfHeightMm ?? 42} onChange={(e) => set({ shelfHeightMm: num(e.target.value, 42) })} />
          </ParameterField>
        </div>
      )}

      {fam === "cable_clip" && (
        <>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="org-sc" label="Anzahl Kabel-Kanäle">
              <input id="org-sc" className="fnx-input" type="number" min={1} max={6} step={1} value={params.slotCount ?? 4} onChange={(e) => set({ slotCount: num(e.target.value, 4) })} />
            </ParameterField>
            <ParameterField id="org-cd" label="Kabel-Ø (mm)">
              <input id="org-cd" className="fnx-input" type="number" min={3.5} max={12} step={0.5} value={params.cableDiameterMm ?? 5.5} onChange={(e) => set({ cableDiameterMm: num(e.target.value, 5.5) })} />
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
              <input id="org-dt" className="fnx-input" type="number" min={14} max={38} step={1} value={params.deskThicknessMm ?? 22} onChange={(e) => set({ deskThicknessMm: num(e.target.value, 22) })} />
            </ParameterField>
          )}
        </>
      )}

      {(fam === "cable_tag" || fam === "drawer_label_clip") && (
        <div className="fnx-grid fnx-grid-2">
          <ParameterField id="org-lw" label="Schildbreite (mm)">
            <input id="org-lw" className="fnx-input" type="number" min={32} max={95} step={2} value={params.labelWidthMm ?? 58} onChange={(e) => set({ labelWidthMm: num(e.target.value, 58) })} />
          </ParameterField>
          <ParameterField id="org-lh" label="Schildhöhe (mm)">
            <input id="org-lh" className="fnx-input" type="number" min={14} max={32} step={1} value={params.labelHeightMm ?? 20} onChange={(e) => set({ labelHeightMm: num(e.target.value, 20) })} />
          </ParameterField>
        </div>
      )}

      {fam === "drawer_label_clip" && (
        <ParameterField id="org-cw" label="Kisten- / Regal-Wandstärke (mm)">
          <input id="org-cw" className="fnx-input" type="number" min={1.6} max={9} step={0.2} value={params.clipWallThicknessMm ?? 3.2} onChange={(e) => set({ clipWallThicknessMm: num(e.target.value, 3.2) })} />
        </ParameterField>
      )}

      {(fam === "gridfinity_bin" || fam === "skadis_shelf" || fam === "cable_tag" || fam === "drawer_label_clip") && (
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

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="org-c1" label="Körperfarbe">
          <input id="org-c1" type="color" style={{ width: "100%", height: 38 }} value={params.materials?.bodyHex || "#1E293B"} onChange={(e) => setMat("bodyHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="org-c2" label="Schriftfarbe">
          <input id="org-c2" type="color" style={{ width: "100%", height: 38 }} value={params.materials?.labelHex || "#F97316"} onChange={(e) => setMat("labelHex", e.target.value)} />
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
    label: "⚠️ Werkstatt-DIN-Serie",
    csv: "Nummer;DIN;Haupttext;Unterzeile;Menge\n01;W017;HEISSE DÜSE;3D-DRUCKER LÄUFT;1\n02;W012;HOCHSPANNUNG;SCHALTSCHRANK;1\n03;M004;SCHUTZBRILLE;TRAGEN PFLICHT;1\n04;P002;RAUCHEN VERBOTEN;WERKSTATT;1",
  },
  {
    label: "📶 Gäste-WLAN-QR-Serie",
    csv: "Nummer;WLAN;Passwort;Haupttext;Unterzeile;Menge\n01;Gast-Studio-1;Studio2026!;GÄSTE-WLAN 1;EINFACH SCANNEN;1\n02;Gast-Studio-2;Werkstatt26!;GÄSTE-WLAN 2;EINFACH SCANNEN;1",
  },
];

export function ModuleCsvBatchPanel({
  projectId,
  moduleId,
  params,
}: {
  projectId: string;
  moduleId: "organizer-systems" | "din-signs";
  params: Record<string, any>;
}) {
  const isOrg = moduleId === "organizer-systems";
  const presets = isOrg ? ORG_CSV_PRESETS : DIN_CSV_PRESETS;
  const defaultCsv = isOrg
    ? params?.organizerFamily === "drawer_label_clip"
      ? ORG_CSV_PRESETS[1]!.csv
      : ORG_CSV_PRESETS[0]!.csv
    : params?.wifiQrEnabled
      ? DIN_CSV_PRESETS[1]!.csv
      : DIN_CSV_PRESETS[0]!.csv;

  const [csvText, setCsvText] = React.useState(defaultCsv);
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
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setCsvText(reader.result);
    };
    reader.readAsText(file, "utf-8");
  };

  const runPreview = async () => {
    setBusy(true);
    setErr("");
    try {
      const res = await apiRequest(`/projects/${encodeURIComponent(projectId)}/csv-batch/preview`, {
        method: "POST",
        body: JSON.stringify({ csvText, format }),
      });
      setPreview(res);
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
      const res = await apiRequest(`/projects/${encodeURIComponent(projectId)}/csv-batch/run`, {
        method: "POST",
        body: JSON.stringify({
          title: isOrg ? "Organizer-CSV-Serie" : "DIN-Schilder-CSV-Serie",
          format,
          csvText,
        }),
      });
      setBatchResult(res);
    } catch (e: any) {
      setErr(e?.message || "CSV-Serienexport fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>
              {isOrg
                ? "CSV-Serienerstellung (Kabel-Markierer & Schubladen-/Eurobox-Clips)"
                : "CSV-Serienerstellung (DIN-, Hinweis- & WLAN-QR-Schilder)"}
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--fnx-text-muted)" }}>
              {isOrg
                ? "Erzeugt in einem Durchgang beliebig viele beschriftete Kabel-Tags oder Kisten-Clips mit kollisionsfreien Dateinamen, Teilfehler-Isolation & ZIP-Manifest."
                : "Erzeugt ganze Serien aus DIN-Codes (W001–H011) oder Gäste-WLAN-QR-Schildern (Spalten: Nummer;DIN;Haupttext;Unterzeile;WLAN;Passwort;Menge)."}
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

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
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
              ⬇ Batch-ZIP herunterladen ({batchResult.succeededCount} OK / {batchResult.failedCount} Fehler)
            </Button>
          )}
        </div>

        {err && <div role="alert" style={{ color: "var(--fnx-error)", fontSize: 13 }}>{err}</div>}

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
                render: (r: any) => (
                  <Badge tone={r.status === "valid" ? "ok" : "error"}>
                    {r.status === "valid" ? "OK" : r.issues?.[0]?.messageKey || "Ungültig"}
                  </Badge>
                ),
              },
            ]}
          />
        )}
      </div>
    </Card>
  );
}
