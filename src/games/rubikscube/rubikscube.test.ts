import { describe, expect, it } from 'vitest';
import Cube from './solver/cubejs.js';
import { createRandom } from '../random';
import {
  applyMove, applyMoves, describeMove, FACES, formatMoves, invertMoves, isSolved, MOVE_NAMES, parseMove, parseMoves, randomScramble, SOLVED_FACELETS, STICKERS,
  type Move,
} from './cubeModel';
import { checkCube, CORNER_FACELETS, EDGE_FACELETS } from './cubeValidation';
import { centralRegion, classifyStickers, nameCentreColors, rgbToLab, sampleGridColors, solveAssignment, type Rgb } from './colorScan';
import { photoCellsToFacelets, photosToFaceletOrder, SCAN_STEPS } from './scanGuide';
import { prepareSolver, solveFacelets } from './solver/solve';
import { REAL_STICKER_RGB, renderFacePhoto } from './syntheticFace';
import { parseRubiksSave } from './save';
import { moveForRotation } from './CubeView';

const ALL_MOVES: Move[] = MOVE_NAMES.flatMap(name => [1, 2, 3].map(turns => ({ name, turns: turns as Move['turns'] })));

describe('cube model', () => {
  it('lays the stickers out like the Kociemba net (each corner and edge triple sits on one piece)', () => {
    for (const triple of [...CORNER_FACELETS, ...EDGE_FACELETS]) {
      const positions = triple.map(index => STICKERS[index].position.join(','));
      expect(new Set(positions).size).toBe(1);
    }
  });

  it('every move four times is the identity, and a move then its inverse is the identity', () => {
    const scrambled = applyMoves(SOLVED_FACELETS, parseMoves("R U2 F' L D B2 M E' S"));
    for (const move of ALL_MOVES.filter(candidate => candidate.turns === 1)) {
      let facelets = scrambled;
      for (let i = 0; i < 4; i++) facelets = applyMove(facelets, move);
      expect(facelets).toBe(scrambled);
    }
    for (const move of ALL_MOVES) {
      expect(applyMoves(scrambled, [move, ...invertMoves([move])])).toBe(scrambled);
      expect(applyMove(SOLVED_FACELETS, move)).not.toBe(SOLVED_FACELETS);
    }
  });

  it('matches the independent cubejs implementation for every move and for random sequences', () => {
    for (const move of ALL_MOVES) expect(applyMove(SOLVED_FACELETS, move)).toBe(new Cube().move(formatMoves([move])).asString());
    const random = createRandom(7);
    for (let i = 0; i < 100; i++) {
      const moves = Array.from({ length: 30 }, () => ALL_MOVES[Math.floor(random() * ALL_MOVES.length)]);
      expect(applyMoves(SOLVED_FACELETS, moves)).toBe(new Cube().move(formatMoves(moves)).asString());
    }
  });

  it('parses and formats notation', () => {
    expect(parseMoves("R U' F2 r2 B’")).toEqual([{ name: 'R', turns: 1 }, { name: 'U', turns: 3 }, { name: 'F', turns: 2 }, { name: 'R', turns: 2 }, { name: 'B', turns: 3 }]);
    expect(parseMove('X')).toBeNull();
    expect(formatMoves(parseMoves("R U' F2"))).toBe("R U' F2");
    expect(describeMove({ name: 'R', turns: 1 })).toMatch(/^R = turn the right face a quarter turn clockwise/);
    expect(isSolved(SOLVED_FACELETS)).toBe(true);
  });

  it('scrambles never repeat a face back to back', () => {
    const scramble = randomScramble(25, createRandom(3));
    expect(scramble).toHaveLength(25);
    for (let i = 1; i < scramble.length; i++) expect(scramble[i].name).not.toBe(scramble[i - 1].name);
  });
});

describe('two-phase solver', () => {
  it('solves 200 random scrambles; applying each solution returns the solved cube', () => {
    prepareSolver();
    const random = createRandom(2026);
    const lengths: number[] = [];
    const startedAt = performance.now();
    for (let i = 0; i < 200; i++) {
      const scrambled = applyMoves(SOLVED_FACELETS, randomScramble(30, random));
      const solution = solveFacelets(scrambled);
      expect(isSolved(applyMoves(scrambled, solution))).toBe(true);
      lengths.push(solution.length);
    }
    const average = lengths.reduce((sum, length) => sum + length, 0) / lengths.length;
    console.log(`solver: 200 scrambles, solution length average ${average.toFixed(1)}, max ${Math.max(...lengths)}, min ${Math.min(...lengths)}, ${((performance.now() - startedAt) / 200).toFixed(0)} ms each`);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(22);
  }, 120_000);

  it('returns no moves for a solved cube and refuses an impossible one', () => {
    expect(solveFacelets(SOLVED_FACELETS)).toEqual([]);
    expect(() => solveFacelets(SOLVED_FACELETS.replace('UUUUUUUUU', 'UUUUUUUUR'))).toThrow(/exactly 9/);
  });
});

const swapStickers = (facelets: string, first: number, second: number) => {
  const stickers = facelets.split('');
  [stickers[first], stickers[second]] = [stickers[second], stickers[first]];
  return stickers.join('');
};

describe('cube validation', () => {
  const scrambled = applyMoves(SOLVED_FACELETS, parseMoves("D2 F' R U2 L B' D R2 F U' B2 L'"));
  it('accepts real cubes', () => {
    expect(checkCube(SOLVED_FACELETS).ok).toBe(true);
    expect(checkCube(scrambled).ok).toBe(true);
  });
  it('catches a flipped edge', () => {
    const [first, second] = EDGE_FACELETS[4];
    const result = checkCube(swapStickers(scrambled, first, second));
    expect(result.ok ? null : result.problem.kind).toBe('flipped-edge');
  });
  it('catches a twisted corner', () => {
    const [first, second, third] = CORNER_FACELETS[6];
    const stickers = scrambled.split('');
    [stickers[first], stickers[second], stickers[third]] = [stickers[third], stickers[first], stickers[second]];
    const result = checkCube(stickers.join(''));
    expect(result.ok ? null : result.problem.kind).toBe('twisted-corner');
  });
  it('catches two swapped pieces (the colours are all there)', () => {
    // swap two whole edges: UR and UF
    let facelets = swapStickers(scrambled, EDGE_FACELETS[0][0], EDGE_FACELETS[1][0]);
    facelets = swapStickers(facelets, EDGE_FACELETS[0][1], EDGE_FACELETS[1][1]);
    const result = checkCube(facelets);
    expect(result.ok ? null : result.problem.kind).toBe('swapped');
    if (!result.ok) expect(result.problem.message).toMatch(/swapped/);
  });
  it('catches wrong colour counts, impossible pieces and duplicate centres', () => {
    const wrongCount = checkCube(SOLVED_FACELETS.slice(0, 1) + 'R' + SOLVED_FACELETS.slice(2));
    expect(wrongCount.ok ? null : wrongCount.problem.kind).toBe('count');
    // two stickers from different pieces swapped: counts stay right but pieces become impossible
    const swapped = checkCube(swapStickers(SOLVED_FACELETS, 0, 9));
    expect(swapped.ok ? null : swapped.problem.kind).toMatch(/bad-|duplicate-/);
    const centres = checkCube(swapStickers(SOLVED_FACELETS, 4, 13));
    expect(centres.ok ? null : centres.problem.kind).toBe('centres');
    const short = checkCube('UUU');
    expect(short.ok).toBe(false);
  });
  it('names the faces involved in an impossible piece', () => {
    // the U/F edge shows the same colour twice
    const facelets = SOLVED_FACELETS.split('');
    facelets[EDGE_FACELETS[1][1]] = 'U';
    facelets[0] = 'F';
    const result = checkCube(facelets.join(''));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.message).toMatch(/top|front/);
  });
});

describe('scan order and orientation', () => {
  it('maps each photo cell to the right facelet (the guide holds faces the way the net reads them)', () => {
    SCAN_STEPS.forEach(step => {
      const faceIndex = FACES.indexOf(step.face);
      expect(photoCellsToFacelets(step)).toEqual(Array.from({ length: 9 }, (_, cell) => faceIndex * 9 + cell));
    });
    expect(new Set(SCAN_STEPS.map(step => step.face)).size).toBe(6);
  });
  it('derives the mapping from geometry: holding the front face with the right face on top turns the photo', () => {
    // F with R on top: the photo's top row is the right-hand column of the usual F view
    expect(photoCellsToFacelets({ face: 'F', topFace: 'R' })).toEqual([20, 23, 26, 19, 22, 25, 18, 21, 24]);
  });
  it('reorders photos into facelet order', () => {
    const photos = SCAN_STEPS.map(step => Array.from({ length: 9 }, (_, cell) => `${step.face}${cell}`));
    const faces = photosToFaceletOrder(photos);
    expect(faces[0][0]).toBe('U0');
    expect(faces[2][8]).toBe('F8');
  });
});

/** Photos of a cube as the person would take them in the scan order, under different light. */
function photographCube(facelets: string, lookFor: (stepIndex: number) => Parameters<typeof renderFacePhoto>[1]) {
  return SCAN_STEPS.map((step, stepIndex) => {
    const cells = photoCellsToFacelets(step).map(index => REAL_STICKER_RGB[facelets[index]]);
    return renderFacePhoto(cells, lookFor(stepIndex));
  });
}
const readPhotos = (photos: ReturnType<typeof photographCube>) =>
  classifyStickers(photosToFaceletOrder(photos.map(photo => sampleGridColors(photo, centralRegion(photo.width, photo.height)))));

describe('colour reading', () => {
  it('converts sRGB to CIELAB', () => {
    const white = rgbToLab([255, 255, 255]);
    expect(white[0]).toBeCloseTo(100, 1);
    expect(Math.abs(white[1]) + Math.abs(white[2])).toBeLessThan(0.1);
    expect(rgbToLab([255, 0, 0])[0]).toBeCloseTo(53.24, 1);
  });

  it('samples the 9 stickers from the centre of each cell, ignoring gaps and glare', () => {
    const colors = SCAN_STEPS.map((_, i) => REAL_STICKER_RGB[FACES[i]]).concat([REAL_STICKER_RGB.U, REAL_STICKER_RGB.R, REAL_STICKER_RGB.F]);
    const photo = renderFacePhoto(colors, { glare: true, noise: 0 });
    const sampled = sampleGridColors(photo, centralRegion(photo.width, photo.height));
    sampled.forEach((color, i) => color.forEach((channel, j) => expect(Math.abs(channel - colors[i][j])).toBeLessThan(3)));
  });

  it('solves a tiny assignment problem optimally', () => {
    expect(solveAssignment([[4, 1, 3], [2, 0, 5], [3, 2, 2]])).toEqual([1, 0, 2]);
  });

  it('reads 100 scrambled cubes photographed under varied light, white balance, shading and noise', () => {
    const random = createRandom(99);
    let wrongStickers = 0;
    for (let i = 0; i < 100; i++) {
      const facelets = applyMoves(SOLVED_FACELETS, randomScramble(25, random));
      // each photo gets its own exposure, white balance (warm lamp to cool shade) and shading
      const photos = photographCube(facelets, () => ({
        brightness: 0.55 + random() * 0.6,
        cast: [0.85 + random() * 0.3, 0.9 + random() * 0.2, 0.8 + random() * 0.35],
        gradient: random() * 0.35,
        noise: 6,
        seed: Math.floor(random() * 1e6),
        glare: random() < 0.3,
      }));
      const read = readPhotos(photos);
      wrongStickers += read.facelets.split('').filter((letter, index) => letter !== facelets[index]).length;
    }
    expect(wrongStickers).toBe(0);
  });

  it('copes with one whole cube under a strong warm lamp and another in cool shade', () => {
    const random = createRandom(5);
    for (const cast of [[1.15, 1.0, 0.72], [0.82, 0.95, 1.2]] as Rgb[]) {
      const facelets = applyMoves(SOLVED_FACELETS, randomScramble(25, random));
      const read = readPhotos(photographCube(facelets, stepIndex => ({ brightness: 0.8, cast, gradient: 0.2, seed: stepIndex + 1 })));
      expect(read.facelets).toBe(facelets);
    }
  });

  it('names the centre colours', () => {
    expect(nameCentreColors(FACES.map(face => REAL_STICKER_RGB[face]))).toEqual(['white', 'red', 'green', 'yellow', 'orange', 'blue']);
  });
});

describe('drag turns', () => {
  it('maps a layer rotation to its move (dragging the front right column up is R)', () => {
    // dragging a front sticker up (+y) turns about z × y = -x: the right layer, a clockwise quarter about +x
    expect(moveForRotation(0, 1, -1)).toEqual({ name: 'R', turns: 1 });
    expect(moveForRotation(0, -1, -1)).toEqual({ name: 'L', turns: 3 });
    expect(moveForRotation(1, 1, 1)).toEqual({ name: 'U', turns: 3 });
    expect(moveForRotation(2, 0, -1)).toEqual({ name: 'S', turns: 1 });
    expect(moveForRotation(0, 0, 1)).toEqual({ name: 'M', turns: 1 });
  });
});

describe('save data', () => {
  it('accepts a valid save and rejects broken ones', () => {
    const facelets = applyMove(SOLVED_FACELETS, { name: 'R', turns: 1 });
    expect(parseRubiksSave({ facelets, history: ['R'], isScrambled: true, moveCount: 1, elapsedMs: 1200 })).not.toBeNull();
    expect(parseRubiksSave({ facelets: 'x', history: [], isScrambled: false, moveCount: 0, elapsedMs: 0 })).toBeNull();
    expect(parseRubiksSave({ facelets, history: ['Q'], isScrambled: true, moveCount: 1, elapsedMs: 0 })).toBeNull();
    // stickers that aren't a real cube
    expect(parseRubiksSave({ facelets: swapStickers(SOLVED_FACELETS, 0, 9), history: [], isScrambled: true, moveCount: 0, elapsedMs: 0 })).toBeNull();
  });
});
