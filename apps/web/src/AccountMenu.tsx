import React from "react";
import { AppLink } from "./member-parts.js";
import { LogOutIcon, SettingsIcon, UserIcon } from "./Icons.js";

interface AccountUser {
  displayName?: string;
  email?: string;
  avatarUrl?: string | null;
  role?: string;
}

const initials = (user: AccountUser) =>
  (user.displayName || user.email || "?")
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** Picture and name in the top right corner. Opens the way to the profile, the settings and the sign-out. */
export function AccountMenu({ user, route, onNavigate, onLogout }: { user: AccountUser; route: string; onNavigate: (path: string) => void; onLogout: () => void }) {
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => setOpen(false), [route]);
  React.useEffect(() => {
    if (!open) return;
    const onOutside = (e: Event) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("focusin", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("focusin", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const go = (path: string) => {
    setOpen(false);
    onNavigate(path);
  };
  const role = user.role === "admin" ? "Administrator" : user.role === "moderator" ? "Moderator" : "Mitglied";

  return (
    <div className="fnx-lang-wrap" ref={wrapRef}>
      <button
        type="button"
        ref={triggerRef}
        className="fnx-profile-pill"
        data-account-trigger="true"
        aria-expanded={open}
        aria-controls="fnx-account-menu"
        aria-label="Mein Konto"
        title="Mein Konto"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="fnx-avatar" translate="no" aria-hidden="true">
          {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials(user)}
        </span>
        <span className="fnx-profile-name" translate="no" aria-hidden="true">{user.displayName}</span>
      </button>
      {open && (
        <div id="fnx-account-menu" className="fnx-lang-menu fnx-account-menu">
          <div className="fnx-account-head">
            <strong translate="no">{user.displayName}</strong>
            <span>{role}</span>
          </div>
          <AppLink to="/app/profile" onNavigate={go} className="fnx-lang-item" aria-current={route === "/app/profile" ? "page" : undefined}>
            <UserIcon size={17} />
            <span>Mein Profil</span>
          </AppLink>
          <AppLink to="/app/settings" onNavigate={go} className="fnx-lang-item" aria-current={route === "/app/settings" ? "page" : undefined}>
            <SettingsIcon />
            <span>Einstellungen</span>
          </AppLink>
          <button type="button" className="fnx-lang-item" onClick={() => { setOpen(false); onLogout(); }}>
            <LogOutIcon />
            <span>Abmelden</span>
          </button>
        </div>
      )}
    </div>
  );
}
