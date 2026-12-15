import { Store as PreferenceStore } from '../../core/storage';
import { artworkCanvas, artworkRevision, artworkScale, drawImage, paintArtwork } from '../../core/artwork';
// Treasure Haul presentation and session controls. Pieces float upward into the net;
// earned chests and practice drills share the same board animations. Rules live in logic.ts.
import { SessionPause } from '../../core/pause';
import { Images } from '../../core/assets';
import { SoundBank } from '../../core/audio';
import { TimerWarning } from '../../core/timer-warning';
import { drawGameText, drawPauseLabel, floatAt, gameFontFor, gameTextBox, loadGameFont, TEXT_WHITE, TEXT_YELLOW, FLOAT_MS } from '../../core/game-text';
import { dutyDesk } from '../../core/duty/desk';
import type { RatingScale } from '../../core/duty/ratings';
import { LAIR_HAUL_CUTOFFS, twoMinuteScore } from '../../core/duty/gauntlet-ratings';
import { historyGroup } from '../../core/history';
import { ReplayRecorder, stateText, type PuzzleReplay, type ReplaySettingsCodec } from '../../core/replay';
import { keyMatches, replayControls } from '../../core/controls';
import { copyText, pasteText } from '../../core/clipboard';
import type { InputEvent } from '../../core/input';
import type { Option } from '../../core/panel';
import type { PuzzleFactory } from '../../core/puzzle';
import type { Drawable } from '../../core/screen';
import type { GameRecord } from '../../core/storage';
import { Random } from '../../core/random';
import { seedControls } from '../../core/seeds';
import {
  type Cleared,
  chestValue,
  EMERALD,
  EMPTY,
  H,
  ChestMeter,
  ChestSupply,
  CHEST_DELAY_MS,
  HaulBoard,
  isChest,
  isChestOrigin,
  type Message,
  RUBY,
  type Step,
  W,
} from './logic';
import { colourAboveChest } from './colour-training';
import { PAINTABLE, boardCode, boardIssues, fill as fillBoard, paint as paintSquare, paintOf, readBoardCode } from './create';
import { createDrill, createRubyBoard, rubySpawnScore, type ClearPack } from './training';
import { GAME_MODES, gameMode, createHaulBoard } from './modes';
import { WerewolfHaulBoard } from './werewolf';
import { HaulMoonView } from './werewolf-view';
import { EndHold } from '../../core/end-hold';

const imageUrls = import.meta.glob<string>('./media/*.png', { eager: true, query: '?url', import: 'default' });
const soundUrls = import.meta.glob<string>('./sounds/*.mp3', { eager: true, query: '?url', import: 'default' });
type Sound = 'haul' | 'piece_swap' | 'piece_destroy' | 'big_combo' | 'shiny' | 'ruby' | 'emerald' | 'moon_fire';

const WIDTH = 450;
/** Squares are 45px (HaulBoardView: 45, 45); the 360x360 board sits at (44, 205) in the panel. */
const CELL = 45;
const BOARD_X = 44;
const BOARD_Y = 205;
/** The net and hands panel above the board (HaulPanel._topPanel). */
const TOP = 198;
const BOARD = W * CELL;
/** The net, gold pile and hands share a line 98px down (HaulPanel.c). */
const NET_LINE = 98;
/** Mini pieces are 23px (HaulBoardView.f, g). */
const MINI = 23;
/** Floating up: 0.35px/ms, half again as fast when settling. */
const RISE_PX_PER_MS = 0.35 * 1.5;
const SWAP_MS = 250;
/** Gem blasts reach each square this long after the last. */
const BLAST_MS = 50;
/**
 * The game's timings, which players can change in Settings to experiment: a swap, a piece rising
 * one square, a gem blast moving one square, and the wait between a clear and a chest coming in.
 */
interface Timings { swapMs: number; riseMs: number; blastMs: number; chestDelayMs: number }
const DEFAULT_TIMINGS: Timings = { swapMs: SWAP_MS, riseMs: CELL / RISE_PX_PER_MS, blastMs: BLAST_MS, chestDelayMs: CHEST_DELAY_MS };
const validTimings = (t: unknown): t is Timings => !!t && typeof t === 'object' &&
  (['swapMs', 'riseMs', 'blastMs', 'chestDelayMs'] as const).every((k) => Number.isFinite((t as Timings)[k]) && (t as Timings)[k] >= 0);
/** Spawn mode: the pieces above a chest that comes in on the bottom two rows, which must all clear to haul it. */
const MAX_ABOVE = 2 * (H - 2);
/** Spawn mode: points for a chest in the middle four columns, and for one anywhere else. */
const SPAWN_POINTS = 3;
const BAD_SPAWN = -9;
/** Message sizes: the game fonts, picked by the step's points out of 100. */
/** Floating messages rise 30px over 1.5s, fading in the second half (nenya ScoreAnimation). */
/** A skin tone for the hauling hands, which the game tints to your pirate's. */
const SKIN = [236, 188, 140];

/**
 * Chest modes limit the number in play and earn replacements from cleared coins. Spawn: a chest is
 * always waiting to come in, and the board is dealt again each time one does.
 * Rubies scores these openings against ruby blasts. Clear: each haul starts another drill.
 */
type Mode = '0' | 'chests1' | 'chests2' | 'wolves' | 'spawn' | 'rubies' | 'clear' | 'create' | LegacyMode;
/** The old fixed 1- and 2-chest modes: no longer offered, but their replays still play. */
type LegacyMode = '1' | '2';
const MODES: Option<Mode>[] = [
  ...GAME_MODES,
  { value: 'spawn', label: 'Spawn Chests' },
  { value: 'rubies', label: 'Rubies' },
  { value: 'clear', label: 'Clear Chests' },
  { value: 'create', label: 'Freeplay' },
];
/** Default cleared-coin threshold for earning a chest. */
const COINS_PER_CHEST = 100;
/** Keeps historical replay defaults and history keys consistent. */
const LEGACY_COINS_PER_CHEST = 200;
type Artwork = 'classic' | 'haunted' | 'vampirate' | 'werewolf';
const ARTWORK: Option<Artwork>[] = [
  { value: 'werewolf', label: 'Werewolf' },
  { value: 'vampirate', label: 'Vampirate' },
  { value: 'haunted', label: 'Haunted Seas' },
  { value: 'classic', label: 'Classic' },
];
/** Low, medium and high value chests at the shallow end of the pool (treasureMinAwesomeness). */
const CHEST_VALUE_WEIGHTS = [90, 9, 1];
/** The Mode list shows the drills as one entry, Challenges, with a picker for which. */
type ModeChoice = '0' | 'chests1' | 'chests2' | 'wolves' | 'challenges' | 'create';
const MODE_CHOICES: Option<ModeChoice>[] = [
  ...GAME_MODES,
  { value: 'challenges', label: 'Challenges' },
  { value: 'create', label: 'Freeplay' },
];
const PIECE_NAMES = ['Coin 1', 'Coin 2', 'Coin 3', 'Coin 4', 'Ruby', 'Emerald', 'Low chest', 'Medium chest', 'High chest'];
/** Freeplay mode paints with keys 1-4 (the coins), 5 (ruby), 6 (emerald) and 7-9 (chests) held over the board. */
const PAINT_KEYS = PAINTABLE.map((paint, i) => ({ id: `paint${i + 1}`, label: `Paint ${PIECE_NAMES[i].toLowerCase()} (Freeplay)`, defaultKey: String(i + 1), paint }));
type Challenge = 'spawn' | 'rubies' | ClearPack;
const CHALLENGES: Option<Challenge>[] = [
  { value: 'spawn', label: 'Spawn Chests' },
  { value: 'rubies', label: 'Rubies' },
  { value: 'standard', label: 'Middle chests' },
  { value: 'efficient', label: 'Colour Cleanup' },
  { value: 'emeralds', label: 'Edge emeralds' },
  { value: 'edges', label: 'Difficult edge chests' },
];
const ROUNDS: Option<number>[] = [
  { value: 0, label: 'No timer' },
  { value: 30, label: '30 seconds' },
  { value: 120, label: '2 minutes' },
];


type Point = [number, number];

/** A piece moving between squares (DropBoardView.b with a LinePath); it lands in its square when done. */
interface Mover {
  piece: number;
  from: Point;
  to: Point;
  start: number;
  duration: number;
  tx: number;
  ty: number;
}

/** A cleared piece left in place until its blast reaches it. */
interface Fade {
  piece: number;
  x: number;
  y: number;
  until: number;
}

interface Spark {
  sheet: string;
  x: number;
  y: number;
  angle: number;
  start: number;
}

/** A piece flying up off the board, then a mini piece flying into the net. */
interface Flyer {
  piece: number;
  x: number;
  y: number;
  start: number;
  amp: number;
  period: number;
  fps: number;
}

interface Mini {
  piece: number;
  x: number;
  start: number;
  fps: number;
}

interface Text {
  text: string;
  colour: string;
  px: number;
  x: number;
  y: number;
  w: number;
  h: number;
  start: number;
}

interface Tally {
  moves: number;
  points: number;
  bestMove: number;
  coins: number;
  gems: number;
  /** The gems by kind, for the duty report. */
  rubies: number;
  emeralds: number;
  chests: number;
  chestsByType: number[];
  rubiesSpawned: number;
  emeraldsSpawned: number;
  /** Spawn drills: chests that came in, those in the middle four columns, and placement points. */
  spawned: number;
  middle: number;
  spawnScore: number;
  /** Colour Cleanup: scenarios finished by clearing every coin of the problem colour. */
  cleanups: number;
  /**
   * Challenges finished without hauling, by chest size, for the duty report: a Colour Cleanup
   * completed, or a Spawn Chests or Rubies chest placed well. Hauls count in chestsByType.
   */
  tasksByType: number[];
}

/** Vampire ratings use the published chest counts at a two-minute pace. */
const RATING_SCALES: RatingScale[] = [
  { id: 'points', label: 'Expedition, points a minute', cutoffs: [40, 80, 130, 180, 240] },
  // YPPedia: Vampirate expedition, Treasure Haul scoring.
  { id: 'vampirateChests', label: 'Vampire, chests hauled per two minutes', cutoffs: LAIR_HAUL_CUTOFFS, gauntlet: true },
];

const emptyTally = (): Tally => ({ moves: 0, points: 0, bestMove: 0, coins: 0, gems: 0, rubies: 0, emeralds: 0, chests: 0, chestsByType: [0, 0, 0], rubiesSpawned: 0, emeraldsSpawned: 0, spawned: 0, middle: 0, spawnScore: 0, cleanups: 0, tasksByType: [0, 0, 0] });

/** A copy of the purple hands tinted to a skin tone, keeping their shading. */
function tint(img: HTMLImageElement): HTMLCanvasElement {
  return artworkCanvas(img.width, img.height, c => {
    drawImage(c, img, 0, 0);
    const data = c.getImageData(0, 0, img.width * artworkScale(), img.height * artworkScale());
    const d = data.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      // The parts to tint are purple: red and blue well above green.
      if (Math.min(r, b) - g < 40) continue;
      const v = Math.max(r, b) / 255;
      for (let k = 0; k < 3; k++) d[i + k] = Math.min(255, Math.round(SKIN[k] * v * 1.1));
    }
    c.putImageData(data, 0, 0);
  });
}

const upscaledUrls = import.meta.glob<string>('./media/upscaled/*.png', { eager: true, query: '?url', import: 'default' });

export default (async ({ screen, input, panel, store, ticks: rawTicks, setReplayTime: rawReplayTime }) => {
  const displayPreferences = new PreferenceStore('treasure-haul');
  const pause = new SessionPause(rawTicks, rawReplayTime);
  const { ticks, setReplayTime } = pause;
  const [images] = await Promise.all([Images.load(imageUrls, upscaledUrls), loadGameFont()]);
  let artwork = store.get<Artwork>('artwork', 'vampirate');
  let werewolfMoons = store.get<boolean>('werewolfMoons', false);
  const moonView = new HaulMoonView(images);
  if (!ARTWORK.some((option) => option.value === artwork)) artwork = 'vampirate';
  const img = (name: string) => {
    if (artwork !== 'classic' && (name === 'chest2x2' || name === 'minichest2x2')) {
      return images.get(`${name.slice(0, -3)}_${artwork}2x2`);
    }
    const alternate = `${name}_${artwork}`;
    return images.get(images.has(alternate) ? alternate : name);
  };
  const sounds = new SoundBank<Sound>(soundUrls, () => replays?.isSeeking ?? false);
  const warning = new TimerWarning('vampirate', () => replays?.isSeeking ?? false);
  const ctx = screen.ctx;
  const rng = new Random();
  const fxRng = new Random();
  const random = () => rng.random();
  let replays!: ReplayRecorder;
  const hands = tint(img('hands'));

  let mode = store.get<Mode>('mode', 'chests2');
  if (mode === '1') mode = 'chests1';
  if (mode === '2') mode = 'chests2';
  if (!MODES.some((m) => m.value === mode)) mode = 'chests2';
  let coinsPerChest = store.get<number>('coinsPerChest', COINS_PER_CHEST);
  if (store.get<number>('coinDefaultVersion', 0) < 1) {
    if (coinsPerChest === 150) {
      coinsPerChest = COINS_PER_CHEST;
      store.set('coinsPerChest', coinsPerChest);
    }
    store.set('coinDefaultVersion', 1);
  }
  /** Chests mode: coins hauled since the last chest was awarded. */
  let chestMeter = new ChestMeter(coinsPerChest);
  /** Chests modes: a chest earned while the board already has its limit, waiting for room. */
  let chestEarned = false;
  /** 5: each chest waits for a clear and a second after it (see ChestSupply 'cycle'); 4: the earlier rules. */
  let chestRules: 1 | 2 | 3 | 4 | 5 = store.get<boolean>('chestCycle', true) ? 5 : 4;
  let trainingRules: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 = 8;
  /** Colour Cleanup: the colour this scenario is about (or null in other drills), and the chest's column. */
  let colourGoal: number | null = null;
  let colourChestX = 0;
  let dismissRules: 1 | 2 = 2;
  let dismissRequested = false;
  let chestSupply = new ChestSupply(coinsPerChest, ticks());
  const savedTimings = store.get<Timings>('timings', DEFAULT_TIMINGS);
  let timings: Timings = validTimings(savedTimings) ? { ...savedTimings } : { ...DEFAULT_TIMINGS };
  const defaultTimings = () => (Object.keys(DEFAULT_TIMINGS) as (keyof Timings)[]).every((k) => timings[k] === DEFAULT_TIMINGS[k]);
  /** Gem blast delays at the chosen blast speed. */
  const blastTimed = (cleared: Cleared[]): Cleared[] => cleared.map((c) => ({ ...c, delay: (c.delay / BLAST_MS) * timings.blastMs }));
  /** 1 chest / 2 chests: the most chests on their way or on the board at once. */
  const chestLimit = () => gameMode(mode)?.chests ?? 0;
  const twoChestMode = () => chestLimit() === 2;
  const chestMode = () => chestLimit() > 0;
  let roundSecs = store.get<number>('round', 120);
  if (!ROUNDS.some((r) => r.value === roundSecs)) roundSecs = 120;
  const bests = store.get<Record<string, number>>('bestPoints', {});
  const savedPack = store.get<ClearPack | 'diamonds'>('clearPack', 'standard');
  let clearPack: ClearPack = savedPack === 'diamonds' ? 'emeralds' : savedPack;
  let impossibleChests = store.get<boolean>('impossibleChests', false);
  let spawnDelay = true;
  let gemRates = store.get<[number, number]>('gemRates', [200 / 308, 200 / 308]);
  let showCoinProgress = store.get<boolean>('showCoinProgress', false);
  let showWaitingChests = store.get<boolean>('showWaitingChests', false);
  let showEmeraldSightLines = store.get<boolean>('showEmeraldSightLines', false);
  let firstClearAt: number | null = null;
  let trainingChest: { x: number; y: number } | null = null;
  /** Freeplay mode: the palette piece a left click places, the piece a held key paints, and moves waiting to be recorded. */
  let createStarted = false;
  let palettePaint: string | null = null;
  let paintWith: string | null = null;
  let painting = false;
  let pasteNote = '';
  let commands: string[] = [];
  let edgeStart: { seed: ReturnType<Random['snapshot']>; tally: Tally; gold: number; cursor: Point } | null = null;


  let board: HaulBoard | null = null;
  /** The pieces as drawn in their squares (DropBoardView._pieces); moving and cleared pieces are drawn separately. */
  let shown: number[] = new Array<number>(W * H).fill(EMPTY);
  let movers: Mover[] = [];
  let fades: Fade[] = [];
  let sparks: Spark[] = [];
  let flyers: Flyer[] = [];
  let minis: Mini[] = [];
  let texts: Text[] = [];
  let timers: { at: number; run: () => void }[] = [];
  let running = false;
  let finished = false;
  /** The cursor shows and moves once the pieces have floated in (HaulBoardView.c(boolean)). */
  let active = false;
  let stable = true;
  /** The start: every piece floats in from 360px below, the higher ones quicker. */
  let intro: { start: number; durations: number[] } | null = null;
  let roundEnd = 0;
  /** When the game ended, so its clock stops there. */
  let stoppedAt = 0;
  const hold = new EndHold(ticks);
  /** Spawn mode: a chest has come in, so the board is dealt again once it has finished moving. */
  let redeal = false;
  /** Spawn mode: the chest that came in, floating up until the board settles. */
  let landing: { x: number; middle: boolean; hauled: boolean } | null = null;
  /** When the spawned chest has been on show long enough to redeal (0 until it stops moving). */
  let redealAt = 0;
  /** Round start and a marker that the current training chest has been hauled. */
  let clockStart = 0;
  let clearMs = 0;
  let cursor: Point = [4, 6];
  let lastMouse: Point = [-1, -1];
  let tally = emptyTally();
  /** Mini pieces landed in the net, which raise the gold pile (HaulPanel._goldScore). */
  let gold = 0;
  /** The net's animation start, 0 when still. */
  let netStart = 0;
  /** The hands: hauling while pieces are on their way; each pull is 350ms down, 150ms up. */
  let hauling = false;
  let pull: { start: number; down: boolean } | null = null;
  let handsUp = true;

  const later = (ms: number, run: () => void) => timers.push({ at: ticks() + ms, run });
  /** Top-left of square (x, y) in board pixels: y = 0 is the bottom row (HaulBoardView.a(int, int, Point)). */
  const cellXY = (x: number, y: number): Point => [x * CELL, (H - 1 - y) * CELL];
  const chestSheet = (mini: boolean) => (mini ? 'minichest2x2' : 'chest2x2');
  /** Bests are kept per mode, pack, round length and spawn rules. */
  const timed = () => roundSecs > 0 && mode !== 'create';
  const creating = () => running && createStarted;
  const spawnDrill = () => mode === 'spawn' || mode === 'rubies';
  const colourDrill = () => mode === 'clear' && clearPack === 'efficient' && trainingRules >= 6;
  const scoreLabel = () => mode === 'rubies' ? 'Ruby score' : mode === 'spawn' ? 'Spawn score' : colourDrill() ? 'Clears' : mode === 'clear' ? 'Chests cleared' : chestMode() || mode === '1' || mode === '2' ? 'Chests hauled' : 'Points';
  const bestKey = () => `${werewolfMoons ? 'werewolf:' : ''}${mode}:${mode === 'clear' ? clearPack + ':' : ''}${roundSecs}` +
    (coinOnlyDrill() || gemRates.every((rate) => rate === 200 / 308) ? '' : `:gems:${gemRates.join('-')}`) +
    (spawnDrill() && spawnDelay ? ':delay' : '') +
    (chestRules >= 2 && (chestMode() || spawnDrill() || mode === 'clear') ? chestRules === 5 && chestMode() ? ':rules5' : chestRules >= 3 && twoChestMode() ? `:rules${Math.min(chestRules, 4)}` : ':rules2' : '') +
    (presetDrill() ? colourDrill() ? ':colour' : trainingRules >= 7 && (clearPack === 'standard' || clearPack === 'emeralds') ? ':drills7' : clearPack === 'edges' && trainingRules >= 5 ? ':drills5' : clearPack === 'edges' && trainingRules === 4 ? ':drills4' : trainingRules >= 3 && clearPack === 'emeralds' ? ':drills3' : ':drills2' : '') +
    (mode === 'clear' && clearPack === 'edges' && trainingRules >= 4 && impossibleChests ? ':impossible' : '') +
    (defaultTimings() ? '' : `:timings:${timings.swapMs}-${timings.riseMs}-${timings.blastMs}-${timings.chestDelayMs}`) +
    (chestMode() && coinsPerChest !== LEGACY_COINS_PER_CHEST ? `:coins:${coinsPerChest}` : '');
  const actionCount = () => movers.length + fades.length;
  const inFlight = () => flyers.length + minis.length;
  const presetDrill = () => mode === 'clear' && trainingRules >= 2 &&
    (clearPack === 'emeralds' || clearPack === 'edges' || colourDrill() || (clearPack === 'standard' && trainingRules >= 7));
  const coinOnlyDrill = () => mode === 'rubies' || (mode === 'clear' && !colourDrill() && trainingRules >= 2 &&
    (clearPack === 'edges' || (trainingRules >= 3 && trainingRules < 7 && clearPack === 'emeralds')));

  function playLater(sound: Sound, ms: number): void {
    if (ms <= 0) sounds.play(sound);
    else later(ms, () => sounds.play(sound));
  }

  // ---- Drawing helpers ----

  /** A piece's still picture: frame 0 of its strip, a chest's picture on its top-left square, nothing on the rest. */
  function drawPiece(piece: number, x: number, y: number): void {
    if (piece === EMPTY) return;
    if (isChest(piece)) {
      if (!isChestOrigin(piece)) return;
      drawImage(ctx, img(chestSheet(false)), chestValue(piece) * 2 * CELL, 0, 2 * CELL, 2 * CELL, x, y, 2 * CELL, 2 * CELL);
      return;
    }
    drawImage(ctx, img(`piece${piece}`), 0, 0, CELL, CELL, Math.trunc(x), Math.trunc(y), CELL, CELL);
  }

  /** One frame of an animated strip, looping at fps. */
  function drawFrame(sheet: Drawable, size: number, fps: number, start: number, now: number, x: number, y: number): void {
    const frames = Math.max(1, Math.floor(sheet.width / size));
    const f = Math.floor(((now - start) * fps) / 1000) % frames;
    drawImage(ctx, sheet, f * size, 0, size, size, Math.trunc(x), Math.trunc(y), size, size);
  }

  /** A floating message, moved clear of any already showing (PuzzleBoardView.f's arranger). */
  function say(message: Message, points: number): void {
    const px = gameFontFor(points, 100);
    const { w, h } = gameTextBox(ctx, message.text, { px });
    let x: number;
    let y: number;
    // HaulBoardView.a(int x, int y, int w, int h,...): centred across w squares, and over the top of h.
    const place = (cx: number, cy: number, cw: number, ch: number) => {
      const [bx, by] = cellXY(cx, cy);
      x = Math.max(Math.min(bx + (cw * CELL - w) / 2, BOARD - w), 0);
      y = by + (ch * CELL - 2 * h) / 2;
    };
    if (message.kind === 'chain') place(0, H - 1, W, H);
    else if (message.run) place(message.run.x, message.run.y, message.run.dir === 0 ? message.run.length : 1, message.run.dir === 1 ? message.run.length : 1);
    else place(cursor[0], cursor[1], 2, 1);
    const now = ticks();
    for (const t of texts) {
      const ty = t.y + floatAt(now - t.start).dy;
      if (y! < ty + t.h && ty < y! + h && x! < t.x + t.w && t.x < x! + w) y = ty + t.h;
    }
    texts.push({ text: message.text, colour: message.kind === 'chain' ? TEXT_YELLOW : TEXT_WHITE, px, x: x!, y: Math.min(y!, BOARD - h), w, h, start: now });
  }

  // ---- The game ----

  /** A fresh board floating in from below; at full speed it's the start, quicker for a spawn-mode redeal. */
  function deal(speed: number, onReady: () => void): void {
    edgeStart = mode === 'clear' && clearPack === 'edges' && trainingRules >= 5 ? {
      seed: rng.snapshot(), tally: { ...tally, chestsByType: [...tally.chestsByType] }, gold, cursor: [...cursor],
    } : null;
    moonView.reset();
    rng.nextBoard();
    fxRng.seed(JSON.stringify(rng.snapshot()));
    firstClearAt = null;
    trainingChest = null;
    colourGoal = null;
    if (mode === 'clear') {
      const drill = createDrill(random, clearPack, trainingRules, { impossibleChests });
      board = drill.board;
      colourGoal = drill.colourGoal ?? null;
      colourChestX = drill.chest.x;
      if (!presetDrill()) trainingChest = drill.chest;
    } else if (mode === 'rubies') {
      board = createRubyBoard(random);
    } else {
      board = createHaulBoard(random, mode, werewolfMoons);
      board.populate();
    }
    if (werewolfMoons && !(board instanceof WerewolfHaulBoard)) {
      const withMoons = new WerewolfHaulBoard(random);
      withMoons.cells.splice(0, withMoons.cells.length, ...board.cells);
      withMoons.moons.replenish(withMoons);
      board = withMoons;
    }
    board.gemRates = coinOnlyDrill() ? [0, 0] : [...gemRates];
    // Rubies starts as if the first clear and its one-second wait have already happened.
    board.chestReady = () => !spawnDrill() || (mode === 'rubies' && trainingRules >= 8) || (mode === 'spawn' && chestRules === 1 && !spawnDelay) || (firstClearAt !== null && ticks() >= firstClearAt + timings.chestDelayMs);
    sendChests();
    if (chestRules === 4 && twoChestMode()) chestSupply.beginMove(board, 2, ticks());
    shown = [...board.cells];
    if (trainingChest) {
      const { x, y } = trainingChest;
      for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) shown[(y - dy) * W + x + dx] = EMPTY;
      const sx = x + (x > 0 ? -1 : 2);
      shown[2 * W + sx] = board.get(sx, 1);
      shown[W + sx] = board.get(sx, 2);
    }
    movers = [];
    fades = [];
    stable = true;
    redeal = false;
    landing = null;
    if (presetDrill()) {
      intro = null;
      onReady();
      return;
    }
    // Each column's pieces get quicker going up: 1500ms less up to 150ms per piece, no quicker than 500ms.
    const durations: number[] = [];
    const left = new Array<number>(W).fill(0);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (left[x] === 0) left[x] = 1500;
        left[x] = Math.max(left[x] - fxRng.integer(0, 149), 500);
        durations[y * W + x] = left[x] / speed;
      }
    }
    intro = { start: ticks(), durations };
    later(Math.max(...durations), () => {
      intro = null;
      if (trainingChest && board) {
        // The practice partner's clear opens a route; the chest floats in before control passes back.
        const { x, y } = trainingChest;
        const sx = x + (x > 0 ? -1 : 2);
        sounds.play('piece_swap');
        move(board.get(sx, 1), sx, 2, sx, 1, timings.swapMs);
        move(board.get(sx, 2), sx, 1, sx, 2, timings.swapMs);
        later(timings.swapMs, () => {
          movers = movers.filter((m) => m.tx !== sx || (m.ty !== 1 && m.ty !== 2));
          shown[2 * W + sx] = board!.get(sx, 2);
          shown[W + sx] = board!.get(sx, 1);
          const bringIn = () => {
            for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) {
              move(board!.get(x + dx, y - dy), x + dx, -1 - dy, x + dx, y - dy, timings.riseMs * (y + 1));
            }
            later(timings.riseMs * (y + 1), onReady);
          };
          if (chestRules >= 2) later(timings.chestDelayMs, bringIn);
          else bringIn();
        });
      } else onReady();
    });
  }

  const seedMode = seedControls(panel, store, () => running || !!replays?.isPlaying);
  /** Freeplay mode: the board can change once nothing on it is moving. */
  const editable = () => creating() && !!board && active && stable && !intro && !redeal && actionCount() === 0;
  const queue = (command: string) => { if (running && !pause.paused && !replays.isPlaying) commands.push(command); };
  /** Freeplay mode: every change to the board and every swap is a recorded command, so replays repeat them in order. */
  function createCommand(command: string): void {
    if (!board || !creating()) return;
    if (command.startsWith('swap:')) {
      const [x, y] = command.slice(5).split(',').map(Number);
      cursor = [x, y];
      swapAt(x, y);
      return;
    }
    if (!editable()) return;
    let changed = false;
    if (command.startsWith('paint:')) {
      const [x, y, what] = command.slice(6).split(',');
      changed = paintSquare(board, Number(x), Number(y), what);
    } else if (command.startsWith('fill:')) changed = fillBoard(board, command.slice(5));
    else if (command.startsWith('load:')) {
      const cells = readBoardCode(command.slice(5));
      if (cells) { board.cells.splice(0, cells.length, ...cells); changed = true; }
    } else if (command === 'generate') {
      moonView.reset();
      board = createHaulBoard(random, mode, werewolfMoons);
      board.populate();
      board.gemRates = [...gemRates];
      changed = true;
    }
    if (changed) shown = [...board.cells];
  }
  /** The square under the pointer, y = 0 at the bottom. */
  const squareAt = (p: Point): Point | null => {
    const x = Math.floor((p[0] - BOARD_X) / CELL), y = H - 1 - Math.floor((p[1] - BOARD_Y) / CELL);
    return x >= 0 && x < W && y >= 0 && y < H ? [x, y] : null;
  };
  const paintAt = (p: Point, what: string) => {
    const at = squareAt(p);
    if (at && board && paintOf(board.get(at[0], at[1])) !== what) queue(`paint:${at[0]},${at[1]},${what}`);
  };

  function start(): void {
    pause.resume();
    createStarted = mode === 'create';
    commands = [];
    paintWith = null;
    painting = false;
    pasteNote = '';
    warning.reset();
    if (!replays.isPlaying) rng.beginSession(seedMode.next());
    replays.begin({ mode, clearPack, roundSecs, spawnDelay, gemRates: [...gemRates], coinsPerChest, chestRules, trainingRules, dismissRules, impossibleChests, werewolfMoons, timings: { ...timings } }, rng.snapshot());
    dismissRequested = false;
    chestSupply = new ChestSupply(coinsPerChest, ticks(), chestRules === 5 && chestMode() ? 'cycle' : !twoChestMode() ? 'initial' : chestRules === 4 ? 'wait' : chestRules === 3 ? 'clear' : 'initial', timings.chestDelayMs);
    chestMeter = chestRules >= 2 ? chestSupply.meter : new ChestMeter(coinsPerChest);
    chestEarned = false;
    sparks = [];
    flyers = [];
    minis = [];
    texts = [];
    timers = [];
    tally = emptyTally();
    duty.clear();
    gold = 0;
    netStart = 0;
    hauling = false;
    pull = null;
    handsUp = true;
    running = true;
    finished = false;
    hold.clear();
    active = false;
    cursor = [4, 6];
    lastMouse = [-1, -1];
    roundEnd = 0;
    clockStart = 0;
    clearMs = 0;
    deal(1, () => {
      sounds.play('big_combo');
      active = true;
      if (timed()) roundEnd = ticks() + roundSecs * 1000;
      clockStart = ticks();
    });
  }

  function dismissBoard(): void {
    if (!running || !board) return;
    if (dismissRules === 1) {
      if (!active || intro || !stable || actionCount() || landing || redeal) return;
      replaceDismissedBoard();
      return;
    }
    dismissRequested = true;
    finishDismiss();
  }

  /** Keep the in-progress move and its timing until every cascade haul has been credited. */
  function finishDismiss(): void {
    if (!dismissRequested || !running || intro || !stable || actionCount()) return;
    dismissRequested = false;
    if (roundEnd && ticks() >= roundEnd) { stop(); return; }
    replaceDismissedBoard();
  }

  function replaceDismissedBoard(): void {
    active = false;
    sparks = []; flyers = []; minis = []; texts = []; timers = [];
    netStart = 0; hauling = false; pull = null; handsUp = true; redealAt = 0; clearMs = 0;
    deal(3, () => { active = true; });
  }

  /** Undo only this attempt, including its random draws; the session clock keeps running. */
  function retryBoard(): void {
    if (!running || !edgeStart || (roundEnd && ticks() >= roundEnd)) return;
    const original = edgeStart;
    rng.restore(original.seed);
    tally = { ...original.tally, chestsByType: [...original.tally.chestsByType] };
    gold = original.gold;
    cursor = [...original.cursor]; lastMouse = [-1, -1]; dismissRequested = false;
    replaceDismissedBoard();
  }

  /** The score a mode keeps a best of: chests hauled, coin points or spawn-drill points. */
  function score(): number {
    if (spawnDrill()) return tally.spawnScore;
    if (colourDrill()) return tally.cleanups;
    if (mode === 'clear' || chestMode()) return tally.chests;
    return tally.points;
  }

  function stop(): void {
    // A round counts when its time is up, or in clear mode when the board is cleared; not when stopped early.
    const completed = timed() && !!roundEnd && ticks() >= roundEnd;
    const wasRunning = running;
    const report = wasRunning ? endReport() : duty.last;
    const finishedReplay = replays.finish(`${score()} ${mode === 'clear' || chestMode() ? 'chests' : 'points'}`, report);
    if (completed && wasRunning && !replays.isPlaying) store.addHistory(bestKey(), {
      score: score(),
      ...duty.fields(report),
      ...(finishedReplay ? { replayAt: finishedReplay.at, replayId: finishedReplay.runId ?? ''} : {}),
    });
    stoppedAt = ticks();
    running = false;
    dismissRequested = false;
    active = false;
    finished = true;
    intro = null;
    timers = [];
    const best = bests[bestKey()];
    const better = store.scoresEnabled && !replays.isPlaying && completed && (best === undefined || score() > best);
    if (better) {
      bests[bestKey()] = score();
      store.set('bestPoints', bests);
    }
  }

  /** Only Vampire mode has published thresholds; rate its chests at a two-minute pace. */
  function endReport() {
    const rated = !werewolfMoons && (mode === '2' || mode === 'chests2');
    return duty.end({
      mode: inChallenges() ? CHALLENGES.find((c) => c.value === challenge())?.label : MODES.find((m) => m.value === mode)?.label,
      performance: duty.rate(rated ? 'vampirateChests' : null,
        rated && clockStart ? twoMinuteScore(tally.chests, ticks() - clockStart, roundSecs * 1000) : null),
      score: { label: scoreLabel(), value: String(score()) },
      cleared: mode === '0' ? [{ label: 'Treasure Hauled', items: [
        { icon: 'haul-coin', label: 'coins', count: tally.coins },
        { icon: 'haul-ruby', label: 'rubies', count: tally.rubies },
        { icon: 'haul-emerald', label: 'emeralds', count: tally.emeralds },
      ] }] : [{ label: spawnDrill() || mode === 'clear' ? 'Chests Cleared' : 'Chests Hauled', items: [
        ...['small', 'medium', 'large'].map((size, i) => ({
          icon: `${artwork === 'classic' ? 'chest' : artwork === 'werewolf' ? 'werewolf-haul-chest' : `${artwork}-chest`}-${size}`,
          // A completed challenge counts whether or not its chest was hauled.
          label: `${size} chests`, count: spawnDrill() || colourDrill() ? tally.tasksByType[i] : tally.chestsByType[i],
        })),
      ] }],
    });
  }

  /** Moves a square's piece to another square over the duration (DropBoardView.a_). */
  function move(piece: number, fx: number, fy: number, tx: number, ty: number, duration: number): void {
    if (fy >= 0 && fy < H) shown[fy * W + fx] = EMPTY;
    movers.push({ piece, from: cellXY(fx, fy), to: cellXY(tx, ty), start: ticks(), duration, tx, ty });
  }

  /** Clears a piece: it stays until the blast reaches it, then sparks and flies up to the net. */
  function clearFx(c: Cleared, removeSprite = true): void {
    if (removeSprite) shown[c.y * W + c.x] = EMPTY;
    const now = ticks();
    fades.push({ piece: c.piece, x: c.x, y: c.y, until: now + c.delay });
    later(c.delay, () => {
      let [px, py] = cellXY(c.x, c.y);
      const chest = isChest(c.piece);
      const sheet = c.piece === RUBY ? 'sparks_ruby' : c.piece === EMERALD ? 'sparks_emerald' : 'sparks';
      const at = ticks();
      for (let i = 0; i < 5; i++) {
        sparks.push({ sheet: sheet, x: chest ? px + 23 : px, y: chest ? py - 23 : py, angle: (Math.PI * 2 * i) / 5, start: at });
      }
      if (!chest || isChestOrigin(c.piece)) {
        [px, py] = cellXY(c.x, c.y);
        flyers.push({ piece: c.piece, x: px, y: py, start: at, amp: fxRng.random() * 10, period: 100 + fxRng.integer(0, 99), fps: 15 + fxRng.integer(0, 14) });
        startHauling();
      }
    });
  }

  /** Sounds for cleared pieces: each kind once per blast wave. */
  function clearSounds(cleared: Cleared[]): void {
    const heard = new Set<string>();
    for (const c of cleared) {
      const key = `${c.delay}:${c.piece}`;
      if (heard.has(key)) continue;
      heard.add(key);
      playLater(c.piece === RUBY ? 'ruby' : c.piece === EMERALD ? 'emerald' : 'piece_destroy', c.delay);
    }
  }

  function countCleared(cleared: Cleared[]): void {
    if (chestMode() && chestRules >= 2) chestSupply.addCleared(cleared, ticks());
    for (const c of cleared) {
      if (c.piece === RUBY || c.piece === EMERALD) {
        tally.gems++;
        if (c.piece === RUBY) tally.rubies++;
        else tally.emeralds++;
      }
      else if (!isChest(c.piece)) tally.coins++;
    }
  }

  function swapAt(x: number, y: number): void {
    if (!board || !active || !stable || intro || redeal || landing || clearMs || actionCount() > 0 || (roundEnd && ticks() >= roundEnd)) return;
    sendChests();
    if (chestMode() && chestRules >= 2) chestSupply.beginMove(board, chestLimit(), ticks());
    const result = board.swap(x, y);
    if (result.kind === 'illegal') return;
    if (result.kind === 'gem') {
      tally.moves++;
      const cleared = blastTimed(result.cleared);
      if (cleared.length && firstClearAt === null) firstClearAt = ticks();
      clearSounds(cleared);
      countCleared(cleared);
      for (const c of cleared) clearFx(c);
      stable = false;
    } else {
      // The two pieces trade places over 250ms.
      sounds.play('piece_swap');
      move(result.upper, x, y, x, y - 1, timings.swapMs);
      move(result.lower, x, y - 1, x, y, timings.swapMs);
      if (result.kind === 'swap') {
        tally.moves++;
        stable = false;
      }
    }
  }

  /** Supplies spawn drills and preserves the chest scheduling used by historical replays. */
  function sendChests(): void {
    if (!board) return;
    // Spawn drills: one chest waits at the bottom for the next qualifying gap.
    if (spawnDrill()) {
      if (!board.chestList.length) board.chestList.push({ value: rng.integer(0, 2), size: 0 });
      return;
    }
    if (chestMode()) {
      if (chestRules >= 2) return;
      // The first chest is sent as the game starts; the rest are earned (awardChests) and wait for room under the limit.
      let count = board.chestList.length + board.pending.length;
      for (const p of board.cells) if (isChestOrigin(p)) count++;
      if (tally.moves === 0 && count === 0) chestEarned = true;
      if (chestEarned && count < chestLimit()) {
        board.pending.push({ value: pickChestValue(), size: 0 });
        chestEarned = false;
      }
      return;
    }
    const want = mode === 'clear' || mode === '0' || mode === 'create' ? 0 : Number(mode);
    let count = board.chestList.length + board.pending.length;
    for (const p of board.cells) if (isChestOrigin(p)) count++;
    for (; count < want; count++) board.pending.push({ value: rng.integer(0, 2), size: 0 });
  }

  /** A chest's value (its picture): low, medium or high by the game's shallow-end weights. */
  function pickChestValue(): number {
    let r = random() * CHEST_VALUE_WEIGHTS.reduce((a, b) => a + b, 0);
    for (let v = 0; v < CHEST_VALUE_WEIGHTS.length; v++) if ((r -= CHEST_VALUE_WEIGHTS[v]) < 0) return v;
    return 0;
  }

  /** Historical replays earned one waiting chest from each move's point total. */
  function awardChests(points: number): void {
    if (!chestMode() || !board || chestRules >= 2) return;
    if (chestMeter.add(points) > 0) chestEarned = true;
    sendChests();
  }

  function animate(step: Step): void {
    if (chestRules === 4 && twoChestMode() && board) chestSupply.observe(board, ticks());
    if (step.kind === 'rise') {
      for (const m of step.moves) {
        if (m.fy < 0 && m.piece === RUBY) tally.rubiesSpawned++;
        if (m.fy < 0 && m.piece === EMERALD) tally.emeraldsSpawned++;
        const duration = timings.riseMs * Math.abs(m.ty - m.fy);
        move(m.piece, m.fx, m.fy, m.tx, m.ty, duration);
      }
      const spawned = spawnDrill() ? step.moves.find((m) => isChestOrigin(m.piece) && m.fy < 0) : undefined;
      if (spawned) {
        // The middle four columns are 2-5; the chest is scored once it has floated up and the board has settled.
        landing = { x: spawned.tx, middle: spawned.tx >= 2 && spawned.tx + 1 <= W - 3, hauled: false };
      }
    } else if (step.kind === 'haul') {
      tally.chests += step.chests.length;
      for (const chest of step.chests) tally.chestsByType[chestValue(chest.piece)]++;
      if (landing && step.chests.some((c) => c.x === landing!.x)) landing.hauled = true;
      // Colour Cleanup ends on its colour, not the chest.
      if (mode === 'clear' && colourGoal === null) {
        clearMs = ticks() - clockStart;
        sounds.play('big_combo');
      }
      // The chest's top-left square goes twice: once for the chest and once with its squares.
      for (const chest of step.chests) clearFx({ x: chest.x, y: H - 1, piece: chest.piece, delay: 0 });
      clearSounds(step.cleared);
      for (const c of step.cleared) clearFx(c);
    } else if (step.kind === 'moon') {
      moonView.fire(step.moon, step.blast, ticks());
      sounds.play('moon_fire');
      if (step.cleared.length && firstClearAt === null) firstClearAt = ticks();
      countCleared(step.cleared);
      for (const c of step.cleared) clearFx(c);
    } else {
      if (step.cleared.length && firstClearAt === null) firstClearAt = ticks();
      clearSounds(step.cleared);
      countCleared(step.cleared);
      for (const c of step.cleared) clearFx(c);
      if (step.message) {
        if (step.message.sound) sounds.play(step.message.sound);
        say(step.message, step.points);
      }
    }
  }

  /** The board settles one step at a time once nothing is moving. */
  function evolve(): void {
    if (!board || intro || actionCount() > 0) return;
    if (redeal) {
      if (dismissRequested) return;
      // The chest has landed and been scored: it shows for half a second, then a new board floats in.
      if (!redealAt) redealAt = ticks() + 500;
      if (ticks() < redealAt) return;
      if (roundEnd && ticks() >= roundEnd) stop();
      else deal(3, () => { active = true; });
      return;
    }
    if (stable) {
      if (chestRules === 4 && twoChestMode()) chestSupply.release(board, ticks(), pickChestValue);
      return;
    }
    if (chestMode() && chestRules >= 2) chestSupply.release(board, ticks(), pickChestValue);
    const step = board.step();
    if (step) {
      animate(step);
      return;
    }
    stable = true;
    if (chestRules === 4 && twoChestMode()) chestSupply.endMove(board, 2, ticks());
    const points = board.settle();
    tally.points += points;
    tally.bestMove = Math.max(tally.bestMove, points);
    awardChests(points);
    if (landing) scoreSpawn(landing);
    else if (mode === 'clear' && colourGoal !== null && !colourAboveChest(board.cells, colourChestX, colourGoal)) {
      // Colour Cleanup: no coin of the problem colour is left above the chest, so the scenario is done.
      tally.cleanups++;
      const origin = board.cells.findIndex(isChestOrigin);
      tally.tasksByType[origin >= 0 ? chestValue(board.cells[origin]) : 0]++;
      sounds.play('big_combo');
      colourGoal = null;
      if (roundEnd && ticks() >= roundEnd) stop();
      else {
        active = false;
        redeal = true;
        redealAt = 0;
      }
    } else if (roundEnd && ticks() >= roundEnd) stop();
    else if (mode === 'clear' && clearMs) {
      clearMs = 0;
      active = false;
      redeal = true;
      redealAt = 0;
    }
  }

  /**
   * Spawn mode, once the chest has landed: a chest in the middle four columns scores 3, plus
   * 12 less the pieces still above it in its two columns (12 is what's above a chest on the
   * bottom two rows; a chest that floats all the way up and is hauled has none left). A chest
   * anywhere else scores -9. Rubies instead checks the blast and scores covered
   * chest columns with no remaining bad-column blockers. Both deal a fresh board.
   */
  function scoreSpawn(chest: { x: number; middle: boolean; hauled: boolean }): void {
    landing = null;
    let above = 0;
    let row = H - 1;
    if (!chest.hauled && board) {
      for (let y = 0; y < H; y++) if (isChestOrigin(board.get(chest.x, y))) row = y;
      for (let y = row + 1; y < H; y++) for (const x of [chest.x, chest.x + 1]) if (board.get(x, y) !== EMPTY) above++;
    }
    const gained = mode === 'rubies' ? board ? rubySpawnScore(board, chest.x) : 0 : chest.middle ? SPAWN_POINTS + MAX_ABOVE - above : BAD_SPAWN;
    tally.spawned++;
    if (chest.middle) tally.middle++;
    tally.spawnScore += gained;
    const success = mode === 'rubies' ? gained > 0 : chest.middle;
    if (success) tally.tasksByType[board && !chest.hauled ? chestValue(board.get(chest.x, row)) : 0]++;
    sounds.play(success ? 'shiny' : 'piece_destroy');
    const [x, y] = cellXY(chest.x, row);
    texts.push({ text: gained > 0 ? `+${gained}` : String(gained), colour: success ? '#ffff00' : '#ff6060', px: 42, x: x + 10, y: Math.max(0, y - 10), w: 70, h: 50, start: ticks() });
    redeal = true;
    redealAt = 0;
  }

  function startHauling(): void {
    if (!netStart) netStart = ticks();
    if (!hauling) {
      hauling = true;
      if (!pull) {
        sounds.play('haul');
        pull = { start: ticks(), down: true };
      }
    }
  }

  // ---- Per-frame updates ----

  function updateMovers(now: number): void {
    movers = movers.filter((m) => {
      if (now < m.start + m.duration) return true;
      shown[m.ty * W + m.tx] = m.piece;
      return false;
    });
    fades = fades.filter((f) => now < f.until + 20);
  }

  function updateFlyers(now: number): void {
    flyers = flyers.filter((f) => {
      const y = Math.round(f.y - (now - f.start) * 0.6);
      const h = isChest(f.piece) ? 2 * CELL : CELL;
      if (y >= -h) return true;
      const x = Math.round(f.x + f.amp * Math.sin((Math.PI * 2 * (now - f.start)) / f.period));
      minis.push({ piece: f.piece, x: x + 44, start: now, fps: 15 + fxRng.integer(0, 14) });
      return false;
    });
    minis = minis.filter((m) => {
      if (now < m.start + 500) return true;
      gold++;
      return false;
    });
    sparks = sparks.filter((s) => now < s.start + 900);
  }

  /** The net plays at 10fps while anything is on its way, finishing its cycle; the hands follow. */
  function netFrame(now: number): number {
    if (!netStart) return 0;
    const f = Math.floor((now - netStart) / 100) % 3;
    if (inFlight() === 0) {
      hauling = false;
      if (f === 2) netStart = 0;
    }
    return f;
  }

  /** The hands' height and picture: down 350ms with open hands, up 150ms closed. */
  function handsPose(now: number): { y: number; tile: number } {
    const up = NET_LINE - 47;
    const down = NET_LINE - 16;
    if (!pull) return { y: handsUp ? up : down, tile: handsUp ? 1 : 0 };
    const t = now - pull.start;
    if (pull.down) {
      if (t < 350) return { y: up + ((down - up) * t) / 350, tile: 1 };
      pull = { start: pull.start + 350, down: false };
      return handsPose(now);
    }
    if (t < 150) return { y: down + ((up - down) * t) / 150, tile: 0 };
    handsUp = true;
    if (hauling) {
      sounds.play('haul');
      pull = { start: pull.start + 150, down: true };
      return handsPose(now);
    }
    pull = null;
    return { y: up, tile: 1 };
  }

  function drawTop(now: number): void {
    const top = TOP;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WIDTH, top);
    ctx.clip();
    const pile = img('gold_pile');
    drawImage(ctx, pile, 0, NET_LINE - Math.max(0, Math.min(pile.height, Math.round((gold / 10000) * pile.height))));
    const pose = handsPose(now);
    drawImage(ctx, hands, pose.tile * 58, 0, 58, 73, 225 - 29, Math.trunc(pose.y), 58, 73);
    drawImage(ctx, img('net_haul'), netFrame(now) * 450, 0, 450, 109, 0, NET_LINE - 9, 450, 109);
    // Mini pieces come up from the board to the net in 300ms, then drop into it in 200ms.
    for (const m of minis) {
      const chest = isChest(m.piece);
      const size = chest ? 2 * MINI : MINI;
      const t = now - m.start;
      const mid = NET_LINE + size / 2;
      const y = t < 300 ? top + ((mid - top) * t) / 300 : mid + ((NET_LINE - size - mid) * (t - 300)) / 200;
      if (chest) drawImage(ctx, img(chestSheet(true)), chestValue(m.piece) * size, 0, size, size, m.x, Math.trunc(y), size, size);
      else drawFrame(img(`minipiece${m.piece}`), MINI, m.fps, m.start, now, m.x, y);
    }
    ctx.restore();
  }

  function drawBoard(now: number): void {
    ctx.save();
    ctx.translate(BOARD_X, BOARD_Y);
    ctx.beginPath();
    ctx.rect(0, 0, BOARD, BOARD);
    ctx.clip();
    if (intro) {
      const t = now - intro.start;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const d = intro.durations[y * W + x];
          const [px, py] = cellXY(x, y);
          drawPiece(shown[y * W + x], px, py + 360 * Math.max(0, 1 - t / d));
        }
      }
    } else {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) drawPiece(shown[y * W + x], ...cellXY(x, y));
    }
    for (const f of fades) if (now < f.until) drawPiece(f.piece, ...cellXY(f.x, f.y));
    for (const m of movers) {
      const t = Math.min(1, (now - m.start) / m.duration);
      drawPiece(m.piece, Math.trunc(m.from[0] + (m.to[0] - m.from[0]) * t), Math.trunc(m.from[1] + (m.to[1] - m.from[1]) * t));
    }
    if (board instanceof WerewolfHaulBoard && !intro) moonView.draw(ctx, board.moons.active, now);
    if (showEmeraldSightLines && board && !intro && stable && actionCount() === 0) drawEmeraldSightLines();
    if (active && board) {
      const cursorImage = img('cursor');
      drawImage(ctx, cursorImage, cursor[0] * CELL - (cursorImage.width - CELL) / 2,
        (H - 1 - cursor[1]) * CELL - (cursorImage.height - 2 * CELL) / 2);
    }
    // Sparks fly out for 900ms, fading after the first 200ms.
    for (const s of sparks) {
      const t = now - s.start;
      const late = Math.max(0, t - 200);
      const x = s.x + Math.round(t * Math.cos(s.angle) * 0.12 + 3e-5 * late * late);
      const y = s.y + Math.round(t * (Math.sin(s.angle) * 0.12 + 1e-4 * t));
      ctx.globalAlpha = Math.max(0, Math.min(1, 1 - late / 700));
      drawFrame(img(s.sheet), 39, 15, s.start, now, x, y);
      ctx.globalAlpha = 1;
    }
    for (const f of flyers) {
      const t = now - f.start;
      const x = Math.round(f.x + f.amp * Math.sin((Math.PI * 2 * t) / f.period));
      const y = Math.round(f.y - t * 0.6);
      if (isChest(f.piece)) drawPiece(f.piece, x, y);
      else drawFrame(img(`piece${f.piece}`), CELL, f.fps, f.start, now, x, y);
    }
    drawTexts(now);
    ctx.restore();
  }

  /** Trace all four diagonals; chests do not block the view or become blast targets. */
  function drawEmeraldSightLines(): void {
    if (!board) return;
    const x = Math.floor((input.mouse[0] - BOARD_X) / CELL);
    const y = H - 1 - Math.floor((input.mouse[1] - BOARD_Y) / CELL);
    if (x < 0 || x >= W || y < 0 || y >= H || board.get(x, y) !== EMERALD) return;
    ctx.save();
    ctx.strokeStyle = '#c5ffe0';
    ctx.fillStyle = 'rgba(87, 232, 157, 0.26)';
    ctx.lineWidth = 2.5;
    const [sx, sy] = cellXY(x, y);
    ctx.strokeRect(sx + 3, sy + 3, CELL - 6, CELL - 6);
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      let endX = sx + CELL / 2;
      let endY = sy + CELL / 2;
      for (let xx = x + dx, yy = y + dy; xx >= 0 && xx < W && yy >= 0 && yy < H; xx += dx, yy += dy) {
        const [px, py] = cellXY(xx, yy);
        endX = px + CELL / 2;
        endY = py + CELL / 2;
        const piece = board.get(xx, yy);
        if (piece !== EMPTY && !isChest(piece)) {
          ctx.fillRect(px + 3, py + 3, CELL - 6, CELL - 6);
          ctx.strokeRect(px + 5, py + 5, CELL - 10, CELL - 10);
        }
      }
      ctx.beginPath();
      ctx.moveTo(sx + CELL / 2, sy + CELL / 2);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTexts(now: number): void {
    texts = texts.filter((t) => now < t.start + FLOAT_MS);
    for (const t of texts) {
      const { dy, alpha } = floatAt(now - t.start);
      drawGameText(ctx, t.text, t.x, t.y + dy, { px: t.px, fill: t.colour, alpha });
    }
  }

  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

  function banner(text: string, y: number): void {
    drawPauseLabel(ctx, text, WIDTH / 2, y, BOARD);
  }

  function moveCursor(dx: number, dy: number): void {
    if (!active) return;
    // The cursor covers a square and the one below it, so its row is never the bottom one.
    const x = Math.max(cursor[0] + dx, 0);
    const y = Math.max(cursor[1] + dy, 1);
    if (x < W && y < H) cursor = [x, y];
  }

  function frame(events: InputEvent[]): void {
    const liveEvents = pause.input(events, 'treasure-haul', running);
    if (liveEvents === null) return;
    events = liveEvents;
    const liveCommands = replays.isPlaying ? [] : commands.splice(0);
    for (const command of liveCommands) replays.command(command);
    const routed = replays.frame(events, input.mouse, ticks());
    events = routed.events;
    input.mouse = routed.mouse;
    const now = ticks();
    if (!routed.renderOnly) {
      for (const command of [...liveCommands, ...routed.commands]) {
        if (command === 'dismiss') dismissBoard();
        else if (command === 'retry') retryBoard();
        else createCommand(command);
      }
      const onBoard = (p: Point) => p[0] >= BOARD_X && p[0] < BOARD_X + BOARD && p[1] >= BOARD_Y && p[1] < BOARD_Y + BOARD;
      // The cursor follows the mouse over the board: the square under it and the one below (HaulBoardView.c(int, int)).
      if (active && onBoard(input.mouse) && (input.mouse[0] !== lastMouse[0] || input.mouse[1] !== lastMouse[1])) {
        const cx = Math.max(0, Math.min(Math.floor((input.mouse[0] - BOARD_X) / CELL), W - 1));
        const cy = Math.min(H - 1, H - Math.floor((input.mouse[1] - BOARD_Y) / CELL));
        cursor = [cx, cy];
      }
      const moved = input.mouse[0] !== lastMouse[0] || input.mouse[1] !== lastMouse[1];
      lastMouse = input.mouse;
      // A Freeplay replay's swaps and paints are commands, so its recorded clicks and keys only move the cursor.
      const creatingLive = creating() && !replays.isPlaying;
      if (creatingLive && moved) {
        if (paintWith !== null) paintAt(input.mouse, paintWith);
        else if (painting && palettePaint !== null) paintAt(input.mouse, palettePaint);
      }
      const swapHere = () => {
        if (creatingLive) queue(`swap:${cursor[0]},${cursor[1]}`);
        else if (!creating()) swapAt(cursor[0], cursor[1]);
      };
      for (const event of events) {
        if (creatingLive && event.type === 'mousedown' && event.button === 1 && palettePaint !== null) { paintAt(event.pos, palettePaint); painting = true; continue; }
        if (creatingLive && event.type === 'mouseup' && event.button === 1 && painting) { painting = false; continue; }
        if (creatingLive && event.type === 'mousedown' && (event.button === 4 || event.button === 5)) {
          // The wheel cycles the coin or gem under the pointer.
          const at = squareAt(event.pos);
          const i = at && board ? PAINTABLE.slice(0, 6).indexOf(paintOf(board.get(at[0], at[1])) as typeof PAINTABLE[number]) : -1;
          if (at && i >= 0) paintAt(event.pos, PAINTABLE[(i + (event.button === 4 ? 1 : 5)) % 6]);
          continue;
        }
        const paintKey = event.type === 'keydown' || event.type === 'keyup' ? PAINT_KEYS.find((k) => keyMatches(event.key, 'treasure-haul', k.id, k.defaultKey)) : undefined;
        if (paintKey) {
          if (!creatingLive) continue;
          if (event.type === 'keydown') { paintWith = paintKey.paint; paintAt(input.mouse, paintKey.paint); }
          else if (paintWith === paintKey.paint) paintWith = null;
          continue;
        }
        if (event.type === 'mousedown' && event.button <= 3 && onBoard(event.pos)) swapHere();
        else if (event.type === 'keydown') {
          if (keyMatches(event.key, 'treasure-haul', 'left', 'arrowleft')) moveCursor(-1, 0);
          else if (keyMatches(event.key, 'treasure-haul', 'right', 'arrowright')) moveCursor(1, 0);
          else if (keyMatches(event.key, 'treasure-haul', 'up', 'arrowup')) moveCursor(0, 1);
          else if (keyMatches(event.key, 'treasure-haul', 'down', 'arrowdown')) moveCursor(0, -1);
          else if (keyMatches(event.key, 'treasure-haul', 'swap', 'space', ['enter'])) swapHere();
        }
      }

      for (const timer of timers.filter((t) => now >= t.at)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.run();
      }
      updateMovers(now);
      updateFlyers(now);
      if (running) {
        warning.update(roundEnd ? roundEnd - now : null);
        evolve();
        finishDismiss();
        // Time's up: no more swaps, and the round ends once the board settles.
        if (running && roundEnd && now >= roundEnd) {
          active = false;
          if (stable && actionCount() === 0) { stop(); hold.start(); }
        }
      }
      handsPose(now);
      netFrame(now);

    }

    if (replays.isSeeking || replays.isAdvancing) return;
    screen.fill('#000');
    if (artwork === 'vampirate' || artwork === 'werewolf') {
      // Align the frame with the existing grid so artwork changes preserve pointer and replay positions.
      const sourceTop = TOP - 20;
      const background = img('background');
      drawImage(ctx, background, 0, 0, WIDTH, sourceTop, 0, 0, WIDTH, TOP);
      drawImage(ctx, background, 0, sourceTop, WIDTH, background.height - sourceTop,
        0, TOP, WIDTH, background.height - sourceTop);
    } else screen.blit(img('background'), 0, 0);
    drawTop(now);
    drawBoard(now);
    if (!running && !board) banner(mode === 'create' ? 'Press Start, then paint any board' : 'Press Start to haul treasure', BOARD_Y + 180);
    else if (finished) banner(clearMs ? `Hauled in ${seconds(clearMs)}` : roundEnd && now >= roundEnd ? "Time's up!" : 'Stopped', BOARD_Y + 180);
    replays.drawOverlay(ctx);
  }

  pause.install(panel, () => running);

  // ---- Panel ----

  /** The clock's now: it stops when the game does. */
  const clockNow = () => (running ? ticks() : stoppedAt);
  panel.clock(() => {
    if (!timed()) return null;
    const ms = roundEnd ? roundEnd - clockNow() : roundSecs * 1000;
    return { label: 'Time left', ms, countdown: true, warn: running && ms < 10000 };
  });

  const replayBindings = [
    { id: 'pause', label: 'Pause / resume', defaultKey: 'Escape' },
    { id: 'left', label: 'Move left', defaultKey: 'ArrowLeft' },
    { id: 'right', label: 'Move right', defaultKey: 'ArrowRight' },
    { id: 'up', label: 'Move up', defaultKey: 'ArrowUp' },
    { id: 'down', label: 'Move down', defaultKey: 'ArrowDown' },
    { id: 'swap', label: 'Swap pieces', defaultKey: 'Space' },
    ...PAINT_KEYS.map(({ id, label, defaultKey }) => ({ id, label, defaultKey })),
  ];
  panel.controls('treasure-haul', replayBindings);
  const session = panel.settings.group('Game');
  const inChallenges = () => mode === 'spawn' || mode === 'rubies' || mode === 'clear';
  const challenge = (): Challenge => (mode === 'clear' ? clearPack : mode === 'rubies' ? 'rubies' : 'spawn');
  const setChallenge = (c: Challenge) => {
    if (c === 'spawn' || c === 'rubies') mode = c;
    else {
      mode = 'clear';
      clearPack = c;
      store.set('clearPack', c);
    }
    store.set('mode', mode);
  };
  session.select('Mode', MODE_CHOICES, () => (inChallenges() ? 'challenges' : (mode as ModeChoice)), (m) => {
    if (m === 'challenges') setChallenge(store.get<Challenge>('challenge', 'spawn'));
    else {
      mode = m;
      store.set('mode', m);
      const preset = gameMode(m);
      if (preset) {
        artwork = preset.artwork;
        displayPreferences.set('artwork', artwork);
      }
    }
  }, {});
  session.select('Challenge', CHALLENGES, challenge, (c) => {
    setChallenge(c);
    store.set('challenge', c);
  }, { hidden: () => !inChallenges() });
  const actions = panel.group();
  // Starting while a replay is open closes it and starts a game of your own.
  actions.button('Start', () => { if (replays.isPlaying) { replays.stop(); if (replays.isPlaying) return; } if (running) stop(); else start(); }, { variant: 'primary', label: () => (replays?.isPlaying ? 'Start' : running ? 'Stop' : finished ? 'Play again' : 'Start') });

  actions.button('Dismiss', () => {
    if (dismissRequested) return;
    replays.command('dismiss');
    dismissBoard();
  }, {
    label: () => dismissRequested ? 'Dismissing…' : 'Dismiss',
    disabled: () => !running || !!replays?.isPlaying || (dismissRules === 1 && (!active || !!intro || !stable || !!actionCount() || !!landing || redeal || pause.paused)),
    title: 'Finish the current cascade, count its hauls, and deal a fresh board; keep the session score and timer running.',
  });
  actions.button('Retry', () => {
    if (!running || !edgeStart || (roundEnd && ticks() >= roundEnd)) return;
    replays.command('retry');
    retryBoard();
  }, { hidden: () => mode !== 'clear' || clearPack !== 'edges' || trainingRules < 5,
    disabled: () => !running || !edgeStart || !!replays?.isPlaying || !!(roundEnd && ticks() >= roundEnd),
    title: 'Restore this chest, all starting pieces and the same refills. Undo this attempt’s score changes and keep the session timer running.' });

  // The board's text can be copied in any mode, and pasted, dealt anew or painted while playing in Freeplay.
  const createOnly = () => mode !== 'create';
  const editing = () => !editable() || pause.paused || !!replays?.isPlaying;
  const boardGroup = panel.group('Board');
  boardGroup.button('Copy', () => { if (board) copyText(boardCode(board), 'Copy this board:'); }, { disabled: () => !board, title: 'Copy the board' });
  boardGroup.button('Paste', () => void pasteText('Paste a board:').then((text) => {
    if (text === null) return;
    if (readBoardCode(text)) { pasteNote = ''; queue(`load:${text.trim()}`); }
    else pasteNote = 'That isn’t a Treasure Haul board. Boards copied here start with T.';
  }), { hidden: createOnly, disabled: editing, title: 'Play a board from a pasted copy' });
  boardGroup.button('Generate', () => {
    queue('generate');
    window.setTimeout(() => { if (board) copyText(boardCode(board), 'Copy this board:'); }, 50);
  }, { hidden: createOnly, disabled: editing, title: 'Deal a new board and copy it' });
  const palette = document.createElement('div');
  palette.className = 'piece-palette';
  PAINTABLE.forEach((what, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'panel-button';
    const icon = document.createElement('canvas');
    icon.width = icon.height = CELL;
    icon.setAttribute('aria-hidden', 'true');
    let iconArt = '';
    button.append(icon, document.createTextNode(`${i + 1} · ${PIECE_NAMES[i]}`));
    button.addEventListener('click', () => { palettePaint = palettePaint === what ? null : what; panel.used(); });
    panel.addSync(() => {
      button.disabled = !creating();
      button.setAttribute('aria-pressed', String(palettePaint === what));
      const key = `${artwork}:${artworkRevision()}`;
      if (iconArt === key) return;
      iconArt = key;
      paintArtwork(icon, CELL, CELL, iconCtx => {
      const chest = 'LMH'.indexOf(what);
      if (chest >= 0) drawImage(iconCtx, img(chestSheet(false)), chest * 2 * CELL, 0, 2 * CELL, 2 * CELL, 0, 0, CELL, CELL);
      else drawImage(iconCtx, img(`piece${what === 'R' ? RUBY : what === 'E' ? EMERALD : what}`), 0, 0, CELL, CELL, 0, 0, CELL, CELL);
      });
    });
    palette.append(button);
  });
  boardGroup.append(palette, { hidden: createOnly });
  boardGroup.button('Fill board', () => queue(`fill:${palettePaint !== null && !'LMH'.includes(palettePaint) ? palettePaint : '0'}`),
    { hidden: createOnly, disabled: editing, title: 'Make every square the selected coin or gem' });
  boardGroup.note(() => pasteNote, { hidden: createOnly });
  boardGroup.note(() => {
    const issues = board ? boardIssues(board) : [];
    return issues.length ? `Not a board the game could deal: ${issues.join(' ')}` : '';
  }, { hidden: () => createOnly() || !running });

  const best = () => bests[bestKey()];
  const waitingChests = () => (running || finished ? chestSupply.waiting + (board?.chestList.length ?? 0) : 0);
  panel.score('Haul').stats(['', 'Now', 'Best'], () => [[
    scoreLabel(),
    String(score()), timed() && best() !== undefined ? String(best()) : '—',
  ], ...(chestMode() && chestRules >= 2 ? [
    ...(showCoinProgress ? [['Coins toward next chest', `${chestMeter.coins} / ${coinsPerChest}`, '—']] : []),
    ...(showWaitingChests ? [['Chests waiting', String(waitingChests()), '—']] : []),
  ] : [])]);
  const duty = dutyDesk(panel, store, 'treasure-haul', 'Treasure Haul', RATING_SCALES, {
    shown: (id) => !werewolfMoons && (id === 'vampirateChests' ? (mode === '2' || mode === 'chests2') : mode === '0'),
  });
  panel.results(() => finished && !hold.holding ? {
    title: 'Treasure Haul results',
    report: duty.last,
    averages: duty.averages(timed() ? store.sessionHistory(bestKey()) : null,
      { scoreLabel: scoreLabel() }),
    recent: duty.recent(timed() ? store.history(bestKey()) : null, { scoreLabel: scoreLabel() }),
    rows: resultRows(),
  } : null);

  /** The session's stats, only those that mean something for the mode or challenge. */
  function resultRows(): string[][] {
    const rows = [
      [scoreLabel(), String(score())],
      ['Time', `${(clockStart ? Math.max(0, stoppedAt - clockStart) / 1000 : 0).toFixed(2)}s`],
      ['Moves', String(tally.moves)],
    ];
    const perEach = (n: number) => (n ? (tally.moves / n).toFixed(1) : '—');
    if (mode === 'spawn') return [...rows, ['Chests in middle', `${tally.middle} / ${tally.spawned}`]];
    if (mode === 'rubies') return [...rows, ['Chests spawned', String(tally.spawned)]];
    if (colourDrill()) return [...rows, ['Moves per clear', perEach(tally.cleanups)]];
    if (mode === 'clear') return [...rows, ['Moves per chest', perEach(tally.chests)], ...(clearPack === 'standard' ? [] : [['Gems used', String(tally.gems)]])];
    if (mode === '0') return [...rows, ['Best move', String(tally.bestMove)], ['Coins', String(tally.coins)], ['Gems', String(tally.gems)]];
    return [...rows, ['Gems', String(tally.gems)], ['Rubies spawned', String(tally.rubiesSpawned)], ['Emeralds spawned', String(tally.emeraldsSpawned)]];
  }
  const replayAction = {
    available: (game: GameRecord) => typeof game.replayAt === 'number' && (replays?.hasPlayableAt(game.replayAt, typeof game.replayId === 'string' ? game.replayId : undefined) ?? false),
    play: (game: GameRecord) => { if (typeof game.replayAt === 'number') replays?.playAt(game.replayAt, typeof game.replayId === 'string' ? game.replayId : undefined); },
  };
  historyGroup(panel, () => timed() ? store.history(bestKey()) : null, [{
    label: 'Score', value: (g) => String(g.score),
  }], 'Past games', replayAction);
  session.select('Round', ROUNDS, () => roundSecs, (s) => {
    roundSecs = s;
    store.set('round', s);
  }, {});
  panel.settings.group('Rules').toggle('Werewolf moons', () => werewolfMoons, (on) => {
    if (running) stop();
    board = null;
    finished = false;
    moonView.reset();
    werewolfMoons = on;
    store.set('werewolfMoons', on);
  }, { title: 'Enable the two charging moons. Changing this ends the current game.' });
  panel.settings.group('Chests', { hidden: () => !chestMode() })
    .number('Coins per chest', () => coinsPerChest, (v) => {
      coinsPerChest = Math.max(1, Math.round(v));
      store.set('coinsPerChest', coinsPerChest);
    }, { min: 1, max: 2000, step: 10, title: 'Coins cleared to earn a chest: 100 by default. Earned chests wait at least one second and stay queued until there is room.' })
    .toggle('Each chest waits for a clear', () => chestRules === 5, (on) => {
      chestRules = on ? 5 : 4;
      store.set('chestCycle', on);
    }, { title: 'At the start, after you haul your last chest, and once you have cleared enough coins, the next chest only comes a second after your next clear.' });
  const timing = panel.settings.group('Timings', { columns: 2 });
  ([
    ['swapMs', 'Swap (ms)', 'How long two pieces take to trade places. The default is 250.'],
    ['riseMs', 'Rise per square (ms)', 'How long pieces and chests take to float up one square. The default is about 85.7.'],
    ['blastMs', 'Blast per square (ms)', 'How long a ruby or emerald blast takes to reach the next square. The default is 50.'],
    ['chestDelayMs', 'Chest delay (ms)', 'The wait between a clear and a chest coming in. The default is 1000.'],
  ] as const).forEach(([key, label, title]) => timing.number(label, () => Math.round(timings[key] * 10) / 10, (v) => {
    timings = { ...timings, [key]: Math.max(0, v) };
    store.set('timings', timings);
  }, { min: 0, max: 5000, step: key === 'chestDelayMs' ? 50 : 5, title }));
  timing.button('Defaults', () => { timings = { ...DEFAULT_TIMINGS }; store.set('timings', timings); }, {});
  panel.settings.group('Display')
    .select('Artwork', ARTWORK, () => artwork, (value) => {
      artwork = value;
      displayPreferences.set('artwork', artwork);
    }, { keepsSession: true, title: 'Choose the board and piece artwork. Haunted Seas uses classic pieces with haunted chests.' })
    .toggle('Show coin progress', () => showCoinProgress, (on) => {
      showCoinProgress = on;
      displayPreferences.set('showCoinProgress', on);
    }, { keepsSession: true, hidden: () => !chestMode(), title: 'Show coins toward the next chest in the sidebar.' })
    .toggle('Show waiting chests', () => showWaitingChests, (on) => {
      showWaitingChests = on;
      displayPreferences.set('showWaitingChests', on);
    }, { keepsSession: true, hidden: () => !chestMode(), title: 'Show the number of waiting chests in the sidebar.' })
    .toggle('Show emerald sight lines', () => showEmeraldSightLines, (on) => {
      showEmeraldSightLines = on;
      displayPreferences.set('showEmeraldSightLines', on);
    }, { keepsSession: true, title: 'Hover over an emerald to highlight its diagonals and the pieces along them; chests are passed over.' });
  panel.settings.group('Training').toggle('Impossible chests', () => impossibleChests, (on) => {
    impossibleChests = on;
    store.set('impossibleChests', on);
  }, { hidden: () => mode !== 'clear' || clearPack !== 'edges', 
    title: 'About one in five Difficult Edge Chests cannot be hauled. Practise recognising them and using Dismiss.' });
  const gems = panel.settings.group('Gem spawn rates', { columns: 2, hidden: coinOnlyDrill });
  ['Ruby (%)', 'Emerald (%)'].forEach((label, i) => gems.number(label, () => gemRates[i], (v) => {
    gemRates[i] = Math.max(0, Math.min(100 - gemRates[1 - i], v));
    store.set('gemRates', gemRates);
  }, { min: 0, max: 100, step: 0.01 }));
  gems.button('Defaults', () => { gemRates = [200 / 308, 200 / 308]; store.set('gemRates', gemRates); }, {});
  panel.settings.group('Reset').button('Reset to defaults', () => {
    mode = 'chests2';
    roundSecs = 120;
    clearPack = 'standard';
    spawnDelay = true;
    gemRates = [200 / 308, 200 / 308];
    coinsPerChest = COINS_PER_CHEST;
    timings = { ...DEFAULT_TIMINGS };
    store.set('timings', timings);
    artwork = 'vampirate';
    werewolfMoons = false;
    store.set('werewolfMoons', false);
    showCoinProgress = false;
    showWaitingChests = false;
    showEmeraldSightLines = false;
    impossibleChests = false;
    store.set('impossibleChests', impossibleChests);
    displayPreferences.set('showCoinProgress', showCoinProgress);
    displayPreferences.set('artwork', artwork);
    displayPreferences.set('showWaitingChests', showWaitingChests);
    displayPreferences.set('showEmeraldSightLines', showEmeraldSightLines);
    store.set('coinsPerChest', coinsPerChest);
    store.set('mode', mode);
    store.set('round', roundSecs);
    store.set('clearPack', clearPack);
    store.set('spawnDelay', spawnDelay);
    store.set('gemRates', gemRates);
  }, {});

  const replaySettingsCodec: ReplaySettingsCodec = {
    currentVersion: 16,
    simulatorVersion: 17,
    migrate: (version, value) => {
      if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].includes(version) || !value || typeof value !== 'object') return null;
      const s = value as Record<string, unknown>;
      return (['0', '1', '2', 'chests1', 'chests2', 'spawn', 'clear'].includes(String(s.mode)) || (version >= 8 && s.mode === 'rubies') || (version >= 14 && s.mode === 'create') || (version >= 16 && s.mode === 'wolves')) &&
        (version === 1 || (version === 2 ? s.chestRules === 2 : version >= 13 ? s.chestRules === 4 || s.chestRules === 5 : version >= 5 ? s.chestRules === 4 : s.chestRules === 2 || s.chestRules === 3)) &&
        (version < 3 || s.trainingRules === (version >= 12 ? 8 : version >= 11 ? 7 : version >= 10 ? 6 : version >= 9 ? 5 : version >= 7 ? 4 : version === 6 ? 3 : 2)) &&
        (version < 15 || typeof s.werewolfMoons === 'boolean') &&
        (version < 7 || typeof s.impossibleChests === 'boolean') &&
        (version < 4 || s.dismissRules === 2) &&
        (s.timings === undefined || validTimings(s.timings)) &&
        (s.coinsPerChest === undefined || (Number.isFinite(s.coinsPerChest) && (s.coinsPerChest as number) >= 1)) &&
        ['standard', 'efficient', 'emeralds', 'edges'].includes(String(s.clearPack)) &&
        Number.isFinite(s.roundSecs) && (s.roundSecs as number) >= 0 && typeof s.spawnDelay === 'boolean' &&
        Array.isArray(s.gemRates) && s.gemRates.length === 2 && s.gemRates.every((n) => Number.isFinite(n) && (n as number) >= 0) ? { ...s, chestRules: version === 1 ? 1 : version === 2 ? 2 : s.chestRules, trainingRules: version < 3 ? 1 : version >= 12 ? 8 : version >= 11 ? 7 : version >= 10 ? 6 : version >= 9 ? 5 : version >= 7 ? 4 : version === 6 ? 3 : 2, dismissRules: version < 4 ? 1 : 2, impossibleChests: version >= 7 ? s.impossibleChests : false, werewolfMoons: version >= 15 ? s.werewolfMoons : false } : null;
    },
  };
  type HaulSettings = { mode: Mode; clearPack: ClearPack; roundSecs: number; spawnDelay: boolean; gemRates: [number, number]; coinsPerChest?: number; chestRules?: 1 | 2 | 3 | 4 | 5; trainingRules?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; dismissRules?: 1 | 2; impossibleChests?: boolean; werewolfMoons?: boolean; timings?: Timings };
  let savedReplaySettings: HaulSettings | null = null;
  replays = new ReplayRecorder('treasure-haul', store, panel, ticks, (tape: PuzzleReplay) => {
    savedReplaySettings ??= { mode, clearPack, roundSecs, spawnDelay, gemRates: [...gemRates], coinsPerChest, chestRules, trainingRules, dismissRules, impossibleChests, werewolfMoons, timings: { ...timings } };
    const settings = tape.settings as HaulSettings;
    chestRules = settings.chestRules ?? 1;
    trainingRules = settings.trainingRules ?? 1;
    impossibleChests = settings.impossibleChests ?? false;
    dismissRules = settings.dismissRules ?? 1;
    werewolfMoons = settings.werewolfMoons ?? false;
    mode = settings.mode;
    clearPack = settings.clearPack;
    roundSecs = settings.roundSecs;
    spawnDelay = settings.spawnDelay;
    gemRates = [...settings.gemRates];
    coinsPerChest = settings.coinsPerChest ?? LEGACY_COINS_PER_CHEST;
    timings = { ...(settings.timings ?? DEFAULT_TIMINGS) };
    if (!rng.restore(tape.seed)) throw new Error('Invalid Treasure Haul random state');
    start();
  }, () => {
    if (running) stop();
    if (savedReplaySettings) {
      werewolfMoons = savedReplaySettings.werewolfMoons ?? false;
      ({ mode, clearPack, roundSecs, spawnDelay, gemRates } = savedReplaySettings);
      chestRules = savedReplaySettings.chestRules ?? 5;
      trainingRules = savedReplaySettings.trainingRules ?? 8;
      impossibleChests = savedReplaySettings.impossibleChests ?? false;
      dismissRules = savedReplaySettings.dismissRules ?? 2;
      coinsPerChest = savedReplaySettings.coinsPerChest ?? COINS_PER_CHEST;
      timings = { ...(savedReplaySettings.timings ?? DEFAULT_TIMINGS) };
      savedReplaySettings = null;
    }
  }, (seed) => new Random(0).restore(seed), setReplayTime, () => frame([]), replaySettingsCodec, () => !running || replays.isPlaying);

  // Taken over, the replay's settings are the game's: the player's own aren't put back afterwards.
  // Freeplay and games with no timer have no end of their own: their replays are kept however they stop.
  replays.openEnded = () => running && !timed();
  replays.onTakeOver = () => {
    savedReplaySettings = null;
  };
  // What decides how the game goes on; replays check it after every recorded input.
  replays.controls = replayControls(replayBindings, { swap: ['enter'] });
  replays.fingerprint = () => stateText(board, chestSupply, chestMeter, running, finished, active, roundEnd, timers.map((t) => t.at));

  // Opening a replay file ends a game in progress, as its Stop button would.
  replays.setStopLive(() => { if (running) stop(); });
  return { frame, dispose: () => { replays.dispose(); sounds.dispose(); warning.dispose(); } };
}) satisfies PuzzleFactory;
