import { benchClamp, ringCore, ringPreparation, splitRing, workingStart } from "./anchors.js";
import { doubledNames, foldedScene, overhandScene, reefScene, roundPositions } from "./two.js";
import { validTailShape, shapeCords } from "./pull.js";
import type { ActiveCord, Cord, CordMove, CordPattern, CordRow, CordScene, CordState, SceneOptions, Side, Vec3 } from "./types.js";

export const defaultColors = ["#F2773A", "#30C1B5", "#E8C06F", "#A1A7FE", "#E884BA", "#85CA6A", "#57A9EC", "#E7EBF0"];
export const maxMoves = 36;
export const letters = ["A", "B", "C", "D", "E", "F", "G", "H"];
export const sideName = (side: Side | undefined) => (side === "left" ? "links" : "rechts");
export const endName = (pattern: CordPattern, index: number) => (pattern.folded ? doubledNames[index] : letters[index]) ?? "?";
export const usesHalfKnots = (pattern: CordPattern) => pattern.type === "knots" || pattern.type === "reef";

const alternation: Side[] = Array.from({ length: 6 }, (_, index) => (index % 2 ? "right" : "left"));
const knots = (sides: Side[]): CordMove[] => sides.flatMap((side): CordMove[] => [{ kind: "fold", side }, { kind: "thread" }, { kind: "tighten" }]);
const braid = (passes: Array<[number, Side]>): CordMove[] => passes.map(([pair, top]) => ({ kind: "cross", pair, top }));
const repeat = <T>(moves: T[], count: number): T[] => Array.from({ length: count }, () => moves).flat();
const french = (count: number) => Array.from({ length: count - 1 }, (_, i): [number, Side] => [count - i - 2, i % 2 ? "right" : "left"]);
const frenchSource = ["Paracord Guild · Französisches Sinnet", "https://www.paracordguild.com/french-sinnet-abok-2979-tutorial/"] as const;

export const patterns = {
  cobra: {
    name: "Cobra", type: "knots", strands: 2, recipe: knots(alternation), factor: 12,
    subtitle: "Flache Reihe · 2 Arbeitsenden · doppelter Kern",
    description: "Wechsle die Startseite nach jeder festgezogenen Hälfte. Zwei gespiegelte Hälften ergeben einen flachen Cobra-Knoten.",
    source: ["Animated Knots · Cobra", "https://www.animatedknots.com/cobra-lanyard-knot"],
  },
  spiral: {
    name: "Spiral-Cobra", type: "knots", strands: 2, recipe: knots(alternation.map((): Side => "left")), factor: 12,
    subtitle: "Gedrehte Reihe · 2 Arbeitsenden · doppelter Kern",
    description: "Starte jede Hälfte an derselben Seite. Die Reihe dreht sich um die Kernstränge.",
    source: ["Paracord Planet · Spiral-Cobra", "https://www.paracordplanet.com/blog/wrap-it-all-the-25-best-paracord-handle-wraps/"],
  },
  braid3: {
    name: "Dreier-Zopf", type: "braid", strands: 3, recipe: braid([[0, "left"], [1, "right"], [0, "left"], [1, "right"], [0, "left"], [1, "right"]]), factor: 4.5,
    subtitle: "Flaches Geflecht · 3 Stränge · kein Kern",
    description: "Führe abwechselnd den linken und den rechten Außenstrang über die Mitte. Nach jeder Kreuzung wechseln die Stränge ihre Plätze.",
    source: ["Animated Knots · Dreier-Zopf", "https://www.animatedknots.com/three-strand-braid-knot"],
  },
  braid4: {
    name: "Flacher Vierer-Zopf", type: "braid", strands: 4,
    recipe: braid([[2, "left"], [0, "left"], [1, "right"], [2, "left"], [0, "left"], [1, "right"], [2, "left"], [0, "left"], [1, "right"]]), factor: 6.4,
    subtitle: "Flaches Geflecht · 4 Stränge · kein Kern",
    description: "Führe rechts außen unter den Nachbarstrang. Danach geht links außen erst über und dann unter einen Strang. Wiederhole die Folge.",
    source: ["New Mexico State University · Vierer-Zopf", "https://rioarribaextension.nmsu.edu/documents/tellustuesdaysbraidingknotting.pdf#page=5"],
  },
  braid3Under: {
    name: "Untergelegter Dreier-Zopf", type: "braid", strands: 3,
    recipe: braid(repeat<[number, Side]>([[0, "right"], [1, "left"]], 4)), factor: 4.5,
    subtitle: "Drei Stränge · Außenstrang unter die Mitte",
    description: "Führe den linken Außenstrang unter die Mitte. Wiederhole den Zug von rechts und wechsle dann weiter die Seiten.",
    source: ["Animated Knots · Varianten des Dreier-Zopfs", "https://www.animatedknots.com/three-strand-braid-knot"],
  },
  french4: {
    name: "Französischer Vierer-Zopf", type: "braid", strands: 4,
    recipe: braid(repeat(french(4), 4)), factor: 6.8,
    subtitle: "Vier Stränge · unter, über, unter",
    description: "Führe den rechten Außenstrang unter den ersten, über den zweiten und unter den dritten Nachbarstrang bis ganz nach links. Beginne dann wieder rechts.",
    source: frenchSource,
  },
  braid6: {
    name: "Flacher Sechser-Zopf", type: "braid", strands: 6,
    recipe: braid(repeat<[number, Side]>([[0, "right"], [1, "left"], [4, "right"], [3, "left"], [2, "right"]], 4)), factor: 9.6,
    subtitle: "Sechs Stränge · abwechselnd von außen",
    description: "Führe links den Außenstrang unter einen und über den nächsten Strang. Führe rechts den Außenstrang über einen, unter einen und über einen Strang. Wiederhole die Folge.",
    source: ["Paracord Guild · Flaches Sechser-Geflecht", "https://www.paracordguild.com/starting-australian-flat-braids/"],
  },
  french8: {
    name: "Französischer Achter-Zopf", type: "braid", strands: 8,
    recipe: braid(repeat(french(8), 4)), factor: 13.6,
    subtitle: "Acht Stränge · abwechselnd unter und über",
    description: "Arbeite den rechten Außenstrang über die gesamte Breite nach links. Beginne unter dem ersten Nachbarn und wechsle bei jedem Strang zwischen unter und über.",
    source: frenchSource,
  },
  foldedFlat: {
    name: "Zweifarbiger Flachzopf", type: "braid", strands: 4, folded: true,
    recipe: braid(repeat<[number, Side]>([[2, "right"], [1, "left"], [0, "right"]], 5)), factor: 6.4,
    subtitle: "2 Bändel am Ring · über, unter, über",
    description: "Führe das rechte Außenende über das erste, unter das zweite und über das dritte Ende ganz nach links.",
    source: ["Meroe Cahill · Vier Stränge, Methode 2", "https://fibre.lochac.sca.org/files/2017/04/Four-strands.pdf#page=3"],
  },
  foldedFrench: {
    name: "Französisches Ringgeflecht", type: "braid", strands: 4, folded: true,
    recipe: braid(repeat(french(4), 5)), factor: 6.8,
    subtitle: "2 Bändel am Ring · unter, über, unter",
    description: "Führe das rechte Außenende im Wechsel unter, über und unter den drei Nachbarn nach links.",
    source: frenchSource,
  },
  whipcord: {
    name: "Rundes Wechselgeflecht", type: "round", strands: 4, folded: true,
    recipe: repeat<CordMove>([{ kind: "axis", axis: "side" }, { kind: "axis", axis: "depth" }], 6), factor: 6.8,
    subtitle: "2 Bändel am Ring · je zwei gegenüberliegende Enden",
    description: "Tausche zuerst die beiden seitlichen Enden, dann die beiden Enden vorne und hinten. Wiederhole die Wechsel in derselben Führung.",
    source: ["Meroe Cahill · Whipcord nach Hald, Methode 4", "https://fibre.lochac.sca.org/files/2017/04/Four-strands.pdf#page=5"],
  },
  reef: {
    name: "Kreuzknoten", type: "reef", strands: 2, recipe: knots(["left", "right"]), factor: 7,
    subtitle: "2 separate Bändel · zwei gespiegelte Halbknoten",
    description: "Lege zwei Bändel nebeneinander und knüpfe zwei Halbknoten mit wechselnder Startseite. Ziehe jede Hälfte an.",
    source: ["Animated Knots · Kreuzknoten", "https://www.animatedknots.com/square-knot"],
  },
  overhand: {
    name: "Überhandknoten im Doppelstrang", type: "overhand", strands: 2,
    recipe: [{ kind: "overhand-loop" }, { kind: "overhand-thread" }, { kind: "overhand-tighten" }], factor: 5,
    subtitle: "2 Bändel parallel · Stopperknoten",
    description: "Fasse beide Bändel zusammen. Lege eine gemeinsame Schlaufe und führe beide freien Enden durch die Öffnung.",
    source: ["Animated Knots · Überhandknoten", "https://www.animatedknots.com/overhand-knot"],
  },
} satisfies Record<string, CordPattern>;

export type PatternId = keyof typeof patterns;

export const freePatterns = {
  freeFlat: { ...patterns.foldedFlat, free: true, name: "Frei am Ring flechten", recipe: [], factor: 6.8 },
  freeRound: { ...patterns.whipcord, free: true, name: "Frei rund flechten", recipe: [] },
  freeKnots: { ...patterns.reef, free: true, name: "Frei mit zwei Enden knüpfen", recipe: [] },
} satisfies Record<string, CordPattern>;

export type FreePatternId = keyof typeof freePatterns;

/** All patterns by id, the 13 techniques and the three free set-ups. */
export const availablePatterns: Record<string, CordPattern> = { ...patterns, ...freePatterns };

const initial = (pattern: CordPattern): CordState => ({ rows: [], pending: null, order: Array.from({ length: pattern.strands }, (_, index) => index), last: null, laid: {} });

const isSide = (value: unknown): value is Side => value === "left" || value === "right";

/** Plays `moves` from the start; null if one of them is not possible. Moves may come from storage, so all is checked. */
export function cordState(pattern: CordPattern, moves: readonly CordMove[]): CordState | null {
  const state = initial(pattern);
  for (const raw of moves) {
    const move = raw as CordMove & Record<string, unknown>;
    const { pending, rows, order, laid } = state;
    if (move.kind === "lay") {
      if (!pattern.free || !order.includes(move.index) || !validTailShape(move.points) ||
          (pending && (pending.phase !== 1 || pending.order![pending.side === "left" ? 1 : 0] !== move.index))) return null;
      laid[move.index] = move.points;
      state.last = move;
      continue;
    }
    if (usesHalfKnots(pattern)) {
      if (!pending && move.kind === "fold" && isSide(move.side)) {
        state.pending = { side: move.side, phase: 1, order: [...order] };
      } else if (pending?.phase === 1 && move.kind === "thread") pending.phase = 2;
      else if (pending?.phase === 2 && move.kind === "tighten") {
        rows.push(pending);
        order.reverse();
        state.pending = null;
      } else return null;
      state.laid = {};
    } else if (pattern.type === "overhand") {
      if (rows.length) return null;
      if (!pending && move.kind === "overhand-loop") state.pending = { phase: 1 };
      else if (pending?.phase === 1 && move.kind === "overhand-thread") pending.phase = 2;
      else if (pending?.phase === 2 && move.kind === "overhand-tighten") { rows.push(pending); state.pending = null; }
      else return null;
    } else if (pattern.type === "round" && move.kind === "axis" && (move.axis === "side" || move.axis === "depth")
      && (move.reverse === undefined || typeof move.reverse === "boolean")) {
      const { axis } = move, [a, b] = axis === "side" ? [1, 3] as const : [0, 2] as const;
      delete laid[order[a]!];
      delete laid[order[b]!];
      rows.push({ axis, reverse: Boolean(move.reverse), order: [...order] });
      [order[a], order[b]] = [order[b]!, order[a]!];
    } else if (pattern.type === "braid" && move.kind === "cross" && Number.isInteger(move.pair) && move.pair >= 0 &&
      move.pair < order.length - 1 && isSide(move.top)) {
      const { pair, top } = move;
      delete laid[order[pair]!];
      delete laid[order[pair + 1]!];
      rows.push({ pair, top, order: [...order] });
      [order[pair], order[pair + 1]] = [order[pair + 1]!, order[pair]!];
    } else return null;
    state.last = move;
  }
  return state;
}

/** Title and description of the last move, as the lesson shows it. `custom` leaves out the hints of the template. */
export function lessonText(pattern: CordPattern, state: CordState, custom = false): [string, string] {
  const move = state.last;
  if (!move) {
    if (pattern.type === "knots") {
      const [title, text] = ringPreparation.at(-1)!;
      return [title, text];
    }
    if (pattern.folded) return ["Zwei Bändel am Ring anlegen", "Ziehe beide Bändel bis zur Mitte durch den Ring. Die beiden Enden von Bändel A heißen A1 und A2. B1 und B2 gehören zu Bändel B."];
    return ["Bändel ausrichten", "Lege die " + pattern.strands + " Stränge nebeneinander. Halte die oberen Enden am Brett fest."];
  }
  if (move.kind === "lay") return ["Ende " + endName(pattern, move.index) + " frei geformt",
    "Die Lage der Biegungen ist im gespeicherten Muster hinterlegt."];
  if (move.kind === "fold") {
    const side = sideName(move.side), strand = letters[state.order[move.side === "left" ? 0 : 1]!];
    return ["Schlaufe " + side + " legen", "Lege Strang " + strand + " von " + side + " " + (pattern.type === "reef" ? "über das andere Ende." : "vor den Kern.") + " Lass auf der Startseite eine offene Schlaufe."];
  }
  if (move.kind === "thread") {
    const { side } = state.pending!, strand = letters[state.order[side === "left" ? 1 : 0]!];
    return ["Gegenstrang durchfädeln", pattern.type === "reef" ?
      "Führe Strang " + strand + " um das gekreuzte Ende und von hinten durch die Schlaufe " + sideName(side) + "." :
      "Führe Strang " + strand + " vor das gekreuzte Ende, dann hinter beide Kernstränge und von hinten durch die Schlaufe " + sideName(side) + " nach vorn."];
  }
  if (move.kind === "tighten") {
    if (pattern.type === "reef" && !custom) return ["Gleichmäßig festziehen", state.rows.length === 1 ?
      "Ziehe beide Arbeitsenden gleichmäßig an. Beginne die zweite Hälfte auf der anderen Seite." :
      "Ziehe an beiden Bändeln, bis sich die Buchten gegeneinander legen. Jedes Bändel endet auf der Seite, auf der es beginnt."];
    const cue = custom ? "" : pattern === patterns.spiral ?
      " Beginne die nächste Hälfte wieder auf derselben Seite." : " Wechsle bei einer flachen Cobra für die nächste Hälfte die Startseite.";
    return ["Gleichmäßig festziehen", "Ziehe beide Arbeitsenden seitlich an und schiebe die Hälfte an die vorige heran." + cue];
  }
  if (move.kind === "overhand-loop") return ["Gemeinsame Schlaufe legen", "Halte beide Bändel dicht beieinander und führe sie als Paar zu einer offenen Schlaufe."];
  if (move.kind === "overhand-thread") return ["Beide Enden durchziehen", "Führe beide losen Enden zusammen durch die Schlaufe. Achte darauf, dass die beiden Bändel parallel bleiben."];
  if (move.kind === "overhand-tighten") return ["Stopperknoten festziehen", "Halte die beiden stehenden Enden und ziehe die losen Enden als Paar an. Richte die Wicklung dabei aus."];
  if (move.kind === "axis") {
    const side = move.axis === "side";
    const order = state.rows.at(-1)!.order!;
    const [a, b] = (side ? [3, 1] : [0, 2]).map((index) => endName(pattern, order[index]!));
    return [side ? "Seitliche Enden tauschen" : "Vorderes und hinteres Ende tauschen",
      side ? "Führe " + a + " von links " + (move.reverse ? "vor " : "hinter ") + b + " nach rechts." :
        "Führe " + a + " " + (move.reverse ? "rechts" : "links") + " an " + b + " vorbei nach vorn."];
  }
  const row = state.rows.at(-1)!, [left, right] = row.order!.slice(row.pair!, row.pair! + 2).map((index) => endName(pattern, index));
  return ["Stränge " + left + " und " + right + " kreuzen", "Strang " + (row.top === "left" ? left : right) + " liegt vorne, Strang " + (row.top === "left" ? right : left) +
    " läuft dahinter. Halte die übrigen Positionen und ziehe die Kreuzung gleichmäßig an."];
}

export const preparationSteps = (pattern: CordPattern): Array<[string, string]> =>
  pattern.type === "knots" ? ringPreparation.map(([title, text]): [string, string] => [title, text]) : [lessonText(pattern, initial(pattern))];

function braidScene(state: CordState, compact: number): CordScene {
  const count = state.order.length;
  const spacing = 2.9 - 0.48 * compact, x = (index: number) => (index - (count - 1) / 2) * spacing;
  const cords: Cord[] = state.order.map((_, index) => ({ index, points: [[x(index) * 0.93, 9.45, 0], [x(index), 0, 0]] }));
  const size = 4.2 - 0.81 * compact;
  let tracer: Vec3[] | null = null;
  const activeCords: ActiveCord[] = [];
  state.rows.forEach(({ pair: rowPair, top, order: rowOrder }, row) => {
    const pair = rowPair!, order = rowOrder!;
    const y = -size * row;
    const z = top === "left" ? 1.26 : -1.26;
    for (let lane = 0; lane < count; lane++) {
      const cord = cords[order[lane]!]!;
      if (row === state.rows.length - 1) {
        const direction = lane === pair ? Math.sign(z) : lane === pair + 1 ? -Math.sign(z) : 0;
        activeCords[cord.index] = { anchor: cord.points.length - 1, direction };
      }
      if (lane === pair || lane === pair + 1) {
        const from = x(lane), to = x(lane === pair ? pair + 1 : pair);
        const depth = lane === pair ? z : -z;
        const path: Vec3[] = [[from, y, 0], [from * 0.73 + to * 0.27, y - size * 0.29, depth * 0.7],
          [(from + to) / 2, y - size * 0.5, depth], [from * 0.23 + to * 0.77, y - size * 0.73, depth * 0.7], [to, y - size, 0]];
        cord.points.push(...path.slice(1));
        if (row === state.rows.length - 1 && ((lane === pair) === (top === "left"))) tracer = path;
      } else cord.points.push([x(lane), y - size, 0]);
    }
  });
  const y = -size * state.rows.length;
  state.order.forEach((index, lane) => cords[index]!.points.push([x(lane) * 1.6, y - 7, 0], [x(lane) * 1.94, y - 15, 0]));
  return { cords, tracer, fixture: benchClamp, activeCords, move: state.last?.kind };
}

function roundScene(state: CordState, compact: number): CordScene {
  const position = (index: number, y: number): Vec3 => {
    const [x, z] = roundPositions[index]!;
    return [x, y, z];
  };
  const cords: Cord[] = state.order.map((_, index) => ({ index, points: [position(index, 0)] }));
  const activeCords: ActiveCord[] = [];
  const pitch = 5 - 0.78 * compact;
  let tracer: Vec3[] | null = null;
  for (const [row, { axis, order: rowOrder, reverse }] of state.rows.entries()) {
    const order = rowOrder!;
    const isSide = axis === "side", from = isSide ? 3 : 0, to = isSide ? 1 : 2;
    const y = -pitch * row;
    for (let lane = 0; lane < 4; lane++) {
      const cord = cords[order[lane]!]!, moving = lane === from || lane === to;
      const direction = (lane === from ? -1 : lane === to ? 1 : 0) * (reverse ? -1 : 1);
      const [x, , z] = position(lane, y);
      if (row === state.rows.length - 1) activeCords[cord.index] = { anchor: cord.points.length - 1, direction, axis: axis! };
      const active: Vec3[] = moving ? Array.from({ length: 7 }, (_, i): Vec3 => {
        const t = i / 6, radians = Math.PI * t;
        const factor = Math.cos(radians), sweep = direction * 1.28 * Math.sin(radians);
        return isSide ? [x * factor, y - pitch * t, sweep] : [sweep, y - pitch * t, z * factor];
      }) : [position(lane, y), position(lane, y - pitch)];
      if (moving && lane === from) tracer = active;
      cord.points.push(...active.slice(1));
    }
  }
  const y = -pitch * state.rows.length;
  state.order.forEach((index, lane) => {
    const [x, , z] = position(lane, y);
    cords[index]!.points.push([x * 1.55, y - 7, z * 1.55], [x * 2.04, y - 13, z * 2.04]);
  });
  return { cords, activeCords, move: state.last?.kind, tracer, fixture: benchClamp, layout: "round" };
}

// Each half knot preserves three depths: loop in front of the core, counter-cord across
// the loose loop end, and the same counter-cord behind the core before entering the loop.
function halfKnot(side: Side, phase: number, closed: boolean): Vec3[][] {
  const s = side === "left" ? 1 : -1;
  const origin: Vec3 = [-7, 0, 0], opposite: Vec3 = [7, 0, 0];
  let first: Vec3[] = [origin, [-12, -2, 1.1], [-12, -5.7, 2.1], [-6, -7.2, 2.9], [0, -7.4, 2.9], [7, -7.1, 2.8], [13, -7, 2.7], [15, -11.2, 2.2], [15, -18, 0]];
  let second: Vec3[] = phase === 1 ? [opposite, [15, -7, 0], [18, -17, 0]] :
    [opposite, [8, -4.25, 3.75], [10, -7.2, 5.4], [10, -11, 3.8], [7, -13.1, -0.8], [4, -12.1, -3],
      [0, -11.1, -3], [-5.7, -8.8, -3.1], [-8.3, -5.8, -1.7], [-8.5, -4.8, 1.3], [-8.7, -4.7, 4.2], [-15, -8.9, 3.2], [-17, -15, 0]];
  if (closed) {
    first = [origin, [-8.2, -0.25, 0.25], [-8.1, -1.7, 1.9], [-6.3, -3.22, 2.7], [-3.4, -3.52, 2.9], [0, -3.54, 2.9],
      [4, -3.55, 2.75], [6.9, -3.5, 2.2], [5.55, -5.7, 1], [6.1, -7.2, 0.35], [7, -8, 0]];
    second = [opposite, [8.22, -1.02, 2.6], [7.12, -2.62, 5.35], [7.4, -4.39, 4.85], [8.93, -5.73, 2.85], [9.1, -6.12, -0.2],
      [8.15, -6.35, -2.4], [4.3, -6, -2.9], [0, -6, -2.9], [-4, -4, -2.9], [-3.65, -1.15, -2.1], [-3.55, -0.95, 0.05], [-3.55, -0.75, 3.8],
      [-7.45, -1.4, 4.6], [-8.8, -5.8, 3.8], [-7, -8, 0]];
  }
  return [first, second].map((points) => points.map(([x, y, z]): Vec3 => [x * s, y, z]));
}

function knotsScene(state: CordState, attachment: number, compact: number, separate = false): CordScene {
  const depth = separate ? 7.3 - 0.58 * compact : 6.7 - 0.85 * compact;
  const fixture = { type: "ring" as const, ...splitRing };
  if (!separate && attachment < 4) {
    const points = ringCore(attachment, -9);
    const tracer = attachment === 0 ? null : attachment === 1 ? points.slice(2, 11) :
      attachment === 2 ? points.slice(0, 8).reverse() : points.slice(7, 23);
    return { cords: [{ index: 2, core: true, points }], tracer, fixture, attachment };
  }
  const cords: Vec3[][] = separate ? [-1, 1].map((sign): Vec3[] => [[sign * 7, 9.45, 0], [sign * 7, 0, 0]]) : [workingStart(-1), workingStart(1)];
  const rotations = [0];
  const activeCords: ActiveCord[] = [];
  let y = 0, angle = 0, tracer: Vec3[] | null = null;
  state.rows.forEach(({ side: rowSide, order: rowOrder }, row) => {
    const side = rowSide!, order = rowOrder!;
    const previous = state.rows[row - 1]?.side;
    const next = angle + (!separate && previous === side ? (side === "left" ? -0.54 : 0.54) : 0);
    const start = side === "left" ? 0 : 1;
    halfKnot(side, 2, true).forEach((path, part) => {
      const points = path.map(([x, local, z]): Vec3 => {
        const progress = -local / 8;
        const a = angle + (next - angle) * progress;
        return [x * Math.cos(a) + z * Math.sin(a), y - progress * depth, -x * Math.sin(a) + z * Math.cos(a)];
      });
      const index = order[part === 0 ? start : 1 - start]!;
      if (!state.pending && row === state.rows.length - 1) {
        activeCords[index] = { anchor: cords[index]!.length - 1, part, shape: points };
      }
      cords[index]!.push(...points.slice(1));
      if (row === state.rows.length - 1 && part === 1) tracer = points;
    });
    y -= depth;
    angle = next;
    rotations.push(angle);
  });
  if (state.pending) {
    const { side: pendingSide, phase, order: pendingOrder } = state.pending;
    const side = pendingSide!, order = pendingOrder!;
    const start = side === "left" ? 0 : 1;
    halfKnot(side, phase!, false).forEach((path, part) => {
      const points = path.map(([x, local, z]): Vec3 => {
        const a = angle * Math.max(0, 1 + local / 7);
        return [x * Math.cos(a) + z * Math.sin(a), y + local, -x * Math.sin(a) + z * Math.cos(a)];
      });
      const index = order[part === 0 ? start : 1 - start]!;
      activeCords[index] = { anchor: cords[index]!.length - 1, part, shape: points };
      cords[index]!.push(...points.slice(1));
      if (part === phase! - 1) tracer = points;
    });
  } else {
    state.order.forEach((index, position) => {
      const sign = position * 2 - 1;
      cords[index]!.push([sign * 9 * Math.cos(angle * 0.5), y - 6, -sign * 9 * Math.sin(angle * 0.5)], [sign * 14, y - 15, 0]);
    });
  }
  if (separate) {
    const loop: Vec3 | null = state.pending?.phase === 1 ? [(state.pending.side === "left" ? -1 : 1) * 8.6, y - 4.2, 1.65] : null;
    return {
      cords: cords.map((points, index) => ({ index, points })), activeCords,
      tracer, loop, fixture: benchClamp, move: state.last?.kind, layout: "separate",
    };
  }
  const [a, b] = cords as [Vec3[], Vec3[]];
  const joined: Cord = { index: 0, second: 1, join: a.length - 1, points: [...a.slice().reverse(), ...b.slice(1)] };
  const coreTurn = (position: number) => {
    if (position >= 0) return 0;
    if (position <= y) return angle * Math.max(0, 1 + (position - y) / 10);
    const row = -position / depth, index = Math.min(rotations.length - 2, Math.floor(row));
    return rotations[index]! + (rotations[index + 1]! - rotations[index]!) * (row - index);
  };
  return {
    cords: [joined, { index: 2, core: true, points: ringCore(3, attachment === 4 ? -15 : y - 20, coreTurn) }],
    tracer: tracer || (attachment === 4 ? workingStart(1) : null), fixture, attachment, move: state.last?.kind, activeCords,
  };
}

function baseCordScene(pattern: CordPattern, state: CordState, { attachment = 5, compact = 0 }: SceneOptions = {}): CordScene {
  compact = Math.max(0, Math.min(1, compact));
  if (pattern === patterns.reef && state.rows.length === 2 && !state.pending && state.rows[0]!.side !== state.rows[1]!.side) {
    return reefScene(state, compact);
  }
  if (usesHalfKnots(pattern)) return knotsScene(state, attachment, compact, pattern.type === "reef");
  if (pattern.type === "overhand") return overhandScene(state, compact);
  const scene = pattern.type === "round" ? roundScene(state, compact) : braidScene(state, compact);
  if (!pattern.folded) return scene;
  scene.cords.forEach((cord) => { if (pattern.type === "braid") cord.points.shift(); });
  if (pattern.type === "braid") scene.activeCords!.forEach((item) => { if (item) item.anchor--; });
  return foldedScene(scene);
}

/** The cords of a state, ready for the viewer. */
export function cordScene(pattern: CordPattern, state: CordState, options?: SceneOptions): CordScene {
  const scene = baseCordScene(pattern, state, options);
  if (!Object.keys(state.laid).length) return scene;
  return { ...scene, cords: shapeCords(scene.cords, state.laid), freeShape: true };
}

export interface BudgetInput {
  length: number;
  allowance: number;
  diameter: number;
  sampleLength?: number;
  sampleCord?: number;
}

export interface CordBudget {
  total: number;
  /** Length of each cut in cm; null for knots on a core (one total). */
  cut: number | null;
  net: number;
  calibrated: boolean;
  count: number;
  allowance: number;
}

/** Cord to cut in cm, rounded up to 5 cm; null if a value is out of range or the measured sample is implausible. */
export function cordBudget(pattern: CordPattern, { length, allowance, diameter, sampleLength = 0, sampleCord = 0 }: BudgetInput): CordBudget | null {
  if (!Number.isFinite(length) || length < 2 || length > 200 || !Number.isFinite(allowance) || allowance < 0 || allowance > 75 ||
      !Number.isFinite(diameter) || diameter < 2 || diameter > 6) return null;
  const calibrated = sampleLength > 0 && sampleCord > 0;
  const minimum = pattern.type === "knots" ? 4 : pattern.strands;
  const factor = calibrated ? sampleCord / sampleLength : pattern.type === "knots" ? 2 + ((pattern.factor - 2) * diameter) / 4 : pattern.factor;
  if (!Number.isFinite(factor) || factor < minimum || factor > 45) return null;
  const net = length * factor;
  const count = pattern.type === "knots" ? 2 : pattern.strands;
  const ceil = (cm: number) => Math.ceil((cm - 1e-8) / 5) * 5;
  const cut = pattern.type === "knots" ? null : ceil(net / count + allowance);
  const physicalCount = pattern.folded ? 2 : count, physicalCut = pattern.folded ? cut! * 2 : cut;
  return { total: cut === null ? ceil(net + count * allowance) : cut * count, cut: physicalCut, net, calibrated, count: physicalCount, allowance };
}

export interface CordOpening {
  name: string;
  width: number;
  height: number;
}

/** The eye of a key tag handed over in the address: `from`, `eyeWidth` and `eyeHeight` in mm. */
export function readOpening(query: URLSearchParams): CordOpening | null {
  const name = query.get("from")?.trim().slice(0, 75);
  const width = Number(query.get("eyeWidth")), height = Number(query.get("eyeHeight"));
  if (!name || width < 1 || height < 1 || width > 100 || height > 100 || !Number.isFinite(width + height)) return null;
  return { name, width, height };
}

export type { CordRow };
