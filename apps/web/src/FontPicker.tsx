import React from "react";
import { apiRequest } from "./api.js";

export const DEFAULT_FONT_ID = "font-dejavu-sans-bold";

interface FontStyle { fontAssetId: string; family: string; category: string; bold: boolean; italic: boolean; sample?: { d: string; ratio: number } }
/** A font with all its styles; the first one is the style it is offered in. */
interface FontFamily {
  family: string;
  category: string;
  styles: FontStyle[];
  /** Drawn sample on a sheet of ratio × 100 units, the same on every device. */
  sample: { d: string; ratio: number };
}

const familiesOf = (styles: FontStyle[]): FontFamily[] =>
  styles.filter((s) => s.sample).map((s) => ({ family: s.family, category: s.category, sample: s.sample!, styles: styles.filter((o) => o.family === s.family) }));
/** The style asked for, or the nearest one the family has. */
const styleOf = (font: FontFamily, bold: boolean, italic: boolean): FontStyle =>
  font.styles.find((s) => s.bold === bold && s.italic === italic) ?? font.styles.find((s) => s.bold === bold) ?? font.styles[0]!;

let loading: Promise<FontFamily[]> | null = null;

function useFonts(): { fonts: FontFamily[]; failed: boolean; retry: () => void } {
  const [fonts, setFonts] = React.useState<FontFamily[]>([]);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let gone = false;
    setFailed(false);
    loading ??= apiRequest<{ items: FontStyle[] }>("/public/fonts").then((r) => familiesOf(r.items ?? []));
    loading.then((items) => { if (!gone) setFonts(items); }).catch(() => { loading = null; if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [attempt]);
  return { fonts, failed, retry: () => setAttempt((n) => n + 1) };
}

function FontSample({ font, height }: { font: FontFamily; height: number }) {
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
  const holds = (fontId: string | undefined) => fonts.find((f) => f.styles.some((s) => s.fontAssetId === fontId));
  const current = holds(value) ?? holds(DEFAULT_FONT_ID);
  const style = current && (current.styles.find((s) => s.fontAssetId === value) ?? current.styles[0]!);
  const change = (next: { bold?: boolean; italic?: boolean }) => {
    if (current && style) onChange(styleOf(current, next.bold ?? style.bold, next.italic ?? style.italic).fontAssetId);
  };
  const offers = (part: "bold" | "italic") => Boolean(current && current.styles.some((s) => s[part]) && current.styles.some((s) => !s[part]));
  const categories = [...new Set(fonts.map((f) => f.category))];
  return (
    <div className="fnx-field">
      <span className="fnx-field-caption" id={`${id}-label`}>{label}</span>
      <button type="button" id={id} className="fnx-font-current" aria-expanded={open} aria-labelledby={`${id}-label ${id}`} disabled={!current && !failed} onClick={() => (current ? setOpen(!open) : retry())}>
        {current ? <><FontSample font={current} height={20} /><small>{current.family}</small></> : <small>{failed ? "Schriften nicht geladen. Noch einmal versuchen" : "Schriften werden geladen …"}</small>}
      </button>
      {(offers("bold") || offers("italic")) && (
        <div className="fnx-font-styles">
          {([["bold", "Fett"], ["italic", "Kursiv"]] as const).filter(([part]) => offers(part)).map(([part, text]) => (
            <label key={part}><input type="checkbox" checked={style![part]} onChange={(e) => change({ [part]: e.target.checked })} />{text}</label>
          ))}
        </div>
      )}
      {open && (
        <div className="fnx-font-list" role="group" aria-labelledby={`${id}-label`}>
          {categories.map((category) => (
            <React.Fragment key={category}>
              <small className="fnx-font-category">{category}</small>
              {fonts.filter((f) => f.category === category).map((f) => (
                <button key={f.family} type="button" className="fnx-font-option" aria-pressed={f === current} onClick={() => { onChange(f.styles[0]!.fontAssetId); setOpen(false); }}>
                  <FontSample font={f} height={18} />
                  <small>{f.family}</small>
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
