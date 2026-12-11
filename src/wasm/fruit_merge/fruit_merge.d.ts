/* tslint:disable */
/* eslint-disable */

export class FruitMerge {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Runs `seconds` of play and refills the render buffer. Returns event bits (see `events` in world.rs).
     */
    advance(seconds: number): number;
    aim(): number;
    can_drop(): boolean;
    static danger_y(): number;
    debug_clear(): void;
    /**
     * Ends the drop wait now (tests drop in quick succession).
     */
    debug_ready(): void;
    debug_set_held(tier: number): void;
    debug_set_merging(enabled: boolean): void;
    debug_set_next(tier: number): void;
    /**
     * A fruit placed in the jar, already "settled" (counts for the warning line right away).
     */
    debug_spawn(tier: number, x: number, y: number): boolean;
    /**
     * Drops the fruit in hand; false while the next one isn't ready yet or the game is over.
     */
    drop_fruit(): boolean;
    static drop_y(): number;
    drops(): number;
    fruit_count(): number;
    held_tier(): number;
    static jar_height(): number;
    static jar_width(): number;
    largest_tier(): number;
    static merge_points(tier: number): number;
    merges(): number;
    constructor(seed: number);
    next_tier(): number;
    over_seconds(): number;
    phase(): number;
    static radius_of(tier: number): number;
    static render_length(): number;
    render_pointer(): number;
    restart(seed: number): void;
    /**
     * Brings back a saved run; false (and nothing changed) when the bytes aren't a valid save.
     */
    restore(bytes: Uint8Array): boolean;
    /**
     * The run as bytes for a save slot (see `World::save`).
     */
    save(): Uint8Array;
    score(): number;
    set_aim(x: number): void;
    static spawn_tiers(): number;
    static tier_count(): number;
    watermelons(): number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_fruitmerge_free: (a: number, b: number) => void;
    readonly fruitmerge_advance: (a: number, b: number) => number;
    readonly fruitmerge_aim: (a: number) => number;
    readonly fruitmerge_can_drop: (a: number) => number;
    readonly fruitmerge_danger_y: () => number;
    readonly fruitmerge_debug_clear: (a: number) => void;
    readonly fruitmerge_debug_ready: (a: number) => void;
    readonly fruitmerge_debug_set_held: (a: number, b: number) => void;
    readonly fruitmerge_debug_set_merging: (a: number, b: number) => void;
    readonly fruitmerge_debug_set_next: (a: number, b: number) => void;
    readonly fruitmerge_debug_spawn: (a: number, b: number, c: number, d: number) => number;
    readonly fruitmerge_drop_fruit: (a: number) => number;
    readonly fruitmerge_drop_y: () => number;
    readonly fruitmerge_drops: (a: number) => number;
    readonly fruitmerge_fruit_count: (a: number) => number;
    readonly fruitmerge_held_tier: (a: number) => number;
    readonly fruitmerge_jar_height: () => number;
    readonly fruitmerge_jar_width: () => number;
    readonly fruitmerge_largest_tier: (a: number) => number;
    readonly fruitmerge_merge_points: (a: number) => number;
    readonly fruitmerge_merges: (a: number) => number;
    readonly fruitmerge_new: (a: number) => number;
    readonly fruitmerge_next_tier: (a: number) => number;
    readonly fruitmerge_over_seconds: (a: number) => number;
    readonly fruitmerge_phase: (a: number) => number;
    readonly fruitmerge_radius_of: (a: number) => number;
    readonly fruitmerge_render_length: () => number;
    readonly fruitmerge_render_pointer: (a: number) => number;
    readonly fruitmerge_restart: (a: number, b: number) => void;
    readonly fruitmerge_restore: (a: number, b: number, c: number) => number;
    readonly fruitmerge_save: (a: number, b: number) => void;
    readonly fruitmerge_score: (a: number) => number;
    readonly fruitmerge_set_aim: (a: number, b: number) => void;
    readonly fruitmerge_spawn_tiers: () => number;
    readonly fruitmerge_tier_count: () => number;
    readonly fruitmerge_watermelons: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
