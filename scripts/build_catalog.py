"""Build config/catalog.json: every North American resort that has an
OnTheSnow snow report page, taken from OnTheSnow's sitemap.

Run from the repo root:  .venv/bin/python scripts/build_catalog.py
Names come from the URL slug; the exact name, coordinates and elevations
are read from the resort's page when it is added.
"""
import json
import re
import sys
from pathlib import Path

import httpx

SITEMAP = "https://www.onthesnow.com/sitemap_website.xml"
OUT = Path(__file__).resolve().parent.parent / "config" / "catalog.json"

# OnTheSnow region slug -> (display name, country)
REGIONS = {
    "alaska": ("Alaska", "US"), "arizona": ("Arizona", "US"), "california": ("California", "US"),
    "colorado": ("Colorado", "US"), "connecticut": ("Connecticut", "US"), "idaho": ("Idaho", "US"),
    "illinois": ("Illinois", "US"), "indiana": ("Indiana", "US"), "iowa": ("Iowa", "US"),
    "maine": ("Maine", "US"), "maryland": ("Maryland", "US"), "massachusetts": ("Massachusetts", "US"),
    "michigan": ("Michigan", "US"), "minnesota": ("Minnesota", "US"), "missouri": ("Missouri", "US"),
    "montana": ("Montana", "US"), "nevada": ("Nevada", "US"), "new-hampshire": ("New Hampshire", "US"),
    "new-jersey": ("New Jersey", "US"), "new-mexico": ("New Mexico", "US"), "new-york": ("New York", "US"),
    "north-carolina": ("North Carolina", "US"), "ohio": ("Ohio", "US"), "oregon": ("Oregon", "US"),
    "pennsylvania": ("Pennsylvania", "US"), "rhode-island": ("Rhode Island", "US"),
    "south-dakota": ("South Dakota", "US"), "tennessee": ("Tennessee", "US"), "utah": ("Utah", "US"),
    "vermont": ("Vermont", "US"), "virginia": ("Virginia", "US"), "washington": ("Washington", "US"),
    "west-virginia": ("West Virginia", "US"), "wisconsin": ("Wisconsin", "US"), "wyoming": ("Wyoming", "US"),
    "alberta": ("Alberta", "CA"), "british-columbia": ("British Columbia", "CA"),
    "manitoba": ("Manitoba", "CA"), "new-brunswick": ("New Brunswick", "CA"),
    "newfoundland-and-labrador": ("Newfoundland and Labrador", "CA"), "nova-scotia": ("Nova Scotia", "CA"),
    "ontario": ("Ontario", "CA"), "quebec": ("Quebec", "CA"), "saskatchewan": ("Saskatchewan", "CA"),
    "yukon": ("Yukon", "CA"),
}

SMALL = {"and", "of", "the", "at", "on"}


def title_from_slug(slug: str) -> str:
    words = slug.split("-")
    out = []
    for i, w in enumerate(words):
        out.append(w if (i and w in SMALL) else w.capitalize())
    return " ".join(out)


def main() -> int:
    r = httpx.get(SITEMAP, headers={"User-Agent": "ski-conditions-api/0.1"}, timeout=60, follow_redirects=True)
    r.raise_for_status()
    paths = sorted(set(re.findall(r"https://www\.onthesnow\.com/([a-z-]+/[a-z0-9-]+)/skireport</loc>", r.text)))
    catalog, skipped = [], set()
    for p in paths:
        region_slug, slug = p.split("/")
        if region_slug not in REGIONS:
            skipped.add(region_slug)
            continue
        region, country = REGIONS[region_slug]
        catalog.append({"path": p, "name": title_from_slug(slug), "region": region, "country": country})
    OUT.write_text(json.dumps(catalog, indent=1) + "\n")
    print(f"wrote {len(catalog)} resorts to {OUT}")
    if skipped:
        print("skipped regions (not North America):", ", ".join(sorted(skipped)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
