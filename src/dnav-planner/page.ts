// The Solo Dnav Planner page (#/dnav-planner): pick a crew size and move times, and see the fastest lines one
// pirate can play to clear each Woodhallow werewolf wave, with what the werewolf bar reads after every move.
import { BOOCH_BOARD, START_BOARD, TIME_FIELDS, TRIPLE_BOARD, lineName, mostWithin, plan, wave, type Line, type TimeId, type Times } from './plan';
import { compactLine, shortMove } from './notation';
import { addBingoFinishes, groupStrategies } from './strategies';

const CREWS = Array.from({ length: 12 }, (_, i) => i + 1);
const KEY = 'puzzle-practice:dnav-planner:';

/** How much time a line leaves: orange under 30 seconds, green over 2 minutes, blue in between. */
const leftClass = (left: number) => (left < 30 ? 'close' : left > 120 ? 'roomy' : 'ok');

const store = {
  get(key: string): string | null {
    try { return localStorage.getItem(KEY + key); } catch { return null; }
  },
  set(key: string, value: string): void {
    try { localStorage.setItem(KEY + key, value); } catch { /* nothing persists */ }
  },
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** m:ss, whole seconds rounded down, so a clock never shows more time than there is. */
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const points = (p: number) => Math.round(p).toLocaleString('en-GB');

function numberInput(id: string, value: string, min: number, max: number, placeholder = ''): HTMLInputElement {
  const input = el('input');
  Object.assign(input, { id, type: 'number', min: String(min), max: String(max), step: '1', value, placeholder });
  return input;
}

export function showDnavPlanner(app: HTMLElement): void {
  document.title = 'Solo Dnav Planner · Puzzle Practice';
  const saved = Number.parseInt(store.get('crew') ?? '', 10);
  let crew = CREWS.includes(saved) ? saved : 4;

  const crewButtons = CREWS.map((n) => {
    const b = el('button', '', String(n));
    b.type = 'button';
    b.addEventListener('click', () => { crew = n; store.set('crew', String(n)); render(); });
    return b;
  });
  const crewGroup = el('div', 'dp-crew', ...crewButtons);
  crewGroup.setAttribute('role', 'group');
  crewGroup.setAttribute('aria-labelledby', 'dp-crew-label');

  // Deaths so far this run. Not saved: it's reset at the start of each run.
  let deaths = 0;
  const deathCount = el('output', 'dp-deaths-count', '0');
  deathCount.setAttribute('aria-live', 'polite');
  const stepButton = (label: string, aria: string, change: () => number) => {
    const b = el('button', '', label);
    b.type = 'button';
    b.setAttribute('aria-label', aria);
    b.addEventListener('click', () => { deaths = change(); render(); });
    return b;
  };
  const fewer = stepButton('\u2212', 'One fewer death', () => deaths - 1);
  const more = stepButton('+', 'One more death', () => deaths + 1);
  const reset = el('button', '', 'Reset');
  reset.type = 'button';
  reset.setAttribute('aria-label', 'Reset deaths to 0');
  // Ctrl-click (or Cmd-click) also brings back the frays marked done, for a new run.
  reset.addEventListener('click', (event) => {
    deaths = 0;
    if (event.ctrlKey || event.metaKey) doneUpTo = 1;
    render();
  });
  const deathsGroup = el('div', 'dp-crew dp-deaths', fewer, deathCount, more, reset);
  deathsGroup.setAttribute('role', 'group');
  deathsGroup.setAttribute('aria-labelledby', 'dp-deaths-label');
  const deathsLabel = el('span', 'dp-label', 'Deaths');
  deathsLabel.id = 'dp-deaths-label';

  // Frays are played in order, so every fray up to doneUpTo is done and hidden, putting the next one
  // near the top. Marking a fray done marks the ones before it too; undoing one undoes the ones after.
  // The lair is never hidden, since nothing comes after it. Not saved, like deaths.
  let doneUpTo = 1;
  const doneButtons = [2, 3, 4, 5].map((fray) => {
    const b = el('button', '', String(fray));
    b.type = 'button';
    b.setAttribute('aria-label', `Before fray ${fray}`);
    b.addEventListener('click', () => {
      doneUpTo = fray <= doneUpTo ? fray - 1 : fray;
      render();
    });
    return b;
  });
  const doneGroup = el('div', 'dp-crew', ...doneButtons);
  doneGroup.setAttribute('role', 'group');
  doneGroup.setAttribute('aria-labelledby', 'dp-done-label');
  const doneLabel = el('span', 'dp-label', 'Frays done');
  doneLabel.id = 'dp-done-label';

  const timeInputs = new Map<TimeId, HTMLInputElement>();
  const consecutiveInputs = new Map<TimeId, HTMLInputElement>();
  const timeFields = TIME_FIELDS.map(({ id, label, def }) => {
    const timing = (consecutive: boolean) => {
      // Preserve existing timings for both contexts until the player edits them separately.
      const key = consecutive && id !== 'single' ? `time-consecutive-${id}` : `time-${id}`;
      const value = store.get(key) ?? store.get(`time-${id}`) ?? String(def);
      // Save the migrated value once; later edits to Starting must not fill an unused Consecutive time.
      store.set(key, value);
      const input = numberInput(`dp-${id}${consecutive ? '-consecutive' : ''}`, value, 1, 300, 'off');
      const context = consecutive ? 'Consecutive' : 'Starting';
      input.setAttribute('aria-label', id === 'single' ? `${label} time in seconds` : `${label} ${context.toLowerCase()} time in seconds`);
      input.addEventListener('input', () => { store.set(key, input.value); render(); });
      (consecutive ? consecutiveInputs : timeInputs).set(id, input);
      return el('td', '', input);
    };
    const name = el('th', '', label);
    name.scope = 'row';
    const cells = id === 'single' ? [timing(true)] : [timing(false), timing(true)];
    if (id === 'single') cells[0].colSpan = 2;
    return el('tr', '', name, ...cells);
  });
  const timeHeaders = ['Combo', 'Starting (s)', 'Consecutive (s)'].map((text) => {
    const header = el('th', '', text);
    header.scope = 'col';
    return header;
  });
  const timingTable = el('table', 'dp-timing-table',
    el('thead', '', el('tr', '', ...timeHeaders)), el('tbody', '', ...timeFields));
  timingTable.setAttribute('aria-label', 'Combo timings in seconds');

  const leave = numberInput('dp-leave', store.get('leave') ?? '0', 0, 200);
  const leaveLabel = el('label', '', 'Default');
  leaveLabel.htmlFor = leave.id;
  leave.addEventListener('input', () => { store.set('leave', leave.value); render(); });
  const targetInputs = new Map<number, HTMLInputElement>();
  const targetFields = [2, 3, 4, 5, 6].map((fray) => {
    const input = numberInput(`dp-leave-${fray}`, store.get(`leave-${fray}`) ?? '', 0, 200);
    input.setAttribute('aria-label', `Enemies left ${fray === 6 ? 'before the lair' : `before fray ${fray}`}`);
    input.title = 'Blank uses Default';
    input.addEventListener('input', () => { store.set(`leave-${fray}`, input.value); render(); });
    targetInputs.set(fray, input);
    const label = el('label', '', fray === 6 ? 'Lair' : `Fray ${fray}`);
    label.htmlFor = input.id;
    return el('div', 'dp-field', label, input);
  });
  const targets = el('fieldset', 'dp-targets',
    el('legend', 'dp-label', 'Enemies left'),
    el('div', 'dp-row', el('div', 'dp-field', leaveLabel, leave), ...targetFields));

  const compact = el('input');
  compact.type = 'checkbox';
  compact.id = 'dp-compact';
  compact.checked = store.get('compact') === '1';
  compact.addEventListener('change', () => { store.set('compact', compact.checked ? '1' : '0'); render(); });
  const within = numberInput('dp-within', store.get('within') ?? '5', 0, 60);
  within.setAttribute('aria-label', 'Seconds slower than the fastest line');
  within.addEventListener('input', () => { store.set('within', within.value); render(); });
  const compactLabel = el('label', 'dp-check', compact, 'Compact: hide the steps, and lines more than ');
  compactLabel.htmlFor = compact.id;
  const short = el('input');
  short.type = 'checkbox';
  short.id = 'dp-short-notation';
  short.checked = store.get('short-notation') === '1';
  short.addEventListener('change', () => { store.set('short-notation', short.checked ? '1' : '0'); render(); });
  const shortLabel = el('label', 'dp-check', short, 'Short notation');
  shortLabel.htmlFor = short.id;

  const boochNeedsScore = el('input');
  boochNeedsScore.type = 'checkbox';
  boochNeedsScore.id = 'dp-booch-needs-score';
  boochNeedsScore.checked = store.get('booch-needs-score') === '1';
  boochNeedsScore.addEventListener('change', () => {
    store.set('booch-needs-score', boochNeedsScore.checked ? '1' : '0');
    render();
  });
  const boochLabel = el('label', 'dp-check', boochNeedsScore, 'Booch gives 3-2-1 only after a scoring board');
  boochLabel.htmlFor = boochNeedsScore.id;

  const crewLabel = el('span', 'dp-label', 'Crew size');
  crewLabel.id = 'dp-crew-label';
  const controls = el(
    'section',
    'dp-controls',
    el('div', 'dp-field', crewLabel, crewGroup),
    timingTable,
    el('p', 'dp-hint', 'Starting: fresh session or after a Booch. Consecutive: dirty board. Blank timings are not used.'),
    boochLabel,
    el('div', 'dp-check', compactLabel, within, ' s slower than the fastest'),
    shortLabel,
    // Last, so it's nearest the frays when a player scrolls back up mid-run.
    targets,
    el('div', 'dp-row', el('div', 'dp-field', deathsLabel, deathsGroup), el('div', 'dp-field', doneLabel, doneGroup)),
  );
  controls.setAttribute('aria-label', 'Settings');

  const frays = el('div', 'dp-frays');
  const frayViews = [2, 3, 4, 5, 6].map((fray) => {
    const heading = el('div', 'dp-fray-head',
      el('h2', '', fray === 6 ? 'Before the lair' : `Before fray ${fray}`));
    const details = el('div', 'dp-fray-head dp-fray-meta');
    const options = el('div', 'dp-lines');
    const card = el('section', 'dp-fray', heading, details, options);
    frays.append(card);
    return { fray, card, details, options };
  });
  const back = el('a', 'back', '← All puzzles');
  back.href = '#/';

  const dismissWarning = el('button', 'dp-warning-close', '×');
  dismissWarning.type = 'button';
  dismissWarning.setAttribute('aria-label', 'Dismiss scaling warning');
  const scalingWarning = el('aside', 'dp-warning',
    el('div', 'dp-warning-copy',
      el('h2', '', 'I think the scaling for runs larger than 6 people is solved'),
      el('p', '', 'Each pirate above 6 now counts as 0.6 for fray scaling (7 pirates use 6.6). This still needs confirmation.')),
    dismissWarning);
  scalingWarning.setAttribute('aria-label', 'Fray scaling warning');
  // Dismiss only this page instance so the warning returns on refresh.
  dismissWarning.addEventListener('click', () => scalingWarning.remove());

  app.replaceChildren(
    el('header', 'bar', back, el('h1', '', 'Solo Dnav Planner')),
    el(
      'main',
      'dp',
      scalingWarning,
      el('p', 'dp-lede', 'Find the quickest way to clear each Dennav solo using the time it takes you to clear constellations.'),
      controls,
      rules(),
      frays,
    ),
    el('footer', 'about', el('p', 'credits', 'Based on Puzzle Pirates, created by Three Rings Design and now operated by Grey Havens.')),
  );

  function render(): void {
    if (!frays.isConnected) return;
    crewButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(CREWS[i] === crew)));
    // At least one pirate is left standing to navigate.
    deaths = Math.min(Math.max(0, deaths), crew - 1);
    deathCount.textContent = String(deaths);
    fewer.disabled = deaths === 0;
    reset.disabled = deaths === 0 && doneUpTo === 1;
    more.disabled = deaths >= crew - 1;
    doneButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i + 2 <= doneUpTo)));
    const times = { single: -1, consecutive: {} } as Times & { consecutive: Partial<Record<TimeId, number>> };
    for (const [id, input] of timeInputs) {
      const value = Number.parseInt(input.value, 10);
      times[id] = value > 0 ? value : -1;
    }
    for (const [id, input] of consecutiveInputs) {
      const value = Number.parseInt(input.value, 10);
      times.consecutive[id] = value > 0 ? value : -1;
    }
    const planOptions = { boochNeedsScore: boochNeedsScore.checked };
    const slack = Math.max(0, Number(within.value) || 0);
    frays.classList.toggle('compact', compact.checked);
    frays.classList.toggle('short-notation', short.checked);
    const generalLeave = Math.max(0, Number.parseInt(leave.value, 10) || 0);
    for (const { fray, card, details, options } of frayViews) {
      const input = targetInputs.get(fray)!;
      input.placeholder = String(generalLeave);
      const enemiesLeft = input.value === '' ? generalLeave : Math.max(0, Number.parseInt(input.value, 10) || 0);
      const w = wave(crew, fray, deaths, enemiesLeft);
      const lines = addBingoFinishes(plan(w.need, times, 3, planOptions), w.need, times, w.time);
      details.replaceChildren(
        meta(`${w.wolves.toFixed(2)}`, ` werewolves of Dnav (you fight ${w.shown.join(' or ')})`),
        meta(points(w.need), ` of ${points(w.total)} points ${enemiesLeft ? `to leave at most ${enemiesLeft}` : 'to clear'}`, true),
        meta(mmss(w.time), ' Dnav time'),
      );
      options.replaceChildren();
      const fastest = lines[0]?.t ?? 0;
      if (!lines.length || fastest > w.time) {
        const most = mostWithin(w.time, times, planOptions);
        options.append(most
          ? shortCard(most, w.total, w.need, w.time, enemiesLeft, short.checked)
          : el('p', 'dp-note', TIME_FIELDS.some(({ id }) => id !== 'booch' && (times[id] > 0 || (times.consecutive[id] ?? -1) > 0))
            ? 'None of the moves you\u2019ve timed fit in the time.'
            : 'Enter how long your moves take above to see the fastest lines.'));
      } else {
        groupStrategies(lines.filter((line) => line.t <= w.time)).forEach(({ line, bingo, sharedSteps }, i) => {
          const card = bingo
            ? branchCard(line, bingo, sharedSteps, fastest, w.total, w.time, short.checked)
            : lineCard(line, i === 0, fastest, w.total, w.time, short.checked);
          card.hidden = compact.checked && Math.min(line.t, bingo?.t ?? Infinity) > fastest + slack;
          options.append(card);
        });
      }
      card.hidden = fray <= doneUpTo;
    }
  }
  render();
}

function meta(value: string, rest: string, extra = false): HTMLElement {
  return el('span', `dp-meta${extra ? ' extra' : ''}`, el('b', '', value), rest);
}

function lineLabel(line: Line, short: boolean, branchAt?: number): HTMLElement {
  const full = lineName(line);
  const label = el('span', 'dp-line-name');
  label.title = full;
  label.setAttribute('aria-label', full);
  const append = (target: HTMLElement, start: number, stop: number) => {
    const text = lineName({ ...line, steps: line.steps.slice(start, stop) });
    const parts = short && line.steps.length ? compactLine(line, start, stop)
      : text.split(', ').map((text) => ({ text, title: text, booch: text === 'Booch' }));
    parts.forEach((part, i) => {
      if (i) target.append(short ? ' ' : ', ');
      const token = el('span', `dp-move${part.booch ? ' dp-booch' : ''}`, part.text);
      token.title = short ? `${part.title}. Planned order: ${full}` : part.title;
      target.append(token);
    });
  };
  if (branchAt !== undefined) {
    if (branchAt > 0) {
      const shared = el('span', 'dp-branch-shared');
      append(shared, 0, branchAt);
      label.append(shared, short ? ' ' : ', ');
    }
    const tail = el('span', 'dp-branch-tail');
    append(tail, branchAt, line.steps.length);
    label.append(tail);
  } else {
    append(label, 0, line.steps.length);
  }
  return label;
}

function branchCard(fallback: Line, bingo: Line, shared: number, fastest: number, total: number, time: number, short: boolean): HTMLElement {
  const card = el('div', `dp-line dp-branches${fallback.special || bingo.special ? ' special' : ''}${Math.min(fallback.t, bingo.t) === fastest ? ' best' : ''}`);
  for (const line of [fallback, bingo]) {
    const row = lineCard(line, line.t === fastest, fastest, total, time, short, shared);
    row.className = 'dp-branch-row';
    card.append(row);
  }
  return card;
}

function lineCard(line: Line, best: boolean, fastest: number, total: number, time: number, short: boolean, branchAt?: number): HTMLElement {
  const tag = best
    ? el('span', 'dp-tag fast', `Fastest, ${mmss(line.t)}`)
    : el('span', 'dp-tag', `${mmss(line.t)}, ${line.t - fastest} s slower`);
  return el(
    'div',
    `dp-line${best ? ' best' : ''}${line.special ? ' special' : ''}`,
    el('div', 'dp-line-top', lineLabel(line, short, branchAt), tag),
    stepsTable(line, total, short),
    el('div', `dp-spare ${leftClass(time - line.t)}`, `Done at ${mmss(line.t)} with ${mmss(time - line.t)} left`),
  );
}

/** A wave that can't be cleared in time: the most points one pirate can score before the Dnav ends. */
function shortCard(line: Line, total: number, need: number, time: number, enemiesLeft: number, short: boolean): HTMLElement {
  const left = Math.max(0, total - line.pts);
  const wolvesLeft = Math.floor(left / 200 + 0.5);
  return el(
    'div',
    'dp-line short',
    el('div', 'dp-line-top', lineLabel(line, short), el('span', 'dp-tag late', `Can’t ${enemiesLeft ? 'reach target' : 'clear'} in ${mmss(time)}`)),
    stepsTable(line, total, short),
    el('div', 'dp-spare short', `Most in ${mmss(time)}: ${points(line.pts)} points, ${points(need - line.pts)} short. The bar ends at ${(100 * left / total).toFixed(0)}% with ${wolvesLeft} ${wolvesLeft === 1 ? 'werewolf' : 'werewolves'} left.`),
  );
}

function stepsTable(line: Line, total: number, short: boolean): HTMLElement {
  const rows = line.steps.map((step) => {
    const left = Math.max(0, total - step.pts);
    const move = el('td', step.move === 'Booch' ? 'dp-booch' : '',
      short ? shortMove(step.move) + (step.what.match(/ \d+$/)?.[0] ?? '') : step.what);
    move.title = step.what;
    return el(
      'tr',
      '',
      move,
      el('td', '', mmss(step.t)),
      el('td', '', points(step.pts)),
      el('td', '', `${(100 * left / total).toFixed(0)}%`),
      el('td', '', String(Math.floor(left / 200 + 0.5))),
    );
  });
  const head = el('tr', '', ...['Move', 'At', 'Points', 'Bar', 'Wolves'].map((h) => el('th', '', h)));
  return el('div', 'dp-steps-wrap', el('table', 'dp-steps', el('thead', '', head), el('tbody', '', ...rows)));
}

function rules(): HTMLElement {
  const code = (text: string) => el('code', '', text);
  const p = (...parts: (Node | string)[]) => el('p', '', ...parts);
  const boards = [START_BOARD, BOOCH_BOARD, TRIPLE_BOARD];
  const boardName = (board: number) => (board === START_BOARD ? '1-2-1' : board === BOOCH_BOARD ? '3-2-1' : '4-2-1');
  const rows: [string, (board: number) => string, number][] = [
    ['Booch', () => '0', BOOCH_BOARD],
    ['Single', (b) => points(b), BOOCH_BOARD],
    ['Double', (b) => points(2 * b), BOOCH_BOARD],
    ['Triple', (b) => points(3 * b), TRIPLE_BOARD],
    ['Bingo', (b) => points(4 * b), TRIPLE_BOARD],
    ['Donkey', (b) => points(5 * b), TRIPLE_BOARD],
    ['Vegas', (b) => points(6 * b), TRIPLE_BOARD],
  ];
  const table = el(
    'table',
    'dp-steps dp-values',
    el('thead', '', el('tr', '', ...['Clear', ...boards.map((b) => `On ${boardName(b)}`), 'Leaves'].map((h) => el('th', '', h)))),
    el('tbody', '', ...rows.map(([name, score, leaves]) =>
      el('tr', '', el('td', '', name), ...boards.map((b) => el('td', '', score(b))), el('td', '', boardName(leaves))))),
  );
  const notation = el('table', 'dp-steps dp-values dp-notation',
    el('thead', '', el('tr', '', el('th', '', 'Notation'), el('th', '', 'Meaning'))),
    el('tbody', '', ...[
      ['B', 'Booch (red)'], ['CS', 'Cascade single'], ['S', 'Finishing single'],
      ['D', 'Double'], ['T', 'Triple'], ['Bg', 'Bingo'], ['Dk', 'Donkey'], ['V', 'Vegas'],
      ['3T', '3 Triples'],
    ].map(([symbol, meaning]) => {
      const token = code(symbol);
      if (symbol === 'B') token.classList.add('dp-booch');
      return el('tr', '', el('td', '', token), el('td', '', meaning));
    })));
  return el(
    'details',
    'dp-rules',
    el('summary', '', 'About this sheet'),
    el('h3', '', 'Notation'),
    el('div', 'dp-steps-wrap', notation),
    p('A number before a move is how many to play: ', code('3T'), ' means 3 Triples.'),
    p('In ', code('TB'), ' groups, the first number is the total number of clears, and the number in brackets is exactly how many are Bingos. ', code('2TB(1)'), ' means 1 Triple and 1 Bingo; ', code('3TB(1)'), ' means 2 Triples and 1 Bingo.'),
    p('A mixed Triple/Bingo group can be played in any order. Order-sensitive openers stay separate. The step table and hover text retain the planned order.'),
    p('Paired rows are one plan with alternative finishes. The highlighted Bingo can replace the highlighted Triple–Single finish when available.'),
    el('h3', '', 'Scoring'),
    p('Every Dnav starts on a 1-2-1 board. Each clear leaves a 3-2-1 or a 4-2-1 board, and what the next clear scores depends on which board it’s played on.'),
    el('div', 'dp-steps-wrap', table),
    p('A Booch scores nothing and resets to a 3-2-1 board. With “Booch gives 3-2-1 only after a scoring board” enabled, an opening Booch keeps the 1-2-1 board and is omitted from plans. Starting timings apply at the session start and after any Booch; consecutive timings apply after a scoring move, including a Booch from that dirty board. Bingo, Donkey and Vegas can be played directly or after a Booch.'),
    p('A cascade single is slower, because you set up the board to keep playing, but can go anywhere. A finishing single can end any board, uses the same timing on fresh and dirty boards, and only ever ends a line.'),
    p('Each werewolf is worth ', code('200'), ' points. The werewolves left are rounded to the nearest whole werewolf, so you never need to clear the last half of one: once less than ', code('100'), ' points are left, the count rounds to 0 and the wave is cleared.'),
    p('Wave size is 200 × pack × werewolf share, unrounded, where pack = scaling crew × 1.3', el('sup', '', 'fray − 1'), ' and share = 0.4 + 0.1 × fray. Scaling crew is max(crew, 4) up to 6 pirates, then 6 + 0.6 × (crew − 6). The game rounds the pack, partly at random, to decide how many werewolves you fight, so that number can be one off. The Dnav you need always uses the unrounded size.'),
    p('The Dnav lasts 2:00 before fray 2. After that it lasts 2:00 + 3:00 \u00d7 survivors \u00f7 crew, so 5:00 if nobody has died. Set Deaths at the top to plan with less time.'),
    p('Enemies left is the most you want remaining. A blank fray box uses the general value; 0 overrides it to clear that wave. Faster lines can remove extra enemies. Each fray shows up to three of the fastest different lines, or the most you can score if you can\u2019t reach the target in time.'),
  );
}
