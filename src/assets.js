import { THREE } from './core.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import sedan from '../assets/car_sedan.glb';
import coupe from '../assets/car_coupe.glb';
import suv from '../assets/car_suv.glb';
import pickup from '../assets/car_pickup.glb';
import police from '../assets/car_police.glb';
import van from '../assets/car_van.glb';
import wPistol from '../assets/wpn_pistol.glb';
import wSmg from '../assets/wpn_smg.glb';
import wShotgun from '../assets/wpn_shotgun.glb';
import wRifle from '../assets/wpn_rifle.glb';
import wSniper from '../assets/wpn_sniper.glb';
import wRpg from '../assets/wpn_rpg.glb';
import wGrenade from '../assets/wpn_grenade.glb';
import tank from '../assets/car_tank.glb';
import humanGlb from '../assets/human.glb';
import { loadHumanAsset } from './human.js';
import wRevolver from '../assets/wpn_revolver.glb';
import wAk from '../assets/wpn_ak.glb';
import wLmg from '../assets/wpn_lmg.glb';
import wMinigun from '../assets/wpn_minigun.glb';
import wHeavy from '../assets/wpn_heavysniper.glb';
import wGl from '../assets/wpn_gl.glb';
import wHoming from '../assets/wpn_homing.glb';
import wBat from '../assets/wpn_bat.glb';
import wMolotov from '../assets/wpn_molotov.glb';

export const A = { cars: {}, weapons: {} };
const CARS = { sedan, coupe, suv, pickup, police, van, tank };
const WPNS = { pistol: wPistol, smg: wSmg, shotgun: wShotgun, rifle: wRifle, sniper: wSniper, rpg: wRpg, grenade: wGrenade, revolver: wRevolver, ak: wAk, lmg: wLmg, minigun: wMinigun, heavysniper: wHeavy, gl: wGl, homing: wHoming, bat: wBat, molotov: wMolotov };

// material name -> kind id used by the car shader
const KIND = { Paint: 1, Paint2: 2, Glass: 3, LightF: 4, LightR: 5, SirenR: 6, SirenB: 7, Chrome: 8, Rim: 8 };
function parse(buf) {
  return new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
}
function bake(mesh, rel) {
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  g.applyMatrix4(rel);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const m = mesh.material, n = g.attributes.position.count;
  const base = (m.name || '').split('.')[0];
  const kind = KIND[base] || 0;
  const c = m.color || new THREE.Color(1, 1, 1);
  const col = new Float32Array(n * 3), aK = new Float32Array(n), aRM = new Float32Array(n * 2);
  let rough = m.roughness ?? 0.5, metal = m.metalness ?? 0;
  if (kind === 1 || kind === 2) { rough = 0.28; metal = 0.35; }
  if (kind === 3) { rough = 0.04; metal = 0.95; }
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; aK[i] = kind; aRM[i * 2] = rough; aRM[i * 2 + 1] = metal; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aKind', new THREE.BufferAttribute(aK, 1));
  g.setAttribute('aRM', new THREE.BufferAttribute(aRM, 2));
  return g;
}
// Shared car shader: per-vertex roughness/metalness, paint colours, lights & sirens as uniforms.
export function carMaterial(paint, paint2) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 0.9 }); m.userData.envScaled = true;
  m.userData.u = {
    uPaint: { value: new THREE.Color(paint) }, uPaint2: { value: new THREE.Color(paint2 ?? paint) },
    uHead: { value: 0.6 }, uTail: { value: 0.5 }, uSiren: { value: new THREE.Vector2(0, 0) }, uDirt: { value: 0 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind; attribute vec2 aRM; varying float vKind; varying vec2 vRM;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind; vRM = aRM;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vKind; varying vec2 vRM; uniform vec3 uPaint, uPaint2; uniform float uHead, uTail, uDirt; uniform vec2 uSiren;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (abs(vKind-1.0)<0.5) diffuseColor.rgb = uPaint;
        else if (abs(vKind-2.0)<0.5) diffuseColor.rgb = uPaint2;
        diffuseColor.rgb *= 1.0 - uDirt*0.55;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vRM.x + uDirt*0.5, 0.0, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y * (1.0-uDirt*0.6);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (abs(vKind-4.0)<0.5) totalEmissiveRadiance = vec3(1.0,0.95,0.82)*uHead*3.0;
        else if (abs(vKind-5.0)<0.5) totalEmissiveRadiance = vec3(1.0,0.05,0.03)*uTail*3.0;
        else if (abs(vKind-6.0)<0.5) totalEmissiveRadiance = vec3(1.0,0.05,0.05)*uSiren.x*6.0;
        else if (abs(vKind-7.0)<0.5) totalEmissiveRadiance = vec3(0.1,0.25,1.0)*uSiren.y*6.0;`);
  };
  m.customProgramCacheKey = () => 'qc-car';
  return m;
}
async function loadCar(name, buf) {
  const gl = await parse(buf);
  const root = gl.scene; root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const body = [], wheels = {}, tur = [], bar = [];
  let turretNode = null, barrelNode = null;
  root.traverse(o => { if (o.name === 'turret') turretNode = o; if (o.name === 'barrel') barrelNode = o; });
  root.traverse(o => {
    if (!o.isMesh) return;
    let p = o, wheel = null, inBar = false, inTur = false; while (p) { if (/^wheel_/.test(p.name)) { wheel = p; break; } if (p === barrelNode) inBar = true; if (p === turretNode) inTur = true; p = p.parent; }
    if (inBar) { bar.push(bake(o, new THREE.Matrix4().copy(barrelNode.matrixWorld).invert().multiply(o.matrixWorld))); return; }
    if (inTur) { tur.push(bake(o, new THREE.Matrix4().copy(turretNode.matrixWorld).invert().multiply(o.matrixWorld))); return; }
    if (wheel) {
      const wi = new THREE.Matrix4().copy(wheel.matrixWorld).invert();
      (wheels[wheel.name] = wheels[wheel.name] || { parts: [], pos: new THREE.Vector3().setFromMatrixPosition(wheel.matrixWorld).applyMatrix4(inv) }).parts.push(bake(o, wi.multiply(o.matrixWorld)));
    } else body.push(bake(o, inv.clone().multiply(o.matrixWorld)));
  });
  const bodyGeo = mergeGeometries(body); bodyGeo.computeBoundingBox(); bodyGeo.computeBoundingSphere();
  const wl = Object.entries(wheels).map(([n, w]) => ({ name: n, pos: w.pos, geo: mergeGeometries(w.parts) }));
  const bb = bodyGeo.boundingBox;
  A.cars[name] = { body: bodyGeo, wheels: wl, len: bb.max.z - bb.min.z, wid: bb.max.x - bb.min.x, hgt: bb.max.y };
  if (turretNode) {
    const tp = new THREE.Vector3().setFromMatrixPosition(turretNode.matrixWorld).applyMatrix4(inv);
    const bp = new THREE.Vector3().setFromMatrixPosition(barrelNode.matrixWorld).applyMatrix4(new THREE.Matrix4().copy(turretNode.matrixWorld).invert());
    A.cars[name].turret = { geo: mergeGeometries(tur), pos: tp, barrel: { geo: mergeGeometries(bar), pos: bp } };
    A.cars[name].hgt = 3.2;
  }
}
async function loadWeapon(name, buf) {
  const gl = await parse(buf); gl.scene.updateMatrixWorld(true);
  const parts = []; gl.scene.traverse(o => { if (o.isMesh) parts.push(bake(o, o.matrixWorld)); });
  A.weapons[name] = mergeGeometries(parts);
}
export const weaponMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6, envMapIntensity: 0.8 }); weaponMat.userData.envScaled = true;
export async function loadAssets(progress) {
  const jobs = [...Object.entries(CARS).map(([n, b]) => () => loadCar(n, b)), ...Object.entries(WPNS).map(([n, b]) => () => loadWeapon(n, b))];
  jobs.push(() => loadHumanAsset(humanGlb));
  let i = 0; for (const j of jobs) { await j(); progress(++i / jobs.length); }
}
