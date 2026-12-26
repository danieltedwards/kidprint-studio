// Saves projects in the browser (IndexedDB). When the app is opened from the
// Raspberry Pi (OctoPrint plugin) and has an API key, every project is also
// copied to the Pi, so nothing is lost if the iPad clears its browser data.
const DB = 'kidprint', VER = 1;
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('meshes'); d.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode); const s = t.objectStore(store);
    const req = fn(s); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error);
  });
}
const local = {
  list: () => tx('projects', 'readonly', s => s.getAll()),
  get: (id) => tx('projects', 'readonly', s => s.get(id)),
  put: (p) => tx('projects', 'readwrite', s => s.put(p)),
  del: (id) => tx('projects', 'readwrite', s => s.delete(id)),
};
export const getKV = (k) => tx('kv', 'readonly', s => s.get(k));
export const setKV = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));

// ---- the Pi ----
export const onPi = /\/plugin\/kidprint\/?/.test(location.pathname) && location.protocol.startsWith('http');
const piBase = () => location.origin + location.pathname.replace(/\/plugin\/kidprint\/?.*$/, '/plugin/kidprint');
async function piKey() { const op = await getKV('octoprint'); return op && op.apiKey; }
async function pi(path, opts = {}) {
  const key = await piKey(); if (!onPi || !key) return null;
  const r = await fetch(piBase() + path, { ...opts, credentials: 'omit', headers: { 'X-Api-Key': key, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (!r.ok) throw new Error('Pi said ' + r.status);
  return r.json();
}
export const piSyncReady = async () => onPi && !!(await piKey());
export let lastSync = { ok: null, when: 0 };

export async function listProjects() {
  let mine = await local.list();
  try {
    const remote = await pi('/data/projects');
    if (remote) {
      const byId = new Map(mine.map(p => [p.id, p]));
      for (const r of remote) { const l = byId.get(r.id); if (!l || (r.updated || 0) > (l.updated || 0)) { await local.put(r); byId.set(r.id, r); } }
      const remoteIds = new Map(remote.map(r => [r.id, r.updated || 0]));
      for (const l of byId.values()) if (!remoteIds.has(l.id) || remoteIds.get(l.id) < (l.updated || 0)) await pi('/data/projects/' + l.id, { method: 'PUT', body: JSON.stringify(l) });
      mine = [...byId.values()]; lastSync = { ok: true, when: Date.now() };
    }
  } catch (e) { console.warn('Pi sync failed', e); lastSync = { ok: false, when: Date.now() }; }
  return mine.sort((a, b) => b.updated - a.updated);
}
export const getProject = (id) => local.get(id);
export async function saveProject(p) {
  p.updated = Date.now(); await local.put(p);
  pi('/data/projects/' + p.id, { method: 'PUT', body: JSON.stringify(p) }).catch(e => console.warn('Pi save failed', e));
}
export async function deleteProject(id) {
  await local.del(id);
  pi('/data/projects/' + id, { method: 'DELETE' }).catch(() => {});
}
export async function getMesh(id) {
  const m = await tx('meshes', 'readonly', s => s.get(id));
  if (m) return m;
  try {
    const r = await pi('/data/meshes/' + id);
    if (r) { const mm = { verts: new Float32Array(r.verts), tris: new Uint32Array(r.tris) }; await tx('meshes', 'readwrite', s => s.put(mm, id)); return mm; }
  } catch (e) { /* not on the Pi */ }
  return undefined;
}
export async function saveMesh(id, m) {
  await tx('meshes', 'readwrite', s => s.put(m, id));
  pi('/data/meshes/' + id, { method: 'PUT', body: JSON.stringify({ verts: Array.from(m.verts), tris: Array.from(m.tris) }) }).catch(e => console.warn('Pi mesh save failed', e));
}
