// All audio is synthesised at runtime (WebAudio) — no samples, all original patterns.
let AC = null, master, sfxBus, musicBus, noise, eng = null, siren = null;
export const AU = { radio: 0, stations: ['OFF', 'QC 107.5 — Southern Trap', 'Carolina Waves FM'] };
export function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = 0.85; master.connect(AC.destination);
    const comp = AC.createDynamicsCompressor(); comp.connect(master);
    sfxBus = AC.createGain(); sfxBus.connect(comp); musicBus = AC.createGain(); musicBus.gain.value = 0.55; musicBus.connect(comp);
    noise = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // engine: two detuned saws through lowpass
    const g = AC.createGain(); g.gain.value = 0; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 3;
    const o1 = AC.createOscillator(), o2 = AC.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; o2.detune.value = 700;
    const g2 = AC.createGain(); g2.gain.value = 0.35; o1.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(sfxBus); o1.start(); o2.start();
    eng = { g, f, o1, o2 };
    const sg = AC.createGain(); sg.gain.value = 0; const so = AC.createOscillator(); so.type = 'triangle'; const sf = AC.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1100; so.connect(sf); sf.connect(sg); sg.connect(sfxBus); so.start();
    siren = { g: sg, o: so };
    // iOS: unlock with a silent buffer
    const b = AC.createBufferSource(); b.buffer = AC.createBuffer(1, 1, 22050); b.connect(master); b.start(0);
  } catch (e) { AC = null; }
}
const now = () => AC.currentTime;
function nz(dur, filt, freq, vol, q = 1, when = 0, pan = 0) {
  if (!AC) return; const t = now() + when;
  const s = AC.createBufferSource(); s.buffer = noise; const f = AC.createBiquadFilter(); f.type = filt; f.frequency.value = freq; f.Q.value = q;
  const g = AC.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(f); f.connect(g);
  if (pan && AC.createStereoPanner) { const p = AC.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(sfxBus); } else g.connect(sfxBus);
  s.start(t, Math.random(), dur + 0.05);
}
function tone(freq, type, dur, vol, glideTo, when = 0, bus) {
  if (!AC) return; const t = now() + when; const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g); g.connect(bus || sfxBus); o.start(t); o.stop(t + dur + 0.05);
}
export function sfx(kind, vol = 1, pan = 0) {
  if (!AC) return;
  switch (kind) {
    case 'pistol': nz(0.16, 'highpass', 800, 0.5 * vol, 1, 0, pan); tone(150, 'square', 0.08, 0.2 * vol, 60); break;
    case 'smg': nz(0.09, 'highpass', 1200, 0.38 * vol, 1, 0, pan); tone(120, 'square', 0.05, 0.12 * vol, 60); break;
    case 'rifle': nz(0.14, 'bandpass', 1500, 0.55 * vol, 0.7, 0, pan); tone(110, 'sawtooth', 0.09, 0.2 * vol, 50); break;
    case 'shotgun': nz(0.35, 'lowpass', 2200, 0.8 * vol, 0.7, 0, pan); tone(90, 'sawtooth', 0.2, 0.3 * vol, 40); nz(0.12, 'bandpass', 900, 0.2 * vol, 2, 0.35); break;
    case 'sniper': nz(0.5, 'lowpass', 3000, 0.9 * vol, 0.6, 0, pan); tone(80, 'sawtooth', 0.3, 0.35 * vol, 30); break;
    case 'rpg': nz(0.6, 'bandpass', 600, 0.6 * vol, 0.8, 0, pan); break;
    case 'punch': nz(0.08, 'lowpass', 600, 0.6 * vol); break;
    case 'boom': nz(1.6, 'lowpass', 700, 1.2 * vol, 0.7, 0, pan); tone(70, 'sine', 1.0, 0.8 * vol, 25); break;
    case 'crash': nz(0.3, 'bandpass', 500, 0.6 * vol, 0.8); nz(0.5, 'highpass', 3000, 0.15 * vol, 1, 0.05); break;
    case 'reload': tone(900, 'square', 0.03, 0.08); tone(600, 'square', 0.03, 0.08, null, 0.12); break;
    case 'empty': tone(1500, 'square', 0.02, 0.06); break;
    case 'cash': tone(1046, 'triangle', 0.12, 0.15); tone(1568, 'triangle', 0.2, 0.15, null, 0.07); break;
    case 'pass': [523, 659, 784, 1046].forEach((f, i) => tone(f, 'triangle', 0.5, 0.18, null, i * 0.12, musicBus)); break;
    case 'fail': [392, 330, 262].forEach((f, i) => tone(f, 'sawtooth', 0.5, 0.12, null, i * 0.18)); break;
    case 'wasted': tone(220, 'sawtooth', 2, 0.2, 55); nz(2, 'lowpass', 300, 0.3); break;
    case 'door': nz(0.12, 'lowpass', 400, 0.5); tone(90, 'sine', 0.1, 0.3); break;
    case 'horn': tone(392, 'square', 0.35, 0.12); tone(330, 'square', 0.35, 0.12); break;
    case 'step': nz(0.05, 'lowpass', 300 + Math.random() * 200, 0.08 * vol); break;
    case 'blip': tone(1200, 'sine', 0.08, 0.1); break;
  }
}
export function setEngine(on, rpm, load) {
  if (!AC || !eng) return; const t = now();
  eng.g.gain.setTargetAtTime(on ? 0.05 + 0.06 * load : 0, t, 0.08);
  eng.o1.frequency.setTargetAtTime(32 + rpm * 95, t, 0.05); eng.o2.frequency.setTargetAtTime(32 + rpm * 95, t, 0.05);
  eng.f.frequency.setTargetAtTime(300 + rpm * 1400, t, 0.05);
}
export function setSiren(vol, t) {
  if (!AC || !siren) return;
  siren.g.gain.setTargetAtTime(vol * 0.05, now(), 0.1);
  siren.o.frequency.setTargetAtTime(Math.sin(t * 5) > 0 ? 960 : 720, now(), 0.03);
}
// ---------------- radio: two original procedural stations ----------------
let step = 0, timer = null;
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const TRAP = { bpm: 140, bass: [36, 0, 0, 36, 0, 0, 39, 0, 36, 0, 0, 34, 0, 0, 31, 0], keys: [[60, 63, 67], [58, 62, 65], [56, 60, 63], [55, 58, 62]], hat: '1111101111111011', kick: '1000000010100000', snare: '0000100000001000' };
const WAVE = { bpm: 110, bass: [40, 40, 52, 40, 38, 38, 50, 38, 36, 36, 48, 36, 38, 38, 50, 43], arp: [64, 67, 71, 74, 62, 66, 69, 74, 60, 64, 67, 72, 62, 66, 69, 71], kick: '1000100010001000', snare: '0000100000001000', hat: '0010001000100010' };
function tick() {
  if (!AC || AU.radio === 0) return;
  const s = step % 16, bar = Math.floor(step / 16) % 4;
  if (AU.radio === 1) {
    const P = TRAP;
    if (P.kick[s] === '1') { tone(55, 'sine', 0.6, 0.55, 35, 0, musicBus); }
    if (P.bass[s]) tone(mtof(P.bass[s] + (bar === 3 ? -2 : 0)), 'sine', 0.55, 0.32, null, 0, musicBus);
    if (P.snare[s] === '1') { nzM(0.18, 'bandpass', 1800, 0.35); tone(220, 'triangle', 0.1, 0.12, 120, 0, musicBus); }
    if (P.hat[s] === '1') nzM(0.03, 'highpass', 8000, 0.09 * (s % 2 ? 0.6 : 1));
    if (s === 14 && bar % 2) { nzM(0.03, 'highpass', 8000, 0.08, 0.035); nzM(0.03, 'highpass', 8000, 0.08, 0.07); }
    if (s === 0 || s === 8) for (const n of P.keys[bar]) tone(mtof(n + 12), 'triangle', 0.9, 0.035, null, 0, musicBus);
  } else {
    const P = WAVE;
    if (P.kick[s] === '1') tone(60, 'sine', 0.3, 0.45, 40, 0, musicBus);
    if (P.snare[s] === '1') nzM(0.2, 'bandpass', 1500, 0.25);
    if (P.hat[s] === '1') nzM(0.04, 'highpass', 7000, 0.08);
    tone(mtof(P.bass[s]), 'sawtooth', 0.2, 0.09, null, 0, musicBus);
    if (s % 2 === 0) tone(mtof(P.arp[(s + bar * 4) % 16]), 'square', 0.18, 0.03, null, 0, musicBus);
    if (s === 0) tone(mtof(P.arp[bar * 4] + 12), 'sawtooth', 1.4, 0.025, null, 0, musicBus);
  }
  step++;
}
function nzM(dur, filt, freq, vol, when = 0) {
  const t = now() + when; const s = AC.createBufferSource(); s.buffer = noise; const f = AC.createBiquadFilter(); f.type = filt; f.frequency.value = freq;
  const g = AC.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(f); f.connect(g); g.connect(musicBus); s.start(t, Math.random(), dur + 0.05);
}
export function setRadio(i) {
  AU.radio = i; if (timer) clearInterval(timer); timer = null; step = 0;
  if (i > 0) { const bpm = i === 1 ? TRAP.bpm : WAVE.bpm; timer = setInterval(tick, 60000 / bpm / 4); }
  return AU.stations[i];
}
export function cycleRadio() { return setRadio((AU.radio + 1) % AU.stations.length); }
