import React from "react";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { modelNotice } from "@funkonext/contracts";
import { apiRequest } from "./api.js";
import { LEGAL_OPERATOR } from "./legal-config.js";
import thirdParty from "./third-party.json";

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

interface ExternalServices {
  googleLogin: boolean;
  cloudinary: boolean;
  resend: boolean;
}

/** Which external services are switched on. Until that is known, the page names all of them. */
function useExternalServices(active: boolean): ExternalServices {
  const [services, setServices] = React.useState<ExternalServices>({ googleLogin: true, cloudinary: true, resend: true });
  React.useEffect(() => {
    if (!active) return;
    apiRequest("/public/services").then(setServices).catch(() => {});
  }, [active]);
  return services;
}

export function LegalPageView({
  route,
  onNavigate,
}: {
  route: LegalRoute;
  onNavigate: (path: string) => void;
}) {
  const services = useExternalServices(route === "/privacy");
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
          <p>
            E-Mail: <strong>{LEGAL_OPERATOR.contactEmail}</strong>
            {LEGAL_OPERATOR.contactPhone && (
              <>
                <br />
                Telefon: <strong>{LEGAL_OPERATOR.contactPhone}</strong>
              </>
            )}
          </p>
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
          <Badge tone="ok">Kein Tracking · Keine Werbe-Cookies · Keine externen Schriften</Badge>
          <h1 style={{ marginTop: 12 }}>Datenschutzerklärung (DSGVO &amp; TDDDG)</h1>
          <p style={{ color: "var(--fnx-text-muted)", fontSize: 13 }}>Stand: {LEGAL_OPERATOR.lastUpdated}</p>

          <h2>1. Verantwortlicher</h2>
          <p>
            {LEGAL_OPERATOR.operatorName}, {LEGAL_OPERATOR.streetAddress}, {LEGAL_OPERATOR.postalCodeCity}, {LEGAL_OPERATOR.country}<br />
            Kontakt: <strong>{LEGAL_OPERATOR.contactEmail}</strong>
          </p>

          <h2>2. Cookies &amp; Speicher im Browser (§ 25 Abs. 2 Nr. 2 TDDDG)</h2>
          <ul>
            <li><strong>Ohne Anmeldung:</strong> Beim Besuch der Seiten wird <strong>kein Cookie</strong> gesetzt.</li>
            <li><strong>Mit Anmeldung:</strong> Ein technisch notwendiges Sitzungs-Cookie (<code>fnx_session</code>, <code>HttpOnly</code>, <code>SameSite=Lax</code>, über HTTPS <code>Secure</code>) hält dich bis zu 7 Tage angemeldet.</li>
            {services.googleLogin && (
              <li><strong>Anmeldung mit Google:</strong> Während der Weiterleitung zu Google schützt ein zusätzliches Cookie (<code>fnx_oauth_state</code>) den Vorgang. Es wird danach gelöscht, spätestens nach 10 Minuten.</li>
            )}
            <li><strong>Speicher im Browser (<code>localStorage</code>):</strong> Hier liegen deine Einstellungen, zum Beispiel Sprache, Farbschema, Ansicht, bevorzugtes Dateiformat und deine Werte für die Filamentschätzung, sowie Zwischenstände deiner Projekte (<code>fnx-draft:*</code>). Die Zwischenstände werden beim Abmelden gelöscht.</li>
            <li><strong>Vorlagen ohne Konto anpassen:</strong> Deine Änderungen bleiben bis zu 7 Tage nur in deinem Browser (<code>fnx-draft:guest*</code>), damit du weiterarbeiten kannst. Willst du sie nach der Anmeldung als Projekt speichern, merkt sich der Browser das bis zu 24 Stunden. An uns übertragen werden sie erst, wenn du eine Vorschau, einen Download oder das Speichern auslöst.</li>
            <li><strong>Kein Tracking:</strong> Es gibt keine Analyse-, Werbe- oder Social-Media-Tracker und keine extern geladenen Schriften.</li>
          </ul>

          <h2>3. Verarbeitete Daten, Zwecke &amp; Speicherdauer</h2>
          <ul>
            <li><strong>Aufruf der Seiten:</strong> Dein Browser übermittelt technisch bedingt IP-Adresse, aufgerufene Adresse und Browserkennung. Die IP-Adresse nutzen wir, um Vorschauen, Downloads, Anmeldungen und Meldungen zu begrenzen und Missbrauch abzuwehren. Dafür liegt sie höchstens zwei Stunden im Arbeitsspeicher. Nach einer Anmeldung merkt sich der Server dort auch E-Mail- und IP-Adresse zusammen, längstens bis zum nächsten Neustart, damit Fremde dein Konto nicht aussperren können. Der Hosting-Anbieter kann eigene Zugriffsprotokolle führen (Art. 6 Abs. 1 lit. f DSGVO, sicherer Betrieb).</li>
            <li><strong>Konto:</strong> E-Mail-Adresse, Anzeigename, Passwort nur als Prüfwert (scrypt), auf Wunsch Zwei-Faktor-Anmeldung sowie Profilangaben. Gespeichert bis zur Löschung des Kontos (Art. 6 Abs. 1 lit. b DSGVO).</li>
            <li><strong>Sitzungen:</strong> Zeitpunkt und Browserkennung jeder Anmeldung, damit du fremde Zugriffe erkennst. Gelöscht 30 Tage nach Ablauf oder Abmeldung (Art. 6 Abs. 1 lit. f DSGVO).</li>
            {services.googleLogin && (
              <li><strong>Anmeldung mit Google:</strong> Wenn du sie wählst, erhalten wir von Google deine E-Mail-Adresse, deinen Namen und deine Google-Kennung. E-Mail-Adresse und Name werden Teil deines Kontos, ein gekürzter Teil der Kennung steht bei der Sitzung (Art. 6 Abs. 1 lit. b DSGVO).</li>
            )}
            <li><strong>Projekte, Dateien &amp; Gegenstände:</strong> Projekte und Versionen, hochgeladene SVGs, Referenzobjekte („Meine Gegenstände“), Druckprofile, Passproben und Exporte bleiben privat, bis du sie selbst teilst. Gespeichert, bis du sie oder dein Konto löschst. Referenzobjekte, Druckprofile und Einträge im Drucktagebuch werden mit dem Konto gelöscht (Art. 6 Abs. 1 lit. b DSGVO).</li>
            <li><strong>Community:</strong> Beiträge, Kommentare, Kollektionen und Druckfotos sind mit deinem Anzeigenamen öffentlich. Reichst du ein Projekt ein, wird eine Kopie ohne private Notizen, Originalfotos und private Referenz-IDs geprüft. Bestätigst du Rechte an Inhalten, speichern wir Zeitpunkt und Fassung der Bestätigung (Art. 6 Abs. 1 lit. b und f DSGVO).</li>
            <li><strong>Hilfe-Anfragen:</strong> Dein Text und unsere Antworten, gespeichert bis zur Löschung des Kontos (Art. 6 Abs. 1 lit. b DSGVO).</li>
            <li><strong>E-Mails an dich:</strong> Empfänger, Betreff und Versandstatus. Gelöscht nach 30 Tagen (Art. 6 Abs. 1 lit. b DSGVO).</li>
            <li><strong>Rechtsverstoß melden:</strong> Name oder Organisation, E-Mail-Adresse, Rolle, gemeldeter Inhalt und Begründung, dazu ein gekürzter Prüfwert deiner IP-Adresse. Wir brauchen das, um die Meldung zu prüfen und dir zu antworten (Art. 6 Abs. 1 lit. c DSGVO in Verbindung mit Art. 16 DSA, im Übrigen lit. f). Der Prüfwert wird nach 90 Tagen gelöscht, die Meldung drei Jahre nach der Entscheidung.</li>
            <li><strong>Sicherheitsprotokoll:</strong> Schlägt der Inhaltsfilter an, speichern wir einen kurzen Textausschnitt, Zeitpunkt, Konto (falls angemeldet) und einen gekürzten Prüfwert der IP-Adresse. Der Prüfwert wird nach 90 Tagen gelöscht, der Eintrag nach 12 Monaten (Art. 6 Abs. 1 lit. f DSGVO, Abwehr rechtswidriger Inhalte).</li>
            <li><strong>Aktionsprotokoll:</strong> Wichtige Vorgänge in Konten, Moderation und Verwaltung werden festgehalten. Nach einer Kontolöschung bleiben sie ohne Bezug zu dir bestehen (Art. 6 Abs. 1 lit. f DSGVO, Nachvollziehbarkeit).</li>
          </ul>
          <p>
            Für ein Konto brauchst du eine E-Mail-Adresse, alles Weitere ist freiwillig. Vorlagen kannst du ohne Konto anpassen und herunterladen. Abgelaufene Einträge löscht der Server beim Start und danach alle 6 Stunden. Eine automatisierte Entscheidung mit rechtlicher Wirkung oder ein Profiling findet nicht statt.
          </p>

          <h2>4. Eingesetzte Dienstleister &amp; Empfänger</h2>
          <ul>
            <li><strong>Hosting &amp; Datenspeicherung:</strong> {LEGAL_OPERATOR.hostingProvider}</li>
            <li><strong>E-Mails (Bestätigung &amp; Passwort-Reset):</strong> {services.resend ? "Resend, Plus Five Five, Inc., USA" : LEGAL_OPERATOR.mailProvider}</li>
            {services.cloudinary && (
              <li><strong>Profilbilder &amp; Druckfotos:</strong> Cloudinary Ltd. und verbundene Unternehmen. Zeigt eine Seite solche Bilder, lädt dein Browser sie direkt von Cloudinary und übermittelt dabei deine IP-Adresse.</li>
            )}
            {services.googleLogin && (
              <li><strong>Anmeldung mit Google (freiwillig):</strong> Google Ireland Limited, Dublin. Google verarbeitet die Daten dabei in eigener Verantwortung.</li>
            )}
          </ul>
          <p>
            Einige dieser Anbieter haben ihren Sitz außerhalb der EU oder gehören zu Unternehmen in den USA. Daten können deshalb dort verarbeitet werden. Auskunft zu den jeweiligen Schutzmaßnahmen (Art. 44 ff. DSGVO) bekommst du unter der oben genannten E-Mail-Adresse.
          </p>

          <h2>5. Deine Rechte (Art. 15–21 DSGVO)</h2>
          <p>
            Du hast jederzeit das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Beschwerde bei einer Datenschutzaufsichtsbehörde. <strong>Einer Verarbeitung, die sich auf Art. 6 Abs. 1 lit. f DSGVO stützt, kannst du aus Gründen deiner besonderen Situation jederzeit widersprechen (Art. 21 DSGVO).</strong>
          </p>
          <ul>
            <li><strong>Datenexport (Art. 15 / 20 DSGVO):</strong> Im angemeldeten Bereich unter <em>Konto &amp; Sicherheit → DSGVO-Datenexport (JSON)</em> jederzeit selbst abrufbar.</li>
            <li><strong>Projekte und Dateien löschen (Art. 17 DSGVO):</strong> In <em>Mein Studio</em> oder unter <em>Mein Profil → Meine Projekte</em>. Mit dem Projekt verschwinden alle Versionen, erzeugten Druckdateien, Freigaben und Community-Beiträge daraus, dazu Dateien, die kein anderes Projekt benutzt. Das gilt sofort; Sicherungskopien werden nach 7 Tagen entfernt, spätestens beim nächsten Start danach.</li>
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
            {LEGAL_OPERATOR.productName} nutzt freie Software und Schriften. Alle Urheberhinweise und Lizenztexte stehen gesammelt in einer Datei:{" "}
            <a href="/third-party-licenses.txt" target="_blank" rel="noopener">vollständige Lizenztexte öffnen</a>.
          </p>
          <ul>
            <li><strong>DejaVu Fonts ({thirdParty["dejavu-fonts-ttf"]}):</strong> Bitstream Vera / DejaVu Fonts License. Schrift auf den Modellen.</li>
            <li><strong>Weitere Schriften für die Modelle:</strong> Alegreya, Alfa Slab One, Asap, Atkinson Hyperlegible Next, Bangers, Barlow, Barlow Condensed, Bebas Neue, Bitter, Cabin, Caveat, Cormorant Garamond, DM Sans, Exo 2, Fira Sans, Fraunces, Fredoka, Grandstander, Inter, JetBrains Mono, Lato, Lobster, Lora, Montserrat, Nunito, Oswald, Pacifico, Patrick Hand, Playfair Display, Poppins, Press Start 2P, Roboto Mono, Rubik, Saira, Saira Stencil One, Source Serif 4, Space Mono, Spectral, Urbanist, Vollkorn und Work Sans. Alle unter der SIL Open Font License 1.1.</li>
            <li><strong>Symbolbibliothek und Motive der Schlüsselanhänger:</strong> Fluent Emoji High Contrast von Microsoft (MIT License) und Material Icons von Google (Apache License 2.0), für den Druck vereinfacht. Deutsche Namen aus Unicode CLDR (Unicode License).</li>
            <li><strong>Manifold ({thirdParty["manifold-3d"]}):</strong> Apache License 2.0. Berechnet die 3D-Körper.</li>
            <li><strong>three.js ({thirdParty.three}):</strong> MIT License. 3D-Vorschau im Editor.</li>
            <li><strong>opentype.js ({thirdParty["opentype.js"]}):</strong> MIT License. Liest Schriftkonturen.</li>
            <li><strong>qrcode ({thirdParty.qrcode}):</strong> MIT License. Erzeugt QR-Codes.</li>
            <li><strong>jsQR ({thirdParty.jsqr}):</strong> Apache License 2.0. Prüft, ob QR-Codes lesbar sind.</li>
            <li><strong>React ({thirdParty.react}), Fastify ({thirdParty.fastify}), Ajv ({thirdParty.ajv}), fflate ({thirdParty.fflate}):</strong> MIT License.</li>
          </ul>
          <h2>Fremde Systeme &amp; Marken</h2>
          <ul>
            <li><strong>Gridfinity:</strong> Das Rastersystem stammt von Zack Freedman. Die Modelle hier sind eine eigene Umsetzung seiner Maße. Es besteht keine Verbindung zu ihm.</li>
            <li><strong>IKEA Skådis:</strong> {modelNotice("organizer-systems", "Skådis")}</li>
            <li><strong>Klemmbausteine:</strong> Eigenes System im 8-mm-Raster, ohne Verbindung zu anderen Herstellern.</li>
          </ul>
        </Card>
      )}

      {route === "/report-abuse" && <PublicTakedownReportCard />}
    </div>
  );
}
