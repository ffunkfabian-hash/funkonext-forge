import React from "react";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { isTranslating, textLocale } from "@funkonext/contracts";
import { apiRequest } from "./api.js";

export type LegalRoute = "/imprint" | "/privacy" | "/terms" | "/licenses" | "/report-abuse";

/** Kopf der Rechtsseiten. In anderen Sprachen sagt er, dass der deutsche Text gilt. */
export function LegalPageHeader({ route, onNavigate }: { route: LegalRoute; onNavigate: (path: string) => void }) {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
        <Button size="sm" title="Zurück zur Startseite" onClick={() => onNavigate("/")}>← Zurück</Button>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <Button size="sm" aria-pressed={route === "/imprint"} onClick={() => onNavigate("/imprint")}>Impressum</Button>
          <Button size="sm" aria-pressed={route === "/privacy"} onClick={() => onNavigate("/privacy")}>Datenschutz</Button>
          <Button size="sm" aria-pressed={route === "/terms"} onClick={() => onNavigate("/terms")}>Nutzungsbedingungen</Button>
          <Button size="sm" aria-pressed={route === "/licenses"} onClick={() => onNavigate("/licenses")}>Lizenzen</Button>
          <Button size="sm" aria-pressed={route === "/report-abuse"} onClick={() => onNavigate("/report-abuse")}>Rechtsverstoß melden</Button>
        </div>
      </div>
      {isTranslating() && route !== "/report-abuse" && (
        <div role="note" className="fnx-card" style={{ padding: 12, color: "var(--fnx-text-muted)" }}>
          Diese Seite gibt es nur auf Deutsch. Rechtlich gilt der deutsche Text.
        </div>
      )}
    </>
  );
}

export function PublicTakedownReportCard() {
  const [reporterName, setReporterName] = React.useState("");
  const [reporterEmail, setReporterEmail] = React.useState("");
  const [reporterRole, setReporterRole] = React.useState<"rights_holder" | "authorized_rep" | "citizen">("rights_holder");
  const [targetUrlOrSlug, setTargetUrlOrSlug] = React.useState("");
  const [reasonCategory, setReasonCategory] = React.useState<"trademark" | "copyright" | "extremism" | "illegal_content" | "safety">("trademark");
  const [description, setDescription] = React.useState("");
  const [goodFaithConfirmed, setGoodFaithConfirmed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [receipt, setReceipt] = React.useState<{ referenceCode: string; priority: string; createdAt: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await apiRequest("/public/takedown-reports", {
        method: "POST",
        body: JSON.stringify({
          reporterName,
          reporterEmail,
          reporterRole,
          targetUrlOrSlug,
          reasonCategory,
          description,
          goodFaithConfirmed,
        }),
      });
      setReceipt({ referenceCode: res.referenceCode, priority: res.priority, createdAt: res.createdAt });
      setTargetUrlOrSlug("");
      setDescription("");
      setGoodFaithConfirmed(false);
    } catch (err: any) {
      setError(err.message || "Meldung konnte nicht übermittelt werden.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 8 }}>
        <Badge tone="warn">Notice-and-Takedown (Art. 16 EU-DSA)</Badge>
        <Badge tone="ok">Ohne Konto nutzbar</Badge>
      </div>
      <h1 style={{ marginTop: 4 }}>Rechtsverstoß melden</h1>
      <p style={{ color: "var(--fnx-text-muted)", lineHeight: 1.55 }}>
        Rechteinhaber (z. B. Vereine, Markeninhaber, Urheber), Bevollmächtigte und Bürger können hier jederzeit auch{" "}
        <strong>ohne Anmeldung</strong> problematische, rechtswidrige, verfassungsfeindliche oder schutzrechtsverletzende
        Inhalte melden. Jede Meldung landet direkt mit hoher bzw. höchster Priorität in unserer Moderations-Warteschlange und
        wird unverzüglich geprüft.
      </p>

      {receipt && (
        <div
          role="status"
          style={{
            padding: 14,
            borderRadius: 12,
            border: "1px solid var(--fnx-ok, #16a34a)",
            background: "var(--fnx-surface-muted)",
            marginBottom: 14,
            display: "grid",
            gap: 6,
          }}
        >
          <strong>Meldung erfolgreich eingegangen · Aktenzeichen: <code>{receipt.referenceCode}</code></strong>
          <div style={{ fontSize: 13.5, color: "var(--fnx-text-muted)" }}>
            Priorität: <strong>{receipt.priority === "urgent" ? "Höchste Priorität (Urgent)" : "Hoch"}</strong> · Eingangszeitpunkt:{" "}
            {new Date(receipt.createdAt).toLocaleString(textLocale())}. Bitte bewahre das Aktenzeichen für eventuelle Rückfragen auf.
          </div>
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: 12, borderRadius: 10, border: "1px solid var(--fnx-error)", color: "var(--fnx-error)", marginBottom: 12 }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
        <div className="fnx-grid fnx-grid-2">
          <ParameterField id="td-name" label="Name oder Organisation">
            <input
              id="td-name"
              className="fnx-input"
              required
              minLength={2}
              maxLength={120}
              placeholder="z. B. Muster-Sportverein e. V. / Max Mustermann"
              value={reporterName}
              onChange={(e) => setReporterName(e.target.value)}
            />
          </ParameterField>
          <ParameterField id="td-email" label="Kontakt-E-Mail für Rückmeldungen">
            <input
              id="td-email"
              type="email"
              className="fnx-input"
              required
              placeholder="rechtsabteilung@beispiel.de"
              value={reporterEmail}
              onChange={(e) => setReporterEmail(e.target.value)}
            />
          </ParameterField>
        </div>

        <div className="fnx-grid fnx-grid-2">
          <ParameterField id="td-role" label="Deine Rolle">
            <select id="td-role" className="fnx-select" value={reporterRole} onChange={(e) => setReporterRole(e.target.value as any)}>
              <option value="rights_holder">Rechteinhaber (Verein / Marke / Urheber)</option>
              <option value="authorized_rep">Bevollmächtigte Vertretung (z. B. Kanzlei)</option>
              <option value="citizen">Hinweisgeber / Nutzer / Bürger</option>
            </select>
          </ParameterField>
          <ParameterField id="td-reason" label="Art des gemeldeten Verstoßes">
            <select id="td-reason" className="fnx-select" value={reasonCategory} onChange={(e) => setReasonCategory(e.target.value as any)}>
              <option value="trademark">Markenrecht / geschütztes Vereinslogo</option>
              <option value="copyright">Urheberrecht / fremdes 3D- oder SVG-Design</option>
              <option value="extremism">Verfassungsfeindliches Symbol / Extremismus / Hass (§§ 86a, 130 StGB)</option>
              <option value="illegal_content">Sonstiger rechtswidriger Inhalt</option>
              <option value="safety">Produktsicherheit / Gefährdung</option>
            </select>
          </ParameterField>
        </div>

        <ParameterField id="td-target" label="Betroffener Inhalt (URL, Modell-Slug, Kollektions- oder Nutzertitel)">
          <input
            id="td-target"
            className="fnx-input"
            required
            minLength={2}
            maxLength={300}
            placeholder="z. B. https://funkonext-forge.onrender.com/collections/... oder Kollektionstitel"
            value={targetUrlOrSlug}
            onChange={(e) => setTargetUrlOrSlug(e.target.value)}
          />
        </ParameterField>

        <ParameterField id="td-desc" label="Begründung & Nachweis (mind. 15 Zeichen)">
          <textarea
            id="td-desc"
            className="fnx-textarea"
            style={{ minHeight: 120 }}
            required
            minLength={15}
            maxLength={3000}
            placeholder="Bitte erläutere konkret, welches Recht oder Gesetz verletzt wird (z. B. Markenregisternummer, betroffenes Element, Fundstelle)."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </ParameterField>

        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 13.5, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={goodFaithConfirmed}
            onChange={(e) => setGoodFaithConfirmed(e.target.checked)}
            style={{ marginTop: 3 }}
          />
          <span>
            Ich bestätige nach Treu und Glauben (Art. 16 Abs. 2 lit. d EU-DSA), dass die Angaben in dieser Meldung nach
            bestem Wissen richtig und vollständig sind.
          </span>
        </label>

        <div>
          <Button type="submit" variant="primary" disabled={busy || !goodFaithConfirmed}>
            {busy ? "Meldung wird übermittelt …" : "Verstoß verbindlich melden →"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

