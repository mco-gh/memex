#!/bin/bash
# Builds the browser extension from extension/ plus the shared/ modules the web app
# also uses:
#
#   dist/chrome/   and dist/memex-chrome.zip    Chrome, Edge, Brave (Load unpacked: dist/chrome)
#   dist/firefox/  and dist/memex-firefox.zip   Firefox
#   dist/memex-source.zip                       the source, for Mozilla's reviewers: they ask
#                                               for it because vendor/anthropic.js is bundled
#
# Firefox gets a different background key (it runs background scripts, not a service
# worker) and browser_specific_settings: its add-on id (memex@mco.dev: permanent once on Firefox Add-ons, never change it)
# and its data collection declaration (what is sent to GitHub and Anthropic). They're added here, not in manifest.json,
# because Chrome lists unknown keys as errors.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist

for target in chrome firefox; do
  out="dist/$target"
  mkdir -p "$out/shared" "$out/vendor"
  cp extension/*.html extension/*.css extension/*.js "$out/"
  cp -R extension/icons "$out/"
  cp shared/lib.js shared/github.js shared/share.js shared/summarize.js "$out/shared/"
  cp vendor/anthropic.js "$out/vendor/"
done

node -e '
  const m = require("./extension/manifest.json");
  m.background = { scripts: ["background.js"], type: "module" };
  // Web pages can only talk to an extension in Chrome, so there reading for the app has no use.
  delete m.externally_connectable;
  delete m.optional_host_permissions;
  m.browser_specific_settings = {
    gecko: { id: "memex@mco.dev", strict_min_version: "140.0", data_collection_permissions: { required: ["browsingActivity", "websiteContent", "authenticationInfo"] } },
  };
  process.stdout.write(JSON.stringify(m, null, 2) + "\n");
' > dist/firefox/manifest.json
cp extension/manifest.json dist/chrome/manifest.json

for target in chrome firefox; do
  (cd "dist/$target" && zip -qrX "../memex-$target.zip" . -x '*.DS_Store')
done

# Not when run from that ZIP itself, which has no git history.
if git rev-parse --show-toplevel >/dev/null 2>&1; then
  git ls-files --cached --others --exclude-standard -- extension shared vendor build scripts README.md LICENSE NOTICE | zip -qX dist/memex-source.zip -@
fi

echo "Built version $(node -p "require('./extension/manifest.json').version"):"
ls -l dist/*.zip | awk '{print "  " $NF " (" $5 " bytes)"}'
