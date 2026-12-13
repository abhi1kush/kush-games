import { useEffect, useState } from 'react';
import { MuteButton, useSharedMute } from '../sharedSound';
import { PlayMode } from './PlayMode';
import { SolveMode } from './SolveMode';
import { hasWebGl } from './useCubeView';
import '../shared.css';
import './rubikscube.css';

type Mode = 'play' | 'solve';

export default function RubiksCubeScreen() {
  const [mode, setMode] = useState<Mode>('play');
  /** Solve mode is built the first time it is opened, then kept (so a half-done scan survives switching tabs). */
  const [hasOpenedSolve, setHasOpenedSolve] = useState(false);
  const [isWebGlAvailable] = useState(hasWebGl);
  const { isMuted, isMutedRef, toggleMute } = useSharedMute();

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (event.key.toLowerCase() === 'm') toggleMute();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [toggleMute]);

  const open = (next: Mode) => { setMode(next); if (next === 'solve') setHasOpenedSolve(true); };

  return (
    <div className="game-shell rubiks" data-testid="rubiks-cube" data-mode={mode}>
      <div className="rubiks-top">
        <div className="rubiks-tabs" role="tablist" aria-label="Mode">
          <button type="button" role="tab" aria-selected={mode === 'play'} className={mode === 'play' ? 'is-selected' : ''} onClick={() => open('play')} data-testid="rubiks-tab-play">🧩 Play</button>
          <button type="button" role="tab" aria-selected={mode === 'solve'} className={mode === 'solve' ? 'is-selected' : ''} onClick={() => open('solve')} data-testid="rubiks-tab-solve">📷 Solve my cube</button>
        </div>
        <MuteButton isMuted={isMuted} onToggle={toggleMute} className="rubiks-mute" />
      </div>
      {!isWebGlAvailable ? (
        <p className="rubiks-banner rubiks-banner--problem" data-testid="rubiks-no-webgl">This browser can’t show 3D graphics (WebGL is off or not supported), so the cube can’t be drawn.</p>
      ) : (
        <>
          <div className="rubiks-mode" hidden={mode !== 'play'}><PlayMode isActive={mode === 'play'} isMutedRef={isMutedRef} /></div>
          {hasOpenedSolve && <div className="rubiks-mode" hidden={mode !== 'solve'}><SolveMode isActive={mode === 'solve'} isMutedRef={isMutedRef} /></div>}
        </>
      )}
    </div>
  );
}
