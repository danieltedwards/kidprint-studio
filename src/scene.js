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

// One color's pieces printed on their own: anything up in the air (a hat that sits on a head, a piece
// that presses into a pocket) is set down flat on the bed. If pieces then bump into each other, they
// are laid out side by side.
export function layPiecesFlat(man) {
  const parts = man.decompose();
  const boxes = parts.map(p => p.boundingBox());
  const lifted = boxes.some(b => b.min[2] > 0.05);
  if (!lifted) { parts.forEach(p => p.delete()); return { man, moved: false }; }
  man.delete();
  const gap = 4;
  const hit = (a, b) => a.min[0] < b.max[0] + gap && b.min[0] < a.max[0] + gap && a.min[1] < b.max[1] + gap && b.min[1] < a.max[1] + gap;
  const overlap = boxes.some((a, i) => boxes.some((b, j) => j > i && hit(a, b)));
  let placed;
  if (!overlap) placed = parts.map((p, i) => p.translate([0, 0, -boxes[i].min[2]]));
  else {
    // shelf packing: biggest first, rows across the bed
    const order = parts.map((p, i) => i).sort((a, b) => (boxes[b].max[1] - boxes[b].min[1]) - (boxes[a].max[1] - boxes[a].min[1]));
    let x = 0, y = 0, rowH = 0; const spots = [];
    for (const i of order) {
      const b = boxes[i], w = b.max[0] - b.min[0], d = b.max[1] - b.min[1];
      if (x > 0 && x + w > 210) { x = 0; y += rowH + gap; rowH = 0; }
      spots[i] = [x - b.min[0], y - b.min[1], -b.min[2]]; x += w + gap; rowH = Math.max(rowH, d);
    }
    placed = parts.map((p, i) => p.translate(spots[i]));
  }
  parts.forEach(p => p.delete());
  const all = M.Manifold.union(placed); placed.forEach(p => p.delete());
  const bb = all.boundingBox();
  const out = all.translate([-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, 0]); all.delete();
  return { man: out, moved: true };
}
