import { Images } from '../../core/assets';
import { drawImage } from '../../core/artwork';
import type { PuzzleContext, PuzzleFactory } from '../../core/puzzle';
import type { InputEvent } from '../../core/input';
import { GapDemo } from '../rumble/gap-demo';
import { drawShotMouse, workingAngleImage } from '../rumble/working-angles';
import { DIR_PREC, H, VIEW_H, VIEW_W } from '../rumble/board';
import { ballInFist } from '../rumble/fighter';
import { COLOUR_NAMES, colourOf, EMPTY } from '../rumble/pieces';
import { aimStatsRows } from '../rumble/aim-stats';
import { SessionPause } from '../../core/pause';

const urls = import.meta.glob<string>('../rumble/media/*.png', { eager: true, query: '?url', import: 'default' });
const hd = import.meta.glob<string>('../rumble/media/upscaled/*.png', { eager: true, query: '?url', import: 'default' });
const X = 93, Y = 41;

interface GapPracticeOptions {
  active?: () => boolean;
  clock?: boolean;
  sessionControls?: boolean;
  title?: string;
}

export async function createGapPractice({ screen, input, panel, store, ticks: rawTicks }: PuzzleContext, options: GapPracticeOptions = {}) {
  const pause = new SessionPause(rawTicks), ticks = pause.ticks;
  const images = await Images.load(urls, hd), ctx = screen.ctx;
  const model = new GapDemo();
  model.replayMisses = store.get<boolean>('gapReplayMisses', true) === true;
  let jiggle = { x: 0, y: 0 }, jiggleAt = 0;
  const img = (name: string) => images.get(name);
  let showWorkingAngles = true;
  let beamKey = '', beam: HTMLCanvasElement | undefined;
  let lastMouse = [-1, -1], lastTarget = '';
  const pressed = new Set<number>();
  let running = false, started = false, stoppedAt = ticks();
  const stop = () => {
    if (!running) return;
    pause.resume(); stoppedAt = ticks(); running = false;
    model.stats.suspend(); pressed.clear();
  };
  const start = () => {
    pause.resume();
    model.stats.reset(); model.rebuild();
    pressed.clear(); lastMouse = [-1, -1]; lastTarget = '';
    running = started = true;
    model.update(ticks());
  };
  pause.onPause = () => pressed.clear();
  const useHand = (hand: number) => {
    if (hand === model.hand) return;
    const autoAt = model.autoAt;
    model.chooseHand(hand);
    model.autoAt = autoAt;
  };
  const onBoard = (x: number, y: number) => x >= X && x < X + VIEW_W && y >= Y && y < Y + VIEW_H;
  const togglePause = () => { if (running) pause.toggle(); };
  const resetStats = () => model.stats.reset(running && model.canFire ? ticks() : undefined);
  if (options.sessionControls !== false) {
    const actions = panel.group(undefined, { hidden: () => !(options.active?.() ?? true) });
    actions.button('Start', () => running ? stop() : start(), { variant: 'primary', label: () => running ? 'Stop' : 'Start' });
    actions.button('Pause', togglePause, { label: () => pause.paused ? 'Resume' : 'Pause', disabled: () => !running });
  }
  const controls = panel.group(options.title, { hidden: () => !(options.active?.() ?? true) });
  controls.toggle('Show working angles', () => showWorkingAngles, on => { showWorkingAngles = on; }, { keepsSession: true });
  controls.toggle('Randomise test order', () => model.randomOrder, on => model.setRandomOrder(on), { keepsSession: true });
  controls.toggle('2s jiggle', () => model.warning, on => { model.setTimed(on, ticks()); if (!running) model.autoAt = null; }, { keepsSession: true });
  controls.toggle('Replay missed shots', () => model.replayMisses, on => {
    model.setReplayMisses(on, ticks()); store.set('gapReplayMisses', on);
  }, { keepsSession: true });
  const stats = panel.score('Practice', { hidden: () => !(options.active?.() ?? true) }).stats(['', ''], () => aimStatsRows(model.stats));
  if (options.sessionControls !== false) stats.button('Reset stats', resetStats, { keepsSession: true });
  const clock = () => running && model.autoAt !== null ? { label: 'Auto-fire in', ms: Math.max(0, model.autoAt - ticks()), countdown: true } : null;
  if (options.clock !== false) panel.clock(clock);
  const drawBall = (piece: number, x: number, y: number, frame = 0, alpha = 1) => {
    ctx.globalAlpha = alpha;
    drawImage(ctx, img(`balls-${COLOUR_NAMES[colourOf(piece)]}`), frame * 30, 0, 30, 30, Math.round(x), Math.round(y), 30, 30);
    ctx.globalAlpha = 1;
  };
  function draw(now: number): void {
    const jiggling = running && !pause.paused && model.warning && model.canFire;
    if (jiggling && now >= jiggleAt) {
      let next;
      do { next = { x: Math.floor(Math.random() * 3) - 1, y: Math.floor(Math.random() * 3) - 1 }; }
      while (next.x === jiggle.x && next.y === jiggle.y);
      jiggle = next; jiggleAt = now + 50;
    }
    screen.fill('#000'); screen.blit(img('background'), 0, 0);
    ctx.save(); ctx.translate(X, Y);
    ctx.beginPath(); ctx.rect(0, 0, VIEW_W, VIEW_H); ctx.clip();
    const b = model.board;
    const missed = model.result === 'miss';
    const beamHand = missed && !model.playableAngles().length && model.playableAngles(1 - model.hand).length ? 1 - model.hand : model.hand;
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < b.width(y); x++) {
      const p = { x, y }, piece = b.get(p), at = b.pixel(p);
      if (piece !== EMPTY) drawBall(piece, at.x, at.y, 2, 0.65);
    }
    if (showWorkingAngles || missed) {
      const key = `${model.bottomWidth}:${model.gap.x}:${model.gap.y}:${beamHand}:${model.rumless}`;
      if (key !== beamKey) {
        const routes = new Map<number, number>();
        for (const angle of model.playableAngles(beamHand)) {
          const shot = model.shot(beamHand, angle);
          if (shot) routes.set(angle, Math.min(2, shot.flight.length - 2));
        }
        beam = workingAngleImage(b, beamHand, routes, beam);
        beamKey = key;
      }
      if (beam) drawImage(ctx, beam, 0, 0);
    }
    b.origins.forEach((origin, hand) => {
      const active = hand === model.hand;
      ctx.globalAlpha = active ? 1 : .35;
      drawImage(ctx, img('longfist_red'), hand * 41, 0, 41, 80, origin.x - 21, origin.y - 21, 41, 80);
      ctx.globalAlpha = 1;
      if (!active) return;
      const pointer = img('pointer');
      ctx.save(); ctx.translate(origin.x, origin.y); ctx.rotate((90 - model.angle / DIR_PREC) * Math.PI / 180);
      drawImage(ctx, pointer, -Math.floor(pointer.width / 2), -pointer.height); ctx.restore();
      if (!model.flight) {
        const p = ballInFist(origin, model.angle);
        drawBall(model.piece, p.x - 15 + (jiggling ? jiggle.x : 0), p.y - 15 + (jiggling ? jiggle.y : 0));
      }
    });
    const flying = model.position(now);
    if (flying) drawBall(model.piece, flying.x - 15, flying.y - 15);
    if (model.landed) { const p = b.pixel(model.landed.rest); drawBall(model.piece, p.x, p.y); }
    if (missed && model.shotMouse) drawShotMouse(ctx, model.shotMouse);
    if (model.result !== null) {
      ctx.font = 'bold 15px Arial, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = model.hits(model.landed) ? '#7fff8d' : '#ff6868';
      ctx.fillText(!missed ? 'Hit' : beamHand !== model.hand ? `Miss · use ${beamHand === 0 ? 'left' : 'right'} hand` : 'Miss', VIEW_W / 2, VIEW_H - 36);
    }
    ctx.restore();
    if (pause.paused || started && !running) {
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(X, Y + VIEW_H / 2 - 24, VIEW_W, 48);
      ctx.font = 'bold 20px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
      ctx.fillText(pause.paused ? 'Paused' : 'Stopped', X + VIEW_W / 2, Y + VIEW_H / 2 + 7);
      ctx.restore();
    }
  }
  if (import.meta.env.DEV) (window as unknown as { __rumbleGap: GapDemo }).__rumbleGap = model;
  return {
    model,
    clock,
    start, stop, togglePause, resetStats,
    suspend: stop,
    get running() { return running; },
    get paused() { return pause.paused; },
    frame(events: InputEvent[]) {
      const liveEvents = pause.input(events, 'rumble', running);
      const now = running ? ticks() : stoppedAt;
      if (!running || liveEvents === null) { draw(now); return; }
      events = liveEvents;
      model.mouse = { x: input.mouse[0] - X, y: input.mouse[1] - Y };
      model.update(now);
      for (const event of events) {
        if (event.type === 'mousedown' && (event.button === 1 || event.button === 3)) {
          const [x, y] = event.pos;
          if (onBoard(x, y) && model.result === 'miss' && model.replayMisses) { model.retry(); continue; }
          if (onBoard(x, y) && model.canFire) {
            const hand = event.button === 1 ? 0 : 1;
            useHand(hand);
            model.aimAt(x - X, y - Y); pressed.add(hand);
          }
        } else if (event.type === 'mouseup' && (event.button === 1 || event.button === 3)) {
          const hand = event.button === 1 ? 0 : 1, [x, y] = event.pos;
          if (pressed.delete(hand) && onBoard(x, y) && model.canFire) {
            model.aimAt(x - X, y - Y); model.fire(now);
          }
        } else if (event.type === 'keydown') {
          if (event.key === 'arrowleft') model.aim(model.angle + 1);
          else if (event.key === 'arrowright') model.aim(model.angle - 1);
          else if (event.key === 'z' || event.key === 'x') {
            if (model.result === 'miss' && model.replayMisses) { model.retry(); continue; }
            const hand = event.key === 'z' ? 0 : 1;
            if (model.canFire) {
              useHand(hand);
              if (onBoard(...input.mouse)) model.aimAt(input.mouse[0] - X, input.mouse[1] - Y);
              pressed.add(hand);
            }
          }
        } else if (event.type === 'keyup' && (event.key === 'z' || event.key === 'x')) {
          if (pressed.delete(event.key === 'z' ? 0 : 1)) model.fire(now);
        }
      }
      const [mx, my] = input.mouse, target = `${model.bottomWidth}:${model.gap.x}:${model.gap.y}:${model.hand}`;
      if (onBoard(mx, my) && (mx !== lastMouse[0] || my !== lastMouse[1] || target !== lastTarget)) model.aimAt(mx - X, my - Y);
      lastMouse = [mx, my]; lastTarget = target;
      draw(now);
    },
  };
}

export default (async context => createGapPractice(context)) satisfies PuzzleFactory;
