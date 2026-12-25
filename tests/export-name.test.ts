import { afterAll, describe, expect, it } from "vitest";
import { exportFileBase, fileNameBase, printedTexts } from "@funkonext/contracts";
import { createApiApp } from "../apps/api/src/app.js";
import { injectAsMember } from "./member.js";

describe("Dateinamen beim Export", () => {
  it("nimmt den Text, der auf dem Modell steht", () => {
    expect(exportFileBase("swap-tags", { labelText: "HAUSSCHLÜSSEL" }, "Mein Projekt")).toBe("HAUSSCHLÜSSEL");
    expect(exportFileBase("keychain-tags", { family: "word", word: { text: "Anna & Ben" }, layers: [] }, "Projekt")).toBe("Anna-Ben");
    expect(exportFileBase("stamp-craft", { craftKind: "slide_door_sign", primaryText: "FREI", secondaryText: "BESETZT" }, "Projekt")).toBe("FREI-BESETZT");
    expect(exportFileBase("din-signs", { captionText: "HEISSE DÜSE", subText: "DRUCKER LÄUFT" }, "Projekt")).toBe("HEISSE-DÜSE");
    expect(exportFileBase("brick-builder", { mode: "single_brick", singleBrick: { kind: "labeled_tile", labelText: "FORGE" } }, "Projekt")).toBe("FORGE");
    // Nur die Überschrift eines Schilds, nicht das Kleingedruckte
    const textBlocks = [{ text: "Raum 2.5", fontSizeMm: 5 }, { text: "Lager", fontSizeMm: 12 }, { text: " ", fontSizeMm: 20 }];
    expect(exportFileBase("labels", { textBlocks }, "Projekt")).toBe("Lager");
  });

  it("stellt Zahlen und einzelnen Buchstaben die Art des Modells voran", () => {
    expect(exportFileBase("brick-builder", { mode: "single_brick", singleBrick: { kind: "labeled_tile", labelText: "17" } }, "Projekt")).toBe("Klemmbaustein-17");
    expect(exportFileBase("swap-tags", { labelText: "A" }, "Projekt")).toBe("Wechselsystem-A");
  });

  it("nimmt den Titel, wenn das Teil keinen Text zeigt", () => {
    expect(exportFileBase("hinge-box", {}, "Klappbox 62 × 46 mm")).toBe("Klappbox-62-46-mm");
    expect(exportFileBase("swap-tags", { labelText: "KELLER", outputMode: "carrier_only" }, "Halter")).toBe("Halter");
    expect(exportFileBase("organizer-systems", { organizerFamily: "skadis_hook", labelText: "M3 · M4" }, "Haken")).toBe("Haken");
    expect(exportFileBase("din-signs", { includeCaption: false, captionText: "ACHTUNG" }, "Warnschild")).toBe("Warnschild");
    expect(exportFileBase("tabletop-games", { gameFamily: "domino", valueText: "25" }, "Domino")).toBe("Domino");
    expect(exportFileBase("keychain-tags", { family: "design", word: { text: "Fabelhaft" }, layers: [{ text: "weg", hidden: true }] }, "Fuchs")).toBe("Fuchs");
    expect(exportFileBase("hinge-box", null, "🎉")).toBe("3D-Modell");
    expect(printedTexts("constructor", { labelText: "x" })).toEqual([]);
  });

  it("lässt nur Zeichen übrig, die in Dateinamen erlaubt sind", () => {
    expect(fileNameBase('../a\\b:c*d?"e<f>g|h\r\n')).toBe("a-b-c-d-e-f-g-h");
    expect(fileNameBase("Ø 7,2 mm · 0.4 MM.")).toBe("Ø-7.2-mm-0.4-MM");
    expect(fileNameBase("Привет 你好")).toBe("Привет-你好");
    expect(fileNameBase("Wort ".repeat(30))).toBe(Array(12).fill("Wort").join("-"));
    expect(fileNameBase("x".repeat(200))).toHaveLength(60);
  });

  describe("am Server", () => {
    const api = createApiApp();
    injectAsMember(api);
    afterAll(() => api.app.close());

    it("benennt die Datei einer angepassten Vorlage nach dem neuen Text", async () => {
      const slug = "referenz-pruefkoerper-50x26";
      const load = async (parameters: object) => {
        const res = await api.app.inject({ method: "POST", url: `/api/v1/public/collections/${slug}/export`, payload: { format: "stl", parameters } });
        expect(res.statusCode).toBe(200);
        return String(res.headers["content-disposition"]);
      };
      expect(await load({ labelText: "TÜR 7" })).toBe(`attachment; filename="TUR-7.stl"; filename*=UTF-8''T%C3%9CR-7.stl`);
    });

    it("benennt den Export eines Projekts nach dem Text und die Projektdatei nach dem Titel", async () => {
      const slug = "referenz-pruefkoerper-50x26";
      const { parameters } = api.platform.catalog.getPublishedRecipeForPublicCustomizer(slug)!;
      const created = await api.app.inject({
        method: "POST", url: `/api/v1/projects/from-public/${slug}`,
        payload: { parameters: { ...parameters, labelText: "Größe ".repeat(4).trim() } },
      });
      expect(created.statusCode, created.body).toBeLessThan(300);
      const { projectId } = created.json();
      const { title } = (await api.app.inject({ url: `/api/v1/projects/${projectId}` })).json().project;
      const run = async (format: string) => (await api.app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/exports`, payload: { format } })).json();
      const stl = await run("stl");
      expect(stl.filename).toBe("Größe-Größe-Größe-Größe.stl");
      const file = await api.app.inject({ url: `/api/v1/exports/${stl.jobId}/download` });
      expect(file.headers["content-disposition"]).toContain("filename*=UTF-8''Gr%C3%B6%C3%9Fe-");
      // Umlauts must not push the 80 byte header into the triangles
      expect(file.rawPayload.subarray(0, 80).toString("latin1")).toMatch(/^Funkonext Forge Groe-Groe-Groe-Groe \(mm\)\0+$/);
      expect((await run("forge-project-json")).filename).toBe(`${fileNameBase(title)}.forge-project.json`);
    });
  });
});
