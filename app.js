import { Store } from './store.js';
import { cleanTag, cleanTags, decodeVector, fold, hostOf, makeItem, nearest, normalizeUrl, parseQuery, search, tagCounts, timeAgo } from './shared/lib.js';
import { siteStatus } from './shared/sites.js';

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
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  similar: '<svg viewBox="0 0 24 24"><circle cx="8" cy="9" r="4"/><circle cx="16" cy="15" r="4"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/></svg>',
  no: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/></svg>',
};

let toastTimer = 0;
function toast(text, action, onAction) {
  $('toast-text').textContent = text;
  const btn = $('toast-action');
  btn.hidden = !action;
  btn.textContent = action || '';
  btn.onclick = () => { $('toast').hidden = true; onAction?.(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, action ? 6000 : 3000);
}

// ─── Rendering ─────────────────────────────────────────────────────────────────────

function render() {
  const connected = store.mode !== 'none';
  $('setup').hidden = connected;
  $('app').hidden = !connected;
  $('demo-banner').hidden = store.mode !== 'demo';
  $('public-warning').hidden = !(store.mode === 'github' && store.repoInfo && !store.repoInfo.private);
  if (store.repoInfo?.url) $('repo-settings-link').href = `${store.repoInfo.url}/settings`;
  renderSync();
  if (!connected) return;
  const lib = store.lib;
  $('n-library').textContent = lib.items.length || '';
  $('n-discover').textContent = suggestions().length || '';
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
  el.title = error || '';
  el.textContent = state === 'saving' ? 'Saving…'
    : state === 'ok' ? 'Saved ✓'
    : state === 'offline' ? `Offline${waiting ? ` · ${waiting} waiting` : ''}`
    : state === 'error' ? '⚠️ Not saved'
    : waiting ? `${waiting} waiting` : '';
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
    $('similar-label').textContent = source ? `Most like “${titleOf(source)}”` : 'Similar articles';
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
  $('result-note').textContent = ui.similarTo ? `${results.length} similar`
    : filtering ? `${results.length} of ${lib.items.length} articles`
    : lib.items.length ? `${lib.items.length} article${lib.items.length === 1 ? '' : 's'}` : '';
  $('library-empty').hidden = lib.items.length > 0;
  $('no-results').hidden = !(lib.items.length && !results.length);
  $('sort').closest('.list-head').hidden = !lib.items.length;

  const waiting = pendingIds();
  $('items').innerHTML = results.slice(0, ui.shown).map((item) => itemCard(item, terms, waiting.has(item.id))).join('');
  $('more').hidden = results.length <= ui.shown;
  $('more').textContent = `Show ${Math.min(PAGE, results.length - ui.shown)} more`;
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
    <div class="item-meta">${favicon(item.site)}<span>${esc(item.site || hostOf(item.url))}</span><span>·</span><time datetime="${esc(item.addedAt)}" title="Saved ${esc(new Date(item.addedAt).toLocaleString())}">${esc(timeAgo(item.addedAt))}</time>${waiting ? '<span class="pending-dot" title="Not saved to GitHub yet"></span>' : ''}</div>
    <h3 class="item-title"><a href="${esc(item.url)}" target="_blank" rel="noopener">${highlight(titleOf(item), terms)}</a></h3>
    ${desc ? `<p class="item-desc">${highlight(desc, terms)}</p>` : ''}
    ${image ? `<img class="thumb" src="${esc(image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
    ${item.note ? `<p class="item-note">${highlight(item.note, terms)}</p>` : ''}
    <div class="item-foot">
      ${item.tags.map((t) => `<button type="button" class="tag" style="--h:${hue(t)}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
      <span class="item-actions">
        <button type="button" class="mini" data-act="similar" title="Show articles like this one">${ICON.similar}<span>Similar</span></button>
        <button type="button" class="mini" data-act="edit" title="Edit tags and note">${ICON.edit}<span>Edit</span></button>
        <button type="button" class="mini danger" data-act="delete" title="Delete from your library" aria-label="Delete “${esc(titleOf(item))}”">${ICON.trash}</button>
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

function renderDiscover() {
  const list = suggestions();
  const lib = store.lib;
  const status = store.bot.status;
  const byId = new Map(lib.items.map((i) => [i.id, i]));

  let line;
  if (ui.looking) line = 'Looking for new articles now. This takes a minute or two…';
  else if (store.mode === 'demo') line = `Last looked ${timeAgo(status.lastRun)} · checked ${status.counts.checked} sites · ${status.counts.added} new`;
  else if (status?.lastRun) line = `Last looked ${timeAgo(status.lastRun)} · checked ${status.counts.checked} of ${status.counts.sites} site${status.counts.sites === 1 ? '' : 's'} · ${status.counts.added} new. Looks again every night.`;
  else line = 'Memex looks for new articles every night, starting tonight.';
  $('discover-status').textContent = line;
  $('look-now').classList.toggle('spinning', ui.looking);
  $('look-now').disabled = ui.looking || store.mode === 'demo';

  $('suggestions').innerHTML = list.map((s) => {
    const because = (s.because || []).map((id) => byId.get(id)).filter(Boolean);
    const pct = Math.round(Math.max(0, Math.min(1, s.score)) * 100);
    return `<article class="item${s.image ? ' has-thumb' : ''}" data-url="${esc(s.url)}">
      <div class="item-meta">${favicon(s.site)}<span>${esc(s.site)}</span><span>·</span><span>${esc(timeAgo(s.published || s.foundAt))}</span>
        <span class="score" title="How close it is to what you saved"><i style="--w:${pct}%"></i>${pct}% match</span></div>
      <h3 class="item-title"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></h3>
      ${s.description ? `<p class="item-desc">${esc(s.description)}</p>` : ''}
      ${s.image ? `<img class="thumb" src="${esc(s.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
      ${because.length ? `<p class="because">Because you saved ${because.map((i) => `<b>${esc(titleOf(i))}</b>`).join(' and ')}</p>` : ''}
      <div class="item-foot">
        ${(s.tags || []).map((t) => `<span class="tag suggested" style="--h:${hue(t)}" title="Suggested tag">${esc(t)}</span>`).join('')}
        <span class="item-actions">
          <button type="button" class="mini" data-act="dismiss" title="Not interested: fewer like this">${ICON.no}<span>Not for me</span></button>
          <button type="button" class="mini good" data-act="save" title="Save to your library">${ICON.save}<span>Save</span></button>
        </span>
      </div>
    </article>`;
  }).join('');

  const empty = !list.length;
  $('discover-empty').hidden = !empty;
  $('discover-foot').hidden = empty;
  if (empty) {
    const [title, text] = !lib.items.length ? ['Save a few articles first', 'Suggestions are matched against what you save. A handful is enough to start; a dozen or more works better.']
      : !lib.sites.length ? ['Watch a few sites', 'Tell Memex where to look: add sites on the Watching tab, or press Watch this site in the extension.']
      : status?.note ? ['Nothing to suggest yet', status.note]
      : status?.lastRun ? ['You’re all caught up', 'Nothing new matched your library well enough. More tomorrow. To see more suggestions, lower “How close a match must be” in Settings.']
      : ['Nothing to suggest yet', 'The first run happens tonight. Or press Look now.'];
    $('discover-empty-title').textContent = title;
    $('discover-empty-text').textContent = text;
  }
}

async function lookNow() {
  if (store.mode !== 'github' || ui.looking) return;
  const api = store.api;
  const before = (await api.lastRun())?.createdAt || '';
  try {
    await api.runDiscovery();
  } catch (e) {
    toast(e.status === 403 ? 'Your token needs Actions: Read and write to start discovery from here. It still runs every night.' : e.message);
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
      if (run.conclusion !== 'success') { toast('Discovery ran into a problem.', 'See what happened', () => open(run.url, '_blank', 'noopener')); render(); return; }
      await store.refresh().catch(() => {});
      toast(`Done: ${store.bot.status?.counts?.added ?? 0} new suggestions.`);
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
  const focused = list.contains(document.activeElement) && document.activeElement.matches('input') ? document.activeElement.id : '';
  list.innerHTML = lib.sites.map((site) => {
    const st = siteStatus(site, store.bot.sites?.[site.id]);
    const id = esc(site.id);
    const more = st.bad || st.askFeed;
    return `<li class="site" data-id="${id}">
      ${favicon(site.title)}
      <span class="site-text"><span class="site-title">${esc(site.title)}</span><a class="site-url" href="${esc(site.url)}" target="_blank" rel="noopener">${esc(site.url.replace(/^https?:\/\//, ''))}</a><span class="site-status${st.bad ? ' bad' : ''}">${esc(st.text)}</span>${st.note ? `<span class="site-note">${esc(st.note)}</span>` : ''}</span>
      <button type="button" class="mini" data-act="unwatch" title="Stop watching">${ICON.trash}<span>Stop</span></button>
      ${more ? `<details class="site-more"${open.has(site.id) ? ' open' : ''}>
        <summary>${st.bad ? 'What you can do' : 'Change the feed address'}</summary>
        ${st.advice ? `<p>${esc(st.advice)}</p>` : ''}
        ${st.askFeed ? `<form class="feed-form" novalidate>
          <label class="field-label" for="feed-${id}">Feed address for ${esc(site.title)}</label>
          <div class="row">
            <input type="text" inputmode="url" id="feed-${id}" name="feed" value="${esc(site.feed || '')}" placeholder="example.com/feed.xml" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" required>
            <button class="primary-btn">Use this feed</button>
          </div>
          <p class="feed-error" id="feed-error-${id}" role="alert"></p>
          ${site.feed ? '<button type="button" class="mini" data-act="clear-feed">Let Memex look for itself</button>' : ''}
        </form>` : ''}
        ${st.tried.length ? `<p class="tried-title">What Memex tried${st.checked ? ` (last checked ${esc(st.checked)})` : ''}</p><ul class="tried">${st.tried.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        ${st.detail ? `<p class="help">Technical detail: ${esc(st.detail)}</p>` : ''}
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
    el.innerHTML = `${esc(t)}<button type="button" aria-label="Remove tag ${esc(t)}">×</button>`;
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

function openEditor({ item = null, url = '', title = '', tags = [], note = '' } = {}) {
  ui.editing = item?.id || null;
  $('editor-h').textContent = item ? 'Edit article' : 'Add an article';
  $('ed-url').value = item?.url || url;
  $('ed-url').readOnly = !!item;
  $('ed-title').value = item ? titleOf(item) : title;
  $('ed-note').value = item?.note || note;
  editorTags = [...(item?.tags || tags)];
  $('ed-tag-input').value = '';
  renderEditorTags();
  $('ed-delete').hidden = !item;
  $('editor-error').hidden = true;
  $('ed-save').textContent = item ? 'Save changes' : 'Save';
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
    toast('Saved.');
  } else {
    if (!normalizeUrl(url)) { $('editor-error').textContent = 'That doesn’t look like a web address.'; $('editor-error').hidden = false; return; }
    const existing = store.lib.items.find((i) => i.key === normalizeUrl(url));
    store.do({ type: 'add-item', item: makeItem({ url, title, tags: editorTags, note }) });
    toast(existing ? 'Already in your library: tags and note added.' : 'Added to your library.');
  }
  $('editor').close();
}

function removeItem(id) {
  const item = store.lib.items.find((i) => i.id === id);
  if (!item) return;
  store.do({ type: 'delete-item', id });
  toast('Removed.', 'Undo', () => store.do({ type: 'add-item', item }));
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
  if (act === 'edit') openEditor({ item });
  if (act === 'delete') removeItem(item.id);
  if (act === 'similar') { ui.similarTo = item.id; renderLibrary(); scrollTo({ top: 0, behavior: 'smooth' }); }
});

$('add-btn').addEventListener('click', () => openEditor());
$('editor-form').addEventListener('submit', (e) => { e.preventDefault(); saveEditor(); });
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
  if (!card || !act) return;
  const s = suggestions().find((x) => x.url === card.dataset.url);
  if (!s) return;
  card.classList.add('leaving');
  setTimeout(() => {
    if (act === 'save') {
      const item = makeItem({ url: s.url, title: s.title, description: s.description, image: s.image, site: s.site, published: s.published, tags: s.tags, via: 'discover' });
      store.do({ type: 'add-item', item });
      toast('Saved to your library.', 'Edit tags', () => openEditor({ item: store.lib.items.find((i) => i.id === item.id) }));
    } else {
      store.do({ type: 'dismiss', url: s.key || s.url });
      toast('Got it: fewer like that.', 'Undo', () => store.do({ type: 'undismiss', url: s.key || s.url }));
    }
  }, 250);
});
$('look-now').addEventListener('click', lookNow);

$('site-form').addEventListener('submit', (e) => {
  e.preventDefault();
  let url = $('site-url').value.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (!normalizeUrl(url)) { toast('That doesn’t look like a web address.'); return; }
  if (store.lib.sites.some((s) => normalizeUrl(s.url) === normalizeUrl(url))) { toast('You’re already watching that.'); return; }
  store.do({ type: 'add-site', site: { url, title: hostOf(url) } });
  $('site-url').value = '';
  toast(`Watching ${hostOf(url)}. First check tonight.`);
});
$('sites').addEventListener('click', (e) => {
  const li = e.target.closest('.site');
  if (li && e.target.closest('[data-act="clear-feed"]')) {
    $(`feed-${li.dataset.id}`).value = '';
    store.do({ type: 'site-feed', id: li.dataset.id, feed: '' });
    toast('Memex will look for a feed itself at the next check.');
    return;
  }
  if (!li || !e.target.closest('[data-act="unwatch"]')) return;
  const site = store.lib.sites.find((s) => s.id === li.dataset.id);
  store.do({ type: 'remove-site', id: site.id });
  toast(`Stopped watching ${site.title}.`, 'Undo', () => store.do({ type: 'add-site', site }));
});

$('sites').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = e.target.closest('.site').dataset.id;
  const input = $(`feed-${id}`);
  let feed = input.value.trim();
  if (feed && !/^https?:\/\//i.test(feed)) feed = `https://${feed}`;
  if (!feed || !normalizeUrl(feed) || !hostOf(feed).includes('.')) {
    $(`feed-error-${id}`).textContent = feed ? 'That doesn’t look like a web address.' : 'Paste the feed’s address first.';
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', `feed-error-${id}`);
    input.focus();
    return;
  }
  store.do({ type: 'site-feed', id, feed });
  toast('Got it. Memex will use that feed at the next check.');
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
  $('connect-go').textContent = 'Connecting…';
  try {
    await store.connect($('repo').value, $('token').value);
    $('token').value = '';
    toast(store.repoInfo?.private ? 'Connected. Your library is ready.' : 'Connected, but your repo is public. See the warning.');
    handleIncoming();
  } catch (err) {
    $('connect-error').textContent = err.message;
    $('connect-error').hidden = false;
  } finally {
    $('connect-go').disabled = false;
    $('connect-go').textContent = 'Connect';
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
    $('conn-state').innerHTML = `Connected to <b>${esc(store.config.repo)}</b>${store.repoInfo ? (store.repoInfo.private ? ' (private)' : ' — <b>public!</b>') : ''}.`;
    $('open-repo').href = `https://github.com/${store.config.repo}`;
  }
  const s = store.lib.settings;
  $('pickiness').value = s.minScore;
  $('pickiness-value').textContent = `${Math.round(s.minScore * 100)}%`;
  $('per-night').value = String(s.perNight);
  $('tag-admin').innerHTML = tagCounts(store.lib).map(([t, n]) => `<li data-tag="${esc(t)}"><span class="tag" style="--h:${hue(t)}">${esc(t)}</span><span class="n">${n} article${n === 1 ? '' : 's'}</span>
    <button type="button" class="mini" data-act="rename">Rename</button><button type="button" class="mini" data-act="delete">Delete</button></li>`).join('');
  syncScheme();
}
$('settings-btn').addEventListener('click', () => { renderSettings(); $('settings').showModal(); });
store.addEventListener('change', () => { if ($('settings').open) renderSettings(); });

$('copy-code').addEventListener('click', async () => {
  const code = `memex:${btoa(JSON.stringify({ repo: store.config.repo, token: store.config.token }))}`;
  // Settings is a modal dialog, which covers the page's toast, so confirm on the button itself.
  const btn = $('copy-code');
  try {
    await navigator.clipboard.writeText(code);
    btn.textContent = 'Copied ✓ Now paste it into the extension';
    clearTimeout(btn.resetTimer);
    btn.resetTimer = setTimeout(() => { btn.textContent = 'Copy code for the extension'; }, 4000);
  } catch { prompt('Copy this code into the extension:', code); }
});
$('disconnect').addEventListener('click', async () => {
  if (!confirm('Disconnect this browser from your library? Your library stays safe in your GitHub repo; you’ll need your token to connect again.')) return;
  $('settings').close();
  await store.disconnect();
});
$('pickiness').addEventListener('input', () => { $('pickiness-value').textContent = `${Math.round($('pickiness').value * 100)}%`; });
$('pickiness').addEventListener('change', () => store.do({ type: 'settings', patch: { minScore: Number($('pickiness').value) } }));
$('per-night').addEventListener('change', () => store.do({ type: 'settings', patch: { perNight: Number($('per-night').value) } }));
$('tag-admin').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!li || !act) return;
  const tag = li.dataset.tag;
  if (act === 'rename') {
    const to = cleanTag(prompt(`Rename “${tag}” to:`, tag) || '');
    if (to && to !== tag) store.do({ type: 'rename-tag', from: tag, to });
  } else if (confirm(`Delete the tag “${tag}”? The articles stay; they just lose this tag.`)) {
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
  $('scheme-system').textContent = `System (${darkQuery.matches ? 'dark' : 'light'})`;
}
$('scheme').addEventListener('change', (e) => { schemeMeta.content = e.target.value; localStorage.setItem('memex:scheme', JSON.stringify(e.target.value)); syncScheme(); });
darkQuery.addEventListener('change', syncScheme);

// iPhone and iPad: Safari has no install API, so show how to install by hand instead.
{
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches) {
    $('install-tip').hidden = false;
    $('install-field').hidden = false;
  }
}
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
$('bookmarklet').addEventListener('click', (e) => { e.preventDefault(); toast('Drag it to your bookmarks bar.'); });

// Arriving with something to save: the bookmarklet, the share menu (?url, ?title, ?text).
function handleIncoming() {
  const p = new URLSearchParams(location.search);
  const text = p.get('text') || '';
  const url = p.get('url') || text.match(/https?:\/\/\S+/)?.[0] || '';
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
  store.check();
}
addEventListener('visibilitychange', checkForChanges);
addEventListener('focus', checkForChanges);
setInterval(checkForChanges, CHECK_EVERY_MS);
$('sync').addEventListener('click', () => { if (store.sync.error) toast(store.sync.error, store.pending.length ? 'Try again' : '', () => store.flush()); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});

// ─── Start ─────────────────────────────────────────────────────────────────────────

ui.tab = ['discover', 'sites'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'library';
await store.init();
if (store.mode === 'none' && new URLSearchParams(location.search).has('demo')) store.startDemo();
render();
handleIncoming();
