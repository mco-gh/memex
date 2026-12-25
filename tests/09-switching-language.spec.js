const { test, expect } = require('@playwright/test');
const { button, openApp, titles } = require('./helpers');

test('the page and the sample articles change language', async ({ page }) => {
  await openApp(page, { at: '/?demo' });
  const english = await titles(page).allTextContents();
  await button(page, 'Settings').click();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('Français');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: 'Bibliothèque' })).toBeVisible();
  await expect(titles(page)).toHaveCount(14);
  await expect.poll(() => titles(page).allTextContents()).not.toEqual(english);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Bibliothèque' })).toBeVisible();
});
