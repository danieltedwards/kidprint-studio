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
  if (!r.ok) { let why = ''; try { why = (await r.json()).error || ''; } catch { /* not JSON */ } throw new Error(`OctoPrint said ${r.status} ${r.statusText}${why ? ' (' + why + ')' : ''}`); }
  const t = await r.text(); return t ? JSON.parse(t) : {};
}
export const version = (cfg) => call(cfg, '/api/version');
export const printer = (cfg) => call(cfg, '/api/printer');
export const job = (cfg) => call(cfg, '/api/job');
export const connection = (cfg) => call(cfg, '/api/connection');
export const connect = (cfg) => call(cfg, '/api/connection', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'connect', autoconnect: true }) });
export const cancel = (cfg) => call(cfg, '/api/job', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'cancel' }) });
export const pause = (cfg) => call(cfg, '/api/job', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'pause', action: 'toggle' }) });
export async function upload(cfg, name, gcode, startPrint) {
  const fd = new FormData();
  fd.append('file', new Blob([gcode], { type: 'text/plain' }), name);
  fd.append('select', 'true');
  fd.append('print', startPrint ? 'true' : 'false');
  return call(cfg, '/api/files/local', { method: 'POST', body: fd });
}
export const webcamUrl = (cfg) => base(cfg) + '/webcam/?action=stream';
