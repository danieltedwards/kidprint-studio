import Module from '../node_modules/manifold-3d/manifold.js';
import fs from 'fs';
import { initShapes } from '../src/shapes.js';
import { initScene, objectBounds } from '../src/scene.js';
const wasm = await Module({ wasmBinary: fs.readFileSync(new URL('../node_modules/manifold-3d/manifold.wasm', import.meta.url)) });
wasm.setup(); initShapes(wasm); initScene(wasm);
globalThis.location = { pathname: '/', protocol: 'file:', origin: '' };
const { toObjects } = await import('../src/ai.js');
const P = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
const z0 = { x: 0, y: 0, z: 0 };
const design = { name: 't', fit: 'too_detailed', kid_message: '', objects: [
  { type: 'box', name: 'base', params: P({ w: 300, d: 100, h: 20 }), pos: { x: 0, y: 0, z: 10 }, rot: z0, hole: false, color: 'blue' },
  { type: 'box', name: 'floating bar', params: P({ w: 60, d: 10, h: 10 }), pos: { x: 0, y: 0, z: 80 }, rot: z0, hole: false, color: 'green' },
  { type: 'cylinder', name: 'useless hole', params: P({ dia: 20, h: 10 }), pos: { x: 0, y: 0, z: 150 }, rot: z0, hole: true, color: 'gray' },
  { type: 'cylinder', name: 'real hole', params: P({ dia: 20, h: 30 }), pos: { x: 0, y: 0, z: 10 }, rot: z0, hole: true, color: 'gray' }] };
const objs = toObjects(design);
for (const o of objs) { const b = objectBounds(o); console.log(o.name.padEnd(14), 'z', b.min[2].toFixed(1), '..', b.max[2].toFixed(1), 'x', b.min[0].toFixed(0), '..', b.max[0].toFixed(0)); }
const names = objs.map(o => o.name);
const bar = objectBounds(objs.find(o => o.name === 'floating bar')), base = objectBounds(objs[0]);
const ok = !names.includes('useless hole') && names.includes('real hole') && bar.min[2] < base.max[2] && base.max[0] - base.min[0] <= 200.5;
console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
