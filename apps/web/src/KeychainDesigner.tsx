import React from "react";
import { LockedContext } from "./AccountGate.js";
import {
  MAX_TAG_LAYERS, MAX_TAG_TEXT, TAG_DEPTH_BOUNDS, isTagRelief, isTagText, issueUserText, tagFixFits,
  type TagFix, type TagLayer, type TagSolidProfile,
} from "@funkonext/contracts";
import { Button, ParameterField } from "@funkonext/ui/primitives";
import { DesignPreview, DesignWindow, Num, type DesignSheet } from "./DesignWindow.js";
import { DEFAULT_FONT_ID, FontPicker } from "./FontPicker.js";
import { QrContentFields } from "./QrContentFields.js";
import { boundsOf, type Bounds, type DesignElement, type DrawnItems, type Point } from "./design-model.js";
import { TAG_TONE_ORDER, addTagCode, layerColor, setTagText, tagAdapter, tagBodyBounds } from "./keychain-adapter.js";

type Params = Record<string, any>;
export type TagGeometry = { metadata?: Record<string, any>; issues?: any[] } | null;

export const TAG_COLOR_LABELS = ["Grundkörper", "Flächen", "Motiv und Schrift"];
const SOLIDS: ReadonlyArray<[TagSolidProfile, string]> = [
  ["dome", "Gewölbt"], ["point", "Spitze"], ["bevel", "Abgeschrägt"], ["crystal", "Kristall"], ["tiered", "Stufen"], ["pinched", "Gezogen"], ["twist", "Verdreht"],
];

/** Content of a layer that can be typed: a text or a QR code. */
export function LayerContent({ layer, idPrefix, params, onChange }: { layer: TagLayer; idPrefix: string; params: Params; onChange: (next: Params) => void }) {
  if (layer.qr !== undefined) {
    return (
      <QrContentFields
        idPrefix={`${idPrefix}-qr`} payload={layer.qr} texts={[]}
        onPayload={(qr) => onChange({ ...params, layers: params.layers.map((l: TagLayer) => (l.id === layer.id ? { ...l, qr } : l)) })}
      />
    );
  }
  return (
    <>
      <ParameterField id={`${idPrefix}-text`} label="Text" hint="Passt sich an den Platz des bisherigen Textes an.">
        <input
          id={`${idPrefix}-text`} data-text-field className="fnx-input" maxLength={MAX_TAG_TEXT} value={layer.text ?? ""}
          onChange={(e) => onChange(setTagText(params, layer.id, { text: e.target.value }, DEFAULT_FONT_ID))}
        />
      </ParameterField>
      <FontPicker id={`${idPrefix}-font`} value={layer.fontId ?? DEFAULT_FONT_ID} onChange={(fontId) => onChange(setTagText(params, layer.id, { fontId }, DEFAULT_FONT_ID))} />
    </>
  );
}

/** Preview of the tag with the button that opens the design window. */
export function KeychainDesigner({ params, geometry, onChange }: { params: Params; geometry: TagGeometry; onChange: (next: Params) => void }) {
  const [open, setOpen] = React.useState(false);
  const locked = React.useContext(LockedContext);
  const layers = params.layers as TagLayer[];
  const word = params.family === "word";
  // An answer without outlines, for example after an invalid value, keeps the last ones
  const last = React.useRef<Record<string, any>>({});
  if (geometry?.metadata?.designOutline) last.current = geometry.metadata;
  const metadata = last.current;
  const drawn = metadata.designItems as DrawnItems | undefined;
  const adapter = React.useMemo(() => tagAdapter(drawn ?? []), [drawn]);
  const texts = (severity: string) => [...new Set((geometry?.issues ?? []).filter((i) => i.severity === severity).map((i) => issueUserText(i)))];

  const outline = (metadata.designOutline as Point[][] | undefined) ?? [];
  const body = word ? boundsOf(outline) : tagBodyBounds(layers);
  const wanted: Bounds = body.x1 - body.x0 > 1
    ? { x0: body.x0 - 4, y0: body.y0 - 4, x1: body.x1 + 4, y1: body.y1 + 4 }
    : { x0: -36, y0: -20, x1: 36, y1: 20 };
  // While the window is open the sheet only grows, so nothing jumps under the pointer
  const kept = React.useRef<Bounds | null>(null);
  const k = open ? kept.current : null;
  const bounds = k
    ? { x0: Math.min(k.x0, wanted.x0), y0: Math.min(k.y0, wanted.y0), x1: Math.max(k.x1, wanted.x1), y1: Math.max(k.y1, wanted.y1) }
    : wanted;
  kept.current = bounds;

  const generated = word ? ((metadata.designGenerated as Array<{ loops: Point[][]; tone: string }> | undefined) ?? []) : [];
  const sheet: DesignSheet = {
    bounds,
    unit: "mm",
    // A free design brings its own body; a grey sheet lets light and dark bodies stand out
    ...(word ? { outline } : {}),
    fill: word ? params.colors[0] : "#94a3b8",
    toneFill: { engrave: "rgba(15,23,42,0.45)", cut: "rgba(15,23,42,0.75)", back: "rgba(148,163,184,0.35)", intersect: "rgba(148,163,184,0.18)" },
    toneOrder: TAG_TONE_ORDER,
    bodyTone: "add",
    // The hole of the eye is part of the outline already
    border: generated.filter((g) => g.tone !== "cut").map((g) => ({ loops: g.loops, fill: params.colors[g.tone === "area" ? 1 : 2], under: g.tone === "area" ? "inset" : "relief" })),
    holes: [],
    gridStep: 5,
    mirrored: false,
    keepsRotation: true,
  };

  const replaceLayer = (next: TagLayer) => onChange({ ...params, layers: layers.map((l) => (l.id === next.id ? next : l)) });
  const elementPanel = (element: DesignElement) => {
    const layer = layers.find((l) => l.id === element.id);
    if (!layer) return null;
    const code = layer.qr !== undefined;
    const current = layerColor(layer, params.colors);
    // Without relief neither the height nor a shaped top is built
    const flat = params.flatMarking === true && isTagRelief(layer);
    return (
      <>
        {(isTagText(layer) || code) && <LayerContent key={layer.id} layer={layer} idPrefix="kd" params={params} onChange={onChange} />}
        {["relief", "inset", "engrave"].includes(layer.op) && !flat && (
          <div className="fnx-design-numbers">
            <Num label={layer.op === "relief" ? "Höhe" : "Tiefe"} unit="mm" {...TAG_DEPTH_BOUNDS} value={layer.depth} onValue={(depth) => replaceLayer({ ...layer, depth })} />
          </div>
        )}
        {layer.op === "relief" && !flat && !code && !isTagText(layer) && (
          <ParameterField id="kd-solid" label="Aufsatz" hint="Gewölbte und spitze Aufsätze füllen Einbuchtungen und Löcher der Form aus.">
            <select
              id="kd-solid" className="fnx-select" value={layer.solid ?? "none"}
              onChange={(e) => {
                const { solid: _s, ...rest } = layer;
                replaceLayer(e.target.value === "none" ? rest : { ...rest, solid: e.target.value as TagSolidProfile, depth: Math.max(2, layer.depth) });
              }}
            >
              <option value="none">Flaches Relief</option>
              {layer.solid === "flat" && <option value="flat">Gerade</option>}
              {SOLIDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </ParameterField>
        )}
        {["relief", "inset", "region"].includes(layer.op) && !code && (
          <div className="fnx-design-row" role="group" aria-label="Farbe">
            {(params.colors as string[]).map((hex, i) => {
              const { color: _c, ...rest } = layer;
              const on = !layer.color && hex === current;
              return (
                <button
                  key={i} type="button" aria-pressed={on} title={`Farbe ${TAG_COLOR_LABELS[i]}`} aria-label={`Farbe ${TAG_COLOR_LABELS[i]}`}
                  onClick={() => replaceLayer({ ...rest, material: i as 0 | 1 | 2 })}
                  style={{ width: 36, height: 36, borderRadius: 8, background: hex, border: on ? "3px solid var(--fnx-accent)" : "1px solid var(--fnx-border)", cursor: "pointer" }}
                />
              );
            })}
            <label className="fnx-design-num">
              <span>Eigene Farbe</span>
              <input type="color" className="fnx-input" value={current} onChange={(e) => replaceLayer({ ...layer, color: e.target.value.toUpperCase() })} />
            </label>
          </div>
        )}
      </>
    );
  };

  // Only for the layers as they are now: the answer can belong to an earlier state
  const fixesLabel = React.useId();
  const fixes = ((geometry?.metadata?.printFixes as TagFix[] | undefined) ?? [])
    .filter((f) => tagFixFits(layers.find((l) => l.id === f.layerId), f))
    .map((f) => ({ key: `${f.code} ${f.layerId}`, label: f.label, apply: () => onChange({ ...params, layers: layers.map((l) => (l.id === f.layerId ? { ...l, ...f.change } : l)) }) }));

  const addQr = () => {
    const added = addTagCode(params, body);
    const made = adapter.copy(params, added, added.layers.map((l) => l.id), [(f) => f]);
    if (made.ids.length) onChange(made.value);
  };

  return (
    <>
      <button type="button" className="fnx-design-open" onClick={() => setOpen(true)}>
        {/* The front, without the pockets of the back */}
        {!locked && <DesignPreview elements={adapter.elements(params).filter((e) => e.tone !== "back")} sheet={sheet} />}
        <span>Frei gestalten</span>
      </button>
      {fixes.length > 0 && (
        <div className="fnx-design-fixes" role="group" aria-labelledby={fixesLabel}>
          <span id={fixesLabel}>Für den Druck beheben:</span>
          {fixes.map((f) => <Button key={f.key} size="sm" onClick={f.apply}>{f.label}</Button>)}
        </div>
      )}
      {open && (
        <DesignWindow
          title="Anhänger gestalten"
          value={params}
          adapter={adapter}
          sheet={sheet}
          notes={texts("blocker")}
          hints={texts("warning")}
          fixes={fixes}
          onChange={onChange}
          onClose={() => setOpen(false)}
          elementPanel={elementPanel}
          sheetPanel={
            <>
              {layers.length < MAX_TAG_LAYERS && <Button size="sm" onClick={addQr}>QR-Code einfügen</Button>}
              <p className="fnx-design-note">
                {word
                  ? "Schriftzug und Öse änderst du im Editor. Hier legst du Formen, Symbole und weitere Texte dazu."
                  : "Jedes Teil hat eine Aufgabe: Grundkörper, Loch, eingelegt, vertieft oder erhaben. Dunkle Flächen sind Löcher, zum Beispiel die Öse."}
              </p>
            </>
          }
        />
      )}
    </>
  );
}
