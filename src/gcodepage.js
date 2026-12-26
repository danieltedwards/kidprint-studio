// #/gcode: open a ready-made print file (G-code), preview its layers, check it is safe for the SV06,
// then save it for the SD card or send it to the printer, the same way as KidPrint's own prints.
import { getViewer, makeStage } from './viewer.js';
import { parseGcode } from './gcode.js';
import { h, toast, download } from './ui.js';
import { getKV, setKV } from './store.js';
import * as OP from './octoprint.js';
import { needsHandoff, sendViaPi } from './handoff.js';

const TYPE_COLORS = { 1: 0xff5a5f, 2: 0xffb703, 3: 0x4f8cff, 4: 0x9aa4b5, 5: 0x3ccf7a, 6: 0xc084fc };
const KEY = 'importedGcode';

export const GCODE_RE = /\.(gcode|gco|g)$/i;

// Called from the Import buttons: keep the file and open the page.
export async function openGcodeFile(f, nav) {
  if (f.size > 120e6) { toast('That print file is too big to open here.', 'bad'); return; }
  const text = await f.text();
  await setKV(KEY, { name: f.name.replace(/[^\w. ()-]/g, '_').slice(0, 80), text, added: Date.now() });
  nav('#/gcode');
}

export async function openGcode(root, nav) {
  const file = await getKV(KEY);
  if (!file?.text) { nav('#/'); return null; }
  const V = getViewer(); const { THREE } = V;
  const stage = makeStage(THREE);
  const op = (await getKV('octoprint')) || {};
  if (!op.url && /\/plugin\/kidprint/.test(location.pathname)) op.url = location.origin;

  const view = h('div', { class: 'viewport' });
  const layerSlider = h('input', { type: 'range', class: 'layer-slider', min: 0, max: 0, value: 0, disabled: true });
  const layerLbl = h('div', { class: 'layer-lbl' }, '');
  const panel = h('div', { class: 'side print-side' }, h('h3', {}, '📖 Reading the print file…'), h('p', { class: 'muted' }, 'Big files can take a few seconds.'));
  root.replaceChildren(h('div', { class: 'designer' },
    h('header', { class: 'bar' },
      h('button', { class: 'btn ghost', onclick: () => nav('#/') }, '⬅ Home'),
      h('div', { class: 'proj-name static' }, '🖨️ Print file: ' + file.name), h('div', { class: 'grow' })),
    h('div', { class: 'work print' }, h('div', { class: 'view-wrap' }, view, h('div', { class: 'layer-box' }, layerLbl, layerSlider),
      h('div', { class: 'legend' }, [['Outer wall', 1], ['Inner wall', 2], ['Top & bottom', 3], ['Infill', 5], ['Support', 6], ['Skirt/brim', 4]].map(([l, t]) => h('span', {}, h('i', { style: { background: '#' + TYPE_COLORS[t].toString(16).padStart(6, '0') } }), l)))), panel)));
  V.mount(view, stage);

  await new Promise(r => setTimeout(r, 30)); // let the page draw before the (possibly long) read
  let result;
  try { result = parseGcode(file.text); } catch (e) { console.error(e); panel.replaceChildren(h('p', { class: 'bad' }, 'Sorry, that print file could not be read.')); return () => V.unmount(); }

  let paths = null;
  function showLayers(upto) {
    if (paths) { stage.remove(paths); paths.geometry.dispose(); }
    let n = 0; for (let i = 0; i <= upto; i++) n += result.layers[i].segs.length / 5;
    const pos = new Float32Array(n * 6), col = new Float32Array(n * 6);
    const c = new THREE.Color(); let p = 0;
    for (let i = 0; i <= upto; i++) {
      const L = result.layers[i], z = L.z, s = L.segs, top = i === upto;
      for (let k = 0; k < s.length; k += 5) {
        c.setHex(TYPE_COLORS[s[k + 4]] || TYPE_COLORS[2]); if (!top) c.multiplyScalar(0.55);
        pos[p] = s[k] - 110; pos[p + 1] = s[k + 1] - 110; pos[p + 2] = z; pos[p + 3] = s[k + 2] - 110; pos[p + 4] = s[k + 3] - 110; pos[p + 5] = z;
        col[p] = col[p + 3] = c.r; col[p + 1] = col[p + 4] = c.g; col[p + 2] = col[p + 5] = c.b; p += 6;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    paths = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    stage.add(paths);
    layerLbl.textContent = `Layer ${upto + 1} of ${result.layers.length} · ${result.layers[upto].z.toFixed(2)} mm up`;
    V.redraw();
  }
  if (result.layers.length) {
    layerSlider.max = result.layers.length - 1; layerSlider.value = result.layers.length - 1; layerSlider.disabled = false;
    layerSlider.addEventListener('input', () => showLayers(+layerSlider.value));
    showLayers(result.layers.length - 1);
    const { lo, hi } = result.info.bounds;
    V.view('iso', Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2], 40));
  }

  const errs = result.warnings.filter(w => w.level === 'error');
  let override = false;
  const fname = (file.name.replace(/\.(gco|g)$/i, '.gcode').match(/\.gcode$/i) ? file.name : file.name + '.gcode').replace(/\s+/g, '_');
  const stat = (ico, val, lbl) => h('div', { class: 'stat' }, h('div', { class: 'ico' }, ico), h('b', {}, String(val)), h('small', {}, lbl));
  const st = result.stats;
  function render() {
    const handoff = needsHandoff(op);
    const canSend = (handoff || (op.url && op.apiKey)) && (!errs.length || override) && result.layers.length;
    const blocked = errs.length && !override;
    panel.replaceChildren(
      h('h3', {}, errs.length ? '⚠️ Check this first' : result.info.sv06 ? '🎉 Ready to print!' : '🧐 Ready, with a question'),
      h('p', { class: 'muted' }, 'This file is already sliced: it holds the exact moves for the printer, so it can’t be changed or resized here. To change it, import the STL or 3MF instead.'),
      result.info.printerName || result.info.slicer ? h('p', { class: 'muted small' }, [result.info.slicer && 'Made with ' + result.info.slicer, result.info.printerName && 'for ' + result.info.printerName].filter(Boolean).join(' ') + '.') : '',
      ...result.warnings.map(w => h('div', { class: 'warn-box ' + w.level }, w.text)),
      errs.length ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: override, onchange: (e) => { override = e.target.checked; render(); } }), ' A grown-up checked it and it’s OK to print anyway') : '',
      h('div', { class: 'stats' },
        stat('⏱', st.minutes >= 60 ? `${Math.floor(st.minutes / 60)} h ${st.minutes % 60} min` : `${st.minutes} min`, result.info.kidprint ? 'print time' : 'print time (the slicer’s guess)'),
        stat('🧵', `${st.meters} m`, `of plastic (${st.grams} g)`),
        stat('🍰', st.layers, 'layers'),
        stat('💲', '$' + st.cost.toFixed(2), 'plastic cost')),
      h('h4', {}, 'Send it to the printer'),
      h('button', { class: 'btn big full', disabled: !!blocked, onclick: () => { download(fname, file.text, 'text/plain'); toast('Saved! Copy ' + fname + ' to the SD card.'); } }, '💾 Save for SD card'),
      h('button', { class: 'btn big go full', disabled: !canSend, title: canSend ? '' : blocked ? 'Check the warnings first' : 'Set up the Raspberry Pi first (Grown-up settings)', onclick: () => send(true) }, '📡 Send to printer & start'),
      canSend ? h('button', { class: 'btn ghost full', onclick: () => send(false) }, 'Send to printer, start later')
        : !blocked ? h('p', { class: 'muted small' }, 'Wireless printing turns on after the Raspberry Pi is set up. See Grown-up settings.') : '',
      handoff ? h('p', { class: 'muted small' }, 'Sending opens KidPrint on the Raspberry Pi in a new tab, which sends the print and shows the printer.') : '');
  }
  async function send(start) {
    try {
      const est = (await getKV('printEstimates')) || {}; est[fname] = st.minutes;
      const keys = Object.keys(est); if (keys.length > 60) delete est[keys[0]];
      setKV('printEstimates', est);
      if (needsHandoff(op)) {
        const r = await (toast('Opening KidPrint on the Pi…'), sendViaPi(op, { fname, gcode: file.text, start, minutes: st.minutes, apiKey: op.apiKey || '' }));
        if (start && r.notStarted) { toast('Sent! But the printer isn’t connected, so it didn’t start. Connect it on the Printer page, then press print.', 'bad'); return; }
        toast(start ? 'Printing! 🎉' : 'Sent! Start it from the Printer page.', 'good');
      } else {
        toast('Sending to the printer…');
        const r = await OP.upload(op, fname, file.text, start);
        if (start && r.effectivePrint === false) { toast('Sent! But the printer isn’t connected, so it didn’t start. Connect it on the Printer page, then press print.', 'bad'); nav('#/printer'); return; }
        toast(start ? 'Printing! 🎉 Watch it on the Printer page.' : 'Sent! Start it from the Printer page.', 'good');
        if (start) nav('#/printer');
      }
    } catch (e) {
      console.error(e);
      toast(e instanceof TypeError ? 'Could not reach the printer. Is the Pi turned on and on the same Wi-Fi?' : 'Could not send it: ' + e.message.replace(/\.$/, '') + '.', 'bad');
    }
  }
  render();
  return () => { if (paths) paths.geometry.dispose(); V.unmount(); };
}
