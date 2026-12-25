// "📷 Picture to 3D" page: pick a photo, drawing or PDF, choose what kind of print, see it in 3D, save it.
import { getViewer, makeStage, meshToGeometry } from './viewer.js';
import { newObject } from './scene.js';
import { KINDS, loadPicture, pixels, buildPieces, previewCanvas, cropToSubject } from './picture.js';
import { COLORS } from './templates.js';
import { h, toast, ask } from './ui.js';
import * as S from './store.js';

export async function openPicture(root, nav) {
  const V = getViewer(); const { THREE } = V;
  let picture = null, cropped = null, px = null, built = null, stage = null, mounted = false, gone = false, fileName = '';
  const opts = { kind: 'puzzle', width: 80, thick: 4, colors: 4, pickiness: 35, keepBackground: false, color: COLORS[0] };

  const flat = h('canvas', { class: 'pic-flat' });
  const view = h('div', { class: 'ai-view pic-view' }, h('div', { class: 'ai-empty' }, '📷'));
  const side = h('div', { class: 'ai-side' });
  root.replaceChildren(h('div', { class: 'ai-page' },
    h('header', { class: 'bar' },
      h('button', { class: 'btn ghost', onclick: () => nav('#/') }, '⬅ My projects'),
      h('b', { class: 'proj-name' }, '📷 Picture to 3D'), h('div', { class: 'grow' })),
    h('div', { class: 'ai-work' }, view, side)));
  render();

  function pick() {
    const input = h('input', { type: 'file', accept: 'image/*,application/pdf,.pdf', style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const f = input.files[0]; input.remove(); if (!f) return;
      try {
        toast('Opening ' + f.name + '…');
        picture = await loadPicture(f);
        fileName = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'My picture';
        recrop(); built = clearBuilt();
        opts.width = Math.round(Math.min(120, Math.max(50, 80 * px.w / Math.max(px.w, px.h))));
        render();
      } catch (e) { console.error(e); toast('Sorry, that file could not be opened. Try a JPG, PNG or PDF.', 'bad'); }
    });
    document.body.append(input); input.click();
  }

  function clearBuilt() { if (built) built.pieces.forEach(p => p.man.delete()); if (mounted) { V.unmount(); mounted = false; } view.replaceChildren(flat); return null; }
  function recrop() { cropped = cropToSubject(picture, opts); px = pixels(cropped); }
  function change(k, v) { opts[k] = v; if (['kind', 'pickiness', 'keepBackground'].includes(k)) recrop(); built = clearBuilt(); render(); }

  function render() {
    if (!px) {
      side.replaceChildren(
        h('div', { class: 'ai-bubble' }, 'Pick a photo, a drawing you made, or a PDF, and I\u2019ll turn it into something you can print!'),
        h('button', { class: 'btn big go', onclick: pick }, '📷 Pick a picture'),
        h('p', { class: 'muted' }, 'Drawings and cartoons with bold colors work best. Draw with a thick marker on white paper, then take a photo!'),
        h('p', { class: 'muted small' }, 'Your picture stays on this device. Nothing is sent over the internet.'));
      return;
    }
    if (!built) { previewCanvas(px, opts.kind, opts, flat); if (!view.contains(flat)) view.replaceChildren(flat); }
    const k = KINDS[opts.kind];
    const ratio = px.h / px.w;
    side.replaceChildren(
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } }, h('button', { class: 'btn ghost small', onclick: pick }, '🔄 Other picture'), h('small', { class: 'muted' }, fileName)),
      h('h4', {}, 'What should it be?'),
      h('div', { class: 'choices' }, Object.entries(KINDS).map(([id, kk]) => h('button', { class: 'choice' + (opts.kind === id ? ' on' : ''), onclick: () => change('kind', id) }, h('b', {}, kk.icon + ' ' + kk.name)))),
      h('p', { class: 'muted' }, k.note),
      slider('Width', 'width', 30, 200, 1, 'mm', `${opts.width} × ${Math.round(opts.width * ratio)} mm`),
      opts.kind !== 'light' ? slider('Thickness', 'thick', 2, 10, 0.5, 'mm') : '',
      opts.kind === 'puzzle' ? slider('Colors', 'colors', 2, 6, 1, '', `${opts.colors} colors = ${opts.colors} prints`) : '',
      opts.kind !== 'light' ? slider('Pickiness', 'pickiness', 0, 100, 1, '', opts.keepBackground ? 'off' : opts.pickiness < 30 ? 'keeps more' : opts.pickiness > 70 ? 'keeps less' : 'just right') : '',
      opts.kind !== 'light' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: opts.keepBackground, onchange: (e) => change('keepBackground', e.target.checked) }), ' Keep the background (make the whole rectangle)') : '',
      opts.kind === 'cutout' ? h('div', { class: 'swatches' }, COLORS.slice(0, 10).map(c => h('button', { class: 'sw' + (opts.color === c ? ' on' : ''), style: { background: c }, title: c, onclick: () => change('color', c) }))) : '',
      opts.kind === 'light' ? h('p', { class: 'muted small' }, 'Print it in white plastic with the Fine quality setting. It prints lying flat, and the bumpy side is the back.') : '',
      opts.kind === 'puzzle' ? h('p', { class: 'muted small' }, 'Each color is its own print. The pieces are a tiny bit smaller than their pockets, so they press in. A dot of glue keeps them tight.') : '',
      built
        ? h('div', { class: 'pic-done' },
          built.warnings.map(w => h('div', { class: 'warn-box' }, w)),
          h('p', { class: 'muted' }, `${built.pieces.length} ${built.pieces.length === 1 ? 'piece' : 'pieces'}: ` + built.pieces.map(p => p.name.toLowerCase()).join(', ') + '.'),
          h('button', { class: 'btn big', onclick: () => save('design') }, '🎨 Open in designer'),
          h('button', { class: 'btn big go', onclick: () => save('print') }, '🖨️ Print it!'))
        : h('button', { class: 'btn big go', onclick: make }, '✨ Make it 3D'));
  }
  function slider(label, key, min, max, step, unit, note) {
    const val = h('b', {}, note || `${opts[key]} ${unit}`);
    const r = h('input', { type: 'range', min, max, step, value: opts[key] });
    r.addEventListener('input', () => { opts[key] = +r.value; val.textContent = key === 'width' ? `${opts.width} × ${Math.round(opts.width * px.h / px.w)} mm` : `${opts[key]} ${unit}`; if (!built && key !== 'width' && key !== 'thick') previewCanvas(px, opts.kind, opts, flat); });
    r.addEventListener('change', () => change(key, +r.value));
    return h('label', { class: 'slider-row' }, h('span', {}, label + ' '), val, r);
  }

  async function make() {
    try {
      const big = pixels(cropped, opts.kind === 'light' ? 360 : 300);
      built = buildPieces(big, opts.kind, opts);
    } catch (e) { console.error(e); toast('Oops, that picture could not be turned into 3D. Try another kind or picture.', 'bad'); return; }
    if (!built.pieces.length) { toast(built.warnings[0] || 'Nothing to print.', 'bad'); built = null; render(); return; }
    if (gone) return;
    stage ||= makeStage(THREE);
    const old = stage.getObjectByName('design'); if (old) { stage.remove(old); old.traverse(c => { c.geometry?.dispose(); c.material?.dispose(); }); }
    const g = new THREE.Group(); g.name = 'design';
    const cx = built.width / 2, cy = built.height / 2;
    for (const p of built.pieces) {
      const geo = meshToGeometry(THREE, p.man.getMesh()); geo.translate(-cx, -cy, 0);
      g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.6, flatShading: opts.kind !== 'light' })));
    }
    stage.add(g);
    view.replaceChildren(); V.mount(view, stage); mounted = true;
    const size = Math.max(built.width, built.height);
    V.camera.position.set(0, -size * 0.9, size * 1.1); V.controls.target.set(0, 0, 0); V.controls.update(); V.redraw();
    view.dataset.size = `${built.width.toFixed(0)} × ${built.height.toFixed(0)} mm`;
    render();
  }

  async function save(where) {
    const name = await ask('Name your project', 'Project name', fileName);
    if (name == null) return;
    const cx = built.width / 2, cy = built.height / 2, objects = [];
    for (const [i, p] of built.pieces.entries()) {
      const moved = p.man.translate([-cx, -cy, 0]); const m = moved.getMesh(); const b = moved.boundingBox(); moved.delete();
      const id = 'm' + Date.now().toString(36) + i;
      await S.saveMesh(id, { verts: m.vertProperties.slice(), tris: m.triVerts.slice() });
      objects.push(newObject('mesh', { name: p.name, color: p.color, params: { meshId: id, scale: 100 }, pos: [0, 1, 2].map(k => +((b.min[k] + b.max[k]) / 2).toFixed(3)) }));
    }
    const proj = { id: 'p' + Date.now().toString(36), name: name.trim() || fileName, template: null, objects, created: Date.now(), thumb: mounted ? V.snapshot() : undefined };
    await S.saveProject(proj);
    nav((where === 'print' ? '#/print/' : '#/design/') + proj.id);
  }

  return async () => { gone = true; if (built) built.pieces.forEach(p => p.man.delete()); if (mounted) V.unmount(); };
}
