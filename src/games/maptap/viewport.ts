/** Zoom and pan: which part of the map the canvas shows. Pure math, unit-tested. */
export interface Viewport {
  /** CSS pixels per map unit */
  scale: number;
  /** the map point at the canvas's top-left corner */
  left: number;
  top: number;
}
export interface ViewLimits { mapWidth: number; mapHeight: number; viewWidth: number; viewHeight: number; maxZoom: number }

/** The scale that fits the whole map in the view. */
export const fitScale = (limits: ViewLimits) => Math.min(limits.viewWidth / limits.mapWidth, limits.viewHeight / limits.mapHeight);

/** Keeps the zoom within fit … fit × maxZoom and the map on screen (centred when it is smaller than the view). */
export function clampView(view: Viewport, limits: ViewLimits): Viewport {
  const minimum = fitScale(limits);
  const scale = Math.min(minimum * limits.maxZoom, Math.max(minimum, view.scale));
  const shownWidth = limits.viewWidth / scale, shownHeight = limits.viewHeight / scale;
  const clampAxis = (start: number, shown: number, size: number) => (shown >= size ? (size - shown) / 2 : Math.min(size - shown, Math.max(0, start)));
  return { scale, left: clampAxis(view.left, shownWidth, limits.mapWidth), top: clampAxis(view.top, shownHeight, limits.mapHeight) };
}

/** The whole map, centred. */
export const fitView = (limits: ViewLimits): Viewport => clampView({ scale: fitScale(limits), left: 0, top: 0 }, limits);

/** Shows a map box (with a margin) as large as fits. */
export function viewOfBox(box: readonly [number, number, number, number], limits: ViewLimits, marginFraction = 0.12): Viewport {
  const [minX, minY, maxX, maxY] = box;
  const width = Math.max(1, maxX - minX) * (1 + 2 * marginFraction), height = Math.max(1, maxY - minY) * (1 + 2 * marginFraction);
  const scale = Math.min(limits.viewWidth / width, limits.viewHeight / height);
  const centreX = (minX + maxX) / 2, centreY = (minY + maxY) / 2;
  return clampView({ scale, left: centreX - limits.viewWidth / scale / 2, top: centreY - limits.viewHeight / scale / 2 }, limits);
}

export const toMap = (view: Viewport, screenX: number, screenY: number): [number, number] => [view.left + screenX / view.scale, view.top + screenY / view.scale];
export const toScreen = (view: Viewport, mapX: number, mapY: number): [number, number] => [(mapX - view.left) * view.scale, (mapY - view.top) * view.scale];

/** Zooms by `factor` keeping the map point under (screenX, screenY) still. */
export function zoomAt(view: Viewport, factor: number, screenX: number, screenY: number, limits: ViewLimits): Viewport {
  const [mapX, mapY] = toMap(view, screenX, screenY);
  const minimum = fitScale(limits);
  const scale = Math.min(minimum * limits.maxZoom, Math.max(minimum, view.scale * factor));
  return clampView({ scale, left: mapX - screenX / scale, top: mapY - screenY / scale }, limits);
}

export const panBy = (view: Viewport, dx: number, dy: number, limits: ViewLimits): Viewport =>
  clampView({ scale: view.scale, left: view.left - dx / view.scale, top: view.top - dy / view.scale }, limits);

/** Pans (keeping the zoom) so a map point is on screen, at least `margin` pixels from the edges. */
export function ensureVisible(view: Viewport, mapX: number, mapY: number, limits: ViewLimits, margin = 60): Viewport {
  const [x, y] = toScreen(view, mapX, mapY);
  const inside = x >= margin && x <= limits.viewWidth - margin && y >= margin && y <= limits.viewHeight - margin;
  if (inside) return view;
  return clampView({ scale: view.scale, left: mapX - limits.viewWidth / view.scale / 2, top: mapY - limits.viewHeight / view.scale / 2 }, limits);
}
