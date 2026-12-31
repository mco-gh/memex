// Asks the Memex extension to read an article, for a summary of all of it on sites that won't
// let Claude in. It works in Chrome, with extension 0.8.0 or later: everywhere else there's no
// answer, and `access` says 'none'.
const STORE_ID = 'llafjejginlonnohdbomalmhmbahanbl';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The extension's answer, or null. To try a copy loaded by hand, put its id in memex:extension-id. */
function send(message, patience) {
  const id = localStorage.getItem('memex:extension-id') || STORE_ID;
  const answer = new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(id, message, (reply) => { void chrome.runtime.lastError; resolve(reply ?? null); });
    } catch { resolve(null); }
  });
  return Promise.race([answer, wait(patience).then(() => null)]);
}

/** Whether the extension can read this article: 'allowed', 'ask' (you have to allow the site) or 'none'. */
export async function access(url) {
  if (!url.startsWith('https://')) return 'none';
  const reply = await send({ type: 'access', url }, 2000);
  return !reply ? 'none' : reply.allowed ? 'allowed' : 'ask';
}

/** Asks you, in a small window of the extension's. True if you allowed the site. */
export async function askAccess(url, signal) {
  await send({ type: 'ask', url }, 5000);
  while (!signal.aborted) {
    const reply = await send({ type: 'access', url }, 2000);
    if (!reply || reply.allowed || !reply.asking) return !!reply?.allowed;
    await wait(500);
  }
  return false;
}

/** The article's text, or '' if it couldn't be read. */
export const readArticle = async (url) => (await send({ type: 'read', url }, 25_000))?.text || '';
