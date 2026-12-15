import React from "react";
import {
  SUPPORTED_LOCALES,
  translate,
  type Capability,
  type LocaleCode,
  type ThemeMode,
} from "@funkonext/contracts";
import { Badge, Button, Card, DataTable, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest, clearUserLocalRecovery, setCsrfToken } from "./api.js";

// Code-splitting: public pages NEVER download Three.js or studio/team workspace chunks (Section 15 & 24)
const StudioProjectView = React.lazy(() =>
  import("./StudioProjectView.js").then((m) => ({ default: m.StudioProjectView }))
);
const LabelsCreateView = React.lazy(() =>
  import("./LabelsStudioView.js").then((m) => ({ default: m.LabelsCreateView }))
);
const SparePartsCreateView = React.lazy(() =>
  import("./SparePartsStudioView.js").then((m) => ({ default: m.SparePartsCreateView }))
);
const MemberObjectsView = React.lazy(() =>
  import("./MemberSections.js").then((m) => ({ default: m.MemberObjectsView }))
);
const MemberCommunityView = React.lazy(() =>
  import("./MemberSections.js").then((m) => ({ default: m.MemberCommunityView }))
);
const MemberSettingsView = React.lazy(() =>
  import("./MemberSections.js").then((m) => ({ default: m.MemberSettingsView }))
);
const ModerationWorkspace = React.lazy(() =>
  import("./TeamWorkspaces.js").then((m) => ({ default: m.ModerationWorkspace }))
);
const AdminWorkspace = React.lazy(() =>
  import("./TeamWorkspaces.js").then((m) => ({ default: m.AdminWorkspace }))
);
const LegalPageView = React.lazy(() =>
  import("./LegalPages.js").then((m) => ({ default: m.LegalPageView }))
);

function applyTheme(mode: ThemeMode) {
  localStorage.setItem("fnx-theme", mode);
  const dark = mode === "dark" || (mode === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function App() {
  const [route, setRoute] = React.useState(() => window.location.pathname);
  const [locale, setLocale] = React.useState<LocaleCode>(() => {
    const saved = localStorage.getItem("fnx-locale") as LocaleCode | null;
    return saved && SUPPORTED_LOCALES.includes(saved) ? saved : "de";
  });
  const [theme, setTheme] = React.useState<ThemeMode>(() => (localStorage.getItem("fnx-theme") as ThemeMode) || "system");
  const [auth, setAuth] = React.useState<{ authenticated: boolean; user?: any; capabilities: Capability[] }>({
    authenticated: false,
    capabilities: ["public.browse"],
  });
  const [publicCollections, setPublicCollections] = React.useState<any[]>([]);
  const [faqItems, setFaqItems] = React.useState<any[]>([]);
  const [projects, setProjects] = React.useState<any[]>([]);
  const [returnTo, setReturnTo] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState("");

  const t = (key: string) => translate(locale, key);

  const navigate = React.useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    setRoute(nextPath);
    setNotice("");
  }, []);

  React.useEffect(() => {
    const onPop = () => setRoute(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const refreshAuth = React.useCallback(async () => {
    try {
      const me = await apiRequest("/auth/me");
      setCsrfToken(me.csrfToken);
      setAuth({ authenticated: Boolean(me.authenticated), user: me.user, capabilities: me.capabilities || ["public.browse"] });
    } catch {
      setAuth({ authenticated: false, capabilities: ["public.browse"] });
    }
  }, []);

  React.useEffect(() => {
    refreshAuth();
    apiRequest("/public/collections").then((r) => setPublicCollections(r.items || [])).catch(() => {});
  }, [refreshAuth]);

  React.useEffect(() => {
    localStorage.setItem("fnx-locale", locale);
    document.documentElement.lang = locale;
    apiRequest(`/public/faq?locale=${locale}`).then((r) => setFaqItems(r.items || [])).catch(() => {});
  }, [locale]);

  React.useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  React.useEffect(() => {
    if (auth.authenticated && auth.user?.accountState === "active" && route.startsWith("/app")) {
      apiRequest("/projects").then((r) => setProjects(r.items || [])).catch(() => {});
    }
  }, [auth, route]);

  const handleLogout = async () => {
    await apiRequest("/auth/logout", { method: "POST" }).catch(() => {});
    setCsrfToken("");
    clearUserLocalRecovery();
    await refreshAuth();
    navigate("/");
  };

  const canMod = auth.capabilities.includes("moderation.access");
  const canAdmin = auth.capabilities.includes("admin.access");
  const isMember = auth.authenticated && auth.user?.accountState === "active";

  // Guest guard on protected routes (F03)
  const isProtectedRoute = route.startsWith("/app") || route.startsWith("/moderation") || route.startsWith("/admin");

  return (
    <>
      <a className="fnx-skip-link" href="#fnx-main">Zum Hauptinhalt springen</a>

      <header className="fnx-header">
        <a className="fnx-brand" href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>
          <span className="fnx-brand-mark" aria-hidden="true">F</span>
          <span>{t("brand.name")}</span>
        </a>

        {/* Strict Guest Navigation: ONLY Home, Collections, FAQ (Section 15, F02) */}
        <nav className="fnx-nav" aria-label="Hauptnavigation">
          <a className="fnx-nav-link" href="/" aria-current={route === "/" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/"); }}>
            {t("nav.home")}
          </a>
          <a className="fnx-nav-link" href="/collections" aria-current={route.startsWith("/collections") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/collections"); }}>
            {t("nav.collections")}
          </a>
          <a className="fnx-nav-link" href="/faq" aria-current={route === "/faq" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/faq"); }}>
            {t("nav.faq")}
          </a>
          {isMember && (
            <>
              <a className="fnx-nav-link" href="/app" aria-current={route === "/app" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app"); }}>
                {t("nav.app")}
              </a>
              <a className="fnx-nav-link" href="/app/create/labels" aria-current={route === "/app/create/labels" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/labels"); }}>
                {t("nav.createLabels")}
              </a>
              <a className="fnx-nav-link" href="/app/create/spare-parts" aria-current={route === "/app/create/spare-parts" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/create/spare-parts"); }}>
                {t("nav.createSpareParts")}
              </a>
              <a className="fnx-nav-link" href="/app/objects" aria-current={route === "/app/objects" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/objects"); }}>
                {t("nav.objects")}
              </a>
              <a className="fnx-nav-link" href="/app/community" aria-current={route === "/app/community" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/community"); }}>
                {t("nav.community")}
              </a>
              <a className="fnx-nav-link" href="/app/settings" aria-current={route === "/app/settings" ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/app/settings"); }}>
                {t("nav.settings")}
              </a>
            </>
          )}
          {canMod && (
            <a className="fnx-nav-link" href="/moderation" aria-current={route.startsWith("/moderation") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/moderation"); }}>
              {t("nav.moderation")}
            </a>
          )}
          {canAdmin && (
            <a className="fnx-nav-link" href="/admin" aria-current={route.startsWith("/admin") ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/admin"); }}>
              {t("nav.admin")}
            </a>
          )}
        </nav>

        <div className="fnx-header-actions">
          <label aria-label="Sprache wählen">
            <select className="fnx-select" style={{ minHeight: 40, width: "auto" }} value={locale} onChange={(e) => setLocale(e.target.value as LocaleCode)}>
              {SUPPORTED_LOCALES.map((loc) => (
                <option key={loc} value={loc}>{loc.toUpperCase()}</option>
              ))}
            </select>
          </label>

          <div role="group" aria-label="Darstellung" style={{ display: "inline-flex", gap: 4 }}>
            {(["system", "light", "dark"] as ThemeMode[]).map((m) => (
              <Button key={m} size="sm" aria-pressed={theme === m} onClick={() => setTheme(m)}>
                {t(`theme.${m}`)}
              </Button>
            ))}
          </div>

          {auth.authenticated ? (
            <Button size="sm" onClick={handleLogout}>{t("nav.logout")} ({auth.user?.displayName})</Button>
          ) : (
            <>
              <Button size="sm" onClick={() => navigate("/auth/login")}>{t("nav.login")}</Button>
              <Button size="sm" variant="primary" onClick={() => navigate("/auth/register")}>{t("nav.register")}</Button>
            </>
          )}
        </div>
      </header>

      <main id="fnx-main" className={route.startsWith("/app/projects/") ? "fnx-main fnx-main--fluid" : "fnx-main"}>
        {notice && <Card>{notice}</Card>}

        {/* HOME */}
        {route === "/" && (
          <div style={{ display: "grid", gap: 24 }}>
            <Card>
              <Badge tone="ok">{t("home.free.badge")}</Badge>
              <h1 style={{ fontSize: "clamp(28px, 4vw, 44px)", margin: "12px 0" }}>{t("home.hero.title")}</h1>
              <p style={{ maxWidth: "65ch", color: "var(--fnx-text-muted)", fontSize: 17 }}>{t("home.hero.subtitle")}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 20 }}>
                {isMember ? (
                  <Button variant="primary" onClick={() => navigate("/app")}>Zum persönlichen Studio</Button>
                ) : (
                  <Button variant="primary" onClick={() => navigate("/auth/register")}>{t("home.hero.ctaPrimary")}</Button>
                )}
                <Button onClick={() => navigate("/collections")}>{t("home.hero.ctaSecondary")}</Button>
              </div>
            </Card>

            <section aria-label="Öffentliche Beispiel-Kollektionen">
              <h2>Ausgewählte öffentliche Vorschauen</h2>
              <div className="fnx-grid fnx-grid-3">
                {publicCollections.map((c) => (
                  <Card key={c.slug}>
                    <div className="fnx-preview-box" dangerouslySetInnerHTML={{ __html: c.previewSvg }} />
                    <h3 style={{ margin: "12px 0 6px" }}>{c.title}</h3>
                    <p style={{ margin: "0 0 10px", color: "var(--fnx-text-muted)", fontSize: 14 }}>{c.summary}</p>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <Badge>{c.approximateDimensionsMm}</Badge>
                      <Button size="sm" onClick={() => navigate(`/collections/${c.slug}`)}>Details</Button>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* PUBLIC COLLECTIONS LIST */}
        {route === "/collections" && (
          <div style={{ display: "grid", gap: 16 }}>
            <h1>{t("collections.title")}</h1>
            <p style={{ color: "var(--fnx-text-muted)", marginTop: 0 }}>{t("collections.subtitle")}</p>
            <div className="fnx-grid fnx-grid-3">
              {publicCollections.map((c) => (
                <Card key={c.slug}>
                  <div className="fnx-preview-box" dangerouslySetInnerHTML={{ __html: c.previewSvg }} />
                  <h3 style={{ margin: "12px 0 6px" }}>{c.title}</h3>
                  <p style={{ fontSize: 14, color: "var(--fnx-text-muted)" }}>{c.summary}</p>
                  <Button variant="primary" onClick={() => navigate(`/collections/${c.slug}`)}>Vorschau öffnen</Button>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* PUBLIC COLLECTION DETAIL (NO editor, NO meshes, NO download for guests — F02 & F04) */}
        {route.startsWith("/collections/") && (
          (() => {
            const slug = route.replace("/collections/", "");
            const item = publicCollections.find((c) => c.slug === slug);
            if (!item) return <Card>Vorlage nicht gefunden. <Button onClick={() => navigate("/collections")}>{t("collections.back")}</Button></Card>;
            return (
              <Card>
                <Button size="sm" onClick={() => navigate("/collections")}>← {t("collections.back")}</Button>
                <div className="fnx-grid fnx-grid-2" style={{ marginTop: 16, alignItems: "center" }}>
                  <div className="fnx-preview-box" style={{ minHeight: 260 }} dangerouslySetInnerHTML={{ __html: item.previewSvg }} />
                  <div style={{ display: "grid", gap: 12 }}>
                    <Badge>{item.category}</Badge>
                    <h1 style={{ margin: 0 }}>{item.title}</h1>
                    <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>{item.summary}</p>
                    <div><strong>Einsatzbereich:</strong> {item.useCase}</div>
                    <div><strong>Ungefähre Maße:</strong> <span className="fnx-tabular">{item.approximateDimensionsMm}</span></div>
                    <div><strong>Lizenz:</strong> {item.license}</div>
                    <p style={{ fontSize: 13, color: "var(--fnx-text-muted)" }}>{t("collections.publicNotice")}</p>
                    <div>
                      <Button
                        variant="primary"
                        onClick={async () => {
                          if (!isMember) {
                            setReturnTo(`/collections/${slug}`);
                            navigate("/auth/register");
                            return;
                          }
                          const created = await apiRequest(`/projects/from-public/${encodeURIComponent(slug)}`, { method: "POST" });
                          navigate(`/app/projects/${created.projectId}`);
                        }}
                      >
                        {t("collections.customize")} →
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })()
        )}

        {/* FAQ */}
        {route === "/faq" && (
          <div style={{ display: "grid", gap: 12, maxWidth: 820 }}>
            <h1>{t("faq.title")}</h1>
            {faqItems.map((item) => (
              <details key={item.id} className="fnx-card" open>
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>{item.question}</summary>
                <p style={{ marginBottom: 0, color: "var(--fnx-text-muted)" }}>{item.answer}</p>
              </details>
            ))}
          </div>
        )}

        {/* EMAIL VERIFICATION & PASSWORD RESET LINKS FROM PRODUCTION EMAILS */}
        {route === "/auth/verify" && <EmailVerifyLinkView onNavigate={navigate} />}
        {route === "/auth/reset" && <PasswordResetLinkView onNavigate={navigate} />}

        {/* AUTH PAGES */}
        {(route === "/auth/login" || route === "/auth/register") && (
          <AuthForm
            mode={route === "/auth/login" ? "login" : "register"}
            returnTo={returnTo}
            onNavigate={navigate}
            onSuccess={async (nextTarget) => {
              await refreshAuth();
              if (nextTarget && nextTarget.startsWith("/collections/")) {
                const slug = nextTarget.replace("/collections/", "");
                const created = await apiRequest(`/projects/from-public/${encodeURIComponent(slug)}`, { method: "POST" });
                setReturnTo(null);
                navigate(`/app/projects/${created.projectId}`);
              } else {
                navigate("/app");
              }
            }}
          />
        )}

        {/* GUEST GATE ON PROTECTED ROUTES (F03) */}
        {isProtectedRoute && !auth.authenticated && (
          <Card>
            <h1>Anmeldung erforderlich</h1>
            <p>Dieser Bereich steht angemeldeten Mitgliedern kostenlos zur Verfügung.</p>
            <div style={{ display: "flex", gap: 8 }}>
              <Button variant="primary" onClick={() => { setReturnTo(route); navigate("/auth/login"); }}>Anmelden</Button>
              <Button onClick={() => { setReturnTo(route); navigate("/auth/register"); }}>Kostenlos registrieren</Button>
            </div>
          </Card>
        )}

        {isProtectedRoute && auth.authenticated && auth.user?.accountState === "pending_verification" && (
          <Card>
            <h1>E-Mail-Bestätigung ausstehend</h1>
            <p>{t("auth.verify.pending")}</p>
          </Card>
        )}

        {/* PERSONAL MEMBER STUDIO (/app) */}
        {isMember && route === "/app" && (
          <div style={{ display: "grid", gap: 16 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div>
                <h1 style={{ margin: 0 }}>Mein Studio</h1>
                <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>Gemeinsame Projektverwaltung über alle registrierten Fachmodule.</p>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <Button variant="primary" onClick={() => navigate("/app/create/labels")}>
                  + Neues Schild (Beschriftungen)
                </Button>
                <Button variant="primary" onClick={() => navigate("/app/create/spare-parts")}>
                  + Neues Ersatzteil
                </Button>
                <Button
                  onClick={async () => {
                    const created = await apiRequest("/projects", {
                      method: "POST",
                      body: JSON.stringify({ title: "Referenz-Prüfkörper", moduleId: "core-reference-coupon" }),
                    });
                    navigate(`/app/projects/${created.projectId}`);
                  }}
                >
                  + Referenz-Prüfkörper
                </Button>
              </div>
            </div>

            <DataTable
              rows={projects}
              emptyText="Noch keine Projekte vorhanden. Erstelle ein neues Projekt oder übernimm eine Vorlage aus den Kollektionen."
              columns={[
                { key: "title", header: "Projekt", render: (p) => <strong>{p.title}</strong> },
                { key: "module", header: "Modul", render: (p) => <Badge>{p.moduleId}</Badge> },
                { key: "rev", header: "Revisionen", render: (p) => <span className="fnx-tabular">#{p.revisionCounter}</span> },
                { key: "open", header: "Aktion", render: (p) => <Button size="sm" onClick={() => navigate(`/app/projects/${p.id}`)}>Öffnen</Button> },
              ]}
            />
          </div>
        )}

        {/* LAZY-LOADED STUDIO, MEMBER SECTIONS & TEAM WORKSPACES */}
        <React.Suspense fallback={<Card>Ansicht wird geladen …</Card>}>
          {isMember && route === "/app/create/labels" && (
            <LabelsCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/create/spare-parts" && (
            <SparePartsCreateView
              onCreated={(id) => navigate(`/app/projects/${id}`)}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route.startsWith("/app/projects/") && (
            <StudioProjectView
              projectId={route.replace("/app/projects/", "")}
              userId={auth.user.id}
              locale={locale}
              onBack={() => navigate("/app")}
            />
          )}
          {isMember && route === "/app/objects" && <MemberObjectsView />}
          {isMember && route === "/app/community" && (
            <MemberCommunityView onOpenProject={(id) => navigate(`/app/projects/${id}`)} />
          )}
          {isMember && route === "/app/settings" && (
            <MemberSettingsView user={auth.user} onRefresh={refreshAuth} />
          )}
          {canMod && route.startsWith("/moderation") && <ModerationWorkspace />}
          {canAdmin && route.startsWith("/admin") && <AdminWorkspace />}
          {(route === "/imprint" || route === "/privacy" || route === "/terms" || route === "/licenses") && (
            <LegalPageView route={route} onNavigate={navigate} />
          )}
        </React.Suspense>
      </main>

      <footer className="fnx-footer">
        <div className="fnx-footer-inner">
          <span><strong>{t("brand.name")}</strong> · {t("brand.tagline")} · Core 1.0.0</span>
          <nav className="fnx-footer-links" aria-label="Rechtliches und Hilfe">
            <a href="/faq" onClick={(e) => { e.preventDefault(); navigate("/faq"); }}>{t("nav.faq")}</a>
            <a href="/imprint" onClick={(e) => { e.preventDefault(); navigate("/imprint"); }}>{t("footer.imprint")}</a>
            <a href="/privacy" onClick={(e) => { e.preventDefault(); navigate("/privacy"); }}>{t("footer.privacy")}</a>
            <a href="/terms" onClick={(e) => { e.preventDefault(); navigate("/terms"); }}>Nutzungsbedingungen</a>
            <a href="/licenses" onClick={(e) => { e.preventDefault(); navigate("/licenses"); }}>{t("footer.licenses")}</a>
            <a href="/auth/login" onClick={(e) => { e.preventDefault(); navigate("/auth/login"); }}>{t("footer.support")}</a>
          </nav>
        </div>
      </footer>
    </>
  );
}

function AuthForm({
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
  const [status, setStatus] = React.useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("");
    try {
      if (mode === "register") {
        if (!acceptedPrivacy) {
          setStatus("Bitte bestätige zuerst die Kenntnisnahme von Datenschutzerklärung und Nutzungsbedingungen.");
          return;
        }
        const res = await apiRequest("/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, displayName }),
        });
        if (res.devVerificationToken) {
          setVerifyToken(res.devVerificationToken);
          setStatus("Konto erstellt! Bestätige jetzt deine E-Mail-Adresse (Dev-Token automatisch eingefügt).");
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
    }
  };

  const confirmVerify = async () => {
    try {
      await apiRequest("/auth/verify-email", { method: "POST", body: JSON.stringify({ token: verifyToken }) });
      const res = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, returnTo }),
      });
      await onSuccess(res.returnTo || returnTo);
    } catch (err: any) {
      setStatus(err.message);
    }
  };

  return (
    <Card className="fnx-auth-card">
      <div style={{ maxWidth: 460, margin: "0 auto", display: "grid", gap: 14 }}>
        <h1 style={{ margin: 0 }}>{mode === "login" ? "Anmelden" : "Kostenlos registrieren"}</h1>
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
            <ParameterField id="auth-totp" label="MFA-Code (optional für Standard-Nutzer, Pflicht für Team)">
              <input id="auth-totp" className="fnx-input fnx-tabular" inputMode="numeric" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="6-stellig" />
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
          <Button type="submit" variant="primary">{mode === "login" ? "Anmelden" : "Konto erstellen"}</Button>
        </form>
        {verifyToken && (
          <div style={{ display: "grid", gap: 8, padding: 12, borderRadius: 10, background: "var(--fnx-surface-muted)" }}>
            <ParameterField id="auth-vtok" label="E-Mail-Bestätigungstoken">
              <input id="auth-vtok" className="fnx-input" value={verifyToken} onChange={(e) => setVerifyToken(e.target.value)} />
            </ParameterField>
            <Button variant="primary" onClick={confirmVerify}>E-Mail bestätigen &amp; direkt anmelden</Button>
          </div>
        )}
        {status && <p role="status" style={{ margin: 0 }}>{status}</p>}
      </div>
    </Card>
  );
}

function EmailVerifyLinkView({ onNavigate }: { onNavigate: (p: string) => void }) {
  const [state, setState] = React.useState<"loading" | "ok" | "error">("loading");
  const [msg, setMsg] = React.useState("E-Mail-Adresse wird bestätigt …");

  React.useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token") || "";
    if (!token) {
      setState("error");
      setMsg("Kein Bestätigungstoken in der URL enthalten.");
      return;
    }
    apiRequest("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) })
      .then(() => {
        setState("ok");
        setMsg("E-Mail-Adresse erfolgreich bestätigt! Du kannst dich jetzt anmelden.");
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
          <Button variant="primary" onClick={() => onNavigate("/auth/login")}>Zur Anmeldung</Button>
          {state === "error" && <Button onClick={() => onNavigate("/auth/register")}>Zur Registrierung</Button>}
        </div>
      </div>
    </Card>
  );
}

function PasswordResetLinkView({ onNavigate }: { onNavigate: (p: string) => void }) {
  const [newPassword, setNewPassword] = React.useState("");
  const [msg, setMsg] = React.useState("");
  const token = new URLSearchParams(window.location.search).get("token") || "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/auth/password/reset-confirm", {
        method: "POST",
        body: JSON.stringify({ token, newPassword }),
      });
      setMsg("Passwort wurde erfolgreich geändert. Du kannst dich jetzt anmelden.");
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <Card>
      <div style={{ maxWidth: 460, margin: "0 auto", display: "grid", gap: 12 }}>
        <h1 style={{ margin: 0 }}>Neues Passwort festlegen</h1>
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <ParameterField id="reset-pass" label="Neues Passwort (mind. 10 Zeichen)">
            <input id="reset-pass" type="password" className="fnx-input" required minLength={10} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </ParameterField>
          <Button type="submit" variant="primary">Passwort speichern</Button>
        </form>
        {msg && <p role="status">{msg}</p>}
        <Button size="sm" onClick={() => onNavigate("/auth/login")}>Zur Anmeldung</Button>
      </div>
    </Card>
  );
}
