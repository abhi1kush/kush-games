/* tslint:disable */
/* eslint-disable */

export class MapTap {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Starts a new area (rings follow with add_part); returns its index. Layer 0 is the tappable land.
     */
    add_area(layer: number): number;
    /**
     * Starts a new line shape (a river; polylines follow with add_part); returns its index.
     */
    add_line(layer: number): number;
    /**
     * Adds a delta-encoded ring or polyline (x0, y0, dx1, dy1, …) to the newest shape.
     */
    add_part(delta_encoded: Int32Array): boolean;
    /**
     * Registers a prompt; returns its index. kind: 0 land (target = shape), 1 point (lon, lat), 2 line (shape), 3 water/area (shape).
     * `groups` is a bit mask (world regions), `category` 0–31, `tier` 1 easy / 2 hard, `key` identifies the target (no repeats in a round).
     */
    add_prompt(kind: number, shape: number, longitude: number, latitude: number, groups: number, category: number, tier: number, key: number): number;
    /**
     * Judges a tap at (x, y) map units after `seconds`, at a zoom of `units_per_px`. Returns the points (-1 if no prompt).
     */
    answer(x: number, y: number, seconds: number, units_per_px: number): number;
    answer_correct(slot: number): boolean;
    answer_distance_km(slot: number): number;
    answer_points(slot: number): number;
    /**
     * The land shape the tap picked (-1 for none, e.g. the sea).
     */
    answer_tapped(slot: number): number;
    answer_tolerance_km(slot: number): number;
    answered(): number;
    best_streak(): number;
    contains(shape: number, x: number, y: number): boolean;
    /**
     * The prompt being asked (-1 when the round is over).
     */
    current(): number;
    /**
     * Distance in km from map point (x, y) to a shape's edge or line (0 inside an area).
     */
    distance_km(shape: number, x: number, y: number): number;
    /**
     * Distance in map units from (x, y) to a shape's nearest edge, line or marker.
     */
    distance_to_edge(shape: number, x: number, y: number): number;
    static haversine_km(longitude1: number, latitude1: number, longitude2: number, latitude2: number): number;
    is_finished(): boolean;
    /**
     * Whether a shape's marker is shown and tappable at this zoom (the place is smaller than the marker).
     */
    marker_active(shape: number, marker_radius: number): boolean;
    /**
     * `india` picks the India map's projection; otherwise the world map's.
     */
    constructor(india: boolean);
    static partial_points(distance_km: number, falloff_km: number): number;
    /**
     * Which area of `layer` a tap picks (-1 for none). Radii are in map units.
     */
    pick(layer: number, x: number, y: number, marker_radius: number, edge_tolerance: number): number;
    /**
     * [x, y] in map units.
     */
    project(longitude: number, latitude: number): Float64Array;
    prompt_count(): number;
    /**
     * Brings back a saved round; false (and nothing changed) when the bytes aren't a valid save for these prompts.
     */
    restore(bytes: Uint8Array): boolean;
    round_length(): number;
    round_prompt(slot: number): number;
    save(): Uint8Array;
    score(): number;
    /**
     * A tap target for a place too small to hit (drawn as a dot).
     */
    set_marker(shape: number, x: number, y: number): void;
    /**
     * Pixel sizes for markers, land edges and nature targets; km limits for nature targets; the partial-points falloff.
     */
    set_tolerance(marker_px: number, land_edge_px: number, nature_px: number, min_km: number, max_km: number, partial_falloff_km: number): void;
    shape_count(): number;
    static speed_bonus(seconds: number): number;
    /**
     * Starts a round; returns how many prompts it has.
     */
    start(seed: number, group_mask: number, category_mask: number, hard: boolean, count: number): number;
    streak(): number;
    static streak_bonus(streak: number): number;
    /**
     * [longitude, latitude].
     */
    unproject(x: number, y: number): Float64Array;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_maptap_free: (a: number, b: number) => void;
    readonly maptap_add_area: (a: number, b: number) => number;
    readonly maptap_add_line: (a: number, b: number) => number;
    readonly maptap_add_part: (a: number, b: number, c: number) => number;
    readonly maptap_add_prompt: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => number;
    readonly maptap_answer: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly maptap_answer_correct: (a: number, b: number) => number;
    readonly maptap_answer_distance_km: (a: number, b: number) => number;
    readonly maptap_answer_points: (a: number, b: number) => number;
    readonly maptap_answer_tapped: (a: number, b: number) => number;
    readonly maptap_answer_tolerance_km: (a: number, b: number) => number;
    readonly maptap_answered: (a: number) => number;
    readonly maptap_best_streak: (a: number) => number;
    readonly maptap_contains: (a: number, b: number, c: number, d: number) => number;
    readonly maptap_current: (a: number) => number;
    readonly maptap_distance_km: (a: number, b: number, c: number, d: number) => number;
    readonly maptap_distance_to_edge: (a: number, b: number, c: number, d: number) => number;
    readonly maptap_haversine_km: (a: number, b: number, c: number, d: number) => number;
    readonly maptap_is_finished: (a: number) => number;
    readonly maptap_marker_active: (a: number, b: number, c: number) => number;
    readonly maptap_new: (a: number) => number;
    readonly maptap_partial_points: (a: number, b: number) => number;
    readonly maptap_pick: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly maptap_project: (a: number, b: number, c: number, d: number) => void;
    readonly maptap_prompt_count: (a: number) => number;
    readonly maptap_restore: (a: number, b: number, c: number) => number;
    readonly maptap_round_length: (a: number) => number;
    readonly maptap_round_prompt: (a: number, b: number) => number;
    readonly maptap_save: (a: number, b: number) => void;
    readonly maptap_score: (a: number) => number;
    readonly maptap_set_marker: (a: number, b: number, c: number, d: number) => void;
    readonly maptap_set_tolerance: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly maptap_shape_count: (a: number) => number;
    readonly maptap_speed_bonus: (a: number) => number;
    readonly maptap_start: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly maptap_streak: (a: number) => number;
    readonly maptap_streak_bonus: (a: number) => number;
    readonly maptap_unproject: (a: number, b: number, c: number, d: number) => void;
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
