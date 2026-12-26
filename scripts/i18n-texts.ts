/**
 * Sammelt die deutschen Texte der Oberfläche aus dem Quelltext und vergleicht sie mit dem englischen Wörterbuch.
 *
 *   npx tsx scripts/i18n-texts.ts            zeigt fehlende und überflüssige Einträge
 *   npx tsx scripts/i18n-texts.ts --json     gibt die fehlenden Texte je Datei als JSON aus
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");

/** Hier entstehen die Texte, die auf der Seite erscheinen. */
const SOURCES = ["apps/web/src", "packages/ui/src", "packages/contracts/src", "packages/core/src", "packages/geometry/src", "packages/modules/labels/src", "packages/modules/spare-parts/src", "apps/api/src"];

/**
 * Bleibt deutsch: Rechtstexte (verbindlich ist die deutsche Fassung), Katalogeinträge und ihre Vorlagen (Inhalte,
 * keine Oberfläche), Dateinamen, Texte für Suchmaschinen und Meldungen, die nur im Protokoll des Servers stehen.
 */
const SKIPPED_FILES = [
  "apps/web/src/LegalPages.tsx", "apps/web/src/legal-config.ts", "apps/web/src/i18n/", "packages/ui/src/i18n/",
  "apps/api/src/catalog-library.ts", "apps/api/src/games-catalog.ts", "apps/api/src/seo.ts", "apps/api/src/server.ts", "apps/api/src/backup.ts",
 "packages/modules/labels/src/templates.ts", "packages/modules/labels/src/keychain-templates.ts",
  "packages/modules/labels/src/gadget-templates.ts", "packages/modules/labels/src/tabletop-templates.ts", "packages/modules/labels/src/keychain-designs.ts",
  "packages/modules/spare-parts/src/templates.ts",
  "packages/contracts/src/openapi.ts", "packages/contracts/src/export-name.ts", "packages/core/src/content-guard.ts", "packages/core/src/cloud-sync.ts", "packages/core/src/mail-texts.ts",
];

/** Eigenschaften und Attribute, deren Text man liest. */
const TEXT_NAMES = new Set([
  "title", "label", "aria-label", "ariaLabel", "aria-description", "aria-valuetext", "placeholder", "alt", "hint", "text", "description", "summary", "message",
  "messageKey", "suggestedAction", "name", "header", "subtitle", "heading", "help", "note", "badge", "caption", "empty", "emptyText", "confirmLabel", "action", "detail", "details", "body", "intro",
  "tip", "short", "long", "question", "answer", "reason", "blurb", "info", "warning", "displayName", "tagline", "group", "category", "unit", "steps", "lead",
]);
/** Eigenschaften und Attribute, deren Wert nie gelesen wird. */
const CODE_NAMES = new Set([
  "className", "style", "id", "key", "href", "src", "type", "d", "viewBox", "fill", "stroke", "code", "kind", "role", "fieldPath", "slug", "icon", "path", "color", "background",
  "fontFamily", "font", "fontId", "rel", "target", "method", "htmlFor", "transform", "border", "padding", "margin", "gridTemplateColumns", "accept", "autoComplete", "inputMode", "templateId", "moduleId", "sql",
]);

const LETTERS = /\p{L}{2,}/u;
/** Meldungen des Servers beginnen mit ihrem Code, angezeigt wird nur der Satz dahinter. */
const CODE_PREFIX = /^[A-Z]+\.[A-Z0-9_]+: /;
const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();
const GERMAN = /[äöüßÄÖÜ„“]|\b(der|die|das|und|oder|nicht|kein|keine|ein|eine|mit|für|von|zu|zum|zur|im|auf|ist|sind|wird|werden|dein|deine|du|bitte|aus|bei|nur|noch|alle|nach|wie|mehr|diese|dieser|dieses|dich|dir|wurde|kann)\b/iu;
const looksReadable = (text: string) => LETTERS.test(text) && !/^[\w./:#@%-]*[_/#@:][\w./:#@%-]*$/.test(text) && !/^[a-z][\w-]*$/.test(text) && !/^[A-Z]+\.[A-Z0-9_]+$/.test(text);

/** Namen und Kennungen, die in jeder Sprache gleich bleiben. */
const UNTRANSLATED = new Set(["Offer", "Question", "Answer", "Content-Type", "Deutsch", "English", "Français", "Español", "Nederlands", "Supabase Storage", "Cloudinary CDN", "Lucy", "Cherry"]);
const KEYBOARD = /^(Enter|Escape|Tab|Space|Home|End|Delete|Backspace|Shift|Control|Alt|Meta|Arrow\w+|Page(Up|Down))$/;
/** Aufrufe, die Text nur vergleichen, suchen oder an den Browser geben. */
const CODE_CALLS = /(^|\.)(includes|indexOf|startsWith|endsWith|has|get|getAll|delete|t|split|join|replace|replaceAll|match|test|getItem|setItem|removeItem|readSetting|writeSetting|addEventListener|removeEventListener|querySelector(All)?|createElement(NS)?|setAttribute|getElementById|getContext|header|setHeader|append|closest|dispatchEvent|once|localeCompare|assert\w*|Set|Map|RegExp|Event|CustomEvent)$/;
/** `x === "Wort"`, `case "Wort"` oder `liste.includes("Wort")` prüfen Daten und zeigen nichts an. */
const isCompared = (node: ts.Node) =>
  ts.isBinaryExpression(node.parent) && /^[!=]==?$/.test(node.parent.operatorToken.getText()) || ts.isCaseClause(node.parent) || ts.isElementAccessExpression(node.parent) ||
  ts.isCallExpression(node.parent) && CODE_CALLS.test(node.parent.expression.getText()) || ts.isNewExpression(node.parent) && !/Error$/.test(node.parent.expression.getText());

/** Tabellen wie { suspended: "Gesperrt" } und Listen wie ["hex", "Waben"]. Ausgenommen sind Schriftarten, die Eigennamen der FORGE-Formen und schon englische Bezeichnungen. */
const inTable = (node: ts.Node, file: string) =>
  ts.isPropertyAssignment(node.parent) && !/\/i18n\.ts$/.test(file) || ts.isArrayLiteralExpression(node.parent) && !/^\["F-\d/.test(node.parent.getText());
const isEnglishName = (node: ts.Node, file: string) =>
  /\/text-dictionary\.ts$/.test(file) && !GERMAN.test(node.getText()) || nameOf(node) === "labelEn" ||
  file.endsWith("keychain-forge-file.ts") && /FONT/.test(ts.findAncestor(node, ts.isVariableDeclaration)?.name.getText() ?? "");

export interface FoundText { text: string; file: string; line: number }

const isStringy = (node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);

function nameOf(node: ts.Node): string | null {
  const parent = node.parent;
  if (!parent) return null;
  if (ts.isJsxAttribute(parent)) return parent.name.getText();
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) return parent.parent.name.getText();
  if (ts.isPropertyAssignment(parent) && parent.initializer === node) return parent.name.getText().replace(/["']/g, "");
  if (ts.isConditionalExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isBinaryExpression(parent) || ts.isArrayLiteralExpression(parent) || ts.isAsExpression(parent)) return nameOf(parent);
  return null;
}

/** Beim Zeichnen bleibt nur Text neben Text stehen: Elemente trennen, alles andere zählt als wechselnder Teil. */
function jsxRuns(children: ts.NodeArray<ts.JsxChild>): string[] {
  const runs: string[] = [];
  let pieces: Array<string | null> = [];
  const flush = () => {
    while (pieces.length && (pieces[0] === null || !LETTERS.test(pieces[0]!) && pieces[0]!.trim() === "")) pieces.shift();
    while (pieces.length && (pieces.at(-1) === null || pieces.at(-1)!.trim() === "")) pieces.pop();
    if (pieces.some((p) => p !== null && LETTERS.test(p))) {
      let n = 0;
      runs.push(squeeze(pieces.map((p) => p ?? `{${n++}}`).join("")));
      // Anything else than text in between (an element, for instance) leaves the parts on their own
      if (n > 0) runs.push(...pieces.filter((p): p is string => p !== null && LETTERS.test(p)).map((p) => `~${squeeze(p)}`));
    }
    pieces = [];
  };
  for (const child of children) {
    if (ts.isJsxText(child)) {
      if (child.containsOnlyTriviaWhiteSpaces) continue;
      // Same rule as the compiler: line breaks around text disappear
      const lines = child.text.split("\n");
      const text = lines.map((line, i) => (i > 0 ? line.trimStart() : line)).map((line, i) => (i < lines.length - 1 ? line.trimEnd() : line)).filter(Boolean).join(" ");
      pieces.push(text.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    } else if (ts.isJsxExpression(child)) {
      const e = child.expression;
      if (!e) continue;
      if (isStringy(e)) pieces.push(e.text);
      else if (/<[A-Za-z>]/.test(e.getText()) && !/<number>|Array</.test(e.getText())) flush();
      else pieces.push(null);
    } else flush();
  }
  flush();
  return runs;
}

export function collectTexts(): FoundText[] {
  const files = SOURCES.flatMap((dir) =>
    (readdirSync(path.join(root, dir), { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f) && !f.includes("node_modules"))
      .map((f) => `${dir}/${f.replace(/\\/g, "/")}`)
  ).filter((f) => !SKIPPED_FILES.some((skip) => f.startsWith(skip)));
  const found = new Map<string, FoundText>();
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(path.join(root, file), "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const isWeb = file.startsWith("apps/web") || file.startsWith("packages/ui");
    const add = (raw: string, node: ts.Node) => {
      // Emojis in front and arrows behind are no part of the text, the translator puts them back
      const text = squeeze(raw).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D←+✓✕]+ /u, "").replace(/ [→←↗]$/, "");
      // Printed on the sign itself, or a file format
      if (!/\p{Ll}/u.test(text) && /\p{Lu}{4,}/u.test(text) && !isWeb || /^<(\?xml|p>|svg )/.test(text)) return;
      if (!LETTERS.test(text.replace(/\{\d\}/g, "")) || found.has(text) || UNTRANSLATED.has(text)) return;
      found.set(text, { text, file, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
    };
    const wanted = (text: string, node: ts.Node) => {
      const name = nameOf(node);
      if (name && CODE_NAMES.has(name) || isEnglishName(node, file)) return false;
      if (!looksReadable(text)) return Boolean(name && isWeb && ["title", "label", "aria-label", "placeholder"].includes(name) && /^\p{Lu}/u.test(text));
      if (GERMAN.test(text)) return true;
      // Single words in lists and conditions, such as ["Vorn", "Hinten"]
      if (/^(\p{Extended_Pictographic}\uFE0F? )?\p{Lu}\p{Ll}{2,}([ ,/-]+[\p{L}\d]+)*[.!?…]?$/u.test(text) && !KEYBOARD.test(text) && !isCompared(node)) {
        // shape("star", "Stern", …) names its shapes as arguments
        return isWeb || /\/(contracts|labels|spare-parts)\/src/.test(file) && (inTable(node, file) || Boolean(name && TEXT_NAMES.has(name)) || ts.isCallExpression(node.parent) && file.endsWith("shape-library.ts"));
      }
      // Sentences without any of the words above, such as `Einsprüche (${n} offen)` or "E-Mails warten"
      if ((isWeb || /\/(contracts|labels|spare-parts)\/src\/(?!i18n|numbers)/.test(file)) && !isCompared(node) && /^(\{\d\}|\p{Lu}[\p{L}\d-]*)[ ,:(]/u.test(text) && /\p{L}{4,}/u.test(text) && !/[<>;=/]|--|#[0-9a-f]{3}|\b(px|solid|ease|rgba?)\b/.test(text)) return true;
      return Boolean(name && TEXT_NAMES.has(name) && /^[\p{Lu}\d{+]/u.test(text));
    };
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
      if (ts.isVariableDeclaration(node) && file === "packages/contracts/src/i18n.ts" && /^(EN|FR|ES|NL)$/.test(node.name.getText())) return;
      // Diagnostics for the operator never reach a visitor
      if (ts.isCallExpression(node) && /^console\./.test(node.expression.getText())) return;
      if (ts.isCallExpression(node) && /\.(prepare|exec)$/.test(node.expression.getText())) return;
      if (ts.isJsxElement(node) || ts.isJsxFragment(node)) jsxRuns(node.children).forEach((run) => add(run.replace(/^~/, ""), node));
      if (ts.isJsxText(node)) return;
      if (isStringy(node)) {
        if (wanted(node.text, node)) add(node.text.replace(CODE_PREFIX, ""), node);
        return;
      }
      if (ts.isTemplateExpression(node)) {
        let n = 0;
        const text = node.head.text + node.templateSpans.map((span) => `{${n++}}${span.literal.text}`).join("");
        if (wanted(text, node)) add(text.replace(CODE_PREFIX, ""), node);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return [...found.values()];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const texts = collectTexts();
  const read = (name: string) => JSON.parse(readFileSync(path.join(root, "packages/contracts/src/locales", name), "utf8")) as Record<string, string>;
  const EN_TEXTS = { ...read("en-catalog.json"), ...read("en.json") };

  const missing = texts.filter((t) => !(t.text in EN_TEXTS));
  if (process.argv.includes("--json")) {
    const perFile: Record<string, string[]> = {};
    for (const t of missing) (perFile[t.file] ??= []).push(t.text);
    process.stdout.write(JSON.stringify(perFile, null, 1));
  } else {
    for (const t of missing) console.log(`${t.file}:${t.line}  ${t.text}`);
    console.log(`${texts.length} Texte, ${missing.length} ohne Übersetzung`);
  }
}
