import { beforeAll, describe, expect, it } from 'vitest';
import { EntityField, EntityKind, RenderSlot } from './engine';

/** A canvas 2D context stand-in that records every draw call with the alpha and blend it was made with. */
interface DrawCall { method: string; alpha: number; blend: string; fill: unknown }
function fakeContext(calls: DrawCall[] | null) {
  const state: Record<string, unknown> = { globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000' };
  const gradient = { addColorStop: () => undefined };
  const draws = new Set(['fill', 'stroke', 'fillRect', 'drawImage', 'fillText', 'strokeText']);
  return new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      if (key === 'measureText') return () => ({ width: 0 });
      return () => {
        if (calls && draws.has(key)) calls.push({ method: key, alpha: target.globalAlpha as number, blend: target.globalCompositeOperation as string, fill: target.fillStyle });
        return undefined;
      };
    },
    set(target, key: string, value) { target[key] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

let scene: typeof import('./scene');
let art: typeof import('./art');
beforeAll(async () => {
  const fakeCanvas = () => { const canvas = { width: 0, height: 0, getContext: () => fakeContext(null) }; return canvas; };
  (globalThis as unknown as { document: unknown }).document = { createElement: fakeCanvas };
  scene = await import('./scene');
  art = await import('./art');
});

/** A render buffer with these entities: [kind, lane x, near, length]. */
function renderWith(entities: [EntityKind, number, number, number][]) {
  const render = new Float32Array(RenderSlot.length);
  render[RenderSlot.phase] = 1;
  render[RenderSlot.entityCount] = entities.length;
  entities.forEach(([kind, x, near, length], index) => {
    const base = RenderSlot.entities + index * RenderSlot.entityStride;
    render[base + EntityField.kind] = kind;
    render[base + EntityField.x] = x;
    render[base + EntityField.near] = near;
    render[base + EntityField.far] = near + length;
  });
  return render;
}

describe('Metro Dash obstacles stay solid', () => {
  it('every obstacle, coin and power-up is drawn fully opaque from far away to behind the camera', () => {
    const calls: DrawCall[] = [];
    const context = fakeContext(calls);
    const view = scene.createScene(context, 1040, 650, art.createSprites());
    const render = new Float32Array(RenderSlot.length);
    render[RenderSlot.phase] = 1;
    scene.drawScene(view, render, 0, 0); // sets up the projection for this canvas size
    const base = RenderSlot.entities;
    const kinds = [EntityKind.Train, EntityKind.MovingTrain, EntityKind.Ramp, EntityKind.LowBarrier, EntityKind.HighBarrier, EntityKind.Sign,
      EntityKind.Coin, EntityKind.Magnet, EntityKind.Sneakers, EntityKind.Multiplier, EntityKind.Hoverboard];
    for (const kind of kinds) {
      for (let near = -4; near <= 175; near += 3) {
        const length = kind === EntityKind.Train || kind === EntityKind.MovingTrain ? 26 : kind === EntityKind.Ramp ? 7 : 0;
        render[base + EntityField.kind] = kind;
        render[base + EntityField.x] = 0;
        render[base + EntityField.y] = kind >= EntityKind.Coin ? 0.8 : 0;
        render[base + EntityField.near] = near;
        render[base + EntityField.far] = near + length;
        calls.length = 0;
        scene.drawEntity(view, render, base, 1.5);
        // additive glows (lights, coin shine) may be partly transparent; the object itself never is
        const solid = calls.filter(call => call.blend === 'source-over');
        if (near >= 0) expect(solid.length, `kind ${kind} at ${near} m is drawn`).toBeGreaterThan(0);
        for (const call of solid) expect(call.alpha, `kind ${kind} at ${near} m: ${call.method}`).toBe(1);
      }
    }
  });

  it('obstacle colours keep at most 15% haze and some lamp light between lamps', () => {
    expect(art.OBSTACLE_HAZE).toBeLessThanOrEqual(0.15);
    expect(art.OBSTACLE_MIN_LIGHT).toBeGreaterThan(0.3);
    const parse = (color: string) => color.match(/\d+/g)!.map(Number);
    const luminance = ([red, green, blue]: number[]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const ramp = art.litRamp([226, 222, 216], 1, art.OBSTACLE_HAZE, art.OBSTACLE_MIN_LIGHT);
    // the farthest, darkest (between lamps) white board is still clearly brighter than the night ground
    const farDark = luminance(parse(ramp[art.FOG_LEVELS - 1]));
    const ground = luminance(parse(art.PALETTE.ground.replace('#', '').match(/../g)!.map(hex => String(parseInt(hex, 16))).join(',')));
    expect(farDark).toBeGreaterThan(ground + 30);
  });
});

describe('Metro Dash dead ends are marked', () => {
  it('marks a parked train with no ramp and an oncoming train — not a ramp-able train', () => {
    for (const distance of [24, 150]) {
      const calls: DrawCall[] = [];
      const view = scene.createScene(fakeContext(calls), 1040, 650, art.createSprites());
      const render = renderWith([
        [EntityKind.Train, 0, distance, 13], // parked, no ramp: a dead end
        [EntityKind.Ramp, -2.5, distance, 7], [EntityKind.Train, -2.5, distance + 7, 13], // a ramp up onto it: not a dead end
        [EntityKind.MovingTrain, 2.5, distance + 5, 13],
      ]);
      scene.drawScene(view, render, 1, 0);
      const marks = view.deadEnds;
      const of = (kind: string) => marks.filter(mark => mark.kind === kind);
      expect(of('buffer-stop').map(mark => mark.x), `buffer stops at ${distance} m`).toEqual([0]);
      expect(of('oncoming').map(mark => mark.x), `oncoming at ${distance} m`).toEqual([2.5]);
      expect(marks.length, `only train fronts are marked at ${distance} m`).toBe(2);
      // the hazard stripes are actually painted (both stripe colours), fully opaque
      const stripes = calls.filter(call => view.props.hazardLight.includes(call.fill as string) || view.props.hazardDark.includes(call.fill as string));
      expect(stripes.length).toBeGreaterThan(0);
      for (const call of stripes) expect(call.alpha).toBe(1);
    }
  });

  it('draws no markers when they are turned off (so tests can measure what they add)', () => {
    const calls: DrawCall[] = [];
    const view = scene.createScene(fakeContext(calls), 1040, 650, art.createSprites());
    view.markDeadEnds = false;
    scene.drawScene(view, renderWith([[EntityKind.Train, 0, 30, 13], [EntityKind.MovingTrain, 2.5, 40, 13]]), 1, 0);
    expect(view.deadEnds).toEqual([]);
    expect(calls.some(call => view.props.hazardLight.includes(call.fill as string))).toBe(false);
  });

  it('the hazard stripes stay clearly apart from each other and from the night ground, even far off between lamps', () => {
    const parse = (color: string) => color.match(/\d+/g)!.map(Number);
    const luminance = ([red, green, blue]: number[]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const view = scene.createScene(fakeContext(null), 1040, 650, art.createSprites());
    const darkest = (ramp: string[]) => luminance(parse(ramp[art.FOG_LEVELS - 1]));
    const ground = luminance(parse(art.PALETTE.ground.replace('#', '').match(/../g)!.map(hex => String(parseInt(hex, 16))).join(',')));
    expect(darkest(view.props.hazardLight)).toBeGreaterThan(ground + 40);
    expect(darkest(view.props.hazardDark)).toBeGreaterThan(ground + 8);
    expect(darkest(view.props.hazardLight) - darkest(view.props.hazardDark)).toBeGreaterThan(20);
  });
});

describe('Metro Dash scenery pace', () => {
  it('street lamps pass every 24 m, like the original lamp poles (closer lamps make the start feel faster)', () => {
    expect(scene.LAMP_SPACING).toBe(24);
  });
});

describe('Metro Dash barriers', () => {
  it('every duck-under obstacle (high barrier and overhead sign) is the same yellow and navy striped board', () => {
    const paints = (kind: EntityKind) => {
      const calls: DrawCall[] = [];
      const view = scene.createScene(fakeContext(calls), 1040, 650, art.createSprites());
      scene.drawScene(view, renderWith([[kind, 0, 20, 0]]), 1, 0);
      const boardColours = new Set([...view.props.yellow, ...view.props.navy, ...view.props.white]);
      const fills = calls.filter(call => call.method === 'fill' && typeof call.fill === 'string' && boardColours.has(call.fill))
        .map(call => view.props.yellow.includes(call.fill as string) ? 'yellow' : view.props.navy.includes(call.fill as string) ? 'navy' : 'white');
      return fills;
    };
    const high = paints(EntityKind.HighBarrier), sign = paints(EntityKind.Sign);
    expect(high).toEqual(['yellow', 'navy', 'yellow', 'navy', 'yellow', 'white']); // five stripes and the white "duck" chevron
    expect(sign).toEqual(high);
  });

  it('barrier stripes stay clearly apart from each other and from the night ground, even far off between lamps', () => {
    const parse = (color: string) => color.match(/\d+/g)!.map(Number);
    const luminance = ([red, green, blue]: number[]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const view = scene.createScene(fakeContext(null), 1040, 650, art.createSprites());
    const darkest = (ramp: string[]) => luminance(parse(ramp[art.FOG_LEVELS - 1]));
    const ground = luminance(parse(art.PALETTE.ground.replace('#', '').match(/../g)!.map(hex => String(parseInt(hex, 16))).join(',')));
    expect(darkest(view.props.yellow) - darkest(view.props.navy)).toBeGreaterThan(60);
    expect(darkest(view.props.white) - darkest(view.props.coral)).toBeGreaterThan(40);
    expect(darkest(view.props.yellow)).toBeGreaterThan(ground + 60);
    expect(darkest(view.props.white)).toBeGreaterThan(ground + 60);
  });
});

describe('Metro Dash parked and moving trains look different', () => {
  const paints = (kind: EntityKind) => {
    const calls: DrawCall[] = [];
    const view = scene.createScene(fakeContext(calls), 1040, 650, art.createSprites());
    scene.drawScene(view, renderWith([[kind, 2.5, 20, 13]]), 1, 0);
    return { calls, view };
  };
  const fillsOf = (calls: DrawCall[], colour: string) =>
    calls.filter(call => call.method === 'fill' && call.fill === colour);

  it('a moving train has warm windows, headlights and a lit destination sign; a parked one does not', () => {
    const moving = paints(EntityKind.MovingTrain).calls;
    const parked = paints(EntityKind.Train).calls;
    const look = scene.TRAIN_LOOK;
    expect(fillsOf(moving, look.movingWindow).length + fillsOf(moving, look.destination).length).toBeGreaterThan(0);
    expect(fillsOf(moving, look.destination).length).toBeGreaterThan(0);
    expect(fillsOf(moving, look.headlight).length).toBeGreaterThan(0);
    expect(fillsOf(parked, look.destination).length).toBe(0);
    expect(fillsOf(parked, look.headlight).length).toBe(0);
    expect(fillsOf(parked, look.parkedWindow).length + fillsOf(parked, look.cabParked).length).toBeGreaterThan(0);
    expect(fillsOf(parked, look.tailLight).length).toBeGreaterThan(0);
    expect(fillsOf(parked, look.movingWindow).length).toBe(0);
  });

  it('parked liveries are muted toward dusk; the moving train keeps the bright in-service colour', () => {
    const parse = (color: string) => color.match(/\d+/g)!.map(Number);
    const luminance = ([red, green, blue]: number[]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const view = scene.createScene(fakeContext(null), 1040, 650, art.createSprites());
    const lit = (ramp: string[]) => luminance(parse(ramp[(art.LIGHT_LEVELS - 1) * art.FOG_LEVELS]));
    // index 4 is the moving-train livery (un-muted); 0–3 are parked and mixed toward dusk
    const live = art.litRamp(art.TRAIN_COLORS[4], 1, art.OBSTACLE_HAZE, art.OBSTACLE_MIN_LIGHT);
    expect(lit(view.trainRamps[4].body)).toBeCloseTo(lit(live), 0);
    for (const index of [0, 1, 2, 3]) {
      const raw = art.litRamp(art.TRAIN_COLORS[index], 1, art.OBSTACLE_HAZE, art.OBSTACLE_MIN_LIGHT);
      expect(lit(view.trainRamps[index].body), `parked livery ${index}`).toBeLessThan(lit(raw) - 8);
    }
  });
});
