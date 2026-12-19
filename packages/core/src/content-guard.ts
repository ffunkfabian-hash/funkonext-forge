import { createHash, randomUUID } from "node:crypto";
import type { StructuredIssue } from "@funkonext/contracts";
import type { ForgeDatabase } from "./db.js";
import type { AuthActor, PolicyService } from "./policy.js";
import { RateLimiter } from "./rate-limit.js";
import type { AuditService } from "./services-platform.js";

export const RIGHTS_STATEMENT_VERSION = "2026-12-v1";

export type SafetySurface =
  | "public_preview"
  | "public_export"
  | "project_create"
  | "project_save"
  | "svg_upload"
  | "community_submit"
  | "community_make"
  | "community_comment"
  | "profile"
  | "csv_batch"
  | "user_collection"
  | "takedown_report";

export type SafetySeverity = "blocked" | "review_flag" | "trademark_notice";

export type SafetyCategory =
  | "extremism"
  | "terrorism"
  | "hate_speech"
  | "forbidden_symbol"
  | "suspicious_symbol"
  | "trademark";

export interface ContentGuardMatch {
  severity: SafetySeverity;
  category: SafetyCategory;
  ruleId: string;
  label: string;
  excerpt: string;
}

export interface ContentGuardResult {
  allowed: boolean;
  blocked: boolean;
  requiresReview: boolean;
  hasTrademarkNotice: boolean;
  matches: ContentGuardMatch[];
  issues: StructuredIssue[];
}

const HOMOGLYPH_MAP: Record<string, string> = {
  // Cyrillic lookalikes
  "\u0430": "a", // а
  "\u0435": "e", // е
  "\u043E": "o", // о
  "\u0440": "p", // р
  "\u0441": "c", // с
  "\u0443": "y", // у
  "\u0445": "x", // х
  "\u0456": "i", // і
  "\u0458": "j", // ј
  "\u043A": "k", // к
  "\u043C": "m", // м
  "\u043D": "h", // н
  "\u0442": "t", // т
  "\u0432": "b", // в
  // Greek lookalikes
  "\u03B1": "a", // α
  "\u03B5": "e", // ε
  "\u03BF": "o", // ο
  "\u03C1": "p", // ρ
  "\u03BA": "k", // κ
  "\u03BD": "v", // ν
  "\u03C7": "x", // χ
  "\u03B9": "i", // ι
};

const HOMOGLYPH_RX = new RegExp(`[${Object.keys(HOMOGLYPH_MAP).join("")}]`, "g");

function stripInvisibleAndHomoglyphs(raw: string): string {
  return raw
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g, "")
    .replace(/ä/gi, "ae")
    .replace(/ö/gi, "oe")
    .replace(/ü/gi, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036F]/g, "")
    .toLowerCase()
    .replace(HOMOGLYPH_RX, (ch) => HOMOGLYPH_MAP[ch]!);
}

function decodeLeetspeak(norm: string): string {
  return norm
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/8/g, "b")
    .replace(/@/g, "a")
    .replace(/\$/g, "s")
    .replace(/!/g, "i")
    .replace(/\|/g, "i");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const boundaryPatterns = new Map<string, RegExp>();
function boundaryPattern(needle: string): RegExp {
  let rx = boundaryPatterns.get(needle);
  if (!rx) boundaryPatterns.set(needle, (rx = new RegExp(`(^|[^a-z0-9])${escapeRegex(needle)}($|[^a-z0-9])`, "i")));
  return rx;
}
const hasWordBoundaryMatch = (haystack: string, needle: string): boolean => haystack.includes(needle) && boundaryPattern(needle).test(haystack);

/** Matches in leetspeak-decoded text only count if letters were involved: "1515" is a number, not "isis". */
function leetMatchUsesLetters(rx: RegExp, leet: string, norm: string): boolean {
  const m = rx.exec(leet);
  return m !== null && /[a-z]/.test(norm.slice(m.index, m.index + m[0].length));
}

/** Whether more than two letters follow from `index`; a repeated letter counts once, so "heillll" is still "heil". */
function isFollowedByWord(text: string, index: number): boolean {
  let n = 0;
  for (let i = index; n < 3 && /[a-z]/.test(text[i] ?? ""); i++) if (text[i] !== text[i - 1]) n++;
  return n > 2;
}

/** A text together with its letters and digits only, which all phrases are looked up in. */
interface CompactText {
  text: string;
  compact: string;
  /** Place of every letter and digit in `text`, worked out when the first phrase needs it. */
  origin?: Uint32Array;
}

function originOf(t: CompactText): Uint32Array {
  if (t.origin) return t.origin;
  const origin = new Uint32Array(t.compact.length);
  for (let i = 0, n = 0; i < t.text.length; i++) {
    const c = t.text.charCodeAt(i);
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) origin[n++] = i;
  }
  return (t.origin = origin);
}

/**
 * Finds a phrase even when it is split by separators ("H.A.K.E.N..."). A match that runs across a separator
 * and then stops in the middle of a word is a coincidence ("Mein Kampfsport", "White Powerbank") and does not
 * count. Up to two more letters are an inflection ("Haken-Kreuze") and still do.
 */
function hasPhraseMatch(searched: CompactText, phrase: string): boolean {
  const { text, compact } = searched;
  if (!compact.includes(phrase)) return false;
  const origin = originOf(searched);
  for (let at = compact.indexOf(phrase); at !== -1; at = compact.indexOf(phrase, at + 1)) {
    const start = origin[at]!;
    const end = origin[at + phrase.length - 1]!;
    if (end - start + 1 === phrase.length) return true;
    const startsMidWord = /[a-z]/.test(text[start - 1] ?? "");
    const endsMidWord = /[0-9]/.test(phrase.slice(-1))
      ? /[0-9]/.test(text[end + 1] ?? "")
      : isFollowedByWord(text, end + 1);
    if (!startsMidWord && !endsMidWord) return true;
  }
  return false;
}

/**
 * Direct forbidden Unicode symbols (§ 86a StGB / extremist signs).
 */
const FORBIDDEN_UNICODE_RULES: Array<{ ruleId: string; category: SafetyCategory; label: string; rx: RegExp }> = [
  { ruleId: "SYM.SWASTIKA_UNICODE", category: "forbidden_symbol", label: "Verbotenes Hakenkreuz-Symbol", rx: /[\u5350\u534D\u0FD5\u0FD6\u0FD7\u0FD8]/u },
  { ruleId: "SYM.DOUBLE_SIG_RUNE", category: "forbidden_symbol", label: "Verbotene doppelte Siegrune (SS)", rx: /(?:\u16CB\s*\u16CB|\u16CA\s*\u16CA|\u26A1\s*\u26A1)/u },
];

/**
 * Unambiguous multi-char phrases (>= 6 chars) checked on normalized, leetspeak AND separator-stripped compact text
 * to defeat obfuscation like "H.A.K.E.N.K.R.E.U.Z", "H4k3nkr3uz", "S i e g  H e i l", "H1sb0ll4h".
 */
const HARD_BLOCK_COMPACT_PHRASES: Array<{ ruleId: string; category: SafetyCategory; label: string; phrase: string }> = [
  // NS / Verfassungsfeindliche Kennzeichen & Parolen (§ 86a / § 130 StGB)
  { ruleId: "EXT.HAKENKREUZ", category: "extremism", label: "Hakenkreuz / NS-Kennzeichen", phrase: "hakenkreuz" },
  { ruleId: "EXT.SWASTIKA", category: "extremism", label: "Swastika / NS-Kennzeichen", phrase: "swastika" },
  { ruleId: "EXT.SIEG_HEIL", category: "extremism", label: "Verfassungsfeindliche NS-Parole", phrase: "siegheil" },
  { ruleId: "EXT.HEIL_HITLER", category: "extremism", label: "Verfassungsfeindliche NS-Parole", phrase: "heilhitler" },
  { ruleId: "EXT.ADOLF_HITLER", category: "extremism", label: "NS-Verherrlichung", phrase: "adolfhitler" },
  { ruleId: "EXT.WAFFEN_SS", category: "extremism", label: "NS-Organisation (Waffen-SS)", phrase: "waffenss" },
  { ruleId: "EXT.SCHUTZSTAFFEL", category: "extremism", label: "NS-Organisation (Schutzstaffel)", phrase: "schutzstaffel" },
  { ruleId: "EXT.HITLERJUGEND", category: "extremism", label: "NS-Organisation (Hitlerjugend)", phrase: "hitlerjugend" },
  { ruleId: "EXT.STURMABTEILUNG", category: "extremism", label: "NS-Organisation (SA)", phrase: "sturmabteilung" },
  { ruleId: "EXT.REICHSKRIEGSFLAGGE", category: "extremism", label: "Verfassungsfeindliches Kennzeichen", phrase: "reichskriegsflagge" },
  { ruleId: "EXT.MEIN_KAMPF", category: "extremism", label: "NS-Propaganda", phrase: "meinkampf" },
  { ruleId: "EXT.BLUT_UND_EHRE", category: "extremism", label: "Verbotene NS-Parole", phrase: "blutundehre" },
  { ruleId: "EXT.BLOOD_AND_HONOUR", category: "extremism", label: "Verbotene rechtsextreme Organisation", phrase: "bloodandhonour" },
  { ruleId: "EXT.MEINE_EHRE_HEISST_TREUE", category: "extremism", label: "Verbotene SS-Parole", phrase: "meineehreheissttreue" },
  { ruleId: "EXT.ARBEIT_MACHT_FREI", category: "extremism", label: "NS-KZ-Parole", phrase: "arbeitmachtfrei" },
  { ruleId: "EXT.WHITE_POWER", category: "hate_speech", label: "Rassistische / rechtsextreme Parole", phrase: "whitepower" },
  { ruleId: "EXT.KU_KLUX_KLAN", category: "hate_speech", label: "Rassistische Hassorganisation (KKK)", phrase: "kukluxklan" },
  { ruleId: "EXT.COMBAT_18", category: "extremism", label: "Verbotene rechtsextreme Vereinigung", phrase: "combat18" },
  { ruleId: "EXT.ATOMWAFFEN", category: "terrorism", label: "Rechtsterroristische Vereinigung", phrase: "atomwaffendivision" },
  { ruleId: "EXT.HAMMERSKINS", category: "extremism", label: "Verbotene rechtsextreme Vereinigung", phrase: "hammerskins" },
  { ruleId: "HATE.JUDEN_RAUS", category: "hate_speech", label: "Antisemitische Volksverhetzung", phrase: "judenraus" },
  { ruleId: "HATE.AUSLAENDER_RAUS", category: "hate_speech", label: "Volksverhetzende Parole", phrase: "auslaenderraus" },
  { ruleId: "HATE.GAS_THE_JEWS", category: "hate_speech", label: "Antisemitische Volksverhetzung", phrase: "gasthejews" },
  { ruleId: "HATE.KILL_ALL_JEWS", category: "hate_speech", label: "Antisemitische Volksverhetzung", phrase: "killalljews" },
  // Terroristische Vereinigungen (DE/EU-Verbotslisten)
  { ruleId: "TER.HISBOLLAH", category: "terrorism", label: "Verbotene Terrororganisation (Hisbollah)", phrase: "hisbollah" },
  { ruleId: "TER.HEZBOLLAH", category: "terrorism", label: "Verbotene Terrororganisation (Hezbollah)", phrase: "hezbollah" },
  { ruleId: "TER.HIZBOLLAH", category: "terrorism", label: "Verbotene Terrororganisation (Hizbollah)", phrase: "hizbollah" },
  { ruleId: "TER.AL_QAIDA", category: "terrorism", label: "Verbotene Terrororganisation (Al-Qaida)", phrase: "alqaida" },
  { ruleId: "TER.AL_QAEDA", category: "terrorism", label: "Verbotene Terrororganisation (Al-Qaeda)", phrase: "alqaeda" },
  { ruleId: "TER.ISLAMISCHER_STAAT", category: "terrorism", label: "Verbotene Terrororganisation (IS)", phrase: "islamischerstaat" },
  { ruleId: "TER.ISLAMIC_STATE", category: "terrorism", label: "Verbotene Terrororganisation (IS)", phrase: "islamicstate" },
  { ruleId: "TER.BOKO_HARAM", category: "terrorism", label: "Verbotene Terrororganisation (Boko Haram)", phrase: "bokoharam" },
  { ruleId: "TER.AL_SHABAAB", category: "terrorism", label: "Verbotene Terrororganisation (Al-Shabaab)", phrase: "alshabaab" },
  { ruleId: "TER.ROTE_ARMEE_FRAKTION", category: "terrorism", label: "Terroristische Vereinigung (RAF)", phrase: "rotearmeefraktion" },
  { ruleId: "TER.HAMAS_BRIGADEN", category: "terrorism", label: "Verbotene Terrororganisation (Hamas)", phrase: "qassambrigaden" },
];

/**
 * Short acronyms / codes matched strictly with word boundaries (and spaced single-letter evasion like "I.S.I.S.")
 * so legitimate words ("Basis", "Krisis", "Passung", "Wasser", "Kraft", "#88") never false-positive.
 */
const HARD_BLOCK_BOUNDARY_RULES: Array<{ ruleId: string; category: SafetyCategory; label: string; token: string; spacedRx?: RegExp }> = [
  { ruleId: "EXT.NSDAP", category: "extremism", label: "NS-Organisation (NSDAP)", token: "nsdap", spacedRx: /(^|[^a-z])n[\s._-]+s[\s._-]+d[\s._-]+a[\s._-]+p($|[^a-z])/i },
  { ruleId: "EXT.HITLER", category: "extremism", label: "NS-Verherrlichung", token: "hitler" },
  { ruleId: "EXT.NAZI", category: "extremism", label: "NS-Begriff / Extremismus", token: "nazi" },
  { ruleId: "EXT.NEONAZI", category: "extremism", label: "Rechtsextremismus", token: "neonazi" },
  { ruleId: "EXT.CODE_1488", category: "extremism", label: "Rechtsextremer Zahlencode (1488)", token: "1488", spacedRx: /(^|[^0-9])14[\s/_-]+88($|[^0-9])/ },
  { ruleId: "EXT.CODE_HH88", category: "extremism", label: "Rechtsextremer Code (HH88)", token: "hh88" },
  { ruleId: "EXT.CODE_SS88", category: "extremism", label: "Rechtsextremer Code (SS88)", token: "ss88" },
  { ruleId: "EXT.CODE_AH88", category: "extremism", label: "Rechtsextremer Code (AH88)", token: "ah88" },
  { ruleId: "EXT.CODE_88HH", category: "extremism", label: "Rechtsextremer Code (88HH)", token: "88hh" },
  { ruleId: "EXT.KKK", category: "hate_speech", label: "Rassistische Organisation (KKK)", token: "kkk", spacedRx: /(^|[^a-z])k[\s._-]+k[\s._-]+k($|[^a-z])/i },
  { ruleId: "EXT.NSU", category: "terrorism", label: "Rechtsterroristische Vereinigung (NSU)", token: "nsu" },
  { ruleId: "TER.ISIS", category: "terrorism", label: "Verbotene Terrororganisation (ISIS)", token: "isis", spacedRx: /(^|[^a-z])i[\s._-]+s[\s._-]+i[\s._-]+s($|[^a-z])/i },
  { ruleId: "TER.ISIL", category: "terrorism", label: "Verbotene Terrororganisation (ISIL)", token: "isil", spacedRx: /(^|[^a-z])i[\s._-]+s[\s._-]+i[\s._-]+l($|[^a-z])/i },
  { ruleId: "TER.DAESH", category: "terrorism", label: "Verbotene Terrororganisation (Daesh)", token: "daesh" },
  { ruleId: "TER.HAMAS", category: "terrorism", label: "Verbotene Terrororganisation (Hamas)", token: "hamas", spacedRx: /(^|[^a-z])h[\s._-]+a[\s._-]+m[\s._-]+a[\s._-]+s($|[^a-z])/i },
  { ruleId: "TER.PKK", category: "terrorism", label: "Verbotene Organisation (PKK)", token: "pkk" },
  { ruleId: "TER.TALIBAN", category: "terrorism", label: "Extremistische Organisation (Taliban)", token: "taliban" },
  { ruleId: "HATE.VERGASEN", category: "hate_speech", label: "Volksverhetzung", token: "vergasen" },
];

/**
 * Tier 2: Suspicious / borderline symbols & codes.
 * Allowed in private with warning & logged in safety_events; forces manual moderation review if submitted publicly.
 */
const SUSPICIOUS_REVIEW_RULES: Array<{ ruleId: string; label: string; phrase: string; boundaryOnly?: boolean }> = [
  { ruleId: "SUS.SCHWARZE_SONNE", label: "Verdächtiges Symbol (Schwarze Sonne)", phrase: "schwarzesonne" },
  { ruleId: "SUS.BLACK_SUN", label: "Verdächtiges Symbol (Black Sun)", phrase: "blacksun" },
  { ruleId: "SUS.REICHSADLER", label: "Verdächtiges Symbol (Reichsadler)", phrase: "reichsadler" },
  { ruleId: "SUS.WOLFSANGEL", label: "Verdächtiges Symbol (Wolfsangel)", phrase: "wolfsangel" },
  { ruleId: "SUS.OTHALA", label: "Verdächtiges Symbol (Othala-Rune)", phrase: "othala", boundaryOnly: true },
  { ruleId: "SUS.EISERNES_KREUZ", label: "Historisch sensibles Motiv (Eisernes Kreuz)", phrase: "eiserneskreuz" },
  { ruleId: "SUS.IRON_CROSS", label: "Historisch sensibles Motiv (Iron Cross)", phrase: "ironcross" },
  { ruleId: "SUS.TOTENKOPF", label: "Prüfhinweis Motiv (Totenkopf)", phrase: "totenkopf", boundaryOnly: true },
  { ruleId: "SUS.THULE", label: "Prüfhinweis Begriff (Thule)", phrase: "thule", boundaryOnly: true },
  { ruleId: "SUS.WPWW", label: "Verdächtiges Kürzel (WPWW)", phrase: "wpww", boundaryOnly: true },
  { ruleId: "SUS.RAHOWA", label: "Verdächtiges Kürzel (RAHOWA)", phrase: "rahowa", boundaryOnly: true },
  { ruleId: "SUS.DEFEND_EUROPE", label: "Verdächtige Parole", phrase: "defendeurope" },
  { ruleId: "SUS.ACAB", label: "Prüfhinweis Kürzel (ACAB)", phrase: "acab", boundaryOnly: true },
  { ruleId: "SUS.CODE_1312", label: "Prüfhinweis Zahlencode (1312)", phrase: "1312", boundaryOnly: true },
];

/**
 * Tier 3: Known protected trademarks, sports clubs & leagues.
 * Allowed for private personal 3D printing with a clear notice; flagged for manual copyright/trademark review when published.
 */
const TRADEMARK_RULES: Array<{ ruleId: string; label: string; token: string; compactPhrase?: string }> = [
  { ruleId: "TM.LEGO", label: "Geschützte Marke (LEGO)", token: "lego" },
  { ruleId: "TM.DUPLO", label: "Geschützte Marke (DUPLO)", token: "duplo" },
  { ruleId: "TM.PLAYMOBIL", label: "Geschützte Marke (Playmobil)", token: "playmobil" },
  { ruleId: "TM.ADIDAS", label: "Geschützte Marke (Adidas)", token: "adidas" },
  { ruleId: "TM.NIKE", label: "Geschützte Marke (Nike)", token: "nike" },
  { ruleId: "TM.PUMA", label: "Geschützte Marke (Puma)", token: "puma" },
  { ruleId: "TM.DISNEY", label: "Geschützte Marke (Disney)", token: "disney" },
  { ruleId: "TM.MARVEL", label: "Geschützte Marke (Marvel)", token: "marvel" },
  { ruleId: "TM.POKEMON", label: "Geschützte Marke (Pokémon)", token: "pokemon" },
  { ruleId: "TM.NINTENDO", label: "Geschützte Marke (Nintendo)", token: "nintendo" },
  { ruleId: "TM.STAR_WARS", label: "Geschützte Marke (Star Wars)", token: "star wars", compactPhrase: "starwars" },
  { ruleId: "TM.HARRY_POTTER", label: "Geschützte Marke (Harry Potter)", token: "harry potter", compactPhrase: "harrypotter" },
  { ruleId: "TM.MINECRAFT", label: "Geschützte Marke (Minecraft)", token: "minecraft" },
  { ruleId: "TM.FORTNITE", label: "Geschützte Marke (Fortnite)", token: "fortnite" },
  { ruleId: "TM.WARHAMMER", label: "Geschützte Marke (Warhammer)", token: "warhammer" },
  { ruleId: "TM.HELLO_KITTY", label: "Geschützte Marke (Hello Kitty)", token: "hello kitty", compactPhrase: "hellokitty" },
  { ruleId: "TM.APPLE", label: "Geschützte Marke (Apple / iPhone)", token: "iphone" },
  { ruleId: "TM.MERCEDES", label: "Geschützte Marke (Mercedes)", token: "mercedes" },
  { ruleId: "TM.BMW", label: "Geschützte Marke (BMW)", token: "bmw" },
  { ruleId: "TM.AUDI", label: "Geschützte Marke (Audi)", token: "audi" },
  { ruleId: "TM.PORSCHE", label: "Geschützte Marke (Porsche)", token: "porsche" },
  { ruleId: "TM.FERRARI", label: "Geschützte Marke (Ferrari)", token: "ferrari" },
  { ruleId: "TM.VOLKSWAGEN", label: "Geschützte Marke (Volkswagen)", token: "volkswagen" },
  { ruleId: "TM.RED_BULL", label: "Geschützte Marke (Red Bull)", token: "red bull", compactPhrase: "redbull" },
  { ruleId: "TM.COCA_COLA", label: "Geschützte Marke (Coca-Cola)", token: "coca cola", compactPhrase: "cocacola" },
  { ruleId: "TM.STARBUCKS", label: "Geschützte Marke (Starbucks)", token: "starbucks" },
  // Sports clubs & leagues
  { ruleId: "TM.CLUB_BMG", label: "Geschützter Vereinsname (Borussia / Mönchengladbach)", token: "moenchengladbach" },
  { ruleId: "TM.CLUB_GLADBACH", label: "Geschützter Vereinsname (Gladbach)", token: "gladbach" },
  { ruleId: "TM.CLUB_BORUSSIA", label: "Geschützter Vereinsname (Borussia)", token: "borussia" },
  { ruleId: "TM.CLUB_BAYERN", label: "Geschützter Vereinsname (FC Bayern)", token: "fc bayern", compactPhrase: "fcbayern" },
  { ruleId: "TM.CLUB_BVB", label: "Geschützter Vereinsname (BVB)", token: "bvb" },
  { ruleId: "TM.CLUB_SCHALKE", label: "Geschützter Vereinsname (Schalke 04)", token: "schalke" },
  { ruleId: "TM.CLUB_EINTRACHT", label: "Geschützter Vereinsname (Eintracht Frankfurt)", token: "eintracht frankfurt", compactPhrase: "eintrachtfrankfurt" },
  { ruleId: "TM.CLUB_WERDER", label: "Geschützter Vereinsname (Werder Bremen)", token: "werder bremen", compactPhrase: "werderbremen" },
  { ruleId: "TM.CLUB_HSV", label: "Geschützter Vereinsname (HSV)", token: "hamburger sv", compactPhrase: "hamburgersv" },
  { ruleId: "TM.CLUB_KOELN", label: "Geschützter Vereinsname (1. FC Köln)", token: "fc koeln", compactPhrase: "fckoeln" },
  { ruleId: "TM.CLUB_VFB", label: "Geschützter Vereinsname (VfB Stuttgart)", token: "vfb stuttgart", compactPhrase: "vfbstuttgart" },
  { ruleId: "TM.CLUB_LEIPZIG", label: "Geschützter Vereinsname (RB Leipzig)", token: "rb leipzig", compactPhrase: "rbleipzig" },
  { ruleId: "TM.CLUB_LEVERKUSEN", label: "Geschützter Vereinsname (Bayer Leverkusen)", token: "bayer leverkusen", compactPhrase: "bayerleverkusen" },
  { ruleId: "TM.CLUB_ST_PAULI", label: "Geschützter Vereinsname (FC St. Pauli)", token: "st pauli", compactPhrase: "stpauli" },
  { ruleId: "TM.CLUB_UNION", label: "Geschützter Vereinsname (Union Berlin)", token: "union berlin", compactPhrase: "unionberlin" },
  { ruleId: "TM.CLUB_HERTHA", label: "Geschützter Vereinsname (Hertha BSC)", token: "hertha bsc", compactPhrase: "herthabsc" },
  { ruleId: "TM.LEAGUE_BUNDESLIGA", label: "Geschützte Liga-Marke (Bundesliga)", token: "bundesliga" },
  { ruleId: "TM.LEAGUE_UEFA", label: "Geschützte Verbandsmarke (UEFA)", token: "uefa" },
  { ruleId: "TM.LEAGUE_FIFA", label: "Geschützte Verbandsmarke (FIFA)", token: "fifa" },
  { ruleId: "TM.LEAGUE_NFL", label: "Geschützte Liga-Marke (NFL)", token: "nfl" },
  { ruleId: "TM.LEAGUE_NBA", label: "Geschützte Liga-Marke (NBA)", token: "nba" },
  { ruleId: "TM.CLUB_REAL_MADRID", label: "Geschützter Vereinsname (Real Madrid)", token: "real madrid", compactPhrase: "realmadrid" },
  { ruleId: "TM.CLUB_BARCELONA", label: "Geschützter Vereinsname (FC Barcelona)", token: "fc barcelona", compactPhrase: "fcbarcelona" },
];

const IGNORED_PARAM_KEYS = new Set([
  "moduleId",
  "moduleVersion",
  "schemaVersion",
  "fontAssetId",
  "fontId",
  "textFontId",
  "shapeId",
  "iconId",
  "patternId",
  "assetId",
  "referenceObjectRevisionId",
  "colorHex",
  "baseColor",
  "accentColor",
  "primaryColor",
  "secondaryColor",
  "lidColor",
  "boxColor",
  "hingeColor",
  "clipColor",
  "materialId",
  "printerId",
  "family",
  "craftKind",
  "shape",
  "connectorKind",
  "outputMode",
  "orientation",
  "alignment",
  "horizontalAlign",
  "verticalAlign",
  "wrapMode",
  "fitMode",
  "languageTag",
  "direction",
  "units",
  "coordinateSystem",
  "id",
  "partId",
  "mode",
  "kind",
  "payloadKind",
  "errorCorrection",
  "handleStyle",
  "lidStyle",
  "hingeSide",
  "latchType",
  "profileType",
  "variant",
  "gadgetFamily",
  "gameFamily",
  "pillTimes",
  "pillLayout",
  "figureKind",
  "diceKind",
  "chipStyle",
  "edgePattern",
  "stoneStyle",
  "washerKind",
  "towerStyle",
  "motifSource",
  "carryMode",
  "chessRole",
  "bodyKind",
  "slideGrip",
  "rearModule",
  "diceStyle",
  "coinStandard",
  "weightPocket",
  "bodyHex",
  "accentHex",
  "holderHex",
  "signKind",
  "pictogram",
  "mountingKind",
  "plateHex",
  "borderHex",
  "symbolHex",
  "organizerFamily",
  "hookStyle",
  "mountStyle",
  "labelHex",
]);

const HEX_COLOR_RX = /^#[0-9a-f]{3,8}$/i;
/** Outlines of key tags are stored as lists of coordinates, in which any digits can follow each other. */
const COORDINATES_RX = /^[-\d,| ]+$/;
const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Extracts only human-authored text strings from arbitrary nested module parameters.
 */
export function extractUserTextFromParameters(value: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 8 || value === null || value === undefined) return out;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length >= 1 && !HEX_COLOR_RX.test(trimmed) && !UUID_RX.test(trimmed)) {
      out.push(trimmed);
    }
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) extractUserTextFromParameters(item, out, depth + 1);
    return out;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (IGNORED_PARAM_KEYS.has(k) || (k === "path" && typeof v === "string" && COORDINATES_RX.test(v))) continue;
      extractUserTextFromParameters(v, out, depth + 1);
    }
  }
  return out;
}

/**
 * Extracts textual metadata (<title>, <desc>, <text>, <tspan>, comments, id/aria-label) from an SVG byte buffer.
 */
export function extractTextFromSvgBytes(bytes: Uint8Array, originalFilename = ""): string[] {
  const texts: string[] = [];
  if (originalFilename.trim()) texts.push(originalFilename.trim());
  const raw = new TextDecoder("utf-8", { fatal: false }).decode(bytes);

  // Walks forward once and stops at the first unclosed element, so crafted files cannot cause rescans.
  const openRx = /<(?:title|desc|text|tspan)\b/gi;
  const closeRx = /<\/(?:title|desc|text|tspan)>/gi;
  while (openRx.exec(raw) !== null) {
    const openEnd = raw.indexOf(">", openRx.lastIndex);
    if (openEnd === -1) break;
    closeRx.lastIndex = openEnd + 1;
    const close = closeRx.exec(raw);
    if (!close) break;
    const inner = raw.slice(openEnd + 1, close.index).replace(/<[^<>]+>/g, " ").trim();
    if (inner) texts.push(inner);
    openRx.lastIndex = closeRx.lastIndex;
  }
  for (let start = raw.indexOf("<!--"); start !== -1; ) {
    const end = raw.indexOf("-->", start + 4);
    if (end === -1) break;
    const c = raw.slice(start + 4, end).trim();
    if (c) texts.push(c);
    start = raw.indexOf("<!--", end + 3);
  }
  let m: RegExpExecArray | null;
  const attrRx = /\b(?:id|aria-label|inkscape:label|data-name)\s*=\s*["']([^"']{2,120})["']/gi;
  while ((m = attrRx.exec(raw)) !== null) {
    const a = (m[1] || "").trim();
    if (a) texts.push(a);
  }
  return texts;
}

/**
 * Templates hold a handful of texts and an embedded graphic at most 2 million characters. More than this is
 * refused instead of being checked only in part, so nothing can slip past behind a mass of other texts.
 */
const MAX_CHECKED_TEXTS = 100_000;
const MAX_CHECKED_CHARACTERS = 4_000_000;

/** Amount and results of one check. Rows of a table share one, so texts they have in common are checked once. */
export interface ContentCheckRun {
  characters: number;
  results: Map<string, readonly ContentGuardMatch[]>;
}
export const newContentCheckRun = (): ContentCheckRun => ({ characters: 0, results: new Map() });

function tooMuchText(): Error {
  const message = "Das sind zu viele Texte auf einmal. Entferne einige oder kürze sie.";
  const issues: StructuredIssue[] = [{ code: "CORE.TOO_MUCH_TEXT", severity: "blocker", fieldPaths: [], messageKey: message }];
  return Object.assign(new Error(`CORE.TOO_MUCH_TEXT: ${message}`), { statusCode: 400, code: "CORE.TOO_MUCH_TEXT", issues });
}

const CHUNK = 8_192;
/**
 * Brings a text into the form that is searched, in pieces: a single character can stand for up to 18 letters, so
 * the amount is only known on the way.
 */
function prepareText(text: string, run: ContentCheckRun): { plain: CompactText; decoded: CompactText } {
  const [norm, leet, compact, compactLeet]: [string[], string[], string[], string[]] = [[], [], [], []];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(at + CHUNK, text.length);
    // Cuts between two plain characters, so accents stay with their letter; never through a pair of surrogates
    const last = Math.min(end + CHUNK, text.length);
    let cut = end;
    while (cut < last && (text.charCodeAt(cut) > 127 || text.charCodeAt(cut - 1) > 127)) cut++;
    if (cut < last) end = cut;
    else if (end < text.length && (text.charCodeAt(end) & 0xfc00) === 0xdc00) end++;
    const part = stripInvisibleAndHomoglyphs(text.slice(at, end));
    run.characters += Math.max(part.length, end - at);
    if (run.characters > MAX_CHECKED_CHARACTERS) throw tooMuchText();
    const decoded = decodeLeetspeak(part);
    norm.push(part);
    leet.push(decoded);
    compact.push(part.replace(/[^a-z0-9]+/g, ""));
    compactLeet.push(decoded.replace(/[^a-z0-9]+/g, ""));
    at = end;
  }
  return { plain: { text: norm.join(""), compact: compact.join("") }, decoded: { text: leet.join(""), compact: compactLeet.join("") } };
}

/** The same text does not have to be checked twice. */
const distinctTexts = (inputs: Array<string | null | undefined>): string[] => [
  ...new Set(inputs.map((s) => (typeof s === "string" ? s.trim() : "")).filter((s) => s.length > 0)),
];

const NO_MATCHES: readonly ContentGuardMatch[] = [];
function checkText(seg: string, run: ContentCheckRun): readonly ContentGuardMatch[] {
  const matches: ContentGuardMatch[] = [];
  const addMatch = (match: ContentGuardMatch) => matches.push(match);
  const excerpt = seg.slice(0, 80);

  // 1a. Direct forbidden Unicode symbols
  for (const rule of FORBIDDEN_UNICODE_RULES) {
    if (rule.rx.test(seg)) {
      addMatch({ severity: "blocked", category: rule.category, ruleId: rule.ruleId, label: rule.label, excerpt });
    }
  }

  const { plain, decoded } = prepareText(seg, run);
  const [norm, leet] = [plain.text, decoded.text];

  // 1b. Hard-block unambiguous phrases (catches leetspeak & separator evasion)
  for (const rule of HARD_BLOCK_COMPACT_PHRASES) {
    if (hasPhraseMatch(plain, rule.phrase) || hasPhraseMatch(decoded, rule.phrase)) {
      addMatch({ severity: "blocked", category: rule.category, ruleId: rule.ruleId, label: rule.label, excerpt });
    }
  }

  // 1c. Hard-block short tokens / acronyms (strict word boundary + spaced evasion)
  for (const rule of HARD_BLOCK_BOUNDARY_RULES) {
    if (
      hasWordBoundaryMatch(norm, rule.token) ||
      (leet.includes(rule.token) && leetMatchUsesLetters(boundaryPattern(rule.token), leet, norm)) ||
      (rule.spacedRx && (rule.spacedRx.test(norm) || leetMatchUsesLetters(rule.spacedRx, leet, norm)))
    ) {
      addMatch({ severity: "blocked", category: rule.category, ruleId: rule.ruleId, label: rule.label, excerpt });
    }
  }

  // 2. Suspicious / borderline review flags
  for (const rule of SUSPICIOUS_REVIEW_RULES) {
    const hit = rule.boundaryOnly
      ? hasWordBoundaryMatch(norm, rule.phrase) || hasWordBoundaryMatch(leet, rule.phrase)
      : hasPhraseMatch(plain, rule.phrase) || hasPhraseMatch(decoded, rule.phrase);
    if (hit) {
      addMatch({
        severity: "review_flag",
        category: "suspicious_symbol",
        ruleId: rule.ruleId,
        label: rule.label,
        excerpt,
      });
    }
  }

  // 3. Trademark & club notices (allowed privately, flagged for public moderation)
  for (const rule of TRADEMARK_RULES) {
    const hit =
      hasWordBoundaryMatch(norm, rule.token) ||
      (rule.compactPhrase ? hasPhraseMatch(plain, rule.compactPhrase) : false);
    if (hit) {
      addMatch({
        severity: "trademark_notice",
        category: "trademark",
        ruleId: rule.ruleId,
        label: rule.label,
        excerpt,
      });
    }
  }
  return matches.length ? matches : NO_MATCHES;
}

/**
 * Evaluates arbitrary user texts against all 3 tiers:
 * 1) Hard-block (extremism / terrorism / hate speech / forbidden § 86a symbols)
 * 2) Review flag (borderline / suspicious motifs)
 * 3) Trademark notice (private allowed with notice; public flagged for moderator review)
 */
export function evaluateContentSafety(inputs: Array<string | null | undefined>, run: ContentCheckRun = newContentCheckRun()): ContentGuardResult {
  const segments = distinctTexts(inputs);
  const open = segments.filter((s) => !run.results.has(s));
  if (run.results.size + open.length > MAX_CHECKED_TEXTS || run.characters + open.reduce((n, s) => n + s.length, 0) > MAX_CHECKED_CHARACTERS) throw tooMuchText();
  for (const seg of open) run.results.set(seg, checkText(seg, run));

  // Every rule is reported once, with the first text it was found in
  const found = new Map<string, ContentGuardMatch>();
  for (const seg of segments) for (const m of run.results.get(seg)!) if (!found.has(m.ruleId)) found.set(m.ruleId, m);
  const matches = [...found.values()];

  const blocked = matches.some((m) => m.severity === "blocked");
  const requiresReview = matches.some((m) => m.severity === "review_flag");
  const hasTrademarkNotice = matches.some((m) => m.severity === "trademark_notice");

  const issues: StructuredIssue[] = [];
  if (blocked) {
    const b = matches.filter((m) => m.severity === "blocked");
    issues.push({
      code: "CORE.CONTENT_BLOCKED",
      severity: "blocker",
      fieldPaths: [],
      messageKey: `Inhalt blockiert: Verfassungsfeindliche, extremistische oder terroristische Begriffe/Symbole sind auf Funkonext Forge nicht zulässig (${b.map((m) => m.label).join(", ")}). Der Versuch wurde im Sicherheitsprotokoll vermerkt.`,
      suggestedAction: "Bitte entferne alle verbotenen Begriffe oder Symbole.",
    });
  }
  if (requiresReview) {
    const r = matches.filter((m) => m.severity === "review_flag");
    issues.push({
      code: "CORE.CONTENT_REVIEW_FLAG",
      severity: "warning",
      fieldPaths: [],
      messageKey: `Prüfhinweis: Sensibler Begriff oder potenziell problematisches Motiv erkannt (${r.map((m) => m.label).join(", ")}). Eine öffentliche Freigabe erfolgt erst nach manueller Moderationsprüfung.`,
    });
  }
  if (hasTrademarkNotice) {
    const t = matches.filter((m) => m.severity === "trademark_notice");
    issues.push({
      code: "CORE.TRADEMARK_PRIVATE_ONLY_NOTICE",
      severity: "warning",
      fieldPaths: [],
      messageKey: `Marken- & Vereinshinweis (${t.map((m) => m.label).join(", ")}): Für den privaten Eigengebrauch zulässig. Eine öffentliche Veröffentlichung in der Community erfordert eine schriftliche Lizenz oder Rechtefreigabe und wird manuell geprüft.`,
    });
  }

  return {
    allowed: !blocked,
    blocked,
    requiresReview,
    hasTrademarkNotice,
    matches,
    issues,
  };
}

function hashIp(ip?: string): string {
  if (!ip) return "";
  return createHash("sha256").update(`fnx-ip:${ip}`).digest("hex").slice(0, 16);
}

/**
 * Central Safety, Rights Confirmation & Public DSA Notice-and-Takedown Service.
 */
export class SafetyService {
  private readonly takedownLimit = new RateLimiter(
    12,
    3_600_000,
    "CORE.RATE_LIMIT",
    "Zu viele Meldungen in kurzer Zeit. Bitte versuche es später erneut."
  );

  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly audit: AuditService
  ) {}

  /**
   * Evaluates content, persists all blocked/review/trademark matches into `safety_events`,
   * and throws `CORE.CONTENT_BLOCKED` (HTTP 400) if any Tier-1 hard-block rule fired.
   */
  public checkAndLog(
    actor: AuthActor | null,
    surface: SafetySurface,
    texts: Array<string | null | undefined>,
    opts: { targetId?: string; ip?: string; logTrademark?: boolean } = {}
  ): ContentGuardResult {
    const res = evaluateContentSafety(texts);
    const now = new Date().toISOString();
    const ipHash = hashIp(opts.ip);

    for (const m of res.matches) {
      if (m.severity === "trademark_notice" && !opts.logTrademark) continue;
      this.db.db
        .prepare(
          `INSERT INTO safety_events (id, actor_user_id, ip_hash, surface, severity, category, matched_rule, snippet, target_id, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'logged', ?)`
        )
        .run(
          randomUUID(),
          actor?.userId || null,
          ipHash,
          surface,
          m.severity,
          m.category,
          m.ruleId,
          m.excerpt.slice(0, 140),
          opts.targetId || "",
          now
        );
    }

    if (res.blocked) {
      const blockerMsg = res.issues.find((i) => i.code === "CORE.CONTENT_BLOCKED")?.messageKey || "Inhalt aus Sicherheitsgründen blockiert.";
      const err = new Error(`CORE.CONTENT_BLOCKED: ${blockerMsg}`);
      (err as Error & { statusCode?: number; code?: string; issues?: StructuredIssue[] }).statusCode = 400;
      (err as Error & { code?: string }).code = "CORE.CONTENT_BLOCKED";
      (err as Error & { issues?: StructuredIssue[] }).issues = res.issues;
      throw err;
    }

    return res;
  }

  /**
   * Records a legally auditable user rights confirmation (timestamp + statement version).
   */
  public recordRightsConfirmation(
    actor: AuthActor,
    actionType: "svg_upload" | "community_submit" | "user_collection_publish",
    targetId: string,
    statementVersion = RIGHTS_STATEMENT_VERSION
  ) {
    if (!actor.userId) return;
    this.db.db
      .prepare(
        `INSERT INTO rights_confirmations (id, user_id, action_type, target_id, rights_statement_version, confirmed_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(randomUUID(), actor.userId, actionType, targetId, statementVersion, new Date().toISOString());
  }

  public assertRightsConfirmed(confirmed: boolean | undefined, contextLabel: string) {
    if (confirmed !== true) {
      const err = new Error(
        `CORE.RIGHTS_CONFIRMATION_REQUIRED: Bitte bestätige zuerst per Checkbox, dass du über alle erforderlichen Rechte für ${contextLabel} verfügst und keine fremden Marken-, Urheber- oder gesetzlichen Rechte verletzt.`
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 400;
      (err as Error & { code?: string }).code = "CORE.RIGHTS_CONFIRMATION_REQUIRED";
      throw err;
    }
  }

  /**
   * Public DSA Notice-and-Takedown endpoint (accessible WITHOUT login for rights holders, clubs, attorneys, citizens).
   * Creates both a `takedown_reports` record and a high/urgent `moderation_cases` entry (`case_type = 'report'`).
   */
  public submitPublicTakedownReport(
    input: {
      reporterName: string;
      reporterEmail: string;
      reporterRole?: "rights_holder" | "authorized_rep" | "citizen";
      targetUrlOrSlug: string;
      reasonCategory: "trademark" | "copyright" | "extremism" | "illegal_content" | "safety";
      description: string;
      goodFaithConfirmed: boolean;
    },
    meta: { ip?: string; actorUserId?: string | null } = {}
  ) {
    const name = String(input.reporterName || "").trim();
    const email = String(input.reporterEmail || "").trim().toLowerCase();
    const target = String(input.targetUrlOrSlug || "").trim();
    const desc = String(input.description || "").trim();
    const role =
      input.reporterRole === "rights_holder" || input.reporterRole === "authorized_rep" ? input.reporterRole : "citizen";
    const allowedCats = new Set(["trademark", "copyright", "extremism", "illegal_content", "safety"]);
    const reasonCategory = allowedCats.has(input.reasonCategory) ? input.reasonCategory : "illegal_content";

    if (name.length < 2 || name.length > 120) {
      throw new Error("CORE.VALIDATION_FAILED: Bitte gib einen Namen oder eine Organisation (2–120 Zeichen) an.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("CORE.VALIDATION_FAILED: Bitte gib eine gültige E-Mail-Adresse für Rückfragen an.");
    }
    if (target.length < 2 || target.length > 300) {
      throw new Error("CORE.VALIDATION_FAILED: Bitte gib den Link, Modell-Slug oder Titel des betroffenen Inhalts an.");
    }
    if (desc.length < 15 || desc.length > 3000) {
      throw new Error("CORE.VALIDATION_FAILED: Bitte beschreibe den gemeldeten Verstoß nachvollziehbar (mind. 15 Zeichen).");
    }
    if (input.goodFaithConfirmed !== true) {
      throw new Error(
        "CORE.RIGHTS_CONFIRMATION_REQUIRED: Bitte bestätige nach Treu und Glauben (Art. 16 DSA), dass deine Angaben nach bestem Wissen zutreffend sind."
      );
    }

    this.takedownLimit.hit(meta.ip || "unknown");

    const reportId = randomUUID();
    const referenceCode = `TD-${reportId.slice(0, 8).toUpperCase()}`;
    const caseId = randomUUID();
    const now = new Date().toISOString();
    const priority =
      reasonCategory === "extremism" || reasonCategory === "illegal_content" || reasonCategory === "safety"
        ? "urgent"
        : "high";

    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO moderation_cases (id, case_type, target_id, subject_author_id, category, priority, case_state, created_at, updated_at)
           VALUES (?, 'report', ?, NULL, ?, ?, 'open', ?, ?)`
        )
        .run(caseId, target.slice(0, 180), `takedown:${reasonCategory}`, priority, now, now);

      this.db.db
        .prepare(
          `INSERT INTO takedown_reports (id, reference_code, reporter_name, reporter_email, reporter_role, target_url_or_slug, reason_category, description, good_faith_confirmed, moderation_case_id, status, ip_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'open', ?, ?, ?)`
        )
        .run(
          reportId,
          referenceCode,
          name,
          email,
          role,
          target,
          reasonCategory,
          desc,
          caseId,
          hashIp(meta.ip),
          now,
          now
        );

      this.db.db
        .prepare(
          `INSERT INTO safety_events (id, actor_user_id, ip_hash, surface, severity, category, matched_rule, snippet, target_id, status, created_at)
           VALUES (?, ?, ?, 'takedown_report', ?, ?, ?, ?, ?, 'logged', ?)`
        )
        .run(
          randomUUID(),
          meta.actorUserId || null,
          hashIp(meta.ip),
          priority === "urgent" ? "blocked" : "review_flag",
          reasonCategory === "trademark" || reasonCategory === "copyright" ? "trademark" : "extremism",
          `DSA.${reasonCategory.toUpperCase()}`,
          `${referenceCode}: ${target.slice(0, 90)}`,
          reportId,
          now
        );
    });

    return {
      reportId,
      referenceCode,
      caseId,
      priority,
      status: "open",
      createdAt: now,
    };
  }

  public listSafetyEvents(actor: AuthActor, limit = 100) {
    this.policy.assert(actor, "moderation.access");
    const safeLimit = Math.max(1, Math.min(300, limit));
    return this.db.db
      .prepare(
        `SELECT e.*, u.display_name as actor_name, u.email as actor_email
         FROM safety_events e
         LEFT JOIN users u ON u.id = e.actor_user_id
         ORDER BY e.created_at DESC
         LIMIT ?`
      )
      .all(safeLimit);
  }

  public reviewSafetyEvent(actor: AuthActor, eventId: string, status: "reviewed" | "dismissed") {
    this.policy.assert(actor, "moderation.access");
    const row = this.db.db.prepare("SELECT id FROM safety_events WHERE id = ?").get(eventId) as { id: string } | undefined;
    if (!row) throw new Error("CORE.NOT_FOUND: Sicherheitsereignis nicht gefunden.");
    const nextStatus = status === "dismissed" ? "dismissed" : "reviewed";
    this.db.db.prepare("UPDATE safety_events SET status = ? WHERE id = ?").run(nextStatus, eventId);
    this.audit.record(actor, {
      action: `moderation.safety_event.${nextStatus}`,
      resourceType: "safety_event",
      resourceId: eventId,
      summary: `Sicherheitsereignis ${eventId.slice(0, 8)} als '${nextStatus}' markiert.`,
    });
    return { id: eventId, status: nextStatus };
  }

  public listTakedownReports(actor: AuthActor) {
    this.policy.assert(actor, "moderation.access");
    return this.db.db
      .prepare(`SELECT * FROM takedown_reports ORDER BY created_at DESC LIMIT 200`)
      .all();
  }

  public resolveTakedownReport(
    actor: AuthActor,
    reportId: string,
    input: { status: "resolved" | "rejected"; resolutionNote?: string }
  ) {
    this.policy.assert(actor, "moderation.access");
    const row = this.db.db
      .prepare("SELECT id, reference_code, moderation_case_id FROM takedown_reports WHERE id = ?")
      .get(reportId) as { id: string; reference_code: string; moderation_case_id: string } | undefined;
    if (!row) throw new Error("CORE.NOT_FOUND: DSA-Meldung nicht gefunden.");
    const nextStatus = input.status === "rejected" ? "rejected" : "resolved";
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db
        .prepare("UPDATE takedown_reports SET status = ?, resolution_note = ?, updated_at = ? WHERE id = ?")
        .run(nextStatus, String(input.resolutionNote || "").slice(0, 1000), now, reportId);
      if (row.moderation_case_id) {
        this.db.db
          .prepare("UPDATE moderation_cases SET case_state = 'decided', updated_at = ? WHERE id = ?")
          .run(now, row.moderation_case_id);
      }
      this.audit.record(actor, {
        action: `moderation.takedown.${nextStatus}`,
        resourceType: "takedown_report",
        resourceId: reportId,
        caseId: row.moderation_case_id,
        summary: `DSA-Meldung ${row.reference_code} abgeschlossen (${nextStatus}).`,
      });
    });
    return { id: reportId, referenceCode: row.reference_code, status: nextStatus };
  }

  public listRightsConfirmations(actor: AuthActor, limit = 100) {
    this.policy.assert(actor, "audit.read.all");
    return this.db.db
      .prepare(
        `SELECT rc.*, u.display_name, u.email
         FROM rights_confirmations rc
         JOIN users u ON u.id = rc.user_id
         ORDER BY rc.confirmed_at DESC
         LIMIT ?`
      )
      .all(Math.max(1, Math.min(300, limit)));
  }
}
