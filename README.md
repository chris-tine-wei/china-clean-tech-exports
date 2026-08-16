# China's Clean Tech Exports

[![Live demo](https://img.shields.io/badge/live%20demo-→%20open%20map-2fe6d6?style=flat-square)](https://chris-tine-wei.github.io/china-clean-tech-exports/)
[![Data: Ember CC-BY-4.0](https://img.shields.io/badge/data-Ember%20CC--BY--4.0-orange?style=flat-square)](https://ember-energy.org/data/china-cleantech-export-data/)

![Preview of the interactive flow map showing glowing teal arcs from China to countries around the world](cover-image.png)

A two-part interactive data story on an animated globe, built on Ember's monthly trade data through June 2026.

In March 2026, one tax deadline in Beijing pulled a year of clean-tech shipments forward across the entire world. Africa's solar imports tripled. Europe had its biggest month on record for Chinese batteries. One region went the other way, and it was the one with a war in its shipping lane.

**[→ Part 1: The Flow](https://chris-tine-wei.github.io/china-clean-tech-exports/)** · **[→ Part 2: The Pull](https://chris-tine-wei.github.io/china-clean-tech-exports/demand.html)**

---

## Part 1 · The Flow

Six chapters on a scroll-driven globe.

1. **The Fact.** 80% of the world's solar manufacturing capacity sits in China. Every arc starts in the same place.
2. **The Spike.** March 2026: exports to Africa hit $685M, more than triple the month before, then fall back almost as fast.
3. **Why It Happened.** China announced on January 9 that its 9% solar export rebate would end April 1, and analysts expected exporters to pull shipments forward. Iran closed the Strait of Hormuz on February 28 and oil broke $100. The rebate explains the timing; the war is flagged as a likely accelerant rather than a proven cause.
4. **Gulf Goes Dark.** Middle East imports fell from a $286M peak to $93M. The slide began before the strait closed, but the steepest part did not, and June imports doubled in the month a ceasefire partly reopened it.
5. **The Bigger Picture.** Solar is the small story. China ships two to four times more batteries and electric cars by value every month.
6. **See It Move.** Eighteen months of exports animate on the globe. Pause on March 2026 to read each region's month-over-month jump.

## Part 2 · The Pull

Europe taxed Chinese electric cars at up to 35.3% and left the batteries at just over 1%, the lowest battery tariff in the world. Batteries grew nearly three times faster than cars. A country explorer, a diagram of why a grid on sun and wind needs storage, and the March 2026 record traced back to the same Beijing deadline.

---

## Built with

- [Mapbox GL JS v3.7](https://docs.mapbox.com/mapbox-gl-js/) for the globe, arcs and camera
- [Scrollama v3.2](https://github.com/russellsamora/scrollama) for scroll-triggered steps
- Canvas 2D for every chart, hand-drawn rather than a charting library
- [Python / pandas](https://pandas.pydata.org/) to reshape Ember's raw CSV

No framework and no build step. Two HTML files, two JS files, one stylesheet.

The globe degrades gracefully. If WebGL is unavailable or the Mapbox CDN is blocked, both pages fall back to a still frame and the full narrative and charts still work.

---

## Run it locally

```bash
# 1. Get a free Mapbox token at https://account.mapbox.com/access-tokens/
#    Open app.js and demand.js and set MAPBOX_TOKEN (starts with pk.)

# 2. Serve over http, because fetch() will not read file://
python -m http.server 8000

# 3. Open http://localhost:8000
```

---

## Regenerate the data

The `data/flows*.json` files ship ready to use. To rebuild from Ember's full release:

1. Download **"China Cleantech Data, by technology category (CSV)"** from [Ember](https://ember-energy.org/data/china-cleantech-export-data/) and save it as `data/clean_tech_exports_full_release_monthly.csv`
2. Run:

```bash
pip install pandas
python scripts/2026-06-17-reshape-exports.py     # solar: flows.json + flows-monthly.json
python scripts/2026-07-02-reshape-multitech.py   # EV, battery, wind and grid layers
```

The narrative window is set by `START_MONTH` in the first script, currently January 2025 to June 2026.

---

## Data and method

All export figures come from [Ember's China Cleantech Export Data](https://ember-energy.org/data/china-cleantech-export-data/), released under CC-BY-4.0. This build uses Ember's August 2026 release, covering data through June 2026.

Values are in US dollars, which is what sizes the arcs. Gigawatt figures are estimates at roughly $0.10 per watt and are labelled as such.

Two caveats worth knowing. Destinations are ports of entry rather than final markets, so the Netherlands and Belgium rank high on Rotterdam and Zeebrugge throughput rather than domestic demand. And the March 2026 spike was global, not African: the world more than doubled that month, Africa tripled, Latin America nearly quadrupled, and only the Middle East fell.

---

## About

Built by [Christine Peng](https://www.linkedin.com/in/christine-peng/), a data storytelling project at the intersection of climate, trade and visualization.

Questions or feedback? Open an issue or say hi on [LinkedIn](https://www.linkedin.com/in/christine-peng/).
