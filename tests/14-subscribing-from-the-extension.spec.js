const { test, expect } = require('@playwright/test');
const path = require('path');
const { LIBRARY, button, makeHub } = require('./helpers');

const APP = path.join(__dirname, '..');
const url = 'https://example.com/undo';

/** The extension's popup as an ordinary page, already connected (as in 08, which connects it by hand). */
async function openPopup(page, hub) {
  await page.route('https://api.github.com/**', hub.answer);
  await page.route('**/popup/**', (route) => {
    const file = new URL(route.request().url()).pathname.replace('/popup/', '');
    return route.fulfill({ path: path.join(APP, file.startsWith('shared/') ? '' : 'extension', file) });
  });
  await page.addInitScript(({ url, library }) => {
    const kept = { config: { repo: 'me/memex-data', token: 'practice-token' }, library }, tab = { id: 1, url, title: 'Undo beats confirm' };
    window.chrome = {
      storage: { local: {
        get: async (key) => (key in kept ? { [key]: structuredClone(kept[key]) } : {}),
        set: async (values) => { Object.assign(kept, structuredClone(values)); },
        clear: async () => { for (const key in kept) delete kept[key]; },
      } },
      tabs: { query: async () => [tab] },
      scripting: { executeScript: async () => [{ result: { url, title: tab.title, description: '', site: 'Example' } }] },
    };
    window.close = () => {};
  }, { url, library: LIBRARY });
  await page.goto('/popup/popup.html');
}

test('subscribe to a site from the extension, then only watch it, then stop', async ({ page }) => {
  const hub = makeHub();
  const sites = () => hub.read('library.json').sites.map((s) => !!s.everything);
  await openPopup(page, hub);
  const everything = page.getByLabel('Every new article, not just the best matches');
  await everything.check();
  await button(page, 'Subscribe').click();
  await expect(page.getByText('📬 Subscribed to Example')).toBeVisible();
  expect(sites()).toEqual([true]);

  await everything.uncheck();
  await expect(page.getByText('📡 Watching Example for new articles')).toBeVisible();
  expect(sites()).toEqual([false]);
  await everything.check();
  await expect(page.getByText('📬 Subscribed to Example')).toBeVisible();

  await button(page, 'Stop').click();
  await expect(button(page, 'Watch this site')).toBeVisible();
  await expect(everything).not.toBeChecked();
  expect(sites()).toEqual([]);
});

test('the extension says when an article comes from a subscription', async ({ page }) => {
  await openPopup(page, makeHub({ 'library.json': LIBRARY, '.memex/suggestions.json': { items: [{ url, key: url, title: 'Undo beats confirm', subscribed: true }] } }));
  await expect(page.getByText('From your subscriptions')).toBeVisible();
  await expect(page.getByText('Memex suggested this')).toBeHidden();
});
