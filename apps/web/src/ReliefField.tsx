import React from "react";
import { ParameterField } from "@funkonext/ui/primitives";

const HINTS = {
  inlay: "Schrift und Motiv liegen bündig in der Oberfläche und heben sich nur durch ihre Farbe ab. Dafür muss dein Drucker die Farbe wechseln können.",
  smooth: "Die Druckfläche bleibt ganz glatt, ohne Motiv und Text.",
};

/** Choice between a raised motif and a smooth surface, the same for every generator that has a relief. */
export function ReliefField({ id, params, kind = "inlay", onChange }: {
  id: string;
  params: Record<string, any>;
  /** What is left without relief: the motif in its own colour, or nothing. */
  kind?: keyof typeof HINTS;
  onChange: (next: Record<string, any>) => void;
}) {
  const flat = params.flatMarking === true;
  const { flatMarking: _stored, ...rest } = params;
  return (
    <ParameterField id={id} label="Oberfläche" hint={flat ? HINTS[kind] : undefined}>
      <select id={id} className="fnx-select" value={flat ? "flat" : "raised"} onChange={(e) => onChange(e.target.value === "flat" ? { ...rest, flatMarking: true } : rest)}>
        <option value="raised">Mit Relief (erhaben)</option>
        <option value="flat">Ohne Relief (glatt)</option>
      </select>
    </ParameterField>
  );
}
