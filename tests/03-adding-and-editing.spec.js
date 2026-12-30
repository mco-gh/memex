const { test, expect } = require('@playwright/test');
const { button, openLibrary, titles, card } = require('./helpers');

test('add an article, edit it, remove it and change your mind', async ({ page }) => {
  const hub = await openLibrary(page);
  await button(page, 'Add an article').click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Link').fill('https://example.com/tea');
  await editor.getByLabel('Title').fill('Tea at four');
  await editor.getByLabel('Tags').fill('food');
  await page.keyboard.press('Enter');
  await editor.getByLabel('Note').fill('For Sunday');
  await button(editor, 'Save').click();
  await expect(page.getByText('Added to your library.')).toBeVisible();
  await expect(titles(page).first()).toHaveText('Tea at four');
  await expect.poll(hub.titles).toContain('Tea at four');
  expect(hub.read('library.json').items.find((i) => i.title === 'Tea at four')).toMatchObject({ url: 'https://example.com/tea', tags: ['food'], note: 'For Sunday' });

  await button(card(page, 'Tea at four'), 'Edit').click();
  await editor.getByLabel('Title').fill('Tea at five');
  await button(editor, 'Remove tag food').click();
  await button(editor, 'Save changes').click();
  await expect(titles(page).first()).toHaveText('Tea at five');
  await expect.poll(() => hub.read('library.json').items.find((i) => i.title === 'Tea at five')?.tags).toEqual([]);

  await button(page, 'Delete “Tea at five”').click();
  await expect(titles(page)).toHaveCount(3);
  await expect.poll(hub.titles).toHaveLength(3);
  await button(page, 'Undo').click();
  await expect(titles(page).first()).toHaveText('Tea at five');
  await expect.poll(hub.titles).toHaveLength(4);
  await page.reload();
  await expect(titles(page).first()).toHaveText('Tea at five');
});

test('save from an iPhone’s Share menu, with a shortcut made from the steps in Settings', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1', viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const hub = await openLibrary(page);
  await button(page, 'Settings').click();
  await page.getByText('Save from the Share menu on iPhone and iPad').click();
  await button(page, 'Copy address').click();
  await expect(button(page, 'Copied ✓')).toBeVisible();
  const address = await page.evaluate(() => navigator.clipboard.readText());

  // The shortcut opens that address with the article's link straight after it.
  await page.goto(`${address}https://example.com/tea?page=2&size=big`);
  const editor = page.getByRole('dialog');
  await expect(editor.getByLabel('Link')).toHaveValue('https://example.com/tea?page=2&size=big');
  await editor.getByLabel('Title').fill('Tea at four');
  await button(editor, 'Save').click();
  await expect.poll(hub.titles).toContain('Tea at four');
  await context.close();
});

test('the iPhone steps stay out of the way on other devices', async ({ page }) => {
  await openLibrary(page);
  await button(page, 'Settings').click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await expect(page.getByText('Save from the Share menu on iPhone and iPad')).toBeHidden();
});
