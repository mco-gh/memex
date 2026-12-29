import { APP_URL, cachedLibrary, canSave, commit, connect, disconnect, freshLibrary, getConfig, itemFromPage, parseCode, readTab } from './common.js';
import { cleanTag, cleanTags, findItem, findSite, hostOf, tagCounts } from './shared/lib.js';
import { shareLink } from './shared/share.js';

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of ['connect', 'save', 'nope', 'menu']) $(s).hidden = s !== id; };
const hue = (text) => { let h = 0; for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };

$('open-app').href = APP_URL;
$('setup-link').href = APP_URL;

let tab, page, reading, lib, existing, tags = [];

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

  const site = findSite(lib, page.url);
  const host = hostOf(page.url);
  $('watch-text').innerHTML = '';
  $('watch-text').append(site ? `📡 Watching ${site.title || host} for new articles` : `📡 Get suggestions from ${host}`);
  $('watch-btn').textContent = site ? 'Stop' : 'Watch this site';
  $('watch-btn').dataset.siteId = site?.id || '';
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
      : { type: 'add-item', item: itemFromPage(page, { tags, note, title }) };
    lib = await commit([op]);
    await forgetDraft();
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
  btn.textContent = { copied: 'Link copied ✓', failed: 'Couldn’t share' }[result] ?? 'Share';
});

/** What you typed on this page before sharing it, unless the article was saved some other way since. */
async function readDraft() {
  const { draft } = await chrome.storage.local.get('draft');
  return draft?.url === tab.url && draft.savedAt === existing?.updatedAt ? draft : null;
}
const forgetDraft = () => chrome.storage.local.set({ draft: null });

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
$('watch-btn').addEventListener('click', async () => {
  const btn = $('watch-btn');
  const id = btn.dataset.siteId;
  btn.disabled = true;
  try {
    if (!id) page = await reading;   // its feeds, if you were quicker than the page
    const { origin, hostname } = new URL(page.url);
    lib = await commit([id ? { type: 'remove-site', id } : { type: 'add-site', site: { url: origin, title: page.site || hostname.replace(/^www\./, ''), feeds: page.feeds } }]);
    renderPage();
  } catch (e) {
    $('save-error').textContent = e.message;
    $('save-error').hidden = false;
  } finally {
    btn.disabled = false;
  }
});

// ─── Settings ──────────────────────────────────────────────────────────────────────

$('menu-btn').addEventListener('click', async () => {
  $('repo-name').textContent = (await getConfig())?.repo || '';
  const commands = await Promise.resolve(chrome.commands?.getAll?.()).catch(() => []) || [];
  const shortcut = commands.find((c) => c.name === '_execute_action')?.shortcut;
  if (shortcut) $('shortcut').textContent = shortcut;
  show('menu');
});
$('back').addEventListener('click', start);
$('disconnect').addEventListener('click', async () => {
  await disconnect();
  start();
});

// ─── Start ─────────────────────────────────────────────────────────────────────────

async function start() {
  const config = await getConfig();
  $('menu-btn').hidden = !config;
  if (!config) { show('connect'); $('code').focus(); return; }
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!canSave(tab?.url)) { show('nope'); return; }
  lib = await cachedLibrary();
  page = { url: tab.url, title: tab.title || '' };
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

  // Read the page itself, and check GitHub for the latest library, at the same time.
  reading = readTab(tab);
  const [captured, fresh] = await Promise.all([reading, freshLibrary().catch(() => null)]);
  page = captured;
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
