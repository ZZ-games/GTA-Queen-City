import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export { THREE };
// --- Safari compatibility ---
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) { r = Math.min(typeof r === 'number' ? r : (r && r[0]) || 0, w / 2, h / 2); this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath(); return this; };
}
// show any runtime error on screen instead of silently freezing (helps on iPad where there's no console)
let _errShown = 0;
function showErr(msg) { if (_errShown++ > 2) return; const d = document.getElementById('err'); if (d) { d.style.display = 'block'; d.textContent += (d.textContent ? '\n' : '') + msg; } }
addEventListener('error', e => showErr('Error: ' + (e.message || e.error) + (e.lineno ? ' @' + e.lineno + ':' + e.colno : '')));
addEventListener('unhandledrejection', e => showErr('Error: ' + (e.reason && e.reason.message || e.reason)));
export const rand = (a, b) => a + Math.random() * (b - a);
export const rint = (a, b) => Math.floor(rand(a, b + 1));
export const pick = a => a[Math.floor(Math.random() * a.length)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
export const hypot = Math.hypot;
export const $ = id => document.getElementById(id);

// iPadOS reports itself as a Mac; detect touch the robust way.
export const IS_TOUCH = (navigator.maxTouchPoints > 1) || ('ontouchstart' in window && matchMedia('(pointer:coarse)').matches);

export const QUALITY = {
  low:    { ratio: 0.85, shadow: 1024, shadowDist: 60, bloom: false, grade: false, trees: 0.5, traffic: 18, peds: 26, fogFar: 900 },
  medium: { ratio: 1.0,  shadow: 1536, shadowDist: 80, bloom: true,  grade: true,  trees: 0.8, traffic: 24, peds: 36, fogFar: 1300 },
  high:   { ratio: 1.5,  shadow: 2048, shadowDist: 110, bloom: true, grade: true,  trees: 1.0, traffic: 32, peds: 48, fogFar: 1700 },
};

export const G = {
  time: 0, dt: 0, paused: true, started: false, cutscene: null,
  hour: 18.2,           // golden hour start
  daySpeed: 24 / (24 * 60), // 1 game day = 24 real minutes
  qualityName: 'medium',
};
G.Q = QUALITY[G.qualityName];

const canvas = $('c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: !IS_TOUCH, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(60, 1, 0.25, 4000);
scene.add(camera);
G.renderer = renderer; G.scene = scene; G.camera = camera;

// ---------- sky + lighting ----------
export const sky = new Sky();
sky.scale.setScalar(3500);
scene.add(sky);
const su = sky.material.uniforms;
su.turbidity.value = 6; su.rayleigh.value = 2.2; su.mieCoefficient.value = 0.006; su.mieDirectionalG.value = 0.86;

export const sun = new THREE.DirectionalLight(0xffd2a1, 3.0);
sun.castShadow = true;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
export const hemi = new THREE.HemisphereLight(0xbcd3ff, 0x6a5040, 0.7);
scene.add(hemi);
scene.fog = new THREE.Fog(0xe7b48f, 120, 1300);
export const sunDir = new THREE.Vector3();

// environment map for reflections (glass towers, car paint) from the sky
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky(); envSky.scale.setScalar(1000); envScene.add(envSky);
// remove the (extremely bright) sun disc from the reflection probe so glossy paint/glass don't blow out
envSky.material = envSky.material.clone(); envSky.material.fragmentShader = envSky.material.fragmentShader.replace('19000.0', '0.0'); envSky.material.needsUpdate = true;
let envRT = null, lastEnvHour = -99, envScaled = false;
// The procedural sky is very bright in linear space; tame image-based lighting on every lit material.
export const ENV_K = 0.7;
export function scaleEnv(root = scene) { root.traverse(o => { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) if (m && m.isMeshStandardMaterial && !m.userData.envScaled) { m.envMapIntensity = (m.envMapIntensity ?? 1) * ENV_K; m.userData.envScaled = true; } }); }
function updateEnv() {
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG', 'sunPosition'])
    envSky.material.uniforms[k].value = (su[k].value.clone ? su[k].value.clone() : su[k].value);
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.02);
  scene.environment = envRT.texture;
  if (!envScaled) { envScaled = true; scaleEnv(); }
}

const C = (h) => new THREE.Color(h);
const SUNCOL = [[5, C(0x33264d)], [6.5, C(0xff8a4a)], [8, C(0xffd9b0)], [12, C(0xfff5e6)], [16.5, C(0xffe3c2)], [18.2, C(0xff9e5c)], [19.4, C(0xff5e3a)], [20.3, C(0x33264d)]];
const FOGCOL = [[4, C(0x10162a)], [6.3, C(0x9a7c8c)], [8, C(0xc9d6e6)], [12, C(0xc8d9ec)], [16.5, C(0xd6d3cc)], [18.3, C(0xd9bfa4)], [19.5, C(0xa66e7c)], [20.5, C(0x1c1a33)], [24, C(0x10162a)]];
function ramp(tab, h) {
  if (h <= tab[0][0]) return tab[0][1].clone();
  for (let i = 0; i < tab.length - 1; i++) if (h <= tab[i + 1][0]) return tab[i][1].clone().lerp(tab[i + 1][1], (h - tab[i][0]) / (tab[i + 1][0] - tab[i][0]));
  return tab[tab.length - 1][1].clone();
}
export const nightMix = { v: 0 };
export function updateSky(focus) {
  const h = G.hour % 24;
  // sun path: rises ~6:30, sets ~19:45 (Charlotte summer-ish), azimuth sweeps east->west
  const t = (h - 6.5) / 13.25;
  const elev = Math.sin(Math.PI * t) * 62 - 3;     // degrees
  const az = THREE.MathUtils.lerp(-110, 110, t);
  const phi = THREE.MathUtils.degToRad(90 - elev), theta = THREE.MathUtils.degToRad(az + 180);
  sunDir.setFromSphericalCoords(1, phi, theta);
  su.sunPosition.value.copy(sunDir);
  const day = THREE.MathUtils.smoothstep(elev, -6, 8);
  nightMix.v = 1 - day;
  sun.color.copy(ramp(SUNCOL, h)); G.sunColor = sun.color;
  sun.intensity = 3.2 * THREE.MathUtils.smoothstep(elev, -2, 10);
  hemi.intensity = 0.3 + 0.9 * day;
  hemi.color.set(0xbcd3ff).lerp(C(0x3a4a80), 1 - day);
  const fc = ramp(FOGCOL, h);
  scene.fog.color.copy(fc);
  renderer.toneMappingExposure = 0.45 + 0.4 * day;
  const d = G.Q.shadowDist;
  sun.position.set(focus.x + sunDir.x * 300, Math.max(30, sunDir.y * 300), focus.z + sunDir.z * 300);
  sun.target.position.set(focus.x, 0, focus.z);
  const sc = sun.shadow.camera;
  if (sc.right !== d) { sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d; sc.near = 10; sc.far = 800; sc.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
  if (Math.abs(h - lastEnvHour) > 0.35 || envRT === null) { lastEnvHour = h; updateEnv(); }
}

// ---------- post processing ----------
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, exposure: { value: 1 }, vignette: { value: 0.32 }, sat: { value: 1.12 }, warm: { value: 0.04 }, letterbox: { value: 0 }, flash: { value: 0 }, flashCol: { value: new THREE.Color(1, 0, 0) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float exposure,vignette,sat,warm,letterbox,flash; uniform vec3 flashCol; varying vec2 vUv;
  vec3 aces(vec3 x){ x*=0.6; const float a=2.51,b=0.03,c=2.43,d=0.59,e=0.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.0,1.0); }
  vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c,vec3(1.0/2.4))-0.055, step(vec3(0.0031308),c)); }
  void main(){
    vec3 c = texture2D(tDiffuse,vUv).rgb*exposure;
    c = aces(c);
    float l = dot(c,vec3(0.2126,0.7152,0.0722));
    c = mix(vec3(l), c, sat);
    // teal shadows / warm highlights split-tone
    c += vec3(warm, warm*0.35, -warm) * smoothstep(0.35,1.0,l) + vec3(-0.012,0.004,0.02)*(1.0-smoothstep(0.0,0.4,l));
    c = toSRGB(clamp(c,0.0,1.0));
    vec2 q = vUv-0.5; c *= 1.0 - vignette*dot(q,q)*1.6;
    c = mix(c, flashCol, flash);
    float lb = step(abs(vUv.y-0.5), 0.5-letterbox);
    gl_FragColor = vec4(c*lb,1.0);
  }`,
};
export const post = { composer: null, bloom: null, grade: null };
export function setupPost() {
  const Q = G.Q;
  if (post.composer) { post.composer.dispose(); post.composer = null; }
  const ext = renderer.extensions; const hf = renderer.capabilities.isWebGL2 && (ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float'));
  if (!Q.grade || !hf) { renderer.toneMapping = THREE.ACESFilmicToneMapping; resize(); return; }
  renderer.toneMapping = THREE.NoToneMapping;
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: IS_TOUCH ? 0 : 4 });
  const comp = new EffectComposer(renderer, rt);
  comp.addPass(new RenderPass(scene, camera));
  if (Q.bloom) { post.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.5, 2.2); comp.addPass(post.bloom); } else post.bloom = null;
  post.grade = new ShaderPass(GradeShader); comp.addPass(post.grade);
  post.composer = comp;
  resize();
}
export function setQuality(name) {
  G.qualityName = name; G.Q = QUALITY[name];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, G.Q.ratio * (IS_TOUCH ? 1 : 1.3)));
  sun.shadow.mapSize.set(G.Q.shadow, G.Q.shadow);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  scene.fog.far = G.Q.fogFar;
  setupPost();
  try { localStorage.setItem('qc_quality', name); } catch (e) { }
}
// viewport size that follows Safari's collapsing toolbars, rotation and split view
export function viewSize() { const vv = window.visualViewport; return [Math.round(vv ? vv.width : innerWidth), Math.round(vv ? vv.height : innerHeight)]; }
let _lastW = 0, _lastH = 0;
export function checkResize() { const [w, h] = viewSize(); if (w !== _lastW || h !== _lastH) resize(); }
export function resize() {
  const [w, h] = viewSize(); _lastW = w; _lastH = h;
  document.documentElement.style.setProperty('--vh', h + 'px'); document.documentElement.style.setProperty('--vw', w + 'px');
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  if (post.composer) {
    post.composer.setSize(w, h);
    if (post.bloom) post.bloom.resolution.set(w / 2, h / 2);
  }
}
addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250)); if (window.visualViewport) visualViewport.addEventListener('resize', resize);
export const grade = { letterbox: 0, flash: 0, flashCol: new THREE.Color(1, 0, 0) };
export function render() {
  if (post.composer) {
    const u = post.grade.uniforms;
    u.exposure.value = renderer.toneMappingExposure * 1.05; u.letterbox.value = grade.letterbox; u.flash.value = grade.flash; u.flashCol.value.copy(grade.flashCol);
    post.composer.render();
  } else {
    renderer.render(scene, camera);
  }
}
