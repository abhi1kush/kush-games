// Map Tap check, desktop and a phone:
// - hub card (the map data is only fetched when the game opens), the setup panel (World / India / Nature tabs, categories),
// - full rounds of 10 with real pointer taps: right answers go green with points, deliberate misses show the distance,
//   the summary lists the missed places, the best score is saved,
// - World (Mixed, Capitals, Wonders, History), India (Mixed, States, Mountains, History) and Nature (Mixed, Rivers) rounds,
// - zoom buttons and wheel zoom, a round restored PAUSED after a reload,
// - screenshots: map-tap-*.png, map-tap-india-*.png (incl. the northern border), map-tap-nature-*.png, map-tap-antimeridian.png.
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
  check(await page.getByTestId('map-tap-category-mixed').getAttribute('class') === 'is-selected', 'desktop: Mixed is the default category');
  await shot(page, 'map-tap-desktop-setup');

  // World, Mixed, two deliberate misses
  await choose(page, 'world', 'mixed');
  const worldMisses = [3, 7];
  const world = await playRound(page, 'desktop world mixed', { missSlots: worldMisses, shotSlots: { 2: 'map-tap-desktop-correct', 3: 'map-tap-desktop-miss' } });
  await checkRound(page, 'desktop world mixed', world, worldMisses);
  check(world.prompts.some(prompt => /Capital|City|Country/i.test(prompt.subtitle) || prompt.kind === 'land'), 'desktop world mixed: prompts include countries, capitals or cities');
  await shot(page, 'map-tap-summary');
  const bestText = await page.getByTestId('map-tap-best').innerText();
  check(Number(bestText) === world.scores.at(-1) && Number(bestText) > 0, `desktop: best score saved (${bestText})`);

  // World categories, all right
  for (const category of ['capitals', 'wonders', 'history']) {
    await page.getByTestId('map-tap-change').click();
    await choose(page, 'world', category);
    const round = await playRound(page, `desktop world ${category}`, { shotSlots: { 1: `map-tap-world-${category}` } });
    await checkRound(page, `desktop world ${category}`, round, []);
    if (category === 'history') check(round.prompts.every(prompt => /\d{3,4}|BCE|CE/.test(prompt.subtitle + prompt.answer)), `desktop world ${category}: every prompt shows a year`);
  }

  // India
  for (const category of ['mixed', 'states', 'mountains', 'history']) {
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

  // Antimeridian: Russia's Chukotka and Fiji drawn on both edges of the world map
  await choose(page, 'world', 'mixed');
  await page.evaluate(() => { const panel = document.querySelector('[data-testid=map-tap-setup]'); if (panel) panel.style.visibility = 'hidden'; });
  await hook(page, 'lookAt(165, 72, 180, 60)');
  await page.waitForTimeout(300);
  await shot(page, 'map-tap-antimeridian-russia-west');
  await hook(page, 'lookAt(-180, 72, -165, 60)');
  await page.waitForTimeout(300);
  await shot(page, 'map-tap-antimeridian-russia-east');
  await hook(page, 'lookAt(176, -15, 180, -20)');
  await page.waitForTimeout(300);
  await shot(page, 'map-tap-antimeridian-fiji');
  await hook(page, 'home()');
  await page.evaluate(() => { const panel = document.querySelector('[data-testid=map-tap-setup]'); if (panel) panel.style.visibility = ''; });

  // zoom controls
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
  check(await noOverflow(page), 'desktop: no horizontal overflow');
  await context.close();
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
  check(/Pinch/.test(await page.getByTestId('map-tap-setup').innerText()), 'phone: help says pinch to zoom');
  check(await noOverflow(page), 'phone: no horizontal overflow on setup');
  await shot(page, 'map-tap-phone-setup');
  await choose(page, 'world', 'mixed');
  const phoneMisses = [2];
  const round = await playRound(page, 'phone world mixed', { isTouch: true, missSlots: phoneMisses, shotSlots: { 1: 'map-tap-phone-correct', 2: 'map-tap-phone-miss' } });
  await checkRound(page, 'phone world mixed', round, phoneMisses);
  await shot(page, 'map-tap-phone-summary');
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
  await context.close();
}

check(pageErrors.length === 0, `no page errors ${pageErrors.slice(0, 5).join('; ')}`);
await browser.close();
console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
