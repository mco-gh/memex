# My Memex library

This private repository is your [Memex](https://mco.dev/memex/) library: the articles you've saved, the sites you watch, and the suggestions Memex finds for you each night.

- **`library.json`** is your library. The Memex app and browser extension write to it with the access token you gave them; you can also read and edit it here.
- **`.memex/`** is written by the nightly **Discover** workflow (`.github/workflows/discover.yml`): the text and meaning vectors of what you've saved, the state of each watched site, and tonight's suggestions.

Keep this repository **private**. Nobody else can see it, and every change is in its history, so nothing you save is ever really lost.

## How discovery works

Every night GitHub Actions runs Memex's engine (fetched from [mco-gh/memex](https://github.com/mco-gh/memex)) here, on GitHub's computers:

1. It turns each article you saved into a list of numbers that captures what it's about, using a small language model that runs on the runner itself. Nothing is sent to an AI service.
2. It checks each site you watch for new articles, through its RSS or Atom feed if it has one, or the links on its page. If the page turns it away, it looks for a feed at the usual addresses and for the news list named in the site's robots.txt. It identifies itself as `MemexBot` and obeys each site's robots.txt.
3. It keeps the new articles closest in meaning to the ones you saved, and further from the suggestions you dismissed, as suggestions in the app.

A run takes a minute or two. Private repositories get 2,000 free Actions minutes a month, which is plenty.

To stop it, disable the workflow under **Actions → Discover → ⋯ → Disable workflow**, or delete this repository.
