import React from "react";
import { Button } from "@funkonext/ui/primitives";

export interface History {
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** The next change is a step of its own, however quickly it follows. */
  separate: () => void;
}

const HistoryContext = React.createContext<History | null>(null);
export const HistoryProvider = HistoryContext.Provider;
export const useHistoryControls = () => React.useContext(HistoryContext);

const MAX_STEPS = 60;
/** Changes that follow each other this quickly, such as typing a word, are undone together. */
const SAME_STEP_MS = 700;

/**
 * Remembers the earlier values of an editor. `value` is the current one, `apply` sets one without recording it.
 * `resetKey` names the document: another one starts with an empty history.
 */
export function useHistory<T>(value: T | null, apply: (value: T) => void, resetKey: string): History & { record: () => void } {
  const [past, setPast] = React.useState<T[]>([]);
  const [future, setFuture] = React.useState<T[]>([]);
  const last = React.useRef(0);
  const current = React.useRef(value);
  current.current = value;

  React.useEffect(() => {
    setPast([]);
    setFuture([]);
    last.current = 0;
  }, [resetKey]);

  const record = () => {
    const before = current.current;
    if (before === null) return;
    const now = Date.now();
    const sameStep = now - last.current < SAME_STEP_MS;
    last.current = now;
    setFuture([]);
    if (!sameStep) setPast((p) => [...p.slice(1 - MAX_STEPS), before]);
  };
  const step = (from: T[], setFrom: typeof setPast, setTo: typeof setPast) => {
    const target = from[from.length - 1];
    const now = current.current;
    if (target === undefined || now === null) return;
    last.current = 0;
    setFrom(from.slice(0, -1));
    setTo((l) => [...l, now]);
    apply(target);
  };
  return {
    record,
    undo: () => step(past, setPast, setFuture),
    redo: () => step(future, setFuture, setPast),
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    separate: () => { last.current = 0; },
  };
}

/** While a text is being typed, the browser's own undo is the one people expect. */
export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !["checkbox", "radio", "color", "range", "button", "file"].includes(target.type)));

/** Strg+Z, Strg+Y (or Strg+Umschalt+Z) and, if given, Strg+S. */
export function useHistoryShortcuts(history: History, save?: () => void) {
  const latest = React.useRef({ history, save });
  latest.current = { history, save };
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      if (key === "s" && latest.current.save) {
        e.preventDefault();
        latest.current.save();
        return;
      }
      if ((key !== "z" && key !== "y") || isTyping(e.target)) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) latest.current.history.redo();
      else latest.current.history.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

const Arrow = ({ forward = false }: { forward?: boolean }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={forward ? { transform: "scaleX(-1)" } : undefined}>
    <path d="M8 4 L3 9 L8 14 M3 9 H14 a6 6 0 0 1 0 12 H9" />
  </svg>
);

export function HistoryButtons({ history }: { history: History }) {
  return (
    <>
      <Button size="sm" disabled={!history.canUndo} aria-label="Rückgängig" title="Rückgängig (Strg+Z)" onClick={history.undo}><Arrow /></Button>
      <Button size="sm" disabled={!history.canRedo} aria-label="Wiederholen" title="Wiederholen (Strg+Y)" onClick={history.redo}><Arrow forward /></Button>
    </>
  );
}
