// ═══════════════════════════════════════════════════════
// WOLTROL — FASE 4 v8.0: ADMIN + MERCADO PAGO + REFERIDOS + EX-COLABORADORES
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
  let _usrFilter = 'todos';
  let _eqFilter = 'todos';
  let _modalUserId = null;
  let _bajaAdminId = null;
  let _admRefCfg = { activo: true, dias_regalo_invitador: 15, dias_regalo_invitado: 7, requiere_pago_pro: true };

  const TAB_TITLES = {
    resumen: 'Dashboard General',
    finanzas: 'Gastos Propios y Ventas',
    usuarios: 'Directorio de Usuarios',
    equipo: 'Equipo de Administración',
    precios: 'Precios y Promociones',
    soporte: 'Bandeja de Soporte'
  };

  function _esAdmin(){ return CURRENT_USER && (CURRENT_USER.rol === 'superadmin' || CURRENT_USER.rol === 'admin'); }
  function _esSuperadmin(){ return CURRENT_USER && CURRENT_USER.rol === 'superadmin'; }

  // ── TRACKING DE ACTIVIDAD Y SECCIONES ───────────────────
  let _sessionTracked = false;
  window.registrarActividadUsuario = function(seccion, esInicio=false){
    if(!CURRENT_USER || CURRENT_USER.rol !== 'user') return;
    const incSesion = esInicio && !_sessionTracked;
    if(incSesion) _sessionTracked = true;
    supa.rpc('registrar_actividad_app', {
      p_seccion: seccion || 'principal',
      p_es_sesion: incSesion
    }).then(()=>{}).catch(()=>{});
  };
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
    if(id('adm-btn-add-admin')) id('adm-btn-add-admin').style.display = _esSuperadmin() ? '' : 'none';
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
    const mainEl = document.querySelector('.adm-main');
    if(mainEl) mainEl.scrollTop = 0;
  };

  async function admCargarTodo(){
    try {
      // Sin .order('created_at') en perfiles para evitar fallos si la columna es creado_en
      const [pRes, gRes, pgRes, prRes, precRes, tRes, refRes] = await Promise.all([
        supa.from('perfiles').select('*'),
        supa.from('admin_gastos').select('*').order('creado_en', { ascending: false }),
        supa.from('pagos_historial').select('*').order('creado_en', { ascending: false }).limit(50),
        supa.from('admin_promociones').select('*').order('creado_en', { ascending: false }),
        supa.from('admin_config_precios').select('*').eq('id', 1).maybeSingle(),
        supa.from('soporte_tickets').select('*').order('creado_en', { ascending: false }).limit(100),
        supa.from('admin_referidos_config').select('*').eq('id', 1).maybeSingle()
      ]);
      if(refRes && refRes.data) _admRefCfg = refRes.data;
      if(pRes.error) console.warn('perfiles error:', pRes.error);
      _admPerfiles = (pRes.data || []).sort((a, b) => {
        const da = new Date(a.creado_en || a.created_at || 0).getTime();
        const db = new Date(b.creado_en || b.created_at || 0).getTime();
        return db - da;
      });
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

  // Equivalente mensual automático (quincenal = x2, semanal = x4.33, anual = /12)
  function _gastoMensualEq(g){
    const m = parseFloat(g.monto || 0);
    if(g.frecuencia === 'semanal') return m * 4.3333;
    if(g.frecuencia === 'quincenal') return m * 2;
    if(g.frecuencia === 'anual') return m / 12;
    if(g.frecuencia === 'unico'){
      const ahora = new Date(), d = new Date(g.creado_en);
      return (d.getMonth() === ahora.getMonth() && d.getFullYear() === ahora.getFullYear()) ? m : 0;
    }
    return m; // mensual
  }

  function _calcIngresosYGastosMes(){
    const ahora = new Date(), mesAct = ahora.getMonth(), anioAct = ahora.getFullYear();
    const pagosMes = _admPagos.filter(p => p.estado === 'aprobado' && new Date(p.creado_en).getMonth() === mesAct && new Date(p.creado_en).getFullYear() === anioAct);
    const ingMes = pagosMes.reduce((a, p) => a + parseFloat(p.monto_mxn || 0), 0);
    const gasMes = _admGastos.filter(g => g.activo !== false).reduce((a, g) => a + _gastoMensualEq(g), 0);
    return { pagosMes, ingMes, gasMes, neta: ingMes - gasMes };
  }

  function _tipoPlan(u){
    if(u.plan_vitalicio || u.plan_origen === 'vitalicio') return 'vitalicio';
    if(u.plan === 'pro') return (u.plan_origen === 'cortesia') ? 'cortesia' : 'pago';
    return 'free';
  }

  // ── 1. DASHBOARD ANALÍTICO ──────────────────────────────
  function admRenderDashboard(){
    const { pagosMes, ingMes, gasMes, neta } = _calcIngresosYGastosMes();
    const clientes = _admPerfiles.filter(u => u.rol === 'user' && !u.baja_permanente);
    const total = clientes.length;
    let nPaga = 0, nCort = 0, nVit = 0, nFree = 0;
    clientes.forEach(u => {
      const t = _tipoPlan(u);
      if(t === 'pago') nPaga++;
      else if(t === 'cortesia') nCort++;
      else if(t === 'vitalicio') nVit++;
      else nFree++;
    });
    const nProTot = nPaga + nCort + nVit;

    const ahora = Date.now(), d1 = 86400000;
    let cHoy = 0, cSem = 0, cMes = 0, cInact = 0;
    clientes.forEach(u => {
      if(!u.ultima_actividad){ cInact++; return; }
      const diff = ahora - new Date(u.ultima_actividad).getTime();
      if(diff <= d1) cHoy++;
      else if(diff <= 7 * d1) cSem++;
      else if(diff <= 30 * d1) cMes++;
      else cInact++;
    });

    if(id('adm-kpi-usr')) id('adm-kpi-usr').textContent = String(total);
    if(id('adm-kpi-usr-sub')) id('adm-kpi-usr-sub').textContent = `${nFree} Free · ${nPaga} Pro · ${nCort} Cortesía`;
    if(id('adm-kpi-hoy')) id('adm-kpi-hoy').textContent = String(cHoy);
    if(id('adm-kpi-sem-sub')) id('adm-kpi-sem-sub').textContent = `${cHoy + cSem} en los últimos 7 días`;
    if(id('adm-kpi-ing')) id('adm-kpi-ing').textContent = mxn(ingMes);
    if(id('adm-kpi-ing-sub')) id('adm-kpi-ing-sub').textContent = `${pagosMes.length} pago(s) este mes`;
    if(id('adm-kpi-net')){
      id('adm-kpi-net').textContent = (neta < 0 ? '-' : '') + mxn(neta);
      id('adm-kpi-net').className = 'adm-kpi-v ' + (neta >= 0 ? 'g' : 'r');
    }
    if(id('adm-kpi-gas-sub')) id('adm-kpi-gas-sub').textContent = `Gastos: ${mxn(gasMes)}/mes`;

    // Gráfica Donut (Paga + Cortesía/Vitalicio + Free)
    const donut = id('adm-donut-plans');
    const degPaga = total > 0 ? Math.round((nPaga / total) * 360) : 0;
    const degCort = total > 0 ? Math.round(((nCort + nVit) / total) * 360) : 0;
    if(donut){
      donut.style.background = total > 0
        ? `conic-gradient(#6366F1 0deg ${degPaga}deg, #F59E0B ${degPaga}deg ${degPaga + degCort}deg, #334155 ${degPaga + degCort}deg 360deg)`
        : `conic-gradient(var(--bg4) 0deg 360deg)`;
    }
    if(id('adm-donut-total')) id('adm-donut-total').textContent = String(total);
    if(id('adm-donut-legend')){
      const pPaga = total ? Math.round((nPaga/total)*100) : 0;
      const pCort = total ? Math.round(((nCort+nVit)/total)*100) : 0;
      const pFree = total ? Math.max(0, 100 - pPaga - pCort) : 0;
      id('adm-donut-legend').innerHTML = `
        <div class="adm-leg-row"><div class="adm-leg-left"><span class="adm-leg-dot" style="background:#6366F1"></span><span>Pro de Paga</span></div><strong style="font-family:var(--mono)">${nPaga} (${pPaga}%)</strong></div>
        <div class="adm-leg-row"><div class="adm-leg-left"><span class="adm-leg-dot" style="background:#F59E0B"></span><span>Cortesía / Vitalicio</span></div><strong style="font-family:var(--mono)">${nCort+nVit} (${pCort}%)</strong></div>
        <div class="adm-leg-row"><div class="adm-leg-left"><span class="adm-leg-dot" style="background:#475569"></span><span>Plan Free</span></div><strong style="font-family:var(--mono)">${nFree} (${pFree}%)</strong></div>`;
    }

    // Frecuencia de uso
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
        return `<div class="adm-bar-item"><div class="adm-bar-top"><span style="color:var(--text2)">${r.lbl}</span><strong style="font-family:var(--mono)">${r.val} (${pct}%)</strong></div><div class="adm-bar-track"><div class="adm-bar-fill" style="width:${pct}%;background:${r.col}"></div></div></div>`;
      }).join('');
    }

    // Secciones más consumidas
    const secBox = id('adm-sec-bars');
    if(secBox){
      const conteo = {};
      clientes.forEach(u => {
        const uso = u.secciones_uso || {};
        Object.keys(uso).forEach(k => { conteo[k] = (conteo[k] || 0) + (parseInt(uso[k]) || 0); });
      });
      const nombres = { principal:'Principal', compras:'Compras TDC', tdc:'Tarjetas (TDC)', msi:'MSI', servicios:'Servicios', deudas:'Deudas y Tandas', otros:'Otros Gastos', ahorro:'Ahorro', extras:'Extras', divisas:'Divisas (USD)' };
      const entries = Object.entries(conteo).sort((a, b) => b[1] - a[1]);
      if(!entries.length){
        secBox.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px 0">Aún no hay visitas registradas de clientes.</div>';
      } else {
        const maxV = Math.max(1, entries[0][1]), totV = entries.reduce((a, x) => a + x[1], 0);
        secBox.innerHTML = entries.map(([k, v]) => {
          const w = Math.round((v / maxV) * 100), pct = Math.round((v / totV) * 100);
          return `<div class="adm-bar-item"><div class="adm-bar-top"><span>${nombres[k] || k}</span><strong style="font-family:var(--mono)">${v} visitas (${pct}%)</strong></div><div class="adm-bar-track"><div class="adm-bar-fill" style="width:${w}%;background:var(--purple)"></div></div></div>`;
        }).join('');
      }
    }
  }

  // ── 2. GASTOS PROPIOS Y VENTAS ──────────────────────────
  function admRenderFinanzas(){
    const { ingMes, gasMes, neta } = _calcIngresosYGastosMes();
    if(id('adm-fin-ing')) id('adm-fin-ing').textContent = mxn(ingMes);
    if(id('adm-fin-gas')) id('adm-fin-gas').textContent = mxn(gasMes);
    if(id('adm-fin-net')){
      id('adm-fin-net').textContent = (neta < 0 ? '-' : '') + mxn(neta);
      id('adm-fin-net').className = 'adm-kpi-v ' + (neta >= 0 ? 'g' : 'r');
    }

    const freqLbls = { semanal:'Semanal', quincenal:'Quincenal', mensual:'Mensual', anual:'Anual', unico:'Pago único' };
    const gList = id('adm-gastos-list');
    if(gList){
      gList.innerHTML = !_admGastos.length ? '<div class="empty" style="padding:14px">Sin gastos registrados aún.</div>' : _admGastos.map(g => {
        const m = parseFloat(g.monto || 0), eq = _gastoMensualEq(g);
        const sub = (g.frecuencia === 'mensual' || g.frecuencia === 'unico') ? `${freqLbls[g.frecuencia]||g.frecuencia} · ${mxn(m)}` : `${freqLbls[g.frecuencia]||g.frecuencia} · ${mxn(m)} (≈ ${mxn(eq)}/mes)`;
        return `<div class="adm-row-card"><div><div style="font-size:13px;font-weight:700">${g.concepto}</div><div style="font-size:11px;color:var(--text3)">${sub}</div></div><button type="button" class="btn btn-danger btn-sm" onclick="admBorrarGasto(${g.id})">×</button></div>`;
      }).join('');
    }
    const pList = id('adm-pagos-list');
    if(pList){
      pList.innerHTML = !_admPagos.length ? '<div class="empty" style="padding:18px">Sin ventas registradas aún. Se llenará automáticamente en la Fase 4 con Mercado Pago.</div>' : _admPagos.map(p => {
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

  // ── 3. USUARIOS (CONTEOS + SUPER FILTROS + TABLA + MODAL GESTIONAR) ──
  function _fmtHace(iso){
    if(!iso) return 'Sin actividad';
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if(mins < 60) return mins <= 2 ? 'Ahora mismo' : `Hace ${mins} min`;
    const hrs = Math.floor(mins / 60);
    if(hrs < 24) return `Hoy (${hrs}h)`;
    const dias = Math.floor(hrs / 24);
    if(dias === 1) return 'Ayer';
    return `Hace ${dias}d`;
  }

  function _diasParaVencer(iso){
    if(!iso) return null;
    const hoy = new Date(); hoy.setHours(0,0,0,0);
    const v = new Date(iso); v.setHours(0,0,0,0);
    return Math.round((v - hoy) / 86400000);
  }

  window.admSetUserFilter = function(f){
    _usrFilter = f;
    document.querySelectorAll('#adm-usr-chips .adm-chip').forEach(b => b.classList.toggle('on', b.dataset.uf === f));
    admRenderUsuarios();
  };

  window.admRenderUsuarios = function(){
    const tbody = id('adm-clientes-tbody'); if(!tbody) return;
    const clientes = _admPerfiles.filter(u => u.rol === 'user' && !u.baja_permanente);
    const ahora = Date.now(), d7 = 7 * 86400000;

    // Conteos superiores
    const nPaga = clientes.filter(u => _tipoPlan(u) === 'pago').length;
    const nCort = clientes.filter(u => _tipoPlan(u) === 'cortesia').length;
    const nFree = clientes.filter(u => _tipoPlan(u) === 'free').length;
    const nVence7 = clientes.filter(u => {
      const d = _diasParaVencer(u.plan_vence_el);
      return d !== null && d >= 0 && d <= 7 && u.plan === 'pro' && !u.plan_vitalicio;
    }).length;
    if(id('adm-u-tot')) id('adm-u-tot').textContent = String(clientes.length);
    if(id('adm-u-paga')) id('adm-u-paga').textContent = String(nPaga);
    if(id('adm-u-cort')) id('adm-u-cort').textContent = String(nCort);
    if(id('adm-u-vence')) id('adm-u-vence').textContent = String(nVence7);
    if(id('adm-u-free')) id('adm-u-free').textContent = String(nFree);

    const q = (id('adm-usr-search')?.value || '').trim().toLowerCase();
    const filtrados = clientes.filter(u => {
      const t = _tipoPlan(u);
      const dv = _diasParaVencer(u.plan_vence_el);
      const activo = u.activo !== false;
      if(_usrFilter === 'pro_paga' && t !== 'pago') return false;
      if(_usrFilter === 'cortesia' && t !== 'cortesia') return false;
      if(_usrFilter === 'vitalicio' && t !== 'vitalicio') return false;
      if(_usrFilter === 'free' && t !== 'free') return false;
      if(_usrFilter === 'suspendido' && activo) return false;
      if(_usrFilter === 'vence_hoy' && !(dv === 0 && u.plan === 'pro' && !u.plan_vitalicio)) return false;
      if(_usrFilter === 'vence_semana' && !(dv !== null && dv >= 0 && dv <= 7 && u.plan === 'pro' && !u.plan_vitalicio)) return false;
      if(_usrFilter === 'renovados' && !(u.plan_renovado_el && (ahora - new Date(u.plan_renovado_el).getTime()) <= d7)) return false;
      if(!q) return true;
      return (u.email||'').toLowerCase().includes(q) || (u.nombre||'').toLowerCase().includes(q) || (u.apellido||'').toLowerCase().includes(q) || (u.telefono||'').toLowerCase().includes(q);
    });

    if(!filtrados.length){
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:24px">No hay clientes que coincidan con este filtro.</td></tr>';
      return;
    }

    tbody.innerHTML = filtrados.map(u => {
      const pi = getPlanBadgeInfo(u);
      const activo = u.activo !== false;
      const fCrea = (u.creado_en || u.created_at) ? new Date(u.creado_en || u.created_at).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' }) : '—';
      let venceTxt = '—';
      if(pi.tipo === 'vitalicio') venceTxt = '<span style="color:var(--amber)">Sin caducidad</span>';
      else if(u.plan_vence_el){
        const dv = _diasParaVencer(u.plan_vence_el);
        const fStr = new Date(u.plan_vence_el).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' });
        const col = dv <= 0 ? 'var(--red)' : (dv <= 7 ? 'var(--amber)' : 'var(--text2)');
        venceTxt = `<span style="color:${col}">${fStr}${dv===0?' (Hoy)':(dv>0&&dv<=7?` (${dv}d)`:'')}</span>`;
      }
      return `<tr>
        <td>
          <div style="font-weight:700;color:var(--text)">${((u.nombre||'')+' '+(u.apellido||'')).trim() || 'Sin nombre'} ${activo?'':'<span class="badge r">SUSPENDIDO</span>'}</div>
          <div style="font-size:11px;color:var(--text3)">${u.email||'—'}${u.telefono?' · '+u.telefono:''}</div>
        </td>
        <td><span class="${pi.cls}">${pi.lbl}</span></td>
        <td style="font-size:12px">${venceTxt}</td>
        <td style="font-size:12px;color:var(--text2)">${fCrea}</td>
        <td>
          <div style="font-size:12px;color:var(--text)">${_fmtHace(u.ultima_actividad)}</div>
          <div style="font-size:10.5px;color:var(--text3)">${u.total_sesiones||0} sesiones</div>
        </td>
        <td style="text-align:right"><button type="button" class="btn btn-g btn-sm" onclick="admAbrirModalUsuario('${u.id}')">Gestionar</button></td>
      </tr>`;
    }).join('');
  };

  window.admAbrirModalUsuario = function(uid){
    const u = _admPerfiles.find(x => x.id === uid); if(!u) return;
    _modalUserId = uid;
    const pi = getPlanBadgeInfo(u);
    if(id('adm-mu-name')) id('adm-mu-name').innerHTML = `${((u.nombre||'')+' '+(u.apellido||'')).trim() || u.email} <span class="${pi.cls}" style="margin-left:6px">${pi.lbl}</span>`;
    if(id('adm-mu-sub')) id('adm-mu-sub').textContent = u.email || '';
    const btnSusp = id('adm-mu-btn-susp');
    if(btnSusp) btnSusp.textContent = (u.activo !== false) ? 'Suspender cuenta' : 'Reactivar cuenta';
    openModal('m-adm-user');
  };

  window.admAplicarCortesia = async function(){
    if(!_modalUserId) return;
    const dur = id('adm-mu-cort-dur')?.value || '1m';
    const d = new Date();
    if(dur === '7d') d.setDate(d.getDate() + 7);
    else if(dur === '15d') d.setDate(d.getDate() + 15);
    else if(dur === '1m') d.setMonth(d.getMonth() + 1);
    else if(dur === '2m') d.setMonth(d.getMonth() + 2);
    else if(dur === '3m') d.setMonth(d.getMonth() + 3);
    else if(dur === '6m') d.setMonth(d.getMonth() + 6);
    else if(dur === '1y') d.setFullYear(d.getFullYear() + 1);
    const { error } = await supa.from('perfiles').update({
      plan: 'pro', plan_origen: 'cortesia', plan_vitalicio: false,
      plan_vence_el: d.toISOString(), plan_renovado_el: new Date().toISOString()
    }).eq('id', _modalUserId);
    if(error){ alert('Error: ' + error.message); return; }
    closeModal('m-adm-user'); await admCargarTodo();
  };

  window.admAplicarPlanModal = async function(modo){
    if(!_modalUserId) return;
    let payload = {};
    if(modo === 'free'){
      payload = { plan: 'free', plan_origen: 'free', plan_vitalicio: false, plan_vence_el: null };
    } else if(modo === 'pro_paga'){
      const d = new Date(); d.setDate(d.getDate() + 30);
      payload = { plan: 'pro', plan_origen: 'pago', plan_vitalicio: false, plan_vence_el: d.toISOString(), plan_renovado_el: new Date().toISOString() };
    } else {
      payload = { plan: 'pro', plan_origen: 'vitalicio', plan_vitalicio: true, plan_vence_el: null, plan_renovado_el: new Date().toISOString() };
    }
    const { error } = await supa.from('perfiles').update(payload).eq('id', _modalUserId);
    if(error){ alert('Error: ' + error.message); return; }
    closeModal('m-adm-user'); await admCargarTodo();
  };

  window.admResetPassModal = async function(){
    const u = _admPerfiles.find(x => x.id === _modalUserId);
    if(!u || !u.email) return;
    if(!confirm(`¿Enviar correo de restablecimiento de contraseña a ${u.email}?`)) return;
    const { error } = await supa.auth.resetPasswordForEmail(u.email, { redirectTo: window.location.origin });
    alert(error ? 'Error: ' + error.message : '✅ Correo de restablecimiento enviado a ' + u.email);
  };

  window.admToggleActivoModal = async function(){
    const u = _admPerfiles.find(x => x.id === _modalUserId); if(!u) return;
    const nuevo = !(u.activo !== false);
    const { error } = await supa.from('perfiles').update({ activo: nuevo }).eq('id', u.id);
    if(error){ alert('Error: ' + error.message); return; }
    closeModal('m-adm-user'); await admCargarTodo();
  };

  // ── 4. EQUIPO DE ADMINISTRACIÓN (2 CONTENEDORES) ────────
  window.admSetEqFilter = function(f){
    _eqFilter = f;
    document.querySelectorAll('#adm-eq-chips .adm-chip').forEach(b => b.classList.toggle('on', b.dataset.ef === f));
    admRenderEquipo();
  };

  window.admAbrirModalNuevoAdmin = function(){
    if(!_esSuperadmin()) return;
    if(id('adm-promote-email')) id('adm-promote-email').value = '';
    openModal('m-adm-add-admin');
  };

  window.admRenderEquipo = function(){
    const supBox = id('adm-superadmin-box');
    const eqList = id('adm-equipo-list');
    const superadmins = _admPerfiles.filter(u => u.rol === 'superadmin');
    const admins = _admPerfiles.filter(u => u.rol === 'admin' && !u.baja_permanente);
    const exColabs = _admPerfiles.filter(u => u.baja_permanente === true);

    if(supBox){
      if(!superadmins.length){
        supBox.innerHTML = '<div style="font-size:12px;color:var(--text3)">No detectado.</div>';
      } else {
        supBox.innerHTML = superadmins.map(u => {
          const fCrea = (u.creado_en || u.created_at) ? new Date(u.creado_en || u.created_at).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' }) : '—';
          return `<div style="display:flex;flex-direction:column;gap:8px">
            <div style="display:flex;align-items:center;gap:10px">
              <div style="width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,#F59E0B,#D97706);display:flex;align-items:center;justify-content:center;color:#1E1302;font-weight:800;font-size:16px">${((u.nombre||u.email||'S')[0]).toUpperCase()}</div>
              <div style="min-width:0">
                <div style="font-size:14px;font-weight:800;color:var(--text)">${((u.nombre||'')+' '+(u.apellido||'')).trim() || 'Superadmin'}</div>
                <div style="font-size:11.5px;color:var(--text2);word-break:break-all">${u.email||'—'}</div>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px">
              <span class="plan-pill pill-vitalicio">♛ SUPERADMIN</span>
              <span class="plan-pill pill-vitalicio">PRO VITALICIO</span>
            </div>
            <div style="font-size:11px;color:var(--text3);border-top:1px solid rgba(251,191,36,.2);padding-top:8px;line-height:1.45">
              Cuenta propietaria protegida en servidor. Ningún administrador puede editarla, suspenderla ni quitarle permisos.<br>Alta: <strong>${fCrea}</strong>
            </div>
          </div>`;
        }).join('');
      }
    }

    if(eqList){
      const q = (id('adm-eq-search')?.value || '').trim().toLowerCase();
      const filt = admins.filter(u => {
        const act = u.activo !== false;
        if(_eqFilter === 'activos' && !act) return false;
        if(_eqFilter === 'suspendidos' && act) return false;
        if(!q) return true;
        return (u.email||'').toLowerCase().includes(q) || (u.nombre||'').toLowerCase().includes(q);
      });
      if(!filt.length){
        eqList.innerHTML = '<div class="empty" style="padding:20px">No hay administradores colaboradores registrados aún.</div>';
      } else {
        eqList.innerHTML = filt.map(u => {
          const act = u.activo !== false;
          const fCrea = (u.creado_en || u.created_at) ? new Date(u.creado_en || u.created_at).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' }) : '—';
          return `<div class="adm-row-card">
            <div>
              <div style="font-size:13px;font-weight:700">${((u.nombre||'')+' '+(u.apellido||'')).trim() || u.email} <span class="badge p">ADMIN</span> <span class="plan-pill pill-vitalicio">♛ VITALICIO</span> ${act?'':'<span class="badge r">SUSPENDIDO</span>'}</div>
              <div style="font-size:11.5px;color:var(--text2);margin-top:2px">${u.email||'—'} · Alta: ${fCrea}</div>
            </div>
            <div style="display:flex;gap:6px">
              ${_esSuperadmin() ? `<button type="button" class="btn btn-g btn-sm" onclick="admToggleAdminActivo('${u.id}',${!act})">${act?'Suspender':'Reactivar'}</button><button type="button" class="btn btn-g btn-sm" onclick="admQuitarAdmin('${u.id}')">Quitar rol</button><button type="button" class="btn btn-danger btn-sm" onclick="admAbrirModalBaja('${u.id}')">Baja definitiva</button>` : '<span style="font-size:11px;color:var(--text3)">Solo lectura</span>'}
            </div>
          </div>`;
        }).join('');
      }
    }

    const exList = id('adm-excolab-list');
    if(id('adm-ex-count')) id('adm-ex-count').textContent = String(exColabs.length);
    if(exList){
      if(!exColabs.length){
        exList.innerHTML = '<div class="empty" style="padding:14px">Sin ex-colaboradores en baja permanente.</div>';
      } else {
        exList.innerHTML = exColabs.map(u => {
          const fBaja = u.fecha_baja ? new Date(u.fecha_baja).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' }) : '—';
          return `<div class="adm-row-card" style="border-left:3px solid var(--red)">
            <div>
              <div style="font-size:13px;font-weight:700">${((u.nombre||'')+' '+(u.apellido||'')).trim() || u.email} <span class="badge r">BAJA PERMANENTE</span></div>
              <div style="font-size:11.5px;color:var(--text2);margin-top:2px">${u.email||'—'} · Baja: ${fBaja}</div>
              <div style="font-size:11px;color:var(--text3);margin-top:2px">Motivo: <strong style="color:var(--text)">${u.motivo_baja || 'No especificado'}</strong></div>
            </div>
            <div>
              ${_esSuperadmin() ? `<button type="button" class="btn btn-g btn-sm" onclick="admReactivarExColab('${u.id}')">Levantar bloqueo</button>` : ''}
            </div>
          </div>`;
        }).join('');
      }
    }
  };

  window.admAbrirModalBaja = function(uid){
    if(!_esSuperadmin()) return;
    const u = _admPerfiles.find(x => x.id === uid); if(!u) return;
    _bajaAdminId = uid;
    if(id('adm-baja-sub')) id('adm-baja-sub').innerHTML = `Vas a dar de baja definitiva a <strong>${u.nombre||u.email}</strong> (${u.email}). Se le quitará el acceso de forma permanente y pasará al contenedor de Ex-colaboradores.`;
    if(id('adm-baja-motivo-sel')) id('adm-baja-motivo-sel').value = 'Renuncia voluntaria';
    if(id('adm-baja-motivo-txt')) id('adm-baja-motivo-txt').style.display = 'none';
    if(id('adm-baja-motivo-custom')) id('adm-baja-motivo-custom').value = '';
    openModal('m-adm-baja');
  };

  window.admConfirmarBajaDefinitiva = async function(){
    if(!_esSuperadmin() || !_bajaAdminId) return;
    const sel = id('adm-baja-motivo-sel')?.value || 'Renuncia voluntaria';
    const motivo = sel === 'Otro' ? ((id('adm-baja-motivo-custom')?.value || '').trim() || 'Otro') : sel;
    const { error } = await supa.from('perfiles').update({
      rol: 'user', plan: 'free', plan_origen: 'free', plan_vitalicio: false,
      activo: false, baja_permanente: true, motivo_baja: motivo, fecha_baja: new Date().toISOString()
    }).eq('id', _bajaAdminId);
    if(error){ alert('Error: ' + error.message); return; }
    closeModal('m-adm-baja'); await admCargarTodo();
  };

  window.admReactivarExColab = async function(uid){
    if(!_esSuperadmin()) return;
    if(!confirm('¿Levantar el bloqueo permanente y reactivar esta cuenta como cliente Free?')) return;
    await supa.from('perfiles').update({
      baja_permanente: false, activo: true, motivo_baja: null, fecha_baja: null
    }).eq('id', uid);
    await admCargarTodo();
  };

  window.admPromoverAdmin = async function(){
    if(!_esSuperadmin()) return;
    const email = (id('adm-promote-email')?.value || '').trim().toLowerCase();
    const target = _admPerfiles.find(u => (u.email||'').toLowerCase() === email);
    if(!target){ alert('Ese correo aún no está registrado en Woltrol.'); return; }
    if(target.rol === 'superadmin'){ alert('Esa cuenta ya es Superadmin.'); return; }
    const { error } = await supa.from('perfiles').update({ rol: 'admin', plan: 'pro', plan_origen: 'vitalicio', plan_vitalicio: true, plan_vence_el: null }).eq('id', target.id);
    if(error){ alert(error.message); return; }
    closeModal('m-adm-add-admin'); await admCargarTodo();
  };
  window.admToggleAdminActivo = async function(uid, nuevo){ if(_esSuperadmin()){ await supa.from('perfiles').update({ activo: nuevo }).eq('id', uid); await admCargarTodo(); } };
  window.admQuitarAdmin = async function(uid){ if(_esSuperadmin() && confirm('¿Quitar permisos de Admin y pasarlo a cliente Free?')){ await supa.from('perfiles').update({ rol: 'user', plan: 'free', plan_origen: 'free', plan_vitalicio: false }).eq('id', uid); await admCargarTodo(); } };

  // ── 5. PRECIOS Y PROMOCIONES (3 BLOQUES CLAROS) ─────────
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
    if(preset === 'none'){ inp.value = ''; admUpdatePromoPreview(); return; }
    const d = new Date();
    if(preset === '7d') d.setDate(d.getDate() + 7);
    else if(preset === '30d') d.setMonth(d.getMonth() + 1);
    else if(preset === '3m') d.setMonth(d.getMonth() + 3);
    inp.value = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    admUpdatePromoPreview();
  };

  window.admSetPromoTipo = function(tipo){
    if(id('adm-pr-tipo')) id('adm-pr-tipo').value = tipo;
    document.querySelectorAll('#adm-pr-tipo-seg .adm-ptype').forEach(b => b.classList.toggle('on', b.dataset.val === tipo));
    const lbl = id('adm-pr-val-lbl'), inp = id('adm-pr-valor'), durWrap = id('adm-pr-dur-wrap'), durLbl = id('adm-pr-dur-lbl');
    const unitWrap = id('adm-pr-unit-wrap'), condWrap = id('adm-pr-cond-wrap');

    if(unitWrap) unitWrap.style.display = 'none';
    if(condWrap) condWrap.style.display = 'none';
    if(durWrap) durWrap.style.display = '';

    if(tipo === 'porcentaje'){
      if(lbl) lbl.textContent = 'Porcentaje de descuento (%)';
      if(inp) inp.placeholder = 'Ej. 50';
      if(durLbl) durLbl.textContent = '¿Durante cuántos meses?';
    } else if(tipo === 'fijo_meses'){
      if(lbl) lbl.textContent = 'Precio por cada mes ($ MXN)';
      if(inp) inp.placeholder = 'Ej. 10';
      if(durLbl) durLbl.textContent = '¿Durante cuántos meses?';
    } else if(tipo === 'paquete_unico'){
      if(lbl) lbl.textContent = 'Pago único total ($ MXN)';
      if(inp) inp.placeholder = 'Ej. 10';
      if(durLbl) durLbl.textContent = 'Meses que cubre este pago';
    } else if(tipo === 'compra_x_lleva_y'){
      if(lbl) lbl.textContent = 'Compra (meses pagados)';
      if(inp) inp.placeholder = 'Ej. 1';
      if(durLbl) durLbl.textContent = 'Recibe gratis (meses)';
    } else {
      if(lbl) lbl.textContent = 'Cantidad gratis';
      if(inp) inp.placeholder = 'Ej. 7 (días) o 1 (mes)';
      if(durWrap) durWrap.style.display = 'none';
      if(unitWrap) unitWrap.style.display = '';
      if(condWrap) condWrap.style.display = '';
    }
    admUpdatePromoPreview();
  };

  window.admUpdatePromoPreview = function(){
    const tipo = id('adm-pr-tipo')?.value || 'porcentaje';
    const val = parseFloat(id('adm-pr-valor')?.value) || 0;
    const dur = parseInt(id('adm-pr-dur')?.value) || 1;
    const unit = id('adm-pr-unit')?.value || 'meses';
    const cond = id('adm-pr-cond')?.value || 'regalo_directo';
    const aud = id('adm-pr-audiencia')?.value || 'todos_free';
    const vig = id('adm-pr-vig')?.value || '';
    const prev = id('adm-pr-preview'); if(!prev) return;
    if(val <= 0){ prev.style.display = 'none'; return; }

    const baseMes = parseFloat(_admPrecios.precio_mensual || 49);
    const audTxt = aud === 'todos_free' ? 'los usuarios FREE' : (aud === 'todos_pro' ? 'los usuarios PRO' : (aud === 'todos_clientes' ? 'todos los clientes' : 'los usuarios seleccionados'));
    const vigTxt = vig ? `hasta el <strong>${vig.split('-').reverse().join('/')}</strong>` : '<strong>sin fecha límite</strong>';
    let benTxt = '';
    if(tipo === 'porcentaje'){
      const pFin = Math.max(0, baseMes * (1 - val / 100));
      benTxt = `<strong>${val}% OFF</strong> (pagarán ${mxn(pFin)}/mes durante ${dur} mes/es)`;
    } else if(tipo === 'fijo_meses'){
      benTxt = `<strong>${mxn(val)} cada mes</strong> durante ${dur} mes(es)`;
    } else if(tipo === 'paquete_unico'){
      benTxt = `<strong>un solo pago de ${mxn(val)}</strong> que cubre ${dur} mes(es) completos de Pro`;
    } else if(tipo === 'compra_x_lleva_y'){
      benTxt = `<strong>compra ${val} mes(es) y recibe ${dur} mes(es) gratis</strong> (total ${val + dur} meses de Pro)`;
    } else {
      const uTxt = unit === 'dias' ? (val === 1 ? 'día' : 'días') : (val === 1 ? 'mes' : 'meses');
      const cTxt = cond === 'regalo_directo' ? 'regalo directo sin tarjeta' : 'gratis al suscribirse con tarjeta';
      benTxt = `<strong>${val} ${uTxt} gratis</strong> de Pro (${cTxt})`;
    }
    prev.style.display = 'block';
    prev.innerHTML = `<strong>Resumen:</strong> ${audTxt.charAt(0).toUpperCase() + audTxt.slice(1)} tendrán ${vigTxt} para reclamar ${benTxt}.`;
  };

  window.admOnAudienciaChange = function(){
    const aud = id('adm-pr-audiencia')?.value || 'todos_free';
    if(id('adm-pr-users-wrap')) id('adm-pr-users-wrap').style.display = (aud === 'especificos') ? 'block' : 'none';
    if(aud === 'especificos') admRenderPromoUserPicker();
    admUpdatePromoPreview();
  };

  window.admRenderPromoUserPicker = function(){
    const box = id('adm-pr-users-picker'); if(!box) return;
    const q = (id('adm-pr-user-filter')?.value || '').trim().toLowerCase();
    const clientes = _admPerfiles.filter(u => u.rol === 'user').filter(u => !q || (u.email||'').toLowerCase().includes(q) || (u.nombre||'').toLowerCase().includes(q));
    if(!clientes.length){ box.innerHTML = '<div style="font-size:11.5px;color:var(--text3)">No hay clientes registrados.</div>'; return; }
    box.innerHTML = clientes.map(u => {
      const chk = _promoSelectedIds.has(u.id) ? 'checked' : '';
      return `<label class="cfg-check" style="padding:5px 8px;font-size:11.5px"><input type="checkbox" ${chk} onchange="admTogglePromoUser('${u.id}',this.checked)"><span><strong>${u.nombre||u.email}</strong> <span style="color:var(--text3)">(${u.email})</span></span></label>`;
    }).join('');
  };
  window.admTogglePromoUser = function(uid, checked){ if(checked) _promoSelectedIds.add(uid); else _promoSelectedIds.delete(uid); };

  function _audLabel(pr){
    const a = pr.audiencia || 'todos_free';
    if(a === 'todos_free') return 'Solo FREE';
    if(a === 'todos_pro') return 'Solo PRO';
    if(a === 'todos_clientes') return 'Todos los clientes';
    if(a === 'especificos') return `${Array.isArray(pr.usuarios_objetivo) ? pr.usuarios_objetivo.length : 0} usuario(s)`;
    return a;
  }
  function _descLabel(pr){
    if(pr.tipo === 'porcentaje') return `${pr.valor}% OFF durante ${pr.duracion_meses} mes(es)`;
    if(pr.tipo === 'fijo_meses') return `${mxn(pr.valor)} cada mes × ${pr.duracion_meses} mes(es)`;
    if(pr.tipo === 'paquete_unico') return `Pago único ${mxn(pr.valor)} por ${pr.duracion_meses} mes(es)`;
    if(pr.tipo === 'compra_x_lleva_y') return `Compra ${pr.compra_meses||pr.valor} mes(es), lleva ${pr.regalo_meses||pr.duracion_meses} gratis`;
    if(pr.tipo === 'meses_gratis'){
      const u = (pr.unidad_gratis === 'dias') ? 'día(s)' : 'mes(es)';
      const c = (pr.condicion_gratis === 'al_suscribirse') ? 'al suscribirse' : 'regalo directo';
      return `${pr.valor} ${u} gratis (${c})`;
    }
    return `${pr.tipo}: ${pr.valor}`;
  }

  function admRenderPreciosYPromos(){
    const pm = parseFloat(_admPrecios.precio_mensual || 49), pa = parseFloat(_admPrecios.precio_anual || 449);
    const doce = pm * 12, ahorro = Math.max(0, doce - pa), pct = doce > 0 ? Math.round((ahorro / doce) * 100) : 0;
    if(id('adm-pv-mes')) id('adm-pv-mes').textContent = mxn(pm);
    if(id('adm-pv-anio')) id('adm-pv-anio').textContent = mxn(pa);
    if(id('adm-pv-ahorro')) id('adm-pv-ahorro').textContent = `Ahorras ${mxn(ahorro)} (${pct}% OFF vs mensual)`;
    if(id('adm-p-mes')) id('adm-p-mes').value = pm;
    if(id('adm-p-anio')) id('adm-p-anio').value = pa;
    admToggleEditPrecios(false);
    if(id('adm-ref-activo')) id('adm-ref-activo').classList.toggle('on', _admRefCfg.activo !== false);
    if(id('adm-ref-invitador')) id('adm-ref-invitador').value = _admRefCfg.dias_regalo_invitador ?? 15;
    if(id('adm-ref-invitado')) id('adm-ref-invitado').value = _admRefCfg.dias_regalo_invitado ?? 7;
    if(id('adm-ref-req-pago')) id('adm-ref-req-pago').checked = _admRefCfg.requiere_pago_pro !== false;

    const list = id('adm-promos-list'); if(!list) return;
    if(!_admPromos.length){ list.innerHTML = '<div class="empty" style="padding:18px">Sin promociones creadas aún. Usa <strong>+ Nueva promoción</strong> para lanzar tu primera oferta.</div>'; return; }
    const ahora = new Date();
    list.innerHTML = _admPromos.map(pr => {
      const caducada = pr.vigencia_hasta && new Date(pr.vigencia_hasta) < ahora;
      return `<div class="adm-row-card">
        <div style="flex:1;min-width:210px">
          <div style="font-size:13px;font-weight:700">${pr.titulo} ${caducada?'<span class="badge r">CADUCADA</span>':(pr.activo?'<span class="badge g">ACTIVA</span>':'<span class="badge a">PAUSADA</span>')}</div>
          <div style="font-size:11.5px;color:var(--text2);margin-top:2px">${_descLabel(pr)} · Para: <strong>${_audLabel(pr)}</strong>${pr.vigencia_hasta?' · Reclamar hasta: '+new Date(pr.vigencia_hasta).toLocaleDateString('es-MX'):' · Sin fecha límite'}</div>
          ${pr.mostrar_banner?`<div style="font-size:11px;color:var(--blue);margin-top:2px">Banner: "${pr.texto_banner||_descLabel(pr)}"</div>`:''}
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
    const unidad_gratis = tipo === 'meses_gratis' ? (id('adm-pr-unit')?.value || 'meses') : null;
    const condicion_gratis = tipo === 'meses_gratis' ? (id('adm-pr-cond')?.value || 'regalo_directo') : null;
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
      compra_meses: tipo === 'compra_x_lleva_y' ? Math.max(1, Math.round(valor)) : 1,
      regalo_meses: tipo === 'compra_x_lleva_y' ? Math.max(1, duracion_meses) : 1,
      unidad_gratis, condicion_gratis, audiencia, usuarios_objetivo,
      vigencia_hasta, mostrar_banner, texto_banner, activo: true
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
  let _misPagosAprobados = [];

  async function _cargarMisPagosAprobados(){
    if(!CURRENT_USER || !CURRENT_USER.auth_id) return [];
    try {
      const { data } = await supa
        .from('pagos_historial')
        .select('promo_id, estado')
        .eq('auth_id', CURRENT_USER.auth_id)
        .eq('estado', 'aprobado');
      _misPagosAprobados = data || [];
    } catch(_){
      _misPagosAprobados = _misPagosAprobados || [];
    }
    return _misPagosAprobados;
  }

  function _promoAplicaAUsuario(pr){
    if(!CURRENT_USER || CURRENT_USER.rol !== 'user') return false;
    if(pr.vigencia_hasta && new Date(pr.vigencia_hasta) < new Date()) return false;
    const yaCanjeada = pr.id != null && Array.isArray(_misPagosAprobados) && _misPagosAprobados.some(
      p => p.promo_id != null && String(p.promo_id) === String(pr.id)
    );
    if(yaCanjeada) return false;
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
      await _cargarMisPagosAprobados();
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

  window.admGuardarReferidos = async function(){
    const activo = id('adm-ref-activo')?.classList.contains('on');
    const dias_regalo_invitador = parseInt(id('adm-ref-invitador')?.value) || 0;
    const dias_regalo_invitado = parseInt(id('adm-ref-invitado')?.value) || 0;
    const requiere_pago_pro = !!(id('adm-ref-req-pago')?.checked);
    const { error } = await supa.from('admin_referidos_config').upsert({
      id: 1, activo, dias_regalo_invitador, dias_regalo_invitado, requiere_pago_pro, actualizado_en: new Date().toISOString()
    });
    if(error){ alert('Error: ' + error.message); return; }
    alert('✅ Configuración de referidos guardada.');
    await admCargarTodo();
  };

  // ── FASE 4: CHECKOUT MERCADO PAGO, REGALO DIRECTO Y REFERIDOS EN PERFIL ──
  window.iniciarPagoMercadoPago = async function(periodo, promoId=null, btnEl=null){
    const errEl = id('mp-checkout-err');
    if(errEl) errEl.style.display = 'none';
    const origTxt = btnEl ? btnEl.textContent : '';
    if(btnEl){ btnEl.disabled = true; btnEl.textContent = 'Conectando...'; }
    try {
      const { data, error } = await supa.functions.invoke('mp-crear-suscripcion', {
        body: { periodo: periodo || 'mensual', promo_id: promoId || null }
      });
      if(error || !data || !data.init_point){
        const msg = (data && data.error) || (error && error.message) || 'No se pudo iniciar el pago con Mercado Pago.';
        if(errEl){ errEl.style.display = 'block'; errEl.textContent = msg; }
        else alert(msg);
        if(btnEl){ btnEl.disabled = false; btnEl.textContent = origTxt; }
        return;
      }
      window.location.href = data.init_point;
    } catch(e){
      if(errEl){ errEl.style.display = 'block'; errEl.textContent = 'Error de conexión con Mercado Pago.'; }
      if(btnEl){ btnEl.disabled = false; btnEl.textContent = origTxt; }
    }
  };

  window.reclamarOfertaUsuario = async function(promoId, esRegaloDirecto, btnEl){
    if(esRegaloDirecto){
      if(btnEl){ btnEl.disabled = true; btnEl.textContent = 'Activando...'; }
      const { data, error } = await supa.rpc('reclamar_regalo_directo', { p_promo_id: promoId });
      if(error){
        alert('No se pudo activar el regalo: ' + error.message);
        if(btnEl){ btnEl.disabled = false; btnEl.textContent = 'Activar gratis'; }
        return;
      }
      alert('🎉 ¡Regalo activado! Tu acceso Woltrol Pro ya está activo.');
      window.location.reload();
      return;
    }
    await window.iniciarPagoMercadoPago('mensual', promoId, btnEl);
  };

  window.copiarLinkReferido = function(){
    const inp = id('perfil-ref-link');
    if(!inp || !inp.value) return;
    navigator.clipboard?.writeText(inp.value).then(() => alert('✅ Enlace copiado. Compártelo con tus amigos.')).catch(() => {
      inp.select(); document.execCommand('copy'); alert('✅ Enlace copiado.');
    });
  };

  window.vincularReferidoSiExiste = async function(){
    const code = localStorage.getItem('woltrol_ref_code');
    if(!code || !CURRENT_USER || CURRENT_USER.rol !== 'user') return;
    localStorage.removeItem('woltrol_ref_code');
    try { await supa.rpc('vincular_referido', { p_codigo: code }); } catch(_){}
  };

  window.cargarOfertasPerfilUsuario = async function(){
    const box = id('perfil-ofertas-list');
    const upgBox = id('perfil-upgrade-box');
    const refBox = id('perfil-ref-box');
    if(!box || !CURRENT_USER) return;

    const esAdmin = CURRENT_USER.rol !== 'user';
    const esVitalicio = CURRENT_USER.plan_vitalicio || CURRENT_USER.plan_origen === 'vitalicio';
    if(upgBox) upgBox.style.display = (!esAdmin && !esVitalicio && CURRENT_USER.plan !== 'pro') ? 'block' : 'none';

    // Cargar precios oficiales + ofertas + config referidos en paralelo
    try {
      await _cargarMisPagosAprobados();
      const [precRes, promRes, refRes] = await Promise.all([
        supa.from('admin_config_precios').select('*').eq('id', 1).maybeSingle(),
        supa.from('admin_promociones').select('*').eq('activo', true).order('creado_en', { ascending: false }).limit(10),
        supa.from('admin_referidos_config').select('*').eq('id', 1).maybeSingle()
      ]);

      if(precRes.data){
        const pm = Number(precRes.data.precio_mensual || 49);
        const pa = Number(precRes.data.precio_anual || 449);
        const pct = pm > 0 ? Math.max(0, Math.round(((pm*12 - pa)/(pm*12))*100)) : 0;
        if(id('usr-price-mes')) id('usr-price-mes').textContent = mxn(pm);
        if(id('usr-price-anio')) id('usr-price-anio').textContent = mxn(pa);
        if(id('usr-price-save')) id('usr-price-save').textContent = pct > 0 ? `-${pct}%` : 'ANUAL';
      }

      if(refBox && refRes.data && refRes.data.activo && CURRENT_USER.codigo_referido){
        refBox.style.display = 'block';
        const link = `${window.location.origin}/?ref=${CURRENT_USER.codigo_referido}`;
        if(id('perfil-ref-link')) id('perfil-ref-link').value = link;
        if(id('perfil-ref-desc')){
          const dInv = refRes.data.dias_regalo_invitador || 0;
          const dAmi = refRes.data.dias_regalo_invitado || 0;
          const req = refRes.data.requiere_pago_pro ? 'cuando se suscriba a Pro' : 'al registrarse';
          id('perfil-ref-desc').textContent = `Gana ${dInv} días gratis de Pro por cada amigo que entre con tu enlace ${req} (tu amigo recibe ${dAmi} días).`;
        }
      } else if(refBox){
        refBox.style.display = 'none';
      }

      if(esAdmin){
        box.innerHTML = '<div style="font-size:12px;color:var(--text3)">Las cuentas de administración ya tienen Pro vitalicio.</div>';
        return;
      }
      const mias = (promRes.data || []).filter(_promoAplicaAUsuario);
      if(!mias.length){
        box.innerHTML = '<div style="font-size:12px;color:var(--text3)">No tienes ofertas activas en este momento.</div>';
        return;
      }
      box.innerHTML = mias.map(pr => {
        const esRegalo = pr.tipo === 'meses_gratis' && pr.condicion_gratis === 'regalo_directo';
        return `<div class="adm-row-card" style="margin-bottom:6px">
          <div>
            <div style="font-size:13px;font-weight:700;color:var(--green)">${pr.titulo}</div>
            <div style="font-size:11.5px;color:var(--text2)">${_descLabel(pr)}${pr.vigencia_hasta?' · Válida hasta '+new Date(pr.vigencia_hasta).toLocaleDateString('es-MX'):''}</div>
          </div>
          <button type="button" class="btn btn-p btn-sm" onclick="reclamarOfertaUsuario(${pr.id},${esRegalo},this)">${esRegalo?'Activar gratis':'Aceptar oferta'}</button>
        </div>`;
      }).join('');
    } catch(_){}
  };


  // ── WOLTROL v9.7: HISTÓRICO DE PROMOS USADAS/DETENIDAS, PASTEL DE GANANCIA POR PROMO, FILTRO POR MES Y PDF SIN HOJA EN BLANCO ──
  const MESES_LARGO = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const MESES_CORTO = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  let _selMesFin = '';
  let _selMesUsr = '';
  let _admHistMensual = [];
  let _admPromosHist = [];

  function _mesKeyFromDate(d){
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  }
  function _mesLabelFromKey(key){
    const [y, m] = key.split('-');
    return `${MESES_LARGO[(parseInt(m,10)||1)-1]} ${y}`;
  }
  function _mesCortoFromKey(key){
    const [y, m] = key.split('-');
    return `${MESES_CORTO[(parseInt(m,10)||1)-1]} ${y.slice(2)}`;
  }

  function _clientesVerificados(){
    return (_admPerfiles || []).filter(u =>
      u.rol === 'user' &&
      !u.baja_permanente &&
      ((u.total_sesiones && Number(u.total_sesiones) > 0) || !!u.ultima_actividad)
    );
  }

  function _calcComisionYNeto(p){
    const bruto = Number(p.monto_mxn || 0);
    if(p.monto_neto_mxn != null && !isNaN(Number(p.monto_neto_mxn))){
      const neto = Number(p.monto_neto_mxn);
      const com = Math.max(0, Number((bruto - neto).toFixed(2)));
      return { bruto, comision: com, neto };
    }
    if(p.comision_mxn != null && !isNaN(Number(p.comision_mxn))){
      const com = Number(p.comision_mxn);
      const neto = Math.max(0, Number((bruto - com).toFixed(2)));
      return { bruto, comision: com, neto };
    }
    // Fórmula exacta Mercado Pago México con 16% IVA ($4.00 + IVA = $4.64 fijo + 3.49% + IVA = 4.0484%)
    const comExacta = bruto <= 0 ? 0 : (4.64 + bruto * 0.040484);
    const comRed = Math.min(bruto, Number(comExacta.toFixed(2)));
    const netoRed = Math.max(0, Number((bruto - comRed).toFixed(2)));
    return { bruto, comision: comRed, neto: netoRed };
  }

  function _pagosAcreditadosUnicos(){
    const seen = new Set();
    return (_admPagos || []).filter(p => {
      if(p.estado !== 'aprobado') return false;
      const k = p.mp_payment_id ? String(p.mp_payment_id) : `row_${p.id}`;
      if(seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function _obtenerMesesDisponibles(){
    const keys = new Set();
    const ahoraKey = _mesKeyFromDate(new Date());
    keys.add(ahoraKey);
    _pagosAcreditadosUnicos().forEach(p => {
      if(p.creado_en) keys.add(_mesKeyFromDate(new Date(p.creado_en)));
    });
    _clientesVerificados().forEach(u => {
      const f = u.creado_en || u.created_at;
      if(f) keys.add(_mesKeyFromDate(new Date(f)));
    });
    (_admHistMensual || []).forEach(h => {
      if(h.mes_key) keys.add(h.mes_key);
    });
    (_admPromosHist || []).forEach(h => {
      if(h.mes_key) keys.add(h.mes_key);
    });
    return Array.from(keys).sort().reverse();
  }

  window.admSeleccionarMesFinanzas = function(k){
    _selMesFin = k;
    admRenderFinanzas();
  };

  window.admSeleccionarMesUsuarios = function(k){
    _selMesUsr = k;
    admRenderAnaliticaUsuarios();
  };

  function _calcIngresosYGastosMes(mesKeyTarget = null){
    const targetKey = mesKeyTarget || _mesKeyFromDate(new Date());
    const unicosMes = _pagosAcreditadosUnicos().filter(p => _mesKeyFromDate(new Date(p.creado_en)) === targetKey);
    let brutoMes = 0, comisionMes = 0, netoMes = 0;
    unicosMes.forEach(p => {
      const c = _calcComisionYNeto(p);
      brutoMes += c.bruto;
      comisionMes += c.comision;
      netoMes += c.neto;
    });
    const gasMes = _admGastos.filter(g => g.activo !== false).reduce((a, g) => a + _gastoMensualEq(g), 0);
    return {
      pagosMes: unicosMes,
      brutoMes,
      comisionMes,
      netoRealCuenta: netoMes,
      ingMes: netoMes,
      gasMes,
      neta: netoMes - gasMes
    };
  }

  // Detener promoción: guarda en admin_promos_historico lo que generó ese mes y la retira de ofertas activas
  window.admDetenerPromo = async function(pid){
    const pr = _admPromos.find(x => String(x.id) === String(pid));
    if(!pr) return;
    const mesAct = _mesKeyFromDate(new Date());
    const pagosPromoMes = _pagosAcreditadosUnicos().filter(p =>
      _mesKeyFromDate(new Date(p.creado_en)) === mesAct &&
      p.promo_id != null &&
      String(p.promo_id) === String(pr.id)
    );
    let bruto = 0, neto = 0;
    pagosPromoMes.forEach(p => {
      const c = _calcComisionYNeto(p);
      bruto += c.bruto;
      neto += c.neto;
    });

    const histRow = {
      promo_origen_id: String(pr.id),
      titulo: pr.titulo || 'Promoción',
      detalle: typeof _descLabel === 'function' ? _descLabel(pr) : '',
      mes_key: mesAct,
      usuarios_count: pagosPromoMes.length,
      bruto_mxn: bruto,
      neto_mxn: neto,
      estado_cierre: 'detenida'
    };

    const { data: insData, error: insErr } = await supa
      .from('admin_promos_historico')
      .insert(histRow)
      .select()
      .maybeSingle();

    if(insErr){
      alert('No se pudo guardar en el histórico de promos (¿ya ejecutaste sql/woltrol_v9_7_promos_historico.sql en Supabase?): ' + insErr.message);
      return;
    }

    _admPromosHist.unshift(insData || { ...histRow, id: Date.now() });
    await supa.from('admin_promociones').delete().eq('id', pr.id);
    _admPromos = _admPromos.filter(x => String(x.id) !== String(pr.id));
    if(id('adm-hist-promo-mes')) id('adm-hist-promo-mes').value = mesAct;
    _selMesFin = mesAct;
    _selMesUsr = mesAct;
    admRenderPreciosYPromos();
    admRenderHistPromos();
    admRenderFinanzas();
    admRenderAnaliticaUsuarios();
    admRenderDashboard();
    await admCargarTodo();
  };

  window.admRenderHistPromos = function(){
    const sel = id('adm-hist-promo-mes');
    const list = id('adm-promos-hist-list');
    if(!list) return;
    const meses = _obtenerMesesDisponibles();
    const ahoraKey = _mesKeyFromDate(new Date());
    const chosen = (sel && sel.value) || ahoraKey;
    if(sel){
      sel.innerHTML = meses.map(mk => `<option value="${mk}" ${mk===chosen?'selected':''}>${_mesLabelFromKey(mk)}</option>`).join('');
    }
    const items = (_admPromosHist || []).filter(h => h.mes_key === chosen);
    if(!items.length){
      list.innerHTML = '<div class="empty" style="padding:14px">Sin promociones detenidas/archivadas en este mes.</div>';
      return;
    }
    list.innerHTML = items.map(h => {
      const sinUso = Number(h.usuarios_count || 0) === 0;
      return `<div class="adm-row-card">
        <div>
          <div style="font-size:13px;font-weight:700">${h.titulo} ${sinUso?'<span class="badge a">SIN USUARIOS</span>':'<span class="badge g">CON USO REAL</span>'}</div>
          <div style="font-size:11.5px;color:var(--text2);margin-top:2px">${h.detalle||''} · Usuarios: <strong>${h.usuarios_count||0}</strong> · Ganancia: <strong style="color:var(--green)">${mxn(h.neto_mxn||0)}</strong></div>
        </div>
        <button type="button" class="btn btn-danger btn-sm" onclick="admBorrarHistPromo(${h.id})" title="Eliminar registro del histórico">×</button>
      </div>`;
    }).join('');
  };

  window.admBorrarHistPromo = async function(hid){
    if(confirm('¿Eliminar este registro del histórico de promociones?')){
      await supa.from('admin_promos_historico').delete().eq('id', hid);
      await admCargarTodo();
    }
  };

  window.admLimpiarPromosSinUso = async function(){
    const sel = id('adm-hist-promo-mes');
    const chosen = (sel && sel.value) || _mesKeyFromDate(new Date());
    const basura = (_admPromosHist || []).filter(h => h.mes_key === chosen && Number(h.usuarios_count || 0) === 0);
    if(!basura.length){ alert('No hay promociones sin uso en este mes para limpiar.'); return; }
    if(!confirm(`¿Quitar ${basura.length} promoción(es) que no generaron usuarios en ${_mesLabelFromKey(chosen)}?`)) return;
    for(const b of basura){
      await supa.from('admin_promos_historico').delete().eq('id', b.id);
    }
    await admCargarTodo();
  };

  // ── GENERADORES DE GRÁFICAS SVG (PICOS, BARRAS COMPARATIVAS Y PASTEL) ──
  function _renderSvgPeakChart(points){
    if(!points.length) return '<div class="empty" style="padding:14px">Sin datos suficientes.</div>';
    const W = 440, H = 155, padL = 30, padR = 18, padT = 20, padB = 28;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const maxV = Math.max(2, ...points.map(p => p.val));
    const coords = points.map((p, i) => {
      const x = points.length === 1 ? (padL + plotW / 2) : (padL + (i / (points.length - 1)) * plotW);
      const y = padT + plotH - (p.val / maxV) * plotH;
      return { ...p, x, y };
    });
    const poly = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const area = coords.length > 1
      ? `${coords[0].x.toFixed(1)},${padT + plotH} ${poly} ${coords[coords.length-1].x.toFixed(1)},${padT + plotH}`
      : '';
    const gridLines = [0, 0.5, 1].map(f => {
      const y = (padT + plotH - f * plotH).toFixed(1);
      const val = Math.round(maxV * f);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="3,3"/>
              <text x="${padL - 6}" y="${Number(y) + 3}" fill="#64748B" font-size="9" text-anchor="end">${val}</text>`;
    }).join('');

    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
      <defs>
        <linearGradient id="woltrolPeakGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#38BDF8" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      ${gridLines}
      ${area ? `<polygon points="${area}" fill="url(#woltrolPeakGrad)"/>` : ''}
      ${coords.length > 1 ? `<polyline fill="none" stroke="#38BDF8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${poly}"/>` : ''}
      ${coords.map(c => `
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="#0F172A" stroke="#38BDF8" stroke-width="2.5"/>
        <text x="${c.x.toFixed(1)}" y="${(c.y - 8).toFixed(1)}" fill="#F8FAFC" font-size="10" font-weight="700" text-anchor="middle">${c.val}</text>
        <text x="${c.x.toFixed(1)}" y="${H - 8}" fill="#94A3B8" font-size="9.5" text-anchor="middle">${c.lbl}</text>
      `).join('')}
    </svg>`;
  }

  function _renderComparisonBars(actLbl, actVal, prevMesLbl, prevMesVal, prevAnioLbl, prevAnioVal){
    const maxV = Math.max(1, actVal, prevMesVal, prevAnioVal);
    const diffMes = actVal - prevMesVal;
    const diffAnio = actVal - prevAnioVal;
    const items = [
      { lbl: `${actLbl} (Seleccionado)`, val: actVal, col: '#10B981', badge: '' },
      { lbl: `${prevMesLbl} (Mes anterior)`, val: prevMesVal, col: '#3B82F6', badge: `${diffMes >= 0 ? '+' : ''}${diffMes} vs mes ant.` },
      { lbl: `${prevAnioLbl} (Año anterior)`, val: prevAnioVal, col: '#64748B', badge: `${diffAnio >= 0 ? '+' : ''}${diffAnio} vs año ant.` }
    ];
    return `<div style="display:flex;flex-direction:column;gap:10px;padding-top:4px">
      ${items.map(it => {
        const w = Math.round((it.val / maxV) * 100);
        return `<div>
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
            <span style="color:var(--text2)">${it.lbl}</span>
            <span style="font-family:var(--mono)"><strong>${it.val}</strong> ${it.badge ? `<span style="font-size:10.5px;color:${it.val <= actVal ? 'var(--green)' : 'var(--red)'}">(${it.badge})</span>` : ''}</span>
          </div>
          <div style="height:10px;background:var(--bg4);border-radius:5px;overflow:hidden">
            <div style="height:100%;width:${w}%;background:${it.col};border-radius:5px"></div>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  function _renderPromoPieChart(items, isCurrency=false){
    const valid = items.filter(x => x.val > 0);
    const palette = ['#6366F1', '#10B981', '#F59E0B', '#EC4899', '#38BDF8', '#A855F7'];
    if(!valid.length){
      return '<div class="empty" style="padding:14px">Aún no hay compras registradas con promoción en este mes.</div>';
    }
    const tot = valid.reduce((a, x) => a + x.val, 0);
    let degAcc = 0;
    const stops = valid.map((it, idx) => {
      const deg = idx === valid.length - 1 ? (360 - degAcc) : Math.round((it.val / tot) * 360);
      const start = degAcc;
      degAcc += deg;
      return `${palette[idx % palette.length]} ${start}deg ${degAcc}deg`;
    });
    return `<div class="adm-donut-wrap">
      <div class="adm-donut" style="width:116px;height:116px;background:conic-gradient(${stops.join(', ')})">
        <div class="adm-donut-hole" style="width:72px;height:72px">
          <div class="adm-donut-num" style="font-size:14px">${isCurrency ? mxn(tot) : tot}</div>
          <div class="adm-donut-lbl" style="font-size:8.5px">Total</div>
        </div>
      </div>
      <div class="adm-donut-legend">
        ${valid.map((it, idx) => {
          const pct = Math.round((it.val / tot) * 100);
          return `<div class="adm-leg-row">
            <div class="adm-leg-left"><span class="adm-leg-dot" style="background:${palette[idx % palette.length]}"></span><span>${it.lbl}</span></div>
            <strong style="font-family:var(--mono)">${isCurrency ? mxn(it.val) : it.val} (${pct}%)</strong>
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }

  // Reunir estadísticas de promociones de un mes SOLO de pagos acreditados reales (sin duplicar ni sumar registros fantasma)
  function _statsPromosMes(targetKey){
    const map = {};
    const pagosMes = _pagosAcreditadosUnicos().filter(p => _mesKeyFromDate(new Date(p.creado_en)) === targetKey);
    pagosMes.forEach(p => {
      const pr = _admPromos.find(x => String(x.id) === String(p.promo_id));
      const histMatch = !pr && p.promo_id
        ? (_admPromosHist || []).find(h => String(h.promo_origen_id) === String(p.promo_id))
        : null;
      const lbl = pr ? pr.titulo : (histMatch ? histMatch.titulo : 'Sin promoción');
      const c = _calcComisionYNeto(p);
      if(!map[lbl]) map[lbl] = { lbl, count: 0, neto: 0, bruto: 0 };
      map[lbl].count += 1;
      map[lbl].neto += c.neto;
      map[lbl].bruto += c.bruto;
    });
    return Object.values(map);
  }

  // ── DASHBOARD GENERAL ──
  admRenderDashboard = function(){
    const { pagosMes, brutoMes, comisionMes, netoRealCuenta } = _calcIngresosYGastosMes();
    const clientes = _clientesVerificados();
    const total = clientes.length;
    let nPaga = 0, nCort = 0, nVit = 0, nFree = 0;
    clientes.forEach(u => {
      const t = _tipoPlan(u);
      if(t === 'pago') nPaga++;
      else if(t === 'cortesia') nCort++;
      else if(t === 'vitalicio') nVit++;
      else nFree++;
    });

    const ahora = Date.now(), d1 = 86400000;
    let cHoy = 0, cSem = 0;
    clientes.forEach(u => {
      if(!u.ultima_actividad) return;
      const diff = ahora - new Date(u.ultima_actividad).getTime();
      if(diff <= d1) cHoy++;
      else if(diff <= 7 * d1) cSem++;
    });

    if(id('adm-kpi-usr')) id('adm-kpi-usr').textContent = String(total);
    if(id('adm-kpi-usr-sub')) id('adm-kpi-usr-sub').textContent = `${nFree} Free · ${nPaga} Pro · ${nCort} Cortesía`;
    if(id('adm-kpi-hoy')) id('adm-kpi-hoy').textContent = String(cHoy);
    if(id('adm-kpi-sem-sub')) id('adm-kpi-sem-sub').textContent = `${cHoy + cSem} en los últimos 7 días`;
    if(id('adm-kpi-ing')) id('adm-kpi-ing').textContent = mxn(brutoMes);
    if(id('adm-kpi-ing-sub')) id('adm-kpi-ing-sub').textContent = `${pagosMes.length} pago(s) · Sin comisión`;
    if(id('adm-kpi-net')){
      id('adm-kpi-net').textContent = mxn(netoRealCuenta);
      id('adm-kpi-net').className = 'adm-kpi-v g';
    }
    if(id('adm-kpi-gas-sub')) id('adm-kpi-gas-sub').textContent = `Comisión MP: -${mxn(comisionMes)}`;

    const donut = id('adm-donut-plans');
    const degPaga = total > 0 ? Math.round((nPaga / total) * 360) : 0;
    const degCort = total > 0 ? Math.round(((nCort + nVit) / total) * 360) : 0;
    if(donut){
      donut.style.background = total > 0
        ? `conic-gradient(#6366F1 0deg ${degPaga}deg, #F59E0B ${degPaga}deg ${degPaga + degCort}deg, #334155 ${degPaga + degCort}deg 360deg)`
        : `conic-gradient(var(--bg4) 0deg 360deg)`;
    }
    if(id('adm-donut-total')) id('adm-donut-total').textContent = String(total);
    if(id('adm-donut-legend')){
      const pPaga = total ? Math.round((nPaga/total)*100) : 0;
      const pCort = total ? Math.round(((nCort+nVit)/total)*100) : 0;
      const pFree = total ? Math.max(0, 100 - pPaga - pCort) : 0;
      id('adm-donut-legend').innerHTML = `
        <div class="adm-leg-row"><div class="adm-leg-left"><span class="adm-leg-dot" style="background:#6366F1"></span><span>Pro de Paga</span></div><strong style="font-family:var(--mono)">${nPaga} (${pPaga}%)</strong></div>
        <div class="adm-leg-row"><div class="adm-leg-left"><span class="adm-leg-dot" style="background:#F59E0B"></span><span>Cortesía / Vitalicio</span></div><strong style="font-family:var(--mono)">${nCort+nVit} (${pCort}%)</strong></div>
        <div class="adm-leg-row"><div class="adm-leg-left"><span class="adm-leg-dot" style="background:#475569"></span><span>Plan Free</span></div><strong style="font-family:var(--mono)">${nFree} (${pFree}%)</strong></div>`;
    }

    const pStatsAll = _statsPromosMes(_mesKeyFromDate(new Date()));
    const soloPromos = pStatsAll.filter(x => x.lbl !== 'Sin promoción');
    const fuentePie = soloPromos.length ? soloPromos : pStatsAll;
    const dashPromos = id('adm-dash-promos-pie');
    if(dashPromos){
      dashPromos.innerHTML = _renderPromoPieChart(fuentePie.map(x => ({ lbl: x.lbl, val: x.neto > 0 ? x.neto : x.count })), fuentePie.some(x => x.neto > 0));
    }

    const secBox = id('adm-sec-bars');
    if(secBox){
      const conteo = {};
      clientes.forEach(u => {
        const uso = u.secciones_uso || {};
        Object.keys(uso).forEach(k => { conteo[k] = (conteo[k] || 0) + (parseInt(uso[k], 10) || 0); });
      });
      const nombres = { principal:'Principal', compras:'Compras TDC', tdc:'Tarjetas (TDC)', msi:'MSI', servicios:'Servicios', deudas:'Deudas y Tandas', otros:'Otros Gastos', ahorro:'Ahorro', extras:'Extras', divisas:'Divisas (USD)' };
      const entries = Object.entries(conteo).sort((a, b) => b[1] - a[1]);
      if(!entries.length){
        secBox.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:8px 0">Aún no hay visitas registradas de clientes.</div>';
      } else {
        const maxV = Math.max(1, entries[0][1]), totV = entries.reduce((a, x) => a + x[1], 0);
        secBox.innerHTML = entries.map(([k, v]) => {
          const w = Math.round((v / maxV) * 100), pct = Math.round((v / totV) * 100);
          return `<div class="adm-bar-item"><div class="adm-bar-top"><span>${nombres[k] || k}</span><strong style="font-family:var(--mono)">${v} visitas (${pct}%)</strong></div><div class="adm-bar-track"><div class="adm-bar-fill" style="width:${w}%;background:var(--purple)"></div></div></div>`;
        }).join('');
      }
    }
  };

  async function _sincronizarSnapshotMensualActual(){
    try {
      const ahoraKey = _mesKeyFromDate(new Date());
      const fin = _calcIngresosYGastosMes(ahoraKey);
      const clientes = _clientesVerificados();
      const nuevosMes = clientes.filter(u => _mesKeyFromDate(new Date(u.creado_en || u.created_at || Date.now())) === ahoraKey).length;
      const activosMes = clientes.filter(u => u.ultima_actividad && _mesKeyFromDate(new Date(u.ultima_actividad)) === ahoraKey).length;
      let nPaga = 0, nCort = 0, nFree = 0;
      const secConteo = {};
      clientes.forEach(u => {
        const t = _tipoPlan(u);
        if(t === 'pago') nPaga++;
        else if(t === 'cortesia' || t === 'vitalicio') nCort++;
        else nFree++;
        const uso = u.secciones_uso || {};
        Object.keys(uso).forEach(k => { secConteo[k] = (secConteo[k] || 0) + (parseInt(uso[k], 10) || 0); });
      });
      const promosConteo = {};
      _statsPromosMes(ahoraKey).forEach(ps => { promosConteo[ps.lbl] = ps.count; });

      await supa.from('admin_historial_mensual').upsert({
        mes_key: ahoraKey,
        mes_label: _mesLabelFromKey(ahoraKey),
        bruto_mxn: fin.brutoMes,
        comision_mp_mxn: fin.comisionMes,
        neto_cuenta_mxn: fin.netoRealCuenta,
        gastos_app_mxn: fin.gasMes,
        ganancia_neta_mxn: fin.neta,
        total_clientes: clientes.length,
        nuevos_mes: nuevosMes,
        activos_mes: activosMes,
        pro_paga: nPaga,
        cortesias: nCort,
        free_count: nFree,
        secciones_json: secConteo,
        promos_json: promosConteo,
        actualizado_en: new Date().toISOString()
      }, { onConflict: 'mes_key' });
    } catch(_){}
  }

  // ── GASTOS Y VENTAS + PASTEL CONSUMO + PASTEL GANANCIA POR PROMO + FILA MENSUAL ──
  admRenderFinanzas = function(){
    const meses = _obtenerMesesDisponibles();
    const ahoraKey = _mesKeyFromDate(new Date());
    if(!_selMesFin || !meses.includes(_selMesFin)) _selMesFin = ahoraKey;
    const targetKey = _selMesFin;

    const snap = targetKey !== ahoraKey ? _admHistMensual.find(h => h.mes_key === targetKey) : null;
    const calc = _calcIngresosYGastosMes(targetKey);

    const bruto = snap ? Number(snap.bruto_mxn || 0) : calc.brutoMes;
    const comision = snap ? Number(snap.comision_mp_mxn || 0) : calc.comisionMes;
    const netoCuenta = snap ? Number(snap.neto_cuenta_mxn || 0) : calc.netoRealCuenta;
    const gastos = snap ? Number(snap.gastos_app_mxn || 0) : calc.gasMes;
    const neta = snap ? Number(snap.ganancia_neta_mxn || 0) : calc.neta;

    if(id('adm-fin-bruto')) id('adm-fin-bruto').textContent = mxn(bruto);
    if(id('adm-fin-ing')) id('adm-fin-ing').textContent = mxn(netoCuenta);
    if(id('adm-fin-com-sub')) id('adm-fin-com-sub').textContent = `Comisión MP: -${mxn(comision)}`;
    if(id('adm-fin-gas')) id('adm-fin-gas').textContent = mxn(gastos);
    if(id('adm-fin-net')){
      id('adm-fin-net').textContent = (neta < 0 ? '-' : '') + mxn(neta);
      id('adm-fin-net').className = 'adm-kpi-v ' + (neta >= 0 ? 'g' : 'r');
    }

    const promoListAll = _statsPromosMes(targetKey);
    const promoList = promoListAll.filter(x => x.lbl !== 'Sin promoción');
    const pieFin = id('adm-fin-promos-pie');
    if(pieFin) pieFin.innerHTML = _renderPromoPieChart(promoList.map(x => ({ lbl: x.lbl, val: x.count })), false);

    const pieGan = id('adm-fin-promos-ganancia-pie');
    if(pieGan) pieGan.innerHTML = _renderPromoPieChart(promoList.map(x => ({ lbl: x.lbl, val: x.neto })), true);

    const profitBox = id('adm-fin-promos-profit');
    if(profitBox){
      if(!promoList.length){
        profitBox.innerHTML = '<div class="empty" style="padding:14px">Aún no hay ventas con promoción en este mes.</div>';
      } else {
        const sorted = [...promoList].sort((a, b) => b.neto - a.neto);
        const maxNeto = Math.max(1, sorted[0].neto);
        profitBox.innerHTML = sorted.map((it, idx) => {
          const w = Math.round((it.neto / maxNeto) * 100);
          const tag = idx === 0 ? '<span class="badge g" style="font-size:9.5px">MAYOR GANANCIA</span>' : (idx === sorted.length - 1 && sorted.length > 1 ? '<span class="badge a" style="font-size:9.5px">MENOR GANANCIA</span>' : '');
          return `<div class="adm-bar-item" style="margin-bottom:8px">
            <div class="adm-bar-top"><span>${it.lbl} ${tag}</span><strong style="font-family:var(--mono);color:var(--green)">${mxn(it.neto)} (${it.count} ventas)</strong></div>
            <div class="adm-bar-track"><div class="adm-bar-fill" style="width:${w}%;background:${idx===0?'var(--green)':'var(--blue)'}"></div></div>
          </div>`;
        }).join('');
      }
    }

    const rowFin = id('adm-fin-meses-row');
    if(rowFin){
      rowFin.innerHTML = meses.map(mk => {
        const act = mk === targetKey;
        const c = _calcIngresosYGastosMes(mk);
        return `<div onclick="admSeleccionarMesFinanzas('${mk}')" style="min-width:230px;background:${act?'rgba(79,142,247,.12)':'var(--bg3)'};border:1px solid ${act?'var(--blue)':'var(--border)'};border-radius:10px;padding:10px 12px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-shrink:0">
          <div>
            <div style="font-size:12.5px;font-weight:700;color:var(--text)">${_mesLabelFromKey(mk)} ${mk===ahoraKey?'<span class="badge g" style="font-size:9px">ACTUAL</span>':''}</div>
            <div style="font-size:11px;color:var(--text2);font-family:var(--mono);margin-top:2px">Bruto: ${mxn(c.brutoMes)} · Neta: ${mxn(c.neta)}</div>
          </div>
          <button type="button" onclick="event.stopPropagation();admExportarReporteFinanzasPdf('${mk}')" title="Exportar PDF de ${_mesLabelFromKey(mk)}" style="background:var(--bg2);border:1px solid var(--border);color:var(--text);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:4px">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            PDF
          </button>
        </div>`;
      }).join('');
    }

    const freqLbls = { semanal:'Semanal', quincenal:'Quincenal', mensual:'Mensual', anual:'Anual', unico:'Pago único' };
    const gList = id('adm-gastos-list');
    if(gList){
      gList.innerHTML = !_admGastos.length ? '<div class="empty" style="padding:14px">Sin gastos registrados aún.</div>' : _admGastos.map(g => {
        const m = parseFloat(g.monto || 0), eq = _gastoMensualEq(g);
        const sub = (g.frecuencia === 'mensual' || g.frecuencia === 'unico') ? `${freqLbls[g.frecuencia]||g.frecuencia} · ${mxn(m)}` : `${freqLbls[g.frecuencia]||g.frecuencia} · ${mxn(m)} (≈ ${mxn(eq)}/mes)`;
        return `<div class="adm-row-card"><div><div style="font-size:13px;font-weight:700">${g.concepto}</div><div style="font-size:11px;color:var(--text3)">${sub}</div></div><button type="button" class="btn btn-danger btn-sm" onclick="admBorrarGasto(${g.id})">×</button></div>`;
      }).join('');
    }

    const pList = id('adm-pagos-list');
    if(pList){
      const compHeader = `<div class="adm-row-card" style="background:rgba(79,142,247,.08);border-color:rgba(79,142,247,.35);margin-bottom:10px">
        <div style="width:100%">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--blue);margin-bottom:6px">Comparativa Ventas vs. Real en Cuenta (${_mesLabelFromKey(targetKey)})</div>
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px"><span>Total vendido (sin descontar comisión):</span><strong style="font-family:var(--mono);color:var(--amber)">${mxn(bruto)}</strong></div>
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px"><span>Comisión Mercado Pago (con IVA):</span><strong style="font-family:var(--mono);color:var(--red)">-${mxn(comision)}</strong></div>
          <div style="display:flex;justify-content:space-between;font-size:13px;border-top:1px solid var(--border);padding-top:4px"><span>Real en tu cuenta:</span><strong style="font-family:var(--mono);color:var(--green)">${mxn(netoCuenta)}</strong></div>
        </div>
      </div>`;
      if(!calc.pagosMes.length){
        pList.innerHTML = compHeader + '<div class="empty" style="padding:14px">Sin pagos acreditados en este mes.</div>';
      } else {
        pList.innerHTML = compHeader + calc.pagosMes.map(p => {
          const c = _calcComisionYNeto(p);
          const f = new Date(p.creado_en).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' });
          return `<div class="adm-row-card">
            <div>
              <div style="font-size:12.5px;font-weight:700">${p.email}</div>
              <div style="font-size:11px;color:var(--text3)">${f} · ${p.plan.toUpperCase()} (${p.periodo}) · Vendido: ${mxn(c.bruto)} · Com MP: -${mxn(c.comision)}</div>
            </div>
            <div style="text-align:right">
              <div style="font-size:13px;font-weight:800;color:var(--green);font-family:var(--mono)">+${mxn(c.neto)}</div>
              <span class="badge g">acreditado</span>
            </div>
          </div>`;
        }).join('');
      }
    }
  };

  // ── ANALÍTICA DE USUARIOS ──
  function admRenderAnaliticaUsuarios(){
    const meses = _obtenerMesesDisponibles();
    const ahoraKey = _mesKeyFromDate(new Date());
    if(!_selMesUsr || !meses.includes(_selMesUsr)) _selMesUsr = ahoraKey;
    const targetKey = _selMesUsr;
    const clientesActivos = _clientesVerificados();

    const ultimos6 = meses.slice(0, 6).reverse();
    const peakPoints = ultimos6.map(mk => {
      const nuevos = clientesActivos.filter(u => _mesKeyFromDate(new Date(u.creado_en || u.created_at || Date.now())) === mk).length;
      const snap = mk !== ahoraKey ? _admHistMensual.find(h => h.mes_key === mk) : null;
      return {
        key: mk,
        lbl: _mesCortoFromKey(mk),
        val: snap ? Number(snap.nuevos_mes || nuevos) : nuevos
      };
    });
    const peakSvg = _renderSvgPeakChart(peakPoints);
    if(id('adm-usr-peak-chart')) id('adm-usr-peak-chart').innerHTML = peakSvg;
    if(id('adm-dash-peak-chart')) id('adm-dash-peak-chart').innerHTML = peakSvg;

    const [ty, tm] = targetKey.split('-').map(Number);
    const prevMesKey = _mesKeyFromDate(new Date(ty, tm - 2, 1));
    const prevAnioKey = _mesKeyFromDate(new Date(ty - 1, tm - 1, 1));

    const countNuevos = (mk) => {
      const snap = mk !== ahoraKey ? _admHistMensual.find(h => h.mes_key === mk) : null;
      if(snap) return Number(snap.nuevos_mes || 0);
      return clientesActivos.filter(u => _mesKeyFromDate(new Date(u.creado_en || u.created_at || Date.now())) === mk).length;
    };
    const compHtml = _renderComparisonBars(
      _mesLabelFromKey(targetKey), countNuevos(targetKey),
      _mesLabelFromKey(prevMesKey), countNuevos(prevMesKey),
      _mesLabelFromKey(prevAnioKey), countNuevos(prevAnioKey)
    );
    if(id('adm-usr-yoy-chart')) id('adm-usr-yoy-chart').innerHTML = compHtml;
    if(id('adm-dash-yoy-chart')) id('adm-dash-yoy-chart').innerHTML = compHtml;

    const pSel = id('adm-usr-promo-mes');
    const promoMesKey = (pSel && pSel.value) || targetKey;
    if(pSel){
      pSel.innerHTML = meses.map(mk => `<option value="${mk}" ${mk===promoMesKey?'selected':''}>${_mesLabelFromKey(mk)}</option>`).join('');
    }
    const pStats = _statsPromosMes(promoMesKey);
    const pieUsr = id('adm-usr-promos-pie');
    if(pieUsr){
      pieUsr.innerHTML = _renderPromoPieChart(pStats.map(x => ({ lbl: x.lbl, val: x.count })), false);
    }

    const sChart = id('adm-usr-sec-chart');
    if(sChart){
      const snap = targetKey !== ahoraKey ? _admHistMensual.find(h => h.mes_key === targetKey) : null;
      const conteo = (snap && snap.secciones_json) ? { ...snap.secciones_json } : {};
      if(!snap){
        clientesActivos.forEach(u => {
          const uso = u.secciones_uso || {};
          Object.keys(uso).forEach(k => { conteo[k] = (conteo[k] || 0) + (parseInt(uso[k], 10) || 0); });
        });
      }
      const nombres = { principal:'Principal', compras:'Compras TDC', tdc:'Tarjetas (TDC)', msi:'MSI', servicios:'Servicios', deudas:'Deudas y Tandas', otros:'Otros Gastos', ahorro:'Ahorro', extras:'Extras', divisas:'Divisas (USD)' };
      const entries = Object.entries(conteo).sort((a, b) => b[1] - a[1]);
      if(!entries.length){
        sChart.innerHTML = '<div class="empty" style="padding:14px">Sin visitas registradas en este mes.</div>';
      } else {
        const maxV = Math.max(1, entries[0][1]), totV = entries.reduce((a, x) => a + x[1], 0);
        sChart.innerHTML = entries.map(([k, v]) => {
          const w = Math.round((v / maxV) * 100), pct = Math.round((v / totV) * 100);
          return `<div class="adm-bar-item"><div class="adm-bar-top"><span>${nombres[k] || k}</span><strong style="font-family:var(--mono)">${v} visitas (${pct}%)</strong></div><div class="adm-bar-track"><div class="adm-bar-fill" style="width:${w}%;background:var(--purple)"></div></div></div>`;
        }).join('');
      }
    }

    const rowUsr = id('adm-usr-meses-row');
    if(rowUsr){
      rowUsr.innerHTML = meses.map(mk => {
        const act = mk === targetKey;
        const nNuevos = countNuevos(mk);
        return `<div onclick="admSeleccionarMesUsuarios('${mk}')" style="min-width:230px;background:${act?'rgba(79,142,247,.12)':'var(--bg3)'};border:1px solid ${act?'var(--blue)':'var(--border)'};border-radius:10px;padding:10px 12px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-shrink:0">
          <div>
            <div style="font-size:12.5px;font-weight:700;color:var(--text)">${_mesLabelFromKey(mk)} ${mk===ahoraKey?'<span class="badge g" style="font-size:9px">ACTUAL</span>':''}</div>
            <div style="font-size:11px;color:var(--text2);font-family:var(--mono);margin-top:2px">+${nNuevos} nuevos · Total: ${clientesActivos.length}</div>
          </div>
          <button type="button" onclick="event.stopPropagation();admExportarReporteUsuariosPdf('${mk}')" title="Exportar PDF de ${_mesLabelFromKey(mk)}" style="background:var(--bg2);border:1px solid var(--border);color:var(--text);border-radius:7px;padding:5px 8px;font-size:11px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:4px">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            PDF
          </button>
        </div>`;
      }).join('');
    }
  }

  // ── EXPORTACIÓN PDF MULTIPLATAFORMA SIN HOJA EN BLANCO ──
  function _abrirHojaImpresionAdmin(bodyHtml, titulo){
    const win = window.open('', '_blank');
    if(!win){
      alert('Permite ventanas emergentes para descargar/guardar el PDF.');
      return;
    }
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${titulo}</title>
      <style>
        *{box-sizing:border-box;margin:0;padding:0}
        body{font-family:system-ui,-apple-system,sans-serif;background:#ffffff;color:#0f172a;padding:22px}
        .hdr-pdf{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:16px}
        .btn-p{background:#2563eb;color:#fff;border:none;border-radius:7px;padding:8px 14px;font-weight:700;cursor:pointer;font-size:12px}
        @media print{.no-print{display:none!important}body{padding:0}}
      </style></head><body>
      <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;background:#f8fafc;padding:10px 14px;border-radius:8px;border:1px solid #e2e8f0">
        <span style="font-size:12px;color:#334155">En iPhone/Android toca <strong>Compartir → Guardar en Archivos / Imprimir</strong>.</span>
        <button class="btn-p" onclick="window.print()">Guardar PDF / Imprimir</button>
      </div>
      ${bodyHtml}
    </body></html>`);
    win.document.close();
    win.focus();
  }

  function _pdfChartsCss(){
    return `
      .pdf-sec{margin-top:16px;page-break-inside:avoid}
      .pdf-sec-t{font-size:13px;font-weight:800;color:#0f172a;margin-bottom:8px;border-left:4px solid #2563eb;padding-left:8px}
      .pdf-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px}
      .pdf-card{border:1px solid #cbd5e1;border-radius:8px;padding:12px;background:#f8fafc}
      .pdf-bar-row{margin-bottom:8px}
      .pdf-bar-top{display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:3px;color:#1e293b}
      .pdf-bar-track{height:8px;background:#e2e8f0;border-radius:4px;overflow:hidden}
      .pdf-bar-fill{height:100%;border-radius:4px}
    `;
  }

  window.admExportarReporteFinanzasPdf = async function(mesKeyArg = null){
    const targetKey = mesKeyArg || _selMesFin || _mesKeyFromDate(new Date());
    const calc = _calcIngresosYGastosMes(targetKey);
    const snap = targetKey !== _mesKeyFromDate(new Date()) ? _admHistMensual.find(h => h.mes_key === targetKey) : null;
    const bruto = snap ? Number(snap.bruto_mxn || 0) : calc.brutoMes;
    const com = snap ? Number(snap.comision_mp_mxn || 0) : calc.comisionMes;
    const neto = snap ? Number(snap.neto_cuenta_mxn || 0) : calc.netoRealCuenta;
    const gas = snap ? Number(snap.gastos_app_mxn || 0) : calc.gasMes;
    const neta = snap ? Number(snap.ganancia_neta_mxn || 0) : calc.neta;

    const promoList = _statsPromosMes(targetKey);
    const maxCount = Math.max(1, ...promoList.map(x => x.count));
    const maxNeto = Math.max(1, ...promoList.map(x => x.neto));

    const promosConsumoBars = promoList.length ? promoList.map(it => {
      const w = Math.round((it.count / maxCount) * 100);
      return `<div class="pdf-bar-row"><div class="pdf-bar-top"><span>${it.lbl}</span><strong>${it.count} uso(s)</strong></div><div class="pdf-bar-track"><div class="pdf-bar-fill" style="width:${w}%;background:#6366f1"></div></div></div>`;
    }).join('') : '<div style="font-size:11.5px;color:#64748b">Sin promociones usadas en este mes.</div>';

    const promosGananciaBars = promoList.length ? [...promoList].sort((a,b)=>b.neto-a.neto).map((it, idx) => {
      const w = Math.round((it.neto / maxNeto) * 100);
      const tag = idx === 0 ? ' (Mayor ganancia)' : (idx === promoList.length - 1 && promoList.length > 1 ? ' (Menor ganancia)' : '');
      return `<div class="pdf-bar-row"><div class="pdf-bar-top"><span>${it.lbl}${tag}</span><strong style="color:#059669">${mxn(it.neto)}</strong></div><div class="pdf-bar-track"><div class="pdf-bar-fill" style="width:${w}%;background:#10b981"></div></div></div>`;
    }).join('') : '<div style="font-size:11.5px;color:#64748b">Sin ganancias registradas por promoción.</div>';

    const rowsHtml = calc.pagosMes.map(p => {
      const c = _calcComisionYNeto(p);
      return `<tr><td style="padding:7px;border-bottom:1px solid #e2e8f0">${p.email}</td><td style="padding:7px;border-bottom:1px solid #e2e8f0">${p.plan.toUpperCase()} (${p.periodo})</td><td style="padding:7px;border-bottom:1px solid #e2e8f0;text-align:right">${mxn(c.bruto)}</td><td style="padding:7px;border-bottom:1px solid #e2e8f0;text-align:right;color:#b45309">-${mxn(c.comision)}</td><td style="padding:7px;border-bottom:1px solid #e2e8f0;text-align:right;color:#059669;font-weight:700">${mxn(c.neto)}</td></tr>`;
    }).join('') || '<tr><td colspan="5" style="padding:10px;text-align:center;color:#64748b">Sin pagos acreditados en este mes</td></tr>';

    const bodyHtml = `
      <style>${_pdfChartsCss()}</style>
      <div class="hdr-pdf">
        <div>
          <div style="font-size:19px;font-weight:800">Woltrol — Reporte Financiero (${_mesLabelFromKey(targetKey)})</div>
          <div style="font-size:11px;color:#475569">Generado el ${new Date().toLocaleDateString('es-MX')}</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px">
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:9px"><div style="font-size:9px;color:#64748b;font-weight:700">BRUTO SIN COMISIÓN</div><div style="font-size:16px;font-weight:800;margin-top:3px">${mxn(bruto)}</div></div>
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:9px"><div style="font-size:9px;color:#64748b;font-weight:700">NETO EN CUENTA (-MP)</div><div style="font-size:16px;font-weight:800;color:#2563eb;margin-top:3px">${mxn(neto)}</div></div>
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:9px"><div style="font-size:9px;color:#64748b;font-weight:700">GASTOS OPERATIVOS</div><div style="font-size:16px;font-weight:800;color:#dc2626;margin-top:3px">${mxn(gas)}</div></div>
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:9px"><div style="font-size:9px;color:#64748b;font-weight:700">GANANCIA NETA REAL</div><div style="font-size:16px;font-weight:800;color:#059669;margin-top:3px">${mxn(neta)}</div></div>
      </div>
      <div class="pdf-grid-2">
        <div class="pdf-card">
          <div class="pdf-sec-t">Gráfica: Promociones Más Consumidas</div>
          ${promosConsumoBars}
        </div>
        <div class="pdf-card">
          <div class="pdf-sec-t">Gráfica: Ganancia por Promoción</div>
          ${promosGananciaBars}
        </div>
      </div>
      <div class="pdf-sec">
        <div class="pdf-sec-t">Detalle de Ventas Acreditadas</div>
        <table style="width:100%;border-collapse:collapse;font-size:11.5px">
          <thead><tr style="background:#f8fafc"><th style="padding:7px;text-align:left">Usuario</th><th style="padding:7px;text-align:left">Plan</th><th style="padding:7px;text-align:right">Bruto</th><th style="padding:7px;text-align:right">Comisión MP</th><th style="padding:7px;text-align:right">Neto Cuenta</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>`;
    _abrirHojaImpresionAdmin(bodyHtml, `Woltrol-Finanzas-${targetKey}`);
  };

  window.admExportarReporteUsuariosPdf = async function(mesKeyArg = null){
    const targetKey = mesKeyArg || _selMesUsr || _mesKeyFromDate(new Date());
    const clientes = _clientesVerificados();
    const nuevos = clientes.filter(u => _mesKeyFromDate(new Date(u.creado_en || u.created_at || Date.now())) === targetKey).length;
    const peakHtml = id('adm-usr-peak-chart')?.innerHTML || '';
    const yoyHtml = id('adm-usr-yoy-chart')?.innerHTML || '';
    const secHtml = id('adm-usr-sec-chart')?.innerHTML || '';
    const promoList = _statsPromosMes(targetKey);
    const maxP = Math.max(1, ...promoList.map(x => x.count));
    const promoBars = promoList.length ? promoList.map(it => {
      const w = Math.round((it.count / maxP) * 100);
      return `<div class="pdf-bar-row"><div class="pdf-bar-top"><span>${it.lbl}</span><strong>${it.count} usuario(s)</strong></div><div class="pdf-bar-track"><div class="pdf-bar-fill" style="width:${w}%;background:#2563eb"></div></div></div>`;
    }).join('') : '<div style="font-size:11.5px;color:#64748b">Sin registros por promoción en este mes.</div>';

    const bodyHtml = `
      <style>${_pdfChartsCss()}</style>
      <div class="hdr-pdf">
        <div>
          <div style="font-size:19px;font-weight:800">Woltrol — Analítica de Usuarios (${_mesLabelFromKey(targetKey)})</div>
          <div style="font-size:11px;color:#475569">Generado el ${new Date().toLocaleDateString('es-MX')}</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px">
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:9px"><div style="font-size:9px;color:#64748b;font-weight:700">CLIENTES VERIFICADOS</div><div style="font-size:16px;font-weight:800;margin-top:3px">${clientes.length}</div></div>
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:9px"><div style="font-size:9px;color:#64748b;font-weight:700">NUEVOS EN EL MES</div><div style="font-size:16px;font-weight:800;color:#2563eb;margin-top:3px">+${nuevos}</div></div>
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:9px"><div style="font-size:9px;color:#64748b;font-weight:700">PRO DE PAGA</div><div style="font-size:16px;font-weight:800;color:#059669;margin-top:3px">${clientes.filter(u=>_tipoPlan(u)==='pago').length}</div></div>
      </div>
      <div class="pdf-grid-2">
        <div class="pdf-card">
          <div class="pdf-sec-t">Gráfica de Picos: Nuevos Usuarios</div>
          <div style="background:#0f172a;padding:8px;border-radius:6px">${peakHtml}</div>
        </div>
        <div class="pdf-card">
          <div class="pdf-sec-t">Comparativa Vs Mes y Año Anterior</div>
          ${yoyHtml}
        </div>
      </div>
      <div class="pdf-grid-2">
        <div class="pdf-card">
          <div class="pdf-sec-t">Usuarios por Promoción</div>
          ${promoBars}
        </div>
        <div class="pdf-card">
          <div class="pdf-sec-t">Popularidad de Secciones</div>
          ${secHtml}
        </div>
      </div>`;
    _abrirHojaImpresionAdmin(bodyHtml, `Woltrol-Usuarios-${targetKey}`);
  };

  // Filtrar no verificados del conteo activo principal
  const _origRenderUsuarios = window.admRenderUsuarios;
  window.admRenderUsuarios = function(){
    const tbody = id('adm-clientes-tbody'); if(!tbody) return;
    const todosClientes = _admPerfiles.filter(u => u.rol === 'user' && !u.baja_permanente);
    const noVerif = todosClientes.filter(u => (!u.total_sesiones || Number(u.total_sesiones) === 0) && !u.ultima_actividad);

    if(_usrFilter === 'no_verificados'){
      const q = (id('adm-usr-search')?.value || '').trim().toLowerCase();
      const listNv = noVerif.filter(u => !q || (u.email||'').toLowerCase().includes(q) || (u.nombre||'').toLowerCase().includes(q));
      if(!listNv.length){
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:20px">Sin correos pendientes de verificación.</td></tr>';
        return;
      }
      tbody.innerHTML = listNv.map(u => {
        const fCrea = (u.creado_en || u.created_at) ? new Date(u.creado_en || u.created_at).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' }) : '—';
        return `<tr style="opacity:.75">
          <td><div style="font-weight:700">${u.email||'Sin correo'} <span class="badge a">SIN VERIFICAR OTP</span></div></td>
          <td><span class="plan-pill pill-free">FREE</span></td>
          <td>—</td>
          <td>${fCrea}</td>
          <td>0 sesiones</td>
          <td style="text-align:right"><button type="button" class="btn btn-g btn-sm" onclick="admAbrirModalUsuario('${u.id}')">Gestionar</button></td>
        </tr>`;
      }).join('');
      return;
    }

    const backupPerfiles = _admPerfiles;
    _admPerfiles = _admPerfiles.filter(u => !noVerif.includes(u));
    _origRenderUsuarios();
    _admPerfiles = backupPerfiles;
    admRenderAnaliticaUsuarios();
  };

  // Render de Promociones Activas con botones Pausar, Detener (al histórico) y × (borrar)
  const _origRenderPreciosYPromos = admRenderPreciosYPromos;
  admRenderPreciosYPromos = function(){
    _origRenderPreciosYPromos();
    const list = id('adm-promos-list'); if(!list) return;
    if(!_admPromos.length) return;
    const ahora = new Date();
    list.innerHTML = _admPromos.map(pr => {
      const caducada = pr.vigencia_hasta && new Date(pr.vigencia_hasta) < ahora;
      return `<div class="adm-row-card">
        <div style="flex:1;min-width:210px">
          <div style="font-size:13px;font-weight:700">${pr.titulo} ${caducada?'<span class="badge r">CADUCADA</span>':(pr.activo?'<span class="badge g">ACTIVA</span>':'<span class="badge a">PAUSADA</span>')}</div>
          <div style="font-size:11.5px;color:var(--text2);margin-top:2px">${_descLabel(pr)} · Para: <strong>${_audLabel(pr)}</strong>${pr.vigencia_hasta?' · Reclamar hasta: '+new Date(pr.vigencia_hasta).toLocaleDateString('es-MX'):' · Sin fecha límite'}</div>
          ${pr.mostrar_banner?`<div style="font-size:11px;color:var(--blue);margin-top:2px">Banner: "${pr.texto_banner||_descLabel(pr)}"</div>`:''}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-g btn-sm" onclick="admTogglePromo(${pr.id},${!pr.activo})">${pr.activo?'Pausar':'Reanudar'}</button>
          <button type="button" class="btn btn-g btn-sm" style="color:var(--amber);border-color:rgba(251,191,36,.35)" onclick="admDetenerPromo(${pr.id})">Detener</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="admBorrarPromo(${pr.id})">×</button>
        </div>
      </div>`;
    }).join('');
    admRenderHistPromos();
  };

  // Anuncios, Opiniones e Histórico en Admin
  let _admAnuncios = [];
  let _admOpiniones = [];

  async function _cargarAnunciosYOpinionesAdmin(){
    try {
      const [anR, opR, hmR, phR] = await Promise.all([
        supa.from('admin_anuncios').select('*').order('creado_en', { ascending: false }).limit(30),
        supa.from('opiniones_app').select('*').order('creado_en', { ascending: false }).limit(50),
        supa.from('admin_historial_mensual').select('*').order('mes_key', { ascending: false }).limit(24),
        supa.from('admin_promos_historico').select('*').order('creado_en', { ascending: false }).limit(60)
      ]);
      _admAnuncios = anR.data || [];
      _admOpiniones = opR.data || [];
      _admHistMensual = hmR.data || [];
      _admPromosHist = phR.data || [];
      _renderAnunciosAdmin();
      _renderOpinionesAdmin();
      await _sincronizarSnapshotMensualActual();
      admRenderDashboard();
      admRenderFinanzas();
      admRenderAnaliticaUsuarios();
      admRenderHistPromos();
    } catch(_){}
  }

  function _renderAnunciosAdmin(){
    const el = id('adm-anuncios-list'); if(!el) return;
    if(!_admAnuncios.length){ el.innerHTML = '<div class="empty">Sin anuncios creados.</div>'; return; }
    el.innerHTML = _admAnuncios.map(a => `
      <div class="adm-row-card">
        <div>
          <div style="font-size:13px;font-weight:700">${a.titulo} ${a.activo?'<span class="badge g">ACTIVO</span>':'<span class="badge a">INACTIVO</span>'} ${a.obligatorio_inicio?'<span class="badge r">OBLIGATORIO INICIO</span>':''}</div>
          <div style="font-size:11.5px;color:var(--text2);margin-top:2px">${a.mensaje}</div>
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" class="btn btn-g btn-sm" onclick="admToggleAnuncio(${a.id},${!a.activo})">${a.activo?'Pausar':'Activar'}</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="admBorrarAnuncio(${a.id})">×</button>
        </div>
      </div>`).join('');
  }

  function _renderOpinionesAdmin(){
    const el = id('adm-opiniones-list'); if(!el) return;
    if(!_admOpiniones.length){ el.innerHTML = '<div class="empty">Aún no hay opiniones ni reportes de usuarios.</div>'; return; }
    el.innerHTML = _admOpiniones.map(o => {
      const f = new Date(o.creado_en).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' });
      const stars = '★'.repeat(Math.max(1, Math.min(5, o.calificacion || 5))) + '☆'.repeat(Math.max(0, 5 - (o.calificacion || 5)));
      return `<div class="adm-row-card">
        <div style="width:100%">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <strong>${o.nombre || o.email || 'Usuario'} <span class="badge b">${o.plan_usuario||'FREE'}</span> <span style="color:#FBBF24;letter-spacing:1px">${stars}</span></strong>
            <span style="font-size:11px;color:var(--text3)">${f} · ${o.origen==='dia_10'?'Alerta Día 10':'Menú Usuario'}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text);margin-top:6px;line-height:1.45">${o.comentario}</div>
        </div>
      </div>`;
    }).join('');
  }

  window.admCrearAnuncio = async function(){
    const titulo = (id('adm-an-titulo')?.value || '').trim();
    const mensaje = (id('adm-an-msg')?.value || '').trim();
    const tipo = id('adm-an-tipo')?.value || 'aviso';
    const obligatorio_inicio = !!(id('adm-an-oblig')?.checked);
    const mostrar_en_notis = !!(id('adm-an-notis')?.checked);
    if(!titulo || !mensaje){ alert('Escribe título y mensaje del anuncio.'); return; }
    const { error } = await supa.from('admin_anuncios').insert({ titulo, mensaje, tipo, obligatorio_inicio, mostrar_en_notis, activo: true });
    if(error){ alert('Error: ' + error.message); return; }
    id('adm-an-titulo').value = ''; id('adm-an-msg').value = '';
    await _cargarAnunciosYOpinionesAdmin();
    alert('Anuncio publicado.');
  };
  window.admToggleAnuncio = async function(aid, activo){ await supa.from('admin_anuncios').update({ activo }).eq('id', aid); await _cargarAnunciosYOpinionesAdmin(); };
  window.admBorrarAnuncio = async function(aid){ if(confirm('¿Eliminar este anuncio?')){ await supa.from('admin_anuncios').delete().eq('id', aid); await _cargarAnunciosYOpinionesAdmin(); } };

  const _origAbrirAdmin = window.abrirAdmin;
  window.abrirAdmin = async function(){
    await _origAbrirAdmin();
    await _cargarAnunciosYOpinionesAdmin();
  };

  const _origAdmRefrescar = window.admRefrescar;
  window.admRefrescar = async function(){
    await _origAdmRefrescar();
    await _cargarAnunciosYOpinionesAdmin();
  };

  // Opiniones de usuario (5 estrellas + tipo mejora/opinion/bug + alerta día 10)
  let _opOrigenActual = 'menu';
  window.setOpinionStar = function(n){
    if(id('op-rating')) id('op-rating').value = String(n);
    document.querySelectorAll('#op-stars-row [data-star]').forEach(el => {
      const s = parseInt(el.dataset.star, 10);
      el.style.color = s <= n ? '#FBBF24' : 'var(--text3)';
    });
  };

  window.abrirModalOpinion = function(origen='menu'){
    _opOrigenActual = origen;
    const pm = id('profile-menu'); if(pm){ pm.classList.remove('open'); pm.style.display='none'; }
    const spm = id('sb-profile-menu'); if(spm){ spm.classList.remove('open'); spm.style.display='none'; }
    if(id('op-modal-title')) id('op-modal-title').textContent = origen === 'dia_10' ? '¡Ya llevas 10 días con Woltrol!' : 'Opiniones, Mejoras o Reportar Bug';
    if(id('op-modal-sub')) id('op-modal-sub').textContent = origen === 'dia_10' ? '¿Te está gustando la app? Califícanos con estrellas y cuéntanos qué mejorarías.' : 'Califica tu experiencia, sugiere una mejora o reporta algún bug.';
    if(id('op-texto')) id('op-texto').value = '';
    window.setOpinionStar(5);
    openModal('m-opinion');
  };

  window.enviarOpinionUsuario = async function(){
    const rawTxt = (id('op-texto')?.value || '').trim();
    const tipo = id('op-tipo')?.value || 'mejora';
    const calificacion = parseInt(id('op-rating')?.value || '5', 10);
    if(!rawTxt){ alert('Escribe tu comentario o reporte antes de enviar.'); return; }
    const prefijo = tipo === 'bug' ? '[BUG] ' : (tipo === 'mejora' ? '[MEJORA] ' : '[OPINIÓN] ');
    const planTag = (CURRENT_USER && (CURRENT_USER.plan === 'pro' || CURRENT_USER.plan_vitalicio)) ? 'PRO' : 'FREE';
    const { error } = await supa.from('opiniones_app').insert({
      auth_id: CURRENT_USER?.auth_id || null,
      email: CURRENT_USER?.email || '',
      nombre: ((CURRENT_USER?.nombre||'')+' '+(CURRENT_USER?.apellido||'')).trim() || CURRENT_USER?.username || 'Usuario',
      plan_usuario: planTag,
      calificacion,
      comentario: prefijo + rawTxt,
      origen: _opOrigenActual
    });
    if(error){ alert('Error al enviar: ' + error.message); return; }
    if(CURRENT_USER) localStorage.setItem('woltrol_op_done_' + CURRENT_USER.auth_id, '1');
    closeModal('m-opinion');
    alert('¡Gracias! Tu comentario se envió al equipo de Woltrol.');
  };

})();