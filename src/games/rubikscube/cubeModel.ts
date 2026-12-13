/**
 * The 3×3 cube as 54 stickers ("facelets") in the standard Kociemba order: faces U, R, F, D, L, B, each read
 * row by row (top-left to bottom-right) as it is seen on the usual cube net:
 *
 *              U (back edge on top)
 *   L (U on top)  F (U on top)  R (U on top)  B (U on top)
 *              D (front edge on top)
 *
 * A sticker's letter names the face whose centre has the same colour, so the solved cube is
 * "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB". Moves are built from the cube's 3D geometry, so every
 * move table follows from one definition of where each sticker sits.
 */

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
export type Face = (typeof FACES)[number];
export const SOLVED_FACELETS = FACES.map(face => face.repeat(9)).join('');

export type Vector = readonly [number, number, number];
export type Axis = 0 | 1 | 2;

/** x points right (R), y up (U), z towards you (F). */
export const FACE_GEOMETRY: Record<Face, { normal: Vector; up: Vector; right: Vector }> = {
  U: { normal: [0, 1, 0], up: [0, 0, -1], right: [1, 0, 0] },
  R: { normal: [1, 0, 0], up: [0, 1, 0], right: [0, 0, -1] },
  F: { normal: [0, 0, 1], up: [0, 1, 0], right: [1, 0, 0] },
  D: { normal: [0, -1, 0], up: [0, 0, 1], right: [1, 0, 0] },
  L: { normal: [-1, 0, 0], up: [0, 1, 0], right: [0, 0, 1] },
  B: { normal: [0, 0, -1], up: [0, 1, 0], right: [-1, 0, 0] },
};

export interface Sticker {
  index: number;
  face: Face;
  row: number;
  column: number;
  /** The piece the sticker is on: each coordinate is -1, 0 or 1. */
  position: Vector;
  /** The direction the sticker faces (the face's outward normal). */
  normal: Vector;
}

const add = (first: Vector, second: Vector, scale = 1): Vector => [first[0] + second[0] * scale, first[1] + second[1] * scale, first[2] + second[2] * scale];

export const STICKERS: readonly Sticker[] = FACES.flatMap((face, faceIndex) => {
  const { normal, up, right } = FACE_GEOMETRY[face];
  return Array.from({ length: 9 }, (_, cell) => {
    const row = Math.floor(cell / 3), column = cell % 3;
    const position = add(add(normal, up, 1 - row), right, column - 1);
    return { index: faceIndex * 9 + cell, face, row, column, position, normal };
  });
});

const stickerKey = (position: Vector, normal: Vector) => `${position.join(',')}|${normal.join(',')}`;
const STICKER_BY_KEY = new Map(STICKERS.map(sticker => [stickerKey(sticker.position, sticker.normal), sticker.index]));

/** Rotate a vector a quarter turn counterclockwise (right-hand rule) about +x, +y or +z, `quarterTurns` times. */
export function rotateVector(vector: Vector, axis: Axis, quarterTurns: number): Vector {
  let [x, y, z] = vector;
  const turns = ((quarterTurns % 4) + 4) % 4;
  for (let i = 0; i < turns; i++) {
    if (axis === 0) [y, z] = [-z, y];
    else if (axis === 1) [z, x] = [-x, z];
    else [x, y] = [-y, x];
  }
  return [x + 0, y + 0, z + 0];
}

export const MOVE_NAMES = ['U', 'R', 'F', 'D', 'L', 'B', 'M', 'E', 'S'] as const;
export type MoveName = (typeof MOVE_NAMES)[number];
export interface Move { name: MoveName; /** 1 = clockwise quarter turn, 2 = half turn, 3 = anticlockwise quarter turn */ turns: 1 | 2 | 3; }

/**
 * Which layer each move turns and which way: a clockwise quarter turn (as seen looking at the face; M follows L,
 * E follows D, S follows F) is `quarterTurns` counterclockwise quarter turns about the positive axis.
 */
export const MOVE_LAYERS: Record<MoveName, { axis: Axis; layer: -1 | 0 | 1; quarterTurns: 1 | -1 }> = {
  U: { axis: 1, layer: 1, quarterTurns: -1 },
  D: { axis: 1, layer: -1, quarterTurns: 1 },
  E: { axis: 1, layer: 0, quarterTurns: 1 },
  R: { axis: 0, layer: 1, quarterTurns: -1 },
  L: { axis: 0, layer: -1, quarterTurns: 1 },
  M: { axis: 0, layer: 0, quarterTurns: 1 },
  F: { axis: 2, layer: 1, quarterTurns: -1 },
  B: { axis: 2, layer: -1, quarterTurns: 1 },
  S: { axis: 2, layer: 0, quarterTurns: -1 },
};

/** For each move name, a clockwise quarter turn as a permutation: after the move, sticker i shows what sticker source[i] showed. */
const QUARTER_TURN_SOURCES: Record<MoveName, number[]> = Object.fromEntries(MOVE_NAMES.map(name => {
  const { axis, layer, quarterTurns } = MOVE_LAYERS[name];
  const source = STICKERS.map(sticker => sticker.index);
  for (const sticker of STICKERS) {
    if (sticker.position[axis] !== layer) continue;
    const destination = STICKER_BY_KEY.get(stickerKey(rotateVector(sticker.position, axis, quarterTurns), rotateVector(sticker.normal, axis, quarterTurns)));
    if (destination === undefined) throw new Error('cube geometry is inconsistent');
    source[destination] = sticker.index;
  }
  return [name, source];
})) as Record<MoveName, number[]>;

export function applyMove(facelets: string, move: Move): string {
  const source = QUARTER_TURN_SOURCES[move.name];
  let stickers = facelets.split('');
  for (let turn = 0; turn < move.turns; turn++) stickers = source.map(from => stickers[from]);
  return stickers.join('');
}

export const applyMoves = (facelets: string, moves: readonly Move[]) => moves.reduce(applyMove, facelets);

export const invertMove = (move: Move): Move => ({ name: move.name, turns: (4 - move.turns) as Move['turns'] });
export const invertMoves = (moves: readonly Move[]) => [...moves].reverse().map(invertMove);

export const formatMove = (move: Move) => move.name + (move.turns === 1 ? '' : move.turns === 2 ? '2' : "'");
export const formatMoves = (moves: readonly Move[]) => moves.map(formatMove).join(' ');

/** Parse one move like R, U', F2 or R2' (also accepts ’ and lower-case letters). Returns null when it is not a move. */
export function parseMove(text: string): Move | null {
  const match = /^([URFDLBMES])(2?)(['’]?)$/i.exec(text.trim());
  if (!match) return null;
  const name = match[1].toUpperCase() as MoveName;
  if (match[2]) return { name, turns: 2 };
  return { name, turns: match[3] ? 3 : 1 };
}

export function parseMoves(text: string): Move[] {
  return text.split(/\s+/).filter(Boolean).map(part => {
    const move = parseMove(part);
    if (!move) throw new Error(`Not a move: ${part}`);
    return move;
  });
}

export const isSolved = (facelets: string) =>
  FACES.every((_, faceIndex) => { const face = facelets.slice(faceIndex * 9, faceIndex * 9 + 9); return face.split('').every(sticker => sticker === face[4]); });

const OPPOSITE: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };

/** A random scramble of outer-face moves: no face twice in a row, and no A B A on opposite faces. */
export function randomScramble(length = 25, random: () => number = Math.random): Move[] {
  const moves: Move[] = [];
  while (moves.length < length) {
    const name = FACES[Math.floor(random() * 6)];
    const last = moves[moves.length - 1];
    const beforeLast = moves[moves.length - 2];
    if (last && last.name === name) continue;
    if (last && beforeLast && OPPOSITE[last.name] === name && beforeLast.name === name) continue;
    moves.push({ name, turns: (1 + Math.floor(random() * 3)) as Move['turns'] });
  }
  return moves;
}

/** Plain-English description of a move, for the solution steps. */
export function describeMove(move: Move): string {
  const faceNames: Record<MoveName, string> = {
    U: 'top (up) face', D: 'bottom (down) face', R: 'right face', L: 'left face', F: 'front face', B: 'back face',
    M: 'middle slice between left and right (like L)', E: 'middle slice between top and bottom (like D)', S: 'middle slice between front and back (like F)',
  };
  const lookingAt = move.name === 'M' ? 'as seen from the left' : move.name === 'E' ? 'as seen from below' : move.name === 'S' ? 'as seen from the front' : 'as if you were looking straight at it';
  const how = move.turns === 2 ? 'half a turn (twice)' : move.turns === 1 ? 'a quarter turn clockwise' : 'a quarter turn anticlockwise';
  return move.turns === 2 ? `${formatMove(move)} = turn the ${faceNames[move.name]} ${how} (either way)` : `${formatMove(move)} = turn the ${faceNames[move.name]} ${how}, ${lookingAt}`;
}
