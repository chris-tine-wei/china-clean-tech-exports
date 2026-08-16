#!/usr/bin/env python3
"""
Build data/china-demand-gdp.json for Part 2's "electricity intensity" chapter.

Inputs (both already in data/, both openly licensed):
  * electricity-demand.csv
        Our World in Data export of Ember - Yearly Electricity Data (2026).
        Column "Electricity demand" is in terawatt-hours. CC-BY-4.0.
  * API_NY.GDP.MKTP.KD.ZG_DS2_en_csv_v2_57.csv
        World Bank World Development Indicators, "GDP growth (annual %)",
        i.e. real GDP growth. CC-BY-4.0.

Method
------
The World Bank file gives GDP *growth rates*, not levels, so real GDP is
reconstructed as a chained index (2000 = 100) by compounding those rates.
Electricity intensity is then demand / GDP-index, itself re-indexed to
2000 = 100.

Why intensity rather than two indexed lines: a two-line indexed chart is
strongly base-year sensitive here. Measured to 2025 the annualised gap
between electricity and GDP growth is +0.01pp from a 2010 base but +1.03pp
from a 2019 base - same data, opposite impressions. The *shape* of the
intensity curve does not depend on that choice, so it is the honest visual.

Run from the project root:  python scripts/2026-07-21-build-demand-gdp.py
"""

import csv
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")

EMBER = os.path.join(DATA, "electricity-demand.csv")
WB = os.path.join(DATA, "API_NY.GDP.MKTP.KD.ZG_DS2_en_csv_v2_57.csv")
OUT = os.path.join(DATA, "china-demand-gdp.json")

START, END, BASE = 2000, 2025, 2000


def load_demand():
    """China electricity demand in TWh, keyed by year."""
    out = {}
    with open(EMBER, encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            if row["Code"] == "CHN":
                out[int(row["Year"])] = float(row["Electricity demand"])
    return out


def load_gdp_growth():
    """China real GDP growth (annual %), keyed by year."""
    with open(WB, encoding="utf-8-sig") as fh:
        rows = list(csv.reader(fh))
    header, start = None, None
    for i, row in enumerate(rows):
        if row and row[0] == "Country Name":
            header, start = row, i + 1
            break
    if header is None:
        raise SystemExit("Could not find the header row in the World Bank file.")
    for row in rows[start:]:
        if row and row[1] == "CHN":
            return {
                int(y): float(row[j])
                for j, y in enumerate(header)
                if y.isdigit() and row[j].strip()
            }
    raise SystemExit("No CHN row found in the World Bank file.")


def main():
    demand = load_demand()
    growth = load_gdp_growth()

    years = [y for y in range(START, END + 1) if y in demand and y in growth]
    missing = [y for y in range(START, END + 1) if y not in demand or y not in growth]
    if missing:
        print("Warning - years missing from one or both sources:", missing)

    # Real GDP as a chained index, BASE = 100.
    gdp_index = {BASE: 100.0}
    for y in range(BASE + 1, END + 1):
        gdp_index[y] = gdp_index[y - 1] * (1 + growth[y] / 100.0)

    # Electricity intensity = demand per unit of real GDP, re-indexed to BASE = 100.
    raw = {y: demand[y] / gdp_index[y] for y in years}
    intensity = {y: raw[y] / raw[BASE] * 100.0 for y in years}

    # Per-year growth rates and the gap between them.
    rows = []
    for y in years:
        dg = (demand[y] / demand[y - 1] - 1) * 100 if (y - 1) in demand else None
        gg = growth.get(y)
        rows.append(
            {
                "year": y,
                "demandTWh": round(demand[y], 1),
                "demandGrowthPct": None if dg is None else round(dg, 2),
                "gdpGrowthPct": None if gg is None else round(gg, 2),
                "gapPP": None if (dg is None or gg is None) else round(dg - gg, 2),
                "intensityIndex": round(intensity[y], 1),
            }
        )

    def avg(lo, hi, key):
        vals = [r[key] for r in rows if lo <= r["year"] <= hi and r[key] is not None]
        return round(sum(vals) / len(vals), 2) if vals else None

    def phase(lo, hi, label, note):
        return {
            "from": lo,
            "to": hi,
            "label": label,
            "note": note,
            "intensityFrom": round(intensity[lo], 1),
            "intensityTo": round(intensity[hi], 1),
            "avgDemandGrowthPct": avg(lo, hi, "demandGrowthPct"),
            "avgGdpGrowthPct": avg(lo, hi, "gdpGrowthPct"),
            "avgGapPP": avg(lo, hi, "gapPP"),
        }

    payload = {
        "_meta": {
            "title": "China: electricity demand vs real GDP, 2000-2025",
            "sources": [
                {
                    "name": "Ember - Yearly Electricity Data (2026), via Our World in Data",
                    "url": "https://ember-energy.org/data/yearly-electricity-data/",
                    "field": "electricity demand, terawatt-hours",
                    "retrieved": "2026-04-24",
                    "license": "CC-BY-4.0",
                },
                {
                    "name": "World Bank, World Development Indicators",
                    "url": "https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG",
                    "field": "GDP growth (annual %), indicator NY.GDP.MKTP.KD.ZG",
                    "retrieved": "2026-07-13",
                    "license": "CC-BY-4.0",
                },
            ],
            "method": (
                "Real GDP reconstructed as a chained index (2000=100) by compounding "
                "World Bank annual real growth rates, because the source file supplies "
                "growth rates rather than levels. Electricity intensity = Ember demand "
                "divided by that GDP index, re-indexed to 2000=100."
            ),
            "why_intensity": (
                "A two-line indexed chart of demand vs GDP is strongly base-year "
                "sensitive for this series: the annualised gap through 2025 is +0.01pp "
                "from a 2010 base but +1.03pp from a 2019 base. The shape of the "
                "intensity curve is invariant to that choice, so it is the defensible "
                "visual."
            ),
            "caveats": [
                "Intensity mixes two providers (Ember demand, World Bank GDP). Both are "
                "annual and calendar-year, but they are not a single harmonised series.",
                "2025 figures are the latest available and may be revised.",
                "Electricity intensity is not the same as energy intensity - it excludes "
                "direct fuel use, so electrification alone can raise it even where total "
                "energy efficiency improves.",
                "Rising intensity is not automatically bad. Substituting electricity for "
                "coal and oil in transport and industry pushes it up while cutting "
                "emissions.",
            ],
            "generated_by": "scripts/2026-07-21-build-demand-gdp.py",
            "baseYear": BASE,
        },
        "series": rows,
        "phases": [
            phase(
                2000,
                2007,
                "The industrial climb",
                "Heavy industry drove electricity up faster than the economy.",
            ),
            phase(
                2011,
                2016,
                "The efficiency decade",
                "Electricity grew more slowly than GDP. The textbook decoupling story.",
            ),
            phase(
                2017,
                2024,
                "Re-coupling",
                "Intensity turns back up as EVs, data centres, cooling and clean-tech "
                "manufacturing pull hard on the grid.",
            ),
        ],
        "headline": {
            "peak2007": round(intensity[2007], 1),
            "trough2016": round(intensity[2016], 1),
            "latest2025": round(intensity[2025], 1),
            "value2024": round(intensity[2024], 1),
            "gap2024PP": next(r["gapPP"] for r in rows if r["year"] == 2024),
            "gap2025PP": next(r["gapPP"] for r in rows if r["year"] == 2025),
            "avgGap2020_2025PP": avg(2020, 2025, "gapPP"),
            "avgGap2001_2010PP": avg(2001, 2010, "gapPP"),
            "demand2025TWh": round(demand[2025], 1),
            "demand2000TWh": round(demand[2000], 1),
        },
    }

    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=2)
        fh.write("\n")

    h = payload["headline"]
    print("Wrote", OUT)
    print(f"  intensity 2007 peak {h['peak2007']}, 2016 trough {h['trough2016']}, "
          f"2024 {h['value2024']}, 2025 {h['latest2025']}")
    print(f"  gap 2020-25 {h['avgGap2020_2025PP']}pp vs 2001-10 {h['avgGap2001_2010PP']}pp")
    print(f"  gap 2024 {h['gap2024PP']}pp, 2025 {h['gap2025PP']}pp")


if __name__ == "__main__":
    main()
