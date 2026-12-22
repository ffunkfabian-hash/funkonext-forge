import React from "react";
import { Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { AppLink, LoadState, dateText, useLoaded, useTextDraft } from "./member-parts.js";
import { useOnce } from "./once.js";
import { MAX_MESSAGE_CHARS, TicketState, TicketThread, type Ticket } from "./TicketThread.js";

const CATEGORIES = ["Frage zur Bedienung", "Etwas funktioniert nicht", "Druck und Maße", "Konto und Anmeldung", "Community und Moderation", "Sonstiges"];

const ticketPath = (id: string) => `/app/support?id=${encodeURIComponent(id)}`;

function NewTicket({ userId, canShare, onCreated, onCancel }: { userId: string; canShare: boolean; onCreated: (id: string) => Promise<void>; onCancel?: () => void }) {
  const once = useOnce();
  const [category, setCategory] = React.useState(CATEGORIES[0]!);
  const [subject, setSubject] = useTextDraft(`ticket-subject:${userId}`);
  const [body, setBody] = useTextDraft(`ticket-body:${userId}`);
  const [projectId, setProjectId] = React.useState("");
  const [projects, setProjects] = React.useState<Array<{ id: string; title: string }>>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!canShare) return;
    let alive = true;
    // Without the list the form still works
    apiRequest("/projects").then((r) => { if (alive) setProjects(r.items ?? []); }, () => {});
    return () => { alive = false; };
  }, [canShare]);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    void once("create", async () => {
      setBusy(true);
      setError("");
      try {
        const res = await apiRequest("/support/tickets", {
          method: "POST",
          body: JSON.stringify({ category, subject: subject.trim(), body: body.trim(), ...(projectId ? { shareProjectId: projectId } : {}) }),
        });
        setSubject("");
        setBody("");
        await onCreated(res.ticketId);
      } catch (err: any) {
        setError(err.message);
        setBusy(false);
      }
    });
  };

  return (
    <Card>
      <form onSubmit={send} style={{ display: "grid", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 19 }}>Neue Anfrage</h2>
        <ParameterField id="ticket-category" label="Worum geht es?">
          <select id="ticket-category" className="fnx-select" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </ParameterField>
        <ParameterField id="ticket-subject" label="Betreff">
          <input id="ticket-subject" className="fnx-input" required maxLength={200} readOnly={busy} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </ParameterField>
        <ParameterField id="ticket-body" label="Deine Nachricht" hint="Beschreibe kurz, was du gemacht hast und was passiert ist. Schreib hier kein Passwort hinein.">
          <textarea id="ticket-body" className="fnx-textarea" style={{ minHeight: 140 }} required maxLength={MAX_MESSAGE_CHARS} readOnly={busy} value={body} onChange={(e) => setBody(e.target.value)} />
        </ParameterField>
        {projects.length > 0 && (
          <ParameterField id="ticket-project" label="Projekt mitschicken (freiwillig)" hint="Das Support-Team darf dieses Projekt ansehen, bis die Anfrage abgeschlossen ist.">
            <select id="ticket-project" className="fnx-select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Kein Projekt</option>
              {projects.map((p) => <option key={p.id} value={p.id} translate="no">{p.title}</option>)}
            </select>
          </ParameterField>
        )}
        {error && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{error}</p>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Button type="submit" variant="primary" disabled={busy || !subject.trim() || !body.trim()}>{busy ? "Wird gesendet …" : "Anfrage senden"}</Button>
          {onCancel && <Button disabled={busy} onClick={onCancel}>Abbrechen</Button>}
        </div>
      </form>
    </Card>
  );
}

function TicketDetail({ ticket, userId, onChanged, onNavigate, onNew }: { ticket: Ticket; userId: string; onChanged: (ticket: Ticket) => void; onNavigate: (path: string) => void; onNew: () => void }) {
  const once = useOnce();
  const [text, setText] = useTextDraft(`ticket-reply:${userId}:${ticket.id}`);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [sent, setSent] = React.useState("");
  const heading = React.useRef<HTMLHeadingElement | null>(null);
  React.useEffect(() => { heading.current?.focus(); }, []);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    void once("reply", async () => {
      setBusy(true);
      setError("");
      setSent("");
      try {
        const res = await apiRequest<{ ticket: Ticket }>(`/support/tickets/${encodeURIComponent(ticket.id)}/messages`, { method: "POST", body: JSON.stringify({ body: text.trim() }) });
        setText("");
        onChanged(res.ticket);
        setSent("Deine Antwort ist angekommen.");
      } catch (err: any) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    });
  };

  return (
    <>
      <div><AppLink to="/app/support" onNavigate={onNavigate}>← Alle Anfragen</AppLink></div>
      <Card>
        <div style={{ display: "grid", gap: 14 }}>
          <h2 ref={heading} tabIndex={-1} translate="no" style={{ margin: 0, fontSize: 20, overflowWrap: "anywhere" }}>{ticket.subject}</h2>
          <div className="fnx-meta-row">
            <TicketState status={ticket.status} viewer="member" />
            <span>{ticket.category}</span>
          </div>
          {ticket.sharedProject && (
            <p style={{ margin: 0, fontSize: 14 }}>
              Mitgeschicktes Projekt: <AppLink to={`/app/projects/${encodeURIComponent(ticket.sharedProject.id)}`} onNavigate={onNavigate}><span translate="no">{ticket.sharedProject.title}</span></AppLink>
            </p>
          )}
          <TicketThread ticket={ticket} viewer="member" />
          <p role="status" style={{ margin: 0 }}>{sent}</p>
          {ticket.status === "closed" ? (
            <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
              <p style={{ margin: 0 }}>Diese Anfrage ist abgeschlossen. Hast du noch eine Frage, schreib uns einfach neu.</p>
              <Button size="sm" onClick={onNew}>Neue Anfrage</Button>
            </div>
          ) : (
            <form onSubmit={send} style={{ display: "grid", gap: 10 }}>
              <ParameterField id="ticket-reply" label="Deine Antwort">
                <textarea id="ticket-reply" className="fnx-textarea" required maxLength={MAX_MESSAGE_CHARS} readOnly={busy} value={text} onChange={(e) => setText(e.target.value)} />
              </ParameterField>
              {error && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{error}</p>}
              <div><Button type="submit" variant="primary" disabled={busy || !text.trim()}>{busy ? "Wird gesendet …" : "Antwort senden"}</Button></div>
            </form>
          )}
        </div>
      </Card>
    </>
  );
}

export function SupportView({ userId, openId, canShare, onNavigate }: { userId: string; openId: string | null; canShare: boolean; onNavigate: (path: string) => void }) {
  const { data, setData, error, reload } = useLoaded<{ items: Ticket[] }>("/support/tickets");
  const [writing, setWriting] = React.useState(false);
  const items = data?.items ?? [];
  const open = openId ? items.find((t) => t.id === openId) : undefined;

  // A notification may lead here while the page is already open
  const known = React.useRef(openId);
  React.useEffect(() => {
    if (known.current !== openId && openId) void reload();
    known.current = openId;
  }, [openId, reload]);

  return (
    <div className="fnx-stack">
      <div className="fnx-page-head">
        <h1>Support</h1>
        {data && items.length > 0 && !writing && !open && <Button variant="primary" onClick={() => setWriting(true)}>Neue Anfrage</Button>}
      </div>
      <LoadState loading={!data} error={error} onRetry={() => void reload()} />
      {data && openId && !open && <Card role="status">Diese Anfrage gibt es nicht. Hier siehst du alle deine Anfragen.</Card>}
      {open && !writing && (
        <TicketDetail
          key={open.id}
          ticket={open}
          userId={userId}
          onChanged={(ticket) => setData((old) => old && { items: [ticket, ...old.items.filter((t) => t.id !== ticket.id)] })}
          onNavigate={onNavigate}
          onNew={() => { setWriting(true); onNavigate("/app/support"); }}
        />
      )}
      {data && !open && items.length === 0 && <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>Du hast eine Frage oder etwas klappt nicht? Schreib uns. Die Antwort findest du dann hier.</p>}
      {data && (writing || (items.length === 0 && !open)) && (
        <NewTicket
          userId={userId}
          canShare={canShare}
          onCreated={async (id) => { await reload(); setWriting(false); onNavigate(ticketPath(id)); }}
          onCancel={items.length > 0 ? () => setWriting(false) : undefined}
        />
      )}
      {!open && !writing && items.length > 0 && (
        <ul className="fnx-plain-list">
          {items.map((t) => (
            <li key={t.id}>
              <Card>
                <h2 className="fnx-item-title"><AppLink to={ticketPath(t.id)} onNavigate={onNavigate}><span translate="no">{t.subject}</span></AppLink></h2>
                <div className="fnx-meta-row">
                  <TicketState status={t.status} viewer="member" />
                  <time dateTime={t.updatedAt}>{`Zuletzt ${dateText(t.updatedAt)}`}</time>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
