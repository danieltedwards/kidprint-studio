// Printer page: "All the details", everything OctoPrint knows, for grown-ups. Folded away by default so
// the kid view stays simple. Read-only: it shows OctoPrint's numbers, it doesn't change anything.
import { h } from './ui.js';
import * as S from './store.js';
import * as OP from './octoprint.js';

const fmtDur = (s) => { if (s == null || !isFinite(s)) return '–'; s = Math.round(s); const hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60; return hh ? `${hh} h ${mm} min` : mm ? `${mm} min ${ss} s` : `${ss} s`; };
const fmtSize = (b) => b == null ? '–' : b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b > 1e3 ? (b / 1e3).toFixed(0) + ' KB' : b + ' B';
const fmtWhen = (t) => t ? new Date(t * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '–';
const ORIGIN = { linear: 'from progress so far', analysis: 'from OctoPrint’s file analysis', estimate: 'OctoPrint’s best guess', average: 'from past prints of this file', mixed: 'mixed estimate' };
const row = (k, v) => h('tr', {}, h('th', {}, k), h('td', {}, v ?? '–'));
const table = (rows) => h('table', { class: 'kv' }, h('tbody', {}, rows));

export async function detailsPanel(op) {
  const open = !!(await S.getKV('printerDetailsOpen'));
  const body = h('div', { class: 'details-body' }, h('p', { class: 'muted' }, 'Loading…'));
  const el = h('details', { class: 'panel details-panel', open }, h('summary', {}, '📊 All the details (for grown-ups)'), body);
  el.addEventListener('toggle', () => { S.setKV('printerDetailsOpen', el.open); if (el.open) refresh(true); });
  const sec = { job: h('div'), temps: h('div'), state: h('div'), conn: h('div'), files: h('div'), history: h('div'), system: h('div') };
  body.replaceChildren(
    h('h3', {}, '📄 This print'), sec.job,
    h('h3', {}, '🌡️ Temperatures (last 10 minutes)'), sec.temps,
    h('h3', {}, '🔌 Printer and connection'), sec.state, sec.conn,
    h('h3', {}, '🕑 Past prints'), sec.history,
    h('h3', {}, '📁 Files on the Pi'), sec.files,
    h('h3', {}, '🍓 Raspberry Pi and OctoPrint'), sec.system);
  const canvas = h('canvas', { class: 'temp-chart', width: 900, height: 220 });
  let last = { conn: 0, files: 0, system: 0 }, layerIdx = null, filesData = null;

  // Layer number: OctoPrint doesn't report it, so read where each layer starts in the file once.
  async function layerIndex(file) {
    if (layerIdx?.key === file.path + file.date) return layerIdx;
    layerIdx = { key: file.path + file.date, offs: null };
    if (!file.size || file.size > 60e6) return layerIdx;
    try {
      const b = await OP.fileBytes(op, file.path); const offs = [];
      // ";LAYER:" (KidPrint, Cura) or ";LAYER_CHANGE" (PrusaSlicer, Orca) at the start of a line
      for (let i = 0; i < b.length - 8; i++) if (b[i] === 59 && b[i + 1] === 76 && b[i + 2] === 65 && b[i + 3] === 89 && b[i + 4] === 69 && b[i + 5] === 82 && (b[i + 6] === 58 || b[i + 6] === 95) && (i === 0 || b[i - 1] === 10)) offs.push(i);
      layerIdx.offs = offs;
    } catch (e) { console.warn(e); }
    return layerIdx;
  }

  function drawTemps(hist, now) {
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height, pad = 34;
    ctx.clearRect(0, 0, W, H); ctx.font = '12px system-ui'; ctx.fillStyle = '#64748b';
    const pts = (hist || []).filter(x => x.time); if (pts.length < 2) { ctx.fillText('No temperature history yet.', pad, H / 2); return; }
    const t0 = pts[0].time, t1 = pts[pts.length - 1].time || now;
    const max = Math.max(60, ...pts.flatMap(p => [p.tool0?.actual, p.tool0?.target, p.bed?.actual, p.bed?.target].filter(v => v != null))) * 1.08;
    const X = (t) => pad + (W - pad - 8) * (t - t0) / Math.max(1, t1 - t0), Y = (v) => H - 20 - (H - 30) * v / max;
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1;
    for (let v = 0; v <= max; v += 50) { ctx.beginPath(); ctx.moveTo(pad, Y(v)); ctx.lineTo(W - 8, Y(v)); ctx.stroke(); ctx.fillText(v + '°', 2, Y(v) + 4); }
    ctx.fillText(t1 - t0 < 90 ? `${Math.round(t1 - t0)} s ago` : `${Math.round((t1 - t0) / 60)} min ago`, pad, H - 4); ctx.fillText('now', W - 34, H - 4);
    const line = (key, field, color, dash) => { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash ? [6, 5] : []); ctx.beginPath(); let started = false; for (const p of pts) { const v = p[key]?.[field]; if (v == null) continue; started ? ctx.lineTo(X(p.time), Y(v)) : ctx.moveTo(X(p.time), Y(v)); started = true; } ctx.stroke(); ctx.setLineDash([]); };
    line('tool0', 'target', '#ff5a5f', true); line('tool0', 'actual', '#ff5a5f'); line('bed', 'target', '#4f8cff', true); line('bed', 'actual', '#4f8cff');
  }

  async function refresh(force) {
    if (!el.open) return;
    const now = Date.now() / 1000;
    try {
      const [p, j] = await Promise.all([OP.get(op, '/api/printer?history=true&limit=300').catch(() => null), OP.job(op)]);
      // ---- job ----
      const f = j.job?.file || {}, pr = j.progress || {}, fil = j.job?.filament?.tool0;
      let layer = '–';
      if (f.path && f.origin === 'local') { const li = await layerIndex(f); if (li.offs?.length) { const pos = pr.filepos ?? 0; let n = 0; for (const o of li.offs) { if (o <= pos) n++; else break; } layer = n ? `${n} of ${li.offs.length}` : `not started yet (${li.offs.length} layers)`; } }
      const eta = pr.printTimeLeft ? new Date(Date.now() + pr.printTimeLeft * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : null;
      sec.job.replaceChildren(f.name ? table([
        row('File', f.display || f.name), row('Size', fmtSize(f.size)), row('Uploaded', fmtWhen(f.date)),
        row('State', j.state), row('Done', pr.completion != null ? pr.completion.toFixed(1) + '%' : '–'),
        row('Printed so far', pr.filepos != null ? `${fmtSize(pr.filepos)} of ${fmtSize(f.size)}` : '–'),
        row('Layer', layer),
        row('Printing for', fmtDur(pr.printTime)),
        row('Time left', pr.printTimeLeft != null ? `${fmtDur(pr.printTimeLeft)} (${ORIGIN[pr.printTimeLeftOrigin] || pr.printTimeLeftOrigin || 'estimate'})` : '–'),
        row('Done at about', eta),
        row('OctoPrint’s estimate for the whole print', fmtDur(j.job?.estimatedPrintTime)),
        row('Plastic for this print', fil ? `${(fil.length / 1000).toFixed(2)} m (${(fil.volume ?? 0).toFixed(1)} cm³, about ${((fil.volume ?? 0) * 1.24).toFixed(0)} g)` : '–'),
        row('Started by', j.job?.user),
      ]) : h('p', { class: 'muted' }, 'No print file is loaded.'));
      // ---- temperatures ----
      const t = p?.temperature || {};
      const tr = (name, k) => t[k] ? row(name, `${(t[k].actual ?? 0).toFixed(1)}°C now · target ${(t[k].target ?? 0).toFixed(0)}°C${t[k].offset ? ' · offset ' + t[k].offset + '°' : ''}`) : '';
      sec.temps.replaceChildren(table([tr('Nozzle', 'tool0'), tr('Bed', 'bed'), tr('Chamber', 'chamber')]), canvas,
        h('p', { class: 'muted small' }, h('span', { style: { color: '#ff5a5f' } }, '━ nozzle'), '  ', h('span', { style: { color: '#4f8cff' } }, '━ bed'), '  (dashed = target)'));
      drawTemps(t.history, now);
      // ---- state flags ----
      const fl = p?.state?.flags || {};
      sec.state.replaceChildren(table([
        row('Printer says', p?.state?.text || j.state),
        row('Ready / printing / paused', [fl.ready && 'ready', fl.printing && 'printing', fl.paused && 'paused', fl.pausing && 'pausing', fl.cancelling && 'cancelling', fl.finishing && 'finishing'].filter(Boolean).join(', ') || (fl.operational ? 'idle' : 'not connected')),
        row('Printer SD card', fl.sdReady ? 'ready' : 'not in use'),
        (p?.state?.error || j.error) ? row('Error', h('b', { class: 'bad' }, p?.state?.error || j.error)) : '',
      ]));
      // ---- connection (every 15 s) ----
      if (force || now - last.conn > 15) {
        last.conn = now;
        const c = await OP.connection(op).catch(() => null), cur = c?.current || {};
        const prof = (c?.options?.printerProfiles || []).find(x => x.id === cur.printerProfile);
        sec.conn.replaceChildren(table([row('Connection', cur.state), row('USB port', cur.port), row('Speed (baud)', cur.baudrate), row('Printer profile', prof?.name || cur.printerProfile)]));
      }
      // ---- files and past prints (every 30 s) ----
      if (force || now - last.files > 30) {
        last.files = now;
        filesData = await OP.get(op, '/api/files?recursive=true').catch(() => null);
        const all = []; const walk = (list) => (list || []).forEach(x => x.type === 'folder' ? walk(x.children) : all.push(x)); walk(filesData?.files);
        const prints = all.filter(x => x.prints?.last).sort((a, b) => b.prints.last.date - a.prints.last.date);
        sec.history.replaceChildren(prints.length ? h('table', { class: 'grid-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'File'), h('th', {}, 'Result'), h('th', {}, 'Took'), h('th', {}, 'All-time ✓ / ✗'))),
          h('tbody', {}, prints.slice(0, 20).map(x => h('tr', {}, h('td', {}, fmtWhen(x.prints.last.date)), h('td', {}, x.display || x.name),
            h('td', {}, x.prints.last.success ? '✅ finished' : '❌ stopped or failed'), h('td', {}, fmtDur(x.prints.last.printTime)),
            h('td', {}, `${x.prints.success || 0} / ${x.prints.failure || 0}`)))))
          : h('p', { class: 'muted' }, 'No finished or stopped prints yet.'));
        all.sort((a, b) => (b.date || 0) - (a.date || 0));
        sec.files.replaceChildren(
          filesData?.free != null ? h('p', { class: 'muted small' }, `Space left on the Pi: ${fmtSize(filesData.free)}${filesData.total ? ' of ' + fmtSize(filesData.total) : ''}`) : '',
          all.length ? h('table', { class: 'grid-table' },
            h('thead', {}, h('tr', {}, h('th', {}, 'File'), h('th', {}, 'Size'), h('th', {}, 'Uploaded'), h('th', {}, 'Est. time'), h('th', {}, 'Plastic'))),
            h('tbody', {}, all.slice(0, 40).map(x => { const fl2 = x.gcodeAnalysis?.filament?.tool0; return h('tr', {}, h('td', {}, x.display || x.name), h('td', {}, fmtSize(x.size)), h('td', {}, fmtWhen(x.date)), h('td', {}, fmtDur(x.gcodeAnalysis?.estimatedPrintTime)), h('td', {}, fl2 ? (fl2.length / 1000).toFixed(1) + ' m' : '–')); })))
            : h('p', { class: 'muted' }, 'No files on the Pi yet.'));
      }
      // ---- system (once a minute) ----
      if (force || now - last.system > 60) {
        last.system = now;
        const [v, pi] = await Promise.all([OP.version(op).catch(() => null), OP.get(op, '/api/plugin/pi_support').catch(() => null)]);
        const th = pi?.throttle_state;
        const power = th == null ? null : th.current_undervoltage ? h('b', { class: 'bad' }, '⚡ Not enough power right now! Use the official Pi power supply.')
          : th.past_undervoltage ? 'Power dipped too low at some point since the Pi started (check the power supply)' : '✅ Power OK';
        sec.system.replaceChildren(table([row('OctoPrint', v ? `${v.server} (API ${v.api})` : '–'), row('Raspberry Pi', pi?.model), row('Power', power),
          th ? row('Slowed down by heat or power', th.current_throttled || th.current_capped ? h('b', { class: 'bad' }, 'Yes, right now') : th.past_throttled || th.past_capped ? 'Earlier, not now' : 'No') : '']));
      }
    } catch (e) {
      sec.job.replaceChildren(h('p', { class: 'muted' }, 'Can’t read the details: ' + e.message));
    }
  }
  return { el, refresh };
}
