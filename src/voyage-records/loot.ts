import type { ExpeditionId, RunDetails } from './chat';

const chestKinds: Record<ExpeditionId, string> = {
  woodhallow: 'dire chests?|lunar lockers?|wolf boxes|wolf box',
  cursedIsles: 'cursed chests?|fetish jars?|bone box(?:es)?',
  vampireLairs: 'immortal chests?|nocturnal lockers?|blood box(?:es)?',
};
const tierIndex: Record<string, number> = {
  dire: 0, large: 0, lunar: 1, medium: 1, wolf: 2, small: 2,
  cursed: 0, fetish: 1, bone: 2, immortal: 0, nocturnal: 1, blood: 2,
};
const separator = '(?:, and |, | and )';
// December 17's full-booty suffix has singular and plural forms. Also accept the shortened report.
const abandonedSuffix = String.raw`(?: (?:1 was|\d+ were) abandoned(?: as the booty is full!|\.?))?`;

const patterns = Object.fromEntries(Object.entries(chestKinds).map(([voyage, kinds]) => {
  const raw = voyage === 'woodhallow' ? '|m\\.werewolf_(?:small|medium|large)_treasure\\(\\d+\\)' : '';
  const chest = `(?:\\d+ (?:${kinds})${raw})`;
  const haul = `${chest}(?:${separator}${chest})*`;
  return [voyage, {
    aboard: new RegExp(`^Ye have taken aboard (${haul})!${abandonedSuffix}$`, 'i'),
    abandoned: new RegExp(`^Ye abandoned ${haul} as the booty is full!$`, 'i'),
    reclaimed: new RegExp(`^The islanders reclaimed ${haul}!$`, 'i'),
    displaced: new RegExp(`^${chest}(?: and ${chest})? tossed overboard to make room(?: for ${chest})?!$`, 'i'),
  }];
})) as Record<ExpeditionId, Record<'aboard' | 'abandoned' | 'reclaimed' | 'displaced', RegExp>>;

/** Counts only chests brought aboard. An all-abandoned report is a recognised zero payout. */
export function parseLootReport(message: string, voyage: ExpeditionId): { loot: RunDetails['loot']; tiers: number[] } | null {
  const report = patterns[voyage].aboard.exec(message);
  if (!report) return patterns[voyage].abandoned.test(message) ? { loot: [0, 0, 0], tiers: [] } : null;
  const loot: RunDetails['loot'] = [0, 0, 0];
  const tiers = new Set<number>();
  for (const chest of report[1].split(/, and |, | and /i)) {
    const raw = /^m\.werewolf_(small|medium|large)_treasure\((\d+)\)$/i.exec(chest);
    const named = /^(\d+) (\w+)/.exec(chest)!;
    const kind = (raw ? raw[1] : named[2]).toLowerCase();
    const tier = tierIndex[kind];
    loot[tier] += Number(raw ? raw[2] : named[1]);
    tiers.add(tier);
  }
  return { loot, tiers: [...tiers] };
}

export function isReclaimedLoot(message: string): boolean {
  return patterns.cursedIsles.reclaimed.test(message);
}

export function isDisplacedLoot(message: string, voyage: ExpeditionId): boolean {
  return patterns[voyage].displaced.test(message);
}
