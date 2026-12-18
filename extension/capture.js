// Runs inside the page you're on (only when you press the button or the menu item) and
// reads what's needed to save it: title, summary, image, and the first paragraphs.
// It must be self-contained: it's injected as a single function.
export function capturePage() {
  const meta = (sel) => document.querySelector(sel)?.getAttribute('content')?.trim() || '';
  const canonical = document.querySelector('link[rel="canonical"]')?.href || '';
  let url = location.href;
  try { if (canonical && new URL(canonical).hostname === location.hostname) url = canonical; } catch {}

  const root = document.querySelector('article') || document.querySelector('main, [role="main"]') || document.body;
  let excerpt = '';
  for (const p of root.querySelectorAll('p')) {
    const text = p.innerText?.replace(/\s+/g, ' ').trim() || '';
    if (text.length < 60 || p.closest('nav, footer, aside, header, form, [aria-hidden="true"]')) continue;
    excerpt += (excerpt ? ' ' : '') + text;
    if (excerpt.length > 1100) break;
  }

  let image = meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]');
  try { image = image ? new URL(image, location.href).href : ''; } catch { image = ''; }

  // Feeds the page advertises, for "Watch this site". Away from the front page, the shortest
  // address first: that's usually the whole site's feed, not one topic's.
  const feeds = [...document.querySelectorAll('link[rel~="alternate"][href]')]
    .filter((l) => /(rss|atom)\+xml/i.test(l.type))
    .map((l) => l.href);
  if (location.pathname !== '/') feeds.sort((a, b) => a.length - b.length);

  return {
    url,
    title: meta('meta[property="og:title"]') || document.title || '',
    description: meta('meta[property="og:description"]') || meta('meta[name="description"]') || meta('meta[name="twitter:description"]'),
    image,
    site: meta('meta[property="og:site_name"]') || meta('meta[name="application-name"]'),
    author: meta('meta[name="author"]') || meta('meta[property="article:author"]'),
    published: meta('meta[property="article:published_time"]') || document.querySelector('time[datetime]')?.getAttribute('datetime') || '',
    excerpt: excerpt.slice(0, 1200),
    feeds: feeds.slice(0, 20),
    selection: String(getSelection() || '').trim().slice(0, 1000),
  };
}
