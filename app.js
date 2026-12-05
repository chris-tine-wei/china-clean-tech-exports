/* ============================================================================
   China's Clean Tech Exports — scrollytelling flow map
   Mapbox GL JS + Scrollama.  Data: Ember (CC-BY-4.0).
   ----------------------------------------------------------------------------
   PASTE YOUR MAPBOX TOKEN BELOW (public token, starts with "pk.").
   Get a free one at https://account.mapbox.com/access-tokens/
============================================================================ */
const MAPBOX_TOKEN = "pk.eyJ1IjoiY2hyaXN0aW5lcC0iLCJhIjoiY21xb3lrazJ0MDF5ZTJyc2dyMWljcTF6dSJ9.wlE8TS4YnDWJRqUCM9x3ZA";

// allow override via window.MAPBOX_TOKEN or ?token= for convenience
const TOKEN =
  (typeof window !== "undefined" && window.MAPBOX_TOKEN) ||
  new URLSearchParams(location.search).get("token") ||
  MAPBOX_TOKEN;

const ACCENT = "#2fe6d6";
const ACCENT_HI = "#b6fdf3";
const FOCUS_COUNTRIES = ["Nigeria", "Kenya", "Ethiopia"];        // labelled on Africa step
const MIDEAST_LABELS = ["United Arab Emirates", "Saudi Arabia"]; // labelled on Gulf step
const SHORT_NAME = { "United Arab Emirates": "UAE" };
const dispName = (n) => SHORT_NAME[n] || n;

// Camera framing per narrative step
const STEPS = [
  { center: [46, 18], zoom: 1.5,  pitch: 0,  filter: "all",         label: "global",   mCenter: [80, 28], mZoom: 0.95 },
  { center: [21, 4],  zoom: 2.45, pitch: 15, filter: "Africa",      label: "africa" },
  { center: [26, 7],  zoom: 2.15, pitch: 10, filter: "Africa",      label: "drivers" },
  { center: [49, 26], zoom: 3.0,  pitch: 20, filter: "Middle East", label: "mideast" },
  { center: [60, 16], zoom: 1.65, pitch: 0,  filter: "dim",         label: "coda",     mCenter: [80, 22], mZoom: 0.95 },
  { center: [20, 6],  zoom: 1.72, pitch: 0,  filter: "all",         label: "timeline", mCenter: [55, 15], mZoom: 0.95 },   // centred on Africa: the chapter says "watch Africa"
];

let MAP, FLOWS, CENTROIDS, ORIGIN, ARC_FC, MONTHLY;
let POINT_FC = null;   // module-level so the ?anim= modes can restore it



// --- technology layers (the toggle) -----------------------------------------
// Solar keeps the existing hand-tuned files and behaviour; the other techs load
// lazily from data/flows-<tech>.json + data/flows-monthly-<tech>.json (same schema).
// ACTIVE is what the *map* draws; FLOWS stays solar so the narrative charts never move.
const TECH_LABEL = { solar: "solar", ev: "EVs", battery: "batteries", wind: "wind tech", grid: "grid tech" };
let ACTIVE = { tech: "solar", countries: [], world: null };  // world: per-month world total ($M) for the scrubber; null => use solar chart series
let MONTHLY_SOLAR = null;                                     // solar monthly, kept so we can switch back
const TECH_CACHE = {};                                       // {tech: {countries, monthly, world}}
const arcVal = (c) => (c.last12 != null ? c.last12 : (c.solar_last12 != null ? c.solar_last12 : 0));

let INTRO = { active: false, start: 0 };
let SUPPRESS_AUTOCENTER = false, suppressTimer = null;
let currentStep = -1;

/* --------------------------------------------------------- geojson helpers */
function fpoint(coords, props) {
  return { type: "Feature", geometry: { type: "Point", coordinates: coords }, properties: props || {} };
}
function fc(features) {
  return { type: "FeatureCollection", features };
}
// great-circle line between two [lon,lat] points (slerp), with longitude
// unwrapping so arcs that cross the antimeridian draw without a seam.
const POLE_EASE_FROM = 70, POLE_EASE_TO = 82;
function greatCircleLine(from, to, n = 64) {
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const [lo1, la1] = from, [lo2, la2] = to;
  const f1 = rad(la1), l1 = rad(lo1), f2 = rad(la2), l2 = rad(lo2);
  const v1 = [Math.cos(f1) * Math.cos(l1), Math.cos(f1) * Math.sin(l1), Math.sin(f1)];
  const v2 = [Math.cos(f2) * Math.cos(l2), Math.cos(f2) * Math.sin(l2), Math.sin(f2)];
  let dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
  dot = Math.max(-1, Math.min(1, dot));
  const om = Math.acos(dot), so = Math.sin(om);
  const coords = [];
  let prevLon = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let x, y, z;
    if (so < 1e-9) { x = v1[0]; y = v1[1]; z = v1[2]; }
    else {
      const a = Math.sin((1 - t) * om) / so, b = Math.sin(t * om) / so;
      x = a * v1[0] + b * v2[0]; y = a * v1[1] + b * v2[1]; z = a * v1[2] + b * v2[2];
    }
    let lat = deg(Math.atan2(z, Math.hypot(x, y)));
    // Mapbox cannot draw lines above about 85 degrees, so routes that pass near a
    // pole (China to Colombia peaks at 88) got squashed into a teal wedge. Ease
    // anything above 70 degrees into the 70 to 82 band: smooth, no kink, invisible.
    if (Math.abs(lat) > POLE_EASE_FROM) {
      const sgn = Math.sign(lat);
      lat = sgn * (POLE_EASE_FROM + (Math.abs(lat) - POLE_EASE_FROM) * (POLE_EASE_TO - POLE_EASE_FROM) / (90 - POLE_EASE_FROM));
    }
    let lon = deg(Math.atan2(y, x));
    if (prevLon !== null) {
      while (lon - prevLon > 180) lon -= 360;
      while (lon - prevLon < -180) lon += 360;
    }
    prevLon = lon;
    coords.push([lon, lat]);
  }
  return { type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: {} };
}

/* ---------------------------------------------------------------- bootstrap */
Promise.all([
  fetch("data/flows.json").then((r) => r.json()),
  fetch("data/country-centroids.json").then((r) => r.json()),
  fetch("data/flows-monthly.json").then((r) => r.json()).catch(() => null),
])
  .then(([flows, centroids, monthly]) => {
    FLOWS = flows;
    CENTROIDS = centroids;
    ORIGIN = centroids["China"] || [104.2, 35.9];
    ACTIVE.countries = flows.countries || [];   // solar is the default map layer
    if (monthly && monthly.series) {
      let mx = 1;
      for (const k in monthly.series) for (const v of monthly.series[k]) if (v > mx) mx = v;
      MONTHLY = { months: monthly.months, series: monthly.series, max: mx };
      MONTHLY_SOLAR = MONTHLY;
    }
    TECH_CACHE.solar = { countries: ACTIVE.countries, monthly: MONTHLY_SOLAR, world: null };
    initCharts();      // charts work with or without a map token
    initTechToggle();
    // scrollama comes off a CDN; if it never arrives the steps still render in
    // normal flow, so degrade to a plain scrolling article rather than throwing
    try { initScrollama(); }
    catch (e) { console.warn("Scrollama unavailable, falling back to plain scroll:", e); }
    startCinematic();  // cold-open: veil lift + text punch-in (map arcs ignite separately)
    if (!TOKEN || !TOKEN.startsWith("pk.")) {
      document.getElementById("token-warn").style.display = "flex";
      return;          // no token: narrative + charts still work
    }
    initMap();
  })
  .catch((err) => {
    console.error("Failed to load data:", err);
    // no alert(): a modal blocks the page and reads as a crash. The story cannot
    // run without flows.json, so say so in place, in the page's own voice.
    const el = document.getElementById("map-fallback");
    if (el) {
      const t = el.querySelector(".mf-title");
      const n = el.querySelector(".mf-note");
      if (t) t.textContent = "Couldn't load the export data";
      if (n) n.textContent = "The data files didn't reach your browser. Reload the page, or open it through a local server rather than as a file.";
      el.hidden = false;
    }
  });

/* -------------------------------------------------- map failure fallback */
// The globe is the centrepiece but it isn't load-bearing: the charts and all six
// chapters read fine without it. So when Mapbox can't start — no WebGL, blocked
// CDN, dead or rate-limited token, connection too slow to matter — swap in a still
// frame of the globe and say what happened, instead of leaving a black rectangle.
let mapFallbackShown = false;
function showMapFallback(reason) {
  if (mapFallbackShown) return;
  mapFallbackShown = true;
  console.warn("Map unavailable, showing static fallback:", reason);
  const el = document.getElementById("map-fallback");
  if (el) el.hidden = false;
  const mapEl = document.getElementById("map");
  if (mapEl) mapEl.style.display = "none";
  document.documentElement.classList.add("no-map");
  // the globe never parks, so nothing will release the intro sequence that waits on it
  try { finishIntro(); } catch (e) { /* intro already done */ }
}

// mapboxgl.supported() also covers the case where the CDN script never loaded at
// all, since the reference check runs first.
function webglAvailable() {
  try {
    if (typeof mapboxgl === "undefined") return false;
    if (typeof mapboxgl.supported === "function") return mapboxgl.supported();
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) { return false; }
}

/* --------------------------------------------------------------- geometry */
function buildArcFeatures() {
  const feats = [];
  for (const c of ACTIVE.countries) {
    const dest = c.lonlat || CENTROIDS[c.name];
    if (!dest) continue; // no centroid -> skip (matches pandas behaviour)
    const line = greatCircleLine(ORIGIN, dest, 64);
    line.properties = {
      name: c.name,
      region: c.region,
      value: arcVal(c),
      focus: FOCUS_COUNTRIES.includes(c.name),
      w: 0,
    };
    feats.push(line);
  }
  return fc(feats);
}

function buildPointFeatures() {
  // Every property a paint expression reads must exist on EVERY feature. Omitting
  // `origin` on destinations made ["get","origin"] return null, ["boolean", null]
  // throw, and Mapbox silently fall back to each property's default: radius 5
  // instead of 2.4 and opacity 1 instead of 0.55. The dots rendered at double size
  // and full brightness, and the console filled with one warning per animation
  // frame. Explicit false everywhere. demand.js already did this correctly.
  const feats = [fpoint(ORIGIN, { name: "China", region: "", value: 0, origin: true, focus: false })];
  for (const c of ACTIVE.countries) {
    const dest = c.lonlat || CENTROIDS[c.name];
    if (!dest) continue;
    feats.push(
      fpoint(dest, {
        name: c.name,
        region: c.region || "",
        value: arcVal(c),
        origin: false,
        focus: FOCUS_COUNTRIES.includes(c.name),
      })
    );
  }
  return fc(feats);
}

// recompute normalised width `w` (0..1, sqrt-scaled) for the active step set
function applyWeights(stepIdx) {
  if (!ARC_FC) return;
  const f = STEPS[stepIdx].filter;
  const visible = ARC_FC.features.filter((ft) =>
    f === "all" || f === "dim" ? true : ft.properties.region === f
  );
  const max = Math.max(1, ...visible.map((ft) => ft.properties.value));
  for (const ft of ARC_FC.features) {
    const inSet = f === "all" || f === "dim" ? true : ft.properties.region === f;
    ft.properties.w = inSet ? Math.sqrt(ft.properties.value / max) : 0;
    ft.properties.inset = inSet ? 1 : 0;
  }
  if (MAP && MAP.getSource("arcs")) MAP.getSource("arcs").setData(ARC_FC);
  renderLegend(max, "12mo");
}

// build moving particle positions for the current phase, along the active arcs only
function updateParticles(phase) {
  if (!ARC_FC || !MAP || !MAP.getSource("particles")) return;
  const K = 3; // particles per arc
  const feats = [];
  for (const arc of ARC_FC.features) {
    if (!(arc.properties.w > 0)) continue;
    const coords = arc.geometry.coordinates;
    const n = coords.length;
    for (let k = 0; k < K; k++) {
      const tt = (phase + k / K) % 1;
      const f = tt * (n - 1);
      const i0 = Math.floor(f), i1 = Math.min(n - 1, i0 + 1), fr = f - i0;
      const lon = coords[i0][0] + (coords[i1][0] - coords[i0][0]) * fr;
      const lat = coords[i0][1] + (coords[i1][1] - coords[i0][1]) * fr;
      feats.push(fpoint([lon, lat], { glow: 0.45 + 0.55 * Math.sin(tt * Math.PI) }));
    }
  }
  MAP.getSource("particles").setData(fc(feats));
}

// left padding so the map's focal point sits to the RIGHT of the text column
function mapPadding() {
  const mobile = window.innerWidth <= 680;
  // on phones the step card covers the lower half, so lift the focal point above it
  return mobile
    ? { left: 0, top: 0, right: 0, bottom: Math.round(window.innerHeight * 0.38) }
    : { left: Math.min(window.innerWidth * 0.30, 340), top: 0, right: 0, bottom: 0 };
}

// the intro parks the globe in the top-right so it doesn't clash with the centred title
function introRestPadding() {
  const W = window.innerWidth, H = window.innerHeight;
  if (W <= 680) return { left: 0, top: 0, right: 0, bottom: Math.round(H * 0.48) };
  return { left: Math.round(W * 0.5), top: 0, right: 0, bottom: Math.round(H * 0.3) };
}
function easeToIntroRest(immediate) {
  if (!MAP) return;
  MAP.easeTo({
    center: [58, 24], zoom: 1.08,
    padding: introRestPadding(),
    duration: immediate ? 0 : 1600,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    essential: true,
  });
}
// show the "how to interact" hint once, when the reader reaches the first panel
let dragHintShown = false;
function setHoverDot(name) {
  if (!MAP || !MAP.getLayer("pts-hover")) return;
  MAP.setFilter("pts-hover", ["==", ["get", "name"], name || "\u0000none"]);
}

function showDragHint() {
  if (dragHintShown) return;
  const hint = document.getElementById("drag-hint");
  if (!hint || window.matchMedia("(pointer: coarse)").matches) return;
  dragHintShown = true;
  hint.classList.add("show");
  setTimeout(() => hint.classList.remove("show"), 9000);
}
// reveal the legend the first time the reader reaches "The Fact"; hide it on the dim coda
function setLegend(filter) {
  const lg = document.getElementById("legend");
  if (!lg) return;
  if (filter === "dim") { lg.classList.remove("show"); return; }
  if (!lg.classList.contains("show")) {
    lg.classList.add("show");
    if (!lg.dataset.breathed) { lg.classList.add("lg-breath"); lg.dataset.breathed = "1"; }
  }
}

/* --------------------------------------------------- technology toggle */
// The pills swap ONLY the flow-map layer: arc destinations/weights, the timeline
// series and the tooltip/legend wording. The scrollytelling narrative and its three
// charts stay solar (they read FLOWS, which never changes). Non-solar layers load
// lazily and are cached, so no page reload and each layer is fetched at most once.
let SOLAR_LEGEND_HTML = null;

async function loadTech(tech) {
  if (TECH_CACHE[tech]) return TECH_CACHE[tech];
  const [flows, monthly] = await Promise.all([
    fetch(`data/flows-${tech}.json`).then((r) => r.json()),
    fetch(`data/flows-monthly-${tech}.json`).then((r) => r.json()),
  ]);
  let mx = 1;
  for (const k in monthly.series) for (const v of monthly.series[k]) if (v > mx) mx = v;
  const res = {
    countries: flows.countries || [],
    monthly: { months: monthly.months, series: monthly.series, max: mx },
    world: flows.worldMonthly || null,
  };
  TECH_CACHE[tech] = res;
  return res;
}

function updatePills(tech) {
  document.querySelectorAll("#tech-toggle .tech-pill").forEach((b) => {
    const on = b.dataset.tech === tech;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

// The legend draws the same marks the map draws: three line swatches at the map's
// real core width and glow, labelled with the dollar value that produces that width.
// Arc width is sqrt(value / max), so the labels are recomputed whenever max changes
// (each step's region filter, each tech, and the per-month timeline scale).
const LEGEND_W = [1, 0.6, 0.3];            // widths shown, as a share of the widest arc
let LEGEND_STATE = { max: 0, mode: "12mo" };
function fmtUSDm(m) {                       // input is US$ millions
  if (m >= 1000) { const b = m / 1000; return "$" + (b >= 10 ? Math.round(b) : (Math.round(b * 10) / 10)) + "B"; }
  if (m >= 100) return "$" + Math.round(m / 10) * 10 + "M";
  if (m >= 10) return "$" + Math.round(m) + "M";
  return "$" + (Math.round(m * 10) / 10) + "M";
}
function setLegendForTech() { renderLegend(LEGEND_STATE.max, LEGEND_STATE.mode, true); }
function renderLegend(max, mode, force) {
  const lg = document.getElementById("legend");
  if (!lg || !(max > 0)) return;
  if (!force && max === LEGEND_STATE.max && mode === LEGEND_STATE.mode && lg.dataset.tech === ACTIVE.tech) return;
  LEGEND_STATE = { max, mode };
  lg.dataset.tech = ACTIVE.tech;
  const label = TECH_LABEL[ACTIVE.tech] || "solar";
  const rows = LEGEND_W.map((w) => {
    const core = Math.max(1, 2.6 * w), glow = Math.round(22 * w * 0.5);
    return '<div class="lg-row"><span class="lg-sw" style="height:' + core.toFixed(1) + 'px;box-shadow:0 0 ' + glow + 'px ' + Math.round(glow / 3) + 'px rgba(47,230,214,' + (0.18 + 0.24 * w).toFixed(2) + ');opacity:' + (0.5 + 0.45 * w).toFixed(2) + '"></span><b>' + fmtUSDm(max * w * w) + '</b></div>';
  }).join("");
  const when = mode === "month" ? "in a single month" : "over the last 12 months";
  const gw = (ACTIVE.tech === "solar" && mode === "12mo") ? " At about $0.10 per watt, $100M is roughly 1 GW of panels." : "";
  lg.innerHTML =
    '<div class="lg-eyebrow">How to read this</div>' +
    '<div class="lg-title">Each arc runs from China to one importing country</div>' +
    '<div class="lg-rows">' + rows + '</div>' +
    '<div class="lg-note">Width shows US$ of ' + label + ' bought ' + when + '.' + gw + '</div>';
}

async function switchTech(tech) {
  if (!TECH_LABEL[tech] || tech === ACTIVE.tech) return;
  updatePills(tech);   // instant feedback; data may take a beat on first load
  let data;
  try { data = await loadTech(tech); }
  catch (e) { console.error("Could not load tech layer:", tech, e); updatePills(ACTIVE.tech); return; }

  ACTIVE.tech = tech;
  ACTIVE.countries = data.countries;
  ACTIVE.world = data.world;
  MONTHLY = data.monthly;

  // rebuild arcs + destination points for the new set of countries
  ARC_FC = buildArcFeatures();
  if (MAP && MAP.getSource("arcs")) MAP.getSource("arcs").setData(ARC_FC);
  if (MAP && MAP.getSource("pts")) MAP.getSource("pts").setData(buildPointFeatures());

  // re-apply the current view: on the timeline step keep the playhead, otherwise
  // resize every arc by its 12-month value for the active step's region filter
  if (currentStep === 5 && MONTHLY) {
    setTimelineMonth(Math.min(tlMonth, MONTHLY.months.length - 1));
  } else {
    applyWeights(currentStep < 0 ? 0 : currentStep);
  }
  setLegendForTech(tech);
}

function initTechToggle() {
  const wrap = document.getElementById("tech-toggle");
  if (!wrap) return;
  wrap.querySelectorAll(".tech-pill").forEach((b) => {
    b.addEventListener("click", () => switchTech(b.dataset.tech));
  });
}

/* -------------------------------------------------------------------- map */
function initMap() {
  if (!webglAvailable()) { showMapFallback("WebGL or mapbox-gl.js unavailable"); return; }
  mapboxgl.accessToken = TOKEN;
  const introReduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PRE_ROLL = introReduce ? { center: STEPS[0].center, zoom: STEPS[0].zoom } : { center: [86, 8], zoom: 1.05 };
  try {
    MAP = new mapboxgl.Map({
      container: "map",
      style: "mapbox://styles/mapbox/dark-v11",
      center: PRE_ROLL.center,
      zoom: PRE_ROLL.zoom,
      projection: "globe",
      attributionControl: false,
      interactive: true,
      dragRotate: true,
    });
  } catch (e) {
    showMapFallback(e && e.message ? e.message : "Map constructor threw");
    return;
  }

  // Two ways the globe can fail to arrive: an outright error (401 on the token,
  // blocked tiles) or silence (a connection too slow to finish the style). Watch
  // for both, and stop watching once the style is up so ordinary mid-scroll tile
  // hiccups don't tear down a working map.
  let mapReady = false;
  const loadTimer = setTimeout(() => {
    if (!mapReady) showMapFallback("style load timed out after 12s");
  }, 12000);
  MAP.on("style.load", () => { mapReady = true; clearTimeout(loadTimer); });
  MAP.on("error", (e) => {
    const msg = (e && e.error && e.error.message) || "unknown Mapbox error";
    if (mapReady) { console.warn("Mapbox error (globe already running):", msg); return; }
    clearTimeout(loadTimer);
    showMapFallback(msg);
  });

  // page scroll drives the story, so keep wheel-zoom off the map; allow drag to
  // reorient the globe on desktop. On touch devices keep drag off so the page scrolls.
  MAP.scrollZoom.disable();
  MAP.doubleClickZoom.disable();
  if (window.matchMedia("(pointer: coarse)").matches) {
    MAP.dragPan.disable();
    MAP.dragRotate.disable();
    MAP.touchZoomRotate.disable();
    if (MAP.touchPitch) MAP.touchPitch.disable();
  }

  // one-time "drag to spin" hint (desktop only; dismiss on first drag or after 6s)
  const hint = document.getElementById("drag-hint");
  if (hint && window.matchMedia("(pointer: coarse)").matches) {
    hint.style.display = "none";
  } else if (hint) {
    MAP.on("dragstart", () => hint.classList.remove("show"));
  }

  ARC_FC = buildArcFeatures();
  POINT_FC = buildPointFeatures();

  MAP.on("style.load", () => {
    // atmospheric dark fog for the "trade winds" feel
    MAP.setFog({
      color: "rgb(8, 16, 30)",
      "high-color": "rgb(12, 22, 45)",
      "horizon-blend": 0.06,
      "space-color": "rgb(3, 6, 13)",
      "star-intensity": 0.5,
    });

    // hide the basemap's own labels so our country labels don't compete
    for (const lyr of MAP.getStyle().layers) {
      if (lyr.type === "symbol") MAP.setLayoutProperty(lyr.id, "visibility", "none");
    }

    MAP.addSource("arcs", { type: "geojson", data: ARC_FC });
    MAP.addSource("pts", { type: "geojson", data: POINT_FC });

    // soft outer glow (wide, blurred, low opacity)
    MAP.addLayer({
      id: "arcs-glow",
      type: "line",
      source: "arcs",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ACCENT,
        "line-blur": 6,
        "line-opacity": ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, 0.18, 1, 0.42],
        "line-width": ["interpolate", ["linear"], ["get", "w"], 0, 0, 1, 22],
      },
    });

    // bright core line
    MAP.addLayer({
      id: "arcs-core",
      type: "line",
      source: "arcs",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["case", ["get", "focus"], ACCENT_HI, ACCENT],
        "line-opacity": ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, 0.5, 1, 0.95],
        "line-width": ["interpolate", ["linear"], ["get", "w"], 0, 0, 1, 2.6],
      },
    });

    // flowing "energy" particles travelling China -> destinations along the arcs
    MAP.addSource("particles", { type: "geojson", data: fc([]) });
    MAP.addLayer({
      id: "particles",
      type: "circle",
      source: "particles",
      paint: {
        "circle-color": ACCENT_HI,
        "circle-radius": 2.2,
        "circle-blur": 0.6,
        "circle-opacity": ["get", "glow"],
      },
    });

    // every destination gets a gentle white pulse halo (like China, but smaller)
    MAP.addLayer({
      id: "pts-pulse",
      type: "circle",
      source: "pts",
      filter: ["!", ["get", "origin"]],
      paint: { "circle-color": ACCENT_HI, "circle-opacity": 0.0, "circle-radius": 4, "circle-blur": 0.7 },
    });

    // bright white core dot — uniform across all destinations + China
    MAP.addLayer({
      id: "pts-core",
      type: "circle",
      source: "pts",
      paint: {
        "circle-color": ACCENT_HI,
        "circle-radius": ["case", ["get", "origin"], 5, 2.4],
        "circle-blur": 0.4,
        "circle-opacity": ["case", ["get", "origin"], 0.95, 0.55],
      },
    });

    // origin halo (China — slightly larger pulse)
    MAP.addLayer({
      id: "origin-pulse",
      type: "circle",
      source: "pts",
      filter: ["get", "origin"],
      paint: { "circle-color": ACCENT_HI, "circle-opacity": 0.0, "circle-radius": 6, "circle-blur": 0.7 },
    });

    // Hover glow, echoing the selected-country dot in Part 2 so the two globes feel
    // like one system. Filtered to a single name rather than using feature-state,
    // because the pts source is re-set on every timeline frame and feature-state
    // does not survive a setData.
    MAP.addLayer({
      id: "pts-hover",
      type: "circle",
      source: "pts",
      filter: ["==", ["get", "name"], "\u0000none"],
      paint: {
        "circle-color": ACCENT_HI,
        "circle-radius": 9,
        "circle-blur": 0.55,
        "circle-opacity": 0.5,
        "circle-stroke-color": ACCENT_HI,
        "circle-stroke-width": 1.4,
        "circle-stroke-opacity": 0.9,
      },
    });

    // generous transparent hover target so the small dots are easy to hit
    MAP.addLayer({
      id: "pts-hit",
      type: "circle",
      source: "pts",
      paint: { "circle-color": "#000", "circle-opacity": 0, "circle-radius": 12 },
    });

    // place-name labels by role: origin (always), focus = Africa step, mideast = Gulf step,
    // region = the ?anim=region timeline experiment (hidden unless that flag is on)
    buildRegionFeatures();
    const labelFC = fc([
      fpoint(ORIGIN, { label: "China", role: "origin" }),
      ...FOCUS_COUNTRIES.filter((n) => CENTROIDS[n]).map((n) => fpoint(CENTROIDS[n], { label: dispName(n), role: "focus" })),
      ...MIDEAST_LABELS.filter((n) => CENTROIDS[n]).map((n) => fpoint(CENTROIDS[n], { label: dispName(n), role: "mideast" })),
      ...REGION_LABELS,
    ]);
    MAP.addSource("labels", { type: "geojson", data: labelFC });

    const labelLayout = (size) => ({
      "text-field": ["get", "label"],
      "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
      "text-size": size,
      "text-transform": "uppercase",
      "text-letter-spacing": 0.1,
      "text-offset": [0, 1.4],
      "text-anchor": "top",
      "text-allow-overlap": true,
    });

    MAP.addLayer({
      id: "labels-origin",
      type: "symbol",
      source: "labels",
      filter: ["==", ["get", "role"], "origin"],
      layout: { ...labelLayout(15), "text-offset": [0, -1.5], "text-anchor": "bottom" },
      paint: { "text-color": ACCENT_HI, "text-halo-color": "#03060d", "text-halo-width": 2.2, "text-halo-blur": 0.4 },
    });
    MAP.addLayer({
      id: "labels-focus",
      type: "symbol",
      source: "labels",
      filter: ["==", ["get", "role"], "focus"],
      layout: { ...labelLayout(18), visibility: "none" },
      paint: { "text-color": "#ffffff", "text-halo-color": "#03060d", "text-halo-width": 2.6, "text-halo-blur": 0.4 },
    });
    MAP.addLayer({
      id: "labels-mideast",
      type: "symbol",
      source: "labels",
      filter: ["==", ["get", "role"], "mideast"],
      layout: { ...labelLayout(16), visibility: "none" },
      paint: { "text-color": "#ffffff", "text-halo-color": "#03060d", "text-halo-width": 2.6, "text-halo-blur": 0.4 },
    });
    buildRegionXSource();

    // only ever shown by ?anim=region, inside the timeline chapter
    MAP.addLayer({
      id: "labels-region",
      type: "symbol",
      source: "labels",
      filter: ["==", ["get", "role"], "region"],
      layout: { ...labelLayout(14), visibility: "none" },
      paint: { "text-color": "#ffffff", "text-halo-color": "#03060d", "text-halo-width": 2.6, "text-halo-blur": 0.4 },
    });

    // hover tooltips on destination dots
    const tip = document.getElementById("tooltip");
    if (tip) {
      MAP.on("mousemove", "pts-hit", (e) => {
        const f = e.features[0].properties;
        MAP.getCanvas().style.cursor = "pointer";
        setHoverDot(f.name);
        if (f.origin === true || f.origin === "true") {
          tip.innerHTML = "<b>China</b><span>Export origin</span>";
        } else {
          const v = +f.value;
          const dollars = v >= 1000 ? "$" + (v / 1000).toFixed(1) + "B" : "$" + Math.round(v) + "M";
          if (ACTIVE.tech === "solar") {
            // GW estimate (~$0.10/W) is a solar-only convention — keep it exactly as before
            const gw = v / 100;
            tip.innerHTML = "<b>" + f.name + "</b><span>" + dollars + " solar &middot; ~" + (gw >= 1 ? gw.toFixed(1) : gw.toFixed(2)) + " GW (12 mo)</span>";
          } else {
            tip.innerHTML = "<b>" + f.name + "</b><span>" + dollars + " " + TECH_LABEL[ACTIVE.tech] + " (12 mo)</span>";
          }
        }
        tip.style.left = e.point.x + "px";
        tip.style.top = e.point.y + "px";
        tip.classList.add("show");
      });
      MAP.on("mouseleave", "pts-hit", () => {
        MAP.getCanvas().style.cursor = "grab";
        tip.classList.remove("show");
        setHoverDot(null);
      });
    }

    // make the globe read as draggable: a persistent grab cursor, grabbing on drag
    MAP.getCanvas().style.cursor = "grab";
    MAP.on("dragstart", () => { MAP.getCanvas().style.cursor = "grabbing"; });
    MAP.on("dragend", () => { MAP.getCanvas().style.cursor = "grab"; });

    const reduceMo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (currentStep >= 0) {
      applyWeights(currentStep);
      gotoStep(currentStep, true);
    } else if (reduceMo) {
      applyWeights(0);
      easeToIntroRest(true);   // static globe parked top-right behind the intro
    } else {
      setupArcIgnition();      // cold open: ignite the arcs, settle the globe top-right
    }
    startAnimations();
  });
}

/* ------------------------------------------------------- cold-open intro */
// stagger the arcs so they "ignite" outward from China, then settle to step 0
function setupArcIgnition() {
  if (!ARC_FC) return;
  applyWeights(0);
  const ranked = ARC_FC.features
    .map((a) => {
      const c = a.geometry.coordinates;
      const d = c[c.length - 1];
      return { a, dist: Math.hypot(d[0] - ORIGIN[0], d[1] - ORIGIN[1]) };
    })
    .sort((p, q) => p.dist - q.dist);
  const N = ranked.length;
  ranked.forEach((o, i) => {
    o.a.properties.tw = o.a.properties.w;            // remember the target width
    o.a.properties.delay = N > 1 ? (i / (N - 1)) * 0.7 : 0;
    o.a.properties.w = 0;                            // start hidden
  });
  if (MAP.getSource("arcs")) MAP.getSource("arcs").setData(ARC_FC);
  INTRO.active = true;
  INTRO.start = performance.now();
  const ENTRANCE = 3800;
  MAP.easeTo({
    center: [46, 18],
    zoom: 1.5,
    padding: { top: 0, right: 0, bottom: 0, left: 0 },   // entrance plays out centred
    duration: ENTRANCE,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    essential: true,
  });
  // sequence: entrance finishes -> park the globe top-right -> THEN the words appear
  setTimeout(() => {
    if (currentStep >= 0) { finishIntro(); return; }   // reader already scrolled in
    easeToIntroRest(false);                             // glide to the corner (~1600ms)
    setTimeout(finishIntro, 1500);                      // words + chrome once it parks
  }, ENTRANCE + 100);
}

// veil lift + text punch-in + chrome reveal; independent of the map so it also
// runs in the no-token fallback. Honours prefers-reduced-motion.
let introFinished = false;
// bring in the words + surrounding chrome; called AFTER the globe has parked top-right
function finishIntro() {
  if (introFinished) return;
  introFinished = true;
  const intro = document.querySelector(".intro");
  if (intro) intro.classList.add("reveal");            // words fade in
  document.documentElement.classList.remove("cine");   // titlebar / progress / etc. fade in
  const veil = document.getElementById("cinematic");
  if (veil) veil.classList.add("done");
}
function startCinematic() {
  const root = document.documentElement;
  const veil = document.getElementById("cinematic");
  const reduceMo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasMap = !!TOKEN && TOKEN.startsWith("pk.") && !reduceMo;
  if (reduceMo || !root.classList.contains("cine")) { finishIntro(); return; }
  requestAnimationFrame(() => { if (veil) veil.classList.add("lift"); });
  // the words wait for the globe: the map sequence calls finishIntro() once it has
  // parked top-right. With no globe, reveal after the veil lifts. Always keep a failsafe.
  setTimeout(finishIntro, hasMap ? 7000 : 1500);
}

/* ----------------------------------------------------------- animations */
// single requestAnimationFrame loop drives dashes, point pulse and globe drift;
// pauses when the tab is hidden and honours prefers-reduced-motion.
function startAnimations() {
  let hidden = document.hidden;
  document.addEventListener("visibilitychange", () => { hidden = document.hidden; });
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let phase = 0;

  function frame(t) {
    if (!hidden && MAP && !reduce) {
      // cold-open: grow each arc in, staggered, then settle
      if (INTRO.active && ARC_FC) {
        const el = (performance.now() - INTRO.start) / 1000;
        const ip = Math.min(1, Math.max(0, (el - 0.8) / 2.4));
        const ez = (x) => 1 - Math.pow(1 - x, 2);
        for (const a of ARC_FC.features) {
          const local = Math.min(1, Math.max(0, (ip - a.properties.delay) / 0.25));
          a.properties.w = a.properties.tw * ez(local);
        }
        if (MAP.getSource("arcs")) MAP.getSource("arcs").setData(ARC_FC);
        if (el >= 3.4) { INTRO.active = false; applyWeights(currentStep < 0 ? 0 : currentStep); }
      }
      // flowing particles along the active arcs
      phase = (phase + 0.004) % 1;
      updateParticles(phase);
      // pulsing points
      const p = (Math.sin(t / 700) + 1) / 2;
      if (MAP.getLayer("pts-pulse")) {
        MAP.setPaintProperty("pts-pulse", "circle-radius", 2.5 + p * 7);
        MAP.setPaintProperty("pts-pulse", "circle-opacity", 0.2 * (1 - p));
      }
      if (MAP.getLayer("origin-pulse")) {
        MAP.setPaintProperty("origin-pulse", "circle-radius", 8 + p * 26);
        MAP.setPaintProperty("origin-pulse", "circle-opacity", 0.45 * (1 - p));
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/* --------------------------------------------------------------- stepping */
function gotoStep(i, immediate) {
  const s = STEPS[i];
  cancelGulf();
  applyWeights(i);

  // the tech filter earns its place once the reader is past the opening fact;
  // on the hero it is just an unexplained control strip under the titlebar
  const techToggle = document.getElementById("tech-toggle");
  // Pills appear only from See It Move on. The story steps describe solar, so a
  // reader who picked EV and scrolled back up would see text and map disagree.
  if (techToggle) techToggle.classList.toggle("hidden-at-intro", i < 5);
  if (i < 5 && ACTIVE.tech !== "solar") switchTech("solar");

  // the arc-width legend only makes sense while arcs are the story (steps 0–2)
  setLegend(s.filter);

  if (MAP) {
    // every step is a globe step now, so the flow-map furniture is always on
    for (const id of ["arcs-glow", "arcs-core", "particles", "pts-core", "pts-pulse", "pts-hit", "pts-hover"]) {
      if (MAP.getLayer(id)) MAP.setLayoutProperty(id, "visibility", "visible");
    }
  }

  if (MAP) {
    // labels per step
    if (MAP.getLayer("labels-focus"))
      MAP.setLayoutProperty("labels-focus", "visibility", (i === 1 || i === 2) ? "visible" : "none");
    if (MAP.getLayer("labels-mideast"))
      MAP.setLayoutProperty("labels-mideast", "visibility", i === 3 ? "visible" : "none");

    // dots persist every step; the active-region destinations stay bright while the
    // rest fade to a faint background network (China/origin always brightest)
    // the Gulf step tells a "goes dark" story, so its destinations read dim, not bright
    const dark = s.filter === "Middle East";
    if (MAP.getLayer("pts-core")) {
      const f = s.filter;
      let op, rad;
      if (f === "all" || f === "dim") {
        // whole-world views: the full destination network is bright
        op = ["case", ["get", "origin"], 0.95, 0.8];
        rad = ["case", ["get", "origin"], 5, 2.8];
      } else if (dark) {
        // fading Gulf: active dots are muted (the decline is the point)
        op = ["case", ["get", "origin"], 0.95, ["case", ["==", ["get", "region"], f], 0.5, 0.12]];
        rad = ["case", ["get", "origin"], 5, ["case", ["==", ["get", "region"], f], 2.6, 1.8]];
      } else {
        op = ["case", ["get", "origin"], 0.95, ["case", ["==", ["get", "region"], f], 0.95, 0.18]];
        rad = ["case", ["get", "origin"], 5, ["case", ["==", ["get", "region"], f], 3.4, 2]];
      }
      MAP.setPaintProperty("pts-core", "circle-opacity", op);
      MAP.setPaintProperty("pts-core", "circle-radius", rad);
    }
    // pulse only the active-region destinations (calmer; none on the coda)
    if (MAP.getLayer("pts-pulse")) {
      const f = s.filter;
      const pf = (f === "all" || f === "dim") ? ["!", ["get", "origin"]]
        : ["all", ["!", ["get", "origin"]], ["==", ["get", "region"], f]];
      MAP.setFilter("pts-pulse", pf);
    }

    // arcs stay full-brightness on most steps; the Gulf step fades them to embers
    // so the visual matches the "goes dark" copy.
    if (MAP.getLayer("arcs-glow")) {
      MAP.setPaintProperty("arcs-glow", "line-opacity",
        ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, dark ? 0.07 : 0.18, 1, dark ? 0.2 : 0.42]);
      MAP.setPaintProperty("arcs-core", "line-opacity",
        ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, dark ? 0.22 : 0.5, 1, dark ? 0.45 : 0.95]);
    }

    const narrow = window.innerWidth <= 680;
    MAP.flyTo({
      center: narrow && s.mCenter ? s.mCenter : s.center,
      zoom: narrow && s.mZoom ? s.mZoom : s.zoom,
      pitch: s.pitch,
      bearing: 0,          // reset: the site step rotates the camera, the globe steps don't
      padding: mapPadding(),
      duration: immediate ? 0 : 2200,
      essential: true,
    });
  }
}

/* ---------------------------------------------------------- gulf blackout */
// On the Gulf step, the arcs + dots arrive at their former peak brightness, then
// flicker and die out to the dim "dark" state — power failing across the Gulf.
let gulfRAF = null;
function cancelGulf() {
  if (gulfRAF) { cancelAnimationFrame(gulfRAF); gulfRAF = null; }
}
function animateGulfBlackout() {
  if (!MAP || !MAP.getLayer("arcs-core")) return;
  cancelGulf();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const setArcs = (gMid, gHi, cMid, cHi) => {
    MAP.setPaintProperty("arcs-glow", "line-opacity",
      ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, gMid, 1, gHi]);
    MAP.setPaintProperty("arcs-core", "line-opacity",
      ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, cMid, 1, cHi]);
  };
  const setDots = (v) => {
    if (!MAP.getLayer("pts-core")) return;
    MAP.setPaintProperty("pts-core", "circle-opacity",
      ["case", ["get", "origin"], 0.95,
        ["case", ["==", ["get", "region"], "Middle East"], v, 0.12]]);
  };
  // bright (former peak) -> dark (settled) endpoints
  const B = { gMid: 0.42, gHi: 0.85, cMid: 0.62, cHi: 0.98, dot: 0.95 };
  const D = { gMid: 0.07, gHi: 0.20, cMid: 0.22, cHi: 0.45, dot: 0.50 };
  const settle = () => { setArcs(D.gMid, D.gHi, D.cMid, D.cHi); setDots(D.dot); };
  if (reduce) { settle(); return; }
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (x) => x * x;
  const DUR = 3400;                                 // slower, more ominous decay
  const start = performance.now();
  // start at full peak brightness
  setArcs(B.gMid, B.gHi, B.cMid, B.cHi); setDots(B.dot);
  function frame(now) {
    const p = Math.min(1, (now - start) / DUR);
    const fp = p < 0.28 ? 0 : (p - 0.28) / 0.72;   // hold bright, then a long slow fade
    const e = ease(fp);
    // harsh flicker dips to near-black as the power fails
    let flick = 1;
    for (const c of [0.30, 0.46, 0.60, 0.74, 0.87]) { if (Math.abs(fp - c) < 0.045) flick = 0.05; }
    setArcs(
      lerp(B.gMid, D.gMid, e) * flick, lerp(B.gHi, D.gHi, e) * flick,
      lerp(B.cMid, D.cMid, e) * flick, lerp(B.cHi, D.cHi, e) * flick
    );
    setDots(Math.max(0.04, lerp(B.dot, D.dot, e) * flick));
    if (p < 1) { gulfRAF = requestAnimationFrame(frame); }
    else { gulfRAF = null; settle(); }
  }
  gulfRAF = requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ timeline */
function fmtMonth(d) {
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return M[+d.slice(5, 7) - 1] + " " + d.slice(0, 4);
}

let tlTimer = null;
let tlMonth = 0;

// size every arc by its value in month m (normalised across all months) so the
// March 2026 surge visibly swells and the Gulf fades
function setTimelineMonth(m) {
  // ARC_FC only exists once the map has built its arcs. The scrubber and month
  // stamp are map-independent, so don't gate them on it.
  if (!MONTHLY) return;
  tlMonth = m;
  if (ARC_FC) {
    for (const arc of ARC_FC.features) {
      const s = MONTHLY.series[arc.properties.name];
      const v = s ? s[m] : 0;
      arc.properties.w = Math.sqrt(Math.max(0, v) / MONTHLY.max);
    }
    if (MAP && MAP.getSource("arcs")) MAP.getSource("arcs").setData(ARC_FC);
  }
  const spikeIdx = MONTHLY.months.indexOf("2026-03-01");
  const tm = document.getElementById("tl-month");
  // the March flare, the 2.2x badge and the region multipliers are solar figures,
  // so they only appear on the solar layer
  const spikeOn = m === spikeIdx && ACTIVE.tech === "solar";
  if (tm) { tm.textContent = fmtMonth(MONTHLY.months[m]); tm.classList.toggle("spike", spikeOn); }
  renderLegend(MONTHLY.max, "month");
  const te = document.getElementById("tl-event");
  if (te) {
    const ev = ACTIVE.tech === "solar" ? TL_EVENTS.find((e) => e.date.slice(0, 7) + "-01" === MONTHLY.months[m]) : null;
    te.innerHTML = ev ? "<b>" + ev.day + "</b><span>" + ev.label + "</span>" : "";
    te.classList.toggle("on", !!ev);
    te.classList.toggle("inferred", !!ev && !ev.sourced);
  }
  // the spike look belongs to the spike frame, so pausing on March keeps it up
  if (spikeOn) { setFlare(true); showSpikeBadge(m); }
  else { setFlare(false); hideSpikeBadge(); }
  drawScrubber();
}

// The live readout that used to sit here is gone. It was drawn under the month
// stamp, where the timeline player covered it, and it repeated a number the spike
// badge already carries. Three text elements for one moment was two too many.

/* ---------------------------------------------- ?anim=region / ?anim=change */
const REGION_ORDER = ["Africa", "Asia", "Europe", "Latin America and Caribbean",
                      "Middle East", "North America", "Oceania"];
const REGION_SHORT = { "Latin America and Caribbean": "Latin America", "Middle East": "Middle East" };
let REGION_ARC_FC = null, REGION_LABELS = [], REGION_MAX = 1;

// Value-weighted centroid per region, so an arc lands where the trade actually is
// rather than at the geometric middle of a continent (Africa's weight sits north
// and west, not in the Congo basin).
function buildRegionFeatures() {
  if (REGION_ARC_FC || !FLOWS) return;
  const rm = FLOWS.regionsSolarMonthly || {};
  const acc = {};
  for (const c of FLOWS.countries || []) {
    const ll = c.lonlat || CENTROIDS[c.name];
    const w = c.solar_last12 || 0;
    if (!ll || w <= 0 || !c.region) continue;
    const a = (acc[c.region] = acc[c.region] || { lon: 0, lat: 0, w: 0 });
    a.lon += ll[0] * w; a.lat += ll[1] * w; a.w += w;
  }
  const arcs = [];
  for (const r of REGION_ORDER) {
    const a = acc[r], series = rm[r];
    if (!a || a.w <= 0 || !series) continue;
    const dest = [a.lon / a.w, a.lat / a.w];
    for (const v of series) if (v > REGION_MAX) REGION_MAX = v;
    const line = greatCircleLine(ORIGIN, dest, 64);
    line.properties = { name: r, region: r, value: 0, focus: r === "Africa", w: 0, inset: 1 };
    arcs.push(line);
    REGION_LABELS.push(fpoint(dest, { label: REGION_SHORT[r] || r, role: "region" }));
  }
  REGION_ARC_FC = fc(arcs);
}

/* ---------------------------------------------- regional multiples on the spike
   The chapter's claim is global, so the evidence has to be global. On the March
   pause each region gets its own month-over-month multiple pinned to the same
   value-weighted centroid the ?anim=region arcs use. Amber where exports grew,
   slate where they shrank. Seven small numbers say "this happened everywhere, and
   one place went the other way" faster than any sentence can. */
const REGION_LABEL_SHORT = {
  "Latin America and Caribbean": "Latin America",
  "North America": "N. America",
};
let REGIONX_FC = null;
function buildRegionXSource() {
  if (!MAP || MAP.getSource("regionx") || !REGION_ARC_FC) return;
  const feats = REGION_ARC_FC.features.map((f) => {
    const c = f.geometry.coordinates;
    return fpoint(c[c.length - 1], { name: f.properties.name, xlabel: "", up: 1 });
  });
  REGIONX_FC = fc(feats);
  MAP.addSource("regionx", { type: "geojson", data: REGIONX_FC });
  MAP.addLayer({
    id: "labels-regionx",
    type: "symbol",
    source: "regionx",
    layout: {
      "text-field": ["get", "xlabel"],
      "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
      "text-size": 12,
      "text-letter-spacing": 0.06,
      "text-offset": [0, 0.2],
      "text-anchor": "center",
      "text-allow-overlap": false,
      visibility: "none",
    },
    paint: {
      "text-color": ["case", ["==", ["get", "up"], 0], "#8fb2d6", "#ffc75a"],
      "text-halo-color": "#03060d",
      "text-halo-width": 2.4,
      "text-halo-blur": 0.4,
      "text-opacity": 0.96,
    },
  });
}
function showRegionMultiples(m, on) {
  if (!MAP || !MAP.getLayer("labels-regionx")) return;
  if (!on) { MAP.setLayoutProperty("labels-regionx", "visibility", "none"); return; }
  const rm = (FLOWS && FLOWS.regionsSolarMonthly) || {};
  const src = MAP.getSource("regionx");
  if (!src || !REGIONX_FC || m < 1) return;
  for (const f of REGIONX_FC.features) {
    const s2 = rm[f.properties.name];
    const prev = s2 && s2[m - 1];
    if (!s2 || !prev) { f.properties.xlabel = ""; continue; }
    const x = s2[m] / prev;
    const short = REGION_LABEL_SHORT[f.properties.name] || f.properties.name;
    f.properties.xlabel = short.toUpperCase() + "  " + x.toFixed(1) + "\u00d7";
    f.properties.up = x >= 1 ? 1 : 0;
  }
  src.setData(REGIONX_FC);
  MAP.setLayoutProperty("labels-regionx", "visibility", "visible");
}

const SURGE_X = 2.0;   // month-over-month multiple that counts as surging
function markSurge(m) {
  if (!ARC_FC || !MONTHLY) return;
  for (const arc of ARC_FC.features) {
    const s = MONTHLY.series[arc.properties.name];
    const v = s ? s[m] : 0;
    const prev = s && m > 0 ? s[m - 1] : 0;
    const x = prev > 0 ? v / prev : 1;
    // The whole world flares, because the whole world did: exports more than
    // doubled globally in March. The contrast that makes the frame readable is not
    // Africa against everyone else, it is everyone else against the one region that
    // went the other way. Amber = surged, slate = shrank, dim = neither.
    arc.properties.surge = x >= SURGE_X ? 1 : 0;
    arc.properties.faded = x < 1 ? 1 : 0;   // shrank: the Gulf, and only the Gulf
  }
  if (MAP && MAP.getSource("arcs")) MAP.getSource("arcs").setData(ARC_FC);
}

// Open ocean off the Gulf of Guinea: close enough to read as Africa's number, far
// enough west that it never sits on the continent it is describing.
const BADGE_ANCHOR = [-41, 9];
let badgePlacer = null;
function showSpikeBadge(m) {
  const el = document.getElementById("spike-badge");
  if (!el || !MAP) return;
  const rm = (FLOWS && FLOWS.regionsSolarMonthly) || {};
  if (m < 1) return;
  // world total, not Africa: the badge states the headline, the map states the detail
  let now = 0, before = 0;
  for (const k in rm) { now += rm[k][m] || 0; before += rm[k][m - 1] || 0; }
  if (!before) return;
  const fig = el.querySelector(".sb-x");
  if (fig) fig.textContent = (now / before).toFixed(1) + "\u00d7";
  if (badgePlacer) MAP.off("move", badgePlacer);
  badgePlacer = () => {
    const p = MAP.project(BADGE_ANCHOR);
    el.style.left = p.x + "px";
    el.style.top = p.y + "px";
  };
  badgePlacer();
  MAP.on("move", badgePlacer);
  el.classList.add("show");
  showRegionMultiples(m, true);
}
function hideSpikeBadge() {
  const el = document.getElementById("spike-badge");
  if (el) el.classList.remove("show");
  showRegionMultiples(0, false);
  if (MAP && badgePlacer) { MAP.off("move", badgePlacer); badgePlacer = null; }
}

function setFlare(on) {
  if (!MAP || !MAP.getLayer("arcs-glow")) return;
  if (on) markSurge(tlMonth);

  MAP.setPaintProperty("arcs-glow", "line-opacity",
    on
      ? ["case", ["==", ["get", "surge"], 1],
          ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, 0.75, 1, 1],
          0.06]
      : ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, 0.18, 1, 0.42]);

  if (!MAP.getLayer("arcs-core")) return;
  if (on) {
    MAP.setPaintProperty("arcs-core", "line-color",
      ["case", ["==", ["get", "surge"], 1], "#ffc75a",
               ["==", ["get", "faded"], 1], "#4a6a8c", ACCENT]);
    MAP.setPaintProperty("arcs-core", "line-opacity",
      ["case", ["==", ["get", "surge"], 1],
        ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, 0.75, 1, 1],
        0.16]);
  } else {
    MAP.setPaintProperty("arcs-core", "line-color",
      ["case", ["get", "focus"], ACCENT_HI, ACCENT]);
    MAP.setPaintProperty("arcs-core", "line-opacity",
      ["interpolate", ["linear"], ["get", "w"], 0, 0, 0.05, 0.5, 1, 0.95]);
  }
}

// trend sparkline scrubber: total monthly solar exports, elapsed fill, March tick, playhead
// Dated events on the solar timeline. Rebate dates are sourced fact (teal); the
// Hormuz dates are context the copy treats as inference (grey). Labels name the
// event only and never claim a cause.
const TL_EVENTS = [
  { date: "2026-01-09", day: "Jan 9", label: "Rebate cut announced", sourced: true },
  { date: "2026-02-28", day: "Feb 28", label: "Strait of Hormuz closes", sourced: false },
  { date: "2026-04-01", day: "Apr 1", label: "Rebate ends", sourced: true },
  { date: "2026-06-17", day: "Jun 17", label: "Ceasefire", sourced: false },
];
function eventPos(ev) {               // fractional month index, e.g. Feb 28 ~ Feb + 0.9
  const mi = MONTHLY.months.indexOf(ev.date.slice(0, 7) + "-01");
  return mi < 0 ? -1 : mi + (+ev.date.slice(8, 10) - 1) / 31;
}
function drawScrubber() {
  const cv = document.getElementById("tl-canvas");
  if (!cv || !MONTHLY) return;
  // solar uses its narrative world series; other techs carry their own world total
  const data = ACTIVE.world || (FLOWS.worldByCatMonthly && FLOWS.worldByCatMonthly["Solar PV"]) || [];
  if (!data.length) return;
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth || 248, h = cv.clientHeight || 46;
  cv.width = w * dpr; cv.height = h * dpr;
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const n = MONTHLY.months.length;
  const padX = 6, padT = 7, padB = 5;
  const max = Math.max(...data) * 1.12 || 1;
  const X = (i) => padX + (i / (n - 1)) * (w - 2 * padX);
  const Y = (v) => padT + (1 - v / max) * (h - padT - padB);
  // March 2026 reference tick
  const mi = MONTHLY.months.indexOf("2026-03-01");
  if (mi >= 0) {
    ctx.strokeStyle = "rgba(244,169,59,0.55)"; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(X(mi), padT + 6); ctx.lineTo(X(mi), h - padB); ctx.stroke();
    ctx.setLineDash([]);
    // name the month the dashed rule marks, or it is just a line
    ctx.font = "bold 8px Inter, sans-serif";
    ctx.fillStyle = "rgba(255,199,90,0.95)";
    ctx.textAlign = X(mi) > w - 30 ? "right" : "center";
    ctx.textBaseline = "top";
    ctx.fillText("MAR '26", X(mi), 0);
    ctx.textBaseline = "alphabetic";
  }
  // elapsed area fill up to current month
  ctx.beginPath(); ctx.moveTo(X(0), h - padB);
  for (let i = 0; i <= tlMonth; i++) ctx.lineTo(X(i), Y(data[i]));
  ctx.lineTo(X(tlMonth), h - padB); ctx.closePath();
  ctx.fillStyle = "rgba(47,230,214,0.2)"; ctx.fill();
  // full trend line
  ctx.beginPath();
  data.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
  ctx.strokeStyle = "rgba(122,240,230,0.5)"; ctx.lineWidth = 1.5; ctx.stroke();
  // event pins: short ticks rising from the baseline (solar layer only)
  if (ACTIVE.tech === "solar") {
    for (const ev of TL_EVENTS) {
      const p = eventPos(ev);
      if (p < 0) continue;
      const ex = padX + (p / (n - 1)) * (w - 2 * padX);
      const passed = p <= tlMonth + 0.99;
      ctx.strokeStyle = ev.sourced
        ? (passed ? "rgba(47,230,214,0.95)" : "rgba(47,230,214,0.45)")
        : (passed ? "rgba(178,193,214,0.9)" : "rgba(178,193,214,0.4)");
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(ex, h - padB); ctx.lineTo(ex, h - padB - 9); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(ex, h - padB - 10, 1.8, 0, 7); ctx.fill();
    }
  }
  // playhead
  const px = X(tlMonth);
  ctx.strokeStyle = "#2fe6d6"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(px, padT - 3); ctx.lineTo(px, h - padB); ctx.stroke();
  ctx.fillStyle = "#b6fdf3";
  ctx.beginPath(); ctx.arc(px, Y(data[tlMonth] || 0), 3.4, 0, 7); ctx.fill();
}

// How long the playhead rests on the month it has just drawn. The climax used to
// get the same 420ms as October 2025, which is why the payoff never landed: the
// reader's eye arrives at the spike frame roughly when it leaves. Easing in over
// the two months before March also builds a little anticipation.
function frameHold(m) {
  const spike = MONTHLY.months.indexOf("2026-03-01");
  if (m === spike) return 1600;        // rest on the climax
  if (m === spike - 1) return 700;     // ritardando
  if (m === spike - 2) return 540;
  if (m === spike + 1) return 700;     // and a beat on the fall-back
  // The first eight months only establish a baseline, and the Gulf chart already
  // does that better. Run them fast so the reader reaches March sooner.
  if (m < 8) return 240;
  return 360;
}
function tlPlay() {
  if (!MONTHLY) return;
  clearTimeout(tlTimer);
  const btn = document.getElementById("tl-play");
  if (btn) btn.textContent = "❚❚";
  // recursive timeout rather than a fixed interval, so each frame can hold for a
  // different length. tlTimer stays the single handle tlPause() clears.
  (function step() {
    tlTimer = setTimeout(() => {
      const next = (tlMonth + 1) % MONTHLY.months.length;
      setTimelineMonth(next);
      if (tlTimer) step();
    }, frameHold(tlMonth));
  })();
}
function tlPause() {
  clearTimeout(tlTimer);
  tlTimer = null;
  const btn = document.getElementById("tl-play");
  if (btn) btn.textContent = "►";
}
function tlEnter() {
  const el = document.getElementById("timeline");
  if (!MONTHLY || !el) return;
  el.classList.add("show");
  const stamp = document.getElementById("tl-stamp");
  if (stamp) stamp.classList.add("show");
  // centre the chapter before the animation starts, so the reader is not watching
  // nine seconds of playback with the card half off the bottom of the screen
  const card = document.querySelector('.step[data-step="5"]');
  if (card && !SUPPRESS_AUTOCENTER) card.scrollIntoView({ behavior: "smooth", block: "center" });
  setTimelineMonth(0);
  tlPlay();
}
function tlLeave() {
  const el = document.getElementById("timeline");
  if (el) el.classList.remove("show");
  const stamp = document.getElementById("tl-stamp");
  if (stamp) { stamp.classList.remove("show"); stamp.classList.remove("spike"); }
  tlPause();
  hideSpikeBadge();
}

// Soft "watch this" gate on the timeline step: forward scroll is paused until the
// 18 months play through once. Always escapable (Skip button + scroll-up allowed),
// and disabled under prefers-reduced-motion so no one gets trapped.
function initScrollama() {
  const scroller = scrollama();

  // park the globe top-right again whenever the reader returns to the intro
  const introSec = document.querySelector(".intro");
  if (introSec && "IntersectionObserver" in window) {
    new IntersectionObserver((ents) => {
      for (const e of ents) {
        if (e.isIntersecting && e.intersectionRatio >= 0.55) {
          // scrolling back up to the hero re-hides the filter, same as first load
          const tt = document.getElementById("tech-toggle");
          if (tt) tt.classList.add("hidden-at-intro");
          if (MAP && !INTRO.active && currentStep >= 0) easeToIntroRest(false);
        }
      }
    }, { threshold: [0.55] }).observe(introSec);
  }
  const steps = document.querySelectorAll("#scrolly .step");
  const dots = document.querySelectorAll("#progress .dot");

  // click a progress dot to jump to that step
  dots.forEach((d) =>
    d.addEventListener("click", () => {
      const el = document.querySelector(`#scrolly .step[data-step="${d.dataset.go}"]`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    })
  );

  const restart = document.getElementById("restart");
  if (restart) restart.addEventListener("click", () => {
    // A smooth scroll to the top passes back through every step, and step 5's
    // auto-centre would grab the page and drop the reader on the timeline instead
    // of the title. Suspend it for the length of the journey.
    SUPPRESS_AUTOCENTER = true;
    window.scrollTo({ top: 0, behavior: "smooth" });
    clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => { SUPPRESS_AUTOCENTER = false; }, 1600);
  });

  // timeline controls
  const tlPlayBtn = document.getElementById("tl-play");
  if (tlPlayBtn) tlPlayBtn.addEventListener("click", () => (tlTimer ? tlPause() : tlPlay()));
  const tlCanvas = document.getElementById("tl-canvas");
  if (tlCanvas) {
    let dragging = false;
    const scrub = (clientX) => {
      if (!MONTHLY) return;
      const rect = tlCanvas.getBoundingClientRect();
      const padX = 6;
      let frac = (clientX - rect.left - padX) / (rect.width - 2 * padX);
      frac = Math.max(0, Math.min(1, frac));
      tlPause();
      setTimelineMonth(Math.round(frac * (MONTHLY.months.length - 1)));
    };
    tlCanvas.addEventListener("pointerdown", (e) => { dragging = true; tlCanvas.setPointerCapture(e.pointerId); scrub(e.clientX); });
    tlCanvas.addEventListener("pointermove", (e) => { if (dragging) scrub(e.clientX); });
    tlCanvas.addEventListener("pointerup", () => { dragging = false; });
    window.addEventListener("resize", () => { if (currentStep === 5) drawScrubber(); });
  }

  scroller
    .setup({ step: "#scrolly .step", offset: 0.62, progress: false })
    .onStepEnter((res) => {
      steps.forEach((el) => el.classList.toggle("is-active", el === res.element));
      const i = +res.element.dataset.step;
      currentStep = i;
      dots.forEach((d) => d.classList.toggle("active", +d.dataset.go === i));
      gotoStep(i, false);
      if (i === 0) showDragHint();
      if (i === 1) drawHeroChart();
      if (i === 3) { drawMeChart(); animateGulfBlackout(); }
      if (i === 4) drawCodaChart();
      if (i === 5) tlEnter(); else tlLeave();
    })
    .onStepExit((res) => {
      // leaving the timeline step (e.g. scrolling on to the outro) stops playback
      if (+res.element.dataset.step === 5) tlLeave();
    });
  window.addEventListener("resize", scroller.resize);
}

/* ------------------------------------------------------------------ charts */
function initCharts() {
  window.addEventListener("resize", () => {
    if (currentStep === 1) drawHeroChart();
    if (currentStep === 3) drawMeChart();
    if (currentStep === 4) drawCodaChart();
  });
}

function prepCanvas(id) {
  const cv = document.getElementById(id);
  if (!cv) return null;
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth || 340;
  const h = cv.clientHeight || 160;
  cv.width = w * dpr;
  cv.height = h * dpr;
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

// "nice" axis rounding so gridline labels land on clean numbers
function niceNum(x) {
  const exp = Math.floor(Math.log10(x || 1));
  const f = x / Math.pow(10, exp);
  const nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
  return nf * Math.pow(10, exp);
}
// y tick label: 9000 -> "$9k", 250 -> "$250" (units stated in the chart header)
function fmtAxis(v) {
  if (v >= 1000) { const k = v / 1000; return "$" + (Number.isInteger(k) ? k : k.toFixed(1)) + "k"; }
  return "$" + Math.round(v);
}
function shortMonth(m) {
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return M[+String(m).slice(5, 7) - 1] + " '" + String(m).slice(2, 4);
}

function drawLineChart(id, series, months, opts) {
  opts = opts || {};
  const c = prepCanvas(id);
  if (!c) return;
  const { ctx, w, h } = c;
  const padL = 38, padR = 10, padT = opts.peak ? 26 : opts.month ? 30 : 12, padB = 22;
  const all = series.flatMap((s) => s.data);
  const rawMax = Math.max(1, ...all);
  const step = niceNum(rawMax / 4);
  const max = Math.ceil(rawMax / step) * step; // nice axis top
  const n = months.length;
  const x = (i) => padL + (i / (n - 1)) * (w - padL - padR);
  const y = (v) => padT + (1 - v / max) * (h - padT - padB);

  // horizontal gridlines + y-axis value labels
  ctx.font = "9px Inter, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let v = 0; v <= max + 1e-6; v += step) {
    const gy = y(v);
    ctx.strokeStyle = v === 0 ? "rgba(139,160,189,0.3)" : "rgba(139,160,189,0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR, gy); ctx.stroke();
    ctx.fillStyle = "rgba(170,184,207,0.85)";
    ctx.fillText(fmtAxis(v), padL - 5, gy);
  }
  ctx.textBaseline = "alphabetic";

  // optional vertical annotation marker (e.g. the Apr-1 export deadline)
  if (opts.month) {
    const mi = months.findIndex((m) => String(m).slice(0, 7) === opts.month);
    if (mi >= 0) {
      const mx = x(mi);
      ctx.save();
      ctx.strokeStyle = "rgba(230,238,247,0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(mx, padT); ctx.lineTo(mx, h - padB); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(230,238,247,0.78)";
      ctx.font = "9px Inter, sans-serif";
      const lines = String(opts.label || "").split("\n");
      const flip = mx > w - 70;
      ctx.textAlign = flip ? "right" : "left";
      const lx = flip ? mx - 4 : mx + 4;
      lines.forEach((ln, li) => ctx.fillText(ln, lx, 11 + li * 11));   // sit in the top margin, clear of the spike
      ctx.restore();
    }
  }

  // x-axis month labels: first and last
  ctx.fillStyle = "rgba(170,184,207,0.9)";
  ctx.font = "10px Inter, sans-serif";
  ctx.textAlign = "left"; ctx.fillText(shortMonth(months[0]), padL, h - 6);
  ctx.textAlign = "right"; ctx.fillText(shortMonth(months[n - 1]), w - padR, h - 6);

  for (const s of series) {
    if (s.fill) {
      ctx.beginPath();
      ctx.moveTo(x(0), h - padB);
      s.data.forEach((v, i) => ctx.lineTo(x(i), y(v)));
      ctx.lineTo(x(n - 1), h - padB);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, s.color + "55");
      g.addColorStop(1, s.color + "00");
      ctx.fillStyle = g; ctx.fill();
    }
    ctx.beginPath();
    s.data.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.fill ? 2.6 : 2;
    ctx.shadowColor = s.color;
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;
    const li = s.data.length - 1;
    ctx.fillStyle = s.color;
    ctx.beginPath(); ctx.arc(x(li), y(s.data[li]), 2.6, 0, 7); ctx.fill();
  }

  // peak callout: ring the max point of the first series and label its value
  if (opts.peak && series[0]) {
    const d = series[0].data;
    let pi = 0; for (let i = 1; i < d.length; i++) if (d[i] > d[pi]) pi = i;
    const px = x(pi), py = y(d[pi]);
    ctx.strokeStyle = ACCENT_HI; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, py, 5, 0, 7); ctx.stroke();
    ctx.fillStyle = ACCENT_HI;
    ctx.beginPath(); ctx.arc(px, py, 2.4, 0, 7); ctx.fill();
    ctx.font = "bold 13px Inter, sans-serif";
    ctx.textAlign = px > w - 70 ? "right" : "center";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("$" + Math.round(d[pi]) + "M", px, py - 12);
    ctx.font = "9px Inter, sans-serif";
    ctx.fillStyle = "rgba(170,184,207,0.95)";
    ctx.fillText(shortMonth(months[pi]), px, py - 26);
  }
}

// big hero chart: the Africa solar spike, the climax of the story
function drawHeroChart() {
  const r = FLOWS.regionsSolarMonthly || {};
  drawLineChart("hero-chart", [
    { data: r["Africa"] || [], color: "#f4a93b", fill: true },
  ], FLOWS.months, { peak: true });
}

function drawMeChart() {
  const r = FLOWS.regionsSolarMonthly || {};
  drawLineChart("me-chart", [
    { data: r["Middle East"] || [], color: "#2fe6d6" },
    { data: r["Africa"] || [], color: "#f4a93b" },
  ], FLOWS.months, { month: "2026-04", label: "Apr 1:\ntax break ends" });
}

function drawCodaChart() {
  const wbc = FLOWS.worldByCatMonthly || {};
  drawLineChart("coda-chart", [
    { data: wbc["Solar PV"] || [], color: "#2fe6d6" },
    { data: wbc["Batteries"] || [], color: "#9b8cff" },
    { data: wbc["EVs"] || [], color: "#f4a93b" },
  ], FLOWS.months);
}

/* ------------------------------------------------------- end-screen dimming */
// Dim the globe once the reader reaches the closing section, so the bridge card
// and the closing line read as the end of the story rather than more map.
(function initOutroDim() {
  const outro = document.querySelector(".outro");
  if (!outro || !("IntersectionObserver" in window)) return;
  new IntersectionObserver((ents) => {
    for (const e of ents) document.documentElement.classList.toggle("at-outro", e.isIntersecting);
  }, { rootMargin: "0px 0px -35% 0px" }).observe(outro);
})();
