// Recorrido guiado por la plataforma. Cada rol ve solo los pasos de sus áreas.
// Se muestra la primera vez que la persona entra; después se puede repetir desde el menú.
window.Tour = (() => {
  const STATE_KEY = 'coffee-ops:tour';
  const doneKey = (userId) => `coffee-ops:tour-done:${userId}`;

  const STEPS = {
    admin: [
      { path: '/operaciones', title: 'Operaciones: el día de un vistazo', text: 'Cada tienda aparece como operativa (apertura aprobada) o cerrada. Haz clic en una para abrir su detalle.', sel: '.store-row' },
      { path: '/tiendas/tienda-01', title: 'Detalle de tienda', text: 'Checklist de apertura, mediodía y cierre con sus fotos, quién está dentro y los pedidos de insumos.', sel: '#moments' },
      { path: '/operaciones?view=reportes', title: 'Reportes de apertura', text: 'Hora de apertura, puntualidad y aprobación por tienda y día. Se exporta a CSV.', sel: '#per-store' },
      { path: '/avisos?tab=solicitudes', title: 'Avisos de almacén', text: 'Las tiendas piden insumos aquí. Avanza cada solicitud en el embudo hasta marcarla como suplida.', sel: '#funnel' },
      { path: '/comercial?tab=crm', title: 'CRM en tablero', text: 'Arrastra cada oportunidad a su etapa. Los seguimientos vencidos salen en rojo.', sel: '#kanban' },
      { path: '/comercial?tab=pedidos', title: 'Pedidos B2B', text: 'Pedidos de clientes con productos, fecha de entrega y foto de entrega.', sel: '#orders-table' },
      { path: '/configuracion?tab=usuarios', title: 'Configuración', text: 'Usuarios, tiendas, etapas y campos del CRM, catálogo y valores por defecto. Solo el administrador ve esta sección.', sel: '#tab-usuarios' },
      { path: '/configuracion?tab=plataforma', title: 'Datos de demostración', text: 'Aquí cargas o borras los datos de ejemplo.', sel: '#demo-card' },
    ],
    administrativo: [
      { path: '/operaciones', title: 'Tiendas de hoy', text: 'Operativas o cerradas. Haz clic en una tienda para revisar su apertura.', sel: '.store-row' },
      { path: '/tiendas/tienda-01', title: 'Aprobar la apertura', text: 'Cuando el checklist de apertura está completo, aquí apruebas o rechazas la apertura.', sel: '#status-card' },
      { path: '/operaciones?view=reportes', title: 'Reportes', text: 'Puntualidad y aprobaciones por tienda, con exportación a CSV.', sel: '#per-store' },
      { path: '/avisos?tab=solicitudes', title: 'Solicitudes de insumos', text: 'El embudo muestra qué está pendiente, qué sale y qué ya se suplió.', sel: '#funnel' },
      { path: '/comercial?tab=resumen', title: 'Resumen comercial', text: 'Pipeline, cierres del mes y seguimientos pendientes.', sel: '#kpis .kpi' },
    ],
    comercial: [
      { path: '/comercial?tab=resumen', title: 'Tu resumen', text: 'Pipeline abierto, cierres esperados del mes y seguimientos vencidos.', sel: '#kpis .kpi' },
      { path: '/comercial?tab=crm', title: 'CRM en tablero', text: 'Cada columna es una etapa. Arrastra las oportunidades para avanzarlas.', sel: '#kanban' },
      { path: '/comercial?tab=pedidos', title: 'Pedidos B2B', text: 'Crea pedidos con el botón Nuevo pedido. Logística los ve al instante.', sel: '#orders-table' },
    ],
    tostaduria: [
      { path: '/avisos?tab=avisos', title: 'Avisos', text: 'Pedidos nuevos y cambios de estado llegan aquí. Marca como leídos los que ya atendiste.', sel: '#notif-list' },
      { path: '/avisos?tab=solicitudes', title: 'Solicitudes de insumos', text: 'Avanza cada solicitud por el embudo hasta marcarla como suplida.', sel: '#funnel' },
      { path: '/avisos?tab=consolidado', title: 'Qué producir y despachar', text: 'Totales por producto, tipo y día de entrega para planificar la tostaduría.', sel: '#cons-products' },
    ],
  };

  const loadState = () => { try { return JSON.parse(localStorage.getItem(STATE_KEY) || 'null'); } catch { return null; } };
  const saveState = (st) => { try { localStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch { /* sin almacenamiento */ } };
  const clearState = () => { try { localStorage.removeItem(STATE_KEY); } catch { /* sin almacenamiento */ } };
  const isDone = (userId) => { try { return localStorage.getItem(doneKey(userId)) === '1'; } catch { return false; } };
  const markDone = (userId) => { try { localStorage.setItem(doneKey(userId), '1'); } catch { /* sin almacenamiento */ } };

  function stepsFor(role) { return STEPS[role] || []; }

  // ¿La página actual corresponde al paso (ruta y parámetros)?
  function matches(path) {
    const target = new URL(path, location.origin);
    if (target.pathname !== location.pathname) return false;
    for (const [k, v] of target.searchParams) {
      if (new URL(location.href).searchParams.get(k) !== v) return false;
    }
    return true;
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function removeUi() {
    if (window._tourTimer) clearInterval(window._tourTimer);
    window._tourTimer = null;
    document.getElementById('tour-spot')?.remove();
    document.getElementById('tour-card')?.remove();
    document.getElementById('tour-backdrop')?.remove();
  }

  function finish(userId) {
    clearState();
    if (userId) markDone(userId);
    removeUi();
    if (window.App) App.toast('Recorrido terminado. Puedes repetirlo desde "Ver recorrido".');
  }

  function goTo(st) {
    const steps = stepsFor(st.role);
    const step = steps[st.index];
    if (!step) return finish(st.userId);
    if (matches(step.path)) return render(st);
    location.href = step.path;
  }

  function render(st) {
    const steps = stepsFor(st.role);
    const step = steps[st.index];
    if (!step) return;
    removeUi();

    const backdrop = el('<div id="tour-backdrop" class="tour-backdrop"></div>');
    const spot = el('<div id="tour-spot" class="tour-spot" hidden></div>');
    const card = el(`
      <div id="tour-card" class="tour-card" role="dialog" aria-live="polite">
        <div class="tour-count">Paso ${st.index + 1} de ${steps.length}</div>
        <h3>${step.title}</h3>
        <p>${step.text}</p>
        <div class="tour-actions">
          <button class="tour-link" data-act="skip">Salir del recorrido</button>
          <span class="grow"></span>
          <button class="btn ghost small" data-act="prev" ${st.index === 0 ? 'disabled' : ''}>Anterior</button>
          <button class="btn small" data-act="next">${st.index === steps.length - 1 ? 'Terminar' : 'Siguiente'}</button>
        </div>
      </div>`);
    document.body.append(backdrop, spot, card);

    card.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'skip') return finish(st.userId);
      if (act === 'prev' && st.index > 0) { st.index -= 1; saveState(st); return goTo(st); }
      if (act === 'next') {
        if (st.index >= steps.length - 1) return finish(st.userId);
        st.index += 1;
        saveState(st);
        return goTo(st);
      }
    });

    // Resalta el elemento del paso cuando ya está cargado (la página puede tardar en mostrarlo)
    const started = Date.now();
    let centered = false;
    const place = () => {
      const target = step.sel ? document.querySelector(step.sel) : null;
      if (target && target.offsetParent !== null) {
        if (!centered) {
          target.scrollIntoView({ block: 'center', behavior: 'auto' });
          centered = true;
        }
        const rr = target.getBoundingClientRect();
        Object.assign(spot.style, { top: `${rr.top - 8}px`, left: `${rr.left - 8}px`, width: `${rr.width + 16}px`, height: `${rr.height + 16}px` });
        spot.hidden = false;
        backdrop.style.opacity = '0';
        return;
      }
      if (Date.now() - started > 4000) spot.hidden = true;
      if (spot.hidden) backdrop.style.opacity = '1';
    };
    place();
    // Sigue al elemento mientras carga la página o cambia de tamaño
    window._tourTimer = setInterval(place, 300);
  }

  // Muestra un recordatorio cuando el usuario se movió a otra página durante el recorrido
  function renderReminder(st) {
    const steps = stepsFor(st.role);
    removeUi();
    const bar = el(`
      <div id="tour-card" class="tour-card tour-mini" role="status">
        <div class="tour-count">Recorrido · paso ${st.index + 1} de ${steps.length}</div>
        <div class="tour-actions">
          <button class="btn small" data-act="go">Ir al paso</button>
          <button class="tour-link" data-act="skip">Salir</button>
        </div>
      </div>`);
    document.body.append(bar);
    bar.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'go') goTo(st);
      if (act === 'skip') finish(st.userId);
    });
  }

  function start(user) {
    const steps = stepsFor(user.role);
    if (!steps.length) return;
    const st = { userId: user.id, role: user.role, index: 0 };
    saveState(st);
    goTo(st);
  }

  // Al cargar cualquier pantalla de la plataforma: continúa el recorrido activo o inicia el primero
  function autostart(user) {
    const st = loadState();
    if (st && st.userId === user.id) {
      if (matches(stepsFor(st.role)[st.index]?.path || '/')) return render(st);
      return renderReminder(st);
    }
    if (!isDone(user.id) && stepsFor(user.role).length) start(user);
  }

  return { start, autostart, STEPS };
})();
