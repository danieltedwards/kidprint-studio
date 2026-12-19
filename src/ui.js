// Tiny DOM helpers.
export function h(tag, attrs = {}, ...kids) {
  const el = typeof tag === 'string' ? document.createElement(tag) : tag;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);

let toastTimer;
export function toast(msg, kind = '') {
  let t = $('#toast');
  if (!t) { t = h('div', { id: 'toast' }); document.body.append(t); }
  t.className = 'show ' + kind; t.textContent = msg;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), 3200);
}

export function download(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function modal(title, body, buttons = [{ label: 'OK' }]) {
  return new Promise((res) => {
    const close = (v) => { bg.remove(); res(v); };
    const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && close(null) },
      h('div', { class: 'modal' }, h('h2', {}, title), body,
        h('div', { class: 'row end' }, buttons.map(b => h('button', { class: b.class || 'btn', onclick: () => close(b.value ?? b.label) }, b.label)))));
    document.body.append(bg);
    const inp = bg.querySelector('input'); if (inp) { inp.focus(); inp.select?.(); }
  });
}

export async function ask(title, label, value = '') {
  const inp = h('input', { class: 'input', value });
  const r = await modal(title, h('label', { class: 'field' }, label, inp), [{ label: 'Cancel', class: 'btn ghost', value: null }, { label: 'OK', class: 'btn', value: 'ok' }]);
  return r === 'ok' ? inp.value : null;
}

export const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const safeName = (s) => (s || 'design').replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '_').slice(0, 40) || 'design';
