import {
  availablePatterns, cordBudget, cordScene, cordState, defaultColors, endName, freePatterns, lessonText, maxMoves, patterns, preparationSteps,
  readOpening, sideName, usesHalfKnots, type CordBudget, type CordOpening,
} from "./patterns.js";
import { cordMovement, type CordMovement } from "./motion.js";
import { CordViewer, type MovementStatus, type ViewDirection } from "./viewer.js";
import { CordWorkbench } from "./workbench.js";
import {
  allowedColor, defaultMaterial, maxSaved, normalizePatternName, parseSavedPatterns, presets, readMaterial, recipeText,
  serializeSavedPatterns, storageKey, type MaterialFields, type SavedCordPattern,
} from "./workshop.js";
import type { CordMove, CordPattern, CordScene, CordState } from "./types.js";

/**
 * State and actions of the workshop page, taken over from `cord-app.js` of Keychain Forge 1.23. React draws the page
 * from it and calls the actions; the store drives the 3D view and the workbench and says when something changed.
 */

export type WorkshopMode = "learn" | "practice" | "free";
export type CatalogFilter = "all" | "two" | "knots";

/** Checks a text the user typed; resolves to the reason when it may not be used. */
export type TextCheck = (text: string) => Promise<string | null>;

export interface WorkshopEnvironment {
  query: URLSearchParams;
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  checkText: TextCheck;
  download: (fileName: string, text: string) => void;
}

interface Draft {
  moves: CordMove[];
  future: CordMove[];
  draftName: string;
  compact: number;
  sampleLength: string;
  sampleCord: string;
}

export class WorkshopStore {
  selection: string = "cobra";
  freeSelection: string = "freeFlat";
  mode: WorkshopMode;
  step = 0;
  moves: CordMove[] = [];
  future: CordMove[] = [];
  colors = [...defaultColors];
  chosenPair = 0;
  selectedStrand: number | null = null;
  draftName = "";
  titleInput = "";
  view: "3d" | "2d" = "3d";
  playing = false;
  compact = 0;
  speed = 1;
  filter: CatalogFilter = "all";
  material: MaterialFields = { ...defaultMaterial };
  budget: CordBudget | null = null;
  saved: SavedCordPattern[];
  message: string | null = null;
  /** A hint that replaces the description of the practice board until the next move. */
  practiceNote: string | null = null;
  motionStatus: MovementStatus = "idle";
  benchMaterialOpen = true;
  busy = false;
  readonly opening: CordOpening | null;
  viewer: CordViewer | null = null;
  workbench: CordWorkbench | null = null;
  /** Bumped on every change, for React. */
  version = 0;
  /** CSS selectors, tried in turn, of the element to focus after the next drawing. */
  focusRequest: string[] | null = null;

  private readonly env: WorkshopEnvironment;
  private readonly listeners = new Set<() => void>();
  private readonly drafts = new Map<string, Draft>();
  private displayedScene: CordScene | null = null;
  private playTimer: ReturnType<typeof setTimeout> | undefined;
  private messageTimer: ReturnType<typeof setTimeout> | undefined;
  private tensionFrame = 0;
  /** Whether the free board was shown last; switching between boards opens or closes the calculator. */
  private boardFree = false;
  private readonly detach: Array<() => void> = [];

  constructor(env: WorkshopEnvironment) {
    this.env = env;
    this.mode = env.query.get("modus") === "frei" ? "free" : "learn";
    this.opening = readOpening(env.query);
    this.saved = parseSavedPatterns(this.readStorage());
    this.updateMaterial();
  }

  // ---- subscription -------------------------------------------------------------------------------------------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = () => this.version;

  private emit() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  requestFocus(...selectors: string[]) {
    this.focusRequest = selectors;
    this.emit();
  }

  // ---- derived values -----------------------------------------------------------------------------------------

  activeId() {
    return this.mode === "free" ? this.freeSelection : this.selection;
  }

  pattern(): CordPattern {
    return availablePatterns[this.activeId()]!;
  }

  intro() {
    return preparationSteps(this.pattern());
  }

  lastStep() {
    return this.pattern().recipe.length + this.intro().length - 1;
  }

  lessonMoves(value: number) {
    return this.pattern().recipe.slice(0, Math.max(0, value - this.intro().length + 1));
  }

  activeMoves() {
    return this.mode === "learn" ? this.lessonMoves(this.step) : this.moves;
  }

  state(): CordState {
    return cordState(this.pattern(), this.activeMoves()) ?? cordState(this.pattern(), [])!;
  }

  webgl() {
    return Boolean(this.viewer?.renderer);
  }

  ringFocused() {
    return Boolean(this.viewer?.ringFocused);
  }

  focusAvailable() {
    const pattern = this.pattern();
    return this.view === "3d" && (pattern.type === "knots" || Boolean(pattern.folded));
  }

  /** Can the current free or practice state be saved or written to a sheet? */
  incomplete(placement = this.state()) {
    return (!placement.rows.length && !Object.keys(placement.laid).length) || Boolean(placement.pending);
  }

  lesson() {
    const current = this.pattern(), placement = this.state(), intro = this.intro();
    const entry = intro[this.step];
    let [title, description] = entry ? [entry[0], entry[1]] : lessonText(current, placement);
    if (this.step === intro.length - 1) description += " " + current.description;
    const max = this.lastStep();
    const counter = this.step ? "Schritt " + this.step + " von " + max : "Vorbereitung · " + max + " Schritte";
    return { title, description, counter, max };
  }

  // ---- storage ------------------------------------------------------------------------------------------------

  private readStorage() {
    try {
      return this.env.storage?.getItem(storageKey) ?? null;
    } catch {
      return null;
    }
  }

  private saveList(next: SavedCordPattern[]) {
    try {
      if (!this.env.storage) throw new Error("no storage");
      this.env.storage.setItem(storageKey, serializeSavedPatterns(next));
      this.saved = next;
      this.emit();
      return true;
    } catch {
      this.notify("Der lokale Speicher ist nicht verfügbar.");
      return false;
    }
  }

  notify(message: string) {
    clearTimeout(this.messageTimer);
    this.message = message;
    this.messageTimer = setTimeout(() => {
      this.message = null;
      this.emit();
    }, 5000);
    this.emit();
  }

  // ---- viewer -------------------------------------------------------------------------------------------------

  /** Connects the canvases and the grips container; returns the function that undoes it. */
  attach(canvas: HTMLCanvasElement, plan: HTMLCanvasElement, grips: HTMLElement) {
    const viewer = new CordViewer(canvas, plan, () => this.setView("2d"));
    viewer.onMovementStatus = (status) => {
      if (status === this.motionStatus) return;
      this.motionStatus = status;
      this.emit();
    };
    this.viewer = viewer;
    this.workbench = new CordWorkbench({
      viewer,
      preview: (proposed, frame) => {
        const placement = proposed && cordState(this.pattern(), [...this.moves, ...proposed]);
        viewer.setPreview(placement ? cordScene(this.pattern(), placement, { compact: this.compact }) : null, frame);
      },
      apply: (proposed) => {
        const next = [...this.moves, ...proposed];
        if (this.mode !== "free" || next.length > maxMoves || !cordState(this.pattern(), next)) return false;
        const laying = proposed[0]!.kind === "lay";
        const animate = !laying && !this.displayedScene?.freeShape;
        this.future = [];
        this.moves = next;
        this.renderScene(animate, null, proposed.length, laying);
        return true;
      },
      visit: (position) => this.visit(position),
      changed: () => this.emit(),
      focus: (selector) => this.requestFocus(selector),
    }, grips);
    for (const surface of [canvas, plan]) this.bindCanvasInput(surface);
    this.renderMode();
    return () => {
      this.endPlayback();
      clearTimeout(this.messageTimer);
      cancelAnimationFrame(this.tensionFrame);
      for (const undo of this.detach.splice(0)) undo();
      this.workbench?.dispose();
      this.workbench = null;
      viewer.dispose();
      this.viewer = null;
      this.displayedScene = null;
    };
  }

  /** In the practice board a tap on a cord end chooses it. */
  private bindCanvasInput(canvas: HTMLCanvasElement) {
    let start: { id: number; x: number; y: number } | null = null;
    const down = (event: PointerEvent) => {
      if (this.mode === "practice" && event.isPrimary && event.button === 0) start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent) => {
      if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 7) start = null;
    };
    const up = (event: PointerEvent) => {
      if (start?.id === event.pointerId && this.mode === "practice") this.chooseEnd(this.viewer?.pickEnd(event));
      start = null;
    };
    const cancel = () => { start = null; };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", cancel);
    this.detach.push(() => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", cancel);
    });
  }

  setView(next: "3d" | "2d") {
    const viewer = this.viewer;
    this.view = next === "3d" && viewer?.renderer ? "3d" : "2d";
    if (viewer) {
      // React shows the canvases on its next drawing; the viewer needs to know now which one is visible
      viewer.canvas.hidden = this.view !== "3d";
      viewer.plan.hidden = this.view !== "2d";
      viewer.draw();
      viewer.drawPlan();
    }
    this.emit();
  }

  sceneHint() {
    if (this.mode === "free") return this.pattern().type === "reef" ? "Bändel antippen und Schlaufe legen" : "Schnurenden ziehen oder antippen";
    if (this.view === "3d") return this.mode === "learn" ? "Ziehen zum Drehen · Scrollen zum Zoomen" : "Strangenden antippen · Ziehen zum Drehen";
    return this.mode === "learn" ? "Draufsicht · Kreuzungen zeigen Vorder- und Rückseite" : "Draufsicht · Strangenden antippen";
  }

  look(direction: ViewDirection) {
    this.setView("3d");
    this.viewer?.look(direction);
  }

  toggleRingFocus() {
    this.viewer?.focusRing(!this.viewer.ringFocused);
    this.emit();
  }

  resetView() {
    this.viewer?.focusRing(false);
    this.viewer?.fit();
    this.emit();
  }

  // ---- scene --------------------------------------------------------------------------------------------------

  private renderScene(animate = false, previousCompact: number | null = null, batch = 1, keepFrame = false) {
    const viewer = this.viewer;
    const current = this.pattern(), placement = this.state();
    const options = this.mode === "learn" ? { attachment: this.step, compact: this.compact } : { compact: this.compact };
    const scene = cordScene(current, placement, options);
    if (viewer) {
      const compact = this.compact;
      let movement: CordMovement | null = previousCompact !== null ?
        (t) => cordScene(current, placement, { ...options, compact: previousCompact + (compact - previousCompact) * (t * t * (3 - 2 * t)) }).cords :
        animate && batch === 1 ? cordMovement(this.displayedScene, scene) : null;
      if (animate && batch > 1) {
        let before = this.displayedScene;
        const animations = Array.from({ length: batch }, (_, i) => {
          const after = i === batch - 1 ? scene : cordScene(current, cordState(current, this.moves.slice(0, this.moves.length - batch + i + 1))!, options);
          const animation = cordMovement(before, after);
          before = after;
          return animation;
        });
        movement = animations.every(Boolean) ? (t) => {
          const progress = t * batch, index = Math.min(batch - 1, Math.floor(progress));
          return animations[index]!(progress - index);
        } : null;
      }
      this.displayedScene = scene;
      viewer.setScene(scene, this.colors, { movement, keepFrame, rate: this.speed, done: () => this.scheduleNext(Boolean(movement)) });
      if (animate && !movement) viewer.follow();
      if (this.mode === "free") {
        this.workbench?.render({ pattern: current, placement, moves: this.moves, future: this.future, compact: this.compact, colors: this.colors });
      }
    }
    this.practiceNote = null;
    this.emit();
  }

  private rememberDraft() {
    this.drafts.set(this.activeId(), {
      moves: this.moves, future: this.future, draftName: this.draftName, compact: this.compact,
      sampleLength: this.material.sampleLength, sampleCord: this.material.sampleCord,
    });
  }

  selectPattern(id: string, { loaded = null }: { loaded?: SavedCordPattern | null } = {}) {
    if (!Object.hasOwn(availablePatterns, id)) return;
    this.endPlayback();
    this.rememberDraft();
    if (Object.hasOwn(freePatterns, id)) { this.freeSelection = id; this.mode = "free"; }
    else { this.selection = id; if (this.mode === "free" || loaded) this.mode = "practice"; }
    this.restoreDraft(id, loaded);
    this.renderMode();
  }

  private restoreDraft(id: string, loaded: SavedCordPattern | null = null) {
    cancelAnimationFrame(this.tensionFrame);
    this.step = 0;
    this.chosenPair = 0;
    this.selectedStrand = null;
    const draft = this.drafts.get(id);
    const savedTension = (loaded || draft)?.compact;
    this.compact = Number.isFinite(savedTension) ? Math.min(1, Math.max(0, savedTension!)) : 0;
    this.moves = [...(loaded?.moves || draft?.moves || [])];
    this.future = loaded ? [] : [...(draft?.future || [])];
    if (loaded) this.colors = defaultColors.map((fallback, index) => loaded.colors[index] ?? fallback);
    this.draftName = loaded?.name || draft?.draftName || "";
    this.titleInput = this.draftName;
    this.material = { ...this.material, sampleLength: draft?.sampleLength || "", sampleCord: draft?.sampleCord || "" };
  }

  setMode(next: WorkshopMode) {
    if (next === this.mode) return;
    this.endPlayback();
    const switchBoard = (this.mode === "free") !== (next === "free");
    if (switchBoard) this.rememberDraft();
    this.mode = next;
    if (switchBoard) this.restoreDraft(this.activeId());
    this.selectedStrand = null;
    this.renderMode();
  }

  private renderMode() {
    const free = this.mode === "free";
    if (!free) this.workbench?.hide();
    if (free !== this.boardFree) {
      this.benchMaterialOpen = !free;
      this.boardFree = free;
    }
    this.updateMaterial();
    this.setView(this.view);
    if (free && this.view === "3d") this.viewer?.look(this.pattern().type === "round" ? "round" : "front");
    this.renderScene();
  }

  /** Free mode closes the calculator, the other modes open it, as in the original. */
  setBenchMaterialOpen(open: boolean) {
    this.benchMaterialOpen = open;
    this.emit();
  }

  setFilter(filter: CatalogFilter) {
    this.filter = filter;
    this.emit();
  }

  patternHidden(id: string) {
    const entry = availablePatterns[id]!;
    const knot = usesHalfKnots(entry) || entry.type === "overhand";
    return this.filter === "knots" ? !knot : this.filter === "two" ? !entry.folded && !knot : false;
  }

  toggleTension() {
    this.endPlayback();
    const previous = this.compact;
    this.compact = this.compact ? 0 : 1;
    this.renderScene(false, previous);
  }

  /** The slider of the workbench; while it moves, at most one drawing per frame. */
  setTension(value: number, finished: boolean) {
    cancelAnimationFrame(this.tensionFrame);
    if (this.mode !== "free" || !Number.isFinite(value)) return;
    this.compact = Math.min(1, Math.max(0, value));
    const show = () => {
      if (this.mode === "free") this.renderScene();
    };
    if (finished) show();
    else {
      this.emit();
      this.tensionFrame = requestAnimationFrame(show);
    }
  }

  setColor(index: number, value: string) {
    if (!allowedColor(value) || !Number.isInteger(index) || index < 0 || index >= this.colors.length) return;
    this.colors = this.colors.map((color, i) => (i === index ? value : color));
    this.renderScene();
  }

  // ---- lesson -------------------------------------------------------------------------------------------------

  showStep(value: number, animate = true) {
    const next = Math.min(this.lastStep(), Math.max(0, value));
    const forward = animate && next === this.step + 1;
    this.step = next;
    this.renderScene(forward);
  }

  previousStep() {
    this.endPlayback();
    this.showStep(this.step - 1);
  }

  nextStep() {
    this.endPlayback();
    this.showStep(this.step + 1);
  }

  setStep(value: number) {
    this.endPlayback();
    this.showStep(value);
  }

  endPlayback() {
    clearTimeout(this.playTimer);
    this.playTimer = undefined;
    const changed = this.playing;
    this.playing = false;
    this.viewer?.pause();
    if (changed) this.emit();
  }

  private scheduleNext(moved: boolean) {
    if (!this.playing) return;
    if (this.step >= this.lastStep()) { this.endPlayback(); return; }
    clearTimeout(this.playTimer);
    this.playTimer = setTimeout(() => this.showStep(this.step + 1), (moved ? 800 : 1950) / this.speed);
  }

  play() {
    if (this.playing) { this.endPlayback(); return; }
    if (this.step >= this.lastStep() && !this.viewer?.activeMovement) this.showStep(0, false);
    this.playing = true;
    this.emit();
    if (!this.viewer?.resume()) this.showStep(this.step + 1);
  }

  setSpeed(value: number) {
    if (![0.5, 1, 1.5, 2].includes(value)) return;
    this.speed = value;
    if (this.viewer) this.viewer.rate = value;
    if (this.playing && !this.viewer?.activeMovement) this.scheduleNext(Boolean(this.viewer?.moveRecord));
    this.emit();
  }

  /** Shows the last move once more, or the way of the working end. */
  replayStep() {
    this.endPlayback();
    const viewer = this.viewer;
    if (!viewer || viewer.replay()) return;
    const learning = this.mode === "learn";
    if ((learning ? this.step > 0 : this.moves.length > 0) && this.displayedScene) {
      const previousMoves = learning ? this.lessonMoves(this.step - 1) : this.moves.slice(0, -1);
      const options = learning ? { attachment: this.step - 1, compact: this.compact } : { compact: this.compact };
      const previous = cordScene(this.pattern(), cordState(this.pattern(), previousMoves)!, options);
      const movement = cordMovement(previous, this.displayedScene);
      if (movement) {
        viewer.setScene(this.displayedScene, this.colors, { movement, rate: this.speed });
        return;
      }
    }
    viewer.follow();
  }

  // ---- practice board -----------------------------------------------------------------------------------------

  /** Practice board: title, description, counter and which moves are offered. */
  practice() {
    const current = this.pattern(), placement = this.state();
    const { pending, rows } = placement;
    const overhand = current.type === "overhand", round = current.type === "round", halves = usesHalfKnots(current);
    const complete = (overhand && rows.length > 0) || (current === patterns.reef && rows.length === 2);
    const limited = this.moves.length >= maxMoves || complete;
    const title = pending?.phase === 1 ? (overhand ? "Beide Enden durch die Schlaufe führen" : "Gegenstrang durch die Schlaufe führen") :
      pending ? "Beide Enden festziehen" : halves ? "Startseite wählen" : overhand ? "Beide Bändel zusammenführen" : "Stränge kreuzen";
    const description = complete ? (overhand ? "Der Stopperknoten ist festgezogen." : "Beide Hälften sind festgezogen.") +
      " Du kannst einen Zug zurücknehmen oder neu beginnen." :
      limited ? "Das Übungsbrett ist voll. Speichere das Muster oder nimm einen Zug zurück." :
      pending?.phase === 1 ? (overhand ? "Führe beide Enden gemeinsam durch ihre Schlaufe." : "Führe das freie Ende um die Kreuzung durch die offene Schlaufe.") :
      pending ? "Fixiere die Hälfte mit einem gleichmäßigen Zug an beiden Arbeitsenden." :
      halves ? "Wähle eine Startseite und lege deine nächste Schlaufe links oder rechts." :
      round ? "Tausche ein gegenüberliegendes Paar. Die Griffe zeigen ihre Position am Geflecht." :
      overhand ? "Halte die Bändel als Paar und lege eine gemeinsame Schlaufe." :
      "Tippe zuerst den Strang für vorne an und dann einen Nachbarstrang. Du kannst das Paar auch unten auswählen.";
    const count = overhand ? (complete ? "1 festgezogener Knoten" : "0 Knoten") :
      halves ? (rows.length === 1 ? "1 festgezogene Hälfte" : rows.length + " festgezogene Hälften") :
      (rows.length === 1 ? "1 Kreuzung" : rows.length + " Kreuzungen");
    let actions: Array<[string, string]> = [];
    let pairs = false;
    if (!limited) {
      if (overhand) actions = [pending?.phase === 1 ? ["Beide Enden durchziehen", "overhand-thread"] : pending ? ["Festziehen", "overhand-tighten"] : ["Schlaufe legen", "overhand-loop"]];
      else if (pending) actions = [pending.phase === 1 ? ["Durchfädeln", "thread"] : ["Festziehen", "tighten"]];
      else if (halves) actions = [["Links beginnen", "fold-left"], ["Rechts beginnen", "fold-right"]];
      else if (round) actions = [["Links und rechts tauschen", "axis-side"], ["Vorn und hinten tauschen", "axis-depth"]];
      else {
        pairs = true;
        actions = [["Linker Strang oben", "cross-left"], ["Rechter Strang oben", "cross-right"]];
      }
    }
    return {
      title, description: this.practiceNote ?? description, count, limited, actions, pairs, round, overhand,
      endsDisabled: limited || Boolean(pending) || overhand,
    };
  }

  runMove(action: string) {
    if (this.moves.length >= maxMoves) return;
    const [kind, side] = action.split("-");
    let move = { kind: action } as CordMove;
    if (kind === "cross") move = { kind, pair: this.chosenPair, top: side as "left" | "right" };
    else if (kind === "fold") move = { kind, side: side as "left" | "right" };
    else if (kind === "axis") move = { kind, axis: side as "side" | "depth" };
    const next = [...this.moves, move];
    if (!cordState(this.pattern(), next)) return;
    this.moves = next;
    this.selectedStrand = null;
    this.renderScene(true);
    this.requestFocus(`[data-move="${action}"]`, ".fnx-cord-choices button", "[data-undo-move]");
  }

  setChosenPair(pair: number) {
    this.chosenPair = pair;
    this.emit();
  }

  chooseEnd(index: number | undefined) {
    if (this.mode === "learn" || this.moves.length >= maxMoves || index === undefined || this.pattern().type === "overhand") return;
    const current = this.pattern();
    const { order, pending, rows } = this.state();
    if (pending || (current === patterns.reef && rows.length === 2)) return;
    const lane = order.indexOf(index);
    if (lane < 0) return;
    if (usesHalfKnots(current)) {
      this.runMove("fold-" + (lane === 0 ? "left" : "right"));
      return;
    }
    if (this.selectedStrand === null || this.selectedStrand === index) {
      this.selectedStrand = this.selectedStrand === index ? null : index;
      this.practiceNote = this.selectedStrand !== null ? (current.type === "round" ?
        "Wähle zu " + endName(current, index) + " das gegenüberliegende Ende." :
        "Wähle für " + endName(current, index) + " einen Nachbarstrang.") : null;
      this.emit();
      return;
    }
    this.crossEnds(this.selectedStrand, index);
  }

  private crossEnds(from: number, to: number) {
    const current = this.pattern(), { order } = this.state();
    const first = order.indexOf(from), second = order.indexOf(to);
    if (first < 0 || second < 0 || first === second) return;
    if (current.type === "round") {
      if (Math.abs(first - second) !== 2) {
        this.practiceNote = "Wähle zwei gegenüberliegende Positionen.";
        this.emit();
        return;
      }
      this.runMove("axis-" + (first % 2 ? "side" : "depth"));
      return;
    }
    if (Math.abs(first - second) !== 1) {
      this.practiceNote = "Wähle einen direkten Nachbarn von " + endName(current, from) + ".";
      this.emit();
      return;
    }
    this.chosenPair = Math.min(first, second);
    this.runMove("cross-" + (first < second ? "left" : "right"));
  }

  showHint() {
    const current = this.pattern(), placement = this.state(), { rows, pending, order } = placement;
    const recipe = current.recipe;
    if (current.type === "overhand") {
      const history = cordState(current, recipe.slice(0, Math.min(this.moves.length + 1, recipe.length)))!;
      this.practiceNote = lessonText(current, history)[1];
    } else if (current.type === "round") {
      const target = recipe[rows.length % recipe.length]!;
      this.practiceNote = target.kind === "axis" && target.axis === "side" ? "Die Vorlage tauscht links und rechts." : "Die Vorlage tauscht vorn und hinten.";
    } else if (pending) {
      this.practiceNote = pending.phase === 1 ?
        (current.type === "reef" ? "Führe das freie Arbeitsende um die Kreuzung und durch die Schlaufe." : "Führe das freie Arbeitsende hinter dem Kern durch die Schlaufe.") :
        "Ziehe beide Enden an.";
    } else if (usesHalfKnots(current)) {
      const target = recipe[(rows.length * 3) % recipe.length]!;
      this.practiceNote = "In der Vorlage beginnt die nächste Hälfte " + sideName(target.kind === "fold" ? target.side : undefined) + ".";
    } else {
      const target = recipe[rows.length % recipe.length]!;
      if (target.kind === "cross") {
        const from = order[target.pair]!, to = order[target.pair + 1]!;
        this.practiceNote = "Kreuze wie in der Vorlage " + endName(current, from) + " und " + endName(current, to) + ". " +
          endName(current, target.top === "left" ? from : to) + " liegt vorne.";
        this.chosenPair = target.pair;
      }
    }
    this.emit();
  }

  undoMove() {
    this.moves = this.moves.slice(0, -1);
    this.selectedStrand = null;
    this.renderScene();
  }

  clearMoves() {
    this.moves = [];
    this.selectedStrand = null;
    this.draftName = "";
    this.titleInput = "";
    this.renderScene();
  }

  // ---- free workbench -----------------------------------------------------------------------------------------

  /** Goes to an earlier or later state of the history. */
  visit(position: number) {
    if (this.mode !== "free") return;
    const all = [...this.moves, ...this.future];
    if (position < 0 || position > all.length) return;
    const onlyLaying = all.slice(Math.min(position, this.moves.length), Math.max(position, this.moves.length))
      .every((move) => move.kind === "lay");
    this.moves = all.slice(0, position);
    this.future = all.slice(position);
    this.renderScene(false, null, 1, onlyLaying);
  }

  // ---- calculator ---------------------------------------------------------------------------------------------

  setMaterialField(name: keyof MaterialFields, value: string) {
    const next = { ...this.material, [name]: value };
    if (name === "preset" && presets[value]) next.weaveLength = String(presets[value]);
    if (name === "weaveLength") next.preset = "custom";
    this.material = next;
    this.updateMaterial();
    this.emit();
  }

  private updateMaterial() {
    const { data, valid } = readMaterial(this.material);
    this.budget = valid ? cordBudget(this.pattern(), data) : null;
  }

  materialValues() {
    return readMaterial(this.material).data;
  }

  // ---- saving and the sheet -----------------------------------------------------------------------------------

  setTitleInput(value: string) {
    this.titleInput = value.slice(0, 56);
    this.emit();
  }

  saveDisabled() {
    if (this.mode === "learn") return true;
    if (this.mode === "free") return this.incomplete();
    const placement = this.state();
    return !placement.rows.length || Boolean(placement.pending);
  }

  async savePattern() {
    if (this.saveDisabled() || this.busy) return;
    const name = normalizePatternName(this.titleInput);
    if (!name) return;
    if (this.saved.length >= maxSaved) { this.notify("Entferne ein gespeichertes Muster, um Platz zu schaffen."); return; }
    const entry: SavedCordPattern = { name, selection: this.activeId(), compact: this.compact, moves: [...this.moves], colors: [...this.colors] };
    this.busy = true;
    this.emit();
    let problem: string | null;
    try {
      problem = await this.env.checkText(name);
    } finally {
      this.busy = false;
    }
    if (problem) { this.notify(problem); return; }
    if (this.saveList([...this.saved, entry])) {
      if (this.activeId() === entry.selection) this.draftName = name;
      this.notify("Muster in diesem Browser gespeichert.");
    }
  }

  removeSaved(index: number) {
    this.saveList(this.saved.filter((_, i) => i !== index));
  }

  loadSaved(index: number) {
    const item = this.saved[index];
    if (item) this.selectPattern(item.selection, { loaded: item });
  }

  downloadDisabled() {
    if (!this.budget) return true;
    return this.mode === "free" && this.incomplete();
  }

  async downloadRecipe() {
    const budget = this.budget;
    if (!budget || this.busy) return;
    const current = this.pattern();
    const learn = this.mode === "learn";
    if (!learn && (!this.moves.length || this.state().pending)) {
      this.notify("Ziehe mindestens eine Hälfte fest oder setze eine vollständige Kreuzung.");
      return;
    }
    const input = {
      pattern: current, learn, free: this.mode === "free", moves: [...this.moves], draftName: this.draftName,
      values: this.materialValues(), budget, colors: [...this.colors],
    };
    if (!learn && input.draftName) {
      this.busy = true;
      this.emit();
      let problem: string | null;
      try {
        problem = await this.env.checkText(input.draftName);
      } finally {
        this.busy = false;
        this.emit();
      }
      if (problem) { this.notify(problem); return; }
    }
    const { fileName, text } = recipeText(input);
    this.env.download(fileName, text);
  }
}

export { patterns, freePatterns, maxMoves, endName };
export type { CordMove };
