// Subscribing to a site: every new article, not only those that match your library.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickSuggestions } from '../engine/pick.mjs';
import { applyOp, emptyLibrary } from '../shared/lib.js';
import { siteStatus } from '../shared/sites.js';

const TONIGHT = '2026-03-10T02:00:00Z';
const found = (title, extra = {}) => ({ title, foundAt: TONIGHT, published: TONIGHT, ...extra });
const pick = (options) => {
  const { items, added } = pickSuggestions({ fresh: [], kept: [], minScore: 0.35, perNight: 25, ...options });
  return { titles: items.map((s) => s.title), added };
};

test('subscribed articles skip the match score and the nightly limit, and come first', () => {
  const fresh = [
    found('close', { score: 0.8 }), found('closer', { score: 0.9 }), found('far', { score: 0.1 }),
    found('mine, far', { score: 0.05, subscribed: true }), found('mine, no library yet', { subscribed: true }),
  ];
  assert.deepEqual(pick({ fresh, perNight: 1 }), { titles: ['mine, far', 'mine, no library yet', 'closer'], added: 3 });
});

test('subscribed articles wait for you, newest first, whatever they score', () => {
  const kept = [
    found('older', { score: 0.01, subscribed: true, published: '2026-03-01T00:00:00Z' }),
    found('newer', { subscribed: true, published: '2026-03-08T00:00:00Z' }),
    found('no longer matches', { score: 0.1 }),
  ];
  const fresh = [found('tonight', { subscribed: true }), found('from the future', { subscribed: true, published: '2030-01-01T00:00:00Z', foundAt: '2026-03-05T00:00:00Z' })];
  assert.deepEqual(pick({ fresh, kept }).titles, ['tonight', 'newer', 'from the future', 'older']);
});

test('subscribing, when adding a site or later, and going back', () => {
  const lib = emptyLibrary();
  applyOp(lib, { type: 'add-site', site: { id: 'a', url: 'https://example.com', everything: true } });
  applyOp(lib, { type: 'add-site', site: { id: 'b', url: 'https://example.org' } });
  assert.deepEqual(lib.sites.map((s) => s.everything), [true, undefined]);
  applyOp(lib, { type: 'site-mode', id: 'a', everything: false });
  applyOp(lib, { type: 'site-mode', id: 'b', everything: true });
  assert.deepEqual(lib.sites.map((s) => s.everything), [undefined, true]);
});

test('a subscribed site without a feed says it stays on best matches, and asks for the feed', () => {
  const site = { url: 'https://example.com', everything: true };
  const checkedAt = new Date().toISOString();
  const links = siteStatus(site, { page: 'https://example.com', checkedAt });
  assert.match(links.note, /^Showing best matches for now/);
  assert.equal(links.askFeed, true);
  assert.equal(siteStatus(site, { feed: 'https://example.com/feed', checkedAt }).note, '');
  assert.equal(siteStatus({ url: site.url }, { page: 'https://example.com', checkedAt }).note, '');
});
