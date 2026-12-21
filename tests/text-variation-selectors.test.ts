import assert from "node:assert/strict";
import { describe, it } from "vitest";
import {
  DEFAULT_FONT_ID,
  buildArcTextPolygonsMm,
  buildTextContoursMm,
  shapeTextBlockToPolygons,
  stripVariationSelectors,
} from "@funkonext/geometry";

// opentype.js fails on a variation selector without a character before it, and on any when glyphs are set one by one
describe("Texte mit Variantenwählern", () => {
  const VS = ["\uFE0F", "\uFE0E", "\u{E0100}"];

  it("entfernt nur die Variantenwähler", () => {
    assert.equal(stripVariationSelectors("A\uFE0F B\uFE0E \u{E0100}C"), "A B C");
    assert.equal(stripVariationSelectors("Ä\u0301\u200D♥"), "Ä\u0301\u200D♥");
  });

  it("setzt Text in einer Zeile ohne Absturz, mit gleichem Ergebnis wie ohne Wähler", () => {
    for (const vs of VS) {
      assert.doesNotThrow(() => buildTextContoursMm(vs, 10, { fontId: "space-mono" }), JSON.stringify(vs));
      assert.deepEqual(buildTextContoursMm(`${vs}AB${vs}`, 10).polygons, buildTextContoursMm("AB", 10).polygons);
    }
  });

  it("setzt Textblöcke und Bogentext ohne Absturz", () => {
    const block = (text: string) =>
      shapeTextBlockToPolygons({
        id: "t", text, fontAssetId: DEFAULT_FONT_ID, fontSizeMm: 8, letterSpacingMm: 0, lineHeightFactor: 1.2,
        horizontalAlign: "center", verticalAlign: "center", wrapMode: "explicit", fitMode: "fixed", minFontSizeMm: null,
        frame: { xMm: 0, yMm: 0, widthMm: 80, heightMm: 30, rotationDeg: 0 }, fieldPathPrefix: "/t",
      });
    const arc = (text: string) => buildArcTextPolygonsMm({ text, radiusMm: 16, fontSizeMm: 4.5, position: "top" });
    for (const vs of VS) {
      assert.deepEqual(block(`A${vs}\n${vs}B`).polygons, block("A\nB").polygons, JSON.stringify(vs));
      assert.deepEqual(arc(`HI${vs}`), arc("HI"), JSON.stringify(vs));
    }
  });
});
