# Memex

Save what you read. Find more like it. **[mco.dev/memex](https://mco.dev/memex/)**

- **Save** any article with one click from the browser extension ([Chrome Web Store](https://chromewebstore.google.com/detail/memex/llafjejginlonnohdbomalmhmbahanbl), which also works in Edge and Brave; [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/memex-library/)), the app's Add button, a bookmarklet, or the share menu once the app is installed on Android. Add tags and a note if you like.
- **Search** your library: every word must match; `tag:name`, `site:host`, `"exact phrase"` and `-word` work too. Matches in titles count most, then tags, notes, summaries and the full text.
- **Share** an article from its card, the Add and Edit dialogs or the extension, whether or not you save it: its title and link go to your device's share menu, or the link is copied where there isn't one. Tags and notes are never included.
- **Summarize** an article from its card in the Library or Discover, or the page you're on from the extension, before you decide to save it: you get the main point and a few key ones, in the app's language. Claude writes the summary, using your own Anthropic API key, which stays in your browser. The extension gives it the page's text; for the app, Claude opens the article itself, and if the site won't let it in (The New York Times and the Guardian don't), the summary covers only the opening that Memex has, and says so. In Chrome, the extension can then read the whole article for the app: allow it for that site once, and it opens the article in a background tab, with your own sign-in, and closes it again. In Discover, you can save the article or turn it down right from its summary. Summaries are saved with the article (`aiSummary` in `library.json`), so asking again is instant and free.
- **Watch** sites. Every night Memex checks them for new articles and suggests the ones closest in meaning to what you've saved. Every article you save changes what it picks next time: it learns what you like. Removing a suggestion doesn't affect that.
- **Subscribe** to a site, such as a blog or a Substack, by choosing **Everything** for it: all its new articles go to Discover, in a group of their own, whether or not they match your library. It needs a feed or a news list; a site with neither stays on best matches, and says so.
- **Keep up**: Discover opens on what the latest search found, and folds whatever was waiting before it into **Earlier**. Each group folds away when you press its heading. **Remove all** clears either in one go, **Compact list** shows a line per article, and you can go through it with the keyboard: J and K move, S saves, R removes, M summarizes, O opens, and D shows the details in the compact list.

There's no Memex server. Your library is `library.json` in **your own private GitHub repo**, and the nightly discovery is a GitHub Actions workflow in that repo.

The name comes from the *memex*, the desk Vannevar Bush imagined in his 1945 essay [“As We May Think”](https://www.theatlantic.com/magazine/archive/1945/07/as-we-may-think/303881/): a store of everything you read, there whenever you need it.

## How it fits together

```
 extension ─┐                               ┌─ nightly: GitHub Actions in your repo
            ├─ GitHub API ─▶ your private ◀─┤  runs engine/discover.mjs:
 web app  ──┘  (your token)   repo          │  reads library.json, checks watched
                              library.json  │  sites, embeds and scores articles,
                              .memex/*.json└─ writes .memex/ (never library.json)
```

| Path | What it is |
|---|---|
| `index.html`, `app.js`, `store.js`, `styles.css` | The web app (static, no build step). `store.js` applies changes at once and commits them to GitHub a moment later, batched; offline they wait in IndexedDB. |
| `i18n.js`, `languages/` | The app's text in English, French, Spanish and German, and the code that puts it on the page. The sample articles are translated too. The extension is in English only. |
| `shared/lib.js` | The data model, shared by app, extension and engine: items, sites, tags, the change "ops", URL normalization, search, vectors. |
| `shared/share.js` | The share menu, or copying the link, for the app and the extension. |
| `shared/summarize.js`, `vendor/anthropic.js` | Summaries, for the app and the extension: the request to Claude, and Anthropic's SDK bundled into one file by `build/build.mjs` (`npm install && npm run build` in `build/`). The SDK is only downloaded when someone asks for a summary. |
| `extension.js`, `extension/reader.js`, `extension/allow.*` | How the app asks the extension for an article's text (Chrome only, since Firefox doesn't let web pages talk to extensions): the app's side, the background tab, and the small window that asks for access to a site. To try a copy loaded by hand, put its id in the app's local storage as `memex:extension-id`. |
| `features.js` | Switches for features that are built but not on yet. |
| `embed.html`, `embed.js` | Switched off in `features.js`. The read-only view other websites show in a frame: `embed.html?repo=you/memex-data`, with `&tag=` and `&theme=dark` or `auto` if you like. It reads a public repo without a token, and treats what's in it as untrusted. |
| `shared/github.js` | GitHub REST calls. Every write re-reads `library.json` and re-applies the ops, so a save from the extension and an edit in the app never overwrite each other. |
| `extension/` | The browser extension (MV3). `scripts/package-extension.sh` copies `shared/` and `vendor/` in and builds `dist/chrome/`, `dist/firefox/` and their ZIPs, plus a ZIP of the source for Mozilla's reviewers. |
| `engine/` | The discovery job. Polite fetching (robots.txt, one request a second per site, identifies as MemexBot), RSS/Atom discovery with a fallback to page links, Readability for article text, and [all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) embeddings computed on the runner. |
| `template/` | The contents of [mco-gh/memex-data-template](https://github.com/mco-gh/memex-data-template), the template repo people copy as their private library. Its workflow checks out this repo's `engine/` and `shared/` each night, so engine fixes reach everyone without touching their repos. |

### Scoring

A new article's score is half its similarity to the closest saved article plus half the mean of the top three. Suggestions you removed don't come back, but don't affect the scores. Articles above your "How close a match must be" setting (default 0.35) are kept, at most "Most new matches a night" per run (`perNight`, 10 in a new library), and at most "Most of them from any one site" from each (`perSite`, no limit at first). The rest of that night's matches aren't kept for later. Old suggestions are re-scored every night against your current library and fade out after 30 days. Suggested tags come from the closest saved articles.

Sites you subscribed to (`everything` in `library.json`) skip the score and the nightly limit (`engine/pick.mjs`). The first night brings the 10 newest articles, after that up to 25 a night per site; the rest wait for the next night. They fade out after 30 days too.

## Development

```bash
python3 -m http.server 4174   # from mco.dev/apps, then open localhost:4174/memex/?demo
node --test test/*.test.mjs   # data model, search, GitHub retries, robots.txt, feeds, recovery
node build/check-i18n.mjs     # missing or mismatched translations: run it after changing any text
```

The discovery job runs locally against a copy of a library repo:

```bash
cd engine && npm ci
node discover.mjs --data ~/path/to/memex-data
```

`test/fake-github.js` answers GitHub API calls from memory; `test/popup-stub.js` stands in for the `chrome.*` APIs so the popup can be tested in a normal tab (see the comment at its top).

### Releasing the extension

Bump `version` in `extension/manifest.json`, run `scripts/package-extension.sh`, then `gh release create vX.Y.Z dist/memex-chrome.zip dist/memex-firefox.zip`. The app links to `releases/latest/download/…`. The Firefox add-on id `memex@mco.dev` must never change. The store listings are in [CHROMEWEBSTORE.md](CHROMEWEBSTORE.md) and [FIREFOX.md](FIREFOX.md), with their images in `store-assets/`; the privacy policy is [privacy.html](privacy.html).

After changing the app, bump `VERSION` in `sw.js`.

## License

Code by Marc Cohen is licensed under the [Apache License 2.0](LICENSE). If you
redistribute it or build on it, keep the [NOTICE](NOTICE) file with your copy, as the
license requires. I'd also appreciate a credit in your README and on any website or app
you make from it, such as: *Based on [Memex](https://github.com/mco-gh/memex) by Marc Cohen.*
Third-party code and data keep their own licenses, as noted above and in `vendor/`.

© 2026 Marc Cohen
