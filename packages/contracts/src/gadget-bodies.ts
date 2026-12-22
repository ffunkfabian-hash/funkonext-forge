/** Coin holder and 3D bodies of the gadget generator, shared by editor, catalogue and geometry. */

export interface GadgetBody {
  id: string;
  label: string;
  /** Fits a bit or a coin slot, so it is always printed in its original size. */
  fixedSize?: boolean;
  /** What the slicer needs for it; all others print without supports. */
  printHint?: string;
}
const BRIM = "Steht auf einer kleinen Fläche: im Slicer einen Rand (Brim) einschalten.";
const SUPPORT = "Braucht im Slicer Stützen";
export const GADGET_BODIES = [
  { id: "spinning_top", label: "Kreisel", printHint: BRIM },
  { id: "grid_cube", label: "Rasterwürfel" },
  { id: "octahedron", label: "Oktaeder (8 Flächen)" },
  { id: "dodecahedron", label: "Dodekaeder (12 Flächen)" },
  { id: "icosahedron", label: "Ikosaeder (20 Flächen)" },
  { id: "bit_driver", label: "Schrauberknauf für ¼″-Bits", fixedSize: true },
  { id: "cart_key", label: "Einkaufswagen-Griff (1 €)", fixedSize: true },
  { id: "bag_handle", label: "Tragegriff für Taschen" },
  { id: "cable_spool", label: "Kabelspule", printHint: `${SUPPORT} unter dem oberen Teller.` },
  { id: "fidget_gear", label: "Zahnrad" },
  { id: "knurled_capsule", label: "Rändelkapsel (massiv)" },
  { id: "rocket", label: "Rakete" },
  { id: "lighthouse", label: "Leuchtturm" },
  { id: "camera", label: "Kamera" },
  { id: "race_car", label: "Rennwagen", printHint: `${SUPPORT} unter dem Wagenboden und dazu einen Rand (Brim).` },
  { id: "gamepad", label: "Gamepad" },
  { id: "brilliant", label: "Brillant" },
  { id: "heart", label: "Herz" },
  { id: "crown", label: "Krone" },
  { id: "cactus", label: "Kaktus im Topf" },
  { id: "cat", label: "Sitzende Katze" },
  { id: "soccer_ball", label: "Fußball" },
  { id: "trophy", label: "Pokal" },
  { id: "dumbbell", label: "Kurzhantel" },
  { id: "kettlebell", label: "Kugelhantel", printHint: BRIM },
  { id: "knight_helmet", label: "Ritterhelm" },
  { id: "podium", label: "Siegertreppe" },
  { id: "weight_plate", label: "Hantelscheibe" },
  { id: "star_award", label: "Sternenpreis", printHint: `${SUPPORT} unter den Spitzen des Sterns.` },
] as const satisfies readonly GadgetBody[];
export type GadgetBodyKind = (typeof GADGET_BODIES)[number]["id"];
export const gadgetBody = (id: unknown): GadgetBody => GADGET_BODIES.find((b) => b.id === id) ?? GADGET_BODIES[0];

/** Diameter and thickness of the coins that open a trolley. */
export const SLIDE_COINS = [
  { id: "eur_1", label: "1 €", diameterMm: 23.25, thicknessMm: 2.33 },
  { id: "eur_2", label: "2 €", diameterMm: 25.75, thicknessMm: 2.2 },
  { id: "eur_50ct", label: "0,50 €", diameterMm: 24.25, thicknessMm: 2.38 },
] as const;
export type SlideGrip = "light" | "standard" | "firm";
/** How far each rail has to give way when the coin snaps in, in mm. */
export const SLIDE_GRIPS: Record<SlideGrip, { label: string; mm: number }> = {
  light: { label: "Leicht", mm: 0.14 },
  standard: { label: "Normal", mm: 0.22 },
  firm: { label: "Fest sitzend", mm: 0.3 },
};
