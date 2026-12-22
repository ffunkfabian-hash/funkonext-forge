import React from "react";
import { mmText, textLocale, type GeometryPart } from "@funkonext/contracts";
import { Card, NumberField, ParameterField } from "./primitives.js";
import { FILAMENTS, estimateMaterial, planColors, type Filament } from "./print-help.js";

interface Settings {
  filament: Filament;
  infillPercent: number;
  eurosPerKg: number;
}
const STORAGE_KEY = "fnx-filament";
const DEFAULTS: Settings = { filament: "PLA", infillPercent: 15, eurosPerKg: 20 };

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const within = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && v >= min && v <= max ? v : fallback);
    return {
      filament: Object.hasOwn(FILAMENTS, s.filament) ? s.filament : DEFAULTS.filament,
      infillPercent: within(s.infillPercent, 0, 100, DEFAULTS.infillPercent),
      eurosPerKg: within(s.eurosPerKg, 0, 500, DEFAULTS.eurosPerKg),
    };
  } catch {
    return DEFAULTS;
  }
}

const euro = (v: number) => v.toLocaleString(textLocale(), { style: "currency", currency: "EUR" });
const grams = (v: number) => (v < 1 ? "unter 1 g" : `${mmText(v, v < 10 ? 1 : 0)} g`);
const metres = (v: number) => (v < 0.05 ? "unter 0,1 m" : `${mmText(v, v < 10 ? 1 : 0)} m`);

const Swatch = ({ hex }: { hex: string }) => <span className="fnx-swatch" style={{ background: hex }} role="img" aria-label={`Farbe ${hex}`} />;

/** Filament needed per colour, and how to print several colours on a printer with a single nozzle. */
export function PrintHelp({ parts }: { parts: GeometryPart[] }) {
  const [settings, setSettings] = React.useState(loadSettings);
  const change = (changes: Partial<Settings>) => {
    const next = { ...settings, ...changes };
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };
  const { filament, infillPercent, eurosPerKg } = settings;
  const use = React.useMemo(() => estimateMaterial(parts, filament, infillPercent, eurosPerKg), [parts, filament, infillPercent, eurosPerKg]);
  const plan = React.useMemo(() => planColors(parts), [parts]);
  if (use.length === 0) return null;
  const total = use.reduce((sum, u) => ({ grams: sum.grams + u.grams, metres: sum.metres + u.metres, euros: sum.euros + u.euros }), { grams: 0, metres: 0, euros: 0 });

  return (
    <Card data-testid="fnx-print-help">
      <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Material und Farben</h3>
      <p style={{ margin: 0, fontSize: 14 }} className="fnx-tabular">
        Etwa <strong>{grams(total.grams)}</strong> Filament, {metres(total.metres)}, {euro(total.euros)}
      </p>
      {use.length > 1 && (
        <ul className="fnx-material-list">
          {use.map((u) => (
            <li key={u.colorHex} className="fnx-tabular"><Swatch hex={u.colorHex} />{grams(u.grams)}, {metres(u.metres)}</li>
          ))}
        </ul>
      )}
      <details className="fnx-material-settings">
        <summary>Schätzung anpassen</summary>
        <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
          <ParameterField id="ph-filament" label="Material">
            <select id="ph-filament" className="fnx-select" value={filament} onChange={(e) => change({ filament: e.target.value as Filament })}>
              {Object.keys(FILAMENTS).map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </ParameterField>
          <ParameterField id="ph-infill" label="Füllung">
            <NumberField id="ph-infill" min={0} max={100} step={5} unit="%" showRange={false} value={infillPercent} onValue={(v) => change({ infillPercent: v })} />
          </ParameterField>
          <ParameterField id="ph-price" label="Preis je Kilogramm">
            <NumberField id="ph-price" min={0} max={500} step={1} unit="€" showRange={false} value={eurosPerKg} onValue={(v) => change({ eurosPerKg: v })} />
          </ParameterField>
          <small style={{ color: "var(--fnx-text-muted)" }}>Gerechnet ohne Stützen und Rand. Den genauen Wert zeigt dein Slicer.</small>
        </div>
      </details>

      {plan.kind !== "single" && (
        <div className="fnx-color-plan">
          {plan.kind === "swap" ? (
            <>
              <strong>Mehrfarbig mit jedem Drucker</strong>
              <ol>
                <li><Swatch hex={plan.first} /> Mit dieser Farbe beginnen</li>
                {plan.swaps.map((s) => (
                  <li key={s.atMm}><Swatch hex={s.colorHex} /> Ab <strong>{mmText(s.atMm)} mm</strong> Höhe Filament wechseln (Schicht {Math.round(s.atMm / 0.2) + 1} bei 0,2 mm)</li>
                ))}
              </ol>
              <small>Im Slicer an dieser Höhe einen Farbwechsel oder eine Pause einfügen.</small>
            </>
          ) : plan.apart ? (
            <>
              <strong>Mehrfarbig mit jedem Drucker</strong>
              <small>Jedes Teil hat nur eine Farbe. Exportiere einzelne STL-Dateien oder trenne die Teile im Slicer und drucke sie Farbe für Farbe.</small>
            </>
          ) : (
            <>
              <strong>Mehrere Farben in einer Schicht</strong>
              <small>Dafür braucht dein Drucker einen automatischen Filamentwechsler oder mehrere Düsen. Mit einem einfachen Drucker kannst du das Modell einfarbig drucken oder eine erhabene Beschriftung wählen, falls es sie hier gibt.</small>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
