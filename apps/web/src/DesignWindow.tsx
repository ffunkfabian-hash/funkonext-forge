import React from "react";
import { SHAPE_CATEGORIES, SHAPE_LIBRARY, SPECIAL_CHARACTERS, SYMBOL_GROUPS, drawingOutline, mmText, tr } from "@funkonext/contracts";
import { Button, Dialog, ParameterField, clampNumber, evaluateNumberInput, formatNumberInput } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { DEFAULT_FONT_ID, FontPicker } from "./FontPicker.js";
import { ShapeButton, SymbolResults, type PickedShape } from "./SymbolResults.js";
import { TraceUpload } from "./TraceUpload.js";
import { HistoryButtons, isTyping, useHistoryControls } from "./history.js";
import {
  alignFrames,
  arrangeUnits,
  boundsOf,
  circlePattern,
  distributeFrames,
  fitFrame,
  frameBounds,
  gridPattern,
  mapLoops,
  normalAngle,
  resizeFrame,
  rebaseFrame,
  scaleWithin,
  simplifyOnSheet,
  snapBounds,
  strokeOutline,
  turnAround,
  unitOf,
  type AlignTo,
  type Bounds,
  type DesignAdapter,
  type DesignElement,
  type Frame,
  type NewShape,
  type OrderStep,
  type Point,
} from "./design-model.js";

export interface DesignSheet {
  bounds: Bounds;
  /** Unit of all numbers on the sheet; empty for drawings without a fixed size. */
  unit: "mm" | "";
  /** Outline of the piece the design is placed on; without one the whole sheet is used. */
  outline?: Point[][];
  fill: string;
  toneFill: Record<string, string>;
  /** Draws the elements by tone instead of in layers, the way the generator combines them. */
  toneOrder?: string[];
  /** Tone of the elements that form the piece itself and lie below everything else. */
  bodyTone?: string;
  /** Printed decoration that cannot be moved, such as the border of a sign. `under` names the tone that lies on top of it. */
  border?: Array<{ loops: Point[][]; fill: string; under?: string }>;
  /** Holes of the piece; `back` marks pockets that are open on the back only. */
  holes: Array<{ x: number; y: number; r: number; back?: boolean }>;
  gridStep: number;
  mirrored: boolean;
  /** The design remembers the rotation of an element. */
  keepsRotation: boolean;
}

type Tool = "select" | "points" | "hand" | "free" | "pen" | "line" | "polygon" | "rect" | "ellipse";
type Operation = "union" | "subtract" | "intersect" | "exclude" | "split" | "offset" | "round" | "outline";

type Drag =
  | { mode: "move"; frames: Map<string, Frame>; from: Point; hit: string; tap: "pick" | "drop" | "keep"; copy: boolean; moved: boolean }
  | { mode: "resize"; frames: Map<string, Frame>; box: Bounds; hx: number; hy: number; text: boolean }
  | { mode: "rotate"; frames: Map<string, Frame>; centre: Point; from: number }
  | { mode: "marquee"; from: Point; to: Point; keep: string[] }
  | { mode: "draw"; points: Point[] }
  | { mode: "point"; id: string; loops: Point[][]; loop: number; point: number; moved: boolean }
  | { mode: "pan"; from: [number, number]; centre: Point };

interface Live {
  frames?: Map<string, Frame>;
  points?: { id: string; loops: Point[][] };
  guides?: { x: number[]; y: number[] };
  readout?: string;
}

const TOOLS: ReadonlyArray<{ id: Tool; label: string; key: string; icon: string; hint: string; touchHint?: string }> = [
  { id: "select", label: "Auswählen", key: "V", icon: "M5 3 L19 12 L12.5 13.5 L9.5 20 Z", hint: "Antippen wählt aus, Ziehen verschiebt. Mit Umschalt mehrere auswählen, oder einen Rahmen aufziehen.", touchHint: "Antippen wählt aus, Ziehen verschiebt. Mit „Mehrere“ bleibt die Auswahl beim Antippen bestehen." },
  { id: "points", label: "Punkte bearbeiten", key: "A", icon: "M5 18 L10 6 L19 11 M3 16 h4 v4 h-4 Z M8 4 h4 v4 h-4 Z M17 9 h4 v4 h-4 Z", hint: "Punkte ziehen. Ein kleiner Punkt auf der Linie fügt einen neuen ein, Entf löscht den gewählten.", touchHint: "Punkte ziehen. Ein kleiner Punkt auf der Linie fügt einen neuen ein." },
  { id: "free", label: "Freihandfläche", key: "F", icon: "M4 16 C3 8 9 3 13 6 C17 9 21 6 20 12 C19 19 6 22 4 16 Z", hint: "Umriss ziehen. Beim Loslassen schließt er sich von selbst." },
  { id: "pen", label: "Stift", key: "B", icon: "M3 20 C7 10 10 22 13 13 C15 7 18 9 21 4", hint: "Eine Linie frei ziehen. Die Strichstärke stellst du oben ein." },
  { id: "line", label: "Linie", key: "L", icon: "M4 20 L20 4", hint: "Von Anfang bis Ende ziehen. Mit Umschalt rastet die Richtung ein.", touchHint: "Von Anfang bis Ende ziehen." },
  { id: "polygon", label: "Vieleck", key: "P", icon: "M5 19 L3 8 L12 3 L21 9 L17 20 Z", hint: "Ecken nacheinander antippen. Der erste Punkt oder Enter schließt die Form.", touchHint: "Ecken nacheinander antippen. Der erste Punkt schließt die Form." },
  { id: "rect", label: "Rechteck", key: "R", icon: "M4 6 H20 V18 H4 Z", hint: "Aufziehen. Mit Umschalt wird es ein Quadrat.", touchHint: "Mit dem Finger aufziehen." },
  { id: "ellipse", label: "Kreis", key: "C", icon: "M12 5 a9 7 0 1 0 .01 0 Z", hint: "Aufziehen. Mit Umschalt wird es ein Kreis.", touchHint: "Mit dem Finger aufziehen." },
  { id: "hand", label: "Ansicht verschieben", key: "H", icon: "M12 3 V21 M3 12 H21 M9 6 L12 3 L15 6 M9 18 L12 21 L15 18 M6 9 L3 12 L6 15 M18 9 L21 12 L18 15", hint: "Die Ansicht ziehen. Strg und Mausrad zoomt.", touchHint: "Die Ansicht ziehen. Größer und kleiner geht oben mit + und −." },
];
const ALIGN: ReadonlyArray<{ to: AlignTo; label: string; icon: string }> = [
  { to: "left", label: "Links ausrichten", icon: "M4 3 V21 M7 6 H19 V10 H7 Z M7 14 H14 V18 H7 Z" },
  { to: "center", label: "Waagerecht mittig", icon: "M12 3 V21 M5 6 H19 V10 H5 Z M8 14 H16 V18 H8 Z" },
  { to: "right", label: "Rechts ausrichten", icon: "M20 3 V21 M5 6 H17 V10 H5 Z M10 14 H17 V18 H10 Z" },
  { to: "top", label: "Oben ausrichten", icon: "M3 4 H21 M6 7 V19 H10 V7 Z M14 7 V14 H18 V7 Z" },
  { to: "middle", label: "Senkrecht mittig", icon: "M3 12 H21 M6 5 V19 H10 V5 Z M14 8 V16 H18 V8 Z" },
  { to: "bottom", label: "Unten ausrichten", icon: "M3 20 H21 M6 5 V17 H10 V5 Z M14 10 V17 H18 V10 Z" },
];
const ORDER: ReadonlyArray<[OrderStep, string]> = [["front", "Ganz nach vorn"], ["up", "Nach vorn"], ["down", "Nach hinten"], ["back", "Ganz nach hinten"]];
const COMBINE: ReadonlyArray<[Operation, string, string]> = [
  ["union", "Vereinigen", "Verschmilzt die Teile zu einem"],
  ["subtract", "Abziehen", "Schneidet die oberen Teile aus dem untersten aus"],
  ["intersect", "Schnittmenge", "Behält nur, was alle gemeinsam haben"],
  ["exclude", "Kombinieren", "Entfernt, was sich überlappt"],
];
const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const;

const ToolIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={d} /></svg>
);
const mirrored = (loops: Point[][], x: number) => loops.map((l) => l.map(([px, y]): Point => [2 * x - px, y]));
const pathOf = (loops: Point[][]) => loops.map((l) => `M${l.map(([x, y]) => `${x.toFixed(2)} ${(-y).toFixed(2)}`).join("L")}Z`).join("");
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const num = (v: number) => mmText(Math.round(v * 10) / 10);

/** Compact number field. Takes over its value on Enter or when it is left, so half-typed numbers change nothing. */
export function Num({ label, unit = "", value, min, max, step, integer = false, onValue }: {
  label: string; unit?: string; value: number; min: number; max: number; step: number; integer?: boolean; onValue: (value: number) => void;
}) {
  const shown = formatNumberInput(Math.round(value * 100) / 100);
  const [text, setText] = React.useState(shown);
  const [applied, setApplied] = React.useState(0);
  // Also after a value that was not taken over as it was, for example because the sheet ends there
  React.useEffect(() => setText(shown), [shown, applied]);
  const apply = (next: number) => {
    const v = clampNumber(integer ? Math.round(next) : Math.round(next * 100) / 100, min, max);
    setText(formatNumberInput(v));
    if (formatNumberInput(v) !== shown) { onValue(v); setApplied((n) => n + 1); }
  };
  const entered = () => {
    const state = evaluateNumberInput(text);
    return state.kind === "ok" ? state.value : value;
  };
  return (
    <label className="fnx-design-num">
      <span>{label}{unit && ` (${unit})`}</span>
      <input
        className="fnx-input fnx-tabular" type="text" inputMode="decimal" autoComplete="off" value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => { if (text !== shown) apply(entered()); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") apply(entered());
          else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); apply(entered() + (e.key === "ArrowUp" ? step : -step)); }
        }}
      />
    </label>
  );
}

function Handle({ at, r, hit, round = false, muted = false, filled = false, label, cursor, onDown }: {
  at: Point; r: number; hit: number; round?: boolean; muted?: boolean; filled?: boolean; label: string; cursor: string; onDown: (e: React.PointerEvent) => void;
}) {
  const look = { fill: filled ? "var(--fnx-accent)" : "#fff", stroke: "var(--fnx-accent)", strokeWidth: 1.5, vectorEffect: "non-scaling-stroke" as const, opacity: muted ? 0.65 : 1 };
  return (
    <g style={{ cursor }} onPointerDown={onDown}>
      <title>{label}</title>
      <circle cx={at[0]} cy={-at[1]} r={hit} fill="transparent" />
      {round ? <circle cx={at[0]} cy={-at[1]} r={r} {...look} /> : <rect x={at[0] - r} y={-at[1] - r} width={2 * r} height={2 * r} {...look} />}
    </g>
  );
}

/** Elements and fixed decoration from bottom to top; decoration without a place of its own is left to the caller. */
function stacked(elements: DesignElement[], sheet: DesignSheet): Array<DesignElement | { loops: Point[][]; fill: string; under?: string }> {
  const { toneOrder } = sheet;
  if (!toneOrder) return elements;
  return toneOrder.flatMap((tone) => [...(sheet.border ?? []).filter((b) => b.under === tone), ...elements.filter((e) => e.tone === tone)]);
}

/** Small picture of a design for the parameter panel. */
export function DesignPreview({ elements, sheet }: { elements: DesignElement[]; sheet: DesignSheet }) {
  const { bounds: b } = sheet;
  const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
  return (
    <svg className="fnx-design-preview" viewBox={`${b.x0 - w * 0.02} ${-b.y1 - h * 0.02} ${w * 1.04} ${h * 1.04}`} aria-hidden="true">
      {sheet.outline ? <path d={pathOf(sheet.outline)} fill={sheet.fill} /> : <rect x={b.x0} y={-b.y1} width={w} height={h} fill={sheet.fill} />}
      {stacked(elements, sheet).map((e, i) => {
        if (!("id" in e)) return <path key={`b${i}`} d={pathOf(e.loops)} fill={e.fill} fillRule="evenodd" />;
        const look = { fill: e.fill ?? sheet.toneFill[e.tone] ?? "#888", fillRule: e.loops.length > 1 ? ("evenodd" as const) : ("nonzero" as const) };
        return (
          <React.Fragment key={e.id}>
            {sheet.mirrored && <path d={pathOf(mirrored(e.loops, (b.x0 + b.x1) / 2))} {...look} />}
            <path d={pathOf(e.loops)} {...look} />
          </React.Fragment>
        );
      })}
      {sheet.border?.filter((b) => !b.under).map((b, i) => <path key={i} d={pathOf(b.loops)} fill={b.fill} fillRule="evenodd" />)}
      {sheet.holes.filter((hole) => !hole.back).map((hole, i) => <circle key={i} cx={hole.x} cy={-hole.y} r={hole.r} fill="var(--fnx-surface)" />)}
    </svg>
  );
}

/**
 * Full-screen window to arrange and draw shapes, symbols and texts. It works on any design that has an adapter and
 * hands every finished change back at once, so undo, saving and the 3D preview behind it stay in step.
 */
export function DesignWindow<V>({
  title,
  value,
  adapter,
  sheet,
  notes,
  hints = [],
  fixes = [],
  onChange,
  onClose,
  sheetPanel,
  elementPanel,
}: {
  title: string;
  value: V;
  adapter: DesignAdapter<V>;
  sheet: DesignSheet;
  /** Why the piece cannot be printed at the moment. */
  notes: string[];
  /** What can be printed but will probably disappoint. */
  hints?: string[];
  /** Changes that remove such a problem with one click. */
  fixes?: Array<{ key?: string; label: string; apply: () => void }>;
  onChange: (value: V) => void;
  onClose: () => void;
  /** Settings of the whole sheet, shown while nothing is selected. */
  sheetPanel: React.ReactNode;
  /** Content of a single text or QR code. */
  elementPanel: (element: DesignElement) => React.ReactNode;
}) {
  const outerHistory = useHistoryControls();
  const [tool, setTool] = React.useState<Tool>("select");
  const [selection, setSelection] = React.useState<string[]>([]);
  const [point, setPoint] = React.useState<{ loop: number; point: number } | null>(null);
  const [corners, setCorners] = React.useState<Point[]>([]);
  const [cursor, setCursor] = React.useState<Point | null>(null);
  const [snap, setSnap] = React.useState(true);
  const [grid, setGrid] = React.useState(false);
  /** Adds to the selection like the Shift key, for fingers. */
  const [several, setSeveral] = React.useState(false);
  const [zoom, setZoom] = React.useState(1);
  const [lineWidth, setLineWidth] = React.useState(sheet.unit ? 1.6 : 5);
  const [amount, setAmount] = React.useState(sheet.unit ? 1 : 3);
  const [pattern, setPattern] = React.useState({ columns: 3, rows: 1, dx: 0, dy: 0, count: 6 });
  const [panel, setPanel] = React.useState<"insert" | "edit" | "layers">("insert");
  const [category, setCategory] = React.useState<string>(SHAPE_CATEGORIES[0]!);
  const [search, setSearch] = React.useState("");
  const [newText, setNewText] = React.useState("Text");
  const [newFont, setNewFont] = React.useState(DEFAULT_FONT_ID);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");

  const { bounds } = sheet;
  const [sheetW, sheetH] = [bounds.x1 - bounds.x0, bounds.y1 - bounds.y0];
  const middle: Point = [(bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2];
  const [centre, setCentre] = React.useState<Point>(middle);
  const margin = Math.max(sheetW, sheetH) * 0.09;
  const view = { w: (sheetW + 2 * margin) / zoom, h: (sheetH + 2 * margin) / zoom };

  const svgRef = React.useRef<SVGSVGElement | null>(null);
  const [unitsPerPx, setUnitsPerPx] = React.useState(0.2);
  React.useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const r = svg.getBoundingClientRect();
      if (r.width && r.height) setUnitsPerPx(Math.max(view.w / r.width, view.h / r.height));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [view.w, view.h]);

  // The newest value: an answer from the server must build on it, not on the one from when the request was sent
  const latest = React.useRef(value);
  latest.current = value;
  const publish = React.useRef(onChange);
  publish.current = onChange;
  // An answer that arrives after the window was closed would bring back the design from before that
  const closed = React.useRef(false);
  React.useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
  const commit = (next: V, sameStep = false) => {
    if (closed.current) return;
    setMessage("");
    if (JSON.stringify(next) === JSON.stringify(latest.current)) return;
    if (!sameStep) outerHistory?.separate();
    latest.current = next;
    publish.current(next);
  };

  // Pointer events can follow each other faster than the page is drawn, so the drag lives outside of React's state
  const drag = React.useRef<Drag | null>(null);
  /** The finger or mouse that drags; others are ignored meanwhile. */
  const dragPointer = React.useRef<number | null>(null);
  const live = React.useRef<Live>({});
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);

  const elements = React.useMemo(() => adapter.elements(value), [adapter, value]);
  const byId = React.useMemo(() => new Map(elements.map((e) => [e.id, e])), [elements]);
  // Undo and redo can take selected elements away. They must not be selected again when their name is given to another one
  React.useEffect(() => {
    setSelection((list) => (list.every((id) => byId.has(id)) ? list : list.filter((id) => byId.has(id))));
    setPoint((p) => (p && single?.points?.[p.loop]?.[p.point] ? p : null));
  }, [byId]);
  const chosen = selection.flatMap((id) => byId.get(id) ?? []);
  const ids = chosen.map((e) => e.id);
  const single = chosen.length === 1 ? chosen[0]! : null;
  const editing = tool === "points" && single?.points ? single : null;

  const frameNow = (e: DesignElement): Frame => live.current.frames?.get(e.id) ?? e.frame;
  const loopsNow = (e: DesignElement): Point[][] => {
    const to = live.current.frames?.get(e.id);
    if (!to) return e.loops;
    // While a text box is made wider its letters keep their size; the server sets them anew afterwards
    const d = drag.current;
    return mapLoops(e.loops, e.frame, e.kind === "text" && d?.mode === "resize" && !d.text ? { ...to, width: e.frame.width, height: e.frame.height } : to);
  };

  const withGroups = (list: string[]): string[] => {
    const groups = new Set(list.flatMap((id) => byId.get(id)?.group ?? []));
    return [...new Set([...list, ...elements.filter((e) => e.group !== undefined && groups.has(e.group)).map((e) => e.id)])];
  };
  const select = (list: string[]) => {
    setSelection(list);
    setPoint(null);
    if (list.length) setPanel("edit");
  };
  const changeTool = (next: Tool) => {
    setTool(next);
    setCorners([]);
    setCursor(null);
    setPoint(null);
    if (next !== "points" && next !== "select" && next !== "hand") setSelection([]);
  };

  /* ---- Pointer ---- */

  const toSheet = (e: { clientX: number; clientY: number }): Point => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svgRef.current!.getScreenCTM()!.inverse());
    return [p.x, -p.y];
  };
  const otherFinger = (e: React.PointerEvent) => drag.current !== null && dragPointer.current !== e.pointerId;
  const begin = (e: React.PointerEvent, next: Drag) => {
    e.stopPropagation();
    e.preventDefault();
    if (otherFinger(e)) return;
    dragPointer.current = e.pointerId;
    svgRef.current?.setPointerCapture(e.pointerId);
    svgRef.current?.focus({ preventScroll: true });
    drag.current = next;
    live.current = {};
    redraw();
  };
  /** Read from the newest design: a field may have handed in its value a moment ago. */
  const framesOf = (list: string[]) => new Map(adapter.elements(latest.current).filter((e) => list.includes(e.id)).map((e) => [e.id, e.frame] as const));
  const otherBounds = (moving: ReadonlyMap<string, Frame>): Bounds[] => [
    bounds,
    ...elements.filter((e) => !moving.has(e.id)).map((e) => frameBounds([e.frame])),
  ];
  const reach = 7 * unitsPerPx;
  const gridStep = grid ? sheet.gridStep : null;
  const snapped = (moving: Bounds, others: Bounds[], edges: Parameters<typeof snapBounds>[4] = null, off = false) =>
    off || !snap ? { dx: 0, dy: 0, x: [], y: [] } : snapBounds(moving, others, reach, gridStep, edges);
  const snapPoint = (p: Point, off = false): Point => {
    if (off || !snap) return p;
    const s = snapBounds({ x0: p[0], y0: p[1], x1: p[0], y1: p[1] }, [bounds], reach, gridStep, { x: [p[0]], y: [p[1]] });
    return [p[0] + s.dx, p[1] + s.dy];
  };

  const onElementDown = (e: React.PointerEvent, element: DesignElement) => {
    if (tool !== "select" && tool !== "points") return;
    if (e.button !== 0 || otherFinger(e)) return;
    const whole = withGroups([element.id]);
    let list = selection;
    const adding = e.shiftKey || (several && tool === "select");
    if (adding) {
      // With a finger, dragging a selected element moves the selection; only a tap takes it out
      const had = selection.includes(element.id);
      if (had && !e.shiftKey) { begin(e, { mode: "move", frames: framesOf(selection), from: toSheet(e), hit: element.id, tap: "drop", copy: false, moved: false }); return; }
      list = had ? selection.filter((id) => !whole.includes(id)) : [...selection, ...whole];
      select(list);
      if (!list.includes(element.id)) { e.stopPropagation(); return; }
    } else if (!selection.includes(element.id) && !(tool === "select" && chosen.some((c) => inFrame(c.frame, toSheet(e))))) {
      // A selected element can be dragged although another one lies on top of it
      list = tool === "points" ? [element.id] : whole;
      select(list);
    }
    begin(e, { mode: "move", frames: framesOf(list), from: toSheet(e), hit: element.id, tap: adding ? "keep" : "pick", copy: e.ctrlKey || e.metaKey, moved: false });
  };

  const onSheetDown = (e: React.PointerEvent) => {
    if (otherFinger(e)) return;
    if (e.button === 1 || tool === "hand") { begin(e, { mode: "pan", from: [e.clientX, e.clientY], centre }); return; }
    if (e.button !== 0) return;
    const at = toSheet(e);
    if (tool === "polygon") {
      e.preventDefault();
      svgRef.current?.focus({ preventScroll: true });
      const p = snapPoint(at, e.altKey);
      if (corners.length >= 3 && distance(corners[0]!, at) < 10 * unitsPerPx) finishPolygon(corners);
      else if (!corners.length || distance(corners[corners.length - 1]!, p) > unitsPerPx * 2) setCorners([...corners, p]);
      return;
    }
    if (tool === "select" || tool === "points") {
      const keep = e.shiftKey || several ? selection : [];
      select(keep);
      begin(e, { mode: "marquee", from: at, to: at, keep });
      return;
    }
    begin(e, { mode: "draw", points: [tool === "free" || tool === "pen" ? at : snapPoint(at, e.altKey)] });
  };

  const onMove = (e: React.PointerEvent) => {
    if (otherFinger(e)) return;
    const d = drag.current;
    if (!d) {
      if (tool === "polygon" && corners.length) setCursor(snapPoint(toSheet(e), e.altKey));
      return;
    }
    if (d.mode === "pan") {
      setCentre([d.centre[0] - (e.clientX - d.from[0]) * unitsPerPx, d.centre[1] + (e.clientY - d.from[1]) * unitsPerPx]);
      return;
    }
    const at = toSheet(e);
    if (d.mode === "move") {
      let [dx, dy] = [at[0] - d.from[0], at[1] - d.from[1]];
      if (!d.moved && Math.hypot(dx, dy) < 3 * unitsPerPx) return;
      d.moved = true;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const start = frameBounds([...d.frames.values()]);
      const s = snapped({ x0: start.x0 + dx, y0: start.y0 + dy, x1: start.x1 + dx, y1: start.y1 + dy }, otherBounds(d.copy ? new Map() : d.frames), null, e.altKey);
      const [mx, my] = [dx + s.dx, dy + s.dy];
      live.current = {
        frames: new Map([...d.frames].map(([id, f]) => [id, { ...f, x: f.x + mx, y: f.y + my }])),
        guides: s,
        readout: `${num(mx)} / ${num(my)}`,
      };
    } else if (d.mode === "resize") {
      const list = [...d.frames];
      if (list.length === 1) {
        const [id, f] = list[0]!;
        const even = byId.get(id)!.keepRatio || (d.hx !== 0 && d.hy !== 0 && !e.shiftKey);
        let to = at;
        let guides: { x: number[]; y: number[] } = { x: [], y: [] };
        if (f.rotation === 0) {
          const s = snapped(d.box, otherBounds(d.frames), { x: d.hx ? [at[0]] : [], y: d.hy ? [at[1]] : [] }, e.altKey);
          to = [at[0] + s.dx, at[1] + s.dy];
          guides = s;
        }
        const next = resizeFrame(f, d.hx, d.hy, to, even, 2 * unitsPerPx);
        live.current = { frames: new Map([[id, next]]), guides, readout: `${num(next.width)} × ${num(next.height)}` };
      } else {
        const box: Frame = { x: (d.box.x0 + d.box.x1) / 2, y: (d.box.y0 + d.box.y1) / 2, width: d.box.x1 - d.box.x0, height: d.box.y1 - d.box.y0, rotation: 0 };
        const to = frameBounds([resizeFrame(box, d.hx, d.hy, at, true, 4 * unitsPerPx)]);
        live.current = { frames: new Map(list.map(([id, f]) => [id, scaleWithin(f, d.box, to)])), readout: `${num(to.x1 - to.x0)} × ${num(to.y1 - to.y0)}` };
      }
    } else if (d.mode === "rotate") {
      const angle = (Math.atan2(at[1] - d.centre[1], at[0] - d.centre[0]) * 180) / Math.PI - d.from;
      const base = d.frames.size === 1 ? [...d.frames.values()][0]!.rotation : 0;
      let next = normalAngle(base + angle);
      const near = Math.round(next / 15) * 15;
      if (e.shiftKey || (snap && Math.abs(next - near) < 3)) next = near;
      live.current = { frames: turned(d.frames, d.centre, next - base), readout: `${num(normalAngle(next))}°` };
    } else if (d.mode === "marquee") {
      d.to = at;
    } else if (d.mode === "point") {
      const p = snapPoint(at, e.altKey);
      d.moved = true;
      d.loops = d.loops.map((l, i) => (i === d.loop ? l.map((q, k) => (k === d.point ? p : q)) : l));
      live.current = { points: { id: d.id, loops: d.loops }, readout: `${num(p[0])} / ${num(p[1])}` };
    } else if (d.mode === "draw") {
      if (tool === "free" || tool === "pen") d.points.push(at);
      else {
        let to = snapPoint(at, e.altKey);
        const from = d.points[0]!;
        if (e.shiftKey) {
          const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
          if (tool === "line") {
            const a = (Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * Math.PI) / 12;
            to = [from[0] + Math.hypot(dx, dy) * Math.cos(a), from[1] + Math.hypot(dx, dy) * Math.sin(a)];
          } else {
            const s = Math.max(Math.abs(dx), Math.abs(dy));
            to = [from[0] + (Math.sign(dx) || 1) * s, from[1] + (Math.sign(dy) || 1) * s];
          }
        }
        d.points = [from, to];
        live.current = { readout: tool === "line" ? num(distance(from, to)) : `${num(Math.abs(to[0] - from[0]))} × ${num(Math.abs(to[1] - from[1]))}` };
      }
    }
    redraw();
  };

  const cancelDrag = () => {
    drag.current = null;
    live.current = {};
    redraw();
  };

  const onEnd = (e: React.PointerEvent) => {
    if (otherFinger(e)) return;
    const d = drag.current;
    const { frames: dragged } = live.current;
    cancelDrag();
    if (!d) return;
    // A text typed just before can have been set anew during the drag; its new size must stay
    const frames = dragged && "frames" in d
      ? new Map([...dragged].map(([id, to]) => [id, d.mode === "move" && d.copy ? to : rebaseFrame(d.frames.get(id) ?? to, to, byId.get(id)?.frame ?? to)] as const))
      : dragged;
    if (d.mode === "move") {
      if (!d.moved) {
        const whole = withGroups([d.hit]);
        // A click without dragging picks the element under the pointer, also out of a larger selection
        if (d.tap === "drop") setSelection(selection.filter((id) => !whole.includes(id)));
        else if (tool === "select" && d.tap === "pick" && (selection.length > whole.length || !selection.includes(d.hit))) select(whole);
      } else if (frames && d.copy) {
        const made = adapter.copy(value, value, [...frames.keys()], [(f) => {
          const [id, from] = [...d.frames][0]!;
          return { ...f, x: f.x + frames.get(id)!.x - from.x, y: f.y + frames.get(id)!.y - from.y };
        }]);
        finishCopy(made);
      } else if (frames) commit(adapter.setFrames(value, frames));
    } else if (d.mode === "resize") {
      if (frames) commit(adapter.setFrames(value, frames, { scaleText: d.text }));
    } else if (d.mode === "rotate") {
      if (frames) commit(adapter.setFrames(value, frames));
    } else if (d.mode === "point") {
      if (d.moved) commit(adapter.setPoints(value, d.id, d.loops, single?.smooth ?? false));
    } else if (d.mode === "marquee") {
      const box = boundsOf([[d.from, d.to]]);
      if (box.x1 - box.x0 + box.y1 - box.y0 < 6 * unitsPerPx) return;
      const inside = elements.filter((e) => { const b = frameBounds([e.frame]); return b.x0 >= box.x0 && b.x1 <= box.x1 && b.y0 >= box.y0 && b.y1 <= box.y1; });
      const list = withGroups([...d.keep, ...inside.map((e) => e.id)]);
      if (list.length) select(list);
    } else if (d.mode === "draw") finishDrawing(d.points);
  };

  /* ---- Creating ---- */

  const defaultTone = adapter.tones[0]!.id;
  const place = (shape: NewShape, frame: Frame, tone = defaultTone) => {
    const made = adapter.addShape(latest.current, shape, frame, tone);
    if (!made) { setMessage("Auf das Blatt passt kein weiteres Teil. Vereinige oder lösche welche."); return; }
    commit(made.value);
    select([made.id]);
  };
  const placeOutline = (name: string, points: Point[], smooth = false) => {
    if (points.length < 3) return;
    const b = boundsOf([points]);
    if (Math.max(b.x1 - b.x0, b.y1 - b.y0) < 4 * unitsPerPx) return;
    const fitted = fitFrame([points], smooth);
    place({ name, loops: fitted.loops, smooth }, fitted.frame);
  };
  const finishDrawing = (points: Point[]) => {
    const [a, b] = [points[0]!, points[points.length - 1]!];
    if (tool === "free") placeOutline("Freihandfläche", simplifyOnSheet(points), true);
    else if (tool === "pen") placeOutline("Stiftlinie", strokeOutline(thin(points), lineWidth));
    else if (tool === "line") { if (distance(a, b) > 4 * unitsPerPx) placeOutline("Linie", strokeOutline([a, b], lineWidth)); }
    else if (Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) > 3 * unitsPerPx) {
      const shape = SHAPE_LIBRARY.find((s) => s.id === (tool === "rect" ? "rect" : "circle"))!;
      place({ name: tool === "rect" ? "Rechteck" : "Kreis", loops: shape.loops }, { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]), rotation: 0 });
    }
    if (tool !== "free" && tool !== "pen") setTool("select");
  };
  const thin = (points: Point[]) => points.filter((p, i) => i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 50) === 0);
  const finishPolygon = (points: Point[]) => {
    setCorners([]);
    setCursor(null);
    if (points.length >= 3) { placeOutline("Vieleck", points); setTool("select"); }
  };
  const inView = (ratio: number, part: number): Frame => {
    const room = Math.min(sheetW, sheetH) * part;
    let [width, height] = [room * Math.sqrt(ratio), room / Math.sqrt(ratio)];
    const k = Math.min(1, (sheetW * 0.9) / width, (sheetH * 0.9) / height);
    [width, height] = [width * k, height * k];
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    return { x: clamp(centre[0], bounds.x0 + width / 2, bounds.x1 - width / 2), y: clamp(centre[1], bounds.y0 + height / 2, bounds.y1 - height / 2), width, height, rotation: 0 };
  };
  const pickShape = (shape: PickedShape) => {
    setTool("select");
    place({ name: shape.label, loops: shape.loops }, inView(shape.ratio, 0.4));
  };
  const request = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };
  const insertText = (text: string, fontId: string, part = 0.3) =>
    request(async () => {
      const outline = await apiRequest<{ loops: Point[][]; ratio: number }>("/public/design/text", { method: "POST", body: JSON.stringify({ text, fontId }) });
      const frame = inView(outline.ratio, part);
      const box = sheet.unit ? { ...frame, width: Math.min(sheetW * 0.94, frame.width * 1.12), height: frame.height * 1.5 } : frame;
      const made = adapter.addText(latest.current, text, fontId, { name: text, ...outline }, box);
      if (!made) { setMessage("Für diesen Text ist kein Platz mehr. Lösche zuerst ein anderes Teil."); return; }
      commit(made.value);
      setTool("select");
      select([made.id]);
    });

  /* ---- Changing the selection ---- */

  const finishCopy = (made: { value: V; ids: string[] }) => {
    if (!made.ids.length) { setMessage("So viele Teile passen nicht auf das Blatt."); return; }
    commit(made.value);
    select(made.ids);
  };
  const clipboard = React.useRef<{ source: V; ids: string[]; times: number } | null>(null);
  const step = Math.max(sheetW, sheetH) * 0.04;
  const copySelection = () => { if (ids.length) clipboard.current = { source: value, ids, times: 0 }; };
  const paste = () => {
    const c = clipboard.current;
    if (!c) return;
    c.times += 1;
    finishCopy(adapter.copy(value, c.source, c.ids, [(f) => ({ ...f, x: f.x + step * c.times, y: f.y - step * c.times })]));
  };
  const duplicate = () => { if (ids.length) finishCopy(adapter.copy(value, value, ids, [(f) => ({ ...f, x: f.x + step, y: f.y - step })])); };
  const remove = () => {
    if (editing && point) {
      const loop = editing.points![point.loop]!;
      if (loop.length > 3) commit(adapter.setPoints(value, editing.id, editing.points!.map((l, i) => (i === point.loop ? l.filter((_, k) => k !== point.point) : l)), editing.smooth ?? false));
      setPoint(null);
    } else if (ids.length) {
      commit(adapter.remove(value, ids));
      setSelection([]);
    }
  };
  const turned = (frames: ReadonlyMap<string, Frame>, about: Point, angle: number) =>
    new Map([...frames].map(([id, f]) => {
      const [x, y] = turnAround([f.x, f.y], about, angle);
      return [id, { ...f, x, y, rotation: normalAngle(f.rotation + angle) }] as const;
    }));
  const chosenBox = chosen.length ? frameBounds(chosen.map(frameNow)) : null;
  const boxCentre = (b: Bounds): Point => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const rotateBy = (angle: number) => { if (chosenBox) commit(adapter.setFrames(value, turned(framesOf(ids), boxCentre(chosenBox), angle))); };
  const nudge = (dx: number, dy: number) => commit(adapter.setFrames(value, new Map([...framesOf(ids)].map(([id, f]) => [id, { ...f, x: f.x + dx, y: f.y + dy }]))), true);
  /** Groups move as one piece when they are aligned. */
  const units = new Set(chosen.map(unitOf)).size;
  const align = (to: AlignTo) => {
    if (chosenBox) commit(adapter.setFrames(value, arrangeUnits(chosen, (boxes) => alignFrames(boxes, to, units > 1 ? chosenBox : bounds))));
  };
  const distribute = (axis: "x" | "y") => commit(adapter.setFrames(value, arrangeUnits(chosen, (boxes) => distributeFrames(boxes, axis))));
  const setFrame = (changes: Partial<Frame>) => { if (single) commit(adapter.setFrames(value, new Map([[single.id, { ...single.frame, ...changes }]]), { scaleText: false })); };
  const combine = (operation: Operation) =>
    request(async () => {
      const layered = elements.filter((e) => ids.includes(e.id) && e.kind !== "qr" && e.loops.length > 0);
      if (!layered.length) { setMessage("Das geht mit Formen, Symbolen und Texten."); return; }
      const before = latest.current;
      const { shapes } = await apiRequest<{ shapes: Point[][][] }>("/public/design/combine", {
        method: "POST",
        body: JSON.stringify({ operation, shapes: layered.map((e) => e.loops), amount }),
      });
      // Positions in the answer belong to the design it was asked for
      if (latest.current !== before || closed.current) return;
      if (!shapes.length) { setMessage(operation === "round" || operation === "outline" ? "Das Maß ist für diese Form zu groß. Wähle ein kleineres." : "Dabei bliebe nichts übrig."); return; }
      const made = adapter.replace(before, layered.map((e) => e.id), shapes, layered.length === 1 ? layered[0]!.label.slice(0, 40) : "Verbundene Form");
      if (!made) { setMessage("Das Ergebnis hat zu viele Teile."); return; }
      commit(made.value);
      select(made.ids);
    });
  const nextGroup = () => Math.max(0, ...elements.map((e) => e.group ?? 0)) + 1;
  const grouped = chosen.length > 1 && chosen.every((e) => e.group !== undefined && e.group === chosen[0]!.group);

  const zoomBy = (k: number, about?: Point) => {
    const next = Math.min(12, Math.max(1, zoom * k));
    if (next === 1) setCentre(middle);
    else if (about) setCentre([about[0] + ((centre[0] - about[0]) * zoom) / next, about[1] + ((centre[1] - about[1]) * zoom) / next]);
    setZoom(next);
  };
  const wheel = React.useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = (e) => {
    if (e.ctrlKey || e.metaKey) zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, toSheet(e));
    else if (zoom > 1) setCentre([centre[0] + (e.shiftKey ? e.deltaY : e.deltaX) * unitsPerPx, centre[1] - (e.shiftKey ? 0 : e.deltaY) * unitsPerPx]);
    else return;
    e.preventDefault();
  };
  React.useEffect(() => {
    const svg = svgRef.current;
    const onWheel = (e: WheelEvent) => wheel.current(e);
    svg?.addEventListener("wheel", onWheel, { passive: false });
    return () => svg?.removeEventListener("wheel", onWheel);
  }, []);

  /* ---- Keyboard ---- */

  const keys = React.useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (isTyping(e.target) || e.target instanceof HTMLSelectElement || drag.current) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      const run = ({ a: () => select(elements.map((x) => x.id)), c: copySelection, x: () => { copySelection(); remove(); }, v: paste, d: duplicate, g: () => {
        if (ids.length) commit(adapter.setGroup(value, ids, e.shiftKey ? null : nextGroup()));
      } } as Record<string, () => void>)[key];
      if (run) { e.preventDefault(); run(); }
      return;
    }
    if (e.altKey) return;
    if (key === "delete" || key === "backspace") { e.preventDefault(); remove(); return; }
    if (key === "enter" && tool === "polygon" && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); finishPolygon(corners); return; }
    const arrow = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1] } as Record<string, [number, number]>)[key];
    if (arrow) {
      if (!ids.length) return;
      e.preventDefault();
      const by = e.shiftKey ? sheet.gridStep : sheet.unit ? 0.2 : 0.5;
      nudge(arrow[0] * by, arrow[1] * by);
      return;
    }
    if (key === "+" || key === "-") { zoomBy(key === "+" ? 1.25 : 0.8); return; }
    const next = TOOLS.find((t) => t.key.toLowerCase() === key);
    if (next) changeTool(next.id);
  };
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    // Undoing in the middle of a drag would change the design under the pointer. The editor behind skips handled keys
    const whileDragging = (e: KeyboardEvent) => {
      if (drag.current && (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) e.preventDefault();
    };
    window.addEventListener("keydown", whileDragging, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", whileDragging, true);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  const history = outerHistory && {
    ...outerHistory,
    undo: () => { if (!drag.current) outerHistory.undo(); },
    redo: () => { if (!drag.current) outerHistory.redo(); },
  };
  /** Esc first leaves what is being done, then the tool, then the selection, and only then the window. */
  const escape = () => {
    if (drag.current) cancelDrag();
    else if (corners.length) { setCorners([]); setCursor(null); }
    else if (tool !== "select") changeTool("select");
    else if (selection.length) setSelection([]);
    else onClose();
  };

  /* ---- Drawing the sheet ---- */

  const px = (n: number) => n * unitsPerPx;
  const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  const passive = tool !== "select" && tool !== "points";
  const layers = sheet.toneOrder ? sheet.toneOrder.flatMap((tone) => elements.filter((e) => e.tone === tone)) : elements;
  const frame: Frame | null = single
    ? frameNow(single)
    : chosenBox && { x: (chosenBox.x0 + chosenBox.x1) / 2, y: (chosenBox.y0 + chosenBox.y1) / 2, width: chosenBox.x1 - chosenBox.x0, height: chosenBox.y1 - chosenBox.y0, rotation: 0 };
  const onFrame = (hx: number, hy: number, out = 0): Point => {
    const f = frame!;
    return turnAround([f.x + (hx * f.width) / 2, f.y + (hy * f.height) / 2 + out], [f.x, f.y], f.rotation);
  };
  const d = drag.current;
  const { guides, readout, points: livePoints } = live.current;
  const onlyEven = chosen.length > 1 || Boolean(single?.keepRatio);
  const editLoops = editing ? (livePoints?.id === editing.id ? livePoints.loops : editing.points!) : [];
  const showPoints = editLoops.reduce((n, l) => n + l.length, 0) <= 240;
  const activeTool = TOOLS.find((t) => t.id === tool)!;
  const found = search.trim()
    ? SHAPE_LIBRARY.filter((s) => `${tr(s.label)} ${tr(s.category)}`.toLowerCase().includes(search.trim().toLowerCase()))
    : SHAPE_LIBRARY.filter((s) => s.category === category);
  const gridLines = (from: number, to: number) => {
    const out: number[] = [];
    for (let v = Math.ceil(from / sheet.gridStep) * sheet.gridStep; v <= to + 1e-6; v += sheet.gridStep) out.push(v);
    return out;
  };
  const startResize = (e: React.PointerEvent, hx: number, hy: number) => {
    if (e.button !== 0 || !chosenBox) return;
    begin(e, { mode: "resize", frames: framesOf(ids), box: chosenBox, hx, hy, text: hx !== 0 && hy !== 0 && !e.shiftKey });
  };
  const moveStep = sheet.unit ? 0.5 : 1;

  const drawElement = (e: DesignElement) => {
    const loops = livePoints?.id === e.id ? null : loopsNow(e);
    const shown = loops ?? e.loops;
    const common = { fill: e.fill ?? sheet.toneFill[e.tone] ?? "#888", fillRule: shown.length > 1 ? ("evenodd" as const) : ("nonzero" as const) };
    return (
      <g key={e.id} opacity={livePoints?.id === e.id ? 0.35 : 1} onPointerDown={(ev) => onElementDown(ev, e)} style={{ cursor: passive ? "inherit" : "move" }} pointerEvents={passive ? "none" : "auto"}>
        {sheet.mirrored && <path d={pathOf(mirrored(shown, middle[0]))} {...common} pointerEvents="none" />}
        {shown.length > 0
          ? <path d={pathOf(shown)} {...common} stroke={e.tone === "hole" || e.tone === "cut" ? "#94a3b8" : "none"} strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
          : <path d={pathOf([corner4(frameNow(e))])} fill="rgba(148,163,184,0.25)" stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </g>
    );
  };

  return (
    <Dialog onClose={escape} labelledBy="fnx-design-title" className="fnx-design" dismissOnBackdrop={false}>
      <header className="fnx-design-bar">
        <h2 id="fnx-design-title">{title}</h2>
        {history && <HistoryButtons history={history} />}
        <div className="fnx-design-group" role="group" aria-label="Ansicht">
          <Button size="sm" aria-label="Verkleinern" onClick={() => zoomBy(0.8)} disabled={zoom <= 1}>−</Button>
          <span className="fnx-tabular" style={{ minWidth: 44, textAlign: "center", fontSize: 13 }}>{Math.round(zoom * 100)} %</span>
          <Button size="sm" aria-label="Vergrößern" onClick={() => zoomBy(1.25)} disabled={zoom >= 12}>+</Button>
        </div>
        <label className="fnx-design-check"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />Einrasten</label>
        <label className="fnx-design-check"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />Raster</label>
        <label className="fnx-design-check" title="Wie mit gedrückter Umschalttaste"><input type="checkbox" checked={several} onChange={(e) => setSeveral(e.target.checked)} />Mehrere</label>
        <Button size="sm" variant="primary" className="fnx-design-done" onClick={onClose}>Fertig</Button>
      </header>

      <div className="fnx-design-body" data-panel={panel}>
        <div className="fnx-design-tools" role="toolbar" aria-label="Werkzeuge">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className="fnx-design-tool" aria-pressed={tool === t.id} aria-label={t.label} title={`${t.label} (${t.key})`} onClick={() => changeTool(t.id)}>
              <ToolIcon d={t.icon} />
            </button>
          ))}
        </div>

        <div className="fnx-design-stage">
          <svg
            ref={svgRef}
            tabIndex={0}
            role="group"
            aria-label="Zeichenfläche"
            viewBox={`${centre[0] - view.w / 2} ${-centre[1] - view.h / 2} ${view.w} ${view.h}`}
            style={{ cursor: tool === "hand" ? "grab" : passive ? "crosshair" : "default" }}
            data-autofocus
            onPointerDownCapture={() => {
              // A field that is still being edited hands in its value when it loses the focus
              if (document.activeElement instanceof HTMLElement && isTyping(document.activeElement)) document.activeElement.blur();
            }}
            onPointerDown={onSheetDown}
            onPointerMove={onMove}
            onPointerUp={onEnd}
            onPointerCancel={(e) => { if (!otherFinger(e)) cancelDrag(); }}
            onLostPointerCapture={(e) => { if (drag.current && !otherFinger(e)) cancelDrag(); }}
            onDoubleClick={() => {
              if (tool === "polygon") finishPolygon(corners);
              else if (single?.points && tool === "select") setTool("points");
              else if (single?.text) document.querySelector<HTMLElement>(".fnx-design [data-text-field]")?.focus();
            }}
          >
            {sheet.outline
              ? <path d={pathOf(sheet.outline)} fill={sheet.fill} stroke="#64748b" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              : <rect x={bounds.x0} y={-bounds.y1} width={sheetW} height={sheetH} fill={sheet.fill} stroke="#64748b" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
            {layers.filter((e) => e.tone === sheet.bodyTone).map(drawElement)}
            {/* Letters and codes are hard to hit, so their whole box can be grabbed where nothing else is */}
            {!passive && layers.filter((e) => e.kind !== "shape").map((e) => (
              <path key={e.id} d={pathOf([corner4(frameNow(e))])} fill="transparent" style={{ cursor: "move" }} onPointerDown={(ev) => onElementDown(ev, e)} />
            ))}
            {stacked(elements, sheet).map((e, i) =>
              "id" in e ? e.tone !== sheet.bodyTone && drawElement(e) : <path key={`b${i}`} d={pathOf(e.loops)} fill={e.fill} fillRule="evenodd" pointerEvents="none" />)}
            <g pointerEvents="none">
              {sheet.border?.filter((b) => !b.under).map((b, i) => <path key={i} d={pathOf(b.loops)} fill={b.fill} fillRule="evenodd" />)}
              {sheet.holes.map((h, i) => <circle key={i} cx={h.x} cy={-h.y} r={h.r} fill={h.back ? "none" : "rgba(15,23,42,0.75)"} stroke="#cbd5e1" strokeDasharray={h.back ? "4 3" : undefined} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
              {grid && (
                <path
                  d={[...gridLines(bounds.x0, bounds.x1).map((v) => `M${v} ${-bounds.y1}V${-bounds.y0}`), ...gridLines(bounds.y0, bounds.y1).map((v) => `M${bounds.x0} ${-v}H${bounds.x1}`)].join("")}
                  stroke="#94a3b8" strokeOpacity={0.45} strokeWidth={1} vectorEffect="non-scaling-stroke"
                />
              )}
              {sheet.mirrored && <path d={`M${middle[0]} ${-bounds.y1}V${-bounds.y0}`} stroke="var(--fnx-accent)" strokeDasharray="6 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
              {guides?.x.map((v) => <path key={`x${v}`} d={`M${v} ${-bounds.y1 - margin}V${-bounds.y0 + margin}`} stroke="#ec4899" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
              {guides?.y.map((v) => <path key={`y${v}`} d={`M${bounds.x0 - margin} ${-v}H${bounds.x1 + margin}`} stroke="#ec4899" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
              {chosen.length > 1 && chosen.map((e) => <path key={e.id} d={pathOf([corner4(frameNow(e))])} fill="none" stroke="var(--fnx-accent)" strokeOpacity={0.6} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
              {d?.mode === "marquee" && <path d={pathOf([corner4(fromBox(boundsOf([[d.from, d.to]])))])} fill="rgba(234,88,12,0.12)" stroke="var(--fnx-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
              {d?.mode === "draw" && (
                tool === "rect" || tool === "ellipse"
                  ? (() => { const b = boundsOf([d.points]); return tool === "rect"
                      ? <rect x={b.x0} y={-b.y1} width={b.x1 - b.x0} height={b.y1 - b.y0} fill="rgba(234,88,12,0.3)" stroke="var(--fnx-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                      : <ellipse cx={(b.x0 + b.x1) / 2} cy={-(b.y0 + b.y1) / 2} rx={(b.x1 - b.x0) / 2} ry={(b.y1 - b.y0) / 2} fill="rgba(234,88,12,0.3)" stroke="var(--fnx-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />; })()
                  : <polyline points={d.points.map(([x, y]) => `${x},${-y}`).join(" ")} fill="none" stroke="var(--fnx-accent)" strokeOpacity={0.7} strokeWidth={tool === "free" ? px(2) : lineWidth} strokeLinecap="round" strokeLinejoin="round" />
              )}
              {corners.length > 0 && (
                <>
                  <polyline points={[...corners, ...(cursor ? [cursor] : [])].map(([x, y]) => `${x},${-y}`).join(" ")} fill="rgba(234,88,12,0.15)" stroke="var(--fnx-accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                  {corners.map(([x, y], i) => <circle key={i} cx={x} cy={-y} r={px(i === 0 ? 7 : 4)} fill="#fff" stroke="var(--fnx-accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
                </>
              )}
              {editing && livePoints && <path d={pathOf(livePoints.loops.map((points) => drawingOutline({ points, smooth: editing.smooth ?? false })))} fill="none" stroke="var(--fnx-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
            </g>
            {frame && !editing && tool === "select" && d?.mode !== "move" && (
              <g>
                <path d={pathOf([corner4(frame)])} fill="none" stroke="var(--fnx-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                {(() => {
                  const [a, b] = [onFrame(0, 1), onFrame(0, 1, px(26))];
                  return (
                    <>
                      <path d={`M${a[0]} ${-a[1]}L${b[0]} ${-b[1]}`} stroke="var(--fnx-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                      <Handle at={b} r={px(7)} hit={px(coarse ? 20 : 12)} round label="Drehen" cursor="grab" onDown={(e) => {
                        const at = toSheet(e);
                        begin(e, { mode: "rotate", frames: framesOf(ids), centre: [frame.x, frame.y], from: (Math.atan2(at[1] - frame.y, at[0] - frame.x) * 180) / Math.PI });
                      }} />
                    </>
                  );
                })()}
                {HANDLES.filter(([hx, hy]) => !onlyEven || (hx !== 0 && hy !== 0)).map(([hx, hy]) => (
                  <Handle key={`${hx}${hy}`} at={onFrame(hx, hy)} r={px(5)} hit={px(coarse ? 18 : 10)} label="Größe ändern" cursor={hx === 0 ? "ns-resize" : hy === 0 ? "ew-resize" : hx === hy ? "nesw-resize" : "nwse-resize"} onDown={(e) => startResize(e, hx, hy)} />
                ))}
              </g>
            )}
            {editing && showPoints && editLoops.map((loop, li) =>
              loop.map((q, i) => {
                const next = loop[(i + 1) % loop.length]!;
                const mid: Point = [(q[0] + next[0]) / 2, (q[1] + next[1]) / 2];
                return (
                  <React.Fragment key={`${li}-${i}`}>
                    {loop.length < 100 && distance(q, next) > px(34) && (
                      <Handle at={mid} r={px(3.5)} hit={px(10)} round muted label="Punkt einfügen" cursor="copy" onDown={(e) => {
                        const loops = editing.points!.map((l, k) => (k === li ? [...l.slice(0, i + 1), mid, ...l.slice(i + 1)] : l));
                        setPoint({ loop: li, point: i + 1 });
                        begin(e, { mode: "point", id: editing.id, loops, loop: li, point: i + 1, moved: true });
                        live.current = { points: { id: editing.id, loops } };
                      }} />
                    )}
                    <Handle at={q} r={px(5)} hit={px(coarse ? 16 : 9)} round filled={point?.loop === li && point.point === i} label={`Punkt ${i + 1}`} cursor="grab" onDown={(e) => {
                      setPoint({ loop: li, point: i });
                      begin(e, { mode: "point", id: editing.id, loops: editing.points!, loop: li, point: i, moved: false });
                    }} />
                  </React.Fragment>
                );
              })
            )}
          </svg>
          <div className="fnx-design-status" role="status">
            {message ? <strong>{message}</strong>
              : readout ? <span className="fnx-tabular">{readout}{readout.endsWith("°") ? "" : ` ${sheet.unit}`}</span>
              : busy ? "Wird berechnet …"
              : notes.length > 0 ? <strong>Noch nicht druckbar: {notes[0]}</strong>
              : hints.length > 0 ? <strong>Hinweis: {hints[0]}</strong>
              : tool === "points" && !editing ? "Wähle zuerst eine Form aus. Texte und QR-Codes haben keine einzelnen Punkte."
              : editing && !showPoints ? "Diese Form hat zu viele Punkte zum Bearbeiten von Hand."
              : coarse ? (activeTool.touchHint ?? activeTool.hint) : activeTool.hint}
          </div>
          {fixes.length > 0 && (
            <div className="fnx-design-fixes" role="group" aria-label="Für den Druck beheben">
              {fixes.map((f) => <Button key={f.key ?? f.label} size="sm" onClick={f.apply}>{f.label}</Button>)}
            </div>
          )}
        </div>

        <div className="fnx-design-tabs" role="group" aria-label="Bereich">
          {([["insert", "Einfügen"], ["edit", chosen.length ? "Auswahl" : "Blatt"], ["layers", "Ebenen"]] as const).map(([id, label]) => (
            <Button key={id} size="sm" variant={panel === id ? "primary" : "default"} aria-pressed={panel === id} onClick={() => setPanel(id)}>{label}</Button>
          ))}
        </div>

        <aside className="fnx-design-insert" aria-label="Einfügen">
          {(tool === "pen" || tool === "line") && (
            <Num label="Strichstärke" unit={sheet.unit} min={sheet.unit ? 0.4 : 1} max={sheet.unit ? 20 : 30} step={sheet.unit ? 0.2 : 1} value={lineWidth} onValue={setLineWidth} />
          )}
          <h3>Formen und Symbole</h3>
          <input className="fnx-input" type="search" placeholder="Suchen, z. B. Hund" aria-label="Formen suchen" value={search} onChange={(e) => setSearch(e.target.value)} />
          {!search.trim() && (
            <select className="fnx-select" aria-label="Gruppe" value={category} onChange={(e) => setCategory(e.target.value)}>
              <optgroup label="Formen">{SHAPE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>
              {SYMBOL_GROUPS.map(({ label, groups }) => (
                <optgroup key={label} label={label}>{groups.map((g) => <option key={g} value={`${label}: ${g}`}>{g}</option>)}</optgroup>
              ))}
            </select>
          )}
          {found.length > 0 && (
            <div className="fnx-design-shapes">{found.map((s) => <ShapeButton key={s.id} shape={s} onPick={pickShape} />)}</div>
          )}
          {(search.trim() || category.includes(": ")) && (
            <SymbolResults query={search.trim()} group={category} othersFound={found.length > 0} onPick={pickShape} />
          )}
          <h3>Text</h3>
          <input className="fnx-input" maxLength={60} aria-label="Neuer Text" value={newText} onChange={(e) => setNewText(e.target.value)} />
          <FontPicker id="dw-font" value={newFont} onChange={setNewFont} />
          <Button size="sm" disabled={busy || !newText.trim()} onClick={() => insertText(newText.trim(), newFont)}>Text einfügen</Button>
          <h3>Bild nachzeichnen</h3>
          <TraceUpload disabled={busy} onPick={(shape) => { setTool("select"); place({ name: shape.label, loops: shape.loops }, inView(shape.ratio, 0.5)); }} />
          <h3>Sonderzeichen</h3>
          {SPECIAL_CHARACTERS.map((set, i) => (
            <details key={set.label} open={i === 0}>
              <summary>{set.label}</summary>
              <div className="fnx-design-chars">
                {[...set.characters].map((c) => <button key={c} type="button" disabled={busy} aria-label={`Zeichen ${c} einfügen`} onClick={() => insertText(c, DEFAULT_FONT_ID, 0.25)}>{c}</button>)}
              </div>
            </details>
          ))}
        </aside>

        <aside className="fnx-design-edit" aria-label="Eigenschaften">
          {chosen.length === 0 ? (
            <><h3>Blatt</h3>{sheetPanel}</>
          ) : (
            <>
              <h3>{single ? single.label : `${chosen.length} Teile`}</h3>
              {single && elementPanel(single)}
              {chosen.some((e) => e.kind === "shape" || e.kind === "text") && (
                <ParameterField id="dw-tone" label="Wirkung">
                  <select id="dw-tone" className="fnx-select" value={chosen.every((e) => e.tone === chosen[0]!.tone) ? chosen[0]!.tone : ""} onChange={(e) => commit(adapter.setTone(value, ids, e.target.value))}>
                    {!chosen.every((e) => e.tone === chosen[0]!.tone) && <option value="" disabled>Gemischt</option>}
                    {adapter.tones.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </ParameterField>
              )}
              {single?.points && (
                <label className="fnx-design-check"><input type="checkbox" checked={single.smooth ?? false} onChange={(e) => commit(adapter.setPoints(value, single.id, single.points!, e.target.checked))} />Runde Linien</label>
              )}
              {editing && point && <Button size="sm" onClick={remove}>Punkt löschen</Button>}
              {single && (
                <div className="fnx-design-numbers" key={single.id}>
                  <Num label="Mitte X" unit={sheet.unit} step={moveStep} min={bounds.x0 - sheetW} max={bounds.x1 + sheetW} value={single.frame.x} onValue={(v) => setFrame({ x: v })} />
                  <Num label="Mitte Y" unit={sheet.unit} step={moveStep} min={bounds.y0 - sheetH} max={bounds.y1 + sheetH} value={single.frame.y} onValue={(v) => setFrame({ y: v })} />
                  <Num label="Breite" unit={sheet.unit} step={moveStep} min={0.5} max={sheetW * 2} value={single.frame.width} onValue={(v) => setFrame({ width: v, ...(single.keepRatio ? { height: (v * single.frame.height) / single.frame.width } : {}) })} />
                  <Num label="Höhe" unit={sheet.unit} step={moveStep} min={0.5} max={sheetH * 2} value={single.frame.height} onValue={(v) => setFrame({ height: v, ...(single.keepRatio ? { width: (v * single.frame.width) / single.frame.height } : {}) })} />
                  {sheet.keepsRotation && <Num label="Winkel" unit="°" step={5} min={-180} max={180} value={single.frame.rotation} onValue={(v) => setFrame({ rotation: v })} />}
                </div>
              )}
              <div className="fnx-design-row">
                <Button size="sm" onClick={() => rotateBy(90)} title="Gegen den Uhrzeigersinn">↺ 90°</Button>
                <Button size="sm" onClick={() => rotateBy(-90)} title="Im Uhrzeigersinn">↻ 90°</Button>
                <Button size="sm" onClick={() => rotateBy(-15)}>↻ 15°</Button>
                <Button size="sm" onClick={() => commit(adapter.flip(value, ids, "x", boxCentre(chosenBox!)))} title="Links und rechts vertauschen">⇋ Spiegeln</Button>
                <Button size="sm" onClick={() => commit(adapter.flip(value, ids, "y", boxCentre(chosenBox!)))} title="Oben und unten vertauschen">⥮ Spiegeln</Button>
              </div>
              <h4>{chosen.length > 1 ? "Aneinander ausrichten" : "Am Blatt ausrichten"}</h4>
              <div className="fnx-design-row">
                {ALIGN.map((a) => <button key={a.to} type="button" className="fnx-design-tool" aria-label={a.label} title={a.label} onClick={() => align(a.to)}><ToolIcon d={a.icon} /></button>)}
              </div>
              {units > 2 && (
                <div className="fnx-design-row">
                  <Button size="sm" onClick={() => distribute("x")}>Abstände ↔ gleich</Button>
                  <Button size="sm" onClick={() => distribute("y")}>Abstände ↕ gleich</Button>
                </div>
              )}
              <div className="fnx-design-row">
                <Button size="sm" onClick={duplicate} title="Strg+D">Duplizieren</Button>
                {chosen.length > 1 && !grouped && <Button size="sm" onClick={() => commit(adapter.setGroup(value, ids, nextGroup()))} title="Strg+G">Gruppieren</Button>}
                {chosen.some((e) => e.group !== undefined) && <Button size="sm" onClick={() => commit(adapter.setGroup(value, ids, null))} title="Strg+Umschalt+G">Gruppe lösen</Button>}
                <Button size="sm" variant="danger" onClick={() => { commit(adapter.remove(value, ids)); setSelection([]); setPoint(null); }} title="Entf">Löschen</Button>
              </div>
              <details>
                <summary>Reihenfolge</summary>
                <div className="fnx-design-row">{ORDER.map(([id, label]) => <Button key={id} size="sm" onClick={() => commit(adapter.order(value, ids, id))}>{label}</Button>)}</div>
              </details>
              <details open={chosen.length > 1}>
                <summary>Formen verbinden</summary>
                <div className="fnx-design-row">
                  {COMBINE.map(([id, label, hint]) => <Button key={id} size="sm" disabled={busy || chosen.length < 2} title={hint} onClick={() => combine(id)}>{label}</Button>)}
                  <Button size="sm" disabled={busy} title="Macht aus getrennten Stücken eigene Teile" onClick={() => combine("split")}>Zerlegen</Button>
                </div>
                <p className="fnx-design-note">Abziehen schneidet die oberen Teile aus dem untersten aus. Ein Text wird dabei zur Form.</p>
              </details>
              <details>
                <summary>Umriss ändern</summary>
                <Num label="Maß" unit={sheet.unit} min={0.1} max={sheet.unit ? 20 : 25} step={sheet.unit ? 0.2 : 0.5} value={amount} onValue={setAmount} />
                <div className="fnx-design-row">
                  <Button size="sm" disabled={busy} onClick={() => combine("round")}>Ecken runden</Button>
                  <Button size="sm" disabled={busy} onClick={() => combine("offset")}>Dicker machen</Button>
                  <Button size="sm" disabled={busy} onClick={() => combine("outline")}>Nur Umriss</Button>
                </div>
              </details>
              <details>
                <summary>Muster</summary>
                <div className="fnx-design-numbers">
                  <Num label="Spalten" integer min={1} max={20} step={1} value={pattern.columns} onValue={(v) => setPattern({ ...pattern, columns: v })} />
                  <Num label="Zeilen" integer min={1} max={20} step={1} value={pattern.rows} onValue={(v) => setPattern({ ...pattern, rows: v })} />
                  <Num label="Lücke ↔" min={0} max={100} step={0.5} unit={sheet.unit} value={pattern.dx} onValue={(v) => setPattern({ ...pattern, dx: v })} />
                  <Num label="Lücke ↕" min={0} max={100} step={0.5} unit={sheet.unit} value={pattern.dy} onValue={(v) => setPattern({ ...pattern, dy: v })} />
                </div>
                <Button size="sm" disabled={pattern.columns * pattern.rows < 2} onClick={() => finishCopy(withOriginals(adapter.copy(value, value, ids, gridPattern(pattern.columns, pattern.rows, chosenBox!.x1 - chosenBox!.x0 + pattern.dx, chosenBox!.y1 - chosenBox!.y0 + pattern.dy)), ids))}>In Reihen anordnen</Button>
                <Num label="Anzahl im Kreis" integer min={2} max={36} step={1} value={pattern.count} onValue={(v) => setPattern({ ...pattern, count: v })} />
                <Button size="sm" onClick={() => finishCopy(withOriginals(adapter.copy(value, value, ids, circlePattern(pattern.count, middle)), ids))}>Um die Blattmitte anordnen</Button>
              </details>
            </>
          )}
        </aside>

        <aside className="fnx-design-layers" aria-label="Ebenen">
          <h3>Ebenen</h3>
          <div className="fnx-design-list">
            {[...elements].reverse().map((e) => (
              <button key={e.id} type="button" aria-pressed={selection.includes(e.id)} onClick={(ev) => {
                setTool("select");
                setSelection(several || ev.shiftKey || ev.ctrlKey || ev.metaKey ? (selection.includes(e.id) ? selection.filter((x) => x !== e.id) : [...selection, e.id]) : withGroups([e.id]));
              }}>
                <span>{e.label}</span>
                {(e.group !== undefined || e.tone !== defaultTone) && <small>{[adapter.tones.find((t) => t.id === e.tone && t.id !== defaultTone)?.label, e.group !== undefined ? `Gruppe ${e.group}` : null].filter(Boolean).join(" · ")}</small>}
              </button>
            ))}
            {elements.length === 0 && <p className="fnx-design-note">Noch leer. Füge eine Form ein oder zeichne los.</p>}
          </div>
        </aside>
      </div>
    </Dialog>
  );
}

const inFrame = (f: Frame, p: Point) => {
  const [x, y] = turnAround(p, [f.x, f.y], -f.rotation);
  return Math.abs(x - f.x) <= f.width / 2 && Math.abs(y - f.y) <= f.height / 2;
};
const fromBox = (b: Bounds): Frame => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, width: b.x1 - b.x0, height: b.y1 - b.y0, rotation: 0 });
const corner4 = (f: Frame): Point[] =>
  ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]) => turnAround([f.x + (sx * f.width) / 2, f.y + (sy * f.height) / 2], [f.x, f.y], f.rotation));
const withOriginals = <V,>(made: { value: V; ids: string[] }, ids: string[]) => (made.ids.length ? { value: made.value, ids: [...ids, ...made.ids] } : made);
