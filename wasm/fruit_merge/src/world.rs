//! The Fruit Merge jar: circles under gravity that collide, stack, roll and rest, and merge into the next fruit when two
//! of the same kind touch. Units are jar units (the jar is 400 wide and 560 tall), y grows downwards, seconds are seconds.
//!
//! The solver is a small sequential-impulse one, stepped at a fixed 1/120 s in 4 sub-steps:
//! gravity → contact velocities (with speculative contacts, so nothing can pass through anything) → move →
//! gentle position correction (capped per pass, so a big overlap is pushed apart over a few frames instead of exploding).

pub const JAR_WIDTH: f32 = 400.0;
/// The jar floor (the jar's inside runs from y = 0 at its rim down to here).
pub const JAR_HEIGHT: f32 = 560.0;
/// The warning line: a settled fruit whose top stays above it for GAME_OVER_SECONDS ends the game.
pub const DANGER_Y: f32 = 110.0;
/// Where the fruit in hand waits before it is dropped (its centre).
pub const DROP_Y: f32 = 56.0;
pub const TIER_COUNT: usize = 11;
/// Only the smallest tiers (cherry … orange) are handed to the player.
pub const SPAWN_TIERS: u32 = 5;
/// cherry, strawberry, grape, lemon, orange, apple, peach, pineapple, coconut, melon, watermelon
pub const RADII: [f32; TIER_COUNT] = [17.0, 23.0, 30.0, 37.0, 46.0, 56.0, 66.0, 77.0, 89.0, 102.0, 118.0];
pub const WATERMELON: u8 = (TIER_COUNT - 1) as u8;
/// Two watermelons merging clear the jar of both and add this on top of their merge points.
pub const WATERMELON_BONUS: u32 = 100;
pub const MAX_FRUITS: usize = 128;
pub const MAX_EFFECTS: usize = 16;

pub const STEP: f32 = 1.0 / 120.0;
pub const SUBSTEPS: usize = 4;
const VELOCITY_ITERATIONS: usize = 10;
const POSITION_ITERATIONS: usize = 6;
pub const GRAVITY: f32 = 1500.0;
/// No fruit moves faster than this (2.5 units per sub-step, far below the smallest radius: no tunnelling).
pub const MAX_SPEED: f32 = 1200.0;
const RESTITUTION: f32 = 0.18;
/// Slower impacts than this don't bounce at all (so resting fruits never chatter).
const BOUNCE_SPEED: f32 = 70.0;
const FRUIT_FRICTION: f32 = 0.35;
const WALL_FRICTION: f32 = 0.3;
/// Overlap left alone (stops resting stacks from fighting their own correction).
const SLOP: f32 = 0.4;
const CORRECTION_SHARE: f32 = 0.8;
/// The most one position pass moves a pair apart: big overlaps (after a merge) part over a few frames, without a kick.
const MAX_CORRECTION: f32 = 3.0;
/// Contacts are looked at this far before touching (speculative contacts).
const CONTACT_MARGIN: f32 = 3.0;
/// Two fruits of one kind closer than touching plus this merge.
const MERGE_MARGIN: f32 = 1.0;
const LINEAR_DAMPING: f32 = 0.05;
const ANGULAR_DAMPING: f32 = 1.2;
/// A merged fruit grows from the size of its parts to its own size over this long.
pub const GROW_SECONDS: f32 = 0.15;
pub const DROP_COOLDOWN: f32 = 0.5;
pub const GAME_OVER_SECONDS: f32 = 2.0;
/// A fruit only counts for the warning line once it has been in the jar this long and moves slower than SETTLED_SPEED.
pub const SETTLE_GRACE_SECONDS: f32 = 1.0;
pub const SETTLED_SPEED: f32 = 60.0;
/// A first landing faster than this makes a soft thud.
const LAND_SPEED: f32 = 160.0;
const MAX_PAIRS: usize = 1024;
const SAVE_MAGIC: [u8; 4] = *b"FRM1";
const SAVE_HEADER_BYTES: usize = 32;
const SAVE_FRUIT_BYTES: usize = 25;
/// A fruit slower than this (and barely turning) for SLEEP_AFTER_SECONDS goes to sleep.
const SLEEP_SPEED: f32 = 6.0;
const SLEEP_SPIN: f32 = 0.3;
const SLEEP_AFTER_SECONDS: f32 = 0.6;
/// Something coming at a sleeping fruit faster than this wakes it.
const WAKE_SPEED: f32 = 25.0;
/// A merge or a cleared pair wakes every fruit within this distance of the new fruit's edge.
const WAKE_DISTANCE: f32 = 160.0;
/// The most speed a position correction takes away in one sub-step (see the end of `substep`).
const MAX_CORRECTION_SPEED: f32 = 40.0;

pub mod events {
    pub const DROP: u32 = 1;
    pub const MERGE: u32 = 2;
    pub const WATERMELON: u32 = 4;
    pub const GAME_OVER: u32 = 8;
    /// a merge into pineapple or bigger
    pub const BIG_MERGE: u32 = 16;
    /// a settled fruit just went over the warning line
    pub const WARNING: u32 = 32;
    pub const LAND: u32 = 64;
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Phase { Playing = 0, GameOver = 1 }

/// Points for merging two fruits of `tier` (cherries 1, strawberries 3, grapes 6 … melons 55, watermelons 66 + bonus).
pub fn merge_points(tier: u8) -> u32 {
    let next = tier as u32 + 1;
    next * (next + 1) / 2 + if tier == WATERMELON { WATERMELON_BONUS } else { 0 }
}

#[derive(Clone, Copy)]
pub struct Fruit {
    pub alive: bool,
    pub tier: u8,
    pub x: f32,
    pub y: f32,
    pub velocity_x: f32,
    pub velocity_y: f32,
    pub angle: f32,
    pub spin: f32,
    /// the size it is now (grows to RADII[tier] after a merge)
    pub radius: f32,
    pub age: f32,
    pub id: u32,
    pub has_landed: bool,
    /// at rest long enough to be held perfectly still (see `step`); wakes when hit or when something nearby merges
    pub asleep: bool,
    resting_seconds: f32,
    merged_this_step: bool,
}

const NO_FRUIT: Fruit = Fruit {
    alive: false, tier: 0, x: 0.0, y: 0.0, velocity_x: 0.0, velocity_y: 0.0, angle: 0.0, spin: 0.0, radius: 0.0, age: 0.0, id: 0,
    has_landed: false, asleep: false, resting_seconds: 0.0, merged_this_step: false,
};

impl Fruit {
    pub fn speed(&self) -> f32 { (self.velocity_x * self.velocity_x + self.velocity_y * self.velocity_y).sqrt() }
    /// mass ∝ area; a sleeping fruit acts as solid ground (it doesn't move until woken)
    fn inverse_mass(&self) -> f32 { if self.asleep { 0.0 } else { 1.0 / (self.radius * self.radius) } }
    /// a disc: I = m r² / 2
    fn inverse_inertia(&self) -> f32 { if self.asleep { 0.0 } else { 2.0 / (self.radius * self.radius * self.radius * self.radius) } }
    fn wake(&mut self) { self.asleep = false; self.resting_seconds = 0.0; }
}

/// A merge (or a watermelon clear) this frame, for the pop effect.
#[derive(Clone, Copy, Default)]
pub struct Effect { pub x: f32, pub y: f32, pub tier: u8, pub points: u32 }

pub struct World {
    pub fruits: [Fruit; MAX_FRUITS],
    pub phase: Phase,
    pub score: u32,
    pub held_tier: u8,
    pub next_tier: u8,
    pub aim_x: f32,
    pub drop_cooldown: f32,
    pub over_seconds: f32,
    pub merges: u32,
    pub watermelons: u32,
    pub largest_tier: u8,
    pub drops: u32,
    pub effects: [Effect; MAX_EFFECTS],
    pub effect_count: usize,
    pub events: u32,
    pub merging_enabled: bool,
    accumulator: f32,
    random_state: u32,
    next_id: u32,
    order: [u8; MAX_FRUITS],
    before_correction: [(f32, f32); MAX_FRUITS],
    pairs: [(u8, u8); MAX_PAIRS],
    pair_impulses: [Impulses; MAX_PAIRS],
    wall_impulses: [[Impulses; 3]; MAX_FRUITS],
    pair_count: usize,
}

/// What a contact has pushed so far this sub-step, and the normal speed it aims for.
#[derive(Clone, Copy, Default)]
struct Impulses { normal: f32, tangent: f32, target: f32 }

impl World {
    pub fn new(seed: u32) -> World {
        let mut world = World {
            fruits: [NO_FRUIT; MAX_FRUITS], phase: Phase::Playing, score: 0, held_tier: 0, next_tier: 0, aim_x: JAR_WIDTH / 2.0,
            drop_cooldown: 0.0, over_seconds: 0.0, merges: 0, watermelons: 0, largest_tier: 0, drops: 0,
            effects: [Effect::default(); MAX_EFFECTS], effect_count: 0, events: 0, merging_enabled: true, accumulator: 0.0,
            random_state: 1, next_id: 1, order: [0; MAX_FRUITS], before_correction: [(0.0, 0.0); MAX_FRUITS], pairs: [(0, 0); MAX_PAIRS], pair_impulses: [Impulses { normal: 0.0, tangent: 0.0, target: 0.0 }; MAX_PAIRS],
            wall_impulses: [[Impulses { normal: 0.0, tangent: 0.0, target: 0.0 }; 3]; MAX_FRUITS], pair_count: 0,
        };
        world.restart(seed);
        world
    }

    pub fn restart(&mut self, seed: u32) {
        self.fruits = [NO_FRUIT; MAX_FRUITS];
        self.phase = Phase::Playing;
        self.score = 0;
        self.drop_cooldown = 0.0;
        self.over_seconds = 0.0;
        self.merges = 0;
        self.watermelons = 0;
        self.largest_tier = 0;
        self.drops = 0;
        self.effect_count = 0;
        self.events = 0;
        self.accumulator = 0.0;
        self.next_id = 1;
        // splitmix-style scramble so nearby seeds give different games; never zero (xorshift)
        let mut state = seed.wrapping_mul(0x9E37_79B9).wrapping_add(0x7F4A_7C15);
        state ^= state >> 15;
        self.random_state = if state == 0 { 0x1234_5678 } else { state };
        self.held_tier = self.random_spawn_tier();
        self.next_tier = self.random_spawn_tier();
        self.aim_x = JAR_WIDTH / 2.0;
    }

    fn random(&mut self) -> u32 {
        let mut state = self.random_state;
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        self.random_state = state;
        state
    }

    pub fn random_spawn_tier(&mut self) -> u8 { (self.random() % SPAWN_TIERS) as u8 }

    /// Where the fruit in hand can be: its whole width inside the jar.
    pub fn set_aim(&mut self, x: f32) {
        let radius = RADII[self.held_tier as usize];
        self.aim_x = if x.is_nan() { JAR_WIDTH / 2.0 } else { x.max(radius).min(JAR_WIDTH - radius) };
    }

    pub fn can_drop(&self) -> bool { self.phase == Phase::Playing && self.drop_cooldown <= 0.0 && self.free_slot().is_some() }

    /// Drops the fruit in hand at the aim; the next one comes into the hand after a short wait.
    pub fn drop_fruit(&mut self) -> bool {
        if !self.can_drop() { return false; }
        let tier = self.held_tier;
        self.set_aim(self.aim_x);
        let x = self.aim_x;
        if !self.spawn(tier, x, DROP_Y, 0.0) { return false; }
        if let Some(index) = self.newest() { self.fruits[index].velocity_y = 80.0; }
        self.held_tier = self.next_tier;
        self.next_tier = self.random_spawn_tier();
        self.set_aim(self.aim_x);
        self.drop_cooldown = DROP_COOLDOWN;
        self.drops += 1;
        self.events |= events::DROP;
        true
    }

    fn newest(&self) -> Option<usize> {
        let mut best: Option<usize> = None;
        for index in 0..MAX_FRUITS {
            if self.fruits[index].alive && best.map_or(true, |other| self.fruits[index].id > self.fruits[other].id) { best = Some(index); }
        }
        best
    }

    fn free_slot(&self) -> Option<usize> { (0..MAX_FRUITS).find(|&index| !self.fruits[index].alive) }

    /// Puts a fruit in the jar (full size, at rest). False when the jar holds MAX_FRUITS already.
    pub fn spawn(&mut self, tier: u8, x: f32, y: f32, age: f32) -> bool {
        let Some(index) = self.free_slot() else { return false };
        let tier = tier.min(WATERMELON);
        let radius = RADII[tier as usize];
        self.fruits[index] = Fruit {
            alive: true, tier, x: x.max(radius).min(JAR_WIDTH - radius), y: y.min(JAR_HEIGHT - radius), radius, age, id: self.next_id,
            ..NO_FRUIT
        };
        self.next_id += 1;
        if tier > self.largest_tier { self.largest_tier = tier; }
        true
    }

    pub fn fruit_count(&self) -> usize { self.fruits.iter().filter(|fruit| fruit.alive).count() }

    /// The run as bytes, so a refresh can bring it back: score and counters, the fruit in hand and next, and every
    /// fruit's place, motion and turn (little-endian; checked by `restore`).
    pub fn save(&self) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(SAVE_HEADER_BYTES + MAX_FRUITS * SAVE_FRUIT_BYTES);
        bytes.extend_from_slice(&SAVE_MAGIC);
        for value in [self.score, self.merges, self.watermelons, self.drops, self.random_state] { bytes.extend_from_slice(&value.to_le_bytes()); }
        bytes.extend_from_slice(&[self.held_tier, self.next_tier, self.largest_tier, self.fruit_count() as u8]);
        bytes.extend_from_slice(&self.aim_x.to_le_bytes());
        for fruit in self.fruits.iter().filter(|fruit| fruit.alive) {
            bytes.push(fruit.tier);
            for value in [fruit.x, fruit.y, fruit.velocity_x, fruit.velocity_y, fruit.angle, fruit.spin] { bytes.extend_from_slice(&value.to_le_bytes()); }
        }
        bytes
    }

    /// Brings back a run from `save`. Anything malformed or impossible is refused (false) and the world is left as it was.
    pub fn restore(&mut self, bytes: &[u8]) -> bool {
        if bytes.len() < SAVE_HEADER_BYTES || bytes[..4] != SAVE_MAGIC { return false; }
        let read_u32 = |at: usize| u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
        let read_f32 = |at: usize| f32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
        let (score, merges, watermelons, drops, random_state) = (read_u32(4), read_u32(8), read_u32(12), read_u32(16), read_u32(20));
        let (held_tier, next_tier, largest_tier, count) = (bytes[24], bytes[25], bytes[26], bytes[27] as usize);
        let aim_x = read_f32(28);
        if count > MAX_FRUITS || bytes.len() != SAVE_HEADER_BYTES + count * SAVE_FRUIT_BYTES { return false; }
        if held_tier as u32 >= SPAWN_TIERS || next_tier as u32 >= SPAWN_TIERS || largest_tier as usize >= TIER_COUNT || random_state == 0 || !aim_x.is_finite() { return false; }
        let mut fruits = [NO_FRUIT; MAX_FRUITS];
        for (index, fruit) in fruits.iter_mut().take(count).enumerate() {
            let at = SAVE_HEADER_BYTES + index * SAVE_FRUIT_BYTES;
            let tier = bytes[at];
            if tier as usize >= TIER_COUNT { return false; }
            let [x, y, velocity_x, velocity_y, angle, spin] = [0, 1, 2, 3, 4, 5].map(|field| read_f32(at + 1 + field * 4));
            let radius = RADII[tier as usize];
            let is_sane = [x, y, velocity_x, velocity_y, angle, spin].iter().all(|value| value.is_finite())
                && x >= radius - 1.0 && x <= JAR_WIDTH - radius + 1.0 && y >= -JAR_HEIGHT && y <= JAR_HEIGHT - radius + 1.0
                && velocity_x.abs() <= MAX_SPEED && velocity_y.abs() <= MAX_SPEED && spin.abs() <= 1000.0;
            if !is_sane { return false; }
            *fruit = Fruit { alive: true, tier, x, y, velocity_x, velocity_y, angle, spin, radius, age: SETTLE_GRACE_SECONDS, id: index as u32 + 1, has_landed: true, ..NO_FRUIT };
        }
        self.restart(1);
        self.fruits = fruits;
        self.next_id = count as u32 + 1;
        self.score = score;
        self.merges = merges;
        self.watermelons = watermelons;
        self.drops = drops;
        self.random_state = random_state;
        self.held_tier = held_tier;
        self.next_tier = next_tier;
        self.largest_tier = largest_tier;
        self.set_aim(aim_x);
        true
    }

    /// Runs the simulation for `seconds` (fixed steps; a gap over 0.1 s, e.g. a hidden tab, is dropped). Returns event bits.
    pub fn advance(&mut self, seconds: f32) -> u32 {
        self.events = 0;
        self.effect_count = 0;
        if self.phase != Phase::Playing || !(seconds > 0.0) { return 0; }
        if seconds > 0.1 { return 0; }
        self.accumulator += seconds;
        let mut steps = 0;
        while self.accumulator >= STEP && steps < 8 {
            self.accumulator -= STEP;
            self.step();
            steps += 1;
            if self.phase != Phase::Playing { self.accumulator = 0.0; break; }
        }
        if self.accumulator > STEP { self.accumulator = 0.0; }
        self.events
    }

    pub fn step(&mut self) {
        if self.drop_cooldown > 0.0 { self.drop_cooldown -= STEP; }
        // merged fruits grow first, so the solver below fits them in this same step
        for fruit in self.fruits.iter_mut().filter(|fruit| fruit.alive) {
            fruit.age += STEP;
            fruit.merged_this_step = false;
            let full = RADII[fruit.tier as usize];
            if fruit.radius < full {
                let previous = RADII[(fruit.tier as usize).saturating_sub(1)];
                fruit.radius = (fruit.radius + (full - previous) * STEP / GROW_SECONDS).min(full);
            }
        }
        let substep = STEP / SUBSTEPS as f32;
        for _ in 0..SUBSTEPS { self.substep(substep); }
        for fruit in self.fruits.iter_mut().filter(|fruit| fruit.alive && !fruit.asleep) {
            let resting = fruit.has_landed && fruit.speed() < SLEEP_SPEED && fruit.spin.abs() < SLEEP_SPIN && fruit.radius >= RADII[fruit.tier as usize];
            fruit.resting_seconds = if resting { fruit.resting_seconds + STEP } else { 0.0 };
            if fruit.resting_seconds >= SLEEP_AFTER_SECONDS {
                fruit.asleep = true;
                fruit.velocity_x = 0.0;
                fruit.velocity_y = 0.0;
                fruit.spin = 0.0;
            }
        }
        if self.merging_enabled { self.merge_touching(); }
        self.check_warning_line();
    }

    fn substep(&mut self, dt: f32) {
        let linear_keep = 1.0 - LINEAR_DAMPING * dt;
        let angular_keep = 1.0 - ANGULAR_DAMPING * dt;
        for fruit in self.fruits.iter_mut().filter(|fruit| fruit.alive && !fruit.asleep) {
            fruit.velocity_y += GRAVITY * dt;
            fruit.velocity_x *= linear_keep;
            fruit.velocity_y *= linear_keep;
            fruit.spin *= angular_keep;
        }
        self.find_pairs(CONTACT_MARGIN + MAX_SPEED * dt);
        // impulses add up over the iterations (normal ≥ 0, friction within ±μ × normal), as in a sequential-impulse solver
        for pair in 0..self.pair_count { self.pair_impulses[pair] = Impulses::default(); }
        for index in 0..MAX_FRUITS { self.wall_impulses[index] = [Impulses::default(); 3]; }
        for iteration in 0..VELOCITY_ITERATIONS {
            for pair in 0..self.pair_count {
                let (first, second) = self.pairs[pair];
                self.solve_pair_velocity(pair, first as usize, second as usize, dt, iteration == 0);
            }
            for index in 0..MAX_FRUITS { if self.fruits[index].alive && !self.fruits[index].asleep { self.solve_wall_velocity(index, dt, iteration == 0); } }
        }
        for fruit in self.fruits.iter_mut().filter(|fruit| fruit.alive && !fruit.asleep) {
            let speed = fruit.speed();
            if speed > MAX_SPEED {
                let scale = MAX_SPEED / speed;
                fruit.velocity_x *= scale;
                fruit.velocity_y *= scale;
            }
            fruit.x += fruit.velocity_x * dt;
            fruit.y += fruit.velocity_y * dt;
            fruit.angle += fruit.spin * dt;
            if fruit.angle > 6.283_185 { fruit.angle -= 6.283_185; } else if fruit.angle < -6.283_185 { fruit.angle += 6.283_185; }
        }
        for index in 0..MAX_FRUITS { self.before_correction[index] = (self.fruits[index].x, self.fruits[index].y); }
        for _ in 0..POSITION_ITERATIONS {
            for pair in 0..self.pair_count {
                let (first, second) = self.pairs[pair];
                self.correct_pair(first as usize, second as usize);
            }
            for fruit in self.fruits.iter_mut().filter(|fruit| fruit.alive) { keep_inside(fruit); }
        }
        // A small correction (a fruit resting in a stack sinking a hair) also takes that sinking speed away, so fruits at
        // rest really stop; the change is capped, so parting a big overlap never kicks a fruit.
        for index in 0..MAX_FRUITS {
            let fruit = &mut self.fruits[index];
            if !fruit.alive || fruit.asleep { continue; }
            let (x, y) = self.before_correction[index];
            let change_x = (fruit.x - x) / dt;
            let change_y = (fruit.y - y) / dt;
            let size = (change_x * change_x + change_y * change_y).sqrt();
            if size <= 0.0 { continue; }
            let scale = size.min(MAX_CORRECTION_SPEED) / size;
            let added_x = change_x * scale;
            let added_y = change_y * scale;
            // only take away speed going into the correction (never add speed beyond stopping)
            if added_x * fruit.velocity_x < 0.0 { fruit.velocity_x = if fruit.velocity_x.abs() < added_x.abs() { 0.0 } else { fruit.velocity_x + added_x }; }
            if added_y * fruit.velocity_y < 0.0 { fruit.velocity_y = if fruit.velocity_y.abs() < added_y.abs() { 0.0 } else { fruit.velocity_y + added_y }; }
        }
    }

    /// Pairs of fruits closer than `margin` (sweep along x over the fruits sorted by their left edge).
    fn find_pairs(&mut self, margin: f32) {
        let mut count = 0;
        for index in 0..MAX_FRUITS { if self.fruits[index].alive { self.order[count] = index as u8; count += 1; } }
        // insertion sort: the order barely changes between sub-steps
        for position in 1..count {
            let item = self.order[position];
            let key = self.fruits[item as usize].x - self.fruits[item as usize].radius;
            let mut slot = position;
            while slot > 0 {
                let before = self.order[slot - 1] as usize;
                if self.fruits[before].x - self.fruits[before].radius <= key { break; }
                self.order[slot] = self.order[slot - 1];
                slot -= 1;
            }
            self.order[slot] = item;
        }
        self.pair_count = 0;
        for position in 0..count {
            let first = self.order[position] as usize;
            let reach = self.fruits[first].x + self.fruits[first].radius + margin;
            for other in position + 1..count {
                let second = self.order[other] as usize;
                if self.fruits[second].x - self.fruits[second].radius > reach { break; }
                let (a, b) = (&self.fruits[first], &self.fruits[second]);
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                let reach_both = a.radius + b.radius + margin;
                if dx * dx + dy * dy < reach_both * reach_both && self.pair_count < MAX_PAIRS {
                    self.pairs[self.pair_count] = (first as u8, second as u8);
                    self.pair_count += 1;
                }
            }
        }
    }

    fn solve_pair_velocity(&mut self, pair: usize, first: usize, second: usize, dt: f32, is_first_pass: bool) {
        let (mut a, mut b) = (self.fruits[first], self.fruits[second]);
        if a.asleep && b.asleep { return; }
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distance_squared = dx * dx + dy * dy;
        let (normal_x, normal_y, distance) = if distance_squared > 1e-6 {
            let distance = distance_squared.sqrt();
            (dx / distance, dy / distance, distance)
        } else { (0.0, 1.0, 0.0) };
        let gap = distance - a.radius - b.radius;
        let normal_speed = (b.velocity_x - a.velocity_x) * normal_x + (b.velocity_y - a.velocity_y) * normal_y;
        let mut impulses = self.pair_impulses[pair];
        if is_first_pass {
            // a fruit hitting a sleeping one (not just settling onto it) wakes it
            if gap <= 0.5 && normal_speed < -WAKE_SPEED { a.wake(); b.wake(); }
            // speculative: a pair still apart may only close the gap it has this sub-step; touching ones bounce a little
            impulses.target = if gap > 0.0 { -gap / dt } else if normal_speed < -BOUNCE_SPEED { -RESTITUTION * normal_speed } else { 0.0 };
            if gap <= 0.5 {
                for fruit in [&mut a, &mut b] {
                    if !fruit.has_landed {
                        fruit.has_landed = true;
                        if -normal_speed > LAND_SPEED { self.events |= events::LAND; }
                    }
                }
            }
        }
        let inverse_masses = a.inverse_mass() + b.inverse_mass();
        if inverse_masses <= 0.0 { return; }
        let total_normal = (impulses.normal + (impulses.target - normal_speed) / inverse_masses).max(0.0);
        let normal_impulse = total_normal - impulses.normal;
        impulses.normal = total_normal;
        a.velocity_x -= normal_x * normal_impulse * a.inverse_mass();
        a.velocity_y -= normal_y * normal_impulse * a.inverse_mass();
        b.velocity_x += normal_x * normal_impulse * b.inverse_mass();
        b.velocity_y += normal_y * normal_impulse * b.inverse_mass();
        if gap <= 0.5 {
            // friction at the contact point, which also sets the fruits rolling
            let tangent_x = -normal_y;
            let tangent_y = normal_x;
            let tangent_speed = (b.velocity_x - a.velocity_x) * tangent_x + (b.velocity_y - a.velocity_y) * tangent_y - b.spin * b.radius - a.spin * a.radius;
            let tangent_mass = inverse_masses + a.radius * a.radius * a.inverse_inertia() + b.radius * b.radius * b.inverse_inertia();
            let limit = FRUIT_FRICTION * impulses.normal;
            let total_tangent = (impulses.tangent - tangent_speed / tangent_mass).max(-limit).min(limit);
            let tangent_impulse = total_tangent - impulses.tangent;
            impulses.tangent = total_tangent;
            a.velocity_x -= tangent_x * tangent_impulse * a.inverse_mass();
            a.velocity_y -= tangent_y * tangent_impulse * a.inverse_mass();
            b.velocity_x += tangent_x * tangent_impulse * b.inverse_mass();
            b.velocity_y += tangent_y * tangent_impulse * b.inverse_mass();
            a.spin -= a.radius * tangent_impulse * a.inverse_inertia();
            b.spin -= b.radius * tangent_impulse * b.inverse_inertia();
        }
        self.pair_impulses[pair] = impulses;
        self.fruits[first] = a;
        self.fruits[second] = b;
    }

    fn solve_wall_velocity(&mut self, index: usize, dt: f32, is_first_pass: bool) {
        let mut fruit = self.fruits[index];
        // (normal pointing from the wall into the jar, gap to the wall): left, right, floor
        let walls = [(1.0, 0.0, fruit.x - fruit.radius), (-1.0, 0.0, JAR_WIDTH - fruit.x - fruit.radius), (0.0, -1.0, JAR_HEIGHT - fruit.y - fruit.radius)];
        for (wall, (normal_x, normal_y, gap)) in walls.into_iter().enumerate() {
            if gap > CONTACT_MARGIN + MAX_SPEED * dt { continue; }
            let mut impulses = self.wall_impulses[index][wall];
            let normal_speed = fruit.velocity_x * normal_x + fruit.velocity_y * normal_y;
            if is_first_pass {
                impulses.target = if gap > 0.0 { -gap / dt } else if normal_speed < -BOUNCE_SPEED { -RESTITUTION * normal_speed } else { 0.0 };
                if gap <= 0.5 && !fruit.has_landed {
                    fruit.has_landed = true;
                    if -normal_speed > LAND_SPEED { self.events |= events::LAND; }
                }
            }
            // impulses here are per unit mass (a wall doesn't move)
            let total_normal = (impulses.normal + impulses.target - normal_speed).max(0.0);
            let change = total_normal - impulses.normal;
            impulses.normal = total_normal;
            fruit.velocity_x += normal_x * change;
            fruit.velocity_y += normal_y * change;
            if gap <= 0.5 {
                let tangent_x = -normal_y;
                let tangent_y = normal_x;
                // the contact point sits at -normal × radius from the centre
                let tangent_speed = fruit.velocity_x * tangent_x + fruit.velocity_y * tangent_y - fruit.spin * fruit.radius;
                let tangent_mass = 1.0 + fruit.radius * fruit.radius * fruit.inverse_inertia() / fruit.inverse_mass();
                let limit = WALL_FRICTION * impulses.normal;
                let total_tangent = (impulses.tangent - tangent_speed / tangent_mass).max(-limit).min(limit);
                let tangent_change = total_tangent - impulses.tangent;
                impulses.tangent = total_tangent;
                fruit.velocity_x += tangent_x * tangent_change;
                fruit.velocity_y += tangent_y * tangent_change;
                fruit.spin -= fruit.radius * tangent_change * fruit.inverse_inertia() / fruit.inverse_mass();
            }
            self.wall_impulses[index][wall] = impulses;
        }
        self.fruits[index] = fruit;
    }

    fn correct_pair(&mut self, first: usize, second: usize) {
        let (a, b) = (self.fruits[first], self.fruits[second]);
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distance_squared = dx * dx + dy * dy;
        let reach = a.radius + b.radius;
        if distance_squared >= reach * reach { return; }
        let (normal_x, normal_y, distance) = if distance_squared > 1e-6 {
            let distance = distance_squared.sqrt();
            (dx / distance, dy / distance, distance)
        } else {
            // exactly on top of each other: part them sideways, alternating by id so stacks don't drift one way
            (if (a.id + b.id) % 2 == 0 { 1.0 } else { -1.0 }, 0.0, 0.0)
        };
        let overlap = reach - distance - SLOP;
        if overlap <= 0.0 { return; }
        let push = (overlap * CORRECTION_SHARE).min(MAX_CORRECTION);
        let total = a.inverse_mass() + b.inverse_mass();
        if total <= 0.0 { return; }
        let share_a = a.inverse_mass() / total;
        let share_b = b.inverse_mass() / total;
        self.fruits[first].x -= normal_x * push * share_a;
        self.fruits[first].y -= normal_y * push * share_a;
        self.fruits[second].x += normal_x * push * share_b;
        self.fruits[second].y += normal_y * push * share_b;
    }

    fn merge_touching(&mut self) {
        self.find_pairs(MERGE_MARGIN);
        for pair in 0..self.pair_count {
            let (first, second) = (self.pairs[pair].0 as usize, self.pairs[pair].1 as usize);
            let (a, b) = (self.fruits[first], self.fruits[second]);
            if !a.alive || !b.alive || a.tier != b.tier || a.merged_this_step || b.merged_this_step { continue; }
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let reach = a.radius + b.radius + MERGE_MARGIN;
            if dx * dx + dy * dy > reach * reach { continue; }
            // where they touch: along the line between the centres, in proportion to their sizes
            let share = a.radius / (a.radius + b.radius);
            let contact_x = a.x + dx * share;
            let contact_y = a.y + dy * share;
            let points = merge_points(a.tier);
            self.score += points;
            self.merges += 1;
            self.fruits[first].alive = false;
            self.fruits[second].alive = false;
            // what was resting on (or next to) the pair can move again
            self.wake_near(contact_x, contact_y, RADII[(a.tier as usize + 1).min(TIER_COUNT - 1)] + WAKE_DISTANCE);
            if self.effect_count < MAX_EFFECTS {
                self.effects[self.effect_count] = Effect { x: contact_x, y: contact_y, tier: a.tier, points };
                self.effect_count += 1;
            }
            if a.tier == WATERMELON {
                self.watermelons += 1;
                self.events |= events::MERGE | events::WATERMELON;
                continue;
            }
            let tier = a.tier + 1;
            let radius = a.radius.max(b.radius);
            // (real masses: a sleeping part's solver mass is infinite)
            let mass_a = a.radius * a.radius;
            let mass_b = b.radius * b.radius;
            let total = mass_a + mass_b;
            self.fruits[first] = Fruit {
                alive: true, tier, radius,
                x: contact_x.max(radius).min(JAR_WIDTH - radius), y: contact_y.min(JAR_HEIGHT - radius),
                velocity_x: (a.velocity_x * mass_a + b.velocity_x * mass_b) / total,
                velocity_y: (a.velocity_y * mass_a + b.velocity_y * mass_b) / total,
                angle: a.angle, spin: (a.spin + b.spin) * 0.5, age: 0.0, id: self.next_id, has_landed: true, merged_this_step: true,
                asleep: false, resting_seconds: 0.0,
            };
            self.next_id += 1;
            if tier > self.largest_tier { self.largest_tier = tier; }
            self.events |= events::MERGE;
            if tier >= 7 { self.events |= events::BIG_MERGE; }
        }
    }

    fn wake_near(&mut self, x: f32, y: f32, distance: f32) {
        for fruit in self.fruits.iter_mut().filter(|fruit| fruit.alive && fruit.asleep) {
            let reach = distance + fruit.radius;
            if (fruit.x - x) * (fruit.x - x) + (fruit.y - y) * (fruit.y - y) < reach * reach { fruit.wake(); }
        }
    }

    /// Is a settled fruit sticking up over the warning line? Two seconds of that ends the game.
    fn check_warning_line(&mut self) {
        let over = self.fruits.iter().any(|fruit| fruit.alive && is_over_line(fruit));
        if over {
            if self.over_seconds <= 0.0 { self.events |= events::WARNING; }
            self.over_seconds += STEP;
            if self.over_seconds >= GAME_OVER_SECONDS {
                self.phase = Phase::GameOver;
                self.events |= events::GAME_OVER;
            }
        } else {
            self.over_seconds = 0.0;
        }
    }
}

/// A settled fruit (in the jar a while, moving slowly) whose top is above the warning line.
pub fn is_over_line(fruit: &Fruit) -> bool {
    fruit.age >= SETTLE_GRACE_SECONDS && fruit.speed() < SETTLED_SPEED && fruit.y - fruit.radius < DANGER_Y
}

fn keep_inside(fruit: &mut Fruit) {
    if fruit.x < fruit.radius { fruit.x = fruit.radius; }
    if fruit.x > JAR_WIDTH - fruit.radius { fruit.x = JAR_WIDTH - fruit.radius; }
    if fruit.y > JAR_HEIGHT - fruit.radius { fruit.y = JAR_HEIGHT - fruit.radius; }
}
