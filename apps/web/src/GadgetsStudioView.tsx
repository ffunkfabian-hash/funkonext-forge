import React from "react";
import { GADGET_BODIES, GADGET_PARAMETER_BOUNDS, GADGET_SIZE_BOUNDS, SLIDE_COINS, SLIDE_GRIPS, gadgetBody } from "@funkonext/contracts";
import { NumberField, resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { TextFontField } from "./FontPicker.js";
import { apiRequest } from "./api.js";
import { SYMBOL_OPTIONS } from "./symbol-options.js";
import { PrinterMaterialPicker } from "./PrinterMaterialPicker.js";

const FAMILY_LABELS: Record<string, string> = {
  dice_d6: "🎲 Spielwürfel D6",
  chess_piece: "♞ 3D-Schachfigur",
  shopping_token: "🛒 Einkaufswagen-Chip",
  whistle: "📣 3D-Signalpfeife",
  gyro_fidget: "🌀 Gyro-Fidget",
  pocket_stand: "📱 Handyständer & Kabel",
  coin_slide: "🪙 Chip mit Schiebehalter",
  body: "🚀 3D-Körper & Miniaturen",
};

const CARRY_LABELS: Record<string, string> = {
  removable_holder: "Herausnehmbarer Schlüssel-Halter",
  standalone: "Reines 3D-Objekt (Solo)",
  holder_only: "Nur Ersatz-Halter",
  fixed_ring: "Mit fester Öse",
};

const FAMILY_TIPS: Record<string, string> = {
  dice_d6:
    "FDM-Tipp (Würfel): Gegenüberliegende Seiten ergeben immer 7 (1↔6, 2↔5, 3↔4). 0 % Support nötig! Im Modus „Herausnehmbarer Halter“ druckt daneben ein federnder Snap-Käfig mit Daumen-Auswurfloch — Würfel rausnehmen, würfeln, wieder einklicken.",
  chess_piece:
    "FDM-Tipp (Schach): Alle 6 Staunton-Figuren (Bauer bis König) sind strikt ≤ 45° supportfrei konstruiert. Optional mit 1-Cent-, 2-Cent- oder M6-Muttern-Gewichtstasche im Boden. Der abnehmbare Sockel-Caddy lässt die Figur sauber aufs Brett stellen!",
  shopping_token:
    "FDM-Tipp (Einkaufs-Chip): Exakte EU-Münzmaße (1 € / 2 € / 0,50 €), damit nichts im Wagen klemmt. Der Quick-Release-Caddy hält den Chip sicher am Schlüsselbund und gibt ihn per Daumendruck sofort frei.",
  whistle:
    "FDM-Tipp (Signalpfeife): Druckt flach auf der Seite, ganz ohne Stützen. Stelle mindestens 3 Wandlinien ein, damit die Resonanzkammer luftdicht ist und richtig laut pfeift.",
  gyro_fidget:
    "FDM-Tipp (Gyro-Fidget): In einem Stück gedruckt. Bei 0,38 mm Spiel drehen die Kugel-Ringe direkt nach dem Abkühlen frei, ohne auseinanderzufallen. Der optionale C-Clip hält den Fidget am Schlüsselbund.",
  pocket_stand:
    "FDM-Tipp (Handyständer): Druckt liegend auf der Seite für maximale Biegefestigkeit (Schichtlinien quer zur Last). Mit abziehbarem Schlüssel-Sleeve & Kabelwickler-Kerbe auf der Rückseite.",
  coin_slide:
    "Beide Teile flach und ohne Stützen drucken, am besten aus PETG: Die Schienen federn bei jedem Einschieben. Klemmt der Chip, gib seitlich 0,05 mm mehr Spiel. Wackelt er, nimm die festere Haltekraft.",
  body: "Mit 3 Wandlinien und 15 % Füllung drucken. Die Farben sind eigene Teile und liegen im 3MF schon richtig zusammen.",
};

const ICON_OPTIONS = [...SYMBOL_OPTIONS, ["none", "Kein Symbol"] as const];

export function GadgetsCreateView({
  onCreated,
  onBack,
}: {
  onCreated: (projectId: string) => void;
  onBack: () => void;
}) {
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [familyFilter, setFamilyFilter] = React.useState("all");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    apiRequest("/gadgets-3d/templates")
      .then((res) => setTemplates(res.items || []))
      .catch((err: any) => setError(err.message));
  }, []);

  const startTemplate = async (tpl: any) => {
    setBusyId(tpl.templateId);
    setError("");
    try {
      const created = await apiRequest("/projects", {
        method: "POST",
        body: JSON.stringify({
          title: tpl.title,
          moduleId: "gadgets-3d",
          parameters: tpl.parameters,
        }),
      });
      onCreated(created.projectId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const visible =
    familyFilter === "all" ? templates : templates.filter((t) => t.parameters?.gadgetFamily === familyFilter);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div>
        <Button size="sm" title="Zurück zu Mein Studio" onClick={onBack}>← Zurück</Button>
        <h1 style={{ margin: "10px 0 4px" }}>3D-Körper &amp; Gadgets</h1>
        <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
          Spielwürfel, Schachfiguren, Einkaufschips, Signalpfeifen, Gyro-Fidgets, Handyständer und Miniaturen. Fast alle drucken ohne Stützen, auf Wunsch mit Halter oder Öse für den Schlüsselbund.
        </p>
      </div>

      <div className="fnx-filter-bar" role="group" aria-label="Gadget-Familien">
        <Button size="sm" aria-pressed={familyFilter === "all"} variant={familyFilter === "all" ? "primary" : "default"} onClick={() => setFamilyFilter("all")}>
          Alle ({templates.length})
        </Button>
        {Object.entries(FAMILY_LABELS).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            aria-pressed={familyFilter === id}
            variant={familyFilter === id ? "primary" : "default"}
            onClick={() => setFamilyFilter(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      {error && <Card role="alert">{error}</Card>}

      <div className="fnx-grid fnx-grid-3">
        {visible.map((tpl) => (
          <Card key={tpl.templateId} className="fnx-card--interactive">
            <div style={{ display: "grid", gap: 10 }}>
              <div className="fnx-preview-box">
                <img
                  src={resolveThumbnailUrl(tpl, "studio")}
                  alt={`3D-Vorschau: ${tpl.title}`}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <Badge tone="ok">{FAMILY_LABELS[tpl.parameters.gadgetFamily] || tpl.parameters.gadgetFamily}</Badge>
                <Badge>{CARRY_LABELS[tpl.parameters.carryMode] || tpl.parameters.carryMode}</Badge>
              </div>
              <h3 style={{ margin: "2px 0 0" }}>{tpl.title}</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
              <Button variant="primary" disabled={busyId === tpl.templateId} onClick={() => startTemplate(tpl)}>
                {busyId === tpl.templateId ? "Wird angelegt …" : "Vorlage anpassen →"}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function GadgetsParameterPanel({
  params,
  onChange,
}: {
  params: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
}) {
  const setField = (key: string, val: unknown) => onChange({ ...params, [key]: val });
  const setMat = (key: string, val: string) =>
    onChange({ ...params, materials: { ...(params.materials || {}), [key]: val } });

  const family = String(params.gadgetFamily || "dice_d6");
  const carry = family === "body" && params.carryMode !== "standalone" ? "fixed_ring" : String(params.carryMode || "removable_holder");
  const body = gadgetBody(params.bodyKind);
  const coin = SLIDE_COINS.find((c) => c.diameterMm === params.coinDiameterMm && c.thicknessMm === params.coinThicknessMm);
  const number = (key: keyof typeof GADGET_PARAMETER_BOUNDS, label: string, fallback: number, unit = "mm", hint?: string) => (
    <ParameterField id={`g3d-${key}`} label={label} hint={hint}>
      <NumberField id={`g3d-${key}`} {...GADGET_PARAMETER_BOUNDS[key]} unit={unit} value={params[key] ?? fallback} onValue={(v) => setField(key, v)} />
    </ParameterField>
  );

  const handleFamilyChange = (nextFamily: string) => {
    onChange({
      ...params,
      gadgetFamily: nextFamily,
      // Bodies have a ring instead of a holder
      ...(nextFamily === "body" ? { carryMode: carry === "standalone" ? "standalone" : "fixed_ring" } : carry === "fixed_ring" ? { carryMode: "removable_holder" } : {}),
      sizeMm: GADGET_SIZE_BOUNDS[nextFamily as keyof typeof GADGET_SIZE_BOUNDS]?.defaultValue ?? 20,
    });
  };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PrinterMaterialPicker
        printerProfileId={params.printerProfileId}
        materialId={params.materialId}
        onPrinterChange={(v) => setField("printerProfileId", v)}
        onMaterialChange={(v) => setField("materialId", v)}
      />

      <ParameterField id="g3d-family" label="3D-Gadget-Familie">
        <select id="g3d-family" className="fnx-select" value={family} onChange={(e) => handleFamilyChange(e.target.value)}>
          <option value="dice_d6">🎲 Spielwürfel D6 (6 echte Seiten)</option>
          <option value="chess_piece">♞ Schachfigur (alle 6 Staunton-Figuren)</option>
          <option value="shopping_token">🛒 Einkaufswagen-Chip (1 € / 2 € / 0,50 €)</option>
          <option value="whistle">📣 3D-Signalpfeife (Kugellos, FDM-Akustik)</option>
          <option value="gyro_fidget">🌀 Gyro-Fidget (2–3 Ringe)</option>
          <option value="pocket_stand">📱 Taschen-Handyständer &amp; Kabelwickler</option>
          <option value="coin_slide">🪙 Einkaufschip mit Schiebehalter</option>
          <option value="body">🚀 3D-Körper und Miniaturen (29 Formen)</option>
        </select>
      </ParameterField>

      <ParameterField
        id="g3d-carry"
        label="Anwendung & Schlüsselanhänger-Modus"
        hint={family === "body" ? undefined : "Im Modus „Herausnehmbarer Halter“ bleibt das eigentliche 3D-Objekt ohne störende Öse 100 % benutzbar!"}
      >
        <select id="g3d-carry" className="fnx-select" value={carry} onChange={(e) => setField("carryMode", e.target.value)}>
          {family === "body" ? (
            <option value="fixed_ring">🔑 Mit fester Öse</option>
          ) : (
            <>
              <option value="removable_holder">🔑 Objekt mit herausnehmbarem Halter (2 Teile)</option>
              <option value="holder_only">🧩 Nur den Ersatz-Halter / Käfig drucken</option>
            </>
          )}
          <option value="standalone">✨ Reines 3D-Objekt (Solo ohne Anhänger)</option>
        </select>
      </ParameterField>

      {/* Family-specific precision controls */}
      {family === "dice_d6" && (
        <>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="g3d-dice-size" label="Würfel-Kantenlänge (mm)">
              <NumberField id="g3d-dice-size" min={GADGET_SIZE_BOUNDS.dice_d6.min} max={GADGET_SIZE_BOUNDS.dice_d6.max} step={GADGET_SIZE_BOUNDS.dice_d6.step} unit="mm" value={params.sizeMm ?? 18} onValue={(v) => setField("sizeMm", v)} />
            </ParameterField>
            <ParameterField id="g3d-dice-style" label="Seiten-Design">
              <select
                id="g3d-dice-style"
                className="fnx-select"
                value={params.diceStyle || "pips"}
                onChange={(e) => setField("diceStyle", e.target.value)}
              >
                <option value="pips">Klassische Würfel-Augen</option>
                <option value="numerals">Gravierte Ziffern (1–6)</option>
              </select>
            </ParameterField>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={params.inlayAccent !== false}
              onChange={(e) => setField("inlayAccent", e.target.checked)}
            />
            <span>Separate Mehrfarb-Einlage für Augen/Ziffern (Mehrfarbdruck)</span>
          </label>
        </>
      )}

      {family === "chess_piece" && (
        <>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="g3d-chess-role" label="Schachfigur">
              <select
                id="g3d-chess-role"
                className="fnx-select"
                value={params.chessRole || "knight"}
                onChange={(e) => setField("chessRole", e.target.value)}
              >
                <option value="pawn">♟ Bauer (Pawn)</option>
                <option value="rook">♜ Turm (Rook · 6 Zinnen)</option>
                <option value="knight">♞ Springer (Knight · 3D-Kopf)</option>
                <option value="bishop">♝ Läufer (Bishop · 45°-Mitra)</option>
                <option value="queen">♛ Dame (Queen · 8-Zacken-Krone)</option>
                <option value="king">♚ König (King · 45°-Kreuz)</option>
              </select>
            </ParameterField>
            <ParameterField id="g3d-chess-size" label="Sockel-Ø (mm)">
              <NumberField id="g3d-chess-size" min={GADGET_SIZE_BOUNDS.chess_piece.min} max={GADGET_SIZE_BOUNDS.chess_piece.max} step={GADGET_SIZE_BOUNDS.chess_piece.step} unit="mm" value={params.sizeMm ?? 24} onValue={(v) => setField("sizeMm", v)} />
            </ParameterField>
          </div>
          <ParameterField id="g3d-chess-weight" label="Optionale Gewichtstasche im Boden">
            <select
              id="g3d-chess-weight"
              className="fnx-select"
              value={params.weightPocket || "none"}
              onChange={(e) => setField("weightPocket", e.target.value)}
            >
              <option value="none">Keine Gewichtstasche (massiver Boden)</option>
              <option value="coin_1ct">1-Cent-Münze (Ø 16,7 × 2,0 mm)</option>
              <option value="coin_2ct">2-Cent-Münze (Ø 19,2 × 2,0 mm)</option>
              <option value="m6_nut">M6-Sechskantmutter (SW 10 × 5,2 mm)</option>
            </select>
          </ParameterField>
        </>
      )}

      {family === "shopping_token" && (
        <>
          <div className="fnx-grid fnx-grid-2">
            <ParameterField id="g3d-coin" label="Münzgröße (Einkaufswagen)">
              <select
                id="g3d-coin"
                className="fnx-select"
                value={params.coinStandard || "eur_1"}
                onChange={(e) => setField("coinStandard", e.target.value)}
              >
                <option value="eur_1">1 € (Ø 23,25 × 2,33 mm)</option>
                <option value="eur_2">2 € (Ø 25,75 × 2,20 mm)</option>
                <option value="eur_50ct">0,50 € (Ø 24,25 × 2,38 mm)</option>
              </select>
            </ParameterField>
            <ParameterField id="g3d-tok-mono" label="Monogramm (optional, max 4)">
              <input
                id="g3d-tok-mono"
                className="fnx-input"
                maxLength={4}
                placeholder="Leer = Symbol"
                value={params.monogramText || ""}
                onChange={(e) => setField("monogramText", e.target.value)}
              />
            </ParameterField>
          </div>
          <ParameterField id="g3d-tok-icon" label="Chip-Symbol (wenn Monogramm leer)">
            <select id="g3d-tok-icon" className="fnx-select" value={params.iconId || "heart"} onChange={(e) => setField("iconId", e.target.value)}>
              {ICON_OPTIONS.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </ParameterField>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={params.inlayAccent !== false}
              onChange={(e) => setField("inlayAccent", e.target.checked)}
            />
            <span>Bündige 2-Farb-Einlage im Chip (3MF)</span>
          </label>
        </>
      )}

      {family === "whistle" && (
        <div className="fnx-grid fnx-grid-3">
          <ParameterField id="g3d-wh-len" label="Länge (mm)">
            <NumberField id="g3d-wh-len" min={GADGET_SIZE_BOUNDS.whistle.min} max={GADGET_SIZE_BOUNDS.whistle.max} step={GADGET_SIZE_BOUNDS.whistle.step} unit="mm" value={params.sizeMm ?? 52} onValue={(v) => setField("sizeMm", v)} />
          </ParameterField>
          <ParameterField id="g3d-wh-w" label="Breite (mm)">
            <NumberField id="g3d-wh-w" {...GADGET_PARAMETER_BOUNDS.whistleWidthMm} unit="mm" value={params.whistleWidthMm ?? 18} onValue={(v) => setField("whistleWidthMm", v)} />
          </ParameterField>
          <ParameterField id="g3d-wh-txt" label="Gravur">
            <input id="g3d-wh-txt" className="fnx-input" maxLength={8} placeholder="z. B. SOS" value={params.monogramText || ""} onChange={(e) => setField("monogramText", e.target.value)} />
          </ParameterField>
        </div>
      )}

      {family === "gyro_fidget" && (
        <>
          <div className="fnx-grid fnx-grid-3">
            <ParameterField id="g3d-gy-d" label="Außen-Ø (mm)">
              <NumberField id="g3d-gy-d" min={GADGET_SIZE_BOUNDS.gyro_fidget.min} max={GADGET_SIZE_BOUNDS.gyro_fidget.max} step={GADGET_SIZE_BOUNDS.gyro_fidget.step} unit="mm" value={params.sizeMm ?? 44} onValue={(v) => setField("sizeMm", v)} />
            </ParameterField>
            <ParameterField id="g3d-gy-r" label="Ringe">
              <select id="g3d-gy-r" className="fnx-select" value={params.ringCount ?? 3} onChange={(e) => setField("ringCount", Number(e.target.value))}>
                <option value={2}>2 Ringe</option>
                <option value={3}>3 Ringe</option>
              </select>
            </ParameterField>
            <ParameterField id="g3d-gy-cl" label="Lagerspiel (mm)">
              <NumberField id="g3d-gy-cl" {...GADGET_PARAMETER_BOUNDS.gyroClearanceMm} unit="mm" value={params.gyroClearanceMm ?? 0.38} onValue={(v) => setField("gyroClearanceMm", v)} />
            </ParameterField>
          </div>
          <ParameterField id="g3d-gy-icon" label="Zentrum-Symbol">
            <select id="g3d-gy-icon" className="fnx-select" value={params.iconId || "bolt"} onChange={(e) => setField("iconId", e.target.value)}>
              {ICON_OPTIONS.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </ParameterField>
        </>
      )}

      {family === "pocket_stand" && (
        <>
          <div className="fnx-grid fnx-grid-3">
            <ParameterField id="g3d-st-l" label="Länge (mm)">
              <NumberField id="g3d-st-l" min={GADGET_SIZE_BOUNDS.pocket_stand.min} max={GADGET_SIZE_BOUNDS.pocket_stand.max} step={GADGET_SIZE_BOUNDS.pocket_stand.step} unit="mm" value={params.sizeMm ?? 64} onValue={(v) => setField("sizeMm", v)} />
            </ParameterField>
            <ParameterField id="g3d-st-slot" label="Hüllen-Schlitz (mm)">
              <NumberField id="g3d-st-slot" {...GADGET_PARAMETER_BOUNDS.slotWidthMm} unit="mm" value={params.slotWidthMm ?? 12} onValue={(v) => setField("slotWidthMm", v)} />
            </ParameterField>
            <ParameterField id="g3d-st-tilt" label="Neigung (°)">
              <NumberField id="g3d-st-tilt" {...GADGET_PARAMETER_BOUNDS.tiltAngleDeg} unit="°" value={params.tiltAngleDeg ?? 65} onValue={(v) => setField("tiltAngleDeg", v)} />
            </ParameterField>
          </div>
          <ParameterField id="g3d-st-txt" label="Seitliche Gravur (optional)">
            <input id="g3d-st-txt" className="fnx-input" maxLength={8} placeholder="z. B. FORGE" value={params.monogramText || ""} onChange={(e) => setField("monogramText", e.target.value)} />
          </ParameterField>
        </>
      )}

      {family === "coin_slide" && (
        <>
          <ParameterField id="g3d-slide-coin" label="Münze">
            <select
              id="g3d-slide-coin" className="fnx-select" value={coin?.id ?? "own"}
              onChange={(e) => {
                const next = SLIDE_COINS.find((c) => c.id === e.target.value);
                if (next) onChange({ ...params, coinDiameterMm: next.diameterMm, coinThicknessMm: next.thicknessMm });
              }}
            >
              {SLIDE_COINS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              {!coin && <option value="own">Eigene Maße</option>}
            </select>
          </ParameterField>
          <div className="fnx-grid fnx-grid-2">
            {number("coinDiameterMm", "Durchmesser der Münze", 23.25)}
            {number("coinThicknessMm", "Dicke der Münze", 2.33)}
            <ParameterField id="g3d-slide-grip" label="Haltekraft">
              <select id="g3d-slide-grip" className="fnx-select" value={params.slideGrip || "standard"} onChange={(e) => setField("slideGrip", e.target.value)}>
                {Object.entries(SLIDE_GRIPS).map(([id, g]) => <option key={id} value={id}>{g.label}</option>)}
              </select>
            </ParameterField>
            {number("coinSideClearanceMm", "Spiel seitlich", 0.28)}
            {number("coinTopClearanceMm", "Spiel nach oben", 0.35)}
            {number("ringMm", "Loch der Öse", 5.5)}
            {number("ringLengthMm", "Länge der Öse", 5.5, "mm", "Länger als das Loch ergibt ein Langloch für Bänder.")}
            <ParameterField id="g3d-slide-text" label="Kurzer Text" hint="Höchstens 3 Zeichen, leer zeigt das Symbol.">
              <input id="g3d-slide-text" className="fnx-input" maxLength={3} value={params.monogramText || ""} onChange={(e) => setField("monogramText", e.target.value)} />
            </ParameterField>
            <ParameterField id="g3d-slide-icon" label="Symbol">
              <select id="g3d-slide-icon" className="fnx-select" value={params.iconId || "star"} onChange={(e) => setField("iconId", e.target.value)}>
                {ICON_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </ParameterField>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, cursor: "pointer" }}>
            <input type="checkbox" checked={params.inlayAccent !== false} onChange={(e) => setField("inlayAccent", e.target.checked)} />
            <span>Motiv in eigener Farbe einlegen, sonst bleibt es vertieft</span>
          </label>
        </>
      )}

      {family === "body" && (
        <>
          <ParameterField id="g3d-body" label="Form" hint={body.printHint}>
            <select id="g3d-body" className="fnx-select" value={body.id} onChange={(e) => setField("bodyKind", e.target.value)}>
              {GADGET_BODIES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          </ParameterField>
          <div className="fnx-grid fnx-grid-2">
            {!body.fixedSize && number("bodyScalePct", "Größe", 100, "%")}
            {carry !== "standalone" && number("ringMm", "Loch der Öse", 5.5)}
          </div>
        </>
      )}

      <TextFontField id="g3d-font" params={params} show={["coin_slide", "shopping_token", "whistle", "pocket_stand"].includes(family) && Boolean(params.monogramText)} onChange={onChange} />

      {carry !== "standalone" && family !== "body" && family !== "coin_slide" && (
        <ParameterField
          id="g3d-hcl"
          label="Snap-Halter Spiel je Seite (mm)"
          hint="0,28–0,35 mm empfohlen für sicheres Einrasten und leichtes Herausnehmen."
        >
          <NumberField id="g3d-hcl" {...GADGET_PARAMETER_BOUNDS.holderClearanceMm} unit="mm" value={params.holderClearanceMm ?? 0.3} onValue={(v) => setField("holderClearanceMm", v)} />
        </ParameterField>
      )}

      <div className="fnx-grid fnx-grid-3">
        <ParameterField id="g3d-c1" label="Objekt-Farbe">
          <input id="g3d-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.bodyHex || "#DC2626"} onChange={(e) => setMat("bodyHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="g3d-c2" label={family === "body" ? "Zweite Farbe" : "Akzent / Augen"}>
          <input id="g3d-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.accentHex || "#F8FAFC"} onChange={(e) => setMat("accentHex", e.target.value)} />
        </ParameterField>
        {family === "body" ? (
          <ParameterField id="g3d-c4" label="Dritte Farbe">
            <input id="g3d-c4" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.detailHex || "#FACC15"} onChange={(e) => setMat("detailHex", e.target.value)} />
          </ParameterField>
        ) : (
          <ParameterField id="g3d-c3" label="Halter / Käfig">
            <input id="g3d-c3" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.holderHex || "#1E293B"} onChange={(e) => setMat("holderHex", e.target.value)} />
          </ParameterField>
        )}
      </div>

      <div
        style={{
          padding: "10px 12px",
          borderRadius: 10,
          background: "var(--fnx-surface-alt)",
          border: "1px solid var(--fnx-border)",
          fontSize: 12.5,
          color: "var(--fnx-text-muted)",
          lineHeight: 1.5,
        }}
      >
        {FAMILY_TIPS[family]}
      </div>
    </div>
  );
}
