/**
 * Runs the solver in a Web Worker so building its tables never freezes the page. Falls back to the main thread
 * (loaded on demand) when workers aren't available.
 */
import { formatMoves, parseMoves, type Move } from '../cubeModel';

/** facelets null = only build the tables. */
export interface SolverRequest { id: number; facelets: string | null; }
export type SolverResponse = { id: number; solution: string; milliseconds: number; error?: undefined } | { id: number; error: string; milliseconds: number; solution?: undefined };

export interface SolverClient {
  /** Start building the tables now (resolves when ready). */
  prepare(): Promise<void>;
  solve(facelets: string): Promise<{ moves: Move[]; milliseconds: number }>;
  dispose(): void;
}

export function createSolverClient(): SolverClient {
  let worker: Worker | null = null;
  let nextId = 1;
  const pending = new Map<number, { request: SolverRequest; resolve: (response: SolverResponse) => void }>();
  let preparing: Promise<void> | null = null;

  const runHere = async (request: SolverRequest): Promise<SolverResponse> => {
    const { prepareSolver, solveFacelets } = await import('./solve');
    const startedAt = performance.now();
    try {
      if (request.facelets === null) { prepareSolver(); return { id: request.id, solution: '', milliseconds: performance.now() - startedAt }; }
      return { id: request.id, solution: formatMoves(solveFacelets(request.facelets)), milliseconds: performance.now() - startedAt };
    } catch (error) {
      return { id: request.id, error: error instanceof Error ? error.message : String(error), milliseconds: performance.now() - startedAt };
    }
  };
  const failOver = () => {
    worker?.terminate();
    worker = null;
    for (const [id, { request, resolve }] of pending) { pending.delete(id); void runHere(request).then(resolve); }
  };
  try {
    worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<SolverResponse>) => {
      const entry = pending.get(event.data.id);
      pending.delete(event.data.id);
      entry?.resolve(event.data);
    };
    worker.onerror = failOver;
  } catch { worker = null; }

  const send = (facelets: string | null) => new Promise<SolverResponse>(resolve => {
    const request: SolverRequest = { id: nextId++, facelets };
    if (!worker) { void runHere(request).then(resolve); return; }
    pending.set(request.id, { request, resolve });
    worker.postMessage(request);
  });

  return {
    prepare() {
      preparing ??= send(null).then(response => { if (response.error !== undefined) { preparing = null; throw new Error(response.error); } });
      return preparing;
    },
    async solve(facelets) {
      const response = await send(facelets);
      if (response.error !== undefined) throw new Error(response.error);
      return { moves: parseMoves(response.solution), milliseconds: response.milliseconds };
    },
    dispose() { worker?.terminate(); worker = null; pending.clear(); },
  };
}
