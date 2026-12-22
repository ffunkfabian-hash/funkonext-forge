import React from "react";
import { AppLink } from "./member-parts.js";
import { BellIcon } from "./Icons.js";

const CHANGED = "fnx-notifications-changed";
const EVERY_MS = 2 * 60_000;
const AT_LEAST_MS = 10_000;

/** Tells the bell that something was marked as read. */
export const notificationsChanged = () => window.dispatchEvent(new Event(CHANGED));

/**
 * Number of unread notifications. Asks when the page changes and now and then while the tab is visible.
 * It does without `apiRequest` on purpose: a failure here must neither show a message nor end the session.
 */
function useUnreadCount(route: string): number {
  const [unread, setUnread] = React.useState(0);
  const lastAsked = React.useRef(0);
  const run = React.useRef(0);

  const ask = React.useCallback(async (atLeastMs: number) => {
    if (document.visibilityState !== "visible" || Date.now() - lastAsked.current < atLeastMs) return;
    lastAsked.current = Date.now();
    const mine = ++run.current;
    try {
      const res = await fetch("/api/v1/notifications/unread", { credentials: "include" });
      const data = res.ok ? await res.json() : null;
      if (mine === run.current && typeof data?.unread === "number") setUnread(data.unread);
    } catch {
      // The number shown so far stays; the next round tries again
    }
  }, []);

  React.useEffect(() => { void ask(AT_LEAST_MS); }, [route, ask]);
  React.useEffect(() => {
    const timer = window.setInterval(() => void ask(AT_LEAST_MS), EVERY_MS);
    const onVisible = () => void ask(AT_LEAST_MS);
    const onChanged = () => void ask(0);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(CHANGED, onChanged);
    return () => {
      run.current++;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(CHANGED, onChanged);
    };
  }, [ask]);
  return unread;
}

export function NotificationBell({ route, onNavigate }: { route: string; onNavigate: (path: string) => void }) {
  const unread = useUnreadCount(route);
  const label = unread === 0 ? "Benachrichtigungen" : unread === 1 ? "Benachrichtigungen, 1 ungelesen" : `Benachrichtigungen, ${unread} ungelesen`;
  return (
    <AppLink
      to="/app/notifications"
      onNavigate={onNavigate}
      className="fnx-icon-btn fnx-bell"
      aria-label={label}
      title={label}
      aria-current={route === "/app/notifications" ? "page" : undefined}
    >
      <BellIcon />
      {unread > 0 && <span className="fnx-bell-count" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
    </AppLink>
  );
}
