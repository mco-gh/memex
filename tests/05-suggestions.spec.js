const { test, expect } = require('@playwright/test');
const { NOW, LIBRARY, button, makeHub, openLibrary, titles, card, tab } = require('./helpers');

const found = (n, title) => ({ url: `https://example.com/new${n}`, key: `https://example.com/new${n}`, title, description: '', image: '', site: 'Example', published: NOW, score: 0.7 - n / 10, because: ['i1'], tags: ['cities'] });

test('keep a suggestion or turn it down, and both are remembered', async ({ page }) => {
  const hub = makeHub({
    'library.json': LIBRARY,
    '.memex/suggestions.json': { updatedAt: NOW, items: [found(1, 'More benches'), found(2, 'Loud streets'), found(3, 'Shade')] },
  });
  await openLibrary(page, { hub });
  await tab(page, 'Discover').click();
  await expect(titles(page)).toHaveText(['More benches', 'Loud streets', 'Shade']);
  await expect(card(page, 'More benches')).toContainText('60% match');
  await expect(card(page, 'More benches')).toContainText('Because you saved Benches make cities');
  await button(card(page, 'More benches'), 'Save').click();
  await expect(page.getByText('Saved to your library.')).toBeVisible();
  await button(card(page, 'Loud streets'), 'Not for me').click();
  await expect(titles(page)).toHaveText(['Shade']);
  await expect.poll(() => hub.read('library.json').dismissed).toEqual(['https://example.com/new2']);
  await expect.poll(hub.titles).toContain('More benches');
  await page.reload();
  await expect(titles(page)).toHaveText(['Shade']);
  await tab(page, 'Library').click();
  await expect(card(page, 'More benches')).toBeVisible();
});
