// Open tabs still import the hashed JavaScript and media from the build they first loaded.
// Keep ten builds' assets in the deployment; only the latest HTML and records feed are published.
import { copyFile, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function preservePageAssets(build, cache, keep = 10) {
  const output = join(build, 'assets');
  const stored = join(cache, 'assets');
  const manifest = join(cache, 'builds.json');
  const current = (await readdir(output, { withFileTypes: true })).filter(file => file.isFile()).map(file => file.name);
  let previous;
  try { previous = JSON.parse(await readFile(manifest, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; previous = []; }
  if (!Number.isInteger(keep) || keep < 1 || !Array.isArray(previous) ||
      !previous.every(files => Array.isArray(files) && files.every(file => typeof file === 'string' && file.length > 0 && basename(file) === file && !/[\\/]/.test(file) && file !== '.' && file !== '..'))) {
    throw new Error('Invalid asset retention manifest');
  }
  const builds = [current, ...previous].slice(0, keep);
  const retained = new Set(builds.flat());
  await mkdir(stored, { recursive: true });
  for (const file of current) await copyFile(join(output, file), join(stored, file));
  const latest = new Set(current);
  for (const file of retained) if (!latest.has(file)) await copyFile(join(stored, file), join(output, file));
  for (const file of await readdir(stored)) if (!retained.has(file)) await unlink(join(stored, file));
  await writeFile(manifest, JSON.stringify(builds));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await preservePageAssets(resolve('dist'), resolve('.pages-assets'));
}
