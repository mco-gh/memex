// Reads an article for the Memex web app, when you press Summarize there. It opens in a
// background tab, with your own sign-in, and the tab closes once its text is there. Only on
// sites you've allowed, one at a time (allow.html asks). Chrome only: Firefox doesn't let a
// web page talk to an extension.
import { captureText } from './capture.js';

const LIMIT_MS = 20_000;
const LOOK_EVERY_MS = 500;
const ENOUGH = 600;   // characters: less is a page still loading, or a robot check
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const siteOf = (url) => new URL(url).hostname.replace(/^www\./, '');
const access = (site) => ({ origins: [`https://*.${site}/*`] });
export const isAllowed = (url) => chrome.permissions.contains(access(siteOf(url)));
export const requestAccess = (site) => chrome.permissions.request(access(site));

/** Opens the small window that asks. Whether it's still open is kept for isAsking. */
export async function ask(url) {
  if (await isAsking()) await chrome.windows.remove((await chrome.storage.session.get('asking')).asking);
  const [width, height] = [440, 330];
  const over = await chrome.windows.getLastFocused();
  const { id } = await chrome.windows.create({
    url: `allow.html?site=${encodeURIComponent(siteOf(url))}`, type: 'popup', width, height,
    left: Math.max(0, Math.round(over.left + (over.width - width) / 2)), top: Math.max(0, over.top + 120),
  });
  await chrome.storage.session.set({ asking: id });
}
export async function isAsking() {
  const { asking } = await chrome.storage.session.get('asking');
  if (!asking) return false;
  try { await chrome.windows.get(asking); return true; } catch { return false; }
}

/** The article's text, or '' if the page never showed enough of it. */
export async function readArticle(url) {
  const until = Date.now() + LIMIT_MS;
  const tab = await chrome.tabs.create({ url, active: false });
  let text = '', steady = 0;
  try {
    // Until it stops growing: waiting for the whole page would mean waiting for its ads.
    while (steady < 3 && Date.now() < until) {
      await wait(LOOK_EVERY_MS);
      const now = await textOf(tab.id);
      steady = now.length >= ENOUGH && now.length === text.length ? steady + 1 : 0;
      text = now;
    }
  } finally {
    try { await chrome.tabs.remove(tab.id); } catch {}   // you closed it yourself
  }
  return text.length >= ENOUGH ? text : '';
}
async function textOf(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: captureText, injectImmediately: true });
    return result || '';
  } catch {
    return '';   // still opening, or it went on to a site you haven't allowed
  }
}
