import { describe, expect, it } from 'vitest';
import { compactLine, shortMove } from './notation';
import type { Line } from './plan';

const line = (...moves: string[]): Line => ({
  t: 0, pts: 0, booch: moves[0] === 'Booch', special: false,
  steps: moves.map((move) => ({ what: move, move, t: 0, pts: 0 })),
});
const text = (...moves: string[]) => compactLine(line(...moves)).map((p) => p.text).join(' ');

describe('compact dnav notation', () => {
  it('uses distinct abbreviations for every move', () => {
    expect(['Booch', 'Cascade single', 'Single', 'Double', 'Triple', 'Bingo', 'Donkey', 'Vegas'].map(shortMove))
      .toEqual(['B', 'CS', 'S', 'D', 'T', 'Bg', 'Dk', 'V']);
    expect(text('Booch', 'Donkey', 'Donkey', 'Cascade single', 'Single')).toBe('B 2Dk CS S');
    expect(compactLine(line('Booch', 'Bingo')).map((p) => p.booch)).toEqual([true, false]);
  });

  it.each([
    ['Triple', 'Triple', 'Bingo'],
    ['Triple', 'Bingo', 'Triple'],
    ['Bingo', 'Triple', 'Triple'],
  ])('groups a reorderable dirty-board run: %s, %s, %s', (...moves) => {
    expect(text('Donkey', ...moves)).toBe('Dk 3TB(1)');
    expect(compactLine(line('Donkey', ...moves))[1].title).toBe('2 Triples, 1 Bingo (any order)');
  });

  it('keeps order-sensitive openers separate at session start and after Booch', () => {
    expect(text('Triple', 'Triple', 'Bingo')).toBe('T 2TB(1)');
    expect(text('Booch', 'Triple', 'Triple', 'Bingo')).toBe('B T 2TB(1)');
    expect(text('Booch', 'Bingo', 'Triple', 'Triple')).toBe('B Bg 2T');
    expect(text('Double', 'Triple', 'Triple', 'Bingo')).toBe('D T 2TB(1)');
  });

  it('does not merge across Booches, singles or doubles', () => {
    expect(text('Donkey', 'Triple', 'Bingo', 'Booch', 'Triple', 'Bingo', 'Cascade single', 'Triple', 'Bingo'))
      .toBe('Dk 2TB(1) B T Bg CS T Bg');
    expect(text('Donkey', 'Triple', 'Bingo', 'Double', 'Triple', 'Bingo')).toBe('Dk 2TB(1) D T Bg');
  });

  it('counts pure runs without introducing mixed-group notation', () => {
    expect(text('Booch', 'Triple', 'Triple', 'Triple', 'Single')).toBe('B 3T S');
    expect(text('Bingo', 'Bingo')).toBe('2Bg');
    expect(text('Vegas', 'Vegas')).toBe('2V');
    expect(compactLine(line())).toEqual([]);
    expect(compactLine(line('Donkey', 'Triple', 'Bingo'), 1).map((p) => p.text)).toEqual(['2TB(1)']);
  });
});
