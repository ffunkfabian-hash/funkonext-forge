import React from "react";
import { Button, Dialog } from "@funkonext/ui/primitives";

/** Opens the way to an account. `returnTo` is where signing in leads back to, by default this page. */
export type AskForAccount = (returnTo?: string) => void;

/** Whether settings are only shown. Drawings of the model are missing then, visitors do not receive its outlines. */
export const LockedContext = React.createContext(false);

/** Everything stays visible, but a click asks for an account instead of changing something. */
export function ViewOnly({ locked, onAsk, children }: { locked: boolean; onAsk: () => void; children: React.ReactNode }) {
  if (!locked) return <>{children}</>;
  return (
    <div
      className="fnx-view-only"
      onClick={(e) => {
        // Sections still open and links still lead on
        if (!(e.target as Element).closest("summary, a[href]")) onAsk();
      }}
    >
      <LockedContext.Provider value={true}><fieldset disabled>{children}</fieldset></LockedContext.Provider>
    </div>
  );
}

/** Asks visitors to sign up or sign in. Members whose account is not usable yet are sent to where that is explained. */
export function AccountDialog({
  accountState,
  onClose,
  onNavigate,
}: {
  /** Null for visitors without an account. */
  accountState: string | null;
  onClose: () => void;
  onNavigate: (path: string) => void;
}) {
  const pending = accountState === "pending_verification";
  const leaving = accountState === "deletion_pending";
  return (
    <Dialog onClose={onClose} labelledBy="fnx-account-gate-title">
      <h2 id="fnx-account-gate-title" style={{ marginTop: 0, fontSize: 20 }}>
        {accountState === null ? "Dafür brauchst du ein Konto" : pending ? "Bestätige zuerst deine E-Mail-Adresse" : leaving ? "Dein Konto ist zur Löschung vorgemerkt" : "Dein Konto ist gerade gesperrt"}
      </h2>
      <p>
        {accountState === null
          ? "Ansehen kannst du alles auch so. Zum Anpassen, Speichern und Herunterladen registrierst du dich kostenlos oder meldest dich an. Danach geht es hier weiter."
          : pending
            ? "Den Link dazu haben wir dir per E-Mail geschickt. Danach kannst du anpassen, speichern und herunterladen."
            : leaving
              ? "Ansehen kannst du weiter alles. Willst du das Konto behalten, brich die Löschung oben auf dieser Seite ab."
              : "Ansehen kannst du weiter alles. Warum das Konto gesperrt ist, erfährst du über die Hilfe."}
      </p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
        <Button onClick={onClose}>Weiter ansehen</Button>
        {accountState === null ? (
          <>
            <Button onClick={() => onNavigate("/auth/login")}>Anmelden</Button>
            <Button variant="primary" data-autofocus onClick={() => onNavigate("/auth/register")}>Kostenlos registrieren</Button>
          </>
        ) : leaving ? null : (
          <Button variant="primary" data-autofocus onClick={() => onNavigate(pending ? "/app" : "/app/support")}>
            {pending ? "Zur Bestätigung" : "Zur Hilfe"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
