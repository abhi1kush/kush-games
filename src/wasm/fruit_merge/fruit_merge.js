/* @ts-self-types="./fruit_merge.d.ts" */

export class FruitMerge {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        FruitMergeFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_fruitmerge_free(ptr, 0);
    }
    /**
     * Runs `seconds` of play and refills the render buffer. Returns event bits (see `events` in world.rs).
     * @param {number} seconds
     * @returns {number}
     */
    advance(seconds) {
        const ret = wasm.fruitmerge_advance(this.__wbg_ptr, seconds);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    aim() {
        const ret = wasm.fruitmerge_aim(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {boolean}
     */
    can_drop() {
        const ret = wasm.fruitmerge_can_drop(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    static danger_y() {
        const ret = wasm.fruitmerge_danger_y();
        return ret;
    }
    debug_clear() {
        wasm.fruitmerge_debug_clear(this.__wbg_ptr);
    }
    /**
     * Ends the drop wait now (tests drop in quick succession).
     */
    debug_ready() {
        wasm.fruitmerge_debug_ready(this.__wbg_ptr);
    }
    /**
     * @param {number} tier
     */
    debug_set_held(tier) {
        wasm.fruitmerge_debug_set_held(this.__wbg_ptr, tier);
    }
    /**
     * @param {boolean} enabled
     */
    debug_set_merging(enabled) {
        wasm.fruitmerge_debug_set_merging(this.__wbg_ptr, enabled);
    }
    /**
     * @param {number} tier
     */
    debug_set_next(tier) {
        wasm.fruitmerge_debug_set_next(this.__wbg_ptr, tier);
    }
    /**
     * A fruit placed in the jar, already "settled" (counts for the warning line right away).
     * @param {number} tier
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    debug_spawn(tier, x, y) {
        const ret = wasm.fruitmerge_debug_spawn(this.__wbg_ptr, tier, x, y);
        return ret !== 0;
    }
    /**
     * Drops the fruit in hand; false while the next one isn't ready yet or the game is over.
     * @returns {boolean}
     */
    drop_fruit() {
        const ret = wasm.fruitmerge_drop_fruit(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    static drop_y() {
        const ret = wasm.fruitmerge_drop_y();
        return ret;
    }
    /**
     * @returns {number}
     */
    drops() {
        const ret = wasm.fruitmerge_drops(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    fruit_count() {
        const ret = wasm.fruitmerge_fruit_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    held_tier() {
        const ret = wasm.fruitmerge_held_tier(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    static jar_height() {
        const ret = wasm.fruitmerge_jar_height();
        return ret;
    }
    /**
     * @returns {number}
     */
    static jar_width() {
        const ret = wasm.fruitmerge_jar_width();
        return ret;
    }
    /**
     * @returns {number}
     */
    largest_tier() {
        const ret = wasm.fruitmerge_largest_tier(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} tier
     * @returns {number}
     */
    static merge_points(tier) {
        const ret = wasm.fruitmerge_merge_points(tier);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    merges() {
        const ret = wasm.fruitmerge_merges(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} seed
     */
    constructor(seed) {
        const ret = wasm.fruitmerge_new(seed);
        this.__wbg_ptr = ret;
        FruitMergeFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @returns {number}
     */
    next_tier() {
        const ret = wasm.fruitmerge_next_tier(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    over_seconds() {
        const ret = wasm.fruitmerge_over_seconds(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    phase() {
        const ret = wasm.fruitmerge_phase(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} tier
     * @returns {number}
     */
    static radius_of(tier) {
        const ret = wasm.fruitmerge_radius_of(tier);
        return ret;
    }
    /**
     * @returns {number}
     */
    static render_length() {
        const ret = wasm.fruitmerge_render_length();
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    render_pointer() {
        const ret = wasm.fruitmerge_render_pointer(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} seed
     */
    restart(seed) {
        wasm.fruitmerge_restart(this.__wbg_ptr, seed);
    }
    /**
     * Brings back a saved run; false (and nothing changed) when the bytes aren't a valid save.
     * @param {Uint8Array} bytes
     * @returns {boolean}
     */
    restore(bytes) {
        const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_export);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.fruitmerge_restore(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * The run as bytes for a save slot (see `World::save`).
     * @returns {Uint8Array}
     */
    save() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.fruitmerge_save(retptr, this.__wbg_ptr);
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
        const ret = wasm.fruitmerge_score(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} x
     */
    set_aim(x) {
        wasm.fruitmerge_set_aim(this.__wbg_ptr, x);
    }
    /**
     * @returns {number}
     */
    static spawn_tiers() {
        const ret = wasm.fruitmerge_spawn_tiers();
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    static tier_count() {
        const ret = wasm.fruitmerge_tier_count();
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    watermelons() {
        const ret = wasm.fruitmerge_watermelons(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) FruitMerge.prototype[Symbol.dispose] = FruitMerge.prototype.free;
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_throw_41e9ee4f547fc59a: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
    };
    return {
        __proto__: null,
        "./fruit_merge_bg.js": import0,
    };
}

const FruitMergeFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_fruitmerge_free(ptr, 1));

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

function getStringFromWasm0(ptr, len) {
    return decodeText(ptr >>> 0, len);
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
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
        module_or_path = new URL('fruit_merge_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
