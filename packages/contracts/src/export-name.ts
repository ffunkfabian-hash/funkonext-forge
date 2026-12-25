/**
 * Dateinamen für Exporte: der Text, der auf dem Modell steht, sonst der Titel des Projekts oder der Vorlage.
 */
import { moduleLabel } from "./display.js";

const MAX_NAME_CHARS = 60;

type Values = Record<string, unknown>;
const record = (value: unknown): Values => (value && typeof value === "object" ? (value as Values) : {});
const records = (value: unknown): Values[] => (Array.isArray(value) ? value.map(record) : []);
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Zeichen, die von der Prägung eines Gadgets auf das Teil passen. */
const GADGET_TEXT_CHARS: Record<string, number> = { shopping_token: 4, coin_slide: 3, whistle: 8, pocket_stand: 8 };
/** Bauarten, die ihren Text zeigen, mit dem Wort für den Dateinamen. */
const GADGETS_WITH_TEXT: Record<string, string> = { shopping_token: "Einkaufschip", coin_slide: "Einkaufschip", whistle: "Signalpfeife", pocket_stand: "Handyständer" };
const ORGANIZERS_WITH_TEXT: Record<string, string> = {
  gridfinity_bin: "Gridfinity-Box", skadis_shelf: "Ablagebox", cable_tag: "Kabelmarkierer", drawer_label_clip: "Labelclip", pill_cutter: "Pillenteiler",
};
const GAMES_WITH_TEXT: Record<string, string> = { poker_chip: "Pokerchip", game_stone: "Spielstein", dice_tower: "Würfelturm", card_box: "Kartenbox" };
const own = <T>(table: Record<string, T>, key: unknown): T | undefined => (Object.hasOwn(table, String(key)) ? table[String(key)] : undefined);

/** Unter Windows sind das Geräte, auch mit Endung: „AUX.stl“ lässt sich dort nicht speichern. */
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i;

function stampTexts(p: Values): unknown[] {
  switch (p.craftKind) {
    case "makers_mark":
      return p.flatMarking || p.outputMode === "coupling_test" || p.outputMode === "handle_only" ? [] : [p.primaryText, p.secondaryText];
    case "cookie_cutter":
      return p.includeInnerStamp && !p.flatMarking ? [p.primaryText] : [];
    case "pattern_roller":
      return p.outputMode === "embossing_folder" ? [p.primaryText] : [];
    case "barista_stencil":
      return [p.primaryText];
    case "clay_mold":
      return [];
    default:
      return [p.primaryText, p.secondaryText];
  }
}

/** Texte, die auf dem fertigen Teil zu lesen sind, der wichtigste zuerst. Vorgaben, die dieses Teil nicht zeigt, zählen nicht. */
export function printedTexts(moduleId: string, parameters: unknown): string[] {
  const p = record(parameters);
  const found = ((): unknown[] => {
    switch (moduleId) {
      case "labels": {
        // Die Überschrift ist die größte Schrift; Kleingedrucktes würde den Namen nur verlängern
        const blocks = records(p.textBlocks).filter((b) => text(b.text));
        const largest = Math.max(0, ...blocks.map((b) => Number(b.fontSizeMm) || 0));
        return blocks.filter((b) => (Number(b.fontSizeMm) || 0) === largest).map((b) => b.text);
      }
      case "keychain-tags": {
        // Die Maße auf der Passprobe einer Öse (tagEyeProbe) sind kein Text des Anhängers
        const layers = records(p.layers).filter((l) => !l.hidden && !l.fixed && !text(l.id).startsWith("probe-size-")).map((l) => l.text);
        return p.family === "word" ? [record(p.word).text, ...layers] : layers;
      }
      case "swap-tags":
        return p.outputMode === "test_pad" || p.outputMode === "carrier_only" ? [] : [p.labelText];
      case "core-reference-coupon":
        return [p.labelText];
      case "stamp-craft":
        return stampTexts(p);
      case "din-signs":
        // Die Unterzeile zählt nur, wenn es keine Hauptzeile gibt
        return p.includeCaption === false ? [] : [text(p.captionText) || p.subText];
      case "organizer-systems":
        return own(ORGANIZERS_WITH_TEXT, p.organizerFamily) ? [p.labelText] : [];
      case "gadgets-3d": {
        const chars = p.carryMode === "holder_only" ? 0 : own(GADGET_TEXT_CHARS, p.gadgetFamily) ?? 0;
        return [text(p.monogramText).slice(0, chars)];
      }
      case "tabletop-games":
        return own(GAMES_WITH_TEXT, p.gameFamily) && p.motifSource !== "drawing" && p.motifSource !== "svg" ? [p.valueText] : [];
      case "brick-builder":
        return (p.mode === "single_brick" ? [record(p.singleBrick)] : p.mode === "assembly_set" ? records(p.bricks) : [])
          .filter((b) => b.kind === "labeled_tile").map((b) => b.labelText);
      default:
        return [];
    }
  })();
  return [...new Set(found.map(text).filter(Boolean))];
}

/** Was für ein Teil es ist, so genau wie der Dateiname es braucht: „Pokerchip“ statt „Spiele“. */
function kindOf(moduleId: string, p: Values): string {
  const kind = moduleId === "tabletop-games" ? own(GAMES_WITH_TEXT, p.gameFamily)
    : moduleId === "organizer-systems" ? own(ORGANIZERS_WITH_TEXT, p.organizerFamily)
    : moduleId === "gadgets-3d" ? own(GADGETS_WITH_TEXT, p.gadgetFamily) : undefined;
  return kind ?? moduleLabel(moduleId);
}

/** Macht aus einem Text einen Dateinamen ohne Endung, der unter Windows, macOS und Linux gilt. Leer, wenn kein Buchstabe und keine Ziffer übrig bleibt. */
export function fileNameBase(value: string): string {
  const name = allowedChars(value);
  return WINDOWS_DEVICE.test(name) ? `Datei-${name}` : name;
}

function allowedChars(value: string): string {
  const name = value
    .normalize("NFC")
    // „2.5“ und „0,4“ bleiben lesbar, alle anderen Satz- und Sonderzeichen trennen nur
    .replace(/(\p{N})[.,](?=\p{N})/gu, "$1\u0000")
    .replace(/[^\p{L}\p{M}\p{N}_\u0000]+/gu, "-")
    .replace(/\u0000/g, ".");
  const chars = [...name.replace(/^[-_.]+|[-_.]+$/g, "")];
  if (chars.length <= MAX_NAME_CHARS) return chars.join("");
  // Lieber ein Wort weniger als ein halbes
  const cut = chars.slice(0, MAX_NAME_CHARS + 1).join("");
  return (cut.includes("-") ? cut.slice(0, cut.lastIndexOf("-")) : chars.slice(0, MAX_NAME_CHARS).join("")).replace(/[-_.]+$/, "");
}

/**
 * Name einer Exportdatei ohne Endung: „KELLER“, sonst der Titel, sonst „3D-Modell“. Eine Zahl oder ein einzelner
 * Buchstabe sagt allein nichts und bekommt die Art des Modells davor: „Klemmbaustein-17“. Ebenso Namen, die Windows sperrt.
 */
export function exportFileBase(moduleId: string, parameters: unknown, title: string): string {
  const printed = allowedChars(printedTexts(moduleId, parameters).join(" "));
  if (printed) return /\p{L}{2}/u.test(printed) && !WINDOWS_DEVICE.test(printed) ? printed : fileNameBase(`${kindOf(moduleId, record(parameters))} ${printed}`);
  return fileNameBase(title) || "3D-Modell";
}
