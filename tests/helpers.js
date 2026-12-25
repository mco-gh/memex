const { expect } = require('@playwright/test');

const button = (page, name) => page.getByRole('button', { name, exact: true });
const NOW = '2026-03-10T12:00:00Z';
const day = (n) => new Date(Date.parse(NOW) - n * 864e5).toISOString();

const article = (n, title, extra = {}) => ({
  id: `i${n}`, url: `https://example.com/a${n}`, key: `https://example.com/a${n}`, title, description: '', excerpt: '', site: 'Example',
  image: '', author: '', published: '', tags: [], note: '', addedAt: day(n), updatedAt: day(n), ...extra,
});
const LIBRARY = {
  version: 1,
  items: [
    article(1, 'Benches make cities', { tags: ['cities', 'design'], note: 'Sit down more' }),
    article(2, 'Bread takes time', { tags: ['food'], description: 'A slow loaf, step by step.' }),
    article(3, 'Quiet streets', { tags: ['cities'] }),
  ],
  sites: [], tags: ['cities', 'design', 'food'], dismissed: [], settings: { minScore: 0.35, perNight: 25 },
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

/**
 * Stands in for GitHub: one private repo, me/memex-data, kept in memory. Any page or
 * browser that is given the same `hub` sees the same files. `hub.down` cuts it off.
 */
function makeHub(files = { 'library.json': LIBRARY }) {
  const hub = { files: new Map(Object.entries(files).map(([path, data]) => [path, { text: JSON.stringify(data), sha: `s-${path}` }])), commits: [], down: false, isPrivate: true };
  hub.read = (path) => JSON.parse(hub.files.get(path)?.text ?? 'null');
  hub.titles = () => hub.read('library.json').items.map((i) => i.title).sort();
  hub.answer = async (route) => {
    const request = route.request(), method = request.method(), path = decodeURIComponent(new URL(request.url()).pathname);
    if (hub.down) return route.abort('internetdisconnected');
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const reply = (status, json) => route.fulfill({ status, headers: CORS, json });
    if (request.headers().authorization !== 'Bearer practice-token') return reply(401, { message: 'Bad credentials' });
    if (!path.startsWith('/repos/me/memex-data')) return reply(404, { message: 'Not Found' });
    const rest = path.slice('/repos/me/memex-data'.length);
    if (!rest) return reply(200, { private: hub.isPrivate, default_branch: 'main', permissions: { push: true }, html_url: 'https://github.com/me/memex-data' });
    if (rest === '/commits/HEAD') {
      const etag = `"${hub.commits.length}"`;
      return request.headers()['if-none-match'] === etag ? route.fulfill({ status: 304, headers: CORS }) : route.fulfill({ headers: { ...CORS, etag }, body: `commit${hub.commits.length}` });
    }
    const name = rest.replace('/contents/', ''), file = hub.files.get(name);
    if (method === 'GET') return file ? reply(200, { sha: file.sha, size: file.text.length, encoding: 'base64', content: Buffer.from(file.text).toString('base64') }) : reply(404, { message: 'Not Found' });
    if (method === 'PUT') {
      const body = request.postDataJSON();
      if (file && body.sha !== file.sha) return reply(409, { message: 'is at a different sha' });
      hub.commits.push(body.message);
      hub.files.set(name, { text: Buffer.from(body.content, 'base64').toString(), sha: `s${hub.commits.length}` });
      return reply(200, { content: { sha: `s${hub.commits.length}` } });
    }
    return reply(404, { message: 'Not Found' });
  };
  return hub;
}

/** Open the app, on a fixed day. */
async function openApp(page, { hub = makeHub(), at = '/' } = {}) {
  await page.clock.setFixedTime(new Date(NOW));
  await page.route('https://api.github.com/**', hub.answer);
  await page.goto(at);
}
/** Connect to the repo, as the third step of setting up says. */
async function connect(page, { token = 'practice-token' } = {}) {
  await page.getByLabel('Your library repo').fill('me/memex-data');
  await page.getByLabel('Access token').fill(token);
  await button(page, 'Connect').click();
}
/** Open the app already connected to a library. */
async function openLibrary(page, options = {}) {
  const hub = options.hub ?? makeHub();
  await openApp(page, { ...options, hub });
  await connect(page);
  await expect(page.getByText('Connected. Your library is ready.')).toBeVisible();
  return hub;
}

/** The articles on screen: their titles, from the top. */
const titles = (page) => page.getByRole('article').getByRole('heading', { level: 3 });
const card = (page, title) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const tab = (page, name) => page.getByRole('tab', { name });

module.exports = { NOW, LIBRARY, article, button, makeHub, openApp, connect, openLibrary, titles, card, tab };
