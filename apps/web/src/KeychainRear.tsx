import React from "react";
import {
  PRESS_CLEARANCE, REAR_MODULES, TAG_FASTENINGS, fitWordToSocket, setTagSocket, tagBasePlace, tagFastening, tagPressClearance,
  type TagFastening, type TagLayer, type TagPlace, type TagWord,
} from "@funkonext/contracts";
import { NumberField, ParameterField } from "@funkonext/ui/primitives";
import type { TagGeometry } from "./KeychainDesigner.js";
import { boundsOf, type DrawnItems } from "./design-model.js";

type Params = Record<string, any>;

/** Lettering is centred; its body is only known from the last calculated geometry. */
function wordPlace(params: Params, geometry: TagGeometry): TagPlace {
  const text = (geometry?.metadata?.designGenerated as DrawnItems | undefined)?.find((d) => d.id === "word-text");
  const b = boundsOf(text?.loops ?? []);
  const around = 2 * Number(params.word.marginMm);
  return { x: 0, y: 0, angle: 0, w: b.x1 - b.x0 + around, h: b.y1 - b.y0 + around };
}

/** Socket in the back of a key tag and the part that goes into it. */
export function KeychainRearFields({ params, geometry, onChange }: { params: Params; geometry: TagGeometry; onChange: (next: Params) => void }) {
  const layers = params.layers as TagLayer[];
  const fastening = tagFastening(layers);
  const active = TAG_FASTENINGS.find((f) => f.id === fastening);
  const part = REAR_MODULES.find((m) => m.id === params.rearModule);
  const apply = (next: TagFastening | null, clearance = tagPressClearance(layers)) => {
    const word = params.family === "word" && next ? fitWordToSocket(params.word as TagWord, next) : params.word;
    const place = params.family === "word" ? wordPlace({ ...params, word }, geometry) : tagBasePlace(layers);
    if (next && !place) return;
    const min = TAG_FASTENINGS.find((f) => f.id === next)?.minThicknessMm ?? 0;
    onChange({
      ...params,
      word,
      layers: setTagSocket(layers, next, place ?? { x: 0, y: 0, angle: 0, w: 0, h: 0 }, clearance),
      thicknessMm: Math.max(Number(params.thicknessMm), min),
      ...(next ? {} : { rearModule: "none" }),
    });
  };
  return (
      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="tag-rear" label="Aufnahme auf der Rückseite" hint={active?.hint}>
          <select id="tag-rear" className="fnx-select" value={fastening ?? "none"} onChange={(e) => apply(e.target.value === "none" ? null : (e.target.value as TagFastening))}>
            <option value="none">Ohne</option>
            {TAG_FASTENINGS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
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
      </div>
  );
}
