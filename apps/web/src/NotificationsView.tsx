import React from "react";
import { Badge, Button, Card, isKnownRoute } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { AppLink, LoadState, dateText, useLoaded } from "./member-parts.js";
import { notificationsChanged } from "./NotificationBell.js";
import { useOnce } from "./once.js";

interface Notification {
  id: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

/** Only pages of this app are opened from here, never an address elsewhere. */
function internalLink(link: string | null): string | null {
  if (!link || !/^\/(?![/\\])/.test(link)) return null;
  return isKnownRoute(link.split(/[?#]/)[0]!) ? link : null;
}

export function NotificationsView({ onNavigate }: { onNavigate: (path: string) => void }) {
  const once = useOnce();
  const { data, setData, error, reload } = useLoaded<{ items: Notification[]; unread: number }>("/notifications");
  const [actionError, setActionError] = React.useState("");
  const heading = React.useRef<HTMLHeadingElement | null>(null);
  const items = data?.items ?? [];
  // Counted by the server: there can be unread ones that are too old for this list
  const unread = data?.unread ?? 0;

  const showAsRead = (which: (n: Notification) => boolean, left: (unread: number) => number) =>
    setData((old) => old && { unread: left(old.unread), items: old.items.map((n) => (which(n) && !n.read_at ? { ...n, read_at: new Date().toISOString() } : n)) });

  const markRead = (n: Notification) => {
    if (n.read_at) return;
    void once(`read:${n.id}`, async () => {
      try {
        await apiRequest(`/notifications/${encodeURIComponent(n.id)}/read`, { method: "POST" });
        showAsRead((other) => other.id === n.id, (count) => Math.max(0, count - 1));
        notificationsChanged();
      } catch (err: any) {
        setActionError(err.message);
      }
    });
  };

  const markAll = () =>
    void once("read-all", async () => {
      setActionError("");
      try {
        const res = await apiRequest<{ unread: number }>("/notifications/read-all", { method: "POST", body: JSON.stringify({ upTo: items[0]?.created_at }) });
        showAsRead(() => true, () => res.unread);
        // Something new has come in since this list was loaded
        if (res.unread > 0) await reload();
        notificationsChanged();
        // The button is gone now
        heading.current?.focus();
      } catch (err: any) {
        setActionError(err.message);
      }
    });

  return (
    <div className="fnx-stack">
      <div className="fnx-page-head">
        <h1 ref={heading} tabIndex={-1}>Benachrichtigungen</h1>
        {unread > 0 && <Button size="sm" onClick={markAll}>Alle als gelesen markieren</Button>}
      </div>
      {actionError && <Card role="alert">{actionError}</Card>}
      <LoadState loading={!data} error={error} onRetry={() => void reload()} />
      {data && items.length === 0 && (
        <Card>
          <p style={{ margin: 0 }}>Hier ist noch nichts. Du siehst hier, wenn jemand dein Modell kommentiert oder nachdruckt, dir folgt oder das Team dir antwortet.</p>
        </Card>
      )}
      {items.length > 0 && (
        <ul className="fnx-plain-list">
          {items.map((n) => {
            const link = internalLink(n.link);
            return (
              <li key={n.id}>
                <Card className={n.read_at ? "" : "fnx-card--unread"}>
                  <div className="fnx-meta-row">
                    <time dateTime={n.created_at}>{dateText(n.created_at)}</time>
                    {!n.read_at && <Badge tone="warn">Neu</Badge>}
                  </div>
                  <h2 className="fnx-item-title">
                    {link ? <AppLink to={link} onNavigate={onNavigate} onOpen={() => markRead(n)}>{n.title}</AppLink> : n.title}
                  </h2>
                  {n.body && <p className="fnx-user-text">{n.body}</p>}
                  {!n.read_at && !link && <Button size="sm" onClick={() => markRead(n)}>Als gelesen markieren</Button>}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {items.length === 100 && <p style={{ margin: 0, color: "var(--fnx-text-muted)", fontSize: 14 }}>Es werden die neuesten 100 Benachrichtigungen gezeigt.</p>}
    </div>
  );
}
