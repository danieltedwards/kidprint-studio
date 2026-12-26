// 3MF import. A .3mf is a zip with XML inside: 3D/3dmodel.model lists objects (triangle meshes, or
// "components" that point at other objects, sometimes in other files inside the zip, as Bambu Studio and
// OrcaSlicer do) and a build list of the parts to print with their placement. Slicer settings for other
// printers are ignored. Returns { parts: [{ name, verts, tris, color }] } in millimetres, placed as in the file.
import { COLORS } from './templates.js';

// ---------- tiny zip reader (stored or deflated entries) ----------
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip');
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const files = new Map();
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    files.set(name.replace(/^\//, '').toLowerCase(), { method, csize, off, name });
    p += 46 + nlen + xlen + clen;
  }
  return {
    names: [...files.values()].map(f => f.name),
    async bytes(name) {
      const f = files.get(name.replace(/^\//, '').toLowerCase()); if (!f) return null;
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
      const data = u8.subarray(start, start + f.csize);
      if (f.method === 0) return data;
      if (f.method !== 8) throw new Error('unsupported zip compression');
      return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    },
    async text(name) { const b = await this.bytes(name); return b == null ? null : new TextDecoder().decode(b); },
  };
}

const UNITS = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
// 3MF transforms: "m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32", points are row vectors (p * M).
const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseT = (s) => { const v = (s || '').trim().split(/\s+/).map(Number); return v.length === 12 && v.every(Number.isFinite) ? v : IDENT; };
const mul = (a, b) => { // a then b
  const r = new Array(12);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  for (let j = 0; j < 3; j++) r[9 + j] = a[9] * b[j] + a[10] * b[3 + j] + a[11] * b[6 + j] + b[9 + j];
  return r;
};
const childrenNamed = (el, name) => [...el.children].filter(c => c.localName === name);
const deep = (el, name) => [...el.getElementsByTagNameNS('*', name)];

export async function parse3MF(buf) {
  const zip = await unzip(buf);
  const docs = new Map(); // path -> { doc, unit }
  const load = async (path) => {
    path = path.replace(/^\//, '');
    if (docs.has(path.toLowerCase())) return docs.get(path.toLowerCase());
    let xml = await zip.text(path); if (xml == null) return null;
    // Big meshes (hundreds of thousands of triangles) are far too slow for the XML parser, so the
    // <mesh> blocks are cut out and read with a fast scanner; the parser only sees the small rest.
    const meshes = [];
    xml = xml.replace(/<((?:\w+:)?mesh)\b[^>]*>([\s\S]*?)<\/\1>/g, (all, tag, body) => { meshes.push(body); return `<mesh ref="${meshes.length - 1}"/>`; });
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('bad model file');
    const model = doc.documentElement;
    const entry = { doc, meshes, unit: UNITS[model.getAttribute('unit') || 'millimeter'] || 1, objects: new Map(), colors: new Map() };
    for (const o of deep(model, 'object')) entry.objects.set(o.getAttribute('id'), o);
    // colors from basematerials / colorgroup, keyed "id:index"
    for (const g of deep(model, 'basematerials')) childrenNamed(g, 'base').forEach((b, i) => entry.colors.set(g.getAttribute('id') + ':' + i, b.getAttribute('displaycolor')));
    for (const g of deep(model, 'colorgroup')) childrenNamed(g, 'color').forEach((b, i) => entry.colors.set(g.getAttribute('id') + ':' + i, b.getAttribute('color')));
    docs.set(path.toLowerCase(), entry);
    return entry;
  };
  // the main model file is named in _rels/.rels (usually 3D/3dmodel.model)
  let main = '3D/3dmodel.model';
  const rels = await zip.text('_rels/.rels');
  if (rels) { const m = rels.match(/Target="([^"]+\.model)"/i); if (m) main = m[1]; }
  const root = await load(main);
  if (!root) throw new Error('no 3D model inside');

  // Bambu/Orca: extruder per object and filament colors live in Metadata files
  // Bambu/Orca also keep each part's own extruder (a multi-color model is one object made of parts) and
  // which print plate each object sits on.
  const extruderOf = new Map(), partExtruder = new Map(), plateOf = new Map(), plates = []; let filamentColors = [];
  const meta = (el, key) => { const m = [...el.children].find(c => c.tagName === 'metadata' && c.getAttribute('key') === key); return m ? m.getAttribute('value') : null; };
  try {
    const ms = await zip.text('Metadata/model_settings.config');
    if (ms) {
      const d = new DOMParser().parseFromString(ms, 'application/xml');
      for (const o of d.getElementsByTagName('object')) {
        const id = o.getAttribute('id'), ex = meta(o, 'extruder'); if (ex) extruderOf.set(id, +ex);
        const pe = new Map(); for (const pt of [...o.children].filter(c => c.tagName === 'part')) { const e = meta(pt, 'extruder'); if (e) pe.set(pt.getAttribute('id'), +e); }
        partExtruder.set(id, pe);
      }
      for (const pl of d.getElementsByTagName('plate')) {
        const pid = meta(pl, 'plater_id') || String(plates.length + 1);
        const thumb = meta(pl, 'thumbnail_file');
        const plate = { id: pid, name: meta(pl, 'plater_name') || '', thumb: thumb ? await zip.bytes(thumb.replace(/\.png$/i, '_small.png')).then(b => b || zip.bytes(thumb)) : null };
        plates.push(plate);
        for (const mi of pl.getElementsByTagName('model_instance')) { const oid = meta(mi, 'object_id'); if (oid) plateOf.set(oid, plate); }
      }
    }
    const ps = await zip.text('Metadata/project_settings.config');
    if (ps) { const j = JSON.parse(ps); if (Array.isArray(j.filament_colour)) filamentColors = j.filament_colour; }
  } catch { /* colors are optional */ }

  const parts = [];
  let current = null; // { group, plate, partColors } of the build item being read
  async function emit(entry, objId, T, name, color, depth) {
    if (depth > 8) return;
    const o = entry.objects.get(objId); if (!o) return;
    name = o.getAttribute('name') || name;
    const pid = o.getAttribute('pid'), pindex = o.getAttribute('pindex') || '0';
    if (pid && entry.colors.has(pid + ':' + pindex)) color = entry.colors.get(pid + ':' + pindex);
    const mesh = childrenNamed(o, 'mesh')[0];
    if (mesh) {
      const body = entry.meshes[+mesh.getAttribute('ref')] || '';
      const vraw = [], traw = [];
      const attr = (tagText, name) => { const m = new RegExp('\\b' + name + '="([^"]*)"').exec(tagText); return m ? +m[1] : NaN; };
      for (const m of body.matchAll(/<(?:\w+:)?vertex\b([^>]*)>/g)) vraw.push(attr(m[1], 'x'), attr(m[1], 'y'), attr(m[1], 'z'));
      for (const m of body.matchAll(/<(?:\w+:)?triangle\b([^>]*)>/g)) traw.push(attr(m[1], 'v1'), attr(m[1], 'v2'), attr(m[1], 'v3'));
      if (!vraw.length || !traw.length) return;
      const s = entry.unit, verts = new Float32Array(vraw.length);
      for (let i = 0; i < vraw.length; i += 3) {
        const x = vraw[i] * s, y = vraw[i + 1] * s, z = vraw[i + 2] * s;
        verts[i] = x * T[0] + y * T[3] + z * T[6] + T[9]; verts[i + 1] = x * T[1] + y * T[4] + z * T[7] + T[10]; verts[i + 2] = x * T[2] + y * T[5] + z * T[8] + T[11];
      }
      const tris = Uint32Array.from(traw);
      const det = T[0] * (T[4] * T[8] - T[5] * T[7]) - T[1] * (T[3] * T[8] - T[5] * T[6]) + T[2] * (T[3] * T[7] - T[4] * T[6]);
      if (det < 0) for (let i = 0; i < tris.length; i += 3) { const a = tris[i + 1]; tris[i + 1] = tris[i + 2]; tris[i + 2] = a; } // mirrored: keep normals outward
      parts.push({ name, verts, tris, color, group: current.group, plate: current.plate });
      return;
    }
    const comps = deep(o, 'component');
    for (const c of comps) {
      const path = c.getAttributeNS('http://schemas.microsoft.com/3dmanufacturing/production/2015/06', 'path') || c.getAttribute('p:path');
      const target = path ? await load(path) : entry;
      if (!target) continue;
      // positions in a component are in the target file's units; the transform's translation is in the parent's
      let cc = color;
      if (depth === 0 && current.partColors) { const e = current.partColors.get(c.getAttribute('objectid')); if (e && filamentColors[e - 1]) cc = filamentColors[e - 1]; }
      await emit(target, c.getAttribute('objectid'), mul(parseT(c.getAttribute('transform')), T), name, cc, depth + 1);
    }
  }
  const items = deep(root.doc.documentElement, 'item');
  for (const [gi, it] of items.entries()) {
    const id = it.getAttribute('objectid');
    if (it.getAttribute('printable') === '0') continue;
    current = { group: gi, plate: plateOf.get(id) || null, partColors: partExtruder.get(id) || null };
    const ex = extruderOf.get(id);
    const color = ex && filamentColors[ex - 1] ? filamentColors[ex - 1] : null;
    const T = parseT(it.getAttribute('transform')).map((v, i) => (i >= 9 ? v * root.unit : v));
    await emit(root, id, T, 'Part', color, 0);
  }
  if (!parts.length) throw new Error('no printable parts inside');
  return { parts, plates: plates.filter(pl => parts.some(p => p.plate === pl)) };
}

// Nearest KidPrint color for a "#RRGGBB(AA)" from the file.
export function nearestColor(hex, fallback) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex || ''); if (!m) return fallback;
  const c = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  let best = fallback, bd = Infinity;
  const colorful = Math.max(...c) - Math.min(...c) > 60; // browns, tans, pinks: pick a real color, not white or gray
  for (const k of COLORS) { if (colorful && (k === '#ffffff' || k === '#555b66')) continue; const q = [1, 3, 5].map(i => parseInt(k.slice(i, i + 2), 16)); const d = (q[0] - c[0]) ** 2 * 2 + (q[1] - c[1]) ** 2 * 4 + (q[2] - c[2]) ** 2 * 3; if (d < bd) { bd = d; best = k; } }
  return best;
}
