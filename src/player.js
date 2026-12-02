import { THREE, G, scene, camera, rand, rint, clamp, lerp, damp, angDiff, hypot, IS_TOUCH } from './core.js';
import { Human, makeLook } from './human.js';
import { W, collide, groundY, solidAt, zoneName, streetName } from './world.js';
import { cars, Car } from './vehicles.js';
import { peds, Actor } from './actors.js';
import { WEAPONS, ORDER, fire, melee, castShot, pickups, removePickup, spawnShell } from './weapons.js';
import { I, took, setTouchMode } from './input.js';
import { sfx, setEngine } from './audio.js';
import { dust } from './fx.js';
import { prompt } from './hud.js';

export const JAY_LOOK = { skin: 0x7a4a2a, hair: 0x0e0e0e, top: 0xf2f2f2, jacket: 0x2f5a3c, bottom: 0x34507a, shoes: 0xf2f2f2, build: 1.02, hat: 0x1f4fb8, vest: null, beard: 0x141414, sleeves: true };

export class Player {
  constructor(x, z) {
    this.human = new Human(makeLook(JAY_LOOK)); this.root = this.human.root; scene.add(this.root);
    this.x = x; this.z = z; this.y = groundY(x, z); this.h = 0; this.vy = 0; this.onGround = true; this.vx = 0; this.vz = 0;
    this.hp = 100; this.armor = 0; this.money = 250; this.dead = false; this.car = null;
    this.weapons = { fists: { clip: 0, ammo: 0 } }; this.cur = 'fists'; this.cool = 0; this.reloadT = 0; this.punchT = 0;
    this.cam = { yaw: Math.PI, pitch: 0.18, dist: 4.2, fov: 60, lastLook: -9, side: 0.55, aimK: 0 };
    this.speedNow = 0; this.enterT = 0; this.enterCar = null; this.hurtT = 0; this.regenT = 0;
    G.player = this;
  }
  pos() { return this.car ? { x: this.car.x, z: this.car.z } : { x: this.x, z: this.z }; }
  give(w, ammo = 0) {
    const W2 = WEAPONS[w]; if (!this.weapons[w]) this.weapons[w] = { clip: 0, ammo: 0 };
    const s = this.weapons[w]; s.ammo += ammo;
    if (s.clip === 0 && W2.clip) { const n = Math.min(W2.clip, s.ammo); s.clip = n; s.ammo -= n; }
    if (this.cur === 'fists') this.select(w);
  }
  select(w) { if (!this.weapons[w]) return; this.cur = w; this.human.setWeapon(w); this.reloadT = 0; G.events.emit('weapon', w); }
  cycle(dir) {
    const owned = ORDER.filter(w => this.weapons[w] && (w === 'fists' || this.weapons[w].clip + this.weapons[w].ammo > 0));
    const i = owned.indexOf(this.cur); this.select(owned[(i + dir + owned.length) % owned.length]);
  }
  damage(d, src, explosive) {
    if (this.dead || G.cutscene || this.god || (G.cheats && G.cheats.god)) return;
    if (this.car && !explosive) d *= 0.35;
    if (this.armor > 0) { const a = Math.min(this.armor, d * 0.7); this.armor -= a; d -= a; }
    this.hp -= d; this.hurtT = 0.35; this.regenT = 6; this.human.hit();
    G.events.emit('playerHurt', { d, src });
    if (this.hp <= 0) { this.hp = 0; G.events.emit('playerDied', src); }
  }
  // ---------------- update ----------------
  update(dt) {
    if (this.dead) { this.human.pose(dt, { dead: true }); this.root.position.set(this.x, this.y, this.z); return; }
    this.cool -= dt; this.punchT = Math.max(0, this.punchT - dt * 3); this.hurtT = Math.max(0, this.hurtT - dt);
    if (this.regenT > 0) this.regenT -= dt; else if (this.hp < 50) this.hp = Math.min(50, this.hp + dt * 2);
    const ctl = !G.cutscene && !G.menu;
    // weapon selection
    if (ctl) {
      if (took('nextWeapon')) this.cycle(1); if (took('prevWeapon')) this.cycle(-1);
      for (let i = 0; i < 8; i++) if (took('slot' + i)) { const w = ORDER[i]; if (this.weapons[w]) this.select(w); }
      if (took('reload')) this.reload();
      if (took('grenade') && this.weapons.grenade && this.weapons.grenade.clip + this.weapons.grenade.ammo > 0) { const p = this.cur; this.select('grenade'); this.tryFire(true); this.select(p); }
    }
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.finishReload(); }
    if (this.car) this.updateCar(dt, ctl); else this.updateFoot(dt, ctl);
    // pickups
    const px = this.car ? this.car.x : this.x, pz = this.car ? this.car.z : this.z;
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i]; if (Math.abs(p.x - px) > 2.6 || Math.abs(p.z - pz) > 2.6) continue;
      if (p.kind === 'cash') { this.money += p.data.amount; G.events.emit('cash', p.data.amount); sfx('cash'); }
      else if (p.kind === 'health') { if (this.hp >= 100) continue; this.hp = 100; sfx('blip'); }
      else if (p.kind === 'armor') { if (this.armor >= 100) continue; this.armor = 100; sfx('blip'); }
      else if (p.kind === 'weapon') { this.give(p.data.weapon, p.data.ammo); sfx('reload'); G.events.emit('toast', WEAPONS[p.data.weapon].name); }
      else if (p.kind === 'item') { G.events.emit('item', p.data.id); sfx('pass'); }
      removePickup(p);
    }
    this.updateCamera(dt);
  }
  updateFoot(dt, ctl) {
    const c = this.cam, FIRE = I.fire || I.kbFire, aimHeld = ctl && (I.aim || I.aimToggle || I.kbAim || (I.touch && !I.kb && I.fire && this.cur !== 'fists'));
    let mx = ctl ? I.mx : 0, my = ctl ? I.my : 0;
    const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
    let wx = fx * my + rx * mx, wz = fz * my + rz * mx; const l = Math.hypot(wx, wz);
    this.stamina = this.stamina ?? 100; const sprint = I.sprint && !aimHeld && this.stamina > 2 && Math.hypot(mx, my) > 0.1;
    this.stamina = clamp(this.stamina + (sprint ? -14 : 22) * dt, 0, 100);
    const sp = (aimHeld ? 2.6 : sprint ? 7.4 : 4.4) * (G.cheats && G.cheats.fastRun ? 1.7 : 1);
    if (l > 1) { wx /= l; wz /= l; }
    const tvx = wx * sp * Math.min(1, l * 1.2), tvz = wz * sp * Math.min(1, l * 1.2);
    this.vx = damp(this.vx, tvx, this.onGround ? 12 : 2, dt); this.vz = damp(this.vz, tvz, this.onGround ? 12 : 2, dt);
    this.x += this.vx * dt; this.z += this.vz * dt;
    const g = groundY(this.x, this.z);
    if (ctl && took('jump') && this.onGround) { this.vy = G.cheats && G.cheats.superJump ? 16 : 5.8; this.onGround = false; }
    this.vy -= 18 * dt; this.y += this.vy * dt; let landed = 0; if (this.y <= g) { if (!this.onGround) { landed = clamp(-this.vy / 9, 0.2, 1); if (this.vy < -6) dust(this.x, g + 0.1, this.z); } this.y = g; this.vy = 0; this.onGround = true; }
    const r = collide(this.x, this.z, 0.38, this.y + 0.4); this.x = r.x; this.z = r.z;
    // push out of cars; get hit by moving cars
    for (const car of cars) {
      if (Math.abs(car.x - this.x) > 5 || Math.abs(car.z - this.z) > 5) continue;
      for (const [cx, cz] of car.circles()) {
        const dx = this.x - cx, dz = this.z - cz, d = Math.hypot(dx, dz), rad = car.wid * 0.5 + 0.35;
        if (d < rad && d > 1e-4) {
          this.x += dx / d * (rad - d); this.z += dz / d * (rad - d);
          if (car.speed > 6 && car.driver !== 'player') { this.damage(car.speed * 3, car); this.vx = car.vx * 0.8; this.vz = car.vz * 0.8; this.vy = 3; this.onGround = false; sfx('crash'); }
        }
      }
    }
    this.speedNow = Math.hypot(this.vx, this.vz);
    const aiming = aimHeld || (FIRE && ctl && this.cur !== 'fists');
    this.updateLock(dt, aimHeld && (I.kbAim || I.touch && !I.locked));
    const prevH = this.h;
    if (aiming) this.h += angDiff(this.h, c.yaw + Math.PI) * Math.min(1, dt * 18);
    else if (this.speedNow > 0.3) this.h += angDiff(this.h, Math.atan2(this.vx, this.vz)) * Math.min(1, dt * 10);
    const turn = angDiff(prevH, this.h) / Math.max(dt, 1e-3);
    // movement relative to facing (for strafing / backpedal legs while aiming)
    const hfx = Math.sin(this.h), hfz = Math.cos(this.h);
    const lf = this.speedNow > 0.2 ? (this.vx * hfx + this.vz * hfz) / this.speedNow : 1, ls = this.speedNow > 0.2 ? (this.vx * hfz - this.vz * hfx) / this.speedNow : 0;
    this.aiming = aiming && this.cur !== 'fists';
    if (ctl && (FIRE || took('click') && WEAPONS[this.cur].melee)) this.tryFire(false);
    if (!FIRE) { this.spinT = 0; this.semiLatch = false; }
    // enter car (contextual prompt only when one is in reach)
    let best = null, bd = 4.2;
    for (const car of cars) { if (car.wreck) continue; const d = Math.hypot(car.x - this.x, car.z - this.z); if (d < bd) { bd = d; best = car; } }
    if (best && ctl) prompt('F', best.driver && best.driver !== 'player' ? 'Carjack' : 'Get in');
    if (ctl && took('enter') && best) this.getIn(best);
    // footsteps
    if (this.onGround && this.speedNow > 1) { this.stepT = (this.stepT || 0) - dt * this.speedNow; if (this.stepT <= 0) { this.stepT = 1.6; sfx('step', 0.6); } }
    const tw = WEAPONS[this.cur].twoHand;
    this.recoil = Math.max(0, (this.recoil || 0) - dt * 8);
    this.human.pose(dt, { speed: this.speedNow, fwd: lf, side: ls, turn, air: !this.onGround, land: landed, aim: this.aiming, twoHand: tw, punch: this.punchT, punchSide: this.punchSide, pitch: -(c.pitch - 0.12) * 1.2, recoil: this.recoil, reload: this.reloadT > 0 });
    this.root.position.set(this.x, this.y, this.z); this.root.rotation.y = this.h;
  }
  updateLock(dt, want) {
    if (!want) { this.lock = null; return; }
    const ok = a => a && !a.dead && !a.removed && Math.hypot(a.x - this.x, a.z - this.z) < 70;
    if (!ok(this.lock) || took('lockNext')) {
      const fx = -Math.sin(this.cam.yaw), fz = -Math.cos(this.cam.yaw); let best = null, bs = -1;
      for (const a of peds) {
        if (a.dead || a === this.lock || a.kind === 'npc') continue;
        const dx = a.x - this.x, dz = a.z - this.z, d = Math.hypot(dx, dz); if (d > 70 || d < 0.5) continue;
        const facing = (dx * fx + dz * fz) / d; if (facing < 0.3) continue;
        const threat = (a.hostile || a.angryAtPlayer || (a.kind === 'cop' && G.wanted)) ? 1.6 : 1;
        const sc = facing * threat / (1 + d / 40); if (sc > bs) { bs = sc; best = a; }
      }
      this.lock = best;
    }
    if (this.lock) { // swing the camera onto the target
      const a = this.lock, dx = a.x - this.x, dz = a.z - this.z, d = Math.hypot(dx, dz);
      const yaw = Math.atan2(-dx, -dz), pitch = clamp(Math.atan2((this.y + 1.6) - (a.y + 1.2), d) + 0.06, -0.5, 0.8);
      this.cam.yaw += angDiff(this.cam.yaw, yaw) * Math.min(1, dt * 10); this.cam.pitch += (pitch - this.cam.pitch) * Math.min(1, dt * 8);
    }
  }
  aimDir(out) {
    if (this.lock && !this.car) { const a = this.lock; const o = camera.position; out.set(a.x - o.x, a.y + 1.25 - o.y, a.z - o.z).normalize(); return out; }
    // direction from camera through the crosshair; on touch, assist toward the closest valid target
    camera.getWorldDirection(out);
    {
      let best = null, bs = Math.cos(THREE.MathUtils.degToRad(IS_TOUCH ? 16 : this.car ? 8 : 4));
      for (const a of peds) {
        if (a.dead || (a.kind === 'ped' && !a.hostile && !a.angryAtPlayer) || (a.kind === 'cop' && G.wanted === 0) || a.kind === 'npc') continue;
        const dx = a.x - camera.position.x, dy = a.y + 1.2 - camera.position.y, dz = a.z - camera.position.z, d = Math.hypot(dx, dy, dz);
        if (d > 70) continue; const s = (dx * out.x + dy * out.y + dz * out.z) / d; if (s > bs) { bs = s; best = [dx / d, dy / d, dz / d]; }
      }
      if (best) out.set(best[0], best[1], best[2]);
    }
    return out;
  }
  tryFire(forceGrenade) {
    if (this.cool > 0 || this.reloadT > 0) return;
    const w = WEAPONS[this.cur];
    if (w.melee) { this.cool = w.rate; this.punchT = 1; this.punchSide = this.cur === 'bat' ? false : !this.punchSide; melee(this, this.x, this.z, this.h, w.dmg); return; }
    const s = this.weapons[this.cur];
    if (s.clip <= 0) { if (s.ammo > 0) this.reload(); else { sfx('empty'); this.cool = 0.3; if (!forceGrenade) this.cycle(-1); } return; }
    if (!w.auto && !forceGrenade && this.semiLatch) return;
    if (w.spin) { this.spinT = (this.spinT || 0) + (G.dt || 0.016); if (this.spinT < 0.45) return; }
    this.semiLatch = !w.auto;
    if (!(G.cheats && G.cheats.infAmmo)) s.clip--; this.cool = w.rate; this.recoil = w.pellets || w.rocket ? 1 : w.auto ? 0.4 : 0.7;
    const dir = this.aimDir(new THREE.Vector3());
    const mz = new THREE.Vector3();
    if (this.car) mz.set(this.car.x, this.car.y + 1.4, this.car.z).addScaledVector(dir, 1.6);
    else if (this.human.weaponMesh) { this.human.weaponMesh.getWorldPosition(mz); mz.addScaledVector(dir, 0.45); }
    else mz.set(this.x, this.y + 1.4, this.z);
    // aim ray starts level with the player so things behind us aren't hit
    const o = camera.position.clone(); const toP = new THREE.Vector3(this.x - o.x, 0, this.z - o.z); o.addScaledVector(dir, Math.max(0, toP.dot(dir)) + 0.2);
    if (w.rocket || w.thrown) fire(this, this.cur, mz, dir, mz); else fire(this, this.cur, o, dir, mz, this.car ? 0.6 : (this.speedNow > 3 ? 0.7 : 1));
    G.shake = Math.max(G.shake || 0, w.pellets ? 0.35 : w.rocket ? 0.4 : 0.08);
    if (s.clip <= 0 && s.ammo > 0 && !w.thrown) this.reload();
    if (w.thrown && s.clip <= 0 && s.ammo > 0) { s.clip = 1; s.ammo--; }
  }
  reload() { const w = WEAPONS[this.cur], s = this.weapons[this.cur]; if (!w.clip || this.reloadT > 0 || s.ammo <= 0 || s.clip >= w.clip) return; this.reloadT = this.cur === 'shotgun' ? 1.8 : this.cur === 'rpg' ? 2.2 : 1.3; sfx('reload'); }
  finishReload() { const w = WEAPONS[this.cur], s = this.weapons[this.cur]; const n = Math.min(w.clip - s.clip, s.ammo); s.clip += n; s.ammo -= n; }
  getIn(car) {
    if (car.driver && car.driver !== 'player') {
      if (car.type === 'police') { G.events.emit('crime', { heat: 6, why: 'jack-police' }); }
      // drag the driver out
      const lx = Math.cos(car.h), lz = -Math.sin(car.h);
      const a = new Actor('ped', car.x - lx * 2.4, car.z - lz * 2.4); a.flee = 10; a.fleeFrom = this; a.hp = 40;
      G.events.emit('carjack', car);
    }
    if (car.type === 'police' && !car.driver) G.events.emit('crime', { heat: 3, why: 'steal-police' });
    car.driver = 'player'; car.ai = null; car.parked = false; car.persist = true; this.car = car; this.root.visible = false;
    if (this.lastCar && this.lastCar !== car && !this.lastCar.tag) this.lastCar.persist = false;
    this.lastCar = car;
    sfx('door'); setTouchMode(true);
    G.events.emit('enterCar', car);
    if (car.alarmOnEnter) { car.alarm = 6; car.alarmOnEnter = false; }
  }
  getOut() {
    const c = this.car; if (!c) return;
    const lx = Math.cos(c.h), lz = -Math.sin(c.h);
    this.x = c.x - lx * 2.2; this.z = c.z - lz * 2.2; this.y = groundY(this.x, this.z);
    const r = collide(this.x, this.z, 0.4); if (r.hit) { this.x = c.x + lx * 2.2; this.z = c.z + lz * 2.2; }
    this.h = c.h; this.vx = c.vx * 0.5; this.vz = c.vz * 0.5;
    if (c.speed > 12) this.damage(c.speed * 0.8, null);
    c.driver = null; c.thr = 0; this.car = null; this.root.visible = true; sfx('door'); setTouchMode(false); setEngine(false, 0, 0);
    this.cam.yaw = c.h + Math.PI; G.events.emit('exitCar', c);
  }
  updateCar(dt, ctl) {
    const c = this.car;
    if (c.wreck || c.removed) { this.getOut(); if (c.wreck) this.damage(60, null, true); return; }
    this.x = c.x; this.z = c.z; this.y = c.y; this.speedNow = c.speed;
    if (ctl) {
      c.thr = I.touch ? (I.brake ? -1 : clamp(I.my * 1.4, -1, 1)) : I.my;
      if (I.touch && !I.brake && I.my === 0 && I.mx !== 0) c.thr = 0.0;
      c.str = -I.mx; c.hb = I.hb && !c.turret;
      if (c.speed < 3 && I.touch === false && !this.toldExit) { }
      if (took('enter')) { this.getOut(); return; }
      if (took('horn')) { sfx('horn'); G.events.emit('horn', c); }
      if (c.turret) {
        // turret follows the camera; fire shells
        const want = angDiff(c.h, this.cam.yaw + Math.PI);
        c.turretYaw += angDiff(c.turretYaw, want) * Math.min(1, dt * 2.5); c.turret.rotation.y = c.turretYaw;
        c.barrelPitch = damp(c.barrelPitch, clamp(-(this.cam.pitch - 0.25) * 0.8, -0.12, 0.35), 4, dt); c.barrel.rotation.x = c.barrelPitch;
        c.shellCool -= dt;
        if ((I.fire || I.kbFire) && c.shellCool <= 0) {
          c.shellCool = G.cheats && G.cheats.infAmmo ? 0.5 : 1.1;
          const yaw = c.h + c.turretYaw, cp = Math.cos(c.barrelPitch);
          const dir = new THREE.Vector3(Math.sin(yaw) * cp, Math.sin(c.barrelPitch), Math.cos(yaw) * cp);
          const tip = new THREE.Vector3(); c.barrel.localToWorld(tip.set(0, 0, 5.6)); spawnShell(this, tip, dir);
        }
      } else if ((I.fire || I.kbFire) && (WEAPONS[this.cur].cat === 'pistol' || this.cur === 'smg')) this.tryFire(false);
      if (!I.fire && !I.kbFire) this.semiLatch = false;
    } else { c.thr = 0; c.str = 0; c.hb = true; }
    const rpm = clamp(Math.abs(c.vF) / c.spec.maxV, 0, 1);
    const gearRpm = (rpm * 5) % 1 * 0.6 + rpm * 0.4;
    setEngine(true, gearRpm, Math.abs(c.thr));
  }
  updateCamera(dt) {
    const c = this.cam;
    if (G.cutscene) return;
    const sens = I.touch && !I.kb ? 0.0022 : 0.0024;
    if (I.lookX || I.lookY) { c.yaw -= I.lookX * sens; c.pitch = clamp(c.pitch + I.lookY * sens, -0.55, 1.2); c.lastLook = G.time; }
    let tx, ty, tz, dist, side, fov;
    const scoped = !this.car && this.aiming && WEAPONS[this.cur].scope;
    if (this.car) {
      const car = this.car;
      tx = car.x; ty = car.y + 1.6; tz = car.z;
      dist = 5.2 + car.len * (car.turret ? 0.9 : 0.55); side = 0; if (car.turret) ty += 1.5;
      if (!car.turret && G.time - c.lastLook > 1.2 && Math.abs(car.vF) > 2) { const behind = car.h + Math.PI + (car.vF < -1 ? Math.PI : 0); c.yaw += angDiff(c.yaw, behind) * Math.min(1, dt * 2.4); c.pitch = damp(c.pitch, 0.2, 2, dt); }
      fov = 62 + clamp(Math.abs(car.vF) - 10, 0, 40) * 0.45;
    } else {
      tx = this.x; ty = this.y + 1.55; tz = this.z;
      if (!this.aiming && this.speedNow > 1.5 && G.time - c.lastLook > 1.6) { c.yaw += angDiff(c.yaw, this.h + Math.PI) * Math.min(1, dt * 1.1); c.pitch = damp(c.pitch, 0.16, 1.5, dt); }
      c.aimK = damp(c.aimK, this.aiming ? 1 : 0, 12, dt);
      dist = lerp(4.2, 1.9, c.aimK); side = lerp(0.45, 0.72, c.aimK); fov = scoped ? WEAPONS[this.cur].scope : lerp(60, 50, c.aimK);
      if (scoped) { dist = 0.1; side = 0.2; }
    }
    c.dist = damp(c.dist, dist, 6, dt); c.fov = damp(c.fov, fov, scoped ? 20 : 5, dt);
    const cp = Math.cos(c.pitch);
    const bx = Math.sin(c.yaw) * cp, by = Math.sin(c.pitch), bz = Math.cos(c.yaw) * cp;
    const rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
    const px = tx - rx * side, pz = tz - rz * side;
    let f = 1;
    for (let k = 1; k <= 10; k++) { const q = k / 10; if (solidAt(px + bx * c.dist * q, ty + by * c.dist * q + 0.3, pz + bz * c.dist * q, 0.25)) { f = Math.max(0.12, (k - 1.5) / 10); break; } }
    camera.position.set(px + bx * c.dist * f, Math.max(groundY(px, pz) + 0.4, ty + by * c.dist * f + 0.3), pz + bz * c.dist * f);
    const sh = G.shake || 0; if (sh > 0) { camera.position.x += rand(-1, 1) * sh * 0.25; camera.position.y += rand(-1, 1) * sh * 0.25; G.shake = Math.max(0, sh - dt * 2.5); }
    camera.lookAt(px - bx * 10, ty + 0.15 - by * 10, pz - bz * 10);
    if (Math.abs(camera.fov - c.fov) > 0.01) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
  }
  respawn(at) {
    this.dead = false; this.hp = 100; this.x = at.x; this.z = at.z; this.y = groundY(at.x, at.z); this.vy = 0; this.vx = this.vz = 0;
    this.root.visible = true; this.human.deadT = 0; if (this.car) { this.car.driver = null; this.car = null; } setTouchMode(false);
    this.cam.yaw = Math.PI; this.cam.pitch = 0.18;
  }
}
