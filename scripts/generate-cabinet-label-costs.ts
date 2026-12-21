/**
 * Zählt für jedes Zeichen, das die Schrift der Schrank-Schilder zeichnen kann, die Konturpunkte seiner Glyphe. Daraus
 * schätzt der Plan im Browser, wie viele Dreiecke ein Schild ergibt, ohne die Schrift zu laden.
 * Nach einer Änderung der Schriften `npm run cabinet-label-costs` ausführen; tests/cabinet-geometry.test.ts schlägt
 * fehl, wenn die Tabelle nicht mehr zur Schrift passt.
 */
import { writeFileSync } from "node:fs";
import { buildTextContoursMm, getManifoldWasm } from "@funkonext/geometry";
import { CABINET_LABEL_FONT, cabinetLabelContourPoints } from "@funkonext/module-labels";

await getManifoldWasm();
const runs: Array<{ start: number; points: number[] }> = [];
let known = 0;
let notdef = 0;
// Die Schriften reichen bis in die Ebene der Zusatzzeichen (Spielkarten, Gesichter); dahinter hat keine eine Glyphe
for (let codePoint = 0x20; codePoint < 0x30000; codePoint++) {
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) continue;
  const ch = String.fromCodePoint(codePoint);
  // Der Plan zählt nach der Normalisierung, wie die Schrift setzt
  if (ch.normalize("NFC") !== ch) continue;
  let points: number;
  try {
    // Leerzeichen entfernt das Schild am Rand, deshalb zwischen zwei Strichen gemessen
    points = /\s/.test(ch) ? cabinetLabelContourPoints(`|${ch}|`) - 2 * cabinetLabelContourPoints("|") : cabinetLabelContourPoints(ch);
    if (buildTextContoursMm(ch, 10, { fontId: CABINET_LABEL_FONT }).missingCharacters.length > 0) {
      notdef = Math.max(notdef, points);
      continue;
    }
  } catch {
    // Variantenwähler ohne Zeichen davor setzt die Schriftbibliothek nicht
    continue;
  }
  const last = runs.at(-1);
  if (last && last.start + last.points.length === codePoint) last.points.push(points);
  else runs.push({ start: codePoint, points: [points] });
  known++;
}
const encoded = runs.map((run) => `${run.start.toString(36)}:${run.points.map((n) => n.toString(36)).join(",")}`).join(";");
const lines = encoded.match(/.{1,180}(?:[,;]|$)/g)!;
const file = new URL("../packages/contracts/src/cabinet-label-costs.ts", import.meta.url);
writeFileSync(
  file,
  `/**
 * Erzeugt von scripts/generate-cabinet-label-costs.ts (\`npm run cabinet-label-costs\`), nicht von Hand ändern.
 * Konturpunkte je Zeichen in der Schrift der Schrank-Schilder (${CABINET_LABEL_FONT} mit ihren Ersatzschriften), ${known} Zeichen.
 * Folgen aufeinanderfolgender Zeichen: „<erstes Zeichen>:<Punkte>,<Punkte>,…“, alle Zahlen zur Basis 36.
 */
/** Zeichen ohne Glyphe zeichnet die Schrift als Kästchen. */
export const CABINET_LABEL_NOTDEF_POINTS = ${notdef};
export const CABINET_LABEL_POINT_RUNS =
${lines.map((line) => `  ${JSON.stringify(line)}`).join(" +\n")};
`
);
console.log(`Schildtabelle geschrieben: ${known} Zeichen in ${runs.length} Folgen, ${encoded.length} Zeichen.`);
