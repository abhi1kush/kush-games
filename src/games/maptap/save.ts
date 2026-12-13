import { createSaveSlot, isRecord } from '../persistence';
import type { TabId } from './prompts';

/** What survives a refresh: the round's settings and the wasm round bytes (its prompts, answers and score). */
export interface SavedMapTap { tab: TabId; category: string; region: string; hard: boolean; promptCount: number; bytes: number[] }

const TAB_IDS: readonly string[] = ['world', 'india', 'nature'];
const SETTING_ID = /^[a-z-]{2,24}$/;

export function parseMapTapSave(data: unknown): SavedMapTap | null {
  if (!isRecord(data)) return null;
  const { tab, category, region, hard, promptCount, bytes } = data;
  if (typeof tab !== 'string' || !TAB_IDS.includes(tab)) return null;
  if (typeof category !== 'string' || !SETTING_ID.test(category) || typeof region !== 'string' || !SETTING_ID.test(region)) return null;
  if (typeof hard !== 'boolean' || !Number.isInteger(promptCount) || (promptCount as number) < 1 || (promptCount as number) > 5000) return null;
  if (!Array.isArray(bytes) || bytes.length < 16 || bytes.length > 2048 || !bytes.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) return null;
  return { tab: tab as TabId, category, region, hard, promptCount: promptCount as number, bytes: bytes as number[] };
}

export const createMapTapSaveSlot = () => createSaveSlot({ gameId: 'map-tap', version: 1, parse: parseMapTapSave });

/** Best scores per tab + settings, e.g. "world|capitals|asia|easy" → 1240. */
export const BEST_SCORES_STORAGE_KEY = 'kush-games-map-tap-best';
export const bestScoreKey = (tab: TabId, category: string, region: string, hard: boolean) => `${tab}|${category}|${tab === 'world' ? region : 'all'}|${hard ? 'hard' : 'easy'}`;
export function parseBestScores(data: unknown): Record<string, number> {
  if (!isRecord(data)) return {};
  const scores: Record<string, number> = {};
  for (const [key, value] of Object.entries(data)) if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1e6 && key.length < 80) scores[key] = value;
  return scores;
}
