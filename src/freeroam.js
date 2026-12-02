import { THREE, G, scene, rand, rint, pick, hypot } from './core.js';
import { W, groundY, randomLanePoint } from './world.js';
import { cars } from './vehicles.js';
import { HUD, banner, toast, updateRoute, prompt, subtitle } from './hud.js';
import { sfx } from './audio.js';

// Free-roam sandbox: street jobs for cash, a map waypoint with GPS, saving.
export const FR = { job: null, offer: null, offerT: 6, waypoint: null, stats: { jobs: 0, sold: 0, earned: 0 } };
const P = () => G.player;

const coronaMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
const corona = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.8, 32, 1, true), coronaMat); corona.visible = false; scene.add(corona);
function showCorona(x, z, r, color) { corona.visible = true; corona.position.set(x, groundY(x, z) + 0.9, z); corona.scale.set(r, 1, r); coronaMat.color.set(color); }

const JOBS = [
  { kind: 'delivery', title: 'Package Run', blurb: 'Drop a package across town before the clock runs out.', car: true },
  { kind: 'rush', title: 'Rush Delivery', blurb: 'Hot cargo. Short timer, big tip.', car: true, rush: true },
  { kind: 'pickup', title: 'Ride Share', blurb: 'Pick up a fare and get them home fast.', car: true },
];
function pointAway(px, pz, minD, maxD) { const p = randomLanePoint(minD, maxD, px, pz, e => !e.street.fwy); return p ? { x: p.x, z: p.z } : null; }

export function setWaypoint(x, z) { FR.waypoint = x === null ? null : { x, z }; HUD.blips = HUD.blips.filter(b => !b.wp); if (FR.waypoint) { HUD.blips.push({ x, z, color: '#b452ff', icon: '◆', wp: true, label: 'Waypoint' }); sfx('blip'); } }
function cancelJob(msg) { if (!FR.job) return; HUD.blips = HUD.blips.filter(b => !b.job); HUD.objective = ''; FR.job = null; corona.visible = false; if (msg) { banner('JOB FAILED', msg, '#ff4040', 3.5); sfx('fail'); } FR.offerT = 20; }
export function failJob(msg) { cancelJob(msg); }

export function updateFreeRoam(dt) {
  const pl = P(); if (!pl || pl.dead) { corona.visible = false; return; }
  const p = pl.pos();
  // job offers appear as a briefcase blip near the player
  if (!FR.job && !FR.offer) {
    FR.offerT -= dt;
    if (FR.offerT <= 0) {
      const at = pointAway(p.x, p.z, 120, 320);
      if (at) { const def = pick(JOBS); FR.offer = { ...def, x: at.x, z: at.z, life: 120 }; HUD.blips.push({ x: at.x, z: at.z, color: '#3fd17a', icon: '$', offer: true, label: def.title }); }
      FR.offerT = 8;
    }
  }
  if (FR.offer) {
    const o = FR.offer; o.life -= dt;
    const d = hypot(p.x - o.x, p.z - o.z);
    if (d < 60) showCorona(o.x, o.z, 3, 0x3fd17a);
    if (d < 3.5) {
      if (o.car && !pl.car) prompt('', `${o.title} — you need a vehicle`);
      else startJob(o);
    }
    if (o.life <= 0 || d > 700) { HUD.blips = HUD.blips.filter(b => !b.offer); FR.offer = null; corona.visible = false; FR.offerT = 10; }
  }
  if (FR.job) {
    const j = FR.job; j.t -= dt;
    const tgt = j.stage === 0 ? j.a : j.b;
    showCorona(tgt.x, tgt.z, 4, 0xffd23f);
    const s = Math.max(0, Math.ceil(j.t));
    HUD.objective = `${j.title}: ${j.stage === 0 ? 'pick up the fare' : 'reach the drop-off'} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    HUD.forceObj = true;
    if (j.car && !pl.car) HUD.objective = 'Get back in a vehicle.';
    if (j.t <= 0) cancelJob('Out of time.');
    else if (hypot(p.x - tgt.x, p.z - tgt.z) < 6 && (!j.car || pl.car)) {
      if (j.stage === 0) { j.stage = 1; HUD.blips.forEach(b => { if (b.job) { b.x = j.b.x; b.z = j.b.z; } }); sfx('blip'); toast('Fare picked up'); }
      else {
        const bonus = Math.round(j.t * (j.rush ? 12 : 6)), pay = j.pay + bonus;
        pl.money += pay; FR.stats.jobs++; FR.stats.earned += pay; banner('JOB COMPLETE', `+$${pay.toLocaleString()}  (time bonus $${bonus})`, '#3fd17a', 3.5); sfx('pass');
        HUD.blips = HUD.blips.filter(b => !b.job); FR.job = null; corona.visible = false; HUD.objective = ''; FR.offerT = 6; save();
      }
    }
  } else if (!FR.offer) corona.visible = false;
  HUD.forceObj = !!FR.job;
  updateRoute(dt, FR.job ? (FR.job.stage === 0 ? FR.job.a : FR.job.b) : FR.waypoint);
  if (FR.waypoint && hypot(p.x - FR.waypoint.x, p.z - FR.waypoint.z) < 12) { setWaypoint(null); toast('Arrived'); }
}
function startJob(o) {
  const pl = P(), p = pl.pos();
  HUD.blips = HUD.blips.filter(b => !b.offer); FR.offer = null;
  const b = pointAway(p.x, p.z, o.rush ? 350 : 450, o.rush ? 700 : 1000) || { x: -p.x, z: -p.z };
  let a = null; if (o.kind === 'pickup') a = pointAway(p.x, p.z, 120, 260);
  const dist = hypot(b.x - p.x, b.z - p.z) + (a ? hypot(a.x - p.x, a.z - p.z) : 0);
  const t = dist / (o.rush ? 17 : 13) + 25;
  FR.job = { ...o, a: a || b, b, stage: a ? 0 : 1, t, pay: Math.round(dist * (o.rush ? 1.6 : 1.1) / 10) * 10 + 150 };
  HUD.blips.push({ x: FR.job.stage === 0 ? a.x : b.x, z: FR.job.stage === 0 ? a.z : b.z, color: '#ffd23f', icon: '★', job: true, main: true, label: o.title });
  banner(o.title.toUpperCase(), o.blurb, '#ffd23f', 3); sfx('blip');
}
// body shop: sell a stolen car for cash
export function carValue(c) { return Math.round((c.spec.value || 0) * Math.max(0.2, c.hp / c.spec.hp) / 10) * 10; }
export function noteSold(v) { FR.stats.sold++; FR.stats.earned += v; }

// ---------------- save / load ----------------
export function save() {
  const p = P(); if (!p) return;
  try { localStorage.setItem('qc_free', JSON.stringify({ v: 1, money: p.money, weapons: p.weapons, armor: p.armor, hour: G.hour, stats: FR.stats })); } catch (e) { }
}
export function load() { try { const d = JSON.parse(localStorage.getItem('qc_free') || 'null'); return d && d.v === 1 ? d : null; } catch (e) { return null; } }
export function applySave(d) {
  const p = P(); p.money = d.money; p.weapons = d.weapons; p.armor = d.armor || 0; G.hour = d.hour ?? 17.3; FR.stats = d.stats || FR.stats;
  const best = ['rifle', 'smg', 'pistol', 'fists'].find(w => p.weapons[w]); p.select(best || 'fists');
}
export function addServiceBlips() {
  const add = (id, color, icon, label) => { const d = W.pois[id]; if (d) HUD.blips.push({ x: d.x, z: d.z, color, icon, label, svc: true }); };
  add('safehouse', '#9cf0a8', 'S', 'Safehouse'); add('guns', '#ffc21a', 'G', 'Lock & Load'); add('shop', '#ff8a3d', 'B', "Tasha's Body Shop"); add('hospital', '#ff5a5a', 'H', 'Hospital');
}
