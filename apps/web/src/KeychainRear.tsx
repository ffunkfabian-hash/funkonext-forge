import React from "react";
import {
  MAX_TAG_LAYERS, PRESS_CLEARANCE, PRESS_GAUGE_CLEARANCES, REAR_MODULES, TAG_FASTENINGS, applyTagSocket, canAddTagSocket, getPrinterProfile, hasTagPocket, tagFastening, tagPressClearance,
  type TagFastening, type TagLayer, type TagRearState,
} from "@funkonext/contracts";
import { NumberField, ParameterField } from "@funkonext/ui/primitives";
import type { TagGeometry } from "./KeychainDesigner.js";
import { boundsOf, type DrawnItems } from "./design-model.js";

type Params = Record<string, any>;

/** The size of lettering is only known from the last calculated geometry. */
function wordSize(geometry: TagGeometry) {
  const text = (geometry?.metadata?.designGenerated as DrawnItems | undefined)?.find((d) => d.id === "word-text");
  if (!text?.loops.length) return null;
  const b = boundsOf(text.loops);
  return { w: b.x1 - b.x0, h: b.y1 - b.y0 };
}

/** Socket in the back of a key tag and the part that goes into it. */
export function KeychainRearFields({ params, geometry, onChange }: { params: Params; geometry: TagGeometry; onChange: (next: Params) => void }) {
  const layers = params.layers as TagLayer[];
  const fastening = tagFastening(layers);
  const active = TAG_FASTENINGS.find((f) => f.id === fastening);
  const part = REAR_MODULES.find((m) => m.id === params.rearModule);
  const apply = (next: TagFastening | null, clearance = tagPressClearance(layers)) => {
    const bedMm = Math.max(...getPrinterProfile(params.printerProfileId).usableVolumeMm.slice(0, 2));
    const changed = applyTagSocket({ ...params, thicknessMm: Number(params.thicknessMm) } as TagRearState, next, { clearanceMm: clearance, text: wordSize(geometry), bedMm });
    if (changed) onChange({ ...params, ...changed, ...(next ? {} : { rearModule: "none" }) });
  };
  const full = !canAddTagSocket(layers, "screw") && !fastening;
  return (
      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="tag-rear" label="Aufnahme auf der Rückseite" hint={hasTagPocket(layers) && !fastening ? "Dort sitzt schon eine Tasche für einen Magneten oder ein Klebepad. Wähle sie unter „Befestigung“ ab." : full ? `Dafür sind zu viele Ebenen belegt, möglich sind höchstens ${MAX_TAG_LAYERS}. Lösche oder verbinde einige im Gestaltungsfenster.` : active?.hint}>
          <select id="tag-rear" className="fnx-select" value={fastening ?? "none"} onChange={(e) => apply(e.target.value === "none" ? null : (e.target.value as TagFastening))}>
            <option value="none">Ohne</option>
            {TAG_FASTENINGS.map((f) => <option key={f.id} value={f.id} disabled={!canAddTagSocket(layers, f.id)}>{f.label}</option>)}
          </select>
        </ParameterField>
        {fastening && (
          <ParameterField id="tag-rear-part" label="Teil dazu drucken" hint={part?.description}>
            <select id="tag-rear-part" className="fnx-select" value={params.rearModule ?? "none"} onChange={(e) => onChange({ ...params, rearModule: e.target.value })}>
              <option value="none">Nur den Anhänger</option>
              {REAR_MODULES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </ParameterField>
        )}
        {fastening === "press" && (
          <ParameterField id="tag-rear-play" label="Spiel der Zapfen" hint="Weniger hält fester, mehr steckt sich leichter.">
            <NumberField id="tag-rear-play" min={PRESS_CLEARANCE.min} max={PRESS_CLEARANCE.max} step={PRESS_CLEARANCE.step} unit="mm" value={tagPressClearance(layers)} onValue={(v) => apply("press", v)} />
          </ParameterField>
        )}
        {fastening === "press" && (
          <p className="fnx-field" style={{ margin: 0, color: "var(--fnx-text-muted)", fontSize: 13 }}>
            Welches Spiel passt, zeigt eine Steckpassprobe:{" "}
            <a href="/collections/anhaenger-steckpassprobe-leiste" target="_blank" rel="noopener">Passleiste</a> und{" "}
            <a href="/collections/anhaenger-steckpassprobe-stecker" target="_blank" rel="noopener">Prüfstecker</a> drucken. Die Lochpaare 1 bis 5 haben {PRESS_GAUGE_CLEARANCES.map((c) => `${c > 0 ? "+" : ""}${String(c).replace(".", ",")}`).join(" / ")} mm Spiel; stell den Wert des Paars ein, in dem der Stecker fest sitzt und sich noch von Hand lösen lässt.
          </p>
        )}
      </div>
  );
}
