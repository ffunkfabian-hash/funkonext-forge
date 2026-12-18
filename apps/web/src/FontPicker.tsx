import React from "react";
import { apiRequest } from "./api.js";

export const DEFAULT_FONT_ID = "font-dejavu-sans-bold";

export interface FontChoice {
  fontAssetId: string;
  label: string;
  category: string;
  /** Drawn sample on a sheet of ratio × 100 units, the same on every device. */
  sample: { d: string; ratio: number };
}

let loading: Promise<FontChoice[]> | null = null;

function useFonts(): { fonts: FontChoice[]; failed: boolean; retry: () => void } {
  const [fonts, setFonts] = React.useState<FontChoice[]>([]);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let gone = false;
    setFailed(false);
    loading ??= apiRequest<{ items: FontChoice[] }>("/public/fonts").then((r) => r.items ?? []);
    loading.then((items) => { if (!gone) setFonts(items); }).catch(() => { loading = null; if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [attempt]);
  return { fonts, failed, retry: () => setAttempt((n) => n + 1) };
}

function FontSample({ font, height }: { font: FontChoice; height: number }) {
  return (
    <svg viewBox={`0 -6 ${font.sample.ratio * 100} 112`} style={{ height, maxWidth: "100%", width: "auto" }} aria-hidden="true">
      <path d={font.sample.d} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

/** Opens a list of all fonts, each shown in its own letters. */
export function FontPicker({ id, label = "Schrift", value, onChange }: { id: string; label?: string; value: string | undefined; onChange: (fontId: string) => void }) {
  const { fonts, failed, retry } = useFonts();
  const [open, setOpen] = React.useState(false);
  const current = fonts.find((f) => f.fontAssetId === value) ?? fonts.find((f) => f.fontAssetId === DEFAULT_FONT_ID);
  const categories = [...new Set(fonts.map((f) => f.category))];
  return (
    <div className="fnx-field">
      <span className="fnx-field-caption" id={`${id}-label`}>{label}</span>
      <button type="button" id={id} className="fnx-font-current" aria-expanded={open} aria-labelledby={`${id}-label ${id}`} disabled={!current && !failed} onClick={() => (current ? setOpen(!open) : retry())}>
        {current ? <><FontSample font={current} height={20} /><small>{current.label}</small></> : <small>{failed ? "Schriften nicht geladen. Noch einmal versuchen" : "Schriften werden geladen …"}</small>}
      </button>
      {open && (
        <div className="fnx-font-list" role="group" aria-labelledby={`${id}-label`}>
          {categories.map((category) => (
            <React.Fragment key={category}>
              <small className="fnx-font-category">{category}</small>
              {fonts.filter((f) => f.category === category).map((f) => (
                <button key={f.fontAssetId} type="button" className="fnx-font-option" aria-pressed={f === current} onClick={() => { onChange(f.fontAssetId); setOpen(false); }}>
                  <FontSample font={f} height={18} />
                  <small>{f.label}</small>
                </button>
              ))}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

/** Font of all texts of a generator; only offered while there is a text. */
export function TextFontField({ id, params, show, onChange }: { id: string; params: Record<string, any>; show: boolean; onChange: (next: any) => void }) {
  if (!show) return null;
  return <FontPicker id={id} value={params.textFontId} onChange={(textFontId) => onChange({ ...params, textFontId })} />;
}
