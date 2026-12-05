import { describe, expect, it } from 'vitest';
import { EMPTY } from '../navigation/logic';
import { FAST_DROP_MS, FAST_DROP_SPEED, INCOMING_RADIUS } from '../navigation/drop-timing';
import { act, gameAt, outcome, positionOf, type Position } from './engine';
import { animateAction } from './animation';

function position(landingRing: number): Position {
  const cells = Array<number>(32).fill(EMPTY);
  for (let ring = landingRing + 1; ring < 4; ring++) cells[ring * 8] = ring;
  return { cells, targets: [{ ring: 3, octant: 4, colour: 0, wild: false }], entry: { colour: 4, octant: 0 } };
}

describe('tutorial drop animation', () => {
  it.each([0, 1, 2, 3])('keeps the incoming travel before landing in ring %s', (ring) => {
    const before = position(ring);
    const game = gameAt(before), reference = gameAt(before);
    const expected = act(reference, { kind: 'drop' });
    const scenes = animateAction(game, { kind: 'drop' });

    expect(INCOMING_RADIUS).toBe(220);
    expect(FAST_DROP_MS).toBe(112);
    // Navigation advances by this radius per millisecond while fast drop is held.
    const outerRadius = 196;
    expect(FAST_DROP_MS * FAST_DROP_SPEED * (INCOMING_RADIUS - outerRadius) / 56).toBe(INCOMING_RADIUS - outerRadius);
    expect(scenes[0]).toEqual({ cells: before.cells, targets: before.targets, duration: FAST_DROP_MS, incoming: before.entry });
    expect(scenes.slice(1)).toEqual(expected.map((scene, i) => i ? scene : { ...scene, entryLanded: true }));
    expect(scenes.reduce((ms, scene) => ms + scene.duration, 0)).toBe(FAST_DROP_MS + expected.reduce((ms, scene) => ms + scene.duration, 0));
    expect(positionOf(game)).toEqual(positionOf(reference));
    expect(outcome(scenes, positionOf(game))).toEqual(outcome(expected, positionOf(reference)));
    expect(game.board.cells[ring * 8]).toBe(before.entry.colour);
    expect(scenes.filter((scene) => scene.entryLanded)).toHaveLength(1);
  });

  it('keeps ring turns at game speed without an entry animation or sound', () => {
    const before = position(1);
    const action = { kind: 'rotate' as const, ring: 3, clockwise: true };
    const scenes = animateAction(gameAt(before), action);
    expect(scenes).toEqual(act(gameAt(before), action));
    expect(scenes[0].duration).toBe(100);
    expect(scenes.some((scene) => scene.incoming || scene.entryLanded)).toBe(false);
  });

  it('does not animate a rejected drop', () => {
    const before = position(0);
    before.cells[0] = 1;
    expect(animateAction(gameAt(before), { kind: 'drop' })).toEqual([]);
    const game = gameAt(position(3));
    game.finished = true;
    expect(animateAction(game, { kind: 'drop' })).toEqual([]);
  });
});
