/// <reference lib="webworker" />
import { formatMoves } from '../cubeModel';
import { prepareSolver, solveFacelets } from './solve';
import type { SolverRequest, SolverResponse } from './solverClient';

self.onmessage = (event: MessageEvent<SolverRequest>) => {
  const { id, facelets } = event.data;
  const startedAt = performance.now();
  let response: SolverResponse;
  try {
    if (facelets === null) { prepareSolver(); response = { id, solution: '', milliseconds: performance.now() - startedAt }; }
    else response = { id, solution: formatMoves(solveFacelets(facelets)), milliseconds: performance.now() - startedAt };
  } catch (error) {
    response = { id, error: error instanceof Error ? error.message : String(error), milliseconds: performance.now() - startedAt };
  }
  (self as unknown as Worker).postMessage(response);
};
