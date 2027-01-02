// How many new matches a night, and how many of them from one site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickSuggestions } from '../engine/pick.mjs';
import { emptyLibrary, normalizeLibrary } from '../shared/lib.js';

const found = (title, siteId, score, extra = {}) => ({ title, siteId, score, foundAt: '2026-03-10T02:00:00Z', ...extra });
const fresh = [
  found('busy 1', 'busy', 0.9), found('busy 2', 'busy', 0.8), found('busy 3', 'busy', 0.7),
  found('quiet 1', 'quiet', 0.6), found('quiet 2', 'quiet', 0.5),
];
const titles = (options) => pickSuggestions({ fresh, kept: [], minScore: 0.35, perNight: 10, ...options }).items.map((s) => s.title);

test('a limit per site keeps its closest matches, and leaves room for other sites', () => {
  assert.deepEqual(titles({ perNight: 3 }), ['busy 1', 'busy 2', 'busy 3']);
  assert.deepEqual(titles({ perNight: 3, perSite: 2 }), ['busy 1', 'busy 2', 'quiet 1']);
  assert.deepEqual(titles({ perSite: 1 }), ['busy 1', 'quiet 1']);
});

test('the limits leave subscriptions and what was already waiting alone', () => {
  const mine = [1, 2, 3].map((n) => found(`mine ${n}`, 'mine', 0.1, { subscribed: true }));
  const kept = [found('waiting', 'busy', 0.65)];
  assert.deepEqual(titles({ fresh: [...fresh, ...mine], kept, perNight: 1, perSite: 1 }), ['mine 1', 'mine 2', 'mine 3', 'busy 1', 'waiting']);
});

test('a new library gets 10 a night, and one that has its own number keeps it', () => {
  assert.equal(emptyLibrary().settings.perNight, 10);
  assert.equal(normalizeLibrary({ settings: { perNight: 25 } }).settings.perNight, 25);
  assert.equal(normalizeLibrary({ settings: { perNight: 25 } }).settings.perSite, 0);
});
