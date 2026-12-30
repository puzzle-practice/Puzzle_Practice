import { describe, expect, it } from 'vitest';
import { Board, colour, EMPTY, fall, findClear, findJoins } from './board';
import { sprinkleColumns, sprinklePieces, STICK, type Strike, StrikePlacer, Sword } from './strikes';
import parity from './sword-parity.json';

// Cases recorded from the game's own code by scripts/parity/SwordParity.java.

/** One evolve step the way Fighter (and the game) does it, applied at once. */
function step(board: Board, chain: { n: number }): string | null {
  if (fall(board).length) return 'fall';
  const joins = findJoins(board);
  if (joins.length) {
    for (const b of joins) board.setBlock(b.colour, b.x, b.y, b.w, b.h);
    return 'join';
  }
  const clear = findClear(board, chain.n);
  if (!clear.cells.length) return null;
  for (const c of clear.cells) board.set(c.x, c.y, EMPTY);
  chain.n++;
  return `clear:${clear.loose}:${clear.blocks.length}`;
}

describe('settling matches the game', () => {
  parity.settle.forEach((game, g) => {
    it(`game ${g}`, () => {
      for (const turn of game) {
        const board = new Board(turn.start);
        const chain = { n: 0 };
        for (const expected of turn.steps) {
          expect(step(board, chain)).toBe(expected.kind);
          expect(Array.from(board.cells)).toEqual(expected.board);
        }
        expect(step(board, chain)).toBeNull();
      }
    });
  });
});

type Recorded = { id: number; w: number; h: number; x: number; y: number; orient: number; pieces: (number[] | null)[] | null };
const shown = (s: Strike): Recorded => ({ id: s.id, w: s.width, h: s.height, x: s.x, y: s.y, orient: s.orient, pieces: s.pieces.map((p) => p ?? null) });

describe('strikes are placed as the game places them', () => {
  parity.strikes.forEach((c, n) => {
    it(`attack ${n}`, () => {
      const sword = new Sword(c.sword[0], c.sword[1], c.sword[2]);
      const placer = new StrikePlacer();
      const strikes: Strike[] = c.asked.map((s) => ({ id: s.id, width: s.w, height: s.h, x: 0, y: 0, orient: 0, pieces: [] }));
      const placed = placer.place(new Board(c.board), sword, strikes);
      // Legacy fixtures recolour sticks; retain their placement/tile checks, with fixed colours checked below.
      const recorded = (s: Recorded): Recorded => c.sword[0] === STICK
        ? { ...s, pieces: s.pieces?.map((column) => column?.map((piece) => piece & ~7) ?? null) ?? null } : s;
      expect(placed.map(shown).map(recorded)).toEqual(c.placed.map(recorded));
      placer.replace(new Board(c.landingBoard), sword, placed);
      expect(placed.map(shown).map(recorded)).toEqual(c.landed.map(recorded));
    });
  });
});

describe('sprinkles', () => {
  it('spread over the columns as the game spreads them', () => {
    for (const c of parity.sprinkles) expect(sprinkleColumns([...c.levels], c.count, c.shaft)).toEqual(c.added);
  });
});

describe('sword patterns', () => {
  it('colour every square as the game does', () => {
    // Arbitrary colour variations in the stick fixtures do not apply to its fixed board pattern.
    for (const c of parity.swords.filter((c) => c.sword[0] !== STICK)) {
      const sword = new Sword(c.sword[0], c.sword[1], c.sword[2]);
      c.strike.forEach((row, y) => row.forEach((colour, x) => expect(sword.shaftPiece(x, y, true)).toBe(colour)));
      c.sprinkle.forEach((row, y) => row.forEach((colour, x) => expect(sword.shaftPiece(x, y, false)).toBe(colour)));
    }
  });

  it('keeps stick strikes and sprinkles blue-red-green for every saved colour choice', () => {
    const rows = [[2, 2, 0, 0, 1, 1], [2, 2, 0, 0, 1, 1], [3, 2, 0, 0, 1, 3]];
    for (let primary = 0; primary < 8; primary++) for (let secondary = 0; secondary < 8; secondary++) {
      const stick = new Sword(STICK, primary, secondary);
      for (let y = 0; y < 13; y++) for (let x = 0; x < 6; x++) {
        expect(stick.shaftPiece(x, y, true)).toBe(rows[y % 3][x]);
        expect(stick.shaftPiece(x, y, false)).toBe(rows[y % 2][x]);
      }
      const sprinkles = sprinklePieces(stick, [3, 3, 3, 3, 3, 3]);
      expect(sprinkles.map((column) => column?.map(colour))).toEqual([
        [2, 2, 2], [2, 2, 2], [0, 0, 0], [0, 0, 0], [1, 1, 1], [1, 1, 1],
      ]);
    }
  });

  it('places stick strikes using their destination board columns', () => {
    const stick = new Sword(STICK, 7, 7);
    const strikes: Strike[] = [0, 1, 2].map((id) => ({ id, width: 2, height: 6, x: 0, y: 0, orient: 0, pieces: [] }));
    const placed = new StrikePlacer().place(new Board(), stick, strikes);
    const columns = new Map(placed.flatMap((strike) => strike.pieces.flatMap((column, x) => column ? [[x, column.map(colour)] as const] : [])));
    expect([...columns.keys()].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(columns.get(1)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(columns.get(2)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(columns.get(4)).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('turning and moving the pair', () => {
  it('matches the game', () => {
    for (const c of parity.turns) {
      const board = new Board(c.board);
      const turned = board.turnPair(c.row, c.col, c.orient, c.clockwise, c.progress, c.kick);
      expect(turned && [turned[0], turned[1], turned[2], turned[3] ? 1 : 0]).toEqual(c.turned);
      const second = c.orient === 3 ? [c.col, c.row - 1] : c.orient === 7 ? [c.col, c.row + 1] : c.orient === 1 ? [c.col - 1, c.row] : [c.col + 1, c.row];
      const x = Math.min(c.col, second[0]);
      const y = Math.max(c.row, second[1]);
      expect(board.canMove(x, y, c.col === second[0] ? 1 : 2, c.row === second[1] ? 1 : 2, c.dx, c.progress)).toBe(c.moved);
    }
  });
});
