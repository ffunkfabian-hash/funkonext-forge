import { textLocale } from "@funkonext/contracts";
import React from "react";
import { Button, Card, DataTable, Dialog, formatLongDateDe } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";

interface DeletionPreview {
  title: string;
  revisions: number;
  downloads: number;
  activeShares: number;
  files: string[];
  communityPosts: string[];
}

interface OwnFile {
  id: string;
  filename: string;
  byteSize: number;
  createdAt: string;
  usedBy: Array<{ id: string; title: string }>;
}

const amount = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const quoted = (names: string[]) => names.map((n) => `„${n}“`).join(", ");

/** Something already deleted in another tab or device is exactly what was asked for. */
const ignoreMissing = (err: Error & { status?: number }) => {
  if (err.status !== 404) throw err;
};

/** Removes unsaved changes of a deleted project from this browser. */
function forgetLocalDraft(userId: string, projectId: string) {
  try {
    localStorage.removeItem(`fnx-draft:${userId}:${projectId}`);
  } catch {
    // Storage can be blocked, then there is no draft either
  }
}

/** Asks before something is deleted for good. A failure stays visible in the dialog. */
export function ConfirmDelete({
  title,
  confirmLabel,
  onConfirm,
  onClose,
  children,
  ready = true,
  busyLabel = "Wird gelöscht …",
}: {
  title: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  children?: React.ReactNode;
  ready?: boolean;
  busyLabel?: string;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Dialog onClose={() => { if (!busy) onClose(); }} labelledBy="fnx-delete-title">
      <h2 id="fnx-delete-title" style={{ marginTop: 0, fontSize: 20, overflowWrap: "anywhere" }}>{title}</h2>
      {children}
      {error && <p role="alert" style={{ color: "var(--fnx-error)" }}>{error}</p>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
        <Button data-autofocus disabled={busy} onClick={onClose}>Abbrechen</Button>
        <Button variant="danger" disabled={busy || !ready} onClick={confirm}>{busy ? busyLabel : confirmLabel}</Button>
      </div>
    </Dialog>
  );
}

/** Asks before a project is deleted for good and lists what goes with it. */
export function DeleteProjectDialog({
  project,
  userId,
  onClose,
  onDeleted,
}: {
  project: { id: string; title: string };
  userId: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [preview, setPreview] = React.useState<DeletionPreview | null>(null);
  const [loadError, setLoadError] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    apiRequest<DeletionPreview>(`/projects/${encodeURIComponent(project.id)}/deletion-preview`)
      .then((p) => { if (!cancelled) setPreview(p); })
      .catch((err) => { if (!cancelled) setLoadError(err.message); });
    return () => { cancelled = true; };
  }, [project.id]);

  return (
    <ConfirmDelete
      title={`„${project.title}“ endgültig löschen?`}
      confirmLabel="Endgültig löschen"
      ready={preview !== null}
      onClose={onClose}
      onConfirm={async () => {
        await apiRequest(`/projects/${encodeURIComponent(project.id)}`, { method: "DELETE" }).catch(ignoreMissing);
        forgetLocalDraft(userId, project.id);
        onDeleted();
      }}
    >
      {loadError && <p role="alert" style={{ color: "var(--fnx-error)" }}>{loadError}</p>}
      {!preview && !loadError && <p role="status">Prüfe, was dazugehört …</p>}
      {preview && (
        <>
          <p style={{ margin: "0 0 8px" }}>Gelöscht werden:</p>
          <ul style={{ paddingLeft: 20, margin: "0 0 12px", display: "grid", gap: 6, overflowWrap: "anywhere" }}>
            <li>das Projekt mit {preview.revisions === 1 ? "seiner Version" : `allen ${preview.revisions} Versionen`} und seinen Passproben</li>
            {preview.downloads > 0 && <li>{amount(preview.downloads, "erzeugte Druckdatei", "erzeugte Druckdateien")} auf dem Server</li>}
            {preview.activeShares > 0 && <li>{amount(preview.activeShares, "Freigabelink", "Freigabelinks")}, die Empfänger verlieren den Zugriff</li>}
            {preview.files.length > 0 && <li>{amount(preview.files.length, "hochgeladene Datei", "hochgeladene Dateien")}: {quoted(preview.files)}</li>}
            {preview.communityPosts.length > 0 && (
              <li>
                <strong>{amount(preview.communityPosts.length, "Community-Beitrag", "Community-Beiträge")}</strong> samt Kommentaren und Likes: {quoted(preview.communityPosts)}
              </li>
            )}
          </ul>
          <p style={{ margin: "0 0 14px" }}>Das lässt sich nicht rückgängig machen. Einträge in deinem Drucktagebuch bleiben erhalten.</p>
        </>
      )}
    </ConfirmDelete>
  );
}

function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString(textLocale(), { maximumFractionDigits: 1 })} MB`;
}

/** Uploaded files of the member. Files that a project still uses can only go together with it. */
export function OwnFilesCard({ refreshKey }: { refreshKey: unknown }) {
  const [files, setFiles] = React.useState<OwnFile[] | null>(null);
  const [error, setError] = React.useState("");
  const [target, setTarget] = React.useState<OwnFile | null>(null);

  const load = React.useCallback(() => {
    apiRequest<{ items: OwnFile[] }>("/assets/usage")
      .then((r) => { setFiles(r.items); setError(""); })
      .catch((err) => setError(err.message));
  }, []);
  React.useEffect(load, [load, refreshKey]);

  return (
    <Card>
      <h2 style={{ marginTop: 0 }}>Hochgeladene Dateien{files ? ` (${files.length})` : ""}</h2>
      {error && <p role="alert" style={{ color: "var(--fnx-error)" }}>{error}</p>}
      {files && (
        <DataTable
          rows={files}
          emptyText="Du hast keine Dateien hochgeladen."
          columns={[
            { key: "name", header: "Datei", render: (f) => <strong style={{ overflowWrap: "anywhere" }}>{f.filename}</strong> },
            { key: "size", header: "Größe", wideOnly: true, render: (f) => <span className="fnx-tabular">{fileSize(f.byteSize)}</span> },
            { key: "date", header: "Hochgeladen", wideOnly: true, render: (f) => formatLongDateDe(f.createdAt) },
            {
              key: "act",
              header: "Aktion",
              render: (f) =>
                f.usedBy.length > 0 ? (
                  <span style={{ fontSize: 13, color: "var(--fnx-text-muted)", overflowWrap: "anywhere" }}>
                    Benutzt in {quoted(f.usedBy.map((p) => p.title))}
                  </span>
                ) : (
                  <Button size="sm" variant="danger" aria-label={`„${f.filename}“ löschen`} onClick={() => setTarget(f)}>Löschen</Button>
                ),
            },
          ]}
        />
      )}
      {files?.some((f) => f.usedBy.length > 0) && (
        <p style={{ margin: "10px 0 0", fontSize: 13, color: "var(--fnx-text-muted)" }}>
          Benutzte Dateien werden zusammen mit dem letzten Projekt gelöscht, in dem sie stecken. Auch ältere Versionen zählen.
        </p>
      )}
      {target && (
        <ConfirmDelete
          title={`„${target.filename}“ endgültig löschen?`}
          confirmLabel="Endgültig löschen"
          onClose={() => setTarget(null)}
          onConfirm={async () => {
            await apiRequest(`/assets/${encodeURIComponent(target.id)}`, { method: "DELETE" }).catch(ignoreMissing);
            setTarget(null);
            load();
          }}
        >
          <p style={{ margin: "0 0 14px" }}>Kein gespeichertes Projekt benutzt diese Datei. Das Löschen lässt sich nicht rückgängig machen.</p>
        </ConfirmDelete>
      )}
    </Card>
  );
}
