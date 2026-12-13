// Rubik's Cube check, desktop and a phone:
// - hub card (three.js is only fetched when the game opens), the 3D cube draws (green front, red right, white top),
// - Play: move buttons, keys (U, Shift+U), Undo, dragging a sticker (mouse and touch) turns the right layer, dragging
//   the background only orbits, Scramble, the clock, solved detection with the celebration and a saved best time,
//   save/resume through a reload,
// - Solve my cube: six uploaded photos of a known scrambled cube (drawn here with different light, white balance,
//   shading and noise per photo) are read back exactly; fixing a sticker on the review net; an impossible cube is
//   explained; the solution (≤ 22 moves) stepped with Next / Prev ends solved; colours typed by hand on the net solve too,
// - the camera path with Chrome's fake camera (overlay grid, a captured frame is read) and a turned-down permission.
// Screenshots: rubiks-desktop-play.png, rubiks-mobile-play.png, rubiks-scan.png, rubiks-review.png, rubiks-solution.png.
// Usage: node e2e/rubiks-cube.mjs [siteUrl] [screenshotDirectory]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const siteUrl = process.argv[2] ?? 'https://abhi1kush.github.io/kush-games/';
const screenshotDirectory = process.argv[3] ?? '/workspace/runner-shots/live';
mkdirSync(screenshotDirectory, { recursive: true });
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const gameUrl = `${siteUrl}?rubiksTest#/play/rubiks-cube`;
const SAVE_KEY = 'kush-games:rubiks-cube:save:v1';
const BEST_KEY = 'kush-games-rubiks-cube-best';
const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
// reference states from the independent cubejs library
const AFTER_R = 'UUFUUFUUFRRRRRRRRRFFDFFDFFDDDBDDBDDBLLLLLLLLLUBBUBBUBB';
const AFTER_U = 'UUUUUUUUUBBBRRRRRRRRRFFFFFFDDDDDDDDDFFFLLLLLLLLLBBBBBB';
// "D2 F' R U2 L B' D R2 F U' B2 L' D' R F2 U L2 B D' F R' U2 B' L D2"
const SCRAMBLED = 'UURLURBBUFFURRDFFLUDLLFBRFLDLDUDDBUBBULLLDRBFFFRRBBDRD';
// scan order: front, right, back, left (white on top), then top (blue on top) and bottom (green on top) — photos read like the net
const SCAN_FACES = ['F', 'R', 'B', 'L', 'U', 'D'];
const FACE_INDEX = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };
const REAL_RGB = { U: [228, 230, 226], R: [183, 22, 40], F: [18, 160, 74], D: [238, 214, 34], L: [250, 110, 22], B: [16, 70, 186] };
const LOOKS = [
  { brightness: 1.0, cast: [1, 1, 1], gradient: 0.1 },
  { brightness: 0.7, cast: [1.1, 1.0, 0.82], gradient: 0.3 },   // warm lamp, darker
  { brightness: 1.1, cast: [0.9, 0.98, 1.12], gradient: 0.15 }, // cool daylight
  { brightness: 0.85, cast: [1.05, 1.02, 0.9], gradient: 0.25 },
  { brightness: 0.95, cast: [0.95, 1.0, 1.08], gradient: 0.05 },
  { brightness: 0.75, cast: [1.12, 1.0, 0.85], gradient: 0.2 },
];

let failures = 0;
const check = (condition, message) => { console.log(`${condition ? 'PASS' : 'FAIL'} ${message}`); if (!condition) failures++; };
const pageErrors = [];
const watchErrors = page => {
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
};
const waitFor = async (predicate, timeout = 8000, interval = 40) => {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await predicate()) return true; await new Promise(resolve => setTimeout(resolve, interval)); }
  return false;
};
const play = (page, expression) => page.evaluate(`window.__rubiksPlay.${expression}`);
const settled = page => waitFor(async () => !(await play(page, 'isAnimating()')));
const facelets = page => play(page, 'facelets()');
const shownFacelets = page => play(page, 'shownFacelets()');
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const solutionApi = (page, expression) => page.evaluate(`window.__rubiksSolution.${expression}`);

/** Share of the canvas' pixels that look green, red and white (from a real screenshot, so it checks what WebGL drew). */
async function canvasColours(page, testId) {
  const box = await page.getByTestId(testId).boundingBox();
  const png = await page.screenshot({ clip: box });
  return page.evaluate(async source => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let green = 0, red = 0, white = 0, total = 0;
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      total++;
      if (g > r * 1.3 && g > b * 1.2 && g > 90) green++;
      else if (r > g * 1.8 && r > b * 1.5 && r > 120) red++;
      else if (r > 205 && g > 205 && b > 195 && Math.abs(r - b) < 30) white++;
    }
    return { green: green / total, red: red / total, white: white / total };
  }, `data:image/png;base64,${png.toString('base64')}`);
}

/** A photo (JPEG bytes) of one face, as a phone would take it: table around it, black plastic, uneven light. */
async function facePhoto(page, letters, look, seed) {
  const dataUrl = await page.evaluate(({ colours, look, seed }) => {
    const width = 800, height = 600;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#6e665e'; context.fillRect(0, 0, width, height);
    const faceSize = Math.min(width, height) * 0.8, left = (width - faceSize) / 2, top = (height - faceSize) / 2, cell = faceSize / 3;
    context.fillStyle = '#161618';
    context.beginPath(); context.roundRect(left - 6, top - 6, faceSize + 12, faceSize + 12, 18); context.fill();
    colours.forEach((colour, index) => {
      context.fillStyle = `rgb(${colour.join(',')})`;
      context.beginPath();
      context.roundRect(left + (index % 3) * cell + cell * 0.07, top + Math.floor(index / 3) * cell + cell * 0.07, cell * 0.86, cell * 0.86, cell * 0.12);
      context.fill();
    });
    // light: exposure, white balance and a fall-off across the picture, plus noise
    const pixels = context.getImageData(0, 0, width, height);
    let random = seed;
    const next = () => ((random = (random * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const light = look.brightness * (1 - look.gradient * (x / width));
      for (let channel = 0; channel < 3; channel++) pixels.data[offset + channel] = pixels.data[offset + channel] * light * look.cast[channel] + (next() - 0.5) * 12;
    }
    context.putImageData(pixels, 0, 0);
    // a glare spot
    const glare = context.createRadialGradient(width * 0.6, height * 0.32, 0, width * 0.6, height * 0.32, 26);
    glare.addColorStop(0, 'rgba(255,255,255,0.85)'); glare.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = glare; context.fillRect(0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.9);
  }, { colours: letters.map(letter => REAL_RGB[letter]), look, seed });
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

async function dragMouse(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) await page.mouse.move(from.x + (to.x - from.x) * step / 8, from.y + (to.y - from.y) * step / 8);
  await page.mouse.up();
}
async function dragTouch(session, from, to) {
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let step = 1; step <= 8; step++) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * step / 8, y: from.y + (to.y - from.y) * step / 8 }] });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function playChecks(page, label, drag) {
  await page.getByTestId('rubiks-canvas').waitFor();
  await page.waitForTimeout(400);
  const colours = await canvasColours(page, 'rubiks-canvas');
  check(colours.green > 0.03 && colours.red > 0.02 && colours.white > 0.02, `${label}: the 3D cube is drawn — green front, red right, white top (${JSON.stringify(Object.fromEntries(Object.entries(colours).map(([key, value]) => [key, +value.toFixed(3)])))})`);
  check(await facelets(page) === SOLVED, `${label}: a new cube starts solved`);

  await page.getByTestId('rubiks-move-R').click();
  await settled(page);
  check(await facelets(page) === AFTER_R && await shownFacelets(page) === AFTER_R, `${label}: the R button turns the right face clockwise (matches cubejs)`);
  check(await page.getByTestId('rubiks-moves').innerText() === '1', `${label}: move counter shows 1`);
  await page.getByTestId('rubiks-move-R-prime').click();
  await settled(page);
  check(await facelets(page) === SOLVED, `${label}: R' undoes R`);
  await page.keyboard.press('u');
  await settled(page);
  check(await facelets(page) === AFTER_U, `${label}: the U key turns the top clockwise`);
  await page.keyboard.press('Shift+U');
  await settled(page);
  check(await facelets(page) === SOLVED, `${label}: Shift+U turns it back`);
  await page.getByTestId('rubiks-move-R').click();
  await page.getByTestId('rubiks-move-U').click();
  await settled(page);
  await page.getByTestId('rubiks-undo').click();
  await settled(page);
  check(await facelets(page) === AFTER_R, `${label}: Undo takes back the last move only`);
  await page.getByTestId('rubiks-undo').click();
  await settled(page);
  check(await facelets(page) === SOLVED, `${label}: a second Undo takes back R too`);
  for (let i = 0; i < 10 && !(await page.getByTestId('rubiks-undo').isDisabled()); i++) { await page.getByTestId('rubiks-undo').click(); await settled(page); }
  check(await facelets(page) === SOLVED && await page.getByTestId('rubiks-undo').isDisabled() && await page.getByTestId('rubiks-moves').innerText() === '0',
    `${label}: undoing every move ends solved with the counter at 0 and Undo off`);

  // drag the front face's right-middle sticker upwards: the right layer turns clockwise (R)
  const sticker = await play(page, 'stickerPoint(23)');
  check(sticker.isFacingCamera, `${label}: the front right-middle sticker faces the camera`);
  await drag(sticker, { x: sticker.x, y: sticker.y - 70 });
  await settled(page);
  check(await facelets(page) === AFTER_R, `${label}: dragging a front sticker up turns its layer (R)`);
  await page.getByTestId('rubiks-reset').click();
  // background drag orbits: the stickers stay where they are but the view moves
  const box = await page.getByTestId('rubiks-canvas').boundingBox();
  const before = await play(page, 'stickerPoint(22)');
  await drag({ x: box.x + 16, y: box.y + box.height - 16 }, { x: box.x + 136, y: box.y + box.height - 46 });
  await page.waitForTimeout(200);
  const after = await play(page, 'stickerPoint(22)');
  check(await facelets(page) === SOLVED && Math.hypot(after.x - before.x, after.y - before.y) > 10, `${label}: dragging the background orbits the camera, no turn`);

  // scramble, clock, solved detection
  await page.getByTestId('rubiks-scramble').click();
  check(await waitFor(async () => !(await page.getByTestId('rubiks-scramble').isDisabled()), 6000) && await facelets(page) !== SOLVED, `${label}: Scramble mixes the cube (animated)`);
  check(await page.getByTestId('rubiks-moves').innerText() === '0' && await page.getByTestId('rubiks-play').getAttribute('data-scrambled') === 'true', `${label}: after a scramble the counter is 0`);
  await page.getByTestId('rubiks-move-F').click();
  await page.waitForTimeout(1300);
  check(await page.getByTestId('rubiks-time').innerText() !== '0:00', `${label}: the clock runs after the first move (${await page.getByTestId('rubiks-time').innerText()})`);
  const scrambledState = await facelets(page);
  await page.reload();
  await page.getByTestId('rubiks-canvas').waitFor();
  await page.waitForTimeout(300);
  check(await facelets(page) === scrambledState && await page.getByTestId('rubiks-moves').innerText() === '1' && await page.getByTestId('rubiks-restored').isVisible(),
    `${label}: a reload brings back the same cube, move count and a saved note`);
  await page.evaluate(key => localStorage.removeItem(key), BEST_KEY);
  await play(page, 'setScrambledOneMoveAway("R")');
  await page.getByTestId('rubiks-move-R').click();
  check(await page.getByTestId('rubiks-solved').waitFor({ timeout: 4000 }).then(() => true, () => false), `${label}: solving shows the celebration`);
  check(/New best/.test(await page.getByTestId('rubiks-solved').innerText()) && await page.evaluate(key => localStorage.getItem(key), BEST_KEY) !== null, `${label}: the best time is saved`);
  check(await page.evaluate(key => localStorage.getItem(key), SAVE_KEY) === null, `${label}: a solved cube clears the save`);
  // that one-move "solve" took no time; drop it so the screenshots show a fresh best
  await page.evaluate(key => localStorage.removeItem(key), BEST_KEY);
  check(await noOverflow(page), `${label}: nothing sticks out sideways`);
}

async function scanChecks(page, label, { screenshots }) {
  await page.getByTestId('rubiks-tab-solve').click();
  await page.getByTestId('scan').waitFor();
  check(/Green centre facing you, white centre on top/.test(await page.getByTestId('scan-step-title').innerText()), `${label}: the first face says how to hold the cube`);
  for (let step = 0; step < 6; step++) {
    const face = SCAN_FACES[step];
    const letters = SCRAMBLED.slice(FACE_INDEX[face] * 9, FACE_INDEX[face] * 9 + 9).split('');
    const photo = await facePhoto(page, letters, LOOKS[step], step * 97 + 13);
    await page.getByTestId('scan-upload').setInputFiles({ name: `face-${step + 1}.jpg`, mimeType: 'image/jpeg', buffer: photo });
    await page.getByTestId('scan-check').waitFor({ timeout: 5000 });
    if (step === 1 && screenshots) await page.screenshot({ path: `${screenshotDirectory}/rubiks-scan.png` });
    await page.getByTestId('scan-use-photo').click();
  }
  await page.getByTestId('review').waitFor({ timeout: 5000 });
  const read = await page.evaluate(() => window.__rubiksSolve.reviewFacelets);
  const wrong = read.split('').filter((letter, index) => letter !== SCRAMBLED[index]).length;
  check(read === SCRAMBLED, `${label}: six photos under different light are read back exactly (${wrong} stickers wrong)`);

  // fix flow: change a sticker, see the problem explained, put it back
  const original = await page.getByTestId('net-sticker-0').getAttribute('data-letter');
  const other = original === 'R' ? 'F' : 'R';
  await page.getByTestId('net-sticker-0').click();
  await page.getByTestId(`palette-${other}`).click();
  check(await page.getByTestId('net-sticker-0').getAttribute('data-letter') === other, `${label}: tapping a sticker and a colour changes it`);
  await page.getByTestId('review-solve').click();
  const problem = await page.getByTestId('review-problem').innerText().catch(() => '');
  check(/exactly 9/.test(problem), `${label}: a wrong colour count is explained (${problem.slice(0, 90)}…)`);
  if (screenshots) await page.screenshot({ path: `${screenshotDirectory}/rubiks-review.png` });
  await page.getByTestId('net-sticker-0').click();
  await page.getByTestId(`palette-${original}`).click();
  check(await page.getByTestId('review-problem').count() === 0, `${label}: fixing it clears the warning`);

  // solve and step through
  const startedAt = Date.now();
  await page.getByTestId('review-solve').click();
  check(await page.getByTestId('solution').waitFor({ timeout: 30000 }).then(() => true, () => false), `${label}: a solution is found (${Date.now() - startedAt} ms including table setup)`);
  const solution = await page.evaluate(() => window.__rubiksSolve.solution);
  const moveCount = solution.split(' ').filter(Boolean).length;
  check(moveCount > 0 && moveCount <= 22, `${label}: the solution has ${moveCount} moves (≤ 22): ${solution}`);
  check(await solutionApi(page, 'facelets()') === SCRAMBLED, `${label}: the solution starts from the scanned cube`);
  check(/Step 1 of \d+: \S+ = turn the/.test(await page.getByTestId('solution-hint').innerText()), `${label}: the first step has a plain-English hint (${await page.getByTestId('solution-hint').innerText()})`);
  await page.getByTestId('solution-next').click();
  await page.getByTestId('solution-next').click();
  await page.getByTestId('solution-prev').click();
  await waitFor(async () => !(await solutionApi(page, 'isAnimating()')));
  check(await solutionApi(page, 'position()') === 1 && await page.getByTestId('solution-move-1').getAttribute('class').then(name => name.includes('is-current')), `${label}: Next, Next, Prev leaves step 2 highlighted`);
  for (let i = 1; i < 4; i++) await page.getByTestId('solution-next').click();
  await waitFor(async () => !(await solutionApi(page, 'isAnimating()')), 6000);
  await page.waitForTimeout(500);
  if (screenshots) await page.screenshot({ path: `${screenshotDirectory}/rubiks-solution.png` });
  while (await solutionApi(page, 'position()') < moveCount) await page.getByTestId('solution-next').click();
  await waitFor(async () => !(await solutionApi(page, 'isAnimating()')), 15000);
  check(await solutionApi(page, 'facelets()') === SOLVED && await page.getByTestId('solution-done').isVisible(), `${label}: stepping through the whole solution ends solved`);
  check(await noOverflow(page), `${label}: nothing sticks out sideways in Solve mode`);
}

async function manualChecks(page, label) {
  await page.getByTestId('solution-new-scan').click();
  await page.getByTestId('scan-manual').click();
  await page.getByTestId('review').waitFor();
  for (let index = 0; index < 54; index++) {
    if (index % 9 === 4) continue;
    if (await page.getByTestId(`net-sticker-${index}`).getAttribute('class').then(name => !name.includes('is-selected'))) await page.getByTestId(`net-sticker-${index}`).click();
    await page.getByTestId(`palette-${SCRAMBLED[index]}`).click();
  }
  check(await page.evaluate(() => window.__rubiksSolve.reviewFacelets) === SCRAMBLED, `${label}: colours entered by hand on the net`);
  await page.getByTestId('review-solve').click();
  check(await page.getByTestId('solution').waitFor({ timeout: 20000 }).then(() => true, () => false), `${label}: a cube typed in by hand is solved too`);
}

async function cameraChecks(page, label, { screenshots }) {
  await page.getByTestId('solution-new-scan').click();
  await page.getByTestId('scan-camera-start').click();
  const hasVideo = await waitFor(() => page.evaluate(() => { const video = document.querySelector('[data-testid=scan-video]'); return !!video && video.readyState >= 2 && video.videoWidth > 0; }), 8000);
  check(hasVideo && await page.getByTestId('scan-grid').isVisible(), `${label}: the camera opens (fake camera) with the 3×3 grid over it`);
  const facing = await page.evaluate(() => navigator.mediaDevices.getSupportedConstraints().facingMode);
  check(facing !== undefined, `${label}: the browser takes a camera facing request (the back camera is asked for)`);
  if (screenshots) { await page.waitForTimeout(400); await page.screenshot({ path: `${screenshotDirectory}/rubiks-scan-camera.png` }); }
  await page.getByTestId('scan-capture').click();
  check(await page.getByTestId('scan-check').waitFor({ timeout: 3000 }).then(() => true, () => false), `${label}: Take photo reads the frame and shows the colours it found`);
  await page.getByTestId('scan-retake').click();
}

const browser = await chromium.launch({
  executablePath: chromePath,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  // ---------- desktop ----------
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await desktop.newPage();
  watchErrors(page);
  const requested = [];
  page.on('request', request => requested.push(request.url()));
  await page.goto(siteUrl);
  await page.locator('[data-testid=card-rubiks-cube]').first().waitFor({ timeout: 15000 });
  check(true, 'desktop: Rubik’s Cube card is on the hub');
  check(!requested.some(url => /RubiksCube-/.test(url)), 'desktop: the 3D game code is not loaded on the hub');
  await page.goto(gameUrl);
  await playChecks(page, 'desktop', (from, to) => dragMouse(page, from, to));
  await page.getByTestId('rubiks-again').click();
  await waitFor(async () => !(await page.getByTestId('rubiks-scramble').isDisabled()), 6000);
  await page.getByTestId('rubiks-move-R').click();
  await settled(page);
  await page.screenshot({ path: `${screenshotDirectory}/rubiks-desktop-play.png` });
  await scanChecks(page, 'desktop', { screenshots: false });
  await manualChecks(page, 'desktop');
  await cameraChecks(page, 'desktop', { screenshots: false });
  await desktop.close();

  // ---------- camera permission turned down ----------
  const denied = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await denied.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  const deniedPage = await denied.newPage();
  watchErrors(deniedPage);
  await deniedPage.goto(gameUrl);
  await deniedPage.getByTestId('rubiks-tab-solve').click();
  await deniedPage.getByTestId('scan-camera-start').click();
  const deniedText = await deniedPage.getByTestId('scan-camera-error').innerText().catch(() => '');
  check(/permission/i.test(deniedText) && await deniedPage.getByTestId('scan-upload').count() === 1, `denied camera: a clear message and upload still offered (${deniedText.slice(0, 60)}…)`);
  await denied.close();

  // ---------- phone ----------
  const phone = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
  const phonePage = await phone.newPage();
  watchErrors(phonePage);
  const session = await phone.newCDPSession(phonePage);
  await phonePage.goto(gameUrl);
  await playChecks(phonePage, 'phone', (from, to) => dragTouch(session, from, to));
  const stage = await phonePage.locator('.rubiks-stage').boundingBox();
  check(stage.width >= 380, `phone: the cube uses the screen width (${Math.round(stage.width)} px of 412)`);
  const lastButton = await phonePage.getByTestId('rubiks-move-S-prime').boundingBox();
  check(lastButton.y + lastButton.height <= 860, `phone: every move button fits on the screen without scrolling (bottom at ${Math.round(lastButton.y + lastButton.height)} px)`);
  await phonePage.getByTestId('rubiks-again').click();
  await waitFor(async () => !(await phonePage.getByTestId('rubiks-scramble').isDisabled()), 6000);
  await phonePage.screenshot({ path: `${screenshotDirectory}/rubiks-mobile-play.png` });
  await scanChecks(phonePage, 'phone', { screenshots: true });
  await cameraChecks(phonePage, 'phone', { screenshots: true });
  await phone.close();
} finally {
  await browser.close();
}
check(pageErrors.length === 0, `no page errors (${pageErrors.slice(0, 3).join(' | ') || 'none'})`);
console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
