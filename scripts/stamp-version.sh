#!/bin/sh
# Stamps the ?v= tags in index.html with a version derived from the site's
# CSS and JS, so a browser that still has an old file cached fetches the new
# one instead of mixing two deploys.
#
#   scripts/stamp-version.sh           stamp from the files on disk
#   scripts/stamp-version.sh --staged  stamp from what is staged for commit
#                                      (run by .githooks/pre-commit)
#
# The tag only changes when one of those files changes. With --staged, only
# the version tags are written into the staged index.html: other unstaged
# edits to it stay unstaged.
set -e
cd "$(dirname "$0")/.."
ASSETS="style.css config.js js"
stamp() { sed -E "s/\?v=[A-Za-z0-9]+/?v=$1/g"; }

if [ "$1" = "--staged" ]; then
  git cat-file -e :index.html 2>/dev/null || exit 0
  VER=$(git ls-files -s -- $ASSETS | awk '{print $2, $4}' | git hash-object --stdin | cut -c1-8)
  HTML=$(git show :index.html)
  MODULES=$(git ls-files -- config.js 'js/*.js')
else
  # Same "blob path" list as --staged, so both modes agree on the tag.
  VER=$(git ls-files -co --exclude-standard -- $ASSETS | sort |
    while read -r f; do echo "$(git hash-object "$f") $f"; done | git hash-object --stdin | cut -c1-8)
  HTML=$(cat index.html)
  MODULES=$(ls config.js js/*.js)
fi

# Nothing to stamp until index.html has ?v= tags (e.g. older commits).
printf '%s' "$HTML" | grep -q '?v=' || exit 0

# Every local module needs an import-map entry, or its imports go untagged.
for f in $MODULES; do
  printf '%s' "$HTML" | grep -q "\"./$f\": \"./$f?v=" ||
    { echo "stamp-version: add \"./$f\": \"./$f?v=dev\" to the import map in index.html" >&2; exit 1; }
done

if [ "$1" = "--staged" ]; then
  MODE=$(git ls-files -s index.html | cut -d' ' -f1)
  BLOB=$(printf '%s\n' "$HTML" | stamp "$VER" | git hash-object -w --stdin)
  git update-index --cacheinfo "$MODE,$BLOB,index.html"
fi
tmp=$(mktemp)
stamp "$VER" < index.html > "$tmp" && cat "$tmp" > index.html
rm -f "$tmp"
echo "stamp-version: assets tagged ?v=$VER"
