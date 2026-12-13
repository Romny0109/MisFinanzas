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
      _bioUnlockedThisSession = true;
      localStorage.removeItem('woltrol_bio_locked');
      await resolverUsuarioYEntrar(data.session, true);
      return;
    }
    if(error && error.message && error.message.toLowerCase().includes('email not confirmed')){
      _pendingOtpEmail = ident;
      await supa.auth.resend({ type: 'signup', email: ident }).catch(()=>{});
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
      _pendingOtpEmail = email;
      await supa.auth.resend({ type: 'signup', email }).catch(()=>{});
      if(id('otp-email-lbl')) id('otp-email-lbl').textContent = email;
      switchAuthTab('otp');
      _setAuthMsg('', 'Si aún no verificaste este correo, te reenviamos un código OTP fresco.');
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
      _pendingOtpEmail = email;
      await supa.auth.resend({ type: 'signup', email }).catch(()=>{});
      if(id('otp-email-lbl')) id('otp-email-lbl').textContent = email;
      switchAuthTab('otp');
      _setAuthMsg('', 'Si este correo estaba pendiente de confirmar, te enviamos un código OTP nuevo.');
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

  _bioUnlockedThisSession = true;
  localStorage.removeItem('woltrol_bio_locked');
  await resolverUsuarioYEntrar(data.session, true);
};

window.reenviarOtp = async function(){
  if(!_pendingOtpEmail) return;
  _setAuthMsg('', 'Reenviando código...');
  const { error } = await supa.auth.resend({ type: 'signup', email: _pendingOtpEmail });
  if(error) _setAuthMsg(error.message);
  else _setAuthMsg('', 'Nuevo código enviado a ' + _pendingOtpEmail);
};

// ── RESOLVER SESIÓN Y ENTRAR A LA APP ────────────────────
async function resolverUsuarioYEntrar(session, desdeLoginManual=false){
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
    .select('nombre,apellido,telefono,tema,rol,plan,plan_origen,plan_vence_el,plan_vitalicio,activo,baja_permanente,codigo_referido,tutorial_visto,creado_en')
    .eq('id', authUser.id)
    .maybeSingle();

  if(perfil && perfil.baja_permanente === true){
    await supa.auth.signOut();
    mostrarPantallaLogin();
    _setAuthMsg('Tu acceso a Woltrol ha sido revocado de forma permanente.');
    return;
  }
  if(perfil && perfil.activo === false){
    await supa.auth.signOut();
    mostrarPantallaLogin();
    _setAuthMsg('Tu cuenta está suspendida. Contacta a soporte en hola@woltrol.com.');
    return;
  }

  UID = legacyUser ? legacyUser.id : authUser.id;
  CURRENT_USER = {
    id: UID,
    auth_id: authUser.id,
    email: authUser.email,
    username: (legacyUser && legacyUser.username) || authUser.email.split('@')[0],
    nombre: (perfil && perfil.nombre) || (legacyUser && legacyUser.nombre) || authUser.user_metadata?.nombre || '',
    apellido: (perfil && perfil.apellido) || (legacyUser && legacyUser.apellido) || '',
    telefono: (perfil && perfil.telefono) || '',
    rol: (perfil && perfil.rol) || 'user',
    plan: (perfil && perfil.plan) || 'free',
    plan_vence_el: (perfil && perfil.plan_vence_el) || null,
    plan_origen: (perfil && perfil.plan_origen) || ((perfil && perfil.plan_vitalicio) ? 'vitalicio' : ((perfil && perfil.plan === 'pro') ? 'pago' : 'free')),
    plan_vitalicio: !!(perfil && perfil.plan_vitalicio),
    codigo_referido: (perfil && perfil.codigo_referido) || '',
    tutorial_visto: !!(perfil && perfil.tutorial_visto),
    creado_en: (perfil && perfil.creado_en) || authUser.created_at || null,
    nacimiento: (legacyUser && legacyUser.nacimiento) || '',
    activo: true
  };

  registrarSessionListeners();
  iniciarTimersGlobales();
  mostrarApp(desdeLoginManual);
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

window.cerrarSesion = async function(forzarSignOut=false){
  // En celular con Face ID activo: "Cerrar sesión" bloquea la app estilo banco
  // para que el próximo inicio sea con Face ID en 1 toque (sin reescribir correo/pass).
  const key = _bioKey();
  if(!forzarSignOut && _esMovil() && key && localStorage.getItem(key)){
    _bioUnlockedThisSession = false;
    localStorage.setItem('woltrol_bio_locked', '1');
    clearTimeout(_inactivityTimer);
    const pm = id('profile-menu'); if(pm){ pm.classList.remove('open'); pm.style.display='none'; }
    const spm = id('sb-profile-menu'); if(spm){ spm.classList.remove('open'); spm.style.display='none'; }
    const lock = id('bio-lock-screen');
    if(lock){
      if(id('bio-lock-user')) id('bio-lock-user').textContent = `Hola ${CURRENT_USER?.nombre || ''}, inicia sesión para continuar`;
      lock.style.display = 'flex';
    }
    return;
  }

  await supa.auth.signOut();
  _bioUnlockedThisSession = false;
  localStorage.removeItem('woltrol_bio_locked');
  CURRENT_USER = null; UID = null;
  clearTimeout(_inactivityTimer);
  if(typeof DEF !== 'undefined') S = JSON.parse(JSON.stringify(DEF));
  if(typeof DIVISAS_MOVS !== 'undefined') DIVISAS_MOVS = [];
  if(typeof _notifEstado !== 'undefined') _notifEstado = {};
  if(typeof _notifCacheLista !== 'undefined') _notifCacheLista = [];
  if(typeof periodosExtra !== 'undefined') periodosExtra = 0;
  if(id('bio-lock-screen')) id('bio-lock-screen').style.display = 'none';
  aplicarTema('clasico');
  document.documentElement.classList.remove('font-sz-1','font-sz-2','font-sz-3','font-sz-4');
  mostrarPantallaLogin();
};

window.usarCorreoYPassDesdeBio = async function(){
  await window.cerrarSesion(true);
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

function mostrarApp(desdeLoginManual=false){
  const splash = document.getElementById('splash-init');
  if(splash) splash.style.display='none';
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app-wrapper').style.display = '';
  mostrarBannerPwaSiAplica();
  if(typeof cargarBannerPromoUsuario === 'function') cargarBannerPromoUsuario();
  if(typeof registrarActividadUsuario === 'function') registrarActividadUsuario('principal', true);
  if(typeof vincularReferidoSiExiste === 'function') vincularReferidoSiExiste();
  if(sessionStorage.getItem('woltrol_mp_returned') === '1'){
    sessionStorage.removeItem('woltrol_mp_returned');
    setTimeout(() => alert('✅ ¡Gracias por tu suscripción! Mercado Pago está confirmando tu pago y tu plan Pro se activará en segundos.'), 500);
  }
  if(desdeLoginManual) ofrecerBiometriaPrimerInicio();
  else verificarBloqueoBiometricoAlEntrar();
  if(CURRENT_USER){
    const displayName = `${CURRENT_USER.nombre||''} ${CURRENT_USER.apellido||''}`.trim() || CURRENT_USER.username;
    if(id('profile-name-hdr')) id('profile-name-hdr').textContent = displayName;
    const esAdmin = CURRENT_USER.rol === 'superadmin' || CURRENT_USER.rol === 'admin';
    if(id('admin-menu-item')) id('admin-menu-item').style.display = esAdmin ? 'block' : 'none';
    const el = document.getElementById('sb-user-info');
    if(el) el.innerHTML = `
      <div style="position:relative;padding:8px 8px 0;border-top:1px solid var(--border);margin-top:auto">
        <button onclick="toggleSbProfileMenu(event)" style="width:100%;background:transparent;border:none;color:var(--text);cursor:pointer;text-align:left;padding:6px 8px;border-radius:6px;display:flex;align-items:center;gap:8px;font-family:var(--font)">
          <div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,var(--purple),var(--blue));display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:13px">
            ${(displayName||'W')[0].toUpperCase()}
          </div>
          <div style="flex:1;min-width:0">
            <div style="display:flex;align-items:center;gap:5px">
              <span style="font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${displayName}</span>
            </div>
            <div style="display:flex;align-items:center;gap:5px;margin-top:2px">
              <span class="${getPlanBadgeInfo(CURRENT_USER).cls}" style="font-size:8.5px;padding:1.5px 6px">${getPlanBadgeInfo(CURRENT_USER).lbl}</span>
            </div>
          </div>
        </button>
        <div id="sb-profile-menu" style="display:none;position:absolute;bottom:60px;left:8px;right:8px;background:var(--bg3);border:1px solid var(--border);border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,.3);overflow:hidden;z-index:100">
          <button onclick="abrirCuenta()" class="pm-item">Mi Perfil</button>
          <button onclick="abrirConfig()" class="pm-item">Configuración</button>
          ${esAdmin ? '<button onclick="abrirAdmin()" class="pm-item" style="color:var(--amber)">Panel de admin</button>' : ''}
          <div style="border-top:1px solid var(--border);margin:4px 0"></div>
          <button onclick="abrirModalOpinion('menu')" class="pm-item" style="color:var(--teal)">Opiniones / Bug</button>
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

// ── FASE 2: PERFIL (4 PESTAÑAS), BIOMETRÍA, SOPORTE Y PWA ──
const WOLTROL_VERSION = 'v8.0';
// Capturar enlace de referido (?ref=CODIGO) y retorno de Mercado Pago (?mp_status=success)
(function(){
  try {
    const sp = new URLSearchParams(window.location.search);
    const ref = (sp.get('ref') || '').trim().toUpperCase();
    if(ref && ref.length >= 4){
      localStorage.setItem('woltrol_ref_code', ref);
    }
    if(sp.get('mp_status') === 'success'){
      sessionStorage.setItem('woltrol_mp_returned', '1');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  } catch(_){}
})();

window.getPlanBadgeInfo = function(u){
  if(!u) return { lbl: 'FREE', cls: 'plan-pill pill-free', tipo: 'free' };
  if(u.plan_vitalicio || u.plan_origen === 'vitalicio'){
    return { lbl: '♛ VITALICIO', cls: 'plan-pill pill-vitalicio', tipo: 'vitalicio' };
  }
  if(u.plan === 'pro'){
    if(u.plan_origen === 'cortesia'){
      return { lbl: '★ CORTESÍA', cls: 'plan-pill pill-cortesia', tipo: 'cortesia' };
    }
    return { lbl: '✦ PRO', cls: 'plan-pill pill-pro', tipo: 'pago' };
  }
  return { lbl: 'FREE', cls: 'plan-pill pill-free', tipo: 'free' };
};

let _bioUnlockedThisSession = false;

function _esMovil(){
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function _detectarDispositivo(){
  const ua = navigator.userAgent || '';
  if(/iPhone/i.test(ua)) return 'iPhone';
  if(/iPad/i.test(ua)) return 'iPad';
  if(/Android/i.test(ua)) return 'Android';
  if(/Windows/i.test(ua)) return 'Windows PC';
  if(/Mac/i.test(ua)) return 'Mac';
  return 'Web';
}

window.switchPerfilTab = function(tab){
  document.querySelectorAll('.ptab').forEach(b => b.classList.toggle('on', b.dataset.ptab === tab));
  document.querySelectorAll('.ptab-pane').forEach(p => {
    const active = p.id === 'ptab-' + tab;
    p.style.display = active ? 'block' : 'none';
    p.classList.toggle('on', active);
  });
  if(tab === 'soporte') cargarMisTicketsSoporte();
  if(tab === 'seguridad') actualizarEstadoBiometriaUI();
  if(tab === 'plan' && typeof cargarOfertasPerfilUsuario === 'function') cargarOfertasPerfilUsuario();
};

window.abrirCuenta = function(tabInicial='datos'){
  openModal('m-cuenta');
  if(CURRENT_USER){
    if(id('cuenta-nombre')) id('cuenta-nombre').value = CURRENT_USER.nombre || '';
    if(id('cuenta-apellido')) id('cuenta-apellido').value = CURRENT_USER.apellido || '';
    if(id('cuenta-email')) id('cuenta-email').value = CURRENT_USER.email || '';
    if(id('cuenta-telefono')) id('cuenta-telefono').value = CURRENT_USER.telefono || '';
    if(id('cuenta-nacimiento')) id('cuenta-nacimiento').value = CURRENT_USER.nacimiento || '';

    const pInfo = getPlanBadgeInfo(CURRENT_USER);
    const esPro = pInfo.tipo !== 'free';
    if(id('perfil-plan-badge')){ id('perfil-plan-badge').textContent = pInfo.lbl; id('perfil-plan-badge').className = pInfo.cls; }
    if(id('plan-card-badge')){ id('plan-card-badge').textContent = pInfo.lbl; id('plan-card-badge').className = pInfo.cls; }
    if(id('plan-card-title')) id('plan-card-title').textContent = pInfo.tipo === 'cortesia' ? 'Woltrol Pro (Cortesía)' : (esPro ? 'Woltrol Pro' : 'Woltrol Free');
    if(id('plan-card-desc')){
      if(CURRENT_USER.rol === 'superadmin') id('plan-card-desc').textContent = 'Cuenta Superadmin con acceso Pro vitalicio.';
      else if(CURRENT_USER.plan_vitalicio) id('plan-card-desc').textContent = 'Tienes acceso Pro vitalicio sin fecha de vencimiento.';
      else if(esPro && CURRENT_USER.plan_vence_el) id('plan-card-desc').textContent = 'Tu suscripción Pro está activa hasta el ' + new Date(CURRENT_USER.plan_vence_el).toLocaleDateString('es-MX') + '.';
      else id('plan-card-desc').textContent = 'Plan gratuito activo. Próximamente podrás mejorar a Woltrol Pro desde aquí.';
    }
  }
  switchPerfilTab(tabInicial);
};

window.guardarCuentaDatos = async function(){
  if(!CURRENT_USER) return;
  const nombre = (id('cuenta-nombre')?.value || '').trim();
  const apellido = (id('cuenta-apellido')?.value || '').trim();
  const telefono = (id('cuenta-telefono')?.value || '').trim();
  const nacimiento = id('cuenta-nacimiento')?.value || '';

  CURRENT_USER.nombre = nombre;
  CURRENT_USER.apellido = apellido;
  CURRENT_USER.telefono = telefono;
  CURRENT_USER.nacimiento = nacimiento;

  const { error } = await supa.from('perfiles').update({
    nombre, apellido, telefono
  }).eq('id', CURRENT_USER.auth_id);

  if(error){ alert('Error al guardar perfil: ' + error.message); return; }
  mostrarApp();
  alert('✅ Datos actualizados correctamente.');
};

window.guardarCuentaPassword = async function(){
  const pass = id('cuenta-pass')?.value || '';
  const pass2 = id('cuenta-pass2')?.value || '';
  if(!pass){ alert('Escribe tu nueva contraseña.'); return; }
  if(pass !== pass2){ alert('Las contraseñas no coinciden.'); return; }
  if(pass.length < 6){ alert('La contraseña debe tener al menos 6 caracteres.'); return; }

  const { error } = await supa.auth.updateUser({ password: pass });
  if(error){ alert('Error al cambiar contraseña: ' + error.message); return; }
  id('cuenta-pass').value = '';
  id('cuenta-pass2').value = '';
  alert('✅ Contraseña actualizada con éxito.');
};

window.canjearCuponUI = function(){
  const code = (id('cupon-inp')?.value || '').trim().toUpperCase();
  const msg = id('cupon-msg');
  if(!msg) return;
  msg.style.display = 'block';
  if(!code){
    msg.style.color = 'var(--amber)';
    msg.textContent = 'Escribe un código de cupón primero.';
    return;
  }
  msg.style.color = 'var(--blue)';
  msg.textContent = 'El canje de cupones se activará junto con los cobros de la Fase 4.';
};

// ── BIOMETRÍA MÓVIL (WebAuthn: Face ID / Huella) ─────────
function _bioKey(){ return CURRENT_USER ? ('woltrol_bio_' + CURRENT_USER.auth_id) : null; }

function actualizarEstadoBiometriaUI(){
  const box = id('bio-config-box');
  const pcNote = id('bio-pc-note');
  const tog = id('tog-bio');
  const txt = id('bio-status-txt');
  if(!box || !pcNote) return;

  const soportaWebAuthn = !!(window.PublicKeyCredential && navigator.credentials);
  if(!_esMovil() || !soportaWebAuthn){
    box.style.display = 'none';
    pcNote.style.display = 'block';
    return;
  }
  box.style.display = 'block';
  pcNote.style.display = 'none';
  const activo = !!localStorage.getItem(_bioKey());
  if(tog) tog.classList.toggle('on', activo);
  if(txt) txt.textContent = activo
    ? 'Activado: Woltrol pedirá tu Face ID / Huella al abrir la app en este celular.'
    : 'Actívalo para desbloquear Woltrol en 1 segundo desde este celular.';
}

window.toggleBiometriaMovil = async function(){
  if(!CURRENT_USER || !_esMovil()) return;
  const key = _bioKey();
  if(localStorage.getItem(key)){
    localStorage.removeItem(key);
    actualizarEstadoBiometriaUI();
    alert('Desbloqueo biométrico desactivado en este dispositivo.');
    return;
  }
  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const userIdBytes = new TextEncoder().encode(CURRENT_USER.auth_id);
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'Woltrol', id: window.location.hostname },
        user: {
          id: userIdBytes,
          name: CURRENT_USER.email || 'usuario@woltrol.com',
          displayName: CURRENT_USER.nombre || 'Usuario Woltrol'
        },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
        timeout: 60000
      }
    });
    if(cred && cred.rawId){
      const rawB64 = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
      localStorage.setItem(key, rawB64);
      _bioUnlockedThisSession = true;
      actualizarEstadoBiometriaUI();
      alert('✅ Face ID / Huella activado en este celular.');
    }
  } catch(e){
    console.warn('WebAuthn enroll error:', e);
    alert('No se pudo activar la biometría. Asegúrate de tener Face ID o Huella configurados en tu celular.');
  }
};

window.desbloquearConBiometria = async function(){
  const errEl = id('bio-lock-err');
  if(errEl) errEl.style.display = 'none';
  const key = _bioKey();
  const rawB64 = key ? localStorage.getItem(key) : null;
  if(!rawB64){
    if(id('bio-lock-screen')) id('bio-lock-screen').style.display = 'none';
    return;
  }
  try {
    const rawId = Uint8Array.from(atob(rawB64), c => c.charCodeAt(0));
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        allowCredentials: [{ id: rawId, type: 'public-key' }],
        userVerification: 'required',
        timeout: 60000
      }
    });
    _bioUnlockedThisSession = true;
    localStorage.removeItem('woltrol_bio_locked');
    if(id('bio-lock-screen')) id('bio-lock-screen').style.display = 'none';
  } catch(e){
    if(errEl){
      errEl.style.display = 'block';
      errEl.textContent = 'No se pudo verificar tu identidad. Intenta de nuevo.';
    }
  }
};

function verificarBloqueoBiometricoAlEntrar(){
  if(!_esMovil() || !CURRENT_USER || _bioUnlockedThisSession) return;
  const key = _bioKey();
  if(key && localStorage.getItem(key)){
    const lock = id('bio-lock-screen');
    if(lock){
      if(id('bio-lock-user')) id('bio-lock-user').textContent = `Hola ${CURRENT_USER.nombre || ''}, inicia sesión para continuar`;
      lock.style.display = 'flex';
    }
  }
}

function ofrecerBiometriaPrimerInicio(){
  if(!_esMovil() || !CURRENT_USER) return;
  const soporta = !!(window.PublicKeyCredential && navigator.credentials);
  if(!soporta) return;
  const key = _bioKey();
  const yaActivado = key && localStorage.getItem(key);
  const yaPregunto = localStorage.getItem('woltrol_bio_prompted_' + CURRENT_USER.auth_id) === '1';
  if(!yaActivado && !yaPregunto){
    setTimeout(() => openModal('m-bio-prompt'), 700);
  }
}

window.aceptarPromptBiometria = async function(){
  if(CURRENT_USER) localStorage.setItem('woltrol_bio_prompted_' + CURRENT_USER.auth_id, '1');
  closeModal('m-bio-prompt');
  await toggleBiometriaMovil();
};

window.rechazarPromptBiometria = function(){
  if(CURRENT_USER) localStorage.setItem('woltrol_bio_prompted_' + CURRENT_USER.auth_id, '1');
  closeModal('m-bio-prompt');
};

// ── TICKETS DE SOPORTE ───────────────────────────────────
window.enviarTicketSoporte = async function(){
  if(!CURRENT_USER) return;
  const asunto = (id('sup-asunto')?.value || '').trim();
  const mensaje = (id('sup-mensaje')?.value || '').trim();
  const msgEl = id('sup-msg');
  const btn = id('btn-sup-send');
  if(!asunto || !mensaje){
    if(msgEl){ msgEl.style.display='block'; msgEl.style.color='var(--red)'; msgEl.textContent='Escribe el asunto y el mensaje.'; }
    return;
  }
  if(btn){ btn.disabled = true; btn.textContent = 'Enviando...'; }
  const planTag = (CURRENT_USER.plan === 'pro' || CURRENT_USER.plan_vitalicio) ? 'PRO' : 'FREE';
  const { error } = await supa.from('soporte_tickets').insert({
    auth_id: CURRENT_USER.auth_id,
    email: CURRENT_USER.email,
    nombre: `${CURRENT_USER.nombre||''} ${CURRENT_USER.apellido||''}`.trim(),
    plan_usuario: planTag,
    dispositivo: _detectarDispositivo(),
    version_app: WOLTROL_VERSION,
    asunto,
    mensaje
  });
  if(btn){ btn.disabled = false; btn.textContent = 'Enviar ticket de soporte'; }
  if(error){
    if(msgEl){ msgEl.style.display='block'; msgEl.style.color='var(--red)'; msgEl.textContent='Error al enviar: ' + error.message; }
    return;
  }
  id('sup-asunto').value = '';
  id('sup-mensaje').value = '';
  if(msgEl){ msgEl.style.display='block'; msgEl.style.color='var(--green)'; msgEl.textContent='✅ Ticket enviado. Te responderemos pronto.'; }
  cargarMisTicketsSoporte();
};

async function cargarMisTicketsSoporte(){
  const list = id('sup-tickets-list');
  if(!list || !CURRENT_USER) return;
  list.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px">Cargando tickets...</div>';
  const { data, error } = await supa
    .from('soporte_tickets')
    .select('*')
    .eq('auth_id', CURRENT_USER.auth_id)
    .order('creado_en', { ascending: false })
    .limit(20);
  if(error || !data || !data.length){
    list.innerHTML = '<div class="empty" style="padding:14px">Sin tickets enviados aún.</div>';
    return;
  }
  list.innerHTML = data.map(t => {
    const estCls = t.estado === 'resuelto' ? 'g' : (t.estado === 'respondido' ? 'b' : 'a');
    const fecha = new Date(t.creado_en).toLocaleDateString('es-MX', { day:'2-digit', month:'short' });
    return `<div class="ticket-card">
      <div class="ticket-hdr">
        <div class="ticket-subj">${t.asunto}</div>
        <span class="badge ${estCls}">${t.estado.toUpperCase()}</span>
      </div>
      <div class="ticket-body">${t.mensaje}</div>
      <div style="font-size:10px;color:var(--text3);margin-top:4px">${fecha} · ${t.dispositivo || 'Web'} · ${t.version_app || ''}</div>
      ${t.respuesta_admin ? `<div class="ticket-reply"><strong>Respuesta de Soporte:</strong><br>${t.respuesta_admin}</div>` : ''}
    </div>`;
  }).join('');
}

// ── BOTÓN DE INSTALACIÓN PWA (SOLO MÓVIL) ────────────────
let _deferredPwaPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  _deferredPwaPrompt = e;
  mostrarBannerPwaSiAplica();
  if(typeof cargarBannerPromoUsuario === 'function') cargarBannerPromoUsuario();
  if(typeof registrarActividadUsuario === 'function') registrarActividadUsuario('principal', true);
});

function mostrarBannerPwaSiAplica(){
  const bar = id('pwa-install-bar');
  if(!bar) return;
  const yaInstalada = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const oculto = localStorage.getItem('woltrol_pwa_dismissed') === '1';
  // Solo mostrar si el navegador soporta instalación real en 1 toque (Android/Chrome)
  if(_esMovil() && _deferredPwaPrompt && !yaInstalada && !oculto){
    bar.style.display = 'flex';
  } else {
    bar.style.display = 'none';
  }
}

window.instalarPwaMovil = async function(){
  if(_deferredPwaPrompt){
    _deferredPwaPrompt.prompt();
    const res = await _deferredPwaPrompt.userChoice;
    _deferredPwaPrompt = null;
    if(res && res.outcome === 'accepted'){
      if(id('pwa-install-bar')) id('pwa-install-bar').style.display = 'none';
    }
    return;
  }
  // iPhone / Safari: abrir guía rápida
  openModal('m-pwa-ios');
};

window.ocultarBannerPwa = function(){
  localStorage.setItem('woltrol_pwa_dismissed', '1');
  if(id('pwa-install-bar')) id('pwa-install-bar').style.display = 'none';
};

// abrirAdmin() ahora vive en js/admin.js (Fase 3)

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


// ── AUTO-ACTUALIZACIÓN DE VERSIÓN SIN CACHÉ TRABADA ──────
(async function checkWoltrolAppVersion(){
  try {
    const CLIENT_VER = '9.10';
    const { data } = await supa.from('admin_config_precios').select('app_version').eq('id', 1).maybeSingle();
    const serverVer = data && data.app_version ? String(data.app_version) : CLIENT_VER;
    const savedVer = localStorage.getItem('woltrol_client_ver');
    if(savedVer && savedVer !== serverVer){
      localStorage.setItem('woltrol_client_ver', serverVer);
      if('caches' in window){
        const ks = await caches.keys();
        await Promise.all(ks.map(k => caches.delete(k)));
      }
      if('serviceWorker' in navigator){
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
      window.location.reload();
      return;
    }
    localStorage.setItem('woltrol_client_ver', serverVer);
  } catch(_){}
})();
