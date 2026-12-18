import type { StructuredIssue } from "@funkonext/contracts";

export interface SvgImportReport {
  ok: boolean;
  imported: string[];
  converted: string[];
  rejected: string[];
  fillRule: "evenodd" | "nonzero";
  viewBox: { x: number; y: number; width: number; height: number } | null;
  polygons: Array<Array<[number, number]>>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
  issues: StructuredIssue[];
}

/**
 * Upper bound for any SVG handed to the parser. Every pattern below must also stay linear in the input length:
 * no two adjacent quantifiers may match the same characters, and an unclosed token must not be rescanned.
 */
export const MAX_SVG_PARSE_CHARS = 2_000_000;

type Mat2D = [number, number, number, number, number, number]; // [a, b, c, d, e, f]
const IDENTITY_2D: Mat2D = [1, 0, 0, 1, 0, 0];

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

const NUMBER = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";

/** Reads a number list the way SVG writes it: blanks and commas are optional, "10-5.5.5" is 10, -5.5, 0.5. */
function numbersIn(text: string): number[] {
  return (text.match(new RegExp(NUMBER, "g")) ?? []).map(Number);
}

function parseTransform(attr: string | undefined): Mat2D {
  if (!attr) return IDENTITY_2D;
  let mat: Mat2D = IDENTITY_2D;
  const re = /(translate|scale|rotate|matrix|skewX|skewY)\s*\(([^()]+)\)/gi;
  for (const m of attr.matchAll(re)) {
    const fn = m[1]!.toLowerCase();
    const nums = numbersIn(m[2]!);
    if (fn === "translate" && nums.length >= 1) {
      mat = mulMat(mat, [1, 0, 0, 1, nums[0]!, nums[1] ?? 0]);
    } else if (fn === "scale" && nums.length >= 1) {
      mat = mulMat(mat, [nums[0]!, 0, 0, nums[1] ?? nums[0]!, 0, 0]);
    } else if (fn === "rotate" && nums.length >= 1) {
      const rad = (nums[0]! * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1]!, cy = nums[2]!;
        mat = mulMat(mat, [1, 0, 0, 1, cx, cy]);
        mat = mulMat(mat, [cos, sin, -sin, cos, 0, 0]);
        mat = mulMat(mat, [1, 0, 0, 1, -cx, -cy]);
      } else {
        mat = mulMat(mat, [cos, sin, -sin, cos, 0, 0]);
      }
    } else if (fn === "matrix" && nums.length === 6) {
      mat = mulMat(mat, nums as Mat2D);
    } else if ((fn === "skewx" || fn === "skewy") && nums.length >= 1) {
      const tan = Math.tan((nums[0]! * Math.PI) / 180);
      mat = mulMat(mat, fn === "skewx" ? [1, 0, tan, 1, 0, 0] : [1, tan, 0, 1, 0, 0]);
    }
  }
  return mat;
}

/** Length attribute; a unit such as "12px" is accepted, "50%" refers to `full`, missing or unreadable counts as 0. */
function length(value: string | undefined, full: number): number {
  const n = Number.parseFloat(value ?? "") || 0;
  return value?.trim().endsWith("%") ? (n / 100) * full : n;
}

function parseAttributes(tagContent: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /(?<![\w:.-])([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const m of tagContent.matchAll(re)) {
    attrs[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? "";
  }
  return attrs;
}

const MAX_SVG_POINTS = 60_000;

/** Points of an elliptical arc from (x0, y0) to (x1, y1), without the start point (SVG 2, appendix B.2.4). */
function arcPoints(
  x0: number, y0: number, rxRaw: number, ryRaw: number, rotationDeg: number, largeArc: boolean, sweep: boolean, x1: number, y1: number
): Array<[number, number]> {
  let rx = Math.abs(rxRaw);
  let ry = Math.abs(ryRaw);
  if ((x0 === x1 && y0 === y1) || !(rx > 0 && ry > 0)) return [[x1, y1]];
  const phi = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x0 - x1) / 2;
  const dy = (y0 - y1) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  const tooSmall = (px / rx) ** 2 + (py / ry) ** 2;
  if (tooSmall > 1) {
    rx *= Math.sqrt(tooSmall);
    ry *= Math.sqrt(tooSmall);
  }
  const den = (rx * py) ** 2 + (ry * px) ** 2;
  const f = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - den) / den));
  const cxp = (f * rx * py) / ry;
  const cyp = (-f * ry * px) / rx;
  const cx = cos * cxp - sin * cyp + (x0 + x1) / 2;
  const cy = sin * cxp + cos * cyp + (y0 + y1) / 2;
  const start = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let delta = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - start;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(delta) / (Math.PI / 18))); // 36 per full circle, like <circle>
  const pts: Array<[number, number]> = [];
  for (let s = 1; s < steps; s++) {
    const a = start + (delta * s) / steps;
    const ex = rx * Math.cos(a);
    const ey = ry * Math.sin(a);
    pts.push([cx + cos * ex - sin * ey, cy + sin * ex + cos * ey]);
  }
  pts.push([x1, y1]);
  return pts;
}

/**
 * Outlines of a path. Reading stops at the first thing that is not valid path data, as browsers do (`broken`), and
 * once `maxPoints` is exceeded.
 */
function parseSvgPathData(d: string, maxPoints: number, curveSteps = 8): { polys: Array<Array<[number, number]>>; broken: boolean } {
  const polys: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  let points = 0;
  let cx = 0, cy = 0, sx = 0, sy = 0;
  // Control point the next S or T mirrors; only valid directly after C/S or Q/T
  let cubic: [number, number] | null = null;
  let quad: [number, number] | null = null;
  let pos = 0;
  let broken = false;

  const read = (re: RegExp): string | null => {
    re.lastIndex = pos;
    const m = re.exec(d);
    if (!m) return null;
    pos = re.lastIndex;
    return m[1]!;
  };
  const commandRe = /[\s,]*([a-zA-Z])/y;
  const numberRe = new RegExp(`[\\s,]*(${NUMBER})`, "y");
  const flagRe = /[\s,]*([01])/y; // the two arc flags may be written without any separator: "a1 1 0 011 1"
  const num = (): number => {
    const text = read(numberRe);
    if (text === null) broken = true;
    return Number(text ?? 0);
  };
  const flag = (): boolean => {
    const text = read(flagRe);
    if (text === null) broken = true;
    return text === "1";
  };

  const push = (x: number, y: number) => {
    const prev = current[current.length - 1];
    if (prev && Math.hypot(x - prev[0], y - prev[1]) <= 1e-4) return;
    current.push([x, y]);
    points++;
  };
  const finish = () => {
    if (current.length >= 3) {
      const f = current[0]!, l = current[current.length - 1]!;
      if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-4) current.pop();
      if (current.length >= 3) polys.push(current);
    }
    current = [];
  };
  const quadTo = (x1: number, y1: number, x2: number, y2: number) => {
    for (let s = 1; s <= curveSteps; s++) {
      const t = s / curveSteps, u = 1 - t;
      push(u * u * cx + 2 * u * t * x1 + t * t * x2, u * u * cy + 2 * u * t * y1 + t * t * y2);
    }
    quad = [x1, y1];
    cx = x2; cy = y2;
  };
  const cubicTo = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    for (let s = 1; s <= curveSteps; s++) {
      const t = s / curveSteps, u = 1 - t;
      push(
        u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
      );
    }
    cubic = [x2, y2];
    cx = x3; cy = y3;
  };

  while (!broken && points <= maxPoints) {
    const letter = read(commandRe);
    if (letter === null) {
      const rest = /[\s,]*/y;
      rest.lastIndex = pos;
      rest.test(d);
      broken = rest.lastIndex < d.length;
      break;
    }
    let cmd = letter.toUpperCase();
    const rel = letter !== cmd;
    if (cmd === "Z") {
      finish();
      cx = sx; cy = sy;
      cubic = quad = null;
      continue;
    }
    if (!"MLHVQTCSA".includes(cmd)) {
      broken = true;
      break;
    }
    // After Z without a new M the next outline starts where the last one did
    if (cmd !== "M" && current.length === 0) push(cx, cy);
    // Further coordinates without a letter repeat the command
    do {
      const ox = rel ? cx : 0, oy = rel ? cy : 0;
      const lastCubic: [number, number] | null = cubic, lastQuad: [number, number] | null = quad;
      cubic = quad = null;
      if (cmd === "M" || cmd === "L") {
        const x = ox + num(), y = oy + num();
        if (broken) break;
        if (cmd === "M") {
          finish();
          sx = x; sy = y;
          cmd = "L";
        }
        cx = x; cy = y;
        push(cx, cy);
      } else if (cmd === "H" || cmd === "V") {
        const v = num();
        if (broken) break;
        if (cmd === "H") cx = ox + v;
        else cy = oy + v;
        push(cx, cy);
      } else if (cmd === "Q") {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num();
        if (!broken) quadTo(x1, y1, x2, y2);
      } else if (cmd === "T") {
        const x2 = ox + num(), y2 = oy + num();
        if (!broken) quadTo(lastQuad ? 2 * cx - lastQuad[0] : cx, lastQuad ? 2 * cy - lastQuad[1] : cy, x2, y2);
      } else if (cmd === "C") {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num();
        if (!broken) cubicTo(x1, y1, x2, y2, x3, y3);
      } else if (cmd === "S") {
        const x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num();
        if (!broken) cubicTo(lastCubic ? 2 * cx - lastCubic[0] : cx, lastCubic ? 2 * cy - lastCubic[1] : cy, x2, y2, x3, y3);
      } else {
        const rx = num(), ry = num(), rotation = num(), largeArc = flag(), sweep = flag(), x = ox + num(), y = oy + num();
        if (broken) break;
        for (const [ax, ay] of arcPoints(cx, cy, rx, ry, rotation, largeArc, sweep, x, y)) push(ax, ay);
        cx = x; cy = y;
      }
      numberRe.lastIndex = pos;
    } while (!broken && points <= maxPoints && numberRe.test(d));
  }
  finish();
  return { polys, broken };
}

const MAX_SVG_CROSSINGS = 2_000;
const MAX_SVG_PAIR_TESTS = 4_000_000;

/**
 * True when outlines cross each other so often that building the solid would stall the server. A 3 KB scribble
 * already yields tens of thousands of crossings, so the file size alone says nothing about the cost.
 */
function isSvgTooComplex(polys: ReadonlyArray<ReadonlyArray<[number, number]>>): boolean {
  let points = 0;
  for (const poly of polys) points += poly.length;
  if (points > MAX_SVG_POINTS) return true;

  type Edge = { ax: number; ay: number; bx: number; by: number; minX: number; maxX: number; minY: number; maxY: number };
  const edges: Edge[] = [];
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i]!;
      const [bx, by] = poly[(i + 1) % poly.length]!;
      edges.push({
        ax, ay, bx, by,
        minX: Math.min(ax, bx), maxX: Math.max(ax, bx),
        minY: Math.min(ay, by), maxY: Math.max(ay, by),
      });
    }
  }
  edges.sort((p, q) => p.minX - q.minX);

  const side = (e: Edge, x: number, y: number) => (e.bx - e.ax) * (y - e.ay) - (e.by - e.ay) * (x - e.ax);
  let crossings = 0;
  let tests = 0;
  for (let i = 0; i < edges.length; i++) {
    const p = edges[i]!;
    for (let j = i + 1; j < edges.length && edges[j]!.minX <= p.maxX; j++) {
      if (++tests > MAX_SVG_PAIR_TESTS) return true;
      const q = edges[j]!;
      if (q.minY > p.maxY || q.maxY < p.minY) continue;
      if (side(p, q.ax, q.ay) * side(p, q.bx, q.by) < 0 && side(q, p.ax, p.ay) * side(q, p.bx, p.by) < 0) {
        if (++crossings > MAX_SVG_CROSSINGS) return true;
      }
    }
  }
  return false;
}

/** Removes comments, so drawings and rules that were commented out do not count. */
function withoutComments(text: string, open: string, close: string): string {
  let out = "";
  let from = 0;
  for (;;) {
    const start = text.indexOf(open, from);
    if (start < 0) return out + text.slice(from);
    out += text.slice(from, start);
    const end = text.indexOf(close, start + open.length);
    if (end < 0) return out;
    from = end + close.length;
  }
}

/** The properties that decide whether and how a shape is painted. */
const PAINT_PROPERTIES = ["fill", "stroke", "display", "visibility", "fill-rule", "clip-path"] as const;
type PaintStyle = Partial<Record<(typeof PAINT_PROPERTIES)[number], string>>;

function readDeclarations(css: string, into: PaintStyle): void {
  for (const declaration of css.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon < 0) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase() as keyof PaintStyle;
    if (!PAINT_PROPERTIES.includes(property)) continue;
    into[property] = declaration.slice(colon + 1).replace("!important", "").trim().toLowerCase();
  }
}

/** What the rules say for one selector. `order` tells which of two classes was written later and therefore wins. */
type RuleStyle = Map<keyof PaintStyle, { value: string; order: number }>;

/** Rules of <style> elements for plain `.class`, `#id` and element selectors, as drawing programs export them. */
function readStyleSheets(svg: string): Map<string, RuleStyle> {
  const rules = new Map<string, RuleStyle>();
  let order = 0;
  let from = 0;
  for (;;) {
    const open = svg.indexOf("<style", from);
    const start = open < 0 ? -1 : svg.indexOf(">", open);
    const end = start < 0 ? -1 : svg.indexOf("</style", start);
    if (end < 0) return rules;
    from = end;
    const css = withoutComments(svg.slice(start + 1, end).replace("<![CDATA[", "").replace("]]>", ""), "/*", "*/");
    let depth = 0;
    let skipFrom = 0; // depth of a block such as @media print or @font-face that does not apply here; 0 outside of one
    let prelude = "";
    for (const [part, text = "", brace] of css.matchAll(/([^{}]*)([{}]|$)/g)) {
      if (part === "") break;
      if (brace === "{") {
        depth++;
        prelude = text.slice(text.lastIndexOf(";") + 1).trim();
        if (!skipFrom && prelude.startsWith("@") && !/^@media\s+(?:only\s+)?(?:all|screen)$/i.test(prelude)) skipFrom = depth;
        continue;
      }
      if (!skipFrom && depth > 0) {
        const style: PaintStyle = {};
        readDeclarations(text, style);
        for (const selector of prelude.split(",")) {
          const key = selector.trim();
          if (!/^[.#]?[\w-]+$/.test(key)) continue;
          const known: RuleStyle = rules.get(key) ?? new Map();
          for (const [property, value] of Object.entries(style)) known.set(property as keyof PaintStyle, { value, order: order++ });
          rules.set(key, known);
        }
      }
      if (skipFrom === depth) skipFrom = 0;
      depth = Math.max(0, depth - 1);
      prelude = "";
    }
  }
}

/** Colours and visibility of one element. Later sources win: attributes, element, class and id rules, its own `style`. */
function styleOf(tag: string, attrs: Record<string, string>, rules: Map<string, RuleStyle>): PaintStyle {
  const style: PaintStyle = {};
  for (const property of PAINT_PROPERTIES) if (attrs[property]) style[property] = attrs[property]!.trim().toLowerCase();
  if (rules.size > 0) {
    for (const keys of [[tag], (attrs.class ?? "").split(/\s+/).map((c) => `.${c}`), [`#${attrs.id ?? ""}`]]) {
      const found: RuleStyle = new Map();
      for (const key of keys) {
        for (const [property, rule] of rules.get(key) ?? []) {
          if (rule.order >= (found.get(property)?.order ?? 0)) found.set(property, rule);
        }
      }
      for (const [property, { value }] of found) style[property] = value;
    }
  }
  if (attrs.style) readDeclarations(attrs.style, style);
  return style;
}

/** Elements with children; the second group is never drawn where it stands, only where something refers to it. */
const SVG_GROUPS = new Set(["svg", "g", "a", "switch"]);
const SVG_DEFINITIONS = new Set(["defs", "symbol", "clippath", "mask", "pattern", "marker", "metadata", "lineargradient", "radialgradient", "filter"]);

interface SvgContext {
  tag: string;
  mat: Mat2D;
  /** False below `display: none` and inside definitions; nothing further in can undo that. */
  drawn: boolean;
  fill: string;
  stroke: string;
  visibility: string;
}

/**
 * Safely parses restricted SVG 2D geometry into normalized RH_Z_UP (+Y up) centered polygons
 * with a full SvgImportReport (imported, converted, rejected). Zero network access, zero code execution (Section 11, Abnahme #5).
 */
export function parseSafeSvgGeometry(rawSvg: string, fieldPath = "/parameters/logoBlocks"): SvgImportReport {
  const imported: string[] = [];
  const converted: string[] = [];
  const rejected: string[] = [];
  const issues: StructuredIssue[] = [];

  if (rawSvg.length > MAX_SVG_PARSE_CHARS) {
    return {
      ok: false,
      imported,
      converted,
      rejected: [`SVG überschreitet das Limit von ${MAX_SVG_PARSE_CHARS / 1_000_000} MB.`],
      fillRule: "evenodd",
      viewBox: null,
      polygons: [],
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
      issues: [
        {
          code: "LABEL.SVG_TOO_LARGE",
          severity: "blocker",
          fieldPaths: [fieldPath],
          messageKey: "errors.label.svgTooLarge",
          suggestedAction: "Bitte vereinfache das SVG (z. B. Pfade in Inkscape reduzieren).",
        },
      ],
    };
  }

  const securityChecks: Array<[RegExp, string]> = [
    [/<script[\s>]/i, "Skript-Element (<script>) abgelehnt"],
    [/\son[a-z]+\s*=/i, "Ereignisattribut (on*=) abgelehnt"],
    [/javascript\s*:/i, "javascript:-URI abgelehnt"],
    [/<foreignObject[\s>]/i, "foreignObject abgelehnt"],
    [/<!(?:ENTITY|DOCTYPE)/i, "DTD / XML-Entity abgelehnt"],
    [/(?:xlink:)?href\s*=\s*["']\s*https?:\/\//i, "Externe Ressourcen-URL abgelehnt"],
    [/url\(\s*(?:["']\s*)?https?:\/\//i, "Externe CSS-Ressource abgelehnt"],
  ];

  for (const [re, reason] of securityChecks) {
    if (re.test(rawSvg)) {
      rejected.push(reason);
      issues.push({
        code: "LABEL.SVG_UNSAFE_CONTENT",
        severity: "blocker",
        fieldPaths: [fieldPath],
        messageKey: "errors.label.svgUnsafe",
        messageParams: { reason },
        suggestedAction: "Entferne Skripte, Event-Handler und externe Links aus dem SVG.",
      });
    }
  }

  // Unsupported SVG features explicitly reported (never silently dropped — Section 11)
  const reportUnsupported = (msg: string, severity: "blocker" | "warning") => {
    if (rejected.includes(msg)) return;
    rejected.push(msg);
    issues.push({
      code: "LABEL.SVG_UNSUPPORTED_FEATURE",
      severity,
      fieldPaths: [fieldPath],
      messageKey: "errors.label.svgUnsupportedFeature",
      messageParams: { detail: msg },
      suggestedAction: msg,
    });
  };
  const unsupportedChecks: Array<[RegExp, string, "blocker" | "warning"]> = [
    [/<image[\s>]/i, "Rasterbild (<image>) wird nicht unterstützt (keine automatische Vektorisierung).", "blocker"],
    [/<text[\s>]/i, "SVG-<text> benötigt Umwandlung in Pfade vor dem Import.", "blocker"],
    [/<filter[\s>]/i, "SVG-<filter> wird geometrisch nicht unterstützt.", "warning"],
    [/<mask[\s>]/i, "SVG-<mask> wird geometrisch nicht unterstützt.", "warning"],
    [/<animate[\s>]/i, "SVG-Animation (<animate>) ist nicht erlaubt.", "blocker"],
  ];

  for (const [re, msg, sev] of unsupportedChecks) {
    if (re.test(rawSvg)) reportUnsupported(msg, sev);
  }

  if (issues.some((i) => i.severity === "blocker")) {
    return {
      ok: false,
      imported,
      converted,
      rejected,
      fillRule: "evenodd",
      viewBox: null,
      polygons: [],
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
      issues,
    };
  }

  const svgTagMatch = rawSvg.match(/<svg([^<>]*)>/i);
  const svgAttrs = parseAttributes(svgTagMatch?.[1] ?? "");
  let viewBox: { x: number; y: number; width: number; height: number } | null = null;
  if (svgAttrs.viewbox) {
    const parts = svgAttrs.viewbox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n)) && parts[2]! > 0 && parts[3]! > 0) {
      viewBox = { x: parts[0]!, y: parts[1]!, width: parts[2]!, height: parts[3]! };
      imported.push(`viewBox (${viewBox.width} × ${viewBox.height})`);
    }
  }

  let fillRule: "evenodd" | "nonzero" = svgAttrs["fill-rule"] === "nonzero" ? "nonzero" : "evenodd";
  const svg = withoutComments(rawSvg, "<!--", "-->");
  // Without any size, browsers show a drawing on 300 × 150
  const sheetW = viewBox?.width ?? (length(svgAttrs.width, 300) || 300), sheetH = viewBox?.height ?? (length(svgAttrs.height, 150) || 150);
  const sheetR = Math.hypot(sheetW, sheetH) / Math.SQRT2; // what a radius in percent refers to
  const styleRules = readStyleSheets(svg);
  const stack: SvgContext[] = [{ tag: "", mat: IDENTITY_2D, drawn: true, fill: "black", stroke: "none", visibility: "visible" }];
  const rawPolys: Array<Array<[number, number]>> = [];
  /** Rectangles over the whole sheet. Built, they would swallow the drawing in front of them. */
  const backdrops: Array<Array<[number, number]>> = [];
  let pointCount = 0;
  let unfilledLines = 0;

  // Tokenize SVG tags sequentially to honor nested groups with their transform, colours and visibility
  for (const m of svg.matchAll(/<([^<>]+)>/g)) {
    if (pointCount > MAX_SVG_POINTS) break; // reported as too complex below
    const inner = m[1]!;
    const name = /^\/?([a-zA-Z][\w:-]*)/.exec(inner);
    if (!name) continue;
    const tag = name[1]!.toLowerCase();
    const attrStr = inner.slice(name[0].length);
    const selfClose = inner.endsWith("/");
    const isClosing = inner.startsWith("/");
    const parent = stack[stack.length - 1]!;

    if (isClosing) {
      if (stack.length > 1 && parent.tag === tag) stack.pop();
      continue;
    }

    const attrs = parseAttributes(attrStr);
    const style = styleOf(tag, attrs, styleRules);
    const inherited = (value: string | undefined, from: string) => (!value || value === "inherit" ? from : value);
    const context: SvgContext = {
      tag,
      mat: mulMat(parent.mat, parseTransform(attrs.transform)),
      drawn: parent.drawn && style.display !== "none" && !SVG_DEFINITIONS.has(tag),
      fill: inherited(style.fill, parent.fill),
      stroke: inherited(style.stroke, parent.stroke),
      visibility: inherited(style.visibility, parent.visibility),
    };
    if (context.drawn && (style["fill-rule"] === "evenodd" || style["fill-rule"] === "nonzero")) {
      fillRule = style["fill-rule"];
    }
    if (context.drawn && style["clip-path"] && style["clip-path"] !== "none") {
      reportUnsupported("Beschnittene Flächen (clipPath) werden vollständig gebaut. Schneide sie im Grafikprogramm zu, zum Beispiel in Inkscape mit Pfad › Überschneidung.", "warning");
    }

    if (SVG_GROUPS.has(tag) || SVG_DEFINITIONS.has(tag)) {
      if (!selfClose) stack.push(context);
      if (tag === "g" && attrs.transform && context.drawn) imported.push(`group transform (${attrs.transform})`);
      continue;
    }
    if (!context.drawn || context.visibility === "hidden" || context.visibility === "collapse") continue;

    if (tag === "use") {
      reportUnsupported("Verknüpfte Kopien (<use>) werden nicht unterstützt. Löse sie im Grafikprogramm auf, zum Beispiel in Inkscape mit Bearbeiten › Klonen › Klonverbindung auftrennen.", "blocker");
      continue;
    }
    const isShape = ["path", "rect", "circle", "ellipse", "polygon", "polyline", "line"].includes(tag);
    if (isShape && (tag === "line" || context.fill === "none" || context.fill === "transparent")) {
      if (context.stroke !== "none" && context.stroke !== "transparent") unfilledLines++;
      continue;
    }

    let shapePolys: Array<Array<[number, number]>> = [];
    if (tag === "path" && attrs.d) {
      const path = parseSvgPathData(attrs.d, MAX_SVG_POINTS - pointCount);
      shapePolys = path.polys;
      if (path.broken) {
        reportUnsupported("Ein Pfad im SVG ist beschädigt und wird nur bis zur fehlerhaften Stelle gebaut. Öffne die Datei im Grafikprogramm und speichere sie neu.", "warning");
      }
      imported.push(`path (${shapePolys.length} Kontur(en))`);
    } else if (tag === "rect") {
      const x = length(attrs.x, sheetW), y = length(attrs.y, sheetH), w = length(attrs.width, sheetW), h = length(attrs.height, sheetH);
      if (w > 0 && h > 0) {
        const rx = Math.min(w / 2, length(attrs.rx ?? attrs.ry, sheetW));
        const ry = Math.min(h / 2, length(attrs.ry ?? attrs.rx, sheetH));
        if (rx > 0 && ry > 0) {
          const corner = (x0: number, y0: number, x1: number, y1: number) => arcPoints(x0, y0, rx, ry, 0, false, true, x1, y1);
          shapePolys = [[
            [x + rx, y], [x + w - rx, y], ...corner(x + w - rx, y, x + w, y + ry),
            [x + w, y + h - ry], ...corner(x + w, y + h - ry, x + w - rx, y + h),
            [x + rx, y + h], ...corner(x + rx, y + h, x, y + h - ry),
            [x, y + ry], ...corner(x, y + ry, x + rx, y).slice(0, -1),
          ]];
        } else {
          shapePolys = [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]];
        }
        converted.push(`rect (${w}×${h}) -> Kontur`);
      }
    } else if (tag === "circle") {
      const cx = length(attrs.cx, sheetW), cy = length(attrs.cy, sheetH), r = length(attrs.r, sheetR);
      if (r > 0) {
        const pts: Array<[number, number]> = [];
        for (let k = 0; k < 36; k++) {
          const a = (k / 36) * Math.PI * 2;
          pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
        }
        shapePolys = [pts];
        converted.push(`circle (r=${r}) -> Kontur`);
      }
    } else if (tag === "ellipse") {
      const cx = length(attrs.cx, sheetW), cy = length(attrs.cy, sheetH), rx = length(attrs.rx, sheetW), ry = length(attrs.ry, sheetH);
      if (rx > 0 && ry > 0) {
        const pts: Array<[number, number]> = [];
        for (let k = 0; k < 36; k++) {
          const a = (k / 36) * Math.PI * 2;
          pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
        }
        shapePolys = [pts];
        converted.push(`ellipse (${rx}×${ry}) -> Kontur`);
      }
    } else if ((tag === "polygon" || tag === "polyline") && attrs.points) {
      const nums = numbersIn(attrs.points);
      const pts: Array<[number, number]> = [];
      for (let k = 0; k + 1 < nums.length; k += 2) pts.push([nums[k]!, nums[k + 1]!]);
      if (pts.length >= 3) {
        shapePolys = [pts];
        imported.push(`${tag} (${pts.length} Punkte)`);
      }
    }

    const isBackdrop = tag === "rect" && attrs.width?.trim() === "100%" && attrs.height?.trim() === "100%";
    for (const poly of shapePolys) {
      pointCount += poly.length;
      // Transform in SVG Y-down coords, then flip Y to RH_Z_UP (+Y up)
      (isBackdrop ? backdrops : rawPolys).push(
        poly.map(([px, py]) => {
          const [tx, ty] = applyMat(context.mat, px, py);
          return [tx, -ty] as [number, number];
        })
      );
    }
  }

  if (unfilledLines > 0) {
    reportUnsupported(
      `${unfilledLines === 1 ? "Eine Linie" : `${unfilledLines} Linien`} ohne Füllung ${unfilledLines === 1 ? "wird" : "werden"} nicht gebaut. Wandle Linien im Grafikprogramm in Flächen um, zum Beispiel in Inkscape mit Pfad › Kontur in Pfad umwandeln.`,
      rawPolys.length === 0 ? "blocker" : "warning"
    );
  }
  if (backdrops.length > 0) {
    if (rawPolys.length > 0) reportUnsupported("Die Hintergrundfläche des SVG wird nicht gebaut.", "warning");
    else if (unfilledLines === 0) rawPolys.push(...backdrops);
  }
  if (rawPolys.length === 0 || issues.some((i) => i.severity === "blocker")) {
    if (rawPolys.length === 0 && !issues.some((i) => i.severity === "blocker")) issues.push({
      code: "LABEL.SVG_EMPTY",
      severity: "blocker",
      fieldPaths: [fieldPath],
      messageKey: "errors.label.svgEmpty",
      suggestedAction: "Das SVG enthält keine verwertbaren geschlossenen Pfade oder Grundformen.",
    });
    return {
      ok: false,
      imported,
      converted,
      rejected,
      fillRule,
      viewBox,
      polygons: [],
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
      issues,
    };
  }

  if (isSvgTooComplex(rawPolys)) {
    issues.push({
      code: "LABEL.SVG_TOO_COMPLEX",
      severity: "blocker",
      fieldPaths: [fieldPath],
      messageKey: "errors.label.svgTooComplex",
      suggestedAction:
        "Das SVG hat zu viele Punkte oder sich kreuzende Linien. Vereinige überlappende Pfade (z. B. in Inkscape: Pfad › Vereinigung) und reduziere die Punkte.",
    });
    return {
      ok: false,
      imported,
      converted,
      rejected: [...rejected, "SVG ist geometrisch zu komplex."],
      fillRule,
      viewBox,
      polygons: [],
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
      issues,
    };
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of rawPolys) {
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const width = maxX - minX;
  const height = maxY - minY;
  const centered = rawPolys.map((poly) => poly.map(([x, y]): [number, number] => [x - cx, y - cy]));

  return {
    ok: true,
    imported,
    converted,
    rejected,
    fillRule,
    viewBox,
    polygons: centered,
    bounds: { minX: -width / 2, minY: -height / 2, maxX: width / 2, maxY: height / 2, width, height },
    issues,
  };
}

export interface ScaledSvgPolygonsResult {
  ok: boolean;
  polygons: Array<Array<[number, number]>>;
  fillRule: "evenodd" | "nonzero";
  contourCount: number;
  minFeatureMm: number | null;
  minRecommendedMm: number;
  report: Omit<SvgImportReport, "polygons">;
  issues: StructuredIssue[];
}

function polygonAreaAndPerimeter(poly: Array<[number, number]>): { area: number; perimeter: number; minSpan: number } {
  let area2 = 0;
  let perimeter = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    area2 += a[0] * b[1] - b[0] * a[1];
    perimeter += Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (a[0] < minX) minX = a[0];
    if (a[1] < minY) minY = a[1];
    if (a[0] > maxX) maxX = a[0];
    if (a[1] > maxY) maxY = a[1];
  }
  return {
    area: Math.abs(area2) / 2,
    perimeter,
    minSpan: Math.min(maxX - minX, maxY - minY),
  };
}

/**
 * Parses, validates, scales, and optionally X-mirrors a user-supplied SVG into RH_Z_UP mm polygons
 * centered at (cx, cy) fitting within targetBoxMm × targetBoxMm, with real thin-feature printability pre-check.
 */
export function scaleSafeSvgPolygonsMm(input: {
  rawSvg: string;
  targetBoxMm: number;
  cx?: number;
  cy?: number;
  mirrorX?: boolean;
  nozzleMm?: number;
  fieldPath?: string;
}): ScaledSvgPolygonsResult {
  const fieldPath = input.fieldPath ?? "/parameters/customSvg";
  const nozzleMm = Math.max(0.2, Math.min(1.2, input.nozzleMm ?? 0.4));
  const minRecommendedMm = Number(Math.max(0.45, nozzleMm * 1.15).toFixed(2));
  const raw = String(input.rawSvg ?? "").trim();

  if (raw.length > 120_000) {
    const issue: StructuredIssue = {
      code: "LABEL.SVG_TOO_LARGE",
      severity: "blocker",
      fieldPaths: [fieldPath],
      messageKey: "errors.label.svgTooLarge",
      suggestedAction: "Bitte vereinfache das SVG auf maximal 120 KB (z. B. Pfade in Inkscape reduzieren).",
    };
    return {
      ok: false,
      polygons: [],
      fillRule: "evenodd",
      contourCount: 0,
      minFeatureMm: null,
      minRecommendedMm,
      report: {
        ok: false,
        imported: [],
        converted: [],
        rejected: ["SVG überschreitet das Limit von 120 KB."],
        fillRule: "evenodd",
        viewBox: null,
        bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
        issues: [issue],
      },
      issues: [issue],
    };
  }

  const parsed = parseSafeSvgGeometry(raw, fieldPath);
  const { polygons: rawPolys, ...reportBase } = parsed;
  const issues: StructuredIssue[] = [...parsed.issues];

  if (!parsed.ok || rawPolys.length === 0) {
    return {
      ok: false,
      polygons: [],
      fillRule: parsed.fillRule,
      contourCount: 0,
      minFeatureMm: null,
      minRecommendedMm,
      report: reportBase,
      issues,
    };
  }

  const MAX_CONTOURS = 250;
  let workingPolys = rawPolys;
  if (workingPolys.length > MAX_CONTOURS) {
    workingPolys = workingPolys.slice(0, MAX_CONTOURS);
    issues.push({
      code: "LABEL.SVG_CONTOUR_LIMIT",
      severity: "warning",
      fieldPaths: [fieldPath],
      messageKey: "errors.label.svgContourLimit",
      messageParams: { maxContours: MAX_CONTOURS, totalContours: rawPolys.length },
      suggestedAction: `Das SVG enthält ${rawPolys.length} Konturen; nur die ersten ${MAX_CONTOURS} werden für stabilen 3D-Druck verwendet.`,
    });
  }

  const maxDim = Math.max(parsed.bounds.width, parsed.bounds.height, 1e-3);
  const scale = Math.max(4, input.targetBoxMm) / maxDim;
  const cx = input.cx ?? 0;
  const cy = input.cy ?? 0;
  const mx = input.mirrorX ? -1 : 1;

  const scaledPolys: Array<Array<[number, number]>> = [];
  let minFeatureMm = Infinity;

  for (const poly of workingPolys) {
    const transformed = poly.map(([x, y]): [number, number] => [cx + x * scale * mx, cy + y * scale]);
    const finalPoly = input.mirrorX ? [...transformed].reverse() : transformed;
    const stats = polygonAreaAndPerimeter(finalPoly);
    if (stats.area < 0.015 || stats.perimeter < 0.4) continue;
    scaledPolys.push(finalPoly);
    // Hydraulic stroke width estimate: for a thin bar of width w and length L, 2*Area/Perimeter ≈ w
    const estWidthMm = Math.min(stats.minSpan, (2 * stats.area) / Math.max(stats.perimeter, 1e-4) * 2);
    if (Number.isFinite(estWidthMm) && estWidthMm > 0 && estWidthMm < minFeatureMm) {
      minFeatureMm = estWidthMm;
    }
  }

  if (scaledPolys.length === 0) {
    const issue: StructuredIssue = {
      code: "LABEL.SVG_EMPTY",
      severity: "blocker",
      fieldPaths: [fieldPath],
      messageKey: "errors.label.svgEmpty",
      suggestedAction: "Nach der Skalierung blieben keine druckbaren Flächen im SVG übrig.",
    };
    issues.push(issue);
    return {
      ok: false,
      polygons: [],
      fillRule: parsed.fillRule,
      contourCount: 0,
      minFeatureMm: null,
      minRecommendedMm,
      report: { ...reportBase, ok: false, issues },
      issues,
    };
  }

  const roundedMinFeature = Number.isFinite(minFeatureMm) ? Number(minFeatureMm.toFixed(2)) : null;
  if (roundedMinFeature !== null && roundedMinFeature < minRecommendedMm) {
    issues.push({
      code: "LABEL.SVG_THIN_FEATURE",
      severity: "warning",
      fieldPaths: [fieldPath],
      messageKey: "errors.label.svgThinFeature",
      messageParams: { minFeatureMm: roundedMinFeature, minRecommendedMm },
      suggestedAction: `Feine SVG-Struktur erkannt (~${roundedMinFeature} mm < ${minRecommendedMm} mm für ${nozzleMm} mm Düse). Vergrößere das Motiv oder verstärke dünne Linien im SVG.`,
    });
  }

  return {
    ok: true,
    polygons: scaledPolys,
    fillRule: parsed.fillRule,
    contourCount: scaledPolys.length,
    minFeatureMm: roundedMinFeature,
    minRecommendedMm,
    report: { ...reportBase, issues },
    issues,
  };
}
