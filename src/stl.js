// STL import/export.
export function toSTL(verts, tris, name = 'kidprint') {
  const n = tris.length / 3;
  const buf = new ArrayBuffer(84 + n * 50); const dv = new DataView(buf);
  const hdr = ('KidPrint Studio ' + name).slice(0, 79);
  for (let i = 0; i < hdr.length; i++) dv.setUint8(i, hdr.charCodeAt(i));
  dv.setUint32(80, n, true);
  let o = 84;
  for (let t = 0; t < n; t++) {
    const a = tris[3 * t] * 3, b = tris[3 * t + 1] * 3, c = tris[3 * t + 2] * 3;
    const ux = verts[b] - verts[a], uy = verts[b + 1] - verts[a + 1], uz = verts[b + 2] - verts[a + 2];
    const vx = verts[c] - verts[a], vy = verts[c + 1] - verts[a + 1], vz = verts[c + 2] - verts[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true); o += 12;
    for (const v of [a, b, c]) { dv.setFloat32(o, verts[v], true); dv.setFloat32(o + 4, verts[v + 1], true); dv.setFloat32(o + 8, verts[v + 2], true); o += 12; }
    o += 2;
  }
  return buf;
}

// Returns {verts: Float32Array, tris: Uint32Array} with shared vertices.
export function parseSTL(buffer) {
  const dv = new DataView(buffer);
  const n = buffer.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const raw = [];
  if (84 + n * 50 === buffer.byteLength) {
    for (let t = 0, o = 84; t < n; t++, o += 50) for (let k = 0; k < 3; k++) { const p = o + 12 + k * 12; raw.push(dv.getFloat32(p, true), dv.getFloat32(p + 4, true), dv.getFloat32(p + 8, true)); }
  } else {
    const text = new TextDecoder().decode(buffer);
    const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g; let m;
    while ((m = re.exec(text))) raw.push(+m[1], +m[2], +m[3]);
  }
  const map = new Map(), verts = [], tris = new Uint32Array(raw.length / 3);
  for (let i = 0; i < raw.length / 3; i++) {
    const key = raw[3 * i].toFixed(4) + ',' + raw[3 * i + 1].toFixed(4) + ',' + raw[3 * i + 2].toFixed(4);
    let idx = map.get(key);
    if (idx === undefined) { idx = verts.length / 3; map.set(key, idx); verts.push(raw[3 * i], raw[3 * i + 1], raw[3 * i + 2]); }
    tris[i] = idx;
  }
  // drop degenerate triangles
  const keep = [];
  for (let t = 0; t < tris.length; t += 3) if (tris[t] !== tris[t + 1] && tris[t + 1] !== tris[t + 2] && tris[t] !== tris[t + 2]) keep.push(tris[t], tris[t + 1], tris[t + 2]);
  return { verts: new Float32Array(verts), tris: new Uint32Array(keep) };
}
