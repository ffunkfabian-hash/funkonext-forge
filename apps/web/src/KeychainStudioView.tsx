import React from "react";
import {
  MAX_TAG_TEXT, TAG_BODY_PROFILES, TAG_BOUNDS, TAG_PROBE_STEPS, paracordWorkshopUrl, tagEyeProbe, TAG_WORD_BOUNDS, dockTagMounts, flatTagThickness, hasFixedBody, isTagRelief, isTagText, normalizeTagEdges, normalizeTagLayers, normalizeTagWord, scaleTagEdges, scaleTagLayers, type TagLayer,
} from "@funkonext/contracts";
import { Badge, Button, Card, NumberField, ParameterField, resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { FontPicker } from "./FontPicker.js";
import { KeychainDesigner, LayerContent, TAG_COLOR_LABELS, type TagGeometry } from "./KeychainDesigner.js";
import { KeychainEdgeFields } from "./KeychainEdges.js";
import { KeychainMountFields, withoutMounts } from "./KeychainMount.js";
import { KeychainRearFields } from "./KeychainRear.js";
import { KeychainSurpriseFields, fetchSurprise, randomSeed } from "./KeychainSurprise.js";
import { ReliefField } from "./ReliefField.js";
import { PrinterMaterialPicker } from "./PrinterMaterialPicker.js";
import { apiRequest } from "./api.js";
import { tagBodyBounds } from "./keychain-adapter.js";

type Params = Record<string, any>;

export function KeychainCreateView({ onCreated, onBack }: { onCreated: (projectId: string) => void; onBack: () => void }) {
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    apiRequest("/keychain-tags/templates")
      .then((res) => setTemplates(res.items || []))
      .catch((err: any) => setError(err.message));
  }, []);

  const start = async (tpl: any) => {
    setBusyId(tpl.templateId);
    setError("");
    try {
      const created = await apiRequest("/projects", {
        method: "POST",
        body: JSON.stringify({ title: tpl.title, moduleId: "keychain-tags", parameters: tpl.parameters }),
      });
      onCreated(created.projectId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const surprise = async () => {
    setBusyId("surprise");
    setError("");
    try {
      const { parameters } = await fetchSurprise(randomSeed());
      const created = await apiRequest("/projects", { method: "POST", body: JSON.stringify({ title: parameters.name, moduleId: "keychain-tags", parameters }) });
      onCreated(created.projectId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const card = (tpl: any, label: string) => (
    <Card key={tpl.templateId} className="fnx-card--interactive">
      <div style={{ display: "grid", gap: 10 }}>
        <div className="fnx-preview-box">
          <img src={resolveThumbnailUrl(tpl, "studio")} alt="" loading="lazy" decoding="async" />
        </div>
        <h3 style={{ margin: 0 }}>{tpl.title}</h3>
        <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
        <Button variant="primary" disabled={busyId === tpl.templateId} onClick={() => start(tpl)}>
          {busyId === tpl.templateId ? "Wird angelegt …" : label}
        </Button>
      </div>
    </Card>
  );
  const isOwn = (t: any) => t.subcategory === "Selbst gestalten";
  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div>
        <Button size="sm" title="Zurück zu Mein Studio" onClick={onBack}>← Zurück</Button>
        <h1 style={{ margin: "10px 0 4px" }}>Schlüsselanhänger</h1>
        <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
          Namen und Wörter, eigene Formen oder eines der fertigen Motive. Farben, Text und Größe passt du danach an.
        </p>
      </div>
      {error && <Card role="alert">{error}</Card>}
      <section aria-labelledby="own-tags" style={{ display: "grid", gap: 10 }}>
        <h2 id="own-tags" style={{ margin: 0, fontSize: 20 }}>Selbst gestalten</h2>
        <div className="fnx-grid fnx-grid-3">
          {templates.filter(isOwn).map((t) => card(t, "Loslegen →"))}
          <Card>
            <div style={{ display: "grid", gap: 10 }}>
              <div className="fnx-preview-box">
                <img src={resolveThumbnailUrl({ slug: "anhaenger-forge-tessella" }, "collection")} alt="" loading="lazy" decoding="async" />
              </div>
              <h3 style={{ margin: 0 }}>Überrasch mich</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                Der Zufall wählt aus 32 Grundformen, neun Mustern und sechs Farbwelten. Im Editor würfelst du weiter und hältst fest, was dir gefällt.
              </p>
              <Button variant="primary" disabled={busyId === "surprise"} onClick={() => void surprise()}>{busyId === "surprise" ? "Wird gewürfelt …" : "Überrasch mich →"}</Button>
            </div>
          </Card>
          <Card>
            <div style={{ display: "grid", gap: 10, justifyItems: "start" }}>
              <Badge tone="ok">Über 1.000 Vorlagen</Badge>
              <h3 style={{ margin: 0 }}>Fertige Motive im Katalog</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
                Tiere, Pflanzen, Sport, Werkstatt, Industrial Shield, FORGE Klassiker, QR-Anhänger und praktische Helfer.
              </p>
              <a className="fnx-btn" href={`/collections?category=${encodeURIComponent("Schlüsselanhänger")}`}>Im Katalog stöbern →</a>
            </div>
          </Card>
        </div>
      </section>
      <section aria-labelledby="ready-tags" style={{ display: "grid", gap: 10 }}>
        <h2 id="ready-tags" style={{ margin: 0, fontSize: 20 }}>Namen und Schriftzüge</h2>
        <div className="fnx-grid fnx-grid-3">{templates.filter((t) => !isOwn(t)).map((t) => card(t, "Vorlage anpassen →"))}</div>
      </section>
    </div>
  );
}

const ColorField = ({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (hex: string) => void }) => (
  <ParameterField id={id} label={label}>
    <input id={id} type="color" className="fnx-input" style={{ padding: 4 }} value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />
  </ParameterField>
);

/** A strip to try the key ring on before the tag itself is printed. It becomes a project of its own. */
function KeychainEyeProbe({ params, onOpenProject }: { params: Params; onOpenProject: (projectId: string) => void }) {
  const [step, setStep] = React.useState<number>(TAG_PROBE_STEPS[1]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const probe = tagEyeProbe(params as any, step);
  if (!probe) return null;
  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const created = await apiRequest("/projects", { method: "POST", body: JSON.stringify({ title: probe.name, moduleId: "keychain-tags", parameters: probe }) });
      onOpenProject(created.projectId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const mm = (v: number) => String(v).replace(".", ",");
  return (
    <div className="fnx-tag-probe">
      <strong>Passprobe für die Öse</strong>
      <p className="fnx-design-note">
        Ein kleiner Streifen mit der Öse in drei Größen: wie eingestellt, {mm(step)} mm und {mm(Math.round(step * 20) / 10)} mm größer.
        Druck ihn mit denselben Einstellungen, probier deinen Ring und stell danach die Größe ein, die passt.
      </p>
      <div className="fnx-tag-probe-row">
        <ParameterField id="tag-probe-step" label="Schritt">
          <select id="tag-probe-step" className="fnx-select" value={step} onChange={(e) => setStep(Number(e.target.value))}>
            {TAG_PROBE_STEPS.map((s) => <option key={s} value={s}>{mm(s)} mm</option>)}
          </select>
        </ParameterField>
        <Button disabled={busy} onClick={() => void create()}>{busy ? "Wird angelegt …" : "Passprobe anlegen"}</Button>
      </div>
      {error && <p role="alert" className="fnx-design-note">{error}</p>}
    </div>
  );
}

/** Opens the Paracord workshop with the eye of the tag, which then says whether two cords go through side by side. */
function KeychainParacordLink({ params }: { params: Params }) {
  const href = paracordWorkshopUrl(params as any);
  if (!href) return null;
  return (
    <p className="fnx-design-note">
      Paracord statt Ring?{" "}
      <a href={href} target="_blank" rel="noopener">Paracord-Werkstatt</a> öffnen – sie prüft die Öse für zwei Stränge nebeneinander.
    </p>
  );
}

/** All settings of a key tag, for members and guests alike; only members get `onOpenProject` and with it a fit test. */
export function KeychainParameterPanel({ params: stored, geometry, onChange, onOpenProject }: { params: Params; geometry?: TagGeometry; onChange: (next: Params) => void; onOpenProject?: (projectId: string) => void }) {
  // Projects can also be created through the interface for programs, with anything in them
  const params = React.useMemo<Params>(() => ({
    ...stored,
    family: stored.family === "design" ? "design" : "word",
    layers: normalizeTagLayers(stored.layers),
    word: normalizeTagWord(stored.word),
    edges: normalizeTagEdges(stored.edges),
    colors: ["#26364E", "#77C8BF", "#FFF1D5"].map((hex, i) => (Array.isArray(stored.colors) && typeof stored.colors[i] === "string" ? stored.colors[i] : hex)),
  }), [stored]);
  const set = (changes: Params) => onChange({ ...params, ...changes });
  const setWord = (changes: Params) => set({ word: { ...params.word, ...changes } });
  const word = params.word as Record<string, any>;
  const layers = params.layers as TagLayer[];
  const isWord = params.family === "word";

  // Plain functions, not components: a component defined here would lose the focus on every key press
  const number = (key: keyof typeof TAG_BOUNDS, label: string) => (
    <ParameterField id={`tag-${key}`} label={label}>
      <NumberField id={`tag-${key}`} {...TAG_BOUNDS[key]} unit="mm" value={Number(params[key])} onValue={(v) => set({ [key]: v })} />
    </ParameterField>
  );
  const wordNumber = (key: keyof typeof TAG_WORD_BOUNDS, label: string) => (
    <ParameterField id={`tag-${key}`} label={label}>
      <NumberField id={`tag-${key}`} {...TAG_WORD_BOUNDS[key]} unit="mm" value={Number(word[key])} onValue={(v) => setWord({ [key]: v })} />
    </ParameterField>
  );
  const wordSelect = (key: string, label: string, options: ReadonlyArray<readonly [string, string]>) => (
    <ParameterField id={`tag-${key}`} label={label}>
      <select id={`tag-${key}`} className="fnx-select" value={word[key]} onChange={(e) => setWord({ [key]: e.target.value })}>
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </ParameterField>
  );
  const wordCheck = (key: string, label: string) => (
    <label key={key} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}>
      <input type="checkbox" checked={word[key] === true} onChange={(e) => setWord({ [key]: e.target.checked })} />
      <span>{label}</span>
    </label>
  );

  const shown = layers.filter((l) => !l.hidden);
  const content = shown.filter((l) => isTagText(l) || l.qr !== undefined);
  const ring = isWord ? undefined : shown.find((l) => l.op === "cut" && l.role === "bore" && Math.abs(l.w - l.h) < 0.01);
  const body = tagBodyBounds(withoutMounts(layers));
  const width = Math.round((body.x1 - body.x0) * 10) / 10;
  const ownColors = [...new Set(shown.flatMap((l) => [l.color, l.qr !== undefined ? l.ink : undefined]).filter((c): c is string => Boolean(c)))];

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PrinterMaterialPicker
        printerProfileId={params.printerProfileId}
        materialId={params.materialId}
        onPrinterChange={(v) => set({ printerProfileId: v })}
        onMaterialChange={(v) => set({ materialId: v })}
      />
      <KeychainDesigner params={params} geometry={geometry ?? null} onChange={onChange} />
      <KeychainSurpriseFields params={params} onChange={onChange} />

      {isWord && (
        <>
          <ParameterField id="tag-word" label="Text">
            <input id="tag-word" className="fnx-input" maxLength={MAX_TAG_TEXT} value={word.text} onChange={(e) => setWord({ text: e.target.value })} />
          </ParameterField>
          <FontPicker id="tag-font" value={word.fontId} onChange={(fontId) => setWord({ fontId })} />
          <div className="fnx-grid fnx-grid-2">
            {wordSelect("base", "Grundform", [["contour", "Folgt den Buchstaben"], ["capsule", "Kapsel"], ["plate", "Rechteckige Platte"]])}
            {wordSelect("eye", "Öse", [["left", "Links"], ["top", "Oben"], ["none", "Ohne"]])}
            {wordNumber("heightMm", "Schrifthöhe")}
            {wordNumber("marginMm", "Rand um die Schrift")}
            {word.eye !== "none" && wordNumber("eyeMm", "Loch der Öse")}
          </div>
          {wordCheck("border", "Farbige Linie am Rand")}
          {wordCheck("underline", "Unterstreichen")}
          {wordCheck("strike", "Durchstreichen")}
        </>
      )}

      {(isWord || shown.some(isTagRelief) || params.flatMarking === true) && (
        <ReliefField
          id="tag-relief" params={params}
          onChange={(next) => onChange(next.flatMarking ? { ...next, thicknessMm: Math.max(Number(next.thicknessMm), flatTagThickness({ family: next.family, layers })) } : next)}
        />
      )}

      {content.slice(0, 4).map((layer) => (
        <LayerContent key={layer.id} layer={layer} idPrefix={`tag-${layer.id}`} params={params} onChange={onChange} />
      ))}

      <div className="fnx-grid fnx-grid-2">
        {!isWord && width > 0 && !hasFixedBody(layers) && (
          <ParameterField id="tag-width" label="Breite" hint="Öse, Bohrungen und Skalen behalten ihr Maß.">
            <NumberField id="tag-width" min={15} max={180} step={1} unit="mm" value={width} onValue={(v) => set({ layers: dockTagMounts(layers, scaleTagLayers(layers, v / width)), edges: scaleTagEdges(params.edges, v / width) })} />
          </ParameterField>
        )}
        {ring && (
          <ParameterField id="tag-ring" label="Loch der Öse">
            <NumberField id="tag-ring" min={3} max={20} step={0.5} unit="mm" value={ring.w} onValue={(v) => set({ layers: layers.map((l) => (l.id === ring.id ? { ...l, w: v, h: v } : l)) })} />
          </ParameterField>
        )}
        {number("thicknessMm", "Dicke")}
        <ParameterField id="tag-profile" label="Kanten">
          <select id="tag-profile" className="fnx-select" value={params.bodyProfile} onChange={(e) => set({ bodyProfile: e.target.value })}>
            {TAG_BODY_PROFILES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </ParameterField>
        {params.bodyProfile === "flat" && number("bevelMm", "Fase an den Kanten")}
        {!isWord && number("eyeClearanceMm", "Freier Ring um die Öse")}
      </div>

      {onOpenProject && <KeychainEyeProbe params={params} onOpenProject={onOpenProject} />}
      <KeychainParacordLink params={params} />

      <KeychainEdgeFields params={params} geometry={geometry ?? null} onChange={onChange} />
      <KeychainMountFields params={params} onChange={onChange} />
      <KeychainRearFields params={params} geometry={geometry ?? null} onChange={onChange} />

      <div className="fnx-grid fnx-grid-2">
        {(params.colors as string[]).map((hex, i) => (
          <ColorField key={i} id={`tag-color-${i + 1}`} label={TAG_COLOR_LABELS[i]!} value={hex} onChange={(v) => set({ colors: params.colors.map((c: string, n: number) => (n === i ? v : c)) })} />
        ))}
        {ownColors.slice(0, 6).map((hex, i) => (
          <ColorField
            key={`own-${i}`} id={`tag-own-${i + 1}`} label={`Weitere Farbe ${i + 1}`} value={hex}
            onChange={(v) => set({ layers: layers.map((l) => ({ ...l, ...(l.color === hex ? { color: v } : {}), ...(l.ink === hex ? { ink: v } : {}) })) })}
          />
        ))}
      </div>

      <p style={{ margin: 0, fontSize: 12.5, color: "var(--fnx-text-muted)", lineHeight: 1.5 }}>
        Ohne Stützen drucken, die flache Seite liegt unten. Kleine Teile gehören nicht in die Hände von Kindern unter 3 Jahren.
      </p>
    </div>
  );
}
