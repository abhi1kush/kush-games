/** Draws a tab's map on a canvas: soft political or physical styles, markers, and the reveal after a tap. */
import { areaPaths, linePath, ringsPath } from './mapData';
import type { TabModel } from './prompts';
import { toScreen, type Viewport } from './viewport';

export type MapStyle = 'political' | 'physical';

export interface Reveal {
  /** the shape to highlight as the answer (land, sea, range or river), or -1 */
  targetShape: number;
  /** a point answer (peaks, wonders, capitals …) in map units, with its tolerance radius in map units */
  targetPoint?: [number, number];
  /** where the answer's name is written (the point, the area's label spot or the middle of a river) */
  labelAnchor?: [number, number];
  toleranceUnits?: number;
  /** the land shape the player tapped when it was wrong (shown in soft red) */
  wrongShape: number;
  tap: [number, number];
  correct: boolean;
  /** text by the answer, and by the tap when it was wrong */
  targetLabel: string;
  tapLabel?: string;
  /** seconds since the reveal began (for the gentle pulse) */
  age: number;
}

export interface DrawState {
  view: Viewport;
  style: MapStyle;
  cssWidth: number;
  cssHeight: number;
  pixelRatio: number;
  /** land shapes whose markers are active at this zoom */
  activeMarkers: readonly number[];
  markerRadiusPx: number;
  reveal: Reveal | null;
}

const PALETTE = {
  political: { sea: '#dcebf1', land: '#f4eddd', landIndia: '#f6eedc', outline: 'rgba(138, 122, 102, 0.75)', neighbour: '#ebe8e1', neighbourOutline: 'rgba(150, 145, 135, 0.45)' },
  physical: { sea: '#d3e6ee', land: '#e5ecd6', outline: 'rgba(120, 112, 95, 0.32)', neighbour: '#e9eadf', neighbourOutline: 'rgba(130, 125, 110, 0.25)', mountains: 'rgba(190, 162, 120, 0.38)', deserts: 'rgba(238, 214, 160, 0.55)' },
  correct: 'rgba(122, 186, 128, 0.72)', correctLine: '#4f9a5c', wrong: 'rgba(232, 150, 146, 0.62)', wrongText: '#c4625e',
  river: '#4b8fc4', water: 'rgba(104, 164, 206, 0.42)', waterLine: '#5b95c0', range: 'rgba(176, 132, 84, 0.45)', rangeLine: '#9a6f45',
  marker: '#fbf6ea', markerLine: 'rgba(120, 104, 86, 0.85)', text: '#4c4038', halo: 'rgba(255, 251, 243, 0.92)',
} as const;

interface ShapePaths { fill?: Path2D; outline?: Path2D; line?: Path2D }

export function createMapRenderer(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')!;
  let model: TabModel | null = null;
  let paths: ShapePaths[] = [];
  let neighbourPaths: { fill: Path2D; outline: Path2D }[] = [];
  let reliefMountains: Path2D | null = null;
  let reliefDeserts: Path2D | null = null;

  function setModel(next: TabModel) {
    model = next;
    paths = next.shapes.map(shape => (shape.lines ? { line: linePath(shape.lines) } : shape.area ? areaPaths(shape.area) : {}));
    neighbourPaths = next.neighbours.map(areaPaths);
    reliefMountains = next.relief ? ringsPath(next.relief.mountains) : null;
    reliefDeserts = next.relief ? ringsPath(next.relief.deserts) : null;
  }

  function resize(cssWidth: number, cssHeight: number, pixelRatio: number) {
    canvas.width = Math.round(cssWidth * pixelRatio);
    canvas.height = Math.round(cssHeight * pixelRatio);
  }

  function labelText(text: string, x: number, y: number, color: string, cssWidth: number, cssHeight: number) {
    context.font = '700 13px system-ui, -apple-system, "Segoe UI", sans-serif';
    const width = context.measureText(text).width;
    const left = Math.max(4, Math.min(x - width / 2, cssWidth - width - 4));
    y = Math.max(16, Math.min(cssHeight - 6, y));
    context.lineJoin = 'round';
    context.lineWidth = 4;
    context.strokeStyle = PALETTE.halo;
    context.strokeText(text, left, y);
    context.fillStyle = color;
    context.fillText(text, left, y);
  }

  function draw(state: DrawState) {
    if (!model) return;
    const { view, style, pixelRatio, reveal } = state;
    const colors = style === 'physical' ? PALETTE.physical : PALETTE.political;
    const unit = 1 / view.scale; // map units per CSS pixel
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = colors.sea;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale * pixelRatio, 0, 0, view.scale * pixelRatio, -view.left * view.scale * pixelRatio, -view.top * view.scale * pixelRatio);

    for (const neighbour of neighbourPaths) { context.fillStyle = colors.neighbour; context.fill(neighbour.fill, 'evenodd'); }
    const landColor = style === 'physical' ? PALETTE.physical.land : model.tab === 'india' ? PALETTE.political.landIndia : PALETTE.political.land;
    context.fillStyle = landColor;
    for (let shape = 0; shape < model.landCount; shape++) { const fill = paths[shape].fill; if (fill) context.fill(fill, 'evenodd'); }
    if (style === 'physical') {
      if (reliefDeserts) { context.fillStyle = PALETTE.physical.deserts; context.fill(reliefDeserts, 'evenodd'); }
      if (reliefMountains) { context.fillStyle = PALETTE.physical.mountains; context.fill(reliefMountains, 'evenodd'); }
    }
    for (const point of model.islandDots) {
      context.beginPath();
      context.arc(point[0], point[1], Math.max(2.2 * unit, 0), 0, Math.PI * 2);
      context.fillStyle = landColor;
      context.fill();
      context.lineWidth = 0.8 * unit;
      context.strokeStyle = colors.outline;
      context.stroke();
    }

    // the reveal's fills sit under the borders
    if (reveal) {
      const pulse = 0.75 + 0.25 * Math.cos(reveal.age * 5);
      if (reveal.wrongShape >= 0 && paths[reveal.wrongShape]?.fill) { context.fillStyle = PALETTE.wrong; context.fill(paths[reveal.wrongShape].fill!, 'evenodd'); }
      const target = reveal.targetShape >= 0 ? model.shapes[reveal.targetShape] : null;
      const targetPaths = reveal.targetShape >= 0 ? paths[reveal.targetShape] : null;
      if (target && targetPaths?.fill) {
        context.globalAlpha = pulse;
        context.fillStyle = target.layer === 0 ? PALETTE.correct : target.isRange ? PALETTE.range : PALETTE.water;
        context.fill(targetPaths.fill, 'evenodd');
        context.globalAlpha = 1;
      }
    }

    for (const neighbour of neighbourPaths) { context.lineWidth = 0.7 * unit; context.strokeStyle = colors.neighbourOutline; context.stroke(neighbour.outline); }
    context.lineWidth = (style === 'physical' ? 0.6 : model.tab === 'india' ? 0.9 : 0.7) * unit;
    context.strokeStyle = colors.outline;
    context.lineJoin = 'round';
    for (let shape = 0; shape < model.landCount; shape++) { const outline = paths[shape].outline; if (outline) context.stroke(outline); }

    // dots for places too small to tap at this zoom
    for (const shape of state.activeMarkers) {
      const marker = model.shapes[shape].marker;
      if (!marker) continue;
      const isTarget = reveal?.targetShape === shape, isWrong = reveal?.wrongShape === shape;
      context.beginPath();
      context.arc(marker[0], marker[1], 4.5 * unit, 0, Math.PI * 2);
      context.fillStyle = isTarget ? PALETTE.correctLine : isWrong ? PALETTE.wrongText : PALETTE.marker;
      context.fill();
      context.lineWidth = 1.2 * unit;
      context.strokeStyle = PALETTE.markerLine;
      context.stroke();
    }

    if (reveal) {
      const target = reveal.targetShape >= 0 ? model.shapes[reveal.targetShape] : null;
      const targetPaths = reveal.targetShape >= 0 ? paths[reveal.targetShape] : null;
      if (targetPaths?.line) {
        context.lineCap = 'round';
        context.lineWidth = 5 * unit; context.strokeStyle = PALETTE.halo; context.stroke(targetPaths.line);
        context.lineWidth = 2.6 * unit; context.strokeStyle = PALETTE.river; context.stroke(targetPaths.line);
      } else if (target && target.layer !== 0 && targetPaths?.outline) {
        context.lineWidth = 1.6 * unit; context.strokeStyle = target.isRange ? PALETTE.rangeLine : PALETTE.waterLine; context.stroke(targetPaths.outline);
      } else if (target && targetPaths?.outline) {
        context.lineWidth = 1.8 * unit; context.strokeStyle = PALETTE.correctLine; context.stroke(targetPaths.outline);
      }
      if (reveal.targetPoint) {
        const [x, y] = reveal.targetPoint;
        if (reveal.toleranceUnits) {
          context.beginPath(); context.arc(x, y, reveal.toleranceUnits, 0, Math.PI * 2);
          context.setLineDash([4 * unit, 3 * unit]); context.lineWidth = 1.2 * unit; context.strokeStyle = PALETTE.correctLine; context.stroke(); context.setLineDash([]);
        }
        context.beginPath(); context.arc(x, y, 5.5 * unit, 0, Math.PI * 2);
        context.fillStyle = PALETTE.correctLine; context.fill();
        context.lineWidth = 2 * unit; context.strokeStyle = '#ffffff'; context.stroke();
      }
      // the tap
      const [tapX, tapY] = reveal.tap;
      context.beginPath(); context.arc(tapX, tapY, 4.5 * unit, 0, Math.PI * 2);
      context.fillStyle = reveal.correct ? PALETTE.correctLine : PALETTE.wrongText; context.fill();
      context.lineWidth = 1.6 * unit; context.strokeStyle = '#ffffff'; context.stroke();

      // labels, in screen space
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      const anchor = reveal.labelAnchor ?? reveal.targetPoint ?? (target?.label ?? target?.marker) ?? (target?.lines ? [target.lines[0][0], target.lines[0][1]] as [number, number] : reveal.tap);
      const [labelX, labelY] = toScreen(view, anchor[0], anchor[1]);
      labelText(reveal.targetLabel, labelX, labelY - 12, PALETTE.correctLine, state.cssWidth, state.cssHeight);
      if (reveal.tapLabel) {
        const [x, y] = toScreen(view, tapX, tapY);
        labelText(reveal.tapLabel, x, y + 22, PALETTE.wrongText, state.cssWidth, state.cssHeight);
      }
    }
  }

  return { setModel, resize, draw };
}
export type MapRenderer = ReturnType<typeof createMapRenderer>;
