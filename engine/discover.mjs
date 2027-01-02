#!/usr/bin/env node
// Memex's nightly job. GitHub Actions runs it inside your private library repo:
//
//   node discover.mjs --data <path to your library repo>
//
// 1. Reads library.json (what you saved, the sites you watch, what you dismissed).
// 2. Fetches the text of newly saved articles and turns each into a meaning vector.
// 3. Checks every watched site for new articles (its RSS/Atom feed, or its links).
// 4. Scores each new article by how close it is in meaning to the things you saved, and
//    keeps the best as suggestions. The ones you dismissed don't come back. From sites you
//    subscribed to, it keeps every new article.
// 5. Writes the results under .memex/ for the app to show. It never touches library.json.
//
// Every save changes the scores the next night: that's the learning. A dismissal doesn't: you may
// have read the article already, or hit a paywall, so it says too little about what you like.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { BOT_DIR, DEFAULT_SETTINGS, LIBRARY_PATH, cosine, decodeVector, encodeVector, hasList, hostOf, normalizeLibrary, normalizeUrl } from '../shared/lib.js';
import { MODEL, embed } from './embed.mjs';
import { pickSuggestions } from './pick.mjs';
import { checkSite, feedOnly } from './sources.mjs';
import { readArticle, stripTags } from './web.mjs';

const args = process.argv.slice(2);
const DATA = path.resolve(args.includes('--data') ? args[args.indexOf('--data') + 1] : '.');
const LIMITS = {
  enrichFetches: 80,       // saved articles fetched per run (the first run on a big library takes a few nights)
  perSiteFirstRun: 10,     // a newly watched site: look at its 10 newest articles
  perSite: 25,             // after that: up to 25 new articles per site per night (the rest wait)
  perListFirstRun: 100,    // sites that only give us a list of headlines need no page visits,
  perList: 300,            // so we can consider many more
  totalFetches: 250,       // across all sites
  keepDays: 30,            // suggestions you haven't acted on fade out after a month
  seenPerSite: 3000,
};

const started = Date.now();
const log = (...a) => console.log(...a);
const botPath = (name) => path.join(DATA, BOT_DIR, name);

async function readJSON(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}
async function writeJSON(name, data) {
  await writeFile(botPath(name), `${JSON.stringify(data, null, 1)}\n`);
}
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);

const lib = normalizeLibrary(await readJSON(path.join(DATA, LIBRARY_PATH), null));
await mkdir(path.join(DATA, BOT_DIR), { recursive: true });
const itemsState = await readJSON(botPath('items.json'), {});
const vectors = await readJSON(botPath('vectors.json'), { model: MODEL, items: {} });
const sitesState = await readJSON(botPath('sites.json'), {});
const previous = await readJSON(botPath('suggestions.json'), { items: [] });
if (vectors.model !== MODEL) { vectors.model = MODEL; vectors.items = {}; }

const errors = [];
const counts = { saved: lib.items.length, enriched: 0, sites: lib.sites.length, checked: 0, fresh: 0, added: 0, suggestions: 0 };

// ─── 1. Saved articles: fetch text, compute vectors ───────────────────────────────

const embedText = (item, state) => [item.title === item.url ? state.title : item.title, item.tags.join(', '), item.description || state.description, item.note, state.text || item.excerpt].filter(Boolean).join('. ').slice(0, 2000);

let fetches = 0;
const toEmbed = [];
for (const item of lib.items) {
  const state = itemsState[item.id] || {};
  if (!state.tried && !feedOnly(item.url) && (item.excerpt || '').length < 400 && fetches < LIMITS.enrichFetches) {
    fetches++;
    state.tried = new Date().toISOString();
    try {
      const page = await readArticle(item.url);
      state.text = page.text.slice(0, 3000);
      // Saved from a phone or with just a link, an article may have no title yet: the app shows these.
      Object.assign(state, { title: page.title.slice(0, 300), description: page.description.slice(0, 600), image: page.image, site: page.site });
    } catch (e) {
      state.error = e.message;
    }
  }
  const text = embedText(item, state);
  const h = hash(text);
  if (state.hash !== h || !vectors.items[item.id]) toEmbed.push({ item, text, h, state });
  itemsState[item.id] = state;
}
for (const id of Object.keys(itemsState)) if (!lib.items.some((i) => i.id === id)) delete itemsState[id];
for (const id of Object.keys(vectors.items)) if (!lib.items.some((i) => i.id === id)) delete vectors.items[id];

if (toEmbed.length) {
  log(`Embedding ${toEmbed.length} saved article(s)…`);
  const vecs = await embed(toEmbed.map((t) => t.text));
  toEmbed.forEach(({ item, h, state }, i) => { vectors.items[item.id] = encodeVector(vecs[i]); state.hash = h; });
  counts.enriched = toEmbed.length;
}

const positives = lib.items.filter((i) => vectors.items[i.id]).map((i) => ({ item: i, vec: decodeVector(vectors.items[i.id]) }));

// ─── 2. How close an article is to what you saved ─────────────────────────────────

function score(vec) {
  const sims = positives.map((p) => ({ p, s: cosine(vec, p.vec) })).sort((a, b) => b.s - a.s);
  if (!sims.length) return null;
  const top = sims.slice(0, 3);
  const mean = top.reduce((sum, x) => sum + x.s, 0) / top.length;
  const value = 0.5 * sims[0].s + 0.5 * mean;
  // Tags the closest saved articles share, as suggested tags.
  const tagWeight = new Map();
  for (const { p, s } of sims.slice(0, 6)) if (s > 0.35) for (const t of p.item.tags) tagWeight.set(t, (tagWeight.get(t) || 0) + s);
  return {
    score: Math.round(value * 1000) / 1000,
    because: sims.slice(0, 2).filter((x) => x.s > 0.3).map((x) => x.p.item.id),
    tags: [...tagWeight].filter(([, w]) => w >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t),
  };
}

// ─── 3. Watched sites: find new articles ──────────────────────────────────────────

const known = new Set([...lib.items.map((i) => i.key || normalizeUrl(i.url)), ...lib.dismissed]);
const kept = (previous.items || []).filter((s) =>
  !known.has(s.key) &&
  Date.now() - Date.parse(s.foundAt) < LIMITS.keepDays * 864e5 &&
  lib.sites.some((site) => site.id === s.siteId));
for (const s of kept) known.add(s.key);

const candidates = [];
let budget = LIMITS.totalFetches;
// Subscriptions first: an article that's on two of your sites then counts as one of theirs.
const sites = [...lib.sites].sort((a, b) => !!b.everything - !!a.everything);
for (const site of sites) {
  const state = sitesState[site.id] || {};
  sitesState[site.id] = state;
  state.url = site.url;
  const firstRun = !state.seen?.length;   // also true if every check so far has failed
  let refused = false;                    // the site turned us away: don't keep asking tonight
  const seen = new Set(state.seen || []);
  try {
    const entries = await checkSite(site, state);
    entries.sort((a, b) => (b.published || '').localeCompare(a.published || ''));
    const fresh = [];
    for (const e of entries) {
      const key = normalizeUrl(e.url);
      if (!key || seen.has(key) || known.has(key)) continue;
      fresh.push({ ...e, key });
    }
    const listOnly = !!state.limited;
    const everything = !!site.everything && hasList(state);
    const take = fresh.slice(0, everything
      ? (firstRun ? LIMITS.perSiteFirstRun : LIMITS.perSite)
      : listOnly
      ? (firstRun ? LIMITS.perListFirstRun : LIMITS.perList)
      : Math.min(firstRun ? LIMITS.perSiteFirstRun : LIMITS.perSite, Math.max(0, budget)));
    // On the first run, everything already on the site counts as seen, so only the newest
    // few are considered and the site's back catalogue doesn't flood in later.
    for (const e of firstRun ? fresh : take) seen.add(e.key);
    for (const e of take) {
      let info = { url: e.url, title: e.title, description: '', image: e.image || '', site: '', published: e.published, text: e.summary };
      if (!listOnly && !refused && budget > 0 && !feedOnly(e.url) && ((e.summary || '').length < 600 || !e.title)) {
        budget--;
        try {
          const page = await readArticle(e.url);
          info = { ...page, title: page.title || e.title, published: e.published || page.published, text: page.text || e.summary };
        } catch (err) {
          refused = err.kind === 'refused';
        }
      }
      if (!info.title && everything) info.title = stripTags(info.text || '').slice(0, 80);   // short posts often have none
      if (!info.title) continue;
      const key = normalizeUrl(info.url) || e.key;
      if (known.has(key)) continue;
      known.add(key);
      seen.add(key);
      candidates.push({
        url: info.url,
        key,
        title: stripTags(info.title).slice(0, 300) || info.url,
        description: (info.description || info.text || '').slice(0, 400),
        image: info.image || '',
        site: info.site || site.title || hostOf(info.url),
        siteId: site.id,
        ...(everything ? { subscribed: true } : {}),
        published: info.published || '',
        text: [info.title, info.description, e.keywords, (info.text || '').slice(0, 1500)].filter(Boolean).join('. '),
      });
    }
    state.lastFound = take.length;
    state.checkedAt = new Date().toISOString();
    state.error = null;
    delete state.problem;
    counts.checked++;
    counts.fresh += take.length;
    log(`${hostOf(site.url)}: ${state.feed ? 'feed' : state.news ? 'news list' : 'page links'}, ${take.length} new`);
  } catch (e) {
    state.error = e.message;
    // For the app: why, and what was tried (kept from the last thorough search).
    state.problem = { kind: e.kind || 'other', status: e.status, tried: e.tried || state.problem?.tried || [] };
    state.checkedAt = new Date().toISOString();
    errors.push({ site: site.url, error: e.message });
    log(`${hostOf(site.url)}: ${e.message}`);
  }
  state.seen = [...seen].slice(-LIMITS.seenPerSite);
}
for (const id of Object.keys(sitesState)) if (!lib.sites.some((s) => s.id === id)) delete sitesState[id];

// ─── 4. Score and keep the best ───────────────────────────────────────────────────

const minScore = Number(lib.settings.minScore) || 0.35;
const perNight = Number(lib.settings.perNight) || DEFAULT_SETTINGS.perNight;
const perSite = Number(lib.settings.perSite) || Infinity;
const now = new Date().toISOString();

// With nothing saved there's nothing to match: only subscriptions count.
const worth = positives.length ? candidates : candidates.filter((c) => c.subscribed);
if (worth.length) log(`Embedding ${worth.length} new article(s) from watched sites…`);
const vecs = await embed(worth.map((c) => c.text));
const fresh = worth.map(({ text, ...rest }, i) => ({ ...rest, ...score(vecs[i]), foundAt: now, vec: encodeVector(vecs[i]) }));
// Old suggestions are scored again: what you saved since then counts. So does changing your
// mind about a site. One that failed tonight keeps what it had.
const waiting = kept.map(({ subscribed, ...s }) => {
  const site = lib.sites.find((x) => x.id === s.siteId);
  const still = !!site.everything && (subscribed || hasList(sitesState[site.id]));
  return { ...s, ...score(decodeVector(s.vec)), ...(still ? { subscribed: true } : {}) };
}).filter((s) => s.subscribed || positives.length);
const { items: suggestions, added } = pickSuggestions({ fresh, kept: waiting, minScore, perNight, perSite });
counts.added = added;
counts.suggestions = suggestions.length;

// ─── 5. Write .memex/ ────────────────────────────────────────────────────────────

await writeJSON('items.json', itemsState);
await writeJSON('vectors.json', vectors);
await writeJSON('sites.json', sitesState);
await rm(botPath('negatives.json'), { force: true });   // from when dismissals lowered scores
await writeJSON('suggestions.json', { updatedAt: now, newestAt: added ? now : previous.newestAt, model: MODEL, items: suggestions });
await writeJSON('status.json', {
  lastRun: now,
  seconds: Math.round((Date.now() - started) / 1000),
  counts,
  note: !lib.items.length && !lib.sites.some((s) => s.everything) ? 'Save a few articles first: suggestions are matched against what you saved.'
    : !lib.sites.length ? 'Watch a few sites to get suggestions.'
    : '',
  errors,
});
log(`Done in ${Math.round((Date.now() - started) / 1000)}s:`, counts);
