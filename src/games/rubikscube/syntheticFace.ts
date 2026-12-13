/**
 * Test helper: draws a photo-like picture of one cube face (RGBA pixels) — black plastic, 9 rounded stickers,
 * uneven light, a colour cast, a glare spot and noise — so colour reading can be tested without a camera.
 */
import { createRandom } from '../random';
import type { PixelImage, Rgb } from './colorScan';

/** Typical real sticker colours (as a phone camera sees them in daylight). */
export const REAL_STICKER_RGB: Record<string, Rgb> = {
  U: [228, 230, 226], R: [183, 22, 40], F: [18, 160, 74], D: [238, 214, 34], L: [250, 110, 22], B: [16, 70, 186],
};

export interface PhotoLook {
  /** Overall exposure, 1 = normal. */
  brightness?: number;
  /** White-balance multipliers for red, green and blue. */
  cast?: Rgb;
  /** Brightness falls off from one side to the other by up to this share. */
  gradient?: number;
  noise?: number;
  seed?: number;
  /** Pixel size of the picture. */
  size?: number;
  /** Share of the picture the face covers (centred). */
  faceShare?: number;
  glare?: boolean;
}

export function renderFacePhoto(colors: readonly Rgb[], look: PhotoLook = {}): PixelImage {
  const { brightness = 1, cast = [1, 1, 1], gradient = 0, noise = 4, seed = 1, size = 120, faceShare = 0.8, glare = false } = look;
  const random = createRandom(seed);
  const data = new Uint8ClampedArray(size * size * 4);
  const faceSize = size * faceShare;
  const faceLeft = (size - faceSize) / 2;
  const cell = faceSize / 3;
  const gap = cell * 0.07, corner = cell * 0.14;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let color: Rgb = [70, 66, 62]; // background table
      const faceX = x - faceLeft, faceY = y - faceLeft;
      if (faceX >= 0 && faceY >= 0 && faceX < faceSize && faceY < faceSize) {
        color = [22, 22, 24]; // plastic
        const column = Math.min(2, Math.floor(faceX / cell)), row = Math.min(2, Math.floor(faceY / cell));
        const insideX = faceX - column * cell, insideY = faceY - row * cell;
        const distanceX = Math.max(gap + corner - insideX, insideX - (cell - gap - corner), 0);
        const distanceY = Math.max(gap + corner - insideY, insideY - (cell - gap - corner), 0);
        if (insideX > gap && insideY > gap && insideX < cell - gap && insideY < cell - gap && Math.hypot(distanceX, distanceY) <= corner) color = colors[row * 3 + column];
      }
      let light = brightness * (1 - gradient * (x / size));
      if (glare && Math.hypot(x - size * 0.62, y - size * 0.3) < size * 0.05) light *= 1.9;
      const offset = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel++) data[offset + channel] = color[channel] * light * cast[channel] + (random() - 0.5) * 2 * noise;
      data[offset + 3] = 255;
    }
  }
  return { data, width: size, height: size };
}
