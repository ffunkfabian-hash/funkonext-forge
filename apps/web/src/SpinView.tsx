import React from "react";
import { Button } from "@funkonext/ui/primitives";
import { SPIN_COLUMNS, SPIN_FRAMES, SPIN_STRIPS } from "@funkonext/contracts";

const FRAME_MS = 130;
const wrap = (frame: number) => ((frame % SPIN_FRAMES) + SPIN_FRAMES) % SPIN_FRAMES;

/**
 * A model to look at from all sides, for visitors without an account. These are pictures drawn by the server: the
 * browser never receives the geometry, from which a print file could be made.
 */
export function SpinView({ title, stripUrl, stillUrl }: {
  title: string;
  stripUrl: (strip: number) => string;
  /** Shown until all sides have been drawn */
  stillUrl?: string;
}) {
  const [frame, setFrame] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [loaded, setLoaded] = React.useState<ReadonlySet<number>>(new Set());
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const drag = React.useRef<{ x: number; frame: number; width: number } | null>(null);
  const ready = loaded.size === SPIN_STRIPS;

  // One turn right away shows that there is more to see, then the model stands still
  React.useEffect(() => {
    if (ready && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(true);
  }, [ready]);
  React.useEffect(() => {
    if (!playing) return;
    let left = SPIN_FRAMES;
    const timer = setInterval(() => {
      setFrame((f) => wrap(f + 1));
      if (--left === 0) setPlaying(false);
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [playing]);

  const turnTo = (next: number) => {
    setPlaying(false);
    setFrame(wrap(next));
  };
  const strips = Array.from({ length: SPIN_STRIPS }, (_, i) => i);
  return (
    <div className="fnx-spin" data-testid="fnx-spin" data-ready={ready} data-frame={frame}>
      <div
        className="fnx-spin-stage"
        role="img"
        aria-label={title}
        onPointerDown={(e) => {
          if (!ready || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, frame, width: e.currentTarget.clientWidth };
          setPlaying(false);
        }}
        onPointerMove={(e) => {
          const from = drag.current;
          // Dragging across the whole picture turns the model once
          if (from) turnTo(from.frame + Math.round(((e.clientX - from.x) / from.width) * SPIN_FRAMES));
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        {stillUrl && !loaded.has(0) && <img className="fnx-spin-still" src={stillUrl} alt="" />}
        {strips.map((strip) => (
          <img
            key={`${attempt}-${strip}`}
            className="fnx-spin-strip"
            src={stripUrl(strip)}
            alt=""
            draggable={false}
            style={{
              width: `${SPIN_COLUMNS * 100}%`,
              transform: `translateX(${(-(frame % SPIN_COLUMNS) * 100) / SPIN_COLUMNS}%)`,
              visibility: loaded.has(strip) && strip === Math.floor(frame / SPIN_COLUMNS) ? "visible" : "hidden",
            }}
            onLoad={() => setLoaded((now) => new Set(now).add(strip))}
            onError={() => setFailed(true)}
          />
        ))}
      </div>
      <div className="fnx-spin-bar">
        {ready ? (
          <>
            <Button size="sm" onClick={() => setPlaying((p) => !p)}>{playing ? "Anhalten" : "Drehen"}</Button>
            <input
              type="range" min={0} max={SPIN_FRAMES - 1} step={1} value={frame} aria-label={`${title} drehen`}
              aria-valuetext={`${Math.round((frame / SPIN_FRAMES) * 360)} Grad`} onChange={(e) => turnTo(Number(e.target.value))}
            />
          </>
        ) : failed ? (
          <>
            <span role="alert">Die Ansichten zum Drehen konnten nicht geladen werden.</span>
            <Button size="sm" onClick={() => { setFailed(false); setLoaded(new Set()); setAttempt((n) => n + 1); }}>Noch einmal versuchen</Button>
          </>
        ) : (
          <>
            <span role="status">Ansichten zum Drehen werden geladen …</span>
            <span aria-hidden="true">{loaded.size} / {SPIN_STRIPS}</span>
          </>
        )}
      </div>
      <p className="fnx-spin-note">Frei drehen und zoomen kannst du mit einem kostenlosen Konto.</p>
    </div>
  );
}
