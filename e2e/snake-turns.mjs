// Snake clockwise / anticlockwise turns: Q / E keys, the on-screen ↺ Anticlockwise and ↻ Clockwise buttons (mouse and
// touch), turns relative to the last queued turn (rapid presses make a U-turn, never a reverse into itself), the queue
// limit, turning before Start, and the existing arrow / WASD / D-pad / swipe controls still working. Also checks that the
// buttons are visible, labelled and don't cover the board on desktop, portrait phone and landscape phone.
// Usage: node e2e/snake-turns.mjs [siteUrl] [screenshotDirectory]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const siteUrl = process.argv[2] ?? 'https://abhi1kush.github.io/kush-games/';
const screenshotDirectory = process.argv[3] ?? '/workspace/runner-shots/live';
mkdirSync(screenshotDirectory, { recursive: true });
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const gameUrl = `${siteUrl}#/play/snake`;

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
const attribute = (page, name) => page.getByTestId('snake-board').getAttribute(name);
const headOf = async page => (await attribute(page, 'data-head')).split(',').map(Number);
const statusOf = page => attribute(page, 'data-status');
const waitFor = async (predicate, timeout = 6000, interval = 20) => {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await predicate()) return true; await new Promise(resolve => setTimeout(resolve, interval)); }
  return false;
};
/** Wait until the head has moved `count` cells, recording the direction of each move. */
async function recordMoves(page, count) {
  const moves = [];
  let previousHead = await headOf(page);
  const finished = await waitFor(async () => {
    const head = await headOf(page);
    if (head[0] !== previousHead[0] || head[1] !== previousHead[1]) {
      const deltaX = head[0] - previousHead[0], deltaY = head[1] - previousHead[1];
      moves.push(Math.abs(deltaX) > 5 || Math.abs(deltaY) > 5 ? 'wrap'
        : deltaX === 1 ? 'right' : deltaX === -1 ? 'left' : deltaY === 1 ? 'down' : 'up');
      previousHead = head;
    }
    return moves.length >= count;
  });
  return finished ? moves : [...moves, 'timeout'];
}
const sameMoves = (actual, expected) => actual.length === expected.length && actual.every((move, index) => move === expected[index]);

async function openGame(browser, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  watchErrors(page);
  await page.goto(gameUrl, { waitUntil: 'networkidle' });
  await page.getByTestId('snake-board').waitFor();
  return { context, page };
}
async function startWithButton(page) {
  await page.getByTestId('snake-start-button').click();
  await waitFor(async () => (await statusOf(page)) === 'running');
}
const boxes = page => page.evaluate(() => {
  const rect = selector => { const box = document.querySelector(selector)?.getBoundingClientRect(); return box ? { top: box.top, bottom: box.bottom, left: box.left, right: box.right, width: box.width, height: box.height } : null; };
  const stage = document.querySelector('.player__stage');
  return {
    board: rect('.snake-game__board'), anticlockwise: rect('[data-testid="snake-turn-anticlockwise"]'), clockwise: rect('[data-testid="snake-turn-clockwise"]'),
    dpad: rect('.snake-game__dpad'), dpadButtons: [...document.querySelectorAll('.snake-game__dpad button')].map(button => button.getBoundingClientRect().toJSON()),
    labels: [...document.querySelectorAll('.snake-game__turn-button')].map(button => button.innerText.replace(/\s+/g, ' ').trim()),
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth || (stage ? stage.scrollWidth > stage.clientWidth : false),
    verticalScroll: stage ? stage.scrollHeight - stage.clientHeight : 0,
  };
});
const overlaps = (first, second) => first.left < second.right && second.left < first.right && first.top < second.bottom && second.top < first.bottom;
const onScreen = (box, viewport) => box && box.width > 0 && box.left >= 0 && box.right <= viewport.width && box.top >= 0 && box.bottom <= viewport.height;

const browser = await chromium.launch({ executablePath: chromePath });

// ---------- Desktop: keyboard ----------
{
  const viewport = { width: 1280, height: 800 };
  const { context, page } = await openGame(browser, { viewport });
  const layout = await boxes(page);
  check(onScreen(layout.anticlockwise, viewport) && onScreen(layout.clockwise, viewport), `desktop: both turn buttons on screen ${JSON.stringify([layout.anticlockwise, layout.clockwise])}`);
  check(!overlaps(layout.anticlockwise, layout.board) && !overlaps(layout.clockwise, layout.board), 'desktop: turn buttons do not cover the board');
  check(layout.anticlockwise.right <= layout.board.left && layout.clockwise.left >= layout.board.right, 'desktop: anticlockwise button left of the board, clockwise right of it');
  check(layout.labels.some(label => label.includes('↺') && label.includes('Anticlockwise')) && layout.labels.some(label => label.includes('↻') && label.includes('Clockwise')), `desktop: buttons labelled ${JSON.stringify(layout.labels)}`);
  check(!layout.horizontalOverflow, 'desktop: no horizontal overflow');
  const helpText = await page.locator('.snake-game__help').innerText();
  check(/Q.*E.*anticlockwise.*clockwise/i.test(helpText), `desktop: help text mentions Q / E ("${helpText}")`);
  await page.screenshot({ path: `${screenshotDirectory}/snake-turns-desktop-start.png` });

  // E before Start turns and starts the game.
  await page.keyboard.press('e');
  check(await waitFor(async () => (await statusOf(page)) === 'running'), 'E before Start starts the game');
  let moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['down']), `E from facing right → moves down (${moves})`);
  await page.keyboard.press('q');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['right']), `Q from facing down → moves right (${moves})`);
  await page.keyboard.press('Q');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['up']), `Shift+Q from facing right → moves up (${moves})`);
  await page.keyboard.press('E');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['right']), `Shift+E from facing up → moves right (${moves})`);

  // Rapid presses: two E → down then left (U-turn), still alive.
  await page.keyboard.press('e');
  await page.keyboard.press('e');
  moves = await recordMoves(page, 2);
  check(sameMoves(moves, ['down', 'left']) && (await statusOf(page)) === 'running', `rapid E, E → down, left, alive (${moves})`);
  // Rapid E, Q cancels: down then right.
  await page.keyboard.press('e');
  await page.keyboard.press('q');
  moves = await recordMoves(page, 2);
  check(sameMoves(moves, ['up', 'left']) && (await statusOf(page)) === 'running', `rapid E, Q from facing left → up, left (E and Q cancel), alive (${moves})`);

  // Existing keys unchanged: arrows and WASD, reverse ignored.
  await page.keyboard.press('ArrowUp');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['up']), `ArrowUp still steers (${moves})`);
  await page.keyboard.press('ArrowDown');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['up']), `ArrowDown (reverse) still ignored (${moves})`);
  await page.keyboard.press('a');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['left']), `A still steers left (${moves})`);
  await page.keyboard.press('s');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['down']), `S still steers down (${moves})`);
  await page.keyboard.press('d');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['right']), `D still steers right (${moves})`);
  await page.keyboard.press('w');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['up']), `W still steers up (${moves})`);
  await page.keyboard.press(' ');
  check(await waitFor(async () => (await statusOf(page)) === 'paused'), 'Space still pauses');
  await page.keyboard.press('e');
  await page.keyboard.press(' ');
  check(await waitFor(async () => (await statusOf(page)) === 'running'), 'Space still resumes');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['right']), `E while paused is applied on resume: up → right (${moves})`);

  // Mouse clicks on the buttons.
  await page.getByTestId('snake-turn-clockwise').click();
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['down']), `click Clockwise from facing right → down (${moves})`);
  await page.getByTestId('snake-turn-anticlockwise').click();
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['right']), `click Anticlockwise from facing down → right (${moves})`);
  await page.screenshot({ path: `${screenshotDirectory}/snake-turns-desktop.png` });
  await context.close();
}

// ---------- Portrait phone: touch ----------
{
  const viewport = { width: 390, height: 844 };
  const { context, page } = await openGame(browser, { viewport, hasTouch: true, isMobile: true });
  const layout = await boxes(page);
  check(onScreen(layout.anticlockwise, viewport) && onScreen(layout.clockwise, viewport), 'phone: both turn buttons on screen');
  check(!overlaps(layout.anticlockwise, layout.board) && !overlaps(layout.clockwise, layout.board), 'phone: turn buttons do not cover the board');
  check(!overlaps(layout.anticlockwise, layout.dpad) && !overlaps(layout.clockwise, layout.dpad), 'phone: turn buttons do not cover the D-pad');
  check(layout.anticlockwise.top >= layout.dpad.bottom, 'phone portrait: turn buttons sit below the D-pad');
  check(layout.anticlockwise.height >= 44 && layout.clockwise.height >= 44, `phone: turn buttons are large enough to tap (${layout.anticlockwise.height}px)`);
  check(!layout.horizontalOverflow && layout.verticalScroll <= 0, `phone: no overflow (vertical scroll ${layout.verticalScroll})`);
  await page.screenshot({ path: `${screenshotDirectory}/snake-turns-mobile-start.png` });

  await startWithButton(page);
  await page.getByTestId('snake-turn-clockwise').tap();
  let moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['down']), `phone: tap Clockwise → down (${moves})`);
  await page.getByTestId('snake-turn-clockwise').tap();
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['left']), `phone: tap Clockwise again → left (${moves})`);
  await page.getByTestId('snake-turn-anticlockwise').tap();
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['down']), `phone: tap Anticlockwise → down (${moves})`);
  // Rapid taps: anticlockwise twice → right then up.
  await page.getByTestId('snake-turn-anticlockwise').tap();
  await page.getByTestId('snake-turn-anticlockwise').tap();
  moves = await recordMoves(page, 2);
  check(sameMoves(moves, ['right', 'up']) && (await statusOf(page)) === 'running', `phone: rapid Anticlockwise ×2 → right, up, alive (${moves})`);

  // D-pad still works.
  await page.locator('.snake-game__dpad-right').tap();
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['right']), `phone: D-pad ▶ still steers (${moves})`);
  await page.locator('.snake-game__dpad-down').tap();
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['down']), `phone: D-pad ▼ still steers (${moves})`);

  // Swipe still works: swipe left on the board.
  const board = layout.board;
  const swipeY = board.top + board.height / 2;
  const cdp = await context.newCDPSession(page);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: swipeY }] });
  await touch('touchStart', board.left + board.width * 0.7);
  for (let stepIndex = 1; stepIndex <= 5; stepIndex++) await touch('touchMove', board.left + board.width * 0.7 - stepIndex * 12);
  await touch('touchEnd');
  moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['left']), `phone: swipe left still steers (${moves})`);
  await page.screenshot({ path: `${screenshotDirectory}/snake-turns-mobile.png` });
  await context.close();
}

// ---------- Small portrait and landscape phones: layout only ----------
for (const [name, viewport] of [['small phone', { width: 360, height: 640 }], ['landscape phone', { width: 844, height: 390 }]]) {
  const { context, page } = await openGame(browser, { viewport, hasTouch: true, isMobile: true });
  const layout = await boxes(page);
  check(onScreen(layout.anticlockwise, viewport) && onScreen(layout.clockwise, viewport), `${name}: both turn buttons on screen`);
  check(!overlaps(layout.anticlockwise, layout.board) && !overlaps(layout.clockwise, layout.board), `${name}: turn buttons do not cover the board`);
  check(!layout.dpadButtons.some(button => overlaps(layout.anticlockwise, button) || overlaps(layout.clockwise, button)), `${name}: turn buttons do not cover the D-pad buttons`);
  check(!layout.horizontalOverflow && layout.verticalScroll <= 0, `${name}: no overflow (vertical scroll ${layout.verticalScroll})`);
  await startWithButton(page);
  await page.getByTestId('snake-turn-anticlockwise').tap();
  const moves = await recordMoves(page, 1);
  check(sameMoves(moves, ['up']), `${name}: tap Anticlockwise → up (${moves})`);
  await page.screenshot({ path: `${screenshotDirectory}/snake-turns-${name.replace(' ', '-')}.png` });
  await context.close();
}

check(pageErrors.length === 0, `no page errors ${pageErrors.join(' | ')}`);
await browser.close();
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
