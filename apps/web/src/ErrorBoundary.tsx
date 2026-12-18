import React from "react";
import { Button, Card, claimChunkAutoReload, isChunkLoadError } from "@funkonext/ui/primitives";

type Props = {
  children: React.ReactNode;
  /** Ändert sich der Schlüssel (z. B. die Route), wird ein angezeigter Fehler zurückgesetzt. */
  resetKey?: string;
};

type State = { error: Error | null; reloading: boolean };

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Seite einmalig neu laden, wenn ein Chunk fehlt (z. B. nach einem Deploy). Gibt true zurück, wenn neu geladen wird. */
export function tryAutoReloadForChunkError(err: unknown): boolean {
  if (!isChunkLoadError(err)) return false;
  if (!claimChunkAutoReload(safeSessionStorage())) return false;
  window.location.reload();
  return true;
}

export class ErrorBoundary extends React.Component<Props, State> {
  override state: State = { error: null, reloading: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: Error) {
    if (tryAutoReloadForChunkError(error)) {
      this.setState({ reloading: true });
    } else {
      console.error("Anzeigefehler", error);
    }
  }

  override componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error && !this.state.reloading) {
      this.setState({ error: null });
    }
  }

  override render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    if (reloading) {
      return (
        <Card role="status" data-testid="fnx-reloading">
          <p style={{ margin: 0 }}>Es ist eine neue Version verfügbar. Die Seite wird neu geladen …</p>
        </Card>
      );
    }
    return <ErrorView error={error} />;
  }
}

export function ErrorView({ error }: { error: Error }) {
  const chunk = isChunkLoadError(error);
  return (
    <Card role="alert" data-testid="fnx-error-view" style={{ display: "grid", gap: 12, maxWidth: 640, margin: "24px auto" }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>{chunk ? "Diese Seite konnte nicht geladen werden" : "Hier ist etwas schiefgelaufen"}</h1>
      <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
        {chunk
          ? "Funkonext Forge wurde vermutlich gerade aktualisiert, oder deine Verbindung wurde unterbrochen. Lade die Seite neu, um die aktuelle Version zu erhalten."
          : "Beim Anzeigen dieser Seite ist ein unerwarteter Fehler aufgetreten. Deine gespeicherten Projekte sind davon nicht betroffen."}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Neu laden
        </Button>
        <Button onClick={() => window.location.assign("/")}>Zur Startseite</Button>
      </div>
    </Card>
  );
}

export function NotFoundView({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <Card data-testid="fnx-not-found" style={{ display: "grid", gap: 12, maxWidth: 640, margin: "24px auto" }}>
      <h1 style={{ margin: 0, fontSize: 26 }}>Seite nicht gefunden</h1>
      <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
        Diese Adresse gibt es bei Funkonext Forge nicht (mehr). Vielleicht hat sich ein Link geändert oder es hat sich ein Tippfehler eingeschlichen.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant="primary" onClick={() => onNavigate("/")}>
          Zur Startseite
        </Button>
        <Button onClick={() => onNavigate("/collections")}>Kollektionen ansehen</Button>
      </div>
    </Card>
  );
}
