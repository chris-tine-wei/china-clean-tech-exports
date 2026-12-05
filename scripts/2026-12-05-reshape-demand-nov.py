"""Rebuild Part 2 (demand.html) data on Ember's November 2026 release.

Reads data/clean_tech_exports_full_release_monthly_Nov.csv and rewrites the numbers
in data/eu-country-cards.json (series + trailing-12-month totals). Card headlines and
milestone text are kept as they are. Prints the Europe monthly battery series for the
EU_BATT constant in demand.js, plus the facts the copy depends on, for checking.
Run from the project folder:  python3 scripts/2026-12-05-reshape-demand-nov.py
"""
import csv, json, collections

RAW = "data/clean_tech_exports_full_release_monthly_Nov.csv"
CARDS = "data/eu-country-cards.json"
START, END = "2025-01", "2026-10"

vals = collections.defaultdict(dict)          # (area, cat) -> {YYYY-MM: USD millions}
europe_countries = set()
for r in csv.DictReader(open(RAW, encoding="utf-8")):
    m = r["Date"][:7]
    if r["Region"] == "Europe" and r["Area type"] == "Country or economy":
        europe_countries.add(r["Area"])
    vals[(r["Area"], r["Commodity category"])][m] = float(r["Amount (USD)"] or 0) / 1e6

all_months = sorted({m for d in vals.values() for m in d})
months = [m for m in all_months if START <= m <= END]
assert months[-1] == END, months[-1]

def series(area, cat):
    d = vals.get((area, cat), {})
    return [round(d.get(m, 0)) for m in months]

def last12(area, cat):
    d = vals.get((area, cat), {})
    return round(sum(d.get(m, 0) for m in months[-12:]), 1)

cards = json.load(open(CARDS, encoding="utf-8"))
cards["months"] = [m + "-01" for m in months]
cards["_meta"]["note"] = (cards["_meta"]["note"] +
    " Rebuilt 2026-12-05 on the November 2026 release; trailing 12 months = Nov 2025 to Oct 2026.")
for c in cards["countries"]:
    n = c["name"]
    c["batterySeries"] = series(n, "Batteries")
    c["battery12mo"] = last12(n, "Batteries")
    if c.get("ev12mo") is not None:
        c["evSeries"] = series(n, "EVs")
        c["ev12mo"] = last12(n, "EVs")
json.dump(cards, open(CARDS, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# ---- checks printed for the copy -------------------------------------------
eu = series("Europe", "Batteries")
print("EU_BATT_MONTHS", [m for m in months])
print("EU_BATT", eu)
full = vals[("Europe", "Batteries")]
top = sorted(full.items(), key=lambda kv: -kv[1])[:5]
print("Europe battery top months:", [(k, round(v)) for k, v in top])
print("Mar 2026 vs Feb 2026: %+.1f%%" % (100 * (full["2026-03"] / full["2026-02"] - 1)))
cur = sum(full[m] for m in months[-12:]); prev = sum(full.get(m, 0) for m in all_months if "2024-11" <= m <= "2025-10")
print("Europe batteries trailing 12mo Nov25-Oct26 vs Nov24-Oct25: %+.1f%%  (%.0f vs %.0f)" % (100 * (cur / prev - 1), cur, prev))
rank = sorted(europe_countries, key=lambda a: -last12(a, "Batteries"))[:11]
print("Top European countries by batteries, last 12mo:", [(a, last12(a, "Batteries")) for a in rank])
print("Card totals:", [(c["name"], c["battery12mo"], c.get("ev12mo")) for c in cards["countries"]])
