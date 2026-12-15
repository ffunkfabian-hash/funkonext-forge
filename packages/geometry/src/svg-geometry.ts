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

function parseTransform(attr: string | undefined): Mat2D {
  if (!attr) return IDENTITY_2D;
  let mat: Mat2D = IDENTITY_2D;
  const re = /(translate|scale|rotate|matrix)\s*\(([^)]+)\)/gi;
  for (const m of attr.matchAll(re)) {
    const fn = m[1]!.toLowerCase();
    const nums = m[2]!
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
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
    }
  }
  return mat;
}

function parseAttributes(tagContent: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const m of tagContent.matchAll(re)) {
    attrs[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? "";
  }
  return attrs;
}

function parseSvgPathData(d: string, curveSteps = 8): Array<Array<[number, number]>> {
  const tokens = d.match(/[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? [];
  const polys: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  let cx = 0, cy = 0, sx = 0, sy = 0;
  let i = 0;
  let cmd = "";

  const push = (x: number, y: number) => {
    const prev = current[current.length - 1];
    if (!prev || Math.hypot(x - prev[0], y - prev[1]) > 1e-4) current.push([x, y]);
  };
  const nextNum = () => Number(tokens[i++] ?? 0);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i]!)) {
      cmd = tokens[i++]!;
    }
    if (cmd === "M" || cmd === "m") {
      if (current.length >= 3) polys.push(current);
      current = [];
      const nx = nextNum(), ny = nextNum();
      cx = cmd === "m" ? cx + nx : nx;
      cy = cmd === "m" ? cy + ny : ny;
      sx = cx; sy = cy;
      push(cx, cy);
      cmd = cmd === "m" ? "l" : "L";
    } else if (cmd === "L" || cmd === "l") {
      const nx = nextNum(), ny = nextNum();
      cx = cmd === "l" ? cx + nx : nx;
      cy = cmd === "l" ? cy + ny : ny;
      push(cx, cy);
    } else if (cmd === "H" || cmd === "h") {
      const nx = nextNum();
      cx = cmd === "h" ? cx + nx : nx;
      push(cx, cy);
    } else if (cmd === "V" || cmd === "v") {
      const ny = nextNum();
      cy = cmd === "v" ? cy + ny : ny;
      push(cx, cy);
    } else if (cmd === "Q" || cmd === "q") {
      const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum();
      const ax1 = cmd === "q" ? cx + x1 : x1, ay1 = cmd === "q" ? cy + y1 : y1;
      const ax2 = cmd === "q" ? cx + x2 : x2, ay2 = cmd === "q" ? cy + y2 : y2;
      for (let s = 1; s <= curveSteps; s++) {
        const t = s / curveSteps, u = 1 - t;
        push(u * u * cx + 2 * u * t * ax1 + t * t * ax2, u * u * cy + 2 * u * t * ay1 + t * t * ay2);
      }
      cx = ax2; cy = ay2;
    } else if (cmd === "C" || cmd === "c") {
      const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), x3 = nextNum(), y3 = nextNum();
      const ax1 = cmd === "c" ? cx + x1 : x1, ay1 = cmd === "c" ? cy + y1 : y1;
      const ax2 = cmd === "c" ? cx + x2 : x2, ay2 = cmd === "c" ? cy + y2 : y2;
      const ax3 = cmd === "c" ? cx + x3 : x3, ay3 = cmd === "c" ? cy + y3 : y3;
      for (let s = 1; s <= curveSteps; s++) {
        const t = s / curveSteps, u = 1 - t;
        push(
          u * u * u * cx + 3 * u * u * t * ax1 + 3 * u * t * t * ax2 + t * t * t * ax3,
          u * u * u * cy + 3 * u * u * t * ay1 + 3 * u * t * t * ay2 + t * t * t * ay3
        );
      }
      cx = ax3; cy = ay3;
    } else if (cmd === "Z" || cmd === "z") {
      if (current.length >= 3) {
        const f = current[0]!, l = current[current.length - 1]!;
        if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-4) current.pop();
        if (current.length >= 3) polys.push(current);
      }
      current = [];
      cx = sx; cy = sy;
      cmd = "";
    } else {
      i++;
    }
  }
  if (current.length >= 3) polys.push(current);
  return polys;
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

  const securityChecks: Array<[RegExp, string]> = [
    [/<script[\s>]/i, "Skript-Element (<script>) abgelehnt"],
    [/\son[a-z]+\s*=/i, "Ereignisattribut (on*=) abgelehnt"],
    [/javascript\s*:/i, "javascript:-URI abgelehnt"],
    [/<foreignObject[\s>]/i, "foreignObject abgelehnt"],
    [/<!(?:ENTITY|DOCTYPE)/i, "DTD / XML-Entity abgelehnt"],
    [/(?:xlink:)?href\s*=\s*["']\s*https?:\/\//i, "Externe Ressourcen-URL abgelehnt"],
    [/url\(\s*["']?\s*https?:\/\//i, "Externe CSS-Ressource abgelehnt"],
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
  const unsupportedChecks: Array<[RegExp, string, "blocker" | "warning"]> = [
    [/<image[\s>]/i, "Rasterbild (<image>) wird nicht unterstützt (keine automatische Vektorisierung).", "blocker"],
    [/<text[\s>]/i, "SVG-<text> benötigt Umwandlung in Pfade vor dem Import.", "blocker"],
    [/<filter[\s>]/i, "SVG-<filter> wird geometrisch nicht unterstützt.", "warning"],
    [/<mask[\s>]/i, "SVG-<mask> wird geometrisch nicht unterstützt.", "warning"],
    [/<animate[\s>]/i, "SVG-Animation (<animate>) ist nicht erlaubt.", "blocker"],
  ];

  for (const [re, msg, sev] of unsupportedChecks) {
    if (re.test(rawSvg)) {
      rejected.push(msg);
      issues.push({
        code: "LABEL.SVG_UNSUPPORTED_FEATURE",
        severity: sev,
        fieldPaths: [fieldPath],
        messageKey: "errors.label.svgUnsupportedFeature",
        messageParams: { detail: msg },
        suggestedAction: msg,
      });
    }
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

  const svgTagMatch = rawSvg.match(/<svg([^>]*)>/i);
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
  const transformStack: Mat2D[] = [IDENTITY_2D];
  const rawPolys: Array<Array<[number, number]>> = [];

  // Tokenize SVG tags sequentially to honor nested <g transform="...">
  const tagRe = /<\/?([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  for (const m of rawSvg.matchAll(tagRe)) {
    const full = m[0]!;
    const tag = m[1]!.toLowerCase();
    const attrStr = m[2] ?? "";
    const selfClose = m[3] === "/";
    const isClosing = full.startsWith("</");

    if (isClosing) {
      if (tag === "g" && transformStack.length > 1) transformStack.pop();
      continue;
    }

    const attrs = parseAttributes(attrStr);
    if (attrs["fill-rule"] === "evenodd" || attrs["fill-rule"] === "nonzero") {
      fillRule = attrs["fill-rule"];
    }
    const localMat = parseTransform(attrs.transform);
    const curMat = mulMat(transformStack[transformStack.length - 1]!, localMat);

    if (tag === "g") {
      if (!selfClose) transformStack.push(curMat);
      if (attrs.transform) imported.push(`group transform (${attrs.transform})`);
      continue;
    }

    let shapePolys: Array<Array<[number, number]>> = [];
    if (tag === "path" && attrs.d) {
      shapePolys = parseSvgPathData(attrs.d);
      imported.push(`path (${shapePolys.length} Kontur(en))`);
    } else if (tag === "rect") {
      const x = Number(attrs.x ?? 0), y = Number(attrs.y ?? 0);
      const w = Number(attrs.width ?? 0), h = Number(attrs.height ?? 0);
      if (w > 0 && h > 0) {
        shapePolys = [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]];
        converted.push(`rect (${w}×${h}) -> Kontur`);
      }
    } else if (tag === "circle") {
      const cx = Number(attrs.cx ?? 0), cy = Number(attrs.cy ?? 0), r = Number(attrs.r ?? 0);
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
      const cx = Number(attrs.cx ?? 0), cy = Number(attrs.cy ?? 0);
      const rx = Number(attrs.rx ?? 0), ry = Number(attrs.ry ?? 0);
      if (rx > 0 && ry > 0) {
        const pts: Array<[number, number]> = [];
        for (let k = 0; k < 36; k++) {
          const a = (k / 36) * Math.PI * 2;
          pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
        }
        shapePolys = [pts];
        converted.push(`ellipse (${rx}×${ry}) -> Kontur`);
      }
    } else if (tag === "polygon" && attrs.points) {
      const nums = attrs.points.trim().split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n));
      const pts: Array<[number, number]> = [];
      for (let k = 0; k + 1 < nums.length; k += 2) pts.push([nums[k]!, nums[k + 1]!]);
      if (pts.length >= 3) {
        shapePolys = [pts];
        imported.push(`polygon (${pts.length} Punkte)`);
      }
    }

    for (const poly of shapePolys) {
      // Transform in SVG Y-down coords, then flip Y to RH_Z_UP (+Y up)
      rawPolys.push(
        poly.map(([px, py]) => {
          const [tx, ty] = applyMat(curMat, px, py);
          return [tx, -ty] as [number, number];
        })
      );
    }
  }

  if (rawPolys.length === 0) {
    issues.push({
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
