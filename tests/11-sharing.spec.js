const { test, expect } = require('@playwright/test');
const { button, openLibrary, titles, card } = require('./helpers');

/** A stand-in for the device's share menu, which keeps what it's given; or a device without one. */
const shareMenu = (page, exists) => page.addInitScript((exists) => {
  window.shared = [];
  Object.defineProperty(navigator, 'share', { configurable: true, value: exists ? async (data) => { window.shared.push(data); } : undefined });
}, exists);
const shared = (page) => page.evaluate(() => window.shared);

test('share an article from its card, without its note or tags', async ({ page }) => {
  await shareMenu(page, true);
  await openLibrary(page);
  await expect(page.getByRole('article').getByRole('button', { name: 'Share', exact: true })).toHaveCount(3);
  await button(card(page, 'Benches make cities'), 'Share').click();
  await expect.poll(() => shared(page)).toEqual([{ title: 'Benches make cities', url: 'https://example.com/a1' }]);
});

test('share an article while adding it, and save it or not', async ({ page }) => {
  await shareMenu(page, true);
  const hub = await openLibrary(page);
  await button(page, 'Add an article').click();
  const editor = page.getByRole('dialog');
  await button(editor, 'Share').click();
  expect(await shared(page)).toEqual([]);   // no link yet, so nothing to share
  await editor.getByLabel('Link').fill('https://example.com/tea');
  await editor.getByLabel('Title').fill('Tea at four');
  await editor.getByLabel('Note').fill('Just for me');
  await button(editor, 'Share').click();
  await expect.poll(() => shared(page)).toEqual([{ title: 'Tea at four', url: 'https://example.com/tea' }]);

  // Sharing saved nothing, and left everything in place to save now.
  await expect(titles(page)).toHaveCount(3);
  await expect(editor.getByLabel('Note')).toHaveValue('Just for me');
  await button(editor, 'Save').click();
  await expect(titles(page).first()).toHaveText('Tea at four');
  await expect.poll(hub.titles).toContain('Tea at four');
  expect(await shared(page)).toHaveLength(1);   // and saving shared nothing
});

test('copy the link on a device without a share menu', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await shareMenu(page, false);
  await openLibrary(page);
  await button(card(page, 'Quiet streets'), 'Share').click();
  await expect(page.getByText('Link copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://example.com/a3');
});
