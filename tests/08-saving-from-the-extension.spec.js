const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { LIBRARY, button, makeHub, openLibrary, titles } = require('./helpers');

const APP = path.join(__dirname, '..');

/**
 * Open the extension's popup as an ordinary page, on top of a made-up article. Its files
 * are laid out as scripts/package-extension.sh lays them out: shared/ goes inside it. Only
 * the browser's own functions for extensions are stand-ins.
 */
async function openPopup(page, hub) {
  await page.route('https://api.github.com/**', hub.answer);
  await page.route('**/popup/**', (route) => {
    const file = new URL(route.request().url()).pathname.replace('/popup/', '');
    return route.fulfill({ path: path.join(APP, file.startsWith('shared/') ? '' : 'extension', file) });
  });
  await page.addInitScript(() => {
    const kept = {}, tab = { id: 1, url: 'https://example.com/undo', title: 'Undo beats confirm' };
    window.chrome = {
      storage: { local: {
        get: async (key) => (key in kept ? { [key]: structuredClone(kept[key]) } : {}),
        set: async (values) => { Object.assign(kept, structuredClone(values)); },
        clear: async () => { for (const key in kept) delete kept[key]; },
      } },
      tabs: { query: async () => [tab] },
      scripting: { executeScript: async () => [{ result: { url: tab.url, title: tab.title, description: 'Apps should forgive.', site: 'Example' } }] },
    };
    window.close = () => {};
  });
  await page.goto('/popup/popup.html');
}

test('connect the extension with the app’s code, save a page, and find it in the app', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const hub = await openLibrary(page);
  await button(page, 'Settings').click();
  await button(page, 'Copy code for the extension').click();
  await expect(button(page, 'Copied ✓ Now paste it into the extension')).toBeVisible();
  const code = await page.evaluate(() => navigator.clipboard.readText());
  await page.keyboard.press('Escape');

  const popup = await context.newPage();
  await openPopup(popup, hub);
  await popup.getByLabel('Connection code').fill('not a code');
  await button(popup, 'Connect').click();
  await expect(popup.getByText(/^That isn’t a Memex code\./)).toBeVisible();
  await popup.getByLabel('Connection code').fill(code);
  await button(popup, 'Connect').click();
  await expect(popup.getByLabel('Title')).toHaveValue('Undo beats confirm');
  await button(popup, '+ design').click();
  await popup.getByLabel('Note').fill('Read again');
  await button(popup, 'Add to Memex').click();
  await expect(popup.getByText('✓ Added to your library')).toBeVisible();
  expect(hub.read('library.json').items.find((i) => i.title === 'Undo beats confirm')).toMatchObject({ url: 'https://example.com/undo', tags: ['design'], note: 'Read again', description: 'Apps should forgive.' });
  await button(popup, 'Watch this site').click();
  await expect(popup.getByText('📡 Watching Example for new articles')).toBeVisible();
  await popup.close();

  await page.reload();
  await expect(titles(page).filter({ hasText: 'Undo beats confirm' })).toBeVisible();
});

test('turn down a suggestion from the extension, and change your mind', async ({ page }) => {
  const url = 'https://example.com/undo';
  const hub = makeHub({ 'library.json': LIBRARY, '.memex/suggestions.json': { items: [{ url, key: url, title: 'Undo beats confirm' }] } });
  await openPopup(page, hub);
  await page.getByLabel('Connection code').fill(`memex:${btoa(JSON.stringify({ repo: 'me/memex-data', token: 'practice-token' }))}`);
  await button(page, 'Connect').click();
  await expect(page.getByText('Memex suggested this')).toBeVisible();
  await button(page, 'Remove').click();
  await expect(page.getByText('Removed from Discover.')).toBeVisible();
  expect(hub.read('library.json').dismissed).toEqual([url]);
  await button(page, 'Undo').click();
  await expect(button(page, 'Remove')).toBeVisible();
  expect(hub.read('library.json').dismissed).toEqual([]);

  // Once it's saved, there's nothing left to turn down: the only Remove is the library's own.
  await button(page, 'Add to Memex').click();
  await expect(page.getByText('✓ Added to your library')).toBeVisible();
  await expect(page.getByText('Memex suggested this')).toBeHidden();
  await expect(button(page, 'Remove')).toHaveCount(1);
});
