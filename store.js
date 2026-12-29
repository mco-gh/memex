// The app's copy of your library. Changes show up at once and are committed to your
// GitHub repo a moment later (in one commit if you make several quickly). Offline, they
// wait in this browser and go out when you're back. A copy of everything is kept in
// IndexedDB so the app opens instantly.
import { GitHubError, Library } from './shared/github.js';
import { BOT_DIR, applyOp, normalizeLibrary } from './shared/lib.js';
import { makeDemo } from './demo.js';

const CONFIG_KEY = 'memex:config';
export const PUBLIC_OK_KEY = 'memex:public-ok';   // the repo you said is public on purpose; forgotten once it's private again
const BOT_FILES = ['suggestions', 'status', 'sites', 'items', 'vectors'];

// ─── A tiny IndexedDB key-value store ──────────────────────────────────────────────
const db = new Promise((resolve, reject) => {
  const req = indexedDB.open('memex', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function idb(mode, fn) {
  const tx = (await db).transaction('kv', mode);
  const req = fn(tx.objectStore('kv'));
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(req?.result); tx.onerror = () => reject(tx.error); });
}
const kvGet = (key) => idb('readonly', (s) => s.get(key)).catch(() => undefined);
const kvSet = (key, value) => idb('readwrite', (s) => s.put(value, key)).catch(() => {});
const kvClear = () => idb('readwrite', (s) => s.clear()).catch(() => {});

export class Store extends EventTarget {
  mode = 'none';            // 'none' (not set up), 'demo' or 'github'
  config = null;            // { repo, token }
  base = normalizeLibrary(null);   // library.json as last read from GitHub
  sha = null;
  pending = [];             // changes not yet committed
  lib = normalizeLibrary(null);    // base + pending: what you see
  bot = {};                 // the nightly job's files from .memex/
  repoInfo = null;          // { private, branch, url }
  sync = { state: 'idle', error: null };   // idle | saving | ok | offline | error
  #timer = 0;
  #saving = false;
  #commits = 0;             // how many times this window has saved
  #head = null;             // the repo's commit that base and bot come from: { sha, etag }
  #checking = false;

  get api() { return this.config ? new Library(this.config) : null; }

  emit() { this.dispatchEvent(new Event('change')); }

  async init() {
    // Memex was called Reader at first: carry over a connection saved under the old name.
    for (const old of ['reader:config', 'reader:scheme']) {
      const v = localStorage.getItem(old);
      if (v !== null && localStorage.getItem(old.replace('reader:', 'memex:')) === null) localStorage.setItem(old.replace('reader:', 'memex:'), v);
      localStorage.removeItem(old);
    }
    try { this.config = JSON.parse(localStorage.getItem(CONFIG_KEY)); } catch {}
    if (!this.config?.repo) return;
    this.mode = 'github';
    const cache = await kvGet('cache');
    if (cache?.repo === this.config.repo) Object.assign(this, { base: normalizeLibrary(cache.base), sha: cache.sha, bot: cache.bot || {}, repoInfo: cache.repoInfo || null });
    this.pending = (await kvGet('pending')) || [];
    this.#recompute();
    this.emit();
    addEventListener('online', () => this.flush());
    this.refresh().catch(() => {});
  }

  async connect(repo, token) {
    const api = new Library({ repo, token });
    const info = await api.check();
    if (!info.canWrite) throw new GitHubError('That token can read the repo but not write to it. Give it Contents: Read and write.', undefined, 'readOnly');
    const lib = await api.readLibrary();
    if (!lib.exists) await api.createLibrary();
    this.config = { repo: api.repo, token: api.token };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
    this.mode = 'github';
    this.repoInfo = info;
    this.pending = [];
    this.#head = null;
    await kvSet('pending', []);
    await this.refresh();
  }

  async disconnect() {
    localStorage.removeItem(CONFIG_KEY);
    localStorage.removeItem(PUBLIC_OK_KEY);
    await kvClear();
    Object.assign(this, { mode: 'none', config: null, base: normalizeLibrary(null), sha: null, pending: [], bot: {}, repoInfo: null });
    this.#recompute();
    this.emit();
  }

  startDemo() {
    this.mode = 'demo';
    const { library, bot } = makeDemo();
    this.base = normalizeLibrary(library);
    this.bot = bot;
    this.pending = [];
    this.#recompute();
    this.emit();
  }

  /** Reads everything fresh from GitHub. */
  async refresh() {
    if (this.mode !== 'github') return;
    const api = this.api;
    try {
      if (this.pending.length) await this.flush();
      const commits = this.#commits;
      const head = await api.head();
      const [info, lib, ...bot] = await Promise.all([
        api.check(),
        api.readLibrary(head.sha),
        ...BOT_FILES.map((name) => api.readJSON(`${BOT_DIR}/${name}.json`, head.sha).then((f) => f?.data ?? null)),
      ]);
      if (info.private) localStorage.removeItem(PUBLIC_OK_KEY);
      this.repoInfo = info;
      if (this.mode !== 'github' || api.repo !== this.config.repo) return;   // disconnected meanwhile
      this.#head = null;
      // If you changed something while this was being read, what was read is already old:
      // keep what you see, and the next check reads again.
      if (commits === this.#commits && !this.#saving) {
        this.base = lib.library;
        this.sha = lib.sha;
        this.#head = head;
      }
      this.bot = Object.fromEntries(BOT_FILES.map((name, i) => [name, bot[i]]));
      this.#recompute();
      if (this.sync.state === 'offline' || this.sync.state === 'error') this.sync = { state: 'idle', error: null };
      await kvSet('cache', { repo: this.config.repo, base: this.base, sha: this.sha, bot: this.bot, repoInfo: this.repoInfo });
    } catch (e) {
      this.sync = { state: e.status === 0 ? 'offline' : 'error', error: e };
      throw e;
    } finally {
      this.emit();
    }
  }

  /** Reads everything again only if something was saved elsewhere: the extension, another device, the nightly job. */
  async check() {
    if (this.mode !== 'github' || this.#checking || this.#saving || this.pending.length) return;
    this.#checking = true;
    try {
      const head = this.#head && await this.api.head(this.#head.etag);
      if (this.#head && (!head || head.sha === this.#head.sha) && this.sync.state !== 'offline') return;
      await this.refresh();
    } catch {
      // Offline, or GitHub is having a moment: the next check will tell.
    } finally {
      this.#checking = false;
    }
  }

  /** Whether the repo is private can change without a commit, so check() doesn't notice. */
  async checkAccess() {
    if (this.mode !== 'github') return;
    const api = this.api;
    const info = await api.check().catch(() => null);
    if (!info || this.config?.repo !== api.repo || info.private === this.repoInfo?.private) return;
    if (info.private) localStorage.removeItem(PUBLIC_OK_KEY);
    this.repoInfo = info;
    this.emit();
  }

  /** Makes a change now and saves it to GitHub shortly. */
  do(...ops) {
    if (this.mode === 'demo') {
      for (const op of ops) applyOp(this.base, op);
      this.#recompute();
      this.emit();
      return;
    }
    this.pending.push(...ops);
    this.#recompute();
    // Shown only once it's safe in this browser: closing the page right after can't lose it.
    kvSet('pending', this.pending).then(() => this.emit());
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), 600);
  }

  async flush() {
    if (this.mode !== 'github' || this.#saving || !this.pending.length) return;
    this.#saving = true;
    const ops = this.pending.slice();
    this.sync = { state: 'saving', error: null };
    this.emit();
    try {
      const { library, sha } = await this.api.commit(ops);
      this.base = library;
      this.sha = sha;
      this.#commits++;
      this.pending = this.pending.slice(ops.length);
      this.sync = { state: 'ok', error: null };
      setTimeout(() => { if (this.sync.state === 'ok') { this.sync = { state: 'idle', error: null }; this.emit(); } }, 2500);
      await kvSet('pending', this.pending);
      await kvSet('cache', { repo: this.config.repo, base: this.base, sha: this.sha, bot: this.bot, repoInfo: this.repoInfo });
    } catch (e) {
      this.sync = { state: e.status === 0 ? 'offline' : 'error', error: e };
    } finally {
      this.#saving = false;
      this.#recompute();
      this.emit();
      if (this.pending.length && this.sync.state === 'ok') this.flush();
    }
  }

  #recompute() {
    const lib = structuredClone(this.base);
    for (const op of this.pending) {
      try { applyOp(lib, op); } catch {}
    }
    this.lib = lib;
  }
}
