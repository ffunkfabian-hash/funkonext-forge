import React from "react";
import type { GeometryResult } from "@funkonext/contracts";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { SvgUploadControl } from "./SvgUploadControl.js";

const PRINTER_OPTIONS = [
  { id: "bambu-a1-mini", label: "Bambu Lab A1 mini (180×180 mm · offen)" },
  { id: "bambu-p1s", label: "Bambu Lab P1S / X1C (256×256 mm · eingehaust)" },
  { id: "prusa-mk4", label: "Prusa MK4 (250×210 mm · offen)" },
  { id: "generic-220", label: "Standard-FDM (220×220 mm · offen)" },
];

const MATERIAL_OPTIONS = [
  { id: "PLA", label: "PLA (Standard · einfach & steif)" },
  { id: "PETG", label: "PETG (zäh, outdoor- & klickgeeignet)" },
  { id: "TPU_95A", label: "TPU 95A (flexibel · Stempel/Polster)" },
  { id: "ASA", label: "ASA (UV- & wetterfest · Bauraum nötig)" },
];

const ICON_OPTIONS: Array<{ id: string; label: string; group: string }> = [
  { id: "", label: "— Kein Symbol —", group: "Ohne" },
  { id: "strawberry", label: "🍓 Erdbeere", group: "Garten & Kräuter" },
  { id: "tomato", label: "🍅 Tomate", group: "Garten & Kräuter" },
  { id: "chili", label: "🌶️ Chili / Peperoni", group: "Garten & Kräuter" },
  { id: "leaf_herb", label: "🌿 Kräuterblatt", group: "Garten & Kräuter" },
  { id: "flower", label: "🌸 Blume / Blüte", group: "Garten & Kräuter" },
  { id: "sun", label: "☀️ Sonne", group: "Garten & Kräuter" },
  { id: "water_drop", label: "💧 Wassertropfen", group: "Garten & Kräuter" },
  { id: "cactus", label: "🌵 Kaktus", group: "Garten & Kräuter" },
  { id: "carrot", label: "🥕 Karotte", group: "Garten & Kräuter" },
  { id: "coffee_bean", label: "☕ Kaffeebohne", group: "Barista & Craft" },
  { id: "heart", label: "❤️ Herz", group: "Barista & Craft" },
  { id: "star", label: "⭐ Stern", group: "Barista & Craft" },
  { id: "crown", label: "👑 Krone", group: "Barista & Craft" },
  { id: "paw", label: "🐾 Pfote", group: "Barista & Craft" },
  { id: "smiley", label: "😊 Smiley", group: "Barista & Craft" },
  { id: "snowflake", label: "❄️ Schneeflocke", group: "Barista & Craft" },
  { id: "moon", label: "🌙 Halbmond", group: "Barista & Craft" },
  { id: "butterfly", label: "🦋 Schmetterling", group: "Barista & Craft" },
  { id: "cat_face", label: "🐱 Katze", group: "Barista & Craft" },
  { id: "bolt", label: "⚡ Blitz", group: "Alltag & Hobby" },
  { id: "house", label: "🏠 Haus", group: "Alltag & Hobby" },
  { id: "rocket", label: "🚀 Rakete", group: "Alltag & Hobby" },
  { id: "football", label: "⚽ Fußball", group: "Alltag & Hobby" },
  { id: "check_circle", label: "✅ Häkchen / OK", group: "Alltag & Hobby" },
  { id: "warning_hobby", label: "⚠️ Achtung (Alltag)", group: "Alltag & Hobby" },
  { id: "no_entry_hobby", label: "🚫 Stopp (Alltag)", group: "Alltag & Hobby" },
  { id: "shield_crest", label: "🛡️ Vereins-Wappen (Schild)", group: "Sport & Verein (CC0)" },
  { id: "diamond_crest", label: "💠 Rauten-Wappen", group: "Sport & Verein (CC0)" },
  { id: "trophy_cup", label: "🏆 Pokal / Trophäe", group: "Sport & Verein (CC0)" },
  { id: "laurel_wreath", label: "🏅 Meister- & Siegerkranz", group: "Sport & Verein (CC0)" },
  { id: "whistle", label: "📣 Schiedsrichter-Pfeife", group: "Sport & Verein (CC0)" },
  { id: "basketball", label: "🏀 Basketball", group: "Sport & Verein (CC0)" },
  { id: "tennis_ball", label: "🎾 Tennisball", group: "Sport & Verein (CC0)" },
  { id: "dumbbell", label: "🏋️ Fitness / Hantel", group: "Sport & Verein (CC0)" },
  { id: "bicycle", label: "🚴 Radsport / Fahrrad", group: "Sport & Verein (CC0)" },
  { id: "sailboat", label: "⛵ Segelclub / Boot", group: "Sport & Verein (CC0)" },
  { id: "gamepad", label: "🎮 E-Sports / Gaming", group: "Sport & Verein (CC0)" },
  { id: "music_note", label: "🎵 Musikverein / Note", group: "Sport & Verein (CC0)" },
  { id: "flame_fire", label: "🔥 Feuerwehr / Flamme", group: "Sport & Verein (CC0)" },
  { id: "anchor", label: "⚓ Anker / Hafenclub", group: "Sport & Verein (CC0)" },
];

const BRICK_SWATCHES = [
  "#F97316",
  "#1E293B",
  "#2563EB",
  "#DC2626",
  "#16A34A",
  "#EAB308",
  "#F8FAFC",
  "#7C3AED",
];

function parseNum(raw: string, fallback: number): number {
  const n = Number(raw.replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

function downloadTextBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export function PrinterMaterialPicker({
  printerProfileId,
  materialId,
  onPrinterChange,
  onMaterialChange,
}: {
  printerProfileId?: string;
  materialId?: string;
  onPrinterChange: (v: string) => void;
  onMaterialChange: (v: string) => void;
}) {
  return (
    <div className="fnx-grid fnx-grid-2">
      <ParameterField id="fnx-printer" label="Ziel-Drucker (G2-Prüfung)">
        <select
          id="fnx-printer"
          className="fnx-select"
          value={printerProfileId || "bambu-a1-mini"}
          onChange={(e) => onPrinterChange(e.target.value)}
        >
          {PRINTER_OPTIONS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </ParameterField>
      <ParameterField id="fnx-material" label="Filament / Material">
        <select
          id="fnx-material"
          className="fnx-select"
          value={materialId || "PLA"}
          onChange={(e) => onMaterialChange(e.target.value)}
        >
          {MATERIAL_OPTIONS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </ParameterField>
    </div>
  );
}

/**
 * Shared Honest Quality-Gate (G1/G2/G3/G4), Risk-Class Notice & 2D Plotter Download bar.
 */
export function QualityGateBanner({
  geometry,
  filePrefix = "funkonext_forge",
}: {
  geometry: GeometryResult | null | undefined;
  filePrefix?: string;
}) {
  const meta = (geometry?.metadata || {}) as Record<string, any>;
  const gate = meta.qualityGates as
    | {
        g1Geometry?: string;
        g2Printability?: string;
        g3Slicer?: string;
        g4Physical?: string;
        printerProfileId?: string;
        materialId?: string;
        calibrationFixtureAvailable?: boolean;
      }
    | undefined;
  const risk = meta.riskNotice as { riskClass?: string; title?: string; body?: string } | undefined;
  const plotterSvg = typeof meta.plotterSvg === "string" ? meta.plotterSvg : null;
  const plotterDxf = typeof meta.plotterDxf === "string" ? meta.plotterDxf : null;

  if (!gate && !risk && !plotterSvg) return null;

  const toneFor = (status?: string): "ok" | "warn" | "error" | "neutral" => {
    if (status === "passed") return "ok";
    if (status === "warning") return "warn";
    if (status === "failed") return "error";
    return "neutral";
  };

  const gateBadges = gate && (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <strong style={{ fontSize: 13 }}>Qualitätsstufen:</strong>
        <Badge tone={toneFor(gate.g1Geometry)}>
          G1 Geometrie: {gate.g1Geometry === "passed" ? "Geprüft ✓" : "Fehler"}
        </Badge>
        <Badge tone={toneFor(gate.g2Printability)}>
          G2 Druckbarkeit ({gate.printerProfileId || "Drucker"}):{" "}
          {gate.g2Printability === "passed"
            ? "Passt ✓"
            : gate.g2Printability === "warning"
              ? "Hinweise beachten"
              : "Blockiert"}
        </Badge>
        <Badge tone="neutral">G3 Slicer: Offen (lokal slicen)</Badge>
        <Badge tone="neutral">G4 Praxisdruck: Offen (Testdruck empfohlen)</Badge>
      </div>
      {gate.calibrationFixtureAvailable && (
        <Badge tone="ok">Passprobe / Teststück im Modul verfügbar</Badge>
      )}
    </div>
  );

  const riskBlock = risk && (
    <div
      style={{
        padding: "9px 12px",
        borderRadius: 10,
        background: "var(--fnx-surface-muted)",
        border: "1px solid var(--fnx-border)",
        fontSize: 12.5,
        color: "var(--fnx-text-muted)",
        display: "grid",
        gap: 3,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Badge tone="warn">Hinweis</Badge>
        <strong style={{ color: "var(--fnx-text)" }}>{risk.title}</strong>
      </div>
      <span>{risk.body}</span>
    </div>
  );

  return (
    <Card style={{ display: "grid", gap: 10 }}>
      {plotterSvg && plotterDxf && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "10px 12px",
            borderRadius: 10,
            background: "var(--fnx-accent-soft)",
            border: "1px solid rgba(249, 115, 22, 0.35)",
          }}
        >
          <div style={{ fontSize: 13 }}>
            <strong>2D-Plotter-Schnittbogen bereit (1:1 in mm):</strong> Enthält Ebenen für{" "}
            <code>CUT</code>, <code>SCORE_FOLD</code>, <code>EMBOSS_REF</code> &amp; <code>ALIGNMENT_MARKS</code>.
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Button
              size="sm"
              variant="primary"
              onClick={() => downloadTextBlob(plotterSvg, `${filePrefix}_plotter.svg`, "image/svg+xml;charset=utf-8")}
            >
              ⬇ Plotter-SVG (mm)
            </Button>
            <Button
              size="sm"
              onClick={() => downloadTextBlob(plotterDxf, `${filePrefix}_plotter.dxf`, "application/dxf")}
            >
              ⬇ Plotter-DXF (R12 mm)
            </Button>
          </div>
        </div>
      )}

      {/* Desktop: always expanded */}
      <div className="fnx-gate-desktop">
        {gateBadges}
        {riskBlock}
      </div>

      {/* Smartphone: compact 1-line collapsible bar so parameters appear right under the 3D viewer! */}
      {(gate || risk) && (
        <details className="fnx-gate-mobile">
          <summary>
            <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              {gate && (
                <>
                  <Badge tone={toneFor(gate.g1Geometry)}>G1 {gate.g1Geometry === "passed" ? "✓" : "!"}</Badge>
                  <Badge tone={toneFor(gate.g2Printability)}>
                    G2 {gate.g2Printability === "passed" ? "✓" : gate.g2Printability === "warning" ? "!" : "✕"}
                  </Badge>
                </>
              )}
              <span style={{ color: "var(--fnx-text-muted)", fontWeight: 600 }}>G3/G4 &amp; Hinweise</span>
            </span>
            <span style={{ color: "var(--fnx-accent)" }}>Details ▾</span>
          </summary>
          <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
            {gateBadges}
            {riskBlock}
          </div>
        </details>
      )}
    </Card>
  );
}

/* ============================================================================
 * 1. STAMP, CRAFT, GARDEN, STENCILS & DOOR SIGNS (`stamp-craft@1.0.0`)
 * ============================================================================ */

const CRAFT_KIND_LABELS: Record<string, string> = {
  makers_mark: "Maker's Mark & Handstempel",
  plant_marker: "Pflanzen- & Hochbeetschild",
  barista_stencil: "Barista- & Kakaoschablone",
  cookie_cutter: "Ausstecher & Prägestempel",
  clay_mold: "Pressform (Knete / Ton)",
  pattern_roller: "Musterwalze / Prägeordner + Plotter",
  slide_door_sign: "Schiebeschild (Frei / Besetzt)",
};

export function StampCraftCreateView({
  onCreated,
  onBack,
}: {
  onCreated: (projectId: string) => void;
  onBack: () => void;
}) {
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [filter, setFilter] = React.useState<string>("all");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    apiRequest("/stamp-craft/templates")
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
          moduleId: "stamp-craft",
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

  const visible = filter === "all" ? templates : templates.filter((t) => t.parameters?.craftKind === filter);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div>
        <Button size="sm" onClick={onBack}>← Zurück zum Studio</Button>
        <h1 style={{ margin: "10px 0 4px" }}>Stempel, Walzen, Garten &amp; Schablonen</h1>
        <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
          7 Kreativ- &amp; Alltags-Generatoren auf einer gemeinsamen Basis: Handstempel mit Bogenschrift &amp; Abdruck-Vorschau, Pflanzenschilder mit CC0-Symbolen, Barista-Schablonen, Ausstecher, Klappformen, Musterwalzen inkl. 2D-Plotter-SVG/DXF und Schiebeschilder.
        </p>
      </div>

      <div className="fnx-filter-bar" role="group" aria-label="Generator-Familie filtern">
        <Button size="sm" variant={filter === "all" ? "primary" : "default"} onClick={() => setFilter("all")}>
          Alle ({templates.length})
        </Button>
        {Object.entries(CRAFT_KIND_LABELS).map(([k, label]) => (
          <Button key={k} size="sm" variant={filter === k ? "primary" : "default"} onClick={() => setFilter(k)}>
            {label}
          </Button>
        ))}
      </div>

      {error && <Card role="alert">{error}</Card>}

      <div className="fnx-grid fnx-grid-3">
        {visible.map((tpl) => (
          <Card key={tpl.templateId} className="fnx-card--interactive">
            <div style={{ display: "grid", gap: 10 }}>
              <div className="fnx-preview-box">
                <img
                  src={`/api/v1/studio/templates/${encodeURIComponent(tpl.slug)}/thumbnail.png?v=v5`}
                  alt={`3D-Vorschau: ${tpl.title}`}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <Badge tone="ok">{CRAFT_KIND_LABELS[tpl.parameters?.craftKind] || tpl.category}</Badge>
                <Badge>{tpl.approximateDimensionsMm}</Badge>
              </div>
              <h3 style={{ margin: "2px 0 0" }}>{tpl.title}</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
              <Button variant="primary" disabled={busyId === tpl.templateId} onClick={() => startTemplate(tpl)}>
                {busyId === tpl.templateId ? "Erstelle Projekt …" : "Vorlage im Studio öffnen →"}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function StampCraftParameterPanel({
  params,
  onChange,
}: {
  params: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
}) {
  const set = (key: string, val: unknown) => onChange({ ...params, [key]: val });
  const setMat = (key: string, val: string) =>
    onChange({ ...params, materials: { ...(params.materials || {}), [key]: val } });

  const kind = String(params.craftKind || "makers_mark");

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PrinterMaterialPicker
        printerProfileId={params.printerProfileId}
        materialId={params.materialId}
        onPrinterChange={(v) => set("printerProfileId", v)}
        onMaterialChange={(v) => set("materialId", v)}
      />

      <ParameterField id="sc-kind" label="Generator-Familie">
        <select id="sc-kind" className="fnx-select" value={kind} onChange={(e) => set("craftKind", e.target.value)}>
          {Object.entries(CRAFT_KIND_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </ParameterField>

      {kind === "makers_mark" && (
        <>
          <ParameterField id="sc-out" label="Druck-Ausgabe (Stempel-System)">
            <select id="sc-out" className="fnx-select" value={params.outputMode || "complete"} onChange={(e) => set("outputMode", e.target.value)}>
              <option value="complete">Stempelkopf + Ergonomischer Griff (nebeneinander)</option>
              <option value="head_only">Nur Wechsel-Stempelkopf (neues Motiv)</option>
              <option value="handle_only">Nur Stempelgriff (D-Zapfen-Kupplung)</option>
              <option value="coupling_test">Kupplungs-Passprobe (schneller Testdruck)</option>
            </select>
          </ParameterField>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, padding: "8px 10px", borderRadius: 10, background: "var(--fnx-surface-muted)" }}>
            <input
              type="checkbox"
              checked={Boolean(params.previewImpression)}
              onChange={(e) => set("previewImpression", e.target.checked)}
            />
            <span>
              <strong>Abdruck-Vorschau (lesbar im Ton/Keks)</strong> — zeigt den fertigen Abdruck statt der gespiegelten Druckfläche
            </span>
          </label>
        </>
      )}

      {kind === "pattern_roller" && (
        <>
          <ParameterField id="sc-rout" label="Walzen- / Präge-Variante">
            <select id="sc-rout" className="fnx-select" value={params.outputMode || "roller_with_handle"} onChange={(e) => set("outputMode", e.target.value)}>
              <option value="roller_with_handle">Musterwalze + Griffbügel (Ø 12 mm Klick-Achse)</option>
              <option value="sleeve_only">Nur Wechsel-Walzenhülse (neues Muster)</option>
              <option value="embossing_folder">2-teilige Papier-Prägeschablone (Visitenkarten / Falzkarten)</option>
            </select>
          </ParameterField>
          <ParameterField id="sc-rpat" label="Prägemuster">
            <select id="sc-rpat" className="fnx-select" value={params.rollerPattern || "honeycomb"} onChange={(e) => set("rollerPattern", e.target.value)}>
              <option value="honeycomb">Wabenmuster (Hexagon)</option>
              <option value="brick_wall">Mauerwerk / Ziegel</option>
              <option value="waves">Wellen / Linien</option>
              <option value="stars">Sterne</option>
              <option value="ribs">Rillen / Rippen</option>
              <option value="text_repeat">Wiederholter Schriftzug</option>
            </select>
          </ParameterField>
        </>
      )}

      {(kind === "makers_mark" || kind === "cookie_cutter" || kind === "clay_mold") && (
        <ParameterField id="sc-shape" label="Grundform">
          <select id="sc-shape" className="fnx-select" value={params.shape || "circle"} onChange={(e) => set("shape", e.target.value)}>
            <option value="circle">Rund / Kreis</option>
            <option value="rounded_rect">Abgerundetes Rechteck</option>
            <option value="hexagon">Sechseck (Hexagon)</option>
            <option value="heart">Herz</option>
          </select>
        </ParameterField>
      )}

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="sc-t1" label={kind === "slide_door_sign" ? "Zustand Links (z. B. FREI)" : kind === "makers_mark" ? "Oberer Bogentext" : "Haupttext"}>
          <input id="sc-t1" className="fnx-input" maxLength={28} value={params.primaryText ?? ""} onChange={(e) => set("primaryText", e.target.value)} />
        </ParameterField>
        <ParameterField id="sc-t2" label={kind === "slide_door_sign" ? "Zustand Rechts (z. B. BESETZT)" : kind === "makers_mark" ? "Unterer Bogentext" : "Zusatztext / Datum"}>
          <input id="sc-t2" className="fnx-input" maxLength={28} value={params.secondaryText ?? ""} onChange={(e) => set("secondaryText", e.target.value)} />
        </ParameterField>
      </div>

      {kind !== "slide_door_sign" && (kind !== "pattern_roller" || params.outputMode === "embossing_folder") && (
        <>
          <ParameterField id="sc-icon" label="Eigenes CC0-Symbol (frei von Norm-/Markenrechten)">
            <select
              id="sc-icon"
              className="fnx-select"
              value={params.iconId ?? ""}
              onChange={(e) => onChange({ ...params, iconId: e.target.value, customSvg: "", customSvgName: "" })}
            >
              {ICON_OPTIONS.map((ic) => (
                <option key={ic.id} value={ic.id}>
                  {ic.label}
                </option>
              ))}
            </select>
          </ParameterField>
          <SvgUploadControl
            idPrefix="stamp-craft"
            customSvg={params.customSvg}
            customSvgName={params.customSvgName}
            targetSizeMm={Math.max(14, Math.min(72, Number(params.diameterOrWidthMm || 42) * 0.48))}
            helperText={
              kind === "makers_mark" || kind === "cookie_cutter"
                ? "Eigenes Logo (.svg) wird für den Stempel automatisch spiegelverkehrt erzeugt und vorab auf zu dünne Linien geprüft."
                : "Eigenes Vektor-Logo (.svg, Pfade/Formen) ersetzt das Standard-Symbol inkl. Dünnlinien-Prüfung für 0,4 mm Düsen."
            }
            onChange={(svg, name) => onChange({ ...params, customSvg: svg, customSvgName: name })}
          />
        </>
      )}

      <div className="fnx-grid fnx-grid-2">
        <ParameterField
          id="sc-w"
          label={
            kind === "barista_stencil"
              ? "Tassen-/Kuchen-Ø (mm)"
              : kind === "pattern_roller"
                ? "Walzen-Ø / Breite (mm)"
                : "Breite / Ø (mm)"
          }
        >
          <input
            id="sc-w"
            type="number"
            step="1"
            min="18"
            max="250"
            className="fnx-input fnx-tabular"
            value={params.diameterOrWidthMm ?? 42}
            onChange={(e) => set("diameterOrWidthMm", parseNum(e.target.value, 42))}
          />
        </ParameterField>
        <ParameterField
          id="sc-l"
          label={kind === "pattern_roller" ? "Walzenlänge (mm)" : "Höhe / Länge (mm)"}
        >
          <input
            id="sc-l"
            type="number"
            step="1"
            min="18"
            max="240"
            className="fnx-input fnx-tabular"
            value={params.lengthOrHeightMm ?? 42}
            onChange={(e) => set("lengthOrHeightMm", parseNum(e.target.value, 42))}
          />
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="sc-d" label="Stärke / Wandhöhe (mm)">
          <input
            id="sc-d"
            type="number"
            step="0.2"
            min="1.0"
            max="40"
            className="fnx-input fnx-tabular"
            value={params.depthOrThicknessMm ?? 4.5}
            onChange={(e) => set("depthOrThicknessMm", parseNum(e.target.value, 4.5))}
          />
        </ParameterField>
        <ParameterField id="sc-rel" label="Relieftiefe (mm)">
          <input
            id="sc-rel"
            type="number"
            step="0.2"
            min="0.4"
            max="6"
            className="fnx-input fnx-tabular"
            value={params.reliefDepthMm ?? 2.0}
            onChange={(e) => set("reliefDepthMm", parseNum(e.target.value, 2.0))}
          />
        </ParameterField>
      </div>

      {kind === "plant_marker" && (
        <ParameterField id="sc-stake" label="Erdspieß-Länge (mm)">
          <input
            id="sc-stake"
            type="number"
            step="5"
            min="35"
            max="150"
            className="fnx-input fnx-tabular"
            value={params.stakeLengthMm ?? 75}
            onChange={(e) => set("stakeLengthMm", parseNum(e.target.value, 75))}
          />
        </ParameterField>
      )}

      {kind === "cookie_cutter" && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5 }}>
          <input
            type="checkbox"
            checked={Boolean(params.includeInnerStamp)}
            onChange={(e) => set("includeInnerStamp", e.target.checked)}
          />
          <span>Separaten Innen-Prägestempel (2-teiliges Set) mit erzeugen</span>
        </label>
      )}

      {kind === "pattern_roller" && (
        <div style={{ padding: 10, borderRadius: 10, border: "1px solid var(--fnx-border)", display: "grid", gap: 10 }}>
          <strong style={{ fontSize: 13 }}>2D-Plotter-Kartenformat (SVG &amp; DXF in mm)</strong>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="sc-pw" label="Kartenbreite (mm)">
              <input id="sc-pw" type="number" step="1" min="40" max="220" className="fnx-input fnx-tabular" value={params.plotterCardWidthMm ?? 85} onChange={(e) => set("plotterCardWidthMm", parseNum(e.target.value, 85))} />
            </ParameterField>
            <ParameterField id="sc-ph" label="Kartenhöhe (mm)">
              <input id="sc-ph" type="number" step="1" min="35" max="220" className="fnx-input fnx-tabular" value={params.plotterCardHeightMm ?? 55} onChange={(e) => set("plotterCardHeightMm", parseNum(e.target.value, 55))} />
            </ParameterField>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={Boolean(params.plotterFoldable)} onChange={(e) => set("plotterFoldable", e.target.checked)} />
            <span>Klappkarte mit mittlerer Falzlinie (<code>SCORE_FOLD</code>)</span>
          </label>
        </div>
      )}

      <div className="fnx-grid fnx-grid-3">
        <ParameterField id="sc-c1" label="Hauptfarbe">
          <input id="sc-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.primaryHex || "#1E293B"} onChange={(e) => setMat("primaryHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="sc-c2" label="Zweitfarbe">
          <input id="sc-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.secondaryHex || "#F97316"} onChange={(e) => setMat("secondaryHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="sc-c3" label="Akzent / Text">
          <input id="sc-c3" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.accentHex || "#F8FAFC"} onChange={(e) => setMat("accentHex", e.target.value)} />
        </ParameterField>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. HINGE BOXES (`hinge-box@1.0.0`)
 * ============================================================================ */

export function HingeBoxCreateView({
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
    apiRequest("/hinge-box/templates")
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
          moduleId: "hinge-box",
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
    <div style={{ display: "grid", gap: 18 }}>
      <div>
        <Button size="sm" onClick={onBack}>← Zurück zum Studio</Button>
        <h1 style={{ margin: "10px 0 4px" }}>Hinge Box Generator (Print-in-Place Klappboxen)</h1>
        <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
          6 Box-Formen (Klassisch, Herz, Puzzle, Bonbon, Rund, Hexagon), 180° flach auf Z=0 druckbar ohne Support, mit 45°-Scharnier (<code>fnx.conn.hinge-knuckle@1.0</code>), Innenfächern, Face-Down-Deckelmotiv &amp; 25-mm-Testscharnier.
        </p>
      </div>

      {error && <Card role="alert">{error}</Card>}

      <div className="fnx-grid fnx-grid-3">
        {templates.map((tpl) => (
          <Card key={tpl.templateId} className="fnx-card--interactive">
            <div style={{ display: "grid", gap: 10 }}>
              <div className="fnx-preview-box">
                <img
                  src={`/api/v1/studio/templates/${encodeURIComponent(tpl.slug)}/thumbnail.png?v=v5`}
                  alt={`3D-Vorschau: ${tpl.title}`}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <Badge tone="ok">{tpl.parameters?.outputMode === "test_hinge" ? "Passprobe" : tpl.parameters?.boxShape}</Badge>
                <Badge>{tpl.approximateDimensionsMm}</Badge>
              </div>
              <h3 style={{ margin: "2px 0 0" }}>{tpl.title}</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
              <Button variant="primary" disabled={busyId === tpl.templateId} onClick={() => startTemplate(tpl)}>
                {busyId === tpl.templateId ? "Erstelle Projekt …" : "Klappbox im Studio öffnen →"}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function HingeBoxParameterPanel({
  params,
  onChange,
}: {
  params: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
}) {
  const set = (key: string, val: unknown) => onChange({ ...params, [key]: val });
  const setMat = (key: string, val: string) =>
    onChange({ ...params, materials: { ...(params.materials || {}), [key]: val } });

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PrinterMaterialPicker
        printerProfileId={params.printerProfileId}
        materialId={params.materialId}
        onPrinterChange={(v) => set("printerProfileId", v)}
        onMaterialChange={(v) => set("materialId", v)}
      />

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="hb-shape" label="Box-Form">
          <select id="hb-shape" className="fnx-select" value={params.boxShape || "rounded_rect"} onChange={(e) => set("boxShape", e.target.value)}>
            <option value="rounded_rect">Abgerundetes Rechteck (Klassisch)</option>
            <option value="circle">Rund / Dose</option>
            <option value="hexagon">Sechseck (Hexagon)</option>
            <option value="heart">Herz</option>
            <option value="puzzle">Puzzleteil</option>
            <option value="candy">Bonbon / Candy</option>
          </select>
        </ParameterField>
        <ParameterField id="hb-mode" label="Druck-Ausgabe">
          <select id="hb-mode" className="fnx-select" value={params.outputMode || "print_in_place"} onChange={(e) => set("outputMode", e.target.value)}>
            <option value="print_in_place">Print-in-Place (180° offen, 1 Druck)</option>
            <option value="separate_halves">Getrennte Hälften (Steckstift)</option>
            <option value="test_hinge">25-mm Testscharnier (Passprobe · ~5 Min)</option>
          </select>
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="hb-w" label="Breite (mm)">
          <input id="hb-w" type="number" step="1" min="28" max="200" className="fnx-input fnx-tabular" value={params.widthMm ?? 62} onChange={(e) => set("widthMm", parseNum(e.target.value, 62))} />
        </ParameterField>
        <ParameterField id="hb-d" label="Tiefe pro Hälfte (mm)">
          <input id="hb-d" type="number" step="1" min="26" max="115" className="fnx-input fnx-tabular" value={params.depthMm ?? 46} onChange={(e) => set("depthMm", parseNum(e.target.value, 46))} />
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="hb-bh" label="Unterteil-Höhe (mm)">
          <input id="hb-bh" type="number" step="1" min="8" max="70" className="fnx-input fnx-tabular" value={params.baseHeightMm ?? 18} onChange={(e) => set("baseHeightMm", parseNum(e.target.value, 18))} />
        </ParameterField>
        <ParameterField id="hb-lh" label="Deckel-Höhe (mm)">
          <input id="hb-lh" type="number" step="1" min="6" max="40" className="fnx-input fnx-tabular" value={params.lidHeightMm ?? 10} onChange={(e) => set("lidHeightMm", parseNum(e.target.value, 10))} />
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="hb-wall" label="Wandstärke (mm)">
          <input id="hb-wall" type="number" step="0.2" min="1.4" max="5" className="fnx-input fnx-tabular" value={params.wallThicknessMm ?? 2.0} onChange={(e) => set("wallThicknessMm", parseNum(e.target.value, 2.0))} />
        </ParameterField>
        <ParameterField id="hb-clr" label="Scharnier-Spiel (mm)">
          <input id="hb-clr" type="number" step="0.05" min="0.20" max="0.60" className="fnx-input fnx-tabular" value={params.hingeClearanceMm ?? 0.35} onChange={(e) => set("hingeClearanceMm", parseNum(e.target.value, 0.35))} />
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="hb-latch" label="Verschluss">
          <select id="hb-latch" className="fnx-select" value={params.latchKind || "snap_clip"} onChange={(e) => set("latchKind", e.target.value)}>
            <option value="snap_clip">Schnapp-Clip (Supportfrei)</option>
            <option value="magnet">Magnettaschen (Ø 6×2 mm)</option>
            <option value="keychain_loop">Schlüsselring-Öse + Clip</option>
            <option value="none">Ohne Verschluss</option>
          </select>
        </ParameterField>
        <ParameterField id="hb-div" label="Innenfächer">
          <select id="hb-div" className="fnx-select" value={params.dividerLayout || "open"} onChange={(e) => set("dividerLayout", e.target.value)}>
            <option value="open">Offen (1 Fach)</option>
            <option value="grid_2x1">2 Fächer (1×2)</option>
            <option value="grid_2x2">4 Fächer (2×2)</option>
            <option value="pill_7day">7-Tage Pillenbox</option>
            <option value="sd_cards">SD- &amp; microSD-Halter</option>
          </select>
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="hb-icon" label="Deckel-Symbol (Face-Down)">
          <select id="hb-icon" className="fnx-select" value={params.lidIconId ?? ""} onChange={(e) => set("lidIconId", e.target.value)}>
            {ICON_OPTIONS.map((ic) => (
              <option key={ic.id} value={ic.id}>
                {ic.label}
              </option>
            ))}
          </select>
        </ParameterField>
        <ParameterField id="hb-text" label="Deckel-Text (optional)">
          <input id="hb-text" className="fnx-input" maxLength={20} value={params.lidText ?? ""} onChange={(e) => set("lidText", e.target.value)} placeholder="z. B. SD CARDS" />
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-3">
        <ParameterField id="hb-c1" label="Unterteil">
          <input id="hb-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.boxHex || "#F1ECE1"} onChange={(e) => setMat("boxHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="hb-c2" label="Deckel">
          <input id="hb-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.lidAccentHex || "#1E293B"} onChange={(e) => setMat("lidAccentHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="hb-c3" label="Motiv">
          <input id="hb-c3" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.motifHex || "#F97316"} onChange={(e) => setMat("motifHex", e.target.value)} />
        </ParameterField>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. 8-MM BRICK BUILDER & INTERACTIVE SET STUDIO (`brick-builder@1.0.0`)
 * ============================================================================ */

const BRICK_KIND_LABELS: Record<string, string> = {
  brick: "Standard-Stein (3 Platten)",
  plate: "Flach-Platte (1 Platte)",
  tile: "Glatte Fliese (ohne Noppen)",
  slope: "Dachstein / 45°-Schräge",
  round: "Rundstein",
  technic: "Technic-Balken (Ø 4,9 mm Loch)",
  labeled_tile: "Beschriftete Fliese (Multi-Color)",
};

const QUICK_SET_PRESETS: Record<string, Array<any>> = {
  pen_holder: [
    { id: "base", kind: "plate", studsX: 6, studsY: 6, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: "#1E293B" },
    { id: "w1-n", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: "#F97316" },
    { id: "w1-s", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 5, z: 1, rotationDeg: 0, colorHex: "#F97316" },
    { id: "w1-w", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 0, y: 1, z: 1, rotationDeg: 0, colorHex: "#F97316" },
    { id: "w1-e", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 5, y: 1, z: 1, rotationDeg: 0, colorHex: "#F97316" },
    { id: "w2-n", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 0, z: 4, rotationDeg: 0, colorHex: "#1E293B" },
    { id: "w2-s", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 5, z: 4, rotationDeg: 0, colorHex: "#1E293B" },
    { id: "w2-w", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 0, y: 1, z: 4, rotationDeg: 0, colorHex: "#1E293B" },
    { id: "w2-e", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 5, y: 1, z: 4, rotationDeg: 0, colorHex: "#1E293B" },
  ],
  phone_stand: [
    { id: "base", kind: "plate", studsX: 6, studsY: 8, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: "#1E293B" },
    { id: "lip", kind: "tile", studsX: 6, studsY: 1, platesH: 1, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: "#F97316" },
    { id: "back-1", kind: "brick", studsX: 6, studsY: 2, platesH: 3, x: 0, y: 5, z: 1, rotationDeg: 0, colorHex: "#2563EB" },
    { id: "back-2", kind: "slope", studsX: 6, studsY: 2, platesH: 3, x: 0, y: 5, z: 4, rotationDeg: 0, colorHex: "#F97316" },
  ],
};

export function BrickBuilderCreateView({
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
    apiRequest("/brick-builder/templates")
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
          moduleId: "brick-builder",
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
    <div style={{ display: "grid", gap: 18 }}>
      <div>
        <Button size="sm" onClick={onBack}>← Zurück zum Studio</Button>
        <h1 style={{ margin: "10px 0 4px" }}>Klemmbaustein-System &amp; Interaktiver Set-Builder (8-mm-Raster)</h1>
        <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
          Eigenes parametrisches 8-mm-Klemmbausteinsystem (<code>fnx.conn.brick-8mm@1.0</code>) mit kalibrierbarem Noppen-Ø, 2×2-Kalibrierpaar, Einzelstein-Generator und interaktivem Bauset-Builder inkl. Kollisions-/Schwebestein-Prüfung, Stückliste (BOM) und Druckplatten-Export.
        </p>
      </div>

      {error && <Card role="alert">{error}</Card>}

      <div className="fnx-grid fnx-grid-3">
        {templates.map((tpl) => (
          <Card key={tpl.templateId} className="fnx-card--interactive">
            <div style={{ display: "grid", gap: 10 }}>
              <div className="fnx-preview-box">
                <img
                  src={`/api/v1/studio/templates/${encodeURIComponent(tpl.slug)}/thumbnail.png?v=v5`}
                  alt={`3D-Vorschau: ${tpl.title}`}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <Badge tone="ok">
                  {tpl.parameters?.mode === "calibration_pair"
                    ? "Kalibrierpaar"
                    : tpl.parameters?.mode === "assembly_set"
                      ? `Bauset (${tpl.parameters?.bricks?.length || 0} Steine)`
                      : "Einzelstein"}
                </Badge>
                <Badge>{tpl.approximateDimensionsMm}</Badge>
              </div>
              <h3 style={{ margin: "2px 0 0" }}>{tpl.title}</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
              <Button variant="primary" disabled={busyId === tpl.templateId} onClick={() => startTemplate(tpl)}>
                {busyId === tpl.templateId ? "Erstelle Projekt …" : "Im Klemmbaustein-Studio öffnen →"}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function BrickBuilderParameterPanel({
  params,
  geometry,
  onChange,
}: {
  params: Record<string, any>;
  geometry?: GeometryResult | null;
  onChange: (next: Record<string, any>) => void;
}) {
  const [brushKind, setBrushKind] = React.useState<string>("brick");
  const [brushSx, setBrushSx] = React.useState<number>(2);
  const [brushSy, setBrushSy] = React.useState<number>(4);
  const [brushPlatesH, setBrushPlatesH] = React.useState<number>(3);
  const [brushRot, setBrushRot] = React.useState<0 | 90 | 180 | 270>(0);
  const [brushColor, setBrushColor] = React.useState<string>("#F97316");
  const [activeLayerZ, setActiveLayerZ] = React.useState<number>(0);
  const [undoStack, setUndoStack] = React.useState<any[][]>([]);
  const [redoStack, setRedoStack] = React.useState<any[][]>([]);

  const set = (key: string, val: unknown) => onChange({ ...params, [key]: val });
  const setSingle = (key: string, val: unknown) =>
    onChange({ ...params, singleBrick: { ...(params.singleBrick || {}), [key]: val } });

  const bricks: any[] = Array.isArray(params.bricks) ? params.bricks : [];
  const mode = String(params.mode || "single_brick");
  const analysis = (geometry?.metadata as Record<string, any> | undefined)?.assemblyAnalysis as
    | {
        collisions: Array<{ aId: string; bId: string; cell: [number, number, number] }>;
        floatingBrickIds: string[];
        connectedCount: number;
        bom: Array<{ key: string; kind: string; studsX: number; studsY: number; platesH: number; colorHex: string; quantity: number }>;
        layerCount: number;
      }
    | undefined;

  const commitBricks = (nextBricks: any[]) => {
    setUndoStack((u) => [...u.slice(-24), bricks]);
    setRedoStack([]);
    set("bricks", nextBricks);
  };

  const handleUndo = () => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1]!;
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, bricks]);
    set("bricks", prev);
  };

  const handleRedo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1]!;
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, bricks]);
    set("bricks", next);
  };

  const GRID_SIZE = 10;
  const effSize = (b: any): [number, number] =>
    b.rotationDeg === 90 || b.rotationDeg === 270 ? [b.studsY, b.studsX] : [b.studsX, b.studsY];

  const collidingIds = new Set<string>();
  for (const col of analysis?.collisions || []) {
    collidingIds.add(col.aId);
    collidingIds.add(col.bId);
  }
  const floatingIds = new Set<string>(analysis?.floatingBrickIds || []);

  const handleCellClick = (gx: number, gy: number) => {
    // Check if an existing brick occupies (gx, gy, activeLayerZ)
    const hit = bricks.find((b) => {
      const [sx, sy] = effSize(b);
      return gx >= b.x && gx < b.x + sx && gy >= b.y && gy < b.y + sy && activeLayerZ >= b.z && activeLayerZ < b.z + b.platesH;
    });
    if (hit) {
      commitBricks(bricks.filter((b) => b.id !== hit.id));
      return;
    }
    const platesH = brushKind === "plate" || brushKind === "tile" || brushKind === "labeled_tile" ? 1 : brushPlatesH;
    const newBrick = {
      id: `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      kind: brushKind,
      studsX: brushSx,
      studsY: brushSy,
      platesH,
      x: gx,
      y: gy,
      z: activeLayerZ,
      rotationDeg: brushRot,
      colorHex: brushColor,
    };
    commitBricks([...bricks, newBrick]);
  };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PrinterMaterialPicker
        printerProfileId={params.printerProfileId}
        materialId={params.materialId}
        onPrinterChange={(v) => set("printerProfileId", v)}
        onMaterialChange={(v) => set("materialId", v)}
      />

      <ParameterField id="bb-mode" label="Arbeitsmodus">
        <select id="bb-mode" className="fnx-select" value={mode} onChange={(e) => set("mode", e.target.value)}>
          <option value="single_brick">Einzelstein (frei konfigurierbar)</option>
          <option value="calibration_pair">2×2-Kalibrierpaar (Klemmkraft-Passprobe)</option>
          <option value="assembly_set">Interaktiver Bauset-Builder (Mehrere Steine + BOM)</option>
        </select>
      </ParameterField>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="bb-stud" label="Noppen-Ø Kalibrierung (mm)">
          <input
            id="bb-stud"
            type="number"
            step="0.02"
            min="4.74"
            max="4.94"
            className="fnx-input fnx-tabular"
            value={params.studDiameterMm ?? 4.82}
            onChange={(e) => set("studDiameterMm", parseNum(e.target.value, 4.82))}
          />
        </ParameterField>
        <ParameterField id="bb-wall" label="Wandstärke (mm)">
          <input
            id="bb-wall"
            type="number"
            step="0.1"
            min="1.2"
            max="2.2"
            className="fnx-input fnx-tabular"
            value={params.wallThicknessMm ?? 1.5}
            onChange={(e) => set("wallThicknessMm", parseNum(e.target.value, 1.5))}
          />
        </ParameterField>
      </div>

      {mode === "calibration_pair" && (
        <div style={{ padding: "10px 12px", borderRadius: 10, background: "var(--fnx-surface-muted)", fontSize: 13 }}>
          <strong>G4-Kalibrier-Anleitung:</strong> Drucke beide 2×2-Steine mit 0,20 mm Schichthöhe (Arachne/Classic) und teste die Steckkraft. Zu locker → Noppen-Ø +0,02 mm; zu stramm → −0,02 mm.
        </div>
      )}

      {mode === "single_brick" && (
        <>
          <ParameterField id="bb-kind" label="Baustein-Typ">
            <select
              id="bb-kind"
              className="fnx-select"
              value={params.singleBrick?.kind || "brick"}
              onChange={(e) => {
                const k = e.target.value;
                const nextH = k === "plate" || k === "tile" || k === "labeled_tile" ? 1 : 3;
                onChange({ ...params, singleBrick: { ...(params.singleBrick || {}), kind: k, platesH: nextH } });
              }}
            >
              {Object.entries(BRICK_KIND_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </ParameterField>

          <div className="fnx-grid fnx-grid-3">
            <ParameterField id="bb-sx" label="Noppen X">
              <input id="bb-sx" type="number" min="1" max="16" className="fnx-input fnx-tabular" value={params.singleBrick?.studsX ?? 2} onChange={(e) => setSingle("studsX", Math.round(parseNum(e.target.value, 2)))} />
            </ParameterField>
            <ParameterField id="bb-sy" label="Noppen Y">
              <input id="bb-sy" type="number" min="1" max="16" className="fnx-input fnx-tabular" value={params.singleBrick?.studsY ?? 4} onChange={(e) => setSingle("studsY", Math.round(parseNum(e.target.value, 4)))} />
            </ParameterField>
            <ParameterField id="bb-ph" label="Höhe (Platten)">
              <input id="bb-ph" type="number" min="1" max="12" className="fnx-input fnx-tabular" value={params.singleBrick?.platesH ?? 3} onChange={(e) => setSingle("platesH", Math.round(parseNum(e.target.value, 3)))} />
            </ParameterField>
          </div>

          {params.singleBrick?.kind === "labeled_tile" && (
            <ParameterField id="bb-lbl" label="Fliesen-Beschriftung (bündig)">
              <input id="bb-lbl" className="fnx-input" maxLength={16} value={params.singleBrick?.labelText || ""} onChange={(e) => setSingle("labelText", e.target.value)} placeholder="z. B. FORGE" />
            </ParameterField>
          )}

          <ParameterField id="bb-col" label="Steinfarbe">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {BRICK_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Farbe ${hex}`}
                  onClick={() => setSingle("colorHex", hex)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    background: hex,
                    border: params.singleBrick?.colorHex === hex ? "2px solid var(--fnx-accent)" : "1px solid var(--fnx-border)",
                    cursor: "pointer",
                  }}
                />
              ))}
              <input id="bb-col" type="color" className="fnx-input" style={{ width: 42, height: 28, padding: 2 }} value={params.singleBrick?.colorHex || "#F97316"} onChange={(e) => setSingle("colorHex", e.target.value)} />
            </div>
          </ParameterField>
        </>
      )}

      {mode === "assembly_set" && (
        <div style={{ display: "grid", gap: 10 }}>
          {/* Layout Mode Toggle: Assembled 3D Preview vs Print Plates */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <Button
              size="sm"
              variant={params.layoutMode !== "print_plates" ? "primary" : "default"}
              onClick={() => set("layoutMode", "assembled")}
            >
              🧩 Zusammengebaut (3D-Montage)
            </Button>
            <Button
              size="sm"
              variant={params.layoutMode === "print_plates" ? "primary" : "default"}
              onClick={() => set("layoutMode", "print_plates")}
            >
              🖨️ Druckplatten (flach Z=0 nach Farbe)
            </Button>
          </div>

          {/* Active Brush Palette */}
          <div style={{ padding: 10, borderRadius: 10, border: "1px solid var(--fnx-border)", display: "grid", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 13 }}>Stein-Werkzeug (Klick ins Raster = setzen / löschen)</strong>
              <Button size="sm" onClick={() => setBrushRot(((brushRot + 90) % 360) as 0 | 90 | 180 | 270)}>
                ↻ {brushRot}°
              </Button>
            </div>
            <div className="fnx-grid fnx-grid-3">
              <select className="fnx-select" aria-label="Steintyp" value={brushKind} onChange={(e) => setBrushKind(e.target.value)}>
                <option value="brick">Stein (3P)</option>
                <option value="plate">Platte (1P)</option>
                <option value="tile">Fliese (1P)</option>
                <option value="slope">Schräge</option>
                <option value="round">Rund</option>
                <option value="technic">Technic</option>
              </select>
              <select className="fnx-select" aria-label="Größe" value={`${brushSx}x${brushSy}`} onChange={(e) => {
                const [x, y] = e.target.value.split("x").map(Number);
                setBrushSx(x || 2);
                setBrushSy(y || 2);
              }}>
                <option value="1x1">1×1</option>
                <option value="1x2">1×2</option>
                <option value="1x4">1×4</option>
                <option value="1x6">1×6</option>
                <option value="2x2">2×2</option>
                <option value="2x4">2×4</option>
                <option value="4x4">4×4</option>
                <option value="6x6">6×6</option>
              </select>
              <select className="fnx-select" aria-label="Höhe" value={brushPlatesH} onChange={(e) => setBrushPlatesH(Number(e.target.value))}>
                <option value={1}>1 Platte (3,2 mm)</option>
                <option value={3}>1 Stein (9,6 mm)</option>
                <option value={6}>2 Steine (19,2 mm)</option>
              </select>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {BRICK_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Pinselfarbe ${hex}`}
                  onClick={() => setBrushColor(hex)}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    background: hex,
                    border: brushColor === hex ? "2px solid var(--fnx-accent)" : "1px solid var(--fnx-border)",
                    cursor: "pointer",
                  }}
                />
              ))}
            </div>
          </div>

          {/* Layer Selector & Undo/Redo */}
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <strong style={{ fontSize: 12.5 }}>Ebene Z={activeLayerZ}</strong>
              <Button size="sm" onClick={() => setActiveLayerZ((z) => Math.max(0, z - 1))}>−1</Button>
              <Button size="sm" onClick={() => setActiveLayerZ((z) => Math.min(24, z + 1))}>+1</Button>
              <Button size="sm" onClick={() => setActiveLayerZ((z) => Math.min(24, z + 3))}>+3</Button>
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              <Button size="sm" disabled={!undoStack.length} onClick={handleUndo}>↶</Button>
              <Button size="sm" disabled={!redoStack.length} onClick={handleRedo}>↷</Button>
              <Button size="sm" onClick={() => commitBricks([])}>Leeren</Button>
            </div>
          </div>

          {/* Interactive 10x10 Layer Grid */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${GRID_SIZE}, 1fr)`,
              gap: 3,
              padding: 6,
              width: "100%",
              maxWidth: 380,
              margin: "0 auto",
              borderRadius: 10,
              background: "var(--fnx-surface-muted)",
              border: "1px solid var(--fnx-border)",
              userSelect: "none",
              touchAction: "manipulation",
            }}
            role="grid"
            aria-label={`Klemmbaustein-Raster Ebene Z=${activeLayerZ}`}
          >
            {Array.from({ length: GRID_SIZE * GRID_SIZE }).map((_, idx) => {
              const gx = idx % GRID_SIZE;
              const gy = Math.floor(idx / GRID_SIZE);
              const activeBrick = bricks.find((b) => {
                const [sx, sy] = effSize(b);
                return gx >= b.x && gx < b.x + sx && gy >= b.y && gy < b.y + sy && activeLayerZ >= b.z && activeLayerZ < b.z + b.platesH;
              });
              const belowBrick =
                !activeBrick &&
                bricks.find((b) => {
                  const [sx, sy] = effSize(b);
                  return gx >= b.x && gx < b.x + sx && gy >= b.y && gy < b.y + sy && b.z + b.platesH === activeLayerZ;
                });
              const isCol = activeBrick && collidingIds.has(activeBrick.id);
              const isFloat = activeBrick && floatingIds.has(activeBrick.id);

              return (
                <button
                  key={`${gx}-${gy}`}
                  type="button"
                  onClick={() => handleCellClick(gx, gy)}
                  title={
                    activeBrick
                      ? `${activeBrick.kind} ${activeBrick.studsX}×${activeBrick.studsY} (Z=${activeBrick.z}) – Klick zum Entfernen`
                      : `(${gx}, ${gy}, Z=${activeLayerZ}) – Klick zum Platzieren`
                  }
                  style={{
                    aspectRatio: "1 / 1",
                    borderRadius: 4,
                    border: isCol
                      ? "2px solid #dc2626"
                      : isFloat
                        ? "2px dashed #d97706"
                        : "1px solid var(--fnx-border)",
                    background: activeBrick
                      ? activeBrick.colorHex
                      : belowBrick
                        ? `${belowBrick.colorHex}44`
                        : "var(--fnx-surface)",
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center",
                    padding: 0,
                  }}
                >
                  {activeBrick && activeBrick.kind !== "tile" && activeBrick.kind !== "labeled_tile" && (
                    <span
                      style={{
                        width: "46%",
                        height: "46%",
                        borderRadius: "50%",
                        background: "rgba(255,255,255,0.32)",
                        border: "1px solid rgba(0,0,0,0.25)",
                      }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Quick Set Presets */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <Button size="sm" onClick={() => commitBricks(structuredClone(QUICK_SET_PRESETS.pen_holder || []))}>
              Vorlage: Stiftehalter
            </Button>
            <Button size="sm" onClick={() => commitBricks(structuredClone(QUICK_SET_PRESETS.phone_stand || []))}>
              Vorlage: Smartphone-Ständer
            </Button>
          </div>

          {/* Live Connector-Graph & BOM */}
          {analysis && (
            <div style={{ padding: 10, borderRadius: 10, border: "1px solid var(--fnx-border)", display: "grid", gap: 8 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <Badge tone="ok">Verbunden: {analysis.connectedCount}/{bricks.length}</Badge>
                <Badge tone={analysis.collisions.length > 0 ? "error" : "ok"}>
                  Kollisionen: {analysis.collisions.length}
                </Badge>
                <Badge tone={analysis.floatingBrickIds.length > 0 ? "warn" : "ok"}>
                  Schwebend: {analysis.floatingBrickIds.length}
                </Badge>
              </div>
              {analysis.bom.length > 0 && (
                <div style={{ fontSize: 12.5 }}>
                  <strong>Stückliste (BOM · {bricks.length} Steine):</strong>
                  <div style={{ display: "grid", gap: 4, marginTop: 4 }}>
                    {analysis.bom.map((row) => (
                      <div key={row.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <span style={{ width: 12, height: 12, borderRadius: 3, background: row.colorHex, border: "1px solid var(--fnx-border)", display: "inline-block" }} />
                          <span>{row.kind} {row.studsX}×{row.studsY} ({row.platesH}P)</span>
                        </span>
                        <strong className="fnx-tabular">{row.quantity}×</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
