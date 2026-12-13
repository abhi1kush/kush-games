/**
 * The order and the way to hold the cube for each photo. Which sticker of the photo is which facelet follows from
 * the cube's geometry: looking straight at a face with another face on top, the photo's right-hand side is
 * up × normal.
 */
import { FACE_GEOMETRY, FACES, STICKERS, type Face, type Vector } from './cubeModel';

/** The usual colour scheme (white opposite yellow, green opposite blue, red opposite orange), used for the guide's wording. */
export const STANDARD_COLOR_NAMES: Record<Face, string> = { U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue' };

export interface ScanStep {
  /** The face photographed in this step. */
  face: Face;
  /** The face that must point up (towards the top of the photo). */
  topFace: Face;
  /** Short instruction. */
  instruction: string;
  /** How to get there from the previous step. */
  howToTurn: string;
}

export const SCAN_STEPS: readonly ScanStep[] = [
  { face: 'F', topFace: 'U', instruction: 'Green centre facing you, white centre on top', howToTurn: 'Hold the cube with the white centre on top and the green centre facing you.' },
  { face: 'R', topFace: 'U', instruction: 'Red centre facing you, white centre on top', howToTurn: 'Turn the whole cube a quarter turn to the left (white stays on top) so the red centre faces you.' },
  { face: 'B', topFace: 'U', instruction: 'Blue centre facing you, white centre on top', howToTurn: 'Turn the whole cube another quarter turn to the left (white stays on top).' },
  { face: 'L', topFace: 'U', instruction: 'Orange centre facing you, white centre on top', howToTurn: 'Turn the whole cube another quarter turn to the left (white stays on top).' },
  { face: 'U', topFace: 'B', instruction: 'White centre facing you, blue centre on top', howToTurn: 'Go back to green facing you, then tip the top of the cube towards you so white faces you and blue is on top.' },
  { face: 'D', topFace: 'F', instruction: 'Yellow centre facing you, green centre on top', howToTurn: 'Go back to green facing you, then tip the bottom of the cube towards you so yellow faces you and green is on top.' },
];

const cross = (first: Vector, second: Vector): Vector => [
  first[1] * second[2] - first[2] * second[1], first[2] * second[0] - first[0] * second[2], first[0] * second[1] - first[1] * second[0],
];
const same = (first: Vector, second: Vector) => first.every((value, axis) => value === second[axis]);

/** For a step, the facelet index shown in each of the photo's 9 cells (row by row, as the camera sees them). */
export function photoCellsToFacelets(step: Pick<ScanStep, 'face' | 'topFace'>): number[] {
  const normal = FACE_GEOMETRY[step.face].normal;
  const up = FACE_GEOMETRY[step.topFace].normal;
  const right = cross(up, normal);
  return Array.from({ length: 9 }, (_, cell) => {
    const row = Math.floor(cell / 3), column = cell % 3;
    const position: Vector = [0, 1, 2].map(axis => normal[axis] + up[axis] * (1 - row) + right[axis] * (column - 1)) as unknown as Vector;
    const sticker = STICKERS.find(candidate => same(candidate.position, position) && same(candidate.normal, normal));
    if (!sticker) throw new Error('bad scan step');
    return sticker.index;
  });
}

/** Put six photos' colours (in scan order, row by row as photographed) into URFDLB facelet order. */
export function photosToFaceletOrder<Item>(photoCells: readonly (readonly Item[])[], steps: readonly ScanStep[] = SCAN_STEPS): Item[][] {
  const byFacelet = new Array<Item>(54);
  steps.forEach((step, stepIndex) => {
    photoCellsToFacelets(step).forEach((facelet, cell) => { byFacelet[facelet] = photoCells[stepIndex][cell]; });
  });
  return FACES.map((_, faceIndex) => byFacelet.slice(faceIndex * 9, faceIndex * 9 + 9));
}
