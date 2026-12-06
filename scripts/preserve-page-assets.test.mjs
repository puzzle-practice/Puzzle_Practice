import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preservePageAssets } from './preserve-page-assets.mjs';

const temporary = [];
afterEach(async () => {
  for (const path of temporary.splice(0)) await rm(path, { recursive: true, force: true });
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'puzzle-page-assets-'));
  temporary.push(root);
  const cache = join(root, 'cache');
  const build = async (name, assets) => {
    const directory = join(root, name);
    await mkdir(join(directory, 'assets'), { recursive: true });
    await writeFile(join(directory, 'index.html'), name);
    await writeFile(join(directory, 'voyage-records.json'), name);
    for (const [file, body] of Object.entries(assets)) await writeFile(join(directory, 'assets', file), body);
    return directory;
  };
  return { cache, build };
}

describe('deployment asset retention', () => {
  it('keeps an open tab’s old chunks, dependencies and media after another build', async () => {
    const { cache, build } = await fixture();
    const first = await build('first', { 'puzzle-old.js': "import './shared-old.js'", 'shared-old.js': "export const art = './art-old.png'", 'art-old.png': 'old art' });
    await preservePageAssets(first, cache);
    const second = await build('second', { 'puzzle-new.js': 'new puzzle', 'art-new.png': 'new art' });
    await preservePageAssets(second, cache);
    expect((await readdir(join(second, 'assets'))).sort()).toEqual(['art-new.png', 'art-old.png', 'puzzle-new.js', 'puzzle-old.js', 'shared-old.js']);
    expect(await readFile(join(second, 'assets', 'shared-old.js'), 'utf8')).toContain('art-old.png');
    expect(await readFile(join(second, 'index.html'), 'utf8')).toBe('second');
    expect(await readFile(join(second, 'voyage-records.json'), 'utf8')).toBe('second');
  });

  it('bounds retention while keeping assets shared with a newer build', async () => {
    const { cache, build } = await fixture();
    await preservePageAssets(await build('first', { 'first.js': 'old', 'shared.png': 'art' }), cache, 2);
    await preservePageAssets(await build('second', { 'second.js': 'middle', 'shared.png': 'art' }), cache, 2);
    const third = await build('third', { 'third.js': 'latest' });
    await preservePageAssets(third, cache, 2);
    expect((await readdir(join(third, 'assets'))).sort()).toEqual(['second.js', 'shared.png', 'third.js']);
    expect((await readdir(join(cache, 'assets'))).sort()).toEqual(['second.js', 'shared.png', 'third.js']);
  });
});
