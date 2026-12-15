import React from "react";
import type { LocaleCode, StructuredIssue } from "@funkonext/contracts";
import { formatLocalizedNumber, parseLocalizedLengthMm } from "@funkonext/contracts";

export function Button({
  variant = "default",
  size = "md",
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "danger";
  size?: "sm" | "md";
}) {
  const cls = [
    "fnx-btn",
    variant === "primary" ? "fnx-btn--primary" : variant === "danger" ? "fnx-btn--danger" : "",
    size === "sm" ? "fnx-btn--sm" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return <button type="button" className={cls} {...rest} />;
}

export function Card({
  children,
  className = "",
  ...rest
}: React.HTMLAttributes<HTMLElement> & { children: React.ReactNode; className?: string }) {
  return (
    <section className={`fnx-card ${className}`.trim()} {...rest}>
      {children}
    </section>
  );
}

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "ok" | "warn" | "error";
  children: React.ReactNode;
}) {
  const mod = tone === "ok" ? "fnx-badge--ok" : tone === "warn" ? "fnx-badge--warn" : tone === "error" ? "fnx-badge--error" : "";
  return <span className={`fnx-badge ${mod}`.trim()}>{children}</span>;
}

export function SaveStatus({
  status,
}: {
  status: "idle" | "dirty" | "saving" | "saved" | "offline" | "conflict";
}) {
  const map: Record<typeof status, { label: string; tone: "neutral" | "ok" | "warn" | "error" }> = {
    idle: { label: "Bereit", tone: "neutral" },
    dirty: { label: "Änderungen", tone: "warn" },
    saving: { label: "Wird gespeichert …", tone: "neutral" },
    saved: { label: "Im Konto gespeichert", tone: "ok" },
    offline: { label: "Offline · Lokal vorgemerkt", tone: "warn" },
    conflict: { label: "Konflikt erkannt", tone: "error" },
  };
  const info = map[status];
  return (
    <span role="status" aria-live="polite">
      <Badge tone={info.tone}>{info.label}</Badge>
    </span>
  );
}

export function ParameterField({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="fnx-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <small style={{ color: "var(--fnx-text-muted)" }}>{hint}</small>}
      {error && (
        <small role="alert" style={{ color: "var(--fnx-error)", fontWeight: 600 }}>
          {error}
        </small>
      )}
    </div>
  );
}

export function DimensionInput({
  id,
  label,
  fieldPath,
  valueMm,
  locale,
  min,
  max,
  step = 0.5,
  onChangeMm,
}: {
  id: string;
  label: string;
  fieldPath: string;
  valueMm: number;
  locale: LocaleCode;
  min: number;
  max: number;
  step?: number;
  onChangeMm: (nextMm: number) => void;
}) {
  const [text, setText] = React.useState(() => formatLocalizedNumber(valueMm, locale));
  const [error, setError] = React.useState<string | undefined>();

  React.useEffect(() => {
    setText(formatLocalizedNumber(valueMm, locale));
    setError(undefined);
  }, [valueMm, locale]);

  const commit = (raw: string) => {
    setText(raw);
    const parsed = parseLocalizedLengthMm(raw, fieldPath, { required: true, min, max });
    if (parsed.ok && parsed.value !== null) {
      setError(undefined);
      onChangeMm(parsed.value);
    } else {
      setError(parsed.issue?.suggestedAction || parsed.issue?.code || "Ungültiges Maß");
    }
  };

  return (
    <ParameterField id={id} label={label} hint={`Bereich: ${formatLocalizedNumber(min, locale)}–${formatLocalizedNumber(max, locale)} mm (Schritt ${formatLocalizedNumber(step, locale)} mm)`} error={error}>
      <div className="fnx-input-row">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          className="fnx-input fnx-tabular"
          value={text}
          aria-invalid={Boolean(error)}
          onChange={(e) => commit(e.target.value)}
        />
        <span className="fnx-unit-badge" aria-hidden="true">mm</span>
      </div>
    </ParameterField>
  );
}

export function MeasurementDiagram({
  title,
  dimensionsMm,
  locale,
}: {
  title: string;
  dimensionsMm: [number, number, number];
  locale: LocaleCode;
}) {
  return (
    <figure className="fnx-card" style={{ margin: 0, padding: 14 }}>
      <figcaption style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>{title}</figcaption>
      <dl className="fnx-tabular" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, margin: 0, fontSize: 13 }}>
        <div>
          <dt style={{ color: "var(--fnx-text-muted)" }}>Länge (X)</dt>
          <dd style={{ margin: 0, fontWeight: 700 }}>{formatLocalizedNumber(dimensionsMm[0], locale)} mm</dd>
        </div>
        <div>
          <dt style={{ color: "var(--fnx-text-muted)" }}>Breite (Y)</dt>
          <dd style={{ margin: 0, fontWeight: 700 }}>{formatLocalizedNumber(dimensionsMm[1], locale)} mm</dd>
        </div>
        <div>
          <dt style={{ color: "var(--fnx-text-muted)" }}>Höhe (Z)</dt>
          <dd style={{ margin: 0, fontWeight: 700 }}>{formatLocalizedNumber(dimensionsMm[2], locale)} mm</dd>
        </div>
      </dl>
    </figure>
  );
}

export function ValidationPanel({ issues }: { issues: StructuredIssue[] }) {
  if (issues.length === 0) {
    return (
      <div className="fnx-card" style={{ padding: 14 }}>
        <Badge tone="ok">Geometrie &amp; Schema geprüft · keine Probleme</Badge>
      </div>
    );
  }
  return (
    <div className="fnx-card" style={{ padding: 14, display: "grid", gap: 8 }} role="region" aria-label="Prüfergebnisse">
      <strong style={{ fontSize: 14 }}>Prüfergebnisse ({issues.length})</strong>
      {issues.map((issue, idx) => (
        <div key={`${issue.code}-${idx}`} style={{ borderLeft: "3px solid var(--fnx-error)", paddingLeft: 10, fontSize: 13 }}>
          <Badge tone={issue.severity === "blocker" ? "error" : issue.severity === "warning" ? "warn" : "neutral"}>
            {issue.code}
          </Badge>
          <div style={{ marginTop: 4 }}>{issue.suggestedAction || issue.messageKey}</div>
          <small style={{ color: "var(--fnx-text-muted)" }}>Feld: {issue.fieldPaths.join(", ")}</small>
        </div>
      ))}
    </div>
  );
}

export function DataTable<T>({
  columns,
  rows,
  emptyText = "Keine Einträge vorhanden.",
}: {
  columns: Array<{ key: string; header: string; render: (row: T) => React.ReactNode }>;
  rows: T[];
  emptyText?: string;
}) {
  if (rows.length === 0) {
    return (
      <div className="fnx-card" style={{ textAlign: "center", color: "var(--fnx-text-muted)" }}>
        {emptyText}
      </div>
    );
  }
  return (
    <div className="fnx-table-wrap">
      <table className="fnx-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx}>
              {columns.map((c) => (
                <td key={c.key}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
