const { test, expect } = require('@playwright/test');
const { LIBRARY, article, button, makeHub, openApp, openLibrary, titles } = require('./helpers');

// Embedding can be switched off in features.js. These tests set the switch themselves, so they
// pass either way.
const setSwitch = (page, on) => page.route('**/features.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `export const EMBED = ${on};` }));

/** The addresses that serve a public repo's files to anyone, without a token. Returns what was asked for. */
async function servePublicFiles(page, hub) {
  const asked = [];
  await page.route('https://raw.githubusercontent.com/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    asked.push({ path, token: route.request().headers().authorization });
    const file = !hub.isPrivate && hub.files.get(path.replace('/me/memex-data/HEAD/', ''));
    return route.fulfill({ status: file ? 200 : 404, headers: { 'access-control-allow-origin': '*' }, body: file ? file.text : '404: Not Found' });
  });
  return asked;
}
/**
 * Somebody's website, with this HTML in it. Returns what's inside the frame. It's the test server
 * by its other name, localhost, which browsers treat as a different site. (A made-up address won't
 * do: browsers don't let a site on the internet frame a page on your own computer.)
 */
async function visitSite(page, html) {
  await page.goto(`http://localhost:${process.env.TEST_PORT}/privacy.html`);
  await page.setContent(`<!doctype html><title>Blog</title><h1>My blog</h1>${html}`);
  return page.frameLocator('iframe');
}

test('make the library public, copy the HTML, and search it on another website', async ({ page }) => {
  await setSwitch(page, true);
  const hub = await openLibrary(page);
  const asked = await servePublicFiles(page, hub);

  // While the repo is private there's no code to copy, only what going public would mean.
  await button(page, 'Settings').click();
  await expect(page.getByText('If you make it public, anyone can read everything in it')).toBeVisible();
  await expect(page.getByLabel('Paste this HTML into your page')).toBeHidden();
  await button(page, 'Done').click();

  hub.isPrivate = false;
  await button(page, 'Settings').click();
  const code = page.getByLabel('Paste this HTML into your page');
  await expect(code).toHaveValue(/^<iframe /);
  const everything = await code.inputValue();
  await page.getByLabel('Articles', { exact: true }).selectOption('food (1)');
  await expect(code).toHaveValue(/tag=food/);
  const onlyFood = await code.inputValue();
  expect(everything + onlyFood).not.toContain('practice-token');
  await button(page, 'Done').click();

  // Public on purpose: the warning goes, and stays away.
  await button(page, 'It’s public on purpose').click();
  await expect(page.getByText('so anyone can read what you save')).toBeHidden();
  await page.reload();
  await expect(titles(page)).toHaveCount(3);
  await expect(page.getByText('so anyone can read what you save')).toBeHidden();

  const frame = await visitSite(page, everything);
  await expect(titles(frame)).toHaveText(['Benches make cities', 'Bread takes time', 'Quiet streets']);
  await expect(frame.getByText('Sit down more')).toHaveCount(0);
  const search = frame.getByRole('searchbox', { name: 'Search these articles' });
  await search.fill('loaf');
  await expect(titles(frame)).toHaveText(['Bread takes time']);
  await search.fill('sit down');   // only in a note, and notes are left out
  await expect(frame.getByText('Nothing matches.')).toBeVisible();
  await search.fill('');
  await frame.getByRole('button', { name: /^cities/ }).click();
  await expect(titles(frame)).toHaveText(['Benches make cities', 'Quiet streets']);

  await expect(titles(await visitSite(page, onlyFood))).toHaveText(['Bread takes time']);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.filter((a) => a.token)).toEqual([]);

  hub.isPrivate = true;
  await expect((await visitSite(page, everything)).getByText('This library can’t be shown.')).toBeVisible();
});

test('a library can’t run code in the embed', async ({ page }) => {
  await setSwitch(page, true);
  const attack = '<img src="x" onerror="document.title=\'attacked\'">';
  const hub = makeHub({ 'library.json': { ...LIBRARY, items: [
    article(1, attack, { description: attack, site: attack, tags: [attack] }),
    { ...article(2, 'A link that is code'), url: 'javascript:alert(1)' },
    article(3, 'An ordinary article'),
  ] } });
  hub.isPrivate = false;
  await servePublicFiles(page, hub);
  await page.goto('/embed.html?repo=me/memex-data');
  // The code is shown as plain text, and the link that is code is left out.
  await expect(titles(page)).toHaveText([attack, 'An ordinary article']);
  await expect(page.getByRole('article').first().getByRole('paragraph')).toHaveText(attack);
  await expect(page.locator('img')).toHaveCount(0);
  await expect(page).toHaveTitle('Memex library');
});

test('switched off, there is no sign of embedding', async ({ page }) => {
  await setSwitch(page, false);
  const hub = makeHub();
  hub.isPrivate = false;
  const asked = await servePublicFiles(page, hub);
  await openApp(page, { hub });
  await page.getByLabel('Your library repo').fill('me/memex-data');
  await page.getByLabel('Access token').fill('practice-token');
  await button(page, 'Connect').click();
  await expect(page.getByText('so anyone can read what you save')).toBeVisible();
  await expect(button(page, 'It’s public on purpose')).toBeHidden();
  await button(page, 'Settings').click();
  await expect(button(page, 'Download a copy (JSON)')).toBeVisible();
  await expect(page.getByText('Embed on a website')).toBeHidden();

  await page.goto('/embed.html?repo=me/memex-data');
  await expect(page.getByText('This library can’t be shown.')).toBeVisible();
  await expect(titles(page)).toHaveCount(0);
  expect(asked).toEqual([]);

  await page.goto('/privacy.html');
  await expect(page.getByRole('heading', { name: 'Your control' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'If you embed your library in a website' })).toBeHidden();
});
