const { test, expect } = require('@playwright/test');
const { button, makeHub, openApp, connect, titles } = require('./helpers');

test('connect to your own library, and stay connected', async ({ page }) => {
  await openApp(page);
  await connect(page, { token: 'mistyped' });
  await expect(page.getByText(/^GitHub didn’t accept that token\./)).toBeVisible();
  await connect(page);
  await expect(page.getByText('Connected. Your library is ready.')).toBeVisible();
  await expect(titles(page)).toHaveText(['Benches make cities', 'Bread takes time', 'Quiet streets']);
  await page.reload();
  await expect(titles(page)).toHaveCount(3);

  await button(page, 'Settings').click();
  page.once('dialog', (ask) => ask.accept());
  await button(page, 'Disconnect').click();
  await expect(page.getByLabel('Access token')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Access token')).toBeVisible();
  await expect(titles(page)).toHaveCount(0);
});

test('an empty repo gets a library, and a public one a warning', async ({ page }) => {
  const hub = makeHub({});
  hub.isPrivate = false;
  await openApp(page, { hub });
  await connect(page);
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await expect(page.getByText('so anyone can read what you save')).toBeVisible();
  expect(hub.read('library.json').items).toEqual([]);
});
