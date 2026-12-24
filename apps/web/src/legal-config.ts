/**
 * Zentrale Betreiber- und Rechtsangaben für Impressum & Datenschutzerklärung.
 */
export const LEGAL_OPERATOR = {
  productName: "Funkonext Forge",
  operatorName: "Fabian Funk",
  streetAddress: "Am Stadtwald 74",
  postalCodeCity: "42897 Remscheid",
  country: "Deutschland",
  contactEmail: "ffunk.fabian@googlemail.com",
  /** Optional: Telefonnummer fürs Impressum. Leer lassen, wenn keine erscheinen soll. */
  contactPhone: "" as string,
  hostingProvider:
    "Render Services, Inc., San Francisco, USA (Serverregion Frankfurt/EU, AVV & EU-Standardvertragsklauseln), " +
    "Supabase, Inc. (privater Daten- und Dateispeicher, Region EU, AVV & EU-Standardvertragsklauseln) " +
    "sowie optional Cloudflare, Inc. (DNS/SSL-Proxy)",
  mailProvider:
    "Sendinblue GmbH / Brevo, Köpenicker Str. 126, 10179 Berlin, Deutschland (EU-Server, Transaktions-E-Mails, AVV abgeschlossen)",
  lastUpdated: "2026-12-24",
} as const;
