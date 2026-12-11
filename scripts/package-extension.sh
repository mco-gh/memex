#!/bin/bash
# Builds the browser extension from extension/ plus the shared/ modules the web app
# also uses:
#
#   dist/chrome/   and dist/reader-chrome.zip    Chrome, Edge, Brave (Load unpacked: dist/chrome)
#   dist/firefox/  and dist/reader-firefox.zip   Firefox
#
# Firefox gets a different background key (it runs background scripts, not a service
# worker) and browser_specific_settings: its add-on id (reader@mco.dev, never change it)
# and the "collects no data" declaration. They're added here, not in manifest.json,
# because Chrome lists unknown keys as errors.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist

for target in chrome firefox; do
  out="dist/$target"
  mkdir -p "$out/shared"
  cp extension/*.html extension/*.css extension/*.js "$out/"
  cp -R extension/icons "$out/"
  cp shared/lib.js shared/github.js "$out/shared/"
done

node -e '
  const m = require("./extension/manifest.json");
  m.background = { scripts: ["background.js"], type: "module" };
  m.browser_specific_settings = {
    gecko: { id: "reader@mco.dev", strict_min_version: "140.0", data_collection_permissions: { required: ["none"] } },
  };
  process.stdout.write(JSON.stringify(m, null, 2) + "\n");
' > dist/firefox/manifest.json
cp extension/manifest.json dist/chrome/manifest.json

for target in chrome firefox; do
  (cd "dist/$target" && zip -qrX "../reader-$target.zip" . -x '*.DS_Store')
done

echo "Built version $(node -p "require('./extension/manifest.json').version"):"
ls -l dist/*.zip | awk '{print "  " $NF " (" $5 " bytes)"}'
