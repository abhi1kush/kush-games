// Map Tap check, desktop and a phone:
// - hub card (the map data is only fetched when the game opens), the setup panel (World / India / Nature tabs, categories;
//   World and India open on Geography, History is its own mode, Mixed still includes it),
// - the World tab is a globe: drag/swipe spins it, wheel / buttons / pinch zoom it, a tap in space or on the far side is
//   ignored (only the front of the sphere can be tapped), a miss shows great-circle km, the globe turns to show the answer,
// - full rounds of 10 with real pointer taps: right answers go green with points, deliberate misses show the distance,
//   the summary lists the missed places, the best score is saved,
// - World (Mixed, Capitals, Wonders, History), India (Mixed, States, Mountains, History) and Nature (Mixed, Rivers) rounds,
// - zoom buttons and wheel zoom, a round restored PAUSED after a reload,
// - Quit (the in-round button, labelled Settings elsewhere) ends the round and returns to the setup screen on every tab, saves no best
//   score and clears the saved round, so a reload stays on the setup screen with the same tab and mode,
// - screenshots: map-tap-globe-*.png (desktop, phone, summary, India's north and the antimeridian seen on the globe), map-tap-india-*.png
const slotShot = (tab) => tab === "world" || tab === "india";
//   (incl. the northern border), map-tap-nature-*.png.
// Usage: node e2e/map-tap.mjs [siteUrl] [screenshotDirectory]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const siteUrl = process.argv[2] ?? 'https://abhi1kush.github.io/kush-games/';
const screenshotDirectory = process.argv[3] ?? '/workspace/runner-shots/live';
mkdirSync(screenshotDirectory, { recursive: true });
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const gameUrl = `${siteUrl}?mapTapTest#/play/map-tap`;

let failures = 0;
const check = (condition, message) => { console.log(`${condition ? 'PASS' : 'FAIL'} ${message}`); if (!condition) failures++; };
const pageErrors = [];
const watchErrors = (page, label) => {
  page.on('pageerror', error => pageErrors.push(`${label}: ${error}`));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(`${label}: ${message.text()}`); });
};
const waitFor = async (predicate, timeout = 10000, interval = 50) => {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await predicate()) return true; await new Promise(resolve => setTimeout(resolve, interval)); }
  return false;
};
const hook = (page, expression) => page.evaluate(`window.__mapTapTest && window.__mapTapTest.${expression}`);
const shot = (page, name) => page.screenshot({ path: `${screenshotDirectory}/${name}.png` });
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

const angleKm = (a, b) => {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const turned = (before, after) => Math.abs(((after.lon - before.lon + 540) % 360) - 180) + Math.abs(after.lat - before.lat);

/** Mouse or touch input for the globe checks. */
async function makeInput(page, isTouch) {
  const cdp = isTouch ? await page.context().newCDPSession(page) : null;
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : points });
  return {
    async drag(from, to) {
      if (isTouch) {
        await touch('touchStart', [{ x: from[0], y: from[1] }]);
        for (let step = 1; step <= 10; step++) await touch('touchMove', [{ x: from[0] + (to[0] - from[0]) * step / 10, y: from[1] + (to[1] - from[1]) * step / 10 }]);
        await touch('touchEnd');
      } else {
        await page.mouse.move(from[0], from[1]); await page.mouse.down();
        for (let step = 1; step <= 10; step++) await page.mouse.move(from[0] + (to[0] - from[0]) * step / 10, from[1] + (to[1] - from[1]) * step / 10);
        await page.mouse.up();
      }
      await page.waitForTimeout(150);
    },
    async pinchOut(center) {
      await touch('touchStart', [{ x: center[0] - 30, y: center[1], id: 1 }, { x: center[0] + 30, y: center[1], id: 2 }]);
      for (let step = 1; step <= 10; step++) await touch('touchMove', [{ x: center[0] - 30 - step * 8, y: center[1], id: 1 }, { x: center[0] + 30 + step * 8, y: center[1], id: 2 }]);
      await touch('touchEnd');
      await page.waitForTimeout(150);
    },
  };
}

/** What a globe has to do, during a question: spin, zoom, ignore taps in space and on the far side, judge a far-side tap as a miss. */
async function globeChecks(page, label, isTouch) {
  const input = await makeInput(page, isTouch);
  const progress = () => page.getByTestId('map-tap-progress').innerText();
  const size = await hook(page, 'globeSize()');
  const center = [size.left + size.width / 2, size.top + size.height / 2];
  check(await waitFor(async () => await hook(page, 'phase()') === 'question', 8000), `${label}: a question is up`);
  await page.waitForTimeout(900); // the globe turns to its starting view first
  await shot(page, `map-tap-globe-${label}-question`);
  const home = await hook(page, 'globe()');
  check(home !== null && home.zoom >= 1, `${label}: the World tab shows a globe (${JSON.stringify(home)})`);
  const progressBefore = await progress(), scoreBefore = await hook(page, 'score()');

  // spin: a drag turns the globe (right → the globe's left side comes into view), and is not taken as an answer
  await input.drag([center[0] - 60, center[1]], [center[0] + 120, center[1]]);
  const spunSideways = await hook(page, 'globe()');
  check(turned(home, spunSideways) > 8 && spunSideways.lon < home.lon, `${label}: a horizontal drag spins the globe east-west (${home.lon.toFixed(1)}° → ${spunSideways.lon.toFixed(1)}°)`);
  await input.drag([center[0], center[1] - 50], [center[0], center[1] + 90]);
  const spunUp = await hook(page, 'globe()');
  check(spunUp.lat > spunSideways.lat + 5, `${label}: a vertical drag tilts it (${spunSideways.lat.toFixed(1)}° → ${spunUp.lat.toFixed(1)}°)`);
  check(await hook(page, 'phase()') === 'question' && await progress() === progressBefore, `${label}: dragging is not an answer`);

  // zoom
  const zoom0 = (await hook(page, 'globe()')).zoom;
  await page.getByTestId('map-tap-zoom-in').click();
  const zoomButton = (await hook(page, 'globe()')).zoom;
  check(zoomButton > zoom0 * 1.4, `${label}: + zooms in (${zoom0.toFixed(2)} → ${zoomButton.toFixed(2)})`);
  if (isTouch) {
    await input.pinchOut(center);
    const pinched = (await hook(page, 'globe()')).zoom;
    check(pinched > zoomButton * 1.3, `${label}: a pinch zooms in (${zoomButton.toFixed(2)} → ${pinched.toFixed(2)})`);
  } else {
    await page.mouse.move(center[0], center[1]);
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(200);
    const wheeled = (await hook(page, 'globe()')).zoom;
    check(wheeled > zoomButton * 1.4, `${label}: wheel up zooms in (${zoomButton.toFixed(2)} → ${wheeled.toFixed(2)})`);
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(200);
    check((await hook(page, 'globe()')).zoom < wheeled, `${label}: wheel down zooms out`);
  }
  await page.getByTestId('map-tap-zoom-out').click();
  await page.getByTestId('map-tap-zoom-home').click();
  const homeAgain = await hook(page, 'globe()');
  check(angleKm(home, homeAgain) < 50 && Math.abs(homeAgain.zoom - home.zoom) < 0.01, `${label}: ⤢ brings back the starting view`);

  // only the front of the sphere is tappable: space around the globe is ignored, and every spot on the disc is on the near side
  await tapAt(page, [size.left + 5, size.top + 5], isTouch);
  await tapAt(page, [size.left + size.width - 5, size.top + size.height - 5], isTouch);
  await page.waitForTimeout(200);
  check(await hook(page, 'phase()') === 'question' && await progress() === progressBefore && await hook(page, 'score()') === scoreBefore, `${label}: a tap in the space around the globe is ignored`);
  const probes = await page.evaluate(async ([left, top, width, height]) => {
    const test = window.__mapTapTest, view = test.globe(), found = [];
    for (let x = left + 3; x < left + width; x += 29) for (let y = top + 3; y < top + height; y += 31) found.push([x, y, test.globeProbe(x, y)]);
    return { view, found };
  }, [size.left, size.top, size.width, size.height]);
  const onGlobe = probes.found.filter(entry => entry[2]);
  check(onGlobe.length > 100 && onGlobe.length < probes.found.length, `${label}: only part of the stage is globe (${onGlobe.length} of ${probes.found.length} probes)`);
  check(onGlobe.every(entry => angleKm(probes.view, entry[2]) <= Math.PI / 2 * 6371.0088 + 1), `${label}: every tappable spot is on the near hemisphere`);

  // the far side: turn the globe away from the answer; it has no screen position and a tap on the visible part is wrong, far off
  const [answerLon, answerLat] = await hook(page, 'answerPlace()');
  const answer = { lon: answerLon, lat: answerLat };
  const opposite = { lon: answer.lon > 0 ? answer.lon - 180 : answer.lon + 180, lat: -answer.lat };
  await hook(page, `globeLookAt(${opposite.lon}, ${opposite.lat}, 1)`);
  await page.waitForTimeout(250);
  check(await hook(page, `globeScreenOf(${answer.lon}, ${answer.lat})`) === null, `${label}: the answer on the far side has no screen position`);
  const middle = await hook(page, `globeProbe(${center[0]}, ${center[1]})`);
  check(middle && angleKm(middle, opposite) < 100 && angleKm(middle, answer) > 15000, `${label}: the middle of the stage is the opposite side of the world (${angleKm(middle, answer).toFixed(0)} km from the answer)`);
  await shot(page, `map-tap-globe-${label}-far-side`);
  await tapAt(page, center, isTouch);
  check(await waitFor(async () => await hook(page, 'phase()') === 'reveal', 4000), `${label}: a tap on the near side is judged`);
  const feedback = page.getByTestId('map-tap-feedback');
  const text = await feedback.innerText();
  const km = Number((text.match(/([\d,]+(?:\.\d+)?)\s*km/) ?? [])[1]?.replace(/,/g, ''));
  check(await feedback.getAttribute('data-correct') === 'false' && km > 8000, `${label}: the answer on the far side can't be hit; the miss is ${km} km (great-circle) (${text.replace(/\s+/g, ' ').slice(0, 80)})`);
  await page.waitForTimeout(800);
  await shot(page, `map-tap-globe-${label}-reveal`);
  const turnedTo = await hook(page, 'globe()');
  const answerSpot = await hook(page, `globeScreenOf(${answer.lon}, ${answer.lat})`);
  check(answerSpot !== null, `${label}: the reveal turns the globe so the answer is in view (${JSON.stringify(turnedTo)})`);
  await page.getByTestId('map-tap-settings').click();
}

async function choose(page, tab, category) {
  await page.getByTestId(`map-tap-tab-${tab}`).click();
  await page.getByTestId(`map-tap-category-${category}`).click();
  check(await waitFor(() => hook(page, 'ready()'), 20000), `${tab}: map data loaded`);
}

/** Taps with the mouse (desktop) or a touch tap (phone). */
async function tapAt(page, point, isTouch) {
  if (isTouch) await page.touchscreen.tap(point[0], point[1]);
  else await page.mouse.click(point[0], point[1]);
}

/** Plays one round; answers every slot right except the ones in `missSlots`. Returns details of what happened. */
async function playRound(page, label, { isTouch = false, missSlots = [], shotSlots = {} } = {}) {
  await page.getByTestId('map-tap-start').click();
  const result = { right: 0, wrongShown: 0, prompts: [], scores: [] };
  for (let slot = 0; slot < 10; slot++) {
    if (!await waitFor(async () => await hook(page, 'phase()') === 'question', 8000)) { check(false, `${label}: question ${slot + 1} shows`); return result; }
    const prompt = await hook(page, 'prompt()');
    result.prompts.push(prompt);
    const miss = missSlots.includes(slot);
    await page.waitForTimeout(120);
    const point = miss ? await hook(page, 'missClientPoint()') : await hook(page, 'answerClientPoint()');
    await page.waitForTimeout(60);
    await tapAt(page, point, isTouch);
    if (!await waitFor(async () => await hook(page, 'phase()') === 'reveal', 4000)) { check(false, `${label}: tap ${slot + 1} is judged (${prompt.title})`); return result; }
    const feedback = page.getByTestId('map-tap-feedback');
    const correct = await feedback.getAttribute('data-correct') === 'true';
    const text = await feedback.innerText();
    if (!miss && correct) result.right++;
    if (!miss && !correct) console.log(`   note: ${label} slot ${slot + 1} "${prompt.title}" (${prompt.kind}) not judged right: ${text.replace(/\s+/g, ' ')}`);
    if (miss && !correct && /\d+\s*km/.test(text)) result.wrongShown++;
    result.scores.push(await hook(page, 'score()'));
    if (shotSlots[slot]) { await page.waitForTimeout(450); await shot(page, shotSlots[slot]); }
    await page.getByTestId('map-tap-next').click();
  }
  check(await waitFor(async () => await hook(page, 'phase()') === 'summary', 5000), `${label}: the summary shows after 10 places`);
  return result;
}

async function checkRound(page, label, result, missSlots) {
  const expectedRight = 10 - missSlots.length;
  check(result.right === expectedRight, `${label}: ${result.right}/${expectedRight} right taps judged correct (${result.prompts.map(prompt => prompt.title).join(', ')})`);
  check(result.wrongShown === missSlots.length, `${label}: ${result.wrongShown}/${missSlots.length} misses show the distance in km`);
  check(result.scores.every((score, index) => index === 0 || score >= result.scores[index - 1]), `${label}: score never drops (${result.scores.join(' → ')})`);
  check(new Set(result.prompts.map(prompt => prompt.title + prompt.subtitle)).size === 10, `${label}: 10 different places in the round`);
  const summaryText = await page.getByTestId('map-tap-summary').innerText();
  check(/Round complete/.test(summaryText) && new RegExp(`${expectedRight}/10 right`).test(summaryText), `${label}: summary shows ${expectedRight}/10 right`);
  if (missSlots.length > 0) {
    const missedText = await page.getByTestId('map-tap-missed').innerText();
    check(missSlots.every(slot => missedText.includes(result.prompts[slot].answer)), `${label}: summary lists every missed place (${missedText.slice(0, 120)})`);
  }
}

const browser = await chromium.launch({ executablePath: chromePath, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });

// ---------- Desktop ----------
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  watchErrors(page, 'desktop');
  const requested = [];
  page.on('request', request => requested.push(request.url()));
  await page.goto(siteUrl, { waitUntil: 'networkidle' });
  await page.locator('[data-testid=card-map-tap]').first().waitFor({ timeout: 15000 });
  check(true, 'desktop: Map Tap card is on the hub');
  check(await page.locator('[data-testid=card-rubiks-cube]').count() > 0, 'desktop: Rubik’s Cube card is still on the hub');
  check(!requested.some(url => /world-map|india-map|world-nature/.test(url)), 'desktop: no map data is fetched on the hub');

  await page.goto(gameUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid=map-tap-setup]');
  check(await waitFor(() => hook(page, 'ready()'), 20000), 'desktop: world map loads');
  check(await page.getByTestId('map-tap-category-geography').getAttribute('class') === 'is-selected' && await page.getByTestId('map-tap-category-mixed').getAttribute('class') === '', 'desktop: World opens on Geography, not Mixed or History');
  await page.getByTestId('map-tap-tab-india').click();
  check(await page.getByTestId('map-tap-category-geography').getAttribute('class') === 'is-selected', 'desktop: India opens on Geography');
  await page.getByTestId('map-tap-tab-nature').click();
  check(await page.getByTestId('map-tap-category-geography').count() === 0 && await page.getByTestId('map-tap-category-mixed').getAttribute('class') === 'is-selected', 'desktop: Nature has no Geography mode and opens on Mixed');
  await page.getByTestId('map-tap-tab-world').click();
  await waitFor(() => hook(page, 'ready()'), 20000);
  await page.waitForTimeout(300);
  await shot(page, 'map-tap-globe-desktop-setup');

  // Mixed still includes history; Geography never does (it has wonders, no history); History is its own mode
  const categoriesOf = async (tab, category, rounds) => {
    const seen = new Set();
    for (let index = 0; index < rounds; index++) {
      await choose(page, tab, category);
      await page.getByTestId('map-tap-hard').click();
      await page.getByTestId('map-tap-start').click();
      for (const id of await hook(page, 'roundCategories()')) seen.add(id);
      await page.getByTestId('map-tap-settings').click();
    }
    return seen;
  };
  const mixedWorld = await categoriesOf('world', 'mixed', 12), geographyWorld = await categoriesOf('world', 'geography', 12);
  check(mixedWorld.has('history') && mixedWorld.has('wonders') && mixedWorld.has('countries'), `desktop world: Mixed includes history (${[...mixedWorld].join(', ')})`);
  check(!geographyWorld.has('history') && geographyWorld.has('wonders') && geographyWorld.has('capitals'), `desktop world: Geography has wonders but no history (${[...geographyWorld].join(', ')})`);
  const mixedIndia = await categoriesOf('india', 'mixed', 12), geographyIndia = await categoriesOf('india', 'geography', 12);
  check(mixedIndia.has('history') && mixedIndia.has('monuments'), `desktop india: Mixed includes history (${[...mixedIndia].join(', ')})`);
  check(!geographyIndia.has('history') && geographyIndia.has('monuments') && geographyIndia.has('states'), `desktop india: Geography has monuments but no history (${[...geographyIndia].join(', ')})`);
  await page.getByTestId('map-tap-hard').click().catch(() => {});
  await page.getByTestId('map-tap-easy').click();

  // the globe: spin, zoom, ignore the far side
  await choose(page, 'world', 'geography');
  await page.getByTestId('map-tap-start').click();
  await globeChecks(page, 'desktop', false);

  // World, Mixed, two deliberate misses
  await choose(page, 'world', 'mixed');
  const worldMisses = [3, 7];
  const world = await playRound(page, 'desktop world mixed', { missSlots: worldMisses, shotSlots: { 2: 'map-tap-globe-desktop-correct', 3: 'map-tap-globe-desktop-miss' } });
  await checkRound(page, 'desktop world mixed', world, worldMisses);
  check(world.prompts.some(prompt => /Capital|City|Country/i.test(prompt.subtitle) || prompt.kind === 'land'), 'desktop world mixed: prompts include countries, capitals or cities');
  await shot(page, 'map-tap-globe-summary');
  const bestText = await page.getByTestId('map-tap-best').innerText();
  check(Number(bestText) === world.scores.at(-1) && Number(bestText) > 0, `desktop: best score saved (${bestText})`);

  // World categories, all right
  for (const category of ['geography', 'capitals', 'wonders', 'history']) {
    await page.getByTestId('map-tap-change').click();
    await choose(page, 'world', category);
    const round = await playRound(page, `desktop world ${category}`, { shotSlots: { 1: `map-tap-globe-world-${category}` } });
    await checkRound(page, `desktop world ${category}`, round, []);
    if (category === 'geography') check(round.prompts.every(prompt => prompt.categoryId !== 'history'), `desktop world geography: no history in the round (${round.prompts.map(prompt => prompt.categoryId).join(', ')})`);
    if (category === 'history') check(round.prompts.every(prompt => /\d{3,4}|BCE|CE/.test(prompt.subtitle + prompt.answer)), `desktop world ${category}: every prompt shows a year`);
  }

  // India
  for (const category of ['geography', 'mixed', 'states', 'mountains', 'history']) {
    await page.getByTestId('map-tap-change').click();
    await choose(page, 'india', category);
    const misses = category === 'mixed' ? [5] : [];
    const round = await playRound(page, `desktop india ${category}`, { missSlots: misses, shotSlots: { 1: `map-tap-india-${category}`, 5: category === 'mixed' ? 'map-tap-india-miss' : undefined } });
    await checkRound(page, `desktop india ${category}`, round, misses);
  }
  await page.getByTestId('map-tap-change').click();
  await page.getByTestId('map-tap-tab-india').click();
  await waitFor(() => hook(page, 'ready()'), 20000);
  await shot(page, 'map-tap-india-setup');
  await page.evaluate(() => { const panel = document.querySelector('[data-testid=map-tap-setup]'); if (panel) panel.style.visibility = 'hidden'; });
  await hook(page, 'lookAt(71, 37.5, 81, 31.5)');
  await page.waitForTimeout(300);
  await shot(page, 'map-tap-india-north');
  await page.evaluate(() => { const panel = document.querySelector('[data-testid=map-tap-setup]'); if (panel) panel.style.visibility = ''; });

  // Nature
  for (const category of ['mixed', 'rivers']) {
    await page.getByTestId('map-tap-tab-nature').click();
    await choose(page, 'nature', category);
    const misses = category === 'mixed' ? [4] : [];
    const round = await playRound(page, `desktop nature ${category}`, { missSlots: misses, shotSlots: { 1: `map-tap-nature-${category}`, 4: category === 'mixed' ? 'map-tap-nature-miss' : undefined } });
    await checkRound(page, `desktop nature ${category}`, round, misses);
    await page.getByTestId('map-tap-change').click();
  }

  // The globe over the antimeridian and over India's north (PoK, Gilgit-Baltistan, Aksai Chin and Arunachal inside India)
  await choose(page, 'world', 'geography');
  await page.evaluate(() => { const panel = document.querySelector('[data-testid=map-tap-setup]'); if (panel) panel.style.visibility = 'hidden'; });
  for (const [name, lon, lat, zoom] of [['russia-west', 172, 66, 3], ['russia-east', -172, 66, 3], ['fiji', 179, -17, 9], ['bering', 180, 62, 2], ['india-north', 78, 31, 5], ['india', 80, 22, 1.4], ['europe', 12, 48, 3]]) {
    await hook(page, `globeLookAt(${lon}, ${lat}, ${zoom})`);
    await page.waitForTimeout(400);
    await shot(page, `map-tap-globe-${name}`);
  }
  await hook(page, 'home()');
  await page.evaluate(() => { const panel = document.querySelector('[data-testid=map-tap-setup]'); if (panel) panel.style.visibility = ''; });

  // zoom controls (the World tab is the globe: its "scale" is the zoom)
  const before = await hook(page, 'view()');
  await page.getByTestId('map-tap-zoom-in').click();
  const afterButton = await hook(page, 'view()');
  check(afterButton.scale > before.scale * 1.4, `desktop: + zooms in (${before.scale.toFixed(4)} → ${afterButton.scale.toFixed(4)})`);
  await page.mouse.move(640, 450);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(200);
  check((await hook(page, 'view()')).scale < afterButton.scale, 'desktop: wheel down zooms out');
  await page.getByTestId('map-tap-zoom-home').click();

  // save and restore
  await page.getByTestId('map-tap-tab-india').click();
  await choose(page, 'india', 'cities');
  await page.getByTestId('map-tap-start').click();
  for (let slot = 0; slot < 3; slot++) {
    await waitFor(async () => await hook(page, 'phase()') === 'question');
    await page.waitForTimeout(100);
    await tapAt(page, await hook(page, 'answerClientPoint()'), false);
    await waitFor(async () => await hook(page, 'phase()') === 'reveal');
    await page.getByTestId('map-tap-next').click();
  }
  await waitFor(async () => await hook(page, 'phase()') === 'question');
  const scoreBefore = await hook(page, 'score()');
  const promptBefore = await hook(page, 'prompt()');
  await page.reload({ waitUntil: 'networkidle' });
  check(await waitFor(async () => await page.getByTestId('map-tap-restored').isVisible().catch(() => false), 15000), 'desktop: a round in progress comes back PAUSED with the saved note after a reload');
  check(await page.getByTestId('map-tap').getAttribute('data-tab') === 'india', 'desktop: the restored round is on the India tab');
  check(await hook(page, 'score()') === scoreBefore && (await hook(page, 'prompt()'))?.title === promptBefore.title, `desktop: score and current place match after reload (${scoreBefore}, ${promptBefore.title})`);
  check(/3\/10 answered/.test(await page.getByTestId('map-tap-restored').innerText()), 'desktop: restored note shows 3/10 answered');
  await page.getByTestId('map-tap-paused').click();
  check(await waitFor(async () => await page.getByTestId('map-tap').getAttribute('data-paused') === 'false'), 'desktop: tapping the overlay resumes');
  await waitFor(async () => await hook(page, 'phase()') === 'question');
  await tapAt(page, await hook(page, 'answerClientPoint()'), false);
  check(await waitFor(async () => await page.getByTestId('map-tap-feedback').getAttribute('data-correct').catch(() => null) === 'true'), 'desktop: the resumed round goes on and judges taps');
  // a World (globe) round comes back paused too, with the same place asked
  await page.getByTestId('map-tap-settings').click();
  await choose(page, 'world', 'geography');
  await page.getByTestId('map-tap-start').click();
  for (let slot = 0; slot < 2; slot++) {
    await waitFor(async () => await hook(page, 'phase()') === 'question');
    await page.waitForTimeout(150);
    await tapAt(page, await hook(page, 'answerClientPoint()'), false);
    await waitFor(async () => await hook(page, 'phase()') === 'reveal');
    await page.getByTestId('map-tap-next').click();
  }
  await waitFor(async () => await hook(page, 'phase()') === 'question');
  const worldScore = await hook(page, 'score()'), worldPrompt = await hook(page, 'prompt()');
  await page.reload({ waitUntil: 'networkidle' });
  check(await waitFor(async () => await page.getByTestId('map-tap-restored').isVisible().catch(() => false), 15000), 'desktop: a World round comes back PAUSED after a reload');
  check(await page.getByTestId('map-tap').getAttribute('data-tab') === 'world' && await hook(page, 'score()') === worldScore && (await hook(page, 'prompt()'))?.title === worldPrompt.title, `desktop: the World round's score and place match after reload (${worldScore}, ${worldPrompt.title})`);
  check(await hook(page, 'globe()') !== null, 'desktop: the restored World round shows the globe');
  await page.getByTestId('map-tap-paused').click();
  await waitFor(async () => await hook(page, 'phase()') === 'question');
  await tapAt(page, await hook(page, 'answerClientPoint()'), false);
  check(await waitFor(async () => await page.getByTestId('map-tap-feedback').getAttribute('data-correct').catch(() => null) === 'true'), 'desktop: the resumed globe round judges taps');
  check(await noOverflow(page), 'desktop: no horizontal overflow');
  await quitChecks(page, 'desktop', false);
  await context.close();
}

/** Quit: the in-round button ends the round and returns to the setup screen (the menu) without saving a best score or the round. */
async function quitChecks(page, label, isTouch) {
  const phase = () => hook(page, 'phase()');
  const stored = key => page.evaluate(storageKey => localStorage.getItem(storageKey), key);
  const press = async locator => { if (isTouch) await locator.tap(); else await locator.click(); };
  const quit = page.getByTestId('map-tap-settings');
  const selected = async testId => (await page.getByTestId(testId).getAttribute('class') ?? '').includes('is-selected');
  for (const [tab, category] of [['world', 'geography'], ['india', 'states'], ['nature', 'rivers']]) {
    const name = `${label} ${tab}`;
    if (await phase() !== 'setup') await press(page.getByTestId('map-tap-settings'));
    await waitFor(async () => await phase() === 'setup');
    await choose(page, tab, category);
    await press(page.getByTestId('map-tap-start'));
    check(await waitFor(async () => await phase() === 'question'), `${name}: a round starts`);
    await page.waitForTimeout(300);
    check((await quit.innerText()).trim() === '✕ Quit' && await quit.isVisible(), `${name}: the in-round button reads "✕ Quit" (${(await quit.innerText()).trim()})`);
    // answer two places right, then quit during the reveal of the second
    for (let slot = 0; slot < 2; slot++) {
      await waitFor(async () => await phase() === 'question');
      await page.waitForTimeout(150);
      await tapAt(page, await hook(page, 'answerClientPoint()'), isTouch);
      await waitFor(async () => await phase() === 'reveal');
      if (slot === 0) await press(page.getByTestId('map-tap-next'));
    }
    const score = await hook(page, 'score()');
    check(score > 0 && await phase() === 'reveal', `${name}: two answers in, on the reveal, score ${score}`);
    check((await quit.innerText()).trim() === '✕ Quit', `${name}: Quit is shown during the reveal`);
    const bestBefore = await stored('kush-games-map-tap-best');
    const savedBefore = await stored('kush-games:map-tap:save:v1');
    if (slotShot(tab)) await shot(page, `map-tap-quit-${label}-${tab}-reveal`);
    // layout: Quit is on screen, big enough for a thumb, and clear of the zoom controls
    const quitBox = await quit.boundingBox(), zoomBox = await page.locator('.map-tap__zoom').boundingBox();
    const viewport = page.viewportSize();
    const overlaps = quitBox && zoomBox && quitBox.x < zoomBox.x + zoomBox.width && zoomBox.x < quitBox.x + quitBox.width && quitBox.y < zoomBox.y + zoomBox.height && zoomBox.y < quitBox.y + quitBox.height;
    check(quitBox && quitBox.x >= 0 && quitBox.y >= 0 && quitBox.x + quitBox.width <= viewport.width && quitBox.height >= 26 && !overlaps,
      `${name}: Quit is on screen, ${Math.round(quitBox?.height ?? 0)} px tall, and clear of the zoom controls`);
    await press(quit);
    check(await waitFor(async () => await phase() === 'setup'), `${name}: Quit during the reveal goes back to the setup screen`);
    check(await page.getByTestId('map-tap-setup').isVisible(), `${name}: the setup screen (menu) is shown`);
    check(await page.getByTestId('map-tap').getAttribute('data-tab') === tab && await selected(`map-tap-tab-${tab}`) && await selected(`map-tap-category-${category}`), `${name}: the menu keeps the ${tab} tab and ${category} mode`);
    check((await quit.innerText()).trim() === 'Settings', `${name}: on the menu the button is "Settings" again (disabled)`);
    check(await stored('kush-games-map-tap-best') === bestBefore, `${name}: quitting saves no best score`);
    check(await stored('kush-games:map-tap:save:v1') === null, `${name}: quitting clears the saved round (was ${savedBefore ? 'saved' : 'not saved'})`);
    if (slotShot(tab)) await shot(page, `map-tap-quit-${label}-${tab}-menu`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid=map-tap-setup]');
    await page.waitForTimeout(1500);
    check(await phase() === 'setup' && !(await page.getByTestId('map-tap-restored').isVisible().catch(() => false)), `${name}: a reload after Quit does not restore the round`);
    check(await page.getByTestId('map-tap').getAttribute('data-tab') === tab && await selected(`map-tap-category-${category}`), `${name}: after the reload the menu still shows the ${tab} tab and ${category} mode`);
  }
  // quit during a question, and while paused
  await choose(page, 'world', 'capitals');
  await press(page.getByTestId('map-tap-start'));
  await waitFor(async () => await phase() === 'question');
  await page.waitForTimeout(200);
  await tapAt(page, await hook(page, 'answerClientPoint()'), isTouch);
  await waitFor(async () => await phase() === 'reveal');
  await press(page.getByTestId('map-tap-next'));
  await waitFor(async () => await phase() === 'question');
  await press(quit);
  check(await waitFor(async () => await phase() === 'setup'), `${label} world: Quit during a question goes back to the setup screen`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid=map-tap-setup]');
  await page.waitForTimeout(1200);
  check(await phase() === 'setup', `${label} world: no restore after quitting during a question`);
  await choose(page, 'india', 'mixed');
  await press(page.getByTestId('map-tap-start'));
  await waitFor(async () => await phase() === 'question');
  await press(page.getByTestId('map-tap-pause'));
  check(await page.getByTestId('map-tap').getAttribute('data-paused') === 'true' && (await quit.innerText()).trim() === '✕ Quit', `${label} india: Quit is available while paused`);
  await press(quit);
  check(await waitFor(async () => await phase() === 'setup') && await page.getByTestId('map-tap').getAttribute('data-paused') === 'false', `${label} india: Quit while paused goes back to the setup screen`);
  await shot(page, `map-tap-quit-${label}-menu`);
}

// ---------- Phone (Android portrait) ----------
{
  const context = await browser.newContext({ viewport: { width: 393, height: 851 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' });
  const page = await context.newPage();
  watchErrors(page, 'phone');
  await page.goto(gameUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid=map-tap-setup]');
  check(await waitFor(() => hook(page, 'ready()'), 20000), 'phone: map loads');
  check(/spin the globe, pinch to zoom/.test(await page.getByTestId('map-tap-setup').innerText()), 'phone: help says drag to spin the globe, pinch to zoom');
  check(await noOverflow(page), 'phone: no horizontal overflow on setup');
  await page.waitForTimeout(300);
  await shot(page, 'map-tap-globe-phone-setup');
  await choose(page, 'world', 'geography');
  await page.getByTestId('map-tap-start').click();
  await globeChecks(page, 'phone', true);
  await choose(page, 'world', 'mixed');
  const phoneMisses = [2];
  const round = await playRound(page, 'phone world mixed', { isTouch: true, missSlots: phoneMisses, shotSlots: { 1: 'map-tap-globe-phone-correct', 2: 'map-tap-globe-phone-miss' } });
  await checkRound(page, 'phone world mixed', round, phoneMisses);
  await shot(page, 'map-tap-globe-phone-summary');
  check(await noOverflow(page), 'phone: no horizontal overflow on the summary');
  for (const tab of ['india', 'nature']) {
    await page.getByTestId('map-tap-change').click();
    await choose(page, tab, 'mixed');
    const tabRound = await playRound(page, `phone ${tab} mixed`, { isTouch: true, shotSlots: { 0: `map-tap-${tab}-phone` } });
    await checkRound(page, `phone ${tab} mixed`, tabRound, []);
  }
  // a touch drag during a question pans the map (and is not taken as an answer)
  await page.getByTestId('map-tap-play-again').click();
  await waitFor(async () => await hook(page, 'phase()') === 'question');
  await page.getByTestId('map-tap-zoom-in').click();
  const viewBefore = await hook(page, 'view()');
  const box = await page.getByTestId('map-tap-canvas').boundingBox();
  const client = await page.context().newCDPSession(page);
  const touch = (type, x, y) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const startY = box.y + box.height * 0.5;
  await touch('touchStart', box.x + 60, startY);
  for (let step = 1; step <= 8; step++) await touch('touchMove', box.x + 60 + step * 15, startY - step * 3);
  await touch('touchEnd');
  await page.waitForTimeout(200);
  const viewAfter = await hook(page, 'view()');
  check((viewAfter.left !== viewBefore.left || viewAfter.top !== viewBefore.top) && await hook(page, 'phase()') === 'question', `phone: a touch drag moves the map and is not an answer (${JSON.stringify(viewBefore)} → ${JSON.stringify(viewAfter)})`);
  await quitChecks(page, 'phone', true);
  await context.close();
}

check(pageErrors.length === 0, `no page errors ${pageErrors.slice(0, 5).join('; ')}`);
await browser.close();
console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
