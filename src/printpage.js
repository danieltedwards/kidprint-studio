// Print page: turn a design into G-code for the SV06, preview the layers, then
// save it for the SD card or send it to OctoPrint.
import { getViewer, makeStage, meshToGeometry } from './viewer.js';
import { QUALITY, MATERIALS, defaultSettings } from './slicer.js';
import { designMesh } from './designer.js';
import { h, toast, download, safeName } from './ui.js';
import { getKV, setKV, saveProject } from './store.js';
import { toSTL } from './stl.js';
import { COLORS } from './templates.js';
import * as OP from './octoprint.js';
import { needsHandoff, sendViaPi } from './handoff.js';
import { getMesh } from './store.js';

const COLOR_NAMES = ['Blue', 'Red', 'Yellow', 'Green', 'Purple', 'Orange', 'Teal', 'Pink', 'White', 'Gray'];
const colorName = (c) => COLOR_NAMES[COLORS.indexOf(c)] || 'Other color';
const TYPE_COLORS = { 1: 0xff5a5f, 2: 0xffb703, 3: 0x4f8cff, 4: 0x9aa4b5, 5: 0x3ccf7a, 6: 0xc084fc };
const STRENGTH = [
  { v: 10, label: 'Light', note: 'Uses the least plastic. Good for toys and decorations.' },
  { v: 20, label: 'Normal', note: 'Strong enough for most things.' },
  { v: 40, label: 'Strong', note: 'For gears, parts that get pushed or pulled, and bridges.' },
  { v: 100, label: 'Solid', note: 'Completely filled. Heavy and slow, but very strong.' },
];

export async function openPrint(root, project, nav, sliceInWorker) {
  const V = getViewer(); const { THREE } = V;
  const stage = makeStage(THREE);
  const settings = { ...defaultSettings(), ...(await getKV('printSettings')), ...(project.print || {}) };
  const op = (await getKV('octoprint')) || {};
  if (!op.url && /\/plugin\/kidprint/.test(location.pathname)) op.url = location.origin;
  let result = null, mesh = null;

  const view = h('div', { class: 'viewport' });
  const layerSlider = h('input', { type: 'range', class: 'layer-slider', min: 0, max: 0, value: 0, disabled: true });
  const layerLbl = h('div', { class: 'layer-lbl' }, '');
  const panel = h('div', { class: 'side print-side' });
  root.replaceChildren(h('div', { class: 'designer' },
    h('header', { class: 'bar' },
      h('button', { class: 'btn ghost', onclick: () => nav('#/design/' + project.id) }, '⬅ Back to design'),
      h('div', { class: 'proj-name static' }, '🖨️ Print: ' + project.name), h('div', { class: 'grow' }),
      h('div', { class: 'steps' }, h('span', { class: 'st on' }, '1 Design'), h('span', { class: 'st on' }, '2 Slice'), h('span', { class: 'st' }, '3 Print'))),
    h('div', { class: 'work print' }, h('div', { class: 'view-wrap' }, view, h('div', { class: 'layer-box' }, layerLbl, layerSlider),
      h('div', { class: 'legend' }, [['Outer wall', 1], ['Inner wall', 2], ['Top & bottom', 3], ['Infill', 5], ['Support', 6], ['Skirt/brim', 4]].map(([l, t]) => h('span', {}, h('i', { style: { background: '#' + TYPE_COLORS[t].toString(16).padStart(6, '0') } }), l)))), panel)));
  V.mount(view, stage);

  // One color at a time: the printer has one spool, so each color can be its own print.
  const colors = [...new Set(project.objects.filter(o => !o.hole).map(o => o.color))];
  // Colors that are parts of one joined model (a multi-color 3MF made for a multi-spool printer) can't
  // be printed color by color: the pieces would not go back together. Print those all together.
  const joined = project.objects.some(o => o.joined && project.objects.some(q => q.joined === o.joined && q.color !== o.color));
  const multi = colors.length > 1 && !joined;
  project.printedColors ||= {};
  const oneSpool = ((await getKV('colorsAtOnce')) || 1) === 1;
  // null = everything. With one spool, start on the first color that isn't printed yet.
  let pick = !multi ? null : project.printPick !== undefined ? (colors.includes(project.printPick) ? project.printPick : null)
    : oneSpool ? (colors.find(c => !project.printedColors[c]) || colors[0]) : null;
  let geo = null, solid = null, size = null;
  async function loadMesh() {
    mesh = null;
    try { mesh = await designMesh(project, pick, { layFlat: !!pick }); } catch (e) { console.error(e); }
    if (solid) { stage.remove(solid); geo.dispose(); solid = null; }
    if (!mesh) return false;
    geo = meshToGeometry(THREE, { vertProperties: mesh.verts, triVerts: mesh.tris, numProp: 3 });
    geo.computeBoundingBox(); const bb = geo.boundingBox; const ctr = bb.getCenter(new THREE.Vector3());
    geo.translate(-ctr.x, -ctr.y, -bb.min.z);
    solid = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: pick || (multi ? 0x4f8cff : colors[0] || 0x4f8cff), flatShading: true, roughness: 0.6 }));
    stage.add(solid);
    size = bb.getSize(new THREE.Vector3());
    V.view('iso', Math.max(size.x, size.y, size.z));
    return true;
  }
  if (!(await loadMesh())) { panel.replaceChildren(h('p', {}, 'This design has nothing solid to print yet.')); return () => V.unmount(); }
  let paths = null;
  async function choose(c) {
    pick = c; project.printPick = c; result = null;
    if (paths) { stage.remove(paths); paths.geometry.dispose(); paths = null; }
    if (!(await loadMesh())) { toast('Those pieces are all cut away by holes.', 'bad'); }
    renderSettings();
  }
  const nextColor = () => colors.find(c => c !== pick && !project.printedColors[c]);
  function colorPicker() {
    if (joined) return h('div', { class: 'color-pick' }, h('h4', {}, 'One color'),
      h('p', { class: 'muted' }, 'This model was made for a printer that uses several colors at once. Its colored bits are joined together, so on our printer it prints all in one color. Pick your favorite spool!'));
    if (!multi) return '';
    const count = (c) => project.objects.filter(o => !o.hole && o.color === c).length;
    const done = colors.filter(c => project.printedColors[c]).length;
    return h('div', { class: 'color-pick' },
      h('h4', {}, 'Which pieces?'),
      h('p', { class: 'muted' }, 'The printer has one spool of plastic at a time. Print one color, swap the spool, then print the next.'),
      h('div', { class: 'choices' },
        h('button', { class: 'choice' + (pick ? '' : ' on'), onclick: () => choose(null) }, h('b', {}, '🌈 All together'), h('small', {}, 'one color plastic')),
        colors.map(c => h('button', { class: 'choice' + (pick === c ? ' on' : ''), onclick: () => choose(c) },
          h('b', {}, h('i', { class: 'swatch-dot', style: { background: c } }), ' ' + colorName(c), project.printedColors[c] ? ' ✓' : ''),
          h('small', {}, count(c) + (count(c) === 1 ? ' piece' : ' pieces'))))),
      done ? h('p', { class: 'muted small' }, `✓ ${done} of ${colors.length} colors made. `, h('button', { class: 'link', onclick: () => { project.printedColors = {}; saveProject(project); renderSettings(); } }, 'Start over')) : '');
  }
  function markPrinted() {
    if (!pick) return;
    project.printedColors[pick] = Date.now(); saveProject(project);
    renderResult();
  }

  function showLayers(upto) {
    if (!result) return;
    if (paths) { stage.remove(paths); paths.geometry.dispose(); }
    const pos = [], col = [];
    const c = new THREE.Color();
    for (let i = 0; i <= upto; i++) {
      const L = result.layers[i], z = L.z, s = L.segs, top = i === upto;
      for (let k = 0; k < s.length; k += 5) {
        const t = s[k + 4]; if (!t) continue;
        c.setHex(TYPE_COLORS[t]); if (!top) c.multiplyScalar(0.55);
        pos.push(s[k] - 110, s[k + 1] - 110, z, s[k + 2] - 110, s[k + 3] - 110, z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    paths = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    stage.add(paths);
    const L = result.layers[upto];
    layerLbl.textContent = `Layer ${upto + 1} of ${result.layers.length} · ${L.z.toFixed(2)} mm up`;
    V.redraw();
  }
  layerSlider.addEventListener('input', () => showLayers(+layerSlider.value));

  async function runSlice() {
    project.print = { quality: settings.quality, infill: settings.infill, brim: settings.brim, supports: settings.supports !== false };
    await setKV('printSettings', settings); await saveProject(project);
    const bar = h('div', { class: 'progress' }, h('div', { class: 'fill' }));
    panel.replaceChildren(h('h3', {}, '🔪 Slicing into layers…'), bar, h('p', { class: 'muted' }, 'The slicer cuts your design into hundreds of thin layers, then plans the path the nozzle will draw on each one.'));
    try {
      result = await sliceInWorker(mesh, settings, (p) => (bar.firstChild.style.width = Math.round(p * 100) + '%'));
    } catch (e) { console.error(e); panel.replaceChildren(h('p', { class: 'bad' }, 'Oops! Slicing failed: ' + e.message), h('button', { class: 'btn', onclick: renderSettings }, 'Back')); return; }
    solid.visible = false;
    layerSlider.max = result.layers.length - 1; layerSlider.value = result.layers.length - 1; layerSlider.disabled = false;
    showLayers(result.layers.length - 1);
    renderResult();
  }

  function renderSettings() {
    solid.visible = true; if (paths) paths.visible = false; layerSlider.disabled = true; layerLbl.textContent = ''; V.redraw();
    const strength = STRENGTH.reduce((a, b) => Math.abs(b.v - settings.infill) < Math.abs(a.v - settings.infill) ? b : a);
    panel.replaceChildren(
      h('h3', {}, 'How should it print?'),
      colorPicker(),
      mesh.moved ? h('div', { class: 'warn-box' }, '🧩 These pieces were set down flat on the bed so they print without falling. Put them back together when they\u2019re done.') : '',
      h('p', { class: 'muted' }, (pick ? `The ${colorName(pick).toLowerCase()} pieces are` : 'Your design is') + ` ${size.x.toFixed(0)} × ${size.y.toFixed(0)} × ${size.z.toFixed(0)} mm` + (pick ? `. Load ${colorName(pick).toLowerCase()} plastic for this print.` : '.')),
      h('h4', {}, 'Plastic'),
      h('div', { class: 'choices' }, Object.entries(MATERIALS).map(([k, m]) => h('button', { class: 'choice' + (settings.material === k ? ' on' : ''), onclick: () => { Object.assign(settings, { material: k }, MATERIALS[k]); renderSettings(); } }, h('b', {}, m.label), h('small', {}, `${m.nozzleTemp}°C nozzle`)))),
      h('h4', {}, 'Quality'),
      h('div', { class: 'choices' }, Object.entries(QUALITY).map(([k, q]) => h('button', { class: 'choice' + (settings.quality === k ? ' on' : ''), onclick: () => { settings.quality = k; renderSettings(); } }, h('b', {}, q.label), h('small', {}, `${q.layer} mm layers`)))),
      h('h4', {}, 'Strength (infill)'),
      h('div', { class: 'choices' }, STRENGTH.map(s => h('button', { class: 'choice' + (strength === s ? ' on' : ''), onclick: () => { settings.infill = s.v; renderSettings(); } }, h('b', {}, s.label), h('small', {}, s.v + '%')))),
      h('p', { class: 'muted' }, strength.note + ' The inside of a print is mostly air, filled with a criss-cross pattern called infill.'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: settings.supports !== false, onchange: (e) => (settings.supports = e.target.checked) }), ' Supports: build breakaway scaffolding under parts that hang over air (snap it off after)'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: settings.brim, onchange: (e) => (settings.brim = e.target.checked) }), ' Brim: add a wide flat edge so tall or tiny things stick to the bed'),
      h('button', { class: 'btn big go full', onclick: runSlice }, pick ? `✨ Make ${colorName(pick).toLowerCase()} print file` : '✨ Make print file'),
      h('details', { class: 'adv' }, h('summary', {}, 'For grown-ups'),
        h('p', { class: 'muted' }, 'Want to use another slicer like Cura, PrusaSlicer or OrcaSlicer? Download the model as an STL file.'),
        h('button', { class: 'btn ghost', onclick: () => download(safeName(project.name) + '.stl', toSTL(mesh.verts, mesh.tris, project.name)) }, '⬇ Download STL')));
  }

  function renderResult() {
    const st = result.stats;
    const errs = result.warnings.filter(w => w.level === 'error');
    // A secure (https) page can't talk to the Pi's plain http address, so only the Pi copy sends wirelessly.
    // (the website copy hands the file to the Pi copy in a new tab instead)
    const handoff = needsHandoff(op);
    const canSend = handoff || (op.url && op.apiKey);
    const fname = safeName(project.name + (pick ? ' ' + colorName(pick) : '')) + '.gcode';
    const gcode = pick ? `; KidPrint: ${colorName(pick)} pieces only\nM117 Load ${colorName(pick)} plastic\n` + result.gcode : result.gcode;
    const next = pick && nextColor();
    const up = pick && project.printedColors[pick]
      ? h('div', { class: 'next-color' },
        next ? [h('b', {}, '🔄 Next up: ', h('i', { class: 'swatch-dot', style: { background: next } }), ' ' + colorName(next) + ' pieces'),
          h('p', {}, `When this print is done, take it off the bed, unload the ${colorName(pick).toLowerCase()} plastic, and load ${colorName(next).toLowerCase()}. Then tap the button below.`),
          h('button', { class: 'btn big full', onclick: () => choose(next) }, `Next: ${colorName(next)} pieces →`)]
          : [h('b', {}, '🎉 That was the last color!'), h('p', {}, 'When it\u2019s done, put all the pieces together.')])
      : '';
    panel.replaceChildren(
      h('h3', {}, errs.length ? '⚠️ Almost ready' : '🎉 Ready to print!'),
      ...result.warnings.map(w => h('div', { class: 'warn-box ' + w.level }, w.text)),
      h('div', { class: 'stats' },
        stat('⏱', st.minutes >= 60 ? `${Math.floor(st.minutes / 60)} h ${st.minutes % 60} min` : `${st.minutes} min`, 'print time'),
        stat('🧵', `${st.meters} m`, `of plastic (${st.grams} g)`),
        stat('🍰', st.layers, 'layers'),
        stat('💲', '$' + st.cost.toFixed(2), 'plastic cost')),
      h('p', { class: 'fact' }, `Fun fact: each layer is ${st.layerHeight} mm thick. A sheet of paper is about 0.1 mm, so each layer is as thin as ${Math.round(st.layerHeight / 0.1)} sheets of paper! Drag the slider to watch your design get built up layer by layer.`),
      up,
      h('h4', {}, pick ? `Send the ${colorName(pick).toLowerCase()} pieces to the printer` : 'Send it to the printer'),
      pick ? h('div', { class: 'warn-box' }, h('i', { class: 'swatch-dot', style: { background: pick } }), ` Is ${colorName(pick).toLowerCase()} plastic loaded in the printer?`) : '',
      h('button', { class: 'btn big full', onclick: () => { download(fname, gcode, 'text/plain'); toast('Saved! Copy ' + fname + ' to the SD card.'); markPrinted(); } }, '💾 Save for SD card'),
      h('p', { class: 'muted small' }, 'It goes to Files → Downloads. Copy it to the printer\u2019s microSD card (on iPad: a Lightning to SD card reader), put the card in the printer, and pick it with the knob.'),
      h('button', { class: 'btn big go full', disabled: !canSend, title: canSend ? '' : 'Set up the Raspberry Pi first (Grown-up settings)', onclick: () => send(fname, true) }, '📡 Send to printer & start'),
      canSend ? h('button', { class: 'btn ghost full', onclick: () => send(fname, false) }, 'Send to printer, start later') : h('p', { class: 'muted small' }, 'Wireless printing turns on after the Raspberry Pi is set up. See Grown-up settings.'),
      handoff ? h('p', { class: 'muted small' }, 'Sending opens KidPrint on the Raspberry Pi in a new tab. It sends the print, saves your project there too, and shows the printer.') : '',
      h('button', { class: 'btn ghost full', onclick: renderSettings }, '⚙ Change settings'));
  }
  const stat = (ico, val, lbl) => h('div', { class: 'stat' }, h('div', { class: 'ico' }, ico), h('b', {}, String(val)), h('small', {}, lbl));

  async function send(fname, start) {
    try {
      const est = (await getKV('printEstimates')) || {}; est[fname] = result.stats.minutes;
      const keys = Object.keys(est); if (keys.length > 60) delete est[keys[0]];
      setKV('printEstimates', est);
      const gcode = pick ? `M117 Load ${colorName(pick)} plastic\n` + result.gcode : result.gcode;
      if (needsHandoff(op)) {
        const meshes = {};
        const sending = sendViaPi(op, { fname, gcode, start, minutes: result.stats.minutes, apiKey: op.apiKey || '', project: structuredClone(project), meshes });
        toast('Opening KidPrint on the Pi…');
        // imported/picture parts travel with the project (filled in while the Pi tab loads)
        for (const o of project.objects) if (o.type === 'mesh' && !meshes[o.params.meshId]) { const m = await getMesh(o.params.meshId); if (m) meshes[o.params.meshId] = m; }
        const r = await sending; if (start && r.notStarted) { if (pick) markPrinted(); toast('Sent! But the printer isn\u2019t connected, so it didn\u2019t start. Connect it on the Printer page, then press print.', 'bad'); return; }
      } else {
        toast('Sending to the printer…');
        const r = await OP.upload(op, fname, gcode, start);
        if (start && r.effectivePrint === false) { if (pick) markPrinted(); toast('Sent! But the printer isn\u2019t connected, so it didn\u2019t start. Connect it on the Printer page, then press print.', 'bad'); nav('#/printer'); return; }
      }
      if (pick) { project.printedColors[pick] = Date.now(); await saveProject(project); }
      toast(start ? 'Printing! 🎉 Watch it on the Printer page.' : 'Sent! Start it from the Printer page.', 'good');
      if (start && !(pick && nextColor()) && !needsHandoff(op)) nav('#/printer'); else renderResult();
    } catch (e) {
      console.error(e);
      toast(e instanceof TypeError ? 'Could not reach the printer. Is the Pi turned on and on the same Wi-Fi?' : 'Could not send it: ' + e.message.replace(/\.$/, '') + '.', 'bad');
    }
  }

  renderSettings();
  return () => { if (paths) paths.geometry.dispose(); geo?.dispose(); V.unmount(); };
}
