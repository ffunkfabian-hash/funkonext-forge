import React from "react";
import { Badge, Button, Card, DataTable } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

export function ModerationWorkspace() {
  const [modTab, setModTab] = React.useState<"queue" | "safety" | "takedowns" | "collections">("queue");
  const [queue, setQueue] = React.useState<any[]>([]);
  const [safetyEvents, setSafetyEvents] = React.useState<any[]>([]);
  const [takedowns, setTakedowns] = React.useState<any[]>([]);
  const [userCols, setUserCols] = React.useState<any[]>([]);
  const [labelsChecklist, setLabelsChecklist] = React.useState<Array<{ id: string; label: string; required: boolean }>>([]);
  const [spareChecklist, setSpareChecklist] = React.useState<Array<{ id: string; label: string; required: boolean }>>([]);
  const [msg, setMsg] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      const [qRes, sRes, tRes, cRes, chk, spChk] = await Promise.all([
        apiRequest("/moderation/queue"),
        apiRequest("/moderation/safety-events").catch(() => ({ items: [] })),
        apiRequest("/moderation/takedown-reports").catch(() => ({ items: [] })),
        apiRequest("/moderation/user-collections").catch(() => ({ items: [] })),
        apiRequest("/moderation/checklist/labels").catch(() => ({ items: [] })),
        apiRequest("/moderation/checklist/spare-parts").catch(() => ({ items: [] })),
      ]);
      setQueue(qRes.items || []);
      setSafetyEvents(sRes.items || []);
      setTakedowns(tRes.items || []);
      setUserCols(cRes.items || []);
      setLabelsChecklist(chk.items || []);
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

  const reviewSafety = async (eventId: string, status: "reviewed" | "dismissed") => {
    try {
      await apiRequest(`/moderation/safety-events/${encodeURIComponent(eventId)}/review`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      setMsg(`Sicherheitsereignis als '${status}' markiert.`);
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const resolveTakedown = async (reportId: string, status: "resolved" | "rejected") => {
    try {
      await apiRequest(`/moderation/takedown-reports/${encodeURIComponent(reportId)}/resolve`, {
        method: "POST",
        body: JSON.stringify({ status, resolutionNote: status === "resolved" ? "Geprüft und Maßnahme umgesetzt." : "Geprüft, kein Verstoß festgestellt." }),
      });
      setMsg(`DSA-Meldung abgeschlossen (${status}).`);
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const moderateCollection = async (colId: string, status: "approved" | "hidden") => {
    try {
      await apiRequest(`/moderation/user-collections/${encodeURIComponent(colId)}/moderate`, {
        method: "POST",
        body: JSON.stringify({
          status,
          reason: status === "approved" ? "Geprüft und freigegeben." : "Aufgrund eines Regel- oder Markenverstoßes ausgeblendet.",
        }),
      });
      setMsg(`Nutzer-Kollektion auf '${status}' gesetzt.`);
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const openTakedownsCount = takedowns.filter((t) => t.status === "open").length;
  const openSafetyCount = safetyEvents.filter((s) => s.status === "logged").length;
  const flaggedColsCount = userCols.filter((c) => c.moderation_status === "under_review").length;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Moderation &amp; Plattform-Sicherheit</h1>
      <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
        Unabhängige Prüfung unveränderlicher Einreichungs-Snapshots, Content-Guard-Sicherheitslog, öffentliche DSA-Rechtsverstoß-Meldungen &amp; Nutzer-Kollektionen.
      </p>
      <div className="fnx-tabs" role="tablist" aria-label="Moderationsbereiche">
        <button type="button" role="tab" className="fnx-tab" aria-selected={modTab === "queue"} onClick={() => setModTab("queue")}>
          Warteschlange ({queue.length})
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={modTab === "safety"} onClick={() => setModTab("safety")}>
          Sicherheits-Log ({openSafetyCount} neu)
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={modTab === "takedowns"} onClick={() => setModTab("takedowns")}>
          DSA-Meldungen ({openTakedownsCount} offen)
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={modTab === "collections"} onClick={() => setModTab("collections")}>
          Nutzer-Kollektionen ({flaggedColsCount} in Prüfung)
        </button>
      </div>
      {msg && <Card role="status">{msg}</Card>}

      {modTab === "queue" && (
        <>
          <DataTable
            rows={queue}
            emptyText="Keine offenen Moderationsfälle in der Warteschlange."
            columns={[
              { key: "id", header: "Fall", render: (c) => <code>{c.id.slice(0, 8)}</code> },
              { key: "type", header: "Typ", render: (c) => <Badge>{c.case_type}</Badge> },
              {
                key: "prio",
                header: "Priorität",
                render: (c) => (
                  <Badge tone={c.priority === "urgent" ? "error" : c.priority === "high" ? "warn" : "neutral"}>
                    {c.priority}
                  </Badge>
                ),
              },
              { key: "state", header: "Zustand", render: (c) => <Badge tone={c.case_state === "decided" ? "ok" : "warn"}>{c.case_state}</Badge> },
              { key: "cat", header: "Kategorie / Modul", render: (c) => c.module_id || c.category || "—" },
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
        </>
      )}

      {modTab === "safety" && (
        <DataTable
          rows={safetyEvents}
          emptyText="Noch keine Sicherheits- oder Content-Guard-Ereignisse protokolliert."
          columns={[
            { key: "time", header: "Zeit", render: (e) => new Date(e.created_at).toLocaleString("de-DE") },
            {
              key: "sev",
              header: "Stufe",
              render: (e) => (
                <Badge tone={e.severity === "blocked" ? "error" : "warn"}>
                  {e.severity === "blocked" ? "Blockiert" : e.severity === "review_flag" ? "Verdacht" : "Marken-Hinweis"}
                </Badge>
              ),
            },
            { key: "rule", header: "Regel / Bereich", render: (e) => <span><code>{e.matched_rule}</code> ({e.surface})</span> },
            { key: "actor", header: "Nutzer", render: (e) => e.actor_name || e.actor_email || "Gast" },
            { key: "snip", header: "Auszug", render: (e) => <code style={{ fontSize: 12 }}>{e.snippet}</code> },
            {
              key: "act",
              header: "Status / Aktion",
              render: (e) =>
                e.status === "logged" ? (
                  <div style={{ display: "flex", gap: 6 }}>
                    <Button size="sm" variant="primary" onClick={() => reviewSafety(e.id, "reviewed")}>Geprüft</Button>
                    <Button size="sm" onClick={() => reviewSafety(e.id, "dismissed")}>Fehlalarm</Button>
                  </div>
                ) : (
                  <Badge tone="ok">{e.status}</Badge>
                ),
            },
          ]}
        />
      )}

      {modTab === "takedowns" && (
        <DataTable
          rows={takedowns}
          emptyText="Keine öffentlichen Notice-and-Takedown-Meldungen (DSA) eingegangen."
          columns={[
            { key: "ref", header: "Aktenzeichen", render: (t) => <code>{t.reference_code}</code> },
            { key: "cat", header: "Grund", render: (t) => <Badge tone={t.reason_category === "extremism" ? "error" : "warn"}>{t.reason_category}</Badge> },
            { key: "rep", header: "Meldende Stelle", render: (t) => <span><strong>{t.reporter_name}</strong> ({t.reporter_email})</span> },
            { key: "target", header: "Ziel", render: (t) => <span style={{ fontSize: 13 }}>{t.target_url_or_slug}</span> },
            { key: "desc", header: "Begründung", render: (t) => <span style={{ fontSize: 12.5 }}>{String(t.description).slice(0, 120)}</span> },
            {
              key: "act",
              header: "Status / Aktion",
              render: (t) =>
                t.status === "open" ? (
                  <div style={{ display: "flex", gap: 6 }}>
                    <Button size="sm" variant="primary" onClick={() => resolveTakedown(t.id, "resolved")}>Erledigt</Button>
                    <Button size="sm" variant="danger" onClick={() => resolveTakedown(t.id, "rejected")}>Abgelehnt</Button>
                  </div>
                ) : (
                  <Badge tone="ok">{t.status}</Badge>
                ),
            },
          ]}
        />
      )}

      {modTab === "collections" && (
        <DataTable
          rows={userCols}
          emptyText="Noch keine Nutzer-Kollektionen angelegt."
          columns={[
            { key: "title", header: "Kollektion", render: (c) => <strong>{c.title}</strong> },
            { key: "owner", header: "Autor", render: (c) => c.owner_name },
            { key: "vis", header: "Sichtbarkeit", render: (c) => <Badge>{c.visibility}</Badge> },
            {
              key: "mod",
              header: "Prüfstatus",
              render: (c) => (
                <Badge tone={c.moderation_status === "approved" ? "ok" : c.moderation_status === "hidden" ? "error" : "warn"}>
                  {c.moderation_status}
                </Badge>
              ),
            },
            {
              key: "act",
              header: "Steuerung",
              render: (c) => (
                <div style={{ display: "flex", gap: 6 }}>
                  {c.moderation_status !== "approved" && (
                    <Button size="sm" variant="primary" onClick={() => moderateCollection(c.id, "approved")}>Freigeben</Button>
                  )}
                  {c.moderation_status !== "hidden" && (
                    <Button size="sm" variant="danger" onClick={() => moderateCollection(c.id, "hidden")}>Ausblenden</Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}

export function AdminWorkspace() {
  const [tab, setTab] = React.useState<"users" | "modules" | "standards" | "support" | "ops" | "safety" | "audit">("users");
  const [users, setUsers] = React.useState<any[]>([]);
  const [modules, setModules] = React.useState<any[]>([]);
  const [standards, setStandards] = React.useState<any[]>([]);
  const [tickets, setTickets] = React.useState<any[]>([]);
  const [ops, setOps] = React.useState<any>(null);
  const [rightsLog, setRightsLog] = React.useState<any[]>([]);
  const [safetyLog, setSafetyLog] = React.useState<any[]>([]);
  const [audit, setAudit] = React.useState<any[]>([]);
  const [msg, setMsg] = React.useState("");

  const loadTab = React.useCallback((active: typeof tab) => {
    setMsg("");
    if (active === "users") apiRequest("/admin/users").then((r) => setUsers(r.items || [])).catch((e) => setMsg(e.message));
    if (active === "modules") apiRequest("/admin/modules").then((r) => setModules(r.items || [])).catch((e) => setMsg(e.message));
    if (active === "standards") apiRequest("/admin/standards").then((r) => setStandards(r.items || [])).catch((e) => setMsg(e.message));
    if (active === "support") apiRequest("/admin/support/tickets").then((r) => setTickets(r.items || [])).catch((e) => setMsg(e.message));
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

  const changeRole = async (userId: string, role: "user" | "moderator" | "admin") => {
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(userId)}/role`, {
        method: "POST",
        body: JSON.stringify({ role, reason: "Rollenänderung über Admin-Konsole" }),
      });
      setMsg(`Rolle erfolgreich auf '${role}' geändert.`);
      loadTab("users");
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const toggleState = async (u: any) => {
    const nextState = u.account_state === "suspended" ? "active" : "suspended";
    try {
      await apiRequest(`/admin/users/${encodeURIComponent(u.id)}/state`, {
        method: "POST",
        body: JSON.stringify({ state: nextState, reason: "Statusänderung über Admin-Konsole" }),
      });
      setMsg(`Kontostatus für ${u.email} auf '${nextState}' gesetzt.`);
      loadTab("users");
    } catch (err: any) {
      setMsg(err.message);
    }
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
            ["support", "Support-Tickets"],
            ["ops", "Betrieb & Outbox"],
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
                  onChange={(e) => changeRole(u.id, e.target.value as "user" | "moderator" | "admin")}
                >
                  <option value="user">user</option>
                  <option value="moderator">moderator</option>
                  <option value="admin">admin</option>
                </select>
              ),
            },
            { key: "state", header: "Zustand", render: (u) => <Badge tone={u.account_state === "active" ? "ok" : "warn"}>{u.account_state}</Badge> },
            { key: "mfa", header: "MFA", render: (u) => <Badge tone={u.mfa_enabled ? "ok" : "neutral"}>{u.mfa_enabled ? "Aktiv" : "Aus"}</Badge> },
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

      {tab === "support" && (
        <DataTable
          rows={tickets}
          emptyText="Keine Support-Tickets vorhanden."
          columns={[
            { key: "id", header: "Ticket", render: (t) => <code>{String(t.id).slice(0, 8)}</code> },
            { key: "cat", header: "Kategorie", render: (t) => <Badge>{t.category}</Badge> },
            { key: "sub", header: "Betreff", render: (t) => <strong>{t.subject}</strong> },
            { key: "status", header: "Status", render: (t) => <Badge tone={t.status === "resolved" ? "ok" : "warn"}>{t.status}</Badge> },
          ]}
        />
      )}

      {tab === "ops" && ops && (
        <div style={{ display: "grid", gap: 14 }}>
          <div className="fnx-feature-grid" style={{ marginTop: 0 }}>
            {Object.entries(ops).map(([k, v]) => (
              <div key={k} className="fnx-feature-tile">
                <div style={{ fontSize: 12, color: "var(--fnx-text-muted)", textTransform: "uppercase" }}>{k}</div>
                <div className="fnx-tabular" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
                  {typeof v === "object" ? JSON.stringify(v) : String(v)}
                </div>
              </div>
            ))}
          </div>
          <Card>
            <details>
              <summary style={{ cursor: "pointer", fontWeight: 700 }}>Rohdaten (JSON)</summary>
              <pre style={{ margin: "12px 0 0", overflowX: "auto" }}>{JSON.stringify(ops, null, 2)}</pre>
            </details>
          </Card>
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
                { key: "time", header: "Zeit", render: (e) => new Date(e.created_at).toLocaleString("de-DE") },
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
                { key: "time", header: "Zeit", render: (r) => new Date(r.confirmed_at).toLocaleString("de-DE") },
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
