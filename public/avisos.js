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
    for (const t of ['avisos', 'solicitudes', 'consolidado', 'carga', 'semana', 'dias']) $(`#tab-${t}`).hidden = t !== name;
    $('#read-all').hidden = name !== 'avisos';
    const url = new URL(location.href);
    url.searchParams.set('tab', name);
    history.replaceState(null, '', url);
    ({ avisos: loadNotifications, solicitudes: loadRequests, consolidado: loadConsolidated, carga: loadCarga, semana: loadSemana, dias: loadDias })[name]();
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

  // ---------- Carga de camioneta ----------
  const CARGA_STATUS = { pendiente: 'Pendiente', preparando: 'Preparando', en_ruta: 'En ruta', entregado: 'Entregado', cancelado: 'Cancelado' };
  let cargaBound = false;
  let cargaDay = null;

  async function loadCarga() {
    if (!cargaBound) bindCarga();
    try {
      // Sin día elegido, el servidor decide "hoy" (hora de Lima)
      const d = await api('GET', `/api/logistics/carga${cargaDay ? `?date=${encodeURIComponent(cargaDay)}` : ''}`);
      cargaDay = d.date;
      $('#carga-date').value = cargaDay;
      setError('');
      $('#subtitle').textContent = `${App.fmtDate(d.date)} · ${d.counts.stops} parada(s)`;
      $('#carga-kpis').innerHTML = `
        <div class="card kpi"><div class="label">Paradas</div><div class="value">${d.counts.stops}</div><div class="detail">pedidos del día</div></div>
        <div class="card kpi"><div class="label">Preparados</div><div class="value">${d.counts.preparados}</div><div class="detail">de ${d.counts.stops}</div></div>
        <div class="card kpi ${d.counts.cargados === d.counts.stops && d.counts.stops ? 'good' : ''}"><div class="label">Cargados</div><div class="value">${d.counts.cargados}</div><div class="detail">de ${d.counts.stops}</div></div>`;
      $('#carga-totals').innerHTML = d.totals.map((t) => `
        <div class="list-item"><div><strong>${esc(t.product)}</strong></div><div class="small">${t.qty} ${esc(t.unit)}</div></div>`).join('')
        || '<p class="empty">No hay pedidos para este día.</p>';
      $('#carga-stops').innerHTML = d.stops.map((s) => `
        <article class="card carga-stop ${s.cargado ? 'done' : ''}">
          <div class="carga-head">
            <strong>${esc(s.customer)}</strong>
            <span class="pill ${s.status === 'entregado' ? 'complete' : s.status === 'en_ruta' ? 'in_progress' : 'pending'}">${esc(CARGA_STATUS[s.status] || s.status)}</span>
          </div>
          <div class="small muted">${s.deliveryWindow ? `${esc(s.deliveryWindow)} · ` : ''}${esc(s.address || 'Sin dirección')}${s.phone ? ` · ${esc(s.phone)}` : ''}</div>
          <ul class="carga-items">${s.items.map((i) => `<li>${i.qty} × ${esc(i.product)}</li>`).join('')}</ul>
          ${s.notes ? `<div class="small"><em>${esc(s.notes)}</em></div>` : ''}
          <div class="carga-checks">
            <label class="check-row"><input type="checkbox" data-prep="${esc(s.id)}" ${s.preparado ? 'checked' : ''} ${s.status === 'entregado' ? 'disabled' : ''}> Preparado</label>
            <label class="check-row"><input type="checkbox" data-carg="${esc(s.id)}" ${s.cargado ? 'checked' : ''} ${!s.preparado || s.status === 'entregado' ? 'disabled' : ''}> Cargado en la camioneta</label>
          </div>
        </article>`).join('') || '<p class="empty">No hay paradas para este día.</p>';
    } catch (err) {
      setError(err.message);
    }
  }

  function bindCarga() {
    cargaBound = true;
    $('#carga-date').addEventListener('change', (e) => {
      cargaDay = e.target.value || null;
      loadCarga();
    });
    $('#carga-hoy').addEventListener('click', () => {
      cargaDay = null;
      loadCarga();
    });
    $('#carga-stops').addEventListener('change', async (e) => {
      const prep = e.target.closest('[data-prep]');
      const carg = e.target.closest('[data-carg]');
      try {
        if (prep) {
          // Preparado: pasa a Preparando; quitarlo vuelve a Pendiente (y también quita lo cargado)
          await api('PATCH', `/api/orders/${encodeURIComponent(prep.dataset.prep)}/status`, { status: prep.checked ? 'preparando' : 'pendiente' });
        } else if (carg) {
          await api('PATCH', `/api/orders/${encodeURIComponent(carg.dataset.carg)}/status`, { status: carg.checked ? 'en_ruta' : 'preparando' });
        }
        toast(carg && carg.checked ? 'Pedido cargado' : 'Estado actualizado');
      } catch (err) {
        toast(err.message);
      }
      loadCarga();
    });
  }

  // ---------- Días de entrega por tienda ----------
  const DIAS_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  let diasBound = false;

  async function loadDias() {
    if (!diasBound) {
      diasBound = true;
      $('#dias-table').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-dias-save]');
        if (!b) return;
        const row = b.closest('[data-dias-store]');
        const supplyDays = [...row.querySelectorAll('[data-dias-day]')].filter((c) => c.checked).map((c) => Number(c.dataset.diasDay));
        try {
          await api('PATCH', `/api/logistics/stores/${encodeURIComponent(b.dataset.diasSave)}/supply-days`, { supplyDays });
          toast('Días de entrega guardados');
          loadDias();
        } catch (err) {
          toast(err.message);
        }
      });
    }
    try {
      const d = await api('GET', '/api/logistics/stores');
      setError('');
      $('#dias-table').innerHTML = `
        <thead><tr><th>Tienda</th>${DIAS_SHORT.map((n) => `<th class="num">${n}</th>`).join('')}<th></th></tr></thead>
        <tbody>${d.stores.map((st) => `
          <tr data-dias-store="${esc(st.id)}">
            <td><strong>${esc(st.name)}</strong></td>
            ${DIAS_SHORT.map((n, i) => `<td class="num"><input type="checkbox" data-dias-day="${i + 1}" ${(st.supplyDays || [1]).includes(i + 1) ? 'checked' : ''} aria-label="${esc(n)} para ${esc(st.name)}"></td>`).join('')}
            <td class="num"><button class="btn ghost small" data-dias-save="${esc(st.id)}">Guardar</button></td>
          </tr>`).join('') || '<tr><td colspan="9" class="empty">No hay tiendas.</td></tr>'}</tbody>`;
    } catch (err) {
      setError(err.message);
    }
  }

  // ---------- Semana de entregas ----------
  let semWeek = null;
  let semBound = false;
  const SEM_STATUS = { pendiente: 'Pendiente', preparando: 'Preparando', en_ruta: 'En ruta', entregado: 'Entregado', cancelado: 'Cancelado' };

  async function loadSemana() {
    if (!semBound) bindSemana();
    try {
      const d = await api('GET', `/api/logistics/semana${semWeek ? `?week=${encodeURIComponent(semWeek)}` : ''}`);
      setError('');
      semWeek = d.weekStart;
      const fmt = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      $('#sem-label').textContent = `${fmt(d.days[0])} – ${fmt(d.days[6])}`;
      $('#subtitle').textContent = `${d.counts.deliveries} entrega(s) programadas · ${d.counts.missing} sin pedido`;
      $('#sem-kpis').innerHTML = `
        <div class="card kpi"><div class="label">Entregas programadas</div><div class="value">${d.counts.deliveries}</div><div class="detail">esta semana</div></div>
        <div class="card kpi ${d.counts.missing ? 'alert' : ''}"><div class="label">Sin pedido</div><div class="value">${d.counts.missing}</div><div class="detail">día de entrega sin pedido</div></div>
        <div class="card kpi"><div class="label">Pendientes de entregar</div><div class="value">${d.counts.pending}</div><div class="detail">pedidos sin marcar entregados</div></div>`;
      $('#sem-acc').innerHTML = d.accumulated.map((r) => `
        <div class="list-item">
          <div><strong>${esc(r.product)}</strong><div class="small muted">${r.byStore.map((b) => `${esc(b.store)}: ${b.qty}`).join(' · ')}</div></div>
          <div class="small">${r.qty} ${esc(r.unit)}</div>
        </div>`).join('') || '<p class="empty">Ningún pedido de tiendas esta semana.</p>';
      $('#sem-stores').innerHTML = d.stores.map((st) => `
        <article class="card carga-stop">
          <div class="carga-head">
            <strong>${esc(st.name)}</strong>
            <span class="small muted">${st.supplyDays.map(esc).join(' y ')}</span>
          </div>
          ${st.deliveries.map((dv) => `
            <div class="sem-day ${dv.missing ? 'missing' : ''}">
              <div class="small"><strong>${esc(dv.weekday)} ${fmt(dv.date)}</strong>
                ${dv.missing ? '<span class="pill pending">Sin pedido</span>' : ''}</div>
              ${dv.orders.map((o) => `
                <div class="sem-order">
                  <ul class="carga-items">${o.items.map((i) => `<li>${i.qty} × ${esc(i.product)}</li>`).join('')}</ul>
                  ${o.notes ? `<div class="small"><em>${esc(o.notes)}</em></div>` : ''}
                  <label class="check-row"><input type="checkbox" data-sem-order="${esc(o.id)}" ${o.status === 'entregado' ? 'checked' : ''}> Entregado · <span class="muted">${esc(SEM_STATUS[o.status] || o.status)}</span></label>
                </div>`).join('')}
            </div>`).join('')}
        </article>`).join('') || '<p class="empty">No hay tiendas configuradas.</p>';
    } catch (err) {
      setError(err.message);
    }
  }

  function bindSemana() {
    semBound = true;
    const move = (dir) => {
      const base = new Date(`${semWeek}T12:00:00Z`);
      base.setUTCDate(base.getUTCDate() + 7 * dir);
      semWeek = base.toISOString().slice(0, 10);
      loadSemana();
    };
    $('#sem-prev').addEventListener('click', () => move(-1));
    $('#sem-next').addEventListener('click', () => move(1));
    $('#sem-stores').addEventListener('change', async (e) => {
      const box = e.target.closest('[data-sem-order]');
      if (!box) return;
      try {
        await api('PATCH', `/api/orders/${encodeURIComponent(box.dataset.semOrder)}/status`, { status: box.checked ? 'entregado' : 'en_ruta' });
        toast(box.checked ? 'Entrega marcada' : 'Entrega desmarcada');
      } catch (err) {
        toast(err.message);
      }
      loadSemana();
    });
  }

  // ---------- Arranque ----------
  async function init() {
    const wanted = new URL(location.href).searchParams.get('tab') || 'avisos';
    const user = await Shell.mount('avisos');
    if (!user) return;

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

    show(['avisos', 'solicitudes', 'consolidado', 'carga', 'semana', 'dias'].includes(wanted) ? wanted : 'avisos');

    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (tab === 'avisos') loadNotifications();
      else if (tab === 'solicitudes') loadRequests();
    }, 60000);
  }

  init();
})();
