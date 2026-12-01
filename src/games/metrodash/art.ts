/**
 * Metro Dash's colours and pre-rendered sprites (all drawn in code: no image files). A soft night: an indigo sky with
 * stars and a moon, a quiet skyline with a few lit windows, warm street lamps along the platforms. Colours stay
 * pastel and low-contrast, never pitch black, so it is easy on the eyes.
 *
 * Lighting: every lit surface picks its colour from a pre-mixed ramp of LIGHT_LEVELS × FOG_LEVELS strings, so a frame
 * never builds colour strings. Level 0 is cool moonlight only; higher levels add warm lamp light. The scene works out
 * the level per face from the distance to the nearest lamps and the way the face points (tops catch the overhead
 * lamps most, sides least); the ramp's `factor` darkens sides and undersides further.
 */
export type RGB = readonly [number, number, number];

/** Night haze far down the line (a soft indigo, never black). */
export const HAZE: RGB = [64, 68, 112];
export const PALETTE = {
  skyTop: '#22284a', skyMiddle: '#30376a', skyHorizon: '#555889', horizonGlow: 'rgba(236,186,158,0.12)', moon: '#e6e0d2',
  skylineFar: '#353b6b', skylineNear: '#2c3260', skylineWindow: 'rgba(230,196,150,0.45)',
  ground: '#343858', groundNear: '#2f3352', ballast: '#383a56', sleeper: '#433e58', rail: '#596084', railShine: '#7c84a8',
  platform: '#3b4162', platformEdge: '#857a68', platformSide: '#31365a', pole: '#5a6386', lamp: '#d4c6a8',
  shadow: 'rgba(24, 22, 48, 0.28)',
};
/** Soft pastel train liveries (the fifth is the oncoming train: a warmer coral). */
export const TRAIN_COLORS: readonly RGB[] = [[143, 211, 193], [244, 169, 154], [185, 167, 230], [243, 212, 138], [238, 140, 124]];
export const BUILDING_COLORS: readonly RGB[] = [[242, 181, 160], [168, 213, 194], [246, 213, 142], [185, 198, 238], [231, 183, 212], [201, 228, 166], [244, 201, 168]];

export const rgb = ([red, green, blue]: RGB, factor = 1) =>
  `rgb(${Math.min(255, Math.round(red * factor))},${Math.min(255, Math.round(green * factor))},${Math.min(255, Math.round(blue * factor))})`;
/** The darkest any lit surface gets: a soft dusky blue-violet (never black). */
const DUSK: RGB = [36, 34, 66];
/**
 * A gentle tone curve for every scene colour: highlights above 160 are compressed, and the whole range is lifted toward
 * the dusk colour, so the night stays low-contrast and easy on the eyes (no near-black, no glaring whites).
 */
export const tone = (value: number, index: number) => {
  const compressed = value > 160 ? 160 + (value - 160) * 0.5 : value;
  return Math.round(DUSK[index] + compressed * (1 - DUSK[index] / 255) * 0.9);
};
/** `color` mixed toward the haze by `amount` (0 … 1), shaded by `factor`, through the soft tone curve. */
export function hazed(color: RGB, amount: number, factor = 1): string {
  const mix = (index: number) => tone(Math.min(255, color[index] * factor) * (1 - amount) + HAZE[index] * amount, index);
  return `rgb(${mix(0)},${mix(1)},${mix(2)})`;
}
export const FOG_LEVELS = 8;
/** Pre-mixed colour strings per haze level, so drawing never builds colour strings per frame. */
export function fogRamp(color: RGB, factor = 1, maxHaze = 0.75): string[] {
  return Array.from({ length: FOG_LEVELS }, (_, level) => hazed(color, (level / (FOG_LEVELS - 1)) * maxHaze, factor));
}

export const LIGHT_LEVELS = 7;
/** Moonlight: dim and a little blue. */
const MOONLIGHT: RGB = [0.27, 0.31, 0.54];
/** A soft warm lamp at full strength (added on top of the moonlight; gentle, so lit and unlit stay close). */
const LAMPLIGHT: RGB = [0.5, 0.4, 0.26];
/** Obstacles (trains, barriers, signs, ramps) stay solid and readable at every distance: at most this much haze… */
export const OBSTACLE_HAZE = 0.15;
/** …and never darker than this share of the lamp light, even halfway between two lamps. */
export const OBSTACLE_MIN_LIGHT = 0.5;
/**
 * A lit colour ramp: index `level * FOG_LEVELS + fog`. `minLight` (0 … 1) is the least lamp light the surface gets
 * (obstacles keep some, so they never sink into the dark between lamps).
 */
export function litRamp(color: RGB, factor = 1, maxHaze = 0.8, minLight = 0): string[] {
  const ramp: string[] = [];
  for (let level = 0; level < LIGHT_LEVELS; level++) {
    const lamp = minLight + (1 - minLight) * (level / (LIGHT_LEVELS - 1));
    const lit: RGB = [0, 1, 2].map(index => Math.min(255, color[index] * factor * (MOONLIGHT[index] + LAMPLIGHT[index] * lamp))) as unknown as RGB;
    for (let fog = 0; fog < FOG_LEVELS; fog++) ramp.push(hazed(lit, (fog / (FOG_LEVELS - 1)) * maxHaze));
  }
  return ramp;
}

export interface Sprites {
  coin: HTMLCanvasElement; magnet: HTMLCanvasElement; sneakers: HTMLCanvasElement; multiplier: HTMLCanvasElement; hoverboard: HTMLCanvasElement; sky: HTMLCanvasElement | null;
  /** soft radial glows, drawn additively ('lighter'): a lamp's halo, its pool of light on the ground, a coin's shine,
   *  red tail lights, white headlights and the cool follow light around the runner */
  halo: HTMLCanvasElement; pool: HTMLCanvasElement; beam: HTMLCanvasElement; coinGlow: HTMLCanvasElement; redGlow: HTMLCanvasElement; whiteGlow: HTMLCanvasElement; followGlow: HTMLCanvasElement;
}
export const SPRITE_SIZE = 96;

const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

function drawCoin(): HTMLCanvasElement {
  const canvas = canvasOf(SPRITE_SIZE, SPRITE_SIZE);
  const context = canvas.getContext('2d')!;
  const middle = SPRITE_SIZE / 2;
  context.fillStyle = '#d9a43c';
  context.beginPath(); context.arc(middle, middle, middle - 3, 0, Math.PI * 2); context.fill();
  const face = context.createRadialGradient(middle - 12, middle - 14, 4, middle, middle, middle - 8);
  face.addColorStop(0, '#fff3b8'); face.addColorStop(0.55, '#f7d26a'); face.addColorStop(1, '#eab04a');
  context.fillStyle = face;
  context.beginPath(); context.arc(middle, middle, middle - 9, 0, Math.PI * 2); context.fill();
  context.strokeStyle = '#d89b35'; context.lineWidth = 4;
  context.beginPath(); context.arc(middle, middle, middle - 20, 0, Math.PI * 2); context.stroke();
  // a little star stamped in the middle
  context.fillStyle = '#e3a43f';
  context.beginPath();
  for (let point = 0; point < 10; point++) {
    const radius = point % 2 === 0 ? 15 : 6.5;
    const angle = -Math.PI / 2 + (point * Math.PI) / 5;
    context.lineTo(middle + Math.cos(angle) * radius, middle + Math.sin(angle) * radius);
  }
  context.fill();
  context.fillStyle = 'rgba(255,250,235,0.5)';
  context.beginPath(); context.ellipse(middle - 14, middle - 18, 8, 4, -0.6, 0, Math.PI * 2); context.fill();
  return canvas;
}

/** A soft glowing bubble with an icon drawn by `icon` in a 96 × 96 box. */
function bubble(tint: string, icon: (context: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = canvasOf(SPRITE_SIZE, SPRITE_SIZE);
  const context = canvas.getContext('2d')!;
  const middle = SPRITE_SIZE / 2;
  const glow = context.createRadialGradient(middle, middle, 10, middle, middle, middle);
  glow.addColorStop(0, 'rgba(255,255,255,0.95)'); glow.addColorStop(0.7, tint); glow.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = glow;
  context.beginPath(); context.arc(middle, middle, middle, 0, Math.PI * 2); context.fill();
  context.strokeStyle = 'rgba(255,255,255,0.9)'; context.lineWidth = 3;
  context.beginPath(); context.arc(middle, middle, middle - 10, 0, Math.PI * 2); context.stroke();
  context.save();
  icon(context);
  context.restore();
  context.fillStyle = 'rgba(255,255,255,0.75)';
  context.beginPath(); context.ellipse(middle - 16, middle - 22, 10, 5, -0.6, 0, Math.PI * 2); context.fill();
  return canvas;
}

/** A radial glow: `color` (r, g, b) fading from `alpha` in the middle to nothing at the edge. */
function glow(color: RGB, alpha: number, size = 64, falloff = 0.45): HTMLCanvasElement {
  const canvas = canvasOf(size, size);
  const context = canvas.getContext('2d')!;
  const middle = size / 2;
  const gradient = context.createRadialGradient(middle, middle, 0, middle, middle, middle);
  const [red, green, blue] = color;
  gradient.addColorStop(0, `rgba(${red},${green},${blue},${alpha})`);
  gradient.addColorStop(falloff, `rgba(${red},${green},${blue},${(alpha * 0.4).toFixed(3)})`);
  gradient.addColorStop(1, `rgba(${red},${green},${blue},0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return canvas;
}

export function createSprites(): Sprites {
  return {
    halo: glow([226, 190, 146], 0.3, 128, 0.42),
    pool: glow([226, 176, 124], 0.4, 320, 0.62),
    beam: glow([236, 222, 196], 0.42, 256, 0.55),
    coinGlow: glow([236, 204, 140], 0.36, 48, 0.42),
    redGlow: glow([236, 120, 112], 0.5, 32, 0.4),
    whiteGlow: glow([240, 232, 212], 0.55, 48, 0.4),
    followGlow: glow([196, 206, 240], 0.2, 256, 0.55),
    coin: drawCoin(),
    magnet: bubble('rgba(240,140,140,0.55)', context => {
      context.lineCap = 'butt';
      context.lineWidth = 13;
      context.strokeStyle = '#e46f6f';
      context.beginPath(); context.arc(48, 46, 17, Math.PI, 0, false); context.stroke();
      context.beginPath(); context.moveTo(31, 46); context.lineTo(31, 64); context.moveTo(65, 46); context.lineTo(65, 64); context.stroke();
      context.strokeStyle = '#e8edf4';
      context.beginPath(); context.moveTo(31, 58); context.lineTo(31, 68); context.moveTo(65, 58); context.lineTo(65, 68); context.stroke();
    }),
    sneakers: bubble('rgba(150,220,140,0.55)', context => {
      context.fillStyle = '#7fcf74';
      context.beginPath();
      context.moveTo(22, 60); context.lineTo(26, 38); context.lineTo(42, 36); context.quadraticCurveTo(50, 52, 72, 54); context.quadraticCurveTo(78, 58, 76, 64); context.lineTo(22, 64);
      context.fill();
      context.fillStyle = '#ffffff';
      context.fillRect(22, 62, 55, 6);
      context.strokeStyle = '#ffffff'; context.lineWidth = 2.5;
      context.beginPath(); context.moveTo(36, 44); context.lineTo(44, 42); context.moveTo(38, 50); context.lineTo(48, 47); context.stroke();
      context.strokeStyle = '#f6d36b'; context.lineWidth = 3;
      context.beginPath(); context.moveTo(18, 30); context.lineTo(24, 22); context.moveTo(30, 26); context.lineTo(33, 17); context.stroke();
    }),
    multiplier: bubble('rgba(180,160,240,0.55)', context => {
      context.fillStyle = '#7d6bd0';
      context.font = '900 38px system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText('2×', 49, 51);
    }),
    hoverboard: bubble('rgba(130,200,240,0.55)', context => {
      context.translate(48, 50);
      context.rotate(-0.35);
      const board = context.createLinearGradient(-30, 0, 30, 0);
      board.addColorStop(0, '#6cc3f0'); board.addColorStop(1, '#b49af0');
      context.fillStyle = board;
      context.beginPath(); context.ellipse(0, 0, 32, 10, 0, 0, Math.PI * 2); context.fill();
      context.fillStyle = '#ffffff';
      context.fillRect(-14, -2, 28, 4);
      context.fillStyle = 'rgba(140,220,255,0.8)';
      context.beginPath(); context.ellipse(-18, 12, 6, 3, 0, 0, Math.PI * 2); context.ellipse(18, 12, 6, 3, 0, 0, Math.PI * 2); context.fill();
    }),
    sky: null,
  };
}

/** The night sky and the distant skyline, drawn once per canvas size (`margin` px wider each side for a little parallax). */
/** The night haze where the tracks meet the sky: a band fading downwards, pre-rendered so a frame just copies it. */
export function createHaze(width: number, bandHeight: number): HTMLCanvasElement {
  const canvas = canvasOf(width, Math.max(2, Math.ceil(bandHeight)));
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, 'rgba(84,86,134,0.85)'); gradient.addColorStop(1, 'rgba(84,86,134,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, canvas.height);
  return canvas;
}

/**
 * The backdrop: the night sky down to the horizon and the ground below it (a vertical gradient), pre-rendered once,
 * so a frame starts with one plain copy of it (filling half the screen with a gradient every frame is costly on slow
 * phones). The canvas is drawn one pixel up, so the horizon sits at row `horizonY + 1`.
 */
export function createSky(width: number, horizonY: number, margin: number, fullHeight: number): HTMLCanvasElement {
  const height = Math.max(2, Math.ceil(horizonY) + 2);
  const canvas = canvasOf(width + margin * 2, Math.max(height, Math.ceil(fullHeight) + 14));
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, PALETTE.skyTop); gradient.addColorStop(0.6, PALETTE.skyMiddle); gradient.addColorStop(1, PALETTE.skyHorizon);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, height);
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // stars: small, soft, a few brighter ones, thinning toward the city glow
  const starCount = Math.round((canvas.width * height) / 2600);
  for (let star = 0; star < starCount; star++) {
    const x = random() * canvas.width, y = Math.pow(random(), 1.6) * height * 0.8;
    const bright = random() < 0.12;
    context.fillStyle = `rgba(226,226,246,${(bright ? 0.5 : 0.18 + random() * 0.25) * (1 - y / height)})`;
    const size = bright ? 1.6 : 1;
    context.fillRect(x, y, size, size);
  }
  // the moon: a soft disc with a gentle halo
  const moonX = canvas.width * 0.74, moonY = height * 0.3, moonRadius = Math.max(10, height * 0.085);
  const halo = context.createRadialGradient(moonX, moonY, moonRadius * 0.8, moonX, moonY, moonRadius * 5);
  halo.addColorStop(0, 'rgba(226,222,246,0.18)'); halo.addColorStop(1, 'rgba(230,226,255,0)');
  context.fillStyle = halo;
  context.fillRect(0, 0, canvas.width, height);
  context.fillStyle = PALETTE.moon;
  context.beginPath(); context.arc(moonX, moonY, moonRadius, 0, Math.PI * 2); context.fill();
  context.fillStyle = 'rgba(200,196,220,0.35)';
  for (const [dx, dy, r] of [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.16], [-0.05, 0.4, 0.12]]) {
    context.beginPath(); context.arc(moonX + dx * moonRadius, moonY + dy * moonRadius, r * moonRadius, 0, Math.PI * 2); context.fill();
  }
  // a warm city glow low on the horizon
  const cityGlow = context.createLinearGradient(0, height * 0.55, 0, height);
  cityGlow.addColorStop(0, 'rgba(255,190,150,0)'); cityGlow.addColorStop(1, PALETTE.horizonGlow);
  context.fillStyle = cityGlow;
  context.fillRect(0, height * 0.55, canvas.width, height * 0.45);
  // two layers of tower silhouettes with a few lit windows
  for (const [color, minimum, maximum, step] of [[PALETTE.skylineFar, 0.1, 0.3, 26], [PALETTE.skylineNear, 0.05, 0.2, 34]] as const) {
    let x = -random() * step;
    while (x < canvas.width) {
      const towerWidth = step * (0.6 + random() * 0.9);
      const towerHeight = height * (minimum + random() * (maximum - minimum));
      context.fillStyle = color;
      context.fillRect(x, height - towerHeight, towerWidth, towerHeight);
      if (random() < 0.25) context.fillRect(x + towerWidth * 0.4, height - towerHeight - height * 0.04, towerWidth * 0.15, height * 0.04);
      context.fillStyle = PALETTE.skylineWindow;
      for (let wy = height - towerHeight + 4; wy < height - 3; wy += 6) {
        for (let wx = x + 3; wx < x + towerWidth - 4; wx += 5) if (random() < 0.1) context.fillRect(wx, wy, 2, 2);
      }
      x += towerWidth + random() * 6;
    }
  }
  // the ground, from a hazy indigo at the horizon to deep blue near the camera
  const groundTop = horizonY + 1;
  const ground = context.createLinearGradient(0, groundTop, 0, fullHeight + 1);
  ground.addColorStop(0, '#474b78'); ground.addColorStop(0.25, PALETTE.ground); ground.addColorStop(1, PALETTE.groundNear);
  context.fillStyle = ground;
  context.fillRect(0, groundTop, canvas.width, canvas.height - groundTop);
  return canvas;
}
