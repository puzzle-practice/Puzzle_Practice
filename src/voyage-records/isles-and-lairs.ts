import { alphabetize, elapsedMs, elimination, leftVessel, pirateName, winners, type ChatEvent, type ExpeditionId, type Fray, type RunDetails, type RunResult } from './chat';
import { parseLootReport } from './loot';

const returned = /^Ye (?:abandoned the (?:island|gauntlet|sanctum)|return(?:ed)? to (?:yer|the) (?:ship|vessel))\b/i;
const rustling = "Ye hear the sound of rustling in coffins.";
/**
 * In a lost lair fray, pirates who fall this soon after its first elimination count toward death
 * rates. The log has no line for the moment a lair fray begins, so its first elimination stands in.
 */
const earlyDeathMs = 60_000;
/** Vampires have two-word names, which the pirate elimination pattern leaves out. */
const anyElimination = / is eliminated!$/;
const ciElimination = /^(.+) is eliminated!$/;
const thrallLost = /^(.+'s Thrall) was defeated and shambles off into the ocean\.$/;
const thrallGained = /^([\w'-]+) has taken control of a zombie\.$/;
const isThrall = /'s Thrall$/;
const homunculus = / Homunculus$/;
const swordfighter = / (?:Cultist|Homunculus)$/;
const rumbler = /(?: Zombie|^Enlightened One|^Vargas the Mad)$/;

export function parseIslesOrLair(events: Iterable<ChatEvent>, expedition: ExpeditionId, onEvent?: (event: ChatEvent) => void): RunDetails | null {
  const isLair = expedition === "vampireLairs";
  const loot: RunDetails['loot'] = [0, 0, 0];
  // Participants stay null until the end when a fray's crew had to be inferred.
  const frays: (Fray & { participants: string[] | null })[] = [];
  const eliminated = new Set<string>();
  // Lair frays only: when the current fray's first elimination happened, and which pirates fell soon after.
  let firstElimination = null as ChatEvent | null;
  const earlyDeaths = new Set<string>();
  let crew = null as string[] | null;
  // A crew inferred from eliminations alone is only the pirates who happened to die.
  let crewFromWinners = false;
  let result = null as RunResult | null;
  let terminalAt = null as number | null;
  let lootReported = false;
  let wonSinceRustling = false;
  let kind: Fray['kind'];
  let homunculi = 0;
  let enemies = 0;
  const thrallDeaths = new Map<string, NonNullable<Fray['thrallDeaths']>[number]>();
  const knownThralls = new Set<string>();
  const aliveThralls = new Set<string>();

  function observeThrall(name: string, recruited = false): void {
    const key = name.toLowerCase();
    if (!knownThralls.has(key) || recruited) aliveThralls.add(key);
    knownThralls.add(key);
  }

  function observeEnemy(name: string): void {
    if (swordfighter.test(name)) kind = 'Swordfight';
    else if (rumbler.test(name)) kind = 'Rumble';
  }

  function recordThrall(name: string, event: ChatEvent): void {
    observeThrall(name);
    const key = name.toLowerCase();
    if (!thrallDeaths.has(key)) thrallDeaths.set(key, { name, at: event.at, ...(event.clock === undefined ? {} : { clock: event.clock }) });
  }

  function recordFray(won: boolean, names: string[] | null): void {
    if (names) {
      // The first winner list names the whole crew, including any pirates who were only
      // inferred from earlier frays that ended without one.
      if (!crewFromWinners) crew = alphabetize([...(crew ?? []), ...names]);
      crewFromWinners = true;
    } else if (!crewFromWinners && eliminated.size) {
      crew = alphabetize([...(crew ?? []), ...eliminated]);
    }
    const participants = names ?? (crewFromWinners ? crew : null);
    let thralls: Fray['thralls'];
    if (!isLair && knownThralls.size) {
      const before = aliveThralls.size;
      for (const death of thrallDeaths.values()) aliveThralls.delete(death.name.toLowerCase());
      if (!won) aliveThralls.clear();
      thralls = { total: knownThralls.size, alive: aliveThralls.size, died: before - aliveThralls.size };
    }
    frays.push({
      number: frays.length + 1,
      result: won ? "Won" : "Lost",
      survivors: null,
      deaths: [...eliminated],
      ...(!isLair && kind ? { kind, ...(kind === 'Swordfight' ? { homunculi, enemies } : {}) } : {}),
      ...(!isLair && thrallDeaths.size ? { thrallDeaths: [...thrallDeaths.values()] } : {}),
      ...(thralls ? { thralls } : {}),
      ...(isLair && !won && earlyDeaths.size ? { earlyDeaths: alphabetize(earlyDeaths) } : {}),
      participants,
    });
    eliminated.clear();
    earlyDeaths.clear();
    firstElimination = null;
    kind = undefined;
    homunculi = 0;
    enemies = 0;
    thrallDeaths.clear();
  }

  for (const event of events) {
    const { message, at } = event;
    if (terminalAt !== null && at !== null && at - terminalAt > 120_000) break;
    if (leftVessel.test(message) && (result || lootReported)) {
      onEvent?.(event);
      result ??= "Returned";
      break;
    }
    onEvent?.(event);
    const chest = parseLootReport(message, expedition);
    if (chest) {
      for (const tier of chest.tiers) loot[tier] += chest.loot[tier];
      lootReported = true;
      if (isLair) {
        result ??= "Returned";
        terminalAt ??= at;
      }
      continue;
    }
    if (result) continue;

    const outcome = winners.exec(message);
    const defeated = elimination.exec(message);
    if (!isLair) {
      const gained = thrallGained.exec(message)?.[1];
      if (gained) observeThrall(`${gained}'s Thrall`, true);
      const enemy = ciElimination.exec(message)?.[1];
      if (enemy) {
        observeEnemy(enemy);
        if (swordfighter.test(enemy)) enemies++;
        if (homunculus.test(enemy)) homunculi++;
        if (isThrall.test(enemy)) recordThrall(enemy, event);
      }
      const lost = thrallLost.exec(message)?.[1];
      if (lost) recordThrall(lost, event);
    }
    if (isLair && anyElimination.test(message)) firstElimination ??= event;
    if (outcome) {
      const team = outcome[1].split(', ');
      if (!isLair) team.filter(name => isThrall.test(name)).forEach(name => observeThrall(name));
      const pirates = team.filter(name => pirateName.test(name));
      const won = pirates.length > 0;
      if (!isLair && !won) {
        const opponents = team.filter(name => swordfighter.test(name));
        team.forEach(observeEnemy);
        // The losing winner list includes the entire enemy team, including eliminated enemies.
        homunculi = Math.max(homunculi, opponents.filter(name => homunculus.test(name)).length);
        enemies = Math.max(enemies, opponents.length);
      }
      recordFray(won, won ? pirates : null);
      wonSinceRustling = won;
      if (!won) {
        result = "Lost";
        terminalAt = at;
      }
    } else if (defeated && pirateName.test(defeated[1])) {
      eliminated.add(defeated[1]);
      const elapsed = firstElimination ? elapsedMs(firstElimination, event) : null;
      if (elapsed !== null && elapsed >= 0 && elapsed <= earlyDeathMs) earlyDeaths.add(defeated[1]);
    } else if (isLair && message === rustling) {
      // The station-period warning also confirms the preceding win after a log gap.
      if (!wonSinceRustling) recordFray(true, null);
      wonSinceRustling = false;
    } else if (!isLair && message.startsWith("The islanders reclaimed ")) {
      recordFray(false, null);
      result = "Lost";
      terminalAt = at;
    } else if (returned.test(message)) {
      result = "Returned";
      terminalAt = at;
    }
  }

  if (!result) return null;
  const players = crew ?? [];
  return {
    players,
    crewSize: players.length || null,
    loot,
    fraysWon: frays.filter(fray => fray.result === "Won").length,
    result,
    frays: frays.map(({ participants, earlyDeaths: fellEarly, ...fray }) => {
      const present = participants ?? players;
      const deaths = alphabetize(present.filter(name => fray.deaths.includes(name)));
      const survivors = fray.result === "Won" ? (present.length ? present.length - deaths.length : null) : 0;
      const early = fellEarly?.filter(name => present.includes(name)) ?? [];
      const crew = participants && alphabetize(participants).join() !== players.join() ? { crew: alphabetize(participants) } : {};
      return { ...fray, survivors, deaths, ...(early.length ? { earlyDeaths: early } : {}), ...crew };
    }),
  };
}
