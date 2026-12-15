import React from "react";
import { SUPPORTED_LOCALES, type LocaleCode } from "@funkonext/contracts";

const LOCALE_LABELS: Record<LocaleCode, string> = {
  de: "Deutsch",
  en: "English",
  fr: "Français",
  es: "Español",
  nl: "Nederlands",
};

/**
 * Real inline vector flags so Windows/Linux/macOS always render crisp colored country flags
 * (never monochrome "DE"/"GB" text fallbacks).
 */
export function FlagIcon({ locale, size = 18 }: { locale: LocaleCode; size?: number }) {
  const h = Math.round((size * 14) / 20);
  const common = { width: size, height: h, viewBox: "0 0 20 14", "aria-hidden": true as const, style: { borderRadius: 3, flexShrink: 0, display: "block", boxShadow: "0 0 0 1px rgba(15,23,42,0.18)" } };
  if (locale === "de") {
    return (
      <svg {...common}>
        <rect width="20" height="4.67" y="0" fill="#111827" />
        <rect width="20" height="4.67" y="4.67" fill="#dc2626" />
        <rect width="20" height="4.67" y="9.33" fill="#facc15" />
      </svg>
    );
  }
  if (locale === "en") {
    return (
      <svg {...common}>
        <rect width="20" height="14" fill="#1e3a8a" />
        <path d="M0 0 L20 14 M20 0 L0 14" stroke="#ffffff" strokeWidth="2.6" />
        <path d="M0 0 L20 14 M20 0 L0 14" stroke="#dc2626" strokeWidth="1.2" />
        <path d="M10 0 V14 M0 7 H20" stroke="#ffffff" strokeWidth="4" />
        <path d="M10 0 V14 M0 7 H20" stroke="#dc2626" strokeWidth="2.2" />
      </svg>
    );
  }
  if (locale === "fr") {
    return (
      <svg {...common}>
        <rect width="6.67" height="14" x="0" fill="#1d4ed8" />
        <rect width="6.67" height="14" x="6.67" fill="#ffffff" />
        <rect width="6.67" height="14" x="13.33" fill="#dc2626" />
      </svg>
    );
  }
  if (locale === "es") {
    return (
      <svg {...common}>
        <rect width="20" height="3.5" y="0" fill="#dc2626" />
        <rect width="20" height="7" y="3.5" fill="#facc15" />
        <rect width="20" height="3.5" y="10.5" fill="#dc2626" />
        <rect width="2.4" height="3.2" x="4.6" y="5.4" rx="0.5" fill="#b45309" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect width="20" height="4.67" y="0" fill="#dc2626" />
      <rect width="20" height="4.67" y="4.67" fill="#ffffff" />
      <rect width="20" height="4.67" y="9.33" fill="#1d4ed8" />
    </svg>
  );
}

export function SunIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

export function MoonIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}

export function MonitorIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

export function UserIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M20 21a8 8 0 0 0-16 0" />
    </svg>
  );
}

export function LogInIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
      <polyline points="10 17 15 12 10 7" />
      <line x1="15" y1="12" x2="3" y2="12" />
    </svg>
  );
}

export function LogOutIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

export function ShieldIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

export function LockIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

export function GoogleIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.86-3c-1.08.72-2.45 1.16-3.42 1.16-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    </svg>
  );
}

export function LanguageMenu({ locale, onChange }: { locale: LocaleCode; onChange: (next: LocaleCode) => void }) {
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="fnx-lang-wrap" ref={wrapRef}>
      <button
        type="button"
        className="fnx-lang-trigger"
        data-lang-trigger="true"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Sprache: ${LOCALE_LABELS[locale]}`}
        onClick={() => setOpen((o) => !o)}
      >
        <FlagIcon locale={locale} size={18} />
        <span>{locale.toUpperCase()}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div className="fnx-lang-menu" role="menu" aria-label="Sprache wählen">
          {SUPPORTED_LOCALES.map((loc) => (
            <button
              key={loc}
              type="button"
              role="menuitemradio"
              aria-checked={loc === locale}
              data-lang-option={loc}
              className={`fnx-lang-item${loc === locale ? " is-active" : ""}`}
              onClick={() => {
                onChange(loc);
                setOpen(false);
              }}
            >
              <FlagIcon locale={loc} size={18} />
              <span>{LOCALE_LABELS[loc]}</span>
              <span style={{ marginLeft: "auto", fontSize: 11, opacity: 0.7 }}>{loc.toUpperCase()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
