import { tr } from "@funkonext/contracts";
import { cordState, endName, maxMoves } from "./patterns.js";
import { bandIndex } from "./two.js";
import { crossingOptions, knotOptions, workbenchStepName, type BenchOption } from "./workbench-state.js";
import type { CordBend, CordViewer } from "./viewer.js";
import type { CordMove, CordPattern, CordState } from "./types.js";

/**
 * The free workbench: grips at the cord ends, pulling and bending with mouse, touch or keys, proposals at a target.
 * The grips are placed on every frame and live outside React; the panel below the stage reads `view()`.
 */

export interface WorkbenchSnapshot {
  pattern: CordPattern;
  placement: CordState;
  moves: CordMove[];
  future: CordMove[];
  compact: number;
  colors: string[];
}

export interface WorkbenchHost {
  viewer: CordViewer;
  preview(moves: CordMove[] | null, frame?: boolean): void;
  apply(moves: CordMove[]): boolean;
  visit(position: number): void;
  /** The panel has to be drawn again. */
  changed(): void;
  /** Focus an element of the panel after it has been drawn, by CSS selector. */
  focus(selector: string): void;
}

interface Drag {
  from: number;
  bend: CordBend | null;
  id: number;
  x: number;
  y: number;
  moved: boolean;
  current?: { x: number; y: number };
}

export interface WorkbenchView {
  title: string;
  prompt: string;
  options: Array<{ label: string; pressed: boolean | null }>;
  showConfirm: boolean;
  showApply: boolean;
  timeline: Array<{ label: string; current: boolean; future: boolean }>;
}

export class CordWorkbench {
  snapshot: WorkbenchSnapshot | null = null;
  layer = 0;
  snap = true;
  private readonly host: WorkbenchHost;
  private readonly viewer: CordViewer;
  private readonly grips: HTMLElement;
  private readonly loopTarget: HTMLButtonElement;
  private buttons: HTMLButtonElement[] = [];
  private drag: Drag | null = null;
  private source: number | null = null;
  private target: number | "loop" | null = null;
  private choices: BenchOption[] = [];
  private chosen = -1;
  private message: string | null = null;
  private readonly cleanup: Array<() => void> = [];

  constructor(host: WorkbenchHost, grips: HTMLElement) {
    this.host = host;
    this.viewer = host.viewer;
    this.grips = grips;
    const loopTarget = document.createElement("button");
    loopTarget.type = "button";
    loopTarget.textContent = tr("Schlaufe");
    loopTarget.className = "fnx-cord-loop";
    loopTarget.setAttribute("aria-label", tr("Durch die Schlaufe fädeln"));
    loopTarget.hidden = true;
    loopTarget.addEventListener("click", () => this.threadLoop());
    this.loopTarget = loopTarget;
    grips.append(loopTarget);
    const down = (event: PointerEvent) => this.pointerDown(event);
    const move = (event: PointerEvent) => this.pointerMove(event);
    const up = (event: PointerEvent) => this.pointerUp(event);
    const cancel = (event: PointerEvent) => { if (this.drag?.id === event.pointerId) this.cancel(); };
    for (const surface of [grips, this.viewer.canvas, this.viewer.plan]) {
      this.listen(surface, "pointerdown", down as EventListener, true);
      this.listen(surface, "pointermove", move as EventListener);
      this.listen(surface, "pointerup", up as EventListener);
      for (const type of ["pointercancel", "lostpointercapture"]) this.listen(surface, type, cancel as EventListener);
    }
    this.listen(grips, "click", ((event: MouseEvent) => {
      const grip = (event.target as HTMLElement).closest<HTMLElement>("[data-grip]");
      if (grip && event.detail === 0) this.useGrip(Number(grip.dataset.grip));
    }) as EventListener);
    this.listen(document, "keydown", ((event: KeyboardEvent) => this.keyDown(event)) as EventListener);
    this.viewer.onProjection = (surface) => this.place(surface);
  }

  private listen(target: EventTarget, type: string, handler: EventListener, capture = false) {
    target.addEventListener(type, handler, capture);
    this.cleanup.push(() => target.removeEventListener(type, handler, capture));
  }

  dispose() {
    for (const undo of this.cleanup.splice(0)) undo();
    if (this.viewer.onProjection) this.viewer.onProjection = null;
    this.grips.replaceChildren();
  }

  private candidates(from: number, to: number) {
    const { pattern, placement, moves } = this.snapshot!;
    return crossingOptions(pattern, placement, from, to, maxMoves - moves.length);
  }

  private knotChoices(from: number | null = null) {
    const { placement, moves } = this.snapshot!;
    return knotOptions(placement, from, maxMoves - moves.length);
  }

  private name(index: number | null) {
    return index === null ? "" : endName(this.snapshot!.pattern, index);
  }

  private paintGrips() {
    if (!this.snapshot) return;
    for (const [index, node] of this.buttons.entries()) {
      node.setAttribute("aria-pressed", String(index === this.source));
      node.toggleAttribute("data-grabbed", this.drag?.from === index);
      node.toggleAttribute("data-target", index === this.target);
      const blocked = this.source !== null && this.source !== index && this.snapshot.pattern.type !== "reef" && !this.candidates(this.source, index).length;
      node.toggleAttribute("data-muted", blocked);
    }
    this.loopTarget.toggleAttribute("data-target", this.target === "loop");
  }

  /** Title, prompt and choices of the panel. */
  view(): WorkbenchView | null {
    const snapshot = this.snapshot;
    if (!snapshot) return null;
    const { pattern, placement, moves, future } = snapshot;
    const { source, target, choices, chosen, drag } = this;
    const knots = pattern.type === "reef";
    const ready = chosen >= 0;
    const full = moves.length >= maxMoves;
    const pulling = Boolean(drag?.moved);
    const title = pulling ? this.name(source) + (drag!.bend ? " biegen" : " ziehen") :
      ready ? (knots ? choices[chosen]!.label : this.name(source) + " an " + this.name(target === "loop" ? null : target) + " vorbeiführen") :
      knots ? (placement.pending ? "Offene Schlaufe" : "Eine Schlaufe legen") :
        source === null ? "Ein Schnurende greifen" : this.name(source) + " ist ausgewählt";
    const prompt = this.message ?? (pulling ? (target === null ? "Beim Loslassen bleibt die Schnur liegen. Mit V oder H änderst du die Tiefe." :
      "Lass am markierten Ziel los, um den Zug anzusehen.") :
      ready ? (choices[chosen]!.moves.length > 1 ?
        "Die Vorschau zeigt " + choices[chosen]!.moves.length + " Kreuzungen. Jede erscheint einzeln im Verlauf." :
        "Die transparente Spur zeigt den Zug. Übernimm ihn oder verwirf die Vorschau.") :
      full ? "Im Verlauf kannst du zu einem früheren Stand zurückgehen." :
      knots ? (placement.pending?.phase === 1 ? "Ziehe das freie Ende zur Schlaufe oder tippe die Schlaufe an." :
        placement.pending ? "Ziehe die durchgefädelte Hälfte fest." : "Tippe auf ein Ende oder wähle, auf welcher Seite du beginnen möchtest.") :
        source === null ? "Ziehe an einem Ende oder am losen Schnurabschnitt, um eine Biegung zu legen." :
          pattern.type === "round" ? "Wähle das gegenüberliegende Ende." : "Wähle das Ende, bis zu dem du deine Schnur führen willst.");
    const available = ready ? choices : knots ? this.knotChoices() : [];
    const all = [...moves, ...future];
    const labels = ["Start", ...all.map((move, i) => workbenchStepName(pattern, cordState(pattern, all.slice(0, i))!, move))];
    return {
      title, prompt,
      options: available.map(({ label }, index) => ({ label, pressed: ready ? chosen === index : null })),
      showConfirm: ready || source !== null,
      showApply: ready,
      timeline: labels.map((label, i) => ({ label, current: i === moves.length, future: i > moves.length })),
    };
  }

  private renderAction(message: string | null = null) {
    this.message = message;
    this.paintGrips();
    this.host.changed();
  }

  private clearSelection() {
    this.drag = null;
    this.source = this.target = null;
    this.choices = [];
    this.chosen = -1;
  }

  cancel(focus = false) {
    const grip = this.source === null ? null : this.buttons[this.source];
    this.clearSelection();
    this.viewer.releasePull(true);
    this.host.preview(null);
    this.renderAction();
    if (focus) grip?.focus({ preventScroll: true });
  }

  private select(index: number, focus = false) {
    this.chosen = index;
    this.host.preview(this.choices[index]!.moves, true);
    this.renderAction();
    if (focus) this.host.focus(this.choices.length > 1 ? `[data-choice="${index}"]` : "[data-bench-apply]");
  }

  /** A click on one of the choices below the stage. */
  choose(index: number) {
    if (!this.snapshot) return;
    if (this.chosen < 0) this.choices = this.knotChoices();
    if (this.choices[index]) this.select(index, true);
  }

  /** Takes over the proposal. */
  applyChoice() {
    const next = this.choices[this.chosen]?.moves;
    if (!next) return;
    const preferred = this.source;
    this.clearSelection();
    this.host.apply(next);
    this.buttons[typeof preferred === "number" ? preferred : 0]?.focus({ preventScroll: true });
  }

  private pointAt(index: number) {
    const rect = this.buttons[index]!.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  private targetAt(x: number, y: number, from: number | null): number | "loop" | null {
    if (this.snapshot!.pattern.type === "reef") {
      if (this.loopTarget.hidden) return null;
      const { x: lx, y: ly } = this.loopTarget.getBoundingClientRect();
      return Math.hypot(lx + this.loopTarget.offsetWidth / 2 - x, ly + this.loopTarget.offsetHeight / 2 - y) < 38 ? "loop" : null;
    }
    const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-grip]");
    if (hit && this.grips.contains(hit) && Number(hit.dataset.grip) !== from) return Number(hit.dataset.grip);
    let best: number | null = null, nearest = 28;
    for (let index = 0; index < this.buttons.length; index++) {
      if (index === from || this.buttons[index]!.hidden) continue;
      const point = this.pointAt(index), distance = Math.hypot(point.x - x, point.y - y);
      if (distance < nearest) { nearest = distance; best = index; }
    }
    return best;
  }

  private aim(from: number, to: number) {
    this.source = from;
    this.target = to;
    this.choices = this.candidates(from, to);
    if (this.choices.length) this.select(this.layer < 0 ? 1 : 0, true);
    else {
      this.target = null;
      this.renderAction(this.snapshot!.pattern.type === "round" ? "Dieses Ende liegt daneben. Wähle das gegenüberliegende." :
        "Für diese Strecke sind zu wenige Züge im Verlauf frei.");
    }
  }

  private useGrip(index: number) {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.moves.length >= maxMoves) return;
    if (this.chosen >= 0) this.cancel();
    if (snapshot.pattern.type === "reef") {
      if (snapshot.placement.pending?.phase === 1) {
        this.source = this.source === index ? null : index;
        this.renderAction();
        return;
      }
      if (snapshot.placement.pending) return;
      this.choices = this.knotChoices(index);
      if (this.choices.length) { this.source = index; this.select(0, true); }
    } else if (index === this.source) this.cancel(true);
    else if (this.source === null) { this.source = index; this.renderAction(); }
    else this.aim(this.source, index);
  }

  private threadLoop() {
    if (!this.snapshot) return;
    this.choices = this.knotChoices();
    if (!this.choices.length) return;
    this.target = "loop";
    this.select(0, true);
  }

  private pointerDown(event: PointerEvent) {
    const grip = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-grip]");
    if (!this.snapshot || event.target === this.loopTarget || !event.isPrimary || event.button !== 0 || grip?.disabled) return;
    const tip = grip ? Number(grip.dataset.grip) : this.viewer.pickEnd(event, 14);
    const bend = tip === undefined && !this.viewer.activeMovement ? this.viewer.pickBend(event, (index) => !this.buttons[index]?.disabled) : null;
    const from = tip ?? bend?.index;
    if (from === undefined || this.buttons[from]?.disabled) return;
    this.drag = { from, bend, id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    if (!grip) event.stopImmediatePropagation();
    try { ((grip ?? event.currentTarget) as HTMLElement).setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
  }

  private pointerMove(event: PointerEvent) {
    const drag = this.drag;
    if (drag?.id !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    const first = !drag.moved;
    const surface = this.viewer.canvas.hidden ? this.viewer.plan : this.viewer.canvas;
    if (first) {
      if (this.chosen >= 0) {
        this.choices = [];
        this.chosen = -1;
        this.host.preview(null);
      }
      if (!this.viewer.startPull(drag.from, surface, drag.x, drag.y, drag.bend)) return;
    }
    drag.moved = true;
    this.source = drag.from;
    const previous = this.target;
    this.updatePull(event.clientX, event.clientY, surface);
    if (first || previous !== this.target) this.renderAction();
    else this.paintGrips();
  }

  private updatePull(x: number, y: number, surface = this.viewer.pull?.surface) {
    const drag = this.drag!;
    drag.current = { x, y };
    const near = drag.bend || !this.snap ? null : this.targetAt(x, y, this.source);
    const possible = near === null ? [] : near === "loop" ? this.knotChoices() : this.candidates(this.source!, near);
    this.target = possible.length ? near : null;
    let snap: { x: number; y: number } | null | undefined;
    if (surface) {
      if (this.target === "loop") snap = this.viewer.projectCordPoint(surface, this.viewer.loop);
      else if (this.target !== null) snap = this.viewer.endPositions(surface, true).find((end) => end.index === this.target);
    }
    this.viewer.pullToward(x, y, snap && { x: snap.x, y: snap.y - 4 }, this.layer);
  }

  private pointerUp(event: PointerEvent) {
    const drag = this.drag;
    if (drag?.id !== event.pointerId) return;
    const { from, moved, bend } = drag;
    if (moved) this.updatePull(event.clientX, event.clientY);
    const drop = this.target;
    this.drag = null;
    if (!moved) {
      if (!bend) this.useGrip(from);
    } else if (drop === null) {
      const lay = this.viewer.finishPull();
      if (!lay || !this.host.apply([lay])) this.cancel();
    } else if (drop === "loop") {
      this.viewer.releasePull();
      this.threadLoop();
    } else {
      this.viewer.releasePull();
      this.aim(from, drop);
    }
  }

  /** Depth while pulling: 1 in front, -1 behind, 0 keeps the level. */
  setLayer(next: number) {
    this.layer = next;
    if (this.drag?.moved && this.drag.current) {
      this.updatePull(this.drag.current.x, this.drag.current.y);
      this.paintGrips();
    } else if (this.chosen >= 0 && this.choices.length === 2 && this.snapshot?.pattern.type !== "reef") this.select(this.layer < 0 ? 1 : 0);
    this.host.changed();
  }

  setSnap(value: boolean) {
    this.snap = value;
    this.host.changed();
  }

  private keyDown(event: KeyboardEvent) {
    if (!this.snapshot || event.defaultPrevented) return;
    if (event.key === "Escape" && (this.source !== null || this.chosen >= 0)) this.cancel(true);
    const target = event.target as HTMLElement | null;
    if (target?.closest?.("input:not([type=checkbox]),textarea,select,[contenteditable]")) return;
    const key = event.key.toLowerCase();
    if (!event.metaKey && !event.ctrlKey && !event.altKey && ["v", "h", "e"].includes(key)) {
      event.preventDefault();
      this.setLayer({ v: 1, h: -1, e: 0 }[key as "v" | "h" | "e"]);
      return;
    }
    if (!(event.metaKey || event.ctrlKey)) return;
    if (key === "z" || key === "y") {
      event.preventDefault();
      this.host.visit(this.snapshot.moves.length + (key === "y" || event.shiftKey ? 1 : -1));
    }
  }

  private place(surface: HTMLCanvasElement) {
    const snapshot = this.snapshot;
    if (!snapshot || !this.buttons.length || surface.hidden) return;
    const margin = surface.offsetLeft, width = surface.clientWidth;
    const loop = this.viewer.projectCordPoint(surface, this.viewer.loop);
    this.loopTarget.hidden = !loop || snapshot.placement.pending?.phase !== 1 || Boolean(this.viewer.activeMovement);
    if (loop && !this.loopTarget.hidden) {
      this.loopTarget.style.left = loop.x + margin + "px";
      this.loopTarget.style.top = loop.y + surface.offsetTop + "px";
    }
    const targets = this.viewer.endPositions(surface, true).map((item) => ({ ...item, x: item.x + margin, anchorX: item.x + margin }))
      .sort((a, b) => a.x - b.x || a.index - b.index);
    const separation = width < 480 ? 44 : 38;
    for (let i = 1; i < targets.length; i++) {
      const gap = targets[i]!.x - targets[i - 1]!.x;
      if (gap >= separation) continue;
      const shift = (separation - gap) / 2;
      for (let earlier = 0; earlier < i; earlier++) targets[earlier]!.x -= shift;
      targets[i]!.x += shift;
    }
    if (!targets.length) return;
    const shift = Math.max(0, 22 - targets[0]!.x) - Math.max(0, targets.at(-1)!.x - width + 22);
    const pulled = this.viewer.projectCordPoint(surface, this.viewer.pull?.tip);
    for (const point of targets) {
      const node = this.buttons[point.index];
      if (!node) continue;
      const active = this.viewer.pull?.index === point.index && !this.viewer.pull.bend && pulled;
      const anchorX = active ? pulled.x + margin : point.anchorX, anchorY = active ? pulled.y : point.y;
      const x = active ? Math.max(22, Math.min(width - 22, anchorX)) : point.x + shift;
      const y = Math.min(this.grips.clientHeight - 53, Math.max(55, anchorY + surface.offsetTop + 8));
      node.hidden = anchorY < -8 || anchorY > surface.clientHeight + 16;
      node.style.left = x + "px";
      node.style.top = y + "px";
      const dx = anchorX - x, dy = anchorY + surface.offsetTop - y;
      node.style.setProperty("--stem-length", Math.hypot(dx, dy) + "px");
      node.style.setProperty("--stem-angle", Math.atan2(dy, dx) + "rad");
    }
  }

  hide() {
    if (!this.snapshot) return;
    this.snapshot = null;
    this.clearSelection();
    this.viewer.releasePull();
    this.host.preview(null);
    this.buttons = [];
    this.grips.replaceChildren(this.loopTarget);
  }

  render(next: WorkbenchSnapshot) {
    this.snapshot = next;
    this.clearSelection();
    const { pattern, placement, moves, colors } = next;
    const knots = pattern.type === "reef";
    const pending = placement.pending;
    const working = pending?.phase === 1 ? pending.order![pending.side === "left" ? 1 : 0] : null;
    this.grips.toggleAttribute("data-knots", knots);
    const focused = this.buttons.findIndex((button) => button === document.activeElement);
    this.buttons = Array.from({ length: pattern.strands }, (_, index) => {
      const node = document.createElement("button");
      node.type = "button";
      node.textContent = tr(this.name(index));
      node.className = "fnx-cord-grip";
      node.dataset.grip = String(index);
      const cardinal = ["hinten", "rechts", "vorn", "links"][placement.order.indexOf(index)] ?? "";
      node.setAttribute("aria-label", `${tr(`Ende ${this.name(index)}`)}${pattern.type === "round" ? `, ${tr(cardinal)}` : ""}`);
      node.title = node.getAttribute("aria-label")!;
      node.style.setProperty("--cord-color", colors[bandIndex(pattern, index)] ?? "#888");
      node.disabled = moves.length >= maxMoves || (knots && Boolean(pending) && index !== working);
      return node;
    });
    this.grips.replaceChildren(this.loopTarget, ...this.buttons);
    if (focused >= 0) this.buttons[focused]?.focus({ preventScroll: true });
    this.place(this.viewer.canvas.hidden ? this.viewer.plan : this.viewer.canvas);
    this.renderAction();
  }
}
