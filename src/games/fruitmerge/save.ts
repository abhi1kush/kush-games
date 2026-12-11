import { createSaveSlot, isRecord } from '../persistence';

/** What survives a refresh: the whole jar as the wasm save bytes (score, the fruit in hand and next, every fruit). */
export interface SavedFruitMerge { bytes: number[]; }

export function parseFruitMergeSave(data: unknown): SavedFruitMerge | null {
  if (!isRecord(data) || !Array.isArray(data.bytes) || data.bytes.length < 32 || data.bytes.length > 4096) return null;
  if (!data.bytes.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) return null;
  return { bytes: data.bytes as number[] };
}

export const createFruitMergeSaveSlot = () => createSaveSlot({ gameId: 'fruit-merge', version: 1, parse: parseFruitMergeSave });
