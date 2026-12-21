import React from "react";
import {
  MAX_SURPRISE_HOLES, MAX_SURPRISE_SEED, SURPRISE_CONTOURS, SURPRISE_EYES, SURPRISE_PALETTES, SURPRISE_PATTERNS, SURPRISE_SHAPES,
  type SurpriseOptions,
} from "@funkonext/contracts";
import { Button, NumberField, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

type Params = Record<string, any>;
interface Surprise {
  seed: number;
  notes: string[];
  choices: Required<SurpriseOptions>;
  parameters: Params;
}

export const randomSeed = () => 1 + (crypto.getRandomValues(new Uint32Array(1))[0]! % MAX_SURPRISE_SEED);

export const fetchSurprise = (seed: number, options: SurpriseOptions = {}): Promise<Surprise> =>
  apiRequest(`/public/keychain-tags/surprise?${new URLSearchParams({ seed: String(seed), ...Object.fromEntries(Object.entries(options).map(([k, v]) => [k, String(v)])) })}`);

const CHOICES: ReadonlyArray<[keyof SurpriseOptions, string, ReadonlyArray<readonly [string, string]>]> = [
  ["pattern", "Muster", SURPRISE_PATTERNS],
  ["shape", "Grundform", SURPRISE_SHAPES],
  ["contour", "Verlauf der Form", SURPRISE_CONTOURS],
  ["palette", "Farben", SURPRISE_PALETTES.map(([id, label]) => [id, label] as const)],
  ["holes", "Zusätzliche Löcher", Array.from({ length: MAX_SURPRISE_HOLES + 1 }, (_, n) => [String(n), n ? String(n) : "Keine"] as const)],
  ["eye", "Öse", SURPRISE_EYES.map(([id, label]) => [id, label] as const)],
];

/** Lets chance design the tag. Everything can be held while the rest changes, and the last design can be brought back. */
export function KeychainSurpriseFields({ params, onChange }: { params: Params; onChange: (next: Params) => void }) {
  const [options, setOptions] = React.useState<SurpriseOptions>({});
  const [seed, setSeed] = React.useState<number | null>(null);
  const [made, setMade] = React.useState<Surprise["choices"] | null>(null);
  const [before, setBefore] = React.useState<Params[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const latest = React.useRef({ params, onChange });
  latest.current = { params, onChange };
  const run = React.useRef(0);
  const typing = React.useRef<number | undefined>(undefined);
  /** Entered number that no design was made for yet. */
  const entered = React.useRef<number | null>(null);
  const [refused, setRefused] = React.useState(0);
  React.useEffect(() => () => {
    run.current++;
    window.clearTimeout(typing.current);
  }, []);

  const roll = async (nextSeed: number, nextOptions: SurpriseOptions) => {
    const mine = ++run.current;
    window.clearTimeout(typing.current);
    entered.current = null;
    setBusy(true);
    setMessage("");
    try {
      const next = await fetchSurprise(nextSeed, nextOptions);
      if (mine !== run.current) return;
      const { params: current, onChange: change } = latest.current;
      setBefore((list) => [...list.slice(-19), current]);
      // Printer and material stay as they are
      change({ ...current, ...next.parameters });
      setSeed(nextSeed);
      setMade(next.choices);
      setMessage(next.notes.join(" "));
    } catch (err: any) {
      if (mine !== run.current) return;
      setMessage(err.message);
      // The field shows the number of the design on screen again
      setRefused((n) => n + 1);
    } finally {
      if (mine === run.current) setBusy(false);
    }
  };
  const choose = (key: keyof SurpriseOptions, value: string) => {
    const { [key]: _old, ...rest } = options;
    const next = (value === "" ? rest : { ...rest, [key]: key === "holes" ? Number(value) : value }) as SurpriseOptions;
    setOptions(next);
    // Same seed: only the chosen property changes
    if (seed !== null) void roll(entered.current ?? seed, next);
  };
  const back = () => {
    run.current++;
    window.clearTimeout(typing.current);
    entered.current = null;
    setBusy(false);
    setMessage("");
    const last = before.at(-1);
    if (!last) return;
    setBefore(before.slice(0, -1));
    onChange({ ...last, printerProfileId: params.printerProfileId, materialId: params.materialId });
    setSeed(null);
    setMade(null);
  };

  return (
    <details>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Überrasch mich</summary>
      <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
        <p style={{ margin: 0, fontSize: 13, color: "var(--fnx-text-muted)", lineHeight: 1.5 }}>
          Der Zufall gestaltet Grundform, Muster und Farben neu und ersetzt deinen jetzigen Entwurf. Was dir gefällt, hältst du unten fest.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Button variant="primary" disabled={busy} onClick={() => void roll(randomSeed(), options)}>{busy ? "Wird gewürfelt …" : seed === null ? "Überrasch mich" : "Nochmal würfeln"}</Button>
          {before.length > 0 && <Button onClick={back}>Vorherigen Entwurf zurückholen</Button>}
        </div>
        {message && <p role="status" style={{ margin: 0, fontSize: 13 }}>{message}</p>}
        <div className="fnx-grid fnx-grid-2">
          {CHOICES.map(([key, label, list]) => {
            const current = made && list.find(([id]) => id === String(made[key]))?.[1];
            return (
            <ParameterField key={key} id={`surprise-${key}`} label={label}>
              <select id={`surprise-${key}`} className="fnx-select" value={String(options[key] ?? "")} onChange={(e) => choose(key, e.target.value)}>
                <option value="">{current ? `Zufall (jetzt: ${current})` : "Zufall"}</option>
                {list.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
              </select>
            </ParameterField>
            );
          })}
        </div>
        {seed !== null && (
          <ParameterField id="surprise-seed" label="Nummer des Entwurfs" hint="Dieselbe Nummer mit derselben Auswahl ergibt immer denselben Anhänger.">
            <NumberField
              key={refused} id="surprise-seed" min={0} max={MAX_SURPRISE_SEED} step={1} integer value={seed}
              onValue={(v) => {
                // Not a design for every digit that is typed
                window.clearTimeout(typing.current);
                entered.current = v;
                typing.current = window.setTimeout(() => void roll(v, options), 700);
              }}
            />
          </ParameterField>
        )}
      </div>
    </details>
  );
}
