//! The two map projections, matching scripts/build-map-tap-data.mjs exactly, plus great-circle distances.
//! Map units: x grows east, y grows south, (0, 0) is the map's top-left corner.

const DEGREE: f64 = core::f64::consts::PI / 180.0;
pub const EARTH_RADIUS_KM: f64 = 6371.0088;

/// The Natural Earth projection (Šavrič, Patterson & Jenny 2015), the same formula as d3.geoNaturalEarth1.
pub fn natural_earth_raw(longitude: f64, latitude: f64) -> (f64, f64) {
    let lambda = longitude * DEGREE;
    let phi = latitude * DEGREE;
    (lambda * natural_earth_x_factor(phi), natural_earth_y(phi))
}
fn natural_earth_x_factor(phi: f64) -> f64 {
    let phi2 = phi * phi;
    let phi4 = phi2 * phi2;
    0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4))
}
fn natural_earth_y(phi: f64) -> f64 {
    let phi2 = phi * phi;
    let phi4 = phi2 * phi2;
    phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)))
}
/// d y / d phi of `natural_earth_y`, for Newton's method.
fn natural_earth_y_slope(phi: f64) -> f64 {
    let phi2 = phi * phi;
    let phi4 = phi2 * phi2;
    1.007226 + phi2 * (0.015085 * 3.0 + phi4 * (-0.044475 * 7.0 + 0.028874 * 9.0 * phi2 - 0.005916 * 11.0 * phi4))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Projection {
    /// The world map: 40 000 units wide, latitudes 84° N … 58° S.
    NaturalEarth { width: f64, scale: f64, top_y: f64, north_limit: f64, south_limit: f64 },
    /// The India map: plate carrée stretched by cos(standard parallel).
    Equirectangular { west: f64, north: f64, x_factor: f64, scale: f64 },
}

impl Projection {
    pub fn world() -> Projection {
        let width = 40000.0;
        let (north_limit, south_limit) = (84.0, -58.0);
        let scale = width / (2.0 * natural_earth_raw(180.0, 0.0).0);
        let top_y = natural_earth_raw(0.0, north_limit).1;
        Projection::NaturalEarth { width, scale, top_y, north_limit, south_limit }
    }
    pub fn india() -> Projection {
        let (west, east, north) = (66.0, 99.5, 38.0);
        let width = 20000.0;
        let x_factor = cos(22.0 * DEGREE);
        Projection::Equirectangular { west, north, x_factor, scale: width / ((east - west) * x_factor) }
    }
    /// Longitude, latitude → map units (not rounded; the data files hold the rounded values).
    pub fn project(&self, longitude: f64, latitude: f64) -> (f64, f64) {
        match *self {
            Projection::NaturalEarth { width, scale, top_y, north_limit, south_limit } => {
                let (x, y) = natural_earth_raw(longitude, latitude.max(south_limit).min(north_limit));
                (x * scale + width / 2.0, (top_y - y) * scale)
            }
            Projection::Equirectangular { west, north, x_factor, scale } => ((longitude - west) * x_factor * scale, (north - latitude) * scale),
        }
    }
    /// Map units → longitude, latitude (longitude clamped to ±180).
    pub fn unproject(&self, x: f64, y: f64) -> (f64, f64) {
        match *self {
            Projection::NaturalEarth { width, scale, top_y, .. } => {
                let raw_x = (x - width / 2.0) / scale;
                let raw_y = top_y - y / scale;
                let mut phi = raw_y;
                for _ in 0..25 {
                    let delta = (natural_earth_y(phi) - raw_y) / natural_earth_y_slope(phi);
                    phi -= delta;
                    if delta.abs() < 1e-12 { break; }
                }
                let phi = phi.max(-90.0 * DEGREE).min(90.0 * DEGREE);
                let longitude = raw_x / natural_earth_x_factor(phi) / DEGREE;
                (longitude.max(-180.0).min(180.0), phi / DEGREE)
            }
            Projection::Equirectangular { west, north, x_factor, scale } => (west + x / (x_factor * scale), north - y / scale),
        }
    }
}

/// Great-circle distance in km.
pub fn haversine_km(longitude1: f64, latitude1: f64, longitude2: f64, latitude2: f64) -> f64 {
    let phi1 = latitude1 * DEGREE;
    let phi2 = latitude2 * DEGREE;
    let half_phi = sin((phi2 - phi1) / 2.0);
    let half_lambda = sin((longitude2 - longitude1) * DEGREE / 2.0);
    let a = half_phi * half_phi + cos(phi1) * cos(phi2) * half_lambda * half_lambda;
    2.0 * EARTH_RADIUS_KM * asin(a.sqrt().min(1.0))
}

// Small sine, cosine and arcsine for the angles used here (|x| ≤ 2π). The standard library's versions pull about 20 KB of
// general-purpose code into the .wasm; these are accurate to ~1e-15, far below a metre on the Earth.
const HALF_PI: f64 = core::f64::consts::FRAC_PI_2;
/// sin r and cos r for |r| ≤ π/4 (Taylor series to r^17).
fn sin_cos_reduced(r: f64) -> (f64, f64) {
    let r2 = r * r;
    let mut sine = 0.0;
    let mut cosine = 0.0;
    let mut sine_term = r;
    let mut cosine_term = 1.0;
    for step in 0..9 {
        sine += sine_term;
        cosine += cosine_term;
        let n = (2 * step + 2) as f64;
        sine_term *= -r2 / (n * (n + 1.0));
        cosine_term *= -r2 / ((n - 1.0) * n);
    }
    (sine, cosine)
}
fn sin_cos(x: f64) -> (f64, f64) {
    let quadrant = (x / HALF_PI).round();
    let (sine, cosine) = sin_cos_reduced(x - quadrant * HALF_PI);
    match (quadrant as i64).rem_euclid(4) { 0 => (sine, cosine), 1 => (cosine, -sine), 2 => (-sine, -cosine), _ => (-cosine, sine) }
}
pub fn sin(x: f64) -> f64 { sin_cos(x).0 }
pub fn cos(x: f64) -> f64 { sin_cos(x).1 }
/// arcsin for 0 ≤ x ≤ 1: Newton's method on sin, with asin x = π/2 − 2 asin √((1 − x) / 2) near 1.
pub fn asin(x: f64) -> f64 {
    if x > 0.7 { return HALF_PI - 2.0 * asin(((1.0 - x) / 2.0).sqrt()); }
    let mut angle = x;
    for _ in 0..6 {
        let (sine, cosine) = sin_cos_reduced(angle);
        angle -= (sine - x) / cosine;
    }
    angle
}
