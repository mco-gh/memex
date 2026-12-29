// A read-only, searchable view of a public library, made to sit in an <iframe> on any website:
//
//   embed.html?repo=you/memex-data   the library: a public GitHub repo
//             &tag=cities            only articles with this tag
//             &theme=dark            light (the default), dark or auto
//
// It uses no token, so it can only ever read public repos. Anyone can name any repo in the
// address, so nothing in a library is trusted: text goes in as text, never as HTML, and only
// http(s) addresses become links or pictures.
import * as i18n from './i18n.js';
import { EMBED } from './features.js';
import { cleanTag, fold, hostOf, normalizeLibrary, parseQuery, search, tagCounts } from './shared/lib.js';
import { parseRepo } from './shared/github.js';

const PAGE = 20;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

document.querySelector('meta[name="color-scheme"]').content = { dark: 'dark', auto: 'light dark' }[params.get('theme')] ?? 'light';
i18n.startLanguage('memex:lang');
$('q').placeholder = i18n.t('embed.search');
$('q').setAttribute('aria-label', i18n.t('embed.search'));
$('made').textContent = i18n.t('embed.made');

let items = [];
let fullText = {};
let shown = PAGE;
const picked = new Set();

const isWeb = (url) => { try { return /^https?:$/.test(new URL(url).protocol); } catch { return false; } };
const text = (value) => (typeof value === 'string' ? value : '');

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function hue(value) {
  let h = 0;
  for (const ch of value) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}
function tinted(node, value) { node.style.setProperty('--h', hue(value)); return node; }

/** Text with the words searched for marked. */
function marked(value, terms) {
  const words = terms.filter((t) => t.length > 1).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const folded = fold(value);
  // Folding can change a text's length (rare letters); then the positions wouldn't line up.
  if (!words.length || folded.length !== value.length) return [value];
  const out = [];
  let at = 0;
  for (const m of folded.matchAll(new RegExp(words.join('|'), 'g'))) {
    out.push(value.slice(at, m.index), el('mark', {}, value.slice(m.index, m.index + m[0].length)));
    at = m.index + m[0].length;
  }
  return [...out, value.slice(at)];
}

function card(item, terms) {
  const summary = item.description || item.excerpt;
  const node = el('article', { className: `item${item.image ? ' has-thumb' : ''}` },
    el('div', { className: 'item-meta' }, el('span', {}, item.site)),
    el('h3', { className: 'item-title' }, el('a', { href: item.url, target: '_blank', rel: 'noopener' }, ...marked(item.title, terms))));
  if (summary) node.append(el('p', { className: 'item-desc' }, ...marked(summary, terms)));
  if (item.image) {
    const img = el('img', { className: 'thumb', alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
    img.addEventListener('error', () => img.remove());
    img.src = item.image;
    node.append(img);
  }
  if (item.tags.length) node.append(el('div', { className: 'item-foot' }, ...item.tags.map((t) => tinted(el('span', { className: 'tag' }, t), t))));
  return node;
}

function render() {
  const query = $('q').value;
  const results = search(items.filter((i) => [...picked].every((t) => i.tags.includes(t))), query, fullText);
  const { terms } = parseQuery(query);
  if (!terms.length) results.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  $('note').textContent = !items.length ? i18n.t('embed.empty')
    : !results.length ? i18n.t('embed.noMatch')
    : query.trim() || picked.size ? i18n.t('list.filtered', { n: i18n.num(results.length), total: i18n.num(items.length) })
    : i18n.tn('articles', items.length);
  $('items').replaceChildren(...results.slice(0, shown).map((item) => card(item, terms)));
  $('more').hidden = results.length <= shown;
  $('more').textContent = i18n.t('more.n', { n: Math.min(PAGE, results.length - shown) });
}

function renderTags() {
  const only = cleanTag(params.get('tag'));
  $('tagbar').replaceChildren(...tagCounts({ tags: [], items }).filter(([t]) => t !== only).map(([t, n]) => {
    const chip = tinted(el('button', { type: 'button', className: 'chip' }, `${t} `, el('span', { className: 'n' }, String(n))), t);
    chip.setAttribute('aria-pressed', 'false');
    chip.addEventListener('click', () => {
      picked.has(t) ? picked.delete(t) : picked.add(t);
      chip.setAttribute('aria-pressed', String(picked.has(t)));
      shown = PAGE;
      render();
    });
    return chip;
  }));
}

/** A JSON file from the public repo, or null if there isn't one. */
async function read(repo, path) {
  const res = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${path}`, { credentials: 'omit' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res.json();
}

async function start() {
  const repo = EMBED && parseRepo(params.get('repo'));   // switched off, it reads nothing
  const [library, extra] = repo ? await Promise.all([read(repo, 'library.json'), read(repo, '.memex/items.json').catch(() => null)]) : [];
  if (!library) { $('note').textContent = i18n.t('embed.notPublic'); return; }
  const only = cleanTag(params.get('tag'));
  // Your notes stay out, of the search too: finding an article by a note you can't see would only puzzle.
  items = normalizeLibrary(library).items.filter((i) => isWeb(i.url)).map((i) => {
    const more = extra?.[i.id] ?? {};
    return {
      id: String(i.id), url: i.url, note: '',
      title: (i.title !== i.url && text(i.title)) || text(more.title) || i.url,
      description: text(i.description) || (text(i.excerpt) ? '' : text(more.description)),
      excerpt: text(i.excerpt), author: text(i.author), addedAt: text(i.addedAt),
      site: text(i.site) || hostOf(i.url),
      image: [i.image, more.image].find(isWeb) ?? '',
      tags: i.tags.filter((t) => typeof t === 'string'),
    };
  }).filter((i) => !only || i.tags.includes(only));
  fullText = Object.fromEntries(items.map((i) => [i.id, text(extra?.[i.id]?.text)]));
  $('searchbar').hidden = !items.length;
  renderTags();
  render();
}

let timer = 0;
$('q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { shown = PAGE; render(); }, 80); });
$('more').addEventListener('click', () => { shown += PAGE; render(); });

document.body.hidden = false;
start().catch(() => { $('note').textContent = i18n.t('embed.problem'); });
