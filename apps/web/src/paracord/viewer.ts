import * as THREE from "three";
import { looseTail, maxTailPoints, shapeTail, tailOffsets } from "./pull.js";
import type { CordMovement } from "./motion.js";
import type { Cord, CordMove, CordScene, Fixture, Vec3 } from "./types.js";

/**
 * 3D view and top view of the cords. Keychain Forge 1.23 built this on its general model viewer, which no longer
 * exists; this class brings the few parts it needs itself: orbit with mouse, touch and keys, framing and projection.
 */

const curveFor = (points: Vec3[]) => new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)), false, "centripetal");

export interface PreparedCord extends Cord {
  curve: THREE.CatmullRomCurve3;
  length: number;
  split: number;
  samples: THREE.Vector3[];
  radius: number;
}

export interface CordBend {
  index: number;
  point: THREE.Vector3;
  at: number;
  insert: boolean;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
}

interface PullState {
  index: number;
  position: number;
  surface: HTMLCanvasElement;
  home: THREE.Vector3;
  bend: CordBend | null;
  cord: PreparedCord;
  homeSample: number;
  geometry: THREE.BufferGeometry | undefined;
  offsetX: number;
  offsetY: number;
  tip: THREE.Vector3;
  pending?: THREE.Vector3;
  frame: number;
}

interface ActiveMovement {
  elapsed: number;
  last: number;
  drawn: number;
  paused: boolean;
}

export type ViewDirection = "front" | "side" | "back" | "round";
export type MovementStatus = "idle" | "playing" | "paused";

function braidTexture(): THREE.CanvasTexture {
  const tile = document.createElement("canvas");
  const size = 128;
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext("2d")!;
  const pixels = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const a = 6 * (u + v), b = 6 * (u - v);
      const da = a - Math.round(a), db = b - Math.round(b);
      const ribA = Math.exp(-22 * da * da), ribB = Math.exp(-22 * db * db);
      const top = ((Math.round(a) + Math.round(b)) & 1) === 0 ? ribA : ribB;
      const underneath = top === ribA ? ribB : ribA;
      const strand = top > 0.24 ? top : underneath * 0.82;
      const threads = 4 * Math.cos(2 * Math.PI * 4 * (top === ribA ? da : db));
      const shade = Math.round(Math.min(255, 154 + 96 * strand + threads));
      const index = (y * size + x) * 4;
      pixels.data.set([shade, shade, shade, 255], index);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** A tube with flat end caps, so cut cord ends look solid. */
function closedTube(curve: THREE.Curve<THREE.Vector3>, radius: number, steps: number, sides: number): THREE.BufferGeometry {
  const geometry = new THREE.TubeGeometry(curve, steps, radius, sides, false);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const points = [...position.array], normals = [...normal.array], tex = [...uv.array], indices = [...geometry.index!.array];
  for (const end of [0, 1]) {
    const cap = points.length / 3, center = curve.getPointAt(end), direction = curve.getTangentAt(end).multiplyScalar(end ? 1 : -1);
    points.push(center.x, center.y, center.z);
    normals.push(direction.x, direction.y, direction.z);
    tex.push(end, 0.5);
    const offset = end * steps * (sides + 1);
    for (let i = 0; i <= sides; i++) {
      points.push(position.getX(offset + i), position.getY(offset + i), position.getZ(offset + i));
      normals.push(direction.x, direction.y, direction.z);
      tex.push(end, i / sides);
      if (i) indices.push(cap, end ? cap + i + 1 : cap + i, end ? cap + i : cap + i + 1);
    }
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(tex, 2));
  geometry.setIndex(indices);
  return geometry;
}

export function prepareCord(cord: Cord): PreparedCord {
  const curve = curveFor(cord.points);
  const length = curve.getLength();
  const distances = cord.second === undefined ? null : curve.getLengths((cord.points.length - 1) * 8);
  const split = distances ? distances[cord.join! * 8]! / distances.at(-1)! : 1;
  const samples = curve.getSpacedPoints(Math.max(32, Math.ceil(length * 2.7)));
  const radius = cord.core ? 0.88 : 1.04;
  return { ...cord, curve, length, split, samples, radius };
}

function ropeGeometry(cord: PreparedCord, colors: string[], moving = false): THREE.BufferGeometry {
  const { curve, length, radius, split } = cord;
  const steps = moving ? Math.max(28, Math.min(205, Math.ceil(length * 1.7))) : Math.max(40, Math.min(1000, Math.ceil(length * 4)));
  const geometry = closedTube(curve, radius, steps, moving ? 10 : 16);
  const uv = geometry.attributes.uv as THREE.BufferAttribute, vertexColors: number[] = [];
  const start = new THREE.Color(colors[cord.colorIndex ?? cord.index]);
  const end = new THREE.Color(colors[cord.secondColorIndex ?? cord.second ?? cord.index]);
  const color = new THREE.Color();
  for (let i = 0; i < uv.count; i++) {
    const s = uv.getX(i);
    uv.setX(i, (s * length) / 7.6);
    color.copy(s < split ? start : end);
    vertexColors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(vertexColors, 3));
  return geometry;
}

type RopeMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

function ropeMesh(cord: PreparedCord, colors: string[], texture: THREE.Texture | null): RopeMesh {
  const geometry = ropeGeometry(cord, colors);
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, map: texture, bumpMap: texture, bumpScale: 0.127, roughness: 0.77 }));
}

function fixtureParts(fixture: Fixture): THREE.Mesh[] {
  const metal = { color: "#aab6c8", metalness: 0.61, roughness: 0.27 };
  if (fixture.type === "ring") {
    return [new THREE.Mesh(closedTube(curveFor(fixture.points), fixture.radius, 272, 12), new THREE.MeshStandardMaterial(metal))];
  }
  const { width, height, y, jawGap } = fixture;
  return [-1, 1].map((side) => {
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(width, height, 1.45), new THREE.MeshStandardMaterial(metal));
    jaw.position.set(0, y, side * (jawGap / 2 + 0.72));
    return jaw;
  });
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else material?.dispose();
  });
}

const reducedMotion = (): MediaQueryList | { matches: boolean } =>
  typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

export class CordViewer {
  readonly canvas: HTMLCanvasElement;
  readonly plan: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer | null = null;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.5, 4000);
  readonly model = new THREE.Group();
  azimuth = 0.12;
  elevation = 0.11;
  zoom = 1;
  radius = 30;
  rate = 1;
  ringFocused = false;
  /** Called with the canvas or top view after each drawing; the workbench places its grips there. */
  onProjection: ((surface: HTMLCanvasElement) => void) | null = null;
  /** Called when the state of an animation changes. */
  onMovementStatus: ((status: MovementStatus) => void) | null = null;

  paths: PreparedCord[] = [];
  finalPaths: PreparedCord[] = [];
  previewPaths: PreparedCord[] | null = null;
  ends: Array<{ index: number; point: THREE.Vector3 }> = [];
  loop: THREE.Vector3 | null = null;
  pull: PullState | null = null;
  activeMovement: ActiveMovement | null = null;
  moveRecord: { frame: CordMovement; done: () => void } | null = null;
  fixture: Fixture | null = null;
  planScale = 1;
  planProject: ((point: THREE.Vector3) => ProjectedPoint) | null = null;

  private readonly onUnavailable: () => void;
  private readonly texture: THREE.CanvasTexture | null = null;
  private readonly motion = reducedMotion();
  private readonly observer: ResizeObserver | null;
  private ropes: RopeMesh[] = [];
  private previewMeshes: THREE.Mesh[] = [];
  private previewFrame: { position: THREE.Vector3; radius: number } | null = null;
  private planBounds: [number, number, number, number] = [-10, 10, -10, 10];
  private previewPlanBounds: [number, number, number, number] | null = null;
  private hardware: THREE.Vector3[] = [];
  private colors: string[] = [];
  private tracer: THREE.CatmullRomCurve3 | null = null;
  private marker: THREE.Mesh | null = null;
  private trace: THREE.Vector3 | null = null;
  private frame = 0;
  private motionFrame = 0;
  private drawFrame = 0;
  private orbitPointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private readonly cleanup: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement, plan: HTMLCanvasElement, onUnavailable: () => void) {
    this.canvas = canvas;
    this.plan = plan;
    this.onUnavailable = onUnavailable;
    let context: WebGL2RenderingContext | null = null;
    try {
      context = canvas.getContext("webgl2", { alpha: true, antialias: true });
      if (context) this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
    } catch {
      this.renderer = null;
    }
    if (this.renderer) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.texture = braidTexture();
      // Light as in the studio viewport, turned to a scene with y pointing up, plus the cool back light of the original
      this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb6c1d4, 1.55));
      const key = new THREE.DirectionalLight(0xfff6e8, 2.05);
      key.position.set(70, 140, 90);
      const rim = new THREE.DirectionalLight(0xdaebff, 1.0);
      rim.position.set(-70, 75, -85);
      const back = new THREE.DirectionalLight(0xd9e6ff, 1.75);
      back.position.set(2, 3, -4);
      this.scene.add(key, rim, back);
      this.scene.add(this.model);
      const lost = (event: Event) => {
        event.preventDefault();
        if (!this.renderer) return;
        // The view stays in the plan from now on; the memory of the lost context is given back
        this.renderer.dispose();
        this.renderer = null;
        this.onUnavailable();
      };
      canvas.addEventListener("webglcontextlost", lost);
      this.cleanup.push(() => canvas.removeEventListener("webglcontextlost", lost));
      this.bindOrbit();
    }
    this.observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
      this.draw();
      this.drawPlan();
    }) : null;
    if (plan.parentElement) this.observer?.observe(plan.parentElement);
    this.fit();
  }

  private listen<K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, handler: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, handler as EventListener, options);
    this.cleanup.push(() => target.removeEventListener(type, handler as EventListener, options));
  }

  /** Drag to turn, pinch or wheel to zoom, arrow keys and plus/minus on the focused canvas. */
  private bindOrbit() {
    const canvas = this.canvas;
    this.listen(canvas, "pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      this.orbitPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.orbitPointers.size === 2) {
        const [a, b] = [...this.orbitPointers.values()];
        this.pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      }
      try { canvas.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
    });
    this.listen(canvas, "pointermove", (event) => {
      const previous = this.orbitPointers.get(event.pointerId);
      if (!previous || this.pull) return;
      const next = { x: event.clientX, y: event.clientY };
      this.orbitPointers.set(event.pointerId, next);
      if (this.orbitPointers.size >= 2) {
        const [a, b] = [...this.orbitPointers.values()];
        const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (this.pinch > 0 && distance > 0) this.setZoom(this.zoom * (this.pinch / distance));
        this.pinch = distance;
        return;
      }
      this.azimuth -= (next.x - previous.x) * 0.008;
      this.elevation = Math.max(-1.45, Math.min(1.45, this.elevation + (next.y - previous.y) * 0.008));
      this.requestDraw();
    });
    const release = (event: PointerEvent) => {
      this.orbitPointers.delete(event.pointerId);
      if (this.orbitPointers.size < 2) this.pinch = 0;
    };
    this.listen(canvas, "pointerup", release);
    this.listen(canvas, "pointercancel", release);
    this.listen(canvas, "wheel", (event) => {
      event.preventDefault();
      this.setZoom(this.zoom * Math.exp(Math.max(-60, Math.min(60, event.deltaY)) * 0.0025));
    }, { passive: false });
    this.listen(canvas, "keydown", (event) => {
      const turn = { ArrowLeft: [0.14, 0], ArrowRight: [-0.14, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }[event.key];
      if (turn) {
        event.preventDefault();
        this.azimuth += turn[0]!;
        this.elevation = Math.max(-1.45, Math.min(1.45, this.elevation + turn[1]!));
        this.draw();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        this.setZoom(this.zoom / 1.15);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        this.setZoom(this.zoom * 1.15);
      }
    });
  }

  private setZoom(value: number) {
    this.zoom = Math.max(0.25, Math.min(4, value));
    this.requestDraw();
  }

  private requestDraw() {
    if (this.drawFrame) return;
    this.drawFrame = requestAnimationFrame(() => {
      this.drawFrame = 0;
      this.draw();
    });
  }

  fit() {
    this.look("front");
  }

  look(direction: ViewDirection) {
    this.azimuth = { front: 0.12, side: 1.39, back: Math.PI - 0.15, round: 0.68 }[direction] ?? 0.12;
    this.elevation = direction === "round" ? 0.21 : 0.11;
    this.zoom = 1;
    this.draw();
  }

  /** Centres the model and measures its size, so the camera shows all of it. */
  private frameParts() {
    const box = new THREE.Box3();
    this.model.position.set(0, 0, 0);
    this.model.updateMatrixWorld(true);
    for (const child of this.model.children) if (child !== this.marker) box.expandByObject(child);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    this.model.position.copy(center).negate();
    this.radius = Math.max(6, box.getBoundingSphere(new THREE.Sphere()).radius);
    this.draw();
  }

  private setParts(parts: THREE.Object3D[]) {
    for (const child of [...this.model.children]) {
      this.model.remove(child);
      if (child !== this.marker) disposeObject(child);
    }
    if (this.marker) disposeObject(this.marker);
    this.marker = null;
    this.model.add(...parts);
    this.frameParts();
  }

  focusRing(active: boolean) {
    this.ringFocused = Boolean(active && this.fixture?.type === "ring" && this.renderer);
    if (!this.renderer || !this.model.children.length) return;
    if (this.ringFocused) {
      this.model.position.set(0, -14, 0);
      this.radius = 13.5;
      this.zoom = 1;
      this.draw();
    } else {
      this.zoom = 1;
      this.frameParts();
    }
  }

  setScene(scene: CordScene, colors: string[], { movement = null, rate = 1, done = () => {}, keepFrame = false }: { movement?: CordMovement | null; rate?: number; done?: () => void; keepFrame?: boolean } = {}) {
    const framing = keepFrame && this.model.children.length ? { position: this.model.position.clone(), radius: this.radius } : null;
    const planBounds = keepFrame && this.paths.length ? this.planBounds : null;
    cancelAnimationFrame(this.frame);
    this.resetPull();
    this.clearMovement();
    this.rate = rate;
    this.clearPreviewMeshes();
    this.previewPaths = null;
    this.previewFrame = null;
    this.previewPlanBounds = null;
    this.loop = scene.loop ? new THREE.Vector3(...scene.loop) : null;
    this.paths = scene.cords.map(prepareCord);
    this.finalPaths = this.paths;
    this.fixture = scene.fixture;
    this.hardware = scene.fixture.type === "ring" ? curveFor(scene.fixture.points).getSpacedPoints(165) : [];
    const bounds: Array<{ x: number; y: number }> = [...this.finalPaths.flatMap((cord) => cord.samples), ...this.hardware];
    if (this.fixture.type === "clamp") bounds.push({ x: -this.fixture.width / 2, y: this.fixture.y + 2 }, { x: this.fixture.width / 2, y: this.fixture.y + 2 });
    const x = bounds.map((point) => point.x), y = bounds.map((point) => point.y);
    this.planBounds = planBounds ?? [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
    this.updateEnds();
    this.colors = colors;
    this.tracer = scene.tracer ? curveFor(scene.tracer) : null;
    this.trace = null;
    this.moveRecord = movement && !this.motion.matches ? { frame: movement, done } : null;
    if (this.renderer) {
      this.ropes = this.paths.map((cord) => ropeMesh(cord, colors, this.texture));
      this.setParts([...fixtureParts(scene.fixture), ...this.ropes]);
      if (framing) {
        this.model.position.copy(framing.position);
        this.radius = framing.radius;
      }
      if (this.ringFocused) this.focusRing(true);
      if (this.tracer) {
        this.marker = new THREE.Mesh(new THREE.SphereGeometry(0.92, 12, 9), new THREE.MeshBasicMaterial({ color: "#FFF2BE" }));
        this.model.add(this.marker);
      }
    } else {
      this.ropes = [];
    }
    if (this.moveRecord) this.replay();
    else {
      this.follow(false);
      done();
    }
  }

  private clearPreviewMeshes() {
    for (const mesh of this.previewMeshes) {
      mesh.removeFromParent();
      disposeObject(mesh);
    }
    this.previewMeshes = [];
  }

  /** A see-through proposal over the current cords; `frame` widens the view so all of it fits. */
  setPreview(scene: CordScene | null, frame = false) {
    this.clearPreviewMeshes();
    this.previewPaths = scene ? scene.cords.map(prepareCord) : null;
    this.previewPlanBounds = null;
    if (this.renderer && this.ropes.length) {
      for (const rope of this.ropes) {
        rope.material.transparent = Boolean(scene);
        rope.material.opacity = scene ? 0.3 : 1;
      }
      this.previewMeshes = (this.previewPaths || []).map((cord) => new THREE.Mesh(
        ropeGeometry(cord, this.colors, true),
        new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.65, depthWrite: false }),
      ));
      for (const mesh of this.previewMeshes) this.model.add(mesh);
      if (this.previewFrame && !this.ringFocused) {
        this.model.position.copy(this.previewFrame.position);
        this.radius = this.previewFrame.radius;
      }
      this.previewFrame = null;
      if (frame && scene && !this.ringFocused) {
        this.previewFrame = { position: this.model.position.clone(), radius: this.radius };
        this.frameParts();
      }
    }
    if (frame && scene && this.previewPaths) {
      const bounds: [number, number, number, number] = [...this.planBounds];
      for (const cord of this.previewPaths) for (const { x, y } of cord.samples) {
        bounds[0] = Math.min(bounds[0], x);
        bounds[1] = Math.max(bounds[1], x);
        bounds[2] = Math.min(bounds[2], y);
        bounds[3] = Math.max(bounds[3], y);
      }
      this.previewPlanBounds = bounds;
    }
    this.draw();
    this.drawPlan();
  }

  private updateCamera() {
    const width = Math.max(1, this.canvas.clientWidth), height = Math.max(1, this.canvas.clientHeight);
    const aspect = width / height;
    const vertical = THREE.MathUtils.degToRad(this.camera.fov);
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * aspect);
    const distance = (this.radius * 1.04 * this.zoom) / Math.sin(Math.min(vertical, horizontal) / 2);
    const cosE = Math.cos(this.elevation);
    this.camera.aspect = aspect;
    this.camera.near = Math.max(0.1, distance / 200);
    this.camera.far = distance * 20 + 100;
    this.camera.position.set(distance * Math.sin(this.azimuth) * cosE, distance * Math.sin(this.elevation), distance * Math.cos(this.azimuth) * cosE);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.model.updateMatrixWorld(true);
  }

  draw() {
    if (this.drawFrame) {
      cancelAnimationFrame(this.drawFrame);
      this.drawFrame = 0;
    }
    if (!this.renderer || this.canvas.hidden) return;
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    if (!width || !height) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== width || size.y !== height) this.renderer.setSize(width, height, false);
    this.updateCamera();
    this.renderer.render(this.scene, this.camera);
    if (this.ends.length) this.onProjection?.(this.canvas);
  }

  startPull(index: number, surface: HTMLCanvasElement, x: number, y: number, bend: CordBend | null = null): boolean {
    this.resetPull();
    if (this.activeMovement) {
      this.renderMovement(1);
      this.clearMovement();
      this.follow(false);
    }
    const position = this.paths.findIndex((cord) => !cord.core && (cord.index === index || cord.second === index));
    const home = bend?.point ?? this.ends.find((end) => end.index === index)?.point;
    if (!home || position < 0) return false;
    const point = this.projectCordPoint(surface, home), bounds = surface.getBoundingClientRect();
    if (!point) return false;
    const cord = this.paths[position]!;
    let nearest = Infinity, homeSample = 0;
    for (const [i, sample] of cord.samples.entries()) {
      const gap = sample.distanceToSquared(home);
      if (gap < nearest) { nearest = gap; homeSample = i; }
    }
    this.pull = {
      index, position, surface, home, bend, cord, homeSample, geometry: this.ropes[position]?.geometry,
      offsetX: point.x + bounds.left - x, offsetY: point.y + bounds.top - y, tip: home, frame: 0,
    };
    return true;
  }

  pullToward(x: number, y: number, snap: { x: number; y: number } | null | undefined, layer = 0) {
    const pull = this.pull;
    if (!pull) return;
    const { surface, home } = pull;
    const bounds = surface.getBoundingClientRect();
    const screen = snap || { x: x - bounds.left + pull.offsetX, y: y - bounds.top + pull.offsetY };
    const px = Math.max(9, Math.min(surface.clientWidth - 9, screen.x));
    const py = Math.max(9, Math.min(surface.clientHeight - 9, screen.y));
    const origin = this.projectCordPoint(surface, home)!;
    const destination = home.clone();
    const nearby = layer ? this.nearbyDepth(surface, px, py, layer) : null;
    const reference = nearby ?? new THREE.Vector3(home.x, home.y, 0);
    if (surface === this.canvas && this.renderer) {
      if (layer) destination.copy(reference);
      this.model.localToWorld(destination).project(this.camera);
      destination.x = (px / surface.clientWidth) * 2 - 1;
      destination.y = 1 - (py / surface.clientHeight) * 2;
      this.model.worldToLocal(destination.unproject(this.camera));
      if (layer) {
        const view = this.camera.getWorldDirection(new THREE.Vector3()).transformDirection(this.model.matrixWorld.clone().invert());
        const offset = !nearby && Math.abs(view.z) > 0.4 ?
          (-Math.sign(view.z) * layer * 2.8 - destination.z) / view.z : -layer * 2.8;
        destination.addScaledVector(view, offset);
      }
    } else {
      destination.x += (px - origin.x) / this.planScale;
      destination.y -= (py - origin.y) / this.planScale;
      if (layer) destination.z = reference.z + layer * 2.8;
    }
    pull.pending = destination;
    if (!pull.frame) pull.frame = requestAnimationFrame(() => {
      pull.frame = 0;
      if (this.pull === pull && pull.pending) this.drawPulledEnd(pull.pending);
    });
  }

  private drawPulledEnd(destination: THREE.Vector3) {
    const pull = this.pull!;
    const { position, cord, geometry, index, bend } = pull;
    const path = prepareCord(shapeTail(cord, index, destination.toArray() as Vec3, bend));
    this.paths = this.paths.slice();
    this.paths[position] = path;
    this.updateEnds();
    const { points } = looseTail(path, index);
    pull.tip = new THREE.Vector3(...(bend ? points[bend.at]! : points.at(-1)!));
    const mesh = this.ropes[position];
    if (mesh) {
      if (mesh.geometry !== geometry) mesh.geometry.dispose();
      mesh.geometry = ropeGeometry(path, this.colors, true);
    }
    this.draw();
    this.drawPlan();
  }

  /** Leaves the pulled end where it is; the move to record, or null if it hardly moved. */
  finishPull(): (CordMove & { kind: "lay" }) | null {
    const pull = this.pull;
    if (!pull) return null;
    cancelAnimationFrame(pull.frame);
    pull.frame = 0;
    if (pull.pending) this.drawPulledEnd(pull.pending);
    if (pull.home.distanceToSquared(pull.tip) < 0.015) return null;
    return { kind: "lay", index: pull.index, points: tailOffsets(this.paths[pull.position]!, pull.index) };
  }

  private nearbyDepth(surface: HTMLCanvasElement, x: number, y: number, layer: number): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null, nearest = 19, depth = 0;
    const { position, cord: rest, homeSample } = this.pull!;
    for (const [index, path] of this.paths.entries()) {
      const cord = index === position ? rest : path;
      for (let i = 0; i < cord.samples.length; i += 3) {
        if (index === position && Math.abs(i - homeSample) < 15) continue;
        const point = cord.samples[i]!, projected = this.projectCordPoint(surface, point);
        if (!projected) continue;
        const distance = Math.hypot(projected.x - x, projected.y - y);
        if (distance < nearest || (best && Math.abs(distance - nearest) < 0.6 && layer * (projected.depth - depth) > 0)) {
          nearest = Math.min(nearest, distance);
          best = point;
          depth = projected.depth;
        }
      }
    }
    return best;
  }

  /** A point on a loose cord section under the pointer, to bend it there. */
  pickBend(event: PointerEvent, enabled: (index: number) => boolean): CordBend | null {
    const surface = event.currentTarget as HTMLCanvasElement, bounds = surface.getBoundingClientRect();
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    let best: CordBend | null = null, nearest = event.pointerType === "touch" ? 17 : 12, depth = -Infinity;
    for (const cord of this.paths) for (const index of [cord.index, cord.second]) {
      if (index === undefined || !enabled(index)) continue;
      const { fromStart, count } = looseTail(cord, index), segments = cord.points.length - 1;
      for (let part = 1; part <= count; part++) for (let sample = 1; sample <= 8; sample++) {
        const t = part - 1 + sample / 8;
        if (t < 0.22 || t > count - 0.16) continue;
        const control = sample === 8;
        if (!control && count >= maxTailPoints) continue;
        const point = cord.curve.getPoint(fromStart ? (count - t) / segments : (segments - count + t) / segments);
        const pos = this.projectCordPoint(surface, point);
        if (!pos) continue;
        const distance = Math.hypot(pos.x - x, pos.y - y) + (control ? -1 : 0);
        if (distance < nearest - 0.45 || (distance < nearest + 0.45 && pos.depth > depth)) {
          nearest = Math.min(distance, nearest);
          depth = pos.depth;
          best = { index, point, at: part, insert: !control };
        }
      }
    }
    return best;
  }

  private resetPull() {
    if (!this.pull) return;
    const { position, cord, geometry, frame } = this.pull;
    cancelAnimationFrame(frame);
    this.pull = null;
    this.paths = this.paths.slice();
    this.paths[position] = cord;
    this.updateEnds();
    const mesh = this.ropes[position];
    if (mesh && geometry && mesh.geometry !== geometry) {
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
  }

  /** Lets go of the pulled end; with `recoil` it slides back unless motion is reduced. */
  releasePull(recoil = false) {
    const pull = this.pull;
    if (!pull) return;
    cancelAnimationFrame(pull.frame);
    pull.frame = 0;
    if (!recoil || this.motion.matches || pull.tip.distanceToSquared(pull.home) < 0.1) {
      this.resetPull();
      this.draw();
      this.drawPlan();
      return;
    }
    const from = pull.tip.clone(), start = performance.now();
    const step = (now: number) => {
      if (this.pull !== pull) return;
      const t = Math.min(1, Math.max(0, (now - start) / 210));
      if (t === 1) { this.releasePull(); return; }
      this.drawPulledEnd(from.clone().lerp(pull.home, 1 - (1 - t) ** 3));
      pull.frame = requestAnimationFrame(step);
    };
    pull.frame = requestAnimationFrame(step);
  }

  private updateEnds() {
    this.ends = this.paths.flatMap((cord) => cord.core ? [] : cord.second === undefined ?
      [{ index: cord.index, point: cord.samples.at(-1)! }] :
      [{ index: cord.index, point: cord.samples[0]! }, { index: cord.second, point: cord.samples.at(-1)! }]);
  }

  private setMovementStatus(status: MovementStatus) {
    this.onMovementStatus?.(status);
  }

  private clearMovement() {
    cancelAnimationFrame(this.motionFrame);
    this.activeMovement = null;
    this.setMovementStatus("idle");
  }

  private renderMovement(progress: number) {
    this.paths = progress === 1 ? this.finalPaths : this.moveRecord!.frame(progress).map(prepareCord);
    this.updateEnds();
    if (this.renderer) {
      this.paths.forEach((cord, index) => {
        const rope = this.ropes[index];
        if (!rope) return;
        rope.geometry.dispose();
        rope.geometry = ropeGeometry(cord, this.colors, progress !== 1);
      });
    }
    this.draw();
    this.drawPlan();
  }

  /** Plays the last movement again; false if there is none. */
  replay(): boolean {
    if (!this.moveRecord) return false;
    this.clearMovement();
    cancelAnimationFrame(this.frame);
    this.trace = null;
    if (this.marker) this.marker.visible = false;
    this.activeMovement = { elapsed: 0, last: 0, drawn: 0, paused: false };
    this.renderMovement(0);
    this.resume();
    return true;
  }

  pause() {
    if (!this.activeMovement || this.activeMovement.paused) return;
    this.activeMovement.paused = true;
    cancelAnimationFrame(this.motionFrame);
    this.setMovementStatus("paused");
  }

  resume(): boolean {
    const motion = this.activeMovement;
    if (!motion) return false;
    if (!motion.paused && motion.last) return true;
    motion.last = 0;
    motion.paused = false;
    this.setMovementStatus("playing");
    const tick = (now: number) => {
      if (motion.last) motion.elapsed += Math.min(100, now - motion.last) * this.rate;
      motion.last = now;
      const t = Math.min(1, motion.elapsed / 1500);
      if (t === 1 || now - motion.drawn >= 32) {
        this.renderMovement(t);
        motion.drawn = now;
      }
      if (t === 1) {
        this.clearMovement();
        if (this.marker) this.marker.visible = true;
        this.follow(false);
        this.moveRecord!.done();
      } else this.motionFrame = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(this.motionFrame);
    this.motionFrame = requestAnimationFrame(tick);
    return true;
  }

  /** Moves the light dot along the way of the working end. */
  follow(animate = true) {
    cancelAnimationFrame(this.frame);
    const show = (t: number) => {
      this.trace = this.tracer?.getPointAt(t) || null;
      if (this.trace && this.marker) this.marker.position.copy(this.trace);
      this.draw();
      this.drawPlan();
    };
    if (!this.tracer || !animate || this.motion.matches) {
      show(0.82);
      return;
    }
    const start = performance.now();
    const loop = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / 820));
      show(0.08 + 0.9 * t);
      if (t < 1) this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  projectCordPoint(surface: HTMLCanvasElement, point: THREE.Vector3 | null | undefined): ProjectedPoint | null {
    if (!point) return null;
    if (surface === this.canvas && this.renderer) {
      const projected = this.model.localToWorld(point.clone()).project(this.camera);
      return { x: ((1 + projected.x) * this.canvas.clientWidth) / 2, y: ((1 - projected.y) * this.canvas.clientHeight) / 2, depth: -projected.z };
    }
    return this.planProject?.(point) ?? null;
  }

  endPositions(surface: HTMLCanvasElement, rest = false): Array<{ index: number } & ProjectedPoint> {
    return this.ends.flatMap(({ index, point }) => {
      const endpoint = rest && this.pull?.index === index ? this.pull.home : point;
      const position = this.projectCordPoint(surface, endpoint);
      return position ? [{ index, ...position }] : [];
    });
  }

  /** The cord end within `reach` pixels of the pointer. */
  pickEnd(event: PointerEvent, reach = 24): number | undefined {
    const surface = event.currentTarget as HTMLCanvasElement;
    const ends = this.endPositions(surface);
    const bounds = surface.getBoundingClientRect();
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
    return ends.map((end) => ({ ...end, distance: Math.hypot(x - end.x, y - end.y) }))
      .filter((end) => end.distance <= reach).sort((a, b) => a.distance - b.distance)[0]?.index;
  }

  /** The top view: a 2D drawing in depth order, also without WebGL. */
  drawPlan() {
    const plan = this.plan;
    if (!plan || plan.hidden || !this.paths.length || !this.fixture) return;
    const width = plan.clientWidth, height = plan.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!width || !height) return;
    if (plan.width !== Math.round(width * dpr) || plan.height !== Math.round(height * dpr)) {
      plan.width = Math.round(width * dpr);
      plan.height = Math.round(height * dpr);
    }
    const ctx = plan.getContext("2d");
    if (!ctx) return;
    const [left, right, bottom, top] = this.previewPlanBounds || this.planBounds;
    const centerX = (left + right) / 2, centerY = (bottom + top) / 2;
    const scale = Math.min((width - 35) / (right - left + 7), (height - 24) / (top - bottom + 7));
    this.planScale = scale;
    const px = (x: number) => width / 2 + (x - centerX) * scale, py = (y: number) => height / 2 + (centerY - y) * scale;
    this.planProject = (point) => ({ x: px(point.x), y: py(point.y), depth: point.z });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";
    interface Portion { points: THREE.Vector3[]; z: number; color: string; radius: number }
    const splitSegments = (samples: THREE.Vector3[], radius: number, material: (t: number) => string) => {
      const portions: Portion[] = [];
      let segment: Portion | undefined;
      for (let i = 1; i < samples.length; i++) {
        const a = samples[i - 1]!, b = samples[i]!, color = material((i - 1) / (samples.length - 1));
        const z = Math.round((a.z + b.z) / 1.5);
        if (segment?.z === z && segment.color === color) segment.points.push(b);
        else {
          segment = { points: [a, b], z, color, radius };
          portions.push(segment);
        }
      }
      return portions;
    };
    const colorOf = (cord: PreparedCord) => (t: number) =>
      this.colors[t < cord.split ? (cord.colorIndex ?? cord.index) : (cord.secondColorIndex ?? cord.second ?? cord.index)] ?? "#888";
    const segments = this.paths.flatMap((cord) => splitSegments(cord.samples, cord.radius, colorOf(cord)));
    segments.push(...splitSegments(this.hardware, 0.65, () => "#aab8cd"));
    if (this.fixture.type === "clamp") {
      const { width: clampWidth, height: clampHeight, y } = this.fixture;
      ctx.fillStyle = "#8294ac";
      ctx.fillRect(px(-clampWidth / 2), py(y + clampHeight / 2), clampWidth * scale, clampHeight * scale);
    }
    for (const { points: [a, ...rest], color, radius } of segments.sort((a, b) => a.z - b.z)) {
      ctx.beginPath();
      ctx.moveTo(px(a!.x), py(a!.y));
      for (const point of rest) ctx.lineTo(px(point.x), py(point.y));
      ctx.strokeStyle = "#10192a";
      ctx.lineWidth = scale * (2 * radius + 0.48);
      ctx.stroke();
      ctx.globalAlpha = this.previewPaths && radius !== 0.65 ? 0.32 : 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = scale * 2 * radius;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (this.previewPaths) {
      const portions = this.previewPaths.flatMap((cord) => splitSegments(cord.samples, cord.radius, colorOf(cord)));
      for (const { points: [a, ...rest], color, radius } of portions.sort((a, b) => a.z - b.z)) {
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(px(a!.x), py(a!.y));
        for (const point of rest) ctx.lineTo(px(point.x), py(point.y));
        ctx.strokeStyle = "#121c31";
        ctx.lineWidth = scale * (2 * radius + 0.52);
        ctx.stroke();
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = color;
        ctx.lineWidth = scale * 2 * radius;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (this.trace) {
      ctx.beginPath();
      ctx.arc(px(this.trace.x), py(this.trace.y), Math.max(3, scale * 1.1), 0, Math.PI * 2);
      ctx.fillStyle = "#fff2be";
      ctx.fill();
    }
    this.onProjection?.(plan);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.motionFrame);
    cancelAnimationFrame(this.drawFrame);
    if (this.pull) cancelAnimationFrame(this.pull.frame);
    this.pull = null;
    this.onProjection = null;
    this.onMovementStatus = null;
    this.observer?.disconnect();
    for (const undo of this.cleanup.splice(0)) undo();
    this.clearPreviewMeshes();
    disposeObject(this.model);
    this.model.clear();
    this.texture?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
  }
}
