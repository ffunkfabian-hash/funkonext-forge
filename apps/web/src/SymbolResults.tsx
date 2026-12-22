import React from "react";
import { isTranslating, symbolLoops, type LibraryShape, type SymbolEntry } from "@funkonext/contracts";
import { Button } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

export type PickedShape = Pick<LibraryShape, "label" | "loops" | "ratio">;
const shapePath = (shape: PickedShape) => shape.loops.map((l) => `M${l.map(([x, y]) => `${(x * shape.ratio).toFixed(1)} ${100 - y}`).join("L")}Z`).join("");

export function ShapeButton<S extends PickedShape>({ shape, onPick }: { shape: S; onPick: (shape: S) => void }) {
  return (
    <button type="button" className="fnx-design-shape" title={shape.label} aria-label={shape.label} onClick={() => onPick(shape)}>
      <svg viewBox={shape.ratio >= 1 ? `0 ${50 - 50 * shape.ratio} ${100 * shape.ratio} ${100 * shape.ratio}` : `${50 * shape.ratio - 50} 0 100 100`} aria-hidden="true">
        <path d={shapePath(shape)} fill="currentColor" fillRule="evenodd" />
      </svg>
    </button>
  );
}

/** The ids carry the English name: "e-red-heart" is "Red heart". */
const symbolLabel = ({ id, label }: SymbolEntry) => {
  if (!isTranslating()) return label;
  const name = id.slice(2).replaceAll("-", " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
};

interface Found { key: string; total: number; shapes: Array<PickedShape & { id: string }> }

/** Drawings of the symbol library that fit the search, or one of its groups, page by page from the server. */
export function SymbolResults({ query, group, othersFound, onPick }: { query: string; group: string; othersFound: boolean; onPick: (shape: PickedShape) => void }) {
  const key = query ? `q=${encodeURIComponent(query)}` : `group=${encodeURIComponent(group)}`;
  const [found, setFound] = React.useState<Found | null>(null);
  const [pages, setPages] = React.useState({ key, count: 1 });
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const count = pages.key === key ? pages.count : 1;

  React.useEffect(() => {
    let gone = false;
    setFailed(false);
    const known = found?.key === key ? found.shapes : [];
    const timer = setTimeout(() => {
      apiRequest<{ total: number; items: SymbolEntry[] }>(`/public/symbols?${key}&offset=${known.length}`)
        .then(({ total, items }) => {
          if (!gone) setFound({ key, total, shapes: [...known, ...items.map((entry) => ({ id: entry.id, label: symbolLabel(entry), ratio: entry.ratio, loops: symbolLoops(entry.path) }))] });
        })
        .catch(() => { if (!gone) setFailed(true); });
    }, query && count === 1 ? 250 : 0);
    return () => { gone = true; clearTimeout(timer); };
  }, [key, count, attempt]);

  if (failed) return <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>Symbole nicht geladen. Noch einmal versuchen</Button>;
  if (!found) return <p className="fnx-design-note">Symbole werden geladen …</p>;
  if (found.shapes.length === 0) return othersFound ? null : <p className="fnx-design-note">Nichts gefunden.</p>;
  return (
    <>
      <div className="fnx-design-shapes">{found.shapes.map((s) => <ShapeButton key={s.id} shape={s} onPick={onPick} />)}</div>
      {found.shapes.length < found.total && (
        <Button size="sm" onClick={() => setPages({ key, count: count + 1 })}>Weitere zeigen ({found.total - found.shapes.length})</Button>
      )}
    </>
  );
}
