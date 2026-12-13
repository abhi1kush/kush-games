/** Map Tap's sounds: soft Web Audio tones generated in the browser (no audio files). */
import { playSound, unlockAudio, type ToneOptions } from '../sharedSound';

export type SoundKind = 'tap' | 'correct' | 'close' | 'wrong' | 'streak' | 'roundEnd';

const arpeggio = (frequencies: number[], gapSeconds: number, durationSeconds: number, volume: number, type: OscillatorType = 'sine'): ToneOptions[] =>
  frequencies.map((frequency, index) => ({ frequency, durationSeconds, startSeconds: index * gapSeconds, volume, type }));

const SOUNDS: Record<SoundKind, ToneOptions[]> = {
  tap: [{ frequency: 620, endFrequency: 520, durationSeconds: 0.05, volume: 0.018, type: 'sine' }],
  correct: arpeggio([659, 880], 0.08, 0.18, 0.03, 'triangle'),
  close: [{ frequency: 587, durationSeconds: 0.18, volume: 0.024, type: 'sine' }],
  wrong: [{ frequency: 330, endFrequency: 262, durationSeconds: 0.22, volume: 0.026, type: 'sine' }],
  streak: arpeggio([784, 988, 1175], 0.06, 0.16, 0.022, 'triangle'),
  roundEnd: arpeggio([523, 659, 784, 1047], 0.12, 0.3, 0.026, 'sine'),
};

export function playMapSound(kind: SoundKind, muted: boolean) {
  if (muted) return;
  playSound({ tones: SOUNDS[kind] }, muted);
}

/** Create the AudioContext on the first touch/key, so the first real sound doesn't stall a frame. */
export function primeAudio() {
  if (!unlockAudio()) return;
  playSound({ tones: [{ frequency: 440, durationSeconds: 0.02, volume: 0.0001 }] }, false);
}
