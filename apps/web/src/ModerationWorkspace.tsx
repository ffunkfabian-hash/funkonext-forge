import React from "react";
import { categoryLabel, moduleLabel, type GeometryResult, textLocale } from "@funkonext/contracts";
import { Viewport3D } from "@funkonext/ui";
import { Badge, Button, Card, DataTable, Dialog, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { AppealsPanel } from "./AppealsPanel.js";
import { useTextDraft } from "./member-parts.js";

type Tab = "queue" | "appeals" | "posts" | "collections" | "takedowns" | "safety";
type Tone = "ok" | "warn" | "error" | "neutral";

const CASE_STATES: Record<string, [string, Tone]> = {
  open: ["Offen", "warn"],
  claimed: ["In Arbeit", "warn"],
  in_review: ["In Prüfung", "warn"],
  awaiting_author: ["Wartet auf Mitglied", "neutral"],
  escalated: ["An die Leitung gegeben", "error"],
  decided: ["Entschieden", "ok"],
  closed: ["Geschlossen", "ok"],
};
const PRIORITIES: Record<string, [string, Tone]> = { urgent: ["Dringend", "error"], high: ["Hoch", "warn"], normal: ["Normal", "neutral"], low: ["Niedrig", "neutral"] };
const KINDS: Record<string, string> = {
  submission: "Einreichung",
  post: "Beitrag",
  comment: "Kommentar",
  make: "Nachdruck",
  collection: "Kollektion",
  user_collection_review: "Kollektion",
  profile: "Profil",
  catalog_model: "Katalogmodell",
};
const POST_STATES: Record<string, [string, Tone]> = { published: ["Sichtbar", "ok"], hidden: ["Ausgeblendet", "error"], withdrawn: ["Zurückgezogen", "neutral"] };
const COLLECTION_STATES: Record<string, [string, Tone]> = { approved: ["Freigegeben", "ok"], hidden: ["Ausgeblendet", "error"], under_review: ["In Prüfung", "warn"] };
const TAKEDOWN_REASONS: Record<string, string> = {
  trademark: "Markenrecht",
  copyright: "Urheberrecht",
  extremism: "Verfassungsfeindlich / Hass",
  illegal_content: "Rechtswidriger Inhalt",
  safety: "Produktsicherheit",
};
const SAFETY_LEVELS: Record<string, [string, Tone]> = { blocked: ["Blockiert", "error"], review_flag: ["Verdacht", "warn"] };

const isTakedown = (c: any) => String(c.category ?? "").startsWith("takedown:");
const isDone = (c: any) => ["decided", "closed"].includes(c.case_state);
const kindOf = (c: any) => (c.case_type === "submission" ? "Einreichung" : isTakedown(c) ? "Rechtsmeldung" : KINDS[c.category] ?? "Meldung");
const dateText = (iso: string) => new Date(iso).toLocaleString(textLocale(), { dateStyle: "short", timeStyle: "short" });

function StateBadge({ states, value, fallback }: { states: Record<string, [string, Tone]>; value: string; fallback?: string }) {
  const [label, tone] = states[value] ?? [fallback ?? value, "neutral" as Tone];
  return <Badge tone={tone}>{label}</Badge>;
}

/** Asks for the reason the member will read. */
function ReasonDialog({ draftKey, title, hint, confirmLabel, onConfirm, onClose }: {
  /** What the reason is about, so that a draft never turns up at something else */
  draftKey: string;
  title: string;
  hint: string;
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useTextDraft(`reason:${draftKey}`);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onConfirm(reason.trim());
      setReason("");
      onClose();
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Dialog onClose={() => { if (!busy) onClose(); }} labelledBy="fnx-reason-title" dismissOnBackdrop={!reason}>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <h2 id="fnx-reason-title" style={{ margin: 0, fontSize: 19, overflowWrap: "anywhere" }}>{title}</h2>
        <ParameterField id="mod-reason" label="Begründung" hint={hint}>
          <textarea id="mod-reason" className="fnx-textarea" required maxLength={500} readOnly={busy} value={reason} onChange={(e) => setReason(e.target.value)} />
        </ParameterField>
        {error && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{error}</p>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          <Button disabled={busy} onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="danger" disabled={busy || !reason.trim()}>{busy ? "Wird gespeichert …" : confirmLabel}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Shows what a case is about, with the model as it was handed in, and takes the decision. */
function CaseDialog({ caseId, checklist, onClose, onDecided, onStale }: { caseId: string; checklist: (moduleId: string) => Promise<any[]>; onClose: () => void; onDecided: (msg: string) => void; onStale: () => void }) {
  const [detail, setDetail] = React.useState<any>(null);
  const [geometry, setGeometry] = React.useState<GeometryResult | null>(null);
  const [previewError, setPreviewError] = React.useState("");
  const [items, setItems] = React.useState<any[]>([]);
  const [checked, setChecked] = React.useState<Record<string, boolean>>({});
  const [message, setMessage] = useTextDraft(`case:${caseId}`);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let alive = true;
    const path = `/moderation/cases/${encodeURIComponent(caseId)}`;
    apiRequest(path).then(
      (res) => {
        if (!alive) return;
        setDetail(res);
        if (!res.moduleId) return;
        apiRequest<GeometryResult>(`${path}/preview`, { method: "POST" }).then((g) => { if (alive) setGeometry(g); }, (err) => { if (alive) setPreviewError(err.message); });
        if (res.kind === "submission") checklist(res.moduleId).then((list) => { if (alive) setItems(list); }, () => {});
      },
      (err) => { if (alive) setError(err.message); }
    );
    return () => { alive = false; };
  }, [caseId, checklist]);

  const send = async (path: "decide" | "resolve", action: string, done: string) => {
    setBusy(true);
    setError("");
    try {
      await apiRequest(`/moderation/cases/${encodeURIComponent(caseId)}/${path}`, {
        method: "POST",
        body: JSON.stringify({
          expectedVersionCounter: detail.versionCounter,
          action,
          authorMessage: message.trim() || (action === "approve" ? "Dein Modell ist geprüft und jetzt in der Community sichtbar." : ""),
          ...(path === "decide" ? { checklist: checked } : {}),
        }),
      });
      setMessage("");
      onDecided(done);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
      if (err.status === 409) onStale();
    }
  };

  const decidable = detail && !detail.isOwn && !["decided", "closed"].includes(detail.caseState);
  const canHide = detail && ["post", "comment", "make", "collection"].includes(detail.kind);
  const missing = items.filter((i) => i.required && !checked[i.id]).length;
  const needsReason = !message.trim();

  return (
    <Dialog onClose={() => { if (!busy) onClose(); }} labelledBy="fnx-case-title" className="fnx-dialog--wide" dismissOnBackdrop={!message}>
      <div style={{ display: "grid", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <h2 id="fnx-case-title" style={{ margin: 0, fontSize: 20, overflowWrap: "anywhere" }} translate={detail?.title ? "no" : undefined}>{detail ? detail.title || KINDS[detail.kind] || "Fall" : "Fall wird geladen …"}</h2>
          <Button size="sm" aria-label="Schließen" disabled={busy} onClick={onClose}>✕</Button>
        </div>
        {detail && (
          <>
            <p style={{ margin: 0, color: "var(--fnx-text-muted)", fontSize: 14 }}>
              {KINDS[detail.kind] ?? "Meldung"} von <strong translate={detail.authorName ? "no" : undefined}>{detail.authorName || "gelöschtem Konto"}</strong> · {dateText(detail.createdAt)}
              {detail.moduleId ? ` · ${moduleLabel(detail.moduleId)}` : ""}
            </p>
            {detail.text && <p translate="no" style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detail.text}</p>}
            {detail.reports?.length > 0 && (
              <Card>
                <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>Meldungen ({detail.reports.length})</h3>
                <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, fontSize: 14 }}>
                  {detail.reports.map((r: any, i: number) => (
                    <li key={i} style={{ overflowWrap: "anywhere" }}><strong>{r.reason}</strong>{r.details && <span translate="no">: {r.details}</span>}</li>
                  ))}
                </ul>
              </Card>
            )}
            {detail.moduleId && (
              previewError ? <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>Vorschau nicht möglich: {previewError}</p>
                : geometry ? <div className="fnx-case-preview"><Viewport3D parts={geometry.parts ?? []} svgTopView={geometry.svgTopView} title={detail.title} /></div>
                  : <p style={{ margin: 0 }} role="status">Modell wird berechnet …</p>
            )}
            {decidable && items.length > 0 && (
              <fieldset style={{ margin: 0, padding: 12, border: "1px solid var(--fnx-border)", borderRadius: 10, display: "grid", gap: 8 }}>
                <legend style={{ fontWeight: 700, fontSize: 14 }}>Prüfliste</legend>
                {items.map((item) => (
                  <label key={item.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 14 }}>
                    <input type="checkbox" checked={Boolean(checked[item.id])} onChange={(e) => setChecked((c) => ({ ...c, [item.id]: e.target.checked }))} />
                    <span>{item.label}{item.required ? "" : " (freiwillig)"}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {detail.isOwn && <p style={{ margin: 0 }}>Das ist dein eigener Inhalt. Darüber muss jemand anderes entscheiden.</p>}
            {decidable && (
              <ParameterField id="case-message" label="Nachricht an das Mitglied" hint="Beim Ablehnen, Ausblenden und bei Änderungswünschen nötig. Das Mitglied kann dann Einspruch einlegen.">
                <textarea id="case-message" className="fnx-textarea" maxLength={500} readOnly={busy} value={message} onChange={(e) => setMessage(e.target.value)} />
              </ParameterField>
            )}
          </>
        )}
        {error && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{error}</p>}
        {decidable && detail.kind === "submission" && (
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {missing > 0 && <span style={{ fontSize: 13, color: "var(--fnx-text-muted)" }}>Zum Freigeben noch {missing} {missing === 1 ? "Punkt" : "Punkte"} prüfen</span>}
            <Button variant="danger" disabled={busy || needsReason} onClick={() => send("decide", "reject", "Einreichung abgelehnt.")}>Ablehnen</Button>
            <Button disabled={busy || needsReason} onClick={() => send("decide", "request_changes", "Änderungen angefragt.")}>Änderungen anfragen</Button>
            <Button variant="primary" disabled={busy || missing > 0} onClick={() => send("decide", "approve", "Einreichung freigegeben. Sie ist jetzt in der Community sichtbar.")}>Freigeben</Button>
          </div>
        )}
        {decidable && detail.kind !== "submission" && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
            <Button disabled={busy} onClick={() => send("resolve", "dismiss", "Meldung abgeschlossen: kein Verstoß.")}>Kein Verstoß</Button>
            {canHide && <Button variant="danger" disabled={busy || needsReason} onClick={() => send("resolve", "hide", "Inhalt ausgeblendet.")}>Ausblenden</Button>}
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function ModerationWorkspace() {
  const [tab, setTab] = React.useState<Tab>("queue");
  const [data, setData] = React.useState<Record<Tab, any[]>>({ queue: [], appeals: [], posts: [], collections: [], takedowns: [], safety: [] });
  const [loading, setLoading] = React.useState(true);
  const [showDone, setShowDone] = React.useState(false);
  const [openCase, setOpenCase] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState<React.ComponentProps<typeof ReasonDialog> | null>(null);
  const [msg, setMsg] = React.useState("");
  const [error, setError] = React.useState("");

  const load = React.useCallback(async () => {
    const paths: Record<Tab, string> = {
      queue: "/moderation/queue",
      appeals: "/moderation/appeals",
      posts: "/moderation/posts",
      collections: "/moderation/user-collections",
      takedowns: "/moderation/takedown-reports",
      safety: "/moderation/safety-events",
    };
    const results = await Promise.allSettled((Object.keys(paths) as Tab[]).map(async (id) => [id, (await apiRequest(paths[id])).items ?? []] as const));
    setData((old) => ({ ...old, ...Object.fromEntries(results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))) }));
    const failed = results.find((r) => r.status === "rejected");
    setError(failed ? `Ein Teil der Listen konnte nicht geladen werden: ${(failed as PromiseRejectedResult).reason.message}` : "");
    setLoading(false);
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  const checklist = React.useCallback(async (moduleId: string) => (await apiRequest(`/moderation/checklist/${encodeURIComponent(moduleId)}`)).items ?? [], []);

  const post = async (path: string, body: unknown, done: string) => {
    try {
      await apiRequest(path, { method: "POST", body: JSON.stringify(body) });
    } catch (err: any) {
      // Somebody else was faster: show how things stand now
      if (err.status === 409) await load();
      throw err;
    }
    setMsg(done);
    await load();
  };
  const act = async (path: string, body: unknown, done: string) => {
    setMsg("");
    try {
      await post(path, body, done);
    } catch (err: any) {
      setError(err.message);
    }
  };
  const ask = (props: Omit<React.ComponentProps<typeof ReasonDialog>, "onClose">) => {
    setMsg("");
    setAsking({ ...props, onClose: () => setAsking(null) });
  };

  const setPost = (p: any, state: "hidden" | "published", reason = "") =>
    [`/moderation/posts/${encodeURIComponent(p.id)}/visibility`, { state, reason }, state === "hidden" ? "Beitrag ausgeblendet." : "Beitrag ist wieder sichtbar."] as const;
  const setCollection = (c: any, status: "approved" | "hidden", reason: string) =>
    [`/moderation/user-collections/${encodeURIComponent(c.id)}/moderate`, { status, reason }, status === "hidden" ? "Kollektion ausgeblendet." : "Kollektion freigegeben."] as const;

  const openCases = data.queue.filter((c) => !isDone(c));
  const count = {
    appeals: data.appeals.filter((a) => a.state === "open").length,
    collections: data.collections.filter((c) => c.moderation_status === "under_review").length,
    takedowns: data.takedowns.filter((t) => t.status === "open").length,
    safety: data.safety.filter((s) => s.status === "logged").length,
  };
  const tabs: Array<[Tab, string]> = [
    ["queue", `Zu prüfen (${openCases.length})`],
    ["appeals", `Einsprüche (${count.appeals} offen)`],
    ["posts", "Beiträge"],
    ["collections", `Kollektionen (${count.collections} in Prüfung)`],
    ["takedowns", `Rechtsmeldungen (${count.takedowns} offen)`],
    ["safety", `Auffällige Eingaben (${count.safety} neu)`],
  ];
  const actions = (children: React.ReactNode) => <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{children}</div>;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Moderation</h1>
      <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>Einreichungen prüfen, Meldungen bearbeiten und Inhalte ausblenden.</p>
      <div className="fnx-tabs" role="tablist" aria-label="Moderationsbereiche">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" className="fnx-tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {msg && <Card role="status">{msg}</Card>}
      {error && <Card role="alert">{error}</Card>}
      {loading && <Card role="status">Wird geladen …</Card>}

      {!loading && tab === "queue" && (
        <>
          <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 14 }}>
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Auch entschiedene Fälle zeigen
          </label>
          <DataTable
            rows={showDone ? data.queue : openCases}
            emptyText="Alles geprüft. Zurzeit gibt es nichts zu tun."
            columns={[
              { key: "title", header: "Inhalt", render: (c) => <strong translate={c.target_title ? "no" : undefined} style={{ overflowWrap: "anywhere" }}>{c.target_title || kindOf(c)}</strong> },
              { key: "kind", header: "Art", render: (c) => <Badge>{kindOf(c)}</Badge> },
              { key: "why", header: "Grund", wideOnly: true, render: (c) => [...new Set((c.reports ?? []).map((r: any) => r.reason))].join(", ") || "—" },
              { key: "prio", header: "Dringlichkeit", wideOnly: true, render: (c) => <StateBadge states={PRIORITIES} value={c.priority} /> },
              { key: "state", header: "Stand", render: (c) => <StateBadge states={CASE_STATES} value={c.case_state} /> },
              { key: "time", header: "Eingang", wideOnly: true, render: (c) => dateText(c.created_at) },
              {
                key: "act",
                header: "Aktion",
                render: (c) =>
                  isTakedown(c)
                    ? <Button size="sm" onClick={() => setTab("takedowns")}>Zu den Rechtsmeldungen</Button>
                    : <Button size="sm" variant={isDone(c) ? "default" : "primary"} aria-label={`„${c.target_title || kindOf(c)}“ ansehen`} onClick={() => { setMsg(""); setOpenCase(c.id); }}>Ansehen</Button>,
              },
            ]}
          />
        </>
      )}

      {!loading && tab === "appeals" && (
        <AppealsPanel appeals={data.appeals} kindLabel={(kind) => KINDS[kind] ?? "Inhalt"} onDecided={(done) => { setMsg(done); void load(); }} onStale={() => void load()} />
      )}

      {!loading && tab === "posts" && (
        <DataTable
          rows={data.posts}
          emptyText="Noch keine Beiträge in der Community."
          columns={[
            { key: "title", header: "Beitrag", render: (p) => <strong translate="no" style={{ overflowWrap: "anywhere" }}>{p.title}</strong> },
            { key: "author", header: "Mitglied", render: (p) => <span translate="no">{p.authorName}</span> },
            { key: "cat", header: "Kategorie", wideOnly: true, render: (p) => categoryLabel(p.category) },
            { key: "rep", header: "Offene Meldungen", wideOnly: true, render: (p) => (p.openReports > 0 ? <Badge tone="warn">{p.openReports}</Badge> : "—") },
            { key: "state", header: "Stand", render: (p) => <StateBadge states={POST_STATES} value={p.publicationState} /> },
            {
              key: "act",
              header: "Aktion",
              render: (p) =>
                p.publicationState === "published" ? (
                  <Button size="sm" variant="danger" onClick={() => ask({
                    draftKey: `post:${p.id}`,
                    title: `„${p.title}“ ausblenden?`,
                    hint: "Das Mitglied bekommt diesen Text und kann Einspruch einlegen.",
                    confirmLabel: "Ausblenden",
                    onConfirm: (reason) => post(...setPost(p, "hidden", reason)),
                  })}>Ausblenden</Button>
                ) : p.publicationState === "hidden" ? (
                  <Button size="sm" onClick={() => act(...setPost(p, "published"))}>Wieder zeigen</Button>
                ) : "—",
            },
          ]}
        />
      )}

      {!loading && tab === "collections" && (
        <DataTable
          rows={data.collections}
          emptyText="Noch keine Kollektionen von Mitgliedern."
          columns={[
            { key: "title", header: "Kollektion", render: (c) => <><strong translate="no" style={{ overflowWrap: "anywhere" }}>{c.title}</strong>{c.description && <div style={{ fontSize: 13, color: "var(--fnx-text-muted)", overflowWrap: "anywhere" }}>{String(c.description).slice(0, 160)}</div>}</> },
            { key: "owner", header: "Mitglied", render: (c) => <span translate="no">{c.owner_name}</span> },
            { key: "vis", header: "Sichtbarkeit", wideOnly: true, render: (c) => <Badge>{c.visibility === "public" ? "Öffentlich" : "Privat"}</Badge> },
            { key: "mod", header: "Stand", render: (c) => <StateBadge states={COLLECTION_STATES} value={c.moderation_status} /> },
            {
              key: "act",
              header: "Aktion",
              render: (c) => actions(
                <>
                  {c.moderation_status !== "approved" && <Button size="sm" variant="primary" onClick={() => act(...setCollection(c, "approved", "Geprüft und freigegeben."))}>Freigeben</Button>}
                  {c.moderation_status !== "hidden" && (
                    <Button size="sm" variant="danger" onClick={() => ask({
                      draftKey: `collection:${c.id}`,
                      title: `„${c.title}“ ausblenden?`,
                      hint: "Das Mitglied bekommt diesen Text und kann Einspruch einlegen.",
                      confirmLabel: "Ausblenden",
                      onConfirm: (reason) => post(...setCollection(c, "hidden", reason)),
                    })}>Ausblenden</Button>
                  )}
                </>
              ),
            },
          ]}
        />
      )}

      {!loading && tab === "takedowns" && (
        <>
          <p style={{ margin: 0, fontSize: 14, color: "var(--fnx-text-muted)" }}>
            Meldungen nach dem Digital Services Act. Blende einen betroffenen Beitrag zuerst unter „Beiträge“ aus und schließe dann hier die Meldung ab.
          </p>
          <DataTable
            rows={data.takedowns}
            emptyText="Keine Rechtsmeldungen eingegangen."
            columns={[
              { key: "ref", header: "Aktenzeichen", render: (t) => <code>{t.reference_code}</code> },
              { key: "cat", header: "Grund", render: (t) => <Badge tone={t.reason_category === "extremism" ? "error" : "warn"}>{TAKEDOWN_REASONS[t.reason_category] ?? t.reason_category}</Badge> },
              { key: "target", header: "Betrifft", render: (t) => <span translate="no" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{t.target_url_or_slug}</span> },
              { key: "desc", header: "Begründung", render: (t) => <span translate="no" style={{ fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{t.description}</span> },
              { key: "rep", header: "Gemeldet von", wideOnly: true, render: (t) => <span style={{ overflowWrap: "anywhere" }}><strong translate="no">{t.reporter_name}</strong><br /><span translate="no">{t.reporter_email}</span></span> },
              {
                key: "act",
                header: "Aktion",
                render: (t) => {
                  if (t.status !== "open") return <Badge tone="ok">{t.status === "resolved" ? "Erledigt, Verstoß" : "Kein Verstoß"}</Badge>;
                  const close = (status: "resolved" | "rejected", title: string, confirmLabel: string) => () => ask({
                    draftKey: `takedown:${t.id}:${status}`,
                    title,
                    hint: "Wird bei der Meldung gespeichert.",
                    confirmLabel,
                    onConfirm: (resolutionNote) => post(`/moderation/takedown-reports/${encodeURIComponent(t.id)}/resolve`, { status, resolutionNote }, `Rechtsmeldung ${t.reference_code} abgeschlossen.`),
                  });
                  return actions(
                    <>
                      <Button size="sm" variant="primary" onClick={close("resolved", "Verstoß behoben?", "Als erledigt abschließen")}>Erledigt</Button>
                      <Button size="sm" onClick={close("rejected", "Kein Verstoß?", "Ohne Maßnahme abschließen")}>Kein Verstoß</Button>
                    </>
                  );
                },
              },
            ]}
          />
        </>
      )}

      {!loading && tab === "safety" && (
        <DataTable
          rows={data.safety}
          emptyText="Bisher keine auffälligen Eingaben."
          columns={[
            { key: "time", header: "Zeit", render: (e) => dateText(e.created_at) },
            { key: "sev", header: "Stufe", render: (e) => <StateBadge states={SAFETY_LEVELS} value={e.severity} fallback="Marken-Hinweis" /> },
            { key: "snip", header: "Eingabe", render: (e) => <code style={{ fontSize: 12, overflowWrap: "anywhere" }}>{e.snippet}</code> },
            { key: "rule", header: "Regel", wideOnly: true, render: (e) => <span><code>{e.matched_rule}</code> ({e.surface})</span> },
            { key: "actor", header: "Mitglied", wideOnly: true, render: (e) => (e.actor_name ? <span translate="no">{e.actor_name}</span> : "Gast") },
            {
              key: "act",
              header: "Aktion",
              render: (e) => {
                if (e.status !== "logged") return <Badge tone="ok">{e.status === "dismissed" ? "Fehlalarm" : "Geprüft"}</Badge>;
                const review = (status: "reviewed" | "dismissed") => () => act(`/moderation/safety-events/${encodeURIComponent(e.id)}/review`, { status }, "Eingabe abgehakt.");
                return actions(
                  <>
                    <Button size="sm" variant="primary" onClick={review("reviewed")}>Geprüft</Button>
                    <Button size="sm" onClick={review("dismissed")}>Fehlalarm</Button>
                  </>
                );
              },
            },
          ]}
        />
      )}

      {asking && <ReasonDialog {...asking} />}
      {openCase && (
        <CaseDialog
          caseId={openCase}
          checklist={checklist}
          onClose={() => setOpenCase(null)}
          onDecided={(done) => { setOpenCase(null); setMsg(done); void load(); }}
          onStale={() => void load()}
        />
      )}
    </div>
  );
}
