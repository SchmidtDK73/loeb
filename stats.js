"use strict";
// Løb – analyse af ture: mellemtider, grafer, farvet rute, personlige rekorder og statistik.
// En tur har `track`: [[sekunder i bevægelse, meter, højde], …], ét punkt pr. punkt i `route`.
// Bruger fmt, DB, tile m.m. fra app.js (kaldes først, når app.js er indlæst).

const PR_DISTS = [1000, 5000, 10000, 21097.5];
const PR_NAME = { 1000: "1 km", 5000: "5 km", 10000: "10 km", 21097.5: "Halvmaraton" };
const PR_SPOKEN = { 1000: "kilometer", 5000: "5 kilometers", 10000: "10 kilometers", 21097.5: "half marathon" };

// ---------- Punkter ----------
// Tynder punkterne ud (mindst 10 m eller 15 s imellem), så historikken ikke fylder for meget
function thinTrack(route, track) {
  if (!track || track.length !== route.length || route.length < 3) return { route, track: track && track.length === route.length ? track : [] };
  const R = [route[0]], T = [track[0]];
  for (let i = 1; i < route.length - 1; i++) {
    const p = T[T.length - 1];
    if (track[i][1] - p[1] >= 10 || track[i][0] - p[0] >= 15) { R.push(route[i]); T.push(track[i]); }
  }
  R.push(route[route.length - 1]); T.push(track[track.length - 1]);
  return { route: R, track: T };
}
const hasTrack = (r) => r.track && r.track.length > 1 && r.track.length === r.route.length;

// Værdi (kolonne col) ved en given distance, lineært mellem punkterne
function valueAt(track, d, col = 0) {
  let lo = 0, hi = track.length - 1;
  if (d <= track[0][1]) return track[0][col];
  if (d >= track[hi][1]) return track[hi][col];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (track[m][1] < d) lo = m; else hi = m; }
  const a = track[lo], b = track[hi];
  if (a[col] == null || b[col] == null) return a[col] ?? b[col];
  const f = b[1] > a[1] ? (d - a[1]) / (b[1] - a[1]) : 0;
  return a[col] + f * (b[col] - a[col]);
}

// ---------- Rekorder ----------
// Hurtigste tid på hver rekord-distance et vilkårligt sted i turen
function bestEfforts(track) {
  const out = {};
  if (!track || track.length < 2) return out;
  const total = track[track.length - 1][1];
  for (const D of PR_DISTS) {
    if (total < D) continue;
    let best = Infinity, i = 0;
    for (let j = 1; j < track.length; j++) {
      const target = track[j][1] - D;
      if (target < 0) continue;
      while (i + 1 < j && track[i + 1][1] <= target) i++;
      const a = track[i], b = track[i + 1];
      const f = b[1] > a[1] ? Math.min(1, Math.max(0, (target - a[1]) / (b[1] - a[1]))) : 0;
      best = Math.min(best, track[j][0] - (a[0] + f * (b[0] - a[0])));
    }
    if (isFinite(best) && best > 0) out[D] = Math.round(best);
  }
  return out;
}
// Ture uden punkter (ældre ture): gennemsnitstempoet ganget op
function effortsOf(r) {
  if (r.best) return r.best;
  if (hasTrack(r)) return (r.best = bestEfforts(r.track));
  const o = {};
  for (const D of PR_DISTS) if (r.distance >= D && r.duration > 0) o[D] = Math.round((r.duration * D) / r.distance);
  return o;
}
// Bedste tid pr. distance: { D: { sec, run } }. Gåture tæller ikke.
function records(except) {
  const rec = {};
  for (const r of DB.runs) {
    if (r.walk || r === except) continue;
    const b = effortsOf(r);
    for (const D of PR_DISTS) if (b[D] && (!rec[D] || b[D] < rec[D].sec)) rec[D] = { sec: b[D], run: r };
  }
  return rec;
}
// Rekorder, som en ny tur slår: [[D, sek], …]
function newRecords(run) {
  const old = records(run), b = effortsOf(run);
  return PR_DISTS.filter((D) => b[D] && (!old[D] || b[D] < old[D].sec)).map((D) => [D, b[D]]);
}

// ---------- Mellemtider, højde og tempo ----------
function splits(track) {
  if (!track || track.length < 2) return [];
  const total = track[track.length - 1][1], out = [];
  let prevT = track[0][0], prevA = valueAt(track, 0, 2), k = 1;
  for (; k * 1000 <= total; k++) {
    const t = valueAt(track, k * 1000), a = valueAt(track, k * 1000, 2);
    out.push({ km: 1, sec: t - prevT, elev: a != null && prevA != null ? a - prevA : null });
    prevT = t; prevA = a;
  }
  const rest = total - (k - 1) * 1000;
  if (rest >= 50) {
    const last = track[track.length - 1];
    out.push({ km: rest / 1000, sec: last[0] - prevT, elev: last[2] != null && prevA != null ? last[2] - prevA : null });
  }
  return out;
}
// Samlet stigning (små udsving under 3 m tælles ikke)
function elevGain(track) {
  if (!track) return 0;
  let gain = 0, ref = null;
  for (const p of track) {
    if (p[2] == null) continue;
    if (ref == null) ref = p[2];
    else if (p[2] - ref >= 3) { gain += p[2] - ref; ref = p[2]; }
    else if (ref - p[2] >= 3) ref = p[2];
  }
  return Math.round(gain);
}
// Tempo (sek/km) og højde for hvert stykke af turen
function series(track) {
  const total = track[track.length - 1][1];
  const step = Math.max(50, total / 80), pts = [];
  for (let d = 0; d + step <= total + 1; d += step) {
    const dt = valueAt(track, Math.min(total, d + step)) - valueAt(track, d);
    pts.push({ d: d + step / 2, pace: dt > 0 ? (dt / step) * 1000 : null, alt: valueAt(track, d + step / 2, 2) });
  }
  // udglat tempoet lidt
  return pts.map((p, i) => {
    const w = pts.slice(Math.max(0, i - 2), i + 3).map((x) => x.pace).filter((x) => x);
    return { ...p, pace: w.length ? Math.min(1200, w.reduce((a, b) => a + b, 0) / w.length) : null };
  });
}

// ---------- Grafer ----------
function lineChart(pts, key, { invert = false, color = "#ff4f55", fill = "rgba(255,79,85,.15)", label = (v) => v } = {}) {
  const W = 340, H = 120, P = { l: 38, r: 6, t: 8, b: 18 };
  const vals = pts.map((p) => p[key]).filter((v) => v != null);
  if (vals.length < 2) return "";
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < (invert ? 30 : 10)) { const m = (hi + lo) / 2, h = invert ? 15 : 5; lo = m - h; hi = m + h; }
  const maxD = pts[pts.length - 1].d;
  const x = (d) => P.l + (d / maxD) * (W - P.l - P.r);
  const y = (v) => { const f = (v - lo) / (hi - lo); return P.t + (invert ? f : 1 - f) * (H - P.t - P.b); };
  const good = pts.filter((p) => p[key] != null);
  const line = good.map((p, i) => `${i ? "L" : "M"}${x(p.d).toFixed(1)},${y(p[key]).toFixed(1)}`).join("");
  const base = H - P.b;
  const area = `${line}L${x(good[good.length - 1].d).toFixed(1)},${base}L${x(good[0].d).toFixed(1)},${base}Z`;
  const kmTicks = [];
  const every = maxD > 15000 ? 5000 : maxD > 6000 ? 2000 : 1000;
  for (let d = every; d < maxD; d += every) kmTicks.push(d);
  const top = invert ? lo : hi, bottom = invert ? hi : lo;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <line x1="${P.l}" x2="${W - P.r}" y1="${P.t}" y2="${P.t}" class="grid"/><line x1="${P.l}" x2="${W - P.r}" y1="${base}" y2="${base}" class="grid"/>
    <text x="${P.l - 5}" y="${P.t + 4}" text-anchor="end">${label(top)}</text><text x="${P.l - 5}" y="${base}" text-anchor="end">${label(bottom)}</text>
    ${kmTicks.map((d) => `<text x="${x(d)}" y="${H - 3}" text-anchor="middle">${d / 1000}</text>`).join("")}
    <path d="${area}" fill="${fill}"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

// Rute farvet efter fart: blå = langsomst, rød = hurtigst (i forhold til resten af turen)
const SPEED_COLORS = ["#3b82f6", "#06b6d4", "#22c55e", "#f59e0b", "#ef4444"];
function speedSegments(route, track) {
  const n = route.length, sp = [];
  for (let i = 0; i < n - 1; i++) {
    const a = track[Math.max(0, i - 2)], b = track[Math.min(n - 1, i + 3)];
    sp.push(b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0);
  }
  const sorted = [...sp].sort((a, b) => a - b), q = (f) => sorted[Math.floor(f * (sorted.length - 1))];
  const cuts = [q(0.2), q(0.4), q(0.6), q(0.8)];
  const bucket = (v) => cuts.filter((c) => v > c).length;
  const groups = [];
  for (let i = 0; i < n - 1; i++) {
    const c = SPEED_COLORS[bucket(sp[i])], g = groups[groups.length - 1];
    if (g && g.color === c) g.pts.push(route[i + 1]);
    else groups.push({ color: c, pts: [route[i], route[i + 1]] });
  }
  return groups;
}

// ---------- En tur ----------
function pageRun(r) {
  return () => {
    const tr = hasTrack(r) ? r.track : null;
    const sp = tr ? splits(tr) : [];
    const gain = tr ? elevGain(tr) : 0;
    const hasAlt = tr && tr.some((p) => p[2] != null);
    const recs = r.walk ? {} : records();
    const mine = r.walk ? [] : PR_DISTS.filter((D) => recs[D] && recs[D].run === r);
    const ser = tr && tr[tr.length - 1][1] >= 300 ? series(tr) : null;
    const fastest = sp.length ? Math.min(...sp.filter((s) => s.km >= 0.5).map((s) => s.sec / s.km)) : 0;
    return [r.title, `<div class="stack detail">
    <div class="detail-map" id="detailMap"></div>
    ${tr && tr.length > 5 ? `<div class="speed-legend"><span>Langsom</span>${SPEED_COLORS.map((c) => `<i style="background:${c}"></i>`).join("")}<span>Hurtig</span></div>` : ""}
    <div class="muted" style="font-size:15px">${fmt.date(r.date, true)}${r.watch ? " · ⌚ Apple Watch" : ""}</div>
    ${mine.length ? `<div class="pr-badges">${mine.map((D) => `<span>🏆 Bedste ${PR_NAME[D]} · ${fmt.clock(recs[D].sec)}</span>`).join("")}</div>` : ""}
    <div class="stats four">${tile("Distance", fmt.km(r.distance), "km")}${tile("Tid", fmt.clock(r.duration))}${tile("Tempo", fmt.pace(paceOf(r)), "/km")}${tile("Kalorier", kcalOf(r), r.kcal != null && r.watch ? "kcal ⌚" : "kcal")}${hasAlt ? tile("Stigning", gain, "m") : ""}</div>
    ${sp.length ? `<div class="section-h">Mellemtider</div>
    <div class="card splits"><div class="split hd"><span>Km</span><span>Tempo</span><span></span><span>Højde</span></div>
      ${sp.map((s, i) => { const pace = s.sec / s.km; return `<div class="split"><span>${s.km === 1 ? i + 1 : fmt.target(Math.round(s.km * 100) / 100)}</span><span>${fmt.pace(pace)}</span>
        <span class="bar"><i style="width:${Math.max(8, Math.min(100, (fastest / pace) * 100))}%${pace === fastest ? ";background:var(--g-goal)" : ""}"></i></span><span>${s.elev == null ? "–" : `${s.elev >= 0 ? "+" : ""}${Math.round(s.elev)} m`}</span></div>`; }).join("")}</div>` : ""}
    ${ser ? `<div class="section-h">Tempo <small>min/km</small></div><div class="card chart-card">${lineChart(ser, "pace", { invert: true, label: (v) => fmt.pace(v) })}</div>` : ""}
    ${ser && hasAlt ? `<div class="section-h">Højde <small>meter</small></div><div class="card chart-card">${lineChart(ser, "alt", { color: "#33c773", fill: "rgba(51,199,115,.18)", label: (v) => Math.round(v) })}</div>` : ""}
    ${!tr ? `<div class="muted" style="font-size:13px;text-align:center">Mellemtider og grafer vises for nye ture.</div>` : ""}
    <button class="card delete" data-delete="${r.id}">Slet ${r.walk ? "gåtur" : "løbetur"}</button></div>`, () => {
      const map = L.map("detailMap", { zoomControl: false }).setView([55.68, 12.57], 13);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      if (r.route.length > 1) {
        if (tr && tr.length > 5) speedSegments(r.route, tr).forEach((g) => L.polyline(g.pts, { color: g.color, weight: 6, lineCap: "round", lineJoin: "round" }).addTo(map));
        const bounds = L.polyline(r.route, tr && tr.length > 5 ? { opacity: 0 } : { color: r.walk ? "#1fa3e0" : "#ff4f55", weight: 6, lineCap: "round" }).addTo(map);
        L.circleMarker(r.route[0], { radius: 7, color: "#fff", weight: 3, fillColor: "#33c773", fillOpacity: 1 }).addTo(map);
        L.circleMarker(r.route[r.route.length - 1], { radius: 7, color: "#fff", weight: 3, fillColor: "#ff3d6b", fillOpacity: 1 }).addTo(map);
        map.fitBounds(bounds.getBounds(), { padding: [24, 24] });
      }
    }];
  };
}

// ---------- Statistik-fanen ----------
const DAY = 86400000;
function weekStartOf(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
function monthStartOf(t) { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

function streaks() {
  const days = new Set(DB.runs.map((r) => dayKey(r.date)));
  let cur = 0, t = Date.now();
  if (!days.has(dayKey(t))) t -= DAY; // i dag tæller først, når der er løbet
  while (days.has(dayKey(t))) { cur++; t -= DAY; }
  const sorted = [...new Set(DB.runs.map((r) => { const d = new Date(r.date); d.setHours(12, 0, 0, 0); return d.getTime(); }))].sort((a, b) => a - b);
  let best = 0, run = 0, prev = null;
  for (const t2 of sorted) { run = prev != null && Math.round((t2 - prev) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = t2; }
  return { cur, best };
}

function bars(mode) {
  const n = 12, now = Date.now(), list = [];
  for (let i = n - 1; i >= 0; i--) {
    let start, end, label;
    if (mode === "month") {
      const d = new Date(now); const s = new Date(d.getFullYear(), d.getMonth() - i, 1), e = new Date(d.getFullYear(), d.getMonth() - i + 1, 1);
      start = s.getTime(); end = e.getTime(); label = s.toLocaleString(DA, { month: "short" }).replace(".", "");
    } else {
      start = weekStartOf(now) - i * 7 * DAY; end = start + 7 * DAY;
      const d = new Date(start); label = `${d.getDate()}/${d.getMonth() + 1}`;
    }
    const rs = DB.runs.filter((r) => r.date >= start && r.date < end);
    list.push({ label, run: rs.filter((r) => !r.walk).reduce((a, r) => a + r.distance, 0) / 1000, walk: rs.filter((r) => r.walk).reduce((a, r) => a + r.distance, 0) / 1000, count: rs.length });
  }
  const max = Math.max(1, ...list.map((b) => b.run + b.walk));
  const W = 340, H = 150, top = 18, base = H - 18, bw = (W / n) * 0.62;
  const y = (v) => ((base - top) * v) / max;
  const svg = `<svg class="chart bars" viewBox="0 0 ${W} ${H}">
    <line x1="0" x2="${W}" y1="${base}" y2="${base}" class="grid"/>
    ${list.map((b, i) => {
      const cx = (W / n) * (i + 0.5), hr = y(b.run), hw = y(b.walk), cur = i === n - 1;
      return `${hw ? `<rect x="${cx - bw / 2}" y="${base - hr - hw}" width="${bw}" height="${hw}" rx="3" fill="url(#gWalk)" opacity="${cur ? 1 : 0.75}"/>` : ""}
        ${hr ? `<rect x="${cx - bw / 2}" y="${base - hr}" width="${bw}" height="${hr}" rx="3" fill="url(#gRun)" opacity="${cur ? 1 : 0.75}"/>` : ""}
        ${b.run + b.walk ? `<text x="${cx}" y="${base - hr - hw - 4}" text-anchor="middle" class="val">${fmt.target(Math.round((b.run + b.walk) * 10) / 10)}</text>` : ""}
        <text x="${cx}" y="${H - 4}" text-anchor="middle"${cur ? ' class="cur"' : ""}>${b.label}</text>`;
    }).join("")}</svg>`;
  return { svg, list };
}

function viewStats() {
  if (!DB.runs.length) return ["Statistik", `<div class="empty"><div class="ic">📊</div><h3>Ingen statistik endnu</h3>Når du har løbet eller gået en tur, kan du se dine km pr. uge, dine rekorder og meget mere her.</div>`];
  const mode = App.statsMode || "week";
  const wk = DB.runs.filter((r) => r.date >= weekStartOf(Date.now())).reduce((a, r) => a + r.distance, 0) / 1000;
  const goal = DB.weekGoal, pct = Math.min(1, wk / goal);
  const { svg, list } = bars(mode);
  const cur = list[list.length - 1];
  const recs = records();
  const runsOnly = DB.runs.filter((r) => !r.walk);
  const longest = runsOnly.reduce((a, r) => (!a || r.distance > a.distance ? r : a), null);
  const weeks = {};
  for (const r of DB.runs) { const w = weekStartOf(r.date); weeks[w] = (weeks[w] || 0) + r.distance; }
  const bestWeek = Math.max(0, ...Object.values(weeks));
  const st = streaks();
  const climb = DB.runs.reduce((a, r) => a + (hasTrack(r) ? elevGain(r.track) : 0), 0);
  return ["Statistik", `
    <div class="card goal-card">
      <div class="ring small">${ringSVG(pct, { stroke: 12, grad: pct >= 1 ? "gGoal" : "gRun", size: 96 })}<div class="center"><b>${Math.round(pct * 100)}%</b></div></div>
      <div class="goal-txt"><small>Denne uge</small><div><b class="big">${fmt.target(Math.round(wk * 10) / 10)}</b> af ${fmt.target(goal)} km</div>
        <div class="muted" style="font-size:13px">${pct >= 1 ? "Ugemålet er nået! 🎉" : `${fmt.target(Math.round((goal - wk) * 10) / 10)} km tilbage`}</div>
        <label class="weight goal-edit"><span>Ugemål</span><input id="goalInput" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="${fmt.target(goal)}" aria-label="Ugemål i km"><b>km</b></label></div>
    </div>
    <div class="seg"><button class="${mode === "week" ? "on" : ""}" data-statsmode="week">Uger</button><button class="${mode === "month" ? "on" : ""}" data-statsmode="month">Måneder</button></div>
    <div class="card chart-card">${svg}
      <div class="bar-legend"><span><i style="background:var(--g-run)"></i>Løb</span><span><i style="background:var(--g-walk)"></i>Gang</span>
      <span class="muted">${mode === "week" ? "Denne uge" : "Denne måned"}: <b>${fmt.target(Math.round((cur.run + cur.walk) * 10) / 10)} km</b> · ${cur.count} ${cur.count === 1 ? "tur" : "ture"}</span></div></div>
    <div class="section-h">Personlige rekorder</div>
    <div class="card">${PR_DISTS.map((D) => recs[D]
      ? `<button class="row pr-row" data-runid="${recs[D].run.id}"><span class="pr-ic">🏆</span><span class="main"><b>${PR_NAME[D]}</b><span class="meta">${fmt.date(recs[D].run.date)}</span></span><span class="pr-time">${fmt.clock(recs[D].sec)}</span><span class="arrow">›</span></button>`
      : `<div class="row pr-row off"><span class="pr-ic">🏆</span><span class="main"><b>${PR_NAME[D]}</b><span class="meta">Ikke løbet endnu</span></span><span class="pr-time">–</span></div>`).join("")}</div>
    <div class="section-h">Højdepunkter</div>
    <div class="highlights">
      <div class="tile"><small>Længste løb</small><b>${longest ? fmt.km(longest.distance, 1) : "–"}</b><span>km</span></div>
      <div class="tile"><small>Flest km på en uge</small><b>${fmt.km(bestWeek, 1)}</b><span>km</span></div>
      <div class="tile"><small>Dage i træk</small><b>${st.cur}</b><span>${st.cur === 1 ? "dag" : "dage"}</span></div>
      <div class="tile"><small>Længste stime</small><b>${st.best}</b><span>${st.best === 1 ? "dag" : "dage"}</span></div>
      <div class="tile"><small>Ture i alt</small><b>${DB.runs.length}</b></div>
      <div class="tile"><small>Stigning i alt</small><b>${Math.round(climb).toLocaleString(DA)}</b><span>m</span></div>
    </div>`];
}
