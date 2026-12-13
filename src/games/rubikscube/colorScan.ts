/**
 * Reading sticker colours from photos of the six faces.
 *
 * 1. Each photo is cut into a 3×3 grid; a sticker's colour is the median of the inner half of its cell (so the black
 *    gaps, glare spots and edges of the sticker don't count).
 * 2. Each colour is first scaled to full brightness (shade and glare change brightness far more than hue), then
 *    compared in CIELAB, a colour space where distance matches how different colours look, with lightness
 *    counting less than hue.
 * 3. Every sticker gets one of the six centre colours with a balanced assignment — exactly 8 more stickers per centre
 *    colour, at the smallest total colour distance — so one odd photo can't turn half the orange into red. The
 *    colour of each group is then re-estimated from all 9 of its stickers and the assignment repeated, which copes
 *    with one face being photographed under warmer or cooler light than another.
 */
import { FACES } from './cubeModel';

export type Rgb = readonly [number, number, number];
export type Lab = readonly [number, number, number];
/** RGBA pixels, like ImageData. */
export interface PixelImage { data: ArrayLike<number>; width: number; height: number; }
export interface SquareRegion { left: number; top: number; size: number; }

/** The 3×3 grid covers this share of the photo's central square by default (the camera overlay uses the same). */
export const DEFAULT_GRID_SCALE = 0.8;

export function centralRegion(width: number, height: number, gridScale = DEFAULT_GRID_SCALE): SquareRegion {
  const size = Math.min(width, height) * gridScale;
  return { left: (width - size) / 2, top: (height - size) / 2, size };
}

const median = (values: number[]) => {
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)];
};

/** Share of a cell (in each direction) that is sampled, centred in the cell. */
const INNER_SHARE = 0.5;

/** The colour of the 9 stickers in a square region of a photo, row by row. */
export function sampleGridColors(image: PixelImage, region: SquareRegion): Rgb[] {
  const cellSize = region.size / 3;
  const colors: Rgb[] = [];
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      const inset = cellSize * (1 - INNER_SHARE) / 2;
      const left = Math.max(0, Math.floor(region.left + column * cellSize + inset));
      const top = Math.max(0, Math.floor(region.top + row * cellSize + inset));
      const right = Math.min(image.width, Math.ceil(region.left + (column + 1) * cellSize - inset));
      const bottom = Math.min(image.height, Math.ceil(region.top + (row + 1) * cellSize - inset));
      // at most about 40 × 40 samples per cell
      const step = Math.max(1, Math.floor(Math.max(right - left, bottom - top) / 40));
      const reds: number[] = [], greens: number[] = [], blues: number[] = [];
      for (let y = top; y < bottom; y += step) {
        for (let x = left; x < right; x += step) {
          const offset = (y * image.width + x) * 4;
          reds.push(image.data[offset]); greens.push(image.data[offset + 1]); blues.push(image.data[offset + 2]);
        }
      }
      colors.push(reds.length ? [median(reds), median(greens), median(blues)] : [0, 0, 0]);
    }
  }
  return colors;
}

const toLinear = (channel: number) => { const value = channel / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4; };
const labCurve = (value: number) => (value > 216 / 24389 ? Math.cbrt(value) : (24389 / 27 * value + 16) / 116);

/** sRGB (0–255) to CIELAB (D65 white). */
export function rgbToLab([red, green, blue]: Rgb): Lab {
  const r = toLinear(red), g = toLinear(green), b = toLinear(blue);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const fx = labCurve(x), fy = labCurve(y), fz = labCurve(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** How much a lightness difference counts compared with a hue/saturation difference. */
const LIGHTNESS_WEIGHT = 0.4;
export function colorDistance(first: Lab, second: Lab): number {
  return Math.hypot((first[0] - second[0]) * LIGHTNESS_WEIGHT, first[1] - second[1], first[2] - second[2]);
}

/** Minimum-cost assignment of rows to columns in a square cost matrix (Hungarian algorithm). Returns the column of each row. */
export function solveAssignment(cost: readonly (readonly number[])[]): number[] {
  const size = cost.length;
  const rowPotential = new Array(size + 1).fill(0);
  const columnPotential = new Array(size + 1).fill(0);
  const rowOfColumn = new Array(size + 1).fill(0);
  const previousColumn = new Array(size + 1).fill(0);
  for (let row = 1; row <= size; row++) {
    rowOfColumn[0] = row;
    let column = 0;
    const smallest = new Array(size + 1).fill(Infinity);
    const used = new Array(size + 1).fill(false);
    do {
      used[column] = true;
      const currentRow = rowOfColumn[column];
      let delta = Infinity, nextColumn = 0;
      for (let candidate = 1; candidate <= size; candidate++) {
        if (used[candidate]) continue;
        const reduced = cost[currentRow - 1][candidate - 1] - rowPotential[currentRow] - columnPotential[candidate];
        if (reduced < smallest[candidate]) { smallest[candidate] = reduced; previousColumn[candidate] = column; }
        if (smallest[candidate] < delta) { delta = smallest[candidate]; nextColumn = candidate; }
      }
      for (let candidate = 0; candidate <= size; candidate++) {
        if (used[candidate]) { rowPotential[rowOfColumn[candidate]] += delta; columnPotential[candidate] -= delta; }
        else smallest[candidate] -= delta;
      }
      column = nextColumn;
    } while (rowOfColumn[column] !== 0);
    do { const previous = previousColumn[column]; rowOfColumn[column] = rowOfColumn[previous]; column = previous; } while (column !== 0);
  }
  const columnOfRow = new Array(size).fill(0);
  for (let column = 1; column <= size; column++) if (rowOfColumn[column] > 0) columnOfRow[rowOfColumn[column] - 1] = column - 1;
  return columnOfRow;
}

/**
 * Scale a colour so its brightest channel is full: a sticker in shade and the same sticker in sunlight then match,
 * and a dark orange no longer looks closer to a bright red than to a bright orange.
 */
export function evenExposure([red, green, blue]: Rgb): Rgb {
  const brightest = Math.max(red, green, blue, 1);
  return [red * 255 / brightest, green * 255 / brightest, blue * 255 / brightest];
}

export interface Classification {
  /** 54 face letters in URFDLB order. */
  facelets: string;
  /** Stickers whose colour was a close call (shown with a dashed ring on the review screen). */
  unsure: boolean[];
}

const REFINE_ROUNDS = 4;
/** A sticker is a close call when its second-best colour is less than this much further away than its best. */
const UNSURE_MARGIN = 1.35;

/** Give each of the 54 stickers (6 faces × 9, URFDLB order, centre at index 4) one of the six centre colours. */
export function classifyStickers(faceColors: readonly (readonly Rgb[])[]): Classification {
  if (faceColors.length !== 6 || faceColors.some(face => face.length !== 9)) throw new Error('need 6 faces of 9 colours');
  const labs = faceColors.flat().map(color => rgbToLab(evenExposure(color)));
  const centreIndexes = FACES.map((_, faceIndex) => faceIndex * 9 + 4);
  const otherIndexes = labs.map((_, index) => index).filter(index => index % 9 !== 4);
  let references: Lab[] = centreIndexes.map(index => labs[index]);
  let letters = new Array<number>(54).fill(0);
  centreIndexes.forEach((index, faceIndex) => { letters[index] = faceIndex; });

  for (let round = 0; round <= REFINE_ROUNDS; round++) {
    // 48 stickers × 48 slots: slot s takes colour floor(s / 8)
    const cost = otherIndexes.map(index => Array.from({ length: 48 }, (_, slot) => colorDistance(labs[index], references[Math.floor(slot / 8)])));
    const slots = solveAssignment(cost);
    const next = [...letters];
    otherIndexes.forEach((index, row) => { next[index] = Math.floor(slots[row] / 8); });
    const isStable = next.every((letter, index) => letter === letters[index]);
    letters = next;
    if (isStable && round > 0) break;
    // each colour's reference becomes the average of its 9 stickers, leaning on the centre
    references = FACES.map((_, faceIndex) => {
      const members = labs.filter((_, index) => letters[index] === faceIndex);
      const centre = labs[centreIndexes[faceIndex]];
      const sum = members.reduce<[number, number, number]>((total, lab) => [total[0] + lab[0], total[1] + lab[1], total[2] + lab[2]], [centre[0] * 2, centre[1] * 2, centre[2] * 2]);
      const count = members.length + 2;
      return [sum[0] / count, sum[1] / count, sum[2] / count];
    });
  }

  const unsure = labs.map((lab, index) => {
    if (index % 9 === 4) return false;
    const distances = references.map(reference => colorDistance(lab, reference));
    const own = distances[letters[index]];
    const otherBest = Math.min(...distances.filter((_, faceIndex) => faceIndex !== letters[index]));
    return otherBest < own * UNSURE_MARGIN;
  });
  return { facelets: letters.map(letter => FACES[letter]).join(''), unsure };
}

/** Named sticker colours, for labels and for showing a scanned cube in its own colours. */
export const COLOR_NAMES = ['white', 'yellow', 'red', 'orange', 'blue', 'green'] as const;
export type ColorName = (typeof COLOR_NAMES)[number];
const NAMED_LABS: Record<ColorName, Lab> = {
  white: rgbToLab([235, 235, 235]), yellow: rgbToLab([235, 215, 40]), red: rgbToLab([200, 30, 45]),
  orange: rgbToLab([245, 120, 30]), blue: rgbToLab([20, 80, 200]), green: rgbToLab([30, 170, 80]),
};

/** Best one-to-one naming of the six centre colours (each name used once). */
export function nameCentreColors(centres: readonly Rgb[]): ColorName[] {
  const labs = centres.map(rgbToLab);
  const columns = solveAssignment(labs.map(lab => COLOR_NAMES.map(name => colorDistance(lab, NAMED_LABS[name]))));
  return columns.map(column => COLOR_NAMES[column]);
}
