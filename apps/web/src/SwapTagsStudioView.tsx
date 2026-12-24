import React from "react";
import { SWAP_TAG_PARAMETER_BOUNDS } from "@funkonext/contracts";
import { NumberField, resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { TextFontField } from "./FontPicker.js";
import { ReliefField } from "./ReliefField.js";
import { apiRequest } from "./api.js";

const CONNECTOR_LABELS: Record<string, string> = {
  mushroom_lock: "Pilzkopf-Klett",
  dovetail_slide: "Schiebeführung (Schwalbenschwanz)",
  snap_pin: "Schlüsselloch",
  magnet_swap: "Magnet",
};

const CONNECTOR_TIPS: Record<string, string> = {
  mushroom_lock:
    "FDM-Tipp (Pilzkopf): PETG oder TPU 95A empfohlen, 0,12–0,16 mm Schichthöhe, keine Stützen. Das Namensschild druckt mit der Vorderseite nach unten und wird dadurch besonders glatt.",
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
          <Button size="sm" title="Zurück zu Mein Studio" onClick={onBack}>← Zurück</Button>
          <h1 style={{ margin: "10px 0 4px" }}>Steck- &amp; Wechselsysteme</h1>
          <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
            Ein Träger, beliebig viele Schilder zum Tauschen: mit Pilzkopf-Klett, Schiebeführung, Schlüsselloch oder Magnet.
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
                  src={resolveThumbnailUrl(tpl, "studio")}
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
                {busyId === tpl.templateId ? "Wird angelegt …" : "Vorlage anpassen →"}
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

  const kind = String(params.connectorKind || "mushroom_lock");

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <ParameterField id="sw-kind" label="Stecksystem-Prinzip">
        <select id="sw-kind" className="fnx-select" value={kind} onChange={(e) => setField("connectorKind", e.target.value)}>
          <option value="mushroom_lock">Pilzkopf-Klett (rastet ein)</option>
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
      <TextFontField id="sw-font" params={params} show={Boolean(params.labelText)} onChange={onChange} />
      {/* The other two systems are printed face down, so their text is always level with the surface */}
      {Boolean(params.labelText) && (kind === "dovetail_slide" || kind === "magnet_swap") && <ReliefField id="sw-relief" params={params} onChange={onChange} />}

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="sw-fsize" label="Schriftgröße (mm)">
          <NumberField id="sw-fsize" {...SWAP_TAG_PARAMETER_BOUNDS.fontSizeMm} unit="mm" value={params.fontSizeMm ?? 12} onValue={(v) => setField("fontSizeMm", v)} />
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
          <NumberField id="sw-w" {...SWAP_TAG_PARAMETER_BOUNDS.widthMm} unit="mm" value={params.widthMm ?? 24} onValue={(v) => setField("widthMm", v)} />
        </ParameterField>
        <ParameterField id="sw-l" label="Gesamtlänge (mm)">
          <NumberField id="sw-l" {...SWAP_TAG_PARAMETER_BOUNDS.lengthMm} unit="mm" value={params.lengthMm ?? 82} onValue={(v) => setField("lengthMm", v)} />
        </ParameterField>
      </div>

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="sw-ct" label="Trägerstärke (mm)">
          <NumberField id="sw-ct" {...SWAP_TAG_PARAMETER_BOUNDS.carrierThicknessMm} unit="mm" value={params.carrierThicknessMm ?? 1.0} onValue={(v) => setField("carrierThicknessMm", v)} />
        </ParameterField>
        <ParameterField id="sw-pt" label="Schildstärke (mm)">
          <NumberField id="sw-pt" {...SWAP_TAG_PARAMETER_BOUNDS.plateThicknessMm} unit="mm" value={params.plateThicknessMm ?? 1.6} onValue={(v) => setField("plateThicknessMm", v)} />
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
          <NumberField id="sw-clr" {...SWAP_TAG_PARAMETER_BOUNDS.clearanceMm} unit="mm" value={params.clearanceMm ?? 0.25} onValue={(v) => setField("clearanceMm", v)} />
        </ParameterField>
      )}

      {kind === "magnet_swap" && (
        <div className="fnx-grid fnx-grid-2">
          <ParameterField id="sw-md" label="Magnet Ø (mm)">
            <NumberField id="sw-md" {...SWAP_TAG_PARAMETER_BOUNDS.magnetDiameterMm} unit="mm" value={params.magnetDiameterMm ?? 6} onValue={(v) => setField("magnetDiameterMm", v)} />
          </ParameterField>
          <ParameterField id="sw-mh" label="Magnettiefe (mm)">
            <NumberField id="sw-mh" {...SWAP_TAG_PARAMETER_BOUNDS.magnetDepthMm} unit="mm" value={params.magnetDepthMm ?? 2.1} onValue={(v) => setField("magnetDepthMm", v)} />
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
