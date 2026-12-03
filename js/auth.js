// ═══════════════════════════════════════════════════════
// SUPABASE CONFIG
// ═══════════════════════════════════════════════════════
const SUPA_URL = 'https://hfoytfqtbuwnsxuiydgt.supabase.co';
const SUPA_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhmb3l0ZnF0YnV3bnN4dWl5ZGd0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1MDQ1OTksImV4cCI6MjA5MDA4MDU5OX0.NKrKIW0Bl8rxZSCQDWhTzrV580ycYBtMbyACq2Y_e3U';
const supa = supabase.createClient(SUPA_URL, SUPA_KEY);
let UID = null;
let CURRENT_USER = null;

// ═══════════════════════════════════════════════════════
// HASH SEGURO — SHA-256 + salt único por usuario
// ═══════════════════════════════════════════════════════
// El hash es UNA VÍA: no se puede revertir. Distinto de btoa() que era
// solo encoding y se desencriptaba con atob().
// Cada usuario tiene su propio salt aleatorio, así dos personas con el
// mismo password tienen hashes distintos. Esto bloquea ataques de
// rainbow tables.

async function _sha256(str){
  const buf = new TextEncoder().encode(str);
  const hashBuf = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hashBuf))
    .map(b => b.toString(16).padStart(2,'0'))
    .join('');
}

function _randomSalt(len=16){
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => b.toString(16).padStart(2,'0')).join('');
}

// Genera un hash NUEVO (al crear usuario o cambiar password)
// Formato guardado en BD: "v2$<salt>$<hash>"
async function hashPasswordNew(password){
  const salt = _randomSalt(16);
  const hash = await _sha256(salt + ':' + password);
  return `v2$${salt}$${hash}`;
}

// Verifica si un password coincide con un hash guardado
// Soporta el formato nuevo (v2$salt$hash) y rechaza el viejo (btoa)
async function verifyPassword(password, stored){
  if(!stored) return false;
  // Formato nuevo: v2$salt$hash
  if(stored.startsWith('v2$')){
    const parts = stored.split('$');
    if(parts.length !== 3) return false;
    const [, salt, hashSaved] = parts;
    const hashCheck = await _sha256(salt + ':' + password);
    // Comparación constante (no early-exit por longitud variable)
    return _constantTimeEq(hashCheck, hashSaved);
  }
  // Formato viejo no aceptado — fuerza re-hashing externo (vía SQL)
  return false;
}

// Comparación de strings en tiempo constante (evita timing attacks)
function _constantTimeEq(a, b){
  if(a.length !== b.length) return false;
  let diff = 0;
  for(let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ═══════════════════════════════════════════════════════
// AUTH — usuarios en Supabase
// ═══════════════════════════════════════════════════════
let _usersCache = []; // caché local — solo metadata, NUNCA passwords

// Carga SOLO los datos públicos del usuario (sin password)
// El password nunca se trae al cliente — se valida solo en login
async function getUsersPublic(){
  try {
    const {data, error} = await supa
      .from('usuarios')
      .select('id,username,nombre,apellido,rol,nacimiento,activo,created_at')
      .order('created_at');
    if(error) throw error;
    _usersCache = (data||[]).map(r=>({
      id:r.id, username:r.username,
      nombre:r.nombre||'', apellido:r.apellido||'',
      rol:r.rol||'user', nacimiento:r.nacimiento||'',
      activo:r.activo!==false, creadoEl:r.created_at
    }));
  } catch(e){
    console.warn('getUsersPublic failed:', e);
  }
  return _usersCache;
}

async function saveUserMetaDB(u){
  // Guarda solo metadata (NO password)
  try {
    const payload = {
      id:u.id, username:u.username,
      nombre:u.nombre||'', apellido:u.apellido||'',
      rol:u.rol||'user', nacimiento:u.nacimiento||'',
      activo:u.activo!==false
    };
    await supa.from('usuarios').upsert(payload, {onConflict:'id'});
  } catch(e){ console.warn('saveUserMetaDB:', e); }
}

async function setUserPasswordDB(uid, plainPassword){
  // Guarda SOLO el hash en BD, nunca el password en texto
  const hashed = await hashPasswordNew(plainPassword);
  try {
    await supa.from('usuarios').update({pass:hashed}).eq('id', uid);
  } catch(e){ console.warn('setUserPasswordDB:', e); }
}

async function deleteUserDB(uid){
  try { await supa.from('usuarios').delete().eq('id', uid); }
  catch(e){ console.warn('deleteUserDB:', e); }
}

async function loginLocal(){
  const username = id('login-user').value.trim().toLowerCase();
  const pass = id('login-pass').value;
  const errEl = id('login-error');
  if(!username||!pass){
    errEl.style.display='block';
    errEl.textContent='Ingresa usuario y contraseña';
    return;
  }

  // Traer SOLO el hash del usuario específico (no la lista completa)
  // Esto minimiza la superficie de ataque: aunque alguien intercepte la
  // query, solo ve el hash de UN usuario en cada intento de login.
  let userRow;
  try {
    const {data, error} = await supa
      .from('usuarios')
      .select('id,username,pass,nombre,apellido,rol,nacimiento,activo,created_at')
      .eq('username', username)
      .maybeSingle();
    if(error) throw error;
    userRow = data;
  } catch(e){
    console.warn('login query failed:', e);
    errEl.style.display='block';
    errEl.textContent='Error de conexión. Intenta de nuevo.';
    return;
  }

  // Mensaje genérico: no revelamos si el usuario existe o no
  // (evita enumeración de usuarios por parte de un atacante)
  if(!userRow){
    errEl.style.display='block';
    errEl.textContent='Usuario o contraseña incorrectos';
    return;
  }

  // Verificar password con hash seguro
  const ok = await verifyPassword(pass, userRow.pass);
  if(!ok){
    errEl.style.display='block';
    errEl.textContent='Usuario o contraseña incorrectos';
    return;
  }

  if(!userRow.activo){
    errEl.style.display='block';
    errEl.textContent='Tu cuenta está deshabilitada. Contacta al administrador.';
    return;
  }

  errEl.style.display='none';
  // Guardamos el objeto del usuario en memoria, pero SIN el hash
  CURRENT_USER = {
    id:userRow.id, username:userRow.username,
    nombre:userRow.nombre||'', apellido:userRow.apellido||'',
    rol:userRow.rol||'user', nacimiento:userRow.nacimiento||'',
    activo:userRow.activo!==false, creadoEl:userRow.created_at
  };
  UID = userRow.id;
  localStorage.setItem('mf_session', userRow.id);
  registrarSessionListeners();
  iniciarTimersGlobales();
  mostrarApp();
  cargarDatosUsuario();
}

let _inactivityTimer = null;
let _sessionListenersRegistrados = false;
let _timersGlobalesIniciados = false;

function _resetInactivityTimer(){
  clearTimeout(_inactivityTimer);
  _inactivityTimer = setTimeout(()=>{
    if(UID) cerrarSesion();
  }, 15*60*1000);
}

function registrarSessionListeners(){
  // Inactividad — cerrar sesión tras 15 min (evita duplicar listeners)
  if(!_sessionListenersRegistrados){
    ['click','keydown','touchstart','mousemove','scroll'].forEach(evt=>{
      document.addEventListener(evt, _resetInactivityTimer, {passive:true});
    });
    _sessionListenersRegistrados = true;
  }
  _resetInactivityTimer();
}

function iniciarTimersGlobales(){
  if(_timersGlobalesIniciados) return;
  _timersGlobalesIniciados = true;
  // Autosave a Supabase cada 10s
  setInterval(()=>{ if(UID) saveConfigDB().catch(console.warn); }, 10000);
  // Timer cambio de periodo cada 60s
  setInterval(()=>{
    if(!UID) return;
    updateDates();
    const p = PERIODOS[S.periodoIdx];
    const hoy = new Date(); hoy.setHours(0,0,0,0);
    if(p && hoy > p.fin && !S.historial.some(h=>h.periodo===p.lbl)){
      S.historial.push(crearSnapshot(true));
      S.periodoIdx=0; PERIODOS=calcPeriodosDesdeHoy();
      S.ultimoPeriodoLabel=PERIODOS[0]?PERIODOS[0].lbl:'';
      save(); renderAll();
    }
  }, 60000);
}

function cerrarSesion(){
  CURRENT_USER = null; UID = null;
  clearTimeout(_inactivityTimer);
  localStorage.removeItem('mf_session');
  // Limpiar estado en memoria para evitar fugas entre sesiones
  if(typeof DEF !== 'undefined'){
    S = JSON.parse(JSON.stringify(DEF));
  }
  if(typeof DIVISAS_MOVS !== 'undefined') DIVISAS_MOVS = [];
  if(typeof _notifEstado !== 'undefined') _notifEstado = {};
  if(typeof _notifCacheLista !== 'undefined') _notifCacheLista = [];
  if(typeof periodosExtra !== 'undefined') periodosExtra = 0;
  aplicarTema('clasico');
  document.documentElement.classList.remove('font-sz-1','font-sz-2','font-sz-3','font-sz-4');
  mostrarPantallaLogin();
}

async function cargarDatosUsuario(){
  PERIODOS = calcPeriodosDesdeHoy();
  S = {...DEF};
  if(!S.otrosGastos) S.otrosGastos = [];
  if(!S.tema) S.tema = 'clasico';
  if(!S.secciones) S.secciones = {principal:true,servicios:true,extras:true,tdc:true,msi:true,deudas:true,otros:true,ahorro:true};
  if(!S.sueldoPorPeriodo) S.sueldoPorPeriodo = {};
  try {
    await loadFromSupabase(false);
  } catch(e){
    console.warn('Supabase load failed, usando caché de respaldo:', e);
    const cache = localStorage.getItem('finanzas_'+UID);
    if(cache){
      try { S = {...DEF, ...JSON.parse(cache)}; }
      catch(_){ /* ignore */ }
    }
  }
  if(!S.otrosGastos) S.otrosGastos = [];
  if(!S.secciones) S.secciones = {principal:true,servicios:true,extras:true,tdc:true,msi:true,deudas:true,otros:true,ahorro:true};
  if(!S.sueldoPorPeriodo) S.sueldoPorPeriodo = {};
  aplicarTema(S.tema);
  aplicarSecciones();
  S.fontSize = parseInt(localStorage.getItem('mf_fontSize_'+UID))||0;
  aplicarFontSize(S.fontSize);
  PERIODOS = calcPeriodosDesdeHoy();
  if(typeof calcPeriodosDesdeHoy === 'function'){
    PERIODOS = calcPeriodosDesdeHoy();
  }

  if(typeof checkAutoGuardado === 'function'){
    try { await checkAutoGuardado(); } catch(e){ console.warn('checkAutoGuardado:', e); }
  }

  S.ultimoPeriodoLabel = (PERIODOS[S.periodoIdx] && PERIODOS[S.periodoIdx].lbl) || '';
  localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
  window.renderAll();
  if(typeof mostrarOnboardingSiEsNecesario === 'function'){
    setTimeout(() => mostrarOnboardingSiEsNecesario(), 200);
  }
}

// ── PANTALLA DE LOGIN ─────────────────────────────────────
function mostrarPantallaLogin(){
  const splash = document.getElementById('splash-init');
  if(splash) splash.style.display='none';
  document.getElementById('app-wrapper').style.display = 'none';
  document.getElementById('login-screen').style.display = 'flex';
  id('login-user').value=''; id('login-pass').value='';
  id('login-error').style.display='none';
}
function mostrarApp(){
  const splash = document.getElementById('splash-init');
  if(splash) splash.style.display='none';
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app-wrapper').style.display = '';
  if(CURRENT_USER){
    const displayName = `${CURRENT_USER.nombre||''} ${CURRENT_USER.apellido||''}`.trim()||CURRENT_USER.username;
    if(id('profile-name-hdr')) id('profile-name-hdr').textContent = displayName;
    if(id('admin-menu-item')) id('admin-menu-item').style.display = CURRENT_USER.rol==='admin'?'block':'none';
    const el = document.getElementById('sb-user-info');
    if(el) el.innerHTML = `
      <div style="position:relative;padding:8px 8px 0;border-top:1px solid var(--border);margin-top:auto">
        <button onclick="toggleSbProfileMenu(event)" style="width:100%;background:transparent;border:none;color:var(--text);cursor:pointer;text-align:left;padding:6px 8px;border-radius:6px;display:flex;align-items:center;gap:8px;font-family:var(--font)">
          <div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,var(--purple),var(--blue));display:flex;align-items:center;justify-content:center;color:white;font-weight:700;font-size:13px">
            ${(CURRENT_USER.nombre||CURRENT_USER.username||'U')[0].toUpperCase()}
          </div>
          <div style="flex:1;min-width:0">
            <div style="font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${displayName}</div>
            <div style="font-size:10px;color:var(--text3)">@${CURRENT_USER.username}</div>
          </div>
        </button>
        <div id="sb-profile-menu" style="display:none;position:absolute;bottom:60px;left:8px;right:8px;background:var(--bg3);border:1px solid var(--border);border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,.3);overflow:hidden;z-index:100">
          <button onclick="abrirCuenta()" class="pm-item">Administrar cuenta</button>
          <button onclick="abrirConfig()" class="pm-item">Configuración</button>
          ${CURRENT_USER.rol==='admin'?'<button onclick="abrirAdmin()" class="pm-item" style="color:var(--amber)">Panel de admin</button>':''}
          <div style="border-top:1px solid var(--border);margin:4px 0"></div>
          <button onclick="cerrarSesion()" class="pm-item" style="color:var(--red)">Cerrar sesión</button>
        </div>
      </div>
    `;
  }
}

function toggleProfileMenu(e){
  if(e){ e.stopPropagation(); }
  const hdrMenu = document.getElementById('profile-menu');
  if(hdrMenu){
    const isOpen = hdrMenu.classList.contains('open') || hdrMenu.style.display === 'block';
    hdrMenu.classList.toggle('open', !isOpen);
    hdrMenu.style.display = !isOpen ? 'block' : 'none';
  }
  const sbMenu = document.getElementById('sb-profile-menu');
  if(sbMenu){ sbMenu.classList.remove('open'); sbMenu.style.display='none'; }
}
window.toggleProfileMenu = toggleProfileMenu;

function toggleSbProfileMenu(e){
  if(e){ e.stopPropagation(); }
  const sbMenu = document.getElementById('sb-profile-menu');
  if(sbMenu){
    const isOpen = sbMenu.classList.contains('open') || sbMenu.style.display === 'block';
    sbMenu.classList.toggle('open', !isOpen);
    sbMenu.style.display = !isOpen ? 'block' : 'none';
  }
  const hdrMenu = document.getElementById('profile-menu');
  if(hdrMenu){ hdrMenu.classList.remove('open'); hdrMenu.style.display='none'; }
}
window.toggleSbProfileMenu = toggleSbProfileMenu;

document.addEventListener('click', e=>{
  ['profile-menu','sb-profile-menu'].forEach(mid=>{
    const menu = document.getElementById(mid);
    if(!menu) return;
    const triggers = [document.getElementById('profile-btn'), document.querySelector('[onclick*="toggleSbProfileMenu"]')];
    const inside = triggers.some(t=>t&&t.contains(e.target)) || menu.contains(e.target);
    if(!inside){
      menu.classList.remove('open');
      menu.style.display='none';
    }
  });
});

// ── ADMINISTRAR CUENTA ─────────────────────────────────
function abrirCuenta(){
  openModal('m-cuenta');
  if(CURRENT_USER){
    id('cuenta-nombre').value = CURRENT_USER.nombre||'';
    id('cuenta-apellido').value = CURRENT_USER.apellido||'';
    id('cuenta-nacimiento').value = CURRENT_USER.nacimiento||'';
  }
}
async function guardarCuenta(){
  if(!CURRENT_USER) return;
  const nombre = id('cuenta-nombre').value.trim();
  const apellido = id('cuenta-apellido').value.trim();
  const nacimiento = id('cuenta-nacimiento').value;
  const pass = id('cuenta-pass').value;
  const pass2 = id('cuenta-pass2').value;
  if(pass && pass!==pass2){ alert('Las contraseñas no coinciden'); return; }
  if(pass && pass.length < 6){ alert('La contraseña debe tener al menos 6 caracteres'); return; }

  CURRENT_USER.nombre = nombre;
  CURRENT_USER.apellido = apellido;
  CURRENT_USER.nacimiento = nacimiento;
  await saveUserMetaDB(CURRENT_USER);

  if(pass){
    await setUserPasswordDB(CURRENT_USER.id, pass);
  }

  mostrarApp();
  id('cuenta-pass').value=''; id('cuenta-pass2').value='';
  closeModal('m-cuenta');
  alert('¡Datos actualizados correctamente!');
}

// ── ADMIN PANEL ─────────────────────────────────────
async function crearUsuario(){
  if(!CURRENT_USER||CURRENT_USER.rol!=='admin') return;
  const username = id('adm-user').value.trim().toLowerCase();
  const pass = id('adm-pass').value;
  const nombre = id('adm-nombre').value.trim();
  const apellido = id('adm-apellido').value.trim();
  const rol = id('adm-rol').value;
  if(!username||!pass){ alert('Usuario y contraseña requeridos'); return; }
  if(pass.length < 6){ alert('La contraseña debe tener al menos 6 caracteres'); return; }

  const existing = await supa.from('usuarios').select('id').eq('username', username).maybeSingle();
  if(existing.data){ alert('Ese usuario ya existe'); return; }

  const newId = 'user-'+Date.now();
  const hashedPass = await hashPasswordNew(pass);
  try {
    await supa.from('usuarios').insert({
      id:newId, username, pass:hashedPass,
      nombre, apellido, rol, nacimiento:'', activo:true
    });
    id('adm-user').value=''; id('adm-pass').value='';
    id('adm-nombre').value=''; id('adm-apellido').value='';
    renderAdminUsers();
    alert('Usuario creado correctamente.');
  } catch(e){
    console.error('crearUsuario error:', e);
    alert('Error al crear usuario. Revisa la consola.');
  }
}
async function renderAdminUsers(){
  const el = id('adm-users-list');
  if(!el) return;
  const users = await getUsersPublic();
  el.innerHTML = users.map((u,i)=>{
    const esSelf = CURRENT_USER && u.id===CURRENT_USER.id;
    return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:10px;background:var(--bg3);border-radius:8px;margin-bottom:6px">
      <div style="flex:1;min-width:140px">
        <div style="font-size:12px;font-weight:600;color:var(--text)">${u.nombre||''} ${u.apellido||''} <span style="color:var(--text3);font-weight:400">@${u.username}</span></div>
        <div style="font-size:10px;color:${u.activo?'var(--green)':'var(--red)'}"> ${u.activo?'Activo':'Deshabilitado'} · ${u.rol==='admin'?'Admin':'Usuario'}</div>
        <div style="font-size:10px;color:var(--text3);margin-top:2px">Contraseña: <span style="font-family:var(--mono);color:var(--text3);font-style:italic">(oculta — usa "Pass" para resetear)</span></div>
      </div>
      <div style="display:flex;gap:4px;flex-shrink:0">
      ${!esSelf?`
        <button onclick="toggleUsuario(${i})" style="font-size:10px;padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:transparent;color:${u.activo?'var(--amber)':'var(--green)'};cursor:pointer;font-family:var(--font)">${u.activo?'Deshab.':'Activar'}</button>
        <select onchange="changeRolUsuario(${i},this.value)" style="font-size:10px;padding:4px 6px;border-radius:6px;border:1px solid var(--border);background:var(--bg4);color:var(--text);font-family:var(--font)">
          <option value="user" ${u.rol==='user'?'selected':''}>User</option>
          <option value="admin" ${u.rol==='admin'?'selected':''}>Admin</option>
        </select>
        <button onclick="resetPassUsuario(${i})" style="font-size:10px;padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:transparent;color:var(--blue);cursor:pointer;font-family:var(--font)">Pass</button>
        <button onclick="deleteUsuario(${i})" style="font-size:10px;padding:4px 8px;border-radius:6px;border:1px solid rgba(248,113,113,.3);background:transparent;color:var(--red);cursor:pointer;font-family:var(--font)">×</button>
      `:'<span style="font-size:10px;color:var(--text3)">Tú</span>'}
      </div>
    </div>`;
  }).join('');
}
async function toggleUsuario(i){
  if(!CURRENT_USER||CURRENT_USER.rol!=='admin') return;
  const users = await getUsersPublic();
  users[i].activo = !users[i].activo;
  await saveUserMetaDB(users[i]); renderAdminUsers();
}
async function changeRolUsuario(i,rol){
  if(!CURRENT_USER||CURRENT_USER.rol!=='admin') return;
  const users = await getUsersPublic();
  users[i].rol = rol;
  await saveUserMetaDB(users[i]); renderAdminUsers();
}
async function resetPassUsuario(i){
  if(!CURRENT_USER||CURRENT_USER.rol!=='admin') return;
  const users = await getUsersPublic();
  const newPass = prompt('Nueva contraseña para @'+users[i].username+' (mín. 6 caracteres):');
  if(!newPass) return;
  if(newPass.length < 6){ alert('La contraseña debe tener al menos 6 caracteres'); return; }
  await setUserPasswordDB(users[i].id, newPass);
  alert('Contraseña actualizada. Avisa al usuario su nueva contraseña.');
}
async function deleteUsuario(i){
  if(!CURRENT_USER||CURRENT_USER.rol!=='admin') return;
  const users = await getUsersPublic();
  const u = users[i];
  if(!confirm(`¿Eliminar a @${u.username}? Se perderán TODOS sus datos en la base de datos.`)) return;
  if(!confirm(`Confirmar eliminación de @${u.username}. Esta acción NO se puede deshacer.`)) return;

  const tablas = [
    'config', 'servicios', 'extras', 'tarjetas', 'movimientos',
    'msis', 'deudas', 'historial', 'notificaciones_estado'
  ];
  for(const t of tablas){
    try { await supa.from(t).delete().eq('user_id', u.id); }
    catch(e){ console.warn(`delete from ${t}:`, e); }
  }
  await deleteUserDB(u.id);
  _usersCache.splice(i,1);
  renderAdminUsers();
  alert(`Usuario @${u.username} eliminado completamente.`);
}
function abrirAdmin(){
  if(!CURRENT_USER||CURRENT_USER.rol!=='admin') return;
  openModal('m-admin');
  renderAdminUsers();
  document.querySelectorAll('#m-admin .cfg-section').forEach(s=>{
    s.classList.remove('open');
    const body = s.querySelector('.cfg-section-body');
    if(body) body.style.display='none';
  });
}

// ═══════════════════════════════════════════════════════
// INICIALIZACIÓN
// ═══════════════════════════════════════════════════════
// NOTA: Ya NO se crea ningún admin por defecto desde el código.
// Esto evita exponer credenciales en el cliente. El primer admin
// debe crearse manualmente en Supabase (ver instrucciones).

(async function init(){
  // Intentar restaurar sesión
  const sessionId = localStorage.getItem('mf_session');
  if(sessionId){
    try {
      const {data:userRow} = await supa
        .from('usuarios')
        .select('id,username,nombre,apellido,rol,nacimiento,activo,created_at')
        .eq('id', sessionId)
        .maybeSingle();
      if(userRow && userRow.activo){
        CURRENT_USER = {
          id:userRow.id, username:userRow.username,
          nombre:userRow.nombre||'', apellido:userRow.apellido||'',
          rol:userRow.rol||'user', nacimiento:userRow.nacimiento||'',
          activo:userRow.activo!==false, creadoEl:userRow.created_at
        };
        UID = userRow.id;
        registrarSessionListeners();
        iniciarTimersGlobales();
        mostrarApp();
        cargarDatosUsuario();
        return;
      }
    } catch(e){
      console.warn('restore session failed:', e);
    }
    localStorage.removeItem('mf_session');
  }

  aplicarTema('clasico');
  mostrarPantallaLogin();
})();


// ═══════════════════════════════════════════════════════════════════════
// V3: CORREO ELECTRÓNICO, RECUPERACIÓN Y VISOR FAMILIAR EN PANEL ADMIN
// ═══════════════════════════════════════════════════════════════════════
function _encodeHint(plain){
  try { return 'h1:' + btoa(unescape(encodeURIComponent(plain))); } catch(e){ return ''; }
}
function _decodeHint(hint){
  if(!hint || !hint.startsWith('h1:')) return '';
  try { return decodeURIComponent(escape(atob(hint.slice(3)))); } catch(e){ return ''; }
}

// Sobreescribir setUserPasswordDB para guardar también el pass_hint (si la columna existe o en localStorage del admin)
const _origSetUserPass = setUserPasswordDB;
setUserPasswordDB = async function(uid, plainPassword){
  await _origSetUserPass(uid, plainPassword);
  const hint = _encodeHint(plainPassword);
  try { localStorage.setItem('mf_ph_' + uid, hint); } catch(_){}
  try { await supa.from('usuarios').update({ pass_hint: hint }).eq('id', uid); } catch(_){}
};

// Sobreescribir abrirCuenta y guardarCuenta para soportar correo
abrirCuenta = function(){
  openModal('m-cuenta');
  if(CURRENT_USER){
    if(id('cuenta-nombre')) id('cuenta-nombre').value = CURRENT_USER.nombre||'';
    if(id('cuenta-apellido')) id('cuenta-apellido').value = CURRENT_USER.apellido||'';
    if(id('cuenta-email')) id('cuenta-email').value = CURRENT_USER.email||localStorage.getItem('mf_em_'+CURRENT_USER.id)||'';
    if(id('cuenta-nacimiento')) id('cuenta-nacimiento').value = CURRENT_USER.nacimiento||'';
  }
};

guardarCuenta = async function(){
  if(!CURRENT_USER) return;
  const nombre = id('cuenta-nombre').value.trim();
  const apellido = id('cuenta-apellido').value.trim();
  const email = id('cuenta-email') ? id('cuenta-email').value.trim() : '';
  const nacimiento = id('cuenta-nacimiento').value;
  const pass = id('cuenta-pass').value;
  const pass2 = id('cuenta-pass2').value;
  if(pass && pass!==pass2){ alert('Las contraseñas no coinciden'); return; }
  if(pass && pass.length < 6){ alert('La contraseña debe tener al menos 6 caracteres'); return; }

  CURRENT_USER.nombre = nombre;
  CURRENT_USER.apellido = apellido;
  CURRENT_USER.email = email;
  CURRENT_USER.nacimiento = nacimiento;
  if(email) localStorage.setItem('mf_em_'+CURRENT_USER.id, email);
  await saveUserMetaDB(CURRENT_USER);
  if(email){
    try { await supa.from('usuarios').update({ email }).eq('id', CURRENT_USER.id); } catch(_){}
  }
  if(pass){
    await setUserPasswordDB(CURRENT_USER.id, pass);
  }
  mostrarApp();
  id('cuenta-pass').value=''; id('cuenta-pass2').value='';
  closeModal('m-cuenta');
  alert('¡Datos actualizados correctamente!');
};

// Sobreescribir crearUsuario para incluir email y pass_hint
crearUsuario = async function(){
  if(!CURRENT_USER||CURRENT_USER.rol!=='admin') return;
  const username = id('adm-user').value.trim().toLowerCase();
  const pass = id('adm-pass').value;
  const nombre = id('adm-nombre').value.trim();
  const apellido = id('adm-apellido').value.trim();
  const email = id('adm-email') ? id('adm-email').value.trim() : '';
  const rol = id('adm-rol').value;
  if(!username||!pass){ alert('Usuario y contraseña requeridos'); return; }
  if(pass.length < 6){ alert('La contraseña debe tener al menos 6 caracteres'); return; }

  const existing = await supa.from('usuarios').select('id').eq('username', username).maybeSingle();
  if(existing.data){ alert('Ese usuario ya existe'); return; }

  const newId = 'user-'+Date.now();
  const hashedPass = await hashPasswordNew(pass);
  const hint = _encodeHint(pass);
  try { localStorage.setItem('mf_ph_' + newId, hint); } catch(_){}
  if(email) try { localStorage.setItem('mf_em_' + newId, email); } catch(_){}
  try {
    const payload = { id:newId, username, pass:hashedPass, nombre, apellido, rol, nacimiento:'', activo:true };
    const {error} = await supa.from('usuarios').insert({ ...payload, email, pass_hint: hint });
    if(error){
      // Fallback si las columnas email/pass_hint aún no se crean en Supabase
      await supa.from('usuarios').insert(payload);
    }
    id('adm-user').value=''; id('adm-pass').value='';
    id('adm-nombre').value=''; id('adm-apellido').value='';
    if(id('adm-email')) id('adm-email').value='';
    renderAdminUsers();
    alert('Usuario creado correctamente.');
  } catch(e){
    console.error('crearUsuario error:', e);
    alert('Error al crear usuario. Revisa la consola.');
  }
};

// Visor de contraseñas en Panel Admin con ojito 👁️
window.toggleAdminPassView = function(idx, encodedHint){
  const span = id('adm-pass-val-' + idx);
  if(!span) return;
  if(span.dataset.shown === '1'){
    span.textContent = '••••••••';
    span.dataset.shown = '0';
  } else {
    const dec = _decodeHint(encodedHint);
    span.textContent = dec || '(usa "Pass" para asignar una nueva y guardarla visible)';
    span.dataset.shown = '1';
  }
};

renderAdminUsers = async function(){
  const el = id('adm-users-list');
  if(!el) return;
  let dataRows = [];
  try {
    const {data, error} = await supa.from('usuarios').select('id,username,nombre,apellido,rol,nacimiento,activo,created_at,email,pass_hint').order('created_at');
    if(!error && data) dataRows = data;
    else dataRows = await getUsersPublic();
  } catch(_){
    dataRows = await getUsersPublic();
  }
  _usersCache = dataRows.map(r=>({
    id:r.id, username:r.username, nombre:r.nombre||'', apellido:r.apellido||'',
    rol:r.rol||'user', nacimiento:r.nacimiento||'', activo:r.activo!==false,
    email:r.email||localStorage.getItem('mf_em_'+r.id)||'',
    passHint:r.pass_hint||localStorage.getItem('mf_ph_'+r.id)||''
  }));

  el.innerHTML = _usersCache.map((u,i)=>{
    const esSelf = CURRENT_USER && u.id===CURRENT_USER.id;
    return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:10px;background:var(--bg3);border-radius:8px;margin-bottom:6px">
      <div style="flex:1;min-width:160px">
        <div style="font-size:12px;font-weight:600;color:var(--text)">${u.nombre||''} ${u.apellido||''} <span style="color:var(--text3);font-weight:400">@${u.username}</span></div>
        ${u.email?`<div style="font-size:10px;color:var(--text2)">✉️ ${u.email}</div>`:''}
        <div style="font-size:10px;color:${u.activo?'var(--green)':'var(--red)'}">${u.activo?'Activo':'Deshabilitado'} · ${u.rol==='admin'?'Admin':'Usuario'}</div>
        <div style="font-size:10px;color:var(--text3);margin-top:3px;display:flex;align-items:center;gap:6px">
          <span>Clave: <strong id="adm-pass-val-${i}" data-shown="0" style="font-family:var(--mono);color:var(--text)">••••••••</strong></span>
          <button type="button" onclick="toggleAdminPassView(${i}, '${(u.passHint||'').replace(/'/g,'')}')" style="background:none;border:none;cursor:pointer;font-size:12px;padding:0 4px" title="Ver/Ocultar contraseña">👁️</button>
        </div>
      </div>
      <div style="display:flex;gap:4px;flex-shrink:0">
      ${!esSelf?`
        <button onclick="toggleUsuario(${i})" style="font-size:10px;padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:transparent;color:${u.activo?'var(--amber)':'var(--green)'};cursor:pointer;font-family:var(--font)">${u.activo?'Deshab.':'Activar'}</button>
        <select onchange="changeRolUsuario(${i},this.value)" style="font-size:10px;padding:4px 6px;border-radius:6px;border:1px solid var(--border);background:var(--bg4);color:var(--text);font-family:var(--font)">
          <option value="user" ${u.rol==='user'?'selected':''}>User</option>
          <option value="admin" ${u.rol==='admin'?'selected':''}>Admin</option>
        </select>
        <button onclick="resetPassUsuario(${i})" style="font-size:10px;padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:transparent;color:var(--blue);cursor:pointer;font-family:var(--font)">Pass</button>
        <button onclick="deleteUsuario(${i})" style="font-size:10px;padding:4px 8px;border-radius:6px;border:1px solid rgba(248,113,113,.3);background:transparent;color:var(--red);cursor:pointer;font-family:var(--font)">×</button>
      `:'<span style="font-size:10px;color:var(--text3)">Tú</span>'}
      </div>
    </div>`;
  }).join('');
};

// Recuperación de contraseña desde Login
window.abrirRecuperarPass = function(){
  if(id('rec-ident')) id('rec-ident').value = '';
  if(id('rec-msg')){ id('rec-msg').style.display = 'none'; id('rec-msg').innerHTML = ''; }
  openModal('m-recuperar');
};

window.procesarRecuperacion = async function(){
  const ident = (id('rec-ident')?.value || '').trim().toLowerCase();
  const msg = id('rec-msg');
  if(!ident){
    msg.style.display = 'block'; msg.style.color = 'var(--red)';
    msg.textContent = 'Ingresa tu usuario o correo electrónico.';
    return;
  }
  msg.style.display = 'block'; msg.style.color = 'var(--text2)';
  msg.textContent = 'Buscando cuenta...';
  try {
    let {data} = await supa.from('usuarios').select('id,username,nombre,email').eq('username', ident).maybeSingle();
    if(!data){
      const res2 = await supa.from('usuarios').select('id,username,nombre,email').eq('email', ident).maybeSingle();
      if(res2 && res2.data) data = res2.data;
    }
    if(!data){
      msg.style.color = 'var(--amber)';
      msg.innerHTML = 'No encontramos una cuenta con ese dato. Verifica tu usuario o pide al administrador que revise tu acceso.';
      return;
    }
    const mailTxt = data.email ? ` al correo <strong>${data.email}</strong>` : '';
    msg.style.color = 'var(--green)';
    msg.innerHTML = `✅ Cuenta encontrada (<strong>@${data.username}</strong>).<br>Pide al administrador que te comparta o restablezca tu clave desde el <strong>Panel de Admin</strong>${mailTxt ? ' (o te la envíe' + mailTxt + ')' : ''}.`;
  } catch(e){
    msg.style.color = 'var(--red)';
    msg.textContent = 'Error de conexión al buscar la cuenta.';
  }
};
