import React from "react";
import { Badge, Button } from "@funkonext/ui/primitives";

export interface ShareTarget {
  path: string;
  title: string;
  summary: string;
  badge?: string;
  dimensions?: string;
  thumbnailUrl?: string;
}

export function ShareModal({
  target,
  onClose,
}: {
  target: ShareTarget | null;
  onClose: () => void;
}) {
  const [copiedMode, setCopiedMode] = React.useState<"url" | "md" | null>(null);
  const [nativeStatus, setNativeStatus] = React.useState("");

  React.useEffect(() => {
    setCopiedMode(null);
    setNativeStatus("");
  }, [target?.path]);

  React.useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, onClose]);

  if (!target) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "https://funkonext-forge.onrender.com";
  const shareUrl = `${origin}${target.path.startsWith("/") ? target.path : `/${target.path}`}`;
  const shareText = `${target.title} — kostenloses 3D-Druck-Modell (STL & 3MF) bei Funkonext Forge`;
  const markdownSnippet = `[${target.title} · Funkonext Forge (STL/3MF)](${shareUrl})`;
  const qrSrc = `/api/v1/public/share-qr.svg?path=${encodeURIComponent(target.path)}`;
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copyValue = async (text: string, mode: "url" | "md") => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedMode(mode);
    setTimeout(() => setCopiedMode((prev) => (prev === mode ? null : prev)), 2400);
  };

  const triggerNativeShare = async () => {
    try {
      await navigator.share({ title: target.title, text: shareText, url: shareUrl });
      setNativeStatus("Geteilt!");
    } catch {
      // User cancelled share sheet
    }
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;
  const mailHref = `mailto:?subject=${encodeURIComponent(target.title)}&body=${encodeURIComponent(`${shareText}\n\n${shareUrl}`)}`;

  return (
    <div
      className="fnx-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fnx-share-modal-title"
      onClick={onClose}
    >
      <div className="fnx-dialog fnx-share-dialog" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div>
            <h2 id="fnx-share-modal-title" style={{ margin: 0, fontSize: 19 }}>
              🔗 Teilen &amp; Direktlink-Vorschau
            </h2>
            <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "var(--fnx-text-muted)" }}>
              So erscheint der Link automatisch in WhatsApp, Discord, Telegram &amp; Suchmaschinen:
            </p>
          </div>
          <Button size="sm" onClick={onClose} aria-label="Teilen-Dialog schließen">✕</Button>
        </div>

        {/* Live Messenger / Open Graph Preview Card */}
        <div className="fnx-share-og-card">
          {target.thumbnailUrl && (
            <div className="fnx-share-og-media">
              <img src={target.thumbnailUrl} alt={`3D-Vorschau: ${target.title}`} />
            </div>
          )}
          <div className="fnx-share-og-body">
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--fnx-accent)" }}>
                {origin.replace(/^https?:\/\//, "")}
              </span>
              {target.badge && <Badge>{target.badge}</Badge>}
              {target.dimensions && <span className="fnx-tile-dims fnx-tabular">{target.dimensions}</span>}
            </div>
            <strong style={{ fontSize: 15.5, lineHeight: 1.3 }}>{target.title}</strong>
            <span style={{ fontSize: 12.5, color: "var(--fnx-text-muted)", lineHeight: 1.45 }}>
              {target.summary}
            </span>
          </div>
        </div>

        {/* Direct URL Copy Strip + Smartphone QR Code */}
        <div className="fnx-share-link-grid">
          <div style={{ display: "grid", gap: 8, minWidth: 0, alignContent: "start" }}>
            <label htmlFor="fnx-share-url-input" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--fnx-text-muted)" }}>
              Direktlink
            </label>
            <div style={{ display: "flex", gap: 6, minWidth: 0 }}>
              <input
                id="fnx-share-url-input"
                type="text"
                readOnly
                className="fnx-input fnx-tabular"
                style={{ minHeight: 38, fontSize: 12.5 }}
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                size="sm"
                variant="primary"
                style={{ flexShrink: 0, whiteSpace: "nowrap" }}
                onClick={() => copyValue(shareUrl, "url")}
              >
                {copiedMode === "url" ? "✓ Kopiert!" : "📋 Kopieren"}
              </Button>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
              {canNativeShare && (
                <Button size="sm" variant="primary" onClick={triggerNativeShare}>
                  📤 Teilen … {nativeStatus}
                </Button>
              )}
              <a className="fnx-btn fnx-btn--sm" href={whatsappHref} target="_blank" rel="noopener noreferrer">
                WhatsApp
              </a>
              <a className="fnx-btn fnx-btn--sm" href={telegramHref} target="_blank" rel="noopener noreferrer">
                Telegram
              </a>
              <a className="fnx-btn fnx-btn--sm" href={mailHref}>
                E-Mail
              </a>
              <Button size="sm" onClick={() => copyValue(markdownSnippet, "md")}>
                {copiedMode === "md" ? "✓ Markdown kopiert" : "Forum / Markdown"}
              </Button>
            </div>
          </div>

          <div className="fnx-share-qr-box" title="Mit Smartphone-Kamera scannen">
            <img src={qrSrc} alt={`QR-Code zu ${target.title}`} width={96} height={96} />
            <span style={{ fontSize: 11, color: "var(--fnx-text-muted)", fontWeight: 600 }}>Auf Handy öffnen</span>
          </div>
        </div>
      </div>
    </div>
  );
}
