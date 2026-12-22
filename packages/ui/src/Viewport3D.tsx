import React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { GeometryPart } from "@funkonext/contracts";
import { svgDataUrl } from "./helpers.js";

type ViewPreset = "iso" | "front" | "right" | "back" | "left" | "top" | "bottom";

const PRESET_DIRS: Record<ViewPreset, [number, number, number]> = {
  iso: [0.58, -0.82, 0.72],
  front: [0, -1, 0.04],
  right: [1, 0, 0.04],
  back: [0, 1, 0.04],
  left: [-1, 0, 0.04],
  top: [0, -0.01, 1],
  bottom: [0, -0.01, -1],
};

/** Camera distance at which the whole box is visible from `dir`, whatever the shape of the window. */
function fitDistance(size: THREE.Vector3, dir: THREE.Vector3, camera: THREE.PerspectiveCamera): number {
  const toView = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), camera.up).transpose();
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let dist = 0;
  for (let i = 0; i < 8; i++) {
    const corner = new THREE.Vector3(i & 1 ? size.x : -size.x, i & 2 ? size.y : -size.y, i & 4 ? size.z : -size.z);
    corner.multiplyScalar(0.5).applyMatrix4(toView);
    dist = Math.max(dist, corner.z + Math.abs(corner.y) / tanV, corner.z + Math.abs(corner.x) / (tanV * camera.aspect));
  }
  // Room for the controls at the edges; very small parts stay recognisable as small
  return Math.max(dist * 1.22, 27);
}

/**
 * Crisp CAD Studio 3D Viewport inspired by the classic Keychain-Forge inspection look:
 * - Matte flat-shaded FDM filament rendering with balanced 3-point CAD studio lighting
 * - Dark slate blueprint grid backdrop (adapts cleanly to dark & light themes) with floating translucent HUD
 * - Smooth OrbitControls (drag, pan, wheel zoom, touch) + bottom-right [- / + / Fit] controls & bottom-left X/Y triad
 * - Toggleable 3D / 2D front view, dimension overlay ("Maße"), camera presets & optional section cut
 */
export function Viewport3D({
  parts,
  svgTopView,
  title,
  pinned = false,
  onTogglePin,
  onPickPart,
  selectedPartIds,
}: {
  parts: GeometryPart[];
  svgTopView?: string;
  title: string;
  pinned?: boolean;
  onTogglePin?: () => void;
  /** Optional: a click (not a drag) on a part names it; a click into empty space passes null. */
  onPickPart?: (partId: string | null) => void;
  /** Optional: these parts glow softly, for example the module chosen in a plan. */
  selectedPartIds?: readonly string[];
}) {
  const [mode, setMode] = React.useState<"3d" | "2d">("3d");
  const [preset, setPreset] = React.useState<ViewPreset>("iso");
  const [showDims, setShowDims] = React.useState(true);
  const [sectionCut, setSectionCut] = React.useState(false);
  const [webglFallback, setWebglFallback] = React.useState(false);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const controlsRef = React.useRef<OrbitControls | null>(null);
  const cameraRef = React.useRef<THREE.PerspectiveCamera | null>(null);
  const fitRef = React.useRef({ center: new THREE.Vector3(0, 0, 5), size: new THREE.Vector3(60, 30, 6) });
  const animGoalRef = React.useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const presetRef = React.useRef(preset);
  presetRef.current = preset;
  const pickRef = React.useRef(onPickPart);
  pickRef.current = onPickPart;
  const meshesRef = React.useRef<Array<{ partId: string; mesh: THREE.Mesh }>>([]);
  const stageRef = React.useRef<{ scene: THREE.Scene; renderer: THREE.WebGLRenderer; draw: () => void } | null>(null);
  /** The member turned or zoomed the view; new geometry then leaves the camera where it is. */
  const ownViewRef = React.useRef(false);

  const moveCameraToPreset = React.useCallback((p: ViewPreset, instant = false) => {
    setPreset(p);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    ownViewRef.current = false;
    const { center, size } = fitRef.current;
    const d = PRESET_DIRS[p];
    const dir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
    const goalPos = center.clone().addScaledVector(dir, fitDistance(size, dir, cam));
    if (instant) {
      cam.position.copy(goalPos);
      ctrl.target.copy(center);
      ctrl.update();
      animGoalRef.current = null;
    } else {
      animGoalRef.current = { pos: goalPos, target: center.clone() };
    }
    stageRef.current?.draw();
  }, []);

  const zoomBy = React.useCallback((factor: number) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    animGoalRef.current = null;
    ownViewRef.current = true;
    const offset = cam.position.clone().sub(ctrl.target);
    const nextLen = Math.min(Math.max(offset.length() * factor, ctrl.minDistance), ctrl.maxDistance);
    offset.setLength(nextLen);
    cam.position.copy(ctrl.target).add(offset);
    ctrl.update();
  }, []);

  // Renderer, camera and controls live as long as the 3D view is open; the parts are exchanged below
  React.useEffect(() => {
    if (mode !== "3d" || !canvasRef.current) return;
    const canvas = canvasRef.current;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      setWebglFallback(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(32, 1, 0.2, 4000);
    camera.up.set(0, 0, 1); // RH_Z_UP standard
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 1.05;
    controls.panSpeed = 0.8;
    controls.screenSpacePanning = true;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controlsRef.current = controls;

    const onUserStart = () => {
      animGoalRef.current = null;
      ownViewRef.current = true;
    };
    controls.addEventListener("start", onUserStart);

    // Classic crisp CAD 3-point lighting (warm key + cool rim + soft hemisphere)
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb6c1d4, 1.55));
    const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.05);
    keyLight.position.set(70, -90, 140);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdaebff, 1.0);
    rimLight.position.set(-70, 85, 75);
    scene.add(rimLight);

    // Frames are only drawn while something moves: an open page must not keep the graphics card busy
    let rafId = 0;
    const frame = () => {
      rafId = 0;
      const goal = animGoalRef.current;
      if (goal) {
        camera.position.lerp(goal.pos, 0.16);
        controls.target.lerp(goal.target, 0.16);
        if (camera.position.distanceTo(goal.pos) < 0.08) {
          camera.position.copy(goal.pos);
          controls.target.copy(goal.target);
          animGoalRef.current = null;
        }
      }
      // Fires "change" while the damping still turns the view, which asks for the next frame
      controls.update();
      renderer.render(scene, camera);
      if (animGoalRef.current) draw();
    };
    const draw = () => {
      if (!rafId) rafId = requestAnimationFrame(frame);
    };
    controls.addEventListener("change", draw);
    stageRef.current = { scene, renderer, draw };

    const resize = () => {
      const w = Math.max(canvas.clientWidth || 640, 200);
      const h = Math.max(canvas.clientHeight || 500, 220);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      draw();
    };
    resize();
    canvas.addEventListener("webglcontextrestored", draw);

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);
    window.addEventListener("resize", resize);

    // Picking: only a click that did not turn the view counts; with two fingers on the glass (zoom) nothing is picked
    const active = new Set<number>();
    let down: { id: number; x: number; y: number } | null = null;
    let multi = false;
    const onDown = (e: PointerEvent) => {
      active.add(e.pointerId);
      if (active.size > 1) multi = true;
      down = active.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    };
    const onUp = (e: PointerEvent) => {
      active.delete(e.pointerId);
      const start = down;
      const wasMulti = multi;
      if (active.size === 0) multi = false;
      if (start?.id === e.pointerId) down = null;
      if (!pickRef.current || wasMulti || !start || start.id !== e.pointerId || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
      const rect = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObjects(meshesRef.current.map((m) => m.mesh), false)[0];
      pickRef.current(hit ? meshesRef.current.find((m) => m.mesh === hit.object)?.partId ?? null : null);
    };
    const onCancel = (e: PointerEvent) => {
      active.delete(e.pointerId);
      if (down?.id === e.pointerId) down = null;
      if (active.size === 0) multi = false;
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("webglcontextrestored", draw);
      controls.removeEventListener("start", onUserStart);
      controls.removeEventListener("change", draw);
      controls.dispose();
      renderer.dispose();
      stageRef.current = null;
      ownViewRef.current = false;
    };
  }, [mode]);

  React.useEffect(() => {
    const stage = stageRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!stage || !camera || !controls) return;

    // Build all geometry parts with crisp matte flat-shaded CAD filament finish
    const group = new THREE.Group();
    meshesRef.current = [];
    const box = new THREE.Box3();
    // Goes through the middle of the model, wherever that lies
    const cut = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const clipPlanes = sectionCut ? [cut] : [];
    stage.renderer.localClippingEnabled = sectionCut;

    for (const part of parts) {
      if (!part.mesh || part.mesh.triangleCount === 0) continue;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(part.mesh.positions, 3));
      geom.setIndex(part.mesh.indices);
      geom.computeVertexNormals();

      const isRef = part.role === "hardware_reference";
      const baseColor = new THREE.Color(part.colorHex || "#64748b");

      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: isRef ? 0.45 : 0.72,
        metalness: isRef ? 0.35 : 0.04,
        flatShading: true,
        transparent: isRef,
        opacity: isRef ? 0.42 : 1.0,
        side: sectionCut ? THREE.DoubleSide : THREE.FrontSide,
        clippingPlanes: clipPlanes,
      });

      const mesh = new THREE.Mesh(geom, mat);
      meshesRef.current.push({ partId: part.partId, mesh });
      group.add(mesh);
      box.expandByObject(mesh);
    }
    stage.scene.add(group);

    const center = box.isEmpty() ? new THREE.Vector3(0, 0, 5) : box.getCenter(new THREE.Vector3());
    const size = box.isEmpty() ? new THREE.Vector3(60, 30, 6) : box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.54, 12);
    cut.constant = -center.y;

    const before = fitRef.current;
    fitRef.current = { center, size };
    controls.minDistance = Math.max(radius * 0.45, 6);
    controls.maxDistance = Math.max(radius * 8, 500);

    if (ownViewRef.current) {
      // Same direction and same share of the window, also when the part has grown or moved
      const offset = camera.position.clone().sub(controls.target);
      const dir = offset.clone().normalize();
      offset.multiplyScalar(fitDistance(size, dir, camera) / fitDistance(before.size, dir, camera));
      controls.target.add(center).sub(before.center);
      camera.position.copy(controls.target).add(offset);
    } else {
      const d = PRESET_DIRS[presetRef.current];
      const dir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
      camera.position.copy(center).addScaledVector(dir, fitDistance(size, dir, camera));
      controls.target.copy(center);
      animGoalRef.current = null;
    }
    controls.update();
    stage.draw();

    return () => {
      meshesRef.current = [];
      stage.scene.remove(group);
      for (const obj of group.children as THREE.Mesh[]) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    };
  }, [parts, mode, sectionCut]);

  const selectedKey = (selectedPartIds ?? []).join("\n");
  React.useEffect(() => {
    const chosen = new Set(selectedKey ? selectedKey.split("\n") : []);
    for (const { partId, mesh } of meshesRef.current) {
      (mesh.material as THREE.MeshStandardMaterial).emissive.set(chosen.has(partId) ? 0x7a3a0c : 0x000000);
    }
    stageRef.current?.draw();
  }, [selectedKey, parts, mode, sectionCut]);

  // Compute overall bounding box summary in mm directly from mesh positions
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const p of parts) {
    const pos = p.mesh?.positions;
    if (!pos || pos.length < 3) continue;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]!;
      const y = pos[i + 1]!;
      const z = pos[i + 2]!;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
  }
  const hasBounds = Number.isFinite(minX);
  const fmtMm = (v: number) => {
    const r = Math.round(v * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1).replace(".", ",");
  };
  const dimText = hasBounds
    ? `${fmtMm(maxX - minX)} × ${fmtMm(maxY - minY)} × ${fmtMm(maxZ - minZ)} mm`
    : "—";

  const viewButtons: Array<[ViewPreset, string]> = [
    ["iso", "Iso"],
    ["front", "Vorn"],
    ["top", "Oben"],
    ["right", "Rechts"],
    ["back", "Hinten"],
    ["bottom", "Unten"],
  ];

  return (
    <figure className="fnx-cad-figure" style={{ margin: 0 }}>
      <div className="fnx-viewport-wrap fnx-viewport-wrap--cad">
        {/* Top-left floating Keychain-Forge style HUD */}
        <div className="fnx-hud-top" role="toolbar" aria-label="Ansichtssteuerung">
          <div className="fnx-hud-left">
            <div className="fnx-hud-pill">
              <button
                type="button"
                className={`fnx-hud-btn${mode === "3d" ? " is-active" : ""}`}
                aria-pressed={mode === "3d"}
                onClick={() => setMode("3d")}
              >
                3D
              </button>
              <button
                type="button"
                className={`fnx-hud-btn${mode === "2d" ? " is-active" : ""}`}
                aria-pressed={mode === "2d"}
                onClick={() => setMode("2d")}
              >
                2D
              </button>
            </div>

            <button
              type="button"
              className={`fnx-hud-chip fnx-hud-dims-btn${showDims ? " is-active" : ""}`}
              aria-pressed={showDims}
              onClick={() => setShowDims((v) => !v)}
            >
              Maße
            </button>

            {mode === "3d" && (
              <button
                type="button"
                className={`fnx-hud-chip${sectionCut ? " is-active" : ""}`}
                aria-pressed={sectionCut}
                onClick={() => setSectionCut((v) => !v)}
              >
                Schnitt
              </button>
            )}

            {onTogglePin && (
              <button
                type="button"
                className={`fnx-hud-chip fnx-hud-pin-btn${pinned ? " is-active" : ""}`}
                aria-pressed={pinned}
                title="3D-Vorschau beim Scrollen oben fixieren"
                onClick={onTogglePin}
              >
                {pinned ? "📌 Fixiert" : "📌 Fixieren"}
              </button>
            )}
          </div>

          {mode === "3d" && (
            <>
              <div className="fnx-hud-pill fnx-hud-views" role="group" aria-label="Kamera-Perspektiven">
                {viewButtons.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`fnx-hud-btn${preset === key ? " is-active" : ""}`}
                    aria-pressed={preset === key}
                    onClick={() => moveCameraToPreset(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                className="fnx-hud-view-select"
                aria-label="Kamera-Perspektive"
                value={preset}
                onChange={(e) => moveCameraToPreset(e.target.value as ViewPreset)}
              >
                {viewButtons.map(([key, label]) => (
                  <option key={key} value={key}>
                    Ansicht: {label}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        {/* Center Stage */}
        {mode === "3d" && !webglFallback ? (
          <div className="fnx-viewport-stage">
            <canvas
              ref={canvasRef}
              className="fnx-viewport-canvas"
              tabIndex={0}
              aria-label={`Interaktive 3D-Ansicht: ${title} (${dimText})`}
            />

            {/* Dimension overlay pill (bottom-center) */}
            {showDims && hasBounds && (
              <div className="fnx-hud-dims fnx-tabular" aria-live="polite">
                B {fmtMm(maxX - minX)} mm · T {fmtMm(maxY - minY)} mm · H {fmtMm(maxZ - minZ)} mm
              </div>
            )}

            {/* Classic bottom-left X/Y CAD axis triad */}
            <svg className="fnx-hud-axes" width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
              <line x1="8" y1="34" x2="34" y2="34" stroke="#f97316" strokeWidth="1.6" />
              <text x="36" y="37" fill="#f97316" fontSize="9" fontWeight="700" fontFamily="monospace">X</text>
              <line x1="8" y1="34" x2="8" y2="10" stroke="#94a3b8" strokeWidth="1.6" />
              <text x="5" y="8" fill="#cbd5e1" fontSize="9" fontWeight="700" fontFamily="monospace">Y</text>
            </svg>

            {/* Classic bottom-right [- / + / Fit] zoom pill */}
            <div className="fnx-hud-zoom" role="group" aria-label="Zoom und Einpassen">
              <button type="button" className="fnx-hud-btn" title="Herauszoomen" aria-label="Herauszoomen" onClick={() => zoomBy(1.25)}>−</button>
              <button type="button" className="fnx-hud-btn" title="Hineinzoomen" aria-label="Hineinzoomen" onClick={() => zoomBy(0.8)}>+</button>
              <button type="button" className="fnx-hud-btn" title="Ansicht einpassen" aria-label="Ansicht einpassen" onClick={() => moveCameraToPreset("iso")}>⛶</button>
            </div>
          </div>
        ) : (
          <div className="fnx-viewport-2d" aria-label={`2D-Frontansicht: ${title}`}>
            {svgTopView ? (
              // As an image, markup from a shared project can never run as part of the page
              <img src={svgDataUrl(svgTopView)} alt="" />
            ) : (
              <div style={{ textAlign: "center", color: "#cbd5e1" }}>
                <strong>2D-Vorschau</strong>
                <div className="fnx-tabular" style={{ marginTop: 6 }}>{dimText}</div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Classic subtle status caption bar underneath canvas */}
      <figcaption className="fnx-cad-caption">
        <span className="fnx-cad-hint-desktop">Vorschau · Ziehen / 1 Finger = Drehen · Scroll / 2 Finger = Zoom &amp; Schieben</span>
        <span className="fnx-tabular" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 7, height: 7, borderRadius: 99, background: "#f97316", display: "inline-block" }} />
          <strong>{dimText}</strong>
          <span>({parts.length} {parts.length === 1 ? "Körper" : "Körper"})</span>
        </span>
      </figcaption>
    </figure>
  );
}
