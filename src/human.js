import { THREE, rand, pick, lerp, clamp, damp } from './core.js';
import { A, weaponMat } from './assets.js';

// Rigid-skinned procedural humanoid: one SkinnedMesh (1 draw call) per character, shared material.
const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'lSh0', 'lUA', 'lFA', 'lHand', 'rSh0', 'rUA', 'rFA', 'rHand', 'lTh', 'lSh', 'lFoot', 'rTh', 'rSh', 'rFoot'];
const PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', lSh0: 'chest', lUA: 'lSh0', lFA: 'lUA', lHand: 'lFA', rSh0: 'chest', rUA: 'rSh0', rFA: 'rUA', rHand: 'rFA', lTh: 'hips', lSh: 'lTh', lFoot: 'lSh', rTh: 'hips', rSh: 'rTh', rFoot: 'rSh' };
const OFF = { hips: [0, 0.97, 0], spine: [0, 0.11, 0], chest: [0, 0.2, 0], neck: [0, 0.25, 0], head: [0, 0.09, 0.01], lSh0: [0.09, 0.2, 0], lUA: [0.11, -0.02, 0], lFA: [0, -0.28, 0], lHand: [0, -0.25, 0], rSh0: [-0.09, 0.2, 0], rUA: [-0.11, -0.02, 0], rFA: [0, -0.28, 0], rHand: [0, -0.25, 0], lTh: [0.095, -0.05, 0], lSh: [0, -0.43, 0], lFoot: [0, -0.42, 0], rTh: [-0.095, -0.05, 0], rSh: [0, -0.43, 0], rFoot: [0, -0.42, 0] };

export const humanMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.02, envMapIntensity: 0.3 }); humanMat.userData.envScaled = true;
const SKIN = [0xf1c8a5, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffdbac, 0xa86b3c];
const HAIR = [0x111111, 0x2b1b0e, 0x4a2c17, 0x6b4423, 0xc9a35a, 0x3a3a3a, 0x8a2b1a];
const TOPS = [0xf4f4f4, 0x1f1f24, 0x2a4d8f, 0xb3282d, 0x3d7a4a, 0xe0b83a, 0x7a4fa8, 0xd96b2b, 0x6b7a8f, 0x20b2aa, 0xf2a7c3, 0x8a6d4a];
const BOTS = [0x2b3a55, 0x1d1d22, 0x3c4c63, 0x6b5a45, 0xb9ad94, 0x404040, 0x2f4a3a];

function part(geo, bone, color, list, bp) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count, bi = BONES.indexOf(bone);
  g.translate(bp[bone].x, bp[bone].y, bp[bone].z);
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), c = new Float32Array(n * 3);
  const cc = new THREE.Color(color);
  for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; c[i * 3] = cc.r; c[i * 3 + 1] = cc.g; c[i * 3 + 2] = cc.b; }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  list.push(g);
}
function merge(gs) {
  const pos = [], nor = [];
  for (const g0 of gs) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return m;
}
// tapered limb hanging down from its joint: open cylinder + rounded ends
function limb(r1, r2, len, seg = 10) {
  const c = new THREE.CylinderGeometry(r1, r2, len, seg, 1, true); c.translate(0, -len / 2, 0);
  const a = new THREE.SphereGeometry(r1, seg, 6); const b = new THREE.SphereGeometry(r2, seg, 6); b.translate(0, -len, 0);
  return merge([c, a, b]);
}
const ell = (rx, ry, rz, ty = 0, tz = 0, seg = 14) => { const g = new THREE.SphereGeometry(1, seg, Math.max(6, seg * 0.7 | 0)); g.scale(rx, ry, rz); g.translate(0, ty, tz); return g; };
const rbox = (x, y, z, ty = 0, tz = 0, tx = 0) => { const g = new THREE.BoxGeometry(x, y, z); g.translate(tx, ty, tz); return g; };

const geoCache = new Map();
export function makeLook(o = {}) {
  return {
    skin: o.skin ?? pick(SKIN), hair: o.hair ?? pick(HAIR), top: o.top ?? pick(TOPS), bottom: o.bottom ?? pick(BOTS),
    shoes: o.shoes ?? pick([0x111111, 0xf2f2f2, 0x5a3b22, 0x222a3a]), build: o.build ?? rand(0.92, 1.1), female: o.female ?? Math.random() < 0.45,
    hat: 'hat' in o ? o.hat : (Math.random() < 0.15 ? pick([0x111111, 0xb3282d, 0x2a4d8f]) : null), jacket: 'jacket' in o ? o.jacket : (Math.random() < 0.3 ? pick([0x1f1f24, 0x5a3b22, 0x2b3a55, 0x3d3d3d]) : null),
    vest: o.vest ?? null, beard: o.beard ?? null, hairStyle: o.hairStyle ?? null, chain: o.chain ?? false, sole: o.sole ?? 0xeeeeee,
  };
}
function buildGeometry(L) {
  const key = JSON.stringify(L); if (geoCache.has(key)) return geoCache.get(key);
  const bp = {};
  for (const b of BONES) { const o = OFF[b]; const p = PARENT[b] ? bp[PARENT[b]] : new THREE.Vector3(); bp[b] = new THREE.Vector3(o[0], o[1], o[2]).add(p); }
  const list = [], f = L.female, s = L.build, J = L.jacket, top = J ?? L.top, sh = f ? 0.86 : 1;
  // pelvis + belt
  part(ell(0.17 * s, 0.11, 0.115), 'hips', L.bottom, list, bp);
  part(new THREE.CylinderGeometry(0.168 * s, 0.168 * s, 0.035, 16).translate(0, 0.075, 0), 'hips', 0x1a1a1a, list, bp);
  // torso
  part(ell(0.15 * s * (f ? 0.9 : 1), 0.14, 0.105, 0.07), 'spine', L.top, list, bp);
  part(ell(0.19 * s * sh, 0.17, 0.12, 0.09), 'chest', L.top, list, bp);
  if (f) part(ell(0.14, 0.06, 0.07, 0.06, 0.07), 'chest', L.top, list, bp);
  if (J) { // open jacket over the tee, with collar
    part(ell(0.206 * s * sh, 0.18, 0.13, 0.08, -0.006), 'chest', J, list, bp);
    part(ell(0.163 * s, 0.15, 0.116, 0.06, -0.004), 'spine', J, list, bp);
    part(rbox(0.085, 0.3, 0.02, 0.06, 0.124), 'chest', L.top, list, bp);
    part(new THREE.TorusGeometry(0.075, 0.022, 6, 14).rotateX(Math.PI / 2).translate(0, 0.25, -0.005), 'chest', J, list, bp);
  }
  if (L.vest) part(ell(0.216 * s, 0.2, 0.14, 0.05), 'chest', L.vest, list, bp);
  if (L.chain) part(new THREE.TorusGeometry(0.068, 0.006, 4, 16).rotateX(Math.PI / 2.4).translate(0, 0.2, 0.06), 'chest', 0xd9b44a, list, bp);
  // neck + head
  part(limb(0.052, 0.058, 0.1).translate(0, 0.1, 0), 'neck', L.skin, list, bp);
  part(ell(0.1, 0.122, 0.112, 0.105, 0.005), 'head', L.skin, list, bp);
  part(ell(0.075, 0.05, 0.08, 0.035, 0.03), 'head', L.skin, list, bp);
  part(rbox(0.026, 0.045, 0.04, 0.1, 0.11), 'head', L.skin, list, bp);
  for (const sx of [-1, 1]) {
    part(ell(0.018, 0.03, 0.012, 0.1).translate(sx * 0.1, 0, 0), 'head', L.skin, list, bp);
    part(ell(0.017, 0.011, 0.008, 0.135, 0.1).translate(sx * 0.038, 0, 0), 'head', 0xf4f1ea, list, bp);
    part(ell(0.008, 0.009, 0.006, 0.135, 0.107).translate(sx * 0.038, 0, 0), 'head', 0x2a1a10, list, bp);
    part(rbox(0.035, 0.008, 0.012, 0.158, 0.1, sx * 0.038), 'head', L.hair, list, bp);
  }
  part(rbox(0.04, 0.008, 0.01, 0.06, 0.112), 'head', 0x7a4038, list, bp);
  const hs = L.hairStyle || (f ? 'long' : 'short');
  if (hs === 'short' || hs === 'fade') { const h = new THREE.SphereGeometry(0.107, 14, 8, 0, Math.PI * 2, 0, Math.PI * (hs === 'fade' ? 0.36 : 0.46)); h.scale(1, 1.05, 1.06); h.translate(0, 0.118, 0); part(h, 'head', L.hair, list, bp); }
  else if (hs === 'long') { const h = new THREE.SphereGeometry(0.113, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.6); h.translate(0, 0.118, -0.008); part(h, 'head', L.hair, list, bp); part(ell(0.1, 0.13, 0.05, 0.03, -0.07), 'head', L.hair, list, bp); }
  if (L.beard) part(ell(0.082, 0.055, 0.075, 0.035, 0.035), 'head', L.beard, list, bp);
  if (L.hat) { part(ell(0.112, 0.07, 0.116, 0.17), 'head', L.hat, list, bp); part(rbox(0.17, 0.016, 0.12, 0.165, 0.11), 'head', L.hat, list, bp); }
  for (const sd of ['l', 'r']) {
    const sx = sd === 'l' ? 1 : -1;
    part(ell(0.07 * s * sh, 0.065, 0.07, -0.01), sd + 'UA', top, list, bp); // deltoid
    part(limb(0.058 * s * sh, 0.046 * s, 0.25), sd + 'UA', top, list, bp);
    part(limb(0.046 * s, 0.036 * s, 0.22), sd + 'FA', J ? top : L.skin, list, bp);
    if (J) part(new THREE.CylinderGeometry(0.043, 0.043, 0.035, 10).translate(0, -0.215, 0), sd + 'FA', 0x222222, list, bp);
    part(rbox(0.07, 0.085, 0.032, -0.05), sd + 'Hand', L.skin, list, bp);
    part(rbox(0.065, 0.045, 0.03, -0.11, 0.005), sd + 'Hand', L.skin, list, bp);
    part(limb(0.012, 0.01, 0.045).rotateZ(sx * 0.6).translate(sx * -0.035, -0.025, 0.012), sd + 'Hand', L.skin, list, bp);
    part(limb(0.085 * s, 0.062 * s, 0.4), sd + 'Th', L.bottom, list, bp);
    part(limb(0.062 * s, 0.047 * s, 0.39), sd + 'Sh', L.bottom, list, bp);
    part(rbox(0.095, 0.075, 0.25, -0.02, 0.05), sd + 'Foot', L.shoes, list, bp);
    part(rbox(0.1, 0.025, 0.26, -0.058, 0.05), sd + 'Foot', L.sole, list, bp);
  }
  const out = { geo: mergeAll(list), bp };
  geoCache.set(key, out); return out;
}
function mergeAll(list) {
  const attrs = ['position', 'normal', 'skinIndex', 'skinWeight', 'color'];
  const g = new THREE.BufferGeometry();
  for (const a of attrs) {
    const arrs = list.map(x => x.attributes[a].array); const len = arrs.reduce((s, x) => s + x.length, 0);
    const T = a === 'skinIndex' ? Uint16Array : Float32Array; const out = new T(len); let o = 0; for (const x of arrs) { out.set(x, o); o += x.length; }
    const sz = list[0].attributes[a].itemSize;
    g.setAttribute(a, a === 'skinIndex' ? new THREE.Uint16BufferAttribute(out, sz) : new THREE.Float32BufferAttribute(out, sz));
  }
  g.computeBoundingSphere(); g.boundingSphere.radius = 1.2; g.boundingSphere.center.set(0, 0.9, 0);
  return g;
}

const R = (b, x = 0, y = 0, z = 0) => b.rotation.set(x, y, z);
export class Human {
  constructor(look) {
    this.look = look || makeLook();
    const { geo } = buildGeometry(this.look);
    const bones = {}; const arr = [];
    for (const b of BONES) { const bone = new THREE.Bone(); bone.name = b; bone.position.fromArray(OFF[b]); bones[b] = bone; arr.push(bone); if (PARENT[b]) bones[PARENT[b]].add(bone); }
    this.root = new THREE.Group();
    this.mesh = new THREE.SkinnedMesh(geo, humanMat);
    this.mesh.add(bones.hips); this.mesh.bind(new THREE.Skeleton(arr)); this.mesh.castShadow = true;
    this.root.add(this.mesh);
    this.b = bones;
    this.phase = rand(0, 6); this.weaponMesh = null; this.weaponName = null;
    this.deadT = 0; this.blend = 0; this.air = 0; this.land = 0; this.lean = 0; this.idleT = rand(0, 10); this.flinch = 0; this.lookY = 0; this.headY = 0;
  }
  setWeapon(name) {
    if (this.weaponName === name) return;
    if (this.weaponMesh) { this.weaponMesh.parent.remove(this.weaponMesh); this.weaponMesh = null; }
    this.weaponName = name;
    if (!name || name === 'fists' || !A.weapons[name]) return;
    const m = new THREE.Mesh(A.weapons[name], weaponMat); m.castShadow = true;
    m.rotation.set(-Math.PI / 2, 0, 0); m.position.set(0, -0.085, 0.02);
    if (name === 'grenade') m.position.set(0, -0.09, 0.03);
    this.b.rHand.add(m); this.weaponMesh = m;
  }
  hit() { this.flinch = 1; }
  // st: { speed, fwd, side, aim, twoHand, punch, punchSide, dead, air, land, turn, crouch, talk, hands, pitch, recoil }
  pose(dt, st) {
    const b = this.b;
    if (st.dead) {
      this.deadT = Math.min(1, this.deadT + dt * 2.2);
      const t = 1 - (1 - this.deadT) ** 3, fd = st.fallDir || 1;
      b.hips.position.y = lerp(0.97, 0.14, t); R(b.hips, lerp(0, -Math.PI / 2 * fd, t), 0, 0.15 * t);
      R(b.spine, 0.1 * t); R(b.chest, 0.15 * t); R(b.head, -0.3 * t, 0.6 * t);
      R(b.lUA, -0.4 * t, 0, 1.3 * t); R(b.rUA, 0.3 * t, 0, -1.1 * t); R(b.lFA, -0.6 * t); R(b.rFA, -0.2 * t);
      R(b.lTh, -0.35 * t, 0, 0.1 * t); R(b.rTh, 0.15 * t, 0, -0.08 * t); R(b.lSh, 0.7 * t); R(b.rSh, 0.2 * t);
      return;
    }
    this.deadT = 0;
    const sp = st.speed || 0, run = clamp((sp - 2.2) / 3.5, 0, 1), sprint = clamp((sp - 5.5) / 2, 0, 1);
    this.blend = damp(this.blend, clamp(sp / 1.6, 0, 1), 10, dt);
    const mv = this.blend;
    const freq = (sp > 0.05 ? lerp(5.4, 8.6, run) + sprint * 1.2 : 0);
    this.phase += dt * freq;
    const ph = this.phase, s1 = Math.sin(ph), c1 = Math.cos(ph);
    const fw = st.fwd ?? 1, sd = st.side ?? 0;
    const strideX = (0.42 + run * 0.45) * mv * fw, strideZ = (0.25 + run * 0.15) * mv * sd;
    this.air = damp(this.air, st.air ? 1 : 0, 12, dt);
    if (st.land) this.land = Math.max(this.land, st.land);
    this.land = Math.max(0, this.land - dt * 3);
    this.flinch = Math.max(0, this.flinch - dt * 4);
    this.lean = damp(this.lean, clamp((st.turn || 0) * 0.08 * (0.3 + run), -0.25, 0.25), 6, dt);
    const crouch = (st.crouch ? 0.32 : 0) + this.land * 0.18;
    // hips / torso
    const bob = Math.abs(c1) * (0.025 + run * 0.045) * mv;
    b.hips.position.y = 0.97 - crouch - bob + run * 0.02 * mv - this.air * 0.05;
    b.hips.position.x = s1 * 0.025 * mv * (1 - run * 0.5);
    R(b.hips, 0, s1 * 0.14 * mv * fw, -this.lean * 0.5 + s1 * 0.04 * mv);
    const forwardLean = run * 0.18 + sprint * 0.12 + crouch * 0.6;
    this.idleT += dt;
    const breathe = Math.sin(this.idleT * 1.7) * 0.025 * (1 - mv * 0.6);
    const shift = Math.sin(this.idleT * 0.45) * 0.035 * (1 - mv);
    R(b.spine, forwardLean * 0.6 + breathe, -s1 * 0.08 * mv * fw, shift + this.lean * 0.6);
    R(b.chest, forwardLean * 0.4 - breathe * 0.5 - this.flinch * 0.25, -s1 * 0.16 * mv * fw, this.lean * 0.4);
    if (mv < 0.2 && Math.random() < dt * 0.25) this.lookY = rand(-0.5, 0.5);
    this.headY = damp(this.headY, mv < 0.2 && !st.aim ? this.lookY : 0, 3, dt);
    R(b.neck, -forwardLean * 0.6, 0, 0);
    R(b.head, -breathe * 0.4 + this.flinch * 0.2, this.headY, -this.lean * 0.3);
    // legs: hip swing, lagging knee bend, heel-toe roll
    for (const [T, S, F, sgn] of [[b.lTh, b.lSh, b.lFoot, 1], [b.rTh, b.rSh, b.rFoot, -1]]) {
      const p = ph + (sgn > 0 ? 0 : Math.PI), sw = Math.sin(p);
      const knee = Math.max(0, Math.sin(p + 1.3)) * (0.55 + run * 0.95) * mv + crouch * 1.7 + this.air * (sgn > 0 ? 1.4 : 0.6);
      T.rotation.set(-sw * strideX - crouch * 0.85 - this.air * (sgn > 0 ? 0.9 : 0.2), 0, sw * strideZ * 0.6 + sgn * 0.02 + shift * sgn * 0.3);
      S.rotation.set(knee, 0, 0);
      F.rotation.set(-Math.max(0, -Math.sin(p + 0.4)) * 0.35 * mv + Math.max(0, Math.sin(p - 0.6)) * 0.25 * mv - crouch * 0.4 + this.air * 0.3, 0, 0);
    }
    // arms
    const armed = this.weaponName && this.weaponName !== 'fists';
    R(b.lSh0, 0, 0, 0.02 - breathe); R(b.rSh0, 0, 0, -0.02 + breathe);
    if (st.aim) {
      const p = st.pitch || 0;
      b.chest.rotation.x -= p * 0.35; b.chest.rotation.y = 0; b.spine.rotation.y = 0;
      R(b.rUA, -Math.PI / 2 + p * 0.7, 0.05, 0.08 - this.flinch * 0.1); R(b.rFA, -0.06); R(b.rHand);
      if (st.twoHand) { R(b.lUA, -Math.PI / 2 + p * 0.7 + 0.15, 0, -0.85); R(b.lFA, -0.25, 0, 0.75); R(b.lHand, 0, 0, 0.3); }
      else { R(b.lUA, -1.2 + p * 0.5, 0, -0.55); R(b.lFA, -0.6, 0, 0.6); R(b.lHand); }
      b.head.rotation.x = p * 0.5;
      if (st.recoil) { b.rUA.rotation.x -= st.recoil * 0.18; b.lUA.rotation.x -= st.recoil * 0.12; b.chest.rotation.x -= st.recoil * 0.05; }
    } else if (st.punch > 0) {
      const k = Math.sin(st.punch * Math.PI), left = st.punchSide;
      const A1 = left ? b.lUA : b.rUA, F1 = left ? b.lFA : b.rFA, A2 = left ? b.rUA : b.lUA, F2 = left ? b.rFA : b.lFA, sg = left ? 1 : -1;
      R(A1, -1.5 * k - 0.3, 0, sg * (0.25 - 0.2 * k)); R(F1, -1.5 * (1 - k)); R(A2, -0.9, 0, -sg * 0.35); R(F2, -1.8);
      b.chest.rotation.y = sg * 0.55 * k; b.spine.rotation.y = sg * 0.2 * k;
    } else if (st.talk) {
      const t = this.idleT * 2 + this.phase;
      R(b.rUA, -0.35 + Math.sin(t) * 0.2, 0, -0.18); R(b.rFA, -0.9 + Math.sin(t * 1.3) * 0.35);
      R(b.lUA, -0.15 + Math.sin(t * 0.7) * 0.1, 0, 0.18); R(b.lFA, -0.5); b.head.rotation.x = Math.sin(t * 0.8) * 0.07;
    } else if (st.hands) {
      R(b.rUA, -2.6, 0, -0.3); R(b.lUA, -2.6, 0, 0.3); R(b.rFA, -0.7); R(b.lFA, -0.7);
    } else if (armed && st.twoHand) { // low-ready carry for long guns
      R(b.rUA, -0.45 - run * 0.2, 0, -0.15); R(b.rFA, -1.05); R(b.lUA, -0.7 - run * 0.2, 0, -0.5); R(b.lFA, -1.25, 0, 0.6); R(b.rHand); R(b.lHand);
    } else {
      const armSw = s1 * (0.38 + run * 0.6) * mv * Math.max(0.3, Math.abs(fw));
      R(b.lUA, armSw - this.air * 0.9, 0, 0.12 + run * 0.12 + this.air * 0.5 + shift * 0.3);
      R(b.rUA, -armSw - this.air * 0.9, 0, -0.12 - run * 0.12 - this.air * 0.5 + shift * 0.3);
      const el = 0.18 + run * 1.15 + mv * 0.15;
      R(b.lFA, -el - Math.max(0, -s1) * 0.25 * run); R(b.rFA, -el - Math.max(0, s1) * 0.25 * run);
      R(b.lHand, 0, 0, 0.1); R(b.rHand, 0, 0, -0.1);
      if (armed) { R(b.rUA, -armSw * 0.6, 0, -0.14); R(b.rFA, -0.5 - run * 0.8); }
    }
  }
}
let _t = 0; export function tickHumans(dt) { _t += dt; }
