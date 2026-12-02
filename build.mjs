// Bundles src/ (three.js + game + embedded Blender GLBs + map data) into one self-contained index.html
import * as esbuild from 'esbuild';
import fs from 'fs';
const r = await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: ['safari15', 'chrome100'],
  loader: { '.glb': 'binary', '.json': 'json' }, write: false, legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const html = fs.readFileSync('src/index.template.html', 'utf8').replace('/*BUNDLE*/', () => js);
fs.writeFileSync('index.html', html);
console.log('index.html', (html.length / 1024 / 1024).toFixed(2), 'MB');
