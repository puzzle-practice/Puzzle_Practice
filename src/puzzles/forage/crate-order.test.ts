import { describe, expect, it } from 'vitest';
import fixtures from './crate-order-parity.json';
import { CRATE_SIZES, HEIGHT, isCrateAnchor, makeCrate, WIDTH } from './board';
import { Forage } from './engine';

function collection(widths: number[], sorted: boolean): Forage {
  const game = new Forage(42, {}, 8, false, false, false, 1, false, sorted);
  const cells = Array.from({ length: WIDTH * HEIGHT }, (_, i) => (i % WIDTH + 2 * Math.floor(i / WIDTH)) % 5);
  let x = 0;
  widths.forEach((width, key) => {
    const size = width - 1, height = CRATE_SIZES[size].height;
    for (let dx = 0; dx < width; dx++) for (let dy = 0; dy < height; dy++) {
      cells[(HEIGHT - 1 - dy) * WIDTH + x + dx] = makeCrate(dy === 0 ? dx === 0 ? 0 : 1 : 2, key, size);
    }
    x += width;
  });
  game.load(cells);
  expect(game.act(5, 0, true)).toBe('moved');
  return game;
}

describe('test-client crate collection order', () => {
  for (const fixture of fixtures) it(`matches the client's collection of widths ${fixture.widths}`, () => {
    const current = collection(fixture.widths, true);
    const legacy = collection(fixture.widths, false);
    expect(current.lastResult.points).toBe(fixture.points);
    const step = current.steps.find(step => step.effects.some(effect => effect.kind === 'text' && effect.text.includes('cleared')))!;
    expect(step.sprites.filter(sprite => sprite.clear && isCrateAnchor(sprite.piece)).map(sprite => sprite.from[0]))
      .toEqual(fixture.awards.map(award => award[0]));
    // Historical left-to-right scores and flat Gauntlet totals remain reproducible.
    expect(legacy.lastResult.points).toBe(fixture.widths.reduce((sum, width, i) => sum + width * width * 2 ** i, 0));
    expect(current.lastResult.gauntletPoints).toBe(fixture.widths.reduce((sum, width) => sum + width, 0));
    expect(current.lastResult.gauntletPoints).toBe(legacy.lastResult.gauntletPoints);
    expect(current.cells).toEqual(legacy.cells);
  });
});
