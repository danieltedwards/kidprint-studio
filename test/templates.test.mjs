import Module from '../node_modules/manifold-3d/manifold.js';
import fs from 'fs';
import { initShapes } from '../src/shapes.js';
import { initScene, combine, meshArrays } from '../src/scene.js';
import { TEMPLATES } from '../src/templates.js';
import { slice } from '../src/slicer.js';
const wasm = await Module({ wasmBinary: fs.readFileSync(new URL('../node_modules/manifold-3d/manifold.wasm', import.meta.url)) });
wasm.setup(); initShapes(wasm); initScene(wasm);
let fail = 0;
for (const t of TEMPLATES) {
  const m = combine(t.build()); const t0 = Date.now();
  const r = slice(wasm, meshArrays(m), {});
  const errs = r.warnings.filter(w => w.level === 'error');
  console.log(t.id.padEnd(10), String(Date.now() - t0).padStart(5) + 'ms', `${r.stats.minutes}min ${r.stats.grams}g layers ${r.stats.layers}`, r.warnings.map(w => w.level + ': ' + w.text.slice(0, 60)).join(' | '));
  if (errs.length) fail++;
  if (t.id === 'bridge') fs.writeFileSync('/tmp/layers.json', JSON.stringify([5, 10].map(i => Array.from(r.layers[i].segs))));
}
process.exit(fail ? 1 : 0);
