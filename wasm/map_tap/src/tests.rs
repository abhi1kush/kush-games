use crate::geometry::{ShapeKind, Shapes};
use crate::projection::{haversine_km, natural_earth_raw, Projection};
use crate::quiz::*;

/// A delta-encoded axis-aligned square.
fn square(x: i32, y: i32, size: i32) -> Vec<i32> { vec![x, y, size, 0, 0, size, -size, 0] }

fn three_countries() -> Shapes {
    let mut shapes = Shapes::new();
    shapes.add_shape(0, ShapeKind::Area); // 0: a big square with a hole
    shapes.add_part(&square(0, 0, 1000));
    shapes.add_part(&square(400, 400, 200));
    shapes.add_shape(0, ShapeKind::Area); // 1: the "lake country" inside the hole
    shapes.add_part(&square(450, 450, 100));
    shapes.add_shape(0, ShapeKind::Area); // 2: a tiny island far away with a marker
    shapes.add_part(&square(3000, 3000, 2));
    shapes.set_marker(2, 3001.0, 3001.0);
    shapes.add_shape(1, ShapeKind::Area); // 3: a sea (layer 1) next to country 0
    shapes.add_part(&square(1000, 0, 1000));
    shapes.add_shape(2, ShapeKind::Line); // 4: a river
    shapes.add_part(&[0, 2000, 1000, 0, 0, 1000]);
    shapes
}

#[test]
fn point_in_area_uses_even_odd_rings() {
    let shapes = three_countries();
    assert!(shapes.contains(0, 100.0, 100.0));
    assert!(!shapes.contains(0, 420.0, 420.0), "inside the hole");
    assert!(shapes.contains(1, 500.0, 500.0));
    assert!(!shapes.contains(0, 1500.0, 100.0));
    assert!(!shapes.contains(4, 500.0, 2000.0), "lines have no inside");
}

#[test]
fn pick_prefers_markers_then_smallest_area_then_nearest_edge() {
    let shapes = three_countries();
    assert_eq!(shapes.pick(0, 100.0, 100.0, 10.0, 5.0), Some(0));
    assert_eq!(shapes.pick(0, 500.0, 500.0, 10.0, 5.0), Some(1));
    assert_eq!(shapes.pick(0, 420.0, 420.0, 10.0, 5.0), None, "the hole's water away from both edges by more than 5");
    assert_eq!(shapes.pick(0, 420.0, 420.0, 10.0, 25.0), Some(0), "the hole's edge is 20 away; the lake country 30");
    // the tiny island: hit through its marker from 12 units away
    assert_eq!(shapes.pick(0, 3013.0, 3001.0, 15.0, 1.0), Some(2));
    assert_eq!(shapes.pick(0, 3013.0, 3001.0, 5.0, 1.0), None);
    // markers only work while the place is small next to the marker: zoomed in (a 1-unit marker radius) the island is
    // tapped through its outline instead
    assert!(shapes.marker_active(2, 15.0) && !shapes.marker_active(2, 1.0) && !shapes.marker_active(0, 15.0));
    assert_eq!(shapes.pick(0, 3001.5, 3001.5, 1.0, 0.1), Some(2));
    assert_eq!(shapes.pick(0, 3004.0, 3001.0, 1.0, 0.1), None);
    // just off the coast of 0 (inside the sea, layer 1, which pick(0) ignores)
    assert_eq!(shapes.pick(0, 1004.0, 500.0, 10.0, 5.0), Some(0));
    assert_eq!(shapes.pick(0, 1010.0, 500.0, 10.0, 5.0), None);
    assert_eq!(shapes.pick(1, 1010.0, 500.0, 10.0, 5.0), Some(3));
}

#[test]
fn nearest_point_on_lines_and_rings() {
    let shapes = three_countries();
    let near = shapes.nearest(4, 500.0, 1990.0).unwrap();
    assert_eq!((near.distance, near.x, near.y), (10.0, 500.0, 2000.0));
    let corner = shapes.nearest(4, 1100.0, 3100.0).unwrap();
    assert!((corner.distance - (100.0f64 * 100.0 * 2.0).sqrt()).abs() < 1e-9, "the open line ends at (1000, 3000)");
    let ring = shapes.nearest(1, 500.0, 500.0).unwrap();
    assert_eq!(ring.distance, 50.0);
}

#[test]
fn bad_parts_are_rejected() {
    let mut shapes = Shapes::new();
    assert!(!shapes.add_part(&square(0, 0, 10)), "no shape yet");
    shapes.add_shape(0, ShapeKind::Area);
    assert!(!shapes.add_part(&[1, 2, 3]));
    assert!(!shapes.add_part(&[1, 2]));
    assert!(shapes.add_part(&square(0, 0, 10)));
}

#[test]
fn projections_round_trip_and_match_the_data_build() {
    let world = Projection::world();
    // the build script: width 40000 = 2 · raw x(180°) · scale; height 17508
    if let Projection::NaturalEarth { scale, top_y, .. } = world {
        assert!((scale - 7311.585762806722).abs() < 1e-6);
        assert!((top_y - 1.3823433846208855).abs() < 1e-12);
        assert_eq!(((top_y - natural_earth_raw(0.0, -58.0).1) * scale).round(), 17508.0);
    } else { panic!() }
    for &(longitude, latitude) in &[(0.0, 0.0), (77.2, 28.6), (-151.0, 63.07), (179.9, -17.0), (-70.0, -33.0), (37.6, 55.75), (178.4, 71.5)] {
        let (x, y) = world.project(longitude, latitude);
        let (back_longitude, back_latitude) = world.unproject(x, y);
        assert!((back_longitude - longitude).abs() < 1e-7 && (back_latitude - latitude).abs() < 1e-7, "{longitude},{latitude}");
    }
    assert_eq!(world.project(-180.0, 0.0).0.round(), 0.0);
    assert_eq!(world.project(180.0, 0.0).0.round(), 40000.0);
    let india = Projection::india();
    let (x, y) = india.project(99.5, 5.5);
    assert_eq!((x.round(), y.round()), (20000.0, 20927.0));
    let (longitude, latitude) = india.unproject(india.project(74.31, 35.92).0, india.project(74.31, 35.92).1);
    assert!((longitude - 74.31).abs() < 1e-9 && (latitude - 35.92).abs() < 1e-9);
}

#[test]
fn small_trig_matches_the_standard_library() {
    use crate::projection::{asin, cos, sin};
    for step in -700..=700 {
        let x = step as f64 * 0.009;
        assert!((sin(x) - x.sin()).abs() < 1e-14 && (cos(x) - x.cos()).abs() < 1e-14, "{x}");
    }
    for step in 0..=1000 {
        let x = step as f64 / 1000.0;
        assert!((asin(x) - x.asin()).abs() < 1e-12, "{x}");
    }
}

#[test]
fn great_circle_distances() {
    // New Delhi → Mumbai ≈ 1150 km; London → Paris ≈ 344 km; across the date line stays short
    assert!((haversine_km(77.209, 28.6139, 72.8777, 19.076) - 1150.0).abs() < 15.0);
    assert!((haversine_km(-0.1276, 51.5072, 2.3522, 48.8566) - 344.0).abs() < 5.0);
    assert!(haversine_km(179.5, -17.0, -179.5, -17.0) < 110.0);
    assert_eq!(haversine_km(10.0, 10.0, 10.0, 10.0), 0.0);
}

#[test]
fn scoring_rules() {
    assert_eq!(speed_bonus(0.5), 50);
    assert_eq!(speed_bonus(2.0), 50);
    assert_eq!(speed_bonus(7.0), 25);
    assert_eq!(speed_bonus(12.0), 0);
    assert_eq!(speed_bonus(f64::NAN), 0);
    assert_eq!(streak_bonus(1), 0);
    assert_eq!(streak_bonus(2), 20);
    assert_eq!(streak_bonus(6), 100);
    assert_eq!(streak_bonus(30), 100);
    assert_eq!(partial_points(0.0, 2000.0), 70);
    assert_eq!(partial_points(1000.0, 2000.0), 35);
    assert_eq!(partial_points(5000.0, 2000.0), 0);
}

/// A quiz over `three_countries` laid on the India projection (so map units ≈ 1/644 °).
fn quiz_world() -> (Shapes, Projection, Quiz) {
    let shapes = three_countries();
    let mut quiz = Quiz::new();
    quiz.tolerance = Tolerance { marker_px: 10.0, land_edge_px: 5.0, nature_px: 20.0, min_km: 5.0, max_km: 50.0, partial_falloff_km: 500.0 };
    // 0 land: country 0 (group 1, category 0, easy)  1 land: country 1 (group 2, category 0, hard)
    // 2 land: country 2 (group 1, category 1, easy, same key as prompt 0's? no: key 2)
    // 3 point near (100, 100)  4 line: river  5 water: sea
    let projection = Projection::india();
    let (longitude, latitude) = projection.unproject(100.0, 100.0);
    quiz.prompts = vec![
        Prompt { groups: 1, category: 0, tier: 1, key: 0, target: Target::Land(0) },
        Prompt { groups: 2, category: 0, tier: 2, key: 1, target: Target::Land(1) },
        Prompt { groups: 1, category: 1, tier: 1, key: 2, target: Target::Land(2) },
        Prompt { groups: 1, category: 2, tier: 1, key: 3, target: Target::Point(longitude, latitude) },
        Prompt { groups: 1, category: 3, tier: 1, key: 4, target: Target::Line(4) },
        Prompt { groups: 1, category: 4, tier: 1, key: 5, target: Target::Water(3) },
        Prompt { groups: 1, category: 1, tier: 2, key: 0, target: Target::Land(0) },
    ];
    (shapes, projection, quiz)
}

#[test]
fn selection_respects_groups_categories_tiers_and_unique_targets() {
    let (_, _, mut quiz) = quiz_world();
    assert_eq!(quiz.start(7, 1, 1 << 0, false, 10), 1, "only prompt 0 is group 1 + category 0");
    assert_eq!(quiz.round, vec![0]);
    assert_eq!(quiz.start(7, 3, 1 << 0, true, 10), 2);
    // easy category 1: prompt 2 first, then the hard prompt 6 tops it up
    for seed in 1..40 {
        quiz.start(seed, 1, 1 << 1, false, 2);
        assert_eq!(quiz.round, vec![2, 6]);
    }
    // key 0 is shared by prompts 0 and 6: never both in one round
    for seed in 1..60 {
        let length = quiz.start(seed, 1, 0b11111, true, 10);
        assert_eq!(length, 5);
        assert!(!(quiz.round.contains(&0) && quiz.round.contains(&6)));
        let mut sorted = quiz.round.clone();
        sorted.sort();
        sorted.dedup();
        assert_eq!(sorted.len(), quiz.round.len());
    }
    // the same seed replays the same round
    quiz.start(99, 1, 0b11111, true, 10);
    let first = quiz.round.clone();
    quiz.start(99, 1, 0b11111, true, 10);
    assert_eq!(first, quiz.round);
    assert_eq!(quiz.start(5, 4, 0b11111, true, 10), 0, "no prompt in group 4");
    assert_eq!(quiz.current(), None);
}

#[test]
fn judging_land_point_line_and_water() {
    let (shapes, projection, mut quiz) = quiz_world();
    let round = |quiz: &mut Quiz, prompts: Vec<u16>| { quiz.round = prompts; quiz.answers.clear(); quiz.score = 0; quiz.streak = 0; quiz.best_streak = 0; };
    // land: right country, fast → 100 + 50; then the tiny island via its marker, slow → 100 + 0 + streak 20
    round(&mut quiz, vec![0, 2, 1]);
    let first = quiz.answer(&shapes, &projection, 100.0, 100.0, 1.0, 1.0).unwrap();
    assert!(first.correct && first.points == 150 && first.distance_km == 0.0 && first.tapped == 0);
    let second = quiz.answer(&shapes, &projection, 3008.0, 3001.0, 20.0, 1.0).unwrap();
    assert!(second.correct && second.points == 120 && second.tapped == 2);
    // wrong country: no points, streak reset, distance to the target's edge
    let third = quiz.answer(&shapes, &projection, 100.0, 100.0, 1.0, 1.0).unwrap();
    assert!(!third.correct && third.points == 0 && third.tapped == 0);
    let expected_km = { let (a, b) = projection.unproject(100.0, 100.0); let (c, d) = projection.unproject(450.0, 450.0); haversine_km(a, b, c, d) };
    assert!((third.distance_km as f64 - expected_km).abs() < 0.01);
    assert_eq!((quiz.score, quiz.streak, quiz.best_streak, quiz.is_finished()), (270, 0, 2, true));
    assert!(quiz.answer(&shapes, &projection, 0.0, 0.0, 1.0, 1.0).is_none());

    // point: tolerance 20 px × units/px, clamped to 5…50 km. 1 unit ≈ 0.16 km here.
    round(&mut quiz, vec![3, 3, 3]);
    let near = quiz.answer(&shapes, &projection, 110.0, 100.0, 3.0, 1.0).unwrap(); // ~1.6 km away, tolerance clamps up to 5 km
    assert!(near.correct && (near.tolerance_km - 5.0).abs() < 1e-3);
    let zoomed_out = quiz.answer(&shapes, &projection, 300.0, 100.0, 3.0, 20.0).unwrap(); // ~32 km, tolerance 20·20·0.16 ≈ 64 → 50
    assert!(zoomed_out.correct && (zoomed_out.tolerance_km - 50.0).abs() < 1e-3);
    let far = quiz.answer(&shapes, &projection, 1100.0, 100.0, 3.0, 1.0).unwrap(); // ~160 km: partial 70·(1 − 160/500)
    assert!(!far.correct && far.points == partial_points(far.distance_km as f64, 500.0) && far.points > 40 && far.points < 50);

    // line: distance to the river
    round(&mut quiz, vec![4, 4]);
    assert!(quiz.answer(&shapes, &projection, 500.0, 2010.0, 3.0, 1.0).unwrap().correct);
    let off = quiz.answer(&shapes, &projection, 500.0, 2500.0, 3.0, 1.0).unwrap();
    // 500 units south of the line = 500 / 643.9 ° of latitude ≈ 86 km
    assert!(!off.correct && (off.distance_km as f64 - 500.0 / 643.9013 * 111.195).abs() < 0.5);

    // water: inside the sea is 0 km; on the coast within tolerance counts too
    round(&mut quiz, vec![5, 5, 5]);
    let inside = quiz.answer(&shapes, &projection, 1500.0, 500.0, 3.0, 1.0).unwrap();
    assert!(inside.correct && inside.distance_km == 0.0 && inside.tapped == -1);
    assert!(quiz.answer(&shapes, &projection, 990.0, 500.0, 3.0, 1.0).unwrap().correct);
    assert!(!quiz.answer(&shapes, &projection, 100.0, 500.0, 3.0, 1.0).unwrap().correct);
}

#[test]
fn save_round_trips_and_rejects_bad_bytes() {
    let (shapes, projection, mut quiz) = quiz_world();
    quiz.start(3, 1, 0b11111, true, 4);
    quiz.answer(&shapes, &projection, 100.0, 100.0, 1.0, 1.0);
    quiz.answer(&shapes, &projection, 3001.0, 3001.0, 1.0, 1.0);
    let bytes = quiz.save();
    let (_, _, mut restored) = quiz_world();
    assert!(restored.restore(&bytes));
    assert_eq!((restored.round.clone(), restored.answers.clone(), restored.score, restored.streak, restored.best_streak, restored.random.0),
        (quiz.round.clone(), quiz.answers.clone(), quiz.score, quiz.streak, quiz.best_streak, quiz.random.0));
    // every single-byte change is caught (checksum), as is truncation and a different prompt list
    for index in 0..bytes.len() {
        let mut broken = bytes.clone();
        broken[index] ^= 0x41;
        let (_, _, mut target) = quiz_world();
        assert!(!target.restore(&broken), "byte {index}");
    }
    let (_, _, mut target) = quiz_world();
    assert!(!target.restore(&bytes[..bytes.len() - 1]));
    assert!(!target.restore(&[]));
    target.prompts.pop();
    assert!(!target.restore(&bytes), "saved for a different prompt list");
    // a forged save whose score doesn't add up is refused even with a good checksum
    let mut forged = bytes[..bytes.len() - 4].to_vec();
    let score_at = 3 + 2 + 4 + 1 + 2 * quiz.round.len() + 1;
    forged[score_at] = forged[score_at].wrapping_add(1);
    let checksum = fnv1a(&forged);
    forged.extend_from_slice(&checksum.to_le_bytes());
    let (_, _, mut target) = quiz_world();
    assert!(!target.restore(&forged));
}
