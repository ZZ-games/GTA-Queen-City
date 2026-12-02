import { THREE, G, scene, rand, rint, pick, clamp, lerp, damp, angDiff, hypot, nightMix } from './core.js';
import { A, carMaterial } from './assets.js';
import { W, collide, groundY, signalGreen, randomLanePoint, railPoint } from './world.js';
import { smoke, sparks, explosion } from './fx.js';
import { sfx } from './audio.js';

export const SPECS = {
  sedan: { maxV: 44, accel: 12.5, grip: 10, steer: 0.6, hp: 100, mass: 1.0, name: 'Bravura Sedan', value: 900 },
  coupe: { maxV: 62, accel: 18, grip: 11, steer: 0.58, hp: 90, mass: 0.9, name: 'Vortex GT', value: 3500 },
  suv: { maxV: 41, accel: 11, grip: 9, steer: 0.55, hp: 130, mass: 1.4, name: 'Piedmont SUV', value: 1600 },
  pickup: { maxV: 40, accel: 11, grip: 8.5, steer: 0.55, hp: 130, mass: 1.4, name: 'Ridgeline Hauler', value: 1400 },
  van: { maxV: 35, accel: 9, grip: 8, steer: 0.5, hp: 140, mass: 1.6, name: 'Courier Van', value: 1100 },
  police: { maxV: 52, accel: 15, grip: 11, steer: 0.6, hp: 150, mass: 1.2, name: 'QCPD Interceptor', value: 0 },
  tank: { maxV: 17, accel: 6, grip: 14, steer: 0.9, hp: 2500, mass: 8, name: 'M-77 Battle Tank', value: 0 },
};
const PAINTS = [0x0e0e10, 0xf2f2f2, 0x8c9096, 0x1c2a4a, 0x7a1018, 0x24452f, 0xc9a24a, 0x2d6fb5, 0x5b6770, 0xd7d0c0, 0x3a2a22, 0xb5121b, 0xe36414, 0x1aa39a, 0x5a2b82];
export const cars = [];

export class Car {
  constructor(type, x, z, h, paint) {
    this.type = type; this.spec = SPECS[type]; const asset = A.cars[type];
    this.len = asset.len; this.wid = asset.wid;
    const p = paint ?? (type === 'police' ? 0x0d0f14 : type === 'tank' ? 0x3a4528 : pick(PAINTS));
    this.mat = carMaterial(p, type === 'police' ? 0xf4f4f4 : p);
    this.root = new THREE.Group();
    this.body = new THREE.Mesh(asset.body, this.mat); this.body.castShadow = true; this.body.receiveShadow = true;
    this.root.add(this.body);
    this.wheels = asset.wheels.map(w => { const piv = new THREE.Group(); piv.position.copy(w.pos); const m = new THREE.Mesh(w.geo, this.mat); m.castShadow = true; piv.add(m); this.body.add(piv); return { piv, mesh: m, front: w.name.startsWith('wheel_f'), r: w.pos.y }; });
    if (asset.turret) {
      const T = asset.turret; this.turret = new THREE.Group(); this.turret.position.copy(T.pos);
      const tm = new THREE.Mesh(T.geo, this.mat); tm.castShadow = true; this.turret.add(tm);
      this.barrel = new THREE.Group(); this.barrel.position.copy(T.barrel.pos); const bm = new THREE.Mesh(T.barrel.geo, this.mat); bm.castShadow = true; this.barrel.add(bm);
      this.turret.add(this.barrel); this.body.add(this.turret); this.turretYaw = 0; this.barrelPitch = 0; this.shellCool = 0;
    }
    scene.add(this.root);
    this.x = x; this.z = z; this.h = h; this.y = groundY(x, z); this.vx = 0; this.vz = 0; this.yawRate = 0;
    this.thr = 0; this.str = 0; this.hb = false; this.steerVis = 0; this.vF = 0;
    this.hp = this.spec.hp; this.burn = 0; this.wreck = false; this.wreckT = 0;
    this.driver = null; this.ai = null; this.stuck = 0; this.rev = 0; this.roll = 0; this.pitch = 0; this.lastHit = 0; this.alarm = 0;
    this.r = this.len / 4; this.siren = false; this.persist = false; this.tag = null;
    this.sync(); cars.push(this);
  }
  get speed() { return hypot(this.vx, this.vz); }
  fwd() { return [Math.sin(this.h), Math.cos(this.h)]; }
  circles() { const [fx, fz] = this.fwd(), o = this.len * 0.27; return [[this.x + fx * o, this.z + fz * o], [this.x - fx * o, this.z - fz * o]]; }
  sync() {
    this.root.position.set(this.x, this.y, this.z); this.root.rotation.set(0, this.h, 0);
    this.body.rotation.set(this.pitch, 0, this.roll);
  }
  remove() { scene.remove(this.root); const i = cars.indexOf(this); if (i >= 0) cars.splice(i, 1); this.removed = true; }
  damage(d, src) {
    if (this.wreck) return; this.hp -= d;
    if (this.hp <= 0 && !this.burn) this.burn = 3.5;
    if (this.onDamage) this.onDamage(d, src);
  }
  explode() {
    if (this.wreck) return; this.wreck = true; this.hp = 0; this.wreckT = 45; this.vx *= 0.3; this.vz *= 0.3;
    explosion(this.x, this.y, this.z, 1.2); sfx('boom');
    this.mat.userData.u.uPaint.value.setRGB(0.03, 0.03, 0.03); this.mat.userData.u.uPaint2.value.setRGB(0.03, 0.03, 0.03); this.mat.userData.u.uDirt.value = 1;
    this.mat.userData.u.uHead.value = 0; this.mat.userData.u.uTail.value = 0; this.mat.userData.u.uSiren.value.set(0, 0);
    this.root.position.y += 0.3; this.body.rotation.z = rand(-0.1, 0.1);
    if (this.onExplode) this.onExplode();
    G.events.emit('explosion', { x: this.x, z: this.z, r: 8, dmg: 120, src: this.lastAttacker });
  }
  update(dt) {
    if (this.wreck) {
      this.wreckT -= dt; if (Math.random() < dt * 14) smoke(this.x, this.y + 1.2, this.z, true, this.wreckT > 35);
      this.vx *= Math.exp(-3 * dt); this.vz *= Math.exp(-3 * dt); this.x += this.vx * dt; this.z += this.vz * dt; this.sync(); return;
    }
    if (this.burn > 0) { this.burn -= dt; if (Math.random() < dt * 25) smoke(this.x, this.y + 1.1, this.z, true, true); if (this.burn <= 0) { this.explode(); return; } }
    else if (this.hp < 40 && Math.random() < dt * (this.hp < 20 ? 14 : 6)) { const [fx, fz] = this.fwd(); smoke(this.x + fx * this.len * 0.35, this.y + 1.0, this.z + fz * this.len * 0.35, this.hp < 20, false); }
    if (this.driver === null) { this.thr = 0; this.hb = true; this.str = 0; }
    else if (this.ai) this.drive(dt);
    this.physics(dt);
    // lights
    const u = this.mat.userData.u;
    u.uHead.value = this.driver ? 0.15 + nightMix.v * 1.2 : 0;
    u.uTail.value = this.driver ? (this.braking ? 1.0 : 0.12 + nightMix.v * 0.35) : 0;
    if (this.type === 'police') { const on = this.siren ? (Math.floor(G.time * 7) % 2) : -1; u.uSiren.value.set(on === 1 ? 1 : 0.02, on === 0 ? 1 : 0.02); }
    if (this.alarm > 0) { this.alarm -= dt; u.uHead.value = Math.floor(G.time * 4) % 2 ? 1.2 : 0; }
  }
  physics(dt) {
    const sp = this.spec, [fx, fz] = this.fwd(), rx = -fz, rz = fx;
    let vF = this.vx * fx + this.vz * fz, vR = this.vx * rx + this.vz * rz;
    const thr = this.thr, maxV = sp.maxV * (this.hp < 20 ? 0.6 : 1);
    this.braking = false;
    if (thr > 0) { if (vF < -0.5) { vF += 28 * dt * thr; this.braking = true; } else vF += sp.accel * thr * (1 - clamp(vF / maxV, 0, 1) ** 1.6) * dt; }
    else if (thr < 0) { if (vF > 0.5) { vF += 30 * dt * thr; this.braking = true; } else vF += sp.accel * 0.6 * thr * (1 - clamp(-vF / 14, 0, 1)) * dt; }
    else vF -= Math.sign(vF) * Math.min(Math.abs(vF), (1.2 + Math.abs(vF) * 0.08) * dt);
    if (this.hb) { vF -= Math.sign(vF) * Math.min(Math.abs(vF), 9 * dt); this.braking = this.braking || Math.abs(vF) > 1; }
    // lateral grip (drift when handbraking or at very high slip)
    const grip = this.hb ? 1.5 : sp.grip * (Math.abs(vR) > 10 ? 0.6 : 1) * (Math.abs(this.str) < 0.1 ? 1.3 : 1);
    vR *= Math.exp(-grip * dt);
    // steering (speed-sensitive)
    const steerMax = sp.steer / (1 + Math.abs(vF) * 0.035);
    this.steerVis = damp(this.steerVis, this.str * steerMax, this.driver === 'player' ? 6.5 : 10, dt);
    const targetYaw = this.type === 'tank' ? this.steerVis * 1.1 * (vF < -0.5 ? -1 : 1) : (vF / (this.len * 0.62)) * Math.tan(this.steerVis) * (this.hb ? 1.45 : 1);
    this.yawRate = damp(this.yawRate, targetYaw, this.hb ? 4 : 11, dt);
    this.h += this.yawRate * dt;
    const nfx = Math.sin(this.h), nfz = Math.cos(this.h);
    const prevVx = this.vx, prevVz = this.vz;
    this.vx = nfx * vF + -nfz * vR; this.vz = nfz * vF + nfx * vR;
    this.vF = vF;
    if (this.hb && Math.abs(vR) > 4 && Math.random() < dt * 30) { const bx = this.x - nfx * this.len * 0.35, bz = this.z - nfz * this.len * 0.35; smoke(bx, 0.3, bz, false, false); }
    this.x += this.vx * dt; this.z += this.vz * dt;
    // world collisions (two circles along the body)
    let hit = false, nx = 0, nz = 0;
    for (const off of [this.len * 0.3, -this.len * 0.3]) {
      const cx = this.x + nfx * off, cz = this.z + nfz * off;
      const r = collide(cx, cz, this.wid * 0.52, this.y + 0.5);
      if (r.hit) { this.x += r.x - cx; this.z += r.z - cz; hit = true; nx += r.nx; nz += r.nz; }
    }
    if (hit) {
      const l = hypot(nx, nz) || 1; nx /= l; nz /= l;
      const into = -(this.vx * nx + this.vz * nz);
      if (into > 0) {
        this.vx += nx * into * 1.25; this.vz += nz * into * 1.25;
        if (into > 7 && G.time - this.lastHit > 0.3 && this.type !== 'tank') {
          this.lastHit = G.time; this.damage((into - 6) * 2.6 / this.spec.mass, 'wall'); sparks(this.x - nx * this.wid * 0.5, this.y + 0.6, this.z - nz * this.wid * 0.5, 8);
          if (this.driver === 'player') { sfx('crash', Math.min(1, into / 20)); G.events.emit('playerCrash', into); }
        }
        this.vx *= 0.85; this.vz *= 0.85;
      }
    }
    // body sway from accelerations
    const ax = (this.vx - prevVx) / Math.max(dt, 1e-3), az = (this.vz - prevVz) / Math.max(dt, 1e-3);
    const aF = ax * nfx + az * nfz, aR = ax * -nfz + az * nfx;
    this.pitch = damp(this.pitch, clamp(-aF * 0.004, -0.06, 0.06), 6, dt);
    this.roll = damp(this.roll, clamp(aR * 0.006, -0.08, 0.08), 6, dt);
    this.y = damp(this.y, groundY(this.x, this.z), 14, dt);
    for (const w of this.wheels) { w.mesh.rotation.x += vF * dt / w.r; if (w.front) w.piv.rotation.y = this.steerVis; }
    this.sync();
  }
  // ---------------- AI ----------------
  setLane(e, s, lane) { this.ai = Object.assign(this.ai || {}, { e, s, lane, next: null, mode: this.ai?.mode || 'traffic' }); }
  lanePoint(e, s, lane) {
    const off = e.street.fwy ? 3.4 + lane * 3.6 : (e.lanes > 1 ? 2.6 + lane * 3.6 : e.w / 4);
    return [e.a.x + e.dx * s - e.dz * off, e.a.z + e.dz * s + e.dx * off];
  }
  chooseNext(e) {
    const opts = e.b.edges.filter(x => x !== e.rev);
    if (!opts.length) return e.rev;
    const mode = this.ai.mode;
    if ((mode === 'chase' || mode === 'police') && G.player) {
      const p = G.player.pos(); let best = opts[0], bd = 1e9;
      for (const o of opts) { const d = hypot(o.b.x - p.x, o.b.z - p.z) + rand(0, 25); if (d < bd) { bd = d; best = o; } }
      return best;
    }
    if (mode === 'flee' && G.player) {
      const p = G.player.pos(); let best = opts[0], bd = -1;
      for (const o of opts) { const d = hypot(o.b.x - p.x, o.b.z - p.z) + rand(0, 60) + (o.street.fwy ? 80 : 0); if (d > bd) { bd = d; best = o; } }
      return best;
    }
    if (mode === 'goto' && this.ai.target) {
      const t = this.ai.target; let best = opts[0], bd = 1e9;
      for (const o of opts) { const d = hypot(o.b.x - t.x, o.b.z - t.z); if (d < bd) { bd = d; best = o; } }
      return best;
    }
    // traffic: prefer straight, sometimes turn
    const straight = opts.find(o => o.street === e.street);
    if (straight && Math.random() < 0.62) return straight;
    return pick(opts);
  }
  drive(dt) {
    const ai = this.ai, mode = ai.mode, sp = this.spec;
    const P = G.player ? G.player.pos() : { x: 0, z: 0 };
    const dP = hypot(P.x - this.x, P.z - this.z);
    let tx, tz, targetV;
    const direct = (mode === 'police' || mode === 'chase') && dP < 38 && G.player && !G.player.dead;
    if (this.rev > 0) {
      this.rev -= dt; this.thr = -1; this.hb = false; this.str = this.revSteer; return;
    }
    if (direct) {
      tx = P.x; tz = P.z; targetV = dP < 10 ? 6 : sp.maxV * 0.9;
      ai.lost = true;
    } else {
      if (ai.lost || !ai.e) { this.reanchor(); ai.lost = false; }
      const e = ai.e;
      ai.s = (this.x - e.a.x) * e.dx + (this.z - e.a.z) * e.dz;
      if (!ai.next) ai.next = this.chooseNext(e);
      if (ai.s >= e.len - (e.b.v === e.street ? e.b.h.w : e.b.v.w) * 0.25) { ai.e = ai.next; ai.next = null; ai.s = 0; if (ai.lane >= ai.e.lanes) ai.lane = ai.e.lanes - 1; return this.drive(dt); }
      const look = 6 + Math.abs(this.vF) * 0.45;
      let lp;
      if (ai.s + look <= e.len) lp = this.lanePoint(e, ai.s + look, ai.lane);
      else lp = this.lanePoint(ai.next, Math.min(ai.next.len, ai.s + look - e.len), Math.min(ai.lane, ai.next.lanes - 1));
      tx = lp[0]; tz = lp[1];
      targetV = mode === 'traffic' ? (e.limit * (this.cruise || 1)) : sp.maxV * (mode === 'flee' ? 0.95 : 0.85);
      const toEnd = e.len - ai.s;
      const turn = ai.next.dx * e.dx + ai.next.dz * e.dz;
      if (turn < 0.7 && toEnd < 30) targetV = Math.min(targetV, mode === 'traffic' ? 7 : 13);
      if (mode === 'traffic' && e.b.signal) {
        const half = (e.street === e.b.v ? e.b.h.w : e.b.v.w) / 2;
        const stopD = toEnd - half - 4.5;
        const axisV = Math.abs(e.dz) > Math.abs(e.dx);
        if (stopD > -1 && stopD < 45 && !signalGreen(e.b, axisV)) targetV = Math.min(targetV, stopD < 0.8 ? 0 : Math.sqrt(2 * 5 * stopD));
      }
    }
    // obstacles ahead (traffic only)
    if (mode === 'traffic' || mode === 'goto') {
      const [fx, fz] = this.fwd(), rx = -fz, rz = fx, look = 8 + Math.abs(this.vF) * 0.9;
      const chk = (ox, oz, rad, gap = 6) => { const dx = ox - this.x, dz = oz - this.z; const f = dx * fx + dz * fz; if (f <= 0 || f > look) return; if (Math.abs(dx * rx + dz * rz) < rad) targetV = Math.min(targetV, f < gap ? 0 : sp.maxV * (f - gap) / look); };
      for (const o of cars) { if (o === this || Math.abs(o.x - this.x) > 30 || Math.abs(o.z - this.z) > 30) continue; chk(o.x, o.z, 2.2, this.len * 0.5 + o.len * 0.5 + 1.5); }
      for (const p of G.peds || []) if (!p.dead && Math.abs(p.x - this.x) < 25 && Math.abs(p.z - this.z) < 25) chk(p.x, p.z, 1.8);
      if (G.player && !G.player.car) chk(P.x, P.z, 1.8);
    }
    const desired = Math.atan2(tx - this.x, tz - this.z), dh = angDiff(this.h, desired);
    this.str = clamp(dh * 2.2, -1, 1) * (this.vF < -0.5 ? -1 : 1);
    const v = this.vF;
    if (Math.abs(dh) > 1.2 && !direct) targetV = Math.min(targetV, 6);
    this.thr = targetV > v + 0.5 ? clamp((targetV - v) / 4, 0.25, 1) : (targetV < v - 1 ? -clamp((v - targetV) / 6, 0.2, 1) : 0);
    this.hb = false;
    // ramming intent near target: police slam into the player
    if (direct && dP < 14 && Math.abs(dh) < 0.6) this.thr = 1;
    // stuck detection
    if (Math.abs(this.vF) < 1 && (targetV > 3)) { this.stuck += dt; if (this.stuck > (mode === 'traffic' ? 4 : 1.6)) { this.stuck = 0; this.rev = 1.2; this.revSteer = -Math.sign(dh || 1); } } else this.stuck = Math.max(0, this.stuck - dt);
  }
  reanchor() {
    // nearest edge heading roughly our way
    let best = null, bd = 1e9, bs = 0;
    const [fx, fz] = this.fwd();
    for (const e of W.edges) {
      if (e.dx * fx + e.dz * fz < 0.3) continue;
      const s = clamp((this.x - e.a.x) * e.dx + (this.z - e.a.z) * e.dz, 0, e.len);
      const px = e.a.x + e.dx * s, pz = e.a.z + e.dz * s, d = hypot(px - this.x, pz - this.z);
      if (d < bd) { bd = d; best = e; bs = s; }
    }
    if (!best) best = pick(W.edges);
    this.ai.e = best; this.ai.s = bs; this.ai.next = null; this.ai.lane = 0;
  }
}

// ---------------- car-car collisions ----------------
export function carCollisions() {
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (Math.abs(a.x - b.x) > 7 || Math.abs(a.z - b.z) > 7) continue;
      const ca = a.circles(), cb = b.circles();
      for (const p of ca) for (const q of cb) {
        const dx = q[0] - p[0], dz = q[1] - p[1], d = hypot(dx, dz), rr = (a.wid + b.wid) * 0.5;
        if (d >= rr || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d, pen = rr - d;
        const ma = a.wreck ? 4 : a.spec.mass, mb = b.wreck ? 4 : b.spec.mass, tot = ma + mb;
        a.x -= nx * pen * mb / tot; a.z -= nz * pen * mb / tot; b.x += nx * pen * ma / tot; b.z += nz * pen * ma / tot;
        const rv = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rv > 0) {
          const jimp = rv * 1.3 / tot;
          a.vx -= nx * jimp * mb; a.vz -= nz * jimp * mb; b.vx += nx * jimp * ma; b.vz += nz * jimp * ma;
          // spin from off-centre hits
          a.yawRate += (Math.random() - 0.5) * rv * 0.08; b.yawRate += (Math.random() - 0.5) * rv * 0.08;
          if (a.type === 'tank' || b.type === 'tank') { const o = a.type === 'tank' ? b : a; if (rv > 1.5) { o.damage(rv * 25, a.type === 'tank' ? a : b); o.lastAttacker = G.player && G.player.car && G.player.car.type === 'tank' ? G.player : null; } }
          if (rv > 5) {
            const dmg = (rv - 4) * 2.2;
            a.damage(dmg / ma, b); b.damage(dmg / mb, a);
            if (rv > 8) sparks((p[0] + q[0]) / 2, 0.8, (p[1] + q[1]) / 2, 10);
            if (a.driver === 'player' || b.driver === 'player') { sfx('crash', Math.min(1, rv / 18)); G.events.emit('carHit', { a, b, rv }); }
          }
        }
      }
    }
  }
}

// ---------------- traffic manager ----------------
export function spawnTraffic(px, pz, minD = 90, maxD = 280) {
  const p = randomLanePoint(minD, maxD, px, pz);
  if (!p) return null;
  if (cars.some(c => Math.abs(c.x - p.x) < 10 && Math.abs(c.z - p.z) < 10)) return null;
  const type = pick(['sedan', 'sedan', 'sedan', 'suv', 'suv', 'pickup', 'coupe', 'van']);
  const c = new Car(type, p.x, p.z, p.h);
  const speed = p.e.limit * 0.8; c.vx = Math.sin(p.h) * speed; c.vz = Math.cos(p.h) * speed;
  c.driver = { npc: true }; c.ai = { mode: 'traffic', e: p.e, s: p.s, lane: p.lane, next: null }; c.cruise = rand(0.8, 1.05);
  return c;
}
export function spawnParked() {
  // curbside on regular streets + in surface lots
  for (let t = 0; t < 30; t++) {
    if (W.parking && Math.random() < 0.4) {
      const lot = pick(W.parking); const x = rand(lot.x0 + 3, lot.x1 - 3), z = Math.random() < 0.5 ? lot.z0 + 4.5 : lot.z1 - 4.5;
      if (cars.some(c => hypot(c.x - x, c.z - z) < 4)) continue;
      return new Car(pick(['sedan', 'suv', 'pickup', 'coupe']), x, z, z < (lot.z0 + lot.z1) / 2 ? Math.PI : 0);
    }
    const e = pick(W.edges); if (e.street.fwy || e.lanes > 1) continue;
    const s = rand(20, Math.max(21, e.len - 20)), off = e.w / 2 - 1.2;
    const x = e.a.x + e.dx * s - e.dz * off, z = e.a.z + e.dz * s + e.dx * off;
    if (cars.some(c => hypot(c.x - x, c.z - z) < 7)) continue;
    const c = new Car(pick(['sedan', 'sedan', 'suv', 'pickup', 'coupe', 'van']), x, z, Math.atan2(e.dx, e.dz)); c.parked = true; return c;
  }
}
export function manageTraffic(dt, px, pz) {
  const Q = G.Q;
  let n = 0; for (const c of cars) if (c.ai && c.ai.mode === 'traffic') n++;
  if (n < Q.traffic && Math.random() < dt * 6) spawnTraffic(px, pz);
  for (let i = cars.length - 1; i >= 0; i--) {
    const c = cars[i]; const d = hypot(c.x - px, c.z - pz);
    if (c.persist || c.driver === 'player') continue;
    if ((c.wreck && c.wreckT <= 0 && d > 60) || (d > 340 && (c.ai?.mode === 'traffic' || !c.driver)) && !c.parked) c.remove();
    else if (c.parked && d > 420) c.remove();
  }
  let parked = 0; for (const c of cars) if (c.parked || (!c.driver && !c.wreck)) parked++;
  if (parked < 40 && Math.random() < dt * 4) { const c = spawnParked(); if (c && hypot(c.x - px, c.z - pz) > 400) c.remove(); }
}

// ---------------- light rail train ----------------
export const train = { s: 0, dir: 1, v: 0, mesh: null, wait: 0, cars: 2 };
export function buildTrain() {
  const g = new THREE.Group();
  const bodyM = new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.35, metalness: 0.4 });
  const glassM = new THREE.MeshStandardMaterial({ color: 0x10161d, roughness: 0.05, metalness: 0.9 });
  const blueM = new THREE.MeshStandardMaterial({ color: 0x1d5fb8, roughness: 0.4, metalness: 0.3 });
  for (let i = 0; i < train.cars; i++) {
    const c = new THREE.Group(); c.position.z = -i * 28;
    const b = new THREE.Mesh(new THREE.BoxGeometry(2.65, 3.3, 27), bodyM); b.position.y = 2.1; b.castShadow = true;
    const w = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.1, 25), glassM); w.position.y = 2.6;
    const s = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.35, 27.05), blueM); s.position.y = 1.35;
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 2), bodyM); r.position.set(0, 4.0, 0);
    c.add(b, w, s, r); g.add(c);
  }
  scene.add(g); train.mesh = g;
}
export function updateTrain(dt) {
  if (!train.mesh) return;
  const L = W.rail.len;
  if (train.wait > 0) { train.wait -= dt; train.v = 0; }
  else {
    const toEnd = train.dir > 0 ? L - train.s : train.s;
    const target = toEnd < 60 ? Math.max(2, toEnd * 0.3) : 16;
    train.v = damp(train.v, target, 0.8, dt);
    train.s += train.dir * train.v * dt;
    if (train.s >= L - 2 || train.s <= 2) { train.dir *= -1; train.wait = 8; train.s = clamp(train.s, 2, L - 2); }
  }
  const p = railPoint(train.s);
  train.mesh.position.set(p.x, 0.2, p.z); train.mesh.rotation.y = p.h + (train.dir < 0 ? Math.PI : 0);
  // second car follows along the track
  const p2 = railPoint(train.s - train.dir * 28);
  const c2 = train.mesh.children[1];
  if (c2) { c2.position.set(0, 0, 0); c2.updateMatrix(); const inv = new THREE.Matrix4().copy(train.mesh.matrixWorld).invert(); const v = new THREE.Vector3(p2.x, 0.2, p2.z).applyMatrix4(inv); c2.position.copy(v); c2.rotation.y = p2.h - p.h; }
  // hazard: anything on the track in front gets smashed
  const fx = Math.sin(train.mesh.rotation.y), fz = Math.cos(train.mesh.rotation.y);
  for (const c of cars) { const dx = c.x - p.x, dz = c.z - p.z, f = dx * fx + dz * fz, l = Math.abs(dx * fz - dz * fx); if (f > -28 * train.cars && f < 15 && l < 2.8 && train.v > 3) { c.vx += fx * train.v * 0.8 + fz * 6; c.vz += fz * train.v * 0.8 - fx * 6; c.damage(train.v * 2, 'train'); } }
  train.pos = p; train.fx = fx; train.fz = fz;
}
