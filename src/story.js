import { THREE, G, scene, camera, rand, rint, pick, clamp, lerp, hypot, grade } from './core.js';
import { W, groundY, randomLanePoint } from './world.js';
import { cars, Car } from './vehicles.js';
import { peds, Actor, spawnEnemy } from './actors.js';
import { makeLook } from './human.js';
import { spawnPickup, pickups, removePickup, WEAPONS } from './weapons.js';
import { setWanted, POL } from './police.js';
import { HUD, subtitle, banner, toast, help, updateRoute, prompt } from './hud.js';
import { took } from './input.js';
import { sfx } from './audio.js';

// ---------------- cast (original characters) ----------------
export const CAST = {
  tasha: { name: 'TASHA', look: { skin: 0xa86b3c, hair: 0x161616, top: 0xd96b2b, jacket: null, bottom: 0x2b3a55, shoes: 0xf4f4f4, female: true, build: 0.98, hat: null, vest: null } },
  mook: { name: 'MOOK', look: { skin: 0x5c3a1e, hair: 0x111111, top: 0x1f1f24, jacket: 0xb3282d, bottom: 0x1d1d22, shoes: 0xf4f4f4, female: false, build: 1.22, hat: 0x111111, vest: null } },
  doyle: { name: 'DOYLE', look: { skin: 0xf1c8a5, hair: 0x8f8f8f, top: 0xf4f4f4, jacket: 0x3a3f4a, bottom: 0x3a3f4a, shoes: 0x111111, female: false, build: 1.05, hat: null, vest: null } },
  hale: { name: 'HALE', look: { skin: 0xffdbac, hair: 0xb9a27a, top: 0xf4f4f4, jacket: 0x12131a, bottom: 0x12131a, shoes: 0x2a1a10, female: false, build: 1.0, hat: null, vest: null } },
};
function npc(id, x, z, h = 0) { const a = new Actor('npc', x, z, makeLook(CAST[id].look)); a.h = h; a.persist = true; a.noDrop = true; a.hp = 9999; a.castId = id; a.sync(); return a; }
const P = () => G.player;
const poi = (id) => W.pois[id].door || W.pois[id];
const at = (id, dx = 0, dy = 0, dz = 0) => { const p = poi(id); return [p.x + dx, groundY(p.x, p.z) + dy, p.z + dz]; };

// ---------------- cutscene engine ----------------
const lb = document.getElementById('letterbox');
export function playCutscene(sc) {
  return new Promise(resolve => {
    const ctx = { actors: [], cars: [] };
    if (sc.setup) sc.setup(ctx);
    let i = 0, t = 0, lineI = 0; const shots = sc.shots;
    G.cutscene = { tick, skip }; document.body.classList.add('cine'); lb.classList.add('on');
    if (P()) { P().root.visible = !!sc.showPlayer && !P().car; }
    function finish() {
      G.cutscene = null; document.body.classList.remove('cine'); lb.classList.remove('on'); subtitle('', '');
      if (P()) P().root.visible = !P().car;
      if (sc.end) sc.end(ctx);
      for (const a of ctx.actors) if (!a.keep) a.remove();
      for (const c of ctx.cars) if (!c.keep) c.remove();
      resolve(ctx);
    }
    function skip() { i = shots.length; finish(); }
    function tick(dt) {
      if (took('skip') || took('pause')) { skip(); return; }
      const s = shots[i]; if (!s) return;
      t += dt; const k = clamp(t / s.dur, 0, 1), e = k * k * (3 - 2 * k);
      const f = typeof s.cam === 'function' ? s.cam(ctx) : s.cam, l = typeof s.look === 'function' ? s.look(ctx) : s.look;
      const c0 = f[0], c1 = f[1] || f[0], l0 = l[0], l1 = l[1] || l[0];
      camera.position.set(lerp(c0[0], c1[0], e), lerp(c0[1], c1[1], e), lerp(c0[2], c1[2], e));
      camera.lookAt(lerp(l0[0], l1[0], e), lerp(l0[1], l1[1], e), lerp(l0[2], l1[2], e));
      if (camera.fov !== (s.fov || 50)) { camera.fov = s.fov || 50; camera.updateProjectionMatrix(); }
      const lines = s.lines || [];
      while (lineI < lines.length && t >= lines[lineI][0]) { const [, who, txt] = lines[lineI]; subtitle(who, txt); for (const a of ctx.actors) a.talk = a.castId && CAST[a.castId].name === who; lineI++; }
      if (s.on) s.on(t, ctx, dt);
      if (t >= s.dur) { i++; t = 0; lineI = 0; if (i >= shots.length) finish(); else if (shots[i].clear !== false) subtitle('', ''); }
    }
  });
}
// in-game dialogue (phone calls / ride-along chatter)
const talkQ = []; let talkT = 0;
export function say(lines) { for (const l of lines) talkQ.push(l); }
function updateTalk(dt) {
  if (G.cutscene) return;
  talkT -= dt;
  if (talkT <= 0) { if (talkQ.length) { const [who, txt, d] = talkQ.shift(); subtitle(who, txt); talkT = d || Math.max(2.8, txt.length * 0.055); } else if (talkT < -0.2 && talkT > -1) subtitle('', ''); }
}

// ---------------- markers ----------------
const coronaMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
const corona = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.6, 32, 1, true), coronaMat); corona.visible = false; scene.add(corona);
const arrowMat = new THREE.MeshBasicMaterial({ color: 0x5aa7ff, toneMapped: false });
const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.9, 4).rotateX(Math.PI), arrowMat); arrow.visible = false; scene.add(arrow);
function showCorona(x, z, r, color = 0xffd23f) { corona.visible = true; corona.position.set(x, groundY(x, z) + 0.8, z); corona.scale.set(r, 1, r); coronaMat.color.set(color); }
function showArrow(obj, color) { arrow.visible = true; arrowMat.color.set(color); arrow.position.set(obj.x, (obj.y || 0) + (obj.len ? 3.2 : 2.6) + Math.sin(G.time * 4) * 0.2, obj.z); arrow.rotation.y = G.time * 2; }
function hideMarkers() { corona.visible = false; arrow.visible = false; }

// ---------------- mission runtime ----------------
export const STORY = { idx: 0, active: null, unlocked: new Set(['pistol']), done: false };
function blipFor(x, z, o = {}) { return Object.assign({ x, z, color: '#ffd23f' }, o); }
function setObjective(text, target, blipOpts) {
  HUD.objective = text || '';
  HUD.blips = HUD.blips.filter(b => !b.mission);
  if (target) HUD.blips.push(Object.assign(blipFor(target.x, target.z), { main: true, mission: true }, blipOpts || {}));
  STORY.target = target || null;
}
// step builders ------------------------------------------------------
const goto = (getT, r, text, opt = {}) => ({
  start(m) { this.t = typeof getT === 'function' ? getT(m) : getT; setObjective(text, this.t); },
  update(dt, m) {
    const p = P().pos(), t = this.t;
    if (opt.car && P().car !== m.cars[opt.car]) { const c = m.cars[opt.car]; if (!c || c.wreck) return 'fail:' + (opt.carLost || 'The car was destroyed.'); HUD.objective = 'Get back in the ' + (opt.carName || 'car') + '.'; STORY.target = c; showArrow(c, 0x5aa7ff); corona.visible = false; HUD.blips.forEach(b => { if (b.mission) { b.x = c.x; b.z = c.z; b.color = '#5aa7ff'; } }); return; }
    HUD.objective = text; STORY.target = t; HUD.blips.forEach(b => { if (b.mission) { b.x = t.x; b.z = t.z; b.color = '#ffd23f'; } });
    arrow.visible = false; showCorona(t.x, t.z, r);
    if (opt.noWanted && G.wanted > 0 && hypot(p.x - t.x, p.z - t.z) < r + 40) { HUD.objective = 'Lose the cops first.'; return; }
    if (hypot(p.x - t.x, p.z - t.z) < r && (!opt.onFoot || !P().car) && (!opt.inCar || P().car)) { if (opt.car && m.cars[opt.car]) { const c = m.cars[opt.car]; if (opt.minHp && c.hp / c.spec.hp < opt.minHp) return 'fail:The car is too damaged. Tasha won\'t take it.'; } return 'done'; }
  },
  end() { hideMarkers(); },
});
const enter = (tag, text, color = 0x5aa7ff) => ({
  start(m) { setObjective(text, m.cars[tag], { color: '#5aa7ff' }); },
  update(dt, m) { const c = m.cars[tag]; if (!c || c.wreck) return 'fail:The car was destroyed.'; showArrow(c, color); HUD.blips.forEach(b => { if (b.mission) { b.x = c.x; b.z = c.z; } }); STORY.target = c; if (P().car === c) return 'done'; },
  end() { hideMarkers(); },
});
const killAll = (tag, text) => ({
  start(m) { setObjective(text, null); },
  update(dt, m) { const left = (m.actors[tag] || []).filter(a => !a.dead); if (!left.length) return 'done'; HUD.objective = `${text} (${left.length} left)`; let n = null, nd = 1e9; const p = P().pos(); for (const a of left) { const d = hypot(a.x - p.x, a.z - p.z); if (d < nd) { nd = d; n = a; } } STORY.target = nd > 60 ? n : null; showArrow(n, 0xff3b3b); },
  end() { hideMarkers(); },
});
const lose = (text = 'Lose the cops.') => ({ start() { setObjective(text, null); }, update() { if (G.wanted === 0) return 'done'; } });
const wait = (t) => ({ start() { this.t = t; }, update(dt) { this.t -= dt; if (this.t <= 0) return 'done'; } });
const cut = (sc) => ({ start(m) { this.done = false; hideMarkers(); setObjective('', null); playCutscene(typeof sc === 'function' ? sc(m) : sc).then(() => { this.done = true; }); }, update() { if (this.done) return 'done'; } });
const doit = (fn) => ({ start(m) { fn(m); }, update() { return 'done'; } });
const phone = (lines) => doit(() => { sfx('blip'); say(lines); });

function spawnCar(m, tag, type, x, z, h, paint) { const c = new Car(type, x, z, h, paint); c.persist = true; c.tag = tag; m.cars[tag] = c; m.ents.push(c); return c; }
function enemies(m, tag, list) { const arr = m.actors[tag] = m.actors[tag] || []; for (const [x, z, w, o] of list) { const a = spawnEnemy(x, z, w, o || {}); arr.push(a); m.ents.push(a); } return arr; }
function around(p, r, n, w) { const out = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + rand(-0.3, 0.3); out.push([p.x + Math.cos(a) * r * rand(0.7, 1.1), p.z + Math.sin(a) * r * rand(0.7, 1.1), typeof w === 'function' ? w(i) : w]); } return out; }
function streetPointNear(x, z, minD = 0, maxD = 60) { const p = randomLanePoint(minD, maxD, x, z); return p || { x, z, h: 0 }; }

// ---------------- the six missions ----------------
export const MISSIONS = [
  { id: 'homecoming', title: 'Homecoming', contact: 'transit', icon: 'Q', blipColor: '#ffd23f', reward: 500,
    intro: () => ({
      setup(ctx) {
        const t = poi('transit');
        ctx.tasha = npc('tasha', t.x + 6, t.z + 18, Math.PI); ctx.actors.push(ctx.tasha);
        const sp = streetPointNear(t.x, t.z + 25, 0, 40);
        STORY.m.cars.tashaCar = new Car('sedan', sp.x, sp.z, sp.h, 0x1aa39a); STORY.m.cars.tashaCar.persist = true; STORY.m.ents.push(STORY.m.cars.tashaCar);
        P().x = t.x + 2; P().z = t.z + 12; P().h = Math.PI;
      },
      showPlayer: true,
      shots: [
        { dur: 7, fov: 42, cam: () => { const c = poi('crown'); return [[c.x + 420, 120, c.z + 380], [c.x + 220, 70, c.z + 230]]; }, look: () => { const c = poi('crown'); return [[c.x, 150, c.z], [c.x, 120, c.z]]; }, lines: [[0.5, '', '<span class="title">QUEEN CITY</span>'], [4.2, '', 'Charlotte, North Carolina']] },
        { dur: 5, fov: 45, cam: () => [at('transit', -14, 3, 28), at('transit', -8, 2.4, 22)], look: () => [at('transit', 2, 1.5, 12), at('transit', 4, 1.5, 15)], lines: [[0.4, 'TASHA', 'Four years, Jay. Four years and you still walk like you own Trade Street.']], on: (t, ctx) => { P().root.visible = true; P().x += 0.012; P().human.pose(0.016, { speed: 1.4 }); P().root.position.set(P().x, P().y, P().z); } },
        { dur: 4.5, fov: 40, cam: () => [at('transit', 4, 1.8, 20)], look: () => [at('transit', 2, 1.6, 12)], lines: [[0.2, 'JAY', "Somebody's gotta. City looks taller."]] },
        { dur: 5.5, fov: 40, cam: () => [at('transit', 0, 1.7, 13)], look: () => [at('transit', 6, 1.6, 18)], lines: [[0.2, 'TASHA', "Hale Capital's been busy. Half of West End's got his name on a fence now."]] },
        { dur: 5, fov: 40, cam: () => [at('transit', 8, 1.8, 16)], look: () => [at('transit', 2, 1.6, 12)], lines: [[0.2, 'JAY', "Hale... Not on the curb. Take me to the shop."], [2.6, 'TASHA', 'You drive. I wanna see if you still remember how.']] },
      ],
      end(ctx) { P().root.visible = true; },
    }),
    steps: [
      enter('tashaCar', "Get in Tasha's car."),
      phone([['TASHA', "Shop's in South End, off Carson. Follow the GPS like a tourist if you have to."], ['TASHA', "Light rail's new since you left. Don't race it. It wins."]]),
      goto(() => poi('shop'), 5, "Drive to Tasha's Body Shop in South End.", { car: 'tashaCar', carName: "Tasha's car" }),
    ],
    outro: () => ({
      setup(ctx) { const s = poi('shop'); ctx.tasha = npc('tasha', s.x + 2.5, s.z - 1, -Math.PI / 2); ctx.actors.push(ctx.tasha); P().getOut && P().car && P().getOut(); P().x = s.x - 1.5; P().z = s.z; P().h = Math.PI / 2; },
      showPlayer: true,
      shots: [
        { dur: 4.5, fov: 45, cam: () => [at('shop', -6, 4, 14), at('shop', -3, 2.5, 9)], look: () => [at('shop', 0, 2, -4)], lines: [[0.3, 'TASHA', "Welcome to Tasha's. Paint, parts, and no questions."]] },
        { dur: 6, fov: 40, cam: () => [at('shop', 4, 1.7, 5)], look: () => [at('shop', 0, 1.6, 0)], lines: [[0.2, 'TASHA', "Your old crew's gone, Jay. Mook's still around — Third Ward. He's been asking about you."], [3.6, 'JAY', 'Mook knows what happened that night.']] },
        { dur: 6.5, fov: 40, cam: () => [at('shop', -4, 1.7, 4)], look: () => [at('shop', 1.5, 1.5, -0.5)], lines: [[0.2, 'TASHA', "Then go ask him. But first you need money, and I got work."], [3.4, 'TASHA', "Keys to a place in Fourth Ward. And this — don't make me regret it."]] },
      ],
    }),
    onPass() { P().give('pistol', 48); HUD.blips.push({ x: poi('safehouse').x, z: poi('safehouse').z, color: '#9cf0a8', icon: 'S', label: 'Safehouse' }, { x: poi('guns').x, z: poi('guns').z, color: '#ffc21a', icon: 'G', label: 'Lock & Load' }, { x: poi('shop').x, z: poi('shop').z, color: '#ff8a3d', icon: 'B', label: 'Body Shop' }); },
  },
  { id: 'repo', title: 'Repo Man', contact: 'shop', icon: 'T', blipColor: '#ff8a3d', reward: 1500,
    intro: () => ({
      setup(ctx) { const s = poi('shop'); ctx.tasha = npc('tasha', s.x + 2, s.z - 1, -Math.PI / 2); ctx.actors.push(ctx.tasha); P().x = s.x - 1.5; P().z = s.z; P().h = Math.PI / 2; },
      showPlayer: true,
      shots: [
        { dur: 6, fov: 42, cam: () => [at('shop', 3.5, 1.7, 4.5)], look: () => [at('shop', 0, 1.6, 0)], lines: [[0.2, 'TASHA', "One of Hale's VPs parks a Vortex GT outside Crown Tower every evening like he's daring somebody."], [3.8, 'JAY', 'And you want me to take the dare.']] },
        { dur: 5.5, fov: 40, cam: () => [at('shop', -3, 1.7, 4)], look: () => [at('shop', 2, 1.6, -1)], lines: [[0.2, 'TASHA', "I want you to take the car. Bring it back pretty — scratches come out of your cut."]] },
      ],
    }),
    setup(m) { const c = poi('crown'); const sp = streetPointNear(c.x, c.z, 0, 55); const car = spawnCar(m, 'vortex', 'coupe', sp.x, sp.z, sp.h, 0xc9a24a); car.alarmOnEnter = true; car.parked = true; },
    steps: [
      goto((m) => m.cars.vortex, 14, 'Head to Crown Tower and find the gold Vortex GT.'),
      enter('vortex', 'Steal the Vortex GT.'),
      doit(() => { setWanted(2); say([['TASHA', "That alarm's loud enough to wake Matthews. Shake the cops, then bring it home."]]); }),
      lose('Lose the cops.'),
      goto(() => poi('shop'), 5, "Deliver the Vortex to Tasha's Body Shop.", { car: 'vortex', carName: 'Vortex', minHp: 0.45, noWanted: true }),
    ],
    outro: () => ({
      setup(ctx) { const s = poi('shop'); ctx.tasha = npc('tasha', s.x + 2.5, s.z - 1, -Math.PI / 2); ctx.actors.push(ctx.tasha); if (P().car) P().getOut(); P().x = s.x - 1; P().z = s.z + 1; },
      showPlayer: true,
      shots: [{ dur: 5.5, fov: 42, cam: () => [at('shop', 5, 1.8, 6)], look: () => [at('shop', 0, 1.5, 0)], lines: [[0.2, 'TASHA', "Not bad. Hale's people are gonna be real mad."], [2.8, 'JAY', "That's the idea."]] }],
    }),
  },
  { id: 'thirdward', title: 'Third Ward Business', contact: 'mook', icon: 'M', blipColor: '#e04848', reward: 2000,
    intro: () => ({
      setup(ctx) { const k = poi('mook'); ctx.mook = npc('mook', k.x + 1.5, k.z - 2, 0); ctx.actors.push(ctx.mook); ctx.mook.keep = true; STORY.m.mook = ctx.mook; P().x = k.x - 1.5; P().z = k.z + 1; P().h = Math.PI * 0.8; },
      showPlayer: true,
      shots: [
        { dur: 5, fov: 45, cam: () => [at('mook', -10, 5, 14), at('mook', -5, 2.5, 8)], look: () => [at('mook', 0, 1.5, -2)], lines: [[0.3, 'MOOK', 'Jay Cross. Look at you. Prison food did you good.']] },
        { dur: 5, fov: 40, cam: () => [at('mook', 3, 1.8, 3)], look: () => [at('mook', -1.5, 1.6, 0)], lines: [[0.2, 'JAY', 'You owe me a story, Mook.']] },
        { dur: 6.5, fov: 40, cam: () => [at('mook', -3, 1.8, 2)], look: () => [at('mook', 1.5, 1.7, -2)], lines: [[0.2, 'MOOK', "And I'll tell it. But Hale's boys are coming to shut my spot down tonight."], [3.4, 'MOOK', "Help me hold it and I'll tell you everything."]] },
        { dur: 3.5, fov: 50, cam: () => [at('mook', 0, 3, 6)], look: () => [at('mook', 0, 1, 40)], lines: [[0.3, 'MOOK', "That's them. Get ready."]] },
      ],
    }),
    setup(m) { const k = poi('mook'); spawnPickup('weapon', k.x + 3, k.z - 1, { weapon: 'smg', ammo: 120, life: Infinity }); spawnPickup('armor', k.x - 3, k.z - 1, { life: Infinity }); },
    steps: [
      doit((m) => { const k = poi('mook'); const p = { x: k.x, z: k.z + 32 }; enemies(m, 'w1', around(p, 10, 4, i => i % 2 ? 'smg' : 'pistol').map(e => [e[0], e[1], e[2], { accuracy: 0.42 }])); if (m.mook) { m.mook.handsUp = false; m.mook.cower = 999; } }),
      killAll('w1', "Defend Mook's spot from Hale's crew."),
      phone([['MOOK', 'More coming! Round the side!']]),
      doit((m) => { const k = poi('mook'); const p = { x: k.x + 30, z: k.z + 10 }; enemies(m, 'w2', around(p, 9, 5, i => i === 0 ? 'shotgun' : i % 2 ? 'smg' : 'pistol').map(e => [e[0], e[1], e[2], { accuracy: 0.45 }])); }),
      killAll('w2', 'Take out the second wave.'),
    ],
    outro: () => ({
      setup(ctx) { const k = poi('mook'); const mk = STORY.m.mook || npc('mook', k.x + 1.5, k.z - 2, 0); mk.cower = 0; mk.x = k.x + 1.5; mk.z = k.z - 2; ctx.actors.push(mk); mk.keep = false; P().x = k.x - 1.5; P().z = k.z + 1; },
      showPlayer: true,
      shots: [
        { dur: 7, fov: 40, cam: () => [at('mook', -3, 1.8, 2.5)], look: () => [at('mook', 1.5, 1.7, -2)], lines: [[0.2, 'MOOK', "Four years ago, the bank job on Tryon? Hale set it up. Needed that vault emptied before the auditors came."], [4.2, 'MOOK', 'You were supposed to get caught.']] },
        { dur: 4, fov: 40, cam: () => [at('mook', 3, 1.8, 3)], look: () => [at('mook', -1.5, 1.6, 1)], lines: [[0.2, 'JAY', 'And Doyle?']] },
        { dur: 6.5, fov: 40, cam: () => [at('mook', -3, 1.8, 2.5)], look: () => [at('mook', 1.5, 1.7, -2)], lines: [[0.2, 'MOOK', "Detective Ray Doyle. Hale's dog. He's the one who 'found' you."], [3.5, 'JAY', "Then I'm taking everything Hale has."]] },
        { dur: 5, fov: 40, cam: () => [at('mook', 3, 1.8, 3)], look: () => [at('mook', 1.5, 1.7, -2)], lines: [[0.2, 'MOOK', 'Start with his books. A courier runs his ledger out every night on 277. Call me when you\'re ready.']] },
      ],
    }),
    onPass() { STORY.unlocked.add('smg'); STORY.unlocked.add('shotgun'); toast('Shotgun & SMG unlocked at Lock & Load'); },
  },
  { id: 'paper', title: 'Paper Trail', contact: 'mook', icon: 'M', blipColor: '#e04848', reward: 3000,
    intro: () => ({ shots: [{ dur: 4.5, fov: 48, cam: () => { const h = poi('hale'); return [[h.x + 60, 40, h.z + 90], [h.x + 40, 25, h.z + 60]]; }, look: () => { const h = poi('hale'); return [[h.x, 60, h.z], [h.x, 20, h.z]]; }, lines: [[0.3, 'MOOK', 'Courier van just pulled out of Hale Tower. Gray van, heading for the Brookshire. Stop it, get the ledger.']] }] }),
    setup(m) {
      const h = poi('hale'); const sp = streetPointNear(h.x, h.z, 30, 90);
      const van = spawnCar(m, 'courier', 'van', sp.x, sp.z, sp.h, 0x8c9096); van.driver = { npc: true }; van.ai = { mode: 'flee', e: sp.e, s: sp.s, lane: 0, next: null }; van.spec = Object.assign({}, van.spec, { maxV: 30 }); van.hp = 260; van.spec.hp = 260;
      const sp2 = streetPointNear(h.x, h.z, 30, 120);
      const esc = spawnCar(m, 'escort', 'suv', sp2.x, sp2.z, sp2.h, 0x0e0e10); esc.driver = { npc: true }; esc.ai = { mode: 'chase', e: sp2.e, s: sp2.s, lane: 0, next: null }; esc.officers = 0; esc.gang = 2;
    },
    steps: [
      { start(m) { setObjective('Stop the courier van.', m.cars.courier, { color: '#ff3b3b' }); },
        update(dt, m) {
          const v = m.cars.courier; if (!v) return 'fail:The ledger was lost.';
          showArrow(v, 0xff3b3b); HUD.blips.forEach(b => { if (b.mission) { b.x = v.x; b.z = v.z; } }); STORY.target = v;
          const p = P().pos(); if (hypot(v.x - p.x, v.z - p.z) > 480) return 'fail:The courier got away.';
          // escort crew jumps out to fight when close
          const e = m.cars.escort; if (e && e.gang && !e.wreck && hypot(e.x - p.x, e.z - p.z) < 18 && e.speed < 5) { enemies(m, 'esc', [[e.x + 2, e.z, 'smg'], [e.x - 2, e.z, 'pistol']]); e.gang = 0; e.driver = null; }
          if (v.wreck || v.hp < 70) { v.driver = null; v.ai = null; if (!m.ledger) { m.ledger = spawnPickup('item', v.x + Math.cos(v.h) * 2.5, v.z - Math.sin(v.h) * 2.5, { id: 'ledger', life: Infinity }); m.ents.push({ remove() { removePickup(m.ledger); } }); } return 'done'; }
        }, end() { hideMarkers(); } },
      phone([['MOOK', "Van's dead in the water. Grab that ledger before anybody else does."]]),
      { start(m) { setObjective('Pick up the ledger.', m.ledger); this.got = false; this.h = (id) => { if (id === 'ledger') this.got = true; }; G.events.on('item', this.h); },
        update(dt, m) { if (m.ledger) showArrow(m.ledger, 0xffd23f); if (this.got) return 'done'; }, end() { hideMarkers(); G.events.off('item', this.h); } },
      lose('Lose the heat.'),
      goto(() => poi('mook'), 4, "Bring the ledger to Mook's spot.", { noWanted: true }),
    ],
    outro: () => ({
      setup(ctx) { const k = poi('mook'); ctx.actors.push(npc('mook', k.x + 1.5, k.z - 2, 0)); const t = npc('tasha', k.x + 4, k.z + 4, -2.2); ctx.actors.push(t); if (P().car) P().getOut(); P().x = k.x - 1.5; P().z = k.z + 1; },
      showPlayer: true,
      shots: [
        { dur: 6.5, fov: 40, cam: () => [at('mook', -3, 1.8, 2.5)], look: () => [at('mook', 1.5, 1.6, -2)], lines: [[0.2, 'MOOK', "This ain't just money, Jay. Hale's washing cash for out-of-town people through every tower project in Uptown."]] },
        { dur: 5.5, fov: 40, cam: () => [at('mook', 3, 1.8, 3)], look: () => [at('mook', -1.5, 1.6, 1)], lines: [[0.2, 'JAY', "And the proof's on paper?"], [2.2, 'MOOK', 'The rest is on a drive in his office. Top floors of Hale Capital Tower.']] },
        { dur: 6, fov: 40, cam: () => [at('mook', 0, 1.8, 8)], look: () => [at('mook', 2, 1.5, 2)], lines: [[0.2, 'TASHA', "You're not seriously thinking about walking into his building."], [3.3, 'JAY', 'Not walking. Driving out.']] },
      ],
    }),
    onPass() { P().give('rifle', 90); STORY.unlocked.add('rifle'); STORY.unlocked.add('grenade'); },
  },
  { id: 'tower', title: 'The Tower Job', contact: 'shop', icon: 'T', blipColor: '#ff8a3d', reward: 10000,
    intro: () => ({ shots: [
      { dur: 6, fov: 38, cam: () => { const h = poi('hale'); return [[h.x - 50, 4, h.z + 70], [h.x - 30, 60, h.z + 50]]; }, look: () => { const h = poi('hale'); return [[h.x, 40, h.z], [h.x, 190, h.z]]; }, lines: [[0.4, 'TASHA', 'Security rotates at the top of the hour. You got four minutes.'], [3.5, 'JAY', 'I only need three.']] },
    ] }),
    setup(m) { const h = poi('hale'); const sp = streetPointNear(h.x, h.z, 40, 80); spawnCar(m, 'getaway', 'coupe', sp.x, sp.z, sp.h, 0x1aa39a); },
    steps: [
      goto(() => { const h = poi('hale'); const b = W.blocks.find(bb => bb.claim && bb.claim.id === 'hale'); return b ? { x: b.cx, z: b.z1 + 1 } : h; }, 3, 'Go to the Hale Capital Tower lobby.', { onFoot: true }),
      cut(() => ({ shots: [
        { dur: 4, fov: 40, cam: () => { const h = poi('hale'); return [[h.x + 40, 20, h.z + 40], [h.x + 30, 180, h.z + 30]]; }, look: () => { const h = poi('hale'); return [[h.x, 30, h.z], [h.x, 195, h.z]]; }, lines: [[0.3, 'JAY', "Elevator's slow for a billionaire."]] },
        { dur: 4, fov: 40, cam: () => { const h = poi('hale'); return [[h.x + 30, 190, h.z + 30], [h.x + 22, 196, h.z + 22]]; }, look: () => { const h = poi('hale'); return [[h.x, 190, h.z]]; }, lines: [[0.3, 'JAY', "Got it. Drive's in my pocket."], [2.2, 'JAY', "Alarms are... yeah, that's the alarms."]], on: (t) => { grade.flash = (Math.floor(t * 4) % 2) * 0.18; grade.flashCol.set(1, 0, 0); } },
      ], end() { grade.flash = 0; } })),
      doit((m) => { setWanted(4); POL.locked = 1; const h = poi('hale'); enemies(m, 'sec', around({ x: h.x, z: h.z + 30 }, 14, 5, i => i < 2 ? 'rifle' : 'smg').map(e => [e[0], e[1], e[2], { accuracy: 0.45, look: { top: 0x1b1b1b, jacket: 0x1b1b1b, bottom: 0x1b1b1b, vest: 0x333333 } }])); say([['TASHA', "Jay, they're all over the plaza! Get to the car!"]]); }),
      enter('getaway', 'Get to the getaway car.'),
      doit(() => { POL.locked = 0; }),
      lose('Lose the cops.'),
      goto(() => poi('safehouse'), 4, 'Get to the safehouse.', { noWanted: true }),
    ],
    outro: () => ({
      setup(ctx) { const s = poi('safehouse'); ctx.actors.push(npc('tasha', s.x + 1.5, s.z + 1, -2.4)); if (P().car) P().getOut(); P().x = s.x - 1; P().z = s.z; },
      showPlayer: true,
      shots: [
        { dur: 5.5, fov: 42, cam: () => [at('safehouse', -3, 1.8, -3)], look: () => [at('safehouse', 1, 1.5, 0.5)], lines: [[0.2, 'TASHA', "It's all here. Hale. The money. Every payment to Doyle."], [3, 'JAY', 'Send it to every news desk in the Carolinas.']] },
        { dur: 6, fov: 40, cam: () => [at('safehouse', 3, 1.8, -2)], look: () => [at('safehouse', 0, 1.6, 0.5)], lines: [[0.2, 'TASHA', "Jay... it's Doyle. He wants to meet. Romare Bearden Park. Alone."], [3.6, 'JAY', 'Then he gets me. Alone.']] },
      ],
    }),
    onPass() { P().give('sniper', 20); STORY.unlocked.add('sniper'); STORY.unlocked.add('rpg'); toast('Sniper & RPG unlocked at Lock & Load'); },
  },
  { id: 'finale', title: 'Long Live the Queen', contact: 'safehouse', icon: 'T', blipColor: '#ff8a3d', reward: 25000,
    intro: () => ({
      setup(ctx) { const b = poi('bearden'); ctx.doyle = npc('doyle', b.x, b.z - 6, 0); ctx.actors.push(ctx.doyle); P().x = b.x; P().z = b.z + 2; P().h = Math.PI; },
      showPlayer: true,
      shots: [
        { dur: 5, fov: 40, cam: () => { const b = poi('bearden'); return [[b.x - 30, 12, b.z + 30], [b.x - 8, 3, b.z + 10]]; }, look: () => { const b = poi('bearden'); return [[b.x, 2, b.z - 3]]; }, lines: [[0.5, 'DOYLE', 'You should\'ve stayed upstate, Cross.']] },
        { dur: 4, fov: 38, cam: () => { const b = poi('bearden'); return [[b.x + 2.5, 1.8, b.z - 2]]; }, look: () => { const b = poi('bearden'); return [[b.x, 1.6, b.z + 2]]; }, lines: [[0.2, 'JAY', 'You should\'ve stayed honest.']] },
        { dur: 6, fov: 38, cam: () => { const b = poi('bearden'); return [[b.x - 2, 1.8, b.z - 1]]; }, look: () => { const b = poi('bearden'); return [[b.x, 1.7, b.z - 6]]; }, lines: [[0.2, 'DOYLE', "Hale's already gone. Chopper's picking him up tonight."], [3.2, 'DOYLE', "Me? I'm the cleanup."]] },
      ],
    }),
    steps: [
      doit((m) => { const b = poi('bearden'); const d = enemies(m, 'doyle', [[b.x, b.z - 6, 'rifle', { hp: 260, accuracy: 0.55, look: CAST.doyle.look }]])[0]; d.noDrop = false; enemies(m, 'park', around(b, 22, 6, i => i % 3 === 0 ? 'shotgun' : i % 2 ? 'rifle' : 'smg').map(e => [e[0], e[1], e[2], { accuracy: 0.42 }])); P().give('pistol', 60); spawnPickup('armor', b.x + 4, b.z + 4, { life: Infinity }); spawnPickup('health', b.x - 4, b.z + 4, { life: Infinity }); }),
      killAll('doyle', 'Kill Doyle.'),
      killAll('park', 'Clear out the rest of the crew.'),
      phone([['TASHA', "Jay! Hale's convoy just left the tower — they're heading for the stadium. There's a chopper waiting on the field!"]]),
      doit((m) => {
        const h = poi('hale'), st = W.pois.stadium; const sp = streetPointNear(h.x, h.z, 30, 120);
        const suv = spawnCar(m, 'haleSUV', 'suv', sp.x, sp.z, sp.h, 0x0e0e10); suv.driver = { npc: true }; suv.ai = { mode: 'goto', target: { x: st.x + 60, z: st.z - 140 }, e: sp.e, s: sp.s, lane: 0, next: null }; suv.hp = suv.spec.hp = 420;
        for (let i = 0; i < 2; i++) { const s2 = streetPointNear(h.x, h.z, 20, 140); const e = spawnCar(m, 'esc' + i, 'suv', s2.x, s2.z, s2.h, 0x111111); e.driver = { npc: true }; e.ai = { mode: 'chase', e: s2.e, s: s2.s, lane: 0, next: null }; e.gang = 2; }
      }),
      { start(m) { setObjective("Stop Hale before he reaches the stadium.", m.cars.haleSUV, { color: '#ff3b3b' }); },
        update(dt, m) {
          const v = m.cars.haleSUV, st = W.pois.stadium; showArrow(v, 0xff3b3b); HUD.blips.forEach(b => { if (b.mission) { b.x = v.x; b.z = v.z; } }); STORY.target = v;
          const p = P().pos();
          for (let i = 0; i < 2; i++) { const e = m.cars['esc' + i]; if (e && e.gang && !e.wreck && hypot(e.x - p.x, e.z - p.z) < 18 && e.speed < 5) { enemies(m, 'convoy', [[e.x + 2, e.z, 'rifle'], [e.x - 2, e.z, 'smg']]); e.gang = 0; e.driver = null; } }
          if (v.wreck || v.hp < 90 || hypot(v.x - (st.x + 60), v.z - (st.z - 140)) < 30) { v.driver = null; v.ai = null; m.haleAt = { x: v.x + Math.cos(v.h) * 3, z: v.z - Math.sin(v.h) * 3 }; return 'done'; }
        }, end() { hideMarkers(); } },
      doit((m) => { const a = m.haleAt; enemies(m, 'hale', [[a.x, a.z, 'smg', { hp: 220, accuracy: 0.5, look: CAST.hale.look }]]); m.actors.hale[0].script = null; enemies(m, 'guards', around(a, 9, 3, 'rifle')); say([['HALE', "You think this city remembers you, Cross? This city remembers money!"]]); }),
      killAll('hale', 'Take down Victor Hale.'),
    ],
    outro: () => ({
      setup(ctx) { const b = poi('bearden'); ctx.actors.push(npc('tasha', b.x + 1.8, b.z + 1, -1.2), npc('mook', b.x - 1.8, b.z + 1.2, 1.2)); if (P().car) P().getOut(); P().x = b.x; P().z = b.z + 2.2; P().h = Math.PI; G.hour = 19.2; setWanted(0); },
      showPlayer: true,
      shots: [
        { dur: 6, fov: 40, cam: () => { const b = poi('bearden'); return [[b.x, 2, b.z + 9], [b.x, 2.2, b.z + 6.5]]; }, look: () => { const b = poi('bearden'); return [[b.x, 1.6, b.z + 1.5]]; }, lines: [[0.4, 'MOOK', 'News trucks all over Hale Tower. Feds too. Doyle\'s whole precinct is lawyering up.']] },
        { dur: 5, fov: 40, cam: () => { const b = poi('bearden'); return [[b.x - 3, 1.8, b.z + 4]]; }, look: () => { const b = poi('bearden'); return [[b.x + 1.8, 1.6, b.z + 1]]; }, lines: [[0.2, 'TASHA', 'So what now, Jay?']] },
        { dur: 9, fov: 36, cam: () => { const b = poi('bearden'); const c = poi('crown'); return [[b.x, 1.7, b.z + 5], [b.x - (c.x - b.x) * 0.02, 3, b.z + 6]]; }, look: () => { const c = poi('crown'); return [[c.x, 60, c.z], [c.x, 140, c.z]]; }, lines: [[0.3, 'JAY', 'Now? Now the Queen City gets to be ours again.'], [5, '', '<span class="title">QUEEN CITY</span><br>Thanks for playing — the city is yours.']] },
      ],
    }),
    onPass() { STORY.done = true; },
  },
];

// ---------------- runtime ----------------
export function startMission(i) {
  const def = MISSIONS[i]; if (!def) return;
  const m = { def, i, step: -1, cars: {}, actors: {}, ents: [] };
  STORY.m = m; STORY.active = m; HUD.blips = HUD.blips.filter(b => !b.contact);
  banner(def.title, '', '#ffffff', 3);
  const begin = () => { if (def.setup) def.setup(m); nextStep(m); };
  if (def.intro) playCutscene(def.intro()).then(begin); else begin();
}
function nextStep(m) {
  if (m.cur && m.cur.end) m.cur.end(m);
  m.step++; m.cur = m.def.steps[m.step];
  if (!m.cur) { passMission(m); return; }
  m.cur.start && m.cur.start(m);
}
function cleanup(m) {
  if (m.cur && m.cur.end) m.cur.end(m);
  for (const e of m.ents) { if (e === P().car) { e.persist = false; e.tag = null; continue; } if (e.persist !== undefined) e.persist = false; if (e.remove && !(e.root && e.dead === false && hypot(e.x - P().x, e.z - P().z) < 30)) e.remove(); }
  setObjective('', null); hideMarkers(); POL.locked = 0; STORY.active = null; talkQ.length = 0;
  for (const p of pickups.slice()) if (p.life === Infinity) removePickup(p);
}
export function failMission(reason) {
  const m = STORY.active; if (!m) return;
  cleanup(m); banner('MISSION FAILED', reason || '', '#ff4040'); sfx('fail');
  refreshContacts();
}
function passMission(m) {
  const def = m.def;
  const after = () => {
    cleanup(m);
    P().money += def.reward; banner('MISSION PASSED', '+$' + def.reward.toLocaleString(), '#ffd23f'); sfx('pass');
    if (def.onPass) def.onPass();
    STORY.idx = m.i + 1; save(); refreshContacts();
    if (STORY.idx < MISSIONS.length) setTimeout(() => { const n = MISSIONS[STORY.idx]; toast(`New mission: ${n.title}`, 4); }, 4500);
  };
  setObjective('', null);
  if (def.outro) playCutscene(def.outro()).then(after); else after();
}
export function refreshContacts() {
  HUD.blips = HUD.blips.filter(b => !b.contact);
  if (STORY.active || STORY.idx >= MISSIONS.length) return;
  const def = MISSIONS[STORY.idx]; const p = poi(def.contact);
  HUD.blips.push({ x: p.x, z: p.z, color: def.blipColor, icon: def.icon, contact: true, main: true, label: def.title });
  STORY.target = p;
}
export function updateStory(dt) {
  updateTalk(dt);
  const m = STORY.active;
  if (m && !G.cutscene && m.cur) {
    const r = m.cur.update ? m.cur.update(dt, m) : 'done';
    if (r === 'done') nextStep(m); else if (typeof r === 'string' && r.startsWith('fail:')) failMission(r.slice(5));
  } else if (!m && !G.cutscene && STORY.idx < MISSIONS.length && P() && !P().dead) {
    const def = MISSIONS[STORY.idx]; const p = poi(def.contact), pp = P().pos();
    const d = hypot(pp.x - p.x, pp.z - p.z);
    if (d < 40) showCorona(p.x, p.z, 2.2, 0xffd23f); else if (corona.visible && !STORY.active) corona.visible = false;
    if (d < 2.6 && !P().car) { corona.visible = false; startMission(STORY.idx); }
    else if (d < 7 && P().car) prompt('', 'Get out to start ' + def.title);
  }
  updateRoute(dt, STORY.target);
}
// ---------------- save/load ----------------
export function save() {
  const p = P(); if (!p) return;
  const data = { v: 2, idx: STORY.idx, money: p.money, weapons: p.weapons, unlocked: [...STORY.unlocked], hour: G.hour, armor: p.armor };
  try { localStorage.setItem('qc_save', JSON.stringify(data)); } catch (e) { }
}
export function load() {
  try { const d = JSON.parse(localStorage.getItem('qc_save') || 'null'); return d && d.v === 2 ? d : null; } catch (e) { return null; }
}
export function applySave(d) {
  const p = P(); STORY.idx = d.idx; p.money = d.money; p.weapons = d.weapons; p.armor = d.armor || 0; STORY.unlocked = new Set(d.unlocked); G.hour = d.hour ?? 18.1;
  const best = ['rifle', 'smg', 'pistol', 'fists'].find(w => p.weapons[w]); p.select(best || 'fists');
  if (d.idx >= 1) HUD.blips.push({ x: poi('safehouse').x, z: poi('safehouse').z, color: '#9cf0a8', icon: 'S', label: 'Safehouse' }, { x: poi('guns').x, z: poi('guns').z, color: '#ffc21a', icon: 'G', label: 'Lock & Load' }, { x: poi('shop').x, z: poi('shop').z, color: '#ff8a3d', icon: 'B', label: 'Body Shop' });
}
