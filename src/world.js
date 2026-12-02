import { THREE, G, scene, rand, rint, pick, clamp, hypot, nightMix } from './core.js';
import { makeTextures } from './textures.js';
import MAP from './data/map.json';
import { mergeVertices as mergeVerts } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const W = { gantries: [], map: MAP, colliders: [], grid: new Map(), blocks: [], nodes: [], edges: [], V: [], H: [], loops: [], pois: {}, anim: [] };
const CELL = 40;
const SIDEWALK_Y = 0.15;
let T;

// ---------------- geometry builder ----------------
class GB {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  tri(a, b, c, na, uva, uvb, uvc, col) {
    this.p.push(...a, ...b, ...c); this.n.push(...na, ...na, ...na); this.u.push(...uva, ...uvb, ...uvc);
    for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b);
  }
  quad(a, b, c, d, n, ua, ub, uc, ud, col) { this.tri(a, b, c, n, ua, ub, uc, col); this.tri(a, c, d, n, ua, uc, ud, col); }
  // axis-aligned box walls with world-scaled UVs (cw x fh texture cell size)
  box(x0, x1, y0, y1, z0, z1, col, o = {}) {
    const su = o.su || 12.8, sv = o.sv || 14.4, uo = o.uo || 0, vo = o.vo || 0;
    const V = (y) => (y + vo) / sv;
    const walls = [
      [[x0, z1], [x1, z1], [0, 0, 1]], [[x1, z1], [x1, z0], [1, 0, 0]],
      [[x1, z0], [x0, z0], [0, 0, -1]], [[x0, z0], [x0, z1], [-1, 0, 0]]];
    let acc = uo;
    for (const [a, b, n] of walls) {
      const L = hypot(b[0] - a[0], b[1] - a[1]);
      const u0 = acc / su, u1 = (acc + L) / su; acc += L;
      if (o.skipWalls) continue;
      this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], n, [u0, V(y0)], [u1, V(y0)], [u1, V(y1)], [u0, V(y1)], col);
    }
    if (o.top && o.roof) o.roof.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [x0 / 8, z1 / 8], [x1 / 8, z1 / 8], [x1 / 8, z0 / 8], [x0 / 8, z0 / 8], o.roofCol || WHITE);
  }
  flat(x0, x1, z0, z1, y, col, s = 8) {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [x0 / s, z1 / s], [x1 / s, z1 / s], [x1 / s, z0 / s], [x0 / s, z0 / s], col);
  }
  // oriented thin quad on the ground (markings) from (ax,az) to (bx,bz) with width w
  strip(ax, az, bx, bz, w, y, col) {
    const dx = bx - ax, dz = bz - az, L = hypot(dx, dz) || 1, nx = -dz / L * w / 2, nz = dx / L * w / 2;
    this.quad([ax - nx, y, az - nz], [ax + nx, y, az + nz], [bx + nx, y, bz + nz], [bx - nx, y, bz - nz], [0, 1, 0], [0, 0], [1, 0], [1, L / 8], [0, L / 8], col);
  }
  obox(cx, cy, cz, sx, sy, sz, rotY, col) { // rotated box (props)
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const N = (x, z) => [x * c + z * s, 0, -x * s + z * c];
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, U = [0, 0];
    this.quad(P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), N(0, 1), U, U, U, U, col);
    this.quad(P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), N(0, -1), U, U, U, U, col);
    this.quad(P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), N(1, 0), U, U, U, U, col);
    this.quad(P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), N(-1, 0), U, U, U, U, col);
    this.quad(P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), [0, 1, 0], U, U, U, U, col);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere(); return g;
  }
  mesh(mat, shadow = true) { const m = new THREE.Mesh(this.geo(), mat); m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); return m; }
}
const WHITE = new THREE.Color(1, 1, 1);
const col = (h) => new THREE.Color(h);

// ---------------- colliders ----------------
export function addCollider(x0, x1, z0, z1, h, tag) {
  const o = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), h, tag };
  W.colliders.push(o);
  for (let i = Math.floor(o.x0 / CELL); i <= Math.floor(o.x1 / CELL); i++)
    for (let j = Math.floor(o.z0 / CELL); j <= Math.floor(o.z1 / CELL); j++) {
      const k = i * 4096 + j; let a = W.grid.get(k); if (!a) W.grid.set(k, a = []); a.push(o);
    }
  return o;
}
const _near = [];
function near(x, z) {
  _near.length = 0;
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const l = W.grid.get(a * 4096 + b); if (l) for (const o of l) if (!_near.includes(o)) _near.push(o); }
  return _near;
}
const R = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };
export function collide(x, z, r, y = 0) {
  R.hit = false; R.nx = 0; R.nz = 0;
  for (const o of near(x, z)) {
    if (y > o.h) continue;
    const cx = clamp(x, o.x0, o.x1), cz = clamp(z, o.z0, o.z1);
    const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      let nx, nz, pen;
      if (d2 < 1e-8) {
        const dl = x - o.x0, dr = o.x1 - x, dt = z - o.z0, db = o.z1 - z, m = Math.min(dl, dr, dt, db);
        if (m === dl) { nx = -1; nz = 0; } else if (m === dr) { nx = 1; nz = 0; } else if (m === dt) { nx = 0; nz = -1; } else { nx = 0; nz = 1; }
        pen = m + r;
      } else { const d = Math.sqrt(d2); nx = dx / d; nz = dz / d; pen = r - d; }
      x += nx * pen; z += nz * pen; R.hit = true; R.nx += nx; R.nz += nz;
    }
  }
  const B = MAP.bounds, m = 40;
  if (x < B.x0 - m) { x = B.x0 - m; R.hit = true; R.nx += 1; } if (x > B.x1 + m) { x = B.x1 + m; R.hit = true; R.nx -= 1; }
  if (z < B.z0 - m) { z = B.z0 - m; R.hit = true; R.nz += 1; } if (z > B.z1 + m) { z = B.z1 + m; R.hit = true; R.nz -= 1; }
  R.x = x; R.z = z; return R;
}
export function solidAt(x, y, z, pad = 0) {
  for (const o of near(x, z)) if (y < o.h + pad && x > o.x0 - pad && x < o.x1 + pad && z > o.z0 - pad && z < o.z1 + pad) return true;
  return y < 0;
}
// march a segment; returns distance to first solid or Infinity
export function rayWorld(ox, oy, oz, dx, dy, dz, maxD, step = 1.2) {
  for (let t = 0.5; t < maxD; t += step) if (solidAt(ox + dx * t, oy + dy * t, oz + dz * t)) return t;
  return Infinity;
}
export function groundY(x, z) {
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
  const l = W.blockGrid.get(i * 4096 + j);
  if (l) for (const b of l) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return b.y;
  return 0;
}
export function streetName(x, z) {
  let best = null, bd = 1e9;
  for (const s of W.V) if (z > s.z0 - 5 && z < s.z1 + 5) { const d = Math.abs(x - s.x); if (d < bd) { bd = d; best = s.name; } }
  for (const s of W.H) if (x > s.x0 - 5 && x < s.x1 + 5) { const d = Math.abs(z - s.z); if (d < bd) { bd = d; best = s.name; } }
  return best || '';
}
export function zoneName(x, z) {
  for (const zn of MAP.zones) if (x >= zn.x0 && x < zn.x1 && z >= zn.z0 && z < zn.z1) return zn.name;
  return 'Uptown';
}

// ---------------- materials ----------------
let M;
function makeMaterials() {
  const fac = (s, extra) => { const [map, em, nm] = s === 'store' ? T.store : T.facades[s]; return new THREE.MeshStandardMaterial(Object.assign({ map, emissiveMap: em, normalMap: nm, normalScale: new THREE.Vector2(0.9, 0.9), emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true }, extra)); };
  M = {
    road: new THREE.MeshStandardMaterial({ map: T.asphalt, roughnessMap: T.asphaltRough, normalMap: T.asphaltN, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95, metalness: 0.0, color: 0xd8d4cc, envMapIntensity: 0.25 }),
    store: fac('store', { roughness: 0.35, metalness: 0.2 }),
    concrete: new THREE.MeshStandardMaterial({ map: T.concrete, roughness: 0.9 }),
    walk: new THREE.MeshStandardMaterial({ map: T.sidewalk, normalMap: T.sidewalkN, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.92, vertexColors: true }),
    grass: new THREE.MeshStandardMaterial({ map: T.grass, roughness: 1 }),
    mark: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    roof: new THREE.MeshStandardMaterial({ map: T.roof, roughness: 0.95, vertexColors: true }),
    glass: fac('glass', { roughness: 0.08, metalness: 0.9 }),
    office: fac('office', { roughness: 0.75, metalness: 0.05 }),
    brick: fac('brick', { roughness: 0.9, metalness: 0 }),
    apartment: fac('apartment', { roughness: 0.8, metalness: 0 }),
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.8 }),
    emit: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true }),
    ballast: new THREE.MeshStandardMaterial({ map: T.ballast, roughness: 1 }),
    field: new THREE.MeshStandardMaterial({ map: T.field, roughness: 0.95 }),
  };
  M.glass.envMapIntensity = 1.6; // scaled by ENV_K
  W.M = M;
}

// ---------------- roads & graph ----------------
function buildNetwork() {
  for (const s of MAP.vstreets) W.V.push({ ...s, fwy: false });
  for (const s of MAP.hstreets) W.H.push({ ...s, fwy: false });
  for (const f of MAP.freeways) {
    if (f.kind === 'v') W.V.push({ name: f.name, x: f.pos, z0: f.a, z1: f.b, w: f.w, fwy: true });
    else W.H.push({ name: f.name, z: f.pos, x0: f.a, x1: f.b, w: f.w, fwy: true });
  }
  const key = (x, z) => Math.round(x) + ',' + Math.round(z);
  const nodeMap = new Map();
  const getNode = (x, z, v, h) => {
    const k = key(x, z); let n = nodeMap.get(k);
    if (!n) { n = { id: W.nodes.length, x, z, edges: [], v, h, phase: rand(0, 20), signal: !v.fwy && !h.fwy }; W.nodes.push(n); nodeMap.set(k, n); }
    return n;
  };
  for (const v of W.V) for (const h of W.H) {
    if (h.z >= v.z0 - 1 && h.z <= v.z1 + 1 && v.x >= h.x0 - 1 && v.x <= h.x1 + 1) {
      const n = getNode(v.x, h.z, v, h); v.nodes = v.nodes || []; h.nodes = h.nodes || []; if (!v.nodes.includes(n)) v.nodes.push(n); if (!h.nodes.includes(n)) h.nodes.push(n);
    }
  }
  const link = (a, b, s) => {
    const dx = b.x - a.x, dz = b.z - a.z, L = hypot(dx, dz);
    if (L < 1) return;
    const lanes = s.w >= 20 ? 2 : 1;
    const limit = s.fwy ? 31 : (s.w >= 20 ? 19 : 15);
    const e1 = { a, b, dx: dx / L, dz: dz / L, len: L, w: s.w, lanes, limit, street: s };
    const e2 = { a: b, b: a, dx: -dx / L, dz: -dz / L, len: L, w: s.w, lanes, limit, street: s };
    e1.rev = e2; e2.rev = e1; a.edges.push(e1); b.edges.push(e2); W.edges.push(e1, e2);
  };
  for (const v of W.V) { if (!v.nodes) continue; v.nodes.sort((p, q) => p.z - q.z); for (let i = 0; i < v.nodes.length - 1; i++) link(v.nodes[i], v.nodes[i + 1], v); }
  for (const h of W.H) { if (!h.nodes) continue; h.nodes.sort((p, q) => p.x - q.x); for (let i = 0; i < h.nodes.length - 1; i++) link(h.nodes[i], h.nodes[i + 1], h); }
}
// signal state: true if the given axis ('v' moving along z, 'h' along x) has green
export function signalGreen(node, axisV) {
  if (!node.signal) return true;
  const t = (G.time + node.phase) % 22;
  const vGreen = t < 9, hGreen = t >= 11 && t < 20;
  return axisV ? vGreen : hGreen;
}

function buildRoads() {
  const road = new GB(), fwy = new GB(), mk = new GB();
  const Y = 0, MY = 0.03;
  const YEL = col(0xe8b92c), WHT = col(0xe8e8e8);
  for (const s of W.V) (s.fwy ? fwy : road).flat(s.x - s.w / 2, s.x + s.w / 2, s.z0 - s.w / 2, s.z1 + s.w / 2, Y, WHITE, s.fwy ? 16 : 12);
  for (const s of W.H) (s.fwy ? fwy : road).flat(s.x0 - s.w / 2, s.x1 + s.w / 2, s.z - s.w / 2, s.z + s.w / 2, Y + (s.fwy ? 0.004 : 0.002), WHITE, s.fwy ? 16 : 12);
  // markings per edge
  const barrier = new GB();
  for (const e of W.edges) {
    if (e.dx < 0 || e.dz < 0) continue; // one direction per street segment
    const s = e.street, a = e.a, b = e.b;
    const cutA = halfCross(a, s) + (a.signal ? 4 : 1), cutB = halfCross(b, s) + (b.signal ? 4 : 1);
    const ax = a.x + e.dx * cutA, az = a.z + e.dz * cutA, bx = b.x - e.dx * cutB, bz = b.z - e.dz * cutB;
    if ((bx - ax) * e.dx + (bz - az) * e.dz <= 2) continue;
    const nx = -e.dz, nz = e.dx, hw = s.w / 2;
    const off = (o, f, w, c, dash) => {
      if (!dash) mk.strip(ax + nx * o, az + nz * o, bx + nx * o, bz + nz * o, w, MY, c);
      else { const L = hypot(bx - ax, bz - az); for (let t = 0; t < L - 3; t += 9) mk.strip(ax + e.dx * t + nx * o, az + e.dz * t + nz * o, ax + e.dx * (t + 3) + nx * o, az + e.dz * (t + 3) + nz * o, w, MY, c); }
    };
    if (s.fwy) {
      off(-0.6, 0, 0.15, YEL); off(0.6, 0, 0.15, YEL); off(hw - 0.8, 0, 0.18, WHT); off(-hw + 0.8, 0, 0.18, WHT);
      for (const q of [-hw * 0.36, -hw * 0.68, hw * 0.36, hw * 0.68]) off(q, 0, 0.15, WHT, true);
      // jersey barrier along the median
      const L = hypot(bx - ax, bz - az);
      if (L > 6) { const cx = (ax + bx) / 2, cz = (az + bz) / 2, rot = Math.atan2(e.dx, e.dz); barrier.obox(cx, 0.45, cz, 0.6, 0.9, L, rot, col(0xb9b4ab));
        for (const sd of [-1, 1]) barrier.obox(cx + nx * sd * (hw + 0.2), 0.5, cz + nz * sd * (hw + 0.2), 0.5, 1.0, L, rot, col(0xc4bfb6));
        if (L > 60 && Math.random() < 0.55) W.gantries.push({ x: cx, z: cz, rot, w: s.w, name: s.name }); }
    } else {
      off(-0.18, 0, 0.12, YEL); off(0.18, 0, 0.12, YEL);
      off(hw - 0.6, 0, 0.14, WHT); off(-hw + 0.6, 0, 0.14, WHT);
      if (e.lanes > 1) { off(hw / 2, 0, 0.13, WHT, true); off(-hw / 2, 0, 0.13, WHT, true); }
      // stop lines (right-hand traffic: lanes to the right of travel)
      if (b.signal) mk.strip(bx + nx * 0.3, bz + nz * 0.3, bx + nx * (hw - 0.6), bz + nz * (hw - 0.6), 0.5, MY, WHT);
      if (a.signal) mk.strip(ax - nx * 0.3, az - nz * 0.3, ax - nx * (hw - 0.6), az - nz * (hw - 0.6), 0.5, MY, WHT);
      // crosswalks
      for (const [cx, cz, sgn] of [[ax, az, -1], [bx, bz, 1]]) {
        const node = sgn < 0 ? a : b; if (!node.signal) continue;
        for (let k = -hw + 1; k < hw - 0.6; k += 1.4) {
          const px = cx + e.dx * sgn * 2 + nx * k, pz = cz + e.dz * sgn * 2 + nz * k;
          mk.strip(px - e.dx * 1.5, pz - e.dz * 1.5, px + e.dx * 1.5, pz + e.dz * 1.5, 0.7, MY, WHT);
        }
      }
    }
  }
  const rm = road.mesh(M.road, false); rm.castShadow = false;
  const fm = fwy.mesh(M.concrete, false); fm.castShadow = false;
  mk.mesh(M.mark, false).castShadow = false;
  barrier.mesh(M.solid, true);
}
function halfCross(node, s) { return (s === node.v ? node.h.w : node.v.w) / 2; }

// ---------------- blocks & buildings ----------------
function roadOnEdge(axis, pos, a, b) { // is there a street running along this edge
  const L = axis === 'v' ? W.V : W.H;
  for (const s of L) {
    if (Math.abs((axis === 'v' ? s.x : s.z) - pos) > 0.5) continue;
    const s0 = axis === 'v' ? s.z0 : s.x0, s1 = axis === 'v' ? s.z1 : s.x1;
    if (s0 <= a + 1 && s1 >= b - 1) return s;
  }
  return null;
}
function distToRails(x, z) {
  let d = 1e9;
  const seg = (pts) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1; const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1); d = Math.min(d, hypot(x - ax - dx * t, z - az - dz * t)); } };
  for (const r of MAP.rails) seg(r.pts); seg(MAP.lightrail);
  return d;
}
const GLASS_TINTS = [0x9fc3d9, 0x7fb2c9, 0xb5c7d3, 0xc9b38f, 0x8fa9c4, 0xa7d0d2, 0x6f8fae];
const OFFICE_TINTS = [0xe8e2d6, 0xd6d0c4, 0xc9c1b4, 0xf0ebe0, 0xbfb7aa, 0xd9cdb8];
const BRICK_TINTS = [0xa4553d, 0x8e4a37, 0xb5684a, 0x7d4433, 0x9a5a48, 0xc07a5c];
const APT_TINTS = [0xe9dccb, 0xd8c7b3, 0xf2efe9, 0xc8d3d8, 0xe0cfc0, 0xb8c4b0, 0xd9b9a0];

let B; // builders by material
export function buildWorld() {
  T = makeTextures(); W.T = T; makeMaterials(); buildNetwork(); buildRoads();
  B = { store: new GB(), glass: new GB(), office: new GB(), brick: new GB(), apartment: new GB(), roof: new GB(), walk: new GB(), solid: new GB(), metal: new GB(), emit: new GB(), grass: new GB() };
  W.blockGrid = new Map();
  const bd = MAP.bounds;
  const xs = [...new Set([bd.x0, bd.x1, ...W.V.map(s => s.x)])].sort((a, b) => a - b);
  const zs = [...new Set([bd.z0, bd.z1, ...W.H.map(s => s.z)])].sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    const X0 = xs[i], X1 = xs[i + 1], Z0 = zs[j], Z1 = zs[j + 1];
    const eW = roadOnEdge('v', X0, Z0, Z1), eE = roadOnEdge('v', X1, Z0, Z1), eN = roadOnEdge('h', Z0, X0, X1), eS = roadOnEdge('h', Z1, X0, X1);
    const blk = { X0, X1, Z0, Z1, x0: X0 + (eW ? eW.w / 2 : 0), x1: X1 - (eE ? eE.w / 2 : 0), z0: Z0 + (eN ? eN.w / 2 : 0), z1: Z1 - (eS ? eS.w / 2 : 0), edges: { w: eW, e: eE, n: eN, s: eS }, y: SIDEWALK_Y };
    if (blk.x1 - blk.x0 < 8 || blk.z1 - blk.z0 < 8) continue;
    blk.cx = (blk.x0 + blk.x1) / 2; blk.cz = (blk.z0 + blk.z1) / 2;
    blk.outside = X0 >= bd.x1 - 1 || X1 <= bd.x0 + 1 || Z0 >= bd.z1 - 1 || Z1 <= bd.z0 + 1 || ((X1 <= -720 || X0 >= 720) && Z1 <= 720) || (Z1 <= -1000);
    W.blocks.push(blk);
    for (let a = Math.floor(blk.x0 / CELL); a <= Math.floor(blk.x1 / CELL); a++) for (let b = Math.floor(blk.z0 / CELL); b <= Math.floor(blk.z1 / CELL); b++) { const k = a * 4096 + b; let l = W.blockGrid.get(k); if (!l) W.blockGrid.set(k, l = []); l.push(blk); }
  }
  // assign landmarks
  for (const lm of MAP.landmarks) {
    const [x, z] = lm.at;
    let blk = W.blocks.find(b => x >= b.X0 && x < b.X1 && z >= b.Z0 && z < b.Z1);
    if (lm.block) { const [a, b2, c, d] = lm.block; for (const bb of W.blocks) if (bb.cx > a && bb.cx < b2 && bb.cz > c && bb.cz < d) { bb.claim = lm; bb.merged = true; } blk = null; buildLandmark(lm, { x0: a + 12, x1: b2 - 6, z0: c + 12, z1: d - 16, cx: (a + b2) / 2, cz: (c + d) / 2 }); continue; }
    if (blk) blk.claim = lm;
  }
  for (const p of MAP.parks) { const [x, z] = p.at; const blk = W.blocks.find(b => x >= b.X0 && x < b.X1 && z >= b.Z0 && z < b.Z1); if (blk && !blk.claim) blk.claim = { kind: 'park', name: p.name }; }
  // gameplay locations (story)
  definePOIs();
  for (const blk of W.blocks) buildBlock(blk);
  B.store.mesh(M.store); B.glass.mesh(M.glass); B.office.mesh(M.office); B.brick.mesh(M.brick); B.apartment.mesh(M.apartment);
  B.roof.mesh(M.roof); B.walk.mesh(M.walk, false).castShadow = false; B.solid.mesh(M.solid); B.metal.mesh(M.metal); B.emit.mesh(M.emit, false); B.grass.mesh(M.grass, false);
  buildRails(); buildProps(); buildCharlotte(); buildHighwaySigns(); buildClouds(); buildTerrain();
  W.ready = true;
}

function definePOIs() {
  const findBlock = (x, z) => W.blocks.find(b => x >= b.X0 && x < b.X1 && z >= b.Z0 && z < b.Z1 && !b.claim);
  const claim = (id, name, x, z, kind) => { const b = findBlock(x, z); if (b) { b.claim = { kind, id, name }; } W.pois[id] = { id, name, x: b ? b.cx : x, z: b ? b.cz : z, blk: b }; };
  const pol = MAP.pois.find(p => p.name === 'Central Division');
  claim('police', 'QCPD Central Division', pol.at[0], pol.at[1], 'police');
  claim('safehouse', 'Fourth Ward Safehouse', -300, -460, 'safehouse');
  claim('shop', "Tasha's Body Shop", 270, 845, 'garage');
  claim('guns', 'Lock & Load', -120, 955, 'gunshop');
  claim('hospital', "Queen's Mercy Hospital", 540, 560, 'hospital');
  claim('mook', "Mook's Spot", -420, 450, 'warehouse');
  const tr = MAP.landmarks.find(l => l.id === 'transit');
  W.pois.transit = { id: 'transit', name: 'Transit Center', x: tr.at[0], z: tr.at[1] };
  for (const l of MAP.landmarks) if (!W.pois[l.id]) W.pois[l.id] = { id: l.id, name: l.name, x: l.at[0], z: l.at[1] };
}

function buildBlock(b) {
  const w = b.x1 - b.x0, d = b.z1 - b.z0;
  if (b.merged) { B.walk.flat(b.x0, b.x1, b.z0, b.z1, SIDEWALK_Y, col(0xcfcac2), 6); curb(b); return; }
  if (b.outside) { B.grass.flat(b.x0, b.x1, b.z0, b.z1, 0.05, WHITE, 10); b.y = 0.05; b.park = true; scatterTrees(b, 0.004 * w * d); return; }
  // sidewalk slab
  B.walk.flat(b.x0, b.x1, b.z0, b.z1, SIDEWALK_Y, col(0xd8d3cb), 6); curb(b);
  const SW = 4.5;
  const lot = { x0: b.x0 + SW, x1: b.x1 - SW, z0: b.z0 + SW, z1: b.z1 - SW };
  b.lot = lot;
  // pedestrian loop around block on the sidewalk
  if (!b.outside) W.loops.push({ blk: b, x0: b.x0 + 2, x1: b.x1 - 2, z0: b.z0 + 2, z1: b.z1 - 2 });
  streetTrees(b);
  if (!b.outside && Math.random() < 0.55) { // concrete planters with hedges along the frontage
    const hedge = col(0x3f6b33), conc = col(0xbab4aa), y0 = SIDEWALK_Y;
    const runs = [];
    if (b.edges.n) runs.push([lot.x0 + 3, lot.z0 - 0.9, lot.x1 - 3, lot.z0 - 0.3]); if (b.edges.s) runs.push([lot.x0 + 3, lot.z1 + 0.3, lot.x1 - 3, lot.z1 + 0.9]);
    for (const [x0, z0, x1, z1] of runs) for (let x = x0; x < x1 - 4; x += 9) { const xe = Math.min(x + 6, x1); B.solid.box(x, xe, y0, y0 + 0.55, z0, z1, conc, { top: true, roof: B.solid, roofCol: col(0x4a3a2a) }); B.grass.box(x + 0.1, xe - 0.1, y0 + 0.55, y0 + 1.15, z0 + 0.05, z1 - 0.05, WHITE, { top: true, roof: B.grass }); }
  }
  const c = b.claim;
  if (c) {
    if (c.kind === 'park') { parkLot(lot, c); b.park = true; return; }
    if (['crown', 'hale', 'piedmont', 'jukebox', 'tower', 'arena', 'stadium', 'ballpark', 'transit', 'civic'].includes(c.kind)) { buildLandmark(c, { ...lot, cx: (lot.x0 + lot.x1) / 2, cz: (lot.z0 + lot.z1) / 2 }); return; }
    buildSpecial(c, lot, b); return;
  }
  // rails cut through the lot? leave a corridor (real rail lines from county data)
  const railD = distToRails(b.cx, b.cz);
  const nearRail = railD < Math.max(w, d) * 0.75;
  const core = hypot(b.cx - 20, b.cz + 40);
  const southEnd = b.cz > 720, fourthWard = b.cx < 0 && b.cz < -150 && core > 330;
  if (!nearRail && Math.random() < (core > 600 ? 0.16 : 0.07)) { parkingLot(lot, b); return; }
  // parcels
  const parcels = [];
  const split = (r, n, alongX) => {
    const out = []; let acc = alongX ? r.x0 : r.z0; const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
    const cuts = []; for (let i = 0; i < n; i++) cuts.push(rand(0.7, 1.3)); const sum = cuts.reduce((a, b2) => a + b2, 0);
    for (let i = 0; i < n; i++) { const L = len * cuts[i] / sum; const gap = i < n - 1 ? rand(0, 2.5) : 0; out.push(alongX ? { x0: acc, x1: acc + L - gap, z0: r.z0, z1: r.z1 } : { x0: r.x0, x1: r.x1, z0: acc, z1: acc + L - gap }); acc += L; }
    return out;
  };
  let style, hmin, hmax, n;
  if (southEnd) { style = Math.random() < 0.55 ? 'apartment' : (Math.random() < 0.6 ? 'brick' : 'glass'); hmin = 9; hmax = style === 'glass' ? 70 : (style === 'brick' ? 16 : 30); n = rint(2, 4); }
  else if (fourthWard) { style = Math.random() < 0.6 ? 'brick' : 'apartment'; hmin = 8; hmax = style === 'brick' ? 13 : 32; n = rint(3, 6); }
  else if (core < 330) { style = Math.random() < 0.72 ? 'glass' : 'office'; hmin = 45; hmax = 150; n = rint(1, 2); }
  else if (core < 650) { style = pick(['glass', 'office', 'office', 'apartment']); hmin = 18; hmax = 80; n = rint(1, 3); }
  else { style = pick(['office', 'apartment', 'brick', 'apartment']); hmin = 10; hmax = 36; n = rint(2, 4); }
  const alongX = w > d;
  const subs = split(lot, n, alongX);
  for (const p of subs) {
    if (Math.min(p.x1 - p.x0, p.z1 - p.z0) < 6) continue;
    const pc = [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2];
    if (distToRails(pc[0], pc[1]) < 16) continue;
    let st = Math.random() < 0.2 ? pick(['glass', 'office', 'apartment', 'brick']) : style;
    const h = hmin + Math.pow(Math.random(), 1.6) * (hmax - hmin) * (core < 330 ? Math.max(0.5, 1 - core / 700) : 1);
    building(p, h, st);
  }
}
function curb(b) {
  const c = col(0xbdb8b0), h = SIDEWALK_Y;
  B.solid.box(b.x0, b.x1, 0, h, b.z0, b.z1, c, { skipWalls: false });
}
function building(p, h, style) {
  const tints = style === 'glass' ? GLASS_TINTS : style === 'office' ? OFFICE_TINTS : style === 'brick' ? BRICK_TINTS : APT_TINTS;
  const c = col(pick(tints)).multiplyScalar(rand(0.9, 1.08));
  const gb = B[style];
  const su = style === 'glass' ? 12 : 12.8, sv = style === 'glass' ? 16 : 14.4;
  const uo = rint(0, 3) * su / 4, vo = 0;
  const y0 = SIDEWALK_Y;
  // ground floor storefront band for non-glass buildings
  const tall = h > 60;
  const inset = (r, k) => ({ x0: r.x0 + k, x1: r.x1 - k, z0: r.z0 + k, z1: r.z1 - k });
  let r = { ...p };
  if (tall && style !== 'brick') {
    const pod = rand(10, 18);
    B.store.box(r.x0 - 0.05, r.x1 + 0.05, y0, y0 + 4.6, r.z0 - 0.05, r.z1 + 0.05, WHITE, { su: 12.8, sv: 4.6 });
    B.office.box(r.x0, r.x1, y0 + 4.6, y0 + pod, r.z0, r.z1, col(pick(OFFICE_TINTS)), { su: 12.8, sv: 14.4, vo: -4.6, top: true, roof: B.roof, roofCol: col(0x9a958e) });
    addCollider(r.x0, r.x1, r.z0, r.z1, y0 + pod);
    const k = Math.min(r.x1 - r.x0, r.z1 - r.z0) * rand(0.12, 0.22);
    r = inset(r, k);
    const tiers = h > 110 ? 3 : 2; let base = y0 + pod;
    for (let t = 0; t < tiers; t++) {
      const top = t === tiers - 1 ? y0 + h : base + (h - pod) * rand(0.45, 0.65) / (t + 1);
      gb.box(r.x0, r.x1, base, top, r.z0, r.z1, c, { su, sv, uo, vo, top: true, roof: B.roof, roofCol: col(0x8a857e) });
      addCollider(r.x0, r.x1, r.z0, r.z1, top);
      base = top; r = inset(r, Math.min(r.x1 - r.x0, r.z1 - r.z0) * rand(0.06, 0.14));
      if (r.x1 - r.x0 < 8 || r.z1 - r.z0 < 8) break;
    }
    rooftop(r, base, true);
  } else {
    const sf = style !== 'glass' && h > 9 && Math.random() < 0.85 ? 4.6 : 0;
    if (sf) B.store.box(r.x0 - 0.05, r.x1 + 0.05, y0, y0 + sf, r.z0 - 0.05, r.z1 + 0.05, WHITE, { su: 12.8, sv: 4.6, uo: rint(0, 3) * 3.2 });
    gb.box(r.x0, r.x1, y0 + sf, y0 + h, r.z0, r.z1, c, { su, sv, uo, vo: -sf, top: true, roof: B.roof, roofCol: col(0x8f8a83) });
    if (sf) B.solid.box(r.x0 - 0.25, r.x1 + 0.25, y0 + sf - 0.05, y0 + sf + 0.35, r.z0 - 0.25, r.z1 + 0.25, c.clone().multiplyScalar(0.75), { top: true, roof: B.solid });
    addCollider(r.x0, r.x1, r.z0, r.z1, y0 + h);
    // cornice / parapet
    B.solid.box(r.x0 - 0.3, r.x1 + 0.3, y0 + h, y0 + h + 0.8, r.z0 - 0.3, r.z1 + 0.3, c.clone().multiplyScalar(0.8), { top: true, roof: B.roof });
    if (style !== 'glass') awnings(r, y0);
    rooftop(r, y0 + h, false);
  }
}
function rooftop(r, y, tall) {
  const n = rint(1, 3);
  for (let i = 0; i < n; i++) {
    const w = rand(2, 5), d = rand(2, 5), x = rand(r.x0 + 1, Math.max(r.x0 + 1, r.x1 - w - 1)), z = rand(r.z0 + 1, Math.max(r.z0 + 1, r.z1 - d - 1));
    B.metal.box(x, x + w, y, y + rand(1.2, 3), z, z + d, col(0x9aa0a6), { top: true, roof: B.metal, roofCol: col(0x8a9096) });
  }
  if (tall && Math.random() < 0.6) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    B.metal.box(cx - 0.3, cx + 0.3, y, y + rand(8, 20), cz - 0.3, cz + 0.3, col(0x6a6e74), { top: true, roof: B.metal });
  }
}
function awnings(r, y0) {
  // simple storefront awnings on one or two faces
  const cs = [0x1d4e89, 0x8c1c2b, 0x235b3a, 0x2b2b2b, 0xb3542a];
  if (Math.random() < 0.6) { const c = col(pick(cs)); B.solid.box(r.x0 + 1, r.x1 - 1, y0 + 3.2, y0 + 3.5, r.z1, r.z1 + 1.6, c, { top: true, roof: B.solid, roofCol: c }); }
  if (Math.random() < 0.4) { const c = col(pick(cs)); B.solid.box(r.x1, r.x1 + 1.6, y0 + 3.2, y0 + 3.5, r.z0 + 1, r.z1 - 1, c, { top: true, roof: B.solid, roofCol: c }); }
}
function parkLot(lot, c) {
  B.grass.flat(lot.x0 - 2, lot.x1 + 2, lot.z0 - 2, lot.z1 + 2, SIDEWALK_Y + 0.01, WHITE, 10);
  const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
  // paths
  B.walk.flat(cx - 2, cx + 2, lot.z0 - 2, lot.z1 + 2, SIDEWALK_Y + 0.03, col(0xd2c6ad), 6);
  B.walk.flat(lot.x0 - 2, lot.x1 + 2, cz - 2, cz + 2, SIDEWALK_Y + 0.03, col(0xd2c6ad), 6);
  // fountain
  B.solid.box(cx - 5, cx + 5, SIDEWALK_Y, SIDEWALK_Y + 0.7, cz - 5, cz + 5, col(0xbcb6aa), { top: true, roof: B.solid, roofCol: col(0x4c8fb0) });
  addCollider(cx - 5, cx + 5, cz - 5, cz + 5, 0.7);
  scatterTrees({ x0: lot.x0, x1: lot.x1, z0: lot.z0, z1: lot.z1 }, (lot.x1 - lot.x0) * (lot.z1 - lot.z0) / 260, [cx, cz, 9]);
}
function parkingLot(lot, b) {
  B.walk.flat(lot.x0, lot.x1, lot.z0, lot.z1, SIDEWALK_Y + 0.01, col(0x5d5e63), 10);
  const mk = B.emit; // painted bays drawn as thin light strips on solid builder
  for (let x = lot.x0 + 3; x < lot.x1 - 3; x += 3) { B.solid.flat(x, x + 0.12, lot.z0 + 2, lot.z0 + 7, SIDEWALK_Y + 0.03, col(0xdedede)); B.solid.flat(x, x + 0.12, lot.z1 - 7, lot.z1 - 2, SIDEWALK_Y + 0.03, col(0xdedede)); }
  W.parking = W.parking || []; W.parking.push({ ...lot, blk: b });
}
function buildSpecial(c, lot, b) {
  const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2, y0 = SIDEWALK_Y;
  if (c.kind === 'garage') { // Tasha's Body Shop: brick warehouse with roll-up doors + open bay
    B.brick.box(lot.x0, lot.x1, y0, y0 + 9, lot.z0, cz + 6, col(0xa4553d), { top: true, roof: B.roof });
    addCollider(lot.x0, lot.x1, lot.z0, cz + 6, 9);
    for (let i = 0; i < 3; i++) { const x = lot.x0 + 6 + i * 9; B.metal.box(x, x + 6, y0, y0 + 4.5, cz + 6, cz + 6.2, col(0x8d9399)); }
    B.emit.box(lot.x0 + 4, lot.x0 + 22, y0 + 6, y0 + 7.4, cz + 6.21, cz + 6.3, col(0xff5a2a));
    B.walk.flat(lot.x0, lot.x1, cz + 6, lot.z1, y0 + 0.01, col(0x6a6a6e));
    W.pois.shop.door = { x: lot.x0 + 15, z: cz + 14 };
  } else if (c.kind === 'gunshop') {
    B.apartment.box(lot.x0, lot.x1, y0, y0 + 7, lot.z0, lot.z1, col(0x48505a), { top: true, roof: B.roof });
    addCollider(lot.x0, lot.x1, lot.z0, lot.z1, 7);
    B.emit.box(cx - 8, cx + 8, y0 + 4.6, y0 + 6.2, lot.z1, lot.z1 + 0.15, col(0xffc21a));
    W.pois.guns.door = { x: cx, z: lot.z1 + 4 };
  } else if (c.kind === 'safehouse') { // Fourth Ward brick rowhouse
    for (let i = 0; i < 3; i++) { const x0 = lot.x0 + i * (lot.x1 - lot.x0) / 3; B.brick.box(x0 + 0.5, x0 + (lot.x1 - lot.x0) / 3 - 0.5, y0, y0 + 11, lot.z0 + 8, lot.z1, col(pick(BRICK_TINTS)), { top: true, roof: B.roof }); }
    addCollider(lot.x0, lot.x1, lot.z0 + 8, lot.z1, 11);
    B.grass.flat(lot.x0, lot.x1, lot.z0, lot.z0 + 8, y0 + 0.01, WHITE);
    scatterTrees({ x0: lot.x0, x1: lot.x1, z0: lot.z0, z1: lot.z0 + 6 }, 3);
    W.pois.safehouse.door = { x: cx, z: lot.z0 - 2 };
  } else if (c.kind === 'police') {
    B.office.box(lot.x0, lot.x1, y0, y0 + 16, lot.z0, lot.z1 - 12, col(0xcfd3d8), { top: true, roof: B.roof });
    addCollider(lot.x0, lot.x1, lot.z0, lot.z1 - 12, 16);
    B.emit.box(cx - 10, cx + 10, y0 + 12, y0 + 13.4, lot.z1 - 12, lot.z1 - 11.8, col(0x3a7bff));
    W.pois.police.door = { x: cx, z: lot.z1 - 6 };
  } else if (c.kind === 'hospital') {
    B.office.box(lot.x0, lot.x1, y0, y0 + 30, lot.z0, lot.z1 - 14, col(0xf1efe9), { top: true, roof: B.roof });
    addCollider(lot.x0, lot.x1, lot.z0, lot.z1 - 14, 30);
    B.emit.box(cx - 3, cx + 3, y0 + 22, y0 + 28, lot.z1 - 14, lot.z1 - 13.8, col(0xff2a2a));
    B.emit.box(cx - 1, cx + 1, y0 + 20, y0 + 30, lot.z1 - 14, lot.z1 - 13.7, col(0xff2a2a));
    W.pois.hospital.door = { x: cx, z: lot.z1 - 6 };
  } else if (c.kind === 'warehouse') {
    B.brick.box(lot.x0, lot.x1, y0, y0 + 8, lot.z0, lot.z1 - 16, col(0x7d4433), { top: true, roof: B.roof });
    addCollider(lot.x0, lot.x1, lot.z0, lot.z1 - 16, 8);
    B.walk.flat(lot.x0, lot.x1, lot.z1 - 16, lot.z1, y0 + 0.01, col(0x58585c));
    W.pois.mook.door = { x: cx, z: lot.z1 - 8 };
  }
}

// ---------------- landmarks ----------------
function buildLandmark(lm, r) {
  const y0 = SIDEWALK_Y, cx = r.cx, cz = r.cz;
  const G1 = B.glass, O = B.office;
  if (lm.kind === 'crown' || lm.kind === 'hale' || lm.kind === 'piedmont' || lm.kind === 'jukebox' || lm.kind === 'tower') {
    // podium/plaza
    B.walk.flat(r.x0, r.x1, r.z0, r.z1, y0 + 0.01, col(0xc8c0b2), 6);
    const fw = Math.min(r.x1 - r.x0, r.z1 - r.z0);
    const half = Math.min(fw * 0.36, lm.kind === 'tower' ? 18 : 24);
    const H = lm.h;
    let x0 = cx - half, x1 = cx + half, z0 = cz - half, z1 = cz + half;
    const tint = { crown: 0x9fb7c9, hale: 0x8fa3b5, piedmont: 0xa9c4cf, jukebox: 0xb3c0c9, tower: 0x87aec8 }[lm.kind];
    B.store.box(r.x0 + 4, r.x1 - 4, y0, y0 + 4.6, r.z0 + 4, r.z1 - 4, WHITE, { su: 12.8, sv: 4.6 });
    O.box(r.x0 + 4, r.x1 - 4, y0 + 4.6, y0 + 9, r.z0 + 4, r.z1 - 4, col(0xd9cfbf), { top: true, roof: B.roof, vo: -4.6 });
    addCollider(r.x0 + 4, r.x1 - 4, r.z0 + 4, r.z1 - 4, 9);
    if (lm.kind === 'crown') {
      // stone piers + glass, three slight setbacks, crown of vertical rods
      const steps = [[0, 0.62, 0], [0.62, 0.8, 3], [0.8, 0.87, 6]];
      for (const [a, b, k] of steps) {
        G1.box(x0 + k, x1 - k, y0 + 9 + (H * 0.87 - 9) * a, y0 + 9 + (H * 0.87 - 9) * b, z0 + k, z1 - k, col(tint), { su: 12, sv: 16, top: true, roof: B.roof });
        for (const [px, pz] of [[x0 + k, z0 + k], [x1 - k, z0 + k], [x0 + k, z1 - k], [x1 - k, z1 - k]])
          B.office.box(px - 2, px + 2, y0 + 9 + (H * 0.87 - 9) * a, y0 + 9 + (H * 0.87 - 9) * b, pz - 2, pz + 2, col(0xc9b9a0));
      }
      const top = y0 + H * 0.87, rr = half - 8;
      for (let i = 0; i < 28; i++) {
        const a = i / 28 * Math.PI * 2, px = cx + Math.cos(a) * rr * (Math.abs(Math.cos(a)) > 0.7 ? 1 : 0.92), pz = cz + Math.sin(a) * rr;
        const hh = H * 0.13 * (0.55 + 0.45 * Math.abs(Math.sin(a * 2)));
        B.metal.box(px - 0.5, px + 0.5, top, top + hh, pz - 0.5, pz + 0.5, col(0xd9d4c8), { top: true, roof: B.metal });
        B.emit.box(px - 0.35, px + 0.35, top + hh - 1.2, top + hh, pz - 0.35, pz + 0.35, col(0xfff1c4));
      }
      addCollider(x0, x1, z0, z1, top + 10);
    } else if (lm.kind === 'hale') {
      G1.box(x0, x1, y0 + 9, y0 + H * 0.84, z0, z1, col(tint), { su: 12, sv: 16, top: false });
      // flared crown: three outward-stepping slabs, lit edges
      let k = 0;
      for (let i = 0; i < 4; i++) {
        const a = y0 + H * (0.84 + i * 0.04), b = a + H * 0.035;
        B.office.box(x0 - k, x1 + k, a, b, z0 - k, z1 + k, col(0xbab0a2), { top: i === 3, roof: B.roof });
        B.emit.box(x0 - k - 0.1, x1 + k + 0.1, b - 0.4, b, z0 - k - 0.1, z1 + k + 0.1, col(0xbfe0ff));
        k += 1.4;
      }
      B.metal.box(cx - 0.4, cx + 0.4, y0 + H, y0 + H + 14, cz - 0.4, cz + 0.4, col(0x777777), { top: true, roof: B.metal });
      addCollider(x0, x1, z0, z1, y0 + H);
    } else if (lm.kind === 'piedmont') {
      const hz = half * 0.8;
      G1.box(x0, x1, y0 + 9, y0 + H * 0.86, cz - hz, cz + hz, col(tint), { su: 12, sv: 16, top: false });
      // sloped lantern top (wedge) with color-changing LED fins
      const a = y0 + H * 0.86, b = y0 + H;
      const p = [[x0, a, cz - hz], [x1, a, cz - hz], [x1, a, cz + hz], [x0, a, cz + hz], [x0, b, cz - hz], [x1, b, cz - hz]];
      const gc = col(tint), n1 = [0, 0.7, 0.7];
      G1.quad(p[3], p[2], p[5], p[4], n1, [0, 0], [3, 0], [3, 2], [0, 2], gc);
      G1.quad(p[0], p[4], p[5], p[1], [0, 0, -1], [0, 0], [0, 2], [3, 2], [3, 0], gc);
      G1.tri(p[0], p[3], p[4], [-1, 0, 0], [0, 0], [1, 0], [0, 1], gc); G1.tri(p[1], p[5], p[2], [1, 0, 0], [0, 0], [0, 1], [1, 0], gc);
      const led = new GB();
      for (let i = 0; i <= 10; i++) { const x = x0 + (x1 - x0) * i / 10; led.box(x - 0.25, x + 0.25, a, b - (b - a) * 0.02, cz - hz - 0.3, cz - hz + 0.1, WHITE); }
      const ledMat = new THREE.MeshBasicMaterial({ color: 0x33aaff, toneMapped: false });
      led.mesh(ledMat, false); W.anim.push((t) => ledMat.color.setHSL((t * 0.02) % 1, 0.9, 0.55));
      addCollider(x0, x1, cz - hz, cz + hz, y0 + H);
    } else if (lm.kind === 'jukebox') {
      G1.box(x0, x1, y0 + 9, y0 + H * 0.84, z0, z1, col(tint), { su: 12, sv: 16, top: false });
      // barrel vault top
      const a = y0 + H * 0.84, seg = 10, rr = half;
      for (let i = 0; i < seg; i++) {
        const t0 = Math.PI * i / seg, t1 = Math.PI * (i + 1) / seg;
        const pz0 = cz - Math.cos(t0) * rr, py0 = a + Math.sin(t0) * rr * 0.9, pz1 = cz - Math.cos(t1) * rr, py1 = a + Math.sin(t1) * rr * 0.9;
        const n = [0, Math.sin((t0 + t1) / 2), -Math.cos((t0 + t1) / 2)];
        B.metal.quad([x0, py0, pz0], [x1, py0, pz0], [x1, py1, pz1], [x0, py1, pz1], n, [0, 0], [0, 0], [0, 0], [0, 0], col(0x8fb3a2));
        B.metal.tri([x0, a, cz], [x0, py0, pz0], [x0, py1, pz1], [-1, 0, 0], [0, 0], [0, 0], [0, 0], col(0x8fb3a2));
        B.metal.tri([x1, a, cz], [x1, py1, pz1], [x1, py0, pz0], [1, 0, 0], [0, 0], [0, 0], [0, 0], col(0x8fb3a2));
      }
      addCollider(x0, x1, z0, z1, a + rr * 0.9);
    } else {
      G1.box(x0, x1, y0 + 9, y0 + H, z0, z1, col(tint), { su: 12, sv: 16, top: true, roof: B.roof });
      addCollider(x0, x1, z0, z1, y0 + H);
      rooftop({ x0, x1, z0, z1 }, y0 + H, true);
    }
    B.emit.box(x0 - 0.2, x1 + 0.2, y0 + 6.5, y0 + 7.2, z1 + 0.05, z1 + 0.2, col(0xfff3d6));
    return;
  }
  if (lm.kind === 'arena') {
    B.walk.flat(r.x0, r.x1, r.z0, r.z1, y0 + 0.01, col(0xc9c2b6), 6);
    const rx = (r.x1 - r.x0) * 0.45, rz = (r.z1 - r.z0) * 0.45, seg = 36;
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * rx, cz + Math.sin(a0) * rz], p1 = [cx + Math.cos(a1) * rx, cz + Math.sin(a1) * rz];
      const n = [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)];
      B.glass.quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y0 + 22, p1[1]], [p0[0], y0 + 22, p0[1]], [n[0], 0, n[2]], [i * 0.5, 0], [i * 0.5 + 0.5, 0], [i * 0.5 + 0.5, 1.4], [i * 0.5, 1.4], col(0x6b8496));
      B.metal.quad([p0[0], y0 + 22, p0[1]], [p1[0], y0 + 22, p1[1]], [p1[0] * 0.92 + cx * 0.08, y0 + 30, p1[1] * 0.92 + cz * 0.08], [p0[0] * 0.92 + cx * 0.08, y0 + 30, p0[1] * 0.92 + cz * 0.08], [n[0], 0.5, n[2]], [0, 0], [0, 0], [0, 0], [0, 0], col(0x9ba3ab));
      B.emit.quad([p0[0] * 1.002 + cx * -0.002, y0 + 21, p0[1] * 1.002 + cz * -0.002], [p1[0] * 1.002 - cx * 0.002, y0 + 21, p1[1] * 1.002 - cz * 0.002], [p1[0] * 1.002 - cx * 0.002, y0 + 22.2, p1[1] * 1.002 - cz * 0.002], [p0[0] * 1.002 - cx * 0.002, y0 + 22.2, p0[1] * 1.002 - cz * 0.002], n, [0, 0], [0, 0], [0, 0], [0, 0], col(0x2ec3ff));
    }
    B.roof.flat(cx - rx * 0.92, cx + rx * 0.92, cz - rz * 0.92, cz + rz * 0.92, y0 + 30, col(0x8a8a8a));
    addCollider(cx - rx * 0.86, cx + rx * 0.86, cz - rz * 0.86, cz + rz * 0.86, 30);
    return;
  }
  if (lm.kind === 'stadium' || lm.kind === 'ballpark') {
    const big = lm.kind === 'stadium';
    B.walk.flat(r.x0, r.x1, r.z0, r.z1, y0 + 0.01, col(0xb9b2a6), 6);
    const fx = (r.x1 - r.x0) * (big ? 0.3 : 0.32), fz = (r.z1 - r.z0) * (big ? 0.2 : 0.32);
    if (big) { const fg = new GB(); fg.quad([cx - fx, y0 + 0.05, cz + fz], [cx + fx, y0 + 0.05, cz + fz], [cx + fx, y0 + 0.05, cz - fz], [cx - fx, y0 + 0.05, cz - fz], [0, 1, 0], [0, 1], [1, 1], [1, 0], [0, 0], WHITE); fg.mesh(M.field, false); }
    else { B.grass.flat(cx - fx, cx + fx, cz - fz, cz + fz, y0 + 0.05, WHITE); B.walk.flat(cx - fx * 0.3, cx + fx * 0.3, cz - fz * 0.3, cz + fz * 0.3, y0 + 0.07, col(0xb5784a)); }
    // tiered stands: 4 sides of sloped seating + outer wall
    const H = big ? 36 : 16, tiers = big ? 3 : 2, seat = col(big ? 0x1a6fb0 : 0x274e7d);
    const ox = (r.x1 - r.x0) * 0.47, oz = (r.z1 - r.z0) * 0.46;
    const sides = [[[cx - fx, cz + fz], [cx + fx, cz + fz], [cx + ox, cz + oz], [cx - ox, cz + oz]], [[cx + fx, cz + fz], [cx + fx, cz - fz], [cx + ox, cz - oz], [cx + ox, cz + oz]], [[cx + fx, cz - fz], [cx - fx, cz - fz], [cx - ox, cz - oz], [cx + ox, cz - oz]], [[cx - fx, cz - fz], [cx - fx, cz + fz], [cx - ox, cz + oz], [cx - ox, cz - oz]]];
    sides.forEach((q, si) => {
      if (!big && si >= 2) return;
      for (let t = 0; t < tiers; t++) {
        const a = t / tiers, b = (t + 1) / tiers, L = (p, s, k) => [p[0] + (s[0] - p[0]) * k, p[1] + (s[1] - p[1]) * k];
        const i0 = L(q[0], q[3], a), i1 = L(q[1], q[2], a), o1 = L(q[1], q[2], b), o0 = L(q[0], q[3], b);
        const ya = y0 + 1 + H * a * 0.95, yb = y0 + 1 + H * b * 0.95;
        B.solid.quad([i0[0], ya, i0[1]], [i1[0], ya, i1[1]], [o1[0], yb, o1[1]], [o0[0], yb, o0[1]], [0, 0.7, 0], [0, 0], [0, 0], [0, 0], [0, 0], seat.clone().multiplyScalar(0.85 + t * 0.1));
      }
      B.office.quad([q[3][0], y0, q[3][1]], [q[2][0], y0, q[2][1]], [q[2][0], y0 + H + 2, q[2][1]], [q[3][0], y0 + H + 2, q[3][1]], [0, 0, 1], [0, 0], [6, 0], [6, 3], [0, 3], col(0xd8d4cc));
      B.office.quad([q[2][0], y0, q[2][1]], [q[3][0], y0, q[3][1]], [q[3][0], y0 + H + 2, q[3][1]], [q[2][0], y0 + H + 2, q[2][1]], [0, 0, -1], [0, 0], [6, 0], [6, 3], [0, 3], col(0xd8d4cc));
    });
    // light towers
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const px = cx + sx * ox * 0.95, pz = cz + sz * oz * 0.95;
      B.metal.box(px - 0.6, px + 0.6, y0, y0 + H + 18, pz - 0.6, pz + 0.6, col(0x8c9196));
      B.emit.box(px - 3, px + 3, y0 + H + 16, y0 + H + 20, pz - 0.5, pz + 0.5, col(0xffffff));
    }
    // colliders: stands ring as 4 boxes
    addCollider(cx - ox, cx + ox, cz + fz + 2, cz + oz, H); addCollider(cx - ox, cx + ox, cz - oz, cz - fz - 2, big ? H : 0);
    addCollider(cx + fx + 2, cx + ox, cz - oz, cz + oz, H); if (big) addCollider(cx - ox, cx - fx - 2, cz - oz, cz + oz, H);
    W.pois[lm.id] = { id: lm.id, name: lm.name, x: cx, z: cz, field: { x: cx, z: cz } };
    return;
  }
  if (lm.kind === 'transit') {
    B.walk.flat(r.x0, r.x1, r.z0, r.z1, y0 + 0.01, col(0x8b8b90), 8);
    for (let i = 0; i < 3; i++) {
      const z = r.z0 + 10 + i * ((r.z1 - r.z0 - 20) / 2);
      B.metal.box(r.x0 + 6, r.x1 - 6, y0 + 6, y0 + 6.6, z - 5, z + 5, col(0xd0d4d8), { top: true, roof: B.metal, roofCol: col(0xe6e6e6) });
      for (let x = r.x0 + 8; x < r.x1 - 6; x += 12) B.metal.box(x - 0.25, x + 0.25, y0, y0 + 6, z - 0.25, z + 0.25, col(0x6d7278));
    }
    W.pois.transit = { id: 'transit', name: 'Transit Center', x: cx, z: cz };
    return;
  }
  if (lm.kind === 'civic') {
    B.office.box(r.x0 + 6, r.x1 - 6, y0, y0 + lm.h, r.z0 + 6, r.z1 - 6, col(0xe2d9c6), { top: true, roof: B.roof });
    B.glass.box(r.x0 + 5, r.x1 - 5, y0, y0 + 6, r.z0 + 5, r.z1 - 5, col(0x8fb0c4));
    addCollider(r.x0 + 5, r.x1 - 5, r.z0 + 5, r.z1 - 5, lm.h);
    return;
  }
  if (lm.kind === 'park') { parkLot(r, lm); }
}

// ---------------- trees, lamps, signals, rails ----------------
const treeSpots = [], lampSpots = [], signalSpots = [], propSpots = [];
function scatterTrees(r, n, avoid) {
  for (let i = 0; i < n; i++) {
    const x = rand(r.x0 + 2, r.x1 - 2), z = rand(r.z0 + 2, r.z1 - 2);
    if (avoid && hypot(x - avoid[0], z - avoid[1]) < avoid[2]) continue;
    if (Math.abs(x - (r.x0 + r.x1) / 2) < 3 || Math.abs(z - (r.z0 + r.z1) / 2) < 3) continue;
    treeSpots.push([x, z, rand(0.8, 1.35)]);
  }
}
function streetTrees(b) {
  const sp = 13, inset = 1.4;
  const add = (x, z) => { if (distToRails(x, z) > 8) treeSpots.push([x, z, rand(0.75, 1.1)]); };
  const run = (a0, a1, f) => { for (let t = a0 + 9; t < a1 - 9; t += sp + rand(-2, 2)) f(t); };
  if (b.edges.n) run(b.x0, b.x1, t => add(t, b.z0 + inset));
  if (b.edges.s) run(b.x0, b.x1, t => add(t, b.z1 - inset));
  if (b.edges.w) run(b.z0, b.z1, t => add(b.x0 + inset, t));
  if (b.edges.e) run(b.z0, b.z1, t => add(b.x1 - inset, t));
  for (const [x, z] of [[b.x0 + 1, b.z0 + 1], [b.x1 - 1, b.z0 + 1], [b.x0 + 1, b.z1 - 1], [b.x1 - 1, b.z1 - 1]]) lampSpots.push([x, z]);
  const prop = (x, z, rot) => { if (distToRails(x, z) > 8) propSpots.push([x, z, rot, Math.random()]); };
  const runP = (a0, a1, f) => { for (let t = a0 + 16; t < a1 - 16; t += rand(18, 30)) f(t + 6.5); };
  if (b.edges.n) runP(b.x0, b.x1, t => prop(t, b.z0 + 1.2, 0)); if (b.edges.s) runP(b.x0, b.x1, t => prop(t, b.z1 - 1.2, Math.PI));
  if (b.edges.w) runP(b.z0, b.z1, t => prop(b.x0 + 1.2, t, -Math.PI / 2)); if (b.edges.e) runP(b.z0, b.z1, t => prop(b.x1 - 1.2, t, Math.PI / 2));
  const mid = (a, b2) => (a + b2) / 2;
  if (b.x1 - b.x0 > 70) { lampSpots.push([mid(b.x0, b.x1), b.z0 + 1], [mid(b.x0, b.x1), b.z1 - 1]); }
  if (b.z1 - b.z0 > 70) { lampSpots.push([b.x0 + 1, mid(b.z0, b.z1)], [b.x1 - 1, mid(b.z0, b.z1)]); }
}
function canopyGeo() {
  const parts = [];
  const add = (x, y, z, r) => { const g = new THREE.IcosahedronGeometry(r, 2); g.deleteAttribute('uv'); g.deleteAttribute('normal'); const g2 = mergeVerts(g); const p = g2.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (Math.random() - 0.5) * 0.16; p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.82 + y, p.getZ(i) * k + z); } g2.computeVertexNormals(); parts.push(g2); };
  add(0, 6.3, 0, 3.0); add(1.5, 5.6, 0.7, 2.2); add(-1.4, 5.8, -0.8, 2.3);
  const merged = mergeSimple(parts);
  const c = []; const p = merged.attributes.position;
  for (let i = 0; i < p.count; i++) { const v = 0.75 + 0.35 * (p.getY(i) - 3.5) / 5 + Math.random() * 0.08; c.push(0.22 * v, 0.42 * v, 0.16 * v); }
  merged.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return merged;
}
function mergeSimple(geos) {
  const pos = [], nor = [];
  for (const g of geos) { const gg = g.index ? g.toNonIndexed() : g; pos.push(...gg.attributes.position.array); nor.push(...gg.attributes.normal.array); }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return m;
}
function buildProps() {
  const Q = G.Q, o = new THREE.Object3D();
  const spots = treeSpots.filter(() => Math.random() < Q.trees);
  const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 4.6, 6); trunkG.translate(0, 2.3, 0);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x5a4636, roughness: 1 }), spots.length);
  const canopy = new THREE.InstancedMesh(canopyGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), spots.length);
  const tint = new THREE.Color();
  spots.forEach(([x, z, s], i) => {
    o.position.set(x, groundY(x, z), z); o.rotation.set(0, rand(0, 6.28), 0); o.scale.set(s, s * rand(0.9, 1.15), s); o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix); canopy.setMatrixAt(i, o.matrix);
    tint.setHSL(rand(0.22, 0.32), rand(0.35, 0.6), rand(0.42, 0.6)); canopy.setColorAt(i, tint);
    addCollider(x - 0.3, x + 0.3, z - 0.3, z + 0.3, 4, 'tree');
  });
  trunks.castShadow = canopy.castShadow = G.qualityName === 'high'; canopy.receiveShadow = true; scene.add(trunks, canopy);
  // street furniture: hydrants, bins, benches, bus shelters (one merged mesh)
  const pf = new GB();
  for (const [x, z, rot, r] of propSpots) {
    const y = SIDEWALK_Y;
    if (r < 0.3) { pf.obox(x, y + 0.35, z, 0.28, 0.7, 0.28, rot, col(0xc22a2a)); pf.obox(x, y + 0.75, z, 0.2, 0.12, 0.2, rot, col(0xa82222)); addCollider(x - 0.2, x + 0.2, z - 0.2, z + 0.2, 0.8, 'prop'); }
    else if (r < 0.6) { pf.obox(x, y + 0.5, z, 0.55, 1.0, 0.55, rot, col(0x2f4a3a)); pf.obox(x, y + 1.02, z, 0.6, 0.06, 0.6, rot, col(0x1f2a24)); addCollider(x - 0.3, x + 0.3, z - 0.3, z + 0.3, 1, 'prop'); }
    else if (r < 0.88) { pf.obox(x, y + 0.45, z, 1.8, 0.08, 0.5, rot, col(0x6b4a32)); pf.obox(x, y + 0.75, z, 1.8, 0.4, 0.06, rot, col(0x6b4a32)); for (const o of [-0.8, 0.8]) pf.obox(x + Math.cos(rot) * o, y + 0.22, z - Math.sin(rot) * o, 0.06, 0.44, 0.45, rot, col(0x2c2c30)); }
    else { // bus shelter
      const c = Math.cos(rot), s2 = Math.sin(rot);
      pf.obox(x, y + 2.5, z, 3.6, 0.1, 1.6, rot, col(0x3d4248));
      for (const o of [-1.7, 1.7]) pf.obox(x + c * o, y + 1.25, z - s2 * o, 0.08, 2.5, 0.08, rot, col(0x3d4248));
      pf.obox(x + s2 * 0.75, y + 1.3, z + c * 0.75, 3.5, 1.9, 0.04, rot, col(0x9fb7c4));
      pf.obox(x, y + 0.45, z, 2.6, 0.06, 0.4, rot, col(0x55595e));
      pf.obox(x + c * 1.75, y + 1.3, z - s2 * 1.75, 0.05, 1.6, 1.0, rot, col(0xffffff));
    }
  }
  pf.mesh(M.solid, true);
  // street lamps: pole + arm + glowing head
  const poleG = new THREE.CylinderGeometry(0.09, 0.13, 8, 6); poleG.translate(0, 4, 0);
  const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.5, metalness: 0.6 }), lampSpots.length);
  const headG = new THREE.BoxGeometry(0.7, 0.18, 0.4);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0, toneMapped: false });
  const heads = new THREE.InstancedMesh(headG, lampMat, lampSpots.length);
  const glowMat = new THREE.SpriteMaterial({ map: T.glow, color: 0xffcf8a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  W.lampGlow = glowMat;
  const glows = new THREE.Group(); scene.add(glows);
  lampSpots.forEach(([x, z], i) => {
    const y = groundY(x, z);
    o.position.set(x, y, z); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); poles.setMatrixAt(i, o.matrix);
    o.position.set(x, y + 7.95, z); o.updateMatrix(); heads.setMatrixAt(i, o.matrix);
    if (i % 2 === 0) { const s = new THREE.Sprite(glowMat); s.position.set(x, y + 7.7, z); s.scale.setScalar(7); glows.add(s); }
    addCollider(x - 0.15, x + 0.15, z - 0.15, z + 0.15, 8, 'pole');
  });
  poles.castShadow = true; scene.add(poles, heads);
  {
    const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#0a8fb0'); gr.addColorStop(1, '#0b2f5c'); g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
    g.fillStyle = '#ffffff'; g.beginPath(); const cx = 128, cy = 150; g.moveTo(cx - 60, cy + 40); g.lineTo(cx - 60, cy - 30); g.lineTo(cx - 30, cy); g.lineTo(cx, cy - 55); g.lineTo(cx + 30, cy); g.lineTo(cx + 60, cy - 30); g.lineTo(cx + 60, cy + 40); g.closePath(); g.fill();
    g.save(); g.translate(128, 340); g.rotate(-Math.PI / 2); g.font = '900 64px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CHARLOTTE', 0, 0); g.restore();
    const bt = new THREE.CanvasTexture(c); bt.colorSpace = THREE.SRGBColorSpace;
    const bn = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.8, 1.6), new THREE.MeshStandardMaterial({ map: bt, side: THREE.DoubleSide, roughness: 0.8 }), lampSpots.length);
    lampSpots.forEach(([x, z], i) => { const r = Math.floor(Math.random() * 4) * Math.PI / 2; o.position.set(x + Math.sin(r) * 0.45, groundY(x, z) + 5.6, z + Math.cos(r) * 0.45); o.rotation.set(0, r + Math.PI / 2, 0); o.scale.set(1, 1, 1); o.updateMatrix(); bn.setMatrixAt(i, o.matrix); });
    scene.add(bn);
  }
  W.anim.push(() => { const n = nightMix.v; lampMat.color.setRGB(0.45 + n * 1.4, 0.4 + n * 1.15, 0.32 + n * 0.75); glowMat.opacity = n * 0.85; glows.visible = n > 0.05; });
  // traffic signals: one pole per signalised intersection corner, heads colored per phase
  const sig = W.nodes.filter(n => n.signal);
  const sPole = new THREE.InstancedMesh(poleG, poles.material, sig.length);
  const headBox = new THREE.BoxGeometry(0.4, 1.1, 0.4);
  const sHead = new THREE.InstancedMesh(headBox, new THREE.MeshBasicMaterial({ toneMapped: false }), sig.length * 2);
  sig.forEach((n, i) => {
    const px = n.x + n.v.w / 2 + 0.8, pz = n.z + n.h.w / 2 + 0.8;
    o.position.set(px, SIDEWALK_Y, pz); o.scale.set(0.8, 0.75, 0.8); o.updateMatrix(); sPole.setMatrixAt(i, o.matrix);
    o.scale.set(1, 1, 1);
    o.position.set(px, 5.6, pz - 1.2); o.updateMatrix(); sHead.setMatrixAt(i * 2, o.matrix);
    o.position.set(px - 1.2, 5.6, pz); o.updateMatrix(); sHead.setMatrixAt(i * 2 + 1, o.matrix);
    addCollider(px - 0.15, px + 0.15, pz - 0.15, pz + 0.15, 6, 'pole');
  });
  scene.add(sPole, sHead);
  const R = new THREE.Color(2.2, 0.15, 0.1), Gc = new THREE.Color(0.15, 2.0, 0.6), Y = new THREE.Color(2.2, 1.4, 0.1);
  let acc = 0;
  W.anim.push((t, dt) => {
    acc += dt; if (acc < 0.25) return; acc = 0;
    sig.forEach((n, i) => {
      const tt = (G.time + n.phase) % 22;
      sHead.setColorAt(i * 2, tt < 9 ? Gc : tt < 11 ? Y : R);
      sHead.setColorAt(i * 2 + 1, tt >= 11 && tt < 20 ? Gc : tt >= 20 ? Y : R);
    });
    sHead.instanceColor.needsUpdate = true;
  });
  W.anim[W.anim.length - 1](0, 1);
}
// Charlotte touches: the four statues at Trade & Tryon, crown billboards on rooftops
function buildCharlotte() {
  const sq = W.nodes.find(n => n.x === 0 && n.z === 0);
  const g = new GB(), bronze = col(0x6b4a2a), stone = col(0xbdb5a6);
  if (sq) for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const x = sq.x + sx * (sq.v.w / 2 + 3.2), z = sq.z + sz * (sq.h.w / 2 + 3.2), y = SIDEWALK_Y;
    g.box(x - 1.1, x + 1.1, y, y + 2.4, z - 1.1, z + 1.1, stone, { top: true, roof: g, roofCol: stone });
    // abstract bronze figure
    g.box(x - 0.35, x + 0.35, y + 2.4, y + 3.6, z - 0.25, z + 0.25, bronze, { top: true, roof: g, roofCol: bronze });
    g.box(x - 0.45, x + 0.45, y + 3.6, y + 4.6, z - 0.3, z + 0.3, bronze, { top: true, roof: g, roofCol: bronze });
    g.box(x - 0.2, x + 0.2, y + 4.6, y + 5.1, z - 0.2, z + 0.2, bronze, { top: true, roof: g, roofCol: bronze });
    g.box(x + 0.45, x + 0.6, y + 3.8, y + 5.4, z - 0.1, z + 0.1, bronze, { top: true, roof: g, roofCol: bronze });
    addCollider(x - 1.1, x + 1.1, z - 1.1, z + 1.1, 5, 'statue');
  }
  g.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 }));
  // billboard texture: original crown mark + text
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x2 = c.getContext('2d');
  const ads = [['QUEEN CITY', '#0b1d3a', '#ffd23f'], ['CLT', '#ffd23f', '#0b1d3a'], ['UPTOWN', '#0f7f86', '#ffffff'], ['SOUTH END', '#c8323c', '#ffffff']];
  ads.forEach(([t, bg, fg], i) => {
    const ox = (i % 2) * 512, oy = Math.floor(i / 2) * 256;
    x2.fillStyle = bg; x2.fillRect(ox, oy, 512, 256);
    x2.fillStyle = fg; x2.beginPath(); const cx = ox + 90, cy = oy + 128;
    x2.moveTo(cx - 50, cy + 30); x2.lineTo(cx - 50, cy - 25); x2.lineTo(cx - 25, cy); x2.lineTo(cx, cy - 45); x2.lineTo(cx + 25, cy); x2.lineTo(cx + 50, cy - 25); x2.lineTo(cx + 50, cy + 30); x2.closePath(); x2.fill();
    x2.font = '900 ' + (t.length > 6 ? 68 : 110) + 'px Anton, Impact, sans-serif'; x2.textBaseline = 'middle'; x2.fillText(t, ox + 160, cy + 4);
  });
  const bt = new THREE.CanvasTexture(c); bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 4;
  const bm = new THREE.MeshStandardMaterial({ map: bt, emissiveMap: bt, emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.6 });
  W.anim.push(() => { bm.emissiveIntensity = 0.12 + nightMix.v * 0.9; });
  const bb = new THREE.BufferGeometry(), pos = [], uv = [], nor = [], frame = new GB();
  const cand = W.colliders.filter(o => !o.tag && o.h > 14 && o.h < 70 && o.x1 - o.x0 > 14 && o.z1 - o.z0 > 10);
  for (let i = 0; i < Math.min(40, cand.length); i++) {
    const o = cand[Math.floor(Math.random() * cand.length)], ad = i % 4, u0 = (ad % 2) * 0.5, v0 = Math.floor(ad / 2) * 0.5;
    const w = 12, h = 6, x = (o.x0 + o.x1) / 2, z = o.z1 - 1.5, y = o.h + 2.5;
    const P = [[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z]];
    const U = [[u0, 1 - v0 - 0.5], [u0 + 0.5, 1 - v0 - 0.5], [u0 + 0.5, 1 - v0], [u0, 1 - v0]];
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...P[k]); uv.push(...U[k]); nor.push(0, 0, 1); }
    frame.box(x - w / 2 - 0.2, x + w / 2 + 0.2, y - 0.2, y + h + 0.2, z - 0.4, z - 0.05, col(0x2a2d33), { top: true, roof: frame });
    for (const sx of [-0.35, 0.35]) frame.box(x + sx * w - 0.15, x + sx * w + 0.15, o.h, y, z - 0.6, z - 0.3, col(0x2a2d33));
  }
  bb.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bb.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); bb.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const bmesh = new THREE.Mesh(bb, bm); scene.add(bmesh); frame.mesh(M.metal, true);
}
function signAtlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d');
  const signs = [['I-277', 'Inner Loop', 'Uptown'], ['EXIT 1B', 'Tryon St', 'Center City'], ['I-77 N', 'Statesville', ''], ['US-74 E', 'Independence Blvd', ''], ['EXIT 2', 'South End', 'Morehead St'], ['I-77 S', 'Columbia', 'Rock Hill'], ['EXIT 10A', 'Trade St', 'Stadium'], ['NC-16', 'Brookshire Fwy', 'Wilkinson']];
  signs.forEach(([a, b, c2], i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 256;
    g.fillStyle = '#0d5a33'; g.fillRect(x + 4, y + 4, 504, 248); g.strokeStyle = '#f2f2f2'; g.lineWidth = 6; g.strokeRect(x + 14, y + 14, 484, 228);
    g.fillStyle = '#f2f2f2'; g.font = 'bold 54px Arial, Helvetica, sans-serif'; g.fillText(a, x + 36, y + 82);
    g.font = 'bold 64px Arial, Helvetica, sans-serif'; g.fillText(b, x + 36, y + 160); g.font = 'bold 44px Arial, Helvetica, sans-serif'; g.fillText(c2, x + 36, y + 222);
    g.beginPath(); g.moveTo(x + 450, y + 40); g.lineTo(x + 480, y + 80); g.lineTo(x + 462, y + 80); g.lineTo(x + 462, y + 110); g.lineTo(x + 438, y + 110); g.lineTo(x + 438, y + 80); g.lineTo(x + 420, y + 80); g.closePath(); g.fill();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function buildHighwaySigns() {
  const post = new GB(), pos = [], uv = [], nor = [];
  for (const q of W.gantries) {
    const c = Math.cos(q.rot), s2 = Math.sin(q.rot), hw = q.w / 2 + 1.2; // across-road unit = (c, -s2)
    const ax = (x, z, o, along = 0) => [q.x + c * o + s2 * along, q.z - s2 * o + c * along];
    for (const sd of [-1, 1]) { const [px, pz] = ax(0, 0, sd * hw); post.obox(px, 3.6, pz, 0.45, 7.2, 0.45, q.rot, col(0x8d9196)); }
    const [mx, mz] = ax(0, 0, 0); post.obox(mx, 6.9, mz, q.w + 2.4, 0.45, 0.45, q.rot, col(0x8d9196));
    for (const sd of [-1, 1]) {
      const i = Math.floor(Math.random() * 8), u0 = (i % 2) * 0.5, v0 = 1 - Math.floor(i / 2) * 0.25;
      const w = 7.5, h = 3.6, o = sd * q.w * 0.24, [cx, cz] = ax(0, 0, o, -0.3), y = 5.3;
      const P = [[cx - c * w / 2, y - h / 2, cz + s2 * w / 2], [cx + c * w / 2, y - h / 2, cz - s2 * w / 2], [cx + c * w / 2, y + h / 2, cz - s2 * w / 2], [cx - c * w / 2, y + h / 2, cz + s2 * w / 2]];
      const U = [[u0, v0 - 0.25], [u0 + 0.5, v0 - 0.25], [u0 + 0.5, v0], [u0, v0]];
      const n = [-s2, 0, -c];
      for (const k of [0, 2, 1, 0, 3, 2]) { pos.push(...P[k]); uv.push(...U[k]); nor.push(...n); }
    }
  }
  post.mesh(M.metal, true);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: signAtlas(), roughness: 0.5, side: THREE.DoubleSide })); m.castShadow = true; scene.add(m);
}
function buildClouds() {
  // procedural cumulus layer, lit by the sun colour (warm at golden hour)
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), img = g.createImageData(N, N);
  const rnd = []; for (let i = 0; i < 64 * 64; i++) rnd.push(Math.random());
  const noise = (x, y, f) => { x *= f; y *= f; const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, m = f; const r = (a, b) => rnd[((((a % m) + m) % m) * 64 + (((b % m) + m) % m)) % 4096]; const sm = t => t * t * (3 - 2 * t); const a = r(xi, yi), b2 = r(xi + 1, yi), c2 = r(xi, yi + 1), d = r(xi + 1, yi + 1); return a + (b2 - a) * sm(xf) + (c2 - a) * sm(yf) + (a - b2 - c2 + d) * sm(xf) * sm(yf); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N; let n = 0, amp = 0.55, f = 4;
    for (let o = 0; o < 5; o++) { n += noise(u, v, f) * amp; amp *= 0.5; f *= 2; }
    const a = Math.max(0, Math.min(1, (n - 0.52) * 3.2)); const i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 * (0.75 + 0.25 * (1 - a)); img.data[i + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: t }, tint: { value: new THREE.Color(1, 1, 1) }, off: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 vUv; varying vec2 vP; void main(){ vUv=uv; vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform sampler2D map; uniform vec3 tint; uniform vec2 off; varying vec2 vUv; varying vec2 vP; void main(){ vec4 c=texture2D(map, vUv*5.0+off); float edge=1.0-smoothstep(1800.0,4200.0,length(vP)); gl_FragColor=vec4(c.rgb*tint, c.a*edge*0.9); }',
    transparent: true, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), mat); m.rotation.x = Math.PI / 2; m.position.y = 650; m.renderOrder = -1; scene.add(m);
  W.anim.push((tm) => {
    mat.uniforms.off.value.set(tm * 0.0006, tm * 0.0002);
    const sunC = G.sunColor || new THREE.Color(1, 1, 1), n = nightMix.v;
    mat.uniforms.tint.value.setRGB(0.55 + sunC.r * 0.6, 0.55 + sunC.g * 0.55, 0.6 + sunC.b * 0.5).multiplyScalar(1 - n * 0.8);
    m.position.x = G.player ? G.player.x : 0; m.position.z = G.player ? G.player.z : 0;
  });
}
function buildRails() {
  const bal = new GB(), steel = new GB(), ties = new GB();
  const lay = (pts, w) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      bal.strip(ax, az, bx, bz, w, 0.06, WHITE);
      const dx = bx - ax, dz = bz - az, L = hypot(dx, dz), ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
      for (const s of [-0.72, 0.72]) steel.strip(ax + nx * s, az + nz * s, bx + nx * s, bz + nz * s, 0.12, 0.2, col(0x8a8580));
      for (let t = 0; t < L; t += 1.6) { const cx = ax + ux * t, cz = az + uz * t; ties.strip(cx - nx * 1.3, cz - nz * 1.3, cx + nx * 1.3, cz + nz * 1.3, 0.28, 0.12, col(0x4a3a2c)); }
    }
  };
  for (const r of MAP.rails) lay(r.pts, 3.6);
  lay(MAP.lightrail, 4.2);
  bal.mesh(M.ballast, false); steel.mesh(M.metal, false); ties.mesh(M.solid, false);
  // catenary masts along the light rail
  const cat = new GB(); const lr = MAP.lightrail;
  for (let i = 0; i < lr.length - 1; i++) {
    const [ax, az] = lr[i], [bx, bz] = lr[i + 1], L = hypot(bx - ax, bz - az);
    for (let t = 0; t < L; t += 45) { const x = ax + (bx - ax) * t / L + 2.6, z = az + (bz - az) * t / L; cat.box(x - 0.12, x + 0.12, 0, 6.5, z - 0.12, z + 0.12, col(0x55595e)); cat.box(x - 2.8, x, 6.2, 6.35, z - 0.08, z + 0.08, col(0x55595e)); }
  }
  cat.mesh(M.metal, false);
  // build arc-length table for the train
  const segs = []; let tot = 0;
  for (let i = 0; i < lr.length - 1; i++) { const L = hypot(lr[i + 1][0] - lr[i][0], lr[i + 1][1] - lr[i][1]); segs.push({ a: lr[i], b: lr[i + 1], s0: tot, L }); tot += L; }
  W.rail = { segs, len: tot };
}
export function railPoint(s) {
  const r = W.rail; s = clamp(s, 0, r.len);
  for (const g of r.segs) if (s <= g.s0 + g.L) { const t = (s - g.s0) / g.L; return { x: g.a[0] + (g.b[0] - g.a[0]) * t, z: g.a[1] + (g.b[1] - g.a[1]) * t, h: Math.atan2(g.b[0] - g.a[0], g.b[1] - g.a[1]) }; }
  const g = r.segs[r.segs.length - 1]; return { x: g.b[0], z: g.b[1], h: 0 };
}
function buildTerrain() {
  // ground under everything + far "suburbs" of tree canopy so the horizon isn't empty
  const g = new THREE.PlaneGeometry(9000, 9000); g.rotateX(-Math.PI / 2);
  const gt = T.grass.clone(); gt.needsUpdate = true; gt.repeat.set(600, 600);
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: gt, roughness: 1, color: 0x9aa58a }));
  ground.position.y = -0.05; ground.receiveShadow = true; scene.add(ground);
  const n = Math.floor(5200 * G.Q.trees);
  const blob = new THREE.IcosahedronGeometry(1, 1);
  const far = new THREE.InstancedMesh(blob, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), n);
  const tc = new THREE.Color();
  const o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    let x, z; do { x = rand(-3000, 3000); z = rand(-3000, 3000); } while (x > -820 && x < 820 && z > -1100 && z < 1250);
    const s = rand(5, 11); o.position.set(x, s * 0.5, z); o.scale.set(s, s * rand(0.7, 0.95), s); o.rotation.y = rand(0, 6); o.updateMatrix(); far.setMatrixAt(i, o.matrix);
    tc.setHSL(rand(0.22, 0.3), rand(0.35, 0.55), rand(0.22, 0.34)); far.setColorAt(i, tc);
  }
  scene.add(far);
  // distant low-rise boxes (neighbourhoods) for silhouette
  const box = new GB();
  const farO = new GB(), farB = new GB();
  for (let i = 0; i < 1100; i++) {
    let x, z; do { x = rand(-2600, 2600); z = rand(-2600, 2600); } while (x > -850 && x < 850 && z > -1150 && z < 1300);
    const d = Math.hypot(x, z), w = rand(14, 40), dd = rand(14, 40), h = d < 1500 && Math.random() < 0.25 ? rand(25, 70) : rand(7, 20);
    const brick = Math.random() < 0.45; (brick ? farB : farO).box(x, x + w, 0, h, z, z + dd, col(pick(brick ? BRICK_TINTS : APT_TINTS)), { top: true, roof: box, roofCol: col(0x8a857e) });
  }
  farO.mesh(M.apartment, false); farB.mesh(M.brick, false); box.mesh(M.roof, false);
}
export function updateWorld(dt) {
  for (const f of W.anim) f(G.time, dt);
  const n = nightMix.v;
  for (const k of ['glass', 'office', 'brick', 'apartment']) M[k].emissiveIntensity = n * (k === 'glass' ? 1.6 : 1.3);
  M.store.emissiveIntensity = 0.25 + n * 1.6;
}
// random point on a road lane, away from a position
export function randomLanePoint(minD, maxD, px, pz, filter) {
  for (let t = 0; t < 40; t++) {
    const e = pick(W.edges); if (filter && !filter(e)) continue;
    const s = rand(18, Math.max(19, e.len - 18));
    const lane = rint(0, e.lanes - 1), off = e.street.fwy ? 3.4 + lane * 3.6 : (e.lanes > 1 ? 2.6 + lane * 3.6 : e.w / 4);
    const x = e.a.x + e.dx * s + (-e.dz) * off, z = e.a.z + e.dz * s + e.dx * off;
    const d = hypot(x - px, z - pz);
    if (d >= minD && d <= maxD) return { x, z, e, s, lane, h: Math.atan2(e.dx, e.dz) };
  }
  return null;
}
