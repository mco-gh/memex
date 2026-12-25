const { test, expect } = require('@playwright/test');
const { button, openLibrary, titles } = require('./helpers');

test.use({ serviceWorkers: 'allow' });

test('what you save offline waits, and goes out when you are back', async ({ page, context }) => {
  const hub = await openLibrary(page);
  await page.evaluate(() => navigator.serviceWorker.ready); // the offline copy is saved
  hub.down = true;
  await context.setOffline(true);
  await page.reload();
  await expect(titles(page)).toHaveCount(3);
  await button(page, 'Add an article').click();
  await page.getByLabel('Link').fill('https://example.com/train');
  await page.getByLabel('Title').fill('Saved on a train');
  await button(page, 'Save').click();
  await expect(page.getByText('Offline · 1 waiting')).toBeVisible();
  await page.reload();
  await expect(titles(page).first()).toHaveText('Saved on a train');
  expect(hub.titles()).not.toContain('Saved on a train');

  // Meanwhile something was saved on another device: both are kept.
  const other = hub.read('library.json');
  other.items = other.items.filter((i) => i.title !== 'Quiet streets');
  hub.files.set('library.json', { text: JSON.stringify(other), sha: 'from another device' });
  hub.down = false;
  await context.setOffline(false);
  await expect.poll(hub.titles).toEqual(['Benches make cities', 'Bread takes time', 'Saved on a train']);
  await expect(titles(page)).toHaveText(['Saved on a train', 'Benches make cities', 'Bread takes time']);
});

test('once it says an article is waiting, closing the page at that very moment doesn’t lose it', async ({ page, context }) => {
  const hub = await openLibrary(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  hub.down = true;
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await page.evaluate(() => new MutationObserver((_, watcher) => {
    if (!document.body.innerText.includes('1 waiting')) return;
    watcher.disconnect();
    location.reload();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true }));
  const reloaded = page.waitForEvent('load');
  await button(page, 'Add an article').click();
  await page.getByLabel('Link').fill('https://example.com/train');
  await page.getByLabel('Title').fill('Saved on a train');
  await button(page, 'Save').click();
  await reloaded;
  await expect(titles(page).first()).toHaveText('Saved on a train');
});
