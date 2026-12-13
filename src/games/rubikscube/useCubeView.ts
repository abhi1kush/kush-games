import { useEffect, useRef, type RefObject } from 'react';
import { CubeView, type FaceColors } from './CubeView';
import type { Move } from './cubeModel';

const MAX_PIXEL_RATIO = 2;

/** Create a CubeView on a canvas, keep it sized to the canvas' box, and free it on unmount. */
export function useCubeView(canvasRef: RefObject<HTMLCanvasElement>, options: { colors: FaceColors; facelets: string; onTurnRequest?: (move: Move) => void }) {
  const viewRef = useRef<CubeView | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  useEffect(() => {
    const canvas = canvasRef.current!;
    let view: CubeView;
    try {
      view = new CubeView({ canvas, colors: optionsRef.current.colors, onTurnRequest: move => optionsRef.current.onTurnRequest?.(move) });
    } catch {
      return; // no WebGL: the screen shows its fallback message
    }
    view.setFacelets(optionsRef.current.facelets);
    viewRef.current = view;
    const resize = () => {
      const box = canvas.getBoundingClientRect();
      if (box.width < 10 || box.height < 10) return;
      view.resize(box.width, box.height, Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => { observer.disconnect(); view.dispose(); viewRef.current = null; };
  }, [canvasRef]);
  return viewRef;
}

export function hasWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch { return false; }
}
