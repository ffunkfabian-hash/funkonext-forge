import React from "react";
import { Badge, Button, Card, DataTable, ParameterField } from "@funkonext/ui/primitives";
import { apiRequest } from "./api.js";
import { uploadCompressedExternalImage } from "./image-upload.js";

function getInitials(name?: string, fallback?: string): string {
  return (name || fallback || "?")
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function roleLabel(role?: string): string {
  if (role === "admin") return "Administrator";
  if (role === "moderator") return "Moderator";
  return "Mitglied";
}

function submissionStateBadge(state: string): { tone: "ok" | "warn" | "error" | "neutral"; label: string } {
  if (state === "approved") return { tone: "ok", label: "Veröffentlicht" };
  if (state === "submitted" || state === "in_review") return { tone: "warn", label: "Wartet auf Prüfung" };
  if (state === "changes_requested") return { tone: "warn", label: "Änderung erbeten" };
  if (state === "rejected") return { tone: "error", label: "Abgelehnt" };
  if (state === "withdrawn") return { tone: "neutral", label: "Zurückgezogen" };
  return { tone: "neutral", label: state };
}

export function MemberObjectsView() {
  const [items, setItems] = React.useState<any[]>([]);
  const [name, setName] = React.useState("");
  const [diameter, setDiameter] = React.useState("12,0");
  const [method, setMethod] = React.useState("Messschieber");
  const [msg, setMsg] = React.useState("");

  const load = React.useCallback(async () => {
    const res = await apiRequest("/objects");
    setItems(res.items || []);
  }, []);

  React.useEffect(() => { load().catch((e) => setMsg(e.message)); }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const val = Number(diameter.replace(",", "."));
      await apiRequest("/objects", {
        method: "POST",
        body: JSON.stringify({
          name,
          measurementSchemaId: "cylindrical_rod_v1",
          measuredValues: { outerDiameterMm: val },
          measurementMethod: method,
          uncertaintyMm: 0.05,
        }),
      });
      setName("");
      setMsg("Referenzobjekt privat gespeichert.");
      await load();
    } catch (err: any) { setMsg(err.message); }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1>Meine Gegenstände (Messprofile)</h1>
      <Card>
        <form onSubmit={handleCreate} className="fnx-grid fnx-grid-3">
          <ParameterField id="obj-name" label="Bezeichnung">
            <input id="obj-name" className="fnx-input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Stuhlbein 12 mm" />
          </ParameterField>
          <ParameterField id="obj-mm" label="Gemessener Durchmesser (mm)">
            <input id="obj-mm" className="fnx-input fnx-tabular" required value={diameter} onChange={(e) => setDiameter(e.target.value)} />
          </ParameterField>
          <ParameterField id="obj-method" label="Messmethode">
            <input id="obj-method" className="fnx-input" required value={method} onChange={(e) => setMethod(e.target.value)} />
          </ParameterField>
          <div style={{ gridColumn: "1 / -1" }}>
            <Button type="submit" variant="primary">Messprofil anlegen</Button>
            {msg && <span style={{ marginLeft: 12, fontSize: 13 }}>{msg}</span>}
          </div>
        </form>
      </Card>
      <DataTable
        rows={items}
        emptyText="Noch keine privaten Referenzobjekte gespeichert."
        columns={[
          { key: "name", header: "Gegenstand", render: (r) => <strong>{r.name}</strong> },
          { key: "schema", header: "Messschema", render: (r) => r.measurementSchemaId },
          { key: "vals", header: "Messwerte (mm)", render: (r) => <span className="fnx-tabular">{JSON.stringify(r.measuredValues)}</span> },
          { key: "ver", header: "Revision", render: (r) => <Badge>v{r.versionNumber}</Badge> },
        ]}
      />
    </div>
  );
}

export function MemberCommunityView({
  onOpenProject,
  onOpenMember,
  onShareOwn,
}: {
  onOpenProject: (id: string) => void;
  onOpenMember?: (userId: string) => void;
  onShareOwn?: () => void;
}) {
  const [posts, setPosts] = React.useState<any[]>([]);
  const [query, setQuery] = React.useState("");
  const [msg, setMsg] = React.useState("");

  const load = React.useCallback(async () => {
    const res = await apiRequest("/community/posts");
    setPosts(res.items || []);
  }, []);

  React.useEffect(() => { load().catch((e) => setMsg(e.message)); }, [load]);

  const handleRemix = async (postId: string) => {
    try {
      const res = await apiRequest(`/community/posts/${encodeURIComponent(postId)}/remix`, { method: "POST" });
      onOpenProject(res.projectId);
    } catch (err: any) { setMsg(err.message); }
  };

  const filtered = posts.filter((p) => {
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      String(p.title).toLowerCase().includes(q) ||
      String(p.description).toLowerCase().includes(q) ||
      String(p.authorName).toLowerCase().includes(q) ||
      (Array.isArray(p.tags) && p.tags.some((t: string) => t.toLowerCase().includes(q)))
    );
  });

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0 }}>Mitglieder-Community</h1>
          <p style={{ margin: "4px 0 0", color: "var(--fnx-text-muted)" }}>
            Entdecke geprüfte 3D-Rezepte mit vollständigen Druckbeschreibungen, remixe sie oder teile deine eigenen Projekte.
          </p>
        </div>
        {onShareOwn && (
          <Button variant="primary" onClick={onShareOwn}>+ Eigenes Projekt teilen</Button>
        )}
      </div>

      <div style={{ maxWidth: 420 }}>
        <input
          className="fnx-input"
          type="search"
          aria-label="Community durchsuchen"
          placeholder="Nach Titel, Beschreibung, Tag oder Autor suchen …"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {msg && <Card role="status">{msg}</Card>}

      <div className="fnx-grid fnx-grid-3">
        {filtered.length === 0 ? (
          <Card>
            <div style={{ display: "grid", gap: 10 }}>
              <strong>Noch keine passenden Community-Beiträge vorhanden.</strong>
              <span style={{ color: "var(--fnx-text-muted)", fontSize: 14 }}>
                Teile als Erstes eines deiner Projekte aus deinem Profil – inklusive kompletter Beschreibung, Drucktipps und Lizenz!
              </span>
              {onShareOwn && (
                <div>
                  <Button size="sm" variant="primary" onClick={onShareOwn}>Projekt jetzt teilen →</Button>
                </div>
              )}
            </div>
          </Card>
        ) : (
          filtered.map((p) => (
            <Card key={p.id} className="fnx-card--interactive">
              {p.coverImageUrl && <img className="fnx-cover-photo" src={p.coverImageUrl} alt={`Druckfoto: ${p.title}`} loading="lazy" />}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                <Badge>{p.moduleId}</Badge>
                {p.category && <Badge tone="neutral">{p.category}</Badge>}
              </div>
              <h3 style={{ margin: "0 0 8px" }}>{p.title}</h3>
              <p style={{ fontSize: 14, color: "var(--fnx-text-muted)", whiteSpace: "pre-line", margin: "0 0 12px" }}>
                {p.description}
              </p>
              {Array.isArray(p.tags) && p.tags.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
                  {p.tags.map((tag: string) => (
                    <span key={tag} style={{ fontSize: 11.5, padding: "2px 8px", borderRadius: 999, background: "var(--fnx-surface-muted)", color: "var(--fnx-text-muted)" }}>
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
              <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)", marginBottom: 12 }}>
                Von{" "}
                {onOpenMember ? (
                  <a
                    href={`/app/members/${p.authorId}`}
                    style={{ fontWeight: 700 }}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenMember(p.authorId);
                    }}
                  >
                    {p.authorName}
                  </a>
                ) : (
                  <strong>{p.authorName}</strong>
                )}{" "}
                · {p.license} · ♥ {p.likesCount} · Remixe {p.remixesCount}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <Button size="sm" onClick={async () => { await apiRequest(`/community/posts/${p.id}/reactions`, { method: "POST" }); await load(); }}>
                  ♥ Gefällt mir
                </Button>
                {p.postKind === "model_recipe" && (
                  <Button size="sm" variant="primary" onClick={() => handleRemix(p.id)}>
                    In mein Studio remixen
                  </Button>
                )}
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * Public Member Profile Page (/app/members/:userId) visible to signed-in members.
 * Shows public bio, printer setup, stats and all published community projects with full descriptions.
 */
export function MemberPublicProfileView({
  memberId,
  currentUserId,
  onOpenProject,
  onNavigate,
}: {
  memberId: string;
  currentUserId: string;
  onOpenProject: (id: string) => void;
  onNavigate: (path: string) => void;
}) {
  const [data, setData] = React.useState<any>(null);
  const [error, setError] = React.useState("");

  const load = React.useCallback(async () => {
    setError("");
    try {
      const res = await apiRequest(`/members/${encodeURIComponent(memberId)}/profile`);
      setData(res);
    } catch (err: any) {
      setError(err.message);
    }
  }, [memberId]);

  React.useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <Card>
        <p role="alert">{error}</p>
        <Button size="sm" onClick={() => onNavigate("/app/community")}>← Zur Community</Button>
      </Card>
    );
  }
  if (!data) return <Card>Mitgliederprofil wird geladen …</Card>;

  const { member, stats, posts, followedByMe } = data;
  const collections: any[] = data.collections || [];
  const makes: any[] = data.makes || [];
  const isOwn = member.id === currentUserId;

  const handleToggleFollow = async () => {
    try {
      await apiRequest(`/community/makers/${encodeURIComponent(member.id)}/follow`, { method: "POST" });
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <Button size="sm" onClick={() => onNavigate("/app/community")}>← Zur Community</Button>
        {isOwn ? (
          <div style={{ display: "flex", gap: 8 }}>
            <Button size="sm" onClick={() => onNavigate("/app/profile")}>Profil bearbeiten</Button>
            <Button size="sm" variant="primary" onClick={() => onNavigate("/app/profile?tab=share")}>+ Projekt teilen</Button>
          </div>
        ) : (
          <Button size="sm" variant={followedByMe ? "default" : "primary"} onClick={handleToggleFollow}>
            {followedByMe ? "✓ Gefolgt" : "+ Maker folgen"}
          </Button>
        )}
      </div>

      <Card>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div className="fnx-avatar fnx-avatar--lg" aria-hidden="true">
              {member.avatarUrl ? <img src={member.avatarUrl} alt="" /> : getInitials(member.displayName)}
            </div>
            <div style={{ display: "grid", gap: 6 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <h1 style={{ margin: 0, fontSize: 26 }}>{member.displayName}</h1>
                <Badge tone={member.role === "admin" ? "warn" : "ok"}>{roleLabel(member.role)}</Badge>
              </div>
              <div style={{ fontSize: 13, color: "var(--fnx-text-muted)" }}>
                Mitglied seit {new Date(member.createdAt).toLocaleDateString("de-DE", { month: "long", year: "numeric" })}
              </div>
              {member.bio ? (
                <p style={{ margin: "4px 0 0", maxWidth: "62ch", whiteSpace: "pre-line" }}>{member.bio}</p>
              ) : (
                <p style={{ margin: "4px 0 0", color: "var(--fnx-text-muted)", fontSize: 14 }}>
                  Noch keine Profilbeschreibung hinterlegt.
                </p>
              )}
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <div className="fnx-feature-tile" style={{ minWidth: 96, textAlign: "center" }}>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800 }}>{stats.followersCount ?? 0}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Follower</div>
            </div>
            <div className="fnx-feature-tile" style={{ minWidth: 96, textAlign: "center" }}>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800 }}>{stats.publishedCount}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Modelle</div>
            </div>
            <div className="fnx-feature-tile" style={{ minWidth: 96, textAlign: "center" }}>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800 }}>{stats.makesCount ?? 0}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>🖨️ Makes</div>
            </div>
            <div className="fnx-feature-tile" style={{ minWidth: 96, textAlign: "center" }}>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800 }}>{stats.totalLikes}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>♥ Likes</div>
            </div>
            <div className="fnx-feature-tile" style={{ minWidth: 96, textAlign: "center" }}>
              <div className="fnx-tabular" style={{ fontSize: 22, fontWeight: 800 }}>{stats.totalRemixes}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Remixe</div>
            </div>
          </div>
        </div>
      </Card>

      <section style={{ display: "grid", gap: 14 }}>
        <h2 style={{ margin: 0 }}>Veröffentlichte Projekte von {member.displayName} ({posts.length})</h2>
        {posts.length === 0 ? (
          <Card>
            <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
              {isOwn
                ? "Du hast noch keine Projekte in der Community veröffentlicht. Teile jetzt deinen ersten Entwurf mit kompletter Beschreibung!"
                : "Dieses Mitglied hat noch keine Projekte öffentlich in der Community geteilt."}
            </p>
          </Card>
        ) : (
          <div className="fnx-grid fnx-grid-2">
            {posts.map((p: any) => (
              <Card key={p.id} className="fnx-card--interactive">
                {p.coverImageUrl ? (
                  <img className="fnx-cover-photo" src={p.coverImageUrl} alt={`Druckfoto: ${p.title}`} loading="lazy" />
                ) : p.thumbnailUrl ? (
                  <div className="fnx-preview-box" style={{ marginBottom: 10 }}>
                    <img src={p.thumbnailUrl} alt={`3D-Vorschau: ${p.title}`} loading="lazy" decoding="async" />
                  </div>
                ) : null}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                  <Badge>{p.moduleId}</Badge>
                  <Badge tone="neutral">{p.category}</Badge>
                  <Badge tone="ok">{p.license}</Badge>
                </div>
                <h3 style={{ margin: "0 0 8px" }}>{p.title}</h3>
                <p style={{ margin: "0 0 12px", color: "var(--fnx-text-muted)", whiteSpace: "pre-line", fontSize: 14.5 }}>
                  {p.description}
                </p>
                {Array.isArray(p.tags) && p.tags.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
                    {p.tags.map((tag: string) => (
                      <span key={tag} style={{ fontSize: 12, padding: "2px 9px", borderRadius: 999, background: "var(--fnx-surface-muted)", color: "var(--fnx-text-muted)" }}>
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <span style={{ fontSize: 12.5, color: "var(--fnx-text-muted)" }}>
                    ♥ {p.likesCount} · Remixe {p.remixesCount} · {new Date(p.createdAt).toLocaleDateString("de-DE")}
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <Button size="sm" onClick={async () => { await apiRequest(`/community/posts/${p.id}/reactions`, { method: "POST" }); await load(); }}>
                      ♥ Gefällt mir
                    </Button>
                    {p.postKind === "model_recipe" && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          const res = await apiRequest(`/community/posts/${encodeURIComponent(p.id)}/remix`, { method: "POST" });
                          onOpenProject(res.projectId);
                        }}
                      >
                        In mein Studio remixen
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {collections.length > 0 && (
        <section style={{ display: "grid", gap: 12 }}>
          <h2 style={{ margin: 0 }}>📚 Öffentliche Kollektionen ({collections.length})</h2>
          <div className="fnx-grid fnx-grid-3">
            {collections.map((c: any) => (
              <Card key={c.id}>
                <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                  <Badge>{c.category}</Badge>
                  <Badge tone="ok">{c.itemCount} Modelle</Badge>
                </div>
                <h3 style={{ margin: "0 0 4px", fontSize: 16 }}>{c.title}</h3>
                <p style={{ margin: "0 0 8px", fontSize: 13, color: "var(--fnx-text-muted)" }}>{c.description || "Kuratierte Sammlung."}</p>
                <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>♥ {c.likesCount} · 🔖 {c.savesCount}</div>
              </Card>
            ))}
          </div>
        </section>
      )}

      {makes.length > 0 && (
        <section style={{ display: "grid", gap: 12 }}>
          <h2 style={{ margin: 0 }}>🖨️ Nachdrucke / Makes ({makes.length})</h2>
          <div className="fnx-grid fnx-grid-3">
            {makes.map((mk: any) => (
              <Card key={mk.id}>
                {mk.photoUrl ? (
                  <img className="fnx-cover-photo" src={mk.photoUrl} alt={`Druckfoto: ${mk.targetTitle}`} loading="lazy" />
                ) : mk.targetThumbnailUrl ? (
                  <div className="fnx-preview-box" style={{ marginBottom: 8 }}>
                    <img src={mk.targetThumbnailUrl} alt={mk.targetTitle} loading="lazy" />
                  </div>
                ) : null}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                  <Badge tone={mk.fitRating === "perfect" ? "ok" : "warn"}>{mk.fitRating === "perfect" ? "✓ Passt perfekt" : mk.fitRating}</Badge>
                  <Badge>{mk.materialName} · {mk.nozzleMm} mm</Badge>
                </div>
                <h4 style={{ margin: "0 0 4px" }}>{mk.targetTitle}</h4>
                <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)" }}>Drucker: {mk.printerName}</div>
                {mk.printNote && <p style={{ margin: "6px 0 0", fontSize: 13, color: "var(--fnx-text-muted)" }}>{mk.printNote}</p>}
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

type ProfileTab = "profile" | "share" | "projects" | "security" | "privacy";

export function MemberSettingsView({
  user,
  onRefresh,
  initialTab = "profile",
  onLocaleChange,
  onThemeChange,
  onNavigate,
}: {
  user: any;
  onRefresh: () => void;
  initialTab?: ProfileTab;
  onLocaleChange?: (loc: any) => void;
  onThemeChange?: (mode: any) => void;
  onNavigate?: (path: string) => void;
}) {
  const [tab, setTab] = React.useState<ProfileTab>(initialTab);
  const [displayName, setDisplayName] = React.useState<string>(user.displayName || "");
  const [bio, setBio] = React.useState<string>(user.bio || "");
  const [prefLocale, setPrefLocale] = React.useState<string>(user.locale || "de");
  const [prefTheme, setPrefTheme] = React.useState<string>(user.theme || "dark");
  const [mfaData, setMfaData] = React.useState<any>(null);
  const [mfaCode, setMfaCode] = React.useState("");
  const [sessions, setSessions] = React.useState<any[]>([]);
  const [projects, setProjects] = React.useState<any[]>([]);
  const [objectsCount, setObjectsCount] = React.useState(0);
  const [submissions, setSubmissions] = React.useState<any[]>([]);
  const [shares, setShares] = React.useState<any[]>([]);
  const [publishedStats, setPublishedStats] = React.useState<{ count: number; likes: number; remixes: number }>({
    count: 0,
    likes: 0,
    remixes: 0,
  });
  const [projectFilter, setProjectFilter] = React.useState("");
  const [msg, setMsg] = React.useState("");

  // Community Share Form state (Full Description, Category, Tags, License, Kind, External Photo)
  const [shareProjectId, setShareProjectId] = React.useState("");
  const [shareKind, setShareKind] = React.useState<"model_recipe" | "make_photo">("model_recipe");
  const [shareTitle, setShareTitle] = React.useState("");
  const [shareDesc, setShareDesc] = React.useState("");
  const [shareCategory, setShareCategory] = React.useState("Werkstatt & Schilder");
  const [shareTags, setShareTags] = React.useState("PLA, 0.2mm");
  const [shareLicense, setShareLicense] = React.useState("CC-BY-4.0");
  const [shareCoverUrl, setShareCoverUrl] = React.useState("");
  const [shareRightsConfirmed, setShareRightsConfirmed] = React.useState(false);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const [uploadingCover, setUploadingCover] = React.useState(false);
  const [mediaProvider, setMediaProvider] = React.useState<"cloudinary" | "supabase_storage">("supabase_storage");

  React.useEffect(() => {
    apiRequest("/media/status")
      .then((r) => {
        if (r?.provider) setMediaProvider(r.provider);
      })
      .catch(() => {});
  }, []);

  // Direct Share-Code Form state
  const [codeProjectId, setCodeProjectId] = React.useState("");
  const [codeAllowRemix, setCodeAllowRemix] = React.useState(true);
  const [codeExpiryDays, setCodeExpiryDays] = React.useState("30");
  const [lastShareCode, setLastShareCode] = React.useState<{ code: string; url: string } | null>(null);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  React.useEffect(() => {
    setDisplayName(user.displayName || "");
    setBio(user.bio || "");
    setPrefLocale(user.locale || "de");
    setPrefTheme(user.theme || "dark");
  }, [user]);

  const loadAll = React.useCallback(async () => {
    const [sessRes, projRes, objRes, subRes, shareRes, pubRes] = await Promise.all([
      apiRequest("/auth/sessions").catch(() => ({ sessions: [] })),
      apiRequest("/projects").catch(() => ({ items: [] })),
      apiRequest("/objects").catch(() => ({ items: [] })),
      apiRequest("/community/submissions/own").catch(() => ({ items: [] })),
      apiRequest("/shares/own").catch(() => ({ items: [] })),
      apiRequest(`/members/${encodeURIComponent(user.id)}/profile`).catch(() => null),
    ]);
    const projItems = projRes.items || [];
    setSessions(sessRes.sessions || []);
    setProjects(projItems);
    setObjectsCount((objRes.items || []).length);
    setSubmissions(subRes.items || []);
    setShares(shareRes.items || []);
    if (pubRes?.stats) {
      setPublishedStats({
        count: pubRes.stats.publishedCount || 0,
        likes: pubRes.stats.totalLikes || 0,
        remixes: pubRes.stats.totalRemixes || 0,
      });
    }
    if (projItems.length > 0) {
      const requestedProjId = new URLSearchParams(window.location.search).get("projectId");
      const preferred = (requestedProjId && projItems.find((p: any) => p.id === requestedProjId)) || projItems[0];
      setShareProjectId((cur) => {
        if (cur && !requestedProjId) return cur;
        setShareTitle(preferred.title || "");
        setShareCategory(preferred.moduleId === "spare-parts" ? "Ersatzteile & Reparatur" : "Werkstatt & Schilder");
        return preferred.id;
      });
      setCodeProjectId((cur) => (requestedProjId ? preferred.id : cur || preferred.id));
    }
  }, [user.id]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectProjectForSharing = (proj: any) => {
    setShareProjectId(proj.id);
    setCodeProjectId(proj.id);
    setShareTitle(proj.title || "");
    setShareCategory(proj.moduleId === "spare-parts" ? "Ersatzteile & Reparatur" : "Werkstatt & Schilder");
    setTab("share");
    setMsg(`Projekt „${proj.title}“ zum Teilen vorausgewählt.`);
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    try {
      await apiRequest("/auth/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          displayName: displayName.trim(),
          bio,
          locale: prefLocale,
          theme: prefTheme,
        }),
      });
      onLocaleChange?.(prefLocale);
      onThemeChange?.(prefTheme);
      setMsg("Profil & Einstellungen erfolgreich gespeichert.");
      onRefresh();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingAvatar(true);
    setMsg("");
    try {
      const res = await uploadCompressedExternalImage(file, "avatar");
      setMsg(
        `Profilbild hochgeladen (${Math.max(1, Math.round(res.byteSize / 1024))} KB WebP, extern über ${
          res.provider === "cloudinary" ? "Cloudinary CDN" : "Supabase Storage"
        }, GPS/EXIF entfernt).`
      );
      onRefresh();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCoverFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingCover(true);
    setMsg("");
    try {
      const res = await uploadCompressedExternalImage(file, "community_photo");
      setShareCoverUrl(res.url);
      setMsg(
        `Druckfoto hochgeladen (${Math.max(1, Math.round(res.byteSize / 1024))} KB WebP, extern über ${
          res.provider === "cloudinary" ? "Cloudinary CDN" : "Supabase Storage"
        }, GPS/EXIF entfernt).`
      );
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setUploadingCover(false);
    }
  };

  const submitToCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    if (!shareProjectId) {
      setMsg("Bitte wähle zuerst ein Projekt aus.");
      return;
    }
    if (!shareRightsConfirmed) {
      setMsg("Bitte bestätige zuerst per Checkbox deine Rechte an Texten, Logos, SVGs und Fotos.");
      return;
    }
    try {
      const tags = shareTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await apiRequest("/community/submissions", {
        method: "POST",
        body: JSON.stringify({
          projectId: shareProjectId,
          submissionKind: shareKind,
          title: shareTitle.trim(),
          description: shareDesc.trim(),
          category: shareCategory,
          tags,
          license: shareLicense,
          coverImageUrl: shareCoverUrl || undefined,
          rightsConfirmed: true,
        }),
      });
      setShareDesc("");
      setShareCoverUrl("");
      setShareRightsConfirmed(false);
      const notices =
        Array.isArray(res.safetyNotices) && res.safetyNotices.length > 0
          ? ` Hinweis: ${res.safetyNotices.map((n: any) => n.messageKey || n.message || "").join(" ")}`
          : "";
      setMsg(
        `Projekt „${shareTitle.trim()}“ erfolgreich eingereicht (Status: ${res.submissionState}). Sobald die Moderation den Snapshot freigibt, erscheint es in der Community und auf deinem öffentlichen Profil.${notices}`
      );
      await loadAll();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const withdrawSubmission = async (submissionId: string) => {
    setMsg("");
    try {
      await apiRequest(`/community/submissions/${encodeURIComponent(submissionId)}/withdraw`, { method: "POST" });
      setMsg("Einreichung zurückgezogen.");
      await loadAll();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const createDirectShare = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    if (!codeProjectId) return;
    try {
      const days = Number(codeExpiryDays);
      const expiresAt = days > 0 ? new Date(Date.now() + days * 24 * 3600_000).toISOString() : null;
      const res = await apiRequest(`/projects/${encodeURIComponent(codeProjectId)}/shares`, {
        method: "POST",
        body: JSON.stringify({ allowRemix: codeAllowRemix, expiresAt }),
      });
      const url = `${window.location.origin}/app/projects/${codeProjectId}?shareCode=${encodeURIComponent(res.shareCode)}`;
      setLastShareCode({ code: res.shareCode, url });
      setMsg(`Freigabe-Code ${res.shareCode} erstellt!`);
      await loadAll();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const revokeShare = async (shareId: string) => {
    setMsg("");
    try {
      await apiRequest(`/shares/${encodeURIComponent(shareId)}`, { method: "DELETE" });
      setMsg("Freigabe-Link widerrufen.");
      await loadAll();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setMsg(`${label} in die Zwischenablage kopiert.`);
    } catch {
      setMsg(`${label}: ${text}`);
    }
  };

  const enrollMfa = async () => {
    setMsg("");
    try {
      const res = await apiRequest("/auth/mfa/enroll", { method: "POST" });
      setMfaData(res);
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const verifyMfa = async () => {
    setMsg("");
    try {
      await apiRequest("/auth/mfa/verify", { method: "POST", body: JSON.stringify({ code: mfaCode }) });
      setMsg("MFA erfolgreich aktiviert und für diese Sitzung bestätigt! Admin- und Moderationsbereiche sind jetzt freigeschaltet.");
      setMfaData(null);
      setMfaCode("");
      onRefresh();
      await loadAll();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const revokeSession = async (sessionId: string) => {
    try {
      await apiRequest(`/auth/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
      setMsg("Sitzung widerrufen.");
      await loadAll();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const exportPrivacy = async () => {
    const data = await apiRequest("/privacy/export", { method: "POST" });
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "funkonext-forge-kontodaten.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const requestDeletion = async () => {
    try {
      await apiRequest("/privacy/delete-request", { method: "POST" });
      setMsg("Kontolöschung vorgemerkt (Status: deletion_pending). Du kannst sie jederzeit vor Ablauf abbrechen.");
      onRefresh();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const cancelDeletion = async () => {
    try {
      await apiRequest("/privacy/delete-cancel", { method: "POST" });
      setMsg("Kontolöschung abgebrochen — dein Konto ist wieder aktiv.");
      onRefresh();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const activeSharesCount = shares.filter((s) => !s.revokedAt).length;
  const filteredProjects = projects.filter((p) => {
    if (!projectFilter.trim()) return true;
    const q = projectFilter.trim().toLowerCase();
    return String(p.title).toLowerCase().includes(q) || String(p.moduleId).toLowerCase().includes(q);
  });

  return (
    <div style={{ display: "grid", gap: 18 }}>
      {/* Profile Header Banner */}
      <Card>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 18, justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ display: "grid", gap: 6, justifyItems: "center" }}>
              <div className="fnx-avatar fnx-avatar--lg" aria-hidden="true">
                {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : getInitials(user.displayName, user.email)}
              </div>
              <label style={{ fontSize: 12, fontWeight: 700, color: "var(--fnx-accent)", cursor: "pointer" }}>
                {uploadingAvatar ? "Lädt …" : "Bild ändern"}
                <input type="file" accept="image/*" onChange={handleAvatarFile} disabled={uploadingAvatar} style={{ display: "none" }} />
              </label>
            </div>
            <div style={{ display: "grid", gap: 5 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <h1 style={{ margin: 0, fontSize: 24 }}>{user.displayName}</h1>
                <Badge tone={user.role === "admin" ? "warn" : "ok"}>{roleLabel(user.role)}</Badge>
                <Badge tone={user.accountState === "active" ? "ok" : "warn"}>{user.accountState}</Badge>
              </div>
              <div style={{ color: "var(--fnx-text-muted)", fontSize: 14 }}>{user.email}</div>
              {user.bio && <div style={{ fontSize: 14, maxWidth: "58ch", whiteSpace: "pre-line" }}>{user.bio}</div>}
              {onNavigate && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
                  <Button size="sm" onClick={() => onNavigate(`/app/members/${user.id}`)}>
                    Öffentliches Profil ansehen →
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => setTab("share")}>
                    + Projekt teilen
                  </Button>
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(105px, 1fr))", gap: 10 }}>
            <div className="fnx-feature-tile" style={{ textAlign: "center", padding: "10px 12px" }}>
              <div className="fnx-tabular" style={{ fontSize: 21, fontWeight: 800 }}>{projects.length}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Projekte</div>
            </div>
            <div className="fnx-feature-tile" style={{ textAlign: "center", padding: "10px 12px" }}>
              <div className="fnx-tabular" style={{ fontSize: 21, fontWeight: 800 }}>{publishedStats.count}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Veröffentlicht</div>
            </div>
            <div className="fnx-feature-tile" style={{ textAlign: "center", padding: "10px 12px" }}>
              <div className="fnx-tabular" style={{ fontSize: 21, fontWeight: 800 }}>{publishedStats.likes}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>♥ Likes</div>
            </div>
            <div className="fnx-feature-tile" style={{ textAlign: "center", padding: "10px 12px" }}>
              <div className="fnx-tabular" style={{ fontSize: 21, fontWeight: 800 }}>{activeSharesCount}</div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>Share-Links</div>
            </div>
          </div>
        </div>
      </Card>

      {/* Navigation Tabs */}
      <div className="fnx-tabs" role="tablist" aria-label="Profil- und Kontobereiche">
        <button type="button" role="tab" className="fnx-tab" aria-selected={tab === "profile"} onClick={() => setTab("profile")}>
          Mein Profil
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={tab === "share"} onClick={() => setTab("share")}>
          Projekte teilen ({submissions.length})
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={tab === "projects"} onClick={() => setTab("projects")}>
          Meine Projekte ({projects.length})
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={tab === "security"} onClick={() => setTab("security")}>
          Sicherheit &amp; MFA {user.mfaVerified ? "✓" : user.role !== "user" ? "🔒" : ""}
        </button>
        <button type="button" role="tab" className="fnx-tab" aria-selected={tab === "privacy"} onClick={() => setTab("privacy")}>
          Datenschutz &amp; Sitzungen
        </button>
      </div>

      {msg && <Card role="status">{msg}</Card>}

      {/* TAB 1: MEIN PROFIL */}
      {tab === "profile" && (
        <div className="fnx-grid fnx-grid-2">
          <Card>
            <h2 style={{ marginTop: 0 }}>Profil bearbeiten</h2>
            <form onSubmit={saveProfile} style={{ display: "grid", gap: 14 }}>
              <ParameterField id="prof-name" label="Anzeigename (sichtbar in Community & Profil)">
                <input id="prof-name" className="fnx-input" required minLength={2} maxLength={60} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </ParameterField>
              <ParameterField id="prof-bio" label="Über mich, 3D-Drucker & Filamente">
                <textarea
                  id="prof-bio"
                  className="fnx-textarea"
                  maxLength={500}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="z. B. Bambu Lab P1S · Prusa MK4 · Drucke Werkstatt-Schilder & Ersatzteile in PLA/PETG/ASA"
                />
              </ParameterField>
              <div className="fnx-grid fnx-grid-2">
                <ParameterField id="prof-locale" label="Bevorzugte Sprache">
                  <select id="prof-locale" className="fnx-select" value={prefLocale} onChange={(e) => setPrefLocale(e.target.value)}>
                    <option value="de">Deutsch (DE)</option>
                    <option value="en">English (EN)</option>
                    <option value="fr">Français (FR)</option>
                    <option value="es">Español (ES)</option>
                    <option value="nl">Nederlands (NL)</option>
                  </select>
                </ParameterField>
                <ParameterField id="prof-theme" label="Standard-Darstellung">
                  <select id="prof-theme" className="fnx-select" value={prefTheme} onChange={(e) => setPrefTheme(e.target.value)}>
                    <option value="dark">Dunkel (Obsidian)</option>
                    <option value="light">Hell</option>
                    <option value="system">System</option>
                  </select>
                </ParameterField>
              </div>
              <div>
                <Button type="submit" variant="primary">Profil speichern</Button>
              </div>
            </form>
          </Card>

          <Card>
            <h2 style={{ marginTop: 0 }}>Konto-Übersicht</h2>
            <div style={{ display: "grid", gap: 10 }}>
              <div className="fnx-feature-tile">
                <strong>Gespeicherte Messobjekte</strong>
                <div style={{ fontSize: 13.5, color: "var(--fnx-text-muted)", marginTop: 4 }}>
                  {objectsCount} private Gegenstände mit Messdaten hinterlegt.
                </div>
              </div>
              <div className="fnx-feature-tile">
                <strong>Community-Beiträge &amp; Remixe</strong>
                <div style={{ fontSize: 13.5, color: "var(--fnx-text-muted)", marginTop: 4 }}>
                  {publishedStats.count} veröffentlicht · {publishedStats.likes} Likes · {publishedStats.remixes} Remixe durch andere Mitglieder.
                </div>
              </div>
              <div className="fnx-feature-tile">
                <strong>Privatsphäre beim Teilen</strong>
                <div style={{ fontSize: 13.5, color: "var(--fnx-text-muted)", marginTop: 4 }}>
                  Deine E-Mail-Adresse, privaten Projekte und privaten Messnotizen bleiben immer privat – selbst wenn du ein Projekt in der Community teilst.
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 2: PROJEKTE TEILEN (COMMUNITY MIT KOMPLETTER BESCHREIBUNG + DIREKTE SHARE-CODES) */}
      {tab === "share" && (
        <div style={{ display: "grid", gap: 18 }}>
          <div className="fnx-grid fnx-grid-2">
            {/* A) Community Veröffentlichung mit kompletter Beschreibung */}
            <Card>
              <h2 style={{ marginTop: 0 }}>Projekt in der Community teilen</h2>
              <p style={{ marginTop: 0, fontSize: 14, color: "var(--fnx-text-muted)" }}>
                Teile deinen 3D-Entwurf mit kompletter Beschreibung, Druckempfehlungen, Tags und Lizenz. Private Messnotizen &amp; E-Mail werden automatisch geschützt.
              </p>

              {projects.length === 0 ? (
                <div style={{ display: "grid", gap: 10 }}>
                  <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
                    Du hast noch kein gespeichertes Projekt. Erstelle zuerst ein Schild oder Ersatzteil im Studio!
                  </p>
                  {onNavigate && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <Button size="sm" variant="primary" onClick={() => onNavigate("/app/create/labels")}>+ Neues Schild</Button>
                      <Button size="sm" variant="primary" onClick={() => onNavigate("/app/create/spare-parts")}>+ Neues Ersatzteil</Button>
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={submitToCommunity} style={{ display: "grid", gap: 12 }}>
                  <ParameterField id="sh-proj" label="Welches Projekt möchtest du teilen?">
                    <select
                      id="sh-proj"
                      className="fnx-select"
                      value={shareProjectId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setShareProjectId(id);
                        const found = projects.find((p) => p.id === id);
                        if (found) setShareTitle(found.title || "");
                      }}
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.moduleId} · Rev #{p.revisionCounter})
                        </option>
                      ))}
                    </select>
                  </ParameterField>

                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="sh-kind" label="Beitragsart">
                      <select id="sh-kind" className="fnx-select" value={shareKind} onChange={(e) => setShareKind(e.target.value as any)}>
                        <option value="model_recipe">3D-Modell-Rezept (remixbar)</option>
                        <option value="make_photo">Gedrucktes Ergebnis (Make)</option>
                      </select>
                    </ParameterField>
                    <ParameterField id="sh-cat" label="Kategorie">
                      <select id="sh-cat" className="fnx-select" value={shareCategory} onChange={(e) => setShareCategory(e.target.value)}>
                        <option value="Werkstatt & Schilder">Werkstatt &amp; Schilder</option>
                        <option value="Ersatzteile & Reparatur">Ersatzteile &amp; Reparatur</option>
                        <option value="Haushalt & Organisation">Haushalt &amp; Organisation</option>
                        <option value="Büro & Technik">Büro &amp; Technik</option>
                        <option value="Sonstiges">Sonstiges</option>
                      </select>
                    </ParameterField>
                  </div>

                  <ParameterField id="sh-title" label="Öffentlicher Titel">
                    <input
                      id="sh-title"
                      className="fnx-input"
                      required
                      minLength={3}
                      maxLength={100}
                      value={shareTitle}
                      onChange={(e) => setShareTitle(e.target.value)}
                      placeholder="z. B. Stuhlbein-Kappe 18 mm (klapperfrei, TPU/PETG)"
                    />
                  </ParameterField>

                  <ParameterField id="sh-desc" label="Komplette Beschreibung, Drucktipps & Hinweise">
                    <textarea
                      id="sh-desc"
                      className="fnx-textarea"
                      style={{ minHeight: 130 }}
                      required
                      minLength={10}
                      maxLength={2000}
                      value={shareDesc}
                      onChange={(e) => setShareDesc(e.target.value)}
                      placeholder={"Wofür ist das Modell gedacht?\n• Empfohlenes Material (z. B. PETG / PLA)\n• Schichthöhe & Infill (z. B. 0,2 mm, 3 Wände, 20 %)\n• Montage- oder Passungs-Hinweise"}
                    />
                  </ParameterField>

                  <div className="fnx-grid fnx-grid-2">
                    <ParameterField id="sh-tags" label="Tags (kommagetrennt)">
                      <input id="sh-tags" className="fnx-input" value={shareTags} onChange={(e) => setShareTags(e.target.value)} placeholder="PLA, 0.2mm, Werkstatt" />
                    </ParameterField>
                    <ParameterField id="sh-lic" label="Lizenz">
                      <select id="sh-lic" className="fnx-select" value={shareLicense} onChange={(e) => setShareLicense(e.target.value)}>
                        <option value="CC-BY-4.0">CC-BY-4.0 (Namensnennung)</option>
                        <option value="CC-BY-SA-4.0">CC-BY-SA-4.0 (Weitergabe unter gleichen Bedingungen)</option>
                        <option value="CC0-1.0">CC0-1.0 (Gemeinfrei)</option>
                        <option value="Privatdruck">Nur Privatdruck</option>
                      </select>
                    </ParameterField>
                  </div>

                  <div style={{ padding: 12, borderRadius: 12, background: "var(--fnx-surface-muted)", border: "1px solid var(--fnx-border)", display: "grid", gap: 8 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <div>
                        <strong style={{ fontSize: 13.5 }}>Druckfoto / Vorschaubild (optional)</strong>
                        <div style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>
                          Wird im Browser als WebP komprimiert (~80 KB, GPS/EXIF entfernt) · Externer Speicher:{" "}
                          <strong>{mediaProvider === "cloudinary" ? "Cloudinary CDN (25 GB Free)" : "Supabase Storage (1 GB Free)"}</strong>
                        </div>
                      </div>
                      <label className="fnx-btn fnx-btn--sm" style={{ cursor: "pointer" }}>
                        {uploadingCover ? "Komprimiere & lade hoch …" : "Foto auswählen"}
                        <input type="file" accept="image/*" onChange={handleCoverFile} disabled={uploadingCover} style={{ display: "none" }} />
                      </label>
                    </div>
                    {shareCoverUrl && (
                      <div style={{ display: "grid", gap: 6 }}>
                        <img className="fnx-cover-photo" style={{ maxHeight: 200, marginBottom: 0 }} src={shareCoverUrl} alt="Hochgeladenes Druckfoto" />
                        <div>
                          <Button size="sm" variant="danger" onClick={() => setShareCoverUrl("")}>Foto entfernen</Button>
                        </div>
                      </div>
                    )}
                  </div>

                  <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13.5, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={shareRightsConfirmed}
                      onChange={(e) => setShareRightsConfirmed(e.target.checked)}
                      style={{ marginTop: 3 }}
                    />
                    <span>
                      Ich bestätige verbindlich, dass ich über alle erforderlichen Rechte an Texten, Logos, SVGs und Fotos
                      verfüge, keine geschützten Marken-/Vereinsrechte Dritter verletze und keine verbotenen Inhalte (§ 86a StGB)
                      einreiche.
                    </span>
                  </label>

                  <Button type="submit" variant="primary" disabled={!shareRightsConfirmed}>
                    Mit Beschreibung zur Veröffentlichung einreichen →
                  </Button>
                </form>
              )}
            </Card>

            {/* B) Direkter Share-Code / Link */}
            <Card>
              <h2 style={{ marginTop: 0 }}>Direkten Share-Code erzeugen</h2>
              <p style={{ marginTop: 0, fontSize: 14, color: "var(--fnx-text-muted)" }}>
                Gib ein einzelnes Projekt gezielt per Share-Code (<code>FF-...</code>) für Freunde, Kollegen oder Support frei – ohne es öffentlich in der Community zu listen.
              </p>

              {projects.length > 0 && (
                <form onSubmit={createDirectShare} style={{ display: "grid", gap: 12 }}>
                  <ParameterField id="sc-proj" label="Projekt für Share-Code">
                    <select id="sc-proj" className="fnx-select" value={codeProjectId} onChange={(e) => setCodeProjectId(e.target.value)}>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.moduleId})
                        </option>
                      ))}
                    </select>
                  </ParameterField>

                  <ParameterField id="sc-exp" label="Gültigkeitsdauer">
                    <select id="sc-exp" className="fnx-select" value={codeExpiryDays} onChange={(e) => setCodeExpiryDays(e.target.value)}>
                      <option value="7">7 Tage</option>
                      <option value="30">30 Tage</option>
                      <option value="0">Unbegrenzt (bis Widerruf)</option>
                    </select>
                  </ParameterField>

                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
                    <input type="checkbox" checked={codeAllowRemix} onChange={(e) => setCodeAllowRemix(e.target.checked)} />
                    <span>Empfänger dürfen eine eigene Kopie (Remix) erstellen</span>
                  </label>

                  <Button type="submit" variant="primary">Share-Code erzeugen</Button>
                </form>
              )}

              {lastShareCode && (
                <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "var(--fnx-surface-muted)", border: "1px solid var(--fnx-border-strong)", display: "grid", gap: 8 }}>
                  <div><strong>Neuer Share-Code:</strong> <code style={{ fontSize: 15 }}>{lastShareCode.code}</code></div>
                  <div style={{ fontSize: 12.5, wordBreak: "break-all", color: "var(--fnx-text-muted)" }}>{lastShareCode.url}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <Button size="sm" onClick={() => copyText(lastShareCode.code, "Share-Code")}>Code kopieren</Button>
                    <Button size="sm" variant="primary" onClick={() => copyText(lastShareCode.url, "Share-Link")}>Link kopieren</Button>
                  </div>
                </div>
              )}

              <h3 style={{ margin: "20px 0 10px", fontSize: 16 }}>Aktive Share-Codes ({activeSharesCount})</h3>
              <DataTable
                rows={shares}
                emptyText="Noch keine direkten Share-Codes erzeugt."
                columns={[
                  { key: "proj", header: "Projekt", render: (s) => <strong>{s.projectTitle}</strong> },
                  { key: "code", header: "Code", render: (s) => <code>{s.shareCode}</code> },
                  { key: "status", header: "Status", render: (s) => (s.revokedAt ? <Badge tone="error">Widerrufen</Badge> : <Badge tone="ok">Aktiv</Badge>) },
                  {
                    key: "act",
                    header: "Aktion",
                    render: (s) =>
                      s.revokedAt ? "—" : (
                        <div style={{ display: "flex", gap: 6 }}>
                          <Button size="sm" onClick={() => copyText(s.shareCode, "Share-Code")}>Kopieren</Button>
                          <Button size="sm" variant="danger" onClick={() => revokeShare(s.shareId)}>Widerrufen</Button>
                        </div>
                      ),
                  },
                ]}
              />
            </Card>
          </div>

          {/* C) Eigene Community-Einreichungen */}
          <Card>
            <h2 style={{ marginTop: 0 }}>Meine Community-Einreichungen ({submissions.length})</h2>
            {submissions.length === 0 ? (
              <p style={{ margin: 0, color: "var(--fnx-text-muted)" }}>
                Noch keine Projekte zur Veröffentlichung eingereicht. Nutze das Formular oben, um dein erstes Projekt mit Beschreibung zu teilen.
              </p>
            ) : (
              <div className="fnx-grid fnx-grid-2">
                {submissions.map((sub) => {
                  const st = submissionStateBadge(sub.submissionState);
                  return (
                    <div key={sub.id} className="fnx-feature-tile" style={{ display: "grid", gap: 8 }}>
                      {sub.coverImageUrl && <img className="fnx-cover-photo" style={{ maxHeight: 170, marginBottom: 0 }} src={sub.coverImageUrl} alt={`Druckfoto: ${sub.title}`} loading="lazy" />}
                      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <Badge tone={st.tone}>{st.label}</Badge>
                          <Badge>{sub.category}</Badge>
                          <Badge tone="neutral">{sub.license}</Badge>
                        </div>
                        <span style={{ fontSize: 12, color: "var(--fnx-text-muted)" }}>
                          {new Date(sub.createdAt).toLocaleDateString("de-DE")}
                        </span>
                      </div>
                      <strong style={{ fontSize: 16 }}>{sub.title}</strong>
                      <p style={{ margin: 0, fontSize: 13.5, color: "var(--fnx-text-muted)", whiteSpace: "pre-line" }}>
                        {sub.description}
                      </p>
                      {Array.isArray(sub.tags) && sub.tags.length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {sub.tags.map((t: string) => (
                            <span key={t} style={{ fontSize: 11.5, opacity: 0.8 }}>#{t}</span>
                          ))}
                        </div>
                      )}
                      {(sub.submissionState === "submitted" || sub.submissionState === "in_review") && (
                        <div>
                          <Button size="sm" variant="danger" onClick={() => withdrawSubmission(sub.id)}>
                            Einreichung zurückziehen
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 3: MEINE PROJEKTE (DIREKT AUS DEM PROFIL ÖFFNEN ODER TEILEN) */}
      {tab === "projects" && (
        <Card>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>Meine gespeicherten Projekte ({projects.length})</h2>
            <input
              className="fnx-input"
              style={{ maxWidth: 300 }}
              type="search"
              placeholder="Projekte filtern …"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
            />
          </div>
          <DataTable
            rows={filteredProjects}
            emptyText="Noch keine Projekte vorhanden."
            columns={[
              { key: "title", header: "Projekt", render: (p) => <strong>{p.title}</strong> },
              { key: "mod", header: "Modul", render: (p) => <Badge>{p.moduleId}</Badge> },
              { key: "rev", header: "Revision", render: (p) => <span className="fnx-tabular">#{p.revisionCounter}</span> },
              {
                key: "act",
                header: "Aktionen",
                render: (p) => (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {onNavigate && (
                      <Button size="sm" onClick={() => onNavigate(`/app/projects/${p.id}`)}>Im Studio öffnen</Button>
                    )}
                    <Button size="sm" variant="primary" onClick={() => selectProjectForSharing(p)}>Teilen →</Button>
                  </div>
                ),
              },
            ]}
          />
        </Card>
      )}

      {/* TAB 4: SICHERHEIT & MFA */}
      {tab === "security" && (
        <Card>
          <h2 style={{ marginTop: 0 }}>Zwei-Faktor-Authentifizierung (TOTP-MFA)</h2>
          <p style={{ color: "var(--fnx-text-muted)", marginTop: 0 }}>
            Schütze dein Konto mit einer Authenticator-App (z. B. Google Authenticator, Bitwarden, Ente Auth, 1Password).
            {(user.role === "admin" || user.role === "moderator") && (
              <> <strong>Für deine Rolle ({roleLabel(user.role)}) ist eine bestätigte MFA-Sitzung erforderlich, um die Bereiche Moderation &amp; Administration freizuschalten.</strong></>
            )}
          </p>
          <p>
            MFA-Status:{" "}
            <Badge tone={user.mfaEnabled && user.mfaVerified ? "ok" : "warn"}>
              {user.mfaEnabled ? (user.mfaVerified ? "Aktiv & für diese Sitzung bestätigt" : "Eingerichtet — Sitzung noch nicht bestätigt") : "Noch nicht eingerichtet"}
            </Badge>
          </p>

          {user.mfaEnabled && !user.mfaVerified && !mfaData && (
            <div style={{ marginBottom: 16, padding: 14, borderRadius: 12, background: "var(--fnx-surface-muted)", border: "1px solid var(--fnx-border-strong)" }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Aktuelle Sitzung jetzt mit MFA bestätigen</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <input
                  className="fnx-input fnx-tabular"
                  style={{ maxWidth: 260 }}
                  inputMode="numeric"
                  placeholder="6-stelliger Code oder Recovery-Code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                />
                <Button variant="primary" onClick={verifyMfa}>Sitzung bestätigen</Button>
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Button variant={user.mfaEnabled ? "default" : "primary"} onClick={enrollMfa}>
              {user.mfaEnabled ? "Neues MFA-Secret erzeugen" : "TOTP-MFA jetzt einrichten"}
            </Button>
          </div>

          {mfaData && (
            <div style={{ marginTop: 16, padding: 16, borderRadius: 12, background: "var(--fnx-surface-muted)", border: "1px solid var(--fnx-border-strong)", display: "grid", gap: 10 }}>
              <div><strong>1. Secret in deine Authenticator-App eintragen:</strong><br /><code style={{ fontSize: 15 }}>{mfaData.secret}</code></div>
              <div style={{ fontSize: 12, color: "var(--fnx-text-muted)", wordBreak: "break-all" }}>
                <strong>otpauth-URI:</strong> <code>{mfaData.otpauthUrl}</code>
              </div>
              <div>
                <strong>2. Einmal-Wiederherstellungscodes sicher aufbewahren:</strong>
                <div style={{ marginTop: 4, fontFamily: "var(--fnx-font-mono)", fontSize: 13 }}>{mfaData.recoveryCodes.join(" · ")}</div>
              </div>
              <div>
                <strong>3. Aktuellen 6-stelligen Code aus der App eingeben:</strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                  <input className="fnx-input fnx-tabular" style={{ maxWidth: 220 }} inputMode="numeric" placeholder="123456" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} />
                  <Button variant="primary" onClick={verifyMfa}>Code prüfen &amp; aktivieren</Button>
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* TAB 5: DATENSCHUTZ & SITZUNGEN */}
      {tab === "privacy" && (
        <div style={{ display: "grid", gap: 16 }}>
          <Card>
            <h2 style={{ marginTop: 0 }}>DSGVO-Datenexport &amp; Kontolöschung</h2>
            <p style={{ color: "var(--fnx-text-muted)", marginTop: 0 }}>
              Du kannst jederzeit eine vollständige maschinenlesbare Kopie deiner Kontodaten herunterladen oder die Löschung deines Kontos beantragen.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <Button onClick={exportPrivacy}>DSGVO-Datenexport (JSON)</Button>
              {user.accountState === "deletion_pending" ? (
                <Button variant="primary" onClick={cancelDeletion}>Kontolöschung abbrechen</Button>
              ) : (
                <Button variant="danger" onClick={requestDeletion}>Kontolöschung beantragen</Button>
              )}
            </div>
          </Card>

          <Card>
            <h2 style={{ marginTop: 0 }}>Aktive &amp; vergangene Sitzungen ({sessions.length})</h2>
            <DataTable
              rows={sessions}
              columns={[
                { key: "id", header: "Sitzung", render: (s) => <code>{s.id.slice(0, 12)}</code> },
                { key: "mfa", header: "MFA", render: (s) => <Badge tone={s.mfa_verified ? "ok" : "neutral"}>{s.mfa_verified ? "Verifiziert" : "Standard"}</Badge> },
                { key: "created", header: "Erstellt", render: (s) => new Date(s.created_at).toLocaleString("de-DE") },
                { key: "status", header: "Status", render: (s) => (s.revoked_at ? <Badge tone="error">Widerrufen</Badge> : <Badge tone="ok">Aktiv</Badge>) },
                {
                  key: "act",
                  header: "Aktion",
                  render: (s) =>
                    s.revoked_at ? "—" : (
                      <Button size="sm" variant="danger" onClick={() => revokeSession(s.id)}>Widerrufen</Button>
                    ),
                },
              ]}
            />
          </Card>
        </div>
      )}
    </div>
  );
}

/**
 * Dedicated Settings Page (/app/settings) accessed from the bottom of the collapsible sidebar:
 * App appearance (language, theme, mesh background, sidebar default), custom 3D print profiles & studio defaults.
 */
export function MemberAppSettingsView({
  user,
  locale,
  theme,
  meshBgEnabled,
  sidebarCollapsed,
  onLocaleChange,
  onThemeChange,
  onToggleMeshBg,
  onToggleSidebarCollapsed,
  onNavigate,
  onRefresh,
}: {
  user: any;
  locale: string;
  theme: string;
  meshBgEnabled: boolean;
  sidebarCollapsed: boolean;
  onLocaleChange: (loc: any) => void;
  onThemeChange: (mode: any) => void;
  onToggleMeshBg: (next: boolean) => void;
  onToggleSidebarCollapsed: (next: boolean) => void;
  onNavigate: (path: string) => void;
  onRefresh: () => void;
}) {
  const [profiles, setProfiles] = React.useState<any[]>([]);
  const [profName, setProfName] = React.useState("");
  const [profMaterial, setProfMaterial] = React.useState("PLA");
  const [profNozzle, setProfNozzle] = React.useState("0,4");
  const [profLayer, setProfLayer] = React.useState("0,2");
  const [defaultExport, setDefaultExport] = React.useState(() => localStorage.getItem("fnx-default-export") || "3mf");
  const [msg, setMsg] = React.useState("");

  const loadProfiles = React.useCallback(async () => {
    const res = await apiRequest("/print-profiles").catch(() => ({ items: [] }));
    setProfiles(res.items || []);
  }, []);

  React.useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  const saveDisplayDefaults = async (nextLocale: string, nextTheme: string) => {
    onLocaleChange(nextLocale);
    onThemeChange(nextTheme);
    try {
      await apiRequest("/auth/preferences", {
        method: "PATCH",
        body: JSON.stringify({ locale: nextLocale, theme: nextTheme }),
      });
      setMsg("Darstellungs- und Spracheinstellungen gespeichert.");
      onRefresh();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const createPrintProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    try {
      const nozzleMm = Number(profNozzle.replace(",", ".")) || 0.4;
      const layerHeightMm = Number(profLayer.replace(",", ".")) || 0.2;
      await apiRequest("/print-profiles", {
        method: "POST",
        body: JSON.stringify({
          name: profName.trim(),
          printerType: "FDM",
          material: profMaterial,
          nozzleDiameterMm: nozzleMm,
          layerHeightMm,
          lineWidthMm: Number((nozzleMm * 1.05).toFixed(2)),
          bedSurface: "Textured PEI",
        }),
      });
      setProfName("");
      setMsg("Eigenes Druckprofil gespeichert.");
      await loadProfiles();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0 }}>Einstellungen</h1>
          <p style={{ margin: "4px 0 0", color: "var(--fnx-text-muted)" }}>
            Oberfläche, animierter Hintergrund, 3D-Druckprofile und Studio-Standards konfigurieren.
          </p>
        </div>
        <Button size="sm" onClick={() => onNavigate("/app/profile")}>Zum Profil &amp; Teilen →</Button>
      </div>

      {msg && <Card role="status">{msg}</Card>}

      <div className="fnx-grid fnx-grid-2">
        <Card>
          <h2 style={{ marginTop: 0 }}>Oberfläche &amp; Darstellung</h2>
          <div style={{ display: "grid", gap: 14 }}>
            <ParameterField id="set-locale" label="Sprache">
              <select id="set-locale" className="fnx-select" value={locale} onChange={(e) => saveDisplayDefaults(e.target.value, theme)}>
                <option value="de">Deutsch (DE)</option>
                <option value="en">English (EN)</option>
                <option value="fr">Français (FR)</option>
                <option value="es">Español (ES)</option>
                <option value="nl">Nederlands (NL)</option>
              </select>
            </ParameterField>

            <ParameterField id="set-theme" label="Designfarbe / Theme">
              <select id="set-theme" className="fnx-select" value={theme} onChange={(e) => saveDisplayDefaults(locale, e.target.value)}>
                <option value="dark">Dunkel (Obsidian &amp; Forge-Orange)</option>
                <option value="light">Hell</option>
                <option value="system">Systemeinstellung übernehmen</option>
              </select>
            </ParameterField>

            <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 12px", borderRadius: 10, background: "var(--fnx-surface-muted)" }}>
              <span>
                <strong>Interaktiver Netz-Hintergrund</strong>
                <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)" }}>Bewegte Verbindungslinien, die auf den Mauszeiger reagieren</div>
              </span>
              <input type="checkbox" checked={meshBgEnabled} onChange={(e) => onToggleMeshBg(e.target.checked)} />
            </label>

            <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 12px", borderRadius: 10, background: "var(--fnx-surface-muted)" }}>
              <span>
                <strong>Kompakte Seitenleiste (Icon-Modus)</strong>
                <div style={{ fontSize: 12.5, color: "var(--fnx-text-muted)" }}>Mehr Platz für Studio und 3D-Vorschau auf kleineren Monitoren</div>
              </span>
              <input type="checkbox" checked={sidebarCollapsed} onChange={(e) => onToggleSidebarCollapsed(e.target.checked)} />
            </label>
          </div>
        </Card>

        <Card>
          <h2 style={{ marginTop: 0 }}>Studio, Export &amp; Konto-Sicherheit</h2>
          <div style={{ display: "grid", gap: 14 }}>
            <ParameterField id="set-export" label="Bevorzugtes Druckdatei-Format">
              <select
                id="set-export"
                className="fnx-select"
                value={defaultExport}
                onChange={(e) => {
                  setDefaultExport(e.target.value);
                  localStorage.setItem("fnx-default-export", e.target.value);
                  setMsg(`Standard-Exportformat auf ${e.target.value.toUpperCase()} gesetzt.`);
                }}
              >
                <option value="3mf">3MF (Mehrfarb-Druck &amp; getrennte Körper empfohlen)</option>
                <option value="stl">STL (Binär, universell für alle Slicer)</option>
              </select>
            </ParameterField>

            <div className="fnx-feature-tile" style={{ display: "grid", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong>Zwei-Faktor-Authentifizierung (MFA)</strong>
                <Badge tone={user.mfaEnabled && user.mfaVerified ? "ok" : "warn"}>
                  {user.mfaEnabled ? (user.mfaVerified ? "Aktiv" : "Bestätigung offen") : "Aus"}
                </Badge>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <Button size="sm" onClick={() => onNavigate("/app/profile?tab=security")}>MFA verwalten →</Button>
                <Button size="sm" onClick={() => onNavigate("/app/profile?tab=privacy")}>DSGVO &amp; Sitzungen →</Button>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <h2 style={{ marginTop: 0 }}>Meine 3D-Druckprofile ({profiles.length})</h2>
        <form onSubmit={createPrintProfile} className="fnx-grid fnx-grid-3" style={{ marginBottom: 16 }}>
          <ParameterField id="pp-name" label="Profilname">
            <input id="pp-name" className="fnx-input" required value={profName} onChange={(e) => setProfName(e.target.value)} placeholder="z. B. Bambu P1S · PETG 0,4 mm" />
          </ParameterField>
          <ParameterField id="pp-mat" label="Material">
            <select id="pp-mat" className="fnx-select" value={profMaterial} onChange={(e) => setProfMaterial(e.target.value)}>
              <option value="PLA">PLA</option>
              <option value="PETG">PETG</option>
              <option value="ASA">ASA</option>
              <option value="ABS">ABS</option>
              <option value="TPU">TPU</option>
            </select>
          </ParameterField>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <ParameterField id="pp-noz" label="Düse (mm)">
              <input id="pp-noz" className="fnx-input fnx-tabular" value={profNozzle} onChange={(e) => setProfNozzle(e.target.value)} />
            </ParameterField>
            <ParameterField id="pp-lay" label="Schicht (mm)">
              <input id="pp-lay" className="fnx-input fnx-tabular" value={profLayer} onChange={(e) => setProfLayer(e.target.value)} />
            </ParameterField>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <Button type="submit" variant="primary">+ Druckprofil speichern</Button>
          </div>
        </form>

        <DataTable
          rows={profiles}
          emptyText="Noch keine eigenen Druckprofile angelegt."
          columns={[
            { key: "name", header: "Profil", render: (p) => <strong>{p.name}</strong> },
            { key: "mat", header: "Material", render: (p) => <Badge>{p.material}</Badge> },
            { key: "noz", header: "Düse", render: (p) => <span className="fnx-tabular">{p.nozzleDiameterMm} mm</span> },
            { key: "lay", header: "Schichthöhe", render: (p) => <span className="fnx-tabular">{p.layerHeightMm} mm</span> },
          ]}
        />
      </Card>
    </div>
  );
}
