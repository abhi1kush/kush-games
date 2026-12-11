// Fruit Merge rules through the real wasm (the same .wasm the site ships), plus the art palette.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as fruitMergeModule from '../../wasm/fruit_merge/fruit_merge.js';
import { FRUIT_LOOKS, hexToRgb } from './art';
import {
  createRenderView, DANGER_Y, DROP_Y, EffectField, Events, FruitField, GAME_OVER_SECONDS, JAR_HEIGHT, JAR_WIDTH, MAX_FRUITS, mergePoints, Phase, RADII,
  RenderSlot, SPAWN_TIERS, TIER_COUNT, WATERMELON, WATERMELON_BONUS,
} from './engine';
import { VIEW } from './scene';

const { FruitMerge } = fruitMergeModule;
type Game = InstanceType<typeof FruitMerge>;
const wasmPath = new URL('../../wasm/fruit_merge/fruit_merge_bg.wasm', import.meta.url);
let memory: WebAssembly.Memory;

beforeAll(() => { memory = fruitMergeModule.initSync({ module: readFileSync(wasmPath) }).memory; });

/** Runs `seconds` of play at 60 fps; returns every event bit that fired. */
function play(game: Game, seconds: number) {
  let fired = 0;
  for (let frame = 0; frame < Math.round(seconds * 60); frame++) fired |= game.advance(1 / 60);
  return fired;
}
const fruitsOf = (render: Float32Array) => Array.from({ length: render[RenderSlot.fruitCount] }, (_, index) => {
  const base = RenderSlot.fruits + index * RenderSlot.fruitStride;
  return { x: render[base + FruitField.x], y: render[base + FruitField.y], radius: render[base + FruitField.radius], tier: render[base + FruitField.tier] };
});

describe('Fruit Merge engine mirror', () => {
  it('the wasm stays under 40 KB', () => {
    expect(readFileSync(wasmPath).length).toBeLessThan(40 * 1024);
  });

  it('constants and the render layout match the Rust side', () => {
    expect(FruitMerge.render_length()).toBe(RenderSlot.length);
    expect(FruitMerge.jar_width()).toBe(JAR_WIDTH);
    expect(FruitMerge.jar_height()).toBe(JAR_HEIGHT);
    expect(FruitMerge.danger_y()).toBe(DANGER_Y);
    expect(FruitMerge.drop_y()).toBeCloseTo(DROP_Y, 4);
    expect(FruitMerge.tier_count()).toBe(TIER_COUNT);
    expect(FruitMerge.spawn_tiers()).toBe(SPAWN_TIERS);
    RADII.forEach((radius, tier) => expect(FruitMerge.radius_of(tier)).toBe(radius));
    for (let tier = 1; tier < TIER_COUNT; tier++) expect(RADII[tier]).toBeGreaterThan(RADII[tier - 1]);
    // the jar view shows the whole jar
    expect(VIEW.left).toBeLessThan(0);
    expect(VIEW.left + VIEW.width).toBeGreaterThan(JAR_WIDTH);
    expect(VIEW.top + VIEW.height).toBeGreaterThan(JAR_HEIGHT);

    const game = new FruitMerge(5);
    const view = createRenderView(memory, game);
    game.debug_spawn(3, 120, 300);
    game.debug_spawn(7, 280, 400);
    const render = view();
    expect(render[RenderSlot.phase]).toBe(Phase.Playing);
    expect(render[RenderSlot.fruitCount]).toBe(2);
    expect(fruitsOf(render)).toEqual([{ x: 120, y: 300, radius: RADII[3], tier: 3 }, { x: 280, y: 400, radius: RADII[7], tier: 7 }]);
    expect(render[RenderSlot.heldTier]).toBe(game.held_tier());
    expect(render[RenderSlot.nextTier]).toBe(game.next_tier());
    game.set_aim(150);
    expect(view()[RenderSlot.aimX]).toBe(150);
    game.free();
  });
});

describe('Fruit Merge rules', () => {
  it('scores the triangle numbers per merge, plus a bonus for two watermelons', () => {
    expect(Array.from({ length: TIER_COUNT }, (_, tier) => mergePoints(tier))).toEqual([1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66 + WATERMELON_BONUS]);
    for (let tier = 0; tier < TIER_COUNT; tier++) expect(FruitMerge.merge_points(tier)).toBe(mergePoints(tier));
  });

  it('only the five smallest fruits are ever handed out, and all five come up', () => {
    const seen = new Set<number>();
    const game = new FruitMerge(1);
    for (let round = 0; round < 60; round++) {
      game.restart(round * 7919 + 1);
      for (let drop = 0; drop < 8; drop++) {
        seen.add(game.held_tier());
        seen.add(game.next_tier());
        game.set_aim(40 + ((drop * 97) % 320));
        game.debug_ready();
        expect(game.drop_fruit()).toBe(true);
        game.debug_clear();
      }
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
    game.free();
  });

  it('the next fruit becomes the one in hand, and a drop waits for the cool-down', () => {
    const game = new FruitMerge(77);
    const next = game.next_tier();
    expect(game.drop_fruit()).toBe(true);
    expect(game.held_tier()).toBe(next);
    expect(game.drop_fruit()).toBe(false);
    expect(play(game, 1) & Events.land).toBeTruthy();
    expect(game.drop_fruit()).toBe(true);
    expect(game.drops()).toBe(2);
    game.free();
  });

  it('two of the same fruit merge into the next one where they touch, and score', () => {
    const game = new FruitMerge(3);
    const view = createRenderView(memory, game);
    game.debug_spawn(2, 200, JAR_HEIGHT - RADII[2]);
    play(game, 0.3);
    game.debug_spawn(2, 200, 250);
    let fired = 0;
    let effect: number[] | null = null;
    for (let frame = 0; frame < 120 && !effect; frame++) {
      fired |= game.advance(1 / 60);
      const render = view();
      if (render[RenderSlot.effectCount] > 0) effect = Array.from(render.subarray(RenderSlot.effects, RenderSlot.effects + RenderSlot.effectStride));
    }
    expect(effect).not.toBeNull();
    expect(fired & Events.merge).toBeTruthy();
    expect(effect![EffectField.tier]).toBe(2);
    expect(effect![EffectField.points]).toBe(mergePoints(2));
    expect(effect![EffectField.x]).toBeCloseTo(200, 0);
    expect(Math.abs(effect![EffectField.y] - (JAR_HEIGHT - 2 * RADII[2]))).toBeLessThan(3);
    play(game, 1);
    const fruits = fruitsOf(view());
    expect(fruits).toHaveLength(1);
    expect(fruits[0].tier).toBe(3);
    expect(fruits[0].radius).toBe(RADII[3]);
    expect(game.score()).toBe(mergePoints(2));
    expect(game.merges()).toBe(1);
    expect(game.largest_tier()).toBe(3);
    game.free();
  });

  it('different fruits never merge', () => {
    const game = new FruitMerge(4);
    for (let tier = 0; tier < 5; tier++) game.debug_spawn(tier, 200, JAR_HEIGHT - 40 - tier * 90);
    play(game, 3);
    expect(game.fruit_count()).toBe(5);
    expect(game.merges()).toBe(0);
    expect(game.score()).toBe(0);
    game.free();
  });

  it('two watermelons clear away for the bonus', () => {
    const game = new FruitMerge(6);
    game.debug_spawn(WATERMELON, 120, JAR_HEIGHT - RADII[WATERMELON]);
    game.debug_spawn(WATERMELON, 290, JAR_HEIGHT - RADII[WATERMELON] - 60);
    const fired = play(game, 1.5);
    expect(fired & Events.watermelon).toBeTruthy();
    expect(game.fruit_count()).toBe(0);
    expect(game.watermelons()).toBe(1);
    expect(game.score()).toBe(66 + WATERMELON_BONUS);
    game.free();
  });

  it('fruit over the line for 2 s ends the game; a restart empties the jar', () => {
    const game = new FruitMerge(10);
    game.debug_set_merging(false);
    let fired = 0;
    for (const [tier, y] of [[10, JAR_HEIGHT - 118], [9, JAR_HEIGHT - 340], [8, 40]]) { game.debug_spawn(tier, 200, y); fired |= play(game, 1.5); }
    // a moment over the line is only a warning
    expect(fired & Events.warning).toBeTruthy();
    const view = createRenderView(memory, game);
    expect(view()[RenderSlot.danger]).toBe(1);
    let seconds = 4.5;
    while (game.phase() === Phase.Playing && seconds < 10) { fired |= game.advance(1 / 60); seconds += 1 / 60; }
    expect(game.phase()).toBe(Phase.GameOver);
    expect(fired & Events.gameOver).toBeTruthy();
    expect(game.over_seconds()).toBeGreaterThanOrEqual(GAME_OVER_SECONDS - 0.01);
    expect(game.drop_fruit()).toBe(false);
    expect(game.advance(1 / 60)).toBe(0);
    game.restart(11);
    expect(game.phase()).toBe(Phase.Playing);
    expect(game.fruit_count()).toBe(0);
    expect(game.score()).toBe(0);
    expect(game.can_drop()).toBe(true);
    game.free();
  });

  it('a jar of random drops keeps every fruit inside and never overfills', () => {
    const game = new FruitMerge(2026);
    const view = createRenderView(memory, game);
    for (let drop = 0; drop < 400 && game.phase() === Phase.Playing; drop++) {
      game.set_aim(30 + ((drop * 131) % 340));
      game.drop_fruit();
      play(game, 0.55);
      const fruits = fruitsOf(view());
      expect(fruits.length).toBeLessThanOrEqual(MAX_FRUITS);
      for (const fruit of fruits) {
        expect(fruit.x - fruit.radius).toBeGreaterThan(-0.5);
        expect(fruit.x + fruit.radius).toBeLessThan(JAR_WIDTH + 0.5);
        expect(fruit.y + fruit.radius).toBeLessThan(JAR_HEIGHT + 0.5);
      }
    }
    expect(game.merges()).toBeGreaterThan(10);
    expect(game.phase()).toBe(Phase.GameOver);
    game.free();
  });
});

describe('Fruit Merge art', () => {
  const toLab = (hex: string) => {
    const linear = hexToRgb(hex).map(value => { const unit = value / 255; return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4; });
    const [red, green, blue] = linear;
    const x = (0.4124 * red + 0.3576 * green + 0.1805 * blue) / 0.95047;
    const y = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const z = (0.0193 * red + 0.1192 * green + 0.9505 * blue) / 1.08883;
    const curve = (value: number) => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116);
    return [116 * curve(y) - 16, 500 * (curve(x) - curve(y)), 200 * (curve(y) - curve(z))];
  };

  it('has eleven fruits, each a clearly different soft colour', () => {
    expect(FRUIT_LOOKS).toHaveLength(TIER_COUNT);
    const labs = FRUIT_LOOKS.map(look => toLab(look.body));
    for (let first = 0; first < labs.length; first++) {
      const [lightness, greenRed, blueYellow] = labs[first];
      // soft: not too dark, not neon
      expect(lightness, FRUIT_LOOKS[first].name).toBeGreaterThan(50);
      expect(Math.hypot(greenRed, blueYellow), FRUIT_LOOKS[first].name).toBeLessThan(60);
      for (let second = first + 1; second < labs.length; second++) {
        const distance = Math.hypot(...labs[first].map((value, index) => value - labs[second][index]));
        expect(distance, `${FRUIT_LOOKS[first].name} vs ${FRUIT_LOOKS[second].name}`).toBeGreaterThan(19);
      }
    }
  });
});
