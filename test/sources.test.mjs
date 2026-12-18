// How the nightly job finds a way in when a site's page turns it away. No network: a fake
// fetch answers from a table, and anything not in it is a 404.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { checkSite, parseNewsList } from '../engine/sources.mjs';
import { siteStatus } from '../shared/sites.js';
import { applyOp, cleanFeeds, emptyLibrary } from '../shared/lib.js';

const realFetch = globalThis.fetch;
let pages, asked;
let n = 0;
const host = () => `site${n}.test`;   // a new host each time: robots.txt is remembered per site
beforeEach(() => {
  n++;
  pages = {}; asked = [];
  globalThis.fetch = async (url) => {
    const { pathname, hostname } = new URL(url);
    assert.equal(hostname, host());
    asked.push(pathname);
    const page = pages[pathname] ?? 404;
    if (page === 'silent') throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    if (page === 'nosite') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    const res = typeof page === 'number' ? new Response('no', { status: page }) : new Response(page, { headers: { 'content-type': pathname.endsWith('.gz') ? 'application/octet-stream' : 'text/html' } });
    Object.defineProperty(res, 'url', { value: String(url) });
    return res;
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const now = () => new Date().toISOString();
const rss = (...paths) => `<rss><channel>${paths.map((p) => `<item><title>About ${p}</title><link>${p}</link><pubDate>${now()}</pubDate></item>`).join('')}</channel></rss>`;
const news = (...paths) => `<?xml version="1.0"?><urlset xmlns="x" xmlns:news="y">${paths.map((p) => `<url><loc>https://${host()}${p}</loc><news:news><news:publication_date>${now()}</news:publication_date><news:title>About ${p} &amp; more</news:title><news:keywords>one, two</news:keywords></news:news></url>`).join('')}</urlset>`;
const site = (path = '/', more = {}) => ({ url: `https://${host()}${path}`, ...more });
const kindOf = async (p) => { try { await p; return 'ok'; } catch (e) { return e.kind; } };

test('a refused page: a feed at a usual address is found', { timeout: 60000 }, async () => {
  pages = { '/': 403, '/rss': rss('/a') };
  const state = {};
  const entries = await checkSite(site(), state);
  assert.equal(entries[0].title, 'About /a');
  assert.equal(state.feed, `https://${host()}/rss`);
  assert.equal(state.limited, true);
  assert.equal(state.why, 'refused');
});

test('a refused page: the news list robots.txt names is used, through an index and gzip', { timeout: 60000 }, async () => {
  pages = {
    '/': 403,
    '/robots.txt': `User-agent: *\nDisallow: /private\nSitemap: https://${host()}/video-news.xml\nSitemap: https://${host()}/news-index.xml`,
    '/news-index.xml': `<sitemapindex><sitemap><loc>https://${host()}/news-old.xml</loc><lastmod>2020-01-01</lastmod></sitemap><sitemap><loc>https://${host()}/news-new.xml.gz</loc><lastmod>${now()}</lastmod></sitemap></sitemapindex>`,
    '/news-new.xml.gz': gzipSync(news('/world/a', '/tech/b')),
  };
  const state = {};
  const entries = await checkSite(site(), state);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].title, 'About /world/a & more');
  assert.equal(entries[0].keywords, 'one, two');
  assert.match(state.news, /news-new\.xml\.gz$/);
  assert.ok(!asked.includes('/video-news.xml'));
});

test('watching a section keeps to that section', { timeout: 60000 }, async () => {
  pages = { '/tech': 403, '/robots.txt': `Sitemap: https://${host()}/news.xml`, '/news.xml': news('/world/a', '/tech/b', '/technical/c') };
  const state = {};
  assert.deepEqual((await checkSite(site('/tech'), state)).map((e) => new URL(e.url).pathname), ['/tech/b']);
  assert.deepEqual((await checkSite(site('/tech'), state)).map((e) => new URL(e.url).pathname), ['/tech/b']);
});

test('robots.txt is obeyed while looking', { timeout: 60000 }, async () => {
  pages = { '/robots.txt': `User-agent: *\nDisallow: /\nSitemap: https://${host()}/news.xml`, '/': rss('/a'), '/news.xml': news('/a') };
  assert.equal(await kindOf(checkSite(site(), {})), 'robots');
  assert.deepEqual(asked, ['/robots.txt']);
});

test('a site with no way in is searched thoroughly once a week, and lightly in between', { timeout: 60000 }, async () => {
  pages = { '/': 403 };
  const state = {};
  let error;
  await checkSite(site(), state).catch((e) => { error = e; });
  assert.equal(error.kind, 'refused');
  assert.deepEqual(error.tried.map((t) => t.what), ['page', 'feeds', 'news']);
  asked = [];
  assert.equal(await kindOf(checkSite(site(), state)), 'refused');
  assert.deepEqual(asked, ['/']);
  state.searchedAt = new Date(Date.now() - 8 * 864e5).toISOString();
  pages['/feed'] = rss('/a');
  assert.equal((await checkSite(site(), state)).length, 1);
});

test('a site that starts refusing is recovered the same night', { timeout: 60000 }, async () => {
  pages = { '/': 403, '/feed': rss('/a') };
  const state = { page: `https://${host()}/`, sourceAt: now() };
  assert.equal((await checkSite(site(), state)).length, 1);
  assert.equal(state.page, undefined);
  assert.match(state.feed, /\/feed$/);
});

test('a passing problem does not lose the feed', { timeout: 60000 }, async () => {
  pages = { '/feed': 503 };
  const state = { feed: `https://${host()}/feed`, sourceAt: now() };
  assert.equal(await kindOf(checkSite(site(), state)), 'server');
  assert.match(state.feed, /\/feed$/);
  assert.deepEqual(asked.filter((p) => p !== '/robots.txt'), ['/feed']);
});

test('a feed address you give is used, and forgotten when you take it back', { timeout: 60000 }, async () => {
  pages = { '/': 403, '/mine.xml': rss('/a'), '/page': '<p>hello</p>' };
  const state = {};
  assert.equal((await checkSite(site('/', { feed: `https://${host()}/mine.xml` }), state)).length, 1);
  assert.equal(await kindOf(checkSite(site('/', { feed: `https://${host()}/page` }), state)), 'notfeed');
  assert.equal(await kindOf(checkSite(site(), state)), 'refused');
  assert.equal(state.feed, undefined);
});

test('wrong addresses are named as such, without a search', async () => {
  pages = { '/': 'nosite' };
  assert.equal(await kindOf(checkSite(site(), {})), 'nosite');
  assert.equal(await kindOf(checkSite(site('/old'), {})), 'gone');
});

test('a news list cut off in the middle still reads', () => {
  const text = news('/a', '/b', '/c');
  assert.equal(parseNewsList(text.slice(0, text.lastIndexOf('<news:title>')), 'https://x.com/').entries.length, 2);
});

test('the app explains each kind of problem, including ones recorded before kinds existed', () => {
  const s = { url: 'https://x.com/', title: 'x' };
  const old = siteStatus(s, { error: 'HTTP 403', checkedAt: now() });
  assert.match(old.text, /turns away automated visits/);
  assert.equal(old.askFeed, true);
  assert.equal(siteStatus(s, { error: 'HTTP 404', checkedAt: now() }).askFeed, false);
  assert.equal(siteStatus(s, undefined).text, 'First check tonight');
  assert.equal(siteStatus({ ...s, feed: 'https://x.com/f' }, { error: 'HTTP 403' }).bad, false);   // not checked yet
  assert.match(siteStatus({ ...s, feed: 'https://x.com/f' }, { chosen: 'https://x.com/f', error: 'e', problem: { kind: 'notfeed' } }).text, /isn’t a feed/);
  assert.match(siteStatus(s, { news: 'https://x.com/n', limited: true, why: 'refused', checkedAt: now(), lastFound: 2 }).note, /headlines the site publishes/);
});

test('setting and clearing a feed address', () => {
  const lib = emptyLibrary();
  applyOp(lib, { type: 'add-site', site: { id: 's', url: 'https://x.com/' } });
  applyOp(lib, { type: 'site-feed', id: 's', feed: 'https://www.x.com/f.xml' });
  assert.equal(lib.sites[0].feed, 'https://www.x.com/f.xml');
  applyOp(lib, { type: 'site-feed', id: 's', feed: '' });
  assert.equal('feed' in lib.sites[0], false);
});

test('feeds seen by the extension: comment feeds and personal ones are left out', () => {
  assert.deepEqual(cleanFeeds(['https://x.com/feed/', 'https://x.com/feed/', 'https://x.com/comments/feed/', 'https://x.com/me.private.atom?token=abc', 'https://x.com/f?auth_key=1', 'https://u:p@x.com/f', 'javascript:1', 'https://x.com/?format=rss', null]),
    ['https://x.com/feed/', 'https://x.com/?format=rss']);
  assert.deepEqual(cleanFeeds(undefined), []);
});

test('watching again from the extension adds the feed to a site already watched', () => {
  const lib = emptyLibrary();
  applyOp(lib, { type: 'add-site', site: { id: 's', url: 'https://x.com' } });
  applyOp(lib, { type: 'add-site', site: { url: 'https://www.x.com', feeds: ['https://x.com/f.xml'] } });
  assert.equal(lib.sites.length, 1);
  assert.deepEqual(lib.sites[0].feeds, ['https://x.com/f.xml']);
});

test('a feed the extension saw gets a refusing site going the next night', { timeout: 60000 }, async () => {
  pages = { '/': 403, '/odd/place.xml': rss('/a') };
  const state = {};
  assert.equal(await kindOf(checkSite(site(), state)), 'refused');
  const feeds = [`https://${host()}/odd/place.xml`];
  assert.equal((await checkSite(site('/', { feeds }), state)).length, 1);
  assert.equal(state.feed, feeds[0]);
  assert.equal(state.limited, true);
});
