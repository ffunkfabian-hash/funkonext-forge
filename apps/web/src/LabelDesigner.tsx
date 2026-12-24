import React from "react";
import { LockedContext } from "./AccountGate.js";
import { OUTLINE_SHAPES, issueUserText } from "@funkonext/contracts";
import { Button, ParameterField } from "@funkonext/ui/primitives";
import { DesignPreview, DesignWindow, Num, type DesignSheet } from "./DesignWindow.js";
import { FontPicker } from "./FontPicker.js";
import { QrContentFields } from "./QrContentFields.js";
import { boundsOf, labelAdapter, type DesignElement, type DrawnItems, type Point } from "./design-model.js";
import { freeBlockId, setLabelOutline, setLabelQr } from "./guest-parameters.js";

type Params = Record<string, any>;

/** Basic outlines and every closed shape of the library. */
export function LabelOutlineSelect({ id, params, onChange }: { id: string; params: Params; onChange: (next: Params) => void }) {
  const { kind, shapeId } = params.outline;
  return (
    <ParameterField id={id} label="Außenform">
      <select id={id} className="fnx-select" value={kind === "shape" ? `shape:${shapeId}` : kind} onChange={(e) => onChange(setLabelOutline(params, e.target.value))}>
        <option value="rectangle">Rechteck</option>
        <option value="rounded_rectangle">Abgerundetes Rechteck</option>
        {/* The holder slides over straight edges only */}
        {params.family !== "insert_sign" && (
          <>
            <option value="circle">Kreis</option>
            <option value="ellipse">Ellipse</option>
            <option value="hexagon">Sechseck</option>
            <optgroup label="Besondere Formen">
              {OUTLINE_SHAPES.filter((s) => !["rect", "circle"].includes(s.id)).map((s) => <option key={s.id} value={`shape:${s.id}`}>{s.label}</option>)}
            </optgroup>
          </>
        )}
        {kind === "custom_svg" && <option value="custom_svg" disabled>Eigene SVG-Kontur</option>}
      </select>
    </ParameterField>
  );
}

function sheetOf(params: Params, metadata: Record<string, any>): DesignSheet {
  const { widthMm: w, heightMm: h } = params.size;
  const drawnOutline = (metadata.designOutline as Point[][] | undefined) ?? [];
  const b = boundsOf(drawnOutline);
  // The drawn outline belongs to the last answer of the server; while the size changes it is stretched to fit
  const outline: Point[][] = drawnOutline.length
    ? drawnOutline.map((l) => l.map(([x, y]): Point => [(x * w) / Math.max(0.1, b.x1 - b.x0), (y * h) / Math.max(0.1, b.y1 - b.y0)]))
    : [[[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]];
  const base = params.materials?.baseHex || "#243447";
  const marking =
    params.family === "stencil" ? "#f1f5f9" : params.marking?.mode === "engraved" ? "rgba(15,23,42,0.6)" : params.materials?.markingHex || "#F8FAFC";
  const mounting = params.mounting ?? {};
  return {
    bounds: { x0: -w / 2, y0: -h / 2, x1: w / 2, y1: h / 2 },
    unit: "mm",
    outline,
    fill: base,
    toneFill: { print: marking, cut: base },
    ...(metadata.designBorder ? { border: [{ loops: metadata.designBorder as Point[][], fill: marking }] } : {}),
    holes: [...(mounting.holes ?? []), ...(mounting.pockets ?? [])].map((m: any) => ({ x: m.xMm, y: m.yMm, r: m.diameterMm / 2, back: Boolean(mounting.pockets) })),
    gridStep: Math.max(w, h) > 150 ? 10 : 5,
    mirrored: false,
    keepsRotation: true,
  };
}

/** Preview of a sign with the button that opens the design window. Used by members and guests alike. */
export function LabelDesigner({ params, geometry, onChange }: {
  params: Params;
  geometry: { metadata?: Record<string, any>; issues?: any[] } | null;
  onChange: (next: Params) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const locked = React.useContext(LockedContext);
  const metadata = geometry?.metadata ?? {};
  const drawn = (metadata.designItems as DrawnItems | undefined) ?? [];
  // An answer without outlines, for example after an invalid value, keeps the last ones
  const lastDrawn = React.useRef<DrawnItems>(drawn);
  if (drawn.length) lastDrawn.current = drawn;
  const items = lastDrawn.current;
  const adapter = React.useMemo(() => labelAdapter(items), [items]);
  const sheet = sheetOf(params, metadata);
  const notes = [...new Set((geometry?.issues ?? []).filter((i) => i.severity === "blocker" || i.severity === "error").map((i) => issueUserText(i)))];

  const patch = (update: (draft: any) => void) => {
    const next = structuredClone(params);
    update(next);
    onChange(next);
  };
  const addQr = () =>
    patch((d) => {
      const size = Math.max(16, Math.min(30, Math.min(d.size.heightMm, d.size.widthMm) - 6));
      d.qrBlocks.push({ id: freeBlockId(d.qrBlocks, "qr"), payloadKind: "https_url", payload: "https://example.org", errorCorrection: "M", frame: { xMm: 0, yMm: 0, widthMm: size, heightMm: size, rotationDeg: 0 } });
    });

  const elementPanel = (element: DesignElement) => {
    const qrIndex = params.qrBlocks.findIndex((q: any) => q.id === element.id);
    if (qrIndex >= 0) {
      return (
        <QrContentFields
          key={element.id} idPrefix="ld-qr" payload={params.qrBlocks[qrIndex].payload ?? ""} texts={params.textBlocks.map((t: any) => String(t.text ?? ""))}
          onPayload={(payload) => onChange(setLabelQr(params, qrIndex, payload))}
        />
      );
    }
    const textIndex = params.textBlocks.findIndex((t: any) => t.id === element.id);
    if (textIndex < 0) return null;
    const block = params.textBlocks[textIndex];
    const set = (changes: Record<string, unknown>) => patch((d) => Object.assign(d.textBlocks[textIndex], changes));
    return (
      <>
        <ParameterField id="ld-text" label="Text">
          <textarea id="ld-text" data-text-field className="fnx-input" maxLength={240} rows={Math.min(5, String(block.text).split("\n").length + 1)} value={block.text} onChange={(e) => set({ text: e.target.value })} />
        </ParameterField>
        <FontPicker id="ld-font" value={block.fontAssetId} onChange={(fontAssetId) => set({ fontAssetId })} />
        <div className="fnx-design-numbers">
          <Num label="Schriftgröße" unit="mm" min={1} max={150} step={0.5} value={block.fontSizeMm} onValue={(v) => set({ fontSizeMm: v, ...(block.minFontSizeMm !== null ? { minFontSizeMm: Math.min(block.minFontSizeMm, v) } : {}) })} />
          <Num label="Zeichenabstand" unit="mm" min={-5} max={20} step={0.1} value={block.letterSpacingMm} onValue={(v) => set({ letterSpacingMm: v })} />
          <Num label="Zeilenabstand" min={0.7} max={3} step={0.1} value={block.lineHeightFactor} onValue={(v) => set({ lineHeightFactor: v })} />
        </div>
        <div className="fnx-design-row" role="group" aria-label="Textausrichtung">
          {([["left", "Links"], ["center", "Mitte"], ["right", "Rechts"]] as const).map(([id, label]) => (
            <Button key={id} size="sm" variant={block.horizontalAlign === id ? "primary" : "default"} aria-pressed={block.horizontalAlign === id} onClick={() => set({ horizontalAlign: id })}>{label}</Button>
          ))}
        </div>
        <label className="fnx-design-check">
          <input
            type="checkbox" checked={block.fitMode === "shrink_to_fit"}
            onChange={(e) => set(e.target.checked ? { fitMode: "shrink_to_fit", minFontSizeMm: Math.min(3, block.fontSizeMm) } : { fitMode: "fixed", minFontSizeMm: null })}
          />
          Text bei Platzmangel verkleinern
        </label>
      </>
    );
  };

  const canQr = params.marking?.mode === "raised" || params.marking?.mode === "flush_inlay";
  const colour = (key: "baseHex" | "markingHex", label: string, fallback: string) => (
    <label className="fnx-design-num">
      <span>{label}</span>
      <input type="color" className="fnx-input" value={params.materials?.[key] || fallback} onChange={(e) => patch((d) => { d.materials = { ...d.materials, [key]: e.target.value }; })} />
    </label>
  );
  return (
    <>
      <button type="button" className="fnx-design-open" onClick={() => setOpen(true)}>
        {!locked && <DesignPreview elements={adapter.elements(params)} sheet={sheet} />}
        <span>Frei gestalten</span>
      </button>
      {open && (
        <DesignWindow
          title="Schild gestalten"
          value={params}
          adapter={adapter}
          sheet={sheet}
          notes={notes}
          onChange={onChange}
          onClose={() => setOpen(false)}
          elementPanel={elementPanel}
          sheetPanel={
            <>
              <LabelOutlineSelect id="ld-outline" params={params} onChange={onChange} />
              {canQr && params.qrBlocks.length < 4 && <Button size="sm" onClick={addQr}>QR-Code einfügen</Button>}
              {params.family !== "stencil" && (
                <div className="fnx-design-numbers">
                  {colour("baseHex", "Schildfarbe", "#243447")}
                  {colour("markingHex", "Schriftfarbe", "#F8FAFC")}
                </div>
              )}
              <p className="fnx-design-note">Größe, Dicke und Befestigung stellst du im Editor ein. Bohrungen siehst du als Kreise, Taschen auf der Rückseite gestrichelt.</p>
            </>
          }
        />
      )}
    </>
  );
}
