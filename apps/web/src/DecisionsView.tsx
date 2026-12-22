import React from "react";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { AppLink, LoadState, dateText, useLoaded, useTextDraft } from "./member-parts.js";
import { useOnce } from "./once.js";

interface Decision {
  decisionId: string;
  kind: string;
  title: string;
  text: string;
  contentState: string;
  action: string;
  message: string;
  decidedAt: string;
  canAppeal: boolean;
  appeal: { state: "open" | "upheld" | "overturned" | "closed"; reason: string; filedAt: string; answer: string; answeredAt: string | null } | null;
}

interface Decisions {
  items: Decision[];
  restrictions: Array<{ id: string; scopes: string[]; reason: string; endsAt: string }>;
  maxAppealChars: number;
}

const KINDS: Record<string, string> = {
  submission: "Einreichung",
  post: "Beitrag",
  comment: "Kommentar",
  make: "Nachdruck",
  collection: "Kollektion",
  profile: "Profil",
};
export const DECISION_LABELS: Record<string, [string, "ok" | "warn" | "error"]> = {
  approve: ["Freigegeben", "ok"],
  show: ["Wieder sichtbar gemacht", "ok"],
  reject: ["Abgelehnt", "error"],
  hide: ["Ausgeblendet", "error"],
  request_changes: ["Änderungen gewünscht", "warn"],
  escalate: ["Wird genauer geprüft", "warn"],
};
const SCOPES: Record<string, string> = {
  community_submit: "Modelle einreichen",
  community_comment: "Kommentare schreiben",
  community_post: "Kollektionen anlegen und Nachdrucke zeigen",
};

function AppealForm({ decision, userId, maxChars, onFiled }: { decision: Decision; userId: string; maxChars: number; onFiled: () => Promise<void> }) {
  const once = useOnce();
  const [text, setText] = useTextDraft(`appeal:${userId}:${decision.decisionId}`);
  const [open, setOpen] = React.useState(Boolean(text));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const id = `appeal-${decision.decisionId}`;

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    void once("appeal", async () => {
      setBusy(true);
      setError("");
      try {
        await apiRequest("/community/appeals", { method: "POST", body: JSON.stringify({ decisionId: decision.decisionId, reason: text.trim() }) });
        setText("");
        await onFiled();
      } catch (err: any) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    });
  };

  if (!open) {
    return (
      <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
        <p style={{ margin: 0, fontSize: 14 }}>Du siehst das anders? Dann prüft eine andere Person die Entscheidung noch einmal.</p>
        <Button size="sm" onClick={() => setOpen(true)}>Einspruch einlegen</Button>
      </div>
    );
  }
  return (
    <form onSubmit={send} style={{ display: "grid", gap: 10 }}>
      <ParameterField id={id} label="Warum soll die Entscheidung geändert werden?" hint="Du kannst zu jeder Entscheidung nur einmal Einspruch einlegen.">
        <textarea id={id} className="fnx-textarea" required autoFocus maxLength={maxChars} value={text} onChange={(e) => setText(e.target.value)} />
      </ParameterField>
      {error && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{error}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button type="submit" variant="primary" disabled={busy || !text.trim()}>{busy ? "Wird gesendet …" : "Einspruch senden"}</Button>
        <Button disabled={busy} onClick={() => { setText(""); setOpen(false); }}>Abbrechen</Button>
      </div>
    </form>
  );
}

function AppealStatus({ appeal }: { appeal: NonNullable<Decision["appeal"]> }) {
  return (
    <div className="fnx-inset">
      <div className="fnx-meta-row">
        <strong>Dein Einspruch</strong>
        {appeal.state === "open" && <Badge tone="warn">Wird geprüft</Badge>}
        {appeal.state === "overturned" && <Badge tone="ok">Erfolgreich</Badge>}
        {appeal.state === "upheld" && <Badge tone="error">Abgelehnt</Badge>}
        {appeal.state === "closed" && <Badge>Geschlossen</Badge>}
        <time dateTime={appeal.filedAt}>{dateText(appeal.filedAt)}</time>
      </div>
      <p className="fnx-user-text" translate="no">{appeal.reason}</p>
      {appeal.answeredAt && (
        <>
          <div className="fnx-meta-row">
            <strong>Antwort des Teams</strong>
            <time dateTime={appeal.answeredAt}>{dateText(appeal.answeredAt)}</time>
          </div>
          <p className="fnx-user-text">{appeal.answer}</p>
        </>
      )}
    </div>
  );
}

/** What the moderation decided about the member's own content, and where to appeal against it. */
export function DecisionsView({ userId, focusId, onNavigate }: { userId: string; focusId: string | null; onNavigate: (path: string) => void }) {
  const { data, error, reload } = useLoaded<Decisions>("/community/decisions/own");
  const [message, setMessage] = React.useState("");
  const focused = React.useRef<HTMLHeadingElement | null>(null);
  const loaded = Boolean(data);

  React.useEffect(() => {
    if (!loaded || !focusId) return;
    focused.current?.scrollIntoView({ block: "center" });
    focused.current?.focus({ preventScroll: true });
  }, [loaded, focusId]);

  return (
    <div className="fnx-stack">
      <div><AppLink to="/app/community" onNavigate={onNavigate}>← Zur Community</AppLink></div>
      <h1 style={{ margin: 0 }}>Entscheidungen zu deinen Inhalten</h1>
      <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>Hier steht, was die Moderation zu deinen Inhalten entschieden hat. Gegen eine Ablehnung kannst du Einspruch einlegen.</p>
      <p role="status" style={{ margin: 0 }}>{message}</p>
      <LoadState loading={!data} error={error} onRetry={() => void reload()} />
      {data?.restrictions.map((r) => (
        <Card key={r.id}>
          <h2 className="fnx-item-title">{`Eingeschränkt bis ${dateText(r.endsAt)}`}</h2>
          <p style={{ margin: "0 0 6px" }}>Das geht in dieser Zeit nicht:</p>
          <ul style={{ margin: "0 0 8px", paddingLeft: 20 }}>{r.scopes.map((s) => <li key={s}>{SCOPES[s] ?? s}</li>)}</ul>
          <p translate="no" className="fnx-user-text">{r.reason}</p>
          <p style={{ margin: 0, fontSize: 14 }}>
            Du hast Fragen dazu? <AppLink to="/app/support" onNavigate={onNavigate}>Schreib dem Support.</AppLink>
          </p>
        </Card>
      ))}
      {data && data.items.length === 0 && <Card><p style={{ margin: 0 }}>Zu deinen Inhalten gibt es noch keine Entscheidungen.</p></Card>}
      {data && data.items.length > 0 && (
        <ul className="fnx-plain-list">
          {data.items.map((d) => {
            const [label, tone] = DECISION_LABELS[d.action] ?? [d.action, "warn" as const];
            const isTarget = d.decisionId === focusId;
            const mayResubmit = d.kind === "submission" && ["reject", "request_changes"].includes(d.action) && d.contentState !== "published" && d.contentState !== "deleted";
            return (
              <li key={d.decisionId}>
                <Card className={isTarget ? "fnx-card--unread" : ""}>
                  <div style={{ display: "grid", gap: 10 }}>
                    <div className="fnx-meta-row">
                      <Badge tone={tone}>{label}</Badge>
                      <span>{KINDS[d.kind] ?? "Inhalt"}</span>
                      <time dateTime={d.decidedAt}>{dateText(d.decidedAt)}</time>
                    </div>
                    <h2 className="fnx-item-title" ref={isTarget ? focused : undefined} tabIndex={isTarget ? -1 : undefined} style={{ margin: 0 }}>
                      {d.title ? <span translate="no">{d.title}</span> : d.contentState === "deleted" ? "Gelöschter Inhalt" : KINDS[d.kind] ?? "Inhalt"}
                    </h2>
                    {d.text && <blockquote className="fnx-user-text fnx-quote" translate="no">{d.text}</blockquote>}
                    {d.message && <p className="fnx-user-text" translate="no">{d.message}</p>}
                    {mayResubmit && (
                      <p style={{ margin: 0, fontSize: 14 }}>
                        Du kannst dein Modell ändern und neu einreichen. <AppLink to="/app/profile?tab=share" onNavigate={onNavigate}>Zum Einreichen</AppLink>
                      </p>
                    )}
                    {d.appeal && <AppealStatus appeal={d.appeal} />}
                    {d.canAppeal && (
                      <AppealForm
                        decision={d}
                        userId={userId}
                        maxChars={data.maxAppealChars}
                        onFiled={async () => {
                          setMessage("Dein Einspruch ist angekommen. Du bekommst eine Benachrichtigung, sobald darüber entschieden ist.");
                          await reload();
                        }}
                      />
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
