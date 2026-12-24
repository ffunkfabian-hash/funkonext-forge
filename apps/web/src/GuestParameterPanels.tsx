import React from "react";
import { NumberField, ParameterField } from "@funkonext/ui";
import { readPath, resizeLabel, setLabelQr, setSparePartValue, sparePartFields } from "./guest-parameters.js";
import { QrContentFields } from "./QrContentFields.js";
import { FontPicker } from "./FontPicker.js";
import { LabelDesigner, LabelOutlineSelect } from "./LabelDesigner.js";

type PanelProps = {
  params: Record<string, any>;
  base: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
};

function ColorField({ id, label, value, onValue }: { id: string; label: string; value: string; onValue: (v: string) => void }) {
  return (
    <ParameterField id={id} label={label}>
      <input id={id} type="color" className="fnx-input" style={{ padding: 4 }} value={value} onChange={(e) => onValue(e.target.value)} />
    </ParameterField>
  );
}

export function GuestLabelPanel({ params, base, geometry, onChange }: PanelProps & { geometry: any }) {
  // Sizes are scaled from the last state that was not itself a change of size: typing "120" adds up no rounding,
  // and what was moved by hand stays where it was put
  const anchor = React.useRef(base);
  const resized = React.useRef<Record<string, any> | null>(null);
  if (params !== resized.current) anchor.current = params;
  const resize = (change: { widthMm?: number; heightMm?: number }) => {
    const next = resizeLabel(params, anchor.current, change);
    resized.current = next;
    onChange(next);
  };
  const patch = (update: (draft: any) => void) => {
    const next = structuredClone(params);
    update(next);
    onChange(next);
  };
  const texts: any[] = params.textBlocks ?? [];
  const codes: any[] = params.qrBlocks ?? [];
  const isCircle = params.outline?.kind === "circle";
  return (
    <>
      <LabelDesigner params={params} geometry={geometry} onChange={onChange} />
      {texts.map((block, i) => (
        <React.Fragment key={block.id ?? i}>
        <ParameterField id={`gl-text-${i}`} label={texts.length > 1 ? `Text ${i + 1}` : "Text"}>
          <textarea
            id={`gl-text-${i}`}
            className="fnx-input"
            rows={Math.min(4, Math.max(1, String(block.text ?? "").split("\n").length))}
            maxLength={120}
            value={block.text ?? ""}
            onChange={(e) => patch((d) => { d.textBlocks[i].text = e.target.value; })}
          />
        </ParameterField>
        <FontPicker id={`gl-font-${i}`} value={block.fontAssetId} onChange={(id) => patch((d) => { d.textBlocks[i].fontAssetId = id; })} />
        </React.Fragment>
      ))}
      {codes.map((block, i) => (
        <QrContentFields
          key={block.id ?? i}
          idPrefix={`gl-qr-${i}`}
          payload={block.payload ?? ""}
          texts={texts.map((t) => String(t.text ?? ""))}
          onPayload={(payload) => onChange(setLabelQr(params, i, payload))}
        />
      ))}
      {params.family !== "stencil" && (
        <ParameterField id="gl-relief" label="Oberfläche">
          <select
            id="gl-relief" className="fnx-select" value={params.marking.mode}
            onChange={(e) => patch((d) => {
              d.marking = e.target.value === "raised" ? { mode: "raised", heightMm: 0.6 } : e.target.value === "engraved" ? { mode: "engraved", depthMm: 0.6 } : { mode: "flush_inlay", depthMm: 0.6, clearanceNormalMm: 0 };
            })}
          >
            <option value="raised">Mit Relief (erhaben)</option>
            <option value="flush_inlay">Ohne Relief (glatt)</option>
            <option value="engraved">Vertieft (Gravur)</option>
          </select>
        </ParameterField>
      )}
      <LabelOutlineSelect id="gl-outline" params={params} onChange={onChange} />
      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="gl-w" label={isCircle ? "Durchmesser" : "Breite"}>
          <NumberField id="gl-w" min={20} max={260} step={1} unit="mm" value={params.size.widthMm} onValue={(v) => resize({ widthMm: v })} />
        </ParameterField>
        {!isCircle && (
          <ParameterField id="gl-h" label="Höhe">
            <NumberField id="gl-h" {...(params.outline?.kind === "hexagon" ? { min: 17, max: 226 } : { min: 12, max: 180 })} step={1} unit="mm" value={params.size.heightMm} onValue={(v) => resize({ heightMm: v })} />
          </ParameterField>
        )}
        <ParameterField id="gl-t" label="Dicke">
          <NumberField id="gl-t" min={1.2} max={12} step={0.2} unit="mm" value={params.size.thicknessMm} onValue={(v) => patch((d) => { d.size.thicknessMm = v; })} />
        </ParameterField>
        {params.outline?.kind === "rounded_rectangle" && (
          <ParameterField id="gl-r" label="Eckenradius">
            <NumberField id="gl-r" min={0} max={30} step={0.5} unit="mm" value={params.outline.cornerRadiusMm} onValue={(v) => patch((d) => { d.outline.cornerRadiusMm = v; })} />
          </ParameterField>
        )}
      </div>
      <div className="fnx-grid fnx-grid-2">
        <ColorField id="gl-c1" label="Schildfarbe" value={params.materials?.baseHex || "#243447"} onValue={(v) => patch((d) => { d.materials = { ...d.materials, baseHex: v }; })} />
        {params.family !== "stencil" && (
          <ColorField id="gl-c2" label="Schriftfarbe" value={params.materials?.markingHex || "#F8FAFC"} onValue={(v) => patch((d) => { d.materials = { ...d.materials, markingHex: v }; })} />
        )}
      </div>
    </>
  );
}

export function GuestSparePartPanel({ params, onChange }: PanelProps) {
  return (
    <>
      <p style={{ margin: 0, fontSize: 13, color: "var(--fnx-text-muted)" }}>
        Miss dein Gegenstück mit dem Messschieber und trage die Werte ein. Das Spiel wird automatisch dazugerechnet.
      </p>
      <div className="fnx-grid fnx-grid-2">
        {sparePartFields(params).map((f) => {
          const id = `gs-${f.path[f.path.length - 1]}`;
          return (
            <ParameterField key={f.path.join(".")} id={id} label={f.label}>
              <NumberField id={id} min={f.min} max={f.max} step={f.step} unit="mm" value={readPath(params, f.path)} onValue={(v) => onChange(setSparePartValue(params, f.path, v))} />
            </ParameterField>
          );
        })}
      </div>
      <ColorField id="gs-c1" label="Farbe" value={params.colorHex || "#334155"} onValue={(v) => onChange({ ...params, colorHex: v })} />
    </>
  );
}
