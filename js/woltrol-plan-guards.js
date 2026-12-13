// Reglas de plan FREE vs PRO para Woltrol
// FREE: máximo 2 TDC, 3 servicios, 1 tarjeta/cuenta de ahorro.
// PRO: todo ilimitado.

export const LIMITES_FREE = {
  tdc: { max: 2, label: 'tarjetas TDC' },
  servicio: { max: 3, label: 'servicios' },
  ahorro: { max: 1, label: 'tarjetas de ahorro' }
};

export function woltrolEsPro(perfil) {
  if (!perfil) return false;
  if (perfil.rol === 'superadmin' || perfil.plan_vitalicio) return true;
  if (perfil.plan !== 'pro') return false;
  if (!perfil.plan_vence_el) return true;
  return new Date(perfil.plan_vence_el) > new Date();
}

export function woltrolPuedeAgregar(tipo, cantidadActual, perfil, onAbrirPlanes) {
  if (woltrolEsPro(perfil)) return true;

  const cfg = LIMITES_FREE[tipo];
  if (!cfg) return true;

  if (cantidadActual >= cfg.max) {
    if (typeof onAbrirPlanes === 'function') {
      onAbrirPlanes(`Alcanzaste el límite de ${cfg.max} ${cfg.label} del plan FREE. Pásate a PRO para agregar más sin límites.`);
    } else {
      alert(`Plan FREE: límite de ${cfg.max} ${cfg.label}. Pásate a PRO para agregar más.`);
    }
    return false;
  }
  return true;
}

export function woltrolDebeMostrarPromo(promo, perfil, pagosUsuario = []) {
  if (!promo || !promo.activo) return false;
  if (promo.vigencia_hasta && new Date(promo.vigencia_hasta) < new Date()) return false;

  const yaCanjeada = Array.isArray(pagosUsuario) && pagosUsuario.some(
    (p) => p.estado === 'aprobado' && promo.id != null && String(p.promo_id || '') === String(promo.id)
  );
  if (yaCanjeada) return false;

  const publico = promo.publico || promo.dirigido_a || 'free';
  if (woltrolEsPro(perfil) && publico !== 'todos' && publico !== 'pro') {
    return false;
  }

  return true;
}

export function woltrolRenderBotonPro(contenedor, perfil, onClick) {
  if (!contenedor) return;
  if (woltrolEsPro(perfil)) {
    contenedor.innerHTML = '';
    contenedor.style.display = 'none';
    return;
  }
  contenedor.style.display = 'block';
  contenedor.innerHTML = `
    <button type="button" class="btn-hazte-pro">
      ✦ Hazte Pro
    </button>
  `;
  const btn = contenedor.querySelector('.btn-hazte-pro');
  if (btn && typeof onClick === 'function') {
    btn.addEventListener('click', () => onClick());
  }
}
