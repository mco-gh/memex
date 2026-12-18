// An in-memory stand-in for the parts of GitHub's API Memex uses, for tests. Install it
// with installFakeGitHub() and every fetch to api.github.com is answered from memory.
import { utf8ToBase64 } from '../shared/lib.js';

export function installFakeGitHub({ repo = 'me/memex-data', files = {}, isPrivate = true, token = 'test-token' } = {}) {
  const store = new Map(Object.entries(files).map(([p, data]) => [p, { text: JSON.stringify(data), sha: Math.random().toString(16).slice(2) }]));
  const calls = [];
  let head = 1;   // the newest commit
  const realFetch = globalThis.fetch;
  const json = (status, body) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.hostname !== 'api.github.com') return realFetch(input, init);
    const method = (init.method || 'GET').toUpperCase();
    calls.push(`${method} ${url.pathname}`);
    if (init.headers?.Authorization !== `Bearer ${token}`) return json(401, { message: 'Bad credentials' });
    const base = `/repos/${repo}`;
    if (!url.pathname.startsWith(base)) return json(404, { message: 'Not Found' });
    const rest = url.pathname.slice(base.length);
    if (rest === '/commits/HEAD') {
      const etag = `"${head}"`;
      return init.headers['If-None-Match'] === etag ? new Response(null, { status: 304 }) : new Response(`commit${head}`, { headers: { ETag: etag } });
    }
    if (rest === '' && method === 'GET') return json(200, { private: isPrivate, default_branch: 'main', permissions: { push: true }, html_url: `https://github.com/${repo}` });
    if (rest.startsWith('/contents/')) {
      const path = decodeURIComponent(rest.slice('/contents/'.length));
      const file = store.get(path);
      if (method === 'GET') return file ? json(200, { sha: file.sha, size: file.text.length, encoding: 'base64', content: utf8ToBase64(file.text) }) : json(404, { message: 'Not Found' });
      if (method === 'PUT') {
        const body = JSON.parse(init.body);
        if ((file?.sha || undefined) !== (body.sha || undefined)) return json(409, { message: 'is at a different sha' });
        const text = new TextDecoder().decode(Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)));
        const sha = Math.random().toString(16).slice(2);
        store.set(path, { text, sha, message: body.message });
        head++;
        return json(200, { content: { sha } });
      }
    }
    if (rest.endsWith('/dispatches') && method === 'POST') return new Response(null, { status: 204 });
    if (rest.includes('/runs')) return json(200, { workflow_runs: [] });
    return json(404, { message: 'Not Found' });
  };
  return {
    calls,
    read: (path) => (store.has(path) ? JSON.parse(store.get(path).text) : null),
    message: (path) => store.get(path)?.message,
    /** Someone else (another device) commits in between. */
    write: (path, data) => { head++; store.set(path, { text: JSON.stringify(data), sha: Math.random().toString(16).slice(2) }); },
    uninstall: () => { globalThis.fetch = realFetch; },
  };
}
