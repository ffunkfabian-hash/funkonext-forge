import React from "react";
import { Badge, Button, Card } from "@funkonext/ui/primitives";
import { LEGAL_OPERATOR } from "./legal-config.js";

export type LegalRoute = "/imprint" | "/privacy" | "/terms" | "/licenses";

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
        <Button size="sm" onClick={() => onNavigate("/")}>← Zur Startseite</Button>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <Button size="sm" aria-pressed={route === "/imprint"} onClick={() => onNavigate("/imprint")}>Impressum</Button>
          <Button size="sm" aria-pressed={route === "/privacy"} onClick={() => onNavigate("/privacy")}>Datenschutz</Button>
          <Button size="sm" aria-pressed={route === "/terms"} onClick={() => onNavigate("/terms")}>Nutzungsbedingungen</Button>
          <Button size="sm" aria-pressed={route === "/licenses"} onClick={() => onNavigate("/licenses")}>Lizenzen</Button>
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
            <li><strong>Lokaler Speicher (<code>localStorage</code>):</strong> Speichert ausschließlich deine gewählte Sprache (<code>fnx-locale</code>), dein Farbschema (<code>fnx-theme</code>) sowie lokale Zwischenstände deiner eigenen Projekte (<code>fnx-draft:*</code>), die beim Abmelden automatisch gelöscht werden.</li>
            <li><strong>Kein Tracking:</strong> Es werden keine Analyse-, Werbe- oder Social-Media-Tracker und keine externen Schrift-CDNs (z. B. Google Fonts) eingebunden.</li>
          </ul>

          <h2>3. Verarbeitete Daten &amp; Zwecke (Art. 6 Abs. 1 lit. b &amp; f DSGVO)</h2>
          <ul>
            <li><strong>Kontodaten:</strong> E-Mail-Adresse, Anzeigename, gehashtes Passwort (scrypt), optional TOTP-MFA-Konfiguration und aktive Sitzungen (Vertragserfüllung, Art. 6 Abs. 1 lit. b DSGVO).</li>
            <li><strong>Projekte, Dateien &amp; Gegenstände:</strong> Deine gespeicherten Projekte, Revisionen, hochgeladenen SVGs, privaten Referenzobjekte („Meine Gegenstände“), Druckprofile, Passproben und Exporte bleiben standardmäßig privat und werden niemals über öffentliche Caches (<code>Cache-Control: private, no-store</code>) ausgeliefert.</li>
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
            <li><strong>Kontolöschung (Art. 17 DSGVO):</strong> Im angemeldeten Bereich unter <em>Konto &amp; Sicherheit → Kontolöschung beantragen</em> direkt auslösbar (mit Widerrufsfrist).</li>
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
          <h2>3. Rechte an eigenen Inhalten &amp; Community</h2>
          <p>
            Du behältst alle Rechte an deinen privaten Projekten und Uploads. Bei Community-Einreichungen sicherst du zu, über die erforderlichen Rechte an Texten, Logos, SVGs und Fotos zu verfügen und keine rechtswidrigen, verfassungsfeindlichen oder fremde Markenrechte verletzenden Inhalte hochzuladen.
          </p>
          <h2>4. Moderation &amp; Einspruch</h2>
          <p>
            Community-Einreichungen werden vor Veröffentlichung geprüft. Gegen Moderationsentscheidungen steht dir im angemeldeten Bereich ein nachvollziehbares Einspruchsverfahren zur Verfügung.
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
    </div>
  );
}
