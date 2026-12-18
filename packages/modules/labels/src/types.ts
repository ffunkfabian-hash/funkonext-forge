export type LabelFamily = "flat_sign" | "insert_sign" | "desk_sign" | "hanging_sign" | "stencil";

export type LabelOutline =
  | { kind: "rectangle" }
  | { kind: "rounded_rectangle"; cornerRadiusMm: number }
  | { kind: "circle" }
  | { kind: "ellipse" }
  | { kind: "hexagon" }
  | { kind: "custom_svg"; assetId: string }
  /** Outline from the shape library, stretched to the size of the sign. */
  | { kind: "shape"; shapeId: string };

export interface LabelSize {
  widthMm: number;
  heightMm: number;
  thicknessMm: number;
}

export interface LabelBorder {
  widthMm: number;
  insetMm: number;
}

export interface LabelLayout {
  safeMarginMm: number;
  border: LabelBorder | null;
}

export type LabelMarking =
  | { mode: "raised"; heightMm: number }
  | { mode: "engraved"; depthMm: number }
  | { mode: "flush_inlay"; depthMm: number; clearanceNormalMm: number }
  | { mode: "through_cut" };

export interface ElementFrame {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
}

/** Shape placed on the sign: from the library, drawn by hand or combined from others. */
export interface LabelShapeBlock {
  id: string;
  name: string;
  /** Outlines in a box of 100 × 100 units, y upwards, stretched to the frame and filled even-odd. */
  loops: Array<Array<[number, number]>>;
  /** Draws a closed curve through the points. */
  smooth: boolean;
  /** Cuts the shape out of everything below it instead of printing it. */
  knockout: boolean;
  /** Elements with the same number are selected and moved together. */
  group?: number;
  frame: ElementFrame;
}

export interface LabelTextBlock {
  id: string;
  /** Cuts the text out of the shapes below it instead of printing it. */
  knockout?: boolean;
  group?: number;
  text: string;
  fontAssetId: string;
  fontSizeMm: number;
  letterSpacingMm: number;
  lineHeightFactor: number;
  horizontalAlign: "left" | "center" | "right";
  verticalAlign: "top" | "center" | "bottom";
  wrapMode: "explicit" | "word";
  fitMode: "fixed" | "shrink_to_fit";
  minFontSizeMm: number | null;
  languageTag: string;
  direction: "auto" | "ltr" | "rtl";
  frame: ElementFrame;
}

export interface LabelLogoBlock {
  id: string;
  group?: number;
  assetId: string;
  frame: ElementFrame;
}

export interface LabelQrBlock {
  id: string;
  group?: number;
  payloadKind: "text" | "https_url";
  payload: string;
  errorCorrection: "L" | "M" | "Q" | "H";
  frame: ElementFrame;
}

export interface ScrewCountersink {
  diameterMm: number;
  angleDeg: number;
}

export interface ScrewHole {
  xMm: number;
  yMm: number;
  diameterMm: number;
  countersink: ScrewCountersink | null;
}

export interface HangingHole {
  xMm: number;
  yMm: number;
  diameterMm: number;
}

export interface MagnetPocket {
  xMm: number;
  yMm: number;
  diameterMm: number;
  depthMm: number;
}

export type LabelMounting =
  | { kind: "none" }
  | { kind: "adhesive" }
  | { kind: "screw"; holes: ScrewHole[] }
  | { kind: "magnet"; pockets: MagnetPocket[] }
  | { kind: "insert_holder"; clearanceNormalMm: number; railOverlapMm: number; wallMm: number; backThicknessMm: number }
  | { kind: "stand"; angleDeg: number; baseDepthMm: number; baseThicknessMm: number; slotDepthMm: number; clearanceNormalMm: number; wallMm: number }
  | { kind: "hanging"; holes: HangingHole[] };

export interface ManualStencilBridge {
  id: string;
  from: { xMm: number; yMm: number };
  to: { xMm: number; yMm: number };
  widthMm: number;
}

export interface LabelStencilConfig {
  bridgeWidthMm: number;
  automaticBridges: boolean;
  manualBridges: ManualStencilBridge[];
}

export interface LabelMaterials {
  baseHex: string;
  markingHex: string;
  holderHex: string;
}

export interface LabelParameters {
  family: LabelFamily;
  outline: LabelOutline;
  size: LabelSize;
  layout: LabelLayout;
  marking: LabelMarking;
  /** Lowest layer, in printing order. */
  shapeBlocks?: LabelShapeBlock[];
  textBlocks: LabelTextBlock[];
  logoBlocks: LabelLogoBlock[];
  qrBlocks: LabelQrBlock[];
  mounting: LabelMounting;
  stencil: LabelStencilConfig | null;
  materials?: LabelMaterials;
}
