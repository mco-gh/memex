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
