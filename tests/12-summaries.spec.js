const { test, expect } = require('@playwright/test');
const path = require('path');
const { NOW, LIBRARY, button, makeHub, openApp, openLibrary, titles, card, tab } = require('./helpers');

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const ANSWER = { basis: 'article', summary: 'Good bread is mostly waiting.', points: ['Time does the kneading.', 'Cold dough tastes better.'] };

/** Stands in for Claude, which accepts one key. Returns the requests it was sent. */
async function fakeClaude(page, { answer = ANSWER, opened = true } = {}) {
  const requests = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const key = request.headers()['x-api-key'] ?? request.headers().authorization?.replace('Bearer ', '');
    if (key !== 'sk-ant-right') return route.fulfill({ status: 401, headers: CORS, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
    const body = request.postDataJSON();
    requests.push(body.messages[0].content);
    const fetched = opened ? { type: 'web_fetch_result', url: 'https://example.com', content: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'Text' } } }
      : { type: 'web_fetch_tool_result_error', error_code: 'url_not_accessible' };
    return route.fulfill({ headers: CORS, json: {
      id: 'msg_test', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
      content: [
        { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_fetch', input: { url: 'https://example.com' } },
        { type: 'web_fetch_tool_result', tool_use_id: 'srvtoolu_1', content: fetched },
        { type: 'text', text: JSON.stringify(answer) },
      ],
    } });
  });
  return requests;
}
const popup = (page) => page.getByRole('dialog', { name: 'Summary' });

test('summarize an article in the library, giving a key the first time', async ({ page }) => {
  const requests = await fakeClaude(page);
  await openLibrary(page);
  await button(card(page, 'Bread takes time'), 'Summarize').click();
  await popup(page).getByLabel('Anthropic API key').fill('sk-ant-wrong');
  await button(popup(page), 'Save key and summarize').click();
  await expect(popup(page)).toContainText('Anthropic didn’t accept that key.');
  await popup(page).getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(popup(page), 'Save key and summarize').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  await expect(popup(page).getByRole('listitem')).toHaveText(ANSWER.points);
  await expect(popup(page)).not.toContainText('only its opening');
  await button(popup(page), 'Close').click();

  // The next one needs no key. Notes and tags stay private.
  await button(card(page, 'Benches make cities'), 'Summarize').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  expect(requests).toHaveLength(2);
  expect(requests[0]).toContain('https://example.com/a2');
  expect(requests[1]).toContain('https://example.com/a1');
  expect(requests[1]).not.toMatch(/Sit down more|design/);

  // The key can be taken back.
  await button(popup(page), 'Close').click();
  await button(page, 'Settings').click();
  await button(page, 'Remove key').click();
  await button(page, 'Done').click();
  await button(card(page, 'Quiet streets'), 'Summarize').click();
  await expect(popup(page).getByLabel('Anthropic API key')).toBeVisible();
});

test('summarize a suggestion the site won’t open, and it stays a suggestion', async ({ page }) => {
  const requests = await fakeClaude(page, { opened: false });
  const found = { url: 'https://example.com/new1', key: 'https://example.com/new1', title: 'Shade', description: 'Trees cool a street.', image: '', site: 'Example', published: NOW, score: 0.6, because: [], tags: [] };
  const hub = makeHub({ 'library.json': LIBRARY, '.memex/suggestions.json': { updatedAt: NOW, items: [found] } });
  await openLibrary(page, { hub });
  await tab(page, 'Discover').click();
  await button(card(page, 'Shade'), 'Summarize').click();
  await popup(page).getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(popup(page), 'Save key and summarize').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  await expect(popup(page)).toContainText('this covers only its opening');
  expect(requests[0]).toContain('Trees cool a street.');
  await button(popup(page), 'Close').click();
  await expect(titles(page)).toHaveText(['Shade']);
  expect(hub.commits).toEqual([]);
});

test('decide on a suggestion right from its summary', async ({ page }) => {
  await fakeClaude(page);
  const found = (n, title) => ({ url: `https://example.com/new${n}`, key: `https://example.com/new${n}`, title, description: '', image: '', site: 'Example', published: NOW, score: 0.6, because: [], tags: [] });
  const hub = makeHub({ 'library.json': LIBRARY, '.memex/suggestions.json': { updatedAt: NOW, items: [found(1, 'Shade'), found(2, 'Noise')] } });
  await openLibrary(page, { hub });
  await tab(page, 'Discover').click();
  await button(card(page, 'Shade'), 'Summarize').click();
  await popup(page).getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(popup(page), 'Save key and summarize').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  await button(popup(page), 'Save').click();
  await expect(popup(page)).toBeHidden();
  await button(page.getByRole('dialog', { name: 'Save to your library' }), 'Save').click();
  await expect(titles(page)).toHaveText(['Noise']);
  await expect.poll(() => hub.read('library.json').items.find((i) => i.title === 'Shade')?.aiSummary).toEqual({ text: ANSWER.summary, points: ANSWER.points });

  await button(card(page, 'Noise'), 'Summarize').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  await button(popup(page), 'Not for me').click();
  await expect(popup(page)).toBeHidden();
  await expect(titles(page)).toHaveCount(0);
  await expect.poll(() => hub.read('library.json').dismissed).toContain('https://example.com/new2');
  await button(page, 'Undo').click();
  await expect(titles(page)).toHaveText(['Noise']);
  await expect.poll(() => hub.read('library.json').dismissed).not.toContain('https://example.com/new2');

  // An article you already have has nothing to decide.
  await tab(page, 'Library').click();
  await button(card(page, 'Shade'), 'Summarize').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  await expect(button(popup(page), 'Not for me')).toBeHidden();
  await expect(button(popup(page), 'Save')).toBeHidden();
});

test('let the extension read a whole article on a site that won’t let Claude in', async ({ page }) => {
  const requests = await fakeClaude(page, { opened: false });
  // Stands in for the extension: you turn it down the first time it asks, and allow it the second.
  await page.addInitScript(() => {
    let asked = 0, allowed = false;
    const answers = {
      access: () => ({ allowed, asking: false }),
      ask: () => { allowed = ++asked === 2; return { allowed, asking: false }; },
      read: () => ({ text: allowed ? 'Every word, down to the last line.' : '' }),
    };
    window.chrome = { runtime: { sendMessage: (id, message, reply) => setTimeout(() => reply(answers[message.type]())) } };
  });
  await openLibrary(page);
  await button(card(page, 'Bread takes time'), 'Summarize').click();
  await popup(page).getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(popup(page), 'Save key and summarize').click();
  await expect(popup(page)).toContainText('this covers only its opening');
  await button(popup(page), 'Read the whole article').click();
  await expect(popup(page)).toContainText('this covers only its opening');
  expect(requests).toHaveLength(1);
  await button(popup(page), 'Read the whole article').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  await expect(popup(page)).not.toContainText('only its opening');
  await expect(button(popup(page), 'Read the whole article')).toBeHidden();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toContain('Every word, down to the last line.');
  await button(popup(page), 'Close').click();

  // From now on that site's articles are read in full right away.
  await button(card(page, 'Benches make cities'), 'Summarize').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  await expect(popup(page)).not.toContainText('only its opening');
  expect(requests).toHaveLength(3);
  expect(requests[2]).toContain('Every word, down to the last line.');
});

test('the sample articles have nothing to summarize', async ({ page }) => {
  const requests = await fakeClaude(page);
  await openApp(page, { at: '/?demo' });
  await button(page.getByRole('article').first(), 'Summarize').click();
  await expect(popup(page)).toContainText('These sample articles are made up');
  expect(requests).toEqual([]);
});

// The extension's popup runs as an ordinary page, as in 08-, on top of an article only you can see.
const APP = path.join(__dirname, '..');
async function openPopup(page, hub) {
  await page.route('https://api.github.com/**', hub.answer);
  await page.route('**/popup/**', (route) => {
    const file = new URL(route.request().url()).pathname.replace('/popup/', '');
    return route.fulfill({ path: path.join(APP, /^(shared|vendor)\//.test(file) ? '' : 'extension', file) });
  });
  await page.addInitScript((library) => {
    // Kept in the tab, so it lasts when the popup is opened again.
    const area = (name) => {
      const all = () => JSON.parse(sessionStorage.getItem(name) ?? '{}');
      return {
        get: async (key) => (key in all() ? { [key]: all()[key] } : {}),
        set: async (values) => sessionStorage.setItem(name, JSON.stringify({ ...all(), ...values })),
        clear: async () => sessionStorage.removeItem(name),
      };
    };
    const tab = { id: 1, url: 'https://example.com/members/undo', title: 'Undo beats confirm' };
    window.chrome = {
      storage: { local: area('local'), session: area('session') },
      tabs: { query: async () => [tab] },
      scripting: { executeScript: async ({ func }) => [{ result: func.name === 'captureText' ? 'Members only: people click OK without reading.' : { url: tab.url, title: tab.title, site: 'Example' } }] },
    };
    if (!sessionStorage.getItem('local')) chrome.storage.local.set({ config: { repo: 'me/memex-data', token: 'practice-token' }, library });
    window.close = () => {};
  }, LIBRARY);
  await page.goto('/popup/popup.html');
}

test('summarize the page you’re on from the extension, then decide to save it', async ({ page }) => {
  const requests = await fakeClaude(page);
  const hub = makeHub();
  await openPopup(page, hub);
  await page.getByLabel('Note').fill('Just for me');
  await button(page, 'Summarize').click();
  await page.getByLabel('Anthropic API key').fill('sk-ant-wrong');
  await button(page, 'Save key and summarize').click();
  await expect(page.getByText('Anthropic didn’t accept that key.')).toBeVisible();
  await page.getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(page, 'Save key and summarize').click();
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toContainText('Good bread is mostly waiting.');
  await expect(summary.getByRole('listitem')).toHaveText(ANSWER.points);
  await expect(page.getByLabel('Anthropic API key')).toBeHidden();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toContain('Members only: people click OK without reading.');
  expect(requests[0]).not.toContain('Just for me');
  expect(hub.commits).toEqual([]);   // a summary saves nothing

  // Clicking away closes the popup. Open it again and the summary is still there, at no cost.
  await page.reload();
  await expect(summary).toContainText('Good bread is mostly waiting.');
  expect(requests).toHaveLength(1);
  await button(page, 'Add to Memex').click();
  await expect(page.getByText('✓ Added to your library')).toBeVisible();
  expect(hub.titles()).toContain('Undo beats confirm');

  await button(page, 'Settings').click();
  await button(page, 'Remove key').click();
  await button(page, 'Back').click();
  await button(page, 'Summarize').click();
  await expect(page.getByLabel('Anthropic API key')).toBeVisible();
});

test('a summary made in the extension is saved with the page, and the app shows it without a key', async ({ page, context }) => {
  const requests = await fakeClaude(page);
  const hub = makeHub();
  await openPopup(page, hub);
  await button(page, 'Summarize').click();
  await page.getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(page, 'Save key and summarize').click();
  await expect(page.getByRole('region', { name: 'Summary' })).toContainText('Good bread is mostly waiting.');
  await button(page, 'Add to Memex').click();
  await expect(page.getByText('✓ Added to your library')).toBeVisible();

  const app = await context.newPage();
  const more = await fakeClaude(app);
  await openLibrary(app, { hub });
  await button(card(app, 'Undo beats confirm'), 'Summarize').click();
  await expect(popup(app)).toContainText('Good bread is mostly waiting.');
  await expect(popup(app).getByRole('listitem')).toHaveText(ANSWER.points);
  await expect(popup(app).getByLabel('Anthropic API key')).toBeHidden();
  expect([requests.length, more.length]).toEqual([1, 0]);
});

test('a summary is saved with the article, for next time', async ({ page }) => {
  const requests = await fakeClaude(page);
  const hub = await openLibrary(page);
  const bread = () => hub.read('library.json').items.find((i) => i.title === 'Bread takes time');
  const before = bread().updatedAt;
  await button(card(page, 'Bread takes time'), 'Summarize').click();
  await popup(page).getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(popup(page), 'Save key and summarize').click();
  await expect.poll(() => bread().aiSummary).toEqual({ text: ANSWER.summary, points: ANSWER.points });
  expect(bread().updatedAt).toBe(before);

  await page.reload();
  await button(card(page, 'Bread takes time'), 'Summarize').click();
  await expect(popup(page)).toContainText('Good bread is mostly waiting.');
  expect(requests).toHaveLength(1);
});

test('a summary of only the opening is saved too, says so, and can be tried again', async ({ page }) => {
  const requests = await fakeClaude(page, { opened: false });
  const found = { url: 'https://example.com/new1', key: 'https://example.com/new1', title: 'Shade', description: 'Trees cool a street.', image: '', site: 'Example', published: NOW, score: 0.6, because: [], tags: [] };
  const hub = makeHub({ 'library.json': LIBRARY, '.memex/suggestions.json': { updatedAt: NOW, items: [found] } });
  await openLibrary(page, { hub });
  await tab(page, 'Discover').click();
  await button(card(page, 'Shade'), 'Summarize').click();
  await popup(page).getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(popup(page), 'Save key and summarize').click();
  await expect(popup(page)).toContainText('press Summarize in the Memex browser extension');
  await button(popup(page), 'Close').click();
  await button(card(page, 'Shade'), 'Save').click();
  await button(page.getByRole('dialog', { name: 'Save to your library' }), 'Save').click();
  await expect.poll(() => hub.read('library.json').items.find((i) => i.title === 'Shade')?.aiSummary).toMatchObject({ text: ANSWER.summary, opening: true });

  await page.reload();
  await tab(page, 'Library').click();
  await button(card(page, 'Shade'), 'Summarize').click();
  await expect(popup(page)).toContainText('this covers only its opening');
  expect(requests).toHaveLength(1);
  await button(popup(page), 'Try again').click();
  await expect.poll(() => requests.length).toBe(2);
});

test('the extension saves the summary of an article already in the library', async ({ page }) => {
  await fakeClaude(page);
  const url = 'https://example.com/members/undo';
  const saved = { ...LIBRARY.items[0], id: 'undo', url, key: url, title: 'Undo beats confirm', aiSummary: { text: 'Just the start.', points: [], opening: true } };
  const hub = makeHub({ 'library.json': { ...LIBRARY, items: [saved, ...LIBRARY.items] } });
  await openPopup(page, hub);
  await expect(button(page, 'Save changes')).toBeVisible();
  await button(page, 'Summarize').click();
  await page.getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(page, 'Save key and summarize').click();
  await expect.poll(() => hub.read('library.json').items[0].aiSummary).toEqual({ text: ANSWER.summary, points: ANSWER.points });
});
