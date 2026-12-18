// The app's copy of the library keeps up with saves made elsewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeGitHub } from './fake-github.js';
import { applyOp, emptyLibrary, makeItem } from '../shared/lib.js';
import { Store } from '../store.js';

// No IndexedDB or localStorage in Node: the store treats a failed cache as no cache.
globalThis.indexedDB ??= { open: () => { const r = {}; queueMicrotask(() => r.onerror?.()); return r; } };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
process.on('unhandledRejection', () => {});

const item = (t) => makeItem({ url: `https://example.com/${t}`, title: t });
async function setup() {
  const gh = installFakeGitHub({ files: { 'library.json': emptyLibrary() } });
  const store = new Store();
  await store.connect('me/memex-data', 'test-token');
  const saveElsewhere = (t) => { const l = gh.read('library.json'); applyOp(l, { type: 'add-item', item: item(t) }); gh.write('library.json', l); };
  const titles = () => store.lib.items.map((i) => i.title).sort();
  return { gh, store, saveElsewhere, titles };
}

test('a save from the extension shows up at the next check, and quiet checks cost one request', async () => {
  const { gh, store, saveElsewhere, titles } = await setup();
  gh.calls.length = 0;
  await store.check();
  assert.deepEqual(gh.calls, ['GET /repos/me/memex-data/commits/HEAD']);
  saveElsewhere('one');
  await store.check();
  assert.deepEqual(titles(), ['one']);
  gh.uninstall();
});

test('a change made while reading is not undone by what was read', async () => {
  const { gh, store, saveElsewhere, titles } = await setup();
  saveElsewhere('theirs');
  const reading = store.refresh();
  store.do({ type: 'add-item', item: item('mine') });
  await Promise.all([reading, store.flush()]);
  assert.ok(titles().includes('mine'));
  await store.check();
  assert.deepEqual(titles(), ['mine', 'theirs']);
  gh.uninstall();
});
