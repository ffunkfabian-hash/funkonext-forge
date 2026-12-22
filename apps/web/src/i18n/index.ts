import { TextTranslator, setActiveTranslator, type LocaleCode } from "@funkonext/contracts";

let active: LocaleCode = "de";
let latest = 0;

/** Die Sprache, in der die Seite gerade gezeichnet wird. */
export const activeLocale = () => active;

/**
 * Lädt das Wörterbuch einer Sprache, bevor damit gezeichnet wird. Deutsch steht im Quelltext und braucht keins.
 * Schlägt das Laden fehl, bleibt die bisherige Sprache aktiv. Liefert false, wenn inzwischen eine andere gewählt wurde.
 */
export async function activateLocale(locale: LocaleCode): Promise<boolean> {
  const run = ++latest;
  if (locale === "de") {
    setActiveTranslator(null);
    active = "de";
    return true;
  }
  const [texts, catalog] = await Promise.all([
    import("../../../../packages/contracts/src/locales/en.json"),
    import("../../../../packages/contracts/src/locales/en-catalog.json"),
  ]);
  if (run !== latest) return false;
  // Texts of the interface come first where both files know one
  setActiveTranslator(new TextTranslator(catalog.default, texts.default), "en-US");
  active = locale;
  return true;
}
