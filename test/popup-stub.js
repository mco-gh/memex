// Lets the extension popup run in an ordinary tab for testing: a stand-in for the
// chrome.* APIs it uses, and the fake GitHub. Open /reader/dist/chrome/harness.html
// (made by: sed 's#<script type="module" src="popup.js">#<script type="module" src="../../test/popup-stub.js"></script>&#' popup.html > harness.html)
import { installFakeGitHub } from './fake-github.js';
import { emptyLibrary, applyOp, makeItem } from '../shared/lib.js';

const lib = emptyLibrary();
applyOp(lib, { type: 'add-item', item: makeItem({ url: 'https://example.com/old', title: 'Old one', tags: ['design', 'cities'] }) });
window.fakeGitHub = installFakeGitHub({ files: { 'library.json': lib } });
const mem = {};
window.chrome = {
  storage: { local: {
    get: async (k) => (k in mem ? { [k]: structuredClone(mem[k]) } : {}),
    set: async (o) => { Object.assign(mem, structuredClone(o)); },
    clear: async () => { for (const k in mem) delete mem[k]; },
  } },
  tabs: { query: async () => [{ id: 1, url: new URLSearchParams(location.search).get('url') || 'https://www.example.com/posts/undo?utm_source=x', title: 'Undo beats confirm — Example' }] },
  scripting: { executeScript: async () => [{ result: { url: 'https://example.com/posts/undo', title: 'Undo beats confirm', description: 'Why apps should forgive.', site: 'Example Mag', excerpt: 'Lorem '.repeat(50), image: '', author: '', published: '', selection: '' } }] },
  commands: { getAll: async () => [{ name: '_execute_action', shortcut: '⌥⇧R' }] },
};
window.close = () => { document.body.dataset.closed = '1'; };
