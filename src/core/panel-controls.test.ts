import { afterEach, describe, expect, it, vi } from 'vitest';
import { Group, Panel } from './panel';
import { resetKeys, setKey } from './controls';

/** The session lock synchronizes the old values while abandoning a running game. */
function setup() {
  const elements: TestElement[] = [], syncers: Array<() => void> = [];
  class TestElement extends EventTarget {
    value = ''; checked = false; className = ''; type = ''; children: TestElement[] = [];
    textContent = ''; hidden = false;
    attributes = new Map<string, string>();
    classList = {
      contains: (name: string) => this.className.split(' ').includes(name),
      toggle: (name: string, on: boolean) => {
        this.className = [...this.className.split(' ').filter(value => value && value !== name), ...(on ? [name] : [])].join(' ');
      },
    };
    append(...children: TestElement[]) { this.children.push(...children); }
    replaceChildren(...children: TestElement[]) { this.children = children; }
    querySelector() { return null; }
    setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  }
  vi.stubGlobal('document', { activeElement: null, createElement: () => {
    const element = new TestElement(); elements.push(element); return element;
  } });
  const panel = {
    watch() {}, used() { this.sync(); }, sync() { syncers.forEach(sync => sync()); },
    addSync(sync: () => void) { syncers.push(sync); sync(); },
    beforeChange: vi.fn(() => syncers.forEach(sync => sync())),
  };
  const group = new Group(panel as unknown as Panel, new TestElement() as unknown as HTMLElement);
  return { group, panel, elements };
}

afterEach(() => vi.unstubAllGlobals());

describe('settings edited during a session', () => {
  it('applies the newly selected dropdown value after stopping synchronizes the old selection', () => {
    const { group, panel, elements } = setup(); let selected = 0;
    group.select('Bludgeon', [{ value: 0, label: 'Fists' }, { value: 1, label: 'Hammer' }], () => selected, v => { selected = v; });
    const select = elements.find(e => e.className === 'panel-select')!;
    select.value = '1'; select.dispatchEvent(new Event('change'));
    expect(panel.beforeChange).toHaveBeenCalledOnce();
    expect(selected).toBe(1);
  });

  it('retains the clicked toggle value through the session lock', () => {
    const { group, elements } = setup(); let on = false;
    group.toggle('Furball', () => on, v => { on = v; });
    const input = elements.find(e => e.type === 'checkbox')!;
    input.checked = true; input.dispatchEvent(new Event('change'));
    expect(on).toBe(true);
  });

  it('can change a display toggle without abandoning the running session', () => {
    const { group, panel, elements } = setup(); let on = false;
    group.toggle('Show live bruise chance', () => on, v => { on = v; }, { keepsSession: true });
    const input = elements.find(e => e.type === 'checkbox')!;
    input.checked = true; input.dispatchEvent(new Event('change'));
    expect(on).toBe(true);
    expect(panel.beforeChange).not.toHaveBeenCalled();
  });

  it('can change an artwork dropdown without abandoning the running session', () => {
    const { group, panel, elements } = setup(); let artwork = 'vampirate';
    group.select('Artwork', [{ value: 'vampirate', label: 'Vampirate' }, { value: 'classic', label: 'Classic' }],
      () => artwork, value => { artwork = value; }, { keepsSession: true });
    const select = elements.find(e => e.className === 'panel-select')!;
    select.value = '1'; select.dispatchEvent(new Event('change'));
    expect(artwork).toBe('classic');
    expect(panel.beforeChange).not.toHaveBeenCalled();
  });

  it.each(['number', 'range', 'text'] as const)('retains the new %s value through the session lock', kind => {
    const { group, elements } = setup(); let value: number | string = kind === 'text' ? 'old' : 0;
    if (kind === 'text') group.text('Value', () => String(value), v => { value = v; });
    else group[kind]('Value', () => Number(value), v => { value = v; });
    const input = elements.find(e => e.type === (kind === 'range' ? 'range' : kind === 'number' ? 'number' : 'text'))!;
    input.value = kind === 'text' ? 'new' : '7'; input.dispatchEvent(new Event(kind === 'range' ? 'input' : 'change'));
    expect(value).toBe(kind === 'text' ? 'new' : 7);
  });
});

describe('keybind warnings', () => {
  const puzzle = 'panel-controls-test';
  afterEach(() => resetKeys(puzzle));

  function controls() {
    const result = setup();
    const panel = Object.assign(result.panel, { controlSettings: { group: () => result.group } });
    Panel.prototype.controls.call(panel as unknown as Panel, puzzle, [
      { id: 'left', label: 'Move left', defaultKey: 'ArrowLeft' },
      { id: 'right', label: 'Move right', defaultKey: 'ArrowRight' },
      { id: 'drop', label: 'Drop', defaultKey: 'Space' },
    ]);
    const inputs = result.elements.filter(element => element.type === 'text');
    const warnings = result.elements.filter(element => element.className === 'panel-input-warning');
    const edit = (index: number, value: string) => {
      inputs[index].value = value;
      inputs[index].dispatchEvent(new Event('change'));
    };
    return { ...result, inputs, warnings, edit };
  }

  it('marks both duplicate boxes, including aliases of a default, then clears both warnings when fixed', () => {
    const { inputs, warnings, edit } = controls();
    expect(inputs.every(input => !input.classList.contains('has-warning'))).toBe(true);
    edit(1, ' LEFT ');
    expect(inputs.slice(0, 2).every(input => input.classList.contains('has-warning'))).toBe(true);
    expect(warnings[0].textContent).toBe('Also used by Move right');
    expect(warnings[1].textContent).toBe('Also used by Move left');
    expect(inputs[0].attributes.get('aria-invalid')).toBe('true');
    expect(inputs[0].attributes.get('aria-describedby')).toBeDefined();
    expect(warnings[2].hidden).toBe(true);
    edit(1, 'd');
    expect(inputs.every(input => !input.classList.contains('has-warning'))).toBe(true);
    expect(warnings.every(warning => warning.hidden)).toBe(true);
    expect(inputs[0].attributes.get('aria-invalid')).toBe('false');
  });

  it('keeps cleared boxes empty, warns for each unset key, and restores the defaults', () => {
    const { elements, inputs, warnings, edit, panel } = controls();
    edit(0, ''); edit(1, '   ');
    expect(inputs.slice(0, 2).map(input => input.value)).toEqual(['', '']);
    expect(warnings.slice(0, 2).map(warning => warning.textContent)).toEqual(['Keybind unset', 'Keybind unset']);
    expect(inputs.slice(0, 2).every(input => input.classList.contains('has-warning'))).toBe(true);
    elements.find(element => element.textContent === 'Restore defaults')!.dispatchEvent(new Event('click'));
    panel.sync();
    expect(inputs.map(input => input.value)).toEqual(['ArrowLeft', 'ArrowRight', 'Space']);
    expect(warnings.every(warning => warning.hidden)).toBe(true);
  });

  it('shows saved conflicts when the controls open and ignores bindings in other puzzles', () => {
    setKey(puzzle, 'left', 'Spacebar');
    setKey(`${puzzle}-other`, 'right', 'ArrowRight');
    const { inputs, warnings } = controls();
    expect(inputs.map(input => input.classList.contains('has-warning'))).toEqual([true, false, true]);
    expect(warnings[0].textContent).toBe('Also used by Drop');
    resetKeys(`${puzzle}-other`);
  });

  it.each([
    [' ', 'Space'], ['ArrowLeft', 'ArrowLeft'], ['Enter', 'Enter'], ['Escape', 'Escape'],
    ['Control', 'Ctrl'], ['Shift', 'Shift'], ['Backspace', 'Backspace'], ['Delete', 'Delete'], ['F5', 'F5'], ['q', 'Q'],
  ])('captures %j directly as %s and supports clearing it', (key, label) => {
    const { elements, inputs, warnings, panel } = controls();
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key });
    inputs[0].dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(inputs[0].value).toBe(label);
    expect(panel.beforeChange).toHaveBeenCalledOnce();
    elements.find(element => element.className.includes('panel-keybind-clear'))!.dispatchEvent(new Event('click'));
    expect(inputs[0].value).toBe('');
    expect(warnings[0].textContent).toBe('Keybind unset');
  });

  it('lets Tab move focus and ignores repeated or composing key presses', () => {
    const { inputs, panel } = controls();
    for (const props of [{ key: 'Tab' }, { key: 'q', repeat: true }, { key: 'q', isComposing: true }]) {
      const event = Object.assign(new Event('keydown', { cancelable: true }), props);
      inputs[0].dispatchEvent(event);
    }
    expect(inputs[0].value).toBe('ArrowLeft');
    expect(panel.beforeChange).not.toHaveBeenCalled();
  });
});
