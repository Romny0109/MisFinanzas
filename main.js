import {
  LIMITES_FREE,
  woltrolEsPro,
  woltrolPuedeAgregar,
  woltrolDebeMostrarPromo,
  woltrolRenderBotonPro
} from './js/woltrol-plan-guards.js';

// Estado inicial sincronizable con Supabase (public.perfiles, public.admin_promociones, public.pagos_historial)
const state = {
  perfil: window.WOLTROL_PERFIL || {
    id: '',
    nombre: 'Usuario Woltrol',
    rol: 'user',
    plan: 'free',
    plan_vitalicio: false,
    plan_vence_el: null
  },
  promoActiva: window.WOLTROL_PROMO || null,
  pagosUsuario: window.WOLTROL_PAGOS || [],
  tdc: [],
  servicios: [],
  ahorros: []
};

function abrirModalPro(mensajePersonalizado = '') {
  const modal = document.getElementById('modal-pro');
  const desc = document.getElementById('modal-pro-desc');
  if (desc) {
    desc.textContent = mensajePersonalizado ||
      'Desbloquea tarjetas TDC ilimitadas, servicios ilimitados y cuentas de ahorro ilimitadas con Woltrol Pro.';
  }
  if (modal) modal.classList.remove('hidden');
}

function cerrarModalPro() {
  const modal = document.getElementById('modal-pro');
  if (modal) modal.classList.add('hidden');
}

function actualizarUIPlan() {
  const esPro = woltrolEsPro(state.perfil);

  // 1. Renderizar botón "Hazte Pro" en PC y Celular (solo si es FREE)
  woltrolRenderBotonPro(document.getElementById('woltrol-pro-pc'), state.perfil, abrirModalPro);
  woltrolRenderBotonPro(document.getElementById('woltrol-pro-movil'), state.perfil, abrirModalPro);

  // 2. Actualizar badge FREE / PRO en sidebar y móvil
  const badgePc = document.getElementById('badge-plan-pc');
  const badgeMovil = document.getElementById('badge-plan-movil');
  [badgePc, badgeMovil].forEach((el) => {
    if (!el) return;
    el.textContent = esPro ? '✦ PRO' : 'FREE';
    el.className = `badge-plan ${esPro ? 'badge-pro' : 'badge-free'}`;
  });

  // 3. Banner de Promoción (oculto automáticamente si ya es PRO o ya canjeó la promo)
  const banner = document.getElementById('promo-banner');
  const promoText = document.getElementById('promo-banner-text');
  if (banner) {
    if (woltrolDebeMostrarPromo(state.promoActiva, state.perfil, state.pagosUsuario)) {
      if (promoText && state.promoActiva?.titulo) {
        promoText.textContent = state.promoActiva.titulo;
      }
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  // 4. Indicadores de límite en tarjetas (FREE vs PRO)
  const pillTdc = document.getElementById('limit-tdc');
  const pillServ = document.getElementById('limit-servicios');
  const pillAhorro = document.getElementById('limit-ahorro');

  if (pillTdc) pillTdc.textContent = esPro ? `${state.tdc.length} / Ilimitado` : `${state.tdc.length} / ${LIMITES_FREE.tdc.max} Free`;
  if (pillServ) pillServ.textContent = esPro ? `${state.servicios.length} / Ilimitado` : `${state.servicios.length} / ${LIMITES_FREE.servicio.max} Free`;
  if (pillAhorro) pillAhorro.textContent = esPro ? `${state.ahorros.length} / Ilimitado` : `${state.ahorros.length} / ${LIMITES_FREE.ahorro.max} Free`;
}

function renderListas() {
  const ulTdc = document.getElementById('list-tdc');
  const ulServ = document.getElementById('list-servicios');
  const ulAhorro = document.getElementById('list-ahorro');

  if (ulTdc) {
    ulTdc.innerHTML = state.tdc.map((item) => `<li class="item-row"><span>${item.nombre}</span><span>$${item.monto}</span></li>`).join('');
  }
  if (ulServ) {
    ulServ.innerHTML = state.servicios.map((item) => `<li class="item-row"><span>${item.nombre}</span><span>$${item.monto}</span></li>`).join('');
  }
  if (ulAhorro) {
    ulAhorro.innerHTML = state.ahorros.map((item) => `<li class="item-row"><span>${item.nombre}</span><span>$${item.monto}</span></li>`).join('');
  }
  actualizarUIPlan();
}

// Exponer API global para conectar directo con tus llamadas de Supabase en Woltrol
window.WoltrolApp = {
  setPerfil(perfil, pagosUsuario = [], promoActiva = null) {
    state.perfil = perfil;
    state.pagosUsuario = pagosUsuario;
    if (promoActiva !== null) state.promoActiva = promoActiva;
    actualizarUIPlan();
  },
  esPro() {
    return woltrolEsPro(state.perfil);
  },
  puedeAgregarTdc() {
    return woltrolPuedeAgregar('tdc', state.tdc.length, state.perfil, abrirModalPro);
  },
  puedeAgregarServicio() {
    return woltrolPuedeAgregar('servicio', state.servicios.length, state.perfil, abrirModalPro);
  },
  puedeAgregarAhorro() {
    return woltrolPuedeAgregar('ahorro', state.ahorros.length, state.perfil, abrirModalPro);
  },
  abrirModalPro
};

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('btn-add-tdc')?.addEventListener('click', () => {
    if (!window.WoltrolApp.puedeAgregarTdc()) return;
    const nombre = prompt('Nombre de la tarjeta TDC:');
    if (!nombre) return;
    state.tdc.push({ nombre, monto: '0.00' });
    renderListas();
  });

  document.getElementById('btn-add-servicio')?.addEventListener('click', () => {
    if (!window.WoltrolApp.puedeAgregarServicio()) return;
    const nombre = prompt('Nombre del servicio:');
    if (!nombre) return;
    state.servicios.push({ nombre, monto: '0.00' });
    renderListas();
  });

  document.getElementById('btn-add-ahorro')?.addEventListener('click', () => {
    if (!window.WoltrolApp.puedeAgregarAhorro()) return;
    const nombre = prompt('Nombre de la tarjeta/cuenta de ahorro:');
    if (!nombre) return;
    state.ahorros.push({ nombre, monto: '0.00' });
    renderListas();
  });

  document.getElementById('btn-promo-ver')?.addEventListener('click', () => abrirModalPro());
  document.getElementById('btn-cerrar-modal')?.addEventListener('click', cerrarModalPro);

  renderListas();
});
