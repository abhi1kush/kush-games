/**
 * Builds a tab's model from the map files and the hand data: every tappable shape (registered with the wasm in a fixed
 * order) and every prompt, with what the screen shows for it. Pure data, so the unit tests use it too.
 */
import { Layer, type MapTap, TargetKind, type TargetKindName, type ToleranceSettings } from './engine';
import { INDIA_CAPITALS, INDIA_CITIES, INDIA_HISTORY, INDIA_LAKES, INDIA_MONUMENTS, INDIA_PEAKS, INDIA_RANGE_NAMES, INDIA_RIVER_NAMES, INDIA_STATES, INDIA_WATER_NAMES } from './indiaPlaces';
import type { AreaShape, EncodedRing, IndiaMap, WorldMap, WorldNature } from './mapData';
import { WORLD_MOUNTAINS, WORLD_RIVER_NAMES, WORLD_VOLCANOES, WORLD_WATER_NAMES } from './naturePlaces';
import { ALL_REGIONS, type PointPlace, QUIZ_COUNTRIES, REGION_CHOICES, type Tier, WORLD_CAPITALS, WORLD_CITIES, WORLD_HISTORY, WORLD_WONDERS } from './worldPlaces';

export type TabId = 'world' | 'india' | 'nature';
export const TABS: readonly { id: TabId; label: string; icon: string }[] = [
  { id: 'world', label: 'World', icon: '🌍' },
  { id: 'india', label: 'India', icon: '🇮🇳' },
  { id: 'nature', label: 'Nature', icon: '⛰️' },
];

export interface CategoryInfo { id: string; label: string; icon: string }
/** Categories per tab; a category's position is its bit in the wasm category mask. */
export const CATEGORIES: Record<TabId, readonly CategoryInfo[]> = {
  world: [
    { id: 'countries', label: 'Countries', icon: '🗺️' },
    { id: 'capitals', label: 'Capitals', icon: '🏛️' },
    { id: 'cities', label: 'Famous cities', icon: '🏙️' },
    { id: 'wonders', label: 'Wonders', icon: '✨' },
    { id: 'history', label: 'History', icon: '📜' },
  ],
  india: [
    { id: 'states', label: 'States & UTs', icon: '🗺️' },
    { id: 'capitals', label: 'Capitals', icon: '🏛️' },
    { id: 'cities', label: 'Cities', icon: '🏙️' },
    { id: 'mountains', label: 'Mountains & volcanoes', icon: '⛰️' },
    { id: 'rivers', label: 'Rivers', icon: '🌊' },
    { id: 'waters', label: 'Seas & lakes', icon: '💧' },
    { id: 'monuments', label: 'Monuments', icon: '🕌' },
    { id: 'history', label: 'History', icon: '📜' },
  ],
  nature: [
    { id: 'mountains', label: 'Mountains', icon: '🏔️' },
    { id: 'volcanoes', label: 'Volcanoes', icon: '🌋' },
    { id: 'rivers', label: 'Rivers', icon: '🌊' },
    { id: 'oceans', label: 'Oceans & seas', icon: '🌐' },
  ],
};
export const MIXED = 'mixed';
/** The categories drawn on a physical-style map (soft relief, faint borders). */
export const PHYSICAL_CATEGORIES: Record<TabId, readonly string[]> = { world: [], india: ['mountains', 'rivers', 'waters'], nature: ['mountains', 'volcanoes', 'rivers', 'oceans'] };

export const ROUND_LENGTH = 10;

export const TOLERANCES: Record<TabId, ToleranceSettings> = {
  world: { markerPx: 16, landEdgePx: 8, naturePx: 24, minKm: 50, maxKm: 400, partialFalloffKm: 2000 },
  nature: { markerPx: 16, landEdgePx: 8, naturePx: 26, minKm: 60, maxKm: 450, partialFalloffKm: 2500 },
  india: { markerPx: 16, landEdgePx: 8, naturePx: 24, minKm: 15, maxKm: 150, partialFalloffKm: 800 },
};

/** World countries smaller than this (and Indian UTs smaller than INDIA_MARKER_KM2) get a dot to tap. */
export const WORLD_MARKER_KM2 = 2600;
export const INDIA_MARKER_KM2 = 1600;

export interface ShapeInfo {
  name: string;
  layer: number;
  /** an area's rings, or a line's polylines */
  area?: AreaShape;
  lines?: EncodedRing[];
  /** a label / tap point inside the shape (map units) */
  label?: [number, number];
  marker?: [number, number];
  /** a mountain range, plateau or desert (drawn in earth tones when revealed) */
  isRange?: boolean;
}

export interface PromptView {
  index: number;
  category: number;
  categoryId: string;
  tier: Tier;
  kind: TargetKindName;
  /** the name asked, e.g. "France", "Paris" or "Plassey (Palashi)" */
  title: string;
  /** shown under the name, e.g. "Capital" or "Battle of Plassey · 1757" */
  subtitle: string;
  /** what the reveal says, e.g. "Paris is the capital of France" */
  answer: string;
  /** target shape (land, line or area); -1 for a point */
  shape: number;
  /** the place itself for points, capitals and cities (map units) */
  point?: [number, number];
  islandDot?: boolean;
  groups: number;
  key: number;
}

export interface TabModel {
  tab: TabId;
  shapes: ShapeInfo[];
  /** how many of `shapes` (from the start) are the tappable land */
  landCount: number;
  prompts: PromptView[];
  /** extra outlines drawn but never tapped (India's neighbours) */
  neighbours: (AreaShape & { name: string })[];
  relief?: { mountains: EncodedRing[]; deserts: EncodedRing[] };
  width: number;
  height: number;
  /** a region (bit) → the map box that shows it best (world tab only) */
  regionBounds: Map<number, [number, number, number, number]>;
  /** points' map positions by place id, for island dots */
  islandDots: [number, number][];
}

export interface TabSources { world?: WorldMap; nature?: WorldNature; india?: IndiaMap }

const POINT_KEY_BASE = 100000;

/** A display name for any world map area: quiz countries by their short name, territories with their country. */
export function worldAreaName(country: { code: string; name: string; sovereign: string; type: string }): string {
  const quiz = QUIZ_COUNTRIES[country.code];
  if (quiz) return quiz[0];
  return country.sovereign && country.sovereign !== country.name ? `${country.name} (${country.sovereign})` : country.name;
}

export function buildTabModel(tab: TabId, sources: TabSources, engine: MapTap): TabModel {
  const shapes: ShapeInfo[] = [];
  const prompts: PromptView[] = [];
  const project = (longitude: number, latitude: number): [number, number] => { const [x, y] = engine.project(longitude, latitude); return [x, y]; };
  const categoryIndex = (id: string) => CATEGORIES[tab].findIndex(category => category.id === id);
  const addPrompt = (prompt: Omit<PromptView, 'index' | 'category' | 'key'> & { key?: number }) => {
    const index = prompts.length;
    prompts.push({ ...prompt, index, category: categoryIndex(prompt.categoryId), key: prompt.key ?? POINT_KEY_BASE + index });
  };
  const addPointPrompts = (places: readonly PointPlace[], categoryId: string, subtitle: (place: PointPlace) => string, answer: (place: PointPlace) => string, groupsOf: (place: PointPlace) => number) => {
    for (const place of places) {
      addPrompt({ categoryId, tier: place.tier, kind: 'point', title: place.name, subtitle: subtitle(place), answer: answer(place), shape: -1,
        point: project(place.longitude, place.latitude), islandDot: place.islandDot, groups: groupsOf(place) });
    }
  };
  const regionBounds = new Map<number, [number, number, number, number]>();
  const islandDots: [number, number][] = [];
  let width = 0, height = 0, landCount = 0;
  let neighbours: TabModel['neighbours'] = [];
  let relief: TabModel['relief'];

  if (tab === 'world' || tab === 'nature') {
    const world = sources.world!;
    width = world.projection.width; height = world.projection.height;
    const shapeOfCode = new Map<string, number>();
    for (const country of world.countries) {
      const quiz = QUIZ_COUNTRIES[country.code];
      shapeOfCode.set(country.code, shapes.length);
      shapes.push({ name: worldAreaName(country), layer: Layer.land, area: country, label: country.label,
        marker: quiz && country.areaKm2 < WORLD_MARKER_KM2 ? country.label : undefined });
      if (quiz) for (let bit = 1; bit <= 32; bit <<= 1) if (quiz[1] & bit) {
        const bounds = regionBounds.get(bit) ?? [Infinity, Infinity, -Infinity, -Infinity];
        // tiny far-flung islands would stretch a region's view across the map
        if (country.areaKm2 >= 2000) regionBounds.set(bit, [Math.min(bounds[0], country.label[0]), Math.min(bounds[1], country.label[1]), Math.max(bounds[2], country.label[0]), Math.max(bounds[3], country.label[1])]);
      }
    }
    landCount = shapes.length;
    const nameOf = (code: string) => QUIZ_COUNTRIES[code]?.[0] ?? code;
    const groupsOfCode = (code: string) => QUIZ_COUNTRIES[code]?.[1] ?? ALL_REGIONS;
    if (tab === 'world') {
      for (const [code, [name, regions, tier]] of Object.entries(QUIZ_COUNTRIES)) {
        addPrompt({ categoryId: 'countries', tier, kind: 'land', title: name, subtitle: 'Country', answer: name, shape: shapeOfCode.get(code)!, groups: regions, key: shapeOfCode.get(code)! });
      }
      for (const [code, capital, latitude, longitude, tier] of WORLD_CAPITALS) {
        addPrompt({ categoryId: 'capitals', tier, kind: 'land', title: capital, subtitle: 'Capital', answer: `${capital} is the capital of ${nameOf(code)}`,
          shape: shapeOfCode.get(code)!, point: project(longitude, latitude), groups: groupsOfCode(code), key: shapeOfCode.get(code)! });
      }
      for (const [code, city, latitude, longitude, tier] of WORLD_CITIES) {
        addPrompt({ categoryId: 'cities', tier, kind: 'land', title: city, subtitle: 'City', answer: `${city} is in ${nameOf(code)}`,
          shape: shapeOfCode.get(code)!, point: project(longitude, latitude), groups: groupsOfCode(code), key: shapeOfCode.get(code)! });
      }
      const countriesOf = (place: PointPlace) => place.within.map(nameOf).join(' / ');
      addPointPrompts(WORLD_WONDERS, 'wonders', place => place.note, place => `${place.name} · ${countriesOf(place)}`, place => groupsOfCode(place.within[0]));
      addPointPrompts(WORLD_HISTORY, 'history', place => `${place.note} · ${place.year}`, place => `${place.name}: ${place.note}, ${place.year} · ${countriesOf(place)}`, place => groupsOfCode(place.within[0]));
    } else {
      const nature = sources.nature!;
      relief = nature.relief;
      addPointPrompts(WORLD_MOUNTAINS, 'mountains', place => `Mountain · ${place.note}`, place => `${place.name} · ${place.note}`, () => ALL_REGIONS);
      addPointPrompts(WORLD_VOLCANOES, 'volcanoes', place => `Volcano · ${place.note}`, place => `${place.name} · ${place.note}`, () => ALL_REGIONS);
      for (const [key, lines] of Object.entries(nature.rivers)) {
        const [name, countries, tier] = WORLD_RIVER_NAMES[key];
        const shape = shapes.length;
        shapes.push({ name, layer: Layer.river, lines });
        addPrompt({ categoryId: 'rivers', tier, kind: 'line', title: name, subtitle: `River · ${countries}`, answer: `The ${name} · ${countries}`, shape, groups: ALL_REGIONS });
      }
      for (const [key, area] of Object.entries(nature.waters)) {
        const [name, where, tier] = WORLD_WATER_NAMES[key];
        const shape = shapes.length;
        shapes.push({ name, layer: Layer.water, area });
        addPrompt({ categoryId: 'oceans', tier, kind: 'area', title: name, subtitle: where, answer: `${name} · ${where.split(' · ')[1] ?? ''}`, shape, groups: ALL_REGIONS });
      }
      for (const place of [...WORLD_MOUNTAINS, ...WORLD_VOLCANOES]) if (place.islandDot) islandDots.push(project(place.longitude, place.latitude));
    }
  } else {
    const india = sources.india!;
    width = india.projection.width; height = india.projection.height;
    relief = india.relief;
    neighbours = india.neighbours;
    const shapeOfCode = new Map<string, number>();
    for (const state of india.states) {
      const [code, name] = INDIA_STATES[state.name];
      shapeOfCode.set(code, shapes.length);
      shapes.push({ name, layer: Layer.land, area: state, label: state.label, marker: state.areaKm2 < INDIA_MARKER_KM2 ? state.label : undefined });
    }
    landCount = shapes.length;
    const stateName = (code: string) => INDIA_STATES[Object.keys(INDIA_STATES).find(key => INDIA_STATES[key][0] === code)!][1];
    for (const state of india.states) {
      const [code, name, kind, tier] = INDIA_STATES[state.name];
      addPrompt({ categoryId: 'states', tier, kind: 'land', title: name, subtitle: kind, answer: name, shape: shapeOfCode.get(code)!, groups: 1, key: shapeOfCode.get(code)! });
    }
    for (const [code, capital, note, latitude, longitude, tier] of INDIA_CAPITALS) {
      addPrompt({ categoryId: 'capitals', tier, kind: 'land', title: capital, subtitle: note, answer: `${capital}: ${note.toLowerCase()} of ${stateName(code)}`,
        shape: shapeOfCode.get(code)!, point: project(longitude, latitude), groups: 1, key: shapeOfCode.get(code)! });
    }
    for (const [code, city, latitude, longitude, tier] of INDIA_CITIES) {
      addPrompt({ categoryId: 'cities', tier, kind: 'land', title: city, subtitle: 'City', answer: `${city} is in ${stateName(code)}`,
        shape: shapeOfCode.get(code)!, point: project(longitude, latitude), groups: 1, key: shapeOfCode.get(code)! });
    }
    addPointPrompts(INDIA_PEAKS, 'mountains', place => place.note, place => `${place.name} · ${place.note.split(' · ')[1]}`, () => 1);
    for (const [key, area] of Object.entries(india.ranges)) {
      const [name, where, tier] = INDIA_RANGE_NAMES[key];
      const shape = shapes.length;
      shapes.push({ name, layer: Layer.water, area, isRange: true });
      addPrompt({ categoryId: 'mountains', tier, kind: 'area', title: name, subtitle: where, answer: `${name} · ${where.split(' · ')[1]}`, shape, groups: 1 });
    }
    for (const [key, lines] of Object.entries(india.rivers)) {
      const [name, states, tier] = INDIA_RIVER_NAMES[key];
      const shape = shapes.length;
      shapes.push({ name, layer: Layer.river, lines });
      addPrompt({ categoryId: 'rivers', tier, kind: 'line', title: name, subtitle: `River · ${states}`, answer: `The ${name} · ${states}`, shape, groups: 1 });
    }
    for (const [key, area] of Object.entries(india.waters)) {
      const [name, where, tier] = INDIA_WATER_NAMES[key];
      const shape = shapes.length;
      shapes.push({ name, layer: Layer.water, area });
      addPrompt({ categoryId: 'waters', tier, kind: 'area', title: name, subtitle: where, answer: `${name} · ${where.split(' · ')[1]}`, shape, groups: 1 });
    }
    addPointPrompts(INDIA_LAKES, 'waters', place => place.note, place => `${place.name} · ${place.note.split(' · ')[1]}`, () => 1);
    addPointPrompts(INDIA_MONUMENTS, 'monuments', place => `Monument · ${place.note}`, place => `${place.name} · ${place.note}`, () => 1);
    addPointPrompts(INDIA_HISTORY, 'history', place => `${place.note} · ${place.year}`, place => `${place.name}: ${place.note}, ${place.year}`, () => 1);
    for (const place of INDIA_PEAKS) if (place.islandDot) islandDots.push(project(place.longitude, place.latitude));
  }

  // register with the wasm in the same order (the save file refers to prompts by index)
  shapes.forEach((shape, index) => {
    const created = shape.lines ? engine.add_line(shape.layer) : engine.add_area(shape.layer);
    if (created !== index) throw new Error('shape order');
    for (const part of shape.area?.rings ?? shape.lines ?? []) engine.add_part(Int32Array.from(part));
    if (shape.marker) engine.set_marker(index, shape.marker[0], shape.marker[1]);
  });
  for (const prompt of prompts) {
    const [longitude, latitude] = prompt.kind === 'point' ? engine.unproject(prompt.point![0], prompt.point![1]) : [0, 0];
    const registered = engine.add_prompt(TargetKind[prompt.kind], Math.max(0, prompt.shape), longitude, latitude, prompt.groups, prompt.category, prompt.tier, prompt.key);
    if (registered !== prompt.index) throw new Error(`prompt ${prompt.title} was not accepted`);
  }
  const tolerance = TOLERANCES[tab];
  engine.set_tolerance(tolerance.markerPx, tolerance.landEdgePx, tolerance.naturePx, tolerance.minKm, tolerance.maxKm, tolerance.partialFalloffKm);
  return { tab, shapes, landCount, prompts, neighbours, relief, width, height, regionBounds, islandDots };
}

/** The "Geography" mode (World and India): every category except History. */
export const GEOGRAPHY = 'geography';
const GEOGRAPHY_CATEGORIES: Partial<Record<TabId, readonly string[]>> = {
  world: ['countries', 'capitals', 'cities', 'wonders'],
  india: ['states', 'capitals', 'cities', 'mountains', 'rivers', 'waters', 'monuments'],
};
export const hasGeographyMode = (tab: TabId) => GEOGRAPHY_CATEGORIES[tab] !== undefined;
/** What a tab opens on when nothing is saved: Geography where there is one, else Mixed. */
export const defaultCategory = (tab: TabId) => (hasGeographyMode(tab) ? GEOGRAPHY : MIXED);

export interface MapTapSettings { tab: TabId; category: string; region: string; hard: boolean }

/** Settings from whatever was stored; anything unknown falls back to the defaults (World · Geography · whole world · Easy). */
export function parseSettings(stored: unknown): MapTapSettings {
  const data = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<MapTapSettings>;
  const tab = TABS.some(entry => entry.id === data.tab) ? data.tab! : 'world';
  const known = data.category === MIXED || (data.category === GEOGRAPHY && hasGeographyMode(tab)) || CATEGORIES[tab].some(entry => entry.id === data.category);
  const region = REGION_CHOICES.some(entry => entry.id === data.region) ? data.region! : 'world';
  return { tab, category: known ? data.category! : defaultCategory(tab), region, hard: data.hard === true };
}

/** The category mask for a category id: 'mixed' = every category of the tab, 'geography' = every category except History. */
export function categoryMask(tab: TabId, categoryId: string): number {
  if (categoryId === MIXED) return (1 << CATEGORIES[tab].length) - 1;
  if (categoryId === GEOGRAPHY) return CATEGORIES[tab].reduce((mask, category, index) => (GEOGRAPHY_CATEGORIES[tab]?.includes(category.id) ? mask | (1 << index) : mask), 0);
  const index = CATEGORIES[tab].findIndex(category => category.id === categoryId);
  return index < 0 ? 0 : 1 << index;
}

/** A point inside an area for tests and hints: the label, else a grid search for an inside point. */
export function insidePoint(engine: MapTap, model: TabModel, shape: number): [number, number] {
  const info = model.shapes[shape];
  if (info.label && engine.contains(shape, info.label[0], info.label[1])) return info.label;
  if (info.lines) { const [x, y] = info.lines[0]; return [x, y]; }
  const rings = info.area!.rings;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) {
    let x = 0, y = 0;
    for (let index = 0; index + 1 < ring.length; index += 2) {
      if (index === 0) { x = ring[0]; y = ring[1]; } else { x += ring[index]; y += ring[index + 1]; }
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  // the inside point farthest from the edge on a grid, so it is clearly inside
  let best: [number, number] | null = null, bestDistance = -1;
  for (let row = 1; row < 24; row++) for (let column = 1; column < 24; column++) {
    const x = minX + ((maxX - minX) * column) / 24, y = minY + ((maxY - minY) * row) / 24;
    if (!engine.contains(shape, x, y)) continue;
    const distance = engine.distance_to_edge(shape, x, y);
    if (distance > bestDistance) { bestDistance = distance; best = [x, y]; }
  }
  return best ?? info.label ?? [(minX + maxX) / 2, (minY + maxY) / 2];
}
