import React from "react";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { LEGAL_OPERATOR } from "./legal-config.js";

export type LegalRoute = "/imprint" | "/privacy" | "/terms" | "/licenses" | "/report-abuse";

function PublicTakedownReportCard() {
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
            {new Date(receipt.createdAt).toLocaleString("de-DE")}. Bitte bewahre das Aktenzeichen für eventuelle Rückfragen auf.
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

export function LegalPageView({
  route,
  onNavigate,
}: {
  route: LegalRoute;
  onNavigate: (path: string) => void;
}) {
  return (
    <div style={{ display: "grid", gap: 16, width: "100%", maxWidth: 860, margin: "0 auto" }}>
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

      {route === "/imprint" && (
        <Card>
          {Object.values(LEGAL_OPERATOR).some((v) => v.includes("[BITTE AUSFÜLLEN")) && (
            <Badge tone="warn">Vor öffentlichem Betrieb Platzhalter in legal-config.ts ersetzen</Badge>
          )}
          <h1 style={{ marginTop: 12 }}>Impressum</h1>
          <h2>Angaben gemäß § 5 DDG</h2>
          <p>
            <strong>{LEGAL_OPERATOR.operatorName}</strong><br />
            {LEGAL_OPERATOR.streetAddress}<br />
            {LEGAL_OPERATOR.postalCodeCity}<br />
            {LEGAL_OPERATOR.country}
          </p>
          <h2>Kontakt</h2>
          <p>E-Mail: <strong>{LEGAL_OPERATOR.contactEmail}</strong></p>
          <h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
          <p>
            {LEGAL_OPERATOR.operatorName}, Anschrift wie oben.
          </p>
          <h2>Hinweis zur Plattform</h2>
          <p style={{ color: "var(--fnx-text-muted)" }}>
            {LEGAL_OPERATOR.productName} ist ein kostenloses parametrisches 3D-Druck-Werkzeug für Beschriftungen, Schilder und kleine Ersatzteile.
            Es bestehen keine automatischen Garantien für Tragfähigkeit, Normkonformität oder konkrete Slicer-/Druckergebnisse.
          </p>
        </Card>
      )}

      {route === "/privacy" && (
        <Card>
          <Badge tone="ok">Kein Tracking · Keine Werbe-Cookies · Keine Drittanbieter-CDNs</Badge>
          <h1 style={{ marginTop: 12 }}>Datenschutzerklärung (DSGVO &amp; TDDDG)</h1>
          <p style={{ color: "var(--fnx-text-muted)", fontSize: 13 }}>Stand: {LEGAL_OPERATOR.lastUpdated}</p>

          <h2>1. Verantwortlicher</h2>
          <p>
            {LEGAL_OPERATOR.operatorName}, {LEGAL_OPERATOR.streetAddress}, {LEGAL_OPERATOR.postalCodeCity}, {LEGAL_OPERATOR.country}<br />
            Kontakt: <strong>{LEGAL_OPERATOR.contactEmail}</strong>
          </p>

          <h2>2. Cookies &amp; lokaler Speicher (§ 25 Abs. 2 Nr. 2 TDDDG)</h2>
          <ul>
            <li><strong>Gäste:</strong> Beim bloßen Besuch der öffentlichen Seiten (Home, Kollektionen, FAQ, Rechtstexte) wird <strong>kein Cookie</strong> gesetzt.</li>
            <li><strong>Angemeldete Nutzer:</strong> Nach der Anmeldung wird genau ein technisch zwingend notwendiges Sitzungs-Cookie (<code>fnx_session</code>, <code>HttpOnly</code>, <code>SameSite=Lax</code>, über HTTPS <code>Secure</code>) gespeichert, um deine Sitzung abzusichern.</li>
            <li><strong>Lokaler Speicher (<code>localStorage</code>):</strong> Speichert ausschließlich deine gewählte Sprache (<code>fnx-locale</code>), dein Farbschema (<code>fnx-theme</code>) sowie Zwischenstände deiner eigenen Projekte (<code>fnx-draft:*</code>), die beim Abmelden automatisch gelöscht werden. Passt du ohne Konto eine Vorlage an, bleiben deine Änderungen bis zu 7 Tage nur in deinem Browser gespeichert (<code>fnx-draft:guest*</code>), damit du weiterarbeiten kannst. Willst du sie nach der Anmeldung als Projekt speichern, merkt sich der Browser das bis zu 24 Stunden. Sie werden erst übertragen, wenn du eine Vorschau, einen Download oder das Speichern auslöst.</li>
            <li><strong>Kein Tracking:</strong> Es werden keine Analyse-, Werbe- oder Social-Media-Tracker und keine externen Schrift-CDNs (z. B. Google Fonts) eingebunden.</li>
          </ul>

          <h2>3. Verarbeitete Daten &amp; Zwecke (Art. 6 Abs. 1 lit. b &amp; f DSGVO)</h2>
          <ul>
            <li><strong>Kontodaten:</strong> E-Mail-Adresse, Anzeigename, gehashtes Passwort (scrypt), optional TOTP-MFA-Konfiguration und aktive Sitzungen (Vertragserfüllung, Art. 6 Abs. 1 lit. b DSGVO).</li>
            <li><strong>Projekte, Dateien &amp; Gegenstände:</strong> Deine gespeicherten Projekte und Versionen, hochgeladenen SVGs, privaten Referenzobjekte („Meine Gegenstände“), Druckprofile, Passproben und Exporte bleiben standardmäßig privat und werden niemals über öffentliche Caches (<code>Cache-Control: private, no-store</code>) ausgeliefert.</li>
            <li><strong>Community-Einreichungen:</strong> Erst wenn du ein Projekt ausdrücklich einreichst, wird ein bereinigter Snapshot ohne private Notizen, Originalfotos oder private Referenz-IDs zur Moderation übermittelt.</li>
            <li><strong>Sicherheits- &amp; Audit-Protokolle:</strong> Privilegierte Moderations- und Administrationsaktionen werden zur Nachvollziehbarkeit und Missbrauchsabwehr protokolliert (Art. 6 Abs. 1 lit. f DSGVO).</li>
          </ul>

          <h2>4. Eingesetzte Dienstleister (Auftragsverarbeitung, Art. 28 DSGVO)</h2>
          <ul>
            <li><strong>Hosting &amp; Datenspeicherung:</strong> {LEGAL_OPERATOR.hostingProvider}</li>
            <li><strong>Transaktions-E-Mails (Bestätigung &amp; Passwort-Reset):</strong> {LEGAL_OPERATOR.mailProvider}</li>
          </ul>

          <h2>5. Deine Rechte (Art. 15–21 DSGVO)</h2>
          <p>
            Du hast jederzeit das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Beschwerde bei einer Datenschutzaufsichtsbehörde.
          </p>
          <ul>
            <li><strong>Datenexport (Art. 15 / 20 DSGVO):</strong> Im angemeldeten Bereich unter <em>Konto &amp; Sicherheit → DSGVO-Datenexport (JSON)</em> jederzeit selbst abrufbar.</li>
            <li><strong>Kontolöschung (Art. 17 DSGVO):</strong> Im angemeldeten Bereich unter <em>Konto &amp; Sicherheit → Kontolöschung beantragen</em> direkt auslösbar. Nach der ausdrücklichen Bestätigung bleibt dein Konto 30 Tage gesperrt und kann in dieser Zeit wiederhergestellt werden. Danach werden Konto, Projekte, Dateien und Community-Beiträge endgültig gelöscht. Sicherungskopien werden nach 7 Tagen entfernt; ruht der Dienst in dieser Zeit, beim nächsten Start. Nachdrucke, die andere Mitglieder zu deinen Beiträgen dokumentiert haben, gehören ihnen und bleiben ohne Verweis auf dich bestehen. Entscheidungen der Moderation bleiben ohne Bezug zu deiner Person erhalten.</li>
          </ul>
        </Card>
      )}

      {route === "/terms" && (
        <Card>
          <h1 style={{ marginTop: 0 }}>Nutzungsbedingungen</h1>
          <h2>1. Kostenlose Nutzung</h2>
          <p>
            Alle regulären Funktionen von {LEGAL_OPERATOR.productName} (Gestaltung, Projektverwaltung, Passproben, CSV-Serien, STL-/3MF-/Projektexport und Community) sind kostenlos. Es gibt keine versteckten Abos oder Wasserzeichen.
          </p>
          <h2>2. Eigenverantwortung beim 3D-Druck</h2>
          <p>
            Erzeugte 3D-Dateien (STL/3MF) sind vor dem Druck im eigenen Slicer zu prüfen. Die Plattform übernimmt keine Gewähr für konkrete Druckergebnisse, Maßhaltigkeit einzelner Drucker/Filamente, Tragfähigkeit, Rutschfestigkeit, Hitzebeständigkeit oder Normkonformität (z. B. Sicherheits- oder Verkehrsschilder).
          </p>
          <h2>3. Rechte an eigenen Inhalten, Marken &amp; Community</h2>
          <p>
            Du behältst alle Rechte an deinen privaten Projekten und Uploads. Private Entwürfe bleiben ausschließlich für dich sichtbar. Bei SVG-Uploads sowie vor jeder Veröffentlichung in der Community oder als öffentliche Kollektion bestätigst du ausdrücklich, über die erforderlichen Nutzungsrechte an Texten, Logos, SVGs und Fotos zu verfügen und keine fremden Marken-, Vereins- oder Urheberrechte zu verletzen.
          </p>
          <h2>4. Inhalts-Wächter, Moderation, Notice-and-Takedown &amp; Einspruch</h2>
          <p>
            Verfassungsfeindliche Kennzeichen (§ 86a StGB), Volksverhetzung (§ 130 StGB) und Symbole terroristischer Organisationen sind auf der gesamten Plattform untersagt, werden automatisiert blockiert und im Sicherheitsprotokoll vermerkt. Community-Einreichungen sowie auffällige öffentliche Kollektionen werden vor Veröffentlichung geprüft. Rechteinhaber und Dritte können Verstöße jederzeit auch ohne Konto über unser{" "}
            <a href="/report-abuse" onClick={(e) => { e.preventDefault(); onNavigate("/report-abuse"); }}>
              Notice-and-Takedown-Meldeformular (Art. 16 EU-DSA)
            </a>{" "}
            melden. Gegen Moderationsentscheidungen steht Mitgliedern ein nachvollziehbares Einspruchsverfahren zur Verfügung.
          </p>
        </Card>
      )}

      {route === "/licenses" && (
        <Card>
          <h1 style={{ marginTop: 0 }}>Open-Source- &amp; Schriftlizenzen</h1>
          <p style={{ color: "var(--fnx-text-muted)" }}>
            {LEGAL_OPERATOR.productName} verwendet ausschließlich geprüfte, fest gepinnte Open-Source-Komponenten und lokal gebündelte Schriften:
          </p>
          <ul>
            <li><strong>DejaVu Fonts (`dejavu-fonts-ttf` 2.37.3):</strong> Bitstream Vera / Arev / DejaVu Fonts License (frei weiterverteilbar, lokal ausgeliefert, kein Systemfont-Fallback).</li>
            <li><strong>Manifold (`manifold-3d` 4.0.0):</strong> Apache License 2.0 — wasserdichter 3D-Geometriekern.</li>
            <li><strong>Three.js (`three` 0.183.2):</strong> MIT License — 3D-Vorschau im Editor.</li>
            <li><strong>opentype.js (1.3.4):</strong> MIT License — reproduzierbare Schriftkontur-Extraktion.</li>
            <li><strong>qrcode (1.5.4) &amp; jsQR (1.4.0):</strong> MIT License / Apache License 2.0 — QR-Matrixerzeugung und digitaler Rücklesetest.</li>
            <li><strong>React (19.2.4), Fastify (5.12.9), Ajv (8.20.0), fflate (0.8.2):</strong> MIT License.</li>
          </ul>
        </Card>
      )}

      {route === "/report-abuse" && <PublicTakedownReportCard />}
    </div>
  );
}
