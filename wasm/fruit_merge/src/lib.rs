//! Fruit Merge for JavaScript. Rust owns the jar: the fruit physics (gravity, collisions, stacking, friction, rolling),
//! merging, scoring, the fruit in hand and the next one, and the warning line. Each frame JavaScript calls
//! `advance(seconds)` and reads what it draws straight out of wasm memory: one fixed f32 render buffer refilled in place.
pub mod world;
#[cfg(test)]
mod tests;
use wasm_bindgen::prelude::*;
pub use world::*;

/// Layout of the render buffer (f32 slots). Mirrored in src/games/fruitmerge/engine.ts (checked by a test).
pub mod render_slot {
    use crate::world::{MAX_EFFECTS, MAX_FRUITS};
    pub const PHASE: usize = 0;
    pub const SCORE: usize = 1;
    pub const HELD_TIER: usize = 2;
    pub const NEXT_TIER: usize = 3;
    pub const AIM_X: usize = 4;
    /// seconds until the next fruit is in hand (0 = ready to drop)
    pub const DROP_COOLDOWN: usize = 5;
    /// how long a settled fruit has been over the warning line (game over at 2 s)
    pub const OVER_SECONDS: usize = 6;
    pub const FRUIT_COUNT: usize = 7;
    pub const EFFECT_COUNT: usize = 8;
    pub const LARGEST_TIER: usize = 9;
    pub const MERGES: usize = 10;
    pub const WATERMELONS: usize = 11;
    /// how close the highest settled fruit's top is to the warning line: 0 far below … 1 at or over it
    pub const DANGER: usize = 12;
    /// x, y, tier, points per merge this frame
    pub const EFFECTS: usize = 16;
    pub const EFFECT_STRIDE: usize = 4;
    /// x, y, radius, tier, angle, id, age per fruit in the jar
    pub const FRUITS: usize = EFFECTS + MAX_EFFECTS * EFFECT_STRIDE;
    pub const FRUIT_STRIDE: usize = 7;
    pub const LENGTH: usize = FRUITS + MAX_FRUITS * FRUIT_STRIDE;
}

/// How far below the line the danger glow starts (jar units).
const DANGER_REACH: f32 = 90.0;

#[wasm_bindgen]
pub struct FruitMerge {
    world: World,
    render: [f32; render_slot::LENGTH],
}

#[wasm_bindgen]
impl FruitMerge {
    #[wasm_bindgen(constructor)]
    pub fn new(seed: u32) -> FruitMerge {
        let mut game = FruitMerge { world: World::new(seed), render: [0.0; render_slot::LENGTH] };
        game.fill_render();
        game
    }

    pub fn restart(&mut self, seed: u32) { self.world.restart(seed); self.fill_render(); }
    /// Runs `seconds` of play and refills the render buffer. Returns event bits (see `events` in world.rs).
    pub fn advance(&mut self, seconds: f32) -> u32 {
        let fired = self.world.advance(seconds);
        self.fill_render();
        fired
    }
    pub fn set_aim(&mut self, x: f32) { self.world.set_aim(x); self.render[render_slot::AIM_X] = self.world.aim_x; }
    pub fn aim(&self) -> f32 { self.world.aim_x }
    /// Drops the fruit in hand; false while the next one isn't ready yet or the game is over.
    pub fn drop_fruit(&mut self) -> bool { let dropped = self.world.drop_fruit(); self.fill_render(); dropped }
    pub fn can_drop(&self) -> bool { self.world.can_drop() }
    pub fn phase(&self) -> u32 { self.world.phase as u32 }
    pub fn score(&self) -> u32 { self.world.score }
    pub fn held_tier(&self) -> u32 { self.world.held_tier as u32 }
    pub fn next_tier(&self) -> u32 { self.world.next_tier as u32 }
    pub fn fruit_count(&self) -> u32 { self.world.fruit_count() as u32 }
    pub fn merges(&self) -> u32 { self.world.merges }
    pub fn watermelons(&self) -> u32 { self.world.watermelons }
    pub fn largest_tier(&self) -> u32 { self.world.largest_tier as u32 }
    pub fn drops(&self) -> u32 { self.world.drops }
    pub fn over_seconds(&self) -> f32 { self.world.over_seconds }
    /// The run as bytes for a save slot (see `World::save`).
    pub fn save(&self) -> Vec<u8> { self.world.save() }
    /// Brings back a saved run; false (and nothing changed) when the bytes aren't a valid save.
    pub fn restore(&mut self, bytes: &[u8]) -> bool { let restored = self.world.restore(bytes); self.fill_render(); restored }

    pub fn render_pointer(&self) -> *const f32 { self.render.as_ptr() }
    pub fn render_length() -> u32 { render_slot::LENGTH as u32 }
    pub fn jar_width() -> f32 { JAR_WIDTH }
    pub fn jar_height() -> f32 { JAR_HEIGHT }
    pub fn danger_y() -> f32 { DANGER_Y }
    pub fn drop_y() -> f32 { DROP_Y }
    pub fn tier_count() -> u32 { TIER_COUNT as u32 }
    pub fn spawn_tiers() -> u32 { SPAWN_TIERS }
    pub fn radius_of(tier: u32) -> f32 { RADII[(tier as usize).min(TIER_COUNT - 1)] }
    pub fn merge_points(tier: u32) -> u32 { world::merge_points((tier as usize).min(TIER_COUNT - 1) as u8) }

    // ---------- for tests (unit and e2e) ----------
    pub fn debug_clear(&mut self) {
        let (score, held, next) = (self.world.score, self.world.held_tier, self.world.next_tier);
        for fruit in self.world.fruits.iter_mut() { fruit.alive = false; }
        self.world.over_seconds = 0.0;
        self.world.score = score;
        self.world.held_tier = held;
        self.world.next_tier = next;
        self.fill_render();
    }
    /// A fruit placed in the jar, already "settled" (counts for the warning line right away).
    pub fn debug_spawn(&mut self, tier: u32, x: f32, y: f32) -> bool {
        let spawned = self.world.spawn(tier.min(TIER_COUNT as u32 - 1) as u8, x, y, SETTLE_GRACE_SECONDS);
        self.fill_render();
        spawned
    }
    pub fn debug_set_held(&mut self, tier: u32) { self.world.held_tier = tier.min(TIER_COUNT as u32 - 1) as u8; self.world.set_aim(self.world.aim_x); self.fill_render(); }
    pub fn debug_set_next(&mut self, tier: u32) { self.world.next_tier = tier.min(TIER_COUNT as u32 - 1) as u8; self.fill_render(); }
    pub fn debug_set_merging(&mut self, enabled: bool) { self.world.merging_enabled = enabled; }
    /// Ends the drop wait now (tests drop in quick succession).
    pub fn debug_ready(&mut self) { self.world.drop_cooldown = 0.0; self.fill_render(); }

    fn fill_render(&mut self) {
        use render_slot::*;
        let world = &self.world;
        let render = &mut self.render;
        render[PHASE] = world.phase as u32 as f32;
        render[SCORE] = world.score as f32;
        render[HELD_TIER] = world.held_tier as f32;
        render[NEXT_TIER] = world.next_tier as f32;
        render[AIM_X] = world.aim_x;
        render[DROP_COOLDOWN] = world.drop_cooldown.max(0.0);
        render[OVER_SECONDS] = world.over_seconds;
        render[EFFECT_COUNT] = world.effect_count as f32;
        render[LARGEST_TIER] = world.largest_tier as f32;
        render[MERGES] = world.merges as f32;
        render[WATERMELONS] = world.watermelons as f32;
        for index in 0..world.effect_count {
            let effect = world.effects[index];
            let base = EFFECTS + index * EFFECT_STRIDE;
            render[base] = effect.x;
            render[base + 1] = effect.y;
            render[base + 2] = effect.tier as f32;
            render[base + 3] = effect.points as f32;
        }
        let mut count = 0;
        let mut danger: f32 = 0.0;
        for fruit in world.fruits.iter().filter(|fruit| fruit.alive) {
            let base = FRUITS + count * FRUIT_STRIDE;
            render[base] = fruit.x;
            render[base + 1] = fruit.y;
            render[base + 2] = fruit.radius;
            render[base + 3] = fruit.tier as f32;
            render[base + 4] = fruit.angle;
            render[base + 5] = fruit.id as f32;
            render[base + 6] = fruit.age;
            count += 1;
            if fruit.age >= SETTLE_GRACE_SECONDS && fruit.speed() < SETTLED_SPEED {
                let nearness = 1.0 - (fruit.y - fruit.radius - DANGER_Y) / DANGER_REACH;
                if nearness > danger { danger = nearness; }
            }
        }
        render[FRUIT_COUNT] = count as f32;
        render[DANGER] = danger.max(0.0).min(1.0);
    }
}
