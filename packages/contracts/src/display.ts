/**
 * Anzeigenamen: übersetzt technische Kennungen in Wörter, die Nutzer verstehen.
 * Die gespeicherten Kennungen (URLs, Datenbank, Dateien) bleiben unverändert.
 */

/** Anzeigename einer Kollektion. Die gespeicherte Kennung steckt in geteilten Links und bleibt deshalb bestehen. */
export function categoryLabel(name: string): string {
  return name === "Hinge Boxes (Klappboxen)" ? "Klappboxen" : name;
}

const MODULE_LABELS: Record<string, string> = {
  labels: "Schild",
  "spare-parts": "Ersatzteil",
  "swap-tags": "Wechselsystem",
  "stamp-craft": "Stempel & Craft",
  "hinge-box": "Klappbox",
  "brick-builder": "Klemmbaustein",
  "gadgets-3d": "3D-Gadget",
  "din-signs": "Hinweisschild",
  "organizer-systems": "Ordnungssystem",
  "tabletop-games": "Spiele",
  "keychain-tags": "Schlüsselanhänger",
  "core-reference-coupon": "Prüfkörper",
  "cabinet-planner": "Schrankplan",
};

/** Schlägt nur eigene Einträge nach: „constructor“ und Ähnliches aus fremden Daten ist kein Treffer. */
function lookup(table: Record<string, string>, key: string | null | undefined): string | undefined {
  return key && Object.hasOwn(table, key) ? table[key] : undefined;
}

export function moduleLabel(moduleId: string | null | undefined): string {
  return lookup(MODULE_LABELS, moduleId) ?? "3D-Modell";
}

/** Rechtlicher Hinweis zu einem Modell: fremde Marke oder nur an eine Norm angelehnt. Leer, wenn keiner nötig ist. */
export function modelNotice(moduleId: string | null | undefined, text = ""): string {
  if (moduleId === "organizer-systems" && /sk[åa]dis/i.test(text)) {
    return "IKEA ist eine Marke von Inter IKEA Systems B.V., SKÅDIS eine Produktbezeichnung von IKEA. Die Namen stehen hier nur, damit du weißt, wozu das Teil passt. Es ist kein IKEA-Produkt, und es besteht keine Verbindung zu IKEA.";
  }
  if (moduleId === "organizer-systems" && /pillenteiler/i.test(text)) {
    return "Kein Medizinprodukt. Die Klinge ist scharf: außer Reichweite von Kindern aufbewahren. Nicht jede Tablette darf geteilt werden, viele Retardtabletten nicht. Maßgeblich ist der Beipackzettel, im Zweifel fragst du in der Apotheke.";
  }
  if (moduleId === "organizer-systems" && /pillen|tagesbox/i.test(text)) {
    return "Kein Medizinprodukt und nicht kindersicher: außer Reichweite von Kindern aufbewahren. Manche Medikamente müssen in der Originalverpackung bleiben, frag im Zweifel in der Apotheke.";
  }
  if (moduleId === "tabletop-games") {
    return "Kein geprüftes Spielzeug. Kleine Teile können verschluckt werden, deshalb nicht für Kinder unter 3 Jahren.";
  }
  if (moduleId === "din-signs" && /^(?:Warn|Verbot|Gebot|Rettung|Brandschutz)/.test(text)) {
    return "Eigene Zeichnung, kein normgeprüftes Schild. Vorgeschriebene Sicherheitskennzeichnung, zum Beispiel im Betrieb, ersetzt es nicht.";
  }
  return "";
}

const BOX_SHAPE_LABELS: Record<string, string> = {
  rounded_rect: "Klassisch",
  circle: "Rund",
  hexagon: "Sechseck",
  heart: "Herz",
  puzzle: "Puzzleteil",
  candy: "Bonbon",
};

export function boxShapeLabel(shape: string | null | undefined): string {
  return lookup(BOX_SHAPE_LABELS, shape) ?? "Klappbox";
}

const ACCOUNT_STATE_LABELS: Record<string, string> = {
  active: "Aktiv",
  pending_verification: "E-Mail noch nicht bestätigt",
  deletion_pending: "Löschung beantragt",
  suspended: "Gesperrt",
};

export function accountStateLabel(state: string | null | undefined): string {
  return lookup(ACCOUNT_STATE_LABELS, state) ?? "Eingeschränkt";
}

const PART_LABELS: Record<string, string> = {
  "parts.spare.counterpart": "Gegenstück",
  "parts.label.insertHolder": "Halter",
  "parts.label.inlay": "Einlage",
  "parts.label.marking": "Schrift und Symbole",
  "parts.label.plate": "Schildplatte",
  "parts.label.deskStand": "Tischständer",
  "parts.label.stencilPlate": "Schablone",
};

const PART_ROLE_LABELS: Record<string, string> = {
  body: "Grundkörper",
  insert: "Zweite Farbe",
  hardware_reference: "Gegenstück, wird nicht gedruckt",
  fit_coupon: "Passprobe",
};

export function partRoleLabel(role: string): string {
  return lookup(PART_ROLE_LABELS, role) ?? "Bauteil";
}

/** Lesbarer Name eines Bauteils: der deutsche Name des Generators, sonst die Aufgabe des Teils. */
export function partLabel(part: { nameKey?: string; role: string }): string {
  const name = publicText(part.nameKey ?? "").trim();
  const known = lookup(PART_LABELS, name);
  if (known) return known;
  if (name && !/^[a-z0-9_]+([.:][a-z0-9_]+)*$/i.test(name)) return name;
  // Einfaches deutsches Wort wie „Grundplatte“, aber keine Kennung wie „parts.x.y“ oder „brick_color_1“.
  if (/^[A-ZÄÖÜ][a-zäöüß]+$/.test(name)) return name;
  return partRoleLabel(part.role);
}

/** Dezimalpunkte in Maßangaben werden zum Komma: „80 × 28 × 2.4 mm“ -> „80 × 28 × 2,4 mm“. */
export function dimensionsText(text: string): string {
  return text.replace(/(\d)\.(\d)/g, "$1,$2");
}

/** Entfernt interne Kennungen aus Beschreibungen (auch aus älteren, schon gespeicherten Einträgen). */
export function publicText(text: string): string {
  return text
    .replace(/\s*\(fnx\.[^)]*\)/g, "")
    .replace(/flach auf Z\s*=\s*0/g, "flach auf dem Druckbett")
    .replace(/ auf Z\s*=\s*0/g, "")
    // Ältere, schon gespeicherte Titel der Klappboxen
    .replace("Print-in-Place Klappbox (Klassisch mit Schnappverschluss)", "Klappbox Klassisch mit Schnappverschluss")
    .replace("Herz-Klappbox (Print-in-Place Schmuck- & Geschenkbox)", "Herz-Klappbox für Schmuck und Geschenke")
    .replace("Scharnier-Kalibrierstück (25 mm Print-in-Place Test)", "Testscharnier (25 mm)");
}

/** Millimeterwert für Texte: höchstens zwei Nachkommastellen, deutsches Komma. */
export function mmText(value: unknown, maxDecimals = 2): string {
  const n = Number(value);
  return Number.isFinite(n) ? String(Number(n.toFixed(maxDecimals))).replace(".", ",") : "–";
}
