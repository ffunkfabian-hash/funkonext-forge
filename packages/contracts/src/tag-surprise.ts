/** Choices for a key tag by chance. The same seed with the same choices always gives the same tag. */
export const MAX_SURPRISE_SEED = 999_999;

/** The FORGE shapes that chance picks from. */
export const SURPRISE_SHAPES: ReadonlyArray<readonly [string, string]> = [
  ["F-01", "Vector"], ["F-02", "Hex"], ["F-03", "Core"], ["F-04", "Strata"],
  ["F-05", "Shield"], ["F-06", "Axis"], ["F-07", "Grid"], ["F-08", "Pulse"],
  ["F-09", "Monolith"], ["F-10", "Circuit"], ["F-11", "Fracture"], ["F-12", "Orbit"],
  ["F-13", "Delta"], ["F-14", "Arc"], ["F-15", "Beam"], ["F-16", "Prism"],
  ["F-17", "Harbor"], ["F-18", "Kite"], ["F-19", "Tread"], ["F-20", "Halo"],
  ["F-21", "Vault"], ["F-22", "Switch"], ["F-23", "Pinion"], ["F-24", "Quarry"],
  ["F-25", "Torrent"], ["F-26", "Lantern"], ["F-27", "Compass"], ["F-28", "Rivet"],
  ["F-29", "Tessella"], ["F-30", "Bastion"], ["F-31", "Foundry"], ["F-32", "Aurora"],
];

export const SURPRISE_PATTERNS = [
  ["diagonal", "Diagonalstreifen"],
  ["lamellen", "Lamellen"],
  ["chevron", "Pfeilstreifen"],
  ["pulse", "Impulslinie"],
  ["strata", "Höhenlinien"],
  ["circuit", "Leiterbahnen"],
  ["hex", "Waben"],
  ["grid", "Quadratraster"],
  ["orbit", "Ringe"],
] as const;
export type SurprisePattern = (typeof SURPRISE_PATTERNS)[number][0];

export const SURPRISE_CONTOURS = [
  ["original", "Wie die Grundform"],
  ["tapered", "Läuft schmal zu"],
  ["flared", "Wird breiter"],
  ["swept", "Geschwungen"],
] as const;
export type SurpriseContour = (typeof SURPRISE_CONTOURS)[number][0];

/** Body, area, motif. */
export const SURPRISE_PALETTES = [
  ["industrial", "Grau mit Signalorange", ["#888D90", "#363B40", "#ED792A"]],
  ["arctic", "Eisblau", ["#E7E8E4", "#A6B2B9", "#63CDEB"]],
  ["tactical", "Oliv und Sand", ["#262A23", "#646E48", "#B6AC87"]],
  ["carbon", "Schwarz mit Rot", ["#151515", "#383A3D", "#CE3037"]],
  ["desert", "Wüste", ["#D3BD95", "#A18A64", "#252525"]],
  ["orbital", "Weiß, Schwarz, Orange", ["#E5E5E5", "#252525", "#ED792A"]],
] as const;
export type SurprisePalette = (typeof SURPRISE_PALETTES)[number][0];

/** Openings for the ring: length along the tag and width across it, in mm. */
export const SURPRISE_EYES = [
  ["oval", "Rund oder oval", null],
  ["slot", "Langloch", [5.5, 8]],
  ["cord3", "Für zwei Schnüre mit 3 mm", [5, 7]],
  ["cord4", "Für zwei Schnüre mit 4 mm", [5, 9]],
] as const;
export type SurpriseEye = (typeof SURPRISE_EYES)[number][0];

export const MAX_SURPRISE_HOLES = 6;

/** Whatever is missing is left to chance. */
export interface SurpriseOptions {
  /** Number of a FORGE shape, e.g. "F-05". */
  shape?: string;
  contour?: SurpriseContour;
  pattern?: SurprisePattern;
  palette?: SurprisePalette;
  holes?: number;
  eye?: SurpriseEye;
}

const known = <T extends string>(list: ReadonlyArray<readonly [T, ...unknown[]]>, v: unknown): T | undefined => list.find(([id]) => id === v)?.[0];

/** Reads choices from a query or a stored form. Unknown values count as "by chance". */
export function readSurpriseOptions(raw: Record<string, unknown>): SurpriseOptions {
  const holes = raw.holes === undefined || raw.holes === "" ? NaN : Number(raw.holes);
  const options: SurpriseOptions = {
    shape: known(SURPRISE_SHAPES, raw.shape),
    contour: known(SURPRISE_CONTOURS, raw.contour),
    pattern: known(SURPRISE_PATTERNS, raw.pattern),
    palette: known(SURPRISE_PALETTES, raw.palette),
    holes: Number.isInteger(holes) && holes >= 0 && holes <= MAX_SURPRISE_HOLES ? holes : undefined,
    eye: known(SURPRISE_EYES, raw.eye),
  };
  return Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
}

export const readSurpriseSeed = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(MAX_SURPRISE_SEED, Math.max(0, Math.round(n))) : 0;
};
