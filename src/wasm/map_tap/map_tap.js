/* @ts-self-types="./map_tap.d.ts" */

export class MapTap {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        MapTapFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_maptap_free(ptr, 0);
    }
    /**
     * Starts a new area (rings follow with add_part); returns its index. Layer 0 is the tappable land.
     * @param {number} layer
     * @returns {number}
     */
    add_area(layer) {
        const ret = wasm.maptap_add_area(this.__wbg_ptr, layer);
        return ret >>> 0;
    }
    /**
     * Starts a new line shape (a river; polylines follow with add_part); returns its index.
     * @param {number} layer
     * @returns {number}
     */
    add_line(layer) {
        const ret = wasm.maptap_add_line(this.__wbg_ptr, layer);
        return ret >>> 0;
    }
    /**
     * Adds a delta-encoded ring or polyline (x0, y0, dx1, dy1, …) to the newest shape.
     * @param {Int32Array} delta_encoded
     * @returns {boolean}
     */
    add_part(delta_encoded) {
        const ptr0 = passArray32ToWasm0(delta_encoded, wasm.__wbindgen_export);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.maptap_add_part(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * Registers a prompt; returns its index. kind: 0 land (target = shape), 1 point (lon, lat), 2 line (shape), 3 water/area (shape).
     * `groups` is a bit mask (world regions), `category` 0–31, `tier` 1 easy / 2 hard, `key` identifies the target (no repeats in a round).
     * @param {number} kind
     * @param {number} shape
     * @param {number} longitude
     * @param {number} latitude
     * @param {number} groups
     * @param {number} category
     * @param {number} tier
     * @param {number} key
     * @returns {number}
     */
    add_prompt(kind, shape, longitude, latitude, groups, category, tier, key) {
        const ret = wasm.maptap_add_prompt(this.__wbg_ptr, kind, shape, longitude, latitude, groups, category, tier, key);
        return ret;
    }
    /**
     * Judges a tap at (x, y) map units after `seconds`, at a zoom of `units_per_px`. Returns the points (-1 if no prompt).
     * @param {number} x
     * @param {number} y
     * @param {number} seconds
     * @param {number} units_per_px
     * @returns {number}
     */
    answer(x, y, seconds, units_per_px) {
        const ret = wasm.maptap_answer(this.__wbg_ptr, x, y, seconds, units_per_px);
        return ret;
    }
    /**
     * @param {number} slot
     * @returns {boolean}
     */
    answer_correct(slot) {
        const ret = wasm.maptap_answer_correct(this.__wbg_ptr, slot);
        return ret !== 0;
    }
    /**
     * @param {number} slot
     * @returns {number}
     */
    answer_distance_km(slot) {
        const ret = wasm.maptap_answer_distance_km(this.__wbg_ptr, slot);
        return ret;
    }
    /**
     * @param {number} slot
     * @returns {number}
     */
    answer_points(slot) {
        const ret = wasm.maptap_answer_points(this.__wbg_ptr, slot);
        return ret >>> 0;
    }
    /**
     * The land shape the tap picked (-1 for none, e.g. the sea).
     * @param {number} slot
     * @returns {number}
     */
    answer_tapped(slot) {
        const ret = wasm.maptap_answer_tapped(this.__wbg_ptr, slot);
        return ret;
    }
    /**
     * @param {number} slot
     * @returns {number}
     */
    answer_tolerance_km(slot) {
        const ret = wasm.maptap_answer_tolerance_km(this.__wbg_ptr, slot);
        return ret;
    }
    /**
     * @returns {number}
     */
    answered() {
        const ret = wasm.maptap_answered(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    best_streak() {
        const ret = wasm.maptap_best_streak(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} shape
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    contains(shape, x, y) {
        const ret = wasm.maptap_contains(this.__wbg_ptr, shape, x, y);
        return ret !== 0;
    }
    /**
     * The prompt being asked (-1 when the round is over).
     * @returns {number}
     */
    current() {
        const ret = wasm.maptap_current(this.__wbg_ptr);
        return ret;
    }
    /**
     * Distance in km from map point (x, y) to a shape's edge or line (0 inside an area).
     * @param {number} shape
     * @param {number} x
     * @param {number} y
     * @returns {number}
     */
    distance_km(shape, x, y) {
        const ret = wasm.maptap_distance_km(this.__wbg_ptr, shape, x, y);
        return ret;
    }
    /**
     * Distance in map units from (x, y) to a shape's nearest edge, line or marker.
     * @param {number} shape
     * @param {number} x
     * @param {number} y
     * @returns {number}
     */
    distance_to_edge(shape, x, y) {
        const ret = wasm.maptap_distance_to_edge(this.__wbg_ptr, shape, x, y);
        return ret;
    }
    /**
     * @param {number} longitude1
     * @param {number} latitude1
     * @param {number} longitude2
     * @param {number} latitude2
     * @returns {number}
     */
    static haversine_km(longitude1, latitude1, longitude2, latitude2) {
        const ret = wasm.maptap_haversine_km(longitude1, latitude1, longitude2, latitude2);
        return ret;
    }
    /**
     * @returns {boolean}
     */
    is_finished() {
        const ret = wasm.maptap_is_finished(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Whether a shape's marker is shown and tappable at this zoom (the place is smaller than the marker).
     * @param {number} shape
     * @param {number} marker_radius
     * @returns {boolean}
     */
    marker_active(shape, marker_radius) {
        const ret = wasm.maptap_marker_active(this.__wbg_ptr, shape, marker_radius);
        return ret !== 0;
    }
    /**
     * `india` picks the India map's projection; otherwise the world map's.
     * @param {boolean} india
     */
    constructor(india) {
        const ret = wasm.maptap_new(india);
        this.__wbg_ptr = ret;
        MapTapFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {number} distance_km
     * @param {number} falloff_km
     * @returns {number}
     */
    static partial_points(distance_km, falloff_km) {
        const ret = wasm.maptap_partial_points(distance_km, falloff_km);
        return ret >>> 0;
    }
    /**
     * Which area of `layer` a tap picks (-1 for none). Radii are in map units.
     * @param {number} layer
     * @param {number} x
     * @param {number} y
     * @param {number} marker_radius
     * @param {number} edge_tolerance
     * @returns {number}
     */
    pick(layer, x, y, marker_radius, edge_tolerance) {
        const ret = wasm.maptap_pick(this.__wbg_ptr, layer, x, y, marker_radius, edge_tolerance);
        return ret;
    }
    /**
     * [x, y] in map units.
     * @param {number} longitude
     * @param {number} latitude
     * @returns {Float64Array}
     */
    project(longitude, latitude) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.maptap_project(retptr, this.__wbg_ptr, longitude, latitude);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF64FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 8, 8);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @returns {number}
     */
    prompt_count() {
        const ret = wasm.maptap_prompt_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Brings back a saved round; false (and nothing changed) when the bytes aren't a valid save for these prompts.
     * @param {Uint8Array} bytes
     * @returns {boolean}
     */
    restore(bytes) {
        const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_export);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.maptap_restore(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    round_length() {
        const ret = wasm.maptap_round_length(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} slot
     * @returns {number}
     */
    round_prompt(slot) {
        const ret = wasm.maptap_round_prompt(this.__wbg_ptr, slot);
        return ret;
    }
    /**
     * @returns {Uint8Array}
     */
    save() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.maptap_save(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayU8FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 1, 1);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @returns {number}
     */
    score() {
        const ret = wasm.maptap_score(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * A tap target for a place too small to hit (drawn as a dot).
     * @param {number} shape
     * @param {number} x
     * @param {number} y
     */
    set_marker(shape, x, y) {
        wasm.maptap_set_marker(this.__wbg_ptr, shape, x, y);
    }
    /**
     * Pixel sizes for markers, land edges and nature targets; km limits for nature targets; the partial-points falloff.
     * @param {number} marker_px
     * @param {number} land_edge_px
     * @param {number} nature_px
     * @param {number} min_km
     * @param {number} max_km
     * @param {number} partial_falloff_km
     */
    set_tolerance(marker_px, land_edge_px, nature_px, min_km, max_km, partial_falloff_km) {
        wasm.maptap_set_tolerance(this.__wbg_ptr, marker_px, land_edge_px, nature_px, min_km, max_km, partial_falloff_km);
    }
    /**
     * @returns {number}
     */
    shape_count() {
        const ret = wasm.maptap_shape_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} seconds
     * @returns {number}
     */
    static speed_bonus(seconds) {
        const ret = wasm.maptap_speed_bonus(seconds);
        return ret >>> 0;
    }
    /**
     * Starts a round; returns how many prompts it has.
     * @param {number} seed
     * @param {number} group_mask
     * @param {number} category_mask
     * @param {boolean} hard
     * @param {number} count
     * @returns {number}
     */
    start(seed, group_mask, category_mask, hard, count) {
        const ret = wasm.maptap_start(this.__wbg_ptr, seed, group_mask, category_mask, hard, count);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    streak() {
        const ret = wasm.maptap_streak(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} streak
     * @returns {number}
     */
    static streak_bonus(streak) {
        const ret = wasm.maptap_streak_bonus(streak);
        return ret >>> 0;
    }
    /**
     * [longitude, latitude].
     * @param {number} x
     * @param {number} y
     * @returns {Float64Array}
     */
    unproject(x, y) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.maptap_unproject(retptr, this.__wbg_ptr, x, y);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v1 = getArrayF64FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export2(r0, r1 * 8, 8);
            return v1;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}
if (Symbol.dispose) MapTap.prototype[Symbol.dispose] = MapTap.prototype.free;
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_throw_41e9ee4f547fc59a: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
    };
    return {
        __proto__: null,
        "./map_tap_bg.js": import0,
    };
}

const MapTapFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_maptap_free(ptr, 1));

function getArrayF64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    return decodeText(ptr >>> 0, len);
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArray32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getUint32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
    numBytesDecoded += len;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
        cachedTextDecoder.decode();
        numBytesDecoded = len;
    }
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat64ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('map_tap_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
