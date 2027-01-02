# Firefox Add-ons Listing — Memex

> Last Updated: 2027-01-02
>
> **Live:** https://addons.mozilla.org/firefox/addon/memex-library/

Everything to paste into [addons.mozilla.org](https://addons.mozilla.org/developers/)
(AMO), in the order the "Submit a New Add-on" flow asks for it. It's free, with the
same Firefox account as Starweight. All file paths here are inside
`/Users/mco/p/mco.dev/apps/memex`.

**Before you start**: do the two steps in "Before you start" in
[CHROMEWEBSTORE.md](CHROMEWEBSTORE.md), if you haven't already: check the ZIPs, and make
the reviewers' test library and its connection code. The same code works here.

Then go to https://addons.mozilla.org/developers/, sign in, and press **Submit a New
Add-on**.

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
  user's own account, so Memex declares what it sends to GitHub, and to Anthropic when the user
  asks for a summary: the address of the page (browsing activity), its title, summary and
  text (website content) and the user's GitHub token or Anthropic key (authentication info). Firefox lists these on the
  install prompt and the user accepts them to install.
- no `gecko_android` key, so it isn't marked compatible with Firefox for Android

**Compatible platforms**: tick **Firefox** only, not **Firefox for Android** (the popup
hasn't been tried there).

## 3. Source Code

**Do you need to submit source code?** **Yes**, since 0.6.0: `vendor/anthropic.js` is
Anthropic's SDK, bundled into one file and minified by esbuild. Upload `dist/memex-source.zip`,
which `scripts/package-extension.sh` makes along with the other ZIPs. Everything else in the
add-on is the same readable code as in the repository. The build steps are in the notes to
reviewer below.

## 4. Describe Add-on

**Name**: Memex

**Add-on URL**: `memex-library` (`memex` is already taken on AMO). This only sets the
web address, https://addons.mozilla.org/firefox/addon/memex-library/; the name shown
everywhere stays **Memex**. If AMO also turns down the name itself, use **Memex Library**.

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
• Summarize: get the main point of the page you're on, and a few key ones, before you decide whether to save it. Written by Anthropic's Claude with your own API key (optional; Anthropic charges your account, usually a few cents a summary). The summary is saved with the article in your library.
• Remove: take an article that Memex suggested out of your suggestions, right from the toolbar button.
• Share: send an article's title and link to someone from your device's share menu, or copy the link, without having to save it first. Your tags and note are never included.
• Watch this site: one click adds the site, and any RSS feed it advertises, to the list Memex checks every night. Tick "Every new article" to subscribe to a blog or a Substack: everything it publishes then shows up in Discover, not just the best matches.
• Your library at mco.dev/memex: search titles, tags, notes and article text, filter by tag or site, and see what's similar to any article.
• Discover: every night a job in your own GitHub account reads what's new on the sites you watch and suggests the articles closest in meaning to the ones you saved. Tomorrow's picks learn from everything you save.

Getting started
1. Open https://mco.dev/memex/ and follow the three steps: make your private library repo on GitHub from the template, make a key (a fine-grained access token for that one repo), and connect.
2. In Memex's Settings, press "Copy code for the extension".
3. Open this add-on and paste the code.

Privacy
The add-on reads a page only when you ask it to. Saving a page reads its address, title, summary, site name and first paragraphs, and any text you've selected. Watching a site saves its name and address and the RSS feeds it advertises. It sends what you save only to GitHub, into your own private repository, using the token you created. If you press Share, the page's title and link go to the app or person you pick, or the link is copied. If you press Summarize, and only then, the page's address, title and text go to Anthropic, using your own API key; your tags and note don't. Nothing goes to the developer, and there are no analytics, ads or trackers. Discovery runs inside your GitHub account, and its language model runs there too, so discovery sends nothing to an AI service.

Named after the memex, the desk Vannevar Bush imagined in 1945's "As We May Think". Not affiliated with GitHub or with any other product called Memex.
```

**This add-on is experimental**: leave unticked.

**Requires payment, non-free services or software**: leave unticked. (It needs a GitHub
account, but a free one is enough. Summaries need a paid Anthropic account, but they're
optional, and the description says so.)

**Categories**: Feeds, News & Blogging; Bookmarks

**Tags**: reading list, read later, bookmarks, articles, recommendations (if the
submission form doesn't ask for tags, add them afterwards on **Edit Product Page**)

**Support email**: leave blank (it would be shown publicly).

**Support website**: https://github.com/mco-gh/memex/issues

**Homepage**: https://mco.dev/memex/

**License**: **Apache License 2.0**, to match the repository's `LICENSE` file.

**Privacy policy**: tick "This add-on has a privacy policy" and paste:

```
Memex has no server, no analytics and no accounts of its own. The add-on reads a page only when you ask it to. Add to Memex reads its address, title, summary, site name, preview image address, author, date and first paragraphs (at most 1,200 characters), plus any text you've selected. Watch this site saves the site's name and address and the RSS feed addresses the page advertises, leaving out personal ones. It sends that, with your tags and note, only to GitHub (api.github.com), into the private repository you created for your library, using the access token you created. It stores your repository's name, your token and a copy of your library in the browser's extension storage and, if you press Share, the title, tags and note you had typed, until you save the page or share another; Disconnect deletes them. Share sends the page's title and link, never your tags or note, to the app or person you pick, or copies the link. If you press Summarize, and only then, the page's address, title and text (at most 120,000 characters), including on pages you're signed in to, go to Anthropic (api.anthropic.com), using your own Anthropic API key. The key is kept in the extension storage, and the last summary until you quit the browser. The summary is saved with the article in your GitHub repository if it's in your library, or when you add it. Nothing is sent to the developer. Full policy: https://mco.dev/memex/privacy.html
```

**Notes to reviewer**:

```
Memex saves the page the user chooses to the user's own private GitHub repository through the GitHub REST API (api.github.com, which allows CORS, so there are no host permissions). If the user presses Summarize, it sends the page's address, title and text to api.anthropic.com, with the user's own API key, and shows the summary; the summary is saved to GitHub with the article, if it's in the user's library or when they add it. Permissions: activeTab + scripting run a function from capture.js in the tab, only when the user presses the toolbar button, the shortcut, a context menu item or Summarize; contextMenus adds those menu items; storage keeps the repository name, the user's GitHub token, a cached copy of their library and, after Share is pressed, what was typed in the popup until it is saved, and the user's Anthropic API key if they use Summarize. No remote code, no analytics, and no requests to anywhere but api.github.com and api.anthropic.com.

Bundled code: vendor/anthropic.js is Anthropic's official SDK (npm: @anthropic-ai/sdk), bundled and minified with esbuild. To rebuild it from the source ZIP, with Node.js and npm: cd build && npm ci && npm run build. Then scripts/package-extension.sh makes the add-on. Nothing else is minified or generated.

To test with our test repository: open the add-on from the toolbar, paste the connection code below into the box and press Connect. Then open any article (for example https://jvns.ca/), press the toolbar button, add a tag and a note, and press "Add to Memex". The popup confirms "Added to your library". The right-click menu on any page or link has the same items. Summarize is optional and needs an Anthropic API key of your own; without one it shows the form asking for it. Source: https://github.com/mco-gh/memex

Connection code:
<paste the code you copied in "Before you start">
```

Replace the last line with the connection code before you submit. These notes are seen
only by Mozilla's reviewers, never on the public listing.

When you've filled everything in, press **Submit Version**. Mozilla emails you when the
review is done; that can take from a few hours to a couple of weeks.

## 5. After submitting: listing images

On the add-on's **Edit Product Page → Images**:
- **Icon**: upload `extension/icons/128.png`. AMO doesn't take it from the manifest: until
  you upload one, the listing shows a generic puzzle piece. It makes the smaller sizes itself.
- **Screenshots**: `store-assets/screenshot-1.jpg`, `-2.jpg` and `-3.jpg` (1280×800, the
  same as the Chrome listing). Captions:
  1. "Save any article in one click, with tags and a note"
  2. "Search your library by title, tag, note or text"
  3. "Every morning, new articles like the ones you save"

## 6. After approval

1. Update the **Version History** table below (Status: Published, with the date).
2. Tell Claude the listing's address (https://addons.mozilla.org/firefox/addon/…/), so
   the Memex About box can offer an **Add to Firefox** button instead of the ZIP and its
   temporary-install steps.

## Updating to 0.7.0

1. Check Summarize once with your own Anthropic key, on a real article (**Load Temporary
   Add-on** on `about:debugging#/runtime/this-firefox`, with `dist/memex-firefox.zip`).
2. Open the [add-on's page](https://addons.mozilla.org/developers/addon/memex-library/edit)
   in the Developer Hub, choose **Upload New Version**, and pick `dist/memex-firefox.zip`.
   Source code question: **Yes** this time. Upload `dist/memex-source.zip`.
3. **Release notes**, to paste:
   ```
   New Summarize button: get the main point of the page you're on before you decide whether to save it. It's optional and uses your own Anthropic API key. The page's text goes to Anthropic only when you press the button. The summary is saved with the article in your library.
   ```
4. **Notes to reviewer**: paste the text above with a working connection code. The code
   reviewers already have works only while its `memex-review` repo and token still exist (the
   token was set to last 30 days). If either is gone, make the test library again (step 2 of
   "Before you start" in CHROMEWEBSTORE.md; one does for both stores), and replace the old code.
5. After submitting, replace the description on **Edit Product Page**, and the privacy policy on
   [**Manage Authors & License**](https://addons.mozilla.org/developers/addon/memex-library/ownership),
   with the ones above. The updated policy must be live on mco.dev by then.

The permissions and the kinds of data declared haven't changed, so Firefox won't ask people
anything.

## Updating to 0.8.0

Only **Not for me** in the popup is new in Firefox. Reading whole articles for the web app is
Chrome only: Firefox doesn't let web pages talk to extensions, so the package leaves out those
permissions (the code is there, but nothing can call it).

1. In the Developer Hub: **Upload New Version**, `dist/memex-firefox.zip`. Source code: **Yes**,
   `dist/memex-source.zip`.
2. **Release notes**, to paste:
   ```
   On an article that Memex suggested, you can now turn it down right from the toolbar button, with Not for me.
   ```
3. **Notes to reviewer**: the text above with a working connection code, plus this line:
   ```
   reader.js, allow.html and the onMessageExternal listener serve a feature of the Chrome version. They are inactive in Firefox: the manifest has no externally_connectable and no host permissions.
   ```
4. Replace the description with the one above. The add-on's privacy policy text still holds.

## Updating to 0.8.1

1. In the Developer Hub: **Upload New Version**, `dist/memex-firefox.zip`. Source code: **Yes**,
   `dist/memex-source.zip`.
2. **Release notes**, to paste:
   ```
   On an article that Memex suggested, the Not for me button is now called Remove. It takes the article out of your suggestions, and no longer affects what Memex suggests next.
   ```
3. **Notes to reviewer**: the same as for 0.8.0.
4. Replace the description with the one above.

## Updating to 0.9.0

1. In the Developer Hub: **Upload New Version**, `dist/memex-firefox.zip`. Source code: **Yes**,
   `dist/memex-source.zip`.
2. **Release notes**, to paste:
   ```
   Subscribe to a site: tick "Every new article" under Watch this site, and everything a blog or a Substack publishes shows up in Discover, not just the best matches.
   ```
3. **Notes to reviewer**: the same as for 0.8.0.
4. Replace the description with the one above.

## Future versions

Bump `version` in `extension/manifest.json`, run `scripts/package-extension.sh`, and on
the add-on's page in the Developer Hub choose **Upload New Version** with the new
`dist/memex-firefox.zip`, and `dist/memex-source.zip` as its source code. The add-on ID stays `memex@mco.dev` forever.

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 0.9.0 | 2027-01-02 | Subscribe to a site: every new article, not just the best matches | Not submitted yet |
| 0.8.1 | 2026-12-31 | Remove instead of Not for me in the popup: it no longer affects what Discover picks | Published 2027-01-02 |
| 0.8.0 | 2026-12-31 | Not for me in the popup, on suggested articles | Published 2026-12-31, superseded by 0.8.1 |
| 0.7.0 | 2026-12-30 | Summaries are saved with the article, in the extension and the web app | Published (live by 2026-12-30), superseded by 0.8.0 |
| 0.6.0 | 2026-12-30 | Summarize button: a short summary of the page, with the user's own Anthropic key | GitHub release only: stores go from 0.5.0 to 0.7.0 |
| 0.5.0 | 2026-12-29 | Share button: sends the title and link, or copies the link | Published 2026-12-29, superseded by 0.7.0 |
| 0.4.0 | 2026-12-18 | Watch this site also saves the RSS feeds the page advertises | Published 2026-12-18, superseded by 0.5.0 |
| 0.3.1 | 2026-12-11 | New icon: a capital M with a spark; first store submission | Published 2026-12-15, superseded by 0.4.0 |
| 0.3.0 | 2026-12-11 | First Firefox submission; add-on id memex@mco.dev; data collection declared | Superseded by 0.3.1 |
