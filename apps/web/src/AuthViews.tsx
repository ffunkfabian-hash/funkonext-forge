import React from "react";
import { Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { textLocale, translate, type LocaleCode } from "@funkonext/contracts";
import { apiRequest } from "./api.js";
import { GoogleIcon } from "./Icons.js";

const MAIL_FAILED = "Die E-Mail konnte gerade nicht verschickt werden. Bitte versuche es später noch einmal.";
/** Deliberately the same for unknown addresses, so that nobody can find out who has an account. */
const mailOnItsWay = (validFor: string) =>
  `Wenn es zu dieser Adresse ein passendes Konto gibt, ist eine E-Mail mit einem Link unterwegs. Er gilt ${validFor}. Schau auch im Spam-Ordner nach.`;

/** Sends the confirmation mail again. Without a known address it asks for one. */
function ResendVerification({ email: knownEmail, onNavigate }: { email?: string; onNavigate: (path: string) => void }) {
  const [email, setEmail] = React.useState(knownEmail ?? "");
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState("");
  const [devToken, setDevToken] = React.useState("");

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus("");
    try {
      const res = await apiRequest("/auth/resend-verification", { method: "POST", body: JSON.stringify({ email: knownEmail ?? email }) });
      setDevToken(res.devVerificationToken ?? "");
      setStatus(res.ok ? mailOnItsWay("24 Stunden") : MAIL_FAILED);
    } catch (err: any) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={send} style={{ display: "grid", gap: 10, justifyItems: "start" }}>
      {knownEmail === undefined && (
        <ParameterField id="resend-email" label="E-Mail-Adresse deines Kontos">
          <input id="resend-email" type="email" className="fnx-input" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </ParameterField>
      )}
      <Button type="submit" disabled={busy}>{busy ? "Wird verschickt …" : "Bestätigungs-E-Mail erneut senden"}</Button>
      {status && <p role="status" style={{ margin: 0 }}>{status}</p>}
      {devToken && (
        <Button size="sm" onClick={() => onNavigate(`/auth/verify?token=${encodeURIComponent(devToken)}`)}>Link öffnen (nur Entwicklungsmodus)</Button>
      )}
    </form>
  );
}

/** Signed in, but the address is not confirmed yet. */
export function PendingVerificationCard({
  email,
  locale,
  onRefresh,
  onLogout,
  onNavigate,
}: {
  email: string;
  locale: LocaleCode;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
  onNavigate: (path: string) => void;
}) {
  return (
    <Card style={{ display: "grid", gap: 12 }}>
      <h1 style={{ margin: 0 }}>E-Mail-Bestätigung ausstehend</h1>
      <p style={{ margin: 0 }}>{translate(locale, "auth.verify.pending")}</p>
      <p style={{ margin: 0 }}>Der Link geht an <strong>{email}</strong>.</p>
      <ResendVerification email={email} onNavigate={onNavigate} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant="primary" onClick={() => void onRefresh()}>Ich habe die Adresse bestätigt</Button>
        <Button onClick={onLogout}>Abmelden</Button>
      </div>
    </Card>
  );
}

function ForgotPassword({ email, onEmailChange, onBack, onNavigate }: {
  email: string;
  onEmailChange: (email: string) => void;
  onBack: () => void;
  onNavigate: (path: string) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState("");
  const [devToken, setDevToken] = React.useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus("");
    try {
      const res = await apiRequest("/auth/password/reset-request", { method: "POST", body: JSON.stringify({ email }) });
      setDevToken(res.devResetToken ?? "");
      setStatus(res.ok ? mailOnItsWay("eine Stunde") : MAIL_FAILED);
    } catch (err: any) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="fnx-auth-card">
      <div style={{ maxWidth: 460, margin: "0 auto", display: "grid", gap: 14 }}>
        <h1 style={{ margin: 0 }}>Passwort vergessen</h1>
        <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>Wir schicken dir einen Link, mit dem du ein neues Passwort festlegst.</p>
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <ParameterField id="forgot-email" label="E-Mail-Adresse">
            <input id="forgot-email" type="email" className="fnx-input" required autoFocus autoComplete="email" value={email} onChange={(e) => onEmailChange(e.target.value)} />
          </ParameterField>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Wird verschickt …" : "Link anfordern"}</Button>
        </form>
        {status && <p role="status" style={{ margin: 0 }}>{status}</p>}
        {devToken && (
          <Button size="sm" onClick={() => onNavigate(`/auth/reset?token=${encodeURIComponent(devToken)}`)}>Link öffnen (nur Entwicklungsmodus)</Button>
        )}
        <div>
          <Button size="sm" onClick={onBack}>← Zur Anmeldung</Button>
        </div>
      </div>
    </Card>
  );
}

export function AuthForm({
  mode,
  returnTo,
  onNavigate,
  onSuccess,
}: {
  mode: "login" | "register";
  returnTo: string | null;
  onNavigate: (path: string) => void;
  onSuccess: (returnTo: string | null) => Promise<void>;
}) {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [acceptedPrivacy, setAcceptedPrivacy] = React.useState(false);
  const [totpCode, setTotpCode] = React.useState("");
  const [verifyToken, setVerifyToken] = React.useState("");
  const [registered, setRegistered] = React.useState(false);
  const [forgot, setForgot] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState(() => {
    const oauthErr = new URLSearchParams(window.location.search).get("oauthError");
    if (!oauthErr) return "";
    const map: Record<string, string> = {
      google_not_configured: "Die Anmeldung mit Google ist zurzeit nicht verfügbar. Bitte melde dich mit E-Mail und Passwort an.",
      google_cancelled: "Google-Anmeldung wurde abgebrochen.",
      invalid_state: "Sicherheitsprüfung der Google-Anmeldung abgelaufen. Bitte erneut versuchen.",
      email_unverified: "Deine Google-E-Mail-Adresse ist bei Google nicht verifiziert.",
    };
    return map[oauthErr] || "Google-Anmeldung fehlgeschlagen. Bitte erneut versuchen oder per E-Mail anmelden.";
  });
  const [googleEnabled, setGoogleEnabled] = React.useState(false);

  React.useEffect(() => {
    apiRequest("/auth/providers")
      .then((r) => setGoogleEnabled(Boolean(r.googleEnabled)))
      .catch(() => {});
  }, []);

  /** Between signing in and registering only the address stays. */
  const switchTo = (path: string) => {
    setStatus("");
    setVerifyToken("");
    setRegistered(false);
    onNavigate(path);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("");
    if (mode === "register" && !acceptedPrivacy) {
      setStatus("Bitte bestätige zuerst die Kenntnisnahme von Datenschutzerklärung und Nutzungsbedingungen.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "register") {
        const res = await apiRequest("/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, displayName, locale: textLocale().slice(0, 2) }),
        });
        setRegistered(true);
        if (res.devVerificationToken) {
          setVerifyToken(res.devVerificationToken);
          setStatus("Konto erstellt! Bestätige jetzt deine E-Mail-Adresse (Dev-Token automatisch eingefügt).");
        } else if (res.mailDeliveryStatus === "failed") {
          setStatus("Dein Konto ist angelegt, aber die Bestätigungs-E-Mail konnte nicht verschickt werden. Bitte fordere sie später noch einmal an.");
        } else {
          setStatus("Konto erstellt! Bitte bestätige den Link in deinem E-Mail-Postfach.");
        }
      } else {
        const res = await apiRequest("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password, totpCode: totpCode || undefined, returnTo }),
        });
        await onSuccess(res.returnTo || returnTo);
      }
    } catch (err: any) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmVerify = async () => {
    setBusy(true);
    try {
      await apiRequest("/auth/verify-email", { method: "POST", body: JSON.stringify({ token: verifyToken }) });
      const res = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, returnTo }),
      });
      await onSuccess(res.returnTo || returnTo);
    } catch (err: any) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (forgot && mode === "login") {
    return <ForgotPassword email={email} onEmailChange={setEmail} onBack={() => setForgot(false)} onNavigate={onNavigate} />;
  }

  return (
    <Card className="fnx-auth-card">
      <div style={{ maxWidth: 460, margin: "0 auto", display: "grid", gap: 14 }}>
        <h1 style={{ margin: 0 }}>{mode === "login" ? "Anmelden" : "Kostenlos registrieren"}</h1>

        {googleEnabled && (
          <>
            <a
              className="fnx-google-btn"
              href={`/api/v1/auth/google?${new URLSearchParams({ locale: textLocale().slice(0, 2), ...(returnTo ? { returnTo } : {}) })}`}
            >
              <GoogleIcon />
              <span>{mode === "login" ? "Mit Google anmelden" : "Mit Google registrieren"}</span>
            </a>
            <div className="fnx-divider">oder mit E-Mail &amp; Passwort</div>
          </>
        )}

        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          {mode === "register" && (
            <ParameterField id="auth-name" label="Anzeigename">
              <input id="auth-name" className="fnx-input" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </ParameterField>
          )}
          <ParameterField id="auth-email" label="E-Mail-Adresse">
            <input id="auth-email" type="email" className="fnx-input" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </ParameterField>
          <ParameterField id="auth-pass" label="Passwort (mind. 10 Zeichen)">
            <input id="auth-pass" type="password" className="fnx-input" required minLength={10} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
          </ParameterField>
          {mode === "login" && (
            <div>
              <button type="button" className="fnx-link-btn" onClick={() => { setStatus(""); setForgot(true); }}>Passwort vergessen?</button>
            </div>
          )}
          {mode === "login" && (
            <ParameterField id="auth-totp" label="Code aus der Authenticator-App (nur falls eingerichtet)">
              <input id="auth-totp" className="fnx-input fnx-tabular" inputMode="numeric" autoComplete="one-time-code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="6-stellig" />
            </ParameterField>
          )}
          {mode === "register" && (
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, color: "var(--fnx-text-muted)" }}>
              <input
                id="auth-privacy"
                type="checkbox"
                checked={acceptedPrivacy}
                onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>
                Ich habe die{" "}
                <a href="/privacy" onClick={(e) => { e.preventDefault(); onNavigate("/privacy"); }}>Datenschutzerklärung</a>{" "}
                und{" "}
                <a href="/terms" onClick={(e) => { e.preventDefault(); onNavigate("/terms"); }}>Nutzungsbedingungen</a>{" "}
                zur Kenntnis genommen (kein Tracking; nach Login wird ein technisch notwendiges Sitzungs-Cookie gesetzt).
              </span>
            </label>
          )}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Einen Moment …" : mode === "login" ? "Anmelden" : "Konto erstellen"}
          </Button>
        </form>
        {verifyToken && (
          <div style={{ display: "grid", gap: 8, padding: 12, borderRadius: 10, background: "var(--fnx-surface-muted)" }}>
            <ParameterField id="auth-vtok" label="E-Mail-Bestätigungstoken">
              <input id="auth-vtok" className="fnx-input" value={verifyToken} onChange={(e) => setVerifyToken(e.target.value)} />
            </ParameterField>
            <Button variant="primary" disabled={busy} onClick={confirmVerify}>E-Mail bestätigen &amp; direkt anmelden</Button>
          </div>
        )}
        {status && <p role="status" style={{ margin: 0 }}>{status}</p>}
        {mode === "register" && registered && !verifyToken && <ResendVerification email={email} onNavigate={onNavigate} />}
        <p style={{ margin: 0, fontSize: 14 }}>
          {mode === "login" ? "Noch kein Konto? " : "Schon ein Konto? "}
          <button type="button" className="fnx-link-btn" onClick={() => switchTo(mode === "login" ? "/auth/register" : "/auth/login")}>
            {mode === "login" ? "Kostenlos registrieren" : "Anmelden"}
          </button>
        </p>
      </div>
    </Card>
  );
}

export function EmailVerifyLinkView({ isMember, onContinue, onNavigate, onVerified }: {
  isMember: boolean;
  onContinue: () => void;
  onNavigate: (p: string) => void;
  onVerified: () => Promise<void>;
}) {
  const [state, setState] = React.useState<"loading" | "ok" | "error">("loading");
  const [msg, setMsg] = React.useState("E-Mail-Adresse wird bestätigt …");

  React.useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token") || "";
    if (!token) {
      setState("error");
      setMsg("In diesem Link fehlt der Bestätigungscode. Öffne den Link direkt aus der E-Mail oder fordere einen neuen an.");
      return;
    }
    apiRequest("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) })
      .then(() => {
        setState("ok");
        setMsg("E-Mail-Adresse erfolgreich bestätigt! Du kannst dich jetzt anmelden.");
        // Whoever is already signed in here can go on at once
        void onVerified();
      })
      .catch((err: any) => {
        setState("error");
        setMsg(err.message || "Bestätigung fehlgeschlagen oder Link abgelaufen.");
      });
  }, []);

  return (
    <Card>
      <div style={{ maxWidth: 480, margin: "0 auto", display: "grid", gap: 12 }}>
        <h1 style={{ margin: 0 }}>E-Mail-Bestätigung</h1>
        <p role="status">{msg}</p>
        <div style={{ display: "flex", gap: 8 }}>
          {isMember && state === "ok" ? (
            <Button variant="primary" onClick={onContinue}>Weiter</Button>
          ) : (
            <Button variant="primary" onClick={() => onNavigate("/auth/login")}>Zur Anmeldung</Button>
          )}
          {state === "error" && <Button onClick={() => onNavigate("/auth/register")}>Zur Registrierung</Button>}
        </div>
        {state === "error" && <ResendVerification onNavigate={onNavigate} />}
      </div>
    </Card>
  );
}

export function PasswordResetLinkView({ onNavigate }: { onNavigate: (p: string) => void }) {
  const token = new URLSearchParams(window.location.search).get("token") || "";
  const [newPassword, setNewPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [msg, setMsg] = React.useState(
    token ? "" : "In diesem Link fehlt der Code. Öffne den Link direkt aus der E-Mail oder fordere über „Passwort vergessen?“ einen neuen an."
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      await apiRequest("/auth/password/reset-confirm", {
        method: "POST",
        body: JSON.stringify({ token, newPassword }),
      });
      setDone(true);
      setMsg("Passwort wurde erfolgreich geändert. Du kannst dich jetzt anmelden.");
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ maxWidth: 460, margin: "0 auto", display: "grid", gap: 12 }}>
        <h1 style={{ margin: 0 }}>Neues Passwort festlegen</h1>
        {token && !done && (
          <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
            <ParameterField id="reset-pass" label="Neues Passwort (mind. 10 Zeichen)">
              <input id="reset-pass" type="password" className="fnx-input" required minLength={10} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </ParameterField>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? "Wird gespeichert …" : "Passwort speichern"}</Button>
          </form>
        )}
        {msg && <p role="status">{msg}</p>}
        <Button size="sm" variant={done ? "primary" : "default"} onClick={() => onNavigate("/auth/login")}>Zur Anmeldung</Button>
      </div>
    </Card>
  );
}
