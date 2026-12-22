import React from "react";
import { createPortal } from "react-dom";
import type { LocaleCode, StructuredIssue } from "@funkonext/contracts";
import { formatLocalizedNumber, issueUserText } from "@funkonext/contracts";
import {
  clampNumber,
  describeNumberRange,
  evaluateNumberInput,
  formatNumberInput,
  describeNumberCorrection,
  resolveNumberBlur,
} from "./helpers.js";

export * from "./helpers.js";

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
  status: "idle" | "dirty" | "saving" | "saved" | "offline" | "failed" | "conflict";
}) {
  const map: Record<typeof status, { label: string; tone: "neutral" | "ok" | "warn" | "error" }> = {
    idle: { label: "Bereit", tone: "neutral" },
    dirty: { label: "Änderungen", tone: "warn" },
    saving: { label: "Wird gespeichert …", tone: "neutral" },
    saved: { label: "Im Konto gespeichert", tone: "ok" },
    offline: { label: "Offline · Lokal vorgemerkt", tone: "warn" },
    failed: { label: "Speichern fehlgeschlagen · Lokal vorgemerkt", tone: "error" },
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
  valueMm,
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
  return (
    <ParameterField id={id} label={label}>
      <NumberField id={id} value={valueMm} min={min} max={max} step={step} unit="mm" onValue={onChangeMm} showStep />
    </ParameterField>
  );
}

/**
 * Gemeinsames Zahlenfeld: hält den Text beim Tippen (Komma und Punkt), übernimmt leere oder ungültige Eingaben nicht
 * (nie 0 / Minimum), übernimmt gültige Werte im Bereich sofort und begrenzt erst beim Verlassen des Felds.
 * Zeigt Grenzen und Einheit.
 */
export function NumberField({
  id,
  value,
  onValue,
  min,
  max,
  step,
  unit,
  className = "",
  showRange = true,
  showStep = false,
  integer = false,
  disabled,
  ariaLabel,
}: {
  id?: string;
  value: number;
  onValue: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  className?: string;
  showRange?: boolean;
  showStep?: boolean;
  /** Nur ganze Zahlen weitergeben; der getippte Text wird erst beim Verlassen des Felds angeglichen. */
  integer?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [text, setText] = React.useState(() => formatNumberInput(value));
  const [correction, setCorrection] = React.useState<string | null>(null);
  const lastEmitted = React.useRef<number>(value);
  const textRef = React.useRef(text);
  textRef.current = text;

  // Von außen geänderter Wert (z. B. Zurücksetzen, Vorlagenwechsel) überschreibt den Text; eigene Eingaben nicht.
  React.useEffect(() => {
    if (lastEmitted.current === value) return;
    lastEmitted.current = value;
    setText(formatNumberInput(value));
    setCorrection(null);
  }, [value]);

  const state = evaluateNumberInput(text, min, max);
  const invalid = state.kind !== "ok";
  const range = showRange ? describeNumberRange(min, max, unit) : null;
  const stepText = showStep && step !== undefined ? ` (Schritt ${formatNumberInput(step)}${unit ? ` ${unit}` : ""})` : "";
  const hintId = id ? `${id}-range` : undefined;

  const emit = (entered: number) => {
    const n = integer ? Math.round(entered) : entered;
    lastEmitted.current = n;
    onValue(n);
  };

  const nudge = (dir: 1 | -1) => {
    const base = state.kind === "ok" ? state.value : value;
    const inc = step && step > 0 ? step : 1;
    const next = clampNumber(Number((base + dir * inc).toFixed(6)), min, max);
    setText(formatNumberInput(next));
    setCorrection(null);
    emit(next);
  };

  return (
    <div className="fnx-numfield">
      <div className="fnx-input-row">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          className={`fnx-input fnx-tabular ${className}`.trim()}
          value={text}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-invalid={invalid}
          aria-describedby={hintId}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            setCorrection(null);
            const st = evaluateNumberInput(raw, min, max);
            if (st.kind === "ok") emit(st.value);
          }}
          onBlur={() => {
            const res = resolveNumberBlur(textRef.current, value, min, max);
            const note = describeNumberCorrection(textRef.current, value, min, max, unit);
            if (note) setCorrection(note);
            setText(integer ? formatNumberInput(Math.round(res.value)) : res.text);
            if (res.changed) emit(res.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") {
              e.preventDefault();
              nudge(1);
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              nudge(-1);
            }
          }}
        />
        {unit && (
          <span className="fnx-unit-badge" aria-hidden="true">
            {unit}
          </span>
        )}
      </div>
      {range && (
        <small id={hintId} className={`fnx-numfield-range${invalid ? " is-invalid" : ""}`}>
          Bereich: {range}
          {stepText}
        </small>
      )}
      {correction && (
        <small role="status" className="fnx-numfield-note">
          {correction}
        </small>
      )}
    </div>
  );
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

const dialogStack: symbol[] = [];

/**
 * Gemeinsamer Dialog: role="dialog", aria-modal, aria-labelledby, Anfangsfokus, Fokusfalle (Tab/Umschalt+Tab),
 * Escape schließt, Fokus kehrt zum auslösenden Element zurück. Das Hintergrund-Overlay schließt per Klick.
 * Nur rendern, solange der Dialog offen ist.
 */
export function Dialog({
  onClose,
  labelledBy,
  className = "",
  children,
  dismissOnBackdrop = true,
}: {
  onClose: () => void;
  labelledBy: string;
  className?: string;
  children: React.ReactNode;
  dismissOnBackdrop?: boolean;
}) {
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  React.useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const token = Symbol("dialog");
    dialogStack.push(token);
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusables = () =>
      Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => !el.hasAttribute("inert") && el.getClientRects().length > 0
      );
    const preferred = panel.querySelector<HTMLElement>("[data-autofocus]");
    (preferred ?? focusables()[0] ?? panel).focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (!panel.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const at = dialogStack.indexOf(token);
      if (at >= 0) dialogStack.splice(at, 1);
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const node = (
    <div
      className="fnx-dialog-backdrop"
      onMouseDown={(e) => {
        if (dismissOnBackdrop && e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`fnx-dialog ${className}`.trim()}
      >
        {children}
      </div>
    </div>
  );
  return typeof document === "undefined" ? node : createPortal(node, document.body);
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

/** Nennt direkt unter der Leiste den Grund, warum Download oder Export gesperrt ist. */
export function ExportBlockNotice({ id, issues, action = "Download" }: { id: string; issues: StructuredIssue[]; action?: string }) {
  const texts = [...new Set(issues.map((issue) => issueUserText(issue)))];
  if (texts.length === 0) return null;
  return (
    <div id={id} role="status" className="fnx-block-notice">
      <strong>{action} noch nicht möglich</strong>
      {texts.length === 1 ? <span>{texts[0]}</span> : <ul>{texts.map((text) => <li key={text}>{text}</li>)}</ul>}
    </div>
  );
}

export function ValidationPanel({ issues }: { issues: StructuredIssue[] }) {
  if (issues.length === 0) {
    return (
      <div className="fnx-card" style={{ padding: 14 }}>
        <Badge tone="ok">Modell geprüft · keine Probleme</Badge>
      </div>
    );
  }
  return (
    <div className="fnx-card" style={{ padding: 14, display: "grid", gap: 8 }} role="region" aria-label="Prüfergebnisse">
      <strong style={{ fontSize: 14 }}>Prüfergebnisse ({issues.length})</strong>
      {issues.map((issue, idx) => (
        <div key={`${issue.code}-${idx}`} style={{ borderLeft: "3px solid var(--fnx-error)", paddingLeft: 10, fontSize: 13 }}>
          <Badge tone={issue.severity === "blocker" ? "error" : issue.severity === "warning" ? "warn" : "neutral"}>
            {issue.severity === "blocker" ? "Muss behoben werden" : issue.severity === "warning" ? "Hinweis" : "Information"}
          </Badge>
          <div style={{ marginTop: 4 }}>{issueUserText(issue)}</div>
          <small style={{ color: "var(--fnx-text-muted)", fontSize: 11 }}>Code für den Support: {issue.code}</small>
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
  /** `wideOnly`: Nebensache, die auf dem Handy entfällt, damit die Knöpfe ohne Schieben erreichbar sind. */
  columns: Array<{ key: string; header: string; wideOnly?: boolean; render: (row: T) => React.ReactNode }>;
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
              <th key={c.key} scope="col" className={c.wideOnly ? "fnx-col-wide" : undefined}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx}>
              {columns.map((c) => (
                <td key={c.key} className={c.wideOnly ? "fnx-col-wide" : undefined}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
