import assert from "node:assert/strict";
import { afterAll, describe, it } from "vitest";
import * as THREE from "three";
import { cordBudget, cordScene, cordState, freePatterns, lessonText, maxMoves, patterns, preparationSteps, readOpening } from "../apps/web/src/paracord/patterns.js";
import { cordMovement } from "../apps/web/src/paracord/motion.js";
import { crossingOptions, knotOptions, workbenchStepName } from "../apps/web/src/paracord/workbench-state.js";
import { shapeTail, looseTail, tailOffsets } from "../apps/web/src/paracord/pull.js";
import type { CordMove, CordPattern, CordState, Vec3 } from "../apps/web/src/paracord/types.js";
import {
  budgetText, defaultMaterial, maxSaved, normalizePatternName, openingFit, parseSavedPatterns, readMaterial, recipeText,
  serializeSavedPatterns, storageKey, type SavedCordPattern,
} from "../apps/web/src/paracord/workshop.js";
import { WorkshopStore } from "../apps/web/src/paracord/store.js";
import { paracordWorkshopUrl, tagEyeOpening } from "@funkonext/contracts";
import { isKnownRoute } from "../packages/ui/src/helpers.js";
import { createApiApp } from "../apps/api/src/app.js";
import { buildRobotsTxt, buildSitemapXml, resolveRouteSeo } from "../apps/api/src/seo.js";
import { injectAsMember } from "./member.js";

/** Taken over from tests/cord.mjs of Keychain Forge 1.23; every check is kept. */
const state = (pattern: CordPattern, moves: readonly CordMove[]) => cordState(pattern, moves) as CordState;
const spline = (points: Vec3[]) => new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)), false, "centripetal");
const sample = (points: Vec3[]) => spline(points).getSpacedPoints(450);
const clearanceBetween = (a: THREE.Vector3[], b: THREE.Vector3[]) => {
  let clearance = Infinity;
  for (const point of a) for (const other of b) clearance = Math.min(clearance, point.distanceToSquared(other));
  return Math.sqrt(clearance);
};
const ringPoints = (scene: ReturnType<typeof cordScene>) => {
  assert.equal(scene.fixture.type, "ring");
  return scene.fixture.type === "ring" ? scene.fixture.points : [];
};

describe("Paracord-Werkstatt (aus Keychain Forge 1.23)", () => {
  it("spielt alle 13 Anleitungen mit Start-, End- und Zwischenbildern ab", () => {
    for (const [name, pattern] of Object.entries(patterns) as Array<[string, CordPattern]>) {
      for (let step = 0; step <= pattern.recipe.length; step++) {
        const current = cordState(pattern, pattern.recipe.slice(0, step));
        assert.ok(current, name + " Schritt " + step);
        const scene = cordScene(pattern, current);
        assert.equal(scene.cords.length, pattern.folded ? 2 : pattern.strands);
        assert.equal(!!scene.tracer, step > 0);
        assert.ok(scene.cords.every((cord) => cord.points.length >= 2 &&
          cord.points.every((point) => point.length === 3 && point.every(Number.isFinite))));
        assert.ok(lessonText(pattern, current).every(Boolean));
      }
      for (let step = 1; step <= pattern.recipe.length; step++) {
        const from = cordScene(pattern, state(pattern, pattern.recipe.slice(0, step - 1)));
        const to = cordScene(pattern, state(pattern, pattern.recipe.slice(0, step)));
        const motion = cordMovement(from, to);
        assert.ok(motion, name + " starts movement at step " + step);
        for (const t of [0.1, 0.24, 0.5, 0.8, 0.99]) {
          const moving = motion(t);
          assert.equal(moving.length, to.cords.length);
          assert.deepEqual(moving.map((cord) => cord.index), to.cords.map((cord) => cord.index));
          assert.ok(moving.every((cord) => cord.points.length >= 2 && cord.points.flat().every(Number.isFinite)));
        }
        assert.deepEqual(motion(0), from.cords);
        assert.deepEqual(motion(1), to.cords);
      }
    }
    assert.equal(Object.keys(patterns).length, 13);
  });

  it("führt zwei Bändel durchgehend um den Ring und erlaubt freie Kreuzungen, Biegungen und Knoten", () => {
    for (const pattern of [patterns.foldedFlat, patterns.foldedFrench, patterns.whipcord, freePatterns.freeFlat, freePatterns.freeRound] as CordPattern[]) {
      const scene = cordScene(pattern, state(pattern, []));
      assert.equal(scene.fixture.type, "ring");
      assert.deepEqual(scene.cords.map((cord) => [cord.index, cord.second, cord.colorIndex, cord.secondColorIndex]), [[0, 1, 0, 0], [2, 3, 1, 1]]);
    }
    assert.deepEqual(state(patterns.foldedFlat, patterns.foldedFlat.recipe.slice(0, 3)).order, [3, 0, 1, 2]);
    assert.deepEqual(state(patterns.foldedFrench, patterns.foldedFrench.recipe.slice(0, 3)).order, [3, 0, 1, 2]);
    assert.deepEqual(state(patterns.reef, patterns.reef.recipe).rows.map((row) => row.side), ["left", "right"]);
    assert.equal(state(patterns.overhand, patterns.overhand.recipe).rows.length, 1);
    const customFlat: CordMove[] = [{ kind: "cross", pair: 0, top: "right" }, { kind: "cross", pair: 1, top: "left" }];
    assert.deepEqual(state(freePatterns.freeFlat, customFlat).order, [1, 2, 0, 3]);
    const emptyFlat = state(freePatterns.freeFlat, []);
    const sweep = crossingOptions(freePatterns.freeFlat, emptyFlat, 0, 3, 36);
    assert.deepEqual(sweep.map((option) => option.moves.map((move) => move.kind === "cross" && [move.pair, move.top])),
      [[[0, "left"], [1, "left"], [2, "left"]], [[0, "right"], [1, "right"], [2, "right"]]]);
    assert.deepEqual(state(freePatterns.freeFlat, sweep[1]!.moves).order, [1, 2, 3, 0]);
    assert.deepEqual(crossingOptions(freePatterns.freeFlat, emptyFlat, 3, 0, 2), []);
    const emptyRound = state(freePatterns.freeRound, []);
    const opposite = crossingOptions(freePatterns.freeRound, emptyRound, 3, 1, 1);
    assert.deepEqual(opposite.map((option) => option.moves[0]!.kind === "axis" && option.moves[0]!.reverse), [true, false]);
    assert.deepEqual(crossingOptions(freePatterns.freeRound, emptyRound, 0, 1, 1), []);
    assert.equal(cordState(freePatterns.freeRound, [{ kind: "axis", axis: "side", reverse: "false" } as unknown as CordMove]), null);
    const roundScenes = opposite.map((option) => cordScene(freePatterns.freeRound, state(freePatterns.freeRound, option.moves)));
    assert.notDeepEqual(roundScenes[0]!.cords, roundScenes[1]!.cords);
    assert.equal(workbenchStepName(freePatterns.freeFlat, emptyFlat, sweep[0]!.moves[0]!), "A1 oben");
    const emptyKnots = state(freePatterns.freeKnots, []);
    assert.equal(knotOptions(emptyKnots, null, 2).length, 0, "A knot starts only if its three actions fit.");
    const firstLoop = knotOptions(emptyKnots, 1)[0]!.moves;
    const openKnot = state(freePatterns.freeKnots, firstLoop);
    assert.equal(knotOptions(openKnot, null, 2)[0]!.moves[0]!.kind, "thread");
    assert.ok(cordScene(freePatterns.freeKnots, openKnot).loop![0] > 0, "The threading target follows the right-hand bight.");
    const threaded = knotOptions(openKnot, null, 2)[0]!.moves;
    assert.equal(cordScene(freePatterns.freeKnots, state(freePatterns.freeKnots, [...firstLoop, ...threaded])).loop, null);
    const section = cordScene(freePatterns.freeFlat, state(freePatterns.freeFlat, sweep[0]!.moves)).cords[0]!;
    const fore = section.points[0]!, aft = section.points.at(-1)!;
    const drawTo: Vec3 = [fore[0] + 5, fore[1] + 4, fore[2] + 2];
    const drawnFirst = shapeTail(section, section.index, drawTo);
    assert.deepEqual(drawnFirst.points[0], drawTo);
    assert.deepEqual(drawnFirst.points.slice(2), section.points.slice(2), "The ring and settled turns stay fixed.");
    const drawnSecond = shapeTail(section, section.second!, [aft[0] - 5, aft[1] + 3, aft[2]]);
    assert.deepEqual(drawnSecond.points.slice(0, -2), section.points.slice(0, -2));
    assert.notDeepEqual(drawnSecond.points.at(-1), aft);
    assert.strictEqual(section.points[0], fore, "A pull never changes the stored pose.");
    const farAway = shapeTail(section, section.index, [fore[0] + 100, fore[1], fore[2]]);
    assert.ok(farAway.points[0]![0] < fore[0] + 90, "The free end has a finite reach.");
    const openScene = cordScene(freePatterns.freeKnots, openKnot);
    const freeTail = openScene.cords.find((cord) => cord.index === 0)!;
    const nearBight = shapeTail(freeTail, freeTail.index, openScene.loop!);
    assert.ok(nearBight.points.at(-1)!.every((value, axis) => Math.abs(value - openScene.loop![axis]!) < 1e-8));
    assert.deepEqual(nearBight.points.slice(0, -2), freeTail.points.slice(0, -2), "Threading starts by moving the free tail from its clamp.");
    const shapedOnce = shapeTail(section, section.index, [fore[0] - 8, fore[1], 3], { at: 2, insert: true });
    const shapedTwice = shapeTail(shapedOnce, section.index, [fore[0] - 2, fore[1] + 6, -3]);
    const laid: CordMove & { kind: "lay" } = { kind: "lay", index: section.index, points: tailOffsets(shapedTwice, section.index) };
    assert.equal(laid.points.length, 3);
    assert.deepEqual(looseTail(shapedOnce, section.index).points.slice(0, -1), looseTail(shapedTwice, section.index).points.slice(0, -1));
    const laidState = state(freePatterns.freeFlat, [...sweep[0]!.moves, laid]);
    const reopened = cordScene(freePatterns.freeFlat, laidState).cords[0]!;
    assert.deepEqual(reopened.points, shapedTwice.points);
    assert.equal(reopened.join, section.join! + 1);
    assert.equal(cordState(patterns.foldedFlat, [laid]), null);
    assert.equal(cordState(freePatterns.freeFlat, [{ ...laid, points: [[Infinity, 0, 0], [0, 0, 0]] }]), null);
    const pairAway: CordMove = { kind: "cross", pair: 0, top: "left" };
    assert.deepEqual(state(freePatterns.freeFlat, [...sweep[0]!.moves, laid, pairAway]).laid[laid.index], laid.points);
    const pairAtTail: CordMove = { kind: "cross", pair: 2, top: "left" };
    assert.equal(state(freePatterns.freeFlat, [...sweep[0]!.moves, laid, pairAtTail]).laid[laid.index], undefined);
  });

  it("zieht fest, kreuzt in der richtigen Reihenfolge und hält die Schnüre auseinander", () => {
    for (const pattern of [patterns.foldedFlat, patterns.whipcord, patterns.reef, patterns.overhand] as CordPattern[]) {
      const current = state(pattern, pattern.recipe);
      const loose = cordScene(pattern, current), tight = cordScene(pattern, current, { compact: 1 });
      assert.notDeepEqual(tight.cords.map((cord) => cord.points), loose.cords.map((cord) => cord.points), pattern.name + " changes shape under tension.");
    }
    assert.deepEqual(patterns.french8.recipe.slice(0, 7).map((move) => move.kind === "cross" && [move.pair, move.top]),
      [[6, "left"], [5, "right"], [4, "left"], [3, "right"], [2, "left"], [1, "right"], [0, "left"]]);
    assert.deepEqual(state(patterns.french8, patterns.french8.recipe.slice(0, 7)).order, [7, 0, 1, 2, 3, 4, 5, 6]);
    const four = patterns.french4, fourBefore = cordScene(four, state(four, [])), fourCrossed = cordScene(four, state(four, four.recipe.slice(0, 1)));
    const halfway = cordMovement(fourBefore, fourCrossed)!(0.5);
    assert.ok(halfway[2]!.points.at(-1)![2] > 2 && halfway[3]!.points.at(-1)![2] < -2, "The crossing lifts both cords to opposite sides.");
    assert.notEqual(halfway[2]!.points.at(-1)![0], fourBefore.cords[2]!.points.at(-1)![0]);
    assert.deepEqual(state(patterns.braid3, patterns.braid3.recipe.slice(0, 2)).order, [1, 2, 0]);
    assert.deepEqual(state(patterns.braid4, patterns.braid4.recipe.slice(0, 3)).order, [1, 3, 0, 2]);
    assert.deepEqual(state(patterns.cobra, patterns.cobra.recipe.slice(0, 3)).order, [1, 0]);
    assert.deepEqual(state(patterns.cobra, patterns.cobra.recipe.slice(0, 6)).order, [0, 1]);
    assert.deepEqual(state(patterns.spiral, patterns.spiral.recipe).rows.map((row) => row.side), Array(6).fill("left"));
    assert.deepEqual(state(patterns.cobra, patterns.cobra.recipe).rows.map((row) => row.side), ["left", "right", "left", "right", "left", "right"]);
    assert.equal(cordState(patterns.cobra, [{ kind: "thread" }]), null);
    assert.equal(cordState(patterns.cobra, [{ kind: "fold", side: "left" }, { kind: "tighten" }]), null);
    assert.equal(cordState(patterns.braid3, [{ kind: "cross", pair: 2, top: "left" }]), null);
    assert.ok(cordState(patterns.braid4, Array.from({ length: maxMoves }, (): CordMove => ({ kind: "cross", pair: 0, top: "right" }))));
    const first = cordScene(patterns.cobra, state(patterns.cobra, patterns.cobra.recipe.slice(0, 2)));
    const working = first.cords[0]!, counter = working.points.slice(working.join);
    assert.equal(working.second, 1, "Both working ends are on one cord.");
    assert.deepEqual(working.points[working.join!], [0, 2.3, -2.16], "The midpoint runs behind the core.");
    assert.ok(counter.some(([x, , z]) => x < -8 && z > 3), "The end passes through the left bight to the front.");
    assert.ok(counter.some(([x, , z]) => x === 0 && z <= -3), "The return pass goes behind the core.");
  });

  it("legt die Schnüre um das Metall, ohne sich zu überlappen", () => {
    for (const pattern of [patterns.foldedFlat, patterns.whipcord] as CordPattern[]) {
      const scene = cordScene(pattern, state(pattern, []));
      const ring = sample(ringPoints(scene));
      const loops = scene.cords.map((cord) => sample(cord.points));
      for (const cord of loops) {
        const clearance = clearanceBetween(cord, ring);
        assert.ok(clearance >= 1.64 && clearance <= 1.75, "Both cords wrap closely around the metal.");
      }
      assert.ok(clearanceBetween(loops[0]!, loops[1]!) >= 2.08, "The two ring bights remain distinct.");
    }
    for (let step = 0; step <= patterns.overhand.recipe.length; step++) {
      const current = state(patterns.overhand, patterns.overhand.recipe.slice(0, step));
      const { cords } = cordScene(patterns.overhand, current, { compact: 1 });
      assert.ok(clearanceBetween(sample(cords[0]!.points), sample(cords[1]!.points)) >= 2.08,
        "The paired stopper cords do not overlap at the end of step " + step + ".");
    }
    const reef = cordScene(patterns.reef, state(patterns.reef, patterns.reef.recipe), { compact: 1 });
    assert.ok(clearanceBetween(sample(reef.cords[0]!.points), sample(reef.cords[1]!.points)) >= 2.08, "The finished reef bights fit together without overlapping.");
    assert.ok(reef.cords.every((cord) => Math.sign(cord.points[0]![0]) === Math.sign(cord.points.at(-1)![0])),
      "Each end of a cord exits on its own side of the reef knot.");
  });

  it("knüpft den Ankerstich am Ring und hält Arbeitsfaden und Kern auseinander", () => {
    const empty = state(patterns.cobra, []);
    assert.equal(preparationSteps(patterns.cobra).length, 5);
    assert.equal(preparationSteps(patterns.braid3).length, 1);
    for (let attachment = 0; attachment < 5; attachment++) {
      const scene = cordScene(patterns.cobra, empty, { attachment });
      const core = scene.cords.find((cord) => cord.core)!;
      const sampleCore = sample(core.points), metal = sample(ringPoints(scene));
      assert.equal(scene.fixture.type, "ring");
      assert.equal(scene.cords.length, attachment < 4 ? 1 : 2);
      const clearance = clearanceBetween(sampleCore, metal);
      assert.ok(clearance >= 1.48, "The rope clears the ring surface in attachment step " + attachment + ".");
      if (attachment === 3) {
        assert.ok(clearance <= 1.72, "The tightened hitch sits against the ring.");
        assert.ok(sampleCore.some((p) => Math.abs(p.x) < 1.4 && p.y > 11.2 && Math.abs(p.z) < 0.7), "The middle passes through the opening.");
      }
      if (attachment > 0) {
        const before = cordScene(patterns.cobra, empty, { attachment: attachment - 1 });
        const movement = cordMovement(before, scene);
        assert.ok(movement, "Moves are animated at the ring too.");
        for (const fraction of [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875]) {
          const current = movement(fraction);
          assert.equal(current.length, scene.cords.length);
          assert.ok(clearanceBetween(sample(current.find((cord) => cord.core)!.points), metal) >= 1.47,
            "The bight clears the two metal turns during animation.");
        }
      }
    }
    for (const pattern of [patterns.cobra, patterns.spiral] as CordPattern[]) {
      for (const step of [0, 12, 17, 18]) {
        const { cords } = cordScene(pattern, state(pattern, pattern.recipe.slice(0, step)));
        assert.ok(clearanceBetween(sample(cords[0]!.points), sample(cords[1]!.points)) >= 1.92,
          "The working cord clears the core during " + pattern.name + " step " + step + ".");
      }
      for (const step of [3, 6, 12, 18]) {
        const { cords: [workingCord] } = cordScene(pattern, state(pattern, pattern.recipe.slice(0, step)));
        const curve = spline(workingCord!.points), points = curve.getSpacedPoints(450);
        const local = Math.ceil((points.length * 6) / curve.getLength());
        for (let i = 0; i < points.length - local; i++) {
          for (let j = i + local; j < points.length; j++) {
            assert.ok(points[i]!.distanceToSquared(points[j]!) >= 1.82 ** 2,
              "The two reaches of the tightened working cord clear one another in " + pattern.name + " step " + step + ".");
          }
        }
      }
    }
  });

  it("rechnet Zuschnitt und übernimmt die Öse", () => {
    const settings = { length: 8, diameter: 4, allowance: 15 };
    assert.equal(cordBudget(patterns.cobra, settings)!.total, 130);
    assert.equal(cordBudget(patterns.braid3, settings)!.total, 90);
    assert.equal(cordBudget(patterns.braid3, settings)!.cut, 30);
    const folded = cordBudget(patterns.foldedFlat, settings)!;
    assert.equal(folded.count, 2);
    assert.equal(folded.total, folded.cut! * folded.count);
    const custom = cordBudget(patterns.cobra, { ...settings, sampleLength: 5, sampleCord: 80 })!;
    assert.equal(custom.total, 160);
    assert.equal(custom.calibrated, true);
    assert.equal(cordBudget(patterns.cobra, { ...settings, sampleLength: 5, sampleCord: 8 }), null);
    assert.equal(cordBudget(patterns.cobra, { ...settings, length: 0 }), null);
    assert.equal(cordBudget(patterns.cobra, { ...settings, diameter: NaN }), null);
    assert.deepEqual(readOpening(new URLSearchParams("from=Fuchs&eyeWidth=9&eyeHeight=5")), { name: "Fuchs", width: 9, height: 5 });
    assert.equal(readOpening(new URLSearchParams("from=Fuchs&eyeWidth=9&eyeHeight=Infinity")), null);
  });
});

describe("Paracord-Werkstatt in der Funkonext Forge", () => {
  const api = createApiApp();
  injectAsMember(api);
  afterAll(() => api.app.close());

  it("liest das Formular des Schnurrechners wie das Original", () => {
    const plain = readMaterial(defaultMaterial);
    assert.equal(plain.valid, true);
    assert.deepEqual(budgetText(patterns.cobra, cordBudget(patterns.cobra, plain.data)), {
      total: "1,3 m",
      method: "Richtwert · Zuschnitt gesamt",
      cutList: "Gesamtbedarf für doppelte Kernstrecke und beide Arbeitsenden. Plane bei zwei Farben die Aufteilung nach deinem Probestück.",
    });
    assert.deepEqual(budgetText(patterns.braid3, cordBudget(patterns.braid3, plain.data)), {
      total: "0,9 m", method: "Richtwert · Zuschnitt gesamt", cutList: "3 Stränge zu je 0,3 m.",
    });
    const folded = budgetText(patterns.foldedFlat, cordBudget(patterns.foldedFlat, plain.data));
    assert.match(folded.cutList, /^2 Bändel zu je [\d,]+ m\. Beide Enden je Bändel sind eingerechnet\.$/);
    // Calibration only with both sample values; the comma of a German keyboard counts as decimal point
    const calibrated = readMaterial({ ...defaultMaterial, sampleLength: "5", sampleCord: "80" });
    assert.equal(calibrated.valid, true);
    assert.equal(budgetText(patterns.cobra, cordBudget(patterns.cobra, calibrated.data)).method, "Mit deiner Probe · Zuschnitt gesamt");
    assert.equal(readMaterial({ ...defaultMaterial, sampleLength: "5" }).valid, false);
    assert.equal(readMaterial({ ...defaultMaterial, weaveLength: "8,5" }).valid, true);
    // The limits and steps of the original form
    for (const [field, value] of [["weaveLength", "1"], ["weaveLength", "201"], ["diameter", "6.5"], ["allowance", "15.2"], ["sampleCord", "0"], ["weaveLength", ""]] as const) {
      assert.equal(readMaterial({ ...defaultMaterial, [field]: value }).valid, false, field + " = " + value);
    }
    assert.equal(budgetText(patterns.cobra, null).total, "— m");
  });

  it("übernimmt die Öse aus dem Schlüsselanhänger und vergleicht sie mit zwei Strängen", () => {
    const word = { family: "word", word: { eye: "left", eyeMm: 6 }, layers: [], name: "Fuchs" } as any;
    assert.deepEqual(tagEyeOpening(word), { width: 6, height: 6 });
    assert.equal(tagEyeOpening({ ...word, word: { eye: "none", eyeMm: 6 } }), null);
    const bore = { id: "b", name: "Öse", op: "cut", role: "bore", path: "M", w: 9.004, h: 5, x: 0, y: 0, angle: 30, depth: 1 };
    const design = { family: "design", word: { eye: "none", eyeMm: 6 }, layers: [bore], name: "Mein Anhänger" } as any;
    assert.deepEqual(tagEyeOpening(design), { width: 9, height: 5 });
    assert.equal(tagEyeOpening({ ...design, layers: [{ ...bore, hidden: true }] }), null);
    const url = paracordWorkshopUrl(design)!;
    assert.ok(url.startsWith("/paracord?"));
    const opening = readOpening(new URLSearchParams(url.split("?")[1]));
    assert.deepEqual(opening, { name: "Mein Anhänger", width: 9, height: 5 });
    assert.equal(readOpening(new URLSearchParams(paracordWorkshopUrl({ ...design, name: "x".repeat(120) })!.split("?")[1]))!.name.length, 75);
    // 2 × 4 mm + 0.6 = 8.6 mm along, 4.6 mm across
    const fits = openingFit(opening!, 4);
    assert.equal(fits.fits, true);
    assert.equal(fits.details, "Mein Anhänger · 9 × 5 mm");
    assert.equal(fits.text, "Für zwei Stränge nebeneinander sind mit Spiel etwa 8,6 × 4,6 mm vorgesehen. Längs- und Quermaß reichen rechnerisch aus. Prüfe Kontur und Drucktoleranz mit einer Passprobe.");
    assert.equal(openingFit({ name: "Rund", width: 6, height: 6 }, 4).fits, false);
    assert.match(openingFit({ name: "Rund", width: 6, height: 6 }, 4).text, /Prüfe ein längeres Langloch\.$/);
    assert.deepEqual(openingFit(opening!, NaN), { details: "Mein Anhänger · 9 × 5 mm", fits: null, text: "Wähle den Durchmesser der Schnur." });
  });

  it("prüft Musternamen auf dem Server, bevor sie gespeichert oder auf den Zettel geschrieben werden", async () => {
    const check = (text: unknown) => api.app.inject({ method: "POST", url: "/api/v1/public/text-check", payload: { text } });
    const fine = await check("Herbstspirale");
    assert.equal(fine.statusCode, 200);
    assert.deepEqual(fine.json(), { ok: true });
    for (const bad of ["Hakenkreuz", "S.i.e.g H.e.i.l"]) {
      const blocked = await check(bad);
      assert.equal(blocked.statusCode, 400, bad);
      assert.equal(blocked.json().code, "CORE.CONTENT_BLOCKED");
    }
    assert.equal((await check(42)).statusCode, 200);

    // The store asks before it saves and before it writes the sheet; a refusal keeps both from happening
    const written: string[] = [];
    const stored = new Map<string, string>();
    const asked: string[] = [];
    const store = new WorkshopStore({
      query: new URLSearchParams("modus=frei"),
      storage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => void stored.set(key, value) },
      checkText: async (text) => {
        asked.push(text);
        const answer = await check(text);
        return answer.statusCode === 200 ? null : answer.json().message;
      },
      download: (fileName) => void written.push(fileName),
    });
    assert.equal(store.mode, "free");
    store.moves = [...patterns.foldedFlat.recipe.slice(0, 2)];
    store.freeSelection = "freeFlat";
    assert.equal(store.saveDisabled(), false);
    store.setTitleInput("  Sieg   Heil ");
    await store.savePattern();
    assert.deepEqual(asked, ["Sieg Heil"]);
    assert.equal(stored.size, 0);
    assert.ok(store.message);
    store.setTitleInput("Mein  Muster");
    await store.savePattern();
    assert.equal(store.message, "Muster in diesem Browser gespeichert.");
    assert.equal(parseSavedPatterns(stored.get(storageKey)!).length, 1);
    store.draftName = "Hakenkreuz";
    await store.downloadRecipe();
    assert.deepEqual(written, []);
    store.draftName = "Mein Muster";
    await store.downloadRecipe();
    assert.deepEqual(written, ["Mein-Muster.txt"]);
  });

  it("speichert und lädt eigene Muster im Format des Originals", () => {
    const moves = patterns.cobra.recipe.slice(0, 4);
    const entry: SavedCordPattern = { name: "Herbstspirale", selection: "cobra", compact: 0.5, moves, colors: ["#112233", "#445566", "#778899", "#aabbcc"] };
    const free: SavedCordPattern = { name: "Frei", selection: "freeFlat", compact: 0, moves: freePatterns.freeFlat.recipe.slice(0, 1), colors: Array(8).fill("#000000") };
    const raw = serializeSavedPatterns([entry, free]);
    assert.deepEqual(JSON.parse(raw), [entry, free]);
    assert.deepEqual(parseSavedPatterns(raw), [entry, free]);
    const broken = [
      { ...entry, name: "x".repeat(57) },
      { ...entry, selection: "unbekannt" },
      { ...entry, colors: ["#112233", "#445566", "#778899"] },
      { ...entry, colors: ["#112233", "#445566", "#778899", "rot"] },
      { ...entry, colors: Array(5).fill("#112233") },
      { ...entry, moves: Array(maxMoves + 1).fill(moves[0]) },
      { ...entry, moves: [null] },
      { ...entry, moves: [{ kind: "cross", pair: 9, top: "left" }] },
      { ...entry, selection: "braid4", colors: ["#112233", "#445566", "#778899", "#aabbcc"].slice(0, 4), moves: [{ kind: "cross", pair: 7, top: "left" }] },
      null, "text", 3,
    ];
    assert.deepEqual(parseSavedPatterns(JSON.stringify([...broken, entry])), [entry]);
    assert.deepEqual(parseSavedPatterns("{"), []);
    assert.deepEqual(parseSavedPatterns(null), []);
    assert.deepEqual(parseSavedPatterns(JSON.stringify({ name: "x" })), []);
    assert.equal(parseSavedPatterns(JSON.stringify(Array(40).fill(entry))).length, maxSaved);
    assert.equal(normalizePatternName("  Zwei   Bänder \t"), "Zwei Bänder");
  });

  it("schreibt den Musterzettel mit Maßen, Farben, Schritten und Quelle", () => {
    const values = { length: 8, diameter: 4 };
    const budget = cordBudget(patterns.cobra, { ...values, allowance: 15 })!;
    const colors = ["#ff0000", "#00ff00", "#0000ff", "#ffffff"];
    const lesson = recipeText({ pattern: patterns.cobra, learn: true, free: false, moves: [], draftName: "", values, budget, colors });
    assert.equal(lesson.fileName, "Cobra.txt");
    const rows = lesson.text.split("\n");
    assert.deepEqual(rows.slice(0, 8), [
      "Cobra", "Funkonext Forge · Paracord-Werkstatt", "Knüpflänge  8 cm", "Schnur  Ø 4 mm", "Zuschnitt gesamt  1,3 m (Richtwert)",
      "Doppelter Kern und zwei Arbeitsenden", "Zugabe je Arbeitsende  15 cm", "Farben  A #ff0000 · B #00ff00 · Kern #0000ff",
    ]);
    const steps = preparationSteps(patterns.cobra).length + patterns.cobra.recipe.length;
    assert.ok(lesson.text.includes("\n" + steps + ". "));
    assert.ok(!lesson.text.includes("\n" + (steps + 1) + ". "));
    assert.deepEqual(rows.slice(-patterns.cobra.source.length), [...patterns.cobra.source]);
    const braidBudget = cordBudget(patterns.braid3, { ...values, allowance: 15 })!;
    const own = recipeText({ pattern: patterns.braid3, learn: false, free: true, moves: patterns.braid3.recipe.slice(0, 2), draftName: "Zopf für Tom!", values, budget: braidBudget, colors });
    assert.equal(own.fileName, "Zopf-für-Tom.txt");
    assert.ok(own.text.includes("Zuschnitt  3 × 0,3 m"));
    assert.ok(!own.text.includes(patterns.braid3.source[1]));
  });

  it("ist eine öffentliche Seite mit Titel, Sitemap und robots.txt", () => {
    assert.equal(isKnownRoute("/paracord"), true);
    assert.equal(isKnownRoute("/paracord/"), true);
    const seo = resolveRouteSeo(api.platform, "/paracord?from=Fuchs&eyeWidth=9&eyeHeight=5", "https://forge.example");
    assert.equal(seo.statusCode, 200);
    assert.equal(seo.canonicalUrl, "https://forge.example/paracord");
    assert.match(seo.title, /^Paracord-Werkstatt/);
    assert.match(seo.robots, /^index, follow/);
    assert.ok(buildSitemapXml(api.platform, "https://forge.example").includes("<loc>https://forge.example/paracord</loc>"));
    assert.ok(buildRobotsTxt("https://forge.example").split("\n").includes("Allow: /paracord"));
  });
});
