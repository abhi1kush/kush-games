/** Two-phase (Kociemba) solving with the vendored cubejs (MIT). Works in a worker or on the main thread. */
import { isSolved, parseMoves, type Move } from '../cubeModel';
import { checkCube } from '../cubeValidation';
import Cube from './cubejs.js';

let isPrepared = false;

/** Build the solver's move and pruning tables (about 1–2 s on a laptop, a few seconds on a phone). Safe to call again. */
export function prepareSolver() {
  if (isPrepared) return;
  Cube.initSolver();
  isPrepared = true;
}

/** A solution (outer-face moves, usually 22 or fewer) for a valid facelet string; throws when the cube is impossible. */
export function solveFacelets(facelets: string): Move[] {
  const check = checkCube(facelets);
  if (!check.ok) throw new Error(check.problem.message);
  if (isSolved(facelets)) return [];
  prepareSolver();
  return parseMoves(Cube.fromString(facelets).solve(22));
}
