import { buildContactPayload, contactFromTexts } from "@funkonext/contracts";
import type { LabelParameters } from "./types.js";
import type { CuratedLabelTemplate } from "./templates.js";

type TextBlock = LabelParameters["textBlocks"][number];

function line(id: string, text: string, fontSizeMm: number, frame: [x: number, y: number, w: number, h: number], align: "left" | "center" = "left"): TextBlock {
  return {
    id, text, fontAssetId: "font-dejavu-sans-bold", fontSizeMm, letterSpacingMm: 0.05, lineHeightFactor: 1.25,
    horizontalAlign: align, verticalAlign: "center", wrapMode: "explicit", fitMode: "shrink_to_fit", minFontSizeMm: Math.min(3.2, fontSizeMm),
    languageTag: "de", direction: "ltr",
    frame: { xMm: frame[0], yMm: frame[1], widthMm: frame[2], heightMm: frame[3], rotationDeg: 0 },
  };
}

const NAME = "Alex Beispiel";
const JOB = "Produktdesign";
const DETAILS = "+49 30 1234567\nalex@example.com\nwww.example.com";
const CONTACT = buildContactPayload(contactFromTexts([NAME, JOB, DETAILS]));

const qr = (x: number, y: number, size: number): LabelParameters["qrBlocks"] => [
  { id: "qr-contact", payloadKind: "text", payload: CONTACT, errorCorrection: "L", frame: { xMm: x, yMm: y, widthMm: size, heightMm: size, rotationDeg: 0 } },
];

/** 85 × 55 mm like a printed card; the code sits top right, the contact lines use the full width below. */
function card(overrides: Partial<LabelParameters>): LabelParameters {
  return {
    family: "flat_sign",
    outline: { kind: "rounded_rectangle", cornerRadiusMm: 3 },
    size: { widthMm: 85, heightMm: 55, thicknessMm: 1.2 },
    layout: { safeMarginMm: 2.5, border: null },
    marking: { mode: "flush_inlay", depthMm: 0.4, clearanceNormalMm: 0 },
    textBlocks: [
      line("text-name", NAME.replace(" ", "\n"), 7, [-17.5, 13, 43, 19]),
      line("text-job", JOB, 4.4, [-17.5, -1.5, 43, 7]),
      line("text-details", DETAILS, 4.2, [0, -15.5, 78, 17]),
    ],
    logoBlocks: [],
    qrBlocks: qr(23.5, 9.5, 33),
    mounting: { kind: "none" },
    stencil: null,
    materials: { baseHex: "#F8FAFC", markingHex: "#0F172A", holderHex: "#475569" },
    ...overrides,
  };
}

const template = (id: string, title: string, summary: string, useCase: string, parameters: LabelParameters): CuratedLabelTemplate => ({
  templateId: `tpl-label-${id}`, slug: id, title, summary, useCase, category: "Visitenkarten", license: "CC-BY-4.0", parameters,
});

export const CURATED_BUSINESS_CARD_TEMPLATES: CuratedLabelTemplate[] = [
  template("visitenkarte-buendig", "Visitenkarte mit Kontakt-QR-Code (bündig)",
    "85 × 55 mm, zweifarbig und glatt. Wer den Code scannt, kann deinen Kontakt direkt im Handy speichern.",
    "Beruf, Messe, Kundentermin", card({})),
  template("visitenkarte-erhaben", "Visitenkarte mit Kontakt-QR-Code (erhaben)",
    "85 × 55 mm mit fühlbarer Schrift. Geht auch ohne Mehrfarbdruck: einfach vor der Schrift das Filament wechseln.",
    "Beruf, Messe, Kundentermin", card({ marking: { mode: "raised", heightMm: 0.6 }, materials: { baseHex: "#FDE68A", markingHex: "#1E293B", holderHex: "#475569" } })),
  template("visitenkarte-webseite", "Visitenkarte mit Link zur Webseite",
    "Name und Beruf links, rechts ein großer QR-Code, der deine Webseite oder dein Portfolio öffnet.",
    "Portfolio, Laden, Verein",
    card({
      textBlocks: [line("text-name", NAME.replace(" ", "\n"), 6.6, [-19.5, 7, 40, 18]), line("text-job", JOB, 4.4, [-19.5, -7, 40, 7]), line("text-web", "example.com", 4.4, [-19.5, -16, 40, 7])],
      qrBlocks: [{ id: "qr-web", payloadKind: "https_url", payload: "https://www.example.com", errorCorrection: "M", frame: { xMm: 21, yMm: 0, widthMm: 37, heightMm: 37, rotationDeg: 0 } }],
      materials: { baseHex: "#ECFEFF", markingHex: "#134E4A", holderHex: "#475569" },
    })),
  template("visitenkarte-nfc", "Visitenkarte mit Platz für einen NFC-Aufkleber",
    "2,2 mm dick, auf der Rückseite eine Mulde für einen runden NFC-Aufkleber mit 25 mm. So reicht das Antippen mit dem Handy.",
    "Messe, Außendienst, Laden",
    card({ size: { widthMm: 85, heightMm: 55, thicknessMm: 2.2 }, mounting: { kind: "magnet", pockets: [{ xMm: -20, yMm: 0, diameterMm: 26, depthMm: 0.6 }] } })),
  template("visitenkarte-schluesselanhaenger", "Schlüsselanhänger mit Kontakt-QR-Code",
    "Kleine Karte mit Loch für den Schlüsselring. Wer deinen Schlüssel findet, erreicht dich über den Code.",
    "Schlüssel, Tasche, Koffer",
    {
      ...card({}),
      family: "hanging_sign", outline: { kind: "rounded_rectangle", cornerRadiusMm: 4 }, size: { widthMm: 76, heightMm: 34, thicknessMm: 2.4 },
      marking: { mode: "flush_inlay", depthMm: 0.6, clearanceNormalMm: 0 },
      textBlocks: [line("text-name", NAME.replace(" ", "\n"), 5, [-10.5, 5, 33, 13]), line("text-phone", "+49 30 1234567", 4, [-10.5, -8, 33, 7])],
      qrBlocks: qr(21.5, 0, 29),
      mounting: { kind: "hanging", holes: [{ xMm: -33, yMm: 0, diameterMm: 4.5 }] },
      materials: { baseHex: "#FEF3C7", markingHex: "#7C2D12", holderHex: "#475569" },
    }),
];
