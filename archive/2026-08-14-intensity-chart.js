/* ============================================================================
   China's electricity intensity, 2000-2025
   ----------------------------------------------------------------------------
   Extracted from demand.js on 2026-08-14. This beat was cut from Part 2 because
   it answered a different question than the rest of the page (Europe's demand
   for Chinese batteries), and interrupted the argument at its turning point.

   Kept intact and self-contained so it can carry a standalone piece later. To
   revive it you need:
     - data/china-demand-gdp.json           (still in the repo)
     - the #intensity markup block          (see 2026-08-14-demand.html.bak-pre-restructure)
     - the .intensity / .in-* rules         (still in style.css)
     - INTENSITY set from that JSON, then initIntensity() on load, and
       drawIntensity(inProgress) on resize
============================================================================ */

/* ============================================================================
   BEAT 3b — China's electricity intensity, 2000-2025

   One line: electricity used per unit of real GDP, indexed to 2000 = 100.
   Deliberately NOT two indexed lines (demand vs GDP) — that chart's slope is
   an artefact of the base year you pick (+0.01pp/yr from 2010, +1.03pp/yr
   from 2019, same underlying data). This curve's shape is base-independent.
   The line draws in on scroll; hovering reads out a single year.
============================================================================ */
let inProgress = 0, inHover = null, inGeom = null, inPlayed = false;

/* Colour carries one meaning here: amber = intensity rising, teal = intensity
   falling. Purple was dropped because it already means "EV" elsewhere in this
   piece, and a colour cannot mean two things in one scroll.
   Bands are deliberately faint — the LINE carries the encoding (see inSlopeColor),
   and the bands are just the named periods behind it. */
const IN_PHASE_COLORS = {
  "The industrial climb": "rgba(244,169,59,0.14)",
  "The efficiency decade": "rgba(47,230,214,0.15)",
  "Re-coupling": "rgba(244,169,59,0.19)",
};

/* The gradient is slope-encoded: the line warms as intensity climbs and cools as
   it falls, so the colour restates the one thing the chart is about. An earlier
   version ran amber-to-purple left-to-right, which looked good but encoded
   nothing except horizontal position. */
const IN_RISE = [255, 166, 38];   // amber, full strength
const IN_FALL = [45, 240, 222];   // teal, full strength
const IN_FLAT = [236, 244, 253];  // bright neutral for a year that barely moves

function inMix(a, b, t) {
  return [Math.round(a[0] + (b[0] - a[0]) * t),
          Math.round(a[1] + (b[1] - a[1]) * t),
          Math.round(a[2] + (b[2] - a[2]) * t)];
}
/** Colour for a rate of change, normalised against the biggest move in the series.
 *  Fully opaque, with a floor under the mix so even a small move reads as a hue
 *  rather than washing out to grey. */
function inSlopeColor(delta, maxAbs) {
  const t = Math.max(-1, Math.min(1, delta / (maxAbs || 1)));
  const eased = Math.sign(t) * (0.34 + 0.66 * Math.pow(Math.abs(t), 0.42));
  const rgb = eased >= 0 ? inMix(IN_FLAT, IN_RISE, eased) : inMix(IN_FLAT, IN_FALL, -eased);
  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
}

function initIntensity() {
  const wrap = document.getElementById("intensity");
  const cv = document.getElementById("in-canvas");
  if (!wrap || !cv || !INTENSITY) { if (wrap) wrap.style.display = "none"; return; }

  // phase chips under the chart
  const chips = document.getElementById("in-phases");
  if (chips) {
    chips.innerHTML = INTENSITY.phases.map((p) => {
      const dir = p.intensityTo > p.intensityFrom ? "up" : "down";
      const arrow = dir === "up" ? "&uarr;" : "&darr;";
      return `<span class="in-chip in-chip-${dir}">
        <b>${p.from}&ndash;${p.to}</b>
        <em>${p.label}</em>
        <i>${arrow} ${p.intensityFrom} to ${p.intensityTo}</i>
      </span>`;
    }).join("");
  }

  const narr = document.getElementById("in-narr");
  if (narr) narr.innerHTML = intensityNarrative(null);

  // pointer readout — mouse on desktop, touch on phones
  const readAt = (clientX) => {
    if (!inGeom) return;
    const r = cv.getBoundingClientRect();
    const i = nearestYearIndex(clientX - r.left);
    if (i !== inHover) { inHover = i; drawIntensity(inProgress); updateIntensityReadout(); }
  };
  const clearRead = () => { inHover = null; drawIntensity(inProgress); updateIntensityReadout(); };

  cv.addEventListener("mousemove", (e) => readAt(e.clientX));
  cv.addEventListener("mouseleave", clearRead);

  // Touch: track along the line without hijacking vertical scroll. Only when the
  // finger is moving more horizontally than vertically do we take the gesture.
  let tStart = null, tOwned = false;
  cv.addEventListener("touchstart", (e) => {
    const t = e.touches[0]; tStart = { x: t.clientX, y: t.clientY }; tOwned = false;
    readAt(t.clientX);
  }, { passive: true });
  cv.addEventListener("touchmove", (e) => {
    const t = e.touches[0];
    if (!tOwned && tStart) {
      if (Math.abs(t.clientX - tStart.x) <= Math.abs(t.clientY - tStart.y)) return; // let the page scroll
      tOwned = true;
    }
    if (tOwned) { e.preventDefault(); readAt(t.clientX); }
  }, { passive: false });
  cv.addEventListener("touchend", () => { tStart = null; tOwned = false; }, { passive: true });

  if (REDUCE || !("IntersectionObserver" in window)) {
    inProgress = 1; inPlayed = true; drawIntensity(1); return;
  }
  const io = new IntersectionObserver((ents) => {
    ents.forEach((e) => { if (e.isIntersecting && !inPlayed) { inPlayed = true; animateIntensity(); io.unobserve(e.target); } });
  }, { threshold: 0.35 });
  io.observe(wrap);
  drawIntensity(0);
}

function animateIntensity() {
  const dur = 1500, t0 = performance.now();
  const tick = (now) => {
    const t = Math.min(1, (now - t0) / dur);
    inProgress = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // easeInOutQuad
    drawIntensity(inProgress);
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function nearestYearIndex(px) {
  if (!inGeom) return null;
  const { padL, plotW, n } = inGeom;
  const t = (px - padL) / plotW;
  if (t < -0.04 || t > 1.04) return null;
  return Math.max(0, Math.min(n - 1, Math.round(t * (n - 1))));
}

function intensityNarrative(i) {
  const h = INTENSITY.headline;
  if (i == null) {
    return `China used about <b>${h.peak2007}</b> units of electricity per unit of economy in 2007, against 100 in 2000.
      By 2016 that had fallen to <b>${h.trough2016}</b>. Since then it has climbed back to <b>${h.value2024}</b> in 2024,
      and then held flat at <b>${h.latest2025}</b> in 2025.
      <span class="in-hoverhint">Tap or drag along the line to read a single year.</span>`;
  }
  const r = INTENSITY.series[i];
  const gap = r.gapPP;
  const gapTxt = gap == null ? "" :
    gap > 0.15 ? `Electricity grew <b>${gap.toFixed(2)}pp faster</b> than the economy.`
    : gap < -0.15 ? `Electricity grew <b>${Math.abs(gap).toFixed(2)}pp slower</b> than the economy.`
    : `Electricity and the economy grew at <b>almost exactly the same rate</b>.`;
  return `<b>${r.year}</b> — intensity <b>${r.intensityIndex}</b>.
    Demand ${r.demandTWh.toLocaleString()} TWh${r.demandGrowthPct == null ? "" : ` (${r.demandGrowthPct > 0 ? "+" : ""}${r.demandGrowthPct}%)`},
    GDP ${r.gdpGrowthPct == null ? "n/a" : (r.gdpGrowthPct > 0 ? "+" : "") + r.gdpGrowthPct + "%"}. ${gapTxt}`;
}

function updateIntensityReadout() {
  // The narrative line under the chart is the readout. A floating pill used to
  // duplicate it, pinned to the top of the chart and usually out of view.
  const narr = document.getElementById("in-narr");
  if (narr) narr.innerHTML = intensityNarrative(inHover);
}

function drawIntensity(progress) {
  const cv = document.getElementById("in-canvas");
  if (!cv || !INTENSITY) return;
  const wrap = cv.parentElement;
  const w = wrap.clientWidth, h = Math.max(240, Math.min(360, Math.round(w * 0.46)));
  const dpr = window.devicePixelRatio || 1;
  cv.style.width = w + "px"; cv.style.height = h + "px";
  cv.width = w * dpr; cv.height = h * dpr;
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);

  const rows = INTENSITY.series, n = rows.length;
  const padL = 44, padR = 16, padT = 26, padB = 30;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const vals = rows.map((r) => r.intensityIndex);
  // Tight domain (step 2, small pad) so the curve fills the box instead of
  // sitting in dead space above and below.
  const lo = Math.floor((Math.min(...vals) - 1.5) / 2) * 2;
  const hi = Math.ceil((Math.max(...vals) + 1.5) / 2) * 2;
  const X = (i) => padL + (i / (n - 1)) * plotW;
  const Y = (v) => padT + (1 - (v - lo) / (hi - lo)) * plotH;
  inGeom = { padL, plotW, n, X, Y };

  // Transition years first — the gaps between named phases. Without this, years
  // like 2025 fall into an unexplained dark stripe, which visually buries the
  // exact point the copy calls out.
  const inAPhase = new Set();
  INTENSITY.phases.forEach((p) => { for (let y = p.from; y <= p.to; y++) inAPhase.add(y); });
  ctx.fillStyle = "rgba(150,172,200,0.085)";
  let runStart = null;
  rows.forEach((r, i) => {
    const isGap = !inAPhase.has(r.year);
    if (isGap && runStart === null) runStart = i;
    if ((!isGap || i === rows.length - 1) && runStart !== null) {
      const end = isGap ? i : i - 1;
      // Overlap the neighbouring phase by a full year; the phase bands are painted
      // after this and cover the overlap, so no dark sliver is left at the seam.
      const x0 = X(Math.max(0, runStart - 1)), x1 = X(Math.min(n - 1, end + 1));
      ctx.fillRect(x0, padT, x1 - x0, plotH);
      runStart = null;
    }
  });

  // phase bands
  INTENSITY.phases.forEach((p) => {
    const i0 = rows.findIndex((r) => r.year === p.from);
    const i1 = rows.findIndex((r) => r.year === p.to);
    if (i0 < 0 || i1 < 0) return;
    ctx.fillStyle = IN_PHASE_COLORS[p.label] || "rgba(139,160,189,0.06)";
    ctx.fillRect(X(i0), padT, X(i1) - X(i0), plotH);
  });

  // gridlines + y labels
  ctx.font = "10px Inter, sans-serif"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (let v = Math.ceil(lo / 5) * 5; v <= hi; v += 5) {
    const gy = Y(v);
    ctx.strokeStyle = v === 100 ? "rgba(139,160,189,0.34)" : "rgba(139,160,189,0.11)";
    ctx.lineWidth = 1;
    if (v === 100) ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR, gy); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = v === 100 ? "rgba(232,238,247,0.75)" : "rgba(170,184,207,0.6)";
    ctx.fillText(String(v), padL - 6, gy);
  }

  // x labels — thinned on narrow screens, where ~10px per year makes four labels collide
  const narrow = w < 520;
  ctx.textBaseline = "alphabetic"; ctx.fillStyle = "rgba(170,184,207,0.85)";
  (narrow ? [[0, "left"], [n - 1, "right"]] : [[0, "left"], [7, "center"], [16, "center"], [n - 1, "right"]])
    .forEach(([i, al]) => { ctx.textAlign = al; ctx.fillText(String(rows[i].year), X(i), h - 9); });

  // ---- the line: slope-encoded gradient, drawn segment by segment ----------
  const shown = Math.max(1, Math.round(progress * (n - 1)) + 1);

  // Per-vertex slope = mean of the segments either side, so colour flows across
  // joins instead of stepping at each year.
  const deltas = vals.map((v, i) => (i === 0 ? vals[1] - vals[0] : v - vals[i - 1]));
  const maxAbs = Math.max(...deltas.map(Math.abs)) || 1;
  const vertexSlope = vals.map((_, i) => {
    const a = deltas[i], b = deltas[Math.min(n - 1, i + 1)];
    return i === n - 1 ? a : (a + b) / 2;
  });
  // area fill for depth, keyed to the line but well below it in the hierarchy
  if (shown > 1) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(X(0), Y(lo));
    for (let i = 0; i < shown; i++) ctx.lineTo(X(i), Y(vals[i]));
    ctx.lineTo(X(shown - 1), Y(lo));
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, padT, 0, h - padB);
    fill.addColorStop(0, "rgba(232,240,250,0.14)");
    fill.addColorStop(1, "rgba(232,240,250,0)");
    ctx.fillStyle = fill; ctx.fill();
    ctx.restore();
  }

  // The stroke sits at full opacity — a single data series shouldn't fade, and
  // the hue is doing the encoding, so it needs to read cleanly at a glance.
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.shadowColor = "rgba(120,180,220,0.45)"; ctx.shadowBlur = 10;
  for (let i = 0; i < shown - 1; i++) {
    const g = ctx.createLinearGradient(X(i), 0, X(i + 1), 0);
    g.addColorStop(0, inSlopeColor(vertexSlope[i], maxAbs));
    g.addColorStop(1, inSlopeColor(vertexSlope[i + 1], maxAbs));
    ctx.beginPath();
    ctx.moveTo(X(i), Y(vals[i]));
    ctx.lineTo(X(i + 1), Y(vals[i + 1]));
    ctx.strokeStyle = g; ctx.lineWidth = 3.1;
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // leading dot while animating
  if (progress < 1 && shown > 0) {
    const li = shown - 1;
    ctx.fillStyle = "#e8eef7"; ctx.beginPath(); ctx.arc(X(li), Y(vals[li]), 3.2, 0, 7); ctx.fill();
  }

  if (progress >= 0.999) {
    // the three moments worth naming
    const mark = (year, label, dy, align) => {
      const i = rows.findIndex((r) => r.year === year);
      if (i < 0) return;
      ctx.fillStyle = "#e8eef7";
      ctx.beginPath(); ctx.arc(X(i), Y(vals[i]), 3, 0, 7); ctx.fill();
      ctx.strokeStyle = "#04121a"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.font = "600 10px Inter, sans-serif"; ctx.textAlign = align;
      ctx.fillStyle = "rgba(232,238,247,0.9)";
      ctx.fillText(label, X(i) + (align === "left" ? 7 : align === "right" ? -7 : 0), Y(vals[i]) + dy);
    };
    if (narrow) {
      // Only room for one label at phone width; keep the one the copy calls out.
      mark(2007, "", -10, "center");
      mark(2016, "", 16, "center");
      mark(2025, "2025 flat", -10, "right");
    } else {
      mark(2007, "2007 peak", -10, "center");
      mark(2016, "2016 low", 16, "center");
      mark(2025, "2025 flat", -10, "right");
    }
  }

  // hover guide
  if (inHover != null) {
    const hx = X(inHover);
    ctx.strokeStyle = "rgba(230,238,247,0.45)"; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(hx, padT); ctx.lineTo(hx, h - padB); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = ACCENT_HI;
    ctx.beginPath(); ctx.arc(hx, Y(vals[inHover]), 4, 0, 7); ctx.fill();
    ctx.strokeStyle = "#04121a"; ctx.lineWidth = 1.5; ctx.stroke();
  }
}
