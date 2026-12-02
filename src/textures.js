import { THREE, rand, pick } from './core.js';

function cv(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, rep = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8; return t;
}
function noise(g, w, h, amt, base, n = 9000, size = 2) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = Math.random() * amt - amt / 2;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(Math.random() * w, Math.random() * h, size * Math.random() + 0.5, size * Math.random() + 0.5);
  }
}
export function makeTextures() {
  const T = {};
  // asphalt: noise + patches + cracks, plus a roughness map (darker = wetter/smoother)
  {
    const [c, g] = cv(512); noise(g, 512, 512, 0.16, '#3a3b40', 26000, 2);
    for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(${rand(30, 45)},${rand(30, 45)},${rand(34, 50)},${rand(0.05, 0.12)})`; g.beginPath(); g.ellipse(rand(0, 512), rand(0, 512), rand(30, 90), rand(20, 60), rand(0, 3), 0, 7); g.fill(); }
    for (let i = 0; i < 2600; i++) { const v = rand(70, 130); g.fillStyle = `rgba(${v},${v},${v},0.25)`; g.fillRect(rand(0, 512), rand(0, 512), 1.5, 1.5); }
    g.strokeStyle = 'rgba(15,15,18,0.55)'; g.lineWidth = 1.2;
    for (let i = 0; i < 10; i++) { g.beginPath(); let x = rand(0, 512), y = rand(0, 512); g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += rand(-18, 18); y += rand(-18, 18); g.lineTo(x, y); } g.stroke(); }
    T.asphalt = tex(c);
    const [r, rg] = cv(256); noise(rg, 256, 256, 0.35, '#c8c8c8', 4000, 6);
    for (let i = 0; i < 5; i++) { rg.fillStyle = 'rgba(90,90,90,0.35)'; rg.beginPath(); rg.ellipse(rand(0, 256), rand(0, 256), rand(10, 30), rand(6, 18), 0, 0, 7); rg.fill(); }
    T.asphaltRough = tex(r, true, false);
  }
  { // concrete sidewalk (6m tile)
    const [c, g] = cv(512); noise(g, 512, 512, 0.1, '#a9a49b', 15000, 2);
    g.strokeStyle = 'rgba(60,55,50,0.45)'; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 512); g.stroke(); g.beginPath(); g.moveTo(0, i * 128); g.lineTo(512, i * 128); g.stroke(); }
    T.sidewalk = tex(c);
  }
  { // freeway concrete
    const [c, g] = cv(512); noise(g, 512, 512, 0.12, '#8d8a84', 18000, 2);
    g.fillStyle = 'rgba(40,40,40,0.35)'; for (let i = 0; i < 4; i++) g.fillRect(0, i * 128, 512, 2);
    g.fillStyle = 'rgba(30,30,30,0.25)'; g.fillRect(150, 0, 30, 512); g.fillRect(330, 0, 30, 512);
    T.concrete = tex(c);
  }
  { // grass
    const [c, g] = cv(512); noise(g, 512, 512, 0.22, '#4f7a37', 30000, 3);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${rand(60, 110)},${rand(90, 130)},${rand(30, 60)},0.25)`; g.beginPath(); g.arc(rand(0, 512), rand(0, 512), rand(10, 50), 0, 7); g.fill(); }
    T.grass = tex(c);
  }
  { // gravel roof
    const [c, g] = cv(256); noise(g, 256, 256, 0.25, '#77736e', 9000, 2); T.roof = tex(c);
  }
  { // ballast for rail
    const [c, g] = cv(256); noise(g, 256, 256, 0.4, '#6d665e', 12000, 3); T.ballast = tex(c);
  }
  // ---- facades: each texture = 4 cells x 4 floors. returns [map, emissive]
  function facade(style) {
    const S = 512, cw = S / 4, fh = S / 4;
    const [a, g] = cv(S), [e, ge] = cv(S);
    ge.fillStyle = '#000'; ge.fillRect(0, 0, S, S);
    const lit = () => Math.random() < 0.33;
    const warm = () => pick(['#ffd79a', '#ffe7bd', '#fff1d8', '#cfe8ff', '#ffc98a']);
    if (style === 'glass') {
      noise(g, S, S, 0.05, '#ffffff', 1, 1);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
        const v = rand(150, 205); g.fillStyle = `rgb(${v * 0.82},${v * 0.9},${v})`; g.fillRect(k * cw + 2, r * fh + 2, cw - 4, fh - 6);
        const gr = g.createLinearGradient(k * cw, r * fh, k * cw + cw, r * fh + fh); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(k * cw + 2, r * fh + 2, cw - 4, fh - 6);
        if (lit()) { ge.fillStyle = warm(); ge.globalAlpha = rand(0.5, 1); ge.fillRect(k * cw + 2, r * fh + 2, cw - 4, fh - 6); ge.globalAlpha = 1; }
      }
      g.fillStyle = '#2a2f36'; for (let r = 0; r < 4; r++) g.fillRect(0, r * fh + fh - 5, S, 5);
      for (let k = 0; k < 4; k++) g.fillRect(k * cw, 0, 3, S);
    } else if (style === 'office') {
      noise(g, S, S, 0.08, '#d9d3c8', 8000, 2);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
        g.fillStyle = '#28323d'; g.fillRect(k * cw + 10, r * fh + 22, cw - 20, fh - 40);
        g.fillStyle = 'rgba(160,190,220,0.35)'; g.fillRect(k * cw + 10, r * fh + 22, cw - 20, (fh - 40) * 0.4);
        if (lit()) { ge.fillStyle = warm(); ge.fillRect(k * cw + 10, r * fh + 22, cw - 20, fh - 40); }
      }
    } else if (style === 'brick') {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
      for (let y = 0; y < S; y += 8) for (let x = (y / 8) % 2 ? -8 : 0; x < S; x += 18) { const v = rand(0.82, 1); g.fillStyle = `rgb(${255 * v},${255 * v * 0.98},${255 * v * 0.96})`; g.fillRect(x + 1, y + 1, 16, 6); }
      g.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < S; y += 8) g.fillRect(0, y, S, 1);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
        g.fillStyle = '#f2efe8'; g.fillRect(k * cw + 26, r * fh + 18, cw - 52, fh - 30);
        g.fillStyle = '#1d2530'; g.fillRect(k * cw + 31, r * fh + 23, cw - 62, fh - 40);
        g.fillStyle = '#f2efe8'; g.fillRect(k * cw + cw / 2 - 2, r * fh + 23, 4, fh - 40);
        if (lit()) { ge.fillStyle = warm(); ge.fillRect(k * cw + 31, r * fh + 23, cw - 62, fh - 40); }
      }
    } else { // apartment / stucco with balconies
      noise(g, S, S, 0.06, '#ffffff', 5000, 2);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
        g.fillStyle = '#26303a'; g.fillRect(k * cw + 14, r * fh + 14, cw - 28, fh - 34);
        g.fillStyle = 'rgba(190,210,230,0.3)'; g.fillRect(k * cw + 14, r * fh + 14, (cw - 28) * 0.5, fh - 34);
        g.fillStyle = 'rgba(60,60,60,0.85)'; g.fillRect(k * cw + 6, r * fh + fh - 22, cw - 12, 4);
        g.fillStyle = 'rgba(40,40,40,0.5)'; for (let i = 0; i < 9; i++) g.fillRect(k * cw + 8 + i * (cw - 16) / 8, r * fh + fh - 34, 2, 12);
        if (lit()) { ge.fillStyle = warm(); ge.fillRect(k * cw + 14, r * fh + 14, cw - 28, fh - 34); }
      }
    }
    const m = tex(a), em = tex(e); m.generateMipmaps = true; return [m, em];
  }
  T.facades = {};
  for (const s of ['glass', 'office', 'brick', 'apartment']) T.facades[s] = facade(s);
  // glow sprite (lamps, sirens, coronas)
  { const [c, g] = cv(64); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); T.glow = tex(c, false); }
  { // smoke puff
    const [c, g] = cv(64); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); T.puff = tex(c, false);
  }
  { // field (stadium) with yard lines
    const [c, g] = cv(512, 256); g.fillStyle = '#3f8a3a'; g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? '#448f3e' : '#3a8236'; g.fillRect(i * 512 / 12, 0, 512 / 12, 256); }
    g.fillStyle = '#ffffff'; for (let i = 1; i < 12; i++) g.fillRect(i * 512 / 12 - 1, 10, 2, 236);
    g.fillStyle = '#123a7a'; g.fillRect(0, 0, 512 / 12, 256); g.fillRect(512 - 512 / 12, 0, 512 / 12, 256);
    T.field = tex(c, false);
  }
  return T;
}
