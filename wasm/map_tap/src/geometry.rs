//! Shapes in map units: areas (countries, states, seas, ranges) made of rings, and lines (rivers).
//! Hit tests: which area a tap lands in (with markers for tiny places and a small edge tolerance), and how far a tap is
//! from an area's edge or a line.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ShapeKind { Area, Line }

#[derive(Clone, Debug)]
pub struct Shape {
    pub layer: u8,
    pub kind: ShapeKind,
    /// index range into `Shapes::parts`
    pub first_part: usize,
    pub part_end: usize,
    /// min x, min y, max x, max y (map units); empty shapes keep an inverted box
    pub bounds: [f64; 4],
    /// planar area in map units² (areas only), used to prefer the smaller of two overlapping areas
    pub planar_area: f64,
    /// a tap target drawn for places too small to hit on the map (map units)
    pub marker: Option<(f64, f64)>,
}

/// A ring or a polyline: a range of points in `Shapes::points`.
#[derive(Clone, Copy, Debug)]
pub struct Part { pub first_point: usize, pub point_end: usize }

#[derive(Default)]
pub struct Shapes {
    pub shapes: Vec<Shape>,
    pub parts: Vec<Part>,
    pub points: Vec<(f64, f64)>,
}

/// The closest point of a shape to a tap.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Nearest { pub distance: f64, pub x: f64, pub y: f64 }

fn nearest_on_segment(px: f64, py: f64, (ax, ay): (f64, f64), (bx, by): (f64, f64)) -> (f64, f64, f64) {
    let (dx, dy) = (bx - ax, by - ay);
    let length_squared = dx * dx + dy * dy;
    let t = if length_squared > 0.0 { (((px - ax) * dx + (py - ay) * dy) / length_squared).max(0.0).min(1.0) } else { 0.0 };
    let (x, y) = (ax + t * dx, ay + t * dy);
    (((px - x) * (px - x) + (py - y) * (py - y)), x, y)
}

impl Shapes {
    pub fn new() -> Shapes { Shapes::default() }
    pub fn len(&self) -> usize { self.shapes.len() }
    pub fn is_empty(&self) -> bool { self.shapes.is_empty() }

    pub fn add_shape(&mut self, layer: u8, kind: ShapeKind) -> usize {
        let part = self.parts.len();
        self.shapes.push(Shape { layer, kind, first_part: part, part_end: part, bounds: [f64::MAX, f64::MAX, f64::MIN, f64::MIN], planar_area: 0.0, marker: None });
        self.shapes.len() - 1
    }

    /// Adds a ring (area) or polyline (line) to the last shape, from delta-encoded integers: x0, y0, dx1, dy1, …
    pub fn add_part(&mut self, delta_encoded: &[i32]) -> bool {
        let Some(shape) = self.shapes.last_mut() else { return false };
        if delta_encoded.len() < 4 || delta_encoded.len() % 2 != 0 { return false; }
        let first_point = self.points.len();
        let (mut x, mut y) = (0i64, 0i64);
        for (index, pair) in delta_encoded.chunks_exact(2).enumerate() {
            if index == 0 { x = pair[0] as i64; y = pair[1] as i64; } else { x += pair[0] as i64; y += pair[1] as i64; }
            let point = (x as f64, y as f64);
            shape.bounds = [shape.bounds[0].min(point.0), shape.bounds[1].min(point.1), shape.bounds[2].max(point.0), shape.bounds[3].max(point.1)];
            self.points.push(point);
        }
        if shape.kind == ShapeKind::Area {
            let ring = &self.points[first_point..];
            let mut twice_area = 0.0;
            for index in 0..ring.len() {
                let (ax, ay) = ring[index];
                let (bx, by) = ring[(index + 1) % ring.len()];
                twice_area += ax * by - bx * ay;
            }
            // holes come after their outer ring and are subtracted by the even-odd rule; their area is small, so a plain sum is fine for ordering
            shape.planar_area += twice_area.abs() / 2.0;
        }
        self.parts.push(Part { first_point, point_end: self.points.len() });
        shape.part_end = self.parts.len();
        true
    }

    pub fn set_marker(&mut self, shape: usize, x: f64, y: f64) {
        if let Some(target) = self.shapes.get_mut(shape) {
            target.marker = Some((x, y));
            target.bounds = [target.bounds[0].min(x), target.bounds[1].min(y), target.bounds[2].max(x), target.bounds[3].max(y)];
        }
    }

    fn part_points(&self, part: usize) -> &[(f64, f64)] { let part = self.parts[part]; &self.points[part.first_point..part.point_end] }

    /// Even-odd point-in-area over all of an area's rings (holes and islands included).
    pub fn contains(&self, shape: usize, x: f64, y: f64) -> bool {
        let Some(target) = self.shapes.get(shape) else { return false };
        if target.kind != ShapeKind::Area { return false; }
        let [min_x, min_y, max_x, max_y] = target.bounds;
        if x < min_x || x > max_x || y < min_y || y > max_y { return false; }
        let mut inside = false;
        for part in target.first_part..target.part_end {
            let ring = self.part_points(part);
            let mut previous = ring[ring.len() - 1];
            for &point in ring {
                if (point.1 > y) != (previous.1 > y) && x < (previous.0 - point.0) * (y - point.1) / (previous.1 - point.1) + point.0 { inside = !inside; }
                previous = point;
            }
        }
        inside
    }

    /// The closest point on a shape's outline (rings are closed, lines are open) or its marker.
    pub fn nearest(&self, shape: usize, x: f64, y: f64) -> Option<Nearest> {
        let target = self.shapes.get(shape)?;
        let mut best: Option<(f64, f64, f64)> = target.marker.map(|(mx, my)| ((mx - x) * (mx - x) + (my - y) * (my - y), mx, my));
        for part in target.first_part..target.part_end {
            let points = self.part_points(part);
            let segment_count = if target.kind == ShapeKind::Area { points.len() } else { points.len() - 1 };
            for index in 0..segment_count {
                let candidate = nearest_on_segment(x, y, points[index], points[(index + 1) % points.len()]);
                if best.map_or(true, |(distance, _, _)| candidate.0 < distance) { best = Some(candidate); }
            }
        }
        best.map(|(squared, nx, ny)| Nearest { distance: squared.sqrt(), x: nx, y: ny })
    }

    /// Distance from the box around a shape (0 inside it): a cheap lower bound that skips far shapes.
    fn bounds_distance(&self, shape: usize, x: f64, y: f64) -> f64 {
        let [min_x, min_y, max_x, max_y] = self.shapes[shape].bounds;
        let dx = (min_x - x).max(0.0).max(x - max_x);
        let dy = (min_y - y).max(0.0).max(y - max_y);
        (dx * dx + dy * dy).sqrt()
    }

    /// Whether a shape's marker is in use at this zoom: only while the place is too small to tap comfortably
    /// (its area is smaller than a square one marker radius across).
    pub fn marker_active(&self, shape: usize, marker_radius: f64) -> bool {
        self.shapes.get(shape).map_or(false, |target| target.marker.is_some() && target.planar_area.sqrt() < marker_radius)
    }

    /// Which area of `layer` a tap picks: the nearest active marker within `marker_radius`, else the smallest area containing
    /// the tap, else the area whose edge is nearest within `edge_tolerance`. None when the tap is clearly in open water.
    pub fn pick(&self, layer: u8, x: f64, y: f64, marker_radius: f64, edge_tolerance: f64) -> Option<usize> {
        let in_layer = |index: &usize| self.shapes[*index].layer == layer && self.shapes[*index].kind == ShapeKind::Area;
        let mut best_marker: Option<(f64, usize)> = None;
        for index in (0..self.shapes.len()).filter(in_layer) {
            if !self.marker_active(index, marker_radius) { continue; }
            if let Some((mx, my)) = self.shapes[index].marker {
                let distance = ((mx - x) * (mx - x) + (my - y) * (my - y)).sqrt();
                if distance <= marker_radius && best_marker.map_or(true, |(best, _)| distance < best) { best_marker = Some((distance, index)); }
            }
        }
        if let Some((_, index)) = best_marker { return Some(index); }
        let mut best_inside: Option<(f64, usize)> = None;
        for index in (0..self.shapes.len()).filter(in_layer) {
            if self.contains(index, x, y) {
                let area = self.shapes[index].planar_area;
                if best_inside.map_or(true, |(best, _)| area < best) { best_inside = Some((area, index)); }
            }
        }
        if let Some((_, index)) = best_inside { return Some(index); }
        let mut best_edge: Option<(f64, usize)> = None;
        for index in (0..self.shapes.len()).filter(in_layer) {
            let limit = best_edge.map_or(edge_tolerance, |(best, _)| best);
            if self.bounds_distance(index, x, y) > limit { continue; }
            if let Some(nearest) = self.nearest(index, x, y) {
                if nearest.distance <= limit { best_edge = Some((nearest.distance, index)); }
            }
        }
        best_edge.map(|(_, index)| index)
    }
}
