/**
 * Draws Fruit Merge: a cream background, a glass jar, the danger line, the fruit waiting to drop with a faint guide,
 * every fruit (from the wasm render buffer, rotated as it rolls), the jar's glass walls in front and the pops and
 * "+points" of merges. The jar sits at the bottom of the stage and is centred across it; a taller stage (phones held
 * upright) just shows more sky above it.
 */
import { createFruitSprites, FRUIT_LOOKS, type FruitSprites } from './art';
import { DANGER_Y, DROP_COOLDOWN, DROP_Y, FruitField, JAR_HEIGHT, JAR_WIDTH, Phase, RADII, RenderSlot, TIER_COUNT } from './engine';

/** The part of the world that is always visible, in jar units: the jar plus a margin for its walls. */
export const VIEW = { left: -22, top: -4, width: JAR_WIDTH + 44, height: JAR_HEIGHT + 30 } as const;
/** The glass is drawn outside the jar's inside edges, so it never covers a fruit touching a wall. */
const WALL = 9;
/** Rounded bottom corners; no bigger than the smallest fruit, so a fruit in a corner is never cut by the glass. */
const CORNER = 16;
const MAX_PARTICLES = 160;
const MAX_POPUPS = 12;
const MAX_RINGS = 12;

interface Particle { x: number; y: number; velocityX: number; velocityY: number; life: number; size: number; color: string; }
interface Popup { x: number; y: number; life: number; text: string; color: string; }
interface Ring { x: number; y: number; life: number; radius: number; color: string; }

export interface FruitScene {
  resize(cssWidth: number, cssHeight: number, pixelRatio: number): void;
  /** A merge into `tier` at (x, y) worth `points`: a ring, a burst of juice drops and a "+points" popup. */
  addMerge(x: number, y: number, tier: number, points: number): void;
  /** Moves the effects on (also while the game is over, so the last pops finish). */
  update(seconds: number): void;
  draw(render: Float32Array, timeSeconds: number): void;
  /** Jar x under a point on the canvas (css pixels from its left edge). */
  jarXAt(cssX: number): number;
}

export function createFruitScene(canvas: HTMLCanvasElement): FruitScene {
  const context = canvas.getContext('2d')!;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let cssScale = 1;
  let cssOffsetX = 0;
  let sprites: FruitSprites | null = null;
  let background: HTMLCanvasElement | null = null;
  let foreground: HTMLCanvasElement | null = null;
  const particles: Particle[] = [];
  const popups: Popup[] = [];
  const rings: Ring[] = [];

  const newLayer = () => {
    const layer = document.createElement('canvas');
    layer.width = canvas.width;
    layer.height = canvas.height;
    return layer;
  };
  /** The jar outline `inset` units outside its inside edges (open at the top). */
  const traceJar = (paint: CanvasRenderingContext2D, inset: number) => {
    const corner = CORNER + inset;
    paint.beginPath();
    paint.moveTo(-inset, 8);
    paint.lineTo(-inset, JAR_HEIGHT + inset - corner);
    paint.quadraticCurveTo(-inset, JAR_HEIGHT + inset, corner - inset, JAR_HEIGHT + inset);
    paint.lineTo(JAR_WIDTH + inset - corner, JAR_HEIGHT + inset);
    paint.quadraticCurveTo(JAR_WIDTH + inset, JAR_HEIGHT + inset, JAR_WIDTH + inset, JAR_HEIGHT + inset - corner);
    paint.lineTo(JAR_WIDTH + inset, 8);
  };

  const paintLayers = () => {
    const layer = newLayer();
    const paint = layer.getContext('2d')!;
    const sky = paint.createLinearGradient(0, 0, 0, layer.height);
    sky.addColorStop(0, '#fdf4e8');
    sky.addColorStop(1, '#f5e4d6');
    paint.fillStyle = sky;
    paint.fillRect(0, 0, layer.width, layer.height);
    // soft polka dots
    paint.fillStyle = 'rgba(232,196,176,0.28)';
    const spacing = 38 * scale;
    for (let row = 0; row * spacing < layer.height + spacing; row++) {
      for (let column = 0; column * spacing < layer.width + spacing; column++) {
        paint.beginPath();
        paint.arc(column * spacing + (row % 2 ? spacing / 2 : 0), row * spacing, 2.4 * scale, 0, Math.PI * 2);
        paint.fill();
      }
    }
    paint.setTransform(scale, 0, 0, scale, offsetX, offsetY);
    // the inside of the jar: pale glass
    const glass = paint.createLinearGradient(0, 0, JAR_WIDTH, 0);
    glass.addColorStop(0, 'rgba(236,246,250,0.75)');
    glass.addColorStop(0.5, 'rgba(250,253,254,0.6)');
    glass.addColorStop(1, 'rgba(228,240,246,0.75)');
    traceJar(paint, 0);
    paint.closePath();
    paint.fillStyle = glass;
    paint.fill();
    background = layer;

    // the glass walls, drawn in front of the fruit
    const front = newLayer();
    const glassPaint = front.getContext('2d')!;
    glassPaint.setTransform(scale, 0, 0, scale, offsetX, offsetY);
    traceJar(glassPaint, WALL / 2);
    glassPaint.lineJoin = 'round';
    glassPaint.lineCap = 'round';
    glassPaint.lineWidth = WALL;
    glassPaint.strokeStyle = 'rgba(190,212,224,0.95)';
    glassPaint.stroke();
    traceJar(glassPaint, WALL * 0.3);
    glassPaint.lineWidth = 2;
    glassPaint.strokeStyle = 'rgba(255,255,255,0.85)';
    glassPaint.stroke();
    // the rim
    glassPaint.fillStyle = '#c6dae4';
    for (const x of [-WALL - 4, JAR_WIDTH - WALL + 4]) {
      glassPaint.beginPath();
      glassPaint.roundRect(x, 0, WALL * 2, 10, 5);
      glassPaint.fill();
    }
    // a faint shine down the glass
    glassPaint.fillStyle = 'rgba(255,255,255,0.22)';
    glassPaint.beginPath();
    glassPaint.roundRect(12, 140, 8, JAR_HEIGHT - 200, 4);
    glassPaint.fill();
    foreground = front;
  };

  const toPixels = () => context.setTransform(scale, 0, 0, scale, offsetX, offsetY);

  const drawFruitAt = (tier: number, x: number, y: number, radius: number, angle: number, alpha = 1) => {
    if (!sprites || tier < 0 || tier >= TIER_COUNT) return;
    const sprite = sprites.canvases[tier];
    const size = radius / RADII[tier];
    const cos = Math.cos(angle) * size, sin = Math.sin(angle) * size;
    context.globalAlpha = alpha;
    context.setTransform(cos, sin, -sin, cos, x * scale + offsetX, y * scale + offsetY);
    context.drawImage(sprite, -sprite.width / 2, -sprite.height / 2);
    context.globalAlpha = 1;
  };

  return {
    resize(cssWidth, cssHeight, pixelRatio) {
      canvas.width = Math.max(1, Math.round(cssWidth * pixelRatio));
      canvas.height = Math.max(1, Math.round(cssHeight * pixelRatio));
      cssScale = Math.min(cssWidth / VIEW.width, cssHeight / VIEW.height);
      cssOffsetX = (cssWidth - VIEW.width * cssScale) / 2 - VIEW.left * cssScale;
      scale = cssScale * pixelRatio;
      offsetX = cssOffsetX * pixelRatio;
      offsetY = (cssHeight - (VIEW.top + VIEW.height) * cssScale) * pixelRatio;
      if (!sprites || Math.abs(sprites.scale - scale) > 0.001) sprites = createFruitSprites(scale);
      paintLayers();
    },

    jarXAt(cssX) { return (cssX - cssOffsetX) / cssScale; },

    addMerge(x, y, tier, points) {
      const look = FRUIT_LOOKS[Math.min(tier, TIER_COUNT - 1)];
      const radius = RADII[Math.min(tier, TIER_COUNT - 1)];
      if (rings.length >= MAX_RINGS) rings.shift();
      rings.push({ x, y, life: 1, radius, color: look.shade });
      const count = Math.min(10 + tier * 2, 28);
      for (let index = 0; index < count; index++) {
        if (particles.length >= MAX_PARTICLES) particles.shift();
        const angle = (index / count) * Math.PI * 2 + Math.random() * 0.4;
        const speed = 90 + Math.random() * 140 + tier * 12;
        particles.push({ x: x + Math.cos(angle) * radius * 0.6, y: y + Math.sin(angle) * radius * 0.6, velocityX: Math.cos(angle) * speed,
          velocityY: Math.sin(angle) * speed - 60, life: 1, size: 3 + Math.random() * 3 + tier * 0.3, color: index % 3 ? look.body : '#ffffff' });
      }
      if (popups.length >= MAX_POPUPS) popups.shift();
      popups.push({ x, y: y - radius * 0.3, life: 1, text: `+${points}`, color: look.shade });
    },

    update(seconds) {
      for (let index = particles.length - 1; index >= 0; index--) {
        const particle = particles[index];
        particle.life -= seconds * 1.6;
        if (particle.life <= 0) { particles.splice(index, 1); continue; }
        particle.velocityY += 520 * seconds;
        particle.velocityX *= 1 - 2 * seconds;
        particle.x += particle.velocityX * seconds;
        particle.y += particle.velocityY * seconds;
      }
      for (let index = popups.length - 1; index >= 0; index--) {
        popups[index].life -= seconds * 0.9;
        popups[index].y -= 46 * seconds;
        if (popups[index].life <= 0) popups.splice(index, 1);
      }
      for (let index = rings.length - 1; index >= 0; index--) {
        rings[index].life -= seconds * 3;
        if (rings[index].life <= 0) rings.splice(index, 1);
      }
    },

    draw(render, timeSeconds) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      if (background) context.drawImage(background, 0, 0);
      else context.clearRect(0, 0, canvas.width, canvas.height);

      const isPlaying = render[RenderSlot.phase] === Phase.Playing;
      const overSeconds = render[RenderSlot.overSeconds];
      const danger = render[RenderSlot.danger];

      // the danger line: faint while safe, rose and pulsing as fruit nears it, faster the longer fruit stays over it
      toPixels();
      const pulse = overSeconds > 0 ? 0.5 + 0.5 * Math.sin(timeSeconds * (8 + overSeconds * 8)) : 0.5 + 0.5 * Math.sin(timeSeconds * 4);
      const strength = overSeconds > 0 ? 1 : danger;
      if (overSeconds > 0) {
        context.fillStyle = `rgba(240,150,160,${0.08 + 0.1 * pulse})`;
        context.fillRect(0, 8, JAR_WIDTH, DANGER_Y - 8);
      }
      context.setLineDash([12, 9]);
      context.lineDashOffset = -timeSeconds * 14;
      context.lineWidth = 3;
      context.strokeStyle = `rgba(${Math.round(200 + 34 * strength)},${Math.round(180 - 70 * strength)},${Math.round(186 - 60 * strength)},${0.45 + 0.5 * strength * pulse})`;
      context.beginPath();
      context.moveTo(4, DANGER_Y);
      context.lineTo(JAR_WIDTH - 4, DANGER_Y);
      context.stroke();
      context.setLineDash([]);

      // the fruit waiting to drop and a faint guide straight down
      const heldTier = render[RenderSlot.heldTier];
      const aimX = render[RenderSlot.aimX];
      if (isPlaying && heldTier >= 0) {
        const cooldown = render[RenderSlot.dropCooldown];
        const readiness = Math.max(0, 1 - cooldown / DROP_COOLDOWN);
        const radius = RADII[heldTier] * (0.55 + 0.45 * readiness);
        if (cooldown <= 0) {
          context.setLineDash([4, 10]);
          context.lineDashOffset = 0;
          context.lineWidth = 2;
          context.strokeStyle = 'rgba(160,140,170,0.35)';
          context.beginPath();
          context.moveTo(aimX, DROP_Y + radius + 6);
          context.lineTo(aimX, JAR_HEIGHT - 4);
          context.stroke();
          context.setLineDash([]);
        }
        drawFruitAt(heldTier, aimX, DROP_Y, radius, 0, 0.35 + 0.65 * readiness);
      }

      // every fruit in the jar (leaves and stems that turn into a wall are tucked behind the glass)
      const count = render[RenderSlot.fruitCount];
      context.save();
      toPixels();
      context.beginPath();
      context.rect(0, -VIEW.height, JAR_WIDTH, JAR_HEIGHT + VIEW.height);
      context.clip();
      for (let index = 0; index < count; index++) {
        const base = RenderSlot.fruits + index * RenderSlot.fruitStride;
        drawFruitAt(render[base + FruitField.tier], render[base + FruitField.x], render[base + FruitField.y], render[base + FruitField.radius], render[base + FruitField.angle]);
      }
      context.restore();
      context.setTransform(1, 0, 0, 1, 0, 0);
      if (foreground) context.drawImage(foreground, 0, 0);

      // merge pops
      toPixels();
      for (const ring of rings) {
        context.globalAlpha = ring.life * 0.7;
        context.strokeStyle = ring.color;
        context.lineWidth = 3 + 4 * ring.life;
        context.beginPath();
        context.arc(ring.x, ring.y, ring.radius * (1.25 - 0.45 * ring.life), 0, Math.PI * 2);
        context.stroke();
      }
      for (const particle of particles) {
        context.globalAlpha = Math.min(1, particle.life * 1.5);
        context.fillStyle = particle.color;
        context.beginPath();
        context.arc(particle.x, particle.y, particle.size * (0.5 + 0.5 * particle.life), 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.lineJoin = 'round';
      for (const popup of popups) {
        context.globalAlpha = Math.min(1, popup.life * 2);
        context.font = `900 ${Math.round(22 + 6 * (1 - popup.life))}px system-ui, sans-serif`;
        context.lineWidth = 5;
        context.strokeStyle = 'rgba(255,255,255,0.9)';
        context.strokeText(popup.text, popup.x, popup.y);
        context.fillStyle = popup.color;
        context.fillText(popup.text, popup.x, popup.y);
      }
      context.globalAlpha = 1;
    },
  };
}
