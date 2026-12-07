// The Dennav tutorial's engine: plays and analyses positions and generates checked example boards.
import { NavigationGame, DEFAULT_SETTINGS, type NavigationSettings, type Scene } from '../navigation/game';
import { EMPTY, NaviBoard, type Run, type Target } from '../navigation/logic';
import { readBoardCode } from '../navigation/create';
import { Random } from '../../core/random';

export const RINGS = 4;
/** Ring indices count from the outside, as in the game: 3 is the innermost ring. */
export const INNER = 3, MIDDLE = 2, TOP = 1, EXTRA = 0;
/** The player's ring numbers: ring 1 is the innermost, ring 4 the extra outer ring. */
export const ringName = (ring: number): string => `ring ${RINGS - ring}`;

export const SETTINGS: NavigationSettings = { ...DEFAULT_SETTINGS, mode: 'ww-test', extraRing: true, wildTargets: true, timerMs: 0, clears: false, dismissDelayMs: 0, slowDrop: true, create: true };

export interface Position { cells: number[]; targets: Target[]; entry: { colour: number; octant: number } }
export type Action = { kind: 'rotate'; ring: number; clockwise: boolean } | { kind: 'drop' };

export function readPosition(code: string): Position {
  const read = readBoardCode(code);
  if (!read || read.rings !== RINGS) throw new Error(`Bad board: ${code}`);
  return { cells: read.cells, targets: read.targets, entry: read.entry };
}
export function positionCode(p: Position): string {
  const cells = p.cells.map((c) => (c === EMPTY ? '.' : String(c))).join('');
  const targets = p.targets.map((t) => `${t.ring}${t.octant}${t.wild ? '*' : t.colour}`).join(',');
  return `N${RINGS}:${cells}:${targets}:${p.entry.colour}${p.entry.octant}`;
}
export const clonePosition = (p: Position): Position => ({ cells: [...p.cells], targets: p.targets.map((t) => ({ ...t })), entry: { ...p.entry } });

/** A game with the position on it, as Freeplay plays a painted board. */
export function gameAt(p: Position, seed = 1): NavigationGame {
  const game = new NavigationGame(SETTINGS, seed);
  p.cells.forEach((c, i) => { game.board.cells[i] = c; });
  game.targets = p.targets.map((t) => ({ ...t }));
  game.entry = { ...p.entry };
  return game;
}
export function positionOf(game: NavigationGame): Position {
  return { cells: [...game.board.cells], targets: game.targets.map((t) => ({ ...t })), entry: { ...game.entry } };
}
export function act(game: NavigationGame, action: Action): Scene[] {
  return action.kind === 'drop' ? game.drop() : game.rotate(action.ring, action.clockwise);
}

/** One clear in a chain: a pass of star runs, or the constellation charted. */
export interface Link {
  kind: 'run' | 'target';
  chain: number;
  runs: Run[];
  /** Targets this pass turned wild. */
  wilded: Target[];
  /** After a constellation was charted in the same move (a cascade). */
  afterChart: boolean;
  scene: Scene;
}
export interface Outcome {
  links: Link[];
  /** The chain the (first) constellation was charted in: 1 single, 2 double, 3 triple, 4 bingo, 5 donkey, 6+ vegas. */
  charted: number | null;
  /** The constellation dealt after charting starts with its inner targets wild. */
  nextInnerWild: boolean;
  after: Position;
}

function boardOf(cells: number[]): NaviBoard {
  const board = new NaviBoard(RINGS, 4, 1, true);
  cells.forEach((c, i) => { board.cells[i] = c; });
  return board;
}

/** Reads a move's scenes back into the links of its chain. */
export function outcome(scenes: Scene[], after: Position): Outcome {
  const links: Link[] = [];
  let previous: Target[] | null = null, charted: number | null = null;
  for (const scene of scenes) {
    if (scene.clear) {
      if (scene.clear.kind === 'target') {
        if (charted === null) charted = scene.clear.chain;
        links.push({ kind: 'target', chain: scene.clear.chain, runs: [], wilded: [], afterChart: charted !== null && links.some((l) => l.kind === 'target'), scene });
      } else {
        const runs = boardOf(scene.cells).findRuns();
        const before = previous ?? scene.targets;
        const wilded = scene.targets.filter((t) => t.wild && !before.some((b) => b.ring === t.ring && b.octant === t.octant && b.wild));
        links.push({ kind: 'run', chain: scene.clear.chain, runs, wilded, afterChart: charted !== null, scene });
      }
    }
    previous = scene.targets;
  }
  const inner = after.targets.filter((t) => t.ring === INNER);
  return { links, charted, nextInnerWild: charted !== null && inner.length > 0 && inner.every((t) => t.wild), after };
}

export function play(p: Position, action: Action): Outcome {
  const game = gameAt(p);
  const scenes = act(game, action);
  return outcome(scenes, positionOf(game));
}

export const horizontalIn = (link: Link | undefined, ring: number): boolean => !!link && link.runs.some((r) => r.direction === 0 && r.ring === ring);
/** A vertical run through rings 1, 2 and 3 (from the innermost ring out). */
export const verticalThroughInner = (link: Link | undefined): boolean => !!link && link.runs.some((r) => r.direction === 1 && r.ring === INNER && r.length >= 3);
export const chainName = (chain: number): string => chain >= 6 ? `Vegas${chain > 6 ? ` ${chain - 5}` : ''}` : ['', 'Single', 'Double', 'Triple', 'Bingo', 'Donkey'][chain];

/** Whether the position could be on the board waiting for a move: settled, no runs, not yet charted. */
export function settled(p: Position): boolean {
  const game = gameAt(p);
  return !game.unsettled && game.targets.length > 0;
}

/** Moves the next star over a free column if it would land on a star (and booch). */
export function freeEntry(p: Position, rng?: Random): Position {
  if (p.cells[p.entry.octant] === EMPTY) return p;
  const free = [0, 1, 2, 3, 4, 5, 6, 7].filter((o) => p.cells[o] === EMPTY);
  if (free.length) p.entry.octant = free[rng ? rng.integer(0, free.length - 1) : 0];
  return p;
}

const INNER_CELLS = [0, 1, 2, 3, 4, 5, 6, 7].map((o) => INNER * 8 + o);

/** How many stars of each colour ring 1 holds. */
export function innerCounts(cells: number[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const cell of INNER_CELLS) if (cells[cell] !== EMPTY) counts.set(cells[cell], (counts.get(cells[cell]) ?? 0) + 1);
  return counts;
}

/**
 * Whether ring 1 is laid out as the first bag (two of each of the five colours) builds it for a
 * donkey: three pairs side by side, then the two leftover colours next to each other (A A B B C C D E).
 */
export function innerFromBag(p: Position): boolean {
  const ring = INNER_CELLS.map((cell) => p.cells[cell]);
  if (ring.includes(EMPTY)) return false;
  const counts = [...innerCounts(p.cells).values()].sort();
  if (counts.join() !== '1,1,2,2,2') return false;
  // Every colour's stars sit together, so going round the ring the colour changes exactly five times,
  // and the two leftover colours are neighbours.
  if (ring.filter((c, o) => c !== ring[(o + 1) % 8]).length !== 5) return false;
  const counts1 = innerCounts(p.cells);
  return ring.some((c, o) => counts1.get(c) === 1 && counts1.get(ring[(o + 1) % 8]) === 1);
}

/** Whether the constellation is the one Dennav deals after the opening: 3 targets in ring 1, 2 in ring 2, 1 in ring 3. */
export function dealtConstellation(p: Position): boolean {
  return [0, 1, 2, 3].map((ring) => p.targets.filter((t) => t.ring === ring).length).join() === '0,1,2,3';
}

// --- Making new examples ---------------------------------------------------------------------

/** Turns every ring by `steps` octants and optionally mirrors the board, keeping the move the same move. */
export function transform(p: Position, action: Action, steps: number, mirror: boolean, colours: number[]): { position: Position; action: Action } {
  const octant = (o: number) => ((mirror ? 8 - o : o) + steps + 16) % 8;
  const cells = Array<number>(RINGS * 8).fill(EMPTY);
  for (let ring = 0; ring < RINGS; ring++) for (let o = 0; o < 8; o++) {
    const c = p.cells[ring * 8 + o];
    cells[ring * 8 + octant(o)] = c === EMPTY ? EMPTY : colours[c];
  }
  const targets = p.targets.map((t) => ({ ...t, octant: octant(t.octant), colour: colours[t.colour] }));
  const entry = { colour: colours[p.entry.colour], octant: octant(p.entry.octant) };
  return { position: { cells, targets, entry }, action: action.kind === 'rotate' && mirror ? { ...action, clockwise: !action.clockwise } : action };
}

export function shuffle<T>(rng: Random, items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = rng.integer(0, i); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** The top star of each column can change colour, go, or have one more put on it; a target can move round its ring or change colour. */
function mutate(rng: Random, p: Position): Position {
  const next = clonePosition(p);
  const kind = rng.integer(0, 5);
  const octant = rng.integer(0, 7);
  const column = [0, 1, 2, 3].map((ring) => next.cells[ring * 8 + octant]);
  const top = column.findIndex((c) => c !== EMPTY);
  if (kind <= 1) {
    // Recolour any star.
    const filled = next.cells.map((c, i) => c === EMPTY ? -1 : i).filter((i) => i >= 0);
    if (filled.length) next.cells[filled[rng.integer(0, filled.length - 1)]] = rng.integer(0, 4);
  } else if (kind === 2) {
    if (top >= 0) next.cells[top * 8 + octant] = EMPTY;
  } else if (kind === 3) {
    const ring = top === -1 ? RINGS - 1 : top - 1;
    if (ring >= 1) next.cells[ring * 8 + octant] = rng.integer(0, 4);
  } else if (kind === 4) {
    const t = next.targets[rng.integer(0, next.targets.length - 1)];
    if (!next.targets.some((u) => u !== t && u.ring === t.ring && u.octant === octant)) t.octant = octant;
    // A moved target that isn't wild takes the colour of the star it moved onto half the time, so it stays filled.
    const star = next.cells[t.ring * 8 + t.octant];
    if (!t.wild && star !== EMPTY && rng.integer(0, 1)) t.colour = star;
  } else {
    const t = next.targets[rng.integer(0, next.targets.length - 1)];
    if (!t.wild) t.colour = rng.integer(0, 4);
  }
  return next;
}

export interface Example { position: Position; action: Action }

/**
 * A fresh example of a strategy from one of its seed boards: new colours, turned and maybe mirrored,
 * then reshuffled one change at a time, keeping only changes after which the move still sets off
 * the same strategy.
 */
export function generate(seed: Example, accepts: (o: Outcome) => boolean, rng: Random, keep?: (p: Position) => boolean, changes = 60): Example {
  const colours = shuffle(rng, [0, 1, 2, 3, 4]);
  const base = transform(seed.position, seed.action, rng.integer(0, 7), rng.integer(0, 1) === 1, colours);
  let position = base.position;
  const ok = (p: Position) => (!keep || keep(p)) && settled(p) && accepts(play(p, base.action));
  if (!ok(position)) return { position: seed.position, action: seed.action };
  for (let i = 0, accepted = 0; i < changes * 6 && accepted < changes; i++) {
    const next = mutate(rng, position);
    if (ok(next)) { position = next; accepted++; }
  }
  return { position: freeEntry(position, rng), action: base.action };
}

// --- Spot the mistake ---------------------------------------------------------------------------

export interface Mistake extends Example {
  /** The cell (ring * 8 + octant) holding the wrong star, and the colour that works there. */
  cell: number;
  fix: number;
  /** What the move does with the wrong star: charts lower, or doesn't set the strategy off at all. */
  result: Outcome;
}

/** Recolours one star so the strategy breaks or charts lower, keeping the board one the game could show. */
export function makeMistake(example: Example, accepts: (o: Outcome) => boolean, rng: Random, keep?: (p: Position) => boolean): Mistake | null {
  const good = play(example.position, example.action);
  const options: Mistake[] = [];
  example.position.cells.forEach((colour, cell) => {
    if (colour === EMPTY) return;
    for (let other = 0; other < 5; other++) {
      if (other === colour) continue;
      const position = clonePosition(example.position);
      position.cells[cell] = other;
      if ((keep && !keep(position)) || !settled(position)) continue;
      const result = play(position, example.action);
      if (accepts(result)) continue;
      // A mistake should spoil the move, not make it better.
      if ((result.charted ?? 0) > (good.charted ?? 0)) continue;
      options.push({ position, action: example.action, cell, fix: colour, result });
    }
  });
  if (!options.length) return null;
  // Prefer stars the chain actually uses: ones that clear or fill a target in the working move.
  const used = new Set(good.links.flatMap((l) => l.scene.clear?.cells.map((c) => c.ring * 8 + c.octant) ?? []));
  const key = options.filter((m) => used.has(m.cell));
  const pool = key.length && rng.integer(0, 3) ? key : options;
  return pool[rng.integer(0, pool.length - 1)];
}

/**
 * The stars, by their cell before the move, whose clears make the chain: every clear before the
 * constellation charts, and a cascade after it only if it charges the next constellation (its inner
 * targets start wild, or a fourth inner target joins). Follows each star through the move's turn, falls and clears.
 */
export function runStars(p: Position, action: Action): number[] {
  return [...new Set(linkStars(p, action).filter((l) => l.counts).flatMap((l) => l.cells))];
}

/**
 * For each clear a move sets off, the stars it takes, as cells of the board before the move, and
 * whether it matters to the chain: every clear before charting, and a cascade after it only when it
 * charges the next constellation.
 */
export function linkStars(p: Position, action: Action): { link: Link; cells: number[]; counts: boolean }[] {
  const game = gameAt(p);
  const scenes = act(game, action);
  const links = outcome(scenes, positionOf(game)).links;
  const ids = p.cells.map((c, i) => (c === EMPTY ? -1 : i));
  const result: { link: Link; cells: number[]; counts: boolean }[] = [];
  let previous: Target[] = p.targets;
  for (const scene of scenes) {
    if (scene.rotation) {
      const { ring, clockwise } = scene.rotation;
      const row = ids.slice(ring * 8, ring * 8 + 8);
      for (let i = 0; i < 8; i++) ids[ring * 8 + i] = row[(i + (clockwise ? 1 : 7)) % 8];
    }
    for (const f of scene.falls ?? []) { ids[f.ring * 8 + f.octant] = ids[f.from * 8 + f.octant]; ids[f.from * 8 + f.octant] = -1; }
    if (scene.clear) {
      const link = links.find((l) => l.scene === scene);
      const cells: number[] = [];
      for (const c of scene.clear.cells) {
        const id = ids[c.ring * 8 + c.octant];
        if (id >= 0) cells.push(id);
        ids[c.ring * 8 + c.octant] = -1;
      }
      if (link && scene.clear.kind === 'run') result.push({ link, cells, counts: !link.afterChart || charges(previous, scene.targets) });
    }
    previous = scene.targets;
  }
  return result;
}

/** Whether a cascade charged the new constellation: its inner targets went wild, or a fourth inner target joined. */
function charges(before: Target[], after: Target[]): boolean {
  const innerWild = (ts: Target[]) => ts.some((t) => t.ring === INNER) && ts.filter((t) => t.ring === INNER).every((t) => t.wild);
  return after.length > before.length || (innerWild(after) && !innerWild(before));
}

/** Whether a clear of `cells` would turn a target wild: the target is in or beside one of them, in its ring or the next ring. */
export const besideClear = (t: Target, cells: number[]): boolean =>
  cells.some((c) => {
    const ring = Math.floor(c / 8), octant = c % 8;
    return (t.ring === ring && (t.octant === octant || Math.abs(((t.octant - octant + 12) % 8) - 4) === 1)) || (t.octant === octant && Math.abs(t.ring - ring) === 1);
  });

/** Ring 1 cells from `start` round `length` octants anticlockwise. */
export const innerRun = (start: number, length = 3): number[] => Array.from({ length }, (_, k) => INNER * 8 + (start + k) % 8);
/** The targets a ring 1 clear of `cells` would turn wild (those not wild already). */
export const wildedBy = (targets: Target[], cells: number[]): Target[] => targets.filter((t) => !t.wild && besideClear(t, cells));
/** The most targets a ring 1 horizontal of three could turn wild on this constellation, and where. */
export function bestHorizontals(targets: Target[]): { wild: number; starts: number[] } {
  const counts = Array.from({ length: 8 }, (_, start) => wildedBy(targets, innerRun(start)).length);
  const wild = Math.max(...counts);
  return { wild, starts: counts.flatMap((c, start) => (c === wild ? [start] : [])) };
}
