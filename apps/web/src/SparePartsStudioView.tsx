import React from "react";
import type { GeometryResult, LocaleCode } from "@funkonext/contracts";
import { Badge, Button, Card, DimensionInput, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

function SpareFamilyPreviewSvg({ family, colorHex }: { family: string; colorHex: string }) {
  const c = colorHex || "#2563EB";
  return (
    <div className="fnx-preview-box" style={{ minHeight: 168 }}>
      <svg viewBox="0 0 260 150" width="260" height="150" role="img" aria-label={`Vorschau ${family}`}>
        {family === "cap" && (
          <>
            <path d="M85 32 L175 32 L175 118 Q175 128 165 128 L95 128 Q85 128 85 118 Z" fill={c} opacity="0.92" />
            <rect x="103" y="32" width="54" height="76" rx="4" fill="#f8fafc" stroke="#334155" strokeWidth="2" />
            <path d="M97 32 L103 40 M163 32 L157 40" stroke="#f97316" strokeWidth="2.5" />
            <text x="130" y="144" textAnchor="middle" fontSize="11" fill="#475569" fontWeight="700">Innen-Ø + Einführfase + Boden</text>
          </>
        )}
        {family === "plug" && (
          <>
            <rect x="64" y="96" width="132" height="22" rx="6" fill={c} />
            <path d="M96 34 L164 34 L172 46 L172 96 L88 96 L88 46 Z" fill={c} opacity="0.9" stroke="#0f172a" strokeWidth="1.5" />
            <line x1="88" y1="34" x2="172" y2="34" stroke="#f97316" strokeWidth="2.5" strokeDasharray="4 3" />
            <text x="130" y="140" textAnchor="middle" fontSize="11" fill="#475569" fontWeight="700">Verjüngte Spitze + Anschlagflansch</text>
          </>
        )}
        {family === "foot" && (
          <>
            <rect x="58" y="96" width="144" height="28" rx="6" fill={c} />
            <rect x="78" y="34" width="104" height="64" rx="8" fill={c} opacity="0.88" />
            <rect x="96" y="34" width="68" height="54" rx="4" fill="#f8fafc" stroke="#334155" strokeWidth="2" />
            <text x="130" y="142" textAnchor="middle" fontSize="11" fill="#475569" fontWeight="700">Aufnahme + eigenständige Sohle</text>
          </>
        )}
        {family === "spacer" && (
          <>
            <ellipse cx="130" cy="46" rx="58" ry="20" fill={c} stroke="#0f172a" strokeWidth="1.5" />
            <path d="M72 46 L72 104 A58 20 0 0 0 188 104 L188 46" fill={c} opacity="0.88" stroke="#0f172a" strokeWidth="1.5" />
            <ellipse cx="130" cy="46" rx="22" ry="8" fill="#f8fafc" stroke="#334155" strokeWidth="2" />
            <text x="130" y="142" textAnchor="middle" fontSize="11" fill="#475569" fontWeight="700">Exakte Abstandshöhe + Durchgang</text>
          </>
        )}
        {family === "knob" && (
          <>
            <circle cx="130" cy="70" r="48" fill={c} stroke="#0f172a" strokeWidth="2" strokeDasharray="8 4" />
            <circle cx="130" cy="70" r="38" fill={c} opacity="0.95" />
            <path d="M114 54 A22 22 0 1 0 114 86 L142 86 L142 54 Z" fill="#f8fafc" stroke="#334155" strokeWidth="2" />
            <line x1="154" y1="70" x2="174" y2="70" stroke="#f97316" strokeWidth="3.5" strokeLinecap="round" />
            <text x="130" y="140" textAnchor="middle" fontSize="11" fill="#475569" fontWeight="700">D-Wellen-Aufnahme + Griffrippen</text>
          </>
        )}
        {family === "handle" && (
          <>
            <path d="M44 108 L44 92 L62 92 L62 42 Q62 32 74 32 L186 32 Q198 32 198 42 L198 92 L216 92 L216 108 L174 108 L174 54 L86 54 L86 108 Z" fill={c} stroke="#0f172a" strokeWidth="1.5" />
            <circle cx="65" cy="100" r="5" fill="#f8fafc" stroke="#f97316" strokeWidth="2" />
            <circle cx="195" cy="100" r="5" fill="#f8fafc" stroke="#f97316" strokeWidth="2" />
            <line x1="65" y1="122" x2="195" y2="122" stroke="#f97316" strokeWidth="2" />
            <text x="130" y="140" textAnchor="middle" fontSize="11" fill="#475569" fontWeight="700">Fester Lochmittenabstand + Bügel</text>
          </>
        )}
      </svg>
    </div>
  );
}

/**
 * Authenticated entry route `/app/create/spare-parts` — goal-oriented selector for all 6 families (Section 4 & 17).
 */
export function SparePartsCreateView({
  onCreated,
  onBack,
}: {
  onCreated: (projectId: string) => void;
  onBack: () => void;
}) {
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    apiRequest("/spare-parts/templates")
      .then((r) => setTemplates(r.items || []))
      .catch((e) => setError(e.message));
  }, []);

  const startFromTemplate = async (tpl: any) => {
    setBusyId(tpl.templateId);
    setError("");
    try {
      const created = await apiRequest("/projects", {
        method: "POST",
        body: JSON.stringify({
          title: tpl.title,
          moduleId: "spare-parts",
          moduleVersion: "1.0.0",
          parameters: tpl.parameters,
        }),
      });
      onCreated(created.projectId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div>
        <Button size="sm" onClick={onBack}>← Zurück zu Projekten</Button>
        <h1 style={{ margin: "10px 0 4px" }}>Kleine Ersatzteile erstellen</h1>
        <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
          Wähle dein Vorhaben — jede Familie bietet klare Messgrafiken, eindeutige Passungsregeln (mm) und versionsgebundene Passproben. Keine unbelegten Traglast- oder Normteilversprechen.
        </p>
      </div>

      {error && <Card role="alert">{error}</Card>}

      <div className="fnx-grid fnx-grid-3">
        {templates.map((tpl) => (
          <Card key={tpl.templateId} className="fnx-card--interactive">
            <div style={{ display: "grid", gap: 10 }}>
              <SpareFamilyPreviewSvg family={tpl.parameters.family} colorHex={tpl.parameters.colorHex} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <Badge tone="ok">{tpl.goalLabel}</Badge>
                <Badge>{tpl.category}</Badge>
              </div>
              <h3 style={{ margin: 0 }}>{tpl.title}</h3>
              <p style={{ margin: 0, fontSize: 14, color: "var(--fnx-text-muted)" }}>{tpl.summary}</p>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>{tpl.useCase}</div>
              <div>
                <Button variant="primary" disabled={busyId === tpl.templateId} onClick={() => startFromTemplate(tpl)}>
                  {busyId === tpl.templateId ? "Wird angelegt …" : "Mit diesem Vorhaben starten →"}
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

function SpareMeasurementDiagram({ family, variant }: { family: string; variant: string }) {
  const hint =
    variant === "d_shaft_knob"
      ? "D-Welle: Nenndurchmesser D über Kreisbogen UND Höhe über die Abflachung (flatHeightMm, nicht Sehnenbreite!) messen."
      : variant === "bridge_handle"
        ? "Bügelgriff: Lochmittenabstand (Mitte-zu-Mitte) und freier Bohrungs-Ø getrennt vom Griffquerschnitt."
        : family === "plug"
          ? "Stopfen (männlich): Freien Innendurchmesser / lichte Öffnung und verfügbare Einstecktiefe messen."
          : "Aufnahme (weiblich): Außenkontur des Gegenstücks und verfügbare Aufstecklänge an mehreren Stellen prüfen.";

  return (
    <div
      role="note"
      aria-label="Messgrafik und Bezugshinweis"
      style={{ padding: 10, borderRadius: 10, background: "var(--fnx-surface-muted)", border: "1px solid var(--fnx-border)", fontSize: 13 }}
    >
      <strong>Messbezug ({family} · {variant}):</strong> {hint}
    </div>
  );
}

export function SparePartsParameterPanel({
  params,
  locale,
  advancedMode,
  geometry,
  onChange,
}: {
  params: any;
  locale: LocaleCode;
  advancedMode: boolean;
  geometry: GeometryResult | null;
  onChange: (next: any) => void;
}) {
  const [objects, setObjects] = React.useState<any[]>([]);

  React.useEffect(() => {
    apiRequest("/objects")
      .then((r) => setObjects(r.items || []))
      .catch(() => {});
  }, []);

  const patch = (updater: (draft: any) => void) => {
    const next = JSON.parse(JSON.stringify(params));
    updater(next);
    onChange(next);
  };

  const derived = (geometry?.metadata?.derived as Record<string, any> | undefined) ?? {};
  const iface = params.interface;

  const switchCapVariant = (nextVariant: string) => {
    patch((d) => {
      d.variant = nextVariant;
      const isSleeve = nextVariant === "round_sleeve" || nextVariant === "rounded_rect_sleeve";
      const isRound = nextVariant === "round_closed" || nextVariant === "round_sleeve";
      if (isSleeve) {
        d.body.lengthMm = d.body.lengthMm ?? d.interface.engagementDepthMm ?? 18;
        delete d.body.endThicknessMm;
        delete d.interface.engagementDepthMm;
      } else {
        d.body.endThicknessMm = d.body.endThicknessMm ?? 2.0;
        d.interface.engagementDepthMm = d.interface.engagementDepthMm ?? d.body.lengthMm ?? 18;
        delete d.body.lengthMm;
      }
      if (isRound) {
        d.interface.fitDefinition = {
          schemaVersion: "1.0.0",
          kind: "cylindrical",
          matingRole: "female",
          clearance: { basis: "diametral", valueMm: 0.3 },
          axialClearanceMm: d.interface.fitDefinition?.axialClearanceMm ?? 0.4,
        };
        if (d.interface.source.kind === "design_values") {
          d.interface.source = { kind: "design_values", diameterMm: d.interface.source.diameterMm ?? 12.0, availableLengthMm: 18.0 };
        }
        if (d.body.dimensionDriver === "outer_dimensions") d.body.dimensionDriver = "wall_thickness";
      } else {
        d.interface.fitDefinition = {
          schemaVersion: "1.0.0",
          kind: "prismatic",
          matingRole: "female",
          clearance: { basis: "normal_offset", valueMm: 0.2 },
          axialClearanceMm: d.interface.fitDefinition?.axialClearanceMm ?? 0.4,
          profileRef: { profileId: "rect-profile", profileRevisionId: "v1" },
        };
        if (d.interface.source.kind === "design_values") {
          d.interface.source = {
            kind: "design_values",
            widthMm: d.interface.source.widthMm ?? 20.0,
            heightMm: d.interface.source.heightMm ?? 10.0,
            cornerRadiusMm: d.interface.source.cornerRadiusMm ?? 1.5,
          };
        }
        if (d.body.dimensionDriver === "outer_diameter") d.body.dimensionDriver = "wall_thickness";
      }
    });
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <SpareMeasurementDiagram family={params.family} variant={params.variant} />

      {/* CAP VARIANT SWITCHER */}
      {params.family === "cap" && (
        <ParameterField id="sp-variant" label="Kappen- / Hülsenvariante">
          <select id="sp-variant" className="fnx-select" value={params.variant} onChange={(e) => switchCapVariant(e.target.value)}>
            <option value="round_closed">Geschlossene Kappe (rund)</option>
            <option value="round_sleeve">Durchgehende Hülse (rund, beidseitig offen)</option>
            <option value="rounded_rect_closed">Geschlossene Kappe (Rechteck / gerundet)</option>
            <option value="rounded_rect_sleeve">Durchgehende Hülse (Rechteck / gerundet)</option>
          </select>
        </ParameterField>
      )}

      {/* MEASUREMENT SOURCE */}
      {iface && (
        <div style={{ display: "grid", gap: 10, padding: 10, border: "1px solid var(--fnx-border)", borderRadius: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>1. Referenz / Gegenstück</strong>
            <Badge tone={iface.source.kind === "reference_object" ? "ok" : "warn"}>
              {iface.source.kind === "reference_object" ? "Gemessenes Objekt" : "Freie Konstruktion"}
            </Badge>
          </div>

          <ParameterField id="sp-src" label="Datenquelle">
            <select
              id="sp-src"
              className="fnx-select"
              value={iface.source.kind === "reference_object" ? iface.source.referenceObjectRevisionId : "__design__"}
              onChange={(e) => {
                const v = e.target.value;
                patch((d) => {
                  if (v === "__design__") {
                    d.interface.source = { kind: "design_values", diameterMm: 12.0, widthMm: 20.0, heightMm: 10.0, cornerRadiusMm: 1.5, flatHeightMm: 4.5 };
                  } else {
                    d.interface.source = { kind: "reference_object", referenceObjectRevisionId: v };
                  }
                });
              }}
            >
              <option value="__design__">Frei gewählte Konstruktionswerte (keine Objektmessung)</option>
              {objects.map((o) => (
                <option key={o.current_revision_id} value={o.current_revision_id}>
                  Gegenstand: {o.name} ({o.measurement_schema_id})
                </option>
              ))}
            </select>
          </ParameterField>

          {iface.source.kind === "design_values" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(iface.fitDefinition.kind === "cylindrical" || params.variant === "d_shaft_knob") && (
                <DimensionInput
                  id="sp-ref-d"
                  label={iface.fitDefinition.matingRole === "male" ? "Öffnungs-Ø (Basis)" : "Stab-/Schaft-Ø (Basis)"}
                  fieldPath="/parameters/interface/source/diameterMm"
                  valueMm={iface.source.diameterMm ?? 12}
                  locale={locale}
                  min={2}
                  max={180}
                  onChangeMm={(v) => patch((d) => { d.interface.source.diameterMm = v; })}
                />
              )}
              {params.variant === "d_shaft_knob" && (
                <DimensionInput
                  id="sp-ref-flat"
                  label="Höhe über Abflachung"
                  fieldPath="/parameters/interface/source/flatHeightMm"
                  valueMm={iface.source.flatHeightMm ?? 4.5}
                  locale={locale}
                  min={1}
                  max={150}
                  onChangeMm={(v) => patch((d) => { d.interface.source.flatHeightMm = v; })}
                />
              )}
              {iface.fitDefinition.kind === "prismatic" && params.variant !== "d_shaft_knob" && (
                <>
                  <DimensionInput id="sp-ref-w" label="Profilbreite (Basis)" fieldPath="/parameters/interface/source/widthMm" valueMm={iface.source.widthMm ?? 20} locale={locale} min={3} max={200} onChangeMm={(v) => patch((d) => { d.interface.source.widthMm = v; })} />
                  <DimensionInput id="sp-ref-h" label="Profilhöhe (Basis)" fieldPath="/parameters/interface/source/heightMm" valueMm={iface.source.heightMm ?? 10} locale={locale} min={3} max={200} onChangeMm={(v) => patch((d) => { d.interface.source.heightMm = v; })} />
                  <DimensionInput id="sp-ref-r" label="Eckradius (Basis)" fieldPath="/parameters/interface/source/cornerRadiusMm" valueMm={iface.source.cornerRadiusMm ?? 0} locale={locale} min={0} max={80} onChangeMm={(v) => patch((d) => { d.interface.source.cornerRadiusMm = v; })} />
                </>
              )}
            </div>
          )}

          {/* FIT DEFINITION */}
          <strong style={{ marginTop: 4 }}>2. Passung ({iface.fitDefinition.matingRole === "female" ? "weibliche Aufnahme" : "männliches Einsteckteil"})</strong>

          {iface.fitDefinition.kind === "cylindrical" && (
            <ParameterField id="sp-clr-basis" label="Passungsbasis (Umrechnung ohne Geometrieänderung)">
              <select
                id="sp-clr-basis"
                className="fnx-select"
                value={iface.fitDefinition.clearance.basis}
                onChange={(e) => {
                  const nextBasis = e.target.value as "diametral" | "radial";
                  patch((d) => {
                    const cur = d.interface.fitDefinition.clearance;
                    if (cur.basis === "diametral" && nextBasis === "radial") {
                      cur.valueMm = Number((cur.valueMm / 2).toFixed(4));
                    } else if (cur.basis === "radial" && nextBasis === "diametral") {
                      cur.valueMm = Number((cur.valueMm * 2).toFixed(4));
                    }
                    cur.basis = nextBasis;
                  });
                }}
              >
                <option value="diametral">Spiel über Durchmesser (diametral)</option>
                <option value="radial">Radiales Spiel pro Seite (radial, c_d = 2 × c_r)</option>
              </select>
            </ParameterField>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <DimensionInput
              id="sp-clr-val"
              label={
                iface.fitDefinition.clearance.basis === "diametral"
                  ? "Spiel diametral"
                  : iface.fitDefinition.clearance.basis === "radial"
                    ? "Spiel radial (pro Seite)"
                    : "Normal-Konturspiel pro Seite"
              }
              fieldPath="/parameters/interface/fitDefinition/clearance/valueMm"
              valueMm={iface.fitDefinition.clearance.valueMm}
              locale={locale}
              min={-0.25}
              max={3}
              step={0.05}
              onChangeMm={(v) => patch((d) => { d.interface.fitDefinition.clearance.valueMm = v; })}
            />
            <DimensionInput
              id="sp-ax-clr"
              label="Axiales Spiel"
              fieldPath="/parameters/interface/fitDefinition/axialClearanceMm"
              valueMm={iface.fitDefinition.axialClearanceMm}
              locale={locale}
              min={0}
              max={10}
              step={0.1}
              onChangeMm={(v) => patch((d) => { d.interface.fitDefinition.axialClearanceMm = v; })}
            />
          </div>

          {iface.engagementDepthMm !== undefined && (
            <DimensionInput
              id="sp-eng"
              label="Nominelle Überdeckung / Einstecktiefe"
              fieldPath="/parameters/interface/engagementDepthMm"
              valueMm={iface.engagementDepthMm}
              locale={locale}
              min={2}
              max={150}
              onChangeMm={(v) => patch((d) => { d.interface.engagementDepthMm = v; })}
            />
          )}

          {advancedMode && ["cap", "plug", "knob"].includes(params.family) && (
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={Boolean(iface.allowNegativeInterference)}
                onChange={(e) => patch((d) => { d.interface.allowNegativeInterference = e.target.checked; })}
              />
              <span>Negative Überdeckung ausdrücklich zulassen (ohne Presspassungsgarantie)</span>
            </label>
          )}
        </div>
      )}

      {/* FAMILY BODY PARAMETERS */}
      <div style={{ display: "grid", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>3. Körper &amp; Funktionsmaße (mm)</h2>

        {params.family === "cap" && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {params.body.dimensionDriver === "wall_thickness" && (
                <DimensionInput id="sp-wall" label="Wandstärke" fieldPath="/parameters/body/wallThicknessMm" valueMm={params.body.wallThicknessMm ?? 1.6} locale={locale} min={0.6} max={25} step={0.2} onChangeMm={(v) => patch((d) => { d.body.wallThicknessMm = v; })} />
              )}
              {params.body.dimensionDriver === "outer_diameter" && (
                <DimensionInput id="sp-od" label="Fester Außen-Ø" fieldPath="/parameters/body/outerDiameterMm" valueMm={params.body.outerDiameterMm ?? 16} locale={locale} min={4} max={250} onChangeMm={(v) => patch((d) => { d.body.outerDiameterMm = v; })} />
              )}
              {params.body.endThicknessMm !== undefined && (
                <DimensionInput id="sp-end" label="Bodenstärke" fieldPath="/parameters/body/endThicknessMm" valueMm={params.body.endThicknessMm} locale={locale} min={0.6} max={30} step={0.2} onChangeMm={(v) => patch((d) => { d.body.endThicknessMm = v; })} />
              )}
              {params.body.lengthMm !== undefined && (
                <DimensionInput id="sp-slen" label="Hülsenlänge" fieldPath="/parameters/body/lengthMm" valueMm={params.body.lengthMm} locale={locale} min={4} max={200} onChangeMm={(v) => patch((d) => { d.body.lengthMm = v; })} />
              )}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <DimensionInput id="sp-lead-l" label="Einführfase (axial)" fieldPath="/parameters/body/leadInAxialLengthMm" valueMm={params.body.leadInAxialLengthMm} locale={locale} min={0} max={10} step={0.1} onChangeMm={(v) => patch((d) => { d.body.leadInAxialLengthMm = v; })} />
              <DimensionInput id="sp-ocham" label="Außenfase (45°)" fieldPath="/parameters/body/outerEdgeChamferMm" valueMm={params.body.outerEdgeChamferMm} locale={locale} min={0} max={8} step={0.1} onChangeMm={(v) => patch((d) => { d.body.outerEdgeChamferMm = v; })} />
            </div>
          </>
        )}

        {params.family === "plug" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <DimensionInput id="sp-fo" label="Flansch-Überstand" fieldPath="/parameters/body/flangeOverhangMm" valueMm={params.body.flangeOverhangMm} locale={locale} min={0} max={30} onChangeMm={(v) => patch((d) => { d.body.flangeOverhangMm = v; })} />
            <DimensionInput id="sp-ft" label="Flanschdicke" fieldPath="/parameters/body/flangeThicknessMm" valueMm={params.body.flangeThicknessMm} locale={locale} min={0} max={20} onChangeMm={(v) => patch((d) => { d.body.flangeThicknessMm = v; })} />
            <DimensionInput id="sp-pl" label="Spitzen-Einführfase" fieldPath="/parameters/body/leadInAxialLengthMm" valueMm={params.body.leadInAxialLengthMm} locale={locale} min={0} max={10} step={0.1} onChangeMm={(v) => patch((d) => { d.body.leadInAxialLengthMm = v; })} />
          </div>
        )}

        {params.family === "foot" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <DimensionInput id="sp-fw" label="Mantelwand" fieldPath="/parameters/body/wallThicknessMm" valueMm={params.body.wallThicknessMm} locale={locale} min={0.8} max={20} onChangeMm={(v) => patch((d) => { d.body.wallThicknessMm = v; })} />
            <DimensionInput id="sp-fs" label="Sohlendicke" fieldPath="/parameters/body/soleThicknessMm" valueMm={params.body.soleThicknessMm} locale={locale} min={1} max={40} onChangeMm={(v) => patch((d) => { d.body.soleThicknessMm = v; })} />
            <DimensionInput id="sp-fe" label="Standflächen-Verbreiterung" fieldPath="/parameters/body/soleExtraWidthMm" valueMm={params.body.soleExtraWidthMm} locale={locale} min={0} max={30} onChangeMm={(v) => patch((d) => { d.body.soleExtraWidthMm = v; })} />
          </div>
        )}

        {params.family === "spacer" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <DimensionInput id="sp-sh" label="Abstandshöhe" fieldPath="/parameters/body/spacerHeightMm" valueMm={params.body.spacerHeightMm} locale={locale} min={1} max={180} onChangeMm={(v) => patch((d) => { d.body.spacerHeightMm = v; })} />
            {params.variant === "round_spacer" && (
              <DimensionInput id="sp-sod" label="Außen-Ø" fieldPath="/parameters/body/outerDiameterMm" valueMm={params.body.outerDiameterMm ?? 14} locale={locale} min={4} max={200} onChangeMm={(v) => patch((d) => { d.body.outerDiameterMm = v; })} />
            )}
          </div>
        )}

        {params.family === "knob" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <DimensionInput id="sp-kod" label="Knopf-Außen-Ø" fieldPath="/parameters/body/outerDiameterMm" valueMm={params.body.outerDiameterMm} locale={locale} min={10} max={140} onChangeMm={(v) => patch((d) => { d.body.outerDiameterMm = v; })} />
            <DimensionInput id="sp-kh" label="Knopf-Gesamthöhe" fieldPath="/parameters/body/totalHeightMm" valueMm={params.body.totalHeightMm} locale={locale} min={8} max={100} onChangeMm={(v) => patch((d) => { d.body.totalHeightMm = v; })} />
            <DimensionInput id="sp-kr" label="Griffrippen-Anzahl" fieldPath="/parameters/body/gripRibCount" valueMm={params.body.gripRibCount} locale={locale} min={0} max={36} step={1} onChangeMm={(v) => patch((d) => { d.body.gripRibCount = Math.round(v); })} />
            <DimensionInput id="sp-krd" label="Rippentiefe (außen)" fieldPath="/parameters/body/gripRibDepthMm" valueMm={params.body.gripRibDepthMm} locale={locale} min={0} max={4} step={0.1} onChangeMm={(v) => patch((d) => { d.body.gripRibDepthMm = v; })} />
          </div>
        )}

        {params.family === "handle" && params.variant === "bridge_handle" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <DimensionInput id="sp-hcd" label="Lochmittenabstand" fieldPath="/parameters/body/holeCenterDistanceMm" valueMm={params.body.holeCenterDistanceMm} locale={locale} min={18} max={240} onChangeMm={(v) => patch((d) => { d.body.holeCenterDistanceMm = v; })} />
            <DimensionInput id="sp-hd" label="Bohrungs-Ø" fieldPath="/parameters/body/holeDiameterMm" valueMm={params.body.holeDiameterMm} locale={locale} min={2} max={20} onChangeMm={(v) => patch((d) => { d.body.holeDiameterMm = v; })} />
            <DimensionInput id="sp-gw" label="Griffbreite" fieldPath="/parameters/body/gripWidthMm" valueMm={params.body.gripWidthMm} locale={locale} min={6} max={50} onChangeMm={(v) => patch((d) => { d.body.gripWidthMm = v; })} />
            <DimensionInput id="sp-gt" label="Griffdicke" fieldPath="/parameters/body/gripThicknessMm" valueMm={params.body.gripThicknessMm} locale={locale} min={5} max={35} onChangeMm={(v) => patch((d) => { d.body.gripThicknessMm = v; })} />
          </div>
        )}

        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={Boolean(params.includeCounterpartReference)}
            onChange={(e) => patch((d) => { d.includeCounterpartReference = e.target.checked; })}
          />
          <span>Gegenstück als Referenz anzeigen (nur Vorschau, nie im STL/3MF-Export)</span>
        </label>
      </div>

      {/* DERIVED FUNCTIONAL READOUT (Section 12) */}
      {Object.keys(derived).length > 0 && (
        <div style={{ padding: 10, borderRadius: 10, border: "1px solid var(--fnx-border)", fontSize: 13, display: "grid", gap: 4 }}>
          <strong>Abgeleitete Funktionsmaße</strong>
          <div className="fnx-tabular" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
            {derived.innerDiameterMm !== undefined && <span>Innen-Ø: {derived.innerDiameterMm} mm</span>}
            {derived.plugOuterDiameterMm !== undefined && <span>Stopfen-Ø: {derived.plugOuterDiameterMm} mm</span>}
            {derived.outerDiameterMm !== undefined && <span>Außen-Ø: {derived.outerDiameterMm} mm</span>}
            {derived.wallThicknessMm !== undefined && <span>Wand/Seite: {derived.wallThicknessMm} mm</span>}
            {derived.cavityDepthMm !== undefined && <span>Kavitätstiefe: {derived.cavityDepthMm} mm</span>}
            {derived.straightFitZoneLengthMm !== undefined && <span>Gerade Passzone: {derived.straightFitZoneLengthMm} mm</span>}
            {derived.totalHeightMm !== undefined && <span>Gesamthöhe: {derived.totalHeightMm} mm</span>}
            {derived.holeCenterDistanceMm !== undefined && <span>Lochabstand: {derived.holeCenterDistanceMm} mm</span>}
          </div>
          {derived.uncertaintyClearanceRangeMm && (
            <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>
              Messunsicherheit-Spielbereich: {derived.uncertaintyClearanceRangeMm.minClearanceMm} … {derived.uncertaintyClearanceRangeMm.maxClearanceMm} mm ({derived.uncertaintyClearanceRangeMm.note})
            </div>
          )}
          {derived.tessellationBudget && (
            <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>
              Tessellierung ({derived.tessellationBudget.circularSegments} Segmente): Sehnenabweichung {derived.tessellationBudget.chordalErrorMm} mm · min. freie Öffnung {derived.tessellationBudget.minClearInscribedDiameterMm} mm
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SparePartsFitTestPanel({
  projectId,
  params,
  onRevisionApplied,
}: {
  projectId: string;
  params: any;
  onRevisionApplied: () => Promise<void>;
}) {
  const [fitTest, setFitTest] = React.useState<any>(null);
  const [profiles, setProfiles] = React.useState<any[]>([]);
  const [profileRevId, setProfileRevId] = React.useState("");
  const [msg, setMsg] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    apiRequest("/print-profiles")
      .then((r) => {
        setProfiles(r.items || []);
        if (r.items?.[0]?.current_revision_id) setProfileRevId(r.items[0].current_revision_id);
      })
      .catch(() => {});
  }, []);

  if (!params?.interface?.fitDefinition) return null;

  const fitDef = params.interface.fitDefinition;
  const basis = fitDef.clearance.basis;

  const createFitTest = async () => {
    setBusy(true);
    setMsg("");
    try {
      const res = await apiRequest("/fit-tests", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          featureId: params.interface.featureId,
          printProfileRevisionId: profileRevId || null,
          referenceObjectRevisionId:
            params.interface.source?.kind === "reference_object" ? params.interface.source.referenceObjectRevisionId : null,
          fitDefinition: fitDef,
          variants: [
            { id: "var-tight", label: "Enger (−0,10 mm)", delta: { parameterPath: "/parameters/interface/fitDefinition/clearance/valueMm", quantity: "clearance", basis, valueMm: -0.1 } },
            { id: "var-base", label: "Basis (0,00 mm)", delta: { parameterPath: "/parameters/interface/fitDefinition/clearance/valueMm", quantity: "clearance", basis, valueMm: 0 } },
            { id: "var-loose", label: "Lockerer (+0,10 mm)", delta: { parameterPath: "/parameters/interface/fitDefinition/clearance/valueMm", quantity: "clearance", basis, valueMm: 0.1 } },
          ],
        }),
      });
      setFitTest(res);
      setMsg(`Versionsgebundene Passprobe ${res.fitTestId.slice(0, 8)} erstellt (Basisspiel ${fitDef.clearance.valueMm} mm, ${basis}).`);
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };

  const applyVariant = async (variantId: string) => {
    if (!fitTest) return;
    setBusy(true);
    try {
      const applied = await apiRequest(`/fit-tests/${encodeURIComponent(fitTest.fitTestId)}/apply`, {
        method: "POST",
        body: JSON.stringify({ variantId }),
      });
      setMsg(`Variante als neue Revision übernommen (effektives Spiel: ${applied.effectiveValueMm} mm).`);
      await onRevisionApplied();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: "grid", gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 17 }}>Passung prüfen (versionsgebundene Passprobe)</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--fnx-text-muted)" }}>
            Erzeugt kleine Passproben mit typisierten Deltas (−0,10 / 0,00 / +0,10 mm) zur aktuellen Revision — keine globale Druckerkalibrierung.
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <select className="fnx-select" style={{ width: "auto" }} value={profileRevId} onChange={(e) => setProfileRevId(e.target.value)} aria-label="Druckprofil für Passprobe">
            <option value="">Ohne Druckprofil (geometrische Vorab-Probe)</option>
            {profiles.map((pr) => (
              <option key={pr.current_revision_id} value={pr.current_revision_id}>{pr.name}</option>
            ))}
          </select>
          <Button size="sm" variant="primary" disabled={busy} onClick={createFitTest}>Passprobe anlegen</Button>
        </div>
        {msg && <div role="status" style={{ fontSize: 13 }}>{msg}</div>}
        {fitTest?.variants && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {fitTest.variants.map((v: any) => (
              <Button key={v.id} size="sm" disabled={busy} onClick={() => applyVariant(v.id)}>
                {v.label} → {v.resolvedTargetMm} mm übernehmen
              </Button>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
