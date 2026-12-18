// Lets the extension popup run in an ordinary tab for testing: a stand-in for the
// chrome.* APIs it uses, and the fake GitHub. Open /memex/dist/chrome/harness.html
// (made by: sed 's#<script type="module" src="popup.js">#<script type="module" src="../../test/popup-stub.js"></script>&#' popup.html > harness.html)
import { installFakeGitHub } from './fake-github.js';
import { emptyLibrary, applyOp, makeItem } from '../shared/lib.js';
import { demoLibrary } from '../demo.js';

// ?scene: already connected, with the sample library, on a made-up article (for the
// store screenshots). Otherwise: not connected, with a one-item library.
const scene = new URLSearchParams(location.search).has('scene');
const lib = scene ? structuredClone(demoLibrary) : emptyLibrary();
if (!scene) applyOp(lib, { type: 'add-item', item: makeItem({ url: 'https://example.com/old', title: 'Old one', tags: ['design', 'cities'] }) });
window.fakeGitHub = installFakeGitHub({ files: { 'library.json': lib } });
const mem = scene ? { config: { repo: 'me/memex-data', token: 'test-token' }, library: structuredClone(lib) } : {};
const scenePage = { url: 'https://example.com/the-long-walk/the-bench-is-the-most-important-thing-in-the-city', title: 'The bench is the most important thing in the city', description: 'Where people can sit, they stay. A short history of public seating, and why so many cities removed it.', site: 'The Long Walk', excerpt: 'Where people can sit, they stay. '.repeat(20), image: '', author: '', published: '', selection: '' };
window.chrome = {
  storage: { local: {
    get: async (k) => (k in mem ? { [k]: structuredClone(mem[k]) } : {}),
    set: async (o) => { Object.assign(mem, structuredClone(o)); },
    clear: async () => { for (const k in mem) delete mem[k]; },
  } },
  tabs: { query: async () => [scene ? { id: 1, url: scenePage.url, title: scenePage.title } : { id: 1, url: new URLSearchParams(location.search).get('url') || 'https://www.example.com/posts/undo?utm_source=x', title: 'Undo beats confirm — Example' }] },
  scripting: { executeScript: async () => [{ result: scene ? scenePage : { url: 'https://example.com/posts/undo', title: 'Undo beats confirm', description: 'Why apps should forgive.', site: 'Example Mag', feeds: ['https://example.com/posts/feed', 'https://example.com/u.private.atom?token=abc'], excerpt: 'Lorem '.repeat(50), image: '', author: '', published: '', selection: '' } }] },
  commands: { getAll: async () => [{ name: '_execute_action', shortcut: '⌥⇧M' }] },
};
window.close = () => { document.body.dataset.closed = '1'; };
