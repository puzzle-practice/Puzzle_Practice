// Optional practice stats for the board-by-board drills (Donkey Build Ring 1, Donkey from scratch).
// An attempt is one board. A session is one stint in a mode: it ends on leaving the mode, on a reload
// (the open session is kept in the store and closed on the next load), or after 30 minutes without a move.

/** Booch time added for each failed attempt, in addition to the time spent on it. */
export const FAIL_PENALTY_S = 10;
const FAIL_PENALTY_MS = FAIL_PENALTY_S * 1000;
/** Earlier graph samples cached totals using the old 4.5 s estimate. */
const LEGACY_FAIL_PENALTY_MS = 4500;
/** A session ends after this long without a move. */
export const SESSION_IDLE_MS = 30 * 60 * 1000;
/** Finished sessions kept per mode. */
export const SESSIONS_KEPT = 60;
/** Successes kept for rolling stats, together with their failed attempts. */
export const SUCCESSES_KEPT = 50;
/** Individual graph samples, kept separately from compacted rolling success stats. */
export const GRAPH_POINTS_KEPT = 60;
export type GraphHistory = 'sessions' | 'attempts';

export interface Session {
  start: number;
  /** When the last move or attempt was made. */
  last: number;
  attempts: number;
  fails: number;
  passes: number;
  /** Total time of the passed boards, from their first rotation or drop to the pass. */
  passMs: number;
  /** Total time of the failed boards, from their first rotation or drop to the fail (missing in sessions saved before it was kept). */
  failMs?: number;
  /** The quickest and slowest pass (missing in sessions saved before they were kept). */
  fastestMs?: number | null;
  slowestMs?: number | null;
}

export interface Stats {
  attempts: number;
  fails: number;
  /** Fails over attempts, or null with no attempts. */
  failRate: number | null;
  /** Mean time to a pass, over passes only. */
  completionMs: number | null;
  /** Mean time to a fail, over fails with a time. */
  failAvgMs: number | null;
  /** The quickest and slowest pass. */
  fastestMs: number | null;
  slowestMs: number | null;
  /** Expected time per pass: all pass and fail time plus the fail penalty per fail, over the passes. */
  totalMs: number | null;
}

export interface Attempt {
  passed: boolean;
  /** Total duration; consecutive failures can be stored together. */
  ms: number;
  /** Number of failures in a compacted run; absent means one attempt. */
  count?: number;
  /** Legacy cached total, retained only to migrate old graph samples. */
  timeToPassMs?: number;
  /** Failures since the previous success, stored without booch time so it can be recalculated. */
  precedingFails?: number;
  precedingFailMs?: number;
  /** A legacy grouped failure has a known outcome but no individual duration. */
  unknownDuration?: boolean;
}
export interface ModeStats {
  current: Session | null;
  history: Session[];
  /** Absent in older saves, which only recorded session totals. */
  recent?: Attempt[];
  /** Exact individual attempts, oldest first. Older saves may only have compacted `recent` data. */
  graphAttempts?: Attempt[];
}

export const newSession = (now: number): Session => ({ start: now, last: now, attempts: 0, fails: 0, passes: 0, passMs: 0, failMs: 0, fastestMs: null, slowestMs: null });

/** The stats of one or more sessions taken together. */
export function statsOf(sessions: Session[]): Stats {
  const attempts = sessions.reduce((n, s) => n + s.attempts, 0);
  const fails = sessions.reduce((n, s) => n + s.fails, 0);
  const passes = sessions.reduce((n, s) => n + s.passes, 0);
  const passMs = sessions.reduce((n, s) => n + s.passMs, 0);
  const completionMs = passes ? passMs / passes : null;
  const fastest = sessions.map((s) => s.fastestMs).filter((ms): ms is number => typeof ms === 'number');
  const slowest = sessions.map((s) => s.slowestMs).filter((ms): ms is number => typeof ms === 'number');
  // Fail times only exist in sessions saved since they were kept; older sessions are left out of these.
  const timed = sessions.filter((s) => typeof s.failMs === 'number');
  const timedFails = timed.reduce((n, s) => n + s.fails, 0);
  const timedFailMs = timed.reduce((n, s) => n + (s.failMs ?? 0), 0);
  const timedPasses = timed.reduce((n, s) => n + s.passes, 0);
  const timedPassMs = timed.reduce((n, s) => n + s.passMs, 0);
  return {
    attempts, fails,
    failRate: attempts ? fails / attempts : null,
    completionMs,
    failAvgMs: timedFails ? timedFailMs / timedFails : null,
    fastestMs: fastest.length ? Math.min(...fastest) : null,
    slowestMs: slowest.length ? Math.max(...slowest) : null,
    totalMs: timedPasses ? (timedPassMs + timedFailMs + timedFails * FAIL_PENALTY_MS) / timedPasses : null,
  };
}

/** All attempts since the success immediately before the last `count` successes. */
function successWindow(attempts: Attempt[], count: number): Attempt[] {
  let successes = 0;
  for (let i = attempts.length - 1; i >= 0; i--) {
    if (attempts[i].passed && ++successes > count) return attempts.slice(i + 1);
  }
  return attempts;
}

/** Keep failure totals without allowing long runs of failures to grow storage indefinitely. */
function keepRecent(attempts: Attempt[]): Attempt[] {
  const recent: Attempt[] = [];
  for (const attempt of successWindow(attempts, SUCCESSES_KEPT)) {
    const previous = recent.at(-1);
    if (previous && !previous.passed && !attempt.passed) {
      previous.ms += attempt.ms;
      previous.count = (previous.count ?? 1) + (attempt.count ?? 1);
    } else recent.push({ ...attempt });
  }
  return recent;
}

/** The last `count` successes, including failures leading up to them and since the latest success. */
export function recentStats(stats: ModeStats, count: number): Stats {
  return statsOf(successWindow(stats.recent ?? [], count).map(attemptSession));
}

function attemptSession({ passed, ms, count: failures = 1 }: Attempt): Session {
  return {
    start: 0, last: 0, attempts: passed ? 1 : failures, fails: passed ? 0 : failures, passes: passed ? 1 : 0,
    passMs: passed ? ms : 0, failMs: passed ? 0 : ms,
    fastestMs: passed ? ms : null, slowestMs: passed ? ms : null,
  };
}

/** Recover the full attempt timeline, leaving unknown individual failure durations unplotted. */
function graphFromRecent(recent: Attempt[]): Attempt[] {
  let samples: Attempt[] = [];
  let precedingFailMs = 0, precedingFails = 0;
  for (const a of recent) {
    if (a.passed) {
      samples.push({ ...a, precedingFailMs, precedingFails });
      precedingFailMs = 0; precedingFails = 0;
    } else {
      const count = a.count ?? 1;
      precedingFailMs += a.ms; precedingFails += count;
      if (count === 1) samples.push({ ...a });
      else samples.push(...Array.from({ length: Math.min(count, GRAPH_POINTS_KEPT) }, () => ({ passed: false, ms: 0, unknownDuration: true })));
    }
    samples = samples.slice(-GRAPH_POINTS_KEPT);
  }
  return samples;
}

/** Saved exact samples take precedence over the reconstructed history at the same positions. */
function graphAttemptsOf(stats: ModeStats): Attempt[] {
  const recovered = graphFromRecent(stats.recent ?? []);
  if (Array.isArray(stats.graphAttempts)) {
    const saved = stats.graphAttempts.slice(-GRAPH_POINTS_KEPT);
    // Earlier migrations discarded everything before the last grouped failure, including
    // successful solves whose durations were still known. Restore that missing prefix.
    const samples = [...recovered.slice(0, Math.max(0, recovered.length - saved.length)), ...saved];
    // Both histories end at the same attempt. Align their tails to recover failures even when
    // the graph's first success followed a failure run longer than the graph history itself.
    const failCounts = new Map<number, number>();
    const recent = keepRecent(stats.recent ?? []);
    let at = samples.length - 1;
    for (let i = recent.length - 1; i >= 0 && at >= 0; i--) {
      const a = recent[i];
      if (a.passed) {
        failCounts.set(at--, recent[i - 1] && !recent[i - 1].passed ? recent[i - 1].count ?? 1 : 0);
      } else at -= a.count ?? 1;
    }
    let precedingFails = 0, sawPass = false;
    return samples.map((a, i) => {
      if (!a.passed) { precedingFails += a.count ?? 1; return { ...a }; }
      const fails = failCounts.get(i) ?? (sawPass ? precedingFails : a.timeToPassMs === a.ms ? 0 : undefined);
      precedingFails = 0; sawPass = true;
      if (a.precedingFails !== undefined || a.timeToPassMs === undefined || fails === undefined) return { ...a };
      const { timeToPassMs, ...sample } = a;
      return { ...sample, precedingFails: fails, precedingFailMs: Math.max(0, timeToPassMs - a.ms - fails * LEGACY_FAIL_PENALTY_MS) };
    });
  }
  return recovered;
}

/** One point per session or attempt, limited to the requested history including the live session. */
export function graphStats(stats: ModeStats, history: GraphHistory, count: number): Stats[] {
  const limit = Number.isFinite(count) ? Math.max(1, Math.min(GRAPH_POINTS_KEPT, Math.round(count))) : 10;
  if (history === 'sessions') {
    const sessions = stats.current?.attempts ? [...stats.history, stats.current] : stats.history;
    return sessions.slice(-limit).map((s) => statsOf([s]));
  }
  return graphAttemptsOf(stats).map((a) => {
    const point = statsOf([attemptSession(a)]);
    if (a.unknownDuration) point.failAvgMs = null;
    if (a.passed) point.totalMs = a.precedingFails !== undefined && a.precedingFailMs !== undefined
      ? a.ms + a.precedingFailMs + a.precedingFails * FAIL_PENALTY_MS : null;
    return point;
  }).slice(-limit);
}

/** A mode's stats as loaded: a session left open by a reload or a closed page is finished now. */
export function loadModeStats(saved: ModeStats | null | undefined): ModeStats {
  const history = Array.isArray(saved?.history) ? [...saved!.history] : [];
  if (saved?.current && saved.current.attempts > 0) history.push(saved.current);
  const recent = Array.isArray(saved?.recent) ? keepRecent(saved.recent) : [];
  return { current: null, history: history.slice(-SESSIONS_KEPT), recent, graphAttempts: graphAttemptsOf(saved ?? { current: null, history: [] }) };
}

/** Ends the open session, keeping it if anything was attempted. */
export function endSession(stats: ModeStats): ModeStats {
  const history = stats.current && stats.current.attempts > 0 ? [...stats.history, stats.current] : stats.history;
  return { ...stats, current: null, history: history.slice(-SESSIONS_KEPT) };
}

/** The open session, starting a new one if there is none or the last was idle for 30 minutes. */
function open(stats: ModeStats, now: number): ModeStats {
  if (stats.current && now - stats.current.last <= SESSION_IDLE_MS) return stats;
  return { ...endSession(stats), current: newSession(now) };
}

/** A move on the board: keeps the session alive (or starts a new one after 30 idle minutes). */
export function noteMove(stats: ModeStats, now: number): ModeStats {
  const next = open(stats, now);
  return { ...next, current: { ...next.current!, last: now } };
}

/** A board finished, passed or failed, with the duration frozen on its board clock. */
export function noteAttempt(stats: ModeStats, now: number, passed: boolean, ms = 0): ModeStats {
  const next = open(stats, now);
  const s = next.current!;
  const sample: Attempt = { passed, ms };
  if (passed) {
    sample.precedingFails = 0; sample.precedingFailMs = 0;
    for (const a of [...(next.recent ?? [])].reverse()) {
      if (a.passed) break;
      sample.precedingFails += a.count ?? 1; sample.precedingFailMs += a.ms;
    }
  }
  return { ...next, graphAttempts: [...graphAttemptsOf(next), sample].slice(-GRAPH_POINTS_KEPT), recent: keepRecent([...(next.recent ?? []), { passed, ms }]), current: { ...s, last: now, attempts: s.attempts + 1, fails: s.fails + (passed ? 0 : 1), passes: s.passes + (passed ? 1 : 0), passMs: s.passMs + (passed ? ms : 0),
    ...(typeof s.failMs === 'number' ? { failMs: s.failMs + (passed ? 0 : ms) } : {}),
    fastestMs: passed ? Math.min(ms, s.fastestMs ?? Infinity) : s.fastestMs ?? null,
    slowestMs: passed ? Math.max(ms, s.slowestMs ?? -Infinity) : s.slowestMs ?? null } };
}

/** Rate as a percentage, and times in seconds, for the panel. */
export const percent = (r: number | null): string => (r === null ? '–' : `${Math.round(r * 100)}%`);
export const seconds = (ms: number | null): string => (ms === null ? '–' : `${(ms / 1000).toFixed(1)}s`);
