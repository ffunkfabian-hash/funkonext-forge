import React from "react";
import { textLocale } from "@funkonext/contracts";
import { Button, Card } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

export const dateText = (iso: string) => new Date(iso).toLocaleString(textLocale(), { dateStyle: "medium", timeStyle: "short" });

/** Loads a list and keeps what is on screen when loading it again fails. */
export function useLoaded<T>(path: string) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState("");
  const latest = React.useRef(0);
  const reload = React.useCallback(async () => {
    const run = ++latest.current;
    try {
      const result = await apiRequest<T>(path);
      if (run !== latest.current) return;
      setData(result);
      setError("");
    } catch (err: any) {
      if (run === latest.current) setError(err.message);
    }
  }, [path]);
  React.useEffect(() => {
    void reload();
    return () => { latest.current++; };
  }, [reload]);
  return { data, setData, error, reload };
}

/** What a page shows until its list is there. */
export function LoadState({ loading, error, onRetry }: { loading: boolean; error: string; onRetry: () => void }) {
  if (error) {
    return (
      <Card role="alert" style={{ display: "grid", gap: 10, justifyItems: "start" }}>
        <p style={{ margin: 0 }}>{error}</p>
        <Button size="sm" onClick={onRetry}>Erneut versuchen</Button>
      </Card>
    );
  }
  return loading ? <Card role="status">Wird geladen …</Card> : null;
}

const drafts = new Map<string, string>();

/** Text that is still there after the page was left or the session ran out. It is gone when the tab is closed. */
export function useTextDraft(key: string) {
  const [state, setState] = React.useState({ key, text: drafts.get(key) ?? "" });
  const text = state.key === key ? state.text : drafts.get(key) ?? "";
  const setText = React.useCallback((next: string) => {
    if (next) drafts.set(key, next);
    else drafts.delete(key);
    setState({ key, text: next });
  }, [key]);
  return [text, setText] as const;
}

/** A link inside the app that can also be opened in a new tab. */
export function AppLink({ to, onNavigate, onOpen, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; onNavigate: (path: string) => void; onOpen?: () => void }) {
  return (
    <a
      {...rest}
      href={to}
      onClick={(e) => {
        onOpen?.();
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onNavigate(to);
        window.scrollTo({ top: 0 });
      }}
    />
  );
}
