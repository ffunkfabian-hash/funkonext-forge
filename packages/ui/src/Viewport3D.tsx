import React from "react";
import * as THREE from "three";
import type { GeometryPart } from "@funkonext/contracts";

type ViewPreset = "iso" | "front" | "right" | "back" | "left" | "top" | "bottom";

const PRESET_ANGLES: Record<ViewPreset, [number, number]> = {
  iso: [-Math.PI / 3, Math.asin(1 / Math.sqrt(3))],
  front: [-Math.PI / 2, 0.01],
  right: [0, 0.01],
  back: [Math.PI / 2, 0.01],
  left: [Math.PI, 0.01],
  top: [-Math.PI / 2, Math.PI / 2 - 0.01],
  bottom: [-Math.PI / 2, -Math.PI / 2 + 0.01],
};

export function Viewport3D({
  parts,
  svgTopView,
  title,
}: {
  parts: GeometryPart[];
  svgTopView?: string;
  title: string;
}) {
  const [mode, setMode] = React.useState<"3d" | "2d">("3d");
  const [preset, setPreset] = React.useState<ViewPreset>("iso");
  const [zoom, setZoom] = React.useState(1);
  const [webglFallback, setWebglFallback] = React.useState(false);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const anglesRef = React.useRef<{ az: number; el: number }>({ az: PRESET_ANGLES.iso[0], el: PRESET_ANGLES.iso[1] });
  const redrawRef = React.useRef<() => void>(() => {});

  React.useEffect(() => {
    if (mode !== "3d" || !canvasRef.current) return;
    const canvas = canvasRef.current;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      setWebglFallback(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 2000);
    camera.up.set(0, 0, 1); // RH_Z_UP standard!

    scene.add(new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.55));
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.8);
    keyLight.position.set(60, -80, 120);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.9);
    rimLight.position.set(-70, 70, 50);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(120, 24, 0xc2410c, 0xcbd5e1);
    grid.rotation.x = Math.PI / 2;
    scene.add(grid);

    const group = new THREE.Group();
    const box = new THREE.Box3();
    for (const part of parts) {
      if (!part.mesh || part.mesh.triangleCount === 0) continue;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(part.mesh.positions, 3));
      geom.setIndex(part.mesh.indices);
      geom.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(part.colorHex || "#334155"),
        roughness: 0.65,
        metalness: part.role === "hardware_reference" ? 0.45 : 0.08,
        transparent: part.role === "hardware_reference",
        opacity: part.role === "hardware_reference" ? 0.55 : 1,
      });
      const mesh = new THREE.Mesh(geom, mat);
      group.add(mesh);
      box.expandByObject(mesh);
    }
    scene.add(group);

    const center = box.isEmpty() ? new THREE.Vector3(0, 0, 0) : box.getCenter(new THREE.Vector3());
    const size = box.isEmpty() ? new THREE.Vector3(50, 26, 6) : box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.65, 10);

    const render = () => {
      const w = canvas.clientWidth || 640;
      const h = canvas.clientHeight || 420;
      if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
        renderer.setSize(w, h, false);
      }
      camera.aspect = w / h;
      const dist = (radius * 2.4) / zoom;
      const { az, el } = anglesRef.current;
      camera.position.set(
        center.x + dist * Math.cos(az) * Math.cos(el),
        center.y + dist * Math.sin(az) * Math.cos(el),
        center.z + dist * Math.sin(el)
      );
      camera.lookAt(center);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    redrawRef.current = render;
    render();

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      anglesRef.current.az -= dx * 0.01;
      anglesRef.current.el = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, anglesRef.current.el + dy * 0.01));
      render();
    };
    const onUp = () => { dragging = false; };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.max(0.4, Math.min(4, Number((z * (e.deltaY > 0 ? 0.9 : 1.1)).toFixed(2)))));
    };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("wheel", onWheel);
      renderer.dispose();
    };
  }, [parts, mode, zoom]);

  const applyPreset = (p: ViewPreset) => {
    setPreset(p);
    anglesRef.current = { az: PRESET_ANGLES[p][0], el: PRESET_ANGLES[p][1] };
    redrawRef.current();
  };

  const rotateByKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") anglesRef.current.az -= 0.15;
    else if (e.key === "ArrowRight") anglesRef.current.az += 0.15;
    else if (e.key === "ArrowUp") anglesRef.current.el = Math.min(1.5, anglesRef.current.el + 0.15);
    else if (e.key === "ArrowDown") anglesRef.current.el = Math.max(-1.5, anglesRef.current.el - 0.15);
    else if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(4, Number((z * 1.15).toFixed(2))));
    else if (e.key === "-") setZoom((z) => Math.max(0.4, Number((z / 1.15).toFixed(2))));
    else return;
    e.preventDefault();
    redrawRef.current();
  };

  return (
    <div className="fnx-viewport-wrap" role="region" aria-label={`Vorschau: ${title}`}>
      <div className="fnx-viewport-toolbar">
        <div role="group" aria-label="Ansichtsmodus" style={{ display: "flex", gap: 4 }}>
          <button type="button" className="fnx-btn fnx-btn--sm" aria-pressed={mode === "3d"} onClick={() => setMode("3d")}>
            3D
          </button>
          <button type="button" className="fnx-btn fnx-btn--sm" aria-pressed={mode === "2d"} onClick={() => setMode("2d")}>
            2D
          </button>
        </div>
        {mode === "3d" && !webglFallback && (
          <>
            <div role="group" aria-label="Perspektiven" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {(["iso", "front", "right", "back", "left", "top", "bottom"] as ViewPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  className="fnx-btn fnx-btn--sm"
                  style={preset === p ? { background: "#b34d1a", color: "#fff", borderColor: "#b34d1a" } : undefined}
                  onClick={() => applyPreset(p)}
                >
                  {p === "iso" ? "Iso" : p === "front" ? "Vorn" : p === "right" ? "Rechts" : p === "back" ? "Hinten" : p === "left" ? "Links" : p === "top" ? "Oben" : "Unten"}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Zoom" style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <button type="button" className="fnx-btn fnx-btn--sm" aria-label="Verkleinern" onClick={() => setZoom((z) => Math.max(0.4, Number((z / 1.2).toFixed(2))))}>−</button>
              <span className="fnx-tabular" style={{ minWidth: 46, textAlign: "center", fontSize: 12, fontWeight: 700 }}>{Math.round(zoom * 100)} %</span>
              <button type="button" className="fnx-btn fnx-btn--sm" aria-label="Vergrößern" onClick={() => setZoom((z) => Math.min(4, Number((z * 1.2).toFixed(2))))}>+</button>
              <button type="button" className="fnx-btn fnx-btn--sm" onClick={() => { setZoom(1); applyPreset("iso"); }}>Einpassen</button>
            </div>
          </>
        )}
      </div>

      {mode === "2d" || webglFallback ? (
        <div className="fnx-viewport-2d" dangerouslySetInnerHTML={{ __html: svgTopView || "<p>Keine 2D-Draufsicht verfügbar.</p>" }} />
      ) : (
        <canvas
          ref={canvasRef}
          tabIndex={0}
          onKeyDown={rotateByKey}
          className="fnx-viewport-canvas"
          aria-label="Interaktive 3D-Vorschau. Ziehen oder Pfeiltasten zum Drehen, Plus und Minus zum Zoomen."
        />
      )}
    </div>
  );
}
