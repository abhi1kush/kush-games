import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameTimer } from '../GameTimer';
import { readStoredJson, saveStoredJson } from '../random';
import { ShareGameButton } from '../ShareGameButton';
import { applyMove, formatMove, invertMove, isSolved, parseMove, randomScramble, SOLVED_FACELETS, type Move, type MoveName } from './cubeModel';
import { STANDARD_FACE_COLORS } from './palette';
import { createRubiksSaveSlot, MAX_SAVED_HISTORY } from './save';
import { playSolved, playTurn } from './sounds';
import { useCubeView } from './useCubeView';

export const BEST_TIME_STORAGE_KEY = 'kush-games-rubiks-cube-best';
const SCRAMBLE_LENGTH = 25;
const TURN_MILLISECONDS = 200;
const SCRAMBLE_TURN_MILLISECONDS = 60;
const BUTTON_ROWS: MoveName[][] = [['U', 'D', 'L'], ['R', 'F', 'B'], ['M', 'E', 'S']];
const KEY_TO_FACE: Record<string, MoveName> = { u: 'U', d: 'D', l: 'L', r: 'R', f: 'F', b: 'B' };

/** 83456 ms → "1:23.4" */
export const formatSolveTime = (milliseconds: number) => {
  const tenths = Math.floor(milliseconds / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = (tenths % 600) / 10;
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
};

interface SolvedInfo { milliseconds: number; moves: number; isNewBest: boolean; }

export function PlayMode({ isActive, isMutedRef }: { isActive: boolean; isMutedRef: React.MutableRefObject<boolean> }) {
  const saveSlot = useMemo(() => createRubiksSaveSlot(), []);
  const initialRef = useRef<ReturnType<typeof saveSlot.load> | undefined>(undefined);
  if (initialRef.current === undefined) initialRef.current = saveSlot.load();
  const initial = initialRef.current;

  const faceletsRef = useRef(initial?.facelets ?? SOLVED_FACELETS);
  const historyRef = useRef<Move[]>((initial?.history ?? []).map(text => parseMove(text)!));
  const isScrambledRef = useRef(initial?.isScrambled ?? false);
  const [moveCount, setMoveCount] = useState(initial?.moveCount ?? 0);
  const moveCountRef = useRef(moveCount);
  const [elapsedBase, setElapsedBase] = useState(initial?.elapsedMs ?? 0);
  const elapsedBaseRef = useRef(elapsedBase);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const [isScrambled, setIsScrambled] = useState(isScrambledRef.current);
  const [isScrambling, setIsScrambling] = useState(false);
  const [canUndo, setCanUndo] = useState(historyRef.current.length > 0);
  const [solved, setSolved] = useState<SolvedInfo | null>(null);
  const [wasRestored, setWasRestored] = useState(initial !== null && initial.isScrambled);
  const [bestTime, setBestTime] = useState(() => readStoredJson<number | null>(BEST_TIME_STORAGE_KEY, null));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleTurnRef = useRef<(move: Move) => void>(() => {});
  const view = useCubeView(canvasRef, { colors: STANDARD_FACE_COLORS, facelets: faceletsRef.current, onTurnRequest: move => handleTurnRef.current(move) });

  const elapsedNow = () => elapsedBaseRef.current + (startedAtRef.current === null ? 0 : performance.now() - startedAtRef.current);
  const setTimer = (base: number, started: number | null) => {
    elapsedBaseRef.current = base; startedAtRef.current = started;
    setElapsedBase(base); setStartedAt(started);
  };
  const setCount = (count: number) => { moveCountRef.current = count; setMoveCount(count); };

  const saveNow = useCallback((throttled: boolean) => {
    const data = {
      facelets: faceletsRef.current, history: historyRef.current.slice(-MAX_SAVED_HISTORY).map(formatMove), isScrambled: isScrambledRef.current,
      moveCount: moveCountRef.current, elapsedMs: Math.round(elapsedNow()),
    };
    if (!data.isScrambled && data.facelets === SOLVED_FACELETS) saveSlot.clear();
    else if (throttled) saveSlot.saveThrottled(data);
    else saveSlot.save(data);
  }, [saveSlot]);

  /** Stop the clock (the time so far is kept and carries on with the next move). */
  const pauseClock = useCallback(() => {
    if (startedAtRef.current === null) return;
    setTimer(elapsedNow(), null);
    saveNow(false);
  }, [saveNow]);

  const afterMove = useCallback(() => {
    if (isScrambledRef.current && isSolved(faceletsRef.current)) {
      const milliseconds = elapsedNow();
      const moves = moveCountRef.current;
      isScrambledRef.current = false;
      setIsScrambled(false);
      setTimer(milliseconds, null);
      const previousBest = readStoredJson<number | null>(BEST_TIME_STORAGE_KEY, null);
      const isNewBest = previousBest === null || milliseconds < previousBest;
      if (isNewBest) { saveStoredJson(BEST_TIME_STORAGE_KEY, Math.round(milliseconds)); setBestTime(Math.round(milliseconds)); }
      saveSlot.clear();
      // celebrate once the last turn has finished playing
      const celebrate = () => { setSolved({ milliseconds, moves, isNewBest }); view.current?.celebrate(); playSolved(isMutedRef.current); };
      const pending = view.current?.isAnimating ? new Promise<void>(resolve => { const wait = () => (view.current?.isAnimating ? setTimeout(wait, 40) : resolve()); wait(); }) : Promise.resolve();
      void pending.then(celebrate);
      return;
    }
    saveNow(true);
  }, [isMutedRef, saveNow, saveSlot, view]);

  const turn = useCallback((move: Move, options: { isUndo?: boolean } = {}) => {
    if (isScrambling) return;
    setSolved(null);
    setWasRestored(false);
    faceletsRef.current = applyMove(faceletsRef.current, move);
    void view.current?.queueMove(move, TURN_MILLISECONDS);
    playTurn(isMutedRef.current);
    if (options.isUndo) { historyRef.current.pop(); setCount(Math.max(0, moveCountRef.current - 1)); }
    else { historyRef.current.push(move); setCount(moveCountRef.current + 1); }
    setCanUndo(historyRef.current.length > 0);
    if (isScrambledRef.current && startedAtRef.current === null) setTimer(elapsedBaseRef.current, performance.now());
    afterMove();
  }, [afterMove, isMutedRef, isScrambling, view]);
  handleTurnRef.current = move => { if (isActive) turn(move); };

  const undo = useCallback(() => {
    const last = historyRef.current[historyRef.current.length - 1];
    if (last) turn(invertMove(last), { isUndo: true });
  }, [turn]);

  const scramble = useCallback(() => {
    const cubeView = view.current;
    setSolved(null);
    setWasRestored(false);
    const moves = randomScramble(SCRAMBLE_LENGTH);
    cubeView?.setFacelets(faceletsRef.current);
    for (const move of moves) { faceletsRef.current = applyMove(faceletsRef.current, move); void cubeView?.queueMove(move, SCRAMBLE_TURN_MILLISECONDS); }
    historyRef.current = [];
    setCanUndo(false);
    isScrambledRef.current = true;
    setIsScrambled(true);
    setCount(0);
    setTimer(0, null);
    saveNow(false);
    if (cubeView) {
      setIsScrambling(true);
      const wait = () => (view.current?.isAnimating ? setTimeout(wait, 40) : setIsScrambling(false));
      wait();
    }
  }, [saveNow, view]);

  const reset = useCallback(() => {
    faceletsRef.current = SOLVED_FACELETS;
    view.current?.setFacelets(SOLVED_FACELETS);
    view.current?.lookAtFace(null);
    historyRef.current = [];
    setCanUndo(false);
    isScrambledRef.current = false;
    setIsScrambled(false);
    setIsScrambling(false);
    setSolved(null);
    setWasRestored(false);
    setCount(0);
    setTimer(0, null);
    saveSlot.clear();
  }, [saveSlot, view]);

  // keys: U D L R F B turn clockwise, with Shift anticlockwise; Ctrl+Z or Backspace undo
  useEffect(() => {
    if (!isActive) return;
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'z') { event.preventDefault(); if (!event.repeat) undo(); return; }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (key === 'backspace') { event.preventDefault(); if (!event.repeat) undo(); return; }
      const face = KEY_TO_FACE[key];
      if (face && !event.repeat) { event.preventDefault(); turn({ name: face, turns: event.shiftKey ? 3 : 1 }); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isActive, turn, undo]);

  // the clock stops while the tab is hidden or the other mode is open; everything is saved when leaving
  useEffect(() => { if (!isActive) pauseClock(); }, [isActive, pauseClock]);
  useEffect(() => {
    const handleHide = () => { if (document.hidden) pauseClock(); };
    const handlePageHide = () => { pauseClock(); saveSlot.flush(); };
    document.addEventListener('visibilitychange', handleHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleHide);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [pauseClock, saveSlot]);
  useEffect(() => () => { setTimer(elapsedNow(), null); saveNow(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // test hook (only with ?rubiksTest in the URL)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('rubiksTest')) return;
    const testWindow = window as unknown as { __rubiksPlay?: unknown };
    testWindow.__rubiksPlay = {
      facelets: () => faceletsRef.current,
      shownFacelets: () => view.current?.facelets,
      isAnimating: () => view.current?.isAnimating ?? false,
      stickerPoint: (index: number) => view.current?.stickerScreenPoint(index),
      /** Put the cube one move from solved (as if scrambled), for the solved check. */
      setScrambledOneMoveAway: (moveText: string) => {
        const move = parseMove(moveText)!;
        faceletsRef.current = applyMove(SOLVED_FACELETS, invertMove(move));
        view.current?.setFacelets(faceletsRef.current);
        historyRef.current = []; setCanUndo(false);
        isScrambledRef.current = true; setIsScrambled(true); setCount(0); setTimer(0, null); setSolved(null);
      },
    };
    return () => { delete testWindow.__rubiksPlay; };
  }, [view]);

  return (
    <div className="rubiks-play" data-testid="rubiks-play" data-solved={solved !== null} data-scrambled={isScrambled}>
      <div className="rubiks-bar">
        <div className="rubiks-stat"><small>Moves</small><b data-testid="rubiks-moves">{moveCount}</b></div>
        <div className="rubiks-stat"><small>Time</small>
          <GameTimer baseMs={elapsedBase} startedAt={startedAt} testId="rubiks-time" />
        </div>
        <div className="rubiks-stat"><small>Best</small><b data-testid="rubiks-best">{bestTime === null ? '—' : formatSolveTime(bestTime)}</b></div>
      </div>
      <div className="rubiks-stage">
        <canvas ref={canvasRef} className="rubiks-canvas" data-testid="rubiks-canvas" aria-label="3D cube: drag a sticker to turn its layer, drag the background to look around" onContextMenu={event => event.preventDefault()} />
        {wasRestored && <span className="rubiks-chip" data-testid="rubiks-restored">💾 Your cube was saved — carry on</span>}
        {!isScrambled && !solved && moveCount === 0 && <span className="rubiks-chip rubiks-chip--hint" data-testid="rubiks-hint">Scramble, then solve it · drag a sticker to turn it</span>}
        {solved && (
          <div className="rubiks-solved" data-testid="rubiks-solved">
            <div className="rubiks-confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</div>
            <b>Solved! 🎉</b>
            <span data-testid="rubiks-solved-time">{formatSolveTime(solved.milliseconds)} · {solved.moves} moves</span>
            <span>{solved.isNewBest ? '🏆 New best time!' : bestTime !== null ? `Best ${formatSolveTime(bestTime)}` : ''}</span>
            <span className="rubiks-actions">
              <button type="button" className="rubiks-button rubiks-button--primary" onClick={scramble} data-testid="rubiks-again">Scramble again</button>
              <ShareGameButton gameId="rubiks-cube" gameName="Rubik’s Cube" testId="rubiks-share" />
            </span>
          </div>
        )}
      </div>
      <div className="rubiks-actions">
        <button type="button" className="rubiks-button rubiks-button--primary" onClick={scramble} disabled={isScrambling} data-testid="rubiks-scramble">Scramble</button>
        <button type="button" className="rubiks-button" onClick={undo} disabled={!canUndo || isScrambling} data-testid="rubiks-undo">↶ Undo</button>
        <button type="button" className="rubiks-button" onClick={reset} data-testid="rubiks-reset">Reset</button>
      </div>
      <div className="rubiks-moves" role="group" aria-label="Turn a face">
        {BUTTON_ROWS.flat().map(name => [1, 3].map(turns => {
          const move: Move = { name, turns: turns as 1 | 3 };
          const label = formatMove(move);
          return (
            <button key={label} type="button" className={`rubiks-move${name === 'M' || name === 'E' || name === 'S' ? ' rubiks-move--slice' : ''}`} disabled={isScrambling}
              onClick={() => turn(move)} data-testid={`rubiks-move-${name}${turns === 3 ? '-prime' : ''}`} title={label}>{label}</button>
          );
        }))}
      </div>
      <p className="rubiks-help">Keys: U D L R F B turn a face clockwise, Shift + key anticlockwise · Ctrl+Z or Backspace undo · M mute · Esc back to the hub.
        Drag a sticker to turn its layer; drag the background to look around. The clock starts with your first move after a scramble.</p>
    </div>
  );
}
