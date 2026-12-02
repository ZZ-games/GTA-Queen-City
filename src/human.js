import { THREE, rand, pick, lerp, clamp, damp } from './core.js';
import { A, weaponMat } from './assets.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// Animated characters: Quaternius Universal Animation Library mannequin (CC0) with
// per-character clothing colours (regions picked from the dominant bone of each vertex)
// and a small blend-tree that layers aiming on the upper body over locomotion.
const SKIN = [0xf1c8a5, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffdbac, 0xa86b3c];
const HAIR = [0x111111, 0x2b1b0e, 0x4a2c17, 0x6b4423, 0xc9a35a, 0x3a3a3a, 0x8a2b1a];
const TOPS = [0xf4f4f4, 0x1f1f24, 0x2a4d8f, 0xb3282d, 0x3d7a4a, 0xe0b83a, 0x7a4fa8, 0xd96b2b, 0x6b7a8f, 0x20b2aa, 0xf2a7c3, 0x8a6d4a];
const BOTS = [0x2b3a55, 0x1d1d22, 0x3c4c63, 0x6b5a45, 0xb9ad94, 0x404040, 0x2f4a3a];
export function makeLook(o = {}) {
  return {
    skin: o.skin ?? pick(SKIN), hair: o.hair ?? pick(HAIR), top: o.top ?? pick(TOPS), bottom: o.bottom ?? pick(BOTS),
    shoes: o.shoes ?? pick([0x111111, 0xf2f2f2, 0x5a3b22, 0x222a3a]), build: o.build ?? rand(0.95, 1.06),
    hat: 'hat' in o ? o.hat : (Math.random() < 0.15 ? pick([0x111111, 0xb3282d, 0x2a4d8f]) : null),
    jacket: 'jacket' in o ? o.jacket : (Math.random() < 0.3 ? pick([0x1f1f24, 0x5a3b22, 0x2b3a55, 0x3d3d3d]) : null),
    vest: o.vest ?? null, beard: o.beard ?? null, sleeves: o.sleeves ?? (Math.random() < 0.5),
  };
}
// region ids: 0 skin, 1 torso, 2 upper arm, 3 forearm, 4 legs, 5 shoes
function regionOf(name) {
  if (/head|neck|hand|f_|thumb/.test(name)) return 0;
  if (/upper_arm/.test(name)) return 2;
  if (/forearm/.test(name)) return 3;
  if (/thigh|shin|hips/.test(name)) return 4;
  if (/foot|toe/.test(name)) return 5;
  return 1;
}
const LOWER = /hips|thigh|shin|foot|toe|^root$/;
let BASE = null;
export async function loadHumanAsset(buf) {
  const gl = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
  const scene = gl.scene;
  scene.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bones = o.skeleton.bones;
    const reg = new Float32Array(si.count);
    for (let i = 0; i < si.count; i++) {
      const ws = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)], is = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)]; let best = is[0], bw = -1; for (let k = 0; k < 4; k++) if (ws[k] > bw) { bw = ws[k]; best = is[k]; }
      reg[i] = regionOf(bones[best].name);
    }
    g.setAttribute('aRegion', new THREE.BufferAttribute(reg, 1));
    o.castShadow = true; o.frustumCulled = false;
  });
  const clips = {};
  for (const c of gl.animations) {
    const strip = c.tracks.filter(t => !(/^root\./.test(t.name) && t.name.endsWith('.position')));
    clips[c.name] = new THREE.AnimationClip(c.name, c.duration, strip);
    clips[c.name + '@L'] = new THREE.AnimationClip(c.name + '@L', c.duration, strip.filter(t => LOWER.test(t.name.split('.')[0])));
    clips[c.name + '@U'] = new THREE.AnimationClip(c.name + '@U', c.duration, strip.filter(t => !LOWER.test(t.name.split('.')[0])));
  }
  BASE = { scene, clips };
}
function clothMat(L) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.02, envMapIntensity: 0.4 });
  m.userData.envScaled = true;
  const sleeve = L.jacket ?? (L.sleeves ? L.top : L.skin);
  const cols = [L.skin, L.vest ?? L.jacket ?? L.top, L.jacket ?? L.top, sleeve, L.bottom, L.shoes].map(c => new THREE.Color(c));
  m.userData.u = { uCol: { value: cols } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRegion; varying float vRegion;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegion = aRegion;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRegion; uniform vec3 uCol[6];')
      .replace('#include <color_fragment>', `#include <color_fragment>
        int r = int(vRegion + 0.5); vec3 cc = uCol[0];
        if (r == 1) cc = uCol[1]; else if (r == 2) cc = uCol[2]; else if (r == 3) cc = uCol[3]; else if (r == 4) cc = uCol[4]; else if (r == 5) cc = uCol[5];
        diffuseColor.rgb = cc;`);
  };
  m.customProgramCacheKey = () => 'qc-human';
  return m;
}
const hairGeo = (() => { const g = new THREE.SphereGeometry(0.135, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5); g.scale(1, 0.85, 1.08); return g; })();
const capGeo = (() => { const a = new THREE.SphereGeometry(0.145, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5); a.scale(1, 0.8, 1.05); const b = new THREE.CylinderGeometry(0.11, 0.11, 0.015, 16, 1, false, -Math.PI / 2, Math.PI); b.scale(1, 1, 1.1); b.translate(0, 0.005, 0.1); return [a, b]; })();
const beardGeo = (() => { const g = new THREE.SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45); g.scale(0.95, 0.9, 1.05); return g; })();

export class Human {
  constructor(look) {
    this.look = look || makeLook();
    const L = this.look;
    this.root = new THREE.Group();
    this.model = skClone(BASE.scene);
    this.mat = clothMat(L);
    this.model.traverse(o => { if (o.isSkinnedMesh) { o.material = this.mat; o.castShadow = true; } if (o.isBone) { if (o.name.replace('.', '') === 'DEF-handR') this.handR = o; if (o.name === 'DEF-head') this.head = o; if (o.name.replace('.', '') === 'DEF-spine003') this.chest = o; if (o.name.replace('.', '') === 'DEF-upper_armR') this.armR = o; } });
    const s = L.build; this.model.scale.set(s, 1, s);
    this.root.add(this.model);
    const hm = new THREE.MeshStandardMaterial({ color: L.hat ?? L.hair, roughness: 0.9 });
    if (L.hat) for (const g of capGeo) { const m = new THREE.Mesh(g, hm); m.position.set(0, 0.15, 0.005); m.castShadow = true; this.head.add(m); }
    else { const m = new THREE.Mesh(hairGeo, hm); m.position.set(0, 0.13, -0.008); this.head.add(m); }
    if (L.beard) { const m = new THREE.Mesh(beardGeo, new THREE.MeshStandardMaterial({ color: L.beard, roughness: 1 })); m.position.set(0, 0.06, 0.02); this.head.add(m); }
    this.mixer = new THREE.AnimationMixer(this.model);
    this.acts = {}; this.w = {};
    this.weaponMesh = null; this.weaponName = null; this.deadT = 0; this.flinch = 0;
    this.lastPunch = 0; this.oneShot = null;
  }
  act(name) {
    let a = this.acts[name];
    if (!a) { a = this.acts[name] = this.mixer.clipAction(BASE.clips[name]); a.enabled = true; a.setEffectiveWeight(0); a.play(); }
    return a;
  }
  one(name, upper) {
    const key = name + (upper ? '@U' : ''); const a = this.act(key);
    a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play();
    this.oneShot = { key, t: BASE.clips[key].duration / (a.timeScale || 1) };
  }
  setWeapon(name) {
    if (this.weaponName === name) return;
    if (this.weaponMesh) { this.weaponMesh.parent.remove(this.weaponMesh); this.weaponMesh = null; }
    this.weaponName = name;
    if (!name || name === 'fists' || !A.weapons[name]) return;
    const m = new THREE.Mesh(A.weapons[name], weaponMat); m.castShadow = true;
    m.rotation.set(Math.PI / 2, 0, Math.PI / 2); m.position.set(0.0, 0.08, 0.025);
    if (name === 'grenade' || name === 'molotov') m.position.set(0, 0.06, 0.03);
    if (name === 'bat') m.rotation.set(-Math.PI / 2, 0, 0);
    this.handR.add(m); this.weaponMesh = m;
  }
  hit() { this.flinch = 1; }
  // st: { speed, aim, pitch, punch, punchSide, dead, air, land, talk, hands, crouch, recoil, reload }
  pose(dt, st) {
    const T = {};
    if (st.dead) {
      if (!this.deadPlaying) {
        this.deadPlaying = true; for (const k in this.acts) this.acts[k].stop(); this.w = {}; this.oneShot = null;
        const a = this.act('Death01'); a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.setEffectiveWeight(1); a.play(); this.w.Death01 = 1;
      }
      this.deadT = Math.min(1, this.deadT + dt); this.mixer.update(dt); return;
    }
    if (this.deadPlaying) { this.deadPlaying = false; for (const k in this.acts) this.acts[k].stop(); this.acts = {}; this.w = {}; this.mixer.stopAllAction(); }
    this.deadT = 0;
    const sp = st.speed || 0, armed = this.weaponName && this.weaponName !== 'fists';
    let loco;
    if (st.air) loco = [['Jump_Loop', 1]];
    else if (st.hands) loco = [['Crouch_Idle_Loop', 1]];
    else if (st.crouch) loco = sp > 0.3 ? [['Crouch_Fwd_Loop', 1]] : [['Crouch_Idle_Loop', 1]];
    else if (sp < 0.25) loco = [[st.talk ? 'Idle_Talking_Loop' : armed && !st.aim ? 'Pistol_Idle_Loop' : 'Idle_Loop', 1]];
    else if (sp < 2.2) { const k = clamp(sp / 1.0, 0, 1); this.act('Walk_Loop').timeScale = clamp(sp / 1.25, 0.6, 1.6); loco = [['Walk_Loop', k]]; if (k < 1) loco.push([armed ? 'Pistol_Idle_Loop' : 'Idle_Loop', 1 - k]); }
    else if (sp < 5.2) { const k = clamp((sp - 2.2) / 1.2, 0, 1); this.act('Jog_Fwd_Loop').timeScale = clamp(sp / 3.6, 0.7, 1.4); this.act('Walk_Loop').timeScale = 1.6; loco = [['Walk_Loop', 1 - k], ['Jog_Fwd_Loop', k]]; }
    else { const k = clamp((sp - 5.2) / 1.2, 0, 1); this.act('Sprint_Loop').timeScale = clamp(sp / 6.6, 0.8, 1.35); this.act('Jog_Fwd_Loop').timeScale = 1.35; loco = [['Jog_Fwd_Loop', 1 - k], ['Sprint_Loop', k]]; }
    const aimW = st.aim ? 1 : 0, reload = st.reload && armed;
    const suffix = aimW || reload ? '@L' : '';
    for (const [n, w] of loco) T[n + suffix] = (T[n + suffix] || 0) + w;
    if (reload) T['Pistol_Reload@U'] = 1;
    else if (aimW) {
      const p = clamp((st.pitch || 0) / 0.6, -1, 1);
      if (p > 0) { T['Pistol_Aim_Up@U'] = p; T['Pistol_Aim_Neutral@U'] = 1 - p; } else { T['Pistol_Aim_Down@U'] = -p; T['Pistol_Aim_Neutral@U'] = 1 + p; }
    }
    const now = performance.now();
    if (st.punch > 0.95 && now - this.lastPunch > 250) { this.lastPunch = now; this.one(st.punchSide ? 'Punch_Cross' : 'Punch_Jab', false); this.act(st.punchSide ? 'Punch_Cross' : 'Punch_Jab').timeScale = 1.6; this.oneShot.t /= 1.6; }
    if (this.flinch > 0.95 && !aimW && !this.oneShot) this.one('Hit_Chest', true);
    this.flinch = Math.max(0, this.flinch - dt * 4);
    if (st.land > 0.6 && !this.oneShot && !st.air) { this.one('Jump_Land', false); this.act('Jump_Land').timeScale = 2.5; this.oneShot.t /= 2.5; }
    if (this.oneShot) {
      const o = this.oneShot; o.t -= dt; T[o.key] = clamp(o.t / 0.1, 0, 1);
      if (!o.key.endsWith('@U')) for (const n in T) if (n !== o.key) T[n] *= 0.1;
      if (o.t <= 0) { this.act(o.key).stop(); this.w[o.key] = 0; this.oneShot = null; }
    }
    const keys = new Set([...Object.keys(this.w), ...Object.keys(T)]);
    for (const k of keys) {
      const target = T[k] || 0, nw = damp(this.w[k] || 0, target, 12, dt), a = this.act(k);
      if (nw < 0.003 && target === 0) { a.setEffectiveWeight(0); delete this.w[k]; continue; }
      a.setEffectiveWeight(nw); this.w[k] = nw;
    }
    this.mixer.update(dt);
    if (st.recoil && this.armR) this.armR.rotation.x -= st.recoil * 0.25;
    if (aimW && this.chest) this.chest.rotation.x -= (st.pitch || 0) * 0.25;
  }
}
let _t = 0; export function tickHumans(dt) { _t += dt; }
