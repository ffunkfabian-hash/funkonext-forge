import {
  CUSTOM_PRINTER_BOUNDS,
  DEFAULT_PRINTER_PROFILE_ID,
  PRINTER_CHOICES,
  customPrinterProfileId,
  getPrinterProfile,
  parseCustomPrinter,
  resolvePrinterProfileId,
} from "@funkonext/contracts";
import { NumberField, ParameterField } from "@funkonext/ui/primitives";

const MATERIAL_OPTIONS = [
  { id: "PLA", label: "PLA (Standard · einfach & steif)" },
  { id: "PETG", label: "PETG (zäh, für draußen und Klickteile)" },
  { id: "TPU_95A", label: "TPU 95A (flexibel · Stempel/Polster)" },
  { id: "ASA", label: "ASA (wetterfest · nur mit geschlossenem Drucker)" },
];

const CUSTOM = "custom";

/** Druckerwahl nach Druckbettgröße, unabhängig vom Hersteller. Jede andere Größe geht über „Eigene Maße“. */
export function PrinterMaterialPicker({
  printerProfileId,
  materialId,
  onPrinterChange,
  onMaterialChange,
}: {
  printerProfileId?: string;
  materialId?: string;
  onPrinterChange: (v: string) => void;
  onMaterialChange: (v: string) => void;
}) {
  const current = resolvePrinterProfileId(printerProfileId, DEFAULT_PRINTER_PROFILE_ID);
  const custom = parseCustomPrinter(current);
  const [widthMm, depthMm, heightMm] = getPrinterProfile(current).nominalVolumeMm;
  // Ältere Projekte können noch einen bestimmten Drucker enthalten. Er bleibt gültig und wählbar.
  const olderProfile = !custom && !PRINTER_CHOICES.some((c) => c.id === current) ? getPrinterProfile(current) : null;

  return (
    <div className="fnx-grid fnx-grid-2">
      <ParameterField id="fnx-printer" label="Dein Drucker">
        <select
          id="fnx-printer"
          className="fnx-select"
          value={custom ? CUSTOM : current}
          onChange={(e) => onPrinterChange(e.target.value === CUSTOM ? customPrinterProfileId(widthMm, depthMm, heightMm) : e.target.value)}
        >
          {PRINTER_CHOICES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          {olderProfile && <option value={olderProfile.id}>{olderProfile.name}</option>}
          <option value={CUSTOM}>Eigene Maße eingeben …</option>
        </select>
      </ParameterField>
      {custom && (
        <>
          <ParameterField id="fnx-bed-w" label="Druckbett Breite">
            <NumberField id="fnx-bed-w" {...CUSTOM_PRINTER_BOUNDS} integer unit="mm" value={widthMm} onValue={(v) => onPrinterChange(customPrinterProfileId(v, depthMm, heightMm))} />
          </ParameterField>
          <ParameterField id="fnx-bed-d" label="Druckbett Tiefe">
            <NumberField id="fnx-bed-d" {...CUSTOM_PRINTER_BOUNDS} integer unit="mm" value={depthMm} onValue={(v) => onPrinterChange(customPrinterProfileId(widthMm, v, heightMm))} />
          </ParameterField>
          <ParameterField id="fnx-bed-h" label="Druckhöhe">
            <NumberField id="fnx-bed-h" {...CUSTOM_PRINTER_BOUNDS} integer unit="mm" value={heightMm} onValue={(v) => onPrinterChange(customPrinterProfileId(widthMm, depthMm, v))} />
          </ParameterField>
        </>
      )}
      <ParameterField id="fnx-material" label="Filament">
        <select id="fnx-material" className="fnx-select" value={materialId || "PLA"} onChange={(e) => onMaterialChange(e.target.value)}>
          {MATERIAL_OPTIONS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </ParameterField>
    </div>
  );
}
