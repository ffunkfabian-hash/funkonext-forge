import { describe, expect, it } from "vitest";
import type { GeometryRequest } from "@funkonext/contracts";
import { CURATED_SPARE_PART_TEMPLATES, buildSparePartsGeometry } from "@funkonext/module-spare-parts";

const template = (id: string) => JSON.parse(JSON.stringify(CURATED_SPARE_PART_TEMPLATES.find((t) => t.templateId === id)!.parameters));
const build = (parameters: any) =>
  buildSparePartsGeometry({
    requestId: "r",
    revisionId: "r",
    inputDigest: "d",
    purpose: "export",
    moduleId: "spare-parts",
    moduleVersion: "1.0.0",
    qualityProfile: "export",
    parameters,
  } as unknown as GeometryRequest);
const texts = (r: Awaited<ReturnType<typeof build>>) => r.issues.map((i) => `${i.severity} ${i.code} ${i.suggestedAction ?? i.messageKey}`);

describe("Bügelgriff", () => {
  it.each([
    [64, 4.4, 14],
    [32, 3.4, 14],
    [96, 5.4, 14],
  ])("Lochabstand %i, Loch %f: die Schraube geht durch eine rundum geschlossene Stütze", async (centre, hole, pad) => {
    const p = template("tpl-spare-handle-bridge");
    Object.assign(p.body, { holeCenterDistanceMm: centre, holeDiameterMm: hole, padLengthMm: pad });
    const r = await build(p);
    expect(texts(r)).toEqual([]);
    const { padWidthMm: padW, padThicknessMm: padT, gripWidthMm: w, gripThicknessMm: t, gripClearanceHeightMm: clear } = p.body;
    const post = Math.max(pad * 0.6, hole + 4);
    const solid = 2 * pad * padW * padT + 2 * post * w * (clear - padT) + (centre + post) * w * t;
    const segments = 96;
    const holeArea = (segments / 2) * (hole / 2) ** 2 * Math.sin((2 * Math.PI) / segments);
    // Only a hole that is closed all around takes away its full volume over the whole height
    expect(r.parts[0]!.volumeMm3).toBeCloseTo(solid - 2 * holeArea * (clear + t), 0);
    expect(r.dimensionsMm).toEqual([centre + pad, padW, clear + t]);
  });

  it("nennt den Grund, statt mit einer Ausnahme abzubrechen", async () => {
    const p = template("tpl-spare-handle-bridge");
    Object.assign(p.body, { padThicknessMm: 40, gripClearanceHeightMm: 10 });
    expect(texts(await build(p)).join()).toMatch(/blocker SPARE\.NONPOSITIVE_WALL Die Auflage ist höher als der Griff/);
    const narrow = template("tpl-spare-handle-bridge");
    narrow.body.gripWidthMm = 5;
    expect(texts(await build(narrow)).join()).toMatch(/Die Schraube geht durch den ganzen Griff/);
  });
});

describe("Zu dünne Wände", () => {
  it.each([
    ["hollowWallMm", 0.2, "blocker"],
    ["flangeThicknessMm", 0.05, "blocker"],
    ["flangeThicknessMm", 0.6, "warning"],
  ])("Stopfen mit %s %f: %s", async (key, value, severity) => {
    const p = template("tpl-spare-plug-round");
    p.body[key] = value;
    const r = await build(p);
    expect(r.issues.filter((i) => i.code === "SPARE.WALL_TOO_THIN").map((i) => i.severity)).toEqual([severity]);
    expect(r.parts.length > 0).toBe(severity === "warning");
  });

  it("ein Stopfen ganz ohne Rand bleibt erlaubt", async () => {
    const p = template("tpl-spare-plug-round");
    p.body.flangeThicknessMm = 0;
    expect((await build(p)).issues.filter((i) => i.code === "SPARE.WALL_TOO_THIN")).toEqual([]);
  });
});

it("weist auf Teile hin, die auf kein kleines Druckbett passen", async () => {
  const p = template("tpl-spare-handle-bridge");
  p.body.holeCenterDistanceMm = 260;
  const r = await build(p);
  expect(texts(r)).toEqual([expect.stringMatching(/^warning CORE\.BUILD_VOLUME_EXCEEDED Das Teil ist 274 × 14 × 31 mm groß/)]);
  expect(r.parts).toHaveLength(1);
});

it.each(CURATED_SPARE_PART_TEMPLATES.map((t) => [t.slug, t] as const))("%s: der Katalog nennt die wahre Größe", async (_slug, t) => {
  const [x, y, z] = (await build(t.parameters)).dimensionsMm;
  const mm = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");
  const round = x === y;
  expect(t.dimensions).toBe(`${round ? `Ø ${mm(x)}` : `${mm(x)} × ${mm(y)}`} × ${mm(z)} mm`);
});

it("eckige Kappe: die abgeschrägte Außenkante wird auch gebaut", async () => {
  const cap = template("tpl-spare-cap-round");
  const foot = template("tpl-spare-foot-rect");
  const p = { ...cap, variant: "rounded_rect_closed", interface: foot.interface, body: { ...cap.body, wallThicknessMm: 3, outerEdgeChamferMm: 0 } };
  const plain = await build(p);
  const cut = await build({ ...p, body: { ...p.body, outerEdgeChamferMm: 1 } });
  expect(texts(plain)).toEqual([]);
  expect(cut.dimensionsMm).toEqual(plain.dimensionsMm);
  // Both ends lose a triangular strip of 1 × 1 mm along the outline
  const [w, d] = plain.dimensionsMm;
  const removed = plain.parts[0]!.volumeMm3 - cut.parts[0]!.volumeMm3;
  expect(removed).toBeGreaterThan((w + d) * 2 * 0.8);
  expect(removed).toBeLessThan((w + d) * 2);
});
