// Supports: a small floating rounded part (like a hat pompom) must get support from the bed, and
// every island in the sliced result must have model or support under it.
import Module from '../node_modules/manifold-3d/manifold.js';
import fs from 'fs';
import { slice } from '../src/slicer.js';
const wasm = await Module({ wasmBinary: fs.readFileSync(new URL('../node_modules/manifold-3d/manifold.wasm', import.meta.url)) }); wasm.setup();
const { Manifold } = wasm;
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const body = Manifold.cube([60, 12, 12], true).translate([0, 0, 6]);
const head = Manifold.cube([12, 12, 10], true).translate([-24, 0, 17]);          // sits on the body
const ball = Manifold.sphere(1.6, 24).translate([-14, 14, 21]);                   // tiny floating ball beside the body, never joins
const hat = Manifold.sphere(2.5, 24).translate([-26, 0, 23.5]);                    // small round piece that grows out of the head's top edge... partly over air
const all = Manifold.union([body, head, ball, hat]);
const m = all.getMesh();
const run = (sup) => slice(wasm, { verts: m.vertProperties, tris: m.triVerts }, { supports: sup });
const r = run(true);
console.log(r.warnings.map(w => w.level + ': ' + w.text.slice(0, 90)));
ok(!r.warnings.some(w => /mid-air with nothing/.test(w.text)), 'with supports: every island has something under it');
ok(r.warnings.some(w => /touch the rest/.test(w.text)), 'the floating ball is reported as a loose piece');
// the ball's first layers must have support lines under them
const sup = r.layers.map(L => { let c = 0; for (let k = 4; k < L.segs.length; k += 5) if (L.segs[k] === 6) c++; return c; });
const ballStart = r.layers.findIndex(L => L.z > 21 - 1.6);
console.log('support segs per layer', sup.join(','));
ok(sup.slice(0, ballStart - 1).every(c => c > 0), `support from the bed up to the ball (layers 1-${ballStart - 1})`);
const r2 = run(false);
ok(r2.warnings.some(w => /mid-air with nothing/.test(w.text)), 'with supports off: warns about the floating part');
process.exit(fail ? 1 : 0);
