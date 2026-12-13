//! Map Tap for JavaScript. Rust owns the map logic: the projections, the hit tests (which country or state a tap lands in,
//! with markers for tiny places and a small edge tolerance; distance to a river line or a sea), choosing a round's prompts,
//! judging each tap, scoring (speed and streak bonuses, partial points for near misses) and a validated byte save.
//! JavaScript loads the map data, draws it, and hands this crate the shapes and the prompts.
pub mod geometry;
pub mod projection;
pub mod quiz;
#[cfg(test)]
mod tests;
use geometry::{ShapeKind, Shapes};
use projection::{haversine_km, Projection};
use quiz::{Quiz, Target, Tolerance};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct MapTap {
    projection: Projection,
    shapes: Shapes,
    quiz: Quiz,
}

#[wasm_bindgen]
impl MapTap {
    /// `india` picks the India map's projection; otherwise the world map's.
    #[wasm_bindgen(constructor)]
    pub fn new(india: bool) -> MapTap {
        MapTap { projection: if india { Projection::india() } else { Projection::world() }, shapes: Shapes::new(), quiz: Quiz::new() }
    }

    // ---------- Shapes ----------
    /// Starts a new area (rings follow with add_part); returns its index. Layer 0 is the tappable land.
    pub fn add_area(&mut self, layer: u8) -> u32 { self.shapes.add_shape(layer, ShapeKind::Area) as u32 }
    /// Starts a new line shape (a river; polylines follow with add_part); returns its index.
    pub fn add_line(&mut self, layer: u8) -> u32 { self.shapes.add_shape(layer, ShapeKind::Line) as u32 }
    /// Adds a delta-encoded ring or polyline (x0, y0, dx1, dy1, …) to the newest shape.
    pub fn add_part(&mut self, delta_encoded: &[i32]) -> bool { self.shapes.add_part(delta_encoded) }
    /// A tap target for a place too small to hit (drawn as a dot).
    pub fn set_marker(&mut self, shape: u32, x: f64, y: f64) { self.shapes.set_marker(shape as usize, x, y) }
    /// Whether a shape's marker is shown and tappable at this zoom (the place is smaller than the marker).
    pub fn marker_active(&self, shape: u32, marker_radius: f64) -> bool { self.shapes.marker_active(shape as usize, marker_radius) }
    pub fn shape_count(&self) -> u32 { self.shapes.len() as u32 }
    pub fn contains(&self, shape: u32, x: f64, y: f64) -> bool { self.shapes.contains(shape as usize, x, y) }
    /// Which area of `layer` a tap picks (-1 for none). Radii are in map units.
    pub fn pick(&self, layer: u8, x: f64, y: f64, marker_radius: f64, edge_tolerance: f64) -> i32 {
        self.shapes.pick(layer, x, y, marker_radius, edge_tolerance).map_or(-1, |index| index as i32)
    }
    /// Distance in map units from (x, y) to a shape's nearest edge, line or marker.
    pub fn distance_to_edge(&self, shape: u32, x: f64, y: f64) -> f64 { self.shapes.nearest(shape as usize, x, y).map_or(f64::INFINITY, |nearest| nearest.distance) }
    /// Distance in km from map point (x, y) to a shape's edge or line (0 inside an area).
    pub fn distance_km(&self, shape: u32, x: f64, y: f64) -> f64 {
        if self.shapes.contains(shape as usize, x, y) { return 0.0; }
        let Some(nearest) = self.shapes.nearest(shape as usize, x, y) else { return f64::INFINITY };
        let (longitude, latitude) = self.projection.unproject(x, y);
        let (nearest_longitude, nearest_latitude) = self.projection.unproject(nearest.x, nearest.y);
        haversine_km(longitude, latitude, nearest_longitude, nearest_latitude)
    }

    // ---------- Projection ----------
    /// [x, y] in map units.
    pub fn project(&self, longitude: f64, latitude: f64) -> Vec<f64> { let (x, y) = self.projection.project(longitude, latitude); vec![x, y] }
    /// [longitude, latitude].
    pub fn unproject(&self, x: f64, y: f64) -> Vec<f64> { let (longitude, latitude) = self.projection.unproject(x, y); vec![longitude, latitude] }
    pub fn haversine_km(longitude1: f64, latitude1: f64, longitude2: f64, latitude2: f64) -> f64 { haversine_km(longitude1, latitude1, longitude2, latitude2) }

    // ---------- Prompts and rounds ----------
    /// Registers a prompt; returns its index. kind: 0 land (target = shape), 1 point (lon, lat), 2 line (shape), 3 water/area (shape).
    /// `groups` is a bit mask (world regions), `category` 0–31, `tier` 1 easy / 2 hard, `key` identifies the target (no repeats in a round).
    #[allow(clippy::too_many_arguments)]
    pub fn add_prompt(&mut self, kind: u8, shape: u32, longitude: f64, latitude: f64, groups: u32, category: u8, tier: u8, key: u32) -> i32 {
        let target = match kind {
            0 => Target::Land(shape as usize),
            1 => Target::Point(longitude, latitude),
            2 => Target::Line(shape as usize),
            3 => Target::Water(shape as usize),
            _ => return -1,
        };
        if !quiz::target_fits(&self.shapes, &target) || category > 31 { return -1; }
        self.quiz.prompts.push(quiz::Prompt { groups, category, tier, key, target });
        (self.quiz.prompts.len() - 1) as i32
    }
    pub fn prompt_count(&self) -> u32 { self.quiz.prompts.len() as u32 }
    /// Pixel sizes for markers, land edges and nature targets; km limits for nature targets; the partial-points falloff.
    pub fn set_tolerance(&mut self, marker_px: f64, land_edge_px: f64, nature_px: f64, min_km: f64, max_km: f64, partial_falloff_km: f64) {
        self.quiz.tolerance = Tolerance { marker_px, land_edge_px, nature_px, min_km, max_km, partial_falloff_km };
    }
    /// Starts a round; returns how many prompts it has.
    pub fn start(&mut self, seed: u32, group_mask: u32, category_mask: u32, hard: bool, count: u32) -> u32 {
        self.quiz.start(seed, group_mask, category_mask, hard, count as usize) as u32
    }
    /// The prompt being asked (-1 when the round is over).
    pub fn current(&self) -> i32 { self.quiz.current().map_or(-1, |index| index as i32) }
    pub fn round_length(&self) -> u32 { self.quiz.round.len() as u32 }
    pub fn round_prompt(&self, slot: u32) -> i32 { self.quiz.round.get(slot as usize).map_or(-1, |&index| index as i32) }
    pub fn answered(&self) -> u32 { self.quiz.answers.len() as u32 }
    pub fn is_finished(&self) -> bool { self.quiz.is_finished() }
    pub fn score(&self) -> u32 { self.quiz.score }
    pub fn streak(&self) -> u32 { self.quiz.streak }
    pub fn best_streak(&self) -> u32 { self.quiz.best_streak }
    /// Judges a tap at (x, y) map units after `seconds`, at a zoom of `units_per_px`. Returns the points (-1 if no prompt).
    pub fn answer(&mut self, x: f64, y: f64, seconds: f64, units_per_px: f64) -> i32 {
        match self.quiz.answer(&self.shapes, &self.projection, x, y, seconds, units_per_px) { Some(answer) => answer.points as i32, None => -1 }
    }
    pub fn answer_correct(&self, slot: u32) -> bool { self.quiz.answers.get(slot as usize).map_or(false, |answer| answer.correct) }
    pub fn answer_points(&self, slot: u32) -> u32 { self.quiz.answers.get(slot as usize).map_or(0, |answer| answer.points) }
    pub fn answer_distance_km(&self, slot: u32) -> f64 { self.quiz.answers.get(slot as usize).map_or(0.0, |answer| answer.distance_km as f64) }
    /// The land shape the tap picked (-1 for none, e.g. the sea).
    pub fn answer_tapped(&self, slot: u32) -> i32 { self.quiz.answers.get(slot as usize).map_or(-1, |answer| answer.tapped) }
    pub fn answer_tolerance_km(&self, slot: u32) -> f64 { self.quiz.answers.get(slot as usize).map_or(0.0, |answer| answer.tolerance_km as f64) }

    // ---------- Scoring rules (for the help text and tests) ----------
    pub fn speed_bonus(seconds: f64) -> u32 { quiz::speed_bonus(seconds) }
    pub fn streak_bonus(streak: u32) -> u32 { quiz::streak_bonus(streak) }
    pub fn partial_points(distance_km: f64, falloff_km: f64) -> u32 { quiz::partial_points(distance_km, falloff_km) }

    // ---------- Save ----------
    pub fn save(&self) -> Vec<u8> { self.quiz.save() }
    /// Brings back a saved round; false (and nothing changed) when the bytes aren't a valid save for these prompts.
    pub fn restore(&mut self, bytes: &[u8]) -> bool { self.quiz.restore(bytes) }
}
