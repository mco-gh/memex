# Chrome Web Store Listing — Memex

> Last Updated: 2027-01-02
>
> **Live:** https://chromewebstore.google.com/detail/memex/llafjejginlonnohdbomalmhmbahanbl

Everything to paste into the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
(the same account as Starweight). Fields are in the order the dashboard asks for them.
All file paths here are inside `/Users/mco/p/mco.dev/apps/memex`.

## Before you start (once, for both stores)

**1. Check the ZIPs.** You need `dist/memex-chrome.zip` and `dist/memex-firefox.zip`,
version 0.9.0. `dist/` isn't in git, so if it's missing or out of date, either run
`scripts/package-extension.sh` in this folder, or download both ZIPs from
https://github.com/mco-gh/memex/releases/latest (they're the same files).

**2. Make a test library for the reviewers** (about 5 minutes). Without one, a reviewer
can only see the extension's "Connect" screen, which can delay approval. Never give them
your real library's token.

1. Open a **private window** (so your own connection in your normal window is untouched)
   and go to https://mco.dev/memex/.
2. Press **Create my library on GitHub**. On GitHub's page, change the repository name
   from `memex-data` to `memex-review`, keep it **Private**, and press **Create repository**.
3. Back on Memex, press **Make my key on GitHub**. The permissions are already filled in.
   Set **Expiration** to 30 days, and under **Repository access** choose **Only select
   repositories** → `memex-review`. Press **Generate token** and copy it.
4. On Memex, enter `mco-gh/memex-review` and the token, and press **Connect**.
5. Open **Settings** (the sliders button) and press **Copy code for the extension**.
   Paste the code somewhere safe for now: it goes into both stores' reviewer notes below.
   Then close the private window.

When both stores have approved Memex, delete that token on GitHub (Settings → Developer
settings → Fine-grained tokens), and the `memex-review` repo if you like.

## Submitting

1. In the dashboard press **+ New item** and upload `dist/memex-chrome.zip`.
2. Fill in the **Store listing**, **Privacy** and **Distribution** tabs from the sections
   below. (The dashboard saves drafts, so you can stop and come back.)
3. Press **Submit for review**. When it asks whether to publish automatically once
   approved, either is fine. Review usually takes a few days.

## Store Listing tab

**Extension Name** (from the manifest): Memex

**Short Description** (from the manifest, 123 of 132 characters):

```
Save articles to your own private library with tags and notes. Each night, Memex finds new articles like the ones you save.
```

**Detailed Description** (plain text; the store ignores markdown):

```
Memex is a reading library that learns what you like. Save any article in one click, find it again in seconds, and every morning get new articles that match what you've saved, from the sites you choose.

Your library lives in a private GitHub repository in your own account. There's no Memex server and no Memex account, and nobody but you can see what you save.

FEATURES
• Add to Memex: save the page you're on from the toolbar button, the right-click menu (for a page or a link) or the Alt+Shift+M shortcut. Add tags and a note; selected text becomes the note.
• Summarize: get the main point of the page you're on, and a few key ones, before you decide whether to save it. Written by Anthropic's Claude with your own API key (optional; Anthropic charges your account, usually a few cents a summary). The summary is saved with the article in your library.
• Remove: take an article that Memex suggested out of your suggestions, right from the toolbar button.
• Whole-article summaries at mco.dev/memex: some sites don't let Claude open their articles. Allow Memex to read one of those sites, and when you press Summarize in your library the article opens in a background tab, as you'd see it yourself, just long enough to read it.
• Share: send an article's title and link to someone from your device's share menu, or copy the link, without having to save it first. Your tags and note are never included.
• Watch this site: one click adds the site, and any RSS feed it advertises, to the list Memex checks every night. Tick "Every new article" to subscribe to a blog or a Substack: everything it publishes then shows up in Discover, not just the best matches.
• Your library at mco.dev/memex: search titles, tags, notes and article text, filter by tag or site, and see what's similar to any article.
• Discover: every night a job in your own GitHub account reads what's new on the sites you watch and suggests the articles closest in meaning to the ones you saved. Tomorrow's picks learn from everything you save.

GETTING STARTED
1. Open https://mco.dev/memex/ and follow the three steps: make your private library repo on GitHub from the template, make a key (a fine-grained access token for that one repo), and connect.
2. In Memex's Settings, press "Copy code for the extension".
3. Open this extension and paste the code. That's it.

PRIVACY
The extension reads a page only when you ask it to. Saving a page reads its address, title, summary, site name and first paragraphs, and any text you've selected. Watching a site saves its name and address and the RSS feeds it advertises. It sends what you save only to GitHub, into your own private repository, using the token you created. If you press Share, the page's title and link go to the app or person you pick, or the link is copied. If you press Summarize, and only then, the page's address, title and text go to Anthropic, using your own API key; your tags and note don't. The same goes for an article you summarize at mco.dev/memex, on a site you've allowed. Nothing goes to the developer, and there are no analytics, ads or trackers. Discovery runs inside your GitHub account, and its language model runs there too, so discovery sends nothing to an AI service. Privacy policy: https://mco.dev/memex/privacy.html

PERMISSIONS
• Active tab and scripting: read the page you're on, only when you open Memex on it, press Summarize or choose Memex from the right-click menu.
• Access to a site (optional): Memex asks for one site at a time, only when you press "Read the whole article" at mco.dev/memex. You can take it back at any time.
• Context menus: the "Add page to Memex", "Add link to Memex" and "Watch this site in Memex" menu items.
• Storage: remembers your repository name, your access token, a copy of your library and, if you use Summarize, your Anthropic API key, on your computer.

Named after the memex, the desk Vannevar Bush imagined in 1945's "As We May Think". Not affiliated with GitHub or with any other product called Memex.

Help and source code: https://github.com/mco-gh/memex
```

**Category**: Productivity → Workflow & Planning (or Tools, if that suits better)

**Language**: English

**Graphic assets** (all in `store-assets/`; see "Regenerating the assets" below):

| Asset | Dimensions | Status | File |
|-------|-----------|--------|------|
| Store icon | 128×128 PNG | ✅ Ready | `extension/icons/128.png` |
| Screenshot 1 | 1280×800 | ✅ Ready | `store-assets/screenshot-1.jpg` (the popup, saving an article) |
| Screenshot 2 | 1280×800 | ✅ Ready | `store-assets/screenshot-2.jpg` (the library) |
| Screenshot 3 | 1280×800 | ✅ Ready | `store-assets/screenshot-3.jpg` (Discover) |
| Small promo tile | 440×280 | ✅ Ready | `store-assets/promo-tile-440x280.jpg` |
| Marquee promo tile | 1400×560 | Not made (optional, only used if Google features it) | |

Screenshot notes: the popup in screenshot 1 is the real `popup.html`, run with a stand-in
for the browser APIs and GitHub; the article and library are the made-up sample data from
the app's demo (example.com links), not real publications.

**Official URL**: none (needs a verified domain; optional)

**Homepage URL**: https://mco.dev/memex/

**Support URL**: https://github.com/mco-gh/memex/issues

**Mature content**: No

## Privacy tab

**Single purpose**:

```
Saves the web page the user chooses (its address, title and opening text, with the user's tags and note) to the user's own Memex reading library, stored in a private GitHub repository the user owns. To help the user decide whether to save an article, it can also show a short summary of it, in the extension or in the user's library at mco.dev/memex.
```

**Permission justifications**:

| Permission | Justification to paste |
|------------|------------------------|
| `activeTab` | When the user presses the toolbar button, the keyboard shortcut or a right-click menu item, the extension reads the current tab's address and title so it can save that page, or add its site to the sites the user watches, in the user's library. It has no access to any tab the user hasn't acted on. |
| `scripting` | Runs a function in the page the user is acting on, only at that moment, to read what saving needs: title, summary, site name, image address, first paragraphs (at most 1,200 characters), selected text and RSS feed addresses. If the user presses Summarize, a second function reads the article's text (at most 120,000 characters). Optional site access (optional_host_permissions) is never requested at install. Some news sites don't let an AI service open their articles, even for a subscriber. In their own library at mco.dev/memex, the user can then press "Read the whole article", and the extension asks for access to that one site, never all sites. After that, when they press Summarize on that site's articles, the extension opens the article in a background tab, reads its text and closes the tab. The pattern is https://*/* because users choose which sites to follow. Nothing is injected otherwise. |
| `contextMenus` | Adds three right-click items: "Add page to Memex", "Add link to Memex" and "Watch this site in Memex". |
| `storage` | Keeps the user's settings on their computer: the name of their library repository, the GitHub access token they created for it, and a cached copy of their library so the popup opens instantly and can show their tags. If the user presses Share, it also keeps the title, tags and note they had typed, in case the share menu closes the popup, until they save the page or share another. If the user uses Summarize, it keeps the Anthropic API key they entered, and the last summary until the browser is closed. |

**Host permission justification** (optional, `https://*/*`). On 2026-12-31 the dashboard showed no
box for this, probably because the access is optional, so the `scripting` text above covers it. If a
box appears, or a reviewer asks, paste:

```
Optional, and never requested at install. In the user's own library at mco.dev/memex, the user can press Summarize on a suggested or saved article. Some news sites don't let an AI service open their articles, even for a subscriber. The user can then press "Read the whole article", and the extension asks for access to that one site (for example https://*.nytimes.com/*), never to all sites. When the user presses Summarize on an article from an allowed site, the extension opens it in a background tab, reads the article's text with the same function as the toolbar button's Summarize, and closes the tab. The list is https://*/* because users choose which sites to follow, so they can't be known in advance.
```

`externally_connectable` lets only https://mco.dev/memex/* ask for this. No permission is needed
for the services the extension talks to: api.github.com and api.anthropic.com both allow
cross-origin requests.

**Remote code**: No, I am not using remote code. (All JavaScript is in the package,
including Anthropic's SDK, `vendor/anthropic.js`, which is minified but not obfuscated.)

**Data usage**: tick these, because what the user saves is sent to GitHub (into the user's
own repository), and a page they ask to summarize is sent to Anthropic (with the user's own key):

- [x] **Authentication information**: the GitHub access token the user pastes in, kept in extension storage and sent only to GitHub to read and write the user's repository; and, if they use Summarize, their Anthropic API key, sent only to Anthropic.
- [x] **Web history**: the address and title of each page the user chooses to save or summarize. (Not their browsing history: only pages they press a button on.)
- [x] **Website content**: the summary, first paragraphs and selected text of a page the user chooses to save, and the text of a page they choose to summarize.

Leave the rest unticked (no personally identifiable info, health, financial, personal
communications, location or user activity).

Certifications (check all three):
- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

(Sending the saved page to the user's own GitHub repository is the extension's single
purpose, done at the user's request, which is an approved use. So is sending a page to
Anthropic for the summary the user asked for, with their own account.)

**Privacy policy URL**: https://mco.dev/memex/privacy.html

**Test instructions**: leave **Username** and **Password** empty. In **Additional
instructions** (500 characters at most) paste this, with the connection code from "Before
you start" in place of the last line. It's about 285 characters plus the code (about 186),
so it fits:

```
Memex saves pages to the user's own GitHub repo. To test: open the extension, paste the code below, press Connect. On any article (e.g. https://jvns.ca/) press the toolbar button, add a tag, press "Add to Memex"; it shows "Added to your library". The right-click menu has the same items.

<paste the code you copied in "Before you start">
```

## Distribution tab

**Payments**: Free of charge

**Visibility**: Public

**Regions**: All regions

## After approval

1. Update the **Version History** table below (Status: Published, with the date).
2. Tell Claude the listing's address (it looks like
   `https://chromewebstore.google.com/detail/memex/…`), so the Memex About box can offer
   an **Add to Chrome** button instead of the ZIP download, as Starweight's page does.

## Updating to 0.7.0

1. Check Summarize once with your own Anthropic key, on a real article, using `dist/chrome`
   (**Load unpacked** on `chrome://extensions`).
2. Open the [dashboard](https://chrome.google.com/webstore/devconsole), choose **Memex**, then
   **Package → Upload new package**, and pick `dist/memex-chrome.zip`.
3. **Store listing** tab: replace the description with the one above (a "Summarize" line is
   new, and the Privacy and Permissions parts mention it).
4. **Privacy** tab: replace the single purpose and the `scripting` and `storage`
   justifications with the ones above. The data usage ticks stay the same.
5. **Test instructions** tab: the connection code reviewers already have works only while its
   `memex-review` repo and token still exist (the token was set to last 30 days). If either
   is gone, make the test library again (step 2 of "Before you start") and replace the old
   code. Never give reviewers an Anthropic key: Summarize is optional, and without one it shows the key form.
6. Press **Submit for review**. The updated privacy policy must be live on mco.dev by then.

There are no new permissions, so people who have it installed won't be asked anything.

## Updating to 0.8.0

1. Try it once in Chrome with `dist/chrome` (**Load unpacked** on `chrome://extensions`): see
   the README for `memex:extension-id`. The web app that asks for it must be live on mco.dev.
2. [Dashboard](https://chrome.google.com/webstore/devconsole) → **Memex** → **Package → Upload
   new package**: `dist/memex-chrome.zip`.
3. **Store listing**: replace the description with the one above.
4. **Privacy**: replace the single purpose and the `scripting` justification, and the host
   permission one too if there's a box for it. The data usage ticks stay the same.
5. **Test instructions**: a working connection code (the test library for 0.7.0 may be deleted:
   see "Before you start"), and this:
   ```
   Host access is optional and is requested only from mco.dev/memex. To see it, connect the web app at https://mco.dev/memex/ to the test library, open Discover or Library and press Summarize on an article. This part needs an Anthropic API key of your own. If Claude can't open the article, press "Read the whole article": a small Memex window asks for access to that one site.
   ```
6. **Submit for review.** A review can take longer than usual because of the new optional access.

It asks for nothing at install or update, so nobody's copy is switched off.

## Updating to 0.8.1

Only wording changes: on a suggested article, the popup's button says
**Remove** instead of **Not for me**, and then "Removed from Discover." No new permissions.

1. **Package → Upload new package**: `dist/memex-chrome.zip`.
2. **Store listing**: replace the description with the one above.
3. **Submit for review.** Privacy and test instructions stay the same.

## Updating to 0.9.0

New: a checkbox under **Watch this site** subscribes to the site (every new article, not just
the best matches), and the popup says when an article comes from a subscription. No new permissions.

1. **Package → Upload new package**: `dist/memex-chrome.zip`.
2. **Store listing**: replace the description with the one above.
3. **Submit for review.** Privacy and test instructions stay the same.

## Future versions

Bump `version` in `extension/manifest.json`, run `scripts/package-extension.sh`, upload
the new `dist/memex-chrome.zip` on the item's **Package** page and submit it for review.
Also publish the same ZIPs as a GitHub release for people who install by hand. (Keep `@`
out of the release notes: GitHub rejected two releases with notes containing an
email-like address.)

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 0.9.0 | 2027-01-02 | Subscribe to a site: every new article, not just the best matches | Not submitted yet |
| 0.8.1 | 2026-12-31 | Remove instead of Not for me in the popup: it no longer affects what Discover picks | Published 2027-01-02 |
| 0.8.0 | 2026-12-31 | Reads whole articles for the web app's summaries, on sites the user allows; Not for me in the popup | Published 2027-01-01, superseded by 0.8.1 |
| 0.7.0 | 2026-12-30 | Summaries are saved with the article, in the extension and the web app | Published 2026-12-31, superseded by 0.8.0 |
| 0.6.0 | 2026-12-30 | Summarize button: a short summary of the page, with the user's own Anthropic key | GitHub release only: stores go from 0.5.0 to 0.7.0 |
| 0.5.0 | 2026-12-29 | Share button: sends the title and link, or copies the link | Published (live by 2026-12-30), superseded by 0.7.0 |
| 0.4.0 | 2026-12-18 | Watch this site also saves the RSS feeds the page advertises | Published, superseded by 0.5.0 |
| 0.3.1 | 2026-12-11 | New icon: a capital M with a spark; first store submission | Published 2026-12-13 |
| 0.3.0 | 2026-12-11 | First store submission: privacy policy, excerpt capped at 1,200 characters, Firefox id memex@mco.dev | Superseded by 0.3.1 |
| 0.2.0 | 2026-12-11 | Renamed from Reader to Memex; shortcut Alt+Shift+M | GitHub release only |
| 0.1.0 | 2026-12-11 | First release, as Reader | GitHub release only |

## Review Notes

### Things a reviewer might ask about

- **The access token**: the user creates it on GitHub and pastes it in (inside the
  connection code). It's stored in `chrome.storage.local` and sent only to
  api.github.com. The setup page recommends a fine-grained token limited to the one repo.
- **The name**: "memex" is Vannevar Bush's 1945 term for a personal library machine. The
  listing says it isn't affiliated with other products using the word.

- **Summaries**: only when the user presses Summarize, the page's address, title and text go to
  api.anthropic.com with the user's own API key, which is kept in `chrome.storage.local`.

### Rejection History

None yet.

## Regenerating the assets

Serve `mco.dev/apps` (`python3 -m http.server 4174`), build the extension and its test
harness, then render:

```bash
scripts/package-extension.sh
sed 's#<script type="module" src="popup.js">#<script type="module" src="../../test/popup-stub.js"></script>&#' dist/chrome/popup.html > dist/chrome/harness.html
cd store-assets
B=http://localhost:4174/memex/store-assets
node render.mjs "$B/screenshot.html?shot=popup" 1280 800 screenshot-1.jpg shot-popup.js
node render.mjs "$B/screenshot.html?shot=library" 1280 800 screenshot-2.jpg
node render.mjs "$B/screenshot.html?shot=discover" 1280 800 screenshot-3.jpg
node render.mjs "$B/tile.html" 440 280 promo-tile-440x280.jpg
```

(`render.mjs` uses Chrome Beta; set `CHROME` to use another browser binary.)
