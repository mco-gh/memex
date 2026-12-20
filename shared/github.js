// Talks to your private library repo through GitHub's REST API, straight from the
// browser or the extension. GitHub is the only place your data goes.
import { LIBRARY_PATH, WORKFLOW, applyOp, base64ToUtf8, describeOps, emptyLibrary, normalizeLibrary, utf8ToBase64 } from './lib.js';

const API = 'https://api.github.com';

/** The message is in English. `code` and `vars` say the same thing to the web app, which has
    the text in other languages under github.<code> in languages/. */
export class GitHubError extends Error {
  constructor(message, status, code, vars) { super(message); Object.assign(this, { status, code, vars }); }
}

/** "you/memex-data", "https://github.com/you/memex-data" or "github.com/you/memex-data.git" → "you/memex-data" */
export function parseRepo(text) {
  const m = String(text || '').trim().replace(/\.git$/, '').match(/(?:github\.com[/:])?([\w.-]+)\/([\w.-]+)\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

export class Library {
  /** @param {{repo: string, token: string}} config */
  constructor({ repo, token }) {
    this.repo = parseRepo(repo);
    this.token = String(token || '').trim();
    if (!this.repo) throw new GitHubError('That doesn’t look like a repository. Use the form owner/name, like “you/memex-data”.', undefined, 'repo');
    if (!this.token) throw new GitHubError('Paste your access token.', undefined, 'token');
  }

  async request(path, { method = 'GET', body, accept = 'application/vnd.github+json' } = {}) {
    let res;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        cache: 'no-store',
        headers: {
          Accept: accept,
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new GitHubError('Can’t reach GitHub. Check your connection.', 0, 'unreachable');
    }
    if (res.ok) return res.status === 204 ? null : res.json();
    let detail = '';
    try { detail = (await res.json()).message || ''; } catch {}
    throw explain(res.status, detail, this.repo);
  }

  /** Checks the token can see the repo; returns {private, branch, canWrite}. */
  async check() {
    const info = await this.request(`/repos/${this.repo}`);
    return {
      private: info.private,
      branch: info.default_branch,
      canWrite: info.permissions ? !!info.permissions.push : true,
      url: info.html_url,
    };
  }

  /**
   * The repo's newest commit: {sha, etag}, or null if it's still the one `etag` came with.
   * GitHub doesn't count the "still the same" answers against the rate limit.
   */
  async head(etag) {
    let res;
    try {
      res = await fetch(`${API}/repos/${this.repo}/commits/HEAD`, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github.sha', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(etag ? { 'If-None-Match': etag } : {}) },
      });
    } catch {
      throw new GitHubError('Can’t reach GitHub. Check your connection.', 0, 'unreachable');
    }
    if (res.status === 304) return null;
    if (!res.ok) throw explain(res.status, '', this.repo);
    return { sha: (await res.text()).trim(), etag: res.headers.get('ETag') };
  }

  /** A JSON file and its version (sha), or null if it doesn't exist. Handles files over 1 MB. `ref`: as of that commit. */
  async readJSON(path, ref) {
    let meta;
    try {
      meta = await this.request(`/repos/${this.repo}/contents/${encodePath(path)}${ref ? `?ref=${ref}` : ''}`);
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
    let text;
    if (meta.encoding === 'base64' && meta.content) text = base64ToUtf8(meta.content);
    else if (meta.size === 0) text = '';
    else text = base64ToUtf8((await this.request(`/repos/${this.repo}/git/blobs/${meta.sha}`)).content);
    let data = null;
    try { data = text.trim() ? JSON.parse(text) : null; } catch { throw new GitHubError(`${path} in your repo isn’t valid JSON. Fix or delete it on GitHub.`, undefined, 'badJSON', { path }); }
    return { data, sha: meta.sha };
  }

  async writeJSON(path, data, sha, message) {
    const res = await this.request(`/repos/${this.repo}/contents/${encodePath(path)}`, {
      method: 'PUT',
      body: { message, content: utf8ToBase64(`${JSON.stringify(data, null, 1)}\n`), ...(sha ? { sha } : {}) },
    });
    return res.content.sha;
  }

  /** Your library, filled in with defaults; a fresh one if the repo doesn't have it yet. */
  async readLibrary(ref) {
    const file = await this.readJSON(LIBRARY_PATH, ref);
    return { library: normalizeLibrary(file?.data), sha: file?.sha || null, exists: !!file };
  }

  /**
   * Applies changes to the newest copy of library.json and commits them. If something
   * else committed in between (the extension, another device), GitHub refuses the stale
   * version; read again and re-apply, a few times.
   */
  async commit(ops, message = describeOps(ops)) {
    for (let attempt = 0; ; attempt++) {
      const { library, sha } = await this.readLibrary();
      for (const op of ops) applyOp(library, op);
      try {
        const newSha = await this.writeJSON(LIBRARY_PATH, library, sha, message);
        return { library, sha: newSha };
      } catch (e) {
        if ((e.status === 409 || e.status === 422) && attempt < 4) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        throw e;
      }
    }
  }

  async createLibrary() {
    return this.writeJSON(LIBRARY_PATH, emptyLibrary(), null, 'Start a Memex library');
  }

  /** Starts the discovery workflow now instead of waiting for tonight. Needs Actions: write. */
  async runDiscovery() {
    const { branch } = await this.check();
    await this.request(`/repos/${this.repo}/actions/workflows/${WORKFLOW}/dispatches`, { method: 'POST', body: { ref: branch } });
  }

  /** The most recent discovery run: {status, conclusion, createdAt, url}, or null. */
  async lastRun() {
    try {
      const res = await this.request(`/repos/${this.repo}/actions/workflows/${WORKFLOW}/runs?per_page=1`);
      const run = res.workflow_runs?.[0];
      return run ? { status: run.status, conclusion: run.conclusion, createdAt: run.created_at, url: run.html_url } : null;
    } catch {
      return null;
    }
  }
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function explain(status, detail, repo) {
  const error = (code, message) => new GitHubError(message, status, code, { repo, detail: detail || `error ${status}` });
  if (status === 401) return error('badToken', 'GitHub didn’t accept that token. It may be mistyped, expired or revoked. Make a new one.');
  if (status === 403 && /rate limit/i.test(detail)) return error('rateLimit', 'GitHub’s rate limit was reached. Try again in a few minutes.');
  if (status === 403 && /Resource not accessible/i.test(detail)) return error('notAllowed', `Your token isn’t allowed to do that in ${repo}. Check its permissions (Contents: read and write; Actions: read and write to run discovery from here).`);
  if (status === 404) return error('notFound', `Can’t find ${repo}. Check the name, and that your token was given access to it (Repository access → Only select repositories).`);
  if (status === 409 || status === 422) return error('conflict', 'The library changed while saving. Try again.');
  return error('other', `GitHub said: ${detail || `error ${status}`}`);
}
