import React from "react";
import { LockedContext } from "./AccountGate.js";
import { TAG_EDGE_BOUNDS, normalizeTagEdges, resolveTagEdges, setTagEdges, tagEdgeLimit, tagEdgeRuns, type TagEdgeKind, type TagEdgeRun, type TagEdgeSide, textLocale } from "@funkonext/contracts";
import { Button, NumberField, ParameterField } from "@funkonext/ui/primitives";
import type { TagGeometry } from "./KeychainDesigner.js";
import { boundsOf, type Point } from "./design-model.js";

type Params = Record<string, any>;

const pathOf = (run: TagEdgeRun) => `M${run.points.map(([x, y]) => `${x},${-y}`).join("L")}${run.closed ? "Z" : ""}`;

/** Single edges of a tag with a radius or a chamfer of their own, chosen in a drawing of the outline. */
export function KeychainEdgeFields({ params, geometry, onChange }: { params: Params; geometry: TagGeometry; onChange: (next: Params) => void }) {
  // An answer without outlines, for example after an invalid value, keeps the last ones
  const last = React.useRef<Point[][]>([]);
  if (geometry?.metadata?.designOutline) last.current = geometry.metadata.designOutline;
  const outline = last.current;
  const runs = React.useMemo(() => tagEdgeRuns(outline), [outline]);
  const edges = React.useMemo(() => normalizeTagEdges(params.edges), [params.edges]);
  const locked = React.useContext(LockedContext);
  const [side, setSide] = React.useState<TagEdgeSide>("top");
  const [chosen, setChosen] = React.useState<ReadonlySet<number>>(new Set());
  const [focused, setFocused] = React.useState(0);
  const items = React.useRef<Array<SVGGElement | null>>([]);
  // The numbers belong to one outline. Another one starts without a choice
  const shape = runs.map((r) => r.at.join(",")).join(" ");
  const known = React.useRef(shape);
  if (known.current !== shape) {
    known.current = shape;
    if (chosen.size) setChosen(new Set());
  }

  const { treatments } = resolveTagEdges(runs, edges, side);
  const thickness = Number(params.thicknessMm) || 0;
  const picked = [...chosen].filter((i) => runs[i]);
  const first = picked.length ? treatments[picked[0]!] : null;
  const same = picked.every((i) => treatments[i]?.kind === first?.kind);
  const kind = same ? first?.kind ?? "none" : "mixed";
  const isWhole = (rim: TagEdgeRun["rim"]) => runs.every((r, i) => r.rim !== rim || chosen.has(i));
  const limit = Math.max(TAG_EDGE_BOUNDS.min, ...picked.map((i) => tagEdgeLimit(runs[i]!, thickness, isWhole(runs[i]!.rim))));
  const apply = (next: TagEdgeKind | "none", sizeMm: number) => onChange({ ...params, edges: setTagEdges(runs, edges, new Set(picked), side, next, sizeMm) });
  const toggle = (i: number) => setChosen((now) => {
    const next = new Set(now);
    if (!next.delete(i)) next.add(i);
    return next;
  });
  const choose = (wanted: (run: TagEdgeRun) => boolean) => setChosen(new Set(runs.flatMap((r, i) => (wanted(r) ? [i] : []))));
  const move = (e: React.KeyboardEvent, i: number) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      toggle(i);
    } else if (/^Arrow/.test(e.key)) {
      e.preventDefault();
      const to = (i + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1) + runs.length) % runs.length;
      setFocused(to);
      items.current[to]?.focus();
    }
  };

  const b = boundsOf(outline);
  const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
  const pad = Math.max(2, Math.max(w, h) * 0.04);
  const current = Math.min(focused, runs.length - 1);
  return (
    <details>
      <summary>Einzelne Kanten runden oder abschrägen{edges.length > 0 ? " (bearbeitet)" : ""}</summary>
      {runs.length === 0 ? <p style={{ margin: "10px 0 0", fontSize: 13.5 }}>{locked ? "Die Kanten zum Auswählen siehst du mit einem kostenlosen Konto." : "Die Kanten erscheinen, sobald das Modell berechnet ist."}</p> : (
        <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
          <ParameterField id="tag-edge-side" label="Seite">
            <select id="tag-edge-side" className="fnx-select" value={side} onChange={(e) => setSide(e.target.value as TagEdgeSide)}>
              <option value="top">Vorderseite</option>
              <option value="bottom">Rückseite (Druckbett)</option>
            </select>
          </ParameterField>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Button size="sm" onClick={() => choose(() => true)}>Alle Kanten</Button>
            <Button size="sm" onClick={() => choose((r) => r.rim === "outer")}>Außenrand</Button>
            {runs.some((r) => r.rim === "holes") && <Button size="sm" onClick={() => choose((r) => r.rim === "holes")}>Öffnungen</Button>}
            <Button size="sm" disabled={!picked.length} onClick={() => setChosen(new Set())}>Auswahl aufheben</Button>
          </div>
          <svg className="fnx-tag-edges" role="group" aria-label="Kanten des Anhängers, mit den Pfeiltasten wechseln" viewBox={`${b.x0 - pad} ${-b.y1 - pad} ${w + 2 * pad} ${h + 2 * pad}`}>
            {runs.map((run, i) => {
              const t = treatments[i];
              return (
                <g
                  key={i} ref={(el) => { items.current[i] = el; }} role="checkbox" aria-checked={chosen.has(i)} tabIndex={i === current ? 0 : -1}
                  aria-label={`${run.label}, ${run.lengthMm.toLocaleString(textLocale(), { maximumFractionDigits: 1 })} mm${t ? `, ${t.kind === "round" ? "gerundet" : "abgeschrägt"}` : ""}`}
                  data-treated={Boolean(t)} onClick={() => { toggle(i); setFocused(i); }} onKeyDown={(e) => move(e, i)}
                >
                  <title>{run.label}</title>
                  <path className="fnx-tag-edge-hit" d={pathOf(run)} />
                  <path d={pathOf(run)} />
                </g>
              );
            })}
          </svg>
          <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--fnx-text-muted)" }}>
            {picked.length ? `${picked.length} von ${runs.length} Kanten ausgewählt` : "Tippe in der Zeichnung auf die Kanten, die du ändern möchtest."}
          </p>
          {picked.length > 0 && (
            <div className="fnx-grid fnx-grid-2">
              <ParameterField id="tag-edge-kind" label="Form der Kante" hint="Kommt zu den Kanten des ganzen Anhängers dazu.">
                <select id="tag-edge-kind" className="fnx-select" value={kind} onChange={(e) => apply(e.target.value as TagEdgeKind | "none", first?.sizeMm ?? Math.min(1, limit))}>
                  {kind === "mixed" && <option value="mixed" disabled>Verschieden</option>}
                  <option value="none">Unverändert</option>
                  <option value="round">Radius</option>
                  <option value="chamfer">Fase</option>
                </select>
              </ParameterField>
              {(kind === "round" || kind === "chamfer") && (
                <ParameterField id="tag-edge-size" label={kind === "round" ? "Radius" : "Breite der Fase"} hint={kind === "round" && side === "bottom" ? "Am Druckbett wird eine Fase sauberer als ein Radius." : undefined}>
                  <NumberField id="tag-edge-size" min={TAG_EDGE_BOUNDS.min} max={limit} step={TAG_EDGE_BOUNDS.step} unit="mm" value={Math.min(limit, first!.sizeMm)} onValue={(v) => apply(kind, v)} />
                </ParameterField>
              )}
            </div>
          )}
          {edges.length > 0 && <div><Button size="sm" onClick={() => onChange({ ...params, edges: [] })}>Alle Kanten zurücksetzen</Button></div>}
        </div>
      )}
    </details>
  );
}
