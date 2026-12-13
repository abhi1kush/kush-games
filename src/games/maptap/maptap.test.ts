// Map Tap: the real wasm (the same .wasm the site ships) over the real map files and hand data.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as mapTapModule from '../../wasm/map_tap/map_tap.js';
import indiaMapJson from './data/india-map.json';
import worldMapJson from './data/world-map.json';
import worldNatureJson from './data/world-nature.json';
import { Scoring } from './engine';
import { INDIA_CAPITALS, INDIA_CITIES, INDIA_HISTORY, INDIA_LAKES, INDIA_MONUMENTS, INDIA_PEAKS, INDIA_RANGE_NAMES, INDIA_RIVER_NAMES, INDIA_STATES, INDIA_WATER_NAMES } from './indiaPlaces';
import type { IndiaMap, WorldMap, WorldNature } from './mapData';
import { WORLD_MOUNTAINS, WORLD_RIVER_NAMES, WORLD_VOLCANOES, WORLD_WATER_NAMES } from './naturePlaces';
import { buildTabModel, CATEGORIES, categoryMask, defaultCategory, GEOGRAPHY, hasGeographyMode, insidePoint, MIXED, parseSettings, type TabId, type TabModel } from './prompts';
import { bestScoreKey, parseBestScores, parseMapTapSave } from './save';
import { clampView, ensureVisible, fitView, panBy, toMap, toScreen, viewOfBox, zoomAt } from './viewport';
import { ALL_REGIONS, type PointPlace, QUIZ_COUNTRIES, Region, WORLD_CAPITALS, WORLD_CITIES, WORLD_HISTORY, WORLD_WONDERS } from './worldPlaces';

const { MapTap } = mapTapModule;
type Engine = InstanceType<typeof MapTap>;
const wasmPath = new URL('../../wasm/map_tap/map_tap_bg.wasm', import.meta.url);
const worldMap = worldMapJson as unknown as WorldMap;
const worldNature = worldNatureJson as unknown as WorldNature;
const indiaMap = indiaMapJson as unknown as IndiaMap;

const tabs = {} as Record<TabId, { engine: Engine; model: TabModel }>;
beforeAll(() => {
  mapTapModule.initSync({ module: readFileSync(wasmPath) });
  for (const tab of ['world', 'india', 'nature'] as TabId[]) {
    const engine = new MapTap(tab === 'india');
    tabs[tab] = { engine, model: buildTabModel(tab, { world: worldMap, nature: worldNature, india: indiaMap }, engine) };
  }
});

const shapeNamed = (tab: TabId, name: string) => tabs[tab].model.shapes.findIndex(shape => shape.name === name);
const worldShape = (code: string) => worldMap.countries.findIndex(country => country.code === code);
const indiaShape = (code: string) => indiaMap.states.findIndex(state => INDIA_STATES[state.name][0] === code);
/** Which land shape a lon/lat lies in (exact polygon test, no markers or tolerance). */
function landAt(tab: TabId, longitude: number, latitude: number) {
  const { engine } = tabs[tab];
  const [x, y] = engine.project(longitude, latitude);
  return engine.pick(0, x, y, 0, 0);
}
/** km from a lon/lat to a shape (0 inside). */
function kmTo(tab: TabId, shape: number, longitude: number, latitude: number) {
  const { engine } = tabs[tab];
  const [x, y] = engine.project(longitude, latitude);
  return engine.distance_km(shape, x, y);
}

describe('Map Tap engine', () => {
  it('the wasm stays under 40 KB', () => {
    expect(readFileSync(wasmPath).length).toBeLessThan(40 * 1024);
  });

  it('scoring: base, speed bonus, capped streak bonus and partial points for near misses', () => {
    expect(MapTap.speed_bonus(1)).toBe(Scoring.speedBonus);
    expect(MapTap.speed_bonus(Scoring.speedFullSeconds)).toBe(Scoring.speedBonus);
    expect(MapTap.speed_bonus(7)).toBe(25);
    expect(MapTap.speed_bonus(Scoring.speedZeroSeconds)).toBe(0);
    expect([1, 2, 3, 6, 9].map(streak => MapTap.streak_bonus(streak))).toEqual([0, 20, 40, 100, 100]);
    expect(MapTap.partial_points(0, 2000)).toBe(Scoring.partialPoints);
    expect(MapTap.partial_points(500, 2000)).toBe(53);
    expect(MapTap.partial_points(2500, 2000)).toBe(0);
    // a full round: a correct fast answer, then a second in a row
    const { engine, model } = tabs.world;
    engine.start(11, ALL_REGIONS, categoryMask('world', 'countries'), false, 3);
    const first = model.prompts[engine.current()];
    const [x, y] = insidePoint(engine, model, first.shape);
    expect(engine.answer(x, y, 1, 0.1)).toBe(150);
    const second = model.prompts[engine.current()];
    const [x2, y2] = insidePoint(engine, model, second.shape);
    expect(engine.answer(x2, y2, 30, 0.1)).toBe(120);
    expect(engine.streak()).toBe(2);
    // the third: tap the sea far from everything — a land miss scores nothing and ends the streak
    expect(engine.answer(20000 - 19000, 17000, 1, 0.1)).toBe(0);
    expect([engine.score(), engine.streak(), engine.best_streak(), engine.is_finished()]).toEqual([270, 0, 2, true]);
  });

  it('projections: the wasm projects like the data build (labels land where the file put them)', () => {
    for (const country of worldMap.countries.filter(entry => entry.rings.length).slice(0, 60)) {
      const [x, y] = tabs.world.engine.project(country.labelLonLat[0], country.labelLonLat[1]);
      expect(Math.abs(x - country.label[0]) + Math.abs(y - country.label[1]), country.code).toBeLessThan(1.5);
    }
    for (const state of indiaMap.states) {
      const [x, y] = tabs.india.engine.project(state.labelLonLat[0], state.labelLonLat[1]);
      expect(Math.abs(x - state.label[0]) + Math.abs(y - state.label[1]), state.name).toBeLessThan(1.5);
    }
  });
});

describe('Map Tap hit tests', () => {
  it('a tap inside a country picks it; tiny countries are picked through their dot; edges have a little slack', () => {
    expect(landAt('world', 78.96, 22.6)).toBe(worldShape('IND'));
    expect(landAt('world', 2.35, 48.86)).toBe(worldShape('FRA'));
    expect(landAt('world', -60, 30)).toBe(-1); // the Atlantic
    const { engine } = tabs.world;
    // the Vatican has no outline at this scale: only its dot, which needs a marker radius
    const [vx, vy] = engine.project(12.4534, 41.9029);
    expect(engine.pick(0, vx + 3, vy, 10, 0)).toBe(worldShape('VAT'));
    // zoomed in far enough, Singapore is tapped through its outline rather than its dot
    const singapore = worldShape('SGP');
    expect(engine.marker_active(singapore, 200)).toBe(true);
    expect(engine.marker_active(singapore, 2)).toBe(false);
    // just off India's coast in the Bay of Bengal: picked with edge slack, not without
    const [cx, cy] = engine.project(80.33, 13.1);
    expect(engine.pick(0, cx, cy, 0, 0)).toBe(-1);
    expect(engine.pick(0, cx, cy, 0, 25)).toBe(worldShape('IND'));
  });

  it('countries across the ±180° line (Russia, Fiji) are whole on both sides, with no border drawn along the cut', () => {
    expect(landAt('world', 179.5, 66.5)).toBe(worldShape('RUS'));
    expect(landAt('world', -179.5, 66.5)).toBe(worldShape('RUS'));
    expect(landAt('world', 178.4, -18.0)).toBe(worldShape('FJI'));
    // Fiji's eastern islands (the Lau group) lie past 180°: they sit at the map's left edge, its main islands at the right
    const fijiXs = worldMap.countries[worldShape('FJI')].rings.map(ring => ring[0]);
    expect(Math.min(...fijiXs)).toBeLessThan(500);
    expect(Math.max(...fijiXs)).toBeGreaterThan(39000);
    for (const code of ['RUS', 'FJI']) expect(worldMap.countries[worldShape(code)].seams?.length ?? 0, code).toBeGreaterThan(0);
  });

  it('the world map follows the official map of India in the north: PoK, Gilgit-Baltistan, Aksai Chin and Arunachal are India', () => {
    for (const [name, longitude, latitude] of [['Gilgit', 74.31, 35.92], ['Muzaffarabad', 73.47, 34.37], ['Aksai Chin', 79.3, 35.2], ['Shaksgam', 76.6, 36.1], ['K2', 76.5133, 35.8825], ['Tawang', 91.86, 27.59]] as const) {
      expect(landAt('world', longitude, latitude), name).toBe(worldShape('IND'));
    }
  });

  it('India map: all 28 states and 8 union territories, with PoK in J&K and Gilgit-Baltistan and Aksai Chin in Ladakh', () => {
    const codes = indiaMap.states.map(state => INDIA_STATES[state.name]?.[0]);
    expect(new Set(codes).size).toBe(36);
    expect(Object.values(INDIA_STATES).filter(([, , kind]) => kind === 'State')).toHaveLength(28);
    expect(Object.values(INDIA_STATES).filter(([, , kind]) => kind === 'Union territory')).toHaveLength(8);
    expect(landAt('india', 74.31, 35.92)).toBe(indiaShape('LA')); // Gilgit
    expect(landAt('india', 75.63, 35.3)).toBe(indiaShape('LA')); // Skardu
    expect(landAt('india', 79.3, 35.2)).toBe(indiaShape('LA')); // Aksai Chin
    expect(landAt('india', 76.6, 36.1)).toBe(indiaShape('LA')); // Shaksgam valley
    expect(landAt('india', 73.47, 34.37)).toBe(indiaShape('JK')); // Muzaffarabad
    expect(landAt('india', 74.8, 34.08)).toBe(indiaShape('JK')); // Srinagar
    expect(landAt('india', 91.86, 27.59)).toBe(indiaShape('AR')); // Tawang
    // the small union territories can be tapped through their dots
    for (const code of ['CH', 'DL', 'PY', 'LD', 'DH']) expect(tabs.india.model.shapes[indiaShape(code)].marker, code).toBeTruthy();
  });

  it('rivers are judged by distance to the line, seas by their outline (0 inside)', () => {
    const { engine, model } = tabs.india;
    const ganga = shapeNamed('india', 'Ganga');
    const [gx, gy] = model.shapes[ganga].lines![0];
    expect(engine.distance_km(ganga, gx, gy)).toBeLessThan(0.01);
    expect(kmTo('india', ganga, 83.0, 25.31)).toBeLessThan(10); // Varanasi is on the Ganga
    expect(kmTo('india', ganga, 75.8, 26.9)).toBeGreaterThan(200); // Jaipur is not
    const bay = shapeNamed('india', 'Bay of Bengal');
    expect(kmTo('india', bay, 88, 15)).toBe(0);
    expect(kmTo('india', bay, 70, 15)).toBeGreaterThan(500);
  });
});

/** Checks every place lies in (or, for border and coastal spots, right next to) the country or state it names. */
function checkPlaces(tab: TabId, places: readonly PointPlace[], shapeOfCode: (code: string) => number, inlandKm: number) {
  for (const place of places) {
    expect(place.within.length, place.id).toBeGreaterThan(0);
    const limit = place.islandDot ? 150 : place.offshore ? 60 : inlandKm;
    const nearest = Math.min(...place.within.map(code => { const shape = shapeOfCode(code); expect(shape, `${place.id} ${code}`).toBeGreaterThanOrEqual(0); return kmTo(tab, shape, place.longitude, place.latitude); }));
    expect(nearest, `${place.name} in ${place.within.join('/')}`).toBeLessThanOrEqual(limit);
  }
}

describe('Map Tap data integrity', () => {
  it('every quiz country is on the map; every capital and city lies in its country', () => {
    expect(Object.keys(QUIZ_COUNTRIES)).toHaveLength(196);
    for (const code of Object.keys(QUIZ_COUNTRIES)) expect(worldShape(code), code).toBeGreaterThanOrEqual(0);
    // capitals and cities: inside (the simplified coast can miss a seaside capital by a little: 25 km)
    for (const [code, name, latitude, longitude] of [...WORLD_CAPITALS, ...WORLD_CITIES]) {
      expect(QUIZ_COUNTRIES[code], name).toBeTruthy();
      expect(kmTo('world', worldShape(code), longitude, latitude), `${name} in ${code}`).toBeLessThanOrEqual(25);
    }
    expect(new Set(WORLD_CAPITALS.map(([code]) => code)).size).toBe(WORLD_CAPITALS.length);
    expect(WORLD_CAPITALS.find(([code]) => code === 'IND')?.[1]).toBe('New Delhi');
    expect(WORLD_CAPITALS.find(([code]) => code === 'KAZ')?.[1]).toBe('Astana');
  });

  it('wonders, historic places, mountains and volcanoes lie in their countries; every historic place has its year', () => {
    checkPlaces('world', [...WORLD_WONDERS, ...WORLD_HISTORY], worldShape, 25);
    checkPlaces('nature', [...WORLD_MOUNTAINS, ...WORLD_VOLCANOES], worldShape, 25);
    for (const place of [...WORLD_HISTORY, ...INDIA_HISTORY]) expect(place.year, place.id).toMatch(/\d{3,4}/);
    expect(WORLD_WONDERS.filter(place => place.note.startsWith('New 7 Wonders'))).toHaveLength(7);
  });

  it('India: capitals, cities, peaks, lakes, monuments and historic places lie in their state', () => {
    for (const [code, name, , latitude, longitude] of INDIA_CAPITALS) expect(kmTo('india', indiaShape(code), longitude, latitude), `${name} in ${code}`).toBeLessThanOrEqual(15);
    for (const [code, name, latitude, longitude] of INDIA_CITIES) expect(kmTo('india', indiaShape(code), longitude, latitude), `${name} in ${code}`).toBeLessThanOrEqual(15);
    checkPlaces('india', [...INDIA_PEAKS, ...INDIA_LAKES, ...INDIA_MONUMENTS, ...INDIA_HISTORY], indiaShape, 15);
    expect(INDIA_CAPITALS.find(([code]) => code === 'AP')?.[1]).toBe('Amaravati');
    expect(INDIA_CAPITALS.filter(([code]) => code === 'JK').map(([, name, note]) => `${name} ${note}`)).toEqual(['Srinagar Summer capital', 'Jammu Winter capital']);
  });

  it('every river, sea and range in the map files has a name, and every name has a shape', () => {
    expect(Object.keys(worldNature.rivers).sort()).toEqual(Object.keys(WORLD_RIVER_NAMES).sort());
    expect(Object.keys(worldNature.waters).sort()).toEqual(Object.keys(WORLD_WATER_NAMES).sort());
    expect(Object.keys(indiaMap.rivers).sort()).toEqual(Object.keys(INDIA_RIVER_NAMES).sort());
    expect(Object.keys(indiaMap.waters).sort()).toEqual(Object.keys(INDIA_WATER_NAMES).sort());
    expect(Object.keys(indiaMap.ranges).sort()).toEqual(Object.keys(INDIA_RANGE_NAMES).sort());
    for (const name of ['Ganga', 'Brahmaputra', 'Indian Ocean', 'Bay of Bengal']) expect(shapeNamed('nature', name), name).toBeGreaterThanOrEqual(0);
  });

  it('every prompt is registered with the wasm and every category has prompts', () => {
    for (const tab of ['world', 'india', 'nature'] as TabId[]) {
      const { engine, model } = tabs[tab];
      expect(engine.prompt_count()).toBe(model.prompts.length);
      CATEGORIES[tab].forEach((category, index) => expect(model.prompts.filter(prompt => prompt.category === index).length, `${tab} ${category.id}`).toBeGreaterThanOrEqual(4));
    }
  });
});

describe('Map Tap rounds', () => {
  const round = (tab: TabId, seed: number, regions: number, category: string, hard: boolean) => {
    const { engine, model } = tabs[tab];
    const length = engine.start(seed, regions, categoryMask(tab, category), hard, 10);
    return Array.from({ length }, (_, slot) => model.prompts[engine.round_prompt(slot)]);
  };

  it('a round has 10 different places from the chosen region, category and difficulty', () => {
    for (let seed = 1; seed < 30; seed++) {
      const prompts = round('world', seed, Region.asia, 'capitals', false);
      expect(prompts).toHaveLength(10);
      expect(new Set(prompts.map(prompt => prompt.key)).size).toBe(10);
      for (const prompt of prompts) { expect(prompt.categoryId).toBe('capitals'); expect(prompt.tier).toBe(1); expect(prompt.groups & Region.asia).toBeTruthy(); }
    }
    // Hard asks hard places too; Mixed asks several categories
    const hardTiers = new Set(Array.from({ length: 20 }, (_, seed) => round('world', seed + 1, ALL_REGIONS, 'countries', true)).flat().map(prompt => prompt.tier));
    expect(hardTiers).toEqual(new Set([1, 2]));
    const mixed = new Set(Array.from({ length: 5 }, (_, seed) => round('india', seed + 1, 1, MIXED, false)).flat().map(prompt => prompt.categoryId));
    expect(mixed.size).toBeGreaterThanOrEqual(6);
    // Oceania easy has few easy countries: the round is topped up with hard ones, never repeated
    const oceania = round('world', 3, Region.oceania, 'countries', false);
    expect(oceania).toHaveLength(10);
    expect(oceania.filter(prompt => prompt.tier === 1).length).toBe(Object.values(QUIZ_COUNTRIES).filter(([, regions, tier]) => regions & Region.oceania && tier === 1).length);
  });

  it('Mixed includes everything (history too); Geography is every category except History; History is its own mode', () => {
    const idsIn = (tab: TabId, category: string, hard = true) => new Set(Array.from({ length: 80 }, (_, seed) => round(tab, seed + 1, tab === 'world' ? ALL_REGIONS : 1, category, hard)).flat().map(prompt => prompt.categoryId));
    expect(idsIn('world', MIXED)).toEqual(new Set(['countries', 'capitals', 'cities', 'wonders', 'history']));
    expect(idsIn('india', MIXED)).toEqual(new Set(CATEGORIES.india.map(category => category.id)));
    expect(idsIn('world', GEOGRAPHY)).toEqual(new Set(['countries', 'capitals', 'cities', 'wonders']));
    expect(idsIn('india', GEOGRAPHY)).toEqual(new Set(['states', 'capitals', 'cities', 'mountains', 'rivers', 'waters', 'monuments']));
    expect(categoryMask('world', MIXED)).toBe(0b11111);
    expect(categoryMask('world', GEOGRAPHY)).toBe(0b01111);
    expect(categoryMask('india', GEOGRAPHY) & categoryMask('india', 'history')).toBe(0);
    expect(categoryMask('india', GEOGRAPHY) | categoryMask('india', 'history')).toBe(categoryMask('india', MIXED));
    // Nature is unchanged: no Geography mode, Mixed is every category
    expect(hasGeographyMode('nature')).toBe(false);
    expect(idsIn('nature', MIXED)).toEqual(new Set(CATEGORIES.nature.map(category => category.id)));
    for (const tab of ['world', 'india'] as TabId[]) for (const seed of [1, 2, 3]) {
      const events = round(tab, seed, tab === 'world' ? ALL_REGIONS : 1, 'history', false);
      expect(events).toHaveLength(10);
      for (const event of events) { expect(event.categoryId).toBe('history'); expect(event.subtitle).toMatch(/\d{3,4}/); }
    }
  });

  it('a fresh load opens on Geography (World and India) and never on History', () => {
    for (const fresh of [undefined, null, {}, 'junk', { tab: 'mars' }, { category: 'nope' }]) {
      const settings = parseSettings(fresh);
      expect(settings).toEqual({ tab: 'world', category: GEOGRAPHY, region: 'world', hard: false });
      for (let seed = 1; seed <= 40; seed++) for (const prompt of round(settings.tab, seed, ALL_REGIONS, settings.category, settings.hard)) expect(prompt.categoryId).not.toBe('history');
    }
    expect(defaultCategory('world')).toBe(GEOGRAPHY);
    expect(defaultCategory('india')).toBe(GEOGRAPHY);
    expect(defaultCategory('nature')).toBe(MIXED);
    expect(parseSettings({ tab: 'india' }).category).toBe(GEOGRAPHY);
    expect(parseSettings({ tab: 'nature' }).category).toBe(MIXED);
    expect(parseSettings({ tab: 'nature', category: GEOGRAPHY }).category).toBe(MIXED);
    // saved choices survive, including Mixed and History
    expect(parseSettings({ tab: 'india', category: 'history', region: 'asia', hard: true })).toEqual({ tab: 'india', category: 'history', region: 'asia', hard: true });
    expect(parseSettings({ tab: 'world', category: MIXED }).category).toBe(MIXED);
    expect(parseSettings({ tab: 'world', category: 'wonders' }).category).toBe('wonders');
  });

  it('all 36 states and UTs can come up, and a capital never shares a round with its own state', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 80; seed++) for (const prompt of round('india', seed, 1, 'states', true)) seen.add(prompt.title);
    expect(seen.size).toBe(36);
    for (let seed = 1; seed < 40; seed++) {
      const prompts = round('india', seed, 1, MIXED, true);
      const landKeys = prompts.filter(prompt => prompt.kind === 'land').map(prompt => prompt.key);
      expect(new Set(landKeys).size).toBe(landKeys.length);
    }
  });

  it('nature prompts: a tap on the place is right, a tap a little off still earns partial points', () => {
    const { engine, model } = tabs.nature;
    const everest = model.prompts.find(prompt => prompt.title === 'Mount Everest')!;
    for (let seed = 1; seed < 400; seed++) {
      engine.start(seed, ALL_REGIONS, categoryMask('nature', 'mountains'), false, 10);
      if (Array.from({ length: 10 }, (_, slot) => engine.round_prompt(slot))[0] === everest.index) break;
    }
    if (engine.current() === everest.index) {
      const [x, y] = everest.point!;
      expect(engine.answer(x, y, 1, 1)).toBeGreaterThanOrEqual(150);
    }
    // a river tapped 300 km away: a near miss
    engine.start(5, ALL_REGIONS, categoryMask('nature', 'rivers'), true, 10);
    const river = model.prompts[engine.current()];
    const [rx, ry] = model.shapes[river.shape].lines![0];
    const [longitude, latitude] = engine.unproject(rx, ry);
    const [farX, farY] = engine.project(longitude, Math.max(-50, Math.min(80, latitude + (latitude > 0 ? -2.7 : 2.7))));
    const points = engine.answer(farX, farY, 1, 0.5);
    expect(engine.answer_correct(0)).toBe(false);
    expect(points).toBeGreaterThan(0);
    expect(points).toBeLessThan(Scoring.partialPoints);
  });

  it('a round in progress saves and restores; a save for other data is refused', () => {
    const { engine, model } = tabs.india;
    engine.start(42, 1, categoryMask('india', 'states'), false, 10);
    const first = model.prompts[engine.current()];
    const [x, y] = insidePoint(engine, model, first.shape);
    engine.answer(x, y, 2, 1);
    const bytes = engine.save();
    const saved = parseMapTapSave({ tab: 'india', category: 'states', region: 'world', hard: false, promptCount: engine.prompt_count(), bytes: Array.from(bytes) });
    expect(saved).not.toBeNull();
    const fresh = new MapTap(true);
    buildTabModel('india', { india: indiaMap }, fresh);
    expect(fresh.restore(Uint8Array.from(saved!.bytes))).toBe(true);
    expect([fresh.answered(), fresh.score(), fresh.current()]).toEqual([1, engine.score(), engine.current()]);
    const world = new MapTap(false);
    buildTabModel('world', { world: worldMap }, world);
    expect(world.restore(bytes)).toBe(false);
    expect(parseMapTapSave({ ...saved, tab: 'moon' })).toBeNull();
    expect(parseMapTapSave({ ...saved, bytes: [1, 2, 3] })).toBeNull();
    expect(parseMapTapSave({ ...saved, hard: 'yes' })).toBeNull();
    expect(parseBestScores({ 'world|mixed|world|easy': 900, bad: -1, worse: 'x' })).toEqual({ 'world|mixed|world|easy': 900 });
    expect(bestScoreKey('india', 'states', 'asia', true)).toBe('india|states|all|hard');
  });
});

describe('Map Tap viewport', () => {
  const limits = { mapWidth: 40000, mapHeight: 17508, viewWidth: 400, viewHeight: 700, maxZoom: 40 };
  it('fits, zooms around the pointer, pans and keeps the map on screen', () => {
    const fit = fitView(limits);
    expect(fit.scale).toBeCloseTo(0.01);
    expect(fit.left).toBe(0);
    expect(fit.top).toBeLessThan(0); // centred vertically
    const zoomed = zoomAt(fit, 4, 100, 350, limits);
    expect(toMap(zoomed, 100, 350)[0]).toBeCloseTo(toMap(fit, 100, 350)[0]);
    expect(zoomed.scale).toBeCloseTo(0.04);
    expect(zoomAt(zoomed, 1e6, 0, 0, limits).scale).toBeCloseTo(0.4); // max zoom
    expect(zoomAt(zoomed, 1e-6, 0, 0, limits).scale).toBeCloseTo(0.01); // min = fit
    const panned = panBy(zoomed, -1e6, 0, limits);
    expect(panned.left + 400 / panned.scale).toBeCloseTo(40000); // stops at the right edge
    const [sx, sy] = toScreen(zoomed, ...toMap(zoomed, 123, 456));
    expect([Math.round(sx), Math.round(sy)]).toEqual([123, 456]);
    const box = viewOfBox([20000, 5000, 24000, 9000], limits, 0);
    expect(box.scale).toBeCloseTo(0.1);
    const visible = ensureVisible(clampView({ scale: 0.1, left: 0, top: 0 }, limits), 30000, 8000, limits);
    const [vx, vy] = toScreen(visible, 30000, 8000);
    expect(vx).toBeCloseTo(200); expect(vy).toBeCloseTo(350);
  });
});
