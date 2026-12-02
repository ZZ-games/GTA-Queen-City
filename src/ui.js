import { G, $, IS_TOUCH, hypot, rand } from './core.js';
import { W, groundY, randomLanePoint } from './world.js';
import { Car, cars } from './vehicles.js';
import { WEAPONS, ORDER } from './weapons.js';
import { setWanted, clearPolice } from './police.js';
import { toast } from './hud.js';
import { sfx } from './audio.js';

// ---------------- sandbox / cheats ----------------
G.cheats = { god: false, infAmmo: false, neverWanted: false, superJump: false, fastRun: false, explosive: false, slowmo: false, freezeTime: false };
const CHEATS = [['god', 'God Mode'], ['infAmmo', 'Infinite Ammo'], ['neverWanted', 'Never Wanted'], ['explosive', 'Explosive Bullets'], ['superJump', 'Super Jump'], ['fastRun', 'Fast Run'], ['slowmo', 'Slow Motion'], ['freezeTime', 'Freeze Time']];
const VEHICLES = [['tank', 'Battle Tank'], ['coupe', 'Vortex GT'], ['sedan', 'Sedan'], ['suv', 'SUV'], ['pickup', 'Pickup'], ['van', 'Van'], ['police', 'Police Car']];
const SPOTS = [['stadium', 'Bank of America Stadium'], ['crown', 'Bank of America Corporate Center'], ['square', 'Trade & Tryon (The Square)'], ['arena', 'Spectrum Center'], ['bearden', 'Romare Bearden Park'], ['ballpark', 'Truist Field'], ['hale', 'Truist Center'], ['piedmont', 'Duke Energy Center'], ['shop', 'South End'], ['safehouse', 'Fourth Ward'], ['library', 'Main Library'], ['transit', 'Transportation Center']];
let open = false;
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
function section(root, title) { root.appendChild(el('h4', '', title)); const g = el('div', 'sbgrid'); root.appendChild(g); return g; }
function btn(parent, label, fn, on) { const b = el('button', 'sbbtn' + (on ? ' on' : ''), label); b.onclick = (e) => { e.stopPropagation(); fn(b); sfx('blip'); }; parent.appendChild(b); return b; }
export function buildSandbox() {
  const box = $('sbbody'); box.innerHTML = '';
  const c = section(box, 'Cheats');
  for (const [k, l] of CHEATS) btn(c, l, b => { G.cheats[k] = !G.cheats[k]; b.classList.toggle('on', G.cheats[k]); if (k === 'neverWanted' && G.cheats[k]) setWanted(0); });
  const w = section(box, 'Weapons & Player');
  btn(w, 'All Weapons + Max Ammo', () => { for (const n of ORDER) { if (n === 'fists') continue; const d = WEAPONS[n]; G.player.give(n, d.melee ? 0 : (d.ammoPack || 10) * 10); } toast('Every weapon unlocked'); });
  btn(w, 'Health + Armor', () => { G.player.hp = 100; G.player.armor = 100; });
  btn(w, '+$100,000', () => { G.player.money += 100000; sfx('cash'); });
  btn(w, 'Repair Vehicle', () => { const v = G.player.car; if (v) { v.hp = v.spec.hp; v.burn = 0; v.mat.userData.u.uDirt.value = 0; } });
  const v = section(box, 'Spawn Vehicle');
  for (const [t, l] of VEHICLES) btn(v, l, () => { spawnVehicle(t); close(); });
  const p = section(box, 'Wanted Level');
  for (let i = 0; i <= 5; i++) btn(p, i === 0 ? 'Clear' : '★'.repeat(i), () => { if (i === 0) { setWanted(0); clearPolice(false); } else if (!G.cheats.neverWanted) setWanted(i); });
  const t = section(box, 'Time of Day');
  for (const [h, l] of [[7, 'Sunrise'], [12, 'Noon'], [17.3, 'Golden Hour'], [19.4, 'Sunset'], [23, 'Night']]) btn(t, l, () => { G.hour = h; });
  const tp = section(box, 'Teleport (Charlotte)');
  for (const [id, l] of SPOTS) btn(tp, l, () => { teleport(id); close(); });
}
export function spawnVehicle(type) {
  const P = G.player, p = P.pos(), h = P.car ? P.car.h : P.h;
  let x = p.x + Math.sin(h) * 7, z = p.z + Math.cos(h) * 7;
  const lane = randomLanePoint(0, 25, p.x, p.z);
  if (lane && type === 'tank') { x = lane.x; z = lane.z; }
  const c = new Car(type, x, z, h); c.persist = true; c.spawned = true;
  toast(c.spec.name + ' delivered');
}
export function teleport(id) {
  const P = G.player; let at;
  if (id === 'square') at = { x: 14, z: 14 };
  else { const q = W.pois[id]; if (!q) return; at = q.door || q; }
  if (P.car) { P.car.x = at.x + 8; P.car.z = at.z + 8; P.car.vx = P.car.vz = 0; }
  else { P.x = at.x + (id === 'stadium' ? 0 : 3); P.z = at.z + (id === 'stadium' ? 150 : 3); P.y = groundY(P.x, P.z); }
}
export function toggleSandbox(force) {
  open = force ?? !open; $('sandbox').classList.toggle('show', open); G.menu = open || wheelOpen;
  if (open) { buildSandbox(); sbSel = 0; markSb(); if (document.pointerLockElement) document.exitPointerLock(); }
}
function close() { toggleSandbox(false); }
$('sbclose').onclick = (e) => { e.stopPropagation(); close(); };

// ---------------- weapon wheel ----------------
let wheelOpen = false, wheelAt = 0, armed = false;
export function toggleWheel(force) {
  wheelOpen = force ?? !wheelOpen; const wh = $('wheel'); wh.classList.toggle('show', wheelOpen); G.menu = wheelOpen || open;
  if (!wheelOpen) return;
  wheelAt = performance.now(); armed = false;
  if (document.pointerLockElement) document.exitPointerLock();
  const P = G.player, ring = $('wheelring'); ring.innerHTML = '';
  const n = ORDER.length, R = Math.min(innerWidth, innerHeight) * 0.36;
  ORDER.forEach((name, i) => {
    const a = -Math.PI / 2 + i / n * Math.PI * 2, d = WEAPONS[name], own = P.weapons[name], s = own || {};
    const ammo = d.melee ? '' : own ? (G.cheats.infAmmo ? '∞' : s.clip + s.ammo) : '';
    const b = el('button', 'wslot' + (own ? '' : ' locked') + (P.cur === name ? ' cur' : ''), `<span>${d.name}</span><small>${own ? ammo : 'LOCKED'}</small>`);
    b.style.left = `calc(50% + ${Math.cos(a) * R}px)`; b.style.top = `calc(50% + ${Math.sin(a) * R}px)`;
    b.onclick = (e) => { e.stopPropagation(); if (!armed) return; if (!own) { toast('Unlock in the Sandbox menu or buy it at Lock & Load'); return; } P.select(name); sfx('reload'); toggleWheel(false); };
    ring.appendChild(b);
  });
  wSel = Math.max(0, ORDER.indexOf(P.cur)); markWheel();
}
$('wheel').addEventListener('pointerdown', () => { armed = true; });
$('wheel').addEventListener('click', () => { if (armed) toggleWheel(false); });
$('wheelcenter').addEventListener('click', (e) => { e.stopPropagation(); if (armed) toggleWheel(false); });
export const ui = { get open() { return open || wheelOpen; } };

// ---------------- keyboard navigation (iPad keyboard, no mouse) ----------------
let wSel = 0, sbSel = 0;
function wheelSlots() { return [...document.querySelectorAll('#wheelring .wslot')]; }
function markWheel() { const sl = wheelSlots(); sl.forEach((b, i) => b.classList.toggle('kbsel', i === wSel)); const n = ORDER[wSel]; $('wheelcenter').innerHTML = `<b>${WEAPONS[n].name}</b><small>${G.player.weapons[n] ? 'Enter to equip' : 'locked'}</small>`; }
function markSb() { const b = [...document.querySelectorAll('#sbbody .sbbtn')]; b.forEach((x, i) => x.classList.toggle('kbsel', i === sbSel)); b[sbSel] && b[sbSel].scrollIntoView({ block: 'nearest' }); }
addEventListener('keydown', e => {
  if (wheelOpen) {
    const n = ORDER.length;
    if (['ArrowRight', 'ArrowDown', 'KeyD', 'KeyS', 'KeyE'].includes(e.code)) { wSel = (wSel + 1) % n; markWheel(); e.preventDefault(); }
    else if (['ArrowLeft', 'ArrowUp', 'KeyA', 'KeyW', 'KeyQ'].includes(e.code)) { wSel = (wSel - 1 + n) % n; markWheel(); e.preventDefault(); }
    else if (['Enter', 'Space', 'KeyJ'].includes(e.code)) { const w = ORDER[wSel]; if (G.player.weapons[w]) { G.player.select(w); sfx('reload'); } toggleWheel(false); e.preventDefault(); }
    else if (e.code === 'Escape') { toggleWheel(false); e.preventDefault(); }
    return;
  }
  if (open) {
    const b = [...document.querySelectorAll('#sbbody .sbbtn')]; if (!b.length) return;
    const cols = Math.max(1, Math.round($('sbbody').clientWidth / (b[0].offsetWidth + 8)));
    if (e.code === 'ArrowRight') sbSel = Math.min(b.length - 1, sbSel + 1);
    else if (e.code === 'ArrowLeft') sbSel = Math.max(0, sbSel - 1);
    else if (e.code === 'ArrowDown') sbSel = Math.min(b.length - 1, sbSel + cols);
    else if (e.code === 'ArrowUp') sbSel = Math.max(0, sbSel - cols);
    else if (e.code === 'Enter' || e.code === 'Space') { b[sbSel].click(); }
    else if (e.code === 'Escape' || e.code === 'KeyT') { close(); e.preventDefault(); return; }
    else return;
    e.preventDefault(); markSb();
  }
}, true);
G.events && G.events.on && G.events.on('kbmode', () => {});
