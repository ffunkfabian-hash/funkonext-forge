import React from "react";
import { GAME_PARAMETER_BOUNDS, modelNotice } from "@funkonext/contracts";
import { NumberField, resolveThumbnailUrl } from "@funkonext/ui/primitives";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { TextFontField } from "./FontPicker.js";
import { apiRequest } from "./api.js";
import { SYMBOL_OPTIONS } from "./symbol-options.js";
import { DrawingEditor, FigureKitEditor } from "./GameObjectEditors.js";
import { SvgUploadControl } from "./SvgUploadControl.js";
import { PrinterMaterialPicker } from "./PrinterMaterialPicker.js";

const FAMILY_LABELS: Record<string, string> = {
  poker_chip: "Pokerchips",
  game_stone: "Dame, Mühle, Backgammon",
  domino: "Domino",
  game_figure: "Spielfiguren",
  poly_dice: "Würfel",
  dice_tower: "Würfelturm",
  chip_rack: "Chip-Ständer",
  card_holder: "Kartenhalter",
  card_box: "Kartenbox",
  box_insert: "Sortiereinsatz",
};

const TURNED = [
  ["pawn", "Spielkegel"],
  ["cone", "Spitzkegel"],
  ["cylinder", "Zylinder"],
  ["barrel", "Fass"],
  ["cube", "Klötzchen"],
  ["castle", "Burgturm"],
] as const;
const FLAT = [
  ["person", "Spielmännchen"],
  ["cat", "Katze"],
  ["dog", "Hund"],
  ["rabbit", "Hase"],
  ["duck", "Ente"],
  ["dino", "Dino"],
  ["house", "Haus"],
  ["ship", "Segelschiff"],
  ["tree", "Tannenbaum"],
  ["car", "Auto"],
  ["rocket", "Rakete"],
] as const;

const CARD_FORMATS = [
  ["63x88", "Poker und Sammelkarten (63 × 88 mm)"],
  ["57x89", "Bridge (57 × 89 mm)"],
  ["59x91", "Skat (59 × 91 mm)"],
  ["44x67", "Mini (44 × 67 mm)"],
  ["70x120", "Tarot (70 × 120 mm)"],
] as const;

const TIPS: Record<string, string> = {
  poker_chip: "Liegt flach auf dem Druckbett. Den Wert auf der Unterseite siehst du erst nach dem Umdrehen.",
  game_stone: "Für ein ganzes Spiel die Anzahl eintragen und „Set für zwei Spieler“ einschalten.",
  domino: "Das komplette Spiel passt ab 180 × 180 mm auf eine Platte, solange die Steine höchstens 40 mm lang sind.",
  game_figure: "Figur verloren? Miss bei einer gleichen Figur die Höhe und den Fuß und trage beides ein.",
  poly_dice: "Mit 100 % Füllung drucken, dann rollt der Würfel gleichmäßiger. Wettkampfgenau ist ein gedruckter Würfel nicht.",
  dice_tower: "Beide Teile drucken ohne Stützen. Der Turm steht lose hinten in der Schale.",
  chip_rack: "Miss einen Chip und trage Durchmesser und Dicke ein. Etwas Luft ist schon eingerechnet.",
  card_holder: "Die niedrige Seite zeigt zum Spieler.",
  card_box: "Der Deckel druckt mit der Schrift nach unten. Sitzt er zu fest, das Spiel um 0,05 mm erhöhen.",
  box_insert: "Miss die Schachtel innen und ziehe je Richtung 1 mm ab.",
};

export function GamesCreateView({ onCreated, onBack }: { onCreated: (projectId: string) => void; onBack: () => void }) {
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [family, setFamily] = React.useState("all");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    apiRequest("/tabletop-games/templates")
      .then((res) => setTemplates(res.items || []))
      .catch((err: any) => setError(err.message));
  }, []);

  const startTemplate = async (tpl: any) => {
    setBusyId(tpl.templateId);
    setError("");
    try {
      const created = await apiRequest("/projects", {
        method: "POST",
        body: JSON.stringify({ title: tpl.title, moduleId: "tabletop-games", parameters: tpl.parameters }),
      });
      onCreated(created.projectId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  // The three starting points of the editor have their own cards at the top
  const isOwn = (t: any) => String(t.templateId).startsWith("game-eigen");
  const own = templates.filter(isOwn);
  const ready = templates.filter((t) => !isOwn(t));
  const visible = family === "all" ? ready : ready.filter((t) => t.parameters?.gameFamily === family);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div>
        <Button size="sm" title="Zurück zu Mein Studio" onClick={onBack}>← Zurück</Button>
        <h1 style={{ margin: "10px 0 4px" }}>Spiele &amp; Figuren</h1>
        <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
          Baue eigene Figuren und Chips oder nimm eine fertige Vorlage. Vieles druckst du gleich als ganzes Set auf einer Platte.
        </p>
      </div>

      {own.length > 0 && (
        <section aria-labelledby="own-objects" style={{ display: "grid", gap: 10 }}>
          <h2 id="own-objects" style={{ margin: 0, fontSize: 20 }}>Selbst bauen</h2>
          <div className="fnx-grid fnx-grid-3">
            {own.map((tpl) => (
              <Card key={tpl.templateId} className="fnx-card--interactive">
                <div style={{ display: "grid", gap: 10 }}>
                  <div className="fnx-preview-box">
                    <img src={resolveThumbnailUrl(tpl, "studio")} alt="" loading="lazy" decoding="async" />
                  </div>
                  <h3 style={{ margin: 0 }}>{tpl.title}</h3>
                  <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
                  <Button variant="primary" disabled={busyId === tpl.templateId} onClick={() => startTemplate(tpl)}>
                    {busyId === tpl.templateId ? "Wird angelegt …" : "Loslegen →"}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      <h2 style={{ margin: "6px 0 -8px", fontSize: 20 }}>Fertige Vorlagen</h2>
      <div className="fnx-filter-bar" role="group" aria-label="Nach Art filtern">
        <Button size="sm" variant={family === "all" ? "primary" : "default"} aria-pressed={family === "all"} onClick={() => setFamily("all")}>
          Alle ({ready.length})
        </Button>
        {Object.entries(FAMILY_LABELS).map(([id, label]) => (
          <Button key={id} size="sm" variant={family === id ? "primary" : "default"} aria-pressed={family === id} onClick={() => setFamily(id)}>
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
                <img src={resolveThumbnailUrl(tpl, "studio")} alt={`3D-Vorschau: ${tpl.title}`} loading="lazy" decoding="async" />
              </div>
              <div>
                <Badge tone="ok">{FAMILY_LABELS[tpl.parameters.gameFamily]}</Badge>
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

type NumericKey = keyof typeof GAME_PARAMETER_BOUNDS;

export function GamesParameterPanel({
  params,
  geometry,
  onChange,
}: {
  params: Record<string, any>;
  geometry?: { metadata?: Record<string, any> } | null;
  onChange: (next: Record<string, any>) => void;
}) {
  const set = (changes: Record<string, unknown>) => onChange({ ...params, ...changes });
  const setColor = (key: string, value: string) => set({ materials: { ...(params.materials || {}), [key]: value } });

  const family = String(params.gameFamily || "poker_chip");
  const plate = geometry?.metadata?.plate as { total: number; perPlate: number; plates: number; plate: number } | undefined;
  const turned = TURNED.some(([id]) => id === params.figureKind);

  // Plain functions, not components: a component defined here would lose the focus on every key press
  const number = (key: NumericKey, label: string, options: { unit?: string; integer?: boolean; hint?: string } = {}) => (
    <ParameterField id={`game-${key}`} label={label} {...(options.hint ? { hint: options.hint } : {})}>
      <NumberField
        id={`game-${key}`}
        {...GAME_PARAMETER_BOUNDS[key]}
        unit={options.unit ?? (options.integer ? "" : "mm")}
        integer={options.integer ?? false}
        value={Number(params[key])}
        onValue={(v) => set({ [key]: v })}
      />
    </ParameterField>
  );
  const check = (key: string, label: string) => (
    <label key={key} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}>
      <input type="checkbox" checked={params[key] === true} onChange={(e) => set({ [key]: e.target.checked })} />
      <span>{label}</span>
    </label>
  );
  const select = (key: string, label: string, options: ReadonlyArray<readonly [string, string]>, hint?: string) => (
    <ParameterField id={`game-${key}`} label={label} {...(hint ? { hint } : {})}>
      <select id={`game-${key}`} className="fnx-select" value={String(params[key])} onChange={(e) => set({ [key]: e.target.value })}>
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </ParameterField>
  );
  const colors = { body: params.materials?.bodyHex || "#DC2626", accent: params.materials?.accentHex || "#F8FAFC" };
  const ownSource = (motif: boolean, sizeMm: number) =>
    params.motifSource === "svg" ? (
      <SvgUploadControl
        idPrefix="game"
        {...(params.customSvg ? { customSvg: params.customSvg, customSvgName: params.customSvgName } : {})}
        targetSizeMm={sizeMm}
        helperText="Schwarz-Weiß-SVG mit Pfaden oder Formen, höchstens 120 KB. Nur eigene oder freie Motive verwenden."
        onChange={(customSvg, customSvgName) => set({ customSvg, customSvgName })}
      />
    ) : (
      <DrawingEditor drawing={params.drawing} colors={colors} figure={!motif} onChange={(drawing) => set({ drawing })} />
    );
  const marking = (textLabel: string, maxLength: number, sizeMm = 24) => (
    <>
      {select("motifSource", "Motiv", [["builtin", "Text oder Symbol"], ["drawing", "Selbst zeichnen"], ["svg", "Eigene SVG-Datei"]])}
      {params.motifSource === "drawing" || params.motifSource === "svg" ? ownSource(true, sizeMm) : builtinMotif(textLabel, maxLength)}
    </>
  );
  const builtinMotif = (textLabel: string, maxLength: number) => (
    <div className="fnx-grid fnx-grid-2">
      <ParameterField id="game-valueText" label={textLabel}>
        <input id="game-valueText" className="fnx-input" maxLength={maxLength} placeholder="Leer = Symbol" value={params.valueText ?? ""} onChange={(e) => set({ valueText: e.target.value })} />
      </ParameterField>
      <ParameterField id="game-iconId" label="Symbol">
        <select id="game-iconId" className="fnx-select" value={params.iconId || "none"} onChange={(e) => set({ iconId: e.target.value, valueText: "" })}>
          <option value="none">Kein Symbol</option>
          {SYMBOL_OPTIONS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
      </ParameterField>
      <TextFontField id="game-font" params={params} show={Boolean(params.valueText)} onChange={onChange} />
    </div>
  );

  const isSet = ["poker_chip", "game_stone", "game_figure", "poly_dice", "card_holder"].includes(family) || (family === "domino" && !params.dominoFullSet);
  const canSwapColors = ["poker_chip", "game_stone", "game_figure", "poly_dice"].includes(family) && Number(params.setCount) > 1;
  const usesAccent = !["chip_rack", "card_holder", "box_insert"].includes(family);
  const cardFormat = `${params.cardWidthMm}x${params.cardHeightMm}`;

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PrinterMaterialPicker
        printerProfileId={params.printerProfileId}
        materialId={params.materialId}
        onPrinterChange={(v) => set({ printerProfileId: v })}
        onMaterialChange={(v) => set({ materialId: v })}
      />

      <ParameterField id="game-family" label="Was möchtest du drucken?">
        <select id="game-family" className="fnx-select" value={family} onChange={(e) => set({ gameFamily: e.target.value, plateNumber: 1 })}>
          {Object.entries(FAMILY_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </ParameterField>

      {family === "poker_chip" && (
        <>
          {select("chipStyle", "Bauart", [
            ["solid", "Voll"],
            ["weighted", "Beschwert mit Stahlscheibe"],
            ["airless", "Airless mit offenem Wabengitter"],
          ])}
          {params.chipStyle === "weighted" &&
            select("washerKind", "Unterlegscheibe", [
              ["m8_wide", "M8 breit, DIN 9021 (24 × 8,4 × 2 mm, etwa 6 g)"],
              ["m10", "M10, DIN 125 (20 × 10,5 × 2 mm, etwa 4 g)"],
              ["m12", "M12, DIN 125 (24 × 13 × 2,5 mm, etwa 6 g)"],
            ], "Beim Slicen eine Pause setzen und die Scheibe einlegen. Die Höhe steht im Hinweis unter der Vorschau.")}
          {marking("Wert oder Text", 4, Number(params.chipDiameterMm) * 0.5)}
          <div className="fnx-grid fnx-grid-2">
            {number("chipDiameterMm", "Durchmesser")}
            {number("chipThicknessMm", "Dicke")}
            {select("edgePattern", "Randmuster", [["blocks", "Blöcke"], ["double", "Doppelstreifen"], ["triangles", "Dreiecke"], ["none", "Ohne"]])}
            {params.edgePattern !== "none" && number("edgeSpots", "Anzahl am Rand", { integer: true })}
          </div>
        </>
      )}

      {family === "game_stone" && (
        <>
          {select("stoneStyle", "Spiel", [["draughts", "Dame (stapelbar)"], ["mill", "Mühle (flach)"], ["backgammon", "Backgammon (mit Mulde)"]])}
          <div className="fnx-grid fnx-grid-2">
            {number("stoneDiameterMm", "Durchmesser")}
            {number("stoneThicknessMm", "Dicke")}
          </div>
          {marking("Text (optional)", 3, Number(params.stoneDiameterMm) * 0.5)}
        </>
      )}

      {family === "domino" && (
        <>
          {check("dominoFullSet", "Ganzes Spiel mit 28 Steinen")}
          <div className="fnx-grid fnx-grid-2">
            {number("dominoLengthMm", "Länge", { hint: "Die Breite ist immer die Hälfte." })}
            {number("dominoThicknessMm", "Dicke")}
            {!params.dominoFullSet && number("pipsA", "Augen links", { integer: true })}
            {!params.dominoFullSet && number("pipsB", "Augen rechts", { integer: true })}
          </div>
        </>
      )}

      {family === "game_figure" && (
        <>
          <ParameterField id="game-figureKind" label="Figur">
            <select id="game-figureKind" className="fnx-select" value={params.figureKind} onChange={(e) => set({ figureKind: e.target.value, ...(e.target.value === "drawn" && params.motifSource === "builtin" ? { motifSource: "drawing" } : {}) })}>
              <optgroup label="Selbst bauen">
                <option value="stack">Baukasten: Teile stapeln</option>
                <option value="drawn">Eigener Umriss: zeichnen oder SVG</option>
              </optgroup>
              <optgroup label="Runde Figuren und Marker">
                {TURNED.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
              </optgroup>
              <optgroup label="Tiere, Gebäude und Fahrzeuge">
                {FLAT.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
              </optgroup>
            </select>
          </ParameterField>
          {params.figureKind === "stack" && <FigureKitEditor parts={params.figureParts} colors={colors} onChange={(figureParts) => set({ figureParts })} />}
          {params.figureKind === "drawn" && (
            <>
              {select("motifSource", "Umriss", [["drawing", "Selbst zeichnen"], ["svg", "Eigene SVG-Datei"]])}
              {ownSource(false, Number(params.figureHeightMm))}
            </>
          )}
          {params.figureKind !== "stack" && <div className="fnx-grid fnx-grid-2">
            {number("figureHeightMm", "Höhe")}
            {turned ? number("footDiameterMm", params.figureKind === "cube" ? "Kantenlänge unten" : "Durchmesser unten") : number("figureDepthMm", "Dicke")}
          </div>}
        </>
      )}

      {family === "poly_dice" && (
        <div className="fnx-grid fnx-grid-2">
          {select("diceKind", "Würfel", [
            ["d4", "W4"], ["d6", "W6"], ["d8", "W8"], ["d10", "W10 (0 bis 9)"], ["d10p", "W10 Zehner (00 bis 90)"], ["d12", "W12"], ["d20", "W20"],
            ["set7", "Komplettes Set (7 Würfel)"],
          ])}
          {number("diceSizeMm", params.diceKind === "set7" ? "Größe des W20" : "Größe", { hint: "Abstand gegenüberliegender Seiten." })}
        </div>
      )}

      {family === "dice_tower" && (
        <>
          <div className="fnx-grid fnx-grid-2">
            {number("towerDiceMm", "Größter Würfel", { hint: "Danach richten sich alle Maße." })}
            {select("towerStyle", "Aussehen", [["castle", "Burg mit Zinnen"], ["plain", "Schlicht"]])}
          </div>
          {check("includeTray", "Auffangschale mitdrucken")}
          {marking("Text (optional)", 8)}
        </>
      )}

      {family === "chip_rack" && (
        <div className="fnx-grid fnx-grid-2">
          {number("rackColumns", "Reihen", { integer: true })}
          {number("chipsPerColumn", "Chips je Reihe", { integer: true })}
          {number("chipDiameterMm", "Durchmesser deiner Chips")}
          {number("chipThicknessMm", "Dicke deiner Chips")}
        </div>
      )}

      {family === "card_holder" && (
        <>
          <div className="fnx-grid fnx-grid-2">
            {number("holderLengthMm", "Länge")}
            {number("holderRows", "Kartenreihen", { integer: true })}
          </div>
          {check("holderCurved", "Gebogene Form")}
        </>
      )}

      {family === "card_box" && (
        <>
          <ParameterField id="game-cardFormat" label="Kartenformat">
            <select
              id="game-cardFormat"
              className="fnx-select"
              value={CARD_FORMATS.some(([id]) => id === cardFormat) ? cardFormat : "custom"}
              onChange={(e) => {
                const [w, h] = e.target.value.split("x").map(Number);
                if (w && h) set({ cardWidthMm: w, cardHeightMm: h });
              }}
            >
              {CARD_FORMATS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
              <option value="custom" disabled>Eigene Maße</option>
            </select>
          </ParameterField>
          <div className="fnx-grid fnx-grid-2">
            {number("cardWidthMm", "Kartenbreite")}
            {number("cardHeightMm", "Kartenhöhe")}
            {number("cardCount", "Anzahl Karten", { integer: true, hint: "Mit Kartenhüllen etwa die doppelte Zahl eintragen." })}
            {number("fitClearanceMm", "Spiel am Deckel")}
          </div>
          {marking("Text auf dem Deckel", 12)}
        </>
      )}

      {family === "box_insert" && (
        <>
          <div className="fnx-grid fnx-grid-3">
            {number("insertWidthMm", "Breite")}
            {number("insertDepthMm", "Tiefe")}
            {number("insertHeightMm", "Höhe")}
          </div>
          <div className="fnx-grid fnx-grid-2">
            {number("insertColumns", "Fächer nebeneinander", { integer: true })}
            {number("insertRows", "Fächer hintereinander", { integer: true })}
            <ParameterField id="game-columnRatio" label="Breiten-Verhältnis" hint="Leer = gleich breit. Beispiel: 2:1:1">
              <input id="game-columnRatio" className="fnx-input" maxLength={60} value={params.columnRatio ?? ""} onChange={(e) => set({ columnRatio: e.target.value })} />
            </ParameterField>
            <ParameterField id="game-rowRatio" label="Tiefen-Verhältnis" hint="Leer = gleich tief. Beispiel: 1:2">
              <input id="game-rowRatio" className="fnx-input" maxLength={60} value={params.rowRatio ?? ""} onChange={(e) => set({ rowRatio: e.target.value })} />
            </ParameterField>
            {number("insertWallMm", "Wandstärke")}
          </div>
          {check("insertScoop", "Vorn abgerundet, damit sich Teile leicht herausnehmen lassen")}
          <div className="fnx-grid fnx-grid-2">
            {number("splitX", "Teilen in der Breite", { integer: true, unit: "Teile" })}
            {number("splitY", "Teilen in der Tiefe", { integer: true, unit: "Teile", hint: "Für Einsätze, die größer sind als dein Druckbett. Jeder Teil bekommt die Fächer von oben." })}
          </div>
        </>
      )}

      {(isSet || (plate && plate.plates > 1)) && (
        <div className="fnx-grid fnx-grid-2">
          {isSet && number("setCount", family === "poly_dice" && params.diceKind === "set7" ? "Anzahl Sets" : "Anzahl", { integer: true, unit: "Stück" })}
          {plate && plate.plates > 1 && (
            <ParameterField id="game-plate" label="Druckplatte" hint={`${plate.perPlate} Stück passen auf eine Platte.`}>
              <select id="game-plate" className="fnx-select" value={plate.plate} onChange={(e) => set({ plateNumber: Number(e.target.value) })}>
                {Array.from({ length: plate.plates }, (_, i) => <option key={i} value={i + 1}>{`Platte ${i + 1} von ${plate.plates}`}</option>)}
              </select>
            </ParameterField>
          )}
        </div>
      )}
      {canSwapColors && check("twoPlayerSet", "Set für zwei Spieler: die zweite Hälfte mit vertauschten Farben")}

      <div className="fnx-grid fnx-grid-2">
        <ParameterField id="game-c1" label="Farbe">
          <input id="game-c1" type="color" className="fnx-input" style={{ padding: 4 }} value={colors.body} onChange={(e) => setColor("bodyHex", e.target.value)} />
        </ParameterField>
        {usesAccent && (
          <ParameterField id="game-c2" label="Zweite Farbe">
            <input id="game-c2" type="color" className="fnx-input" style={{ padding: 4 }} value={colors.accent} onChange={(e) => setColor("accentHex", e.target.value)} />
          </ParameterField>
        )}
      </div>
      {usesAccent && check("inlayAccent", "Zweite Farbe einlegen (aus = nur vertieft, für Drucker mit einer Farbe)")}

      <div
        style={{
          padding: "10px 12px", borderRadius: 10, background: "var(--fnx-surface-alt)", border: "1px solid var(--fnx-border)",
          fontSize: 12.5, color: "var(--fnx-text-muted)", lineHeight: 1.5, display: "grid", gap: 6,
        }}
      >
        <span>{TIPS[family]}</span>
        <span>{modelNotice("tabletop-games")}</span>
      </div>
    </div>
  );
}
