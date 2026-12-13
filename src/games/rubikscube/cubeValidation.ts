/**
 * Checks that 54 sticker colours make a cube that can really exist (and so can be solved), and explains what
 * looks wrong when they don't. Stickers are face letters (U R F D L B: "same colour as that face's centre").
 */
import { FACES, type Face } from './cubeModel';

/** Kociemba's piece layout: the stickers of each corner and edge, and the faces of the solved piece in that slot. */
export const CORNER_FACELETS = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]] as const;
export const CORNER_COLORS: readonly (readonly Face[])[] = [['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'], ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B']];
export const EDGE_FACELETS = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]] as const;
export const EDGE_COLORS: readonly (readonly Face[])[] = [['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'], ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'], ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R']];

export type CubeProblemKind = 'length' | 'centres' | 'count' | 'bad-corner' | 'bad-edge' | 'duplicate-corner' | 'duplicate-edge' | 'twisted-corner' | 'flipped-edge' | 'swapped';

export interface CubeProblem {
  kind: CubeProblemKind;
  message: string;
  /** Sticker indexes worth a second look (highlighted on the review net). */
  stickers: number[];
}

export interface CubieState { cornerPermutation: number[]; cornerOrientation: number[]; edgePermutation: number[]; edgeOrientation: number[]; }

export type CubeCheck = { ok: true; cubies: CubieState } | { ok: false; problem: CubeProblem };

/** How each face is described to the person, e.g. "front (green centre)". */
export type FaceLabels = Record<Face, string>;
export const DEFAULT_FACE_LABELS: FaceLabels = { U: 'top', R: 'right', F: 'front', D: 'bottom', L: 'left', B: 'back' };

const faceOfSticker = (index: number) => FACES[Math.floor(index / 9)];
const listFaces = (faces: readonly Face[], labels: FaceLabels) => {
  const names = faces.map(face => labels[face]);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

function permutationParity(permutation: readonly number[]): number {
  let swaps = 0;
  const seen = new Array(permutation.length).fill(false);
  for (let i = 0; i < permutation.length; i++) {
    if (seen[i]) continue;
    let cycleLength = 0;
    for (let position = i; !seen[position]; position = permutation[position]) { seen[position] = true; cycleLength++; }
    swaps += cycleLength - 1;
  }
  return swaps % 2;
}

/** Validate a 54-letter facelet string. Problems are reported in the order a person would fix them. */
export function checkCube(facelets: string, labels: FaceLabels = DEFAULT_FACE_LABELS): CubeCheck {
  const fail = (kind: CubeProblemKind, message: string, stickers: number[] = []): CubeCheck => ({ ok: false, problem: { kind, message, stickers } });
  if (facelets.length !== 54 || /[^URFDLB]/.test(facelets)) return fail('length', 'Every one of the 54 stickers needs a colour.');

  const centres = FACES.map((_, faceIndex) => facelets[faceIndex * 9 + 4]);
  if (centres.join('') !== FACES.join('')) return fail('centres', 'The six centres must be six different colours.', FACES.map((_, faceIndex) => faceIndex * 9 + 4));

  for (const face of FACES) {
    const count = facelets.split('').filter(letter => letter === face).length;
    if (count !== 9) {
      const stickers = facelets.split('').flatMap((letter, index) => (letter === face ? [index] : []));
      return fail('count', `There are ${count} stickers coloured like the ${labels[face]} face, but a cube has exactly 9 of each colour. ${count > 9 ? 'Some of them' : 'A few stickers of another colour'} must be misread — check those.`, count > 9 ? stickers : []);
    }
  }

  const cornerPermutation = new Array<number>(8).fill(-1);
  const cornerOrientation = new Array<number>(8).fill(0);
  const cornerSlotOfPiece = new Array<number>(8).fill(-1);
  for (let slot = 0; slot < 8; slot++) {
    const stickers = CORNER_FACELETS[slot];
    const colors = stickers.map(index => facelets[index] as Face);
    const twist = colors.findIndex(color => color === 'U' || color === 'D');
    const piece = twist < 0 ? -1 : CORNER_COLORS.findIndex(candidate =>
      candidate[0] === colors[twist] && candidate[1] === colors[(twist + 1) % 3] && candidate[2] === colors[(twist + 2) % 3]);
    if (piece < 0) {
      return fail('bad-corner', `The corner where the ${listFaces(stickers.map(faceOfSticker), labels)} faces meet has a colour mix no real corner has. One of its three stickers is probably misread.`, [...stickers]);
    }
    if (cornerSlotOfPiece[piece] >= 0) {
      const otherStickers = CORNER_FACELETS[cornerSlotOfPiece[piece]];
      return fail('duplicate-corner', `Two corners look like the same piece: the one at the ${listFaces(stickers.map(faceOfSticker), labels)} faces and the one at the ${listFaces(otherStickers.map(faceOfSticker), labels)} faces. Check the stickers on those corners.`, [...stickers, ...otherStickers]);
    }
    cornerSlotOfPiece[piece] = slot;
    cornerPermutation[slot] = piece;
    cornerOrientation[slot] = twist;
  }

  const edgePermutation = new Array<number>(12).fill(-1);
  const edgeOrientation = new Array<number>(12).fill(0);
  const edgeSlotOfPiece = new Array<number>(12).fill(-1);
  for (let slot = 0; slot < 12; slot++) {
    const stickers = EDGE_FACELETS[slot];
    const [first, second] = stickers.map(index => facelets[index] as Face);
    let piece = EDGE_COLORS.findIndex(candidate => candidate[0] === first && candidate[1] === second);
    let flip = 0;
    if (piece < 0) { piece = EDGE_COLORS.findIndex(candidate => candidate[0] === second && candidate[1] === first); flip = 1; }
    if (piece < 0) {
      return fail('bad-edge', `The edge between the ${listFaces(stickers.map(faceOfSticker), labels)} faces has two colours no real edge has (opposite colours, or the same colour twice). One of its stickers is probably misread.`, [...stickers]);
    }
    if (edgeSlotOfPiece[piece] >= 0) {
      const otherStickers = EDGE_FACELETS[edgeSlotOfPiece[piece]];
      return fail('duplicate-edge', `Two edges look like the same piece: the one between the ${listFaces(stickers.map(faceOfSticker), labels)} faces and the one between the ${listFaces(otherStickers.map(faceOfSticker), labels)} faces. Check the stickers on those edges.`, [...stickers, ...otherStickers]);
    }
    edgeSlotOfPiece[piece] = slot;
    edgePermutation[slot] = piece;
    edgeOrientation[slot] = flip;
  }

  if (cornerOrientation.reduce((sum, twist) => sum + twist, 0) % 3 !== 0) {
    return fail('twisted-corner', 'One corner looks twisted in place (its colours go round the wrong way), which can’t happen on a real cube unless a corner was popped out and put back. Usually two stickers on one corner were read the wrong way round — check the corners.', CORNER_FACELETS.flat());
  }
  if (edgeOrientation.reduce((sum, flip) => sum + flip, 0) % 2 !== 0) {
    return fail('flipped-edge', 'One edge looks flipped (its two colours are the wrong way round), which can’t happen on a real cube. Usually two stickers on one edge were read the wrong way round — check the edges.', EDGE_FACELETS.flat());
  }
  if (permutationParity(cornerPermutation) !== permutationParity(edgePermutation)) {
    return fail('swapped', 'Two stickers look swapped: the colours are all there, but two pieces seem to have traded places, which can’t happen on a real cube. Re-check the faces you scanned or edited last, especially stickers of two similar colours (red/orange, white/yellow).', []);
  }
  return { ok: true, cubies: { cornerPermutation, cornerOrientation, edgePermutation, edgeOrientation } };
}
