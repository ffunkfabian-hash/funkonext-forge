import React from "react";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

const CONNECTOR_LABELS: Record<string, string> = {
  mushroom_lock: "Pilzkopfverschluss (Dual-Lock)",
  dovetail_slide: "Schwalbenschwanz (45°-Einschub)",
  snap_pin: "Schlüsselloch-Bajonett (T-Zapfen)",
  magnet_swap: "Magnet-Wechselsystem (Neodym)",
};

const CONNECTOR_TIPS: Record<string, string> = {
  mushroom_lock:
    "FDM-Tipp (Pilzkopf): PETG oder TPU 95A empfohlen, 0,12–0,16 mm Schichthöhe, 0 % Support! Das Namensschild druckt Face-Down mit perfekter PEI-Front.",
  dovetail_slide:
    "FDM-Tipp (Schwalbenschwanz): Ideal auch für normales PLA (0,2 mm Schichthöhe). Schiebespiel 0,20–0,30 mm je nach Drucker-Toleranz.",
  snap_pin:
    "FDM-Tipp (Bajonett): Motivplatte aufsetzen und 3,5 mm einschieben – werkzeugloser, flacher Verschluss ohne Support.",
  magnet_swap:
    "FDM-Tipp (Magnet): 2 Neodym-Magnete (z. B. Ø 6×2 mm) mit gleicher Pol-Ausrichtung einkleben; die 2 Zentrierpins verhindern jedes Verdrehen.",
};

export function SwapTagsCreateView({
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
    apiRequest("/swap-tags/templates")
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
          moduleId: "swap-tags",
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
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <Button size="sm" onClick={onBack}>← Zurück zum Studio</Button>
          <h1 style={{ margin: "10px 0 4px" }}>Steck- &amp; Wechselsysteme</h1>
          <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
            Ein Träger, beliebig viele austauschbare Motive &amp; Namensschilder: Pilzkopfverschluss (Dual-Lock), Schwalbenschwanz, Bajonett oder Magnet — 100 % supportfrei in mm.
          </p>
        </div>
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
                <Badge tone="ok">{CONNECTOR_LABELS[tpl.parameters.connectorKind] || tpl.parameters.connectorKind}</Badge>
                <Badge>{tpl.approximateDimensionsMm}</Badge>
              </div>
              <h3 style={{ margin: "2px 0 0" }}>{tpl.title}</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
              <Button variant="primary" disabled={busyId === tpl.templateId} onClick={() => startTemplate(tpl)}>
                {busyId === tpl.templateId ? "Erstelle Projekt …" : "Mit diesem Stecksystem starten →"}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function SwapTagsParameterPanel({
  params,
  onChange,
}: {
  params: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
}) {
  const setField = (key: string, val: unknown) => {
    onChange({ ...params, [key]: val });
  };
  const setMat = (key: string, val: string) => {
    onChange({ ...params, materials: { ...(params.materials || {}), [key]: val } });
  };
  const num = (raw: string, fallback: number) => {
    const n = Number(raw.replace(",", "."));
    return Number.isFinite(n) ? n : fallback;
  };

  const kind = String(params.connectorKind || "mushroom_lock");

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <ParameterField id="sw-kind" label="Stecksystem-Prinzip">
        <select id="sw-kind" className="fnx-select" value={kind} onChange={(e) => setField("connectorKind", e.target.value)}>
          <option value="mushroom_lock">Pilzkopfverschluss (Dual-Lock · Klick-Raster)</option>
          <option value="dovetail_slide">Schwalbenschwanz-Einschub (45° · PLA-ideal)</option>
          <option value="snap_pin">Schlüsselloch-Bajonett (2 T-Zapfen)</option>
          <option value="magnet_swap">Magnet-Wechselsystem (Neodym + Zentrierpins)</option>
        </select>
      </ParameterField>

      <ParameterField id="sw-out" label="Druck-Ausgabe (Teile)">
        <select id="sw-out" className="fnx-select" value={params.outputMode || "both"} onChange={(e) => setField("outputMode", e.target.value)}>
          <option value="both">Träger + Wechselschild nebeneinander (Komplett-Set)</option>
          <option value="plate_only">Nur neues Wechselschild (Ersatz-Motiv)</option>
          <option value="carrier_only">Nur Trägerstreifen / Basis</option>
          {kind === "mushroom_lock" && <option value="test_pad">Kleines Klick-Testpad (22 × 22 mm Passprobe)</option>}
        </select>
      </ParameterField>

      <div style={{ padding: "9px 11px", borderRadius: 10, background: "var(--fnx-surface-muted)", fontSize: 12.5, color: "var(--fnx-text-muted)" }}>
        {CONNECTOR_TIPS[kind]}
      </div>

      <ParameterField id="sw-text" label="Beschriftung / Name (leer = reines Pad)">
        <input
          id="sw-text"
          className="fnx-input"
          maxLength={28}
          value={params.labelText ?? ""}
          onChange={(e) => setField("labelText", e.target.value)}
          placeholder="z. B. Lucy (oder leer für 2er-Pad)"
        />
      </ParameterField>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="sw-fsize" label="Schriftgröße (mm)">
          <input id="sw-fsize" type="number" step="0.5" min="4" max="32" className="fnx-input fnx-tabular" value={params.fontSizeMm ?? 12} onChange={(e) => setField("fontSizeMm", num(e.target.value, 12))} />
        </ParameterField>
        <ParameterField id="sw-hole" label="Aufhängung / Löcher">
          <select id="sw-hole" className="fnx-select" value={params.holeKind || "slot"} onChange={(e) => setField("holeKind", e.target.value)}>
            <option value="slot">Langloch (Schlüsselband)</option>
            <option value="single_hole">1 Rundloch</option>
            <option value="dual_hole">2 Schraub-/Ösenlöcher</option>
            <option value="none">Ohne Loch (Klebepad)</option>
          </select>
        </ParameterField>
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5 }}>
        <input type="checkbox" checked={Boolean(params.textVertical)} onChange={(e) => setField("textVertical", e.target.checked)} />
        <span>Schrift vertikal ausrichten (wie Schlüsselband „Lucy“)</span>
      </label>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="sw-w" label="Breite (mm)">
          <input id="sw-w" type="number" step="1" min="14" max="120" className="fnx-input fnx-tabular" value={params.widthMm ?? 24} onChange={(e) => setField("widthMm", num(e.target.value, 24))} />
        </ParameterField>
        <ParameterField id="sw-l" label="Gesamtlänge (mm)">
          <input id="sw-l" type="number" step="1" min="16" max="180" className="fnx-input fnx-tabular" value={params.lengthMm ?? 82} onChange={(e) => setField("lengthMm", num(e.target.value, 82))} />
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="sw-ct" label="Trägerstärke (mm)">
          <input id="sw-ct" type="number" step="0.1" min="0.7" max="8" className="fnx-input fnx-tabular" value={params.carrierThicknessMm ?? 1.0} onChange={(e) => setField("carrierThicknessMm", num(e.target.value, 1.0))} />
        </ParameterField>
        <ParameterField id="sw-pt" label="Schildstärke (mm)">
          <input id="sw-pt" type="number" step="0.1" min="0.8" max="8" className="fnx-input fnx-tabular" value={params.plateThicknessMm ?? 1.6} onChange={(e) => setField("plateThicknessMm", num(e.target.value, 1.6))} />
        </ParameterField>
      </div>

      {kind === "mushroom_lock" ? (
        <ParameterField id="sw-snap" label="Pilzkopf Klick-Stärke">
          <select id="sw-snap" className="fnx-select" value={params.snapStrength || "medium"} onChange={(e) => setField("snapStrength", e.target.value)}>
            <option value="light">Leicht (einfach abziehbar, ideal für PLA)</option>
            <option value="medium">Mittel (ausgewogener Klick · Empfohlen)</option>
            <option value="firm">Fest (starker Halt, ideal für PETG/TPU)</option>
          </select>
        </ParameterField>
      ) : (
        <ParameterField id="sw-clr" label="Steck- / Schiebespiel (mm)">
          <input id="sw-clr" type="number" step="0.05" min="0.05" max="0.8" className="fnx-input fnx-tabular" value={params.clearanceMm ?? 0.25} onChange={(e) => setField("clearanceMm", num(e.target.value, 0.25))} />
        </ParameterField>
      )}

      {kind === "magnet_swap" && (
        <div className="fnx-grid fnx-grid-2">
          <ParameterField id="sw-md" label="Magnet Ø (mm)">
            <input id="sw-md" type="number" step="0.5" min="3" max="20" className="fnx-input fnx-tabular" value={params.magnetDiameterMm ?? 6} onChange={(e) => setField("magnetDiameterMm", num(e.target.value, 6))} />
          </ParameterField>
          <ParameterField id="sw-mh" label="Magnettiefe (mm)">
            <input id="sw-mh" type="number" step="0.1" min="1" max="5" className="fnx-input fnx-tabular" value={params.magnetDepthMm ?? 2.1} onChange={(e) => setField("magnetDepthMm", num(e.target.value, 2.1))} />
          </ParameterField>
        </div>
      )}

      <div className="fnx-grid fnx-grid-3">
        <ParameterField id="sw-c1" label="Träger">
          <input id="sw-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.carrierHex || "#1E293B"} onChange={(e) => setMat("carrierHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="sw-c2" label="Schild">
          <input id="sw-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.plateHex || "#1D78D8"} onChange={(e) => setMat("plateHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="sw-c3" label="Schrift">
          <input id="sw-c3" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.textHex || "#DC2626"} onChange={(e) => setMat("textHex", e.target.value)} />
        </ParameterField>
      </div>
    </div>
  );
}
