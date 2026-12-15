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

export function MemberSettingsView({ user, onRefresh }: { user: any; onRefresh: () => void }) {
  const [mfaData, setMfaData] = React.useState<any>(null);
  const [mfaCode, setMfaCode] = React.useState("");
  const [sessions, setSessions] = React.useState<any[]>([]);
  const [msg, setMsg] = React.useState("");

  React.useEffect(() => {
    apiRequest("/auth/sessions").then((r) => setSessions(r.sessions || [])).catch(() => {});
  }, []);

  const enrollMfa = async () => {
    const res = await apiRequest("/auth/mfa/enroll", { method: "POST" });
    setMfaData(res);
  };

  const verifyMfa = async () => {
    try {
      await apiRequest("/auth/mfa/verify", { method: "POST", body: JSON.stringify({ code: mfaCode }) });
      setMsg("MFA erfolgreich aktiviert und für diese Sitzung bestätigt.");
      setMfaData(null);
      setMfaCode("");
      onRefresh();
    } catch (err: any) { setMsg(err.message); }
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

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Konto &amp; Sicherheit</h1>
      {msg && <Card>{msg}</Card>}
      <Card>
        <h2 style={{ marginTop: 0 }}>Kontostatus &amp; Zwei-Faktor-Authentifizierung (MFA)</h2>
        <p>E-Mail: <strong>{user.email}</strong> · Rolle: <Badge>{user.role}</Badge> · Zustand: <Badge tone="ok">{user.accountState}</Badge></p>
        <p>MFA: <Badge tone={user.mfaEnabled && user.mfaVerified ? "ok" : "warn"}>{user.mfaEnabled ? (user.mfaVerified ? "Aktiv & verifiziert" : "Aktiv (Sitzung noch nicht bestätigt)") : "Nicht eingerichtet"}</Badge></p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Button onClick={enrollMfa}>TOTP-MFA einrichten / neu erzeugen</Button>
          <Button onClick={exportPrivacy}>DSGVO-Datenexport (JSON)</Button>
          {user.accountState === "deletion_pending" ? (
            <Button variant="primary" onClick={cancelDeletion}>Kontolöschung abbrechen</Button>
          ) : (
            <Button variant="danger" onClick={requestDeletion}>Kontolöschung beantragen</Button>
          )}
        </div>
        {mfaData && (
          <div style={{ marginTop: 14, padding: 12, borderRadius: 10, background: "var(--fnx-surface-muted)" }}>
            <div><strong>Secret:</strong> <code>{mfaData.secret}</code></div>
            <div style={{ marginTop: 6 }}><strong>Einmal-Wiederherstellungscodes:</strong> <code>{mfaData.recoveryCodes.join(" · ")}</code></div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <input className="fnx-input" placeholder="6-stelliger TOTP-Code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} />
              <Button variant="primary" onClick={verifyMfa}>Code bestätigen</Button>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <h2 style={{ marginTop: 0 }}>Aktive Sitzungen ({sessions.length})</h2>
        <DataTable
          rows={sessions}
          columns={[
            { key: "id", header: "Sitzung", render: (s) => <code>{s.id.slice(0, 12)}</code> },
            { key: "mfa", header: "MFA", render: (s) => <Badge tone={s.mfa_verified ? "ok" : "neutral"}>{s.mfa_verified ? "Verifiziert" : "Standard"}</Badge> },
            { key: "created", header: "Erstellt", render: (s) => new Date(s.created_at).toLocaleString("de-DE") },
            { key: "status", header: "Status", render: (s) => (s.revoked_at ? <Badge tone="error">Widerrufen</Badge> : <Badge tone="ok">Aktiv</Badge>) },
          ]}
        />
      </Card>
    </div>
  );
}
