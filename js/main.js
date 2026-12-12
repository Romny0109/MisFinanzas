// ESTADO GLOBAL (cache local para rendimiento)
// ═══════════════════════════════════════════════════════
// Normaliza el día de la semana al formato canónico ('Viernes', 'Miércoles', etc.)
// Acepta 'VIERNES', 'viernes', 'Viernes', 'MIERCOLES', 'miercoles', etc.
function normalizarDiaSem(s){
  if(!s || typeof s !== 'string') return 'Viernes';
  const map = {
    'DOMINGO':'Domingo', 'LUNES':'Lunes', 'MARTES':'Martes',
    'MIERCOLES':'Miércoles', 'MIÉRCOLES':'Miércoles',
    'JUEVES':'Jueves', 'VIERNES':'Viernes',
    'SABADO':'Sábado', 'SÁBADO':'Sábado'
  };
  const upper = s.toUpperCase();
  return map[upper] || s; // Si ya viene en formato correcto, devuelve igual
}

const DEF = {
  modo:'QUINCENAL', diaSem:'Viernes', tema:'clasico',
  secciones:{principal:true,servicios:true,extras:true,tdc:true,msi:true,deudas:true,otros:true,ahorro:true},
  periodoIdx:0, sueldo:0, sueldoFijo:true, sueldoPorPeriodo:{},
  ahoModo:'pct', ahoPct:10, ahoFijo:0, ahoMonto:0,
  servicios:[], extras:[], tarjetas:[], movimientos:[], msis:[], deudas:[],
  otrosGastos:[],
  fontSize:0,
  historial:[], periodoCerrado:false,
  fechaInicioUso: null  // Fecha en que el usuario empezó a usar la app (no se generan periodos antes)
};
let S = {...DEF}; // Se carga desde Supabase en init()
let periodosExtra = 0; // Periodos extra agregados manualmente

// ── LOADING OVERLAY ──────────────────────────────────────
function showLoading(msg='Sincronizando...'){
  let el = document.getElementById('loading-overlay');
  if(!el){
    el = document.createElement('div');
    el.id='loading-overlay';
    el.style.cssText='position:fixed;inset:0;background:rgba(13,17,23,.85);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;font-family:var(--font)';
    el.innerHTML=`<div style="width:36px;height:36px;border:3px solid var(--border);border-top-color:var(--blue);border-radius:50%;animation:spin .7s linear infinite"></div><div id="loading-msg" style="font-size:14px;color:var(--text2)"></div>`;
    const style=document.createElement('style');
    style.textContent='@keyframes spin{to{transform:rotate(360deg)}}';
    document.head.appendChild(style);
    document.body.appendChild(el);
  }
  document.getElementById('loading-msg').textContent=msg;
  el.style.display='flex';
}
function hideLoading(){ const el=document.getElementById('loading-overlay'); if(el) el.style.display='none'; }

// ── MODO TEST: todas las funciones de DB son no-ops ────
// Save solo en localStorage
async function save(){
  // Track current period label for auto-guardado on next init
  const p = PERIODOS[S.periodoIdx];
  if(p) S.ultimoPeriodoLabel = p.lbl;
  localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
  // Persist config to Supabase
  saveConfigDB().catch(console.warn);
}

// ── CARGAR DESDE SUPABASE ─────────────────────────────────
async function loadFromSupabase(silencioso=false){
  if(!silencioso) showLoading('Cargando tus datos...');
  
  // Cargar cada tabla por separado para que si una falla, las demás sí carguen
  // CONFIG
  try {
    const {data, error} = await supa.from('config').select('*').eq('user_id', UID).maybeSingle();
    if(data && !error){
      const c = data;
      S.modo = c.modo || 'QUINCENAL';
      // Normalizar día: la BD puede tener 'VIERNES' (legacy) o 'Viernes'.
      // El código y el array diasSem usan 'Viernes' (primera letra mayúscula).
      const diaRaw = c.dia_sem || 'Viernes';
      S.diaSem = normalizarDiaSem(diaRaw);
      S.periodoIdx = 0;
      S.sueldo = parseFloat(c.sueldo) || 0;
      S.sueldoFijo = c.sueldo_fijo !== false;
      S.ahoModo = c.aho_modo || 'pct';
      S.ahoPct = parseFloat(c.aho_pct) || 10;
      S.ahoFijo = parseFloat(c.aho_fijo) || 0;
      S.ahoMonto = parseFloat(c.aho_monto) || 0;
      // Si está en modo porcentaje y aún no se ha calculado el monto,
      // calcularlo de inmediato (caso típico: cuenta nueva con default 10%)
      if(S.ahoModo === 'pct' && S.sueldo > 0){
        const baseCalc = Math.round(S.sueldo * (S.ahoPct||10) / 100);
        if(!S.ahoMonto || S.ahoMonto === 0) S.ahoMonto = baseCalc;
      }
      S.periodoCerrado = c.periodo_cerrado || false;
      // Fecha de inicio de uso del usuario (para no generar periodos antes de esta fecha)
      S.fechaInicioUso = c.fecha_inicio_uso || null;
      if(c.tema) S.tema = c.tema;
      if(c.zona_horaria) S.zonaHoraria = c.zona_horaria;
      if(c.secciones) try { S.secciones = JSON.parse(c.secciones); } catch(e){}
      if(c.sueldo_por_periodo) try { S.sueldoPorPeriodo = JSON.parse(c.sueldo_por_periodo); } catch(e){}
      if(c.otros_gastos) try { S.otrosGastos = JSON.parse(c.otros_gastos); } catch(e){}
      if(c.sexo) S.sexo = c.sexo;
      // IMPORTANTE: asignar SIEMPRE (incluso si viene false). La BD es la verdad.
      S.onboardingDone = c.onboarding_done === true;
    } else {
      // No hay fila en config para este usuario → es nuevo, no completó onboarding
      S.onboardingDone = false;
    }
    if(error) console.warn('config load error:', error.message);
  } catch(e){ console.warn('config load fail:', e); }

  // SERVICIOS
  try {
    const {data} = await supa.from('servicios').select('*').eq('user_id', UID).order('created_at');
    if(data) S.servicios = data.map(r=>({
      id:r.id, concepto:r.concepto, monto:parseFloat(r.monto),
      cadacuanto:r.cadacuanto||1, fecha:r.fecha||'',
      diaPago:r.dia_pago||1, fechaAgregado:r.fecha||'',
      proxPago:r.prox_pago||'',
      freqSvc: r.freq_svc || 'MENSUAL',
      diaSemana: r.dia_semana || '',
      periodoAgregadoLbl: r.periodo_agregado_lbl || '',
      // v3.50.2: soft-delete
      fechaEliminado: r.fecha_eliminado || null
    }));
  } catch(e){ console.warn('servicios load fail:', e); }

  // EXTRAS
  // IMPORTANTE: cargamos TODOS los extras del usuario.
  // El filtrado por periodo (según fecha) se hace en cada render,
  // así al navegar entre periodos siempre se respeta el filtro correcto.
  try {
    const {data} = await supa.from('extras').select('*').eq('user_id', UID).order('created_at');
    if(data){
      S.extras = data.map(r=>({
        id:r.id, concepto:r.concepto, monto:parseFloat(r.monto),
        desc:r.descripcion||'', fecha:r.fecha||'',
        periodo_idx: r.periodo_idx
      }));
    }
  } catch(e){ console.warn('extras load fail:', e); }

  // TARJETAS
  try {
    const {data} = await supa.from('tarjetas').select('*').eq('user_id', UID).order('created_at');
    if(data) S.tarjetas = data.map(r=>({
      id:r.id, nombre:r.nombre, corte:r.corte||5,
      pago:r.pago||25, modo:r.modo||'DÍA DEL MES', color:r.color||'tdc-b',
      // v3.50.2: soft-delete
      fechaEliminado: r.fecha_eliminado || null,
      // v3.50: fechaAgregado (compat hacia atrás)
      fechaAgregado: r.fecha_agregado || null
    }));
  } catch(e){ console.warn('tarjetas load fail:', e); }

  // MOVIMIENTOS
  // IMPORTANTE: cargamos TODOS los movimientos del usuario.
  // Los movimientos de TDC NO pertenecen a un periodo de quincena específico:
  // su visibilidad depende de la FECHA DE COMPRA y del ciclo de la tarjeta.
  // La lógica de calcTotalMov / cicloVisibleTarjeta los filtra correctamente al renderizar.
  try {
    const {data} = await supa.from('movimientos').select('*').eq('user_id', UID).order('created_at');
    if(data) S.movimientos = data
      .map(r=>({
        id:r.id, tarjeta:r.tarjeta, concepto:r.concepto,
        monto:parseFloat(r.monto), fecha:r.fecha||'',
        incluir:r.incluir||'SI', periodo_idx:r.periodo_idx,
        // v3.50.2: soft-delete (cascada cuando se borra la tarjeta padre)
        fechaEliminado: r.fecha_eliminado || null,
        // v3.50: fecha_agregado interna para cálculo de quincenas
        // (sintética en periodos pasados desbloqueados)
        fechaAgregado: r.fecha_agregado || r.fecha || ''
      }));
  } catch(e){ console.warn('movimientos load fail:', e); }

  // MSIS
  try {
    const {data} = await supa.from('msis').select('*').eq('user_id', UID).order('created_at');
    if(data) S.msis = data.map(r=>({
      id:r.id, tarjeta:r.tarjeta, concepto:r.concepto,
      monto:parseFloat(r.monto)||0, plazo:r.plazo||12,
      pago:parseFloat(r.pago)||0, incluir:r.incluir||'SI',
      pagoActual:r.pago_actual||1, saldoPendiente:parseFloat(r.saldo_pendiente)||0,
      fechaCompra: r.fecha_compra || '',
      fechaAgregado: r.fecha_agregado || r.fecha_compra || todayStr(),
      // v3.50.2: soft-delete
      fechaEliminado: r.fecha_eliminado || null
    }));
  } catch(e){ console.warn('msis load fail:', e); }

  // DEUDAS
  try {
    const {data} = await supa.from('deudas').select('*').eq('user_id', UID).order('created_at');
    if(data) S.deudas = data.map(r=>({
      id:r.id, concepto:r.concepto, monto:parseFloat(r.monto)||0,
      plazo:r.plazo||12, pago:parseFloat(r.pago)||0,
      freq:r.freq||'MENSUAL',
      ini:r.ini||'', adq:r.adq||'',
      fechaAgregado: r.fecha_agregado || r.ini || '',
      // Campos tanda (opcionales)
      tipo: r.tipo || 'normal',
      numAsignado: r.num_asignado || null
    }));
  } catch(e){ console.warn('deudas load fail:', e); }

  // HISTORIAL — reset y cargar de BD (única fuente de verdad)
  S.historial = [];
  try {
    const {data} = await supa.from('historial').select('*').eq('user_id', UID).order('guardado_el');
    if(data) S.historial = data.map(r=>{
      let desglose = null;
      if(r.desglose){
        if(typeof r.desglose === 'string'){
          try { desglose = JSON.parse(r.desglose); } catch(_){ desglose = null; }
        } else {
          desglose = r.desglose; // ya viene como objeto (jsonb)
        }
      }
      return {
        id:r.id, periodo:r.periodo, ini:r.ini, fin:r.fin,
        sueldo:parseFloat(r.sueldo)||0, extras:parseFloat(r.extras)||0,
        totalPerc:parseFloat(r.total_perc)||0, totalDedu:parseFloat(r.total_dedu)||0,
        disponible:parseFloat(r.disponible)||0, ahorro:parseFloat(r.ahorro)||0,
        totalSvc: r.total_svc!=null?parseFloat(r.total_svc):undefined,
        totalDeu: r.total_deu!=null?parseFloat(r.total_deu):undefined,
        totalMsi: r.total_msi!=null?parseFloat(r.total_msi):undefined,
        totalMov: r.total_mov!=null?parseFloat(r.total_mov):undefined,
        totalOtros: r.total_otros!=null?parseFloat(r.total_otros):undefined,
        desglose,
        auto: !!r.auto,
        guardadoEl:r.guardado_el
      };
    });
  } catch(e){ console.warn('historial load fail:', e); }

  localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
  if(typeof aplicarTema === 'function') aplicarTema(S.tema || 'clasico');
  hideLoading();
}

// ── SAVE COLLECTIONS ─────────────────────────────────────
// ── DB FUNCTIONS: Supabase persistence ────────────────

async function saveConfigDB(){
  if(!UID) return;
  try {
    // Auto-establecer fecha_inicio_uso si no existe (primera vez que se guarda config)
    if(!S.fechaInicioUso){
      S.fechaInicioUso = todayStr();
    }
    const payload = {
      user_id: UID, modo: S.modo, dia_sem: S.diaSem,
      sueldo: S.sueldo, sueldo_fijo: S.sueldoFijo,
      aho_modo: S.ahoModo, aho_pct: S.ahoPct,
      aho_fijo: S.ahoFijo, aho_monto: S.ahoMonto,
      periodo_cerrado: S.periodoCerrado,
      fecha_inicio_uso: S.fechaInicioUso,
      tema: S.tema || 'clasico',
      secciones: JSON.stringify(S.secciones || {}),
      zona_horaria: S.zonaHoraria || '',
      sueldo_por_periodo: JSON.stringify(S.sueldoPorPeriodo || {}),
      otros_gastos: JSON.stringify(S.otrosGastos || []),
      sexo: S.sexo || null,
      onboarding_done: !!S.onboardingDone,
      username: (typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? CURRENT_USER.username : null
    };
    const {error} = await supa.from('config').upsert(payload, {onConflict:'user_id'});
    if(error){
      console.error('❌ saveConfigDB error:', error.message, error.details);
      // Si falla por columnas faltantes, intentar solo con campos base
      const base = {
        user_id: UID, modo: S.modo, dia_sem: S.diaSem,
        sueldo: S.sueldo, sueldo_fijo: S.sueldoFijo,
        aho_modo: S.ahoModo, aho_pct: S.ahoPct,
        aho_fijo: S.ahoFijo, aho_monto: S.ahoMonto,
        periodo_cerrado: S.periodoCerrado
      };
      const {error:e2} = await supa.from('config').upsert(base, {onConflict:'user_id'});
      if(e2) console.error('❌ saveConfigDB fallback also failed:', e2.message);
    }
  } catch(e){ console.error('❌ saveConfigDB exception:', e); }
}

async function saveSvc(s){
  try {
    const {data} = await supa.from('servicios').insert({
      user_id: UID, concepto: s.concepto, monto: s.monto,
      cadacuanto: s.cadacuanto||1, fecha: s.fechaAgregado||'',
      dia_pago: s.diaPago||1, prox_pago: s.proxPago||'',
      freq_svc: s.freqSvc || 'MENSUAL',
      dia_semana: s.diaSemana || '',
      periodo_agregado_lbl: s.periodoAgregadoLbl || ''
    }).select().single();
    if(data) s.id = data.id;
  } catch(e){ console.warn('saveSvc:', e); }
}
async function delSvcDB(sid){
  // v3.50.2: soft-delete — marcar fecha_eliminado = HOY en lugar de DELETE.
  // Esto preserva la fotografía pasada (renderS de periodos anteriores siguen viéndolo).
  try {
    const hoyStr = todayStr();
    await supa.from('servicios').update({fecha_eliminado: hoyStr}).eq('id', sid);
  } catch(e){ console.warn('delSvcDB:', e); }
}

async function saveExt(e){
  try {
    const payload = {
      user_id: UID, concepto: e.concepto, monto: e.monto,
      descripcion: e.desc||'',
      fecha: e.fecha && e.fecha.trim() ? e.fecha : null,
      periodo_idx: S.periodoIdx
    };
    const {data, error} = await supa.from('extras').insert(payload).select().single();
    if(error){ console.error('❌ saveExt error:', error); alert('Error al guardar extra: '+error.message); return; }
    if(data) e.id = data.id;
  } catch(er){ console.error('❌ saveExt exception:', er); alert('Error al guardar extra: '+(er.message||er)); }
}
async function delExtDB(eid){
  try { await supa.from('extras').delete().eq('id', eid); }
  catch(e){ console.warn('delExtDB:', e); }
}

async function saveTar(t){
  try {
    const {data} = await supa.from('tarjetas').insert({
      user_id: UID, nombre: t.nombre, corte: t.corte,
      pago: t.pago, modo: t.modo, color: t.color,
      // v3.50: fechaAgregado (compat hacia atrás)
      fecha_agregado: t.fechaAgregado || null
    }).select().single();
    if(data) t.id = data.id;
  } catch(e){ console.warn('saveTar:', e); }
}
async function delTarDB(tid){
  // v3.50.2: soft-delete — preserva fotografía pasada
  try {
    const hoyStr = todayStr();
    await supa.from('tarjetas').update({fecha_eliminado: hoyStr}).eq('id', tid);
  } catch(e){ console.warn('delTarDB:', e); }
}

async function saveMov(m){
  try {
    const {data} = await supa.from('movimientos').insert({
      user_id: UID, tarjeta: m.tarjeta, concepto: m.concepto,
      monto: m.monto, fecha: m.fecha||'', incluir: m.incluir||'SI',
      periodo_idx: S.periodoIdx,
      // v3.50: fecha_agregado para cálculo de quincenas
      // (puede ser sintética si se agregó en periodo pasado desbloqueado)
      fecha_agregado: m.fechaAgregado || m.fecha || todayStr()
    }).select().single();
    if(data) m.id = data.id;
  } catch(e){ console.warn('saveMov:', e); }
}
async function delMovDB(mid){
  try { await supa.from('movimientos').delete().eq('id', mid); }
  catch(e){ console.warn('delMovDB:', e); }
}
async function updateMovDB(m){
  if(!m.id) return;
  try {
    await supa.from('movimientos').update({
      incluir: m.incluir, concepto: m.concepto,
      monto: m.monto, fecha: m.fecha||''
    }).eq('id', m.id);
  } catch(e){ console.warn('updateMovDB:', e); }
}

async function saveMsiDB(m){
  try {
    const {data} = await supa.from('msis').insert({
      user_id: UID, tarjeta: m.tarjeta, concepto: m.concepto,
      monto: m.monto, plazo: m.plazo, pago: m.pago,
      incluir: m.incluir||'SI', pago_actual: m.pagoActual||1,
      saldo_pendiente: m.saldoPendiente||0,
      fecha_compra: m.fechaCompra || null,
      fecha_agregado: m.fechaAgregado || todayStr()
    }).select().single();
    if(data) m.id = data.id;
  } catch(e){ console.warn('saveMsiDB:', e); }
}
async function delMsiDB(mid){
  // v3.50.2: soft-delete — preserva fotografía pasada
  try {
    const hoyStr = todayStr();
    await supa.from('msis').update({fecha_eliminado: hoyStr}).eq('id', mid);
  } catch(e){ console.warn('delMsiDB:', e); }
}
async function updateMsiDB(m){
  if(!m.id) return;
  try {
    await supa.from('msis').update({
      incluir: m.incluir, pago_actual: m.pagoActual,
      saldo_pendiente: m.saldoPendiente
    }).eq('id', m.id);
  } catch(e){ console.warn('updateMsiDB:', e); }
}

async function saveDeuDB(d){
  try {
    const {data} = await supa.from('deudas').insert({
      user_id: UID, concepto: d.concepto, monto: d.monto,
      plazo: d.plazo, pago: d.pago, freq: d.freq,
      ini: d.ini, adq: d.adq||'',
      fecha_agregado: d.fechaAgregado||todayStr(),
      tipo: d.tipo||'normal',
      num_asignado: d.numAsignado||null
    }).select().single();
    if(data) d.id = data.id;
  } catch(e){ console.warn('saveDeuDB:', e); }
}
async function delDeuDB(did){
  try { await supa.from('deudas').delete().eq('id', did); }
  catch(e){ console.warn('delDeuDB:', e); }
}

async function saveHistDB(h){
  try {
    const payload = {
      user_id: UID, periodo: h.periodo, ini: h.ini, fin: h.fin,
      sueldo: h.sueldo, extras: h.extras,
      total_perc: h.totalPerc, total_dedu: h.totalDedu,
      disponible: h.disponible, ahorro: h.ahorro,
      total_svc: h.totalSvc, total_deu: h.totalDeu,
      total_msi: h.totalMsi, total_mov: h.totalMov, total_otros: h.totalOtros,
      desglose: h.desglose ? JSON.stringify(h.desglose) : null,
      auto: !!h.auto,
      guardado_el: new Date().toISOString()
    };
    const {data, error} = await supa.from('historial').insert(payload).select().single();
    if(error){
      console.error('❌ saveHistDB error:', error);
      // Fallback: si falla por columnas inexistentes, intentar solo con las básicas
      const basico = {
        user_id: UID, periodo: h.periodo, ini: h.ini, fin: h.fin,
        sueldo: h.sueldo, extras: h.extras,
        total_perc: h.totalPerc, total_dedu: h.totalDedu,
        disponible: h.disponible, ahorro: h.ahorro,
        guardado_el: new Date().toISOString()
      };
      const {data:d2, error:e2} = await supa.from('historial').insert(basico).select().single();
      if(e2){ console.error('saveHistDB fallback failed:', e2); return; }
      if(d2) h.id = d2.id;
      alert('⚠️ Snapshot guardado SIN desglose detallado.\n\nNecesitas correr el SQL "migracion-historial-completo.sql" para guardar el desglose. Avísame.');
      return;
    }
    if(data) h.id = data.id;
  } catch(e){ console.error('❌ saveHistDB exception:', e); }
}

// ═══════════════════════════════════════════════════════
// PERIODOS
// ═══════════════════════════════════════════════════════
const MESES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];

function calcPeriodosDesdeHoy(){
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const periodos = [];
  // Generar suficientes: actual + 4 base + extra + margen
  const totalNecesarios = 4 + periodosExtra + 5;

  // FECHA DE INICIO DE USO: nunca generamos periodos antes de esta fecha.
  let fechaInicio = null;
  if(S.fechaInicioUso){
    fechaInicio = new Date(S.fechaInicioUso+'T12:00:00');
    fechaInicio.setHours(0,0,0,0);
  } else if(S.historial && S.historial.length > 0){
    // Fallback: si no hay fechaInicioUso pero sí hay snapshots, usar la fecha del más antiguo
    const inis = S.historial.map(h => h.ini ? new Date(h.ini) : null).filter(d => d);
    if(inis.length > 0){
      fechaInicio = new Date(Math.min(...inis.map(d => d.getTime())));
      fechaInicio.setHours(0,0,0,0);
    } else {
      fechaInicio = new Date(hoy);
    }
  } else {
    fechaInicio = new Date(hoy);
  }

  if(S.modo === 'QUINCENAL'){
    let y = hoy.getFullYear(), m = hoy.getMonth();
    let half = hoy.getDate() <= 15 ? 1 : 2;
    // Retroceder pero NUNCA antes de fechaInicio.
    // Comparamos contra fin del periodo (no ini), porque fechaInicio puede caer DENTRO
    // de un periodo (ej: fechaInicio=19abr, periodo 16-30abr → ese periodo SÍ debe existir).
    const maxRetro = 24; // máximo 24 quincenas atrás (1 año)
    for(let i=0; i<maxRetro; i++){
      let prevHalf = half - 1, prevM = m, prevY = y;
      if(prevHalf < 1){ prevHalf = 2; prevM--; if(prevM < 0){ prevM = 11; prevY--; } }
      const last = new Date(prevY, prevM+1, 0).getDate();
      const fin = prevHalf===1 ? new Date(prevY, prevM, 15) : new Date(prevY, prevM, last);
      if(fin < fechaInicio) break;
      half = prevHalf; m = prevM; y = prevY;
    }
    for(let i=0; i<totalNecesarios + maxRetro; i++){
      const last = new Date(y, m+1, 0).getDate();
      let ini, fin, lbl;
      if(half===1){
        ini = new Date(y,m,1); fin = new Date(y,m,15);
        lbl = `1-15 ${MESES[m]} ${y}`;
      } else {
        ini = new Date(y,m,16); fin = new Date(y,m,last);
        lbl = `16-${last} ${MESES[m]} ${y}`;
      }
      // Solo agregar si fin >= fechaInicio (el periodo termina en o después de la fecha de inicio)
      if(fin >= fechaInicio){
        periodos.push({lbl, ini, fin});
      }
      half++; if(half>2){ half=1; m++; if(m>11){m=0;y++;} }
      if(periodos.length >= totalNecesarios + 24) break;
    }
  } else {
    // SEMANAL: el día configurado (día de cobro) es el ÚLTIMO día del periodo
    const diasSem=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
    const diaIdx = diasSem.indexOf(S.diaSem||'Viernes');
    // Encontrar el PRÓXIMO día de cobro (hoy o adelante) = fin del periodo actual
    let finActual = new Date(hoy);
    let diff = diaIdx - finActual.getDay();
    if(diff < 0) diff += 7;
    finActual.setDate(finActual.getDate() + diff);
    // ini del periodo actual = fin - 6
    let iniActual = new Date(finActual); iniActual.setDate(finActual.getDate() - 6);

    // Retroceder pero NUNCA antes de fechaInicio
    while(true){
      const prev = new Date(iniActual); prev.setDate(iniActual.getDate() - 7);
      if(prev < fechaInicio) break;
      iniActual = prev;
    }
    // Generar desde iniActual hacia adelante
    const maxIters = totalNecesarios + 60; // safety
    for(let i=0; i<maxIters; i++){
      const ini = new Date(iniActual); ini.setDate(iniActual.getDate() + i*7);
      const fin = new Date(ini); fin.setDate(ini.getDate()+6);
      if(fin < fechaInicio){ continue; } // safety extra
      const lbl = `${ini.getDate()} ${MESES[ini.getMonth()]} — ${fin.getDate()} ${MESES[fin.getMonth()]} ${fin.getFullYear()}`;
      periodos.push({lbl, ini, fin});
      // Si ya tenemos suficientes futuros desde hoy, parar
      if(ini > hoy && periodos.length >= totalNecesarios + 12) break;
    }
  }
  return periodos;
}

let PERIODOS = calcPeriodosDesdeHoy();

// El periodo actual es siempre el índice 0 ya que generamos desde hoy
// ═══════════════════════════════════════════════════════
// v3.50.2 — Soft-delete de tarjetas/MSI/servicios
// ═══════════════════════════════════════════════════════
// Items con fecha_eliminado se mantienen en BD pero:
//  - Son INVISIBLES en periodos cuyo INI > fecha_eliminado.
//  - Son VISIBLES en periodos pasados (fotografía respetada).
//
// Regla precisa: el item se ve en el periodo navegado SI:
//   item.fechaEliminado es null (no eliminado), O
//   pIni <= item.fechaEliminado (la eliminación cayó dentro del
//   periodo o después, así que en este periodo el item aún "vivía")
function itemVisibleEnPeriodo(item, periodoIdx){
  if(!item) return false;
  if(!item.fechaEliminado) return true;
  const idx = (typeof periodoIdx === 'number') ? periodoIdx : S.periodoIdx;
  const p = PERIODOS[idx];
  if(!p) return true;
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const fEli = new Date(item.fechaEliminado+'T12:00:00'); fEli.setHours(0,0,0,0);
  // El item se ve si la eliminación cayó EN o DESPUÉS del inicio del periodo.
  return pIni <= fEli;
}

// Versión específica para arrays (helper conveniente)
function tarjetasVisibles(){ return S.tarjetas.filter(t => itemVisibleEnPeriodo(t)); }
function msisVisibles(){ return S.msis.filter(m => itemVisibleEnPeriodo(m)); }
function serviciosVisibles(){ return S.servicios.filter(s => itemVisibleEnPeriodo(s)); }

// "Activo HOY" = no eliminado o eliminación futura (para dropdowns de selección)
function itemActivoHoy(item){
  if(!item) return false;
  if(!item.fechaEliminado) return true;
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const fEli = new Date(item.fechaEliminado+'T12:00:00'); fEli.setHours(0,0,0,0);
  return hoy < fEli; // si hoy ya es >= eliminación → ya no está activo
}

function calcPeriodoActualIdx(){
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  for(let i=0; i<PERIODOS.length; i++){
    if(hoy >= PERIODOS[i].ini && hoy <= PERIODOS[i].fin) return i;
  }
  return 0;
}

function fmtDate(d){ return d.toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'}) }

// Offset entre periodo actual real y el que se está viendo
function getOffsetPeriodo(){
  return Math.max(0, S.periodoIdx - calcPeriodoActualIdx());
}

// Genera label de sub-periodo para MSI/deudas
// Y = quincenas/semanas hasta fecha límite de pago
// Z = número de plazo mensual (no cambia dentro del ciclo)
function subPeriodoLabel(pagoActual, fechaLimite){
  if(!fechaLimite) return null;
  const n = contarDiasCobro(fechaLimite); // total cobros en este ciclo
  const offset = getOffsetPeriodo();
  // Dentro del ciclo actual: cobro #1, #2... de n
  const cobroEnCiclo = (offset % n) + 1;
  // El plazo mensual = pagoActual + cuántos ciclos completos han pasado
  const ciclosCompletos = Math.floor(offset / n);
  const plazoMensual = pagoActual + ciclosCompletos;
  if(S.modo === 'QUINCENAL'){
    return `Quincena ${cobroEnCiclo} de ${n} · Pago mensual ${plazoMensual}`;
  } else {
    return `Semana ${cobroEnCiclo} de ${n} · Pago mensual ${plazoMensual}`;
  }
}

// ═══════════════════════════════════════════════════════
// TABS
// ═══════════════════════════════════════════════════════
function goTab(tabId, btn){
  document.querySelectorAll('.scr').forEach(s=>s.classList.remove('on'));
  document.querySelectorAll('.tab').forEach(b=>b.classList.remove('on'));
  const scr = document.getElementById('scr-'+tabId);
  if(scr) scr.classList.add('on');
  if(btn) btn.classList.add('on');
  // Update desktop topbar title
  const names={principal:'Principal',servicios:'Servicios',extras:'Extras',compras:'Compras TDC',tdc:'TDC',msi:'MSI',deudas:'Deudas',otros:'Otros Gastos',ahorro:'Ahorro',divisas:'Divisas'};
  if(id('dt-section-name')) id('dt-section-name').textContent = names[tabId]||tabId;
  renderAll();
}
// v3.51: Sincroniza pestañas top + sidebar al navegar via hipervínculo.
// Antes usaba un mapa fijo de índices que estaba desincronizado con el HTML real.
function goTabBtn(tabId){
  // Encontrar el botón top exacto por su atributo data o por su onclick
  const allTopTabs = document.querySelectorAll('.tab');
  let topBtn = null;
  allTopTabs.forEach(b => {
    const oc = b.getAttribute('onclick') || '';
    if(oc.includes(`'${tabId}'`)) topBtn = b;
  });
  goTab(tabId, topBtn);

  // También actualizar la pestaña activa en la sidebar (.sb-tab)
  document.querySelectorAll('.sb-tab').forEach(b => {
    b.classList.toggle('on', b.getAttribute('data-tab') === tabId);
  });
}

// ═══════════════════════════════════════════════════════
// MODALES
// ═══════════════════════════════════════════════════════
function openModal(mid){
  const el = document.getElementById(mid);
  el.classList.add('open');
  // Si es onboarding, marcamos como bloqueado (no se cierra al picar fuera)
  if(mid === 'm-onboard') el.setAttribute('data-blocked','1');
  // Precargar fecha al rango del periodo navegado (no HOY si estás navegando un pasado)
  const fi = document.querySelector(`#${mid} input[type=date]`);
  if(fi && !fi.value){
    fi.value = (typeof fechaDefaultPeriodo === 'function') ? fechaDefaultPeriodo() : todayStr();
  }
}
function closeModal(mid){
  const el = document.getElementById(mid);
  // Onboarding bloqueado: solo se cierra desde dentro (onbFinish lo libera)
  if(mid === 'm-onboard' && el && el.getAttribute('data-blocked') === '1') return;
  if(el) el.classList.remove('open');
}
document.addEventListener('click', function(e){
  document.querySelectorAll('.overlay.open').forEach(o => {
    // Si el modal está bloqueado (onboarding sin terminar), ignorar click fuera
    if(o.getAttribute('data-blocked') === '1') return;
    if(e.target === o) o.classList.remove('open');
  });
});
function todayStr(){
  // Fecha LOCAL del usuario (no UTC), para evitar desfase de timezone
  // Ej: a las 11pm en GMT-6, toISOString() da el día siguiente en UTC.
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}

// ═══════════════════════════════════════════════════════
// FORMAT
// ═══════════════════════════════════════════════════════
function mxn(n){ return '$'+Math.abs(n||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2}) }
function id(i){ return document.getElementById(i) }

// ═══════════════════════════════════════════════════════
// PERIODO NAVIGATION
// ═══════════════════════════════════════════════════════
// Periodos extra agregados manualmente (más allá de los 4 base)
function totalPeriodosDisponibles(){
  // Siempre: actual + 4 base + extra
  return 4 + periodosExtra;
}

function navPeriod(d){
  // Regenerar PERIODOS por si fechaInicioUso cambió
  PERIODOS = calcPeriodosDesdeHoy();
  const actualIdx = calcPeriodoActualIdx();
  const maxIdx = actualIdx + totalPeriodosDisponibles();
  const nuevo = S.periodoIdx + d;
  if(nuevo < 0) return;
  if(nuevo > maxIdx) return;
  S.periodoIdx = nuevo;
  save();
  window.renderAll();
}

function puedeAvanzar(){
  const actualIdx = calcPeriodoActualIdx();
  return S.periodoIdx < actualIdx + totalPeriodosDisponibles();
}

function puedeBorrarPeriodo(){
  // Solo se puede borrar si hay más de 4 periodos extra
  // Y solo se borra el último
  return periodosExtra > 0;
}

function agregarPeriodo(){
  periodosExtra++;
  // Regenerar periodos para asegurar que hay suficientes
  PERIODOS = calcPeriodosDesdeHoy();
  window.renderAll();
}

function borrarPeriodo(){
  if(!puedeBorrarPeriodo()) return;
  // Si estamos en el último periodo, retroceder uno
  const actualIdx = calcPeriodoActualIdx();
  const maxIdx = actualIdx + totalPeriodosDisponibles() - 1;
  if(S.periodoIdx >= maxIdx) S.periodoIdx = Math.max(0, maxIdx - 1);
  periodosExtra--;
  save();
  window.renderAll();
}

// v3.51: Borrar el snapshot guardado del periodo navegado actual.
// No afecta cálculos en vivo de otros periodos. Solo elimina la "foto"
// guardada. El periodo queda como si nunca se hubiera cerrado.
async function borrarSnapshotPeriodo(){
  const p = PERIODOS[S.periodoIdx];
  if(!p){ alert('No hay periodo activo'); return; }
  if(!S.historial || !S.historial.some(h => h.periodo === p.lbl)){
    alert('Este periodo no tiene snapshot guardado.');
    return;
  }
  if(!confirm(`¿Borrar el snapshot del periodo "${p.lbl}"?\n\nEsto borra la foto guardada en la base de datos. No afecta tus datos actuales ni los de otros periodos.`)) return;

  try {
    // Borrar de la BD
    await supa.from('historial').delete().eq('user_id', UID).eq('periodo', p.lbl);
    // Quitar del estado local
    S.historial = (S.historial || []).filter(h => h.periodo !== p.lbl);
    save();
    window.renderAll();
    alert(`Snapshot del periodo "${p.lbl}" eliminado.`);
  } catch(e){
    console.error('borrarSnapshotPeriodo error:', e);
    alert('Hubo un error al borrar el snapshot. Revisa la consola.');
  }
}
window.borrarSnapshotPeriodo = borrarSnapshotPeriodo;

function puedeMostrarSiguiente(){
  const actualIdx = calcPeriodoActualIdx();
  return S.periodoIdx <= actualIdx;
}

function renderPeriodoNav(){
  const actualIdx = calcPeriodoActualIdx();
  const maxIdx = actualIdx + totalPeriodosDisponibles();
  const p = PERIODOS[S.periodoIdx] || PERIODOS[PERIODOS.length-1];
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const lbl = p.lbl;

  // Sync ALL periodo labels across all sections
  const esActual = S.periodoIdx === actualIdx;
  const esPasado = S.periodoIdx < actualIdx;
  document.querySelectorAll('[id^=pnav-lbl]').forEach(el=>{
    el.textContent=lbl;
    el.classList.toggle('pnav-activo', esActual);
    el.classList.toggle('pnav-pasado', esPasado);
  });

  // Sync ALL prev/next buttons
  document.querySelectorAll('.pnav-btn-prev').forEach(b=>b.disabled=S.periodoIdx===0);
  document.querySelectorAll('.pnav-btn-next').forEach(b=>b.disabled=!puedeAvanzar());

  // Legacy button IDs
  ['btn-prev','btn-prev-dt','btn-prev-deu'].forEach(bid=>{
    const b=id(bid); if(b) b.disabled=S.periodoIdx===0;
  });
  ['btn-next','btn-next-dt','btn-next-deu'].forEach(bid=>{
    const b=id(bid); if(b) b.disabled=!puedeAvanzar();
  });

  // +/× buttons
  document.querySelectorAll('.pnav-btn-add').forEach(b=>{
    b.style.display='';
    b.title='Agregar periodo futuro';
  });
  document.querySelectorAll('.pnav-btn-del').forEach(b=>{
    b.disabled=!puedeBorrarPeriodo();
    b.title=puedeBorrarPeriodo()?'Borrar último periodo':'Mínimo 4 periodos futuros';
  });

  // v3.51: botón "trash" — borrar snapshot del periodo navegado.
  // Solo visible si el periodo navegado tiene snapshot en S.historial
  // (es un periodo PASADO ya guardado).
  const tieneSnap = !!(S.historial && p && S.historial.some(h=>h.periodo===p.lbl));
  document.querySelectorAll('.pnav-btn-trash').forEach(b=>{
    b.style.display = tieneSnap ? '' : 'none';
    b.title = 'Borrar snapshot guardado de este periodo';
  });

  // Modo labels
  document.querySelectorAll('[id^=modo-lbl]').forEach(el=>el.textContent=S.modo==='QUINCENAL'?'Quincenal':'Semanal');

  // Alerta cobro (solo en principal)
  const alertEl = id('cobro-alert');
  const txt = id('cobro-txt');
  if(alertEl && txt){
    const diasHastaIni = Math.round((p.ini - hoy)/(1000*60*60*24));
    if(hoy < p.ini){
      alertEl.className='alert pending';
      txt.textContent=`Próximo cobro en ${diasHastaIni} día${diasHastaIni===1?'':'s'} — ${fmtDate(p.ini)}`;
    } else if(hoy <= p.fin){
      alertEl.className='alert active';
      const diasRestantes = Math.round((p.fin - hoy)/(1000*60*60*24));
      txt.textContent=`Periodo activo ✓ — quedan ${diasRestantes} día${diasRestantes===1?'':'s'}`;
    } else {
      alertEl.className='alert closed';
      txt.textContent=`Periodo terminado — guárdalo para continuar`;
    }
  }

  // Banner cierre
  const banner = id('close-banner');
  if(banner){
    const esActual = S.periodoIdx === actualIdx;
    const esPasado = S.periodoIdx < actualIdx;
    // El periodo está "guardado" si hay un snapshot en historial con su label
    const yaGuardado = S.historial && S.historial.some(h => h.periodo === p.lbl);
    // Mostrar banner si:
    // - Es el periodo actual no guardado, O
    // - Es un periodo pasado SIN snapshot (recién desbloqueado, esperando re-guardar)
    const debeMostrar = !yaGuardado && !S.periodoCerrado && hoy >= p.ini && (esActual || esPasado);
    if(debeMostrar){
      banner.classList.add('show');
      const dias = Math.round((p.fin-hoy)/(1000*60*60*24));
      const titleEl = id('close-title');
      if(esPasado){
        if(titleEl) titleEl.textContent = 'Periodo desbloqueado';
        id('close-sub').textContent = `Edita los datos que necesites y vuelve a guardarlo.`;
      } else if(hoy > p.fin){
        if(titleEl) titleEl.textContent = 'Periodo terminado';
        id('close-sub').textContent = `El periodo ${lbl} ya terminó. Guárdalo para avanzar.`;
      } else {
        if(titleEl) titleEl.textContent = 'Periodo activo';
        id('close-sub').textContent = `Faltan ${dias} día${dias===1?'':'s'} para que termine. Guarda cuando quieras.`;
      }
    } else {
      banner.classList.remove('show');
    }
  }

  // Info desktop
  if(id('disp-fin')) id('disp-fin').textContent = fmtDate(p.fin);
  if(id('disp-next') && S.periodoIdx < PERIODOS.length-1){
    id('disp-next').textContent = fmtDate(PERIODOS[S.periodoIdx+1].ini);
  }
  if(id('disp-ahorro')) id('disp-ahorro').textContent = mxn(S.ahoMonto||0);
  if(id('disp-ahorro-acum')){
    const acumHist = S.historial.reduce((a,h)=>a+(h.ahorro||0),0);
    id('disp-ahorro-acum').textContent = mxn(acumHist + (S.ahoMonto||0));
  }

  // Desktop topbar
  const isDesktop = window.innerWidth >= 1080;
  document.querySelectorAll('.desktop-topbar').forEach(t=>t.style.display='none');
  if(isDesktop){
    document.querySelectorAll('.scr.on .desktop-topbar').forEach(t=>t.style.display='');
  }
}

// Crea un snapshot completo del periodo actual con desglose
function crearSnapshot(auto){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return null;
  // Calcular totales por categoría AHORA (mientras tenemos los datos en vivo)
  const sueldo = getSueldoPeriodo();
  const totalExtras = calcTotalExtras();
  const totalPerc = calcTotalPerc();
  const totalSvc = calcTotalSvc();
  const totalDeu = calcTotalDeu();
  const totalMsi = calcTotalMsi();
  const totalMov = calcTotalMov();
  const totalOtros = calcTotalOtros();
  const ahorro = S.ahoMonto||0;
  const totalDedu = calcTotalDedu();
  const disponible = calcDisponible();
  return {
    periodo: p.lbl, ini: p.ini.toISOString(), fin: p.fin.toISOString(),
    sueldo, extras: totalExtras,
    totalPerc, totalDedu, disponible, ahorro,
    // Totales por categoría (para que el render no haga $0 cuando se ve un snapshot)
    totalSvc, totalDeu, totalMsi, totalMov, totalOtros,
    guardadoEl: new Date().toISOString(),
    auto: !!auto,
    // Desglose detallado
    desglose: {
      servicios: S.servicios.map(s=>{
        const c = calcSvcEnPeriodo(s);
        return {concepto:s.concepto, monto:s.monto, cadacuanto:s.cadacuanto||1, diaPago:s.diaPago,
          pagoQuincena:c?c.pagoQuincena:0, nTotal:c?c.nTotal:1, quincenaActual:c?c.quincenaActual:1};
      }),
      deudas: S.deudas.map(d=>{
        const c = calcDeuEnPeriodo(d);
        return {concepto:d.concepto, pago:d.pago, freq:d.freq, dia:d.dia, plazo:d.plazo,
          pagoQuincena:c?c.pagoQuincena:0, plazoActual:c?c.plazoActual:1, nTotal:c?c.nTotal:1, quincenaActual:c?c.quincenaActual:1};
      }),
      msis: S.msis.map(m=>{
        const tar = S.tarjetas.find(t=>t.nombre===m.tarjeta);
        const c = tar ? calcMsiEnPeriodo(m, tar) : null;
        return {concepto:m.concepto, monto:m.monto, plazo:m.plazo, tarjeta:m.tarjeta, incluir:m.incluir,
          pagoQuincena:c?c.pagoQuincena:0, plazoActual:c?c.plazoActual:1, nTotal:c?c.nTotal:1, quincenaActual:c?c.quincenaActual:1};
      }),
      extras: S.extras.map(e=>({concepto:e.concepto, monto:e.monto, fecha:e.fecha})),
      otrosGastos: S.otrosGastos.filter(g=>gastoVisibleEnPeriodo(g)).map(g=>({concepto:g.concepto, monto:g.monto, fecha:g.fecha})),
      movimientos: S.movimientos.map(m=>({concepto:m.concepto, monto:m.monto, tarjeta:m.tarjeta, incluir:m.incluir}))
    }
  };
}

// Busca un snapshot guardado para el periodo que se está viendo
function getSnapshotActual(){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return null;
  return S.historial.find(h=>h.periodo===p.lbl) || null;
}

function cerrarPeriodo(){
  if(S.periodoCerrado) return;
  const p = PERIODOS[S.periodoIdx];
  if(!p) return;

  // Confirmación clara antes de guardar
  if(!confirm('¿Estás seguro? Una vez guardado, ya no podrás modificar este periodo.')) return;

  // Si YA existe un snapshot de este periodo (caso de re-guardar tras desbloquear),
  // borrarlo de BD y de S.historial antes de crear el nuevo. Así el nuevo
  // snapshot trae el desglose actualizado.
  const yaExiste = S.historial.some(h => h.periodo === p.lbl);
  if(yaExiste){
    supa.from('historial').delete().eq('user_id', UID).eq('periodo', p.lbl).then(()=>{}).catch(console.warn);
    S.historial = S.historial.filter(h => h.periodo !== p.lbl);
  }

  const snap = crearSnapshot(false);
  S.historial.push(snap);
  saveHistDB(snap).catch(console.warn);
  S.periodoCerrado = true;

  // Si este periodo fue REABIERTO previamente, NO avanzar plazos otra vez
  // (los plazos ya avanzaron en el cierre anterior, sería doble avance)
  const fueReabierto = (S.periodosReabiertos||[]).includes(p.lbl);

  if(!fueReabierto){
    // Avanzar MSI
    S.msis = S.msis.map(m=>{
      const nuevo = Math.min((m.pagoActual||1)+1, m.plazo);
      const saldoNuevo = Math.max(0,(m.plazo-nuevo)*(m.pago||0));
      if(m.id) supa.from('msis').update({pago_actual:nuevo,saldo_pendiente:saldoNuevo}).eq('id',m.id).catch(console.warn);
      return {...m, pagoActual:nuevo, saldoPendiente:saldoNuevo};
    }).filter(m=>m.pagoActual<=m.plazo);

    // Avanzar deudas
    S.deudas = S.deudas.map(d=>{
      const nuevo=(d.pagoActual||1)+1;
      const restantes=Math.max(0,d.pagosRestantes-1);
      const saldoNuevo=Math.max(0,restantes*(d.pago||0));
      if(d.id) supa.from('deudas').update({pago_actual:nuevo,pagos_restantes:restantes,saldo_pendiente:saldoNuevo}).eq('id',d.id).catch(console.warn);
      return {...d, pagoActual:nuevo, pagosRestantes:restantes, saldoPendiente:saldoNuevo};
    });
  } else {
    // Limpiar el flag — ya re-guardamos sin avanzar
    S.periodosReabiertos = (S.periodosReabiertos||[]).filter(x=>x!==p.lbl);
  }

  // Avanzar al periodo que contiene HOY solo si estamos cerrando el actual.
  // Si estamos cerrando un periodo pasado (re-guardado tras desbloquear), quedarse ahí.
  const idxHoy = (typeof calcPeriodoActualIdx === 'function') ? calcPeriodoActualIdx() : -1;
  const cerrandoActual = (S.periodoIdx === idxHoy);
  if(cerrandoActual && idxHoy >= 0){
    S.periodoIdx = idxHoy;
  }
  S.periodoCerrado = false;
  // NO borrar S.extras ni S.movimientos: el filtrado por fecha los separa por periodo,
  // y borrarlos eliminaría los de OTROS periodos también.
  save();
  setTimeout(()=>alert('✅ Periodo guardado correctamente'), 100);
  renderAll();
}

// Helper: ¿el periodo navegado está guardado/bloqueado (modo solo-lectura)?
function isPeriodoBloqueado(){
  const snap = (typeof getSnapshotActual === 'function') ? getSnapshotActual() : null;
  return !!snap;
}
window.isPeriodoBloqueado = isPeriodoBloqueado;

// Helper: ¿el periodo navegado es ANTERIOR al periodo actual real (HOY)?
function isPeriodoPasado(){
  const actualIdx = calcPeriodoActualIdx();
  return S.periodoIdx < actualIdx;
}
window.isPeriodoPasado = isPeriodoPasado;

// Helper: devuelve una fecha string que cae DENTRO del periodo navegado.
// Si el periodo contiene HOY → usa HOY.
// Si es pasado/futuro → usa el inicio del periodo.
function fechaDefaultPeriodo(){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return todayStr();
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);
  if(hoy >= pIni && hoy <= pFin) return todayStr();
  return _isoStr(pIni);
}
window.fechaDefaultPeriodo = fechaDefaultPeriodo;

// Desbloquea un periodo guardado borrando su snapshot.
// Útil cuando se quiere editar/agregar datos olvidados; después se vuelve a guardar.
// IMPORTANTE: marca el periodo como "ya avanzado" para que al re-guardar NO se vuelvan
// a avanzar plazos de deudas/MSI (evita doble avance).
window.desbloquearPeriodoGuardado = async function(ev){
  if(ev) ev.preventDefault();
  const snap = getSnapshotActual();
  if(!snap){ alert('No hay snapshot para desbloquear'); return; }
  if(!confirm(`¿Desbloquear el periodo "${snap.periodo}" para editar?\n\nPodrás agregar/eliminar datos. Cuando termines, debes guardarlo de nuevo con "Guardar y continuar".\n\n⚠️ Los plazos de deudas y MSI NO volverán a avanzar al re-guardar (ya avanzaron la primera vez).`)) return;

  try {
    // Borrar TODOS los snapshots del mismo periodo (manuales + auto)
    await supa.from('historial').delete().eq('user_id', UID).eq('periodo', snap.periodo);
    // Quitar del estado local
    S.historial = S.historial.filter(h => h.periodo !== snap.periodo);
    // Resetear ahorro al base del periodo (recalcular en vivo)
    if(S.ahoModo === 'pct'){
      const perc = calcTotalPerc();
      S.ahoMonto = Math.round(perc * (S.ahoPct||10) / 100);
    }
    // Marcar este periodo como "ya cerrado una vez" (para no re-avanzar plazos)
    if(!S.periodosReabiertos) S.periodosReabiertos = [];
    if(!S.periodosReabiertos.includes(snap.periodo)){
      S.periodosReabiertos.push(snap.periodo);
    }
    S.periodoCerrado = false;
    save();
    alert('✅ Periodo desbloqueado. Ahora puedes editarlo.\n\nCuando termines de agregar tus datos, presiona "Guardar y continuar" para volver a cerrarlo.');
    renderAll();
  } catch(e){
    console.error('Error desbloqueando:', e);
    alert('❌ Error al desbloquear: '+(e.message||e));
  }
};

function editarAntesCerrar(){
  id('close-banner').classList.remove('show');
}

// ═══════════════════════════════════════════════════════
// AUTO-GUARDADO INTELIGENTE
// Recorre TODOS los periodos anteriores al actual y guarda automáticamente
// cualquiera que NO tenga snapshot todavía. Usa los datos actuales (que es lo
// mejor que hay para periodos vencidos sin snapshot).
// IMPORTANTE: NO crea periodos ficticios. Solo guarda los que YA existen en PERIODOS
// (que ya respetan fecha_inicio_uso del usuario).
// ═══════════════════════════════════════════════════════
async function checkAutoGuardado(){
  const actualIdx = calcPeriodoActualIdx();
  if(actualIdx < 0) return;

  // Recorrer todos los periodos anteriores al actual
  let guardados = 0;
  const idxOriginal = S.periodoIdx;
  for(let i = 0; i < actualIdx; i++){
    const p = PERIODOS[i];
    if(!p) continue;
    const yaGuardado = S.historial && S.historial.some(h => h.periodo === p.lbl);
    if(yaGuardado) continue;

    try {
      // Posicionar temporalmente en ese periodo para que crearSnapshot use los datos correctos
      S.periodoIdx = i;
      const snap = crearSnapshot(true); // true = auto-guardado
      if(snap){
        S.historial.push(snap);
        await saveHistDB(snap);
        guardados++;
        console.log(`✅ Auto-guardado: ${p.lbl}`);
      }
    } catch(e){ console.warn('Auto-guardado falló para', p.lbl, ':', e); }
  }

  // Avanzar al periodo actual
  S.periodoIdx = actualIdx;
  S.periodoCerrado = false;
  if(guardados > 0) save();
}

// ══════════════════════════════════════════════════════
// LÓGICA DE CICLOS TDC
// ══════════════════════════════════════════════════════

// Cuenta quincenas/semanas desde una fecha hasta fecha límite (inclusive hoy si es día de cobro)
function contarDiasCobro(fechaLimiteStr, desdeStr=null){
  const desde = desdeStr ? new Date(desdeStr+'T12:00:00') : new Date();
  desde.setHours(0,0,0,0);
  const limite = new Date(fechaLimiteStr+'T12:00:00');
  if(limite < desde) return 0;
  let count = 0;
  if(S.modo === 'QUINCENAL'){
    const d = new Date(desde);
    while(d <= limite){
      const dia = d.getDate();
      const finMes = new Date(d.getFullYear(), d.getMonth()+1, 0).getDate();
      if(dia === 15 || dia === finMes) count++;
      d.setDate(d.getDate()+1);
    }
  } else {
    const diasSem=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
    const diaIdx = diasSem.indexOf(S.diaSem||'Viernes');
    const d = new Date(desde);
    while(d <= limite){
      if(d.getDay() === diaIdx) count++;
      d.setDate(d.getDate()+1);
    }
  }
  return count;
}

// Calcula el ciclo activo de una tarjeta según la fecha REAL de hoy
// Retorna { corteIni, corteFin, limite, cicloLabel }
function cicloActualTarjeta(tar, refFecha=null){
  const ref = refFecha ? new Date(refFecha) : new Date();
  ref.setHours(0,0,0,0);
  // Helper: fecha segura para día del mes (ajusta al último día si no existe)
  function fechaSegura(y, m, dia){
    const maxD = new Date(y, m+1, 0).getDate();
    const d = new Date(y, m, Math.min(dia, maxD));
    d.setHours(0,0,0,0);
    return d;
  }
  let corteIni = fechaSegura(ref.getFullYear(), ref.getMonth(), tar.corte);
  if(corteIni > ref) corteIni = fechaSegura(ref.getFullYear(), ref.getMonth()-1, tar.corte);
  let siguienteCorte = fechaSegura(corteIni.getFullYear(), corteIni.getMonth()+1, tar.corte);
  let corteFin = new Date(siguienteCorte); corteFin.setDate(corteFin.getDate()-1);
  let limite;
  if(tar.modo === 'DÍA DEL MES'){
    limite = fechaSegura(siguienteCorte.getFullYear(), siguienteCorte.getMonth(), tar.pago);
    if(limite <= siguienteCorte) limite = fechaSegura(siguienteCorte.getFullYear(), siguienteCorte.getMonth()+1, tar.pago);
  } else {
    limite = new Date(siguienteCorte); limite.setDate(siguienteCorte.getDate()+(tar.pago||20));
  }
  return {
    corteIni, corteFin, limite,
    limiteStr: limite.toISOString().split('T')[0],
    cicloLabel: `${corteIni.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})} → ${corteFin.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})}`
  };
}

// Ciclo VISIBLE = ciclo anterior al activo en tiempo real (siempre HOY)
function cicloVisibleTarjeta(tar){
  const cicloActivo = cicloActualTarjeta(tar); // HOY
  function fechaSegura(y, m, dia){
    const maxD = new Date(y, m+1, 0).getDate();
    const d = new Date(y, m, Math.min(dia, maxD));
    d.setHours(0,0,0,0);
    return d;
  }
  const corteIniVisible = fechaSegura(cicloActivo.corteIni.getFullYear(), cicloActivo.corteIni.getMonth()-1, tar.corte);
  let corteFin = new Date(cicloActivo.corteIni); corteFin.setDate(corteFin.getDate()-1);
  let limiteVisible;
  if(tar.modo === 'DÍA DEL MES'){
    limiteVisible = fechaSegura(cicloActivo.corteIni.getFullYear(), cicloActivo.corteIni.getMonth(), tar.pago);
    if(limiteVisible <= cicloActivo.corteIni) limiteVisible = fechaSegura(cicloActivo.corteIni.getFullYear(), cicloActivo.corteIni.getMonth()+1, tar.pago);
  } else {
    limiteVisible = new Date(cicloActivo.corteIni); limiteVisible.setDate(cicloActivo.corteIni.getDate()+(tar.pago||20));
  }
  return {
    corteIni: corteIniVisible, corteFin,
    limite: limiteVisible,
    limiteStr: limiteVisible.toISOString().split('T')[0],
    cicloLabel: `${corteIniVisible.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})} → ${corteFin.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})}`
  };
}

// ═══════════════════════════════════════════════════════
// v3.50 — Helper: fecha de agregado SINTÉTICA
// ═══════════════════════════════════════════════════════
// Cuando el usuario está navegando un periodo PASADO (ya pasó la fecha
// real) y agrega movs/MSI para corregirlo, no queremos usar todayStr()
// como fecha de agregado para el cálculo de quincenas — eso rompería
// el cálculo porque "hoy" cae después del periodo navegado.
//
// Regla: si el periodo navegado es PASADO → fecha sintética = "2 días
// antes del fin del periodo anterior al navegado" (simula que se
// agregó la compra justo antes de cerrar el periodo previo).
// Si el periodo navegado es ACTUAL o FUTURO → fecha = todayStr() normal.
function getFechaAgregadoSintetica(){
  const actualIdx = (typeof calcPeriodoActualIdx === 'function') ? calcPeriodoActualIdx() : 0;
  const navIdx = S.periodoIdx;
  if(navIdx >= actualIdx) return todayStr();
  const prevIdx = navIdx - 1;
  if(prevIdx < 0 || !PERIODOS[prevIdx]) return todayStr();
  const fin = new Date(PERIODOS[prevIdx].fin);
  fin.setHours(0,0,0,0);
  fin.setDate(fin.getDate() - 2);
  return _isoStrSafeFA(fin);
}

function _isoStrSafeFA(d){
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}

// Ciclo visible AJUSTADO al periodo navegado.
// Lógica robusta: avanza por ciclos según vaya haciendo falta.
// Para cada ciclo candidato, mostrarlo en el periodo cuyo rango incluye su límite de pago.
function cicloVisibleEnPeriodo(tar){
  const p = PERIODOS[S.periodoIdx];
  if(!p){ return cicloVisibleTarjeta(tar); }
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);

  function fechaSegura(y, m, dia){
    const maxD = new Date(y, m+1, 0).getDate();
    const d = new Date(y, m, Math.min(dia, maxD));
    d.setHours(0,0,0,0);
    return d;
  }

  // Obtener el ciclo visible "natural" (ciclo cuyo límite es el más cercano hacia adelante respecto a HOY)
  const cvDefault = cicloVisibleTarjeta(tar);

  // Si el límite del ciclo visible está DESPUÉS del fin del periodo navegado:
  // significa que el periodo navegado ya pasó (es anterior). Mostrar ciclo MÁS VIEJO.
  // Si el límite está ANTES del inicio del periodo navegado:
  // significa que ese ciclo ya se pagó. Avanzar a un ciclo posterior.
  let cv = cvDefault;

  // Iteración hacia atrás (periodos pasados): retroceder ciclos hasta que el límite caiga ≥ pIni
  let safety = 0;
  while(cv.limite > pFin && safety < 24){
    // Retroceder un ciclo
    const ny = cv.corteIni.getFullYear();
    const nm = cv.corteIni.getMonth() - 1;
    const corteIniPrev = fechaSegura(ny, nm, tar.corte);
    const corteFinPrev = new Date(cv.corteIni); corteFinPrev.setDate(corteFinPrev.getDate()-1);
    let limitePrev;
    if(tar.modo === 'DÍA DEL MES'){
      limitePrev = fechaSegura(cv.corteIni.getFullYear(), cv.corteIni.getMonth(), tar.pago);
      if(limitePrev <= cv.corteIni) limitePrev = fechaSegura(cv.corteIni.getFullYear(), cv.corteIni.getMonth()+1, tar.pago);
    } else {
      limitePrev = new Date(cv.corteIni); limitePrev.setDate(cv.corteIni.getDate()+(tar.pago||20));
    }
    cv = {
      corteIni: corteIniPrev, corteFin: corteFinPrev,
      limite: limitePrev,
      limiteStr: limitePrev.toISOString().split('T')[0],
      cicloLabel: `${corteIniPrev.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})} → ${corteFinPrev.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})}`
    };
    safety++;
  }

  // Iteración hacia adelante (periodos futuros): avanzar ciclos hasta que el límite caiga ≥ pIni
  safety = 0;
  while(cv.limite < pIni && safety < 24){
    // Avanzar un ciclo
    const ny = cv.corteIni.getFullYear();
    const nm = cv.corteIni.getMonth() + 1;
    const corteIni2 = fechaSegura(ny, nm, tar.corte);
    const corteIniNext = fechaSegura(corteIni2.getFullYear(), corteIni2.getMonth()+1, tar.corte);
    const corteFin2 = new Date(corteIniNext); corteFin2.setDate(corteFin2.getDate()-1);
    let limite2;
    if(tar.modo === 'DÍA DEL MES'){
      limite2 = fechaSegura(corteIniNext.getFullYear(), corteIniNext.getMonth(), tar.pago);
      if(limite2 <= corteIniNext) limite2 = fechaSegura(corteIniNext.getFullYear(), corteIniNext.getMonth()+1, tar.pago);
    } else {
      limite2 = new Date(corteIniNext); limite2.setDate(corteIniNext.getDate()+(tar.pago||20));
    }
    cv = {
      corteIni: corteIni2, corteFin: corteFin2,
      limite: limite2,
      limiteStr: limite2.toISOString().split('T')[0],
      cicloLabel: `${corteIni2.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})} → ${corteFin2.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})}`
    };
    safety++;
  }

  return cv;
}

// ═══════════════════════════════════════════════════════
// HELPERS MSI — encontrar n-ésimo día de cobro y siguiente periodo
// ═══════════════════════════════════════════════════════
function _isoStr(d){
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}

// Encuentra la fecha del n-ésimo día de cobro desde 'desde' (inclusive)
function findNthCobro(desde, n){
  const d = new Date(desde); d.setHours(0,0,0,0);
  let count = 0;
  if(S.modo === 'QUINCENAL'){
    for(let i=0; i<730; i++){
      const dia = d.getDate();
      const finMes = new Date(d.getFullYear(), d.getMonth()+1, 0).getDate();
      if(dia === 15 || dia === finMes){ count++; if(count === n) return new Date(d); }
      d.setDate(d.getDate()+1);
    }
  } else {
    const diasSem=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
    const diaIdx = diasSem.indexOf(S.diaSem||'Viernes');
    for(let i=0; i<730; i++){
      if(d.getDay()===diaIdx){ count++; if(count===n) return new Date(d); }
      d.setDate(d.getDate()+1);
    }
  }
  return new Date(desde);
}

// Encuentra el inicio del periodo SIGUIENTE al que contiene 'date'
function findNextPeriodStart(date){
  const d = new Date(date); d.setHours(0,0,0,0);
  if(S.modo === 'QUINCENAL'){
    return d.getDate() <= 15
      ? new Date(d.getFullYear(), d.getMonth(), 16)
      : new Date(d.getFullYear(), d.getMonth()+1, 1);
  } else {
    const diasSem=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
    const diaIdx = diasSem.indexOf(S.diaSem||'Viernes');
    const next = new Date(d);
    next.setDate(next.getDate()+1);
    while(next.getDay() !== diaIdx) next.setDate(next.getDate()+1);
    return next;
  }
}

// Avanza al siguiente ciclo de la tarjeta
function avanzarCiclo(cicloActual, tar){
  const siguienteCorteIni = new Date(cicloActual.corteFin);
  siguienteCorteIni.setDate(siguienteCorteIni.getDate()+1);
  return cicloActualTarjeta(tar, siguienteCorteIni);
}

// ═══════════════════════════════════════════════════════
// calcMsiEnPeriodo — LÓGICA COMPLETA
// ═══════════════════════════════════════════════════════
// El plazo avanza cuando se agotan las quincenas del plazo anterior.
// Primer plazo: nTotal se cuenta desde fechaAgregado hasta el límite del ciclo de la compra.
// Segundo plazo en adelante: nTotal se cuenta desde el inicio del periodo donde arranca
// el nuevo plazo hasta el nuevo límite.
function calcMsiEnPeriodo(m, tar){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return null;
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);

  const fComp = new Date((m.fechaCompra||todayStr())+'T12:00:00'); fComp.setHours(0,0,0,0);
  const fAgre = new Date((m.fechaAgregado||todayStr())+'T12:00:00'); fAgre.setHours(0,0,0,0);

  // Plazo inicial guardado (calculado desde fechaCompra al guardar el MSI,
  // o ajustado manualmente por el usuario)
  let plazoActual = m.pagoActual || 1;

  // Sincronizar cicloActual con plazoActual.
  // ESTRATEGIA: anclar al ciclo VISIBLE desde fAgre (el ciclo cuyo corte ya cerró
  // pero cuyo pago aún no llega). Ese es el plazo "actual" del usuario al momento
  // de agregar el MSI.
  // No dependemos de cálculos retroactivos por meses viejos (que pueden tener
  // particularidades de día hábil/festivo en el banco).
  const _saveIdx = S.periodoIdx;
  // Truco: para usar cicloVisibleTarjeta con fAgre como "hoy", llamamos a una
  // versión que reciba refDate. cicloActualTarjeta acepta refDate, pero cicloVisible
  // no. Calculamos manualmente:
  //   cicloVisible = ciclo anterior al cicloActivo desde fAgre
  const cicloActivoDesdeAgre = cicloActualTarjeta(tar, fAgre);
  // El ciclo "visible" es el que JUSTO terminó antes
  const dayBeforeCorte = new Date(cicloActivoDesdeAgre.corteIni);
  dayBeforeCorte.setDate(dayBeforeCorte.getDate()-1);
  let cicloActual = cicloActualTarjeta(tar, dayBeforeCorte);
  // Si la fecha límite del ciclo anterior ya venció antes de fAgre,
  // anclar al ciclo activo vigente para no cobrar un pago vencido ni brincar plazos.
  if(cicloActual.limite < fAgre){
    cicloActual = cicloActivoDesdeAgre;
  }

  // desdeConteo: para el primer plazo "contabilizado" (cuando se agregó el MSI),
  // contar desde fAgre. Para plazos siguientes, será reemplazado por el día siguiente
  // al límite anterior.
  let desdeConteo = new Date(fAgre);
  desdeConteo.setHours(0,0,0,0);

  // Iterar plazos hasta encontrar el que cubre el periodo navegado
  for(let safety = 0; safety < 300; safety++){
    const nTotal = Math.max(1, contarDiasCobro(cicloActual.limiteStr, _isoStr(desdeConteo)));

    // ¿Cuántos cobros hay ANTES del periodo navegado? (desdeConteo hasta pIni-1)
    const pIniMenos1 = new Date(pIni); pIniMenos1.setDate(pIniMenos1.getDate()-1);
    const cobrosAntes = contarDiasCobro(_isoStr(pIniMenos1), _isoStr(desdeConteo));

    if(cobrosAntes >= nTotal){
      // Este plazo se agotó ANTES del periodo navegado → avanzar plazo Y ciclo
      plazoActual++;
      if(plazoActual > m.plazo) return null; // liquidado

      // Guardar el límite del plazo que acabamos de pasar, ANTES de avanzar
      const limiteAnterior = new Date(cicloActual.limite);
      limiteAnterior.setHours(0,0,0,0);

      // Siguiente ciclo de la tarjeta (cada plazo = un ciclo)
      cicloActual = avanzarCiclo(cicloActual, tar);

      // El nuevo plazo empieza el día SIGUIENTE al límite del plazo anterior
      desdeConteo = new Date(limiteAnterior);
      desdeConteo.setDate(desdeConteo.getDate() + 1);
      desdeConteo.setHours(0,0,0,0);
      continue;
    }

    // El periodo navegado CAE dentro de este plazo
    // quincenaActual = cobros desde desdeConteo hasta pFin, limitado por nTotal
    const effectiveEnd = pFin < cicloActual.limite ? _isoStr(pFin) : cicloActual.limiteStr;
    const cobrosHastaFin = contarDiasCobro(effectiveEnd, _isoStr(desdeConteo));
    const quincenaActual = Math.min(nTotal, Math.max(1, cobrosHastaFin));

    const pagoMensual = (m.monto||0) / (m.plazo||1);
    const pagoQuincena = pagoMensual / nTotal;

    return { plazoActual, nTotal, quincenaActual, pagoMensual, pagoQuincena, cicloActual };
  }

  return null; // fallback
}

// Quincenas para calcTotalMsi (usa el periodo actual, no HOY)
function quincenasMsiDesdeHoy(tar, fechaCompra, fechaAgregado){
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const fComp = fechaCompra ? new Date(fechaCompra+'T12:00:00') : hoy;
  const fAgre = fechaAgregado ? new Date(fechaAgregado+'T12:00:00') : hoy;
  fComp.setHours(0,0,0,0); fAgre.setHours(0,0,0,0);
  const ciclo = cicloActualTarjeta(tar, fComp);
  const desde = fAgre > hoy ? hoy : fAgre;
  return Math.max(1, contarDiasCobro(ciclo.limiteStr, _isoStr(desde)));
}

// ═══════════════════════════════════════════════════════
// calcDeuSemanalOQuincenal — Nueva lógica para SEMANAL y QUINCENAL
// ═══════════════════════════════════════════════════════
function calcDeuSemanalOQuincenal(d){
  const p = PERIODOS[S.periodoIdx];
  if(!p || !d.ini) return null;
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);
  const hoy  = new Date(); hoy.setHours(0,0,0,0);

  const fIni = new Date(d.ini+'T12:00:00'); fIni.setHours(0,0,0,0);
  const fechasPago = [];
  if(d.freq === 'SEMANAL'){
    for(let n=0; n<d.plazo; n++){
      const f = new Date(fIni);
      f.setDate(fIni.getDate() + n*7);
      fechasPago.push(f);
    }
  } else { // QUINCENAL
    let y = fIni.getFullYear(), m = fIni.getMonth();
    let half = fIni.getDate() <= 15 ? 1 : 2;
    let count = 0;
    for(let i=0; i<500 && count<d.plazo; i++){
      const finMes = new Date(y, m+1, 0).getDate();
      const f = half === 1 ? new Date(y,m,15) : new Date(y,m,finMes);
      f.setHours(0,0,0,0);
      if(f >= fIni){ fechasPago.push(f); count++; }
      half++; if(half>2){ half=1; m++; if(m>11){m=0;y++;} }
    }
  }

  // REQ 1: si el último pago quedó antes del periodo actual, desaparece
  const ultimoPago = fechasPago[fechasPago.length-1];
  if(ultimoPago < pIni) return null;

  // ── DEUDA SEMANAL (igual que tanda sin premio) ──
  if(d.freq === 'SEMANAL'){
    const plazosEnPeriodo = [];
    fechasPago.forEach((fp, idx) => {
      if(perteneceAlPeriodoTanda(fp, pIni, pFin)){
        plazosEnPeriodo.push({ plazoNum: idx+1, fecha: fp });
      }
    });
    if(plazosEnPeriodo.length === 0) return null;

    const pagoPeriodo = plazosEnPeriodo.length * d.pago;
    const plazoActual = plazosEnPeriodo[0].plazoNum;
    const pagosYaHechos = plazoActual - 1;
    const totalPagar = d.pago * d.plazo;
    const saldoRestante = Math.max(0, totalPagar - pagosYaHechos * d.pago);

    return {
      modoRender: 'SEMANAL',
      plazosEnPeriodo,
      pagoPeriodo,
      pagoQuincena: pagoPeriodo,
      plazoActual,
      plazoFinalEnPeriodo: plazosEnPeriodo[plazosEnPeriodo.length-1].plazoNum,
      saldoRestante,
      totalPagar,
      fechaFinDeuda: ultimoPago
    };
  }

  // ── DEUDA QUINCENAL ──
  // Sueldo QUINCENAL: 1 pago completo en el periodo que contiene la fecha.
  if(S.modo === 'QUINCENAL'){
    let plazoActual = null;
    for(let i=0; i<fechasPago.length; i++){
      if(fechasPago[i] >= pIni && fechasPago[i] <= pFin){
        plazoActual = i+1;
        break;
      }
    }
    if(plazoActual === null) return null;
    const pagosYaHechos = plazoActual - 1;
    const totalPagar = d.pago * d.plazo;
    const saldoRestante = Math.max(0, totalPagar - pagosYaHechos * d.pago);

    return {
      modoRender: 'QUINCENAL_SUELDO_Q',
      pagoPeriodo: d.pago,
      pagoQuincena: d.pago,
      plazoActual,
      semanaEnPlazo: 1,
      semanasTotalesPlazo: 1,
      saldoRestante,
      totalPagar,
      fechaFinDeuda: ultimoPago,
      fechaPlazoActual: fechasPago[plazoActual-1]
    };
  }

  // Sueldo SEMANAL, deuda QUINCENAL: prorrateo por días de cobro
  function diasCobroEnRango(inicio, fin){
    if(inicio > fin) return [];
    const dias = [];
    for(let k=0; k<PERIODOS.length; k++){
      const f = new Date(PERIODOS[k].fin); f.setHours(0,0,0,0);
      if(f >= inicio && f <= fin) dias.push(f);
    }
    return dias;
  }

  let plazoActivoEnPeriodo = null;

  for(let i=0; i<fechasPago.length; i++){
    const plazoNum = i+1;
    const fechaPlazo = fechasPago[i];
    let inicioSeg;
    if(i === 0){
      inicioSeg = new Date(hoy);
    } else {
      inicioSeg = new Date(fechasPago[i-1]);
      inicioSeg.setDate(inicioSeg.getDate()+1);
    }
    inicioSeg.setHours(0,0,0,0);

    if(fechaPlazo < pIni) continue;
    if(inicioSeg > fechaPlazo) continue; // plazo sin ventana → saltar

    const diasCobro = diasCobroEnRango(inicioSeg, fechaPlazo);
    if(diasCobro.length === 0) continue; // sin días de cobro → saltar

    const enPeriodoActual = diasCobro.some(f => f >= pIni && f <= pFin);
    if(enPeriodoActual){
      plazoActivoEnPeriodo = { plazoNum, fechaPlazo, inicioSeg, diasCobro };
      break;
    }
  }

  if(!plazoActivoEnPeriodo) return null;

  const { plazoNum, fechaPlazo, diasCobro } = plazoActivoEnPeriodo;
  const semanasTotales = diasCobro.length;
  const idxCobroPeriodoActual = diasCobro.findIndex(f => f >= pIni && f <= pFin);
  const semanaActual = idxCobroPeriodoActual + 1;
  const pagoPeriodo = Math.round((d.pago / semanasTotales) * 100) / 100;
  const pagosYaHechos = plazoNum - 1;
  const totalPagar = d.pago * d.plazo;
  const saldoRestante = Math.max(0, totalPagar - pagosYaHechos * d.pago);

  return {
    modoRender: 'QUINCENAL_SUELDO_S',
    pagoPeriodo,
    pagoQuincena: pagoPeriodo,
    plazoActual: plazoNum,
    semanaEnPlazo: semanaActual,
    semanasTotalesPlazo: semanasTotales,
    saldoRestante,
    totalPagar,
    fechaFinDeuda: ultimoPago,
    fechaPlazoActual: fechaPlazo
  };
}

// ═══════════════════════════════════════════════════════
// calcDeuEnPeriodo — Router: MENSUAL → lógica original; SEM/QUIN → nueva
// ═══════════════════════════════════════════════════════
function calcDeuEnPeriodo(d){
  if(d.freq === 'SEMANAL' || d.freq === 'QUINCENAL'){
    const r = calcDeuSemanalOQuincenal(d);
    if(!r) return null;
    return {
      pagoQuincena: r.pagoQuincena,
      pagoActual: r.plazoActual,
      plazoActual: r.plazoActual,
      nTotal: r.semanasTotalesPlazo || 1,
      quincenaActual: r.semanaEnPlazo || 1,
      _nuevo: r
    };
  }
  return _calcDeuMensualOriginal(d);
}

// Lógica MENSUAL original (intacta)
function _calcDeuMensualOriginal(d){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return null;
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);

  if(!d.ini) return null;
  const fIni = new Date(d.ini+'T12:00:00'); fIni.setHours(0,0,0,0);
  const fAgre = d.fechaAgregado ? new Date(d.fechaAgregado+'T12:00:00') : new Date(fIni);
  fAgre.setHours(0,0,0,0);

  // Genera la N-ésima fecha de pago a partir de ini (n=0 → primer pago = ini)
  function getNthFechaPago(n){
    if(d.freq === 'MENSUAL'){
      const diaPago = fIni.getDate();
      const targetYear = fIni.getFullYear();
      const targetMonth = fIni.getMonth() + n;
      // Calcular primero el máximo día del mes destino (evita el desborde de JS)
      const maxDia = new Date(targetYear, targetMonth+1, 0).getDate();
      const diaFinal = Math.min(diaPago, maxDia);
      const f = new Date(targetYear, targetMonth, diaFinal);
      f.setHours(0,0,0,0);
      return f;
    } else if(d.freq === 'QUINCENAL'){
      let y = fIni.getFullYear(), m = fIni.getMonth();
      let half = fIni.getDate() <= 15 ? 1 : 2;
      let count = 0;
      for(let i=0; i<200; i++){
        const finMes = new Date(y, m+1, 0).getDate();
        const f = half === 1 ? new Date(y,m,15) : new Date(y,m,finMes);
        if(f >= fIni){ if(count === n) return f; count++; }
        half++; if(half>2){ half=1; m++; if(m>11){m=0;y++;} }
      }
      return fIni;
    } else { // SEMANAL
      const diasSem=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
      const diaIdx = diasSem.indexOf(d.dia||'Viernes');
      const cursor = new Date(fIni);
      while(cursor.getDay() !== diaIdx) cursor.setDate(cursor.getDate()+1);
      cursor.setDate(cursor.getDate() + n*7);
      return cursor;
    }
  }

  // ── CALCULAR pagoActual AUTOMÁTICAMENTE ──────────────────
  // Cuenta cuántas fechas de pago han llegado desde ini hasta hoy.
  // El pagoActual es el número del pago cuya fecha de vencimiento
  // es hoy o futura más próxima (el pago que se está cursando o próximo).
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  let pagoActual = 1;
  for(let n = 0; n < d.plazo; n++){
    const fp = getNthFechaPago(n);
    fp.setHours(0,0,0,0);
    if(fp <= hoy){
      // Esta fecha ya venció → este es como mínimo el pago actual
      pagoActual = n + 2; // el siguiente es el pendiente
    } else {
      break;
    }
  }
  pagoActual = Math.max(1, Math.min(pagoActual, d.plazo));

  // Si ya pasaron todos los pagos → liquidada
  if(getNthFechaPago(d.plazo - 1) < hoy) return null;

  // ── ITERAR DESDE pagoActual para encontrar el periodo navegado ──
  let plazoActual = pagoActual;

  for(let safety = 0; safety < 500; safety++){
    if(plazoActual > d.plazo) return null;

    // limitePago: fecha de vencimiento de este pago (índice base-0 = plazoActual-1)
    const limitePago = getNthFechaPago(plazoActual - 1);
    limitePago.setHours(0,0,0,0);

    // desdeConteo:
    // - Para el primer pago contabilizado (pagoActual) → desde fechaAgregado
    // - Para pagos siguientes → desde la fecha del pago anterior
    let desdeConteo;
    if(plazoActual === pagoActual){
      desdeConteo = new Date(fAgre);
    } else {
      desdeConteo = getNthFechaPago(plazoActual - 2);
    }
    desdeConteo.setHours(0,0,0,0);

    const nTotal = Math.max(1, contarDiasCobro(_isoStr(limitePago), _isoStr(desdeConteo)));

    // ¿Este plazo ya quedó antes del periodo navegado?
    const pIniMenos1 = new Date(pIni); pIniMenos1.setDate(pIniMenos1.getDate()-1);
    const cobrosAntes = contarDiasCobro(_isoStr(pIniMenos1), _isoStr(desdeConteo));
    const quincenasEnRango = contarDiasCobro(_isoStr(limitePago), _isoStr(desdeConteo));

    if(quincenasEnRango === 0 || cobrosAntes >= nTotal){
      plazoActual++;
      continue;
    }

    // ¿Este plazo empieza después del periodo navegado?
    if(limitePago < pIni){
      plazoActual++;
      continue;
    }

    // El periodo navegado cae dentro de este plazo
    const effectiveEnd = pFin < limitePago ? _isoStr(pFin) : _isoStr(limitePago);
    const cobrosHastaFin = contarDiasCobro(effectiveEnd, _isoStr(desdeConteo));
    const quincenaActual = Math.min(nTotal, Math.max(1, cobrosHastaFin));
    const pagoQuincena = d.pago / nTotal;

    return {
      plazoActual,
      nTotal,
      quincenaActual,
      pagoMensual: d.pago,
      pagoQuincena,
      limitePago,
      fechaFinDeuda: getNthFechaPago(d.plazo - 1),
      liquidado: false
    };
  }
  return null;
}

// ═══════════════════════════════════════════════════════
// v3.50 — evaluarCondicionesLimpieza (3 condiciones literales)
// ═══════════════════════════════════════════════════════
// Evalúa las 3 condiciones para "limpiar" movs TDC. Si las 3 se
// cumplen, también clasifica en Caso A o Caso B según dónde cayó
// el corte siguiente respecto al periodo navegado.
//
// Las 3 condiciones (sobre el ciclo visible EN EL PERIODO NAVEGADO):
//   C1: límite del ciclo visible ≤ pFin (ya cayó o cae dentro)
//   C2: corte siguiente ≤ pFin O aún no ha llegado (no quedó atrás)
//   C3: 0 quincenas pendientes entre pIni y el límite del ciclo visible
//
// Si las 3 son SÍ → debenLimpiarse = true → ventana avanza al ciclo nuevo.
//
// Casos (solo aplican cuando se limpia):
//   CASO A → corte cae en el periodo SIGUIENTE al que se limpia
//            (ej: corte 21, pago 11 — el corte 20 may cae después del
//             periodo 1-15 may donde se limpia con el límite 11 may)
//   CASO B → corte y límite cayeron juntos en el mismo periodo
//            (ej: corte 9, pago 2 — ambos en 1-15 may)
function evaluarCondicionesLimpieza(tar){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return null;
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);

  const cv = cicloVisibleEnPeriodo(tar);
  if(!cv) return null;

  // Corte siguiente del ciclo visible = cv.corteFin + 1 día
  const corteSiguiente = new Date(cv.corteFin);
  corteSiguiente.setDate(corteSiguiente.getDate() + 1);
  corteSiguiente.setHours(0,0,0,0);

  // C1: límite del ciclo visible ≤ pFin
  const c1 = cv.limite <= pFin;

  // C2: corte siguiente ≤ pFin O aún no ha llegado (no quedó atrás)
  const c2 = corteSiguiente >= pIni;

  // C3: 0 quincenas pendientes entre pIni y el límite del ciclo visible
  let c3;
  if(pIni > cv.limite){
    c3 = true;
  } else {
    const quincenasPendientes = contarDiasCobro(cv.limiteStr, _isoStr(pIni));
    c3 = (quincenasPendientes === 0);
  }

  const count = (c1?1:0) + (c2?1:0) + (c3?1:0);
  const limpia = (count === 3);

  // Caso A o B (solo cuando limpia):
  // - Caso B: corteSiguiente cae DENTRO del periodo navegado
  // - Caso A: corteSiguiente cae DESPUÉS del periodo navegado
  let caso = null;
  if(limpia){
    const corteEnPeriodo = corteSiguiente >= pIni && corteSiguiente <= pFin;
    caso = corteEnPeriodo ? 'B' : 'A';
  }

  // Tipo del periodo respecto al ciclo visible (para identificar A_corte):
  // - 'limite': el periodo donde limpia (contiene el límite)
  // - 'corte':  el periodo siguiente al limpio en Caso A (contiene el corte
  //             del ciclo nuevo, no su límite). Aquí se permiten compras
  //             nuevas hasta el día del corte.
  // - 'normal': otro tipo (no limpia y no es periodo del corte)
  let periodoTipo = 'normal';
  if(limpia){
    periodoTipo = 'limite';
  } else if(cv.corteFin >= pIni && cv.corteFin <= pFin){
    periodoTipo = 'corte';
  }

  return { c1, c2, c3, count, limpia, caso, periodoTipo,
           cicloVisible: cv, corteSiguiente,
           cicloActivo: cicloActualTarjeta(tar) };
}

// debenLimpiarse — true si las 3 condiciones se cumplen
function debenLimpiarse(tar){
  const ev = evaluarCondicionesLimpieza(tar);
  if(!ev) return false;
  return ev.limpia;
}

function movPerteneceAlCicloVisible(tar, fechaMov){
  if(!fechaMov) return true;
  const cv = cicloVisibleEnPeriodo(tar);
  const f = new Date(fechaMov+'T12:00:00');
  return f >= cv.corteIni && f <= cv.corteFin;
}

// Validar fecha de movimiento: debe estar dentro del ciclo visible
// ═══════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════
// calcSvcSemanal — Servicio semanal (ej: pasajes L-V)
// ═══════════════════════════════════════════════════════
// Basado en día de la semana (Lunes, Martes, etc.)
// Sueldo QUINCENAL: acumula las veces que cae ese día en el periodo
// Sueldo SEMANAL:   regla de anticipación (pFin, pFin+7]
function calcSvcSemanal(s, pIni, pFin, fechaBaseOverride){
  const diasSem = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
  const diaIdx = diasSem.indexOf(s.diaSemana || 'Lunes');
  if(diaIdx < 0) return null;

  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const fAgre = s.fechaAgregado ? new Date(s.fechaAgregado+'T12:00:00') : new Date(hoy);
  fAgre.setHours(0,0,0,0);

  // Si vino fechaBaseOverride (caso: agregado en periodo futuro), úsala como base.
  // Si no, usa el comportamiento normal: max(pIni, fAgre).
  const base = fechaBaseOverride
    ? new Date(fechaBaseOverride)
    : (fAgre > pIni ? fAgre : pIni);
  base.setHours(0,0,0,0);
  // El "no antes de agregar" deja de aplicar cuando hay override (porque fAgre estaría en futuro)
  const minPermitido = fechaBaseOverride ? base : fAgre;

  // Encontrar todas las fechas del día de la semana dentro de [base, pFin]
  // + para modo SEMANAL, rango extendido (pFin, pFin+7]
  const fechasEnPeriodo = [];
  const cursor = new Date(base);
  // Avanzar hasta el primer día-de-semana >= base
  while(cursor.getDay() !== diaIdx) cursor.setDate(cursor.getDate()+1);

  const rangoMax = new Date(pFin);
  if(S.modo === 'SEMANAL'){
    rangoMax.setDate(rangoMax.getDate()+7);
  }

  while(cursor <= rangoMax){
    const cur = new Date(cursor); cur.setHours(0,0,0,0);
    if(S.modo === 'QUINCENAL'){
      if(cur >= pIni && cur <= pFin && cur >= minPermitido) fechasEnPeriodo.push(cur);
    } else {
      // SEMANAL: anticipación (pFin, pFin+7]
      if(cur > pFin && cur <= rangoMax && cur >= minPermitido) fechasEnPeriodo.push(cur);
    }
    cursor.setDate(cursor.getDate()+7);
  }

  if(fechasEnPeriodo.length === 0) return null;

  const pagoPeriodo = fechasEnPeriodo.length * s.monto;
  return {
    pagoTotal: s.monto,
    pagoQuincena: pagoPeriodo,
    nTotal: fechasEnPeriodo.length,
    quincenaActual: 1,
    proxPago: fechasEnPeriodo[0],
    _esSemanal: true,
    _count: fechasEnPeriodo.length
  };
}

// ═══════════════════════════════════════════════════════
// calcSvcQuincenal — Servicio quincenal (15 y último del mes)
// ═══════════════════════════════════════════════════════
// Sueldo QUINCENAL: 1 pago por periodo (siempre coincide)
// Sueldo SEMANAL:   divide entre los días de cobro que caen entre HOY/quincena
//                   anterior y la fecha del pago
function calcSvcQuincenal(s, pIni, pFin, fechaBaseOverride){
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const fAgre = s.fechaAgregado ? new Date(s.fechaAgregado+'T12:00:00') : new Date(hoy);
  fAgre.setHours(0,0,0,0);

  // Si vino fechaBaseOverride (agregado en periodo futuro), usarla como base
  const base = fechaBaseOverride ? new Date(fechaBaseOverride) : fAgre;
  base.setHours(0,0,0,0);

  // Generar fechas quincenales (15 y último del mes) a partir de base
  // hasta unos meses adelante
  const fechasPago = [];
  let y = base.getFullYear(), m = base.getMonth();
  let half = base.getDate() <= 15 ? 1 : 2;
  for(let i=0; i<60; i++){
    const finMes = new Date(y, m+1, 0).getDate();
    const f = half === 1 ? new Date(y, m, 15) : new Date(y, m, finMes);
    f.setHours(0,0,0,0);
    if(f >= base) fechasPago.push(f);
    half++; if(half>2){ half=1; m++; if(m>11){m=0; y++;} }
    if(fechasPago.length > 30) break;
  }

  // Buscar qué fecha quincenal cae en el periodo actual
  if(S.modo === 'QUINCENAL'){
    const f = fechasPago.find(d => d >= pIni && d <= pFin);
    if(!f) return null;
    return {
      pagoTotal: s.monto,
      pagoQuincena: s.monto,
      nTotal: 1,
      quincenaActual: 1,
      proxPago: f,
      _esQuincenal: true
    };
  }

  // Sueldo SEMANAL: dividir entre días de cobro disponibles
  function diasCobroEnRango(ini, fin){
    if(ini > fin) return [];
    const dias = [];
    for(let k=0; k<PERIODOS.length; k++){
      const f = new Date(PERIODOS[k].fin); f.setHours(0,0,0,0);
      if(f >= ini && f <= fin) dias.push(f);
    }
    return dias;
  }

  // Para cada fecha de pago, definir la ventana de cobro:
  //   inicioSeg = max(HOY, fechaPago[n-1] + 1) ... o HOY si es primera vez
  // Buscar el primer pago activo cuya ventana incluya el periodo actual.
  let plazoActivo = null;
  for(let i=0; i<fechasPago.length; i++){
    const fechaPago = fechasPago[i];
    let inicioSeg;
    if(i === 0){
      // Si tenemos override (agregado en futuro), no se considera HOY como mínimo
      inicioSeg = fechaBaseOverride
        ? new Date(base)
        : new Date(Math.max(hoy.getTime(), fAgre.getTime()));
    } else {
      inicioSeg = new Date(fechasPago[i-1]);
      inicioSeg.setDate(inicioSeg.getDate()+1);
    }
    inicioSeg.setHours(0,0,0,0);
    if(fechaPago < pIni) continue;
    if(inicioSeg > fechaPago) continue;
    const diasCobro = diasCobroEnRango(inicioSeg, fechaPago);
    if(diasCobro.length === 0) continue;
    const enActual = diasCobro.some(f => f >= pIni && f <= pFin);
    if(enActual){
      plazoActivo = { fechaPago, diasCobro };
      break;
    }
  }

  if(!plazoActivo) return null;
  const semanasTotales = plazoActivo.diasCobro.length;
  const idxActual = plazoActivo.diasCobro.findIndex(f => f >= pIni && f <= pFin);
  const semanaActual = idxActual + 1;
  const pagoPeriodo = Math.round((s.monto / semanasTotales) * 100) / 100;
  return {
    pagoTotal: s.monto,
    pagoQuincena: pagoPeriodo,
    nTotal: semanasTotales,
    quincenaActual: semanaActual,
    proxPago: plazoActivo.fechaPago,
    _esQuincenal: true
  };
}

// ═══════════════════════════════════════════════════════
// calcSvcEnPeriodo — Servicios con quincenas, como deudas pero sin plazo
// ═══════════════════════════════════════════════════════
function calcSvcEnPeriodo(s){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return null;
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);

  // ── LÓGICA DE FECHA DE INICIO PARA EL CÁLCULO ──
  // Caso especial: si el usuario AGREGÓ el servicio estando en un periodo
  // futuro al de HOY, no debe aparecer en periodos anteriores a ese.
  // Para detectar esto, guardamos `periodoAgregadoLbl` (el lbl del periodo
  // que estaba seleccionado al crear el servicio).
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  let fechaBase = null;
  if(s.periodoAgregadoLbl){
    // Buscar el índice del periodo donde se agregó
    const idxAgreg = PERIODOS.findIndex(per => per.lbl === s.periodoAgregadoLbl);
    if(idxAgreg >= 0){
      // Si el periodo VISIBLE (S.periodoIdx) es ANTERIOR al periodo en que se agregó,
      // el servicio NO debe aparecer (todavía no existía en ese momento).
      if(S.periodoIdx < idxAgreg) return null;
      // Si el periodo visible es EL MISMO o POSTERIOR al de agregado:
      //   - Si es el periodo de agregado y ese periodo es futuro a HOY: base = pIni
      //   - Si es periodo posterior al de agregado: base = pIni (lógica normal)
      //   - Si el periodo de agregado contiene a HOY (caso normal): base = HOY (lógica vieja)
      let idxHoy = -1;
      for(let i=0; i<PERIODOS.length; i++){
        const pi = new Date(PERIODOS[i].ini); pi.setHours(0,0,0,0);
        const pf = new Date(PERIODOS[i].fin); pf.setHours(0,0,0,0);
        if(hoy >= pi && hoy <= pf){ idxHoy = i; break; }
      }
      // Solo si el periodo de agregado es POSTERIOR al periodo de hoy:
      // usar inicio del periodo visible como base
      if(idxHoy >= 0 && idxAgreg > idxHoy){
        fechaBase = new Date(pIni);
      }
    }
  }

  // ── NUEVO: Servicios SEMANAL y QUINCENAL ──
  if(s.freqSvc === 'SEMANAL'){
    return calcSvcSemanal(s, pIni, pFin, fechaBase);
  }
  if(s.freqSvc === 'QUINCENAL'){
    return calcSvcQuincenal(s, pIni, pFin, fechaBase);
  }

  // Legacy: servicios sin diaPago usan el cálculo viejo
  if(!s.diaPago){
    const n = s.fecha ? contarDiasCobro(s.fecha) : (S.modo==='QUINCENAL'?2:4.33)*s.cadacuanto;
    return { pagoTotal: s.monto, pagoQuincena: s.monto/Math.max(1,n), nTotal: Math.max(1,Math.round(n)), quincenaActual: 1 };
  }

  const diaPago = s.diaPago;
  const cadaMeses = s.cadacuanto || 1;
  const fAgre = s.fechaAgregado ? new Date(s.fechaAgregado+'T12:00:00') : new Date();
  fAgre.setHours(0,0,0,0);

  function getNextPayDate(from, offset){
    // Si el servicio tiene fecha de próximo pago (bimestral, trimestral, semestral, anual),
    // anclar exactamente a esa fecha y avanzar de cadaMeses en cadaMeses.
    if(s.proxPago && cadaMeses > 1){
      const baseP = new Date(s.proxPago+'T12:00:00');
      baseP.setHours(0,0,0,0);
      const bY = baseP.getFullYear(), bM = baseP.getMonth(), bD = baseP.getDate();
      const targetM = bM + offset * cadaMeses;
      const maxTarget = new Date(bY, targetM+1, 0).getDate();
      const d = new Date(bY, targetM, Math.min(bD, maxTarget));
      d.setHours(0,0,0,0);
      return d;
    }
    // Mensual: mismo mes de 'from', día = diaPago (ajustado al max del mes)
    const y = from.getFullYear(), m = from.getMonth();
    const maxMesActual = new Date(y, m+1, 0).getDate();
    const diaActual = Math.min(diaPago, maxMesActual);
    let d = new Date(y, m, diaActual);
    d.setHours(0,0,0,0);
    if(d < from){
      const maxSig = new Date(y, m+2, 0).getDate();
      const diaSig = Math.min(diaPago, maxSig);
      d = new Date(y, m+1, diaSig);
      d.setHours(0,0,0,0);
    }
    if(offset > 0){
      const dY = d.getFullYear(), dM = d.getMonth();
      const targetM = dM + offset * cadaMeses;
      const maxTarget = new Date(dY, targetM+1, 0).getDate();
      const diaTarget = Math.min(diaPago, maxTarget);
      d = new Date(dY, targetM, diaTarget);
      d.setHours(0,0,0,0);
    }
    return d;
  }

  let desdeConteo = fechaBase ? new Date(fechaBase) : new Date(fAgre);
  desdeConteo.setHours(0,0,0,0);
  // Para getNextPayDate, también usar la base correcta (fechaBase si vino, sino fAgre)
  const baseParaCiclo = fechaBase ? new Date(fechaBase) : new Date(fAgre);
  baseParaCiclo.setHours(0,0,0,0);
  let ciclo = 0;

  for(let safety = 0; safety < 200; safety++){
    const limitePago = getNextPayDate(baseParaCiclo, ciclo);

    if(limitePago <= desdeConteo){
      ciclo++;
      continue;
    }

    const nTotal = Math.max(1, contarDiasCobro(_isoStr(limitePago), _isoStr(desdeConteo)));

    const pIniMenos1 = new Date(pIni); pIniMenos1.setDate(pIniMenos1.getDate()-1);
    const cobrosAntes = contarDiasCobro(_isoStr(pIniMenos1), _isoStr(desdeConteo));

    const quincenasEnRango = contarDiasCobro(_isoStr(limitePago), _isoStr(desdeConteo));
    if(quincenasEnRango === 0 || cobrosAntes >= nTotal){
      desdeConteo = new Date(limitePago);
      ciclo++;
      continue;
    }

    const effectiveEnd = pFin < limitePago ? _isoStr(pFin) : _isoStr(limitePago);
    const cobrosHastaFin = contarDiasCobro(effectiveEnd, _isoStr(desdeConteo));
    const quincenaActual = Math.min(nTotal, Math.max(1, cobrosHastaFin));

    return {
      pagoTotal: s.monto,
      pagoQuincena: s.monto / nTotal,
      nTotal,
      quincenaActual,
      proxPago: limitePago
    };
  }
  return { pagoTotal: s.monto, pagoQuincena: s.monto/2, nTotal: 2, quincenaActual: 1 };
}

function calcTotalSvc(){
  // v3.50.2: respetar soft-delete
  return S.servicios.filter(s => itemVisibleEnPeriodo(s)).reduce((a,s)=>{
    const calc = calcSvcEnPeriodo(s);
    return a + (calc ? calc.pagoQuincena : 0);
  },0);
}

// Devuelve los extras que pertenecen al periodo navegado actualmente (filtrado por fecha)
function extrasDelPeriodoActual(){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return [];
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);
  return S.extras.filter(e => {
    if(e.fecha){
      const f = new Date(e.fecha+'T12:00:00'); f.setHours(0,0,0,0);
      return f >= pIni && f <= pFin;
    }
    // Sin fecha: usar periodo_idx como fallback solo si existe
    if(typeof e.periodo_idx === 'number'){
      return e.periodo_idx === S.periodoIdx;
    }
    return false;
  });
}

function calcTotalExtras(){ return extrasDelPeriodoActual().reduce((a,e)=>a+e.monto,0) }

// MSI: pago mensual ÷ quincenas desde HOY. Solo los míos van a deducciones.
function calcTotalMsi(){
  // v3.50.2: respetar soft-delete y usar calcMsiEnPeriodo para cuadrar con el periodo navegado
  return S.msis.filter(m=>m.incluir==='SI' && itemVisibleEnPeriodo(m)).reduce((a,m)=>{
    const tar = S.tarjetas.find(t=>t.nombre===m.tarjeta);
    if(!tar || !itemVisibleEnPeriodo(tar)) return a;
    const calc = calcMsiEnPeriodo(m, tar);
    if(!calc) return a;
    return a + calc.pagoQuincena;
  },0);
}

// ═══════════════════════════════════════════════════════════════
// CALCULAR INFO DE TARJETA EN EL PERIODO NAVEGADO (v3.50)
// ═══════════════════════════════════════════════════════════════
// Devuelve un objeto con toda la info que necesitan los renders y los totales.
//
// Estructura:
// {
//   cv: ciclo visible en el periodo navegado,
//   nTotal: # de quincenas en las que se divide el pago COMPLETO del ciclo,
//   quincenaActual: en cuál vamos respecto al periodo navegado,
//   movsTodos: movs del ciclo visible (ordenados por fecha — viejos arriba),
//   movsConQ: array enriquecido [{mov, q, qT, esViejo, esNuevo}] (solo Caso A_corte),
//   totalMio, totalNoMio: suma de movs del ciclo visible,
//   pagoQuincenaMio, pagoQuincenaNoMio: total / nTotal,
//   pagoEstePerodoMio, pagoEstePerodoNoMio: lo que efectivamente se paga este periodo
//      (en Caso A_corte mezcla viejas Q2/2 + nuevas Q1/1),
//   limiteStr, limiteFmt: fecha límite del ciclo visible,
//   modoCaso: 'A_limite' | 'A_corte' | 'B' | 'normal',
//   evCond: resultado de evaluarCondicionesLimpieza,
//   standby: false (compat hacia atrás, ya no aplica con la lógica nueva)
// }
function calcInfoTarjetaEnPeriodo(tar){
  const p = PERIODOS[S.periodoIdx];
  if(!p) return null;
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);

  const cv = cicloVisibleEnPeriodo(tar);
  if(!cv) return null;

  const ev = evaluarCondicionesLimpieza(tar);
  if(!ev) return null;

  // Movs del ciclo visible (respetando soft-delete)
  const movsTodos = S.movimientos.filter(m =>
    m.tarjeta === tar.nombre &&
    itemVisibleEnPeriodo(m) &&
    movPerteneceAlCicloVisible(tar, m.fecha)
  );
  // Ordenar por fecha (viejos primero, nuevos al final)
  movsTodos.sort((a, b) => (a.fecha||'').localeCompare(b.fecha||''));

  const totalMio = movsTodos.filter(m => m.incluir === 'SI').reduce((a, m) => a + m.monto, 0);
  const totalNoMio = movsTodos.filter(m => m.incluir === 'NO').reduce((a, m) => a + m.monto, 0);

  // Modo del caso para el render:
  // 'A_limite' = Caso A en el periodo donde limpia (el que contiene el límite)
  // 'A_corte'  = Caso A en el periodo siguiente (que contiene el corte del nuevo ciclo)
  // 'B'        = Caso B en el periodo donde limpia
  // 'normal'   = no aplica caso especial
  let modoCaso = 'normal';
  if(ev.limpia){
    modoCaso = ev.caso === 'A' ? 'A_limite' : 'B';
  } else if(ev.periodoTipo === 'corte'){
    modoCaso = 'A_corte';
  }

  // ─── Cálculo de quincenas ───
  // Reglas:
  //  - A_limite, A_corte, B: las quincenas se cuentan desde cv.corteIni
  //    (día siguiente al corte anterior) hasta cv.limite. Esto captura el
  //    rango [límite anterior, límite nuevo] = típicamente 2 quincenas.
  //  - normal (no limpia, no es periodo de corte): comportamiento tradicional,
  //    desde el mov más antiguo o cv.corteIni.
  let desdeConteo;
  if(modoCaso === 'A_limite' || modoCaso === 'A_corte' || modoCaso === 'B'){
    desdeConteo = new Date(cv.corteIni);
    desdeConteo.setHours(0,0,0,0);
  } else {
    if(movsTodos.length > 0){
      const fs = movsTodos.map(m => new Date(m.fecha+'T12:00:00'));
      fs.sort((a,b) => a-b);
      desdeConteo = new Date(fs[0]); desdeConteo.setHours(0,0,0,0);
    } else {
      desdeConteo = new Date(cv.corteIni); desdeConteo.setHours(0,0,0,0);
    }
    if(desdeConteo < cv.corteIni){
      desdeConteo = new Date(cv.corteIni);
      desdeConteo.setHours(0,0,0,0);
    }
  }

  const nTotal = Math.max(1, contarDiasCobro(cv.limiteStr, _isoStr(desdeConteo)));

  // Quincena actual respecto al periodo navegado
  const effectiveEnd = pFin < cv.limite ? _isoStr(pFin) : cv.limiteStr;
  const cobrosHastaFin = contarDiasCobro(effectiveEnd, _isoStr(desdeConteo));
  const quincenaActual = Math.min(nTotal, Math.max(1, cobrosHastaFin));

  const pagoQuincenaMio = totalMio / nTotal;
  const pagoQuincenaNoMio = totalNoMio / nTotal;

  // ─── Movs enriquecidos con Q (solo Caso A_corte) ───
  // En Caso A_corte: los movs viejos están en Q2/2 (se agregaron en el periodo
  // anterior), los nuevos están en Q1/1 (su única quincena cae en este periodo).
  let movsConQ = null;
  let pagoEstePerodoMio = pagoQuincenaMio;
  let pagoEstePerodoNoMio = pagoQuincenaNoMio;

  if(modoCaso === 'A_corte'){
    movsConQ = movsTodos.map(m => {
      const fAgr = m.fechaAgregado || m.fecha || '';
      const fAgrDate = fAgr ? new Date(fAgr+'T12:00:00') : null;
      if(fAgrDate) fAgrDate.setHours(0,0,0,0);
      const esViejo = fAgrDate && fAgrDate < pIni; // se agregó antes de este periodo
      const esNuevo = !esViejo;
      let q, qT;
      if(esViejo){
        q = quincenaActual; // ej: Q2/2
        qT = nTotal;
      } else {
        // Nuevo: una sola quincena (la que cae en este periodo)
        const nNuevo = Math.max(1, contarDiasCobro(cv.limiteStr, _isoStr(pIni)));
        q = 1;
        qT = nNuevo;
      }
      return { mov: m, q, qT, esViejo, esNuevo };
    });

    // Pago efectivo = viejos / nTotal + nuevos / nNuevo
    const movsViejos = movsConQ.filter(x => x.esViejo);
    const movsNuevos = movsConQ.filter(x => x.esNuevo);
    const totalViejoMio = movsViejos.filter(x => x.mov.incluir === 'SI').reduce((a, x) => a + x.mov.monto, 0);
    const totalViejoNoMio = movsViejos.filter(x => x.mov.incluir === 'NO').reduce((a, x) => a + x.mov.monto, 0);
    const totalNuevoMio = movsNuevos.filter(x => x.mov.incluir === 'SI').reduce((a, x) => a + x.mov.monto, 0);
    const totalNuevoNoMio = movsNuevos.filter(x => x.mov.incluir === 'NO').reduce((a, x) => a + x.mov.monto, 0);
    const nNuevo = movsNuevos.length > 0 ? movsNuevos[0].qT : 1;
    pagoEstePerodoMio = (totalViejoMio / nTotal) + (totalNuevoMio / nNuevo);
    pagoEstePerodoNoMio = (totalViejoNoMio / nTotal) + (totalNuevoNoMio / nNuevo);
  }

  return {
    cv, nTotal, quincenaActual,
    movsTodos, movsConQ,
    totalMio, totalNoMio,
    pagoQuincenaMio, pagoQuincenaNoMio,
    pagoEstePerodoMio, pagoEstePerodoNoMio,
    limiteStr: cv.limiteStr,
    limiteFmt: cv.limite.toLocaleDateString('es-MX',{day:'numeric',month:'long'}),
    modoCaso, evCond: ev,
    standby: false  // compat hacia atrás
  };
}

// Compatibilidad: tarjetaEnStandby siempre false con la lógica nueva
function tarjetaEnStandby(tar){
  return false;
}

// Total a descontar de la tarjeta en el periodo navegado (v3.50):
// Usa pagoEstePerodoMio (mezcla viejas + nuevas en Caso A_corte; idéntico a
// pagoQuincenaMio en otros casos).
function calcTotalMovPorTarjeta(tar){
  const info = calcInfoTarjetaEnPeriodo(tar);
  if(!info) return 0;
  return info.pagoEstePerodoMio || 0;
}

function calcTotalMov(){
  // v3.50.2: respetar soft-delete de tarjetas
  return S.tarjetas.filter(t => itemVisibleEnPeriodo(t)).reduce((a,t)=>a+calcTotalMovPorTarjeta(t),0);
}

function calcTotalTDC(){ return calcTotalMov() }  // MSI va separado
function calcTotalTDCConMSI(){ return calcTotalMov()+calcTotalMsi() }

function calcTotalDeu(){
  return S.deudas.reduce((a,d)=>{
    if(d.tipo==='tanda'){
      const ct = calcTandaEnPeriodo(d);
      if(!ct) return a;
      return a + ct.pagoPeriodo;
    }
    const calc = calcDeuEnPeriodo(d);
    if(!calc) return a;
    return a + calc.pagoQuincena;
  },0);
}
function calcTotalPerc(){ return getSueldoPeriodo()+calcTotalExtras() }
function calcTotalDedu(){ return calcTotalSvc()+calcTotalMov()+calcTotalMsi()+calcTotalDeu()+calcTotalOtros()+(S.ahoMonto||0) }
function calcDisponible(){ return calcTotalPerc()-calcTotalDedu() }

// ═══════════════════════════════════════════════════════
// RENDER PRINCIPAL
// ═══════════════════════════════════════════════════════
function renderPrincipal(){
  const snap = getSnapshotActual();
  // DEBUG: log para diagnóstico
  if(snap) console.log('📊 Snapshot del periodo:', JSON.stringify({
    periodo: snap.periodo,
    tieneTotales: typeof snap.totalSvc === 'number',
    tieneDesglose: !!snap.desglose,
    desgloseKeys: snap.desglose ? Object.keys(snap.desglose) : null,
    serviciosCount: snap.desglose?.servicios?.length || 0,
    deudasCount: snap.desglose?.deudas?.length || 0,
    primerServicio: snap.desglose?.servicios?.[0] || null
  }, null, 2));
  const label = S.modo==='QUINCENAL'?'quincena':'semana';

  // Use snapshot data if viewing a past saved period, otherwise live data
  let sueldo, extras, totalPerc, svc, tdc, msiTotal, deu, otros, aho, totalDedu, disp;
  if(snap){
    sueldo = snap.sueldo||0;
    extras = snap.extras||0;
    totalPerc = snap.totalPerc||0;
    // Preferir totales por categoría guardados directamente (snapshots a partir de v3.45)
    if(typeof snap.totalSvc === 'number'){
      svc = snap.totalSvc;
      deu = snap.totalDeu||0;
      msiTotal = snap.totalMsi||0;
      tdc = snap.totalMov||0;
      otros = snap.totalOtros||0;
    } else if(snap.desglose){
      // Snapshots viejos con desglose: reconstruir
      svc = (snap.desglose.servicios||[]).reduce((a,s)=>{
        const pq = s.pagoQuincena || 0;
        return a + (pq > 0 ? pq : (s.monto||0) / 2);
      }, 0);
      deu = (snap.desglose.deudas||[]).reduce((a,d)=>{
        const pq = d.pagoQuincena || 0;
        return a + (pq > 0 ? pq : (d.pago||0) / 2);
      }, 0);
      msiTotal = (snap.desglose.msis||[]).filter(m=>m.incluir==='SI').reduce((a,m)=>{
        const pq = m.pagoQuincena || 0;
        return a + (pq > 0 ? pq : ((m.monto||0)/(m.plazo||1)/2));
      }, 0);
      tdc = (snap.desglose.movimientos||[]).filter(m=>m.incluir==='SI').reduce((a,m)=>a+m.monto,0)/2;
      otros = (snap.desglose.otrosGastos||[]).reduce((a,g)=>a+g.monto,0);
    } else {
      // Snapshot SIN desglose (legacy): calcular en vivo aproximado
      svc = calcTotalSvc();
      deu = calcTotalDeu();
      msiTotal = calcTotalMsi();
      tdc = calcTotalMov();
      otros = calcTotalOtros();
    }
    aho = snap.ahorro||0;
    totalDedu = snap.totalDedu||0;
    disp = snap.disponible||0;
  } else {
    sueldo = getSueldoPeriodo();
    extras = calcTotalExtras();
    totalPerc = sueldo+extras;
    svc = calcTotalSvc();
    tdc = calcTotalMov();
    msiTotal = calcTotalMsi();
    deu = calcTotalDeu();
    otros = calcTotalOtros();
    aho = S.ahoMonto||0;
    totalDedu = svc+tdc+msiTotal+deu+otros+aho;
    disp = totalPerc-totalDedu;
  }

  id('p-sueldo').textContent = mxn(sueldo);
  id('p-extras').textContent = mxn(extras);
  id('tot-perc').textContent = mxn(totalPerc);
  id('d-svc').textContent = '-'+mxn(svc);
  id('d-tdc').textContent = '-'+mxn(tdc);
  if(id('d-msi')) id('d-msi').textContent = '-'+mxn(msiTotal);
  id('d-deu').textContent = '-'+mxn(deu);
  if(id('d-otros')) id('d-otros').textContent = '-'+mxn(otros);
  id('d-aho').textContent = '-'+mxn(aho);
  id('tot-dedu').textContent = '-'+mxn(totalDedu);
  id('disponible').textContent = (disp<0?'-':'')+mxn(disp);
  if(id('disponible-m')) id('disponible-m').textContent = (disp<0?'-':'')+mxn(disp);
  // REQ 4: pintar en rojo cuando el disponible del periodo es negativo
  const dispEl = id('disponible');
  if(dispEl) dispEl.style.color = disp<0 ? 'var(--red)' : '';
  const dispElM = id('disponible-m');
  if(dispElM) dispElM.style.color = disp<0 ? 'var(--red)' : '';
  if(id('disp-ahorro')) id('disp-ahorro').textContent = mxn(aho);

  // Desglose de periodo guardado
  const desgloseEl = id('periodo-desglose');
  if(desgloseEl){
    if(snap){
      const d = snap.desglose || null;
      let html = `<div class="card" style="border-left:3px solid var(--blue)">
        <div class="card-hdr"><span>Desglose del periodo ${snap.auto?'(auto-guardado)':''}</span>
          <span style="font-size:10px;color:var(--text3)">${snap.guardadoEl?new Date(snap.guardadoEl).toLocaleDateString('es-MX'):''}  — solo lectura</span>
        </div>`;

      // Si NO hay desglose pero hay totales, mostrar resumen por categoría
      if(!d){
        if(snap.totalSvc || snap.totalDeu || snap.totalMsi || snap.totalMov || snap.totalOtros){
          html += `<div class="row"><div class="row-l">Servicios</div><div class="row-a neg">-${mxn(snap.totalSvc||0)}</div></div>`;
          html += `<div class="row"><div class="row-l">Deudas</div><div class="row-a neg">-${mxn(snap.totalDeu||0)}</div></div>`;
          html += `<div class="row"><div class="row-l">MSI</div><div class="row-a neg">-${mxn(snap.totalMsi||0)}</div></div>`;
          html += `<div class="row"><div class="row-l">Movimientos TDC</div><div class="row-a neg">-${mxn(snap.totalMov||0)}</div></div>`;
          html += `<div class="row"><div class="row-l">Otros gastos</div><div class="row-a neg">-${mxn(snap.totalOtros||0)}</div></div>`;
          html += `<div class="row"><div class="row-l">Ahorro</div><div class="row-a neg">-${mxn(snap.ahorro||0)}</div></div>`;
          html += `<div class="row" style="font-weight:700;border-top:1px solid var(--border);margin-top:6px;padding-top:6px"><div class="row-l">Disponible</div><div class="row-a pos">${mxn(snap.disponible||0)}</div></div>`;
        } else {
          html += `<div style="padding:14px;text-align:center;color:var(--text3);font-size:12px">Snapshot guardado sin desglose detallado.</div>`;
        }
      } else {
        // Servicios
        if(d.servicios?.length){
          html += `<div class="sec-l">Servicios</div>`;
          d.servicios.forEach(s=>{
            const pq = s.pagoQuincena || ((s.monto||0)/2); // fallback
            html += `<div class="row"><div class="row-l">${s.concepto} <span style="color:var(--text3);font-size:10px">Q${s.quincenaActual}/${s.nTotal} · ${mxn(s.monto)}/${(s.cadacuanto||1)>1?s.cadacuanto+'m':'mes'}</span></div><div class="row-a neg">-${mxn(pq)}</div></div>`;
          });
        }

        // Deudas
        if(d.deudas?.length){
          html += `<div class="sec-l">Deudas</div>`;
          d.deudas.forEach(dd=>{
            const pq = dd.pagoQuincena || ((dd.pago||0)/2);
            html += `<div class="row"><div class="row-l">${dd.concepto} <span style="color:var(--text3);font-size:10px">Q${dd.quincenaActual}/${dd.nTotal} · Plazo ${dd.plazoActual}/${dd.plazo} · ${mxn(dd.pago)}/${dd.freq?.toLowerCase()||'mes'}</span></div><div class="row-a neg">-${mxn(pq)}</div></div>`;
          });
        }

        // MSI
        if(d.msis?.length){
          html += `<div class="sec-l">MSI</div>`;
          d.msis.forEach(m=>{
            const pq = m.pagoQuincena || ((m.monto||0)/(m.plazo||1)/2);
            html += `<div class="row"><div class="row-l">${m.concepto} <span style="color:var(--text3);font-size:10px">${m.tarjeta} · Q${m.quincenaActual}/${m.nTotal} · Plazo ${m.plazoActual}/${m.plazo}</span></div><div class="row-a neg">-${mxn(pq)}</div></div>`;
          });
        }

        // Extras
        if(d.extras?.length){
          html += `<div class="sec-l">Extras</div>`;
          d.extras.forEach(e=>{
            html += `<div class="row"><div class="row-l">${e.concepto} <span style="color:var(--text3);font-size:10px">${e.fecha||''}</span></div><div class="row-a pos">+${mxn(e.monto)}</div></div>`;
          });
        }

        // Otros gastos
        if(d.otrosGastos?.length){
          html += `<div class="sec-l">Otros gastos</div>`;
          d.otrosGastos.forEach(g=>{
            html += `<div class="row"><div class="row-l">${g.concepto}</div><div class="row-a neg">-${mxn(g.monto)}</div></div>`;
          });
        }

        // Movimientos TDC
        if(d.movimientos?.length){
          html += `<div class="sec-l">Movimientos TDC</div>`;
          d.movimientos.forEach(m=>{
            html += `<div class="row"><div class="row-l">${m.concepto} <span style="color:var(--text3);font-size:10px">${m.tarjeta}${m.incluir==='NO'?' (excluido)':''}</span></div><div class="row-a neg">-${mxn(m.monto)}</div></div>`;
          });
        }
      }

      html += `</div>`;
      desgloseEl.innerHTML = html;
      desgloseEl.style.display = 'block';
    } else {
      desgloseEl.style.display = 'none';
      desgloseEl.innerHTML = '';
    }
  }

  // Métricas de mes y año basadas en periodos del historial
  const p = PERIODOS[S.periodoIdx];
  const mesActual = p ? p.ini.getMonth() : new Date().getMonth();
  const anioActual = p ? p.ini.getFullYear() : new Date().getFullYear();

  // Filtrar historial por mes y año
  let ganMes = 0, gasMes = 0, ganAnio = 0, gasAnio = 0;
  S.historial.forEach(h=>{
    // Parsear el periodo label para obtener mes/año
    // Intentar extraer fecha del campo ini o del label
    let fecha = null;
    if(h.ini) fecha = new Date(h.ini+'T12:00:00');
    if(!fecha || isNaN(fecha)){
      // Intentar parsear del label (ej: "16-30 Abr 2026" o "16 Abr — 22 Abr 2026")
      const parts = (h.periodo||'').match(/(\d{4})/);
      const mesMatch = (h.periodo||'').match(/(Ene|Feb|Mar|Abr|May|Jun|Jul|Ago|Sep|Oct|Nov|Dic)/);
      if(parts && mesMatch){
        const yr = parseInt(parts[1]);
        const mi = MESES.indexOf(mesMatch[1]);
        fecha = new Date(yr, mi, 1);
      }
    }
    if(!fecha || isNaN(fecha)) return;

    const hMes = fecha.getMonth();
    const hAnio = fecha.getFullYear();

    // Año
    if(hAnio === anioActual){
      ganAnio += (h.totalPerc||0);
      gasAnio += (h.totalDedu||0);
    }
    // Mes (mismo mes Y mismo año)
    if(hMes === mesActual && hAnio === anioActual){
      ganMes += (h.totalPerc||0);
      gasMes += (h.totalDedu||0);
    }
  });

  // Sumar periodo actual solo si NO tiene snapshot (no está cerrado)
  if(!snap){
    ganMes += totalPerc;
    gasMes += totalDedu;
    ganAnio += totalPerc;
    gasAnio += totalDedu;
  }

  id('m-mes-g').textContent = mxn(ganMes);
  id('m-mes-r').textContent = mxn(gasMes);
  // REQ 4: Disponible nunca muestra negativo (si disp<0 → 0). Acumulado año igual.
  id('m-disp').textContent = mxn(Math.max(0, disp));
  id('m-ano-g').textContent = mxn(ganAnio);
  id('m-ano-r').textContent = mxn(gasAnio);
  id('m-acum').textContent = mxn(Math.max(0, ganAnio-gasAnio));

  // Ahorro acumulado = solo periodos cerrados del historial
  const ahorroAcum = S.historial.reduce((a,h)=>a+(h.ahorro||0),0);
  if(id('m-ahorro-acum')) id('m-ahorro-acum').textContent = mxn(ahorroAcum);

  if(id('disp-ahorro-acum')){
    const acumHist = S.historial.reduce((a,h)=>a+(h.ahorro||0),0);
    id('disp-ahorro-acum').textContent = mxn(acumHist + (snap?0:(S.ahoMonto||0)));
  }

  // Sueldo input — readonly si período guardado o fijo
  const inpSueldo = id('inp-sueldo');
  const esReadOnly = !!snap || S.sueldoFijo;
  if(inpSueldo && !document.activeElement.isSameNode(inpSueldo)){
    inpSueldo.value = sueldo || '';
  }
  if(inpSueldo){
    inpSueldo.readOnly = esReadOnly;
    inpSueldo.style.opacity = esReadOnly ? '0.6' : '1';
    inpSueldo.style.cursor = esReadOnly ? 'not-allowed' : '';
  }
  if(snap){
    id('fijo-note').innerHTML = `Periodo guardado — navegas en modo lectura · <a href="#" onclick="desbloquearPeriodoGuardado(event)" style="color:var(--blue);text-decoration:underline;font-weight:600">Desbloquear para editar</a>`;
    id('fijo-note').className = 'ibox';
  } else {
    id('fijo-note').textContent = S.sueldoFijo
      ? 'Sueldo fijo — desactiva el toggle para editar'
      : 'Sueldo editable — cambia el monto y se guarda para este periodo';
    id('fijo-note').className = S.sueldoFijo ? 'ibox' : 'wbox';
  }

  const togFijo = id('tog-fijo');
  if(togFijo) togFijo.classList.toggle('on', S.sueldoFijo);
  const togFijoDt = id('tog-fijo-dt');
  if(togFijoDt) togFijoDt.classList.toggle('on', S.sueldoFijo);

  // Actualizar tarjeta de USD del dashboard si la sección Divisas está activa
  if(S.secciones && S.secciones.divisas === true && typeof renderDivisas === 'function'){
    renderDivisas().catch(()=>{});
  }
}

// ═══════════════════════════════════════════════════════
// RENDER SERVICIOS
// ═══════════════════════════════════════════════════════
function freqLabel(n){
  const labels = {1:'mensual',2:'bimestral',3:'trimestral',6:'semestral',12:'anual'};
  return labels[n] || `cada ${n} meses`;
}
// Devuelve string con la fecha del próximo pago de un servicio, o '' si no aplica
// regla "no se muestra próximo pago si caen varios eventos por periodo".
// Si quieres el objeto Date crudo, usa calcProxPagoSvcDate(s).
function calcProxPagoSvc(s){
  const r = calcProxPagoSvcDate(s);
  if(!r) return '';
  // Regla: si cae más de un evento en el periodo (semanal+sueldo quincenal),
  // no se muestra próxima fecha (igual que deudas semanal+quincenal).
  if(s.freqSvc === 'SEMANAL' && S.modo === 'QUINCENAL') return '';
  return fmtTandaFecha(r);
}

// Devuelve la fecha (Date) del próximo pago de un servicio según el periodo
// actual visible. Maneja MENSUAL, BIMESTRAL+, SEMANAL y QUINCENAL.
function calcProxPagoSvcDate(s){
  const p = PERIODOS[S.periodoIdx];
  const refFin = p ? new Date(p.fin) : new Date();
  refFin.setHours(0,0,0,0);
  let refIni = p ? new Date(p.ini) : new Date();
  refIni.setHours(0,0,0,0);
  const hoy = new Date(); hoy.setHours(0,0,0,0);

  // Si el servicio se agregó ESTANDO EN UN PERIODO FUTURO, la base mínima
  // para buscar es el INICIO de ese periodo (no hoy ni el periodo visible).
  // Esto evita que aparezcan notificaciones / próximos pagos para fechas
  // anteriores al inicio del primer periodo "real" del servicio.
  let baseMinima = null;
  if(s.periodoAgregadoLbl){
    const idxAgreg = PERIODOS.findIndex(per => per.lbl === s.periodoAgregadoLbl);
    if(idxAgreg >= 0){
      const pAgreg = PERIODOS[idxAgreg];
      const pIniAgreg = new Date(pAgreg.ini); pIniAgreg.setHours(0,0,0,0);
      // Solo aplicar si el periodo de agregado es posterior al periodo visible
      // y/o posterior a HOY (para evitar afectar comportamiento normal)
      // Buscar idx del periodo que contiene HOY
      let idxHoy = -1;
      for(let i=0; i<PERIODOS.length; i++){
        const pi = new Date(PERIODOS[i].ini); pi.setHours(0,0,0,0);
        const pf = new Date(PERIODOS[i].fin); pf.setHours(0,0,0,0);
        if(hoy >= pi && hoy <= pf){ idxHoy = i; break; }
      }
      if(idxHoy >= 0 && idxAgreg > idxHoy){
        // Sí, fue agregado en un periodo futuro al de hoy.
        // La fecha más temprana del próximo pago debe ser >= pIniAgreg.
        baseMinima = pIniAgreg;
      }
    }
  }

  // Helper: fecha segura ajustada al último día del mes si excede
  function fechaSegura(y, m, dia){
    const maxD = new Date(y, m+1, 0).getDate();
    const d = new Date(y, m, Math.min(dia, maxD));
    d.setHours(0,0,0,0);
    return d;
  }

  // Compute "desde" para iniciar la búsqueda: max(hoy, refIni, baseMinima)
  function calcDesde(){
    let desde = hoy;
    if(refIni > desde) desde = refIni;
    if(baseMinima && baseMinima > desde) desde = baseMinima;
    return new Date(desde);
  }

  // ── SEMANAL: próximo día de la semana ──
  if(s.freqSvc === 'SEMANAL'){
    const diasSem = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
    const diaIdx = diasSem.indexOf(s.diaSemana || 'Lunes');
    if(diaIdx < 0) return null;
    const desde = calcDesde();
    const cur = new Date(desde);
    while(cur.getDay() !== diaIdx) cur.setDate(cur.getDate()+1);
    cur.setHours(0,0,0,0);
    return cur;
  }

  // ── QUINCENAL: 15 y último día del mes ──
  if(s.freqSvc === 'QUINCENAL'){
    const desde = calcDesde();
    desde.setHours(0,0,0,0);
    let y = desde.getFullYear(), m = desde.getMonth();
    let half = desde.getDate() <= 15 ? 1 : 2;
    for(let i=0; i<10; i++){
      const finMes = new Date(y, m+1, 0).getDate();
      const f = half === 1 ? new Date(y, m, 15) : new Date(y, m, finMes);
      f.setHours(0,0,0,0);
      if(f >= desde) return f;
      half++; if(half>2){ half=1; m++; if(m>11){m=0; y++;} }
    }
    return null;
  }

  // ── Legacy MENSUAL/Bimestral/etc ──
  if(!s.diaPago) return null;
  const dia = s.diaPago;
  const cadaMeses = s.cadacuanto || 1;
  if(cadaMeses === 1){
    // Si el servicio se agregó en periodo futuro: la primera fecha válida
    // es el día N estrictamente DESPUÉS del inicio del periodo de agregado.
    // (Si el día N coincide con el inicio del periodo, ese día NO se cobra,
    //  porque el servicio "apenas inició" — el primer pago real es el siguiente)
    if(baseMinima){
      let y = baseMinima.getFullYear(), m = baseMinima.getMonth();
      let prox = fechaSegura(y, m, dia);
      // Avanzar mientras prox <= baseMinima (estricto > para excluir el día de inicio)
      while(prox <= baseMinima){
        m++;
        prox = fechaSegura(y, m, dia);
        if(prox.getFullYear() > y + 5) break; // safety
      }
      return prox;
    }
    let prox = fechaSegura(refFin.getFullYear(), refFin.getMonth(), dia);
    if(prox <= refFin) prox = fechaSegura(refFin.getFullYear(), refFin.getMonth()+1, dia);
    return prox;
  } else {
    if(s.proxPago){
      let prox = new Date(s.proxPago+'T12:00:00'); prox.setHours(0,0,0,0);
      const minRef = baseMinima || refFin;
      while(prox <= minRef){
        const newM = prox.getMonth() + cadaMeses;
        prox = fechaSegura(prox.getFullYear(), newM, prox.getDate());
      }
      return prox;
    }
    return null;
  }
}
function renderSvc(){
  const list = id('svc-list');
  const label = S.modo==='QUINCENAL'?'quincena':'semana';
  const bloq = isPeriodoBloqueado();
  if(!S.servicios.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin servicios — agrega el primero</div>';
    id('tot-svc').textContent='$0.00'; return;
  }
  // v3.50.2: respetar soft-delete
  const serviciosVis = S.servicios.filter(s => itemVisibleEnPeriodo(s));
  // Filtrar servicios que no aplican a este periodo (creados en periodo posterior)
  const visibles = serviciosVis.map(s=>({s, i:S.servicios.indexOf(s), calc:calcSvcEnPeriodo(s)})).filter(o=>o.calc!==null);
  if(!visibles.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin servicios activos en este periodo</div>';
    id('tot-svc').textContent='$0.00'; return;
  }
  list.innerHTML = visibles.map(({s,i,calc})=>{
    const freq = s.freqSvc==='SEMANAL' ? 'Semanal'+(s.diaSemana?' · '+s.diaSemana:'')
              : s.freqSvc==='QUINCENAL' ? 'Quincenal'
              : freqLabel(s.cadacuanto||1);
    const subLetra = S.modo==='SEMANAL' ? 'S' : 'Q';
    const ocultarSub = (s.freqSvc==='SEMANAL' && S.modo==='SEMANAL') ||
                       (s.freqSvc==='QUINCENAL' && S.modo==='QUINCENAL');
    const sublbl = (!ocultarSub && calc && calc.nTotal>=1) ? `${subLetra}${calc.quincenaActual}/${calc.nTotal}` : '';
    const proxFecha = calcProxPagoSvc(s);
    const diaInfo = (s.freqSvc!=='SEMANAL' && s.freqSvc!=='QUINCENAL' && s.diaPago) ? ' · día '+s.diaPago : '';
    return `<div class="svc">
      <div class="svc-info">
        <div class="svc-name">${s.concepto}</div>
        <div class="svc-sub">${freq}${diaInfo}${sublbl?' · '+sublbl:''}</div>
        ${proxFecha?`<div style="font-size:11px;color:var(--text2);margin-top:3px">Próximo pago: <strong style="color:var(--text)">${proxFecha}</strong></div>`:''}
      </div>
      <div class="svc-right">
        <div style="font-size:13px;font-weight:700;font-family:var(--mono);color:var(--text2)">${mxn(s.monto)}</div>
        <div style="font-size:11px;color:var(--teal);margin-top:2px">-${mxn(calc?calc.pagoQuincena:0)} / ${label}</div>
      </div>
      ${bloq?'':`<span class="ch-del" onclick="borrarSvc(${i})">×</span>`}
    </div>`;
  }).join('');
  id('tot-svc').textContent = '-'+mxn(calcTotalSvc());
}

// ═══════════════════════════════════════════════════════
// RENDER EXTRAS
// ═══════════════════════════════════════════════════════
function renderExt(){
  const list = id('ext-list');
  const extrasVis = extrasDelPeriodoActual();
  if(!extrasVis.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin ingresos extra este periodo</div>';
    id('tot-ext').textContent='$0.00'; return;
  }
  list.innerHTML = extrasVis.map(e=>{
    const i = S.extras.indexOf(e);
    return `
    <div class="ext-item">
      <div class="ext-dot"></div>
      <div class="ext-info">
        <div class="ext-name">${e.concepto}</div>
        <div class="ext-desc">${e.fecha||''} · ${e.desc||''}</div>
      </div>
      <div class="ext-right">
        <div class="ext-a">+${mxn(e.monto)}</div>
        <span class="ch-del" onclick="delExt(${i})">×</span>
      </div>
    </div>`;
  }).join('');
  id('tot-ext').textContent = '+'+mxn(calcTotalExtras());
}

// ═══════════════════════════════════════════════════════
// RENDER TDC
// ═══════════════════════════════════════════════════════
function renderTDC(){
  // Tarjetas
  const cardsEl = id('tdc-cards-list');
  if(!S.tarjetas.length){
    cardsEl.innerHTML='<div class="empty" style="margin-bottom:12px"><div class="empty-icon">—</div>Sin tarjetas — agrega la primera</div>';
  } else {
    cardsEl.innerHTML = S.tarjetas.map((t,i)=>{
      const dias = t.modo==='DÍA DEL MES'
        ? (t.pago>=t.corte ? t.pago-t.corte : 30+t.pago-t.corte)
        : t.pago;
      const totalMov = S.movimientos.filter(m=>m.tarjeta===t.nombre && m.incluir==='SI').reduce((a,m)=>a+m.monto,0);
      const totalMsi = S.msis.filter(m=>m.tarjeta===t.nombre && m.incluir==='SI').reduce((a,m)=>a+m.pago/(S.modo==='QUINCENAL'?2:4.33),0);
      const porPeriodo = totalMov + totalMsi;
      return `<div class="tdc-card ${t.color||'tdc-b'}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:2px">
          <div class="tdc-name">${t.nombre}</div>
          <div class="tdc-tag">Corte ${t.corte} · Pago ${t.modo==='DÍA DEL MES'?'día '+t.pago:t.pago+' días'}</div>
        </div>
        <div class="tdc-det">${dias} días para pagar</div>
        <div class="tdc-amts">
          <div class="tdc-bl"><div class="tdc-bll">Total mov.</div><div class="tdc-blv">${mxn(totalMov)}</div></div>
          <div class="tdc-bl"><div class="tdc-bll">MSI</div><div class="tdc-blv">${mxn(totalMsi)}</div></div>
          <div class="tdc-bl"><div class="tdc-bll">Por periodo</div><div class="tdc-blv">${mxn(porPeriodo)}</div></div>
        </div>
        <div class="tdc-actions">
          <button class="btn btn-danger btn-sm" onclick="delTar(${i})" style="font-size:10px">× eliminar</button>
        </div>
      </div>`;
    }).join('');
  }

  // Actualizar selector de tarjeta en modales
  const opts = S.tarjetas.filter(itemActivoHoy).map(t=>`<option>${t.nombre}</option>`).join('');
  id('mov-tar').innerHTML = opts||'<option>Sin tarjetas</option>';
  id('msi-tar').innerHTML = opts||'<option>Sin tarjetas</option>';

  // Movimientos: mostrar solo los que pertenecen al ciclo visible de su tarjeta
  // (la fecha de compra debe caer en el ciclo de corte cuya fecha de pago es la del periodo)
  const movEl = id('mov-list');
  // Filtrar por tarjeta seleccionada también si hay filtro
  const movsVisibles = S.movimientos.filter(m => {
    const tar = S.tarjetas.find(t => t.nombre === m.tarjeta);
    if(!tar) return true; // si no encuentra tarjeta, mostrar (por seguridad)
    if(typeof movPerteneceAlCicloVisible === 'function'){
      return movPerteneceAlCicloVisible(tar, m.fecha);
    }
    return true;
  });
  if(!movsVisibles.length){
    movEl.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin movimientos en este ciclo — agrega uno</div>';
  } else {
    movEl.innerHTML = movsVisibles.map((m)=>{
      // Buscar el índice real en S.movimientos para que toggle/del funcionen
      const i = S.movimientos.indexOf(m);
      return `
      <div class="chi" id="chi-${i}">
        <div class="chk ${m.incluir==='SI'?'on':'off'}" onclick="toggleMov(${i})">${m.incluir==='SI'?'✓':'✕'}</div>
        <div class="ch-info">
          <div class="ch-name ${m.incluir==='NO'?'x':''}">${m.concepto}</div>
          <div class="ch-sub">${m.fecha||''} · ${m.tarjeta}</div>
        </div>
        <div class="ch-a ${m.incluir==='NO'?'x':''}">${mxn(m.monto)}</div>
        <span class="ch-del" onclick="delMov(${i})">×</span>
      </div>`}).join('');
  }

  // MSI
  const msiEl = id('msi-list');
  if(!S.msis.length){
    msiEl.innerHTML='<div class="empty" style="font-size:11px;padding:10px 0">Sin MSI registrados</div>';
  } else {
    const div = S.modo==='QUINCENAL'?2:4.33;
    msiEl.innerHTML = S.msis.map((m,i)=>{
      const ppp = m.pago/div;
      const excl = m.incluir==='NO';
      return `<div class="msi ${excl?'x':''}">
        <div class="msi-hdr">
          <div>
            <div class="msi-name ${excl?'x':''}">${m.concepto}</div>
            <div class="msi-sub">Pago ${m.pagoActual||1} de ${m.plazo} · ${m.tarjeta}</div>
          </div>
          <div style="text-align:right">
            <div class="msi-a ${excl?'x':''}">${mxn(m.pago)}/mes</div>
          </div>
        </div>
        <div class="prog"><div class="prog-f" style="width:${Math.round((m.pagoActual||1)/m.plazo*100)}%;background:${excl?'var(--red)':'var(--purple)'}"></div></div>
        <div class="msi-actions">
          <span class="badge ${excl?'r':'g'}" style="cursor:pointer" onclick="toggleMsi(${i})">${excl?'✕ excluido':'✓ incluido'}</span>
          <span style="font-size:11px;color:var(--text2)">→ ${mxn(ppp)}/periodo</span>
          <span class="ch-del" onclick="delMsi(${i})">×</span>
        </div>
      </div>`;
    }).join('');
  }

  // Total
  const totalTDC = calcTotalTDC();
  id('tot-tdc').textContent = '-'+mxn(totalTDC);
  const movInc = S.movimientos.filter(m=>m.incluir==='SI');
  const movExc = S.movimientos.filter(m=>m.incluir==='NO');
  const breakdown = [];
  if(movInc.length) breakdown.push(`Movimientos: ${mxn(calcTotalMov())}`);
  if(S.msis.filter(m=>m.incluir==='SI').length) breakdown.push(`MSI: ${mxn(calcTotalMsi())}`);
  if(movExc.length) breakdown.push(`Excluidos: ${mxn(movExc.reduce((a,m)=>a+m.monto,0))}`);
  id('tdc-breakdown').textContent = breakdown.join(' · ') || '—';
}

// ═══════════════════════════════════════════════════════
// RENDER DEUDAS
// ═══════════════════════════════════════════════════════
function renderDeu(){
  const list = id('deu-list');
  if(!S.deudas.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin deudas registradas</div>';
    id('tot-deu').textContent='$0.00'; return;
  }
  list.innerHTML = S.deudas.map((d,i)=>{
    const calc = calcDeuEnPeriodo(d);
    const totalPagar = d.pago*d.plazo;
    const interes = Math.max(0,totalPagar-(d.monto||0));
    const tasa = d.monto&&d.plazo ? ((interes/d.monto)/(d.plazo/(d.freq==='MENSUAL'?12:d.freq==='QUINCENAL'?24:52))*100) : 0;

    if(!calc){
      return `<div class="deu" style="opacity:.5">
        <div class="deu-hdr"><div class="deu-name">${d.concepto}</div><span class="badge a">${d.freq}</span></div>
        <div class="prog"><div class="prog-f" style="width:100%;background:var(--green)"></div></div>
        <div class="deu-pago-row">
          <span style="font-size:11px;color:var(--green)">Liquidada</span>
          <span class="ch-del" onclick="delDeu(${i})">×</span>
        </div>
      </div>`;
    }

    const {plazoActual, nTotal, quincenaActual, pagoQuincena} = calc;
    const restantes = Math.max(0, d.plazo - plazoActual + 1);
    const pct = d.plazo>0 ? Math.round(plazoActual/d.plazo*100) : 0;
    const label = S.modo==='QUINCENAL'?'Quincena':'Semana';
    const sublbl = `${label} ${quincenaActual}/${nTotal} · Pago ${plazoActual}/${d.plazo}`;
    // Saldo actual = total con intereses − pagos ya realizados (plazoActual-1 pagos completados)
    const pagosYaHechos = Math.max(0, plazoActual - 1);
    const saldoActual = Math.max(0, totalPagar - pagosYaHechos * d.pago);

    return `<div class="deu">
      <div class="deu-hdr">
        <div class="deu-name">${d.concepto}</div>
        <span class="badge a">${d.freq}</span>
      </div>
      <div class="deu-stats">
        <div class="deu-stat">Pago: <span>${plazoActual} de ${d.plazo}</span></div>
        <div class="deu-stat">Faltan: <span>${restantes} pagos</span></div>
      </div>
      <div style="font-size:10px;color:var(--teal);font-weight:600;margin-bottom:4px">${sublbl}</div>
      <div class="prog"><div class="prog-f" style="width:${pct}%;background:var(--green)"></div></div>
      ${interes>0?`<div class="deu-rates">
        <div class="rate-item"><div class="rate-l">Tasa anual aprox.</div><div class="rate-v">${tasa.toFixed(1)}%</div></div>
        <div class="rate-item"><div class="rate-l">Interés total</div><div class="rate-v r">${mxn(interes)}</div></div>
        <div class="rate-item"><div class="rate-l">Se debe aún</div><div class="rate-v r" style="color:var(--amber)">${mxn(saldoActual)}</div></div>
      </div>`:''}
      <div class="deu-pago-row">
        <span style="font-size:11px;color:var(--text2)">Pago ${d.freq.toLowerCase()}: ${mxn(d.pago)} → este periodo:</span>
        <span style="font-size:13px;font-weight:700;color:var(--amber);font-family:var(--mono)">-${mxn(pagoQuincena)}</span>
        <span class="ch-del" onclick="delDeu(${i})">×</span>
      </div>
    </div>`;
  }).join('');
  id('tot-deu').textContent = '-'+mxn(calcTotalDeu());
}

// ═══════════════════════════════════════════════════════
// RENDER AHORRO
// ═══════════════════════════════════════════════════════
function renderAhorro(){
  const hist = id('aho-hist');
  if(!S.historial.length){
    hist.innerHTML='<div class="empty">Sin periodos guardados aún — guarda tu primer periodo.</div>'; return;
  }
  let acum = 0;
  hist.innerHTML = S.historial.map(h=>{
    acum += h.ahorro||0;
    const autoTag = h.auto ? ' <span style="font-size:9px;color:var(--text3)">(auto)</span>' : '';
    return `<div class="aho-row">
      <span class="aho-per">${h.periodo}${autoTag}</span>
      <span class="aho-monto">+${mxn(h.ahorro||0)}</span>
      <span class="aho-acum">${mxn(acum)} total</span>
    </div>`;
  }).join('');
}

function renderAhorroConfig(){
  const perc = calcTotalPerc();
  const pct = S.ahoPct||10;
  const base = Math.round(perc*pct/100);
  // Si modo porcentaje, recalcular automáticamente
  if(S.ahoModo === 'pct'){
    S.ahoMonto = base;
  }
  id('aho-amt').textContent = mxn(S.ahoMonto||0);
  id('aho-sub').textContent = `de ${mxn(perc)} percepciones`;
  id('pct-sl').value = pct;
  id('pct-lbl').textContent = pct+'%';
  id('ring-lbl').textContent = pct+'%';
  const dash=163.4;
  id('ring-arc').setAttribute('stroke-dashoffset', (dash-(dash*pct/30)).toFixed(1));
  if(!document.activeElement.isSameNode(id('aho-inp')))
    id('aho-inp').value = S.ahoMonto||0;
  id('aho-inp').min = base;
}

// ═══════════════════════════════════════════════════════
// RENDER ALL
// ═══════════════════════════════════════════════════════
function renderAll(){
  renderPeriodoNav();
  renderPrincipal();
  renderSvc();
  renderExt();
  renderTDC();
  renderDeu();
  renderAhorro();
  renderAhorroConfig();
  bloquearSiSnapshot();
  id('modo-lbl').textContent = S.modo==='QUINCENAL'?'Quincenal':'Semanal';
  id('hdr-date').textContent = new Date().toLocaleDateString('es-MX',{weekday:'short',day:'numeric',month:'short'});
}

// Bloquea botones de agregar/eliminar si vemos un periodo ya guardado
function bloquearSiSnapshot(){
  const snap = getSnapshotActual();
  const bloqueado = !!snap;
  // Botones de agregar en todas las secciones
  document.querySelectorAll('.add-btn').forEach(b=>{
    b.disabled = bloqueado;
    b.style.opacity = bloqueado ? '.3' : '';
    b.style.pointerEvents = bloqueado ? 'none' : '';
  });
  // Botón agregar tarjeta
  const tarBtn = document.querySelector('[onclick*="openModal(\'m-tar\')"]');
  if(tarBtn){ tarBtn.disabled = bloqueado; tarBtn.style.opacity = bloqueado?'.3':''; tarBtn.style.pointerEvents = bloqueado?'none':''; }
  // Botones de eliminar dentro de listas (× eliminar, × limpiar)
  document.querySelectorAll('.btn-danger, .ch-del, [onclick*="limpiar"], [onclick*="borrarSvc"], [onclick*="borrarExt"], [onclick*="borrarMov"], [onclick*="borrarMsi"], [onclick*="borrarDeu"], [onclick*="delTar"], [onclick*="delOtro"], [onclick*="toggleMov"], [onclick*="toggleMsi"], [onclick*="confirmarDelMsi"]').forEach(b=>{
    b.disabled = bloqueado;
    b.style.opacity = bloqueado ? '.3' : '';
    b.style.pointerEvents = bloqueado ? 'none' : '';
  });
  // Sueldo input
  const sueldoInput = id('inp-sueldo');
  if(sueldoInput) sueldoInput.readOnly = bloqueado;
}

// ═══════════════════════════════════════════════════════
// ACCIONES
// ═══════════════════════════════════════════════════════
function getSueldoPeriodo(){
  if(S.sueldoFijo) return S.sueldo||0;
  const p = PERIODOS[S.periodoIdx];
  return p ? (S.sueldoPorPeriodo[p.lbl]||0) : 0;
}
function toggleFijo(){
  const p = PERIODOS[S.periodoIdx];
  if(S.sueldoFijo){
    // Turning OFF — save current sueldo only to this period
    if(p) S.sueldoPorPeriodo[p.lbl] = S.sueldo||0;
  } else {
    // Turning ON — take current period value as the fixed value
    if(p) S.sueldo = S.sueldoPorPeriodo[p.lbl]||0;
  }
  S.sueldoFijo = !S.sueldoFijo;
  save().catch(console.warn);
  renderPrincipal(); renderAhorroConfig();
}
function onSueldoChange(){
  const v = parseFloat(id('inp-sueldo').value)||0;
  const p = PERIODOS[S.periodoIdx];
  if(S.sueldoFijo){
    S.sueldo = v;
  } else {
    if(p) S.sueldoPorPeriodo[p.lbl] = v;
  }
  save().catch(console.warn);
  renderPrincipal(); renderAhorroConfig();
}

// CONFIG
function toggleCfgSection(el){
  const body = el.querySelector('.cfg-section-body');
  if(!body) return;
  const isOpen = body.style.display !== 'none';
  body.style.display = isOpen ? 'none' : 'block';
  el.classList.toggle('open', !isOpen);
}

function abrirConfig(){
  openModal('m-cfg');
  id('cfg-modo').value=S.modo;
  id('cfg-tema').value=S.tema||'clasico';
  id('cfg-tz').value=S.zonaHoraria||'auto';
  // Cargar día de cobro actual normalizado
  const diaActual = normalizarDiaSem(S.diaSem || 'Viernes');
  if(id('cfg-dia')) id('cfg-dia').value = diaActual;
  onModoChange();
  // Sincronizar checkboxes de secciones con el estado actual
  if(!S.secciones) S.secciones = {extras:true,servicios:true,tdc:true,msi:true,deudas:true,otros:true,divisas:false,ahorro:true};
  ['servicios','extras','tdc','msi','deudas','otros','divisas','ahorro'].forEach(key => {
    const chk = document.getElementById('sec-' + key);
    if(chk) chk.checked = S.secciones[key] !== false;
  });
  // Font size buttons
  aplicarFontSize(S.fontSize || 0);
  // Set section checkboxes
  const secs = S.secciones || {};
  ['servicios','extras','tdc','msi','deudas','otros','divisas','ahorro'].forEach(k=>{
    const cb = id('sec-'+k);
    if(cb) cb.checked = secs[k] !== false;
  });
  // Close all sections initially
  document.querySelectorAll('#m-cfg .cfg-section').forEach(s=>{
    s.classList.remove('open');
    const body = s.querySelector('.cfg-section-body');
    if(body) body.style.display='none';
  });
}
function onModoChange(){
  id('cfg-dia-wrap').style.display = id('cfg-modo').value==='SEMANAL'?'block':'none';
}
function aplicarTema(tema){
  document.body.classList.remove('theme-oscuro','theme-claro','theme-retro','theme-finance');
  if(tema==='oscuro') document.body.classList.add('theme-oscuro');
  else if(tema==='claro') document.body.classList.add('theme-claro');
  else if(tema==='retro') document.body.classList.add('theme-retro');
  else if(tema==='finance') document.body.classList.add('theme-finance');
  const metaTC = document.querySelector('meta[name="theme-color"]');
  if(metaTC){
    const colors = {clasico:'#0A1F18', finance:'#0F1117', oscuro:'#000000', claro:'#F4F6F9', retro:'#090A1A'};
    metaTC.content = colors[tema]||colors.clasico;
  }
}

function setFontSize(level){
  S.fontSize = level;
  aplicarFontSize(level);
  localStorage.setItem('mf_fontSize_'+UID, level);
}
function aplicarFontSize(level){
  const html = document.documentElement;
  html.classList.remove('font-sz-1','font-sz-2','font-sz-3','font-sz-4');
  if(level > 0) html.classList.add('font-sz-'+level);
  const scales = [1, 1.25, 1.50, 2.00, 2.50];
  const scale = scales[level] || 1;
  // En desktop con zoom > 1, forzar layout mobile para que no se corte
  const wrapper = document.getElementById('app-wrapper');
  if(wrapper){
    if(scale > 1){
      // Forzar layout mobile: desactivar desktop flex, habilitar scroll
      wrapper.style.zoom = scale;
      html.classList.add('force-mobile');
    } else {
      wrapper.style.zoom = '';
      html.classList.remove('force-mobile');
    }
  }
  // Highlight active button
  document.querySelectorAll('.font-sz-btn').forEach(b=>{
    b.classList.toggle('on', parseInt(b.dataset.sz)===level);
  });
}
function aplicarSecciones(){
  const secs = S.secciones || {};
  // Indices según el orden actualizado de los .tab en HTML mobile:
  // (principal=0, extras=1, divisas=2, servicios=3, compras=4, tdc=5, msi=6, deudas=7, otros=8, ahorro=9)
  const tabMap = {extras:1,divisas:2,servicios:3,compras:4,tdc:5,msi:6,deudas:7,otros:8,ahorro:9};
  const tabs = document.querySelectorAll('.tab');
  const sbTabs = document.querySelectorAll('.sb-tab');

  Object.keys(tabMap).forEach(k=>{
    // Para divisas: por defecto OFF (opt-in); compras sigue la visibilidad de tdc
    const secKey = k === 'compras' ? 'tdc' : k;
    const visible = secKey === 'divisas' ? (secs[secKey] === true) : (secs[secKey] !== false);
    // Mobile tabs
    if(tabs[tabMap[k]]) tabs[tabMap[k]].style.display = visible ? '' : 'none';
    // Sidebar tabs
    sbTabs.forEach(sb=>{
      if(sb.dataset.tab === k) sb.style.display = visible ? '' : 'none';
    });
    // Screen
    const scr = document.getElementById('scr-'+k);
    if(scr) scr.style.display = visible ? '' : 'none';
    // Dashboard deduction/perception rows
    const rowMap = {servicios:'d-svc',tdc:'d-tdc',msi:'d-msi',deudas:'d-deu',otros:'d-otros',ahorro:'d-aho',extras:'p-extras'};
    const el = id(rowMap[k]);
    if(el){
      const row = el.closest('.row');
      if(row) row.style.display = visible ? '' : 'none';
    }
    // Tarjeta chiquita de USD en dashboard
    if(k === 'divisas'){
      const dCard = document.getElementById('dash-usd-card');
      if(dCard && !visible) dCard.style.display = 'none';
    }
  });

  // Ocultar sub-encabezados del sidebar cuando todas las secciones de su grupo
  // están ocultas. Grupos:
  const grupos = {
    percepciones: ['extras','divisas'],
    deducciones: ['servicios','tdc','msi','deudas','otros'],
    ahorro: ['ahorro']
  };
  Object.keys(grupos).forEach(grp => {
    const claves = grupos[grp];
    const algunaVisible = claves.some(k => {
      const v = k === 'divisas' ? (secs[k] === true) : (secs[k] !== false);
      return v;
    });
    document.querySelectorAll(`[data-section-group="${grp}"]`).forEach(el => {
      el.style.display = algunaVisible ? '' : 'none';
    });
  });

  // If current tab is hidden, go to principal
  const currentScr = document.querySelector('.scr.on');
  if(currentScr && currentScr.style.display === 'none'){
    goTabBtn('principal');
  }
}
function guardarConfig(){
  S.modo = id('cfg-modo').value;
  S.diaSem = normalizarDiaSem(id('cfg-dia').value);
  S.tema = id('cfg-tema').value;
  S.zonaHoraria = id('cfg-tz').value;
  // Read section checkboxes
  ['servicios','extras','tdc','msi','deudas','otros','divisas','ahorro'].forEach(k=>{
    const cb = id('sec-'+k);
    if(cb) S.secciones[k] = cb.checked;
  });
  aplicarTema(S.tema);
  aplicarSecciones();
  PERIODOS = calcPeriodosDesdeHoy();
  S.periodoIdx = 0;
  closeModal('m-cfg');
  save();
  saveConfigDB().catch(console.warn);
  renderAll();
}

// SERVICIOS
function onSvcFreqChange(){
  const v = id('svc-n').value;
  const wrapDia = id('svc-dia-wrap');
  const wrapProx = id('svc-prox-wrap');
  const wrapSem = id('svc-diasem-wrap');

  if(v === 'semanal'){
    if(wrapSem) wrapSem.style.display = 'block';
    if(wrapDia) wrapDia.style.display = 'none';
    if(wrapProx) wrapProx.style.display = 'none';
    id('svc-dia').value = '';
    id('svc-prox').value = '';
    return;
  }
  if(v === 'quincenal'){
    if(wrapSem) wrapSem.style.display = 'none';
    if(wrapDia) wrapDia.style.display = 'none';
    if(wrapProx) wrapProx.style.display = 'none';
    id('svc-dia').value = '';
    id('svc-prox').value = '';
    return;
  }
  const n = parseInt(v)||1;
  if(wrapSem) wrapSem.style.display = 'none';
  wrapDia.style.display = n === 1 ? 'block' : 'none';
  wrapProx.style.display = n > 1 ? 'block' : 'none';
  if(n === 1) id('svc-prox').value = '';
  if(n > 1) id('svc-dia').value = '';
}

async function guardarSvc(){
  const c=id('svc-c').value.trim(), m=parseFloat(id('svc-m').value)||0;
  const v = id('svc-n').value;
  if(!c||!m){alert('Concepto y monto son requeridos');return;}

  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const fechaAgregado = todayStr();
  // Capturar el periodo en el que está parado el usuario al agregar el servicio
  const periodoAgregadoLbl = (PERIODOS[S.periodoIdx] && PERIODOS[S.periodoIdx].lbl) || '';

  let svc;
  if(v === 'semanal'){
    const diaSem = id('svc-diasem').value || 'Lunes';
    svc = { concepto:c, monto:m, cadacuanto:0, diaPago:0, diaSemana: diaSem,
            freqSvc:'SEMANAL', fechaAgregado, periodoAgregadoLbl, proxPago:'' };
  } else if(v === 'quincenal'){
    svc = { concepto:c, monto:m, cadacuanto:0, diaPago:0, diaSemana:'',
            freqSvc:'QUINCENAL', fechaAgregado, periodoAgregadoLbl, proxPago:'' };
  } else {
    const n = parseInt(v)||1;
    const proxPago = id('svc-prox').value || '';
    let dia;
    if(n === 1){
      dia = parseInt(id('svc-dia').value)||0;
      if(!dia||dia<1||dia>31){alert('Día de pago requerido (1-31)');return;}
    } else {
      if(!proxPago){alert('Indica la fecha del próximo pago');return;}
      const proxDate = new Date(proxPago+'T12:00:00');
      dia = proxDate.getDate();
    }
    svc = { concepto:c, monto:m, cadacuanto:n, diaPago:dia, diaSemana:'',
            freqSvc:'MENSUAL', fechaAgregado, periodoAgregadoLbl, proxPago };
  }

  S.servicios.push(svc);
  await saveSvc(svc);
  save();
  id('svc-c').value=''; id('svc-m').value=''; id('svc-n').value='1'; id('svc-dia').value='';
  id('svc-prox').value=''; id('svc-prox-wrap').style.display='none';
  id('svc-dia-wrap').style.display='block';
  if(id('svc-diasem-wrap')) id('svc-diasem-wrap').style.display='none';
  closeModal('m-svc'); window.renderSvc(); renderPrincipal();
}
async function delSvc(i){
  if(confirm('¿Eliminar este servicio?\n\n(Los periodos pasados conservan la foto; en el periodo actual y futuros desaparecerá.)')){
    // v3.50.2: soft-delete — preserva fotografía pasada
    const svc=S.servicios[i];
    if(!svc) return;
    const hoyStr = todayStr();
    svc.fechaEliminado = hoyStr;
    try {
      if(svc.id){
        await supa.from('servicios').update({fecha_eliminado: hoyStr}).eq('id', svc.id);
      } else {
        // Marcar la más reciente con mismo concepto
        const {data} = await supa.from('servicios').select('id')
          .eq('user_id', UID).eq('concepto', svc.concepto).limit(1);
        if(data && data[0]) await supa.from('servicios').update({fecha_eliminado: hoyStr}).eq('id', data[0].id);
      }
    } catch(e){ console.error('delSvc error:', e); }
    localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
    window.renderSvc(); renderPrincipal();
  }
}
async function limpiarServicios(){
  if(confirm('¿Eliminar todos los servicios?')){
    try {
      const {error} = await supa.from('servicios').delete().eq('user_id', UID);
      if(error){
        alert('Error borrando de Supabase: ' + error.message);
        return;
      }
    } catch(e){
      alert('Error: ' + e.message);
      return;
    }
    S.servicios=[];
    localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
    window.renderSvc(); renderPrincipal();
    alert('Servicios borrados correctamente');
  }
}

function guardarExt(){
  const c=id('ext-c').value.trim(), m=parseFloat(id('ext-m').value)||0, d=id('ext-d').value;
  let f=id('ext-f').value;
  if(!c||!m){alert('Concepto y monto son requeridos');return;}
  // Si no puso fecha, usar fecha que caiga DENTRO del periodo navegado.
  // Si el periodo navegado contiene HOY, usar hoy; si no, usar el inicio del periodo.
  if(!f){
    const p = PERIODOS[S.periodoIdx];
    if(p){
      const hoy = new Date(); hoy.setHours(0,0,0,0);
      const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
      const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);
      if(hoy >= pIni && hoy <= pFin){
        f = todayStr();
      } else {
        // Usar el inicio del periodo navegado para que caiga en su rango
        f = _isoStr(pIni);
      }
    } else {
      f = todayStr();
    }
  }
  const ext={concepto:c,monto:m,desc:d,fecha:f};
  S.extras.push(ext);
  saveExt(ext).catch(console.warn);
  save();
  id('ext-c').value=''; id('ext-m').value=''; id('ext-d').value=''; id('ext-f').value='';
  closeModal('m-ext'); window.renderExt(); renderPrincipal(); renderAhorroConfig();
}
function delExt(i){
  if(confirm('¿Eliminar este ingreso extra?')){
    const ext=S.extras[i];
    if(ext.id) delExtDB(ext.id).catch(console.warn);
    S.extras.splice(i,1); save(); window.renderExt(); renderPrincipal(); renderAhorroConfig();
  }
}
function limpiarExtras(){
  if(confirm('¿Eliminar todos los ingresos extra?')){
    supa.from('extras').delete().eq('user_id', UID).catch(console.warn);
    S.extras=[]; save(); window.renderExt(); renderPrincipal(); renderAhorroConfig();
  }
}

// MOVIMIENTOS
// Abre el modal de movimiento con la tarjeta y "es mío" en blanco para forzar al usuario
// a elegir conscientemente. La fecha se ajustará al rango cuando elija la tarjeta.
window.abrirAgregarMov = function(){
  if(!S.tarjetas.length){ alert('Primero agrega una tarjeta de crédito'); return; }
  // Construir las opciones del select de tarjeta con un placeholder vacío
  const sel = document.getElementById('mov-tar');
  if(sel){
    sel.innerHTML = '<option value="" disabled selected>Selecciona una tarjeta...</option>'
      + S.tarjetas.filter(itemActivoHoy).map(t => `<option value="${t.nombre}">${t.nombre}</option>`).join('');
  }
  openModal('m-mov');
  setTimeout(()=>{
    // Limpiar todos los campos
    if(id('mov-c')) id('mov-c').value = '';
    if(id('mov-m')) id('mov-m').value = '';
    if(id('mov-f')) id('mov-f').value = '';
    const incSel = document.getElementById('mov-inc');
    if(incSel) incSel.value = '';
    // Ocultar info box hasta que elija tarjeta
    const infoBox = document.getElementById('mov-rango-info');
    if(infoBox) infoBox.style.display = 'none';
  }, 50);
};

// Actualiza la fecha sugerida y el cuadro informativo según la tarjeta seleccionada
window.actualizarRangoMov = function(){
  const sel = document.getElementById('mov-tar');
  const fechaInp = document.getElementById('mov-f');
  const infoBox = document.getElementById('mov-rango-info');
  if(!sel || !fechaInp || !infoBox) return;
  const tarNombre = sel.value;
  const tar = S.tarjetas.find(t => t.nombre === tarNombre);
  if(!tar){ infoBox.style.display = 'none'; return; }
  // Obtener el ciclo visible para el periodo navegado
  const cv = (typeof cicloVisibleEnPeriodo === 'function') ? cicloVisibleEnPeriodo(tar) : cicloVisibleTarjeta(tar);
  if(!cv){ infoBox.style.display = 'none'; return; }
  const iniStr = _isoStr(cv.corteIni);
  const finStr = _isoStr(cv.corteFin);
  const fechaActual = fechaInp.value;
  // Si la fecha actual del input está vacía o fuera del rango visible, ajustar a HOY si cabe, si no al fin del rango
  let necesitaCambio = false;
  if(!fechaActual){
    necesitaCambio = true;
  } else {
    const fAct = new Date(fechaActual+'T12:00:00');
    if(fAct < cv.corteIni || fAct > cv.corteFin) necesitaCambio = true;
  }
  if(necesitaCambio){
    const hoy = new Date(); hoy.setHours(0,0,0,0);
    const sugerida = (hoy >= cv.corteIni && hoy <= cv.corteFin) ? _isoStr(hoy) : finStr;
    fechaInp.value = sugerida;
  }
  // Limitar el input al rango (browsers respetan min/max para validar)
  fechaInp.min = iniStr;
  fechaInp.max = finStr;
  // Mostrar el info box con el rango
  const fIni = cv.corteIni.toLocaleDateString('es-MX',{day:'numeric',month:'long'});
  const fFin = cv.corteFin.toLocaleDateString('es-MX',{day:'numeric',month:'long'});
  infoBox.style.display = '';
  infoBox.innerHTML = `📅 La fecha debe caer entre <strong>${fIni}</strong> y <strong>${fFin}</strong> (ciclo visible de ${tarNombre}).`;
};

function guardarMov(){
  const tar=id('mov-tar').value, c=id('mov-c').value.trim(), m=parseFloat(id('mov-m').value)||0, f=id('mov-f').value, inc=id('mov-inc').value;
  if(!tar){alert('Selecciona una tarjeta');return;}
  if(!c||!m){alert('Concepto y monto son requeridos');return;}
  if(!f){alert('La fecha es requerida');return;}
  if(!inc){alert('Indica si el movimiento es tuyo o no');return;}
  if(f > todayStr()){alert('La fecha de compra no puede ser futura');return;}
  const fechaAgregadoSint = getFechaAgregadoSintetica();
  const mov={tarjeta:tar,concepto:c,monto:m,fecha:f,incluir:inc,fechaAgregado:fechaAgregadoSint};
  S.movimientos.push(mov);
  saveMov(mov).catch(console.warn);
  save();
  id('mov-c').value=''; id('mov-m').value='';
  closeModal('m-mov'); window.renderTDC(); renderPrincipal();
}
function toggleMov(i){
  S.movimientos[i].incluir=S.movimientos[i].incluir==='SI'?'NO':'SI';
  updateMovDB(S.movimientos[i]).catch(console.warn);
  save(); window.renderTDC(); renderPrincipal();
}
function delMov(i){
  const mov=S.movimientos[i];
  if(mov.id) delMovDB(mov.id).catch(console.warn);
  S.movimientos.splice(i,1); save(); window.renderTDC(); renderPrincipal();
}
function limpiarMovimientos(){
  // Si hay tarjeta filtrada, limpiar solo los de esa tarjeta del ciclo visible
  const filtro = (typeof tdcFiltro !== 'undefined' && tdcFiltro && tdcFiltro !== 'todas') ? tdcFiltro : null;
  if(filtro){
    const tar = S.tarjetas.find(t => t.nombre === filtro);
    if(!tar){ alert('Tarjeta no encontrada'); return; }
    const movsACerrar = S.movimientos.filter(m => m.tarjeta === filtro && movPerteneceAlCicloVisible(tar, m.fecha));
    if(!movsACerrar.length){ alert('No hay movimientos en este ciclo para limpiar'); return; }
    if(!confirm(`¿Limpiar ${movsACerrar.length} movimiento(s) del ciclo visible de "${filtro}"?`)) return;
    // Borrar en BD y memoria
    movsACerrar.forEach(m => {
      if(m.id) supa.from('movimientos').delete().eq('id', m.id).then(()=>{}).catch(console.warn);
    });
    S.movimientos = S.movimientos.filter(m => !(m.tarjeta === filtro && movPerteneceAlCicloVisible(tar, m.fecha)));
    save();
    window.renderTDC();
    renderPrincipal();
    return;
  }
  // Sin filtro: limpiar todo (con confirmación más fuerte)
  if(confirm('¿LIMPIAR TODOS los movimientos y MSI de TODAS las tarjetas? Esto no se puede deshacer.')){
    supa.from('movimientos').delete().eq('user_id', UID).then(()=>{}).catch(console.warn);
    supa.from('msis').delete().eq('user_id', UID).then(()=>{}).catch(console.warn);
    S.movimientos=[]; S.msis=[]; save(); window.renderTDC(); renderPrincipal();
  }
}

// MSI
function setMsiTipo(t){
  // legacy - mantener por compatibilidad pero ya no se usa el toggle
}
function toggleMsiManual(){
  // legacy
}
function calcMsiInfo(){
  // legacy
}
function calcMsiPago(){
  const pagoMes=parseFloat(id('msi-m').value)||0, pl=parseInt(id('msi-pl').value)||0;
  const box=id('msi-pago-info');
  if(!pagoMes||!pl){box.className='ibox';box.textContent='Ingresa pago mensual y plazo para ver el costo total.';return;}
  const total=pagoMes*pl;
  box.className='obox';
  box.textContent=`✓ Costo total: ${mxn(total)} (${mxn(pagoMes)} × ${pl} meses, sin intereses)`;
  // Si también hay fecha y tarjeta, mostrar plazo calculado
  actualizarPlazoCalculadoMsi();
}

function toggleMsiPrev(val){
  // legacy
}

// Calcula y muestra el plazo actual basado en fechaCompra + ciclos de la TDC
function actualizarPlazoCalculadoMsi(){
  const tarNombre = id('msi-tar').value;
  const pl = parseInt(id('msi-pl').value)||0;
  const fechaCompra = id('msi-f').value;
  const box = id('msi-plazo-info');
  if(!box) return;
  if(!tarNombre || !pl || !fechaCompra){ box.style.display='none'; return; }
  const tar = S.tarjetas.find(t => t.nombre === tarNombre);
  if(!tar){ box.style.display='none'; return; }
  const fComp = new Date(fechaCompra+'T12:00:00'); fComp.setHours(0,0,0,0);
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  // Avanzar plazos desde fechaCompra hasta el plazo cuyo límite >= HOY
  let ciclo = cicloActualTarjeta(tar, fComp);
  let plazo = 1;
  let safety = 0;
  while(ciclo.limite < hoy && plazo < pl && safety < 120){
    plazo++;
    ciclo = avanzarCiclo(ciclo, tar);
    safety++;
  }
  if(plazo > pl) plazo = pl;
  box.style.display='';
  box.innerHTML = `📊 Según la fecha de compra, ya has pagado <strong>${plazo-1}</strong> mensualidades. El próximo pago será el <strong>${plazo}</strong> de ${pl}.`;
}

// Toggle del ajuste manual de plazo
// Abre el modal de MSI con tarjeta y "es mío" en blanco
window.abrirAgregarMsi = function(){
  if(!S.tarjetas.length){ alert('Primero agrega una tarjeta'); return; }
  const sel = document.getElementById('msi-tar');
  if(sel){
    sel.innerHTML = '<option value="" disabled selected>Selecciona una tarjeta...</option>'
      + S.tarjetas.filter(itemActivoHoy).map(t => `<option value="${t.nombre}">${t.nombre}</option>`).join('');
  }
  openModal('m-msi');
  setTimeout(()=>{
    if(id('msi-c')) id('msi-c').value = '';
    if(id('msi-m')) id('msi-m').value = '';
    if(id('msi-pl')) id('msi-pl').value = '';
    if(id('msi-f')) id('msi-f').value = '';
    const incSel = document.getElementById('msi-inc');
    if(incSel) incSel.value = '';
    const ajusteChk = document.getElementById('msi-ajuste-chk');
    if(ajusteChk) ajusteChk.checked = false;
    const ajusteWrap = document.getElementById('msi-ajuste-wrap');
    if(ajusteWrap) ajusteWrap.style.display = 'none';
    const plazoInfo = document.getElementById('msi-plazo-info');
    if(plazoInfo) plazoInfo.style.display = 'none';
    const pagoInfo = document.getElementById('msi-pago-info');
    if(pagoInfo){
      pagoInfo.className = 'ibox';
      pagoInfo.textContent = 'Ingresa pago mensual y plazo para ver el costo total.';
    }
  }, 50);
};

function toggleAjusteMsi(){
  const chk = document.getElementById('msi-ajuste-chk');
  const wrap = document.getElementById('msi-ajuste-wrap');
  if(!chk || !wrap) return;
  wrap.style.display = chk.checked ? '' : 'none';
}

function guardarMsi(){
  const tar=id('msi-tar').value, c=id('msi-c').value.trim();
  const pagoMes=parseFloat(id('msi-m').value)||0;
  const pl=parseInt(id('msi-pl').value)||0;
  const inc=id('msi-inc').value;
  const fechaCompra=id('msi-f').value;
  if(!tar){alert('Selecciona una tarjeta');return;}
  if(!c||!pagoMes||!pl){alert('Concepto, pago mensual y plazo son requeridos');return;}
  if(!fechaCompra){alert('La fecha de compra es requerida');return;}
  if(!inc){alert('Indica si el MSI es tuyo o no');return;}
  const hoy=new Date(); hoy.setHours(0,0,0,0);
  const fComp=new Date(fechaCompra+'T12:00:00'); fComp.setHours(0,0,0,0);
  if(fComp>hoy){alert('No puedes agregar una fecha de compra futura');return;}

  // Monto total = pago mensual × plazo
  const m = pagoMes * pl;
  const pago = pagoMes;

  // Calcular plazo actual: si el usuario activó el ajuste manual, usar ese valor.
  // Si no, calcular automáticamente desde fechaCompra + ciclos de la TDC.
  let pagoActual = 1;
  const ajusteChk = document.getElementById('msi-ajuste-chk');
  const ajusteManual = ajusteChk && ajusteChk.checked;
  if(ajusteManual){
    const valor = parseInt(document.getElementById('msi-ajuste-plazo').value)||0;
    if(!valor || valor < 1){
      alert('Indica el plazo actual real (mayor o igual a 1)');
      return;
    }
    if(valor > pl){
      alert(`El plazo no puede ser mayor al total (${pl})`);
      return;
    }
    pagoActual = valor;
  } else {
    // Cálculo automático
    const tarObj = S.tarjetas.find(t => t.nombre === tar);
    if(tarObj){
      let ciclo = cicloActualTarjeta(tarObj, fComp);
      let plazo = 1;
      let safety = 0;
      while(ciclo.limite < hoy && plazo < pl && safety < 120){
        plazo++;
        ciclo = avanzarCiclo(ciclo, tarObj);
        safety++;
      }
      pagoActual = Math.min(pl, plazo);
    }
  }
  const saldoPendiente = Math.max(0, (pl - pagoActual + 1) * pago);
  // v3.50: fechaAgregado sintética si estamos en periodo pasado desbloqueado
  const fechaAgregado = getFechaAgregadoSintetica();
  const msi={tarjeta:tar,concepto:c,monto:m,plazo:pl,pago,incluir:inc,
    pagoActual,saldoPendiente,fechaCompra,fechaAgregado};
  S.msis.push(msi);
  saveMsiDB(msi).catch(console.warn);
  save();
  // Limpiar campos
  id('msi-c').value=''; id('msi-m').value=''; id('msi-pl').value=''; id('msi-f').value='';
  if(id('msi-plazo-info')) id('msi-plazo-info').style.display='none';
  if(ajusteChk){ ajusteChk.checked = false; }
  const ajusteWrap = document.getElementById('msi-ajuste-wrap');
  if(ajusteWrap) ajusteWrap.style.display = 'none';
  if(document.getElementById('msi-ajuste-plazo')) document.getElementById('msi-ajuste-plazo').value = '';

  closeModal('m-msi'); window.renderMsi(); window.renderTDC(); renderPrincipal();
}
function toggleMsi(i){
  S.msis[i].incluir=S.msis[i].incluir==='SI'?'NO':'SI';
  updateMsiDB(S.msis[i]).catch(console.warn);
  save(); window.renderTDC(); renderPrincipal();
}
function delMsi(i){
  // v3.50.2: soft-delete — el MSI queda en BD con fecha_eliminado = HOY.
  // Periodos pasados (foto) lo siguen viendo; periodos actual/futuros no.
  const msi=S.msis[i];
  if(!msi) return;
  const hoyStr = todayStr();
  msi.fechaEliminado = hoyStr;
  if(msi.id) delMsiDB(msi.id).catch(console.warn);
  save(); window.renderTDC(); renderPrincipal();
}

// TARJETAS
function guardarTar(){
  const n=id('tar-n').value.trim(), c=parseInt(id('tar-c').value)||5, p=parseInt(id('tar-p').value)||25;
  const modo=id('tar-modo').value, col=id('tar-col').value;
  if(!n){alert('Nombre requerido');return;}
  // v3.50.2: validar que el nombre no choque con una tarjeta soft-deleted
  // (sino los movs/MSI viejos se "pegarían" a la nueva tarjeta y romperían la foto)
  const choque = S.tarjetas.find(t => t.nombre === n);
  if(choque){
    if(choque.fechaEliminado){
      alert(`⚠️ Ya existe una tarjeta llamada "${n}" que fue eliminada.\nUsa un nombre distinto (ej: "${n} 2") para no mezclar la información histórica.`);
    } else {
      alert(`⚠️ Ya existe una tarjeta activa llamada "${n}".`);
    }
    return;
  }
  // v3.50: fechaAgregado de la tarjeta (compat hacia atrás; usa la sintética
  // si el usuario la creó estando en un periodo pasado desbloqueado)
  const fechaAgregado = getFechaAgregadoSintetica();
  const tar={nombre:n,corte:c,pago:p,modo,color:col,fechaAgregado};
  S.tarjetas.push(tar);
  saveTar(tar).catch(console.warn);
  save();
  id('tar-n').value=''; id('tar-c').value=''; id('tar-p').value='';
  closeModal('m-tar'); window.renderTDC();
}
function delTar(i){
  if(confirm('¿Eliminar esta tarjeta y TODOS sus movimientos y MSI?\n\n(Los periodos pasados conservan la foto; en el periodo actual y futuros desaparecerá.)')){
    // v3.50.2: soft-delete con cascada.
    // La tarjeta + sus MSIs + movimientos se marcan con la MISMA fecha_eliminado = HOY.
    // Esto preserva la fotografía pasada COMPLETA: en periodos donde la tarjeta
    // existía, los movs y MSIs siguen visibles para que el periodo se vea íntegro.
    const tar=S.tarjetas[i];
    if(!tar) return;
    const nombre=tar.nombre;
    const hoyStr = todayStr();
    // Tarjeta
    tar.fechaEliminado = hoyStr;
    if(tar.id) delTarDB(tar.id).catch(console.warn);
    // MSIs hijos: soft-delete con misma fecha
    S.msis.forEach(m => {
      if(m.tarjeta === nombre){
        m.fechaEliminado = hoyStr;
        if(m.id) delMsiDB(m.id).catch(console.warn);
      }
    });
    // Movimientos hijos: soft-delete con misma fecha (preservar foto pasada)
    S.movimientos.forEach(m => {
      if(m.tarjeta === nombre){
        m.fechaEliminado = hoyStr;
        if(m.id) supa.from('movimientos').update({fecha_eliminado: hoyStr}).eq('id', m.id).then(()=>{}).catch(console.warn);
      }
    });
    // Reset filtro si era la tarjeta eliminada
    if(typeof tdcFiltro !== 'undefined' && tdcFiltro===nombre) tdcFiltro='todas';
    save(); window.renderTDC(); renderPrincipal();
  }
}

// DEUDAS
function checkDeuFecha(){
  const v=id('deu-ini').value;
  const freq=id('deu-freq').value||'MENSUAL';
  const pl=parseInt(id('deu-pl').value)||0;
  const box=id('deu-fnote'); box.style.display='block';
  if(!v){ box.className='ibox'; box.textContent='Ingresa la fecha del primer pago.'; return; }
  const hoy=new Date(); hoy.setHours(0,0,0,0);
  const fIni=new Date(v+'T12:00:00'); fIni.setHours(0,0,0,0);

  if(fIni > hoy){
    box.className='ibox';
    box.textContent='Primer pago a futuro — se dividirá en quincenas hasta esa fecha.';
    return;
  }

  // Contar cuántos pagos ya han vencido
  function getNthFecha(n){
    if(freq==='MENSUAL'){
      const dia=fIni.getDate();
      const f=new Date(fIni.getFullYear(), fIni.getMonth()+n, dia);
      return f;
    } else if(freq==='QUINCENAL'){
      let y=fIni.getFullYear(), m=fIni.getMonth();
      let half=fIni.getDate()<=15?1:2, count=0;
      for(let i=0;i<200;i++){
        const finMes=new Date(y,m+1,0).getDate();
        const f=half===1?new Date(y,m,15):new Date(y,m,finMes);
        if(f>=fIni){ if(count===n) return f; count++; }
        half++; if(half>2){half=1;m++;if(m>11){m=0;y++;}}
      }
      return fIni;
    } else {
      const cursor=new Date(fIni);
      cursor.setDate(cursor.getDate()+n*7);
      return cursor;
    }
  }

  let pagosVencidos=0;
  for(let n=0; n<(pl||60); n++){
    const fp=getNthFecha(n); fp.setHours(0,0,0,0);
    if(fp<=hoy) pagosVencidos=n+1;
    else break;
  }

  if(pagosVencidos===0){
    box.className='obox'; box.textContent='Primer pago hoy — se contabiliza en este periodo.';
  } else {
    box.className='wbox';
    box.textContent=`Fecha pasada — se detectan automáticamente ${pagosVencidos} pago${pagosVencidos>1?'s':''} ya realizados. No necesitas ingresar nada más.`;
  }
}
function setDeuFreq(){
  const v=id('deu-freq').value;
  id('deu-dia-s-w').style.display=v==='SEMANAL'?'block':'none';
}
function toggleDeuPrev(){ id('deu-prev-b').style.display=id('deu-prev').value==='si'?'block':'none'; }
function calcDeuInfo(){
  const m=parseFloat(id('deu-m').value)||0, pl=parseInt(id('deu-pl').value)||0, pg=parseFloat(id('deu-pg').value)||0;
  const box=id('deu-info');
  if(!m||!pl||!pg){box.style.display='none';return;}
  const total=pg*pl, int=Math.max(0,total-m);
  const tasa=int>0?(int/m/(pl/12)*100):0;
  box.style.display='block'; box.className='ibox';
  box.innerHTML=`Total a pagar: <strong>${mxn(total)}</strong> · Interés: <strong>${mxn(int)}</strong> · Tasa aprox: <strong>${tasa.toFixed(1)}% anual</strong>`;
}
function calcDeuSaldo(){
  const pg=parseFloat(id('deu-pg').value)||0, n=parseInt(id('deu-np').value)||0, m=parseFloat(id('deu-m').value)||0;
  const saldo=Math.max(0,m-pg*n);
  if(!document.activeElement.isSameNode(id('deu-sl'))) id('deu-sl').value=saldo||'';
  const box=id('deu-saldo-info'); box.style.display='block';
  box.textContent=`${n} pagos × ${mxn(pg)} = ${mxn(pg*n)} pagados · Saldo est.: ${mxn(saldo)}`;
}
function guardarDeu(){
  const tipo = (id('deu-tipo')?.value)||'normal';

  if(tipo === 'tanda'){
    guardarTanda();
    return;
  }

  const c=id('deu-c').value.trim(), m=parseFloat(id('deu-m').value)||0, pl=parseInt(id('deu-pl').value)||0;
  const pg=parseFloat(id('deu-pg').value)||0, freq=id('deu-freq').value;
  const ini=id('deu-ini').value, adq=id('deu-adq').value;
  if(!c||!m||!pl||!pg){alert('Completa todos los campos requeridos');return;}
  if(!ini){alert('La fecha del primer pago es requerida');return;}
  const fechaAgregado = todayStr();
  // El día de pago se extrae directo de la fecha ini
  const deu={concepto:c, monto:m, plazo:pl, pago:pg, freq, ini, adq, fechaAgregado, tipo:'normal'};
  S.deudas.push(deu);
  saveDeuDB(deu).catch(console.warn);
  save();
  id('deu-c').value=''; id('deu-m').value=''; id('deu-pl').value=''; id('deu-pg').value='';
  id('deu-fnote').style.display='none'; id('deu-info').style.display='none';
  closeModal('m-deu'); window.renderDeu(); renderPrincipal();
}
function delDeu(i){
  if(confirm('¿Eliminar esta deuda?')){
    const deu=S.deudas[i];
    if(deu.id) delDeuDB(deu.id).catch(console.warn);
    S.deudas.splice(i,1); save(); window.renderDeu(); renderPrincipal();
  }
}
function limpiarDeudas(){
  if(confirm('¿Eliminar todas las deudas?')){
    supa.from('deudas').delete().eq('user_id', UID).catch(console.warn);
    S.deudas=[]; save(); window.renderDeu(); renderPrincipal();
  }
}

// ═══════════════════════════════════════════════════════
// OTROS GASTOS — gastos del periodo, opcionales fijos
// ═══════════════════════════════════════════════════════
function toggleOtrosFijo(){
  id('otros-fijo-fecha').style.display = id('otros-fijo').value==='fecha' ? 'block' : 'none';
}

// Abre el modal "Nuevo gasto" decidiendo si se muestra la sección de pago en USD
function abrirOtros(){
  // La sección USD aparece solo si Divisas está activa.
  // Y si NO hay USD acumulados, mostramos un avisito en lugar del checkbox.
  const sec = document.getElementById('otros-usd-section');
  const divisasActiva = !!(S.secciones && S.secciones.divisas === true);
  if(sec){
    if(!divisasActiva){
      sec.style.display = 'none';
    } else {
      sec.style.display = '';
      // Si no hay USD acumulados, deshabilitar el checkbox y mostrar nota
      const acum = (typeof divisasAcumuladoUSD === 'function') ? divisasAcumuladoUSD() : 0;
      const chk = document.getElementById('otros-usd-chk');
      const wrap = document.getElementById('otros-usd-wrap');
      if(chk){
        if(acum <= 0){
          chk.checked = false;
          chk.disabled = true;
          chk.parentElement.style.opacity = '.5';
          chk.parentElement.title = 'No tienes dólares acumulados';
          if(wrap) wrap.style.display = 'none';
          // Asegurar nota
          if(!document.getElementById('otros-usd-nodisp')){
            const nota = document.createElement('div');
            nota.id = 'otros-usd-nodisp';
            nota.style.cssText = 'font-size:10.5px;color:var(--text3);margin-top:-6px;margin-bottom:8px;padding-left:24px';
            nota.textContent = 'Sin dólares acumulados — agrégalos primero en la sección Divisas.';
            chk.parentElement.parentElement.parentElement.appendChild(nota);
          }
        } else {
          chk.disabled = false;
          chk.parentElement.style.opacity = '';
          chk.parentElement.title = '';
          // Quitar nota si existía
          const nota = document.getElementById('otros-usd-nodisp');
          if(nota) nota.remove();
        }
      }
    }
  }
  // Resetear campos al abrir
  const today = todayStr();
  if(id('otros-c')) id('otros-c').value = '';
  if(id('otros-m')) id('otros-m').value = '';
  if(id('otros-f')) id('otros-f').value = today;
  if(id('otros-fijo')) id('otros-fijo').value = 'no';
  if(id('otros-fijo-fecha')) id('otros-fijo-fecha').style.display = 'none';
  // Limpiar campos USD
  const usdChk = document.getElementById('otros-usd-chk');
  if(usdChk && !usdChk.disabled) usdChk.checked = false;
  const usdWrap = document.getElementById('otros-usd-wrap');
  if(usdWrap) usdWrap.style.display = 'none';
  if(document.getElementById('otros-usd-pago')) document.getElementById('otros-usd-pago').value = '';
  if(document.getElementById('otros-usd-cambio')) document.getElementById('otros-usd-cambio').value = '';
  const prev = document.getElementById('otros-usd-preview');
  if(prev) prev.style.display = 'none';

  openModal('m-otros');
}

// Toggle "Pagué con dólares"
function toggleOtrosUsd(){
  const chk = document.getElementById('otros-usd-chk');
  const wrap = document.getElementById('otros-usd-wrap');
  if(!wrap) return;
  wrap.style.display = chk && chk.checked ? '' : 'none';
  // Asegurar TC actualizado al activar
  if(chk && chk.checked && typeof divisasFetchTC === 'function'){
    divisasFetchTC().then(actualizarPreviewOtrosUsd).catch(()=>{});
  }
}

function actualizarPreviewOtrosUsd(){
  const m = parseFloat(document.getElementById('otros-m').value)||0;
  const usd = parseFloat(document.getElementById('otros-usd-pago').value)||0;
  const cambio = parseFloat(document.getElementById('otros-usd-cambio').value)||0;
  const prev = document.getElementById('otros-usd-preview');
  const totalEl = document.getElementById('otros-usd-total');
  const tcEl = document.getElementById('otros-usd-tc');
  const merEl = document.getElementById('otros-usd-mercado-info');
  if(!m || !usd || usd<=0){ if(prev) prev.style.display='none'; return; }
  // Total en MXN = monto del gasto + cambio recibido
  const totalMxn = m + cambio;
  const tcAplicado = totalMxn / usd;
  if(prev) prev.style.display = '';
  if(totalEl) totalEl.textContent = `MXN $${totalMxn.toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  if(tcEl) tcEl.textContent = `$${tcAplicado.toFixed(4)} MXN/USD`;
  if(merEl){
    const tcMercado = (typeof TC_USD_MXN !== 'undefined' && TC_USD_MXN) ? TC_USD_MXN : 0;
    if(tcMercado){
      const dif = (tcAplicado - tcMercado);
      const signo = dif >= 0 ? '+' : '';
      const color = dif >= 0 ? 'var(--green)' : 'var(--red)';
      merEl.innerHTML = ` · Mercado: <strong>$${tcMercado.toFixed(4)}</strong> · Diferencia: <strong style="color:${color}">${signo}$${dif.toFixed(4)} MXN</strong>`;
    } else { merEl.innerHTML = ''; }
  }
}

async function guardarOtro(){
  const c=id('otros-c').value.trim(), m=parseFloat(id('otros-m').value)||0;
  const fecha=id('otros-f').value;
  if(!c||!m){alert('Concepto y monto son requeridos');return;}
  if(!fecha){alert('La fecha es requerida');return;}
  // Comparar como strings YYYY-MM-DD para evitar problemas de zona horaria
  const hoyStr = (function(){
    const h = new Date();
    const y = h.getFullYear();
    const m2 = String(h.getMonth()+1).padStart(2,'0');
    const d = String(h.getDate()).padStart(2,'0');
    return `${y}-${m2}-${d}`;
  })();
  if(fecha > hoyStr){alert('La fecha no puede ser futura');return;}

  // ── Validar pago en USD ──
  const usdChk = document.getElementById('otros-usd-chk');
  const divisasActiva = !!(S.secciones && S.secciones.divisas === true);
  // Solo procesar pago en USD si Divisas está activa Y el checkbox está marcado
  const pagaUsd = !!(divisasActiva && usdChk && usdChk.checked && !usdChk.disabled);
  let usdPago = 0, mxnCambio = 0, tcAplicado = 0;
  if(pagaUsd){
    usdPago = parseFloat(document.getElementById('otros-usd-pago').value)||0;
    mxnCambio = parseFloat(document.getElementById('otros-usd-cambio').value)||0;
    if(usdPago <= 0){ alert('Indica cuántos USD entregaste'); return; }
    if(mxnCambio < 0){ alert('El cambio no puede ser negativo'); return; }
    // Validar que tengas suficientes USD acumulados
    if(typeof divisasAcumuladoUSD === 'function'){
      const acum = divisasAcumuladoUSD();
      if(usdPago > acum){
        alert(`Fondos insuficientes en dólares.\n\nIntentas usar USD $${usdPago.toFixed(2)} pero solo tienes USD $${acum.toFixed(2)} acumulados.`);
        return;
      }
    }
    // TC aplicado = (monto del gasto + cambio) / usd entregado
    tcAplicado = (m + mxnCambio) / usdPago;
  }

  const fijoMode=id('otros-fijo').value;
  const gasto={
    id: 'otro_' + Date.now() + '_' + Math.random().toString(36).slice(2,7),
    concepto:c, monto:m, fecha,
    periodoIdx: S.periodoIdx,
    fijo: fijoMode !== 'no',
    fijoHasta: fijoMode==='fecha' ? id('otros-hasta').value : null,
    fijoIndef: fijoMode==='indef'
  };

  // ── Si se pagó con USD: crear movimiento de divisas + extra de cambio (si aplica) ──
  let divisaMovId = null;
  let extraCambioId = null;
  if(pagaUsd){
    const periodoLbl = (PERIODOS[S.periodoIdx] && PERIODOS[S.periodoIdx].lbl) || '';
    const tcMercado = (typeof TC_USD_MXN !== 'undefined' && TC_USD_MXN) ? TC_USD_MXN : null;

    // 1) Si hay cambio devuelto en MXN, crear EXTRA de percepción
    if(mxnCambio > 0){
      try {
        const extraConcepto = `Cambio del gasto "${c}" (USD $${usdPago.toFixed(2)} a $${tcAplicado.toFixed(2)} MXN/USD)`;
        const {data:extraData, error:extraErr} = await supa.from('extras').insert({
          user_id: UID, concepto: extraConcepto, monto: mxnCambio,
          descripcion: '', fecha: fecha,
          periodo_idx: S.periodoIdx
        }).select().single();
        if(extraErr) throw extraErr;
        if(extraData){
          extraCambioId = extraData.id;
          if(!S.extras) S.extras = [];
          S.extras.push({ id: extraCambioId, concepto: extraConcepto, monto: mxnCambio, desc: '', fecha });
        }
      } catch(e){ console.warn('crear extra cambio:', e); alert('Error al guardar el extra del cambio'); return; }
    }

    // 2) Crear movimiento "cambio" en divisas_movs (negativo en USD)
    try {
      const movConcepto = `Gasto en MXN "${c}" pagado con USD`;
      const {data:movData, error:movErr} = await supa.from('divisas_movs').insert({
        user_id: UID, tipo: 'cambio',
        concepto: movConcepto,
        monto_usd: -Math.abs(usdPago),
        monto_mxn: m + mxnCambio,  // total que valió el cambio
        tc_aplicado: tcAplicado,
        tc_mercado: tcMercado,
        fecha: fecha,
        periodo_lbl: periodoLbl,
        extra_id: extraCambioId != null ? String(extraCambioId) : null,
        periodo_idx: S.periodoIdx
      }).select().single();
      if(movErr) throw movErr;
      if(movData) divisaMovId = movData.id;
    } catch(e){
      console.warn('crear mov divisa:', e);
      // ROLLBACK del extra
      if(extraCambioId != null){
        try {
          await supa.from('extras').delete().eq('id', extraCambioId);
          if(S.extras) S.extras = S.extras.filter(x => x.id !== extraCambioId);
        } catch(rb){}
      }
      alert('Error al guardar el movimiento de divisas. Se canceló todo.');
      return;
    }

    // Vincular el gasto con el mov de divisas y el extra (para borrado en cascada)
    gasto.divisaMovId = divisaMovId;
    gasto.extraCambioId = extraCambioId;
    gasto.usdPago = usdPago;
    gasto.mxnCambio = mxnCambio;
    gasto.tcAplicado = tcAplicado;
  }

  S.otrosGastos.push(gasto);
  save();

  // Limpiar form
  id('otros-c').value=''; id('otros-m').value=''; id('otros-f').value='';
  id('otros-fijo').value='no'; id('otros-fijo-fecha').style.display='none';
  if(usdChk) usdChk.checked = false;
  document.getElementById('otros-usd-wrap').style.display = 'none';
  document.getElementById('otros-usd-pago').value = '';
  document.getElementById('otros-usd-cambio').value = '';

  closeModal('m-otros');
  window.renderOtros();
  if(typeof window.renderExt === 'function') window.renderExt();
  if(typeof renderDivisas === 'function') renderDivisas().catch(()=>{});
  renderPrincipal();
}
async function delOtro(i){
  const g = S.otrosGastos[i];
  if(!g){ return; }
  // Si el gasto tiene pago en USD vinculado, preguntar
  if(g.divisaMovId || g.extraCambioId){
    const r = confirm(
      `Este gasto se pagó con dólares. Al borrarlo:\n\n` +
      `• Se devolverán USD $${(g.usdPago||0).toFixed(2)} a tu acumulado\n` +
      (g.extraCambioId ? `• Se eliminará el extra del cambio (MXN $${(g.mxnCambio||0).toFixed(2)})\n` : '') +
      `\n¿Continuar?`
    );
    if(!r) return;
    // Borrar mov divisa
    if(g.divisaMovId){
      try { await supa.from('divisas_movs').delete().eq('id', g.divisaMovId); } catch(e){ console.warn('del mov:', e); }
    }
    // Borrar extra del cambio
    if(g.extraCambioId){
      try { await supa.from('extras').delete().eq('id', g.extraCambioId); } catch(e){ console.warn('del extra:', e); }
      if(S.extras) S.extras = S.extras.filter(x => x.id !== g.extraCambioId);
    }
  }
  S.otrosGastos.splice(i,1);
  save();
  window.renderOtros();
  if(typeof window.renderExt === 'function') window.renderExt();
  if(typeof renderDivisas === 'function') renderDivisas().catch(()=>{});
  renderPrincipal();
}
function toggleOtroFijo(i){
  const g = S.otrosGastos[i];
  if(g.fijo || g.fijoIndef){
    g.fijo = false; g.fijoIndef = false; g.fijoHasta = null;
  } else {
    g.fijo = true; g.fijoIndef = true;
  }
  save(); window.renderOtros(); renderPrincipal();
}
function limpiarOtros(){
  if(confirm('¿Eliminar todos los gastos extra del periodo?')){
    // Solo eliminar los del periodo actual (no los fijos de otros periodos)
    S.otrosGastos = S.otrosGastos.filter(g => !gastoVisibleEnPeriodo(g));
    save(); window.renderOtros(); renderPrincipal();
  }
}
function gastoVisibleEnPeriodo(g){
  const idx = S.periodoIdx;
  // ¿Se creó en este periodo?
  if(g.periodoIdx === idx) return true;
  // ¿Es fijo?
  if(!g.fijo && !g.fijoIndef) return false;
  // ¿Creado antes de este periodo?
  if(g.periodoIdx > idx) return false;
  // Si tiene fecha límite, ¿ya pasó?
  if(g.fijoHasta){
    const p = PERIODOS[idx];
    if(!p) return false;
    const hasta = new Date(g.fijoHasta+'T12:00:00'); hasta.setHours(0,0,0,0);
    return p.ini <= hasta;
  }
  // Indefinido
  return true;
}
function calcTotalOtros(){
  return S.otrosGastos.filter(g => gastoVisibleEnPeriodo(g)).reduce((a,g)=>a+g.monto,0);
}
window.renderOtros = function(){
  const list = id('otros-list');
  if(!list) return;
  const visibles = S.otrosGastos.filter((g,i)=>gastoVisibleEnPeriodo(g));
  if(!visibles.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin gastos extra — agrega el primero</div>';
    if(id('tot-otros')) id('tot-otros').textContent='$0.00';
    return;
  }
  list.innerHTML = visibles.map(g=>{
    const i = S.otrosGastos.indexOf(g);
    const fijoLabel = g.fijoIndef ? 'Fijo indefinido' : g.fijo ? `Fijo hasta ${g.fijoHasta}` : 'Solo este periodo';
    const usdInfo = g.usdPago ? `<div style="font-size:10.5px;color:var(--green);margin-top:2px">💵 Pagado con USD $${g.usdPago.toFixed(2)} · TC $${(g.tcAplicado||0).toFixed(2)}${g.mxnCambio>0?` · Cambio: $${g.mxnCambio.toFixed(2)} MXN`:''}</div>` : '';
    return `<div class="ext-item">
      <div class="ext-dot" style="background:var(--amber)"></div>
      <div class="ext-info">
        <div class="ext-name">${g.concepto}</div>
        <div class="ext-desc">${g.fecha||''} · <span style="cursor:pointer;color:${g.fijo||g.fijoIndef?'var(--teal)':'var(--text3)'}" onclick="toggleOtroFijo(${i})">${fijoLabel}</span></div>
        ${usdInfo}
      </div>
      <div class="ext-right">
        <div class="ext-a" style="color:var(--amber)">-${mxn(g.monto)}</div>
      </div>
      <span class="ch-del" onclick="delOtro(${i})">×</span>
    </div>`;
  }).join('');
  if(id('tot-otros')) id('tot-otros').textContent='-'+mxn(calcTotalOtros());
};

// AHORRO
function setAhoModo(m){
  S.ahoModo=m; save();
  id('msw-pct').classList.toggle('on',m==='pct');
  id('msw-fix').classList.toggle('on',m==='fix');
  id('aho-pct-block').style.display=m==='pct'?'block':'none';
  id('aho-fix-block').style.display=m==='fix'?'block':'none';
}
function onPctChange(v){
  v=parseInt(v); S.ahoPct=v; save();
  id('pct-lbl').textContent=v+'%';
  id('ring-lbl').textContent=v+'%';
  const dash=163.4;
  id('ring-arc').setAttribute('stroke-dashoffset',(dash-(dash*v/30)).toFixed(1));
  const perc=calcTotalPerc(), base=Math.round(perc*v/100);
  S.ahoMonto=base; save();
  id('aho-amt').textContent=mxn(base);
  id('aho-inp').value=base;
  id('aho-inp').min=base;
  id('aho-box').className='ibox';
  id('aho-box').textContent='Presiona Enter en el campo de abajo para confirmar o ajustar.';
  renderPrincipal();
}
function validarAho(el){
  const perc=calcTotalPerc(), pct=S.ahoPct||10;
  const base=Math.round(perc*pct/100), val=parseInt(el.value)||0;
  if(val<base){
    el.value=base;
    id('aho-box').className='wbox';
    id('aho-box').textContent=`— No puede ser menor al mínimo de ${mxn(base)} (${pct}%)`;
  } else {
    S.ahoMonto=val; save();
    const extra=val-base;
    id('aho-box').className='obox';
    id('aho-box').textContent=extra>0
      ? `✓ Guardas ${mxn(val)} — incluyes ${mxn(extra)} extra vs tu mínimo del ${pct}%`
      : `✓ Monto exacto del ${pct}% — perfecto`;
    renderPrincipal();
  }
}
function onAhoFijoChange(){
  const v=parseFloat(id('aho-fijo').value)||0;
  S.ahoMonto=v; save();
  const perc=calcTotalPerc();
  id('aho-pct-eq').value=perc>0?(v/perc*100).toFixed(1)+'% de percepciones':'—';
  renderPrincipal();
}

// ═══════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════
// SIDEBAR DESKTOP
// ═══════════════════════════════════════════════════════
function goSidebar(tabId, btn){
  goTabBtn(tabId);
  if(btn){
    document.querySelectorAll('.sb-tab').forEach(b=>b.classList.remove('on'));
    btn.classList.add('on');
  }
  // Show desktop topbar for current screen — solo en desktop
  document.querySelectorAll('.desktop-topbar').forEach(t=>t.style.display='none');
  setTimeout(()=>{
    if(window.innerWidth >= 1080){
      document.querySelectorAll('.scr.on .desktop-topbar').forEach(t=>t.style.display='');
    }
  },10);
}

function syncSidebarAlert(){
  const sbAlert = id('sb-alert');
  if(!sbAlert) return;
  const alertEl = id('cobro-alert');
  const cls = alertEl.className.replace('alert','').trim();
  sbAlert.className = 'sb-alert ' + cls;
  sbAlert.textContent = id('cobro-txt').textContent;
}

function updateDates(){
  const fmt = new Date().toLocaleDateString('es-MX',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
  const short = new Date().toLocaleDateString('es-MX',{weekday:'short',day:'numeric',month:'short'});
  if(id('hdr-date')) id('hdr-date').textContent = short;
  if(id('sb-date')) id('sb-date').textContent = fmt;
  document.querySelectorAll('[id^=dt-date]').forEach(el=>el.textContent=fmt);
}

// ═══════════════════════════════════════════════════════
// BORRADO GLOBAL — funciones onclick directas
// ═══════════════════════════════════════════════════════
window.borrarSvc = async function(i){
  // v3.50.2: soft-delete — preserva fotografía pasada
  const item = S.servicios[i];
  if(!item) return;
  const hoyStr = todayStr();
  item.fechaEliminado = hoyStr;
  if(item.id){
    const {error} = await supa.from('servicios').update({fecha_eliminado: hoyStr}).eq('id', item.id);
    if(error) console.error('borrarSvc error:', error.message);
  }
  localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
  window.renderSvc(); renderPrincipal();
};
window.borrarExt = async function(i){
  const item = S.extras[i];
  if(item && item.id) await supa.from('extras').delete().eq('id', item.id);
  S.extras.splice(i,1);
  localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
  window.renderExt(); renderPrincipal(); renderAhorroConfig();
};
window.borrarMov = async function(i){
  const item = S.movimientos[i];
  if(item && item.id) await supa.from('movimientos').delete().eq('id', item.id);
  S.movimientos.splice(i,1);
  localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
  window.renderTDC(); renderPrincipal();
};
window.borrarMsi = async function(i){
  // v3.50.2: soft-delete — preserva fotografía pasada
  const item = S.msis[i];
  if(!item) return;
  const hoyStr = todayStr();
  item.fechaEliminado = hoyStr;
  if(item.id) await supa.from('msis').update({fecha_eliminado: hoyStr}).eq('id', item.id);
  localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
  window.renderTDC(); renderPrincipal();
};
window.borrarDeu = async function(i){
  if(!confirm('¿Eliminar esta deuda?')) return;
  const item = S.deudas[i];
  if(item && item.id) await supa.from('deudas').delete().eq('id', item.id);
  S.deudas.splice(i,1);
  localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
  window.renderDeu(); renderPrincipal();
};
window.toggleMov = async function(i){
  S.movimientos[i].incluir = S.movimientos[i].incluir==='SI'?'NO':'SI';
  if(S.movimientos[i].id) await supa.from('movimientos').update({incluir:S.movimientos[i].incluir}).eq('id',S.movimientos[i].id);
  save(); window.renderTDC(); renderPrincipal();
};
window.toggleMsi = async function(i){
  S.msis[i].incluir = S.msis[i].incluir==='SI'?'NO':'SI';
  if(S.msis[i].id) await supa.from('msis').update({incluir:S.msis[i].incluir}).eq('id',S.msis[i].id);
  save(); window.renderTDC(); renderPrincipal();
};

// ═══════════════════════════════════════════════════════
// EVENT DELEGATION — fallback for any remaining data-action buttons
// ═══════════════════════════════════════════════════════
document.addEventListener('click', function(e){
  const t = e.target;
  // data-action attribute approach
  const action = t.dataset.action || t.closest('[data-action]')?.dataset.action;
  const idx = parseInt(t.dataset.idx ?? t.closest('[data-action]')?.dataset.idx);

  if(!action) return;

  if(action==='del-svc'){
    const item=S.servicios[idx];
    if(item&&item.id) supa.from('servicios').delete().eq('id',item.id).catch(console.warn);
    S.servicios.splice(idx,1);
    localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
    window.renderSvc();renderPrincipal();
  }
  else if(action==='del-ext'){
    const item=S.extras[idx];
    if(item&&item.id) supa.from('extras').delete().eq('id',item.id).catch(console.warn);
    S.extras.splice(idx,1);
    localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
    window.renderExt();renderPrincipal();renderAhorroConfig();
  }
  else if(action==='del-mov'){
    const item=S.movimientos[idx];
    if(item&&item.id) supa.from('movimientos').delete().eq('id',item.id).catch(console.warn);
    S.movimientos.splice(idx,1);
    localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
    renderTDC();renderPrincipal();
  }
  else if(action==='del-msi'){
    const item=S.msis[idx];
    if(item&&item.id) supa.from('msis').delete().eq('id',item.id).catch(console.warn);
    S.msis.splice(idx,1);
    localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
    renderTDC();renderPrincipal();
  }
  else if(action==='del-tar'){ delTar(idx); }
  else if(action==='del-deu'){
    if(confirm('¿Eliminar esta deuda?')){
      const item=S.deudas[idx];
      if(item&&item.id) supa.from('deudas').delete().eq('id',item.id).catch(console.warn);
      S.deudas.splice(idx,1);
      localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
      renderDeu();renderPrincipal();
    }
  }
  else if(action==='tog-mov'){
    S.movimientos[idx].incluir=S.movimientos[idx].incluir==='SI'?'NO':'SI';
    if(S.movimientos[idx].id) supa.from('movimientos').update({incluir:S.movimientos[idx].incluir}).eq('id',S.movimientos[idx].id).catch(console.warn);
    save();renderTDC();renderPrincipal();
  }
  else if(action==='tog-msi'){
    S.msis[idx].incluir=S.msis[idx].incluir==='SI'?'NO':'SI';
    if(S.msis[idx].id) supa.from('msis').update({incluir:S.msis[idx].incluir}).eq('id',S.msis[idx].id).catch(console.warn);
    save();renderTDC();renderPrincipal();
  }
});

// Override old inline-onclick render functions to use data-action instead
// Patch renderSvc
const _origRenderSvc = renderSvc;
window.renderSvc = function(){
  const list = id('svc-list');
  const label = S.modo==='QUINCENAL'?'quincena':'semana';
  // v3.50.2: respetar soft-delete
  const serviciosVis = S.servicios.filter(s => itemVisibleEnPeriodo(s));
  if(!serviciosVis.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin servicios — agrega el primero</div>';
    id('tot-svc').textContent='$0.00'; return;
  }
  // Filtrar servicios que no aplican a este periodo (creados en periodo posterior)
  const visibles = serviciosVis.map(s=>({s, i:S.servicios.indexOf(s), calc:calcSvcEnPeriodo(s)})).filter(o=>o.calc!==null);
  if(!visibles.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin servicios activos en este periodo</div>';
    id('tot-svc').textContent='$0.00'; return;
  }

  list.innerHTML = visibles.map(({s,i,calc})=>{
    // Respetar freqSvc: SEMANAL / QUINCENAL / MENSUAL+
    const freq = s.freqSvc==='SEMANAL' ? 'Semanal'+(s.diaSemana?' · '+s.diaSemana:'')
              : s.freqSvc==='QUINCENAL' ? 'Quincenal'
              : freqLabel(s.cadacuanto||1);
    // Sub-label: usar S/Q según el modo del usuario
    const subLetra = S.modo==='SEMANAL' ? 'S' : 'Q';
    // Mostrar S/Q solo cuando aporta info: NO mostrar si freq y modo coinciden trivialmente
    // (servicio semanal + modo semanal = siempre 1/1, redundante)
    const ocultarSub = (s.freqSvc==='SEMANAL' && S.modo==='SEMANAL') ||
                       (s.freqSvc==='QUINCENAL' && S.modo==='QUINCENAL');
    const sublbl = (!ocultarSub && calc && calc.nTotal>=1) ? `${subLetra}${calc.quincenaActual}/${calc.nTotal}` : '';
    const proxFecha = calcProxPagoSvc(s);
    // Solo mostrar día N en MENSUAL+ (no en SEMANAL ni QUINCENAL)
    const diaInfo = (s.freqSvc!=='SEMANAL' && s.freqSvc!=='QUINCENAL' && s.diaPago) ? ' · día '+s.diaPago : '';
    // Monto a la derecha: SEMANAL/QUINCENAL no es "/mes"
    const montoLbl = s.freqSvc==='SEMANAL' ? '/sem'
                  : s.freqSvc==='QUINCENAL' ? '/quinc'
                  : ((s.cadacuanto||1)>1?'/'+s.cadacuanto+'m':'/mes');
    return `<div class="svc">
      <div class="svc-info">
        <div class="svc-name">${s.concepto}</div>
        <div class="svc-sub">${freq}${diaInfo}${sublbl?' · '+sublbl:''}</div>
        ${proxFecha?`<div style="font-size:11px;color:var(--text2);margin-top:3px">Próximo pago: <strong style="color:var(--text)">${proxFecha}</strong></div>`:''}
      </div>
      <div class="svc-right">
        <div style="font-size:13px;font-weight:700;font-family:var(--mono);color:var(--text2)">${mxn(s.monto)}${montoLbl}</div>
        <div style="font-size:11px;color:var(--teal);margin-top:2px">-${mxn(calc?calc.pagoQuincena:0)} / ${label}</div>
      </div>
      <span class="ch-del" onclick="borrarSvc(${i})">×</span>
    </div>`;
  }).join('');
  id('tot-svc').textContent = '-'+mxn(calcTotalSvc());
};

const _origRenderExt = renderExt;
window.renderExt = function(){
  const list = id('ext-list');
  const extrasVis = extrasDelPeriodoActual();
  if(!extrasVis.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin ingresos extra este periodo</div>';
    id('tot-ext').textContent='$0.00'; return;
  }
  list.innerHTML = extrasVis.map(e=>{
    const i = S.extras.indexOf(e);
    return `
    <div class="ext-item">
      <div class="ext-dot"></div>
      <div class="ext-info">
        <div class="ext-name">${e.concepto}</div>
        <div class="ext-desc">${e.fecha||''} · ${e.desc||''}</div>
      </div>
      <div class="ext-right">
        <div class="ext-a">+${mxn(e.monto)}</div>
      </div>
      <span class="ch-del" onclick="borrarExt(${i})" title="Eliminar">×</span>
    </div>`;
  }).join('');
  id('tot-ext').textContent = '+'+mxn(calcTotalExtras());
};

const _origRenderTDC = renderTDC;
let tdcFiltro = 'todas';
function setTdcFiltro(val){ tdcFiltro=val; window.renderTDC(); }

window.renderTDC = function(){
  const cardsEl = id('tdc-cards-list');
  const hoy = new Date(); hoy.setHours(0,0,0,0);

  // v3.50.2: respetar soft-delete de tarjetas
  const tarjetasVis = S.tarjetas.filter(t => itemVisibleEnPeriodo(t));

  if(!tarjetasVis.length){
    cardsEl.innerHTML='<div class="empty" style="margin-bottom:12px"><div class="empty-icon">—</div>Sin tarjetas — agrega la primera</div>';
    if(id('tdc-filtro-tabs')) id('tdc-filtro-tabs').innerHTML='';
  } else {
    cardsEl.innerHTML = tarjetasVis.map(t=>{
      const i = S.tarjetas.indexOf(t);
      const cicloAct = cicloActualTarjeta(t); // ciclo activo desde HOY (para label superior)
      const cicloVis = cicloVisibleEnPeriodo(t); // ciclo visible respetando 3 condiciones
      const limpiar = debenLimpiarse(t);
      // v3.50: usar info.modoCaso en lugar de standby
      const info = calcInfoTarjetaEnPeriodo(t);
      // El label "Corte X · Pago Y" siempre muestra el ciclo activo de HOY (en tiempo real, no del periodo navegado)
      const fmtCorteAct = cicloAct.corteIni.toLocaleDateString('es-MX',{day:'2-digit',month:'short'});
      const fmtLimAct = cicloAct.limite.toLocaleDateString('es-MX',{day:'2-digit',month:'short'});
      const diasPago = Math.max(0,Math.round((cicloAct.limite-hoy)/(1000*60*60*24)));
      const nCobros = Math.max(1, contarDiasCobro(cicloAct.limiteStr));
      // Movimientos del ciclo visible — respetar soft-delete (mov o cascada de tarjeta)
      const movsTar = S.movimientos.filter(m=>m.tarjeta===t.nombre && itemVisibleEnPeriodo(m) && movPerteneceAlCicloVisible(t,m.fecha));
      const totalMovTodo = movsTar.reduce((a,m)=>a+m.monto,0);
      const totalMovMio = movsTar.filter(m=>m.incluir==='SI').reduce((a,m)=>a+m.monto,0);
      // MSI de esta tarjeta (todos, en tiempo real) — respetando soft-delete del MSI
      const msisTar = S.msis.filter(m=>m.tarjeta===t.nombre && itemVisibleEnPeriodo(m));
      const totalMsiBrutoMes = msisTar.reduce((a,m)=>a+(m.monto/m.plazo),0);
      const totalMsiMioBrutoMes = msisTar.filter(m=>m.incluir==='SI').reduce((a,m)=>a+(m.monto/m.plazo),0);
      const totalTarjetaBruto = totalMovTodo + totalMsiBrutoMes;
      const totalMioBruto = totalMovMio + totalMsiMioBrutoMes;
      // Línea de detalle según modoCaso
      let detLine;
      if(info && info.modoCaso === 'A_corte'){
        detLine = `📊 Caso A · Corte abierto · ${cicloVis.cicloLabel}`;
      } else if(info && info.modoCaso === 'A_limite'){
        detLine = `✅ Caso A · Nuevo ciclo · ${cicloVis.cicloLabel}`;
      } else if(info && info.modoCaso === 'B'){
        detLine = `✅ Caso B · Nuevo ciclo · ${cicloVis.cicloLabel}`;
      } else {
        detLine = `${diasPago} días · ${nCobros} ${S.modo==='QUINCENAL'?'quincena':'semana'}${nCobros===1?'':'s'} · Movs: ${cicloVis.cicloLabel}${limpiar?' · Nuevo ciclo':''}`;
      }
      return `<div class="tdc-card ${t.color||'tdc-b'}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:2px">
          <div class="tdc-name">${t.nombre}</div>
          <div class="tdc-tag">Corte ${fmtCorteAct} · Pago ${fmtLimAct}</div>
        </div>
        <div class="tdc-det">${detLine}</div>
        <div class="tdc-amts">
          <div class="tdc-bl"><div class="tdc-bll">Total tarjeta</div><div class="tdc-blv">${mxn(totalTarjetaBruto)}</div></div>
          <div class="tdc-bl"><div class="tdc-bll">Solo lo mío</div><div class="tdc-blv">${mxn(totalMioBruto)}</div></div>
          <div class="tdc-bl"><div class="tdc-bll">MSI total</div><div class="tdc-blv">${mxn(totalMsiBrutoMes)}</div></div>
        </div>
        <div style="margin-top:8px">
          <span class="ch-del" data-action="del-tar" data-idx="${i}" style="font-size:11px;padding:3px 8px;border:1px solid rgba(248,113,113,.3);border-radius:6px;cursor:pointer;color:var(--red)">× eliminar</span>
        </div>
      </div>`;
    }).join('');

    if(id('tdc-filtro-tabs')){
      const tabs=[{n:'Todas',v:'todas'},...tarjetasVis.map(t=>({n:t.nombre,v:t.nombre}))];
      id('tdc-filtro-tabs').innerHTML=tabs.map(t=>`
        <button onclick="setTdcFiltro('${t.v}')" style="
          padding:5px 12px;border-radius:20px;cursor:pointer;
          border:1px solid ${tdcFiltro===t.v?'var(--blue)':'var(--border)'};
          background:${tdcFiltro===t.v?'rgba(79,142,247,.15)':'transparent'};
          color:${tdcFiltro===t.v?'var(--blue)':'var(--text2)'};
          font-family:var(--font);font-size:11px;font-weight:600;white-space:nowrap;
        ">${t.n}</button>`).join('');
    }
  }

  // Label del corte visible: SOLO se muestra cuando hay una tarjeta específica filtrada
  const lblEl = id('mov-corte-lbl');
  if(lblEl){
    if(tdcFiltro && tdcFiltro !== 'todas'){
      const tarFiltro = S.tarjetas.find(t => t.nombre === tdcFiltro);
      if(tarFiltro){
        const cv = cicloVisibleEnPeriodo(tarFiltro);
        const fIni = cv.corteIni.toLocaleDateString('es-MX',{day:'numeric',month:'long'});
        const fFin = cv.corteFin.toLocaleDateString('es-MX',{day:'numeric',month:'long'});
        const fLim = cv.limite.toLocaleDateString('es-MX',{day:'numeric',month:'long'});
        lblEl.innerHTML = `Corte: <strong style="color:var(--text)">${fIni} – ${fFin}</strong> · Límite de pago: <strong style="color:var(--amber)">${fLim}</strong> · ${tarFiltro.nombre}`;
      } else {
        lblEl.innerHTML = '';
      }
    } else {
      lblEl.innerHTML = '';
    }
  }

  const opts=S.tarjetas.filter(itemActivoHoy).map(t=>`<option>${t.nombre}</option>`).join('');
  id('mov-tar').innerHTML=opts||'<option>Sin tarjetas</option>';
  id('msi-tar').innerHTML=opts||'<option>Sin tarjetas</option>';

  // ═══════════════════════════════════════════════════════════════
  // SECCIÓN MOVIMIENTOS — render v3.50 (Caso A/B con Q por compra)
  // ═══════════════════════════════════════════════════════════════
  const esGlobal = tdcFiltro==='todas';

  // Filtrar movimientos visibles del ciclo
  // v3.50.2: respetar soft-delete del mov y de la tarjeta padre
  const movVisibles = S.movimientos.filter(m=>{
    if(!itemVisibleEnPeriodo(m)) return false;
    const tar=S.tarjetas.find(t=>t.nombre===m.tarjeta);
    if(!tar) return false;
    if(!itemVisibleEnPeriodo(tar)) return false;
    return movPerteneceAlCicloVisible(tar, m.fecha);
  });
  let movF = esGlobal ? movVisibles : movVisibles.filter(m=>m.tarjeta===tdcFiltro);
  // v3.50: ordenar por fecha (las viejas arriba, las nuevas abajo)
  movF.sort((a, b) => (a.fecha||'').localeCompare(b.fecha||''));
  const movEl=id('mov-list');

  const tarFiltroObj = (!esGlobal) ? S.tarjetas.find(t=>t.nombre===tdcFiltro) : null;
  const infoFiltro = tarFiltroObj ? calcInfoTarjetaEnPeriodo(tarFiltroObj) : null;

  // Botones:
  // - +mov: siempre habilitado
  // - Limpiar: visible cuando hay tarjeta filtrada
  const addMovBtn = document.querySelector('[onclick*="abrirAgregarMov"]');
  const limpiarBtn = document.querySelector('[onclick*="limpiarMov"]');
  if(addMovBtn){
    addMovBtn.disabled = false;
    addMovBtn.style.opacity = '';
    addMovBtn.style.cursor = '';
    addMovBtn.title = '';
    addMovBtn.style.display = '';
  }
  if(limpiarBtn){
    if(esGlobal){
      limpiarBtn.style.display = 'none';
    } else {
      limpiarBtn.style.display = '';
      limpiarBtn.disabled = false;
    }
  }

  // ─── Caja de totales ───
  const totalesBox = id('mov-totales-box');
  if(totalesBox){
    if(esGlobal){
      // Vista TODAS: gran total mío + no mío
      let granTotalMio = 0, granTotalNoMio = 0;
      S.tarjetas.forEach(t => {
        if(!itemVisibleEnPeriodo(t)) return;
        const info = calcInfoTarjetaEnPeriodo(t);
        if(!info) return;
        granTotalMio += info.totalMio;
        granTotalNoMio += info.totalNoMio;
      });
      const granTotal = granTotalMio + granTotalNoMio;
      if(granTotal === 0){
        totalesBox.innerHTML = '';
      } else {
        totalesBox.innerHTML = `
          <div style="background:rgba(167,139,250,.06);border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:6px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="font-size:12px;color:var(--text2)">Total mío</span>
              <strong style="font-family:var(--mono);color:var(--teal)">${mxn(granTotalMio)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="font-size:12px;color:var(--text2)">Total no mío</span>
              <strong style="font-family:var(--mono);color:var(--text2)">${mxn(granTotalNoMio)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:6px;margin-top:2px">
              <span style="font-size:13px;font-weight:700">TOTAL</span>
              <strong style="font-family:var(--mono);color:var(--purple);font-size:15px">${mxn(granTotal)}</strong>
            </div>
          </div>`;
      }
    } else {
      // Filtro de tarjeta específica
      const info = infoFiltro;
      if(info && (info.totalMio + info.totalNoMio) > 0){
        const fLim = info.cv.limite.toLocaleDateString('es-MX',{day:'numeric',month:'long'});
        const totalGen = info.pagoEstePerodoMio + info.pagoEstePerodoNoMio;

        // En Caso A_corte: NO mostrar Q en headers (cada compra tiene su propia Q individual)
        // En Caso B y resto: mostrar Q en los totales
        let lblQMio, lblQNoMio;
        if(info.modoCaso === 'A_corte'){
          lblQMio = `pago este periodo (mezcla Q viejas + nuevas) · Límite ${fLim}`;
          lblQNoMio = `pago este periodo (mezcla Q viejas + nuevas) · Límite ${fLim}`;
        } else {
          const lblQ = `Q${info.quincenaActual}/${info.nTotal}`;
          lblQMio = `${lblQ} · -${mxn(info.pagoQuincenaMio)} / quincena · Límite ${fLim}`;
          lblQNoMio = `${lblQ} · -${mxn(info.pagoQuincenaNoMio)} / quincena · Límite ${fLim}`;
        }

        totalesBox.innerHTML = `
          <div style="background:rgba(79,142,247,.06);border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:8px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
              <div>
                <div style="font-size:12px;color:var(--text2)">Total mío</div>
                <div style="font-size:10px;color:var(--text3)">${lblQMio}</div>
              </div>
              <strong style="font-family:var(--mono);color:var(--teal)">${mxn(info.totalMio)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
              <div>
                <div style="font-size:12px;color:var(--text2)">Total no mío</div>
                <div style="font-size:10px;color:var(--text3)">${lblQNoMio}</div>
              </div>
              <strong style="font-family:var(--mono);color:var(--text2)">${mxn(info.totalNoMio)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:6px;margin-top:2px">
              <span style="font-size:13px;font-weight:700">PAGO ESTE PERIODO</span>
              <strong style="font-family:var(--mono);color:var(--purple);font-size:15px">${mxn(totalGen)}</strong>
            </div>
          </div>`;
      } else {
        totalesBox.innerHTML = '';
      }
    }
  }

  // ─── Lista de movimientos ───
  if(!movF.length){
    movEl.innerHTML=`<div class="empty"><div class="empty-icon">—</div>${esGlobal?'Sin movimientos en este periodo':'Sin movimientos para '+tdcFiltro}</div>`;
  } else {
    // Helper: para cada mov, calcular su Q (solo en Caso A_corte)
    const getQLabel = (m) => {
      if(esGlobal) return null;
      if(!infoFiltro || infoFiltro.modoCaso !== 'A_corte' || !infoFiltro.movsConQ) return null;
      const item = infoFiltro.movsConQ.find(x => x.mov === m);
      if(!item) return null;
      return `Q${item.q}/${item.qT}${item.esViejo ? ' · viejo' : ''}`;
    };

    movEl.innerHTML = movF.map(m=>{
      const i=S.movimientos.indexOf(m);
      const qLabel = getQLabel(m);
      const qBadge = qLabel ? ` · <span style="color:var(--amber);font-weight:600">${qLabel}</span>` : '';
      return `<div class="chi">
        <div class="chk ${m.incluir==='SI'?'on':'off'}" onclick="toggleMov(${i})" style="cursor:pointer">${m.incluir==='SI'?'✓':'✕'}</div>
        <div class="ch-info">
          <div class="ch-name ${m.incluir==='NO'?'x':''}">${m.concepto}</div>
          <div class="ch-sub">${m.fecha||''} · ${m.tarjeta}${qBadge}</div>
        </div>
        <div class="ch-a ${m.incluir==='NO'?'x':''}">${mxn(m.monto)}</div>
        ${!esGlobal?`<span class="ch-del" onclick="delMov(${i})">×</span>`:''}
      </div>`;
    }).join('');
  }

  // MSI en TDC: aparece cuando debenLimpiarse es true (o fue true en un periodo anterior)
  // Para persistir el MSI cuando 3/3 no se cumple pero sí se cumplió antes,
  // buscamos hacia atrás el periodo más reciente donde sí se cumplió.
  const msiVisEl = id('msi-list');

  // Helper: encontrar el periodo más reciente (≤ actual) donde debenLimpiarse fue true
  function findLastLimpioIdx(tar){
    const saved = S.periodoIdx;
    for(let i=saved; i>=0; i--){
      S.periodoIdx = i;
      if(debenLimpiarse(tar)){ S.periodoIdx = saved; return i; }
    }
    S.periodoIdx = saved;
    return -1;
  }

  // Helper: calcular MSI para un periodo específico
  function calcMsiEnPeriodoIdx(m, tar, idx){
    const saved = S.periodoIdx;
    S.periodoIdx = idx;
    const r = calcMsiEnPeriodo(m, tar);
    S.periodoIdx = saved;
    return r;
  }

  const msiVis = S.msis.filter(m=>{
    if(!itemVisibleEnPeriodo(m)) return false; // v3.50.2: soft-delete
    const tar=S.tarjetas.find(t=>t.nombre===m.tarjeta);
    if(!tar||!m.fechaCompra) return false;
    if(!itemVisibleEnPeriodo(tar)) return false; // tarjeta soft-deleted
    return findLastLimpioIdx(tar) >= 0;
  }).filter(m=>tdcFiltro==='todas'||m.tarjeta===tdcFiltro);

  if(!msiVis.length){
    msiVisEl.innerHTML=`<div class="empty" style="font-size:11px;padding:6px 0;color:var(--text3)">Sin MSI del ciclo visible</div>`;
  } else {
    msiVisEl.innerHTML = msiVis.map(m=>{
      const excl = m.incluir==='NO';
      const tar = S.tarjetas.find(t=>t.nombre===m.tarjeta);
      // Calcular MSI con el periodo del último limpio (para que TDC refleje el estado congelado)
      const lastIdx = tar ? findLastLimpioIdx(tar) : -1;
      const calc = (tar && lastIdx>=0) ? calcMsiEnPeriodoIdx(m, tar, lastIdx) : null;
      const pagoMensual = (m.monto||0)/(m.plazo||1);
      const sublbl = calc ? `Plazo ${calc.plazoActual} de ${m.plazo} · Q${calc.quincenaActual}/${calc.nTotal}` : `Plazo ${m.pagoActual||1} de ${m.plazo}`;
      const ppp = calc ? calc.pagoQuincena : pagoMensual;
      return `<div class="msi ${excl?'x':''}" style="opacity:.85">
        <div class="msi-hdr">
          <div>
            <div class="msi-name ${excl?'x':''}">${m.concepto} <span style="font-size:10px;color:var(--text3)">(solo lectura)</span></div>
            <div class="msi-sub" style="color:var(--teal)">${sublbl}</div>
          </div>
          <div style="text-align:right">
            <div class="msi-a ${excl?'x':''}">${mxn(pagoMensual)}/mes</div>
            <div style="font-size:10px;color:var(--text2)">→ ${mxn(ppp)}/quincena</div>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  const totalMovs = calcTotalMov();
  id('tot-tdc').textContent='-'+mxn(totalMovs);
  const bd=[];
  if(totalMovs) bd.push(`Movimientos míos: ${mxn(totalMovs)}`);
  const excluidos=S.movimientos.filter(m=>m.incluir==='NO').reduce((a,m)=>a+m.monto,0);
  if(excluidos) bd.push(`Excluidos: ${mxn(excluidos)}`);
  id('tdc-breakdown').textContent=bd.join(' · ')||'—';
};

const _origRenderDeu = renderDeu;
window.renderDeu = function(){
  const list=id('deu-list');
  if(!S.deudas.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin deudas registradas</div>';
    id('tot-deu').textContent='$0.00'; return;
  }
  list.innerHTML=S.deudas.map((d,i)=>{
    const calc = calcDeuEnPeriodo(d);

    const totalPagar=d.pago*d.plazo, interes=Math.max(0,totalPagar-(d.monto||0));
    const tasa=d.monto&&d.plazo?((interes/d.monto)/(d.plazo/(d.freq==='MENSUAL'?12:d.freq==='QUINCENAL'?24:52))*100):0;

    if(!calc){
      const pct = d.plazo>0 ? 100 : 0;
      return `<div class="deu" style="opacity:.5">
        <div class="deu-hdr">
          <div class="deu-name" style="font-size:15px;font-weight:700;color:var(--text)">${d.concepto}</div>
          <span class="badge a" style="font-size:11px">${d.freq}${d.dia?' · día '+d.dia:''}</span>
        </div>
        <div class="prog"><div class="prog-f" style="width:100%;background:var(--green)"></div></div>
        <div class="deu-pago-row" style="margin-top:10px">
          <span style="font-size:13px;color:var(--green);font-weight:700">Liquidada</span>
          <span class="ch-del" onclick="borrarDeu(${i})">×</span>
        </div>
      </div>`;
    }

    const {plazoActual, nTotal, quincenaActual, pagoMensual, pagoQuincena} = calc;
    const restantes = Math.max(0, d.plazo - plazoActual + 1);
    const pct = d.plazo>0 ? Math.round(plazoActual/d.plazo*100) : 0;
    const label = S.modo==='QUINCENAL'?'Quincena':'Semana';
    const sublbl = `${label} ${quincenaActual} de ${nTotal} · Pago ${plazoActual} de ${d.plazo}`;
    const pagosYaHechos = Math.max(0, plazoActual - 1);
    const saldoActual = Math.max(0, totalPagar - pagosYaHechos * d.pago);

    return `<div class="deu">
      <div class="deu-hdr">
        <div class="deu-name" style="font-size:15px;font-weight:700;color:var(--text)">${d.concepto}</div>
        <span class="badge a" style="font-size:11px">${d.freq}</span>
      </div>
      <div class="deu-stats" style="margin:6px 0;gap:12px">
        <div class="deu-stat" style="font-size:13px;color:var(--text2)">Pago <span style="color:var(--text);font-weight:700">${plazoActual}</span> de <span style="color:var(--text);font-weight:700">${d.plazo}</span></div>
        <div class="deu-stat" style="font-size:13px;color:var(--text2)">Faltan <span style="color:var(--green);font-weight:700">${restantes}</span></div>
      </div>
      <div style="font-size:12px;color:var(--teal);font-weight:600;margin-bottom:6px">${sublbl}</div>
      <div class="prog"><div class="prog-f" style="width:${pct}%;background:var(--green)"></div></div>
      ${interes>0?`<div class="deu-rates" style="margin-top:8px">
        <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Tasa anual</div><div class="rate-v" style="font-size:13px;color:var(--text);font-weight:700">${tasa.toFixed(1)}%</div></div>
        <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Interés total</div><div class="rate-v r" style="font-size:13px;font-weight:700">${mxn(interes)}</div></div>
        <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Se debe aún</div><div class="rate-v r" style="font-size:13px;font-weight:700;color:var(--amber)">${mxn(saldoActual)}</div></div>
      </div>`:''}
      <div class="deu-pago-row" style="margin-top:10px">
        <span style="font-size:13px;color:var(--text2);font-weight:500">Pago ${d.freq.toLowerCase()}: ${mxn(d.pago)} → este periodo:</span>
        <span style="font-size:15px;font-weight:800;color:var(--amber);font-family:var(--mono)">-${mxn(pagoQuincena)}</span>
        <span class="ch-del" onclick="borrarDeu(${i})">×</span>
      </div>
    </div>`;
  }).join('');
  id('tot-deu').textContent='-'+mxn(calcTotalDeu());
};

// Override renderAll to include sidebar + desktop topbar sync
window.renderAll = function(){
  renderPeriodoNav();
  renderPrincipal();
  window.renderSvc();
  window.renderExt();
  window.renderTDC();
  window.renderMsi();
  window.renderDeu();
  window.renderOtros();
  renderAhorro();
  renderAhorroConfig();
  if(id('modo-lbl')) id('modo-lbl').textContent=S.modo==='QUINCENAL'?'Quincenal':'Semanal';
  updateDates();
  syncSidebarAlert();
  aplicarSecciones();
  // Aplicar bloqueo global si el periodo navegado tiene snapshot guardado (foto del momento)
  aplicarBloqueoPeriodo();
};

// ═══════════════════════════════════════════════════════
// Bloqueo global del periodo cuando hay snapshot guardado.
// Recorre el DOM y deshabilita botones de agregar/eliminar/limpiar/edición
// en TODAS las secciones para que sea modo solo-lectura.
// ═══════════════════════════════════════════════════════
function aplicarBloqueoPeriodo(){
  const bloq = isPeriodoBloqueado();
  // Botones de agregar (.add-btn) y agregar tarjeta
  document.querySelectorAll('.add-btn, [onclick*="openModal(\'m-tar\')"]').forEach(b=>{
    b.disabled = bloq;
    b.style.opacity = bloq ? '0.4' : '';
    b.style.cursor = bloq ? 'not-allowed' : '';
    b.style.pointerEvents = bloq ? 'none' : '';
  });
  // Botones eliminar individual (×) y acciones de listas
  document.querySelectorAll('.ch-del, .btn-danger').forEach(b=>{
    b.style.display = bloq ? 'none' : '';
  });
  document.querySelectorAll('[onclick*="toggleMov"], [onclick*="toggleMsi"], [onclick*="toggleOtroFijo"]').forEach(b=>{
    b.style.pointerEvents = bloq ? 'none' : '';
    b.style.opacity = bloq ? '0.5' : '';
  });
  // Botones limpiar (los que tienen onclick con "limpiar")
  document.querySelectorAll('[onclick*="limpiar"]').forEach(b=>{
    if(bloq){
      b.style.display = 'none';
    } else if(b.style.display === 'none' && !b.dataset.alwaysHidden){
      b.style.display = '';
    }
  });
  // Inputs de monto/sueldo/ahorro con sus IDs reales en index.html
  ['inp-sueldo','aho-inp','aho-fijo','pct-sl','msw-pct','msw-fix'].forEach(idn=>{
    const el = id(idn);
    if(el){
      el.disabled = bloq;
      if(bloq){
        el.style.opacity = '0.6';
        el.style.cursor = 'not-allowed';
      } else {
        el.style.opacity = (idn === 'inp-sueldo' && S.sueldoFijo) ? '0.6' : '';
        el.style.cursor = (idn === 'inp-sueldo' && S.sueldoFijo) ? 'not-allowed' : '';
      }
    }
  });
  // Toggle sueldo fijo (en móvil y desktop)
  ['tog-fijo','tog-fijo-dt'].forEach(idn=>{
    const el = id(idn);
    if(el){
      el.style.pointerEvents = bloq ? 'none' : '';
      el.style.opacity = bloq ? '0.5' : '';
    }
  });
  // Banner amarillo de "Periodo activo" no debe salir si está bloqueado
  if(bloq){
    const banner = id('close-banner');
    if(banner) banner.classList.remove('show');
  }
  // Mostrar mensaje claro arriba si está bloqueado
  const lockMsg = id('periodo-lock-msg');
  if(lockMsg){
    lockMsg.style.display = bloq ? 'block' : 'none';
  }
}
window.aplicarBloqueoPeriodo = aplicarBloqueoPeriodo;

// ═══════════════════════════════════════════════════════
// RENDER MSI — sección independiente, en tiempo real
// ═══════════════════════════════════════════════════════
// Filtro de tarjeta para sección MSI
let msiFiltro = 'todas';
window.setMsiFiltro = function(v){
  msiFiltro = v;
  window.renderMsi();
};

window.renderMsi = function(){
  const list = id('msi-section-list');
  if(!list) return;
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const p = PERIODOS[S.periodoIdx];

  // v3.50.2: respetar soft-delete (de MSIs y de tarjetas)
  const tarjetasVisMsi = S.tarjetas.filter(t => itemVisibleEnPeriodo(t));
  const msisVis = S.msis.filter(m => itemVisibleEnPeriodo(m));

  // ─── Filtro por tarjeta ───
  const filtroTabs = id('msi-filtro-tabs');
  if(filtroTabs){
    if(tarjetasVisMsi.length === 0){
      filtroTabs.innerHTML = '';
    } else {
      const tabs = [{n:'Todas',v:'todas'}, ...tarjetasVisMsi.map(t=>({n:t.nombre,v:t.nombre}))];
      filtroTabs.innerHTML = tabs.map(t => `
        <button onclick="setMsiFiltro('${t.v}')" style="
          padding:5px 12px;border-radius:20px;cursor:pointer;
          border:1px solid ${msiFiltro===t.v?'var(--purple)':'var(--border)'};
          background:${msiFiltro===t.v?'rgba(167,139,250,.15)':'transparent'};
          color:${msiFiltro===t.v?'var(--purple)':'var(--text2)'};
          font-family:var(--font);font-size:11px;font-weight:600;white-space:nowrap;
        ">${t.n}</button>`).join('');
    }
  }

  // ─── Caja informativa de totales ───
  const totalesBox = id('msi-totales-box');
  if(totalesBox){
    let totalMio = 0, totalNoMio = 0;
    msisVis.forEach(m => {
      if(msiFiltro !== 'todas' && m.tarjeta !== msiFiltro) return;
      const tar = S.tarjetas.find(t => t.nombre === m.tarjeta);
      if(!tar || !itemVisibleEnPeriodo(tar)) return;
      const calc = calcMsiEnPeriodo(m, tar);
      if(!calc) return; // liquidado
      if(m.incluir === 'SI'){
        totalMio += calc.pagoQuincena;
      } else {
        totalNoMio += calc.pagoQuincena;
      }
    });
    const totalGen = totalMio + totalNoMio;
    if(totalGen === 0){
      totalesBox.innerHTML = '';
    } else {
      const filtroLbl = msiFiltro === 'todas' ? 'Todas las tarjetas' : msiFiltro;
      totalesBox.innerHTML = `
        <div style="background:rgba(167,139,250,.06);border:1px solid var(--border);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:4px;font-size:12px">
          <div style="font-size:10px;color:var(--text3);margin-bottom:2px">Resumen por quincena · ${filtroLbl}</div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total mío</span><strong style="font-family:var(--mono);color:var(--teal)">${mxn(totalMio)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total no mío</span><strong style="font-family:var(--mono);color:var(--text2)">${mxn(totalNoMio)}</strong></div>
          ${msiFiltro==='todas' ? `<div style="display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:4px;margin-top:2px"><span style="font-weight:700">TOTAL</span><strong style="font-family:var(--mono);color:var(--purple)">${mxn(totalGen)}</strong></div>` : ''}
        </div>`;
    }
  }

  // Filtrar MSI según el filtro de tarjeta — solo MSIs visibles
  const msiF = msiFiltro === 'todas' ? msisVis : msisVis.filter(m => m.tarjeta === msiFiltro);

  if(!msiF.length){
    list.innerHTML='<div class="empty"><div class="empty-icon">—</div>'+(msisVis.length===0?'Sin MSI registrados — agrega el primero':'Sin MSI para '+msiFiltro)+'</div>';
    if(id('tot-msi-section')) id('tot-msi-section').textContent='$0.00';
    return;
  }

  list.innerHTML = msiF.map(m=>{
    const i = S.msis.indexOf(m);
    const tar = S.tarjetas.find(t=>t.nombre===m.tarjeta);
    const excl = m.incluir==='NO';

    // v3.50.2: si la tarjeta NO existe O fue soft-deleted ANTES del periodo
    // navegado, simplemente omitir este MSI (sin la leyenda fea).
    if(!tar || !itemVisibleEnPeriodo(tar)){
      return '';
    }

    const calc = calcMsiEnPeriodo(m, tar);

    if(!calc){
      return `<div class="msi" style="opacity:.4">
        <div class="msi-name">${m.concepto} <span style="font-size:11px;color:var(--green)">Liquidado</span></div>
      </div>`;
    }

    const {plazoActual, nTotal, quincenaActual, pagoMensual, pagoQuincena, cicloActual} = calc;
    const label = S.modo==='QUINCENAL'?'Quincena':'Semana';
    const sublbl = `${label} ${quincenaActual} de ${nTotal} · Pago mensual ${plazoActual} de ${m.plazo}`;

    // Próximo pago = límite del ciclo actual del MSI
    let proxStr = '', finStr = '';
    if(cicloActual && cicloActual.limite){
      proxStr = fmtTandaFecha(cicloActual.limite);
      // Fecha final = límite + (plazo - plazoActual) meses, ajustando por día válido
      const restantes = (m.plazo||1) - plazoActual;
      const lim = new Date(cicloActual.limite);
      const fY = lim.getFullYear(), fM = lim.getMonth() + restantes;
      const maxD = new Date(fY, fM+1, 0).getDate();
      const fechaFinMsi = new Date(fY, fM, Math.min(lim.getDate(), maxD));
      fechaFinMsi.setHours(0,0,0,0);
      finStr = fmtTandaFecha(fechaFinMsi);
    }
    const footerFechasMsi = (proxStr || finStr) ? `<div style="font-size:11px;color:var(--text2);margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">
      ${proxStr ? `Próximo pago: <strong style="color:var(--text)">${proxStr}</strong><br>` : ''}
      ${finStr ? `Fin de pagos: <strong style="color:var(--text)">${finStr}</strong>` : ''}
    </div>` : '';

    return `<div class="msi ${excl?'x':''}">
      <div class="msi-hdr">
        <div>
          <div class="msi-name ${excl?'x':''}">${m.concepto}</div>
          <div class="msi-sub">${m.tarjeta}${m.fechaCompra?' · Compra: '+m.fechaCompra:''}</div>
          ${m.fechaAgregado&&m.fechaAgregado!==m.fechaCompra?`<div class="msi-sub" style="color:var(--amber)">Agregado: ${m.fechaAgregado}</div>`:''}
          <div class="msi-sub" style="color:var(--teal);font-weight:600;margin-top:2px">${sublbl}</div>
        </div>
        <div style="text-align:right">
          <div class="msi-a ${excl?'x':''}">${mxn(pagoMensual)}/mes</div>
          <div style="font-size:11px;color:var(--text2)">→ ${mxn(pagoQuincena)}/${S.modo==='QUINCENAL'?'quincena':'semana'}</div>
        </div>
      </div>
      <div class="prog"><div class="prog-f" style="width:${Math.round(plazoActual/m.plazo*100)}%;background:${excl?'var(--red)':'var(--purple)'}"></div></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;padding-top:6px;border-top:1px solid var(--border)">
        <span style="font-size:11px;color:var(--text2)">Costo total del producto:</span>
        <span style="font-size:13px;font-weight:700;color:var(--purple);font-family:var(--mono)">${mxn(m.monto)}</span>
      </div>
      <div class="msi-actions">
        <span class="badge ${excl?'r':'g'}" onclick="toggleMsiSec(${i})" style="cursor:pointer">${excl?'✕ no mío':'✓ mío'}</span>
        <span class="ch-del" onclick="confirmarDelMsi(${i})">×</span>
      </div>
      ${footerFechasMsi}
    </div>`;
  }).join('');

  const totalMsi = calcTotalMsi();
  if(id('tot-msi-section')) id('tot-msi-section').textContent = '-'+mxn(totalMsi);
};

async function toggleMsiSec(i){
  S.msis[i].incluir = S.msis[i].incluir==='SI'?'NO':'SI';
  // Persistir en BD
  if(S.msis[i].id){
    try { await supa.from('msis').update({incluir:S.msis[i].incluir}).eq('id',S.msis[i].id); }
    catch(e){ console.warn('toggleMsiSec update fail:', e); }
  }
  save();
  window.renderMsi(); window.renderTDC(); renderPrincipal();
}

async function confirmarDelMsi(i){
  if(confirm('¿Eliminar este MSI?')){
    if(confirm('¿Estás seguro? Esta acción no se puede deshacer.')){
      const item = S.msis[i];
      if(item && item.id) await supa.from('msis').delete().eq('id', item.id);
      S.msis.splice(i,1);
      localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
      window.renderMsi(); window.renderTDC(); renderPrincipal();
    }
  }
}


// ═══════════════════════════════════════════════════════════════
// ═══ TANDAS ════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════

// Helper: formato fecha largo "sábado, 30 de mayo de 2026"
function fmtTandaFecha(d){
  return d.toLocaleDateString('es-MX',{weekday:'long',day:'2-digit',month:'long',year:'numeric'});
}

// Helper: obtiene fecha del número N de la tanda (N base 1). SEMANAL.
function tandaFechaNum(tanda, n){
  const base = new Date(tanda.ini+'T12:00:00');
  base.setHours(0,0,0,0);
  const f = new Date(base);
  f.setDate(base.getDate() + (n-1)*7);
  return f;
}

// Toggle entre campos de deuda normal y campos de tanda
function setDeuTipo(){
  const t = id('deu-tipo').value;
  const boxNormal = id('deu-campos-normal');
  const boxTanda  = id('deu-campos-tanda');
  const title     = id('m-deu-title');
  const btn       = id('deu-btn-save');
  if(t==='tanda'){
    boxNormal.style.display='none';
    boxTanda.style.display='block';
    title.textContent='Nueva tanda';
    btn.textContent='Registrar tanda';
  } else {
    boxNormal.style.display='block';
    boxTanda.style.display='none';
    title.textContent='Nueva deuda';
    btn.textContent='Registrar deuda';
  }
}

// Preview informativo del formulario de tanda
function calcTandaInfo(){
  const pago = parseFloat(id('tan-pago').value)||0;
  const nums = parseInt(id('tan-nums').value)||0;
  const asig = parseInt(id('tan-asignado').value)||0;
  const ini  = id('tan-ini').value;
  const box  = id('tan-info');
  if(!pago||!nums||!ini){ box.style.display='none'; return; }
  const recibe = pago*(nums-1);
  let info = `Pagos efectivos: <strong>${nums-1}</strong> · Total que recibirás: <strong>${mxn(recibe)}</strong>`;
  if(asig>=1 && asig<=nums){
    const fPrem = tandaFechaNum({ini}, asig);
    info += ` · Premio: <strong>${fmtTandaFecha(fPrem)}</strong>`;
  }
  if(asig>nums){
    info = `<span style="color:var(--red)">El número asignado no puede ser mayor a la cantidad de números.</span>`;
  }
  box.style.display='block';
  box.className='ibox';
  box.innerHTML=info;
}

// Guardar tanda
function guardarTanda(){
  const nombre = id('tan-nombre').value.trim();
  const freq   = id('tan-freq').value || 'SEMANAL';
  const pago   = parseFloat(id('tan-pago').value)||0;
  const nums   = parseInt(id('tan-nums').value)||0;
  const asig   = parseInt(id('tan-asignado').value)||0;
  const ini    = id('tan-ini').value;

  if(!nombre){ alert('Nombre de la tanda requerido'); return; }
  if(!pago){ alert('Monto de pago requerido'); return; }
  if(!nums||nums<2){ alert('Cantidad de números debe ser al menos 2'); return; }
  if(!asig||asig<1||asig>nums){ alert('Número asignado inválido'); return; }
  if(!ini){ alert('Fecha de inicio requerida'); return; }

  const fechaAgregado = todayStr();
  const tanda = {
    concepto: nombre,
    monto: pago*(nums-1),   // premio = aportes de los demás
    plazo: nums,            // cantidad de números
    pago,                    // aporte por número
    freq: 'SEMANAL',
    ini,                     // fecha del número 1
    adq: ini,
    fechaAgregado,
    tipo: 'tanda',
    numAsignado: asig
  };
  S.deudas.push(tanda);
  saveDeuDB(tanda).catch(console.warn);
  save();

  // Limpiar form tanda
  id('tan-nombre').value=''; id('tan-pago').value='';
  id('tan-nums').value=''; id('tan-asignado').value=''; id('tan-ini').value='';
  id('tan-info').style.display='none';
  id('deu-tipo').value='normal'; setDeuTipo();

  closeModal('m-deu');
  // Dar tiempo a que saveDeuDB asigne el id antes de sincronizar
  setTimeout(()=>{
    syncTandaExtras();
    window.renderDeu();
    window.renderExt();
    renderPrincipal();
  }, 500);
}

// Decide si la fecha de un número de tanda pertenece al periodo actual.
// QUINCENAL: cae dentro de [pIni, pFin]
// SEMANAL: regla de anticipación. El pago se aparta en el periodo cuyo
//   fin es estrictamente anterior a la fecha del número, pero dentro de 7 días.
//   → fechaNum está en (pFin, pFin + 7 días]
function perteneceAlPeriodoTanda(fechaNum, pIni, pFin){
  if(S.modo === 'QUINCENAL'){
    return fechaNum >= pIni && fechaNum <= pFin;
  } else {
    const rangoMax = new Date(pFin); rangoMax.setDate(rangoMax.getDate()+7);
    return fechaNum > pFin && fechaNum <= rangoMax;
  }
}

// LÓGICA PRINCIPAL: calcTandaEnPeriodo
// Retorna:
//   numerosEnPeriodo: [{num, fecha, esPremio}]
//   pagoPeriodo: monto a deducir (excluye el número premio)
//   fechaFin: fecha del último número
//   hayPremio: boolean
//   fechaPremio: fecha del número asignado
//   premioMonto: pago × (plazo-1)
//   pagoQuincena: alias de pagoPeriodo para compatibilidad con snapshots
function calcTandaEnPeriodo(d){
  const p = PERIODOS[S.periodoIdx];
  if(!p || !d.ini) return null;

  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);

  const fechaFin = tandaFechaNum(d, d.plazo);
  fechaFin.setHours(0,0,0,0);
  const fechaPremio = tandaFechaNum(d, d.numAsignado);
  fechaPremio.setHours(0,0,0,0);

  // Si la tanda ya terminó completamente antes de este periodo
  if(fechaFin < pIni && S.modo === 'QUINCENAL') return null;
  if(S.modo !== 'QUINCENAL'){
    const finAntic = new Date(fechaFin); finAntic.setDate(finAntic.getDate()-6);
    if(finAntic < pIni) return null;
  }

  const numerosEnPeriodo = [];
  for(let n=1; n<=d.plazo; n++){
    const fn = tandaFechaNum(d, n);
    fn.setHours(0,0,0,0);
    if(perteneceAlPeriodoTanda(fn, pIni, pFin)){
      numerosEnPeriodo.push({
        num: n,
        fecha: fn,
        esPremio: n === d.numAsignado
      });
    }
  }

  if(numerosEnPeriodo.length === 0) return null;

  const numsAPagar = numerosEnPeriodo.filter(x=>!x.esPremio).length;
  const pagoPeriodo = numsAPagar * d.pago;
  const hayPremio = numerosEnPeriodo.some(x=>x.esPremio);
  const premioMonto = d.pago * (d.plazo - 1);

  return {
    numerosEnPeriodo,
    pagoPeriodo,
    fechaFin,
    hayPremio,
    fechaPremio,
    premioMonto,
    pagoQuincena: pagoPeriodo
  };
}

// Render de la tarjeta de una tanda
function renderTandaCard(d, i){
  const calc = calcTandaEnPeriodo(d);
  const fechaFin = tandaFechaNum(d, d.plazo);
  const fechaFinStr = fmtTandaFecha(fechaFin);
  const freqLabel = d.freq === 'SEMANAL' ? 'Semanal' : d.freq;

  // REQ 1: si la tanda ya terminó estrictamente antes del periodo actual,
  // ocultarla (no mostrar tarjeta)
  const p = PERIODOS[S.periodoIdx];
  if(p){
    const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
    const ffin = new Date(fechaFin); ffin.setHours(0,0,0,0);
    if(ffin < pIni) return '';
  }

  // Tanda sin actividad en este periodo (pero aún futura o en curso sin números en este periodo)
  if(!calc){
    return `<div class="deu" style="opacity:.7">
      <div class="deu-hdr">
        <div class="deu-name" style="font-size:15px;font-weight:700;color:var(--text)">🎲 ${d.concepto}</div>
        <span class="badge a" style="font-size:11px">TANDA · ${freqLabel}</span>
      </div>
      <div style="font-size:13px;color:var(--text2);margin:8px 0">Sin números en este periodo</div>
      <div class="deu-pago-row" style="margin-top:6px">
        <span style="font-size:11px;color:var(--text2)">Número asignado: <strong style="color:var(--text)">${d.numAsignado}</strong> de ${d.plazo}</span>
        <span class="ch-del" onclick="borrarDeu(${i})">×</span>
      </div>
      <div style="font-size:11px;color:var(--text2);margin-top:6px">${freqLabel} · Fin de la tanda: ${fechaFinStr}</div>
    </div>`;
  }

  const { numerosEnPeriodo, pagoPeriodo, hayPremio, premioMonto } = calc;

  // Label de números: "1, 2" o "4, 5, ⭐6" si hay premio
  const numsLabel = numerosEnPeriodo.map(x =>
    x.esPremio
      ? `<span style="color:var(--amber);font-weight:800">⭐${x.num}</span>`
      : `<strong>${x.num}</strong>`
  ).join(', ');

  const esSoloPremio = numerosEnPeriodo.length === 1 && hayPremio;
  const ultimoNum = numerosEnPeriodo[numerosEnPeriodo.length-1].num;
  const pct = Math.round((ultimoNum / d.plazo) * 100);

  let premioMsg = '';
  if(hayPremio){
    if(esSoloPremio){
      premioMsg = `<div style="font-size:13px;color:var(--green);font-weight:700;margin:8px 0 4px">🎉 ¡FELICIDADES, hoy te toca!</div>
        <div style="font-size:12px;color:var(--text2);margin-bottom:6px">No realizas ningún pago. Recibes en extras: <strong style="color:var(--green)">+${mxn(premioMonto)}</strong></div>`;
    } else {
      premioMsg = `<div style="font-size:13px;color:var(--green);font-weight:700;margin:8px 0 4px">🎉 ¡Felicidades, tanda ${d.numAsignado}: hoy te toca premio!</div>
        <div style="font-size:12px;color:var(--text2);margin-bottom:6px">No pagas ese número, solo los anteriores. Recibes en extras: <strong style="color:var(--green)">+${mxn(premioMonto)}</strong></div>`;
    }
  }

  return `<div class="deu">
    <div class="deu-hdr">
      <div class="deu-name" style="font-size:15px;font-weight:700;color:var(--text)">🎲 ${d.concepto}</div>
      <span class="badge a" style="font-size:11px">TANDA · ${freqLabel}</span>
    </div>
    <div style="font-size:13px;color:var(--text);margin:6px 0 4px">
      Número de tanda: ${numsLabel} de <strong>${d.plazo}</strong> números disponibles
    </div>
    <div class="prog"><div class="prog-f" style="width:${pct}%;background:var(--teal)"></div></div>
    ${premioMsg}
    <div class="deu-pago-row" style="margin-top:10px">
      <span style="font-size:13px;color:var(--text2);font-weight:500">Pago de este periodo:</span>
      <span style="font-size:15px;font-weight:800;color:${pagoPeriodo>0?'var(--amber)':'var(--green)'};font-family:var(--mono)">${pagoPeriodo>0?'-':''}${mxn(pagoPeriodo)}</span>
      <span class="ch-del" onclick="borrarDeu(${i})">×</span>
    </div>
    <div style="font-size:11px;color:var(--text2);margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">
      ${freqLabel} · Número asignado: <strong style="color:var(--text)">${d.numAsignado}</strong>
      <br>Fin de la tanda: <strong style="color:var(--text)">${fechaFinStr}</strong>
    </div>
  </div>`;
}

// Override final de renderDeu — mezcla deudas normales y tandas
(function(){
  window.renderDeu = function(){
    syncTandaExtras();

    const list = id('deu-list');
    if(!S.deudas.length){
      list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin deudas registradas</div>';
      id('tot-deu').textContent='$0.00'; return;
    }

    const htmls = S.deudas.map((d,i)=>{
      if(d.tipo === 'tanda'){
        return renderTandaCard(d, i);
      }

      const calc = calcDeuEnPeriodo(d);
      const totalPagar = d.pago*d.plazo, interes=Math.max(0,totalPagar-(d.monto||0));
      const tasa = d.monto&&d.plazo?((interes/d.monto)/(d.plazo/(d.freq==='MENSUAL'?12:d.freq==='QUINCENAL'?24:52))*100):0;

      // ── SEMANAL / QUINCENAL: tarjeta con formato nuevo ──
      if(d.freq === 'SEMANAL' || d.freq === 'QUINCENAL'){
        if(!calc || !calc._nuevo){
          // Liquidada o sin actividad → NO mostrar (REQ 1)
          return '';
        }
        const n = calc._nuevo;
        const plazoActual = n.plazoActual;
        const restantes = Math.max(0, d.plazo - plazoActual + 1);
        const pct = d.plazo>0 ? Math.round(plazoActual/d.plazo*100) : 0;

        // Sub-label
        let sublbl = '';
        if(n.modoRender === 'SEMANAL'){
          // Si hay varios plazos en el periodo (sueldo quincenal): "Plazos 1,2 de 12"
          if(n.plazosEnPeriodo && n.plazosEnPeriodo.length > 1){
            const nums = n.plazosEnPeriodo.map(x=>x.plazoNum).join(',');
            sublbl = `Plazos ${nums} de ${d.plazo}`;
          } else {
            sublbl = `Plazo ${plazoActual} de ${d.plazo}`;
          }
        } else if(n.modoRender === 'QUINCENAL_SUELDO_Q'){
          sublbl = `Plazo ${plazoActual} de ${d.plazo}`;
        } else { // QUINCENAL_SUELDO_S
          sublbl = `S ${n.semanaEnPlazo}/${n.semanasTotalesPlazo} · Plazo ${plazoActual} de ${d.plazo}`;
        }

        const ratesBox = interes>0
          ? `<div class="deu-rates" style="margin-top:8px">
              <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Tasa anual</div><div class="rate-v" style="font-size:13px;color:var(--text);font-weight:700">${tasa.toFixed(1)}%</div></div>
              <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Interés total</div><div class="rate-v r" style="font-size:13px;font-weight:700">${mxn(interes)}</div></div>
              <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Se debe aún</div><div class="rate-v r" style="font-size:13px;font-weight:700;color:var(--amber)">${mxn(n.saldoRestante)}</div></div>
            </div>`
          : `<div style="margin-top:8px;font-size:12px;color:var(--text2)">Se debe aún: <strong style="color:var(--amber);font-family:var(--mono)">${mxn(n.saldoRestante)}</strong></div>`;

        // Próxima fecha visible: solo si hay UN solo evento por periodo
        // SEMANAL+sueldoQUINCENAL → varios plazos → NO mostrar próxima
        // SEMANAL+sueldoSEMANAL → 1 plazo → SÍ
        // QUINCENAL+sueldoQUINCENAL → 1 plazo → SÍ
        // QUINCENAL+sueldoSEMANAL → 1 plazo → SÍ
        let proximaStr = '';
        if(n.modoRender !== 'SEMANAL' || S.modo === 'SEMANAL'){
          const fProx = n.modoRender === 'SEMANAL'
            ? (n.plazosEnPeriodo && n.plazosEnPeriodo[0] && n.plazosEnPeriodo[0].fecha)
            : n.fechaPlazoActual;
          if(fProx) proximaStr = fmtTandaFecha(fProx);
        }
        const fechaFinStr = n.fechaFinDeuda ? fmtTandaFecha(n.fechaFinDeuda) : '';
        const footerFechas = `<div style="font-size:11px;color:var(--text2);margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">
          ${proximaStr ? `Próximo pago: <strong style="color:var(--text)">${proximaStr}</strong><br>` : ''}
          ${fechaFinStr ? `Fin de pagos: <strong style="color:var(--text)">${fechaFinStr}</strong>` : ''}
        </div>`;

        return `<div class="deu">
          <div class="deu-hdr">
            <div class="deu-name" style="font-size:15px;font-weight:700;color:var(--text)">${d.concepto}</div>
            <span class="badge a" style="font-size:11px">${d.freq}</span>
          </div>
          <div class="deu-stats" style="margin:6px 0;gap:12px">
            <div class="deu-stat" style="font-size:13px;color:var(--text2)">Pago <span style="color:var(--text);font-weight:700">${plazoActual}</span> de <span style="color:var(--text);font-weight:700">${d.plazo}</span></div>
            <div class="deu-stat" style="font-size:13px;color:var(--text2)">Faltan <span style="color:var(--green);font-weight:700">${restantes}</span></div>
          </div>
          <div style="font-size:12px;color:var(--teal);font-weight:600;margin-bottom:6px">${sublbl}</div>
          <div class="prog"><div class="prog-f" style="width:${pct}%;background:var(--green)"></div></div>
          ${ratesBox}
          <div class="deu-pago-row" style="margin-top:10px">
            <span style="font-size:13px;color:var(--text2);font-weight:500">Pago ${d.freq.toLowerCase()}: ${mxn(d.pago)} → este periodo:</span>
            <span style="font-size:15px;font-weight:800;color:var(--amber);font-family:var(--mono)">-${mxn(n.pagoPeriodo)}</span>
            <span class="ch-del" onclick="borrarDeu(${i})">×</span>
          </div>
          ${footerFechas}
        </div>`;
      }

      // ── MENSUAL: tarjeta original intacta ──
      if(!calc){
        return `<div class="deu" style="opacity:.5">
          <div class="deu-hdr">
            <div class="deu-name" style="font-size:15px;font-weight:700;color:var(--text)">${d.concepto}</div>
            <span class="badge a" style="font-size:11px">${d.freq}${d.dia?' · día '+d.dia:''}</span>
          </div>
          <div class="prog"><div class="prog-f" style="width:100%;background:var(--green)"></div></div>
          <div class="deu-pago-row" style="margin-top:10px">
            <span style="font-size:13px;color:var(--green);font-weight:700">Liquidada</span>
            <span class="ch-del" onclick="borrarDeu(${i})">×</span>
          </div>
        </div>`;
      }

      const {plazoActual, nTotal, quincenaActual, pagoQuincena} = calc;
      const restantes = Math.max(0, d.plazo - plazoActual + 1);
      const pct = d.plazo>0 ? Math.round(plazoActual/d.plazo*100) : 0;
      const label = S.modo==='QUINCENAL'?'Quincena':'Semana';
      const sublbl = `${label} ${quincenaActual} de ${nTotal} · Pago ${plazoActual} de ${d.plazo}`;
      const pagosYaHechos = Math.max(0, plazoActual - 1);
      const saldoActual = Math.max(0, totalPagar - pagosYaHechos * d.pago);

      // MENSUAL: próxima fecha = limitePago, fin = fechaFinDeuda
      const proxStrM = calc.limitePago ? fmtTandaFecha(calc.limitePago) : '';
      const finStrM  = calc.fechaFinDeuda ? fmtTandaFecha(calc.fechaFinDeuda) : '';
      const footerFechasM = `<div style="font-size:11px;color:var(--text2);margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">
        ${proxStrM ? `Próximo pago: <strong style="color:var(--text)">${proxStrM}</strong><br>` : ''}
        ${finStrM ? `Fin de pagos: <strong style="color:var(--text)">${finStrM}</strong>` : ''}
      </div>`;

      return `<div class="deu">
        <div class="deu-hdr">
          <div class="deu-name" style="font-size:15px;font-weight:700;color:var(--text)">${d.concepto}</div>
          <span class="badge a" style="font-size:11px">${d.freq}</span>
        </div>
        <div class="deu-stats" style="margin:6px 0;gap:12px">
          <div class="deu-stat" style="font-size:13px;color:var(--text2)">Pago <span style="color:var(--text);font-weight:700">${plazoActual}</span> de <span style="color:var(--text);font-weight:700">${d.plazo}</span></div>
          <div class="deu-stat" style="font-size:13px;color:var(--text2)">Faltan <span style="color:var(--green);font-weight:700">${restantes}</span></div>
        </div>
        <div style="font-size:12px;color:var(--teal);font-weight:600;margin-bottom:6px">${sublbl}</div>
        <div class="prog"><div class="prog-f" style="width:${pct}%;background:var(--green)"></div></div>
        ${interes>0?`<div class="deu-rates" style="margin-top:8px">
          <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Tasa anual</div><div class="rate-v" style="font-size:13px;color:var(--text);font-weight:700">${tasa.toFixed(1)}%</div></div>
          <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Interés total</div><div class="rate-v r" style="font-size:13px;font-weight:700">${mxn(interes)}</div></div>
          <div class="rate-item"><div class="rate-l" style="font-size:12px;color:var(--text2)">Se debe aún</div><div class="rate-v r" style="font-size:13px;font-weight:700;color:var(--amber)">${mxn(saldoActual)}</div></div>
        </div>`:`<div style="margin-top:8px;font-size:12px;color:var(--text2)">Se debe aún: <strong style="color:var(--amber);font-family:var(--mono)">${mxn(saldoActual)}</strong></div>`}
        <div class="deu-pago-row" style="margin-top:10px">
          <span style="font-size:13px;color:var(--text2);font-weight:500">Pago ${d.freq.toLowerCase()}: ${mxn(d.pago)} → este periodo:</span>
          <span style="font-size:15px;font-weight:800;color:var(--amber);font-family:var(--mono)">-${mxn(pagoQuincena)}</span>
          <span class="ch-del" onclick="borrarDeu(${i})">×</span>
        </div>
        ${footerFechasM}
      </div>`;
    }).filter(x => x); // filtrar vacíos (deudas liquidadas ocultas)

    if(htmls.length === 0){
      list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin deudas registradas</div>';
    } else {
      list.innerHTML = htmls.join('');
    }
    id('tot-deu').textContent='-'+mxn(calcTotalDeu());
  };
})();

// Sincronización de extras automáticos (premios de tandas)
// Inserta un extra en el periodo donde cae el número asignado del usuario.
// Si la tanda ya no toca premio en este periodo, lo elimina.
function syncTandaExtras(){
  if(!S.extras) S.extras = [];

  // Tandas cuyo premio cae en este periodo
  const tandasConPremio = S.deudas
    .filter(d => d.tipo === 'tanda' && d.id)
    .map(d => {
      const calc = calcTandaEnPeriodo(d);
      if(!calc || !calc.hayPremio) return null;
      return { tandaId: d.id, monto: calc.premioMonto, concepto: d.concepto, fecha: calc.fechaPremio };
    })
    .filter(Boolean);

  // Eliminar extras autoTanda que ya no corresponden
  const extrasAEliminar = [];
  S.extras = S.extras.filter(e => {
    if(!e.autoTanda) return true;
    const aun = tandasConPremio.find(t => t.tandaId === e.tandaId);
    if(!aun){
      extrasAEliminar.push(e);
      return false;
    }
    return true;
  });
  extrasAEliminar.forEach(e => {
    if(e.id) supa.from('extras').delete().eq('id', e.id).catch(console.warn);
  });

  // Agregar los extras que falten
  tandasConPremio.forEach(t => {
    const ya = S.extras.find(e => e.autoTanda && e.tandaId === t.tandaId);
    if(ya) return;
    const fechaStr = t.fecha.toISOString().split('T')[0];
    const ext = {
      concepto: `🎲 Tanda: ${t.concepto}`,
      monto: t.monto,
      desc: 'Premio de tanda recibido',
      fecha: fechaStr,
      autoTanda: true,
      tandaId: t.tandaId
    };
    S.extras.push(ext);
    supa.from('extras').insert({
      user_id: UID,
      concepto: ext.concepto,
      monto: ext.monto,
      descripcion: ext.desc,
      fecha: ext.fecha,
      periodo_idx: S.periodoIdx,
      auto_tanda: true,
      tanda_id: t.tandaId
    }).select().single()
      .then(({data}) => { if(data) ext.id = data.id; })
      .catch(err => console.warn('insert extra tanda:', err));
  });
}

// Hooks en borrado de deudas: limpiar extras automáticos asociados
(function(){
  window.borrarDeu = async function(i){
    const item = S.deudas[i];
    if(!item) return;
    const esTanda = item.tipo === 'tanda';
    const msg = esTanda ? '¿Eliminar esta tanda? También se limpiará el premio automático en extras.' : '¿Eliminar esta deuda?';
    if(!confirm(msg)) return;

    if(esTanda && item.id){
      const extrasALimpiar = S.extras.filter(e => e.autoTanda && e.tandaId === item.id);
      for(const e of extrasALimpiar){
        if(e.id){
          try { await supa.from('extras').delete().eq('id', e.id); } catch(err){ console.warn(err); }
        }
      }
      S.extras = S.extras.filter(e => !(e.autoTanda && e.tandaId === item.id));
    }

    if(item.id) await supa.from('deudas').delete().eq('id', item.id);
    S.deudas.splice(i,1);
    save();
    window.renderDeu(); window.renderExt(); renderPrincipal();
  };

  window.delDeu = function(i){
    const item = S.deudas[i];
    if(!item) return;
    const esTanda = item.tipo === 'tanda';
    const msg = esTanda ? '¿Eliminar esta tanda? También se limpiará el premio automático en extras.' : '¿Eliminar esta deuda?';
    if(!confirm(msg)) return;

    if(esTanda && item.id){
      const extrasALimpiar = S.extras.filter(e => e.autoTanda && e.tandaId === item.id);
      extrasALimpiar.forEach(e => {
        if(e.id) supa.from('extras').delete().eq('id', e.id).catch(console.warn);
      });
      S.extras = S.extras.filter(e => !(e.autoTanda && e.tandaId === item.id));
    }

    if(item.id) delDeuDB(item.id).catch(console.warn);
    S.deudas.splice(i,1);
    save();
    window.renderDeu(); window.renderExt(); renderPrincipal();
  };
})();

// Override de renderExt: marcar extras autoTanda + filtrar por periodo
(function(){
  window.renderExt = function(){
    const list = id('ext-list');
    const extrasVis = extrasDelPeriodoActual();
    if(!extrasVis.length){
      list.innerHTML='<div class="empty"><div class="empty-icon">—</div>Sin ingresos extra este periodo</div>';
      id('tot-ext').textContent='$0.00'; return;
    }
    list.innerHTML = extrasVis.map(e=>{
      const i = S.extras.indexOf(e);
      const auto = !!e.autoTanda;
      const dotColor = auto ? 'background:var(--teal)' : '';
      const delBtn = auto
        ? `<span style="font-size:11px;color:var(--text2);padding:0 6px" title="Automático por tanda — no editable">🔒</span>`
        : `<span class="ch-del" onclick="borrarExt(${i})" title="Eliminar">×</span>`;
      return `
      <div class="ext-item">
        <div class="ext-dot" style="${dotColor}"></div>
        <div class="ext-info">
          <div class="ext-name">${e.concepto}</div>
          <div class="ext-desc">${e.fecha||''} · ${e.desc||''}${auto?' · auto':''}</div>
        </div>
        <div class="ext-right">
          <div class="ext-a">+${mxn(e.monto)}</div>
        </div>
        ${delBtn}
      </div>`;
    }).join('');
    id('tot-ext').textContent = '+'+mxn(calcTotalExtras());
  };
})();

// Hook en limpiarDeudas: también limpiar extras automáticos
(function(){
  window.limpiarDeudas = function(){
    if(!confirm('¿Eliminar todas las deudas y tandas? Los premios automáticos en extras también se limpiarán.')) return;
    const extrasAutos = S.extras.filter(e => e.autoTanda);
    extrasAutos.forEach(e => {
      if(e.id) supa.from('extras').delete().eq('id', e.id).catch(console.warn);
    });
    S.extras = S.extras.filter(e => !e.autoTanda);

    supa.from('deudas').delete().eq('user_id', UID).catch(console.warn);
    S.deudas = [];
    save();
    window.renderDeu(); window.renderExt(); renderPrincipal();
  };
})();

// Patch: recuperar flags autoTanda/tandaId desde DB una vez que UID exista
// Patch: cargar perfil desde DB para sincronizar entre dispositivos
// Patch: cargar perfil desde DB - ya no se usa, los datos vienen de tabla `config`
// vía loadFromSupabase. Función dejada como no-op por compatibilidad.
(async function cargarPerfilDesdeDB(){
  // No-op: ahora todo se lee de la tabla `config` en loadFromSupabase
  return;
})();

(async function patchExtrasLoad(){
  const waitUID = () => new Promise(r => {
    const t = setInterval(() => { if(typeof UID !== 'undefined' && UID){ clearInterval(t); r(); } }, 100);
    setTimeout(() => { clearInterval(t); r(); }, 15000);
  });
  await waitUID();
  if(typeof UID === 'undefined' || !UID) return;
  try {
    const {data} = await supa.from('extras').select('*').eq('user_id', UID);
    if(!data) return;
    S.extras.forEach(e => {
      const match = data.find(r => r.id === e.id);
      if(match){
        e.autoTanda = !!match.auto_tanda;
        e.tandaId = match.tanda_id || null;
      }
    });
    if(window.renderExt) window.renderExt();
    if(window.renderDeu) window.renderDeu();
  } catch(err){ console.warn('patch extras autoTanda:', err); }
})();


// ═══════════════════════════════════════════════════════
// INIT — maneja auth y carga datos
// ═══════════════════════════════════════════════════════


// ═══════════════════════════════════════════════════════════════
// ═══ ONBOARDING (PRIMERA VEZ) ═════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// Estado temporal durante el onboarding
const ONB = {
  sexo: null,       // 'M' | 'F' | 'X'
  theme: 'dark',
  modo: null,       // 'QUINCENAL' | 'SEMANAL'
  diaCobro: 'Miércoles',
  sueldo: 0,
  fijo: false,
  secciones: { extras:true, servicios:true, tdc:true, msi:true, deudas:true, otros:true, ahorro:true }
};

function onbNext(step){
  for(let s=0; s<=5; s++){
    const el = id('onb-step-'+s);
    if(el) el.style.display = (s===step) ? 'block' : 'none';
  }
  // Al entrar al paso 1 (bienvenida), actualizar saludo según sexo
  if(step === 1){
    onbActualizarSaludo();
  }
  // Llegando al paso 4, actualizar label del periodo
  if(step === 4){
    try {
      const p = PERIODOS[S.periodoIdx];
      if(p){
        const f1 = new Date(p.ini).toLocaleDateString('es-MX',{day:'2-digit',month:'short'});
        const f2 = new Date(p.fin).toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'});
        id('onb-periodo-lbl').textContent = `(${f1} – ${f2})`;
      }
    } catch(e){}
  }
}

function onbSexo(s){
  ONB.sexo = s;
  document.querySelectorAll('.onb-sexo').forEach(b=>{
    b.classList.toggle('sel', b.dataset.sexo === s);
  });
}

// Actualiza el saludo según sexo elegido + nombre del usuario
async function onbActualizarSaludo(){
  let nombre = '';
  try {
    // Tu app usa sistema de auth custom (CURRENT_USER en auth.js), no Supabase Auth
    if(typeof CURRENT_USER !== 'undefined' && CURRENT_USER){
      const n = CURRENT_USER.nombre || '';
      const a = CURRENT_USER.apellido || '';
      nombre = (n + ' ' + a).trim() || CURRENT_USER.username || '';
    }
    // Fallback a Supabase Auth si existiera (compat)
    if(!nombre && typeof supa !== 'undefined'){
      try {
        const {data} = await supa.auth.getUser();
        const u = data && data.user;
        if(u){
          nombre = u.user_metadata?.full_name || u.user_metadata?.name || (u.email||'').split('@')[0] || '';
        }
      } catch(e){}
    }
  } catch(e){}
  let saludo;
  if(ONB.sexo === 'M') saludo = 'Bienvenido';
  else if(ONB.sexo === 'F') saludo = 'Bienvenida';
  else saludo = 'Bienvenid@';
  const nombreTxt = nombre ? (' '+nombre) : '';
  const el = id('onb-hola');
  if(el) el.textContent = `¡${saludo}${nombreTxt}!`;
}

function onbTheme(t){
  ONB.theme = t;
  document.querySelectorAll('.onb-theme').forEach(b=>{
    b.classList.toggle('sel', b.dataset.theme === t);
  });
  // Aplicar en vivo para preview
  try {
    document.body.classList.remove('theme-dark','theme-light','theme-classic');
    document.body.classList.add('theme-'+t);
    if(typeof aplicarTema === 'function') aplicarTema(t);
  } catch(e){}
}

function onbModo(m){
  ONB.modo = m;
  document.querySelectorAll('.onb-modo').forEach(b=>{
    b.classList.toggle('sel', b.dataset.modo === m);
  });
  const extra = id('onb-modo-extra');
  const diaRow = id('onb-dia-row');
  if(extra) extra.style.display = 'block';
  if(diaRow) diaRow.style.display = (m === 'SEMANAL') ? 'block' : 'none';
}

async function onbFinish(){
  // Capturar datos del form
  ONB.sueldo = parseFloat(id('onb-sueldo').value) || 0;
  ONB.fijo = id('onb-fijo').checked;
  if(ONB.modo === 'SEMANAL'){
    ONB.diaCobro = id('onb-dia').value || 'Miércoles';
  }
  document.querySelectorAll('.onb-sec-chk').forEach(chk => {
    ONB.secciones[chk.dataset.sec] = chk.checked;
  });

  // Validación mínima
  if(!ONB.sexo){
    alert('Selecciona tu sexo al inicio.');
    onbNext(0); return;
  }
  if(!ONB.modo){
    alert('Selecciona tu modo de sueldo (quincenal o semanal) antes de continuar.');
    onbNext(3); return;
  }

  // Aplicar al estado global S
  try {
    S.sexo = ONB.sexo;
    S.tema = ONB.theme;
    S.modo = ONB.modo;
    if(ONB.modo === 'SEMANAL'){
      S.diaSem = normalizarDiaSem(ONB.diaCobro || 'Miércoles');
    }
    S.sueldo = ONB.sueldo;
    S.sueldoFijo = ONB.fijo;

    // Secciones visibles
    if(!S.secciones) S.secciones = {};
    Object.assign(S.secciones, ONB.secciones);

    // Marcar onboarding completado
    S.onboardingDone = true;

    // Regenerar PERIODOS según modo nuevo
    try {
      if(typeof calcPeriodosDesdeHoy === 'function'){
        PERIODOS = calcPeriodosDesdeHoy();
        S.periodoIdx = 0;
        // Guardar sueldo del periodo actual si NO es fijo
        if(!S.sueldoFijo){
          if(!S.sueldoPorPeriodo) S.sueldoPorPeriodo = {};
          const lblPeriodo = PERIODOS[0]?.lbl;
          if(lblPeriodo) S.sueldoPorPeriodo[lblPeriodo] = ONB.sueldo;
        }
      }
    } catch(e){ console.warn('regen periodos onb:', e); }

    // Persistir local + DB
    if(typeof save === 'function') save();
    localStorage.setItem('finanzas_'+UID, JSON.stringify(S));
    try {
      await saveConfigDB();
    } catch(e){ console.warn('saveConfigDB onb:', e); }

    // Aplicar tema y visibilidad
    if(typeof aplicarTema === 'function') aplicarTema(S.tema);
    if(typeof aplicarSecciones === 'function') aplicarSecciones();
  } catch(e){ console.warn('onbFinish:', e); }

  // Liberar el bloqueo antes de cerrar
  const onb = document.getElementById('m-onboard');
  if(onb) onb.removeAttribute('data-blocked');
  closeModal('m-onboard');
  // Refrescar todo
  try {
    if(typeof renderAll === 'function') renderAll();
    else if(typeof renderPrincipal === 'function') renderPrincipal();
  } catch(e){}
}

// Lanzar onboarding si es primera vez. Confía en S.onboardingDone que viene de
// loadFromSupabase → tabla `config`. La BD es la única fuente de verdad.
function mostrarOnboardingSiEsNecesario(){
  if(!S) return;
  if(S.onboardingDone === true) return;
  // Inicializar en paso 0 (sexo) y mostrar
  onbNext(0);
  openModal('m-onboard');
}

// Hook viejo basado en intervalo: deshabilitado.
// Ahora mostrarOnboardingSiEsNecesario se llama directamente desde
// cargarDatosUsuario en auth.js, garantizando que ya cargó la config de Supabase.

// Persistir flag al cerrar manualmente el onboarding (escape / fuera de modal)
// y al completarlo
(function(){
  const origCloseModal = window.closeModal;
  window.closeModal = function(idModal){
    if(idModal === 'm-onboard' && S && S.onboardingDone){
      localStorage.setItem('onboarding_done_'+UID, '1');
    }
    if(typeof origCloseModal === 'function') return origCloseModal(idModal);
    const el = id(idModal); if(el) el.classList.remove('show');
  };
})();


// ═══════════════════════════════════════════════════════════════
// ═══ NOTIFICACIONES (PRÓXIMOS PAGOS) ═══════════════════════════
// ═══════════════════════════════════════════════════════════════
//
// Reglas:
//  - Aparecen 5 días antes de la fecha límite del pago.
//  - Tanda premio: solo aparece el día del premio, desaparece el día siguiente.
//  - Pagos semanales (deuda/tanda) en sueldo QUINCENAL → agrupados.
//    Resto: una notificación por evento.
//  - NO se muestran:
//      · Servicios SEMANALES rutinarios
//      · TDC (la lógica TDC tiene su propio sistema de cortes)
//      · Pagos liquidados / fechas pasadas sin marcar (estos se ven como VENCIDO)
//  - Marcar como pagado → al fondo con flag ✓ → desaparece 3 días después.
//  - Desmarcar → reinicia el contador (vuelve a no pagado).
//  - Sincronizado con Supabase tabla `notificaciones_estado`.
//    Cada notificación tiene un "key" único: tipo|id|fechaISO
//
// Estado persistido por notificación:
//  { key, pagado: bool, fechaPago: ISO (cuando se marcó), oculto: bool }

let _notifEstado = {};   // map key -> {pagado, fechaPago, oculto}
let _notifCacheLista = [];  // última lista calculada

// Cargar estados desde Supabase
async function cargarNotifEstado(){
  if(typeof UID === 'undefined' || !UID) return;
  try {
    const {data} = await supa.from('notificaciones_estado').select('*').eq('user_id', UID);
    if(!data) return;
    _notifEstado = {};
    data.forEach(r => {
      _notifEstado[r.notif_key] = {
        pagado: !!r.pagado,
        fechaPago: r.fecha_pago || null,
        oculto: !!r.oculto
      };
    });
  } catch(e){ console.warn('cargar notif estado:', e); }
}

async function guardarNotifEstado(key, estado){
  _notifEstado[key] = estado;
  if(typeof UID === 'undefined' || !UID) return;
  try {
    await supa.from('notificaciones_estado').upsert({
      user_id: UID,
      notif_key: key,
      pagado: !!estado.pagado,
      fecha_pago: estado.fechaPago || null,
      oculto: !!estado.oculto
    }, { onConflict: 'user_id,notif_key' });
  } catch(e){ console.warn('guardar notif estado:', e); }
}

// Helpers de fecha
function _diasEntre(a, b){
  const ms = b.getTime() - a.getTime();
  return Math.round(ms / 86400000);
}
function _isoDate(d){
  return d.toISOString().split('T')[0];
}

// Genera todas las notificaciones potenciales (sin filtrar por ventana de 5 días)
function generarNotificacionesRaw(){
  const lista = [];
  const hoy = new Date(); hoy.setHours(0,0,0,0);

  // Helper para meter una notif
  function add(tipo, refId, fecha, titulo, sub, monto, extra){
    if(!fecha) return;
    const f = new Date(fecha); f.setHours(0,0,0,0);
    const key = `${tipo}|${refId}|${_isoDate(f)}`;
    lista.push({
      key, tipo, refId,
      fecha: f,
      titulo, sub: sub||'', monto: monto||0,
      ...(extra||{})
    });
  }

  // Helper: obtiene la fecha desde la cual una deuda/tanda empieza a generar notifs
  // Usa fechaAgregado si existe, si no usa ini. Pagos anteriores se ignoran (eran "históricos").
  function fechaCorteNotif(d){
    const baseStr = d.fechaAgregado || d.ini;
    if(!baseStr) return null;
    const f = new Date(baseStr+'T12:00:00');
    f.setHours(0,0,0,0);
    return f;
  }

  // ── DEUDAS ──
  S.deudas.forEach(d => {
    const fCorte = fechaCorteNotif(d);

    if(d.tipo === 'tanda'){
      // Tanda: una notif por número (excepto el premio, que es noti aparte)
      // Generar fechas de números próximos (los siguientes 60 días para no saturar)
      const fIni = new Date(d.ini+'T12:00:00'); fIni.setHours(0,0,0,0);
      for(let n=1; n<=d.plazo; n++){
        const f = new Date(fIni);
        f.setDate(fIni.getDate() + (n-1)*7);
        f.setHours(0,0,0,0);
        // Ignorar pagos anteriores a la fecha en que se agregó la deuda
        if(fCorte && f < fCorte) continue;
        // Solo nos interesan las cercanas (60 días en cada dirección por margen)
        const dDias = _diasEntre(hoy, f);
        if(dDias < -30 || dDias > 60) continue;
        if(n === d.numAsignado){
          // Es el premio
          add('tanda_premio', d.id, f,
            `🎲 Premio de tanda: ${d.concepto}`,
            `Hoy recibes el premio. NO pagas este número.`,
            d.pago * (d.plazo - 1),
            { esPremio:true, recibe:true });
        } else {
          add('tanda_pago', `${d.id}|${n}`, f,
            `🎲 Tanda: ${d.concepto}`,
            `Aporte número ${n} de ${d.plazo}`,
            d.pago,
            { plazoNum: n, deudaId: d.id });
        }
      }
      return;
    }

    // Deuda normal
    if(d.freq === 'SEMANAL' || d.freq === 'QUINCENAL'){
      // Generar fechas de pago próximas
      const fIni = new Date(d.ini+'T12:00:00'); fIni.setHours(0,0,0,0);
      let fechas = [];
      if(d.freq === 'SEMANAL'){
        for(let n=0; n<d.plazo; n++){
          const f = new Date(fIni);
          f.setDate(fIni.getDate() + n*7);
          fechas.push(f);
        }
      } else {
        let y = fIni.getFullYear(), m = fIni.getMonth();
        let half = fIni.getDate() <= 15 ? 1 : 2;
        let count = 0;
        for(let i=0; i<500 && count<d.plazo; i++){
          const finMes = new Date(y, m+1, 0).getDate();
          const f = half === 1 ? new Date(y, m, 15) : new Date(y, m, finMes);
          f.setHours(0,0,0,0);
          if(f >= fIni){ fechas.push(f); count++; }
          half++; if(half>2){ half=1; m++; if(m>11){m=0; y++;} }
        }
      }
      fechas.forEach((f, idx) => {
        // Ignorar pagos anteriores a fechaAgregado
        if(fCorte && f < fCorte) return;
        const dDias = _diasEntre(hoy, f);
        if(dDias < -30 || dDias > 60) return;
        const plazoNum = idx + 1;
        add('deuda_pago', `${d.id}|${plazoNum}`, f,
          `${d.concepto}`,
          `${d.freq} · Plazo ${plazoNum} de ${d.plazo}`,
          d.pago,
          { plazoNum, deudaId: d.id, freq: d.freq });
      });
    } else if(d.freq === 'MENSUAL'){
      // Generar fechas mensuales con fix día 31
      const fIni = new Date(d.ini+'T12:00:00'); fIni.setHours(0,0,0,0);
      const diaPago = fIni.getDate();
      for(let n=0; n<d.plazo; n++){
        const tY = fIni.getFullYear();
        const tM = fIni.getMonth() + n;
        const maxD = new Date(tY, tM+1, 0).getDate();
        const f = new Date(tY, tM, Math.min(diaPago, maxD));
        f.setHours(0,0,0,0);
        // Ignorar pagos anteriores a fechaAgregado
        if(fCorte && f < fCorte) continue;
        const dDias = _diasEntre(hoy, f);
        if(dDias < -30 || dDias > 60) continue;
        const plazoNum = n + 1;
        add('deuda_pago', `${d.id}|${plazoNum}`, f,
          `${d.concepto}`,
          `MENSUAL · Plazo ${plazoNum} de ${d.plazo}`,
          d.pago,
          { plazoNum, deudaId: d.id, freq: d.freq });
      }
    }
  });

  // ── SERVICIOS (excluyendo SEMANALES rutinarios) ──
  S.servicios.forEach(s => {
    if(s.freqSvc === 'SEMANAL') return; // omitir semanales
    const f = calcProxPagoSvcDate(s);
    if(!f) return;
    // calcProxPagoSvcDate ya respeta periodoAgregadoLbl internamente.
    const dDias = _diasEntre(hoy, f);
    if(dDias < -30 || dDias > 60) return;
    const freqStr = s.freqSvc === 'QUINCENAL' ? 'Quincenal' : freqLabel(s.cadacuanto||1);
    add('servicio', s.id, f,
      `${s.concepto}`,
      `${freqStr}`,
      s.monto,
      { svcId: s.id });
  });

  // ── MSI ──
  S.msis.forEach(m => {
    if(m.incluir === 'NO') return;
    const tar = S.tarjetas.find(t => t.nombre === m.tarjeta);
    if(!tar) return;
    const calc = calcMsiEnPeriodo(m, tar);
    if(!calc || !calc.cicloActual) return;
    const f = new Date(calc.cicloActual.limite);
    f.setHours(0,0,0,0);
    const dDias = _diasEntre(hoy, f);
    if(dDias < -30 || dDias > 60) return;
    add('msi', `${m.id}|${calc.plazoActual}`, f,
      `MSI: ${m.concepto}`,
      `${m.tarjeta} · Pago ${calc.plazoActual} de ${m.plazo}`,
      calc.pagoMensual,
      { msiId: m.id, plazoNum: calc.plazoActual });
  });

  return lista;
}

// Aplica reglas de visibilidad: ventana 5 días, agrupación, marcado pagado, etc.
function generarNotificacionesVisibles(){
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const raw = generarNotificacionesRaw();

  // Agrupar pagos semanales (deuda/tanda) cuando sueldo es QUINCENAL.
  // Regla: TODAS las semanales del mismo objeto (deuda/tanda) que caigan en
  // la misma quincena se agrupan, AUNQUE sea solo 1. La fecha de vencimiento
  // de la notificación es el FIN de la quincena (15 o último día del mes),
  // que es cuando se acumula y debe pagarse al cobrar.
  let lista = raw;
  if(S.modo === 'QUINCENAL'){
    const grupos = {};
    const noAgrupables = [];
    raw.forEach(n => {
      const esSemanal = (n.tipo === 'deuda_pago' && n.freq === 'SEMANAL')
                     || (n.tipo === 'tanda_pago');
      if(!esSemanal){ noAgrupables.push(n); return; }
      // Encontrar inicio Y fin de quincena que contiene n.fecha
      const f = n.fecha;
      const y = f.getFullYear(), m = f.getMonth();
      const finMes = new Date(y, m+1, 0).getDate();
      const quincIni = f.getDate() <= 15
        ? new Date(y, m, 1)
        : new Date(y, m, 16);
      const quincFin = f.getDate() <= 15
        ? new Date(y, m, 15)
        : new Date(y, m, finMes);
      quincIni.setHours(0,0,0,0);
      quincFin.setHours(0,0,0,0);
      const grupoKey = `${n.tipo === 'tanda_pago' ? 'tanda' : 'deuda'}|${n.deudaId}|${_isoDate(quincIni)}`;
      if(!grupos[grupoKey]){
        grupos[grupoKey] = {
          items: [], grupoKey,
          fechaCierre: quincFin,
          deudaId: n.deudaId, tipo: n.tipo
        };
      }
      grupos[grupoKey].items.push(n);
    });

    // Convertir TODOS los grupos en notificaciones agrupadas (incluso 1 solo item)
    Object.values(grupos).forEach(g => {
      g.items.sort((a,b) => a.fecha - b.fecha);
      const primero = g.items[0];
      const nums = g.items.map(it => it.plazoNum).join(', ');
      const monto = g.items.reduce((a,b) => a + b.monto, 0);
      const isTanda = g.tipo === 'tanda_pago';
      const labelTipo = isTanda ? (g.items.length>1 ? 'Números' : 'Número') : (g.items.length>1 ? 'Plazos' : 'Plazo');
      noAgrupables.push({
        key: `grupo|${g.grupoKey}`,
        tipo: isTanda ? 'tanda_grupo' : 'deuda_grupo',
        refId: g.deudaId,
        fecha: g.fechaCierre, // FIN de la quincena = fecha límite
        titulo: primero.titulo,
        sub: `${labelTipo} ${nums}`,
        monto,
        plazos: g.items.map(it => it.plazoNum),
        items: g.items
      });
    });
    lista = noAgrupables;
  }

  // Filtrar por ventana de visibilidad (5 días antes + reglas de pagado/vencido)
  const visibles = [];
  lista.forEach(n => {
    const dDias = _diasEntre(hoy, n.fecha);
    const estado = _notifEstado[n.key] || {};
    n.pagado = !!estado.pagado;
    n.fechaPago = estado.fechaPago || null;
    n.oculto = !!estado.oculto;

    if(n.oculto) return;

    // Tanda premio: solo aparece el día exacto, desaparece al día siguiente
    if(n.tipo === 'tanda_premio'){
      if(dDias === 0) visibles.push(n);
      return;
    }

    // Si está pagado → quitar 3 días después de la fecha de marcado
    if(n.pagado && n.fechaPago){
      const fp = new Date(n.fechaPago); fp.setHours(0,0,0,0);
      const desdePago = _diasEntre(fp, hoy);
      if(desdePago > 3) return; // desaparece
      visibles.push(n);
      return;
    }

    // No pagado: aparece 5 días antes; si pasa la fecha sin marcar → VENCIDO (sigue visible)
    if(dDias <= 5) visibles.push(n);
  });

  // Ordenar: no-pagados-no-vencidos primero (más cercanos), luego vencidos, luego pagados
  visibles.sort((a, b) => {
    const aPag = a.pagado ? 1 : 0;
    const bPag = b.pagado ? 1 : 0;
    if(aPag !== bPag) return aPag - bPag;
    return a.fecha - b.fecha;
  });

  _notifCacheLista = visibles;
  return visibles;
}

// Cuenta para el badge: cosas urgentes (≤3 días, no pagadas)
function contarNotifBadge(){
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  return _notifCacheLista.filter(n => {
    if(n.pagado) return false;
    const d = _diasEntre(hoy, n.fecha);
    return d <= 3;
  }).length;
}

// Texto de "cuándo es": HOY, MAÑANA, EN N DÍAS, VENCIDO, etc.
function notifEtiquetaTiempo(n){
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const d = _diasEntre(hoy, n.fecha);
  if(n.pagado) return '✓ PAGADO';
  if(n.tipo === 'tanda_premio' && d === 0) return '⭐ ¡HOY TE TOCA!';
  if(d < 0) return `VENCIDO HACE ${-d} DÍA${-d===1?'':'S'}`;
  if(d === 0) return 'HOY';
  if(d === 1) return 'MAÑANA';
  return `EN ${d} DÍAS`;
}

function notifClaseColor(n){
  if(n.pagado) return 'pagado';
  if(n.tipo === 'tanda_premio') return 'premio';
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const d = _diasEntre(hoy, n.fecha);
  if(d < 0 || d <= 1) return 'urgente';
  if(d <= 3) return 'pronto';
  return '';
}

// Render del modal
function renderNotificaciones(){
  const visibles = generarNotificacionesVisibles();
  const list = id('notif-list');
  if(!list) return;

  if(!visibles.length){
    list.innerHTML = `<div class="notif-empty">No tienes pagos próximos.<br><span style="font-size:11px;color:var(--text3)">Las notificaciones aparecen 5 días antes de la fecha límite.</span></div>`;
    return;
  }

  list.innerHTML = visibles.map(n => {
    const claseColor = notifClaseColor(n);
    const eti = notifEtiquetaTiempo(n);
    const fechaTxt = n.fecha.toLocaleDateString('es-MX', {weekday:'long', day:'2-digit', month:'long'});
    const recibe = n.recibe ? '+' : '';
    const montoColor = n.recibe ? 'var(--green)' : 'var(--text)';

    let acciones;
    if(n.pagado){
      acciones = `<button class="notif-btn gray" onclick="desmarcarNotif('${n.key.replace(/'/g,"\\'")}')">Desmarcar (revertir)</button>`;
    } else {
      acciones = `<button class="notif-btn green" onclick="marcarNotifPagado('${n.key.replace(/'/g,"\\'")}')">✓ Marcar como pagado</button>`;
    }

    return `<div class="notif-card ${claseColor}">
      <div class="notif-hdr">
        <div class="notif-fecha ${claseColor}">${eti} · ${fechaTxt}</div>
        <div class="notif-monto" style="color:${montoColor}">${recibe}${mxn(n.monto)}</div>
      </div>
      <div class="notif-titulo">${n.titulo}</div>
      ${n.sub ? `<div class="notif-sub">${n.sub}</div>` : ''}
      <div class="notif-actions">${acciones}</div>
    </div>`;
  }).join('');
}

// Actualiza el badge de la campana
function actualizarBadgeNotif(){
  generarNotificacionesVisibles(); // refresca cache
  const n = contarNotifBadge();
  ['notif-badge', 'notif-badge-sb'].forEach(bid => {
    const badge = id(bid);
    if(!badge) return;
    if(n > 0){
      badge.textContent = n;
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  });
}

// Acciones
async function marcarNotifPagado(key){
  await guardarNotifEstado(key, {
    pagado: true,
    fechaPago: _isoDate(new Date()),
    oculto: false
  });
  renderNotificaciones();
  actualizarBadgeNotif();
}

async function desmarcarNotif(key){
  await guardarNotifEstado(key, {
    pagado: false,
    fechaPago: null,
    oculto: false
  });
  renderNotificaciones();
  actualizarBadgeNotif();
}

function abrirNotificaciones(){
  renderNotificaciones();
  openModal('m-notif');
}

// Inicialización: cargar estado y refrescar badge
(async function initNotifs(){
  const waitUID = () => new Promise(r => {
    const t = setInterval(() => { if(typeof UID !== 'undefined' && UID){ clearInterval(t); r(); } }, 100);
    setTimeout(() => { clearInterval(t); r(); }, 15000);
  });
  await waitUID();
  await cargarNotifEstado();
  actualizarBadgeNotif();
  // Refrescar cada 60 segundos por si pasa el día
  setInterval(actualizarBadgeNotif, 60000);
})();


// ═══════════════════════════════════════════════════════════════
// ═══ DIVISAS (Dólares) ═══════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
//
// Movimientos:
//  - 'ingreso': agrega USD al acumulado (propinas, regalos, etc.)
//  - 'cambio':  resta USD del acumulado y registra MXN recibidos.
//               El monto MXN se agrega también como Extra del periodo actual.
//
// Tipo de cambio en tiempo real: APIs públicas con CORS habilitado.
// Primaria: open.er-api.com (gratis, sin key, CORS OK)
// Fallback: exchangerate.host (gratis, CORS OK)

let DIVISAS_MOVS = [];     // movimientos cargados desde Supabase
let TC_USD_MXN  = null;    // tipo de cambio actual
let TC_LAST_FETCH = 0;     // timestamp del último fetch (cache 30 min)
let TC_FUENTE = '';        // qué fuente se usó

async function divisasFetchTC(){
  // Cache: 30 minutos
  const ahora = Date.now();
  if(TC_USD_MXN && ahora - TC_LAST_FETCH < 30*60*1000) return TC_USD_MXN;

  // Intento 1: open.er-api.com (CORS OK, sin key)
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD');
    if(r.ok){
      const j = await r.json();
      if(j && j.rates && j.rates.MXN){
        TC_USD_MXN = j.rates.MXN;
        TC_LAST_FETCH = ahora;
        TC_FUENTE = 'open.er-api.com';
        return TC_USD_MXN;
      }
    }
  } catch(e){ console.warn('TC fetch (open.er-api):', e); }

  // Intento 2: exchangerate.host (CORS OK)
  try {
    const r = await fetch('https://api.exchangerate.host/latest?base=USD&symbols=MXN');
    if(r.ok){
      const j = await r.json();
      if(j && j.rates && j.rates.MXN){
        TC_USD_MXN = j.rates.MXN;
        TC_LAST_FETCH = ahora;
        TC_FUENTE = 'exchangerate.host';
        return TC_USD_MXN;
      }
    }
  } catch(e){ console.warn('TC fetch (exchangerate.host):', e); }

  return TC_USD_MXN;
}

async function cargarDivisasMovs(){
  if(typeof UID === 'undefined' || !UID) return;
  try {
    const {data} = await supa.from('divisas_movs').select('*').eq('user_id', UID).order('fecha', {ascending:false}).order('created_at', {ascending:false});
    DIVISAS_MOVS = data || [];
  } catch(e){ console.warn('cargar divisas:', e); }
}

function divisasAcumuladoUSD(){
  return DIVISAS_MOVS.reduce((a, m) => a + parseFloat(m.monto_usd||0), 0);
}

function divisasFmtUSD(v){
  return 'USD $' + (parseFloat(v)||0).toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
}

function divisasFmtMXN(v){
  return 'MXN $' + (parseFloat(v)||0).toLocaleString('es-MX', {minimumFractionDigits:2, maximumFractionDigits:2});
}

async function renderDivisas(){
  // Asegurar TC y movimientos cargados
  await divisasFetchTC();
  await cargarDivisasMovs();

  const acum = divisasAcumuladoUSD();
  const tc = TC_USD_MXN || 0;
  const acumMxn = acum * tc;

  // Tarjeta principal en sección Divisas
  const elU = document.getElementById('div-acum-usd');
  const elM = document.getElementById('div-acum-mxn');
  const elT = document.getElementById('div-tc-info');
  if(elU) elU.textContent = divisasFmtUSD(acum);
  if(elM) elM.textContent = '≈ ' + divisasFmtMXN(acumMxn);
  if(elT) elT.textContent = tc ? `Tipo de cambio: $${tc.toFixed(4)} MXN/USD (${TC_FUENTE||'API'})` : 'Tipo de cambio: no disponible';

  // Tarjeta chiquita en dashboard
  const dCard = document.getElementById('dash-usd-card');
  const dM = document.getElementById('dash-usd-monto');
  const dX = document.getElementById('dash-usd-mxn');
  if(dCard){
    const visible = S.secciones && S.secciones.divisas && acum > 0;
    dCard.style.display = visible ? '' : 'none';
    if(visible){
      if(dM) dM.textContent = divisasFmtUSD(acum);
      if(dX) dX.textContent = '≈ ' + divisasFmtMXN(acumMxn);
    }
  }

  // Historial
  const list = document.getElementById('div-hist-list');
  if(!list) return;
  if(!DIVISAS_MOVS.length){
    list.innerHTML = '<div class="empty"><div class="empty-icon">—</div>Sin movimientos aún</div>';
    return;
  }
  list.innerHTML = DIVISAS_MOVS.map(m => {
    const f = new Date(m.fecha+'T12:00:00');
    const fechaStr = f.toLocaleDateString('es-MX', {weekday:'short', day:'2-digit', month:'short', year:'numeric'});
    const usd = parseFloat(m.monto_usd||0);
    if(m.tipo === 'ingreso'){
      return `<div style="border-left:3px solid var(--green);background:var(--card);padding:10px 12px;border-radius:0 8px 8px 0;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;gap:10px">
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;color:var(--green);font-weight:700">🟢 Ingreso · ${fechaStr}</div>
          <div style="font-size:13px;color:var(--text);margin-top:2px">${m.concepto || 'Ingreso de dólares'}</div>
          ${m.periodo_lbl ? `<div style="font-size:11px;color:var(--text2);margin-top:2px">Periodo: ${m.periodo_lbl}</div>` : ''}
        </div>
        <div style="text-align:right">
          <div style="font-size:14px;font-weight:800;color:var(--green);font-family:var(--mono)">+${divisasFmtUSD(usd)}</div>
          <span class="ch-del" style="font-size:14px;cursor:pointer" onclick="borrarDivisaMov(${m.id})">×</span>
        </div>
      </div>`;
    }
    // Cambio
    const mxn = parseFloat(m.monto_mxn||0);
    const tcAp = parseFloat(m.tc_aplicado||0);
    const tcMer = parseFloat(m.tc_mercado||0);
    const dif = tcMer && tcAp ? (mxn - (Math.abs(usd) * tcMer)) : null;
    return `<div style="border-left:3px solid var(--blue);background:var(--card);padding:10px 12px;border-radius:0 8px 8px 0;margin-bottom:6px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;color:var(--blue);font-weight:700">💱 Cambio a MXN · ${fechaStr}</div>
          <div style="font-size:11px;color:var(--text2);margin-top:3px">Cambiaste: <strong style="color:var(--text)">${divisasFmtUSD(Math.abs(usd))}</strong></div>
          <div style="font-size:11px;color:var(--text2)">Recibiste: <strong style="color:var(--green)">${divisasFmtMXN(mxn)}</strong></div>
          <div style="font-size:11px;color:var(--text2)">Tipo aplicado: <strong>$${tcAp.toFixed(4)}</strong> MXN/USD ${tcMer?` · Mercado ese día: <strong>$${tcMer.toFixed(4)}</strong>`:''}</div>
          ${dif !== null ? `<div style="font-size:11px;color:${dif>=0?'var(--green)':'var(--red)'};margin-top:2px">Diferencia: <strong>${dif>=0?'+':''}${divisasFmtMXN(dif).replace('MXN $','$')} MXN</strong></div>` : ''}
          ${m.periodo_lbl ? `<div style="font-size:11px;color:var(--text2);margin-top:3px">Agregado a extras del periodo: ${m.periodo_lbl}</div>` : ''}
        </div>
        <div style="text-align:right">
          <div style="font-size:13px;color:var(--red);font-family:var(--mono);font-weight:700">${divisasFmtUSD(usd)}</div>
          <span class="ch-del" style="font-size:14px;cursor:pointer" onclick="borrarDivisaMov(${m.id})">×</span>
        </div>
      </div>
    </div>`;
  }).join('');
}

function abrirAgregarDivisa(){
  document.getElementById('div-add-concepto').value = '';
  document.getElementById('div-add-monto').value = '';
  document.getElementById('div-add-fecha').value = todayStr();
  openModal('m-divisa-add');
}

async function guardarDivisaIngreso(){
  const c = document.getElementById('div-add-concepto').value.trim();
  const m = parseFloat(document.getElementById('div-add-monto').value)||0;
  const f = document.getElementById('div-add-fecha').value;
  if(!c){ alert('Concepto requerido'); return; }
  if(!m || m<=0){ alert('Monto debe ser mayor a 0'); return; }
  if(!f){ alert('Fecha requerida'); return; }
  // Validar que la fecha no sea futura
  const hoyStr = todayStr();
  if(f > hoyStr){ alert('La fecha no puede ser futura'); return; }

  const periodoLbl = (PERIODOS[S.periodoIdx] && PERIODOS[S.periodoIdx].lbl) || '';
  try {
    await supa.from('divisas_movs').insert({
      user_id: UID, tipo: 'ingreso', concepto: c, monto_usd: m,
      fecha: f, periodo_lbl: periodoLbl
    });
    closeModal('m-divisa-add');
    await renderDivisas();
    renderPrincipal();
  } catch(e){ console.warn('guardar divisa:', e); alert('Error al guardar'); }
}

async function abrirCambioDivisa(){
  await divisasFetchTC();
  const acum = divisasAcumuladoUSD();
  if(acum <= 0){ alert('No tienes dólares acumulados para cambiar'); return; }
  document.getElementById('cb-acum').textContent = divisasFmtUSD(acum);
  document.getElementById('cb-usd').value = '';
  document.getElementById('cb-mxn').value = '';
  document.getElementById('cb-fecha').value = todayStr();
  document.getElementById('cb-preview').style.display = 'none';
  openModal('m-divisa-cambio');
}

function actualizarPreviewCambio(){
  const usd = parseFloat(document.getElementById('cb-usd').value)||0;
  const tc = TC_USD_MXN || 0;
  const preview = document.getElementById('cb-preview');
  if(usd > 0 && tc > 0){
    preview.style.display = '';
    document.getElementById('cb-tc-mercado').textContent = `$${tc.toFixed(4)} MXN/USD`;
    document.getElementById('cb-aprox').textContent = divisasFmtMXN(usd * tc);
  } else {
    preview.style.display = 'none';
  }
}

async function guardarDivisaCambio(){
  const usd = parseFloat(document.getElementById('cb-usd').value)||0;
  const mxn = parseFloat(document.getElementById('cb-mxn').value)||0;
  const f   = document.getElementById('cb-fecha').value;
  const acum = divisasAcumuladoUSD();
  if(!usd || usd<=0){ alert('Indica cuántos USD vas a cambiar'); return; }
  if(usd > acum){ alert(`Solo tienes ${divisasFmtUSD(acum)} acumulados`); return; }
  if(!mxn || mxn<=0){ alert('Indica cuántos MXN te dieron realmente'); return; }
  if(!f){ alert('Fecha requerida'); return; }
  const hoyStr = todayStr();
  if(f > hoyStr){ alert('La fecha no puede ser futura'); return; }

  const tcAplicado = mxn / usd;
  const tcMercado  = TC_USD_MXN || null;
  const periodoLbl = (PERIODOS[S.periodoIdx] && PERIODOS[S.periodoIdx].lbl) || '';
  const extraConcepto = `Cambio de dólares (${divisasFmtUSD(usd)} a $${tcAplicado.toFixed(2)} MXN/USD)`;

  // 1) PRIMERO: guardar el Extra para obtener su ID
  let extraId = null;
  try {
    const {data:extraData, error:extraErr} = await supa.from('extras').insert({
      user_id: UID, concepto: extraConcepto, monto: mxn,
      descripcion: '', fecha: f,
      periodo_idx: S.periodoIdx
    }).select().single();
    if(extraErr) throw extraErr;
    if(extraData) extraId = extraData.id;
    // Reflejar en S.extras (memoria)
    if(!S.extras) S.extras = [];
    S.extras.push({
      id: extraId,
      concepto: extraConcepto,
      monto: mxn,
      desc: '',
      fecha: f
    });
  } catch(e){
    console.error('Error al crear extra:', e);
    alert('Error al guardar el extra. El cambio NO se registró.');
    return;
  }

  // 2) DESPUÉS: registrar el cambio en divisas_movs con el extra_id vinculado
  try {
    // Convertir extraId a string por si la columna es TEXT
    const extraIdStr = extraId != null ? String(extraId) : null;
    const {error:movErr} = await supa.from('divisas_movs').insert({
      user_id: UID, tipo: 'cambio',
      concepto: `Cambio USD→MXN`,
      monto_usd: -Math.abs(usd),
      monto_mxn: mxn,
      tc_aplicado: tcAplicado,
      tc_mercado: tcMercado,
      fecha: f,
      periodo_lbl: periodoLbl,
      extra_id: extraIdStr,
      periodo_idx: S.periodoIdx
    });
    if(movErr) throw movErr;
  } catch(e){
    console.error('Error al guardar movimiento de divisas:', e);
    // ROLLBACK: borrar el extra que ya se había creado, para que no quede huérfano
    try {
      if(extraId != null){
        await supa.from('extras').delete().eq('id', extraId);
        if(S.extras) S.extras = S.extras.filter(x => x.id !== extraId);
      }
    } catch(rb){ console.warn('rollback extra falló:', rb); }
    alert('Error al guardar el cambio. Se canceló todo (incluyendo el extra) para no descuadrar tus cuentas.\n\nDetalles en la consola (F12).');
    return;
  }

  closeModal('m-divisa-cambio');
  await renderDivisas();
  if(typeof window.renderExt === 'function') window.renderExt();
  renderPrincipal();
  alert(`✅ Cambio registrado:\n${divisasFmtUSD(usd)} → ${divisasFmtMXN(mxn)}\nAgregado a tus Extras del periodo ${periodoLbl}`);
}

async function borrarDivisaMov(id){
  // Buscar el movimiento en cache para saber si es 'cambio' y tiene extra vinculado
  const mov = DIVISAS_MOVS.find(m => m.id === id);

  // ¿Está vinculado a un gasto en "Otros"? (caso "Pagué con dólares")
  const otroVinculado = S.otrosGastos ? S.otrosGastos.find(g => g.divisaMovId === id) : null;

  if(otroVinculado){
    const r = confirm(
      `Este movimiento está vinculado al gasto "${otroVinculado.concepto}" en Otros.\n\n` +
      `Al borrarlo:\n` +
      `• Los USD $${(otroVinculado.usdPago||0).toFixed(2)} volverán a tu acumulado\n` +
      `• El gasto en Otros también se eliminará\n` +
      (otroVinculado.extraCambioId ? `• El extra del cambio (MXN $${(otroVinculado.mxnCambio||0).toFixed(2)}) también se eliminará\n` : '') +
      `\n¿Continuar?`
    );
    if(!r) return;
    try {
      // Borrar mov divisa
      await supa.from('divisas_movs').delete().eq('id', id);
      // Borrar extra del cambio si existe
      if(otroVinculado.extraCambioId){
        await supa.from('extras').delete().eq('id', otroVinculado.extraCambioId);
        if(S.extras) S.extras = S.extras.filter(x => x.id !== otroVinculado.extraCambioId);
      }
      // Borrar el gasto de Otros
      const idx = S.otrosGastos.indexOf(otroVinculado);
      if(idx >= 0) S.otrosGastos.splice(idx, 1);
      save();
      await renderDivisas();
      if(typeof window.renderOtros === 'function') window.renderOtros();
      if(typeof window.renderExt === 'function') window.renderExt();
      renderPrincipal();
    } catch(e){ console.warn('borrar mov+otro:', e); alert('Error al borrar'); }
    return;
  }

  if(!mov){
    if(!confirm('¿Eliminar este movimiento?')) return;
  } else if(mov.tipo === 'cambio' && mov.extra_id){
    // Es un cambio con extra vinculado: preguntar qué hacer con el extra
    const periodoTxt = mov.periodo_lbl ? ` del periodo ${mov.periodo_lbl}` : '';
    const monto = parseFloat(mov.monto_mxn||0).toLocaleString('es-MX',{minimumFractionDigits:2});
    const r = confirm(
      `Vas a borrar este cambio. Los ${divisasFmtUSD(Math.abs(mov.monto_usd))} volverán a tu acumulado.\n\n` +
      `⚠️ También se agregó un extra de MXN $${monto}${periodoTxt}.\n\n` +
      `¿Quieres ELIMINAR también ese extra?\n\n` +
      `Aceptar = borrar también el extra (recomendado)\n` +
      `Cancelar = solo borrar el movimiento (el extra queda)`
    );
    try {
      if(r){
        // Borrar también el extra vinculado
        await supa.from('extras').delete().eq('id', mov.extra_id);
        // Quitar de S.extras en memoria
        if(S.extras){
          S.extras = S.extras.filter(e => e.id !== mov.extra_id);
        }
      }
      await supa.from('divisas_movs').delete().eq('id', id);
      await renderDivisas();
      if(typeof window.renderExt === 'function') window.renderExt();
      renderPrincipal();
    } catch(e){ console.warn('borrar mov divisa:', e); alert('Error al borrar'); }
    return;
  } else if(mov.tipo === 'ingreso'){
    if(!confirm(`¿Eliminar este ingreso de ${divisasFmtUSD(mov.monto_usd)}?`)) return;
  } else {
    if(!confirm('¿Eliminar este movimiento?')) return;
  }

  // Caso simple: ingreso o movimiento sin vínculo
  try {
    await supa.from('divisas_movs').delete().eq('id', id);
    await renderDivisas();
    renderPrincipal();
  } catch(e){ console.warn('borrar mov divisa:', e); }
}

// Inicialización: cargar al inicio y refrescar TC cada 30 min
(async function initDivisas(){
  const waitUID = () => new Promise(r => {
    const t = setInterval(() => { if(typeof UID !== 'undefined' && UID){ clearInterval(t); r(); } }, 100);
    setTimeout(() => { clearInterval(t); r(); }, 15000);
  });
  await waitUID();
  await cargarDivisasMovs();
  await divisasFetchTC();
  // Render inicial si está visible
  if(typeof renderDivisas === 'function') renderDivisas().catch(console.warn);
  // Refrescar TC cada 30 min
  setInterval(() => { divisasFetchTC().then(() => renderDivisas().catch(()=>{})); }, 30*60*1000);
})();

// Re-render divisas al entrar a la sección
document.addEventListener('click', function(e){
  const btn = e.target.closest('[data-tab="divisas"], button[onclick*="\'divisas\'"]');
  if(btn){ setTimeout(() => renderDivisas().catch(()=>{}), 50); }
});

// ═══════════════════════════════════════════════════════════════
// Toggle ver/ocultar contraseña
// ═══════════════════════════════════════════════════════════════
window.togglePass = function(inputId, eyeId){
  const inp = document.getElementById(inputId);
  const eye = document.getElementById(eyeId);
  if(!inp) return;
  // SVGs minimalistas trazados (ojo abierto / ojo tachado)
  const ojoAbierto = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const ojoCerrado = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-6.5 0-10-7-10-7a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
  if(inp.type === 'password'){
    inp.type = 'text';
    if(eye) eye.innerHTML = ojoCerrado;
  } else {
    inp.type = 'password';
    if(eye) eye.innerHTML = ojoAbierto;
  }
};

// ═══════════════════════════════════════════════════════════════
// CUMPLEAÑOS
// ═══════════════════════════════════════════════════════════════
function esCumpleHoy(fechaNacISO){
  if(!fechaNacISO) return false;
  const hoy = new Date();
  const f = new Date(fechaNacISO + 'T12:00:00');
  return hoy.getMonth() === f.getMonth() && hoy.getDate() === f.getDate();
}

function calcularEdad(fechaNacISO){
  if(!fechaNacISO) return null;
  const hoy = new Date();
  const f = new Date(fechaNacISO + 'T12:00:00');
  let edad = hoy.getFullYear() - f.getFullYear();
  const m = hoy.getMonth() - f.getMonth();
  if(m < 0 || (m === 0 && hoy.getDate() < f.getDate())) edad--;
  return edad;
}

function diasParaCumple(fechaNacISO){
  if(!fechaNacISO) return null;
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const f = new Date(fechaNacISO + 'T12:00:00');
  // Cumpleaños este año
  let cumpleEsteAno = new Date(hoy.getFullYear(), f.getMonth(), f.getDate());
  cumpleEsteAno.setHours(0,0,0,0);
  if(cumpleEsteAno < hoy){
    // Ya pasó, calcular para el año siguiente
    cumpleEsteAno = new Date(hoy.getFullYear()+1, f.getMonth(), f.getDate());
  }
  return Math.round((cumpleEsteAno - hoy) / (1000*60*60*24));
}

function mostrarSaludoCumpleSiCorresponde(){
  if(typeof CURRENT_USER === 'undefined' || !CURRENT_USER) return;
  if(!CURRENT_USER.nacimiento) return;
  if(!esCumpleHoy(CURRENT_USER.nacimiento)) return;
  // Una vez al día
  const key = `bday_shown_${CURRENT_USER.id}_${todayStr()}`;
  if(localStorage.getItem(key)) return;
  localStorage.setItem(key, '1');

  const edad = calcularEdad(CURRENT_USER.nacimiento);
  const nombre = CURRENT_USER.nombre || CURRENT_USER.username || 'amig@';
  // Crear overlay especial
  const ov = document.createElement('div');
  ov.id = 'm-cumple';
  ov.className = 'overlay';
  ov.style.cssText = 'display:flex;align-items:center;justify-content:center;z-index:9999';
  ov.innerHTML = `
    <div class="modal" style="background:linear-gradient(135deg, #fef3c7, #fde68a, #fbbf24);color:#78350f;text-align:center;max-width:420px;padding:30px 24px;border-radius:18px">
      <div style="font-size:50px;line-height:1.2;margin-bottom:8px">🎂🎉🥳</div>
      <div style="font-size:22px;font-weight:800;margin-bottom:8px">¡Felices ${edad} años, ${nombre}!</div>
      <div style="font-size:14px;line-height:1.5;color:#92400e;margin-bottom:18px">
        Que este año esté lleno de logros, salud y buenas finanzas 💛<br>
        Hoy te toca brindar y disfrutar — ¡las cuentas las cuidamos juntos otro día!
      </div>
      <button onclick="document.getElementById('m-cumple').remove()" style="
        background:#78350f;color:#fef3c7;border:none;padding:12px 28px;border-radius:10px;
        font-size:14px;font-weight:700;cursor:pointer;font-family:inherit
      ">¡Gracias, sigamos! 🚀</button>
    </div>`;
  document.body.appendChild(ov);
}

// Disparar saludo después del login
setTimeout(() => {
  if(typeof CURRENT_USER !== 'undefined' && CURRENT_USER){
    mostrarSaludoCumpleSiCorresponde();
  }
}, 1500);


// ═══════════════════════════════════════════════════════════════════════
// ACTUALIZACIÓN: CANDADO HISTÓRICO + MSI FINALIZADOS + COMPRAS TDC / ESTADO DE CUENTA
// ═══════════════════════════════════════════════════════════════════════

// 1. Candado histórico: ningún item (MSI, Compra TDC, Deuda) aparece en periodos
// anteriores a la fecha en que fue agregado a la app.
function itemExistiaEnPeriodo(fechaAgregadoStr){
  if(!fechaAgregadoStr) return true;
  const p = PERIODOS[S.periodoIdx];
  if(!p) return true;
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);
  const fAgre = new Date(fechaAgregadoStr+'T12:00:00'); fAgre.setHours(0,0,0,0);
  return fAgre <= pFin;
}

// Parchear calcMsiEnPeriodo para respetar el candado histórico
const _baseCalcMsiEnPeriodo = calcMsiEnPeriodo;
calcMsiEnPeriodo = function(m, tar, ignorarCandadoPasado=false){
  if(!ignorarCandadoPasado && !itemExistiaEnPeriodo(m.fechaAgregado || m.fechaCompra)){
    return null;
  }
  return _baseCalcMsiEnPeriodo(m, tar);
};

// Parchear calcDeuEnPeriodo y calcTandaEnPeriodo para no aparecer en periodos anteriores a su registro
const _baseCalcDeuEnPeriodo = calcDeuEnPeriodo;
calcDeuEnPeriodo = function(d){
  if(!itemExistiaEnPeriodo(d.fechaAgregado || d.ini)) return null;
  return _baseCalcDeuEnPeriodo(d);
};

const _baseCalcTandaEnPeriodo = calcTandaEnPeriodo;
calcTandaEnPeriodo = function(d){
  if(!itemExistiaEnPeriodo(d.fechaAgregado || d.ini)) return null;
  return _baseCalcTandaEnPeriodo(d);
};

// 2. Overrides de fechas de corte / límite por periodo de tarjeta (guardados en S.sueldoPorPeriodo para persistir en Supabase sin alterar esquema SQL)
function getTdcOverrides(){
  if(!S.sueldoPorPeriodo) S.sueldoPorPeriodo = {};
  return S.sueldoPorPeriodo.__tdcOverrides || {};
}
function setTdcOverride(key, data){
  if(!S.sueldoPorPeriodo) S.sueldoPorPeriodo = {};
  if(!S.sueldoPorPeriodo.__tdcOverrides) S.sueldoPorPeriodo.__tdcOverrides = {};
  if(data === null) delete S.sueldoPorPeriodo.__tdcOverrides[key];
  else S.sueldoPorPeriodo.__tdcOverrides[key] = data;
  save();
}

function obtenerCicloDeFecha(tar, fechaStr){
  const base = cicloActualTarjeta(tar, fechaStr ? new Date(fechaStr+'T12:00:00') : new Date());
  const key = `${tar.nombre}|${_isoStr(base.corteIni)}`;
  const ov = getTdcOverrides()[key];
  if(ov){
    const cIni = ov.corteIni ? new Date(ov.corteIni+'T12:00:00') : base.corteIni;
    const cFin = ov.corteFin ? new Date(ov.corteFin+'T12:00:00') : base.corteFin;
    const lim  = ov.limite   ? new Date(ov.limite+'T12:00:00')   : base.limite;
    cIni.setHours(0,0,0,0); cFin.setHours(0,0,0,0); lim.setHours(0,0,0,0);
    return {
      corteIni: cIni, corteFin: cFin, limite: lim,
      limiteStr: _isoStr(lim),
      cicloLabel: `${cIni.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})} → ${cFin.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})}`,
      key, editado: true
    };
  }
  return { ...base, key, editado: false };
}

// 3. Cálculo de cada Compra TDC en el periodo navegado (desde fechaAgregado/compra hasta fecha límite de la tarjeta)
function calcCompraTdcEnPeriodo(m, tar){
  const p = PERIODOS[S.periodoIdx];
  if(!p || !tar) return null;
  const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
  const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);

  const fCompStr = m.fecha || todayStr();
  const fAgreStr = m.fechaAgregado || fCompStr;
  if(!itemExistiaEnPeriodo(fAgreStr)) return null;

  const ciclo = obtenerCicloDeFecha(tar, fCompStr);
  const desdeStr = fAgreStr > fCompStr ? fAgreStr : fCompStr;
  const desde = new Date(desdeStr+'T12:00:00'); desde.setHours(0,0,0,0);

  if(ciclo.limite < pIni) return null;

  const nTotal = Math.max(1, contarDiasCobro(ciclo.limiteStr, _isoStr(desde)));
  const pIniMenos1 = new Date(pIni); pIniMenos1.setDate(pIniMenos1.getDate()-1);
  const cobrosAntes = contarDiasCobro(_isoStr(pIniMenos1), _isoStr(desde));
  if(cobrosAntes >= nTotal) return null;

  const effectiveEnd = pFin < ciclo.limite ? _isoStr(pFin) : ciclo.limiteStr;
  const cobrosHastaFin = contarDiasCobro(effectiveEnd, _isoStr(desde));
  if(cobrosHastaFin <= 0) return null;

  const quincenaActual = Math.min(nTotal, Math.max(1, cobrosHastaFin));
  const pagoPeriodo = (m.monto || 0) / nTotal;

  return { nTotal, quincenaActual, pagoPeriodo, ciclo };
}

calcTotalMov = function(){
  return S.movimientos.filter(m => m.incluir === 'SI' && itemVisibleEnPeriodo(m)).reduce((acc, m) => {
    const tar = S.tarjetas.find(t => t.nombre === m.tarjeta);
    if(!tar || !itemVisibleEnPeriodo(tar)) return acc;
    const c = calcCompraTdcEnPeriodo(m, tar);
    return acc + (c ? c.pagoPeriodo : 0);
  }, 0);
};

// 4. Pestaña MSI: interruptor Activos | Finalizados + nuevo cuadro de totales
let msiVista = 'activos';
window.setMsiVista = function(v){
  msiVista = v;
  if(id('msi-tab-activos')) id('msi-tab-activos').classList.toggle('on', v==='activos');
  if(id('msi-tab-finalizados')) id('msi-tab-finalizados').classList.toggle('on', v==='finalizados');
  if(id('msi-footer-card')) id('msi-footer-card').style.display = v==='activos' ? '' : 'none';
  window.renderMsi();
};

function estadoMsiEnPeriodo(m, tar){
  if(!itemExistiaEnPeriodo(m.fechaAgregado || m.fechaCompra)){
    return { estado: 'no_existia', calc: null };
  }
  const calc = _baseCalcMsiEnPeriodo(m, tar);
  if(!calc) return { estado: 'finalizado', calc: null };
  return { estado: 'activo', calc };
}

window.renderMsi = function(){
  const list = id('msi-section-list');
  if(!list) return;
  const letra = S.modo === 'SEMANAL' ? 'S' : 'Q';
  const tarjetasVisMsi = S.tarjetas.filter(t => itemVisibleEnPeriodo(t));
  const msisVis = S.msis.filter(m => itemVisibleEnPeriodo(m));

  const filtroTabs = id('msi-filtro-tabs');
  if(filtroTabs){
    if(tarjetasVisMsi.length === 0){
      filtroTabs.innerHTML = '';
    } else {
      const tabs = [{n:'Todas',v:'todas'}, ...tarjetasVisMsi.map(t=>({n:t.nombre,v:t.nombre}))];
      filtroTabs.innerHTML = tabs.map(t => `
        <button onclick="setMsiFiltro('${t.v}')" style="
          padding:5px 12px;border-radius:20px;cursor:pointer;
          border:1px solid ${msiFiltro===t.v?'var(--purple)':'var(--border)'};
          background:${msiFiltro===t.v?'rgba(167,139,250,.15)':'transparent'};
          color:${msiFiltro===t.v?'var(--purple)':'var(--text2)'};
          font-family:var(--font);font-size:11px;font-weight:600;white-space:nowrap;
        ">${t.n}</button>`).join('');
    }
  }

  const msiF = msiFiltro === 'todas' ? msisVis : msisVis.filter(m => m.tarjeta === msiFiltro);
  const evaluados = msiF.map(m => {
    const tar = S.tarjetas.find(t => t.nombre === m.tarjeta);
    if(!tar || !itemVisibleEnPeriodo(tar)) return null;
    const st = estadoMsiEnPeriodo(m, tar);
    return { m, i: S.msis.indexOf(m), tar, ...st };
  }).filter(Boolean);

  const totalesBox = id('msi-totales-box');

  if(msiVista === 'finalizados'){
    const finalizados = evaluados.filter(x => x.estado === 'finalizado');
    const sumaTotalComprado = finalizados.reduce((a, x) => a + (x.m.monto || 0), 0);
    const sumaMio = finalizados.filter(x => x.m.incluir === 'SI').reduce((a, x) => a + (x.m.monto || 0), 0);
    const sumaOtro = finalizados.filter(x => x.m.incluir === 'NO').reduce((a, x) => a + (x.m.monto || 0), 0);

    if(totalesBox){
      totalesBox.innerHTML = finalizados.length ? `
        <div style="background:rgba(52,211,153,.06);border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:5px;font-size:12px">
          <div style="font-size:10px;color:var(--text3);margin-bottom:2px">Reporte histórico de MSI liquidados (${finalizados.length})</div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total comprado a MSI:</span><strong style="font-family:var(--mono);color:var(--text)">${mxn(sumaTotalComprado)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total mío:</span><strong style="font-family:var(--mono);color:var(--green)">${mxn(sumaMio)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total otro:</span><strong style="font-family:var(--mono);color:var(--text2)">${mxn(sumaOtro)}</strong></div>
        </div>` : '';
    }

    if(!finalizados.length){
      list.innerHTML = '<div class="empty"><div class="empty-icon">✓</div>Aún no tienes MSI finalizados en este periodo</div>';
      return;
    }

    list.innerHTML = finalizados.map(({m, i}) => `
      <div class="msi" style="border-left:3px solid var(--green)">
        <div class="msi-hdr">
          <div>
            <div class="msi-name">${m.concepto} <span class="badge g" style="margin-left:6px">✓ Liquidado</span></div>
            <div class="msi-sub">${m.tarjeta} · Compra: ${m.fechaCompra || '—'} · ${m.plazo} meses (${m.incluir==='SI'?'Mío':'Tercero'})</div>
          </div>
          <div style="text-align:right">
            <div class="msi-a" style="color:var(--green)">${mxn(m.monto)}</div>
            <div style="font-size:10px;color:var(--text3)">${mxn(m.pago)}/mes</div>
          </div>
        </div>
        <div class="msi-actions">
          <span class="ch-del" onclick="confirmarDelMsi(${i})">× eliminar del historial</span>
        </div>
      </div>`).join('');
    return;
  }

  // VISTA: ACTIVOS
  const activos = evaluados.filter(x => x.estado === 'activo');
  let totalComprasMes = 0, totalMioMes = 0, totalOtroMes = 0, totalPeriodoMio = 0;
  let refQActual = null, refQTotal = null;

  activos.forEach(({m, calc}) => {
    totalComprasMes += calc.pagoMensual;
    if(m.incluir === 'SI'){
      totalMioMes += calc.pagoMensual;
      totalPeriodoMio += calc.pagoQuincena;
      if(refQActual === null){ refQActual = calc.quincenaActual; refQTotal = calc.nTotal; }
    } else {
      totalOtroMes += calc.pagoMensual;
    }
  });

  if(totalesBox){
    if(!activos.length){
      totalesBox.innerHTML = '';
    } else {
      const tagQ = (refQActual !== null) ? ` ${letra}${refQActual}/${refQTotal}` : '';
      totalesBox.innerHTML = `
        <div style="background:rgba(167,139,250,.06);border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:5px;font-size:12px">
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total compras (mensual):</span><strong style="font-family:var(--mono);color:var(--text)">${mxn(totalComprasMes)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total mío:</span><strong style="font-family:var(--mono);color:var(--teal)">${mxn(totalMioMes)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total otro:</span><strong style="font-family:var(--mono);color:var(--text2)">${mxn(totalOtroMes)}</strong></div>
          <div style="display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:6px;margin-top:2px">
            <span style="font-weight:700">Total periodo:</span>
            <strong style="font-family:var(--mono);color:var(--purple);font-size:14px">${mxn(totalPeriodoMio)}${tagQ}</strong>
          </div>
        </div>`;
    }
  }

  if(!activos.length){
    list.innerHTML = '<div class="empty"><div class="empty-icon">—</div>Sin MSI activos en este periodo</div>';
    if(id('tot-msi-section')) id('tot-msi-section').textContent = '$0.00';
    return;
  }

  list.innerHTML = activos.map(({m, i, calc}) => {
    const excl = m.incluir === 'NO';
    const {plazoActual, nTotal, quincenaActual, pagoMensual, pagoQuincena, cicloActual} = calc;
    const sublbl = `Plazo ${plazoActual} de ${m.plazo} · ${letra}${quincenaActual}/${nTotal}`;
    let proxStr = '', finStr = '';
    if(cicloActual && cicloActual.limite){
      proxStr = fmtTandaFecha(cicloActual.limite);
      const restantes = (m.plazo||1) - plazoActual;
      const lim = new Date(cicloActual.limite);
      const fY = lim.getFullYear(), fM = lim.getMonth() + restantes;
      const maxD = new Date(fY, fM+1, 0).getDate();
      const fechaFinMsi = new Date(fY, fM, Math.min(lim.getDate(), maxD));
      finStr = fmtTandaFecha(fechaFinMsi);
    }
    return `<div class="msi ${excl?'x':''}">
      <div class="msi-hdr">
        <div>
          <div class="msi-name ${excl?'x':''}">${m.concepto}</div>
          <div class="msi-sub">${m.tarjeta}${m.fechaCompra?' · Compra: '+m.fechaCompra:''}</div>
          <div class="msi-sub" style="color:var(--teal);font-weight:600;margin-top:2px">${sublbl}</div>
        </div>
        <div style="text-align:right">
          <div class="msi-a ${excl?'x':''}">${mxn(pagoMensual)}/mes</div>
          <div style="font-size:11px;color:var(--text2)">→ ${mxn(pagoQuincena)}/${S.modo==='QUINCENAL'?'quincena':'semana'}</div>
        </div>
      </div>
      <div class="prog"><div class="prog-f" style="width:${Math.round(plazoActual/m.plazo*100)}%;background:${excl?'var(--red)':'var(--purple)'}"></div></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;padding-top:6px;border-top:1px solid var(--border)">
        <span style="font-size:11px;color:var(--text2)">Costo total:</span>
        <span style="font-size:13px;font-weight:700;color:var(--purple);font-family:var(--mono)">${mxn(m.monto)}</span>
      </div>
      <div class="msi-actions">
        <span class="badge ${excl?'r':'g'}" onclick="toggleMsiSec(${i})" style="cursor:pointer">${excl?'✕ no mío':'✓ mío'}</span>
        <span class="ch-del" onclick="confirmarDelMsi(${i})">×</span>
      </div>
      ${(proxStr||finStr)?`<div style="font-size:11px;color:var(--text2);margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">
        ${proxStr?`Próximo pago: <strong style="color:var(--text)">${proxStr}</strong><br>`:''}
        ${finStr?`Fin de pagos: <strong style="color:var(--text)">${finStr}</strong>`:''}
      </div>`:''}
    </div>`;
  }).join('');

  if(id('tot-msi-section')) id('tot-msi-section').textContent = '-'+mxn(calcTotalMsi());
};

// 5. Render de COMPRAS TDC (dividido por quincenas/semanas en el cuadro de totales, sin Q individual en cada fila)
window.renderComprasTDC = function(){
  const tarjetasVis = S.tarjetas.filter(t => itemVisibleEnPeriodo(t));
  const letra = S.modo === 'SEMANAL' ? 'S' : 'Q';

  if(id('tdc-filtro-tabs')){
    if(!tarjetasVis.length){
      id('tdc-filtro-tabs').innerHTML = '';
    } else {
      const tabs = [{n:'Todas',v:'todas'}, ...tarjetasVis.map(t=>({n:t.nombre,v:t.nombre}))];
      id('tdc-filtro-tabs').innerHTML = tabs.map(t=>`
        <button onclick="setTdcFiltro('${t.v}')" style="
          padding:5px 12px;border-radius:20px;cursor:pointer;
          border:1px solid ${tdcFiltro===t.v?'var(--blue)':'var(--border)'};
          background:${tdcFiltro===t.v?'rgba(79,142,247,.15)':'transparent'};
          color:${tdcFiltro===t.v?'var(--blue)':'var(--text2)'};
          font-family:var(--font);font-size:11px;font-weight:600;white-space:nowrap;
        ">${t.n}</button>`).join('');
    }
  }

  const comprasActivas = S.movimientos.map((m, idx) => {
    if(!itemVisibleEnPeriodo(m)) return null;
    if(tdcFiltro !== 'todas' && m.tarjeta !== tdcFiltro) return null;
    const tar = S.tarjetas.find(t => t.nombre === m.tarjeta);
    if(!tar || !itemVisibleEnPeriodo(tar)) return null;
    const calc = calcCompraTdcEnPeriodo(m, tar);
    if(!calc) return null;
    return { m, idx, tar, calc };
  }).filter(Boolean);

  let totalCompras = 0, totalMio = 0, totalOtro = 0, totalPeriodo = 0;
  let qAct = null, qTot = null;

  comprasActivas.forEach(({m, calc}) => {
    totalCompras += m.monto;
    if(m.incluir === 'SI'){
      totalMio += m.monto;
      totalPeriodo += calc.pagoPeriodo;
      if(qAct === null){ qAct = calc.quincenaActual; qTot = calc.nTotal; }
    } else {
      totalOtro += m.monto;
    }
  });

  const totalesBox = id('mov-totales-box');
  if(totalesBox){
    if(!comprasActivas.length){
      totalesBox.innerHTML = '';
    } else {
      const qStr = (qAct !== null) ? ` ${letra}${qAct}/${qTot}` : '';
      totalesBox.innerHTML = `
        <div style="background:rgba(79,142,247,.06);border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:5px;font-size:12px">
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total compras:</span><strong style="font-family:var(--mono);color:var(--text)">${mxn(totalCompras)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total mío:</span><strong style="font-family:var(--mono);color:var(--teal)">${mxn(totalMio)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total otro:</span><strong style="font-family:var(--mono);color:var(--text2)">${mxn(totalOtro)}</strong></div>
          <div style="display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:6px;margin-top:2px">
            <span style="font-weight:700">Total periodo:</span>
            <strong style="font-family:var(--mono);color:var(--blue);font-size:14px">${mxn(totalPeriodo)}${qStr}</strong>
          </div>
        </div>`;
    }
  }

  const movEl = id('mov-list');
  if(movEl){
    if(!comprasActivas.length){
      movEl.innerHTML = `<div class="empty"><div class="empty-icon">—</div>Sin compras registradas en este periodo</div>`;
    } else {
      movEl.innerHTML = comprasActivas.map(({m, idx}) => `
        <div class="chi">
          <div class="chk ${m.incluir==='SI'?'on':'off'}" onclick="toggleMov(${idx})" style="cursor:pointer">${m.incluir==='SI'?'✓':'✕'}</div>
          <div class="ch-info">
            <div class="ch-name ${m.incluir==='NO'?'x':''}">${m.concepto}</div>
            <div class="ch-sub">${m.fecha||''} · ${m.tarjeta}</div>
          </div>
          <div class="ch-a ${m.incluir==='NO'?'x':''}">${mxn(m.monto)}</div>
          <span class="ch-del" onclick="delMov(${idx})">×</span>
        </div>`).join('');
    }
  }

  const totalMovs = calcTotalMov();
  if(id('tot-tdc')) id('tot-tdc').textContent = '-'+mxn(totalMovs);
  if(id('tdc-breakdown')) id('tdc-breakdown').textContent = `Total mío este periodo: ${mxn(totalMovs)}`;
};

// 6. Visor de ESTADO DE CUENTA en pestaña TDC (por corte de tarjeta + ajuste de fechas)
let tdcEdoTarjeta = null;
let tdcCorteOffset = 0;

window.setTdcEdoTarjeta = function(nombre){
  tdcEdoTarjeta = nombre;
  tdcCorteOffset = 0;
  window.renderTDC();
};
window.navCorteTdc = function(dir){
  tdcCorteOffset += dir;
  window.renderTDC();
};

function obtenerCicloConOffset(tar, offset){
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  const ref = new Date(hoy.getFullYear(), hoy.getMonth() + offset, hoy.getDate());
  return obtenerCicloDeFecha(tar, _isoStr(ref));
}

window.abrirAjusteCorteTdc = function(){
  const tar = S.tarjetas.find(t => t.nombre === tdcEdoTarjeta);
  if(!tar) return;
  const ciclo = obtenerCicloConOffset(tar, tdcCorteOffset);
  const nuevoFin = prompt(`Fecha de cierre de corte para ${tar.nombre} (YYYY-MM-DD):`, _isoStr(ciclo.corteFin));
  if(nuevoFin === null) return;
  const nuevoLim = prompt(`Fecha límite de pago para este corte de ${tar.nombre} (YYYY-MM-DD):`, ciclo.limiteStr);
  if(nuevoLim === null) return;
  if(!nuevoFin.trim() && !nuevoLim.trim()){
    setTdcOverride(ciclo.key, null);
  } else {
    setTdcOverride(ciclo.key, {
      corteIni: _isoStr(ciclo.corteIni),
      corteFin: nuevoFin.trim() || _isoStr(ciclo.corteFin),
      limite: nuevoLim.trim() || ciclo.limiteStr
    });
  }
  window.renderAll();
};

window.renderTDC = function(){
  window.renderComprasTDC();
  const cardsEl = id('tdc-cards-list');
  const tarjetasVis = S.tarjetas.filter(t => itemVisibleEnPeriodo(t));

  const opts = S.tarjetas.filter(itemActivoHoy).map(t=>`<option>${t.nombre}</option>`).join('');
  if(id('mov-tar')) id('mov-tar').innerHTML = opts||'<option>Sin tarjetas</option>';
  if(id('msi-tar')) id('msi-tar').innerHTML = opts||'<option>Sin tarjetas</option>';

  if(!tarjetasVis.length){
    if(cardsEl) cardsEl.innerHTML = '<div class="empty"><div class="empty-icon">—</div>Sin tarjetas — agrega la primera</div>';
    if(id('tdc-edo-tabs')) id('tdc-edo-tabs').innerHTML = '';
    if(id('tdc-corte-nav')) id('tdc-corte-nav').style.display = 'none';
    if(id('tdc-edo-resumen')) id('tdc-edo-resumen').innerHTML = '';
    if(id('tdc-edo-lista')) id('tdc-edo-lista').innerHTML = '';
    return;
  }

  if(!tdcEdoTarjeta || !tarjetasVis.some(t => t.nombre === tdcEdoTarjeta)){
    tdcEdoTarjeta = tarjetasVis[0].nombre;
  }

  const tarSel = tarjetasVis.find(t => t.nombre === tdcEdoTarjeta);
  const ciclo = obtenerCicloConOffset(tarSel, tdcCorteOffset);

  if(cardsEl){
    cardsEl.innerHTML = tarjetasVis.map(t => {
      const i = S.tarjetas.indexOf(t);
      const cAct = obtenerCicloConOffset(t, t.nombre === tdcEdoTarjeta ? tdcCorteOffset : 0);
      const movsCorte = S.movimientos.filter(m => m.tarjeta === t.nombre && itemVisibleEnPeriodo(m) && m.fecha >= _isoStr(cAct.corteIni) && m.fecha <= _isoStr(cAct.corteFin));
      const msisCorte = S.msis.filter(m => m.tarjeta === t.nombre && itemVisibleEnPeriodo(m) && estadoMsiEnPeriodo(m, t).estado === 'activo');
      const sumMovs = movsCorte.reduce((a,m)=>a+m.monto,0);
      const sumMsis = msisCorte.reduce((a,m)=>a+((m.monto||0)/(m.plazo||1)),0);
      const sumMio = movsCorte.filter(m=>m.incluir==='SI').reduce((a,m)=>a+m.monto,0) + msisCorte.filter(m=>m.incluir==='SI').reduce((a,m)=>a+((m.monto||0)/(m.plazo||1)),0);
      return `<div class="tdc-card ${t.color||'tdc-b'}" onclick="setTdcEdoTarjeta('${t.nombre}')" style="cursor:pointer;outline:${t.nombre===tdcEdoTarjeta?'2px solid var(--blue)':'none'}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:2px">
          <div class="tdc-name">${t.nombre}</div>
          <div class="tdc-tag">Corte: ${cAct.cicloLabel} · Límite: ${cAct.limite.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})}</div>
        </div>
        <div class="tdc-det">${cAct.editado ? '⚙️ Fechas ajustadas manualmente en este corte' : 'Estado de cuenta por periodo de tarjeta'}</div>
        <div class="tdc-amts">
          <div class="tdc-bl"><div class="tdc-bll">Total corte</div><div class="tdc-blv">${mxn(sumMovs+sumMsis)}</div></div>
          <div class="tdc-bl"><div class="tdc-bll">Solo lo mío</div><div class="tdc-blv">${mxn(sumMio)}</div></div>
          <div class="tdc-bl"><div class="tdc-bll">MSI del mes</div><div class="tdc-blv">${mxn(sumMsis)}</div></div>
        </div>
        <div style="margin-top:8px">
          <span class="ch-del" data-action="del-tar" data-idx="${i}" style="font-size:11px;padding:3px 8px;border:1px solid rgba(248,113,113,.3);border-radius:6px;cursor:pointer;color:var(--red)">× eliminar</span>
        </div>
      </div>`;
    }).join('');
  }

  if(id('tdc-edo-tabs')){
    id('tdc-edo-tabs').innerHTML = tarjetasVis.map(t => `
      <button onclick="setTdcEdoTarjeta('${t.nombre}')" style="
        padding:5px 12px;border-radius:20px;cursor:pointer;
        border:1px solid ${tdcEdoTarjeta===t.nombre?'var(--blue)':'var(--border)'};
        background:${tdcEdoTarjeta===t.nombre?'rgba(79,142,247,.15)':'transparent'};
        color:${tdcEdoTarjeta===t.nombre?'var(--blue)':'var(--text2)'};
        font-family:var(--font);font-size:11px;font-weight:600;
      ">${t.nombre}</button>`).join('');
  }
  if(id('tdc-corte-nav')) id('tdc-corte-nav').style.display = 'flex';
  if(id('btn-ajuste-corte')) id('btn-ajuste-corte').style.display = '';
  if(id('tdc-corte-lbl')){
    id('tdc-corte-lbl').textContent = `Corte ${ciclo.cicloLabel} · Pago: ${ciclo.limite.toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'})}`;
  }

  const iniStr = _isoStr(ciclo.corteIni), finStr = _isoStr(ciclo.corteFin);
  const movsDelCorte = S.movimientos.filter(m => m.tarjeta === tarSel.nombre && itemVisibleEnPeriodo(m) && m.fecha >= iniStr && m.fecha <= finStr);
  const msisDelCorte = S.msis.filter(m => m.tarjeta === tarSel.nombre && itemVisibleEnPeriodo(m) && estadoMsiEnPeriodo(m, tarSel).estado === 'activo');

  const totCompras = movsDelCorte.reduce((a,m)=>a+m.monto,0);
  const totMsiMes  = msisDelCorte.reduce((a,m)=>a+((m.monto||0)/(m.plazo||1)),0);
  const totMio     = movsDelCorte.filter(m=>m.incluir==='SI').reduce((a,m)=>a+m.monto,0) + msisDelCorte.filter(m=>m.incluir==='SI').reduce((a,m)=>a+((m.monto||0)/(m.plazo||1)),0);
  const totOtro    = (totCompras + totMsiMes) - totMio;

  if(id('tdc-edo-resumen')){
    id('tdc-edo-resumen').innerHTML = `
      <div style="background:rgba(79,142,247,.06);border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:5px;font-size:12px">
        <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Compras del corte:</span><strong style="font-family:var(--mono)">${mxn(totCompras)}</strong></div>
        <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Mensualidades MSI del corte:</span><strong style="font-family:var(--mono)">${mxn(totMsiMes)}</strong></div>
        <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total mío:</span><strong style="font-family:var(--mono);color:var(--teal)">${mxn(totMio)}</strong></div>
        <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total otro (terceros):</span><strong style="font-family:var(--mono);color:var(--text2)">${mxn(totOtro)}</strong></div>
        <div style="display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:6px;margin-top:2px">
          <span style="font-weight:700">Total Estado de Cuenta:</span>
          <strong style="font-family:var(--mono);color:var(--blue);font-size:14px">${mxn(totCompras + totMsiMes)}</strong>
        </div>
      </div>`;
  }

  if(id('tdc-edo-lista')){
    let html = '';
    if(movsDelCorte.length){
      html += `<div class="sec-l">Compras de este corte (${movsDelCorte.length})</div>`;
      html += movsDelCorte.map(m => `<div class="row"><div class="row-l">${m.concepto} <span style="font-size:10px;color:var(--text3)">${m.fecha} · ${m.incluir==='SI'?'Mío':'Otro'}</span></div><div class="row-a">${mxn(m.monto)}</div></div>`).join('');
    }
    if(msisDelCorte.length){
      html += `<div class="sec-l">MSI activos en la tarjeta (${msisDelCorte.length})</div>`;
      html += msisDelCorte.map(m => `<div class="row"><div class="row-l">${m.concepto} <span style="font-size:10px;color:var(--text3)">${m.plazo} meses · ${m.incluir==='SI'?'Mío':'Otro'}</span></div><div class="row-a" style="color:var(--purple)">${mxn((m.monto||0)/(m.plazo||1))}/mes</div></div>`).join('');
    }
    if(!html) html = `<div class="empty"><div class="empty-icon">—</div>Sin cargos registrados en este corte</div>`;
    id('tdc-edo-lista').innerHTML = html;
  }
};

window.actualizarRangoMov = function(){
  const sel = document.getElementById('mov-tar');
  const fechaInp = document.getElementById('mov-f');
  const infoBox = document.getElementById('mov-rango-info');
  if(!sel || !fechaInp || !infoBox) return;
  const tar = S.tarjetas.find(t => t.nombre === sel.value);
  if(!tar){ infoBox.style.display = 'none'; return; }
  if(!fechaInp.value) fechaInp.value = todayStr();
  fechaInp.removeAttribute('min');
  fechaInp.max = todayStr();
  const ciclo = obtenerCicloDeFecha(tar, fechaInp.value);
  infoBox.style.display = '';
  infoBox.innerHTML = `📅 Entra en el corte <strong>${ciclo.cicloLabel}</strong> · Fecha límite de pago: <strong>${ciclo.limite.toLocaleDateString('es-MX',{day:'numeric',month:'long'})}</strong>`;
};


// ═══════════════════════════════════════════════════════════════════════
// V3: BORRADO REAL EN CASCADA (TDC/COMPRAS/MSI), FORMULARIOS ESTÁNDAR,
//     USD DUAL (CAMBIO / TC), GRÁFICA DASHBOARD Y REINICIO DE HISTORIAL
// ═══════════════════════════════════════════════════════════════════════

// 1. Helpers para Segmented Controls y Swatches de color
window.setSeg = function(inputId, val){
  const inp = id(inputId);
  if(inp) inp.value = val;
  const seg = id(inputId + '-seg');
  if(seg){
    seg.querySelectorAll('.seg-btn').forEach(b => {
      b.classList.toggle('on', b.dataset.val === val);
    });
  }
};

window.setTarColor = function(col, el){
  if(id('tar-col')) id('tar-col').value = col;
  const wrap = id('tar-col-swatches');
  if(wrap) wrap.querySelectorAll('.c-swatch').forEach(s => s.classList.remove('on'));
  if(el) el.classList.add('on');
};

// 2. Corrección de BORRADO REAL para TDC (cascada completa), Compras TDC y MSI
window.delTar = async function(i, ev){
  if(ev) ev.stopPropagation();
  const tar = S.tarjetas[i];
  if(!tar) return;
  const nombre = tar.nombre;
  const nMovs = S.movimientos.filter(m => m.tarjeta === nombre).length;
  const nMsis = S.msis.filter(m => m.tarjeta === nombre).length;
  if(!confirm(`¿Eliminar la tarjeta "${nombre}"?

Esto eliminará permanentemente:
• La tarjeta "${nombre}"
• ${nMovs} compra(s) asociada(s)
• ${nMsis} MSI asociado(s)

Esta acción no se puede deshacer.`)) return;

  try {
    await supa.from('movimientos').delete().eq('user_id', UID).eq('tarjeta', nombre);
    await supa.from('msis').delete().eq('user_id', UID).eq('tarjeta', nombre);
    if(tar.id) await supa.from('tarjetas').delete().eq('id', tar.id);
    else await supa.from('tarjetas').delete().eq('user_id', UID).eq('nombre', nombre);
  } catch(e){ console.warn('delTar DB error:', e); }

  S.movimientos = S.movimientos.filter(m => m.tarjeta !== nombre);
  S.msis = S.msis.filter(m => m.tarjeta !== nombre);
  S.tarjetas.splice(i, 1);

  if(typeof tdcFiltro !== 'undefined' && tdcFiltro === nombre) tdcFiltro = 'todas';
  if(typeof msiFiltro !== 'undefined' && msiFiltro === nombre) msiFiltro = 'todas';
  if(typeof tdcEdoTarjeta !== 'undefined' && tdcEdoTarjeta === nombre) tdcEdoTarjeta = null;

  save();
  window.renderAll();
};

window.delMov = async function(i, ev){
  if(ev) ev.stopPropagation();
  const mov = S.movimientos[i];
  if(!mov) return;
  if(!confirm(`¿Eliminar la compra "${mov.concepto}" (${mxn(mov.monto)})?`)) return;
  if(mov.id){
    try { await supa.from('movimientos').delete().eq('id', mov.id); } catch(e){ console.warn(e); }
  }
  S.movimientos.splice(i, 1);
  save();
  window.renderAll();
};
window.borrarMov = window.delMov;

window.confirmarDelMsi = async function(i, ev){
  if(ev) ev.stopPropagation();
  const item = S.msis[i];
  if(!item) return;
  if(!confirm(`¿Eliminar el MSI "${item.concepto}" (${mxn(item.monto)})?`)) return;
  if(item.id){
    try { await supa.from('msis').delete().eq('id', item.id); } catch(e){ console.warn(e); }
  }
  S.msis.splice(i, 1);
  save();
  window.renderAll();
};
window.delMsi = window.confirmarDelMsi;
window.borrarMsi = window.confirmarDelMsi;

// Sobreescribir abrirAgregarMov y abrirAgregarMsi para inicializar segmented controls
const _v2AbrirMov = window.abrirAgregarMov;
window.abrirAgregarMov = function(){
  _v2AbrirMov();
  setTimeout(() => {
    if(id('m-mov-title')) id('m-mov-title').textContent = '🛒 Nueva compra TDC';
    if(id('mov-btn-save')) id('mov-btn-save').textContent = 'Guardar compra';
    setSeg('mov-inc', 'SI');
    if(id('mov-f') && !id('mov-f').value) id('mov-f').value = todayStr();
  }, 60);
};

const _v2AbrirMsi = window.abrirAgregarMsi;
window.abrirAgregarMsi = function(){
  _v2AbrirMsi();
  setTimeout(() => {
    if(id('m-msi-title')) id('m-msi-title').textContent = '💳 Nuevo MSI';
    if(id('msi-btn-save')) id('msi-btn-save').textContent = 'Guardar MSI';
    setSeg('msi-inc', 'SI');
  }, 60);
};

// Re-parchear renderTDC para que el botón × eliminar de cada tarjeta use onclick="delTar(i, event)"
// y cada compra / MSI dentro del Estado de Cuenta tenga su botón × individual
const _v2RenderTDC = window.renderTDC;
window.renderTDC = function(){
  _v2RenderTDC();
  // Corregir botones de eliminar en tarjetas TDC (evitar propagación del clic)
  const cardsEl = id('tdc-cards-list');
  if(cardsEl){
    cardsEl.querySelectorAll('[data-action="del-tar"]').forEach(btn => {
      const idx = parseInt(btn.dataset.idx);
      btn.removeAttribute('data-action');
      btn.onclick = function(e){ delTar(idx, e); };
    });
  }
  // Agregar botones × individuales en la lista del Estado de Cuenta
  const tarSel = S.tarjetas.find(t => t.nombre === tdcEdoTarjeta);
  if(tarSel && id('tdc-edo-lista')){
    const ciclo = obtenerCicloConOffset(tarSel, tdcCorteOffset);
    const iniStr = _isoStr(ciclo.corteIni), finStr = _isoStr(ciclo.corteFin);
    const movsDelCorte = S.movimientos.filter(m => m.tarjeta === tarSel.nombre && itemVisibleEnPeriodo(m) && m.fecha >= iniStr && m.fecha <= finStr);
    const msisDelCorte = S.msis.filter(m => m.tarjeta === tarSel.nombre && itemVisibleEnPeriodo(m) && estadoMsiEnPeriodo(m, tarSel).estado === 'activo');
    let html = '';
    if(movsDelCorte.length){
      html += `<div class="sec-l">Compras de este corte (${movsDelCorte.length})</div>`;
      html += movsDelCorte.map(m => {
        const idx = S.movimientos.indexOf(m);
        return `<div class="row">
          <div class="row-l">${m.concepto} <span style="font-size:10px;color:var(--text3)">${m.fecha} · ${m.incluir==='SI'?'Mío':'Otro'}</span></div>
          <div class="row-a">${mxn(m.monto)}</div>
          <span class="ch-del" onclick="delMov(${idx}, event)" title="Eliminar compra">×</span>
        </div>`;
      }).join('');
    }
    if(msisDelCorte.length){
      html += `<div class="sec-l">MSI activos en la tarjeta (${msisDelCorte.length})</div>`;
      html += msisDelCorte.map(m => {
        const idx = S.msis.indexOf(m);
        return `<div class="row">
          <div class="row-l">${m.concepto} <span style="font-size:10px;color:var(--text3)">${m.plazo} meses · ${m.incluir==='SI'?'Mío':'Otro'}</span></div>
          <div class="row-a" style="color:var(--purple)">${mxn((m.monto||0)/(m.plazo||1))}/mes</div>
          <span class="ch-del" onclick="confirmarDelMsi(${idx}, event)" title="Eliminar MSI">×</span>
        </div>`;
      }).join('');
    }
    if(!html) html = `<div class="empty"><div class="empty-icon">—</div>Sin cargos registrados en este corte</div>`;
    id('tdc-edo-lista').innerHTML = html;
  }
};

// 3. Divisas: calcular automáticamente en cuánto te cambiaron el dólar al editar MXN recibidos
actualizarPreviewCambio = function(){
  const usd = parseFloat(id('cb-usd')?.value)||0;
  const mxnRec = parseFloat(id('cb-mxn')?.value)||0;
  const tc = TC_USD_MXN || 0;
  const preview = id('cb-preview');
  const realBox = id('cb-tc-real-box');

  if(usd > 0 && tc > 0 && preview){
    preview.style.display = '';
    id('cb-tc-mercado').textContent = `$${tc.toFixed(4)} MXN/USD`;
    id('cb-aprox').textContent = divisasFmtMXN(usd * tc);
  } else if(preview){
    preview.style.display = 'none';
  }

  if(usd > 0 && mxnRec > 0 && realBox){
    const tcReal = mxnRec / usd;
    let difTxt = '';
    if(tc > 0){
      const difMxn = mxnRec - (usd * tc);
      const color = difMxn >= 0 ? 'var(--green)' : 'var(--red)';
      difTxt = `<div style="margin-top:2px;color:${color}">Diferencia vs mercado: <strong>${difMxn>=0?'+':''}$${difMxn.toFixed(2)} MXN</strong></div>`;
    }
    realBox.style.display = '';
    realBox.innerHTML = `💱 Te lo cambiaron a: <strong style="color:var(--green);font-family:var(--mono)">$${tcReal.toFixed(4)} MXN/USD</strong>${difTxt}`;
  } else if(realBox){
    realBox.style.display = 'none';
  }
};

// 4. Otros Gastos (Efectivo): modo dual USD (poner cambio recibido OR poner tipo de cambio)
window.setOtrosUsdModo = function(modo){
  setSeg('otros-usd-modo', modo);
  if(id('otros-usd-cambio-row')) id('otros-usd-cambio-row').style.display = modo === 'cambio' ? '' : 'none';
  if(id('otros-usd-tc-row')) id('otros-usd-tc-row').style.display = modo === 'tc' ? '' : 'none';
  actualizarPreviewOtrosUsd();
};

actualizarPreviewOtrosUsd = function(){
  const m = parseFloat(id('otros-m')?.value)||0;
  const usd = parseFloat(id('otros-usd-pago')?.value)||0;
  const modo = id('otros-usd-modo')?.value || 'cambio';
  const prev = id('otros-usd-preview');
  const totalEl = id('otros-usd-total');
  const tcEl = id('otros-usd-tc');
  const calcCambioEl = id('otros-usd-calc-cambio');
  const merEl = id('otros-usd-mercado-info');

  if(!m || !usd || usd <= 0){ if(prev) prev.style.display = 'none'; return; }

  let cambio = 0, totalMxn = 0, tcAplicado = 0;
  if(modo === 'tc'){
    tcAplicado = parseFloat(id('otros-usd-tc-inp')?.value)||0;
    if(tcAplicado <= 0){ if(prev) prev.style.display = 'none'; return; }
    totalMxn = usd * tcAplicado;
    cambio = Math.max(0, totalMxn - m);
    if(id('otros-usd-cambio')) id('otros-usd-cambio').value = cambio.toFixed(2);
    if(calcCambioEl) calcCambioEl.textContent = `💰 Cambio calculado a tu favor: MXN $${cambio.toFixed(2)}`;
  } else {
    cambio = parseFloat(id('otros-usd-cambio')?.value)||0;
    totalMxn = m + cambio;
    tcAplicado = totalMxn / usd;
    if(calcCambioEl) calcCambioEl.textContent = '';
  }

  if(prev) prev.style.display = '';
  if(totalEl) totalEl.textContent = `MXN $${totalMxn.toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  if(tcEl) tcEl.textContent = `$${tcAplicado.toFixed(4)} MXN/USD`;

  if(merEl){
    const tcMercado = (typeof TC_USD_MXN !== 'undefined' && TC_USD_MXN) ? TC_USD_MXN : 0;
    if(tcMercado){
      const dif = (tcAplicado - tcMercado);
      const color = dif >= 0 ? 'var(--green)' : 'var(--red)';
      merEl.innerHTML = `Mercado: <strong>$${tcMercado.toFixed(4)}</strong> · Dif: <strong style="color:${color}">${dif>=0?'+':''}$${dif.toFixed(4)}</strong>`;
    } else { merEl.innerHTML = ''; }
  }
};

// 5. Gráfica visual apilada en el Dashboard (Principal)
function renderDashboardChart(){
  const card = id('dash-chart-card');
  const track = id('dash-bar-track');
  const leg = id('dash-chart-leg');
  const pctLbl = id('dash-chart-pct');
  if(!card || !track || !leg) return;

  const snap = getSnapshotActual();
  const perc = snap ? (snap.totalPerc||0) : calcTotalPerc();
  if(perc <= 0){ card.style.display = 'none'; return; }

  const svc = snap ? (snap.totalSvc||0) : calcTotalSvc();
  const tdc = snap ? (snap.totalMov||0) : calcTotalMov();
  const msi = snap ? (snap.totalMsi||0) : calcTotalMsi();
  const deu = snap ? (snap.totalDeu||0) : calcTotalDeu();
  const otr = snap ? (snap.totalOtros||0) : calcTotalOtros();
  const aho = snap ? (snap.ahorro||0) : (S.ahoMonto||0);
  const disp = Math.max(0, perc - (svc+tdc+msi+deu+otr+aho));

  const items = [
    { lbl:'Servicios', val:svc, col:'var(--teal)' },
    { lbl:'Compras TDC', val:tdc, col:'var(--blue)' },
    { lbl:'MSI', val:msi, col:'var(--purple)' },
    { lbl:'Deudas', val:deu, col:'var(--amber)' },
    { lbl:'Otros', val:otr, col:'var(--red)' },
    { lbl:'Ahorro', val:aho, col:'var(--green)' },
    { lbl:'Libre', val:disp, col:'rgba(255,255,255,.18)' }
  ].filter(x => x.val > 0);

  const totalBase = Math.max(perc, svc+tdc+msi+deu+otr+aho);
  card.style.display = 'block';
  const pctUsado = Math.min(100, Math.round(((svc+tdc+msi+deu+otr+aho)/perc)*100));
  if(pctLbl){
    pctLbl.textContent = `${pctUsado}% asignado`;
    pctLbl.style.color = pctUsado > 95 ? 'var(--red)' : 'var(--green)';
  }

  track.innerHTML = items.map(it => {
    const w = (it.val / totalBase * 100).toFixed(2);
    return `<div class="dash-bar-seg" style="width:${w}%;background:${it.col}" title="${it.lbl}: ${mxn(it.val)}"></div>`;
  }).join('');

  leg.innerHTML = items.map(it => {
    const p = Math.round(it.val / totalBase * 100);
    return `<div class="dash-leg-item"><span class="dash-leg-dot" style="background:${it.col}"></span><span>${it.lbl} <strong>${p}%</strong></span></div>`;
  }).join('');
}

const _v2RenderPrincipal = renderPrincipal;
renderPrincipal = function(){
  _v2RenderPrincipal();
  renderDashboardChart();
};

// 6. Limpiar periodos en $0, Reiniciar historial desde HOY y Exportar respaldo JSON
window.limpiarPeriodosEnCero = async function(){
  const vacios = (S.historial || []).filter(h => (h.totalPerc||0) === 0 && (h.totalDedu||0) === 0);
  if(!vacios.length){
    alert('No tienes periodos guardados en $0.');
    return;
  }
  if(!confirm(`Se encontraron ${vacios.length} periodo(s) pasado(s) en $0.

¿Deseas eliminarlos de tu historial?`)) return;
  try {
    for(const h of vacios){
      await supa.from('historial').delete().eq('user_id', UID).eq('periodo', h.periodo);
    }
    S.historial = S.historial.filter(h => !((h.totalPerc||0) === 0 && (h.totalDedu||0) === 0));
    if(S.historial.length > 0){
      const fechas = S.historial.map(h => h.ini ? new Date(h.ini) : null).filter(Boolean);
      if(fechas.length) S.fechaInicioUso = _isoStr(new Date(Math.min(...fechas.map(d => d.getTime()))));
    } else {
      S.fechaInicioUso = todayStr();
    }
    PERIODOS = calcPeriodosDesdeHoy();
    S.periodoIdx = calcPeriodoActualIdx();
    await saveConfigDB();
    save();
    closeModal('m-cfg');
    window.renderAll();
    alert(`✅ Se eliminaron ${vacios.length} periodo(s) en $0.`);
  } catch(e){
    console.error(e);
    alert('Error al limpiar periodos.');
  }
};

window.reiniciarHistorialDesdeHoy = async function(){
  if(!confirm('¿Empezar tu historial desde HOY?\n\n• Se borrarán TODOS los periodos pasados guardados.\n• Tus tarjetas, servicios, MSI, deudas y configuración actual se conservarán intactos.\n• Tu periodo actual será oficialmente tu Periodo 1.')) return;
  try {
    await supa.from('historial').delete().eq('user_id', UID);
    S.historial = [];
    S.fechaInicioUso = todayStr();
    PERIODOS = calcPeriodosDesdeHoy();
    S.periodoIdx = calcPeriodoActualIdx();
    await saveConfigDB();
    save();
    closeModal('m-cfg');
    window.renderAll();
    alert('✅ ¡Listo! Tu historial ahora inicia desde hoy.');
  } catch(e){
    console.error(e);
    alert('Error al reiniciar el historial.');
  }
};

window.exportarRespaldoJSON = function(){
  const backup = {
    exportadoEl: new Date().toISOString(),
    usuario: CURRENT_USER ? CURRENT_USER.username : UID,
    datos: S,
    divisas: typeof DIVISAS_MOVS !== 'undefined' ? DIVISAS_MOVS : []
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Woltrol-respaldo-${todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
};


// ═══════════════════════════════════════════════════════════════════════
// V3.1: BLOQUEO DE SCROLL EN FONDO AL ABRIR MODALES (FIX MÓVIL)
// ═══════════════════════════════════════════════════════════════════════
function _syncBodyModalLock(){
  const anyOpen = document.querySelectorAll('.overlay.open').length > 0;
  document.body.classList.toggle('modal-open', anyOpen);
}

const _v3OpenModal = openModal;
openModal = function(mid){
  // Cerrar menús de perfil si estaban abiertos
  const pm = id('profile-menu'); if(pm) pm.style.display = 'none';
  const spm = id('sb-profile-menu'); if(spm) spm.style.display = 'none';
  _v3OpenModal(mid);
  _syncBodyModalLock();
};
window.openModal = openModal;

const _v3CloseModal = window.closeModal;
window.closeModal = function(mid){
  _v3CloseModal(mid);
  _syncBodyModalLock();
};
closeModal = window.closeModal;

document.addEventListener('click', function(e){
  if(e.target && e.target.classList && e.target.classList.contains('overlay') && e.target.classList.contains('open')){
    if(e.target.getAttribute('data-blocked') !== '1'){
      e.target.classList.remove('open');
      _syncBodyModalLock();
    }
  }
});


// ═══════════════════════════════════════════════════════════════════════
// V3.5: BORRADO REAL DE SERVICIOS (FIX BOTÓN ×)
// ═══════════════════════════════════════════════════════════════════════
window.borrarSvc = async function(i, ev){
  if(ev) ev.stopPropagation();
  const item = S.servicios[i];
  if(!item) return;
  if(!confirm(`¿Eliminar el servicio "${item.concepto}" (${mxn(item.monto)})?`)) return;
  try {
    if(item.id){
      await supa.from('servicios').delete().eq('id', item.id);
    } else {
      await supa.from('servicios').delete().eq('user_id', UID).eq('concepto', item.concepto);
    }
  } catch(e){ console.warn('borrarSvc DB error:', e); }
  S.servicios.splice(i, 1);
  save();
  window.renderAll();
};
window.delSvc = window.borrarSvc;
