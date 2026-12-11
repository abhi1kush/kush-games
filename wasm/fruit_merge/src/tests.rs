use crate::world::*;

fn run(world: &mut World, seconds: f32) {
    let steps = (seconds / STEP).round() as usize;
    for _ in 0..steps { world.step(); }
}

fn alive(world: &World) -> Vec<Fruit> { world.fruits.iter().filter(|fruit| fruit.alive).copied().collect() }

/// The deepest overlap between any two fruits (jar units).
fn worst_overlap(world: &World) -> f32 {
    let fruits = alive(world);
    let mut worst: f32 = 0.0;
    for (index, a) in fruits.iter().enumerate() {
        for b in &fruits[index + 1..] {
            let distance = ((b.x - a.x).powi(2) + (b.y - a.y).powi(2)).sqrt();
            worst = worst.max(a.radius + b.radius - distance);
        }
    }
    worst
}

fn fastest(world: &World) -> f32 { alive(world).iter().map(|fruit| fruit.speed()).fold(0.0, f32::max) }

fn assert_inside(world: &World) {
    for fruit in alive(world) {
        assert!(fruit.x.is_finite() && fruit.y.is_finite(), "a fruit position is not a number");
        assert!(fruit.x >= fruit.radius - 0.01 && fruit.x <= JAR_WIDTH - fruit.radius + 0.01, "x {} r {}", fruit.x, fruit.radius);
        assert!(fruit.y <= JAR_HEIGHT - fruit.radius + 0.01, "y {} r {}", fruit.y, fruit.radius);
    }
}

/// A jar of mixed fruits that may not merge (so the pile stays), dropped from above in rows.
fn mixed_pile(world: &mut World, count: usize) {
    world.merging_enabled = false;
    for index in 0..count {
        let tier = (index * 7 % 6) as u8;
        let column = (index % 5) as f32;
        let x = 45.0 + column * 77.0 + (index % 3) as f32 * 3.0;
        let y = 140.0 - (index / 5) as f32 * 40.0;
        assert!(world.spawn(tier, x, y, 0.0));
        run(world, 0.15);
    }
}

#[test]
fn spawn_tiers_are_the_five_smallest_and_all_appear() {
    let mut world = World::new(5);
    let mut seen = [0u32; TIER_COUNT];
    for _ in 0..2000 { seen[world.random_spawn_tier() as usize] += 1; }
    for tier in 0..SPAWN_TIERS as usize { assert!(seen[tier] > 300, "tier {tier} seen {}", seen[tier]); }
    for tier in SPAWN_TIERS as usize..TIER_COUNT { assert_eq!(seen[tier], 0); }
    for seed in 0..50 {
        let world = World::new(seed);
        assert!(world.held_tier < SPAWN_TIERS as u8 && world.next_tier < SPAWN_TIERS as u8);
    }
}

#[test]
fn merge_points_follow_the_triangle_numbers_and_watermelons_add_a_bonus() {
    let expected = [1, 3, 6, 10, 15, 21, 28, 36, 45, 55];
    for tier in 0..10u8 { assert_eq!(merge_points(tier), expected[tier as usize]); }
    assert_eq!(merge_points(WATERMELON), 66 + WATERMELON_BONUS);
    // each tier is bigger than the one before
    for tier in 1..TIER_COUNT { assert!(RADII[tier] > RADII[tier - 1]); }
    // a watermelon fits in the jar
    assert!(RADII[TIER_COUNT - 1] * 2.0 < JAR_WIDTH);
}

#[test]
fn a_dropped_fruit_falls_lands_on_the_floor_and_rests() {
    let mut world = World::new(1);
    world.held_tier = 2;
    world.set_aim(120.0);
    assert!(world.drop_fruit());
    assert!(!world.drop_fruit(), "the next fruit isn't ready straight away");
    run(&mut world, 2.0);
    let fruit = alive(&world)[0];
    assert!((fruit.y - (JAR_HEIGHT - RADII[2])).abs() < 1.0, "rests on the floor: y {}", fruit.y);
    assert!((fruit.x - 120.0).abs() < 2.0, "falls straight down: x {}", fruit.x);
    assert!(fruit.speed() < 1.0);
    assert!(world.can_drop());
}

#[test]
fn a_pile_settles_without_overlap_or_jitter() {
    for seed in 0..4 {
        let mut world = World::new(seed);
        mixed_pile(&mut world, 34 + seed as usize * 2);
        run(&mut world, 5.0);
        assert_inside(&world);
        assert!(fastest(&world) < 3.0, "seed {seed}: still moving at {}", fastest(&world));
        assert!(worst_overlap(&world) < 1.5, "seed {seed}: overlap {}", worst_overlap(&world));
        // at rest it stays put: nothing creeps or jitters over two more seconds
        let before = alive(&world);
        run(&mut world, 2.0);
        let after = alive(&world);
        let moved = before.iter().zip(after.iter()).map(|(a, b)| ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt()).fold(0.0, f32::max);
        assert!(moved < 1.0, "seed {seed}: a resting fruit moved {moved}");
        assert!(fastest(&world) < 3.0);
        // and nothing keeps slowly turning
        let turned = before.iter().zip(after.iter()).map(|(a, b)| (a.angle - b.angle).abs()).fold(0.0, f32::max);
        assert!(turned < 0.1, "seed {seed}: a resting fruit turned {turned} rad in 2 s");
    }
}

#[test]
fn fruits_stack_on_each_other() {
    let mut world = World::new(2);
    world.merging_enabled = false;
    // a narrow column: an orange on the floor, then smaller fruit dropped on top of it
    assert!(world.spawn(4, 200.0, 500.0, 0.0));
    run(&mut world, 1.0);
    assert!(world.spawn(1, 200.0, 300.0, 0.0));
    run(&mut world, 2.0);
    let fruits = alive(&world);
    let (orange, strawberry) = (fruits.iter().find(|f| f.tier == 4).unwrap(), fruits.iter().find(|f| f.tier == 1).unwrap());
    assert!(strawberry.y < orange.y - RADII[4], "the strawberry sits above the orange");
    // it rolled off the top or rests on it, but never sinks in
    assert!(worst_overlap(&world) < 1.0);
}

#[test]
fn two_of_a_kind_merge_into_the_next_at_their_contact_point() {
    let mut world = World::new(3);
    assert!(world.spawn(0, 200.0, JAR_HEIGHT - RADII[0], 1.0));
    run(&mut world, 0.5);
    assert!(world.spawn(0, 200.0, 300.0, 0.0));
    let mut merged_at = None;
    for _ in 0..240 {
        world.events = 0;
        world.effect_count = 0;
        world.step();
        if world.effect_count > 0 { merged_at = Some(world.effects[0]); break; }
    }
    let effect = merged_at.expect("the cherries merged");
    assert_eq!(effect.tier, 0);
    assert!((effect.x - 200.0).abs() < 1.0);
    // the contact point: one cherry radius above the bottom cherry's centre
    assert!((effect.y - (JAR_HEIGHT - 2.0 * RADII[0])).abs() < 3.0, "contact y {}", effect.y);
    let fruits = alive(&world);
    assert_eq!(fruits.len(), 1);
    assert_eq!(fruits[0].tier, 1);
    assert_eq!(world.score, 1);
    assert_eq!(world.merges, 1);
    run(&mut world, 1.0);
    let strawberry = alive(&world)[0];
    assert_eq!(strawberry.radius, RADII[1], "grown to full size");
    assert!((strawberry.y - (JAR_HEIGHT - RADII[1])).abs() < 1.0);
}

#[test]
fn different_fruits_do_not_merge() {
    let mut world = World::new(4);
    world.spawn(0, 200.0, 500.0, 1.0);
    world.spawn(1, 200.0, 400.0, 0.0);
    run(&mut world, 2.0);
    assert_eq!(world.fruit_count(), 2);
    assert_eq!(world.score, 0);
}

#[test]
fn merges_chain() {
    let mut world = World::new(5);
    // a strawberry resting next to a cherry; a second cherry merges with the first into a strawberry, which then
    // touches the resting strawberry and merges again into a grape
    world.spawn(1, 200.0 + RADII[1] + RADII[0] + 0.5, JAR_HEIGHT - RADII[1], 1.0);
    world.spawn(0, 200.0, JAR_HEIGHT - RADII[0], 1.0);
    run(&mut world, 0.5);
    world.spawn(0, 200.0, 300.0, 0.0);
    run(&mut world, 2.0);
    let fruits = alive(&world);
    assert_eq!(fruits.len(), 1, "two merges left one fruit");
    assert_eq!(fruits[0].tier, 2);
    assert_eq!(world.score, merge_points(0) + merge_points(1));
}

#[test]
fn two_watermelons_clear_with_a_bonus() {
    let mut world = World::new(6);
    world.spawn(WATERMELON, 200.0, JAR_HEIGHT - RADII[10], 1.0);
    run(&mut world, 0.3);
    world.spawn(WATERMELON, 200.0, JAR_HEIGHT - 3.0 * RADII[10] - 5.0, 0.0);
    let mut events = 0;
    for _ in 0..240 { world.events = 0; world.step(); events |= world.events; if world.fruit_count() == 0 { break; } }
    assert_eq!(world.fruit_count(), 0, "both watermelons are gone");
    assert!(events & events::WATERMELON != 0);
    assert_eq!(world.score, 66 + WATERMELON_BONUS);
    assert_eq!(world.watermelons, 1);
}

#[test]
fn a_merged_fruit_that_overlaps_its_neighbours_pushes_them_away_gently() {
    let mut world = World::new(7);
    world.merging_enabled = true;
    // two melons squeezed between oranges: the merged watermelon is much bigger than the gap
    world.spawn(4, 50.0, JAR_HEIGHT - RADII[4], 1.0);
    world.spawn(4, 350.0, JAR_HEIGHT - RADII[4], 1.0);
    world.spawn(9, 140.0, JAR_HEIGHT - RADII[9], 1.0);
    world.spawn(9, 260.0, JAR_HEIGHT - RADII[9] - 40.0, 1.0);
    let mut fastest_seen: f32 = 0.0;
    for _ in 0..360 { world.step(); fastest_seen = fastest_seen.max(fastest(&world)); assert_inside(&world); }
    assert!(alive(&world).iter().any(|fruit| fruit.tier == WATERMELON));
    assert!(fastest_seen < 500.0, "no explosion: fastest {fastest_seen}");
    assert!(worst_overlap(&world) < 1.5);
}

#[test]
fn fully_overlapping_fruits_part_without_flying_off() {
    let mut world = World::new(8);
    world.merging_enabled = false;
    // on the floor, so any speed comes from pushing them apart, not from falling
    let floor = JAR_HEIGHT - RADII[5];
    world.spawn(3, 200.0, floor, 1.0);
    world.spawn(4, 200.0, floor, 1.0);
    world.spawn(5, 201.0, floor, 1.0);
    let mut fastest_seen: f32 = 0.0;
    for _ in 0..480 { world.step(); fastest_seen = fastest_seen.max(fastest(&world)); assert_inside(&world); }
    assert!(fastest_seen < 400.0, "fastest {fastest_seen}");
    assert!(worst_overlap(&world) < 1.0);
    assert!(fastest(&world) < 3.0);
}

#[test]
fn nothing_tunnels_through_walls_floor_or_other_fruit() {
    let mut world = World::new(9);
    world.merging_enabled = false;
    world.spawn(0, 30.0, 100.0, 0.0);
    world.fruits.iter_mut().find(|fruit| fruit.alive).unwrap().velocity_x = -5000.0;
    world.spawn(0, 370.0, 100.0, 0.0);
    world.fruits.iter_mut().filter(|fruit| fruit.alive).nth(1).unwrap().velocity_y = 5000.0;
    // a cherry fired straight down at a resting cherry
    world.spawn(1, 200.0, JAR_HEIGHT - RADII[1], 1.0);
    world.spawn(0, 200.0, 50.0, 0.0);
    world.fruits.iter_mut().filter(|fruit| fruit.alive).nth(3).unwrap().velocity_y = 5000.0;
    for _ in 0..240 { world.step(); assert_inside(&world); }
    let fruits = alive(&world);
    let strawberry = fruits.iter().find(|fruit| fruit.tier == 1).unwrap();
    let cherry = fruits.iter().find(|fruit| fruit.tier == 0 && (fruit.x - 200.0).abs() < 60.0);
    if let Some(cherry) = cherry { assert!(cherry.y < strawberry.y, "the cherry stays above the strawberry"); }
    assert!(worst_overlap(&world) < 1.0);
}

#[test]
fn a_settled_fruit_over_the_line_for_two_seconds_ends_the_game() {
    let mut world = World::new(10);
    world.merging_enabled = false;
    // a tower of big fruit reaching over the line
    for (tier, y) in [(10u8, JAR_HEIGHT - 118.0), (9, JAR_HEIGHT - 340.0), (8, 40.0)] { world.spawn(tier, 200.0, y, 1.0); run(&mut world, 1.5); }
    let top = alive(&world).iter().map(|fruit| fruit.y - fruit.radius).fold(f32::MAX, f32::min);
    assert!(top < DANGER_Y, "the tower reaches over the line ({top})");
    let mut seconds = 0.0;
    while world.phase == Phase::Playing && seconds < 6.0 { world.step(); seconds += STEP; }
    assert_eq!(world.phase, Phase::GameOver);
    assert!(!world.drop_fruit());
    assert_eq!(world.advance(0.016), 0);
    world.restart(11);
    assert_eq!(world.phase, Phase::Playing);
    assert_eq!(world.fruit_count(), 0);
    assert_eq!(world.score, 0);
}

#[test]
fn a_fruit_falling_past_the_line_does_not_end_the_game() {
    let mut world = World::new(12);
    for _ in 0..20 {
        world.drop_cooldown = 0.0;
        world.set_aim(200.0);
        world.held_tier = 0;
        world.drop_fruit();
        run(&mut world, 0.3);
    }
    run(&mut world, 3.0);
    assert_eq!(world.phase, Phase::Playing);
    assert_eq!(world.over_seconds, 0.0);
}

#[test]
fn a_brief_poke_over_the_line_resets() {
    let mut world = World::new(13);
    world.merging_enabled = false;
    world.spawn(10, 200.0, JAR_HEIGHT - RADII[10], 1.0);
    world.spawn(9, 200.0, 40.0, 1.0);
    world.fruits.iter_mut().filter(|fruit| fruit.alive).nth(1).unwrap().velocity_y = 0.0;
    run(&mut world, 1.0);
    // the melon rolls off the watermelon and comes down below the line: the warning resets
    let warned = world.over_seconds;
    run(&mut world, 4.0);
    assert_eq!(world.phase, Phase::Playing, "warned for {warned} s");
}

#[test]
fn random_play_keeps_every_invariant() {
    for seed in 0..12u32 {
        let mut world = World::new(seed);
        let mut aim_state = seed.wrapping_mul(2654435761).max(1);
        let mut steps = 0;
        let mut merges = 0;
        let mut steps_since_merge = usize::MAX;
        while world.phase == Phase::Playing && steps < 120 * 240 {
            if world.can_drop() {
                aim_state ^= aim_state << 13; aim_state ^= aim_state >> 17; aim_state ^= aim_state << 5;
                world.set_aim((aim_state % 400) as f32);
                world.drop_fruit();
            }
            world.step();
            steps += 1;
            if world.merges != merges { merges = world.merges; steps_since_merge = 0; } else { steps_since_merge = steps_since_merge.saturating_add(1); }
            assert_inside(&world);
            assert!(fastest(&world) <= MAX_SPEED + 1.0);
            // a just-merged fruit appears at the contact point and pushes its neighbours aside over a few frames (up to
            // about 0.35 s in a crowded jar, a little longer in the taller jar); between any other fruits the overlap stays small
            if steps_since_merge < 60 { continue; }
            let fruits = alive(&world);
            for (index, a) in fruits.iter().enumerate() {
                for b in &fruits[index + 1..] {
                    if a.age < 0.25 || b.age < 0.25 { continue; }
                    let overlap = a.radius + b.radius - ((b.x - a.x).powi(2) + (b.y - a.y).powi(2)).sqrt();
                    assert!(overlap < 4.0, "seed {seed} step {steps}: overlap {overlap} (tiers {} {})", a.tier, b.tier);
                }
            }
        }
        // even dropping at random, fruits meet and merge up the tiers
        assert!(world.merges > 10, "seed {seed}: {} merges", world.merges);
        assert!(world.score > 30);
        assert!(world.largest_tier >= 5, "seed {seed}: largest tier {}", world.largest_tier);
    }
}

#[test]
fn hitches_are_dropped_and_steps_are_fixed() {
    let mut world = World::new(14);
    world.spawn(3, 200.0, 200.0, 0.0);
    let y = alive(&world)[0].y;
    assert_eq!(world.advance(0.5), 0, "a 0.5 s gap is dropped");
    assert_eq!(alive(&world)[0].y, y);
    world.advance(0.05);
    assert!(alive(&world)[0].y > y);
}


#[test]
fn a_saved_run_comes_back_and_stays_settled() {
    let mut world = World::new(31);
    for drop in 0..40 {
        world.drop_cooldown = 0.0;
        world.set_aim(40.0 + (drop * 83 % 320) as f32);
        world.drop_fruit();
        run(&mut world, 0.6);
        if world.phase != Phase::Playing { break; }
    }
    run(&mut world, 3.0);
    assert_eq!(world.phase, Phase::Playing);
    let bytes = world.save();
    let mut copy = World::new(99);
    assert!(copy.restore(&bytes));
    assert_eq!((copy.score, copy.merges, copy.drops, copy.held_tier, copy.next_tier, copy.largest_tier), (world.score, world.merges, world.drops, world.held_tier, world.next_tier, world.largest_tier));
    assert_eq!(copy.aim_x, world.aim_x);
    let (before, after) = (alive(&world), alive(&copy));
    assert_eq!(before.len(), after.len());
    for (a, b) in before.iter().zip(after.iter()) { assert_eq!((a.tier, a.x, a.y, a.angle), (b.tier, b.x, b.y, b.angle)); }
    // the same random spawns follow
    assert_eq!(copy.random_spawn_tier(), world.random_spawn_tier());
    // a restored jar stays put (no pop or jump when it wakes up)
    for _ in 0..240 { copy.step(); assert!(fastest(&copy) < 60.0, "fastest {}", fastest(&copy)); }
    assert_eq!(copy.phase, Phase::Playing);
    assert!(worst_overlap(&copy) < 2.0);
}

#[test]
fn a_broken_save_is_refused_and_changes_nothing() {
    let mut world = World::new(5);
    world.spawn(3, 200.0, 300.0, 0.0);
    let good = world.save();
    let mut target = World::new(6);
    target.spawn(1, 100.0, 400.0, 0.0);
    let untouched = target.save();
    let mut broken: Vec<Vec<u8>> = vec![Vec::new(), good[..good.len() - 1].to_vec(), [good.clone(), vec![0]].concat()];
    let mut bad_magic = good.clone(); bad_magic[0] = b'X'; broken.push(bad_magic);
    let mut bad_tier = good.clone(); bad_tier[32] = 11; broken.push(bad_tier);
    let mut bad_held = good.clone(); bad_held[24] = 5; broken.push(bad_held);
    let mut not_a_number = good.clone(); not_a_number[33..37].copy_from_slice(&f32::NAN.to_le_bytes()); broken.push(not_a_number);
    let mut outside = good.clone(); outside[33..37].copy_from_slice(&900.0f32.to_le_bytes()); broken.push(outside);
    let mut too_fast = good.clone(); too_fast[41..45].copy_from_slice(&5000.0f32.to_le_bytes()); broken.push(too_fast);
    let mut zero_random = good.clone(); zero_random[20..24].copy_from_slice(&[0; 4]); broken.push(zero_random);
    for bytes in &broken {
        assert!(!target.restore(bytes));
        assert_eq!(target.save(), untouched);
    }
    assert!(target.restore(&good));
}
