import { endName, maxMoves } from "./patterns.js";
import type { CordMove, CordPattern, CordState } from "./types.js";

export interface BenchOption {
  label: string;
  moves: CordMove[];
}

/** The ways to lead end `from` to end `to`: over or under every end in between, or around the opposite end. */
export function crossingOptions(pattern: CordPattern, state: CordState, from: number, to: number, remaining: number): BenchOption[] {
  const first = state.order.indexOf(from), last = state.order.indexOf(to);
  if (state.pending || first === -1 || last === -1 || first === last || remaining < 1) return [];
  if (pattern.type === "round") {
    if (Math.abs(first - last) !== 2) return [];
    const axis = first % 2 ? "side" : "depth";
    const primary = axis === "side" ? 3 : 0;
    const directions = axis === "side" ? ["Vorne herum", "Hinten herum"] : ["Rechts vorbei", "Links vorbei"];
    return directions.map((label, index) => ({
      label, moves: [{ kind: "axis", axis, reverse: (first === primary) === (index === 0) }],
    }));
  }
  if (pattern.type !== "braid" || Math.abs(first - last) > remaining) return [];
  const direction = Math.sign(last - first);
  return ["Darüber", "Darunter"].map((label, index) => ({
    label, moves: Array.from({ length: Math.abs(last - first) }, (_, i): CordMove => ({
      kind: "cross", pair: Math.min(first + direction * i, first + direction * (i + 1)),
      top: (direction === 1) === (index === 0) ? "left" : "right",
    })),
  }));
}

/** The next step of a half knot: a loop on the side of `from`, threading or tightening. */
export function knotOptions(state: CordState, from: number | null, remaining = maxMoves): BenchOption[] {
  if (state.pending) {
    if (state.pending.phase === 1 && remaining >= 2) return [{ label: "Durchfädeln", moves: [{ kind: "thread" }] }];
    if (state.pending.phase === 2 && remaining >= 1) return [{ label: "Hälfte festziehen", moves: [{ kind: "tighten" }] }];
    return [];
  }
  if (remaining < 3) return [];
  if (from == null) return state.order.flatMap((index) => knotOptions(state, index, remaining));
  if (!state.order.includes(from)) return [];
  const side = state.order[0] === from ? "left" : "right";
  return [{ label: "Schlaufe " + (side === "left" ? "links" : "rechts"), moves: [{ kind: "fold", side }] }];
}

/** Short name of a move in the history of the workbench. */
export function workbenchStepName(pattern: CordPattern, before: CordState, move: CordMove): string {
  if (move.kind === "lay") return endName(pattern, move.index) + " gelegt";
  if (move.kind === "cross") return endName(pattern, before.order[move.pair + (move.top === "left" ? 0 : 1)]!) + " oben";
  if (move.kind === "axis") {
    const start = move.axis === "side" ? 3 : 0;
    return endName(pattern, before.order[move.reverse ? (start + 2) % 4 : start]!) + " führt";
  }
  if (move.kind === "fold") return move.side === "left" ? "Schlaufe links" : "Schlaufe rechts";
  return move.kind === "thread" ? "Durchfädeln" : "Festziehen";
}
