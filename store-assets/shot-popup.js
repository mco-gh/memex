// Fills in the popup like a person about to save: two tags and a note.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = document.querySelector('iframe.popup');
let doc;
for (let i = 0; i < 50; i++) { doc = frame.contentDocument; if (doc?.querySelector('#save:not([hidden])')) break; await sleep(100); }
for (const t of ['cities', 'design']) [...doc.querySelectorAll('#quick-tags .tag')].find((b) => b.textContent.includes(t))?.click();
doc.getElementById('note').value = 'Read alongside the one about city squares.';
doc.activeElement?.blur();
await sleep(200);
