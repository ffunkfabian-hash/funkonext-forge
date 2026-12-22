import React from "react";
import { Badge, Button, Card, DataTable } from "@funkonext/ui/primitives";
import { accountStateLabel, textLocale } from "@funkonext/contracts";
import { apiRequest } from "./api.js";
import { ConfirmDelete } from "./DeleteContent.js";
import { SupportAdminPanel } from "./SupportAdminPanel.js";

const ROLE_LABELS = { user: "Mitglied", moderator: "Moderation", admin: "Verwaltung" } as const;
type Role = keyof typeof ROLE_LABELS;

type Counts = Array<{ status: string; count: number }>;
function operationTiles(ops: { jobCounts: Counts; mailCounts: Counts; outboxPending: number }): Array<[string, number, string]> {
  const count = (list: Counts, ...states: string[]) => list.reduce((sum, c) => sum + (states.includes(c.status) ? Number(c.count) : 0), 0);
  return [
    ["Druckdateien in Arbeit", count(ops.jobCounts, "queued", "running"), "Steigt die Zahl ständig, kommt der Server nicht hinterher."],
    ["Druckdateien fehlgeschlagen", count(ops.jobCounts, "failed"), "Die Gründe stehen im Protokoll des Servers."],
    ["E-Mails warten", count(ops.mailCounts, "queued"), "Werden automatisch verschickt."],
    ["E-Mails fehlgeschlagen", count(ops.mailCounts, "failed"), "Bitte die Zugangsdaten für den E-Mail-Versand prüfen."],
    ["E-Mails nur gespeichert", count(ops.mailCounts, "dev_captured"), "Entwicklungsmodus: Es wird nichts verschickt."],
    ["Interne Ereignisse offen", ops.outboxPending, "Werden vom Hintergrunddienst verarbeitet."],
  ];
}

export function AdminWorkspace() {
  const [tab, setTab] = React.useState<"users" | "modules" | "standards" | "support" | "ops" | "safety" | "audit">("users");
  const [users, setUsers] = React.useState<any[]>([]);
  const [modules, setModules] = React.useState<any[]>([]);
  const [standards, setStandards] = React.useState<any[]>([]);
  const [ops, setOps] = React.useState<any>(null);
  const [rightsLog, setRightsLog] = React.useState<any[]>([]);
  const [safetyLog, setSafetyLog] = React.useState<any[]>([]);
  const [audit, setAudit] = React.useState<any[]>([]);
  const [msg, setMsg] = React.useState("");
  const [asking, setAsking] = React.useState<{ title: string; text: string; confirmLabel: string; run: () => Promise<void> } | null>(null);

  const loadTab = React.useCallback((active: typeof tab) => {
    setMsg("");
    if (active === "users") apiRequest("/admin/users").then((r) => setUsers(r.items || [])).catch((e) => setMsg(e.message));
    if (active === "modules") apiRequest("/admin/modules").then((r) => setModules(r.items || [])).catch((e) => setMsg(e.message));
    if (active === "standards") apiRequest("/admin/standards").then((r) => setStandards(r.items || [])).catch((e) => setMsg(e.message));
    if (active === "ops") apiRequest("/admin/operations").then(setOps).catch((e) => setMsg(e.message));
    if (active === "safety") {
      apiRequest("/admin/rights-confirmations").then((r) => setRightsLog(r.items || [])).catch((e) => setMsg(e.message));
      apiRequest("/moderation/safety-events").then((r) => setSafetyLog(r.items || [])).catch(() => {});
    }
    if (active === "audit") apiRequest("/admin/audit").then((r) => setAudit(r.items || [])).catch((e) => setMsg(e.message));
  }, []);

  React.useEffect(() => {
    loadTab(tab);
  }, [tab, loadTab]);

  const changeRole = (u: any, role: Role) =>
    setAsking({
      title: `${u.display_name} die Rolle „${ROLE_LABELS[role]}“ geben?`,
      text: role === "admin" ? "Die Verwaltung darf alles, auch Konten sperren und Rollen ändern." : role === "moderator" ? "Die Moderation darf Einreichungen prüfen und Inhalte ausblenden." : "Das Konto verliert alle Rechte für Moderation und Verwaltung.",
      confirmLabel: "Rolle ändern",
      run: async () => {
        await apiRequest(`/admin/users/${encodeURIComponent(u.id)}/role`, {
          method: "POST",
          body: JSON.stringify({ role, reason: "Rollenänderung über Admin-Konsole" }),
        });
        loadTab("users");
        setMsg(`${u.display_name} hat jetzt die Rolle „${ROLE_LABELS[role]}“.`);
      },
    });

  const toggleState = (u: any) => {
    const suspended = u.account_state === "suspended";
    setAsking({
      title: suspended ? `Konto von ${u.display_name} entsperren?` : `Konto von ${u.display_name} sperren?`,
      text: suspended ? "Die Person kann sich danach wieder anmelden." : "Die Person kann sich nicht mehr anmelden, bis du das Konto entsperrst. Ihre Inhalte bleiben erhalten.",
      confirmLabel: suspended ? "Entsperren" : "Sperren",
      run: async () => {
        await apiRequest(`/admin/users/${encodeURIComponent(u.id)}/state`, {
          method: "POST",
          body: JSON.stringify({ state: suspended ? "active" : "suspended", reason: "Statusänderung über Admin-Konsole" }),
        });
        loadTab("users");
        setMsg(suspended ? "Konto entsperrt." : "Konto gesperrt.");
      },
    });
  };

  const toggleModule = async (m: any) => {
    try {
      await apiRequest(`/admin/modules/${encodeURIComponent(m.moduleId)}/${encodeURIComponent(m.moduleVersion)}/toggle`, {
        method: "POST",
        body: JSON.stringify({ enabled: !m.enabled }),
      });
      setMsg(`Modul ${m.moduleId}@${m.moduleVersion} ${!m.enabled ? "aktiviert" : "deaktiviert"}.`);
      loadTab("modules");
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Administration</h1>
      <div className="fnx-tabs" role="tablist" aria-label="Administrationsbereiche">
        {(
          [
            ["users", "Nutzer & Rechte"],
            ["modules", "Module & Releases"],
            ["standards", "Referenzregister"],
            ["support", "Support-Anfragen"],
            ["ops", "Betrieb"],
            ["safety", "Rechte & Sicherheit"],
            ["audit", "Audit-Protokoll"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" className="fnx-tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {msg && <Card role="status">{msg}</Card>}
      {asking && (
        <ConfirmDelete
          title={asking.title}
          confirmLabel={asking.confirmLabel}
          busyLabel="Wird gespeichert …"
          onConfirm={async () => { await asking.run(); setAsking(null); }}
          onClose={() => setAsking(null)}
        >
          <p>{asking.text}</p>
        </ConfirmDelete>
      )}

      {tab === "users" && (
        <DataTable
          rows={users}
          columns={[
            { key: "name", header: "Name", render: (u) => <strong>{u.display_name}</strong> },
            { key: "email", header: "E-Mail", render: (u) => u.email },
            {
              key: "role",
              header: "Rolle",
              render: (u) => (
                <select
                  aria-label={`Rolle für ${u.email}`}
                  className="fnx-select"
                  style={{ minHeight: 34, width: "auto", padding: "2px 8px", fontSize: 13 }}
                  value={u.role}
                  onChange={(e) => changeRole(u, e.target.value as Role)}
                >
                  {Object.entries(ROLE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              ),
            },
            { key: "state", header: "Zustand", render: (u) => <Badge tone={u.account_state === "active" ? "ok" : "warn"}>{accountStateLabel(u.account_state)}</Badge> },
            { key: "mfa", header: "Zwei-Faktor", render: (u) => <Badge tone={u.mfa_enabled ? "ok" : "neutral"}>{u.mfa_enabled ? "Aktiv" : "Aus"}</Badge> },
            {
              key: "actions",
              header: "Aktion",
              render: (u) => (
                <Button size="sm" variant={u.account_state === "suspended" ? "primary" : "danger"} onClick={() => toggleState(u)}>
                  {u.account_state === "suspended" ? "Entsperren" : "Sperren"}
                </Button>
              ),
            },
          ]}
        />
      )}

      {tab === "modules" && (
        <DataTable
          rows={modules}
          columns={[
            { key: "id", header: "Modul", render: (m) => <strong>{m.moduleId}@{m.moduleVersion}</strong> },
            { key: "engine", header: "Engine", render: (m) => m.engineVersion },
            { key: "schema", header: "Schema", render: (m) => m.schemaVersion },
            { key: "status", header: "Freigabe", render: (m) => <Badge tone={m.enabled ? "ok" : "warn"}>{m.enabled ? "Aktiv" : "Deaktiviert"}</Badge> },
            {
              key: "act",
              header: "Steuerung",
              render: (m) => (
                <Button size="sm" onClick={() => toggleModule(m)}>
                  {m.enabled ? "Deaktivieren" : "Aktivieren"}
                </Button>
              ),
            },
          ]}
        />
      )}

      {tab === "standards" && (
        <DataTable
          rows={standards}
          columns={[
            { key: "id", header: "Stable ID", render: (s) => <code>{s.stableId}</code> },
            { key: "title", header: "Bezeichnung", render: (s) => s.title },
            { key: "kind", header: "Herkunft", render: (s) => <Badge>{s.sourceKind}</Badge> },
            { key: "ver", header: "Quellenprüfung", render: (s) => <Badge>{s.sourceVerificationStatus}</Badge> },
          ]}
        />
      )}

      {tab === "support" && <SupportAdminPanel />}

      {tab === "ops" && ops && (
        <div className="fnx-feature-grid" style={{ marginTop: 0 }}>
          {operationTiles(ops).map(([label, value, hint]) => (
            <div key={label} className="fnx-feature-tile">
              <div style={{ fontSize: 13, color: "var(--fnx-text-muted)" }}>{label}</div>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800, margin: "4px 0" }}>{value.toLocaleString(textLocale())}</div>
              <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)" }}>{hint}</div>
            </div>
          ))}
        </div>
      )}

      {tab === "safety" && (
        <div style={{ display: "grid", gap: 16 }}>
          <Card>
            <h2 style={{ marginTop: 0, fontSize: 16 }}>Sicherheits- &amp; Content-Guard-Ereignisse ({safetyLog.length})</h2>
            <DataTable
              rows={safetyLog}
              emptyText="Keine Sicherheitsereignisse verzeichnet."
              columns={[
                { key: "time", header: "Zeit", render: (e) => new Date(e.created_at).toLocaleString(textLocale()) },
                { key: "sev", header: "Stufe", render: (e) => <Badge tone={e.severity === "blocked" ? "error" : "warn"}>{e.severity}</Badge> },
                { key: "rule", header: "Regel", render: (e) => <code>{e.matched_rule}</code> },
                { key: "surface", header: "Bereich", render: (e) => e.surface },
                { key: "snip", header: "Auszug", render: (e) => <code>{e.snippet}</code> },
              ]}
            />
          </Card>
          <Card>
            <h2 style={{ marginTop: 0, fontSize: 16 }}>Nachweisbare Rechtebestätigungen ({rightsLog.length})</h2>
            <DataTable
              rows={rightsLog}
              emptyText="Noch keine Rechtebestätigungen protokolliert."
              columns={[
                { key: "time", header: "Zeit", render: (r) => new Date(r.confirmed_at).toLocaleString(textLocale()) },
                { key: "user", header: "Nutzer", render: (r) => <span>{r.display_name} ({r.email})</span> },
                { key: "action", header: "Vorgang", render: (r) => <Badge>{r.action_type}</Badge> },
                { key: "ver", header: "Erklärungs-Version", render: (r) => <code>{r.rights_statement_version}</code> },
                { key: "target", header: "Ziel-ID", render: (r) => <code>{String(r.target_id).slice(0, 12)}</code> },
              ]}
            />
          </Card>
        </div>
      )}

      {tab === "audit" && (
        <DataTable
          rows={audit}
          columns={[
            { key: "time", header: "Zeit (UTC)", render: (a) => a.created_at },
            { key: "action", header: "Aktion", render: (a) => <code>{a.action}</code> },
            { key: "role", header: "Rolle", render: (a) => a.actor_role },
            { key: "summary", header: "Beschreibung", render: (a) => a.summary },
          ]}
        />
      )}
    </div>
  );
}
