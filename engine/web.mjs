// Polite fetching for the nightly job: one identified user agent, robots.txt obeyed,
// timeouts, size limits, and a small pause between requests to the same site.
import { gunzipSync } from 'node:zlib';
import { Readability } from '@mozilla/readability';
import { XMLParser } from 'fast-xml-parser';
import { parseHTML } from 'linkedom';
import { normalizeUrl, hostOf } from '../shared/lib.js';

export const USER_AGENT = 'MemexBot/1.0 (+https://mco.dev/memex/; personal reading list, checks once a day)';
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 3_000_000;
const PER_HOST_GAP_MS = 1_000;

const lastHit = new Map();
const robotsCache = new Map();

/** An error that says why: the app turns `kind` into an explanation and some advice. */
function problem(kind, message, status) {
  return Object.assign(new Error(message), { kind, status });
}

function httpProblem(status) {
  if (status === 401 || status === 403 || status === 451) return problem('refused', `the site refuses automated visits (HTTP ${status})`, status);
  if (status === 404 || status === 410) return problem('gone', `nothing at this address (HTTP ${status})`, status);
  if (status === 429) return problem('busy', 'the site asked Memex to slow down (HTTP 429)', status);
  return problem(status >= 500 ? 'server' : 'other', `HTTP ${status}`, status);
}

function networkProblem(e) {
  if (e.kind) return e;
  if (/ENOTFOUND/.test(e.cause?.code)) return problem('nosite', 'there’s no site at this address');
  return problem('silent', 'the site didn’t answer');
}

export async function fetchText(url, { accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', skipRobots = false, anyType = false, timeout = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  if (!skipRobots && !(await allowedByRobots(url))) throw problem('robots', 'blocked by robots.txt');
  const host = hostOf(url);
  const wait = (lastHit.get(host) || 0) + PER_HOST_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(host, Date.now());

  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Language': 'en;q=0.9,*;q=0.5' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw networkProblem(e);
  }
  if (!res.ok) {
    res.body?.cancel().catch(() => {});
    throw httpProblem(res.status);
  }
  const type = res.headers.get('content-type') || '';
  if (!anyType && /^(image|video|audio)\/|application\/(pdf|zip|octet-stream)/.test(type)) throw problem('other', `not a web page (${type.split(';')[0]})`);
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of res.body) {
      chunks.push(chunk);
      size += chunk.length;
      if (size > maxBytes) break;
    }
  } catch (e) {
    throw networkProblem(e);
  }
  let bytes = Buffer.concat(chunks).subarray(0, maxBytes);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {   // a .gz file, as sitemaps often are
    try { bytes = gunzipSync(bytes, { maxOutputLength: 4 * maxBytes }); } catch { throw problem('other', 'couldn’t unpack it'); }
  }
  const charset = /charset=([\w-]+)/i.exec(type)?.[1] || 'utf-8';
  let text;
  try { text = new TextDecoder(charset).decode(bytes); } catch { text = new TextDecoder().decode(bytes); }
  return { text, type, url: res.url || url };
}

// ─── robots.txt ────────────────────────────────────────────────────────────────────

async function allowedByRobots(url) {
  const { pathname, search } = new URL(url);
  return isAllowed((await robotsOf(url)).rules, pathname + search);
}

/** The sitemaps a site's robots.txt names. */
export async function sitemapsOf(url) {
  return (await robotsOf(url)).sitemaps;
}

function robotsOf(url) {
  const { origin } = new URL(url);
  if (!robotsCache.has(origin)) {
    robotsCache.set(origin, (async () => {
      try {
        const { text, url: base } = await fetchText(`${origin}/robots.txt`, { accept: 'text/plain', skipRobots: true });
        const sitemaps = [...text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => absolute(m[1], base)).filter(Boolean);
        return { rules: parseRobots(text), sitemaps };
      } catch {
        return { rules: [], sitemaps: [] };   // no robots.txt (or unreachable): nothing is disallowed
      }
    })());
  }
  return robotsCache.get(origin);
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
  const mine = groups.find((g) => g.agents.some((a) => a !== '*' && 'memexbot'.includes(a)));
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
/** For sitemaps: plain values, with the news: and image: prefixes dropped. */
export const xmlPlain = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, trimValues: true, processEntities: { enabled: true, maxTotalExpansions: 1e6, maxExpandedLength: 5e7 } });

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

export const COMMON_FEEDS = ['feed', 'rss', 'feed.xml', 'rss.xml', 'atom.xml', 'index.xml', 'feed/atom', 'rss/index.xml', 'feeds/posts/default', '?format=rss'];

// Paths that are lists, not articles.
const NOT_ARTICLE = /\/(tags?|categor(y|ies)|topics?|authors?|page|search|login|signin|signup|subscribe|account|about|contact|privacy|terms|feed|rss|newsletters?|podcasts?|video|events?|jobs|careers|shop|store|cart)(\/|$)|\.(jpe?g|png|gif|svg|webp|pdf|zip|mp3|mp4|xml)$/i;

/** Links on a page that look like articles, for sites without a feed. */
export function linksOn(document, url, siteUrl) {
  const base = new URL(url);
  const sectionPath = new URL(siteUrl).pathname.replace(/\/$/, '');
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

export function toISO(value) {
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}
