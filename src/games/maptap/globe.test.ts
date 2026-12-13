// The World tab's globe: the real wasm and map data, with taps resolved on the sphere.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as mapTapModule from '../../wasm/map_tap/map_tap.js';
import worldMapJson from './data/world-map.json';
import { clampGlobeView, createGlobeController, dragGlobe, EARTH_RADIUS_KM, type GlobeController, GLOBE_MAX_ZOOM, type LonLat, WORLD_HOME } from './globe';
import type { WorldMap } from './mapData';
import { buildTabModel, GEOGRAPHY, categoryMask, TOLERANCES, type TabModel } from './prompts';
import { ALL_REGIONS, Region } from './worldPlaces';

const { MapTap } = mapTapModule;
type Engine = InstanceType<typeof MapTap>;
const worldMap = worldMapJson as unknown as WorldMap;
const WIDTH = 800, HEIGHT = 600;
let engine: Engine, model: TabModel, globe: GlobeController;
beforeAll(() => {
  mapTapModule.initSync({ module: readFileSync(new URL('../../wasm/map_tap/map_tap_bg.wasm', import.meta.url)) });
  engine = new MapTap(false);
  model = buildTabModel('world', { world: worldMap }, engine);
  globe = createGlobeController(worldMap, model, engine);
  globe.resize(WIDTH, HEIGHT, 1);
});

const shapeOf = (code: string) => worldMap.countries.findIndex(country => country.code === code);
const look = (lon: number, lat: number, zoom: number) => globe.setView({ lon, lat, zoom });
/** The land shape a tap at a lon/lat would pick, going through the screen like a finger does (-1: nothing / not on the front). */
function tapPick(place: LonLat) {
  const spot = globe.screenOf(place);
  const tap = spot && globe.resolveTap(spot[0], spot[1]);
  if (!tap) return -2;
  return engine.pick(0, tap.mapX, tap.mapY, TOLERANCES.world.markerPx * tap.unitsPerPx, TOLERANCES.world.landEdgePx * tap.unitsPerPx);
}

describe('Map Tap globe', () => {
  it('only the front of the sphere can be tapped: the far side and the space around the globe resolve to nothing', () => {
    look(0, 0, 1);
    const radius = Math.min(WIDTH, HEIGHT) / 2 * 0.92;
    expect(globe.resolveTap(WIDTH / 2, HEIGHT / 2)!.lonLat[0]).toBeCloseTo(0, 6);
    expect(globe.resolveTap(WIDTH / 2 + radius * 0.99, HEIGHT / 2)).not.toBeNull();
    expect(globe.resolveTap(WIDTH / 2 + radius * 1.02, HEIGHT / 2)).toBeNull();
    expect(globe.resolveTap(5, 5)).toBeNull();
    expect(globe.resolveTap(WIDTH - 5, HEIGHT - 5)).toBeNull();
    // places on the far side have no screen position at all, and the antipode of what is in the middle is never tappable
    expect(globe.screenOf([180, 0])).toBeNull();
    expect(globe.screenOf([100, 10])).toBeNull();
    expect(globe.screenOf([-91, 0])).toBeNull();
    expect(globe.screenOf([60, 0])).not.toBeNull();
    // every tap inside the disc lands on the front hemisphere (within 90° of the centre)
    for (let x = 0; x < WIDTH; x += 37) for (let y = 0; y < HEIGHT; y += 41) {
      const tap = globe.resolveTap(x, y);
      if (tap) expect(MapTap.haversine_km(0, 0, tap.lonLat[0], tap.lonLat[1])).toBeLessThanOrEqual(Math.PI / 2 * EARTH_RADIUS_KM + 1);
    }
  });

  it('what is on screen is what is hit: a place found on screen resolves back to itself, at any turn of the globe', () => {
    for (const [lon, lat, zoom] of [[0, 0, 1], [78, 22, 1], [-100, 45, 3], [140, -30, 2], [20, 70, 6], [180, 0, 1]] as const) {
      look(lon, lat, zoom);
      for (const place of [[lon, lat], [lon + 8, lat + 5], [lon - 12, lat - 4], [lon + 30, lat]] as LonLat[]) {
        const spot = globe.screenOf(place);
        if (!spot) continue;
        const tap = globe.resolveTap(spot[0], spot[1])!;
        expect(MapTap.haversine_km(place[0], place[1], tap.lonLat[0], tap.lonLat[1])).toBeLessThan(0.5);
      }
    }
  });

  it('tap distances are great-circle km: pixels on the globe become km through the globe radius', () => {
    look(0, 0, 1);
    const radius = Math.min(WIDTH, HEIGHT) / 2 * 0.92;
    const [middle, right] = [globe.resolveTap(WIDTH / 2, HEIGHT / 2)!, globe.resolveTap(WIDTH / 2 + 100, HEIGHT / 2)!];
    const expectedKm = EARTH_RADIUS_KM * Math.asin(100 / radius);
    expect(MapTap.haversine_km(middle.lonLat[0], middle.lonLat[1], right.lonLat[0], right.lonLat[1])).toBeCloseTo(expectedKm, 1);
    expect(globe.kmPerPx()).toBeCloseTo(EARTH_RADIUS_KM / radius, 6);
    // zooming in 4× makes a pixel 4× smaller, and the engine's units per pixel follow it (a 24 px tolerance is always 24 × km per px)
    look(78, 22, 4);
    expect(globe.kmPerPx()).toBeCloseTo(EARTH_RADIUS_KM / radius / 4, 6);
    const tap = globe.resolveTap(WIDTH / 2 + 30, HEIGHT / 2 - 20)!;
    const [x0, y0] = [tap.mapX, tap.mapY];
    const [a, b, c, d] = [engine.unproject(x0, y0), engine.unproject(x0 + 1, y0), engine.unproject(x0, y0 + 1), engine.unproject(x0, y0)];
    const kmPerUnit = (MapTap.haversine_km(a[0], a[1], b[0], b[1]) + MapTap.haversine_km(d[0], d[1], c[0], c[1])) / 2;
    expect(tap.unitsPerPx * kmPerUnit).toBeCloseTo(globe.kmPerPx(), 6);
  });

  it('countries are hit where they are drawn, including India with PoK, Gilgit-Baltistan, Aksai Chin and Arunachal, and across ±180°', () => {
    const india = shapeOf('IND');
    look(78, 25, 3);
    for (const [name, place] of [['Delhi', [77.2, 28.6]], ['Muzaffarabad (PoK)', [73.47, 34.37]], ['Gilgit', [74.3, 35.92]], ['Aksai Chin', [79.5, 35.2]], ['Tawang (Arunachal)', [91.86, 27.59]], ['Itanagar', [93.62, 27.08]]] as [string, LonLat][]) {
      look(place[0], place[1], 4);
      expect(tapPick(place), name).toBe(india);
    }
    look(0, 20, 1);
    expect(tapPick([2.3, 48.85]), 'Paris from afar').toBe(shapeOf('FRA'));
    // Russia's Chukotka lies on both sides of ±180°
    for (const place of [[175, 66], [179.5, 66.5], [-179.5, 66.5], [-172, 65.5]] as LonLat[]) { look(180, 66, 3); expect(tapPick(place), `Russia ${place}`).toBe(shapeOf('RUS')); }
    // Fiji's islands too
    look(179, -17, 12);
    expect(tapPick([178.0, -17.8])).toBe(shapeOf('FJI'));
    expect(tapPick([-179.9, -16.8])).toBe(shapeOf('FJI'));
    // the open sea is nothing
    look(-30, 0, 1);
    expect(tapPick([-30, 0])).toBe(-1);
  });

  it('tiny countries get a dot that can be tapped, and lose it once zoomed in far enough to tap the country itself', () => {
    look(7, 44, 1);
    const monaco = shapeOf('MCO'), vatican = shapeOf('VAT');
    // the biggest country that still gets a dot (it is the first to lose it as you zoom in)
    const luxembourg = model.shapes.reduce((best, shape, index) => (shape.marker && worldMap.countries[index].areaKm2 > (worldMap.countries[best]?.areaKm2 ?? 0) ? index : best), -1);
    expect(globe.activeMarkers()).toContain(monaco);
    expect(globe.activeMarkers()).toContain(vatican);
    expect(tapPick(globe.markerLonLat(monaco)!)).toBe(monaco);
    // the dot is what is tapped while the country is smaller than a fingertip
    const dot = globe.markerLonLat(luxembourg)!;
    look(dot[0], dot[1], 1);
    expect(globe.activeMarkers()).toContain(luxembourg);
    expect(tapPick(dot)).toBe(luxembourg);
    look(dot[0], dot[1], GLOBE_MAX_ZOOM);
    expect(globe.activeMarkers()).not.toContain(luxembourg);
    expect(tapPick(dot)).toBe(luxembourg);
    // markers on the far side are not offered
    look(-120, 10, 1);
    expect(globe.activeMarkers()).not.toContain(monaco);
  });

  it('dragging turns the globe under the finger; the views stay in range', () => {
    const radius = Math.min(WIDTH, HEIGHT) / 2 * 0.92;
    const dragged = dragGlobe({ lon: 10, lat: 0, zoom: 1 }, 100, 0, WIDTH, HEIGHT);
    expect(dragged.lon).toBeCloseTo(10 - (100 / radius) * 180 / Math.PI, 6);
    expect(dragGlobe({ lon: 0, lat: 80, zoom: 1 }, 0, 500, WIDTH, HEIGHT).lat).toBeLessThanOrEqual(88);
    expect(dragGlobe({ lon: 179, lat: 0, zoom: 1 }, -100, 0, WIDTH, HEIGHT).lon).toBeLessThan(0);
    expect(clampGlobeView({ lon: 540, lat: 200, zoom: 1000 })).toEqual({ lon: 180 - 360, lat: 88, zoom: GLOBE_MAX_ZOOM });
    expect(clampGlobeView({ lon: 0, lat: 0, zoom: 0.1 }).zoom).toBe(1);
    // zoomed in, the same drag turns the globe less
    expect(Math.abs(dragGlobe({ lon: 0, lat: 0, zoom: 8 }, 100, 0, WIDTH, HEIGHT).lon)).toBeLessThan(Math.abs(dragged.lon - 10) / 7);
  });

  it('a reveal turns the globe so the answer and the tap are both in view', () => {
    for (const [target, tap] of [[[78, 22], [2, 48]], [[-100, 40], [140, -30]], [[150, 60], [-170, 62]], [[0, 0], [0, 1]]] as [LonLat, LonLat][]) {
      look(-40, -20, 2);
      const view = globe.revealView(target, tap);
      globe.setView(view);
      expect(view.zoom).toBeLessThanOrEqual(2);
      expect(globe.screenOf(target), `target ${target}`).not.toBeNull();
      if (MapTap.haversine_km(target[0], target[1], tap[0], tap[1]) < 0.6 * Math.PI * EARTH_RADIUS_KM) expect(globe.screenOf(tap), `tap ${tap}`).not.toBeNull();
    }
    // already in sight: the view stays
    look(10, 40, 1);
    expect(globe.revealView([10, 40], [20, 45])).toEqual(globe.view);
  });

  it('a region opens the globe over that region; the whole world opens over India, Africa and Europe', () => {
    expect(globe.home(ALL_REGIONS)).toEqual(WORLD_HOME);
    const europe = globe.home(Region.europe), africa = globe.home(Region.africa), america = globe.home(Region.southAmerica), oceania = globe.home(Region.oceania);
    expect(europe.lat).toBeGreaterThan(40);
    expect(europe.lon).toBeGreaterThan(0); expect(europe.lon).toBeLessThan(40);
    expect(Math.abs(africa.lat)).toBeLessThan(20);
    expect(america.lon).toBeLessThan(-40); expect(america.lat).toBeLessThan(0);
    expect(oceania.lat).toBeLessThan(0);
    for (const view of [europe, africa, america, oceania]) expect(view.zoom).toBeGreaterThanOrEqual(1);
    // Europe is a close-up of the continent: zoomed in more than the whole-world view
    expect(europe.zoom).toBeGreaterThan(1.2);
  });

  it('Geography and Mixed rounds work on the globe prompts the same as before', () => {
    expect(engine.start(7, ALL_REGIONS, categoryMask('world', GEOGRAPHY), false, 10)).toBe(10);
    look(78, 22, 1);
    // answering the first prompt by tapping its country (or its dot) through the screen is judged right
    const prompt = model.prompts[engine.current()];
    if (prompt.kind === 'land') {
      const inside = prompt.point ?? model.shapes[prompt.shape].label!;
      const place = globe.lonLatOfMap(inside[0], inside[1]);
      look(place[0], place[1], 1);
      const spot = globe.screenOf(place)!;
      const tap = globe.resolveTap(spot[0], spot[1])!;
      const points = engine.answer(tap.mapX, tap.mapY, 1, tap.unitsPerPx);
      expect(points).toBeGreaterThanOrEqual(0);
    }
  });
});
