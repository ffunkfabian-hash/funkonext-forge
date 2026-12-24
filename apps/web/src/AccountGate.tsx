import React from "react";
import { Button, Dialog } from "@funkonext/ui/primitives";

/** Opens the way to an account. `returnTo` is where signing in leads back to, by default this page. */
export type AskForAccount = (returnTo?: string) => void;

/** Everything stays visible, but a click asks for an account instead of changing something. */
export function ViewOnly({ locked, onAsk, children }: { locked: boolean; onAsk: () => void; children: React.ReactNode }) {
  if (!locked) return <>{children}</>;
  return (
    <div className="fnx-view-only" onClick={onAsk}>
      <div inert>{children}</div>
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
  return (
    <Dialog onClose={onClose} labelledBy="fnx-account-gate-title">
      <h2 id="fnx-account-gate-title" style={{ marginTop: 0, fontSize: 20 }}>
        {accountState === null ? "Dafür brauchst du ein Konto" : pending ? "Bestätige zuerst deine E-Mail-Adresse" : "Dein Konto ist gerade gesperrt"}
      </h2>
      <p>
        {accountState === null
          ? "Ansehen kannst du alles auch so. Zum Anpassen, Speichern und Herunterladen registrierst du dich kostenlos oder meldest dich an. Danach geht es hier weiter."
          : pending
            ? "Den Link dazu haben wir dir per E-Mail geschickt. Danach kannst du anpassen, speichern und herunterladen."
            : "Ansehen kannst du weiter alles. Warum das Konto gesperrt ist, erfährst du über die Hilfe."}
      </p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
        <Button onClick={onClose}>Weiter ansehen</Button>
        {accountState === null ? (
          <>
            <Button onClick={() => onNavigate("/auth/login")}>Anmelden</Button>
            <Button variant="primary" data-autofocus onClick={() => onNavigate("/auth/register")}>Kostenlos registrieren</Button>
          </>
        ) : (
          <Button variant="primary" data-autofocus onClick={() => onNavigate(pending ? "/app" : "/app/support")}>
            {pending ? "Zur Bestätigung" : "Zur Hilfe"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
