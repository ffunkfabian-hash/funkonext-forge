export interface PlotterPath2D {
  layer: "CUT" | "SCORE_FOLD" | "EMBOSS_REF" | "ALIGNMENT_MARKS";
  closed: boolean;
  pointsMm: Array<[number, number]>;
}

export interface PlotterSheet2D {
  title: string;
  widthMm: number;
  heightMm: number;
  paths: PlotterPath2D[];
}

function escapeXml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Generates an exact millimeter-scale 2D SVG with separated layers (CUT, SCORE_FOLD, EMBOSS_REF, ALIGNMENT_MARKS)
 * for plotter workflows (Bambu Suite, Inkscape, Cricut, Silhouette — test import with target tool!).
 */
export function buildPlotterSvgMm(sheet: PlotterSheet2D): string {
  const byLayer: Record<PlotterPath2D["layer"], string[]> = {
    CUT: [],
    SCORE_FOLD: [],
    EMBOSS_REF: [],
    ALIGNMENT_MARKS: [],
  };

  for (const p of sheet.paths) {
    if (p.pointsMm.length < 2) continue;
    const d =
      p.pointsMm
        .map(([x, y], idx) => `${idx === 0 ? "M" : "L"}${x.toFixed(3)} ${(sheet.heightMm - y).toFixed(3)}`)
        .join(" ") + (p.closed ? " Z" : "");
    byLayer[p.layer].push(`<path d="${d}" />`);
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.widthMm.toFixed(2)}mm" height="${sheet.heightMm.toFixed(2)}mm" viewBox="0 0 ${sheet.widthMm.toFixed(2)} ${sheet.heightMm.toFixed(2)}">`,
    `  <title>${escapeXml(sheet.title)}</title>`,
    `  <g id="CUT" fill="none" stroke="#dc2626" stroke-width="0.2">${byLayer.CUT.join("")}</g>`,
    `  <g id="SCORE_FOLD" fill="none" stroke="#2563eb" stroke-width="0.2" stroke-dasharray="2 1.5">${byLayer.SCORE_FOLD.join("")}</g>`,
    `  <g id="EMBOSS_REF" fill="none" stroke="#f97316" stroke-width="0.18">${byLayer.EMBOSS_REF.join("")}</g>`,
    `  <g id="ALIGNMENT_MARKS" fill="none" stroke="#0f172a" stroke-width="0.2">${byLayer.ALIGNMENT_MARKS.join("")}</g>`,
    `</svg>`,
  ].join("\n");
}

/**
 * Generates a clean AutoCAD R12 ASCII DXF using pure LINE entities in millimeters on explicit layers
 * (CUT, SCORE_FOLD, EMBOSS_REF, ALIGNMENT_MARKS) for maximum plotter/CAD compatibility.
 */
export function buildPlotterDxfMm(sheet: PlotterSheet2D): string {
  const lines: string[] = [
    "0",
    "SECTION",
    "2",
    "HEADER",
    "9",
    "$INSUNITS",
    "70",
    "4", // Millimeters
    "0",
    "ENDSEC",
    "0",
    "SECTION",
    "2",
    "ENTITIES",
  ];

  for (const p of sheet.paths) {
    if (p.pointsMm.length < 2) continue;
    const count = p.closed ? p.pointsMm.length : p.pointsMm.length - 1;
    for (let i = 0; i < count; i++) {
      const a = p.pointsMm[i]!;
      const b = p.pointsMm[(i + 1) % p.pointsMm.length]!;
      lines.push(
        "0",
        "LINE",
        "8",
        p.layer,
        "10",
        a[0].toFixed(4),
        "20",
        a[1].toFixed(4),
        "30",
        "0.0",
        "11",
        b[0].toFixed(4),
        "21",
        b[1].toFixed(4),
        "31",
        "0.0"
      );
    }
  }

  lines.push("0", "ENDSEC", "0", "EOF");
  return lines.join("\n") + "\n";
}

/**
 * Builds a standard business card / postcard plotter sheet (CUT border + optional center SCORE_FOLD + ALIGNMENT_MARKS)
 * matching an embossing roller or folder width in millimeters.
 */
export function buildCardPlotterSheetMm(input: {
  title: string;
  cardWidthMm: number;
  cardHeightMm: number;
  foldable?: boolean;
  embossMarginMm?: number;
}): PlotterSheet2D {
  const pad = 6;
  const w = input.cardWidthMm;
  const h = input.cardHeightMm;
  const m = input.embossMarginMm ?? 5;
  const paths: PlotterPath2D[] = [
    {
      layer: "CUT",
      closed: true,
      pointsMm: [
        [pad, pad],
        [pad + w, pad],
        [pad + w, pad + h],
        [pad, pad + h],
      ],
    },
    {
      layer: "EMBOSS_REF",
      closed: true,
      pointsMm: [
        [pad + m, pad + m],
        [pad + w - m, pad + m],
        [pad + w - m, pad + h - m],
        [pad + m, pad + h - m],
      ],
    },
    // Corner registration ticks for roller / folder alignment
    { layer: "ALIGNMENT_MARKS", closed: false, pointsMm: [[pad - 3, pad], [pad - 0.8, pad]] },
    { layer: "ALIGNMENT_MARKS", closed: false, pointsMm: [[pad, pad - 3], [pad, pad - 0.8]] },
    { layer: "ALIGNMENT_MARKS", closed: false, pointsMm: [[pad + w + 0.8, pad + h], [pad + w + 3, pad + h]] },
    { layer: "ALIGNMENT_MARKS", closed: false, pointsMm: [[pad + w, pad + h + 0.8], [pad + w, pad + h + 3]] },
  ];

  if (input.foldable) {
    paths.push({
      layer: "SCORE_FOLD",
      closed: false,
      pointsMm: [
        [pad + w / 2, pad],
        [pad + w / 2, pad + h],
      ],
    });
  }

  return {
    title: input.title,
    widthMm: w + pad * 2,
    heightMm: h + pad * 2,
    paths,
  };
}
