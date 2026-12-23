import { Store as PreferenceStore } from '../../core/storage';
import { artworkRevision, drawImage, paintArtwork } from '../../core/artwork';
import { seedControls } from '../../core/seeds';
import { copyText, pasteText } from '../../core/clipboard';
// Rumble (the game calls it boxing), from Puzzle Pirates: the board rules are in board.ts, a board
// in play is fighter.ts, the NPCs are npc.ts, and the fight between boards is match.ts. This file
// is the panel on top: the 450x600 panel with the board at (93, 41), each side's
// status list (yours on the left, the enemies' on the right), the fists and their aim, balls flying,
// popping and falling, punches and sprinkle landing, and the game's art and sounds. Settings and
// scores are in the side panel, laid out like Swordfight's. Freeplay mode, like Distilling's, is a
// sandbox on your own board: deal or paint it ball by ball, send yourself punches you pick, and
// play on; its rules are in create.ts.
import { SessionPause } from '../../core/pause';
import { Images } from '../../core/assets';
import { SoundBank } from '../../core/audio';
import { RumbleAudio } from './audio';
import { punchPosition } from './punch';
import { paintGlove } from './portrait';
import { drawImpact, impactHighlight } from './impact';
import { keyMatches, fixedKeyMatches, replayControls } from '../../core/controls';
import { drawGameText, drawPauseLabel, floatAt, gameTextBox, loadGameFont, wrapGameText, BOARD_FONT_SMALL } from '../../core/game-text';
import { sessionAverages } from '../../core/duty/desk';
import { currentPirate } from '../../core/duty/profile';
import { coloursOf } from '../../core/duty/paint';
import { faceCanvas } from '../../core/duty/view';
import { historyGroup } from '../../core/history';
import type { InputEvent } from '../../core/input';
import type { Option } from '../../core/panel';
import type { PuzzleFactory } from '../../core/puzzle';
import { Random } from '../../core/random';
import { ReplayRecorder, stateText, type PuzzleReplay, type ReplaySettingsCodec } from '../../core/replay';
import type { GameRecord } from '../../core/storage';
import { drawFace, FACE } from '../swordfight/faces';
import { DEFAULT_STYLE, type NpcStyle } from './npc';
import { DIR_PREC, H, STEP_Y, VIEW_H, VIEW_W, W, type Point } from './board';
import { ballInFist, CHARGE_MS, type Fighter, type Shout, PUNCH_STEP_MS, ROTATE_STEP, FINE_STEP } from './fighter';
import { BARON_TYPE, SELECTABLE_BLUDGEONS, colourMapping, FISTS_TYPE, GLOVE_NAMES, HOOK_TYPE } from './gloves';
import { BARBARIAN_FACTOR, Match, type MatchSettings, type NpcSettings, type FightRules } from './match';
import {
  ball, BLOCKED, charged, COLOUR_NAMES, colourOf, dark, EMPTY, FURBALL, isArriving, isBall, isCharged, isDark, isLight, light, ORANGE, plain,
} from './pieces';
import {
  type BoardSnapshot, convertSnapshot, dealInto, floating, MAX_LENGTH, MAX_ROWS, MAX_WIDTH, type PunchChoices,
  type PunchSpec, resetSparks, restoreBoard, rollPunch, shaftOf, SimGlove, snapshotBoard, ballCount,
  furballColours, furballSlots, recolour, VIEWER_KINDS, viewerBoard, viewerBruises, werewolfPiece,
  applyBoardCode, boardCode, readBoardCode, generateChargedBoard, punchFromClear,
} from './create';
import type { Board } from './board';
import { AIM_DIFFICULTIES, AIM_HISTORY, AIM_REPLAY_VERSION, LOW_DAMAGE_LEVEL, AimTrainer, type AimDifficulty, type AimTarget } from './aim';
import { AimStats, aimStatsRows } from './aim-stats';
import { drawShotMouse, workingAngleImage } from './working-angles';
import { END_HOLD_MS } from '../../core/end-hold';
import { BARON_DEFAULTS, BARON_MS, BARON_PRESETS, BaronSurvival, validBaronSettings, type BaronSettings } from './baron';
import { createGapPractice } from '../rumble-gap-demo';

const imageUrls = import.meta.glob<string>('./media/*.png', { eager: true, query: '?url', import: 'default' });
const gloveUrls = import.meta.glob<string>('./media/gloves/*.png', { eager: true, query: '?url', import: 'default' });
const faceUrls = import.meta.glob<string>('../swordfight/media/faces/*.png', { eager: true, query: '?url', import: 'default' });
const dotUrls = import.meta.glob<string>('../swordfight/media/*dot.png', { eager: true, query: '?url', import: 'default' });
const soundUrls = {
  ...import.meta.glob<string>('./sounds/*.ogg', { eager: true, query: '?url', import: 'default' }),
  ...import.meta.glob<string>('../swordfight/sounds/{opponent,teammate}_knocked_out*.ogg', { eager: true, query: '?url', import: 'default' }),
};

const PUZZLE = 'rumble';
const WIDTH = 450;
const HEIGHT = 600;
/** The board at (93, 41); friends at (1, 40) and enemies at (367, 40), 82 wide, 80 a row. */
const BOARD_X = 93;
const BOARD_Y = 41;
const LEFT_X = 1;
const RIGHT_X = 367;
const ROWS_Y = 40;
const ROW_H = 80;
const LIST_W = 82;
const VISIBLE_ROWS = 7;
const SCROLL_Y = 23;
const BALL = 30;

/** Ball colours for the small boards and attacker dots. */
const BALL_RGB = ['#e0261c', '#f4d52a', '#f4861e', '#2fc4e8', '#2c5ce0', '#7a4a1d'];
/** The combo shouts' colours, by ball colour: fill, then outline. */
/** Combo starburst colours by ball colour: stroke, gradient from, gradient to, text, text halo. */
const SHOUT_RGB: Array<[string, string, string, string, string]> = [
  ['#fff000', '#b80000', '#ff0000', '#ffffff', '#5e0000'],
  ['#ffffff', '#ffd200', '#ffe800', '#ff0000', '#520000'],
  ['#ffffff', '#e08100', '#ff9400', '#fff600', '#5e3a00'],
  ['#ffffff', '#0b86ff', '#2fbaff', '#ff0000', '#520000'],
  ['#e0ecff', '#0001ff', '#4866ff', '#ffa200', '#5e3a00'],
  ['#000000', '#5a250d', '#79391d', '#ffa200', '#5e3a00'],
];
const COMBO_WORDS = [
  'POW!', 'POP!', 'BIM!', 'BAM!', 'BOOM!', 'BOP!', 'WHAM!', 'THUD!', 'CRUNCH!', 'OOF!', 'SLAM!', 'SOCK!', 'SMACK!', 'SPLAT!',
  'CLONK!', 'THWAPP!', 'SNKT!', 'THUNK!', 'KAPOW!', 'CRACK!', 'CRUNK!', 'SOCKO!', 'WHACK!', 'SLAP!', 'TWEAK!', 'PINCH!',
  'POKE!', 'PROD!', 'NURPLE!', 'GONZO!', 'YEOWCH!', 'UNPLEASANT!', 'BADDABING!', 'BADDABOOM!', 'KRAKKATHOOM!',
];
/** The board shakes at 7 shots: each ball nudged by one of these, by frame and place. */
const SHAKE: Point[] = [
  { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: -1 }, { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: -1 }, { x: 0, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 },
];
const NAME_YELLOW = '#ffff00';
const NAME_RED = '#ff1a2c';
const MESSAGE_MS = 1500;

/** Every sound a name may pick from. */
const SOUND_FILES: Record<string, string[]> = {
  opponent_knocked_out: ['opponent_knocked_out', 'opponent_knocked_out2'],
  teammate_knocked_out: ['teammate_knocked_out'],
  charge_ball_explode: ['charged_ball_explode'],
};

// The trainer's replay version is separate so Fight replays remain compatible.
type Settings = MatchSettings & { aimTrainer?: 6 | typeof AIM_REPLAY_VERSION; aimDifficulty?: AimDifficulty; aimLow?: boolean; aimReplayMisses?: boolean; freeplay?: CreateSettings; baron?: BaronSettings; baronVersion?: 2 | 3 };
type Kind = NpcSettings['kind'];

const DEFAULT_RULES: FightRules = {
  timeBonus: true, suppression: true, dropOffToAttackers: true, defence: true, defenceSquares: 90, side: 'random',
};

const DEFAULTS: Settings = {
  enemyRoster: [{ kind: 'Brigand', skill: 50, bludgeon: null }, { kind: 'Brigand', skill: 50, bludgeon: null }],
  allyRoster: [],
  ai: { ...DEFAULT_STYLE },
  rules: { ...DEFAULT_RULES },
  oneFisted: false,
  werewolf: false,
  rumless: false,
  damageLevel: 0,
  startRows: 3,
  bludgeon: [FISTS_TYPE, 0],
};

const MAX_ENEMIES = 30;
const MAX_ALLIES = 29;
const NPC_KINDS: Option<Kind>[] = (['Brigand', 'Barbarian', 'Skilled swabbie', 'Custom'] as const).map((kind) => ({ value: kind, label: kind }));

function npcDefaults(kind: Kind): NpcSettings {
  return { kind, skill: kind === 'Skilled swabbie' ? 70 : 50, bludgeon: null };
}

const inRange = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && inRange(v, lo, hi);

function validRoster(value: unknown, max: number): value is NpcSettings[] {
  return Array.isArray(value) && value.length <= max && value.every((npc) => npc && typeof npc === 'object' &&
    NPC_KINDS.some((o) => o.value === npc.kind) && inRange(npc.skill, 0, 100) && (npc.bludgeon === null || SELECTABLE_BLUDGEONS.includes(npc.bludgeon)));
}

function validStyle(value: unknown): value is NpcStyle {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return inRange(s.shotMs, 150, 4900) && inRange(s.variation, 0, 100) && inRange(s.targetedSlowdown, 0, 300) &&
    inRange(s.aimError, 0, 10) && typeof s.sparks === 'boolean' && inRange(s.bruiseChance, 0, 100) && inRange(s.bruiseShare, 0, 50);
}

function validRules(value: unknown): value is FightRules {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return typeof s.timeBonus === 'boolean' && typeof s.suppression === 'boolean' && typeof s.dropOffToAttackers === 'boolean' &&
    typeof s.defence === 'boolean' && int(s.defenceSquares, 1, 1000) &&
    (s.side === 'random' || s.side === 'left' || s.side === 'right');
}

function validSettings(value: unknown): value is Settings {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (s.aimTrainer === undefined || s.aimTrainer === 6 || s.aimTrainer === AIM_REPLAY_VERSION) &&
    (s.baron === undefined || validBaronSettings(s.baron)) &&
    (s.baronVersion === undefined || s.baronVersion === 2 || s.baronVersion === 3) &&
    (s.aimDifficulty === undefined || AIM_DIFFICULTIES.includes(s.aimDifficulty as AimDifficulty)) &&
    (s.aimLow === undefined || typeof s.aimLow === 'boolean') &&
    (s.aimReplayMisses === undefined || typeof s.aimReplayMisses === 'boolean') &&
    (s.freeplay === undefined || validCreate(s.freeplay)) && validRoster(s.enemyRoster, MAX_ENEMIES) && validRoster(s.allyRoster, MAX_ALLIES) && validStyle(s.ai) && validRules(s.rules) &&
    typeof s.oneFisted === 'boolean' && typeof s.werewolf === 'boolean' && typeof s.rumless === 'boolean' &&
    int(s.damageLevel, 0, 100) && int(s.startRows, 0, 12) && Array.isArray(s.bludgeon) && s.bludgeon.length === 2 &&
    SELECTABLE_BLUDGEONS.includes(s.bludgeon[0]) && int(s.bludgeon[1], 0, 255);
}

const KEYS = [
  { id: 'pause', label: 'Pause / resume', defaultKey: 'Escape' },
  { id: 'left', label: 'Aim left', defaultKey: 'ArrowLeft' },
  { id: 'right', label: 'Aim right', defaultKey: 'ArrowRight' },
  { id: 'fine', label: 'Fine aim (hold)', defaultKey: 'Shift' },
  { id: 'fireL', label: 'Fire left fist (hold to charge)', defaultKey: 'Z' },
  { id: 'fireR', label: 'Fire right fist (hold to charge)', defaultKey: 'X' },
  { id: 'next', label: 'Next target', defaultKey: 'S' },
  { id: 'prev', label: 'Previous target', defaultKey: 'A' },
];
/**
 * Fight is the game; Freeplay, as in Distilling, paints any board and never ends. Freeplay keeps no
 * history, but its replays record each change to the board as it's made. Aim trainer queues precision
 * and bank shots on changing bruise scaffolds, graded Easy to Very hard, with its own scores and replays.
 * Baron sends timed attacks at a single board for a 90-second survival round.
 */
type Mode = 'Fight' | 'Create' | 'Aim trainer' | 'Baron';
const MODES: Option<Mode>[] = [{ value: 'Fight', label: 'Fight' }, { value: 'Create', label: 'Freeplay' }, { value: 'Baron', label: 'Baron' }, { value: 'Aim trainer', label: 'Aim trainer' }];

interface CreateSettings {
  rows: number;
  density: number;
  normalRows: number;
  chargedRows: number;
  chargedDensity: number;
  averageGroupSize: number;
  generatedDropOff: number;
  /** A bludgeon type, or -1 for random. */
  bludgeon: number;
  colours: number;
  randomColours: boolean;
  length: number;
  width: number;
  randomSize: boolean;
  sizeMode: 'manual' | 'clear';
  clearMinutes: number;
  clearGroups: number;
  clearDropOff: number;
  clearExtraBalls: number;
  side: PunchChoices['side'];
  bruises: number;
  bruisePercent: number;
  /** Shows the next punch landed on the board. */
  previewOnBoard: boolean;
  /** The game's 5 second shot timer. Freeplay starts without it, as Distilling's does without its burn timer. */
  shotTimer: boolean;
  /** The board drops a row every eighth shot. */
  drops: boolean;
}

const CREATE_DEFAULTS: CreateSettings = {
  rows: 8, density: 85, normalRows: 6, chargedRows: 6, chargedDensity: 65, averageGroupSize: 3, generatedDropOff: 12, bludgeon: 0, colours: 0, randomColours: false, length: 4, width: 6, randomSize: false,
  sizeMode: 'manual', clearMinutes: 0, clearGroups: 3, clearDropOff: 0, clearExtraBalls: 0,
  side: 'random', bruises: 0, bruisePercent: -1, previewOnBoard: false, shotTimer: false, drops: true,
};

const OPTIONAL_CREATE_SETTINGS = new Set<keyof CreateSettings>(['normalRows', 'chargedRows', 'chargedDensity', 'averageGroupSize', 'generatedDropOff', 'sizeMode', 'clearMinutes', 'clearGroups', 'clearDropOff', 'clearExtraBalls', 'bruisePercent']);

/** Whether a replay's Freeplay settings have every value, each of the right type. */
function validCreate(value: unknown): value is CreateSettings {
  if (!value || typeof value !== 'object') return false;
  const saved = value as Record<string, unknown>;
  return (Object.keys(CREATE_DEFAULTS) as Array<keyof CreateSettings>).every((k) => (OPTIONAL_CREATE_SETTINGS.has(k) && saved[k] === undefined) || typeof saved[k] === typeof CREATE_DEFAULTS[k]);
}

/** Saved Freeplay settings over the defaults, keeping only values of the right type. */
function loadCreateSettings(value: unknown): CreateSettings {
  const settings = { ...CREATE_DEFAULTS };
  if (!value || typeof value !== 'object') return settings;
  const saved = value as Record<string, unknown>;
  for (const k of Object.keys(CREATE_DEFAULTS) as Array<keyof CreateSettings>) {
    if (typeof saved[k] === typeof CREATE_DEFAULTS[k]) (settings as Record<string, unknown>)[k] = saved[k];
  }
  return settings;
}

/** Freeplay mode paints with keys 1-5: red, yellow, orange (a furball in werewolf rumbling), cyan, blue. */
const PAINT_NAMES = ['Red', 'Yellow', 'Orange', 'Cyan', 'Blue'];
const CREATE_KEYS = [
  ...PAINT_NAMES.map((name, i) => ({ id: `paint${i + 1}`, label: `Freeplay: paint ${name.toLowerCase()}`, defaultKey: String(i + 1) })),
  { id: 'erase', label: 'Freeplay: erase', defaultKey: '0' },
  { id: 'charge', label: 'Freeplay: charge a ball', defaultKey: 'C' },
  { id: 'bruise', label: 'Freeplay: bruise a ball', defaultKey: 'B' },
  { id: 'punch', label: 'Freeplay: punch', defaultKey: 'P' },
  { id: 'roll', label: 'Freeplay: roll the punch again', defaultKey: 'R' },
  { id: 'deal', label: 'Freeplay: deal a board', defaultKey: 'G' },
  { id: 'undo', label: 'Freeplay: undo', defaultKey: 'U' },
  { id: 'drop', label: 'Freeplay: drop a row', defaultKey: 'D' },
  { id: 'preview', label: 'Freeplay: preview on board', defaultKey: 'V' },
];
const UNDO_LIMIT = 100;

const key = (event: string, id: string) => {
  const binding = [...KEYS, ...CREATE_KEYS].find((k) => k.id === id)!;
  const aliases = id === 'next' ? [']'] : id === 'prev' ? ['['] : id === 'fireL' ? ['ArrowUp'] : id === 'erase' ? ['Delete'] : [];
  return keyMatches(event, PUZZLE, id, binding.defaultKey, aliases);
};

interface Message {
  text: string;
  start: number;
  ms: number;
}

const gloveName = (type: number) => GLOVE_NAMES[type] ?? 'Bludgeon';
const BLUDGEON_CATEGORIES = ['Fists', 'Normal bludgeons', 'Skeleton bone', 'Other bludgeons'];
const bludgeonCategory = (type: number) => type === FISTS_TYPE ? 0 : type <= 12 || type === 23 ? 1 : type === 13 ? 2 : 3;
const ORDERED_BLUDGEONS = [...SELECTABLE_BLUDGEONS].sort((a, b) => bludgeonCategory(a) - bludgeonCategory(b) || gloveName(a).localeCompare(gloveName(b)));
const orderedBludgeonOptions = ORDERED_BLUDGEONS.map(value => ({ value, label: gloveName(value), group: BLUDGEON_CATEGORIES[bludgeonCategory(value)] }));

const upscaledUrls = import.meta.glob<string>('./media/upscaled/*.png', { eager: true, query: '?url', import: 'default' });

export default (async context => {
  const { screen, input, panel, store, ticks: rawTicks, setReplayTime: rawReplayTime } = context;
  const displayPreferences = new PreferenceStore('rumble');
  const pause = new SessionPause(rawTicks, rawReplayTime);
  const { ticks, setReplayTime } = pause;
  const [images, gloveImages, faceImages, dots] = await Promise.all([
    Images.load(imageUrls, upscaledUrls), Images.load(gloveUrls), Images.load(faceUrls), Images.load(dotUrls), loadGameFont(),
  ]);
  const img = (name: string) => images.get(name);
  const fistHighlight = impactHighlight(img('fist_hit'));
  let replays!: ReplayRecorder;
  const sounds = new SoundBank(soundUrls, () => replays?.isSeeking ?? false);
  const rumbleAudio = new RumbleAudio(sounds);
  const soundPick = new Random();
  const ctx = screen.ctx;
  const play = (name: string) => {
    const files = SOUND_FILES[name] ?? [name];
    sounds.play(files[soundPick.integer(0, files.length - 1)]);
  };

  const saved = store.get<unknown>('settings', DEFAULTS);
  // Settings saved before NPCs had an aim error get the default, and lose the spark break chance.
  if (saved && typeof saved === 'object' && (saved as Settings).ai && typeof (saved as Settings).ai === 'object') {
    const ai = { ...DEFAULT_STYLE, ...(saved as Settings).ai } as NpcStyle & { sparkBreak?: number };
    delete ai.sparkBreak;
    (saved as Settings).ai = ai;
  }
  let settings: Settings = structuredClone(validSettings(saved) ? saved : DEFAULTS);

  let mode = store.get<Mode>('mode', 'Fight');
  if (!MODES.some((m) => m.value === mode)) mode = 'Fight';
  /** The mode the match on screen was started in. */
  let startedMode: Mode = mode;
  const creating = () => !!match && startedMode === 'Create';
  const aiming = () => !!match && startedMode === 'Aim trainer';
  let aim: AimTrainer | null = null;
  let baron: BaronSurvival | null = null;
  const savedBaron = store.get<unknown>('baron', BARON_DEFAULTS);
  const baronSettings = { ...(validBaronSettings(savedBaron) ? savedBaron : BARON_DEFAULTS) };
  const baronHistory = () => `rumble:baron:v3:${JSON.stringify(baronSettings)}`;
  const baroning = () => !!match && startedMode === 'Baron';
  type AimSelection = AimDifficulty | 'Final row' | 'Low';
  const aimChoices: AimSelection[] = [...AIM_DIFFICULTIES, 'Final row', 'Low'];
  let aimDifficulty = store.get<AimSelection>('aimDifficulty', 'Mixed');
  if (!aimChoices.includes(aimDifficulty)) aimDifficulty = 'Mixed';
  const finalRowSelected = () => mode === 'Aim trainer' && aimDifficulty === 'Final row';
  let finalRow: Awaited<ReturnType<typeof createGapPractice>> | null = null;
  let lowDifficulty = store.get<AimDifficulty>('aimLowDifficulty', 'Mixed');
  if (!AIM_DIFFICULTIES.includes(lowDifficulty)) lowDifficulty = 'Mixed';
  const shotDifficulty = (): AimDifficulty => aimDifficulty === 'Low' ? lowDifficulty : aimDifficulty === 'Final row' ? 'Mixed' : aimDifficulty;
  /** Each difficulty keeps its own scores. Mixed keeps the trainer's original history. */
  const aimHistory = () => {
    const key = AIM_HISTORY;
    return aimDifficulty === 'Mixed' ? key : aimDifficulty === 'Low' ? `${key}:Low:${lowDifficulty}` : `${key}:${aimDifficulty}`;
  };
  const create = loadCreateSettings(store.get<unknown>('create', CREATE_DEFAULTS));
  const saveCreate = () => store.set('create', create);
  let match: Match | null = null;
  let running = false;
  let finished = false;
  let showResults = false;
  let startedAt = 0;
  let messages: Message[] = [];
  let showColours = store.get<boolean>('showColours', false);
  let showLanding = store.get<boolean>('showLanding', false);
  let showBruiseChance = store.get<boolean>('showBruiseChance', false);
  /** Aim trainer: each target's bounces and window of working angles. */
  let aimHints = store.get<boolean>('aimHints', true);
  /** Aim trainer: shades the angles that connect with target 1, as the mouse positions that aim along them. */
  let aimMouseArea = store.get<boolean>('aimMouseArea', false);
  let aimReplayMisses = store.get<boolean>('aimReplayMisses', false) === true;
  const listOffsets: [number, number] = [0, 0];
  /** Aim keys held, repeating 20 times a second after 300ms. */
  const held = { left: 0, right: 0, leftNext: 0, rightNext: 0, fine: false };
  /** Presses originating on the board. In fights a held press carries into the next turn. */
  const firing = new Map<number, number>();
  /** Fire keys held, so a key's repeat doesn't press again. */
  const keysDown = new Set<number>();
  let lastMouse: [number, number] = [-1, -1];

  const settingsKey = () => `rumble:${JSON.stringify([settings.enemyRoster, settings.allyRoster, settings.ai, settings.rules,
    settings.oneFisted, settings.werewolf, settings.rumless, settings.damageLevel, settings.startRows, settings.bludgeon])}`;
  const record = store.get<Record<string, { wins: number; losses: number; best: number }>>('record', {});

  const seedMode = seedControls(panel, store, () => running || !!replays?.isPlaying);

  let simulationVersion = 6;

  function start(seed?: number, as: Mode = mode, announce = true, baronVersion: 1 | 2 | 3 = 3, legacyAim = false, lowDamage = LOW_DAMAGE_LEVEL): void {
    if (as === 'Aim trainer' && aimDifficulty === 'Final row') return;
    rumbleAudio.sync(null);
    paintedGloves.clear();
    pause.resume();
    const s = seed ?? seedMode.next(); seedMode.remember(s);
    startedMode = as;
    // Freeplay starts its replay once it knows the board it starts on (startCreate).
    // Aim practice statistics and attempts stay in memory for the current session.
    if (seed === undefined && as !== 'Create' && as !== 'Aim trainer') replays.begin({ ...structuredClone(settings), ...(as === 'Baron' ? { baron: { ...baronSettings }, baronVersion: 3 } : {}) }, { seed: s });
    const now = ticks();
    messages = [];
    listOffsets[0] = listOffsets[1] = 0;
    held.left = held.right = 0;
    held.fine = false;
    firing.clear();
    keysDown.clear();
    lastMouse = [-1, -1];
    const fightSettings = as === 'Aim trainer'
      ? { ...structuredClone(settings), enemyRoster: [], allyRoster: [], startRows: 0, oneFisted: false, werewolf: false, rumless: false, damageLevel: aimDifficulty === 'Low' ? legacyAim ? 100 : lowDamage : 0 }
      : as === 'Create' ? { ...structuredClone(settings), enemyRoster: [], allyRoster: [], startRows: 0 } : structuredClone(settings);
    const matchEvents = {
      sound: (name: string, fighter: number) => {
        if (fighter !== 0) return;
        play(name);
      },
      message: (text: string, fighter: number) => {
        if (fighter === 0) messages.push({ text, start: ticks(), ms: text.includes('knocked') ? 3000 : text.startsWith('Ye') ? Infinity : MESSAGE_MS });
      },
    };
    baron = as === 'Baron' ? new BaronSurvival(fightSettings, baronSettings, s, now, matchEvents, baronVersion) : null;
    match = baron?.match ?? new Match(fightSettings, s, now, matchEvents);
    running = true;
    finished = false;
    showResults = false;
    startedAt = now;
    aim = as === 'Aim trainer' ? new AimTrainer(match.player, s, now, play, shotDifficulty(), aimDifficulty === 'Low', legacyAim, !legacyAim && aimReplayMisses) : null;
    if (as === 'Create') startCreate(s);
    if (announce) play('game_start');
  }

  function outcome(): string {
    if (!match) return '';
    if (aiming()) return aim?.result ?? 'Stopped';
    if (baroning()) return baron?.result ?? 'Stopped';
    if (!settings.enemyRoster.length) return 'Knocked out';
    if (match.result === 'won') return 'Victory';
    if (match.result === 'lost') return 'Defeat';
    return 'Stopped';
  }

  const damageSent = (f: Fighter) => f.stats.punchSquares + f.stats.sprinkleSent;

  function stop(): void {
    if (!match || !running) return;
    rumbleAudio.sync(null);
    const now = ticks();
    if (baroning() && baron) {
      baron.finish('Stopped', now);
      const tape = replays.finish(baron.result!);
      if (baron.result !== 'Stopped' && !replays.isPlaying && store.scoresEnabled) {
        store.addHistory(baronHistory(), {
          score: Math.round(baron.endedAt! - startedAt), result: baron.result!, damage: baron.damage,
          ms: Math.round(baron.endedAt! - startedAt), shots: match.player.stats.shots,
          ...(tape ? { replayAt: tape.at, replayId: tape.runId ?? '' } : {}),
        });
      }
      running = false;
      finished = showResults = true;
      return;
    }
    if (aiming() && aim) {
      aim.finish('Stopped', now);
      replays.finish(aim.result!);
      match.endedAt = aim.endedAt!;
      running = false;
      finished = showResults = true;
      play('game_over');
      return;
    }
    const completed = !!match.result;
    const f = match.player;
    const finishedReplay = startedMode === 'Fight' ? replays.finish(outcome()) : null;
    if (startedMode === 'Create') finishFreeplay();
    if (store.scoresEnabled && completed && !replays.isPlaying && startedMode === 'Fight') {
      store.addHistory(settingsKey(), {
        score: damageSent(f),
        result: outcome(),
        won: match.result === 'won' ? 1 : 0,
        ms: Math.round((match.endedAt || now) - startedAt),
        received: f.stats.received,
        largestReceived: f.stats.largestReceived,
        shots: f.stats.shots,
        punches: f.stats.punches,
        bestChain: f.stats.bestChain,
        ...(finishedReplay ? { replayAt: finishedReplay.at, replayId: finishedReplay.runId ?? '' } : {}),
      });
      const r = record[settingsKey()] ?? { wins: 0, losses: 0, best: 0 };
      if (settings.enemyRoster.length) {
        if (match.result === 'won') r.wins++;
        else r.losses++;
      }
      r.best = Math.max(r.best, damageSent(f));
      record[settingsKey()] = r;
      store.set('record', record);
    }
    if (!match.result) match.endedAt = now;
    running = false;
    finished = true;
  }

  // ---- Freeplay mode ----

  const createRng = new Random();
  let undo: BoardSnapshot[] = [];
  /** A board to carry into the next Freeplay start (the werewolf swap restarts with the same board). */
  let carry: BoardSnapshot | null = null;
  /** A Freeplay replay recorded before Freeplay started on a fight's starting board. */
  let legacyStart = false;
  let spec: PunchSpec = roll();
  /** The palette's colour: while one is picked, the left button paints it and the right erases. */
  let palette: number | null = null;
  /** A paint key held down paints the cell under the mouse: a colour, or -1 to erase. */
  let paintKey: number | null = null;
  let chargePaint = false;
  input.allowControlKey = (pressed) => running && creating() && !viewer.on && !replays.isPlaying &&
    (PAINT_NAMES.some((_, i) => key(pressed, `paint${i + 1}`)) || key(pressed, 'erase'));
  /** The mouse button painting a stroke (1 paints, 3 erases), and the last cell it painted. */
  let stroke = 0;
  let lastPainted = -1;
  /** The board before a stroke, saved for undo once the stroke changes something. */
  let strokeStart: BoardSnapshot | null = null;
  let createMessage = '';
  let punches = 0;
  let destroyed = 0;

  const createBoard = (): Board | null => (creating() ? match!.player.board : null);

  function choices(): PunchChoices {
    return {
      bludgeon: create.bludgeon < 0 ? null : create.bludgeon,
      colours: create.randomColours ? null : create.colours,
      size: create.sizeMode === 'clear' ? { length: 1, width: 1 } : create.randomSize ? null : { length: create.length, width: create.width },
      side: create.side,
      bruises: create.bruises,
    };
  }

  function roll(): PunchSpec {
    let punch = rollPunch(createRng, choices());
    if (create.sizeMode === 'clear') {
      const sent = punchFromClear(create.clearGroups, create.clearExtraBalls, create.clearDropOff, create.clearMinutes);
      punch = { ...punch, length: sent.height, width: sent.width, sprinkle: sent.count };
    }
    if (create.bruisePercent >= 0) {
      const damage = match?.player.board.damage ?? Math.floor(settings.damageLevel * 5 * (H - 1) / 600);
      const area = Math.min(punch.length, H - 1 - damage) * punch.width;
      punch = { ...punch, bruises: Math.round(area * Math.max(0, Math.min(100, create.bruisePercent)) / 100), allowExcessBruises: true };
    }
    return punch;
  }

  /** Re-rolls after a choice changes, so the preview always shows what lands next. */
  function rechoose(): void {
    recordRules(true);
  }

  const createGlove = () => new SimGlove(spec.bludgeon, spec.colours, settings.werewolf);

  /** The board can be changed: between shots, with nothing landing on it (and, in a replay, as recorded). */
  function settled(): boolean {
    if (!running || !creating() || pause.paused) return false;
    const f = match!.player;
    return f.phase === 'control' && !f.punch && !f.sprinkle && !f.flight;
  }
  /** The player can change the board: settled, and not watching a replay. */
  const editable = () => settled() && !replays?.isPlaying;

  function startCreate(seed: number): void {
    chargedMessage = '';
    // The board's own random numbers come from the start's seed, so a replay deals the same boards.
    createRng.seed(seed);
    const f = match!.player;
    f.sandbox.endless = true;
    if (simulationVersion >= 6) f.sandbox.dropFloating = true;
    f.sandbox.shotTimer = create.shotTimer;
    f.sandbox.drops = create.drops;
    const carried = carry ? structuredClone(carry) : null;
    if (carry) restoreBoard(f.board, carry);
    else {
      // Freeplay starts on a fight's starting board. Replays recorded before that start on a board
      // dealt from the rows and density.
      if (legacyStart) dealInto(f.board, createRng, create.rows, create.density, settings.werewolf);
      else dealInto(f.board, createRng, settings.startRows, 100, settings.werewolf);
      undo = [];
      punches = destroyed = 0;
      createMessage = legacyStart ? `Dealt ${ballCount(f.board)} balls.` : 'A fight’s starting board.';
    }
    replays.begin({ ...structuredClone(settings), freeplay: structuredClone(create) },
      carried ? { seed, board: carried, undo: structuredClone(undo), punches, destroyed } : { seed, start: 'fight' });
    carry = null;
    legacyStart = false;
    palette = paintKey = null;
    chargePaint = false;
    stroke = 0;
    strokeStart = null;
    spec = roll();
  }

  function remember(): void {
    const b = createBoard();
    if (!b) return;
    undo.push(snapshotBoard(b));
    if (undo.length > UNDO_LIMIT) undo.shift();
  }

  /** After any edit: charged balls are the board's sparks, and the shot timer starts over. */
  function edited(): void {
    chargedMessage = '';
    const b = createBoard()!;
    resetSparks(b);
    match!.player.edited(ticks());
  }

  function deal(): void {
    if (!settled()) return;
    remember();
    const b = createBoard()!;
    dealInto(b, createRng, create.rows, create.density, settings.werewolf);
    edited();
    createMessage = `Dealt ${ballCount(b)} balls.`;
  }

  const chargedDepth = () => {
    const available = MAX_ROWS - (match?.player.board.damage ?? Math.floor(settings.damageLevel * 5 * (H - 1) / 600));
    const normal = Math.max(1, Math.min(available - 1, create.normalRows));
    return { available, normal, charged: Math.max(1, Math.min(available - normal, create.chargedRows)) };
  };
  let chargedMessage = '';
  function generateCharged(spread = true): void {
    if (!settled()) return;
    const f = match!.player, before = snapshotBoard(f.board);
    const opening = generateChargedBoard(f.board, createRng, chargedDepth().normal, chargedDepth().charged,
      create.chargedDensity, settings.werewolf, f.hand, create.averageGroupSize, create.generatedDropOff, spread);
    if (!opening) {
      chargedMessage = 'Could not fit a playable state. Reduce rows, density or drop-off.';
      return;
    }
    undo.push(before);
    if (undo.length > UNDO_LIMIT) undo.shift();
    palette = paintKey = null;
    stroke = 0; strokeStart = null;
    f.hand[opening.fist] = ball(opening.colour);
    f.aim(opening.fist, opening.dir);
    f.edited(ticks());
    const hand = f.fists === 1 ? 'The hand' : opening.fist === 0 ? 'Left hand' : 'Right hand';
    chargedMessage = `${hand} (${COLOUR_NAMES[opening.colour]}) can trigger ${opening.groups} charged ${opening.groups === 1 ? 'group' : 'groups'} (average ${opening.averageGroupSize.toFixed(1)} balls), dropping ${opening.dropOff} balls.`;
  }

  /** A new fight's starting board, of the Starting rows. */
  function generate(): void {
    if (!settled()) return;
    remember();
    const b = createBoard()!;
    dealInto(b, createRng, settings.startRows, 100, settings.werewolf);
    edited();
    createMessage = 'A fight’s starting board.';
  }

  /** Plays on a board from a copied code. */
  function load(text: string): void {
    if (!settled()) return;
    const code = readBoardCode(text);
    if (!code) return;
    remember();
    const fitted = applyBoardCode(createBoard()!, code, settings.werewolf);
    edited();
    createMessage = fitted ? 'Board pasted.' : 'Board pasted. Rows past the bottom were left out.';
  }

  function clearBoard(): void {
    if (!settled()) return;
    remember();
    dealInto(createBoard()!, createRng, 0, 0, settings.werewolf);
    edited();
    createMessage = 'Board cleared.';
  }

  function undoLast(): void {
    if (!settled()) return;
    const last = undo.pop();
    if (!last) return;
    restoreBoard(createBoard()!, last);
    edited();
    createMessage = 'Undone.';
  }

  function dropFloating(): void {
    if (!settled()) return;
    const b = createBoard()!;
    const loose = floating(b);
    if (!loose.length) {
      createMessage = 'Nothing is floating.';
      return;
    }
    remember();
    for (const p of loose) b.set(p, EMPTY);
    edited();
    createMessage = `Dropped ${loose.length} floating ball${loose.length === 1 ? '' : 's'}.`;
  }

  /** The board drops a row now, as on every eighth shot. */
  function dropRow(): void {
    if (!settled()) return;
    const before = snapshotBoard(match!.player.board);
    if (!match!.player.dropNow(ticks())) return;
    chargedMessage = '';
    undo.push(before);
    if (undo.length > UNDO_LIMIT) undo.shift();
    createMessage = 'The board dropped a row.';
    if (match!.player.board.isDead()) createMessage += ' In a fight that would knock ye out.';
  }

  /** Werewolf rumbling changes the fists' balls too, so Freeplay starts again on the same board, its oranges swapped. */
  function setWerewolf(on: boolean): void {
    settings.werewolf = on;
    save();
    if (!running || !creating()) return;
    const snapshot = snapshotBoard(match!.player.board);
    convertSnapshot(snapshot, on);
    for (const u of undo) convertSnapshot(u, on);
    if (strokeStart) convertSnapshot(strokeStart, on);
    carry = snapshot;
    start(undefined, 'Create', false);
  }

  function land(): void {
    if (!settled()) {
      if (running && creating()) createMessage = 'Wait for the board to settle before punching.';
      return;
    }
    const f = match!.player;
    const before = snapshotBoard(f.board);
    const punch = f.strikeNow(shaftOf(spec), createGlove(), ticks(), spec.allowExcessBruises);
    if (!punch) return;
    chargedMessage = '';
    undo.push(before);
    if (undo.length > UNDO_LIMIT) undo.shift();
    const lost = punch.result.columns.reduce((n, c) => n + c.destroyed.length, 0);
    punches++;
    destroyed += lost;
    createMessage = `${describe(spec)} landed${lost ? `, destroying ${lost} ball${lost === 1 ? '' : 's'}` : ''}.`;
    if (f.board.isDead()) createMessage += ' In a fight that would knock ye out.';
    spec = roll();
  }

  /** Freeplay's settings that change what happens on the board (not how it's shown). */
  const CREATE_RULES = ['rows', 'density', 'normalRows', 'chargedRows', 'chargedDensity', 'averageGroupSize', 'generatedDropOff', 'sizeMode', 'clearMinutes', 'clearGroups', 'clearDropOff', 'clearExtraBalls', 'bludgeon', 'colours', 'randomColours', 'length', 'width', 'randomSize', 'side', 'bruises', 'bruisePercent', 'shotTimer', 'drops'] as const;

  /**
   * A Freeplay change made from the panel. While a Freeplay board is being played it's recorded,
   * so a replay makes it at the same moment; `apply` makes it, live or in a replay.
   */
  function freeplay(command: string): void {
    // A replay makes its own changes; the panel's wait until it's over.
    if (replays?.isPlaying) return;
    if (running && creating()) replays.command(command);
    applyFreeplay(command);
  }
  function applyFreeplay(command: string): void {
    const [name, value = ''] = command.split(/:(.*)/s);
    if (name === 'fp-rules' || name === 'fp-rechoose') {
      let rules: unknown;
      try { rules = JSON.parse(value); } catch { return; }
      if (!rules || typeof rules !== 'object') return;
      for (const k of CREATE_RULES) {
        const v = (rules as Record<string, unknown>)[k];
        if (typeof v === typeof create[k]) (create as unknown as Record<string, unknown>)[k] = v;
      }
      saveCreate();
      if (creating()) Object.assign(match!.player.sandbox, { shotTimer: create.shotTimer, drops: create.drops });
      if (name === 'fp-rechoose') spec = roll();
    } else if (name === 'fp-palette') palette = value === '' ? null : Number(value);
    else if (name === 'fp-viewer') viewer.on = value === '1';
    else if (name === 'fp-deal') deal();
    else if (name === 'fp-generate') generate();
    // Older recordings retain the original growth order. New boards spread gaps across the full height.
    else if (name === 'fp-charged') generateCharged(value === 'spread');
    else if (name === 'fp-droprow') dropRow();
    else if (name === 'fp-load') load(value);
    else if (name === 'fp-clear') clearBoard();
    else if (name === 'fp-drop') dropFloating();
    else if (name === 'fp-undo') undoLast();
    else if (name === 'fp-punch') land();
    else if (name === 'fp-roll') spec = roll();
  }
  /** Records Freeplay's board and punch rules after a change; a punch rule rolls the next punch again. */
  function recordRules(reroll = false): void {
    const rules = Object.fromEntries(CREATE_RULES.map((k) => [k, create[k]]));
    freeplay(`${reroll ? 'fp-rechoose' : 'fp-rules'}:${JSON.stringify(rules)}`);
  }
  /** Ends a Freeplay replay; one where nothing was played keeps none. */
  function finishFreeplay(): void {
    if (replays.isPlaying) return;
    if (!replays.hasInput()) { replays.cancel(); return; }
    replays.finish(`Freeplay · ${punches} punch${punches === 1 ? '' : 'es'} · ${match?.player.stats.shots ?? 0} shots`);
  }

  function describe(p: PunchSpec): string {
    if (!p.length) return `${p.sprinkle ?? 0} sprinkle balls from ${gloveName(p.bludgeon)}`;
    return `${p.length}x${p.width} ${gloveName(p.bludgeon)} from the ${p.side === 1 ? 'left' : 'right'}`;
  }

  interface Preview {
    key: string;
    board: Board;
    /** Cells holding the punch's own balls once it has landed. */
    landed: Set<number>;
    destroyed: number;
  }
  let previewCache: Preview | null = null;

  /**
   * The next punch landed on a copy of the board. The random numbers it uses (where bruises go)
   * are put back afterwards, so the real punch lands exactly as previewed.
   */
  function preview(b: Board): Preview {
    const k = `${b.cells.join(',')}|${b.topLarge}|${JSON.stringify(spec)}|${settings.werewolf}`;
    if (previewCache?.key === k) return previewCache;
    const state = b.alt.snapshot();
    const copy = b.clone();
    const result = copy.punch(shaftOf(spec), createGlove(), spec.allowExcessBruises);
    const sprinkle = copy.sprinkle(shaftOf(spec), createGlove());
    b.alt.restore(state);
    const landed = new Set<number>(sprinkle.map(p => cellKey(p.cell)));
    for (const column of result.columns) {
      for (const move of column.moves) if (move.from < 0) landed.add(cellKey(column.cells[move.to]));
    }
    previewCache = { key: k, board: copy, landed, destroyed: result.columns.reduce((n, c) => n + c.destroyed.length, 0) };
    return previewCache;
  }

  // The bludgeon viewer: werewolf punches by bludgeon (1), punch type (2) and furball slot (3), on an empty board.
  const viewer = { on: false, bludgeon: 0, kind: 0, slot: 0 };
  let viewerCache: { key: string; board: Board } | null = null;
  /** Where the bruises go: a new seed each time the furball colour slot changes, or on a reshuffle. */
  let viewerSeed = 1;
  // The viewer only shows punches, so its bruises don't draw on the board's random numbers.
  const viewerRng = new Random();
  const reshuffle = () => { viewerSeed = viewerRng.integer(1, 2 ** 31 - 1); };
  const viewerType = () => ORDERED_BLUDGEONS[viewer.bludgeon];
  const wrap = (value: number, n: number) => ((value % n) + n) % n;
  const viewing = () => viewer.on && creating();

  function viewerShown(): Board {
    const k = `${viewer.bludgeon}|${viewer.kind}|${viewer.slot}|${viewerSeed}`;
    if (viewerCache?.key !== k) viewerCache = { key: k, board: viewerBoard(viewerType(), viewer.kind, viewer.slot, viewerSeed) };
    return viewerCache.board;
  }

  /** Changing the bludgeon starts its punch type and furball slot over. */
  function stepBludgeon(by: number): void {
    viewer.bludgeon = wrap(viewer.bludgeon + by, ORDERED_BLUDGEONS.length);
    viewer.kind = 0;
    viewer.slot = 0;
  }
  const stepKind = (by: number) => { viewer.kind = wrap(viewer.kind + by, VIEWER_KINDS.length); };
  /** A new colour slot also moves the bruises. */
  function stepSlot(by: number): void {
    viewer.slot = wrap(viewer.slot + by, furballSlots(viewerType()));
    reshuffle();
  }

  function viewerLines(): string[] {
    const type = viewerType();
    const kind = VIEWER_KINDS[viewer.kind];
    const slots = furballSlots(type);
    return [
      `Bludgeon: ${gloveName(type)} (${viewer.bludgeon + 1}/${ORDERED_BLUDGEONS.length})`,
      `Punch: ${kind.label}${kind.bruised ? ` (${viewerBruises(kind.length, kind.width)} bruises)` : ''} (${viewer.kind + 1}/${VIEWER_KINDS.length})`,
      slots > 1
        ? `Furball in colour slot ${viewer.slot + 1} (${viewer.slot + 1}/${slots}), colours ${furballColours(type, viewer.slot)}`
        : 'Fixed colours (1/1)',
    ];
  }

  function hoveredCell(): Point | null {
    const b = createBoard();
    if (!b) return null;
    const [mx, my] = input.mouse;
    if (!onBoard(mx, my)) return null;
    const cell = b.cellAt(mx - BOARD_X, my - BOARD_Y);
    return b.valid(cell) ? cell : null;
  }

  /** Changes the ball under the mouse; a stroke's changes undo together. */
  function editCell(change: (piece: number) => number, inStroke = false): void {
    const cell = hoveredCell();
    if (!cell || !settled()) return;
    const b = createBoard()!;
    const before = b.get(cell);
    const after = change(before);
    if (after === before) return;
    if (!inStroke) remember();
    else if (strokeStart) {
      undo.push(strokeStart);
      if (undo.length > UNDO_LIMIT) undo.shift();
      strokeStart = null;
    }
    b.set(cell, after);
    edited();
  }

  const paintPiece = (colour: number) => {
    const piece = colour < 0 ? EMPTY : werewolfPiece(ball(colour), settings.werewolf);
    return chargePaint ? charged(piece) : piece;
  };

  /** Paints the cell under the mouse once per cell as a stroke or a held key moves over it. */
  function paintAtMouse(colour: number, inStroke: boolean): void {
    const cell = hoveredCell();
    if (!cell) return;
    const k = cellKey(cell);
    if (k === lastPainted) return;
    lastPainted = k;
    editCell(() => paintPiece(colour), inStroke);
  }

  function cycleBruise(piece: number): number {
    if (!isBall(piece)) return piece;
    if (isDark(piece)) return light(piece);
    if (isLight(piece)) return plain(piece);
    return dark(piece);
  }

  /** The wheel turns the ball under the mouse to the next colour, as Distilling's does its pieces. */
  function cycleColour(piece: number, step: number): number {
    if (!isBall(piece)) return piece;
    const colour = colourOf(piece) === FURBALL ? ORANGE : colourOf(piece);
    return werewolfPiece(recolour(piece, (colour + step + 5) % 5), settings.werewolf);
  }

  /** Freeplay mode's keys and painting: true if it used the event. */
  function createInput(event: InputEvent): boolean {
    if (!creating()) return false;
    if (viewer.on) {
      if (event.type === 'keydown') {
        const k = event.key;
        if (fixedKeyMatches(k, 'viewerLeft', 'arrowleft') || fixedKeyMatches(k, 'viewerRight', 'arrowright')) stepBludgeon(fixedKeyMatches(k, 'viewerLeft', 'arrowleft') ? -1 : 1);
        else if (fixedKeyMatches(k, 'viewerUp', 'arrowup') || fixedKeyMatches(k, 'viewerDown', 'arrowdown')) stepKind(fixedKeyMatches(k, 'viewerUp', 'arrowup') ? -1 : 1);
        else if (fixedKeyMatches(k, 'viewerPrev', 'a') || fixedKeyMatches(k, 'viewerNext', 's')) stepSlot(fixedKeyMatches(k, 'viewerPrev', 'a') ? -1 : 1);
        else if (fixedKeyMatches(k, 'viewerShuffle', 'r')) reshuffle();
      }
      // The viewer covers the board, so nothing reaches the game while it's open.
      return event.type === 'keydown' || event.type === 'keyup' || event.type === 'mousedown' || event.type === 'mouseup';
    }
    if ((event.type === 'keydown' || event.type === 'keyup') && fixedKeyMatches(event.key, 'chargePaint', 'control')) {
      chargePaint = event.type === 'keydown';
      lastPainted = -1;
      return true;
    }
    if (event.type === 'keydown') {
      const paint = PAINT_NAMES.findIndex((_, i) => key(event.key, `paint${i + 1}`));
      if (paint >= 0 || key(event.key, 'erase')) {
        paintKey = paint >= 0 ? paint : -1;
        lastPainted = -1;
        paintAtMouse(paintKey, false);
      } else if (key(event.key, 'charge')) editCell((p) => (isBall(p) ? (isCharged(p) ? plain(p) : charged(plain(p))) : p));
      else if (key(event.key, 'bruise')) editCell(cycleBruise);
      else if (key(event.key, 'punch')) land();
      else if (key(event.key, 'roll')) spec = roll();
      else if (key(event.key, 'deal')) deal();
      else if (key(event.key, 'undo')) undoLast();
      else if (key(event.key, 'drop')) dropRow();
      else if (key(event.key, 'preview')) { create.previewOnBoard = !create.previewOnBoard; saveCreate(); }
      else return false;
      return true;
    }
    if (event.type === 'keyup') {
      const paint = PAINT_NAMES.findIndex((_, i) => key(event.key, `paint${i + 1}`));
      if (paint >= 0 || key(event.key, 'erase')) {
        paintKey = null;
        return true;
      }
      return false;
    }
    if (event.type !== 'mousedown' && event.type !== 'mouseup') return false;
    const [mx, my] = event.pos;
    if (event.type === 'mousedown' && (event.button === 4 || event.button === 5) && onBoard(mx, my)) {
      editCell((p) => cycleColour(p, event.button === 4 ? 1 : -1));
      return true;
    }
    if (palette === null) return false;
    if (event.type === 'mousedown' && (event.button === 1 || event.button === 3) && onBoard(mx, my)) {
      const b = createBoard()!;
      strokeStart = snapshotBoard(b);
      stroke = event.button;
      lastPainted = -1;
      paintAtMouse(stroke === 3 ? -1 : palette, true);
      return true;
    }
    if (event.type === 'mouseup' && event.button === stroke) {
      stroke = 0;
      strokeStart = null;
      return true;
    }
    return event.type === 'mousedown' || event.type === 'mouseup';
  }

  /** Strokes and held keys keep painting as the mouse moves. */
  function createPaint(): void {
    if (!creating() || viewer.on) return;
    if (stroke && palette !== null) paintAtMouse(stroke === 3 ? -1 : palette, true);
    else if (paintKey !== null) paintAtMouse(paintKey, false);
  }

  // ---- Input ----

  const listX = (side: 0 | 1) => (side === 0 ? LEFT_X : RIGHT_X);

  function scrollList(event: InputEvent): boolean {
    if (!match || event.type !== 'mousedown') return false;
    const [x, y] = event.pos;
    const side = x >= LEFT_X && x < LEFT_X + LIST_W ? 0 : x >= RIGHT_X && x < RIGHT_X + LIST_W ? 1 : -1;
    if (side < 0) return false;
    const at = side as 0 | 1;
    if (match.rows[at].length <= VISIBLE_ROWS) return false;
    let delta = 0;
    if (y >= ROWS_Y && (event.button === 4 || event.button === 5)) delta = event.button === 4 ? -1 : 1;
    else if (event.button === 1 && y >= SCROLL_Y && y < SCROLL_Y + 14) {
      const localX = x - listX(at) - 10;
      if (localX >= 0 && localX < 34) delta = -1;
      else if (localX >= 35 && localX < 69) delta = 1;
    }
    if (!delta) return false;
    listOffsets[at] = Math.max(0, Math.min(match.rows[at].length - VISIBLE_ROWS, listOffsets[at] + delta));
    if (pause.paused) replays.command(`list-scroll:${at}:${listOffsets[at]}`);
    return true;
  }

  const onBoard = (x: number, y: number) => x >= BOARD_X && x < BOARD_X + VIEW_W && y >= BOARD_Y && y < BOARD_Y + VIEW_H;
  /** With one fist, either button fires it. */
  const fistFor = (f: Fighter, which: number) => (f.fists === 1 ? 0 : which);

  const canPress = (f: Fighter, fist: number) => aiming() ? !!aim?.canFire(fist) : !f.out && !f.halted;
  function press(f: Fighter, fist: number, now: number): void {
    firing.set(fist, f.controlAt);
    if (!aiming()) f.press(fist, now);
  }
  function release(f: Fighter, fist: number, now: number): void {
    const [mx, my] = input.mouse;
    if (aiming()) aim!.fire(fist, now, onBoard(mx, my) ? { x: mx - BOARD_X, y: my - BOARD_Y } : null);
    else f.release(fist, now);
    if (creating() && f.flight) chargedMessage = '';
  }

  function handle(events: InputEvent[], now: number): void {
    if (!match) return;
    const f = match.player;
    for (const event of events) {
      if (scrollList(event) || !running || match.result || createInput(event)) continue;
      const retryInput = event.type === 'keydown' && (key(event.key, 'fireL') || key(event.key, 'fireR'))
        || event.type === 'mousedown' && (event.button === 1 || event.button === 3) && onBoard(...event.pos);
      if (aiming() && aim?.retrying && retryInput) {
        aim.retry(now); firing.clear(); keysDown.clear();
        continue;
      }
      if (event.type === 'keydown') {
        if (key(event.key, 'left')) { f.rotate(held.fine ? FINE_STEP : ROTATE_STEP); held.left = now; held.leftNext = now + 300; }
        else if (key(event.key, 'right')) { f.rotate(-(held.fine ? FINE_STEP : ROTATE_STEP)); held.right = now; held.rightNext = now + 300; }
        else if (key(event.key, 'fine')) held.fine = true;
        else if (key(event.key, 'fireL') || key(event.key, 'fireR')) {
          const fist = fistFor(f, key(event.key, 'fireL') ? 0 : 1);
          if (!keysDown.has(fist)) { keysDown.add(fist); if (canPress(f, fist)) press(f, fist, now); }
        } else if (key(event.key, 'next')) match.cycleTarget(1);
        else if (key(event.key, 'prev')) match.cycleTarget(-1);
      } else if (event.type === 'keyup') {
        if (key(event.key, 'left')) held.left = 0;
        else if (key(event.key, 'right')) held.right = 0;
        else if (key(event.key, 'fine')) held.fine = false;
        else if (key(event.key, 'fireL') || key(event.key, 'fireR')) {
          const fist = fistFor(f, key(event.key, 'fireL') ? 0 : 1);
          keysDown.delete(fist);
          if (firing.has(fist) && (!aiming() || firing.get(fist) === f.controlAt)) release(f, fist, now);
          firing.delete(fist);
        }
      } else if (event.type === 'mousedown' && (event.button === 1 || event.button === 3)) {
        const [mx, my] = event.pos;
        if (onBoard(mx, my)) {
          f.aimAt(mx - BOARD_X, my - BOARD_Y);
          const fist = fistFor(f, event.button === 1 ? 0 : 1);
          if (canPress(f, fist)) press(f, fist, now);
        } else if (event.button === 1) {
          // Clicking a pirate's status targets them: an enemy to attack, a teammate to defend.
          for (const side of [0, 1] as const) {
            if (mx < listX(side) || mx >= listX(side) + LIST_W) continue;
            const row = Math.floor((my - ROWS_Y) / ROW_H);
            const list = match.rows[side];
            if (my >= ROWS_Y && row < VISIBLE_ROWS && row + listOffsets[side] < list.length) match.setTarget(list[row + listOffsets[side]]);
          }
        }
      } else if (event.type === 'mouseup' && (event.button === 1 || event.button === 3)) {
        const fist = fistFor(f, event.button === 1 ? 0 : 1);
        const turn = firing.get(fist);
        firing.delete(fist);
        if (turn !== undefined && (!aiming() || turn === f.controlAt)) {
          const [mx, my] = event.pos;
          if (onBoard(mx, my)) f.aimAt(mx - BOARD_X, my - BOARD_Y);
          release(f, fist, now);
        }
      }
    }
    if (!running || match.result) return;
    createPaint();
    // The mouse aims both fists whenever it moves over the board.
    const [mx, my] = input.mouse;
    if ((mx !== lastMouse[0] || my !== lastMouse[1]) && onBoard(mx, my)) f.aimAt(mx - BOARD_X, my - BOARD_Y);
    lastMouse = [mx, my];
    for (const side of ['left', 'right'] as const) {
      const next = side === 'left' ? 'leftNext' : 'rightNext';
      while (held[side] && now >= held[next]) {
        const step = held.fine ? FINE_STEP : ROTATE_STEP;
        f.rotate(side === 'left' ? step : -step);
        held[next] += 50;
      }
    }
  }

  // ---- Drawing ----

  function drawAimTargets(): void {
    const targets = aim!.preview ? [aim!.current, aim!.preview] : [aim!.current];
    for (const [i, target] of targets.entries()) {
      ctx.save();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = i === 0 ? 2 : 1;
      if (i === 1) ctx.setLineDash([3, 3]);
      for (const p of target.cells) {
        const at = match!.player.board.pixel(p);
        ctx.beginPath();
        ctx.arc(at.x + 15, at.y + 15, 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      const at = match!.player.board.pixel(target.cells[0]);
      drawGameText(ctx, String(i + 1), at.x + 15, at.y + 6, { px: 13, family: 'dialog', bold: true, align: 'center' });
      ctx.restore();
    }
  }

  function drawAimStatus(now: number): void {
    const t = aim!;
    ctx.save();
    // Practice statistics are in the side panel; the board shows the targets.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(367, 48, 80, t.preview ? 288 : 148);
    const label = (text: string, x: number, y: number, px = 13, fill = '#fff') =>
      drawGameText(ctx, text, x, y, { px, family: 'dialog', align: 'center', fill });
    const target = (item: AimTarget, y: number, title: string) => {
      label(title, 407, y, 11);
      drawBall(ball(item.colour), 392, y + 22, now);
      label(item.fist === 0 ? 'Left hand' : 'Right hand', 407, y + 59, 11);
      label(item.difficulty, 407, y + 79, 11, '#ffffaa');
      if (!aimHints) return;
      // The easiest route: its bounces, and how wide its window of working angles is.
      const route = item.routes[0];
      label(route.bounces ? `${route.bounces} bounce${route.bounces > 1 ? 's' : ''}` : 'Direct', 407, y + 95, 10, '#ccc');
      label(`${(route.hi - route.lo + 1) / DIR_PREC}° window`, 407, y + 109, 10, '#ccc');
    };
    target(t.current, 60, '1 · NOW');
    if (t.preview) target(t.preview, 203, '2 · NEXT');
    if ((t.retrying || now - t.feedbackAt < 1200) && (!t.result || t.landing)) {
      drawGameText(ctx, t.feedback, BOARD_X + VIEW_W / 2, BOARD_Y + 380, { px: 18, align: 'center' });
    }
    ctx.restore();
  }

  /** A ball's art and frame: balls 0 plain, 2 dark bruise, 3 light, 4 arriving; charged sparkle every 125ms. */
  function drawBall(piece: number, x: number, y: number, now: number, alpha = 1): void {
    if (piece === EMPTY || piece < 0) return;
    const name = COLOUR_NAMES[colourOf(piece)];
    if (!name) return;
    ctx.globalAlpha = alpha;
    if (isCharged(piece)) {
      drawImage(ctx, img(`charged_${name}`), (Math.floor(now / 125) % 4) * BALL, 0, BALL, BALL, Math.round(x), Math.round(y), BALL, BALL);
      drawImage(ctx, img('aura_white'), (Math.floor(now / 100) % 10) * 40, 0, 40, 40, Math.round(x) - 5, Math.round(y) - 5, 40, 40);
    } else {
      const frame = isDark(piece) ? 2 : isLight(piece) ? 3 : isArriving(piece) ? 4 : 0;
      drawImage(ctx, img(`balls-${name}`), frame * BALL, 0, BALL, BALL, Math.round(x), Math.round(y), BALL, BALL);
    }
    ctx.globalAlpha = 1;
  }

  function tile(image: HTMLImageElement, sx: number, sw: number, sh: number, x: number, y: number, w: number, h: number): void {
    for (let ty = y; ty < y + h; ty += sh) {
      for (let tx = x; tx < x + w; tx += sw) {
        const cw = Math.min(sw, x + w - tx);
        const ch = Math.min(sh, y + h - ty);
        drawImage(ctx, image, sx, 0, cw, ch, tx, ty, cw, ch);
      }
    }
  }

  let mouseAreaFor: AimTarget | null = null;
  let mouseAreaImage: HTMLCanvasElement | null = null;

  /**
   * Shades every board pixel where the mouse aims the target's fist at an angle that connects, with
   * a ring round each region, coloured by its route's bounces. Worked out once per target.
   */
  function drawMouseArea(target: AimTarget, b: Board): void {
    if (mouseAreaFor !== target || !mouseAreaImage) {
      const route = new Map<number, number>();
      for (const r of target.routes) for (let dir = r.lo; dir <= r.hi; dir++) route.set(dir, Math.min(2, r.bounces));
      mouseAreaImage = workingAngleImage(b, target.fist, route, mouseAreaImage ?? undefined);
      mouseAreaFor = target;
    }
    drawImage(ctx, mouseAreaImage, 0, 0);
  }

  /** Landing spots, worked out again only when the aim or board changes. */
  let landingKey = '';
  let landing: Array<Point | null> = [];

  function drawBoard(f: Fighter, now: number): void {
    const b = f.board;
    ctx.save();
    ctx.translate(BOARD_X, BOARD_Y);
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, VIEW_H);
    ctx.clip();
    // Damage rows: stone, with the skull ledge on the last.
    if (b.damage > 0) {
      const damage = img('damage');
      if (b.damage > 1) tile(damage, 0, 88, 23, 1, 1, VIEW_W - 2, (b.damage - 1) * STEP_Y);
      tile(damage, 88, 88, 23, 1, (b.damage - 1) * STEP_Y + 1, VIEW_W - 2, 23);
    }
    // The board slides down a row as it drops.
    const slide = Math.round(-STEP_Y * (1 - f.dropProgress(now)));
    const shaking = (b.shots === 6 || b.shots === 7) && !f.out;
    const shakeFrame = f.shakeFrame(now);
    const hidden = new Set<number>();
    const punch = f.punch;
    if (punch) {
      for (const column of punch.result.columns) for (const cell of column.cells) hidden.add(cellKey(cell));
    }
    const sprinkle = f.sprinkle;
    if (sprinkle) for (const ball of sprinkle.balls) hidden.add(cellKey(ball.cell));
    // Freeplay mode can show the bludgeon viewer instead, or the next punch landed on the board.
    if (viewing()) {
      drawCreateBoard(viewerShown(), now);
      ctx.restore();
      return;
    }
    // New rows and punches enter from above the playable board, behind the damage ledge.
    ctx.save();
    ctx.beginPath();
    const top = b.damage > 0 ? b.damage * STEP_Y + 1 : 0;
    ctx.rect(0, top, VIEW_W, VIEW_H - top);
    ctx.clip();
    const view = creating() && create.previewOnBoard && settled() ? preview(b) : null;
    const shown = view?.board ?? b;
    for (let y = shown.damage; y < H; y++) {
      for (let x = 0; x < shown.width(y); x++) {
        const p = { x, y };
        const piece = shown.get(p);
        if (piece === EMPTY || piece === BLOCKED || hidden.has(cellKey(p))) continue;
        const at = shown.pixel(p);
        const nudge = shaking ? SHAKE[(shakeFrame + (x + 1) * y) % SHAKE.length] : SHAKE[0];
        drawBall(piece, at.x + nudge.x, at.y + nudge.y + slide, now, view && !view.landed.has(cellKey(p)) ? 0.4 : 1);
      }
    }
    if (creating()) drawPainting();
    if (aiming() && aim && !aim.result && (aim.retrying || aimMouseArea && !aim.landing)) drawMouseArea(aim.current, b);
    if (aiming() && aim) drawAimTargets();
    if (punch) drawPunch(f, now);
    if (sprinkle) {
      for (const ball of sprinkle.balls) {
        const at = b.pixel(ball.cell);
        const from = (H + 1 + ball.depth) * STEP_Y;
        const y = Math.max(at.y, from - (now - sprinkle.start) / 0.6);
        drawBall(ball.piece, at.x, y, now);
      }
    }
    // Pops: each ball's five explosion frames at 24 a second.
    for (const pop of f.pops) {
      if (now < pop.at) {
        const at = b.pixel(pop.cell);
        drawBall(pop.piece, at.x, at.y, now);
        continue;
      }
      const frame = Math.floor((now - pop.at) * 24 / 1000);
      const name = COLOUR_NAMES[colourOf(pop.piece)];
      if (frame < 5 && name) {
        const at = b.pixel(pop.cell);
        drawImage(ctx, img(`explode_${name}`), frame * BALL, 0, BALL, BALL, at.x, at.y, BALL, BALL);
      }
    }
    for (const g of f.grapes) {
      const t = Math.max(0, now - g.start);
      drawBall(g.piece, g.x, g.y + g.distance * Math.min(1, t / g.ms), now);
    }
    if (f.flight) {
      const at = flightAt(f, now);
      drawBall(f.flight.piece, at.x - 15, at.y - 15, now);
    }
    if (aiming() && aim?.landing) {
      const landed = aim.landing;
      const at = b.pixel(landed.cell);
      drawBall(landed.piece, at.x, at.y, now);
      ctx.save();
      ctx.strokeStyle = landed.hit ? '#8bff9c' : '#ff7777';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(at.x + 15, at.y + 15, 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    if (aiming() && aim?.retrying && aim.shotMouse) drawShotMouse(ctx, aim.shotMouse);
    if (f.rumless) drawImage(ctx, img('rumless_icon'), 90, 475);
    drawFists(f, now);
    drawWarnings(f, now);
    drawShouts(f, now);
    drawPunchHits(f, now);
    if (f.out) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    drawMessages(now);
    ctx.restore();
  }

  const cellKey = (p: Point) => p.y * W + p.x;

  /** The bludgeon viewer's board: just its balls. */
  function drawCreateBoard(b: Board, now: number): void {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < b.width(y); x++) {
        const piece = b.get({ x, y });
        if (piece === EMPTY || piece === BLOCKED) continue;
        const at = b.pixel({ x, y });
        drawBall(piece, at.x, at.y, now);
      }
    }
  }

  /** While painting, a ring marks the cell under the mouse. */
  function drawPainting(): void {
    if (palette === null && paintKey === null) return;
    const cell = editable() ? hoveredCell() : null;
    if (!cell) return;
    const at = match!.player.board.pixel(cell);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(at.x + BALL / 2, at.y + BALL / 2, BALL / 2 - 1, 0, Math.PI * 2);
    ctx.stroke();
  }

  function flightAt(f: Fighter, now: number): Point {
    const fl = f.flight!;
    let prev = fl.start;
    for (let i = 1; i < fl.points.length; i++) {
      const end = fl.times[i - 1];
      if (now <= end || i === fl.points.length - 1) {
        const t = end > prev ? Math.min(1, Math.max(0, (now - prev) / (end - prev))) : 1;
        const a = fl.points[i - 1];
        const b = fl.points[i];
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      }
      prev = end;
    }
    return fl.points[fl.points.length - 1];
  }

  /**
   * A punch slides in along its diagonal, everything in a column moving together: each ball waits
   * where it is until the column reaches it, then moves with it to where it ends up.
   */
  function drawPunch(f: Fighter, now: number): void {
    const punch = f.punch!;
    const b = f.board;
    const t = (now - punch.start) / PUNCH_STEP_MS;
    punch.result.columns.forEach((column) => {
      const cells = column.cells.map((p) => b.pixel(p));
      if (!cells.length) return;
      const step = cells.length > 1 ? { x: cells[1].x - cells[0].x, y: cells[1].y - cells[0].y } : { x: punch.side === 1 ? 13 : -13, y: STEP_Y };
      const at = (i: number): Point => {
        if (i <= 0) return { x: cells[0].x + step.x * i, y: cells[0].y + step.y * i };
        const lo = Math.min(Math.floor(i), cells.length - 1);
        const hi = Math.min(lo + 1, cells.length - 1);
        const r = i - Math.floor(i);
        return { x: cells[lo].x + (cells[hi].x - cells[lo].x) * r, y: cells[lo].y + (cells[hi].y - cells[lo].y) * r };
      };
      for (const move of column.moves) {
        const pos = punchPosition(move, t);
        const p = at(pos);
        drawBall(move.piece, p.x, p.y, now);
      }
      for (const d of column.destroyed) {
        const frame = Math.floor((now - (punch.start + d.step * PUNCH_STEP_MS)) * 24 / 1000);
        const name = COLOUR_NAMES[colourOf(d.piece)];
        const p = cells[d.at];
        if (frame < 0) { drawBall(d.piece, p.x, p.y, now); continue; }
        if (frame >= 5 || !name) continue;
        drawImage(ctx, img(`explode_${name}`), frame * BALL, 0, BALL, BALL, p.x, p.y, BALL, BALL);
      }
    });
  }

  function drawPunchHits(f: Fighter, now: number): void {
    // Keep wall impacts visible even when the moving balls have already settled.
    for (const { side, row, at } of f.punchHits) {
      drawImpact(ctx, img('fist_hit'), fistHighlight, side, row, now - at);
    }
  }

  function drawFists(f: Fighter, now: number): void {
    const b = f.board;
    const control = f.phase === 'control' && !f.out;
    // Where each ball would land, if asked for.
    if (showLanding && control) {
      const k = `${f.dir.join()}:${b.cells.join()}:${b.topLarge}`;
      if (k !== landingKey) {
        landingKey = k;
        landing = b.origins.map((_, fist) => b.shoot(b.path(fist, f.dir[fist]))?.rest ?? null);
      }
      landing.forEach((p, fist) => {
        if (!p || f.hand[fist] === EMPTY || (aiming() && fist !== aim!.current.fist)) return;
        const at = b.pixel(p);
        drawBall(f.hand[fist], at.x, at.y, now, 0.5);
      });
    }
    const warningFist = f.timerWarningFist(now);
    const aimPreview = aiming() ? aim!.preview : null;
    b.origins.forEach((o, fist) => {
      const frame = f.fists === 1 ? 1 : fist;
      // The trainer keeps the fired colour until the next target is promoted. In a fight,
      // an empty fist shows its next ball instead.
      const inactive = aiming() && fist !== aim!.current.fist;
      const next = aiming() ? (aimPreview && fist === aimPreview.fist ? ball(aimPreview.colour) : dark(ball(0))) : b.peek(fist);
      const name = COLOUR_NAMES[aiming() && !inactive ? aim!.current.colour : colourOf(f.hand[fist] !== EMPTY ? f.hand[fist] : next)];
      let wobble = { x: 0, y: 0 };
      if (f.rumless) wobble = { x: Math.round(Math.sin(now / 300 * Math.PI) * 1.5), y: Math.round(Math.cos(now / 300 * Math.PI) * 1.5) };
      const previewX = o.x + (frame === 0 ? 1 : -1) * BALL - 15;
      if (!aiming() || aimPreview) {
        ctx.save();
        if (aiming() && fist !== aimPreview?.fist) ctx.filter = 'grayscale(1) brightness(0.6)';
        drawBall(next, previewX, aiming() ? VIEW_H - 40 : VIEW_H - 15, now);
        ctx.restore();
        if (aiming() && fist === aimPreview?.fist) drawGameText(ctx, '2', previewX + 15, VIEW_H - 33, { px: 12, family: 'dialog', bold: true, align: 'center' });
      }
      ctx.save();
      if (inactive) ctx.filter = 'grayscale(1) brightness(0.6)';
      if (name) drawImage(ctx, img(`longfist_${name}`), frame * 41, 0, 41, 80, o.x - 21 + wobble.x, o.y - 21 + wobble.y, 41, 80);
      const piece = f.hand[fist];
      if (piece !== EMPTY && (control || f.phase !== 'out')) {
        const at = ballInFist(o, f.dir[fist]);
        const shake = fist === warningFist ? { x: (Math.floor(now / 50) % 2), y: (Math.floor(now / 50 + 1) % 2) } : { x: 0, y: 0 };
        const shown = f.charging === fist && f.chargedHand ? charged(piece) : piece;
        drawBall(shown, at.x - 15 + shake.x, at.y - 15 + shake.y, now);
        if (f.charging === fist && !f.chargedHand) {
          const frame7 = Math.floor((now - f.chargeStart) * 15 / 1000) % 7;
          drawImage(ctx, img('charge_anim'), frame7 * 50, 0, 50, 50, at.x - 25, at.y - 25, 50, 50);
        }
        if (f.charging === fist && f.chargedHand) {
          const since = now - (f.chargeStart + CHARGE_MS);
          if (since < 200) {
            ctx.globalAlpha = Math.max(0, 1 - since * 0.005);
            drawImage(ctx, img('charge'), at.x - 23, at.y - 23);
            ctx.globalAlpha = 1;
          }
        }
      }
      if (!f.out && !inactive) {
        ctx.save();
        ctx.translate(o.x, o.y);
        ctx.rotate((90 - f.dir[fist] / DIR_PREC) * Math.PI / 180);
        const pointer = img('pointer');
        drawImage(ctx, pointer, -Math.floor(pointer.width / 2), -pointer.height);
        ctx.restore();
      }
      ctx.restore();
    });
  }

  /** Incoming strikes' bursts blink every 500ms from the left, right or bottom. */
  function drawWarnings(f: Fighter, now: number): void {
    if (!f.warnings || f.phase !== 'control') return;
    if (Math.floor((now - f.warnAt) / 500) % 2 === 1) return;
    const y = 1 + f.board.damage * STEP_Y;
    if (f.warnings & 2) drawImage(ctx, img('warning_burst_left'), 1, y);
    if (f.warnings & 4) drawImage(ctx, img('warning_burst_right'), VIEW_W - 38 - 1, y);
    if (f.warnings & 8) drawImage(ctx, img('warning_burst_bottom'), Math.floor((VIEW_W - 81) / 2), VIEW_H - 27);
  }

  /** A cosmetic number in [0, 1) that stays the same for a shout on every frame and in replays. */
  function shoutRandom(sh: Shout, salt: number): number {
    let h = (sh.start * 31 + sh.word * 7919 + sh.x * 131 + sh.y * 17 + salt * 104729) | 0;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
  }

  /**
   * Combo words in a spinning starburst: 18pt bold Dialog over a 30-point star around the text,
   * filled with a gradient and stroked 2px. It grows from half size in its first 100 ms and spins a
   * few degrees over its life, without fading.
   */
  function drawShouts(f: Fighter, now: number): void {
    for (const sh of f.shouts) {
      if (now < sh.start) continue;
      const age = now - sh.start;
      const [stroke, from, to, fill, halo] = SHOUT_RGB[sh.colour] ?? SHOUT_RGB[0];
      const word = COMBO_WORDS[sh.word];
      const style = { px: 18, family: 'dialog' as const, bold: true, fill, outline: halo, align: 'center' as const };
      const { w, h } = gameTextBox(ctx, word, style);
      const x = Math.max(40, Math.min(VIEW_W - 40, sh.x));
      const angle = (shoutRandom(sh, 1) * 360 + (shoutRandom(sh, 2) * 16 - 9) * Math.min(1, age / sh.ms)) * Math.PI / 180;
      ctx.save();
      ctx.translate(x, sh.y);
      const scale = age < 100 ? 0.5 + age / 200 : 1;
      ctx.scale(scale, scale);
      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      for (let i = 0; i < 30; i++) {
        const a = (i / 30) * Math.PI * 2;
        const grow = i % 2 ? 15 : 8;
        const px = Math.cos(a) * (w / 2 + grow), py = Math.sin(a) * (h / 2 + grow);
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath();
      const gradient = ctx.createLinearGradient(0, -h / 2 - 15, 0, h / 2 + 15);
      gradient.addColorStop(0, from);
      gradient.addColorStop(1, to);
      ctx.fillStyle = gradient;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = stroke;
      ctx.stroke();
      ctx.restore();
      drawGameText(ctx, word, 0, -h / 2, style);
      ctx.restore();
    }
  }

  /** Popups in the 30px game font, wrapped to the board, centred on it and pushed clear of each other. */
  function drawMessages(now: number): void {
    messages = messages.filter((m) => now < m.start + m.ms);
    const style = { px: 30, align: 'center' as const };
    let y: number | null = null;
    for (const m of messages) {
      const text = wrapGameText(ctx, m.text, style, VIEW_W);
      const { h } = gameTextBox(ctx, text, style);
      const { dy, alpha } = floatAt(now - m.start, m.ms);
      if (y === null) y = (VIEW_H - h) / 2;
      drawGameText(ctx, text, VIEW_W / 2, y + dy, { ...style, alpha });
      y += h;
    }
  }

  // ---- Status lists ----

  const faces = new WeakMap<Match, Map<string, HTMLCanvasElement>>();
  function faceOf(m: Match, index: number, out: boolean): HTMLCanvasElement {
    let cache = faces.get(m);
    if (!cache) faces.set(m, (cache = new Map()));
    const pirate = index === 0 ? currentPirate() : null;
    const k = `${index}${out ? 'out' : ''}${pirate ? JSON.stringify(pirate.face) : ''}`;
    let face = cache.get(k);
    if (!face && baroning() && index === 1) {
      face = document.createElement('canvas');
      face.width = face.height = FACE;
      drawImage(face.getContext('2d')!, img(out ? 'baron-face-out' : 'baron-face'), 0, out ? 4 : 2);
      cache.set(k, face);
    }
    if (!face) cache.set(k, (face = pirate ? faceCanvas(pirate.face, out ? 'really_sad' : 'normal')
      : drawFace(m.looks[index], out, (name) => faceImages.get(name))));
    return face;
  }

  /** A centred 10pt Dialog label in the game's outline style (YoFaceLabel). */
  function outlined(text: string, x: number, y: number, colour: string): void {
    drawGameText(ctx, text, x, y - 1, { px: 10, family: 'dialog', fill: colour, align: 'center' });
  }

  /** The glove art over a face: the pirate's bludgeon (werewolf claws for everyone in werewolf rumbling). */
  const paintedGloves = new Map<string, HTMLCanvasElement>();
  let selectedGlove: { key: string; glove: SimGlove } | null = null;
  function gloveArt(m: Match, index: number): HTMLCanvasElement | null {
    let glove = m.gloves[index];
    if (index === 0 && !replays.isPlaying) {
      const key = settings.bludgeon.join(':');
      if (selectedGlove?.key !== key) selectedGlove = { key, glove: new SimGlove(settings.bludgeon[0], settings.bludgeon[1], false) };
      glove = selectedGlove.glove;
    }
    const type = glove.type;
    const skin = index === 0 ? currentPirate().face.skin : m.looks[index].colours.skin ?? 'tan';
    const names = startedMode !== 'Create' && (baroning() || (replays.isPlaying ? m.settings.werewolf : settings.werewolf)) ? [`glove_werewolf${type}`, `glove${type}`] : [`glove${type}`];
    for (const name of names) {
      if (!gloveImages.has(name)) continue;
      const key = `${name}:${glove.colours}:${skin}`;
      let image = paintedGloves.get(key);
      if (!image) paintedGloves.set(key, image = paintGlove(gloveImages.get(name), glove, skin));
      return image;
    }
    return null;
  }

  /**
   * A pirate's status laid out in 82x80: the name over the top, the face
   * with their bludgeon over it, a small board 24x46 (2px a ball) beside it, the blue defence bar
   * over that on your side while someone defends them, and attacker dots underneath.
   */
  function drawStatus(m: Match, index: number, x: number, y: number, right: boolean): void {
    const f = m.fighters[index];
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, LIST_W, ROW_H);
    ctx.clip();
    const faceX = x + (right ? 24 : 0);
    const face = faceOf(m, index, f.out);
    drawImage(ctx, face, faceX + (58 - FACE) / 2, y + 9);
    const glove = gloveArt(m, index);
    if (glove) drawImage(ctx, glove, faceX, y + 9, 58, Math.round(glove.height * 58 / glove.width));
    // The small board.
    const bx = x + (right ? 0 : 58);
    const by = y + 19;
    ctx.fillStyle = f.out ? '#92974a' : '#b1ab92';
    ctx.fillRect(bx, by, 24, 46);
    const b = f.board;
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < b.width(r); c++) {
        const piece = b.get({ x: c, y: r });
        if (piece === EMPTY) continue;
        ctx.fillStyle = piece === BLOCKED ? '#555' : f.out ? '#94552a' : showColours ? BALL_RGB[colourOf(piece)] ?? '#9e0b0e' : '#9e0b0e';
        ctx.fillRect(bx + 2 + c * 2 + (b.largeRow(r) ? 0 : 1), by + 2 + r * 2, 2, 2);
      }
    }
    ctx.strokeStyle = index === m.target && !f.out ? '#ffffff' : '#c1b016';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, 23, 45);
    ctx.strokeStyle = '#000';
    ctx.strokeRect(bx + 1.5, by + 1.5, 21, 43);
    // The defence bar.
    if (!right && m.defender(index) >= 0 && m.settings.rules.defence) {
      const halo = m.halo(index);
      const w = Math.floor(halo * 16 / 100) + 4;
      const hx = bx + Math.floor((20 - w) / 2);
      const hy = y + 14;
      ctx.strokeStyle = index === m.target ? '#ffffff' : '#c1b016';
      ctx.strokeRect(hx + 0.5, hy + 0.5, w + 3, 5);
      ctx.strokeStyle = '#000';
      ctx.strokeRect(hx + 1.5, hy + 1.5, w + 1, 3);
      ctx.fillStyle = '#0000ff';
      ctx.fillRect(hx + 2, hy + 2, w, 2);
    }
    // Attacker dots: one per enemy targeting them, in their bludgeon's colours; five make a group dot.
    const attackers = m.attackers(index);
    const ax0 = x + (right ? 0 : 24);
    const dir = right ? 1 : -1;
    let ax = right ? ax0 : ax0 + 58 - 9;
    const groups = Math.floor(attackers.length / 5);
    for (let i = 0; i < groups; i++) {
      drawImage(ctx, dots.get('group_dot'), ax, y + 66 + 1);
      ax += dir * 10;
    }
    ax += right ? 2 : 1;
    for (const from of attackers.slice(groups * 5)) {
      const [primary, secondary] = colourMapping(m.gloves[from].colours);
      const cx = ax + 3;
      const cy = y + 66 + 3 + 3;
      for (const [r, colour] of [[4.25, '#ffff00'], [4, BALL_RGB[secondary]], [2, BALL_RGB[primary]]] as const) {
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ax += dir * 9;
    }
    // The name over the top, 10pt and outlined, wrapped to the status's width.
    ctx.font = '10px Dialog, Arial, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    const lines: string[] = [];
    for (const word of m.names[index].split(' ')) {
      const last = lines.length - 1;
      if (last >= 0 && ctx.measureText(`${lines[last]} ${word}`).width <= LIST_W - 4) lines[last] += ` ${word}`;
      else lines.push(word);
    }
    const colour = m.kinds[index] === 'Skilled swabbie' ? NAME_RED : NAME_YELLOW;
    lines.slice(0, 2).forEach((line, i) => outlined(line, x + LIST_W / 2, y + 1 + i * 11, colour));
    ctx.restore();
    const [mx, my] = input.mouse;
    if (mx >= faceX && mx < faceX + 58 && my >= y + 9 && my < y + 67) hovered = index;
  }

  let hovered = -1;

  function tooltip(text: string): void {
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

  function drawList(side: 0 | 1): void {
    if (!match) return;
    const rows = match.rows[side];
    const x = listX(side);
    listOffsets[side] = Math.max(0, Math.min(Math.max(0, rows.length - VISIBLE_ROWS), listOffsets[side]));
    rows.slice(listOffsets[side], listOffsets[side] + VISIBLE_ROWS)
      .forEach((i, row) => drawStatus(match!, i, x, ROWS_Y + row * ROW_H, side === 1));
    // The team label, "standing | total", and scroll buttons when the list is longer than the panel.
    ctx.save();
    ctx.font = '11px Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const standing = rows.filter((i) => !match!.fighters[i].out).length;
    outlined(`${side === 0 ? 'Yer team' : 'Enemies'} | ${standing}`, x + 10 + 34, 3 + 9, '#ffffff');
    if (rows.length > VISIBLE_ROWS) {
      for (const [dx, text, disabled] of [
        [0, '▲', listOffsets[side] === 0], [35, '▼', listOffsets[side] + VISIBLE_ROWS >= rows.length],
      ] as const) {
        ctx.fillStyle = '#292a2b';
        ctx.fillRect(x + 10 + dx, SCROLL_Y, 34, 14);
        ctx.fillStyle = disabled ? '#777' : '#fff';
        ctx.fillText(text, x + 10 + dx + 17, SCROLL_Y + 7);
      }
    }
    ctx.restore();
  }

  // ---- The frame ----

  function frame(events: InputEvent[]): void {
    if (finalRowSelected()) { finalRow?.frame(events); return; }
    const liveEvents = pause.input(events, PUZZLE, running);
    if (liveEvents === null) {
      rumbleAudio.sync(null);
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
        else if (command.startsWith('fp-')) applyFreeplay(command);
        else if (command === 'aim-repeat:0' || command === 'aim-repeat:1') {
          aimReplayMisses = command.endsWith('1');
          if (aim) aim.replayMisses = aimReplayMisses;
        }
      }
      // Resolve due shots and any legacy replay deadline before accepting further input.
      if (baroning() && baron && running) { baron.update(now); if (baron.result) stop(); }
      else if (aiming() && aim && running) { aim.update(now); if (aim.result) stop(); }
      else if (match && running) { match.update(now); if (match.settledAt) stop(); }
      handle(events, now);
      if (match && running) {
        if (baroning()) { baron!.update(now); if (baron!.result) stop(); }
        else if (aiming()) { aim!.update(now); if (aim!.result) stop(); }
        else { match.update(now); if (match.settledAt) stop(); }
      } else if (aiming() && aim?.result) aim.update(now);
    }
    // A replay steps the game several times a frame: its sustained sounds follow the frame it
    // shows, not each step, so they aren't stopped and started again every frame.
    if (replays.isSeeking || replays.isAdvancing) return;
    rumbleAudio.sync(running && !aiming() ? match?.player ?? null : null);
    draw(now);
  }

  function howTo(): void {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(BOARD_X, BOARD_Y, VIEW_W, VIEW_H);
    const title = img('title');
    drawImage(ctx, title, Math.round(WIDTH / 2 - title.width), 70, title.width * 2, title.height * 2);
    ctx.font = '13px Arial, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const text = mode === 'Baron' ? ['Baron', '', 'Survive for 90 seconds or knock out the Baron.'] : mode === 'Aim trainer' ? [
      'Aim trainer',
    ] : mode === 'Create' ? [
      'Freeplay: a board of your own that never ends.',
      '',
      'Start gives you a fight’s starting board. Shoot it as in a fight, or change it between shots on the Play tab:',
      'hold 1–5 to paint red, yellow, orange, cyan or blue under the mouse and 0 to erase, or pick a colour in the panel and click or drag. The wheel changes a ball’s colour, C toggles its charge and B bruises it. Hold Control while painting to place charged balls.',
      '',
      'Pick a bludgeon, its colours and a punch’s size, or leave them random, and press Punch! (P) to land it on your board. Preview on board (V) shows where it will land first.',
    ] : [
      'Aim both fists with the mouse or the arrow keys.',
      'Left button (or Z) fires the left fist, right button (or X) the right.',
      'Hold a button for a second to charge the ball.',
      '',
      'Three of a colour pop; what no longer hangs from the top falls.',
      'One group sends sprinkle. A charged ball in a group becomes a spark:',
      'popping the oldest spark’s group sets off every later one, and two',
      'or more groups at once send a punch.',
      '',
      'The board drops a row every eighth shot. A ball in the bottom row',
      'and ye be knocked out.',
    ];
    let y = 150;
    for (const line of text) {
      const words = line.split(' ');
      let current = '';
      for (const word of words) {
        if (ctx.measureText(`${current} ${word}`).width > VIEW_W - 24 && current) {
          ctx.fillText(current, BOARD_X + 12, y);
          y += 17;
          current = word;
        } else current = current ? `${current} ${word}` : word;
      }
      ctx.fillText(current, BOARD_X + 12, y);
      y += 17;
    }
    ctx.restore();
  }

  function backgroundName(): string {
    if (mode === 'Aim trainer') return 'background';
    if (mode === 'Baron') return 'background_werewolf';
    if (settings.werewolf) return 'background_werewolf';
    if (settings.oneFisted) return 'background_boxing';
    return 'background';
  }

  function draw(now: number): void {
    screen.fill('#000');
    screen.blit(img(match ? (match.settings.werewolf ? 'background_werewolf' : match.settings.oneFisted ? 'background_boxing' : 'background') : backgroundName()), 0, 0);
    if (!match) {
      howTo();
      replays.drawOverlay(ctx);
      return;
    }
    hovered = -1;
    if (!aiming()) { drawList(0); if (!baroning() || match.fighters.length > 1) drawList(1); }
    if (baroning() && match.fighters.length === 1) {
      outlined('Baron', RIGHT_X + LIST_W / 2, 12, NAME_YELLOW);
      if (gloveImages.has('glove25')) {
        let art = paintedGloves.get('baron');
        if (!art) paintedGloves.set('baron', art = paintGlove(gloveImages.get('glove25'), match.gloves[1], 'tan'));
        drawImage(ctx, art, RIGHT_X + 12, 42, 58, Math.round(art.height * 58 / art.width));
      }
    }
    drawBoard(match.player, running ? now : match.settledAt || match.endedAt || now);
    if (aiming()) drawAimStatus(now);
    if (finished && baroning()) banner(baron!.result!, 330);
    else if (finished && !match.result && !aiming()) banner('Stopped', 330);
    if (hovered >= 0) {
      const glove = match.gloves[hovered];
      const target = match.targets[hovered];
      const doing = target < 0 ? '' : match.teams[target] === match.teams[hovered] ? `, defending ${match.names[target]}` : `, attacking ${match.names[target]}`;
      tooltip(`${glove.name}${doing}`);
    }
    replays.drawOverlay(ctx);
  }

  function banner(text: string, y: number): void {
    drawPauseLabel(ctx, text, WIDTH / 2, y, WIDTH, BOARD_FONT_SMALL);
  }

  // ---- Panel ----

  panel.clock(() => finalRowSelected() ? finalRow?.clock() ?? null : mode === 'Baron'
    ? { label: 'Time left', ms: baron?.remaining(ticks()) ?? BARON_MS, countdown: true, warn: (baron?.remaining(ticks()) ?? BARON_MS) <= 10000 }
    : mode === 'Aim trainer'
    ? aim?.legacy ? { label: 'Time left', ms: aim.remaining(ticks()), countdown: true, warn: aim.remaining(ticks()) <= 10000 } : null
    : { label: 'Time', ms: match ? (match.endedAt || ticks()) - startedAt : 0 });
  const replayBindings = [...KEYS, ...CREATE_KEYS];
  panel.controls(PUZZLE, replayBindings);

  const session = panel.session();
  session.select('Mode', MODES, () => mode, (m) => {
    finalRow?.suspend();
    pause.resume();
    mode = m;
    store.set('mode', m);
    match = null;
    aim = null;
    baron = null;
    finished = showResults = false;
    viewer.on = false;
  }, { title: 'Fight opponents, build a board in Freeplay, survive the Baron for 90 seconds, or practise shots in Aim trainer.' });
  const baronPreset = () => BARON_PRESETS.find(p => (Object.keys(BARON_DEFAULTS) as (keyof BaronSettings)[])
    .every(k => p.settings[k] === baronSettings[k]))?.name ?? 'Custom';
  session.select('Preset', [...BARON_PRESETS.map(p => ({ value: p.name, label: p.name })), { value: 'Custom', label: 'Custom' }], baronPreset, name => {
    const preset = BARON_PRESETS.find(p => p.name === name);
    if (!preset) return;
    Object.assign(baronSettings, preset.settings);
    store.set('baron', baronSettings);
    match = null;
    baron = null;
    finished = showResults = false;
  }, { hidden: () => mode !== 'Baron' });
  session.select('Difficulty', aimChoices.map(value => ({ value, label: value })), () => aimDifficulty, (d) => {
    finalRow?.suspend();
    pause.resume();
    aimDifficulty = d;
    store.set('aimDifficulty', d);
    match = null;
    aim = null;
    finished = showResults = false;
  }, {
    hidden: () => mode !== 'Aim trainer',
    title: 'Targets are graded by their easiest route. Final row practises a single gap on a full board; Low practises the bottom eight safe rows.',
  });
  session.select('Low difficulty', AIM_DIFFICULTIES.map(value => ({ value, label: value })), () => lowDifficulty, d => {
    pause.resume();
    lowDifficulty = d;
    store.set('aimLowDifficulty', d);
    match = null; aim = null; finished = showResults = false;
  }, { hidden: () => mode !== 'Aim trainer' || aimDifficulty !== 'Low' });
  session.toggle('Shot hints', () => aimHints, (on) => { aimHints = on; displayPreferences.set('aimHints', on); }, { keepsSession: true,
    hidden: () => mode !== 'Aim trainer' || finalRowSelected(),
    title: 'Shows how many bounces each target\'s easiest route takes, and how wide its window of working angles is.',
  });
  session.toggle('Show working angles', () => aimMouseArea, (on) => { aimMouseArea = on; displayPreferences.set('aimMouseArea', on); }, { keepsSession: true,
    hidden: () => mode !== 'Aim trainer' || finalRowSelected(),
    title: 'Shades the angles that connect with target 1, as every mouse position on the board that aims along one, outlined. Green goes straight in, yellow takes one bounce, orange two or more.',
  });
  session.toggle('Replay missed shots', () => aimReplayMisses, on => {
    aimReplayMisses = on;
    store.set('aimReplayMisses', on);
    if (aim && running && !aim.legacy) { aim.replayMisses = on; replays.command(`aim-repeat:${on ? 1 : 0}`); }
  }, { keepsSession: true, hidden: () => mode !== 'Aim trainer' || finalRowSelected(), disabled: () => !!replays?.isPlaying });
  session.button('Start', () => {
    if (finalRowSelected()) { if (finalRow?.running) finalRow.stop(); else finalRow?.start(); return; }
    if (replays.isPlaying) {
      replays.stop();
      if (!replays.isPlaying) start();
    } else if (running) stop();
    else start();
  }, {
    variant: 'primary', label: () => finalRowSelected() ? finalRow?.running ? 'Stop' : 'Start' : (replays?.isPlaying ? 'Start' : running ? 'Stop' : finished ? 'Rumble again' : 'Start'),
  });
  session.button('Pause', () => { if (finalRowSelected()) finalRow?.togglePause(); else if (running && !replays.isPlaying) pause.toggle(); }, {
    label: () => (finalRowSelected() ? finalRow?.paused : pause.paused) ? 'Resume' : 'Pause',
    disabled: () => finalRowSelected() ? !finalRow?.running : !running || replays.isPlaying,
  });
  session.button('Reset stats', () => {
    if (finalRowSelected()) { finalRow?.resetStats(); return; }
    const stats = aim?.stats ?? emptyAimStats;
    stats.reset(running && aim?.fighter.canFire ? ticks() : undefined);
  }, { keepsSession: true, hidden: () => mode !== 'Aim trainer', disabled: () => !!replays?.isPlaying });
  session.button('View stats', () => { showResults = !showResults; }, {
    hidden: () => !finished || (!match?.result && !aiming() && !baroning()), label: () => (showResults ? 'View board' : 'View stats'),
  });
  const targeting = () => running && !!match && startedMode === 'Fight' && (settings.enemyRoster.length > 1 || settings.allyRoster.length > 0);
  panel.group(undefined, { hidden: () => !targeting() }).hint(() => {
    if (!targeting() || !match || match.target < 0) return '';
    const t = match.target;
    const verb = match.teams[t] === 0 ? 'Defending' : 'Attacking';
    return `${verb} ${match.names[t]}: press A / S or click an enemy to change, or click a teammate to defend them.`;
  });

  panel.score('Live bruise chance', { hidden: () => !showBruiseChance || mode === 'Aim trainer' })
    .note(() => `${match?.player.board.bruiseChance ?? 0}% for each ball in the next row`);

  const recordNow = () => record[settingsKey()] ?? { wins: 0, losses: 0, best: 0 };
  panel.score('Baron', { hidden: () => mode !== 'Baron' })
    .note(() => baron?.result ?? 'Survive 1:30 or defeat Baron · 2s shots')
    .stats(['', 'Now'], () => [
      ['Board damage', baron ? `${baron.damage}% · ${baron.match.player.board.damage} rows` : `${baronSettings.damage}% ±${baronSettings.damageVariance}`],
      ['Damage taken', String(baron?.match.player.stats.received ?? 0)],
    ]);
  const emptyAimStats = new AimStats();
  panel.score('Practice', { hidden: () => mode !== 'Aim trainer' || finalRowSelected() }).stats(['', ''], () => aimStatsRows(aim?.stats ?? emptyAimStats));
  panel.score('Rumble', { hidden: () => mode !== 'Fight' }).stats(['', 'Now', 'Best'], () => [
    ['Damage sent', match ? String(damageSent(match.player)) : '0', String(recordNow().best || '—')],
    ...(settings.enemyRoster.length ? [['Wins', String(recordNow().wins), `of ${recordNow().wins + recordNow().losses}`]] : []),
  ]);
  const rate = (amount: number) => {
    const seconds = match ? Math.max(0, (match.endedAt || ticks()) - startedAt) / 1000 : 0;
    return (seconds > 0 ? amount / seconds : 0).toFixed(2);
  };
  function fightAverages(): string[][] {
    const games = store.history(settingsKey());
    const rows = sessionAverages(games.map((g) => ({ ...g, duty: '' })), { scoreLabel: 'Damage sent' });
    const durations = games.filter((g) => typeof g.ms === 'number' && g.ms > 0);
    if (durations.length) {
      const seconds = durations.reduce((sum, g) => sum + Number(g.ms) / 1000, 0);
      rows.push(['Damage sent per second', `${(durations.reduce((sum, g) => sum + Number(g.score), 0) / seconds).toFixed(2)}/s`],
        ['Damage taken per second', `${(durations.reduce((sum, g) => sum + Number(g.received ?? 0), 0) / seconds).toFixed(2)}/s`]);
    }
    return rows;
  }
  panel.results(() => {
    if (finished && showResults && baroning() && baron) return {
      title: baron.result === 'Baron defeated' ? 'Baron defeated' : `Baron · ${baron.result}`,
      rows: [
        ['Time survived', `${((baron.endedAt! - startedAt) / 1000).toFixed(1)}s / 90s`],
        ['Board damage', `${baron.damage}%`], ['Shots', String(match!.player.stats.shots)],
        ['Damage taken', String(match!.player.stats.received)],
        ['Balls popped', String(match!.player.stats.popped)],
        ['Balls dropped off', String(match!.player.stats.dropped)],
      ],
    };
    // Let the final hit/miss remain visible before the results cover the board.
    if (aiming() && aim?.landing && ticks() < aim.landing.until) return null;
    // When time runs out, a ball still in the air lands, and the board stays in view a moment.
    if (aiming() && aim?.result === 'Time up' && ticks() < aim.settledAt! + END_HOLD_MS) return null;
    if (finished && showResults && aiming() && aim) return {
      title: `Aim trainer · ${aim.low ? 'Low · ' : ''}${aim.difficulty} · ${aim.result}`,
      rows: aimStatsRows(aim.stats),
    };
    if (!finished || !showResults || !match || !match.result) return null;
    const s = match.player.stats;
    const team = settings.allyRoster.length > 0;
    const won = match.result === 'won';
    const title = settings.enemyRoster.length ? (team ? (won ? 'Yer team is victorious!' : 'Yer team is defeated!') : (won ? 'Ye be the victor!' : 'Ye be defeated!')) : 'Practice results';
    return {
      title,
      headline: settings.enemyRoster.length ? title : undefined,
      averages: fightAverages(),
      rows: [
        ['Result', outcome()],
        ['Time', `${((match.endedAt - startedAt) / 1000).toFixed(1)}s`],
        ['Damage sent', String(damageSent(match.player))],
        ['Punch squares sent', String(s.punchSquares)],
        ['Sprinkle sent', `${s.sprinkleSent} balls`],
        ['Damage taken', String(s.received)],
        ['Damage sent per second', `${rate(damageSent(match.player))}/s`],
        ['Damage taken per second', `${rate(s.received)}/s`],
        ['Punches sent', String(s.punches)],
        ['Biggest punch', s.biggestPunch ? `${s.biggestPunch} squares` : '—'],
        ['Largest strike received', s.largestReceived ? `${s.largestReceived} balls` : '—'],
        ['Shots', String(s.shots)],
        ['Balls popped', String(s.popped)],
        ['Balls dropped off', String(s.dropped)],
        ['Sparks primed', String(s.sparks)],
        ['Best chain', `${s.bestChain} ${s.bestChain === 1 ? 'group' : 'groups'}`],
        ['Board drops', String(s.drops)],
      ],
    };
  });

  // Freeplay mode's board, punch and viewer, as Distilling's Freeplay has its Board group.
  const createHidden = () => mode !== 'Create';
  const createOff = () => !editable();
  /** Freeplay's rules wait while a replay plays: it makes its own changes. */
  const watching = () => !!replays?.isPlaying;
  const [boardTab, punchTab, viewerTab] = panel.subtabs('Freeplay options', ['Board', 'Punch', 'Viewer'], {
    hidden: createHidden, onSelect: (index) => { if (viewer.on !== (index === 2)) freeplay(`fp-viewer:${index === 2 ? 1 : 0}`); },
  });
  const boardGroup = boardTab.group('Board');
  let pasteNote = '';
  const copyBoard = () => { const b = createBoard(); if (b) copyText(boardCode(b), 'Copy this board:'); };
  boardGroup.button('Copy', copyBoard, { disabled: () => !running || !creating(), title: 'Copy the board as text, to paste back later or share' });
  boardGroup.button('Paste', () => void pasteText('Paste a board:').then((text) => {
    if (text === null) return;
    if (readBoardCode(text)) { pasteNote = ''; freeplay(`fp-load:${text.trim()}`); }
    else pasteNote = 'That isn’t a rumble board. Boards copied here start with R:.';
  }), { disabled: createOff, title: 'Play on a board from a pasted copy' });
  boardGroup.button('Generate', () => { freeplay('fp-generate'); copyBoard(); }, {
    disabled: createOff, title: 'A fight’s starting board of the Starting rows, copied as text' });
  boardGroup.note(() => pasteNote);
  const paletteRow = document.createElement('div');
  paletteRow.className = 'piece-palette rumble-palette';
  PAINT_NAMES.forEach((name, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'panel-button';
    const icon = document.createElement('canvas');
    icon.width = icon.height = BALL;
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    button.append(icon, label);
    button.addEventListener('click', () => {
      freeplay(`fp-palette:${palette === i ? '' : i}`);
      panel.used();
    });
    let drawn = '';
    panel.addSync(() => {
      button.disabled = !running || !creating();
      button.setAttribute('aria-pressed', String(palette === i));
      const furball = settings.werewolf && i === ORANGE;
      const k = `${furball}:${artworkRevision()}`;
      if (k === drawn) return;
      drawn = k;
      paintArtwork(icon, BALL, BALL, c => drawImage(c, img(`balls-${COLOUR_NAMES[furball ? FURBALL : i]}`), 0, 0, BALL, BALL, 0, 0, BALL, BALL));
      label.textContent = `${i + 1} · ${furball ? 'Furball' : name}`;
    });
    paletteRow.append(button);
  });
  const eraseButton = document.createElement('button');
  eraseButton.type = 'button';
  eraseButton.className = 'panel-button';
  eraseButton.textContent = '0 · Erase';
  const eraseIcon = document.createElement('span');
  eraseIcon.className = 'rumble-erase-icon';
  eraseIcon.textContent = '\u00d7';
  eraseIcon.setAttribute('aria-hidden', 'true');
  const eraseLabel = document.createElement('span');
  eraseLabel.textContent = eraseButton.textContent;
  eraseButton.replaceChildren(eraseIcon, eraseLabel);
  eraseButton.title = 'Click or drag to empty cells. Hold 0 or Delete to erase under the mouse.';
  eraseButton.addEventListener('click', () => { freeplay(`fp-palette:${palette === -1 ? '' : -1}`); panel.used(); });
  panel.addSync(() => {
    eraseButton.disabled = !running || !creating();
    eraseButton.setAttribute('aria-pressed', String(palette === -1));
  });
  paletteRow.append(eraseButton);
  boardGroup.append(paletteRow);
  boardGroup.hint(() => 'Hold 1–5 to paint under the mouse and 0 or Delete to erase, or pick a colour or Erase above: then the left button paints and the right erases. Pick it again to fire again. The wheel changes a ball’s colour, C toggles its charge and B bruises it. Hold Control while painting to place charged balls. U undoes.');
  boardGroup
    .button('Drop a row (D)', () => freeplay('fp-droprow'), { disabled: createOff, title: 'The board drops a row now, as it does every eighth shot, with a new row at the top.' })
    .button('Undo (U)', () => freeplay('fp-undo'), { disabled: () => createOff() || !undo.length })
    // While a replay plays, the change closes it first; in the player's own Freeplay it applies at once.
    .toggle('Furball', () => settings.werewolf, (on) => { if (replays?.isPlaying) replays.stop(); setWerewolf(on); }, {
      title: 'Werewolf rumbling: orange balls are brown furballs, on the board, in your fists and in punches. Freeplay starts again on the same board, its oranges swapped.' })
    .number('Starting rows', () => settings.startRows, (v) => { settings.startRows = Math.round(v); save(); }, { min: 0, max: 12, step: 1,
      stopsSession: true, title: 'Rows of balls on a fight’s starting board: Freeplay starts on one, and Generate deals one.' })
    .number('Rows', () => create.rows, (v) => { create.rows = Math.round(v); recordRules(); }, { min: 0, max: MAX_ROWS, step: 1, disabled: watching })
    .range('Density %', () => create.density, (v) => { create.density = v; recordRules(); }, { min: 0, max: 100, outputWidth: 4, disabled: watching })
    .button('Deal (G)', () => freeplay('fp-deal'), { disabled: createOff, title: 'A new board of these rows and density, with gaps.' })
    .button('Clear', () => freeplay('fp-clear'), { disabled: createOff })
    .button('Drop floating', () => freeplay('fp-drop'), { disabled: createOff, title: 'Removes balls no longer attached to the top, e.g. after editing.' })
    .hint(() => (creating() ? createMessage : 'Start to play on a fight’s starting board.'));

  const chargedGroup = boardTab.group('Charged board');
  const depthControls = document.createElement('div');
  depthControls.className = 'rumble-depth-controls';
  const depthReadout = document.createElement('div');
  depthReadout.className = 'rumble-depth-readout';
  const depthTrack = document.createElement('div');
  depthTrack.className = 'rumble-depth-track';
  const normalSegment = document.createElement('span'), chargedSegment = document.createElement('span');
  normalSegment.className = 'rumble-depth-normal'; chargedSegment.className = 'rumble-depth-charged';
  depthTrack.append(normalSegment, chargedSegment);
  const normalSlider = document.createElement('input'), endSlider = document.createElement('input');
  for (const [slider, label] of [[normalSlider, 'Uncharged top rows'], [endSlider, 'Charged rows']] as const) {
    slider.type = 'range'; slider.min = '0'; slider.step = '1';
    slider.setAttribute('aria-label', label);
    depthTrack.append(slider);
  }
  normalSlider.className = 'rumble-depth-handle is-normal'; endSlider.className = 'rumble-depth-handle is-charged';
  normalSlider.addEventListener('input', () => {
    const depth = chargedDepth(), end = depth.normal + depth.charged;
    create.normalRows = Math.max(1, Math.min(end - 1, Number(normalSlider.value)));
    create.chargedRows = end - create.normalRows;
    recordRules(); panel.sync();
  });
  endSlider.addEventListener('input', () => {
    const depth = chargedDepth();
    create.normalRows = depth.normal;
    create.chargedRows = Math.max(1, Math.min(depth.available - depth.normal, Number(endSlider.value) - depth.normal));
    recordRules(); panel.sync();
  });
  depthControls.append(depthReadout, depthTrack);
  chargedGroup.append(depthControls);
  panel.addSync(() => {
    const depth = chargedDepth();
    depthReadout.textContent = `${depth.normal} uncharged / ${depth.charged} charged rows`;
    normalSegment.style.width = `${depth.normal / depth.available * 100}%`;
    chargedSegment.style.width = `${depth.charged / depth.available * 100}%`;
    normalSlider.max = endSlider.max = String(depth.available);
    normalSlider.value = String(depth.normal); endSlider.value = String(depth.normal + depth.charged);
    normalSlider.disabled = endSlider.disabled = watching();
    normalSlider.setAttribute('aria-valuetext', `${depth.normal} uncharged rows`);
    endSlider.setAttribute('aria-valuetext', `${depth.charged} charged rows`);
  });
  chargedGroup
    .range('Average group size', () => create.averageGroupSize, (v) => { create.averageGroupSize = Math.round(v); recordRules(); }, {
      min: 3, max: 15, step: 1, outputWidth: 3, disabled: watching,
      title: 'Target average size of charged groups. The opening group always contains three balls.' })
    .range('Drop-off balls', () => create.generatedDropOff, (v) => { create.generatedDropOff = Math.round(v); recordRules(); }, {
      min: 0, max: 100, step: 1, outputWidth: 4, disabled: watching,
      title: 'Hanging balls that fall when the chain clears. Furball clusters are at most four; other colour clusters at most two.' })
    .range('Density %', () => create.chargedDensity, (v) => { create.chargedDensity = v; recordRules(); }, {
      min: 5, max: 100, outputWidth: 4, disabled: watching,
      title: 'Density of charged groups, excluding the reserved firing lane. Drop-off balls are added separately. Furballs never receive a charge.' })
    .button('Generate charged board', () => freeplay('fp-charged:spread'), { disabled: createOff, variant: 'primary',
      title: 'A dense uncharged top with charged groups beneath. A matching hand has a verified shot into the first group.' })
    .note(() => chargedMessage);

  const bludgeonOptions: Option<number>[] = [
    { value: -1, label: 'Random' },
    ...orderedBludgeonOptions,
  ];
  const sideOptions: Option<PunchChoices['side']>[] = [
    { value: 'left', label: 'Left wall' }, { value: 'right', label: 'Right wall' }, { value: 'random', label: 'Random' },
  ];
  const dyeOptions = (primary: boolean) => coloursOf(primary ? 'glove_p' : 'glove_s').map((name, value) => ({
    value, label: name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()),
  })).sort((a, b) => a.label.localeCompare(b.label));
  const boneOptions = coloursOf('bones_item').map((name, value) => ({ value, label: name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()) })).sort((a, b) => a.label.localeCompare(b.label));
  const fixedColours = () => spec.bludgeon === FISTS_TYPE || spec.bludgeon === HOOK_TYPE || spec.bludgeon === BARON_TYPE;
  const sprinkleCanvas = document.createElement('canvas');
  const SPRINKLE_BALL = 19;
  sprinkleCanvas.width = 9 * SPRINKLE_BALL + SPRINKLE_BALL / 2;
  sprinkleCanvas.height = 104;
  sprinkleCanvas.style.width = `${sprinkleCanvas.width}px`;
  sprinkleCanvas.style.height = `${sprinkleCanvas.height}px`;
  sprinkleCanvas.setAttribute('aria-label', 'The next punch’s sprinkle, at one and two layers');
  let sprinkleDrawn = '';
  panel.addSync(() => {
    const k = `${spec.bludgeon}|${spec.colours}|${settings.werewolf}`;
    if (k === sprinkleDrawn) return;
    sprinkleDrawn = k;
    paintArtwork(sprinkleCanvas, 9 * SPRINKLE_BALL + SPRINKLE_BALL / 2, 104, c => {
    c.font = 'bold 12px sans-serif';
    c.fillStyle = getComputedStyle(document.body).color || '#000';
    const g = createGlove();
    const icon = (piece: number, x: number, y: number) => {
      const name = COLOUR_NAMES[colourOf(piece)];
      if (name) drawImage(c, img(`balls-${name}`), (isDark(piece) ? 2 : isLight(piece) ? 3 : 0) * BALL, 0, BALL, BALL, x, y, SPRINKLE_BALL, SPRINKLE_BALL);
    };
    // The bludgeon's bottom two pattern rows, rising into nine columns: the first layer lands highest.
    c.fillText('Sprinkle, 1 layer (9)', 0, 12);
    for (let i = 0; i < 9; i++) icon(g.piece(i, 0, false), i * SPRINKLE_BALL, 18);
    c.fillText('Sprinkle, 2 layers', 0, 56);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 9; i++) icon(g.piece(i, j, false), i * SPRINKLE_BALL + (j * SPRINKLE_BALL) / 2, 62 + j * SPRINKLE_BALL * 0.8);
    });
  });
  const punchGroup = punchTab.group('Punch');
  punchGroup
    .toggle('Preview on board (V)', () => create.previewOnBoard, (on) => { create.previewOnBoard = on; saveCreate(); }, {
      title: 'Shows the next punch landed on the board, its balls bright and the rest dimmed. Punch! still lands it for real.' })
    .hint(() => {
      const view = creating() ? preview(match!.player.board) : null;
      return `Next: ${describe(spec)}, colours ${spec.colours}${spec.bruises ? `, ${spec.bruises} bruises` : ''}.${view?.destroyed ? ` Destroys ${view.destroyed} ball${view.destroyed === 1 ? '' : 's'}.` : ''}`;
    })
    .select('Bludgeon', bludgeonOptions, () => create.bludgeon, (v) => { create.bludgeon = v; rechoose(); }, { disabled: watching })
    .toggle('Random colours', () => create.randomColours, (on) => { create.randomColours = on; rechoose(); }, { disabled: watching });
  punchGroup.row(2, { hidden: () => create.randomColours || fixedColours() || spec.bludgeon === 13 })
    .select('Primary colour', dyeOptions(true), () => create.colours >> 4,
      (v) => { create.colours = (v << 4) | (create.colours & 15); rechoose(); }, {
        disabled: watching, hidden: () => create.randomColours || fixedColours() || spec.bludgeon === 13 })
    .select('Secondary colour', dyeOptions(false), () => create.colours & 15,
      (v) => { create.colours = (create.colours & 240) | v; rechoose(); }, {
        disabled: watching, hidden: () => create.randomColours || fixedColours() || spec.bludgeon === 13 });
  punchGroup
    .select('Bone colour', boneOptions, () => create.colours % 7,
      (v) => { create.colours = v; rechoose(); }, { disabled: watching, hidden: () => create.randomColours || spec.bludgeon !== 13 })
    .select<'manual' | 'clear'>('Size from', [{ value: 'manual', label: 'Length / width' }, { value: 'clear', label: 'Time / clear' }],
      () => create.sizeMode, (v) => { create.sizeMode = v; rechoose(); }, { disabled: watching })
    .note(() => {
      const sent = punchFromClear(create.clearGroups, create.clearExtraBalls, create.clearDropOff, create.clearMinutes);
      return sent.height ? `Punch: ${sent.height} long, ${sent.width} wide (${sent.height * sent.width} squares).`
        : `Sprinkle: ${Math.min(18, sent.count)} balls.`;
    }, { hidden: () => create.sizeMode !== 'clear' })
    .range('Time (minutes)', () => create.clearMinutes, (v) => { create.clearMinutes = v; rechoose(); }, {
      min: 0, max: 30, step: 0.25, outputWidth: 5, disabled: watching, hidden: () => create.sizeMode !== 'clear' })
    .range('Groups', () => create.clearGroups, (v) => { create.clearGroups = Math.round(v); rechoose(); }, {
      min: 1, max: 60, outputWidth: 4, step: 1, disabled: watching, hidden: () => create.sizeMode !== 'clear' })
    .range('Drop-off balls', () => create.clearDropOff, (v) => { create.clearDropOff = Math.round(v); rechoose(); }, {
      min: 0, max: 200, outputWidth: 4, step: 1, disabled: watching, hidden: () => create.sizeMode !== 'clear' })
    .range('Extra balls', () => create.clearExtraBalls, (v) => { create.clearExtraBalls = Math.round(v); rechoose(); }, {
      min: 0, max: 200, outputWidth: 4, step: 1, disabled: watching, hidden: () => create.sizeMode !== 'clear',
      title: 'Matched balls beyond the minimum three per group.' })
    .toggle('Random size', () => create.randomSize, (on) => { create.randomSize = on; rechoose(); }, { disabled: watching, hidden: () => create.sizeMode !== 'manual' })
    .range('Length', () => create.length, (v) => { create.length = Math.round(v); rechoose(); }, { disabled: watching, min: 1, max: MAX_LENGTH, step: 1, outputWidth: 3, hidden: () => create.sizeMode !== 'manual' || create.randomSize })
    .range('Width', () => create.width, (v) => { create.width = Math.round(v); rechoose(); }, { disabled: watching, min: 1, max: MAX_WIDTH, step: 1, outputWidth: 3, hidden: () => create.sizeMode !== 'manual' || create.randomSize })
    .segmented('Comes from', sideOptions, () => create.side, (v) => { create.side = v; rechoose(); }, { disabled: watching })
    .range('Bruises %', () => create.bruisePercent >= 0 ? create.bruisePercent :
      Math.round(create.bruises / Math.max(1, spec.length * spec.width) * 100),
      (v) => { create.bruisePercent = v; rechoose(); }, { disabled: watching,
        min: 0, max: 100, step: 1, outputWidth: 5, formatValue: v => `${v}%`, warningFrom: () => 50,
        tooltip: () => `Usual cap: 50%. This punch: ${spec.bruises} bruises. Red indicates values above the usual cap.` })
    .button('Punch! (P)', () => freeplay('fp-punch'), { variant: 'primary', disabled: createOff, title: 'Lands the punch on your board now, between shots.' })
    .button('Roll again (R)', () => freeplay('fp-roll'), { disabled: watching, title: 'Re-rolls whatever is random, and the wall when it is random.' })
    .append(sprinkleCanvas);

  const viewerGroup = viewerTab.group('Bludgeon viewer (werewolf)');
  const viewerHidden = () => !viewer.on;
  viewerGroup.button('Reshuffle bruises (R)', reshuffle, { hidden: () => !viewer.on || !VIEWER_KINDS[viewer.kind].bruised });
  viewerGroup.note(() => viewerLines()[0], { hidden: viewerHidden })
    .button('Previous', () => stepBludgeon(-1), { hidden: viewerHidden, title: 'Previous bludgeon' })
    .button('Next', () => stepBludgeon(1), { hidden: viewerHidden, title: 'Next bludgeon' })
    .note(() => viewerLines()[1], { hidden: viewerHidden })
    .button('Previous', () => stepKind(-1), { hidden: viewerHidden, title: 'Previous punch type' })
    .button('Next', () => stepKind(1), { hidden: viewerHidden, title: 'Next punch type' })
    .note(() => viewerLines()[2], { hidden: viewerHidden })
    .button('Previous', () => stepSlot(-1), { hidden: viewerHidden, title: 'Previous furball slot' })
    .button('Next', () => stepSlot(1), { hidden: viewerHidden, title: 'Next furball slot' });

  const replayAction = {
    available: (game: GameRecord) => typeof game.replayAt === 'number' && (replays?.hasPlayableAt(game.replayAt, typeof game.replayId === 'string' ? game.replayId : undefined) ?? false),
    play: (game: GameRecord) => { if (typeof game.replayAt === 'number') replays?.playAt(game.replayAt, typeof game.replayId === 'string' ? game.replayId : undefined); },
  };
  historyGroup(panel, () => (mode !== 'Fight' ? null : store.history(settingsKey())), [
    { label: 'Result', value: (g) => String(g.result ?? '') },
    { label: 'Damage', value: (g) => String(g.score) },
    { label: 'Time', value: (g) => typeof g.ms === 'number' ? `${(g.ms / 1000).toFixed(0)}s` : '' },
  ], 'Past rumbles', replayAction, false);
  historyGroup(panel, () => mode === 'Aim trainer' && aim?.legacy ? store.history(aimHistory()) : null, [
    { label: 'Result', value: g => String(g.result ?? '') },
    { label: 'Accuracy', value: g => typeof g.accuracy === 'number' ? `${Math.round(g.accuracy)}%` : g.shots ? `${Math.round(100 * g.score / Number(g.shots))}%` : '—' },
    { label: 'Avg. time to shoot', value: g => typeof g.averageAimMs === 'number' ? `${(g.averageAimMs / 1000).toFixed(2)}s` : '—' },
    { label: 'Hits', value: g => `${g.score}/${g.shots ?? 0}` },
  ], 'Past aim training', replayAction, false);
  historyGroup(panel, () => mode === 'Baron' ? store.history(baronHistory()) : null, [
    { label: 'Result', value: g => String(g.result ?? '') },
    { label: 'Survived', value: g => `${(Number(g.ms ?? 0) / 1000).toFixed(1)}s` },
    { label: 'Damage', value: g => `${g.damage ?? 0}%` },
  ], 'Past Baron runs', replayAction, false);

  function save(): void {
    store.set('settings', settings);
  }
  // Settings can change mid-fight: the first change abandons the fight (see Panel.sessionLock).
  const off = { disabled: () => false };
  const baronOptions = panel.settings.group('Baron', { hidden: () => mode !== 'Baron' });
  for (const [label, valueKey, varianceKey, min, max, step, title] of [
    ['Board damage (%)', 'damage', 'damageVariance', 0, 100, 1, 'Damage is rolled once at the start. Every 6% blocks a row at the top.'],
    ['Punch interval (s)', 'punchSeconds', 'punchVariance', 1, 90, 0.5, 'Base seconds between Baron punches, each 6 wide and 4 long. Intervals ramp from 1.5× at the start to 0.75× at 90 seconds.'],
    ['Punch bruises (%)', 'bruises', 'bruiseVariance', 0, 50, 1, 'Share of each punch that is bruised, up to the usual 50% cap. Rolled for each punch.'],
    ['Sprinkle interval (s)', 'sprinkleSeconds', 'sprinkleVariance', 1, 90, 0.5, 'Base seconds between sprinkles, each 9 Baron balls. Intervals ramp from 1.5× at the start to 0.75× at 90 seconds.'],
  ] as const) {
    const row = baronOptions.row(2);
    row.element.style.alignItems = 'end';
    const setBaron = (key: keyof BaronSettings, value: number) => {
      baronSettings[key] = value;
      store.set('baron', baronSettings);
      match = null;
      baron = null;
      finished = showResults = false;
    };
    row.number(label, () => baronSettings[valueKey], v => setBaron(valueKey, v), { min, max, step, title });
    row.number(`${label.split(' (')[0]} variance (±${label.endsWith('(s)') ? 's' : '%'})`, () => baronSettings[varianceKey], v => setBaron(varianceKey, v), {
      min: 0, max, step, title: 'Uniform variation either side of the value, limited to its allowed range.',
    });
  }

  // Rosters, as Swordfight's: how many, then each NPC's type, bludgeon and skill.
  const npcBludgeons: Option<number>[] = [{ value: -1, label: 'Random' }, ...orderedBludgeonOptions];
  for (const [side, title, label, max, defaultKind] of [
    ['enemyRoster', 'Opponents', 'Opponent', MAX_ENEMIES, 'Brigand'],
    ['allyRoster', 'Teammates', 'Teammate', MAX_ALLIES, 'Skilled swabbie'],
  ] as const) {
    panel.settings.group(title, { hidden: () => mode !== 'Fight' }).number('Number', () => settings[side].length, (value) => {
      const roster = settings[side].slice(0, Math.round(value));
      while (roster.length < Math.round(value)) roster.push(npcDefaults(defaultKind));
      settings[side] = roster;
      save();
    }, {
      ...off, min: 0, max, step: 1,
      title: side === 'allyRoster' ? `NPC teammates in addition to you, up to ${MAX_ALLIES}.` : `Up to ${MAX_ENEMIES} opponents. None is practice on your own.`,
    });
    let selected = 0;
    let choices: Option<number>[] = [];
    const index = () => (selected = Math.min(selected, Math.max(0, settings[side].length - 1)));
    const npc = () => settings[side][index()] ?? npcDefaults(defaultKind);
    const change = (edit: (value: NpcSettings) => void) => {
      const value = settings[side][index()];
      if (value) { edit(value); save(); }
    };
    const g = panel.settings.group(`Customise ${label.toLowerCase()}`, { hidden: () => mode !== 'Fight' || !settings[side].length });
    g.select('NPC', () => {
      const length = settings[side].length;
      if (choices.length !== length) choices = Array.from({ length }, (_, i) => ({ value: i, label: `${label} ${i + 1}` }));
      return choices;
    }, index, (i) => { selected = i; }, off);
    g.select('Type', NPC_KINDS, () => npc().kind, (kind) => change((value) => {
      Object.assign(value, kind === 'Custom' ? { kind } : npcDefaults(kind));
    }), { ...off, title: `Brigands and barbarians carry the bludgeons NPPs fight with. Barbarians play at ${BARBARIAN_FACTOR * 100}% of their skill, the game's barbarian factor.` });
    g.select('Bludgeon', npcBludgeons, () => npc().bludgeon ?? -1, (b) => change((value) => { value.bludgeon = b === -1 ? null : b; }), off);
    g.range('Skill', () => npc().skill, (skill) => change((value) => { value.skill = Math.round(skill); }), { ...off, min: 0, max: 100 });
    g.button(`Apply first ${label.toLowerCase()} to all`, () => {
      const roster = settings[side];
      if (roster.length < 2) return;
      settings[side] = roster.map(() => ({ ...roster[0] }));
      save();
    }, { disabled: () => off.disabled() || settings[side].length < 2, title: 'Copy the first one’s type, bludgeon and skill to every one. Bludgeon colours remain random.' });
  }

  const foes = panel.settings.group('NPC behaviour', { hidden: () => mode !== 'Fight' });
  const ai = (change: (a: NpcStyle) => void) => { change(settings.ai); save(); };
  foes.number('Time per shot (ms)', () => settings.ai.shotMs, (v) => ai((a) => { a.shotMs = v; }), { ...off, min: 150, max: 4900, step: 50,
    title: 'How long an NPC of skill 50 takes over a shot. Skill 100 is half as long again quicker, skill 0 half as long again slower. The game fires for you at 5 seconds.' });
  foes.range('Variation (±%)', () => settings.ai.variation, (v) => ai((a) => { a.variation = v; }), { ...off, min: 0, max: 100,
    title: 'How far each shot’s time varies, either way.' });
  foes.range('Slower when targeted (%)', () => settings.ai.targetedSlowdown, (v) => ai((a) => { a.targetedSlowdown = v; }), { ...off, min: 0, max: 300, step: 5,
    title: 'How much slower an NPC plays for each enemy targeting it, up to 4. Swordfight’s in-game NPCs slow down like this.' });
  foes.range('Aim error at skill 0 (°)', () => settings.ai.aimError, (v) => ai((a) => { a.aimError = v; }), { ...off, min: 0, max: 10, step: 0.5,
    title: 'How far off an NPC’s aim can be, either way. It shrinks with skill: half this at skill 50, none at 100.' });
  foes.toggle('Build spark chains', () => settings.ai.sparks, (on) => ai((a) => { a.sparks = on; }), { ...off,
    title: 'Lets NPCs charge balls into sparks and set the chain off for a punch: at their target length (a spark for every 20 skill, up to 5), or sooner the lower their board gets. Punches that break up a spark’s group break the spark, as on yours.' });
  foes.range('Bruise chance at skill 100 (%)', () => settings.ai.bruiseChance, (v) => ai((a) => { a.bruiseChance = v; }), { ...off, min: 0, max: 100,
    title: 'How likely an NPC’s punch is to carry bruises. It scales with skill: half this at skill 50, none at 0.' });
  foes.range('Bruised share of a punch (%)', () => settings.ai.bruiseShare, (v) => ai((a) => { a.bruiseShare = v; }), { ...off, min: 0, max: 50,
    title: 'When a punch carries bruises, this share of its squares are bruised. It is capped at half.' });

  const rules = panel.settings.group('Fight rules (approximated)', { hidden: () => mode !== 'Fight' });
  const rule = (change: (r: FightRules) => void) => { change(settings.rules); save(); };
  rules.hint(() => 'How strikes pass between pirates isn’t known exactly. These are best guesses, each one adjustable.');
  rules.toggle('Time bonus', () => settings.rules.timeBonus, (on) => rule((r) => { r.timeBonus = on; }), { ...off,
    title: 'Clears grow 20% for each whole minute of the fight. Whole minutes is a guess.' });
  rules.toggle('Suppression', () => settings.rules.suppression, (on) => rule((r) => { r.suppression = on; }), { ...off,
    title: 'Each enemy targeting you, other than the one you are targeting, takes a row off your punches, up to half their length (rounded down).' });
  rules.toggle('Drop-off to suppressors', () => settings.rules.dropOffToAttackers, (on) => rule((r) => { r.dropOffToAttackers = on; }), { ...off,
    hidden: () => !settings.rules.suppression,
    title: 'A punch’s drop-off goes as sprinkle to each enemy suppressing it. Not to the one you are targeting, so a 1v1 sends none.' });
  rules.toggle('Defence', () => settings.rules.defence, (on) => rule((r) => { r.defence = on; }), { ...off,
    title: 'Target a teammate (click them) to defend them: your clears fill their blue bar instead of hitting an enemy. How much it soaks is a guess.' });
  rules.number('Squares to fill a bar', () => settings.rules.defenceSquares, (v) => rule((r) => { r.defenceSquares = Math.round(v); }), { ...off, min: 1, max: 1000, step: 1,
    hidden: () => !settings.rules.defence, title: 'Punch squares (width × length) or sprinkle balls that fill a defence bar. It holds twice this, the rest unseen. A punch at a defended pirate loses a row for each row’s worth of squares in the bar. A guess (10×9 is commonly quoted).' });
  rules.select('Punches come from', [
    { value: 'random', label: 'Either wall' }, { value: 'left', label: 'The left wall' }, { value: 'right', label: 'The right wall' },
  ] as Option<FightRules['side']>[], () => settings.rules.side, (side) => rule((r) => { r.side = side; }), { ...off, title: 'Which wall a punch comes from.' });

  const fight = panel.settings.group('Fight', { hidden: () => mode === 'Aim trainer' || mode === 'Baron' });
  fight.toggle('Boxing (one fist)', () => settings.oneFisted, (on) => { settings.oneFisted = on; save(); }, { ...off,
    title: 'The one-fisted variant: a single fist in the middle, aiming 10° to 170°.' });
  fight.toggle('Werewolf rumbling', () => settings.werewolf, setWerewolf, {
    title: 'Orange balls are brown furballs, and everyone fights with werewolf claws. A furball group counts its charged balls as groups, and needs two of them to spark.' });
  fight.toggle('Rumless', () => settings.rumless, (on) => { settings.rumless = on; save(); }, { ...off,
    title: 'Without rum your fists wobble: every shot goes up to 2.5° off.' });
  fight.range('Damage level', () => settings.damageLevel, (v) => { settings.damageLevel = Math.round(v); save(); }, { ...off, min: 0, max: 100,
    formatValue: (v) => `${v} (${Math.floor(v * 5 * 20 / 600)} rows)`, outputWidth: 11,
    title: 'Ship damage when boarding: every 6 levels blocks a row at the top of your board.' });
  fight.number('Starting rows', () => settings.startRows, (v) => { settings.startRows = Math.round(v); save(); }, { ...off, min: 0, max: 12, step: 1,
    hidden: () => mode === 'Create' });

  const sandbox = panel.settings.group('Freeplay', { hidden: () => mode !== 'Create' });
  const sandboxRule = (change: () => void) => {
    change();
    recordRules();
  };
  sandbox.toggle('Shot timer', () => create.shotTimer, (on) => sandboxRule(() => { create.shotTimer = on; }), { disabled: watching,
    title: 'The game warns at 4 seconds and fires for you at 5. Freeplay starts without it.' });
  sandbox.toggle('Board drops a row every 8 shots', () => create.drops, (on) => sandboxRule(() => { create.drops = on; }), { disabled: watching,
    title: 'As in a fight. Off, the board stays where it is however many shots you take.' });
  sandbox.hint(() => 'Freeplay never ends: a ball in the bottom row would knock ye out in a fight, but here ye play on.');

  const yours = panel.settings.group('Your bludgeon', { hidden: () => mode === 'Aim trainer' });
  yours.select('Bludgeon', orderedBludgeonOptions, () => settings.bludgeon[0],
    (t) => { settings.bludgeon = [t, settings.bludgeon[1]]; save(); }, off);
  const fixedYours = () => settings.bludgeon[0] === FISTS_TYPE || settings.bludgeon[0] === HOOK_TYPE || settings.bludgeon[0] === BARON_TYPE;
  const yourDyes = yours.row(2, { hidden: () => fixedYours() || settings.bludgeon[0] === 13 });
  yourDyes.select('Primary colour', dyeOptions(true), () => settings.bludgeon[1] >> 4,
    (v) => { settings.bludgeon = [settings.bludgeon[0], (v << 4) | (settings.bludgeon[1] & 15)]; save(); }, {
      hidden: () => fixedYours() || settings.bludgeon[0] === 13 });
  yourDyes.select('Secondary colour', dyeOptions(false), () => settings.bludgeon[1] & 15,
    (v) => { settings.bludgeon = [settings.bludgeon[0], (settings.bludgeon[1] & 240) | v]; save(); }, {
      hidden: () => fixedYours() || settings.bludgeon[0] === 13 });
  yours.select('Bone colour', boneOptions, () => settings.bludgeon[1] % 7,
    (v) => { settings.bludgeon = [settings.bludgeon[0], v]; save(); }, { hidden: () => settings.bludgeon[0] !== 13 });
  yours.hint(() => {
    const map = settings.bludgeon[0] === BARON_TYPE ? [0, 1, 3, 4, 5] : colourMapping(fixedYours() ? 0 : settings.bludgeon[1]);
    return `Pattern colours: ${map.map((c) => COLOUR_NAMES[c]).join(', ')}.`;
  });

  const display = panel.settings.group('Display');
  display.toggle('Show live bruise chance', () => showBruiseChance, (on) => { showBruiseChance = on; store.set('showBruiseChance', on); }, {
    keepsSession: true, hidden: () => mode === 'Aim trainer', title: 'Shows the live bruise chance for new-row balls as clears and drop-off change the board’s bruise counter.' });
  display.toggle('Colours on small boards', () => showColours, (on) => { showColours = on; displayPreferences.set('showColours', on); }, { keepsSession: true,
    hidden: () => mode !== 'Fight',
    title: 'The game shows only where each pirate has balls. This shows their colours too.',
  });
  display.toggle('Show where the ball lands', () => showLanding, (on) => { showLanding = on; displayPreferences.set('showLanding', on); }, { keepsSession: true,
    title: 'A faded ball where each fist’s shot would come to rest.',
  });
  panel.settings.group('Reset', { hidden: () => mode === 'Aim trainer' }).button('Reset to defaults', () => {
    if (mode === 'Baron') {
      Object.assign(baronSettings, BARON_DEFAULTS);
      store.set('baron', baronSettings);
      match = null;
      baron = null;
      finished = showResults = false;
    } else { settings = structuredClone(DEFAULTS); save(); }
  }, off);

  const replaySettingsCodec: ReplaySettingsCodec = {
    currentVersion: 4,
    simulatorVersion: 6,
    // Old fights selected attacks and handled held buttons differently. Aim drills are unchanged.
    migrate: (version, value) => (validSettings(value) && (version === 4 || (version === 3 && !!value.aimTrainer)) ? value : null),
  };
  let savedSettings: Settings | null = null;
  let savedMode: Mode | null = null;
  let savedDifficulty: AimSelection | null = null;
  let savedLowDifficulty: AimDifficulty | null = null;
  let savedAimReplayMisses: boolean | null = null;
  let savedCreate: CreateSettings | null = null;
  let savedBaronSettings: BaronSettings | null = null;
  replays = new ReplayRecorder(PUZZLE, store, panel, ticks, (tape: PuzzleReplay) => {
    savedSettings ??= structuredClone(settings);
    savedMode ??= mode;
    settings = structuredClone(tape.settings as Settings);
    mode = settings.aimTrainer ? 'Aim trainer' : settings.freeplay ? 'Create' : settings.baron ? 'Baron' : 'Fight';
    if (settings.baron) {
      savedBaronSettings ??= { ...baronSettings };
      Object.assign(baronSettings, settings.baron);
    }
    savedDifficulty ??= aimDifficulty;
    savedLowDifficulty ??= lowDifficulty;
    savedAimReplayMisses ??= aimReplayMisses;
    aimReplayMisses = settings.aimReplayMisses === true;
    delete settings.aimReplayMisses;
    const lowDamage = settings.aimLow && settings.damageLevel > 0 ? settings.damageLevel : LOW_DAMAGE_LEVEL;
    aimDifficulty = settings.aimLow ? 'Low' : settings.aimDifficulty ?? 'Mixed';
    if (settings.aimLow) lowDifficulty = settings.aimDifficulty ?? 'Mixed';
    delete settings.aimLow;
    if (settings.freeplay) {
      savedCreate ??= structuredClone(create);
      Object.assign(create, loadCreateSettings(settings.freeplay));
      // A Freeplay replay starts on the board it was recorded on, with that board's undo steps.
      const start = tape.seed as { board?: BoardSnapshot; undo?: BoardSnapshot[]; punches?: number; destroyed?: number; start?: string };
      carry = start.board ? structuredClone(start.board) : null;
      legacyStart = !carry && start.start !== 'fight';
      if (carry) { undo = structuredClone(start.undo ?? []); punches = start.punches ?? 0; destroyed = start.destroyed ?? 0; }
      palette = null;
      viewer.on = false;
    }
    const legacyAim = settings.aimTrainer === 6;
    delete settings.aimTrainer;
    delete settings.aimDifficulty;
    delete settings.freeplay;
    const baronVersion = settings.baronVersion ?? 1;
    delete settings.baron;
    delete settings.baronVersion;
    const seed = (tape.seed as { seed?: unknown })?.seed;
    if (typeof seed !== 'number') throw new Error('Invalid Rumble replay seed');
    simulationVersion = tape.simulatorVersion ?? 1;
    start(seed, mode, true, baronVersion, legacyAim, lowDamage);
  }, () => {
    if (running) stop();
    simulationVersion = 6;
    if (savedBaronSettings) {
      Object.assign(baronSettings, savedBaronSettings);
      savedBaronSettings = null;
    }
    if (savedSettings) {
      settings = savedSettings;
      savedSettings = null;
    }
    if (savedCreate) {
      Object.assign(create, savedCreate);
      savedCreate = null;
      viewer.on = false;
    }
    if (savedDifficulty !== null) {
      aimDifficulty = savedDifficulty;
      savedDifficulty = null;
    }
    if (savedLowDifficulty !== null) { lowDifficulty = savedLowDifficulty; savedLowDifficulty = null; }
    if (savedAimReplayMisses !== null) { aimReplayMisses = savedAimReplayMisses; savedAimReplayMisses = null; }
    if (savedMode !== null) {
      mode = savedMode;
      savedMode = null;
      if (mode !== startedMode) { match = null; aim = null; baron = null; finished = showResults = false; }
    }
  }, (seed) => typeof (seed as { seed?: unknown })?.seed === 'number', setReplayTime, () => frame([]), replaySettingsCodec, () => !running || replays.isPlaying);

  finalRow = await createGapPractice(context, { active: finalRowSelected, clock: false, sessionControls: false, title: 'Final row' });
  if (import.meta.env.DEV) (window as unknown as { __rumble: unknown }).__rumble = { get match() { return match; }, get aim() { return aim; }, get baron() { return baron; } };

  // Taken over, the replay's settings are the game's: the player's own aren't put back afterwards.
  replays.onTakeOver = () => {
    savedSettings = null;
    if (savedCreate) saveCreate();
    savedCreate = null;
    if (savedBaronSettings) store.set('baron', baronSettings);
    savedBaronSettings = null;
    savedMode = null;
    if (savedDifficulty !== null) store.set('aimDifficulty', aimDifficulty);
    savedDifficulty = null;
    if (savedLowDifficulty !== null) store.set('aimLowDifficulty', lowDifficulty);
    savedLowDifficulty = null;
    if (savedAimReplayMisses !== null) store.set('aimReplayMisses', aimReplayMisses);
    savedAimReplayMisses = null;
  };
  // What decides how the game goes on; replays check it after every recorded input.
  replays.controls = replayControls(
    [...replayBindings,
    { id: 'chargePaint', defaultKey: 'control' },
    { id: 'viewerLeft', defaultKey: 'arrowleft' },
    { id: 'viewerRight', defaultKey: 'arrowright' },
    { id: 'viewerUp', defaultKey: 'arrowup' },
    { id: 'viewerDown', defaultKey: 'arrowdown' },
    { id: 'viewerPrev', defaultKey: 'a' },
    { id: 'viewerNext', defaultKey: 's' },
    { id: 'viewerShuffle', defaultKey: 'r' }],
    { next: [']'], prev: ['['], fireL: ['arrowup'], erase: ['delete'] },
  );
  replays.fingerprint = () => baroning() ? stateText(match, baron, running, finished) : aiming() ? stateText(match, aim, running, finished) : stateText(match, running, finished);

  // Opening a replay file ends a game in progress, as its Stop button would.
  replays.setStopLive(() => { if (running) stop(); });
  return { frame, dispose: () => { input.allowControlKey = undefined; rumbleAudio.sync(null); replays.dispose(); sounds.dispose(); } };
}) satisfies PuzzleFactory;
