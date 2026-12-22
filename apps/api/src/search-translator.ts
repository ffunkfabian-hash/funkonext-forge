import { readFileSync } from "node:fs";
import { TextTranslator, type TextDictionary } from "@funkonext/contracts";

/** English catalog texts, so that visitors using the English interface can search with English words. */
export function createSearchTranslator(): (text: string) => string | null {
  const read = (name: string) =>
    JSON.parse(readFileSync(new URL(`../../../packages/contracts/src/locales/${name}`, import.meta.url), "utf8")) as TextDictionary;
  let translator: TextTranslator | null = null;
  // Titles never change while the server runs. Looking all of them up once takes a moment, afterwards it is a map access.
  const known = new Map<string, string | null>();
  return (text) => {
    translator ??= new TextTranslator(read("en-catalog.json"), read("en.json"));
    let result = known.get(text);
    if (result === undefined) {
      result = translator.translate(text);
      if (known.size < 20_000) known.set(text, result);
    }
    return result;
  };
}
