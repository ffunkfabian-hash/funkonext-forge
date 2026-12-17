import React from "react";
import { issueUserText } from "@funkonext/contracts";
import { Badge, Button, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

const DEMO_SVGS: Array<{ id: string; label: string; filename: string; svg: string }> = [
  {
    id: "gear",
    label: "⚙️ Zahnrad",
    filename: "demo-zahnrad.svg",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill-rule="evenodd"><path d="M43 6 L57 6 L60 18 L70 22 L80 15 L90 25 L83 35 L87 45 L98 48 L98 62 L87 65 L83 75 L90 85 L80 95 L70 88 L60 92 L57 100 L43 100 L40 92 L30 88 L20 95 L10 85 L17 75 L13 65 L2 62 L2 48 L13 45 L17 35 L10 25 L20 15 L30 22 L40 18 Z"/><circle cx="50" cy="53" r="18"/></svg>`,
  },
  {
    id: "mountain",
    label: "🏔️ Berg-Wappen",
    filename: "demo-berg-wappen.svg",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill-rule="evenodd"><polygon points="10,82 40,24 62,62 74,42 92,82"/><circle cx="74" cy="24" r="10"/></svg>`,
  },
  {
    id: "coffee",
    label: "☕ Kaffeetasse",
    filename: "demo-kaffeetasse.svg",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill-rule="evenodd"><rect x="16" y="34" width="52" height="44"/><path d="M68 42 L84 42 L84 68 L68 68 L68 60 L76 60 L76 50 L68 50 Z"/><rect x="10" y="82" width="66" height="8"/><rect x="28" y="14" width="8" height="14"/><rect x="46" y="10" width="8" height="18"/></svg>`,
  },
];

interface SvgAnalyzeResponse {
  ok: boolean;
  contourCount: number;
  minFeatureMm: number | null;
  minRecommendedMm: number;
  report?: {
    imported?: string[];
    converted?: string[];
    rejected?: string[];
  };
  issues?: Array<{ code: string; severity: string; suggestedAction?: string; messageKey?: string }>;
}

/**
 * Reusable client-side SVG Logo Upload + live server printability pre-check (thin lines, unsafe tags, contour count).
 * Works identically in both logged-in Studio and free Public Customizer (zero server file storage needed).
 */
export function SvgUploadControl({
  idPrefix,
  customSvg,
  customSvgName,
  targetSizeMm = 34,
  helperText,
  onChange,
}: {
  idPrefix: string;
  customSvg?: string;
  customSvgName?: string;
  targetSizeMm?: number;
  helperText?: string;
  onChange: (svg: string, name: string) => void;
}) {
  const [analysis, setAnalysis] = React.useState<SvgAnalyzeResponse | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [localError, setLocalError] = React.useState("");
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const hasSvg = Boolean(customSvg && customSvg.trim().length > 0);

  React.useEffect(() => {
    if (!hasSvg) {
      setAnalysis(null);
      return;
    }
    let active = true;
    setBusy(true);
    setLocalError("");
    apiRequest<SvgAnalyzeResponse>("/public/svg/analyze", {
      method: "POST",
      body: JSON.stringify({
        svgText: customSvg,
        targetSizeMm,
        nozzleMm: 0.4,
      }),
    })
      .then((res) => {
        if (active) setAnalysis(res);
      })
      .catch((err: any) => {
        if (active) setLocalError(err?.message || "SVG-Prüfung fehlgeschlagen.");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [customSvg, hasSvg, targetSizeMm]);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 120_000) {
      setLocalError("SVG-Datei ist größer als 120 KB. Bitte vereinfache die Pfade vor dem Upload.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      if (!text.includes("<svg")) {
        setLocalError("Die gewählte Datei enthält kein gültiges <svg>-Element.");
        return;
      }
      setLocalError("");
      onChange(text, file.name.slice(0, 80));
    };
    reader.onerror = () => setLocalError("SVG-Datei konnte nicht gelesen werden.");
    reader.readAsText(file, "utf-8");
  };

  const blockers = (analysis?.issues || []).filter((i) => i.severity === "blocker" || i.severity === "error");
  const warnings = (analysis?.issues || []).filter((i) => i.severity === "warning");

  return (
    <div
      style={{
        display: "grid",
        gap: 8,
        padding: 10,
        borderRadius: 10,
        border: "1px solid var(--fnx-border)",
        background: "var(--fnx-surface-muted)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 13 }}>🎨 Eigenes SVG-Logo (Vektor-Import)</strong>
        {hasSvg && (
          <Button
            size="sm"
            onClick={() => {
              setAnalysis(null);
              setLocalError("");
              onChange("", "");
            }}
          >
            ✕ SVG entfernen
          </Button>
        )}
      </div>

      <p style={{ margin: 0, fontSize: 12, color: "var(--fnx-text-muted)", lineHeight: 1.45 }}>
        {helperText ||
          "Lade ein eigenes Schwarz-Weiß-SVG (Pfade / Formen, max. 120 KB) hoch. Dünne Linien (< 0,46 mm) und nicht druckbare Elemente werden vorab geprüft."}
      </p>

      <input
        ref={fileRef}
        id={`${idPrefix}-svg-file`}
        type="file"
        accept=".svg,image/svg+xml"
        onChange={handleFile}
        style={{ display: "none" }}
      />

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <Button size="sm" variant="primary" onClick={() => fileRef.current?.click()}>
          📂 .svg-Datei wählen
        </Button>
        {DEMO_SVGS.map((demo) => (
          <Button
            key={demo.id}
            size="sm"
            onClick={() => {
              setLocalError("");
              onChange(demo.svg, demo.filename);
            }}
          >
            {demo.label}
          </Button>
        ))}
      </div>

      {localError && (
        <div role="alert" style={{ fontSize: 12.5, color: "var(--fnx-error)", fontWeight: 600 }}>
          {localError}
        </div>
      )}

      {hasSvg && (
        <div style={{ display: "grid", gap: 6, fontSize: 12.5 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            <Badge tone={busy ? "warn" : blockers.length > 0 ? "error" : warnings.length > 0 ? "warn" : "ok"}>
              {busy
                ? "Prüfe SVG …"
                : blockers.length > 0
                  ? `Abgelehnt: ${customSvgName || "SVG"}`
                  : `Aktiv: ${customSvgName || "eigenes-logo.svg"}`}
            </Badge>
            {analysis && analysis.ok && (
              <span style={{ color: "var(--fnx-text-muted)" }}>
                {analysis.contourCount} Kontur(en) · kleinste Struktur:{" "}
                <strong>{analysis.minFeatureMm !== null ? `${analysis.minFeatureMm.toFixed(2).replace(".", ",")} mm` : "—"}</strong>{" "}
                (Empfohlen ≥ {analysis.minRecommendedMm.toFixed(2).replace(".", ",")} mm)
              </span>
            )}
          </div>

          {warnings.map((w, idx) => (
            <div
              key={`w-${idx}`}
              style={{
                padding: "6px 8px",
                borderRadius: 8,
                background: "rgba(245, 158, 11, 0.14)",
                border: "1px solid rgba(245, 158, 11, 0.4)",
                color: "var(--fnx-text)",
                fontSize: 12,
              }}
            >
              ⚠️ {issueUserText(w)}
            </div>
          ))}

          {blockers.map((b, idx) => (
            <div
              key={`b-${idx}`}
              role="alert"
              style={{
                padding: "6px 8px",
                borderRadius: 8,
                background: "rgba(220, 38, 38, 0.12)",
                border: "1px solid rgba(220, 38, 38, 0.4)",
                color: "var(--fnx-error)",
                fontSize: 12,
              }}
            >
              ✕ {issueUserText(b)}
            </div>
          ))}

          {analysis?.report?.rejected && analysis.report.rejected.length > 0 && blockers.length === 0 && (
            <div style={{ fontSize: 11.5, color: "var(--fnx-text-muted)" }}>
              Verworfen: {analysis.report.rejected.join(" · ")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
