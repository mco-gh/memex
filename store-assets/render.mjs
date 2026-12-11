// Renders a page to an image with headless Chrome over the DevTools protocol.
// Used for the extension icons and the Chrome Web Store screenshots and tile.
//
//   node store-assets/render.mjs <url> <width> <height> <out.png|out.jpg> [setup.js]
//
// The background is transparent (for PNG icons). If setup.js is given, its
// contents run in the page (awaited) before the capture. Set CHROME to the
// browser binary; it defaults to Chrome Beta on macOS.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, w, h, out, setupFile] = process.argv.slice(2);
const width = Number(w);
const height = Number(h);
const chrome = process.env.CHROME || '/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta';
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'render-'));
const proc = spawn(chrome, [
  '--headless=new',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  '--hide-scrollbars',
  '--allow-file-access-from-files',
  `--window-size=${width},${height}`,
  'about:blank',
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let targets;
  for (let i = 0; i < 60 && !targets; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    } catch {
      await sleep(200);
    }
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  const send = (method, params = {}) =>
    new Promise((r) => {
      const i = ++id;
      pending.set(i, r);
      ws.send(JSON.stringify({ id: i, method, params }));
    });

  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  await send('Page.enable');
  await send('Page.navigate', { url });
  await sleep(1200);
  if (setupFile) {
    const res = await send('Runtime.evaluate', {
      expression: `(async () => { ${readFileSync(setupFile, 'utf8')} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  }
  await sleep(300);
  const format = out.endsWith('.png') ? 'png' : 'jpeg';
  const shot = await send('Page.captureScreenshot', {
    format,
    ...(format === 'jpeg' ? { quality: 90 } : {}),
    clip: { x: 0, y: 0, width, height, scale: 1 },
  });
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log(`wrote ${out} (${width}x${height})`);
  ws.close();
} finally {
  proc.kill();
}
