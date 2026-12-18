// What to say about a watched site, from what the nightly job recorded about it
// (.memex/sites.json): how it's being read or, if it isn't, why not and what to do.
import { hostOf, timeAgo } from './lib.js';

// Before Memex recorded a reason, there was only the error's text.
function kindFromText(error) {
  if (/HTTP (401|403|451)/.test(error)) return 'refused';
  if (/HTTP (404|410)/.test(error)) return 'gone';
  if (/HTTP 429/.test(error)) return 'busy';
  if (/HTTP 5\d\d/.test(error)) return 'server';
  if (/robots/.test(error)) return 'robots';
  if (/timeout|aborted|fetch failed/i.test(error)) return 'silent';
  return 'other';
}

const PASTE = 'If you can find a feed for it (look for “RSS” on the site), paste its address here. Otherwise, save its articles yourself with the extension.';
const REVISIT = 'Open the site, right-click the page and choose “Watch this site in Memex”: the extension (0.4.0 or later) can pick up the site’s feed from there.';
const WAIT = 'Nothing for you to do: Memex tries again every night.';
const PROBLEMS = {
  refused: ['This site turns away automated visits', `${REVISIT} ${PASTE}`, true],
  robots: ['This site’s rules ask programs like Memex not to read it', PASTE, true],
  silent: ['This site didn’t answer', `It may be down, or ignoring automated visits. Memex tries again every night. ${PASTE}`, true],
  empty: ['Memex found no articles on this page', `The page may be built in a way Memex can’t read. Try the address of its blog or news page. ${PASTE}`, true],
  gone: ['There’s nothing at this address', 'The page may have moved. Stop watching it, then add the new address.', false],
  nosite: ['There’s no site at this address', 'Check the spelling. Stop watching it, then add the right address.', false],
  busy: ['This site asked Memex to slow down', WAIT, false],
  server: ['This site had a problem of its own', WAIT, false],
  other: ['Memex couldn’t read this site', WAIT, true],
};
const WHY = {
  refused: 'its pages turn Memex away',
  robots: 'its rules keep Memex off its pages',
  silent: 'its pages don’t answer Memex',
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function describeTried(tried = []) {
  return tried.map((t) => {
    if (t.what === 'page') return 'The page itself';
    if (t.what === 'seen') return t.count ? `${plural(t.count, 'feed', 'feeds')} the extension saw on the site` : 'The feeds the extension saw: ruled out by the site’s robots.txt';
    if (t.what === 'feeds') return t.count ? `${plural(t.count, 'usual feed address', 'usual feed addresses')}` : 'The usual feed addresses: ruled out by the site’s robots.txt';
    if (t.count) return t.named ? `${plural(t.count, 'article list', 'article lists')} named in its robots.txt` : `${plural(t.count, 'usual address', 'usual addresses')} for article lists`;
    return t.forbidden ? 'Its article lists: ruled out by its robots.txt' : 'Article lists: it doesn’t name any';
  });
}

/** {text, bad, note, advice, tried: [string], askFeed} for a watched site and its state. */
export function siteStatus(site, s) {
  const chosen = site.feed || '';
  if (!s || (s.chosen || '') !== chosen) {
    return { text: chosen ? 'Will use the feed address you gave, from the next check' : 'First check tonight', bad: false, tried: [], askFeed: !!chosen };
  }
  const checked = timeAgo(s.checkedAt);
  if (s.error) {
    const { kind = kindFromText(s.error), status, tried } = s.problem || {};
    if (chosen && kind !== 'busy' && kind !== 'server') {
      return { text: kind === 'notfeed' ? 'The address you gave isn’t a feed' : 'Memex couldn’t read the feed you gave', bad: true, advice: 'Check the address, or clear it to let Memex look for itself.', detail: s.error, tried: [], askFeed: true };
    }
    const [text, advice, askFeed] = PROBLEMS[kind] || PROBLEMS.other;
    return { text, bad: true, advice, detail: status ? `HTTP ${status}` : kind === 'other' ? s.error : '', checked, tried: describeTried(tried), askFeed };
  }
  const source = chosen ? 'Your feed address' : s.feed ? 'RSS feed' : s.news ? 'News list' : 'Reads its links (no feed found)';
  const found = `${source} · checked ${checked} · ${s.lastFound ?? 0} new`;
  const note = s.limited && WHY[s.why]
    ? `Found another way in: ${WHY[s.why]}, so it reads ${s.feed ? 'the feed' : 'the headlines'} ${hostOf(s.feed || s.news) === hostOf(site.url) ? 'the site' : hostOf(s.feed || s.news)} publishes${s.feed ? '' : ' for search engines'}.`
    : '';
  return { text: found, bad: false, note, tried: [], askFeed: !!chosen };
}
