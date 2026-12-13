import { FACES, type Face } from './cubeModel';

/** Where each face sits on the net (column, row), in face-sized blocks. */
const NET_PLACES: Record<Face, [number, number]> = { U: [1, 0], L: [0, 1], F: [1, 1], R: [2, 1], B: [3, 1], D: [1, 2] };
const FACE_TITLES: Record<Face, string> = { U: 'Top', L: 'Left', F: 'Front', R: 'Right', B: 'Back', D: 'Bottom' };

/**
 * The cube unfolded (top above front; left, front, right, back in a row; bottom below front). Tap a sticker to
 * select it; centres can't be changed (they decide which colour belongs to which face).
 */
export function CubeNet({ facelets, colors, colorNames, selected, onSelect, unsure = [], highlighted = [], testId = 'cube-net' }: {
  facelets: string;
  colors: Record<Face, string>;
  colorNames: Record<Face, string>;
  selected: number | null;
  onSelect: (index: number) => void;
  unsure?: boolean[];
  highlighted?: number[];
  testId?: string;
}) {
  return (
    <div className="cube-net" data-testid={testId}>
      {FACES.map((face, faceIndex) => {
        const [column, row] = NET_PLACES[face];
        return (
          <div key={face} className="cube-net__face" style={{ gridColumn: column + 1, gridRow: row + 1 }} aria-label={`${FACE_TITLES[face]} face`}>
            {Array.from({ length: 9 }, (_, cell) => {
              const index = faceIndex * 9 + cell;
              const letter = facelets[index] as Face | '?';
              const isCentre = cell === 4;
              const name = letter === '?' ? 'not set' : colorNames[letter];
              const classes = ['cube-net__sticker'];
              if (letter === '?') classes.push('is-empty');
              if (selected === index) classes.push('is-selected');
              if (unsure[index]) classes.push('is-unsure');
              if (highlighted.includes(index)) classes.push('is-flagged');
              if (isCentre) classes.push('is-centre');
              return (
                <button key={cell} type="button" className={classes.join(' ')} disabled={isCentre}
                  style={{ background: letter === '?' ? undefined : colors[letter] }}
                  onClick={() => onSelect(index)} data-testid={`net-sticker-${index}`} data-letter={letter}
                  aria-label={`${FACE_TITLES[face]} face, row ${Math.floor(cell / 3) + 1}, column ${(cell % 3) + 1}: ${name}${isCentre ? ' (centre)' : ''}`}>
                  {isCentre ? <span className="cube-net__face-title">{FACE_TITLES[face]}</span> : null}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
