// Which articles end up on Discover tonight. Pure, so it can be tested without a network.

const time = (s) => {   // a site can't put an article at the top for good by dating it in the future
  const found = Date.parse(s.foundAt) || 0;
  return Math.min(Date.parse(s.published) || found, found);
};

/**
 * `fresh` is what was found tonight and `kept` what's still waiting from other nights, both
 * scored against your library (no score if it's empty).
 *
 * Articles from sites you subscribed to (`subscribed`) are all kept, newest first. The others
 * have to match your library, and only so many are added a night, and from any one site: the
 * closest. Returns {items, added}.
 */
export function pickSuggestions({ fresh, kept, minScore, perNight, perSite = Infinity, maxMatches = 150, maxSubscribed = 300 }) {
  const byScore = (a, b) => b.score - a.score;
  const scores = (least) => (s) => !s.subscribed && s.score >= least;
  const fromSite = new Map();
  const matches = fresh.filter(scores(minScore)).sort(byScore).filter(({ siteId }) => {
    fromSite.set(siteId, (fromSite.get(siteId) || 0) + 1);
    return fromSite.get(siteId) <= perSite;
  }).slice(0, perNight);
  const arrived = fresh.filter((s) => s.subscribed);
  return {
    items: [
      ...[...arrived, ...kept.filter((s) => s.subscribed)].sort((a, b) => time(b) - time(a)).slice(0, maxSubscribed),
      ...[...matches, ...kept.filter(scores(minScore * 0.9))].sort(byScore).slice(0, maxMatches),
    ],
    added: arrived.length + matches.length,
  };
}
