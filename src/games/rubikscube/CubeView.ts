/**
 * The 3D cube (three.js). 26 small pieces sit at fixed places; a turn moves one layer's pieces into a pivot, spins
 * the pivot, then puts the pieces back and repaints the stickers from the new facelets — so pieces never drift.
 * Dragging on a sticker turns that layer; dragging anywhere else orbits the camera.
 */
import {
  AmbientLight, BufferGeometry, Color, ConeGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, Raycaster, Scene, Shape, ShapeGeometry, TorusGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { applyMove, FACE_GEOMETRY, MOVE_LAYERS, MOVE_NAMES, SOLVED_FACELETS, STICKERS, type Axis, type Face, type Move, type MoveName, type Vector } from './cubeModel';

export type FaceColors = Record<Face, string>;

export interface CubeViewOptions {
  canvas: HTMLCanvasElement;
  colors: FaceColors;
  /** Called when a drag on the stickers asks for a turn; leave out to only allow orbiting. */
  onTurnRequest?: (move: Move) => void;
  background?: string;
}

interface QueuedTurn { move: Move; durationMs: number; resolve: () => void; }
interface ActiveTurn extends QueuedTurn { startedAt: number; pieces: Group[]; axis: Axis; angle: number; }

/** Camera angles (radians) that show the front, top and right faces. */
const HOME_VIEW = { yaw: 0.62, pitch: 0.5 };
/** Views that show a face being turned (with the face's arrow in sight). */
const FACE_VIEWS: Record<Face, { yaw: number; pitch: number }> = {
  U: HOME_VIEW, F: HOME_VIEW, R: HOME_VIEW,
  L: { yaw: -0.62, pitch: 0.5 }, B: { yaw: Math.PI - 0.62, pitch: 0.5 }, D: { yaw: 0.62, pitch: -0.5 },
};
const DRAG_THRESHOLD_PIXELS = 10;
const STICKER_SIZE = 0.84;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const vector3 = (vector: Vector) => new Vector3(vector[0], vector[1], vector[2]);

function roundedSquare(size: number, radius: number): BufferGeometry {
  const half = size / 2;
  const shape = new Shape();
  shape.moveTo(-half + radius, -half);
  shape.lineTo(half - radius, -half); shape.quadraticCurveTo(half, -half, half, -half + radius);
  shape.lineTo(half, half - radius); shape.quadraticCurveTo(half, half, half - radius, half);
  shape.lineTo(-half + radius, half); shape.quadraticCurveTo(-half, half, -half, half - radius);
  shape.lineTo(-half, -half + radius); shape.quadraticCurveTo(-half, -half, -half + radius, -half);
  return new ShapeGeometry(shape, 4);
}

/** The move that turns the layer at `layer` on `axis` by one counterclockwise (+1) or clockwise (-1) quarter turn about the positive axis. */
export function moveForRotation(axis: Axis, layer: number, quarterTurns: 1 | -1): Move {
  const name = MOVE_NAMES.find(candidate => MOVE_LAYERS[candidate].axis === axis && MOVE_LAYERS[candidate].layer === layer) as MoveName;
  return { name, turns: MOVE_LAYERS[name].quarterTurns === quarterTurns ? 1 : 3 };
}

export class CubeView {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(32, 1, 0.1, 100);
  private readonly root = new Group();
  private readonly pivot = new Group();
  private readonly pieces: Group[] = [];
  private readonly stickerMeshes: Mesh[] = [];
  private readonly stickerMaterials: MeshStandardMaterial[] = [];
  private readonly bodyMeshes: Mesh[] = [];
  private readonly arrow = new Group();
  private readonly raycaster = new Raycaster();
  private colors: FaceColors;
  /** What the stickers show right now (before any queued turns). */
  private shownFacelets = SOLVED_FACELETS;
  /** The facelets once every queued turn has played. */
  private finalFacelets = SOLVED_FACELETS;
  private queue: QueuedTurn[] = [];
  private active: ActiveTurn | null = null;
  private view = { ...HOME_VIEW };
  private viewTarget: { yaw: number; pitch: number } | null = null;
  private spin: { startedAt: number; from: number } | null = null;
  private frame = 0;
  private width = 1;
  private height = 1;
  private isDisposed = false;
  private drag: { pointerId: number; startX: number; startY: number; lastX: number; lastY: number; sticker: number | null; point: Vector3 | null; done: boolean } | null = null;
  private onTurnRequest?: (move: Move) => void;
  private readonly canvas: HTMLCanvasElement;

  constructor(options: CubeViewOptions) {
    this.canvas = options.canvas;
    this.colors = options.colors;
    this.onTurnRequest = options.onTurnRequest;
    this.renderer = new WebGLRenderer({ canvas: options.canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setClearColor(new Color(options.background ?? '#000000'), options.background ? 1 : 0);
    this.scene.add(new HemisphereLight('#ffffff', '#9aa0b4', 1.5), new AmbientLight('#ffffff', 0.55));
    const keyLight = new DirectionalLight('#ffffff', 1.5);
    keyLight.position.set(4, 7, 6);
    const fillLight = new DirectionalLight('#ffffff', 0.5);
    fillLight.position.set(-5, -3, -4);
    this.scene.add(keyLight, fillLight, this.root);
    this.root.add(this.pivot);

    const bodyGeometry = new RoundedBoxGeometry(0.97, 0.97, 0.97, 3, 0.1);
    const bodyMaterial = new MeshStandardMaterial({ color: '#2c2e36', roughness: 0.65, metalness: 0 });
    const stickerGeometry = roundedSquare(STICKER_SIZE, 0.11);
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      if (x === 0 && y === 0 && z === 0) continue;
      const piece = new Group();
      piece.position.set(x, y, z);
      piece.userData.home = [x, y, z];
      const body = new Mesh(bodyGeometry, bodyMaterial);
      body.userData.piece = [x, y, z];
      piece.add(body);
      this.bodyMeshes.push(body);
      this.root.add(piece);
      this.pieces.push(piece);
    }
    for (const sticker of STICKERS) {
      const piece = this.pieces.find(candidate => (candidate.userData.home as number[]).every((value, axis) => value === sticker.position[axis]))!;
      const material = new MeshStandardMaterial({ color: this.colors[sticker.face], roughness: 0.42, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 });
      const mesh = new Mesh(stickerGeometry, material);
      const normal = vector3(sticker.normal);
      mesh.position.copy(normal.clone().multiplyScalar(0.487));
      mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), normal);
      mesh.userData.sticker = sticker.index;
      piece.add(mesh);
      this.stickerMeshes[sticker.index] = mesh;
      this.stickerMaterials[sticker.index] = material;
    }
    this.buildArrow();
    this.paint();

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('lostpointercapture', this.handlePointerUp);
    this.invalidate();
  }

  // ---------- public API ----------

  /** Show these facelets right away (drops any turns still queued). */
  setFacelets(facelets: string) {
    for (const turn of this.queue) turn.resolve();
    this.queue = [];
    if (this.active) this.finishActive();
    this.shownFacelets = this.finalFacelets = facelets;
    this.paint();
  }

  /** The facelets once every queued turn has played. */
  get facelets() { return this.finalFacelets; }
  get isAnimating() { return this.active !== null || this.queue.length > 0; }

  /** Animate a turn after the ones already queued. Resolves when it has finished playing. */
  queueMove(move: Move, durationMs = 220): Promise<void> {
    this.finalFacelets = applyMove(this.finalFacelets, move);
    return new Promise(resolve => { this.queue.push({ move, durationMs, resolve }); this.invalidate(); });
  }

  setColors(colors: FaceColors) { this.colors = colors; this.paint(); }
  setTurnHandler(handler: ((move: Move) => void) | undefined) { this.onTurnRequest = handler; }

  /** Point an arrow at the face a move turns (outer faces only); null hides it. */
  showArrow(move: Move | null) {
    if (!move || !(move.name in FACE_GEOMETRY)) { this.arrow.visible = false; this.invalidate(); return; }
    const normal = vector3(FACE_GEOMETRY[move.name as Face].normal);
    this.arrow.visible = true;
    this.arrow.position.copy(normal.clone().multiplyScalar(1.62));
    this.arrow.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), normal);
    // the arrow is drawn anticlockwise; mirrored it goes clockwise (as seen looking at the face)
    this.arrow.scale.set(move.turns === 3 ? 1 : -1, 1, 1);
    this.invalidate();
  }

  /** Swing the camera round to show a face (null: the usual front-top-right view). */
  lookAtFace(face: Face | null) {
    const target = face ? FACE_VIEWS[face] : HOME_VIEW;
    // go the short way round
    let yaw = target.yaw;
    while (yaw - this.view.yaw > Math.PI) yaw -= Math.PI * 2;
    while (yaw - this.view.yaw < -Math.PI) yaw += Math.PI * 2;
    this.viewTarget = { yaw, pitch: target.pitch };
    this.invalidate();
  }

  /** A happy full spin of the camera. */
  celebrate() { this.spin = { startedAt: performance.now(), from: this.view.yaw }; this.viewTarget = null; this.invalidate(); }

  resize(width: number, height: number, pixelRatio: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.invalidate();
  }

  /** Where a sticker's centre is on screen (client pixels) — used by the tests to drag. */
  stickerScreenPoint(index: number): { x: number; y: number; isFacingCamera: boolean } {
    const mesh = this.stickerMeshes[index];
    const world = new Vector3();
    mesh.getWorldPosition(world);
    const normal = vector3(STICKERS[index].normal);
    const isFacingCamera = this.camera.position.clone().sub(world).dot(normal) > 0;
    const projected = world.project(this.camera);
    const box = this.canvas.getBoundingClientRect();
    return { x: box.left + (projected.x + 1) / 2 * box.width, y: box.top + (1 - projected.y) / 2 * box.height, isFacingCamera };
  }

  dispose() {
    this.isDisposed = true;
    cancelAnimationFrame(this.frame);
    for (const turn of this.queue) turn.resolve();
    this.active?.resolve();
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('lostpointercapture', this.handlePointerUp);
    this.scene.traverse(object => {
      if (object instanceof Mesh) { object.geometry.dispose(); (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => material.dispose()); }
    });
    this.renderer.dispose();
  }

  // ---------- drawing ----------

  private buildArrow() {
    const material = new MeshBasicMaterial({ color: '#ef6f86', side: DoubleSide, transparent: true, opacity: 0.92, depthTest: false });
    const radius = 1.0;
    const ring = new Mesh(new TorusGeometry(radius, 0.075, 8, 48, Math.PI * 1.5), material);
    const head = new Mesh(new ConeGeometry(0.2, 0.42, 16), material);
    head.position.set(0, -radius, 0);
    head.rotation.z = -Math.PI / 2;
    this.arrow.add(ring, head);
    this.arrow.renderOrder = 10;
    ring.renderOrder = head.renderOrder = 10;
    this.arrow.visible = false;
    this.scene.add(this.arrow);
  }

  private paint() {
    STICKERS.forEach(sticker => this.stickerMaterials[sticker.index].color.set(this.colors[this.shownFacelets[sticker.index] as Face] ?? '#888888'));
    this.invalidate();
  }

  private invalidate() {
    if (this.frame || this.isDisposed) return;
    this.frame = requestAnimationFrame(this.tick);
  }

  private startNextTurn(now: number) {
    const next = this.queue.shift();
    if (!next) return;
    const { axis, layer, quarterTurns } = MOVE_LAYERS[next.move.name];
    const pieces = this.pieces.filter(piece => (piece.userData.home as number[])[axis] === layer);
    for (const piece of pieces) this.pivot.add(piece);
    const quarters = next.move.turns === 2 ? 2 * quarterTurns : next.move.turns === 1 ? quarterTurns : -quarterTurns;
    this.active = { ...next, startedAt: now, pieces, axis, angle: quarters * Math.PI / 2 };
  }

  private finishActive() {
    const active = this.active!;
    for (const piece of active.pieces) this.root.add(piece);
    this.pivot.rotation.set(0, 0, 0);
    this.shownFacelets = applyMove(this.shownFacelets, active.move);
    this.active = null;
    this.paint();
    active.resolve();
  }

  private readonly tick = (now: number) => {
    this.frame = 0;
    if (this.isDisposed) return;
    let keepGoing = false;
    if (!this.active && this.queue.length) this.startNextTurn(now);
    if (this.active) {
      const progress = Math.min(1, (now - this.active.startedAt) / Math.max(1, this.active.durationMs));
      const angle = this.active.angle * easeInOut(progress);
      this.pivot.rotation.set(this.active.axis === 0 ? angle : 0, this.active.axis === 1 ? angle : 0, this.active.axis === 2 ? angle : 0);
      if (progress >= 1) this.finishActive();
      keepGoing = true;
    }
    if (this.spin) {
      const progress = Math.min(1, (now - this.spin.startedAt) / 1400);
      this.view.yaw = this.spin.from + Math.PI * 2 * easeInOut(progress);
      if (progress >= 1) this.spin = null;
      keepGoing = true;
    } else if (this.viewTarget) {
      this.view.yaw += (this.viewTarget.yaw - this.view.yaw) * 0.16;
      this.view.pitch += (this.viewTarget.pitch - this.view.pitch) * 0.16;
      if (Math.abs(this.viewTarget.yaw - this.view.yaw) + Math.abs(this.viewTarget.pitch - this.view.pitch) < 0.002) { this.view = { ...this.viewTarget }; this.viewTarget = null; }
      keepGoing = true;
    }
    this.placeCamera();
    this.renderer.render(this.scene, this.camera);
    if (keepGoing || this.queue.length) this.invalidate();
  };

  private placeCamera() {
    const fitRadius = 2.85;
    const verticalHalf = (this.camera.fov * Math.PI) / 360;
    const horizontalHalf = Math.atan(Math.tan(verticalHalf) * this.camera.aspect);
    const distance = fitRadius / Math.sin(Math.min(verticalHalf, horizontalHalf));
    const { yaw, pitch } = this.view;
    this.camera.position.set(distance * Math.cos(pitch) * Math.sin(yaw), distance * Math.sin(pitch), distance * Math.cos(pitch) * Math.cos(yaw));
    this.camera.up.set(0, Math.cos(pitch) >= 0 ? 1 : -1, 0);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
  }

  // ---------- pointer: drag a sticker to turn its layer, drag elsewhere to orbit ----------

  private pickSticker(clientX: number, clientY: number): { sticker: number; point: Vector3 } | null {
    const box = this.canvas.getBoundingClientRect();
    const pointer = new Vector2(((clientX - box.left) / box.width) * 2 - 1, -((clientY - box.top) / box.height) * 2 + 1);
    this.placeCamera();
    this.raycaster.setFromCamera(pointer, this.camera);
    const hit = this.raycaster.intersectObjects([...this.stickerMeshes, ...this.bodyMeshes], false)[0];
    if (!hit) return null;
    if (hit.object.userData.sticker !== undefined) return { sticker: hit.object.userData.sticker as number, point: hit.point };
    // the plastic between stickers counts as the nearest sticker on that side of the piece
    const normal = hit.face?.normal.clone().transformDirection(hit.object.matrixWorld);
    if (!normal) return null;
    const axisNormal: number[] = [0, 0, 0];
    const axis = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)].reduce((best, value, index, values) => (value > values[best] ? index : best), 0);
    axisNormal[axis] = Math.sign([normal.x, normal.y, normal.z][axis]);
    const piece = hit.object.userData.piece as number[];
    const sticker = STICKERS.find(candidate => candidate.normal.every((value, index) => value === axisNormal[index]) && candidate.position.every((value, index) => value === piece[index]));
    return sticker ? { sticker: sticker.index, point: hit.point } : null;
  }

  private screenOf(point: Vector3): Vector2 {
    const projected = point.clone().project(this.camera);
    return new Vector2((projected.x + 1) / 2 * this.width, (1 - projected.y) / 2 * this.height);
  }

  private readonly handlePointerDown = (event: PointerEvent) => {
    if (this.drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const picked = this.onTurnRequest && !this.active ? this.pickSticker(event.clientX, event.clientY) : null;
    this.drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, sticker: picked?.sticker ?? null, point: picked?.point ?? null, done: false };
    this.canvas.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };

  private readonly handlePointerMove = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.sticker === null) {
      // orbit
      this.spin = null;
      this.viewTarget = null;
      this.view.yaw -= (event.clientX - drag.lastX) * 0.009;
      this.view.pitch = Math.max(-1.35, Math.min(1.35, this.view.pitch + (event.clientY - drag.lastY) * 0.009));
      drag.lastX = event.clientX; drag.lastY = event.clientY;
      this.invalidate();
      return;
    }
    if (drag.done) return;
    const dragX = event.clientX - drag.startX, dragY = event.clientY - drag.startY;
    if (Math.hypot(dragX, dragY) < DRAG_THRESHOLD_PIXELS) return;
    drag.done = true;
    const sticker = STICKERS[drag.sticker];
    const normal = sticker.normal;
    const start = this.screenOf(drag.point!);
    let best: { tangent: Vector; score: number } | null = null;
    for (let axis = 0; axis < 3; axis++) {
      if (normal[axis] !== 0) continue;
      for (const sign of [1, -1]) {
        const tangent = [0, 0, 0] as [number, number, number];
        tangent[axis] = sign;
        const moved = this.screenOf(drag.point!.clone().add(vector3(tangent).multiplyScalar(0.5))).sub(start);
        const length = moved.length();
        if (length < 1e-3) continue;
        const score = (moved.x * dragX + moved.y * dragY) / length;
        if (!best || score > best.score) best = { tangent, score };
      }
    }
    if (!best) return;
    // turning about normal × tangent moves this sticker along the tangent
    const turnAxis = [normal[1] * best.tangent[2] - normal[2] * best.tangent[1], normal[2] * best.tangent[0] - normal[0] * best.tangent[2], normal[0] * best.tangent[1] - normal[1] * best.tangent[0]];
    const axis = turnAxis.findIndex(value => value !== 0) as Axis;
    this.onTurnRequest?.(moveForRotation(axis, sticker.position[axis], turnAxis[axis] > 0 ? 1 : -1));
  };

  private readonly handlePointerUp = (event: PointerEvent) => {
    if (!this.drag || this.drag.pointerId !== event.pointerId) return;
    this.drag = null;
  };
}

