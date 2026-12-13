import { playSound } from '../sharedSound';

/** A soft plastic click for each turn. */
export const playTurn = (isMuted: boolean) => playSound({ noises: [{ durationSeconds: 0.05, volume: 0.12, filterFrequency: 2400, filterType: 'bandpass' }], tones: [{ frequency: 420, endFrequency: 300, durationSeconds: 0.05, volume: 0.04, type: 'triangle' }] }, isMuted);

/** A little rising chime when the cube is solved. */
export const playSolved = (isMuted: boolean) => playSound({
  tones: [523, 659, 784, 1047].map((frequency, i) => ({ frequency, durationSeconds: 0.22, volume: 0.09, type: 'sine' as OscillatorType, startSeconds: i * 0.09 })),
}, isMuted);
