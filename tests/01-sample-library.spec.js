const { test, expect } = require('@playwright/test');
const { button, makeHub, openApp, titles, card, tab } = require('./helpers');

test('look around with sample articles, without an account', async ({ page }) => {
  const hub = makeHub();
  await openApp(page, { hub });
  await button(page, '✨ Try it with sample articles').click();
  await expect(page.getByText('✨ These are made-up sample articles. Nothing is saved.')).toBeVisible();
  await expect(titles(page)).toHaveCount(14);
  await tab(page, 'Discover').click();
  await expect(titles(page)).toHaveCount(7);
  await tab(page, 'Watching').click();
  await expect(page.getByText('This site turns away automated visits')).toBeVisible();
  await button(page, 'Set up my own library').click();
  await expect(page.getByLabel('Access token')).toBeVisible();
  expect(hub.commits).toEqual([]);
});
