// Printing from the website copy (https) through the Pi copy (http).
// Browsers don't let a secure https page call a plain-http device on home Wi-Fi, but they do let it
// open that device's page in a new tab and pass it a message. So the website opens
// http://octopi.local/plugin/kidprint/#/receive, hands over the print file (and the project, so it's
// saved on the Pi too), and the Pi copy sends it to OctoPrint.
import { base } from './octoprint.js';
import { h } from './ui.js';
import * as S from './store.js';
import * as OP from './octoprint.js';

// Websites allowed to hand prints to the Pi copy.
const TRUSTED = ['https://danieltedwards.github.io'];

export const needsHandoff = (op) => location.protocol === 'https:' && /^http:/.test(base(op) || 'http://octopi.local');
export const piAppUrl = (op, page = '') => (base(op) || 'http://octopi.local') + '/plugin/kidprint/' + (page ? '#/' + page : '');

// Must be called straight from a tap (pop-up rules). Resolves when the Pi copy has sent it to the printer.
export function sendViaPi(op, payload) {
  const url = piAppUrl(op, 'receive');
  const piOrigin = new URL(url).origin;
  const win = window.open(url, 'kidprint-pi');
  if (!win) return Promise.reject(new Error('The browser blocked the new tab. Allow pop-ups for this site and try again.'));
  return new Promise((resolve, reject) => {
    let sent = false;
    const timer = setTimeout(() => done(new Error(sent ? 'The Pi didn\u2019t answer' : 'Could not open KidPrint on the Pi. Is it turned on, with the KidPrint plugin installed?')), sent ? 60000 : 30000);
    function done(err, val) { clearTimeout(timer); window.removeEventListener('message', onMsg); err ? reject(err) : resolve(val); }
    function onMsg(e) {
      if (e.source !== win || e.origin !== piOrigin) return;
      if (e.data?.type === 'kidprint-ready' && !sent) { sent = true; win.postMessage({ type: 'kidprint-print', ...payload }, piOrigin); }
      else if (e.data?.type === 'kidprint-done') e.data.ok ? done(null, e.data) : done(new Error(e.data.error || 'The Pi could not send it'));
    }
    window.addEventListener('message', onMsg);
  });
}

// The Pi copy's #/receive page.
export function receivePage(app, nav) {
  const msg = h('p', { class: 'big' }, 'Waiting for your design…');
  app.replaceChildren(h('main', { class: 'page narrow' }, h('h1', {}, '📡 Getting your print'), msg));
  if (!S.onPi || !window.opener) { msg.textContent = 'Open this from the KidPrint website\u2019s 📡 Send to printer button.'; return null; }
  async function onMsg(e) {
    if (!(TRUSTED.includes(e.origin) || e.origin === location.origin) || e.data?.type !== 'kidprint-print') return;
    window.removeEventListener('message', onMsg);
    const reply = (d) => { try { e.source.postMessage({ type: 'kidprint-done', ...d }, e.origin); } catch { /* the website tab was closed */ } };
    const d = e.data;
    try {
      const op = (await S.getKV('octoprint')) || {};
      // First time: take the key from the website copy so this copy is set up too.
      if (!op.apiKey && d.apiKey) { op.apiKey = String(d.apiKey); op.url = location.origin; await S.setKV('octoprint', op); }
      if (!op.apiKey) throw new Error('Add the OctoPrint API key in ⚙ Grown-ups first');
      const cfg = { url: location.origin, apiKey: op.apiKey };
      msg.textContent = 'Saving your project on the Pi…';
      if (d.project && typeof d.project.id === 'string') {
        for (const [id, m] of Object.entries(d.meshes || {})) if (m?.verts && m?.tris) await S.saveMesh(id, { verts: new Float32Array(m.verts), tris: new Uint32Array(m.tris) });
        await S.saveProject(d.project);
      }
      msg.textContent = 'Sending it to the printer…';
      let fname = String(d.fname || 'kidprint.gcode').replace(/[^\w. -]/g, '_').slice(0, 80);
      if (!fname.endsWith('.gcode')) fname += '.gcode';
      if (Number.isFinite(+d.minutes)) { const est = (await S.getKV('printEstimates')) || {}; est[fname] = +d.minutes; await S.setKV('printEstimates', est); }
      const r = await OP.upload(cfg, fname, String(d.gcode || ''), !!d.start);
      const notStarted = !!d.start && r.effectivePrint === false;
      reply({ ok: true, notStarted });
      msg.textContent = notStarted ? '✅ Sent, but the printer isn\u2019t connected. Connect it on the Printer page, then press print.' : d.start ? '🎉 Printing!' : '✅ Sent! Start it from the Printer page.';
      setTimeout(() => nav('#/printer'), 900);
    } catch (err) {
      console.error(err);
      reply({ ok: false, error: err.message });
      msg.textContent = '😕 ' + err.message;
    }
  }
  window.addEventListener('message', onMsg);
  window.opener.postMessage({ type: 'kidprint-ready' }, '*'); // nothing secret in this one
  return () => window.removeEventListener('message', onMsg);
}
