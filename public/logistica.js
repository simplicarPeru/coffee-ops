(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast } = App;

  const ORDER_LABEL = { pendiente: 'Pendiente', preparando: 'Preparando', en_ruta: 'En ruta', entregado: 'Entregado', cancelado: 'Cancelado' };
  const ORDER_PILL = { pendiente: 'pending', preparando: 'in_progress', en_ruta: 'in_progress', entregado: 'complete', cancelado: 'late' };
  const SOURCE_LABEL = { b2b: 'B2B', tienda: 'Tienda' };
  const money = (n) => `S/ ${Number(n || 0).toLocaleString('es-PE', { maximumFractionDigits: 2 })}`;
  const fmtDay = (d) => (d && d !== 'Sin fecha' ? new Date(`${d}T12:00:00`).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Sin fecha');
  const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' }) : '');

  let me = null;
  let tab = 'notif';
  let unread = 0;
  let orders = [];
  let notifications = [];
  let canEdit = false;

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  function show(name) {
    tab = name;
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    for (const t of ['notif', 'pedidos', 'consolidado']) $(`#tab-${t}`).hidden = t !== name;
    const url = new URL(location.href);
    url.searchParams.set('tab', name);
    history.replaceState(null, '', url);
    ({ notif: loadNotifications, pedidos: loadOrders, consolidado: loadConsolidated })[name]();
  }

  function updateBadge() {
    const badge = $('#badge');
    badge.hidden = unread === 0;
    badge.textContent = unread > 99 ? '99+' : String(unread);
    $('#subtitle').textContent = unread ? `${unread} aviso(s) sin leer` : 'Todo al día';
  }

  // ---------- Notificaciones ----------
  async function loadNotifications() {
    try {
      const d = await api('GET', '/api/notifications');
      setError('');
      notifications = d.notifications;
      unread = d.unread;
      updateBadge();
      $('#notif-list').innerHTML = notifications.map((n) => `
        <div class="card row-card ${n.read ? 'read' : 'unread'}">
          <header>
            <h3>${esc(n.title)}</h3>
            <span class="small muted">${esc(fmtWhen(n.createdAt))}</span>
          </header>
          <div class="small">${esc(n.body)}</div>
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

  // ---------- Pedidos ----------
  async function loadOrders() {
    const source = $('#source-filter').value;
    const status = $('#status-filter').value;
    const q = new URLSearchParams();
    if (source) q.set('source', source);
    if (status) q.set('status', status);
    try {
      const d = await api('GET', `/api/orders?${q}`);
      setError('');
      orders = d.orders;
      const open = orders.filter((o) => !['entregado', 'cancelado'].includes(o.status)).length;
      $('#subtitle').textContent = `${open} pedido(s) abiertos · ${unread} aviso(s) sin leer`;
      renderOrders();
    } catch (err) {
      setError(err.message);
    }
  }

  function nextStatus(s) {
    return { pendiente: 'preparando', preparando: 'en_ruta', en_ruta: 'entregado' }[s];
  }

  function renderOrders() {
    $('#orders-table').innerHTML = `
      <thead><tr><th>Origen</th><th>Cliente</th><th>Entrega</th><th>Productos</th><th class="num">Total</th><th>Estado</th><th>Prueba de entrega</th></tr></thead>
      <tbody>${orders.map((o) => {
        const next = nextStatus(o.status);
        const statusCell = canEdit
          ? `<select class="select small-select" data-status="${esc(o.id)}" aria-label="Estado">
               ${Object.entries(ORDER_LABEL).map(([v, l]) => `<option value="${v}" ${o.status === v ? 'selected' : ''}>${l}</option>`).join('')}
             </select>
             ${next ? `<div><button class="btn ghost small" data-advance="${esc(o.id)}" data-to="${next}">→ ${ORDER_LABEL[next]}</button></div>` : ''}`
          : `<span class="pill ${ORDER_PILL[o.status]}">${ORDER_LABEL[o.status]}</span>`;
        return `
          <tr>
            <td><span class="chip">${SOURCE_LABEL[o.source]}</span></td>
            <td><strong>${esc(o.customer)}</strong><div class="small muted">${esc(o.contactName)}${o.notes ? ` · ${esc(o.notes)}` : ''}</div></td>
            <td>${fmtDay(o.deliveryDate)} <div class="small muted">${esc(o.deliveryWindow || '')}</div></td>
            <td class="small">${o.items.map((i) => `${i.qty} × ${esc(i.product)}`).join('<br>')}</td>
            <td class="num">${money(o.total)}</td>
            <td>${statusCell}</td>
            <td>${o.proof?.url ? `<a href="${esc(o.proof.url)}" target="_blank" rel="noopener"><img class="thumb-sm" src="${esc(o.proof.url)}" alt="Entrega"></a>` : '<span class="muted small">—</span>'}</td>
          </tr>`;
      }).join('') || '<tr><td colspan="7" class="empty">No hay pedidos con estos filtros.</td></tr>'}</tbody>`;
  }

  async function setStatus(id, status) {
    try {
      await api('PATCH', `/api/orders/${encodeURIComponent(id)}/status`, { status });
      toast(`Pedido: ${ORDER_LABEL[status]}`);
      loadOrders();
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
    if (!App.token()) return (location.href = '/login');
    try {
      me = (await api('GET', '/api/me')).user;
    } catch {
      return;
    }
    if (!['admin', 'administrativo', 'tostaduria'].includes(me.role)) return (location.href = me.role === 'comercial' ? '/comercial' : '/tienda');
    canEdit = ['admin', 'tostaduria'].includes(me.role);
    $('#who').textContent = me.name;
    if (me.role === 'admin' || me.role === 'administrativo') $('#back-panel').hidden = false;

    $('#nav').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) show(b.dataset.tab);
    });
    $('#logout').addEventListener('click', App.signOut);
    $('#read-all').addEventListener('click', () => markRead(notifications.filter((n) => !n.read).map((n) => n.id)));
    $('#notif-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-read]');
      if (b) markRead([b.dataset.read]);
    });
    $('#source-filter').addEventListener('change', loadOrders);
    $('#status-filter').addEventListener('change', loadOrders);
    $('#orders-table').addEventListener('click', (e) => {
      const b = e.target.closest('[data-advance]');
      if (b) setStatus(b.dataset.advance, b.dataset.to);
    });
    $('#orders-table').addEventListener('change', (e) => {
      const s = e.target.closest('[data-status]');
      if (s) setStatus(s.dataset.status, s.value);
    });
    $('#from').addEventListener('change', loadConsolidated);
    $('#to').addEventListener('change', loadConsolidated);

    // Avisos en la barra: se actualizan aunque no estés en esa pestaña
    const refreshBadge = async () => {
      try {
        const d = await api('GET', '/api/notifications');
        unread = d.unread;
        updateBadge();
      } catch { /* sin conexión: se reintenta */ }
    };
    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (tab === 'notif') loadNotifications();
      else if (tab === 'pedidos') loadOrders();
      else refreshBadge();
    }, 60000);

    await refreshBadge();
    const initial = new URL(location.href).searchParams.get('tab');
    show(['notif', 'pedidos', 'consolidado'].includes(initial) ? initial : 'notif');
  }

  init();
})();
