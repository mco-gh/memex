const { test, expect } = require('@playwright/test');
const { NOW, LIBRARY, button, makeHub, openLibrary, titles, card, tab } = require('./helpers');

const daysAgo = (n) => new Date(Date.parse(NOW) - n * 864e5).toISOString();
const found = (title, days, extra) => {
  const url = `https://example.com/${title.toLowerCase().replace(/\W+/g, '-')}`;
  return { url, key: url, title, description: `About ${title}.`, image: '', site: 'Example', published: daysAgo(days), foundAt: daysAgo(days), score: 0.6, because: [], tags: ['cities'], ...extra };
};
const ITEMS = [found('Notes on soup', 0, { subscribed: true }), found('More benches', 0, { score: 0.5 }), found('Shade', 0.3, { score: 0.4 }), found('Old bridges', 4, { score: 0.9 }), found('Older walls', 9)];
const hubWith = (items = ITEMS, more = {}) => makeHub({ 'library.json': LIBRARY, '.memex/suggestions.json': { updatedAt: NOW, newestAt: NOW, items, ...more } });
const earlier = (page) => page.getByRole('button', { name: /^Earlier/ });
const dismissed = (hub) => hub.read('library.json').dismissed.map((url) => url.split('/').pop());

test('what’s new comes first, and what piled up is folded away and cleared in one go', async ({ page }) => {
  const hub = hubWith();
  await openLibrary(page, { hub });
  await expect(tab(page, 'Discover')).toHaveAccessibleName('Discover 3');
  await tab(page, 'Discover').click();
  await expect(titles(page)).toHaveText(['Notes on soup', 'More benches', 'Shade']);
  await expect(earlier(page)).toHaveAccessibleName('Earlier 2');
  await earlier(page).click();
  await expect(titles(page)).toHaveText(['Notes on soup', 'More benches', 'Shade', 'Old bridges', 'Older walls']);

  await button(page, 'Remove all: Earlier').click();
  await expect(page.getByText('Removed 2 articles from Discover.')).toBeVisible();
  await expect(titles(page)).toHaveText(['Notes on soup', 'More benches', 'Shade']);
  await expect.poll(() => dismissed(hub)).toEqual(['old-bridges', 'older-walls']);
  await button(page, 'Undo').click();
  await expect(titles(page)).toHaveCount(5);
  await expect.poll(() => dismissed(hub)).toEqual([]);

  await button(page, 'Remove all: Matches for your library').click();
  await expect(titles(page)).toHaveText(['Notes on soup', 'Old bridges', 'Older walls']);
  await expect.poll(() => dismissed(hub)).toEqual(['more-benches', 'shade']);
});

test('dealing with everything new doesn’t make old articles new', async ({ page }) => {
  await openLibrary(page, { hub: hubWith(ITEMS.slice(3)) });
  await expect(tab(page, 'Discover')).toHaveAccessibleName('Discover');
  await tab(page, 'Discover').click();
  await expect(page.getByText('Nothing new to go through.')).toBeVisible();
  await expect(titles(page)).toHaveCount(0);
  await expect(earlier(page)).toHaveAccessibleName('Earlier 2');
});

test('fold a group away: it stays folded, and the keyboard skips it', async ({ page }) => {
  await openLibrary(page, { hub: hubWith() });
  await tab(page, 'Discover').click();
  const subscriptions = page.getByRole('button', { name: /^From your subscriptions/ });
  await subscriptions.click();
  await earlier(page).click();
  await expect(titles(page)).toHaveText(['More benches', 'Shade', 'Old bridges', 'Older walls']);
  await expect(subscriptions).toHaveAccessibleName('From your subscriptions 1');
  await page.keyboard.press('j');
  await expect(card(page, 'More benches')).toBeFocused();

  // Next time, Earlier is folded again. What you chose for the new ones is kept.
  await page.reload();
  await expect(titles(page)).toHaveText(['More benches', 'Shade']);
  await subscriptions.click();
  await expect(titles(page)).toHaveText(['Notes on soup', 'More benches', 'Shade']);
});

test('the compact list opens one article at a time, and is remembered', async ({ page }) => {
  await openLibrary(page, { hub: hubWith() });
  await tab(page, 'Discover').click();
  await expect(page.getByText('About Shade.')).toBeVisible();
  await button(page, 'Compact list').click();
  await expect(page.getByText('About Shade.')).toBeHidden();
  await button(card(page, 'Shade'), 'Details').click();
  await expect(page.getByText('About Shade.')).toBeVisible();
  await expect(page.getByText('About More benches.')).toBeHidden();
  await button(card(page, 'More benches'), 'Remove').click();
  await expect(titles(page)).toHaveText(['Notes on soup', 'Shade']);
  await page.reload();
  await expect(titles(page)).toHaveCount(2);
  await expect(page.getByText('About Shade.')).toBeHidden();
});

test('go through the list with the keyboard alone', async ({ page, context }) => {
  await context.route('https://example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>The article</title>' }));
  const hub = hubWith();
  await openLibrary(page, { hub });
  await tab(page, 'Discover').click();
  await expect(titles(page)).toHaveCount(3);
  await page.keyboard.press('r');   // on no article yet: nothing happens
  await page.keyboard.press('j');
  await expect(card(page, 'Notes on soup')).toBeFocused();
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await page.keyboard.press('k');
  await expect(card(page, 'More benches')).toBeFocused();
  await page.keyboard.press('r');
  await expect(titles(page)).toHaveText(['Notes on soup', 'Shade']);
  await expect(card(page, 'Shade')).toBeFocused();   // the next one, so you can carry on
  await expect.poll(() => dismissed(hub)).toEqual(['more-benches']);

  const opened = context.waitForEvent('page');
  await page.keyboard.press('o');
  await expect(await opened).toHaveURL('https://example.com/shade');

  await page.bringToFront();
  await page.keyboard.press('s');
  const editor = page.getByRole('dialog', { name: 'Save to your library' });
  await expect(editor).toBeVisible();
  await editor.getByLabel('Note').fill('rjk');   // just letters here
  await button(editor, 'Save').click();
  await expect(titles(page)).toHaveText(['Notes on soup']);
  await expect(card(page, 'Notes on soup')).toBeFocused();
  await expect.poll(() => hub.read('library.json').items.find((i) => i.title === 'Shade')).toMatchObject({ note: 'rjk', tags: ['cities'] });
  expect(dismissed(hub)).toEqual(['more-benches']);
});

test('set how many new matches to get, and how many from one site', async ({ page }) => {
  const hub = await openLibrary(page);
  await button(page, 'Settings').click();
  await page.getByLabel('Most new matches a night').selectOption('5');
  await page.getByLabel('Most of them from any one site').selectOption('3');
  await expect.poll(() => hub.read('library.json').settings).toMatchObject({ perNight: 5, perSite: 3 });
});
