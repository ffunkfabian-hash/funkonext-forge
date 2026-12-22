import React from "react";
import type { GeometryResult } from "@funkonext/contracts";
import { Viewport3D } from "@funkonext/ui";
import { Badge, Button, Card, DataTable, Dialog, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { DECISION_LABELS } from "./DecisionsView.js";
import { dateText, useTextDraft } from "./member-parts.js";
import { useOnce } from "./once.js";

export interface Appeal {
  appealId: string;
  state: "open" | "upheld" | "overturned" | "closed";
  appellantName: string;
  reason: string;
  filedAt: string;
  answer: string;
  answeredAt: string | null;
  caseId: string;
  kind: string;
  title: string;
  text: string;
  hasModel: boolean;
  contentState: string;
  decision: { action: string; message: string; internalNote: string; decidedAt: string };
  conflict: "appellant" | "decider" | null;
  alsoDecided: boolean;
  vagueNotices: string[];
  effectIfGranted: "restored" | "review" | "resubmit" | "visible" | "still_hidden" | "gone" | null;
}

const EFFECTS: Record<NonNullable<Appeal["effectIfGranted"]>, string> = {
  restored: "Gibst du dem Einspruch statt, ist der Inhalt sofort wieder sichtbar.",
  review: "Das Mitglied hat den Inhalt seit der ersten Entscheidung geändert. Gibst du dem Einspruch statt, kommt er noch einmal zur Prüfung und ist erst danach wieder sichtbar.",
  resubmit: "Gibst du dem Einspruch statt, kann das Mitglied sein Modell neu einreichen. Es wird nicht von selbst veröffentlicht.",
  visible: "Der Inhalt ist schon wieder sichtbar.",
  still_hidden: "Der Inhalt bleibt auch dann ausgeblendet, wenn du dem Einspruch stattgibst. Es gibt dazu noch eine andere Entscheidung oder eine Rechtsmeldung.",
  gone: "Der Inhalt wurde inzwischen zurückgezogen oder gelöscht.",
};
const CONFLICTS: Record<NonNullable<Appeal["conflict"]>, string> = {
  appellant: "Das ist dein eigener Einspruch. Darüber muss jemand anderes entscheiden.",
  decider: "Die erste Entscheidung kam von dir. Über den Einspruch muss jemand anderes entscheiden.",
};
const APPEAL_STATES: Record<Appeal["state"], [string, "ok" | "warn" | "error" | "neutral"]> = {
  open: ["Offen", "warn"],
  upheld: ["Abgelehnt", "error"],
  overturned: ["Stattgegeben", "ok"],
  closed: ["Geschlossen", "neutral"],
};

function AppealDialog({ appeal, kindLabel, onClose, onDecided, onStale }: { appeal: Appeal; kindLabel: string; onClose: () => void; onDecided: (done: string) => void; onStale: () => void }) {
  const once = useOnce();
  const [note, setNote] = useTextDraft(`appeal-answer:${appeal.appealId}`);
  const [internalNote, setInternalNote] = useTextDraft(`appeal-note:${appeal.appealId}`);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [geometry, setGeometry] = React.useState<GeometryResult | null>(null);
  const [previewError, setPreviewError] = React.useState("");
  const [decisionLabel, decisionTone] = DECISION_LABELS[appeal.decision.action] ?? [appeal.decision.action, "warn" as const];

  React.useEffect(() => {
    if (!appeal.hasModel) return;
    let alive = true;
    apiRequest<GeometryResult>(`/moderation/cases/${encodeURIComponent(appeal.caseId)}/preview`, { method: "POST" }).then(
      (g) => { if (alive) setGeometry(g); },
      (err) => { if (alive) setPreviewError(err.message); }
    );
    return () => { alive = false; };
  }, [appeal]);

  const decide = (outcome: "upheld" | "overturned") =>
    void once("decide", async () => {
      setBusy(true);
      setError("");
      try {
        const res = await apiRequest(`/moderation/appeals/${encodeURIComponent(appeal.appealId)}/decide`, {
          method: "POST",
          body: JSON.stringify({ outcome, decisionNote: note.trim(), internalNote: internalNote.trim() }),
        });
        setNote("");
        setInternalNote("");
        onDecided(
          outcome === "upheld" ? "Einspruch abgelehnt."
            : res.effect === "restored" ? "Einspruch stattgegeben. Der Inhalt ist wieder sichtbar."
              : res.effect === "review" ? "Einspruch stattgegeben. Der geänderte Inhalt steht jetzt unter „Zu prüfen“."
                : "Einspruch stattgegeben."
        );
      } catch (err: any) {
        setError(err.message);
        setBusy(false);
        if (err.status === 409) onStale();
      }
    });

  const close = () => { if (!busy) onClose(); };
  return (
    // A click beside the dialog must not throw away a written answer
    <Dialog onClose={close} labelledBy="fnx-appeal-title" className="fnx-dialog--wide" dismissOnBackdrop={!note && !internalNote}>
      <div style={{ display: "grid", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <h2 id="fnx-appeal-title" style={{ margin: 0, fontSize: 20, overflowWrap: "anywhere" }}>{appeal.title ? `Einspruch zu „${appeal.title}“` : "Einspruch"}</h2>
          <Button size="sm" aria-label="Schließen" disabled={busy} onClick={close}>✕</Button>
        </div>
        <div className="fnx-inset">
          <div className="fnx-meta-row">
            <strong translate="no">{appeal.appellantName}</strong>
            <time dateTime={appeal.filedAt}>{dateText(appeal.filedAt)}</time>
          </div>
          <p className="fnx-user-text" translate="no">{appeal.reason}</p>
        </div>
        <section aria-labelledby="appeal-original">
          <h3 id="appeal-original" style={{ margin: "0 0 8px", fontSize: 15 }}>Erste Entscheidung</h3>
          <div className="fnx-meta-row">
            <Badge tone={decisionTone}>{decisionLabel}</Badge>
            <time dateTime={appeal.decision.decidedAt}>{dateText(appeal.decision.decidedAt)}</time>
          </div>
          <p className="fnx-user-text">{appeal.decision.message || "Ohne Nachricht an das Mitglied."}</p>
          {appeal.decision.internalNote && <p className="fnx-user-text fnx-internal"><strong>Nur fürs Team:</strong> <span translate="no">{appeal.decision.internalNote}</span></p>}
        </section>
        <section aria-labelledby="appeal-content">
          <h3 id="appeal-content" style={{ margin: "0 0 8px", fontSize: 15 }}>{kindLabel}</h3>
          {appeal.contentState === "deleted"
            ? <p style={{ margin: 0 }}>Der Inhalt wurde inzwischen gelöscht.</p>
            : appeal.text ? <p className="fnx-user-text" translate="no">{appeal.text}</p> : null}
          {appeal.hasModel && (
            previewError ? <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>Vorschau nicht möglich: {previewError}</p>
              : geometry ? <div className="fnx-case-preview"><Viewport3D parts={geometry.parts ?? []} svgTopView={geometry.svgTopView} title={appeal.title} /></div>
                : <p style={{ margin: 0 }} role="status">Modell wird berechnet …</p>
          )}
        </section>
        {appeal.state !== "open" && (
          <div className="fnx-inset">
            <div className="fnx-meta-row">
              <strong>Antwort an das Mitglied</strong>
              <Badge tone={APPEAL_STATES[appeal.state][1]}>{APPEAL_STATES[appeal.state][0]}</Badge>
            </div>
            <p className="fnx-user-text">{appeal.answer}</p>
          </div>
        )}
        {appeal.state === "open" && appeal.conflict && <p style={{ margin: 0 }}>{CONFLICTS[appeal.conflict]}</p>}
        {appeal.state === "open" && !appeal.conflict && (
          <>
            {appeal.effectIfGranted && <p style={{ margin: 0 }}>{EFFECTS[appeal.effectIfGranted]}</p>}
            {appeal.alsoDecided && <p style={{ margin: 0 }}>Du hast über diesen Inhalt schon einmal entschieden. Überlass den Einspruch möglichst jemand anderem.</p>}
            {appeal.vagueNotices.length > 0 && (
              <div className="fnx-inset" role="note">
                <p style={{ margin: 0 }}>Es gibt offene Rechtsmeldungen ohne genaue Adresse. Prüfe zuerst, ob eine davon diesen Inhalt meint:</p>
                <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                  {appeal.vagueNotices.map((target, i) => <li key={i} translate="no" style={{ overflowWrap: "anywhere" }}>{target}</li>)}
                </ul>
              </div>
            )}
            <ParameterField id="appeal-note" label="Antwort an das Mitglied" hint="Begründe kurz, warum du so entscheidest.">
              <textarea id="appeal-note" className="fnx-textarea" required maxLength={2000} readOnly={busy} value={note} onChange={(e) => setNote(e.target.value)} />
            </ParameterField>
            <ParameterField id="appeal-internal" label="Interne Notiz (freiwillig)" hint="Nur für das Team. Das Mitglied sieht sie nicht.">
              <textarea id="appeal-internal" className="fnx-textarea" style={{ minHeight: 64 }} maxLength={2000} readOnly={busy} value={internalNote} onChange={(e) => setInternalNote(e.target.value)} />
            </ParameterField>
            {error && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{error}</p>}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
              <Button variant="danger" disabled={busy || !note.trim()} onClick={() => decide("upheld")}>Einspruch ablehnen</Button>
              <Button variant="primary" disabled={busy || !note.trim()} onClick={() => decide("overturned")}>Einspruch stattgeben</Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

export function AppealsPanel({ appeals, kindLabel, onDecided, onStale }: { appeals: Appeal[]; kindLabel: (kind: string) => string; onDecided: (done: string) => void; onStale: () => void }) {
  const [showDone, setShowDone] = React.useState(false);
  const [open, setOpen] = React.useState<Appeal | null>(null);
  return (
    <>
      <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 14 }}>
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Auch entschiedene Einsprüche zeigen
      </label>
      <DataTable
        rows={showDone ? appeals : appeals.filter((a) => a.state === "open")}
        emptyText="Keine offenen Einsprüche."
        columns={[
          { key: "title", header: "Inhalt", render: (a) => <strong translate={a.title ? "no" : undefined} style={{ overflowWrap: "anywhere" }}>{a.title || kindLabel(a.kind)}</strong> },
          { key: "kind", header: "Art", wideOnly: true, render: (a) => <Badge>{kindLabel(a.kind)}</Badge> },
          { key: "who", header: "Mitglied", wideOnly: true, render: (a) => <span translate="no">{a.appellantName}</span> },
          { key: "time", header: "Eingang", wideOnly: true, render: (a) => dateText(a.filedAt) },
          { key: "state", header: "Stand", render: (a) => <Badge tone={APPEAL_STATES[a.state][1]}>{APPEAL_STATES[a.state][0]}</Badge> },
          {
            key: "act",
            header: "Aktion",
            render: (a) => (
              <Button size="sm" variant={a.state === "open" && !a.conflict ? "primary" : "default"} aria-label={`Einspruch zu ${a.title || kindLabel(a.kind)} ansehen`} onClick={() => setOpen(a)}>Ansehen</Button>
            ),
          },
        ]}
      />
      {open && <AppealDialog appeal={open} kindLabel={kindLabel(open.kind)} onClose={() => setOpen(null)} onDecided={(done) => { setOpen(null); onDecided(done); }} onStale={onStale} />}
    </>
  );
}
