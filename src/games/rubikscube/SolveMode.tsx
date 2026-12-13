import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyMoves, describeMove, FACES, formatMove, invertMove, type Face, type Move } from './cubeModel';
import { checkCube, type CubeProblem, type FaceLabels } from './cubeValidation';
import { centralRegion, classifyStickers, DEFAULT_GRID_SCALE, sampleGridColors, type Rgb } from './colorScan';
import { CubeNet } from './CubeNet';
import { scannedFaceColors, SOFT_STICKER_COLORS, STANDARD_FACE_COLOR_NAMES, STANDARD_FACE_COLORS } from './palette';
import { photosToFaceletOrder, SCAN_STEPS, STANDARD_COLOR_NAMES, type ScanStep } from './scanGuide';
import { createSolverClient } from './solver/solverClient';
import { playSolved, playTurn } from './sounds';
import { useCubeView } from './useCubeView';
import type { FaceColors } from './CubeView';

/** Photos are scaled down to this many pixels on their longer side before reading colours. */
const PHOTO_MAX_SIZE = 640;
const SOLUTION_TURN_MILLISECONDS = 420;
const PLAY_STEP_MILLISECONDS = 1100;
const FACE_POSITIONS: Record<Face, string> = { U: 'top', R: 'right', F: 'front', D: 'bottom', L: 'left', B: 'back' };

interface FacePhoto { image: ImageData; gridScale: number; colors: Rgb[]; }
type Phase = 'scan' | 'review' | 'solution';
interface ReviewState { facelets: string; unsure: boolean[]; colors: FaceColors; names: Record<Face, string>; isManual: boolean; }

function readPhoto(source: CanvasImageSource, width: number, height: number): ImageData {
  const scale = Math.min(1, PHOTO_MAX_SIZE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
const samplePhoto = (image: ImageData, gridScale: number) => sampleGridColors(image, centralRegion(image.width, image.height, gridScale));
const rgbCss = (color: Rgb) => `rgb(${color.map(channel => Math.round(channel)).join(',')})`;

/** A small picture of how to hold the cube: the face towards you, with the top face's colour above it. */
function FaceGuide({ step }: { step: ScanStep }) {
  const centre = SOFT_STICKER_COLORS[STANDARD_FACE_COLOR_NAMES[step.face]];
  const top = SOFT_STICKER_COLORS[STANDARD_FACE_COLOR_NAMES[step.topFace]];
  return (
    <svg className="scan-guide__diagram" viewBox="0 0 96 112" role="img" aria-label={step.instruction}>
      <path d="M14 22 L26 8 H94 L82 22 Z" fill={top} stroke="#7d7488" strokeWidth="1.5" />
      <text x="54" y="18.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#4d4458">top</text>
      {Array.from({ length: 9 }, (_, cell) => (
        <rect key={cell} x={16 + (cell % 3) * 22} y={26 + Math.floor(cell / 3) * 22} width="20" height="20" rx="4"
          fill={cell === 4 ? centre : '#e9e4ee'} stroke="#7d7488" strokeWidth="1.2" />
      ))}
      <text x="49" y="108" textAnchor="middle" fontSize="9" fontWeight="700" fill="#5f566b">facing you</text>
    </svg>
  );
}

/** The photo's central square with the 3×3 grid and the colour read from each cell. */
function PhotoPreview({ photo }: { photo: FacePhoto }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current!;
    const size = 300;
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d')!;
    const source = document.createElement('canvas');
    source.width = photo.image.width; source.height = photo.image.height;
    source.getContext('2d')!.putImageData(photo.image, 0, 0);
    const square = Math.min(photo.image.width, photo.image.height);
    context.drawImage(source, (photo.image.width - square) / 2, (photo.image.height - square) / 2, square, square, 0, 0, size, size);
    const gridSize = size * photo.gridScale, gridLeft = (size - gridSize) / 2, cell = gridSize / 3;
    context.strokeStyle = 'rgba(255,255,255,0.95)';
    context.lineWidth = 2;
    for (let line = 0; line <= 3; line++) {
      context.beginPath(); context.moveTo(gridLeft + line * cell, gridLeft); context.lineTo(gridLeft + line * cell, gridLeft + gridSize); context.stroke();
      context.beginPath(); context.moveTo(gridLeft, gridLeft + line * cell); context.lineTo(gridLeft + gridSize, gridLeft + line * cell); context.stroke();
    }
    photo.colors.forEach((color, cellIndex) => {
      const x = gridLeft + (cellIndex % 3 + 0.5) * cell, y = gridLeft + (Math.floor(cellIndex / 3) + 0.5) * cell;
      context.beginPath(); context.arc(x, y, cell * 0.16, 0, Math.PI * 2);
      context.fillStyle = rgbCss(color); context.fill();
      context.lineWidth = 2.5; context.strokeStyle = '#ffffff'; context.stroke();
    });
  }, [photo]);
  return <canvas ref={canvasRef} className="scan-preview" data-testid="scan-preview" />;
}

export function SolveMode({ isActive, isMutedRef }: { isActive: boolean; isMutedRef: React.MutableRefObject<boolean> }) {
  const [phase, setPhase] = useState<Phase>('scan');
  const [photos, setPhotos] = useState<(FacePhoto | null)[]>(() => SCAN_STEPS.map(() => null));
  const [stepIndex, setStepIndex] = useState(0);
  const [pendingPhoto, setPendingPhoto] = useState<FacePhoto | null>(null);
  const [cameraState, setCameraState] = useState<'off' | 'starting' | 'on' | 'error'>('off');
  const [cameraError, setCameraError] = useState('');
  const [review, setReview] = useState<ReviewState | null>(null);
  const [selectedSticker, setSelectedSticker] = useState<number | null>(null);
  const [problem, setProblem] = useState<CubeProblem | null>(null);
  const [solverState, setSolverState] = useState<'idle' | 'preparing' | 'ready' | 'solving' | 'error'>('idle');
  const [solverError, setSolverError] = useState('');
  const [solution, setSolution] = useState<{ start: string; moves: Move[]; milliseconds: number } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const solver = useMemo(() => createSolverClient(), []);

  useEffect(() => () => solver.dispose(), [solver]);
  // build the solver's tables in the background as soon as this mode opens
  useEffect(() => {
    if (!isActive || solverState !== 'idle') return;
    setSolverState('preparing');
    solver.prepare().then(() => setSolverState(state => (state === 'preparing' ? 'ready' : state)), error => { setSolverState('error'); setSolverError(String(error)); });
  }, [isActive, solver, solverState]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setCameraState(state => (state === 'error' ? state : 'off'));
  }, []);
  useEffect(() => () => { streamRef.current?.getTracks().forEach(track => track.stop()); }, []);
  useEffect(() => { if (!isActive || phase !== 'scan') stopCamera(); }, [isActive, phase, stopCamera]);

  const startCamera = useCallback(async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) { setCameraState('error'); setCameraError('This browser can’t open the camera here. Upload a photo of each face instead, or enter the colours by hand.'); return; }
    setCameraState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      streamRef.current = stream;
      setCameraState('on');
      const video = videoRef.current;
      if (video) { video.srcObject = stream; await video.play().catch(() => undefined); }
    } catch (error) {
      setCameraState('error');
      const name = error instanceof DOMException ? error.name : '';
      setCameraError(name === 'NotAllowedError' ? 'Camera permission was turned down. Allow the camera for this site in your browser settings, or upload photos instead.'
        : name === 'NotFoundError' ? 'No camera was found. Upload a photo of each face instead, or enter the colours by hand.'
          : 'The camera couldn’t start. Upload a photo of each face instead, or enter the colours by hand.');
    }
  }, []);
  // a video element that appears after the stream started still gets it
  useEffect(() => {
    const video = videoRef.current;
    if (cameraState === 'on' && video && streamRef.current && video.srcObject !== streamRef.current) { video.srcObject = streamRef.current; void video.play().catch(() => undefined); }
  }, [cameraState, pendingPhoto, stepIndex]);

  const capture = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const image = readPhoto(video, video.videoWidth, video.videoHeight);
    setPendingPhoto({ image, gridScale: DEFAULT_GRID_SCALE, colors: samplePhoto(image, DEFAULT_GRID_SCALE) });
  }, []);

  const handleUpload = useCallback(async (file: File | undefined) => {
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const image = readPhoto(bitmap, bitmap.width, bitmap.height);
      bitmap.close?.();
      setPendingPhoto({ image, gridScale: DEFAULT_GRID_SCALE, colors: samplePhoto(image, DEFAULT_GRID_SCALE) });
    } catch {
      setCameraError('That file couldn’t be read as a picture. Try a JPEG or PNG photo.');
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const changeGridScale = (gridScale: number) => setPendingPhoto(photo => (photo ? { ...photo, gridScale, colors: samplePhoto(photo.image, gridScale) } : photo));

  const goToReview = useCallback((allPhotos: (FacePhoto | null)[]) => {
    const ready = allPhotos as FacePhoto[];
    const faces = photosToFaceletOrder(ready.map(photo => photo.colors));
    const classification = classifyStickers(faces);
    const { colors, names } = scannedFaceColors(faces.map(face => face[4]));
    setReview({ facelets: classification.facelets, unsure: classification.unsure, colors, names, isManual: false });
    setSelectedSticker(null);
    setProblem(null);
    setPhase('review');
  }, []);

  const usePhoto = useCallback(() => {
    if (!pendingPhoto) return;
    const next = photos.map((photo, i) => (i === stepIndex ? pendingPhoto : photo));
    setPhotos(next);
    setPendingPhoto(null);
    const missing = next.findIndex(photo => photo === null);
    if (missing >= 0) setStepIndex(missing);
    else goToReview(next);
  }, [goToReview, pendingPhoto, photos, stepIndex]);

  const enterByHand = useCallback(() => {
    const facelets = FACES.map(face => `????${face}????`).join('');
    setReview({ facelets, unsure: [], colors: STANDARD_FACE_COLORS, names: { ...STANDARD_FACE_COLOR_NAMES }, isManual: true });
    setSelectedSticker(0);
    setProblem(null);
    setPhase('review');
  }, []);

  const rescan = useCallback((index: number) => {
    setPhase('scan');
    setStepIndex(index);
    setPendingPhoto(null);
    setProblem(null);
  }, []);

  const paintSticker = useCallback((face: Face) => {
    if (!review || selectedSticker === null) return;
    const stickers = review.facelets.split('');
    stickers[selectedSticker] = face;
    setReview({ ...review, facelets: stickers.join(''), unsure: review.unsure.map((isUnsure, index) => (index === selectedSticker ? false : isUnsure)) });
    setProblem(null);
    // move on to the next sticker that isn't a centre (handy when entering a whole cube by hand)
    let next = selectedSticker + 1;
    while (next < 54 && next % 9 === 4) next++;
    setSelectedSticker(review.isManual && next < 54 ? next : null);
  }, [review, selectedSticker]);

  const faceLabels = useMemo<FaceLabels | undefined>(() => review
    ? Object.fromEntries(FACES.map(face => [face, `${FACE_POSITIONS[face]} (${review.names[face]} centre)`])) as FaceLabels
    : undefined, [review]);

  const solve = useCallback(async () => {
    if (!review) return;
    const check = checkCube(review.facelets, faceLabels);
    if (!check.ok) { setProblem(check.problem); return; }
    setProblem(null);
    setSolverState('solving');
    try {
      const result = await solver.solve(review.facelets);
      setSolution({ start: review.facelets, moves: result.moves, milliseconds: result.milliseconds });
      setSolverState('ready');
      setPhase('solution');
    } catch (error) {
      setSolverState('error');
      setSolverError(error instanceof Error ? error.message : String(error));
    }
  }, [faceLabels, review, solver]);

  // test hook (only with ?rubiksTest in the URL)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('rubiksTest')) return;
    const testWindow = window as unknown as { __rubiksSolve?: unknown };
    testWindow.__rubiksSolve = { phase, reviewFacelets: review?.facelets ?? null, solution: solution ? solution.moves.map(formatMove).join(' ') : null, solverState, scanSteps: SCAN_STEPS };
    return () => { delete testWindow.__rubiksSolve; };
  }, [phase, review, solution, solverState]);

  const step = SCAN_STEPS[stepIndex];
  return (
    <div className="rubiks-solve" data-testid="rubiks-solve" data-phase={phase}>
      {phase === 'scan' && (
        <div className="scan" data-testid="scan">
          <div className="scan-progress" role="list" aria-label="Faces photographed">
            {SCAN_STEPS.map((scanStep, i) => (
              <button key={scanStep.face} type="button" role="listitem" className={`scan-progress__face${i === stepIndex ? ' is-current' : ''}${photos[i] ? ' is-done' : ''}`}
                style={{ '--face-color': SOFT_STICKER_COLORS[STANDARD_FACE_COLOR_NAMES[scanStep.face]] } as React.CSSProperties}
                onClick={() => { setStepIndex(i); setPendingPhoto(null); }} data-testid={`scan-face-${i}`} aria-label={`Face ${i + 1}: ${STANDARD_COLOR_NAMES[scanStep.face]} centre${photos[i] ? ' (done)' : ''}`}>
                {photos[i] ? '✓' : i + 1}
              </button>
            ))}
          </div>
          <div className="scan-guide">
            <FaceGuide step={step} />
            <div className="scan-guide__text">
              <small>Face {stepIndex + 1} of 6</small>
              <b data-testid="scan-step-title">{step.instruction}</b>
              <span>{step.howToTurn}</span>
            </div>
          </div>
          {pendingPhoto ? (
            <div className="scan-check" data-testid="scan-check">
              <PhotoPreview photo={pendingPhoto} />
              <label className="scan-check__slider">Grid size
                <input type="range" min={0.4} max={1} step={0.02} value={pendingPhoto.gridScale} onChange={event => changeGridScale(Number(event.target.value))} data-testid="scan-grid-size" />
              </label>
              <span className="scan-note">Each white dot should sit on one sticker and show its colour. Drag the slider if the grid is too big or small.</span>
              <div className="rubiks-actions">
                <button type="button" className="rubiks-button rubiks-button--primary" onClick={usePhoto} data-testid="scan-use-photo">Use this photo</button>
                <button type="button" className="rubiks-button" onClick={() => setPendingPhoto(null)} data-testid="scan-retake">Retake</button>
              </div>
            </div>
          ) : (
            <div className="scan-camera">
              <div className="scan-viewfinder" data-testid="scan-viewfinder">
                {cameraState === 'on' || cameraState === 'starting'
                  ? <video ref={videoRef} className="scan-video" autoPlay playsInline muted data-testid="scan-video" />
                  : <div className="scan-viewfinder__idle">{cameraState === 'error' ? <span data-testid="scan-camera-error">{cameraError}</span> : <span>Line the face up inside the grid</span>}</div>}
                <div className="scan-grid" data-testid="scan-grid" style={{ '--grid-scale': DEFAULT_GRID_SCALE } as React.CSSProperties}>
                  {Array.from({ length: 9 }, (_, cell) => <i key={cell} />)}
                </div>
              </div>
              <div className="rubiks-actions">
                {cameraState === 'on'
                  ? <button type="button" className="rubiks-button rubiks-button--primary" onClick={capture} data-testid="scan-capture">📸 Take photo</button>
                  : <button type="button" className="rubiks-button rubiks-button--primary" onClick={() => void startCamera()} disabled={cameraState === 'starting'} data-testid="scan-camera-start">{cameraState === 'starting' ? 'Opening camera…' : '📷 Use camera'}</button>}
                <label className="rubiks-button scan-upload">🖼️ Upload photo
                  <input ref={fileInputRef} type="file" accept="image/*" onChange={event => void handleUpload(event.target.files?.[0])} data-testid="scan-upload" />
                </label>
              </div>
              {cameraState !== 'error' && cameraError && <span className="scan-note scan-note--warn">{cameraError}</span>}
            </div>
          )}
          <div className="rubiks-actions">
            <button type="button" className="rubiks-link" onClick={enterByHand} data-testid="scan-manual">✏️ Enter the colours by hand instead</button>
            {review && <button type="button" className="rubiks-link" onClick={() => setPhase('review')} data-testid="scan-back-to-review">Back to the colours</button>}
          </div>
          <p className="rubiks-help">Use even light and avoid glare. Hold the cube so the face fills the grid. The colour names assume the usual cube colours (white opposite yellow, green opposite blue). If yours are different, hold it the same way using your own centres.</p>
        </div>
      )}

      {phase === 'review' && review && (
        <div className="review" data-testid="review">
          <b className="review__title">{review.isManual ? 'Enter your cube’s colours' : 'Check the colours'}</b>
          <span className="scan-note">{review.isManual
            ? 'Hold the cube with green facing you and white on top. Pick a sticker, then its colour (it moves on to the next sticker).'
            : 'Compare with your cube. Tap any sticker that’s wrong, then pick the right colour. Stickers with a dashed ring were a close call.'}</span>
          <CubeNet facelets={review.facelets} colors={review.colors} colorNames={review.names} selected={selectedSticker} onSelect={setSelectedSticker}
            unsure={review.unsure} highlighted={problem?.stickers ?? []} testId="review-net" />
          <div className="review-palette" role="group" aria-label="Colours">
            {FACES.map(face => (
              <button key={face} type="button" className="review-palette__swatch" style={{ background: review.colors[face] }} disabled={selectedSticker === null}
                onClick={() => paintSticker(face)} data-testid={`palette-${face}`} aria-label={`Make the selected sticker ${review.names[face]}`}>
                <span>{review.names[face]}</span>
              </button>
            ))}
          </div>
          {problem && <p className="rubiks-banner rubiks-banner--problem" data-testid="review-problem">⚠️ {problem.message}</p>}
          {solverState === 'error' && <p className="rubiks-banner rubiks-banner--problem" data-testid="solver-error">The solver had a problem: {solverError}</p>}
          <div className="rubiks-actions">
            <button type="button" className="rubiks-button rubiks-button--primary" onClick={() => void solve()} disabled={solverState === 'solving'} data-testid="review-solve">
              {solverState === 'solving' ? 'Solving…' : 'Solve it'}
            </button>
            {!review.isManual && <button type="button" className="rubiks-button" onClick={() => rescan(0)} data-testid="review-rescan">Scan again</button>}
            {review.isManual && <button type="button" className="rubiks-button" onClick={() => rescan(0)}>Use the camera</button>}
          </div>
          {solverState === 'preparing' && <span className="scan-note" data-testid="solver-preparing">⏳ Getting the solver ready…</span>}
        </div>
      )}

      {phase === 'solution' && solution && review && (
        <SolutionPlayer key={solution.start + solution.moves.length} start={solution.start} moves={solution.moves} colors={review.colors} names={review.names}
          milliseconds={solution.milliseconds} isMutedRef={isMutedRef} onBack={() => setPhase('review')} onNewScan={() => {
            setPhotos(SCAN_STEPS.map(() => null)); setReview(null); setSolution(null); rescan(0);
          }} />
      )}
    </div>
  );
}

function SolutionPlayer({ start, moves, colors, names, milliseconds, isMutedRef, onBack, onNewScan }: {
  start: string; moves: Move[]; colors: FaceColors; names: Record<Face, string>; milliseconds: number;
  isMutedRef: React.MutableRefObject<boolean>; onBack: () => void; onNewScan: () => void;
}) {
  /** How many moves of the solution have been done. */
  const [position, setPosition] = useState(0);
  const positionRef = useRef(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useCubeView(canvasRef, { colors, facelets: start });
  const currentMoveRef = useRef<HTMLSpanElement>(null);

  useEffect(() => { view.current?.setColors(colors); }, [colors, view]);
  const pointAtNextMove = useCallback((nextPosition: number) => {
    const next = moves[nextPosition] ?? null;
    view.current?.showArrow(next);
    view.current?.lookAtFace(next ? (next.name as Face) : null);
  }, [moves, view]);
  useEffect(() => { pointAtNextMove(0); }, [pointAtNextMove]);
  useEffect(() => { currentMoveRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); }, [position]);

  const goTo = useCallback((target: number) => {
    const from = positionRef.current;
    if (target === from || target < 0 || target > moves.length) return;
    const cubeView = view.current;
    if (Math.abs(target - from) > 1) {
      cubeView?.setFacelets(applyMoves(start, moves.slice(0, target)));
    } else if (target > from) {
      void cubeView?.queueMove(moves[from], SOLUTION_TURN_MILLISECONDS);
      playTurn(isMutedRef.current);
    } else {
      void cubeView?.queueMove(invertMove(moves[target]), SOLUTION_TURN_MILLISECONDS);
      playTurn(isMutedRef.current);
    }
    positionRef.current = target;
    setPosition(target);
    pointAtNextMove(target);
    if (target === moves.length) { setIsPlaying(false); playSolved(isMutedRef.current); window.setTimeout(() => view.current?.celebrate(), SOLUTION_TURN_MILLISECONDS + 80); }
  }, [isMutedRef, moves, pointAtNextMove, start, view]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      if (positionRef.current >= moves.length) { setIsPlaying(false); return; }
      goTo(positionRef.current + 1);
    }, PLAY_STEP_MILLISECONDS);
    return () => window.clearInterval(timer);
  }, [goTo, isPlaying, moves.length]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); goTo(positionRef.current + 1); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(positionRef.current - 1); }
      else if (event.key === ' ' && !event.repeat) { event.preventDefault(); setIsPlaying(playing => !playing); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [goTo]);

  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('rubiksTest')) return;
    const testWindow = window as unknown as { __rubiksSolution?: unknown };
    testWindow.__rubiksSolution = { position: () => positionRef.current, facelets: () => view.current?.facelets, isAnimating: () => view.current?.isAnimating ?? false };
    return () => { delete testWindow.__rubiksSolution; };
  }, [view]);

  const nextMove = moves[position];
  const isDone = position === moves.length;
  return (
    <div className="solution" data-testid="solution" data-position={position} data-done={isDone}>
      <span className="scan-note">Hold your cube with the <b>{names.F}</b> centre facing you and <b>{names.U}</b> on top, and do each move as shown. {moves.length} moves, found in {Math.max(1, Math.round(milliseconds))} ms.</span>
      <div className="rubiks-stage rubiks-stage--solution">
        <canvas ref={canvasRef} className="rubiks-canvas" data-testid="solution-canvas" aria-label="3D cube showing the solution" />
        {isDone && <div className="rubiks-chip rubiks-chip--done" data-testid="solution-done">🎉 Solved! Your cube should match.</div>}
      </div>
      <div className="solution-hint" data-testid="solution-hint">
        {isDone ? 'All done — every face should be one colour now.' : <>Step {position + 1} of {moves.length}: {describeMove(nextMove)}.</>}
      </div>
      <div className="solution-moves" data-testid="solution-moves">
        {moves.map((move, i) => (
          <span key={i} ref={i === position ? currentMoveRef : undefined} className={`solution-move${i < position ? ' is-done' : ''}${i === position ? ' is-current' : ''}`}
            data-testid={`solution-move-${i}`}>{formatMove(move)}</span>
        ))}
        {moves.length === 0 && <span className="scan-note">Your cube is already solved!</span>}
      </div>
      <div className="rubiks-actions">
        <button type="button" className="rubiks-button" onClick={() => { setIsPlaying(false); goTo(0); }} disabled={position === 0} data-testid="solution-start" aria-label="Back to the start">⏮</button>
        <button type="button" className="rubiks-button" onClick={() => { setIsPlaying(false); goTo(position - 1); }} disabled={position === 0} data-testid="solution-prev">◀ Prev</button>
        <button type="button" className="rubiks-button rubiks-button--primary" onClick={() => setIsPlaying(playing => !playing)} disabled={isDone} data-testid="solution-play">{isPlaying ? '⏸ Pause' : '▶ Play'}</button>
        <button type="button" className="rubiks-button rubiks-button--primary" onClick={() => { setIsPlaying(false); goTo(position + 1); }} disabled={isDone} data-testid="solution-next">Next ▶</button>
      </div>
      <div className="rubiks-actions">
        <button type="button" className="rubiks-link" onClick={onBack} data-testid="solution-back">← Back to the colours</button>
        <button type="button" className="rubiks-link" onClick={onNewScan} data-testid="solution-new-scan">Scan another cube</button>
      </div>
    </div>
  );
}

