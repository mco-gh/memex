// Made-up sample articles for "Try it with sample articles". The publications and
// articles are invented; links go to example.com.
import { t } from './i18n.js';

const day = 864e5;
const ago = (d) => new Date(Date.now() - d * day).toISOString();
const ex = (site, slug) => `https://example.com/${site}/${slug}`;

// Publication, tags, whether there's a note, and how many days ago it was saved. Titles,
// summaries, tags and notes are in languages/, under demo.
const ARTICLES = [
  ['The Long Walk', ['cities', 'food'], true, 1],
  ['Slow Kitchen', ['food', 'science'], false, 2],
  ['Margin Notes', ['design', 'software'], true, 3],
  ['The Long Walk', ['cities', 'history'], false, 5],
  ['Byte Sized', ['ai', 'software'], false, 6],
  ['Margin Notes', ['software'], true, 8],
  ['Field & Lab', ['science', 'nature'], false, 9],
  ['Margin Notes', ['design', 'writing'], false, 11],
  ['Field & Lab', ['history', 'science'], false, 14],
  ['Slow Kitchen', ['food'], true, 17],
  ['Byte Sized', ['ai'], false, 20],
  ['The Long Walk', ['cities', 'design'], false, 25],
  ['Margin Notes', ['writing'], false, 31],
  ['Field & Lab', ['food', 'science'], false, 40],
];

const sites = [
  ['The Long Walk', 'the-long-walk', 3],
  ['Margin Notes', 'margin-notes', 3],
  ['Field & Lab', 'field-lab', 5],
  ['Byte Sized', 'byte-sized', 0],
  ['Slow Kitchen', 'slow-kitchen', 2],
].map(([title, slug], i) => ({ id: `site${i}`, url: `https://example.com/${slug}`, title, addedAt: ago(30) }));

const tagNames = (tags) => tags.map((tag) => t(`demo.tag.${tag}`));

/** The sample library and what discovery found for it, in the current language: {library, bot}. */
export function makeDemo() {
  const items = ARTICLES.map(([site, tags, note, days], i) => {
    const url = ex(site.toLowerCase().replace(/\W+/g, '-'), `article-${i + 1}`);
    return {
      id: `demo${i}`, url, key: url,
      title: t(`demo.title.${i}`), description: t(`demo.text.${i}`), excerpt: '', site, image: '', author: '', published: '',
      tags: tagNames(tags), note: note ? t(`demo.note.${i}`) : '', addedAt: ago(days), updatedAt: ago(days),
    };
  });
  const suggestion = (n, siteIndex, score, because, tags, days) => {
    const site = sites[siteIndex];
    const url = `${site.url}/new-${n + 1}`;
    return { url, key: url, title: t(`demo.new.${n}`), description: t(`demo.newText.${n}`), image: '', site: site.title, siteId: site.id, published: ago(days), score, because, tags: tagNames(tags), foundAt: ago(days) };
  };
  return {
    library: {
      version: 1,
      items,
      sites: structuredClone(sites),
      tags: tagNames(['ai', 'cities', 'design', 'food', 'history', 'nature', 'science', 'software', 'writing']).sort((a, b) => a.localeCompare(b)),
      dismissed: [],
      settings: { minScore: 0.35, perNight: 25 },
    },
    bot: {
      status: { lastRun: ago(0.3), seconds: 74, counts: { saved: items.length, sites: sites.length, checked: 5, fresh: 23, added: 6, suggestions: 7 }, note: '', errors: [] },
      suggestions: {
        updatedAt: ago(0.3),
        items: [
          suggestion(0, 1, 0.71, ['demo2', 'demo7'], ['design', 'software'], 0.3),
          suggestion(1, 0, 0.64, ['demo0'], ['cities', 'food'], 0.3),
          suggestion(2, 2, 0.58, ['demo6'], ['science', 'nature'], 0.3),
          suggestion(3, 3, 0.55, ['demo10', 'demo4'], ['ai'], 1.3),
          suggestion(4, 4, 0.49, ['demo9', 'demo1'], ['food'], 1.3),
          suggestion(5, 0, 0.46, ['demo11'], ['cities', 'design'], 2.3),
          suggestion(6, 1, 0.41, ['demo12'], ['writing'], 2.3),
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
    },
  };
}
