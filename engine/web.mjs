// Polite fetching for the nightly job: one identified user agent, robots.txt obeyed,
// timeouts, size limits, and a small pause between requests to the same site.
import { Readability } from '@mozilla/readability';
import { XMLParser } from 'fast-xml-parser';
import { parseHTML } from 'linkedom';
import { normalizeUrl, hostOf } from '../shared/lib.js';

export const USER_AGENT = 'ReaderBot/1.0 (+https://mco.dev/reader/; personal reading list, checks once a day)';
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 3_000_000;
const PER_HOST_GAP_MS = 1_000;

const lastHit = new Map();
const robotsCache = new Map();

export async function fetchText(url, { accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', skipRobots = false } = {}) {
  if (!skipRobots && !(await allowedByRobots(url))) throw new Error('blocked by robots.txt');
  const host = hostOf(url);
  const wait = (lastHit.get(host) || 0) + PER_HOST_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(host, Date.now());

  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Language': 'en;q=0.9,*;q=0.5' },
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (/^(image|video|audio)\/|application\/(pdf|zip|octet-stream)/.test(type)) throw new Error(`not a web page (${type.split(';')[0]})`);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { reader.cancel(); break; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size > MAX_BYTES ? MAX_BYTES : size);
  let at = 0;
  for (const c of chunks) { bytes.set(c.subarray(0, bytes.length - at), at); at += c.length; if (at >= bytes.length) break; }
  const charset = /charset=([\w-]+)/i.exec(type)?.[1] || 'utf-8';
  let text;
  try { text = new TextDecoder(charset).decode(bytes); } catch { text = new TextDecoder().decode(bytes); }
  return { text, type, url: res.url || url };
}

// ─── robots.txt ────────────────────────────────────────────────────────────────────

async function allowedByRobots(url) {
  const { origin, pathname, search } = new URL(url);
  if (!robotsCache.has(origin)) {
    robotsCache.set(origin, (async () => {
      try {
        const { text } = await fetchText(`${origin}/robots.txt`, { accept: 'text/plain', skipRobots: true });
        return parseRobots(text);
      } catch {
        return [];   // no robots.txt (or unreachable): nothing is disallowed
      }
    })());
  }
  return isAllowed(await robotsCache.get(origin), pathname + search);
}

/** The Allow/Disallow rules that apply to us: our own group if there is one, else "*". */
export function parseRobots(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([\w-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (current && (key === 'allow' || key === 'disallow')) current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== '*' && 'readerbot'.includes(a)));
  return (mine || groups.find((g) => g.agents.includes('*')))?.rules || [];
}

export function isAllowed(rules, path) {
  let best = null;
  for (const rule of rules) {
    if (!rule.path) continue;    // "Disallow:" with nothing means allow all
    const re = new RegExp(`^${rule.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`);
    if (re.test(path) && (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow))) best = rule;
  }
  return !best || best.allow;
}

// ─── Feeds ─────────────────────────────────────────────────────────────────────────

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text', cdataPropName: '#cdata', trimValues: true });

function textOf(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return textOf(node[0]);
  return String(node['#cdata'] ?? node['#text'] ?? '');
}

function list(node) {
  return node == null ? [] : Array.isArray(node) ? node : [node];
}

/** Entries of an RSS, Atom or RDF feed: [{url, title, summary, published}], or null if it isn't one. */
export function parseFeed(text, base) {
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 2000))) return null;
  let doc;
  try { doc = xml.parse(text); } catch { return null; }
  const channel = doc.rss?.channel || doc['rdf:RDF'];
  const raw = channel ? list(channel.item || doc['rdf:RDF']?.item) : list(doc.feed?.entry);
  if (!channel && !doc.feed) return null;
  const entries = [];
  for (const e of raw) {
    let link = '';
    if (channel) link = textOf(e.link) || (e.guid?.['@isPermaLink'] !== 'false' ? textOf(e.guid) : '');
    else {
      const links = list(e.link);
      const alt = links.find((l) => !l['@rel'] || l['@rel'] === 'alternate') || links[0];
      link = alt?.['@href'] || '';
    }
    const url = absolute(link, base);
    if (!url) continue;
    entries.push({
      url,
      title: stripTags(textOf(e.title)),
      summary: stripTags(textOf(e['content:encoded']) || textOf(e.content) || textOf(e.description) || textOf(e.summary)),
      published: toISO(textOf(e.pubDate) || textOf(e.published) || textOf(e.updated) || textOf(e['dc:date'])),
    });
  }
  return entries;
}

const COMMON_FEEDS = ['feed', 'rss', 'feed.xml', 'rss.xml', 'atom.xml', 'index.xml', 'feed/atom', 'rss/index.xml', 'feeds/posts/default', '?format=rss'];

/**
 * How to find new articles on a watched site: its RSS/Atom feed if it has one,
 * otherwise the links on the page itself. Returns {feed} or {page}.
 */
export async function findSource(siteUrl) {
  const { text, type, url } = await fetchText(siteUrl);
  if (/xml|rss|atom/.test(type) && parseFeed(text, url)) return { feed: url };
  const { document } = parseHTML(text);
  const advertised = [...document.querySelectorAll('link[rel~="alternate"]')]
    .filter((l) => /(rss|atom)\+xml|application\/xml|text\/xml/i.test(l.getAttribute('type') || ''))
    .map((l) => absolute(l.getAttribute('href'), url))
    .filter(Boolean)
    .filter((f) => !/comments?\b/i.test(f));
  // A site often lists several feeds; prefer one under the watched section.
  const path = new URL(siteUrl).pathname.replace(/\/$/, '');
  advertised.sort((a, b) => (new URL(b).pathname.startsWith(path) ? 1 : 0) - (new URL(a).pathname.startsWith(path) ? 1 : 0));
  const guesses = COMMON_FEEDS.flatMap((p) => [new URL(p, `${url.replace(/\/?$/, '/')}`).href, new URL(`/${p}`, url).href]);
  for (const candidate of [...new Set([...advertised, ...guesses])].slice(0, 8)) {
    try {
      const res = await fetchText(candidate, { accept: 'application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.5' });
      const entries = parseFeed(res.text, res.url);
      if (entries?.length) return { feed: res.url };
    } catch {}
  }
  return { page: url };
}

export async function readFeed(feedUrl) {
  const { text, url } = await fetchText(feedUrl, { accept: 'application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.5' });
  const entries = parseFeed(text, url);
  if (!entries) throw new Error('the feed is no longer a feed');
  return entries;
}

// Paths that are lists, not articles.
const NOT_ARTICLE = /\/(tags?|categor(y|ies)|topics?|authors?|page|search|login|signin|signup|subscribe|account|about|contact|privacy|terms|feed|rss|newsletters?|podcasts?|video|events?|jobs|careers|shop|store|cart)(\/|$)|\.(jpe?g|png|gif|svg|webp|pdf|zip|mp3|mp4|xml)$/i;

/** Links on a page that look like articles, for sites without a feed. */
export async function readPageLinks(pageUrl) {
  const { text, url } = await fetchText(pageUrl);
  const { document } = parseHTML(text);
  const base = new URL(url);
  const sectionPath = new URL(pageUrl).pathname.replace(/\/$/, '');
  const seen = new Set();
  const out = [];
  for (const a of document.querySelectorAll('a[href]')) {
    const href = absolute(a.getAttribute('href'), url);
    if (!href) continue;
    const u = new URL(href);
    if (hostOf(href) !== hostOf(base.href) || NOT_ARTICLE.test(u.pathname)) continue;
    if (sectionPath && sectionPath !== '' && !u.pathname.startsWith(sectionPath)) continue;
    const segments = u.pathname.split('/').filter(Boolean);
    const last = segments.at(-1) || '';
    const looksLikeArticle = /\d{4}\/\d{1,2}/.test(u.pathname) || last.split('-').length >= 4 || (segments.length >= 2 && last.length >= 25);
    const title = stripTags(a.textContent);
    if (!looksLikeArticle && title.length < 30) continue;
    const key = normalizeUrl(href);
    if (!key || key === normalizeUrl(url) || seen.has(key)) continue;
    seen.add(key);
    out.push({ url: href, title: title.length >= 12 ? title.slice(0, 300) : '', summary: '', published: '' });
    if (out.length >= 40) break;
  }
  return out;
}

// ─── Articles ──────────────────────────────────────────────────────────────────────

/** Title, description, image, date and main text of an article page. */
export async function readArticle(pageUrl) {
  const { text, url } = await fetchText(pageUrl);
  const { document } = parseHTML(text);
  const meta = (sel) => document.querySelector(sel)?.getAttribute('content')?.trim() || '';
  const info = {
    url,
    title: meta('meta[property="og:title"]') || meta('meta[name="twitter:title"]') || document.querySelector('title')?.textContent?.trim() || '',
    description: meta('meta[property="og:description"]') || meta('meta[name="description"]') || meta('meta[name="twitter:description"]'),
    image: absolute(meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]'), url) || '',
    site: meta('meta[property="og:site_name"]'),
    published: toISO(meta('meta[property="article:published_time"]') || meta('meta[name="date"]') || meta('meta[itemprop="datePublished"]') || document.querySelector('time[datetime]')?.getAttribute('datetime') || ''),
    lang: document.documentElement?.getAttribute('lang') || '',
    text: '',
  };
  try {
    const article = new Readability(document, { charThreshold: 300 }).parse();
    info.text = (article?.textContent || '').replace(/\s+/g, ' ').trim();
    if (!info.title && article?.title) info.title = article.title;
  } catch {}
  if (!info.text) info.text = (document.body?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 5000);
  return info;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────────

export function absolute(href, base) {
  if (!href) return null;
  try {
    const u = new URL(String(href).trim(), base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export function stripTags(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/\s+/g, ' ')
    .trim();
}

function toISO(value) {
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}
