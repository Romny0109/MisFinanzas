// ═══════════════════════════════════════════════════════════════════════
// MIS FINANZAS V4 — MOTOR DE ACTUALIZACIÓN (SIN ROMPER COMPATIBILIDAD BD)
// ═══════════════════════════════════════════════════════════════════════

(function(){
  'use strict';

  // ── 1. TEMAS (CLÁSICO WOLTROL, FINANCE, OSCURO, CLARO, RETRO) ──────────
  const _v3AplicarTema = window.aplicarTema;
  window.aplicarTema = function(tema){
    document.body.classList.remove('theme-oscuro','theme-claro','theme-retro');
    if(tema === 'oscuro') document.body.classList.add('theme-oscuro');
    else if(tema === 'claro') document.body.classList.add('theme-claro');
    else if(tema === 'retro') document.body.classList.add('theme-retro');
    const metaTC = document.querySelector('meta[name="theme-color"]');
    if(metaTC){
      const colors = { clasico:'#0F1117', oscuro:'#000000', claro:'#F4F6F9', retro:'#090A1A' };
      metaTC.content = colors[tema] || colors.clasico;
    }
  };

  // ── 2. CERRAR MODALES CON TECLA ESC ────────────────────────────────────
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape'){
      document.querySelectorAll('.overlay.open').forEach(o => {
        if(o.getAttribute('data-blocked') !== '1'){
          o.classList.remove('open');
        }
      });
      if(typeof _syncBodyModalLock === 'function') _syncBodyModalLock();
    }
  });

  // ── 3. SIDEBAR TDC PLEGABLE + BARRA INFERIOR MÓVIL ─────────────────────
  window.toggleTdcSubmenu = function(ev){
    if(ev) ev.stopPropagation();
    const sub = id('sb-tdc-children');
    const chev = id('sb-tdc-chev');
    if(!sub) return;
    const collapsed = sub.classList.toggle('collapsed');
    if(chev) chev.classList.toggle('collapsed', collapsed);
  };

  function syncNavActive(tabId){
    document.querySelectorAll('.sb-tab').forEach(b => {
      b.classList.toggle('on', b.dataset.tab === tabId);
    });
    document.querySelectorAll('.mbn-item').forEach(b => {
      b.classList.toggle('on', b.dataset.tab === tabId);
    });
    if(tabId === 'compras' || tabId === 'msi'){
      const sub = id('sb-tdc-children');
      const chev = id('sb-tdc-chev');
      if(sub) sub.classList.remove('collapsed');
      if(chev) chev.classList.remove('collapsed');
    }
  }

  const _v3GoTab = window.goTab;
  window.goTab = function(tabId, btn){
    _v3GoTab(tabId, btn);
    syncNavActive(tabId);
  };

  window.goTabBtn = function(tabId){
    let topBtn = document.querySelector(`.tab[data-tab="${tabId}"]`);
    window.goTab(tabId, topBtn);
  };

  window.goSidebar = function(tabId, btn){
    window.goTabBtn(tabId);
    document.querySelectorAll('.desktop-topbar').forEach(t => t.style.display = 'none');
    setTimeout(() => {
      if(window.innerWidth >= 1080){
        document.querySelectorAll('.scr.on .desktop-topbar').forEach(t => t.style.display = '');
      }
    }, 10);
  };

  window.aplicarSecciones = function(){
    const secs = S.secciones || {};
    const keys = ['extras','divisas','tdc','compras','msi','servicios','deudas','otros','ahorro'];
    keys.forEach(k => {
      const secKey = k === 'compras' ? 'tdc' : k;
      const visible = secKey === 'divisas' ? (secs[secKey] === true) : (secs[secKey] !== false);
      document.querySelectorAll(`.sb-tab[data-tab="${k}"]`).forEach(el => el.style.display = visible ? '' : 'none');
      document.querySelectorAll(`.mbn-item[data-tab="${k}"]`).forEach(el => el.style.display = visible ? '' : 'none');
      const scr = document.getElementById('scr-' + k);
      if(scr) scr.style.display = visible ? '' : 'none';
      const rowMap = {servicios:'d-svc',tdc:'d-tdc',msi:'d-msi',deudas:'d-deu',otros:'d-otros',ahorro:'d-aho',extras:'p-extras'};
      const el = id(rowMap[k]);
      if(el){
        const row = el.closest('.row');
        if(row) row.style.display = visible ? '' : 'none';
      }
      if(k === 'divisas'){
        const dCard = document.getElementById('dash-usd-card');
        if(dCard && !visible) dCard.style.display = 'none';
      }
    });
    const tdcTree = document.querySelector('[data-section-tree="tdc"]');
    if(tdcTree){
      const tdcVis = secs.tdc !== false;
      const msiVis = secs.msi !== false;
      tdcTree.style.display = (tdcVis || msiVis) ? '' : 'none';
    }
    const grupos = {
      percepciones: ['extras','divisas'],
      deducciones: ['servicios','tdc','msi','deudas','otros'],
      ahorro: ['ahorro']
    };
    Object.keys(grupos).forEach(grp => {
      const algunaVisible = grupos[grp].some(k => k === 'divisas' ? (secs[k] === true) : (secs[k] !== false));
      document.querySelectorAll(`[data-section-group="${grp}"]`).forEach(el => {
        el.style.display = algunaVisible ? '' : 'none';
      });
    });
    const currentScr = document.querySelector('.scr.on');
    if(currentScr && currentScr.style.display === 'none'){
      window.goTabBtn('principal');
    }
  };

  // ── 4. COLORES PERSONALIZADOS EN TDC + CONTRASTE AUTOMÁTICO ────────────
  function isHexLight(hex){
    if(!hex || !hex.startsWith('#')) return false;
    let c = hex.slice(1);
    if(c.length === 3) c = c.split('').map(x => x+x).join('');
    const r = parseInt(c.substr(0,2), 16) || 0;
    const g = parseInt(c.substr(2,2), 16) || 0;
    const b = parseInt(c.substr(4,2), 16) || 0;
    return (0.299*r + 0.587*g + 0.114*b) > 165;
  }

  function darkenHex(hex, amt){
    if(!hex || !hex.startsWith('#')) return '#1E293B';
    let c = hex.slice(1);
    if(c.length === 3) c = c.split('').map(x => x+x).join('');
    const clamp = v => Math.max(0, Math.min(255, v));
    const r = clamp((parseInt(c.substr(0,2),16)||0) - amt);
    const g = clamp((parseInt(c.substr(2,2),16)||0) - amt);
    const b = clamp((parseInt(c.substr(4,2),16)||0) - amt);
    return '#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join('');
  }

  function tdcCardAttrs(colorVal){
    if(colorVal && colorVal.startsWith('#')){
      const light = isHexLight(colorVal);
      const dark2 = darkenHex(colorVal, 28);
      return {
        cls: light ? 'light-text-dark' : '',
        style: `background:linear-gradient(135deg,${colorVal},${dark2});border:1px solid ${light?'rgba(15,23,42,.2)':'rgba(255,255,255,.18)'};`
      };
    }
    return { cls: colorVal || 'tdc-b', style: '' };
  }

  window.setTarColor = function(col, el){
    if(id('tar-col')) id('tar-col').value = col;
    const wrap = id('tar-col-swatches');
    if(wrap) wrap.querySelectorAll('.c-swatch').forEach(s => s.classList.remove('on'));
    if(el) el.classList.add('on');
    if(id('tar-col-hex')) id('tar-col-hex').textContent = 'Predefinido';
  };

  window.onCustomTarColor = function(hex){
    if(id('tar-col')) id('tar-col').value = hex;
    const wrap = id('tar-col-swatches');
    if(wrap) wrap.querySelectorAll('.c-swatch').forEach(s => s.classList.remove('on'));
    if(id('tar-col-hex')) id('tar-col-hex').textContent = hex.toUpperCase();
  };

  // ── 5. EDICIÓN UNIVERSAL (✏️) SIN BORRAR NADA ──────────────────────────
  let _editTarIdx = -1;
  let _editSvcIdx = -1;
  let _editMovIdx = -1;
  let _editMsiIdx = -1;
  let _editDeuIdx = -1;
  let _editExtIdx = -1;
  let _editOtroIdx = -1;

  // 5.1 TARJETAS TDC (Crear / Editar con cascada de nombre)
  window.abrirAgregarTar = function(){
    _editTarIdx = -1;
    if(id('m-tar-title')) id('m-tar-title').textContent = 'Nueva tarjeta';
    if(id('tar-btn-save')) id('tar-btn-save').textContent = 'Guardar tarjeta';
    if(id('tar-n')) id('tar-n').value = '';
    if(id('tar-c')) id('tar-c').value = '';
    if(id('tar-p')) id('tar-p').value = '';
    setSeg('tar-modo', 'DÍA DEL MES');
    const firstSw = document.querySelector('#tar-col-swatches .c-swatch[data-col="tdc-b"]');
    window.setTarColor('tdc-b', firstSw);
    openModal('m-tar');
  };

  window.editarTar = function(i, ev){
    if(ev) ev.stopPropagation();
    const t = S.tarjetas[i];
    if(!t) return;
    _editTarIdx = i;
    if(id('m-tar-title')) id('m-tar-title').textContent = 'Editar tarjeta';
    if(id('tar-btn-save')) id('tar-btn-save').textContent = 'Guardar cambios';
    if(id('tar-n')) id('tar-n').value = t.nombre || '';
    if(id('tar-c')) id('tar-c').value = t.corte || 5;
    if(id('tar-p')) id('tar-p').value = t.pago || 25;
    setSeg('tar-modo', t.modo || 'DÍA DEL MES');
    const col = t.color || 'tdc-b';
    if(col.startsWith('#')){
      if(id('tar-col-custom')) id('tar-col-custom').value = col;
      window.onCustomTarColor(col);
    } else {
      const sw = document.querySelector(`#tar-col-swatches .c-swatch[data-col="${col}"]`);
      window.setTarColor(col, sw);
    }
    openModal('m-tar');
  };

  window.guardarTar = async function(){
    const n = id('tar-n').value.trim();
    const c = parseInt(id('tar-c').value) || 5;
    const p = parseInt(id('tar-p').value) || 25;
    const modo = id('tar-modo').value;
    const col = id('tar-col').value || 'tdc-b';
    if(!n){ alert('Nombre requerido'); return; }

    if(_editTarIdx >= 0 && S.tarjetas[_editTarIdx]){
      const tar = S.tarjetas[_editTarIdx];
      const oldName = tar.nombre;
      if(oldName !== n && S.tarjetas.some((x, idx) => idx !== _editTarIdx && x.nombre === n)){
        alert(`Ya existe otra tarjeta llamada "${n}".`);
        return;
      }
      tar.nombre = n; tar.corte = c; tar.pago = p; tar.modo = modo; tar.color = col;
      try {
        if(tar.id){
          await supa.from('tarjetas').update({ nombre:n, corte:c, pago:p, modo, color:col }).eq('id', tar.id);
        }
        if(oldName !== n){
          S.movimientos.forEach(m => { if(m.tarjeta === oldName) m.tarjeta = n; });
          S.msis.forEach(m => { if(m.tarjeta === oldName) m.tarjeta = n; });
          await supa.from('movimientos').update({ tarjeta:n }).eq('user_id', UID).eq('tarjeta', oldName);
          await supa.from('msis').update({ tarjeta:n }).eq('user_id', UID).eq('tarjeta', oldName);
          if(typeof tdcFiltro !== 'undefined' && tdcFiltro === oldName) tdcFiltro = n;
          if(typeof msiFiltro !== 'undefined' && msiFiltro === oldName) msiFiltro = n;
          if(typeof tdcEdoTarjeta !== 'undefined' && tdcEdoTarjeta === oldName) tdcEdoTarjeta = n;
        }
      } catch(e){ console.warn('editarTar DB:', e); }
      _editTarIdx = -1;
      save();
      closeModal('m-tar');
      window.renderAll();
      return;
    }

    const choque = S.tarjetas.find(t => t.nombre === n);
    if(choque){
      alert(`Ya existe una tarjeta llamada "${n}".`);
      return;
    }
    const fechaAgregado = getFechaAgregadoSintetica();
    const tar = { nombre:n, corte:c, pago:p, modo, color:col, fechaAgregado };
    S.tarjetas.push(tar);
    saveTar(tar).catch(console.warn);
    save();
    closeModal('m-tar');
    window.renderAll();
  };

  // 5.2 SERVICIOS (Editar)
  const _origOpenModal = window.openModal;
  window.openModal = function(mid){
    if(mid === 'm-svc' && _editSvcIdx === -1){
      const t = document.querySelector('#m-svc .m-title'); if(t) t.textContent = 'Nuevo servicio';
      const b = document.querySelector('#m-svc .btn-p'); if(b) b.textContent = 'Guardar servicio';
    }
    if(mid === 'm-ext' && _editExtIdx === -1){
      const t = document.querySelector('#m-ext .m-title'); if(t) t.textContent = 'Ingreso extra';
      const b = document.querySelector('#m-ext .btn-p'); if(b) b.textContent = 'Agregar percepción';
    }
    if(mid === 'm-deu' && _editDeuIdx === -1){
      if(id('m-deu-title')) id('m-deu-title').textContent = (id('deu-tipo')?.value==='tanda') ? 'Nueva tanda' : 'Nueva deuda';
      if(id('deu-btn-save')) id('deu-btn-save').textContent = (id('deu-tipo')?.value==='tanda') ? 'Registrar tanda' : 'Registrar deuda';
    }
    _origOpenModal(mid);
  };
  const _origCloseModal = window.closeModal;
  window.closeModal = function(mid){
    if(mid === 'm-tar') _editTarIdx = -1;
    if(mid === 'm-svc') _editSvcIdx = -1;
    if(mid === 'm-mov') _editMovIdx = -1;
    if(mid === 'm-msi') _editMsiIdx = -1;
    if(mid === 'm-deu') _editDeuIdx = -1;
    if(mid === 'm-ext') _editExtIdx = -1;
    if(mid === 'm-otros') _editOtroIdx = -1;
    _origCloseModal(mid);
  };

  window.editarSvc = function(i, ev){
    if(ev) ev.stopPropagation();
    const s = S.servicios[i];
    if(!s) return;
    _editSvcIdx = i;
    const t = document.querySelector('#m-svc .m-title'); if(t) t.textContent = 'Editar servicio';
    const b = document.querySelector('#m-svc .btn-p'); if(b) b.textContent = 'Guardar cambios';
    id('svc-c').value = s.concepto || '';
    id('svc-m').value = s.monto || '';
    if(s.freqSvc === 'SEMANAL') id('svc-n').value = 'semanal';
    else if(s.freqSvc === 'QUINCENAL') id('svc-n').value = 'quincenal';
    else id('svc-n').value = String(s.cadacuanto || 1);
    onSvcFreqChange();
    if(s.freqSvc === 'SEMANAL' && id('svc-diasem')) id('svc-diasem').value = s.diaSemana || 'Lunes';
    else if((s.cadacuanto || 1) === 1 && id('svc-dia')) id('svc-dia').value = s.diaPago || '';
    else if(id('svc-prox')) id('svc-prox').value = s.proxPago || '';
    _origOpenModal('m-svc');
  };

  const _v3GuardarSvc = window.guardarSvc;
  window.guardarSvc = async function(){
    if(_editSvcIdx >= 0 && S.servicios[_editSvcIdx]){
      const s = S.servicios[_editSvcIdx];
      const c = id('svc-c').value.trim(), m = parseFloat(id('svc-m').value)||0, v = id('svc-n').value;
      if(!c || !m){ alert('Concepto y monto son requeridos'); return; }
      s.concepto = c; s.monto = m;
      if(v === 'semanal'){
        s.freqSvc = 'SEMANAL'; s.cadacuanto = 0; s.diaPago = 0; s.diaSemana = id('svc-diasem').value || 'Lunes'; s.proxPago = '';
      } else if(v === 'quincenal'){
        s.freqSvc = 'QUINCENAL'; s.cadacuanto = 0; s.diaPago = 0; s.diaSemana = ''; s.proxPago = '';
      } else {
        const n = parseInt(v) || 1;
        s.freqSvc = 'MENSUAL'; s.cadacuanto = n; s.diaSemana = '';
        if(n === 1){
          const dia = parseInt(id('svc-dia').value)||0;
          if(!dia || dia<1 || dia>31){ alert('Día de pago requerido (1-31)'); return; }
          s.diaPago = dia; s.proxPago = '';
        } else {
          const prox = id('svc-prox').value || '';
          if(!prox){ alert('Indica la fecha del próximo pago'); return; }
          s.proxPago = prox; s.diaPago = new Date(prox+'T12:00:00').getDate();
        }
      }
      if(s.id){
        try {
          await supa.from('servicios').update({
            concepto: s.concepto, monto: s.monto, cadacuanto: s.cadacuanto,
            dia_pago: s.diaPago, prox_pago: s.proxPago, freq_svc: s.freqSvc, dia_semana: s.diaSemana
          }).eq('id', s.id);
        } catch(e){ console.warn('editarSvc DB:', e); }
      }
      _editSvcIdx = -1;
      save();
      window.closeModal('m-svc');
      window.renderAll();
      return;
    }
    return _v3GuardarSvc();
  };

  // 5.3 COMPRAS TDC (Editar)
  window.editarMov = function(i, ev){
    if(ev) ev.stopPropagation();
    const m = S.movimientos[i];
    if(!m) return;
    _editMovIdx = i;
    const sel = id('mov-tar');
    if(sel){
      sel.innerHTML = S.tarjetas.filter(itemActivoHoy).map(t => `<option value="${t.nombre}">${t.nombre}</option>`).join('');
      sel.value = m.tarjeta;
    }
    if(id('m-mov-title')) id('m-mov-title').textContent = 'Editar compra TDC';
    if(id('mov-btn-save')) id('mov-btn-save').textContent = 'Guardar cambios';
    id('mov-c').value = m.concepto || '';
    id('mov-m').value = m.monto || '';
    id('mov-f').value = m.fecha || todayStr();
    setSeg('mov-inc', m.incluir || 'SI');
    actualizarRangoMov();
    _origOpenModal('m-mov');
  };

  const _v3GuardarMov = window.guardarMov;
  window.guardarMov = async function(){
    if(_editMovIdx >= 0 && S.movimientos[_editMovIdx]){
      const mov = S.movimientos[_editMovIdx];
      const tar = id('mov-tar').value, c = id('mov-c').value.trim(), m = parseFloat(id('mov-m').value)||0, f = id('mov-f').value, inc = id('mov-inc').value;
      if(!tar || !c || !m || !f){ alert('Completa todos los campos'); return; }
      mov.tarjeta = tar; mov.concepto = c; mov.monto = m; mov.fecha = f; mov.incluir = inc || 'SI';
      if(mov.id){
        try {
          await supa.from('movimientos').update({ tarjeta:tar, concepto:c, monto:m, fecha:f, incluir:mov.incluir }).eq('id', mov.id);
        } catch(e){ console.warn('editarMov DB:', e); }
      }
      _editMovIdx = -1;
      save();
      window.closeModal('m-mov');
      window.renderAll();
      return;
    }
    return _v3GuardarMov();
  };

  // 5.4 MSI (Editar)
  window.editarMsi = function(i, ev){
    if(ev) ev.stopPropagation();
    const m = S.msis[i];
    if(!m) return;
    _editMsiIdx = i;
    const sel = id('msi-tar');
    if(sel){
      sel.innerHTML = S.tarjetas.filter(itemActivoHoy).map(t => `<option value="${t.nombre}">${t.nombre}</option>`).join('');
      sel.value = m.tarjeta;
    }
    if(id('m-msi-title')) id('m-msi-title').textContent = 'Editar MSI';
    if(id('msi-btn-save')) id('msi-btn-save').textContent = 'Guardar cambios';
    id('msi-c').value = m.concepto || '';
    id('msi-m').value = m.pago || ((m.monto||0)/(m.plazo||1));
    id('msi-pl').value = m.plazo || 12;
    id('msi-f').value = m.fechaCompra || todayStr();
    setSeg('msi-inc', m.incluir || 'SI');
    const chk = id('msi-ajuste-chk');
    if(chk){ chk.checked = true; toggleAjusteMsi(); }
    if(id('msi-ajuste-plazo')) id('msi-ajuste-plazo').value = m.pagoActual || 1;
    calcMsiPago();
    _origOpenModal('m-msi');
  };

  const _v3GuardarMsi = window.guardarMsi;
  window.guardarMsi = async function(){
    if(_editMsiIdx >= 0 && S.msis[_editMsiIdx]){
      const msi = S.msis[_editMsiIdx];
      const tar = id('msi-tar').value, c = id('msi-c').value.trim();
      const pagoMes = parseFloat(id('msi-m').value)||0, pl = parseInt(id('msi-pl').value)||0;
      const inc = id('msi-inc').value || 'SI', fComp = id('msi-f').value;
      if(!tar || !c || !pagoMes || !pl || !fComp){ alert('Completa todos los campos'); return; }
      let pagoActual = msi.pagoActual || 1;
      if(id('msi-ajuste-chk')?.checked){
        const val = parseInt(id('msi-ajuste-plazo').value)||0;
        if(val >= 1 && val <= pl) pagoActual = val;
      }
      msi.tarjeta = tar; msi.concepto = c; msi.pago = pagoMes; msi.plazo = pl;
      msi.monto = pagoMes * pl; msi.incluir = inc; msi.fechaCompra = fComp;
      msi.pagoActual = pagoActual; msi.saldoPendiente = Math.max(0, (pl - pagoActual + 1) * pagoMes);
      if(msi.id){
        try {
          await supa.from('msis').update({
            tarjeta:tar, concepto:c, monto:msi.monto, plazo:pl, pago:pagoMes,
            incluir:inc, pago_actual:pagoActual, saldo_pendiente:msi.saldoPendiente, fecha_compra:fComp
          }).eq('id', msi.id);
        } catch(e){ console.warn('editarMsi DB:', e); }
      }
      _editMsiIdx = -1;
      save();
      window.closeModal('m-msi');
      window.renderAll();
      return;
    }
    return _v3GuardarMsi();
  };

  // 5.5 DEUDAS Y TANDAS (Editar)
  window.editarDeu = function(i, ev){
    if(ev) ev.stopPropagation();
    const d = S.deudas[i];
    if(!d) return;
    _editDeuIdx = i;
    const esTanda = d.tipo === 'tanda';
    id('deu-tipo').value = esTanda ? 'tanda' : 'normal';
    setDeuTipo();
    if(id('m-deu-title')) id('m-deu-title').textContent = esTanda ? 'Editar tanda' : 'Editar deuda';
    if(id('deu-btn-save')) id('deu-btn-save').textContent = 'Guardar cambios';
    if(esTanda){
      id('tan-nombre').value = d.concepto || '';
      id('tan-pago').value = d.pago || '';
      id('tan-nums').value = d.plazo || '';
      id('tan-asignado').value = d.numAsignado || '';
      id('tan-ini').value = d.ini || '';
      calcTandaInfo();
    } else {
      id('deu-freq').value = d.freq || 'MENSUAL';
      id('deu-c').value = d.concepto || '';
      id('deu-m').value = d.monto || '';
      id('deu-pl').value = d.plazo || '';
      id('deu-pg').value = d.pago || '';
      id('deu-ini').value = d.ini || '';
      id('deu-adq').value = d.adq || '';
      calcDeuInfo();
    }
    _origOpenModal('m-deu');
  };

  const _v3GuardarDeu = window.guardarDeu;
  window.guardarDeu = async function(){
    if(_editDeuIdx >= 0 && S.deudas[_editDeuIdx]){
      const d = S.deudas[_editDeuIdx];
      const tipo = id('deu-tipo').value || 'normal';
      if(tipo === 'tanda'){
        const nombre = id('tan-nombre').value.trim(), pago = parseFloat(id('tan-pago').value)||0;
        const nums = parseInt(id('tan-nums').value)||0, asig = parseInt(id('tan-asignado').value)||0, ini = id('tan-ini').value;
        if(!nombre || !pago || nums<2 || asig<1 || asig>nums || !ini){ alert('Revisa los campos de la tanda'); return; }
        d.tipo = 'tanda'; d.concepto = nombre; d.pago = pago; d.plazo = nums; d.monto = pago*(nums-1);
        d.numAsignado = asig; d.ini = ini; d.adq = ini; d.freq = 'SEMANAL';
      } else {
        const c = id('deu-c').value.trim(), m = parseFloat(id('deu-m').value)||0, pl = parseInt(id('deu-pl').value)||0;
        const pg = parseFloat(id('deu-pg').value)||0, freq = id('deu-freq').value, ini = id('deu-ini').value, adq = id('deu-adq').value;
        if(!c || !m || !pl || !pg || !ini){ alert('Completa todos los campos requeridos'); return; }
        d.tipo = 'normal'; d.concepto = c; d.monto = m; d.plazo = pl; d.pago = pg; d.freq = freq; d.ini = ini; d.adq = adq; d.numAsignado = null;
      }
      if(d.id){
        try {
          await supa.from('deudas').update({
            concepto:d.concepto, monto:d.monto, plazo:d.plazo, pago:d.pago,
            freq:d.freq, ini:d.ini, adq:d.adq||'', tipo:d.tipo, num_asignado:d.numAsignado
          }).eq('id', d.id);
        } catch(e){ console.warn('editarDeu DB:', e); }
      }
      _editDeuIdx = -1;
      save();
      window.closeModal('m-deu');
      window.renderAll();
      return;
    }
    return _v3GuardarDeu();
  };

  // 5.6 EXTRAS (Editar)
  window.editarExt = function(i, ev){
    if(ev) ev.stopPropagation();
    const e = S.extras[i];
    if(!e) return;
    _editExtIdx = i;
    const t = document.querySelector('#m-ext .m-title'); if(t) t.textContent = 'Editar ingreso extra';
    const b = document.querySelector('#m-ext .btn-p'); if(b) b.textContent = 'Guardar cambios';
    id('ext-c').value = e.concepto || '';
    id('ext-m').value = e.monto || '';
    id('ext-f').value = e.fecha || todayStr();
    id('ext-d').value = e.desc || '';
    _origOpenModal('m-ext');
  };

  const _v3GuardarExt = window.guardarExt;
  window.guardarExt = async function(){
    if(_editExtIdx >= 0 && S.extras[_editExtIdx]){
      const e = S.extras[_editExtIdx];
      const c = id('ext-c').value.trim(), m = parseFloat(id('ext-m').value)||0, f = id('ext-f').value, d = id('ext-d').value;
      if(!c || !m){ alert('Concepto y monto requeridos'); return; }
      e.concepto = c; e.monto = m; e.fecha = f || e.fecha; e.desc = d;
      if(e.id){
        try {
          await supa.from('extras').update({ concepto:c, monto:m, fecha:e.fecha||null, descripcion:d||'' }).eq('id', e.id);
        } catch(err){ console.warn('editarExt DB:', err); }
      }
      _editExtIdx = -1;
      save();
      window.closeModal('m-ext');
      window.renderAll();
      return;
    }
    return _v3GuardarExt();
  };

  // 5.7 OTROS GASTOS (Editar)
  window.editarOtro = function(i, ev){
    if(ev) ev.stopPropagation();
    const g = S.otrosGastos[i];
    if(!g) return;
    window.abrirOtros();
    _editOtroIdx = i;
    if(id('m-otros-title')) id('m-otros-title').textContent = 'Editar gasto';
    if(id('otros-btn-save')) id('otros-btn-save').textContent = 'Guardar cambios';
    id('otros-c').value = g.concepto || '';
    id('otros-m').value = g.monto || '';
    id('otros-f').value = g.fecha || todayStr();
    const fMode = g.fijoIndef ? 'indef' : g.fijo ? 'fecha' : 'no';
    setSeg('otros-fijo', fMode);
    toggleOtrosFijo();
    if(g.fijoHasta && id('otros-hasta')) id('otros-hasta').value = g.fijoHasta;
  };

  const _v3GuardarOtro = window.guardarOtro;
  window.guardarOtro = async function(){
    if(_editOtroIdx >= 0 && S.otrosGastos[_editOtroIdx]){
      const g = S.otrosGastos[_editOtroIdx];
      const c = id('otros-c').value.trim(), m = parseFloat(id('otros-m').value)||0, f = id('otros-f').value;
      if(!c || !m || !f){ alert('Completa concepto, monto y fecha'); return; }
      const fMode = id('otros-fijo').value || 'no';
      g.concepto = c; g.monto = m; g.fecha = f;
      g.fijo = fMode !== 'no'; g.fijoIndef = fMode === 'indef';
      g.fijoHasta = fMode === 'fecha' ? (id('otros-hasta')?.value || null) : null;
      _editOtroIdx = -1;
      save();
      window.closeModal('m-otros');
      window.renderAll();
      return;
    }
    return _v3GuardarOtro();
  };

  // ── 6. MEJORAS DE RENDER: BOTÓN EDITAR EN TODO + MES MSI (9/12) EN TDC ─
  function calcMesMsiEnCorte(m, tar, cicloCorte){
    if(!m || !tar || !cicloCorte) return null;
    const refFin = new Date(cicloCorte.limite); refFin.setHours(0,0,0,0);
    const fComp = new Date((m.fechaCompra || todayStr()) + 'T12:00:00'); fComp.setHours(0,0,0,0);
    // Calcular cuántos cortes han pasado desde la compra hasta este ciclo
    let baseCiclo = cicloActualTarjeta(tar, fComp);
    let mes = 1;
    let safety = 0;
    while(baseCiclo.limite < refFin && safety < 120){
      const diffDias = Math.round((refFin - baseCiclo.limite) / 86400000);
      if(diffDias <= 10) break;
      mes++;
      baseCiclo = avanzarCiclo(baseCiclo, tar);
      safety++;
    }
    if(mes < 1 || mes > (m.plazo || 1)) return null;
    return mes;
  }

  // Sobreescribir renderTDC para usar colores personalizados, botones Editar/Eliminar y progreso MSI (X/Y)
  window.renderTDC = function(){
    window.renderComprasTDC();
    const cardsEl = id('tdc-cards-list');
    const tarjetasVis = S.tarjetas.filter(t => itemVisibleEnPeriodo(t));

    const opts = S.tarjetas.filter(itemActivoHoy).map(t => `<option>${t.nombre}</option>`).join('');
    if(id('mov-tar')) id('mov-tar').innerHTML = opts || '<option>Sin tarjetas</option>';
    if(id('msi-tar')) id('msi-tar').innerHTML = opts || '<option>Sin tarjetas</option>';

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
        const msisCorte = S.msis.filter(m => m.tarjeta === t.nombre && itemVisibleEnPeriodo(m) && calcMesMsiEnCorte(m, t, cAct) !== null);
        const sumMovs = movsCorte.reduce((a,m) => a + m.monto, 0);
        const sumMsis = msisCorte.reduce((a,m) => a + ((m.monto||0)/(m.plazo||1)), 0);
        const sumMio = movsCorte.filter(m=>m.incluir==='SI').reduce((a,m)=>a+m.monto,0) + msisCorte.filter(m=>m.incluir==='SI').reduce((a,m)=>a+((m.monto||0)/(m.plazo||1)),0);
        const attrs = tdcCardAttrs(t.color);
        return `<div class="tdc-card ${attrs.cls}" style="${attrs.style}cursor:pointer;outline:${t.nombre===tdcEdoTarjeta?'2px solid var(--blue)':'none'}" onclick="setTdcEdoTarjeta('${t.nombre.replace(/'/g,"\\'")}')">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;margin-bottom:2px">
            <div class="tdc-name">${t.nombre}</div>
            <div class="tdc-tag">Corte ${cAct.cicloLabel} · Pago ${cAct.limite.toLocaleDateString('es-MX',{day:'2-digit',month:'short'})}</div>
          </div>
          <div class="tdc-det">${cAct.editado ? 'Fechas ajustadas manualmente' : 'Estado de cuenta por corte'}</div>
          <div class="tdc-amts">
            <div class="tdc-bl"><div class="tdc-bll">Total corte</div><div class="tdc-blv">${mxn(sumMovs+sumMsis)}</div></div>
            <div class="tdc-bl"><div class="tdc-bll">Solo lo mío</div><div class="tdc-blv">${mxn(sumMio)}</div></div>
            <div class="tdc-bl"><div class="tdc-bll">MSI del mes</div><div class="tdc-blv">${mxn(sumMsis)}</div></div>
          </div>
          <div class="tdc-card-actions">
            <button type="button" class="tdc-card-btn" onclick="editarTar(${i}, event)">Editar</button>
            <button type="button" class="tdc-card-btn danger" onclick="delTar(${i}, event)">Eliminar</button>
          </div>
        </div>`;
      }).join('');
    }

    if(id('tdc-edo-tabs')){
      id('tdc-edo-tabs').innerHTML = tarjetasVis.map(t => `
        <button onclick="setTdcEdoTarjeta('${t.nombre.replace(/'/g,"\\'")}')" style="
          padding:5px 12px;border-radius:20px;cursor:pointer;
          border:1px solid ${tdcEdoTarjeta===t.nombre?'var(--blue)':'var(--border)'};
          background:${tdcEdoTarjeta===t.nombre?'rgba(79,142,247,.15)':'transparent'};
          color:${tdcEdoTarjeta===t.nombre?'var(--blue)':'var(--text2)'};
          font-family:var(--font);font-size:11.5px;font-weight:600;white-space:nowrap;
        ">${t.nombre}</button>`).join('');
    }
    if(id('tdc-corte-nav')) id('tdc-corte-nav').style.display = 'flex';
    if(id('btn-ajuste-corte')) id('btn-ajuste-corte').style.display = '';
    if(id('tdc-corte-lbl')){
      id('tdc-corte-lbl').textContent = `Corte ${ciclo.cicloLabel} · Pago: ${ciclo.limite.toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'})}`;
    }

    const iniStr = _isoStr(ciclo.corteIni), finStr = _isoStr(ciclo.corteFin);
    const movsDelCorte = S.movimientos.filter(m => m.tarjeta === tarSel.nombre && itemVisibleEnPeriodo(m) && m.fecha >= iniStr && m.fecha <= finStr);
    const msisDelCorte = S.msis.map(m => {
      if(m.tarjeta !== tarSel.nombre || !itemVisibleEnPeriodo(m)) return null;
      const mes = calcMesMsiEnCorte(m, tarSel, ciclo);
      if(mes === null) return null;
      return { m, mes, idx: S.msis.indexOf(m) };
    }).filter(Boolean);

    const totCompras = movsDelCorte.reduce((a,m)=>a+m.monto,0);
    const totMsiMes  = msisDelCorte.reduce((a,x)=>a+((x.m.monto||0)/(x.m.plazo||1)),0);
    const totMio     = movsDelCorte.filter(m=>m.incluir==='SI').reduce((a,m)=>a+m.monto,0) + msisDelCorte.filter(x=>x.m.incluir==='SI').reduce((a,x)=>a+((x.m.monto||0)/(x.m.plazo||1)),0);
    const totOtro    = (totCompras + totMsiMes) - totMio;

    if(id('tdc-edo-resumen')){
      id('tdc-edo-resumen').innerHTML = `
        <div style="background:rgba(79,142,247,.06);border:1px solid var(--border);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:5px;font-size:12.5px">
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Compras del corte:</span><strong style="font-family:var(--mono)">${mxn(totCompras)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Mensualidades MSI del corte:</span><strong style="font-family:var(--mono)">${mxn(totMsiMes)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total mío:</span><strong style="font-family:var(--mono);color:var(--teal)">${mxn(totMio)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:var(--text2)">Total otro (terceros):</span><strong style="font-family:var(--mono);color:var(--text2)">${mxn(totOtro)}</strong></div>
          <div style="display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:6px;margin-top:2px">
            <span style="font-weight:700">Total Estado de Cuenta:</span>
            <strong style="font-family:var(--mono);color:var(--blue);font-size:14.5px">${mxn(totCompras + totMsiMes)}</strong>
          </div>
        </div>`;
    }

    if(id('tdc-edo-lista')){
      let html = '';
      if(movsDelCorte.length){
        html += `<div class="sec-l">Compras de este corte (${movsDelCorte.length})</div>`;
        html += movsDelCorte.map(m => {
          const idx = S.movimientos.indexOf(m);
          return `<div class="row">
            <div class="row-l">${m.concepto} <span style="font-size:10.5px;color:var(--text3)">${m.fecha} · ${m.incluir==='SI'?'Mío':'Tercero'}</span></div>
            <div class="row-a">${mxn(m.monto)}</div>
            <button type="button" class="item-edit-btn" onclick="editarMov(${idx}, event)">Editar</button>
            <span class="ch-del" onclick="delMov(${idx}, event)" title="Eliminar">×</span>
          </div>`;
        }).join('');
      }
      if(msisDelCorte.length){
        html += `<div class="sec-l">MSI en este corte (${msisDelCorte.length})</div>`;
        html += msisDelCorte.map(({m, mes, idx}) => `
          <div class="row">
            <div class="row-l">
              ${m.concepto}
              <span class="badge p" style="margin-left:6px;font-size:10px">${mes}/${m.plazo}</span>
              <span style="font-size:10.5px;color:var(--text3);margin-left:4px">${m.incluir==='SI'?'Mío':'Tercero'}</span>
            </div>
            <div class="row-a" style="color:var(--purple)">${mxn((m.monto||0)/(m.plazo||1))}/mes</div>
            <button type="button" class="item-edit-btn" onclick="editarMsi(${idx}, event)">Editar</button>
            <span class="ch-del" onclick="confirmarDelMsi(${idx}, event)" title="Eliminar">×</span>
          </div>`).join('');
      }
      if(!html) html = `<div class="empty"><div class="empty-icon">—</div>Sin cargos registrados en este corte</div>`;
      id('tdc-edo-lista').innerHTML = html;
    }
  };

  // Inyectar botón Editar en Servicios, Compras TDC, MSI, Deudas/Tandas, Extras y Otros
  const _v3RenderSvc = window.renderSvc;
  window.renderSvc = function(){
    _v3RenderSvc();
    const list = id('svc-list');
    if(!list) return;
    list.querySelectorAll('.svc').forEach(row => {
      const del = row.querySelector('.ch-del');
      if(del && !row.querySelector('.item-edit-btn')){
        const match = (del.getAttribute('onclick')||'').match(/\((\d+)\)/);
        if(match){
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'item-edit-btn'; btn.textContent = 'Editar';
          btn.onclick = (e) => editarSvc(parseInt(match[1]), e);
          del.parentElement.insertBefore(btn, del);
        }
      }
    });
  };

  const _v3RenderCompras = window.renderComprasTDC;
  window.renderComprasTDC = function(){
    _v3RenderCompras();
    const list = id('mov-list');
    if(!list) return;
    list.querySelectorAll('.chi').forEach(row => {
      const del = row.querySelector('.ch-del');
      if(del && !row.querySelector('.item-edit-btn')){
        const match = (del.getAttribute('onclick')||'').match(/\((\d+)\)/);
        if(match){
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'item-edit-btn'; btn.textContent = 'Editar';
          btn.onclick = (e) => editarMov(parseInt(match[1]), e);
          del.parentElement.insertBefore(btn, del);
        }
      }
    });
  };

  const _v3RenderMsi = window.renderMsi;
  window.renderMsi = function(){
    _v3RenderMsi();
    const list = id('msi-section-list');
    if(!list) return;
    list.querySelectorAll('.msi').forEach(card => {
      const del = card.querySelector('.ch-del');
      if(del && !card.querySelector('.item-edit-btn')){
        const match = (del.getAttribute('onclick')||'').match(/\((\d+)\)/);
        if(match){
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'item-edit-btn'; btn.textContent = 'Editar';
          btn.onclick = (e) => editarMsi(parseInt(match[1]), e);
          del.parentElement.insertBefore(btn, del);
        }
      }
    });
  };

  const _v3RenderDeu = window.renderDeu;
  window.renderDeu = function(){
    _v3RenderDeu();
    const list = id('deu-list');
    if(!list) return;
    // Quitar el emoji del dado en Tandas para mantener estilo limpio y profesional
    list.querySelectorAll('.deu-name').forEach(el => {
      el.textContent = el.textContent.replace(/^🎲\s*/, '');
    });
    list.querySelectorAll('.deu').forEach(card => {
      const del = card.querySelector('.ch-del');
      if(del && !card.querySelector('.item-edit-btn')){
        const match = (del.getAttribute('onclick')||'').match(/\((\d+)\)/);
        if(match){
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'item-edit-btn'; btn.textContent = 'Editar';
          btn.onclick = (e) => editarDeu(parseInt(match[1]), e);
          del.parentElement.insertBefore(btn, del);
        }
      }
    });
  };

  const _v3RenderExt = window.renderExt;
  window.renderExt = function(){
    _v3RenderExt();
    const list = id('ext-list');
    if(!list) return;
    list.querySelectorAll('.ext-item').forEach(row => {
      const del = row.querySelector('.ch-del');
      if(del && !row.querySelector('.item-edit-btn')){
        const match = (del.getAttribute('onclick')||'').match(/\((\d+)\)/);
        if(match){
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'item-edit-btn'; btn.textContent = 'Editar';
          btn.onclick = (e) => editarExt(parseInt(match[1]), e);
          del.parentElement.insertBefore(btn, del);
        }
      }
    });
  };

  const _v3RenderOtros = window.renderOtros;
  window.renderOtros = function(){
    _v3RenderOtros();
    const list = id('otros-list');
    if(!list) return;
    list.querySelectorAll('.ext-item').forEach(row => {
      const del = row.querySelector('.ch-del');
      if(del && !row.querySelector('.item-edit-btn')){
        const match = (del.getAttribute('onclick')||'').match(/\((\d+)\)/);
        if(match){
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'item-edit-btn'; btn.textContent = 'Editar';
          btn.onclick = (e) => editarOtro(parseInt(match[1]), e);
          del.parentElement.insertBefore(btn, del);
        }
      }
    });
  };

  // ── 7. EXPORTAR VOUCHER PDF DE TDC ─────────────────────────────────────
  window.abrirExportPdfTdc = function(){
    const sel = id('pdf-tdc-tar');
    const tars = S.tarjetas.filter(t => itemVisibleEnPeriodo(t));
    if(!tars.length){ alert('No tienes tarjetas registradas.'); return; }
    if(sel){
      sel.innerHTML = `<option value="todas">Todas las tarjetas (${tars.length})</option>` +
        tars.map(t => `<option value="${t.nombre}">${t.nombre}</option>`).join('');
    }
    setSeg('pdf-tdc-filtro', 'ambos');
    openModal('m-pdf-tdc');
  };

  function fmtFechaLargaUpper(d){
    const meses = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
    const dd = String(d.getDate()).padStart(2,'0');
    return `${dd} DE ${meses[d.getMonth()]} ${d.getFullYear()}`;
  }

  window.generarPdfTdc = function(){
    const tarElegida = id('pdf-tdc-tar')?.value || 'todas';
    const filtro = id('pdf-tdc-filtro')?.value || 'ambos';
    const p = PERIODOS[S.periodoIdx] || PERIODOS[0];
    if(!p){ alert('No hay periodo seleccionado.'); return; }

    const modoLbl = S.modo === 'SEMANAL' ? 'semana' : 'quincena';
    const modoLblCap = S.modo === 'SEMANAL' ? 'SEMANA' : 'QUINCENA';
    const periodoTitulo = `PERIODO ${fmtFechaLargaUpper(p.ini)} AL ${fmtFechaLargaUpper(p.fin)}`;
    const filtroTitulo = filtro === 'mio' ? 'SOLO GASTOS MÍOS' : filtro === 'terceros' ? 'SOLO GASTOS DE TERCEROS' : 'GASTOS MÍOS Y DE TERCEROS';

    const tarjetasTarget = S.tarjetas.filter(t => itemVisibleEnPeriodo(t) && (tarElegida === 'todas' || t.nombre === tarElegida));

    let gTotalMio = 0, gTotalTerc = 0, gPerMio = 0, gPerTerc = 0;
    const bloquesHtml = [];

    tarjetasTarget.forEach(tar => {
      const compras = S.movimientos.filter(m => m.tarjeta === tar.nombre && itemVisibleEnPeriodo(m)).map(m => {
        const calc = calcCompraTdcEnPeriodo(m, tar);
        if(!calc) return null;
        return { tipo:'Compra', concepto:m.concepto, fecha:m.fecha, titular:m.incluir==='SI'?'mio':'terceros', total:m.monto, periodo:calc.pagoPeriodo, sub:`${S.modo==='SEMANAL'?'S':'Q'}${calc.quincenaActual}/${calc.nTotal}` };
      }).filter(Boolean);

      const msis = S.msis.filter(m => m.tarjeta === tar.nombre && itemVisibleEnPeriodo(m)).map(m => {
        const st = estadoMsiEnPeriodo(m, tar);
        if(st.estado !== 'activo' || !st.calc) return null;
        return { tipo:'MSI', concepto:m.concepto, fecha:m.fechaCompra||'—', titular:m.incluir==='SI'?'mio':'terceros', total:st.calc.pagoMensual, periodo:st.calc.pagoQuincena, sub:`Mes ${st.calc.plazoActual}/${m.plazo} · ${S.modo==='SEMANAL'?'S':'Q'}${st.calc.quincenaActual}/${st.calc.nTotal}` };
      }).filter(Boolean);

      let items = [...compras, ...msis];
      if(filtro === 'mio') items = items.filter(x => x.titular === 'mio');
      else if(filtro === 'terceros') items = items.filter(x => x.titular === 'terceros');
      if(!items.length) return;

      const tMio = items.filter(x=>x.titular==='mio').reduce((a,x)=>a+x.total, 0);
      const tTerc = items.filter(x=>x.titular==='terceros').reduce((a,x)=>a+x.total, 0);
      const pMio = items.filter(x=>x.titular==='mio').reduce((a,x)=>a+x.periodo, 0);
      const pTerc = items.filter(x=>x.titular==='terceros').reduce((a,x)=>a+x.periodo, 0);

      gTotalMio += tMio; gTotalTerc += tTerc; gPerMio += pMio; gPerTerc += pTerc;

      const rowsHtml = items.map(it => `
        <tr>
          <td><strong>${it.concepto}</strong><div class="sub">${it.tipo} · ${it.fecha} · ${it.sub}</div></td>
          ${filtro==='ambos'?`<td><span class="tag ${it.titular==='mio'?'mio':'terc'}">${it.titular==='mio'?'Mío':'Tercero'}</span></td>`:''}
          <td class="num">${mxn(it.total)}</td>
          <td class="num bold">${mxn(it.periodo)}</td>
        </tr>`).join('');

      let totalsCard = '';
      if(filtro === 'mio'){
        totalsCard = `
          <div class="t-row"><span>Total Mío (${tar.nombre}):</span><strong>${mxn(tMio)}</strong></div>
          <div class="t-row hl"><span>Esta ${modoLbl} se paga (Mío):</span><strong>${mxn(pMio)}</strong></div>`;
      } else if(filtro === 'terceros'){
        totalsCard = `
          <div class="t-row"><span>Total Terceros (${tar.nombre}):</span><strong>${mxn(tTerc)}</strong></div>
          <div class="t-row hl"><span>Esta ${modoLbl} se paga (Terceros):</span><strong>${mxn(pTerc)}</strong></div>`;
      } else {
        totalsCard = `
          <div class="t-row"><span>Total Mío:</span><strong>${mxn(tMio)}</strong></div>
          <div class="t-row"><span>Total Terceros:</span><strong>${mxn(tTerc)}</strong></div>
          <div class="t-row"><span>Esta ${modoLbl} se paga (Mío):</span><strong>${mxn(pMio)}</strong></div>
          <div class="t-row"><span>Esta ${modoLbl} se paga (Terceros):</span><strong>${mxn(pTerc)}</strong></div>
          <div class="t-row hl"><span>Total Tarjeta (${tar.nombre}) este periodo:</span><strong>${mxn(pMio + pTerc)}</strong></div>`;
      }

      bloquesHtml.push(`
        <div class="card-block">
          <div class="card-title">${tar.nombre} <span>Corte día ${tar.corte} · Pago ${tar.modo==='DÍA DEL MES'?'día '+tar.pago:tar.pago+' días tras corte'}</span></div>
          <table>
            <thead><tr><th>Concepto</th>${filtro==='ambos'?'<th>Titular</th>':''}<th class="num">Cargo / Mes</th><th class="num">Esta ${modoLbl}</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="totals-box">${totalsCard}</div>
        </div>`);
    });

    if(!bloquesHtml.length){
      alert('No hay cargos que coincidan con ese filtro en este periodo.');
      return;
    }

    let globalBox = '';
    if(filtro === 'mio'){
      globalBox = `
        <div class="g-row"><span>TOTAL MÍO (TODAS LAS TARJETAS):</span><strong>${mxn(gTotalMio)}</strong></div>
        <div class="g-row grand"><span>TOTAL ${modoLblCap} (MÍO) EN ESTE PERIODO:</span><strong>${mxn(gPerMio)}</strong></div>`;
    } else if(filtro === 'terceros'){
      globalBox = `
        <div class="g-row"><span>TOTAL TERCEROS (TODAS LAS TARJETAS):</span><strong>${mxn(gTotalTerc)}</strong></div>
        <div class="g-row grand"><span>TOTAL ${modoLblCap} (TERCEROS) EN ESTE PERIODO:</span><strong>${mxn(gPerTerc)}</strong></div>`;
    } else {
      globalBox = `
        <div class="g-row"><span>TOTAL MÍO (TODAS LAS TARJETAS):</span><strong>${mxn(gTotalMio)}</strong></div>
        <div class="g-row"><span>TOTAL TERCEROS (TODAS LAS TARJETAS):</span><strong>${mxn(gTotalTerc)}</strong></div>
        <div class="g-row"><span>TOTAL ${modoLblCap} (MÍO):</span><strong>${mxn(gPerMio)}</strong></div>
        <div class="g-row"><span>TOTAL ${modoLblCap} (TERCEROS):</span><strong>${mxn(gPerTerc)}</strong></div>
        <div class="g-row grand"><span>TOTAL DE TODAS LAS TARJETAS EN ESTE PERIODO:</span><strong>${mxn(gPerMio + gPerTerc)}</strong></div>`;
    }

    const winHtml = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Voucher TDC — ${p.lbl}</title>
      <style>
        *{box-sizing:border-box;margin:0;padding:0}
        body{font-family:'Segoe UI',system-ui,sans-serif;background:#F1F5F9;color:#0F172A;padding:24px}
        .sheet{max-width:780px;margin:0 auto;background:#fff;padding:28px 32px;border-radius:10px;box-shadow:0 4px 20px rgba(0,0,0,.08)}
        .top-bar{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0F172A;padding-bottom:14px;margin-bottom:18px}
        .brand{font-size:20px;font-weight:800;letter-spacing:-.4px}.brand span{color:#2563EB}
        .period{font-size:12px;font-weight:700;color:#1E293B;margin-top:4px}
        .filter-badge{font-size:10px;font-weight:700;background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;padding:4px 10px;border-radius:20px}
        .card-block{border:1px solid #CBD5E1;border-radius:8px;margin-bottom:18px;overflow:hidden;page-break-inside:avoid}
        .card-title{background:#0F172A;color:#fff;padding:10px 14px;font-size:13px;font-weight:700;display:flex;justify-content:space-between;align-items:center}
        .card-title span{font-size:11px;font-weight:400;opacity:.8}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th{text-align:left;padding:8px 12px;background:#F8FAFC;color:#475569;font-size:10px;text-transform:uppercase;border-bottom:1px solid #E2E8F0}
        td{padding:8px 12px;border-bottom:1px solid #F1F5F9;vertical-align:top}
        .sub{font-size:10px;color:#64748B;margin-top:2px}
        .num{text-align:right;font-family:Consolas,monospace;white-space:nowrap}
        .bold{font-weight:700}
        .tag{font-size:10px;font-weight:700;padding:2px 7px;border-radius:12px}
        .tag.mio{background:#D1FAE5;color:#065F46}.tag.terc{background:#F1F5F9;color:#475569}
        .totals-box{background:#F8FAFC;padding:10px 14px;border-top:1px solid #CBD5E1;font-size:12px}
        .t-row{display:flex;justify-content:space-between;padding:2px 0;color:#334155}
        .t-row.hl{border-top:1px dashed #94A3B8;margin-top:5px;padding-top:6px;font-size:13px;color:#0F172A}
        .global-box{background:#0F172A;color:#fff;border-radius:8px;padding:14px 18px;margin-top:10px;page-break-inside:avoid}
        .g-row{display:flex;justify-content:space-between;font-size:12px;padding:3px 0;color:#CBD5E1}
        .g-row strong{font-family:Consolas,monospace;color:#fff}
        .g-row.grand{border-top:1px solid #334155;margin-top:6px;padding-top:8px;font-size:14px;color:#38BDF8;font-weight:800}
        .g-row.grand strong{color:#38BDF8}
        .print-actions{max-width:780px;margin:0 auto 14px;display:flex;justify-content:flex-end;gap:8px}
        .pbtn{padding:8px 16px;border:none;border-radius:8px;font-weight:600;cursor:pointer;font-size:13px}
        .pbtn-p{background:#2563EB;color:#fff}.pbtn-g{background:#E2E8F0;color:#0F172A}
        @media print{body{background:#fff;padding:0}.sheet{box-shadow:none;padding:0;max-width:none}.print-actions{display:none}}
      </style></head><body>
      <div class="print-actions">
        <button class="pbtn pbtn-g" onclick="window.close()">Cerrar</button>
        <button class="pbtn pbtn-p" onclick="window.print()">Guardar como PDF / Imprimir</button>
      </div>
      <div class="sheet">
        <div class="top-bar">
          <div>
            <div class="brand"><span>Woltrol</span> — Voucher TDC</div>
            <div class="period">${periodoTitulo}</div>
          </div>
          <div style="text-align:right">
            <div class="filter-badge">${filtroTitulo}</div>
            <div style="font-size:10px;color:#64748B;margin-top:6px">Generado: ${new Date().toLocaleDateString('es-MX')}</div>
          </div>
        </div>
        ${bloquesHtml.join('')}
        <div class="global-box">${globalBox}</div>
      </div>
    </body></html>`;

    closeModal('m-pdf-tdc');
    const w = window.open('', '_blank');
    if(w){ w.document.write(winHtml); w.document.close(); }
    else alert('Activa las ventanas emergentes para abrir el Voucher PDF.');
  };

  // ── 8. AHORRO POR APARTADOS (CONTENEDORES POR PERIODO + PDF) ───────────
  function getApartados(){
    if(!S.sueldoPorPeriodo) S.sueldoPorPeriodo = {};
    if(!Array.isArray(S.sueldoPorPeriodo.__ahorroApartados)){
      S.sueldoPorPeriodo.__ahorroApartados = [];
    }
    return S.sueldoPorPeriodo.__ahorroApartados;
  }

  function calcAporteApartadoEnPeriodo(ap, p){
    if(!ap || !p) return 0;
    const pIni = new Date(p.ini); pIni.setHours(0,0,0,0);
    const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);
    const manuales = (ap.aportes || []).filter(a => {
      if(a.periodoLbl) return a.periodoLbl === p.lbl;
      if(a.fecha){
        const f = new Date(a.fecha+'T12:00:00'); f.setHours(0,0,0,0);
        return f >= pIni && f <= pFin;
      }
      return false;
    }).reduce((s, a) => s + (parseFloat(a.monto)||0), 0);

    let autoVal = 0;
    if(ap.modo === 'auto' && (ap.autoVal || 0) > 0){
      const fCrea = ap.creadoEl ? new Date(ap.creadoEl+'T12:00:00') : new Date(0);
      fCrea.setHours(0,0,0,0);
      if(pFin >= fCrea){
        if(ap.autoTipo === 'pct'){
          const perc = getSueldoPeriodo() + calcTotalExtras();
          autoVal = Math.round(perc * (ap.autoVal / 100));
        } else {
          autoVal = parseFloat(ap.autoVal) || 0;
        }
      }
    }
    return manuales + autoVal;
  }

  function calcAcumuladoApartadoHastaPeriodo(ap, pIdx){
    const p = PERIODOS[pIdx];
    if(!ap || !p) return 0;
    const pFin = new Date(p.fin); pFin.setHours(0,0,0,0);
    // Sumar todos los aportes manuales con fecha <= pFin
    const sumManual = (ap.aportes || []).reduce((acc, a) => {
      if(!a.fecha) return acc + (parseFloat(a.monto)||0);
      const f = new Date(a.fecha+'T12:00:00'); f.setHours(0,0,0,0);
      return f <= pFin ? acc + (parseFloat(a.monto)||0) : acc;
    }, 0);
    // Sumar aportes automáticos de los periodos desde creadoEl hasta pIdx
    let sumAuto = 0;
    if(ap.modo === 'auto' && (ap.autoVal || 0) > 0){
      const fCrea = ap.creadoEl ? new Date(ap.creadoEl+'T12:00:00') : new Date(0);
      fCrea.setHours(0,0,0,0);
      for(let k = 0; k <= pIdx; k++){
        const pk = PERIODOS[k];
        if(!pk) continue;
        const pkFin = new Date(pk.fin); pkFin.setHours(0,0,0,0);
        if(pkFin >= fCrea){
          if(ap.autoTipo === 'pct'){
            const sld = S.sueldoFijo ? (S.sueldo||0) : (S.sueldoPorPeriodo[pk.lbl]||0);
            sumAuto += Math.round(sld * (ap.autoVal / 100));
          } else {
            sumAuto += parseFloat(ap.autoVal) || 0;
          }
        }
      }
    }
    return sumManual + sumAuto;
  }

  function calcTotalAhorroPeriodoV4(){
    const aps = getApartados();
    const p = PERIODOS[S.periodoIdx];
    if(!p) return 0;
    return aps.reduce((acc, ap) => acc + calcAporteApartadoEnPeriodo(ap, p), 0);
  }

  function calcTotalAhorroAcumuladoV4(){
    const aps = getApartados();
    return aps.reduce((acc, ap) => acc + calcAcumuladoApartadoHastaPeriodo(ap, S.periodoIdx), 0);
  }

  let _editApIdx = -1;
  let _aporteApIdx = -1;

  window.toggleAhoApModo = function(){
    const m = id('aho-ap-modo')?.value || 'manual';
    if(id('aho-ap-auto-wrap')) id('aho-ap-auto-wrap').style.display = m === 'auto' ? 'block' : 'none';
  };

  window.abrirNuevoApartado = function(){
    _editApIdx = -1;
    if(id('m-aho-ap-title')) id('m-aho-ap-title').textContent = 'Nuevo apartado de ahorro';
    if(id('aho-ap-btn-save')) id('aho-ap-btn-save').textContent = 'Guardar apartado';
    id('aho-ap-nombre').value = '';
    id('aho-ap-meta').value = '';
    setSeg('aho-ap-modo', 'manual');
    toggleAhoApModo();
    id('aho-ap-auto-tipo').value = 'fijo';
    id('aho-ap-auto-val').value = '';
    openModal('m-aho-apartado');
  };

  window.editarApartado = function(idx){
    const aps = getApartados();
    const ap = aps[idx];
    if(!ap) return;
    _editApIdx = idx;
    if(id('m-aho-ap-title')) id('m-aho-ap-title').textContent = 'Editar apartado';
    if(id('aho-ap-btn-save')) id('aho-ap-btn-save').textContent = 'Guardar cambios';
    id('aho-ap-nombre').value = ap.nombre || '';
    id('aho-ap-meta').value = ap.meta || '';
    setSeg('aho-ap-modo', ap.modo || 'manual');
    toggleAhoApModo();
    id('aho-ap-auto-tipo').value = ap.autoTipo || 'fijo';
    id('aho-ap-auto-val').value = ap.autoVal || '';
    openModal('m-aho-apartado');
  };

  window.guardarApartado = function(){
    const nombre = id('aho-ap-nombre').value.trim();
    const meta = parseFloat(id('aho-ap-meta').value) || 0;
    const modo = id('aho-ap-modo').value || 'manual';
    const autoTipo = id('aho-ap-auto-tipo').value || 'fijo';
    const autoVal = parseFloat(id('aho-ap-auto-val').value) || 0;
    if(!nombre){ alert('Escribe un nombre para el apartado'); return; }
    if(modo === 'auto' && autoVal <= 0){ alert('Indica el monto o porcentaje automático'); return; }

    const aps = getApartados();
    if(_editApIdx >= 0 && aps[_editApIdx]){
      aps[_editApIdx].nombre = nombre;
      aps[_editApIdx].meta = meta;
      aps[_editApIdx].modo = modo;
      aps[_editApIdx].autoTipo = autoTipo;
      aps[_editApIdx].autoVal = modo === 'auto' ? autoVal : 0;
      _editApIdx = -1;
    } else {
      aps.push({
        id: 'ap_' + Date.now(),
        nombre, meta, modo, autoTipo, autoVal: modo === 'auto' ? autoVal : 0,
        creadoEl: todayStr(),
        aportes: []
      });
    }
    S.ahoMonto = calcTotalAhorroPeriodoV4();
    save();
    closeModal('m-aho-apartado');
    window.renderAll();
  };

  window.eliminarApartado = function(idx){
    const aps = getApartados();
    if(!aps[idx]) return;
    if(!confirm(`¿Eliminar el apartado "${aps[idx].nombre}" y su historial de aportes?`)) return;
    aps.splice(idx, 1);
    S.ahoMonto = calcTotalAhorroPeriodoV4();
    save();
    window.renderAll();
  };

  window.abrirAporteApartado = function(idx){
    const aps = getApartados();
    if(!aps[idx]) return;
    _aporteApIdx = idx;
    if(id('m-aho-aporte-title')) id('m-aho-aporte-title').textContent = `Ahorrar en: ${aps[idx].nombre}`;
    id('aho-aporte-monto').value = '';
    id('aho-aporte-fecha').value = fechaDefaultPeriodo();
    id('aho-aporte-nota').value = '';
    openModal('m-aho-aporte');
  };

  window.guardarAporteApartado = function(){
    const aps = getApartados();
    const ap = aps[_aporteApIdx];
    if(!ap) return;
    const monto = parseFloat(id('aho-aporte-monto').value) || 0;
    const fecha = id('aho-aporte-fecha').value || todayStr();
    const nota = id('aho-aporte-nota').value.trim();
    if(monto <= 0){ alert('Ingresa un monto mayor a 0'); return; }
    const p = PERIODOS[S.periodoIdx];
    if(!Array.isArray(ap.aportes)) ap.aportes = [];
    ap.aportes.push({
      id: 'ab_' + Date.now(),
      periodoLbl: p ? p.lbl : '',
      fecha, monto, nota
    });
    _aporteApIdx = -1;
    S.ahoMonto = calcTotalAhorroPeriodoV4();
    save();
    closeModal('m-aho-aporte');
    window.renderAll();
  };

  window.eliminarAporteApartado = function(apIdx, abId){
    const aps = getApartados();
    const ap = aps[apIdx];
    if(!ap) return;
    ap.aportes = (ap.aportes || []).filter(a => a.id !== abId);
    S.ahoMonto = calcTotalAhorroPeriodoV4();
    save();
    window.renderAll();
  };

  window.renderAhorroConfig = function(){
    S.ahoMonto = calcTotalAhorroPeriodoV4();
  };

  window.renderAhorro = function(){
    const list = id('aho-apartados-list');
    if(!list) return;
    const aps = getApartados();
    const p = PERIODOS[S.periodoIdx];
    const bloq = isPeriodoBloqueado();

    const totPer = calcTotalAhorroPeriodoV4();
    const totAcum = calcTotalAhorroAcumuladoV4();
    S.ahoMonto = totPer;

    if(id('aho-v4-periodo')) id('aho-v4-periodo').textContent = mxn(totPer);
    if(id('aho-v4-total')) id('aho-v4-total').textContent = mxn(totAcum);

    if(!aps.length){
      list.innerHTML = `<div class="card empty" style="grid-column:1/-1">
        <div class="empty-icon">—</div>
        Sin apartados de ahorro aún.<br>
        Crea tu primer apartado (ej. <strong>Coche</strong>, <strong>Zapatos</strong>, <strong>Emergencias</strong>) para controlar tus ahorros por periodo.
      </div>`;
      return;
    }

    list.innerHTML = aps.map((ap, idx) => {
      const enPeriodo = calcAporteApartadoEnPeriodo(ap, p);
      const acumulado = calcAcumuladoApartadoHastaPeriodo(ap, S.periodoIdx);
      const pctMeta = ap.meta > 0 ? Math.min(100, Math.round((acumulado / ap.meta) * 100)) : 0;
      const modoTag = ap.modo === 'auto'
        ? `<span class="badge b">Auto · ${ap.autoTipo==='pct'?ap.autoVal+'%':mxn(ap.autoVal)}</span>`
        : `<span class="badge g">Manual</span>`;

      const aportesDelPer = (ap.aportes || []).filter(a => p && a.periodoLbl === p.lbl);
      const aportesHtml = aportesDelPer.length ? `<div style="border-top:1px solid var(--border);padding-top:6px;display:flex;flex-direction:column;gap:4px">
        ${aportesDelPer.map(a => `<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--text2)">
          <span>${a.fecha}${a.nota?' · '+a.nota:''}</span>
          <span style="display:flex;align-items:center;gap:6px">
            <strong style="color:var(--green);font-family:var(--mono)">+${mxn(a.monto)}</strong>
            ${bloq?'':`<span class="ch-del" onclick="eliminarAporteApartado(${idx},'${a.id}')" title="Quitar aporte">×</span>`}
          </span>
        </div>`).join('')}
      </div>` : '';

      return `<div class="aho-ap-card">
        <div class="aho-ap-hdr">
          <div>
            <div class="aho-ap-name">${ap.nombre}</div>
            ${ap.meta>0?`<div class="aho-ap-meta">Meta: ${mxn(ap.meta)} (${pctMeta}%)</div>`:`<div class="aho-ap-meta">Sin meta definida</div>`}
          </div>
          ${modoTag}
        </div>
        ${ap.meta>0?`<div class="prog" style="margin-top:0"><div class="prog-f" style="width:${pctMeta}%;background:var(--green)"></div></div>`:''}
        <div class="aho-ap-nums">
          <div>
            <div class="aho-ap-num-l">Este periodo</div>
            <div class="aho-ap-num-v pos">${mxn(enPeriodo)}</div>
          </div>
          <div>
            <div class="aho-ap-num-l">Acumulado total</div>
            <div class="aho-ap-num-v" style="color:var(--blue)">${mxn(acumulado)}</div>
          </div>
        </div>
        ${aportesHtml}
        <div class="aho-ap-foot">
          <button type="button" class="btn btn-p btn-sm" onclick="abrirAporteApartado(${idx})" ${bloq?'disabled':''}>+ Aportar</button>
          <div style="display:flex;gap:6px;align-items:center">
            <button type="button" class="item-edit-btn" onclick="editarApartado(${idx})" ${bloq?'disabled':''}>Editar</button>
            ${bloq?'':`<span class="ch-del" onclick="eliminarApartado(${idx})" title="Eliminar apartado">×</span>`}
          </div>
        </div>
      </div>`;
    }).join('');
  };

  window.abrirExportPdfAho = function(){
    const aps = getApartados();
    if(!aps.length){ alert('No tienes apartados de ahorro para exportar.'); return; }
    const sel = id('pdf-aho-ap');
    if(sel){
      sel.innerHTML = `<option value="todos">Todos los apartados (${aps.length})</option>` +
        aps.map(a => `<option value="${a.id}">${a.nombre}</option>`).join('');
    }
    openModal('m-pdf-aho');
  };

  window.generarPdfAho = function(){
    const target = id('pdf-aho-ap')?.value || 'todos';
    const aps = getApartados().filter(a => target === 'todos' || a.id === target);
    if(!aps.length){ alert('Sin apartados para exportar.'); return; }

    let granTotal = 0;
    const blocks = aps.map(ap => {
      const acum = calcAcumuladoApartadoHastaPeriodo(ap, S.periodoIdx);
      granTotal += acum;
      const rows = (ap.aportes || []).map(a => `
        <tr><td>${a.fecha||'—'}</td><td>${a.periodoLbl||'—'}</td><td>${a.nota||'Aporte manual'}</td><td class="num">+${mxn(a.monto)}</td></tr>`).join('');
      return `<div class="block">
        <div class="b-hdr"><strong>${ap.nombre}</strong><span>Total acumulado: ${mxn(acum)}</span></div>
        ${rows ? `<table><thead><tr><th>Fecha</th><th>Periodo</th><th>Nota</th><th class="num">Monto</th></tr></thead><tbody>${rows}</tbody></table>`
               : `<div style="padding:12px;font-size:12px;color:#64748B">Sin aportes manuales registrados${ap.modo==='auto'?' (modo automático activo)':''}.</div>`}
      </div>`;
    }).join('');

    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Reporte de Ahorro</title>
      <style>
        *{box-sizing:border-box;margin:0;padding:0}
        body{font-family:'Segoe UI',system-ui,sans-serif;background:#F1F5F9;color:#0F172A;padding:24px}
        .sheet{max-width:740px;margin:0 auto;background:#fff;padding:28px 32px;border-radius:10px}
        .top{display:flex;justify-content:space-between;border-bottom:2px solid #0F172A;padding-bottom:12px;margin-bottom:18px}
        .block{border:1px solid #CBD5E1;border-radius:8px;margin-bottom:16px;overflow:hidden;page-break-inside:avoid}
        .b-hdr{background:#0F172A;color:#fff;padding:10px 14px;display:flex;justify-content:space-between;font-size:13px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th{text-align:left;padding:8px 12px;background:#F8FAFC;color:#475569;font-size:10px;text-transform:uppercase;border-bottom:1px solid #E2E8F0}
        td{padding:8px 12px;border-bottom:1px solid #F1F5F9}
        .num{text-align:right;font-family:Consolas,monospace;font-weight:700;color:#059669}
        .grand{background:#064E3B;color:#fff;padding:14px 18px;border-radius:8px;display:flex;justify-content:space-between;font-size:14px;font-weight:700}
        .actions{max-width:740px;margin:0 auto 12px;display:flex;justify-content:flex-end;gap:8px}
        .btn{padding:8px 16px;border:none;border-radius:8px;cursor:pointer;font-weight:600}
        @media print{body{background:#fff;padding:0}.sheet{padding:0}.actions{display:none}}
      </style></head><body>
      <div class="actions">
        <button class="btn" onclick="window.close()">Cerrar</button>
        <button class="btn" style="background:#059669;color:#fff" onclick="window.print()">Guardar como PDF / Imprimir</button>
      </div>
      <div class="sheet">
        <div class="top">
          <div><div style="font-size:20px;font-weight:800"><span style="color:#059669">Woltrol</span> — Reporte de Ahorro</div><div style="font-size:11px;color:#64748B;margin-top:4px">Apartados acumulados al ${new Date().toLocaleDateString('es-MX')}</div></div>
        </div>
        ${blocks}
        <div class="grand"><span>TOTAL AHORRO ACUMULADO</span><span style="font-family:Consolas,monospace">${mxn(granTotal)}</span></div>
      </div></body></html>`;
    closeModal('m-pdf-aho');
    const w = window.open('', '_blank');
    if(w){ w.document.write(html); w.document.close(); }
  };

  // Sincronizar Ahorro acumulado en Principal (4 tarjetas)
  const _v3RenderPrincipal = window.renderPrincipal;
  window.renderPrincipal = function(){
    S.ahoMonto = calcTotalAhorroPeriodoV4();
    _v3RenderPrincipal();
    const acumAho = calcTotalAhorroAcumuladoV4();
    if(id('m-ahorro-acum')) id('m-ahorro-acum').textContent = mxn(acumAho);
    if(id('disp-ahorro-acum')) id('disp-ahorro-acum').textContent = mxn(acumAho);
  };

  // ── 9. REINICIO DESDE HOY (FIX REAL), LIMPIAR SECCIÓN Y REINICIO FÁBRICA ─
  window.reiniciarHistorialDesdeHoy = async function(){
    if(!confirm('¿Empezar tu historial desde HOY?\n\n• Se borrarán TODOS los periodos pasados guardados (incluyendo los automáticos).\n• Tus tarjetas, compras, MSI, servicios, deudas y apartados se conservarán intactos.\n• Tu periodo actual será oficialmente tu Periodo 1.')) return;
    try {
      await supa.from('historial').delete().eq('user_id', UID);
      S.historial = [];
      S.fechaInicioUso = todayStr();
      PERIODOS = calcPeriodosDesdeHoy();
      S.periodoIdx = calcPeriodoActualIdx();
      await saveConfigDB();
      localStorage.setItem('finanzas_' + UID, JSON.stringify(S));
      closeModal('m-cfg');
      window.renderAll();
      alert('Listo. Tu historial y acumulados ahora inician desde hoy.');
    } catch(e){
      console.error(e);
      alert('Error al reiniciar el historial.');
    }
  };

  window.limpiarSeccionEspecifica = async function(){
    const sec = id('cfg-clean-sec')?.value;
    if(!sec){ alert('Selecciona una sección para vaciar.'); return; }
    const nombres = {
      servicios:'Servicios', movimientos:'Compras TDC', msis:'MSI',
      deudas:'Deudas y Tandas', extras:'Extras', otros:'Otros gastos',
      ahorro:'Apartados de Ahorro', historial:'Historial de periodos'
    };
    if(!confirm(`¿Vaciar por completo "${nombres[sec]}"?\n\nEsta acción no se puede deshacer.`)) return;
    try {
      if(sec === 'servicios'){ await supa.from('servicios').delete().eq('user_id', UID); S.servicios = []; }
      else if(sec === 'movimientos'){ await supa.from('movimientos').delete().eq('user_id', UID); S.movimientos = []; }
      else if(sec === 'msis'){ await supa.from('msis').delete().eq('user_id', UID); S.msis = []; }
      else if(sec === 'deudas'){ await supa.from('deudas').delete().eq('user_id', UID); S.deudas = []; }
      else if(sec === 'extras'){ await supa.from('extras').delete().eq('user_id', UID); S.extras = []; }
      else if(sec === 'otros'){ S.otrosGastos = []; }
      else if(sec === 'ahorro'){ if(S.sueldoPorPeriodo) S.sueldoPorPeriodo.__ahorroApartados = []; S.ahoMonto = 0; }
      else if(sec === 'historial'){ await supa.from('historial').delete().eq('user_id', UID); S.historial = []; S.fechaInicioUso = todayStr(); PERIODOS = calcPeriodosDesdeHoy(); S.periodoIdx = calcPeriodoActualIdx(); }
      await saveConfigDB();
      localStorage.setItem('finanzas_' + UID, JSON.stringify(S));
      id('cfg-clean-sec').value = '';
      closeModal('m-cfg');
      window.renderAll();
      alert(`Sección "${nombres[sec]}" vaciada correctamente.`);
    } catch(e){
      console.error(e);
      alert('Error al vaciar la sección.');
    }
  };

  window.reiniciarAppDeFabrica = async function(){
    if(!confirm('¿REINICIAR LA APP DE FÁBRICA DESDE CERO?\n\nSe borrarán TODOS tus registros (tarjetas, compras, MSI, servicios, deudas, extras, ahorro, divisas e historial), se cerrará tu sesión y al entrar volverá a salir el tutorial inicial.')) return;
    if(!confirm('Confirmación final: ¿Estás 100% seguro de borrar todo y empezar desde 0?')) return;
    try {
      const tablas = ['servicios','extras','tarjetas','movimientos','msis','deudas','historial','notificaciones_estado','divisas_movs'];
      for(const t of tablas){
        try { await supa.from(t).delete().eq('user_id', UID); } catch(_){}
      }
      const resetPayload = {
        user_id: UID, modo:'QUINCENAL', dia_sem:'Viernes',
        sueldo:0, sueldo_fijo:true, aho_modo:'pct', aho_pct:10, aho_fijo:0, aho_monto:0,
        periodo_cerrado:false, fecha_inicio_uso:todayStr(), tema:'clasico',
        secciones: JSON.stringify({principal:true,servicios:true,extras:true,tdc:true,msi:true,deudas:true,otros:true,divisas:false,ahorro:true}),
        sueldo_por_periodo:'{}', otros_gastos:'[]', onboarding_done:false
      };
      await supa.from('config').upsert(resetPayload, { onConflict:'user_id' });
      localStorage.removeItem('finanzas_' + UID);
      localStorage.removeItem('onboarding_done_' + UID);
      closeModal('m-cfg');
      alert('App reiniciada desde cero. Inicia sesión nuevamente para ver el asistente inicial.');
      cerrarSesion();
    } catch(e){
      console.error('reiniciarAppDeFabrica error:', e);
      alert('Ocurrió un error durante el reinicio.');
    }
  };



  // ── 10. V4.1: DESCARGA DIRECTA DE PDF (iPHONE SAFARI/PWA + WINDOWS) ────
  async function _descargarPdfDesdeHtml(bodyHtml, cssExtra, filename, btnId){
    const btn = btnId ? id(btnId) : null;
    const origTxt = btn ? btn.textContent : '';
    if(btn){ btn.disabled = true; btn.textContent = 'Generando PDF...'; }

    // Si html2pdf no cargó (ej. sin internet), fallback limpio a ventana imprimible
    if(typeof window.html2pdf === 'undefined'){
      const fallbackWin = window.open('', '_blank');
      if(fallbackWin){
        fallbackWin.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${filename}</title><style>${cssExtra}</style></head><body>${bodyHtml}</body></html>`);
        fallbackWin.document.close();
        setTimeout(() => fallbackWin.print(), 300);
      } else {
        alert('No se pudo cargar el generador de PDF. Verifica tu conexión.');
      }
      if(btn){ btn.disabled = false; btn.textContent = origTxt; }
      return;
    }

    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:0;top:0;width:720px;background:#ffffff;color:#0F172A;z-index:-9999;opacity:0;pointer-events:none;padding:0;margin:0;';
    host.innerHTML = `<style>${cssExtra}</style><div class="pdf-root">${bodyHtml}</div>`;
    document.body.appendChild(host);

    try {
      const targetEl = host.querySelector('.pdf-root');
      const opt = {
        margin: [8, 8, 8, 8],
        filename: filename,
        image: { type: 'jpeg', quality: 0.96 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0, x: 0, y: 0, width: 720, windowWidth: 720 },
        jsPDF: { unit: 'mm', format: 'letter', orientation: 'portrait' },
        pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
      };

      const blob = await window.html2pdf().set(opt).from(targetEl).outputPdf('blob');
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const isMobile = isIOS || /Android/i.test(navigator.userAgent);

      if(isMobile && navigator.share && typeof File !== 'undefined'){
        const file = new File([blob], filename, { type: 'application/pdf' });
        if(navigator.canShare && navigator.canShare({ files: [file] })){
          try {
            await navigator.share({ files: [file], title: filename });
            return;
          } catch(shareErr){
            if(shareErr && shareErr.name === 'AbortError') return;
          }
        }
      }

      const blobUrl = URL.createObjectURL(blob);
      if(isIOS){
        // Fallback iOS si Share API no está disponible: abrir PDF nativo en Safari
        window.location.href = blobUrl;
      } else {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
      }
    } catch(err){
      console.error('Error generando PDF:', err);
      alert('No se pudo generar el PDF. Intenta nuevamente.');
    } finally {
      host.remove();
      if(btn){ btn.disabled = false; btn.textContent = origTxt; }
    }
  }

  window.generarPdfTdc = async function(){
    const tarElegida = id('pdf-tdc-tar')?.value || 'todas';
    const filtro = id('pdf-tdc-filtro')?.value || 'ambos';
    const p = PERIODOS[S.periodoIdx] || PERIODOS[0];
    if(!p){ alert('No hay periodo seleccionado.'); return; }

    const modoLbl = S.modo === 'SEMANAL' ? 'semana' : 'quincena';
    const modoLblCap = S.modo === 'SEMANAL' ? 'SEMANA' : 'QUINCENA';
    const periodoTitulo = `PERIODO ${fmtFechaLargaUpper(p.ini)} AL ${fmtFechaLargaUpper(p.fin)}`;
    const filtroTitulo = filtro === 'mio' ? 'SOLO GASTOS MÍOS' : filtro === 'terceros' ? 'SOLO GASTOS DE TERCEROS' : 'GASTOS MÍOS Y DE TERCEROS';

    const tarjetasTarget = S.tarjetas.filter(t => itemVisibleEnPeriodo(t) && (tarElegida === 'todas' || t.nombre === tarElegida));

    let gTotalMio = 0, gTotalTerc = 0, gPerMio = 0, gPerTerc = 0;
    const bloquesHtml = [];

    tarjetasTarget.forEach(tar => {
      const compras = S.movimientos.filter(m => m.tarjeta === tar.nombre && itemVisibleEnPeriodo(m)).map(m => {
        const calc = calcCompraTdcEnPeriodo(m, tar);
        if(!calc) return null;
        return { tipo:'Compra', concepto:m.concepto, fecha:m.fecha, titular:m.incluir==='SI'?'mio':'terceros', total:m.monto, periodo:calc.pagoPeriodo, sub:`${S.modo==='SEMANAL'?'S':'Q'}${calc.quincenaActual}/${calc.nTotal}` };
      }).filter(Boolean);

      const msis = S.msis.filter(m => m.tarjeta === tar.nombre && itemVisibleEnPeriodo(m)).map(m => {
        const st = estadoMsiEnPeriodo(m, tar);
        if(st.estado !== 'activo' || !st.calc) return null;
        return { tipo:'MSI', concepto:m.concepto, fecha:m.fechaCompra||'—', titular:m.incluir==='SI'?'mio':'terceros', total:st.calc.pagoMensual, periodo:st.calc.pagoQuincena, sub:`Mes ${st.calc.plazoActual}/${m.plazo} · ${S.modo==='SEMANAL'?'S':'Q'}${st.calc.quincenaActual}/${st.calc.nTotal}` };
      }).filter(Boolean);

      let items = [...compras, ...msis];
      if(filtro === 'mio') items = items.filter(x => x.titular === 'mio');
      else if(filtro === 'terceros') items = items.filter(x => x.titular === 'terceros');
      if(!items.length) return;

      const tMio = items.filter(x=>x.titular==='mio').reduce((a,x)=>a+x.total, 0);
      const tTerc = items.filter(x=>x.titular==='terceros').reduce((a,x)=>a+x.total, 0);
      const pMio = items.filter(x=>x.titular==='mio').reduce((a,x)=>a+x.periodo, 0);
      const pTerc = items.filter(x=>x.titular==='terceros').reduce((a,x)=>a+x.periodo, 0);

      gTotalMio += tMio; gTotalTerc += tTerc; gPerMio += pMio; gPerTerc += pTerc;

      const rowsHtml = items.map(it => `
        <tr>
          <td><strong>${it.concepto}</strong><div class="sub">${it.tipo} · ${it.fecha} · ${it.sub}</div></td>
          ${filtro==='ambos'?`<td><span class="tag ${it.titular==='mio'?'mio':'terc'}">${it.titular==='mio'?'Mío':'Tercero'}</span></td>`:''}
          <td class="num">${mxn(it.total)}</td>
          <td class="num bold">${mxn(it.periodo)}</td>
        </tr>`).join('');

      let totalsCard = '';
      if(filtro === 'mio'){
        totalsCard = `
          <div class="t-row"><span>Total Mío (${tar.nombre}):</span><strong>${mxn(tMio)}</strong></div>
          <div class="t-row hl"><span>Esta ${modoLbl} se paga (Mío):</span><strong>${mxn(pMio)}</strong></div>`;
      } else if(filtro === 'terceros'){
        totalsCard = `
          <div class="t-row"><span>Total Terceros (${tar.nombre}):</span><strong>${mxn(tTerc)}</strong></div>
          <div class="t-row hl"><span>Esta ${modoLbl} se paga (Terceros):</span><strong>${mxn(pTerc)}</strong></div>`;
      } else {
        totalsCard = `
          <div class="t-row"><span>Total Mío:</span><strong>${mxn(tMio)}</strong></div>
          <div class="t-row"><span>Total Terceros:</span><strong>${mxn(tTerc)}</strong></div>
          <div class="t-row"><span>Esta ${modoLbl} se paga (Mío):</span><strong>${mxn(pMio)}</strong></div>
          <div class="t-row"><span>Esta ${modoLbl} se paga (Terceros):</span><strong>${mxn(pTerc)}</strong></div>
          <div class="t-row hl"><span>Total Tarjeta (${tar.nombre}) este periodo:</span><strong>${mxn(pMio + pTerc)}</strong></div>`;
      }

      bloquesHtml.push(`
        <div class="card-block">
          <div class="card-title">${tar.nombre} <span>Corte día ${tar.corte} · Pago ${tar.modo==='DÍA DEL MES'?'día '+tar.pago:tar.pago+' días tras corte'}</span></div>
          <table>
            <thead><tr><th>Concepto</th>${filtro==='ambos'?'<th>Titular</th>':''}<th class="num">Cargo / Mes</th><th class="num">Esta ${modoLbl}</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="totals-box">${totalsCard}</div>
        </div>`);
    });

    if(!bloquesHtml.length){
      alert('No hay cargos que coincidan con ese filtro en este periodo.');
      return;
    }

    let globalBox = '';
    if(filtro === 'mio'){
      globalBox = `
        <div class="g-row"><span>TOTAL MÍO (TODAS LAS TARJETAS):</span><strong>${mxn(gTotalMio)}</strong></div>
        <div class="g-row grand"><span>TOTAL ${modoLblCap} (MÍO) EN ESTE PERIODO:</span><strong>${mxn(gPerMio)}</strong></div>`;
    } else if(filtro === 'terceros'){
      globalBox = `
        <div class="g-row"><span>TOTAL TERCEROS (TODAS LAS TARJETAS):</span><strong>${mxn(gTotalTerc)}</strong></div>
        <div class="g-row grand"><span>TOTAL ${modoLblCap} (TERCEROS) EN ESTE PERIODO:</span><strong>${mxn(gPerTerc)}</strong></div>`;
    } else {
      globalBox = `
        <div class="g-row"><span>TOTAL MÍO (TODAS LAS TARJETAS):</span><strong>${mxn(gTotalMio)}</strong></div>
        <div class="g-row"><span>TOTAL TERCEROS (TODAS LAS TARJETAS):</span><strong>${mxn(gTotalTerc)}</strong></div>
        <div class="g-row"><span>TOTAL ${modoLblCap} (MÍO):</span><strong>${mxn(gPerMio)}</strong></div>
        <div class="g-row"><span>TOTAL ${modoLblCap} (TERCEROS):</span><strong>${mxn(gPerTerc)}</strong></div>
        <div class="g-row grand"><span>TOTAL DE TODAS LAS TARJETAS EN ESTE PERIODO:</span><strong>${mxn(gPerMio + gPerTerc)}</strong></div>`;
    }

    const pdfCss = `
      .pdf-root{font-family:'Segoe UI',system-ui,sans-serif;color:#0F172A;background:#fff;padding:12px 14px;width:720px}
      .top-bar{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0F172A;padding-bottom:10px;margin-bottom:14px}
      .brand{font-size:18px;font-weight:800;letter-spacing:-.3px}.brand span{color:#2563EB}
      .period{font-size:11px;font-weight:700;color:#1E293B;margin-top:4px}
      .filter-badge{font-size:9.5px;font-weight:700;background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;padding:3px 9px;border-radius:16px;display:inline-block}
      .card-block{border:1px solid #CBD5E1;border-radius:6px;margin-bottom:14px;overflow:hidden;page-break-inside:avoid}
      .card-title{background:#0F172A;color:#fff;padding:8px 12px;font-size:12px;font-weight:700;display:flex;justify-content:space-between;align-items:center}
      .card-title span{font-size:10px;font-weight:400;opacity:.85}
      table{width:100%;border-collapse:collapse;font-size:11px}
      th{text-align:left;padding:6px 10px;background:#F8FAFC;color:#475569;font-size:9.5px;text-transform:uppercase;border-bottom:1px solid #E2E8F0}
      td{padding:6px 10px;border-bottom:1px solid #F1F5F9;vertical-align:top}
      .sub{font-size:9.5px;color:#64748B;margin-top:2px}
      .num{text-align:right;font-family:Consolas,monospace;white-space:nowrap}
      .bold{font-weight:700}
      .tag{font-size:9.5px;font-weight:700;padding:2px 6px;border-radius:10px}
      .tag.mio{background:#D1FAE5;color:#065F46}.tag.terc{background:#F1F5F9;color:#475569}
      .totals-box{background:#F8FAFC;padding:8px 12px;border-top:1px solid #CBD5E1;font-size:11px}
      .t-row{display:flex;justify-content:space-between;padding:2px 0;color:#334155}
      .t-row.hl{border-top:1px dashed #94A3B8;margin-top:4px;padding-top:5px;font-size:12px;color:#0F172A}
      .global-box{background:#0F172A;color:#fff;border-radius:6px;padding:12px 14px;margin-top:8px;page-break-inside:avoid}
      .g-row{display:flex;justify-content:space-between;font-size:11px;padding:2px 0;color:#CBD5E1}
      .g-row strong{font-family:Consolas,monospace;color:#fff}
      .g-row.grand{border-top:1px solid #334155;margin-top:5px;padding-top:7px;font-size:13px;color:#38BDF8;font-weight:800}
      .g-row.grand strong{color:#38BDF8}
    `;

    const bodyHtml = `
      <div class="top-bar">
        <div>
          <div class="brand"><span>Woltrol</span> — Voucher TDC</div>
          <div class="period">${periodoTitulo}</div>
        </div>
        <div style="text-align:right">
          <div class="filter-badge">${filtroTitulo}</div>
          <div style="font-size:9.5px;color:#64748B;margin-top:5px">Generado: ${new Date().toLocaleDateString('es-MX')}</div>
        </div>
      </div>
      ${bloquesHtml.join('')}
      <div class="global-box">${globalBox}</div>
    `;

    const safeLbl = (p.lbl || todayStr()).replace(/[^a-zA-Z0-9_-]+/g, '-');
    const safeTar = tarElegida === 'todas' ? 'Todas' : tarElegida.replace(/[^a-zA-Z0-9_-]+/g, '-');
    const filename = `Voucher-TDC-${safeTar}-${safeLbl}.pdf`;

    await _descargarPdfDesdeHtml(bodyHtml, pdfCss, filename, 'btn-gen-pdf-tdc');
    closeModal('m-pdf-tdc');
  };

  window.generarPdfAho = async function(){
    const target = id('pdf-aho-ap')?.value || 'todos';
    const aps = getApartados().filter(a => target === 'todos' || a.id === target);
    if(!aps.length){ alert('Sin apartados para exportar.'); return; }

    let granTotal = 0;
    const blocks = aps.map(ap => {
      const acum = calcAcumuladoApartadoHastaPeriodo(ap, S.periodoIdx);
      granTotal += acum;
      const rows = (ap.aportes || []).map(a => `
        <tr><td>${a.fecha||'—'}</td><td>${a.periodoLbl||'—'}</td><td>${a.nota||'Aporte manual'}</td><td class="num">+${mxn(a.monto)}</td></tr>`).join('');
      return `<div class="block">
        <div class="b-hdr"><strong>${ap.nombre}</strong><span>Total acumulado: ${mxn(acum)}</span></div>
        ${rows ? `<table><thead><tr><th>Fecha</th><th>Periodo</th><th>Nota</th><th class="num">Monto</th></tr></thead><tbody>${rows}</tbody></table>`
               : `<div style="padding:10px 12px;font-size:11px;color:#64748B">Sin aportes manuales registrados${ap.modo==='auto'?' (modo automático activo)':''}.</div>`}
      </div>`;
    }).join('');

    const pdfCss = `
      .pdf-root{font-family:'Segoe UI',system-ui,sans-serif;color:#0F172A;background:#fff;padding:12px 14px;width:720px}
      .top{border-bottom:2px solid #0F172A;padding-bottom:10px;margin-bottom:14px}
      .block{border:1px solid #CBD5E1;border-radius:6px;margin-bottom:14px;overflow:hidden;page-break-inside:avoid}
      .b-hdr{background:#0F172A;color:#fff;padding:8px 12px;display:flex;justify-content:space-between;font-size:12px}
      table{width:100%;border-collapse:collapse;font-size:11px}
      th{text-align:left;padding:6px 10px;background:#F8FAFC;color:#475569;font-size:9.5px;text-transform:uppercase;border-bottom:1px solid #E2E8F0}
      td{padding:6px 10px;border-bottom:1px solid #F1F5F9}
      .num{text-align:right;font-family:Consolas,monospace;font-weight:700;color:#059669;white-space:nowrap}
      .grand{background:#064E3B;color:#fff;padding:12px 14px;border-radius:6px;display:flex;justify-content:space-between;font-size:13px;font-weight:700;page-break-inside:avoid}
    `;

    const bodyHtml = `
      <div class="top">
        <div style="font-size:18px;font-weight:800"><span style="color:#059669">Woltrol</span> — Reporte de Ahorro</div>
        <div style="font-size:10.5px;color:#64748B;margin-top:4px">Apartados acumulados al ${new Date().toLocaleDateString('es-MX')}</div>
      </div>
      ${blocks}
      <div class="grand"><span>TOTAL AHORRO ACUMULADO</span><span style="font-family:Consolas,monospace">${mxn(granTotal)}</span></div>
    `;

    const filename = `Reporte-Ahorro-${todayStr()}.pdf`;
    await _descargarPdfDesdeHtml(bodyHtml, pdfCss, filename, 'btn-gen-pdf-aho');
    closeModal('m-pdf-aho');
  };


  // ── 11. BOTÓN "✦ HAZTE PRO" (PC & MÓVIL) + LÍMITES FREE (2 TDC, 3 SERVICIOS, 1 AHORRO) ──
  function esCuentaProWoltrol(){
    if(typeof CURRENT_USER === 'undefined' || !CURRENT_USER) return false;
    if(CURRENT_USER.rol === 'superadmin' || CURRENT_USER.plan_vitalicio) return true;
    if(CURRENT_USER.plan !== 'pro') return false;
    if(!CURRENT_USER.plan_vence_el) return true;
    return new Date(CURRENT_USER.plan_vence_el) > new Date();
  }

  function actualizarBotonHaztePro(){
    const esPro = esCuentaProWoltrol();
    const isUser = !!(typeof CURRENT_USER !== 'undefined' && CURRENT_USER && CURRENT_USER.rol === 'user');
    const mostrar = isUser && !esPro;
    const pcWrap = id('sb-hazte-pro-wrap');
    const mobBtn = id('hdr-hazte-pro-btn');
    if(pcWrap) pcWrap.style.display = mostrar ? 'block' : 'none';
    if(mobBtn) mobBtn.style.display = mostrar ? 'inline-flex' : 'none';
  }

  function validarLimiteFreeWoltrol(tipo, cantidadActual, etiqueta){
    if(esCuentaProWoltrol()) return true;
    const limites = { tdc: 2, servicio: 3, ahorro: 1 };
    const max = limites[tipo];
    if(typeof max !== 'number') return true;
    if(cantidadActual >= max){
      alert(`Plan FREE: máximo ${max} ${etiqueta}. Pásate a PRO para agregar más sin límites.`);
      if(typeof abrirCuenta === 'function') abrirCuenta('plan');
      return false;
    }
    return true;
  }

  const _origAbrirTarGuard = window.abrirAgregarTar;
  window.abrirAgregarTar = function(){
    const activas = (S.tarjetas || []).filter(itemActivoHoy).length;
    if(!validarLimiteFreeWoltrol('tdc', activas, 'tarjetas TDC')) return;
    return _origAbrirTarGuard();
  };

  const _v4OrigOpenModal = window.openModal;
  window.openModal = function(mid){
    if(mid === 'm-svc' && _editSvcIdx === -1){
      const actSvc = (S.servicios || []).filter(itemVisibleEnPeriodo).length;
      if(!validarLimiteFreeWoltrol('servicio', actSvc, 'servicios')) return;
    }
    if(mid === 'm-aho-apartado' && _editApIdx === -1){
      const actAho = getApartados().length;
      if(!validarLimiteFreeWoltrol('ahorro', actAho, 'tarjetas de ahorro')) return;
    }
    return _v4OrigOpenModal(mid);
  };

  const _v4OrigRenderAll = window.renderAll;
  window.renderAll = function(){
    _v4OrigRenderAll();
    actualizarBotonHaztePro();
  };


  // ── 12. WOLTROL v9.0: TUTORIAL COMPLETO, RESET SECCIONES AL BAJAR A FREE, CANDADOS VISUALES Y ANUNCIOS ──
  const TOUR_STEPS = [
    {
      selector: '#scr-principal',
      titulo: 'Panel Principal',
      cuerpo: 'Aquí ves tu sueldo, ingresos extra, deducciones y tu saldo disponible del periodo activo o semanal.',
      freeNota: 'Disponible en plan FREE y PRO.'
    },
    {
      selector: '[data-tab="servicios"]',
      titulo: 'Servicios fijos',
      cuerpo: 'Registra pagos recurrentes (luz, internet, pasajes) para apartar automáticamente su parte en cada periodo.',
      freeNota: 'Plan FREE: hasta 3 servicios. Plan PRO: ilimitados.'
    },
    {
      selector: '[data-tab="tdc"]',
      titulo: 'Tarjetas TDC, Compras y MSI',
      cuerpo: 'Administra fechas de corte, compras del ciclo y Meses Sin Intereses (MSI) separando lo tuyo de terceros.',
      freeNota: 'Plan FREE: hasta 2 tarjetas TDC. Plan PRO: ilimitadas.'
    },
    {
      selector: '[data-tab="ahorro"]',
      titulo: 'Ahorro por apartados',
      cuerpo: 'Crea apartados con metas o aportes automáticos por periodo para ver cuánto apartas y tu acumulado total.',
      freeNota: 'Plan FREE: 1 tarjeta/apartado de ahorro. Plan PRO: ilimitados.'
    },
    {
      selector: '[data-tab="deudas"]',
      titulo: 'Deudas y Tandas',
      cuerpo: 'Controla préstamos y tandas con fechas de pago, plazos y premios automáticos en percepciones.',
      freeNota: 'En plan FREE las Tandas aparecen bloqueadas (candado/gris); se desbloquean en plan PRO.'
    },
    {
      selector: '[data-tab="divisas"]',
      titulo: 'Divisas (USD)',
      cuerpo: 'Registra dólares acumulados, consulta el tipo de cambio y conviértelos a MXN sumándolos a tus extras.',
      freeNota: 'En plan FREE Divisas aparece bloqueada (candado/gris); se desbloquea al pasar a PRO.'
    }
  ];

  let _tourIdx = 0;
  let _tourActive = false;

  function _limpiarHighlightTour(){
    document.querySelectorAll('.woltrol-tour-highlight').forEach(el => el.classList.remove('woltrol-tour-highlight'));
    const cl = document.getElementById('woltrol-tour-spotlight-clone');
    if(cl) cl.style.display = 'none';
  }

  window.iniciarTutorialWoltrol = function(){
    if(!document.getElementById('woltrol-tour-overlay')) return;
    _tourIdx = 0;
    _tourActive = true;
    document.getElementById('woltrol-tour-overlay').style.display = 'flex';
    _renderPasoTour();
  };

  function _obtenerTargetVisible(selector){
    const candidatos = Array.from(document.querySelectorAll(selector));
    return candidatos.find(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }) || candidatos[0] || null;
  }

  function _renderPasoTour(){
    _limpiarHighlightTour();
    const step = TOUR_STEPS[_tourIdx];
    const ov = document.getElementById('woltrol-tour-overlay');
    if(!step || !ov){ _tourActive = false; return; }

    if(id('tour-step-badge')) id('tour-step-badge').textContent = `Paso ${_tourIdx + 1} de ${TOUR_STEPS.length}`;
    if(id('tour-title')) id('tour-title').textContent = step.titulo;
    if(id('tour-body')) id('tour-body').textContent = step.cuerpo;
    if(id('tour-plan-note')) id('tour-plan-note').textContent = step.freeNota;

    const target = _obtenerTargetVisible(step.selector);
    let cl = document.getElementById('woltrol-tour-spotlight-clone');
    if(!cl){
      cl = document.createElement('div');
      cl.id = 'woltrol-tour-spotlight-clone';
      document.body.appendChild(cl);
    }
    if(target){
      target.classList.add('woltrol-tour-highlight');
      try { target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); } catch(_){}
      setTimeout(() => {
        if(!_tourActive) return;
        const r = target.getBoundingClientRect();
        if(r.width > 0 && r.height > 0){
          const isMobileNav = target.classList.contains('mbn-item');
          const isSidebarNav = target.classList.contains('sb-tab');
          cl.style.display = (isMobileNav || isSidebarNav) ? 'flex' : 'block';
          cl.style.flexDirection = isMobileNav ? 'column' : 'row';
          cl.style.alignItems = 'center';
          cl.style.justifyContent = isMobileNav ? 'center' : 'flex-start';
          cl.style.gap = isMobileNav ? '3px' : '8px';
          cl.style.padding = (isMobileNav || isSidebarNav) ? '6px 10px' : '12px';
          cl.style.left = `${Math.max(8, Math.min(window.innerWidth - r.width - 12, r.left - 4))}px`;
          cl.style.top = `${Math.max(8, r.top - 4)}px`;
          cl.style.width = `${Math.min(window.innerWidth - 16, r.width + 8)}px`;
          cl.style.height = `${Math.min(260, r.height + 8)}px`;
          cl.style.boxSizing = 'border-box';
          cl.innerHTML = target.innerHTML;
        }
      }, 120);
    }

    const prevBtn = id('tour-btn-prev');
    if(prevBtn) prevBtn.disabled = _tourIdx === 0;
    const nextBtn = id('tour-btn-next');
    if(nextBtn) nextBtn.textContent = (_tourIdx === TOUR_STEPS.length - 1) ? 'Finalizar (Ok)' : 'Ok';
  }

  window.addEventListener('resize', () => {
    if(_tourActive) _renderPasoTour();
  });

  window.pasoTutorialWoltrol = function(delta){
    if(!_tourActive) return;
    const next = _tourIdx + delta;
    if(next < 0) return;
    if(next >= TOUR_STEPS.length){
      _completarTutorialWoltrol();
      return;
    }
    _tourIdx = next;
    _renderPasoTour();
  };

  window.omitirTutorialWoltrol = function(){
    _completarTutorialWoltrol();
  };

  async function _completarTutorialWoltrol(){
    _tourActive = false;
    _limpiarHighlightTour();
    const ov = document.getElementById('woltrol-tour-overlay');
    if(ov) ov.style.display = 'none';
    if(typeof CURRENT_USER !== 'undefined' && CURRENT_USER){
      CURRENT_USER.tutorial_visto = true;
      localStorage.setItem('woltrol_tour_v9_' + CURRENT_USER.auth_id, '1');
      try {
        await supa.from('perfiles').update({ tutorial_visto: true }).eq('id', CURRENT_USER.auth_id);
      } catch(_){}
    }
  }

  // Reemplazar onboarding viejo: todas las secciones activas por defecto y lanzamiento del tutorial basado en BD
  window.mostrarOnboardingSiEsNecesario = function(){
    if(!S) return;
    S.secciones = { principal:true, servicios:true, extras:true, tdc:true, msi:true, deudas:true, otros:true, divisas:true, ahorro:true };
    if(S.onboardingDone !== true){
      onbNext(0);
      openModal('m-onboard');
      return;
    }
    if(typeof CURRENT_USER !== 'undefined' && CURRENT_USER && CURRENT_USER.auth_id){
      const tourKey = 'woltrol_tour_v9_' + CURRENT_USER.auth_id;
      if(CURRENT_USER.tutorial_visto === true){
        localStorage.setItem(tourKey, '1');
        return;
      }
      if(localStorage.getItem(tourKey) === '1'){
        CURRENT_USER.tutorial_visto = true;
        supa.from('perfiles').update({ tutorial_visto: true }).eq('id', CURRENT_USER.auth_id).then(()=>{}).catch(()=>{});
        return;
      }
      setTimeout(() => window.iniciarTutorialWoltrol(), 350);
    }
  };

  const _origOnbFinish = window.onbFinish;
  if(typeof _origOnbFinish === 'function'){
    window.onbFinish = async function(){
      if(S){
        S.secciones = { principal:true, servicios:true, extras:true, tdc:true, msi:true, deudas:true, otros:true, divisas:true, ahorro:true };
      }
      await _origOnbFinish();
      setTimeout(() => window.iniciarTutorialWoltrol(), 300);
    };
  }

  // Aplicar candados visuales en FREE, resetear secciones si expiró PRO y celebrar subida a PRO
  let _wasProWoltrol = null;
  function _aplicarCandadosYTransicionesPro(){
    const esPro = esCuentaProWoltrol();
    const isUser = !!(typeof CURRENT_USER !== 'undefined' && CURRENT_USER && CURRENT_USER.rol === 'user');

    // Si el usuario estaba en PRO y pasó a FREE, activar todas las secciones automáticamente
    if(isUser && _wasProWoltrol === true && !esPro){
      S.secciones = { principal:true, servicios:true, extras:true, tdc:true, msi:true, deudas:true, otros:true, divisas:true, ahorro:true };
      save().catch(()=>{});
    }

    // Si pasó de FREE a PRO, animar desbloqueo rápido y mostrar modal de bienvenida PRO
    if(isUser && _wasProWoltrol === false && esPro){
      ['[data-tab="divisas"]', '[data-tab="deudas"]'].forEach(sel => {
        document.querySelectorAll(sel).forEach(el => el.classList.add('woltrol-pro-unlocking'));
      });
      openModal('m-bienvenido-pro');
    }

    if(isUser) _wasProWoltrol = esPro;

    // En FREE: mostrar Tandas y Divisas con candado visual y tono gris (visibles en el menú pero bloqueadas)
    const restrictedTabs = ['divisas'];
    restrictedTabs.forEach(tKey => {
      document.querySelectorAll(`.sb-tab[data-tab="${tKey}"], .mbn-item[data-tab="${tKey}"]`).forEach(el => {
        if(!esPro){
          el.style.display = '';
          el.classList.add('woltrol-free-locked-item');
          if(!el.querySelector('.woltrol-lock-tag')){
            const tag = document.createElement('span');
            tag.className = 'woltrol-lock-tag';
            tag.textContent = 'PRO';
            el.appendChild(tag);
          }
        } else {
          el.classList.remove('woltrol-free-locked-item');
          const tag = el.querySelector('.woltrol-lock-tag');
          if(tag) tag.remove();
        }
      });
    });
  }

  // Bloquear abrir Divisas si es FREE y llevar a Mi Plan
  const _v9GoTab = window.goTab;
  window.goTab = function(tabId, btn){
    if(tabId === 'divisas' && !esCuentaProWoltrol()){
      alert('Divisas (USD) es una función exclusiva de Woltrol Pro.');
      if(typeof abrirCuenta === 'function') abrirCuenta('plan');
      return;
    }
    return _v9GoTab(tabId, btn);
  };

  // Anuncios obligatorios de inicio + aviso grande en notificaciones + opinión en día 10
  async function _verificarAnunciosYDia10(){
    if(typeof CURRENT_USER === 'undefined' || !CURRENT_USER || typeof supa === 'undefined') return;
    try {
      const { data: anuncios } = await supa
        .from('admin_anuncios')
        .select('*')
        .eq('activo', true)
        .order('creado_en', { ascending: false })
        .limit(10);

      const oblig = (anuncios || []).find(a => a.obligatorio_inicio && !localStorage.getItem('woltrol_an_seen_' + CURRENT_USER.auth_id + '_' + a.id));
      if(oblig){
        window._anuncioOblActualId = oblig.id;
        if(id('an-obl-titulo')) id('an-obl-titulo').textContent = oblig.titulo;
        if(id('an-obl-mensaje')) id('an-obl-mensaje').textContent = oblig.mensaje;
        openModal('m-anuncio-obligatorio');
        return;
      }

      // Aviso de opinión automático al primer inicio del día 10
      const creadoRaw = CURRENT_USER.creado_en || CURRENT_USER.created_at;
      if(creadoRaw && CURRENT_USER.rol === 'user'){
        const diasUso = Math.floor((Date.now() - new Date(creadoRaw).getTime()) / 86400000);
        const opKey = 'woltrol_op_done_' + CURRENT_USER.auth_id;
        const opDay10Key = 'woltrol_op_d10_shown_' + CURRENT_USER.auth_id;
        if(diasUso >= 10 && !localStorage.getItem(opKey) && !localStorage.getItem(opDay10Key)){
          localStorage.setItem(opDay10Key, '1');
          if(typeof abrirModalOpinion === 'function') abrirModalOpinion('dia_10');
        }
      }
    } catch(_){}
  }

  window.aceptarAnuncioObligatorio = function(){
    if(CURRENT_USER && window._anuncioOblActualId){
      localStorage.setItem('woltrol_an_seen_' + CURRENT_USER.auth_id + '_' + window._anuncioOblActualId, '1');
    }
    const el = id('m-anuncio-obligatorio');
    if(el){ el.removeAttribute('data-blocked'); el.classList.remove('open'); }
    if(typeof _syncBodyModalLock === 'function') _syncBodyModalLock();
  };

  window.abrirNotificacionGrande = function(titulo, sub, cuerpo){
    if(id('ng-titulo')) id('ng-titulo').textContent = titulo || 'Aviso';
    if(id('ng-sub')) id('ng-sub').textContent = sub || '';
    if(id('ng-cuerpo')) id('ng-cuerpo').textContent = cuerpo || '';
    openModal('m-notif-grande');
  };

  const _v9OrigRenderAll = window.renderAll;
  window.renderAll = function(){
    _v9OrigRenderAll();
    _aplicarCandadosYTransicionesPro();
  };

  setTimeout(() => {
    _verificarAnunciosYDia10();
    if(typeof Notification !== 'undefined' && Notification.permission === 'default'){
      Notification.requestPermission().catch(()=>{});
    }
  }, 1200);

})();