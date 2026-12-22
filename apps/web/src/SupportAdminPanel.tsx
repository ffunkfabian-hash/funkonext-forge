import React from "react";
import { Badge, Button, Card, DataTable, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { LoadState, dateText, useLoaded, useTextDraft } from "./member-parts.js";
import { useOnce } from "./once.js";
import { MAX_MESSAGE_CHARS, TicketState, TicketThread, type Ticket } from "./TicketThread.js";

interface TeamTicket extends Ticket {
  memberId: string;
  memberName: string;
  memberEmail: string;
  internalNotes: Array<{ authorName: string; note: string; createdAt: string }>;
}

const NEXT_STATES = [
  ["waiting_user", "Wartet auf Mitglied"],
  ["in_progress", "In Arbeit"],
  ["resolved", "Erledigt"],
  ["closed", "Abgeschlossen (keine Antwort mehr möglich)"],
] as const;

function TicketEditor({ ticket, onBack, onSaved }: { ticket: TeamTicket; onBack: () => void; onSaved: () => Promise<void> }) {
  const once = useOnce();
  const [reply, setReply] = useTextDraft(`team-reply:${ticket.id}`);
  const [note, setNote] = useTextDraft(`team-note:${ticket.id}`);
  const [status, setStatus] = React.useState<string>("waiting_user");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [done, setDone] = React.useState("");
  const heading = React.useRef<HTMLHeadingElement | null>(null);
  React.useEffect(() => { heading.current?.focus(); }, []);

  const send = (body: object, clear: () => void, message: string) =>
    void once("send", async () => {
      setBusy(true);
      setError("");
      setDone("");
      try {
        await apiRequest(`/admin/support/tickets/${encodeURIComponent(ticket.id)}/reply`, { method: "POST", body: JSON.stringify(body) });
        clear();
        setDone(message);
        await onSaved();
      } catch (err: any) {
        setError(err.message);
        // The new message has to be on screen before it can be answered
        if (err.code === "CORE.TICKET_CONFLICT") await onSaved();
      } finally {
        setBusy(false);
      }
    });

  return (
    <div className="fnx-stack">
      <div><Button size="sm" onClick={onBack}>← Alle Anfragen</Button></div>
      <Card>
        <div style={{ display: "grid", gap: 14 }}>
          <h2 ref={heading} tabIndex={-1} translate="no" style={{ margin: 0, fontSize: 20, overflowWrap: "anywhere" }}>{ticket.subject}</h2>
          <div className="fnx-meta-row">
            <TicketState status={ticket.status} viewer="team" />
            <span>{ticket.category}</span>
            <span translate="no" style={{ overflowWrap: "anywhere" }}>{ticket.memberName} · {ticket.memberEmail}</span>
          </div>
          {ticket.sharedProject && (
            <p style={{ margin: 0, fontSize: 14 }}>
              Mitgeschicktes Projekt: <a href={`/app/projects/${encodeURIComponent(ticket.sharedProject.id)}`} target="_blank" rel="noreferrer"><span translate="no">{ticket.sharedProject.title}</span></a>
            </p>
          )}
          <TicketThread ticket={ticket} viewer="team" />
          <p role="status" style={{ margin: 0 }}>{done}</p>
          {error && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{error}</p>}
          <form
            style={{ display: "grid", gap: 10 }}
            onSubmit={(e) => {
              e.preventDefault();
              send({ status, publicReply: reply.trim(), seenMessages: ticket.messages.length }, () => setReply(""), "Antwort gesendet.");
            }}
          >
            <ParameterField id="team-reply" label="Antwort an das Mitglied">
              <textarea id="team-reply" className="fnx-textarea" required maxLength={MAX_MESSAGE_CHARS} readOnly={busy} value={reply} onChange={(e) => setReply(e.target.value)} />
            </ParameterField>
            <ParameterField id="team-status" label="Stand danach">
              <select id="team-status" className="fnx-select" value={status} onChange={(e) => setStatus(e.target.value)}>
                {NEXT_STATES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </ParameterField>
            <div><Button type="submit" variant="primary" disabled={busy || !reply.trim()}>{busy ? "Wird gesendet …" : "Antwort senden"}</Button></div>
          </form>
        </div>
      </Card>
      <Card className="fnx-internal">
        <form
          style={{ display: "grid", gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            send({ internalNote: note.trim() }, () => setNote(""), "Notiz gespeichert.");
          }}
        >
          <h3 style={{ margin: 0, fontSize: 16 }}>Interne Notizen</h3>
          <p style={{ margin: 0, fontSize: 14 }}>Nur für das Team. Das Mitglied sieht sie nicht.</p>
          {ticket.internalNotes.length > 0 && (
            <ul className="fnx-plain-list" aria-label="Interne Notizen">
              {ticket.internalNotes.map((n, i) => (
                <li key={i}>
                  <div className="fnx-meta-row"><strong translate="no">{n.authorName}</strong><time dateTime={n.createdAt}>{dateText(n.createdAt)}</time></div>
                  <p className="fnx-user-text" translate="no">{n.note}</p>
                </li>
              ))}
            </ul>
          )}
          <ParameterField id="team-note" label="Neue Notiz">
            <textarea id="team-note" className="fnx-textarea" style={{ minHeight: 64 }} required maxLength={MAX_MESSAGE_CHARS} readOnly={busy} value={note} onChange={(e) => setNote(e.target.value)} />
          </ParameterField>
          <div><Button type="submit" disabled={busy || !note.trim()}>Notiz speichern</Button></div>
        </form>
      </Card>
    </div>
  );
}

/** All requests to the support, open ones first. */
export function SupportAdminPanel() {
  const { data, error, reload } = useLoaded<{ items: TeamTicket[] }>("/admin/support/tickets");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const items = data?.items ?? [];
  const open = items.find((t) => t.id === openId);
  return (
    <>
      <LoadState loading={!data} error={error} onRetry={() => void reload()} />
      {open && <TicketEditor key={open.id} ticket={open} onBack={() => { setOpenId(null); void reload(); }} onSaved={reload} />}
      {data && !open && (
        <DataTable
          rows={items}
          emptyText="Noch keine Anfragen an den Support."
          columns={[
            { key: "sub", header: "Betreff", render: (t) => <strong translate="no" style={{ overflowWrap: "anywhere" }}>{t.subject}</strong> },
            { key: "who", header: "Mitglied", wideOnly: true, render: (t) => <span translate="no">{t.memberName}</span> },
            { key: "cat", header: "Thema", wideOnly: true, render: (t) => <Badge>{t.category}</Badge> },
            { key: "status", header: "Stand", render: (t) => <TicketState status={t.status} viewer="team" /> },
            { key: "time", header: "Zuletzt", wideOnly: true, render: (t) => dateText(t.updatedAt) },
            { key: "act", header: "Aktion", render: (t) => <Button size="sm" variant={t.status === "open" ? "primary" : "default"} aria-label={`Anfrage „${t.subject}“ öffnen`} onClick={() => setOpenId(t.id)}>Öffnen</Button> },
          ]}
        />
      )}
    </>
  );
}
