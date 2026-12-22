import { textLocale } from "@funkonext/contracts";
import { availablePatterns, cordState, defaultColors, lessonText, letters, maxMoves, preparationSteps, type CordBudget, type CordOpening } from "./patterns.js";
import type { CordMove, CordPattern } from "./types.js";

/** Parts of the workshop without a page: stored patterns, measurements, the pattern sheet. */

export const storageKey = "fnx-paracord-patterns";
export const maxSaved = 30;
export const maxNameLength = 56;
export const presets: Record<string, number> = { keyring: 8, zipper: 4, bracelet: 17 };
export const formatNumber = (value: number) => value.toLocaleString(textLocale(), { maximumFractionDigits: 2 });

export const allowedColor = (color: unknown): color is string => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color);

export interface SavedCordPattern {
  name: string;
  selection: string;
  compact?: number;
  moves: CordMove[];
  colors: string[];
}

/** Reads the stored list; anything that does not fit is left out, at most 30 entries. */
export function parseSavedPatterns(raw: string | null): SavedCordPattern[] {
  try {
    const data: unknown = JSON.parse(raw ?? "null");
    if (!Array.isArray(data)) return [];
    return data.filter((item): item is SavedCordPattern => {
      if (!item || typeof item !== "object") return false;
      const entry = item as Record<string, unknown>;
      const pattern = typeof entry.selection === "string" && Object.hasOwn(availablePatterns, entry.selection) ? availablePatterns[entry.selection] : undefined;
      return typeof entry.name === "string" && entry.name.length <= maxNameLength && Boolean(pattern) &&
        Array.isArray(entry.colors) && [4, defaultColors.length].includes(entry.colors.length) && entry.colors.length >= pattern!.strands &&
        entry.colors.every(allowedColor) && Array.isArray(entry.moves) && entry.moves.length <= maxMoves &&
        entry.moves.every((move) => move && typeof move === "object") && Boolean(cordState(pattern!, entry.moves as CordMove[]));
    }).slice(0, maxSaved);
  } catch {
    return [];
  }
}

export const serializeSavedPatterns = (list: SavedCordPattern[]) => JSON.stringify(list);

/** A pattern name as it is stored: trimmed, single spaces. */
export const normalizePatternName = (text: string) => text.trim().replace(/\s+/g, " ");

export interface MaterialFields {
  preset: string;
  weaveLength: string;
  diameter: string;
  allowance: string;
  sampleLength: string;
  sampleCord: string;
}

export const defaultMaterial: MaterialFields = { preset: "keyring", weaveLength: "8", diameter: "4", allowance: "15", sampleLength: "", sampleCord: "" };

/** Limits of the fields, as on the form of the original: minimum, maximum, step, required. */
export const materialLimits = {
  weaveLength: { min: 2, max: 200, step: 0.1, required: true },
  diameter: { min: 2, max: 6, step: 0.1, required: true },
  allowance: { min: 0, max: 75, step: 0.5, required: true },
  sampleLength: { min: 1, max: 50, step: 0.1, required: false },
  sampleCord: { min: 1, max: 2000, step: 0.1, required: false },
} as const;

const toNumber = (text: string) => (text.trim() === "" ? NaN : Number(text.trim().replace(",", ".")));

function fieldValid(text: string, { min, max, step, required }: { min: number; max: number; step: number; required: boolean }) {
  if (text.trim() === "") return !required;
  const value = toNumber(text);
  if (!Number.isFinite(value) || value < min || value > max) return false;
  const steps = (value - min) / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

/** The numbers of the form and whether all of them are usable; both sample values or none. */
export function readMaterial(fields: MaterialFields) {
  const data = {
    length: toNumber(fields.weaveLength), diameter: toNumber(fields.diameter), allowance: toNumber(fields.allowance),
    sampleLength: toNumber(fields.sampleLength), sampleCord: toNumber(fields.sampleCord),
  };
  const formValid = (Object.keys(materialLimits) as Array<keyof typeof materialLimits>).every((key) => fieldValid(fields[key], materialLimits[key]));
  const sampleFilled = [fields.sampleLength, fields.sampleCord].map((value) => value.trim() !== "");
  return { data, valid: formValid && sampleFilled[0] === sampleFilled[1] };
}

const usesBands = (pattern: CordPattern) => pattern.folded || pattern.type === "reef" || pattern.type === "overhand";

/** Total, method and cut list as the calculator shows them. */
export function budgetText(pattern: CordPattern, budget: CordBudget | null) {
  if (!budget) {
    return { total: "— m", method: "", cutList: "Prüfe deine Maße. Für eine Kalibrierung müssen beide Probenwerte ausgefüllt und der Verbrauch plausibel sein." };
  }
  return {
    total: formatNumber(budget.total / 100) + " m",
    method: budget.calibrated ? "Mit deiner Probe · Zuschnitt gesamt" : "Richtwert · Zuschnitt gesamt",
    cutList: budget.cut === null ?
      "Gesamtbedarf für doppelte Kernstrecke und beide Arbeitsenden. Plane bei zwei Farben die Aufteilung nach deinem Probestück." :
      budget.count + (usesBands(pattern) ? " Bändel" : " Stränge") + " zu je " + formatNumber(budget.cut / 100) + " m." +
      (pattern.folded ? " Beide Enden je Bändel sind eingerechnet." : ""),
  };
}

/** Compares the eye of the key tag with the room two cords side by side need. */
export function openingFit(opening: CordOpening, diameter: number) {
  const { name, width, height } = opening;
  const details = name + " · " + formatNumber(width) + " × " + formatNumber(height) + " mm";
  if (!Number.isFinite(diameter)) return { details, fits: null, text: "Wähle den Durchmesser der Schnur." };
  const long = 2 * diameter + 0.6, short = diameter + 0.6;
  const fits = Math.max(width, height) >= long && Math.min(width, height) >= short;
  const result = fits ?
    "Längs- und Quermaß reichen rechnerisch aus. Prüfe Kontur und Drucktoleranz mit einer Passprobe." :
    "Für zwei Stränge nebeneinander ist die Öffnung nach diesen Maßen klein. Prüfe ein längeres Langloch.";
  return { details, fits, text: "Für zwei Stränge nebeneinander sind mit Spiel etwa " + formatNumber(long) + " × " + formatNumber(short) + " mm vorgesehen. " + result };
}

/** Number of colour fields a pattern has: two bands, a core with two working ends, or one per strand. */
export const colorCount = (pattern: CordPattern) => (pattern.folded ? 2 : pattern.type === "knots" ? 3 : pattern.strands);

export interface RecipeInput {
  pattern: CordPattern;
  /** Moves of a template (learn) or of the user (practice, free). */
  learn: boolean;
  free: boolean;
  moves: CordMove[];
  draftName: string;
  values: { length: number; diameter: number };
  budget: CordBudget;
  colors: string[];
}

/** The pattern sheet as plain text with its file name. */
export function recipeText({ pattern, learn, free, moves, draftName, values, budget, colors }: RecipeInput) {
  const entries = learn ? pattern.recipe : moves;
  const name = !learn ? draftName || "Eigenes Muster" : pattern.name;
  const sequence = [...preparationSteps(pattern), ...entries.map((_, index) => lessonText(pattern, cordState(pattern, entries.slice(0, index + 1))!, !learn))];
  const steps = sequence.map(([title, description], index) => index + 1 + ". " + title + "\n" + description);
  const rows = [name, "Funkonext Forge · Paracord-Werkstatt",
    "Knüpflänge  " + formatNumber(values.length) + " cm",
    "Schnur  Ø " + formatNumber(values.diameter) + " mm",
    "Zuschnitt gesamt  " + formatNumber(budget.total / 100) + " m (" + (budget.calibrated ? "mit Probestück kalibriert" : "Richtwert") + ")",
    budget.cut === null ? "Doppelter Kern und zwei Arbeitsenden" : "Zuschnitt  " + budget.count + " × " + formatNumber(budget.cut / 100) + " m",
    "Zugabe je Arbeitsende  " + formatNumber(budget.allowance) + " cm",
    "Farben  " + colors.slice(0, colorCount(pattern)).map((color, index) =>
      (pattern.type === "knots" && index === 2 ? "Kern" : letters[index]) + " " + color).join(" · "),
    "", ...steps, "", ...(free ? [] : pattern.source)];
  const fileName = (name.replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-+|-+$/g, "") || "Paracord") + ".txt";
  return { fileName, text: rows.join("\n") };
}
