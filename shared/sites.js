// What to say about a watched site, from what the nightly job recorded about it
// (.memex/sites.json): how it's being read or, if it isn't, why not and what to do.
// Only the web app uses this file: the extension doesn't come with its translations.
import { locale, t, tn } from '../i18n.js';
import { hasList, hostOf } from './lib.js';

/** "3 hours ago", or the date if it's a month or more. */
export function timeAgo(iso, now = Date.now()) {
  const then = Date.parse(iso);
  if (!then) return '';
  const s = Math.round((now - then) / 1000);
  if (s < 60) return t('time.now');
  const m = Math.round(s / 60);
  if (m < 60) return t('time.min', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return tn('time.hours', h);
  const d = Math.round(h / 24);
  if (d < 30) return tn('time.days', d);
  return new Date(then).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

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

// What you can do about each problem, as keys under advice. in languages/, and whether to ask
// for a feed's address.
const PROBLEMS = {
  refused: [['refused', 'paste'], true],
  robots: [['paste'], true],
  silent: [['silent', 'paste'], true],
  empty: [['empty', 'paste'], true],
  gone: [['gone'], false],
  nosite: [['nosite'], false],
  busy: [['wait'], false],
  server: [['wait'], false],
  other: [['wait'], true],
};
const WHY = ['refused', 'robots', 'silent'];

function describeTried(tried = []) {
  return tried.map(({ what, count, named, forbidden }) => {
    if (what === 'page') return t('tried.page');
    if (what === 'seen') return count ? tn('tried.seen', count) : t('tried.seenBlocked');
    if (what === 'feeds') return count ? tn('tried.feeds', count) : t('tried.feedsBlocked');
    if (count) return named ? tn('tried.named', count) : tn('tried.usual', count);
    return t(forbidden ? 'tried.listsBlocked' : 'tried.noLists');
  });
}

/** {text, bad, note, advice, tried: [string], askFeed} for a watched site and its state. */
export function siteStatus(site, s) {
  const chosen = site.feed || '';
  if (!s || (s.chosen || '') !== chosen) {
    return { text: t(chosen ? 'site.willUse' : 'site.tonight'), bad: false, tried: [], askFeed: !!chosen };
  }
  const checked = timeAgo(s.checkedAt);
  if (s.error) {
    const { kind = kindFromText(s.error), status, tried } = s.problem || {};
    if (chosen && kind !== 'busy' && kind !== 'server') {
      return { text: t(kind === 'notfeed' ? 'site.notFeed' : 'site.feedFailed'), bad: true, advice: t('site.feedAdvice'), detail: s.error, tried: [], askFeed: true };
    }
    const problem = PROBLEMS[kind] ? kind : 'other';
    const [advice, askFeed] = PROBLEMS[problem];
    return { text: t(`problem.${problem}`), bad: true, advice: advice.map((key) => t(`advice.${key}`)).join(' '), detail: status ? `HTTP ${status}` : kind === 'other' ? s.error : '', checked, tried: describeTried(tried), askFeed };
  }
  const source = chosen ? 'Chosen' : s.feed ? 'Feed' : s.news ? 'News' : 'Links';
  const found = t(`site.found${source}`, { when: checked, n: s.lastFound ?? 0 });
  let note = '';
  if (s.limited && WHY.includes(s.why)) {
    const host = hostOf(s.feed || s.news);
    const why = t(`why.${s.why}`);
    const who = host === hostOf(site.url) ? t('site.itself') : host;
    note = t(s.feed ? 'site.noteFeed' : 'site.noteNews', { why, who });
  }
  // Subscribed, but there's no list of its articles to go by.
  const noList = !!site.everything && !hasList(s);
  if (noList) note = t('mode.noFeed');
  return { text: found, bad: false, note, tried: [], askFeed: !!chosen || noList };
}
