import { BOOCH_BOARD, START_BOARD, TRIPLE_BOARD, type Line, type Times } from './plan';

export interface Strategy {
  line: Line;
  bingo?: Line;
  sharedSteps: number;
}

/** A valid opportunistic finish belongs to its plan even when it isn't a top-three standalone line. */
export function addBingoFinishes(lines: Line[], need: number, times: Times, limit: number): Line[] {
  const result = [...lines];
  for (const line of lines) {
    if (line.steps.at(-2)?.move !== 'Triple' || line.steps.at(-1)?.move !== 'Single') continue;
    const prefix = line.steps.slice(0, -2);
    const last = prefix.at(-1);
    const starting = !last || last.move === 'Booch';
    const duration = starting ? times.bingo : (times.consecutive?.bingo ?? times.bingo);
    if (duration <= 0) continue;
    const board = !last ? START_BOARD
      : ['Booch', 'Double', 'Cascade single', 'Single'].includes(last.move) ? BOOCH_BOARD : TRIPLE_BOARD;
    const t = (last?.t ?? 0) + duration;
    const pts = (last?.pts ?? 0) + 4 * board;
    if (t > limit || pts < need) continue;
    if (result.some((candidate) => isBingoAlternative(line, candidate))) continue;
    const steps = [...prefix, { what: 'Bingo', move: 'Bingo', t, pts }];
    const totals = new Map<string, number>();
    const seen = new Map<string, number>();
    for (const step of steps) totals.set(step.move, (totals.get(step.move) ?? 0) + 1);
    result.push({ ...line, t, pts, steps: steps.map((step) => {
      const n = (seen.get(step.move) ?? 0) + 1;
      seen.set(step.move, n);
      const name = step.move === 'Cascade single' ? 'Cascade' : step.move;
      return { ...step, what: totals.get(step.move)! > 1 ? `${name} ${n}` : name };
    }) });
  }
  return result.sort((a, b) => a.t - b.t || b.pts - a.pts);
}

/** Pair a Triple–Single finish with a Bingo finish played after exactly the same prefix. */
export function groupStrategies(lines: Line[]): Strategy[] {
  const paired = new Set<Line>();
  const groups: Strategy[] = [];
  for (const line of lines) {
    if (paired.has(line)) continue;
    const fallback = line.steps.at(-2)?.move === 'Triple' && line.steps.at(-1)?.move === 'Single'
      ? line
      : lines.find((candidate) => !paired.has(candidate) && isBingoAlternative(candidate, line));
    const bingo = fallback && (fallback === line
      ? lines.find((candidate) => !paired.has(candidate) && isBingoAlternative(fallback, candidate))
      : line);
    if (fallback && bingo) {
      paired.add(fallback);
      paired.add(bingo);
      groups.push({ line: fallback, bingo, sharedSteps: fallback.steps.length - 2 });
    } else {
      paired.add(line);
      groups.push({ line, sharedSteps: 0 });
    }
  }
  return groups;
}

function isBingoAlternative(fallback: Line, bingo: Line): boolean {
  const prefix = fallback.steps.length - 2;
  return prefix >= 0 && fallback.steps.at(-2)?.move === 'Triple' && fallback.steps.at(-1)?.move === 'Single'
    && bingo.steps.length === prefix + 1 && bingo.steps.at(-1)?.move === 'Bingo'
    && fallback.steps.slice(0, prefix).every((step, i) => {
      const other = bingo.steps[i];
      return step.move === other.move && step.t === other.t && step.pts === other.pts;
    });
}
