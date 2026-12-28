// Talks to OctoPrint on the Raspberry Pi. Needs the Pi's address and an API key
// (OctoPrint > Settings > Application Keys), and "Allow Cross Origin" turned on.
export function base(cfg) {
  let u = (cfg.url || '').trim().replace(/\/+$/, '');
  if (!u && /\/plugin\/kidprint/.test(location.pathname)) u = location.origin;
  if (u && !/^https?:\/\//.test(u)) u = 'http://' + u;
  return u;
}
async function call(cfg, path, opts = {}) {
  // credentials: 'omit' - if a grown-up is logged in to OctoPrint in this browser, sending its login cookie
  // along with the API key makes OctoPrint reject the request ("CSRF validation failed", 400).
  const r = await fetch(base(cfg) + path, { ...opts, credentials: 'omit', headers: { 'X-Api-Key': cfg.apiKey, ...(opts.headers || {}) } });
  if (!r.ok) {
    let why = ''; try { why = (await r.json()).error || ''; } catch { /* not JSON */ }
    // OctoPrint answers a wrong key with 403, or with "CSRF validation failed" on uploads.
    if (r.status === 401 || r.status === 403 || /CSRF/i.test(why)) throw new Error('the OctoPrint API key didn\u2019t work. A grown-up can check it in ⚙ Grown-ups');
    throw new Error(`OctoPrint said ${r.status} ${r.statusText}${why ? ' (' + why + ')' : ''}`);
  }
  const t = await r.text(); return t ? JSON.parse(t) : {};
}
export const version = (cfg) => call(cfg, '/api/version');
export const printer = (cfg) => call(cfg, '/api/printer');
export const job = (cfg) => call(cfg, '/api/job');
export const connection = (cfg) => call(cfg, '/api/connection');
export const connect = (cfg) => call(cfg, '/api/connection', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'connect', autoconnect: true }) });
export const cancel = (cfg) => call(cfg, '/api/job', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'cancel' }) });
export const pause = (cfg) => call(cfg, '/api/job', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'pause', action: 'toggle' }) });
// Connect to the printer if OctoPrint isn't connected yet (otherwise "print" is quietly ignored).
export async function ensureReady(cfg) {
  let st = (await connection(cfg)).current?.state || '';
  if (/Printing|Paused|Pausing|Cancelling/i.test(st)) throw new Error('the printer is busy with another print');
  if (/Operational/i.test(st)) return true;
  await connect(cfg);
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 1000));
    st = (await connection(cfg)).current?.state || '';
    if (/Operational/i.test(st)) return true;
    if (/Error|Offline after error/i.test(st)) break;
  }
  return false; // upload anyway; the caller sees effectivePrint === false
}
export async function upload(cfg, name, gcode, startPrint) {
  if (startPrint) await ensureReady(cfg);
  const fd = new FormData();
  fd.append('file', new Blob([gcode], { type: 'text/plain' }), name);
  fd.append('select', 'true');
  fd.append('print', startPrint ? 'true' : 'false');
  return call(cfg, '/api/files/local', { method: 'POST', body: fd });
}
export const webcamUrl = (cfg) => base(cfg) + '/webcam/?action=stream';
// Read-only extras for the grown-up details panel.
export const get = (cfg, path) => call(cfg, path);
export async function fileBytes(cfg, path) {
  const r = await fetch(base(cfg) + '/downloads/files/local/' + path.split('/').map(encodeURIComponent).join('/'), { credentials: 'omit', headers: { 'X-Api-Key': cfg.apiKey } });
  if (!r.ok) throw new Error('download ' + r.status);
  return new Uint8Array(await r.arrayBuffer());
}
