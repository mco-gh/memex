import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, emptyLibrary, findSite, makeItem, normalizeUrl, search, encodeVector, decodeVector, cosine, parseQuery } from '../shared/lib.js';
import { Library } from '../shared/github.js';
import { installFakeGitHub } from './fake-github.js';
import { parseRobots, isAllowed, parseFeed } from '../engine/web.mjs';
import { officialFeed } from '../engine/sources.mjs';

test('normalizeUrl drops tracking, fragments, www and trailing slashes', () => {
  assert.equal(normalizeUrl('https://www.Example.com/a/b/?utm_source=x&id=3#top'), 'https://example.com/a/b?id=3');
  assert.equal(normalizeUrl('https://example.com/'), 'https://example.com/');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
});

test('adding the same article twice merges tags and notes', () => {
  const lib = emptyLibrary();
  applyOp(lib, { type: 'add-item', item: makeItem({ url: 'https://a.com/x?utm_medium=y', title: 'X', tags: ['One'] }) });
  applyOp(lib, { type: 'add-item', item: makeItem({ url: 'https://www.a.com/x', title: 'X', tags: ['two'], note: 'hi' }) });
  assert.equal(lib.items.length, 1);
  assert.deepEqual(lib.items[0].tags, ['one', 'two']);
  assert.equal(lib.items[0].note, 'hi');
  assert.deepEqual(lib.tags, ['one', 'two']);
});

test('rename and delete tags', () => {
  const lib = emptyLibrary();
  applyOp(lib, { type: 'add-item', item: makeItem({ url: 'https://a.com/1', tags: ['ml', 'ai'] }) });
  applyOp(lib, { type: 'rename-tag', from: 'ml', to: 'ai' });
  assert.deepEqual(lib.items[0].tags, ['ai']);
  applyOp(lib, { type: 'delete-tag', tag: 'ai' });
  assert.deepEqual(lib.items[0].tags, []);
});

test('search: words, tags, sites, phrases and exclusions', () => {
  const items = [
    makeItem({ url: 'https://bakes.com/sourdough', title: 'Sourdough for beginners', tags: ['food'], note: 'try rye' }),
    makeItem({ url: 'https://design.org/undo', title: 'Undo is better than confirm', tags: ['design'] }),
    makeItem({ url: 'https://bakes.com/rye', title: 'Rye bread, explained', tags: ['food', 'design'] }),
  ];
  assert.deepEqual(search(items, 'sourdough').map((i) => i.title), ['Sourdough for beginners']);
  assert.equal(search(items, 'rye').length, 2);
  assert.equal(search(items, 'rye')[0].title, 'Rye bread, explained');   // title beats note
  assert.equal(search(items, 'tag:design').length, 2);
  assert.equal(search(items, 'tag:design -rye').length, 1);
  assert.equal(search(items, 'site:bakes').length, 2);
  assert.equal(search(items, '"better than"').length, 1);
  assert.deepEqual(parseQuery('tag:"two words" x'), { terms: ['x'], tags: ['two words'], sites: [], not: [] });
});

test('watched sites cover their sections', () => {
  const lib = emptyLibrary();
  applyOp(lib, { type: 'add-site', site: { url: 'https://example.com/blog' } });
  assert.ok(findSite(lib, 'https://www.example.com/blog/post'));
  assert.equal(findSite(lib, 'https://example.com/shop/item'), undefined);
});

test('vectors survive encoding', () => {
  const v = Array.from({ length: 384 }, (_, i) => Math.sin(i) / 10);
  assert.ok(cosine(decodeVector(encodeVector(v)), v) > 0.99);
});

test('commit retries when someone else saved first', async () => {
  const gh = installFakeGitHub({ files: { 'library.json': emptyLibrary() } });
  const api = new Library({ repo: 'me/memex-data', token: 'test-token' });
  const { sha } = await api.readLibrary();
  // Another device commits; our write with the old sha must be retried on the new copy.
  const other = emptyLibrary();
  applyOp(other, { type: 'add-item', item: makeItem({ url: 'https://a.com/other' }) });
  gh.write('library.json', other);
  await api.commit([{ type: 'add-item', item: makeItem({ url: 'https://a.com/mine', title: 'Mine' }) }]);
  const saved = gh.read('library.json');
  assert.equal(saved.items.length, 2);
  assert.match(gh.message('library.json'), /Save “Mine”/);
  assert.ok(sha);
  await assert.rejects(new Library({ repo: 'me/memex-data', token: 'wrong' }).check(), /didn’t accept that token/);
  gh.uninstall();
});

test('robots.txt rules', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: Googlebot\nDisallow: /');
  assert.equal(isAllowed(rules, '/private/x'), false);
  assert.equal(isAllowed(rules, '/private/ok/1'), true);
  assert.equal(isAllowed(rules, '/public'), true);
  assert.equal(isAllowed(parseRobots('User-agent: MemexBot\nDisallow: /'), '/a'), false);
});

test('feeds: RSS and Atom', () => {
  const rss = parseFeed('<rss><channel><item><title>A &amp; B</title><link>/a</link><pubDate>Tue, 10 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>Hi</p>]]></description></item></channel></rss>', 'https://x.com/feed');
  assert.deepEqual(rss[0], { url: 'https://x.com/a', title: 'A & B', summary: 'Hi', published: '2026-12-10T10:00:00.000Z' });
  const atom = parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>T</title><link rel="alternate" href="https://y.com/t"/><updated>2026-12-01T00:00:00Z</updated></entry></feed>', 'https://y.com/');
  assert.equal(atom[0].url, 'https://y.com/t');
  assert.equal(parseFeed('<html></html>', 'https://z.com'), null);
});

test('New York Times pages map to their official feeds', () => {
  const feed = (name) => `https://rss.nytimes.com/services/xml/rss/nyt/${name}.xml`;
  assert.equal(officialFeed('https://nytimes.com/'), feed('HomePage'));
  assert.equal(officialFeed('https://www.nytimes.com/section/technology'), feed('Technology'));
  assert.equal(officialFeed('https://www.nytimes.com/section/arts/design/'), feed('ArtandDesign'));
  assert.equal(officialFeed('https://www.nytimes.com/section/constructor'), null);
  assert.equal(officialFeed('https://example.com/'), null);
});
