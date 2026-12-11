import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readStoredJson, saveStoredJson } from '../random';
import { MuteButton, useSharedMute } from '../sharedSound';
import { type ControlsGuide, ControlsPanel, ControlsToggle } from '../ControlsPanel';
import { ShareGameButton } from '../ShareGameButton';
import { drawFruit, FRUIT_LOOKS } from './art';
import { createRenderView, EffectField, Events, FruitMerge, JAR_WIDTH, loadFruitMergeEngine, Phase, RenderSlot, TIER_COUNT } from './engine';
import { createFruitMergeSaveSlot } from './save';
import { createFruitScene, type FruitScene } from './scene';
import { playLimited, playMerge, primeAudio, type SoundKind } from './sounds';
import '../shared.css';
import '../online/online.css';
import './fruitmerge.css';

const BEST_SCORE_STORAGE_KEY = 'kush-games-fruit-merge-best';
const GAME_ID = 'fruit-merge';
const GAME_NAME = 'Fruit Merge';
/** Canvas pixels per CSS pixel, at most (keeps the fill cost low on phones with very dense screens). */
const MAX_PIXEL_RATIO = 1.5;
/** How fast a held arrow key slides the aim, in jar units per second (the jar is 400 wide). */
const AIM_KEY_SPEED = 420;
/** Size of the "next fruit" preview, in CSS pixels. */
const PREVIEW_SIZE = 44;

export default function FruitMergeScreen() {
  const [memory, setMemory] = useState<WebAssembly.Memory | null>(null);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => { loadFruitMergeEngine().then(setMemory, () => setLoadError(true)); }, []);
  if (loadError) return <div className="game-shell"><p className="game-banner game-banner--lose">Couldn’t load the game engine. Please refresh.</p></div>;
  if (!memory) return <div className="game-shell" data-testid="fruit-loading"><p className="game-help">Loading…</p></div>;
  return <FruitMergeGame memory={memory} />;
}

const EVENT_SOUNDS: [number, SoundKind][] = [
  [Events.gameOver, 'gameOver'], [Events.watermelon, 'watermelon'], [Events.warning, 'warning'], [Events.drop, 'drop'], [Events.land, 'land'],
];

const randomSeed = () => (Math.random() * 0xffffffff) >>> 0;

function FruitMergeGame({ memory }: { memory: WebAssembly.Memory }) {
  const saveSlot = useMemo(() => createFruitMergeSaveSlot(), []);
  const gameRef = useRef<FruitMerge>(null as unknown as FruitMerge);
  const restoredRef = useRef<boolean | null>(null);
  if (!gameRef.current) {
    gameRef.current = new FruitMerge(randomSeed());
    const saved = saveSlot.load();
    restoredRef.current = saved !== null && gameRef.current.restore(Uint8Array.from(saved.bytes));
    if (saved && !restoredRef.current) saveSlot.clear();
  }
  const readRender = useMemo(() => createRenderView(memory, gameRef.current), [memory]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const scoreRef = useRef<HTMLElement>(null);
  const bestRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<FruitScene | null>(null);
  const [phase, setPhase] = useState<Phase>(Phase.Playing);
  // a jar restored after a refresh waits, paused, exactly where it was
  const [isPaused, setIsPaused] = useState(() => restoredRef.current === true);
  const isPausedRef = useRef(restoredRef.current === true);
  const [wasRestored, setWasRestored] = useState(() => restoredRef.current === true);
  const [showsPauseControls, setShowsPauseControls] = useState(false);
  const [hasDropped, setHasDropped] = useState(() => restoredRef.current === true);
  const [finalScore, setFinalScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => readStoredJson<number>(BEST_SCORE_STORAGE_KEY, 0));
  const bestScoreRef = useRef(bestScore);
  bestScoreRef.current = bestScore;
  const { isMuted, isMutedRef, toggleMute } = useSharedMute();
  /** arrow keys held right now: -1 left, +1 right */
  const aimKeysRef = useRef({ left: false, right: false });
  /** test-only frame log: work and frame times */
  const perfRef = useRef<{ workMilliseconds: Float64Array; frameMilliseconds: Float64Array; count: number } | null>(null);

  const recordBest = useCallback((score: number) => {
    setBestScore(previous => { if (score <= previous) return previous; saveStoredJson(BEST_SCORE_STORAGE_KEY, score); return score; });
  }, []);

  // Saves happen when play stops (pause, tab hidden, leaving), never every frame.
  const saveProgress = useCallback(() => {
    const game = gameRef.current;
    recordBest(game.score());
    if (game.phase() === Phase.Playing && (game.drops() > 0 || game.fruit_count() > 0)) saveSlot.save({ bytes: Array.from(game.save()) });
    else saveSlot.clear();
  }, [recordBest, saveSlot]);

  // Free the wasm game when the screen goes away (deferred, so React's development double-mount doesn't free it early).
  const isMountedRef = useRef(false);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      saveProgress();
      isMountedRef.current = false;
      window.setTimeout(() => { if (!isMountedRef.current) gameRef.current.free(); }, 0);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Test hook for e2e/fruit-merge.mjs (only with ?fruitTest in the URL).
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('fruitTest')) return;
    perfRef.current = { workMilliseconds: new Float64Array(2400), frameMilliseconds: new Float64Array(2400), count: 0 };
    const testWindow = window as unknown as { __fruitTest?: unknown };
    testWindow.__fruitTest = {
      game: gameRef.current, render: readRender, perf: perfRef.current,
      /** Redraw the current state now (also while paused), for pixel checks. */
      draw: () => sceneRef.current?.draw(readRender(), performance.now() / 1000),
    };
    return () => { delete testWindow.__fruitTest; };
  }, [readRender]);

  const pause = useCallback(() => {
    if (isPausedRef.current || gameRef.current.phase() !== Phase.Playing) return;
    isPausedRef.current = true;
    setIsPaused(true);
    saveProgress();
  }, [saveProgress]);
  const resume = useCallback(() => {
    primeAudio();
    isPausedRef.current = false;
    setIsPaused(false);
    setShowsPauseControls(false);
    setWasRestored(false);
  }, []);
  const togglePause = useCallback(() => { if (isPausedRef.current) resume(); else pause(); }, [pause, resume]);
  const newGame = useCallback(() => {
    primeAudio();
    recordBest(gameRef.current.score());
    gameRef.current.restart(randomSeed());
    saveSlot.clear();
    setWasRestored(false);
    if (isPausedRef.current) { isPausedRef.current = false; setIsPaused(false); setShowsPauseControls(false); }
  }, [recordBest, saveSlot]);

  /** Aim at a point on the stage (CSS pixels from its left edge). */
  const aimAt = useCallback((cssX: number) => {
    const scene = sceneRef.current;
    if (!scene || isPausedRef.current) return;
    gameRef.current.set_aim(Math.max(-50, Math.min(JAR_WIDTH + 50, scene.jarXAt(cssX))));
  }, []);
  const dropFruit = useCallback(() => {
    if (isPausedRef.current) return;
    if (gameRef.current.drop_fruit()) setHasDropped(true);
  }, []);

  // ---------- The loop: advance the wasm world, draw from its memory ----------
  useEffect(() => {
    const canvas = canvasRef.current!;
    const stage = stageRef.current!;
    const scene = createFruitScene(canvas);
    sceneRef.current = scene;
    const resize = () => {
      const box = stage.getBoundingClientRect();
      if (box.width < 10 || box.height < 10) return;
      scene.resize(box.width, box.height, Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);

    const preview = previewRef.current!;
    const previewPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    preview.width = preview.height = Math.round(PREVIEW_SIZE * previewPixelRatio);
    const previewContext = preview.getContext('2d')!;
    let shownNextTier = -1;
    let shownScore = -1;
    let shownBest = -1;
    let lastPhase: number = Phase.Playing;
    let previousTime = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const elapsedSeconds = Math.min(0.05, Math.max(0, (now - previousTime) / 1000));
      previousTime = now;
      const workStart = perfRef.current ? performance.now() : 0;
      const game = gameRef.current;
      if (!isPausedRef.current) {
        const keys = aimKeysRef.current;
        const direction = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
        if (direction !== 0) game.set_aim(game.aim() + direction * AIM_KEY_SPEED * elapsedSeconds);
        const fired = game.advance(elapsedSeconds);
        if (fired !== 0) {
          const render = readRender();
          if (fired & Events.merge) {
            const effectCount = render[RenderSlot.effectCount];
            let biggestTier = 0;
            for (let index = 0; index < effectCount; index++) {
              const base = RenderSlot.effects + index * RenderSlot.effectStride;
              const newTier = Math.min(render[base + EffectField.tier] + 1, TIER_COUNT - 1);
              biggestTier = Math.max(biggestTier, newTier);
              scene.addMerge(render[base + EffectField.x], render[base + EffectField.y], newTier, render[base + EffectField.points]);
            }
            playMerge(biggestTier, isMutedRef.current);
          }
          for (const [bit, sound] of EVENT_SOUNDS) if (fired & bit) playLimited(sound, isMutedRef.current);
        }
        scene.update(elapsedSeconds);
      }
      const render = readRender();
      scene.draw(render, now / 1000);

      const score = render[RenderSlot.score];
      if (score !== shownScore && scoreRef.current) { shownScore = score; scoreRef.current.textContent = String(score); }
      // the best score climbs with the score as soon as this game beats it (it is saved when play stops)
      const best = Math.max(bestScoreRef.current, score);
      if (best !== shownBest && bestRef.current) { shownBest = best; bestRef.current.textContent = String(best); }
      const nextTier = render[RenderSlot.nextTier];
      if (nextTier !== shownNextTier) {
        shownNextTier = nextTier;
        previewContext.setTransform(1, 0, 0, 1, 0, 0);
        previewContext.clearRect(0, 0, preview.width, preview.height);
        previewContext.translate(preview.width / 2, preview.height / 2 + preview.height * 0.06);
        // bigger tiers look bigger here too, so the size of what comes next reads at a glance
        drawFruit(previewContext, nextTier, preview.width * (0.2 + nextTier * 0.035));
        preview.title = `Next: ${FRUIT_LOOKS[nextTier]?.name ?? ''}`;
        preview.setAttribute('aria-label', preview.title);
      }
      const currentPhase = render[RenderSlot.phase];
      if (currentPhase !== lastPhase) {
        lastPhase = currentPhase;
        setPhase(currentPhase as Phase);
        if (currentPhase === Phase.GameOver) { setFinalScore(score); recordBest(score); saveSlot.clear(); }
      }

      const perf = perfRef.current;
      if (perf) {
        const slot = perf.count % perf.workMilliseconds.length;
        perf.workMilliseconds[slot] = performance.now() - workStart;
        perf.frameMilliseconds[slot] = elapsedSeconds * 1000;
        perf.count++;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); resizeObserver.disconnect(); };
  }, [isMutedRef, readRender, recordBest, saveSlot]);

  // Pause when the tab is hidden or the window loses focus; save right away.
  useEffect(() => {
    const handleHide = () => { if (document.hidden) pause(); };
    const handleBlur = () => { aimKeysRef.current.left = aimKeysRef.current.right = false; pause(); };
    const handlePageHide = () => saveProgress();
    document.addEventListener('visibilitychange', handleHide);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('pagehide', handlePageHide);
    return () => { document.removeEventListener('visibilitychange', handleHide); window.removeEventListener('blur', handleBlur); window.removeEventListener('pagehide', handlePageHide); };
  }, [pause, saveProgress]);

  useEffect(() => {
    const prime = () => primeAudio();
    window.addEventListener('pointerdown', prime, { once: true, capture: true, passive: true });
    window.addEventListener('keydown', prime, { once: true, capture: true });
    return () => { window.removeEventListener('pointerdown', prime, { capture: true }); window.removeEventListener('keydown', prime, { capture: true }); };
  }, []);

  // ---------- Keys ----------
  useEffect(() => {
    const setAimKey = (key: string, isDown: boolean) => {
      if (key === 'arrowleft' || key === 'a') { aimKeysRef.current.left = isDown; return true; }
      if (key === 'arrowright' || key === 'd') { aimKeysRef.current.right = isDown; return true; }
      return false;
    };
    const handleDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const key = event.key.toLowerCase();
      if (setAimKey(key, true)) { event.preventDefault(); return; }
      if (key === ' ' || key === 'arrowdown' || key === 's') {
        event.preventDefault();
        if (!event.repeat) dropFruit();
      } else if (key === 'p') {
        if (!event.repeat) togglePause();
      } else if (key === 'm') {
        if (!event.repeat) toggleMute();
      } else if (key === 'enter') {
        if (event.repeat) return;
        if (isPausedRef.current) { event.preventDefault(); resume(); }
        else if (gameRef.current.phase() === Phase.GameOver) { event.preventDefault(); newGame(); }
      }
    };
    const handleUp = (event: KeyboardEvent) => { setAimKey(event.key.toLowerCase(), false); };
    window.addEventListener('keydown', handleDown);
    window.addEventListener('keyup', handleUp);
    return () => { window.removeEventListener('keydown', handleDown); window.removeEventListener('keyup', handleUp); };
  }, [dropFruit, newGame, resume, togglePause, toggleMute]);

  // ---------- Mouse and touch: move to aim, press and release to drop ----------
  const pressedPointerRef = useRef<number | null>(null);
  const stageX = (event: React.PointerEvent) => event.clientX - stageRef.current!.getBoundingClientRect().left;
  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || isPausedRef.current || gameRef.current.phase() !== Phase.Playing) return;
    pressedPointerRef.current = event.pointerId;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    aimAt(stageX(event));
  };
  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    // a mouse aims just by hovering; a finger aims while it is down
    if (event.pointerType === 'mouse' || pressedPointerRef.current === event.pointerId) aimAt(stageX(event));
  };
  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (pressedPointerRef.current !== event.pointerId) return;
    pressedPointerRef.current = null;
    aimAt(stageX(event));
    dropFruit();
  };
  const handlePointerCancel = () => { pressedPointerRef.current = null; };

  const game = gameRef.current;
  const isNewBest = phase === Phase.GameOver && finalScore > 0 && finalScore >= bestScore;
  return (
    <div className="game-shell fruit-merge" data-testid="fruit-merge" data-phase={phase} data-paused={isPaused}>
      <div className="fruit-merge__bar">
        <div className="fruit-merge__score">
          <small>Score</small>
          <b ref={scoreRef} data-testid="fruit-score">0</b>
        </div>
        <div className="fruit-merge__next">
          <small>Next</small>
          <canvas ref={previewRef} className="fruit-merge__preview" data-testid="fruit-next" style={{ width: PREVIEW_SIZE, height: PREVIEW_SIZE }} role="img" />
        </div>
        <div className="fruit-merge__best">
          <small>Best</small>
          <b ref={bestRef} data-testid="fruit-best">{bestScore}</b>
        </div>
        <div className="fruit-merge__buttons">
          <button type="button" className="game-button" onClick={togglePause} disabled={phase !== Phase.Playing} data-testid="fruit-pause">{isPaused ? 'Resume' : 'Pause'}</button>
          <button type="button" className="game-button" onClick={newGame} data-testid="fruit-restart">Restart</button>
          <MuteButton isMuted={isMuted} onToggle={toggleMute} />
        </div>
      </div>
      <div className="fruit-merge__stage" ref={stageRef}>
        <canvas ref={canvasRef} className="fruit-merge__canvas" data-testid="fruit-canvas" aria-label="Fruit Merge: a jar of fruit"
          onContextMenu={event => event.preventDefault()}
          onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerCancel} />
        {!hasDropped && phase === Phase.Playing && !isPaused && (
          <span className="fruit-merge__hint" data-testid="fruit-hint">Move to aim · click or lift your finger to drop</span>
        )}
        {(isPaused || phase === Phase.GameOver) && (
          <div className="fruit-merge__overlay" data-testid="fruit-overlay" onClick={isPaused ? resume : undefined} role="presentation">
            {isPaused ? <>
                <b>Paused</b>
                {wasRestored && <span className="fruit-merge__restored" data-testid="fruit-restored">💾 Your jar was saved: {game.score()} points</span>}
                <span>Tap or press P to carry on</span>
                <ControlsToggle isOpen={showsPauseControls} onToggle={() => setShowsPauseControls(open => !open)} testId="fruit-controls-toggle" />
                {showsPauseControls && <ControlsPanel guide={CONTROLS_GUIDE} stopsClicks testId="fruit-pause-controls" />}
              </>
              : <>
                <b className="fruit-merge__gameover">Jar full!</b>
                <span data-testid="fruit-final-score">Score {finalScore} · {game.merges()} merges</span>
                <span>{isNewBest ? '🏆 New best score!' : `Best score ${bestScore}`}</span>
                <span className="fruit-merge__end-actions">
                  <button type="button" className="game-button game-button--primary" onClick={newGame} data-testid="fruit-play-again">Play again</button>
                  <ShareGameButton gameId={GAME_ID} gameName={GAME_NAME} testId="fruit-share" />
                </span>
              </>}
          </div>
        )}
      </div>
      <p className="game-help">Move the mouse or ←/→ (A/D) to aim · click, Space or ↓ to drop · P pause · M mute · Enter play again · Esc back to the hub.
        On phones, drag to aim and lift your finger to drop. Two of the same fruit merge into the next one — cherry up to watermelon.
        The game ends when fruit stays above the dashed line for 2 seconds.</p>
    </div>
  );
}

const CONTROLS_GUIDE: ControlsGuide = {
  keyRows: [
    { keys: ['←', '→'], label: 'Aim (or A / D, or the mouse)' },
    { keys: ['Space', '/', '↓'], label: 'Drop (or click)' },
    { keys: ['P'], label: 'Pause' },
    { keys: ['M'], label: 'Mute' },
    { keys: ['Enter'], label: 'Play again' },
    { keys: ['Esc'], label: 'Back to the hub' },
  ],
  touch: { leftControl: 'drag', leftLabel: 'Drag to aim', buttons: [], where: 'lift your finger to drop' },
  touchTips: ['Two of the same fruit merge', 'Keep fruit below the dashed line'],
};
