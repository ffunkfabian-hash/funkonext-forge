/** Shared shapes of the Paracord workshop (taken over from Keychain Forge 1.23). Lengths are model units, not mm. */

export type Vec3 = [number, number, number];
export type Side = "left" | "right";
export type Axis = "side" | "depth";

export type CordMove =
  | { kind: "fold"; side: Side }
  | { kind: "thread" }
  | { kind: "tighten" }
  | { kind: "cross"; pair: number; top: Side }
  | { kind: "axis"; axis: Axis; reverse?: boolean }
  | { kind: "overhand-loop" }
  | { kind: "overhand-thread" }
  | { kind: "overhand-tighten" }
  | { kind: "lay"; index: number; points: Vec3[] };

export type PatternType = "knots" | "braid" | "round" | "reef" | "overhand";

export interface CordPattern {
  name: string;
  type: PatternType;
  strands: number;
  recipe: CordMove[];
  factor: number;
  subtitle: string;
  description: string;
  source: readonly [string, string];
  folded?: boolean;
  free?: boolean;
}

/** One finished row: a half knot, a crossing, an exchange of opposite ends or the stopper knot. */
export interface CordRow {
  side?: Side;
  phase?: number;
  order?: number[];
  pair?: number;
  top?: Side;
  axis?: Axis;
  reverse?: boolean;
}

export interface CordState {
  rows: CordRow[];
  pending: CordRow | null;
  order: number[];
  last: CordMove | null;
  laid: Record<number, Vec3[]>;
}

export interface Cord {
  index: number;
  points: Vec3[];
  second?: number;
  join?: number;
  colorIndex?: number;
  secondColorIndex?: number;
  core?: boolean;
  tailSizes?: Record<number, number>;
}

export interface ActiveCord {
  anchor: number;
  direction?: number;
  axis?: Axis;
  part?: number;
  shape?: Vec3[];
}

export type Fixture =
  | { type: "ring"; radius: number; points: Vec3[] }
  | { type: "clamp"; y: number; height: number; width: number; jawGap: number };

export interface CordScene {
  cords: Cord[];
  tracer: Vec3[] | null;
  fixture: Fixture;
  /** Indexed by cord end; may have holes. */
  activeCords?: (ActiveCord | undefined)[];
  move?: string | undefined;
  layout?: string;
  attachment?: number;
  loop?: Vec3 | null;
  flat?: CordScene;
  freeShape?: boolean;
}

export interface SceneOptions {
  attachment?: number;
  compact?: number;
}
