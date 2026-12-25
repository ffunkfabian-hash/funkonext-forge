import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { exportFileBase, fileNameBase, printedTexts, tagEyeProbe } from "@funkonext/contracts";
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
    expect(exportFileBase("tabletop-games", { gameFamily: "poker_chip", valueText: "25" }, "Projekt")).toBe("Pokerchip-25");
    expect(exportFileBase("organizer-systems", { organizerFamily: "gridfinity_bin", labelText: "7" }, "Projekt")).toBe("Gridfinity-Box-7");
    expect(exportFileBase("gadgets-3d", { gadgetFamily: "whistle", monogramText: "B" }, "Projekt")).toBe("Signalpfeife-B");
  });

  it("weicht Namen aus, die Windows für Geräte sperrt", () => {
    expect(exportFileBase("organizer-systems", { organizerFamily: "cable_tag", labelText: "AUX" }, "Projekt")).toBe("Kabelmarkierer-AUX");
    expect(exportFileBase("hinge-box", {}, "con")).toBe("Datei-con");
    expect(fileNameBase("COM1,5")).toBe("Datei-COM1.5");
    expect(fileNameBase("COM¹")).toBe("Datei-COM¹");
    expect(fileNameBase("Auxiliar")).toBe("Auxiliar");
  });

  it("nennt die Passprobe einer Öse nach dem Anhänger und nicht nach ihren Maßen", () => {
    const word = { family: "word", name: "Mein Anhänger", word: { text: "Anna", eye: "left", eyeMm: 5 }, layers: [], colors: ["#fff", "#000"], thicknessMm: 3 };
    const probe = tagEyeProbe(word as never, 0.2)!;
    expect(probe.layers!.some((l) => l.text === "+0,2")).toBe(true);
    expect(exportFileBase("keychain-tags", probe, probe.name!)).toBe("Passprobe-für-Mein-Anhänger");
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
      const load = async (parameters: object, format = "stl") => {
        const res = await api.app.inject({ method: "POST", url: `/api/v1/public/collections/${slug}/export`, payload: { format, parameters } });
        expect(res.statusCode).toBe(200);
        return String(res.headers["content-disposition"]);
      };
      expect(await load({ labelText: "TÜR 7" })).toBe(`attachment; filename="TUR-7.stl"; filename*=UTF-8''T%C3%9CR-7.stl`);
      expect(await load({ labelText: "TÜR 7" }, "3mf")).toContain(`filename="TUR-7.3mf"`);
      expect(await load({ labelText: "Привет" })).toContain(`filename="datei.stl"; filename*=UTF-8''%D0%9F`);
    });

    it("benennt die Datei für den Plotter nach dem Text", async () => {
      const slug = "papier-praege-klappform-visitenkarte";
      for (const format of ["svg", "dxf"]) {
        const res = await api.app.inject({ method: "POST", url: `/api/v1/public/collections/${slug}/plotter`, payload: { format, parameters: { primaryText: "CAFÉ" } } });
        expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
        expect(res.headers["content-disposition"]).toBe(`attachment; filename="CAFE-Plotter.${format}"; filename*=UTF-8''CAF%C3%89-Plotter.${format}`);
      }
    });

    it("kürzt überlange Dateinamen aus einem Projektpaket, statt daran zu rechnen", async () => {
      const slug = "referenz-pruefkoerper-50x26";
      const { projectId } = (await api.app.inject({ method: "POST", url: `/api/v1/projects/from-public/${slug}`, payload: {} })).json();
      const { jobId } = (await api.app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/exports`, payload: { format: "forge-project-json" } })).json();
      const pkg = (await api.app.inject({ url: `/api/v1/exports/${jobId}/download` })).json();
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0H10V10Z"/></svg>');
      pkg.assets = [{
        assetId: "a1", sha256: createHash("sha256").update(svg).digest("hex"), mediaType: "image/svg+xml",
        originalFilename: `${".".repeat(200_000)} x.svg`, encoding: "base64", data: svg.toString("base64"),
      }];
      const imported = await api.app.inject({ method: "POST", url: "/api/v1/projects/import", payload: pkg });
      expect(imported.statusCode, imported.body.slice(0, 300)).toBe(201);
      const { id, original_filename: stored } = api.platform.db.db.prepare("SELECT id, original_filename FROM assets").get() as { id: string; original_filename: string };
      expect(stored).toHaveLength(180);
      // Names stored before the limit are still as long as they were
      for (const [name, sent] of [[`${".".repeat(200_000)} x.svg`, null], ["Привет.svg", "datei.svg"], ["Привет.forge-project.json", "datei.forge-project.json"], ["...", "datei"], ["7.2-mm.svg", "7.2-mm.svg"]] as const) {
        api.platform.db.db.prepare("UPDATE assets SET original_filename = ? WHERE id = ?").run(name, id);
        const started = performance.now();
        const header = String((await api.app.inject({ url: `/api/v1/assets/${id}/content` })).headers["content-disposition"]);
        expect(performance.now() - started).toBeLessThan(1000);
        expect(header.length).toBeLessThan(1000);
        if (sent) expect(header).toContain(`filename="${sent}"`);
      }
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
      expect((await run("3mf")).filename).toBe("Größe-Größe-Größe-Größe.3mf");
      expect((await run("stl-zip")).filename).toMatch(/^Größe-Größe-Größe-Größe\b.*\.zip$/);
      expect((await run("forge-project-zip")).filename).toBe(`${fileNameBase(title)}.forge-project.zip`);
      expect((await run("forge-project-json")).filename).toBe(`${fileNameBase(title)}.forge-project.json`);
    });
  });
});
