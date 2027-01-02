import { APP_URL, cachedLibrary, canSave, commit, connect, disconnect, freshLibrary, getConfig, itemFromPage, parseCode, readTab, readText, suggested } from './common.js';
import { cleanTag, cleanTags, findItem, findSite, hostOf, normalizeUrl, tagCounts } from './shared/lib.js';
import { shareLink } from './shared/share.js';
import { summarize, SummaryError } from './shared/summarize.js';

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of ['connect', 'save', 'nope', 'menu']) $(s).hidden = s !== id; };
const hue = (text) => { let h = 0; for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };

$('open-app').href = APP_URL;
$('setup-link').href = APP_URL;

let tab, page, reading, lib, existing, tags = [], picks = [];
let written;   // the summary on show, to keep with the article

// ─── Connect ───────────────────────────────────────────────────────────────────────

$('connect-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const config = parseCode($('code').value);
  $('connect-error').hidden = true;
  if (!config) { $('connect-error').textContent = 'That isn’t a Memex code. Copy it again from Settings in the Memex app.'; $('connect-error').hidden = false; return; }
  const btn = e.submitter;
  btn.disabled = true;
  btn.textContent = 'Connecting…';
  try {
    await connect(config);
    await start();
  } catch (err) {
    $('connect-error').textContent = err.message;
    $('connect-error').hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Connect';
  }
});

// ─── Tags ──────────────────────────────────────────────────────────────────────────

function renderTags() {
  const box = $('tags');
  box.querySelectorAll('.tag').forEach((el) => el.remove());
  for (const t of tags) {
    const el = document.createElement('span');
    el.className = 'tag';
    el.style.setProperty('--h', hue(t));
    el.textContent = t;
    const x = document.createElement('button');
    x.type = 'button';
    x.textContent = '×';
    x.setAttribute('aria-label', `Remove ${t}`);
    x.onclick = () => { tags = tags.filter((y) => y !== t); renderTags(); };
    el.append(x);
    box.insertBefore(el, $('tag-input'));
  }
  // Your most used tags, one click to add.
  const typed = cleanTag($('tag-input').value);
  const quick = tagCounts(lib).map(([t]) => t).filter((t) => !tags.includes(t) && (!typed || t.includes(typed))).slice(0, 10);
  $('quick-tags').replaceChildren(...quick.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tag';
    b.style.setProperty('--h', hue(t));
    b.textContent = `+ ${t}`;
    b.onclick = () => { tags = cleanTags([...tags, t]); $('tag-input').value = ''; renderTags(); $('tag-input').focus(); };
    return b;
  }));
}
function addTyped() {
  const parts = $('tag-input').value.split(',').map(cleanTag).filter(Boolean);
  $('tag-input').value = '';
  if (parts.length) tags = cleanTags([...tags, ...parts]);
  renderTags();
}
$('tag-input').addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ',') && e.target.value.trim()) { e.preventDefault(); addTyped(); }
  else if (e.key === 'Enter' && !e.target.value.trim()) { e.preventDefault(); save(); }
  else if (e.key === 'Backspace' && !e.target.value && tags.length) { tags.pop(); renderTags(); }
});
$('tag-input').addEventListener('input', renderTags);
$('tags').addEventListener('click', (e) => { if (e.target === $('tags')) $('tag-input').focus(); });

// ─── Save ──────────────────────────────────────────────────────────────────────────

function renderPage() {
  existing = findItem(lib, page.url);
  $('saved-status').hidden = !existing;
  if (existing) $('saved-status').textContent = `✓ In your library since ${new Date(existing.addedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  $('save-btn').textContent = existing ? 'Save changes' : 'Add to Memex';
  $('remove').hidden = !existing;

  // An article Discover suggests, that you haven't saved: turn it down from here too.
  const key = normalizeUrl(page.url);
  const dismissed = lib.dismissed.includes(key);
  const pick = picks.find((p) => p.key === key);
  $('suggested').hidden = !!existing || !pick;
  $('suggested-text').textContent = dismissed ? 'Removed from Discover.' : pick?.subscribed ? '📬 From your subscriptions' : '✨ Memex suggested this';
  $('dismiss-btn').textContent = dismissed ? 'Undo' : 'Remove';

  const site = findSite(lib, page.url);
  const host = hostOf(page.url);
  $('watch-text').innerHTML = '';
  if (site) $('everything').checked = !!site.everything;   // if not, leave it as you ticked it
  $('watch-text').append(!site ? `📡 Get new articles from ${host}` : site.everything ? `📬 Subscribed to ${site.title || host}` : `📡 Watching ${site.title || host} for new articles`);
  nameWatchButton(site);
  $('watch-btn').dataset.siteId = site?.id || '';
}

function nameWatchButton(site) {
  $('watch-btn').textContent = site ? 'Stop' : $('everything').checked ? 'Subscribe' : 'Watch this site';
}

async function save() {
  addTyped();
  const btn = $('save-btn');
  btn.disabled = true;
  btn.textContent = 'Saving…';
  $('save-error').hidden = true;
  const title = $('title').value.trim();
  const note = $('note').value.trim();
  try {
    const op = existing
      ? { type: 'update-item', id: existing.id, patch: { title: title || existing.title, tags, note } }
      : { type: 'add-item', item: itemFromPage(page, { tags, note, title, aiSummary: written }) };
    lib = await commit([op]);
    await forgetDraft();
    $('suggested').hidden = true;
    btn.textContent = existing ? 'Saved ✓' : 'Added ✓';
    // Close by itself, unless the site isn't watched yet: then stay, so you can watch it.
    if (findSite(lib, page.url)) setTimeout(() => window.close(), 900);
    else { existing = findItem(lib, page.url); $('saved-status').hidden = false; $('saved-status').textContent = '✓ Added to your library'; $('remove').hidden = false; setTimeout(() => { btn.disabled = false; btn.textContent = 'Save changes'; }, 1200); }
  } catch (e) {
    $('save-error').textContent = e.message;
    $('save-error').hidden = false;
    btn.disabled = false;
    btn.textContent = existing ? 'Save changes' : 'Add to Memex';
  }
}
$('save-btn').addEventListener('click', save);

// Shares what's here as it stands, and saves nothing. The share menu can close the popup, so
// what you typed is kept for when you open it on this page again.
$('share-btn').addEventListener('click', async () => {
  const btn = $('share-btn');
  addTyped();
  const title = $('title').value.trim();
  await chrome.storage.local.set({ draft: { url: tab.url, savedAt: existing?.updatedAt, title, tags, note: $('note').value } });
  const result = await shareLink({ title, url: page.url });
  btn.textContent = { copied: 'Copied ✓', failed: 'Couldn’t share' }[result] ?? 'Share';
});

/** What you typed on this page before sharing it, unless the article was saved some other way since. */
async function readDraft() {
  const { draft } = await chrome.storage.local.get('draft');
  return draft?.url === tab.url && draft.savedAt === existing?.updatedAt ? draft : null;
}
const forgetDraft = () => chrome.storage.local.set({ draft: null });

// ─── Summarize ─────────────────────────────────────────────────────────────────────

const SUMMARY_ERRORS = {
  key: () => 'Anthropic didn’t accept that key. Check it and paste it again.',
  rate: () => 'Too many requests at once. Wait a minute and try again.',
  credit: () => 'Your Anthropic account is out of credit. Add some in the Claude Console, then try again.',
  rejected: ({ why }) => `Anthropic turned the request down: ${why}`,
  network: () => 'Can’t reach Anthropic. Check your connection and try again.',
  status: ({ status }) => `Anthropic had a problem (error ${status}). Try again in a moment.`,
  declined: () => 'Claude declined to summarize this page.',
  reply: () => 'Claude’s answer didn’t come through properly. Try again.',
};
const claudeKey = async () => (await chrome.storage.local.get('claudeKey')).claudeKey || '';

/** Shows one state of the summary: whatever isn't given is hidden. */
function showSummary({ note = '', text = '', points = [], error = '', askKey = false }) {
  $('sum-note').textContent = note;
  $('sum-note').hidden = !note;
  $('sum-text').textContent = text;
  $('sum-points').replaceChildren(...points.map((p) => Object.assign(document.createElement('li'), { textContent: p })));
  $('sum-result').hidden = !text;
  $('sum-error').textContent = error;
  $('sum-error').hidden = !error;
  $('key-form').hidden = !askKey;
  $('summary').hidden = !(note || text || error || askKey);
  if (!$('summary').hidden) $('summary').scrollIntoView({ block: 'nearest' });   // its button is at the bottom
  if (askKey) $('claude-key').focus();
}
function showResult({ basis, summary, points }) {
  if (basis !== 'none') written = { text: summary, points, ...(basis === 'opening' ? { opening: true } : {}) };
  if (basis === 'none') showSummary({ note: 'There’s no article here that Claude could summarize.' });
  else showSummary({ text: summary, points, note: basis === 'opening' ? 'Only the opening of this article could be read, so this covers just that.' : '' });
}

// The popup closes when you click away, so the last summary is kept until you quit the browser.
// Failing that, the one saved with the article.
async function keptSummary() {
  const { summary } = await chrome.storage.session?.get('summary') ?? {};
  if (summary?.url === tab.url) return summary.result;
  const saved = existing?.aiSummary;
  return saved && !saved.opening ? { basis: 'article', summary: saved.text, points: saved.points } : null;
}

/** An article already in your library gets its summary right away; a new one, when you add it. */
async function saveSummary() {
  if (!existing || !written || JSON.stringify(existing.aiSummary) === JSON.stringify(written)) return;
  try {
    lib = await commit([{ type: 'save-summary', id: existing.id, aiSummary: written }]);
    existing = findItem(lib, page.url);
  } catch (e) {
    $('save-error').textContent = `Couldn’t save the summary: ${e.message}`;
    $('save-error').hidden = false;
  }
}

async function writeSummary() {
  const key = await claudeKey();
  if (!key) { showSummary({ askKey: true }); return; }
  const btn = $('sum-btn');
  const { url } = tab;
  btn.disabled = true;
  showSummary({ note: 'Reading the page…' });
  try {
    const [text, { url: address, title }] = await Promise.all([readText(tab), reading]);
    const result = await summarize({ url: address, title, text }, { key });
    if (result.basis !== 'none') await chrome.storage.session?.set({ summary: { url, result } });
    showResult(result);
    await saveSummary();
  } catch (e) {
    showSummary({ error: e instanceof SummaryError ? SUMMARY_ERRORS[e.code](e.vars) : e.message, askKey: e.code === 'key' });
  } finally {
    btn.disabled = false;
  }
}
$('sum-btn').addEventListener('click', writeSummary);
$('key-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = $('claude-key').value.trim();
  if (!key) return;
  await chrome.storage.local.set({ claudeKey: key });
  $('claude-key').value = '';
  writeSummary();
});
$('forget-key').addEventListener('click', async () => {
  await chrome.storage.local.set({ claudeKey: '' });
  $('key-row').hidden = true;
});

$('remove').addEventListener('click', async () => {
  try {
    lib = await commit([{ type: 'delete-item', id: existing.id }]);
    await forgetDraft();
    $('note').value = '';
    tags = [];
    renderTags();
    renderPage();
  } catch (e) {
    $('save-error').textContent = e.message;
    $('save-error').hidden = false;
  }
});
$('dismiss-btn').addEventListener('click', async () => {
  const btn = $('dismiss-btn');
  const url = normalizeUrl(page.url);
  btn.disabled = true;
  $('save-error').hidden = true;
  try {
    lib = await commit([{ type: lib.dismissed.includes(url) ? 'undismiss' : 'dismiss', url }]);
    renderPage();
  } catch (e) {
    $('save-error').textContent = e.message;
    $('save-error').hidden = false;
  } finally {
    btn.disabled = false;
  }
});
$('watch-btn').addEventListener('click', async () => {
  const btn = $('watch-btn');
  const id = btn.dataset.siteId;
  btn.disabled = true;
  try {
    if (!id) page = await reading;   // its feeds, if you were quicker than the page
    const { origin, hostname } = new URL(page.url);
    lib = await commit([id ? { type: 'remove-site', id } : { type: 'add-site', site: { url: origin, title: page.site || hostname.replace(/^www\./, ''), feeds: page.feeds, everything: $('everything').checked } }]);
    if (id) $('everything').checked = false;
    renderPage();
  } catch (e) {
    $('save-error').textContent = e.message;
    $('save-error').hidden = false;
  } finally {
    btn.disabled = false;
  }
});

// Before you watch a site this only sets what the button will do. After, it changes at once.
$('everything').addEventListener('change', async () => {
  const box = $('everything');
  const id = $('watch-btn').dataset.siteId;
  if (!id) { nameWatchButton(); return; }
  box.disabled = true;
  $('save-error').hidden = true;
  try {
    lib = await commit([{ type: 'site-mode', id, everything: box.checked }]);
  } catch (e) {
    $('save-error').textContent = e.message;
    $('save-error').hidden = false;
  } finally {
    box.disabled = false;
    renderPage();
  }
});

// ─── Settings ──────────────────────────────────────────────────────────────────────

$('menu-btn').addEventListener('click', async () => {
  $('repo-name').textContent = (await getConfig())?.repo || '';
  const key = await claudeKey();
  $('key-row').hidden = !key;
  $('key-end').textContent = key.slice(-4);
  const commands = await Promise.resolve(chrome.commands?.getAll?.()).catch(() => []) || [];
  const shortcut = commands.find((c) => c.name === '_execute_action')?.shortcut;
  if (shortcut) $('shortcut').textContent = shortcut;
  show('menu');
});
$('back').addEventListener('click', start);
$('disconnect').addEventListener('click', async () => {
  await disconnect();
  await chrome.storage.session?.clear();
  start();
});

// ─── Start ─────────────────────────────────────────────────────────────────────────

async function start() {
  const config = await getConfig();
  $('menu-btn').hidden = !config;
  if (!config) { show('connect'); $('code').focus(); return; }
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!canSave(tab?.url)) { show('nope'); return; }
  [lib, picks] = await Promise.all([cachedLibrary(), suggested()]);
  page = { url: tab.url, title: tab.title || '' };
  reading = readTab(tab);
  show('save');
  $('title').value = page.title;
  const site = hostOf(page.url);
  $('site').textContent = site;
  $('fav').textContent = site[0]?.toUpperCase() || '?';
  $('fav').style.setProperty('--h', hue(site));
  renderPage();
  if (existing) { tags = [...existing.tags]; $('note').value = existing.note; $('title').value = existing.title; }
  const draft = await readDraft();
  if (draft) { tags = [...draft.tags]; $('note').value = draft.note; $('title').value = draft.title || page.title; }
  renderTags();
  $('tag-input').focus();
  written = undefined;
  const kept = await keptSummary();
  if (kept) showResult(kept); else showSummary({});

  // Meanwhile the page itself is being read. Check GitHub for the latest library too.
  const [captured, fresh, newest] = await Promise.all([reading, freshLibrary().catch(() => null), suggested(true).catch(() => null)]);
  page = captured;
  if (newest) picks = newest;
  if (page.site) $('site').textContent = page.site;
  if (!existing && !draft && document.activeElement !== $('title')) $('title').value = page.title;
  if (fresh) {
    lib = fresh;
    const wasSaved = !!existing;
    renderPage();
    if (existing && !wasSaved) { tags = [...existing.tags]; $('note').value = existing.note; $('title').value = existing.title; }
    renderTags();
  }
}

start();
