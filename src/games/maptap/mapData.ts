/**
 * The map files (built by scripts/build-map-tap-data.mjs) and helpers to draw them. Coordinates are integers in map units,
 * each ring or line delta-encoded: x0, y0, dx1, dy1, …
 */
export type EncodedRing = number[];
export interface MapProjectionInfo { kind: 'natural-earth' | 'equirectangular'; width: number; height: number }
export interface AreaShape { rings: EncodedRing[]; seams?: [ring: number, segment: number][]; areaKm2: number }
export interface WorldCountry extends AreaShape { code: string; name: string; sovereign: string; type: string; label: [number, number]; labelLonLat: [number, number] }
export interface Relief { mountains: EncodedRing[]; deserts: EncodedRing[] }
export interface WorldMap { source: string; projection: MapProjectionInfo; countries: WorldCountry[] }
export interface WorldNature { source: string; projection: MapProjectionInfo; waters: Record<string, AreaShape>; rivers: Record<string, EncodedRing[]>; relief: Relief }
export interface IndiaState extends AreaShape { name: string; label: [number, number]; labelLonLat: [number, number] }
export interface IndiaMap {
  source: string; projection: MapProjectionInfo;
  states: IndiaState[];
  neighbours: (AreaShape & { code: string; name: string })[];
  waters: Record<string, AreaShape>;
  rivers: Record<string, EncodedRing[]>;
  ranges: Record<string, AreaShape>;
  relief: Relief;
}

// Each file is its own chunk, fetched only when its tab opens.
export const loadWorldMap = () => import('./data/world-map.json').then(module => module.default as unknown as WorldMap);
export const loadWorldNature = () => import('./data/world-nature.json').then(module => module.default as unknown as WorldNature);
export const loadIndiaMap = () => import('./data/india-map.json').then(module => module.default as unknown as IndiaMap);

/** Absolute points of a delta-encoded ring or line. */
export function decodePoints(encoded: EncodedRing): [number, number][] {
  const points: [number, number][] = [];
  let x = 0, y = 0;
  for (let index = 0; index + 1 < encoded.length; index += 2) {
    if (index === 0) { x = encoded[0]; y = encoded[1]; } else { x += encoded[index]; y += encoded[index + 1]; }
    points.push([x, y]);
  }
  return points;
}

/** Bounds of a set of rings: [minX, minY, maxX, maxY]. */
export function boundsOf(rings: readonly EncodedRing[]): [number, number, number, number] {
  const bounds: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) for (const [x, y] of decodePoints(ring)) {
    bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y); bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
  }
  return bounds;
}

/** A fill path (every ring closed) and an outline path that skips the cut along ±180° so no false border shows. */
export function areaPaths(shape: AreaShape): { fill: Path2D; outline: Path2D } {
  const fill = new Path2D();
  const outline = new Path2D();
  const seams = new Set((shape.seams ?? []).map(([ring, segment]) => `${ring}:${segment}`));
  shape.rings.forEach((ring, ringIndex) => {
    const points = decodePoints(ring);
    if (points.length < 3) return;
    fill.moveTo(points[0][0], points[0][1]);
    for (let index = 1; index < points.length; index++) fill.lineTo(points[index][0], points[index][1]);
    fill.closePath();
    let penDown = false;
    for (let index = 0; index < points.length; index++) {
      const next = points[(index + 1) % points.length];
      if (seams.has(`${ringIndex}:${index}`)) { penDown = false; continue; }
      if (!penDown) { outline.moveTo(points[index][0], points[index][1]); penDown = true; }
      outline.lineTo(next[0], next[1]);
    }
  });
  return { fill, outline };
}

export function linePath(lines: readonly EncodedRing[]): Path2D {
  const path = new Path2D();
  for (const line of lines) {
    const points = decodePoints(line);
    points.forEach(([x, y], index) => (index === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
  }
  return path;
}

export function ringsPath(rings: readonly EncodedRing[]): Path2D {
  const path = new Path2D();
  for (const ring of rings) {
    const points = decodePoints(ring);
    if (points.length < 3) continue;
    points.forEach(([x, y], index) => (index === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
    path.closePath();
  }
  return path;
}
