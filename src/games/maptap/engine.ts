/** Loads the Map Tap wasm once (only when the game opens). */
import init, { MapTap } from '../../wasm/map_tap/map_tap.js';

let ready: Promise<unknown> | null = null;
export const loadMapTapEngine = () => (ready ??= init());
export { MapTap };

/** Prompt target kinds, as add_prompt takes them (mirrors `Target` in wasm/map_tap/src/quiz.rs). */
export const TargetKind = { land: 0, point: 1, line: 2, area: 3 } as const;
export type TargetKindName = keyof typeof TargetKind;

/** Shape layers: 0 is the tappable land (countries or states); the others are only judged by distance. */
export const Layer = { land: 0, water: 1, river: 2 } as const;

/** Scoring rules (mirrors quiz.rs; a test checks them against the wasm). */
export const Scoring = { base: 100, speedBonus: 50, speedFullSeconds: 2, speedZeroSeconds: 12, streakStep: 20, streakCap: 6, partialPoints: 70 } as const;

/** How forgiving taps are on each map (pixels become km through the zoom; see Tolerance in quiz.rs). */
export interface ToleranceSettings { markerPx: number; landEdgePx: number; naturePx: number; minKm: number; maxKm: number; partialFalloffKm: number }
