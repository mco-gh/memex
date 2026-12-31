// Reading an article in a background tab, with stand-ins for the browser's extension functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STORY = 'https://www.example.com/story';
const LONG = 'A sentence of the article. '.repeat(100);
let opened, closed, pages, allowed, answer;
globalThis.chrome = {
  tabs: { create: async (tab) => { opened.push(tab); return { id: 7 }; }, remove: async (id) => { closed.push(id); } },
  scripting: { executeScript: async () => { const now = pages.length > 1 ? pages.shift() : pages[0]; if (now === null) throw new Error('not there yet'); return [{ result: now }]; } },
  permissions: { contains: async ({ origins }) => origins.every((o) => allowed.includes(o)) },
  storage: { session: { get: async () => ({}) }, local: { get: async () => ({}) } },
  runtime: { onInstalled: { addListener() {} }, onMessageExternal: { addListener: (fn) => { answer = fn; } } },
  contextMenus: { onClicked: { addListener() {} } },
};
// Laid out as scripts/package-extension.sh does: shared/ goes inside the extension.
const root = fileURLToPath(new URL('..', import.meta.url));
const copy = mkdtempSync(join(tmpdir(), 'memex-extension-'));
cpSync(join(root, 'extension'), copy, { recursive: true });
cpSync(join(root, 'shared'), join(copy, 'shared'), { recursive: true });
await import(pathToFileURL(join(copy, 'background.js')));
rmSync(copy, { recursive: true });

/** What the web app would be told, with the clock sped up; undefined if it isn't answered. */
async function ask(t, message, sender = { frameId: 0 }) {
  opened = []; closed = [];
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let reply, done = false;
  if (answer(message, sender, (r) => { reply = r; done = true; }) !== true) return undefined;
  for (let i = 0; i < 100 && !done; i++) { await new Promise(setImmediate); t.mock.timers.tick(500); }
  assert.ok(done, 'it answers in the end');
  return reply;
}

test('an article is read once its text stops growing, and its tab closes', async (t) => {
  allowed = ['https://*.example.com/*'];
  pages = [null, 'Loading', LONG.slice(0, 700), LONG];
  assert.deepEqual(await ask(t, { type: 'read', url: STORY }), { text: LONG });
  assert.deepEqual(opened, [{ url: STORY, active: false }]);
  assert.deepEqual(closed, [7]);
});

test('a page that never shows an article gives no text, and its tab closes too', async (t) => {
  allowed = ['https://*.example.com/*'];
  pages = ['Are you a robot?'];
  assert.deepEqual(await ask(t, { type: 'read', url: STORY }), { text: '' });
  assert.deepEqual(closed, [7]);
});

test('nothing is opened on a site you haven’t allowed, or for a page inside another', async (t) => {
  allowed = ['https://*.other.com/*'];
  pages = [LONG];
  assert.deepEqual(await ask(t, { type: 'read', url: STORY }), { text: '' });
  assert.deepEqual(opened, []);
  t.mock.timers.reset();
  allowed = ['https://*.example.com/*'];
  assert.equal(await ask(t, { type: 'read', url: STORY }, { frameId: 3 }), undefined);
  assert.deepEqual(opened, []);
});
