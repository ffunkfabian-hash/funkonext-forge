import React from "react";
import type { ExportFormat, GeometryPart, GeometryResult, LocaleCode } from "@funkonext/contracts";
import { Badge, Button, Card, MeasurementDiagram, SaveStatus, ValidationPanel } from "./primitives.js";
import { Viewport3D } from "./Viewport3D.js";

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
              <strong>{part.partId}</strong>
              <div style={{ color: "var(--fnx-text-muted)", fontSize: 12 }}>
                Rolle: {part.role} · {part.volumeMm3.toFixed(1)} mm³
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
  if (!open) return null;
  const labels: Record<ExportFormat, { title: string; desc: string }> = {
    stl: { title: "STL (Millimeter)", desc: "Geschlossener Vollkörper ohne Referenzhardware." },
    "3mf": { title: "3MF (Core Spec 1.2.3)", desc: "Millimeter, getrennte Bauteile & Materialfarben." },
    "stl-zip": { title: "Einzel-STLs + Manifest (ZIP)", desc: "Jedes druckbare Bauteil als separate STL-Datei." },
    "forge-project-json": { title: "Portables Projektpaket (JSON)", desc: "Revision, Abhängigkeiten & Assets zum Wiederimport." },
    "forge-project-zip": { title: "Portables Projektpaket (ZIP)", desc: "Komprimiertes Austauschpaket." },
  };

  return (
    <div className="fnx-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="fnx-export-title">
      <div className="fnx-dialog">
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
      </div>
    </div>
  );
}

export function TemplatePicker({
  templates,
  onSelect,
}: {
  templates: Array<{ slug: string; title: string; summary: string; previewSvg: string }>;
  onSelect: (slug: string) => void;
}) {
  return (
    <div className="fnx-grid fnx-grid-3">
      {templates.map((t) => (
        <Card key={t.slug}>
          <div className="fnx-preview-box" dangerouslySetInnerHTML={{ __html: t.previewSvg }} />
          <h3 style={{ margin: "12px 0 6px" }}>{t.title}</h3>
          <p style={{ margin: "0 0 12px", fontSize: 14, color: "var(--fnx-text-muted)" }}>{t.summary}</p>
          <Button variant="primary" onClick={() => onSelect(t.slug)}>Als Projekt kopieren</Button>
        </Card>
      ))}
    </div>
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
}: {
  title: string;
  moduleLabel: string;
  locale: LocaleCode;
  saveStatus: "idle" | "dirty" | "saving" | "saved" | "offline" | "conflict";
  geometry: GeometryResult | null;
  advancedMode: boolean;
  onToggleAdvanced: () => void;
  onSaveRevision: () => void;
  onOpenExport: () => void;
  parameterSlot: React.ReactNode;
  extraActions?: React.ReactNode;
  conflictNotice?: React.ReactNode;
}) {
  const [viewportPinned, setViewportPinned] = React.useState(false);
  const hasBlockers = Boolean(geometry?.issues.some((i) => i.severity === "blocker"));
  return (
    <div>
      <div className="fnx-editor-bar">
        <div>
          <small style={{ color: "var(--fnx-text-muted)", fontWeight: 700, textTransform: "uppercase" }}>{moduleLabel}</small>
          <h1 style={{ margin: "2px 0 0", fontSize: "clamp(20px, 2.4vw, 28px)" }}>{title}</h1>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <SaveStatus status={saveStatus} />
          <Button size="sm" onClick={onToggleAdvanced} aria-pressed={advancedMode}>
            {advancedMode ? "Einfache Ansicht" : "Erweiterte Ansicht"}
          </Button>
          {extraActions}
          <Button onClick={onSaveRevision}>Revision speichern</Button>
          <Button variant="primary" onClick={onOpenExport} disabled={!geometry || hasBlockers}>
            Exportieren (STL / 3MF)
          </Button>
        </div>
      </div>

      {conflictNotice}

      <div className="fnx-editor-shell">
        <aside aria-label="Parameter" className="fnx-card" style={{ display: "grid", gap: 14 }}>
          {parameterSlot}
        </aside>

        <section
          aria-label="Vorschau und Maße"
          className={viewportPinned ? "is-pinned-mobile" : undefined}
          style={{ display: "grid", gap: 12 }}
        >
          <Viewport3D
            parts={geometry?.parts ?? []}
            svgTopView={geometry?.svgTopView}
            title={title}
            pinned={viewportPinned}
            onTogglePin={() => setViewportPinned((v) => !v)}
          />
          {geometry && !viewportPinned && (
            <MeasurementDiagram title="Tatsächliche Außenmaße (druckbare Teile)" dimensionsMm={geometry.dimensionsMm} locale={locale} />
          )}
        </section>

        <aside aria-label="Prüfung und Bauteile" style={{ display: "grid", gap: 12 }}>
          <ValidationPanel issues={geometry?.issues ?? []} />
          {geometry && <PartList parts={geometry.parts} />}
        </aside>
      </div>
    </div>
  );
}
