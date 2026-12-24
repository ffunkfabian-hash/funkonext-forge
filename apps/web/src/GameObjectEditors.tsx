import React from "react";
import { LockedContext } from "./AccountGate.js";
import {
  BALL_REST,
  DRAWING_STARTERS,
  FIGURE_PART_BOUNDS,
  FIGURE_STARTERS,
  MAX_FIGURE_PARTS,
  normalizeDrawing,
  normalizeFigureParts,
  type DrawingPoint,
  type FigurePart,
  type FigurePartShape,
  type GameDrawing,
} from "@funkonext/contracts";
import { Button, NumberField, ParameterField, relativeLuminance } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { DesignPreview, DesignWindow, type DesignSheet } from "./DesignWindow.js";
import { FontPicker } from "./FontPicker.js";
import { drawingAdapter, retypeDrawingText, type DesignElement, type DrawingText } from "./design-model.js";

const boxStyle: React.CSSProperties = {
  display: "grid", gap: 10, padding: 12, borderRadius: 12, border: "1px solid var(--fnx-border)", background: "var(--fnx-surface-alt)",
};
const rowStyle: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" };
const noteStyle: React.CSSProperties = { margin: 0, fontSize: 12.5, color: "var(--fnx-text-muted)", lineHeight: 1.45 };
const groupLabel: React.CSSProperties = { fontSize: 12.5, color: "var(--fnx-text-muted)" };

interface Colors {
  body: string;
  accent: string;
}

/* ----------------------------------------------------------------------------
 * Figure kit
 * -------------------------------------------------------------------------- */

const SHAPE_LABELS: Record<FigurePartShape, string> = {
  round: "Scheibe oder Kegel", ball: "Kugel", square: "Viereck", hexagon: "Sechseck", star: "Stern", heart: "Herz",
};

/** Height a part takes up in the side view. A ball below another part is cut a little at the top; the view ignores that. */
const viewHeight = (part: FigurePart) => (part.shape === "ball" ? (part.bottomMm / 2) * (1 + BALL_REST) : part.heightMm);

export function FigureKitEditor({ parts: raw, colors, onChange }: { parts: unknown; colors: Colors; onChange: (parts: FigurePart[]) => void }) {
  const parts = normalizeFigureParts(raw);
  const [selected, setSelected] = React.useState(0);
  const index = Math.min(selected, parts.length - 1);
  const part = parts[index]!;

  const update = (changes: Partial<FigurePart>) => onChange(parts.map((p, i) => (i === index ? { ...p, ...changes } : p)));
  const insert = (next: FigurePart) => {
    onChange([...parts.slice(0, index + 1), next, ...parts.slice(index + 1)]);
    setSelected(index + 1);
  };
  const move = (step: 1 | -1) => {
    const next = [...parts];
    [next[index], next[index + step]] = [next[index + step]!, next[index]!];
    onChange(next);
    setSelected(index + step);
  };

  const total = parts.reduce((sum, p) => sum + viewHeight(p), 0);
  const widest = Math.max(...parts.flatMap((p) => (p.shape === "ball" ? [p.bottomMm] : [p.bottomMm, p.topMm])));
  const pad = Math.max(total, widest) * 0.04 + 0.5;
  let z = 0;

  return (
    <div style={boxStyle}>
      <div style={rowStyle}>
        <span style={groupLabel}>Vorlage:</span>
        {FIGURE_STARTERS.map((s) => (
          <Button key={s.id} size="sm" onClick={() => { onChange(s.parts.map((p) => ({ ...p }))); setSelected(0); }}>{s.label}</Button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 14, alignItems: "stretch", flexWrap: "wrap" }}>
        <svg
          viewBox={`${-widest / 2 - pad} ${-total - pad} ${widest + 2 * pad} ${total + 2 * pad}`}
          style={{ flex: "0 0 128px", width: 128, maxHeight: 260, background: "var(--fnx-surface)", borderRadius: 10, border: "1px solid var(--fnx-border)" }}
          role="group"
          aria-label="Seitenansicht der Figur. Ein Teil antippen, um es zu bearbeiten."
        >
          {parts.map((p, i) => {
            const from = -z;
            z += viewHeight(p);
            const common = {
              fill: p.accent ? colors.accent : colors.body,
              stroke: i === index ? "var(--fnx-accent)" : "#64748b",
              strokeWidth: i === index ? 2.5 : 1,
              vectorEffect: "non-scaling-stroke" as const,
              // The selected part is outlined anyway, and focus selects
              style: { cursor: "pointer", outline: "none" },
              role: "button",
              onFocus: () => setSelected(i),
              tabIndex: 0,
              "aria-label": `Teil ${i + 1} von unten: ${SHAPE_LABELS[p.shape]}`,
              "aria-pressed": i === index,
              onClick: () => setSelected(i),
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(i); }
              },
            };
            if (p.shape === "ball") {
              const r = p.bottomMm / 2;
              const rest = r * BALL_REST;
              return <path key={i} d={`M ${-rest} ${from} A ${r} ${r} 0 1 1 ${rest} ${from} Z`} {...common} />;
            }
            return <path key={i} d={`M ${-p.bottomMm / 2} ${from} L ${p.bottomMm / 2} ${from} L ${p.topMm / 2} ${from - p.heightMm} L ${-p.topMm / 2} ${from - p.heightMm} Z`} {...common} />;
          })}
        </svg>
        <div style={{ flex: "1 1 210px", display: "grid", gap: 10, alignContent: "start", minWidth: 0 }}>
          <strong style={{ fontSize: 14 }}>Teil {index + 1} von {parts.length} (von unten)</strong>
          <ParameterField id="kit-shape" label="Form">
            <select id="kit-shape" className="fnx-select" value={part.shape} onChange={(e) => update({ shape: e.target.value as FigurePartShape })}>
              {Object.entries(SHAPE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </ParameterField>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="kit-bottom" label={part.shape === "ball" ? "Durchmesser" : "Breite unten"}>
              <NumberField key={`b${index}`} id="kit-bottom" {...FIGURE_PART_BOUNDS.bottomMm} unit="mm" value={part.bottomMm} onValue={(v) => update({ bottomMm: v })} />
            </ParameterField>
            {part.shape !== "ball" && (
              <>
                <ParameterField id="kit-top" label="Breite oben">
                  <NumberField key={`t${index}`} id="kit-top" {...FIGURE_PART_BOUNDS.topMm} unit="mm" value={part.topMm} onValue={(v) => update({ topMm: v })} />
                </ParameterField>
                <ParameterField id="kit-height" label="Höhe">
                  <NumberField key={`h${index}`} id="kit-height" {...FIGURE_PART_BOUNDS.heightMm} unit="mm" value={part.heightMm} onValue={(v) => update({ heightMm: v })} />
                </ParameterField>
              </>
            )}
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}>
            <input type="checkbox" checked={part.accent} onChange={(e) => update({ accent: e.target.checked })} />
            <span>In zweiter Farbe</span>
          </label>
          <div style={rowStyle}>
            <Button size="sm" variant="primary" disabled={parts.length >= MAX_FIGURE_PARTS} onClick={() => insert({ shape: "round", bottomMm: Math.max(4, part.shape === "ball" ? part.bottomMm * 0.6 : part.topMm), topMm: Math.max(1.5, part.shape === "ball" ? part.bottomMm * 0.6 : part.topMm), heightMm: 5, accent: false })}>
              + Teil darüber
            </Button>
            <Button size="sm" disabled={index === parts.length - 1} aria-label="Teil nach oben schieben" onClick={() => move(1)}>↑</Button>
            <Button size="sm" disabled={index === 0} aria-label="Teil nach unten schieben" onClick={() => move(-1)}>↓</Button>
            <Button size="sm" disabled={parts.length >= MAX_FIGURE_PARTS} onClick={() => insert({ ...part })}>Verdoppeln</Button>
            <Button size="sm" disabled={parts.length === 1} onClick={() => { onChange(parts.filter((_, i) => i !== index)); setSelected(Math.max(0, index - 1)); }}>Entfernen</Button>
          </div>
        </div>
      </div>
      <p style={noteStyle}>
        Steht ein Teil über das darunter hinaus, ergänzt die Forge eine Schräge. So druckt die Figur ohne Stützen.
      </p>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Drawing sheet
 * -------------------------------------------------------------------------- */

/** Text of a drawing: new letters are drawn by the server once typing pauses or the field is left. */
function DrawingTextFields({ element, onText }: { element: DesignElement; onText: (text: DrawingText) => Promise<void> }) {
  const { value, fontId } = element.text!;
  const [text, setText] = React.useState(value);
  const [error, setError] = React.useState("");
  /** What was asked for last; it becomes the text of the element when the answer arrives. */
  const wanted = React.useRef({ value, fontId });
  React.useEffect(() => {
    if (value === wanted.current.value && fontId === wanted.current.fontId) return;
    wanted.current = { value, fontId };
    setText(value);
  }, [value, fontId]);
  const send = (next: DrawingText) => {
    wanted.current = next;
    setError("");
    onText(next).catch((err: any) => {
      setError(err.message);
      if (wanted.current === next) wanted.current = { value, fontId };
    });
  };
  const sendTyped = () => { if (text.trim() && text !== wanted.current.value) send({ value: text, fontId: wanted.current.fontId }); };
  const latest = React.useRef(sendTyped);
  latest.current = sendTyped;
  React.useEffect(() => {
    const timer = setTimeout(() => latest.current(), 450);
    return () => clearTimeout(timer);
  }, [text]);
  React.useEffect(() => () => latest.current(), []);
  return (
    <>
      <ParameterField id="de-text" label="Text">
        <input id="de-text" data-text-field className="fnx-input" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} onBlur={sendTyped} />
      </ParameterField>
      <FontPicker id="de-font" value={fontId} onChange={(id) => send({ value: text.trim() ? text : value, fontId: id })} />
      {error && <p role="alert" style={noteStyle}>{error}</p>}
    </>
  );
}

export function DrawingEditor({
  drawing: raw,
  colors,
  figure,
  onChange,
}: {
  drawing: unknown;
  colors: Colors;
  /** A figure stands on the lower edge and can carry a second colour; a motif is one colour on the piece. */
  figure: boolean;
  onChange: (drawing: GameDrawing) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const value = React.useMemo(() => normalizeDrawing(raw), [raw]);
  const newest = React.useRef(value);
  newest.current = value;
  const adapter = React.useMemo(() => drawingAdapter(figure), [figure]);
  // A pale figure needs a dark sheet to be seen
  const paper = relativeLuminance(colors.body) > 0.4 ? "#475569" : "#e2e8f0";
  const sheet: DesignSheet = {
    bounds: { x0: 0, y0: 0, x1: 100, y1: 100 },
    unit: "",
    // A motif is printed in the second colour on its piece; holes show what lies below
    fill: figure ? paper : colors.body,
    toneFill: figure ? { fill: colors.body, accent: colors.accent, hole: paper } : { fill: colors.accent, hole: colors.body },
    toneOrder: ["fill", "hole", "accent"],
    holes: [],
    gridStep: 10,
    mirrored: value.mirror,
    keepsRotation: false,
  };
  const locked = React.useContext(LockedContext);
  // Answers can arrive late and out of order: only the newest one counts, and only for the text it was asked for
  const publish = React.useRef(onChange);
  publish.current = onChange;
  const requests = React.useRef(new Map<string, number>());
  const setText = async (id: string, text: DrawingText) => {
    const before = newest.current.areas.find((a) => a.id === id)?.text;
    if (!before) return;
    const request = (requests.current.get(id) ?? 0) + 1;
    requests.current.set(id, request);
    const outline = await apiRequest<{ loops: DrawingPoint[][]; ratio: number }>("/public/design/text", { method: "POST", body: JSON.stringify({ text: text.value, fontId: text.fontId }) });
    if (requests.current.get(id) !== request) return;
    const next = retypeDrawingText(newest.current, id, before, text, outline);
    if (next) publish.current(next);
  };
  const options = (
    <>
      <label className="fnx-design-check"><input type="checkbox" checked={value.mirror} onChange={(e) => onChange({ ...value, mirror: e.target.checked })} />Spiegeln: links und rechts gleich</label>
      {figure && <label className="fnx-design-check"><input type="checkbox" checked={value.foot} onChange={(e) => onChange({ ...value, foot: e.target.checked })} />Standfuß ergänzen</label>}
    </>
  );
  const starters = (
    <div style={rowStyle}>
      <span style={groupLabel}>Vorlage:</span>
      {DRAWING_STARTERS.map((s) => <Button key={s.id} size="sm" onClick={() => onChange(structuredClone(s.drawing))}>{s.label}</Button>)}
      <Button size="sm" onClick={() => onChange({ ...value, areas: [] })}>Leeres Blatt</Button>
    </div>
  );

  return (
    <div style={boxStyle}>
      <button type="button" className="fnx-design-open" onClick={() => setOpen(true)}>
        {!locked && <DesignPreview elements={adapter.elements(value)} sheet={sheet} />}
        <span>Zeichnen und gestalten</span>
      </button>
      {starters}
      {options}
      {open && (
        <DesignWindow
          title={figure ? "Figur zeichnen" : "Motiv zeichnen"}
          value={value}
          adapter={adapter}
          sheet={sheet}
          notes={value.areas.length === 0 ? ["Das Blatt ist leer. Füge eine Form ein oder zeichne los."] : []}
          onChange={onChange}
          onClose={() => setOpen(false)}
          elementPanel={(element) => (element.text ? <DrawingTextFields key={element.id} element={element} onText={(text) => setText(element.id, text)} /> : null)}
          sheetPanel={
            <>
              {starters}
              {options}
              <p className="fnx-design-note">{figure ? "Die Figur steht auf der Unterkante des Blatts." : "Das Blatt wird auf die Größe des Motivs gebracht."}</p>
            </>
          }
        />
      )}
    </div>
  );
}
