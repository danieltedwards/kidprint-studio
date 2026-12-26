// "Find designs": search Printables and Thingiverse (opens their own search pages), then bring the
// downloaded .stl back with Import STL. Neither site offers an open way for apps to show results inside.
import { newObject } from './scene.js';
import { parseSTL } from './stl.js';
import { parse3MF, nearestColor } from './threemf.js';
import { COLORS } from './templates.js';
import { h, toast, ask, modal } from './ui.js';
import { openGcodeFile, GCODE_RE } from './gcodepage.js';
import * as S from './store.js';

const SITES = [
  { name: 'Printables', cls: 'printables', url: (q) => 'https://www.printables.com/search/models?q=' + encodeURIComponent(q) },
  { name: 'Thingiverse', cls: 'thingiverse', url: (q) => 'https://www.thingiverse.com/search?q=' + encodeURIComponent(q) + '&type=things&sort=relevant' },
];

export async function openLibrary(root, nav, topbar) {
  const search = h('input', { class: 'input lib-search', type: 'search', placeholder: 'What do you want to print?', enterkeyhint: 'search' });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(SITES[0]); });
  function go(site) {
    const q = search.value.trim();
    if (!q) { toast('Type what you are looking for first!', 'bad'); search.focus(); return; }
    window.open(site.url(q), '_blank', 'noopener');
  }
  root.replaceChildren(topbar('library'), h('main', { class: 'page narrow' },
    h('h1', {}, '🔎 Find designs'),
    h('div', { class: 'panel lib-panel' },
      search,
      h('div', { class: 'row lib-sites' }, SITES.map(s => h('button', { class: 'btn big site-' + s.cls, onclick: () => go(s) }, 'Search ' + s.name + ' ↗'))),
      h('p', { class: 'muted' }, 'These are big websites where lots of people share designs, so look together with a grown-up. Find a model you like, press Download, and pick the .stl file.')),
    h('div', { class: 'panel' }, h('h2', {}, 'Got the file?'),
      h('p', { class: 'muted' }, 'Bring it into KidPrint. On the iPad, downloads are in Files → Downloads.'),
      h('button', { class: 'btn big go', onclick: () => importToNewProject(nav) }, '📥 Import STL / 3MF / G-code'))));
  setTimeout(() => search.focus(), 50);
  return null;
}

// Read an .stl or .3mf file into mesh parts: [{ name, verts, tris, color }] (positions as in the file).
export async function readModelFile(f) {
  const buf = await f.arrayBuffer();
  if (/\.3mf$/i.test(f.name)) {
    let { parts, plates } = await parse3MF(buf);
    // Bambu/Orca project files can hold several print plates (say, a toy and a keychain). Import one.
    if (plates.length > 1) {
      const pick = await choosePlate(plates, parts);
      if (pick == null) return null;
      parts = parts.filter(p => p.plate === plates[pick]);
    }
    return parts.map((p, i) => ({ ...p, color: nearestColor(p.color, COLORS[i % 8]) }));
  }
  const m = parseSTL(buf); if (!m.tris.length) throw new Error('empty');
  return [{ name: f.name.replace(/\.stl$/i, ''), verts: m.verts, tris: m.tris, color: COLORS[0] }];
}

function choosePlate(plates, parts) {
  const urls = [];
  const body = h('div', { class: 'plate-pick' }, h('p', {}, 'This file has more than one print plate. Which one do you want?'),
    plates.map((pl, i) => {
      const n = parts.filter(p => p.plate === pl).length;
      let img = null;
      if (pl.thumb) { const u = URL.createObjectURL(new Blob([pl.thumb], { type: 'image/png' })); urls.push(u); img = h('img', { src: u, alt: '' }); }
      return h('button', { class: 'btn ghost plate-btn', onclick: () => { body.closest('.modal-bg').remove(); done(i); } }, img,
        h('span', {}, `Plate ${pl.id}${pl.name ? ': ' + pl.name : ''}`, h('small', {}, n === 1 ? '1 part' : `${n} parts`)));
    }));
  let done;
  return new Promise((res) => { done = (v) => { urls.forEach(u => URL.revokeObjectURL(u)); res(v); }; modal('Pick a plate', body, [{ label: 'Cancel', class: 'btn ghost', value: null }]).then(v => { if (v === null) done(null); }); });
}

// Turn parts into designer objects. If they fit on the bed together, keep how the file arranged them
// (centred, resting on the bed); otherwise (e.g. several print plates) each goes to a free spot.
export async function partsToObjects(parts, baseName) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const boxes = parts.map(p => { const l = [Infinity, Infinity, Infinity], u = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.verts.length; i += 3) for (let k = 0; k < 3; k++) { const v = p.verts[i + k]; if (v < l[k]) l[k] = v; if (v > u[k]) u[k] = v; } for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], l[k]); hi[k] = Math.max(hi[k], u[k]); } return [l, u]; });
  let fits = hi[0] - lo[0] <= 210 && hi[1] - lo[1] <= 210;
  const off = [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]];
  // Too big together: keep each object of the file in one piece (a multi-color model is made of many
  // parts that must stay assembled) and set the objects side by side.
  const shift = parts.map(() => [0, 0, 0]);
  const groups = [...new Set(parts.map(p => p.group ?? 0))];
  if (!fits && groups.length < parts.length) {
    const gb = groups.map(g => { const l = [Infinity, Infinity, Infinity], u = [-Infinity, -Infinity, -Infinity]; parts.forEach((p, i) => { if ((p.group ?? 0) !== g) return; for (let k = 0; k < 3; k++) { l[k] = Math.min(l[k], boxes[i][0][k]); u[k] = Math.max(u[k], boxes[i][1][k]); } }); return { g, l, u }; });
    let x = 0, y = 0, row = 0, W = 0, H = 0; const at = new Map();
    for (const b of gb) { const w = b.u[0] - b.l[0], d = b.u[1] - b.l[1]; if (x > 0 && x + w > 210) { x = 0; y += row + 5; row = 0; } at.set(b.g, [x - b.l[0], y - b.l[1], -b.l[2]]); x += w + 5; row = Math.max(row, d); W = Math.max(W, x - 5); H = y + row; }
    parts.forEach((p, i) => { const a = at.get(p.group ?? 0); shift[i] = [a[0] - W / 2, a[1] - H / 2, a[2]]; });
    off[0] = off[1] = off[2] = 0; fits = W <= 210 && H <= 210;
  }
  const objects = [], stamp = Date.now().toString(36);
  for (const [i, p] of parts.entries()) {
    const id = 'm' + Date.now().toString(36) + i;
    await S.saveMesh(id, { verts: p.verts, tris: p.tris });
    const [l, u] = boxes[i];
    const o = newObject('mesh', { name: (parts.length > 1 ? p.name || baseName + ' ' + (i + 1) : baseName).slice(0, 30), color: p.color, params: { meshId: id, scale: 100 },
      pos: [0, 1, 2].map(k => +((l[k] + u[k]) / 2 + off[k] + shift[i][k]).toFixed(3)) });
    if (!fits && groups.length === parts.length) o.placeMe = true;
    // a multi-color model from the file whose colored parts are joined into one thing (e.g. made for an
    // AMS); the Print page then prints it all together instead of color by color
    const g = p.group ?? 0; if (parts.some(q => (q.group ?? 0) === g && q.color !== p.color)) o.joined = stamp + ':' + g;
    objects.push(o);
  }
  return objects;
}

const MODEL_RE = /\.(stl|3mf)$/i;
// Pick an .stl or .3mf file, ask for a project name, and open it in the designer.
export function importToNewProject(nav) {
  const input = h('input', { type: 'file', style: { display: 'none' } }); // no accept filter: iPadOS greys out .stl files with one
  input.addEventListener('change', async () => {
    const f = input.files[0]; input.remove(); if (!f) return;
    if (GCODE_RE.test(f.name)) { openGcodeFile(f, nav).catch(e => { console.error(e); toast('Sorry, that file could not be opened.', 'bad'); }); return; }
    if (!MODEL_RE.test(f.name)) { toast('Pick a file that ends in .stl, .3mf or .gcode', 'bad'); return; }
    let parts;
    try { parts = await readModelFile(f); }
    catch (e) { console.error(e); toast('Sorry, that file could not be opened.', 'bad'); return; }
    if (!parts) return;
    const guess = f.name.replace(MODEL_RE, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'My model';
    const name = await ask('Name your project', 'Project name', guess);
    if (name == null) return;
    const objects = await partsToObjects(parts, guess);
    const p = { id: 'p' + Date.now().toString(36), name: name.trim() || guess, template: null, objects, created: Date.now() };
    await S.saveProject(p);
    if (parts.length > 1) toast(`Imported ${parts.length} parts`);
    nav('#/design/' + p.id);
  });
  document.body.append(input); input.click();
}
