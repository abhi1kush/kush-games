import type { Face } from './cubeModel';
import { nameCentreColors, type ColorName, type Rgb } from './colorScan';
import type { FaceColors } from './CubeView';

/** Sticker colours: the usual ones, a little softer on the eyes. */
export const SOFT_STICKER_COLORS: Record<ColorName, string> = {
  white: '#f4f2ec', yellow: '#f3d65f', red: '#dc5a66', orange: '#f39b5c', blue: '#5b94dc', green: '#5fbf83',
};

/** The usual colour scheme: white top, green front, red right. */
export const STANDARD_FACE_COLOR_NAMES: Record<Face, ColorName> = { U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue' };

export const STANDARD_FACE_COLORS: FaceColors = {
  U: SOFT_STICKER_COLORS.white, R: SOFT_STICKER_COLORS.red, F: SOFT_STICKER_COLORS.green,
  D: SOFT_STICKER_COLORS.yellow, L: SOFT_STICKER_COLORS.orange, B: SOFT_STICKER_COLORS.blue,
};

/** Colours (and names) for a scanned cube: each centre gets the closest usual colour, each name used once. */
export function scannedFaceColors(centres: readonly Rgb[]): { colors: FaceColors; names: Record<Face, ColorName> } {
  const names = nameCentreColors(centres);
  const faces: Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];
  const byFace = Object.fromEntries(faces.map((face, i) => [face, names[i]])) as Record<Face, ColorName>;
  return { names: byFace, colors: Object.fromEntries(faces.map(face => [face, SOFT_STICKER_COLORS[byFace[face]]])) as FaceColors };
}
