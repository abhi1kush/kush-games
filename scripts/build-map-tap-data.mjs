// Builds the Map Tap maps in src/games/maptap/data/ from public map data:
//   world-map.json    countries (World tab, and the faint borders of the Nature tab)
//   world-nature.json oceans and seas, rivers and the mountain/desert shading of the Nature tab
//   india-map.json    states and union territories, neighbouring countries, and the India tab's rivers, seas, lakes and ranges
//
// Sources (downloaded when no directory is given):
//   Natural Earth 1:10m (public domain, https://www.naturalearthdata.com/about/terms-of-use/):
//     ne_10m_admin_0_countries_ind (Admin 0 countries, India point of view: Jammu & Kashmir and Ladakh including
//     Gilgit-Baltistan, PoK and Aksai Chin, and all of Arunachal Pradesh, are drawn as part of India),
//     ne_10m_geography_marine_polys, ne_10m_rivers_lake_centerlines, ne_10m_geography_regions_polys, ne_10m_lakes
//   DataMeet India community, States/Admin2 (36 states and union territories, Government of India boundaries),
//     https://github.com/datameet/maps, CC BY 4.0
// Shapes are simplified with mapshaper, projected (Natural Earth projection for the world, an equirectangular projection
// for India), rounded to integer map units and delta-encoded. Natural Earth cuts shapes at ±180°, so nothing wraps
// around the world map; those cut edges are listed per ring ("seams") so no border is drawn along them.
//
// Usage: node scripts/build-map-tap-data.mjs [sourceDirectory]
//   sourceDirectory holds the .geojson files above plus datameet-states.geojson (States/Admin2 converted to GeoJSON).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const MAPSHAPER = 'mapshaper@0.6.121';
const NATURAL_EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const DATAMEET = 'https://raw.githubusercontent.com/datameet/maps/master/States/';
const OUTPUT_DIRECTORY = 'src/games/maptap/data';

const workDirectory = mkdtempSync(join(tmpdir(), 'map-tap-'));
const sourceDirectory = process.argv[2] ?? workDirectory;
const sourcePath = name => join(sourceDirectory, name);
const mapshaper = (...commandArguments) => execFileSync('npx', ['--yes', MAPSHAPER, ...commandArguments], { stdio: ['ignore', 'ignore', 'inherit'] });
function ensureSource(fileName) {
  if (existsSync(sourcePath(fileName))) return;
  if (fileName === 'datameet-states.geojson') {
    for (const extension of ['shp', 'shx', 'dbf', 'prj']) execFileSync('curl', ['-sSL', '-o', sourcePath(`Admin2.${extension}`), `${DATAMEET}Admin2.${extension}`]);
    mapshaper(sourcePath('Admin2.shp'), '-proj', 'wgs84', '-o', sourcePath(fileName), 'format=geojson');
    return;
  }
  execFileSync('curl', ['-sSL', '-o', sourcePath(fileName), `${NATURAL_EARTH}${fileName}`]);
}
const COUNTRIES = 'ne_10m_admin_0_countries_ind.geojson';
const MARINE = 'ne_10m_geography_marine_polys.geojson';
const RIVERS = 'ne_10m_rivers_lake_centerlines.geojson';
const REGIONS = 'ne_10m_geography_regions_polys.geojson';
const LAKES = 'ne_10m_lakes.geojson';
const STATES = 'datameet-states.geojson';
for (const fileName of [COUNTRIES, MARINE, RIVERS, REGIONS, LAKES, STATES]) ensureSource(fileName);
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const polygonsOf = geometry => (!geometry ? [] : geometry.type === 'MultiPolygon' ? geometry.coordinates : geometry.type === 'Polygon' ? [geometry.coordinates] : []);
const linesOf = geometry => (!geometry ? [] : geometry.type === 'MultiLineString' ? geometry.coordinates : geometry.type === 'LineString' ? [geometry.coordinates] : []);

/** Run mapshaper on a GeoJSON object (or a file) and read the result back. */
let stepCounter = 0;
function shape(input, commands) {
  let inputPath = input;
  if (typeof input !== 'string') { inputPath = join(workDirectory, `in-${++stepCounter}.geojson`); writeFileSync(inputPath, JSON.stringify(input)); }
  const outputPath = join(workDirectory, `out-${++stepCounter}.geojson`);
  mapshaper(inputPath, ...commands, '-o', outputPath, 'format=geojson', 'geojson-type=FeatureCollection', 'precision=0.0001');
  return readJson(outputPath);
}

// ---------- Projections ----------
/** Natural Earth projection (Šavrič, Patterson & Jenny 2015), the same formula as d3.geoNaturalEarth1. */
function naturalEarthRaw(longitude, latitude) {
  const lambda = (longitude * Math.PI) / 180, phi = (latitude * Math.PI) / 180;
  const phi2 = phi * phi, phi4 = phi2 * phi2;
  return [
    lambda * (0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4))),
    phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4))),
  ];
}
function worldProjection() {
  const width = 40000, northLimit = 84, southLimit = -58;
  const scale = width / (2 * naturalEarthRaw(180, 0)[0]);
  const topY = naturalEarthRaw(0, northLimit)[1];
  const height = Math.round((topY - naturalEarthRaw(0, southLimit)[1]) * scale);
  return {
    description: { kind: 'natural-earth', width, height, scale, topY, northLimit, southLimit },
    project(longitude, latitude) {
      const [x, y] = naturalEarthRaw(longitude, Math.max(southLimit, Math.min(northLimit, latitude)));
      return [Math.round(x * scale + width / 2), Math.round((topY - y) * scale)];
    },
  };
}
/** India: an equirectangular projection with its standard parallel through the middle of India (x stretched by cos 22°). */
function indiaProjection() {
  const west = 66, east = 99.5, north = 38, south = 5.5, standardParallel = 22;
  const width = 20000;
  const xFactor = Math.cos((standardParallel * Math.PI) / 180);
  const scale = width / ((east - west) * xFactor);
  const height = Math.round((north - south) * scale);
  return {
    description: { kind: 'equirectangular', width, height, scale, west, north, south, east, standardParallel },
    bbox: [west, south, east, north],
    project(longitude, latitude) { return [Math.round((longitude - west) * xFactor * scale), Math.round((north - latitude) * scale)]; },
  };
}

// ---------- Encoding ----------
const isOnSeam = longitude => Math.abs(Math.abs(longitude) - 180) < 1e-6;
const EARTH_RADIUS_KM = 6371.0088;
function ringAreaKm2(ring) {
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index++) {
    const [lon1, lat1] = ring[index], [lon2, lat2] = ring[index + 1];
    sum += ((lon2 - lon1) * Math.PI / 180) * (2 + Math.sin(lat1 * Math.PI / 180) + Math.sin(lat2 * Math.PI / 180));
  }
  return Math.abs((sum * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2);
}
const polygonAreaKm2 = polygon => ringAreaKm2(polygon[0]) - polygon.slice(1).reduce((total, hole) => total + ringAreaKm2(hole), 0);
/** Projects polygons into delta-encoded rings: [x0, y0, dx1, dy1, …] with the ±180° seam segments listed separately. */
function encodePolygons(polygons, project, { minIslandKm2 = 0, bigAreaKm2 = Infinity } = {}) {
  const areas = polygons.map(polygonAreaKm2);
  const totalArea = areas.reduce((total, area) => total + area, 0);
  const biggest = Math.max(0, ...areas);
  const rings = [], seams = [];
  polygons.forEach((polygon, polygonIndex) => {
    if (totalArea > bigAreaKm2 && areas[polygonIndex] < minIslandKm2 && areas[polygonIndex] < biggest) return;
    for (const ring of polygon) {
      const points = [], seamFlags = [];
      for (let index = 0; index < ring.length - 1; index++) {
        const [x, y] = project(ring[index][0], ring[index][1]);
        const previous = points[points.length - 1];
        if (previous && previous[0] === x && previous[1] === y) continue;
        points.push([x, y]);
        seamFlags.push(isOnSeam(ring[index][0]));
      }
      while (points.length > 1 && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1]) { points.pop(); seamFlags.pop(); }
      if (points.length < 3) continue;
      for (let index = 0; index < points.length; index++) if (seamFlags[index] && seamFlags[(index + 1) % points.length]) seams.push([rings.length, index]);
      rings.push(deltaEncode(points));
    }
  });
  return { rings, seams, areaKm2: Math.round(totalArea) };
}
function deltaEncode(points) {
  const encoded = [points[0][0], points[0][1]];
  for (let index = 1; index < points.length; index++) encoded.push(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1]);
  return encoded;
}
function encodeLines(lines, project) {
  const encoded = [];
  for (const line of lines) {
    const points = [];
    for (const [longitude, latitude] of line) {
      const point = project(longitude, latitude);
      const previous = points[points.length - 1];
      if (!previous || previous[0] !== point[0] || previous[1] !== point[1]) points.push(point);
    }
    if (points.length >= 2) encoded.push(deltaEncode(points));
  }
  return encoded;
}

// ---------- Islets that simplification drops ----------
/** mapshaper keeps shared borders consistent, but lets tiny islands collapse (the Maldives would keep 1 island). Put
 *  them back from the source, simplified on their own (they share no border, so no gaps can open). */
const boundsOf = ring => ring.reduce((bounds, [longitude, latitude]) => [Math.min(bounds[0], longitude), Math.min(bounds[1], latitude),
  Math.max(bounds[2], longitude), Math.max(bounds[3], latitude)], [Infinity, Infinity, -Infinity, -Infinity]);
const boundsOverlap = (first, second) => first[0] <= second[2] && second[0] <= first[2] && first[1] <= second[3] && second[1] <= first[3];
function simplifyIslet(ring, toleranceDegrees) {
  const points = ring.slice(0, -1);
  if (points.length <= 4) return ring;
  const keep = new Array(points.length).fill(false);
  keep[0] = true;
  let farthest = 0, farthestDistance = -1;
  for (let index = 1; index < points.length; index++) {
    const distance = Math.hypot(points[index][0] - points[0][0], points[index][1] - points[0][1]);
    if (distance > farthestDistance) { farthestDistance = distance; farthest = index; }
  }
  keep[farthest] = true;
  const stack = [[0, farthest], [farthest, points.length]];
  while (stack.length) {
    const [start, end] = stack.pop();
    const [ax, ay] = points[start], [bx, by] = points[end % points.length];
    let worst = -1, worstDistance = 0;
    for (let index = start + 1; index < end; index++) {
      const [px, py] = points[index];
      const distance = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / (Math.hypot(bx - ax, by - ay) || 1e-12);
      if (distance > worstDistance) { worstDistance = distance; worst = index; }
    }
    if (worst >= 0 && worstDistance > toleranceDegrees) { keep[worst] = true; stack.push([start, worst], [worst, end]); }
  }
  let kept = points.filter((_, index) => keep[index]);
  if (kept.length < 4) kept = [0, 1, 2, 3].map(quarter => points[Math.floor((quarter * points.length) / 4)]);
  return [...kept, kept[0]];
}
function restoreIslets(simplified, source, keyOf) {
  const sourceByKey = new Map(source.features.map(feature => [keyOf(feature), feature]));
  for (const feature of simplified.features) {
    const simplifiedPolygons = polygonsOf(feature.geometry);
    const simplifiedBounds = simplifiedPolygons.map(polygon => boundsOf(polygon[0]));
    const restored = polygonsOf(sourceByKey.get(keyOf(feature))?.geometry)
      .filter(polygon => !simplifiedBounds.some(other => boundsOverlap(boundsOf(polygon[0]), other)))
      .map(polygon => [simplifyIslet(polygon[0], 0.004)]);
    if (restored.length) feature.geometry = { type: 'MultiPolygon', coordinates: [...simplifiedPolygons, ...restored] };
  }
}

// ---------- Nature selections (the facts about each feature live in src/games/maptap/*Places.ts) ----------
/** Rivers by Natural Earth name, limited to a lon/lat box so same-named rivers elsewhere are left out. */
const WORLD_RIVERS = {
  nile: { names: ['Nile', 'Bahr el Jebel', 'El Bahr el Abyad', 'Albert Nile', 'Victoria Nile', 'Rosetta Branch', 'Damietta Branch'], bbox: [24, -4, 36, 32] },
  amazon: { names: ['Amazonas', 'Ucayali'], bbox: [-80, -16, -48, 2] },
  mississippi: { names: ['Mississippi'], bbox: [-100, 28, -88, 48] },
  yangtze: { names: ['Yangtze', 'Chang Jiang', 'Jinsha', 'Tongtian'], bbox: [90, 24, 123, 36] },
  'yellow-river': { names: ['Huang'], bbox: [94, 32, 120, 42] },
  ganga: { names: ['Ganges'], bbox: [77, 21, 91, 31.5] },
  brahmaputra: { names: ['Brahmaputra', 'Dihang', 'Yarlung'], bbox: [82, 22, 96, 31] },
  indus: { names: ['Indus'], bbox: [66, 23, 81, 36] },
  danube: { names: ['Danube', 'Donau'], bbox: [8, 43, 30, 50] },
  rhine: { names: ['Rhine', 'Rhein', 'Rhin', 'Nederrijn', 'Lek', 'Waal'], bbox: [3, 46, 11, 53] },
  thames: { names: ['Thames'], bbox: [-3, 51, 1, 52] },
  seine: { names: ['Seine'], bbox: [0, 47, 5, 50] },
  volga: { names: ['Volga'], bbox: [30, 45, 52, 59] },
  mekong: { names: ['Mekong', 'Lancang'], bbox: [94, 8, 108, 34] },
  congo: { names: ['Congo', 'Lualaba'], bbox: [11, -13, 30, 4] },
  zambezi: { names: ['Zambezi'], bbox: [20, -20, 37, -10] },
  niger: { names: ['Niger'], bbox: [-12, 3, 8, 18] },
  murray: { names: ['Murray'], bbox: [138, -38, 149, -33] },
  tigris: { names: ['Tigris', 'Dicle'], bbox: [38, 30, 49, 39] },
  euphrates: { names: ['Euphrates', 'Firat', 'Al Furat'], bbox: [36, 30, 49, 41] },
  mackenzie: { names: ['Mackenzie'], bbox: [-140, 60, -110, 70] },
  yukon: { names: ['Yukon'], bbox: [-170, 59, -130, 68] },
  colorado: { names: ['Colorado'], bbox: [-120, 30, -100, 42] },
  'rio-grande': { names: ['Rio Grande'], bbox: [-110, 24, -96, 39] },
  orinoco: { names: ['Orinoco'], bbox: [-70, 1, -59, 11] },
  parana: { names: ['Paraná'], bbox: [-62, -35, -45, -13] },
  ob: { names: ['Ob'], bbox: [60, 50, 90, 68] },
  lena: { names: ['Lena'], bbox: [100, 50, 135, 74] },
  yenisey: { names: ['Yenisey'], bbox: [80, 50, 100, 72] },
  amur: { names: ['Amur', 'Heilong Jiang'], bbox: [115, 45, 142, 55] },
  irrawaddy: { names: ['Ayeyarwady'], bbox: [93, 15, 99, 27] },
  elbe: { names: ['Elbe'], bbox: [8, 49, 17, 54] },
  loire: { names: ['Loire'], bbox: [-3, 46, 5, 49] },
  po: { names: ['Po'], bbox: [6, 44, 13, 46] },
  tagus: { names: ['Tajo', 'Tejo'], bbox: [-10, 38, 0, 42] },
  dnieper: { names: ['Dnipro', 'Dnepre'], bbox: [28, 45, 37, 57] },
  orange: { names: ['Orange'], bbox: [15, -31, 30, -27] },
  limpopo: { names: ['Limpopo'], bbox: [25, -26, 35, -21] },
  missouri: { names: ['Missouri'], bbox: [-115, 37, -89, 50] },
  godavari: { names: ['Godävari'], bbox: [72, 15, 83, 21] },
  narmada: { names: ['Narmada'], bbox: [72, 21, 82, 24] },
};
const INDIA_RIVERS = {
  ganga: WORLD_RIVERS.ganga, brahmaputra: WORLD_RIVERS.brahmaputra, indus: WORLD_RIVERS.indus, godavari: WORLD_RIVERS.godavari, narmada: WORLD_RIVERS.narmada,
  yamuna: { names: ['Yamuna'], bbox: [76, 25, 83, 31.5] },
  krishna: { names: ['Krishna'], bbox: [73, 15, 82, 19] },
  tapi: { names: ['Tapi'], bbox: [72, 20, 79, 22.5] },
  kaveri: { names: ['Cauvery'], bbox: [75, 10, 80.5, 13] },
  sutlej: { names: ['Sutlej'], bbox: [70, 29, 82, 32.5] },
  chenab: { names: ['Chenab'], bbox: [70, 28.5, 78, 34] },
  jhelum: { names: ['Jhelum'], bbox: [71.5, 31, 76, 35] },
  beas: { names: ['Beas'], bbox: [74.5, 31, 77.5, 32.5] },
  ravi: { names: ['Ravi'], bbox: [71.5, 30, 77, 33] },
  chambal: { names: ['Chambal'], bbox: [75, 22, 80, 27.5] },
  son: { names: ['Son'], bbox: [80.5, 22.5, 85.5, 26] },
  gandak: { names: ['Gandak'], bbox: [83, 25, 86, 29.5] },
  tungabhadra: { names: ['Tungabhadra'], bbox: [75, 13, 78.5, 16.5] },
};
/** Seas and oceans by Natural Earth marine-polygon name (several names are joined, e.g. the two halves of an ocean). */
const WORLD_WATERS = {
  'pacific-ocean': ['North Pacific Ocean', 'South Pacific Ocean'], 'atlantic-ocean': ['North Atlantic Ocean', 'South Atlantic Ocean'],
  'indian-ocean': ['INDIAN OCEAN'], 'arctic-ocean': ['Arctic Ocean'],
  'mediterranean-sea': ['Mediterranean Sea'], 'caribbean-sea': ['Caribbean Sea'], 'arabian-sea': ['Arabian Sea'], 'bay-of-bengal': ['Bay of Bengal'],
  'south-china-sea': ['South China Sea'], 'red-sea': ['Red Sea'], 'black-sea': ['Black Sea'], 'caspian-sea': ['Caspian Sea'], 'baltic-sea': ['Baltic Sea'],
  'north-sea': ['North Sea'], 'gulf-of-mexico': ['Gulf of Mexico'], 'persian-gulf': ['Persian Gulf'], 'sea-of-japan': ['Sea of Japan'],
  'bering-sea': ['Bering Sea'], 'coral-sea': ['Coral Sea'], 'tasman-sea': ['Tasman Sea'], 'andaman-sea': ['Andaman Sea'], 'hudson-bay': ['Hudson Bay'],
  'gulf-of-aden': ['Gulf of Aden'], 'yellow-sea': ['Yellow Sea'], 'east-china-sea': ['East China Sea'], 'philippine-sea': ['Philippine Sea'],
  'sea-of-okhotsk': ['Sea of Okhotsk'], 'gulf-of-guinea': ['Gulf of Guinea'], 'mozambique-channel': ['Mozambique Channel'], 'barents-sea': ['Barents Sea'],
  'norwegian-sea': ['Norwegian Sea'], 'adriatic-sea': ['Adriatic Sea'], 'aegean-sea': ['Aegean Sea'], 'laccadive-sea': ['Laccadive Sea'],
  'gulf-of-mannar': ['Gulf of Mannar'], 'bay-of-biscay': ['Bay of Biscay'], 'english-channel': ['English Channel'], 'gulf-of-thailand': ['Gulf of Thailand'],
  'gulf-of-oman': ['Gulf of Oman'], 'great-australian-bight': ['Great Australian Bight'], 'arafura-sea': ['Arafura Sea'], 'java-sea': ['Java Sea'],
  'labrador-sea': ['Labrador Sea'], 'beaufort-sea': ['Beaufort Sea'], 'gulf-of-alaska': ['Gulf of Alaska'],
};
const INDIA_WATERS = {
  'arabian-sea': ['Arabian Sea'], 'bay-of-bengal': ['Bay of Bengal'], 'indian-ocean': ['INDIAN OCEAN'], 'gulf-of-mannar': ['Gulf of Mannar'],
  'gulf-of-khambhat': ['Gulf of Khambhät'], 'gulf-of-kutch': ['Gulf of Kutch'], 'andaman-sea': ['Andaman Sea'], 'laccadive-sea': ['Laccadive Sea'],
  'palk-strait': ['Palk Strait'],
};
/** Lakes from ne_10m_lakes, picked by a point inside them (Natural Earth leaves some unnamed). */
const INDIA_LAKES = { 'wular-lake': [74.56, 34.36] };
/** Mountain ranges, plateaus and deserts from ne_10m_geography_regions_polys, by name. */
const INDIA_RANGES = {
  'western-ghats': 'WESTERN GHATS', 'eastern-ghats': 'EASTERN GHATS', aravalli: 'Arvalli Ra.', vindhya: 'Vindhya Range', satpura: 'Satpura Range',
  himalayas: 'HIMALAYAS', karakoram: 'KARAKORAM RA.', 'khasi-hills': 'Khasi Hills', 'thar-desert': 'THAR DESERT', 'deccan-plateau': 'DECCAN PLATEAU',
  'chota-nagpur-plateau': 'Chota Nägpur Plateau',
};

function selectRivers(selection, project, clipBox, intervalMetres) {
  const source = readJson(sourcePath(RIVERS));
  const output = {};
  for (const [key, { names, bbox }] of Object.entries(selection)) {
    const lines = [];
    for (const feature of source.features) {
      if (!names.includes(feature.properties.name)) continue;
      for (const line of linesOf(feature.geometry)) {
        const kept = line.filter(([longitude, latitude]) => longitude >= bbox[0] && longitude <= bbox[2] && latitude >= bbox[1] && latitude <= bbox[3]);
        if (kept.length >= 2) lines.push(kept);
      }
    }
    if (!lines.length) throw new Error(`no river lines for ${key}`);
    const simplified = shape({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } }] },
      [...(clipBox ? ['-clip', `bbox=${clipBox.join(',')}`] : []), '-simplify', `interval=${intervalMetres}`]);
    output[key] = encodeLines(simplified.features.flatMap(feature => linesOf(feature.geometry)), project);
  }
  return output;
}
function selectWaters(selection, project, clipCommands, interval) {
  const source = readJson(sourcePath(MARINE));
  const output = {};
  for (const [key, names] of Object.entries(selection)) {
    const features = source.features.filter(feature => names.includes(feature.properties.name));
    if (features.length !== names.length) throw new Error(`marine polygons missing for ${key}`);
    const simplified = shape({ type: 'FeatureCollection', features }, [...clipCommands, '-dissolve', '-simplify', `interval=${interval}`, 'keep-shapes']);
    const polygons = simplified.features.flatMap(feature => polygonsOf(feature.geometry));
    if (!polygons.length) throw new Error(`no polygons left for ${key}`);
    output[key] = encodePolygons(polygons, project);
  }
  return output;
}
function selectRegions(selection, project, interval) {
  const source = readJson(sourcePath(REGIONS));
  const output = {};
  for (const [key, name] of Object.entries(selection)) {
    const features = source.features.filter(feature => feature.properties.NAME === name);
    if (!features.length) throw new Error(`region ${name} missing`);
    const simplified = shape({ type: 'FeatureCollection', features }, ['-dissolve', '-simplify', `interval=${interval}`, 'keep-shapes']);
    output[key] = encodePolygons(simplified.features.flatMap(feature => polygonsOf(feature.geometry)), project);
  }
  return output;
}
/** Soft relief shading: every mountain range (and desert) polygon in a box, simplified hard. */
function reliefShading(project, clipCommands, interval) {
  const source = readJson(sourcePath(REGIONS));
  const pick = classes => ({ type: 'FeatureCollection', features: source.features.filter(feature => classes.includes(feature.properties.FEATURECLA)) });
  const layer = classes => {
    const simplified = shape(pick(classes), [...clipCommands, '-simplify', `interval=${interval}`]);
    return simplified.features.flatMap(feature => encodePolygons(polygonsOf(feature.geometry), project).rings);
  };
  return { mountains: layer(['Range/mtn']), deserts: layer(['Desert']) };
}
const pointInRing = ([x, y], ring) => {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [x1, y1] = ring[index], [x2, y2] = ring[previous];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
};

function writeOutput(fileName, data) {
  const text = JSON.stringify(data);
  writeFileSync(join(OUTPUT_DIRECTORY, fileName), text);
  console.log(`${fileName}: ${(text.length / 1024).toFixed(0)} KB raw, ${(gzipSync(text, { level: 9 }).length / 1024).toFixed(0)} KB gzipped`);
}
mkdirSync(OUTPUT_DIRECTORY, { recursive: true });

// ---------- World ----------
{
  const projection = worldProjection();
  const source = readJson(sourcePath(COUNTRIES));
  const simplified = shape(sourcePath(COUNTRIES), ['-filter', 'ADM0_A3 != "ATA"', '-simplify', '5%', 'keep-shapes', 'weighted']);
  restoreIslets(simplified, source, feature => feature.properties.ADM0_A3);
  const countries = simplified.features.map(feature => {
    const properties = feature.properties;
    // Countries smaller than a map unit (the Vatican) keep no rings; the game shows them as a dot at their label point.
    const { rings, seams, areaKm2 } = encodePolygons(polygonsOf(feature.geometry), projection.project, { minIslandKm2: 60, bigAreaKm2: 30000 });
    return {
      code: properties.ADM0_A3, name: properties.NAME, sovereign: properties.SOVEREIGNT, type: properties.TYPE, areaKm2,
      label: projection.project(properties.LABEL_X, properties.LABEL_Y),
      labelLonLat: [Math.round(properties.LABEL_X * 1e4) / 1e4, Math.round(properties.LABEL_Y * 1e4) / 1e4],
      rings, ...(seams.length ? { seams } : {}),
    };
  }).sort((first, second) => first.code.localeCompare(second.code));
  writeOutput('world-map.json', {
    source: 'Natural Earth 1:10m Admin 0 – Countries, India point of view (public domain, naturalearthdata.com)',
    projection: projection.description, countries,
  });

  const clip = ['-clip', 'bbox=-180,-58,180,84'];
  writeOutput('world-nature.json', {
    source: 'Natural Earth 1:10m marine polygons, rivers + lake centerlines and geographic regions (public domain, naturalearthdata.com)',
    projection: projection.description,
    waters: selectWaters(WORLD_WATERS, projection.project, clip, 25000),
    rivers: selectRivers(WORLD_RIVERS, projection.project, undefined, 6000),
    relief: reliefShading(projection.project, clip, 30000),
  });
}

// ---------- India ----------
{
  const projection = indiaProjection();
  const clip = ['-clip', `bbox=${projection.bbox.join(',')}`];
  const statesSource = readJson(sourcePath(STATES));
  const simplifiedStates = shape(sourcePath(STATES), ['-simplify', '1.2%', 'keep-shapes', 'weighted']);
  restoreIslets(simplifiedStates, statesSource, feature => feature.properties.ST_NM);
  const labels = shape(sourcePath(STATES), ['-points', 'inner']);
  const labelByName = new Map(labels.features.map(feature => [feature.properties.ST_NM, feature.geometry.coordinates]));
  const states = simplifiedStates.features.map(feature => {
    const name = feature.properties.ST_NM;
    const { rings, areaKm2 } = encodePolygons(polygonsOf(feature.geometry), projection.project, { minIslandKm2: 3, bigAreaKm2: 2000 });
    const [longitude, latitude] = labelByName.get(name);
    return { name, areaKm2, label: projection.project(longitude, latitude), labelLonLat: [Math.round(longitude * 1e4) / 1e4, Math.round(latitude * 1e4) / 1e4], rings };
  }).sort((first, second) => first.name.localeCompare(second.name));

  // Neighbouring countries, faint, for context (India itself comes from the state shapes above).
  const neighbours = shape(sourcePath(COUNTRIES), ['-filter', 'ADM0_A3 != "IND"', ...clip, '-simplify', 'interval=1500', 'keep-shapes']).features
    .map(feature => ({ code: feature.properties.ADM0_A3, name: feature.properties.NAME, ...encodePolygons(polygonsOf(feature.geometry), projection.project, { minIslandKm2: 20, bigAreaKm2: 2000 }) }))
    .filter(country => country.rings.length)
    .map(({ code, name, rings }) => ({ code, name, rings }));

  const lakesSource = readJson(sourcePath(LAKES));
  const lakes = {};
  for (const [key, point] of Object.entries(INDIA_LAKES)) {
    const feature = lakesSource.features.find(candidate => polygonsOf(candidate.geometry).some(polygon => pointInRing(point, polygon[0])));
    if (!feature) throw new Error(`lake ${key} not found`);
    lakes[key] = encodePolygons(polygonsOf(feature.geometry), projection.project);
  }
  writeOutput('india-map.json', {
    source: 'States and union territories: DataMeet India community, States/Admin2 (CC BY 4.0, github.com/datameet/maps). '
      + 'Neighbours, seas, rivers, lakes and ranges: Natural Earth 1:10m (public domain, naturalearthdata.com).',
    projection: projection.description,
    states, neighbours,
    waters: { ...selectWaters(INDIA_WATERS, projection.project, clip, 2500), ...lakes },
    rivers: selectRivers(INDIA_RIVERS, projection.project, projection.bbox, 2000),
    ranges: selectRegions(INDIA_RANGES, projection.project, 3000),
    relief: reliefShading(projection.project, clip, 4000),
  });
}
