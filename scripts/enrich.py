#!/usr/bin/env python3
"""Collect extra fun facts for each flight into data/enrich.json.

For every flight date: a few news headlines (Wikipedia's Current Events
portal), the most-read Wikipedia articles, and the #1 song on the Billboard
Hot 100 that week. For every tail number: build year, serial number, engines
and registered owner (FAA registry for US "N" aircraft, adsbdb otherwise).

The site reads data/enrich.json from its own folder, so this works on hosts
that block pages from fetching other sites. Entries already in the file are
kept; only missing ones are fetched. Re-run after adding flights:

    python3 scripts/enrich.py            # uses data/flights.csv
    python3 scripts/enrich.py --refresh  # refetch everything
"""
import csv
import datetime as dt
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "flights.csv"
OUT_PATH = ROOT / "data" / "enrich.json"
UA = "flight-log-enrich/1.0 (personal static site)"

DATE_HEADERS = {"date", "flightdate", "departuredate", "day", "when"}
REG_HEADERS = {"registration", "reg", "tail", "tailnumber"}


def get(url, as_json=True):
    """Fetch a URL, backing off and retrying when a service rate-limits us."""
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read().decode("utf-8", "replace")
            break
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503) or attempt == 4:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 10 * 2 ** attempt
            print(f"  rate-limited, waiting {wait}s", file=sys.stderr)
            time.sleep(wait)
    time.sleep(1.0)  # be polite to free services
    return json.loads(body) if as_json else body


def norm(h):
    return re.sub(r"[^a-z0-9]", "", h.lower())


def parse_date(s):
    s = (s or "").strip()
    for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%d %b %Y", "%b %d, %Y", "%B %d, %Y"):
        try:
            return dt.datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    return None


def read_flights():
    with open(CSV_PATH, newline="", encoding="utf-8") as f:
        rows = list(csv.reader(f))
    head = [norm(h) for h in rows[0]]
    di = next((i for i, h in enumerate(head) if h in DATE_HEADERS), None)
    ri = next((i for i, h in enumerate(head) if h in REG_HEADERS), None)
    dates, regs = set(), set()
    for r in rows[1:]:
        if di is not None and di < len(r) and (d := parse_date(r[di])):
            dates.add(d)
        if ri is not None and ri < len(r) and r[ri].strip():
            regs.add(r[ri].strip().upper())
    return sorted(dates), sorted(regs)


# ---- News: Wikipedia Current Events portal ----

# Lighter topics first, so the bubble isn't all wars and disasters.
CATEGORY_ORDER = ["sports", "arts", "science", "business", "politics", "international",
                  "law", "health", "disasters", "armed"]


def clean_wikitext(s):
    s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"\s*\[https?://\S+\s+\([^\]]*\)\]", "", s)  # source links: [url (Reuters)]
    s = re.sub(r"\s*\(\[https?://[^\]]*\](?:\s*\[https?://[^\]]*\])*\)", "", s)  # ([url Reuters])
    s = re.sub(r"\[https?://\S+\s+([^\]]+)\]", r"\1", s)
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", r"\1", s)
    s = re.sub(r"\{\{[^}]*\}\}", "", s)
    s = re.sub(r"'{2,}", "", s)
    return html.unescape(re.sub(r"\s+", " ", s)).strip()


def news_for(d):
    page = f"Portal:Current_events/{d.year}_{d.strftime('%B')}_{d.day}"
    url = ("https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&page="
           + urllib.parse.quote(page))
    text = get(url).get("parse", {}).get("wikitext", "")
    items, cat = [], ""
    for line in text.splitlines():
        m = re.match(r"^;?\s*'''(.+?)'''\s*$", line.strip())
        if m:
            cat = m.group(1).lower()
            continue
        m = re.match(r"^(\*+)\s*(.+)$", line)
        if not m:
            continue
        sentence = clean_wikitext(m.group(2))
        # Keep full news sentences, not the short topic headers above them.
        if len(sentence) > 50 and sentence.endswith("."):
            rank = next((i for i, k in enumerate(CATEGORY_ORDER) if k in cat), len(CATEGORY_ORDER))
            items.append((rank, sentence))
    picked, seen = [], set()
    for rank, s in sorted(items, key=lambda x: x[0]):
        if rank in seen:
            continue
        seen.add(rank)
        picked.append(s if len(s) <= 220 else s[:217].rsplit(" ", 1)[0] + "…")
        if len(picked) == 3:
            break
    return picked


def most_read_for(d):
    url = f"https://en.wikipedia.org/api/rest_v1/feed/featured/{d.year}/{d.month:02d}/{d.day:02d}"
    arts = get(url).get("mostread", {}).get("articles", [])
    skip = re.compile(r"^(Main Page|Special:|Lists? of|Deaths in|\d{4} in )", re.I)
    return [a["normalizedtitle"] for a in arts if not skip.search(a["normalizedtitle"])][:3]


# ---- Songs: Billboard Hot 100 (mhollingshead/billboard-hot-100) ----

BB = "https://raw.githubusercontent.com/mhollingshead/billboard-hot-100/main"


def song_for(d, chart_dates):
    # A chart is dated by the Saturday its week ends on: use the first chart on
    # or after the flight, or the latest one if the flight is newer than all.
    iso = d.isoformat()
    week = next((c for c in chart_dates if c >= iso), chart_dates[-1] if chart_dates else None)
    if not week:
        return None
    top = get(f"{BB}/date/{week}.json")["data"][0]
    return {"title": top["song"], "artist": top["artist"], "chart": week, "weeks": top.get("weeks_on_chart")}


# ---- Aircraft: FAA registry (US) and adsbdb ----

def faa_for(reg):
    n = reg[1:] if reg.startswith("N") else reg
    try:
        page = get("https://registry.faa.gov/AircraftInquiry/Search/NNumberResult?nNumberTxt="
                   + urllib.parse.quote(n), as_json=False)
    except Exception as e:
        print(f"  faa {reg}: {e}", file=sys.stderr)
        return {}
    cells = [html.unescape(re.sub(r"<[^>]+>", "", c)).strip()
             for c in re.findall(r"<td[^>]*>(.*?)</td>", page, flags=re.S)]
    pairs = {}
    for k, v in zip(cells, cells[1:]):
        pairs.setdefault(k, v)  # first occurrence: the aircraft, not deregistered records
    pick = lambda k: (pairs.get(k) or "").strip() or None
    return {
        "built": pick("MFR Year"), "serial": pick("Serial Number"), "maker": pick("Manufacturer Name"),
        "model": pick("Model"), "engineMaker": pick("Engine Manufacturer"), "engineModel": pick("Engine Model"),
        "airworthy": pick("A/W Date"), "owner": pick("Name"),
    }


def adsbdb_for(reg):
    try:
        a = get("https://api.adsbdb.com/v0/aircraft/" + urllib.parse.quote(reg))["response"]
        a = a["aircraft"] if isinstance(a, dict) else {}
    except Exception:
        return {}
    return {"owner": a.get("registered_owner"), "country": a.get("registered_owner_country_name"),
            "type": " ".join(x for x in [a.get("manufacturer"), a.get("type")] if x) or None}


def aircraft_for(reg):
    out = adsbdb_for(reg)
    if not out and "-" not in reg and re.match(r"^[A-Z]{2}[A-Z]{3}$", reg):
        out = adsbdb_for(reg[:2] + "-" + reg[2:])  # e.g. "LNRKN" typed without its dash
    if reg.startswith("N"):
        out.update({k: v for k, v in faa_for(reg).items() if v})
    return {k: v for k, v in out.items() if v}


def main():
    refresh = "--refresh" in sys.argv
    old = {} if refresh or not OUT_PATH.exists() else json.loads(OUT_PATH.read_text())
    days, planes = old.get("days", {}), old.get("aircraft", {})
    dates, regs = read_flights()
    today = dt.date.today()

    chart_dates = []
    if refresh or any(d.isoformat() not in days for d in dates) or today in dates:
        chart_dates = get(f"{BB}/valid_dates.json")

    for d in dates:
        key = d.isoformat()
        if key in days and not refresh and d < today:
            continue  # today's page may still be filling in, so refetch it
        print(f"day {key}")
        try:
            days[key] = {"news": news_for(d), "mostRead": most_read_for(d), "song": song_for(d, chart_dates)}
        except Exception as e:
            print(f"  skipped {key} (will retry next run): {e}", file=sys.stderr)

    for reg in regs:
        if reg in planes and not refresh:
            continue
        print(f"aircraft {reg}")
        planes[reg] = aircraft_for(reg)

    OUT_PATH.write_text(json.dumps({
        "generated": today.isoformat(),
        "sources": {"news": "Wikipedia Current Events portal", "mostRead": "Wikipedia",
                    "song": "Billboard Hot 100 via github.com/mhollingshead/billboard-hot-100",
                    "aircraft": "FAA aircraft registry; adsbdb.com"},
        "days": dict(sorted(days.items())), "aircraft": dict(sorted(planes.items())),
    }, indent=1, ensure_ascii=False) + "\n")
    print(f"Wrote {OUT_PATH.relative_to(ROOT)}: {len(days)} days, {len(planes)} aircraft")


if __name__ == "__main__":
    main()
