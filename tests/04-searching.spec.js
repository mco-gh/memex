const { test, expect } = require('@playwright/test');
const { button, openLibrary, titles } = require('./helpers');

test('find articles by word, tag and note, and put them in another order', async ({ page }) => {
  await openLibrary(page);
  const search = page.getByRole('searchbox', { name: 'Search your library' });
  await search.fill('loaf'); // in the summary
  await expect(titles(page)).toHaveText(['Bread takes time']);
  await expect(page.getByText('1 of 3 articles')).toBeVisible();
  await search.fill('sit down'); // in a note
  await expect(titles(page)).toHaveText(['Benches make cities']);
  await search.fill('tag:cities -bench');
  await expect(titles(page)).toHaveText(['Quiet streets']);
  await search.fill('zebra');
  await button(page, 'clear the search').click();
  await expect(titles(page)).toHaveCount(3);

  await page.getByRole('button', { name: /^cities 2$/ }).click();
  await expect(titles(page)).toHaveText(['Benches make cities', 'Quiet streets']);
  await page.getByRole('button', { name: /^cities 2$/ }).click();
  await page.getByLabel('Sort').selectOption('Oldest first');
  await expect(titles(page)).toHaveText(['Quiet streets', 'Bread takes time', 'Benches make cities']);
});
