"use strict";
// Løb – webapp. GPS-løb med km-mål, træningsplaner (5 km og 10 km) og historik.
// Alt gemmes i localStorage på telefonen.

// ---------- Formatering ----------
const DA = "da-DK";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = {
  km: (m, d = 2) => (m / 1000).toLocaleString(DA, { minimumFractionDigits: d, maximumFractionDigits: d }),
  target: (km) => km.toLocaleString(DA, { maximumFractionDigits: 1 }),
  clock(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  },
  pace(spk) {
    if (!spk || !isFinite(spk) || spk >= 1800) return "–:––";
    const s = Math.round(spk);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  },
  short(sec) {
    const m = Math.floor(sec / 60), r = sec % 60;
    if (r === 30) return m === 0 ? "½ min" : `${m}½ min`;
    if (r === 0) return `${m} min`;
    return `${sec} sek`;
  },
  // Stemmebeskeder er på engelsk
  spokenDur(sec) {
    const m = Math.floor(sec / 60), r = sec % 60;
    if (m === 0) return `${sec} seconds`;
    const base = m === 1 ? "1 minute" : `${m} minutes`;
    if (r === 0) return base;
    if (r === 30) return `${m} and a half minutes`;
    return `${base} and ${r} seconds`;
  },
  spokenPace(spk) { const s = Math.round(spk); return `${Math.floor(s / 60)} minutes ${s % 60} seconds per kilometer`; },
  spokenKm(km) { const n = Math.round(km * 10) / 10; return n === 1 ? "1 kilometer" : `${n} kilometers`; },
  date: (t, long) => new Date(t).toLocaleString(DA, long
    ? { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
};

const segTitle = { warmup: "Opvarmning – gå", run: "Løb", walk: "Gå", cooldown: "Nedkøling – gå" };
const segSpoken = (s) => ({
  warmup: `Warm up with a brisk walk for ${fmt.spokenDur(s.sec)}.`,
  run: `Run now for ${fmt.spokenDur(s.sec)}.`,
  walk: `Walk now for ${fmt.spokenDur(s.sec)}.`,
  cooldown: `Great job! Cool down with an easy walk for ${fmt.spokenDur(s.sec)}.`,
}[s.kind]);

/** Kort beskrivelse af hoveddelen, fx "8 × (1 min løb / 1½ min gå)" */
function summary(w) {
  const main = w.segments.filter((s) => s.kind === "run" || s.kind === "walk");
  const short = (s) => `${fmt.short(s.sec)} ${s.kind === "run" ? "løb" : "gå"}`;
  const eq = (a, b) => a.kind === b.kind && a.sec === b.sec;
  for (let size = 2; size < main.length; size++) {
    const reps = Math.ceil(main.length / size);
    if (reps > 1 && main.length >= size * reps - 1 && main.every((s, i) => eq(s, main[i % size])))
      return `${reps} × (${main.slice(0, size).map(short).join(" / ")})`;
  }
  return main.map(short).join(", ");
}

// ---------- Data ----------
const KEY = "loeb.v1";
const DB = Object.assign({ runs: [], completed: [], target: 5, weight: 75, activity: "run", weekGoal: 15 }, JSON.parse(localStorage.getItem(KEY) || "{}"));
const save = () => {
  localStorage.setItem(KEY, JSON.stringify(DB));
  // Gennemførte træninger og km-mål til Løb på Apple Watch (via iPhone-appen)
  if (window.loebNative && loebNative.watchSync) loebNative.watchSync(DB.completed, DB.target);
};
const isDone = (w) => DB.completed.includes(w.id);
function setDone(w, on) {
  DB.completed = DB.completed.filter((id) => id !== w.id);
  if (on) DB.completed.push(w.id);
  save();
}
const nextWorkout = (p) => p.workouts.find((w) => !isDone(w));
const doneCount = (p) => p.workouts.filter(isDone).length;
const paceOf = (r) => (r.distance > 50 ? r.duration / (r.distance / 1000) : null);
// Forbrændte kalorier, anslået: løb ≈ 1 kcal pr. kg pr. km, gang (langsommere end ca. 8:45 min/km) ≈ 0,55
const kcalFor = (meters, seconds, walk = false) => {
  if (meters <= 0) return 0;
  const walking = walk || (seconds > 0 && meters / seconds < 1.9);
  return DB.weight * (meters / 1000) * (walking ? 0.55 : 1);
};
// Gemte ture har deres kalorier; ældre ture regnes ud fra gennemsnitstempoet
const kcalOf = (r) => (r.kcal != null ? r.kcal : Math.round(kcalFor(r.distance, r.duration, r.walk)));

// ---------- Små grafiske dele ----------
function ringSVG(progress, { stroke = 16, grad = "gRun", size = 200 } = {}) {
  const rad = (size - stroke) / 2, c = 2 * Math.PI * rad, p = Math.min(1, Math.max(0, progress));
  return `<svg viewBox="0 0 ${size} ${size}">
    <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${rad}" fill="none" stroke-width="${stroke}"/>
    <circle class="bar" cx="${size / 2}" cy="${size / 2}" r="${rad}" fill="none" stroke="url(#${grad})" stroke-width="${stroke}"
      stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.max(p, 0.002))}"/></svg>`;
}
function segBar(segments, current) {
  const total = segments.reduce((a, s) => a + s.sec, 0);
  return `<div class="segbar">${segments.map((s, i) =>
    `<i class="${s.kind}${current != null && i < current ? " past" : ""}${i === current ? " cur" : ""}" style="flex:${s.sec / total}"></i>`).join("")}</div>`;
}
function routeSVG(route, walk) {
  if (!route || route.length < 2) return `<span style="font-size:22px">${walk ? "🚶" : "🏃"}</span>`;
  const lats = route.map((p) => p[0]), lons = route.map((p) => p[1]);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLon = Math.min(...lons), maxLon = Math.max(...lons);
  const xs = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const w = Math.max((maxLon - minLon) * xs, 1e-9), h = Math.max(maxLat - minLat, 1e-9), s = 40 / Math.max(w, h);
  const ox = (42 - w * s) / 2, oy = (42 - h * s) / 2;
  const pts = route.map((p) => `${(ox + (p[1] - minLon) * xs * s).toFixed(1)},${(oy + (maxLat - p[0]) * s).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 42 42"><polyline points="${pts}" fill="none" stroke="url(#${walk ? "gWalk" : "gRun"})" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
const tile = (label, value, unit = "") => `<div class="tile"><small>${label}</small><b>${value}</b>${unit ? `<span>${unit}</span>` : ""}</div>`;

// ---------- Stemme ----------
// Kører webappen i iPhone-appen, giver den rigtig GPS og stemme i baggrunden
const NATIVE = window.loebNative || null;

const Speaker = {
  voice: null,
  pick() {
    const vs = speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
    const score = (v) => (/premium/i.test(v.name) ? 0 : /enhanced|forbedret/i.test(v.name) ? 1 : 2) * 10 +
      (["en-US", "en-GB", "en-AU", "en-IE"].indexOf(v.lang.replace("_", "-")) + 10) % 10;
    this.voice = vs.sort((a, b) => score(a) - score(b))[0] || null;
  },
  say(text) {
    if (NATIVE) return NATIVE.say(text);
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.lang = this.voice ? this.voice.lang : "en-US";
    speechSynthesis.speak(u);
  },
  // Beskeder under løbet: i iPhone-appen siges de af appen selv (Coach), også med slukket skærm
  cue(text) { if (!NATIVE) this.say(text); },
  // iOS kræver, at stemmen "låses op" af et tryk
  unlock() { if (NATIVE) return; if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance("")); },
};
if ("speechSynthesis" in window) { Speaker.pick(); speechSynthesis.onvoiceschanged = () => Speaker.pick(); }

// ---------- GPS ----------
class Tracker {
  constructor(onUpdate) { this.onUpdate = onUpdate; this.distance = 0; this.route = []; this.track = []; this.timeAt = () => 0; this.last = null; this.paused = true; this.signal = false; this.denied = false; this.watch = null; }
  prepare() {
    if (!navigator.geolocation) { this.denied = true; return; }
    this.watch = navigator.geolocation.watchPosition((p) => this.handle(p), (e) => {
      if (e.code === 1) this.denied = true;
      this.onUpdate();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000, baggrund: true });
  }
  start() { this.distance = 0; this.route = []; this.track = []; this.last = null; this.paused = false; }
  pause() { this.paused = true; this.last = null; }
  resume() { this.paused = false; }
  stop() { if (this.watch != null) navigator.geolocation.clearWatch(this.watch); this.watch = null; }
  handle(p) {
    const { latitude: lat, longitude: lon, accuracy, altitude } = p.coords;
    if (!(accuracy > 0 && accuracy < 35)) return;
    this.denied = false; this.signal = true; this.here = [lat, lon];
    if (!this.paused) {
      if (this.last) {
        const step = haversine(this.last, [lat, lon]), sec = (p.timestamp - this.last.t) / 1000;
        if (sec > 0 && step / sec < 12) this.distance += step; // ignorer GPS-hop
      }
      this.last = Object.assign([lat, lon], { t: p.timestamp });
      this.route.push([+lat.toFixed(6), +lon.toFixed(6)]);
      // Til mellemtider, grafer og rekorder: [sekunder i bevægelse, meter, højde]
      this.track.push([Math.round(this.timeAt(p.timestamp) * 10) / 10, Math.round(this.distance * 10) / 10,
        altitude != null && isFinite(altitude) ? Math.round(altitude * 10) / 10 : null]);
    }
    this.onUpdate(true);
  }
}
function haversine(a, b) {
  const R = 6371000, rad = Math.PI / 180, dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// ---------- Et løb ----------
class Session {
  constructor(mode) {
    this.mode = mode; // {type:"free", km} | {type:"plan", workout}
    this.workout = mode.type === "plan" ? mode.workout : null;
    this.segments = this.workout ? this.workout.segments : [];
    this.target = mode.type === "free" ? mode.km * 1000 : null;
    this.walk = mode.type === "free" && !!mode.walk; // gåtur i stedet for løb
    this.state = "ready";
    this.acc = 0; this.resumedAt = null; this.elapsed = 0; this.seg = 0;
    this.kcal = 0; this.kD = 0; this.kT = 0;
    this.kmSaid = 0; this.halfSaid = false; this.warned = -1; this.reached = false; this.completed = false;
    this.tracker = new Tracker((gps) => RunUI.update(gps));
    // Løbetid (uden pauser) på et givent tidspunkt
    this.tracker.timeAt = (ts) => (this.resumedAt ? this.acc + Math.max(0, ts - this.resumedAt) / 1000 : this.acc);
  }
  get title() { return this.workout ? this.workout.fullTitle : `${fmt.target(this.mode.km)} km ${this.walk ? "gåtur" : "løb"}`; }
  get distance() { return this.tracker.distance; }
  get pace() { return this.distance > 50 ? this.elapsed / (this.distance / 1000) : null; }
  segStart(i) { return this.segments.slice(0, i).reduce((a, s) => a + s.sec, 0); }
  get remaining() { const s = this.segments[this.seg]; return s ? this.segStart(this.seg) + s.sec - this.elapsed : 0; }
  get segProgress() { const s = this.segments[this.seg]; return s ? Math.min(1, (this.elapsed - this.segStart(this.seg)) / s.sec) : 1; }
  get progress() {
    if (this.target) return Math.min(1, this.distance / this.target);
    return this.workout ? Math.min(1, this.elapsed / this.workout.total) : 0;
  }

  start() {
    if (this.state !== "ready") return;
    Speaker.unlock();
    this.startDate = Date.now(); this.resumedAt = Date.now(); this.state = "running";
    this.tracker.start();
    WakeLock.on();
    this.timer = setInterval(() => this.tick(), 500);
    if (NATIVE) NATIVE.coach("start", this.nativeCues());
    if (this.workout) Speaker.say(`${this.workout.plan.spoken} plan, week ${this.workout.week}, workout ${this.workout.day}. ${segSpoken(this.segments[0])}`);
    else if (this.walk) Speaker.say(`Walk started. Your goal is ${fmt.spokenKm(this.mode.km)}. Enjoy your walk!`);
    else Speaker.say(`Run started. Your goal is ${fmt.spokenKm(this.mode.km)}. Have a great run!`);
  }
  pause() {
    if (this.state !== "running") return;
    this.acc += (Date.now() - this.resumedAt) / 1000; this.resumedAt = null; this.elapsed = this.acc;
    this.tracker.pause(); this.state = "paused"; if (NATIVE) NATIVE.coach("pause"); Speaker.say("Paused.");
  }
  resume() {
    if (this.state !== "paused") return;
    this.resumedAt = Date.now(); this.tracker.resume(); this.state = "running"; if (NATIVE) NATIVE.coach("resume"); Speaker.say("Resuming.");
  }
  finish() {
    if (this.resumedAt) this.acc += (Date.now() - this.resumedAt) / 1000;
    this.resumedAt = null; this.elapsed = this.acc; this.state = "finished";
    clearInterval(this.timer); this.tracker.stop(); WakeLock.off();
    if (NATIVE) NATIVE.coach("stop");
    this.burn();
    const thin = thinTrack(this.tracker.route, this.tracker.track);
    const rec = { id: Date.now().toString(36), date: this.startDate || Date.now(), title: this.title,
      distance: Math.round(this.distance), duration: Math.round(this.elapsed), kcal: Math.round(this.kcal),
      route: thin.route, track: thin.track };
    if (this.walk) rec.walk = true;
    else rec.best = bestEfforts(rec.track);
    this.newPRs = [];
    if (rec.duration >= 10) {
      this.newPRs = rec.walk ? [] : newRecords(rec);
      DB.runs.unshift(rec); save();
      if (this.newPRs.length) {
        const [D, sec] = this.newPRs[this.newPRs.length - 1];
        Speaker.say(`New personal record! Your fastest ${PR_SPOKEN[D]}: ${fmt.spokenDur(sec)}.`);
      }
    }
    if (this.workout && this.completed) setDone(this.workout, true);
    return rec;
  }
  cancel() {
    clearInterval(this.timer); this.tracker.stop(); WakeLock.off();
    if (NATIVE) NATIVE.coach("stop", { quiet: true }); else if (window.speechSynthesis) speechSynthesis.cancel();
  }

  // Alle beskeder under løbet, til iPhone-appen (tid i sekunder, distance i meter)
  nativeCues() {
    const time = [], dist = [];
    if (this.workout) {
      const segs = this.segments, total = this.workout.total;
      segs.forEach((s, i) => {
        if (i > 0) time.push({ at: this.segStart(i), text: segSpoken(s) });
        const next = segs[i + 1];
        if (next && next.kind !== "cooldown" && s.sec > 15)
          time.push({ at: this.segStart(i + 1) - 10, text: next.kind === "run" ? "Get ready to run in 10 seconds." : "Get ready to walk in 10 seconds." });
      });
      time.push({ at: total / 2, text: "You're halfway through the workout. Keep it up!" });
      time.push({ at: total, text: "Workout complete. Well done!" });
    } else {
      const t = this.target;
      for (let k = 1; k * 1000 <= Math.max(t, 1000) * 3 && k <= 200; k++) dist.push({ at: k * 1000, text: `${fmt.spokenKm(k)}. Pace {pace}.` });
      dist.push({ at: t / 2, text: `You're halfway there! ${fmt.spokenKm(t / 2000)} to go.` });
      dist.push({ at: t + 0.01, text: `Congratulations! You reached your goal of ${fmt.spokenKm(t / 1000)} in {time}.` });
    }
    return { time, dist };
  }

  tick() {
    if (this.state !== "running") return;
    this.elapsed = this.acc + (Date.now() - this.resumedAt) / 1000;
    if (this.elapsed - this.kT >= 5) this.burn();
    this.checkKm(); this.checkSegments();
    RunUI.update();
  }
  // Lægger kalorier til for strækningen siden sidst (tempoet afgør, om det er løb eller gang)
  burn() {
    const dd = this.distance - this.kD, dt = this.elapsed - this.kT;
    if (dd > 0) this.kcal += kcalFor(dd, dt, this.walk);
    this.kD = this.distance; this.kT = this.elapsed;
  }
  checkKm() {
    const km = Math.floor(this.distance / 1000);
    if (km > this.kmSaid) {
      this.kmSaid = km;
      if (!this.workout) Speaker.cue(`${fmt.spokenKm(km)}.${this.pace ? ` Pace ${fmt.spokenPace(this.pace)}.` : ""}`);
    }
    if (this.target && !this.halfSaid && this.distance >= this.target / 2 && this.distance < this.target) {
      this.halfSaid = true;
      Speaker.cue(`You're halfway there! ${fmt.spokenKm((this.target - this.distance) / 1000)} to go.`);
    }
    if (this.target && !this.reached && this.distance >= this.target) {
      this.reached = true;
      Speaker.cue(`Congratulations! You reached your goal of ${fmt.spokenKm(this.target / 1000)} in ${fmt.spokenDur(Math.round(this.elapsed))}.`);
    }
  }
  checkSegments() {
    if (!this.workout || this.completed) return;
    if (!this.halfSaid && this.elapsed >= this.workout.total / 2) {
      this.halfSaid = true; Speaker.cue("You're halfway through the workout. Keep it up!");
    }
    const next = this.segments[this.seg + 1];
    if (this.remaining <= 10 && this.remaining > 2 && this.warned !== this.seg && next) {
      this.warned = this.seg;
      if (next.kind !== "cooldown") Speaker.cue(next.kind === "run" ? "Get ready to run in 10 seconds." : "Get ready to walk in 10 seconds.");
    }
    let i = 0;
    while (i < this.segments.length && this.elapsed >= this.segStart(i + 1)) i++;
    if (i === this.seg) return;
    this.seg = i;
    if (i >= this.segments.length) {
      this.completed = true;
      this.acc = this.workout.total; this.resumedAt = null;
      Speaker.cue("Workout complete. Well done!");
      this.finish(); RunUI.render();
    } else {
      Speaker.cue(segSpoken(this.segments[i]));
      RunUI.render();
    }
  }
}

// Holder skærmen tændt under løbet (GPS i en webapp virker kun, mens skærmen er tændt)
const WakeLock = {
  lock: null, wanted: false,
  async on() { this.wanted = true; try { if ("wakeLock" in navigator) this.lock = await navigator.wakeLock.request("screen"); } catch { /* ikke understøttet */ } },
  off() { this.wanted = false; if (this.lock) this.lock.release().catch(() => {}); this.lock = null; },
};
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && WakeLock.wanted) WakeLock.on();
  if (RunUI.s) RunUI.s.tick();
});

// ---------- Løbeskærm ----------
const RunUI = {
  s: null, map: null, line: null, dot: null, follow: true,
  open(session) {
    this.s = session; this.follow = true;
    $("run").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    if (!this.map) {
      this.map = L.map("runMap", { zoomControl: false, attributionControl: true }).setView([55.68, 12.57], 15);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(this.map);
      this.map.on("dragstart", () => (this.follow = false));
    }
    if (this.line) this.line.remove();
    if (this.dot) this.dot.remove();
    this.line = L.polyline([], { color: session.walk ? "#1fa3e0" : "#ff4f55", weight: 6, lineCap: "round", lineJoin: "round" }).addTo(this.map);
    this.dot = null;
    setTimeout(() => this.map.invalidateSize(), 50);
    session.tracker.prepare();
    this.render();
  },
  close() {
    $("run").classList.add("hidden"); document.body.style.overflow = "";
    this.s = null; App.render();
  },
  // Tegner det hele (ved skift af tilstand eller interval)
  render() {
    const s = this.s; if (!s) return;
    $("runClose").classList.toggle("hidden", s.state !== "ready");
    $("runSeg").innerHTML = s.workout && s.state !== "finished" ? segBar(s.segments, s.seg) : "";
    const c = $("runControls");
    if (s.state === "ready") c.innerHTML = `<button class="btn-primary${s.workout && s.workout.planID === "10k" ? " ten" : s.walk ? " walk" : ""}" data-run="start"${s.tracker.denied ? " disabled" : ""}>▶ ${s.tracker.signal ? "Start" : "Start uden GPS-signal"}</button>`;
    else if (s.state === "running") c.innerHTML = `<button class="round" data-run="pause"><i>❚❚</i>Pause</button><button class="round stop" data-run="stop"><i>■</i>Stop</button>`;
    else if (s.state === "paused") c.innerHTML = `<button class="round go" data-run="resume"><i>▶</i>Fortsæt</button><button class="round stop" data-run="stop"><i>■</i>Stop</button>`;
    else c.innerHTML = `<button class="btn-primary goal" data-run="done">Færdig</button>`;
    this.update();
  },
  // Opdaterer tal og kort (hvert halve sekund og ved ny GPS-position)
  update(gps) {
    const s = this.s; if (!s) return;
    const b = $("gpsBadge");
    if (s.tracker.denied) { b.className = "gps-badge bad"; b.textContent = "Slå placering til for Safari i Indstillinger"; }
    else if (!s.tracker.signal && s.state !== "finished") { b.className = "gps-badge"; b.textContent = "Søger GPS…"; }
    else b.className = "gps-badge hidden";
    if (s.state === "ready" && gps) {
      const btn = document.querySelector('[data-run="start"]');
      if (btn) btn.innerHTML = `▶ ${s.tracker.signal ? "Start" : "Start uden GPS-signal"}`;
      if (btn) btn.disabled = s.tracker.denied;
    }

    let main;
    if (s.state === "finished") {
      main = `<div class="finished"><div class="ic">${s.newPRs && s.newPRs.length ? "🏆" : "✅"}</div><b>${s.completed ? "Træning gennemført!" : s.reached ? "Mål nået!" : "Flot løb!"}</b>${(s.newPRs || []).map(([D, sec]) => `<div class="pr-new">Ny rekord: ${PR_NAME[D]} på ${fmt.clock(sec)}</div>`).join("")}Løbet er gemt i Historik</div>`;
    } else if (s.workout) {
      const seg = s.segments[s.seg] || s.segments[0], run = seg.kind === "run", next = s.segments[s.seg + 1];
      const runs = s.segments.filter((x) => x.kind === "run").length;
      const num = s.segments.slice(0, s.seg + 1).filter((x) => x.kind === "run").length;
      main = `<div class="interval${run ? " run" : ""}">
        <div class="hd"><span class="kind">${run ? "🏃 LØB" : "🚶 GÅ"}</span>${runs > 1 && run ? `<span class="badge">${num} af ${runs}</span>` : ""}</div>
        <div class="count">${fmt.clock(Math.ceil(s.state === "ready" ? seg.sec : s.remaining))}</div>
        <div class="prog"><i style="width:${(s.state === "ready" ? 0 : s.segProgress) * 100}%"></i></div>
        <div class="ft"><span>${segTitle[seg.kind]}</span>${next ? `<span>Næste: ${next.kind === "run" ? "løb" : "gå"} ${fmt.short(next.sec)}</span>` : ""}</div></div>`;
    } else {
      main = `<div class="ring">${ringSVG(s.progress, { stroke: 18, grad: s.reached ? "gGoal" : s.walk ? "gWalk" : "gRun", size: 210 })}
        <div class="center"><div class="big-km">${fmt.km(s.distance)}</div>
        <div class="${s.reached ? "" : "muted"}" style="font-weight:600;font-size:15px;${s.reached ? "color:var(--goal)" : ""}">${s.reached ? "Mål nået! 🎉" : `af ${fmt.target(s.mode.km)} km`}</div></div></div>`;
    }
    $("runMain").innerHTML = main;
    const four = s.workout || s.state === "finished";
    $("runStats").classList.toggle("four", !!four);
    $("runStats").innerHTML = (four ? tile("Distance", fmt.km(s.distance), "km") : "") +
      tile("Tid", fmt.clock(s.elapsed)) + tile("Tempo", fmt.pace(s.pace), "/km") + tile("Kalorier", Math.round(s.kcal), "kcal");

    if (gps && s.tracker.here) {
      const here = s.tracker.here;
      if (!this.dot) this.dot = L.circleMarker(here, { radius: 8, color: "#fff", weight: 3, fillColor: "#ff6a3d", fillOpacity: 1 }).addTo(this.map);
      else this.dot.setLatLng(here);
      this.line.setLatLngs(s.tracker.route);
      if (this.follow) this.map.setView(here, Math.max(this.map.getZoom(), 15), { animate: true });
    }
  },
};
$("run").addEventListener("click", (e) => {
  const a = e.target.closest("[data-run]"); if (!a || !RunUI.s) return;
  const s = RunUI.s, act = a.dataset.run;
  if (act === "start") s.start();
  if (act === "pause") s.pause();
  if (act === "resume") s.resume();
  if (act === "stop") $("stopSheet").classList.remove("hidden");
  if (act === "done") RunUI.close();
  RunUI.render();
});
$("runClose").addEventListener("click", () => { RunUI.s.cancel(); RunUI.close(); });
$("stopSheet").addEventListener("click", (e) => {
  const b = e.target.closest("[data-stop]");
  if (!b && e.target !== $("stopSheet")) return;
  $("stopSheet").classList.add("hidden");
  const act = b ? b.dataset.stop : "cancel";
  if (act === "save") { RunUI.s.finish(); RunUI.render(); }
  if (act === "discard") { RunUI.s.cancel(); RunUI.close(); }
});

// ---------- Faner og sider ----------
const App = {
  tab: "loeb", page: null, open: new Set(),
  go(tab) { this.tab = tab; this.page = null; this.render(); window.scrollTo(0, 0); },
  push(page) { this.page = page; this.render(); window.scrollTo(0, 0); },
  back() { this.page = null; this.render(); },
  render() {
    document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.tab === this.tab));
    $("backBtn").classList.toggle("hidden", !this.page);
    const v = $("view");
    if (this.page) { const [title, html, after] = this.page(); $("title").textContent = title; v.innerHTML = html; after && after(); return; }
    const [title, html] = { loeb: viewRun, planer: viewPlans, historik: viewHistory, statistik: viewStats }[this.tab]();
    $("title").textContent = title; v.innerHTML = html;
  },
};
document.querySelector(".tabbar").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) App.go(b.dataset.tab); });
$("backBtn").addEventListener("click", () => App.back());

// Løb-fanen
function viewRun() {
  const weekStart = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); })();
  const week = DB.runs.filter((r) => r.date >= weekStart);
  const walk = DB.activity === "walk";
  // Typisk tempo ud fra tidligere ture af samme slags (løb eller gåture)
  const paces = DB.runs.filter((r) => !!r.walk === walk).map(paceOf).filter((p) => p > 150 && p < 1500);
  const typical = paces.length ? paces.reduce((a, b) => a + b, 0) / paces.length : walk ? 630 : 390;
  const quick = [1, 3, 5, 10, 21.1];
  return ["Løb", `
    <div class="pills">
      <div class="pill"><span class="ic">🔥</span><div><b>${fmt.km(week.reduce((a, r) => a + r.distance, 0), 1)}</b><small>af ${fmt.target(DB.weekGoal)} km denne uge</small></div></div>
      <div class="pill"><span class="ic">🏃</span><div><b>${week.length}</b><small>${week.length === 1 ? "tur" : "ture"} denne uge</small></div></div>
    </div>
    <div class="dial-title">Hvor langt vil du ${walk ? "gå" : "løbe"}?</div>
    <div class="seg"><button class="${walk ? "" : "on"}" data-activity="run">🏃 Løb</button><button class="walk${walk ? " on" : ""}" data-activity="walk">🚶 Gå</button></div>
    <div class="dial">
      <button class="step${walk ? " walk" : ""}" data-act="minus" aria-label="Mindre">−</button>
      <div class="ring">${ringSVG(DB.target / 21.1, { grad: walk ? "gWalk" : "gRun" })}<div class="center"><div class="big-km">${fmt.target(DB.target)}</div><div class="muted" style="font-weight:600;font-size:15px">kilometer</div></div></div>
      <button class="step${walk ? " walk" : ""}" data-act="plus" aria-label="Mere">+</button>
    </div>
    <div class="chips">${quick.map((k) => `<button class="chip${walk ? " walk" : ""}${DB.target === k ? " on" : ""}" data-km="${k}">${fmt.target(k)}</button>`).join("")}</div>
    <div class="estimate">⏱ Ca. <b>${Math.round((DB.target * typical) / 60)} min</b> ved ${fmt.pace(typical)} min/km · 🔥 ca. <b>${Math.round(kcalFor(DB.target * 1000, DB.target * typical))} kcal</b></div>
    <label class="weight"><span>Din vægt <small>(til kalorier)</small></span>
      <input id="weightInput" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="${DB.weight.toLocaleString(DA)}" aria-label="Din vægt i kg"><b>kg</b></label>
    <div style="height:90px"></div>
    <div class="sticky-cta"><button class="btn-primary${walk ? " walk" : ""}" data-act="startFree">▶ Start ${walk ? "gåtur" : "løb"}</button></div>`];
}

// Planer-fanen
function planIcon(p) { return p.id === "10k" ? "ten" : ""; }
function viewPlans() {
  return ["Træningsplaner", PLANS.map((p) => {
    const open = App.open.has(p.id), done = doneCount(p), total = p.workouts.length, next = nextWorkout(p);
    let body = "";
    if (open) {
      body = `<div class="plan-body">
        <p class="desc">${p.description}</p>
        ${next ? `<button class="card next-card ${planIcon(p)}" data-workout="${next.id}"><span class="play">▶</span>
          <span style="flex:1;min-width:0"><span class="label" style="color:${p.id === "10k" ? "var(--ten)" : "var(--run)"}">Næste træning</span><br>
          <b class="r" style="font-size:17px">${next.title}</b><br><small class="muted">${Math.round(next.total / 60)} min · ${summary(next)}</small></span><span class="arrow">›</span></button>`
          : `<div class="card next-card" style="color:var(--goal);font-weight:700">🏆 Hele planen er gennemført!</div>`}
        ${Array.from({ length: p.weekCount }, (_, i) => i + 1).map((wk) => {
          const ws = p.workouts.filter((w) => w.week === wk), d = ws.filter(isDone).length;
          return `<div><div class="week-h"><span>Uge ${wk}</span>${d === ws.length ? `<span style="color:var(--goal)">✓ Klaret</span>` : `<span class="muted">${d}/${ws.length}</span>`}</div>
            <div class="card ${planIcon(p)}">${ws.map((w) => `<button class="row" data-workout="${w.id}">
              <span class="dot ${isDone(w) ? "done" : next === w ? "next" : ""}">${isDone(w) ? "✓" : w.day}</span>
              <span class="main"><span class="top"><b>Træning ${w.day}</b><span class="muted">${Math.round(w.total / 60)} min</span></span>
              <span class="sum">${summary(w)}</span>${segBar(w.segments)}</span><span class="arrow">›</span></button>`).join("")}</div></div>`;
        }).join("")}
      </div>`;
    }
    return `<div class="plan ${open ? "open" : ""}">
      <button class="hero ${planIcon(p)} plan-head" data-plan="${p.id}" aria-expanded="${open}">
        <span class="ring mini-ring">${ringSVG(done / total, { stroke: 8, grad: "gWhite", size: 64 })}<span class="center"><b>${done}</b><small>af ${total}</small></span></span>
        <span><span class="name">${p.name}</span><br><span class="sub">${p.subtitle}</span></span>
        <span class="chev"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 9l6 6 6-6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      </button>${body}</div>`;
  }).join("")];
}

function findWorkout(id) { for (const p of PLANS) { const w = p.workouts.find((x) => x.id === id); if (w) return w; } }

function pageWorkout(w) {
  const runs = w.segments.filter((s) => s.kind === "run").length, ten = w.planID === "10k";
  return () => [w.fullTitle, `<div class="stack">
    <div class="hero ${ten ? "ten" : ""} detail-hero">
      <div><b>${Math.round(w.total / 60)}</b><small>min i alt</small></div>
      <div><b>${fmt.short(w.runSec).replace(" min", "")}</b><small>min løb</small></div>
      <div><b>${runs}</b><small>${runs === 1 ? "løbetur" : "intervaller"}</small></div>
    </div>
    <div><div class="label muted" style="margin-bottom:10px">Forløb</div>${segBar(w.segments).replace('class="segbar"', 'class="segbar" style="height:12px"')}
      <div class="legend"><span><i style="background:var(--g-run)"></i>Løb</span><span><i style="background:color-mix(in srgb,var(--walk) 60%,transparent)"></i>Gå</span><span><i style="background:color-mix(in srgb,var(--walk) 30%,transparent)"></i>Opvarmning/nedkøling</span></div></div>
    <div class="card" style="padding:6px 0">${w.segments.map((s) => `<div class="seg-row"><span class="seg-ic ${s.kind === "run" ? "run" : ""}">${s.kind === "run" ? "🏃" : "🚶"}</span>
      <span class="t" style="${s.kind === "run" ? "font-weight:600" : ""}">${segTitle[s.kind]}</span><span class="r muted">${fmt.short(s.sec)}</span></div>`).join("")}</div>
    <div class="card toggle-row"><span><b>Gennemført</b><br><small class="muted">Markeres automatisk, når du gennemfører træningen i appen.</small></span>
      <button class="switch ${isDone(w) ? "on" : ""}" data-toggle="${w.id}" aria-label="Gennemført"></button></div>
    <div style="height:90px"></div>
    <div class="sticky-cta"><button class="btn-primary ${ten ? "ten" : ""}" data-start-workout="${w.id}">▶ Start træning</button></div>
  </div>`];
}

// Historik-fanen
function viewHistory() {
  if (!DB.runs.length) return ["Historik", `<div class="empty"><div class="ic">🏃</div><h3>Ingen ture endnu</h3>Dine løbe- og gåture gemmes her, når du har været ude.</div>`];
  // Filter: alle ture, kun løb eller kun gåture
  const f = App.histFilter || "all";
  const list = DB.runs.filter((r) => f === "all" || (f === "walk") === !!r.walk);
  const dist = list.reduce((a, r) => a + r.distance, 0), dur = list.reduce((a, r) => a + r.duration, 0);
  const best = Math.min(...list.filter((r) => r.distance >= 500 && (f === "walk" || !r.walk)).map(paceOf).filter(Boolean));
  const walkF = f === "walk";
  return ["Historik", `
    <div class="seg"><button class="${f === "all" ? "on" : ""}" data-hist="all">Alle</button><button class="${f === "run" ? "on" : ""}" data-hist="run">🏃 Løb</button><button class="walk${walkF ? " on" : ""}" data-hist="walk">🚶 Gå</button></div>
    <div class="hero totals${walkF ? " walk" : ""}"><div class="label" style="opacity:.85">I alt</div>
      <div><span class="big">${fmt.km(dist, 1)}</span> <span class="r" style="font-size:20px;opacity:.9">km</span></div>
      <div class="grid"><div><b>${list.length}</b><small>${list.length === 1 ? "tur" : "ture"}</small></div><div><b>${fmt.clock(dur)}</b><small>tid</small></div><div><b>${list.reduce((a, r) => a + kcalOf(r), 0).toLocaleString(DA)}</b><small>kcal</small></div><div><b>${fmt.pace(isFinite(best) ? best : null)}</b><small>bedste tempo</small></div></div></div>
    <div class="section-h">${f === "walk" ? "Gåture" : f === "run" ? "Løbeture" : "Alle ture"}</div>
    ${list.length ? `<div class="card">${list.map((r) => `<button class="row run-row" data-runid="${r.id}">
      <span class="thumb">${routeSVG(r.route, r.walk)}</span>
      <span class="main"><b>${r.walk ? "🚶 " : ""}${esc(r.title)}</b><span class="meta">${r.watch ? "⌚ " : ""}${fmt.date(r.date)}</span>
      <span class="nums"><span><b>${fmt.km(r.distance)}</b> km</span><span>${fmt.clock(r.duration)}</span><span>${fmt.pace(paceOf(r))} /km</span><span>${kcalOf(r)} kcal</span></span></span>
      <span class="arrow">›</span></button>`).join("")}</div>`
    : `<div class="empty" style="padding-top:30px"><div class="ic">${walkF ? "🚶" : "🏃"}</div>Ingen ${walkF ? "gåture" : "løbeture"} endnu.</div>`}`];
}

// En turs side (pageRun) og Statistik-fanen ligger i stats.js

// Alle tryk i hovedvisningen
$("view").addEventListener("click", (e) => {
  const t = e.target.closest("button"); if (!t) return;
  const d = t.dataset;
  if (d.act === "minus") { DB.target = Math.max(0.5, DB.target - 0.5); save(); App.render(); }
  if (d.act === "plus") { DB.target = Math.min(100, DB.target + 0.5); save(); App.render(); }
  if (d.km) { DB.target = +d.km; save(); App.render(); }
  if (d.hist) { App.histFilter = d.hist; App.render(); }
  if (d.statsmode) { App.statsMode = d.statsmode; App.render(); }
  if (d.activity) { DB.activity = d.activity; save(); App.render(); }
  if (d.act === "startFree") RunUI.open(new Session({ type: "free", km: DB.target, walk: DB.activity === "walk" }));
  if (d.plan) { App.open.has(d.plan) ? App.open.delete(d.plan) : App.open.add(d.plan); App.render(); }
  if (d.workout) App.push(pageWorkout(findWorkout(d.workout)));
  if (d.toggle) { const w = findWorkout(d.toggle); setDone(w, !isDone(w)); t.classList.toggle("on", isDone(w)); }
  if (d.startWorkout) RunUI.open(new Session({ type: "plan", workout: findWorkout(d.startWorkout) }));
  if (d.runid) App.push(pageRun(DB.runs.find((r) => r.id === d.runid)));
  if (d.delete && confirm("Slet denne løbetur?")) { DB.runs = DB.runs.filter((r) => r.id !== d.delete); save(); App.back(); }
});

// Vægt: skrives i feltet og gemmes, når man trykker færdig eller forlader feltet
$("view").addEventListener("change", (e) => {
  const v = parseFloat(e.target.value.replace(",", "."));
  if (e.target.id === "weightInput") { if (v >= 25 && v <= 250) { DB.weight = Math.round(v * 10) / 10; save(); } }
  else if (e.target.id === "goalInput") { if (v >= 1 && v <= 500) { DB.weekGoal = Math.round(v * 10) / 10; save(); } }
  else return;
  App.render();
});
$("view").addEventListener("keydown", (e) => { if (e.target.tagName === "INPUT" && e.key === "Enter") e.target.blur(); });

App.render();

// Løbeture fra Apple Watch: lægges i historikken, og gennemførte træninger markeres
window.__loebWatchRuns = (runs) => {
  const ids = [];
  for (const r of runs) {
    ids.push(r.id);
    if (!DB.runs.some((x) => x.id === r.id)) {
      const run = { id: r.id, date: r.date, title: r.title, distance: Math.round(r.distance), duration: Math.round(r.duration), kcal: r.kcal != null ? Math.round(r.kcal) : undefined, walk: r.walk || undefined, route: r.route || [], watch: true };
      if (r.track && r.track.length === run.route.length) {
        const thin = thinTrack(run.route, r.track);
        run.route = thin.route; run.track = thin.track;
        if (!run.walk) run.best = bestEfforts(run.track);
      }
      DB.runs.push(run);
    }
    if (r.completed && r.workoutID && !DB.completed.includes(r.workoutID)) DB.completed.push(r.workoutID);
  }
  DB.runs.sort((a, b) => b.date - a.date);
  save();
  if (!RunUI.s) App.render();
  loebNative.watchAck(ids);
};
if (window.loebNative && loebNative.watchSync) loebNative.watchSync(DB.completed, DB.target);

// Service worker: virker offline og kan lægges på hjemmeskærmen
if ("serviceWorker" in navigator && location.hostname !== "localhost") navigator.serviceWorker.register("sw.js").catch(() => {});
