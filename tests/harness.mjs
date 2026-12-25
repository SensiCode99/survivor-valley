#!/usr/bin/env node
/* =====================================================================
   SURVIVOR VALLEY — headless test harness (no dependencies).

   Run:  node tests/harness.mjs

   Loads the real game script out of index.html into a vm sandbox with
   stubbed DOM/canvas/audio, then drives the actual simulation:
     1. Spawn identity regression      (issue #2 — "cant find where you are")
     2. Pickup once-only regression    (issue #3 — rifle pickup spam)
     3. Per-weapon aim/move regression (issue #4 — shotgun breaks mouse)
     4. Three full driver matches (scripted player vs 23 bots)
     5. One marathon match through all six gas stages
     6. Shotgun buff — 6-shell tube, interruptible shell-by-shell reload
     7. Stats tracker — end-of-match board submission (mocked transport)
     8. Mute + pause — master-gain toggle, persistence, frozen match (issue #10)
     9. Weather & time of day — seeded sky determinism, per-weather effects,
        smooth transitions, live HUD, pause freeze, ENV_ENABLED mutation control
    10. Polish pass — momentum movement build/settle, loot magnet (and its
        arming gate), unarmed-compass render paths

   A test-only export hook is appended to the evaluated source so the
   harness can reach the game's internal state; the shipped index.html
   is never modified.
   ===================================================================== */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'index.html'), 'utf8');
const m = html.match(/<script>([\s\S]*)<\/script>/);
if (!m) { console.error('FAIL: no <script> block found in index.html'); process.exit(1); }

/* ---------------- deterministic RNG ---------------- */
let rngState = 1234567;
function seededRandom(){
  rngState |= 0; rngState = rngState + 0x6D2B79F5 | 0;
  let t = Math.imul(rngState ^ rngState >>> 15, 1 | rngState);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
}

/* ---------------- browser stubs ---------------- */
function makeCtx(){
  const grad = { addColorStop(){} };
  return new Proxy({}, {
    get(t, k){
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k, v){ t[k] = v; return true; }
  });
}
function makeCanvas(){
  return { width: 0, height: 0, getContext: () => makeCtx(), addEventListener(){} };
}
function makeEl(){
  return { classList: { add(){}, remove(){} }, style: {}, textContent: '', innerHTML: '',
           addEventListener(){}, getBoundingClientRect: () => ({ left:0, top:0, width:100, height:100 }) };
}
const elCache = new Map();
const gameCanvas = makeCanvas();
const documentStub = {
  getElementById(id){
    if (id === 'game') return gameCanvas;
    if (!elCache.has(id)) elCache.set(id, makeEl());
    return elCache.get(id);
  },
  createElement: () => makeCanvas(),
  body: { classList: { add(){}, remove(){} } }
};
const sandbox = {
  console, setTimeout, clearTimeout,
  performance: { now: () => simNowMs },
  localStorage: { getItem: () => null, setItem(){} },
  document: documentStub,
  addEventListener(){},
  innerWidth: 1280, innerHeight: 800,
  AudioContext: undefined, webkitAudioContext: undefined,
  requestAnimationFrame: () => 0,
  Math: Object.create(Math, { random: { value: seededRandom } })
};
let simNowMs = 0;
sandbox.window = sandbox;
vm.createContext(sandbox);

const hook = `
;globalThis.__game = {
  get fighters(){ return fighters; }, get player(){ return player; },
  get pickups(){ return pickups; }, get bullets(){ return bullets; },
  get floaters(){ return floaters; }, get spawnT(){ return spawnT; },
  get gameState(){ return gameState; }, get zone(){ return zone; },
  get zoneStage(){ return zoneStage; }, get placement(){ return placement; },
  set placement(v){ placement = v; },
  get kills(){ return kills; }, set kills(v){ kills = v; },
  get paused(){ return paused; }, get pStats(){ return pStats; },
  get envNow(){ return envNow; }, get matchSeed(){ return matchSeed; },
  get matchTime(){ return matchTime; },
  buildEnvTimeline, sampleEnv,
  cam, keys, mouse, WEAPONS, SPAWN_GRACE, sfx,
  resetGame, startGame, step, render, updatePlayer, updatePickups, botThink, attack,
  endGame, loop, togglePause, setPaused
};`;
vm.runInContext(m[1] + hook, sandbox, { filename: 'survivor-valley.js' });
const G = sandbox.__game;
if (!G) { console.error('FAIL: game did not expose its state'); process.exit(1); }

/* ---------------- tiny test kit ---------------- */
let passed = 0, failed = 0;
function check(name, cond, extra){
  if (cond) { passed++; console.log('  ok  ' + name); }
  else { failed++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function section(t){ console.log('\n== ' + t + ' =='); }
const STEP = 1/120;
function sim(seconds){ const n = Math.round(seconds/STEP); for (let i=0;i<n;i++){ simNowMs += STEP*1000; G.step(STEP); } }

/* =====================================================================
   1. Spawn identity (issue #2)
   ===================================================================== */
section('spawn identity — the player is unmissable (issue #2)');
G.startGame();
check('player body colour is the unique ivory no bot rolls',
  G.player.color === '#f5f2e8' && G.fighters.every(f => f.isPlayer || f.color !== '#f5f2e8'));
check('spawn beacon/grace is active at drop', G.spawnT === G.SPAWN_GRACE, 'spawnT=' + G.spawnT);
{
  const bot = G.fighters[1];
  bot.x = G.player.x + 90; bot.y = G.player.y; bot.weapon = 'rifle'; bot.think = 0;
  G.botThink(bot, 0.016);
  check('bots do not target the player during spawn grace', bot.enemy !== G.player);
}
sim(G.SPAWN_GRACE + 0.1);
check('spawn grace expires', G.spawnT === 0, 'spawnT=' + G.spawnT);
{
  const bot = G.fighters[1];
  G.player.alive = true; G.player.hp = 100;   // in case a roamer got lucky during the grace sim
  bot.x = G.player.x + 90; bot.y = G.player.y; bot.think = 0;
  G.botThink(bot, 0.016);
  check('bots may engage once grace ends', bot.enemy === G.player || bot.state === 'fight');
}
{
  G.player.x = 140; G.player.y = 140; G.render(0);
  check('camera clamps at the world corner (player off-centre)',
    G.cam.x === 0 && G.cam.y === 0, `cam=${G.cam.x},${G.cam.y}`);
}

/* =====================================================================
   2. Pickup once-only (issue #3)
   ===================================================================== */
section('pickups fire exactly once — no swap ping-pong (issue #3)');
for (const kind of ['shotgun', 'rifle', 'pistol', 'machete']){
  G.startGame();
  for (const f of G.fighters) if (!f.isPlayer) f.alive = false;   // isolate: no bot may grab the test loot
  const p = G.player;
  p.x = 1300; p.y = 600; p.weapon = kind === 'rifle' ? 'pistol' : 'rifle';  // start armed with something else
  const startWeapon = p.weapon;
  G.pickups.length = 0;
  G.pickups.push({ x: p.x, y: p.y, kind, bob: 0 });          // stand right on the loot
  let swaps = 0, last = p.weapon, toasts = 0;
  const n = Math.round(2/STEP);
  for (let i=0;i<n;i++){
    simNowMs += STEP*1000; G.step(STEP);
    if (p.weapon !== last){ swaps++; last = p.weapon; }
  }
  toasts = G.floaters.filter(f => /!$/.test(f.txt)).length;
  check(`${kind}: exactly one swap in 2s standing on the spot (was: ~240)`,
    swaps === 1 && p.weapon === kind, `swaps=${swaps} weapon=${p.weapon} from=${startWeapon}`);
  check(`${kind}: at most one pickup toast alive`, toasts <= 1, 'toasts=' + toasts);
  check(`${kind}: dropped weapon is still on the ground, grabbable later`,
    G.pickups.some(pk => pk.kind === startWeapon));
}
{
  /* swap-back is allowed — but only after stepping away from your drop */
  G.startGame();
  for (const f of G.fighters) if (!f.isPlayer) f.alive = false;
  const p = G.player;
  p.x = 1300; p.y = 600; p.weapon = 'rifle';
  G.pickups.length = 0;
  G.pickups.push({ x: p.x, y: p.y, kind: 'shotgun', bob: 0 });
  sim(0.3);
  check('swap to shotgun happened', p.weapon === 'shotgun', 'weapon=' + p.weapon);
  p.x += 220; sim(0.8);                       // step well away, let the grab cooldown lapse
  const drop = G.pickups.find(pk => pk.kind === 'rifle');
  check('dropped rifle waits on the ground', !!drop);
  if (drop){ p.x = drop.x; p.y = drop.y; }
  sim(0.3);
  check('walking back over it reclaims the rifle', p.weapon === 'rifle', 'weapon=' + p.weapon);
}
{
  G.startGame();
  for (const f of G.fighters) if (!f.isPlayer) f.alive = false;
  const p = G.player; p.hp = p.maxhp; p.x = 1300; p.y = 600;
  G.pickups.length = 0;
  G.pickups.push({ x: p.x, y: p.y, kind: 'bandage', bob: 0 });
  sim(0.5);
  check('bandage at full HP is not consumed', G.pickups.length === 1 && p.hp === p.maxhp);
  p.hp = 50; sim(0.5);
  check('bandage heals once when hurt', G.pickups.length === 0 && p.hp === 85, 'hp=' + p.hp);
}

/* =====================================================================
   3. Movement + mouse aim identical for every weapon (issue #4)
   ===================================================================== */
section('equip each weapon — movement and mouse aim (issue #4)');
for (const kind of ['fists', 'shotgun', 'rifle', 'pistol', 'machete']){
  for (const [px, py] of [[140,140], [1300,600], [2460,1760]]){
    G.startGame();
    for (const f of G.fighters) if (!f.isPlayer) f.alive = false;   // isolate: nobody shoots the test subject
    const p = G.player;
    p.x = px; p.y = py; p.weapon = kind;
    p.ammo = G.WEAPONS[kind].mag || 0; p.reloadT = 0;   /* direct equip loads the tube, like a pickup does */
    G.render(0);                                   // settle the camera
    G.mouse.x = 900; G.mouse.y = 150; G.mouse.down = false;
    const x0 = p.x;
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    G.keys['d'] = true;                            // run right while aiming
    simNowMs += STEP*1000; G.step(STEP);
    const expected = Math.atan2((G.mouse.y + G.cam.y) - p.y, (G.mouse.x + G.cam.x) - p.x);
    let da = Math.abs(p.angle - expected) % (Math.PI*2);
    if (da > Math.PI) da = Math.PI*2 - da;
    check(`${kind} @${px},${py}: aim matches cursor through the camera`, da < 1e-6, 'err=' + da.toFixed(4));
    check(`${kind} @${px},${py}: WASD movement works`, p.x > x0, `x ${x0} -> ${p.x}`);
    G.keys['d'] = false;
    /* hold the mouse down: firing must not freeze movement or aim */
    G.mouse.down = true;
    const x1 = p.x; G.keys['a'] = true;
    for (let i=0;i<30;i++){ simNowMs += STEP*1000; G.step(STEP); }
    G.keys['a'] = false; G.mouse.down = false;
    check(`${kind} @${px},${py}: still moves while mouse held (firing)`, p.x < x1, `x ${x1} -> ${p.x}`);
    const fired = kind === 'fists' || kind === 'machete' ? (p.swingT > 0 || p.cooldown > 0)
                                                       : (G.bullets.length > 0 || p.cooldown > 0);
    check(`${kind} @${px},${py}: attack fired while mouse held`, fired);
  }
}

/* =====================================================================
   4/5. Driver matches + marathon
   ===================================================================== */
function drivePlayer(){
  const p = G.player; if (!p || !p.alive) return;
  for (const k of Object.keys(G.keys)) G.keys[k] = false;
  let tx = G.zone.x, ty = G.zone.y, e = null, ed = 1e9;
  for (const f of G.fighters){
    if (f === p || !f.alive) continue;
    const d = Math.hypot(f.x - p.x, f.y - p.y);
    if (d < ed){ ed = d; e = f; }
  }
  if (p.weapon === 'fists'){
    let best = null, bd = 1e9;
    for (const pk of G.pickups){
      if (pk.kind === 'bandage') continue;
      const d = Math.hypot(pk.x - p.x, pk.y - p.y);
      if (d < bd){ bd = d; best = pk; }
    }
    if (best){ tx = best.x; ty = best.y; }
  } else if (e && ed < 420){ tx = e.x; ty = e.y; }
  if (Math.abs(tx - p.x) > 12) G.keys[tx > p.x ? 'd' : 'a'] = true;
  if (Math.abs(ty - p.y) > 12) G.keys[ty > p.y ? 's' : 'w'] = true;
  const aim = (e && ed < 460) ? e : { x: tx, y: ty };
  G.mouse.x = aim.x - G.cam.x; G.mouse.y = aim.y - G.cam.y;
  G.mouse.down = !!(e && ed < G.WEAPONS[p.weapon].range + 20);
}
function playMatch(maxMinutes){
  G.startGame();
  const maxSteps = Math.round(maxMinutes*60/STEP);
  let i = 0;
  while (G.gameState === 'playing' && i < maxSteps){
    drivePlayer();
    simNowMs += STEP*1000; G.step(STEP);
    if (i % 30 === 0) G.render(i*STEP);
    i++;
  }
  return { steps: i, state: G.gameState, stage: G.zoneStage, placement: G.placement };
}
section('driver matches — three full games, scripted player');
for (let match = 1; match <= 3; match++){
  rngState = 1000 * match + 77;
  const r = playMatch(12);
  check(`match ${match} ends with a placement`, r.state === 'over' && r.placement >= 1 && r.placement <= 24,
    JSON.stringify(r));
}
section('marathon — one match through all six gas stages');
{
  rngState = 424242;
  const r = playMatch(25);
  check('marathon reaches the final gas stage or a finish',
    r.stage >= 5 || r.state === 'over', JSON.stringify(r));
  check('marathon ends cleanly', r.state === 'over', JSON.stringify(r));
}

/* =====================================================================
   6. Shotgun buff — 6-shell tube, shell-by-shell interruptible reload
   ===================================================================== */
section('shotgun — 6-shell tube, interruptible shell-by-shell reload');
{
  G.startGame();
  for (const f of G.fighters) if (!f.isPlayer) f.alive = false;   // isolate
  const p = G.player;
  p.x = 1300; p.y = 600; p.weapon = 'shotgun';
  p.ammo = G.WEAPONS.shotgun.mag; p.reloadT = 0; p.cooldown = 0;
  G.pickups.length = 0;                       // nothing to swap with mid-test
  for (const k of Object.keys(G.keys)) G.keys[k] = false;
  G.mouse.down = false;                       // the driver matches leave the trigger held — release it
  check('shotgun tube holds 6 shells', G.WEAPONS.shotgun.mag === 6, 'mag=' + G.WEAPONS.shotgun.mag);
  check('shotgun cycle is buffed under the old 0.85s', G.WEAPONS.shotgun.rate < 0.85 && G.WEAPONS.shotgun.rate > 0,
    'rate=' + G.WEAPONS.shotgun.rate);
  /* six shots empty the tube; further trigger pulls cannot fire */
  let shots = 0;
  for (let i = 0; i < 8; i++){
    p.cooldown = 0;
    const before = G.bullets.length;
    G.attack(p);
    if (G.bullets.length > before) shots++;
    G.bullets.length = 0;
  }
  check('exactly 6 shots from a full tube', shots === 6 && p.ammo === 0, `shots=${shots} ammo=${p.ammo}`);
  check('empty tube starts the reload on its own', p.reloadT > 0, 'reloadT=' + p.reloadT);
  /* shells land one at a time */
  sim(G.WEAPONS.shotgun.shellTime + 0.05);
  check('one shell loaded after one shell-time', p.ammo === 1, 'ammo=' + p.ammo);
  sim(G.WEAPONS.shotgun.shellTime + 0.05);
  check('second shell follows — per-shell, not all-at-once', p.ammo === 2, 'ammo=' + p.ammo);
  /* firing mid-reload cancels it and spends a loaded shell */
  p.cooldown = 0;
  const b0 = G.bullets.length;
  G.attack(p);
  check('firing mid-reload shoots what is loaded', G.bullets.length > b0 && p.ammo === 1,
    `bullets=${G.bullets.length} ammo=${p.ammo}`);
  check('firing cancels the reload in progress', p.reloadT === 0, 'reloadT=' + p.reloadT);
  /* left alone after the last shell, the tube refills completely and stops */
  p.cooldown = 0;
  G.attack(p);
  sim(G.WEAPONS.shotgun.shellTime * 8);
  check('tube refills to full and stops', p.ammo === 6 && p.reloadT === 0, `ammo=${p.ammo} reloadT=${p.reloadT}`);
  /* a bot lives by the same rules */
  const bot = G.fighters[1];
  bot.alive = true; bot.weapon = 'shotgun'; bot.ammo = 0; bot.reloadT = 0; bot.cooldown = 0;
  G.attack(bot);
  check('bot with an empty tube reloads instead of firing', bot.reloadT > 0 && G.bullets.length === 0,
    `reloadT=${bot.reloadT} bullets=${G.bullets.length}`);
}

/* =====================================================================
   7. Stats tracker — end-of-match board submission (mocked transport)
   ===================================================================== */
section('stats tracker — end-of-match board submission');
const trkReports = [];   /* every /report payload, parsed, in order */
let trkStatsData = { games: {}, boards: { 'survivor-valley': [] }, members: 1 };
let trkOffline = false;
sandbox.Blob = class { constructor(parts){ this.__parts = parts; } };
sandbox.navigator = { sendBeacon(url, blob){
  if (trkOffline) throw new Error('offline');
  try { trkReports.push(JSON.parse(blob.__parts.join(''))); } catch(e) {}
  return true;
} };
sandbox.fetch = (url, opts) => {
  if (trkOffline) return Promise.reject(new Error('offline'));
  const u = String(url);
  if (u.endsWith('/stats')) return Promise.resolve({ ok: true, json: () => Promise.resolve(trkStatsData) });
  if (u.endsWith('/register')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, name: 'ACE', memberNo: 42 }) });
  if (u.endsWith('/report')){
    try { trkReports.push(JSON.parse(opts.body)); } catch(e) {}
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, rank: 1 }) });
  }
  return Promise.reject(new Error('unexpected url ' + u));
};
/* The base document stub cannot host the initials overlay (its elements
   have no children), so give it a tiny real element tree for this section.
   Canvas creation keeps the original stub — the game bakes sprites with it. */
let trkOverlayEl = null;
function makeRichEl(tag){
  const el = { tagName: (tag || 'div').toUpperCase(), children: [], style: {}, textContent: '',
    innerHTML: '', value: '', disabled: false, parentNode: null, id: '',
    classList: { add(){}, remove(){} },
    setAttribute(k, v){ if (k === 'id') this.id = v; },
    appendChild(c){ c.parentNode = el; el.children.push(c); return c; },
    removeChild(c){ const i = el.children.indexOf(c); if (i >= 0) el.children.splice(i, 1); c.parentNode = null; return c; },
    addEventListener(){}, focus(){},
    getBoundingClientRect: () => ({ left:0, top:0, width:100, height:100 }) };
  return el;
}
const origCreateElement = documentStub.createElement;
documentStub.createElement = (tag) => tag === 'canvas' ? origCreateElement(tag) : makeRichEl(tag);
documentStub.body.appendChild = (el) => { el.parentNode = documentStub.body; if (el.id === 'trkOverlay') trkOverlayEl = el; return el; };
documentStub.body.removeChild = (el) => { el.parentNode = null; if (trkOverlayEl === el) trkOverlayEl = null; return el; };
const origGetElementById = documentStub.getElementById;
documentStub.getElementById = (id) => id === 'trkOverlay' ? trkOverlayEl : origGetElementById(id);

const trkFlushAsync = () => new Promise(r => setTimeout(r, 5));
await (async () => {
  const scoreReports = () => trkReports.filter(r => typeof r.score === 'number');
  const boardPosts = () => trkReports.filter(r => r.board);
  const playReports = () => trkReports.filter(r => r.play === 1);
  function saveOverlayAs(name){
    const row = trkOverlayEl.children[1];
    row.children[0].value = name;
    row.children[1].onclick();
  }

  /* --- a win: play report, placement-first score, initials, board post --- */
  trkReports.length = 0;
  G.startGame();
  check('match start reports a play for survivor-valley',
    playReports().length === 1 && playReports()[0].game === 'survivor-valley',
    JSON.stringify(trkReports));
  G.kills = 5;
  G.endGame(true);
  check('win lands placement #1', G.placement === 1, 'placement=' + G.placement);
  check('win score report is 1000 + 23*25 + 5*50 = 1825, labelled "#1 · 5 kills"',
    scoreReports().length === 1 && scoreReports()[0].game === 'survivor-valley' &&
    scoreReports()[0].score === 1825 && scoreReports()[0].bestLabel === '#1 · 5 kills',
    JSON.stringify(scoreReports()));
  await trkFlushAsync(); await trkFlushAsync();
  check('a qualifying win opens the initials overlay', !!trkOverlayEl);
  if (trkOverlayEl){
    saveOverlayAs(' rich!! ');
    await trkFlushAsync(); await trkFlushAsync();
    const posts = boardPosts();
    check('board post is {game, board:{name, score, label}} with the name normalised',
      posts.length === 1 && posts[0].game === 'survivor-valley' &&
      posts[0].board.name === 'RICH' && posts[0].board.score === 1825 &&
      posts[0].board.label === '#1 · 5 kills',
      JSON.stringify(posts));
  }
  /* --- exactly once: re-ending a finished match submits nothing new --- */
  const settledCount = trkReports.length;
  G.endGame(true); G.endGame(false);
  await trkFlushAsync();
  check('re-ending a finished match submits nothing twice',
    trkReports.length === settledCount && boardPosts().length === 1,
    `reports ${settledCount} -> ${trkReports.length}`);

  /* --- a mid-pack death: its own score, its own board post --- */
  if (trkOverlayEl) documentStub.body.removeChild(trkOverlayEl);   /* the win overlay lingers until its 4.2s timeout */
  trkReports.length = 0;
  G.startGame();
  G.kills = 3; G.placement = 7;
  G.endGame(false);
  check('death score report is 0 + 17*25 + 3*50 = 575, labelled "#7 · 3 kills"',
    scoreReports().length === 1 && scoreReports()[0].score === 575 &&
    scoreReports()[0].bestLabel === '#7 · 3 kills',
    JSON.stringify(scoreReports()));
  await trkFlushAsync(); await trkFlushAsync();
  check('a qualifying death opens the initials overlay', !!trkOverlayEl);
  if (trkOverlayEl){
    saveOverlayAs('val');
    await trkFlushAsync(); await trkFlushAsync();
    const posts = boardPosts();
    check('death board post matches the death score',
      posts.length === 1 && posts[0].board.name === 'VAL' && posts[0].board.score === 575 &&
      posts[0].board.label === '#7 · 3 kills',
      JSON.stringify(posts));
  }

  /* --- a score that cannot crack a full board gets no prompt --- */
  if (trkOverlayEl) documentStub.body.removeChild(trkOverlayEl);
  trkReports.length = 0;
  trkStatsData = { games: {}, members: 1, boards: { 'survivor-valley':
    Array.from({ length: 10 }, (_, i) => ({ name: 'PRO', score: 2000 - i * 10, label: '#1 · 9 kills', ts: 0 })) } };
  G.startGame();
  G.kills = 0; G.placement = 20;
  G.endGame(false);
  await trkFlushAsync(); await trkFlushAsync();
  check('a non-qualifying score is reported but never prompts for initials',
    scoreReports().length === 1 && !trkOverlayEl && boardPosts().length === 0,
    JSON.stringify(trkReports));
  trkStatsData = { games: {}, boards: { 'survivor-valley': [] }, members: 1 };

  /* --- offline / failing transport: the end of the match still lands --- */
  trkOffline = true;
  let threw = false;
  try {
    G.startGame();
    G.kills = 2; G.placement = 9;
    G.endGame(false);
    await trkFlushAsync(); await trkFlushAsync();
  } catch(e){ threw = true; }
  check('a dead tracker never breaks the end of a match', !threw && G.gameState === 'over');
  trkOffline = false;
})();

/* =====================================================================
   8. Mute + pause — the flagship's missing basics (issue #10)
   ===================================================================== */
section('mute + pause — master gain toggle and a frozen match (issue #10)');
/* A fake WebAudio the sfx engine can actually build on: every gain it
   creates is recorded, so the master's level is directly observable. */
class FakeGainNode {
  constructor(){ this.gain = { value: 0,
    setValueAtTime(v){ this.value = v; },
    setTargetAtTime(v){ this.value = v; },
    exponentialRampToValueAtTime(v){ this.value = v; } }; }
  connect(){}
}
class FakeAudioContext {
  constructor(){ this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100;
    this.destination = {}; this.gains = []; FakeAudioContext.instances.push(this); }
  createGain(){ const g = new FakeGainNode(); this.gains.push(g); return g; }
  createBuffer(ch, len){ return { getChannelData: () => new Float32Array(Math.min(len, 22050)) }; }
  createOscillator(){ return { type: '', frequency: { setValueAtTime(){}, exponentialRampToValueAtTime(){} },
    connect(){}, start(){}, stop(){} }; }
  createBufferSource(){ return { buffer: null, loop: false, playbackRate: { value: 1 },
    connect(){}, start(){}, stop(){} }; }
  createBiquadFilter(){ return { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect(){} }; }
  createStereoPanner(){ return { pan: { value: 0 }, connect(){} }; }
  resume(){ this.state = 'running'; return Promise.resolve(); }
}
FakeAudioContext.instances = [];
sandbox.AudioContext = FakeAudioContext;
/* a localStorage that actually remembers, so persistence is observable */
const lsStore = {};
sandbox.localStorage = {
  getItem: k => (Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null),
  setItem: (k, v) => { lsStore[k] = String(v); }
};
/* a pause overlay element whose classes can be inspected */
const pauseClasses = new Set(['hidden']);
elCache.set('pauseScreen', { classList: {
    add(c){ pauseClasses.add(c); }, remove(c){ pauseClasses.delete(c); } },
  style: {}, textContent: '', innerHTML: '', addEventListener(){},
  getBoundingClientRect: () => ({ left:0, top:0, width:100, height:100 }) });

await (async () => {
  /* --- pause is a no-op outside a live match --- */
  check('togglePause with no match running changes nothing',
    G.gameState !== 'playing' && (G.togglePause(), G.paused === false));

  /* --- mute: the master gain follows the toggle, the choice persists --- */
  check('game starts unmuted', G.sfx.muted() === false);
  G.startGame();   /* the start gesture is what builds the audio context */
  const ac = FakeAudioContext.instances[FakeAudioContext.instances.length - 1];
  check('starting a match builds the audio context and its master gain', !!ac && ac.gains.length >= 1);
  const master = ac ? ac.gains[0] : null;
  check('master gain sits at the house level (0.42) while unmuted',
    !!master && master.gain.value === 0.42, master ? 'gain=' + master.gain.value : 'no master');
  G.sfx.setMuted(true);
  check('muting drops the master gain to 0',
    !!master && master.gain.value === 0 && G.sfx.muted() === true,
    master ? 'gain=' + master.gain.value : 'no master');
  check('the mute choice is persisted', lsStore['sv_muted'] === '1', JSON.stringify(lsStore));
  G.sfx.toggleMuted();
  check('unmuting restores the master gain',
    !!master && master.gain.value === 0.42 && G.sfx.muted() === false,
    master ? 'gain=' + master.gain.value : 'no master');
  check('the unmute is persisted too', lsStore['sv_muted'] === '0', JSON.stringify(lsStore));

  /* --- a fresh boot with the setting saved starts muted --- */
  {
    const sb2 = {
      console, setTimeout, clearTimeout,
      performance: sandbox.performance,
      localStorage: { getItem: k => (k === 'sv_muted' ? '1' : null), setItem(){} },
      document: documentStub,
      addEventListener(){},
      innerWidth: 1280, innerHeight: 800,
      AudioContext: FakeAudioContext, webkitAudioContext: undefined,
      requestAnimationFrame: () => 0,
      Math: sandbox.Math
    };
    sb2.window = sb2;
    vm.createContext(sb2);
    vm.runInContext(m[1] + ';globalThis.__sfx = sfx;', sb2, { filename: 'survivor-valley-boot.js' });
    sb2.__sfx.unlock();
    const ac2 = FakeAudioContext.instances[FakeAudioContext.instances.length - 1];
    check('a fresh page load with sv_muted saved starts muted',
      sb2.__sfx.muted() === true && !!ac2 && ac2.gains[0].gain.value === 0,
      ac2 ? 'gain=' + ac2.gains[0].gain.value : 'no ctx');
  }

  /* --- pause: the whole simulation holds still --- */
  const snap = () => JSON.stringify({ px: G.player.x, py: G.player.y,
    bx: G.fighters[1].x, by: G.fighters[1].y, zt: G.zone.timer, pt: G.pStats.time });
  G.loop(1000); G.loop(1100);            /* a tenth of a second of real play, through the actual loop */
  const before = snap();
  G.togglePause();
  check('pausing flags the pause and shows the overlay',
    G.paused === true && !pauseClasses.has('hidden'));
  G.loop(2000); G.loop(3500); G.loop(9000);
  check('a paused match does not move — player, bots, gas timer, play clock all frozen',
    snap() === before, `before=${before} after=${snap()}`);
  G.togglePause();
  check('resuming clears the pause and hides the overlay',
    G.paused === false && pauseClasses.has('hidden'));
  G.loop(9100);
  check('a resumed match runs again', snap() !== before);

  /* --- reporting survives a pause: the end still lands exactly once --- */
  const scoreCount = () => trkReports.filter(r => typeof r.score === 'number').length;
  const sc0 = scoreCount();
  G.togglePause(); G.togglePause();      /* pause and resume right before the end */
  G.endGame(true);
  check('a match ended after pausing still reports its score exactly once',
    scoreCount() === sc0 + 1, `scores ${sc0} -> ${scoreCount()}`);
  check('pause stays off once the match is over', G.paused === false);
})();

/* =====================================================================
   9. Weather & time of day — the seeded sky
   ===================================================================== */
section('weather & time of day — seeded sky, real effects, smooth transitions');
{
  const tlOf = seed => G.buildEnvTimeline(seed);
  const at = (seed, t) => G.sampleEnv(tlOf(seed), t);
  const findSeed = pred => { for (let s = 1; s < 3000; s++) if (pred(tlOf(s))) return s; return -1; };
  const clearSeed = findSeed(tl => tl[0].type === 'clear');
  const rainSeed  = findSeed(tl => tl[0].type === 'rain');
  const fogSeed   = findSeed(tl => tl[0].type === 'fog');
  const stormSeed = findSeed(tl => tl[0].type === 'storm');
  const changeSeed = findSeed(tl => new Set(tl.slice(0, 8).map(x => x.type)).size >= 2);
  check('seed hunt finds all four opening weathers',
    clearSeed > 0 && rainSeed > 0 && fogSeed > 0 && stormSeed > 0,
    `clear=${clearSeed} rain=${rainSeed} fog=${fogSeed} storm=${stormSeed}`);

  /* determinism: the sky is a pure function of (seed, match time) */
  for (const seed of [7, 42, 1999]) {
    const a = [], b = [];
    for (let t = 0; t <= 300; t += 5) { a.push(JSON.stringify(at(seed, t))); b.push(JSON.stringify(at(seed, t))); }
    check(`seed ${seed}: sampling the sky twice gives identical weather, t=0..300`, a.join('|') === b.join('|'));
    check(`seed ${seed}: timeline rebuilds identically`,
      JSON.stringify(tlOf(seed)) === JSON.stringify(tlOf(seed)));
  }
  check('different seeds roll different skies (7 vs 8)',
    JSON.stringify(tlOf(7)) !== JSON.stringify(tlOf(8)));

  /* smoothness: crossfaded transitions — no channel ever pops */
  {
    let prev = at(changeSeed, 0), maxVis = 0, maxAudio = 0, maxSight = 0, nan = false;
    for (let t = 0.25; t <= 320; t += 0.25) {
      const e = at(changeSeed, t);
      for (const k of ['rain','fog','storm','vis','audio','sight','hour','daylight','gustX','gustY','flash'])
        if (!isFinite(e[k])) nan = true;
      maxVis = Math.max(maxVis, Math.abs(e.vis - prev.vis));
      maxAudio = Math.max(maxAudio, Math.abs(e.audio - prev.audio));
      maxSight = Math.max(maxSight, Math.abs(e.sight - prev.sight));
      prev = e;
    }
    check('no NaN/Infinity anywhere in a 320 s sky sweep', !nan);
    check('visibility never pops', maxVis <= 0.032, 'max step ' + maxVis.toFixed(4) + ' per 0.25 s');
    check('audio range never pops', maxAudio <= 0.037, 'max step ' + maxAudio.toFixed(4) + ' per 0.25 s');
    check('combined sight range never pops', maxSight <= 0.042, 'max step ' + maxSight.toFixed(4) + ' per 0.25 s');
  }

  /* each weather's mechanical effect, present in the sampled sim state */
  {
    const c = at(clearSeed, 1), r = at(rainSeed, 1), f = at(fogSeed, 1), st = at(stormSeed, 1);
    check('clear: full sight, full hearing, no weather channels',
      c.vis === 1 && c.audio === 1 && c.rain === 0 && c.fog === 0 && c.storm === 0);
    check('rain: gunfire hearing range scaled to 0.55, sight to 0.86',
      Math.abs(r.audio - 0.55) < 1e-9 && Math.abs(r.vis - 0.86) < 1e-9 && Math.abs(r.rain - 1) < 1e-9);
    check('fog: sightlines scaled to 0.52',
      Math.abs(f.vis - 0.52) < 1e-9 && Math.abs(f.fog - 1) < 1e-9);
    check('storm: hearing scaled to 0.45, storm channel at full strength',
      Math.abs(st.audio - 0.45) < 1e-9 && Math.abs(st.storm - 1) < 1e-9 && Math.abs(st.rain - 1) < 1e-9);
    check('sight ranges order fog < storm < rain < clear at the same clock time',
      f.sight < st.sight && st.sight < r.sight && r.sight < c.sight);
    const seg = tlOf(stormSeed)[0];
    let maxGust = 0, maxFlash = 0;
    for (let t = 0; t < seg.dur; t += 0.05) {
      const e = at(stormSeed, t);
      maxGust = Math.max(maxGust, Math.hypot(e.gustX, e.gustY));
      maxFlash = Math.max(maxFlash, e.flash);
    }
    check('storm gusts reach shove strength', maxGust > 20, 'peak ' + maxGust.toFixed(1) + ' px/s');
    check('storm lightning fires inside the opening segment', maxFlash > 0.5, 'peak ' + maxFlash.toFixed(2));
    check('rain has no gusts — gusts are storm-only', Math.hypot(at(rainSeed, 5).gustX, at(rainSeed, 5).gustY) === 0);
  }

  /* time of day: opens at dawn, advances steadily, night sees less */
  {
    check('matches open at dawn (06:24)', Math.abs(at(7, 0).hour - 6.4) < 1e-9);
    let mono = true;
    for (let t = 0; t < 280; t += 2.5)
      if (Math.abs(((at(7, t + 2.5).hour - at(7, t).hour) + 24) % 24 - 0.2) > 1e-6) mono = false;
    check('clock advances monotonically at a steady rate (mod 24h)', mono);
    check('dawn light is partial at the drop', at(7, 0).daylight > 0.4 && at(7, 0).daylight < 0.75,
      'daylight=' + at(7, 0).daylight.toFixed(2));
    check('full daylight by midday (t=70 s)', Math.abs(at(7, 70).daylight - 1) < 1e-9);
    check('night floor (moonlight) late in a long match (t=200 s)', Math.abs(at(7, 200).daylight - 0.12) < 1e-9);
    check('the same weather sees less at night than at midday', at(7, 200).sight < at(7, 70).sight);
  }

  /* live integration: the running match and the HUD wear the sky */
  G.startGame();
  G.resetGame(fogSeed);
  check('resetGame records the match seed', G.matchSeed === fogSeed, 'seed=' + G.matchSeed);
  sim(2);
  check('live match is in fog', G.envNow.type === 'fog', 'type=' + G.envNow.type);
  check('live sight range is fog-shrunk', G.envNow.sight < 0.6, 'sight=' + G.envNow.sight.toFixed(2));
  check('HUD shows the weather', documentStub.getElementById('wxNow').textContent.includes('Fog'),
    documentStub.getElementById('wxNow').textContent);
  check('HUD shows the time of day', documentStub.getElementById('todNow').textContent.includes('Dawn'),
    documentStub.getElementById('todNow').textContent);
  G.resetGame(stormSeed);
  let gustSeen = 0;
  for (let i = 0; i < 600 && gustSeen <= 5; i++){ G.step(STEP); gustSeen = Math.max(gustSeen, Math.hypot(G.envNow.gustX, G.envNow.gustY)); }
  check('live storm produces gust drift in the sim', gustSeen > 5, gustSeen.toFixed(1) + ' px/s');

  /* the sky freezes with the pause and resumes with the match */
  G.startGame();
  G.resetGame(42);
  /* the loop clock is shared across sections and only moves forward —
     this section's timestamps continue past the pause section's */
  G.loop(20000); G.loop(20100);                  /* prime the loop clock, then 0.1 s of play */
  const mt1 = G.matchTime, sky1 = JSON.stringify(G.envNow);
  check('match clock runs through the real loop', mt1 > 0, 't=' + mt1);
  G.setPaused(true);
  G.loop(21000); G.loop(22000); G.loop(29000);
  check('sky and match clock frozen while paused', G.matchTime === mt1 && JSON.stringify(G.envNow) === sky1);
  G.setPaused(false);
  G.loop(29200);
  check('sky resumes with the match', G.matchTime > mt1);

  /* negative control A: without sim steps, nothing about the sky moves */
  G.resetGame(42);
  const idle1 = JSON.stringify(G.envNow);
  check('idle: no steps, no sky change, clock at 0',
    JSON.stringify(G.envNow) === idle1 && G.matchTime === 0);

  /* negative control B: the weather system switched off in a source copy */
  const MUT = m[1].replace('const ENV_ENABLED = true;', 'const ENV_ENABLED = false;');
  check('mutation applied to source copy', MUT !== m[1]);
  {
    const sb2 = {
      console, setTimeout, clearTimeout,
      performance: sandbox.performance,
      localStorage: sandbox.localStorage,
      document: documentStub,
      addEventListener(){},
      innerWidth: 1280, innerHeight: 800,
      AudioContext: undefined, webkitAudioContext: undefined,
      requestAnimationFrame: () => 0,
      Math: sandbox.Math
    };
    sb2.window = sb2;
    vm.createContext(sb2);
    vm.runInContext(MUT + hook, sb2, { filename: 'survivor-valley-mut.js' });
    const G2 = sb2.__game;
    let allClear = true;
    for (let t = 0; t <= 300; t += 5) {
      const e = G2.sampleEnv(G2.buildEnvTimeline(stormSeed), t);
      if (e.type !== 'clear' || e.vis !== 1 || e.audio !== 1 || e.storm !== 0 || Math.hypot(e.gustX, e.gustY) !== 0) allClear = false;
    }
    check('mutated build: the stormiest seed stays clear, calm and full-range for 300 s', allClear);
    G2.startGame();
    G2.resetGame(stormSeed);
    for (let i = 0; i < 200; i++) G2.step(STEP);
    check('mutated build: live match never leaves clear', G2.envNow.type === 'clear' && G2.envNow.audio === 1);
  }
}

/* =====================================================================
   10. Polish pass — momentum movement, loot magnet, unarmed compass
   ===================================================================== */
section('polish pass — momentum, magnet and compass');
{
  G.startGame();
  for (const f of G.fighters) if (!f.isPlayer) f.alive = false;   // isolate the test subject
  const p = G.player;
  p.x = 1300; p.y = 600; p.vx = 0; p.vy = 0;
  for (const k of Object.keys(G.keys)) G.keys[k] = false;
  /* momentum: velocity builds toward full speed instead of teleporting */
  G.keys['d'] = true;
  sim(0.02);
  check('momentum: velocity builds, not instant', p.vx > 0 && p.vx < 200, 'vx=' + p.vx.toFixed(1));
  sim(0.3);
  check('momentum: reaches full run speed', Math.abs(p.vx - 235) < 2, 'vx=' + p.vx.toFixed(1));
  G.keys['d'] = false;
  sim(0.3);
  check('momentum: settles to a stop when input ends', Math.hypot(p.vx, p.vy) < 1, 'v=' + Math.hypot(p.vx, p.vy).toFixed(2));
  /* loot magnet: a weapon 55 px away slides in and is scooped hands-free */
  p.weapon = 'fists'; p.x = 1300; p.y = 600; p.vx = 0; p.vy = 0;
  G.pickups.length = 0;
  G.pickups.push({ x: p.x + 55, y: p.y, kind: 'rifle', bob: 0 });
  sim(0.6);
  check('loot magnet: nearby weapon scooped without pixel-hunting', p.weapon === 'rifle', 'weapon=' + p.weapon);
  /* the magnet respects the arming rule: fresh loot stays put until armed */
  G.pickups.length = 0;
  p.weapon = 'fists';
  const armed = { x: p.x + 55, y: p.y, kind: 'pistol', bob: 0, armT: 5 };
  G.pickups.push(armed);
  sim(0.3);
  check('loot magnet: un-armed loot is not pulled', Math.hypot(armed.x - p.x, armed.y - p.y) > 50 && p.weapon === 'fists');
  /* compass: rendering an unarmed player with off-screen loot never throws,
     and retires quietly once armed (both paths exercised headlessly) */
  G.pickups.length = 0;
  G.pickups.push({ x: 100, y: 100, kind: 'shotgun', bob: 0 });
  let threw = false;
  try { G.render(0.5); } catch (e) { threw = true; }
  check('unarmed compass renders clean with off-screen loot', !threw);
  p.weapon = 'shotgun';
  threw = false;
  try { G.render(0.6); } catch (e) { threw = true; }
  check('compass retired once armed — render still clean', !threw);
}

section('spawn weapon guarantee — never a bare-handed first minute');
{
  /* across many drops, a Pistol or Machete always lands within ~1 screen
     (400px) of the player's spawn — the first fight never waits on luck */
  let allNear = true, allKinds = true, worst = 0;
  for (let i = 0; i < 25; i++){
    G.resetGame();
    const p = G.player;
    let best = Infinity;
    for (const pk of G.pickups){
      if (pk.kind === 'bandage') continue;
      best = Math.min(best, Math.hypot(pk.x - p.x, pk.y - p.y));
    }
    worst = Math.max(worst, best);
    if (!(best <= 400)) allNear = false;
    const near = G.pickups.filter(pk => Math.hypot(pk.x - p.x, pk.y - p.y) <= 400);
    if (!near.some(pk => pk.kind === 'pistol' || pk.kind === 'machete')) allKinds = false;
  }
  check('a weapon lands within 400px of spawn on every drop', allNear, 'worst=' + worst.toFixed(0));
  check('the near weapon is a Pistol or Machete', allKinds);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
