import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readStoredJson, saveStoredJson } from '../random';
import { MuteButton, useSharedMute } from '../sharedSound';
import { ShareGameButton } from '../ShareGameButton';
import { loadMapTapEngine, MapTap, Layer } from './engine';
import { loadIndiaMap, loadWorldMap, loadWorldNature } from './mapData';
import { buildTabModel, CATEGORIES, categoryMask, insidePoint, MIXED, PHYSICAL_CATEGORIES, type PromptView, ROUND_LENGTH, TABS, type TabId, type TabModel, TOLERANCES } from './prompts';
import { createMapRenderer, type MapRenderer, type Reveal } from './renderer';
import { BEST_SCORES_STORAGE_KEY, bestScoreKey, createMapTapSaveSlot, parseBestScores } from './save';
import { playMapSound, primeAudio } from './sounds';
import { clampView, ensureVisible, fitView, panBy, toMap, toScreen, type ViewLimits, type Viewport, viewOfBox, zoomAt } from './viewport';
import { ALL_REGIONS, REGION_CHOICES } from './worldPlaces';
import '../shared.css';
import '../online/online.css';
import './maptap.css';

const GAME_ID = 'map-tap';
const GAME_NAME = 'Map Tap';
const SETTINGS_STORAGE_KEY = 'kush-games-map-tap-settings';
const MAX_PIXEL_RATIO = 2;
const MAX_ZOOM: Record<TabId, number> = { world: 48, nature: 40, india: 24 };
/** A press that moves less than this (CSS px) and lifts within TAP_MILLISECONDS is a tap, not a pan. */
const TAP_SLOP_PX = 9;
const TAP_MILLISECONDS = 650;
/** How long the answer stays up before the next prompt (the Next button skips ahead). */
const REVEAL_MILLISECONDS = { correct: 1500, miss: 3400 } as const;
const isCoarsePointer = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

interface Settings { tab: TabId; category: string; region: string; hard: boolean }
const DEFAULT_SETTINGS: Settings = { tab: 'world', category: MIXED, region: 'world', hard: false };
function readSettings(): Settings {
  const stored = readStoredJson<Partial<Settings>>(SETTINGS_STORAGE_KEY, {});
  const tab = TABS.some(entry => entry.id === stored.tab) ? stored.tab! : DEFAULT_SETTINGS.tab;
  const category = stored.category === MIXED || CATEGORIES[tab].some(entry => entry.id === stored.category) ? stored.category! : MIXED;
  const region = REGION_CHOICES.some(entry => entry.id === stored.region) ? stored.region! : 'world';
  return { tab, category, region, hard: stored.hard === true };
}

interface LoadedTab { engine: MapTap; model: TabModel }
const tabLoads = new Map<TabId, Promise<LoadedTab>>();
function loadTab(tab: TabId): Promise<LoadedTab> {
  let load = tabLoads.get(tab);
  if (!load) {
    load = loadMapTapEngine().then(async () => {
      const sources = tab === 'india' ? { india: await loadIndiaMap() }
        : tab === 'nature' ? { world: await loadWorldMap(), nature: await loadWorldNature() }
        : { world: await loadWorldMap() };
      const engine = new MapTap(tab === 'india');
      return { engine, model: buildTabModel(tab, sources, engine) };
    });
    load.catch(() => tabLoads.delete(tab));
    tabLoads.set(tab, load);
  }
  return load;
}

type Phase = 'setup' | 'question' | 'reveal' | 'summary';
interface Feedback { correct: boolean; points: number; distanceKm: number; toleranceKm: number; tappedName: string | null; prompt: PromptView }

const regionMaskOf = (tab: TabId, region: string) => (tab === 'world' ? REGION_CHOICES.find(entry => entry.id === region)?.mask ?? ALL_REGIONS : 1);
const formatKm = (km: number) => (km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km).toLocaleString('en-IN')} km`);
const randomSeed = () => ((Math.random() * 0xffffffff) >>> 0) || 1;

export default function MapTapScreen() {
  const saveSlot = useMemo(() => createMapTapSaveSlot(), []);
  const [settings, setSettings] = useState<Settings>(() => { const saved = saveSlot.load(); return saved ? { tab: saved.tab, category: saved.category, region: saved.region, hard: saved.hard } : readSettings(); });
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [loaded, setLoaded] = useState<LoadedTab | null>(null);
  const loadedRef = useRef<LoadedTab | null>(null);
  loadedRef.current = loaded;
  const [loadError, setLoadError] = useState(false);
  const [phase, setPhase] = useState<Phase>('setup');
  const phaseRef = useRef<Phase>('setup');
  phaseRef.current = phase;
  const [isPaused, setIsPaused] = useState(false);
  const isPausedRef = useRef(false);
  isPausedRef.current = isPaused;
  const [wasRestored, setWasRestored] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [roundInfo, setRoundInfo] = useState({ answered: 0, length: 0, score: 0, streak: 0 });
  const [bestScores, setBestScores] = useState<Record<string, number>>(() => parseBestScores(readStoredJson(BEST_SCORES_STORAGE_KEY, {})));
  const [isNewBest, setIsNewBest] = useState(false);
  const { isMuted, isMutedRef, toggleMute } = useSharedMute();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<MapRenderer | null>(null);
  const viewRef = useRef<Viewport>({ scale: 1, left: 0, top: 0 });
  const sizeRef = useRef({ width: 0, height: 0, pixelRatio: 1 });
  const revealRef = useRef<Reveal | null>(null);
  const revealStartedRef = useRef(0);
  const frameRef = useRef(0);
  /** time spent on the current prompt: seconds banked before the last pause + when the clock last started */
  const clockRef = useRef({ banked: 0, since: 0 });
  const advanceTimerRef = useRef(0);
  const restoreCheckedRef = useRef(false);

  // ---------- Loading a tab (and bringing back a saved round once) ----------
  useEffect(() => {
    let cancelled = false;
    setLoaded(null);
    loadTab(settings.tab).then(tab => {
      if (cancelled) return;
      setLoaded(tab);
      if (!restoreCheckedRef.current) {
        restoreCheckedRef.current = true;
        const saved = saveSlot.load();
        if (saved && saved.tab === settings.tab && saved.promptCount === tab.engine.prompt_count() && tab.engine.restore(Uint8Array.from(saved.bytes)) && !tab.engine.is_finished()) {
          setRoundInfo({ answered: tab.engine.answered(), length: tab.engine.round_length(), score: tab.engine.score(), streak: tab.engine.streak() });
          clockRef.current = { banked: 0, since: performance.now() };
          setWasRestored(true);
          setIsPaused(true);
          setPhase('question');
        } else if (saved) saveSlot.clear();
      }
    }, () => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [settings.tab, saveSlot]);

  const limits = useCallback((): ViewLimits | null => {
    const tab = loadedRef.current;
    if (!tab) return null;
    return { mapWidth: tab.model.width, mapHeight: tab.model.height, viewWidth: sizeRef.current.width, viewHeight: sizeRef.current.height, maxZoom: MAX_ZOOM[tab.model.tab] };
  }, []);

  const currentPrompt = useCallback((): PromptView | null => {
    const tab = loadedRef.current;
    if (!tab) return null;
    const index = phaseRef.current === 'reveal' ? tab.engine.round_prompt(tab.engine.answered() - 1) : tab.engine.current();
    return index >= 0 ? tab.model.prompts[index] : null;
  }, []);

  // ---------- Drawing ----------
  const draw = useCallback(() => {
    const tab = loadedRef.current, renderer = rendererRef.current;
    if (!tab || !renderer || sizeRef.current.width < 10) return;
    const view = viewRef.current;
    const markerRadiusUnits = TOLERANCES[tab.model.tab].markerPx / view.scale;
    const activeMarkers: number[] = [];
    for (let shape = 0; shape < tab.model.landCount; shape++) if (tab.model.shapes[shape].marker && tab.engine.marker_active(shape, markerRadiusUnits)) activeMarkers.push(shape);
    const prompt = currentPrompt();
    const physical = tab.model.tab === 'nature' || (prompt ? PHYSICAL_CATEGORIES[tab.model.tab].includes(prompt.categoryId) : PHYSICAL_CATEGORIES[tab.model.tab].includes(settingsRef.current.category));
    const reveal = revealRef.current ? { ...revealRef.current, age: (performance.now() - revealStartedRef.current) / 1000 } : null;
    renderer.draw({ view, style: physical ? 'physical' : 'political', cssWidth: sizeRef.current.width, cssHeight: sizeRef.current.height, pixelRatio: sizeRef.current.pixelRatio,
      activeMarkers, markerRadiusPx: TOLERANCES[tab.model.tab].markerPx, reveal });
  }, [currentPrompt]);

  const requestDraw = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      draw();
      // the answer gently pulses for a few seconds
      if (revealRef.current && performance.now() - revealStartedRef.current < 2600) requestDraw();
    });
  }, [draw]);

  const setView = useCallback((view: Viewport) => { viewRef.current = view; requestDraw(); }, [requestDraw]);

  /** The starting view for the current settings: the chosen region on the world map, else the whole map. */
  const homeView = useCallback(() => {
    const tab = loadedRef.current, bounds = limits();
    if (!tab || !bounds) return;
    const regionMask = regionMaskOf(tab.model.tab, settingsRef.current.region);
    const regionBox = tab.model.tab === 'world' && regionMask !== ALL_REGIONS ? tab.model.regionBounds.get(regionMask) : undefined;
    setView(regionBox ? viewOfBox(regionBox, bounds, 0.18) : fitView(bounds));
  }, [limits, setView]);

  useEffect(() => {
    const canvas = canvasRef.current!, stage = stageRef.current!;
    const renderer = createMapRenderer(canvas);
    rendererRef.current = renderer;
    if (loadedRef.current) renderer.setModel(loadedRef.current.model);
    const resize = () => {
      const box = stage.getBoundingClientRect();
      if (box.width < 10 || box.height < 10) return;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      const hadSize = sizeRef.current.width > 0;
      sizeRef.current = { width: box.width, height: box.height, pixelRatio };
      renderer.resize(box.width, box.height, pixelRatio);
      const bounds = limits();
      if (bounds) viewRef.current = hadSize ? clampView(viewRef.current, bounds) : fitView(bounds);
      draw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    return () => { observer.disconnect(); cancelAnimationFrame(frameRef.current); frameRef.current = 0; };
  }, [draw, limits]);

  useEffect(() => {
    if (!loaded) return;
    rendererRef.current?.setModel(loaded.model);
    homeView();
  }, [loaded, homeView]);

  // ---------- Round flow ----------
  const recordBest = useCallback((score: number) => {
    const { tab, category, region, hard } = settingsRef.current;
    const key = bestScoreKey(tab, category, region, hard);
    let improved = false;
    setBestScores(previous => {
      if (score <= (previous[key] ?? 0)) return previous;
      improved = true;
      const next = { ...previous, [key]: score };
      saveStoredJson(BEST_SCORES_STORAGE_KEY, next);
      return next;
    });
    return improved;
  }, []);

  const saveProgress = useCallback(() => {
    const tab = loadedRef.current;
    if (!tab) return;
    const { engine } = tab;
    if ((phaseRef.current === 'question' || phaseRef.current === 'reveal') && engine.round_length() > 0 && !engine.is_finished()) {
      const { tab: tabId, category, region, hard } = settingsRef.current;
      saveSlot.save({ tab: tabId, category, region, hard, promptCount: engine.prompt_count(), bytes: Array.from(engine.save()) });
    } else saveSlot.clear();
  }, [saveSlot]);

  const syncRound = useCallback(() => {
    const engine = loadedRef.current?.engine;
    if (engine) setRoundInfo({ answered: engine.answered(), length: engine.round_length(), score: engine.score(), streak: engine.streak() });
  }, []);

  const startRound = useCallback(() => {
    const tab = loadedRef.current;
    if (!tab) return;
    primeAudio();
    window.clearTimeout(advanceTimerRef.current);
    const { category, region, hard } = settingsRef.current;
    const length = tab.engine.start(randomSeed(), regionMaskOf(tab.model.tab, region), categoryMask(tab.model.tab, category), hard, ROUND_LENGTH);
    if (length === 0) return;
    saveStoredJson(SETTINGS_STORAGE_KEY, settingsRef.current);
    revealRef.current = null;
    setFeedback(null);
    setWasRestored(false);
    setIsPaused(false);
    setIsNewBest(false);
    clockRef.current = { banked: 0, since: performance.now() };
    setPhase('question');
    phaseRef.current = 'question';
    syncRound();
    homeView();
    saveProgress();
  }, [homeView, saveProgress, syncRound]);

  const nextPrompt = useCallback(() => {
    const tab = loadedRef.current;
    if (!tab || phaseRef.current !== 'reveal') return;
    window.clearTimeout(advanceTimerRef.current);
    revealRef.current = null;
    setFeedback(null);
    if (tab.engine.is_finished()) {
      setIsNewBest(recordBest(tab.engine.score()) && tab.engine.score() > 0);
      setPhase('summary');
      phaseRef.current = 'summary';
      saveSlot.clear();
      playMapSound('roundEnd', isMutedRef.current);
    } else {
      setPhase('question');
      phaseRef.current = 'question';
      clockRef.current = { banked: 0, since: performance.now() };
    }
    requestDraw();
  }, [isMutedRef, recordBest, requestDraw, saveSlot]);

  const answerAt = useCallback((mapX: number, mapY: number) => {
    const tab = loadedRef.current;
    if (!tab || phaseRef.current !== 'question' || isPausedRef.current) return;
    const prompt = currentPrompt();
    if (!prompt) return;
    const seconds = clockRef.current.banked + (performance.now() - clockRef.current.since) / 1000;
    const unitsPerPx = 1 / viewRef.current.scale;
    const points = tab.engine.answer(mapX, mapY, seconds, unitsPerPx);
    if (points < 0) return;
    const slot = tab.engine.answered() - 1;
    const correct = tab.engine.answer_correct(slot);
    const distanceKm = tab.engine.answer_distance_km(slot);
    const toleranceKm = tab.engine.answer_tolerance_km(slot);
    const tapped = tab.engine.answer_tapped(slot);
    const tappedName = tapped >= 0 ? tab.model.shapes[tapped].name : null;
    // the reveal: the answer in green (and what was tapped in soft red when it was a different place)
    const targetPoint = prompt.point;
    const kmPerUnit = (() => { const [a, b] = tab.engine.unproject(mapX, mapY); const [c, d] = tab.engine.unproject(mapX + 100, mapY); return MapTap.haversine_km(a, b, c, d) / 100; })();
    const targetInfo = tab.model.shapes[prompt.shape];
    const riverMiddle = targetInfo?.lines ? targetInfo.lines[Math.floor(targetInfo.lines.length / 2)] : undefined;
    const anchor: [number, number] = targetPoint ?? targetInfo?.label ?? targetInfo?.marker
      ?? (riverMiddle ? [riverMiddle[0], riverMiddle[1]] : insidePoint(tab.engine, tab.model, prompt.shape));
    revealRef.current = {
      targetShape: prompt.shape, targetPoint, labelAnchor: anchor, toleranceUnits: prompt.kind === 'point' && kmPerUnit > 0 ? toleranceKm / kmPerUnit : undefined,
      wrongShape: !correct && prompt.kind === 'land' && tapped !== prompt.shape ? tapped : -1, tap: [mapX, mapY], correct,
      targetLabel: prompt.kind === 'land' && prompt.point ? `${prompt.title} · ${tab.model.shapes[prompt.shape].name}` : prompt.title,
      tapLabel: !correct && prompt.kind === 'land' ? (tappedName ? `You tapped ${tappedName}` : 'Sea') : undefined, age: 0,
    };
    revealStartedRef.current = performance.now();
    const bounds = limits();
    if (bounds) viewRef.current = ensureVisible(viewRef.current, anchor[0], anchor[1], bounds);
    setFeedback({ correct, points, distanceKm, toleranceKm, tappedName, prompt });
    setPhase('reveal');
    phaseRef.current = 'reveal';
    syncRound();
    saveProgress();
    playMapSound(correct ? (tab.engine.streak() >= 3 ? 'streak' : 'correct') : points > 0 ? 'close' : 'wrong', isMutedRef.current);
    window.clearTimeout(advanceTimerRef.current);
    advanceTimerRef.current = window.setTimeout(nextPrompt, correct ? REVEAL_MILLISECONDS.correct : REVEAL_MILLISECONDS.miss);
    requestDraw();
  }, [currentPrompt, isMutedRef, limits, nextPrompt, requestDraw, saveProgress, syncRound]);

  useEffect(() => () => window.clearTimeout(advanceTimerRef.current), []);

  // ---------- Pause ----------
  const pause = useCallback(() => {
    if (isPausedRef.current || (phaseRef.current !== 'question' && phaseRef.current !== 'reveal')) return;
    if (phaseRef.current === 'question') clockRef.current = { banked: clockRef.current.banked + (performance.now() - clockRef.current.since) / 1000, since: 0 };
    if (phaseRef.current === 'reveal') window.clearTimeout(advanceTimerRef.current);
    isPausedRef.current = true;
    setIsPaused(true);
    saveProgress();
  }, [saveProgress]);
  const resume = useCallback(() => {
    if (!isPausedRef.current) return;
    primeAudio();
    clockRef.current = { banked: clockRef.current.banked, since: performance.now() };
    isPausedRef.current = false;
    setIsPaused(false);
    setWasRestored(false);
    if (phaseRef.current === 'reveal') advanceTimerRef.current = window.setTimeout(nextPrompt, 1200);
  }, [nextPrompt]);
  const togglePause = useCallback(() => { if (isPausedRef.current) resume(); else pause(); }, [pause, resume]);

  useEffect(() => {
    const handleHide = () => { if (document.hidden) pause(); };
    const handlePageHide = () => saveProgress();
    document.addEventListener('visibilitychange', handleHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => { document.removeEventListener('visibilitychange', handleHide); window.removeEventListener('pagehide', handlePageHide); saveProgress(); };
  }, [pause, saveProgress]);

  const backToSetup = useCallback(() => {
    window.clearTimeout(advanceTimerRef.current);
    revealRef.current = null;
    setFeedback(null);
    setIsPaused(false);
    setWasRestored(false);
    setPhase('setup');
    phaseRef.current = 'setup';
    saveSlot.clear();
    requestDraw();
  }, [requestDraw, saveSlot]);

  // ---------- Zoom and pan ----------
  const zoomBy = useCallback((factor: number, screenX?: number, screenY?: number) => {
    const bounds = limits();
    if (!bounds) return;
    setView(zoomAt(viewRef.current, factor, screenX ?? bounds.viewWidth / 2, screenY ?? bounds.viewHeight / 2, bounds));
  }, [limits, setView]);
  const pan = useCallback((dx: number, dy: number) => { const bounds = limits(); if (bounds) setView(panBy(viewRef.current, dx, dy, bounds)); }, [limits, setView]);

  const pointersRef = useRef(new Map<number, { x: number; y: number; startX: number; startY: number; startedAt: number }>());
  const gestureRef = useRef({ moved: false, pinched: false, pinchDistance: 0, pinchMidX: 0, pinchMidY: 0 });
  const stagePoint = (event: { clientX: number; clientY: number }) => { const box = stageRef.current!.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    primeAudio();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const { x, y } = stagePoint(event);
    const pointers = pointersRef.current;
    if (pointers.size === 0) gestureRef.current = { moved: false, pinched: false, pinchDistance: 0, pinchMidX: 0, pinchMidY: 0 };
    pointers.set(event.pointerId, { x, y, startX: x, startY: y, startedAt: performance.now() });
    if (pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      gestureRef.current = { ...gestureRef.current, pinched: true, pinchDistance: Math.hypot(first.x - second.x, first.y - second.y), pinchMidX: (first.x + second.x) / 2, pinchMidY: (first.y + second.y) / 2 };
    }
  };
  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const pointers = pointersRef.current;
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    const { x, y } = stagePoint(event);
    const dx = x - pointer.x, dy = y - pointer.y;
    pointer.x = x; pointer.y = y;
    const gesture = gestureRef.current;
    if (pointers.size >= 2) {
      const [first, second] = [...pointers.values()];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      const midX = (first.x + second.x) / 2, midY = (first.y + second.y) / 2;
      const bounds = limits();
      if (bounds && gesture.pinchDistance > 0) {
        let view = zoomAt(viewRef.current, distance / gesture.pinchDistance, midX, midY, bounds);
        view = panBy(view, midX - gesture.pinchMidX, midY - gesture.pinchMidY, bounds);
        setView(view);
      }
      gesture.pinchDistance = distance; gesture.pinchMidX = midX; gesture.pinchMidY = midY;
      return;
    }
    if (!gesture.moved && Math.hypot(x - pointer.startX, y - pointer.startY) > TAP_SLOP_PX) gesture.moved = true;
    if (gesture.moved) pan(dx, dy);
  };
  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const pointers = pointersRef.current;
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    pointers.delete(event.pointerId);
    const gesture = gestureRef.current;
    if (pointers.size === 0 && !gesture.moved && !gesture.pinched && performance.now() - pointer.startedAt < TAP_MILLISECONDS) {
      if (isPausedRef.current) { resume(); return; }
      if (phaseRef.current === 'reveal') { nextPrompt(); return; }
      const [mapX, mapY] = toMap(viewRef.current, pointer.startX, pointer.startY);
      playMapSound('tap', isMutedRef.current);
      answerAt(mapX, mapY);
    }
    if (pointers.size === 1) {
      // after a pinch, the remaining finger pans from where it is now
      const [remaining] = [...pointers.values()];
      remaining.startX = remaining.x; remaining.startY = remaining.y;
    }
  };
  const handlePointerCancel = (event: React.PointerEvent<HTMLCanvasElement>) => { pointersRef.current.delete(event.pointerId); };
  useEffect(() => {
    const stage = stageRef.current!;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { x, y } = stagePoint(event);
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      zoomBy(Math.exp(-delta * 0.0016), x, y);
    };
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [zoomBy]);

  // ---------- Keys ----------
  useEffect(() => {
    const handleDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      const key = event.key.toLowerCase();
      const step = 80;
      if (key === '+' || key === '=') { event.preventDefault(); zoomBy(1.5); }
      else if (key === '-' || key === '_') { event.preventDefault(); zoomBy(1 / 1.5); }
      else if (key === '0') homeView();
      else if (key === 'arrowleft') { event.preventDefault(); pan(step, 0); }
      else if (key === 'arrowright') { event.preventDefault(); pan(-step, 0); }
      else if (key === 'arrowup') { event.preventDefault(); pan(0, step); }
      else if (key === 'arrowdown') { event.preventDefault(); pan(0, -step); }
      else if (key === 'p' && !event.repeat) togglePause();
      else if (key === 'm' && !event.repeat) toggleMute();
      else if ((key === 'enter' || key === 'n' || key === ' ') && !event.repeat) {
        if (target?.tagName === 'BUTTON' && key !== 'n') return;
        if (isPausedRef.current) { event.preventDefault(); resume(); }
        else if (phaseRef.current === 'reveal') { event.preventDefault(); nextPrompt(); }
        else if (phaseRef.current === 'setup' || phaseRef.current === 'summary') { event.preventDefault(); startRound(); }
      }
    };
    window.addEventListener('keydown', handleDown);
    return () => window.removeEventListener('keydown', handleDown);
  }, [homeView, nextPrompt, pan, resume, startRound, toggleMute, togglePause, zoomBy]);

  // ---------- Test hook for e2e/map-tap.mjs (only with ?mapTapTest in the URL) ----------
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('mapTapTest')) return;
    const testWindow = window as unknown as { __mapTapTest?: unknown };
    testWindow.__mapTapTest = {
      phase: () => phaseRef.current,
      ready: () => loadedRef.current !== null && loadedRef.current.model.tab === settingsRef.current.tab,
      prompt: () => { const prompt = currentPrompt(); return prompt && { title: prompt.title, subtitle: prompt.subtitle, kind: prompt.kind, categoryId: prompt.categoryId, answer: prompt.answer }; },
      score: () => loadedRef.current?.engine.score() ?? 0,
      /** Where on screen (client px) to tap for the right answer, after making sure it is in view and big enough. */
      answerClientPoint: () => {
        const tab = loadedRef.current, prompt = currentPrompt(), bounds = limits();
        if (!tab || !prompt || !bounds) return null;
        let point: [number, number];
        if (prompt.kind === 'point') point = prompt.point!;
        else if (prompt.kind === 'land' && tab.model.shapes[prompt.shape].marker && tab.engine.marker_active(prompt.shape, TOLERANCES[tab.model.tab].markerPx / viewRef.current.scale)) point = tab.model.shapes[prompt.shape].marker!;
        else point = insidePoint(tab.engine, tab.model, prompt.shape);
        viewRef.current = ensureVisible(viewRef.current, point[0], point[1], bounds, 40);
        // like a player would: zoom in while a small neighbour's dot covers the spot
        const tolerance = TOLERANCES[tab.model.tab];
        for (let attempt = 0; prompt.kind === 'land' && attempt < 8; attempt++) {
          const unitsPerPx = 1 / viewRef.current.scale;
          if (tab.engine.pick(Layer.land, point[0], point[1], tolerance.markerPx * unitsPerPx, tolerance.landEdgePx * unitsPerPx) === prompt.shape) break;
          const [screenX, screenY] = toScreen(viewRef.current, point[0], point[1]);
          viewRef.current = ensureVisible(zoomAt(viewRef.current, 1.6, screenX, screenY, bounds), point[0], point[1], bounds, 40);
        }
        draw();
        const [x, y] = toScreen(viewRef.current, point[0], point[1]);
        const box = stageRef.current!.getBoundingClientRect();
        return [box.left + x, box.top + y];
      },
      /** A spot far from the answer (client px), for a deliberate miss. */
      missClientPoint: () => {
        const tab = loadedRef.current, prompt = currentPrompt();
        if (!tab || !prompt) return null;
        const box = stageRef.current!.getBoundingClientRect();
        const answer = prompt.point ?? insidePoint(tab.engine, tab.model, prompt.shape);
        const [x] = toScreen(viewRef.current, answer[0], answer[1]);
        return [box.left + (x < box.width / 2 ? box.width * 0.85 : box.width * 0.15), box.top + box.height * 0.5];
      },
      zoom: (factor: number) => zoomBy(factor),
      view: () => ({ ...viewRef.current }),
      home: () => homeView(),
      /** Frames the map on a lon/lat box (for screenshots of a chosen area). */
      lookAt: (west: number, north: number, east: number, south: number) => {
        const tab = loadedRef.current, bounds = limits();
        if (!tab || !bounds) return false;
        const [x1, y1] = Array.from(tab.engine.project(west, north));
        const [x2, y2] = Array.from(tab.engine.project(east, south));
        setView(viewOfBox([Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)], bounds, 0.05));
        return true;
      },
    };
    return () => { delete testWindow.__mapTapTest; };
  }, [currentPrompt, draw, homeView, limits, setView, zoomBy]);

  // ---------- Screen ----------
  const prompt = phase === 'question' || phase === 'reveal' ? currentPrompt() : null;
  const tabInfo = TABS.find(entry => entry.id === settings.tab)!;
  const categories = CATEGORIES[settings.tab];
  const best = bestScores[bestScoreKey(settings.tab, settings.category, settings.region, settings.hard)] ?? 0;
  const changeSettings = (change: Partial<Settings>) => setSettings(previous => {
    const next = { ...previous, ...change };
    if (change.tab && change.tab !== previous.tab) next.category = MIXED;
    return next;
  });
  useEffect(() => { if (phase === 'setup') homeView(); }, [settings.region, settings.tab, phase, homeView]);
  useEffect(() => { requestDraw(); }, [phase, settings.category, requestDraw]);

  const engine = loaded?.engine;
  const summaryRows = phase === 'summary' && engine && loaded ? Array.from({ length: engine.answered() }, (_, slot) => ({
    prompt: loaded.model.prompts[engine.round_prompt(slot)], correct: engine.answer_correct(slot), points: engine.answer_points(slot), distanceKm: engine.answer_distance_km(slot),
  })) : [];
  const missed = summaryRows.filter(row => !row.correct);

  if (loadError) return <div className="game-shell"><p className="game-banner game-banner--lose">Couldn’t load the map. Please refresh.</p></div>;
  return (
    <div className="game-shell map-tap" data-testid="map-tap" data-phase={phase} data-tab={settings.tab} data-paused={isPaused}>
      <div className="map-tap__bar">
        {prompt ? (
          <div className="map-tap__prompt" data-testid="map-tap-prompt">
            <small>{prompt.kind === 'land' ? 'Tap' : 'Tap near'}</small>
            <b data-testid="map-tap-prompt-title">{prompt.title}</b>
            <span data-testid="map-tap-prompt-subtitle">{prompt.subtitle}</span>
          </div>
        ) : (
          <div className="map-tap__prompt map-tap__prompt--idle"><b>{tabInfo.icon} Map Tap</b><span>{tabInfo.label} · {settings.category === MIXED ? 'Mixed' : categories.find(entry => entry.id === settings.category)?.label}</span></div>
        )}
        <div className="map-tap__stats">
          <span><small>Round</small><b data-testid="map-tap-progress">{phase === 'setup' ? '–' : `${Math.min(roundInfo.answered + (phase === 'question' ? 1 : 0), roundInfo.length)}/${roundInfo.length}`}</b></span>
          <span><small>Score</small><b data-testid="map-tap-score">{phase === 'setup' ? 0 : roundInfo.score}</b></span>
          <span><small>Streak</small><b data-testid="map-tap-streak">{roundInfo.streak > 1 ? `🔥${roundInfo.streak}` : roundInfo.streak}</b></span>
          <span><small>Best</small><b data-testid="map-tap-best">{best}</b></span>
        </div>
        <div className="map-tap__buttons">
          <button type="button" className="map-tap__button" onClick={togglePause} disabled={phase !== 'question' && phase !== 'reveal'} data-testid="map-tap-pause">{isPaused ? 'Resume' : 'Pause'}</button>
          <button type="button" className="map-tap__button" onClick={backToSetup} disabled={phase === 'setup'} data-testid="map-tap-settings">Settings</button>
          <MuteButton isMuted={isMuted} onToggle={toggleMute} className="map-tap__mute" />
        </div>
      </div>

      <div className="map-tap__stage" ref={stageRef}>
        <canvas ref={canvasRef} className="map-tap__canvas" data-testid="map-tap-canvas" aria-label="Map: tap the place named above"
          onContextMenu={event => event.preventDefault()}
          onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerCancel} />
        {!loaded && <div className="map-tap__loading" data-testid="map-tap-loading">Loading the map…</div>}
        <div className="map-tap__zoom">
          <button type="button" onClick={() => zoomBy(1.6)} aria-label="Zoom in" data-testid="map-tap-zoom-in">+</button>
          <button type="button" onClick={() => zoomBy(1 / 1.6)} aria-label="Zoom out" data-testid="map-tap-zoom-out">−</button>
          <button type="button" onClick={homeView} aria-label="Show the whole map" data-testid="map-tap-zoom-home">⤢</button>
        </div>

        {feedback && phase === 'reveal' && !isPaused && (
          <div className={`map-tap__feedback ${feedback.correct ? 'is-correct' : feedback.points > 0 ? 'is-close' : 'is-wrong'}`} data-testid="map-tap-feedback" data-correct={feedback.correct}>
            <b>{feedback.correct ? `✓ ${feedback.prompt.kind === 'land' ? 'Correct!' : `Spot on · ${formatKm(feedback.distanceKm)} away`}`
              : feedback.prompt.kind === 'land' ? `✗ ${feedback.tappedName ? `That's ${feedback.tappedName}` : 'That’s the sea'} · ${formatKm(feedback.distanceKm)} off`
              : `${feedback.points > 0 ? 'Close' : '✗ Not quite'} · ${formatKm(feedback.distanceKm)} away`}
              <em> {feedback.points > 0 ? `+${feedback.points}` : '+0'}</em></b>
            <span>{feedback.prompt.answer}</span>
            <button type="button" className="map-tap__button map-tap__button--primary" onClick={nextPrompt} data-testid="map-tap-next">{roundInfo.answered >= roundInfo.length ? 'Results ›' : 'Next ›'}</button>
          </div>
        )}

        {phase === 'setup' && (
          <div className="map-tap__panel" data-testid="map-tap-setup">
            <div className="map-tap__tabs" role="tablist">
              {TABS.map(entry => (
                <button key={entry.id} type="button" role="tab" aria-selected={settings.tab === entry.id} className={settings.tab === entry.id ? 'is-selected' : ''}
                  onClick={() => changeSettings({ tab: entry.id })} data-testid={`map-tap-tab-${entry.id}`}>{entry.icon} {entry.label}</button>
              ))}
            </div>
            <div className="map-tap__choices" data-testid="map-tap-categories">
              <button type="button" className={settings.category === MIXED ? 'is-selected' : ''} onClick={() => changeSettings({ category: MIXED })} data-testid="map-tap-category-mixed">🎲 Mixed</button>
              {categories.map(entry => (
                <button key={entry.id} type="button" className={settings.category === entry.id ? 'is-selected' : ''} onClick={() => changeSettings({ category: entry.id })}
                  data-testid={`map-tap-category-${entry.id}`}>{entry.icon} {entry.label}</button>
              ))}
            </div>
            {settings.tab === 'world' && (
              <div className="map-tap__choices map-tap__choices--small" data-testid="map-tap-regions">
                {REGION_CHOICES.map(entry => (
                  <button key={entry.id} type="button" className={settings.region === entry.id ? 'is-selected' : ''} onClick={() => changeSettings({ region: entry.id })}
                    data-testid={`map-tap-region-${entry.id}`}>{entry.label}</button>
                ))}
              </div>
            )}
            <div className="map-tap__row">
              <div className="map-tap__segments" role="group" aria-label="Difficulty">
                <button type="button" className={!settings.hard ? 'is-selected' : ''} onClick={() => changeSettings({ hard: false })} data-testid="map-tap-easy">Easy</button>
                <button type="button" className={settings.hard ? 'is-selected' : ''} onClick={() => changeSettings({ hard: true })} data-testid="map-tap-hard">Hard</button>
              </div>
              <button type="button" className="map-tap__button map-tap__button--primary map-tap__start" onClick={startRound} disabled={!loaded} data-testid="map-tap-start">Start · {ROUND_LENGTH} places</button>
            </div>
            <p className="map-tap__note">{settings.tab === 'india' ? 'Official map of India: Jammu & Kashmir and Ladakh include PoK, Gilgit-Baltistan and Aksai Chin. ' : ''}
              {isCoarsePointer() ? 'Pinch to zoom, drag to move, tap to answer.' : 'Scroll or +/− to zoom, drag to move, click to answer.'}</p>
          </div>
        )}

        {isPaused && (
          <div className="map-tap__overlay" data-testid="map-tap-paused" onClick={resume} role="presentation">
            <b>Paused</b>
            {wasRestored && <span className="map-tap__restored" data-testid="map-tap-restored">💾 Your round was saved: {roundInfo.answered}/{roundInfo.length} answered · {roundInfo.score} points</span>}
            <span>Tap or press P to carry on</span>
          </div>
        )}

        {phase === 'summary' && engine && (
          <div className="map-tap__panel map-tap__summary" data-testid="map-tap-summary">
            <b className="map-tap__summary-title">Round complete!</b>
            <span className="map-tap__summary-score" data-testid="map-tap-final-score">{engine.score()} points · {summaryRows.length - missed.length}/{summaryRows.length} right · best streak {engine.best_streak()}</span>
            <span>{isNewBest ? '🏆 New best score!' : `Best score ${best}`}</span>
            <ol className="map-tap__results" data-testid="map-tap-results">
              {summaryRows.map((row, slot) => (
                <li key={slot} className={row.correct ? 'is-correct' : 'is-missed'}>
                  <span>{row.correct ? '✓' : '✗'} <b>{row.prompt.title}</b> <small>{row.prompt.subtitle}</small></span>
                  <span>{row.correct ? '' : row.distanceKm > 0 ? `${formatKm(row.distanceKm)} off · ` : ''}+{row.points}</span>
                </li>
              ))}
            </ol>
            {missed.length > 0 && <p className="map-tap__missed" data-testid="map-tap-missed">Missed: {missed.map(row => row.prompt.answer).join(' · ')}</p>}
            <div className="map-tap__row">
              <button type="button" className="map-tap__button map-tap__button--primary" onClick={startRound} data-testid="map-tap-play-again">Play again</button>
              <button type="button" className="map-tap__button" onClick={backToSetup} data-testid="map-tap-change">Change settings</button>
              <ShareGameButton gameId={GAME_ID} gameName={GAME_NAME} testId="map-tap-share" />
            </div>
          </div>
        )}
      </div>
      <p className="game-help">Tap the place named at the top. Countries and states count when you tap inside them (tiny ones have a dot); mountains, rivers,
        seas, wonders and historic places count when you tap close enough, and near misses still earn points. Fast answers and streaks earn bonuses.
        P pause · M mute · +/− zoom · arrows move · 0 whole map · Enter next. Map data: Natural Earth (public domain); India states: DataMeet (CC BY 4.0).</p>
    </div>
  );
}
