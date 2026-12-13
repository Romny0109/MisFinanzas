// ═══════════════════════════════════════════════════════
// WOLTROL — SUPABASE AUTH + OTP + MIGRACIÓN AUTOMÁTICA
// ═══════════════════════════════════════════════════════
const SUPA_URL = 'https://hfoytfqtbuwnsxuiydgt.supabase.co';
const SUPA_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhmb3l0ZnF0YnV3bnN4dWl5ZGd0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1MDQ1OTksImV4cCI6MjA5MDA4MDU5OX0.NKrKIW0Bl8rxZSCQDWhTzrV580ycYBtMbyACq2Y_e3U';
const supa = supabase.createClient(SUPA_URL, SUPA_KEY);

let UID = null;
let CURRENT_USER = null;
let _pendingOtpEmail = '';
let _pendingLegacy = null; // { username, pass, nombre, email }

const _MIG_KEY = 'woltrol_pending_mig';
function _savePendingMig(obj){
  try {
    if(obj) localStorage.setItem(_MIG_KEY, JSON.stringify(obj));
    else localStorage.removeItem(_MIG_KEY);
  } catch(_){}
}
function _loadPendingMig(){
  try {
    const raw = localStorage.getItem(_MIG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch(_){ return null; }
}

const DOMINIOS_BLOQUEADOS = [
  'tempmail.com','10minutemail.com','guerrillamail.com','yopmail.com',
  'mailinator.com','trashmail.com','sharklasers.com','getnada.com',
  'dispostable.com','fakeinbox.com','temp-mail.org','mohmal.com'
];

function _esCorreoTemporal(email){
  const dom = (email.split('@')[1] || '').toLowerCase().trim();
  return DOMINIOS_BLOQUEADOS.includes(dom);
}

function _setAuthMsg(err='', ok=''){
  const eEl = id('login-error'), oEl = id('login-ok');
  if(eEl){ eEl.style.display = err ? 'block' : 'none'; eEl.textContent = err; }
  if(oEl){ oEl.style.display = ok ? 'block' : 'none'; oEl.textContent = ok; }
}

window.switchAuthTab = function(tab){
  _setAuthMsg('', '');
  ['login','register','otp','migrate'].forEach(v => {
    const el = id('auth-view-' + v);
    if(el) el.style.display = (v === tab) ? 'block' : 'none';
  });
  const tabs = id('auth-tabs');
  if(tabs) tabs.style.display = (tab === 'login' || tab === 'register') ? 'flex' : 'none';
  const tL = id('tab-auth-login'), tR = id('tab-auth-reg');
  if(tL && tR){
    tL.style.background = tab === 'login' ? 'var(--blue)' : 'transparent';
    tL.style.color = tab === 'login' ? '#fff' : 'var(--text2)';
    tR.style.background = tab === 'register' ? 'var(--blue)' : 'transparent';
    tR.style.color = tab === 'register' ? '#fff' : 'var(--text2)';
  }
};

// ── LOGIN INTELIGENTE (SOPORTA CORREO Y USUARIO ANTERIOR) ──
window.loginLocal = async function(){
  const ident = (id('login-user')?.value || '').trim().toLowerCase();
  const password = id('login-pass')?.value || '';
  if(!ident || !password){ _setAuthMsg('Ingresa tu correo (o usuario) y contraseña.'); return; }

  _setAuthMsg('', 'Verificando...');
  _pendingLegacy = null;

  // 1) Si tiene @, intentar login normal con Supabase Auth
  if(ident.includes('@')){
    const { data, error } = await supa.auth.signInWithPassword({ email: ident, password });
    if(!error && data.session){
      await resolverUsuarioYEntrar(data.session);
      return;
    }
    if(error && error.message && error.message.toLowerCase().includes('email not confirmed')){
      _pendingOtpEmail = ident;
      if(id('otp-email-lbl')) id('otp-email-lbl').textContent = ident;
      switchAuthTab('otp');
      _setAuthMsg('Tu correo aún no está verificado. Ingresa el código de verificación o reenvíalo.');
      return;
    }
    _setAuthMsg('Correo o contraseña incorrectos.');
    return;
  }

  // 2) Si NO tiene @, es un usuario anterior (ej. atorres) → verificar automáticamente
  const { data: leg, error: legErr } = await supa.rpc('verificar_usuario_legacy', {
    p_username: ident,
    p_pass: password
  });

  if(legErr){
    _setAuthMsg('Error al verificar usuario. Intenta de nuevo.');
    return;
  }
  if(!leg || !leg.ok){
    _setAuthMsg((leg && leg.error) || 'Usuario o contraseña incorrectos.');
    return;
  }

  // ¡Usuario anterior válido! Pedirle SOLO su correo para migrar automáticamente
  _pendingLegacy = { username: ident, pass: password, nombre: leg.nombre || ident };
  if(id('mig-hola-lbl')) id('mig-hola-lbl').textContent = `¡Hola, ${_pendingLegacy.nombre}! Actualizamos Woltrol`;
  if(id('mig-email')) id('mig-email').value = '';
  switchAuthTab('migrate');
};

// ── PASO 2 DE MIGRACIÓN AUTOMÁTICA: ENVIAR OTP AL CORREO ──
window.iniciarMigracionConCorreo = async function(){
  if(!_pendingLegacy){ switchAuthTab('login'); return; }
  const email = (id('mig-email')?.value || '').trim().toLowerCase();
  if(!email || !email.includes('@')){ _setAuthMsg('Ingresa un correo electrónico válido.'); return; }
  if(_esCorreoTemporal(email)){ _setAuthMsg('No se permiten correos temporales. Usa un correo personal real.'); return; }

  _setAuthMsg('', 'Enviando código de verificación...');
  // Usamos su misma contraseña anterior (mínimo 6 caracteres)
  const passParaAuth = _pendingLegacy.pass.length >= 6 ? _pendingLegacy.pass : (_pendingLegacy.pass + '000000').slice(0, 6);
  const { data: signData, error } = await supa.auth.signUp({
    email,
    password: passParaAuth,
    options: { data: { nombre: _pendingLegacy.nombre } }
  });
  if(error){
    const msgLow = (error.message || '').toLowerCase();
    if(msgLow.includes('already registered') || msgLow.includes('already exists')){
      _setAuthMsg('Este correo ya está registrado en Woltrol. Inicia sesión con tu correo y contraseña.');
    } else {
      _setAuthMsg(error.message || 'No se pudo enviar el código.');
    }
    return;
  }
  if(signData && signData.user && Array.isArray(signData.user.identities) && signData.user.identities.length === 0){
    _setAuthMsg('Este correo ya está registrado en Woltrol. Inicia sesión con tu correo y contraseña.');
    return;
  }

  _pendingOtpEmail = email;
  _pendingLegacy.email = email;
  _savePendingMig(_pendingLegacy);
  if(id('otp-email-lbl')) id('otp-email-lbl').textContent = email;
  if(id('otp-code')) id('otp-code').value = '';
  switchAuthTab('otp');
  _setAuthMsg('', '¡Código enviado! Revisa tu correo e ingrésalo abajo.');
};

// ── REGISTRO NUEVO + ENVÍO DE OTP ────────────────────────
window.registrarCuenta = async function(){
  _pendingLegacy = null;
  const nombre = (id('reg-nombre')?.value || '').trim();
  const email = (id('reg-email')?.value || '').trim().toLowerCase();
  const password = id('reg-pass')?.value || '';
  if(!nombre){ _setAuthMsg('Ingresa tu nombre.'); return; }
  if(!email || !email.includes('@')){ _setAuthMsg('Ingresa un correo válido.'); return; }
  if(_esCorreoTemporal(email)){ _setAuthMsg('No se permiten correos temporales. Usa un correo personal real.'); return; }
  if(password.length < 6){ _setAuthMsg('La contraseña debe tener al menos 6 caracteres.'); return; }

  _setAuthMsg('', 'Enviando código de verificación...');
  const { data: signData, error } = await supa.auth.signUp({
    email, password,
    options: { data: { nombre } }
  });
  if(error){
    const msgLow = (error.message || '').toLowerCase();
    if(msgLow.includes('already registered') || msgLow.includes('already exists')){
      _setAuthMsg('Este correo ya está registrado. Cambia a "Iniciar sesión" para entrar.');
    } else {
      _setAuthMsg(error.message || 'No se pudo crear la cuenta.');
    }
    return;
  }
  if(signData && signData.user && Array.isArray(signData.user.identities) && signData.user.identities.length === 0){
    _setAuthMsg('Este correo ya está registrado. Cambia a "Iniciar sesión" para entrar.');
    return;
  }

  _pendingOtpEmail = email;
  if(id('otp-email-lbl')) id('otp-email-lbl').textContent = email;
  if(id('otp-code')) id('otp-code').value = '';
  switchAuthTab('otp');
  _setAuthMsg('', '¡Código enviado! Revisa tu bandeja de entrada o spam.');
};

// ── VERIFICAR OTP DE 6 DÍGITOS (Y MIGRAR SOLO SI ES LEGACY) ─
window.verificarOtp = async function(){
  const token = (id('otp-code')?.value || '').trim();
  if(token.length < 6){ _setAuthMsg('Ingresa el código completo que recibiste en tu correo.'); return; }
  _setAuthMsg('', 'Verificando código...');

  const { data, error } = await supa.auth.verifyOtp({
    email: _pendingOtpEmail,
    token,
    type: 'signup'
  });
  if(error){ _setAuthMsg('Código inválido o expirado. Intenta de nuevo.'); return; }

  // Si venía de un usuario anterior (incluso si recargó la página), migrar automáticamente
  const legData = _pendingLegacy || _loadPendingMig();
  if(legData && legData.username && legData.pass){
    _setAuthMsg('', '¡Código correcto! Transfiriendo tus datos...');
    const { data: migRes, error: migErr } = await supa.rpc('migrar_usuario_legacy', {
      p_username: legData.username,
      p_pass: legData.pass
    });
    _pendingLegacy = null;
    _savePendingMig(null);
    if(migErr || (migRes && !migRes.ok)){
      console.warn('Auto-migración warning:', migErr || migRes);
    }
  } else {
    const nom = (id('reg-nombre')?.value || '').trim();
    if(nom && data.user){
      await supa.from('perfiles').update({ nombre: nom }).eq('id', data.user.id);
    }
  }

  await resolverUsuarioYEntrar(data.session);
};

window.reenviarOtp = async function(){
  if(!_pendingOtpEmail) return;
  _setAuthMsg('', 'Reenviando código...');
  const { error } = await supa.auth.resend({ type: 'signup', email: _pendingOtpEmail });
  if(error) _setAuthMsg(error.message);
  else _setAuthMsg('', 'Nuevo código enviado a ' + _pendingOtpEmail);
};

// ── RESOLVER SESIÓN Y ENTRAR A LA APP ────────────────────
async function resolverUsuarioYEntrar(session){
  if(!session || !session.user){ mostrarPantallaLogin(); return; }
  const authUser = session.user;

  // Respaldo: si quedó una migración pendiente en localStorage para este correo, ejecutarla ahora
  const pendingMig = _loadPendingMig();
  if(pendingMig && pendingMig.email && pendingMig.email.toLowerCase() === (authUser.email || '').toLowerCase()){
    await supa.rpc('migrar_usuario_legacy', {
      p_username: pendingMig.username,
      p_pass: pendingMig.pass
    }).catch(console.warn);
    _pendingLegacy = null;
    _savePendingMig(null);
  }

  const { data: legacyUser } = await supa
    .from('usuarios')
    .select('id,username,nombre,apellido,rol,nacimiento')
    .eq('auth_id', authUser.id)
    .maybeSingle();

  const { data: perfil } = await supa
    .from('perfiles')
    .select('nombre,tema')
    .eq('id', authUser.id)
    .maybeSingle();

  UID = legacyUser ? legacyUser.id : authUser.id;
  CURRENT_USER = {
    id: UID,
    auth_id: authUser.id,
    email: authUser.email,
    username: (legacyUser && legacyUser.username) || authUser.email.split('@')[0],
    nombre: (perfil && perfil.nombre) || (legacyUser && legacyUser.nombre) || authUser.user_metadata?.nombre || '',
    apellido: (legacyUser && legacyUser.apellido) || '',
    rol: (legacyUser && legacyUser.rol) || 'user',
    nacimiento: (legacyUser && legacyUser.nacimiento) || '',
    activo: true
  };

  registrarSessionListeners();
  iniciarTimersGlobales();
  mostrarApp();
  cargarDatosUsuario();
}

// ── TIMERS E INACTIVIDAD ─────────────────────────────────
let _inactivityTimer = null;
let _sessionListenersRegistrados = false;
let _timersGlobalesIniciados = false;

function _resetInactivityTimer(){
  clearTimeout(_inactivityTimer);
  _inactivityTimer = setTimeout(()=>{ if(UID) cerrarSesion(); }, 30*60*1000);
}
function registrarSessionListeners(){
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
  setInterval(()=>{ if(UID) saveConfigDB().catch(console.warn); }, 10000);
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

window.cerrarSesion = async function(){
  await supa.auth.signOut();
  CURRENT_USER = null; UID = null;
  clearTimeout(_inactivityTimer);
  if(typeof DEF !== 'undefined') S = JSON.parse(JSON.stringify(DEF));
  if(typeof DIVISAS_MOVS !== 'undefined') DIVISAS_MOVS = [];
  if(typeof _notifEstado !== 'undefined') _notifEstado = {};
  if(typeof _notifCacheLista !== 'undefined') _notifCacheLista = [];
  if(typeof periodosExtra !== 'undefined') periodosExtra = 0;
  aplicarTema('clasico');
  document.documentElement.classList.remove('font-sz-1','font-sz-2','font-sz-3','font-sz-4');
  mostrarPantallaLogin();
};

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
    console.warn('Supabase load failed, usando caché:', e);
    const cache = localStorage.getItem('finanzas_'+UID);
    if(cache) try { S = {...DEF, ...JSON.parse(cache)}; } catch(_){}
  }
  aplicarTema(S.tema || 'clasico');
  aplicarSecciones();
  S.fontSize = parseInt(localStorage.getItem('mf_fontSize_'+UID))||0;
  aplicarFontSize(S.fontSize);
  PERIODOS = calcPeriodosDesdeHoy();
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

// ── UI LOGIN / APP / PERFIL ──────────────────────────────
function mostrarPantallaLogin(){
  const splash = document.getElementById('splash-init');
  if(splash) splash.style.display='none';
  document.getElementById('app-wrapper').style.display = 'none';
  document.getElementById('login-screen').style.display = 'flex';
  switchAuthTab('login');
}

function mostrarApp(){
  const splash = document.getElementById('splash-init');
  if(splash) splash.style.display='none';
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app-wrapper').style.display = '';
  if(CURRENT_USER){
    const displayName = `${CURRENT_USER.nombre||''} ${CURRENT_USER.apellido||''}`.trim() || CURRENT_USER.username;
    if(id('profile-name-hdr')) id('profile-name-hdr').textContent = displayName;
    if(id('admin-menu-item')) id('admin-menu-item').style.display = 'none';
    const el = document.getElementById('sb-user-info');
    if(el) el.innerHTML = `
      <div style="position:relative;padding:8px 8px 0;border-top:1px solid var(--border);margin-top:auto">
        <button onclick="toggleSbProfileMenu(event)" style="width:100%;background:transparent;border:none;color:var(--text);cursor:pointer;text-align:left;padding:6px 8px;border-radius:6px;display:flex;align-items:center;gap:8px;font-family:var(--font)">
          <div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,var(--purple),var(--blue));display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:13px">
            ${(displayName||'W')[0].toUpperCase()}
          </div>
          <div style="flex:1;min-width:0">
            <div style="font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${displayName}</div>
            <div style="font-size:10px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${CURRENT_USER.email||''}</div>
          </div>
        </button>
        <div id="sb-profile-menu" style="display:none;position:absolute;bottom:60px;left:8px;right:8px;background:var(--bg3);border:1px solid var(--border);border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,.3);overflow:hidden;z-index:100">
          <button onclick="abrirCuenta()" class="pm-item">Administrar cuenta</button>
          <button onclick="abrirConfig()" class="pm-item">Configuración</button>
          <div style="border-top:1px solid var(--border);margin:4px 0"></div>
          <button onclick="cerrarSesion()" class="pm-item" style="color:var(--red)">Cerrar sesión</button>
        </div>
      </div>`;
  }
}

window.toggleProfileMenu = function(e){
  if(e) e.stopPropagation();
  const hdrMenu = document.getElementById('profile-menu');
  if(hdrMenu){
    const isOpen = hdrMenu.classList.contains('open') || hdrMenu.style.display === 'block';
    hdrMenu.classList.toggle('open', !isOpen);
    hdrMenu.style.display = !isOpen ? 'block' : 'none';
  }
  const sbMenu = document.getElementById('sb-profile-menu');
  if(sbMenu){ sbMenu.classList.remove('open'); sbMenu.style.display='none'; }
};

window.toggleSbProfileMenu = function(e){
  if(e) e.stopPropagation();
  const sbMenu = document.getElementById('sb-profile-menu');
  if(sbMenu){
    const isOpen = sbMenu.classList.contains('open') || sbMenu.style.display === 'block';
    sbMenu.classList.toggle('open', !isOpen);
    sbMenu.style.display = !isOpen ? 'block' : 'none';
  }
  const hdrMenu = document.getElementById('profile-menu');
  if(hdrMenu){ hdrMenu.classList.remove('open'); hdrMenu.style.display='none'; }
};

document.addEventListener('click', e=>{
  ['profile-menu','sb-profile-menu'].forEach(mid=>{
    const menu = document.getElementById(mid);
    if(!menu) return;
    const triggers = [document.getElementById('profile-btn'), document.querySelector('[onclick*="toggleSbProfileMenu"]')];
    if(!triggers.some(t=>t&&t.contains(e.target)) && !menu.contains(e.target)){
      menu.classList.remove('open'); menu.style.display='none';
    }
  });
});

// ── ADMINISTRAR CUENTA ───────────────────────────────────
window.abrirCuenta = function(){
  openModal('m-cuenta');
  if(CURRENT_USER){
    if(id('cuenta-nombre')) id('cuenta-nombre').value = CURRENT_USER.nombre||'';
    if(id('cuenta-apellido')) id('cuenta-apellido').value = CURRENT_USER.apellido||'';
    if(id('cuenta-email')){ id('cuenta-email').value = CURRENT_USER.email||''; id('cuenta-email').readOnly = true; }
    if(id('cuenta-nacimiento')) id('cuenta-nacimiento').value = CURRENT_USER.nacimiento||'';
  }
};

window.guardarCuenta = async function(){
  if(!CURRENT_USER) return;
  const nombre = id('cuenta-nombre').value.trim();
  const apellido = id('cuenta-apellido').value.trim();
  const pass = id('cuenta-pass').value;
  const pass2 = id('cuenta-pass2').value;
  if(pass && pass !== pass2){ alert('Las contraseñas no coinciden'); return; }
  if(pass && pass.length < 6){ alert('La contraseña debe tener al menos 6 caracteres'); return; }

  CURRENT_USER.nombre = nombre;
  CURRENT_USER.apellido = apellido;
  const fullName = `${nombre} ${apellido}`.trim();
  await supa.from('perfiles').update({ nombre: fullName }).eq('id', CURRENT_USER.auth_id);
  if(pass){
    const { error } = await supa.auth.updateUser({ password: pass });
    if(error){ alert('Error al cambiar contraseña: ' + error.message); return; }
  }
  mostrarApp();
  id('cuenta-pass').value=''; id('cuenta-pass2').value='';
  closeModal('m-cuenta');
  alert('¡Datos actualizados correctamente!');
};

// ── RECUPERACIÓN REAL POR CORREO ─────────────────────────
window.abrirRecuperarPass = function(){
  if(id('rec-ident')) id('rec-ident').value = id('login-user')?.value || '';
  if(id('rec-msg')){ id('rec-msg').style.display='none'; id('rec-msg').innerHTML=''; }
  openModal('m-recuperar');
};

window.procesarRecuperacion = async function(){
  const email = (id('rec-ident')?.value || '').trim().toLowerCase();
  const msg = id('rec-msg');
  if(!email || !email.includes('@')){
    msg.style.display='block'; msg.style.color='var(--red)';
    msg.textContent='Ingresa un correo electrónico válido.';
    return;
  }
  msg.style.display='block'; msg.style.color='var(--text2)';
  msg.textContent='Enviando correo de recuperación...';
  const { error } = await supa.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin
  });
  if(error){
    msg.style.color='var(--red)'; msg.textContent=error.message;
  } else {
    msg.style.color='var(--green)';
    msg.innerHTML='✅ Te enviamos un enlace de recuperación a <strong>' + email + '</strong>.';
  }
};

// ── INICIALIZACIÓN ───────────────────────────────────────
(async function init(){
  const { data: { session } } = await supa.auth.getSession();
  if(session){
    await resolverUsuarioYEntrar(session);
  } else {
    aplicarTema('clasico');
    mostrarPantallaLogin();
    const pendingMig = _loadPendingMig();
    if(pendingMig && pendingMig.email){
      _pendingLegacy = pendingMig;
      _pendingOtpEmail = pendingMig.email;
      if(id('otp-email-lbl')) id('otp-email-lbl').textContent = pendingMig.email;
      switchAuthTab('otp');
      _setAuthMsg('', 'Ingresa el código que enviamos a tu correo para terminar de migrar tus datos.');
    }
  }
})();
