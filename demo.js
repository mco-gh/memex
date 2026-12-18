// Made-up sample articles for "Try it with sample articles". The publications and
// articles are invented; links go to example.com.
const day = 864e5;
const ago = (d) => new Date(Date.now() - d * day).toISOString();
const ex = (site, slug) => `https://example.com/${site}/${slug}`;

const items = [
  ['The quiet return of the neighborhood bakery', 'Small, early-rising bakeries are reopening in places that lost them, and they are changing the streets around them.', 'The Long Walk', ['cities', 'food'], 'Love the bit about the 5am queue being a social network.', 1],
  ['Why your sourdough starter smells like nail polish', 'A hungry starter makes acetone-like compounds. Feeding it more often fixes it.', 'Slow Kitchen', ['food', 'science'], '', 2],
  ['Designing interfaces that forgive mistakes', 'Undo beats confirmation dialogs. A tour of forgiving software, from text editors to banking apps.', 'Margin Notes', ['design', 'software'], 'Undo > “Are you sure?”. Use this for the next settings page.', 3],
  ['What a 1950s traffic engineer got right about bike lanes', 'An overlooked report argued for separated lanes decades before they were fashionable.', 'The Long Walk', ['cities', 'history'], '', 5],
  ['Small language models are getting very good at one thing', 'Tiny models fine-tuned for a single task now match giant ones, at a fraction of the cost.', 'Byte Sized', ['ai', 'software'], '', 6],
  ['The case for boring technology, ten years on', 'Choosing proven tools still pays off. What has changed, and what hasn’t.', 'Margin Notes', ['software'], 'Innovation tokens!', 8],
  ['How bees decide where to live', 'A swarm picks a new home by a kind of vote, and it is usually right.', 'Field & Lab', ['science', 'nature'], '', 9],
  ['A field guide to good error messages', 'Say what happened, why, and what to do next, in the user’s words.', 'Margin Notes', ['design', 'writing'], '', 11],
  ['The forgotten women who programmed the first weather forecasts', 'Hand calculations, punched cards, and the team that made numerical forecasting work.', 'Field & Lab', ['history', 'science'], '', 14],
  ['Pasta water is an ingredient', 'Starchy water turns butter and cheese into a sauce. How much to save, and when to add it.', 'Slow Kitchen', ['food'], 'Save a mugful. Always.', 17],
  ['Embeddings, explained with a map of words', 'Turning text into points in space so that similar meanings land close together.', 'Byte Sized', ['ai'], '', 20],
  ['Why some city squares feel alive', 'Seating, edges and sun: what decades of watching people in public spaces has taught planners.', 'The Long Walk', ['cities', 'design'], '', 25],
  ['Writing for people who skim', 'Front-load the point, use plain words, and let headings do the work.', 'Margin Notes', ['writing'], '', 31],
  ['The surprising physics of a perfect pour-over', 'Bloom time, water temperature and the shape of the cone, measured.', 'Field & Lab', ['food', 'science'], '', 40],
].map(([title, description, site, tags, note, d], i) => ({
  id: `demo${i}`,
  url: ex(site.toLowerCase().replace(/\W+/g, '-'), title.toLowerCase().replace(/\W+/g, '-').replace(/-$/, '')),
  key: '',
  title, description, excerpt: '', site, image: '', author: '', published: '',
  tags, note, addedAt: ago(d), updatedAt: ago(d),
}));
for (const item of items) item.key = item.url;

const sites = [
  ['The Long Walk', 'the-long-walk', 3],
  ['Margin Notes', 'margin-notes', 3],
  ['Field & Lab', 'field-lab', 5],
  ['Byte Sized', 'byte-sized', 0],
  ['Slow Kitchen', 'slow-kitchen', 2],
].map(([title, slug], i) => ({ id: `site${i}`, url: `https://example.com/${slug}`, title, addedAt: ago(30) }));

export const demoLibrary = {
  version: 1,
  items,
  sites,
  tags: ['ai', 'cities', 'design', 'food', 'history', 'nature', 'science', 'software', 'writing'],
  dismissed: [],
  settings: { minScore: 0.35, perNight: 25 },
};

const suggestion = (title, description, siteIndex, score, because, tags, d) => {
  const site = sites[siteIndex];
  const url = `${site.url}/${title.toLowerCase().replace(/\W+/g, '-').replace(/-$/, '')}`;
  return { url, key: url, title, description, image: '', site: site.title, siteId: site.id, published: ago(d), score, because, tags, foundAt: ago(d) };
};

export const demoBot = {
  status: { lastRun: ago(0.3), seconds: 74, counts: { saved: items.length, sites: sites.length, checked: 5, fresh: 23, added: 6, suggestions: 7 }, note: '', errors: [] },
  suggestions: {
    updatedAt: ago(0.3),
    items: [
      suggestion('Undo everywhere: a design pattern whose time has come', 'Why the best apps let you take anything back, and how to build it.', 1, 0.71, ['demo2', 'demo7'], ['design', 'software'], 0.3),
      suggestion('The bakery that runs on a single wood oven', 'Two bakers, one oven and a street that now wakes up early.', 0, 0.64, ['demo0'], ['cities', 'food'], 0.3),
      suggestion('How ants find the shortest path', 'Pheromone trails, simple rules and an algorithm engineers borrowed.', 2, 0.58, ['demo6'], ['science', 'nature'], 0.3),
      suggestion('Search that understands what you mean', 'From keywords to meaning: a gentle introduction to semantic search.', 3, 0.55, ['demo10', 'demo4'], ['ai'], 1.3),
      suggestion('Brown butter, explained', 'What happens to milk solids at 120°C, and why it tastes of hazelnuts.', 4, 0.49, ['demo9', 'demo1'], ['food'], 1.3),
      suggestion('Benches are infrastructure', 'Where people can sit decides who uses a street.', 0, 0.46, ['demo11'], ['cities', 'design'], 2.3),
      suggestion('The release notes nobody reads, rewritten', 'Changelogs as writing: lead with what changed for the reader.', 1, 0.41, ['demo12'], ['writing'], 2.3),
    ],
  },
  sites: {
    site0: { feed: 'https://example.com/the-long-walk/feed', checkedAt: ago(0.3), lastFound: 3 },
    site1: { feed: 'https://example.com/margin-notes/rss', checkedAt: ago(0.3), lastFound: 4 },
    site2: { news: 'https://example.com/field-lab/news.xml', limited: true, why: 'refused', checkedAt: ago(0.3), lastFound: 6 },
    site3: { page: 'https://example.com/byte-sized', checkedAt: ago(0.3), lastFound: 0 },
    site4: { checkedAt: ago(0.3), error: 'the site refuses automated visits (HTTP 403)', problem: { kind: 'refused', status: 403, tried: [{ what: 'page' }, { what: 'feeds', count: 6 }, { what: 'news', count: 2, named: true }] } },
  },
  items: {},
  vectors: null,
};
