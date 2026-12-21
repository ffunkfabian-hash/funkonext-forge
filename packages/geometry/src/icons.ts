import { fontForCharacter, stripVariationSelectors } from "./fonts.js";
import { mergeOverlappingOutlines } from "./kernel.js";
import { currentTextFont } from "./text.js";

export { CURATED_VECTOR_ICONS, getCuratedVectorIcon, scaleIconPolygonsMm, type VectorIconCategory, type VectorIconSpec } from "@funkonext/contracts";

/**
 * Generates curved circular arc-text 2D polygons in millimeters (top or bottom arc, optionally mirrored for stamps!).
 * Uses the font of the current build (see withTextFont) so preview and 3D export stay 100 % identical.
 */
export function buildArcTextPolygonsMm(input: {
  text: string;
  radiusMm: number;
  fontSizeMm: number;
  position: "top" | "bottom";
  mirrorX?: boolean;
  letterSpacingMm?: number;
}): Array<Array<[number, number]>> {
  const clean = stripVariationSelectors(input.text.normalize("NFC")).trim();
  if (!clean || input.radiusMm < 3 || input.fontSizeMm < 1.5) return [];

  const chosen = currentTextFont();
  const fontOf = (ch: string) => fontForCharacter(chosen, ch) ?? chosen.font;
  const spacing = input.letterSpacingMm ?? input.fontSizeMm * 0.08;
  const chars = [...clean];

  const advances = chars.map((ch) => {
    const font = fontOf(ch);
    const unitsPerEm = (font as unknown as { unitsPerEm: number }).unitsPerEm || 2048;
    const scale = input.fontSizeMm / unitsPerEm;
    const g = font.charToGlyph(ch) as unknown as { advanceWidth?: number };
    return (g.advanceWidth ?? unitsPerEm * 0.5) * scale;
  });
  const totalWidth = advances.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  const maxArcLen = Math.PI * input.radiusMm * 0.92;
  const fitScale = totalWidth > maxArcLen && totalWidth > 0.1 ? maxArcLen / totalWidth : 1;
  const effFontSize = input.fontSizeMm * fitScale;
  const effAdvances = advances.map((a) => a * fitScale);
  const effSpacing = spacing * fitScale;
  const effTotalWidth = effAdvances.reduce((a, b) => a + b, 0) + effSpacing * Math.max(0, chars.length - 1);
  const totalAngle = effTotalWidth / input.radiusMm;

  const allPolys: Array<Array<[number, number]>> = [];
  let cursorDist = 0;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const adv = effAdvances[i]!;
    const midDist = cursorDist + adv / 2;
    cursorDist += adv + effSpacing;
    if (ch === " ") continue;

    // Top arc goes left-to-right clockwise around +Y (PI/2); bottom arc goes left-to-right counter-clockwise around -Y (-PI/2)
    const theta =
      input.position === "top"
        ? Math.PI / 2 + totalAngle / 2 - midDist / input.radiusMm
        : -Math.PI / 2 - totalAngle / 2 + midDist / input.radiusMm;

    const glyphPath = fontOf(ch).getPath(ch, -adv / 2, effFontSize * 0.34, effFontSize);
    const glyphPolys: Array<Array<[number, number]>> = [];
    let current: Array<[number, number]> = [];
    let lx = 0;
    let ly = 0;
    for (const cmd of glyphPath.commands as any[]) {
      if (cmd.type === "M") {
        if (current.length >= 3) glyphPolys.push(current);
        current = [[cmd.x, -cmd.y]];
        lx = cmd.x;
        ly = cmd.y;
      } else if (cmd.type === "L") {
        current.push([cmd.x, -cmd.y]);
        lx = cmd.x;
        ly = cmd.y;
      } else if (cmd.type === "Q") {
        for (let s = 1; s <= 5; s++) {
          const t = s / 5;
          const u = 1 - t;
          const px = u * u * lx + 2 * u * t * cmd.x1 + t * t * cmd.x;
          const py = u * u * ly + 2 * u * t * cmd.y1 + t * t * cmd.y;
          current.push([px, -py]);
        }
        lx = cmd.x;
        ly = cmd.y;
      } else if (cmd.type === "C") {
        for (let s = 1; s <= 6; s++) {
          const t = s / 6;
          const u = 1 - t;
          const px = u * u * u * lx + 3 * u * u * t * cmd.x1 + 3 * u * t * t * cmd.x2 + t * t * t * cmd.x;
          const py = u * u * u * ly + 3 * u * u * t * cmd.y1 + 3 * u * t * t * cmd.y2 + t * t * t * cmd.y;
          current.push([px, -py]);
        }
        lx = cmd.x;
        ly = cmd.y;
      } else if (cmd.type === "Z") {
        if (current.length >= 3) glyphPolys.push(current);
        current = [];
      }
    }
    if (current.length >= 3) glyphPolys.push(current);

    const rot = input.position === "top" ? theta - Math.PI / 2 : theta + Math.PI / 2;
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    const cx = Math.cos(theta) * input.radiusMm;
    const cy = Math.sin(theta) * input.radiusMm;

    for (const poly of glyphPolys) {
      const placed = poly.map(([px, py]): [number, number] => {
        let wx = cx + px * ca - py * sa;
        const wy = cy + px * sa + py * ca;
        if (input.mirrorX) wx = -wx;
        return [wx, wy];
      });
      if (placed.length >= 3) allPolys.push(placed);
    }
  }

  return chosen.overlaps ? mergeOverlappingOutlines(allPolys) : allPolys;
}
