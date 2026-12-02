import { THREE, G, scene, rand, rint, pick, clamp, lerp, damp, angDiff, hypot } from './core.js';
import { Human, makeLook } from './human.js';
import { W, collide, groundY, rayWorld } from './world.js';
import { cars } from './vehicles.js';
import { WEAPONS, fire, melee, spawnPickup } from './weapons.js';
import { blood } from './fx.js';

export const peds = [];
G.peds = peds;
const _v = new THREE.Vector3(), _o = new THREE.Vector3(), _m = new THREE.Vector3();

export class Actor {
  constructor(kind, x, z, look) {
    this.kind = kind; // 'ped' | 'enemy' | 'cop' | 'npc'
    this.human = new Human(look || makeLook(kind === 'cop' ? { top: 0x1b2a4a, bottom: 0x1b2a4a, jacket: null, hat: 0x111827, vest: 0x2b2f36, shoes: 0x111111 } : {}));
    this.root = this.human.root; scene.add(this.root);
    this.x = x; this.z = z; this.y = groundY(x, z); this.h = rand(0, 6.28); this.vx = 0; this.vz = 0;
    this.hp = kind === 'cop' ? 110 : kind === 'enemy' ? 100 : 60; this.dead = false; this.deadT = 0;
    this.state = 'walk'; this.speed = 0; this.weapon = null; this.cool = rand(0.5, 1.5); this.burst = 0; this.flee = 0; this.aim = false;
    this.team = kind === 'cop' ? 'police' : kind === 'enemy' ? 'gang' : 'civ'; this.hostile = kind === 'enemy';
    this.accuracy = kind === 'cop' ? 0.55 : kind === 'enemy' ? 0.5 : 0.3; this.punchT = 0; this.talk = false; this.fallDir = 1; this.loop = null;
    this.persist = false; this.tag = null; this.money = rint(5, 45);
    peds.push(this); this.sync();
  }
  setWeapon(w) { this.weapon = w; this.human.setWeapon(w); }
  sync() { this.root.position.set(this.x, this.y, this.z); this.root.rotation.y = this.h; }
  remove() { scene.remove(this.root); const i = peds.indexOf(this); if (i >= 0) peds.splice(i, 1); this.removed = true; }
  damage(d, src, dir, explosive) {
    if (this.dead) return;
    this.hp -= d; this.human.hit();
    if (src === G.player) { this.angryAtPlayer = true; G.events.emit('pedHurt', this); }
    if (this.kind === 'ped') { this.flee = 12; this.fleeFrom = src; if (this.weapon && Math.random() < 0.6) this.hostile = true; }
    if (dir) { this.vx += dir.x * (explosive ? 9 : 1.5); this.vz += dir.z * (explosive ? 9 : 1.5); this.fallDir = 1; }
    if (this.hp <= 0) this.die(src);
  }
  die(src) {
    this.dead = true; this.deadT = 25; this.speed = 0; this.human.setWeapon(null);
    if (this.onDeath) this.onDeath(src);
    G.events.emit('death', { a: this, src });
    // drops
    if (!this.noDrop) {
      if (Math.random() < 0.8) spawnPickup('cash', this.x + rand(-0.5, 0.5), this.z + rand(-0.5, 0.5), { amount: this.kind === 'enemy' ? rint(40, 160) : this.money, life: 40 });
      if ((this.kind === 'enemy' || this.kind === 'cop') && this.weapon && this.weapon !== 'fists') spawnPickup('weapon', this.x + 0.6, this.z, { weapon: this.weapon, ammo: WEAPONS[this.weapon].clip * 2, life: 40 });
    }
  }
  canSee(tx, ty, tz) {
    const ox = this.x, oy = this.y + 1.6, oz = this.z, dx = tx - ox, dy = ty - oy, dz = tz - oz, d = Math.hypot(dx, dy, dz);
    return rayWorld(ox, oy, oz, dx / d, dy / d, dz / d, d - 1, 1.5) === Infinity;
  }
  update(dt) {
    if (this.dead) {
      this.deadT -= dt; this.vx *= Math.exp(-5 * dt); this.vz *= Math.exp(-5 * dt); this.x += this.vx * dt; this.z += this.vz * dt;
      this.human.pose(dt, { dead: true, fallDir: this.fallDir }); this.sync(); return;
    }
    this.cool -= dt; this.punchT = Math.max(0, this.punchT - dt * 2.5);
    let tx = this.x, tz = this.z, want = 0, face = null; this.aim = false;
    const P = G.player, pp = P ? P.pos() : null;
    const dP = pp ? hypot(pp.x - this.x, pp.z - this.z) : 1e9;
    const hostileToPlayer = P && !P.dead && (this.hostile || (this.kind === 'cop' && G.wanted >= 1) || this.angryAtPlayer && this.weapon);
    if (this.script) { const r = this.script(dt, this); if (r) { tx = r.x; tz = r.z; want = r.v || 0; face = r.face ?? null; this.aim = !!r.aim; } }
    else if (hostileToPlayer && dP < (this.kind === 'cop' ? 90 : 70)) {
      // combat AI
      const armed = this.weapon && this.weapon !== 'fists';
      const lethal = this.kind !== 'cop' || G.wanted >= 2;
      const see = dP < 6 || (this.seeT = (this.seeT || 0) - dt) > 0 || (this.canSee(pp.x, (P.car ? P.car.y + 1 : P.y + 1.2), pp.z) ? ((this.seeT = 0.8), true) : false);
      if (!lethal || !armed) {
        // run up to the player: cops arrest, unarmed thugs punch
        tx = pp.x; tz = pp.z; want = dP > 1.6 ? 5.5 : 0; face = Math.atan2(pp.x - this.x, pp.z - this.z);
        if (dP < 1.8) { if (this.kind === 'cop' && !lethal) { G.events.emit('arrestAttempt', this); this.hands = false; } else if (this.cool <= 0) { this.cool = 0.8; this.punchT = 1; melee(this, this.x, this.z, this.h); } }
      } else {
        const pref = this.weapon === 'shotgun' ? 8 : this.weapon === 'sniper' ? 50 : 16;
        face = Math.atan2(pp.x - this.x, pp.z - this.z);
        if (!see) { tx = pp.x; tz = pp.z; want = 5; }
        else {
          this.aim = true;
          // strafe around the player at preferred range
          this.strafe = this.strafe || (Math.random() < 0.5 ? -1 : 1); if (Math.random() < dt * 0.3) this.strafe *= -1;
          const ux = (pp.x - this.x) / dP, uz = (pp.z - this.z) / dP;
          const k = dP > pref + 4 ? 1 : dP < pref - 4 ? -1 : 0;
          tx = this.x + ux * k * 4 + -uz * this.strafe * 3; tz = this.z + uz * k * 4 + ux * this.strafe * 3; want = k === 0 ? 1.6 : 3.2;
          if (this.cool <= 0) {
            const w = WEAPONS[this.weapon];
            if (this.burst <= 0) { this.burst = w.auto ? rint(3, 7) : 1; }
            this.burst--; this.cool = this.burst > 0 ? w.rate : rand(0.7, 1.6) * (this.kind === 'cop' ? 1 : 1.2);
            this.shoot(pp, P);
          }
        }
      }
    } else if (this.flee > 0) {
      this.flee -= dt;
      const src = this.fleeFrom && this.fleeFrom.x !== undefined ? this.fleeFrom : pp || this;
      const ax = this.x - src.x, az = this.z - src.z, l = hypot(ax, az) || 1;
      tx = this.x + ax / l * 5; tz = this.z + az / l * 5; want = 6.2;
      if (this.flee < 6 && Math.random() < dt * 0.2) { this.cower = 3; }
    } else if (this.kind === 'npc') {
      want = 0; if (pp && dP < 6) face = Math.atan2(pp.x - this.x, pp.z - this.z);
    } else {
      // sidewalk wandering around block loops
      if (!this.loop) this.attachLoop();
      const L = this.loop; if (L) {
        const c = this.corner, cs = [[L.x0, L.z0], [L.x1, L.z0], [L.x1, L.z1], [L.x0, L.z1]];
        const tgt = cs[c]; tx = tgt[0]; tz = tgt[1]; want = this.walkSpeed || (this.walkSpeed = rand(1.2, 1.7));
        if (hypot(tgt[0] - this.x, tgt[1] - this.z) < 1.2) this.corner = (c + this.dir + 4) % 4;
      }
    }
    if (this.cower > 0) { this.cower -= dt; want = 0; }
    // steering
    const dx = tx - this.x, dz = tz - this.z, d = hypot(dx, dz);
    let mvx = 0, mvz = 0;
    if (d > 0.3 && want > 0) { mvx = dx / d * want; mvz = dz / d * want; }
    // avoid cars that are coming at us
    for (const c of cars) {
      if (Math.abs(c.x - this.x) > 14 || Math.abs(c.z - this.z) > 14) continue;
      const sp = c.speed; const dd = hypot(c.x - this.x, c.z - this.z);
      if (dd < c.len * 0.45 + 0.4 && sp > 4) { this.hitByCar(c, sp); return; }
      if (sp > 6 && dd < 9 && this.kind !== 'npc') { const rx = this.x - c.x, rz = this.z - c.z; mvx += rx / dd * 5; mvz += rz / dd * 5; if (this.kind === 'ped' && this.flee <= 0) { this.flee = 2; this.fleeFrom = c; } }
    }
    this.vx = damp(this.vx, mvx, 8, dt); this.vz = damp(this.vz, mvz, 8, dt);
    this.x += this.vx * dt; this.z += this.vz * dt;
    const r = collide(this.x, this.z, 0.35, this.y + 0.5); this.x = r.x; this.z = r.z;
    if (r.hit && this.loop && !this.flee) this.corner = (this.corner + this.dir + 4) % 4;
    this.y = damp(this.y, groundY(this.x, this.z), 15, dt);
    this.speed = hypot(this.vx, this.vz);
    const fh = face ?? (this.speed > 0.3 ? Math.atan2(this.vx, this.vz) : this.h);
    this.h += angDiff(this.h, fh) * Math.min(1, dt * 10);
    const tw = this.weapon && WEAPONS[this.weapon]?.twoHand;
    this.human.pose(dt, { speed: this.speed, aim: this.aim, twoHand: tw, punch: this.punchT, talk: this.talk && this.speed < 0.3, hands: this.cower > 0 || this.handsUp, pitch: this.aimPitch || 0 });
    this.sync();
  }
  shoot(pp, P) {
    const tY = P.car ? P.car.y + 1.0 : P.y + 1.2;
    _o.set(this.x + Math.sin(this.h) * 0.5, this.y + 1.45, this.z + Math.cos(this.h) * 0.5);
    _v.set(pp.x - _o.x, tY - _o.y, pp.z - _o.z); const dist = _v.length(); _v.normalize();
    this.aimPitch = Math.asin(clamp(_v.y, -1, 1));
    // accuracy falls with distance and target movement
    const ps = P.car ? P.car.speed : P.speedNow || 0;
    const miss = (1 - this.accuracy) * 0.06 + dist * 0.0009 + ps * 0.004;
    _v.x += rand(-miss, miss); _v.y += rand(-miss, miss) * 0.6; _v.z += rand(-miss, miss); _v.normalize();
    fire(this, this.weapon, _o, _v, _o, 1);
  }
  hitByCar(c, sp) {
    const dir = new THREE.Vector3(c.vx, 0, c.vz).normalize();
    this.vx = c.vx * 0.9; this.vz = c.vz * 0.9;
    this.damage(sp * 6, c.driver === 'player' ? G.player : c, dir);
    blood(this.x, this.y + 1, this.z);
    if (c.driver === 'player') G.events.emit('pedRunOver', this);
    c.vx *= 0.92; c.vz *= 0.92;
  }
  attachLoop() {
    let best = null, bd = 1e9;
    for (const L of W.loops) { const cx = clamp(this.x, L.x0, L.x1), cz = clamp(this.z, L.z0, L.z1); const d = hypot(cx - this.x, cz - this.z); if (d < bd) { bd = d; best = L; } }
    this.loop = best; this.dir = Math.random() < 0.5 ? 1 : -1; this.corner = rint(0, 3);
  }
}

export function spawnPedNear(px, pz) {
  for (let t = 0; t < 10; t++) {
    const L = pick(W.loops); if (!L) return;
    const side = rint(0, 3); let x, z;
    if (side === 0) { x = rand(L.x0, L.x1); z = L.z0; } else if (side === 1) { x = L.x1; z = rand(L.z0, L.z1); } else if (side === 2) { x = rand(L.x0, L.x1); z = L.z1; } else { x = L.x0; z = rand(L.z0, L.z1); }
    const d = hypot(x - px, z - pz); if (d < 45 || d > 170) continue;
    const a = new Actor('ped', x, z); a.loop = L; a.dir = Math.random() < 0.5 ? 1 : -1; a.corner = rint(0, 3);
    if (Math.random() < 0.06) a.setWeapon('pistol');
    return a;
  }
}
export function managePeds(dt, px, pz) {
  let n = 0; for (const p of peds) if (p.kind === 'ped') n++;
  if (n < G.Q.peds && Math.random() < dt * 8) spawnPedNear(px, pz);
  for (let i = peds.length - 1; i >= 0; i--) {
    const p = peds[i]; if (p.persist) { if (p.dead && p.deadT < -60) p.remove(); continue; }
    const d = hypot(p.x - px, p.z - pz);
    if (d > 220 || (p.dead && p.deadT <= 0)) p.remove();
  }
}
// gunfire / explosions scare civilians
export function scareAround(x, z, r) {
  for (const p of peds) if (p.kind === 'ped' && !p.dead && hypot(p.x - x, p.z - z) < r) { p.flee = rand(8, 14); p.fleeFrom = { x, z }; if (p.weapon && Math.random() < 0.3) p.hostile = true; }
}
export function spawnEnemy(x, z, weapon = 'pistol', o = {}) {
  const look = makeLook(Object.assign({ top: pick([0x1f1f24, 0x3a3a3a, 0x2b2b30]), jacket: pick([0x111111, 0x2a2a2a, null]), bottom: 0x1d1d22, hat: Math.random() < 0.4 ? 0x111111 : null, female: false }, o.look || {}));
  const a = new Actor('enemy', x, z, look); a.setWeapon(weapon); a.hp = o.hp ?? 100; a.accuracy = o.accuracy ?? 0.5; a.persist = true; a.tag = o.tag || null; a.hostile = true;
  return a;
}
export function spawnCop(x, z, weapon) {
  const a = new Actor('cop', x, z); a.setWeapon(weapon || (G.wanted >= 4 ? 'rifle' : G.wanted >= 3 ? 'smg' : 'pistol')); a.hostile = false; a.copUnit = true;
  return a;
}
