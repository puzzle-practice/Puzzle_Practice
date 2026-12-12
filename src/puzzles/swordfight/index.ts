import { seedControls, seedFor } from '../../core/seeds';
// Swordfight, recreated from Puzzle Pirates (build 20260909165753): the board
// rules are in board.ts and strikes.ts, a player's board in play is fighter.ts, and this file is
// SwordPanel and SwordBoardView on top: the 450x600 panel with the board at (143, 62), the next pair,
// each pirate's status with a small copy of their board, the falling pair with its outline, pieces
// settling, shattering and fusing, incoming strikes with their warnings, and the game's art and
// sounds. Settings and scores are in the side panel.
import { SessionPause } from '../../core/pause';
import { Images } from '../../core/assets';
import { SoundBank } from '../../core/audio';
import { copyText, pasteText } from '../../core/clipboard';
import { keyMatches } from '../../core/controls';
import { drawGameText, drawPauseLabel, floatAt, gameTextBox, loadGameFont, wrapGameText, BOARD_FONT_SMALL } from '../../core/game-text';
import { sessionAverages } from '../../core/duty/desk';
import { currentPirate } from '../../core/duty/profile';
import { faceCanvas } from '../../core/duty/view';
import { historyGroup } from '../../core/history';
import type { InputEvent } from '../../core/input';
import type { Option } from '../../core/panel';
import type { PuzzleFactory } from '../../core/puzzle';
import { Random } from '../../core/random';
import { ReplayRecorder, stateText, type PuzzleReplay, type ReplaySettingsCodec } from '../../core/replay';
import type { GameRecord } from '../../core/storage';
import {
  blockPiece, blockTile, colour, DAMAGE, DAMAGE_HINT, EMPTY, H, isBlock, isBreaker, kind, METAL, RUM, SWORD, swordTile, W,
} from './board';
import { COL_PX, type Fighter, FAST_SPEED, type Pair, ROW_PX, secondOf, startSpeed } from './fighter';
import {
  boardCode, boardIssues, clearBoard, deal, load as loadBoard, PAINTS, PAIR_PIECES, paint as paintSquare, pairPiece, readBoardCode,
  type Stage, staged,
} from './create';
import { type GameStyle, gameSkillStyle, type NpcStyle, skillStyle } from './npc';
import { drawFace, FACE } from './faces';
import { Match, type MatchSettings, type NpcSettings } from './match';
import { PLAIN_SWORDS, SWORD_COLOURS, SWORD_NAMES, isHorizontal } from './strikes';
import { PieceArt } from './piece-art';
import { puzzleSize, PUZZLE_SIZES, sfDisplay } from './display';

const imageUrls = import.meta.glob<string>('./media/*.png', { eager: true, query: '?url', import: 'default' });
const upscaledUrls = import.meta.glob<string>('./media/upscaled/*.png', { eager: true, query: '?url', import: 'default' });
const swordIconUrls = import.meta.glob<string>('./media/swords/*.png', { eager: true, query: '?url', import: 'default' });
const faceUrls = import.meta.glob<string>('./media/faces/*.png', { eager: true, query: '?url', import: 'default' });
const soundUrls = import.meta.glob<string>('./sounds/*.ogg', { eager: true, query: '?url', import: 'default' });

const PUZZLE = 'swordfight';
const WIDTH = 450;
const HEIGHT = 600;
const BOARD_X = 143;
const BOARD_Y = 62;
const BOARD_W = W * COL_PX;
const BOARD_H = H * ROW_PX;
/** The next pair, in the box at the top left (SwordPanel: NextBlockView at (96, 6)). */
const NEXT_X = 96;
const NEXT_Y = 6;
/** Status rows: yours on the left at (1, 97), the opponents' on the right at (313, 97), 62px each. */
const LEFT_X = 1;
const RIGHT_X = 313;
const ROWS_Y = 97;
const ROW_H = 62;
const VISIBLE_ROWS = 6;
const LIST_WIDTH = 136;
const LIST_ARROWS_Y = ROWS_Y + VISIBLE_ROWS * ROW_H + 8;
const MINI = 4;
/** Piece colours' art, by colour number (sword/a/h.p). */
const COLOUR_NAMES = ['red', 'green', 'blue', 'yellow'];

/** Floating messages show for 1.5s, knock-outs 3s, the result 4s (s.d, s.a_). */
const MESSAGE_MS = 1500;
/** The eight sword colours (red, orange, yellow, green, blue, purple, white, black), for attacker dots. */
const SWORD_RGB = ['#d22a1e', '#f08a1e', '#f2d22e', '#3fa535', '#2f63d6', '#8a3fc4', '#f4f4f4', '#202020'];
/** Name colours (YoFaceLabel roles): yellow for most, red (role 12) for skilled swabbies. */
const NAME_YELLOW = '#ffff00';
const NAME_RED = '#ff1a2c';

/** Every sound a variant may pick from (the game's sound list). */
const SOUND_FILES: Record<string, string[]> = {
  block_join: ['block_join'], block_join_big: ['block_join_big'], block_join_huge: ['block_join_huge'],
  block_explode: ['strike_land', 'strike_land2'], block_explode_big: ['strike_land_big', 'strike_land_big2'],
  block_explode_huge: ['strike_land_huge', 'strike_land_huge2'],
  piece_land: ['metal_piece_land'], metal_piece_land: ['metal_piece_land2'],
  piece_explode: ['piece_explode', 'piece_explode2', 'piece_explode3', 'piece_explode4'],
  chain_double: ['chain_double'], chain_triple: ['chain_triple'], chain_quadruple: ['chain_quadruple'], chain_plus: ['chain_five'],
  hstrike_enter: ['hstrike_enter'], hstrike_enter_big: ['hstrike_enter_big'], hstrike_enter_huge: ['hstrike_enter_huge'],
  vstrike_enter: ['vstrike_enter', 'vstrike_enter2'], vstrike_enter_big: ['vstrike_enter_big'],
  vstrike_enter_huge: ['vstrike_enter_huge', 'vstrike_enter_huge2'],
  strike_blocked: ['strike_blocked', 'strike_blocked2'], strike_land: ['strike_land', 'strike_land2'],
  strike_land_big: ['strike_land_big', 'strike_land_big2'], strike_land_huge: ['strike_land_huge', 'strike_land_huge2'],
  danger_sprinkle: ['danger_sprinkle'], danger: ['danger'], danger_big: ['danger_big'], danger_huge: ['danger_huge'],
  opponent_knocked_out: ['opponent_knocked_out', 'opponent_knocked_out2'],
  self_knocked_out: ['self_knocked_out', 'self_knocked_out2'], teammate_knocked_out: ['teammate_knocked_out'],
  win: ['win'], lose: ['lose'], fanfare: ['fanfare'],
};

interface Settings extends MatchSettings {
  /** Fight is the game; Freeplay, as in Rumble, paints a board of your own and never ends. Older settings are Fight. */
  mode?: 'fight' | 'create';
}

/** Initial fight and equipment choices. */
const DEFAULTS: Settings = {
  cultists: 2,
  homunculi: 0,
  opponents: 2,
  thralls: 0,
  swabbies: 0,
  cultistSkill: 60,
  homunculusSkill: 60,
  thrallSkill: 50,
  swabbieSkill: 50,
  opponentType: 'game',
  gameAi: gameSkillStyle(60),
  ai: { pairMs: 3000, breakAverage: 40, variation: 41, heightBoost: 1.5, storeChance: 23, comboMax: 3, strikeShare: 85, pairsPerAttack: 1 },
  difficulty: 1,
  breakers: 25,
  sword: [11, 4, 4],
  enemyRoster: [{ kind: 'Cultist', skill: 60, sword: 16 }, { kind: 'Cultist', skill: 60, sword: 16 }],
  allyRoster: [],
};

/** At most this many enemies, and allies, in a fight. */
const MAX_ENEMIES = 200;
const MAX_ALLIES = 199;
const SKILLS = ['cultistSkill', 'homunculusSkill', 'thrallSkill', 'swabbieSkill'] as const;
const NPC_KINDS: Option<NpcSettings['kind']>[] = (['Cultist', 'Homunculus', 'Thrall', 'Skilled swabbie', 'Custom'] as const)
  .map((kind) => ({ value: kind, label: kind }));

function npcDefaults(kind: NpcSettings['kind'], skill = kind === 'Cultist' || kind === 'Homunculus' ? 60 : 50): NpcSettings {
  return { kind, skill, sword: kind === 'Cultist' ? 16 : kind === 'Homunculus' ? 17 : null };
}

function validRoster(value: unknown, max: number): value is NpcSettings[] {
  return Array.isArray(value) && value.length <= max && value.every((npc) => npc && typeof npc === 'object' &&
    NPC_KINDS.some((option) => option.value === npc.kind) && int(npc.skill, 0, 100) &&
    (npc.sword === null || PLAIN_SWORDS.includes(npc.sword)));
}

const KEYS = [
    { id: 'pause', label: 'Pause / resume', defaultKey: 'Escape' },
  { id: 'left', label: 'Move left', defaultKey: 'ArrowLeft' },
  { id: 'right', label: 'Move right', defaultKey: 'ArrowRight' },
  { id: 'cw', label: 'Turn clockwise', defaultKey: 'ArrowDown' },
  { id: 'ccw', label: 'Turn anticlockwise', defaultKey: 'ArrowUp' },
  { id: 'drop', label: 'Drop faster', defaultKey: 'Space' },
  { id: 'next', label: 'Next target', defaultKey: 'S' },
  { id: 'prev', label: 'Previous target', defaultKey: 'A' },
  // Freeplay mode paints with keys 1-8 held over the board: the four colours, then their breakers; 0 clears.
  ...PAINTS.map((paint, i) => ({ id: `paint${i}`, label: `Freeplay: paint ${paint.name.toLowerCase()}`, defaultKey: String((i + 1) % 10) })),
];
const key = (event: string, id: string) => {
  const binding = KEYS.find((k) => k.id === id)!;
  const aliases = id === 'next' ? [']'] : id === 'prev' ? ['['] : [];
  return keyMatches(event, PUZZLE, id, binding.defaultKey, aliases);
};

function validSword(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3 && PLAIN_SWORDS.includes(value[0]) &&
    value.slice(1).every((n) => Number.isInteger(n) && n >= 0 && n < 8);
}

const inRange = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && inRange(v, lo, hi);

function validStyle(value: unknown): value is NpcStyle {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return inRange(s.pairMs, 50, 20000) && inRange(s.breakAverage, 0, 100) && inRange(s.variation, 0, 100) &&
    inRange(s.heightBoost, 0, 10) && inRange(s.storeChance, 0, 100) && int(s.comboMax, 0, 20) &&
    inRange(s.strikeShare, 0, 100) && int(s.pairsPerAttack, 0, 100);
}

function validGameStyle(value: unknown): value is GameStyle {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return inRange(s.pairMs, 50, 20000) && inRange(s.baseDestroy, 0, 100) && inRange(s.maxDestroy, 0, 100) &&
    inRange(s.chainChance, 0, 100) && inRange(s.targetedSlowdown, 0, 1000) && inRange(s.strikeShare, 0, 100) && int(s.pairsPerAttack, 0, 100);
}

/** Saved settings without the current opponent options get them from their AI skill. */
function upgrade(value: unknown, withRoster = false): unknown {
  if (!value || typeof value !== 'object') return value;
  const s = { ...(value as Record<string, unknown>) };
  // One AI skill for everyone became a skill for each kind of pirate.
  const old = int(s.aiSkill, 0, 100) ? (s.aiSkill as number) : int(s.skill, 0, 10) ? (s.skill as number) * 10 : 60;
  delete s.skill;
  delete s.aiSkill;
  if (!validStyle(s.ai)) s.ai = skillStyle(old);
  if (!validGameStyle(s.gameAi)) s.gameAi = gameSkillStyle(old);
  for (const k of SKILLS) if (!int(s[k], 0, 100)) s[k] = DEFAULTS[k];
  if (!int(s.thralls, 0, MAX_ALLIES) || !int(s.swabbies, 0, MAX_ALLIES)) {
    s.thralls = 0;
    s.swabbies = 0;
  }
  if (s.opponentType !== 'tally' && s.opponentType !== 'game') s.opponentType = 'game';
  // Before cultists and homunculi, opponents were one count with one sword: they become cultists.
  if (!int(s.cultists, 0, MAX_ENEMIES) || !int(s.homunculi, 0, MAX_ENEMIES)) {
    s.cultists = int(s.opponents, 0, MAX_ENEMIES) ? s.opponents : 0;
    s.homunculi = 0;
  }
  if (withRoster && s.enemyRoster === undefined && s.allyRoster === undefined) {
    s.enemyRoster = [
      ...Array.from({ length: s.cultists as number }, () => npcDefaults('Cultist', s.cultistSkill as number)),
      ...Array.from({ length: s.homunculi as number }, () => npcDefaults('Homunculus', s.homunculusSkill as number)),
    ];
    s.allyRoster = [
      ...Array.from({ length: s.thralls as number }, () => npcDefaults('Thrall', s.thrallSkill as number)),
      ...Array.from({ length: s.swabbies as number }, () => npcDefaults('Skilled swabbie', s.swabbieSkill as number)),
    ];
  }
  s.opponents = Array.isArray(s.enemyRoster) ? s.enemyRoster.length : (s.cultists as number) + (s.homunculi as number);
  delete s.enemySword;
  return s;
}

function validSettings(value: unknown): value is Settings {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  const rosterValid = s.enemyRoster === undefined && s.allyRoster === undefined
    ? s.opponents === (s.cultists as number) + (s.homunculi as number)
    : validRoster(s.enemyRoster, MAX_ENEMIES) && validRoster(s.allyRoster, MAX_ALLIES) && s.opponents === s.enemyRoster.length;
  return rosterValid && int(s.cultists, 0, MAX_ENEMIES) && int(s.homunculi, 0, MAX_ENEMIES) &&
    int(s.opponents, 0, MAX_ENEMIES) && int(s.thralls, 0, MAX_ALLIES) && int(s.swabbies, 0, MAX_ALLIES) &&
    (s.thralls as number) + (s.swabbies as number) <= MAX_ALLIES && SKILLS.every((k) => int(s[k], 0, 100)) && validStyle(s.ai) && validGameStyle(s.gameAi) &&
    (s.opponentType === 'tally' || s.opponentType === 'game') && int(s.difficulty, 0, 9) &&
    (s.mode === undefined || s.mode === 'fight' || s.mode === 'create') &&
    typeof s.breakers === 'number' && s.breakers >= 0 && s.breakers <= 100 && validSword(s.sword);
}

interface Message {
  text: string;
  start: number;
  ms: number;
}

/** Ten piece explosions break into quarters that fly up and fall (SwordBoardView's explode info). */
function chunkVelocity(seed: number, i: number): [number, number] {
  const r = (n: number) => {
    const x = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return [(r(i * 2) * 2 - 1) * 0.082, -r(i * 2 + 1) * 0.522];
}

export default (async ({ screen, input, panel, store, ticks: rawTicks, setReplayTime: rawReplayTime }) => {
  const pause = new SessionPause(rawTicks, rawReplayTime);
  const { ticks, setReplayTime } = pause;
  const [images, icons, faceImages] = await Promise.all([Images.load(imageUrls), Images.load(swordIconUrls), Images.load(faceUrls), loadGameFont()]);
  const img = (name: string) => images.get(name);
  const art = new PieceArt(images);
  let size = puzzleSize(store.get<unknown>('puzzleSize', 'current'));
  const display = sfDisplay(screen, size);
  let upscaled = store.get<unknown>('upscaledPieces', false) === true;
  let artLoad: Promise<Images> | null = null;
  let displayNote = '';
  let disposed = false;
  let replays!: ReplayRecorder;
  const sounds = new SoundBank(soundUrls, () => replays?.isSeeking ?? false);
  const soundPick = new Random();
  const ctx = screen.ctx;
  const play = (name: string) => {
    const files = SOUND_FILES[name];
    if (files) sounds.play(files[soundPick.integer(0, files.length - 1)]);
  };

  const saved = upgrade(store.get<unknown>('settings', DEFAULTS), true);
  let settings: Settings = structuredClone(validSettings(saved) ? saved : DEFAULTS);

  let match: Match | null = null;
  let running = false;
  let finished = false;
  /** The fight's stats cover the board only once asked for; until then the board stays on show. */
  let showResults = false;
  let startedAt = 0;
  let messages: Message[] = [];
  let hideOpponents = store.get<boolean>('hideOpponents', true);
  let showQueues = store.get<boolean>('showQueues', false);
  const listOffsets: [number, number] = [0, 0];
  let shownTarget = -1;
  /** Left and right held, repeating 7 times a second after 300ms (PuzzlePanel's key bindings). */
  const held = { left: 0, right: 0, leftNext: 0, rightNext: 0 };

  /** Fights are kept apart by who's in them, how good they are, and how the AI plays. */
  const opponentKey = () => {
    const style = settings.opponentType === 'game' ? settings.gameAi : settings.ai;
    return `${settings.opponentType} ${SKILLS.map((k) => settings[k]).join('/')} ${JSON.stringify(style)}`;
  };
  const settingsKey = () => settings.enemyRoster && settings.allyRoster
    ? `roster:${JSON.stringify([settings.enemyRoster, settings.allyRoster, settings.sword])}:${opponentKey()}:${settings.difficulty}:${settings.breakers}`
    : `${settings.cultists}c${settings.homunculi}h${settings.thralls}t${settings.swabbies}s:${opponentKey()}:${settings.difficulty}:${settings.breakers}`;
  const record = store.get<Record<string, { wins: number; losses: number; best: number }>>('record', {});

  const seedMode = seedControls(panel, store, () => running || !!replays?.isPlaying);

  function start(seed?: number): void {
    pause.resume();
    const s = seed ?? seedMode.next(); seedMode.remember(s);
    if (seed === undefined) replays.begin(structuredClone(settings), { seed: s });
    const now = ticks();
    messages = [];
    listOffsets[0] = listOffsets[1] = 0;
    shownTarget = -1;
    held.left = held.right = 0;
    creating = settings.mode === 'create';
    // Freeplay is practice on your own: no opponents or teammates.
    const fight: Settings = creating
      ? { ...structuredClone(settings), opponents: 0, cultists: 0, homunculi: 0, thralls: 0, swabbies: 0, enemyRoster: [], allyRoster: [] }
      : structuredClone(settings);
    match = new Match(fight, s, now, {
      sound: (name, fighter) => { if (fighter === 0) play(name); },
      message: (text, fighter) => { if (fighter === 0) messages.push({ text, start: ticks(), ms: text.includes('knocked') ? 3000 : text.startsWith('Ye be') && !text.includes('knocked') ? Infinity : MESSAGE_MS }); },
    });
    shownTarget = match.target;
    if (creating) {
      match.endless = true;
      match.player.hover = true;
      createRng = new Random(seedFor(s, 'create'));
      paletteIndex = null; stage = 'piece'; paintWith = null; painting = false; pasteNote = '';
      undo = []; spawnState = null; seenPair = null; dirty = false;
    }
    running = true;
    finished = false;
    showResults = false;
    startedAt = now;
    play('fanfare');
  }

  function outcome(): string {
    if (!match) return '';
    if (!settings.opponents) return 'Knocked out';
    if (match.result === 'won') return 'Victory';
    if (match.result === 'lost') return 'Defeat';
    return 'Stopped';
  }

  function stop(): void {
    if (!match) return;
    const now = ticks();
    const completed = !!match.result;
    const f = match.player;
    const finishedReplay = replays.finish(outcome());
    if (store.scoresEnabled && completed && !replays.isPlaying) {
      store.addHistory(settingsKey(), {
        score: f.stats.sent,
        result: outcome(),
        won: match.result === 'won' ? 1 : 0,
        ms: Math.round((match.endedAt || now) - startedAt),
        received: f.stats.received,
        largestReceived: f.stats.largestReceived,
        ...Object.fromEntries(COLOUR_NAMES.map((name, i) => [`${name}Drought`, f.stats.breakerDroughts[i]])),
        pairs: f.stats.pairs,
        bestChain: f.stats.bestChain,
        ...(finishedReplay ? { replayAt: finishedReplay.at, replayId: finishedReplay.runId ?? '' } : {}),
      });
      const r = record[settingsKey()] ?? { wins: 0, losses: 0, best: 0 };
      if (settings.opponents) {
        if (match.result === 'won') r.wins++;
        else r.losses++;
      }
      r.best = Math.max(r.best, f.stats.sent);
      record[settingsKey()] = r;
      store.set('record', record);
    }
    if (!match.result) match.endedAt = now;
    running = false;
    finished = true;
  }

  // ---- Input ----

  function scrollList(event: InputEvent): boolean {
    if (!match || event.type !== 'mousedown') return false;
    const [x, y] = event.pos;
    const side = x >= LEFT_X && x < LEFT_X + LIST_WIDTH ? 0
      : x >= RIGHT_X && x < RIGHT_X + LIST_WIDTH ? 1 : -1;
    if (side < 0) return false;
    const at = side as 0 | 1;
    if (match.rows[at].length <= VISIBLE_ROWS) return false;
    let delta = 0;
    if (y >= ROWS_Y && y < LIST_ARROWS_Y + 24 && (event.button === 4 || event.button === 5)) {
      delta = event.button === 4 ? -1 : 1;
    } else if (event.button === 1 && y >= LIST_ARROWS_Y && y < LIST_ARROWS_Y + 24) {
      const localX = x - (at === 0 ? LEFT_X : RIGHT_X);
      if (localX >= 4 && localX < 28) delta = -VISIBLE_ROWS;
      else if (localX >= LIST_WIDTH - 28 && localX < LIST_WIDTH - 4) delta = VISIBLE_ROWS;
    }
    if (!delta) return false;
    listOffsets[at] = Math.max(0, Math.min(match.rows[at].length - VISIBLE_ROWS, listOffsets[at] + delta));
    if (pause.paused) replays.command(`list-scroll:${at}:${listOffsets[at]}`);
    return true;
  }

  function handle(events: InputEvent[], now: number): void {
    if (!match) return;
    const f = match.player;
    for (const event of events) {
      if (scrollList(event) || !running || match.result) continue;
      if (creating && createInput(event, now)) continue;
      if (event.type === 'keydown') {
        if (key(event.key, 'left')) { f.move(-1, now); held.left = now; held.leftNext = now + 300; }
        else if (key(event.key, 'right')) { f.move(1, now); held.right = now; held.rightNext = now + 300; }
        else if (key(event.key, 'cw')) f.rotate(true, now);
        else if (key(event.key, 'ccw')) f.rotate(false, now);
        else if (key(event.key, 'drop')) f.setFast(true, now);
        else if (key(event.key, 'next')) match.cycleTarget(1);
        else if (key(event.key, 'prev')) match.cycleTarget(-1);
      } else if (event.type === 'keyup') {
        if (key(event.key, 'left')) held.left = 0;
        else if (key(event.key, 'right')) held.right = 0;
        else if (key(event.key, 'drop')) f.setFast(false, now);
      } else if (event.type === 'mousedown' && event.button === 1) {
        // Clicking an opponent's status targets them.
        const [mx, my] = event.pos;
        if (mx >= RIGHT_X && mx < RIGHT_X + 136) {
          // Rows as they're shown; the knocked out can't be targeted.
          const row = Math.floor((my - ROWS_Y) / ROW_H);
          const enemies = match.rows[1];
          if (row >= 0 && row < VISIBLE_ROWS && row + listOffsets[1] < enemies.length) match.setTarget(enemies[row + listOffsets[1]]);
        }
      }
    }
    if (!running || match.result) return;
    for (const side of ['left', 'right'] as const) {
      const next = side === 'left' ? 'leftNext' : 'rightNext';
      while (held[side] && now >= held[next]) {
        f.move(side === 'left' ? -1 : 1, held[next]);
        held[next] += 1000 / 7;
      }
    }
  }

  // ---- Freeplay mode ----

  let creating = false;
  let createRng = new Random(1);
  /** The palette entry a left click paints (recorded, so replays click the same way), the key held, and pasted-text errors. */
  let paletteIndex: number | null = null;
  let stage: Stage = 'piece';
  let paintWith: number | null = null;
  let painting = false;
  /** The square last painted by holding or dragging: painted pieces fall away, so each square is painted once a stroke. */
  let stroke = -1;
  let pasteNote = '';
  /** Undo goes back a pair: the board and pairs as each pair was dealt, edits included. */
  interface Snapshot { cells: Int32Array; pair: [number, number]; next: [number, number] }
  let undo: Snapshot[] = [];
  let spawnState: Snapshot | null = null;
  let seenPair: Pair | null = null;
  let dirty = false;
  const editable = (now = ticks()) => creating && running && !!match && match.player.idle(now) && !pause.paused;
  const snapshot = (f: Fighter): Snapshot => ({ cells: f.board.cells.slice(), pair: [...f.pair!.pieces], next: [...(f.next ?? f.pair!.pieces)] });

  /** Notes each new pair, and the board as it was dealt, once the board is still. */
  function trackPairs(now: number): void {
    const f = match!.player;
    if (!f.pair || !f.idle(now)) return;
    if (f.pair !== seenPair) {
      if (spawnState && seenPair) undo = [...undo.slice(-99), spawnState];
      seenPair = f.pair;
      spawnState = snapshot(f);
      dirty = false;
    } else if (dirty) {
      spawnState = snapshot(f);
      dirty = false;
    }
  }

  /** A recorded change, applied now and again at the same moment in a replay. */
  function createCommand(command: string, now: number): void {
    if (!creating || !running || !match) return;
    const f = match.player;
    if (command.startsWith('palette:')) {
      const i = Number(command.slice(8));
      paletteIndex = Number.isInteger(i) && i >= 0 && i < PAINTS.length ? i : null;
      return;
    }
    if (command.startsWith('stage:')) { stage = command.slice(6) === 'damage' ? 'damage' : command.slice(6) === 'hint' ? 'hint' : 'piece'; return; }
    if (command.startsWith('hover:')) {
      f.hover = command === 'hover:1';
      const p = f.pair;
      if (f.hover) f.setFast(f.fast, now);
      else if (p && p.held !== undefined) {
        // Falling on from where it was held.
        p.speed = f.fast ? FAST_SPEED : f.speed;
        p.start = now - p.held / p.speed;
        delete p.held;
      }
      return;
    }
    if (!editable(now)) return;
    if (command.startsWith('pair:')) {
      const [which, a, b] = command.slice(5).split(',');
      const pieces: [number, number] = [Number(a), Number(b)];
      if (!pieces.every(pairPiece)) return;
      if (which === 'next') match.setNext(pieces);
      else if (f.pair) f.pair.pieces = pieces;
      dirty = true;
      return;
    }
    if (command === 'undo') {
      const last = undo.pop();
      if (!last) return;
      f.board.cells.set(last.cells);
      match.setNext(last.next);
      f.redeal(last.pair, now);
      match.edited(now);
      seenPair = f.pair;
      spawnState = last;
      return;
    }
    if (command === 'clear') clearBoard(f.board);
    else if (command === 'generate') deal(f.board, createRng, settings.breakers);
    else if (command.startsWith('load:')) {
      const read = readBoardCode(command.slice(5));
      if (!read) return;
      loadBoard(f.board, read);
      if (read.next) match.setNext(read.next);
      if (read.pair) {
        if (f.pair) f.pair.pieces = read.pair;
        else f.redeal(read.pair, now);
      }
    } else return;
    match.edited(now);
    dirty = true;
  }

  const recordCreate = (command: string) => {
    if (!creating || !running || replays.isPlaying || pause.paused) return;
    replays.command(command);
    createCommand(command, ticks());
  };

  /** The board square under a point. */
  const squareAt = ([x, y]: readonly number[]): [number, number] | null => {
    const col = Math.floor((x - BOARD_X) / COL_PX), row = Math.floor((y - BOARD_Y) / ROW_PX);
    return col >= 0 && col < W && row >= 0 && row < H ? [col, row] : null;
  };

  /** Paints the square under the pointer with a palette entry; recorded input repeats it in a replay. */
  function paintAt(pos: readonly number[], index: number, now: number, drag = false): void {
    const at = squareAt(pos);
    if (!at || !match || !editable(now) || (drag && stroke === at[1] * W + at[0])) return;
    stroke = at[1] * W + at[0];
    const f = match.player;
    // The falling pair's squares are left alone.
    if (f.pair && [[f.pair.col, f.pair.row], secondOf(f.pair)].some(([c, r]) => c === at[0] && (r === at[1] || (r + 1 === at[1] && f.progress(now) > 0)))) return;
    if (paintSquare(f.board, at[0], at[1], staged(PAINTS[index].piece, stage))) {
      match.edited(now);
      dirty = true;
    }
  }

  /** Freeplay mode's keys and painting: true if it used the event. */
  function createInput(event: InputEvent, now: number): boolean {
    if (event.type === 'keydown' || event.type === 'keyup') {
      const index = PAINTS.findIndex((_, i) => key(event.key, `paint${i}`));
      if (index < 0) return false;
      if (event.type === 'keydown') { paintWith = index; paintAt(input.mouse, index, now); }
      else if (paintWith === index) paintWith = null;
      return true;
    }
    if (event.type === 'mousedown' && event.button === 1 && paletteIndex !== null && squareAt(event.pos)) {
      paintAt(event.pos, paletteIndex, now);
      painting = true;
      return true;
    }
    if (event.type === 'mouseup' && event.button === 1 && painting) {
      painting = false;
      return true;
    }
    return false;
  }

  // ---- Drawing ----

  /** The tile for a piece: its sheet and frame (sword/a/h.b). */
  function tileOf(p: number, small = false): [string, number] | null {
    const sm = small ? '_sm' : '';
    switch (kind(p)) {
      case SWORD: return [`piece_swords_strike${sm}`, swordTile(p)];
      case DAMAGE: return [`piece_swords_metal${sm}`, 7];
      case DAMAGE_HINT: return [`piece_swords_metal${sm}`, colour(p)];
      case METAL: return [`piece_swords_metal${sm}`, 8];
      case RUM: return null;
      default: {
        const name = COLOUR_NAMES[colour(p)];
        if (!name) return null;
        return [`piece_swords_${name}${sm}`, isBlock(p) ? blockTile(p) : isBreaker(p) ? 10 : 0];
      }
    }
  }

  function drawPiece(p: number, x: number, y: number, alpha = 1): void {
    if (p === EMPTY) return;
    const tile = tileOf(p);
    if (!tile) return;
    ctx.globalAlpha = alpha;
    art.draw(ctx, tile, Math.trunc(x), Math.trunc(y));
    ctx.globalAlpha = 1;
  }

  /** The pair's first piece is outlined in white (a 1px white glow). */
  const glowCache = new Map<number, HTMLCanvasElement>();
  function glowing(p: number): HTMLCanvasElement {
    let canvas = glowCache.get(p);
    if (canvas) return canvas;
    canvas = document.createElement('canvas');
    canvas.width = (COL_PX + 2) * art.scale;
    canvas.height = (ROW_PX + 2) * art.scale;
    const c = canvas.getContext('2d')!;
    c.scale(art.scale, art.scale);
    c.imageSmoothingEnabled = false;
    const tile = tileOf(p)!;
    for (const [dx, dy] of [[0, 1], [2, 1], [1, 0], [1, 2], [0, 0], [2, 2], [0, 2], [2, 0]]) {
      art.draw(c, tile, dx, dy);
    }
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(0, 0, COL_PX + 2, ROW_PX + 2);
    c.globalCompositeOperation = 'source-over';
    art.draw(c, tile, 1, 1);
    glowCache.set(p, canvas);
    return canvas;
  }

  function drawPair(f: Fighter, now: number): void {
    const p = f.pair;
    if (!p) return;
    const offset = p.bounceAt ? 1 : f.progress(now) * ROW_PX;
    const [sc, sr] = secondOf(p);
    drawPiece(p.pieces[1], sc * COL_PX, sr * ROW_PX + offset);
    ctx.drawImage(glowing(p.pieces[0]), p.col * COL_PX - 1, p.row * ROW_PX + offset - 1, COL_PX + 2, ROW_PX + 2);
  }

  function drawBoard(f: Fighter, now: number): void {
    ctx.save();
    ctx.translate(BOARD_X, BOARD_Y);
    ctx.beginPath();
    ctx.rect(0, 0, BOARD_W, BOARD_H);
    ctx.clip();
    const moving = new Set(f.movers.map((m) => m.to * W + m.x));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) if (!moving.has(y * W + x)) drawPiece(f.board.get(x, y), x * COL_PX, y * ROW_PX);
    }
    // Pieces settling slide straight down (DropBoardView.b with a LinePath).
    for (const m of f.movers) {
      const t = Math.min(1, Math.max(0, (now - m.start) / (m.end - m.start)));
      drawPiece(m.piece, m.x * COL_PX, (m.from + (m.to - m.from) * t) * ROW_PX);
    }
    // New blocks fade in over the loose pieces before they fuse.
    for (const j of f.joins) {
      const a = Math.min(1, (now - j.start) * 0.004);
      const { block } = j;
      for (let cx = 0; cx < block.w; cx++) {
        for (let cy = 0; cy < block.h; cy++) {
          drawPiece(blockPiece(block.colour, cx, cy, block.w, block.h), (block.x + cx) * COL_PX, (block.y - block.h + 1 + cy) * ROW_PX, a);
        }
      }
    }
    for (const s of f.sprites) {
      const total = Math.abs(s.to - s.from);
      const t = Math.min(total, Math.max(0, (now - s.start) / s.stepMs));
      const lead = s.from + Math.sign(s.to - s.from) * t;
      if (!s.across) {
        s.pieces.forEach((p, i) => drawPiece(p, s.line * COL_PX, (lead - i) * ROW_PX));
      } else {
        s.pieces.forEach((p, i) => drawPiece(p, (lead + i * s.dir) * COL_PX, s.line * ROW_PX));
      }
    }
    drawShadows(f, now);
    drawPair(f, now);
    // Shattered pieces break into quarters that fly up and fall away over half a second.
    for (const b of f.blasts) {
      const t = now - b.start;
      const tile = tileOf(b.piece);
      if (!tile) continue;
      ctx.globalAlpha = Math.max(0, 1 - t / 500);
      for (let i = 0; i < 4; i++) {
        const [vx, vy] = chunkVelocity(b.start + b.x * 31 + b.y * 17, i);
        const qx = (i % 2) * (COL_PX / 2);
        const qy = Math.floor(i / 2) * (ROW_PX / 2);
        const x = b.x * COL_PX + qx + vx * t;
        const y = b.y * ROW_PX + qy + vy * t + 0.000522 * t * t / 2;
        art.draw(ctx, tile, Math.trunc(x), Math.trunc(y), COL_PX, ROW_PX, [qx, qy, COL_PX / 2, ROW_PX / 2]);
      }
      ctx.globalAlpha = 1;
    }
    // Sparks where a sword hits.
    for (const hit of f.impacts) {
      const t = now - hit.start;
      const n = Math.min(12, 3 + hit.size);
      ctx.globalAlpha = Math.max(0, 1 - t / 600);
      for (let i = 0; i < n; i++) {
        const [vx, vy] = chunkVelocity(hit.start + i, i);
        const x = hit.x * COL_PX + vx * 3 * t - 19;
        const y = hit.y * ROW_PX + vy * 0.6 * t + 0.0005 * t * t - 19;
        ctx.drawImage(img('sparks'), (i % 3) * 39, 0, 39, 39, Math.trunc(x), Math.trunc(y), 39, 39);
      }
      ctx.globalAlpha = 1;
    }
    if (f.out) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(0, 0, BOARD_W, BOARD_H);
    }
    drawMessages(now);
    ctx.restore();
  }

  /** Warnings of incoming strikes poke in at the edge and blink every 300ms. */
  function drawShadows(f: Fighter, now: number): void {
    if (!f.shadows.length || !f.pair) return;
    if (Math.floor(now / 300) % 2 === 1) return;
    ctx.globalAlpha = 0.75;
    for (const s of f.shadows) {
      const area = s.width * s.height;
      const hidden = 1 - [1 / 3, 2 / 3, 1][area <= 6 ? 0 : area <= 10 ? 1 : 2];
      if (isHorizontal(s)) {
        const col = s.orient === 0 ? Math.max(s.x, 0) : Math.min(s.x + s.width - 1, W - 1);
        const column = s.pieces[col];
        if (!column) continue;
        const x = s.orient === 0 ? BOARD_W - COL_PX * (1 - hidden) : -COL_PX * hidden;
        const rows = Math.min(s.height, column.length);
        for (let i = rows - 1; i >= 0; i--) drawPiece(column[i], x, (s.y - i) * ROW_PX);
      } else {
        for (let col = Math.max(s.x, 0); col < Math.min(s.x + s.width, W); col++) {
          const column = s.pieces[col];
          if (column) drawPiece(column[0], col * COL_PX, -ROW_PX * hidden);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Popups in the 30px game font, wrapped to the board, centred on it and pushed clear of each other. */
  function drawMessages(now: number): void {
    messages = messages.filter((m) => now < m.start + m.ms);
    const style = { px: 30, align: 'center' as const };
    let y: number | null = null;
    for (const m of messages) {
      const text = wrapGameText(ctx, m.text, style, BOARD_W);
      const { h } = gameTextBox(ctx, text, style);
      const { dy, alpha } = floatAt(now - m.start, m.ms);
      if (y === null) y = (BOARD_H - h) / 2;
      drawGameText(ctx, text, BOARD_W / 2, y + dy, { ...style, alpha });
      y += h;
    }
  }

  function drawNext(f: Fighter | null): void {
    const next = f?.next;
    if (!next) return;
    drawPiece(next[1], NEXT_X, NEXT_Y);
    drawPiece(next[0], NEXT_X, NEXT_Y + ROW_PX);
  }

  /**
   * A pirate's status row, laid out as the game lays it out: face with the name over it, sword,
   * small board and attacker dots, mirrored on the right. The small board has a gold outline (white
   * on your target) with a black line inside, on khaki (darker once knocked out).
   */
  /** Each fight's faces, drawn once: standing and knocked out. */
  const faces = new WeakMap<Match, Map<string, HTMLCanvasElement>>();
  function faceOf(m: Match, index: number, out: boolean): HTMLCanvasElement {
    let cache = faces.get(m);
    if (!cache) faces.set(m, (cache = new Map()));
    const pirate = index === 0 ? currentPirate() : null;
    const key = `${index}${out ? 'out' : ''}${pirate ? JSON.stringify(pirate.face) : ''}`;
    let face = cache.get(key);
    if (!face) cache.set(key, (face = pirate ? faceCanvas(pirate.face, out ? 'really_sad' : 'normal')
      : drawFace(m.looks[index], out, (name) => faceImages.get(name))));
    return face;
  }

  /** A centred 10pt Dialog label in the game's outline style (YoFaceLabel). */
  function outlined(text: string, x: number, y: number, colour: string): void {
    drawGameText(ctx, text, x, y - 1, { px: 10, family: 'dialog', fill: colour, align: 'center' });
  }

  function drawStatus(m: Match, index: number, x: number, y: number, right: boolean): void {
    const f = m.fighters[index];
    const sword = m.swords[index];
    const SLOT = 60;
    const SWORD_W = 30;
    const SUMMARY_W = W * MINI + 4;
    const SUMMARY_H = H * MINI + 4;
    const DOTS = 13;
    // Left: face, sword, board, dots. Right: dots, board, sword, face.
    const parts = right ? ['dots', 'board', 'sword', 'face'] : ['face', 'sword', 'board', 'dots'];
    const widths: Record<string, number> = { face: SLOT, sword: SWORD_W, board: SUMMARY_W, dots: DOTS };
    const at: Record<string, number> = {};
    let px = x;
    for (const part of parts) {
      at[part] = px;
      px += widths[part];
    }
    ctx.save();
    // The small board.
    ctx.beginPath();
    ctx.rect(x, y, LIST_WIDTH, ROW_H);
    ctx.clip();
    const bx = at.board;
    const by = y + Math.floor((ROW_H - SUMMARY_H) / 2);
    ctx.fillStyle = f.out ? '#92974a' : '#b1ab92';
    ctx.fillRect(bx, by, SUMMARY_W, SUMMARY_H);
    if (hideOpponents && m.teams[index] === 1) {
      // Hidden: only how high each column is, in dark red, as the game shows other pirates without their boards.
      ctx.fillStyle = f.out ? '#94552a' : '#9e0b0e';
      const levels = f.board.columnLevels();
      levels.forEach((h, c) => { if (h) ctx.fillRect(bx + 2 + c * MINI, by + SUMMARY_H - h * MINI - 2, MINI, h * MINI); });
    } else {
      for (let r = 0; r < H; r++) {
        for (let c = 0; c < W; c++) {
          const tile = tileOf(f.board.get(c, r), true);
          if (tile) art.draw(ctx, tile, bx + 2 + c * MINI, by + 2 + r * MINI, MINI, MINI);
        }
      }
    }
    ctx.strokeStyle = index === m.target && !f.out ? '#ffffff' : '#c1b016';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, SUMMARY_W - 1, SUMMARY_H - 1);
    ctx.strokeStyle = '#000';
    ctx.strokeRect(bx + 1.5, by + 1.5, SUMMARY_W - 3, SUMMARY_H - 3);
    // The sword.
    const icon = icons.has(`sword${sword.type}`) ? icons.get(`sword${sword.type}`) : null;
    if (icon) {
      const iy = y + Math.floor((ROW_H - icon.height) / 2);
      ctx.drawImage(icon, at.sword, iy);
      const [mx, my] = input.mouse;
      if (mx >= at.sword && mx < at.sword + SWORD_W && my >= y && my < y + ROW_H) hoveredSword = index;
    }
    // The face (passed out once knocked out, faded where the game has no such face), with the name
    // over its top as YoFaceLabel draws it: 10pt, outlined, wrapped to the face's width.
    const face = faceOf(m, index, f.out);
    if (f.out && index !== 0 && m.looks[index].out === m.looks[index].layers) ctx.globalAlpha = 0.6;
    ctx.drawImage(face, at.face + (SLOT - FACE) / 2, y + 4);
    ctx.globalAlpha = 1;
    ctx.font = '10px Dialog, Arial, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    const lines: string[] = [];
    for (const word of m.names[index].split(' ')) {
      const last = lines.length - 1;
      if (last >= 0 && ctx.measureText(`${lines[last]} ${word}`).width <= SLOT - 2) lines[last] += ` ${word}`;
      else lines.push(word);
    }
    const colour = m.kinds[index] === 'Skilled swabbie' ? NAME_RED : NAME_YELLOW;
    // With attack queues shown, an enemy still standing shows attacks:pieces waiting for it instead.
    const queue = showQueues && m.teams[index] === 1 && !f.out && 'queue' in f ? f.queue : null;
    if (queue) lines.splice(0, lines.length, `${queue.attacks}:${queue.blocks}`);
    lines.forEach((line, i) => outlined(line, at.face + SLOT / 2, y + 1 + i * 13, colour));
    // Attacker dots: one for each pirate attacking this one, in the colours of their sword.
    const attackers = m.targeters(index);
    let dy = y + 2;
    const groups = Math.floor(attackers.length / 5);
    for (let i = 0; i < groups; i++) {
      ctx.drawImage(img('group_dot'), right ? at.dots + 1 : at.dots + DOTS - 9 - 1, dy);
      dy += 10;
    }
    dy++;
    for (const from of attackers.slice(groups * 5)) {
      const { primary, secondary } = m.swords[from];
      const cx = (right ? at.dots + 1 : at.dots + DOTS - 6 - 2) + 3;
      const cy = dy + 3;
      ctx.fillStyle = SWORD_RGB[secondary];
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = SWORD_RGB[primary];
      ctx.beginPath();
      ctx.arc(cx, cy, 2, 0, Math.PI * 2);
      ctx.fill();
      dy += 9;
    }
    ctx.restore();
  }

  /** The sword under the mouse, found while drawing the status rows. */
  let hoveredSword = -1;

  /** A tooltip by the mouse with a sword's name and colours (primary, then secondary). */
  function swordTip(m: Match, index: number): void {
    const sword = m.swords[index];
    const [p, s] = [SWORD_COLOURS[sword.primary], SWORD_COLOURS[sword.secondary].toLowerCase()];
    const text = `${sword.name}: ${sword.primary === sword.secondary ? p : `${p} and ${s}`}`;
    ctx.save();
    ctx.font = '12px Arial, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const w = Math.ceil(ctx.measureText(text).width) + 8;
    const [mx, my] = input.mouse;
    const x = Math.max(0, Math.min(WIDTH - w, mx + 10));
    const y = my + 18 + 17 > HEIGHT ? my - 20 : my + 18;
    ctx.fillStyle = '#fffbe0';
    ctx.fillRect(x, y, w, 17);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 16);
    ctx.fillStyle = '#000';
    ctx.fillText(text, x + 4, y + 3);
    ctx.restore();
  }

  function banner(text: string, y: number): void {
    drawPauseLabel(ctx, text, WIDTH / 2, y, WIDTH, BOARD_FONT_SMALL);
  }

  // ---- The frame ----

  function revealTarget(): void {
    if (!match || shownTarget === match.target) return;
    const targetRow = match.rows[1].indexOf(match.target);
    if (targetRow >= 0 && (targetRow < listOffsets[1] || targetRow >= listOffsets[1] + VISIBLE_ROWS)) {
      listOffsets[1] = Math.max(0, targetRow - VISIBLE_ROWS + 1);
    }
    shownTarget = match.target;
  }

  function drawList(side: 0 | 1): void {
    if (!match) return;
    const rows = match.rows[side];
    const x = side === 0 ? LEFT_X : RIGHT_X;
    listOffsets[side] = Math.max(0, Math.min(Math.max(0, rows.length - VISIBLE_ROWS), listOffsets[side]));
    rows.slice(listOffsets[side], listOffsets[side] + VISIBLE_ROWS)
      .forEach((i, row) => drawStatus(match!, i, x, ROWS_Y + row * ROW_H, side === 1));
    if (rows.length <= VISIBLE_ROWS) return;
    ctx.save();
    ctx.font = '11px Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    for (const [dx, text, disabled] of [
      [4, '▲', listOffsets[side] === 0],
      [LIST_WIDTH - 28, '▼', listOffsets[side] + VISIBLE_ROWS >= rows.length],
    ] as const) {
      ctx.fillStyle = '#292a2b';
      ctx.fillRect(x + dx, LIST_ARROWS_Y, 24, 24);
      ctx.fillStyle = disabled ? '#777' : '#fff';
      ctx.fillText(text, x + dx + 12, LIST_ARROWS_Y + 12);
    }
    ctx.fillStyle = '#fff';
    ctx.fillText(`${listOffsets[side] + 1}–${listOffsets[side] + VISIBLE_ROWS}/${rows.length}`, x + LIST_WIDTH / 2, LIST_ARROWS_Y + 12);
    ctx.restore();
  }

  function frame(events: InputEvent[]): void {
    const liveEvents = pause.input(events, 'swordfight', running);
    if (liveEvents === null) {
      events.forEach(scrollList);
      draw(ticks());
      return;
    }
    events = liveEvents;
    const routed = replays.frame(events, input.mouse, ticks());
    events = routed.events;
    input.mouse = routed.mouse;
    const now = ticks();
    if (!routed.renderOnly) {
      for (const command of routed.commands) {
        const parts = /^list-scroll:([01]):(\d+)$/.exec(command);
        if (parts) listOffsets[Number(parts[1]) as 0 | 1] = Number(parts[2]);
        else createCommand(command, now);
      }
      handle(events, now);
      if (creating && running && (paintWith !== null || (painting && paletteIndex !== null))) paintAt(input.mouse, paintWith ?? paletteIndex!, now, true);
      if (match && running) {
        match.update(now);
        if (creating) trackPairs(now);
        if (match.settledAt) stop();
      }
      revealTarget();
    }
    if (replays.isSeeking || replays.isAdvancing) return;
    draw(now);
  }

  function draw(now: number): void {
    screen.fill('#000');
    if (!match) {
      screen.blit(img('howto'), 0, 0);
      replays.drawOverlay(ctx);
      return;
    }
    screen.blit(img('background'), 0, 0);
    drawNext(match.player);
    // Your side on the left, you first; the enemies on the right; the knocked out at the bottom.
    hoveredSword = -1;
    drawList(0);
    drawList(1);
    drawBoard(match.player, running ? now : match.settledAt || match.endedAt || now);
    if (finished && !match.result) banner('Stopped', 330);
    if (hoveredSword >= 0) swordTip(match, hoveredSword);
    replays.drawOverlay(ctx);
  }

  pause.install(panel, () => running);

  // ---- Panel ----

  const clockNow = () => (match?.endedAt ? match.endedAt : running ? ticks() : ticks());
  panel.clock(() => ({ label: 'Time', ms: match ? clockNow() - startedAt : 0 }));
  const displayGroup = panel.controlSettings.group('SF display');
  displayGroup.toggle('Upscaled pieces', () => upscaled, on => { void setUpscaled(on); }, { keepsSession: true });
  displayGroup.select('Puzzle size', PUZZLE_SIZES, () => size, value => {
    size = value;
    store.set('puzzleSize', size);
    display.setSize(size);
  });
  displayGroup.note(() => displayNote);
  panel.controls(PUZZLE, KEYS);

  const session = panel.session();
  session.select('Mode', [{ value: 'fight', label: 'Fight' }, { value: 'create', label: 'Freeplay' }] as Option<'fight' | 'create'>[],
    () => settings.mode ?? 'fight', (mode) => { settings.mode = mode; save(); }, {
      title: 'Fight is the game. Freeplay is a sandbox on your own board: paint it, choose the pairs and play on. It never ends and keeps no history.',
    });
  // Starting while a replay is open closes it and starts a fight of your own.
  session.button('Start', () => {
    if (replays.isPlaying) {
      replays.stop();
      if (!replays.isPlaying) start();
    } else if (running) stop();
    else start();
  }, {
    variant: 'primary', label: () => (replays?.isPlaying ? 'Start' : running ? 'Stop' : finished ? 'Fight again' : 'Start'),
  });
  session.button('View stats', () => { showResults = !showResults; }, {
    hidden: () => !finished || !match?.result, label: () => (showResults ? 'View board' : 'View stats'),
  });
  const targeting = () => running && !!match && match.settings.opponents > 1;
  panel.group(undefined, { hidden: () => !targeting() }).note(() => targeting() ? `Attacking ${match!.names[match!.target]}: press A / S or click a pirate on the right to change.` : '');

  const recordNow = () => record[settingsKey()] ?? { wins: 0, losses: 0, best: 0 };
  panel.score('Fight', { hidden: () => settings.mode === 'create' }).stats(['', 'Now', 'Best'], () => [
    ['Damage sent', match ? String(match.player.stats.sent) : '0', String(recordNow().best || '—')],
    ...(settings.opponents ? [['Wins', String(recordNow().wins), `of ${recordNow().wins + recordNow().losses}`]] : []),
  ]);
  const damageRate = (amount: number) => {
    const seconds = match ? Math.max(0, (match.endedAt || ticks()) - startedAt) / 1000 : 0;
    return (seconds > 0 ? amount / seconds : 0).toFixed(2);
  };
  function fightAverages(): string[][] {
    const games = store.history(settingsKey());
    const rows = sessionAverages(games.map((g) => ({ ...g, duty: '' })), { scoreLabel: 'Damage sent' });
    const durations = games.filter((g) => typeof g.ms === 'number' && g.ms > 0);
    if (durations.length) {
      const seconds = durations.reduce((sum, g) => sum + Number(g.ms) / 1000, 0);
      rows.push(['Damage sent per second', `${(durations.reduce((sum, g) => sum + Number(g.score), 0) / seconds).toFixed(2)} squares/s`],
        ['Damage taken per second', `${(durations.reduce((sum, g) => sum + Number(g.received ?? 0), 0) / seconds).toFixed(2)} squares/s`]);
    }
    return rows;
  }
  panel.results(() => finished && showResults && match && match.result ? {
    title: settings.opponents ? (match.result === 'won' ? 'Ye be the victor!' : 'Ye be defeated!') : 'Practice results',
    headline: settings.opponents ? (match.result === 'won' ? 'Ye be the victor!' : 'Ye be defeated!') : undefined,
    averages: fightAverages(),
    rows: [
      ['Result', outcome()],
      ['Time', `${((match.endedAt - startedAt) / 1000).toFixed(1)}s`],
      ['Damage sent', String(match.player.stats.sent)],
      ['Damage taken', String(match.player.stats.received)],
      ['Damage sent per second', `${damageRate(match.player.stats.sent)} squares/s`],
      ['Damage taken per second', `${damageRate(match.player.stats.received)} squares/s`],
      ['Largest attack received', `${match.player.stats.largestReceived} squares`],
      ...COLOUR_NAMES.map((name, i) => [`Longest ${name} breaker drought`, `${match!.player.stats.breakerDroughts[i]} pieces`]),
      ['Pairs placed', String(match.player.stats.pairs)],
      ['Pieces shattered', String(match.player.stats.shattered)],
      ['Best chain', String(match.player.stats.bestChain)],
      ['Swords sent', String(match.player.stats.swordsSent)],
      ['Biggest sword', match.player.stats.biggestSword ? `${match.player.stats.biggestSword} squares` : '—'],
    ],
  } : null);

  // Freeplay mode's board and pairs, laid out like Rumble's Board group.
  const createHidden = () => settings.mode !== 'create';
  const editOff = () => !editable() || !!replays?.isPlaying;
  const boardGroup = panel.group('Board', { hidden: createHidden });
  const pairsNow = (): Array<readonly number[]> => match ? [match.player.pair?.pieces ?? [], match.player.next ?? []] : [];
  boardGroup.button('Copy', () => {
    if (match) copyText(boardCode(match.player.board, match.player.pair?.pieces ?? null, match.player.next), 'Copy this board:');
  }, { disabled: () => !creating || !match, title: 'Copy the board, the falling pair and the next pair' });
  boardGroup.button('Paste', () => void pasteText('Paste a board:').then((text) => {
    if (text === null) return;
    if (readBoardCode(text)) { pasteNote = ''; recordCreate(`load:${text.trim()}`); }
    else pasteNote = 'That isn’t a swordfight board. Boards copied here start with S.';
  }), { disabled: editOff, title: 'Play on a board from a pasted copy' });
  boardGroup.button('Generate', () => {
    recordCreate('generate');
    if (match) copyText(boardCode(match.player.board, match.player.pair?.pieces ?? null, match.player.next), 'Copy this board:');
  }, { disabled: editOff, title: 'Deal random pieces into the bottom rows, let them settle, and copy the board' });
  const palette = document.createElement('div');
  palette.className = 'piece-palette';
  const paletteIcons: Array<() => void> = [];
  PAINTS.forEach((paint, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'panel-button';
    const icon = document.createElement('canvas');
    icon.setAttribute('aria-hidden', 'true');
    const tile = paint.piece === EMPTY ? null : tileOf(paint.piece);
    const paintIcon = () => {
      icon.width = COL_PX * art.scale;
      icon.height = ROW_PX * art.scale;
      icon.style.width = `${COL_PX}px`;
      icon.style.height = `${ROW_PX}px`;
      const c = icon.getContext('2d')!;
      c.scale(art.scale, art.scale);
      c.imageSmoothingEnabled = false;
      if (tile) art.draw(c, tile, 0, 0);
    };
    paletteIcons.push(paintIcon);
    paintIcon();
    button.append(icon, document.createTextNode(`${(i + 1) % 10} · ${paint.name}`));
    button.addEventListener('click', () => { recordCreate(`palette:${paletteIndex === i ? 'none' : i}`); panel.used(); });
    panel.addSync(() => {
      button.disabled = !creating || !running || !!replays?.isPlaying;
      button.setAttribute('aria-pressed', String(paletteIndex === i));
    });
    palette.append(button);
  });
  boardGroup.append(palette);
  function refreshArt(): void {
    art.enabled = upscaled && !!art.upscaled;
    display.setUpscaled(art.enabled);
    glowCache.clear();
    paletteIcons.forEach(paintIcon => paintIcon());
  }
  async function setUpscaled(on: boolean): Promise<void> {
    upscaled = on;
    store.set('upscaledPieces', on);
    displayNote = '';
    refreshArt();
    if (!on || art.upscaled) return;
    displayNote = 'Loading upscaled pieces…';
    try {
      art.upscaled = await (artLoad ??= Images.load(upscaledUrls));
      if (disposed) return;
      displayNote = '';
      refreshArt();
    } catch {
      artLoad = null;
      if (disposed || !upscaled) return;
      upscaled = false;
      store.set('upscaledPieces', false);
      displayNote = 'Upscaled pieces could not load. Try again.';
      refreshArt();
    }
  }
  boardGroup.select('Paint as', [
    { value: 'piece', label: 'Pieces' },
    { value: 'damage', label: 'Strike damage, 2 pairs to go' },
    { value: 'hint', label: 'Strike damage, 1 pair to go' },
  ] as Option<Stage>[], () => stage, (value) => recordCreate(`stage:${value}`), {
    disabled: () => !creating || !running || !!replays?.isPlaying,
    title: 'Colours can be painted as a strike’s grey damage, which turns back into pieces as pairs land. Breakers are always pieces.',
  });
  boardGroup.button('Clear board', () => recordCreate('clear'), { disabled: editOff });
  const pairOptions: Option<number>[] = PAIR_PIECES.map((paint) => ({ value: paint.piece, label: paint.name }));
  for (const [which, label] of [['now', 'Falling pair'], ['next', 'Next pair']] as const) {
    const pieces = (): readonly number[] | null => (which === 'now' ? match?.player.pair?.pieces : match?.player.next) ?? null;
    for (const [slot, part] of [[1, 'top'], [0, 'bottom']] as const) {
      boardGroup.select(`${label}, ${part}`, pairOptions, () => pieces()?.[slot] ?? 0, (value) => {
        const current = pieces();
        if (!current) return;
        const next = [...current];
        next[slot] = value;
        recordCreate(`pair:${which},${next[0]},${next[1]}`);
      }, { disabled: () => editOff() || !pieces() });
    }
  }
  boardGroup.select('Pair falls', [{ value: 1, label: 'Only while drop is held' }, { value: 0, label: 'At the fight’s speed' }] as Option<number>[],
    () => (match?.player.hover ?? true) ? 1 : 0, (value) => recordCreate(`hover:${value}`), { disabled: () => !creating || !running || !!replays?.isPlaying });
  boardGroup.button('Undo pair', () => recordCreate('undo'), { disabled: () => editOff() || !undo.length, title: 'Put the board and pairs back as they were before the last pair landed' });
  boardGroup.note(() => pasteNote);
  boardGroup.note(() => {
    if (!match || !creating) return 'Start to paint a board.';
    const issues = boardIssues(match.player.board, pairsNow(), settings.breakers);
    return issues.length ? `Not something a fight could show: ${issues.join(' ')}` : 'This board could come up in a fight.';
  });

  const replayAction = {
    available: (game: GameRecord) => typeof game.replayAt === 'number' && (replays?.hasPlayableAt(game.replayAt, typeof game.replayId === 'string' ? game.replayId : undefined) ?? false),
    play: (game: GameRecord) => { if (typeof game.replayAt === 'number') replays?.playAt(game.replayAt, typeof game.replayId === 'string' ? game.replayId : undefined); },
  };
  historyGroup(panel, () => store.history(settingsKey()), [
    { label: 'Result', value: (g) => String(g.result ?? '') },
    { label: 'Damage', value: (g) => String(g.score) },
    { label: 'Time', value: (g) => typeof g.ms === 'number' ? `${(g.ms / 1000).toFixed(0)}s` : '' },
  ], 'Past fights', replayAction, false);

  function save(): void {
    store.set('settings', settings);
  }
  const screens = panel.settings.group('Opponent screens');
  screens.toggle('Hide opponent screens', () => hideOpponents, (on) => { hideOpponents = on; store.set('hideOpponents', on); }, {
    title: 'Shows red boxes where an opponent has pieces, instead of the pieces themselves.',
  });
  screens.toggle('Show attack queues', () => showQueues, (on) => { showQueues = on; store.set('showQueues', on); }, {
    title: "Replaces each enemy's name with the attacks waiting to land on it and how many pieces they hold, as attacks:pieces (5:30 is five attacks of 30 pieces).",
  });
  // Settings can change mid-fight: the first change abandons the fight (see Panel.sessionLock).
  const off = { disabled: () => false };
  const npcSwords: Option<number>[] = [{ value: -1, label: 'Random' }, ...PLAIN_SWORDS.map((value) => ({ value, label: SWORD_NAMES[value] }))];
  const rosterOf = (side: 'enemyRoster' | 'allyRoster'): NpcSettings[] => {
    // Older replays retain their original roster generation until playback ends.
    if (settings[side]) return settings[side];
    const migrated = upgrade(settings, true) as Settings;
    return migrated[side]!;
  };
  const saveRoster = () => {
    settings.opponents = settings.enemyRoster!.length;
    settings.cultists = settings.enemyRoster!.filter((npc) => npc.kind === 'Cultist').length;
    settings.homunculi = settings.enemyRoster!.filter((npc) => npc.kind === 'Homunculus').length;
    settings.thralls = settings.allyRoster!.filter((npc) => npc.kind === 'Thrall').length;
    settings.swabbies = settings.allyRoster!.filter((npc) => npc.kind === 'Skilled swabbie').length;
    save();
  };
  for (const [side, title, label, max, defaultKind] of [
    ['enemyRoster', 'Opponents', 'Opponent', MAX_ENEMIES, 'Cultist'],
    ['allyRoster', 'Teammates', 'Teammate', MAX_ALLIES, 'Skilled swabbie'],
  ] as const) {
    panel.settings.group(title).number('Number', () => rosterOf(side).length, (value) => {
      const roster = rosterOf(side).slice(0, Math.round(value));
      while (roster.length < Math.round(value)) roster.push(npcDefaults(defaultKind));
      settings[side] = roster;
      saveRoster();
    }, { ...off, min: 0, max, step: 1, title: side === 'allyRoster' ? 'NPC teammates in addition to you. 199 teammates makes a team of 200.' : 'Choose up to 200 opponents.' });
    let selected = 0;
    let choices: Option<number>[] = [];
    const index = () => (selected = Math.min(selected, Math.max(0, rosterOf(side).length - 1)));
    const npc = () => rosterOf(side)[index()] ?? npcDefaults(defaultKind);
    const change = (edit: (value: NpcSettings) => void) => {
      const value = settings[side]?.[index()];
      if (value) { edit(value); saveRoster(); }
    };
    const g = panel.settings.group(`Customise ${label.toLowerCase()}`, { hidden: () => !rosterOf(side).length });
    g.select('NPC', () => {
      const length = rosterOf(side).length;
      if (choices.length !== length) choices = Array.from({ length }, (_, i) => ({ value: i, label: `${label} ${i + 1}` }));
      return choices;
    }, index, (i) => { selected = i; }, off);
    g.select('Type', NPC_KINDS, () => npc().kind, (kind) => change((value) => {
      Object.assign(value, kind === 'Custom' ? { kind } : npcDefaults(kind));
    }), off);
    g.select('Sword', npcSwords, () => npc().sword ?? -1, (sword) => change((value) => { value.sword = sword === -1 ? null : sword; }), off);
    g.range('Skill', () => npc().skill, (skill) => change((value) => { value.skill = Math.round(skill); }), { ...off, min: 0, max: 100 });
    if (side === 'enemyRoster') g.button('Apply first enemy to all', () => {
      const roster = rosterOf(side);
      if (roster.length < 2) return;
      settings.enemyRoster = roster.map(() => ({ ...roster[0] }));
      saveRoster();
    }, {
      disabled: () => off.disabled() || rosterOf(side).length < 2,
      title: 'Copy the first enemy’s type, sword and skill to every enemy. Sword colours remain random for each enemy.',
    });
  }
  const foes = panel.settings.group('NPC behaviour');
  foes.select('Play style', [
    { value: 'game', label: 'Ingame' },
    { value: 'tally', label: 'Experimental' },
  ] as Option<'tally' | 'game'>[], () => settings.opponentType, (t) => { settings.opponentType = t; save(); }, off);
  const ai = (change: (a: NpcStyle) => void) => { change(settings.ai); save(); };
  const tallyOff = { ...off, hidden: () => settings.opponentType !== 'tally' };
  foes.number('Time per pair (ms)', () => settings.ai.pairMs, (v) => ai((a) => { a.pairMs = v; }), { ...tallyOff, min: 50, max: 20000, step: 50,
    title: 'How fast an opponent plays: how often it is dealt a pair.' });
  foes.range('Variation (±%)', () => settings.ai.variation, (v) => ai((a) => { a.variation = v; }), { ...tallyOff, min: 0, max: 50,
    title: 'How far a clear varies from that, either way.' });
  foes.range('Strikes vs sprinkles (%)', () => settings.ai.strikeShare, (v) => ai((a) => { a.strikeShare = v; }), { ...tallyOff, min: 0, max: 100,
    formatValue: (v) => (v === 0 ? 'all sprinkles' : v === 100 ? 'all strikes' : `${v}% strikes`), outputWidth: 13,
    title: 'Its style: how much of each clear it sends as swords, the rest as sprinkles. 50 is an even mix.' });
  foes.number('Your attacks land every (pairs)', () => settings.ai.pairsPerAttack, (v) => ai((a) => { a.pairsPerAttack = v; }), { ...tallyOff, min: 0, max: 100,
    title: 'Your attacks land on an opponent at most once per this many of its pairs.' });
  const gameOff = { ...off, hidden: () => settings.opponentType !== 'game' };
  const gai = (change: (a: GameStyle) => void) => { change(settings.gameAi); save(); };
  foes.number('Time per pair (ms)', () => settings.gameAi.pairMs, (v) => gai((a) => { a.pairMs = v; }), { ...gameOff, min: 50, max: 20000, step: 50,
    title: 'How fast an opponent plays when you are not targeting it: how often it is dealt a pair.' });
  foes.range('Slower when targeted (%)', () => settings.gameAi.targetedSlowdown, (v) => gai((a) => { a.targetedSlowdown = v; }), { ...gameOff, min: 0, max: 300, step: 5,
    title: 'How much slower an AI plays for each pirate attacking it, up to 4. The game slows an AI from 1 targeter, and most at 4.' });
  foes.range('Strikes vs sprinkles (%)', () => settings.gameAi.strikeShare, (v) => gai((a) => { a.strikeShare = v; }), { ...gameOff, min: 0, max: 100,
    formatValue: (v) => (v === 0 ? 'all sprinkles' : v === 100 ? 'all strikes' : `${v}% strikes`), outputWidth: 13,
    title: 'Its style: how much of each clear it sends as swords, the rest as sprinkles. 50 is an even mix.' });
  foes.number('Your attacks land every (pairs)', () => settings.gameAi.pairsPerAttack, (v) => gai((a) => { a.pairsPerAttack = v; }), { ...gameOff, min: 0, max: 100,
    title: 'Your attacks land on an opponent at most once per this many of its pairs.' });
  const game = panel.settings.group('Fight');
  game.select('Starting speed', Array.from({ length: 10 }, (_, d) => ({ value: d, label: `${d}: ${Math.round(ROW_PX / startSpeed(d))}ms a row` })),
    () => settings.difficulty, (d) => { settings.difficulty = d; save(); }, off);
  game.number('Breaker chance (%)', () => settings.breakers, (v) => { settings.breakers = v; save(); }, { ...off, min: 0, max: 100, step: 0.5 });
  game.hint(() => `The pair speeds up as it's dealt, to ${Math.round(ROW_PX / 0.25)}ms a row at most; holding drop is ${Math.round(ROW_PX / FAST_SPEED)}ms a row.`);

  const swordOptions: Option<number>[] = PLAIN_SWORDS.map((t) => ({ value: t, label: SWORD_NAMES[t] }));
  const colourOptions: Option<number>[] = SWORD_COLOURS.map((name, i) => ({ value: i, label: name }));
  for (const [title, which] of [['Your sword', 'sword']] as const) {
    const g = panel.settings.group(title);
    g.select('Sword', swordOptions, () => settings[which][0], (t) => { settings[which] = [t, settings[which][1], settings[which][2]]; save(); }, off);
    g.select('Colour 1', colourOptions, () => settings[which][1], (c) => { settings[which] = [settings[which][0], c, settings[which][2]]; save(); }, { disabled: () => off.disabled() || settings[which][0] === 127 });
    g.select('Colour 2', colourOptions, () => settings[which][2], (c) => { settings[which] = [settings[which][0], settings[which][1], c]; save(); }, { disabled: () => off.disabled() || settings[which][0] === 127 });
  }
  panel.settings.group('Reset').button('Reset to defaults', () => { settings = structuredClone(DEFAULTS); save(); }, off);

  const replaySettingsCodec: ReplaySettingsCodec = {
    currentVersion: 8,
    simulatorVersion: 3,
    // Earlier recordings had an opponent that played the board, so they can't be replayed.
    migrate: (version, value) => {
      const upgraded = version < 6 ? upgrade(value) : value;
      return version >= 3 && version <= 8 && validSettings(upgraded) ? upgraded : null;
    },
  };
  let savedSettings: Settings | null = null;
  replays = new ReplayRecorder(PUZZLE, store, panel, ticks, (tape: PuzzleReplay) => {
    savedSettings ??= structuredClone(settings);
    settings = structuredClone(upgrade(tape.settings) as Settings);
    const seed = (tape.seed as { seed?: unknown })?.seed;
    if (typeof seed !== 'number') throw new Error('Invalid Swordfight replay seed');
    start(seed);
  }, () => {
    if (running) stop();
    if (savedSettings) {
      settings = savedSettings;
      savedSettings = null;
    }
  }, (seed) => typeof (seed as { seed?: unknown })?.seed === 'number', setReplayTime, () => frame([]), replaySettingsCodec, () => !running || replays.isPlaying);

  // For driving the game from tests during development.
  if (import.meta.env.DEV) (window as unknown as { __sf: unknown }).__sf = { get match() { return match; } };

  // Taken over, the replay's settings are the game's: the player's own aren't put back afterwards.
  // Freeplay and games with no timer have no end of their own: their replays are kept however they stop.
  replays.openEnded = () => running && creating;
  replays.onTakeOver = () => {
    savedSettings = null;
  };
  // What decides how the game goes on; replays check it after every recorded input.
  replays.fingerprint = () => stateText(match, running, finished);

  // Opening a replay file ends a game in progress, as its Stop button would.
  replays.setStopLive(() => { if (running) stop(); });
  if (upscaled) void setUpscaled(true);
  return { frame, dispose: () => { disposed = true; display.dispose(); replays.dispose(); sounds.dispose(); } };
}) satisfies PuzzleFactory;
