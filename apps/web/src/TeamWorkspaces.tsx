import React from "react";
import { Badge, Button, Card, DataTable } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

export function ModerationWorkspace() {
  const [queue, setQueue] = React.useState<any[]>([]);
  const [labelsChecklist, setLabelsChecklist] = React.useState<Array<{ id: string; label: string; required: boolean }>>([]);
  const [spareChecklist, setSpareChecklist] = React.useState<Array<{ id: string; label: string; required: boolean }>>([]);
  const [msg, setMsg] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      const res = await apiRequest("/moderation/queue");
      setQueue(res.items || []);
      const chk = await apiRequest("/moderation/checklist/labels").catch(() => ({ items: [] }));
      setLabelsChecklist(chk.items || []);
      const spChk = await apiRequest("/moderation/checklist/spare-parts").catch(() => ({ items: [] }));
      setSpareChecklist(spChk.items || []);
    } catch (err: any) {
      setMsg(err.message);
    }
  }, []);

  React.useEffect(() => { load(); }, [load]);

  const decide = async (c: any, action: "approve" | "reject") => {
    try {
      await apiRequest(`/moderation/cases/${encodeURIComponent(c.id)}/decide`, {
        method: "POST",
        body: JSON.stringify({
          expectedVersionCounter: c.version_counter,
          action,
          authorMessage: action === "approve" ? "Geprüft und für die Community freigegeben." : "Bitte Angaben vervollständigen.",
          internalNote: "Prüfung über Moderations-Warteschlange abgeschlossen.",
        }),
      });
      setMsg(`Fall ${c.id.slice(0, 8)} entschieden (${action}).`);
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Moderation</h1>
      <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
        Unabhängige Prüfung unveränderlicher Einreichungs-Snapshots, Meldungen, Einsprüche und befristeter Maßnahmen (≤ 24 h).
      </p>
      {msg && <Card role="status">{msg}</Card>}
      <DataTable
        rows={queue}
        emptyText="Keine offenen Moderationsfälle in der Warteschlange."
        columns={[
          { key: "id", header: "Fall", render: (c) => <code>{c.id.slice(0, 8)}</code> },
          { key: "type", header: "Typ", render: (c) => <Badge>{c.case_type}</Badge> },
          { key: "state", header: "Zustand", render: (c) => <Badge tone={c.case_state === "decided" ? "ok" : "warn"}>{c.case_state}</Badge> },
          { key: "module", header: "Modul", render: (c) => c.module_id || "—" },
          {
            key: "actions",
            header: "Aktionen",
            render: (c) =>
              c.case_type === "submission" && c.case_state !== "decided" ? (
                <div style={{ display: "flex", gap: 6 }}>
                  <Button size="sm" variant="primary" onClick={() => decide(c, "approve")}>Freigeben</Button>
                  <Button size="sm" variant="danger" onClick={() => decide(c, "reject")}>Ablehnen</Button>
                </div>
              ) : (
                "—"
              ),
          },
        ]}
      />

      {labelsChecklist.length > 0 && (
        <Card>
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Fach-Prüfliste: Beschriftungen &amp; Schilder (labels@1.0.0)</h2>
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, fontSize: 14 }}>
            {labelsChecklist.map((item) => (
              <li key={item.id}>
                <strong>{item.required ? "[Pflicht]" : "[Optional]"}</strong> {item.label}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {spareChecklist.length > 0 && (
        <Card>
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Fach-Prüfliste: Kleine Ersatzteile (spare-parts@1.0.0)</h2>
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, fontSize: 14 }}>
            {spareChecklist.map((item) => (
              <li key={item.id}>
                <strong>{item.required ? "[Pflicht]" : "[Optional]"}</strong> {item.label}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

export function AdminWorkspace() {
  const [tab, setTab] = React.useState<"users" | "modules" | "standards" | "ops" | "audit">("users");
  const [users, setUsers] = React.useState<any[]>([]);
  const [modules, setModules] = React.useState<any[]>([]);
  const [standards, setStandards] = React.useState<any[]>([]);
  const [ops, setOps] = React.useState<any>(null);
  const [audit, setAudit] = React.useState<any[]>([]);
  const [msg, setMsg] = React.useState("");

  React.useEffect(() => {
    setMsg("");
    if (tab === "users") apiRequest("/admin/users").then((r) => setUsers(r.items || [])).catch((e) => setMsg(e.message));
    if (tab === "modules") apiRequest("/admin/modules").then((r) => setModules(r.items || [])).catch((e) => setMsg(e.message));
    if (tab === "standards") apiRequest("/admin/standards").then((r) => setStandards(r.items || [])).catch((e) => setMsg(e.message));
    if (tab === "ops") apiRequest("/admin/operations").then(setOps).catch((e) => setMsg(e.message));
    if (tab === "audit") apiRequest("/admin/audit").then((r) => setAudit(r.items || [])).catch((e) => setMsg(e.message));
  }, [tab]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Administration</h1>
      <div className="fnx-tabs" role="tablist" aria-label="Administrationsbereiche">
        {(
          [
            ["users", "Nutzer & Rechte"],
            ["modules", "Module & Releases"],
            ["standards", "Referenzregister"],
            ["ops", "Betrieb & Outbox"],
            ["audit", "Audit-Protokoll"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" className="fnx-tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {msg && <Card role="alert">{msg}</Card>}

      {tab === "users" && (
        <DataTable
          rows={users}
          columns={[
            { key: "name", header: "Name", render: (u) => <strong>{u.display_name}</strong> },
            { key: "email", header: "E-Mail", render: (u) => u.email },
            { key: "role", header: "Rolle", render: (u) => <Badge>{u.role}</Badge> },
            { key: "state", header: "Zustand", render: (u) => <Badge tone={u.account_state === "active" ? "ok" : "warn"}>{u.account_state}</Badge> },
            { key: "mfa", header: "MFA", render: (u) => (u.mfa_enabled ? "Aktiv" : "Aus") },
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

      {tab === "ops" && ops && (
        <Card>
          <pre style={{ margin: 0, overflowX: "auto" }}>{JSON.stringify(ops, null, 2)}</pre>
        </Card>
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
