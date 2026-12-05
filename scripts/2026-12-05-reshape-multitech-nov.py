#!/usr/bin/env python3
"""
Generate per-technology flow-map data for the tech toggle.

Solar PV keeps its existing hand-tuned files (data/flows.json,
data/flows-monthly.json) untouched — this script only emits the *other*
technology layers the toggle swaps in: EVs, Batteries, Wind, Grid.

Each layer is written in the SAME schema the app already consumes, so the
toggle can drop it straight onto the map:

    data/flows-<tech>.json          {meta, months, countries:[{name,region,last12}], worldMonthly}
    data/flows-monthly-<tech>.json  {months, series:{country:[int $M per month]}}

The 16-month window and country coordinate lookup are shared with solar so the
timeline scrubber and arcs line up across every layer.

INPUT  (download once from Ember; CC-BY-4.0):
    data/clean_tech_exports_full_release_monthly_Nov.csv
    https://ember-energy.org/data/china-cleantech-export-data/

Usage:  python scripts/2026-07-02-reshape-multitech.py
"""

import json
import os
import sys

import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")

RAW = os.path.join(DATA, "clean_tech_exports_full_release_monthly_Nov.csv")
CENTROIDS = os.path.join(DATA, "country-centroids.json")
SOLAR_FLOWS = os.path.join(DATA, "flows.json")   # source of truth for the shared month window

N_TOP_GLOBAL = 30   # top destinations per tech, by last-12-month value

# toggle key -> Ember "Commodity category" name
TECHS = {
    "ev": "EVs",
    "battery": "Batteries",
    "wind": "Wind",
    "grid": "Grid",
}


def m(usd):
    """USD -> USD millions, 1 dp."""
    return round(usd / 1e6, 1)


def main():
    if not os.path.exists(RAW):
        sys.exit(
            f"Raw CSV not found at:\n  {RAW}\n\n"
            "Download 'China Cleantech Data - by technology category (CSV)' from\n"
            "https://ember-energy.org/data/china-cleantech-export-data/\n"
            "and save it into the data/ folder with that exact filename."
        )

    # shared month window (matches solar exactly so layers stay comparable)
    solar = json.load(open(SOLAR_FLOWS, encoding="utf-8"))
    months = [x["Date"] if isinstance(x, dict) else x for x in solar["months"]]
    last12 = months[-12:]

    with open(CENTROIDS, encoding="utf-8") as f:
        cen = json.load(f)
    cen_keys = {k for k in cen if not k.startswith("_")}

    df = pd.read_csv(RAW)
    df.columns = [c.strip() for c in df.columns]
    df = df.rename(columns={
        "Area": "area", "Date": "date", "Area type": "area_type",
        "Region": "region", "Commodity category": "category",
        "Amount (USD)": "usd",
    })
    df["date"] = pd.to_datetime(df["date"]).dt.strftime("%Y-%m-%d")
    df["usd"] = pd.to_numeric(df["usd"], errors="coerce").fillna(0.0)

    countries = df[df["area_type"] == "Country or economy"].copy()
    region_of = dict(zip(countries["area"], countries["region"]))

    for key, cat in TECHS.items():
        cc = countries[countries["category"] == cat]

        # top destinations by last-12-month value that have a centroid
        l12 = cc[cc["date"].isin(last12)]
        tot = l12.groupby("area")["usd"].sum().sort_values(ascending=False)
        picked, dropped = [], []
        for name in tot.index:
            (picked if name in cen_keys else dropped).append(name)
            if len(picked) >= N_TOP_GLOBAL:
                break

        def monthly_series(frame):
            g = frame.groupby("date")["usd"].sum()
            return [m(float(g.get(d, 0.0))) for d in months]

        country_objs, series = [], {}
        for name in picked:
            sub = cc[cc["area"] == name]
            country_objs.append({
                "name": name,
                "region": region_of.get(name, ""),
                "last12": m(float(tot.get(name, 0.0))),
            })
            series[name] = [int(round(v)) for v in monthly_series(sub)]

        world_rows = df[(df["area"] == "World") & (df["category"] == cat)]
        world_monthly = monthly_series(world_rows)

        payload = {
            "meta": {
                "source": "Ember China Cleantech Export Data (by technology category)",
                "source_url": "https://ember-energy.org/data/china-cleantech-export-data/",
                "license": "CC-BY-4.0",
                "units": "USD millions",
                "generated": "2026-07-02",
                "tech": cat,
                "note": f"China {cat} exports by destination, monthly USD millions. "
                        "last12 = trailing 12-month value.",
            },
            "months": months,
            "countries": country_objs,
            "worldMonthly": world_monthly,
        }
        with open(os.path.join(DATA, f"flows-{key}.json"), "w", encoding="utf-8") as f:
            json.dump(payload, f, separators=(",", ":"))
        with open(os.path.join(DATA, f"flows-monthly-{key}.json"), "w", encoding="utf-8") as f:
            json.dump({"months": months, "series": series}, f, separators=(",", ":"))

        note = f"  (dropped, no centroid: {', '.join(dropped)})" if dropped else ""
        print(f"wrote flows-{key}.json + flows-monthly-{key}.json  "
              f"({len(country_objs)} countries){note}")


if __name__ == "__main__":
    main()
