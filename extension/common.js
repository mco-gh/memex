// What the popup and the background script share: your connection, a cached copy of
// your library (so the popup opens instantly), and saving.
import { Library } from './shared/github.js';
import { BOT_DIR, hostOf, makeItem, normalizeLibrary } from './shared/lib.js';
import { capturePage, captureText } from './capture.js';

export const APP_URL = 'https://mco.dev/memex/';

export async function getConfig() {
  const { config } = await chrome.storage.local.get('config');
  return config?.repo && config?.token ? config : null;
}

/** The code from the app's Settings: "memex:" + base64 of {repo, token}. */
export function parseCode(code) {
  const m = String(code || '').trim().match(/^memex:([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  try {
    const { repo, token } = JSON.parse(atob(m[1]));
    return repo && token ? { repo, token } : null;
  } catch {
    return null;
  }
}

export async function connect(config) {
  const api = new Library(config);
  const info = await api.check();
  if (!info.canWrite) throw new Error('That token can’t write to the repo. Give it Contents: Read and write.');
  const { library, exists } = await api.readLibrary();
  if (!exists) await api.createLibrary();
  await chrome.storage.local.set({ config: { repo: api.repo, token: api.token }, library });
  return library;
}

export async function disconnect() {
  await chrome.storage.local.clear();
}

export async function cachedLibrary() {
  const { library } = await chrome.storage.local.get('library');
  return normalizeLibrary(library);
}

export async function freshLibrary() {
  const config = await getConfig();
  if (!config) return null;
  const { library } = await new Library(config).readLibrary();
  await chrome.storage.local.set({ library });
  return library;
}

/** Tonight's suggestions, as last read: [{key, subscribed}]. Pass true to read them again. */
export async function suggested(fresh = false) {
  if (!fresh) return (await chrome.storage.local.get('picks')).picks ?? [];
  const file = await new Library(await getConfig()).readJSON(`${BOT_DIR}/suggestions.json`);
  const picks = (file?.data?.items ?? []).map((s) => ({ key: s.key, subscribed: !!s.subscribed }));
  await chrome.storage.local.set({ picks });
  return picks;
}

export async function commit(ops) {
  const config = await getConfig();
  if (!config) throw new Error('Connect the extension to your library first.');
  const { library } = await new Library(config).commit(ops);
  await chrome.storage.local.set({ library });
  return library;
}

/** Reads the page in a tab; falls back to its address and title where pages can't be read. */
export async function readTab(tab) {
  const base = { url: tab.url || '', title: tab.title || '' };
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: capturePage });
    return { ...base, ...result, title: result.title || base.title };
  } catch {
    return base;
  }
}

/** The text of the article in a tab, or '' where pages can't be read (a PDF, say). */
export async function readText(tab) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: captureText });
    return result || '';
  } catch {
    return '';
  }
}

export function itemFromPage(page, { tags = [], note = '', title, aiSummary } = {}) {
  return makeItem({
    url: page.url,
    title: title || page.title,
    description: page.description,
    excerpt: page.excerpt,
    image: page.image,
    site: page.site || hostOf(page.url),
    author: page.author,
    published: page.published,
    tags,
    note: note || (page.selection ? `“${page.selection}”` : ''),
    via: 'extension',
    aiSummary,
  });
}

export const canSave = (url) => /^https?:\/\//.test(url || '') && !/^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|addons\.mozilla\.org)/.test(url);
