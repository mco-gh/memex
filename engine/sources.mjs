// How to find new articles on a watched site, and what to do when the site won't say.
//
// The usual way is the site's feed, or the links on its page. If the page turns Memex away
// (or doesn't answer, or has nothing readable on it), Memex looks for a list the site
// publishes for programs: a feed at one of the usual addresses, or the news list
// (a "news sitemap") that its robots.txt names. It never pretends to be something else:
// same user agent, same robots.txt rules, and if every door is closed it says so.
import { COMMON_FEEDS, absolute, fetchText, linksOn, parseFeed, sitemapsOf, toISO, xmlPlain } from './web.mjs';
import { parseHTML } from 'linkedom';
import { cleanFeeds, hostOf } from '../shared/lib.js';

const DAY = 864e5;
const FEED_ACCEPT = 'application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.5';
const MAX_FEED_GUESSES = 6;
const MAX_NEWS_FETCHES = 4;
const SEARCH_AGAIN_DAYS = 7;
// Reasons that won't fix themselves by tomorrow, where another way in is worth looking for.
const CLOSED = new Set(['refused', 'robots', 'silent', 'empty']);

// ─── Official feeds ────────────────────────────────────────────────────────────────

// Publishers whose pages refuse automated visits but who publish official RSS feeds at an
// address the page would have told us. Better than their news list: it has summaries.
const NYT_FEEDS = {
  '': 'HomePage', world: 'World', 'world/africa': 'Africa', 'world/americas': 'Americas', 'world/asia': 'AsiaPacific',
  'world/europe': 'Europe', 'world/middleeast': 'MiddleEast', us: 'US', politics: 'Politics', 'us/politics': 'Politics',
  nyregion: 'NYRegion', business: 'Business', 'business/economy': 'Economy', technology: 'Technology',
  'technology/personaltech': 'PersonalTech', science: 'Science', 'science/space': 'Space', climate: 'Climate',
  health: 'Health', well: 'Well', arts: 'Arts', 'arts/design': 'ArtandDesign', 'arts/music': 'Music',
  'arts/television': 'Television', 'arts/dance': 'Dance', books: 'Books', movies: 'Movies', theater: 'Theater',
  travel: 'Travel', style: 'FashionandStyle', magazine: 'Magazine', realestate: 'RealEstate', opinion: 'Opinion',
  upshot: 'Upshot', food: 'DiningandWine', education: 'Education', obituaries: 'Obituaries',
};

/** The official feed for a site we know refuses page visits, or null. */
export function officialFeed(siteUrl) {
  if (hostOf(siteUrl) !== 'nytimes.com') return null;
  const section = new URL(siteUrl).pathname.toLowerCase().replace(/^\/(section\/)?|\/$/g, '');
  return Object.hasOwn(NYT_FEEDS, section) ? `https://rss.nytimes.com/services/xml/rss/nyt/${NYT_FEEDS[section]}.xml` : null;
}

/** Sites whose article pages we never fetch: they always refuse. */
export const feedOnly = (url) => hostOf(url) === 'nytimes.com';

// ─── News lists (news sitemaps) ────────────────────────────────────────────────────

const list = (node) => (node == null ? [] : Array.isArray(node) ? node : [node]);

/** A sitemap: {lists: [{url, at}]} if it lists other sitemaps, {entries} for its news articles, or null. */
export function parseNewsList(text, base) {
  if (!/<(\w+:)?(urlset|sitemapindex)[\s>]/i.test(text.slice(0, 3000))) return null;
  // A very long list was cut off: close it after its last whole entry.
  if (!/<\/(\w+:)?(urlset|sitemapindex)>\s*$/i.test(text)) text = `${text.slice(0, text.lastIndexOf('</url>') + 6)}</urlset>`;
  let doc;
  try { doc = xmlPlain.parse(text); } catch { return null; }
  if (doc.sitemapindex) {
    return { lists: list(doc.sitemapindex.sitemap).map((s) => ({ url: absolute(s.loc, base), at: toISO(s.lastmod) })).filter((s) => s.url) };
  }
  const entries = [];
  for (const u of list(doc.urlset?.url)) {
    const url = absolute(list(u.loc)[0], base);
    const title = String(list(u.news)[0]?.title ?? '').replace(/\s+/g, ' ').trim();
    if (!url || !title) continue;
    entries.push({
      url, title, summary: '',
      published: toISO(u.news.publication_date || u.lastmod),
      keywords: String(u.news.keywords ?? '').slice(0, 300),
      image: absolute(list(u.image)[0]?.loc, base) || '',
    });
  }
  return { entries };
}

const NOT_NEWS = /video|audio|podcast|image|photo|author|people|profile|collection|tag|topic|section|categor|recipe|archive|quote|product/i;

function rankLists(urls) {
  const score = (u) => { const p = new URL(u).pathname; return (/news/i.test(p) ? 2 : 0) + (/latest|recent|google/i.test(p) ? 1 : 0); };
  return [...new Set(urls)].filter((u) => !NOT_NEWS.test(new URL(u).pathname)).sort((a, b) => score(b) - score(a));
}

// ─── Looking for a way in ──────────────────────────────────────────────────────────

const sectionOf = (siteUrl) => new URL(siteUrl).pathname.replace(/\/$/, '');
const inSection = (entries, section) => (section ? entries.filter((e) => { const p = new URL(e.url).pathname; return p === section || p.startsWith(`${section}/`); }) : entries);
const isRecent = (entries, days) => {
  const dates = entries.map((e) => Date.parse(e.published)).filter(Number.isFinite);
  return !dates.length || Date.now() - Math.max(...dates) < days * DAY;
};

/** Entries of a feed or a news list, whichever the address holds. */
export async function readList(url) {
  const res = await fetchText(url, { accept: FEED_ACCEPT, anyType: true, maxBytes: 12_000_000 });
  const entries = parseFeed(res.text, res.url) || parseNewsList(res.text, res.url)?.entries;
  if (!entries) throw Object.assign(new Error('that address isn’t a feed'), { kind: 'notfeed' });
  return entries;
}

async function tryFeeds(siteUrl, seen, tried) {
  const section = sectionOf(siteUrl);
  const base = `${siteUrl.replace(/[?#].*/, '').replace(/\/?$/, '/')}`;
  const usual = [...new Set(COMMON_FEEDS.flatMap((p) => [new URL(p, base).href, new URL(`/${p}`, siteUrl).href]))].slice(0, MAX_FEED_GUESSES);
  return await firstFeed(seen, { what: 'seen', count: 0 }, section, tried) || await firstFeed(usual, { what: 'feeds', count: 0 }, section, tried);
}

async function firstFeed(urls, step, section, tried) {
  if (!urls.length) return null;
  tried.push(step);
  let silent = 0;
  for (const url of urls) {
    step.count++;
    try {
      const res = await fetchText(url, { accept: FEED_ACCEPT, timeout: 10_000 });
      const all = parseFeed(res.text, res.url);
      if (!all?.length || !isRecent(all, 60)) continue;
      // The whole site's feed only helps someone watching one section if we can tell them apart.
      const under = section && !new URL(url).pathname.startsWith(`${section}/`) ? section : '';
      const entries = inSection(all, under);
      if (entries.length) return { feed: res.url, under, entries };
    } catch (e) {
      if (e.kind === 'robots') { step.count--; step.forbidden = true; }   // not asked
      if (e.kind === 'silent' && ++silent >= 2) break;
    }
  }
  return null;
}

async function findNewsList(siteUrl, tried) {
  const section = sectionOf(siteUrl);
  const named = await sitemapsOf(siteUrl);
  const queue = rankLists(named.length ? named : ['/news-sitemap.xml', '/sitemap.xml'].map((p) => new URL(p, siteUrl).href));
  const step = { what: 'news', count: 0, named: named.length > 0 };
  tried.push(step);
  const asked = new Set();
  while (queue.length && asked.size < MAX_NEWS_FETCHES) {
    const url = queue.shift();
    if (asked.has(url)) continue;
    asked.add(url);
    step.count++;
    try {
      const res = await fetchText(url, { accept: FEED_ACCEPT, anyType: true, maxBytes: 12_000_000, timeout: 15_000 });
      const found = parseFeed(res.text, res.url) ? { entries: parseFeed(res.text, res.url) } : parseNewsList(res.text, res.url);
      if (found?.lists) {
        const newest = found.lists.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20).map((l) => l.url);
        queue.unshift(...rankLists(newest).slice(0, 2));
      } else if (found?.entries.length && isRecent(found.entries, 14)) {
        const entries = inSection(found.entries, section);
        if (entries.length) return { news: res.url, under: section, entries };
      }
    } catch (e) {
      if (e.kind === 'robots') { step.count--; step.forbidden = true; }   // not asked
      if (e.kind === 'silent') break;
    }
  }
  return null;
}

/**
 * Where to find a site's new articles:
 *   {feed | news | page, under?, limited?, why?, entries?}
 * `limited` means the site's pages turn us away, so titles and summaries come from the list
 * alone. Throws an error with a `kind`, and what was `tried`, if there's no way in.
 */
export async function findSource(siteUrl, { deep = true, seen = [] } = {}) {
  const official = officialFeed(siteUrl);
  if (official) return { feed: official, limited: true, why: 'refused' };

  const tried = [];
  const fail = (e) => Object.assign(e, { tried });
  let front;
  try {
    front = await fetchText(siteUrl);
  } catch (e) {
    if (!deep || !CLOSED.has(e.kind)) throw e;
    tried.push({ what: 'page' });
    const found = await tryFeeds(siteUrl, seen, tried) || await findNewsList(siteUrl, tried);
    if (found) return { ...found, limited: true, why: e.kind };
    throw fail(e);
  }

  const { text, type, url } = front;
  if (/xml|rss|atom/.test(type) && parseFeed(text, url)) return { feed: url };
  const { document } = parseHTML(text);
  const advertised = [...document.querySelectorAll('link[rel~="alternate"]')]
    .filter((l) => /(rss|atom)\+xml|application\/xml|text\/xml/i.test(l.getAttribute('type') || ''))
    .map((l) => absolute(l.getAttribute('href'), url))
    .filter(Boolean)
    .filter((f) => !/comments?\b/i.test(f));
  // A site often lists several feeds; prefer one under the watched section.
  const path = sectionOf(siteUrl);
  advertised.sort((a, b) => (new URL(b).pathname.startsWith(path) ? 1 : 0) - (new URL(a).pathname.startsWith(path) ? 1 : 0));
  const guesses = COMMON_FEEDS.flatMap((p) => [new URL(p, `${url.replace(/\/?$/, '/')}`).href, new URL(`/${p}`, url).href]);
  const candidates = [...new Set([...[...advertised, ...guesses].slice(0, 8), ...seen])];
  for (const candidate of candidates) {
    try {
      const res = await fetchText(candidate, { accept: FEED_ACCEPT });
      if (parseFeed(res.text, res.url)?.length) return { feed: res.url };
    } catch {}
  }

  const links = linksOn(document, url, siteUrl);
  if (links.length >= 3) return { page: url };
  // Next to nothing on the page: often it's built by JavaScript, which Memex doesn't run.
  if (deep) {
    tried.push({ what: 'page' }, { what: 'feeds', count: candidates.length });
    const found = await findNewsList(siteUrl, tried);
    if (found) return { ...found, why: 'empty' };
  }
  if (links.length) return { page: url };
  throw fail(Object.assign(new Error('no articles found on the page'), { kind: 'empty' }));
}

async function readSource(state, siteUrl) {
  if (state.feed || state.news) {
    const entries = await readList(state.feed || state.news);
    return inSection(entries, state.under);
  }
  const { text, url } = await fetchText(state.page);
  const entries = linksOn(parseHTML(text).document, url, siteUrl);
  if (!entries.length) throw Object.assign(new Error('no articles found on the page'), { kind: 'empty' });
  return entries;
}

// ─── Checking a site ───────────────────────────────────────────────────────────────

const SOURCE_KEYS = ['feed', 'news', 'page', 'under', 'limited', 'why'];
const forget = (state) => { for (const k of SOURCE_KEYS) delete state[k]; };

/**
 * Tonight's entries for a watched site. `state` is what we remember about it between nights:
 * it's updated with the source that works. Throws (with a `kind`) if nothing does.
 */
export async function checkSite(site, state) {
  const daysSince = (t) => (Date.now() - (Date.parse(t) || 0)) / DAY;
  const hasSource = () => state.feed || state.news || state.page;
  const chosen = site.feed || '';   // a feed address you gave in the app
  if ((state.chosen || '') !== chosen) {
    forget(state);
    delete state.searchedAt;
    delete state.problem;
    state.failures = 0;
  }
  state.chosen = chosen;
  // Feeds the extension saw advertised on the site, when you pressed Watch this site.
  const seen = cleanFeeds(site.feeds);
  const more = seen.some((f) => !(state.seenFeeds || []).includes(f));
  if (more && !state.feed) {   // something new to try: don't wait for next week's search
    delete state.searchedAt;
    delete state.sourceAt;
  }
  state.seenFeeds = seen;
  if (chosen) {
    const entries = await readList(chosen);
    state.feed = chosen;
    return entries;
  }

  // Looking everywhere means a dozen requests, so a site with no way in gets that once a
  // week. On the other nights Memex only tries its page, in case it has opened up.
  const search = async () => {
    const deep = daysSince(state.searchedAt) >= SEARCH_AGAIN_DAYS;
    try {
      const { entries, ...source } = await findSource(site.url, { deep, seen });
      forget(state);
      Object.assign(state, source, { sourceAt: new Date().toISOString(), failures: 0 });
      delete state.searchedAt;
      return entries;
    } catch (e) {
      if (deep) state.searchedAt = new Date().toISOString();
      throw e;
    }
  };

  if (hasSource()) {
    let entries;
    // Every week, see if there's something better than the page's links or a news list.
    if ((!state.feed && daysSince(state.sourceAt) > SEARCH_AGAIN_DAYS) || state.failures >= 3) {
      try { entries = await search(); } catch { state.sourceAt = new Date().toISOString(); }
    }
    try {
      entries ??= await readSource(state, site.url);
      state.failures = 0;
      return entries;
    } catch (e) {
      state.failures = (state.failures || 0) + 1;
      if (!CLOSED.has(e.kind) && e.kind !== 'gone' && e.kind !== 'notfeed') throw e;   // a passing problem: same again tomorrow
      if (e.kind === 'silent' && state.failures < 3) throw e;
      forget(state);
    }
  }
  return await search() ?? await readSource(state, site.url);
}
