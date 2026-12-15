import React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { GeometryPart } from "@funkonext/contracts";

type ViewPreset = "iso" | "front" | "right" | "back" | "left" | "top" | "bottom";

const PRESET_DIRS: Record<ViewPreset, [number, number, number]> = {
  iso: [0.72, -0.82, 0.64],
  front: [0, -1, 0.08],
  right: [1, 0, 0.08],
  back: [0, 1, 0.08],
  left: [-1, 0, 0.08],
  top: [0, -0.01, 1],
  bottom: [0, -0.01, -1],
};

/**
 * High-grade Studio 3D Viewport built on Three.js:
 * - Real OrbitControls with smooth damping, pan, wheel zoom & touch support
 * - PMREM RoomEnvironment studio lighting + ACESFilmic tone mapping + soft PCF ground shadows
 * - Realistic FDM filament MeshPhysicalMaterial with optional crisp CAD edge lines, auto-rotate & section cut
 * - Clean light studio backdrop + subtle millimeter build-plate grid
 */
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
  const [showEdges, setShowEdges] = React.useState(true);
  const [autoRotate, setAutoRotate] = React.useState(false);
  const [sectionCut, setSectionCut] = React.useState(false);
  const [webglFallback, setWebglFallback] = React.useState(false);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const controlsRef = React.useRef<OrbitControls | null>(null);
  const cameraRef = React.useRef<THREE.PerspectiveCamera | null>(null);
  const fitRef = React.useRef<{ center: THREE.Vector3; dist: number }>({
    center: new THREE.Vector3(0, 0, 5),
    dist: 120,
  });
  const animGoalRef = React.useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  const moveCameraToPreset = React.useCallback((p: ViewPreset, instant = false) => {
    setPreset(p);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const { center, dist } = fitRef.current;
    const d = PRESET_DIRS[p];
    const dir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
    const goalPos = center.clone().addScaledVector(dir, dist);
    if (instant) {
      cam.position.copy(goalPos);
      ctrl.target.copy(center);
      ctrl.update();
      animGoalRef.current = null;
    } else {
      animGoalRef.current = { pos: goalPos, target: center.clone() };
    }
  }, []);

  React.useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = sectionCut;

    const scene = new THREE.Scene();

    // Studio softbox environment reflections (makes plastic/filament & metallic surfaces look crisp and real!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.2, 4000);
    camera.up.set(0, 0, 1); // RH_Z_UP standard
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 1.05;
    controls.panSpeed = 0.8;
    controls.screenSpacePanning = true;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 1.4;
    controlsRef.current = controls;

    // Cancel camera preset glide as soon as user interacts
    const onUserStart = () => {
      animGoalRef.current = null;
    };
    controls.addEventListener("start", onUserStart);

    // 3-point studio lighting with soft ground shadow
    scene.add(new THREE.HemisphereLight(0xffffff, 0xdbe3ee, 0.95));

    const keyLight = new THREE.DirectionalLight(0xfffaf3, 1.85);
    keyLight.position.set(75, -95, 145);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 450;
    keyLight.shadow.bias = -0.0006;
    keyLight.shadow.normalBias = 0.04;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe0ecff, 0.72);
    fillLight.position.set(-90, 65, 80);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffedd5, 0.52);
    rimLight.position.set(20, 110, 45);
    scene.add(rimLight);

    // Build all geometry parts
    const group = new THREE.Group();
    const box = new THREE.Box3();
    const clipPlanes = sectionCut ? [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)] : [];

    for (const part of parts) {
      if (!part.mesh || part.mesh.triangleCount === 0) continue;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(part.mesh.positions, 3));
      geom.setIndex(part.mesh.indices);
      geom.computeVertexNormals();

      const isRef = part.role === "hardware_reference";
      const baseColor = new THREE.Color(part.colorHex || "#2563eb");

      const mat = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: isRef ? 0.35 : 0.42,
        metalness: isRef ? 0.48 : 0.06,
        clearcoat: isRef ? 0.1 : 0.18,
        clearcoatRoughness: 0.38,
        envMapIntensity: 0.95,
        transparent: isRef,
        opacity: isRef ? 0.45 : 1.0,
        side: sectionCut ? THREE.DoubleSide : THREE.FrontSide,
        clippingPlanes: clipPlanes,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = !isRef;
      mesh.receiveShadow = !isRef;
      group.add(mesh);

      if (showEdges && !isRef) {
        const edgesGeom = new THREE.EdgesGeometry(geom, 28);
        const edgeMat = new THREE.LineBasicMaterial({
          color: baseColor.clone().multiplyScalar(0.45),
          transparent: true,
          opacity: 0.32,
          clippingPlanes: clipPlanes,
        });
        const lines = new THREE.LineSegments(edgesGeom, edgeMat);
        mesh.add(lines);
      }

      box.expandByObject(mesh);
    }
    scene.add(group);

    const center = box.isEmpty() ? new THREE.Vector3(0, 0, 5) : box.getCenter(new THREE.Vector3());
    const size = box.isEmpty() ? new THREE.Vector3(60, 30, 6) : box.getSize(new THREE.Vector3());
    const maxSpan = Math.max(size.x, size.y, size.z, 18);
    const radius = Math.max(size.length() * 0.56, 12);

    // Update shadow camera frustum tightly around the actual part for razor-sharp shadows
    const shadowHalf = Math.max(maxSpan * 1.15, 45);
    keyLight.shadow.camera.left = -shadowHalf;
    keyLight.shadow.camera.right = shadowHalf;
    keyLight.shadow.camera.top = shadowHalf;
    keyLight.shadow.camera.bottom = -shadowHalf;
    keyLight.shadow.camera.updateProjectionMatrix();

    // Subtle build-plate grid + soft contact shadow receiver plane at Z = -0.02
    const plateSize = Math.max(Math.ceil((maxSpan * 2.2) / 20) * 20, 100);
    const divisions = Math.min(Math.max(Math.round(plateSize / 10), 10), 32);

    const plateBg = new THREE.Mesh(
      new THREE.PlaneGeometry(plateSize, plateSize),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.92, metalness: 0.0, transparent: true, opacity: 0.65 })
    );
    plateBg.position.set(center.x, center.y, -0.04);
    plateBg.receiveShadow = false;
    scene.add(plateBg);

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(plateSize, plateSize),
      new THREE.ShadowMaterial({ opacity: 0.19 })
    );
    shadowPlane.position.set(center.x, center.y, -0.02);
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    const grid = new THREE.GridHelper(plateSize, divisions, 0x94a3b8, 0xdbe3ee);
    grid.rotation.x = Math.PI / 2;
    grid.position.set(center.x, center.y, -0.01);
    scene.add(grid);

    const fitDist = radius * 2.35;
    fitRef.current = { center, dist: fitDist };
    controls.minDistance = Math.max(radius * 0.45, 6);
    controls.maxDistance = Math.max(radius * 8, 500);

    const d = PRESET_DIRS[preset];
    const initDir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
    camera.position.copy(center).addScaledVector(initDir, fitDist);
    controls.target.copy(center);
    controls.update();

    const resize = () => {
      const w = Math.max(canvas.clientWidth || 640, 200);
      const h = Math.max(canvas.clientHeight || 500, 260);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (animGoalRef.current) {
        camera.position.lerp(animGoalRef.current.pos, 0.16);
        controls.target.lerp(animGoalRef.current.target, 0.16);
        if (camera.position.distanceTo(animGoalRef.current.pos) < 0.15) {
          camera.position.copy(animGoalRef.current.pos);
          controls.target.copy(animGoalRef.current.target);
          animGoalRef.current = null;
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      controls.removeEventListener("start", onUserStart);
      controls.dispose();
      pmrem.dispose();
      envTex.dispose();
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const m = (obj as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else if (m) m.dispose();
      });
      renderer.dispose();
    };
  }, [parts, mode, showEdges, sectionCut]);

  const zoomBy = (factor: number) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const offset = cam.position.clone().sub(ctrl.target).multiplyScalar(factor);
    cam.position.copy(ctrl.target).add(offset);
    ctrl.update();
  };

  const handleKeyNav = (e: React.KeyboardEvent) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const offset = cam.position.clone().sub(ctrl.target);
    const sph = new THREE.Spherical().setFromVector3(new THREE.Vector3(offset.x, offset.z, -offset.y));
    if (e.key === "ArrowLeft") sph.theta -= 0.18;
    else if (e.key === "ArrowRight") sph.theta += 0.18;
    else if (e.key === "ArrowUp") sph.phi = Math.max(0.08, sph.phi - 0.14);
    else if (e.key === "ArrowDown") sph.phi = Math.min(Math.PI - 0.08, sph.phi + 0.14);
    else if (e.key === "+" || e.key === "=") {
      zoomBy(0.84);
      e.preventDefault();
      return;
    } else if (e.key === "-") {
      zoomBy(1.18);
      e.preventDefault();
      return;
    } else return;
    e.preventDefault();
    const v = new THREE.Vector3().setFromSpherical(sph);
    cam.position.set(ctrl.target.x + v.x, ctrl.target.y - v.z, ctrl.target.z + v.y);
    ctrl.update();
  };

  return (
    <div className="fnx-viewport-wrap" role="region" aria-label={`Studio-Vorschau: ${title}`}>
      <div className="fnx-viewport-toolbar">
        <div role="group" aria-label="Ansichtsmodus" className="fnx-vp-group">
          <button type="button" className={`fnx-vp-btn ${mode === "3d" ? "is-active" : ""}`} aria-pressed={mode === "3d"} onClick={() => setMode("3d")}>
            3D
          </button>
          <button type="button" className={`fnx-vp-btn ${mode === "2d" ? "is-active" : ""}`} aria-pressed={mode === "2d"} onClick={() => setMode("2d")}>
            2D
          </button>
        </div>

        {mode === "3d" && !webglFallback && (
          <>
            <div role="group" aria-label="Perspektiven" className="fnx-vp-group">
              {(["iso", "front", "top", "right", "back", "left", "bottom"] as ViewPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`fnx-vp-btn ${preset === p ? "is-active" : ""}`}
                  onClick={() => moveCameraToPreset(p)}
                >
                  {p === "iso" ? "Iso" : p === "front" ? "Vorn" : p === "right" ? "Rechts" : p === "back" ? "Hinten" : p === "left" ? "Links" : p === "top" ? "Oben" : "Unten"}
                </button>
              ))}
            </div>

            <div role="group" aria-label="Darstellung & Zoom" className="fnx-vp-group">
              <button type="button" className={`fnx-vp-btn ${showEdges ? "is-active" : ""}`} aria-pressed={showEdges} onClick={() => setShowEdges((v) => !v)} title="CAD-Kantenlinien">
                Kanten
              </button>
              <button type="button" className={`fnx-vp-btn ${sectionCut ? "is-active" : ""}`} aria-pressed={sectionCut} onClick={() => setSectionCut((v) => !v)} title="Schnittansicht durch Bauteilmitte">
                Schnitt
              </button>
              <button type="button" className={`fnx-vp-btn ${autoRotate ? "is-active" : ""}`} aria-pressed={autoRotate} onClick={() => setAutoRotate((v) => !v)} title="Automatisch drehen">
                Drehen
              </button>
              <button type="button" className="fnx-vp-btn" aria-label="Verkleinern" onClick={() => zoomBy(1.2)}>−</button>
              <button type="button" className="fnx-vp-btn" aria-label="Vergrößern" onClick={() => zoomBy(0.82)}>+</button>
              <button type="button" className="fnx-vp-btn" onClick={() => moveCameraToPreset("iso")}>Einpassen</button>
            </div>
          </>
        )}
      </div>

      {mode === "2d" || webglFallback ? (
        <div className="fnx-viewport-2d" dangerouslySetInnerHTML={{ __html: svgTopView || "<p>Keine 2D-Draufsicht verfügbar.</p>" }} />
      ) : (
        <div className="fnx-viewport-stage">
          <canvas
            ref={canvasRef}
            tabIndex={0}
            onKeyDown={handleKeyNav}
            className="fnx-viewport-canvas"
            aria-label="Interaktive 3D-Studio-Vorschau. Links ziehen zum Drehen, Rechts ziehen zum Verschieben, Mausrad zum Zoomen."
          />
          <div className="fnx-vp-hint" aria-hidden="true">
            Ziehen: Drehen · Rechtsklick: Verschieben · Mausrad: Zoom · RH_Z_UP (mm)
          </div>
        </div>
      )}
    </div>
  );
}
