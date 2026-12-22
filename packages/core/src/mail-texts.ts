import type { LocaleCode } from "@funkonext/contracts";

type MailTemplate = "verify_email" | "account_exists" | "reset_password";

interface MailText {
  subject: string;
  /** Steht über dem Link. */
  before: string[];
  after: string[];
}

const DE: Record<MailTemplate, MailText> = {
  verify_email: {
    subject: "E-Mail bestätigen · Funkonext Forge",
    before: ["Willkommen bei Funkonext Forge!", "Bitte bestätige deine E-Mail-Adresse über folgenden Link:"],
    after: [
      "Falls der Link nicht klickbar ist, kopiere ihn in deinen Browser.",
      "Falls du dich nicht registriert hast, klicke den Link bitte nicht an. Du kannst diese E-Mail ignorieren.",
    ],
  },
  account_exists: {
    subject: "Du hast bereits ein Konto · Funkonext Forge",
    before: ["Für diese E-Mail-Adresse gibt es bei Funkonext Forge bereits ein Konto.", "Melde dich hier an oder setze dort dein Passwort zurück:"],
    after: ["Falls du dich nicht registrieren wolltest, kannst du diese E-Mail ignorieren."],
  },
  reset_password: {
    subject: "Passwort zurücksetzen · Funkonext Forge",
    before: ["Passwort zurücksetzen bei Funkonext Forge:"],
    after: ["Falls du diese Anfrage nicht gestellt hast, kannst du diese E-Mail ignorieren."],
  },
};

const EN: Record<MailTemplate, MailText> = {
  verify_email: {
    subject: "Confirm your email · Funkonext Forge",
    before: ["Welcome to Funkonext Forge!", "Please confirm your email address with this link:"],
    after: [
      "If you cannot click the link, copy it into your browser.",
      "If you did not sign up, please do not click the link. You can ignore this email.",
    ],
  },
  account_exists: {
    subject: "You already have an account · Funkonext Forge",
    before: ["There is already a Funkonext Forge account for this email address.", "Sign in here or reset your password there:"],
    after: ["If you did not want to sign up, you can ignore this email."],
  },
  reset_password: {
    subject: "Reset your password · Funkonext Forge",
    before: ["Reset your Funkonext Forge password:"],
    after: ["If you did not request this, you can ignore this email."],
  },
};

/** Englisch, wer die Seite auf Englisch benutzt; alle anderen Sprachen bekommen den deutschen Text. */
export function mailText(template: string, locale: unknown): MailText | null {
  const table = (locale as LocaleCode) === "en" ? EN : DE;
  return Object.hasOwn(table, template) ? table[template as MailTemplate] : null;
}
