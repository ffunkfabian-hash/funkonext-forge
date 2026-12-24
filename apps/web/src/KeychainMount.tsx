import React from "react";
import {
  TAG_HOLE_MARGIN, TAG_MOUNTS, TAG_MOUNT_BOUNDS, TAG_MOUNT_PLACES, TAG_SCREWS, canUseTagMount, flatTagThickness, isTagMount, setTagMount, tagMountPlace, tagMountState, tagMountThickness, tagMountType,
  type TagLayer, type TagMountKind, type TagMountPlace, type TagMountSettings,
} from "@funkonext/contracts";
import { NumberField, ParameterField } from "@funkonext/ui/primitives";

type Params = Record<string, any>;

/** Lugs, screw holes and pockets of a key tag. */
export function KeychainMountFields({ params, onChange }: { params: Params; onChange: (next: Params) => void }) {
  const layers = params.layers as TagLayer[];
  const word = params.family === "word";
  const state = tagMountState(layers, word);
  const type = state && tagMountType(state.kind);
  const [failed, setFailed] = React.useState(false);
  const eyes = layers.filter((l) => l.role === "bore" && l.op === "cut");
  const mount = state?.layers[0]?.mount;
  // What a text tag looked like before its first fastening
  const plain = React.useRef<{ eye: string; base?: string } | null>(null);

  const current: TagMountSettings | null = state && {
    kind: state.kind,
    place: state.place ?? mount?.place ?? "left",
    widthMm: state.layers[0]!.w, heightMm: state.layers[0]!.h, depthMm: state.layers[0]!.depth,
    marginMm: mount?.marginMm, spacingMm: mount?.spacingMm,
    slides: state.layers.map((l) => l.mount?.slide ?? 0), turns: state.layers.map((l) => l.mount?.turn ?? 0),
  };
  const apply = (next: TagMountSettings | null) => {
    const changed = setTagMount(layers, next, word);
    setFailed(!changed);
    if (!changed) return;
    if (word && next && !state) plain.current = { eye: params.word.eye };
    // Along the letters there is no room for holes and pockets, so those get a full back
    const fills = word && next && params.word.base === "contour" && tagMountType(next.kind).type !== "lug";
    if (fills) plain.current = { eye: plain.current?.eye ?? "left", base: "contour" };
    // Whoever chose another shape since then keeps it
    const base = params.word?.base === "capsule" ? plain.current?.base ?? "capsule" : params.word?.base;
    const eye = params.word?.eye === "none" ? plain.current?.eye ?? "left" : params.word?.eye;
    onChange({
      ...params,
      layers: changed,
      thicknessMm: Math.max(Number(params.thicknessMm), params.flatMarking ? flatTagThickness({ family: params.family, layers: changed }) : tagMountThickness(changed, word && params.word.border ? 0.6 : 0)),
      // The text tag has its own eye. It makes room for the first fastening and can be chosen again
      ...(word && next ? { word: {
        ...params.word,
        ...(state ? {} : { eye: "none" }),
        ...(fills ? { base: "capsule" } : {}),
      } } : {}),
      ...(word && !next ? { word: { ...params.word, base, eye } } : {}),
    });
    if (!next) plain.current = null;
  };
  const change = (changes: Partial<TagMountSettings>) => current && apply({ ...current, ...changes });
  const choose = (kind: TagMountKind) => {
    const { type: kindType } = tagMountType(kind);
    const place = state?.place ?? (kindType === "hole" ? "both" : "left");
    apply({ kind, place });
  };
  const at = (list: readonly number[] | undefined, i: number, v: number) => Array.from({ length: 4 }, (_, n) => (n === i ? v : list?.[n] ?? 0));
  const number = (id: string, label: string, bounds: { min: number; max: number; step: number }, value: number, onValue: (v: number) => void, unit = "mm", hint?: string) => (
    <ParameterField id={id} label={label} hint={hint}>
      <NumberField id={id} {...bounds} unit={unit} value={value} onValue={onValue} />
    </ParameterField>
  );
  const points = state?.place ? tagMountPlace(state.place).points : [];
  const opposite = state?.place === "both" || state?.place === "vertical";

  return (
    <>
      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="tag-mount" label="Befestigung" hint={failed ? "Dafür fehlt ein Grundkörper oder eine freie Ebene." : type?.hint}>
          <select id="tag-mount" className="fnx-select" value={state?.kind ?? "none"} onChange={(e) => (e.target.value === "none" ? apply(null) : choose(e.target.value as TagMountKind))}>
            <option value="none">{word || eyes.length ? "Keine weitere" : "Ohne"}</option>
            {([["lug", "Am Rand"], ["hole", "Durch den Anhänger"], ["pocket", "Auf der Rückseite"]] as const).map(([group, label]) => (
              <optgroup key={group} label={label}>
                {TAG_MOUNTS.filter((m) => m.type === group).map((m) => <option key={m.id} value={m.id} disabled={!canUseTagMount(layers, m.id)}>{m.label}</option>)}
              </optgroup>
            ))}
          </select>
        </ParameterField>
        {state && type!.type !== "pocket" && (
          <ParameterField id="tag-mount-place" label="Position" hint={state.place ? undefined : "Im Gestaltungsfenster verschoben. Eine Auswahl setzt sie wieder an den Rand."}>
            <select id="tag-mount-place" className="fnx-select" value={state.place ?? "free"} onChange={(e) => change({ place: e.target.value as TagMountPlace, slides: [], turns: [] })}>
              {!state.place && <option value="free" disabled>Von Hand verschoben</option>}
              {TAG_MOUNT_PLACES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </ParameterField>
        )}
        {type?.type === "hole" && (
          <ParameterField id="tag-mount-screw" label="Schraube">
            <select id="tag-mount-screw" className="fnx-select" value={TAG_SCREWS.find((s) => s.holeMm === current!.widthMm)?.holeMm ?? "own"} onChange={(e) => change({ widthMm: Number(e.target.value) })}>
              {!TAG_SCREWS.some((s) => s.holeMm === current!.widthMm) && <option value="own" disabled>Eigenes Maß</option>}
              {TAG_SCREWS.map((s) => <option key={s.label} value={s.holeMm}>{s.label}</option>)}
            </select>
          </ParameterField>
        )}
        {type?.type === "hole" && number("tag-mount-hole", "Durchmesser", TAG_MOUNT_BOUNDS.holeMm, current!.widthMm!, (widthMm) => change({ widthMm }))}
        {type?.type === "hole" && state!.place && !current!.spacingMm && number("tag-mount-margin", "Abstand zum Rand", TAG_MOUNT_BOUNDS.marginMm, current!.marginMm ?? TAG_HOLE_MARGIN, (marginMm) => change({ marginMm }))}
        {type?.type === "hole" && opposite && (
          <ParameterField id="tag-mount-spacing" label="Mittenabstand" hint="0 richtet die Löcher nach dem Rand aus.">
            <NumberField id="tag-mount-spacing" min={0} max={TAG_MOUNT_BOUNDS.spacingMm.max} step={1} unit="mm" value={current!.spacingMm ?? 0} onValue={(v) => change({ spacingMm: v ? Math.max(TAG_MOUNT_BOUNDS.spacingMm.min, v) : undefined })} />
          </ParameterField>
        )}
        {type?.type === "pocket" && (
          <>
            {number("tag-mount-width", state!.kind === "adhesive" ? "Breite der Tasche" : "Durchmesser der Tasche", TAG_MOUNT_BOUNDS.pocketMm, current!.widthMm!, (widthMm) => change({ widthMm }), "mm", "Mit 0,3 mm Luft zum Teil, das hineinkommt.")}
            {state!.kind === "adhesive" && number("tag-mount-height", "Höhe der Tasche", TAG_MOUNT_BOUNDS.pocketMm, current!.heightMm!, (heightMm) => change({ heightMm }))}
            {number("tag-mount-depth", "Tiefe der Tasche", TAG_MOUNT_BOUNDS.pocketDepthMm, current!.depthMm!, (depthMm) => change({ depthMm }))}
          </>
        )}
      </div>
      {(state || eyes.some((l) => l.hidden)) && eyes.length > 0 && !word && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}>
          <input
            type="checkbox" checked={eyes.some((l) => !l.hidden)}
            onChange={(e) => onChange({ ...params, layers: layers.map((l) => {
              if (!eyes.includes(l)) return l;
              const { hidden: _h, ...rest } = l;
              return e.target.checked ? rest : { ...rest, hidden: true };
            }) })}
          />
          <span>Öse im Anhänger behalten</span>
        </label>
      )}
      {points.length > 0 && type!.type !== "pocket" && !current!.spacingMm && (
        <details>
          <summary>Befestigung feiner einstellen</summary>
          <div className="fnx-grid fnx-grid-2" style={{ marginTop: 10 }}>
            {points.map((_, i) => {
              const which = points.length > 1 ? ` ${i + 1}` : "";
              return (
                <React.Fragment key={i}>
                  {number(`tag-mount-slide-${i + 1}`, `Am Rand verschieben${which}`, TAG_MOUNT_BOUNDS.slide, current!.slides?.[i] ?? 0, (v) => change({ slides: at(current!.slides, i, v) }), "%", i === 0 ? "100 % sind ein Viertel des Umfangs." : undefined)}
                  {type!.type === "lug" && number(`tag-mount-turn-${i + 1}`, `Drehen${which}`, TAG_MOUNT_BOUNDS.turn, current!.turns?.[i] ?? 0, (v) => change({ turns: at(current!.turns, i, v) }), "°")}
                </React.Fragment>
              );
            })}
          </div>
        </details>
      )}
    </>
  );
}

/** Body of a tag without its lugs, which keep their size when the tag is scaled. */
export const withoutMounts = (layers: readonly TagLayer[]) => layers.filter((l) => !isTagMount(l));
