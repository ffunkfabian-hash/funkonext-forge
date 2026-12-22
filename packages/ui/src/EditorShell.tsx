import React from "react";
import { mmText, partLabel, partRoleLabel } from "@funkonext/contracts";
import type { ExportFormat, GeometryPart, GeometryResult, LocaleCode } from "@funkonext/contracts";
import { Badge, Button, Card, Dialog, ExportBlockNotice, MeasurementDiagram, SaveStatus, ValidationPanel } from "./primitives.js";
import { PrintHelp } from "./PrintHelp.js";
import { Viewport3D } from "./Viewport3D.js";

/**
 * Auf schmalen Bildschirmen bleibt die Vorschau ab Werk oben stehen, damit Änderungen an den Feldern darunter sichtbar sind.
 * Bei sehr wenig Höhe (Handy quer) würde sie die Felder verdecken und scrollt deshalb mit.
 */
export function startsWithPinnedViewport(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(max-width: 900px) and (min-height: 600px)").matches);
}

export function PartList({ parts }: { parts: GeometryPart[] }) {
  return (
    <Card>
      <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Bauteile ({parts.length})</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
        {parts.map((part) => (
          <li
            key={part.partId}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              padding: "8px 10px",
              borderRadius: 8,
              background: "var(--fnx-surface-muted)",
              fontSize: 13,
            }}
          >
            <div>
              <strong>{partLabel(part)}</strong>
              <div style={{ color: "var(--fnx-text-muted)", fontSize: 12 }}>
                {partRoleLabel(part.role)} · {part.volumeMm3 < 50 ? "unter 0,1" : mmText(part.volumeMm3 / 1000, 1)} cm³
              </div>
            </div>
            <Badge tone={part.role === "hardware_reference" ? "warn" : part.manifold ? "ok" : "error"}>
              {part.role === "hardware_reference" ? "Nur Referenz" : part.manifold ? "Druckbar" : "Fehler"}
            </Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ExportDialog({
  open,
  onClose,
  onExport,
  busy,
  supportedFormats = ["stl", "3mf", "stl-zip", "forge-project-json"],
}: {
  open: boolean;
  onClose: () => void;
  onExport: (format: ExportFormat) => void;
  busy?: boolean;
  supportedFormats?: ExportFormat[];
}) {
  const [format, setFormat] = React.useState<ExportFormat>("3mf");
  // Starts with the format chosen in the settings, which may have changed since the last time
  React.useEffect(() => {
    if (!open) return;
    let preferred: string | null = null;
    try {
      preferred = localStorage.getItem("fnx-default-export");
    } catch {}
    setFormat(preferred === "stl" ? "stl" : "3mf");
  }, [open]);
  if (!open) return null;
  const labels: Record<ExportFormat, { title: string; desc: string }> = {
    stl: { title: "STL (Millimeter)", desc: "Ein einfarbiger Körper. Funktioniert mit jedem Slicer." },
    "3mf": { title: "3MF (empfohlen)", desc: "Alle Bauteile mit ihren Farben, in Millimetern." },
    "stl-zip": { title: "Einzelne STL-Dateien (ZIP)", desc: "Jedes Bauteil als eigene Datei." },
    "forge-project-json": { title: "Projektdatei zur Sicherung (JSON)", desc: "Alle Einstellungen, um das Projekt später wieder zu importieren." },
    "forge-project-zip": { title: "Projektdatei zur Sicherung (ZIP)", desc: "Alle Einstellungen, komprimiert." },
  };

  return (
    <Dialog onClose={() => { if (!busy) onClose(); }} labelledBy="fnx-export-title">
        <h2 id="fnx-export-title" style={{ marginTop: 0 }}>Druck- oder Projektdatei exportieren</h2>
        <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
          {supportedFormats.map((fmt) => (
            <label
              key={fmt}
              style={{
                display: "flex",
                gap: 10,
                alignItems: "flex-start",
                padding: 12,
                borderRadius: 10,
                border: format === fmt ? "2px solid var(--fnx-accent)" : "1px solid var(--fnx-border)",
                cursor: "pointer",
              }}
            >
              <input type="radio" name="exportFormat" checked={format === fmt} onChange={() => setFormat(fmt)} />
              <span>
                <strong>{labels[fmt].title}</strong>
                <div style={{ fontSize: 13, color: "var(--fnx-text-muted)" }}>{labels[fmt].desc}</div>
              </span>
            </label>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button onClick={onClose} disabled={busy}>Abbrechen</Button>
          <Button variant="primary" onClick={() => onExport(format)} disabled={busy}>
            {busy ? "Erzeuge Datei …" : "Jetzt exportieren"}
          </Button>
        </div>
    </Dialog>
  );
}

/**
 * Shared EditorShell used by all registered generator modules (Section 17).
 * Simple & advanced controls bind to the exact same parameter state without resetting values.
 */
export function EditorShell({
  title,
  moduleLabel,
  locale,
  saveStatus,
  geometry,
  advancedMode,
  onToggleAdvanced,
  onSaveRevision,
  onOpenExport,
  parameterSlot,
  extraActions,
  conflictNotice,
  readOnly = false,
}: {
  title: string;
  moduleLabel: string;
  locale: LocaleCode;
  saveStatus: "idle" | "dirty" | "saving" | "saved" | "offline" | "failed" | "conflict";
  geometry: GeometryResult | null;
  advancedMode: boolean;
  onToggleAdvanced: () => void;
  onSaveRevision: () => void;
  onOpenExport: () => void;
  parameterSlot: React.ReactNode;
  extraActions?: React.ReactNode;
  conflictNotice?: React.ReactNode;
  /** Nur ansehen (z. B. freigegebene Version eines anderen Mitglieds): kein Speichern, kein Export. */
  readOnly?: boolean;
}) {
  const [viewportPinned, setViewportPinned] = React.useState(startsWithPinnedViewport);
  const blockers = geometry?.issues.filter((i) => i.severity === "blocker") ?? [];
  const measurements = geometry && (
    <MeasurementDiagram title="Tatsächliche Außenmaße (druckbare Teile)" dimensionsMm={geometry.dimensionsMm} locale={locale} />
  );
  return (
    <div>
      <div className="fnx-editor-bar">
        <div>
          <small style={{ color: "var(--fnx-text-muted)", fontWeight: 700, textTransform: "uppercase" }}>{moduleLabel}</small>
          <h1 style={{ margin: "2px 0 0", fontSize: "clamp(20px, 2.4vw, 28px)" }}>{title}</h1>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {readOnly ? <Badge tone="warn">Nur ansehen</Badge> : <SaveStatus status={saveStatus} />}
          <Button size="sm" onClick={onToggleAdvanced} aria-pressed={advancedMode}>
            {advancedMode ? "Einfache Ansicht" : "Erweiterte Ansicht"}
          </Button>
          {extraActions}
          {!readOnly && <Button onClick={onSaveRevision}>Speichern</Button>}
          {!readOnly && (
            <Button variant="primary" onClick={onOpenExport} disabled={!geometry || blockers.length > 0} aria-describedby={blockers.length > 0 ? "fnx-export-block" : undefined}>
              Exportieren (STL / 3MF)
            </Button>
          )}
        </div>
      </div>

      {!readOnly && <ExportBlockNotice id="fnx-export-block" issues={blockers} action="Export" />}
      {conflictNotice}

      <div className="fnx-editor-shell">
        <aside aria-label="Parameter" className="fnx-card" style={{ display: "grid", gap: 14 }}>
          {readOnly ? (
            <fieldset disabled style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "grid", gap: 14 }}>
              {parameterSlot}
            </fieldset>
          ) : (
            parameterSlot
          )}
        </aside>

        <section
          aria-label="Vorschau und Maße"
          className={viewportPinned ? "is-pinned-mobile" : undefined}
          style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}
        >
          <Viewport3D
            parts={geometry?.parts ?? []}
            svgTopView={geometry?.svgTopView}
            title={title}
            pinned={viewportPinned}
            onTogglePin={() => setViewportPinned((v) => !v)}
          />
          {!viewportPinned && measurements}
        </section>

        <aside aria-label="Prüfung und Bauteile" style={{ display: "grid", gap: 12 }}>
          {viewportPinned && measurements}
          <ValidationPanel issues={geometry?.issues ?? []} />
          {geometry && <PrintHelp parts={geometry.parts} />}
          {geometry && <PartList parts={geometry.parts} />}
        </aside>
      </div>
    </div>
  );
}
