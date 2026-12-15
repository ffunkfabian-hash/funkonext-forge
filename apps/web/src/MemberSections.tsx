import React from "react";
import { Badge, Button, Card, DataTable, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

export function MemberObjectsView() {
  const [items, setItems] = React.useState<any[]>([]);
  const [name, setName] = React.useState("");
  const [diameter, setDiameter] = React.useState("12,0");
  const [method, setMethod] = React.useState("Messschieber");
  const [msg, setMsg] = React.useState("");

  const load = React.useCallback(async () => {
    const res = await apiRequest("/objects");
    setItems(res.items || []);
  }, []);

  React.useEffect(() => { load().catch((e) => setMsg(e.message)); }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const val = Number(diameter.replace(",", "."));
      await apiRequest("/objects", {
        method: "POST",
        body: JSON.stringify({
          name,
          measurementSchemaId: "cylindrical_rod_v1",
          measuredValues: { outerDiameterMm: val },
          measurementMethod: method,
          uncertaintyMm: 0.05,
        }),
      });
      setName("");
      setMsg("Referenzobjekt privat gespeichert.");
      await load();
    } catch (err: any) { setMsg(err.message); }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Meine Gegenstände (Messprofile)</h1>
      <Card>
        <form onSubmit={handleCreate} className="fnx-grid fnx-grid-3">
          <ParameterField id="obj-name" label="Bezeichnung">
            <input id="obj-name" className="fnx-input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Stuhlbein 12 mm" />
          </ParameterField>
          <ParameterField id="obj-mm" label="Gemessener Durchmesser (mm)">
            <input id="obj-mm" className="fnx-input fnx-tabular" required value={diameter} onChange={(e) => setDiameter(e.target.value)} />
          </ParameterField>
          <ParameterField id="obj-method" label="Messmethode">
            <input id="obj-method" className="fnx-input" required value={method} onChange={(e) => setMethod(e.target.value)} />
          </ParameterField>
          <div style={{ gridColumn: "1 / -1" }}>
            <Button type="submit" variant="primary">Messprofil anlegen</Button>
            {msg && <span style={{ marginLeft: 12, fontSize: 13 }}>{msg}</span>}
          </div>
        </form>
      </Card>
      <DataTable
        rows={items}
        emptyText="Noch keine privaten Referenzobjekte gespeichert."
        columns={[
          { key: "name", header: "Gegenstand", render: (r) => <strong>{r.name}</strong> },
          { key: "schema", header: "Messschema", render: (r) => r.measurementSchemaId },
          { key: "vals", header: "Messwerte (mm)", render: (r) => <span className="fnx-tabular">{JSON.stringify(r.measuredValues)}</span> },
          { key: "ver", header: "Revision", render: (r) => <Badge>v{r.versionNumber}</Badge> },
        ]}
      />
    </div>
  );
}

export function MemberCommunityView({ onOpenProject }: { onOpenProject: (id: string) => void }) {
  const [posts, setPosts] = React.useState<any[]>([]);
  const [msg, setMsg] = React.useState("");

  const load = React.useCallback(async () => {
    const res = await apiRequest("/community/posts");
    setPosts(res.items || []);
  }, []);

  React.useEffect(() => { load().catch((e) => setMsg(e.message)); }, [load]);

  const handleRemix = async (postId: string) => {
    try {
      const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}/remix`, { method: "POST" });
      onOpenProject(res.projectId);
    } catch (err: any) { setMsg(err.message); }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Mitglieder-Community</h1>
      {msg && <Card>{msg}</Card>}
      <div className="fnx-grid fnx-grid-3">
        {posts.length === 0 ? (
          <Card>Noch keine freigegebenen Community-Beiträge vorhanden.</Card>
        ) : (
          posts.map((p) => (
            <Card key={p.id}>
              <Badge>{p.moduleId}</Badge>
              <h3 style={{ margin: "10px 0 6px" }}>{p.title}</h3>
              <p style={{ fontSize: 14, color: "var(--fnx-text-muted)" }}>{p.description}</p>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)", marginBottom: 12 }}>
                Von {p.authorName} · Lizenz {p.license} · ♥ {p.likesCount} · Remixe {p.remixesCount}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Button size="sm" onClick={async () => { await apiRequest(`/community/posts/${p.id}/reactions`, { method: "POST" }); await load(); }}>
                  ♥ Gefällt mir
                </Button>
                <Button size="sm" variant="primary" onClick={() => handleRemix(p.id)}>
                  In mein Studio remixen
                </Button>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

export function MemberSettingsView({
  user,
  onRefresh,
  initialTab = "profile",
  onLocaleChange,
  onThemeChange,
}: {
  user: any;
  onRefresh: () => void;
  initialTab?: "profile" | "security" | "privacy";
  onLocaleChange?: (loc: any) => void;
  onThemeChange?: (mode: any) => void;
}) {
  const [tab, setTab] = React.useState<"profile" | "security" | "privacy">(initialTab);
  const [displayName, setDisplayName] = React.useState<string>(user.displayName || "");
  const [bio, setBio] = React.useState<string>(user.bio || "");
  const [prefLocale, setPrefLocale] = React.useState<string>(user.locale || "de");
  const [prefTheme, setPrefTheme] = React.useState<string>(user.theme || "dark");
  const [mfaData, setMfaData] = React.useState<any>(null);
  const [mfaCode, setMfaCode] = React.useState("");
  const [sessions, setSessions] = React.useState<any[]>([]);
  const [stats, setStats] = React.useState<{ projects: number; objects: number }>({ projects: 0, objects: 0 });
  const [msg, setMsg] = React.useState("");

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  React.useEffect(() => {
    setDisplayName(user.displayName || "");
    setBio(user.bio || "");
    setPrefLocale(user.locale || "de");
    setPrefTheme(user.theme || "dark");
  }, [user]);

  const loadMeta = React.useCallback(async () => {
    const [sessRes, projRes, objRes] = await Promise.all([
      apiRequest("/auth/sessions").catch(() => ({ sessions: [] })),
      apiRequest("/projects").catch(() => ({ items: [] })),
      apiRequest("/objects").catch(() => ({ items: [] })),
    ]);
    setSessions(sessRes.sessions || []);
    setStats({ projects: (projRes.items || []).length, objects: (objRes.items || []).length });
  }, []);

  React.useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    try {
      await apiRequest("/auth/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          displayName: displayName.trim(),
          bio,
          locale: prefLocale,
          theme: prefTheme,
        }),
      });
      onLocaleChange?.(prefLocale);
      onThemeChange?.(prefTheme);
      setMsg("Profil & Einstellungen gespeichert.");
      onRefresh();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const enrollMfa = async () => {
    setMsg("");
    try {
      const res = await apiRequest("/auth/mfa/enroll", { method: "POST" });
      setMfaData(res);
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const verifyMfa = async () => {
    setMsg("");
    try {
      await apiRequest("/auth/mfa/verify", { method: "POST", body: JSON.stringify({ code: mfaCode }) });
      setMsg("MFA erfolgreich aktiviert und für diese Sitzung bestätigt! Admin- und Moderationsbereiche sind jetzt freigeschaltet.");
      setMfaData(null);
      setMfaCode("");
      onRefresh();
      await loadMeta();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const revokeSession = async (sessionId: string) => {
    try {
      await apiRequest(`/auth/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
      setMsg("Sitzung widerrufen.");
      await loadMeta();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const exportPrivacy = async () => {
    const data = await apiRequest("/privacy/export", { method: "POST" });
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "funkonext-forge-kontodaten.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const requestDeletion = async () => {
    try {
      await apiRequest("/privacy/delete-request", { method: "POST" });
      setMsg("Kontolöschung vorgemerkt (Status: deletion_pending). Du kannst sie jederzeit vor Ablauf abbrechen.");
      onRefresh();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const cancelDeletion = async () => {
    try {
      await apiRequest("/privacy/delete-cancel", { method: "POST" });
      setMsg("Kontolöschung abgebrochen — dein Konto ist wieder aktiv.");
      onRefresh();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const initials = (user.displayName || user.email || "?")
    .split(/\s+/)
    .map((p: string) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const roleLabel = user.role === "admin" ? "Administrator" : user.role === "moderator" ? "Moderator" : "Mitglied";
  const activeSessionsCount = sessions.filter((s) => !s.revoked_at).length;

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <Card>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 18, justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div className="fnx-avatar fnx-avatar--lg" aria-hidden="true">{initials}</div>
            <div style={{ display: "grid", gap: 4 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <h1 style={{ margin: 0, fontSize: 24 }}>{user.displayName}</h1>
                <Badge tone={user.role === "admin" ? "warn" : "ok"}>{roleLabel}</Badge>
                <Badge tone={user.accountState === "active" ? "ok" : "warn"}>{user.accountState}</Badge>
              </div>
              <div style={{ color: "var(--fnx-text-muted)", fontSize: 14 }}>{user.email}</div>
              {user.bio && <div style={{ fontSize: 14, marginTop: 2 }}>{user.bio}</div>}
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <div className="fnx-feature-tile" style={{ minWidth: 110, textAlign: "center" }}>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800 }}>{stats.projects}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Projekte</div>
            </div>
            <div className="fnx-feature-tile" style={{ minWidth: 110, textAlign: "center" }}>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800 }}>{stats.objects}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Messobjekte</div>
            </div>
            <div className="fnx-feature-tile" style={{ minWidth: 110, textAlign: "center" }}>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800 }}>{activeSessionsCount}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Sitzungen</div>
            </div>
          </div>
        </div>
      </Card>

      <div className="fnx-tabs" role="tablist" aria-label="Profil- und Kontobereiche">
        <button type="button" role="tab" className="fnx-tab" aria-selected={tab === "profile"} onClick={() => setTab("profile")}>
          Mein Profil
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={tab === "security"} onClick={() => setTab("security")}>
          Sicherheit &amp; MFA {user.mfaVerified ? "✓" : user.role !== "user" ? "🔒" : ""}
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={tab === "privacy"} onClick={() => setTab("privacy")}>
          Datenschutz &amp; Sitzungen
        </button>
      </div>

      {msg && <Card role="status">{msg}</Card>}

      {tab === "profile" && (
        <Card>
          <h2 style={{ marginTop: 0 }}>Profil bearbeiten</h2>
          <form onSubmit={saveProfile} style={{ display: "grid", gap: 14, maxWidth: 680 }}>
            <ParameterField id="prof-name" label="Anzeigename (sichtbar in Community & Studio)">
              <input id="prof-name" className="fnx-input" required minLength={2} maxLength={60} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </ParameterField>
            <ParameterField id="prof-bio" label="Über mich / Drucker-Setup (optional)">
              <textarea id="prof-bio" className="fnx-textarea" maxLength={400} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="z. B. Bambu Lab P1S / Prusa MK4 · PLA & PETG · Werkstatt-Teile" />
            </ParameterField>
            <div className="fnx-grid fnx-grid-2">
              <ParameterField id="prof-locale" label="Bevorzugte Sprache">
                <select id="prof-locale" className="fnx-select" value={prefLocale} onChange={(e) => setPrefLocale(e.target.value)}>
                  <option value="de">Deutsch (DE)</option>
                  <option value="en">English (EN)</option>
                  <option value="fr">Français (FR)</option>
                  <option value="es">Español (ES)</option>
                  <option value="nl">Nederlands (NL)</option>
                </select>
              </ParameterField>
              <ParameterField id="prof-theme" label="Standard-Darstellung">
                <select id="prof-theme" className="fnx-select" value={prefTheme} onChange={(e) => setPrefTheme(e.target.value)}>
                  <option value="dark">Dunkel (Obsidian)</option>
                  <option value="light">Hell</option>
                  <option value="system">System</option>
                </select>
              </ParameterField>
            </div>
            <div>
              <Button type="submit" variant="primary">Profil speichern</Button>
            </div>
          </form>
        </Card>
      )}

      {tab === "security" && (
        <Card>
          <h2 style={{ marginTop: 0 }}>Zwei-Faktor-Authentifizierung (TOTP-MFA)</h2>
          <p style={{ color: "var(--fnx-text-muted)", marginTop: 0 }}>
            Schütze dein Konto mit einer Authenticator-App (z. B. Google Authenticator, Bitwarden, Ente Auth, 1Password).
            {(user.role === "admin" || user.role === "moderator") && (
              <> <strong>Für deine Rolle ({roleLabel}) ist eine bestätigte MFA-Sitzung erforderlich, um die Bereiche Moderation &amp; Administration freizuschalten.</strong></>
            )}
          </p>
          <p>
            MFA-Status:{" "}
            <Badge tone={user.mfaEnabled && user.mfaVerified ? "ok" : "warn"}>
              {user.mfaEnabled ? (user.mfaVerified ? "Aktiv & für diese Sitzung bestätigt" : "Eingerichtet — Sitzung noch nicht bestätigt") : "Noch nicht eingerichtet"}
            </Badge>
          </p>

          {user.mfaEnabled && !user.mfaVerified && !mfaData && (
            <div style={{ marginBottom: 16, padding: 14, borderRadius: 12, background: "var(--fnx-surface-muted)", border: "1px solid var(--fnx-border-strong)" }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Aktuelle Sitzung jetzt mit MFA bestätigen</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <input
                  className="fnx-input fnx-tabular"
                  style={{ maxWidth: 260 }}
                  inputMode="numeric"
                  placeholder="6-stelliger Code oder Recovery-Code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                />
                <Button variant="primary" onClick={verifyMfa}>Sitzung bestätigen</Button>
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Button variant={user.mfaEnabled ? "default" : "primary"} onClick={enrollMfa}>
              {user.mfaEnabled ? "Neues MFA-Secret erzeugen" : "TOTP-MFA jetzt einrichten"}
            </Button>
          </div>

          {mfaData && (
            <div style={{ marginTop: 16, padding: 16, borderRadius: 12, background: "var(--fnx-surface-muted)", border: "1px solid var(--fnx-border-strong)", display: "grid", gap: 10 }}>
              <div><strong>1. Secret in deine Authenticator-App eintragen:</strong><br /><code style={{ fontSize: 15 }}>{mfaData.secret}</code></div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)", wordBreak: "break-all" }}>
                <strong>otpauth-URI:</strong> <code>{mfaData.otpauthUrl}</code>
              </div>
              <div>
                <strong>2. Einmal-Wiederherstellungscodes sicher aufbewahren:</strong>
                <div style={{ marginTop: 4, fontFamily: "var(--fnx-font-mono)", fontSize: 13 }}>{mfaData.recoveryCodes.join(" · ")}</div>
              </div>
              <div>
                <strong>3. Aktuellen 6-stelligen Code aus der App eingeben:</strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                  <input className="fnx-input fnx-tabular" style={{ maxWidth: 220 }} inputMode="numeric" placeholder="123456" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} />
                  <Button variant="primary" onClick={verifyMfa}>Code prüfen &amp; aktivieren</Button>
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {tab === "privacy" && (
        <div style={{ display: "grid", gap: 16 }}>
          <Card>
            <h2 style={{ marginTop: 0 }}>DSGVO-Datenexport &amp; Kontolöschung</h2>
            <p style={{ color: "var(--fnx-text-muted)", marginTop: 0 }}>
              Du kannst jederzeit eine vollständige maschinenlesbare Kopie deiner Kontodaten herunterladen oder die Löschung deines Kontos beantragen.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <Button onClick={exportPrivacy}>DSGVO-Datenexport (JSON)</Button>
              {user.accountState === "deletion_pending" ? (
                <Button variant="primary" onClick={cancelDeletion}>Kontolöschung abbrechen</Button>
              ) : (
                <Button variant="danger" onClick={requestDeletion}>Kontolöschung beantragen</Button>
              )}
            </div>
          </Card>

          <Card>
            <h2 style={{ marginTop: 0 }}>Aktive &amp; vergangene Sitzungen ({sessions.length})</h2>
            <DataTable
              rows={sessions}
              columns={[
                { key: "id", header: "Sitzung", render: (s) => <code>{s.id.slice(0, 12)}</code> },
                { key: "mfa", header: "MFA", render: (s) => <Badge tone={s.mfa_verified ? "ok" : "neutral"}>{s.mfa_verified ? "Verifiziert" : "Standard"}</Badge> },
                { key: "created", header: "Erstellt", render: (s) => new Date(s.created_at).toLocaleString("de-DE") },
                { key: "status", header: "Status", render: (s) => (s.revoked_at ? <Badge tone="error">Widerrufen</Badge> : <Badge tone="ok">Aktiv</Badge>) },
                {
                  key: "act",
                  header: "Aktion",
                  render: (s) =>
                    s.revoked_at ? "—" : (
                      <Button size="sm" variant="danger" onClick={() => revokeSession(s.id)}>Widerrufen</Button>
                    ),
                },
              ]}
            />
          </Card>
        </div>
      )}
    </div>
  );
}
