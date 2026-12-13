const API = 'https://www.googleapis.com/drive/v3';
const UP = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
const FIELDS = 'id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,parents,trashed';
const $ = id => document.getElementById(id);
const store = {
  get(k, s = localStorage) { try { return s.getItem(k); } catch { return null; } },
  set(k, v, s = localStorage) { try { s.setItem(k, v); } catch {} },
  del(k, s = localStorage) { try { s.removeItem(k); } catch {} }
};

let token = null, tokenClient = null, clientUsed = null;
let path = [{ id: 'root', name: 'Mi unidad' }];
let pageToken = null, loadSeq = 0;
let grid = store.get('grid-android') !== '0';

/* ---------- utilidades ---------- */
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(Boolean));
  return n;
}
let toastTimer;
function toast(msg, ms = 3000) {
  $('toast').textContent = msg; $('toast').hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => $('toast').hidden = true, ms);
}
const fmtSize = b => {
  if (b === undefined) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0; b = +b;
  while (b >= 1024 && i < 4) { b /= 1024; i++; }
  return b.toFixed(i ? 1 : 0) + ' ' + u[i];
};
const icon = m => m === FOLDER ? '📁' : m.startsWith('image/') ? '🖼️' : m.startsWith('video/') ? '🎬'
  : m.startsWith('audio/') ? '🎵' : m === 'application/pdf' ? '📕' : m.includes('zip') || m.includes('rar') ? '🗜️'
  : m.includes('android.package') ? '📦' : m.includes('spreadsheet') || m.includes('excel') ? '📊' : '📄';
const esc = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/* ---------- sesión ---------- */
function connect() {
  const cid = $('cid').value.trim();
  if (!cid.endsWith('.apps.googleusercontent.com')) return toast('El ID debe terminar en .apps.googleusercontent.com', 5000);
  if (!window.google?.accounts) return toast('Google aún está cargando, intenta otra vez');
  store.set('cid', cid);
  if (!tokenClient || clientUsed !== cid) {
    clientUsed = cid;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: cid,
      scope: 'https://www.googleapis.com/auth/drive',
      callback: r => {
        if (r.error) return toast('No se pudo conectar: ' + r.error, 5000);
        token = r.access_token;
        store.set('token', JSON.stringify({ t: token, exp: Date.now() + (r.expires_in - 60) * 1000 }), sessionStorage);
        showApp();
      },
      error_callback: e => toast('No se pudo abrir Google: ' + e.type, 5000)
    });
  }
  tokenClient.requestAccessToken();
}
function showApp() { $('login').hidden = true; $('app').hidden = false; load(); quota(); }
function showLogin() {
  token = null; store.del('token', sessionStorage);
  $('app').hidden = true; $('login').hidden = false; closeModal();
}

async function api(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + token, ...opt.headers } });
  if (r.status === 401) { showLogin(); throw new Error('La sesión venció, vuelve a conectar'); }
  if (!r.ok) {
    let m = 'Error ' + r.status;
    try { m = (await r.json()).error.message; } catch {}
    throw new Error(m);
  }
  return r;
}
const json = (url, method, body) => api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { toast('⚠️ ' + e.message, 6000); } };

/* ---------- listado ---------- */
function query() {
  const s = $('section').value, q = $('q').value.trim();
  const p = [s === 'trash' ? 'trashed=true' : 'trashed=false'];
  if (q) p.push(`name contains '${esc(q)}'`);
  if (['image', 'video', 'audio'].includes(s)) p.push(`mimeType contains '${s}/'`);
  if (s === 'recent') p.push(`mimeType != '${FOLDER}'`);
  if (s === 'drive' && !q) p.push(`'${path.at(-1).id}' in parents`);
  return p.join(' and ');
}

const load = run(async (more = false) => {
  const seq = ++loadSeq;
  if (!more) { pageToken = null; $('list').replaceChildren(el('div', { className: 'empty', textContent: 'Cargando…' })); $('moreBtn').hidden = true; }
  const s = $('section').value;
  chips();
  const u = new URL(API + '/files');
  u.search = new URLSearchParams({
    q: query(), pageSize: 100, fields: `nextPageToken,files(${FIELDS})`,
    orderBy: s === 'recent' ? 'modifiedTime desc' : $('sort').value,
    ...(pageToken ? { pageToken } : {})
  });
  const data = await (await api(u)).json();
  if (seq !== loadSeq) return;
  if (!more) $('list').replaceChildren();
  pageToken = data.nextPageToken || null;
  data.files.forEach(f => $('list').append(card(f)));
  if (!$('list').children.length) $('list').append(el('div', { className: 'empty', textContent: 'No hay archivos aquí' }));
  $('moreBtn').hidden = !pageToken;
  crumbs();
});

function card(f) {
  const ico = el('div', { className: 'ico' });
  if (f.thumbnailLink) {
    const img = el('img', { src: f.thumbnailLink, referrerPolicy: 'no-referrer', alt: '' });
    img.onerror = () => ico.textContent = icon(f.mimeType);
    ico.append(img);
  } else ico.textContent = icon(f.mimeType);
  const meta = [fmtSize(f.size), new Date(f.modifiedTime).toLocaleDateString('es-CO')].filter(Boolean).join(' · ');
  const more = el('button', { className: 'more', textContent: '⋮', title: 'Opciones' });
  more.onclick = e => { e.stopPropagation(); menu(f); };
  const item = el('div', { className: 'item' }, ico,
    el('div', { className: 'info' }, el('div', { className: 'name', textContent: f.name, title: f.name }), el('div', { className: 'meta', textContent: meta })), more);
  item.onclick = () => open(f);
  decorate(item, f);
  item.oncontextmenu = e => { e.preventDefault(); menu(f); }; // mantener presionado
  return item;
}

function crumbs() {
  const c = $('crumbs'); c.replaceChildren();
  if ($('section').value !== 'drive' || $('q').value.trim()) return;
  path.forEach((p, i) => {
    const a = el('a', { textContent: p.name });
    a.onclick = () => { path = path.slice(0, i + 1); load(); };
    if (i) c.append(' › ');
    c.append(a);
  });
}

const quota = run(async () => {
  const { storageQuota: q } = await (await api(API + '/about?fields=storageQuota')).json();
  $('fill').style.width = q.limit ? Math.max(2, q.usage / q.limit * 100) + '%' : '0';
  $('quota').textContent = `Usado: ${fmtSize(q.usage)}${q.limit ? ' de ' + fmtSize(q.limit) : ''}`;
});

/* ---------- presentación ---------- */
const FOLDER_COLORS = ['#fbbf24', '#f472b6', '#34d399', '#60a5fa', '#c084fc', '#fb923c'];
const tint = m => m.startsWith('image/') ? '#ec4899' : m.startsWith('video/') ? '#f97316' : m.startsWith('audio/') ? '#10b981'
  : m === 'application/pdf' ? '#ef4444' : m.startsWith('text/') ? '#38bdf8' : '#a78bfa';
function decorate(item, f) {
  let c = tint(f.mimeType);
  if (f.mimeType === FOLDER) {
    c = FOLDER_COLORS[[...f.name].reduce((s, ch) => s + ch.charCodeAt(0), 0) % FOLDER_COLORS.length];
    item.querySelector('.ico').innerHTML = `<svg viewBox="0 0 64 64"><path fill="${c}" opacity=".7" d="M6 14a5 5 0 0 1 5-5h13l7 8h22a5 5 0 0 1 5 5v8H6z"/><rect x="6" y="22" width="52" height="33" rx="6" fill="${c}"/><rect x="12" y="28" width="24" height="4" rx="2" fill="#fff" opacity=".45"/></svg>`;
  }
  item.style.setProperty('--c', c);
}
const chips = () => document.querySelectorAll('#chips button').forEach(b => b.classList.toggle('on', b.dataset.s === $('section').value));
document.querySelectorAll('#chips button').forEach(b => b.onclick = () => { $('section').value = b.dataset.s; $('section').onchange(); });
const hour = new Date().getHours();
$('hello').textContent = hour < 12 ? '¡Buenos días!' : hour < 19 ? '¡Buenas tardes!' : '¡Buenas noches!';

/* ---------- ventanas ---------- */
let blobUrl = null;
function modal(wide, ...nodes) {
  $('box').className = 'box' + (wide ? ' wide' : '');
  $('box').replaceChildren(...nodes.filter(Boolean));
  $('modal').hidden = false;
}
function closeModal() {
  $('modal').hidden = true; $('box').replaceChildren();
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
}
const btn = (text, fn, cls = '') => el('button', { textContent: text, className: cls, onclick: run(fn) });

function menu(f) {
  const isDir = f.mimeType === FOLDER;
  if (f.trashed) return modal(false, el('h3', { textContent: f.name }),
    btn('♻️ Restaurar', () => patch(f, { trashed: false }, 'Restaurado')),
    btn('❌ Borrar para siempre', async () => {
      if (!confirm(`¿Borrar "${f.name}" para siempre? No se puede recuperar.`)) return;
      await api(`${API}/files/${f.id}`, { method: 'DELETE' });
      done('Borrado');
    }),
    btn('Cancelar', closeModal));
  modal(false, el('h3', { textContent: f.name }),
    btn('👁️ Abrir', () => { closeModal(); open(f); }),
    !isDir && btn('⬇️ Descargar', () => download(f)),
    btn('✏️ Renombrar', async () => {
      const n = prompt('Nuevo nombre:', f.name)?.trim();
      if (n && n !== f.name) await patch(f, { name: n }, 'Renombrado');
    }),
    btn('📂 Mover a…', () => movePicker(f)),
    !isDir && btn('📄 Hacer copia', async () => {
      await json(`${API}/files/${f.id}/copy`, 'POST', { name: 'Copia de ' + f.name });
      done('Copia creada');
    }),
    f.webViewLink && btn('🔗 Copiar enlace', async () => { await navigator.clipboard.writeText(f.webViewLink); toast('Enlace copiado'); closeModal(); }),
    btn('🗑️ Enviar a la papelera', () => patch(f, { trashed: true }, 'Enviado a la papelera')),
    btn('Cancelar', closeModal));
}
function done(msg) { closeModal(); toast(msg); load(); quota(); }
async function patch(f, body, msg) { await json(`${API}/files/${f.id}`, 'PATCH', body); done(msg); }

async function movePicker(f, trail = [{ id: 'root', name: 'Mi unidad' }]) {
  const here = trail.at(-1);
  const u = new URL(API + '/files');
  u.search = new URLSearchParams({ q: `'${here.id}' in parents and mimeType='${FOLDER}' and trashed=false`, orderBy: 'name_natural', pageSize: 1000, fields: 'files(id,name)' });
  const { files } = await (await api(u)).json();
  modal(false, el('h3', { textContent: `Mover "${f.name}" a: ${here.name}` }),
    trail.length > 1 && btn('⬅️ Atrás', () => movePicker(f, trail.slice(0, -1))),
    ...files.filter(d => d.id !== f.id).map(d => btn('📁 ' + d.name, () => movePicker(f, [...trail, d]))),
    btn('✅ Mover aquí', async () => {
      const p = new URLSearchParams({ addParents: here.id, removeParents: (f.parents || []).join(',') });
      await json(`${API}/files/${f.id}?${p}`, 'PATCH', {});
      done('Movido');
    }, 'pri'),
    btn('Cancelar', closeModal));
}

/* ---------- abrir y descargar ---------- */
const getBlob = async f => (await api(`${API}/files/${f.id}?alt=media`)).blob();
const external = f => window.open(f.webViewLink, '_blank', 'noopener');

const open = run(async f => {
  if (f.mimeType === FOLDER) {
    if (f.trashed) return menu(f);
    if ($('section').value !== 'drive' || $('q').value.trim()) path = [{ id: 'root', name: 'Mi unidad' }];
    $('section').value = 'drive'; $('q').value = '';
    path.push({ id: f.id, name: f.name });
    return load();
  }
  const m = f.mimeType;
  const kind = m.startsWith('image/') ? 'img' : m.startsWith('video/') ? 'video' : m.startsWith('audio/') ? 'audio'
    : m === 'application/pdf' && navigator.pdfViewerEnabled ? 'iframe' : (m.startsWith('text/') || m === 'application/json') ? 'pre' : null;
  if (!kind || +f.size > 80 * 1048576) return external(f);
  const title = el('h3', { textContent: f.name });
  modal(true, title, el('p', { textContent: 'Cargando…' }), btn('Cerrar', closeModal));
  const blob = await getBlob(f);
  if ($('modal').hidden || !title.isConnected) return;
  let view;
  if (kind === 'pre') view = el('pre', { textContent: (await blob.slice(0, 200000).text()), style: 'white-space:pre-wrap;overflow:auto' });
  else {
    blobUrl = URL.createObjectURL(kind === 'iframe' ? new Blob([blob], { type: 'application/pdf' }) : blob);
    view = el(kind, { src: blobUrl });
    if (kind === 'video' || kind === 'audio') { view.controls = true; view.autoplay = true; }
  }
  modal(true, title, view, btn('⬇️ Descargar', () => download(f)), btn('Cerrar', closeModal));
});

async function download(f) {
  if (f.mimeType.startsWith('application/vnd.google-apps') || +f.size > 300 * 1048576) return external(f);
  toast('Descargando…', 0);
  const url = URL.createObjectURL(await getBlob(f));
  el('a', { href: url, download: f.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('Descarga lista');
}

/* ---------- subir y crear ---------- */
const currentFolder = () => $('section').value === 'drive' && !$('q').value.trim() ? path.at(-1).id : 'root';

function putFile(url, file, onProgress) {
  return new Promise((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.upload.onprogress = e => e.lengthComputable && onProgress(Math.round(e.loaded / e.total * 100));
    x.onload = () => x.status < 300 ? ok() : fail(new Error('Falló la subida (' + x.status + ')'));
    x.onerror = () => fail(new Error('Se perdió la conexión al subir'));
    x.send(file);
  });
}

const upload = run(async files => {
  const list = [...files], parent = currentFolder();
  let i = 0;
  for (const file of list) {
    i++;
    const label = `Subiendo ${i}/${list.length}: ${file.name}`;
    toast(label, 0);
    const r = await json(UP + '/files?uploadType=resumable', 'POST', { name: file.name, parents: [parent] });
    await putFile(r.headers.get('Location'), file, p => toast(`${label} (${p}%)`, 0));
  }
  if (list.length) done(`✅ ${list.length} archivo(s) subido(s)`);
});

const newFolder = run(async () => {
  const name = prompt('Nombre de la carpeta:')?.trim();
  if (!name) return;
  await json(API + '/files', 'POST', { name, mimeType: FOLDER, parents: [currentFolder()] });
  done('Carpeta creada');
});

/* ---------- eventos ---------- */
function applyView() { $('list').className = grid ? 'grid' : ''; $('view').textContent = grid ? '☰' : '▦'; }
$('connect').onclick = connect;
$('cid').value = store.get('cid') || '';
$('origin').textContent = location.origin;
$('refresh').onclick = () => { load(); quota(); };
$('view').onclick = () => { grid = !grid; store.set('grid-android', grid ? '1' : '0'); applyView(); };
$('logout').onclick = () => { if (token) window.google?.accounts.oauth2.revoke(token); path = path.slice(0, 1); showLogin(); };
$('section').onchange = () => { path = path.slice(0, 1); $('q').value = ''; load(); };
$('sort').onchange = () => load();
let searchTimer;
$('q').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(load, 400); };
$('moreBtn').onclick = () => load(true);
$('upload').onclick = () => $('fileInput').click();
$('camera').onclick = () => $('camInput').click();
$('newFolder').onclick = newFolder;
for (const id of ['fileInput', 'camInput']) $(id).onchange = e => { upload([...e.target.files]); e.target.value = ''; };
$('modal').onclick = e => { if (e.target === $('modal')) closeModal(); };
addEventListener('keydown', e => e.key === 'Escape' && closeModal());
addEventListener('dragover', e => { e.preventDefault(); if (token) $('drop').hidden = false; });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true; });
addEventListener('drop', e => { e.preventDefault(); $('drop').hidden = true; if (token && !$('app').inert) upload(e.dataTransfer.files); });
// Al volver a la app se sincroniza con lo que se cambió en el otro equipo
document.addEventListener('visibilitychange', () => { if (!document.hidden && token && $('modal').hidden) load(); });

applyView();
window.unlock = () => {
  if (token) return;
  try {
    const s = JSON.parse(store.get('token', sessionStorage));
    if (s && s.exp > Date.now()) { token = s.t; showApp(); }
  } catch {}
};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

// El botón Atrás del celular cierra ventanas y sube de carpeta
addEventListener('click', () => { if (!history.state) history.pushState(1, ''); }, true);
addEventListener('popstate', () => {
  if (!$('modal').hidden) closeModal();
  else if (token && path.length > 1) { path.pop(); load(); }
  else return;
  history.pushState(1, '');
});
