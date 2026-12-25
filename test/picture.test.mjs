// Picture to 3D: build each kind from a made-up picture and check the pieces are solid and printable.
import Module from '../node_modules/manifold-3d/manifold.js';
import fs from 'fs';
import { initPicture, buildPieces, colorLabels, foreground } from '../src/picture.js';
import { slice } from '../src/slicer.js';
import { COLORS } from '../src/templates.js';
const wasm = await Module({ wasmBinary: fs.readFileSync(new URL('../node_modules/manifold-3d/manifold.wasm', import.meta.url)) });
wasm.setup(); initPicture(wasm);
// 120 x 80 picture: white background, green rounded body, red circle, blue square, a 1-px black speck line
const w = 120, h = 80, data = new Uint8ClampedArray(w * h * 4);
const hex = (c) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const green = hex(COLORS[3]), red = hex(COLORS[1]), blue = hex(COLORS[0]);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  let c = [255, 255, 255];
  if (x > 10 && x < 110 && y > 10 && y < 70) c = green;
  if ((x - 40) ** 2 + (y - 40) ** 2 < 15 ** 2) c = red;
  if (x > 70 && x < 95 && y > 25 && y < 55) c = blue;
  if (y === 5) c = [0, 0, 0]; // too thin to print: should vanish
  data.set([...c, 255], 4 * (y * w + x));
}
const px = { w, h, data };
let fail = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fail++; };
const mask = foreground(px, { pickiness: 35 });
ok(mask[40 * w + 40] === 1 && mask[2 * w + 2] === 0, 'background found from the edges');
const { keep } = colorLabels(px, mask, 3);
ok(keep[0] === 3 && keep.includes(1) && keep.includes(0), 'colors: green base, red and blue pieces (' + keep + ')');
for (const kind of ['cutout', 'puzzle', 'light']) {
  const t0 = Date.now();
  const r = buildPieces(px, kind, { width: 90, thick: 4, colors: 3, pickiness: 35 });
  ok(r.pieces.length === (kind === 'puzzle' ? 3 : 1), `${kind}: ${r.pieces.length} pieces in ${Date.now() - t0} ms ${r.warnings.join(' ')}`);
  for (const p of r.pieces) {
    const b = p.man.boundingBox(), st = p.man.status();
    ok(st === 'NoError' && p.man.volume() > 50, `  ${p.name}: ${st}, ${(b.max[0] - b.min[0]).toFixed(1)} x ${(b.max[1] - b.min[1]).toFixed(1)} x ${(b.max[2] - b.min[2]).toFixed(1)} mm, ${(p.man.volume() / 1000).toFixed(2)} cm3, z ${b.min[2].toFixed(1)}..${b.max[2].toFixed(1)}`);
    if (kind === 'cutout') ok(b.max[1] - b.min[1] < 50, '  the thin black line was dropped');
    const flat = p.man.translate([-b.min[0] - 20, -b.min[1] - 20, -b.min[2]]);
    const m = flat.getMesh();
    const s = slice(wasm, { verts: m.vertProperties, tris: m.triVerts, numProp: 3 }, {});
    ok(!s.warnings.some(x => x.level === 'error'), `  slices: ${s.stats.minutes} min, ${s.stats.layers} layers`);
    flat.delete(); p.man.delete();
  }
}
process.exit(fail ? 1 : 0);
