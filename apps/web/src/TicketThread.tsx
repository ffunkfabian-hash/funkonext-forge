import { Badge } from "@funkonext/ui/primitives";
import { dateText } from "./member-parts.js";

export interface Ticket {
  id: string;
  category: string;
  subject: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  sharedProject: { id: string; title: string } | null;
  messages: Array<{ from: "member" | "support"; body: string; createdAt: string }>;
}

/** Longest message in either direction */
export const MAX_MESSAGE_CHARS = 5000;

const STATES: Record<string, { member: string; team: string; tone: "ok" | "warn" | "neutral" }> = {
  open: { member: "Wartet auf unsere Antwort", team: "Offen", tone: "warn" },
  in_progress: { member: "Wir kümmern uns darum", team: "In Arbeit", tone: "warn" },
  waiting_user: { member: "Wartet auf deine Antwort", team: "Wartet auf Mitglied", tone: "neutral" },
  resolved: { member: "Erledigt", team: "Erledigt", tone: "ok" },
  closed: { member: "Abgeschlossen", team: "Abgeschlossen", tone: "neutral" },
};

export function TicketState({ status, viewer }: { status: string; viewer: "member" | "team" }) {
  const state = STATES[status];
  return <Badge tone={state?.tone}>{state?.[viewer] ?? status}</Badge>;
}

export function TicketThread({ ticket, viewer }: { ticket: Ticket; viewer: "member" | "team" }) {
  const names = viewer === "member" ? { member: "Du", support: "Support" } : { member: "Mitglied", support: "Support" };
  return (
    <ol className="fnx-plain-list" aria-label="Verlauf">
      {ticket.messages.map((m, i) => (
        <li key={i} className={`fnx-inset${m.from === "support" ? " fnx-inset--support" : ""}`}>
          <div className="fnx-meta-row">
            <strong>{names[m.from]}</strong>
            <time dateTime={m.createdAt}>{dateText(m.createdAt)}</time>
          </div>
          <p className="fnx-user-text" translate="no">{m.body}</p>
        </li>
      ))}
    </ol>
  );
}
