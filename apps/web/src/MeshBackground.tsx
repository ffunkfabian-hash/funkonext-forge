import React from "react";

interface NodePoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  accent: boolean;
}

/**
 * Interactive particle-network / constellation background (inspired by mb-connect)
 * rendered in Funkonext Forge colors (Obsidian slate mesh + Forge-Orange cursor beams).
 * Zero external dependencies, pauses when hidden, respects prefers-reduced-motion.
 */
export function MeshBackground({ enabled = true, dimmed = false }: { enabled?: boolean; dimmed?: boolean }) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const mouse = { x: -9999, y: -9999, active: false };
    let nodes: NodePoint[] = [];

    const buildNodes = () => {
      const area = width * height;
      const count = Math.max(28, Math.min(82, Math.round(area / 22000)));
      nodes = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.42,
        vy: (Math.random() - 0.5) * 0.42,
        r: i % 5 === 0 ? 2.4 : 1.6,
        accent: i % 4 === 0,
      }));
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildNodes();
    };
    resize();

    const onMove = (e: PointerEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.active = true;
    };
    const onLeave = () => {
      mouse.active = false;
      mouse.x = -9999;
      mouse.y = -9999;
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave);

    let rafId = 0;
    const linkDist = 155;
    const mouseDist = 195;

    const drawFrame = () => {
      const isDark = document.documentElement.dataset.theme !== "light";
      ctx.clearRect(0, 0, width, height);

      const baseLineRgb = isDark ? "148, 163, 184" : "71, 85, 105";
      const accentRgb = isDark ? "249, 115, 22" : "234, 88, 12";
      const baseAlphaScale = dimmed ? 0.42 : 1;

      // Update positions & gentle cursor repulsion/interaction
      if (!reducedMotion) {
        for (const n of nodes) {
          if (mouse.active) {
            const dx = n.x - mouse.x;
            const dy = n.y - mouse.y;
            const distSq = dx * dx + dy * dy;
            if (distSq > 4 && distSq < mouseDist * mouseDist) {
              const dist = Math.sqrt(distSq);
              const force = (1 - dist / mouseDist) * 0.032;
              n.vx += (dx / dist) * force;
              n.vy += (dy / dist) * force;
            }
          }
          // Gentle speed cap + damping back to calm drift
          const speed = Math.hypot(n.vx, n.vy);
          if (speed > 1.25) {
            n.vx *= 0.94;
            n.vy *= 0.94;
          } else if (speed < 0.16) {
            n.vx *= 1.01;
            n.vy *= 1.01;
          }

          n.x += n.vx;
          n.y += n.vy;

          if (n.x < -20) n.x = width + 20;
          if (n.x > width + 20) n.x = -20;
          if (n.y < -20) n.y = height + 20;
          if (n.y > height + 20) n.y = -20;
        }
      }

      // Draw mesh links between nearby nodes
      ctx.lineWidth = 1;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]!;
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]!;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < linkDist * linkDist) {
            const alpha = (1 - Math.sqrt(dSq) / linkDist) * (isDark ? 0.24 : 0.17) * baseAlphaScale;
            const useOrange = a.accent && b.accent;
            ctx.strokeStyle = `rgba(${useOrange ? accentRgb : baseLineRgb}, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Draw glowing Forge-Orange connections from cursor to nearby nodes
      if (mouse.active) {
        ctx.lineWidth = 1.25;
        for (const n of nodes) {
          const dx = n.x - mouse.x;
          const dy = n.y - mouse.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < mouseDist * mouseDist) {
            const ratio = 1 - Math.sqrt(dSq) / mouseDist;
            const alpha = ratio * (isDark ? 0.56 : 0.42) * baseAlphaScale;
            ctx.strokeStyle = `rgba(${accentRgb}, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(mouse.x, mouse.y);
            ctx.lineTo(n.x, n.y);
            ctx.stroke();
          }
        }
      }

      // Draw nodes
      for (const n of nodes) {
        const nearCursor =
          mouse.active && (n.x - mouse.x) ** 2 + (n.y - mouse.y) ** 2 < mouseDist * mouseDist;
        const alpha = (nearCursor ? 0.85 : n.accent ? 0.52 : 0.34) * baseAlphaScale;
        ctx.fillStyle = `rgba(${nearCursor || n.accent ? accentRgb : baseLineRgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, nearCursor ? n.r + 0.9 : n.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reducedMotion && !document.hidden) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const onVisibility = () => {
      if (!document.hidden && !reducedMotion) {
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(drawFrame);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    drawFrame();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, dimmed]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      className="fnx-mesh-bg"
      aria-hidden="true"
    />
  );
}
