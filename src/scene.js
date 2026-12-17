// A design ("scene") is a list of shapes. This file turns it into one printable solid.
import { Matrix4, Euler, Quaternion, Vector3 } from 'three';
import { buildShape, SHAPES } from './shapes.js';

let M;
export function initScene(wasm) { M = wasm; }

const cache = new Map(); // key -> Manifold (centred, untransformed)
export function shapeSolid(obj, meshes) {
  const key = obj.type + JSON.stringify(obj.params);
  let m = cache.get(key);
  if (!m) {
    m = buildShape(obj.type, obj.params, meshes);
    cache.set(key, m);
    if (cache.size > 200) { const [k, v] = cache.entries().next().value; v.delete(); cache.delete(k); }
  }
  return m;
}

export function objectMatrix(obj) {
  const q = new Quaternion().setFromEuler(new Euler(...obj.rot.map(d => d * Math.PI / 180), 'XYZ'));
  return new Matrix4().compose(new Vector3(...obj.pos), q, new Vector3(1, 1, 1));
}

export function placedSolid(obj, meshes) {
  return shapeSolid(obj, meshes).transform(objectMatrix(obj).elements);
}

export function newObject(type, extra = {}) {
  return {
    id: Math.random().toString(36).slice(2, 9), type,
    params: { ...SHAPES[type].params, ...(extra.params || {}) },
    pos: extra.pos || [0, 0, 0], rot: extra.rot || [0, 0, 0],
    hole: !!extra.hole, color: extra.color || '#4f8cff', name: extra.name || SHAPES[type].name,
  };
}

// Shapes are combined in list order: a hole cuts away every shape added before it
// (so a mast added after the boat's "inside space" hole stays whole).
export function combine(objects, meshes) {
  let acc = null, i = 0;
  while (i < objects.length) {
    const hole = objects[i].hole, run = [];
    while (i < objects.length && objects[i].hole === hole) { try { run.push(placedSolid(objects[i], meshes)); } catch (e) { console.warn('skipped a shape', e); } i++; }
    if (!run.length) continue;
    const u = M.Manifold.union(run); run.forEach(r => r.delete());
    if (!hole) { if (acc) { const n = acc.add(u); acc.delete(); u.delete(); acc = n; } else acc = u; }
    else if (acc) { const n = acc.subtract(u); acc.delete(); u.delete(); acc = n; }
    else u.delete();
  }
  if (acc && acc.isEmpty()) { acc.delete(); return null; }
  return acc;
}

// Lowest point of a shape once placed (for "drop to floor").
export function objectBounds(obj, meshes) {
  const s = placedSolid(obj, meshes); const b = s.boundingBox(); s.delete(); return b;
}

export function meshArrays(man) {
  const mesh = man.getMesh();
  return { verts: mesh.vertProperties.slice(), tris: mesh.triVerts.slice(), numProp: mesh.numProp };
}

// Each solid shape on its own, with the holes listed after it cut out (for colourful previews).
export function previewParts(objects, meshes) {
  const parts = [];
  objects.forEach((o, i) => {
    if (o.hole) return;
    let s; try { s = placedSolid(o, meshes); } catch (e) { return; }
    for (const h of objects.slice(i + 1)) {
      if (!h.hole) continue;
      try { const c = placedSolid(h, meshes); const n = s.subtract(c); s.delete(); c.delete(); s = n; } catch (e) { /* skip */ }
    }
    if (!s.isEmpty()) parts.push({ color: o.color, mesh: s.getMesh() });
    s.delete();
  });
  return parts;
}
