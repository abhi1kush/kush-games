/**
 * The World tab's globe: an orthographic view of the same Natural Earth data, drawn on the canvas with d3-geo (loaded with the
 * World tab only). Every tap is turned back into a longitude / latitude first, so what is tappable is exactly what is drawn on
 * the front of the sphere (the far side can't be tapped), and distances stay great-circle km.
 */
import { geoArea, geoCircle, geoDistance, geoGraticule, geoInterpolate, geoOrthographic, geoPath, type GeoProjection } from 'd3-geo';
import type { MapTap } from './engine';
import type { AreaShape, EncodedRing, WorldMap } from './mapData';
import { decodePoints } from './mapData';
import type { TabModel } from './prompts';
import { TOLERANCES } from './prompts';
import { ALL_REGIONS, QUIZ_COUNTRIES } from './worldPlaces';

export interface GlobeView { lon: number; lat: number; zoom: number }
export type LonLat = [longitude: number, latitude: number];

export const GLOBE_MIN_ZOOM = 1;
export const GLOBE_MAX_ZOOM = 40;
export const EARTH_RADIUS_KM = 6371.0088;
/** the globe fills this share of the smaller side of the stage at zoom 1 */
const FIT = 0.92;
/** the globe a player starts on: India-friendly, with Africa, Europe and Asia in view */
export const WORLD_HOME: GlobeView = { lon: 68, lat: 22, zoom: 1 };

const DEGREES = Math.PI / 180;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const wrapLongitude = (longitude: number) => ((((longitude + 180) % 360) + 360) % 360) - 180;
export const clampGlobeView = (view: GlobeView): GlobeView => ({ lon: wrapLongitude(view.lon), lat: clamp(view.lat, -88, 88), zoom: clamp(view.zoom, GLOBE_MIN_ZOOM, GLOBE_MAX_ZOOM) });
export const baseRadius = (width: number, height: number) => Math.max(40, Math.min(width, height) / 2 * FIT);

/** Great-circle angle (radians) between two places. */
export const angleBetween = (a: LonLat, b: LonLat) => geoDistance(a, b);

// ---------- Views ----------
/** Turning the globe by a drag of (dx, dy) CSS px: the place under the finger follows it (more longitude per px near the poles). */
export function dragGlobe(view: GlobeView, dx: number, dy: number, width: number, height: number): GlobeView {
  const degreesPerPx = 1 / (baseRadius(width, height) * view.zoom * DEGREES);
  return clampGlobeView({ ...view, lon: view.lon - dx * degreesPerPx / Math.max(Math.cos(view.lat * DEGREES), 0.25), lat: view.lat + dy * degreesPerPx });
}

export function zoomGlobe(view: GlobeView, factor: number): GlobeView { return clampGlobeView({ ...view, zoom: view.zoom * factor }); }

/** A view part-way between two (the long way round is never taken). */
export function blendViews(from: GlobeView, to: GlobeView, amount: number): GlobeView {
  const eased = amount < 0.5 ? 2 * amount * amount : 1 - Math.pow(-2 * amount + 2, 2) / 2;
  const turn = wrapLongitude(to.lon - from.lon);
  return clampGlobeView({ lon: from.lon + turn * eased, lat: from.lat + (to.lat - from.lat) * eased, zoom: Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * eased) });
}

/** The zoom at which places `angle` radians from the centre sit at 88% of the stage radius. */
const zoomToFit = (angle: number) => clamp(0.88 / Math.sin(Math.min(angle, Math.PI / 2)), GLOBE_MIN_ZOOM, GLOBE_MAX_ZOOM);

// ---------- The globe ----------
export interface GlobeReveal {
  targetShape: number;
  targetPoint?: LonLat;
  labelAnchor: LonLat;
  /** radius of the dashed "close enough" ring around a point answer */
  toleranceKm?: number;
  wrongShape: number;
  tap: LonLat;
  correct: boolean;
  targetLabel: string;
  tapLabel?: string;
  age: number;
}

/** A tap that landed on the globe: the place, the same place in the engine's map units, and the zoom for the engine's tolerances. */
export interface GlobeTap { lonLat: LonLat; mapX: number; mapY: number; unitsPerPx: number }

/** one level of detail of a shape: the fill (a MultiPolygon) and its borders (a MultiLineString) */
interface ShapeLevel { fill: unknown; outline: unknown }
interface ShapeGeometry {
  /** from the full detail down: coarser levels drop vertices (and specks) smaller than a pixel, so a turning globe stays quick */
  levels: ShapeLevel[];
  /** a bounding cap: nothing of the shape is visible when its centre is further than 90° + radius from the view's centre */
  center: LonLat;
  radius: number;
}

/** how far apart (km) kept vertices are in each level of detail, and the zoom (km per CSS px) from which that level is used */
const DETAIL_KM = [0, 8, 24, 70];
const DETAIL_FROM_KM_PER_PX = [0, 7, 14, 90];
/** while the globe is moving a coarser level is drawn; it sharpens again a moment after it stops */
const SETTLE_MILLISECONDS = 160;

const PALETTE = {
  space: '#e6eef2', sea: ['#e4f0f5', '#d3e6ee', '#bcd5e2'], rim: 'rgba(116, 156, 186, 0.55)', graticule: 'rgba(120, 160, 186, 0.28)',
  land: '#f4eddd', outline: 'rgba(138, 122, 102, 0.75)',
  correct: 'rgba(122, 186, 128, 0.72)', correctLine: '#4f9a5c', wrong: 'rgba(232, 150, 146, 0.62)', wrongText: '#c4625e',
  marker: '#fbf6ea', markerLine: 'rgba(120, 104, 86, 0.85)', halo: 'rgba(255, 251, 243, 0.92)',
} as const;

export interface GlobeController {
  view: GlobeView;
  readonly isAnimating: boolean;
  /** binds the globe to the stage's canvas (its 2D context) and the function that asks for a redraw */
  attach(canvas: HTMLCanvasElement, requestRedraw: () => void): void;
  resize(width: number, height: number, pixelRatio: number): void;
  draw(reveal: GlobeReveal | null): void;
  /** the view a question starts from: the chosen region (or the whole world) */
  home(regionMask: number): GlobeView;
  setView(view: GlobeView): void;
  animateTo(view: GlobeView, milliseconds: number): void;
  drag(dx: number, dy: number): void;
  zoomBy(factor: number): void;
  /** the place under a stage point and what the engine needs to judge it; null off the globe (space, or the far side) */
  resolveTap(x: number, y: number): GlobeTap | null;
  /** where a place is on the stage; null when it is on the far side */
  screenOf(lonLat: LonLat): [number, number] | null;
  lonLatOfMap(mapX: number, mapY: number): LonLat;
  kmPerPx(): number;
  /** the view to show a reveal: both the answer and the tap in sight, without zooming in further than now */
  revealView(target: LonLat, tap: LonLat): GlobeView;
  /** the active marker dots (shape indexes) at the current zoom */
  activeMarkers(): number[];
  markerLonLat(shape: number): LonLat | undefined;
  dispose(): void;
}

export function createGlobeController(world: WorldMap, model: TabModel, engine: MapTap): GlobeController {
  let canvas: HTMLCanvasElement | null = null;
  let context!: CanvasRenderingContext2D;
  let requestRedraw: () => void = () => {};
  const lonLatOfMap = (x: number, y: number): LonLat => { const point = engine.unproject(x, y); return [point[0], point[1]]; };
  const mapOfLonLat = (place: LonLat): [number, number] => { const point = engine.project(place[0], place[1]); return [point[0], point[1]]; };

  // ---------- Geometry: every ring turned from map units into longitude / latitude, wound the way d3 wants ----------
  const toRing = (encoded: EncodedRing): LonLat[] => decodePoints(encoded).map(([x, y]) => lonLatOfMap(x, y));
  const shapes: ShapeGeometry[] = world.countries.map(country => buildShape(country, toRing));
  const regionPlaces = new Map<number, LonLat[]>();
  world.countries.forEach(country => {
    const quiz = QUIZ_COUNTRIES[country.code];
    if (!quiz || country.areaKm2 < 2000) return;
    for (let bit = 1; bit <= 32; bit <<= 1) if (quiz[1] & bit) regionPlaces.set(bit, [...(regionPlaces.get(bit) ?? []), country.labelLonLat]);
  });
  const markerPlaces = model.shapes.map(shape => (shape.marker ? lonLatOfMap(shape.marker[0], shape.marker[1]) : undefined));
  /** km per map unit at each marker (the map is not equal-area), to turn "16 px" into the engine's units */
  const markerKmPerUnit = model.shapes.map((shape, index) => (markerPlaces[index] ? kmPerMapUnit(engine, shape.marker![0], shape.marker![1]) : 1));

  // ---------- Projection and drawing ----------
  const size = { width: 0, height: 0, pixelRatio: 1 };
  const projection: GeoProjection = geoOrthographic().clipAngle(90).precision(0.7);
  let path = geoPath(projection);
  const graticule = geoGraticule().step([30, 30])();
  const controller = { view: { ...WORLD_HOME } } as GlobeController & { view: GlobeView };
  let animation = 0;
  const stopAnimation = () => { if (animation) cancelAnimationFrame(animation); animation = 0; };

  const applyView = () => {
    projection.clipExtent([[-40, -40], [size.width + 40, size.height + 40]]);
    projection.rotate([-controller.view.lon, -controller.view.lat]).translate([size.width / 2, size.height / 2]).scale(baseRadius(size.width, size.height) * controller.view.zoom);
  };
  const center = (): LonLat => [controller.view.lon, controller.view.lat];
  const isFront = (place: LonLat, margin = 0) => geoDistance(place, center()) < Math.PI / 2 - margin;
  const kmPerPx = () => EARTH_RADIUS_KM / (baseRadius(size.width, size.height) * controller.view.zoom);
  const unitsPerPxAt = (mapX: number, mapY: number) => kmPerPx() / kmPerMapUnit(engine, mapX, mapY);

  const label = (text: string, x: number, y: number, color: string) => {
    context.font = '700 13px system-ui, -apple-system, "Segoe UI", sans-serif';
    const width = context.measureText(text).width;
    const left = clamp(x - width / 2, 4, size.width - width - 4);
    y = clamp(y, 16, size.height - 6);
    context.lineJoin = 'round'; context.lineWidth = 4; context.strokeStyle = PALETTE.halo; context.strokeText(text, left, y);
    context.fillStyle = color; context.fillText(text, left, y);
  };

  /** shapes that can show on the stage: on the front of the globe and, when zoomed in, within the stage's corner-to-corner reach */
  const visibleShapes = () => {
    const here = center();
    const reach = Math.asin(Math.min(1, Math.hypot(size.width, size.height) / 2 / projection.scale()));
    const visible: number[] = [];
    for (let shape = 0; shape < shapes.length; shape++) if (geoDistance(shapes[shape].center, here) < reach + shapes[shape].radius) visible.push(shape);
    return visible;
  };
  let lastMovedAt = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const noteMovement = () => {
    lastMovedAt = performance.now();
    clearTimeout(settleTimer);
    settleTimer = setTimeout(requestRedraw, SETTLE_MILLISECONDS + 20);
  };
  const detailLevel = () => {
    const km = kmPerPx();
    let level = 0;
    DETAIL_FROM_KM_PER_PX.forEach((from, index) => { if (km >= from) level = index; });
    // one level coarser (never at the finest zoom-ins, where little is drawn anyway) while the globe is moving
    const moving = performance.now() - lastMovedAt < SETTLE_MILLISECONDS && kmPerPx() > 3;
    return moving ? Math.min(level + 1, DETAIL_KM.length - 1) : level;
  };

  controller.activeMarkers = () => {
    const radiusKm = TOLERANCES.world.markerPx * kmPerPx();
    const active: number[] = [];
    markerPlaces.forEach((place, shape) => {
      if (place && isFront(place, 0.12) && engine.marker_active(shape, radiusKm / markerKmPerUnit[shape])) active.push(shape);
    });
    return active;
  };

  controller.attach = (target, redraw) => {
    canvas = target; context = target.getContext('2d')!; requestRedraw = redraw; path = geoPath(projection, context);
  };

  controller.draw = reveal => {
    if (size.width < 10 || !canvas) return;
    applyView();
    const ratio = size.pixelRatio;
    const radius = projection.scale();
    const [cx, cy] = [size.width / 2, size.height / 2];
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.space;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    // the sea: a soft sphere, lit from the upper left
    const sea = context.createRadialGradient(cx - radius * 0.35, cy - radius * 0.4, radius * 0.1, cx, cy, radius);
    sea.addColorStop(0, PALETTE.sea[0]); sea.addColorStop(0.65, PALETTE.sea[1]); sea.addColorStop(1, PALETTE.sea[2]);
    context.beginPath(); context.arc(cx, cy, radius, 0, Math.PI * 2); context.fillStyle = sea; context.fill();
    context.beginPath(); path(graticule); context.lineWidth = 0.7; context.strokeStyle = PALETTE.graticule; context.stroke();

    const visible = visibleShapes();
    const detail = detailLevel();
    context.beginPath();
    for (const shape of visible) path(shapes[shape].levels[detail].fill as never);
    context.fillStyle = PALETTE.land; context.fill('evenodd');

    if (reveal) {
      const pulse = 0.75 + 0.25 * Math.cos(reveal.age * 5);
      if (reveal.wrongShape >= 0 && shapes[reveal.wrongShape]) { context.beginPath(); path(shapes[reveal.wrongShape].levels[0].fill as never); context.fillStyle = PALETTE.wrong; context.fill('evenodd'); }
      if (reveal.targetShape >= 0 && shapes[reveal.targetShape]) {
        context.globalAlpha = pulse; context.beginPath(); path(shapes[reveal.targetShape].levels[0].fill as never); context.fillStyle = PALETTE.correct; context.fill('evenodd'); context.globalAlpha = 1;
      }
    }

    context.beginPath();
    for (const shape of visible) path(shapes[shape].levels[detail].outline as never);
    context.lineWidth = 0.7; context.lineJoin = 'round'; context.strokeStyle = PALETTE.outline; context.stroke();

    // dots for countries too small to tap at this zoom
    for (const shape of controller.activeMarkers()) {
      const projected = projection(markerPlaces[shape]!);
      if (!projected) continue;
      const isTarget = reveal?.targetShape === shape, isWrong = reveal?.wrongShape === shape;
      context.beginPath(); context.arc(projected[0], projected[1], 4.5, 0, Math.PI * 2);
      context.fillStyle = isTarget ? PALETTE.correctLine : isWrong ? PALETTE.wrongText : PALETTE.marker; context.fill();
      context.lineWidth = 1.2; context.strokeStyle = PALETTE.markerLine; context.stroke();
    }

    if (reveal) {
      if (reveal.targetShape >= 0 && shapes[reveal.targetShape]) { context.beginPath(); path(shapes[reveal.targetShape].levels[0].outline as never); context.lineWidth = 1.8; context.strokeStyle = PALETTE.correctLine; context.stroke(); }
      if (reveal.targetPoint && isFront(reveal.targetPoint)) {
        const [x, y] = projection(reveal.targetPoint)!;
        if (reveal.toleranceKm) {
          context.beginPath(); path(geoCircle().center(reveal.targetPoint).radius(reveal.toleranceKm / EARTH_RADIUS_KM / DEGREES).precision(3)());
          context.setLineDash([4, 3]); context.lineWidth = 1.2; context.strokeStyle = PALETTE.correctLine; context.stroke(); context.setLineDash([]);
        }
        context.beginPath(); context.arc(x, y, 5.5, 0, Math.PI * 2); context.fillStyle = PALETTE.correctLine; context.fill();
        context.lineWidth = 2; context.strokeStyle = '#ffffff'; context.stroke();
      }
      if (isFront(reveal.tap)) {
        const [x, y] = projection(reveal.tap)!;
        context.beginPath(); context.arc(x, y, 4.5, 0, Math.PI * 2); context.fillStyle = reveal.correct ? PALETTE.correctLine : PALETTE.wrongText; context.fill();
        context.lineWidth = 1.6; context.strokeStyle = '#ffffff'; context.stroke();
        if (reveal.tapLabel) label(reveal.tapLabel, x, y + 22, PALETTE.wrongText);
      }
      if (isFront(reveal.labelAnchor)) { const [x, y] = projection(reveal.labelAnchor)!; label(reveal.targetLabel, x, y - 12, PALETTE.correctLine); }
    }

    // the roundness: the edge darkens a little, and a thin soft rim
    const shade = context.createRadialGradient(cx, cy, radius * 0.7, cx, cy, radius);
    shade.addColorStop(0, 'rgba(70, 100, 130, 0)'); shade.addColorStop(1, 'rgba(70, 100, 130, 0.16)');
    context.beginPath(); context.arc(cx, cy, radius, 0, Math.PI * 2); context.fillStyle = shade; context.fill();
    context.lineWidth = 1.5; context.strokeStyle = PALETTE.rim; context.stroke();
  };

  controller.resize = (width, height, pixelRatio) => { size.width = width; size.height = height; size.pixelRatio = pixelRatio; applyView(); };
  controller.home = regionMask => {
    const places = regionMask === ALL_REGIONS ? undefined : regionPlaces.get(regionMask);
    if (!places?.length) return { ...WORLD_HOME };
    // the region's middle (the average direction of its countries) and a zoom that keeps most of them in sight
    let [sx, sy, sz] = [0, 0, 0];
    for (const [lon, lat] of places) { sx += Math.cos(lat * DEGREES) * Math.cos(lon * DEGREES); sy += Math.cos(lat * DEGREES) * Math.sin(lon * DEGREES); sz += Math.sin(lat * DEGREES); }
    const middle: LonLat = [Math.atan2(sy, sx) / DEGREES, Math.atan2(sz, Math.hypot(sx, sy)) / DEGREES];
    const angles = places.map(place => geoDistance(place, middle)).sort((a, b) => a - b);
    const spread = angles[Math.min(angles.length - 1, Math.floor(angles.length * 0.9))];
    return clampGlobeView({ lon: middle[0], lat: middle[1], zoom: Math.min(zoomToFit(spread + 0.12), 5) });
  };
  controller.setView = view => { stopAnimation(); controller.view = clampGlobeView(view); noteMovement(); requestRedraw(); };
  controller.animateTo = (view, milliseconds) => {
    stopAnimation();
    const from = { ...controller.view }, to = clampGlobeView(view), started = performance.now();
    const step = (now: number) => {
      const amount = Math.min(1, (now - started) / milliseconds);
      controller.view = amount >= 1 ? to : blendViews(from, to, amount);
      noteMovement();
      requestRedraw();
      animation = amount >= 1 ? 0 : requestAnimationFrame(step);
    };
    animation = requestAnimationFrame(step);
  };
  Object.defineProperty(controller, 'isAnimating', { get: () => animation !== 0 });
  controller.drag = (dx, dy) => controller.setView(dragGlobe(controller.view, dx, dy, size.width, size.height));
  controller.zoomBy = factor => controller.setView(zoomGlobe(controller.view, factor));
  controller.resolveTap = (x, y) => {
    applyView();
    if (Math.hypot(x - size.width / 2, y - size.height / 2) > projection.scale()) return null;
    const inverted = projection.invert!([x, y]);
    if (!inverted || !Number.isFinite(inverted[0]) || !Number.isFinite(inverted[1])) return null;
    const lonLat: LonLat = [wrapLongitude(inverted[0]), inverted[1]];
    const [mapX, mapY] = mapOfLonLat(lonLat);
    return { lonLat, mapX, mapY, unitsPerPx: unitsPerPxAt(mapX, mapY) };
  };
  controller.screenOf = place => {
    applyView();
    if (!isFront(place)) return null;
    const projected = projection(place);
    return projected ? [projected[0], projected[1]] : null;
  };
  controller.lonLatOfMap = lonLatOfMap;
  controller.kmPerPx = kmPerPx;
  controller.revealView = (target, tap) => {
    applyView();
    const current = controller.view;
    const inSight = (place: LonLat) => { const spot = controller.screenOf(place); return !!spot && Math.hypot(spot[0] - size.width / 2, spot[1] - size.height / 2) < Math.min(size.width, size.height) / 2 * 0.84; };
    if (inSight(target) && inSight(tap)) return current;
    const apart = geoDistance(target, tap);
    if (apart > 2.2) return clampGlobeView({ lon: target[0], lat: target[1], zoom: Math.min(current.zoom, 1.4) });
    const middle = geoInterpolate(target, tap)(0.5);
    return clampGlobeView({ lon: middle[0], lat: middle[1], zoom: Math.min(current.zoom, zoomToFit(apart / 2 + 0.14)) });
  };
  controller.markerLonLat = shape => markerPlaces[shape];
  controller.dispose = () => { stopAnimation(); clearTimeout(settleTimer); };
  return controller;
}

/** km per map unit around a spot (the average of a step east and a step south, like the engine's own tolerance). */
function kmPerMapUnit(engine: MapTap, x: number, y: number): number {
  const here = engine.unproject(x, y), east = engine.unproject(x + 1, y), south = engine.unproject(x, y + 1);
  const km = (a: Float64Array, b: Float64Array) => EARTH_RADIUS_KM * geoDistance([a[0], a[1]], [b[0], b[1]]);
  return Math.max((km(here, east) + km(here, south)) / 2, 1e-6);
}

function buildShape(shape: AreaShape, toRing: (ring: EncodedRing) => LonLat[]): ShapeGeometry {
  const seams = new Set((shape.seams ?? []).map(([ring, segment]) => `${ring}:${segment}`));
  const rings = shape.rings.map((encoded, index) => ({ index, points: toRing(encoded) })).filter(ring => ring.points.length >= 3);
  let [sx, sy, sz, count] = [0, 0, 0, 0];
  for (const { points } of rings) for (const [lon, lat] of points) { sx += Math.cos(lat * DEGREES) * Math.cos(lon * DEGREES); sy += Math.cos(lat * DEGREES) * Math.sin(lon * DEGREES); sz += Math.sin(lat * DEGREES); count++; }
  const middle: LonLat = count ? [Math.atan2(sy, sx) / DEGREES, Math.atan2(sz, Math.hypot(sx, sy)) / DEGREES] : [0, 0];
  let radius = 0;
  for (const { points } of rings) for (const point of points) radius = Math.max(radius, geoDistance(point, middle));
  const extentOf = (points: LonLat[]) => { let reach = 0; for (const point of points) reach = Math.max(reach, geoDistance(point, points[0])); return reach * EARTH_RADIUS_KM; };
  const ringExtents = rings.map(ring => extentOf(ring.points));
  const biggest = ringExtents.indexOf(Math.max(...ringExtents));

  const levels: ShapeLevel[] = DETAIL_KM.map(spacingKm => {
    const polygons: LonLat[][][] = [];
    const lines: LonLat[][] = [];
    rings.forEach((ring, ringNumber) => {
      // a ring smaller than the spacing is a speck at this level (the shape's biggest ring always stays)
      if (spacingKm > 0 && ringExtents[ringNumber] < spacingKm * 1.5 && ringNumber !== biggest) return;
      const points = ring.points;
      const isSeam = (at: number) => seams.has(`${ring.index}:${at}`);
      // keep a vertex when it is far enough from the last kept one; the ends of a cut along ±180° are always kept
      const kept: number[] = [];
      const spacing = spacingKm / EARTH_RADIUS_KM;
      points.forEach((point, at) => {
        const mandatory = at === 0 || isSeam(at) || isSeam((at - 1 + points.length) % points.length);
        if (spacing === 0 || mandatory || kept.length === 0 || geoDistance(point, points[kept[kept.length - 1]]) >= spacing) kept.push(at);
      });
      if (kept.length < 4 && points.length >= 4) { kept.length = 0; for (let at = 0; at < points.length; at++) kept.push(at); }
      const used = kept.map(at => points[at]);
      // d3 reads a ring as the small side when it winds clockwise; a ring that encloses more than a hemisphere is turned round
      let closed = [...used, used[0]];
      if (geoArea({ type: 'Polygon', coordinates: [closed] }) > 2 * Math.PI) closed = closed.reverse();
      polygons.push([closed]);
      // the outline skips the cut along ±180° so no false border shows
      let run: LonLat[] = [];
      for (let position = 0; position < kept.length; position++) {
        const here = kept[position], following = kept[(position + 1) % kept.length];
        if (isSeam(here) && (here + 1) % points.length === following) { if (run.length > 1) lines.push(run); run = []; continue; }
        if (run.length === 0) run.push(points[here]);
        run.push(points[following]);
      }
      if (run.length > 1) lines.push(run);
    });
    return { fill: { type: 'MultiPolygon', coordinates: polygons }, outline: { type: 'MultiLineString', coordinates: lines } };
  });
  return { levels, center: middle, radius };
}
