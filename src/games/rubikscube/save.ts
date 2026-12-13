import { createSaveSlot, isInteger, isRecord } from '../persistence';
import { parseMove } from './cubeModel';
import { checkCube } from './cubeValidation';

/** What survives a refresh in Play mode. */
export interface SavedRubiks {
  facelets: string;
  /** Moves since the last scramble or reset, for Undo (newest last). */
  history: string[];
  /** True once the cube was scrambled (the timer and best time only count then). */
  isScrambled: boolean;
  moveCount: number;
  elapsedMs: number;
}

export const MAX_SAVED_HISTORY = 1000;

export function parseRubiksSave(data: unknown): SavedRubiks | null {
  if (!isRecord(data) || typeof data.facelets !== 'string' || !checkCube(data.facelets).ok) return null;
  if (!Array.isArray(data.history) || data.history.length > MAX_SAVED_HISTORY || !data.history.every(move => typeof move === 'string' && parseMove(move) !== null)) return null;
  if (typeof data.isScrambled !== 'boolean' || !isInteger(data.moveCount, 0, 1e7) || !isInteger(data.elapsedMs, 0, 1e10)) return null;
  return { facelets: data.facelets, history: data.history as string[], isScrambled: data.isScrambled, moveCount: data.moveCount, elapsedMs: data.elapsedMs };
}

export const createRubiksSaveSlot = () => createSaveSlot({ gameId: 'rubiks-cube', version: 1, parse: parseRubiksSave });
