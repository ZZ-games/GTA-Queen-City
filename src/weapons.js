import { THREE, G, scene, rand, clamp, hypot } from './core.js';
import { A, weaponMat } from './assets.js';
import { rayWorld, collide, groundY } from './world.js';
import { cars } from './vehicles.js';
import { tracer, muzzle, sparks, blood, explosion, emit, smoke } from './fx.js';
import { sfx } from './audio.js';

export const WEAPONS = {
  fists:   { name: 'Fists', slot: 0, melee: true, dmg: 14, rate: 0.45, range: 1.9 },
  pistol:  { name: 'Pistol', slot: 1, dmg: 26, rate: 0.26, clip: 12, spread: 0.012, range: 90, sound: 'pistol', twoHand: false, price: 400, ammoPrice: 40, ammoPack: 36 },
  smg:     { name: 'Micro SMG', slot: 2, dmg: 15, rate: 0.075, clip: 30, spread: 0.035, range: 70, sound: 'smg', auto: true, twoHand: false, price: 1500, ammoPrice: 60, ammoPack: 90 },
  shotgun: { name: 'Pump Shotgun', slot: 3, dmg: 13, pellets: 8, rate: 0.85, clip: 6, spread: 0.075, range: 40, sound: 'shotgun', twoHand: true, price: 2200, ammoPrice: 60, ammoPack: 24 },
  rifle:   { name: 'Carbine Rifle', slot: 4, dmg: 24, rate: 0.11, clip: 30, spread: 0.018, range: 150, sound: 'rifle', auto: true, twoHand: true, price: 4500, ammoPrice: 90, ammoPack: 90 },
  sniper:  { name: 'Marksman Sniper', slot: 5, dmg: 140, rate: 1.2, clip: 5, spread: 0.001, range: 400, sound: 'sniper', twoHand: true, scope: 16, price: 8000, ammoPrice: 120, ammoPack: 15 },
  rpg:     { name: 'RPG', slot: 6, dmg: 220, rate: 1.4, clip: 1, rocket: true, sound: 'rpg', twoHand: true, price: 15000, ammoPrice: 400, ammoPack: 4 },
  grenade: { name: 'Grenades', slot: 7, dmg: 200, rate: 0.9, clip: 1, thrown: true, price: 1000, ammoPrice: 250, ammoPack: 5 },
};
export const ORDER = ['fists', 'pistol', 'smg', 'shotgun', 'rifle', 'sniper', 'rpg', 'grenade'];

// ray vs actor (head + torso spheres) — returns {t, head}
function raySphere(o, d, cx, cy, cz, r) {
  const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz, b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - r * r, h = b * b - c;
  if (h < 0) return null; const t = -b - Math.sqrt(h); return t > 0 ? t : null;
}
const _inv = new THREE.Matrix4(), _lo = new THREE.Vector3(), _ld = new THREE.Vector3();
function rayCar(o, d, c) {
  // transform into car local frame and test the body box
  const ch = Math.cos(-c.h), sh = Math.sin(-c.h);
  const ox = o.x - c.x, oz = o.z - c.z, oy = o.y - c.y;
  const lx = ox * ch + oz * sh, lz = -ox * sh + oz * ch, dx = d.x * ch + d.z * sh, dz = -d.x * sh + d.z * ch;
  const hw = c.wid / 2, hl = c.len / 2, top = A.cars[c.type].hgt;
  let t0 = 0, t1 = 1e9;
  for (const [p, v, mn, mx] of [[lx, dx, -hw, hw], [oy, d.y, 0.2, top], [lz, dz, -hl, hl]]) {
    if (Math.abs(v) < 1e-6) { if (p < mn || p > mx) return null; continue; }
    let a = (mn - p) / v, b = (mx - p) / v; if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return null;
  }
  return t0 > 0 ? t0 : null;
}
// Find what a ray hits. exclude: shooter object
export function castShot(o, d, range, exclude) {
  let best = { t: Math.min(range, rayWorld(o.x, o.y, o.z, d.x, d.y, d.z, range, 0.8)), kind: 'world' };
  for (const a of G.peds) {
    if (a === exclude || a.dead || Math.abs(a.x - o.x) > range || Math.abs(a.z - o.z) > range) continue;
    const by = a.y || 0;
    const th = raySphere(o, d, a.x, by + 1.66, a.z, 0.17); if (th !== null && th < best.t) best = { t: th, kind: 'actor', a, head: true };
    const tb = raySphere(o, d, a.x, by + 1.2, a.z, 0.36); if (tb !== null && tb < best.t) best = { t: tb, kind: 'actor', a, head: false };
    const tl = raySphere(o, d, a.x, by + 0.6, a.z, 0.3); if (tl !== null && tl < best.t) best = { t: tl, kind: 'actor', a, head: false };
  }
  for (const t of G.extraTargets || []) { if (t === exclude) continue; const tt = raySphere(o, d, t.x, t.y, t.z, t.r); if (tt !== null && tt < best.t) best = { t: tt, kind: 'extra', x: t }; }
  const P = G.player;
  if (P && exclude !== P && !P.dead && !P.car) {
    const t = raySphere(o, d, P.x, P.y + 1.15, P.z, 0.45); if (t !== null && t < best.t) best = { t, kind: 'player' };
  }
  for (const c of cars) {
    if (c === exclude || (exclude && exclude.car === c) || Math.abs(c.x - o.x) > range + 5 || Math.abs(c.z - o.z) > range + 5) continue;
    const t = rayCar(o, d, c); if (t !== null && t < best.t) best = { t, kind: 'car', c };
  }
  return best;
}
export function applyHit(hit, dmg, src, d, pt) {
  if (hit.kind === 'actor') { hit.a.damage(dmg * (hit.head ? 2.6 : 1), src, d); blood(pt.x, pt.y, pt.z); }
  else if (hit.kind === 'player') { G.player.damage(dmg, src); blood(pt.x, pt.y, pt.z); }
  else if (hit.kind === 'extra') { hit.x.hit(dmg, src); sparks(pt.x, pt.y, pt.z, 4); }
  else if (hit.kind === 'car') { hit.c.lastAttacker = src; hit.c.damage(dmg * 0.35, src); sparks(pt.x, pt.y, pt.z, 4); if (hit.c.driver && hit.c.driver.npc && src === G.player) G.events.emit('shotCar', hit.c); }
  else if (hit.t < 1e8) sparks(pt.x, pt.y, pt.z, 5);
}
const _d = new THREE.Vector3(), _o = new THREE.Vector3();
// Fire weapon w from muzzle position 'm' (Vector3) along direction 'dir' with origin of aim ray 'aimO'.
export function fire(shooter, wName, aimO, dir, muzzlePos, accuracy = 1) {
  const w = WEAPONS[wName];
  if (w.rocket) { spawnRocket(shooter, muzzlePos, dir); sfx('rpg'); muzzle(muzzlePos.x, muzzlePos.y, muzzlePos.z, true); G.events.emit('gunfire', { x: muzzlePos.x, z: muzzlePos.z, src: shooter }); return; }
  if (w.thrown) { spawnGrenade(shooter, muzzlePos, dir); return; }
  const n = w.pellets || 1;
  for (let i = 0; i < n; i++) {
    const s = w.spread / accuracy;
    _d.copy(dir).add(new THREE.Vector3(rand(-s, s), rand(-s, s), rand(-s, s))).normalize();
    const hit = castShot(aimO, _d, w.range, shooter);
    const pt = new THREE.Vector3().copy(aimO).addScaledVector(_d, Math.min(hit.t, w.range));
    applyHit(hit, w.dmg, shooter, _d, pt);
    if (i < 3) tracer(muzzlePos.x, muzzlePos.y, muzzlePos.z, pt.x, pt.y, pt.z);
  }
  muzzle(muzzlePos.x, muzzlePos.y, muzzlePos.z, w.pellets || wName === 'sniper');
  const P = G.player, dist = P ? hypot(P.x - muzzlePos.x, P.z - muzzlePos.z) : 0;
  sfx(w.sound, clamp(1.3 - dist / 120, 0.1, 1));
  G.events.emit('gunfire', { x: muzzlePos.x, z: muzzlePos.z, src: shooter });
}
export function melee(shooter, x, z, h) {
  const fx = Math.sin(h), fz = Math.cos(h); let best = null, bd = 2.2;
  for (const a of G.peds) { if (a === shooter || a.dead) continue; const dx = a.x - x, dz = a.z - z, d = hypot(dx, dz); if (d < bd && (dx * fx + dz * fz) / (d || 1) > 0.4) { bd = d; best = a; } }
  if (shooter !== G.player && G.player && !G.player.car) { const dx = G.player.x - x, dz = G.player.z - z, d = hypot(dx, dz); if (d < 1.9 && (dx * fx + dz * fz) / (d || 1) > 0.4) { G.player.damage(WEAPONS.fists.dmg * 0.6, shooter); sfx('punch'); return; } }
  if (best) { best.damage(WEAPONS.fists.dmg, shooter, new THREE.Vector3(fx, 0, fz)); sfx('punch'); }
}
// ---------- projectiles ----------
const projs = [];
function spawnRocket(src, m, dir) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.7, 8).rotateX(Math.PI / 2), weaponMat); mesh.position.copy(m); scene.add(mesh);
  projs.push({ kind: 'rocket', src, mesh, p: m.clone(), v: dir.clone().multiplyScalar(70), life: 6 });
}
function spawnGrenade(src, m, dir) {
  const mesh = new THREE.Mesh(A.weapons.grenade, weaponMat); mesh.position.copy(m); scene.add(mesh);
  const v = dir.clone().multiplyScalar(19); v.y += 5.5;
  projs.push({ kind: 'grenade', src, mesh, p: m.clone(), v, life: 2.6 });
}
export function updateProjectiles(dt) {
  for (let i = projs.length - 1; i >= 0; i--) {
    const q = projs[i]; q.life -= dt;
    let boom = q.life <= 0;
    if (q.kind === 'rocket') {
      const step = q.v.length() * dt, d = q.v.clone().normalize();
      const hit = castShot(q.p, d, step + 0.5, q.src);
      if (hit.t < step + 0.5) { q.p.addScaledVector(d, hit.t); boom = true; } else q.p.addScaledVector(q.v, dt);
      emit('smk', q.p.x, q.p.y, q.p.z, { life: 1.2, s0: 0.4, s1: 1.8, c: [0.7, 0.7, 0.7], a: 0.5, vy: 0.3 });
      emit('add', q.p.x, q.p.y, q.p.z, { life: 0.08, s0: 0.6, s1: 0.2, c: [1, 0.6, 0.2] });
      q.mesh.lookAt(q.p.x + d.x, q.p.y + d.y, q.p.z + d.z);
    } else {
      q.v.y -= 20 * dt; const nx = q.p.x + q.v.x * dt, nz = q.p.z + q.v.z * dt; let ny = q.p.y + q.v.y * dt;
      const g = groundY(nx, nz) + 0.06;
      if (ny < g) { ny = g; q.v.y = Math.abs(q.v.y) * 0.35; q.v.x *= 0.6; q.v.z *= 0.6; }
      const r = collide(nx, nz, 0.15, ny);
      if (r.hit) { const l = hypot(r.nx, r.nz) || 1, vn = (q.v.x * r.nx + q.v.z * r.nz) / l; q.v.x -= 1.6 * vn * r.nx / l; q.v.z -= 1.6 * vn * r.nz / l; }
      q.p.set(r.x, ny, r.z); q.mesh.rotation.x += dt * 8;
    }
    q.mesh.position.copy(q.p);
    if (boom) { G.events.emit('explosion', { x: q.p.x, y: q.p.y, z: q.p.z, r: 8, dmg: WEAPONS[q.kind === 'rocket' ? 'rpg' : 'grenade'].dmg, src: q.src }); explosion(q.p.x, q.p.y, q.p.z, 1); sfx('boom'); scene.remove(q.mesh); projs.splice(i, 1); }
  }
}
// explosion damage handler
export function handleExplosion(e) {
  const r = e.r || 8;
  for (const a of G.peds) { if (a.dead) continue; const d = hypot(a.x - e.x, a.z - e.z); if (d < r) a.damage(e.dmg * (1 - d / r), e.src, new THREE.Vector3(a.x - e.x, 1, a.z - e.z).normalize(), true); }
  for (const c of cars) { const d = hypot(c.x - e.x, c.z - e.z); if (d < r * 1.3 && d > 0.1) { c.lastAttacker = e.src; c.damage(e.dmg * 0.9 * (1 - d / (r * 1.3)), e.src); c.vx += (c.x - e.x) / d * 10 * (1 - d / r); c.vz += (c.z - e.z) / d * 10 * (1 - d / r); c.yawRate += rand(-2, 2); } }
  const P = G.player; if (P && !P.dead) { const px = P.car ? P.car.x : P.x, pz = P.car ? P.car.z : P.z; const d = hypot(px - e.x, pz - e.z); if (d < r && !P.car) P.damage(e.dmg * 0.7 * (1 - d / r), e.src, true); }
  if (P) { const d = hypot(P.x - e.x, P.z - e.z); G.shake = Math.max(G.shake || 0, clamp(1.2 - d / 50, 0, 1)); }
  G.events.emit('loud', { x: e.x, z: e.z, src: e.src });
}

// ---------- pickups ----------
export const pickups = [];
const pickGeo = { cash: new THREE.BoxGeometry(0.45, 0.12, 0.25), health: new THREE.BoxGeometry(0.5, 0.5, 0.5), armor: new THREE.BoxGeometry(0.55, 0.65, 0.15), ammo: new THREE.BoxGeometry(0.5, 0.3, 0.3), item: new THREE.BoxGeometry(0.4, 0.3, 0.5) };
const pickMat = { cash: new THREE.MeshStandardMaterial({ color: 0x3fbf6a, emissive: 0x1b6b36, emissiveIntensity: 0.6 }), health: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff2222, emissiveIntensity: 0.5 }), armor: new THREE.MeshStandardMaterial({ color: 0x2b5fd9, emissive: 0x1c3a8a, emissiveIntensity: 0.6 }), ammo: new THREE.MeshStandardMaterial({ color: 0x6b6b3a, emissive: 0x3a3a10, emissiveIntensity: 0.5 }), item: new THREE.MeshStandardMaterial({ color: 0xffc928, emissive: 0xffa000, emissiveIntensity: 0.9 }) };
export function spawnPickup(kind, x, z, data = {}) {
  let mesh;
  if (kind === 'weapon' && A.weapons[data.weapon]) { mesh = new THREE.Mesh(A.weapons[data.weapon], weaponMat); mesh.scale.setScalar(1.6); }
  else mesh = new THREE.Mesh(pickGeo[kind] || pickGeo.item, pickMat[kind] || pickMat.item);
  const y = groundY(x, z) + 0.8; mesh.position.set(x, y, z); scene.add(mesh);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: G.T.glow, color: kind === 'cash' ? 0x55ff88 : kind === 'health' ? 0xff4444 : kind === 'weapon' || kind === 'ammo' ? 0xffcc44 : 0x66aaff, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7 }));
  glow.scale.setScalar(1.8); glow.position.set(x, y, z); scene.add(glow);
  const p = { kind, x, z, y, mesh, glow, data, life: data.life ?? 60, ph: rand(0, 6) }; pickups.push(p); return p;
}
export function removePickup(p) { scene.remove(p.mesh); scene.remove(p.glow); const i = pickups.indexOf(p); if (i >= 0) pickups.splice(i, 1); }
export function updatePickups(dt, t) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i]; p.mesh.rotation.y += dt * 2; p.mesh.position.y = p.y + Math.sin(t * 3 + p.ph) * 0.12;
    if (p.life !== Infinity) { p.life -= dt; if (p.life <= 0) removePickup(p); }
  }
}
