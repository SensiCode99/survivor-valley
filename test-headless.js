/* Headless tests for Survivor Valley.
   Loads the game's <script> in a Node vm with DOM/canvas/audio stubs,
   then drives it through the window.SV test hooks.
   Run: node test-headless.js   (exit 0 = all pass) */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const m = html.match(/<script>([\s\S]*)<\/script>/);
if (!m) { console.error('FAIL: no <script> block found'); process.exit(1); }
const SRC = m[1];

/* ---------------- stubs ---------------- */
function makeCtx(canvas) {
  const t = {
    canvas,
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  return new Proxy(t, {
    get(o, k) { if (k in o) return o[k]; return function () {}; },
    set(o, k, v) { o[k] = v; return true; },
  });
}
function makeEl(id) {
  const el = {
    id, style: {}, textContent: '', innerHTML: '', width: 960, height: 600,
    _cls: new Set(),
    _listeners: {},
    classList: {
      add: c => el._cls.add(c),
      remove: c => el._cls.delete(c),
      toggle: (c, f) => { if (f === undefined) f = !el._cls.has(c); f ? el._cls.add(c) : el._cls.delete(c); },
      contains: c => el._cls.has(c),
    },
    addEventListener: (ev, fn) => { (el._listeners[ev] = el._listeners[ev] || []).push(fn); },
    getContext: () => el._ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 600 }),
    setAttribute: () => {},
    appendChild: () => {},
    removeChild: () => {},
    focus: () => {},
  };
  el._ctx = makeCtx(el);
  return el;
}
function makeGame(src) {
  const els = {};
  const sandbox = {
    console, Math, JSON, setTimeout, clearTimeout, performance,
    innerWidth: 960, innerHeight: 600,
    navigator: {},
    Blob: class { constructor() {} },
    localStorage: { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    requestAnimationFrame: () => 0,   /* tests drive SV.step() manually */
    addEventListener: () => {},
    document: {
      hidden: false,
      body: makeEl('body'),
      getElementById: id => (els[id] = els[id] || makeEl(id)),
      addEventListener: () => {},
      createElement: () => makeEl('anon'),
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'game-script.js' });
  return { SV: sandbox.SV, els };
}

/* ---------------- tiny assert kit ---------------- */
let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL: ' + name); }
}
function near(a, b, eps) { return Math.abs(a - b) <= eps; }
function stepN(SV, n, dt) { for (let i = 0; i < n; i++) SV.step(dt || 0.05); }

/* ---------------- seed hunting (deterministic, via the timeline) ---------------- */
const probe = makeGame(SRC).SV;
function findSeed(pred) {
  for (let s = 1; s < 3000; s++) { const tl = probe.timeline(s); if (pred(tl, s)) return s; }
  return -1;
}
const clearSeed = findSeed(tl => tl[0].type === 'clear');
const rainSeed  = findSeed(tl => tl[0].type === 'rain');
const fogSeed   = findSeed(tl => tl[0].type === 'fog');
const stormSeed = findSeed(tl => tl[0].type === 'storm');
const changeSeed = findSeed(tl => new Set(tl.slice(0, 8).map(x => x.type)).size >= 2);

/* ---------------- 1. clean boot ---------------- */
console.log('boot:');
let G = makeGame(SRC), SV = G.SV;
ok(!!SV, 'SV test hooks exposed');
ok(SV.state().mode === 'menu', 'boots to menu');
let s = SV.start(1234);
ok(s.mode === 'playing', 'start() enters playing');
ok(s.seed === 1234, 'match seed recorded (got ' + s.seed + ')');
ok(s.alive === 24, '24 survivors in the match (got ' + s.alive + ')');
ok(s.time === 0, 'match clock starts at 0');
ok(['clear','rain','fog','storm'].includes(s.weather), 'an opening weather is set (' + s.weather + ')');

/* ---------------- 2. seed determinism of the sky (pure) ---------------- */
console.log('determinism (envAt):');
for (const seed of [7, 42, 1999]) {
  const a = [], b = [];
  for (let t = 0; t <= 300; t += 5) { a.push(JSON.stringify(SV.envAt(seed, t))); b.push(JSON.stringify(SV.envAt(seed, t))); }
  ok(a.join('|') === b.join('|'), 'seed ' + seed + ': envAt identical across repeated sampling, t=0..300');
  ok(JSON.stringify(SV.timeline(seed)) === JSON.stringify(SV.timeline(seed)),
     'seed ' + seed + ': timeline identical across rebuilds');
}
ok(JSON.stringify(SV.timeline(7)) !== JSON.stringify(SV.timeline(8)),
   'different seeds roll different skies (7 vs 8)');

/* ---------------- 3. live determinism ---------------- */
console.log('determinism (live sim):');
{
  /* Two matches on one seed, stepped in lockstep: the sky must agree at
     every step. (Gameplay itself is Math.random, so the runs are only
     compared while both are live — the sky is the seeded part.) */
  const A = makeGame(SRC).SV, B = makeGame(SRC).SV;
  A.start(42); B.start(42);
  const snap = g => { const st = g.state();
    return [st.weather, st.vis, st.audio, st.sight, st.hour, st.gustX, st.gustY, st.time]
      .map(v => typeof v === 'number' ? v.toFixed(9) : v).join('|'); };
  let compared = 0, mismatches = 0;
  for (let i = 0; i < 480; i++) {
    if (A.state().mode !== 'playing' || B.state().mode !== 'playing') break;
    A.step(1/120); B.step(1/120);
    compared++;
    if (snap(A) !== snap(B)) mismatches++;
  }
  ok(compared >= 300, 'lockstep comparison covered ' + compared + ' steps (spawn grace alone guarantees 300)');
  ok(mismatches === 0, 'same seed, same live sky at every compared step');
}

/* ---------------- 4. transition smoothness — nothing pops ---------------- */
console.log('smooth transitions:');
ok(changeSeed > 0, 'found a seed with changing weather (' + changeSeed + ')');
{
  let prev = SV.envAt(changeSeed, 0), maxVis = 0, maxAudio = 0, maxSight = 0, nan = false;
  for (let t = 0.25; t <= 320; t += 0.25) {
    const e = SV.envAt(changeSeed, t);
    for (const k of ['rain','fog','storm','vis','audio','sight','hour','daylight','gustX','gustY','flash'])
      if (!isFinite(e[k])) nan = true;
    maxVis = Math.max(maxVis, Math.abs(e.vis - prev.vis));
    maxAudio = Math.max(maxAudio, Math.abs(e.audio - prev.audio));
    maxSight = Math.max(maxSight, Math.abs(e.sight - prev.sight));
    prev = e;
  }
  ok(!nan, 'no NaN/Infinity anywhere in a 320 s sky sweep');
  ok(maxVis <= 0.032, 'visibility never pops (max step ' + maxVis.toFixed(4) + ' per 0.25 s)');
  ok(maxAudio <= 0.037, 'audio range never pops (max step ' + maxAudio.toFixed(4) + ' per 0.25 s)');
  ok(maxSight <= 0.042, 'combined sight range never pops (max step ' + maxSight.toFixed(4) + ' per 0.25 s)');
}

/* ---------------- 5. every weather's mechanical effect is in the sim state ---------------- */
console.log('weather effects:');
ok(clearSeed > 0 && rainSeed > 0 && fogSeed > 0 && stormSeed > 0,
   'seed hunt found all four opening weathers (clear ' + clearSeed + ', rain ' + rainSeed + ', fog ' + fogSeed + ', storm ' + stormSeed + ')');
{
  const c = SV.envAt(clearSeed, 1), r = SV.envAt(rainSeed, 1),
        f = SV.envAt(fogSeed, 1), st = SV.envAt(stormSeed, 1);
  ok(c.vis === 1 && c.audio === 1 && c.rain === 0 && c.fog === 0 && c.storm === 0,
     'clear: full sight, full hearing, no weather channels');
  ok(near(r.audio, 0.55, 1e-9) && near(r.vis, 0.86, 1e-9) && near(r.rain, 1, 1e-9),
     'rain: gunfire hearing range scaled to 0.55, sight to 0.86');
  ok(near(f.vis, 0.52, 1e-9) && near(f.fog, 1, 1e-9),
     'fog: sightlines scaled to 0.52');
  ok(near(st.audio, 0.45, 1e-9) && near(st.storm, 1, 1e-9) && near(st.rain, 1, 1e-9),
     'storm: hearing scaled to 0.45, storm channel at full strength');
  ok(f.sight < st.sight && st.sight < r.sight && r.sight < c.sight,
     'sight ranges order fog < storm < rain < clear at the same clock time');
  /* storm gusts actually blow, and lightning actually fires */
  const tl = SV.timeline(stormSeed), seg = tl[0];
  let maxGust = 0, maxFlash = 0;
  for (let t = 0; t < seg.dur; t += 0.05) {
    const e = SV.envAt(stormSeed, t);
    maxGust = Math.max(maxGust, Math.hypot(e.gustX, e.gustY));
    maxFlash = Math.max(maxFlash, e.flash);
  }
  ok(maxGust > 20, 'storm gusts reach shove strength (peak ' + maxGust.toFixed(1) + ' px/s)');
  ok(maxFlash > 0.5, 'storm lightning fires inside the opening segment (peak ' + maxFlash.toFixed(2) + ')');
  const rc = SV.envAt(rainSeed, 5);
  ok(Math.hypot(rc.gustX, rc.gustY) === 0, 'rain has no gusts — gusts are storm-only');
}

/* ---------------- 6. time of day progresses ---------------- */
console.log('time of day:');
{
  ok(near(SV.envAt(7, 0).hour, 6.4, 1e-9), 'matches open at dawn (06:24)');
  let mono = true;
  for (let t = 0; t < 280; t += 2.5) {
    const h1 = SV.envAt(7, t).hour, h2 = SV.envAt(7, t + 2.5).hour;
    if (!near((h2 - h1 + 24) % 24, 0.2, 1e-6)) mono = false;
  }
  ok(mono, 'clock advances monotonically at a steady rate (mod 24h)');
  ok(SV.envAt(7, 0).daylight > 0.4 && SV.envAt(7, 0).daylight < 0.75,
     'dawn light is partial at the drop (' + SV.envAt(7, 0).daylight.toFixed(2) + ')');
  ok(near(SV.envAt(7, 70).daylight, 1, 1e-9), 'full daylight by midday (t=70 s)');
  ok(near(SV.envAt(7, 200).daylight, 0.12, 1e-9), 'night floor (moonlight) late in a long match (t=200 s)');
  ok(SV.envAt(7, 200).sight < SV.envAt(7, 70).sight,
     'the same weather sees less at night than at midday');
}

/* ---------------- 7. weather reaches the live match + HUD ---------------- */
console.log('live integration:');
G = makeGame(SRC); SV = G.SV;
SV.start(fogSeed);
stepN(SV, 40);                          /* 2 s in */
s = SV.state();
ok(s.weather === 'fog', 'live match is in fog (got ' + s.weather + ')');
ok(s.sight < 0.6, 'live sight range is fog-shrunk (' + s.sight.toFixed(2) + ')');
ok(G.els.wxNow && G.els.wxNow.textContent.includes('Fog'), 'HUD shows the weather (' + (G.els.wxNow || {}).textContent + ')');
ok(G.els.todNow && G.els.todNow.textContent.includes('Dawn'), 'HUD shows time of day (' + (G.els.todNow || {}).textContent + ')');
G = makeGame(SRC); SV = G.SV;
SV.start(stormSeed);
let gustSeen = 0;
for (let i = 0; i < 600 && gustSeen <= 5; i++) { SV.step(0.05); gustSeen = Math.max(gustSeen, Math.hypot(SV.state().gustX, SV.state().gustY)); }
ok(gustSeen > 5, 'live storm produces gust drift in the sim (' + gustSeen.toFixed(1) + ' px/s)');

/* ---------------- 8. pause freezes the sky too ---------------- */
console.log('pause:');
G = makeGame(SRC); SV = G.SV;
SV.start(42);
stepN(SV, 20);
const t0 = SV.state().time, w0 = SV.state().weather;
SV.setPaused(true);
stepN(SV, 30);
ok(SV.state().time === t0 && SV.state().weather === w0, 'sky frozen while paused');
SV.setPaused(false);
stepN(SV, 10);
ok(SV.state().time > t0, 'sky resumes with the match');

/* ---------------- 9. match flow regression ---------------- */
console.log('match flow:');
G = makeGame(SRC); SV = G.SV;
SV.start(99);
stepN(SV, 160);                         /* 8 s of match */
s = SV.state();
ok(s.time > 2.5, 'match clock accrued (' + s.time.toFixed(1) + ' s)');
ok(s.alive >= 1 && s.alive <= 24, 'survivor count stays sane (' + s.alive + ' standing)');
ok(s.alive < 24 || (G.els.killfeed && G.els.killfeed.innerHTML.length > 0) || s.time >= 7.9,
   'combat happened (casualties or a kill-feed entry) — or the player survived the whole window');

/* ---------------- 10. negative control A: no stepping, no change ---------------- */
console.log('negative control (idle):');
G = makeGame(SRC); SV = G.SV;
SV.start(42);
const i1 = JSON.stringify(SV.state());
const i2 = JSON.stringify(SV.state());
ok(i1 === i2 && SV.state().time === 0, 'without sim steps the sky and clock do not move');

/* ---------------- 11. negative control B: weather system switched off ---------------- */
console.log('negative control (mutated ENV_ENABLED=false):');
const MUT = SRC.replace('const ENV_ENABLED = true;', 'const ENV_ENABLED = false;');
ok(MUT !== SRC, 'mutation applied to source copy');
{
  const M = makeGame(MUT).SV;
  let allClear = true;
  for (let t = 0; t <= 300; t += 5) {
    const e = M.envAt(stormSeed, t);
    if (e.type !== 'clear' || e.vis !== 1 || e.audio !== 1 || e.storm !== 0 || Math.hypot(e.gustX, e.gustY) !== 0) allClear = false;
  }
  ok(allClear, 'mutated build: the stormiest seed stays clear, calm and full-range for 300 s');
  M.start(stormSeed);
  stepN(M, 200);
  ok(M.state().weather === 'clear' && M.state().audio === 1, 'mutated build: live match never leaves clear');
}

/* ---------------- summary ---------------- */
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
