/**
 * Schrank Forge im Browser: Verlauf, Änderungen am Plan und der Schrankboden für die Montageansicht.
 * Reine Logik ohne React, damit sie sich ohne Browser prüfen lässt.
 */
import {
  CABINET_BOUNDS,
  MAX_CABINET_ITEMS,
  cabinetInterior,
  cabinetModule,
  freeCabinetSpot,
  footprint,
  newCabinetItem,
  parseCabinetPlan,
  type CabinetItem,
  type CabinetModuleType,
  type CabinetPlan,
} from "@funkonext/contracts";

export interface CabinetHistory {
  past: CabinetPlan[];
  present: CabinetPlan;
  future: CabinetPlan[];
  /** Mehrere Tastenanschläge im selben Feld werden ein Schritt im Verlauf. */
  mergeKey: string | null;
}

const HISTORY_LIMIT = 100;

export const startHistory = (plan: CabinetPlan): CabinetHistory => ({ past: [], present: plan, future: [], mergeKey: null });

export function commitPlan(h: CabinetHistory, next: CabinetPlan, mergeKey: string | null = null): CabinetHistory {
  if (next === h.present) return h;
  if (mergeKey && mergeKey === h.mergeKey) return { ...h, present: next, future: [] };
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [], mergeKey };
}

export function undoPlan(h: CabinetHistory): CabinetHistory {
  const prev = h.past.at(-1);
  if (!prev) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], mergeKey: null };
}

export function redoPlan(h: CabinetHistory): CabinetHistory {
  const next = h.future[0];
  if (!next) return h;
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1), mergeKey: null };
}

/** Prüft einen geänderten Plan wie eine geöffnete Datei: Ungültiges lässt den bisherigen Plan stehen. */
export function acceptPlan(next: CabinetPlan): { ok: true; plan: CabinetPlan } | { ok: false; error: string } {
  const read = parseCabinetPlan(JSON.parse(JSON.stringify(next)));
  return read.ok ? { ok: true, plan: read.plan } : { ok: false, error: read.error };
}

export function patchItem(plan: CabinetPlan, id: number, patch: Partial<CabinetItem>): CabinetPlan {
  return { ...plan, items: plan.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) };
}

export function addModule(plan: CabinetPlan, type: CabinetModuleType): { plan: CabinetPlan; id: number } | null {
  if (plan.items.length >= MAX_CABINET_ITEMS) return null;
  const info = cabinetModule(type);
  const interior = cabinetInterior(plan.room);
  const id = plan.nextId;
  const over: Partial<CabinetItem> =
    type === "liner" ? { w: interior.w, d: interior.d, x: 0, y: 0 } : { ...freeCabinetSpot(plan, info.defaults.w, info.defaults.d) };
  const item = newCabinetItem(type, id, over);
  // Die Bodenmatte liegt unter allem
  const items = type === "liner" ? [item, ...plan.items] : [...plan.items, item];
  return { plan: { ...plan, items, nextId: id + 1 }, id };
}

export function copyModule(plan: CabinetPlan, id: number): { plan: CabinetPlan; id: number } | null {
  const source = plan.items.find((it) => it.id === id);
  if (!source || plan.items.length >= MAX_CABINET_ITEMS) return null;
  const size = footprint(source);
  const spot = source.type === "liner" ? { x: source.x, y: source.y } : freeCabinetSpot(plan, size.w, size.d);
  const copy = { ...source, id: plan.nextId, name: `${source.name} Kopie`.slice(0, 60), ...spot };
  return { plan: { ...plan, items: [...plan.items, copy], nextId: plan.nextId + 1 }, id: copy.id };
}

export const removeModule = (plan: CabinetPlan, id: number): CabinetPlan => ({ ...plan, items: plan.items.filter((it) => it.id !== id) });

/** Verschiebt im Raster des Schranks und bleibt in den Grenzen des Dateiformats. */
export function moveModule(plan: CabinetPlan, id: number, x: number, y: number): CabinetPlan {
  const [lo, hi] = CABINET_BOUNDS.item.x;
  const clamp = (v: number) => Math.min(hi, Math.max(lo, Math.round(v * 10) / 10));
  return patchItem(plan, id, { x: clamp(x), y: clamp(y) });
}

export const snapTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);

/** Ob der Browser 3D zeichnen kann. Ohne WebGL bleiben Plan und Export nutzbar. */
export function browserHasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}
