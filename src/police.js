import { THREE, G, scene, rand, rint, pick, clamp, damp, hypot } from './core.js';
import { W, randomLanePoint, rayWorld } from './world.js';
import { cars, Car } from './vehicles.js';
import { peds, spawnCop } from './actors.js';
import { fire } from './weapons.js';
import { setSiren, sfx } from './audio.js';
import { explosion, smoke } from './fx.js';

// Heat-based wanted system: crimes add heat, stars come from thresholds, evading clears it.
const STARS = [1, 6, 14, 26, 44];
export const POL = { heat: 0, evade: 0, lastSeen: null, bust: 0, heli: null, spawnT: 0, locked: 0 };
G.wanted = 0;
export function crime(heat) {
  if (G.cutscene || G.player?.dead || (G.cheats && G.cheats.neverWanted)) return;
  POL.heat = Math.min(80, POL.heat + heat); POL.evade = 0;
  const s = STARS.filter(t => POL.heat >= t).length;
  if (s > G.wanted) { G.wanted = Math.max(G.wanted, s); G.events.emit('wanted', G.wanted); }
  if (G.player) POL.lastSeen = G.player.pos();
}
export function setWanted(n) { POL.heat = n > 0 ? STARS[n - 1] : 0; G.wanted = n; POL.evade = 0; if (G.player) POL.lastSeen = G.player.pos(); G.events.emit('wanted', n); if (n === 0) clearPolice(false); }
export function clearPolice(hard) {
  for (const c of cars.slice()) if (c.type === 'police' && c.ai && c.ai.mode === 'police') { if (hard) c.remove(); else { c.ai.mode = 'traffic'; c.siren = false; c.reanchor(); } }
  for (const a of peds.slice()) if (a.copUnit && !a.dead) { if (hard) a.remove(); else { a.script = null; a.flee = 0; a.kind = 'cop'; a.goHome = true; } }
  if (POL.heli) { scene.remove(POL.heli.g); G.extraTargets = (G.extraTargets||[]).filter(t => t !== POL.heli); POL.heli = null; }
}
function copSees(P) {
  const pp = P.pos(), py = (P.car ? P.car.y : P.y) + 1.2;
  for (const c of cars) {
    if (c.type !== 'police' || c.wreck || !c.driver) continue;
    const d = hypot(c.x - pp.x, c.z - pp.z); if (d > 80) continue;
    if (d < 25) return true;
    const dx = pp.x - c.x, dz = pp.z - c.z, dy = py - (c.y + 1.4); const L = Math.hypot(dx, dy, dz);
    if (rayWorld(c.x, c.y + 1.4, c.z, dx / L, dy / L, dz / L, L - 2, 2) === Infinity) return true;
  }
  for (const a of peds) { if (!a.copUnit || a.dead) continue; const d = hypot(a.x - pp.x, a.z - pp.z); if (d < 18 || (d < 60 && a.canSee(pp.x, py, pp.z))) return true; }
  if (POL.heli && hypot(POL.heli.x - pp.x, POL.heli.z - pp.z) < 70) return true;
  return false;
}
function spawnCopCar(P) {
  const pp = P.pos();
  const p = randomLanePoint(110, 230, pp.x, pp.z); if (!p) return;
  const c = new Car('police', p.x, p.z, p.h); c.driver = { npc: true, cop: true }; c.siren = true;
  c.ai = { mode: 'police', e: p.e, s: p.s, lane: 0, next: null }; c.vx = Math.sin(p.h) * 15; c.vz = Math.cos(p.h) * 15;
  c.officers = G.wanted >= 3 ? 2 : 1; c.persist = false;
}
function buildHeli() {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.4, metalness: 0.5 }), w = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.1, 2.6, 4, 10).rotateX(Math.PI / 2), m); body.castShadow = true;
  const stripe = new THREE.Mesh(new THREE.CapsuleGeometry(1.12, 1.2, 4, 10).rotateX(Math.PI / 2), w);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.4, 5), m); tail.position.set(0, 0.3, -3.8);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.4, 0.9), m); fin.position.set(0, 0.9, -6.1);
  const rotor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.06, 0.35), m); rotor.position.y = 1.5;
  const rotor2 = rotor.clone(); rotor2.rotation.y = Math.PI / 2;
  const skidL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.4), m); skidL.position.set(0.9, -1.25, 0); const skidR = skidL.clone(); skidR.position.x = -0.9;
  const spot = new THREE.Mesh(new THREE.ConeGeometry(9, 60, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff6d0, transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  spot.position.y = -30; g.add(body, stripe, tail, fin, rotor, rotor2, skidL, skidR, spot); scene.add(g);
  const h = { g, rotor, rotor2, spot, x: 0, y: 70, z: 0, hp: 320, cool: 2, ang: 0, crash: 0, vy: 0, r: 3.2 };
  h.hit = (d, src) => { if (src === G.player) damageHeli(d, src); };
  G.extraTargets = G.extraTargets || []; G.extraTargets.push(h);
  return h;
}
export function damageHeli(d, src) { const h = POL.heli; if (!h || h.crash) return; h.hp -= d; if (h.hp <= 0) { h.crash = 1; crime(12); } }
export function updatePolice(dt) {
  const P = G.player; if (!P || P.dead) { setSiren(0, G.time); return; }
  const pp = P.pos();
  if (G.wanted > 0) {
    const seen = copSees(P);
    if (seen) { POL.evade = 0; POL.lastSeen = pp; } else POL.evade += dt;
    const need = 9 + G.wanted * 3;
    G.evadeFrac = POL.evade > 1 ? POL.evade / need : 0;
    if (POL.evade > need && !POL.locked) { setWanted(0); G.events.emit('evaded'); }
    // dispatch
    const want = [0, 1, 2, 4, 6, 8][G.wanted];
    let n = 0; for (const c of cars) if (c.type === 'police' && !c.wreck && c.ai?.mode === 'police') n++;
    POL.spawnT -= dt; if (n < want && POL.spawnT <= 0) { POL.spawnT = 2.5; spawnCopCar(P); }
    // officers bail out when their car is close and slow
    for (const c of cars) {
      if (c.type !== 'police' || c.wreck || c.ai?.mode !== 'police' || !c.officers) continue;
      if (hypot(c.x - pp.x, c.z - pp.z) < 22 && c.speed < 4 && (!P.car || P.car.speed < 6 || G.wanted >= 2)) {
        for (let i = 0; i < c.officers; i++) { const a = spawnCop(c.x + Math.cos(c.h) * (i ? -2 : 2), c.z - Math.sin(c.h) * (i ? -2 : 2)); a.hp = 100; }
        c.officers = 0; c.driver = null; c.siren = true;
      }
    }
    // helicopter at 4+ stars
    if (G.wanted >= 4 && !POL.heli) { POL.heli = buildHeli(); POL.heli.x = pp.x + 150; POL.heli.z = pp.z; }
    // bust: cop wrestling you at low wanted
    POL.bust = Math.max(0, POL.bust - dt * 0.6);
  } else { G.evadeFrac = 0; POL.bust = 0; }
  const h = POL.heli;
  if (h) {
    if (h.crash) {
      h.vy -= 9 * dt; h.y += h.vy * dt; h.ang += dt * 4; h.g.rotation.y += dt * 5; if (Math.random() < dt * 30) smoke(h.x, h.y, h.z, true, true);
      if (h.y < 1) { explosion(h.x, 0.5, h.z, 1.8); sfx('boom'); G.events.emit('explosion', { x: h.x, z: h.z, r: 10, dmg: 150 }); scene.remove(h.g); POL.heli = null; G.extraTargets = (G.extraTargets||[]).filter(t => t !== h); }
    } else {
      h.ang += dt * 0.35; const tx = pp.x + Math.cos(h.ang) * 38, tz = pp.z + Math.sin(h.ang) * 38;
      h.x = damp(h.x, tx, 0.7, dt); h.z = damp(h.z, tz, 0.7, dt); h.y = damp(h.y, 52, 0.5, dt);
      h.g.lookAt(pp.x, h.y, pp.z);
      h.cool -= dt;
      if (h.cool <= 0 && G.wanted >= 4) { h.cool = rand(0.12, 0.2); if (Math.random() < 0.18) h.cool = rand(1.5, 3);
        const o = new THREE.Vector3(h.x, h.y - 1.5, h.z), d = new THREE.Vector3(pp.x - h.x + rand(-3, 3), (P.car ? P.car.y + 1 : P.y + 1) - o.y, pp.z - h.z + rand(-3, 3)).normalize();
        fire(h, 'rifle', o, d, o, 0.5); }
      if (G.wanted < 4) { h.y += dt * 20; if (h.y > 140) { scene.remove(h.g); POL.heli = null; G.extraTargets = (G.extraTargets||[]).filter(t => t !== h); } }
    }
    if (POL.heli) { h.g.position.set(h.x, h.y, h.z); h.rotor.rotation.y += dt * 40; h.rotor2.rotation.y += dt * 40; }
  }
  // siren audio from nearest active cop car
  let nd = 1e9; for (const c of cars) if (c.siren && !c.wreck) { const d = hypot(c.x - pp.x, c.z - pp.z); if (d < nd) nd = d; }
  setSiren(clamp(1 - nd / 140, 0, 1), G.time);
}
export function arrestTick(dt) {
  const P = G.player; if (!P || P.car || P.dead || G.wanted === 0 || G.wanted > 2) return;
  if (P.speedNow < 2.5) { POL.bust += dt * 1.6; if (POL.bust > 1.4) G.events.emit('busted'); }
}
