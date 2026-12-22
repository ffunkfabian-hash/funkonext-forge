import React from "react";
import { categoryLabel, moduleLabel } from "@funkonext/contracts";
import { Badge, Button, Card, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { ReportContentModal, type ReportTarget } from "./CommunityHubView.js";
import { ConfirmDelete } from "./DeleteContent.js";
import { AppLink, LoadState, dateText, useLoaded, useTextDraft } from "./member-parts.js";
import { useOnce } from "./once.js";

interface Comment {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
  isOwn: boolean;
}

interface CommentPage {
  items: Comment[];
  total: number;
  nextCursor: string | null;
  maxChars: number;
  restrictedUntil: string | null;
}

function Comments({ postId, userId, onReport, onNavigate }: { postId: string; userId: string; onReport: (target: ReportTarget) => void; onNavigate: (path: string) => void }) {
  const once = useOnce();
  const path = `/community/posts/${encodeURIComponent(postId)}/comments`;
  const { data, setData, error, reload } = useLoaded<CommentPage>(path);
  const [text, setText] = useTextDraft(`comment:${userId}:${postId}`);
  const [busy, setBusy] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [failure, setFailure] = React.useState("");
  const [moreError, setMoreError] = React.useState("");
  const [toDelete, setToDelete] = React.useState<Comment | null>(null);
  const heading = React.useRef<HTMLHeadingElement | null>(null);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    void once("send", async () => {
      setBusy(true);
      setFailure("");
      setMessage("");
      try {
        const res = await apiRequest<{ comment: Comment }>(path, { method: "POST", body: JSON.stringify({ body: text.trim() }) });
        setData((old) => old && { ...old, items: [res.comment, ...old.items], total: old.total + 1 });
        setText("");
        setMessage("Dein Kommentar ist jetzt sichtbar.");
      } catch (err: any) {
        setFailure(err.message);
      } finally {
        setBusy(false);
      }
    });
  };

  const loadMore = () =>
    void once("more", async () => {
      if (!data?.nextCursor) return;
      setLoadingMore(true);
      setMoreError("");
      try {
        const next = await apiRequest<CommentPage>(`${path}?cursor=${encodeURIComponent(data.nextCursor)}`);
        setData((old) => old && { ...next, items: [...old.items, ...next.items.filter((c) => !old.items.some((o) => o.id === c.id))] });
      } catch (err: any) {
        setMoreError(err.message);
      } finally {
        setLoadingMore(false);
      }
    });

  const remove = async (comment: Comment) => {
    try {
      await apiRequest(`/community/comments/${encodeURIComponent(comment.id)}`, { method: "DELETE" });
    } catch (err: any) {
      // Already gone is what was asked for
      if (err.status !== 404) throw err;
    }
    setData((old) => old && { ...old, items: old.items.filter((c) => c.id !== comment.id), total: Math.max(0, old.total - 1) });
    setToDelete(null);
    setMessage("Dein Kommentar ist gelöscht.");
    // After the dialog has given the focus back to a button that no longer exists
    window.setTimeout(() => heading.current?.focus());
  };

  return (
    <section className="fnx-stack" aria-labelledby="comments-title">
      <h2 id="comments-title" ref={heading} tabIndex={-1} style={{ margin: 0, fontSize: 19 }}>{data ? `Kommentare (${data.total})` : "Kommentare"}</h2>
      {data?.restrictedUntil && (
        <Card>
          <p style={{ margin: 0 }}>
            {`Du kannst bis ${dateText(data.restrictedUntil)} keine Kommentare schreiben.`}{" "}
            <AppLink to="/app/decisions" onNavigate={onNavigate}>Warum?</AppLink>
          </p>
        </Card>
      )}
      {data && !data.restrictedUntil && (
        <Card>
          <form onSubmit={send} style={{ display: "grid", gap: 10 }}>
            <ParameterField id="comment-text" label="Dein Kommentar" hint="Alle angemeldeten Mitglieder können ihn mit deinem Anzeigenamen lesen.">
              <textarea id="comment-text" className="fnx-textarea" required maxLength={data.maxChars} readOnly={busy} value={text} onChange={(e) => setText(e.target.value)} />
            </ParameterField>
            {data.maxChars - text.length < 200 && <span className="fnx-tabular" style={{ fontSize: 13 }}>Noch {data.maxChars - text.length} Zeichen</span>}
            {failure && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{failure}</p>}
            <div><Button type="submit" variant="primary" disabled={busy || !text.trim()}>{busy ? "Wird gesendet …" : "Kommentar senden"}</Button></div>
          </form>
        </Card>
      )}
      <p role="status" style={{ margin: 0 }}>{message}</p>
      <LoadState loading={!data} error={error} onRetry={() => void reload()} />
      {data && data.items.length === 0 && <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>Noch keine Kommentare.</p>}
      {data && data.items.length > 0 && (
        <ul className="fnx-plain-list" aria-label="Kommentare">
          {data.items.map((c) => (
            <li key={c.id}>
              <Card>
                <div className="fnx-meta-row">
                  <AppLink to={`/app/members/${encodeURIComponent(c.authorId)}`} onNavigate={onNavigate} style={{ fontWeight: 700 }}>
                    <span translate="no">{c.authorName}</span>
                  </AppLink>
                  <time dateTime={c.createdAt}>{dateText(c.createdAt)}</time>
                </div>
                <p className="fnx-user-text" translate="no">{c.body}</p>
                <div>
                  {c.isOwn
                    ? <Button size="sm" onClick={() => { setMessage(""); setToDelete(c); }}>Löschen</Button>
                    : <Button size="sm" onClick={() => onReport({ targetType: "comment", targetId: c.id, label: `Kommentar von ${c.authorName}` })}>Melden</Button>}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {moreError && <p role="alert" style={{ margin: 0, color: "var(--fnx-error)" }}>{moreError}</p>}
      {data?.nextCursor && <div><Button disabled={loadingMore} onClick={loadMore}>{loadingMore ? "Wird geladen …" : "Ältere Kommentare laden"}</Button></div>}
      {toDelete && (
        <ConfirmDelete title="Kommentar löschen?" confirmLabel="Löschen" onConfirm={() => remove(toDelete)} onClose={() => setToDelete(null)}>
          <p>Das lässt sich nicht rückgängig machen.</p>
        </ConfirmDelete>
      )}
    </section>
  );
}

/** One community post with everything people wrote about it. */
export function CommunityPostView({ postId, userId, onNavigate }: { postId: string; userId: string; onNavigate: (path: string) => void }) {
  const once = useOnce();
  const path = `/community/posts/${encodeURIComponent(postId)}`;
  const { data, error, reload } = useLoaded<{ post: any }>(path);
  const [reporting, setReporting] = React.useState<ReportTarget | null>(null);
  const [message, setMessage] = React.useState("");
  const post = data?.post;
  // The way here usually starts far down in a list
  React.useEffect(() => window.scrollTo({ top: 0 }), []);

  const act = (key: string, action: () => Promise<void>) =>
    void once(key, async () => {
      setMessage("");
      try {
        await action();
      } catch (err: any) {
        setMessage(err.message);
      }
    });

  return (
    <div className="fnx-stack">
      <div><AppLink to="/app/community" onNavigate={onNavigate}>← Zur Community</AppLink></div>
      {message && <Card role="status">{message}</Card>}
      {!post && <h1 style={{ margin: 0 }}>Beitrag</h1>}
      <LoadState loading={!data} error={error} onRetry={() => void reload()} />
      {post && (
        <>
          <Card>
            <div className="fnx-post-detail">
              {post.coverImageUrl
                ? <img className="fnx-cover-photo" src={post.coverImageUrl} alt={`Druckfoto: ${post.title}`} />
                : post.thumbnailUrl ? <div className="fnx-preview-box"><img src={post.thumbnailUrl} alt={`3D-Vorschau: ${post.title}`} /></div> : null}
              <div style={{ display: "grid", gap: 10, alignContent: "start", minWidth: 0 }}>
                <h1 translate="no" style={{ margin: 0, fontSize: 26, overflowWrap: "anywhere" }}>{post.title}</h1>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <Badge>{moduleLabel(post.moduleId)}</Badge>
                  {post.category && <Badge>{categoryLabel(post.category)}</Badge>}
                  <Badge>{post.license}</Badge>
                </div>
                <div className="fnx-meta-row">
                  <AppLink to={`/app/members/${encodeURIComponent(post.authorId)}`} onNavigate={onNavigate} style={{ fontWeight: 700 }}>
                    <span translate="no">{post.authorName}</span>
                  </AppLink>
                  <time dateTime={post.createdAt}>{dateText(post.createdAt)}</time>
                </div>
                {post.description && <p className="fnx-user-text" translate="no">{post.description}</p>}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <Button
                    size="sm"
                    aria-pressed={Boolean(post.likedByMe)}
                    aria-label={`Gefällt mir, ${post.likesCount} bisher`}
                    variant={post.likedByMe ? "primary" : "default"}
                    onClick={() => act("like", async () => { await apiRequest(`${path}/reactions`, { method: "POST" }); await reload(); })}
                  >
                    ♥ {post.likesCount}
                  </Button>
                  {post.postKind === "model_recipe" && (
                    <Button size="sm" variant="primary" onClick={() => act("remix", async () => {
                      const res = await apiRequest(`${path}/remix`, { method: "POST" });
                      onNavigate(`/app/projects/${res.projectId}`);
                    })}>Remixen</Button>
                  )}
                  {post.authorId !== userId && (
                    <Button size="sm" onClick={() => setReporting({ targetType: "post", targetId: post.id, label: post.title })}>Beitrag melden</Button>
                  )}
                </div>
              </div>
            </div>
          </Card>
          <Comments postId={post.id} userId={userId} onReport={setReporting} onNavigate={onNavigate} />
        </>
      )}
      {reporting && <ReportContentModal target={reporting} onClose={() => setReporting(null)} onSubmitted={setMessage} />}
    </div>
  );
}
