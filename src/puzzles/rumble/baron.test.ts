import { describe, expect, it } from 'vitest';
import { BARON_TYPE, BLUDGEONS, Glove, SELECTABLE_BLUDGEONS, WEREWOLF_TYPE } from './gloves';
import { SimGlove, furballSlots, viewerBoard } from './create';
import { colourOf, FURBALL, isBall } from './pieces';

const punch = [
  [3, 3, 5, 1, 1, 1, 5, 5, 3],
  [3, 5, 4, 1, 5, 4, 5, 3, 3],
  [4, 4, 3, 5, 3, 5, 5, 3, 3],
  [4, 4, 3, 3, 3, 0, 0, 5, 5],
];
const sprinkle = [[5, 5, 5, 0, 0, 4, 5, 5, 5], [5, 5, 5, 3, 5, 4, 5, 5, 5]];

describe('Grizzled Baron bludgeon', () => {
  it.each([0, 1, 42, 255])('matches native punches and sprinkles regardless of dye byte %i', colours => {
    const glove = new Glove(BARON_TYPE, colours);
    expect(glove.height).toBe(4);
    expect(glove.colours).toBe(0);
    for (let y = 0; y < 16; y++) {
      expect(Array.from({ length: 9 }, (_, x) => glove.cell(x, y, true))).toEqual(punch[y % 4]);
      expect(Array.from({ length: 9 }, (_, x) => glove.cell(x, y, false))).toEqual(sprinkle[y % 2]);
    }
    for (const werewolf of [false, true]) {
      const sim = new SimGlove(BARON_TYPE, colours, werewolf);
      for (let y = 0; y < 4; y++) expect(Array.from({ length: 9 }, (_, x) => colourOf(sim.piece(x, y, true)))).toEqual(punch[y]);
    }
  });

  it('offers the boss explicitly while preserving random bludgeon pools and the old werewolf type', () => {
    expect(SELECTABLE_BLUDGEONS).toContain(BARON_TYPE);
    expect(BLUDGEONS).not.toContain(BARON_TYPE);
    expect(BARON_TYPE).not.toBe(WEREWOLF_TYPE);
    expect(furballSlots(BARON_TYPE)).toBe(1);
    expect(viewerBoard(BARON_TYPE, 0, 0).cells.some(piece => isBall(piece) && colourOf(piece) === FURBALL)).toBe(true);
  });
});
