// Fruit Merge smoke test: hub card (wasm not loaded on the hub), lazy wasm load, the soft cream look, aiming with the
// mouse and the keys, dropping (click, Space; a held key drops once), fruit landing and resting, two of a kind merging
// (score, pop), a real play-test with mouse drops (everything stays in the jar, no overlap, a settled jar stays still),
// frame times (also at 4× CPU slowdown), game over after fruit stays over the line → Play again, pause, mute, the best
// score, a jar restored paused through a reload, and a phone (touch drag to aim, lift to drop, no overflow) with its own
// play-test. Screenshots: fruit-merge-desktop.png and fruit-merge-mobile.png (mid-game jars with several kinds of fruit).
// Usage: node e2e/fruit-merge.mjs [siteUrl] [screenshotDirectory]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const siteUrl = process.argv[2] ?? 'https://abhi1kush.github.io/kush-games/';
const screenshotDirectory = process.argv[3] ?? '/workspace/runner-shots/live';
mkdirSync(screenshotDirectory, { recursive: true });
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const gameUrl = `${siteUrl}?fruitTest#/play/fruit-merge`;
const SAVE_KEY = 'kush-games:fruit-merge:save:v1';
const BEST_KEY = 'kush-games-fruit-merge-best';
// src/games/fruitmerge/engine.ts and scene.ts
const JAR_WIDTH = 400, JAR_HEIGHT = 672;
const RADII = [17, 23, 30, 37, 46, 56, 66, 77, 89, 102, 118];
const VIEW = { left: -22, top: -4, width: 444, height: 702 };
const Phase = { playing: '0', gameOver: '1' };
const Events = { drop: 1, merge: 2, gameOver: 8, warning: 32, land: 64 };

let failures = 0;
const check = (condition, message) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${message}`);
  if (!condition) failures++;
};
const pageErrors = [];
const watchErrors = page => {
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
};
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const game = (page, script, argument) => page.evaluate(([source, value]) => new Function('game', 'value', source)(window.__fruitTest.game, value), [script, argument]);
const phaseOf = page => page.getByTestId('fruit-merge').getAttribute('data-phase');
const waitFor = async (predicate, timeout = 8000, interval = 30) => {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await predicate()) return true; await new Promise(resolve => setTimeout(resolve, interval)); }
  return false;
};
/** Every fruit from the render buffer: x, y, radius, tier, angle (jar units). */
const fruitsOf = page => page.evaluate(() => {
  const render = window.__fruitTest.render();
  return Array.from({ length: render[7] }, (_, index) => { const base = 80 + index * 7; return { x: render[base], y: render[base + 1], radius: render[base + 2], tier: render[base + 3], angle: render[base + 4] }; });
});
const worstOverlap = fruits => {
  let worst = 0;
  for (let first = 0; first < fruits.length; first++) for (let second = first + 1; second < fruits.length; second++) {
    const a = fruits[first], b = fruits[second];
    worst = Math.max(worst, a.radius + b.radius - Math.hypot(a.x - b.x, a.y - b.y));
  }
  return worst;
};
const allInside = fruits => fruits.every(fruit => fruit.x - fruit.radius > -0.5 && fruit.x + fruit.radius < JAR_WIDTH + 0.5 && fruit.y + fruit.radius < JAR_HEIGHT + 0.5);
/** The most any fruit moved (or turned, in radians × radius) between two snapshots of the same jar. */
const biggestMove = (before, after) => before.length !== after.length ? Infinity
  : Math.max(0, ...before.map((fruit, index) => Math.max(Math.hypot(fruit.x - after[index].x, fruit.y - after[index].y), Math.abs(fruit.angle - after[index].angle) * fruit.radius)));
/** Events the game fired over `milliseconds` (wraps advance once, in the page). */
const collectEvents = (page, milliseconds) => page.evaluate(milliseconds => new Promise(resolve => {
  const target = window.__fruitTest.game;
  const original = target.advance;
  let events = 0;
  target.advance = function (seconds) { const fired = original.call(this, seconds); events |= fired; return fired; };
  setTimeout(() => { target.advance = original; resolve(events); }, milliseconds);
}), milliseconds);
const summarize = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = fraction => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
  return { frames: sorted.length, average: +(sorted.reduce((sum, value) => sum + value, 0) / sorted.length).toFixed(2), p95: +at(0.95).toFixed(2), max: +sorted[sorted.length - 1].toFixed(2) };
};
const resetPerf = page => page.evaluate(() => { window.__fruitTest.perf.count = 0; });
const readPerf = page => page.evaluate(() => {
  const { perf } = window.__fruitTest;
  const length = Math.min(perf.count, perf.workMilliseconds.length);
  return { work: Array.from(perf.workMilliseconds.slice(0, length)), frame: Array.from(perf.frameMilliseconds.slice(0, length)) };
});
const shot = async (page, name) => {
  const path = `${screenshotDirectory}/${name}`;
  await page.screenshot({ path });
  console.log(`saved ${path}`);
};
const openGame = async page => {
  await page.goto(gameUrl, { waitUntil: 'networkidle' });
  await page.getByTestId('fruit-canvas').waitFor();
  await page.waitForFunction(() => window.__fruitTest);
};
/** Page coordinates of a jar point (the scene fits VIEW into the stage, centred across it and sitting on its bottom). */
const toPage = async (page, jarX, jarY = 40) => {
  const box = await page.getByTestId('fruit-canvas').boundingBox();
  const scale = Math.min(box.width / VIEW.width, box.height / VIEW.height);
  const left = box.x + (box.width - VIEW.width * scale) / 2 - VIEW.left * scale;
  const top = box.y + box.height - (VIEW.top + VIEW.height) * scale;
  return { x: left + jarX * scale, y: top + jarY * scale };
};
const waitUntilReady = page => waitFor(() => game(page, 'return game.can_drop() || game.phase() !== 0'), 3000, 20);
/** A simple player: drop onto the highest fruit of the same kind if there is one, else into the lowest part of the pile. */
const chooseAim = (fruits, heldTier, turn) => {
  const radius = RADII[heldTier];
  const same = fruits.filter(fruit => fruit.tier === heldTier).sort((a, b) => a.y - b.y)[0];
  if (same) return Math.min(JAR_WIDTH - radius, Math.max(radius, same.x + ((turn % 3) - 1) * 3));
  let bestX = JAR_WIDTH / 2, lowestTop = -Infinity;
  for (let column = 0; column < 8; column++) {
    const x = radius + (JAR_WIDTH - 2 * radius) * (column + 0.5) / 8;
    const top = Math.min(JAR_HEIGHT, ...fruits.filter(fruit => Math.abs(fruit.x - x) < fruit.radius + radius).map(fruit => fruit.y - fruit.radius));
    if (top > lowestTop + 4) { lowestTop = top; bestX = x; }
  }
  return bestX;
};
/** Plays `drops` turns with real input (`dropAt` moves the pointer and drops); returns what happened. */
const playTest = async (page, drops, dropAt) => {
  let worstSettledOverlap = 0, outside = 0;
  for (let turn = 0; turn < drops; turn++) {
    if (!(await waitUntilReady(page)) || await game(page, 'return game.phase()') !== 0) break;
    const fruits = await fruitsOf(page);
    if (!allInside(fruits)) outside++;
    const heldTier = await game(page, 'return game.held_tier()');
    await dropAt(chooseAim(fruits, heldTier, turn));
    if (turn % 8 === 7) worstSettledOverlap = Math.max(worstSettledOverlap, worstOverlap(await fruitsOf(page)));
  }
  return { worstSettledOverlap, outside, ...(await game(page, 'return { drops: game.drops(), merges: game.merges(), score: game.score(), largest: game.largest_tier(), count: game.fruit_count(), phase: game.phase() }')) };
};

const browser = await chromium.launch({ executablePath: chromePath, args: ['--autoplay-policy=no-user-gesture-required'] });
const report = {};
try {
  // ---------- hub ----------
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // record every tone the game starts (frequency and the audio context state), to check the merge sound
  await desktop.addInitScript(() => {
    window.__tones = [];
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      createOscillator() {
        const oscillator = super.createOscillator();
        const setFrequency = oscillator.frequency.setValueAtTime.bind(oscillator.frequency);
        let frequency = null;
        oscillator.frequency.setValueAtTime = (value, time) => { frequency = value; return setFrequency(value, time); };
        const start = oscillator.start.bind(oscillator);
        oscillator.start = (...args) => { window.__tones.push({ frequency, state: this.state }); return start(...args); };
        return oscillator;
      }
    };
  });
  const page = await desktop.newPage();
  watchErrors(page);
  await page.goto(siteUrl, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  check(!(await page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('fruit_merge')))), 'the Fruit Merge wasm is not loaded on the hub');
  const card = page.locator('img[src*="fruit-merge"]').first();
  check(await card.count() > 0, 'hub shows the Fruit Merge thumbnail');
  check(await page.getByText('Fruit Merge').first().isVisible(), 'hub shows the Fruit Merge card');

  // ---------- opening ----------
  const loadStart = Date.now();
  await openGame(page);
  check(await page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('fruit_merge'))), `the wasm loads when the game opens (${Date.now() - loadStart} ms)`);
  check(await phaseOf(page) === Phase.playing, 'opens ready to play');
  check(await page.getByTestId('fruit-hint').isVisible(), 'a hint explains how to aim and drop');
  check(await page.getByTestId('fruit-score').textContent() === '0' && await page.getByTestId('fruit-best').textContent() === '0', 'score and best start at 0');
  const look = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="fruit-canvas"]');
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let light = 0, samples = 0, harsh = 0;
    for (let index = 0; index < pixels.length; index += 4 * 17) {
      const [red, green, blue] = [pixels[index], pixels[index + 1], pixels[index + 2]];
      const lightness = (red + green + blue) / 3;
      if (lightness > 200) light++;
      if (Math.max(red, green, blue) - Math.min(red, green, blue) > 200) harsh++;
      samples++;
    }
    const preview = document.querySelector('[data-testid="fruit-next"]');
    const previewPixels = preview.getContext('2d').getImageData(0, 0, preview.width, preview.height).data;
    let drawn = 0;
    for (let index = 3; index < previewPixels.length; index += 4) if (previewPixels[index] > 200) drawn++;
    return { lightShare: light / samples, harshShare: harsh / samples, previewShare: drawn / (previewPixels.length / 4) };
  });
  check(look.lightShare > 0.7 && look.harshShare < 0.01, `a soft, light jar scene (light ${(look.lightShare * 100).toFixed(0)}%, harsh colours ${(look.harshShare * 100).toFixed(1)}%)`);
  check(look.previewShare > 0.05, 'the next fruit is drawn in the preview');

  // ---------- aim and drop with the mouse ----------
  await game(page, 'game.restart(21)');
  const target = await toPage(page, 100);
  await page.mouse.move(target.x, target.y);
  await page.waitForTimeout(80);
  const aimed = await game(page, 'return game.aim()');
  check(Math.abs(aimed - 100) < 2, `hovering the mouse aims (${aimed.toFixed(1)} for 100)`);
  const heldBefore = await game(page, 'return { held: game.held_tier(), next: game.next_tier() }');
  await page.mouse.down();
  await page.mouse.up();
  check(await game(page, 'return game.drops()') === 1 && await game(page, 'return game.fruit_count()') === 1, 'a click drops the fruit');
  check(await game(page, 'return game.held_tier()') === heldBefore.next, 'the next fruit moves into hand');
  check(!(await page.getByTestId('fruit-hint').isVisible()), 'the hint goes after the first drop');
  check(await waitFor(async () => (await fruitsOf(page))[0].y > JAR_HEIGHT - RADII[heldBefore.held] - 1, 2500), 'the fruit falls to the floor');
  await page.waitForTimeout(1200);
  const restedA = await fruitsOf(page);
  await page.waitForTimeout(700);
  const restedB = await fruitsOf(page);
  check(biggestMove(restedA, restedB) < 0.2 && Math.abs(restedB[0].y - (JAR_HEIGHT - RADII[heldBefore.held])) < 1 && Math.abs(restedB[0].x - 100) < 3,
    `it lands where aimed and rests still (x ${restedB[0].x.toFixed(1)}, moved ${biggestMove(restedA, restedB).toFixed(3)})`);

  // ---------- keys ----------
  const aimBefore = await game(page, 'return game.aim()');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowRight');
  const aimAfter = await game(page, 'return game.aim()');
  check(aimAfter - aimBefore > 100 && aimAfter - aimBefore < 230, `holding → slides the aim (${aimBefore.toFixed(0)} → ${aimAfter.toFixed(0)})`);
  await page.keyboard.down('a');
  await page.waitForTimeout(200);
  await page.keyboard.up('a');
  check(await game(page, 'return game.aim()') < aimAfter - 40, 'A slides it back left');
  await waitUntilReady(page);
  await page.keyboard.down('Space');
  await page.waitForTimeout(900);
  await page.keyboard.up('Space');
  check(await game(page, 'return game.drops()') === 2, 'Space drops, and holding it drops only once');
  await waitUntilReady(page);
  await page.keyboard.press('ArrowDown');
  check(await game(page, 'return game.drops()') === 3, '↓ drops too');

  // ---------- two of a kind merge ----------
  await game(page, 'game.restart(4); game.debug_set_held(2); game.set_aim(200)');
  await page.keyboard.press('Space');
  await page.waitForTimeout(1300);
  await game(page, 'game.debug_set_held(2); game.set_aim(200); game.debug_ready()');
  const mergeEvents = collectEvents(page, 1500);
  await page.keyboard.press('Space');
  const fired = await mergeEvents;
  await page.waitForTimeout(300);
  const merged = await fruitsOf(page);
  check((fired & Events.merge) !== 0 && merged.length === 1 && merged[0].tier === 3, `two grapes merge into a lemon (fruits: ${merged.map(fruit => fruit.tier).join(',')})`);
  check(await game(page, 'return game.score()') === 6 && await page.getByTestId('fruit-score').textContent() === '6', 'the merge scores 6 and the score shows it');
  check(Math.abs(merged[0].x - 200) < 2 && Math.abs(merged[0].y - (JAR_HEIGHT - RADII[3])) < 1.5, 'the lemon sits where the grapes met, on the floor');

  // ---------- a real play-test with the mouse ----------
  await game(page, 'game.restart(2026)');
  const mouseDrop = async jarX => {
    const point = await toPage(page, jarX);
    await page.mouse.move(point.x, point.y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.up();
  };
  report.desktopPlay = await playTest(page, 45, mouseDrop);
  check(report.desktopPlay.drops >= 45 && report.desktopPlay.phase === 0, `play-test: ${report.desktopPlay.drops} drops with the mouse, still playing`);
  check(report.desktopPlay.merges >= 15 && report.desktopPlay.largest >= 5, `play-test: ${report.desktopPlay.merges} merges, up to tier ${report.desktopPlay.largest}, score ${report.desktopPlay.score}`);
  check(report.desktopPlay.outside === 0, 'play-test: every fruit stays inside the jar');
  check(report.desktopPlay.worstSettledOverlap < 4, `play-test: fruits don't sink into each other (worst overlap ${report.desktopPlay.worstSettledOverlap.toFixed(2)})`);
  await page.waitForTimeout(3000);
  const settledA = await fruitsOf(page);
  await page.waitForTimeout(1000);
  const settledB = await fruitsOf(page);
  const settledMove = biggestMove(settledA, settledB);
  check(settledMove < 0.5, `play-test: a settled jar stays still (biggest move in 1 s: ${settledMove.toFixed(3)})`);
  check(worstOverlap(settledB) < 2, `play-test: no overlap at rest (${worstOverlap(settledB).toFixed(2)})`);
  const tiersShown = new Set(settledB.map(fruit => fruit.tier));
  check(tiersShown.size >= 5, `the jar shows ${tiersShown.size} kinds of fruit`);
  check(await game(page, 'return game.phase()') === 0, 'still playing (the screenshot shows a jar mid-game)');
  await page.mouse.move(...Object.values(await toPage(page, 260)));
  await page.waitForTimeout(300);
  await shot(page, 'fruit-merge-desktop.png');

  // ---------- frame times (a busy jar, dropping as it goes) ----------
  const busyPlay = async milliseconds => {
    const end = Date.now() + milliseconds;
    let turn = 0;
    while (Date.now() < end) {
      if (await game(page, 'return game.phase()') !== 0) await game(page, 'game.restart(99)');
      if (await game(page, 'return game.can_drop()')) { const fruits = await fruitsOf(page); await mouseDrop(chooseAim(fruits, await game(page, 'return game.held_tier()'), turn++)); }
      await page.waitForTimeout(120);
    }
  };
  await resetPerf(page);
  await busyPlay(5000);
  let perf = await readPerf(page);
  report.desktopPerf = { work: summarize(perf.work), frame: summarize(perf.frame), fruits: await game(page, 'return game.fruit_count()') };
  check(report.desktopPerf.work.p95 < 6 && report.desktopPerf.frame.average < 20, `desktop frame time with ${report.desktopPerf.fruits} fruits: work p95 ${report.desktopPerf.work.p95} ms, frame avg ${report.desktopPerf.frame.average} ms`);
  const cdpDesktop = await desktop.newCDPSession(page);
  await cdpDesktop.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await resetPerf(page);
  await busyPlay(5000);
  perf = await readPerf(page);
  report.slowCpu = { work: summarize(perf.work), frame: summarize(perf.frame) };
  await cdpDesktop.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  check(report.slowCpu.work.p95 < 16.7 && report.slowCpu.frame.average < 20, `4× slower CPU: work p95 ${report.slowCpu.work.p95} ms, frame avg ${report.slowCpu.frame.average} ms (60 fps)`);

  // ---------- merge sound ----------
  const tones = () => page.evaluate(() => window.__tones.map(tone => Math.round(tone.frequency)));
  const clearTones = () => page.evaluate(() => { window.__tones.length = 0; });
  // merge two fruits of `tier` by placing them one above the other
  const mergePair = async tier => {
    await game(page, `game.restart(4); game.debug_clear(); game.debug_spawn(value, 200, 672 - game.constructor.radius_of(value)); game.debug_spawn(value, 200, 672 - 3 * game.constructor.radius_of(value) - 20)`, tier);
    await waitFor(async () => await game(page, 'return game.merges()') >= 1, 3000);
    await page.waitForTimeout(300);
  };
  await clearTones();
  await mergePair(0);
  const cherryMerge = await tones();
  check(cherryMerge.length >= 2, `a merge plays its sound (${cherryMerge.length} tones: ${cherryMerge.join(', ')} Hz)`);
  check(await page.evaluate(() => window.__tones.every(tone => tone.state === 'running')), 'the merge sound plays on a running audio context (after the first click or key)');
  await clearTones();
  await mergePair(6);
  const peachMerge = await tones();
  check(peachMerge.length >= 2 && Math.max(...peachMerge) < Math.max(...cherryMerge), `bigger fruits merge with a lower pop (cherry ${Math.max(...cherryMerge)} Hz, peach ${Math.max(...peachMerge)} Hz)`);
  // a chain: two cherries merge into a strawberry on top of a strawberry, which merges again
  await clearTones();
  await game(page, 'game.restart(4); game.debug_clear(); game.debug_spawn(1, 200, 672 - 23); game.debug_spawn(0, 200, 672 - 46 - 17); game.debug_spawn(0, 200, 672 - 46 - 34 - 17 - 20)');
  check(await waitFor(async () => await game(page, 'return game.merges()') >= 2, 4000), 'a chain of two merges happens');
  await page.waitForTimeout(400);
  const chainTones = await tones();
  check(chainTones.length >= 4, `every merge in a chain plays (${chainTones.length} tones)`);
  await page.keyboard.press('m');
  await clearTones();
  await mergePair(2);
  check((await tones()).length === 0 && await page.getByTestId('mute').getAttribute('aria-pressed') === 'true', 'no merge sound while muted');
  await page.keyboard.press('m');

  // ---------- pause ----------
  await game(page, 'game.restart(8); game.debug_spawn(2, 200, 150)');
  await page.keyboard.press('p');
  check(await page.getByTestId('fruit-merge').getAttribute('data-paused') === 'true' && (await page.getByTestId('fruit-overlay').textContent()).includes('Paused'), 'P pauses');
  const pausedA = await fruitsOf(page);
  await page.waitForTimeout(500);
  check(biggestMove(pausedA, await fruitsOf(page)) === 0, 'nothing moves while paused');
  await page.getByTestId('fruit-controls-toggle').click();
  check(await page.getByTestId('fruit-pause-controls').isVisible(), 'the pause screen shows the controls card');
  await page.keyboard.press('p');
  await page.waitForTimeout(400);
  check(await page.getByTestId('fruit-merge').getAttribute('data-paused') === 'false' && (await fruitsOf(page))[0].y > pausedA[0].y + 20, 'P resumes and the fruit falls again');
  await page.getByTestId('fruit-pause').click();
  check(await page.getByTestId('fruit-merge').getAttribute('data-paused') === 'true', 'the Pause button pauses');
  await page.getByTestId('fruit-overlay').click({ position: { x: 20, y: 20 } });
  check(await page.getByTestId('fruit-merge').getAttribute('data-paused') === 'false', 'a tap on the pause screen resumes');

  // ---------- mute ----------
  const mutedBefore = await page.getByTestId('mute').getAttribute('aria-pressed');
  await page.keyboard.press('m');
  check(await page.getByTestId('mute').getAttribute('aria-pressed') !== mutedBefore, 'M toggles mute');
  await page.keyboard.press('m');

  // ---------- a jar comes back after a reload ----------
  await game(page, 'game.restart(12)');
  for (const x of [80, 200, 320]) { await waitUntilReady(page); await mouseDrop(x); }
  await page.waitForTimeout(1500);
  const beforeReload = await game(page, 'return { count: game.fruit_count(), score: game.score(), held: game.held_tier(), next: game.next_tier() }');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__fruitTest);
  const afterReload = await game(page, 'return { count: game.fruit_count(), score: game.score(), held: game.held_tier(), next: game.next_tier() }');
  check(JSON.stringify(afterReload) === JSON.stringify(beforeReload) && await page.getByTestId('fruit-restored').isVisible(),
    `a reload brings the jar back, paused (${afterReload.count} fruits, held ${afterReload.held}, next ${afterReload.next})`);
  await page.keyboard.press('p');

  // ---------- game over → play again ----------
  await game(page, 'game.restart(10); game.debug_set_merging(false); game.debug_spawn(10, 200, 554)');
  await page.waitForTimeout(1500);
  await game(page, 'game.debug_spawn(9, 200, 332)');
  await page.waitForTimeout(1500);
  const overEvents = collectEvents(page, 4500);
  await game(page, 'game.debug_spawn(8, 200, 40)');
  await page.waitForTimeout(1600);
  check(await phaseOf(page) === Phase.playing && await game(page, 'return game.over_seconds()') > 0, 'fruit over the line starts the 2 s warning (still playing)');
  await page.evaluate(() => window.__fruitTest.draw());
  await shot(page, 'fruit-merge-warning.png');
  const overFired = await overEvents;
  check((overFired & Events.warning) !== 0 && (overFired & Events.gameOver) !== 0, 'the warning sounds, then the game ends');
  check(await waitFor(async () => await phaseOf(page) === Phase.gameOver, 2000), 'game over after 2 s over the line');
  const overlay = await page.getByTestId('fruit-overlay').textContent();
  check(overlay.includes('Jar full!') && (await page.getByTestId('fruit-final-score').textContent()).includes('Score'), 'the game-over screen shows "Jar full!" and the score');
  await game(page, 'game.debug_set_merging(true)');
  await shot(page, 'fruit-merge-gameover.png');
  check(await page.evaluate(key => localStorage.getItem(key), SAVE_KEY) === null, 'the finished jar is not kept as a save');
  await page.getByTestId('fruit-play-again').click();
  check(await waitFor(async () => await phaseOf(page) === Phase.playing, 1000) && await game(page, 'return game.fruit_count() + game.score()') === 0, 'Play again empties the jar');

  // ---------- best score ----------
  await game(page, 'game.restart(3); game.debug_set_merging(false); game.debug_spawn(4, 100, 612); game.debug_spawn(4, 300, 612); game.debug_set_merging(true)');
  await game(page, 'game.debug_spawn(0, 60, 632); game.debug_spawn(0, 60, 592)');
  await page.waitForTimeout(800);
  const scoreNow = await game(page, 'return game.score()');
  // clear the jar (keeping the score) so the tower stacks the same way as the first time
  await game(page, 'game.debug_clear(); game.debug_set_merging(false); game.debug_spawn(10, 200, 554)');
  await page.waitForTimeout(1500);
  await game(page, 'game.debug_spawn(9, 200, 332)');
  await page.waitForTimeout(1500);
  await game(page, 'game.debug_spawn(8, 200, 40)');
  check(await waitFor(async () => await phaseOf(page) === Phase.gameOver, 6000), 'a second game over');
  await game(page, 'game.debug_set_merging(true)');
  const storedBest = Number(await page.evaluate(key => localStorage.getItem(key), BEST_KEY));
  check(scoreNow > 0 && storedBest >= scoreNow && await page.getByTestId('fruit-best').textContent() === String(storedBest), `the best score is saved and shown (${storedBest})`);
  await page.keyboard.press('Enter');
  check(await waitFor(async () => await phaseOf(page) === Phase.playing, 1000), 'Enter plays again');
  await desktop.close();

  // ---------- phone ----------
  for (const [label, viewport] of [['small phone', { width: 360, height: 740 }], ['landscape', { width: 844, height: 390 }], ['portrait', { width: 390, height: 844 }]]) {
    const phone = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const phonePage = await phone.newPage();
    watchErrors(phonePage);
    await openGame(phonePage);
    const box = await phonePage.getByTestId('fruit-canvas').boundingBox();
    const bar = await phonePage.locator('.fruit-merge__bar').boundingBox();
    check(await noOverflow(phonePage) && box.y + box.height <= viewport.height + 1 && box.width <= viewport.width && bar.y >= 0,
      `${label}: the game fits the screen (${Math.round(box.width)}×${Math.round(box.height)} at y ${Math.round(box.y)}), no sideways scroll`);
    if (label !== 'portrait') { await phone.close(); continue; }
    const cdp = await phone.newCDPSession(phonePage);
    await game(phonePage, 'game.restart(77)');
    const start = await toPage(phonePage, 120, 60);
    const end = await toPage(phonePage, 280, 60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x, y: start.y }] });
    check(Math.abs(await game(phonePage, 'return game.aim()') - 120) < 3 && await game(phonePage, 'return game.drops()') === 0, `${label}: a touch aims without dropping`);
    for (let step = 1; step <= 5; step++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + (end.x - start.x) * step / 5, y: start.y }] });
    check(await waitFor(async () => Math.abs(await game(phonePage, 'return game.aim()') - 280) < 3, 1000), `${label}: dragging moves the aim`);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    check(await game(phonePage, 'return game.drops()') === 1, `${label}: lifting the finger drops`);
    const touchDrop = async jarX => {
      const point = await toPage(phonePage, jarX, 60);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x - 20, y: point.y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    report.phonePlay = await playTest(phonePage, 40, touchDrop);
    check(report.phonePlay.drops >= 40 && report.phonePlay.phase === 0 && report.phonePlay.merges >= 10 && report.phonePlay.outside === 0 && report.phonePlay.worstSettledOverlap < 4,
      `${label}: touch play-test (${report.phonePlay.drops} drops, ${report.phonePlay.merges} merges, up to tier ${report.phonePlay.largest}, worst overlap ${report.phonePlay.worstSettledOverlap.toFixed(2)})`);
    await phonePage.waitForTimeout(2500);
    check(new Set((await fruitsOf(phonePage)).map(fruit => fruit.tier)).size >= 4, `${label}: several kinds of fruit in the jar`);
    await shot(phonePage, 'fruit-merge-mobile.png');
    await phone.close();
  }
} catch (error) {
  console.error(error);
  failures++;
}
await browser.close();
check(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
console.log(JSON.stringify(report));
console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
