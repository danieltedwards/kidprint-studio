// "Picture to 3D": turns a picture (photo, drawing, logo or the first page of a PDF) into printable pieces.
// Everything runs on the device: no internet or AI needed.
//   cutout  - the shape of the picture, as one flat solid (keychains, cookie-cutter style, magnets)
//   puzzle  - one piece per color: a base with pockets, and colored pieces that press into them.
//             Each color prints on its own, so a one-spool printer can still make a multi-color picture.
//   light   - a lithophane: thick where the picture is dark, thin where it is light. Hold it up to a window!
import { COLORS } from './templates.js';

let M;
export function initPicture(wasm) { M = wasm; }

export const KINDS = {
  cutout: { icon: '✂️', name: 'Cut-out shape', note: 'The outline of your picture, as one flat piece. Great for drawings, logos and keychains.' },
  puzzle: { icon: '🧩', name: 'Color puzzle', note: 'A base with pockets, plus one piece for each color that presses in. Print one color at a time.' },
  light: { icon: '💡', name: 'Light picture', note: 'Thick where it\u2019s dark, thin where it\u2019s light. Hold it up to a window to see the picture glow!' },
};

const RGB = COLORS.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));
const MIN_FEATURE = 1.2; // mm: thinner bits than this are too fiddly for a 0.4 mm nozzle

// ---------- loading ----------
// Returns a canvas with the picture (PDFs: the first page). Big pictures are scaled down.
export async function loadPicture(file) {
  if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) return loadPDF(file);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('not a picture')); i.src = url; });
    return toCanvas(img, img.naturalWidth, img.naturalHeight);
  } finally { URL.revokeObjectURL(url); }
}
function toCanvas(src, w, hgt, max = 1200) {
  const s = Math.min(1, max / Math.max(w, hgt));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(hgt * s));
  const g = c.getContext('2d'); g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
let pdfjs = null;
async function loadPDF(file) {
  if (!pdfjs) {
    // Run the PDF reader on the page itself (no separate worker file), so it also works from a saved copy.
    globalThis.pdfjsWorker = await import('pdfjs-dist/build/pdf.worker.min.mjs');
    pdfjs = await import('pdfjs-dist/build/pdf.min.mjs');
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const page = await doc.getPage(1);
  const v0 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: Math.min(4, 1200 / Math.max(v0.width, v0.height)) });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, canvas: c, viewport: vp }).promise;
  task.destroy();
  return c;
}

// ---------- reading the picture ----------
// Small copy of the picture as RGBA pixels (the shape tracer works on this grid).
export function pixels(canvas, maxSide = 220) {
  const c = toCanvas(canvas, canvas.width, canvas.height, maxSide);
  return { w: c.width, h: c.height, data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data };
}
const dist2 = (a, b) => { const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2]; const r = (a[0] + b[0]) / 2; return (2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db; };

// The background is whatever color fills the picture's edges (or see-through pixels).
function backgroundColor(px) {
  const { w, h, data } = px, edge = [];
  const add = (x, y) => { const i = 4 * (y * w + x); if (data[i + 3] > 128) edge.push([data[i], data[i + 1], data[i + 2]]); };
  for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1); }
  for (let y = 0; y < h; y++) { add(0, y); add(w - 1, y); }
  if (!edge.length) return null;
  const med = (k) => edge.map(e => e[k]).sort((a, b) => a - b)[edge.length >> 1];
  return [med(0), med(1), med(2)];
}

// Which pixels are part of the thing (1) and which are background (0).
// pickiness 0..100: higher keeps only colors far from the background.
export function foreground(px, { pickiness = 35, keepBackground = false } = {}) {
  const { w, h, data } = px, mask = new Uint8Array(w * h);
  const bg = keepBackground ? null : backgroundColor(px);
  const lim = (8 + pickiness * 1.6) ** 2 * 9;
  for (let i = 0; i < w * h; i++) {
    if (data[4 * i + 3] < 128) continue;
    mask[i] = !bg || dist2([data[4 * i], data[4 * i + 1], data[4 * i + 2]], bg) > lim ? 1 : 0;
  }
  return mask;
}

// Give every kept pixel one of the app's colors, using only the `count` most common ones.
// Thin lines (like black outlines in a drawing) don't count towards "most common", and pixels of
// colors that didn't make the cut take the color of the pixels around them.
export function colorLabels(px, mask, count) {
  const { w, h, data } = px, n = w * h;
  const near = new Int8Array(n).fill(-1), tally = new Array(RGB.length).fill(0);
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const p = [data[4 * i], data[4 * i + 1], data[4 * i + 2]];
    let best = 0, bd = Infinity; RGB.forEach((c, k) => { const d = dist2(p, c); if (d < bd) { bd = d; best = k; } });
    near[i] = best;
  }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, k = near[i];
    if (k >= 0 && near[i - 1] === k && near[i + 1] === k && near[i - w] === k && near[i + w] === k && near[i - w - 1] === k && near[i + w + 1] === k) tally[k]++;
  }
  let keep = tally.map((t, k) => [t, k]).filter(([t]) => t > 0).sort((a, b) => b[0] - a[0]).slice(0, Math.max(1, count)).map(([, k]) => k);
  if (!keep.length) keep = [near.find(k => k >= 0) ?? 0];
  const labels = new Int8Array(n).fill(-1);
  let todo = [];
  for (let i = 0; i < n; i++) { if (near[i] < 0) continue; if (keep.includes(near[i])) labels[i] = near[i]; else todo.push(i); }
  // grow the kept colors into the leftover pixels, one ring at a time (majority of labelled neighbours)
  for (let pass = 0; todo.length && pass < 200; pass++) {
    const next = [], set = [];
    for (const i of todo) {
      const x = i % w, votes = new Map();
      for (const j of [i - 1, i + 1, i - w, i + w]) { if (j < 0 || j >= n || (j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue; const l = labels[j]; if (l >= 0) votes.set(l, (votes.get(l) || 0) + 1); }
      if (!votes.size) { next.push(i); continue; }
      set.push([i, [...votes].sort((a, b) => b[1] - a[1])[0][0]]);
    }
    if (!set.length) break;
    for (const [i, l] of set) labels[i] = l;
    todo = next;
  }
  for (const i of todo) labels[i] = keep[0];
  return { labels, keep }; // keep[0] is the most common color (the base)
}

// Crop the picture to the part that will be printed (plus a small margin), so Width means the thing's width.
export function cropToSubject(canvas, opts) {
  if (opts.kind === 'light' || opts.keepBackground) return canvas;
  const px = pixels(canvas, 300), mask = foreground(px, opts);
  let x0 = px.w, y0 = px.h, x1 = -1, y1 = -1;
  for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) if (mask[y * px.w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return canvas;
  const s = canvas.width / px.w, m = 2;
  const sx = Math.max(0, (x0 - m) * s), sy = Math.max(0, (y0 - m) * s);
  const sw = Math.min(canvas.width - sx, (x1 - x0 + 1 + 2 * m) * s), sh = Math.min(canvas.height - sy, (y1 - y0 + 1 + 2 * m) * s);
  const c = document.createElement('canvas'); c.width = Math.round(sw); c.height = Math.round(sh);
  const g = c.getContext('2d'); g.drawImage(canvas, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

// ---------- pixels to outlines ----------
// Walk the edges of the pixels where sel(i) is true. Each pixel is `mm` wide; the picture's top is +y.
// Edges run with the inside on their left, so outlines go counter-clockwise and holes clockwise.
function outline(w, h, sel, mm) {
  const out = new Map(); const key = (x, y) => x * 4096 + y;
  const edge = (x0, y0, x1, y1) => { const k = key(x0, y0); let l = out.get(k); if (!l) out.set(k, (l = [])); l.push([x1, y1]); };
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && sel(y * w + x);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!at(x, y)) continue;
    const yb = h - 1 - y; // bottom of this pixel in "up is +y" units
    if (!at(x, y + 1)) edge(x, yb, x + 1, yb);
    if (!at(x + 1, y)) edge(x + 1, yb, x + 1, yb + 1);
    if (!at(x, y - 1)) edge(x + 1, yb + 1, x, yb + 1);
    if (!at(x - 1, y)) edge(x, yb + 1, x, yb);
  }
  const loops = [];
  for (const [k0, list] of out) {
    while (list.length) {
      // Every corner has as many edges in as out, so a walk from k0 always comes back to k0.
      const loop = []; let x = Math.floor(k0 / 4096), y = k0 % 4096;
      do { loop.push([x * mm, y * mm]); [x, y] = out.get(key(x, y)).pop(); } while (key(x, y) !== k0);
      // drop straight-line midpoints so the outline stays light
      const pts = loop.filter((p, i) => { const a = loop[(i - 1 + loop.length) % loop.length], b = loop[(i + 1) % loop.length]; return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1])); });
      if (pts.length >= 3) loops.push(pts);
    }
  }
  return loops;
}

// Outline -> smooth 2D shape with nothing thinner than MIN_FEATURE and no crumbs.
function region(w, h, sel, mm, { minArea = 6 } = {}) {
  const loops = outline(w, h, sel, mm);
  if (!loops.length) return null;
  const { CrossSection } = M;
  let cs = CrossSection.nonZero(loops);
  const step = (c, d) => { const n = c.offset(d, 'Round', 2, 16); c.delete(); return n; };
  const s = Math.max(mm * 0.7, 0.3);
  cs = step(cs, s); cs = step(cs, -s);                                   // fill pixel-sized notches
  cs = step(cs, -MIN_FEATURE / 2); cs = step(cs, MIN_FEATURE / 2);        // remove bits too thin to print
  const parts = cs.decompose(); cs.delete();
  const big = parts.filter(p => p.area() >= minArea);
  parts.filter(p => p.area() < minArea).forEach(p => p.delete());
  if (!big.length) return null;
  const u = CrossSection.union(big); big.forEach(p => p.delete());
  const simple = u.simplify(mm * 0.15); u.delete();
  return simple;
}

const at = (m, z) => { const t = m.translate([0, 0, z]); m.delete(); return t; };

// ---------- building ----------
// Returns { pieces: [{ name, color, man }], width, height, warnings } (man = Manifold, caller deletes).
export function buildPieces(px, kind, opts) {
  const { width = 80, thick = 4, colors = 3 } = opts;
  const mm = width / px.w;
  const warnings = [];
  if (kind === 'light') return { pieces: [{ name: 'Light picture', color: '#f2f2f2', man: lithophane(px, width, opts) }], width, height: px.h * mm, warnings };
  const mask = foreground(px, opts);
  if (kind === 'cutout') {
    const cs = region(px.w, px.h, (i) => mask[i], mm, { minArea: 10 });
    if (!cs) return { pieces: [], width, height: px.h * mm, warnings: ['Nothing was left to print. Try a lower pickiness or turn on Keep the background.'] };
    const man = cs.extrude(thick); cs.delete();
    return { pieces: [{ name: 'Cut-out', color: opts.color || COLORS[0], man }], width, height: px.h * mm, warnings };
  }
  // Color puzzle: base (most common color, the whole outline) with pockets; one piece per other color.
  const { labels, keep } = colorLabels(px, mask, colors);
  const base = region(px.w, px.h, (i) => mask[i], mm, { minArea: 10 });
  if (!base) return { pieces: [], width, height: px.h * mm, warnings: ['Nothing was left to print. Try a lower pickiness or turn on Keep the background.'] };
  const depth = Math.min(2, thick / 2), gap = 0.2; // pockets: half as deep as the base, pieces 0.2 mm smaller all round
  const pieces = [], pockets = [];
  for (const k of keep.slice(1)) {
    let cs = region(px.w, px.h, (i) => labels[i] === k, mm, { minArea: 8 });
    if (!cs) { warnings.push(`The ${COLOR_WORDS[k]} bits were too small to print, so they became part of the base.`); continue; }
    const inBase = cs.intersect(base); cs.delete(); cs = inBase;
    const pocket = cs.offset(gap / 2, 'Round', 2, 16), piece2d = cs.offset(-gap / 2, 'Round', 2, 16); cs.delete();
    if (piece2d.area() < 4) { piece2d.delete(); pocket.delete(); continue; }
    pockets.push(at(pocket.extrude(depth + 1), thick - depth)); pocket.delete();
    pieces.push({ name: COLOR_WORDS[k][0].toUpperCase() + COLOR_WORDS[k].slice(1) + ' pieces', color: COLORS[k], man: at(piece2d.extrude(depth), thick - depth) }); piece2d.delete();
  }
  let b = base.extrude(thick); base.delete();
  if (pockets.length) { const u = M.Manifold.union(pockets); pockets.forEach(p => p.delete()); const n = b.subtract(u); b.delete(); u.delete(); b = n; }
  pieces.unshift({ name: 'Base', color: COLORS[keep[0]], man: b });
  return { pieces, width, height: px.h * mm, warnings };
}
export const COLOR_WORDS = ['blue', 'red', 'yellow', 'green', 'purple', 'orange', 'teal', 'pink', 'white', 'gray'];

// Lithophane: a grid surface, dark = thick. A solid border frame keeps it stiff.
function lithophane(px, width, { thinnest = 0.8, thickest = 3, border = 3 } = {}) {
  const res = 0.4; // mm between grid points
  const height = width * px.h / px.w;
  const nx = Math.max(2, Math.round(width / res) + 1), ny = Math.max(2, Math.round(height / res) + 1);
  const { w, h, data } = px;
  const lum = (x, y) => { // bilinear brightness 0..1 at picture coordinates
    x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const L = (xx, yy) => { const i = 4 * (yy * w + xx); const a = data[i + 3] / 255; return ((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255) * a + (1 - a); };
    return (L(x0, y0) * (1 - fx) + L(x1, y0) * fx) * (1 - fy) + (L(x0, y1) * (1 - fx) + L(x1, y1) * fx) * fy;
  };
  const verts = new Float32Array(nx * ny * 2 * 3);
  const top = (i, j) => j * nx + i, bot = (i, j) => nx * ny + j * nx + i;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = i * width / (nx - 1), y = j * height / (ny - 1);
    const inFrame = x < border || y < border || x > width - border || y > height - border;
    const z = inFrame ? thickest : thinnest + (thickest - thinnest) * (1 - lum(x / width * (w - 1), (1 - y / height) * (h - 1)));
    verts.set([x, y, z], top(i, j) * 3); verts.set([x, y, 0], bot(i, j) * 3);
  }
  const tris = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = top(i, j), b = top(i + 1, j), c = top(i + 1, j + 1), d = top(i, j + 1);
    tris.push(a, b, c, a, c, d);
    const A = bot(i, j), B = bot(i + 1, j), C = bot(i + 1, j + 1), D = bot(i, j + 1);
    tris.push(A, C, B, A, D, C);
  }
  const wall = (p, q) => tris.push(top(...p), bot(...q), bot(...p), top(...p), top(...q), bot(...q)); // outward-facing side wall from edge point p to q
  for (let i = 0; i < nx - 1; i++) { wall([i + 1, 0], [i, 0]); wall([i, ny - 1], [i + 1, ny - 1]); }
  for (let j = 0; j < ny - 1; j++) { wall([0, j], [0, j + 1]); wall([nx - 1, j + 1], [nx - 1, j]); }
  const mesh = new M.Mesh({ numProp: 3, vertProperties: verts, triVerts: new Uint32Array(tris) });
  const man = new M.Manifold(mesh);
  if (man.status && man.status() !== 'NoError') throw new Error('lithophane mesh: ' + man.status());
  return man;
}

// Preview of what will be printed, drawn on a small canvas (colored by piece).
export function previewCanvas(px, kind, opts, canvas) {
  const { w, h, data } = px;
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d'); const out = g.createImageData(w, h);
  if (kind === 'light') {
    for (let i = 0; i < w * h; i++) { const v = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2]; const a = data[4 * i + 3] / 255; const l = v * a + 255 * (1 - a); out.data.set([l, l * 0.95, l * 0.8, 255], 4 * i); }
  } else {
    const mask = foreground(px, opts);
    const lab = kind === 'puzzle' ? colorLabels(px, mask, opts.colors).labels : null;
    const solid = RGB[Math.max(0, COLORS.indexOf(opts.color || COLORS[0]))];
    for (let i = 0; i < w * h; i++) {
      const c = !mask[i] ? [238, 242, 250] : lab ? RGB[lab[i]] : solid;
      out.data.set([...c, 255], 4 * i);
    }
  }
  g.putImageData(out, 0, 0);
}
