import React from "react";
import { TagIcon, WrenchIcon } from "./Icons.js";

type IconProps = { size?: number };

function Svg({ size = 17, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const WarningSignIcon = (p: IconProps) => (
  <Svg {...p}><path d="M12 3 2 20.5h20z" /><path d="M12 10v4.5" /><path d="M12 17.5h.01" /></Svg>
);
const SwapIcon = (p: IconProps) => (
  <Svg {...p}><path d="M4 8h14l-4-4" /><path d="M20 16H6l4 4" /></Svg>
);
const StampIcon = (p: IconProps) => (
  <Svg {...p}><path d="M9 3h6v4c0 2-1 2.5-1 5h-4c0-2.5-1-3-1-5z" /><path d="M5 12h14v4H5z" /><path d="M4 20h16" /></Svg>
);
const HingeBoxIcon = (p: IconProps) => (
  <Svg {...p}><path d="M4 11h16v9H4z" /><path d="m4 11 3-7 13 4" /><path d="M10.5 15h3" /></Svg>
);
const BrickIcon = (p: IconProps) => (
  <Svg {...p}><path d="M3 9h18v10H3z" /><path d="M6 9V6h4v3" /><path d="M14 9V6h4v3" /></Svg>
);
const DiceIcon = (p: IconProps) => (
  <Svg {...p}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" /></Svg>
);
const ChipIcon = (p: IconProps) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /></Svg>
);
const DrawerIcon = (p: IconProps) => (
  <Svg {...p}><rect x="4" y="3" width="16" height="18" rx="1.5" /><path d="M4 9h16M4 15h16M11 6h2M11 12h2M11 18h2" /></Svg>
);

const KeyTagIcon = (p: IconProps) => (
  <Svg {...p}><circle cx="7" cy="7" r="4" /><path d="M10 10l2.5 2.5" /><path d="M14 10.5h4.5A2.5 2.5 0 0 1 21 13v5.5a2.5 2.5 0 0 1-2.5 2.5H13a2.5 2.5 0 0 1-2.5-2.5V14a3.5 3.5 0 0 1 3.5-3.5z" /></Svg>
);

export interface GeneratorEntry {
  path: string;
  label: string;
  description: string;
  Icon: (props: IconProps) => React.JSX.Element;
}

/** Alle Generatoren, die Mitglieder nutzen können. Menü und „Mein Studio“ zeigen dieselbe Liste. */
export const GENERATORS: readonly GeneratorEntry[] = [
  { path: "/app/create/labels", label: "Schilder & Visitenkarten", description: "Türschilder, QR-Schilder, Visitenkarten und Schablonen", Icon: TagIcon },
  { path: "/app/create/keychains", label: "Schlüsselanhänger", description: "Namen, Motive und eigene Formen mit Öse", Icon: KeyTagIcon },
  { path: "/app/create/din-signs", label: "Warn- und Hinweisschilder", description: "Warn-, Verbots- und Rettungsschilder, angelehnt an ISO 7010", Icon: WarningSignIcon },
  { path: "/app/create/spare-parts", label: "Ersatzteile", description: "Kappen, Stopfen, Füße, Knöpfe und Griffe nach Maß", Icon: WrenchIcon },
  { path: "/app/create/hinge-box", label: "Klappboxen", description: "Boxen mit Scharnier, in einem Stück gedruckt", Icon: HingeBoxIcon },
  { path: "/app/create/organizer", label: "Ordnung & Pillendosen", description: "Gridfinity, Skådis, Kabelhalter und Pillendosen für die Woche", Icon: DrawerIcon },
  { path: "/app/create/swap-tags", label: "Wechselschilder", description: "Ein Träger, beliebig viele Motive zum Tauschen", Icon: SwapIcon },
  { path: "/app/create/stamp-craft", label: "Stempel & Craft", description: "Stempel, Musterwalzen, Ausstecher und Pflanzenschilder", Icon: StampIcon },
  { path: "/app/create/brick-builder", label: "Klemmbausteine", description: "Einzelne Steine und ganze Sets im 8-mm-Raster", Icon: BrickIcon },
  { path: "/app/create/gadgets-3d", label: "3D-Gadgets", description: "Würfel, Schachfiguren, Pfeifen und Handyständer", Icon: DiceIcon },
  { path: "/app/create/games", label: "Spiele & Figuren", description: "Eigene Figuren und Chips bauen, dazu Spielsteine, Würfel und Zubehör", Icon: ChipIcon },
];
