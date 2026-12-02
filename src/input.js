import { G, IS_TOUCH, $, clamp } from './core.js';

export const I = { kb: false, kbAim: false, mx: 0, my: 0, lookX: 0, lookY: 0, fire: false, aim: false, jump: false, sprint: false, hb: false, pressed: new Set(), keys: {}, locked: false, touch: IS_TOUCH, aimToggle: false };
// pressed-once actions consumed by the game each frame
export const press = (a) => I.pressed.add(a);
export const took = (a) => { if (I.pressed.has(a)) { I.pressed.delete(a); return true; } return false; };
export function endFrame() { I.lookX = 0; I.lookY = 0; I.pressed.clear(); }

const KEYMAP = { KeyF: 'enter', KeyR: 'reload', KeyQ: 'prevWeapon', KeyE: 'nextWeapon', KeyH: 'horn', KeyB: 'radio', KeyM: 'map', Escape: 'pause', KeyP: 'pause', Enter: 'skip', KeyC: 'camera', KeyG: 'grenade', Tab: 'wheel', KeyT: 'sandbox', KeyL: 'lockNext' };
// iPad hardware keyboard (no mouse needed): J fire, K aim / lock-on, arrows camera
export function setKeyboardMode(on) { if (I.kb === on) return; I.kb = on; document.body.classList.toggle('kb', on); if (on) { I.touchActive = false; G.events && G.events.emit('kbmode'); } }
export function initInput(canvas) {
  addEventListener('keydown', e => {
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.metaKey || e.ctrlKey) return; // leave Safari shortcuts alone
    I.keys[e.code] = true; setKeyboardMode(true); if (e.repeat) return;
    if (KEYMAP[e.code]) press(KEYMAP[e.code]);
    if (e.code === 'Space') press('jump');
    if (/^Digit[1-8]$/.test(e.code)) press('slot' + (+e.code.slice(5) - 1));
  });
  addEventListener('keyup', e => { I.keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in I.keys) I.keys[k] = false; I.fire = I.aim = false; });
  canvas.addEventListener('mousedown', e => {
    if (IS_TOUCH && e.pointerType === 'touch') return;
    if (!G.started || G.paused) return;
    if (!I.locked && !G.cutscene) { try { canvas.requestPointerLock(); } catch (_) { } }
    if (e.button === 0) { I.fire = true; press('click'); } if (e.button === 2) I.aim = true;
  });
  addEventListener('mouseup', e => { if (e.button === 0) I.fire = false; if (e.button === 2) I.aim = false; });
  addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('mousemove', e => { if (I.locked) { I.lookX += e.movementX; I.lookY += e.movementY; } });
  addEventListener('wheel', e => { if (G.started && !G.paused) press(e.deltaY > 0 ? 'nextWeapon' : 'prevWeapon'); }, { passive: true });
  document.addEventListener('pointerlockchange', () => {
    const was = I.locked; I.locked = document.pointerLockElement === canvas;
    if (was && !I.locked && G.started && !G.paused && !G.cutscene && !IS_TOUCH) press('pause');
  });
  if (IS_TOUCH) initTouch();
}
export function readKeys() {
  if (IS_TOUCH && I.touchActive) return;
  const k = I.keys;
  I.mx = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
  I.my = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
  // arrows steer the camera; J fires, K aims/locks on (works with no mouse/trackpad)
  const cs = G.dt ? G.dt * 60 : 1;
  I.lookX += ((k.ArrowRight ? 1 : 0) - (k.ArrowLeft ? 1 : 0)) * 14 * cs;
  I.lookY += ((k.ArrowDown ? 1 : 0) - (k.ArrowUp ? 1 : 0)) * 9 * cs;
  I.kbFire = !!k.KeyJ; I.kbAim = !!k.KeyK;
  I.sprint = !!(k.ShiftLeft || k.ShiftRight); I.hb = !!k.Space;
}

// ---------------- touch (iPad) ----------------
function initTouch() {
  document.body.classList.add('touch');
  const ui = $('touch'); ui.style.display = 'block';
  const stick = $('stick'), knob = $('knob');
  let stickId = null, sx = 0, sy = 0, lookId = null, lx = 0, ly = 0;
  const R = 70;
  const onDown = (e) => {
    if (!G.started || G.paused) return;
    const t = e.target;
    if (t.dataset && t.dataset.btn) return; // buttons handle themselves
    I.touchActive = true; setKeyboardMode(false);
    if (G.cutscene) { press('skip'); return; }
    if (e.clientX < innerWidth * 0.42 && stickId === null) {
      stickId = e.pointerId; sx = e.clientX; sy = e.clientY;
      stick.style.display = 'block'; stick.style.left = sx + 'px'; stick.style.top = sy + 'px'; knob.style.transform = 'translate(-50%,-50%)';
    } else if (lookId === null) { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; }
    e.preventDefault();
  };
  const onMove = (e) => {
    if (e.pointerId === stickId) {
      let dx = e.clientX - sx, dy = e.clientY - sy; const d = Math.hypot(dx, dy);
      if (d > R) { dx = dx / d * R; dy = dy / d * R; }
      I.mx = dx / R; I.my = -dy / R; I.sprint = d > R * 0.95;
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    } else if (e.pointerId === lookId) {
      I.lookX += (e.clientX - lx) * 2.2; I.lookY += (e.clientY - ly) * 2.0; lx = e.clientX; ly = e.clientY;
    }
  };
  const onUp = (e) => {
    if (e.pointerId === stickId) { stickId = null; I.mx = 0; I.my = 0; I.sprint = false; stick.style.display = 'none'; }
    if (e.pointerId === lookId) lookId = null;
  };
  const layer = $('touchlayer');
  layer.addEventListener('pointerdown', onDown, { passive: false });
  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp);
  // buttons
  for (const b of ui.querySelectorAll('[data-btn]')) {
    const name = b.dataset.btn;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); I.touchActive = true; b.classList.add('on');
      if (G.cutscene) { press('skip'); return; }
      if (name === 'fire') I.fire = true;
      else if (name === 'aim') { I.aimToggle = !I.aimToggle; b.classList.toggle('lock', I.aimToggle); }
      else if (name === 'jump') { press('jump'); I.hb = true; }
      else if (name === 'brake') I.brake = true;
      else press(name);
    }, { passive: false });
    const up = () => { b.classList.remove('on'); if (name === 'fire') I.fire = false; if (name === 'jump') I.hb = false; if (name === 'brake') I.brake = false; };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
  }
  // prevent iOS gestures (pinch zoom, double-tap zoom, pull-to-refresh)
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('touchmove', e => { if (e.target.closest && !e.target.closest('.scroll')) e.preventDefault(); }, { passive: false });
  let lastT = 0; document.addEventListener('touchend', e => { const n = Date.now(); if (n - lastT < 300 && !(e.target.closest && e.target.closest('button,.scroll'))) e.preventDefault(); lastT = n; }, { passive: false });
}
export function setTouchMode(inCar) {
  if (!IS_TOUCH) return;
  document.body.classList.toggle('incar', !!inCar);
}
