# Firefox Add-ons Listing — Memex

> Last Updated: 2026-12-11

Everything to paste into [addons.mozilla.org](https://addons.mozilla.org/developers/)
(AMO), in the order the "Submit a New Add-on" flow asks for it. It's free, with the
same Firefox account as Starweight.

## 1. Distribution

**How to distribute this version**: On this site (a public listing on addons.mozilla.org).

## 2. Upload Version

Upload `dist/memex-firefox.zip`, built by `scripts/package-extension.sh`. It's the same
code as the Chrome ZIP plus Firefox's settings, added at build time:

- `background.scripts` instead of a service worker
- add-on ID `memex@mco.dev` (permanent from this first submission: every future version
  must keep it)
- minimum Firefox 140 (the first version with built-in data consent)
- `data_collection_permissions: { required: ["browsingActivity", "websiteContent", "authenticationInfo"] }`.
  Mozilla counts sending data out of the browser as collection even when it goes to the
  user's own account, so Memex declares what it sends to GitHub: the address of each page
  the user saves (browsing activity), its title, summary and opening text (website
  content) and the user's GitHub token (authentication info). Firefox lists these on the
  install prompt and the user accepts them to install.
- no `gecko_android` key, so it isn't marked compatible with Firefox for Android

**Compatible platforms**: tick **Firefox** only, not **Firefox for Android** (the popup
hasn't been tried there).

## 3. Source Code

**Do you need to submit source code?** No. Nothing is minified, bundled or generated:
the ZIP holds the same readable files as the repository (`shared/` is copied from the
repository's `shared/` folder).

## 4. Describe Add-on

**Name**: Memex

**Add-on URL**: `memex` if it's free, otherwise `memex-library` (gives
https://addons.mozilla.org/firefox/addon/memex-library/)

**Summary** (123 of 250 characters):

```
Save articles to your own private library with tags and notes. Each night, Memex finds new articles like the ones you save.
```

**Description** (AMO renders line breaks and simple lists):

```
Memex is a reading library that learns what you like. Save any article in one click, find it again in seconds, and every morning get new articles that match what you've saved, from the sites you choose.

Your library lives in a private GitHub repository in your own account. There's no Memex server and no Memex account, and nobody but you can see what you save.

Features
• Add to Memex: save the page you're on from the toolbar button, the right-click menu (for a page or a link) or the Alt+Shift+M shortcut. Add tags and a note; selected text becomes the note.
• Watch this site: one click adds the site to the list Memex checks every night.
• Your library at mco.dev/memex: search titles, tags, notes and article text, filter by tag or site, and see what's similar to any article.
• Discover: every night a job in your own GitHub account reads what's new on the sites you watch and suggests the articles closest in meaning to the ones you saved. Save a suggestion or wave it off, and tomorrow's picks learn from it.

Getting started
1. Open https://mco.dev/memex/ and follow the three steps: make your private library repo on GitHub from the template, make a key (a fine-grained access token for that one repo), and connect.
2. In Memex's Settings, press "Copy code for the extension".
3. Open this add-on and paste the code.

Privacy
The add-on reads a page only when you ask it to save it: its address, title, summary, site name and first paragraphs, and any text you've selected. It sends that only to GitHub, into your own private repository, using the token you created. Nothing goes to the developer, and there are no analytics, ads or trackers. Discovery runs inside your GitHub account, and its language model runs there too, so nothing you save is sent to an AI service.

Named after the memex, the desk Vannevar Bush imagined in 1945's "As We May Think". Not affiliated with GitHub or with any other product called Memex.
```

**This add-on is experimental**: leave unticked.

**Requires payment, non-free services or software**: leave unticked. (It needs a GitHub
account, but a free one is enough.)

**Categories**: Feeds, News & Blogging; Bookmarks

**Tags**: reading list, read later, bookmarks, articles, recommendations

**Support email**: leave blank (it would be shown publicly).

**Support website**: https://github.com/mco-gh/memex/issues

**Homepage**: https://mco.dev/memex/

**License**: your choice. The repository has no license file yet, so **All Rights
Reserved** matches it today. Pick **MIT** if you're happy for others to reuse the code
(then add a matching `LICENSE` file to the repo).

**Privacy policy**: tick "This add-on has a privacy policy" and paste:

```
Memex has no server, no analytics and no accounts of its own. The add-on reads a page only when you press Add to Memex (or choose it from the right-click menu): its address, title, summary, site name, preview image address, author, date and first paragraphs (at most 1,200 characters), plus any text you've selected. It sends that, with your tags and note, only to GitHub (api.github.com), into the private repository you created for your library, using the access token you created. It stores your repository's name, your token and a copy of your library in the browser's extension storage; Disconnect deletes them. Nothing is sent to the developer or anyone else. Full policy: https://mco.dev/memex/privacy.html
```

**Notes to reviewer**:

```
Memex saves the page the user chooses to the user's own private GitHub repository through the GitHub REST API (api.github.com, which allows CORS, so there are no host permissions). Permissions: activeTab + scripting run one function (capture.js) in the tab, only when the user presses the toolbar button, the shortcut or a context menu item; contextMenus adds those menu items; storage keeps the repository name, the user's GitHub token and a cached copy of their library. No remote code, no analytics, and no requests to anywhere but api.github.com.

To test: <either "use this connection code for a throwaway test repository: …" or the next sentence>. Follow the three setup steps at https://mco.dev/memex/ (a free GitHub account, about three minutes), press Settings → "Copy code for the extension", paste it into the add-on's popup, then press the toolbar button on any article and "Add to Memex". Source: https://github.com/mco-gh/memex
```

(See "Reviewer access" in CHROMEWEBSTORE.md for making a throwaway test repository and
code. Never give reviewers your real library's token.)

## 5. After submitting: listing images

On the add-on's **Edit Product Page → Images**:
- **Icon**: taken from the manifest (`icons/128.png`); nothing to upload.
- **Screenshots**: `store-assets/screenshot-1.jpg`, `-2.jpg` and `-3.jpg` (1280×800, the
  same as the Chrome listing). Captions:
  1. "Save any article in one click, with tags and a note"
  2. "Search your library by title, tag, note or text"
  3. "Every morning, new articles like the ones you save"

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 0.3.1 | 2026-12-11 | New icon: a capital M with a spark; submit this one | Draft |
| 0.3.0 | 2026-12-11 | First Firefox submission; add-on id memex@mco.dev; data collection declared | Superseded by 0.3.1 |
