import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

/** Models file commits, missing files and failed reads without touching the user's filesystem. */
function directory() {
  const files = new Map<string, Blob>();
  const writes: string[] = [];
  let readFailure = false;
  const getDirectory = (prefix: string): FileSystemDirectoryHandle => ({
    name: 'test-backups',
    async *values() {
      const entries = new Set([...files.keys()].filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length).split('/')[0]));
      for (const name of entries) {
        if (files.has(prefix + name)) yield { name, kind: 'file', getFile: async () => files.get(prefix + name)! };
        else yield Object.assign(getDirectory(prefix + name + '/'), { name, kind: 'directory' });
      }
    },
    async getDirectoryHandle(name: string) { return getDirectory(prefix + name + '/'); },
    async removeEntry(name: string, options?: { recursive?: boolean }) {
      const key = prefix + name;
      const matches = [...files.keys()].filter((file) => file === key || (options?.recursive && file.startsWith(key + '/')));
      if (!matches.length) throw new DOMException('Missing', 'NotFoundError');
      for (const file of matches) files.delete(file);
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      const key = prefix + name;
      if (readFailure && !options?.create) throw new DOMException('Cannot read backup', 'NotReadableError');
      if (!files.has(key) && !options?.create) throw new DOMException('Missing', 'NotFoundError');
      return {
        async getFile() { return files.get(key)!; },
        async createWritable() {
          let next: Blob;
          return {
            async write(data: string | Blob) { next = data instanceof Blob ? data : new Blob([data]); },
            async close() { files.set(key, next); writes.push(key); },
            async abort() {},
          };
        },
      };
    },
  } as unknown as FileSystemDirectoryHandle);
  return { root: getDirectory(''), files, writes, failReads: () => { readFailure = true; } };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  for (const storage of ['localStorage', 'sessionStorage']) {
    const values = new Map<string, string>();
    vi.stubGlobal(storage, {
      get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
  }
  const events = new EventTarget();
  Object.assign(events, { setTimeout, clearTimeout });
  vi.stubGlobal('window', events);
  vi.stubGlobal('navigator', { storage: {} });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function saveRun(at: number, puzzle = 'forage') {
  const { encodeReplayBlob, replayMetadata } = await import('./replay');
  const { saveReplayFile } = await import('./replay-storage');
  const tape = { format: 'puzzle-practice-replay' as const, version: 1 as const, puzzle,
    at, duration: 20, result: 'Score ' + at, settings: {}, seed: {}, steps: [10, 20], frames: [] };
  const blob = await encodeReplayBlob(tape);
  return { metadata: await saveReplayFile({ metadata: replayMetadata(tape, blob.size), blob }), blob };
}

describe('binary replay backups', () => {
  it.each(['replays', 'scores', 'settings'] as const)('deletes only %s and preserves other categories after startup', async (category) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    Object.assign(window, { setTimeout, clearTimeout });
    const browser = directory();
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => browser.root } });
    const { Store, exportAll } = await import('./storage');
    const store = new Store('forage');
    store.set('settings', { mode: 'chaos' });
    new Store('global').set('profile', { name: 'Keep Me' });
    store.addHistory('normal', { score: 7 });
    store.set('replays', [{ puzzle: 'forage', at: 1 }]);
    localStorage.setItem('puzzle-practice:deleted', '["keep-deletion-mark"]');
    localStorage.setItem('unrelated', 'keep');
    sessionStorage.setItem('unrelated', 'keep');
    const first = await saveRun(1), second = await saveRun(2);
    const { deleteReplayFile, listReplayFiles } = await import('./replay-storage');
    await deleteReplayFile(second.metadata.id); // This older run exists only in the browser archive.
    const data = JSON.parse(exportAll()).data;
    data['puzzle-practice:forage:history:normal'].push({ at: 111, score: 8 });
    browser.files.set('puzzle-practice-backup.json', new Blob([JSON.stringify({ puzzlePractice: 2, data, replays: [first.metadata, second.metadata] })]));
    browser.files.set('replays/forage-1.json.gz', first.blob);
    browser.files.set('replays/forage-2.json.gz', second.blob);
    const backups = await import('./data-backups');
    const summary = await backups.getSavedDataSummary(category);
    expect(summary).toMatchObject({ replays: category === 'replays' ? 2 : 0,
      scores: category === 'scores' ? 2 : 0, settings: category === 'settings' ? 2 : 0 });
    expect(summary.bytes).toBeGreaterThan(0);
    expect(summary.bytes).toBeLessThan((await backups.getSavedDataSummary()).bytes);
    await backups.clearSavedDataCategory(category);
    expect(localStorage.getItem('unrelated')).toBe('keep');
    expect(sessionStorage.getItem('unrelated')).toBe('keep');
    expect(localStorage.getItem('puzzle-practice:deleted')).toBe('["keep-deletion-mark"]');
    expect(store.history('normal')).toHaveLength(category === 'scores' ? 0 : 1);
    expect(store.sessionHistory('normal')).toHaveLength(category === 'scores' ? 0 : 1);
    expect(store.get('settings', null)).toEqual(category === 'settings' ? null : { mode: 'chaos' });
    expect(await listReplayFiles()).toHaveLength(category === 'replays' ? 0 : 1);
    expect(browser.files.has('replays/forage-2.json.gz')).toBe(category !== 'replays');
    const manifest = JSON.parse(await browser.files.get('puzzle-practice-backup.json')!.text());
    expect(manifest.replays).toHaveLength(category === 'replays' ? 0 : 2);
    expect(manifest.data['puzzle-practice:forage:history:normal']?.length ?? 0).toBe(category === 'scores' ? 0 : 2);
    expect(manifest.data['puzzle-practice:global:profile']).toEqual(category === 'settings' ? undefined : { name: 'Keep Me' });
    vi.resetModules();
    const fresh = await import('./data-backups');
    await fresh.initializeDataBackups();
    expect(await fresh.getSavedDataSummary()).toMatchObject({ replays: category === 'replays' ? 0 : 2,
      scores: category === 'scores' ? 0 : 2, settings: category === 'settings' ? 0 : 2 });
  });

  it('previews unique replay/score counts and the size of every browser copy without changing data', async () => {
    const browser = directory();
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => browser.root } });
    const { Store, exportAll } = await import('./storage');
    const { replayStorageInventory } = await import('./replay-storage');
    new Store('global').set('profile', { name: 'Pirate' });
    const store = new Store('forage');
    store.set('settings', { mode: 'normal' });
    store.addHistory('normal', { score: 7 });
    store.set('replays', [{ puzzle: 'forage', at: 1 }, { puzzle: 'forage', at: 3 }]);
    localStorage.setItem('unrelated', 'keep');
    sessionStorage.setItem('unrelated', 'keep');
    const first = await saveRun(1), second = await saveRun(2);
    const data = JSON.parse(exportAll()).data;
    data['puzzle-practice:forage:history:normal'].push({ at: 111, score: 8 });
    data['puzzle-practice:global:controls'] = { pause: 'Escape' };
    const manifest = new Blob([JSON.stringify({ puzzlePractice: 2, data, replays: [first.metadata, second.metadata] })]);
    browser.files.set('puzzle-practice-backup.json', manifest);
    browser.files.set('replays/forage-1.json.gz', first.blob);
    browser.files.set('replays/forage-2.json.gz', second.blob);
    browser.files.set('replays/orphan.json.gz', new Blob(['orphan']));
    browser.files.set('unrelated.txt', new Blob(['keep']));
    const stringBytes = (storage: Storage) => Array.from({ length: storage.length }, (_, i) => storage.key(i)!)
      .filter((key) => key.startsWith('puzzle-practice'))
      .reduce((sum, key) => sum + 2 * (key.length + storage.getItem(key)!.length), 0);
    const bytes = stringBytes(localStorage) + stringBytes(sessionStorage) + (await replayStorageInventory()).bytes +
      manifest.size + first.blob.size + second.blob.size + 6;
    const before = JSON.parse(exportAll()).data, files = [...browser.files.entries()];
    const { getSavedDataSummary } = await import('./data-backups');
    expect(await getSavedDataSummary()).toEqual({ replays: 4, scores: 2, settings: 3, bytes });
    expect(JSON.parse(exportAll()).data).toEqual(before);
    expect([...browser.files.entries()]).toEqual(files);
    expect(browser.writes).toEqual([]);
  });

  it('previews empty storage and surfaces unreadable archives rather than showing incomplete totals', async () => {
    const { getSavedDataSummary } = await import('./data-backups');
    expect(await getSavedDataSummary()).toEqual({ replays: 0, scores: 0, settings: 0, bytes: 0 });
    const browser = directory();
    browser.failReads();
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => browser.root } });
    await expect(getSavedDataSummary()).rejects.toThrow('Cannot read backup');
  });

  it('clears browser archives, pending saves and remembered folders without touching PC backups', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    Object.assign(window, { setTimeout, clearTimeout });
    const browser = directory();
    const pc = directory();
    Object.assign(pc.root, { queryPermission: async () => 'granted' });
    // Real directory handles are structured-cloneable; this in-memory stand-in contains methods.
    const clone = globalThis.structuredClone;
    vi.spyOn(globalThis, 'structuredClone').mockImplementation((value, options) =>
      value && typeof value === 'object' && 'handle' in value && value.handle === pc.root ? value : clone(value, options));
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => browser.root } });
    const backups = await import('./data-backups');
    const db = await backups.openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('handles', 'readwrite');
      tx.objectStore('handles').put({ handle: pc.root, syncing: true }, 'backup-directory');
      tx.oncomplete = () => resolve();
    });
    db.close();
    const { Store, exportAll } = await import('./storage');
    new Store('forage').set('settings', { mode: 'chaos' });
    await saveRun(1);
    await backups.initializeDataBackups();
    await vi.advanceTimersByTimeAsync(350);
    await backups.exportCompleteBackup();
    expect(backups.getDataBackupStatus().folderSelected).toBe(true);
    const summary = await backups.getSavedDataSummary();
    pc.files.set('replays/pc-only.json.gz', new Blob(['kept in the PC folder']));
    expect(await backups.getSavedDataSummary()).toEqual(summary);
    const pcFiles = [...pc.files.entries()];
    const pcWrites = [...pc.writes];
    browser.files.set('unrelated.txt', new Blob(['keep']));
    const { replayWrites, listReplayFiles, readReplayFile } = await import('./replay-storage');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const pending = replayWrites.run(async () => { await gate; await saveRun(2); });
    const cleared = backups.clearAllSavedData();
    release();
    await pending;
    await cleared;
    await vi.advanceTimersByTimeAsync(1000);
    expect(JSON.parse(exportAll()).data).toEqual({});
    expect(await listReplayFiles()).toEqual([]);
    expect(await readReplayFile({ id: 'forage:1' } as import('./replay-storage').ReplayMetadata)).toBeNull();
    expect([...browser.files.keys()]).toEqual(['unrelated.txt']);
    expect(backups.getDataBackupStatus().folderSelected).toBe(false);
    expect([...pc.files.entries()]).toEqual(pcFiles);
    expect(pc.writes).toEqual(pcWrites);
    const handles = await backups.openHandleDb();
    const saved = await new Promise((resolve) => {
      const request = handles.transaction('handles').objectStore('handles').getAll();
      request.onsuccess = () => resolve(request.result);
    });
    handles.close();
    expect(saved).toEqual([]);
    // A fresh startup must not recover the old manifest or replays.
    vi.resetModules();
    const fresh = await import('./data-backups');
    await fresh.initializeDataBackups();
    expect(JSON.parse(await fresh.exportCompleteBackup())).toMatchObject({ data: {}, replays: [] });
  });

  it('reports a failed reset if the browser archive cannot be removed', async () => {
    const browser = directory();
    browser.root.removeEntry = async () => { throw new DOMException('Blocked', 'NotAllowedError'); };
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => browser.root } });
    const { clearAllSavedData, getDataBackupStatus } = await import('./data-backups');
    await saveRun(1);
    await expect(clearAllSavedData()).rejects.toThrow('Blocked');
    expect(getDataBackupStatus()).toMatchObject({ busy: false, message: 'Some saved data could not be cleared. Please try again.' });
    expect(await (await import('./replay-storage')).listReplayFiles()).toHaveLength(1);
  });

  it('exports archived scores beyond the browser limit using only manifests, even without replay files', async () => {
    const folder = directory();
    const history = Array.from({ length: 1200 }, (_, at) => ({ at, score: at / 10,
      replayAt: at, replayId: '12345678-1234-1234-1234-123456789abc' }));
    folder.files.set('puzzle-practice-backup.json', new Blob([JSON.stringify({ puzzlePractice: 2,
      data: { 'puzzle-practice:distilling:history:Standard:off:50': history }, replays: [] })]));
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => folder.root } });
    const { Store } = await import('./storage');
    new Store('distilling').set('history:Standard:off:50', history.slice(-1000));
    new Store('forage').set('history:normal', [{ at: 1300, score: 7 }]);
    const dbOpen = vi.spyOn(indexedDB, 'open');
    const decompress = vi.fn(() => { throw new Error('Scores must not decompress replays'); });
    vi.stubGlobal('DecompressionStream', decompress);
    const { exportScoreHistory } = await import('./data-backups');
    const exported = JSON.parse(await exportScoreHistory());
    expect(exported.format).toBe('puzzle-practice-scores');
    expect(exported.scores).toHaveLength(1201);
    expect(exported.scores[0]).toMatchObject({ puzzle: 'distilling', at: 0, score: 0,
      replayFileId: 'distilling:0:12345678-1234-1234-1234-123456789abc' });
    expect(exported.scores.at(-1)).toMatchObject({ puzzle: 'forage', score: 7 });
    expect(exported.scores.at(-1).replayFileId).toBeUndefined();
    expect(dbOpen).not.toHaveBeenCalled();
    expect(decompress).not.toHaveBeenCalled();
    expect(folder.writes).toEqual([]);
  });

  it('round-trips every run through portable export/import without storing base64 in localStorage', async () => {
    const { exportCompleteBackup, importCompleteBackup } = await import('./data-backups');
    const { listReplayFiles, readReplayFile } = await import('./replay-storage');
    const { Store } = await import('./storage');
    const store = new Store('forage');
    store.set('settings', { mode: 'chaos' });
    for (let i = 1; i <= 12; i++) await saveRun(i);
    const backup = await exportCompleteBackup();
    const portable = JSON.parse(backup);
    expect(portable.puzzlePractice).toBe(2);
    expect(portable.replays).toHaveLength(12);
    expect(portable.data['puzzle-practice:forage:replays']).toBeUndefined();
    vi.stubGlobal('indexedDB', new IDBFactory());
    expect(await importCompleteBackup(backup)).toBe(13);
    await importCompleteBackup(backup);
    const restored = await listReplayFiles();
    expect(restored).toHaveLength(12);
    const { decodeReplayBlob } = await import('./replay');
    expect((await decodeReplayBlob((await readReplayFile(restored[11]))!))?.at).toBe(1);
    expect(store.get('settings', null)).toEqual({ mode: 'chaos' });
    expect(localStorage.getItem('puzzle-practice:forage:replays')).toBeNull();
  });

  it('serializes a pending replay save, backup import and export without dropping any runs', async () => {
    const { exportCompleteBackup, importCompleteBackup } = await import('./data-backups');
    const { replayWrites, listReplayFiles } = await import('./replay-storage');
    await saveRun(1);
    const original = await exportCompleteBackup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const pending = replayWrites.run(async () => { await gate; await saveRun(2); });
    const imported = importCompleteBackup(original);
    const exported = exportCompleteBackup();
    release();
    await pending;
    await imported;
    expect(JSON.parse(await exported).replays.map((entry: { metadata: { at: number } }) => entry.metadata.at)).toEqual([2, 1]);
    expect(await listReplayFiles()).toHaveLength(2);
  });

  it('rejects corrupt payloads before changing settings or existing replay files', async () => {
    const { exportCompleteBackup, importCompleteBackup } = await import('./data-backups');
    const { Store } = await import('./storage');
    const store = new Store('forage');
    store.set('settings', { mode: 'normal' });
    await saveRun(1);
    const backup = JSON.parse(await exportCompleteBackup());
    backup.data['puzzle-practice:forage:settings'] = { mode: 'chaos' };
    backup.replays[0].data = btoa('\x1f\x8bcorrupt');
    backup.replays[0].metadata.bytes = 9;
    await expect(importCompleteBackup(JSON.stringify(backup))).rejects.toThrow();
    expect(store.get('settings', null)).toEqual({ mode: 'normal' });
    const { listReplayFiles } = await import('./replay-storage');
    expect(await listReplayFiles()).toHaveLength(1);
  });

  it('writes separate gzip files once, then changes only the small manifest on settings saves', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const fs = directory();
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => fs.root } });
    // Capture fake timers, since the browser window stub otherwise retains the real functions.
    Object.assign(window, { setTimeout, clearTimeout });
    const { initializeDataBackups, exportCompleteBackup } = await import('./data-backups');
    const { Store } = await import('./storage');
    const store = new Store('forage');
    await saveRun(1);
    await initializeDataBackups();
    await vi.advanceTimersByTimeAsync(350);
    await exportCompleteBackup(); // Waits for the same queue as autosave.
    expect(fs.writes.filter((name) => name.startsWith('replays/'))).toHaveLength(1);
    store.set('settings', { mode: 'chaos' });
    await vi.advanceTimersByTimeAsync(350);
    await exportCompleteBackup();
    expect(fs.writes.filter((name) => name.startsWith('replays/'))).toHaveLength(1);
    const manifest = JSON.parse(await fs.files.get('puzzle-practice-backup.json')!.text());
    expect(manifest.replays[0].checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.data['puzzle-practice:forage:settings']).toEqual({ mode: 'chaos' });
    expect(manifest.replays[0].data).toBeUndefined();
  });

  it('does not overwrite an unreadable existing backup', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const fs = directory();
    fs.files.set('puzzle-practice-backup.json', new Blob(['original unreadable backup']));
    fs.failReads();
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => fs.root } });
    Object.assign(window, { setTimeout, clearTimeout });
    const { initializeDataBackups, exportCompleteBackup, readBackup } = await import('./data-backups');
    await expect(readBackup(fs.root)).rejects.toThrow('Cannot read backup');
    await initializeDataBackups();
    await vi.advanceTimersByTimeAsync(350);
    await exportCompleteBackup();
    expect(fs.writes).toEqual([]);
    expect(await fs.files.get('puzzle-practice-backup.json')!.text()).toBe('original unreadable backup');
  });
});
