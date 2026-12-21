import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Read styles directly: Vitest replaces CSS imports with empty modules.
const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
const declarations = selector => Object.fromEntries(rules.flatMap(([, selectors, body]) =>
  selectors.replace(/\/\*[\s\S]*?\*\//g, '').split(',').some(value => value.trim() === selector)
    ? [...body.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)].map(match => [match[1], match[2].trim()]) : []));
const dark = declarations(':root');
const themes = { dark, light: { ...dark, ...declarations(":root[data-theme='light']") } };
const resolve = (value, palette) => value.replace(/var\((--[\w-]+)\)/g, (_, key) => resolve(palette[key], palette));
const rgba = value => {
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    return [...(hex.length === 3 ? [...hex].map(v => v + v) : hex.match(/../g)).map(v => parseInt(v, 16)), 1];
  }
  const channels = value.match(/[\d.]+/g).map(Number);
  return [...channels.slice(0, 3), channels[3] ?? 1];
};
const colour = (value, palette) => rgba(resolve(value, palette));
const over = (foreground, background, opacity = foreground[3]) =>
  [...foreground.slice(0, 3).map((value, i) => value * opacity + background[i] * (1 - opacity)), 1];
const luminance = rgb => {
  const [r, g, b] = rgb.slice(0, 3).map(v => v / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (foreground, background) => {
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};
const surfaces = ['--bg', '--surface', '--surface-2', '--surface-hover'];
const textColours = ['--text', '--muted', '--faint', '--accent', '--gold', '--warning', '--timer-warning',
  '--danger', '--record-beaten', '--success', '--negative', '--evidence', '--planner-warning'];

for (const [name, palette] of Object.entries(themes)) describe(`${name} theme contrast`, () => {
  const c = value => colour(value, palette);
  const check = (foreground, background, minimum, label) =>
    expect(contrast(foreground, background), label).toBeGreaterThanOrEqual(minimum);

  it('keeps shared text, secondary text and statuses readable on all shared surfaces', () => {
    for (const token of textColours) for (const surface of surfaces) {
      check(c(palette[token]), c(palette[surface]), 4.5, `${token} on ${surface}`);
    }
  });

  it('keeps page text readable where both background gradients are strongest', () => {
    const background = over(c(palette['--accent-wash']), over(c(palette['--page-glow']), c(palette['--bg'])));
    for (const token of textColours) check(c(palette[token]), background, 4.5, token);
  });

  it('keeps placeholders readable at their actual opacity', () => {
    for (const selector of ['input::placeholder', 'textarea::placeholder']) {
      const style = declarations(selector);
      for (const surface of surfaces) {
        const background = c(palette[surface]);
        check(over(c(style.color), background, Number(style.opacity)), background, 4.5, selector);
      }
    }
  });

  it('keeps selected and hovered primary buttons readable', () => {
    for (const background of ['--accent', '--accent-strong']) {
      check(c(palette['--accent-text']), c(palette[background]), 4.5, background);
    }
  });

  it('keeps warning notices readable', () => {
    for (const background of ['--notice-bg', '--notice-hover']) for (const token of ['--notice-text', '--notice-title']) {
      check(c(palette[token]), c(palette[background]), 4.5, token);
    }
  });

  it('distinguishes active control boundaries, focus rings and slider fills', () => {
    for (const token of ['--border-strong', '--accent', '--range-warning', '--rumble-normal', '--rumble-charged']) {
      for (const surface of surfaces) check(c(palette[token]), c(palette[surface]), 3, `${token} on ${surface}`);
    }
  });

  it('distinguishes slider handles from all coloured tracks', () => {
    for (const track of ['--accent', '--range-warning', '--rumble-normal', '--rumble-charged']) {
      check(c(palette['--slider-outline']), c(palette[track]), 3, track);
    }
  });

  it('distinguishes switch thumbs in both the on and off positions', () => {
    const thumb = c(declarations('.panel-switch::after').background);
    for (const selector of ['.panel-switch', '.panel-switch:checked']) {
      const track = c(declarations(selector).background);
      check(thumb, track, 3, `${selector} thumb`);
      check(track, c(palette['--surface']), 3, `${selector} track`);
    }
  });

  it('keeps record-share text readable without fading it into its table row', () => {
    const style = { ...declarations('.rp-share'), ...declarations('.rp .rp-share') };
    for (const surface of surfaces) {
      const background = c(palette[surface]);
      check(over(c(style.color), background, Number(style.opacity ?? 1)), background, 4.5, surface);
    }
  });

  it('keeps positive and negative statistics readable in the puzzle panel', () => {
    for (const selector of ['.stat-part.is-positive', '.stat-part.is-negative']) {
      for (const surface of surfaces) check(c(declarations(selector).color), c(palette[surface]), 4.5, selector);
    }
  });

  it('uses the selected native colour scheme for date controls', () => {
    const date = declarations('.vr-date');
    expect(date['color-scheme'] === 'inherit' ? name : date['color-scheme']).toBe(name);
    check(c(date.color), c(date.background), 4.5, 'date value');
    check(c(date.border.match(/var\([^)]+\)/)[0]), c(date.background), 3, 'date boundary');
  });
});

describe('fixed duty report colours', () => {
  const palette = { ...dark, ...declarations('.duty-report') };
  const c = value => colour(value, palette);
  const background = c(palette['--duty-bg']);
  const entry = over(c(declarations('.duty-entry').background), background);

  it('keeps names, scores and ratings readable on the entry background', () => {
    for (const token of ['--duty-text', '--duty-rating']) {
      expect(contrast(c(palette[token]), entry), token).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(c(declarations('.duty-rating.is-learning')['--duty-rating']), entry)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps both statistic tones readable on the report and its highlighted entry', () => {
    for (const selector of ['.stat-part.is-positive', '.stat-part.is-negative']) for (const surface of [background, entry]) {
      expect(contrast(c(declarations(selector).color), surface), selector).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the close button and its focus ring visible within either site theme', () => {
    const button = declarations('.duty-close');
    expect(contrast(c(button.color), c(button.background))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c(declarations('.duty-close:focus-visible')['outline-color']), background)).toBeGreaterThanOrEqual(3);
  });
});
