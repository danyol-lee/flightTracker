#!/bin/sh
# Saves a copy of the Google Sheet into data/flights.csv, for hosts that
# block the page from fetching the live sheet. Run before republishing.
set -e
cd "$(dirname "$0")/.."
ID=$(grep '^ *sheetUrl:' config.js | sed -n 's|.*spreadsheets/d/\([A-Za-z0-9_-]*\).*|\1|p')
[ -n "$ID" ] || { echo "No sheet link in config.js" >&2; exit 1; }
curl -sfL "https://docs.google.com/spreadsheets/d/$ID/gviz/tq?tqx=out:csv" -o data/flights.csv
echo "Saved $(($(wc -l < data/flights.csv))) rows to data/flights.csv"
