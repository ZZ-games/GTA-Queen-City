import { THREE, G, $, scene, camera, renderer, render, updateSky, setQuality, resize, checkResize, IS_TOUCH, QUALITY, rand, rint, pick, clamp, hypot, grade } from './core.js';
// tiny event bus used by every module
const _ev = {}; G.events = { on(n, f) { (_ev[n] = _ev[n] || []).push(f); }, off(n, f) { _ev[n] = (_ev[n] || []).filter(x => x !== f); }, emit(n, d) { for (const f of _ev[n] || []) f(d); } };

import { W, buildWorld, updateWorld, groundY } from './world.js';
import { loadAssets } from './assets.js';
import { initFx, initTracers, updateFx } from './fx.js';
import { tickHumans } from './human.js';
import { cars, Car, carCollisions, manageTraffic, spawnParked, buildTrain, updateTrain } from './vehicles.js';
import { peds, managePeds, scareAround } from './actors.js';
import { castShot, WEAPONS, ORDER, updateProjectiles, updatePickups, handleExplosion, spawnPickup } from './weapons.js';
import { Player } from './player.js';
import { POL, crime, setWanted, updatePolice, arrestTick, clearPolice, damageHeli } from './police.js';
import { I, initInput, readKeys, endFrame, took } from './input.js';
import { HUD, buildMapCanvas, initHUD, updateHUD, toast, help, banner, bigText, radioText, drawFullMap, prompt, noteFired, mapToWorld, showKbHelp } from './hud.js';
import { FR, updateFreeRoam, failJob, setWaypoint, carValue, noteSold, save, load, applySave, addServiceBlips } from './freeroam.js';
import { initAudio, sfx, cycleRadio, setEngine, setRadio } from './audio.js';
import { toggleSandbox, toggleWheel, ui } from './ui.js';

const canvas = $('c');
let player;

// ---------------- boot ----------------
async function boot() {
  const bar = $('loadbar'), msg = $('loadmsg');
  const step = (t, p) => new Promise(r => { msg.textContent = t; bar.style.width = (p * 100) + '%'; setTimeout(r, 30); });
  let q = 'medium'; try { q = localStorage.getItem('qc_quality') || (IS_TOUCH ? 'medium' : 'high'); } catch (e) { }
  setQuality(q);
  await step('Loading vehicles & weapons…', 0.05);
  await loadAssets(p => { bar.style.width = (5 + p * 30) + '%'; });
  await step('Building Uptown Charlotte from map data…', 0.4);
  buildWorld(); G.T = W.T;
  await step('Planting the tree canopy…', 0.7);
  initFx(); initTracers(); buildMapCanvas(); initHUD(); buildTrain();
  await step('Waking up the city…', 0.85);
  const sp = W.pois.transit;
  player = new Player(sp.x + 2, sp.z + 12);
  for (let i = 0; i < 40; i++) spawnParked();
  initInput(canvas);
  updateSky(player.pos()); resize();
  await step('Ready', 1);
  $('loading').style.display = 'none'; $('title').classList.add('show');
  const saved = load();
  $('btnContinue').style.display = saved ? 'block' : 'none';
  $('btnContinue').onclick = () => startGame(saved);
  $('btnNew').onclick = () => startGame(null);
  // settings in title and pause menus
  for (const b of document.querySelectorAll('[data-q]')) b.onclick = () => { setQuality(b.dataset.q); markQ(); };
  markQ();
  requestAnimationFrame(frame);
}
function markQ() { for (const b of document.querySelectorAll('[data-q]')) b.classList.toggle('sel', b.dataset.q === G.qualityName); }
function startGame(saved) {
  initAudio(); $('title').classList.remove('show'); document.body.classList.add('ingame'); G.started = true; G.paused = false;
  addServiceBlips();
  if (saved) { applySave(saved); player.respawn(W.pois.safehouse.door); toast('Welcome back to the Queen City', 3); }
  else {
    try { localStorage.removeItem('qc_free'); } catch (e) { }
    player.money = 1500; player.give('pistol', 60);
    const st = W.pois.stadium; player.respawn({ x: st.x + 20, z: 489 }); player.cam.yaw = Math.PI; player.cam.pitch = 0.12; player.h = 0;
    banner('WELCOME TO THE QUEEN CITY', 'Bank of America Stadium · Uptown Charlotte', '#ffffff', 5);
  }
  if (!IS_TOUCH) try { canvas.requestPointerLock(); } catch (e) { }
  if (I.kb || !IS_TOUCH) showKbHelp();
}
// ---------------- crime & event wiring ----------------
const witnesses = (x, z, r) => peds.some(p => !p.dead && p.kind === 'ped' && hypot(p.x - x, p.z - z) < r);
const copNear = (x, z, r) => peds.some(p => p.copUnit && !p.dead && hypot(p.x - x, p.z - z) < r) || cars.some(c => c.type === 'police' && c.driver && hypot(c.x - x, c.z - z) < r);
let lastShotCrime = -99;
G.events.on('gunfire', e => {
  scareAround(e.x, e.z, 45);
  if (e.src !== player) return;
  noteFired();
  if (copNear(e.x, e.z, 60)) crime(3);
  else if (G.time - lastShotCrime > 8 && witnesses(e.x, e.z, 35)) { lastShotCrime = G.time; crime(1); }
});
G.events.on('loud', e => scareAround(e.x, e.z, 60));
G.events.on('explosion', e => { handleExplosion(e); if (e.src === player && (witnesses(e.x, e.z, 50) || copNear(e.x, e.z, 80))) crime(4); });
G.events.on('death', ({ a, src }) => {
  if (src !== player && !(src && src.driver === 'player')) return;
  if (a.kind === 'cop') crime(8);
  else if (a.kind === 'ped' && (witnesses(a.x, a.z, 40) || copNear(a.x, a.z, 70))) crime(3);
  else if (a.kind === 'enemy' && copNear(a.x, a.z, 50)) crime(2);
});
G.events.on('pedHurt', a => { if (a.kind === 'cop') crime(4); });
G.events.on('carjack', c => { if (witnesses(c.x, c.z, 25) || copNear(c.x, c.z, 50)) crime(1.5); });
G.events.on('crime', e => crime(e.heat));
G.events.on('carHit', ({ a, b, rv }) => { const o = a.driver === 'player' ? b : a; if (o.type === 'police' && o.driver && rv > 6) crime(3); });
G.events.on('arrestAttempt', () => arrestTick(1 / 60));
G.events.on('wanted', n => { if (n > 0) sfx('blip'); });
G.events.on('evaded', () => { toast('You lost the cops.'); });
G.events.on('toast', t => toast(t));
G.events.on('kbmode', () => { if (G.started) showKbHelp(); });
G.events.on('cash', a => toast('+$' + a, 1.2));
// cop car destroyed by the player
const origExplode = Car.prototype.explode;
Car.prototype.explode = function () { const was = this.wreck; origExplode.call(this); if (!was && this.type === 'police' && this.lastAttacker === player) crime(8); };
// heli can be shot: register as extra target for hitscan
G.extraTargets = G.extraTargets || [];

let deadT = 0, deathKind = '';
G.events.on('playerDied', () => { if (player.dead) return; player.dead = true; deathKind = 'WASTED'; deadT = 4.5; sfx('wasted'); if (player.car) { player.car.driver = null; player.car = null; player.root.visible = true; } setEngine(false, 0, 0); });
G.events.on('busted', () => { if (player.dead) return; player.dead = true; deathKind = 'BUSTED'; deadT = 4; sfx('fail'); player.human.pose(0, { hands: true }); });
function finishDeath() {
  bigText('');
  const fee = Math.min(player.money, deathKind === 'WASTED' ? 100 + Math.round(player.money * 0.04) : 250 + Math.round(player.money * 0.06));
  player.money -= fee;
  const at = deathKind === 'WASTED' ? W.pois.hospital.door : W.pois.police.door;
  failJob(null);
  setWanted(0); clearPolice(true);
  player.respawn(at);
  if (deathKind === 'BUSTED') { for (const w of ORDER) if (player.weapons[w] && w !== 'fists') player.weapons[w].ammo = Math.floor(player.weapons[w].ammo * 0.5); }
  toast(deathKind === 'WASTED' ? `Hospital bill: $${fee}` : `Bail & fines: $${fee}`, 4);
  grade.flash = 0;
}

// ---------------- free-roam services: gun shop, body shop, safehouse ----------------
let svcCool = 0;
function services(dt) {
  svcCool -= dt; if (svcCool > 0 || G.cutscene || player.dead) return;
  const p = player.pos();
  const near = (id, r) => { const d = W.pois[id]?.door || W.pois[id]; return d && hypot(p.x - d.x, p.z - d.z) < r; };
  if (!player.car && near('guns', 3)) { prompt('F', 'Shop at Lock & Load'); if (took('enter')) { openShop(); svcCool = 1; } }
  else if (player.car && near('shop', 8)) {
    const c = player.car, damaged = c.hp < c.spec.hp * 0.95 || G.wanted > 0, v = carValue(c);
    if (damaged || c.type === 'police' || !v) { prompt('H', G.wanted > 0 ? 'Respray & lose the cops — $200' : 'Repair & respray — $200'); if (took('horn')) { respray(); svcCool = 2; } }
    else { prompt('H', `Sell this ${c.spec.name} — $${v.toLocaleString()}`); if (took('horn')) { sellCar(c, v); svcCool = 2; } }
  }
  else if (!player.car && near('safehouse', 3)) { prompt('F', 'Save game'); if (took('enter')) { save(); player.hp = 100; toast('Game saved', 2.5); svcCool = 2; } }
}
function sellCar(c, v) {
  player.getOut(); player.money += v; noteSold(v); c.remove(); banner('CAR SOLD', '+$' + v.toLocaleString(), '#3fd17a', 3); sfx('cash'); save();
}
function respray() {
  const c = player.car;
  if (player.money < 200) { toast('Body work costs $200.'); return; }
  player.money -= 200; c.hp = c.spec.hp; c.burn = 0; c.mat.userData.u.uDirt.value = 0;
  const col = new THREE.Color().setHSL(Math.random(), rand(0.4, 0.8), rand(0.25, 0.55)); c.mat.userData.u.uPaint.value.copy(col); c.mat.userData.u.uPaint2.value.copy(col);
  if (G.wanted > 0 && !copNear(c.x, c.z, 70)) { setWanted(0); toast('Fresh paint. The cops lost your description.', 3.5); } else toast('Repaired & resprayed: -$200', 3);
  sfx('cash');
}
function openShop() {
  G.menu = true; if (document.pointerLockElement) document.exitPointerLock();
  const list = $('shoplist'); list.innerHTML = '';
  const row = (label, price, fn, dis) => { const b = document.createElement('button'); b.className = 'shoprow'; b.innerHTML = `<span>${label}</span><b>$${price.toLocaleString()}</b>`; b.disabled = !!dis; b.onclick = () => { if (player.money < price) { toast('Not enough cash.'); return; } player.money -= price; fn(); sfx('cash'); openShop(); }; list.appendChild(b); };
  row('Body Armor', 500, () => { player.armor = 100; }, player.armor >= 100);
  for (const w of ORDER) {
    const d = WEAPONS[w]; if (w === 'fists') continue;
    if (!player.weapons[w]) row(d.name, d.price, () => player.give(w, d.ammoPack));
    else if (!d.melee) row(`${d.name} ammo ×${d.ammoPack}`, d.ammoPrice, () => player.give(w, d.ammoPack));
  }
  $('shop').classList.add('show');
}
$('shopclose').onclick = () => { $('shop').classList.remove('show'); G.menu = false; if (!IS_TOUCH) try { canvas.requestPointerLock(); } catch (e) { } };

// ---------------- pause menu ----------------
function pause() {
  if (G.paused || !G.started) return;
  G.paused = true; $('pause').classList.add('show'); drawFullMap($('fullmap'));
  const st = FR.stats;
  $('brief').innerHTML = `<h3>Queen City</h3><p>Cash <b>$${player.money.toLocaleString()}</b> · Jobs done <b>${st.jobs}</b> · Cars sold <b>${st.sold}</b> · Earned <b>$${st.earned.toLocaleString()}</b></p>
    <p class="dim">Green <b>$</b> blips are street jobs. Sell clean cars at Tasha's Body Shop (B), buy gear at Lock &amp; Load (G), save at the Safehouse (S). Tap the map to set a waypoint.</p>`;
  if (document.pointerLockElement) document.exitPointerLock();
  setEngine(false, 0, 0);
}
function resume() { G.paused = false; $('pause').classList.remove('show'); if (!IS_TOUCH) try { canvas.requestPointerLock(); } catch (e) { } }
$('btnResume').onclick = resume;
$('btnSave').onclick = () => { save(); toast('Game saved.'); };
for (const t of document.querySelectorAll('[data-tab]')) t.onclick = () => { for (const x of document.querySelectorAll('[data-tab]')) x.classList.toggle('sel', x === t); for (const p of document.querySelectorAll('.tabpane')) p.style.display = p.id === 'tab-' + t.dataset.tab ? 'block' : 'none'; if (t.dataset.tab === 'map') drawFullMap($('fullmap')); };
$('touchPause') && ($('touchPause').onclick = () => pause());
$('touchMenu') && ($('touchMenu').onclick = (e) => { e.stopPropagation(); toggleSandbox(); });
$('fullmap').addEventListener('pointerdown', e => { const cv = $('fullmap'), r = cv.getBoundingClientRect(); const w = mapToWorld((e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height); if (!w) return; if (FR.waypoint && hypot(FR.waypoint.x - w.x, FR.waypoint.z - w.z) < 40) setWaypoint(null); else setWaypoint(w.x, w.z); drawFullMap(cv); });

// ---------------- main loop ----------------
let last = performance.now(), fpsAcc = 0, fpsN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  checkResize();
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { G.fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    if (G.started && !G.paused && !G.cutscene) { G.slow = G.fps < 24 ? (G.slow || 0) + 1 : 0;
      if (G.slow >= 6 && G.qualityName !== 'low') { const nq = G.qualityName === 'high' ? 'medium' : 'low'; setQuality(nq); markQ(); toast('Graphics lowered to ' + nq.toUpperCase() + ' for smoother play', 3); G.slow = 0; } } }
  if (G.started && !G.paused) {
    if (took('wheel') || took('weapon')) toggleWheel();
    if (took('sandbox')) toggleSandbox();
  }
  if (G.cheats && G.cheats.slowmo) dt *= 0.4;
  if (G.started && !G.paused && !G.menu) {
    if (took('pause')) { if (!G.cutscene) { pause(); endFrame(); render(); return; } else I.pressed.add('skip'); }
    if (took('map')) { pause(); document.querySelector('[data-tab=map]').click(); }
    if (player.dead) { dt *= 0.35; deadT -= dt / 0.35; bigText(deathKind, deathKind === 'WASTED' ? '#d93a3a' : '#e8e8e8'); grade.flash = Math.min(0.35, (4.5 - deadT) * 0.12); grade.flashCol.setRGB(0.15, 0.15, 0.15); if (deadT <= 0) finishDeath(); }
    G.time += dt; G.dt = dt; if (!G.cheats.freezeTime) G.hour = (G.hour + dt * G.daySpeed) % 24;
    readKeys(); tickHumans(dt);
    if (took('radio') && player.car) radioText(cycleRadio());
    player.update(dt);
    for (const c of cars.slice()) c.update(dt);
    carCollisions();
    for (const a of peds.slice()) a.update(dt);
    updatePolice(dt);
    updateProjectiles(dt); updatePickups(dt, G.time);
    if (G.cutscene) G.cutscene.tick(dt);
    updateFreeRoam(dt); services(dt);
    updateTrain(dt);
    const p = player.pos();
    manageTraffic(dt, p.x, p.z); managePeds(dt, p.x, p.z);
    if (!player.car && G.radioWasOn !== undefined) { }
    if (!player.car && I.pressed) { }
  } else if (G.paused) {
    if (took('pause')) resume();
  }
  if (W.ready) {
    updateWorld(G.dt || 0); updateFx(G.paused ? 0 : (G.dt || 0));
    updateSky(player ? player.pos() : { x: 0, z: 0 });
    if (!G.started && player) { // title screen orbit around the skyline
      const t = now / 1000 * 0.05, c = W.pois.crown; camera.position.set(c.x + Math.cos(t) * 520, 140, c.z + Math.sin(t) * 520); camera.lookAt(c.x, 110, c.z);
    }
    if (G.started && player && !player.car && !G.paused && G.radioOff !== true && false) { }
    if (G.started) updateHUD(G.dt || 0);
    render();
  }
  if (player && !player.car) { /* radio stops when on foot */ if (G._radioCar) { setRadio(0); G._radioCar = false; } } else if (player && player.car) G._radioCar = true;
  endFrame();
}
// expose for debugging/tests
window.__qc = { castShot: (o,d,r,e)=>castShot(o,d,r,e), camera, THREE, G, W, cars, peds, FR, get player() { return player; }, setWanted, setQuality };
boot().catch(e => { $('loadmsg').textContent = 'Error: ' + e.message; console.error(e); });
