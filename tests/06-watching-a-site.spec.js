const { test, expect } = require('@playwright/test');
const { button, openLibrary, tab } = require('./helpers');

test('watch a site for new articles, and stop', async ({ page }) => {
  const hub = await openLibrary(page);
  const watched = () => hub.read('library.json').sites.map((s) => s.url);
  await tab(page, 'Watching').click();
  await expect(page.getByText('You’re not watching any sites yet')).toBeVisible();
  const address = page.getByLabel('Watch a site for new articles');
  await address.fill('example.com/blog');
  await button(page, 'Watch').click();
  await expect(page.getByText('Watching example.com. First check tonight.')).toBeVisible();
  await expect.poll(watched).toEqual(['https://example.com/blog']);
  await address.fill('https://example.com/blog/');
  await button(page, 'Watch').click();
  await expect(page.getByText('You’re already watching that.')).toBeVisible();
  await button(page, 'Stop').click();
  await expect(page.getByText('You’re not watching any sites yet')).toBeVisible();
  await expect.poll(watched).toEqual([]);
});
