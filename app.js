import * as i18n from './i18n.js';
import { EMBED } from './features.js';
import { PUBLIC_OK_KEY, Store } from './store.js';
import { cleanTag, cleanTags, decodeVector, fold, hostOf, makeItem, nearest, normalizeUrl, parseQuery, search, tagCounts } from './shared/lib.js';
import { shareLink } from './shared/share.js';
import { siteStatus, timeAgo } from './shared/sites.js';
import * as extension from './extension.js';
import { summarize, SummaryError } from './shared/summarize.js';
import { GitHubError } from './shared/github.js';

i18n.startLanguage('memex:lang');

const $ = (id) => document.getElementById(id);
const store = new Store();
const PAGE = 50;

const ui = {
  tab: 'library',
  query: '',
  tags: new Set(),
  sort: 'new',
  shown: PAGE,
  similarTo: null,
  // Discover's folded groups. What was waiting before the latest search starts folded every time;
  // the other two stay as you left them.
  folded: new Set(['earlier', ...(() => { try { return JSON.parse(localStorage.getItem('memex:folded')) ?? []; } catch { return []; } })()]),
  opened: new Set(),     // Discover's compact list: the articles whose details are showing
  compact: (() => { try { return !!localStorage.getItem('memex:compact'); } catch { return false; } })(),
  editing: null,        // id of the item being edited, or null when adding
  looking: false,       // a "Look now" run is in progress
};

// ─── Helpers ───────────────────────────────────────────────────────────────────────

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function hue(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}
function favicon(site) {
  const label = String(site || '?').replace(/^(the|a)\s+/i, '');
  return `<span class="favicon" style="--h:${hue(site)}" aria-hidden="true">${esc(label[0]?.toUpperCase() || '?')}</span>`;
}
function highlight(text, terms) {
  let html = esc(text);
  if (!terms.length) return html;
  const words = terms.filter((t) => t.length > 1).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return html;
  // Match on the accent-folded text, but highlight the original characters.
  const folded = fold(text);
  const re = new RegExp(words.join('|'), 'g');
  const ranges = [];
  for (const m of folded.matchAll(re)) ranges.push([m.index, m.index + m[0].length]);
  if (!ranges.length) return html;
  let out = '', at = 0;
  for (const [a, b] of ranges) { out += esc(text.slice(at, a)) + `<mark>${esc(text.slice(a, b))}</mark>`; at = b; }
  return out + esc(text.slice(at));
}
const ICON = {
  more: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  similar: '<svg viewBox="0 0 24 24"><circle cx="8" cy="9" r="4"/><circle cx="16" cy="15" r="4"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 15V4M8 7.5 12 3.5l4 4M6 11H5v9h14v-9h-1"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/></svg>',
  no: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  summarize: '<svg viewBox="0 0 24 24"><path d="M5 6h14M5 12h14M5 18h8"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/></svg>',
};

/** An error in the reader's language, if it's one that has a translation. */
const errorText = (e) => (e instanceof GitHubError ? i18n.t(`github.${e.code}`, e.vars) : e?.message ?? '');
const percent = (n) => i18n.num(n, { style: 'percent', maximumFractionDigits: 0 });

let toastTimer = 0;
function toast(text, action, onAction, ms = action ? 6000 : 3000) {
  $('toast-text').textContent = text;
  const btn = $('toast-action');
  btn.hidden = !action;
  btn.textContent = action || '';
  btn.onclick = () => { $('toast').hidden = true; onAction?.(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}

// ─── Rendering ─────────────────────────────────────────────────────────────────────

const isPublic = () => store.mode === 'github' && !!store.repoInfo && !store.repoInfo.private;

function render() {
  const connected = store.mode !== 'none';
  $('setup').hidden = connected;
  $('app').hidden = !connected;
  $('demo-banner').hidden = store.mode !== 'demo';
  // Public on purpose (to embed it, say) needs no warning.
  $('public-warning').hidden = !(isPublic() && !(EMBED && localStorage.getItem(PUBLIC_OK_KEY) === store.config.repo));
  $('public-ok').hidden = !EMBED;
  if (store.repoInfo?.url) $('repo-settings-link').href = `${store.repoInfo.url}/settings`;
  renderSync();
  if (!connected) return;
  const lib = store.lib;
  $('n-library').textContent = lib.items.length || '';
  $('n-discover').textContent = byAge(suggestions()).fresh.length || '';   // what's piled up earlier doesn't nag
  $('n-sites').textContent = lib.sites.length || '';
  for (const tab of ['library', 'discover', 'sites']) {
    $(`tab-${tab}`).setAttribute('aria-selected', String(ui.tab === tab));
    $(`pane-${tab}`).hidden = ui.tab !== tab;
  }
  $('tag-list').innerHTML = lib.tags.map((t) => `<option value="${esc(t)}">`).join('');
  if (ui.tab === 'library') renderLibrary();
  if (ui.tab === 'discover') renderDiscover();
  if (ui.tab === 'sites') renderSites();
}

function renderSync() {
  const el = $('sync');
  const { state, error } = store.sync;
  const waiting = store.pending.length;
  el.hidden = store.mode !== 'github' || (state === 'idle' && !waiting);
  el.dataset.state = state;
  el.title = errorText(error);
  el.textContent = state === 'saving' ? i18n.t('sync.saving')
    : state === 'ok' ? i18n.t('sync.ok')
    : state === 'offline' ? i18n.t(waiting ? 'sync.offlineWaiting' : 'sync.offline', { n: waiting })
    : state === 'error' ? i18n.t('sync.error')
    : waiting ? i18n.t('sync.waiting', { n: waiting }) : '';
}

const pendingIds = () => new Set(store.pending.flatMap((op) => [op.item?.id, op.id].filter(Boolean)));
const botItem = (id) => store.bot.items?.[id] || {};

function renderLibrary() {
  const lib = store.lib;
  // Tag chips
  const counts = tagCounts(lib).filter(([, n]) => n > 0);
  $('tagbar').innerHTML = counts.length < 1 ? '' : counts.map(([t, n]) =>
    `<button type="button" class="chip" style="--h:${hue(t)}" data-tag="${esc(t)}" aria-pressed="${ui.tags.has(t)}">${esc(t)} <span class="n">${n}</span></button>`).join('');

  let results;
  let terms = [];
  if (ui.similarTo) {
    results = similarItems(ui.similarTo);
    const source = lib.items.find((i) => i.id === ui.similarTo);
    $('similar-label').textContent = source ? i18n.t('similar.to', { title: titleOf(source) }) : i18n.t('similar.some');
  } else {
    const q = [ui.query, ...[...ui.tags].map((t) => `tag:"${t}"`)].join(' ');
    const fullText = Object.fromEntries(Object.entries(store.bot.items || {}).map(([id, s]) => [id, `${s.title || ''} ${s.text || ''}`]));
    results = search(lib.items, q, fullText);
    terms = parseQuery(ui.query).terms;
    if (!terms.length) sortItems(results);
  }
  $('similar-banner').hidden = !ui.similarTo;
  $('sort').hidden = !!ui.similarTo || parseQuery(ui.query).terms.length > 0;

  const filtering = ui.query.trim() || ui.tags.size;
  $('result-note').textContent = ui.similarTo ? i18n.t('list.similar', { n: i18n.num(results.length) })
    : filtering ? i18n.t('list.filtered', { n: i18n.num(results.length), total: i18n.num(lib.items.length) })
    : lib.items.length ? i18n.tn('articles', lib.items.length) : '';
  $('library-empty').hidden = lib.items.length > 0;
  $('no-results').hidden = !(lib.items.length && !results.length);
  $('sort').closest('.list-head').hidden = !lib.items.length;

  const waiting = pendingIds();
  $('items').innerHTML = results.slice(0, ui.shown).map((item) => itemCard(item, terms, waiting.has(item.id))).join('');
  $('more').hidden = results.length <= ui.shown;
  $('more').textContent = i18n.t('more.n', { n: Math.min(PAGE, results.length - ui.shown) });
}

function sortItems(items) {
  const by = {
    new: (a, b) => b.addedAt.localeCompare(a.addedAt),
    old: (a, b) => a.addedAt.localeCompare(b.addedAt),
    title: (a, b) => titleOf(a).localeCompare(titleOf(b)),
    site: (a, b) => a.site.localeCompare(b.site) || b.addedAt.localeCompare(a.addedAt),
  }[ui.sort];
  return items.sort(by);
}

const titleOf = (item) => (item.title && item.title !== item.url ? item.title : botItem(item.id).title || item.url);

function itemCard(item, terms, waiting) {
  const extra = botItem(item.id);
  const desc = item.description || item.excerpt || extra.description || '';
  const image = item.image || extra.image;
  return `<article class="item${image ? ' has-thumb' : ''}" data-id="${esc(item.id)}">
    <div class="item-meta">${favicon(item.site)}<span>${esc(item.site || hostOf(item.url))}</span><span>·</span><time datetime="${esc(item.addedAt)}" title="${esc(i18n.t('item.saved', { date: new Date(item.addedAt).toLocaleString(i18n.locale()) }))}">${esc(timeAgo(item.addedAt))}</time>${waiting ? `<span class="pending-dot" title="${esc(i18n.t('item.pending'))}"></span>` : ''}</div>
    <h3 class="item-title"><a href="${esc(item.url)}" target="_blank" rel="noopener">${highlight(titleOf(item), terms)}</a></h3>
    ${desc ? `<p class="item-desc">${highlight(desc, terms)}</p>` : ''}
    ${image ? `<img class="thumb" src="${esc(image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
    ${item.note ? `<p class="item-note">${highlight(item.note, terms)}</p>` : ''}
    <div class="item-foot">
      ${item.tags.map((t) => `<button type="button" class="tag" style="--h:${hue(t)}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
      <span class="item-actions">
        <button type="button" class="mini" data-act="summarize" title="${esc(i18n.t('item.summarizeTitle'))}">${ICON.summarize}<span>${i18n.t('item.summarize')}</span></button>
        <button type="button" class="mini" data-act="similar" title="${esc(i18n.t('item.similarTitle'))}">${ICON.similar}<span>${i18n.t('item.similar')}</span></button>
        <button type="button" class="mini" data-act="share" title="${esc(i18n.t('item.shareTitle'))}">${ICON.share}<span>${i18n.t('item.share')}</span></button>
        <button type="button" class="mini" data-act="edit" title="${esc(i18n.t('item.editTitle'))}">${ICON.edit}<span>${i18n.t('item.edit')}</span></button>
        <button type="button" class="mini danger" data-act="delete" title="${esc(i18n.t('item.delete'))}" aria-label="${esc(i18n.t('item.deleteLabel', { title: titleOf(item) }))}">${ICON.trash}</button>
      </span>
    </div>
  </article>`;
}

/** Saved articles closest in meaning (from the nightly vectors), or sharing tags and words if there are none yet. */
function similarItems(id) {
  const lib = store.lib;
  const vectors = store.bot.vectors?.items;
  if (vectors?.[id]) {
    const all = Object.entries(vectors).filter(([k]) => lib.items.some((i) => i.id === k)).map(([k, v]) => [k, decodeVector(v)]);
    return nearest(decodeVector(vectors[id]), all, { exclude: id, limit: 20 })
      .filter((r) => r.score > 0.2)
      .map((r) => lib.items.find((i) => i.id === r.id));
  }
  const source = lib.items.find((i) => i.id === id);
  if (!source) return [];
  const words = (item) => new Set([...fold(`${titleOf(item)} ${item.description}`).split(/\W+/).filter((w) => w.length > 3), ...item.tags.map((t) => `#${t}`)]);
  const mine = words(source);
  return lib.items.filter((i) => i.id !== id)
    .map((i) => { const w = words(i); let n = 0; for (const x of w) if (mine.has(x)) n += x.startsWith('#') ? 2 : 1; return { i, n }; })
    .filter((r) => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 20).map((r) => r.i);
}

// ─── Discover ──────────────────────────────────────────────────────────────────────

function suggestions() {
  const lib = store.lib;
  const saved = new Set(lib.items.map((i) => i.key || normalizeUrl(i.url)));
  const dismissed = new Set(lib.dismissed);
  return (store.bot.suggestions?.items || []).filter((s) => !saved.has(s.key) && !dismissed.has(s.key));
}

/** What the latest search brought, and what was waiting before it. */
function byAge(list) {
  const { newestAt, items = [] } = store.bot.suggestions || {};
  const newest = Date.parse(newestAt) || Math.max(0, ...items.map((s) => Date.parse(s.foundAt) || 0));
  // Pressing Look now during the day adds to last night's: it doesn't make them old.
  const isNew = (s) => !s.foundAt || Date.parse(s.foundAt) > newest - 18 * 3600e3;
  return { fresh: list.filter(isNew), earlier: list.filter((s) => !isNew(s)) };
}

let clearable = {};   // what each Remove all button removes: the articles you can see it stands for
const cards = () => [...$('suggestions').querySelectorAll('.item')];

function renderDiscover() {
  const list = suggestions();
  const lib = store.lib;
  const status = store.bot.status;
  const byId = new Map(lib.items.map((i) => [i.id, i]));

  let line;
  if (ui.looking) line = i18n.t('look.running');
  else if (store.mode === 'demo') line = i18n.t('look.demo', { when: timeAgo(status.lastRun), checked: status.counts.checked, added: status.counts.added });
  else if (status?.lastRun) line = i18n.tn('look.last', status.counts.sites, { when: timeAgo(status.lastRun), checked: status.counts.checked, added: status.counts.added });
  else line = i18n.t('look.first');
  $('discover-status').textContent = line;
  $('look-now').classList.toggle('spinning', ui.looking);
  $('look-now').disabled = ui.looking || store.mode === 'demo';

  const subscribing = lib.sites.some((s) => s.everything) || list.some((s) => s.subscribed);
  $('discover-title').textContent = i18n.t(subscribing ? 'discover.all' : 'discover');
  const compact = ui.compact;
  const card = (s) => {
    const because = (s.because || []).map((id) => byId.get(id)).filter(Boolean);
    const pct = Math.round(Math.max(0, Math.min(1, s.score || 0)) * 100);
    const [a, b] = because.map((i) => `<b>${esc(titleOf(i))}</b>`);
    const open = ui.opened.has(s.url);
    return `<article class="item${s.image ? ' has-thumb' : ''}${open ? ' open' : ''}" data-url="${esc(s.url)}" tabindex="-1">
      <div class="item-meta">${favicon(s.site)}<span class="from">${esc(s.site)}</span><span class="when">·</span><span class="when">${esc(timeAgo(s.published || s.foundAt))}</span>
        ${s.score == null ? '' : `<span class="score" title="${esc(i18n.t('match.title'))}"><i style="--w:${pct}%"></i>${i18n.t('match', { percent: pct })}</span>`}</div>
      <h3 class="item-title"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></h3>
      ${s.description ? `<p class="item-desc">${esc(s.description)}</p>` : ''}
      ${s.image ? `<img class="thumb" src="${esc(s.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
      ${because.length ? `<p class="because">${b ? i18n.t('because.both', { a, b }) : i18n.t('because.single', { a })}</p>` : ''}
      <div class="item-foot">
        ${(s.tags || []).map((t) => `<span class="tag suggested" style="--h:${hue(t)}" title="${esc(i18n.t('suggestion.tag'))}">${esc(t)}</span>`).join('')}
        <span class="item-actions">
          ${compact ? `<button type="button" class="mini" data-act="details" aria-expanded="${open}">${ICON.more}<span>${i18n.t('discover.details')}</span></button>` : ''}
          <button type="button" class="mini" data-act="summarize" title="${esc(i18n.t('item.summarizeTitle'))}">${ICON.summarize}<span>${i18n.t('item.summarize')}</span></button>
          <button type="button" class="mini" data-act="dismiss" title="${esc(i18n.t('suggestion.noTitle'))}">${ICON.no}<span>${i18n.t('suggestion.no')}</span></button>
          <button type="button" class="mini good" data-act="save" title="${esc(i18n.t('suggestion.saveTitle'))}">${ICON.save}<span>${i18n.t('save')}</span></button>
        </span>
      </div>
    </article>`;
  };
  clearable = {};
  const removeAll = (key, what, articles) => {
    clearable[key] = articles;
    return `<button type="button" class="mini" data-clear="${key}" aria-label="${esc(`${i18n.t('discover.removeAll')}: ${what}`)}">${ICON.no}<span>${i18n.t('discover.removeAll')}</span></button>`;
  };
  const group = (key, title, articles) => (articles.length
    ? `<div class="group-head"><h2 class="group-title"><button type="button" data-fold="${key}" aria-expanded="${!ui.folded.has(key)}">${ICON.more}${title} <span class="count">${articles.length}</span></button></h2>${removeAll(key, title, articles)}</div>${ui.folded.has(key) ? '' : articles.map(card).join('')}` : '');
  // Everything from the sites you're subscribed to comes first, then the best of the others.
  const { fresh, earlier } = byAge(list);
  const fromSubscriptions = (s) => s.subscribed, matching = (s) => !s.subscribed;
  const hadFocus = focusedCard();
  $('suggestions').classList.toggle('compact', compact);
  $('suggestions').innerHTML = (!fresh.length && earlier.length ? `<p class="help center">${i18n.t('discover.newDone')}</p>` : '')
    + group('subscribed', i18n.t('discover.subscribed'), fresh.filter(fromSubscriptions))
    + group('matches', i18n.t('discover.matches'), fresh.filter(matching))
    + group('earlier', i18n.t('discover.earlier'), earlier);
  if (hadFocus) focusCard(hadFocus);
  $('discover-tools').hidden = !list.length;
  $('compact').setAttribute('aria-pressed', String(compact));

  const empty = !list.length;
  $('discover-empty').hidden = !empty;
  $('discover-foot').hidden = empty;
  if (empty) {
    const [title, text] = !lib.items.length && subscribing ? (status?.lastRun ? [i18n.t('discover.caughtUp'), i18n.t('discover.caughtUpAll')] : [i18n.t('discover.nothing'), i18n.t('discover.tonight')])
      : !lib.items.length ? [i18n.t('discover.saveFirst'), i18n.t('discover.saveFirstText')]
      : !lib.sites.length ? [i18n.t('discover.watchFirst'), i18n.t('discover.watchFirstText')]
      : status?.note ? [i18n.t('discover.nothing'), i18n.t(/^Save/.test(status.note) ? 'discover.noteSave' : 'discover.noteWatch')]
      : status?.lastRun ? [i18n.t('discover.caughtUp'), i18n.t('discover.caughtUpText')]
      : [i18n.t('discover.nothing'), i18n.t('discover.tonight')];
    $('discover-empty-title').textContent = title;
    $('discover-empty-text').textContent = text;
  }
}

/** The card you're on: its address, its place in the list and the button pressed, if any. */
function focusedCard() {
  const el = document.activeElement?.closest('#suggestions .item');
  return el && { url: el.dataset.url, at: cards().indexOf(el), act: document.activeElement.dataset.act };
}
/** Back to that card after drawing the list again or, if it's gone, the one that took its place. */
function focusCard({ url, at, act }) {
  const all = cards();
  const same = all.find((el) => el.dataset.url === url);
  const el = (same && act && same.querySelector(`[data-act="${act}"]`)) || same || all[Math.min(at, all.length - 1)];
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: 'nearest' });
}

async function lookNow() {
  if (store.mode !== 'github' || ui.looking) return;
  const api = store.api;
  const before = (await api.lastRun())?.createdAt || '';
  try {
    await api.runDiscovery();
  } catch (e) {
    toast(e.status === 403 ? i18n.t('look.noPermission') : errorText(e));
    return;
  }
  ui.looking = true;
  render();
  const started = Date.now();
  // Wait for the run to appear and finish (a run takes a minute or two).
  while (Date.now() - started < 15 * 60e3) {
    await new Promise((r) => setTimeout(r, 8000));
    const run = await api.lastRun();
    if (run && run.createdAt > before && run.status === 'completed') {
      ui.looking = false;
      if (run.conclusion !== 'success') { toast(i18n.t('look.problem'), i18n.t('look.seeProblem'), () => open(run.url, '_blank', 'noopener')); render(); return; }
      await store.refresh().catch(() => {});
      toast(i18n.t('look.done', { n: store.bot.status?.counts?.added ?? 0 }));
      return;
    }
  }
  ui.looking = false;
  render();
}

// ─── Sites ─────────────────────────────────────────────────────────────────────────

function renderSites() {
  const lib = store.lib;
  $('sites-empty').hidden = lib.sites.length > 0;
  // Drawing the list again (it happens whenever you come back to this tab, say from looking
  // for a feed) must not close what you had open or lose what you were typing.
  const list = $('sites');
  const open = new Map([...list.querySelectorAll('.site-more[open]')].map((d) => [d.closest('.site').dataset.id, d.querySelector('input')?.value]));
  const focused = list.contains(document.activeElement) && document.activeElement.matches('input, select') ? document.activeElement.id : '';
  list.innerHTML = lib.sites.map((site) => {
    const st = siteStatus(site, store.bot.sites?.[site.id]);
    const id = esc(site.id);
    const more = st.bad || st.askFeed;
    return `<li class="site" data-id="${id}">
      ${favicon(site.title)}
      <span class="site-text"><span class="site-title">${esc(site.title)}</span><a class="site-url" href="${esc(site.url)}" target="_blank" rel="noopener">${esc(site.url.replace(/^https?:\/\//, ''))}</a><span class="site-status${st.bad ? ' bad' : ''}">${esc(st.text)}</span>${st.note ? `<span class="site-note">${esc(st.note)}</span>` : ''}</span>
      <select id="mode-${id}" class="site-mode" aria-label="${esc(i18n.t('mode.label', { site: site.title }))}">
        <option value="best">${i18n.t('mode.best')}</option>
        <option value="everything"${site.everything ? ' selected' : ''}>${i18n.t('mode.everything')}</option>
      </select>
      <button type="button" class="mini" data-act="unwatch" title="${esc(i18n.t('watch.stopTitle'))}">${ICON.trash}<span>${i18n.t('watch.stop')}</span></button>
      ${more ? `<details class="site-more"${open.has(site.id) ? ' open' : ''}>
        <summary>${i18n.t(st.bad || !site.feed ? 'feed.what' : 'feed.change')}</summary>
        ${st.advice ? `<p>${esc(st.advice)}</p>` : ''}
        ${st.askFeed ? `<form class="feed-form" novalidate>
          <label class="field-label" for="feed-${id}">${esc(i18n.t('feed.label', { site: site.title }))}</label>
          <div class="row">
            <input type="text" inputmode="url" id="feed-${id}" name="feed" value="${esc(site.feed || '')}" placeholder="${esc(i18n.t('feed.hint'))}" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" required>
            <button class="primary-btn">${i18n.t('feed.use')}</button>
          </div>
          <p class="feed-error" id="feed-error-${id}" role="alert"></p>
          ${site.feed ? `<button type="button" class="mini" data-act="clear-feed">${i18n.t('feed.auto')}</button>` : ''}
        </form>` : ''}
        ${st.tried.length ? `<p class="tried-title">${esc(st.checked ? i18n.t('tried.when', { when: st.checked }) : i18n.t('tried'))}</p><ul class="tried">${st.tried.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        ${st.detail ? `<p class="help">${esc(i18n.t('tried.detail', { detail: st.detail }))}</p>` : ''}
      </details>` : ''}
    </li>`;
  }).join('');
  for (const [id, value] of open) if (value != null && $(`feed-${id}`)) $(`feed-${id}`).value = value;
  if (focused) $(focused)?.focus();
}

// ─── Add / edit ────────────────────────────────────────────────────────────────────

let editorTags = [];
function renderEditorTags() {
  const box = $('ed-tags');
  box.querySelectorAll('.tag').forEach((el) => el.remove());
  for (const t of editorTags) {
    const el = document.createElement('span');
    el.className = 'tag';
    el.style.setProperty('--h', hue(t));
    el.innerHTML = `${esc(t)}<button type="button" aria-label="${esc(i18n.t('tags.remove', { tag: t }))}">×</button>`;
    el.querySelector('button').onclick = () => { editorTags = editorTags.filter((x) => x !== t); renderEditorTags(); };
    box.insertBefore(el, $('ed-tag-input'));
  }
}
function commitTagInput() {
  const input = $('ed-tag-input');
  const parts = input.value.split(',').map(cleanTag).filter(Boolean);
  if (parts.length) { editorTags = cleanTags([...editorTags, ...parts]); renderEditorTags(); }
  input.value = '';
}

/** `suggestion` is one from Discover, to save with its suggested tags or your own. */
function openEditor({ item = null, suggestion = null, url = '', title = '', tags = [], note = '' } = {}) {
  if (suggestion) ({ url, title, tags = [] } = suggestion);
  ui.editing = item?.id || null;
  ui.saving = suggestion;
  $('editor-h').textContent = i18n.t(item ? 'edit.title' : suggestion ? 'suggestion.saveTitle' : 'add.title');
  $('ed-url').value = item?.url || url;
  $('ed-url').readOnly = !!(item || suggestion);
  $('ed-title').value = item ? titleOf(item) : title;
  $('ed-note').value = item?.note || note;
  editorTags = [...(item?.tags || tags)];
  $('ed-tag-input').value = '';
  renderEditorTags();
  $('ed-delete').hidden = !item;
  $('ed-share').textContent = i18n.t('item.share');
  $('editor-error').hidden = true;
  $('ed-save').textContent = i18n.t(item ? 'save.changes' : 'save');
  $('editor').showModal();
  (item || url ? $('ed-tag-input') : $('ed-url')).focus();
}

function saveEditor() {
  commitTagInput();
  const url = $('ed-url').value.trim();
  const title = $('ed-title').value.trim();
  const note = $('ed-note').value.trim();
  if (ui.editing) {
    store.do({ type: 'update-item', id: ui.editing, patch: { title: title || undefined, tags: editorTags, note } });
    toast(i18n.t('toast.saved'));
  } else if (ui.saving) {
    saveSuggestion(ui.saving, { title, tags: editorTags, note });
  } else {
    if (!normalizeUrl(url)) { $('editor-error').textContent = i18n.t('badAddress'); $('editor-error').hidden = false; return; }
    const existing = store.lib.items.find((i) => i.key === normalizeUrl(url));
    store.do({ type: 'add-item', item: makeItem({ url, title, tags: editorTags, note }) });
    toast(i18n.t(existing ? 'toast.already' : 'toast.added'));
  }
  $('editor').close();
}

/** Shares an article's title and link. `onCopied` says so if the link was copied instead. */
async function shareArticle(title, url, onCopied) {
  const result = await shareLink({ title, url });
  if (result === 'copied') onCopied();
  if (result === 'failed') prompt(i18n.t('share.prompt'), url);
}

/** Shares what's in the editor as it stands, and saves nothing. */
function shareEditor() {
  if (!$('ed-url').reportValidity()) return;
  // The editor is a modal dialog, which covers the page's toast, so confirm on the button itself.
  const btn = $('ed-share');
  shareArticle($('ed-title').value.trim(), $('ed-url').value.trim(), () => {
    btn.textContent = i18n.t('embed.copied');
    clearTimeout(btn.resetTimer);
    btn.resetTimer = setTimeout(() => { btn.textContent = i18n.t('item.share'); }, 4000);
  });
}

function removeItem(id) {
  const item = store.lib.items.find((i) => i.id === id);
  if (!item) return;
  store.do({ type: 'delete-item', id });
  toast(i18n.t('toast.removed'), i18n.t('undo'), () => store.do({ type: 'add-item', item }));
}

// ─── Summaries ─────────────────────────────────────────────────────────────────────

/** What Memex already has of an article's text, for sites that won't let Claude in. */
function savedOpening(item) {
  const extra = botItem(item.id);
  return extra.text || item.excerpt || item.description || extra.description || '';
}

// The reader's own Anthropic key. It's sent nowhere but to Anthropic.
const CLAUDE_KEY = 'memex:claude-key';
const claudeKey = {
  read: () => localStorage.getItem(CLAUDE_KEY) ?? '',
  save: (key) => localStorage.setItem(CLAUDE_KEY, key),
  forget: () => localStorage.removeItem(CLAUDE_KEY),
};
const summaries = new Map();   // already written, until the page closes

let summaryArticle = null;
let summaryShown = null;   // the result on screen
let summaryRequest = null;   // aborts the one being written

/** `saved` is the summary already kept with the article. A suggestion can be decided on right here. */
function openSummary({ saved, suggested = false, ...article }) {
  summaryArticle = article;
  $('sum-decide').hidden = !suggested;
  $('sum-close').className = suggested ? 'soft-btn' : 'primary-btn';
  $('sum-title').textContent = article.title;
  $('sum-open').href = article.url;
  $('summary').showModal();
  if (saved) showResult({ basis: saved.opening ? 'opening' : 'article', summary: saved.text, points: saved.points });
  else if (store.mode === 'demo') showSummary({ note: i18n.t('summary.demo') });
  else writeSummary();
}

/** If Claude couldn't read it all, offers the extension, or says how it could help. */
async function showResult(result) {
  const { basis, summary, points } = result;
  summaryShown = result;
  if (basis === 'article') { showSummary({ text: summary, points }); return; }
  const note = i18n.t(basis === 'none' ? 'summary.none' : 'summary.opening');
  showSummary({ text: summary, points, note });
  const access = await extension.access(summaryArticle.url);
  if (summaryShown !== result) return;
  const more = { allowed: i18n.t('summary.signIn'), ask: i18n.t('summary.canRead'), none: i18n.t('summary.extension') }[access];
  showSummary({ text: summary, points, note: `${note} ${more}`, retry: access !== 'ask' && (basis === 'opening' || access === 'allowed'), full: access === 'ask' });
}
const toSave = ({ basis, summary, points }) => ({ text: summary, points, ...(basis === 'opening' ? { opening: true } : {}) });
const summaryId = (url) => `${i18n.language()} ${url}`;

/** Shows one state of the pop-up: whatever isn't given is hidden. */
function showSummary({ busy = '', full = false, askKey = false, error = '', text = '', points = [], note = '', retry = false }) {
  $('sum-busy').hidden = !busy;
  $('sum-busy-text').textContent = busy;
  $('sum-key-form').hidden = !askKey;
  $('sum-error').textContent = error;
  $('sum-error').hidden = !error;
  $('sum-text').textContent = text;
  $('sum-points').replaceChildren(...points.map((p) => Object.assign(document.createElement('li'), { textContent: p })));
  $('sum-result').hidden = !text;
  $('sum-note').textContent = note;
  $('sum-note').hidden = !note;
  $('sum-retry').hidden = !retry;
  $('sum-full').hidden = !full;
}

function askForKey(error = '') {
  showSummary({ askKey: true, error });
  $('sum-key').focus();
}

/** From the whole text where the extension may read the site. Otherwise Claude opens it. */
async function summaryOf(article, options) {
  if (await extension.access(article.url) === 'allowed') {
    const text = await extension.readArticle(article.url);
    options.signal.throwIfAborted();
    const result = text && await summarize({ url: article.url, title: article.title, text }, options);
    if (result && result.basis !== 'none') return result;
  }
  options.signal.throwIfAborted();
  return summarize(article, options);
}

async function writeSummary() {
  if (!claudeKey.read()) { askForKey(); return; }
  summaryRequest?.abort();
  const request = summaryRequest = new AbortController();
  summaryShown = null;
  showSummary({ busy: i18n.t('summary.busy') });
  const id = summaryId(summaryArticle.url);
  try {
    const result = summaries.get(id) ?? await summaryOf(summaryArticle, { key: claudeKey.read(), language: i18n.language(), signal: request.signal });
    if (request.signal.aborted) return;
    showResult(result);
    if (result.basis === 'none') return;   // asking again may go better
    summaries.set(id, result);
    if (summaryArticle.id) store.do({ type: 'save-summary', id: summaryArticle.id, aiSummary: toSave(result) });
  } catch (e) {
    if (request.signal.aborted) return;
    const text = e instanceof SummaryError ? i18n.t(`summary.error.${e.code}`, e.vars) : e.message;
    if (e.code === 'key') askForKey(text);
    else showSummary({ error: text, retry: true });
  }
}

// ─── Events ────────────────────────────────────────────────────────────────────────

store.addEventListener('change', render);

for (const tab of ['library', 'discover', 'sites']) {
  $(`tab-${tab}`).addEventListener('click', () => { ui.tab = tab; history.replaceState(null, '', tab === 'library' ? location.pathname + location.search : `#${tab}`); render(); });
}

let searchTimer = 0;
$('q').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { ui.query = $('q').value; ui.shown = PAGE; ui.similarTo = null; renderLibrary(); }, 80);
});
$('q').addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('q').value = ''; ui.query = ''; renderLibrary(); } });
addEventListener('keydown', (e) => {
  if (e.key === '/' && !e.target.closest('input, textarea, select, dialog') && ui.tab === 'library' && store.mode !== 'none') { e.preventDefault(); $('q').focus(); }
});
$('clear-search').addEventListener('click', () => { $('q').value = ''; ui.query = ''; ui.tags.clear(); renderLibrary(); });
$('sort').addEventListener('change', () => { ui.sort = $('sort').value; renderLibrary(); });
$('more').addEventListener('click', () => { ui.shown += PAGE; renderLibrary(); });
$('similar-clear').addEventListener('click', () => { ui.similarTo = null; renderLibrary(); });
$('tagbar').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-tag]');
  if (!chip) return;
  const t = chip.dataset.tag;
  ui.tags.has(t) ? ui.tags.delete(t) : ui.tags.add(t);
  ui.shown = PAGE; ui.similarTo = null;
  renderLibrary();
});
$('items').addEventListener('click', (e) => {
  const card = e.target.closest('.item');
  if (!card) return;
  const tag = e.target.closest('.tag[data-tag]');
  if (tag) { ui.tags = new Set([tag.dataset.tag]); ui.similarTo = null; renderLibrary(); scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  const item = store.lib.items.find((i) => i.id === card.dataset.id);
  if (!item) return;
  if (act === 'summarize') openSummary({ id: item.id, url: item.url, title: titleOf(item), opening: savedOpening(item), saved: item.aiSummary });
  if (act === 'edit') openEditor({ item });
  if (act === 'share') shareArticle(titleOf(item), item.url, () => toast(i18n.t('toast.copied')));
  if (act === 'delete') removeItem(item.id);
  if (act === 'similar') { ui.similarTo = item.id; renderLibrary(); scrollTo({ top: 0, behavior: 'smooth' }); }
});

$('add-btn').addEventListener('click', () => openEditor());
$('editor-form').addEventListener('submit', (e) => { e.preventDefault(); saveEditor(); });
$('ed-share').addEventListener('click', shareEditor);
$('ed-cancel').addEventListener('click', () => $('editor').close());
$('ed-delete').addEventListener('click', () => { const id = ui.editing; $('editor').close(); removeItem(id); });
$('ed-tag-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ',') { if (e.target.value.trim()) { e.preventDefault(); commitTagInput(); } }
  else if (e.key === 'Backspace' && !e.target.value && editorTags.length) { editorTags.pop(); renderEditorTags(); }
});
$('ed-tag-input').addEventListener('change', commitTagInput);   // picked from the suggestions list
$('ed-tags').addEventListener('click', (e) => { if (e.target === $('ed-tags')) $('ed-tag-input').focus(); });

$('suggestions').addEventListener('click', (e) => {
  const card = e.target.closest('.item');
  const act = e.target.closest('[data-act]')?.dataset.act;
  const clear = e.target.closest('[data-clear]')?.dataset.clear;
  if (clear) { removeAll(clearable[clear]); return; }
  const fold = e.target.closest('[data-fold]')?.dataset.fold;
  if (fold) { toggleGroup(fold); return; }
  if (!card || !act) return;
  actOn(card, act);
});
function actOn(card, act) {
  const s = suggestions().find((x) => x.url === card.dataset.url);
  if (!s || card.classList.contains('leaving')) return;
  if (act === 'details') {
    if (!ui.opened.delete(s.url)) ui.opened.add(s.url);
    renderDiscover();
    return;
  }
  if (act === 'summarize') { openSummary({ url: s.url, title: s.title, opening: s.description || '', suggested: true }); return; }
  decide(s, act);
}
function toggleGroup(key) {
  if (!ui.folded.delete(key)) ui.folded.add(key);
  try { localStorage.setItem('memex:folded', JSON.stringify([...ui.folded].filter((k) => k !== 'earlier'))); } catch {}
  renderDiscover();
  $('suggestions').querySelector(`[data-fold="${key}"]`).focus();
}
function removeAll(articles) {
  const urls = articles.map((s) => s.key || s.url);
  store.do(...urls.map((url) => ({ type: 'dismiss', url })));
  toast(i18n.tn('discover.removedAll', urls.length), i18n.t('undo'), () => store.do(...urls.map((url) => ({ type: 'undismiss', url }))), 15e3);
}
$('compact').addEventListener('click', () => {
  ui.compact = !ui.compact;
  try { localStorage.setItem('memex:compact', ui.compact ? '1' : ''); } catch {}
  renderDiscover();
});

// J and K move through the list. The other keys act on the article you're on, and nowhere else.
const KEYS = { s: 'save', r: 'dismiss', m: 'summarize', d: 'details' };
let lastCard = null;
$('suggestions').addEventListener('focusin', () => { lastCard = focusedCard(); });
addEventListener('keydown', (e) => {
  if (ui.tab !== 'discover' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select') || document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase();
  const all = cards();
  const card = document.activeElement?.closest('#suggestions .item');
  if (key === 'j' || key === 'k') {
    if (!all.length) return;
    e.preventDefault();
    const was = card ? all.indexOf(card) : all.findIndex((el) => el.dataset.url === lastCard?.url);
    const to = all[was < 0 ? 0 : Math.max(0, Math.min(all.length - 1, was + (key === 'j' ? 1 : -1)))];
    to.focus({ preventScroll: true });
    to.scrollIntoView({ block: 'nearest' });
  } else if (card && !e.repeat && (key === 'o' || (key === 'enter' && e.target === card))) {
    e.preventDefault();
    card.querySelector('.item-title a').click();
  } else if (card && !e.repeat && KEYS[key] && (key !== 'd' || ui.compact)) {
    e.preventDefault();
    actOn(card, KEYS[key]);
  }
});

/** Turns a suggestion down, or opens the editor so you can check its tags and save it. */
function decide(s, act) {
  if (act === 'save') { openEditor({ suggestion: s }); return; }
  slideAway(s, () => {
    store.do({ type: 'dismiss', url: s.key || s.url });
    toast(i18n.t('suggestion.removed'), i18n.t('undo'), () => store.do({ type: 'undismiss', url: s.key || s.url }));
  });
}
function saveSuggestion(s, { title, tags, note }) {
  const summary = summaries.get(summaryId(s.url));
  const item = makeItem({ url: s.url, title: title || s.title, description: s.description, image: s.image, site: s.site, published: s.published, tags, note, via: 'discover', aiSummary: summary && toSave(summary) });
  slideAway(s, () => {
    store.do({ type: 'add-item', item });
    toast(i18n.t('suggestion.saved'));
  });
}
function slideAway(s, then) {
  cards().find((el) => el.dataset.url === s.url)?.classList.add('leaving');
  setTimeout(then, 250);
}
function decideFromSummary(act) {
  const { url } = summaryArticle;
  $('summary').close();
  const s = suggestions().find((x) => x.url === url);   // gone if you saved it elsewhere meanwhile
  if (s) decide(s, act);
}
$('sum-save').addEventListener('click', () => decideFromSummary('save'));
$('sum-no').addEventListener('click', () => decideFromSummary('dismiss'));
$('look-now').addEventListener('click', lookNow);

$('sum-key-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const key = $('sum-key').value.trim();
  if (!key) return;
  claudeKey.save(key);
  $('sum-key').value = '';
  writeSummary();
});
$('sum-retry').addEventListener('click', () => { summaries.delete(summaryId(summaryArticle.url)); writeSummary(); });
$('sum-full').addEventListener('click', async () => {
  const before = summaryShown;
  const request = summaryRequest = new AbortController();
  summaryShown = null;
  showSummary({ busy: i18n.t('summary.allow') });
  const allowed = await extension.askAccess(summaryArticle.url, request.signal);
  if (request.signal.aborted) return;
  if (!allowed) { showResult(before); return; }
  summaries.delete(summaryId(summaryArticle.url));
  writeSummary();
});
$('summary').addEventListener('close', () => { summaryShown = null; summaryRequest?.abort(); $('sum-key').value = ''; });

$('site-form').addEventListener('submit', (e) => {
  e.preventDefault();
  let url = $('site-url').value.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (!normalizeUrl(url)) { toast(i18n.t('badAddress')); return; }
  if (store.lib.sites.some((s) => normalizeUrl(s.url) === normalizeUrl(url))) { toast(i18n.t('watch.already')); return; }
  const everything = $('mode-everything').checked;
  store.do({ type: 'add-site', site: { url, title: hostOf(url), everything } });
  $('site-form').reset();
  toast(i18n.t(everything ? 'watch.subscribed' : 'watch.started', { site: hostOf(url) }));
});
$('sites').addEventListener('change', (e) => {
  if (!e.target.matches('.site-mode')) return;
  const site = store.lib.sites.find((s) => s.id === e.target.closest('.site').dataset.id);
  const everything = e.target.value === 'everything';
  store.do({ type: 'site-mode', id: site.id, everything });
  toast(i18n.t(everything ? 'mode.nowEverything' : 'mode.nowBest', { site: site.title }));
});
$('sites').addEventListener('click', (e) => {
  const li = e.target.closest('.site');
  if (li && e.target.closest('[data-act="clear-feed"]')) {
    $(`feed-${li.dataset.id}`).value = '';
    store.do({ type: 'site-feed', id: li.dataset.id, feed: '' });
    toast(i18n.t('feed.autoDone'));
    return;
  }
  if (!li || !e.target.closest('[data-act="unwatch"]')) return;
  const site = store.lib.sites.find((s) => s.id === li.dataset.id);
  store.do({ type: 'remove-site', id: site.id });
  toast(i18n.t('watch.stopped', { site: site.title }), i18n.t('undo'), () => store.do({ type: 'add-site', site }));
});

$('sites').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = e.target.closest('.site').dataset.id;
  const input = $(`feed-${id}`);
  let feed = input.value.trim();
  if (feed && !/^https?:\/\//i.test(feed)) feed = `https://${feed}`;
  if (!feed || !normalizeUrl(feed) || !hostOf(feed).includes('.')) {
    $(`feed-error-${id}`).textContent = feed ? i18n.t('badAddress') : i18n.t('feed.paste');
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', `feed-error-${id}`);
    input.focus();
    return;
  }
  store.do({ type: 'site-feed', id, feed });
  toast(i18n.t('feed.done'));
});
$('sites').addEventListener('input', (e) => {
  if (!e.target.matches('.feed-form input') || !e.target.hasAttribute('aria-invalid')) return;
  e.target.removeAttribute('aria-invalid');
  $(`feed-error-${e.target.closest('.site').dataset.id}`).textContent = '';
});

// ─── Setup ─────────────────────────────────────────────────────────────────────────

const tokenUrl = new URL('https://github.com/settings/personal-access-tokens/new');
tokenUrl.search = new URLSearchParams({
  name: 'Memex',
  description: 'Lets the Memex app and extension (mco.dev/memex) save to my memex-data repo and start its discovery workflow.',
  expires_in: '366',
  contents: 'write',
  actions: 'write',
}).toString();
$('make-token').href = tokenUrl.href;

$('connect-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('connect-error').hidden = true;
  $('connect-go').disabled = true;
  $('connect-go').textContent = i18n.t('connecting');
  try {
    await store.connect($('repo').value, $('token').value);
    $('token').value = '';
    toast(i18n.t(store.repoInfo?.private ? 'toast.connected' : 'toast.connectedPublic'));
    handleIncoming();
  } catch (err) {
    $('connect-error').textContent = errorText(err);
    $('connect-error').hidden = false;
  } finally {
    $('connect-go').disabled = false;
    $('connect-go').textContent = i18n.t('connect');
  }
});
$('try-demo').addEventListener('click', () => store.startDemo());
$('leave-demo').addEventListener('click', () => { store.mode = 'none'; history.replaceState(null, '', location.pathname); render(); scrollTo(0, 0); });

// ─── Settings ──────────────────────────────────────────────────────────────────────

function renderSettings() {
  const github = store.mode === 'github';
  $('conn-field').hidden = !github;
  $('data-field').hidden = store.mode === 'none';
  $('discover-field').hidden = store.mode === 'none';
  $('tags-field').hidden = store.mode === 'none';
  if (github) {
    const access = !store.repoInfo ? 'plain' : store.repoInfo.private ? 'private' : 'public';
    $('conn-state').innerHTML = i18n.t(`conn.${access}`, { repo: `<b>${esc(store.config.repo)}</b>` });
    $('open-repo').href = `https://github.com/${store.config.repo}`;
  }
  const key = claudeKey.read();
  $('claude-field').hidden = !key;
  $('claude-state').textContent = i18n.t('claude.state', { end: key.slice(-4) });
  renderEmbed();
  const s = store.lib.settings;
  $('pickiness').value = s.minScore;
  $('pickiness-value').textContent = percent(s.minScore);
  $('per-night').value = String(s.perNight);
  $('per-site').value = String(s.perSite);
  $('tag-admin').dataset.none = i18n.t('tags.none');
  $('tag-admin').innerHTML = tagCounts(store.lib).map(([t, n]) => `<li data-tag="${esc(t)}"><span class="tag" style="--h:${hue(t)}">${esc(t)}</span><span class="n">${i18n.tn('articles', n)}</span>
    <button type="button" class="mini" data-act="rename">${i18n.t('tags.rename')}</button><button type="button" class="mini" data-act="delete">${i18n.t('tags.delete')}</button></li>`).join('');
  syncScheme();
}

/** The embed: what going public means, or the HTML to copy once the repo is public. */
function renderEmbed() {
  $('embed-field').hidden = !(EMBED && store.mode === 'github' && store.repoInfo);
  if ($('embed-field').hidden) return;
  $('embed-private').hidden = isPublic();
  $('embed-public').hidden = !isPublic();
  $('embed-repo-settings').href = `https://github.com/${store.config.repo}/settings`;
  const tag = $('embed-tag').value;
  $('embed-tag').replaceChildren(new Option(i18n.t('embed.all'), ''), ...tagCounts(store.lib).filter(([, n]) => n > 0).map(([t, n]) => new Option(`${t} (${n})`, t)));
  $('embed-tag').value = tag;
  if ($('embed-tag').selectedIndex < 0) $('embed-tag').value = '';
  renderEmbedCode();
}
function renderEmbedCode() {
  const url = new URL('./embed.html', location.href);
  url.search = `?repo=${store.config.repo}`;
  if ($('embed-tag').value) url.searchParams.set('tag', $('embed-tag').value);
  if ($('embed-theme').value !== 'light') url.searchParams.set('theme', $('embed-theme').value);
  $('embed-preview').href = url.href;
  $('embed-code').value = `<iframe src="${esc(url.href)}" title="${esc(i18n.t('embed.frame'))}" loading="lazy" style="width:100%;height:600px;border:0;border-radius:16px"></iframe>`;
}
$('embed-tag').addEventListener('change', renderEmbedCode);
$('embed-theme').addEventListener('change', renderEmbedCode);
$('embed-code').addEventListener('focus', () => $('embed-code').select());
$('embed-copy').addEventListener('click', async () => {
  const btn = $('embed-copy');
  try {
    await navigator.clipboard.writeText($('embed-code').value);
    btn.textContent = i18n.t('embed.copied');
    clearTimeout(btn.resetTimer);
    btn.resetTimer = setTimeout(() => { btn.textContent = i18n.t('embed.copy'); }, 4000);
  } catch { $('embed-code').focus(); }   // selected, ready to copy by hand
});
$('public-ok').addEventListener('click', () => { localStorage.setItem(PUBLIC_OK_KEY, store.config.repo); render(); });

$('settings-btn').addEventListener('click', () => { renderSettings(); $('settings').showModal(); if (EMBED) store.checkAccess(); });
store.addEventListener('change', () => { if ($('settings').open) renderSettings(); });

$('copy-code').addEventListener('click', async () => {
  const code = `memex:${btoa(JSON.stringify({ repo: store.config.repo, token: store.config.token }))}`;
  // Settings is a modal dialog, which covers the page's toast, so confirm on the button itself.
  const btn = $('copy-code');
  try {
    await navigator.clipboard.writeText(code);
    btn.textContent = i18n.t('code.copied');
    clearTimeout(btn.resetTimer);
    btn.resetTimer = setTimeout(() => { btn.textContent = i18n.t('code.copy'); }, 4000);
  } catch { prompt(i18n.t('code.prompt'), code); }
});
$('disconnect').addEventListener('click', async () => {
  if (!confirm(i18n.t('disconnect.ask'))) return;
  $('settings').close();
  claudeKey.forget();
  await store.disconnect();
});
$('claude-forget').addEventListener('click', () => { claudeKey.forget(); renderSettings(); });
$('pickiness').addEventListener('input', () => { $('pickiness-value').textContent = percent($('pickiness').value); });
$('pickiness').addEventListener('change', () => store.do({ type: 'settings', patch: { minScore: Number($('pickiness').value) } }));
$('per-night').addEventListener('change', () => store.do({ type: 'settings', patch: { perNight: Number($('per-night').value) } }));
$('per-site').addEventListener('change', () => store.do({ type: 'settings', patch: { perSite: Number($('per-site').value) } }));
$('tag-admin').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!li || !act) return;
  const tag = li.dataset.tag;
  if (act === 'rename') {
    const to = cleanTag(prompt(i18n.t('tags.renameAsk', { tag }), tag) || '');
    if (to && to !== tag) store.do({ type: 'rename-tag', from: tag, to });
  } else if (confirm(i18n.t('tags.deleteAsk', { tag }))) {
    store.do({ type: 'delete-tag', tag });
    ui.tags.delete(tag);
  }
});
$('new-tag-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const tag = cleanTag($('new-tag').value);
  if (tag) store.do({ type: 'add-tag', tag });
  $('new-tag').value = '';
});
$('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(store.lib, null, 1)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `memex-library-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

const schemeMeta = document.querySelector('meta[name="color-scheme"]');
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function syncScheme() {
  const value = ['light', 'dark'].includes(schemeMeta.content) ? schemeMeta.content : 'light dark';
  for (const input of document.querySelectorAll('input[name="scheme"]')) input.checked = input.value === value;
  $('scheme-system').textContent = i18n.t(darkQuery.matches ? 'scheme.systemDark' : 'scheme.systemLight');
}
$('scheme').addEventListener('change', (e) => { schemeMeta.content = e.target.value; localStorage.setItem('memex:scheme', JSON.stringify(e.target.value)); syncScheme(); });
darkQuery.addEventListener('change', syncScheme);

i18n.languagePicker($('lang'), () => {
  if (store.mode === 'demo') store.startDemo();   // the sample articles change language too
  else render();
  $('connect-error').hidden = true;
  renderSettings();
});

// iPhone and iPad: Safari has no install API, so show how to install by hand instead. Apple
// doesn't let web apps into the Share menu either, but a shortcut that opens this page can be.
{
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    $('install-tip').hidden = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    $('android-tip').hidden = true;
    $('ios-share').hidden = false;
    $('install-field').hidden = false;
  }
}
$('ios-address').textContent = `${new URL('./', location.href).href}?url=`;
$('ios-copy').addEventListener('click', async () => {
  const btn = $('ios-copy');
  try {
    await navigator.clipboard.writeText($('ios-address').textContent);
    btn.textContent = i18n.t('embed.copied');
    clearTimeout(btn.resetTimer);
    btn.resetTimer = setTimeout(() => { btn.textContent = i18n.t('ios.copy'); }, 4000);
  } catch { getSelection().selectAllChildren($('ios-address')); }   // selected, ready to copy by hand
});
let installEvent = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('install').hidden = false; $('install-field').hidden = false; });
$('install').addEventListener('click', async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  $('install-field').hidden = true;
});

// Bookmarklet: opens this page with the article's link and title.
$('bookmarklet').href = `javascript:void(open('${new URL('./', location.href).href}?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title),'memex'))`;
$('bookmarklet').addEventListener('click', (e) => { e.preventDefault(); toast(i18n.t('bookmarklet.drag')); });

// Arriving with something to save: the bookmarklet, the share menu (?url, ?title, ?text), or
// an iPhone shortcut, which puts the link after ?url= as it is, with any & and # of its own.
function handleIncoming() {
  const p = new URLSearchParams(location.search);
  const plain = location.search.match(/^\?url=(https?:\/\/.+)/)?.[1];
  const text = p.get('text') || '';
  const url = plain || p.get('url') || text.match(/https?:\/\/\S+/)?.[0] || '';
  if (!url || store.mode !== 'github') return;
  history.replaceState(null, '', location.pathname);
  const existing = store.lib.items.find((i) => i.key === normalizeUrl(url));
  if (existing) openEditor({ item: existing });
  else openEditor({ url, title: p.get('title') || '' });
}

// Pick up what you save with the extension or on another device. Beside a browser window the
// app stays visible all along, so coming back to the tab isn't enough of a signal: also check
// when you click into the window, and every so often while it's on screen.
const CHECK_EVERY_MS = 10_000;
let lastCheck = Date.now();
function checkForChanges() {
  if (document.visibilityState !== 'visible' || ui.looking || Date.now() - lastCheck < 2000) return;
  lastCheck = Date.now();
  if (EMBED && $('settings').open) store.checkAccess();   // back from changing the repo's visibility, perhaps
  store.check();
}
addEventListener('visibilitychange', checkForChanges);
addEventListener('focus', checkForChanges);
setInterval(checkForChanges, CHECK_EVERY_MS);
$('sync').addEventListener('click', () => { if (store.sync.error) toast(errorText(store.sync.error), store.pending.length ? i18n.t('sync.retry') : '', () => store.flush()); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});

// ─── Start ─────────────────────────────────────────────────────────────────────────

ui.tab = ['discover', 'sites'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'library';
await store.init();
if (store.mode === 'none' && new URLSearchParams(location.search).has('demo')) store.startDemo();
render();
handleIncoming();
