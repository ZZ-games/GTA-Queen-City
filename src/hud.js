import { G, $, clamp, hypot, IS_TOUCH } from './core.js';
import { W, zoneName, streetName } from './world.js';
import { cars } from './vehicles.js';
import { peds } from './actors.js';
import { WEAPONS } from './weapons.js';
import { POL } from './police.js';

const MS = 0.6; // map pixels per metre
let mapCanvas, ox, oz;
export const HUD = { blips: [], route: null, objective: '', zoneT: 0, lastZone: '', lastStreet: '' };
export function buildMapCanvas() {
  const B = W.map.bounds; ox = -B.x0 + 60; oz = -B.z0 + 60;
  const w = Math.ceil((B.x1 - B.x0 + 120) * MS), h = Math.ceil((B.z1 - B.z0 + 120) * MS);
  mapCanvas = document.createElement('canvas'); mapCanvas.width = w; mapCanvas.height = h;
  const g = mapCanvas.getContext('2d');
  const X = x => (x + ox) * MS, Z = z => (z + oz) * MS;
  g.fillStyle = '#5d6e57'; g.fillRect(0, 0, w, h);
  for (const b of W.blocks) { g.fillStyle = b.park ? '#4f7f45' : '#3b4048'; g.fillRect(X(b.x0), Z(b.z0), (b.x1 - b.x0) * MS, (b.z1 - b.z0) * MS); }
  for (const c of W.colliders) { if (c.tag || c.h < 3) continue; g.fillStyle = c.h > 80 ? '#7a8290' : '#646b76'; g.fillRect(X(c.x0), Z(c.z0), (c.x1 - c.x0) * MS, (c.z1 - c.z0) * MS); }
  g.strokeStyle = '#a77e5a'; g.lineWidth = 2; g.setLineDash([3, 3]);
  for (const r of [...W.map.rails.map(r => r.pts), W.map.lightrail]) { g.beginPath(); r.forEach((p, i) => i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))); g.stroke(); }
  g.setLineDash([]);
  for (const s of W.V) { g.fillStyle = s.fwy ? '#e2b25b' : '#c9c9c9'; g.fillRect(X(s.x - s.w / 2), Z(s.z0 - s.w / 2), s.w * MS, (s.z1 - s.z0 + s.w) * MS); }
  for (const s of W.H) { g.fillStyle = s.fwy ? '#e2b25b' : '#c9c9c9'; g.fillRect(X(s.x0 - s.w / 2), Z(s.z - s.w / 2), (s.x1 - s.x0 + s.w) * MS, s.w * MS); }
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = 'bold 13px Rajdhani, sans-serif'; g.textAlign = 'center';
  for (const z of W.map.zones) g.fillText(z.name.toUpperCase(), X((z.x0 + z.x1) / 2), Z((z.z0 + z.z1) / 2));
  HUD.mapCanvas = mapCanvas; HUD.X = X; HUD.Z = Z;
}
// ---------- GPS (Dijkstra over the street graph) ----------
function nearestNode(x, z) { let b = null, bd = 1e9; for (const n of W.nodes) { const d = hypot(n.x - x, n.z - z); if (d < bd) { bd = d; b = n; } } return b; }
export function computeRoute(fx, fz, tx, tz) {
  const s = nearestNode(fx, fz), t = nearestNode(tx, tz); if (!s || !t) return null;
  const dist = new Map([[s, 0]]), prev = new Map(), open = new Set([s]);
  while (open.size) {
    let u = null, ud = 1e18; for (const n of open) { const d = dist.get(n); if (d < ud) { ud = d; u = n; } }
    open.delete(u); if (u === t) break;
    for (const e of u.edges) { const nd = ud + e.len / (e.street.fwy ? 1.6 : 1); if (nd < (dist.get(e.b) ?? 1e18)) { dist.set(e.b, nd); prev.set(e.b, u); open.add(e.b); } }
  }
  const path = [[tx, tz]]; let n = t; while (n) { path.push([n.x, n.z]); n = prev.get(n); } path.push([fx, fz]);
  return path.reverse();
}
let routeT = 0;
export function updateRoute(dt, target) {
  routeT -= dt; if (!target) { HUD.route = null; return; }
  if (routeT > 0) return; routeT = 1;
  const p = G.player.pos(); HUD.route = computeRoute(p.x, p.z, target.x, target.z);
}
// ---------- minimap ----------
const mini = $('mini'), mg = mini.getContext('2d');
export function drawMinimap() {
  const P = G.player; if (!P || !mapCanvas) return;
  const Wd = mini.width, Ht = mini.height, p = P.pos();
  const zoom = P.car ? 0.8 + clamp(P.car.speed / 40, 0, 0.6) : 1.15; // metres per px scale factor
  mg.save(); mg.clearRect(0, 0, Wd, Ht);
  mg.beginPath(); mg.roundRect(0, 0, Wd, Ht, 14); mg.clip();
  mg.fillStyle = '#5d6e57'; mg.fillRect(0, 0, Wd, Ht);
  mg.translate(Wd / 2, Ht * 0.62);
  const yaw = P.cam.yaw; mg.rotate(yaw - Math.PI + Math.PI);
  const k = 1 / zoom / MS * 1.3; mg.scale(k, k);
  mg.translate(-HUD.X(p.x), -HUD.Z(p.z));
  mg.drawImage(mapCanvas, 0, 0);
  // route
  if (HUD.route) { mg.strokeStyle = '#b452ff'; mg.lineWidth = 6 / k; mg.lineJoin = 'round'; mg.beginPath(); HUD.route.forEach((q, i) => i ? mg.lineTo(HUD.X(q[0]), HUD.Z(q[1])) : mg.moveTo(HUD.X(q[0]), HUD.Z(q[1]))); mg.stroke(); }
  // police & enemies
  const flash = Math.floor(G.time * 6) % 2;
  for (const c of cars) if (c.type === 'police' && c.siren && !c.wreck) { mg.fillStyle = flash ? '#ff3344' : '#3a6bff'; dot(c.x, c.z, 7 / k); }
  for (const a of peds) { if (a.dead) continue; if (a.kind === 'enemy' || (a.angryAtPlayer && a.hostile)) { mg.fillStyle = '#ff3b3b'; dot(a.x, a.z, 5 / k); } else if (a.copUnit && G.wanted) { mg.fillStyle = flash ? '#ff3344' : '#3a6bff'; dot(a.x, a.z, 5 / k); } }
  if (POL.heli) { mg.fillStyle = flash ? '#ff3344' : '#3a6bff'; dot(POL.heli.x, POL.heli.z, 9 / k); }
  // blips
  for (const b of HUD.blips) { if (b.hidden) continue; blip(b, k); }
  mg.restore();
  // edge-clamped objective blip
  for (const b of HUD.blips) if (b.main) {
    const dx = b.x - p.x, dz = b.z - p.z; const c = Math.cos(-yaw), s = Math.sin(-yaw);
    let sx = (dx * c - dz * s) * k * MS, sy = (dx * s + dz * c) * k * MS;
    const lim = [Wd / 2 - 10, Ht * 0.62 - 10, Ht * 0.38 - 10];
    if (Math.abs(sx) > lim[0] || sy < -lim[1] || sy > lim[2]) { const f = Math.min(lim[0] / Math.abs(sx || 1e-3), sy < 0 ? lim[1] / -sy : lim[2] / (sy || 1e-3)); sx *= f; sy *= f; mg.fillStyle = b.color || '#ffd23f'; mg.beginPath(); mg.arc(Wd / 2 + sx, Ht * 0.62 + sy, 6, 0, 7); mg.fill(); mg.strokeStyle = '#000'; mg.lineWidth = 2; mg.stroke(); }
  }
  // player arrow (camera-relative heading)
  const ph = P.car ? P.car.h : P.h; const rel = -(ph - (yaw + Math.PI));
  mg.save(); mg.translate(Wd / 2, Ht * 0.62); mg.rotate(rel + Math.PI);
  mg.fillStyle = '#fff'; mg.strokeStyle = '#111'; mg.lineWidth = 2; mg.beginPath(); mg.moveTo(0, -9); mg.lineTo(7, 8); mg.lineTo(0, 4); mg.lineTo(-7, 8); mg.closePath(); mg.fill(); mg.stroke(); mg.restore();
  // north indicator
  const nx = Wd / 2 + Math.sin(-yaw + Math.PI) * (Wd / 2 - 12), ny = Ht / 2 - Math.cos(-yaw + Math.PI) * (Ht / 2 - 12);
  mg.fillStyle = '#fff'; mg.font = 'bold 12px Rajdhani,sans-serif'; mg.textAlign = 'center'; mg.textBaseline = 'middle'; mg.fillText('N', clamp(nx, 10, Wd - 10), clamp(ny, 10, Ht - 10));
}
function dot(x, z, r) { mg.beginPath(); mg.arc(HUD.X(x), HUD.Z(z), r, 0, 7); mg.fill(); }
function blip(b, k) {
  const x = HUD.X(b.x), z = HUD.Z(b.z), r = (b.main ? 9 : 8) / k;
  mg.fillStyle = b.color || '#ffd23f'; mg.strokeStyle = '#111'; mg.lineWidth = 2 / k;
  mg.beginPath(); mg.arc(x, z, r, 0, 7); mg.fill(); mg.stroke();
  if (b.icon) { mg.save(); mg.translate(x, z); mg.rotate(-(G.player.cam.yaw)); mg.fillStyle = '#111'; mg.font = `bold ${11 / k}px Rajdhani,sans-serif`; mg.textAlign = 'center'; mg.textBaseline = 'middle'; mg.fillText(b.icon, 0, 0.5 / k); mg.restore(); }
}
// ---------- text HUD ----------
const el = {};
for (const id of ['stbar', 'kbhelp', 'prompt', 'tr', 'wblock', 'cash', 'stars', 'wname', 'wammo', 'hpbar', 'arbar', 'zone', 'street', 'sub', 'obj', 'banner', 'bannerT', 'bannerS', 'big', 'toast', 'speedo', 'hurt', 'cross', 'scope', 'radio', 'help', 'evade']) el[id] = $(id);
let starEls = [];
export function initHUD() {
  for (let i = 0; i < 5; i++) { const s = document.createElement('i'); s.textContent = '★'; el.stars.appendChild(s); starEls.push(s); }
}
let cashShown = -1, toastT = 0, helpT = 0, cashT = 0, lastMoney = null, wT = 0, lastW = null, objT = 0, lastObj = '';
HUD.promptText = ''; HUD.promptKey = '';
export function showKbHelp() { try { if (localStorage.getItem('qc_kbhelp')) return; localStorage.setItem('qc_kbhelp', '1'); } catch (e) { } HUD.kbHelpT = 12; }
export function prompt(key, text) { HUD.promptKey = key; HUD.promptText = text; }
const btns = {}; for (const b of document.querySelectorAll('#touch [data-btn]')) btns[b.dataset.btn] = b;
function showBtn(n, on) { const b = btns[n]; if (b) b.classList.toggle('hide', !on); }
let firedT = 0;
export function noteFired() { firedT = 3; }
export function updateHUD(dt) {
  const P = G.player; if (!P) return;
  if (cashShown < 0) cashShown = P.money; cashShown += (P.money - cashShown) * Math.min(1, dt * 6); if (Math.abs(P.money - cashShown) < 1) cashShown = P.money;
  el.cash.textContent = '$' + Math.round(cashShown).toLocaleString();
  if (lastMoney !== P.money) { if (lastMoney !== null) cashT = 4; lastMoney = P.money; }
  cashT -= dt; firedT -= dt;
  if (lastW !== P.cur) { wT = 3; lastW = P.cur; } wT -= dt;
  const armed = P.cur !== 'fists';
  el.cash.classList.remove('fade');
  if (HUD.kbHelpT > 0) { HUD.kbHelpT -= dt; el.kbhelp.classList.toggle('show', HUD.kbHelpT > 0); }
  el.wblock.classList.toggle('fade', !(armed && (P.aiming || wT > 0 || firedT > 0 || P.reloadT > 0)));
  el.stars.classList.toggle('fade', G.wanted === 0);
  // contextual prompt (only when something can be done)
  if (HUD.promptText && !G.cutscene && !P.dead) { el.prompt.innerHTML = ((IS_TOUCH && !document.body.classList.contains('kb')) || !HUD.promptKey ? '' : `<kbd>${HUD.promptKey}</kbd>`) + HUD.promptText; el.prompt.classList.add('show'); } else el.prompt.classList.remove('show');
  if (IS_TOUCH) {
    const foot = !P.car && !P.dead, s0 = P.weapons[P.cur], w0 = WEAPONS[P.cur];
    const nearFoe = peds.some(a => !a.dead && Math.hypot(a.x - P.x, a.z - P.z) < 3.5);
    const owned = Object.keys(P.weapons).filter(k => k === 'fists' || P.weapons[k].clip + P.weapons[k].ammo > 0).length;
    showBtn('fire', foot ? (armed || nearFoe) : (P.car && (P.cur === 'pistol' || P.cur === 'smg')));
    btns.fire && (btns.fire.textContent = armed ? '' : 'PUNCH');
    showBtn('aim', foot && armed); showBtn('jump', foot || !!P.car); btns.jump && (btns.jump.textContent = P.car ? 'DRIFT' : 'JUMP'); showBtn('enter', !!P.car || HUD.promptKey === 'F');
    showBtn('weapon', owned > 1 && !P.dead); showBtn('reload', foot && armed && w0.clip && s0.clip < w0.clip && s0.ammo > 0);
  }
  HUD.promptText = ''; HUD.promptKey = '';
  starEls.forEach((s, i) => { s.className = i < G.wanted ? (G.evadeFrac > 0 && Math.floor(G.time * 3) % 2 ? 'on dim' : 'on') : ''; });
  const w = WEAPONS[P.cur], s = P.weapons[P.cur];
  el.wname.textContent = w.name.toUpperCase();
  el.wammo.textContent = w.melee ? '' : (P.reloadT > 0 ? 'RELOADING' : `${s.clip}  /  ${s.ammo}`);
  el.hpbar.style.width = clamp(P.hp, 0, 100) + '%'; el.hpbar.classList.toggle('low', P.hp < 30);
  el.arbar.style.width = clamp(P.armor, 0, 100) + '%'; el.stbar.style.width = clamp(P.stamina ?? 100, 0, 100) + '%';
  el.hurt.style.opacity = Math.max(P.hurtT * 2, P.hp < 25 ? 0.35 + Math.sin(G.time * 5) * 0.15 : 0);
  // zone + street name display on change (like a GPS ribbon)
  const p = P.pos(), zn = zoneName(p.x, p.z), st = streetName(p.x, p.z);
  if (zn !== HUD.lastZone || st !== HUD.lastStreet) { if (zn !== HUD.lastZone) HUD.zoneT = 5; HUD.lastZone = zn; HUD.lastStreet = st; el.zone.textContent = zn; el.street.textContent = (st ? st + '  ·  ' : '') + 'Charlotte, NC'; }
  HUD.zoneT -= dt;
  if (P.car) { el.speedo.style.display = 'block'; el.speedo.innerHTML = `${Math.round(Math.abs(P.car.vF) * 2.237)}<small>MPH</small><b style="width:${clamp(P.car.hp / P.car.spec.hp * 100, 0, 100)}%"></b>`; } else el.speedo.style.display = 'none';
  const showCross = !P.car && !P.dead && !G.cutscene && (P.aiming || IS_TOUCH && P.cur !== 'fists');
  const scoped = P.aiming && w.scope && !P.car;
  el.cross.style.display = showCross && !scoped ? 'block' : 'none';
  el.scope.style.display = scoped ? 'block' : 'none';
  if (HUD.objective !== lastObj) { lastObj = HUD.objective; objT = 8; } objT -= dt;
  el.obj.textContent = HUD.objective; el.obj.classList.toggle('show', !!HUD.objective && !G.cutscene && (objT > 0 || HUD.forceObj));
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) el.toast.classList.remove('show'); }
  if (helpT > 0) { helpT -= dt; if (helpT <= 0) el.help.classList.remove('show'); }
  drawMinimap();
}
export function mapToWorld(cx, cy) { const f = HUD.fullXf; if (!f) return null; const mx = (cx - f.dx) / f.s, my = (cy - f.dy) / f.s; if (mx < 0 || my < 0 || mx > mapCanvas.width || my > mapCanvas.height) return null; return { x: mx / MS - ox, z: my / MS - oz }; }
export function toast(t, dur = 2.5) { el.toast.textContent = t; el.toast.classList.add('show'); toastT = dur; }
export function help(html, dur = 6) { el.help.innerHTML = html; el.help.classList.add('show'); helpT = dur; }
export function subtitle(who, text) { el.sub.innerHTML = who ? `<b class="${who.toLowerCase()}">${who}:</b> ${text}` : text; el.sub.style.opacity = text ? 1 : 0; }
export function banner(title, sub, color = '#ffd23f', dur = 4.5) {
  el.bannerT.textContent = title; el.bannerT.style.color = color; el.bannerS.textContent = sub || ''; el.banner.classList.add('show');
  clearTimeout(banner._t); banner._t = setTimeout(() => el.banner.classList.remove('show'), dur * 1000);
}
export function bigText(t, color) { el.big.textContent = t; el.big.style.color = color || '#e8e8e8'; el.big.classList.toggle('show', !!t); }
export function radioText(t) { el.radio.textContent = t; el.radio.classList.add('show'); clearTimeout(radioText._t); radioText._t = setTimeout(() => el.radio.classList.remove('show'), 2500); }
// ---------- full map ----------
export function drawFullMap(cv) {
  const g = cv.getContext('2d'); const W2 = cv.width, H = cv.height; g.clearRect(0, 0, W2, H);
  const s = Math.min(W2 / mapCanvas.width, H / mapCanvas.height);
  const dx = (W2 - mapCanvas.width * s) / 2, dy = (H - mapCanvas.height * s) / 2;
  HUD.fullXf = { s, dx, dy }; g.save(); g.translate(dx, dy); g.scale(s, s); g.drawImage(mapCanvas, 0, 0);
  g.font = 'bold 11px Rajdhani,sans-serif'; g.textAlign = 'center';
  for (const l of W.map.landmarks) { g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillText(l.name, HUD.X(l.at[0]), HUD.Z(l.at[1]) - 8); }
  if (HUD.route) { g.strokeStyle = '#b452ff'; g.lineWidth = 4; g.beginPath(); HUD.route.forEach((q, i) => i ? g.lineTo(HUD.X(q[0]), HUD.Z(q[1])) : g.moveTo(HUD.X(q[0]), HUD.Z(q[1]))); g.stroke(); }
  for (const b of HUD.blips) { if (b.hidden) continue; g.fillStyle = b.color || '#ffd23f'; g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.arc(HUD.X(b.x), HUD.Z(b.z), 9, 0, 7); g.fill(); g.stroke(); if (b.icon) { g.fillStyle = '#111'; g.font = 'bold 12px Rajdhani,sans-serif'; g.textBaseline = 'middle'; g.fillText(b.icon, HUD.X(b.x), HUD.Z(b.z) + 1); g.textBaseline = 'alphabetic'; } if (b.label) { g.fillStyle = '#fff'; g.font = 'bold 12px Rajdhani,sans-serif'; g.fillText(b.label, HUD.X(b.x), HUD.Z(b.z) + 22); } }
  const p = G.player.pos(); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.beginPath(); g.arc(HUD.X(p.x), HUD.Z(p.z), 7, 0, 7); g.fill(); g.stroke();
  g.restore();
}
