/**
 * Draws the sample of every font family once, so that the font list needs neither time nor the memory for all fonts.
 * Run `npm run font-samples` after changing the fonts; tests/design-tools.test.ts fails if the file is out of date.
 */
import { writeFileSync } from "node:fs";
import { FONT_SAMPLE_FILE, drawFontSamples, getManifoldWasm } from "@funkonext/geometry";

await getManifoldWasm();
writeFileSync(FONT_SAMPLE_FILE, JSON.stringify(drawFontSamples(), null, 1) + "\n");
console.log("Schriftproben geschrieben.");
