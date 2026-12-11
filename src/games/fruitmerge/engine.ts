/** Loads the Fruit Merge wasm once (only when the game opens) and keeps its memory for zero-copy reads. */
import init, { FruitMerge } from '../../wasm/fruit_merge/fruit_merge.js';

let ready: Promise<WebAssembly.Memory> | null = null;
export const loadFruitMergeEngine = () => (ready ??= init().then(exports => exports.memory));
export { FruitMerge };

/** Mirrors wasm/fruit_merge/src/world.rs (checked by a test). Jar units: 400 wide, 672 tall, y grows downwards. */
export const JAR_WIDTH = 400;
export const JAR_HEIGHT = 672;
export const DANGER_Y = 132;
export const DROP_Y = 67.2;
export const TIER_COUNT = 11;
export const SPAWN_TIERS = 5;
export const RADII = [17, 23, 30, 37, 46, 56, 66, 77, 89, 102, 118] as const;
export const WATERMELON = TIER_COUNT - 1;
export const WATERMELON_BONUS = 100;
export const MAX_FRUITS = 128;
export const MAX_EFFECTS = 16;
export const GAME_OVER_SECONDS = 2;
export const DROP_COOLDOWN = 0.5;

export const enum Phase { Playing = 0, GameOver = 1 }

/** Event bits returned by advance(). Mirrors `events` in world.rs. */
export const Events = { drop: 1, merge: 2, watermelon: 4, gameOver: 8, bigMerge: 16, warning: 32, land: 64 } as const;

/** Points for merging two fruits of `tier`: the triangle numbers 1, 3, 6 … 66, and two watermelons add a bonus. */
export const mergePoints = (tier: number) => ((tier + 1) * (tier + 2)) / 2 + (tier === WATERMELON ? WATERMELON_BONUS : 0);

/** The render buffer layout. Mirrors `render_slot` in lib.rs (checked by a test). */
export const RenderSlot = {
  phase: 0, score: 1, heldTier: 2, nextTier: 3, aimX: 4, dropCooldown: 5, overSeconds: 6, fruitCount: 7, effectCount: 8,
  largestTier: 9, merges: 10, watermelons: 11, danger: 12,
  effects: 16, effectStride: 4,
  fruits: 16 + MAX_EFFECTS * 4, fruitStride: 7,
  length: 16 + MAX_EFFECTS * 4 + MAX_FRUITS * 7,
} as const;
/** Per merge this frame: x, y, tier of the two parts, points. */
export const EffectField = { x: 0, y: 1, tier: 2, points: 3 } as const;
/** Per fruit: x, y, radius (grows after a merge), tier, angle, id, age. */
export const FruitField = { x: 0, y: 1, radius: 2, tier: 3, angle: 4, id: 5, age: 6 } as const;

/**
 * A typed-array view straight onto wasm memory (no copying). Recreated only if the memory grew, which detaches the old buffer.
 */
export function createRenderView(memory: WebAssembly.Memory, game: FruitMerge): () => Float32Array {
  let buffer = memory.buffer;
  let view = new Float32Array(buffer, game.render_pointer(), RenderSlot.length);
  return () => {
    if (memory.buffer !== buffer) {
      buffer = memory.buffer;
      view = new Float32Array(buffer, game.render_pointer(), RenderSlot.length);
    }
    return view;
  };
}
