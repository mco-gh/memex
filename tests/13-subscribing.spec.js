const { test, expect } = require('@playwright/test');
const { NOW, LIBRARY, button, makeHub, openLibrary, titles, card, tab } = require('./helpers');

const found = (n, title, extra) => ({ url: `https://example.com/new${n}`, key: `https://example.com/new${n}`, title, description: '', image: '', site: 'Example', published: NOW, foundAt: NOW, because: [], tags: [], ...extra });

test('subscribe to a site when adding it, and change your mind', async ({ page }) => {
  const hub = await openLibrary(page);
  const sites = () => hub.read('library.json').sites.map((s) => [s.url, !!s.everything]);
  await tab(page, 'Watching').click();
  await page.getByLabel('Watch a site for new articles').fill('example.com/blog');
  await page.getByRole('radio', { name: 'Everything' }).check();
  await button(page, 'Watch').click();
  await expect(page.getByText('Subscribed to example.com. First check tonight.')).toBeVisible();
  await expect.poll(sites).toEqual([['https://example.com/blog', true]]);

  const shown = page.getByRole('combobox', { name: 'Which articles to show from example.com' });
  await expect(shown).toHaveValue('everything');
  await shown.selectOption('Best matches');
  await expect(page.getByText('From now on you’ll get only the best matches from example.com.')).toBeVisible();
  await expect.poll(sites).toEqual([['https://example.com/blog', false]]);
  await page.reload();
  await expect(shown).toHaveValue('best');
  await shown.selectOption('Everything');
  await expect.poll(sites).toEqual([['https://example.com/blog', true]]);

  // The next site starts from Best matches again.
  await expect(page.getByRole('radio', { name: 'Best matches' })).toBeChecked();
});

test('articles from your subscriptions come first, apart from the matches', async ({ page }) => {
  const hub = makeHub({
    'library.json': LIBRARY,
    '.memex/suggestions.json': { updatedAt: NOW, items: [found(1, 'Notes on soup', { subscribed: true }), found(2, 'More benches', { score: 0.6 })] },
  });
  await openLibrary(page, { hub });
  await tab(page, 'Discover').click();
  await expect(page.getByRole('heading', { level: 2, name: 'From your subscriptions' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Matches for your library' })).toBeVisible();
  await expect(titles(page)).toHaveText(['Notes on soup', 'More benches']);
  await expect(card(page, 'Notes on soup')).not.toContainText('% match');

  await button(card(page, 'Notes on soup'), 'Remove').click();
  await expect(titles(page)).toHaveText(['More benches']);
  await expect(page.getByRole('heading', { name: 'From your subscriptions' })).toBeHidden();
  await expect.poll(() => hub.read('library.json').dismissed).toEqual(['https://example.com/new1']);
});
