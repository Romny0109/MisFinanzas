// ═══════════════════════════════════════════════════════
// WOLTROL — FASE 3: PANEL DE ADMINISTRACIÓN REAL (MODO ADMIN)
// ═══════════════════════════════════════════════════════
(function(){
  'use strict';

  let _admPerfiles = [];
  let _admGastos = [];
  let _admPagos = [];
  let _admPromos = [];
  let _admTickets = [];
  let _admPrecios = { precio_mensual: 49, precio_anual: 449 };

  function _esAdmin(){
    return CURRENT_USER && (CURRENT_USER.rol === 'superadmin' || CURRENT_USER.rol === 'admin');
  }
  function _esSuperadmin(){
    return CURRENT_USER && CURRENT_USER.rol === 'superadmin';
  }

  // ── ENTRAR / SALIR DE MODO ADMIN ────────────────────────
  window.abrirAdmin = async function(){
    if(!_esAdmin()) return;
    const pm = id('profile-menu'); if(pm){ pm.classList.remove('open'); pm.style.display='none'; }
    const spm = id('sb-profile-menu'); if(spm){ spm.classList.remove('open'); spm.style.display='none'; }

    if(id('app-wrapper')) id('app-wrapper').style.display = 'none';
    if(id('admin-mode-wrapper')) id('admin-mode-wrapper').style.display = 'block';
    document.body.style.overflow = 'auto';

    if(id('adm-role-lbl')){
      id('adm-role-lbl').textContent = _esSuperadmin() ? 'Superadmin · Control Total' : 'Admin · Colaborador';
    }
    if(id('adm-add-admin-box')){
      id('adm-add-admin-box').style.display = _esSuperadmin() ? 'block' : 'none';
    }

    switchAdminTab('resumen');
    await admCargarTodo();
  };

  window.salirModoAdmin = function(){
    if(id('admin-mode-wrapper')) id('admin-mode-wrapper').style.display = 'none';
    if(id('app-wrapper')) id('app-wrapper').style.display = '';
    document.body.style.overflow = '';
  };

  window.switchAdminTab = function(tab){
    document.querySelectorAll('.adm-ntab').forEach(b => b.classList.toggle('on', b.dataset.atab === tab));
    document.querySelectorAll('.adm-pane').forEach(p => {
      const act = p.id === 'apane-' + tab;
      p.style.display = act ? 'block' : 'none';
      p.classList.toggle('on', act);
    });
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

      admRenderResumen();
      admRenderUsuarios();
      admRenderEquipo();
      admRenderPreciosYPromos();
      admRenderSoporte();
    } catch(e){
      console.error('admCargarTodo error:', e);
      alert('Error cargando datos del panel admin.');
    }
  }

  // ── 1. RESUMEN, VENTAS Y GASTOS CON PRORRATEO ───────────
  function admRenderResumen(){
    const ahora = new Date();
    const mesAct = ahora.getMonth(), anioAct = ahora.getFullYear();

    const pagosMes = _admPagos.filter(p => {
      if(p.estado !== 'aprobado') return false;
      const d = new Date(p.creado_en);
      return d.getMonth() === mesAct && d.getFullYear() === anioAct;
    });
    const ingMes = pagosMes.reduce((a, p) => a + parseFloat(p.monto_mxn || 0), 0);

    // Gastos prorrateados al mes
    const gasMes = _admGastos.filter(g => g.activo !== false).reduce((a, g) => {
      const m = parseFloat(g.monto || 0);
      if(g.frecuencia === 'anual') return a + (m / 12);
      if(g.frecuencia === 'unico'){
        const d = new Date(g.creado_en);
        return (d.getMonth() === mesAct && d.getFullYear() === anioAct) ? a + m : a;
      }
      return a + m; // mensual
    }, 0);

    const neta = ingMes - gasMes;
    const clientes = _admPerfiles.filter(u => u.rol === 'user');
    const nPro = clientes.filter(u => u.plan === 'pro' || u.plan_vitalicio).length;
    const nFree = clientes.length - nPro;

    if(id('adm-kpi-ing')) id('adm-kpi-ing').textContent = mxn(ingMes);
    if(id('adm-kpi-ing-sub')) id('adm-kpi-ing-sub').textContent = `${pagosMes.length} pago(s) aprobado(s)`;
    if(id('adm-kpi-gas')) id('adm-kpi-gas').textContent = mxn(gasMes);
    if(id('adm-kpi-net')){
      id('adm-kpi-net').textContent = (neta < 0 ? '-' : '') + mxn(neta);
      id('adm-kpi-net').className = 'adm-kpi-v ' + (neta >= 0 ? 'g' : 'r');
    }
    if(id('adm-kpi-usr')) id('adm-kpi-usr').textContent = String(clientes.length);
    if(id('adm-kpi-usr-sub')) id('adm-kpi-usr-sub').textContent = `${nFree} Free · ${nPro} Pro`;

    // Lista de gastos
    const gList = id('adm-gastos-list');
    if(gList){
      if(!_admGastos.length){
        gList.innerHTML = '<div class="empty" style="padding:14px">Sin gastos registrados aún.</div>';
      } else {
        gList.innerHTML = _admGastos.map(g => {
          const m = parseFloat(g.monto || 0);
          const mesEq = g.frecuencia === 'anual' ? (m / 12) : m;
          return `<div class="adm-row-card">
            <div>
              <div style="font-size:13px;font-weight:700">${g.concepto}</div>
              <div style="font-size:11px;color:var(--text3)">${g.frecuencia.toUpperCase()} · ${mxn(m)}${g.frecuencia==='anual' ? ` (≈ ${mxn(mesEq)}/mes)` : ''}</div>
            </div>
            <button type="button" class="btn btn-danger btn-sm" onclick="admBorrarGasto(${g.id})">×</button>
          </div>`;
        }).join('');
      }
    }

    // Lista de pagos
    const pList = id('adm-pagos-list');
    if(pList){
      if(!_admPagos.length){
        pList.innerHTML = '<div class="empty" style="padding:18px">Aún no hay ventas registradas. Se llenará automáticamente en la Fase 4 con Mercado Pago.</div>';
      } else {
        pList.innerHTML = _admPagos.map(p => {
          const f = new Date(p.creado_en).toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' });
          return `<div class="adm-row-card">
            <div>
              <div style="font-size:12.5px;font-weight:700">${p.email}</div>
              <div style="font-size:11px;color:var(--text3)">${f} · ${p.plan.toUpperCase()} (${p.periodo})</div>
            </div>
            <div style="text-align:right">
              <div style="font-size:13px;font-weight:800;color:var(--green);font-family:var(--mono)">+${mxn(p.monto_mxn)}</div>
              <span class="badge ${p.estado==='aprobado'?'g':'a'}">${p.estado}</span>
            </div>
          </div>`;
        }).join('');
      }
    }
  }

  window.admAgregarGasto = async function(){
    const concepto = (id('adm-g-concepto')?.value || '').trim();
    const monto = parseFloat(id('adm-g-monto')?.value) || 0;
    const frecuencia = id('adm-g-freq')?.value || 'mensual';
    if(!concepto || monto <= 0){ alert('Ingresa concepto y monto válido.'); return; }
    const { error } = await supa.from('admin_gastos').insert({ concepto, monto, frecuencia });
    if(error){ alert('Error: ' + error.message); return; }
    id('adm-g-concepto').value = '';
    id('adm-g-monto').value = '';
    await admCargarTodo();
  };

  window.admBorrarGasto = async function(gid){
    if(!confirm('¿Eliminar este gasto?')) return;
    await supa.from('admin_gastos').delete().eq('id', gid);
    await admCargarTodo();
  };

  // ── 2. USUARIOS (CLIENTES) ──────────────────────────────
  window.admRenderUsuarios = function(){
    const el = id('adm-clientes-list');
    if(!el) return;
    const q = (id('adm-usr-search')?.value || '').trim().toLowerCase();
    const clientes = _admPerfiles.filter(u => u.rol === 'user').filter(u => {
      if(!q) return true;
      return (u.email||'').toLowerCase().includes(q) || (u.nombre||'').toLowerCase().includes(q) || (u.apellido||'').toLowerCase().includes(q);
    });
    if(!clientes.length){
      el.innerHTML = '<div class="empty">Sin clientes encontrados.</div>';
      return;
    }
    el.innerHTML = clientes.map(u => {
      const esPro = u.plan === 'pro' || u.plan_vitalicio;
      const planBadge = u.plan_vitalicio ? '<span class="badge g">PRO VITALICIO</span>'
        : (esPro ? `<span class="badge g">PRO${u.plan_vence_el ? ' · hasta ' + new Date(u.plan_vence_el).toLocaleDateString('es-MX') : ''}</span>`
        : '<span class="badge b">FREE</span>');
      const activo = u.activo !== false;
      return `<div class="adm-row-card">
        <div style="flex:1;min-width:200px">
          <div style="font-size:13px;font-weight:700">${(u.nombre||'') + ' ' + (u.apellido||'')} ${planBadge} ${activo ? '' : '<span class="badge r">SUSPENDIDO</span>'}</div>
          <div style="font-size:11.5px;color:var(--text2)">${u.email || '—'}${u.telefono ? ' · Tel: ' + u.telefono : ''}</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-g btn-sm" onclick="admSetPlan('${u.id}','free',false)">Free</button>
          <button type="button" class="btn btn-success btn-sm" onclick="admSetPlan('${u.id}','pro',false)">Pro 30d</button>
          <button type="button" class="btn btn-p btn-sm" onclick="admSetPlan('${u.id}','pro',true)">Pro Vitalicio</button>
          <button type="button" class="btn btn-g btn-sm" onclick="admEnviarResetPass('${(u.email||'').replace(/'/g,'')}')">Reset Pass</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="admToggleActivo('${u.id}',${!activo})">${activo ? 'Suspender' : 'Reactivar'}</button>
        </div>
      </div>`;
    }).join('');
  };

  window.admSetPlan = async function(uid, plan, vitalicio){
    const payload = { plan, plan_vitalicio: !!vitalicio, plan_vence_el: null };
    if(plan === 'pro' && !vitalicio){
      const d = new Date(); d.setDate(d.getDate() + 30);
      payload.plan_vence_el = d.toISOString();
    }
    const { error } = await supa.from('perfiles').update(payload).eq('id', uid);
    if(error){ alert('Error: ' + error.message); return; }
    await admCargarTodo();
  };

  window.admToggleActivo = async function(uid, nuevoEstado){
    const { error } = await supa.from('perfiles').update({ activo: nuevoEstado }).eq('id', uid);
    if(error){ alert('Error: ' + error.message); return; }
    await admCargarTodo();
  };

  window.admEnviarResetPass = async function(email){
    if(!email) return;
    if(!confirm(`¿Enviar correo de restablecimiento de contraseña a ${email}?`)) return;
    const { error } = await supa.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if(error) alert('Error: ' + error.message);
    else alert('✅ Correo de restablecimiento enviado a ' + email);
  };

  // ── 3. EQUIPO / ADMINS ──────────────────────────────────
  function admRenderEquipo(){
    const el = id('adm-equipo-list');
    if(!el) return;
    const equipo = _admPerfiles.filter(u => u.rol === 'superadmin' || u.rol === 'admin');
    el.innerHTML = equipo.map(u => {
      const esSup = u.rol === 'superadmin';
      return `<div class="adm-row-card">
        <div>
          <div style="font-size:13px;font-weight:700">${(u.nombre||'') + ' ' + (u.apellido||'')} <span class="badge ${esSup?'a':'p'}">${u.rol.toUpperCase()}</span> <span class="badge g">PRO VITALICIO</span></div>
          <div style="font-size:11.5px;color:var(--text2)">${u.email || '—'}</div>
        </div>
        <div>
          ${(!esSup && _esSuperadmin()) ? `<button type="button" class="btn btn-danger btn-sm" onclick="admQuitarAdmin('${u.id}')">Quitar Admin</button>` : '<span style="font-size:11px;color:var(--text3)">Protegido</span>'}
        </div>
      </div>`;
    }).join('');
  }

  window.admPromoverAdmin = async function(){
    if(!_esSuperadmin()) return;
    const email = (id('adm-promote-email')?.value || '').trim().toLowerCase();
    if(!email){ alert('Escribe el correo del usuario.'); return; }
    const target = _admPerfiles.find(u => (u.email||'').toLowerCase() === email);
    if(!target){ alert('Ese usuario aún no está registrado en Woltrol.'); return; }
    const { error } = await supa.from('perfiles').update({ rol: 'admin', plan: 'pro', plan_vitalicio: true }).eq('id', target.id);
    if(error){ alert('Error: ' + error.message); return; }
    id('adm-promote-email').value = '';
    await admCargarTodo();
    alert('✅ Usuario promovido a Admin con Pro vitalicio.');
  };

  window.admQuitarAdmin = async function(uid){
    if(!_esSuperadmin()) return;
    if(!confirm('¿Quitar permisos de Admin y pasarlo a usuario normal?')) return;
    const { error } = await supa.from('perfiles').update({ rol: 'user', plan: 'free', plan_vitalicio: false }).eq('id', uid);
    if(error){ alert('Error: ' + error.message); return; }
    await admCargarTodo();
  };

  // ── 4. PRECIOS Y PROMOCIONES / BANNERS ──────────────────
  window.admCalcAhorroAnual = function(){
    const m = parseFloat(id('adm-p-mes')?.value) || 0;
    const a = parseFloat(id('adm-p-anio')?.value) || 0;
    const lbl = id('adm-p-ahorro-lbl');
    if(!lbl) return;
    if(m <= 0 || a <= 0){ lbl.textContent = 'Ingresa ambos precios para calcular el ahorro.'; return; }
    const doce = m * 12;
    const ahorro = Math.max(0, doce - a);
    const pct = doce > 0 ? Math.round((ahorro / doce) * 100) : 0;
    lbl.innerHTML = `12 meses normales: <strong>${mxn(doce)}</strong> · Ahorro con anual: <strong style="color:var(--green)">${mxn(ahorro)} (${pct}% OFF)</strong>`;
  };

  function admRenderPreciosYPromos(){
    if(id('adm-p-mes')) id('adm-p-mes').value = _admPrecios.precio_mensual || 49;
    if(id('adm-p-anio')) id('adm-p-anio').value = _admPrecios.precio_anual || 449;
    admCalcAhorroAnual();

    const list = id('adm-promos-list');
    if(!list) return;
    if(!_admPromos.length){
      list.innerHTML = '<div class="empty" style="padding:14px">Sin promociones creadas aún.</div>';
      return;
    }
    const ahora = new Date();
    list.innerHTML = _admPromos.map(pr => {
      const caducada = pr.vigencia_hasta && new Date(pr.vigencia_hasta) < ahora;
      return `<div class="adm-row-card">
        <div style="flex:1;min-width:200px">
          <div style="font-size:13px;font-weight:700">${pr.titulo} ${pr.codigo ? `<span class="badge p">${pr.codigo}</span>` : ''} ${caducada ? '<span class="badge r">CADUCADA</span>' : (pr.activo ? '<span class="badge g">ACTIVA</span>' : '<span class="badge a">PAUSADA</span>')}</div>
          <div style="font-size:11px;color:var(--text2);margin-top:2px">Tipo: ${pr.tipo} · Valor: ${pr.valor} · Duración: ${pr.duracion_meses} mes(es)${pr.vigencia_hasta ? ' · Vence: ' + new Date(pr.vigencia_hasta).toLocaleDateString('es-MX') : ''}</div>
          ${pr.mostrar_banner ? `<div style="font-size:11px;color:var(--blue);margin-top:2px">Banner: "${pr.texto_banner || pr.titulo}"</div>` : ''}
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" class="btn btn-g btn-sm" onclick="admTogglePromo(${pr.id},${!pr.activo})">${pr.activo ? 'Pausar' : 'Activar'}</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="admBorrarPromo(${pr.id})">×</button>
        </div>
      </div>`;
    }).join('');
  }

  window.admGuardarPrecios = async function(){
    const precio_mensual = parseFloat(id('adm-p-mes')?.value) || 0;
    const precio_anual = parseFloat(id('adm-p-anio')?.value) || 0;
    if(precio_mensual <= 0 || precio_anual <= 0){ alert('Ingresa precios válidos.'); return; }
    const { error } = await supa.from('admin_config_precios').upsert({
      id: 1, precio_mensual, precio_anual, actualizado_en: new Date().toISOString()
    });
    if(error){ alert('Error: ' + error.message); return; }
    alert('✅ Precios actualizados correctamente.');
    await admCargarTodo();
  };

  window.admCrearPromocion = async function(){
    const titulo = (id('adm-pr-titulo')?.value || '').trim();
    const codigo = (id('adm-pr-codigo')?.value || '').trim().toUpperCase() || null;
    const tipo = id('adm-pr-tipo')?.value || 'porcentaje';
    const valor = parseFloat(id('adm-pr-valor')?.value) || 0;
    const duracion_meses = parseInt(id('adm-pr-dur')?.value) || 1;
    const vigRaw = id('adm-pr-vig')?.value || '';
    const vigencia_hasta = vigRaw ? new Date(vigRaw + 'T23:59:59').toISOString() : null;
    const mostrar_banner = !!(id('adm-pr-banner')?.checked);
    const texto_banner = (id('adm-pr-btxt')?.value || '').trim();
    if(!titulo){ alert('Escribe un título para la promoción.'); return; }
    const { error } = await supa.from('admin_promociones').insert({
      titulo, codigo, tipo, valor, duracion_meses, vigencia_hasta, mostrar_banner, texto_banner, activo: true
    });
    if(error){ alert('Error: ' + error.message); return; }
    id('adm-pr-titulo').value = ''; id('adm-pr-codigo').value = ''; id('adm-pr-valor').value = '';
    if(id('adm-pr-banner')) id('adm-pr-banner').checked = false;
    if(id('adm-pr-btxt-wrap')) id('adm-pr-btxt-wrap').style.display = 'none';
    await admCargarTodo();
  };

  window.admTogglePromo = async function(pid, activo){
    await supa.from('admin_promociones').update({ activo }).eq('id', pid);
    await admCargarTodo();
  };
  window.admBorrarPromo = async function(pid){
    if(!confirm('¿Eliminar esta promoción?')) return;
    await supa.from('admin_promociones').delete().eq('id', pid);
    await admCargarTodo();
  };

  // ── 5. BANDEJA DE SOPORTE (PRIORIZANDO PRO) ─────────────
  window.admRenderSoporte = function(){
    const el = id('adm-soporte-list');
    const badge = id('adm-sup-badge');
    const abiertos = _admTickets.filter(t => t.estado === 'abierto').length;
    if(badge){
      badge.textContent = String(abiertos);
      badge.style.display = abiertos > 0 ? 'inline-block' : 'none';
    }
    if(!el) return;
    const filtro = id('adm-sup-filtro')?.value || 'todos';
    let lista = [..._admTickets];
    if(filtro === 'abierto' || filtro === 'resuelto') lista = lista.filter(t => t.estado === filtro);
    else if(filtro === 'PRO' || filtro === 'FREE') lista = lista.filter(t => (t.plan_usuario || 'FREE') === filtro);

    // Ordenar: PRO abiertos primero
    lista.sort((a, b) => {
      const pa = (a.plan_usuario === 'PRO' && a.estado === 'abierto') ? 0 : 1;
      const pb = (b.plan_usuario === 'PRO' && b.estado === 'abierto') ? 0 : 1;
      return pa - pb;
    });

    if(!lista.length){
      el.innerHTML = '<div class="empty" style="padding:18px">Sin tickets en esta vista.</div>';
      return;
    }
    el.innerHTML = lista.map(t => {
      const esPro = (t.plan_usuario || 'FREE') === 'PRO';
      const estCls = t.estado === 'resuelto' ? 'g' : (t.estado === 'respondido' ? 'b' : 'a');
      const fecha = new Date(t.creado_en).toLocaleDateString('es-MX', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
      return `<div class="ticket-card" style="border-left:3px solid ${esPro?'var(--green)':'var(--blue)'}">
        <div class="ticket-hdr">
          <div class="ticket-subj">${t.asunto} <span class="badge ${esPro?'g':'b'}">${t.plan_usuario||'FREE'}</span></div>
          <span class="badge ${estCls}">${t.estado.toUpperCase()}</span>
        </div>
        <div style="font-size:11px;color:var(--text3);margin-bottom:6px">${t.nombre||''} (${t.email}) · ${t.dispositivo||'Web'} · ${t.version_app||''} · ${fecha}</div>
        <div class="ticket-body">${t.mensaje}</div>
        ${t.respuesta_admin ? `<div class="ticket-reply"><strong>Tu respuesta:</strong> ${t.respuesta_admin}</div>` : ''}
        <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-p btn-sm" onclick="admResponderTicket(${t.id})">Responder</button>
          ${t.estado !== 'resuelto' ? `<button type="button" class="btn btn-success btn-sm" onclick="admEstadoTicket(${t.id},'resuelto')">Marcar resuelto</button>` : ''}
          <button type="button" class="btn btn-danger btn-sm" onclick="admBorrarTicket(${t.id})">Eliminar</button>
        </div>
      </div>`;
    }).join('');
  };

  window.admResponderTicket = async function(tid){
    const resp = prompt('Escribe tu respuesta para el usuario:');
    if(resp === null || !resp.trim()) return;
    const { error } = await supa.from('soporte_tickets').update({
      respuesta_admin: resp.trim(), estado: 'respondido', actualizado_en: new Date().toISOString()
    }).eq('id', tid);
    if(error){ alert('Error: ' + error.message); return; }
    await admCargarTodo();
  };

  window.admEstadoTicket = async function(tid, estado){
    await supa.from('soporte_tickets').update({ estado, actualizado_en: new Date().toISOString() }).eq('id', tid);
    await admCargarTodo();
  };

  window.admBorrarTicket = async function(tid){
    if(!confirm('¿Eliminar este ticket?')) return;
    await supa.from('soporte_tickets').delete().eq('id', tid);
    await admCargarTodo();
  };

  // ── BANNER PROMOCIONAL AUTOMÁTICO PARA USUARIOS FREE ────
  window.cargarBannerPromoUsuario = async function(){
    const bar = id('woltrol-promo-banner');
    const txt = id('woltrol-promo-txt');
    if(!bar || !txt || !CURRENT_USER) return;
    // Excluir admins y usuarios PRO
    if(CURRENT_USER.rol !== 'user' || CURRENT_USER.plan === 'pro' || CURRENT_USER.plan_vitalicio){
      bar.style.display = 'none';
      return;
    }
    try {
      const { data } = await supa.from('admin_promociones')
        .select('*')
        .eq('activo', true)
        .eq('mostrar_banner', true)
        .order('creado_en', { ascending: false })
        .limit(5);
      const ahora = new Date();
      const vigente = (data || []).find(p => !p.vigencia_hasta || new Date(p.vigencia_hasta) >= ahora);
      if(vigente){
        txt.innerHTML = `<strong>${vigente.titulo}:</strong> ${vigente.texto_banner || ''}${vigente.codigo ? ` · Código: <strong>${vigente.codigo}</strong>` : ''}`;
        bar.style.display = 'flex';
      } else {
        bar.style.display = 'none';
      }
    } catch(_){}
  };

})();
