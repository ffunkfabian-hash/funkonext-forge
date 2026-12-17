import React from "react";
import { GADGET_PARAMETER_BOUNDS, GADGET_SIZE_BOUNDS } from "@funkonext/contracts";
import { NumberField, resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { PrinterMaterialPicker } from "./PrinterMaterialPicker.js";

const FAMILY_LABELS: Record<string, string> = {
  dice_d6: "🎲 Spielwürfel D6",
  chess_piece: "♞ 3D-Schachfigur",
  shopping_token: "🛒 Einkaufswagen-Chip",
  whistle: "📣 3D-Signalpfeife",
  gyro_fidget: "🌀 Gyro-Fidget",
  pocket_stand: "📱 Handyständer & Kabel",
};

const CARRY_LABELS: Record<string, string> = {
  removable_holder: "Herausnehmbarer Schlüssel-Halter",
  standalone: "Reines 3D-Objekt (Solo)",
  holder_only: "Nur Ersatz-Halter",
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
};

const ICON_OPTIONS = [
  ["star", "Stern"],
  ["heart", "Herz"],
  ["bolt", "Blitz"],
  ["paw", "Pfote"],
  ["football", "Fußball"],
  ["bicycle", "Fahrrad"],
  ["crown", "Krone"],
  ["diamond", "Diamant"],
  ["leaf", "Blatt"],
  ["coffee", "Kaffee"],
  ["music", "Musik"],
  ["anchor", "Anker"],
  ["mountain", "Berge"],
  ["sun", "Sonne"],
  ["flower", "Blume"],
  ["smile", "Smiley"],
  ["shield", "Wappen"],
  ["trophy", "Pokal"],
  ["home", "Haus"],
  ["wrench", "Werkzeug"],
  ["none", "Kein Symbol"],
];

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
          moduleVersion: "1.0.0",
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
          Spielwürfel, Schachfiguren, Einkaufschips, Signalpfeifen, Gyro-Fidgets und Handyständer. Alle drucken ohne Stützen, auf Wunsch mit Halter für den Schlüsselbund.
        </p>
      </div>

      <div className="fnx-filter-bar" role="tablist" aria-label="Gadget-Familien">
        <Button size="sm" variant={familyFilter === "all" ? "primary" : "default"} onClick={() => setFamilyFilter("all")}>
          Alle ({templates.length})
        </Button>
        {Object.entries(FAMILY_LABELS).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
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
  const carry = String(params.carryMode || "removable_holder");

  const handleFamilyChange = (nextFamily: string) => {
    onChange({
      ...params,
      gadgetFamily: nextFamily,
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
        </select>
      </ParameterField>

      <ParameterField
        id="g3d-carry"
        label="Anwendung & Schlüsselanhänger-Modus"
        hint="Im Modus „Herausnehmbarer Halter“ bleibt das eigentliche 3D-Objekt ohne störende Öse 100 % benutzbar!"
      >
        <select id="g3d-carry" className="fnx-select" value={carry} onChange={(e) => setField("carryMode", e.target.value)}>
          <option value="removable_holder">🔑 Objekt mit herausnehmbarem Halter (2 Teile)</option>
          <option value="standalone">✨ Reines 3D-Objekt (Solo ohne Anhänger)</option>
          <option value="holder_only">🧩 Nur den Ersatz-Halter / Käfig drucken</option>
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

      {carry !== "standalone" && (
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
        <ParameterField id="g3d-c2" label="Akzent / Augen">
          <input id="g3d-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.accentHex || "#F8FAFC"} onChange={(e) => setMat("accentHex", e.target.value)} />
        </ParameterField>
        <ParameterField id="g3d-c3" label="Halter / Käfig">
          <input id="g3d-c3" type="color" className="fnx-input" style={{ padding: 4 }} value={params.materials?.holderHex || "#1E293B"} onChange={(e) => setMat("holderHex", e.target.value)} />
        </ParameterField>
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
