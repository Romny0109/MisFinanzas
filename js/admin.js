// ═══════════════════════════════════════════════════════
// WOLTROL — FASE 3 v7.2: DASHBOARD ANALÍTICO + GASTOS + PROMOS PRO
// ═══════════════════════════════════════════════════════
(function(){
  'use strict';

  let _admPerfiles = [];
  let _admGastos = [];
  let _admPagos = [];
  let _admPromos = [];
  let _admTickets = [];
  let _admPrecios = { precio_mensual: 49, precio_anual: 449 };
  let _promoSelectedIds = new Set();

  const TAB_TITLES = {
    resumen: 'Dashboard General',
    finanzas: 'Gastos Propios y Ventas',
    usuarios: 'Usuarios (Clientes)',
    equipo: 'Equipo de Administración',
    precios: 'Precios y Promociones',
    soporte: 'Bandeja de Soporte'
  };

  function _esAdmin(){ return CURRENT_USER && (CURRENT_USER.rol === 'superadmin' || CURRENT_USER.rol === 'admin'); }
  function _esSuperadmin(){ return CURRENT_USER && CURRENT_USER.rol === 'superadmin'; }

  // ── TRACKING DE ACTIVIDAD Y SECCIONES (PARA MÉTRICAS DEL DASHBOARD) ──
  let _sessionTracked = false;
  window.registrarActividadUsuario = function(seccion, esInicio=false){
    if(!CURRENT_USER || CURRENT_USER.rol !== 'user') return; // Solo medir clientes reales
    const incSesion = esInicio && !_sessionTracked;
    if(incSesion) _sessionTracked = true;
    supa.rpc('registrar_actividad_app', {
      p_seccion: seccion || 'principal',
      p_es_sesion: incSesion
    }).then(()=>{}).catch(()=>{});
  };

  // Enganchar cambios de pestaña para medir secciones más consumidas
  const _origGoTab = window.goTab;
  if(typeof _origGoTab === 'function'){
    window.goTab = function(tabId, btn){
      _origGoTab(tabId, btn);
      if(tabId) window.registrarActividadUsuario(tabId, false);
    };
  }

  // ── ENTRAR / SALIR DE MODO ADMIN ────────────────────────
  window.abrirAdmin = async function(){
    if(!_esAdmin()) return;
    const pm = id('profile-menu'); if(pm){ pm.classList.remove('open'); pm.style.display='none'; }
    const spm = id('sb-profile-menu'); if(spm){ spm.classList.remove('open'); spm.style.display='none'; }
    if(id('app-wrapper')) id('app-wrapper').style.display = 'none';
    if(id('admin-mode-wrapper')) id('admin-mode-wrapper').style.display = 'block';
    if(id('adm-role-lbl')) id('adm-role-lbl').textContent = _esSuperadmin() ? 'Superadmin' : 'Admin';
    if(id('adm-add-admin-box')) id('adm-add-admin-box').style.display = _esSuperadmin() ? 'block' : 'none';
    switchAdminTab('resumen');
    await admCargarTodo();
  };

  window.salirModoAdmin = function(){
    if(id('admin-mode-wrapper')) id('admin-mode-wrapper').style.display = 'none';
    if(id('app-wrapper')) id('app-wrapper').style.display = '';
  };

  window.admRefrescar = async function(){ await admCargarTodo(); };

  window.switchAdminTab = function(tab){
    document.querySelectorAll('.adm-ntab').forEach(b => b.classList.toggle('on', b.dataset.atab === tab));
    document.querySelectorAll('.adm-pane').forEach(p => {
      const act = p.id === 'apane-' + tab;
      p.style.display = act ? 'block' : 'none';
      p.classList.toggle('on', act);
    });
    if(id('adm-pc-title')) id('adm-pc-title').textContent = TAB_TITLES[tab] || 'Administración';
  };

  async function admCargarTodo(){
    try {
      const [pRes, gRes, pgRes, prRes, precRes, tRes] = await Promise.all([
        supa.from('perfiles').select('*').order('created_at', { ascending: false }),
        supa.from('admin_gastos').select('*').order('creado_en', { ascending: false }),
        supa.from('pagos_historial').select('*').order('creado_en', { ascending: false }).limit(50),
        supa.from('admin_promociones').select('*').order('creado_en', { ascending: false }),
        supa.from('admin_config_precios').select('*').eq('id', 1).maybeSingle(),
        supa.from('soporte_tickets').select('*').order('creado_en', { ascending: false }).limit(100)
      ]);
      _admPerfiles = pRes.data || [];
      _admGastos = gRes.data || [];
      _admPagos = pgRes.data || [];
      _admPromos = prRes.data || [];
      if(precRes.data) _admPrecios = precRes.data;
      _admTickets = tRes.data || [];

      admRenderDashboard();
      admRenderFinanzas();
      admRenderUsuarios();
      admRenderEquipo();
      admRenderPreciosYPromos();
      admRenderPromoUserPicker();
      admRenderSoporte();
    } catch(e){
      console.error('admCargarTodo error:', e);
      alert('Error cargando datos del panel admin.');
    }
  }

  function _calcIngresosYGastosMes(){
    const ahora = new Date(), mesAct = ahora.getMonth(), anioAct = ahora.getFullYear();
    const pagosMes = _admPagos.filter(p => p.estado === 'aprobado' && new Date(p.creado_en).getMonth() === mesAct && new Date(p.creado_en).getFullYear() === anioAct);
    const ingMes = pagosMes.reduce((a, p) => a + parseFloat(p.monto_mxn || 0), 0);
    const gasMes = _admGastos.filter(g => g.activo !== false).reduce((a, g) => {
      const m = parseFloat(g.monto || 0);
      if(g.frecuencia === 'anual') return a + (m / 12);
      if(g.frecuencia === 'unico'){
        const d = new Date(g.creado_en);
        return (d.getMonth() === mesAct && d.getFullYear() === anioAct) ? a + m : a;
      }
      return a + m;
    }, 0);
    return { pagosMes, ingMes, gasMes, neta: ingMes - gasMes };
  }

  // ── 1. DASHBOARD ANALÍTICO (PASTEL + FRECUENCIA + SECCIONES) ──
  function admRenderDashboard(){
    const { pagosMes, ingMes, gasMes, neta } = _calcIngresosYGastosMes();
    const clientes = _admPerfiles.filter(u => u.rol === 'user');
    const total = clientes.length;
    const nPro = clientes.filter(u => u.plan === 'pro' || u.plan_vitalicio).length;
    const nFree = total - nPro;

    const ahora = Date.now();
    const d1 = 86400000;
    let cHoy = 0, cSem = 0, cMes = 0, cInact = 0;
    clientes.forEach(u => {
      if(!u.ultima_actividad){ cInact++; return; }
      const diff = ahora - new Date(u.ultima_actividad).getTime();
      if(diff <= d1) cHoy++;
      else if(diff <= 7 * d1) cSem++;
      else if(diff <= 30 * d1) cMes++;
      else cInact++;
    });

    // KPIs
    if(id('adm-kpi-usr')) id('adm-kpi-usr').textContent = String(total);
    if(id('adm-kpi-usr-sub')) id('adm-kpi-usr-sub').textContent = `${nFree} Free · ${nPro} Pro`;
    if(id('adm-kpi-hoy')) id('adm-kpi-hoy').textContent = String(cHoy);
    if(id('adm-kpi-sem-sub')) id('adm-kpi-sem-sub').textContent = `${cHoy + cSem} en los últimos 7 días`;
    if(id('adm-kpi-ing')) id('adm-kpi-ing').textContent = mxn(ingMes);
    if(id('adm-kpi-ing-sub')) id('adm-kpi-ing-sub').textContent = `${pagosMes.length} pago(s) este mes`;
    if(id('adm-kpi-net')){
      id('adm-kpi-net').textContent = (neta < 0 ? '-' : '') + mxn(neta);
      id('adm-kpi-net').className = 'adm-kpi-v ' + (neta >= 0 ? 'g' : 'r');
    }
    if(id('adm-kpi-gas-sub')) id('adm-kpi-gas-sub').textContent = `Gastos: ${mxn(gasMes)}/mes`;

    // Gráfica de Pastel (Donut): Free vs Pro
    const donut = id('adm-donut-plans');
    const pctPro = total > 0 ? Math.round((nPro / total) * 100) : 0;
    const pctFree = total > 0 ? (100 - pctPro) : 0;
    const degPro = total > 0 ? Math.round((nPro / total) * 360) : 0;
    if(donut){
      donut.style.background = total > 0
        ? `conic-gradient(var(--green) 0deg ${degPro}deg, var(--blue) ${degPro}deg 360deg)`
        : `conic-gradient(var(--bg4) 0deg 360deg)`;
    }
    if(id('adm-donut-total')) id('adm-donut-total').textContent = String(total);
    if(id('adm-donut-legend')){
      id('adm-donut-legend').innerHTML = `
        <div class="adm-leg-row">
          <div class="adm-leg-left"><span class="adm-leg-dot" style="background:var(--green)"></span><span>Woltrol PRO</span></div>
          <strong style="font-family:var(--mono)">${nPro} (${pctPro}%)</strong>
        </div>
        <div class="adm-leg-row">
          <div class="adm-leg-left"><span class="adm-leg-dot" style="background:var(--blue)"></span><span>Woltrol FREE</span></div>
          <strong style="font-family:var(--mono)">${nFree} (${pctFree}%)</strong>
        </div>
        <div style="font-size:11px;color:var(--text3);border-top:1px solid var(--border);padding-top:8px">
          Tasa de conversión a Pro: <strong style="color:var(--text)">${pctPro}%</strong>
        </div>`;
    }

    // Gráfica de Barras: Frecuencia de Uso
    const freqBox = id('adm-freq-bars');
    if(freqBox){
      const base = Math.max(1, total);
      const rows = [
        { lbl: 'Activos hoy (últimas 24h)', val: cHoy, col: 'var(--green)' },
        { lbl: 'Hace 2 a 7 días (esta semana)', val: cSem, col: 'var(--blue)' },
        { lbl: 'Hace 8 a 30 días (este mes)', val: cMes, col: 'var(--amber)' },
        { lbl: 'Inactivos (+30 días o sin registro)', val: cInact, col: 'var(--red)' }
      ];
      freqBox.innerHTML = rows.map(r => {
        const pct = Math.round((r.val / base) * 100);
        return `<div class="adm-bar-item">
          <div class="adm-bar-top"><span style="color:var(--text2)">${r.lbl}</span><strong style="font-family:var(--mono)">${r.val} (${pct}%)</strong></div>
          <div class="adm-bar-track"><div class="adm-bar-fill" style="width:${pct}%;background:${r.col}"></div></div>
        </div>`;
      }).join('');
    }

    // Gráfica de Barras: Secciones más consumidas
    const secBox = id('adm-sec-bars');
    if(secBox){
      const conteo = {};
      clientes.forEach(u => {
        const uso = u.secciones_uso || {};
        Object.keys(uso).forEach(k => { conteo[k] = (conteo[k] || 0) + (parseInt(uso[k]) || 0); });
      });
      const nombres = {
        principal:'Principal', compras:'Compras TDC', tdc:'Tarjetas (TDC)', msi:'MSI',
        servicios:'Servicios', deudas:'Deudas y Tandas', otros:'Otros Gastos',
        ahorro:'Ahorro', extras:'Extras', divisas:'Divisas (USD)'
      };
      const entries = Object.entries(conteo).sort((a, b) => b[1] - a[1]);
      if(!entries.length){
        secBox.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px 0">Aún no hay visitas registradas. Se irá llenando automáticamente conforme los clientes naveguen por la app.</div>';
      } else {
        const maxV = Math.max(1, entries[0][1]);
        const totV = entries.reduce((a, x) => a + x[1], 0);
        secBox.innerHTML = entries.map(([k, v]) => {
          const w = Math.round((v / maxV) * 100);
          const pct = Math.round((v / totV) * 100);
          return `<div class="adm-bar-item">
            <div class="adm-bar-top"><span>${nombres[k] || k}</span><strong style="font-family:var(--mono)">${v} visitas (${pct}%)</strong></div>
            <div class="adm-bar-track"><div class="adm-bar-fill" style="width:${w}%;background:var(--purple)"></div></div>
          </div>`;
        }).join('');
      }
    }
  }

  // ── 2. GASTOS PROPIOS Y VENTAS (PESTAÑA APARTE) ─────────
  function admRenderFinanzas(){
    const { ingMes, gasMes, neta } = _calcIngresosYGastosMes();
    if(id('adm-fin-ing')) id('adm-fin-ing').textContent = mxn(ingMes);
    if(id('adm-fin-gas')) id('adm-fin-gas').textContent = mxn(gasMes);
    if(id('adm-fin-net')){
      id('adm-fin-net').textContent = (neta < 0 ? '-' : '') + mxn(neta);
      id('adm-fin-net').className = 'adm-kpi-v ' + (neta >= 0 ? 'g' : 'r');
    }

    const gList = id('adm-gastos-list');
    if(gList){
      gList.innerHTML = !_admGastos.length ? '<div class="empty" style="padding:14px">Sin gastos registrados aún.</div>' : _admGastos.map(g => {
        const m = parseFloat(g.monto || 0), mesEq = g.frecuencia === 'anual' ? (m / 12) : m;
        return `<div class="adm-row-card"><div><div style="font-size:13px;font-weight:700">${g.concepto}</div><div style="font-size:11px;color:var(--text3)">${g.frecuencia.toUpperCase()} · ${mxn(m)}${g.frecuencia==='anual'?` (≈ ${mxn(mesEq)}/mes)`:''}</div></div><button type="button" class="btn btn-danger btn-sm" onclick="admBorrarGasto(${g.id})">×</button></div>`;
      }).join('');
    }
    const pList = id('adm-pagos-list');
    if(pList){
      pList.innerHTML = !_admPagos.length ? '<div class="empty" style="padding:18px">Aún no hay ventas registradas. Se llenará automáticamente en la Fase 4 con Mercado Pago.</div>' : _admPagos.map(p => {
        const f = new Date(p.creado_en).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' });
        return `<div class="adm-row-card"><div><div style="font-size:12.5px;font-weight:700">${p.email}</div><div style="font-size:11px;color:var(--text3)">${f} · ${p.plan.toUpperCase()} (${p.periodo})</div></div><div style="text-align:right"><div style="font-size:13px;font-weight:800;color:var(--green);font-family:var(--mono)">+${mxn(p.monto_mxn)}</div><span class="badge ${p.estado==='aprobado'?'g':'a'}">${p.estado}</span></div></div>`;
      }).join('');
    }
  }

  window.admAgregarGasto = async function(){
    const concepto = (id('adm-g-concepto')?.value || '').trim(), monto = parseFloat(id('adm-g-monto')?.value) || 0, frecuencia = id('adm-g-freq')?.value || 'mensual';
    if(!concepto || monto <= 0){ alert('Ingresa concepto y monto válido.'); return; }
    const { error } = await supa.from('admin_gastos').insert({ concepto, monto, frecuencia });
    if(error){ alert('Error: ' + error.message); return; }
    id('adm-g-concepto').value = ''; id('adm-g-monto').value = '';
    await admCargarTodo();
  };
  window.admBorrarGasto = async function(gid){ if(confirm('¿Eliminar este gasto?')){ await supa.from('admin_gastos').delete().eq('id', gid); await admCargarTodo(); } };

  // ── 3. USUARIOS (CON FECHA DE CREACIÓN, ACTIVIDAD Y SESIONES) ──
  function _fmtHace(iso){
    if(!iso) return 'Sin actividad';
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if(mins < 60) return mins <= 2 ? 'Ahora mismo' : `Hace ${mins} min`;
    const hrs = Math.floor(mins / 60);
    if(hrs < 24) return `Hoy (hace ${hrs}h)`;
    const dias = Math.floor(hrs / 24);
    if(dias === 1) return 'Ayer';
    return `Hace ${dias} días`;
  }

  window.admRenderUsuarios = function(){
    const el = id('adm-clientes-list'); if(!el) return;
    const q = (id('adm-usr-search')?.value || '').trim().toLowerCase();
    const fPlan = id('adm-usr-plan-filter')?.value || 'todos';
    const clientes = _admPerfiles.filter(u => u.rol === 'user').filter(u => {
      const esPro = u.plan === 'pro' || u.plan_vitalicio;
      if(fPlan === 'pro' && !esPro) return false;
      if(fPlan === 'free' && esPro) return false;
      if(!q) return true;
      return (u.email||'').toLowerCase().includes(q) || (u.nombre||'').toLowerCase().includes(q) || (u.apellido||'').toLowerCase().includes(q);
    });
    if(!clientes.length){ el.innerHTML = '<div class="empty">Sin clientes encontrados.</div>'; return; }
    el.innerHTML = clientes.map(u => {
      const esPro = u.plan === 'pro' || u.plan_vitalicio;
      const planBadge = u.plan_vitalicio ? '<span class="badge g">PRO VITALICIO</span>' : (esPro ? `<span class="badge g">PRO${u.plan_vence_el?' · hasta '+new Date(u.plan_vence_el).toLocaleDateString('es-MX'):''}</span>` : '<span class="badge b">FREE</span>');
      const activo = u.activo !== false;
      const fCrea = u.created_at ? new Date(u.created_at).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' }) : '—';
      const sesiones = u.total_sesiones || 0;
      const ultAct = _fmtHace(u.ultima_actividad);
      return `<div class="adm-row-card">
        <div style="flex:1;min-width:230px">
          <div style="font-size:13.5px;font-weight:700">${(u.nombre||'')+' '+(u.apellido||'')} ${planBadge} ${activo?'':'<span class="badge r">SUSPENDIDO</span>'}</div>
          <div style="font-size:11.5px;color:var(--text2);margin-top:2px">${u.email||'—'}${u.telefono?' · Tel: '+u.telefono:''}</div>
          <div style="font-size:11px;color:var(--text3);margin-top:4px;display:flex;gap:12px;flex-wrap:wrap">
            <span>Registro: <strong style="color:var(--text2)">${fCrea}</strong></span>
            <span>Último uso: <strong style="color:var(--text2)">${ultAct}</strong></span>
            <span>Sesiones: <strong style="color:var(--text2)">${sesiones}</strong></span>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-g btn-sm" onclick="admSetPlan('${u.id}','free',false)">Free</button>
          <button type="button" class="btn btn-success btn-sm" onclick="admSetPlan('${u.id}','pro',false)">Pro 30d</button>
          <button type="button" class="btn btn-p btn-sm" onclick="admSetPlan('${u.id}','pro',true)">Pro Vitalicio</button>
          <button type="button" class="btn btn-g btn-sm" onclick="admEnviarResetPass('${(u.email||'').replace(/'/g,'')}')">Reset Pass</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="admToggleActivo('${u.id}',${!activo})">${activo?'Suspender':'Reactivar'}</button>
        </div>
      </div>`;
    }).join('');
  };
  window.admSetPlan = async function(uid, plan, vitalicio){
    const payload = { plan, plan_vitalicio: !!vitalicio, plan_vence_el: null };
    if(plan === 'pro' && !vitalicio){ const d = new Date(); d.setDate(d.getDate() + 30); payload.plan_vence_el = d.toISOString(); }
    const { error } = await supa.from('perfiles').update(payload).eq('id', uid);
    if(error){ alert('Error: ' + error.message); return; }
    await admCargarTodo();
  };
  window.admToggleActivo = async function(uid, nuevoEstado){ const { error } = await supa.from('perfiles').update({ activo: nuevoEstado }).eq('id', uid); if(error) alert(error.message); else await admCargarTodo(); };
  window.admEnviarResetPass = async function(email){ if(email && confirm(`¿Enviar correo de restablecimiento a ${email}?`)){ const { error } = await supa.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin }); alert(error ? error.message : '✅ Enviado a ' + email); } };

  // ── 4. EQUIPO / ADMINS ──────────────────────────────────
  function admRenderEquipo(){
    const el = id('adm-equipo-list'); if(!el) return;
    const equipo = _admPerfiles.filter(u => u.rol === 'superadmin' || u.rol === 'admin');
    el.innerHTML = equipo.map(u => {
      const esSup = u.rol === 'superadmin';
      const fCrea = u.created_at ? new Date(u.created_at).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' }) : '—';
      return `<div class="adm-row-card"><div><div style="font-size:13px;font-weight:700">${(u.nombre||'')+' '+(u.apellido||'')} <span class="badge ${esSup?'a':'p'}">${u.rol.toUpperCase()}</span> <span class="badge g">PRO VITALICIO</span></div><div style="font-size:11.5px;color:var(--text2)">${u.email||'—'} · Alta: ${fCrea}</div></div><div>${(!esSup && _esSuperadmin()) ? `<button type="button" class="btn btn-danger btn-sm" onclick="admQuitarAdmin('${u.id}')">Quitar Admin</button>` : '<span style="font-size:11px;color:var(--text3)">Protegido</span>'}</div></div>`;
    }).join('');
  }
  window.admPromoverAdmin = async function(){
    if(!_esSuperadmin()) return;
    const email = (id('adm-promote-email')?.value || '').trim().toLowerCase();
    const target = _admPerfiles.find(u => (u.email||'').toLowerCase() === email);
    if(!target){ alert('Ese usuario aún no está registrado en Woltrol.'); return; }
    const { error } = await supa.from('perfiles').update({ rol: 'admin', plan: 'pro', plan_vitalicio: true }).eq('id', target.id);
    if(error){ alert(error.message); return; }
    id('adm-promote-email').value = ''; await admCargarTodo(); alert('✅ Promovido a Admin.');
  };
  window.admQuitarAdmin = async function(uid){ if(_esSuperadmin() && confirm('¿Quitar permisos de Admin?')){ await supa.from('perfiles').update({ rol: 'user', plan: 'free', plan_vitalicio: false }).eq('id', uid); await admCargarTodo(); } };

  // ── 5. PRECIOS (LECTURA + EDITAR) Y PROMOS (MODAL) ─────
  window.admToggleEditPrecios = function(editar){
    if(id('adm-precios-view')) id('adm-precios-view').style.display = editar ? 'none' : 'grid';
    if(id('adm-precios-edit')) id('adm-precios-edit').style.display = editar ? 'block' : 'none';
    if(id('adm-btn-edit-precios')) id('adm-btn-edit-precios').style.display = editar ? 'none' : '';
    if(editar) admCalcAhorroAnual();
  };

  window.admCalcAhorroAnual = function(){
    const m = parseFloat(id('adm-p-mes')?.value) || 0, a = parseFloat(id('adm-p-anio')?.value) || 0, lbl = id('adm-p-ahorro-lbl');
    if(!lbl) return;
    if(m <= 0 || a <= 0){ lbl.textContent = 'Ingresa ambos precios para calcular el ahorro.'; return; }
    const doce = m * 12, ahorro = Math.max(0, doce - a), pct = doce > 0 ? Math.round((ahorro / doce) * 100) : 0;
    lbl.innerHTML = `12 meses normales: <strong>${mxn(doce)}</strong> · Ahorro con anual: <strong style="color:var(--green)">${mxn(ahorro)} (${pct}% OFF)</strong>`;
  };

  window.admAbrirModalPromo = function(){
    if(id('adm-pr-titulo')) id('adm-pr-titulo').value = '';
    if(id('adm-pr-valor')) id('adm-pr-valor').value = '';
    if(id('adm-pr-dur')) id('adm-pr-dur').value = '1';
    if(id('adm-pr-vig')) id('adm-pr-vig').value = '';
    if(id('adm-pr-btxt')) id('adm-pr-btxt').value = '';
    if(id('adm-pr-audiencia')) id('adm-pr-audiencia').value = 'todos_free';
    if(id('adm-pr-users-wrap')) id('adm-pr-users-wrap').style.display = 'none';
    if(id('adm-pr-preview')) id('adm-pr-preview').style.display = 'none';
    _promoSelectedIds.clear();
    admSetPromoTipo('porcentaje');
    openModal('m-adm-promo');
  };

  window.admSetVigenciaRapida = function(preset){
    const inp = id('adm-pr-vig'); if(!inp) return;
    if(preset === 'none'){ inp.value = ''; return; }
    const d = new Date();
    if(preset === '7d') d.setDate(d.getDate() + 7);
    else if(preset === '30d') d.setMonth(d.getMonth() + 1);
    else if(preset === '3m') d.setMonth(d.getMonth() + 3);
    // 'hoy' mantiene fecha de hoy
    const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
    inp.value = `${y}-${m}-${day}`;
  };

  window.admSetPromoTipo = function(tipo){
    setSeg('adm-pr-tipo', tipo);
    const lbl = id('adm-pr-val-lbl'), inp = id('adm-pr-valor'), durWrap = id('adm-pr-dur-wrap');
    if(tipo === 'porcentaje'){
      if(lbl) lbl.textContent = 'Porcentaje de descuento (%)';
      if(inp) inp.placeholder = 'Ej. 50';
      if(durWrap) durWrap.style.display = '';
    } else if(tipo === 'fijo_meses'){
      if(lbl) lbl.textContent = 'Precio final fijo ($ MXN / mes)';
      if(inp) inp.placeholder = 'Ej. 29';
      if(durWrap) durWrap.style.display = '';
    } else {
      if(lbl) lbl.textContent = 'Cantidad de meses gratis';
      if(inp) inp.placeholder = 'Ej. 1';
      if(durWrap) durWrap.style.display = 'none';
    }
    admUpdatePromoPreview();
  };

  window.admUpdatePromoPreview = function(){
    const tipo = id('adm-pr-tipo')?.value || 'porcentaje';
    const val = parseFloat(id('adm-pr-valor')?.value) || 0;
    const dur = parseInt(id('adm-pr-dur')?.value) || 1;
    const prev = id('adm-pr-preview'); if(!prev) return;
    if(val <= 0){ prev.style.display = 'none'; return; }
    const baseMes = parseFloat(_admPrecios.precio_mensual || 49);
    prev.style.display = 'block';
    if(tipo === 'porcentaje'){
      const finalP = Math.max(0, baseMes * (1 - val / 100));
      prev.innerHTML = `El usuario pagará <strong>${mxn(finalP)}/mes</strong> (${val}% OFF sobre ${mxn(baseMes)}) durante ${dur} mes(es).`;
    } else if(tipo === 'fijo_meses'){
      prev.innerHTML = `El usuario pagará exactamente <strong>${mxn(val)}/mes</strong> (en lugar de ${mxn(baseMes)}) durante ${dur} mes(es).`;
    } else {
      prev.innerHTML = `El usuario recibirá <strong>${val} mes(es) gratis</strong> de Woltrol Pro.`;
    }
  };

  window.admOnAudienciaChange = function(){
    const aud = id('adm-pr-audiencia')?.value || 'todos_free';
    if(id('adm-pr-users-wrap')) id('adm-pr-users-wrap').style.display = (aud === 'especificos') ? 'block' : 'none';
    if(aud === 'especificos') admRenderPromoUserPicker();
  };

  window.admRenderPromoUserPicker = function(){
    const box = id('adm-pr-users-picker'); if(!box) return;
    const q = (id('adm-pr-user-filter')?.value || '').trim().toLowerCase();
    const clientes = _admPerfiles.filter(u => u.rol === 'user').filter(u => !q || (u.email||'').toLowerCase().includes(q) || (u.nombre||'').toLowerCase().includes(q));
    if(!clientes.length){ box.innerHTML = '<div style="font-size:11.5px;color:var(--text3)">No hay clientes registrados.</div>'; return; }
    box.innerHTML = clientes.map(u => {
      const chk = _promoSelectedIds.has(u.id) ? 'checked' : '';
      return `<label class="cfg-check" style="padding:5px 8px;font-size:11.5px"><input type="checkbox" ${chk} onchange="admTogglePromoUser('${u.id}',this.checked)"><span><strong>${u.nombre||u.email}</strong> <span style="color:var(--text3)">(${u.email}) · ${(u.plan||'free').toUpperCase()}</span></span></label>`;
    }).join('');
  };
  window.admTogglePromoUser = function(uid, checked){ if(checked) _promoSelectedIds.add(uid); else _promoSelectedIds.delete(uid); };

  function _audLabel(pr){
    const a = pr.audiencia || 'todos_free';
    if(a === 'todos_free') return 'Todos los FREE';
    if(a === 'todos_pro') return 'Solo PRO';
    if(a === 'todos_clientes') return 'Todos los clientes';
    if(a === 'especificos') return `${Array.isArray(pr.usuarios_objetivo) ? pr.usuarios_objetivo.length : 0} usuario(s) específico(s)`;
    return a;
  }
  function _descLabel(pr){
    if(pr.tipo === 'porcentaje') return `${pr.valor}% OFF (${pr.duracion_meses} mes/es)`;
    if(pr.tipo === 'fijo_meses') return `Precio final ${mxn(pr.valor)}/mes (${pr.duracion_meses} mes/es)`;
    if(pr.tipo === 'meses_gratis') return `${pr.valor} mes(es) gratis`;
    return `${pr.tipo}: ${pr.valor}`;
  }

  function admRenderPreciosYPromos(){
    const pm = parseFloat(_admPrecios.precio_mensual || 49);
    const pa = parseFloat(_admPrecios.precio_anual || 449);
    const doce = pm * 12, ahorro = Math.max(0, doce - pa), pct = doce > 0 ? Math.round((ahorro / doce) * 100) : 0;

    if(id('adm-pv-mes')) id('adm-pv-mes').textContent = mxn(pm);
    if(id('adm-pv-anio')) id('adm-pv-anio').textContent = mxn(pa);
    if(id('adm-pv-ahorro')) id('adm-pv-ahorro').textContent = `Ahorras ${mxn(ahorro)} (${pct}% OFF vs mensual)`;
    if(id('adm-p-mes')) id('adm-p-mes').value = pm;
    if(id('adm-p-anio')) id('adm-p-anio').value = pa;
    admToggleEditPrecios(false);

    const list = id('adm-promos-list'); if(!list) return;
    if(!_admPromos.length){ list.innerHTML = '<div class="empty" style="padding:18px">Sin promociones creadas aún. Usa <strong>+ Nueva promoción</strong> para lanzar tu primera oferta.</div>'; return; }
    const ahora = new Date();
    list.innerHTML = _admPromos.map(pr => {
      const caducada = pr.vigencia_hasta && new Date(pr.vigencia_hasta) < ahora;
      return `<div class="adm-row-card">
        <div style="flex:1;min-width:200px">
          <div style="font-size:13px;font-weight:700">${pr.titulo} ${caducada?'<span class="badge r">CADUCADA</span>':(pr.activo?'<span class="badge g">ACTIVA</span>':'<span class="badge a">PAUSADA</span>')}</div>
          <div style="font-size:11.5px;color:var(--text2);margin-top:2px">${_descLabel(pr)} · Para: <strong>${_audLabel(pr)}</strong>${pr.vigencia_hasta?' · Vigente hasta: '+new Date(pr.vigencia_hasta).toLocaleDateString('es-MX'):' · Sin caducidad'}</div>
          ${pr.mostrar_banner?`<div style="font-size:11px;color:var(--blue);margin-top:2px">Banner: "${pr.texto_banner||pr.titulo}"</div>`:''}
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" class="btn btn-g btn-sm" onclick="admTogglePromo(${pr.id},${!pr.activo})">${pr.activo?'Pausar':'Activar'}</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="admBorrarPromo(${pr.id})">×</button>
        </div>
      </div>`;
    }).join('');
  }

  window.admGuardarPrecios = async function(){
    const precio_mensual = parseFloat(id('adm-p-mes')?.value) || 0, precio_anual = parseFloat(id('adm-p-anio')?.value) || 0;
    if(precio_mensual <= 0 || precio_anual <= 0){ alert('Ingresa precios válidos.'); return; }
    const { error } = await supa.from('admin_config_precios').upsert({ id: 1, precio_mensual, precio_anual, actualizado_en: new Date().toISOString() });
    if(error){ alert(error.message); return; }
    await admCargarTodo();
  };

  window.admCrearPromocion = async function(){
    const titulo = (id('adm-pr-titulo')?.value || '').trim();
    const tipo = id('adm-pr-tipo')?.value || 'porcentaje';
    const valor = parseFloat(id('adm-pr-valor')?.value) || 0;
    const duracion_meses = tipo === 'meses_gratis' ? Math.max(1, Math.round(valor)) : (parseInt(id('adm-pr-dur')?.value) || 1);
    const audiencia = id('adm-pr-audiencia')?.value || 'todos_free';
    const usuarios_objetivo = audiencia === 'especificos' ? Array.from(_promoSelectedIds) : [];
    const vigRaw = id('adm-pr-vig')?.value || '';
    const vigencia_hasta = vigRaw ? new Date(vigRaw + 'T23:59:59').toISOString() : null;
    const mostrar_banner = !!(id('adm-pr-banner')?.checked);
    const texto_banner = (id('adm-pr-btxt')?.value || '').trim();

    if(!titulo){ alert('Escribe un nombre para la oferta.'); return; }
    if(valor <= 0){ alert('Ingresa un valor mayor a 0.'); return; }
    if(audiencia === 'especificos' && !usuarios_objetivo.length){ alert('Selecciona al menos 1 usuario de la lista.'); return; }

    const { error } = await supa.from('admin_promociones').insert({
      codigo: null, titulo, tipo, valor, duracion_meses,
      audiencia, usuarios_objetivo, vigencia_hasta, mostrar_banner, texto_banner, activo: true
    });
    if(error){ alert('Error: ' + error.message); return; }
    closeModal('m-adm-promo');
    await admCargarTodo();
  };

  window.admTogglePromo = async function(pid, activo){ await supa.from('admin_promociones').update({ activo }).eq('id', pid); await admCargarTodo(); };
  window.admBorrarPromo = async function(pid){ if(confirm('¿Eliminar esta oferta?')){ await supa.from('admin_promociones').delete().eq('id', pid); await admCargarTodo(); } };

  // ── 6. SOPORTE ──────────────────────────────────────────
  window.admRenderSoporte = function(){
    const el = id('adm-soporte-list'), badge = id('adm-sup-badge');
    const abiertos = _admTickets.filter(t => t.estado === 'abierto').length;
    if(badge){ badge.textContent = String(abiertos); badge.style.display = abiertos > 0 ? 'inline-block' : 'none'; }
    if(!el) return;
    const filtro = id('adm-sup-filtro')?.value || 'todos';
    let lista = [..._admTickets];
    if(filtro === 'abierto' || filtro === 'resuelto') lista = lista.filter(t => t.estado === filtro);
    else if(filtro === 'PRO' || filtro === 'FREE') lista = lista.filter(t => (t.plan_usuario || 'FREE') === filtro);
    lista.sort((a, b) => ((a.plan_usuario === 'PRO' && a.estado === 'abierto') ? 0 : 1) - ((b.plan_usuario === 'PRO' && b.estado === 'abierto') ? 0 : 1));
    if(!lista.length){ el.innerHTML = '<div class="empty" style="padding:18px">Sin tickets en esta vista.</div>'; return; }
    el.innerHTML = lista.map(t => {
      const esPro = (t.plan_usuario || 'FREE') === 'PRO', estCls = t.estado === 'resuelto' ? 'g' : (t.estado === 'respondido' ? 'b' : 'a');
      const fecha = new Date(t.creado_en).toLocaleDateString('es-MX', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
      return `<div class="ticket-card" style="border-left:3px solid ${esPro?'var(--green)':'var(--blue)'}"><div class="ticket-hdr"><div class="ticket-subj">${t.asunto} <span class="badge ${esPro?'g':'b'}">${t.plan_usuario||'FREE'}</span></div><span class="badge ${estCls}">${t.estado.toUpperCase()}</span></div><div style="font-size:11px;color:var(--text3);margin-bottom:6px">${t.nombre||''} (${t.email}) · ${t.dispositivo||'Web'} · ${t.version_app||''} · ${fecha}</div><div class="ticket-body">${t.mensaje}</div>${t.respuesta_admin?`<div class="ticket-reply"><strong>Tu respuesta:</strong> ${t.respuesta_admin}</div>`:''}<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><button type="button" class="btn btn-p btn-sm" onclick="admResponderTicket(${t.id})">Responder</button>${t.estado!=='resuelto'?`<button type="button" class="btn btn-success btn-sm" onclick="admEstadoTicket(${t.id},'resuelto')">Marcar resuelto</button>`:''}<button type="button" class="btn btn-danger btn-sm" onclick="admBorrarTicket(${t.id})">Eliminar</button></div></div>`;
    }).join('');
  };
  window.admResponderTicket = async function(tid){ const resp = prompt('Escribe tu respuesta:'); if(resp && resp.trim()){ await supa.from('soporte_tickets').update({ respuesta_admin: resp.trim(), estado: 'respondido', actualizado_en: new Date().toISOString() }).eq('id', tid); await admCargarTodo(); } };
  window.admEstadoTicket = async function(tid, estado){ await supa.from('soporte_tickets').update({ estado, actualizado_en: new Date().toISOString() }).eq('id', tid); await admCargarTodo(); };
  window.admBorrarTicket = async function(tid){ if(confirm('¿Eliminar este ticket?')){ await supa.from('soporte_tickets').delete().eq('id', tid); await admCargarTodo(); } };

  // ── OFERTAS DIRECTAS VISIBLES PARA EL USUARIO ───────────
  function _promoAplicaAUsuario(pr){
    if(!CURRENT_USER || CURRENT_USER.rol !== 'user') return false;
    if(pr.vigencia_hasta && new Date(pr.vigencia_hasta) < new Date()) return false;
    const esPro = CURRENT_USER.plan === 'pro' || CURRENT_USER.plan_vitalicio;
    const aud = pr.audiencia || 'todos_free';
    if(aud === 'todos_free') return !esPro;
    if(aud === 'todos_pro') return esPro;
    if(aud === 'todos_clientes') return true;
    if(aud === 'especificos') return Array.isArray(pr.usuarios_objetivo) && pr.usuarios_objetivo.includes(CURRENT_USER.auth_id);
    return false;
  }

  window.cargarBannerPromoUsuario = async function(){
    const bar = id('woltrol-promo-banner'), txt = id('woltrol-promo-txt');
    if(!bar || !txt || !CURRENT_USER || CURRENT_USER.rol !== 'user'){ if(bar) bar.style.display='none'; return; }
    try {
      const { data } = await supa.from('admin_promociones').select('*').eq('activo', true).eq('mostrar_banner', true).order('creado_en', { ascending: false }).limit(10);
      const vigente = (data || []).find(_promoAplicaAUsuario);
      if(vigente){
        txt.innerHTML = `<strong>${vigente.titulo}:</strong> ${vigente.texto_banner || _descLabel(vigente)}`;
        bar.style.display = 'flex';
      } else {
        bar.style.display = 'none';
      }
    } catch(_){}
  };

  window.cargarOfertasPerfilUsuario = async function(){
    const box = id('perfil-ofertas-list');
    if(!box || !CURRENT_USER) return;
    if(CURRENT_USER.rol !== 'user'){
      box.innerHTML = '<div style="font-size:12px;color:var(--text3)">Las cuentas de administración ya tienen Pro vitalicio.</div>';
      return;
    }
    try {
      const { data } = await supa.from('admin_promociones').select('*').eq('activo', true).order('creado_en', { ascending: false }).limit(10);
      const mias = (data || []).filter(_promoAplicaAUsuario);
      if(!mias.length){ box.innerHTML = '<div style="font-size:12px;color:var(--text3)">No tienes ofertas activas en este momento.</div>'; return; }
      box.innerHTML = mias.map(pr => `<div class="adm-row-card" style="margin-bottom:6px"><div><div style="font-size:13px;font-weight:700;color:var(--green)">${pr.titulo}</div><div style="font-size:11.5px;color:var(--text2)">${_descLabel(pr)}${pr.vigencia_hasta?' · Válida hasta '+new Date(pr.vigencia_hasta).toLocaleDateString('es-MX'):''}</div></div><button type="button" class="btn btn-p btn-sm" onclick="alert('Esta oferta se aplicará automáticamente al pagar en la Fase 4 (Mercado Pago).')">Aceptar oferta</button></div>`).join('');
    } catch(_){}
  };

})();
