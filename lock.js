// Candado: solo se bloquea al tocar 🔒 y solo se abre con la contraseña
(() => {
  const $ = id => document.getElementById(id);
  const mem = {};
  const get = k => { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } };
  const set = (k, v) => { mem[k] = v; try { localStorage.setItem(k, v); } catch {} };
  const read = () => { try { return JSON.parse(get('clave')); } catch { return null; } };
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  async function hash(pass, salt) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 200000, hash: 'SHA-256' }, k, 256));
  }
  const isLocked = () => get('bloqueada') === '1' && !!read();
  let mode = 'enter';

  const behind = on => { for (const id of ['app', 'login']) $(id).inert = on; };
  function show(m) {
    mode = m;
    $('modal').querySelectorAll('video,audio').forEach(x => x.pause());
    $('modal').hidden = true;
    behind(true);
    $('lock').hidden = false;
    $('lockTitle').textContent = { new: 'Crea tu contraseña', old: 'Escribe tu contraseña actual', enter: 'App bloqueada' }[m];
    $('p1').value = $('p2').value = '';
    $('p2').hidden = m !== 'new';
    $('lockOk').textContent = m === 'enter' ? '🔓 Desbloquear' : 'Continuar';
    $('lockCancel').hidden = isLocked();
    $('lockChange').hidden = m !== 'enter';
    $('lockMsg').textContent = '';
    $('p1').focus();
  }
  function hide() { $('lock').hidden = true; behind(false); window.unlock(); }
  const lockNow = () => { set('bloqueada', '1'); show('enter'); };

  let then = null; // qué hacer al terminar de crear la contraseña
  $('lockForm').onsubmit = async e => {
    e.preventDefault();
    const p = $('p1').value;
    if (mode === 'new') {
      if (p.length < 4) return $('lockMsg').textContent = 'Usa mínimo 4 caracteres';
      if (p !== $('p2').value) return $('lockMsg').textContent = 'Las contraseñas no coinciden';
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
      set('clave', JSON.stringify({ salt, hash: await hash(p, salt) }));
      return then ? then() : hide();
    }
    const s = read();
    if (await hash(p, s.salt) !== s.hash) { $('p1').value = ''; return $('lockMsg').textContent = 'Contraseña incorrecta'; }
    if (mode === 'old') { then = null; return show('new'); }
    set('bloqueada', '0');
    hide();
  };

  for (const b of document.querySelectorAll('.lockBtn')) b.onclick = () => {
    if (read()) return lockNow();
    then = lockNow;
    show('new');
  };
  $('lockCancel').onclick = hide;
  $('lockChange').onclick = () => show('old');
  if ($('changePass')) $('changePass').onclick = () => { then = null; show(read() ? 'old' : 'new'); };

  async function quit() {
    try { await fetch('salir', { method: 'POST' }); } catch {}
    window.close();
    setTimeout(() => document.body.textContent = 'App cerrada. Ya puedes cerrar esta ventana.', 500);
  }
  for (const b of document.querySelectorAll('.quit')) b.onclick = quit;
  // Si hay dos ventanas abiertas, se bloquean juntas
  addEventListener('storage', e => { if (e.key === 'bloqueada') isLocked() ? show('enter') : hide(); });

  if (isLocked()) show('enter'); else window.unlock();
})();
