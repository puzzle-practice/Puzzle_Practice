import type { Line } from './plan';

const SHORT_MOVES: Record<string, string> = {
  Booch: 'B',
  'Cascade single': 'CS',
  Single: 'S',
  Double: 'D',
  Triple: 'T',
  Bingo: 'Bg',
  Donkey: 'Dk',
  Vegas: 'V',
};

export const shortMove = (move: string): string => SHORT_MOVES[move] ?? move;

export interface NotationPart {
  text: string;
  title: string;
  booch: boolean;
}

/** Compact counts, with mixed Triple/Bingo runs grouped only where their order is interchangeable. */
export function compactLine(line: Line, start = 0, stop = line.steps.length): NotationPart[] {
  const parts: NotationPart[] = [];
  const add = (move: string, count: number) => {
    parts.push({ text: `${count > 1 ? count : ''}${shortMove(move)}`,
      title: `${count} ${move}${count > 1 ? (move === 'Vegas' ? 'es' : 's') : ''}`, booch: move === 'Booch' });
  };
  const mixed = (move: string) => move === 'Triple' || move === 'Bingo';
  for (let i = start; i < stop;) {
    const move = line.steps[i].move;
    let end = i + 1;
    while (end < stop && (mixed(move) ? mixed(line.steps[end].move) : line.steps[end].move === move)) end++;
    const run = line.steps.slice(i, end);
    let bingos = run.filter((s) => s.move === 'Bingo').length;
    let count = run.length;
    if (mixed(move) && bingos > 0 && bingos < count) {
      // The opener scores from a different board and uses a starting timing after a Booch.
      // A Triple/Bingo run is freely reorderable only after a clear that left a dirty 4-2-1.
      const previous = line.steps[i - 1]?.move;
      if (!['Triple', 'Bingo', 'Donkey', 'Vegas'].includes(previous)) {
        add(move, 1);
        count--;
        if (move === 'Bingo') bingos--;
      }
      if (bingos > 0 && bingos < count) {
        parts.push({ text: `${count}TB(${bingos})`,
          title: `${count - bingos} Triple${count - bingos > 1 ? 's' : ''}, ${bingos} Bingo${bingos > 1 ? 's' : ''} (any order)`, booch: false });
      } else {
        add(bingos ? 'Bingo' : 'Triple', count);
      }
    } else {
      add(move, count);
    }
    i = end;
  }
  return parts;
}
