import React from "react";
import { apiRequest } from "./api.js";

const MAX_FILE_BYTES = 5_000_000;
const seriesKey = (projectId: string) => `fnx-series-csv:${projectId}`;

/** Names of a series that came with an opened project file, for the series of that project. */
export function pendingSeriesCsv(projectId: string): string | null {
  try {
    return sessionStorage.getItem(seriesKey(projectId));
  } catch {
    return null;
  }
}
export function clearPendingSeriesCsv(projectId: string): void {
  try {
    sessionStorage.removeItem(seriesKey(projectId));
  } catch {
    // Without storage the names are simply not filled in
  }
}

/** Opens a project file of the Keychain Forge as a new project. */
export function ForgeFileImport({ onOpened }: { onOpened: (projectId: string, notes: string[]) => void }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");

  const open = async (file: File | undefined) => {
    if (!file) return;
    setMessage("");
    if (file.size > MAX_FILE_BYTES) { setMessage("Die Projektdatei ist größer als 5 MB."); return; }
    setBusy(true);
    try {
      const made = await apiRequest<{ projectId: string; notes: string[]; seriesCsv?: string }>("/projects/import-keychain-forge", {
        method: "POST",
        body: JSON.stringify({ text: await file.text() }),
      });
      if (made.seriesCsv) {
        try {
          sessionStorage.setItem(seriesKey(made.projectId), made.seriesCsv);
        } catch {
          // The design is open all the same
        }
      }
      onOpened(made.projectId, made.notes ?? []);
    } catch (err: any) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input ref={input} type="file" hidden accept=".json,application/json" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" className="fnx-link-btn" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "Projektdatei wird geöffnet …" : "eine Projektdatei der Keychain Forge (.forge.json) öffnen"}
      </button>
      .
      {message && <span role="alert" style={{ display: "block", color: "var(--fnx-error)", marginTop: 6 }}>{message}</span>}
    </>
  );
}
