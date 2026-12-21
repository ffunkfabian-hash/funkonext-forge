import React from "react";
import { Button } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import type { PickedShape } from "./SymbolResults.js";
import { pictureSize } from "./picture-size.js";

type Traced = { loops: Array<Array<[number, number]>>; ratio: number };

/** Same limits as the server: the picture is reduced here, so only a few kilobytes are sent. */
const MAX_SIDE = 320;
const MAX_PICTURE_BYTES = 15 * 1024 * 1024;
const MAX_PICTURE_PIXELS = 50_000_000;
const MAX_SVG_CHARS = 2_000_000;


const isSvg = (file: File) => file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
const label = (file: File) => file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 40) || "Bild";

/** Light and dark of a picture, one bit per pixel, row by row; transparent counts as light. */
async function pictureBits(picture: ImageBitmap, threshold: number, invert: boolean) {
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const [width, height] = [Math.max(8, Math.round(picture.width * scale)), Math.max(8, Math.round(picture.height * scale))];
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, height];
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(picture, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const bits = new Uint8Array(Math.ceil((width * height) / 8));
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a] = [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!, data[i * 4 + 3]!];
    const light = a < 128 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b;
    if (invert ? light >= threshold : light < threshold) bits[i >> 3]! |= 1 << (7 - (i & 7));
  }
  let text = "";
  for (let i = 0; i < bits.length; i += 0x8000) text += String.fromCharCode(...bits.subarray(i, i + 0x8000));
  return { bits: btoa(text), width, height };
}

/** Draws the outlines of a picture or an SVG file and hands them to the design window. */
export function TraceUpload({ disabled, onPick }: { disabled: boolean; onPick: (shape: PickedShape) => void }) {
  const [rights, setRights] = React.useState(false);
  const [picture, setPicture] = React.useState<{ bitmap: ImageBitmap; name: string } | null>(null);
  const [threshold, setThreshold] = React.useState(155);
  const [invert, setInvert] = React.useState(false);
  const [traced, setTraced] = React.useState<(Traced & { label: string }) | null>(null);
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const run = React.useRef(0);
  const input = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => () => { run.current++; picture?.bitmap.close(); }, [picture]);

  const trace = async (body: Record<string, unknown>, name: string) => {
    const mine = ++run.current;
    setBusy(true);
    setMessage("");
    try {
      const result = await apiRequest<Traced>("/public/design/trace", { method: "POST", body: JSON.stringify(body) });
      if (mine === run.current) setTraced({ ...result, label: name });
    } catch (err: any) {
      if (mine === run.current) {
        setTraced(null);
        setMessage(err.message);
      }
    } finally {
      if (mine === run.current) setBusy(false);
    }
  };

  // A new setting of the slider traces the picture again, once the slider rests
  React.useEffect(() => {
    if (!picture) return;
    const wait = window.setTimeout(() => void pictureBits(picture.bitmap, threshold, invert).then((bits) => trace(bits, picture.name)), 500);
    return () => window.clearTimeout(wait);
  }, [picture, threshold, invert]);

  const open = async (file: File | undefined) => {
    if (!file) return;
    setTraced(null);
    setMessage("");
    setPicture(null);
    if (isSvg(file)) {
      const svg = await file.text();
      if (svg.length > MAX_SVG_CHARS) { setMessage("Die SVG-Datei ist größer als 2 MB."); return; }
      await trace({ svg }, label(file));
      return;
    }
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { setMessage("Bitte wähle ein PNG-, JPG-, WebP-, GIF- oder SVG-Bild."); return; }
    if (file.size > MAX_PICTURE_BYTES) { setMessage("Das Bild ist größer als 15 MB."); return; }
    // A small file can hold a huge picture: the size is read before the picture is decoded
    const size = pictureSize(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()));
    if (!size || !size[0] || !size[1]) { setMessage("Das Bild lässt sich nicht lesen."); return; }
    if (size[0] * size[1] > MAX_PICTURE_PIXELS) { setMessage("Das Bild hat mehr als 50 Megapixel. Verkleinere es zuerst."); return; }
    try {
      // Decoded whole, so that a turned photo keeps its sides; within 50 megapixels the browser manages that
      const bitmap = await createImageBitmap(file);
      setPicture({ bitmap, name: label(file) });
    } catch {
      setMessage("Das Bild lässt sich nicht lesen.");
    }
  };

  const path = traced?.loops.map((l) => `M${l.map(([x, y]) => `${(x * traced.ratio).toFixed(1)} ${(100 - y).toFixed(1)}`).join("L")}Z`).join("") ?? "";
  return (
    <div className="fnx-trace">
      <label className="fnx-design-check">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
        Ich habe die Rechte an dem Bild, das ich nachzeichne.
      </label>
      <input
        ref={input} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg"
        onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }}
      />
      <Button size="sm" disabled={!rights || disabled} onClick={() => input.current?.click()}>Bild oder SVG wählen …</Button>
      {picture && (
        <>
          <label className="fnx-trace-slider">
            <span>Was {invert ? "heller" : "dunkler"} ist als {threshold}, wird Form</span>
            <input type="range" min={10} max={245} step={5} value={threshold} aria-label="Grenze zwischen hell und dunkel" onChange={(e) => setThreshold(Number(e.target.value))} />
          </label>
          <label className="fnx-design-check"><input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />Hell und dunkel tauschen</label>
        </>
      )}
      {busy && <p role="status" className="fnx-trace-note">Wird nachgezeichnet …</p>}
      {message && <p role="alert" className="fnx-trace-note">{message}</p>}
      {traced && (
        <>
          <svg className="fnx-trace-preview" role="img" aria-label={`Nachgezeichnet: ${traced.label}`}
            viewBox={traced.ratio >= 1 ? `0 ${50 - 50 * traced.ratio} ${100 * traced.ratio} ${100 * traced.ratio}` : `${50 * traced.ratio - 50} 0 100 100`}>
            <path d={path} fill="currentColor" fillRule="evenodd" />
          </svg>
          <Button size="sm" variant="primary" disabled={disabled || busy} onClick={() => onPick({ label: traced.label, loops: traced.loops, ratio: traced.ratio })}>Einfügen</Button>
        </>
      )}
    </div>
  );
}
