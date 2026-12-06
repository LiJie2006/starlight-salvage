/* ============================================================================
   STARLIGHT SALVAGE — an original space exploration game.
   Single-file game logic. No network requests, no external assets, no libs.
   Plays offline in any desktop browser: open index.html and fly.
   ----------------------------------------------------------------------------
   You pilot the salvage ship SS Wayfinder through the Veridia Reach:
   survey 3 planets, mine 40 Helion-3 in the Shattered Belt, recover
   2 Ancient Relics, then bring the cargo home to Solara Gate.
   ============================================================================ */
"use strict";

/* ---------------- utilities ---------------- */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const fmtTime = (s) => {
  s = Math.max(0, Math.floor(s));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
};

/* ---------------- world definition (fixed layout, deterministic) ---------------- */
const WORLD = { w: 2400, h: 1600 };
const STAR = { x: 1200, y: 800, r: 70, flare: 240 }; // Veridia Prime
const STATION = { x: 1200, y: 1330, r: 46 };        // Solara Gate (home)

const SITES = [
  { id: "tarn",   num: 1, kind: "planet", name: "Tarn-Vel",   sub: "Desert world",        x: 430,  y: 380,  r: 54, color: "#d98a4b", color2: "#8a5a2e", surveyed: false },
  { id: "lush",   num: 2, kind: "planet", name: "Lushara",    sub: "Ocean world",         x: 1970, y: 330,  r: 62, color: "#3fa7d6", color2: "#1d5f8a", surveyed: false },
  { id: "kryos",  num: 3, kind: "planet", name: "Kryos-9",    sub: "Frozen world",        x: 1930, y: 1260, r: 48, color: "#bfe6f2", color2: "#6fa8c4", surveyed: false },
  { id: "belt",   num: 4, kind: "belt",   name: "Shattered Belt", sub: "Helion-3 asteroid field", x: 620, y: 1150, r: 150, surveyed: false },
  { id: "ark",    num: 5, kind: "relic",  name: "Derelict Ark “Meridian”", sub: "Ancient wreck", x: 1150, y: 250, r: 40, color: "#9aa7bd", surveyed: false },
  { id: "anomaly",num: 6, kind: "relic",  name: "The Whisper Anomaly", sub: "Unstable rift",  x: 1780, y: 800,  r: 44, color: "#b678f0", surveyed: false },
];
const HELION_GOAL = 40, RELIC_GOAL = 2, PLANET_GOAL = 3;

/* Asteroid rocks inside the belt (fixed seed -> same every run). */
const rng = mulberry32(20261204);
const ROCKS = [];
for (let i = 0; i < 16; i++) {
  const a = rng() * Math.PI * 2, d = rng() * 130;
  ROCKS.push({
    x: SITES[3].x + Math.cos(a) * d, y: SITES[3].y + Math.sin(a) * d,
    r: 12 + rng() * 14, ore: 5, alive: true, respawn: 0,
    rot: rng() * Math.PI * 2, spin: (rng() - 0.5) * 0.4,
    vx: (rng() - 0.5) * 6, vy: (rng() - 0.5) * 6,
  });
}
/* Background stars (3 parallax layers, fixed seed). */
const STARFIELD = [[], [], []];
for (let L = 0; L < 3; L++) {
  const n = [170, 110, 60][L];
  for (let i = 0; i < n; i++) {
    STARFIELD[L].push({ x: rng() * WORLD.w, y: rng() * WORLD.h, r: 0.6 + rng() * (L + 1) * 0.55, tw: rng() * Math.PI * 2, c: FX.starColor(rng()) });
  }
}
/* Fuel cells drifting in the belt. */
const CELLS = [
  { x: 520, y: 1060, taken: false }, { x: 720, y: 1240, taken: false },
  { x: 700, y: 1050, taken: false }, { x: 540, y: 1230, taken: false },
];

/* ---------------- state ---------------- */
const S = {
  mode: "menu",            // menu | playing | paused | won | lost
  ship: { x: STATION.x, y: STATION.y - 110, vx: 0, vy: 0, angle: -Math.PI / 2, thrusting: false },
  fuel: 100, hull: 100, credits: 0,
  helion: 0, relics: 0, planets: 0,
  time: 0, scanCooldown: 0, mineCooldown: 0, invuln: 0,
  autopilot: null,         // {x, y, label} | null
  survey: null,            // {site, t, dur} while channeling
  keys: {}, muted: false,
  log: [],                 // {t, text, cls}
  toastTimer: 0, scanBeacon: null,
  flareWarned: false, fuelWarned: false,
  cam: { x: 0, y: 0 },
  showHints: true, bannerTimer: 0, mineBeam: null, surveyRingT: 0, tutStep: -1,
};

/* ---------------- DOM ---------------- */
const $ = (id) => document.getElementById(id);
const canvas = $("space"), ctx = canvas.getContext("2d");
const minimap = $("minimap"), mctx = minimap.getContext("2d");
let VW = 1280, VH = 720, DPR = 1;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  VW = window.innerWidth; VH = window.innerHeight;
  canvas.width = Math.floor(VW * DPR); canvas.height = Math.floor(VH * DPR);
  canvas.style.width = VW + "px"; canvas.style.height = VH + "px";
}
window.addEventListener("resize", resize); resize();

/* ---------------- audio (synthesised, no files) ---------------- */
let AC = null;
function audio() {
  if (S.muted) return null;
  try {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === "suspended") AC.resume();
    return AC;
  } catch (e) { return null; }
}
function beep(freq, dur, type, vol, when) {
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || "sine"; o.frequency.value = freq;
  g.gain.setValueAtTime(vol || 0.08, ac.currentTime + (when || 0));
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + (when || 0) + dur);
  o.connect(g); g.connect(ac.destination);
  o.start(ac.currentTime + (when || 0)); o.stop(ac.currentTime + (when || 0) + dur + 0.02);
}
const sfx = {
  click:  () => beep(660, 0.07, "square", 0.04),
  pickup: () => { beep(880, 0.09, "sine", 0.07); beep(1320, 0.12, "sine", 0.06, 0.07); },
  survey: () => { beep(523, 0.12, "sine", 0.08); beep(659, 0.12, "sine", 0.08, 0.1); beep(784, 0.2, "sine", 0.08, 0.2); },
  mine:   () => beep(180, 0.12, "triangle", 0.1),
  hurt:   () => beep(140, 0.25, "sawtooth", 0.1),
  scan:   () => { beep(440, 0.3, "sine", 0.05); beep(880, 0.3, "sine", 0.04, 0.15); },
  dock:   () => beep(392, 0.15, "sine", 0.06),
  win:    () => [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.25, "sine", 0.09, i * 0.16)),
  lose:   () => [400, 300, 200].forEach((f, i) => beep(f, 0.3, "sawtooth", 0.07, i * 0.2)),
};

/* ---------------- log / toast / HUD ---------------- */
function log(text, cls) {
  S.log.unshift({ t: fmtTime(S.time), text, cls: cls || "" });
  const ul = $("discovery-log");
  const li = document.createElement("li");
  if (cls) li.className = cls;
  const ts = document.createElement("span"); ts.className = "t"; ts.textContent = "[" + fmtTime(S.time) + "]";
  li.appendChild(ts); li.appendChild(document.createTextNode(text));
  ul.prepend(li);
  while (ul.children.length > 40) ul.removeChild(ul.lastChild);
}
function toast(text, ms) {
  const el = $("toast"); el.textContent = text; el.classList.remove("hidden");
  S.toastTimer = (ms || 2600) / 1000;
}
function setBar(el, numEl, v) {
  el.style.width = clamp(v, 0, 100) + "%";
  el.classList.toggle("low", v < 25);
  numEl.textContent = String(Math.round(v));
}
function updateHUD() {
  setBar($("fuel-bar"), $("fuel-num"), S.fuel);
  setBar($("hull-bar"), $("hull-num"), S.hull);
  $("credits-num").textContent = S.credits.toLocaleString("en-US");
  $("cargo-num").textContent = "H3 " + S.helion + "/" + HELION_GOAL + " · Relics " + S.relics + "/" + RELIC_GOAL;
  $("time-num").textContent = fmtTime(S.time);
  const scanEl = $("scan-num");
  if (S.scanCooldown > 0) { scanEl.textContent = Math.ceil(S.scanCooldown) + "s"; scanEl.className = "hud-num scan-wait"; }
  else { scanEl.textContent = "READY"; scanEl.className = "hud-num scan-ready"; }
  const setObj = (id, done, count, frac) => {
    const li = $(id);
    li.classList.toggle("done", done);
    li.querySelector(".box").textContent = done ? "☑" : "☐";
    if (count !== undefined) li.querySelector(".obj-count").textContent = count;
    const bar = $(id + "-bar");
    if (bar) bar.style.width = Math.round(clamp(frac || 0, 0, 1) * 100) + "%";
  };
  setObj("obj-planets", S.planets >= PLANET_GOAL, S.planets + "/" + PLANET_GOAL, S.planets / PLANET_GOAL);
  setObj("obj-helion", S.helion >= HELION_GOAL, S.helion + "/" + HELION_GOAL, S.helion / HELION_GOAL);
  setObj("obj-relics", S.relics >= RELIC_GOAL, S.relics + "/" + RELIC_GOAL, S.relics / RELIC_GOAL);
  const home = objectivesDone();
  setObj("obj-return", home && S.mode === "won", undefined, home ? 1 : 0);
  // NEXT marker + one-line guidance: the single most useful next action.
  const nextId = S.planets < PLANET_GOAL ? "obj-planets"
    : S.helion < HELION_GOAL ? "obj-helion"
    : S.relics < RELIC_GOAL ? "obj-relics" : "obj-return";
  for (const id of ["obj-planets", "obj-helion", "obj-relics", "obj-return"])
    $(id).classList.toggle("next", id === nextId && S.mode === "playing");
  $("next-hint").innerHTML = home
    ? "NEXT: press <b>0</b> to fly home to Solara Gate and deliver the cargo."
    : nextId === "obj-planets" ? "NEXT: press <b>1</b>–<b>3</b> to fly to a planet, then <b>E</b> to survey it."
    : nextId === "obj-helion" ? "NEXT: press <b>4</b> for the Shattered Belt, fly beside a rock, press <b>E</b> to mine."
    : "NEXT: press <b>5</b> or <b>6</b> to reach a relic site, then <b>E</b> to recover it.";
  updateTutorial();
}

/* Tutorial coach: six steps, always showing the first one not yet done,
   so a first-time captain never has to guess what to do next. */
const TUT_STEPS = [
  { head: "STEP 1/6 · FIRST FLIGHT", keys: "WASD · 1–6 · CLICK",
    text: "Thrust with <b>WASD</b>, or press <b>1</b> to autopilot to Tarn-Vel. Watch the engine trail — drift is real out here.",
    done: () => dist(S.ship.x, S.ship.y, STATION.x, STATION.y - 110) > 120 || S.planets > 0 },
  { head: "STEP 2/6 · SURVEY A WORLD", keys: "E",
    text: "Fly inside a planet's dashed ring and press <b>E</b>. Hold position while the survey rings close — moving off breaks the scan.",
    done: () => S.planets >= 1 },
  { head: "STEP 3/6 · SCAN THE REACH", keys: "SPACE",
    text: "Press <b>Space</b> for a long-range scan. It pings the nearest uncharted site — the gold ring is your next destination.",
    done: () => S.planets >= 2 || S.helion > 0 },
  { head: "STEP 4/6 · MINE HELION-3", keys: "4 · E",
    text: "Press <b>4</b> for the Shattered Belt. Park beside a glowing rock and press <b>E</b> — mind the drifting rocks, they bite.",
    done: () => S.helion >= 10 },
  { head: "STEP 5/6 · RECOVER A RELIC", keys: "5 · 6 · E",
    text: "Press <b>5</b> for the Derelict Ark or <b>6</b> for the Whisper Anomaly, then <b>E</b> to recover its Ancient Relic.",
    done: () => S.relics >= 1 },
  { head: "STEP 6/6 · BRING IT HOME", keys: "0",
    text: "Finish every objective in the gold <b>NEXT</b> panel, then press <b>0</b> to fly home to Solara Gate. Low on fuel? Docking refuels you.",
    done: () => S.mode === "won" },
];
function updateTutorial() {
  const box = $("tutorial");
  box.classList.toggle("hidden-coach", !S.showHints || S.mode !== "playing");
  if (S.mode !== "playing") return;
  let idx = TUT_STEPS.findIndex((s) => !s.done());
  if (idx < 0) idx = TUT_STEPS.length - 1;
  if (idx === S.tutStep) return;
  S.tutStep = idx;
  $("tutorial-step").textContent = TUT_STEPS[idx].head;
  $("tutorial-keys").textContent = TUT_STEPS[idx].keys;
  $("tutorial-text").innerHTML = TUT_STEPS[idx].text;
  const dots = $("tutorial-dots").children;
  for (let i = 0; i < dots.length; i++) {
    dots[i].className = i < idx ? "done" : i === idx ? "on" : "";
  }
}
function showBanner(title, sub) {
  $("banner-title").textContent = title;
  $("banner-sub").textContent = sub || "";
  const b = $("banner");
  b.classList.remove("hidden");
  b.style.animation = "none"; void b.offsetWidth; b.style.animation = "";
  S.bannerTimer = 2.8;
}
function objectivesDone() {
  return S.planets >= PLANET_GOAL && S.helion >= HELION_GOAL && S.relics >= RELIC_GOAL;
}

/* ---------------- input ---------------- */
const GAME_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "];
window.addEventListener("keydown", (e) => {
  if (GAME_KEYS.includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  S.keys[e.key.toLowerCase()] = true;
  if (S.mode !== "playing") {
    if (e.key === "Enter" && S.mode === "menu") startGame();
    if ((e.key === "r" || e.key === "R") && (S.mode === "won" || S.mode === "lost")) restart();
    return;
  }
  if (e.key === "p" || e.key === "P") pauseGame();
  else if (e.key === "h" || e.key === "H") { S.showHints = !S.showHints; S.tutStep = -1; toast(S.showHints ? "Tutorial coach on." : "Tutorial coach hidden — press H to bring it back.", 1800); }
  else if (e.key === "m" || e.key === "M") toggleMute();
  else if (e.key === "r" || e.key === "R") restart();
  else if (e.key === "e" || e.key === "E") interact();
  else if (e.key === " ") scan();
  else if (e.key >= "1" && e.key <= "6") targetSite(SITES[+e.key - 1]);
  else if (e.key === "0") targetStation();
  // any manual thrust cancels autopilot
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(e.key.toLowerCase())) {
    S.autopilot = null;
  }
});
window.addEventListener("keyup", (e) => { S.keys[e.key.toLowerCase()] = false; });
canvas.addEventListener("click", (e) => {
  if (S.mode !== "playing") return;
  const wx = e.clientX + S.cam.x, wy = e.clientY + S.cam.y;
  // clicking a site targets it; otherwise set a waypoint
  let best = null, bd = 1e9;
  for (const s of SITES) { const d = dist(wx, wy, s.x, s.y); if (d < s.r + 40 && d < bd) { bd = d; best = s; } }
  if (best) { targetSite(best); return; }
  if (dist(wx, wy, STATION.x, STATION.y) < STATION.r + 40) { targetStation(); return; }
  S.autopilot = { x: clamp(wx, 0, WORLD.w), y: clamp(wy, 0, WORLD.h), label: "Waypoint" };
  S.survey = null; sfx.click();
});
$("start-btn").addEventListener("click", startGame);
$("resume-btn").addEventListener("click", pauseGame);
$("restart-btn").addEventListener("click", restart);
$("restart-btn-2").addEventListener("click", restart);
$("pause-btn").addEventListener("click", () => { if (S.mode === "playing" || S.mode === "paused") pauseGame(); });
$("mute-btn").addEventListener("click", toggleMute);
function toggleMute() {
  S.muted = !S.muted;
  $("mute-btn").classList.toggle("muted", S.muted);
  $("mute-btn").textContent = S.muted ? "✕" : "♪";
}

/* ---------------- game flow ---------------- */
function startGame() {
  $("start-screen").classList.add("hidden");
  S.mode = "playing";
  showBanner("MISSION LAUNCHED", "Chart the Veridia Reach — press 1 to fly to Tarn-Vel.");
  log("Wayfinder launched from Solara Gate. The Reach awaits.", "find");
  log("Long-range sensors detect 6 points of interest. Chart them all.");
  sfx.click();
}
function pauseGame() {
  if (S.mode === "playing") { S.mode = "paused"; $("pause-screen").classList.remove("hidden"); }
  else if (S.mode === "paused") { S.mode = "playing"; $("pause-screen").classList.add("hidden"); }
}
function restart() {
  const keepLog = S.log.length;
  Object.assign(S, {
    mode: "playing", fuel: 100, hull: 100, credits: 0, helion: 0, relics: 0, planets: 0,
    time: 0, scanCooldown: 0, mineCooldown: 0, invuln: 0, autopilot: null, survey: null,
    toastTimer: 0, scanBeacon: null, flareWarned: false, fuelWarned: false, _dockMsg: false,
  });
  S.log = [];
  S.ship = { x: STATION.x, y: STATION.y - 110, vx: 0, vy: 0, angle: -Math.PI / 2, thrusting: false };
  SITES.forEach((s) => (s.surveyed = false));
  ROCKS.forEach((r) => { r.alive = true; r.ore = 5; r.respawn = 0; });
  CELLS.forEach((c) => (c.taken = false));
  FX.reset();
  S.tutStep = -1;
  $("banner").classList.add("hidden");
  $("discovery-log").innerHTML = "";
  $("end-screen").classList.add("hidden");
  $("pause-screen").classList.add("hidden");
  $("start-screen").classList.add("hidden");
  if (keepLog) log("Mission restarted. Fresh charts, same stars.");
  sfx.click();
}
function endGame(won) {
  S.mode = won ? "won" : "lost";
  S.autopilot = null; S.survey = null;
  $("prompt").classList.add("hidden");
  $("toast").classList.add("hidden");
  const timeBonus = won ? Math.max(0, 1800 - Math.floor(S.time)) * 2 : 0;
  const hullBonus = won ? Math.round(S.hull) * 5 : 0;
  const total = S.credits + timeBonus + hullBonus;
  const rank = !won ? "—" : total >= 2600 ? "★ STAR ADMIRAL" : total >= 2000 ? "★ VOID CAPTAIN" : total >= 1400 ? "★ STAR CHARTMASTER" : "★ ROOKIE EXPLORER";
  $("end-title").textContent = won ? "✦ MISSION COMPLETE ✦" : "✦ SHIP LOST ✦";
  $("end-story").textContent = won
    ? "The Wayfinder docks at Solara Gate with full holds: three worlds charted, Helion-3 secured, and two relics that hum with a language no one has read yet. The Veridia Reach is on the maps now — because you flew it."
    : "The Wayfinder's hull gave out among the stars. The Reach keeps its secrets a little longer — but every explorer's second flight starts wiser.";
  $("end-stats").innerHTML = won
    ? "<table><tr><td>Planets charted (" + S.planets + "/3)</td><td>" + S.planets * 150 + "</td></tr>"
      + "<tr><td>Helion-3 mined (" + S.helion + "/40)</td><td>" + S.helion * 10 + "</td></tr>"
      + "<tr><td>Ancient Relics (" + S.relics + "/2)</td><td>" + S.relics * 400 + "</td></tr>"
      + "<tr><td>Time bonus</td><td>+" + timeBonus + "</td></tr>"
      + "<tr><td>Hull bonus</td><td>+" + hullBonus + "</td></tr>"
      + "<tr class=\"total\"><td>FINAL SCORE · " + fmtTime(S.time) + "</td><td>" + total.toLocaleString("en-US") + "</td></tr></table>"
    : "Planets charted: <b>" + S.planets + "/3</b> &nbsp;·&nbsp; Helion-3: <b>" + S.helion + "/40</b> &nbsp;·&nbsp; Relics: <b>" + S.relics + "/2</b>";
  $("end-rank").textContent = won ? "RANK: " + rank : "Press R or FLY AGAIN to retry the mission.";
  $("end-screen").classList.remove("hidden");
  if (won) { sfx.win(); FX.burst(STATION.x, STATION.y, "#7ef0c1", 46, 240, 3.6); FX.ring(STATION.x, STATION.y, "#7ef0c1", 150, 3.5); FX.flash("126,240,193", 0.18); log("MISSION COMPLETE — cargo delivered to Solara Gate. Final score " + total + ".", "find"); }
  else { sfx.lose(); log("Hull integrity lost. The Wayfinder is gone.", "warn"); }
}
function targetSite(site) {
  S.autopilot = { x: site.x, y: site.y, label: site.name };
  S.survey = null;
  toast("Autopilot → " + site.name + "  [" + site.num + "]", 1800);
  sfx.click();
}
function targetStation() {
  S.autopilot = { x: STATION.x, y: STATION.y - 120, label: "Solara Gate" };
  S.survey = null;
  toast("Autopilot → Solara Gate (home — refuel & repair)", 1800);
  sfx.click();
}

/* ---------------- interactions ---------------- */
function nearestInteractable() {
  const sh = S.ship;
  for (const s of SITES) {
    const d = dist(sh.x, sh.y, s.x, s.y);
    const reach = s.kind === "belt" ? s.r + 30 : s.r + 60;
    if (d < reach) return { site: s, d };
  }
  return null;
}
function rockInRange() {
  let best = null, bd = 1e9;
  for (const r of ROCKS) {
    if (!r.alive) continue;
    const d = dist(S.ship.x, S.ship.y, r.x, r.y);
    if (d < r.r + 55 && d < bd) { bd = d; best = r; }
  }
  return best;
}
function interact() {
  if (S.survey) return;
  const near = nearestInteractable();
  const s = near ? near.site : null;
  if (s && (s.kind === "planet" || s.kind === "relic")) {
    if (s.surveyed) { toast(s.name + " is already charted.", 1600); return; }
    S.survey = { site: s, t: 0, dur: 1.2 };
    S.autopilot = null;
    beep(520, 0.1, "sine", 0.05);
    return;
  }
  // Mining keys off the rock itself, not the belt's centre: rocks drift to
  // the belt's edge, and a ship beside one can always mine it.
  if (mineRock()) return;
  if (s && s.kind === "belt") toast("No mineable rock in range — fly close to a rock.", 1800);
  else toast("Nothing in range — fly closer to a planet, wreck or rock (E).", 1800);
}
function mineRock() {
  if (S.mineCooldown > 0) return false;
  const best = rockInRange();
  if (!best) return false;
  S.mineCooldown = 0.4;
  best.ore -= 5; S.helion += 5; S.credits += 50;
  sfx.mine();
  S.mineBeam = { x: best.x, y: best.y, t: 0.28 };
  FX.sparks(best.x, best.y, "#ffd76a", 16, Math.atan2(best.y - S.ship.y, best.x - S.ship.x));
  FX.popup(best.x, best.y - best.r - 8, "+5 H3", "#ffd76a", 15);
  FX.addShake(1.2);
  if (best.ore <= 0) { best.alive = false; best.respawn = 25; FX.burst(best.x, best.y, "#c9a06a", 18, 130, 3); log("Rock depleted in the Shattered Belt. It will drift back in time."); }
  else log("Mined +5 Helion-3 (" + S.helion + "/" + HELION_GOAL + ").", "find");
  if (S.helion >= HELION_GOAL && S.helion - 5 < HELION_GOAL) showBanner("HELION-3 QUOTA REACHED", "40/40 aboard — the belt has given what it can.");
  if (objectivesDone()) showBanner("ALL OBJECTIVES COMPLETE", "Press 0 — fly the cargo home to Solara Gate.");
  return true;
}
function completeSurvey(site) {
  site.surveyed = true;
  if (site.kind === "planet") {
    S.planets++; S.credits += 150;
    log("Charted " + site.name + " — " + site.sub + ". +150 credits.", "find");
    FX.burst(site.x, site.y, "#8fe9ff", 30, 190, 3.2);
    FX.ring(site.x, site.y, "#8fe9ff", site.r + 70, 3);
    FX.popup(site.x, site.y - site.r - 16, "CHARTED +150", "#8fe9ff", 17);
    showBanner("PLANET CHARTED — " + site.name.toUpperCase(), site.sub + " · " + S.planets + "/3 worlds on the map · +150 credits");
  } else {
    S.relics++; S.credits += 400;
    log("Recovered an Ancient Relic at " + site.name + "! +400 credits.", "find");
    FX.burst(site.x, site.y, "#ffd76a", 38, 220, 3.6);
    FX.ring(site.x, site.y, "#ffd76a", site.r + 90, 3.5);
    FX.popup(site.x, site.y - site.r - 16, "RELIC +400", "#ffd76a", 18);
    showBanner("ANCIENT RELIC RECOVERED", site.name + " · " + S.relics + "/2 relics aboard · +400 credits");
  }
  FX.flash("255,215,106", 0.16);
  sfx.survey();
  if (objectivesDone()) showBanner("ALL OBJECTIVES COMPLETE", "Press 0 — fly the cargo home to Solara Gate.");
}
function scan() {
  if (S.scanCooldown > 0) return;
  S.scanCooldown = 6;
  sfx.scan();
  const remaining = SITES.filter((s) => !s.surveyed);
  if (!remaining.length) { log("Scan: every site in the Reach is charted."); return; }
  let best = null, bd = 1e9;
  for (const s of remaining) { const d = dist(S.ship.x, S.ship.y, s.x, s.y); if (d < bd) { bd = d; best = s; } }
  const dx = best.x - S.ship.x, dy = best.y - S.ship.y;
  const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "east" : "west") : (dy > 0 ? "south" : "north");
  S.scanBeacon = { site: best, t: 4 };
  FX.ring(S.ship.x, S.ship.y, "#ffd76a", 130, 2.5);
  FX.ring(best.x, best.y, "#ffd76a", best.r + 80, 3);
  log("Long-range scan: nearest uncharted site is " + best.name + ", ~" + Math.round(bd) + " units " + dir + ".");
}

/* ---------------- update ---------------- */
function update(dt) {
  S.time += dt;
  S.scanCooldown = Math.max(0, S.scanCooldown - dt);
  S.mineCooldown = Math.max(0, S.mineCooldown - dt);
  S.invuln = Math.max(0, S.invuln - dt);
  if (S.toastTimer > 0) { S.toastTimer -= dt; if (S.toastTimer <= 0) $("toast").classList.add("hidden"); }
  if (S.bannerTimer > 0) { S.bannerTimer -= dt; if (S.bannerTimer <= 0) $("banner").classList.add("hidden"); }
  if (S.mineBeam) { S.mineBeam.t -= dt; if (S.mineBeam.t <= 0) S.mineBeam = null; }
  if (S.scanBeacon) { S.scanBeacon.t -= dt; if (S.scanBeacon.t <= 0) S.scanBeacon = null; }

  const sh = S.ship;
  // --- thrust input ---
  let ax = 0, ay = 0;
  const k = S.keys;
  if (k["w"] || k["arrowup"]) ay -= 1;
  if (k["s"] || k["arrowdown"]) ay += 1;
  if (k["a"] || k["arrowleft"]) ax -= 1;
  if (k["d"] || k["arrowright"]) ax += 1;
  // --- autopilot steering ---
  if (S.autopilot && !S.survey) {
    const d = dist(sh.x, sh.y, S.autopilot.x, S.autopilot.y);
    if (d < 46) { S.autopilot = null; }
    else {
      const sp = clamp(d / 220, 0.25, 1);
      ax = ((S.autopilot.x - sh.x) / d) * sp;
      ay = ((S.autopilot.y - sh.y) / d) * sp;
    }
  }
  const mag = Math.hypot(ax, ay);
  sh.thrusting = mag > 0.01 && !S.survey;
  if (sh.thrusting) {
    const power = S.fuel > 0 ? 1 : 0.25; // emergency trickle when dry
    const ACC = 300 * power;
    sh.vx += (ax / (mag || 1)) * ACC * dt;
    sh.vy += (ay / (mag || 1)) * ACC * dt;
    if (S.fuel > 0) S.fuel = Math.max(0, S.fuel - (S.autopilot ? 1.1 : 1.6) * dt);
    else if (!S.fuelWarned) { S.fuelWarned = true; toast("⚠ FUEL EMPTY — emergency trickle only. Find a fuel cell or limp home.", 4000); log("Fuel exhausted. Emergency ion trickle engaged.", "warn"); }
    const spd = Math.hypot(sh.vx, sh.vy), MAX = 330;
    if (spd > MAX) { sh.vx *= MAX / spd; sh.vy *= MAX / spd; }
    sh.angle = Math.atan2(sh.vy, sh.vx);
  }
  if (sh.thrusting) FX.engine(sh.x, sh.y, sh.angle, dt, S.fuel > 0 ? 1 : 0.4);
  // drag + integrate
  sh.vx *= Math.pow(0.35, dt); sh.vy *= Math.pow(0.35, dt);
  sh.x = clamp(sh.x + sh.vx * dt, 20, WORLD.w - 20);
  sh.y = clamp(sh.y + sh.vy * dt, 20, WORLD.h - 20);

  // --- survey channel ---
  if (S.survey) {
    const s = S.survey.site;
    S.survey.t += dt;
    S.surveyRingT -= dt;
    if (S.surveyRingT <= 0) { S.surveyRingT = 0.38; FX.ring(s.x, s.y, "#8fe9ff", s.r + 46, 2); FX.embers(sh.x, sh.y, "#8fe9ff", 3, 24); }
    sh.vx *= 0.9; sh.vy *= 0.9;
    if (dist(sh.x, sh.y, s.x, s.y) > (s.kind === "belt" ? s.r + 60 : s.r + 110)) {
      S.survey = null; toast("Survey interrupted — you drifted out of range.", 2000);
    } else if (S.survey.t >= S.survey.dur) {
      S.survey = null; completeSurvey(s);
    }
  }

  // --- rocks drift + respawn ---
  for (const r of ROCKS) {
    if (!r.alive) { r.respawn -= dt; if (r.respawn <= 0) { r.alive = true; r.ore = 5; r.x = SITES[3].x + (Math.random() - 0.5) * 240; r.y = SITES[3].y + (Math.random() - 0.5) * 240; } continue; }
    r.rot += r.spin * dt;
    r.x += r.vx * dt; r.y += r.vy * dt;
    if (dist(r.x, r.y, SITES[3].x, SITES[3].y) > 165) { r.vx *= -1; r.vy *= -1; }
    // collision with ship
    if (S.invuln <= 0 && dist(sh.x, sh.y, r.x, r.y) < r.r + 13) {
      S.hull -= 10; S.invuln = 1;
      const d = Math.max(1, dist(sh.x, sh.y, r.x, r.y));
      sh.vx += ((sh.x - r.x) / d) * 260; sh.vy += ((sh.y - r.y) / d) * 260;
      FX.addShake(8); FX.flash("255,90,70", 0.2);
      FX.sparks(sh.x, sh.y, "#ffb347", 20, Math.atan2(sh.y - r.y, sh.x - r.x));
      FX.popup(sh.x, sh.y - 26, "HULL −10", "#ff9a8a", 15);
      sfx.hurt(); log("Hull strike! Asteroid impact — hull " + Math.round(S.hull) + "%.", "warn");
      if (S.hull <= 0) { S.hull = 0; endGame(false); return; }
    }
  }
  // --- star flare zone ---
  const dStar = dist(sh.x, sh.y, STAR.x, STAR.y);
  if (dStar < STAR.flare) {
    S.hull -= 5 * dt;
    if (!S.flareWarned) { S.flareWarned = true; toast("⚠ SOLAR FLARE ZONE — hull burning! Pull away from Veridia Prime.", 3500); log("Entered the flare zone of Veridia Prime. Hull burning.", "warn"); }
    if (S.hull <= 0) { S.hull = 0; endGame(false); return; }
  } else S.flareWarned = false;
  // --- fuel cells ---
  for (const c of CELLS) {
    if (c.taken) continue;
    if (dist(sh.x, sh.y, c.x, c.y) < 30) {
      c.taken = true; S.fuel = Math.min(100, S.fuel + 25);
      FX.burst(c.x, c.y, "#7ef0c1", 20, 140, 3);
      FX.popup(c.x, c.y - 18, "+25 FUEL", "#7ef0c1", 15);
      sfx.pickup(); log("Salvaged a fuel cell. +25 fuel.", "find");
    }
  }
  // --- dock at Solara Gate: refuel, repair, deliver ---
  const dHome = dist(sh.x, sh.y, STATION.x, STATION.y);
  if (dHome < STATION.r + 70) {
    const before = S.fuel;
    S.fuel = Math.min(100, S.fuel + 30 * dt);
    S.hull = Math.min(100, S.hull + 12 * dt);
    if (before < 100 && S.fuel >= 100 && !S._dockMsg) { S._dockMsg = true; toast("Docked at Solara Gate — tanks full, hull patched.", 2500); sfx.dock(); }
    if (objectivesDone()) { endGame(true); return; }
  } else if (dHome > STATION.r + 120) S._dockMsg = false;
  // --- prompt ---
  updatePrompt();
  // --- camera follows ship ---
  S.cam.x = clamp(sh.x - VW / 2, 0, Math.max(0, WORLD.w - VW));
  S.cam.y = clamp(sh.y - VH / 2, 0, Math.max(0, WORLD.h - VH));
}
function updatePrompt() {
  const el = $("prompt");
  if (S.survey) {
    const s = S.survey.site, pct = Math.round((S.survey.t / S.survey.dur) * 100);
    el.innerHTML = "Surveying " + s.name + "… " + pct + "%";
    el.classList.remove("hidden");
    return;
  }
  const near = nearestInteractable();
  if (near && !near.site.surveyed && near.site.kind !== "belt") {
    const verb = near.site.kind === "planet" ? "Survey" : "Recover relic from";
    el.innerHTML = '<span class="key">E</span>' + verb + " " + near.site.name;
    el.classList.remove("hidden");
  } else if (rockInRange()) {
    el.innerHTML = '<span class="key">E</span>Mine Helion-3 from this rock';
    el.classList.remove("hidden");
  } else if (near && near.site.kind === "belt") {
    el.innerHTML = '<span class="key">E</span>Mine Helion-3 — fly close to a rock';
    el.classList.remove("hidden");
  } else if (dist(S.ship.x, S.ship.y, STATION.x, STATION.y) < STATION.r + 70) {
    el.textContent = objectivesDone() ? "Delivering cargo…" : "Docked — refuelling & repairing";
    el.classList.remove("hidden");
  } else el.classList.add("hidden");
}

/* ---------------- render ---------------- */
let nebula = null;
function buildNebula() {
  nebula = document.createElement("canvas");
  nebula.width = WORLD.w; nebula.height = WORLD.h;
  const n = nebula.getContext("2d"), r2 = mulberry32(777);
  const blobs = [
    [350, 300, 520, "rgba(70,40,140,0.20)"], [2050, 1250, 560, "rgba(20,90,140,0.16)"],
    [1200, 250, 420, "rgba(140,50,90,0.13)"], [600, 1350, 480, "rgba(30,110,90,0.14)"],
    [1900, 700, 380, "rgba(90,60,160,0.12)"],
  ];
  for (const [x, y, r, c] of blobs) {
    const g = n.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, c); g.addColorStop(1, "rgba(0,0,0,0)");
    n.fillStyle = g; n.beginPath(); n.arc(x, y, r, 0, 7); n.fill();
  }
  for (let i = 0; i < 260; i++) {
    n.fillStyle = "rgba(255,255,255," + (0.02 + r2() * 0.05) + ")";
    n.beginPath(); n.arc(r2() * WORLD.w, r2() * WORLD.h, 0.5 + r2() * 1.4, 0, 7); n.fill();
  }
}
buildNebula();

function render(now) {
  FX.update(1 / 60, VW, VH);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = "#02040a"; ctx.fillRect(0, 0, VW, VH);
  const so = FX.shakeOffset();
  const camX = S.cam.x + so.x, camY = S.cam.y + so.y, t = now / 1000;
  // nebula + parallax stars
  ctx.drawImage(nebula, -camX, -camY);
  for (let L = 0; L < 3; L++) {
    const p = [0.25, 0.5, 0.8][L];
    for (const s of STARFIELD[L]) {
      const x = s.x - camX * p, y = s.y - camY * p;
      if (x < -5 || x > VW + 5 || y < -5 || y > VH + 5) continue;
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 1.5 + s.tw);
      ctx.fillStyle = s.c || "#cfe4ff";
      ctx.beginPath(); ctx.arc(x, y, s.r, 0, 7); ctx.fill();
      if (L === 2 && s.r > 1.7) { // sparkle cross on the brightest stars
        ctx.globalAlpha *= 0.55; ctx.strokeStyle = s.c || "#cfe4ff"; ctx.lineWidth = 1;
        const sp = s.r * 3.2;
        ctx.beginPath(); ctx.moveTo(x - sp, y); ctx.lineTo(x + sp, y);
        ctx.moveTo(x, y - sp); ctx.lineTo(x, y + sp); ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.save(); ctx.translate(-camX, -camY);

  // star Veridia Prime
  const sg = ctx.createRadialGradient(STAR.x, STAR.y, 0, STAR.x, STAR.y, 260);
  sg.addColorStop(0, "rgba(255,214,120,0.9)"); sg.addColorStop(0.25, "rgba(255,150,60,0.35)");
  sg.addColorStop(0.6, "rgba(255,110,40,0.08)"); sg.addColorStop(1, "rgba(255,110,40,0)");
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(STAR.x, STAR.y, 260, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(255,120,50,0.5)"; ctx.setLineDash([6, 10]);
  ctx.beginPath(); ctx.arc(STAR.x, STAR.y, STAR.flare, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  const starG = ctx.createRadialGradient(STAR.x - 18, STAR.y - 18, 4, STAR.x, STAR.y, STAR.r);
  starG.addColorStop(0, "#fff3c4"); starG.addColorStop(0.55, "#ffb347"); starG.addColorStop(1, "#ff7a2e");
  ctx.fillStyle = starG; ctx.beginPath(); ctx.arc(STAR.x, STAR.y, STAR.r, 0, 7); ctx.fill();
  label("VERIDIA PRIME", STAR.x, STAR.y - STAR.r - 16, "#ffd76a");

  // autopilot path
  if (S.autopilot) {
    ctx.strokeStyle = "rgba(143,233,255,0.55)"; ctx.setLineDash([8, 8]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(S.ship.x, S.ship.y); ctx.lineTo(S.autopilot.x, S.autopilot.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "#8fe9ff"; ctx.beginPath(); ctx.arc(S.autopilot.x, S.autopilot.y, 12, 0, 7); ctx.stroke();
    label(S.autopilot.label.toUpperCase(), S.autopilot.x, S.autopilot.y - 22, "#8fe9ff");
  }
  // scan beacon
  if (S.scanBeacon) {
    const s = S.scanBeacon.site;
    ctx.strokeStyle = "rgba(255,215,106,0.8)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 14 + Math.sin(t * 5) * 4, 0, 7); ctx.stroke();
  }

  // planets & sites
  for (const s of SITES) drawSite(s, t);
  // rocks
  for (const r of ROCKS) if (r.alive) drawRock(r);
  // fuel cells
  for (const c of CELLS) if (!c.taken) {
    ctx.save(); ctx.translate(c.x, c.y + Math.sin(t * 2 + c.x) * 3);
    ctx.fillStyle = "#7ef0c1"; ctx.fillRect(-7, -7, 14, 14);
    ctx.fillStyle = "#04101f"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("F", 0, 1); ctx.restore();
  }
  // station
  drawStation(t);
  // survey beam + progress arc while a scan is channeling
  if (S.survey) {
    const s = S.survey.site, k = clamp(S.survey.t / S.survey.dur, 0, 1);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgba(143,233,255,0.75)"; ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]); ctx.lineDashOffset = -t * 46;
    ctx.beginPath(); ctx.moveTo(S.ship.x, S.ship.y); ctx.lineTo(s.x, s.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "#8fe9ff"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 26, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  // mining laser flash
  if (S.mineBeam) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgba(255,215,106,0.9)"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(S.ship.x, S.ship.y); ctx.lineTo(S.mineBeam.x, S.mineBeam.y); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(S.ship.x, S.ship.y); ctx.lineTo(S.mineBeam.x, S.mineBeam.y); ctx.stroke();
    ctx.restore();
  }
  // ship
  drawShip(t);
  FX.drawWorld(ctx);
  ctx.restore();
  FX.drawScreen(ctx, VW, VH);
  drawMinimap();
}
function label(text, x, y, color) {
  ctx.font = "bold 12px 'Segoe UI', sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  const w = ctx.measureText(text).width;
  ctx.fillRect(x - w / 2 - 5, y - 9, w + 10, 18);
  ctx.fillStyle = color || "#dfeaff"; ctx.fillText(text, x, y);
}
function drawSite(s, t) {
  if (s.kind === "planet") {
    const g = ctx.createRadialGradient(s.x - s.r * 0.35, s.y - s.r * 0.35, s.r * 0.1, s.x, s.y, s.r);
    g.addColorStop(0, s.color); g.addColorStop(1, s.color2);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.stroke();
    // surface markings
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.beginPath(); ctx.ellipse(s.x - s.r * 0.3, s.y + s.r * 0.2, s.r * 0.42, s.r * 0.16, 0.4, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(s.x + s.r * 0.35, s.y - s.r * 0.3, s.r * 0.3, s.r * 0.12, -0.3, 0, 7); ctx.fill();
    if (s.id === "lush") { // ocean glint
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.7, 0.6, 1.8); ctx.stroke();
    }
    if (s.id === "kryos") { // ice cap
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.beginPath(); ctx.ellipse(s.x, s.y - s.r * 0.72, s.r * 0.55, s.r * 0.22, 0, 0, 7); ctx.fill();
    }
  } else if (s.kind === "belt") {
    ctx.strokeStyle = "rgba(160,190,230,0.35)"; ctx.setLineDash([4, 9]);
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  } else if (s.kind === "relic" && s.id === "ark") {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(0.5 + Math.sin(t * 0.2) * 0.05);
    ctx.fillStyle = "#5c6b84"; ctx.fillRect(-34, -10, 68, 20);
    ctx.fillStyle = "#8fa0b8"; ctx.fillRect(-20, -16, 40, 8);
    ctx.fillStyle = "#ffd76a"; ctx.fillRect(22, -4, 8, 8);
    ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.strokeRect(-34, -10, 68, 20);
    ctx.restore();
  } else if (s.kind === "relic" && s.id === "anomaly") {
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = "rgba(182,120,240," + (0.7 - i * 0.18) + ")";
      ctx.lineWidth = 2.5 - i * 0.6;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r - i * 9, t * (0.6 + i * 0.2), t * (0.6 + i * 0.2) + Math.PI * 1.4);
      ctx.stroke();
    }
    ctx.fillStyle = "#e8d2ff"; ctx.beginPath(); ctx.arc(s.x, s.y, 6 + Math.sin(t * 3) * 2, 0, 7); ctx.fill();
  }
  // range ring + marker
  ctx.strokeStyle = s.surveyed ? "rgba(126,240,193,0.5)" : "rgba(255,215,106,0.55)";
  ctx.setLineDash([3, 6]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(s.x, s.y, s.kind === "belt" ? s.r + 30 : s.r + 60, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  const mark = s.surveyed ? "✓ " : "[" + s.num + "] ";
  label(mark + s.name.toUpperCase(), s.x, s.y - s.r - 34, s.surveyed ? "#7ef0c1" : "#dfeaff");
  if (!s.surveyed) label(s.sub, s.x, s.y + s.r + 20, "#8fa3c8");
}
function drawRock(r) {
  ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.rot);
  ctx.fillStyle = "#6b5a49";
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2, rr = r.r * (0.75 + ((i * 37) % 10) / 32);
    i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#ffd76a"; // helion glint
  ctx.beginPath(); ctx.arc(r.r * 0.2, -r.r * 0.2, 3, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.4)"; ctx.stroke();
  ctx.restore();
}
function drawStation(t) {
  const x = STATION.x, y = STATION.y;
  ctx.save(); ctx.translate(x, y);
  ctx.strokeStyle = "#8fe9ff"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, STATION.r, 0, 7); ctx.stroke();
  ctx.fillStyle = "#16283f";
  ctx.beginPath(); ctx.arc(0, 0, STATION.r - 12, 0, 7); ctx.fill();
  ctx.fillStyle = "#ffd76a"; ctx.beginPath(); ctx.arc(0, 0, 8 + Math.sin(t * 2) * 1.5, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(143,233,255,0.6)"; ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + t * 0.1;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * STATION.r, Math.sin(a) * STATION.r);
    ctx.lineTo(Math.cos(a) * (STATION.r + 14), Math.sin(a) * (STATION.r + 14)); ctx.stroke();
  }
  ctx.restore();
  label("SOLARA GATE — HOME [0]", x, y - STATION.r - 30, "#8fe9ff");
  label("Dock here to refuel & repair", x, y + STATION.r + 20, "#8fa3c8");
}
function drawShip(t) {
  const sh = S.ship;
  ctx.save(); ctx.translate(sh.x, sh.y);
  if (S.invuln > 0 && Math.floor(t * 12) % 2 === 0) ctx.globalAlpha = 0.35;
  ctx.rotate(sh.angle);
  if (sh.thrusting) {
    const fl = 16 + Math.random() * 10;
    const glow = ctx.createRadialGradient(-14, 0, 1, -14, 0, 30);
    glow.addColorStop(0, "rgba(140,230,255,0.55)"); glow.addColorStop(1, "rgba(140,230,255,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(-14, 0, 30, 0, 7); ctx.fill();
    ctx.fillStyle = "rgba(255,170,60,0.9)";
    ctx.beginPath(); ctx.moveTo(-12, -5); ctx.lineTo(-12 - fl, 0); ctx.lineTo(-12, 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(190,245,255,0.95)";
    ctx.beginPath(); ctx.moveTo(-12, -2.4); ctx.lineTo(-12 - fl * 0.55, 0); ctx.lineTo(-12, 2.4); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = "#e8f2ff";
  ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-12, -10); ctx.lineTo(-7, 0); ctx.lineTo(-12, 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#37b6ff";
  ctx.beginPath(); ctx.arc(4, 0, 4, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(20,40,70,0.8)"; ctx.lineWidth = 1; ctx.stroke();
  ctx.restore();
  // ship range ring (subtle)
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath(); ctx.arc(sh.x, sh.y, 26, 0, 7); ctx.stroke();
}
function drawMinimap() {
  const W = minimap.width, H = minimap.height, sx = W / WORLD.w, sy = H / WORLD.h;
  mctx.fillStyle = "#020614"; mctx.fillRect(0, 0, W, H);
  mctx.fillStyle = "#ffb347"; mctx.beginPath(); mctx.arc(STAR.x * sx, STAR.y * sy, 4, 0, 7); mctx.fill();
  for (const s of SITES) {
    mctx.fillStyle = s.surveyed ? "#7ef0c1" : "#ffd76a";
    mctx.beginPath(); mctx.arc(s.x * sx, s.y * sy, s.kind === "belt" ? 7 : 4, 0, 7); mctx.fill();
    if (!s.surveyed) {
      mctx.fillStyle = "#8fa3c8"; mctx.font = "8px sans-serif"; mctx.textAlign = "center";
      mctx.fillText("?", s.x * sx, s.y * sy - 7);
    }
  }
  mctx.strokeStyle = "#8fe9ff"; mctx.lineWidth = 1.5;
  mctx.beginPath(); mctx.arc(STATION.x * sx, STATION.y * sy, 5, 0, 7); mctx.stroke();
  // viewport
  mctx.strokeStyle = "rgba(255,255,255,0.35)";
  mctx.strokeRect(S.cam.x * sx, S.cam.y * sy, VW * sx, VH * sy);
  // ship
  mctx.fillStyle = "#fff";
  mctx.beginPath(); mctx.arc(S.ship.x * sx, S.ship.y * sy, 3, 0, 7); mctx.fill();
}

/* ---------------- main loop ----------------
   Fixed-step simulation: real elapsed time feeds an accumulator and the
   world advances in steady 1/60 s steps, so thrust, drift and the survey
   channel run at the same speed on a fast display and a slow one alike.
   The accumulator is capped so a long stall (tab switch, slow frame)
   cannot spiral into a burst of catch-up steps. */
const STEP = 1 / 60;
let last = 0, acc = 0;
function loop(now) {
  if (!last) last = now;
  acc += Math.min(0.25, Math.max(0, (now - last) / 1000));
  last = now;
  if (S.mode === "playing") {
    while (acc >= STEP) { update(STEP); acc -= STEP; if (S.mode !== "playing") { acc = 0; break; } }
    updateHUD();
  } else {
    acc = 0;
  }
  render(now);
  requestAnimationFrame(loop);
}
updateHUD();
log("Wayfinder ready. Awaiting launch orders at Solara Gate.");
requestAnimationFrame(loop);

/* ---------------- verification hook (used by automated play-testing) ---------------- */
window.__game = {
  state: S, sites: SITES, rocks: ROCKS, cells: CELLS,
  start: startGame,
  teleport(x, y) { S.ship.x = x; S.ship.y = y; S.ship.vx = 0; S.ship.vy = 0; S.autopilot = null; },
  press(key) { window.dispatchEvent(new KeyboardEvent("keydown", { key })); window.dispatchEvent(new KeyboardEvent("keyup", { key })); },
  snapshot() {
    return { mode: S.mode, fuel: +S.fuel.toFixed(1), hull: +S.hull.toFixed(1), credits: S.credits,
      helion: S.helion, relics: S.relics, planets: S.planets, time: +S.time.toFixed(1),
      log: S.log.length, ship: { x: Math.round(S.ship.x), y: Math.round(S.ship.y) } };
  },
};
