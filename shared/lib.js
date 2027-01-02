// Memex's data model, shared by the web app, the browser extension and the nightly
// discovery engine (GitHub Actions). Pure functions only: no DOM, no network.
//
// Your library is one file, library.json, in a private GitHub repo you own:
//
//   { version, items: [Item], sites: [Site], tags: [string], dismissed: [url], settings }
//
// A site is {id, url, title, addedAt, everything?, feed?, feeds?}. With `everything` you're
// subscribed to it: all its new articles go to Discover, not only those that match.
//
// You (the app and the extension) are the only writers of library.json. The nightly
// workflow only ever writes files under .memex/, so the two never conflict.

export const LIBRARY_PATH = 'library.json';
export const BOT_DIR = '.memex';
export const WORKFLOW = 'discover.yml';

export const DEFAULT_SETTINGS = Object.freeze({
  minScore: 0.35,   // how close a new article must be to things you saved (0–1)
  perNight: 10,     // most matches added per night
  perSite: 0,       // most of those from any one site (0: no limit)
});

export function emptyLibrary() {
  return { version: 1, items: [], sites: [], tags: [], dismissed: [], settings: { ...DEFAULT_SETTINGS } };
}

/** Fill in anything an older or hand-edited library.json is missing. */
export function normalizeLibrary(lib) {
  const out = { ...emptyLibrary(), ...(lib && typeof lib === 'object' ? lib : {}) };
  for (const key of ['items', 'sites', 'tags', 'dismissed']) if (!Array.isArray(out[key])) out[key] = [];
  out.settings = { ...DEFAULT_SETTINGS, ...(out.settings || {}) };
  out.items = out.items.filter((i) => i && i.id && i.url).map((i) => ({ ...i, tags: Array.isArray(i.tags) ? i.tags : [] }));
  return out;
}

export function newId() {
  const rand = crypto.getRandomValues(new Uint8Array(4));
  return Date.now().toString(36) + Array.from(rand, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 5);
}

// Tracking parameters that make the same article look like two different ones.
const JUNK_PARAM = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref|ref_src|ref_url|source|src|share|si|smid|cmpid|_hsenc|_hsmi|mkt_tok|guccounter|cid)$/i;

/** One canonical form per article: https, no #fragment, no tracking parameters. */
export function normalizeUrl(input) {
  let url;
  try { url = new URL(String(input).trim()); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (JUNK_PARAM.test(key)) url.searchParams.delete(key);
  url.search = url.searchParams.toString() ? `?${url.searchParams}` : '';
  url.hostname = url.hostname.replace(/^www\./, '');
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
  return url.href;
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** Tags are short, lower-case and tidy: "  Machine   Learning " → "machine learning". */
export function cleanTag(tag) {
  return String(tag || '').toLowerCase().replace(/[#,]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function cleanTags(tags) {
  return [...new Set((tags || []).map(cleanTag).filter(Boolean))];
}

export function findItem(lib, url) {
  const key = normalizeUrl(url);
  return key ? lib.items.find((i) => i.key === key || normalizeUrl(i.url) === key) : undefined;
}

/** The watched site that covers a URL (same host, and under the site's path). */
export function findSite(lib, url) {
  const key = normalizeUrl(url);
  if (!key) return undefined;
  return lib.sites.find((s) => {
    const site = normalizeUrl(s.url);
    if (!site || hostOf(site) !== hostOf(key)) return false;
    const path = new URL(site).pathname;
    return path === '/' || new URL(key).pathname.startsWith(path);
  });
}

/**
 * Whether a site gives Memex a real list of its articles (a feed or a news list), from what the
 * nightly job recorded about it. Without one there are only its page's links, which lead to more
 * than articles, so Memex can't show everything from there.
 */
export const hasList = (state) => !!(state?.feed || state?.news);

/** Text fields captured with a page, trimmed to sizes that keep library.json small. */
export function makeItem(fields) {
  const url = String(fields.url || '').trim();
  const now = new Date().toISOString();
  return {
    id: fields.id || newId(),
    url,
    key: normalizeUrl(url),
    title: clip(fields.title || url, 300),
    description: clip(fields.description, 600),
    excerpt: clip(fields.excerpt, 1200),
    site: clip(fields.site || hostOf(url), 100),
    image: /^https?:\/\//.test(fields.image || '') ? String(fields.image).slice(0, 600) : '',
    author: clip(fields.author, 120),
    published: fields.published || '',
    tags: cleanTags(fields.tags),
    note: clip(fields.note, 4000),
    addedAt: fields.addedAt || now,
    updatedAt: now,
    ...(fields.via ? { via: fields.via } : {}),
    ...withSummary(fields.aiSummary),
  };
}

/**
 * The summary Claude wrote of an article, if there is one: {text, points}, and `opening: true`
 * if only its opening could be read. Such a summary never replaces one of the whole article.
 */
function withSummary(summary, now) {
  if (summary?.opening && now && !now.opening) return {};
  const text = clip(summary?.text, 800);
  const points = (Array.isArray(summary?.points) ? summary.points : []).slice(0, 6).map((p) => clip(p, 400)).filter(Boolean);
  return text ? { aiSummary: { text, points, ...(summary.opening ? { opening: true } : {}) } } : {};
}

function clip(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/**
 * Feed addresses a page advertises, worth remembering for a watched site. Not comment feeds,
 * and not the personal ones some sites show when you're signed in: their address is a secret.
 */
export function cleanFeeds(feeds) {
  const out = [];
  for (const feed of Array.isArray(feeds) ? feeds : []) {
    let url;
    try { url = new URL(feed); } catch { continue; }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.href.length > 500) continue;
    if (/private|comments?\b/i.test(url.pathname)) continue;
    if ([...url.searchParams.keys()].some((k) => /token|key|auth|secret|sig|session|sid|pass|user|uid|email|hash/i.test(k))) continue;
    if (!out.includes(url.href)) out.push(url.href);
  }
  return out.slice(0, 5);
}

// ─── Changes ───────────────────────────────────────────────────────────────────────
// Every change to library.json is a small "op" object. Ops are applied to the latest
// copy of the file right before it's written, so a save from the extension and an edit
// in the app a second later never overwrite each other; and the app can queue ops while
// offline and send them later.

export function applyOp(lib, op) {
  switch (op.type) {
    case 'add-item': {
      const existing = findItem(lib, op.item.url);
      if (existing) {
        existing.tags = cleanTags([...existing.tags, ...(op.item.tags || [])]);
        if (op.item.note && !existing.note.includes(op.item.note)) existing.note = [existing.note, op.item.note].filter(Boolean).join('\n\n');
        for (const k of ['title', 'description', 'excerpt', 'image', 'author', 'published']) if (!existing[k] && op.item[k]) existing[k] = op.item[k];
        Object.assign(existing, withSummary(op.item.aiSummary, existing.aiSummary));
        existing.updatedAt = new Date().toISOString();
      } else {
        lib.items.unshift(op.item);
      }
      lib.dismissed = lib.dismissed.filter((u) => u !== op.item.key);
      addKnownTags(lib, op.item.tags);
      break;
    }
    case 'update-item': {
      const item = lib.items.find((i) => i.id === op.id);
      if (!item) break;
      const patch = { ...op.patch };
      if (patch.tags) patch.tags = cleanTags(patch.tags);
      if ('title' in patch) patch.title = clip(patch.title, 300) || item.title;
      if ('note' in patch) patch.note = clip(patch.note, 4000);
      Object.assign(item, patch, { updatedAt: new Date().toISOString() });
      addKnownTags(lib, patch.tags);
      break;
    }
    case 'save-summary': {   // not an edit of yours, so updatedAt stays as it is
      const item = lib.items.find((i) => i.id === op.id);
      if (item) Object.assign(item, withSummary(op.aiSummary, item.aiSummary));
      break;
    }
    case 'delete-item':
      lib.items = lib.items.filter((i) => i.id !== op.id);
      break;
    case 'add-site': {
      const url = normalizeUrl(op.site.url);
      if (!url) break;
      const feeds = cleanFeeds(op.site.feeds);   // what the extension saw advertised on the page
      const watched = lib.sites.find((s) => normalizeUrl(s.url) === url);
      if (watched) {
        if (feeds.length) watched.feeds = cleanFeeds([...feeds, ...(watched.feeds || [])]);
        break;
      }
      lib.sites.push({ id: op.site.id || newId(), url, title: clip(op.site.title || hostOf(url), 120), addedAt: new Date().toISOString(), ...(op.site.everything ? { everything: true } : {}), ...(op.site.feed ? { feed: op.site.feed } : {}), ...(feeds.length ? { feeds } : {}) });
      break;
    }
    case 'site-feed': {   // where to find a site's feed, when Memex can't; '' lets it look for itself
      const site = lib.sites.find((s) => s.id === op.id);
      if (!site) break;
      if (op.feed) site.feed = op.feed; else delete site.feed;
      break;
    }
    case 'site-mode': {   // all its new articles, or only those that match your library
      const site = lib.sites.find((s) => s.id === op.id);
      if (!site) break;
      if (op.everything) site.everything = true; else delete site.everything;
      break;
    }
    case 'remove-site':
      lib.sites = lib.sites.filter((s) => s.id !== op.id);
      break;
    case 'dismiss': {
      const url = normalizeUrl(op.url);
      if (url && !lib.dismissed.includes(url)) lib.dismissed.push(url);
      if (lib.dismissed.length > 5000) lib.dismissed = lib.dismissed.slice(-5000);
      break;
    }
    case 'undismiss': {
      const url = normalizeUrl(op.url);
      lib.dismissed = lib.dismissed.filter((u) => u !== url);
      break;
    }
    case 'add-tag':
      addKnownTags(lib, [op.tag]);
      break;
    case 'rename-tag': {
      const from = cleanTag(op.from), to = cleanTag(op.to);
      if (!from || !to) break;
      for (const item of lib.items) if (item.tags.includes(from)) item.tags = cleanTags(item.tags.map((t) => (t === from ? to : t)));
      lib.tags = cleanTags(lib.tags.map((t) => (t === from ? to : t)));
      break;
    }
    case 'delete-tag': {
      const tag = cleanTag(op.tag);
      for (const item of lib.items) item.tags = item.tags.filter((t) => t !== tag);
      lib.tags = lib.tags.filter((t) => t !== tag);
      break;
    }
    case 'settings':
      lib.settings = { ...lib.settings, ...op.patch };
      break;
    default:
      throw new Error(`Unknown change: ${op.type}`);
  }
  return lib;
}

function addKnownTags(lib, tags) {
  if (tags?.length) lib.tags = cleanTags([...lib.tags, ...tags]).sort();
}

/** A commit message that says what changed, so the repo's history reads like a log. */
export function describeOps(ops) {
  if (ops.length !== 1) return `Memex: ${ops.length} changes`;
  const op = ops[0];
  switch (op.type) {
    case 'add-item': return `Save “${op.item.title}”`;
    case 'update-item': return 'Edit a saved article';
    case 'save-summary': return 'Save an article’s summary';
    case 'delete-item': return 'Remove a saved article';
    case 'add-site': return `${op.site.everything ? 'Subscribe to' : 'Watch'} ${hostOf(op.site.url)}`;
    case 'site-mode': return op.everything ? 'Subscribe to a site' : 'Show only a site’s best matches';
    case 'site-feed': return op.feed ? 'Set a site’s feed address' : 'Clear a site’s feed address';
    case 'remove-site': return 'Stop watching a site';
    case 'dismiss': return `Not interested: ${hostOf(op.url)}`;
    case 'undismiss': return 'Undo “not interested”';
    case 'rename-tag': return `Rename tag “${op.from}” to “${op.to}”`;
    case 'delete-tag': return `Delete tag “${op.tag}”`;
    case 'add-tag': return `New tag “${op.tag}”`;
    default: return 'Change Memex settings';
  }
}

/** Every tag in use or created, with how many articles have it, most used first. */
export function tagCounts(lib) {
  const counts = new Map(lib.tags.map((t) => [t, 0]));
  for (const item of lib.items) for (const t of item.tags) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// ─── Search ────────────────────────────────────────────────────────────────────────
// Every word must appear somewhere. "quoted phrases", tag:name, site:host and -word
// work too. Title hits count most, then tags, your note, the summary and the full text.

export function parseQuery(query) {
  const terms = [], tags = [], sites = [], not = [];
  const re = /(-?)(?:(tag|site):)?(?:"([^"]+)"|(\S+))/gi;
  for (const m of String(query || '').matchAll(re)) {
    const value = (m[3] ?? m[4] ?? '').toLowerCase();
    if (!value) continue;
    if (m[2]?.toLowerCase() === 'tag') tags.push(cleanTag(value));
    else if (m[2]?.toLowerCase() === 'site') sites.push(value);
    else if (m[1]) not.push(fold(value));
    else terms.push(fold(value));
  }
  return { terms, tags, sites, not };
}

export function fold(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * @param items   library items
 * @param query   what was typed
 * @param extra   optional map of item id → full text the nightly job fetched
 * @returns items that match, best first (newest first when there are no words)
 */
export function search(items, query, extra = {}) {
  const q = parseQuery(query);
  const out = [];
  for (const item of items) {
    if (q.tags.length && !q.tags.every((t) => item.tags.some((x) => x === t || x.startsWith(t)))) continue;
    if (q.sites.length && !q.sites.every((s) => fold(`${item.site} ${hostOf(item.url)}`).includes(s))) continue;
    const fields = [
      [fold(item.title), 6],
      [fold(item.tags.join(' ')), 4],
      [fold(item.note), 3],
      [fold(`${item.description} ${item.excerpt} ${item.author}`), 2],
      [fold(`${item.site} ${item.url}`), 1],
      [fold(extra[item.id] || ''), 1],
    ];
    const all = fields.map(([f]) => f).join(' ');
    if (q.not.some((n) => all.includes(n))) continue;
    let score = 0;
    let ok = true;
    for (const term of q.terms) {
      let best = 0;
      for (const [text, weight] of fields) {
        const at = text.indexOf(term);
        if (at < 0) continue;
        const wordStart = at === 0 || /\W/.test(text[at - 1]);
        best = Math.max(best, weight * (wordStart ? 1.5 : 1));
      }
      if (!best) { ok = false; break; }
      score += best;
    }
    if (ok) out.push({ item, score });
  }
  if (q.terms.length) out.sort((a, b) => b.score - a.score || b.item.addedAt.localeCompare(a.item.addedAt));
  return out.map((r) => r.item);
}

// ─── Vectors ───────────────────────────────────────────────────────────────────────
// The nightly job turns each article into 384 numbers that capture its meaning (a
// sentence embedding), stored compactly as signed bytes in base64. Two articles about
// the same thing point the same way, so their cosine similarity is high.

export function encodeVector(floats) {
  const bytes = new Int8Array(floats.length);
  for (let i = 0; i < floats.length; i++) bytes[i] = Math.max(-127, Math.min(127, Math.round(floats[i] * 127)));
  let bin = '';
  for (const b of new Uint8Array(bytes.buffer)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function decodeVector(b64) {
  const bin = atob(b64);
  const bytes = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = (bin.charCodeAt(i) << 24) >> 24;
  return bytes;
}

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** The saved items closest in meaning to one vector, best first. */
export function nearest(vector, vectors, { exclude, limit = 5 } = {}) {
  const out = [];
  for (const [id, v] of vectors) if (id !== exclude) out.push({ id, score: cosine(vector, v) });
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ─── Small helpers ─────────────────────────────────────────────────────────────────

export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToUtf8(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
