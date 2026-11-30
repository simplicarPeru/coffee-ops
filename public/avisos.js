(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast } = App;

  const ORDER_LABEL = { pendiente: 'Solicitada', preparando: 'En preparación', en_ruta: 'En camino', entregado: 'Suplida', cancelado: 'Cancelada' };
  const FUNNEL = ['pendiente', 'preparando', 'en_ruta', 'entregado'];
  const NEXT = { pendiente: 'preparando', preparando: 'en_ruta', en_ruta: 'entregado' };
  const NEXT_LABEL = { preparando: 'Empezar a preparar', en_ruta: 'Marcar en camino', entregado: 'Marcar suplida' };
  const ORDER_PILL = { pendiente: 'pending', preparando: 'in_progress', en_ruta: 'in_progress', entregado: 'complete', cancelado: 'late' };
  const SOURCE_LABEL = { b2b: 'B2B', tienda: 'Tienda' };

  const money = (n) => `S/ ${Number(n || 0).toFixed(2)}`;
  const fmtDay = (d) => (d && d !== 'Sin fecha' ? new Date(`${d}T12:00:00`).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Sin fecha');
  const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' }) : '');

  let tab = 'avisos';
  let notifications = [];
  let requests = [];
  let stageFilter = null;

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  function show(name) {
    tab = name;
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    for (const t of ['avisos', 'solicitudes', 'consolidado']) $(`#tab-${t}`).hidden = t !== name;
    $('#read-all').hidden = name !== 'avisos';
    const url = new URL(location.href);
    url.searchParams.set('tab', name);
    history.replaceState(null, '', url);
    ({ avisos: loadNotifications, solicitudes: loadRequests, consolidado: loadConsolidated })[name]();
  }

  function updateBadge(unread) {
    const b = $('#badge');
    b.hidden = unread === 0;
    b.textContent = unread > 99 ? '99+' : String(unread);
  }

  // ---------- Avisos ----------
  async function loadNotifications() {
    try {
      const d = await api('GET', '/api/notifications');
      setError('');
      notifications = d.notifications;
      updateBadge(d.unread);
      $('#subtitle').textContent = d.unread ? `${d.unread} aviso(s) sin leer` : 'Todo al día';
      $('#notif-list').innerHTML = notifications.map((n) => `
        <div class="card row-card ${n.read ? 'read' : 'unread'}">
          <header>
            <h3>${esc(n.title)}</h3>
            <span class="small muted">${esc(fmtWhen(n.createdAt))}</span>
          </header>
          <div class="small muted">${esc(n.body)}</div>
          ${n.read ? '' : `<div><button class="btn ghost small" data-read="${esc(n.id)}">Marcar como leído</button></div>`}
        </div>`).join('') || '<p class="empty">Sin avisos por ahora.</p>';
    } catch (err) {
      setError(err.message);
    }
  }

  async function markRead(ids) {
    if (!ids.length) return;
    try {
      await api('POST', '/api/notifications/read', { ids });
      loadNotifications();
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- Solicitudes: embudo ----------
  async function loadRequests() {
    try {
      const source = $('#source-filter').value;
      const d = await api('GET', `/api/orders?source=${encodeURIComponent(source)}`);
      setError('');
      requests = d.orders;
      renderFunnel();
      renderRequests();
      const open = requests.filter((o) => !['entregado', 'cancelado'].includes(o.status)).length;
      $('#subtitle').textContent = `${open} solicitud(es) abiertas`;
    } catch (err) {
      setError(err.message);
    }
  }

  function renderFunnel() {
    const counts = Object.fromEntries(FUNNEL.map((s) => [s, requests.filter((o) => o.status === s).length]));
    const cancelled = requests.filter((o) => o.status === 'cancelado').length;
    $('#funnel').innerHTML = `
      <div class="funnel-steps">
        ${FUNNEL.map((s, i) => `
          <button class="funnel-step ${stageFilter === s ? 'active' : ''}" data-stage="${s}">
            <span class="funnel-count">${counts[s]}</span>
            <span class="funnel-label">${ORDER_LABEL[s]}</span>
            ${i < FUNNEL.length - 1 ? '<span class="funnel-arrow" aria-hidden="true">›</span>' : ''}
          </button>`).join('')}
      </div>
      <div class="small muted" style="margin-top:10px">
        ${stageFilter ? `Mostrando: ${ORDER_LABEL[stageFilter]}. <button class="linkish" data-stage="">ver todas</button>` : 'Selecciona una etapa para filtrar.'}
        ${cancelled ? ` · ${cancelled} cancelada(s)` : ''}
      </div>`;
  }

  function renderRequests() {
    const list = requests.filter((o) => (stageFilter ? o.status === stageFilter : true));
    $('#requests-table').innerHTML = `
      <thead><tr><th>Origen</th><th>Solicita</th><th>Entrega</th><th>Productos</th><th class="num">Total</th><th>Etapa</th><th></th></tr></thead>
      <tbody>${list.map((o) => {
        const next = NEXT[o.status];
        return `
          <tr>
            <td><span class="chip">${SOURCE_LABEL[o.source]}</span></td>
            <td><strong>${esc(o.customer)}</strong><div class="small muted">${esc(o.contactName || '')}${o.notes ? ` · ${esc(o.notes)}` : ''}</div></td>
            <td>${fmtDay(o.deliveryDate)}</td>
            <td class="small">${o.items.map((i) => `${i.qty} × ${esc(i.product)}`).join('<br>')}</td>
            <td class="num">${money(o.total)}</td>
            <td><span class="pill ${ORDER_PILL[o.status]}">${ORDER_LABEL[o.status]}</span></td>
            <td class="num">${next ? `<button class="btn ${next === 'entregado' ? 'approve' : ''} small" data-advance="${esc(o.id)}" data-to="${next}">${NEXT_LABEL[next]}</button>` : ''}</td>
          </tr>`;
      }).join('') || '<tr><td colspan="7" class="empty">No hay solicitudes en esta etapa.</td></tr>'}</tbody>`;
  }

  async function advance(id, status) {
    try {
      await api('PATCH', `/api/orders/${encodeURIComponent(id)}/status`, { status });
      toast(status === 'entregado' ? 'Solicitud suplida y cerrada' : `Ahora: ${ORDER_LABEL[status]}`);
      loadRequests();
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- Consolidado ----------
  async function loadConsolidated() {
    const q = new URLSearchParams();
    if ($('#from').value) q.set('from', $('#from').value);
    if ($('#to').value) q.set('to', $('#to').value);
    try {
      const d = await api('GET', `/api/logistics/consolidated?${q}`);
      setError('');
      $('#subtitle').textContent = `${d.byType.length} tipo(s) de producto en el periodo`;
      if (!$('#from').value) $('#from').value = d.from;
      if (!$('#to').value) $('#to').value = d.to;
      const totalKg = d.byProduct.filter((p) => p.unit === 'kg').reduce((n, p) => n + p.qty, 0);
      const sin = d.byProduct.filter((p) => p.typeName === 'Sin tipo').length;
      const kpis = [
        { label: 'Pedidos en el rango', value: `${d.orderCount}`, detail: `${fmtDay(d.from)} → ${fmtDay(d.to)}` },
        { label: 'Productos distintos', value: `${d.byProduct.length}`, detail: sin ? `${sin} sin tipo en catálogo` : 'Todos con tipo' },
        { label: 'Café en grano a tostar', value: `${totalKg} kg`, detail: 'Suma de productos en kg' },
      ];
      $('#cons-kpis').innerHTML = kpis.map((k) => `
        <div class="card kpi"><div class="label">${esc(k.label)}</div><div class="value">${esc(k.value)}</div><div class="detail">${esc(k.detail)}</div></div>`).join('');
      $('#cons-types').innerHTML = d.byType.map((t) => `
        <div class="list-item"><div><strong>${esc(t.typeName)}</strong></div><div class="small">${t.qty} unidades</div></div>`).join('') || '<p class="empty">Nada que producir en este rango.</p>';
      $('#cons-days').innerHTML = d.byDay.map((day) => `
        <div class="list-item">
          <div><strong>${esc(fmtDay(day.date))}</strong> <span class="muted small">${day.qty} unidades</span></div>
          <div class="small">${day.orders.map((o) => `${esc(o.customer)} <span class="muted">(${SOURCE_LABEL[o.source]})</span>`).join(' · ')}</div>
        </div>`).join('') || '<p class="empty">Sin entregas en este rango.</p>';
      $('#cons-products').innerHTML = `
        <thead><tr><th>Producto</th><th>Tipo</th><th class="num">Cantidad</th><th>Unidad</th><th class="num">Pedidos</th></tr></thead>
        <tbody>${d.byProduct.map((p) => `
          <tr class="${p.typeName === 'Sin tipo' ? 'warn-row' : ''}">
            <td>${esc(p.product)}</td>
            <td>${esc(p.typeName)}</td>
            <td class="num"><strong>${p.qty}</strong></td>
            <td>${esc(p.unit)}</td>
            <td class="num">${p.orders}</td>
          </tr>`).join('') || '<tr><td colspan="5" class="empty">Sin productos en este rango.</td></tr>'}</tbody>`;
    } catch (err) {
      setError(err.message);
    }
  }

  // ---------- Arranque ----------
  async function init() {
    const wanted = new URL(location.href).searchParams.get('tab') || 'avisos';
    const user = await Shell.mount('avisos');
    if (!user || !['admin', 'administrativo', 'tostaduria'].includes(user.role)) {
      if (user && !['admin', 'administrativo', 'tostaduria'].includes(user.role)) location.href = '/comercial';
      return;
    }

    $('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) show(b.dataset.tab);
    });
    $('#read-all').addEventListener('click', () => markRead(notifications.filter((n) => !n.read).map((n) => n.id)));
    $('#notif-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-read]');
      if (b) markRead([b.dataset.read]);
    });
    $('#source-filter').addEventListener('change', loadRequests);
    $('#funnel').addEventListener('click', (e) => {
      const b = e.target.closest('[data-stage]');
      if (!b) return;
      stageFilter = b.dataset.stage || null;
      renderFunnel();
      renderRequests();
    });
    $('#requests-table').addEventListener('click', (e) => {
      const b = e.target.closest('[data-advance]');
      if (b) advance(b.dataset.advance, b.dataset.to);
    });
    $('#from').addEventListener('change', loadConsolidated);
    $('#to').addEventListener('change', loadConsolidated);

    show(['avisos', 'solicitudes', 'consolidado'].includes(wanted) ? wanted : 'avisos');

    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (tab === 'avisos') loadNotifications();
      else if (tab === 'solicitudes') loadRequests();
    }, 60000);
  }

  init();
})();
