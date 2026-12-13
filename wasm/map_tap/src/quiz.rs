//! A round of Map Tap: which prompts are asked, judging each tap, scoring, and a byte save.
use crate::geometry::{ShapeKind, Shapes};
use crate::projection::{haversine_km, Projection};

/// The layer of tappable land (countries on the world map, states and union territories on the India map).
pub const LAND_LAYER: u8 = 0;
pub const MAX_ROUND: usize = 20;

/// Scoring. A correct answer earns BASE, plus up to SPEED_BONUS when it comes fast, plus a streak bonus.
pub const BASE_POINTS: u32 = 100;
pub const SPEED_BONUS: f64 = 50.0;
/// full speed bonus up to this many seconds, falling linearly to 0 at SPEED_ZERO_SECONDS
pub const SPEED_FULL_SECONDS: f64 = 2.0;
pub const SPEED_ZERO_SECONDS: f64 = 12.0;
pub const STREAK_STEP: u32 = 20;
pub const STREAK_CAP: u32 = 6;
/// A near miss on a place, river, sea or range earns up to this much, less the further away the tap was.
pub const PARTIAL_POINTS: f64 = 70.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Target {
    /// tap the right country / state (judged by which area the tap picks)
    Land(usize),
    /// a mountain, volcano, wonder or historic place (longitude, latitude), judged by distance
    Point(f64, f64),
    /// a river (a line shape), judged by distance to the line
    Line(usize),
    /// a sea, lake or mountain range (an area shape), judged by distance (0 inside)
    Water(usize),
}

#[derive(Clone, Copy, Debug)]
pub struct Prompt { pub groups: u32, pub category: u8, pub tier: u8, pub key: u32, pub target: Target }

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Answer { pub prompt: u16, pub correct: bool, pub points: u32, pub distance_km: f32, pub tapped: i32, pub tolerance_km: f32 }

/// How forgiving taps are. Pixel sizes become map units through the current zoom (units per CSS pixel).
#[derive(Clone, Copy, Debug)]
pub struct Tolerance {
    /// a tap this close to a tiny place's marker picks it
    pub marker_px: f64,
    /// a tap this close to a country's edge (but outside every country) still picks it
    pub land_edge_px: f64,
    /// a tap this close to a place, river, sea or range counts as correct, kept within min_km … max_km
    pub nature_px: f64,
    pub min_km: f64,
    pub max_km: f64,
    /// a miss earns partial points falling to 0 at this distance
    pub partial_falloff_km: f64,
}
impl Default for Tolerance {
    fn default() -> Self { Tolerance { marker_px: 16.0, land_edge_px: 8.0, nature_px: 24.0, min_km: 60.0, max_km: 400.0, partial_falloff_km: 2000.0 } }
}

/// xorshift32: small and deterministic, so a seed replays the same round.
#[derive(Clone, Copy, Debug)]
pub struct Random(pub u32);
impl Random {
    pub fn new(seed: u32) -> Random { Random(if seed == 0 { 0x9e37_79b9 } else { seed }) }
    pub fn next(&mut self) -> u32 { let mut x = self.0; x ^= x << 13; x ^= x >> 17; x ^= x << 5; self.0 = x; x }
    pub fn below(&mut self, limit: usize) -> usize { if limit == 0 { 0 } else { (self.next() as u64 * limit as u64 >> 32) as usize } }
}

pub fn speed_bonus(seconds: f64) -> u32 {
    if !(seconds.is_finite()) || seconds >= SPEED_ZERO_SECONDS { return 0; }
    if seconds <= SPEED_FULL_SECONDS { return SPEED_BONUS as u32; }
    (SPEED_BONUS * (SPEED_ZERO_SECONDS - seconds) / (SPEED_ZERO_SECONDS - SPEED_FULL_SECONDS)).round() as u32
}
/// The bonus for the `streak`-th correct answer in a row (the first earns nothing extra).
pub fn streak_bonus(streak: u32) -> u32 { STREAK_STEP * (streak.min(STREAK_CAP).max(1) - 1) }
pub fn partial_points(distance_km: f64, falloff_km: f64) -> u32 {
    if falloff_km <= 0.0 || !distance_km.is_finite() { return 0; }
    (PARTIAL_POINTS * (1.0 - distance_km / falloff_km).max(0.0)).round() as u32
}

pub struct Quiz {
    pub prompts: Vec<Prompt>,
    pub round: Vec<u16>,
    pub answers: Vec<Answer>,
    pub score: u32,
    pub streak: u32,
    pub best_streak: u32,
    pub random: Random,
    pub tolerance: Tolerance,
}

impl Quiz {
    pub fn new() -> Quiz {
        Quiz { prompts: Vec::new(), round: Vec::new(), answers: Vec::new(), score: 0, streak: 0, best_streak: 0, random: Random::new(1), tolerance: Tolerance::default() }
    }

    /// Picks up to `count` prompts whose groups meet `group_mask` and whose category is in `category_mask`.
    /// Easy (hard = false) asks tier-1 prompts and tops up from harder ones only if there are too few. No target is asked twice.
    pub fn start(&mut self, seed: u32, group_mask: u32, category_mask: u32, hard: bool, count: usize) -> usize {
        self.random = Random::new(seed);
        self.round.clear();
        self.answers.clear();
        self.score = 0;
        self.streak = 0;
        self.best_streak = 0;
        let count = count.min(MAX_ROUND);
        let matches = |prompt: &Prompt| prompt.groups & group_mask != 0 && category_mask & (1 << prompt.category) != 0;
        let mut used_keys: Vec<u32> = Vec::new();
        // easy rounds ask tier-1 prompts first and top up from harder ones only when those run out
        let phases: &[bool] = if hard { &[true] } else { &[false, true] };
        for &include_hard in phases {
            let mut buckets: Vec<Vec<u16>> = Vec::new();
            for category in 0..32u8 {
                if category_mask & (1 << category) == 0 { continue; }
                let list: Vec<u16> = (0..self.prompts.len())
                    .filter(|&index| { let prompt = &self.prompts[index]; prompt.category == category && matches(prompt) && (include_hard || prompt.tier <= 1) })
                    .map(|index| index as u16).collect();
                if !list.is_empty() { buckets.push(list); }
            }
            while self.round.len() < count {
                for list in buckets.iter_mut() { list.retain(|&index| !used_keys.contains(&self.prompts[index as usize].key)); }
                buckets.retain(|list| !list.is_empty());
                if buckets.is_empty() { break; }
                // categories take turns at random, so a mixed round really is mixed
                let bucket = self.random.below(buckets.len());
                let list = &mut buckets[bucket];
                let chosen = list.swap_remove(self.random.below(list.len()));
                used_keys.push(self.prompts[chosen as usize].key);
                self.round.push(chosen);
            }
        }
        self.round.len()
    }

    pub fn current(&self) -> Option<usize> { self.round.get(self.answers.len()).map(|&index| index as usize) }
    pub fn is_finished(&self) -> bool { !self.round.is_empty() && self.answers.len() >= self.round.len() }

    /// Judges a tap at map position (x, y) for the current prompt after `seconds`; `units_per_px` is the zoom.
    pub fn answer(&mut self, shapes: &Shapes, projection: &Projection, x: f64, y: f64, seconds: f64, units_per_px: f64) -> Option<Answer> {
        let prompt_index = self.current()?;
        let prompt = self.prompts[prompt_index];
        let tolerance = self.tolerance;
        let (longitude, latitude) = projection.unproject(x, y);
        let km_per_unit = {
            let (east_longitude, east_latitude) = projection.unproject(x + 1.0, y);
            let (south_longitude, south_latitude) = projection.unproject(x, y + 1.0);
            (haversine_km(longitude, latitude, east_longitude, east_latitude) + haversine_km(longitude, latitude, south_longitude, south_latitude)) / 2.0
        };
        let tolerance_km = (tolerance.nature_px * units_per_px * km_per_unit).max(tolerance.min_km).min(tolerance.max_km);
        let tapped = shapes.pick(LAND_LAYER, x, y, tolerance.marker_px * units_per_px, tolerance.land_edge_px * units_per_px);
        let distance_to = |shape: usize| -> f64 {
            match shapes.nearest(shape, x, y) {
                Some(nearest) => { let (nearest_longitude, nearest_latitude) = projection.unproject(nearest.x, nearest.y); haversine_km(longitude, latitude, nearest_longitude, nearest_latitude) }
                None => f64::INFINITY,
            }
        };
        let (correct, distance_km, is_land) = match prompt.target {
            Target::Land(shape) => {
                let correct = tapped == Some(shape);
                (correct, if correct || shapes.contains(shape, x, y) { 0.0 } else { distance_to(shape) }, true)
            }
            Target::Point(target_longitude, target_latitude) => {
                let distance = haversine_km(longitude, latitude, target_longitude, target_latitude);
                (distance <= tolerance_km, distance, false)
            }
            Target::Line(shape) => { let distance = distance_to(shape); (distance <= tolerance_km, distance, false) }
            Target::Water(shape) => {
                let distance = if shapes.contains(shape, x, y) { 0.0 } else { distance_to(shape) };
                (distance <= tolerance_km, distance, false)
            }
        };
        let points = if correct {
            self.streak += 1;
            self.best_streak = self.best_streak.max(self.streak);
            BASE_POINTS + speed_bonus(seconds) + streak_bonus(self.streak)
        } else {
            self.streak = 0;
            if is_land { 0 } else { partial_points(distance_km, tolerance.partial_falloff_km) }
        };
        self.score += points;
        let answer = Answer { prompt: prompt_index as u16, correct, points, distance_km: distance_km.min(1e6) as f32, tapped: tapped.map_or(-1, |index| index as i32), tolerance_km: tolerance_km as f32 };
        self.answers.push(answer);
        Some(answer)
    }

    // ---------- Save ----------
    /// Bytes: "MT", version 1, prompt count (u16), random state (u32), round length, the round's prompt indices (u16 each),
    /// answer count, score (u32), streak, best streak, each answer (prompt u16, correct u8, points u16, distance f32,
    /// tapped i32, tolerance f32) and an FNV-1a checksum of everything before it.
    pub fn save(&self) -> Vec<u8> {
        let mut bytes = vec![b'M', b'T', 1];
        bytes.extend_from_slice(&(self.prompts.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&self.random.0.to_le_bytes());
        bytes.push(self.round.len() as u8);
        for &index in &self.round { bytes.extend_from_slice(&index.to_le_bytes()); }
        bytes.push(self.answers.len() as u8);
        bytes.extend_from_slice(&self.score.to_le_bytes());
        bytes.push(self.streak.min(255) as u8);
        bytes.push(self.best_streak.min(255) as u8);
        for answer in &self.answers {
            bytes.extend_from_slice(&answer.prompt.to_le_bytes());
            bytes.push(answer.correct as u8);
            bytes.extend_from_slice(&(answer.points.min(u16::MAX as u32) as u16).to_le_bytes());
            bytes.extend_from_slice(&answer.distance_km.to_le_bytes());
            bytes.extend_from_slice(&answer.tapped.to_le_bytes());
            bytes.extend_from_slice(&answer.tolerance_km.to_le_bytes());
        }
        let checksum = fnv1a(&bytes);
        bytes.extend_from_slice(&checksum.to_le_bytes());
        bytes
    }

    /// Brings back a saved round; false (and nothing changed) unless the bytes are a valid save for these prompts.
    pub fn restore(&mut self, bytes: &[u8]) -> bool {
        match self.parse(bytes) {
            Some((random, round, answers, score, streak, best_streak)) => {
                self.random = random; self.round = round; self.answers = answers; self.score = score; self.streak = streak; self.best_streak = best_streak;
                true
            }
            None => false,
        }
    }

    #[allow(clippy::type_complexity)]
    fn parse(&self, bytes: &[u8]) -> Option<(Random, Vec<u16>, Vec<Answer>, u32, u32, u32)> {
        if bytes.len() < 4 { return None; }
        let (body, checksum) = bytes.split_at(bytes.len() - 4);
        if fnv1a(body) != u32::from_le_bytes(checksum.try_into().ok()?) { return None; }
        let mut reader = Reader { bytes: body, at: 0 };
        if reader.take(2)? != b"MT" || reader.u8()? != 1 { return None; }
        if reader.u16()? as usize != self.prompts.len() { return None; }
        let random = Random(reader.u32()?);
        if random.0 == 0 { return None; }
        let round_length = reader.u8()? as usize;
        if round_length == 0 || round_length > MAX_ROUND { return None; }
        let mut round = Vec::with_capacity(round_length);
        for _ in 0..round_length {
            let index = reader.u16()?;
            if index as usize >= self.prompts.len() || round.contains(&index) { return None; }
            round.push(index);
        }
        let answer_count = reader.u8()? as usize;
        if answer_count > round_length { return None; }
        let score = reader.u32()?;
        let streak = reader.u8()? as u32;
        let best_streak = reader.u8()? as u32;
        let mut answers = Vec::with_capacity(answer_count);
        let mut total = 0u32;
        for slot in 0..answer_count {
            let prompt = reader.u16()?;
            if prompt != round[slot] { return None; }
            let correct = match reader.u8()? { 0 => false, 1 => true, _ => return None };
            let points = reader.u16()? as u32;
            let distance_km = f32::from_le_bytes(reader.take(4)?.try_into().ok()?);
            let tapped = i32::from_le_bytes(reader.take(4)?.try_into().ok()?);
            let tolerance_km = f32::from_le_bytes(reader.take(4)?.try_into().ok()?);
            if !distance_km.is_finite() || distance_km < 0.0 || !tolerance_km.is_finite() || tolerance_km < 0.0 || tapped < -1 { return None; }
            total += points;
            answers.push(Answer { prompt, correct, points, distance_km, tapped, tolerance_km });
        }
        if reader.at != body.len() || total != score || streak > answer_count as u32 || best_streak < streak || best_streak > answer_count as u32 { return None; }
        Some((random, round, answers, score, streak, best_streak))
    }
}

impl Default for Quiz { fn default() -> Self { Quiz::new() } }

struct Reader<'a> { bytes: &'a [u8], at: usize }
impl<'a> Reader<'a> {
    fn take(&mut self, count: usize) -> Option<&'a [u8]> { let slice = self.bytes.get(self.at..self.at + count)?; self.at += count; Some(slice) }
    fn u8(&mut self) -> Option<u8> { Some(self.take(1)?[0]) }
    fn u16(&mut self) -> Option<u16> { Some(u16::from_le_bytes(self.take(2)?.try_into().ok()?)) }
    fn u32(&mut self) -> Option<u32> { Some(u32::from_le_bytes(self.take(4)?.try_into().ok()?)) }
}

pub fn fnv1a(bytes: &[u8]) -> u32 {
    let mut hash = 0x811c_9dc5u32;
    for &byte in bytes { hash ^= byte as u32; hash = hash.wrapping_mul(0x0100_0193); }
    hash
}

/// Checks that a shape index is the right kind for a target.
pub fn target_fits(shapes: &Shapes, target: &Target) -> bool {
    match *target {
        Target::Land(shape) | Target::Water(shape) => shapes.shapes.get(shape).map_or(false, |s| s.kind == ShapeKind::Area),
        Target::Line(shape) => shapes.shapes.get(shape).map_or(false, |s| s.kind == ShapeKind::Line),
        Target::Point(longitude, latitude) => longitude.is_finite() && latitude.is_finite(),
    }
}
