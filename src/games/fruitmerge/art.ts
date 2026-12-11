/**
 * Fruit Merge art, all drawn on canvas (no image files): eleven cute fruits with soft colours and little faces, a pale
 * glass jar on a warm cream background. Every fruit is pre-rendered once per size into a sprite and drawn rotated.
 */
import { RADII, TIER_COUNT } from './engine';

export interface FruitLook {
  name: string;
  /** the body colour (soft; every tier clearly apart from the others, checked by a test) */
  body: string;
  /** a deeper shade of the body, for its outline and details */
  shade: string;
}

/** Tier 0 … 10, smallest to biggest. */
export const FRUIT_LOOKS: readonly FruitLook[] = [
  { name: 'Cherry', body: '#ce5c72', shade: '#a84458' },
  { name: 'Strawberry', body: '#f08880', shade: '#cf6a64' },
  { name: 'Grape', body: '#b8a5e3', shade: '#9682c9' },
  { name: 'Lemon', body: '#f6e492', shade: '#d6c26c' },
  { name: 'Orange', body: '#f49e5c', shade: '#d27e40' },
  { name: 'Apple', body: '#b0d680', shade: '#8db862' },
  { name: 'Peach', body: '#f8cac0', shade: '#e0a698' },
  { name: 'Pineapple', body: '#eac856', shade: '#c9a63c' },
  { name: 'Coconut', body: '#a6806a', shade: '#86634f' },
  { name: 'Melon', body: '#b2e0d6', shade: '#8cc2b6' },
  { name: 'Watermelon', body: '#6ab280', shade: '#4f9266' },
];

const LEAF = '#8cc47a';
const LEAF_SHADE = '#6fa860';
const STEM = '#9a7a5c';
const FACE = '#5b4656';
const CHEEK = 'rgba(240,120,140,0.32)';

export const hexToRgb = (hex: string): [number, number, number] => {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};
const mix = (hex: string, toward: [number, number, number], amount: number) => {
  const [red, green, blue] = hexToRgb(hex);
  const blend = (from: number, to: number) => Math.round(from + (to - from) * amount);
  return `rgb(${blend(red, toward[0])},${blend(green, toward[1])},${blend(blue, toward[2])})`;
};

/** How far above and beside the round body a sprite reaches (leaves, stems, crowns), in radii. */
export const SPRITE_REACH = 1.6;

function leaf(context: CanvasRenderingContext2D, x: number, y: number, length: number, angle: number) {
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.fillStyle = LEAF;
  context.beginPath();
  context.moveTo(0, 0);
  context.quadraticCurveTo(length * 0.5, -length * 0.42, length, 0);
  context.quadraticCurveTo(length * 0.5, length * 0.42, 0, 0);
  context.fill();
  context.strokeStyle = LEAF_SHADE;
  context.lineWidth = Math.max(0.8, length * 0.07);
  context.beginPath();
  context.moveTo(length * 0.1, 0);
  context.lineTo(length * 0.85, 0);
  context.stroke();
  context.restore();
}

function stem(context: CanvasRenderingContext2D, radius: number, bend: number, height = 0.42) {
  context.strokeStyle = STEM;
  context.lineCap = 'round';
  context.lineWidth = Math.max(1, radius * 0.09);
  context.beginPath();
  context.moveTo(0, -radius * 0.86);
  context.quadraticCurveTo(radius * bend * 0.3, -radius * (0.9 + height * 0.6), radius * bend, -radius * (0.9 + height));
  context.stroke();
}

/** Things behind the body (they peek out around it). */
function drawBehind(context: CanvasRenderingContext2D, tier: number, radius: number, look: FruitLook) {
  if (tier === 0) {
    // a cherry: a long curved stem with a leaf
    context.strokeStyle = STEM;
    context.lineCap = 'round';
    context.lineWidth = Math.max(1.2, radius * 0.1);
    context.beginPath();
    context.moveTo(0, -radius * 0.8);
    context.quadraticCurveTo(radius * 0.1, -radius * 1.3, radius * 0.55, -radius * 1.5);
    context.stroke();
    leaf(context, radius * 0.5, -radius * 1.45, radius * 0.7, -0.35);
  } else if (tier === 3) {
    // a lemon's pointy ends
    context.fillStyle = look.body;
    for (const side of [-1, 1]) {
      context.beginPath();
      context.ellipse(side * radius * 0.96, 0, radius * 0.18, radius * 0.14, 0, 0, Math.PI * 2);
      context.fill();
    }
  } else if (tier === 7) {
    // a pineapple's leafy crown
    for (const [offset, height, lean] of [[-0.3, 0.36, -0.42], [0.3, 0.36, 0.42], [-0.13, 0.46, -0.16], [0.13, 0.46, 0.16], [0, 0.54, 0]]) {
      context.fillStyle = offset === 0 ? LEAF : LEAF_SHADE;
      context.beginPath();
      context.moveTo(radius * (offset - 0.13), -radius * 0.8);
      context.quadraticCurveTo(radius * (offset + lean * 0.4), -radius * (0.85 + height * 0.5), radius * (offset + lean * 0.45), -radius * (0.8 + height));
      context.quadraticCurveTo(radius * (offset + lean * 0.2 + 0.1), -radius * (0.85 + height * 0.4), radius * (offset + 0.13), -radius * 0.8);
      context.fill();
    }
  }
}

/** Patterns on the body (clipped to it). */
function drawPattern(context: CanvasRenderingContext2D, tier: number, radius: number, look: FruitLook) {
  const dot = (x: number, y: number, size: number) => { context.beginPath(); context.arc(x * radius, y * radius, size * radius, 0, Math.PI * 2); context.fill(); };
  switch (tier) {
    case 1: {
      // strawberry seeds
      context.fillStyle = 'rgba(255,236,180,0.85)';
      for (const [x, y] of [[-0.45, -0.1], [0, -0.2], [0.45, -0.1], [-0.25, 0.25], [0.25, 0.25], [0, 0.6], [-0.55, 0.4], [0.55, 0.4], [-0.6, -0.45], [0.6, -0.45]]) {
        context.beginPath();
        context.ellipse(x * radius, y * radius, radius * 0.045, radius * 0.07, 0, 0, Math.PI * 2);
        context.fill();
      }
      break;
    }
    case 2: {
      // a grape bunch: little round grapes
      context.strokeStyle = 'rgba(110,90,170,0.3)';
      context.lineWidth = Math.max(0.8, radius * 0.05);
      for (const [x, y] of [[-0.42, -0.35], [0.05, -0.5], [0.48, -0.25], [-0.55, 0.15], [0.5, 0.25], [-0.2, 0.55], [0.22, 0.58]]) {
        context.beginPath();
        context.arc(x * radius, y * radius, radius * 0.3, 0, Math.PI * 2);
        context.stroke();
      }
      break;
    }
    case 3: case 4: {
      // lemon and orange peel dimples
      context.fillStyle = tier === 3 ? 'rgba(200,170,80,0.28)' : 'rgba(200,110,50,0.25)';
      for (let index = 0; index < 14; index++) {
        const angle = index * 2.4;
        const distance = 0.25 + ((index * 37) % 10) / 16;
        dot(Math.cos(angle) * distance, Math.sin(angle) * distance, 0.035);
      }
      break;
    }
    case 5: {
      // an apple's dent by the stem
      context.strokeStyle = look.shade;
      context.lineWidth = Math.max(1, radius * 0.05);
      context.beginPath();
      context.arc(0, -radius * 1.05, radius * 0.32, Math.PI * 0.25, Math.PI * 0.75);
      context.stroke();
      break;
    }
    case 6: {
      // a peach's soft blush and crease
      const blush = context.createRadialGradient(-radius * 0.3, radius * 0.25, 0, -radius * 0.3, radius * 0.25, radius);
      blush.addColorStop(0, 'rgba(244,150,150,0.45)');
      blush.addColorStop(1, 'rgba(244,150,150,0)');
      context.fillStyle = blush;
      context.fillRect(-radius, -radius, radius * 2, radius * 2);
      context.strokeStyle = look.shade;
      context.lineWidth = Math.max(1, radius * 0.045);
      context.beginPath();
      context.moveTo(radius * 0.05, -radius * 0.95);
      context.quadraticCurveTo(-radius * 0.45, -radius * 0.2, -radius * 0.1, radius * 0.55);
      context.stroke();
      break;
    }
    case 7: {
      // pineapple crosshatch with little dots
      context.strokeStyle = 'rgba(170,125,40,0.45)';
      context.lineWidth = Math.max(1, radius * 0.04);
      context.beginPath();
      for (let offset = -2; offset <= 2; offset += 0.42) {
        context.moveTo((offset - 1.2) * radius, -1.2 * radius);
        context.lineTo((offset + 1.2) * radius, 1.2 * radius);
        context.moveTo((offset + 1.2) * radius, -1.2 * radius);
        context.lineTo((offset - 1.2) * radius, 1.2 * radius);
      }
      context.stroke();
      break;
    }
    case 8: {
      // coconut fibres
      context.strokeStyle = 'rgba(90,60,45,0.28)';
      context.lineWidth = Math.max(0.8, radius * 0.025);
      context.beginPath();
      for (let index = 0; index < 26; index++) {
        const angle = index * 2.39996;
        const distance = 0.2 + ((index * 53) % 17) / 22;
        const x = Math.cos(angle) * distance * radius, y = Math.sin(angle) * distance * radius;
        context.moveTo(x, y);
        context.lineTo(x + radius * 0.12, y + radius * 0.05);
      }
      context.stroke();
      break;
    }
    case 9: {
      // a melon's pale net
      context.strokeStyle = 'rgba(240,250,246,0.75)';
      context.lineWidth = Math.max(0.8, radius * 0.03);
      context.beginPath();
      for (let row = -3; row <= 3; row++) {
        for (let column = -3; column <= 3; column++) {
          const x = (column * 0.34 + (row % 2 ? 0.17 : 0)) * radius, y = row * 0.3 * radius;
          context.moveTo(x - radius * 0.12, y);
          context.quadraticCurveTo(x, y - radius * 0.1, x + radius * 0.12, y);
          context.moveTo(x, y);
          context.lineTo(x + radius * 0.02, y + radius * 0.15);
        }
      }
      context.stroke();
      break;
    }
    case 10: {
      // watermelon stripes
      context.fillStyle = 'rgba(60,120,80,0.5)';
      for (const offset of [-0.78, -0.4, 0, 0.4, 0.78]) {
        context.beginPath();
        context.moveTo(offset * radius, -radius * 1.05);
        for (let step = 0; step <= 8; step++) {
          const y = -1.05 + step * 0.2625;
          context.lineTo((offset + Math.sin(step * 1.3) * 0.05) * radius + radius * 0.06, y * radius);
        }
        for (let step = 8; step >= 0; step--) {
          const y = -1.05 + step * 0.2625;
          context.lineTo((offset + Math.sin(step * 1.3 + 0.8) * 0.05) * radius - radius * 0.06, y * radius);
        }
        context.closePath();
        context.fill();
      }
      break;
    }
    default:
      break;
  }
}

/** Things on top of the body that may stick out of it (caps, stems, leaves). */
function drawOnTop(context: CanvasRenderingContext2D, tier: number, radius: number) {
  switch (tier) {
    case 1: {
      // a strawberry's leafy cap
      context.fillStyle = LEAF;
      for (let index = 0; index < 5; index++) {
        const angle = -Math.PI / 2 + (index - 2) * 0.55;
        context.beginPath();
        context.moveTo(0, -radius * 0.78);
        context.quadraticCurveTo(Math.cos(angle - 0.25) * radius * 0.45, -radius * 0.78 + Math.sin(angle - 0.25) * radius * 0.2 + radius * 0.25,
          Math.cos(angle) * radius * 0.5, -radius * 0.78 - Math.sin(angle) * -radius * 0.05 + radius * 0.2);
        context.quadraticCurveTo(Math.cos(angle + 0.25) * radius * 0.3, -radius * 0.7, 0, -radius * 0.78);
        context.fill();
      }
      stem(context, radius, 0.1, 0.18);
      break;
    }
    case 2: stem(context, radius, 0.2, 0.25); break;
    case 4: leaf(context, radius * 0.05, -radius * 0.9, radius * 0.45, -0.5); break;
    case 5: stem(context, radius, 0.15, 0.3); leaf(context, radius * 0.1, -radius * 1.08, radius * 0.5, -0.45); break;
    case 6: leaf(context, radius * 0.08, -radius * 0.95, radius * 0.5, -0.6); break;
    case 9: case 10: stem(context, radius, 0.12, 0.14); break;
    default: break;
  }
}

function drawFace(context: CanvasRenderingContext2D, radius: number) {
  const eyeY = -radius * 0.02;
  context.fillStyle = CHEEK;
  for (const side of [-1, 1]) {
    context.beginPath();
    context.ellipse(side * radius * 0.42, radius * 0.18, radius * 0.13, radius * 0.08, 0, 0, Math.PI * 2);
    context.fill();
  }
  for (const side of [-1, 1]) {
    context.fillStyle = FACE;
    context.beginPath();
    context.ellipse(side * radius * 0.26, eyeY, radius * 0.075, radius * 0.1, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = 'rgba(255,255,255,0.9)';
    context.beginPath();
    context.arc(side * radius * 0.26 + radius * 0.025, eyeY - radius * 0.035, radius * 0.028, 0, Math.PI * 2);
    context.fill();
  }
  context.strokeStyle = FACE;
  context.lineCap = 'round';
  context.lineWidth = Math.max(1, radius * 0.045);
  context.beginPath();
  context.arc(0, radius * 0.1, radius * 0.12, Math.PI * 0.15, Math.PI * 0.85);
  context.stroke();
}

/** Draws one fruit centred on (0, 0) with the given radius in pixels. */
export function drawFruit(context: CanvasRenderingContext2D, tier: number, radius: number) {
  const look = FRUIT_LOOKS[tier];
  context.save();
  drawBehind(context, tier, radius, look);
  // the body: a soft light from the upper left
  const body = context.createRadialGradient(-radius * 0.35, -radius * 0.4, radius * 0.1, 0, 0, radius);
  body.addColorStop(0, mix(look.body, [255, 255, 255], 0.35));
  body.addColorStop(0.55, look.body);
  body.addColorStop(1, mix(look.body, hexToRgb(look.shade), 0.6));
  context.fillStyle = body;
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fill();
  context.save();
  context.clip();
  drawPattern(context, tier, radius, look);
  context.restore();
  // a soft outline so touching fruits read apart
  context.strokeStyle = look.shade;
  context.lineWidth = Math.max(1.2, radius * 0.06);
  context.beginPath();
  context.arc(0, 0, radius - context.lineWidth / 2, 0, Math.PI * 2);
  context.stroke();
  // a little shine
  context.fillStyle = 'rgba(255,255,255,0.45)';
  context.beginPath();
  context.ellipse(-radius * 0.42, -radius * 0.5, radius * 0.16, radius * 0.09, -0.7, 0, Math.PI * 2);
  context.fill();
  drawOnTop(context, tier, radius);
  drawFace(context, radius);
  context.restore();
}

/** Pre-rendered fruits for one drawing scale (pixels per jar unit). */
export interface FruitSprites { scale: number; canvases: HTMLCanvasElement[]; }

export function createFruitSprites(scale: number): FruitSprites {
  const canvases: HTMLCanvasElement[] = [];
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const radius = RADII[tier] * scale;
    const half = Math.ceil(radius * SPRITE_REACH);
    const canvas = document.createElement('canvas');
    canvas.width = half * 2;
    canvas.height = half * 2;
    const context = canvas.getContext('2d')!;
    context.translate(half, half);
    drawFruit(context, tier, radius);
    canvases.push(canvas);
  }
  return { scale, canvases };
}
