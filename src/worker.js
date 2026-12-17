import Module from 'manifold-3d/manifold.js';
import { slice } from './slicer.js';
let wasmP;
self.onmessage = async (ev) => {
  const { type, wasmBinary, mesh, settings, id } = ev.data;
  if (type === 'init') { wasmP = Module({ wasmBinary }).then(w => { w.setup(); return w; }); return; }
  try {
    const wasm = await wasmP;
    const r = slice(wasm, mesh, settings, (p) => self.postMessage({ id, progress: p }));
    const transfer = r.layers.map(l => l.segs.buffer);
    self.postMessage({ id, result: r }, transfer);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
