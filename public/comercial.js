(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast, modal } = App;

  let STAGE_LABEL = {};
  let STAGE_LIST = [];
  let CLOSED_IDS = [];
  let CUSTOM_FIELDS = [];

  // Etapas y campos vienen de la configuración de la plataforma
  async function loadCrmConfig() {
    const cfg = await api('GET', '/api/config/crm');
    STAGE_LABEL = Object.fromEntries(cfg.stages.map((st) => [st.id, st.label]));
    CLOSED_IDS = cfg.stages.filter((st) => st.kind !== 'open').map((st) => st.id);
    CUSTOM_FIELDS = cfg.fields;
    STAGE_LIST = cfg.stages;
  }

  const customHeaders = () => CUSTOM_FIELDS.map((f) => `<th>${esc(f.label)}</th>`).join('');
  const customCells = (o) => CUSTOM_FIELDS.map((f) => `<td>${esc(o.extra?.[f.key] ?? '—')}</td>`).join('');
  const STATUS_LABEL = { pendiente: 'Pendiente', preparando: 'Preparando', en_ruta: 'En ruta', entregado: 'Entregado', cancelado: 'Cancelado' };
  const NEXT_STATUS = { pendiente: 'preparando', preparando: 'en_ruta', en_ruta: 'entregado' };
  const money = (n) => `S/ ${Number(n || 0).toLocaleString('es-PE', { maximumFractionDigits: 2 })}`;
  const fmtDay = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' }) : '—');

  let me = null;
  let tab = 'resumen';
  let sub = 'opps';
  let today = App.todayISO();
  let contacts = [];
  let opps = [];
  let orders = [];

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  function show(name) {
    tab = name;
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    for (const t of ['resumen', 'crm', 'pedidos', 'capacidad']) $(`#tab-${t}`).hidden = t !== name;
    $('#stage-filter').hidden = !(name === 'crm' && sub === 'opps');
    $('#contact-search').hidden = !(name === 'crm' && sub === 'contacts');
    $('#new-crm').hidden = name !== 'crm';
    $('#new-order').hidden = name !== 'pedidos';
    const url = new URL(location.href);
    url.searchParams.set('tab', name);
    history.replaceState(null, '', url);
    ({ resumen: loadSummary, crm: loadCrm, pedidos: loadOrders, capacidad: loadCapacity })[name]();
  }

  // ---------- Resumen ----------
  async function loadSummary() {
    try {
      const d = await api('GET', '/api/comercial/summary');
      setError('');
      today = d.today;
      $('#subtitle').textContent = `${App.fmtDate(d.today)} · resumen comercial`;
      const p = d.pipeline;
      const kpis = [
        { label: 'Pipeline abierto', value: money(p.openValue), detail: `${p.openCount} oportunidades · ponderado ${money(p.weightedValue)}` },
        { label: 'Cierre esperado este mes', value: money(p.closeThisMonth.value), detail: `${p.closeThisMonth.count} oportunidades · ponderado ${money(p.closeThisMonth.weighted)}`, cls: '' },
        { label: 'Ganado este mes', value: money(p.wonThisMonth.value), detail: `${p.wonThisMonth.count} cerradas`, cls: 'good' },
        { label: 'Seguimientos vencidos', value: `${d.crm.overdue.length}`, detail: d.crm.dueToday.length ? `${d.crm.dueToday.length} para hoy` : 'Nada para hoy', cls: d.crm.overdue.length ? 'alert' : '' },
        { label: 'Pedidos abiertos', value: `${d.orders.openCount}`, detail: `${d.orders.today.length} entregas hoy`, cls: '' },
        { label: 'Entregados este mes', value: money(d.orders.deliveredThisMonth.value), detail: `${d.orders.deliveredThisMonth.count} pedidos`, cls: 'good' },
      ];
      $('#kpis').innerHTML = kpis.map((k) => `
        <div class="card kpi ${k.cls || ''}">
          <div class="label">${esc(k.label)}</div>
          <div class="value">${esc(k.value)}</div>
          <div class="detail">${esc(k.detail)}</div>
        </div>`).join('');

      const open = d.byStage.filter((st) => st.kind !== 'lost');
      const maxCount = Math.max(1, ...open.map((st) => st.count));
      $('#pipeline-note').textContent = `${d.crm.contacts} contactos · ${d.crm.newContactsThisMonth} nuevos este mes`;
      $('#stages').innerHTML = `<div class="fv">${open.map((st) => {
        const w = Math.max(34, Math.round((st.count / maxCount) * 100));
        return `<div class="fv-row">
          <div class="fv-track"><div class="fv-bar" style="width:${w}%;background:${esc(st.color || '#1b1b1d')}"><span>${esc(st.label || STAGE_LABEL[st.stage])}</span><b>${st.count}</b></div></div>
          <div class="fv-val">${money(st.value)}</div>
        </div>`;
      }).join('')}</div>`;

      const oppItem = (o) => `
        <div class="list-item">
          <div><strong>${esc(o.title)}</strong> <span class="muted small">${esc(o.contact)}</span></div>
          <div class="small">${esc(o.nextAction || 'Sin próxima acción')} · <span class="${o.nextActionDate < today ? 'overdue' : ''}">${fmtDay(o.nextActionDate)}</span></div>
        </div>`;
      $('#followups').innerHTML = [...d.crm.overdue, ...d.crm.dueToday].map(oppItem).join('') || '<p class="empty">Sin seguimientos pendientes.</p>';

      const orderItem = (o) => `
        <div class="list-item">
          <div><strong>${esc(o.customer)}</strong> <span class="muted small">${esc(o.deliveryWindow || '')}</span></div>
          <div class="small">${money(o.total)} · ${esc(STATUS_LABEL[o.status])} ${o.assignedTo ? `· ${esc(o.assignedTo)}` : ''}</div>
        </div>`;
      $('#today-orders').innerHTML = d.orders.today.map(orderItem).join('') || '<p class="empty">No hay entregas hoy.</p>';
      $('#late-orders').innerHTML = d.orders.late.map((o) => `${orderItem(o)}`).join('') || '<p class="empty">Ningún pedido atrasado.</p>';
    } catch (err) {
      setError(err.message);
    }
  }

  // ---------- CRM ----------
  async function loadCrm() {
    await loadCrmConfig();
    try {
      const [c, o] = await Promise.all([api('GET', '/api/comercial/contacts'), api('GET', '/api/comercial/opportunities')]);
      contacts = c.contacts;
      opps = o.opportunities;
      setError('');
      $('#subtitle').textContent = `${opps.length} oportunidades · ${contacts.length} contactos`;
      if (!$('#stage-filter').options.length) {
        $('#stage-filter').innerHTML = `<option value="">Todas las etapas</option>${Object.entries(STAGE_LABEL).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}`;
      }
      renderCrm();
    } catch (err) {
      setError(err.message);
    }
  }

  function renderCrm() {
    const isOpps = sub === 'opps';
    $('#kanban').hidden = !isOpps;
    $('#k-strip').hidden = !isOpps;
    $('#k-nav').hidden = !isOpps;
    $('#crm-card').hidden = isOpps;
    $('#kanban-search').hidden = !isOpps;
    if (isOpps) return renderKanban();
    if (sub === 'opps') {
      const filter = $('#stage-filter').value;
      const list = opps.filter((o) => !filter || o.stage === filter);
      const contactName = (id) => contacts.find((c) => c.id === id)?.name || '—';
      $('#crm-table').innerHTML = `
        <thead><tr><th>Oportunidad</th><th>Contacto</th><th>Evento</th><th>Etapa</th><th class="num">Valor</th><th class="num">Prob.</th><th>Próxima acción</th>${customHeaders()}<th></th></tr></thead>
        <tbody>${list.map((o) => {
          const overdue = o.nextActionDate && o.nextActionDate < today && !CLOSED_IDS.includes(o.stage);
          return `
          <tr>
            <td><strong>${esc(o.title)}</strong></td>
            <td>${esc(contactName(o.contactId))}</td>
            <td>${esc(o.eventName || '—')} ${o.eventDate ? `<span class="muted small">${fmtDay(o.eventDate)}</span>` : ''}</td>
            <td>
              <select class="select small-select" data-stage="${esc(o.id)}" aria-label="Etapa">
                ${Object.entries(STAGE_LABEL).map(([v, l]) => `<option value="${v}" ${o.stage === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </td>
            <td class="num">${money(o.estimatedValue)}</td>
            <td class="num">${o.probability}%</td>
            <td class="${overdue ? 'overdue' : ''}">${esc(o.nextAction || '—')} <span class="small">${fmtDay(o.nextActionDate)}</span></td>
            ${customCells(o)}
            <td class="num"><button class="btn ghost small" data-edit-opp="${esc(o.id)}">Editar</button></td>
          </tr>`;
        }).join('')}</tbody>`;
    } else {
      const q = ($('#contact-search').value || '').toLowerCase();
      const list = contacts.filter((c) => !q || [c.name, c.company, c.phone, c.email, c.tags.join(' ')].join(' ').toLowerCase().includes(q));
      $('#crm-table').innerHTML = `
        <thead><tr><th>Nombre</th><th>Empresa / cargo</th><th>Teléfono</th><th>Correo</th><th>Origen</th><th>Etiquetas</th><th></th></tr></thead>
        <tbody>${list.map((c) => `
          <tr>
            <td><strong>${esc(c.name)}</strong></td>
            <td>${esc(c.company)} ${c.roleTitle ? `<span class="muted small">· ${esc(c.roleTitle)}</span>` : ''}</td>
            <td>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '—'}</td>
            <td>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '—'}</td>
            <td>${esc(c.source || '—')}</td>
            <td class="small">${c.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join(' ')}</td>
            <td class="num"><button class="btn ghost small" data-edit-contact="${esc(c.id)}">Editar</button></td>
          </tr>`).join('')}</tbody>`;
    }
  }

  const kContact = (id) => contacts.find((c) => c.id === id)?.name || '';

  // Barra para desplazar el tablero a izquierda y derecha
  const kBoard = () => document.querySelector('#kanban .k-board');
  function syncKNav() {
    const b = kBoard();
    const range = $('#k-range');
    if (!b) return;
    const max = b.scrollWidth - b.clientWidth;
    range.disabled = max <= 0;
    range.value = max > 0 ? Math.round((b.scrollLeft / max) * 100) : 0;
  }
  function scrollKanban(dir) {
    const b = kBoard();
    if (b) b.scrollBy({ left: dir * Math.max(240, b.clientWidth * 0.8), behavior: 'smooth' });
  }

  function renderKanban() {
    const today = App.todayISO();
    const q = ($('#kanban-search').value || '').toLowerCase();
    const closed = CLOSED_IDS;
    const open = opps.filter((o) => !closed.includes(o.stage));
    const weighted = open.reduce((n, o) => n + (o.estimatedValue * o.probability) / 100, 0);
    const overdue = open.filter((o) => o.nextActionDate && o.nextActionDate < today).length;
    const won = opps.filter((o) => STAGE_LIST.find((st) => st.id === o.stage)?.kind === 'won');

    $('#k-strip').innerHTML = `
      <div class="k-kpi"><div class="k-kpi-label">Pipeline abierto</div><div class="k-kpi-value">${money(open.reduce((n, o) => n + o.estimatedValue, 0))}</div><div class="k-kpi-sub">${open.length} oportunidades</div></div>
      <div class="k-kpi"><div class="k-kpi-label">Ponderado</div><div class="k-kpi-value">${money(weighted)}</div><div class="k-kpi-sub">según probabilidad</div></div>
      <div class="k-kpi"><div class="k-kpi-label">Seguimientos vencidos</div><div class="k-kpi-value">${overdue}</div><div class="k-kpi-sub">pendientes de hacer</div></div>
      <div class="k-kpi"><div class="k-kpi-label">Ganadas</div><div class="k-kpi-value">${won.length}</div><div class="k-kpi-sub">${money(won.reduce((n, o) => n + o.estimatedValue, 0))}</div></div>`;

    const card = (o) => {
      const isOverdue = o.nextActionDate && o.nextActionDate < today && !closed.includes(o.stage);
      const extras = CUSTOM_FIELDS.filter((f) => o.extra?.[f.key] !== undefined && o.extra?.[f.key] !== null && o.extra?.[f.key] !== '')
        .map((f) => `<span class="chip">${esc(f.label)}: ${esc(o.extra[f.key])}</span>`).join('');
      return `
        <article class="k-card" draggable="true" data-opp="${esc(o.id)}">
          <div class="k-top">
            <strong>${esc(o.title)}</strong>
            <button class="k-menu" data-edit-opp="${esc(o.id)}" aria-label="Editar">⋯</button>
          </div>
          <div class="k-desc">${esc(o.eventName || 'Sin evento')}${o.eventDate ? ` · ${fmtDay(o.eventDate)}` : ''}</div>
          <div class="k-contact">${esc(kContact(o.contactId) || 'Sin contacto')}</div>
          ${extras ? `<div class="k-extras">${extras}</div>` : ''}
          <div class="k-foot">
            <span class="k-date ${isOverdue ? 'overdue' : ''}">${o.nextActionDate ? fmtDay(o.nextActionDate) : 'Sin fecha'}</span>
            <span class="k-value">${money(o.estimatedValue)}</span>
            <span class="k-prob">${o.probability}%</span>
          </div>
        </article>`;
    };

    const cols = STAGE_LIST.map((st) => {
      const all = opps.filter((o) => o.stage === st.id);
      const list = all.filter((o) => !q || [o.title, o.eventName, kContact(o.contactId)].join(' ').toLowerCase().includes(q));
      const total = all.reduce((n, o) => n + o.estimatedValue, 0);
      return `
        <div class="k-col">
          <div class="k-head">
            <span class="k-dot" style="background:${esc(st.color)}"></span>
            <strong>${esc(st.label)}</strong>
            <span class="k-count">${list.length}</span>
            <span class="k-sum">${money(total)}</span>
          </div>
          <div class="k-list" data-drop="${esc(st.id)}">${list.map(card).join('')}</div>
        </div>`;
    }).join('');
    $('#kanban').innerHTML = `<div class="k-board">${cols}<div class="k-col k-add"><button class="k-add-btn" id="add-stage">+ Nueva columna</button></div></div>`;
    syncKNav();
  }

  function bindKanban() {
    const board = $('#kanban');
    board.addEventListener('dragstart', (e) => {
      const c = e.target.closest('[data-opp]');
      if (!c) return;
      e.dataTransfer.setData('text/plain', c.dataset.opp);
      e.dataTransfer.effectAllowed = 'move';
      c.classList.add('dragging');
    });
    board.addEventListener('dragend', (e) => {
      e.target.closest?.('[data-opp]')?.classList.remove('dragging');
    });
    board.addEventListener('dragover', (e) => {
      const l = e.target.closest('[data-drop]');
      if (!l) return;
      e.preventDefault();
      l.classList.add('over');
    });
    board.addEventListener('dragleave', (e) => {
      e.target.closest?.('[data-drop]')?.classList.remove('over');
    });
    board.addEventListener('drop', async (e) => {
      const l = e.target.closest('[data-drop]');
      if (!l) return;
      e.preventDefault();
      l.classList.remove('over');
      const id = e.dataTransfer.getData('text/plain');
      const o = opps.find((x) => x.id === id);
      if (!o || o.stage === l.dataset.drop) return;
      try {
        await api('PATCH', `/api/comercial/opportunities/${encodeURIComponent(id)}`, { stage: l.dataset.drop });
        toast(`Movida a ${STAGE_LABEL[l.dataset.drop]}`);
        loadCrm();
      } catch (err) {
        toast(err.message);
      }
    });
    board.addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit-opp]');
      if (b) oppModal(opps.find((x) => x.id === b.dataset.editOpp));
    });
    $('#kanban-search').addEventListener('input', renderKanban);
    $('#kanban').addEventListener('click', (e) => {
      if (e.target.closest('#add-stage')) stageModal();
    });
  }

  function stageModal() {
    modal('Nueva columna', `
      <label class="field"><span>Nombre de la columna</span><input class="input" name="label" required maxlength="40" placeholder="Ej.: Esperando pago"></label>
      <label class="field"><span>Tipo</span><select class="select" name="kind">
        <option value="open">Abierta (cuenta en el pipeline)</option>
        <option value="won">Ganada</option>
        <option value="lost">Perdida</option>
      </select></label>
      <label class="field"><span>Color</span><input class="input" type="color" name="color" value="#635bff"></label>`,
      async (fd) => {
        await api('POST', '/api/config/crm/stages', { label: fd.get('label'), kind: fd.get('kind'), color: fd.get('color') });
        toast('Columna creada');
        loadCrm();
      }, 'Crear columna');
  }

  function contactOptions(selected) {
    return `<option value="">— sin contacto —</option>${contacts.map((c) => `<option value="${esc(c.id)}" ${selected === c.id ? 'selected' : ''}>${esc(c.name)}${c.company ? ` · ${esc(c.company)}` : ''}</option>`).join('')}`;
  }

  function stageOptions(selected) {
    return Object.entries(STAGE_LABEL).map(([v, l]) => `<option value="${v}" ${selected === v ? 'selected' : ''}>${l}</option>`).join('');
  }

  function contactModal(c) {
    const body = `
      <label class="field"><span>Nombre</span><input class="input" name="name" required maxlength="80" value="${esc(c?.name || '')}"></label>
      <label class="field"><span>Empresa</span><input class="input" name="company" maxlength="120" value="${esc(c?.company || '')}"></label>
      <label class="field"><span>Cargo</span><input class="input" name="roleTitle" maxlength="80" value="${esc(c?.roleTitle || '')}"></label>
      <div class="grid-2 tight">
        <label class="field"><span>Teléfono</span><input class="input" name="phone" inputmode="tel" maxlength="30" value="${esc(c?.phone || '')}"></label>
        <label class="field"><span>Correo</span><input class="input" name="email" type="email" maxlength="120" value="${esc(c?.email || '')}"></label>
      </div>
      <label class="field"><span>Origen</span><input class="input" name="source" placeholder="Evento, referido, web…" maxlength="40" value="${esc(c?.source || '')}"></label>
      <label class="field"><span>Etiquetas (separadas por coma)</span><input class="input" name="tags" maxlength="200" value="${esc((c?.tags || []).join(', '))}"></label>
      <label class="field"><span>Notas</span><textarea class="input" name="notes" rows="3" maxlength="2000">${esc(c?.notes || '')}</textarea></label>`;
    modal(c ? `Editar ${c.name}` : 'Nuevo contacto', body, async (fd) => {
      const payload = Object.fromEntries(fd.entries());
      if (c) await api('PATCH', `/api/comercial/contacts/${encodeURIComponent(c.id)}`, payload);
      else await api('POST', '/api/comercial/contacts', payload);
      toast(c ? 'Contacto actualizado' : 'Contacto creado');
      loadCrm();
    }, c ? 'Guardar' : 'Crear contacto');
  }

  function customInput(f, value) {
    const v = value ?? '';
    const name = `x_${f.key}`;
    if (f.type === 'select') {
      return `<label class="field"><span>${esc(f.label)}</span><select class="select" name="${name}"><option value="">—</option>${f.options.map((op) => `<option value="${esc(op)}" ${v === op ? 'selected' : ''}>${esc(op)}</option>`).join('')}</select></label>`;
    }
    const type = f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text';
    return `<label class="field"><span>${esc(f.label)}</span><input class="input" type="${type}" name="${name}" value="${esc(v)}"></label>`;
  }

  function oppModal(o) {
    const body = `
      <label class="field"><span>Título</span><input class="input" name="title" required maxlength="120" value="${esc(o?.title || '')}" placeholder="Ej.: Café para la feria de Barranco"></label>
      <label class="field"><span>Contacto</span><select class="select" name="contactId">${contactOptions(o?.contactId)}</select></label>
      <label class="field"><span>Evento</span><input class="input" name="eventName" maxlength="120" value="${esc(o?.eventName || '')}"></label>
      <div class="grid-2 tight">
        <label class="field"><span>Fecha del evento</span><input class="input" type="date" name="eventDate" value="${esc(o?.eventDate || '')}"></label>
        <label class="field"><span>Etapa</span><select class="select" name="stage">${stageOptions(o?.stage || 'lead')}</select></label>
      </div>
      <div class="grid-2 tight">
        <label class="field"><span>Valor estimado (S/)</span><input class="input" type="number" min="0" step="0.01" name="estimatedValue" value="${esc(o?.estimatedValue ?? 0)}"></label>
        <label class="field"><span>Probabilidad (%)</span><input class="input" type="number" min="0" max="100" step="1" name="probability" value="${esc(o?.probability ?? 20)}"></label>
      </div>
      <label class="field"><span>Cierre esperado</span><input class="input" type="date" name="expectedClose" value="${esc(o?.expectedClose || '')}"></label>
      <div class="grid-2 tight">
        <label class="field"><span>Próxima acción</span><input class="input" name="nextAction" maxlength="200" value="${esc(o?.nextAction || '')}"></label>
        <label class="field"><span>Fecha de la acción</span><input class="input" type="date" name="nextActionDate" value="${esc(o?.nextActionDate || '')}"></label>
      </div>
      <label class="field"><span>Notas</span><textarea class="input" name="notes" rows="2" maxlength="2000">${esc(o?.notes || '')}</textarea></label>
      ${CUSTOM_FIELDS.map((f) => customInput(f, o?.extra?.[f.key])).join('')}`;
    modal(o ? 'Editar oportunidad' : 'Nueva oportunidad', body, async (fd) => {
      const payload = Object.fromEntries(fd.entries());
      payload.extra = Object.fromEntries(CUSTOM_FIELDS.map((f) => [f.key, fd.get('x_' + f.key) ?? '']));
      if (!payload.contactId) payload.contactId = null;
      if (o) await api('PATCH', `/api/comercial/opportunities/${encodeURIComponent(o.id)}`, payload);
      else await api('POST', '/api/comercial/opportunities', payload);
      toast(o ? 'Oportunidad actualizada' : 'Oportunidad creada');
      loadCrm();
    }, o ? 'Guardar' : 'Crear oportunidad');
  }

  // ---------- Pedidos B2B ----------
  const itemsText = (items) => (items || []).map((i) => `${i.qty} x ${i.product} @ ${i.unitPrice}`).join('\n');

  async function loadOrders() {
    try {
      const d = await api('GET', '/api/comercial/orders');
      orders = d.orders;
      setError('');
      $('#subtitle').textContent = `${orders.filter((o) => !['entregado', 'cancelado'].includes(o.status)).length} pedidos abiertos`;
      renderOrders();
    } catch (err) {
      setError(err.message);
    }
  }

  function renderOrders() {
    $('#orders-table').innerHTML = `
      <thead><tr><th>Cliente</th><th>Entrega</th><th>Productos</th><th class="num">Total</th><th>Estado</th><th>Asignado</th><th>Prueba de entrega</th><th></th></tr></thead>
      <tbody>${orders.map((o) => {
        const late = o.deliveryDate && o.deliveryDate < today && !['entregado', 'cancelado'].includes(o.status);
        const next = NEXT_STATUS[o.status];
        const proof = o.proof?.url
          ? `<a href="${esc(o.proof.url)}" target="_blank" rel="noopener"><img class="thumb-sm" src="${esc(o.proof.url)}" alt="Entrega"></a>`
          : `<label class="camera-btn small-cam">📷 Foto<input type="file" accept="image/*" capture="environment" data-proof="${esc(o.id)}"></label>`;
        return `
        <tr>
          <td><strong>${esc(o.customer)}</strong><div class="small muted">${esc(o.contactName)} ${o.phone ? `· ${esc(o.phone)}` : ''}</div></td>
          <td class="${late ? 'overdue' : ''}">${fmtDay(o.deliveryDate)} <div class="small muted">${esc(o.deliveryWindow || '')}</div></td>
          <td class="small">${o.items.map((i) => `${i.qty} × ${esc(i.product)}`).join('<br>')}</td>
          <td class="num">${money(o.total)}</td>
          <td>
            <select class="select small-select" data-status="${esc(o.id)}" aria-label="Estado">
              ${Object.entries(STATUS_LABEL).map(([v, l]) => `<option value="${v}" ${o.status === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
            ${next ? `<div><button class="btn ghost small" data-advance="${esc(o.id)}" data-to="${next}">→ ${STATUS_LABEL[next]}</button></div>` : ''}
          </td>
          <td>${esc(o.assignedTo || '—')}</td>
          <td>${proof}${o.status === 'entregado' && !o.proof ? '<div class="small overdue">Sin foto</div>' : ''}</td>
          <td class="num"><button class="btn ghost small" data-edit-order="${esc(o.id)}">Editar</button></td>
        </tr>`;
      }).join('')}</tbody>`;
  }

  function orderModal(o) {
    const body = `
      <label class="field"><span>Cliente (empresa)</span><input class="input" name="customer" required maxlength="120" value="${esc(o?.customer || '')}"></label>
      <div class="grid-2 tight">
        <label class="field"><span>Contacto</span><input class="input" name="contactName" maxlength="120" value="${esc(o?.contactName || '')}"></label>
        <label class="field"><span>Teléfono</span><input class="input" name="phone" inputmode="tel" maxlength="30" value="${esc(o?.phone || '')}"></label>
      </div>
      <label class="field"><span>Dirección de entrega</span><input class="input" name="address" maxlength="300" value="${esc(o?.address || '')}"></label>
      <div class="grid-2 tight">
        <label class="field"><span>Fecha de entrega</span><input class="input" type="date" name="deliveryDate" value="${esc(o?.deliveryDate || '')}"></label>
        <label class="field"><span>Ventana horaria</span><input class="input" name="deliveryWindow" placeholder="Ej.: 9:00–11:00" maxlength="40" value="${esc(o?.deliveryWindow || '')}"></label>
      </div>
      <label class="field"><span>Productos (una línea por producto)</span>
        <textarea class="input" name="items" rows="4" required placeholder="2 x Café de especialidad 1kg @ 65">${esc(itemsText(o?.items))}</textarea>
        <span class="hint">Formato: cantidad x producto @ precio unitario. El total se calcula solo.</span>
      </label>
      <label class="field"><span>Asignado a (repartidor)</span><input class="input" name="assignedTo" maxlength="120" value="${esc(o?.assignedTo || '')}"></label>
      <label class="field"><span>Notas</span><textarea class="input" name="notes" rows="2" maxlength="2000">${esc(o?.notes || '')}</textarea></label>`;
    modal(o ? `Editar pedido de ${o.customer}` : 'Nuevo pedido B2B', body, async (fd) => {
      const payload = Object.fromEntries(fd.entries());
      if (o) await api('PATCH', `/api/comercial/orders/${encodeURIComponent(o.id)}`, payload);
      else await api('POST', '/api/comercial/orders', payload);
      toast(o ? 'Pedido actualizado' : 'Pedido creado');
      loadOrders();
    }, o ? 'Guardar' : 'Crear pedido');
  }

  async function setOrderStatus(id, status) {
    try {
      await api('PATCH', `/api/comercial/orders/${encodeURIComponent(id)}`, { status });
      toast(`Pedido: ${STATUS_LABEL[status]}`);
      loadOrders();
    } catch (err) {
      toast(err.message);
    }
  }

  async function uploadProof(id, file) {
    const form = new FormData();
    form.append('photo', file, 'entrega.jpg');
    try {
      await api('POST', `/api/comercial/orders/${encodeURIComponent(id)}/proof`, form);
      toast('Foto de entrega guardada');
      loadOrders();
    } catch (err) {
      toast(`No se subió la foto: ${err.message}`);
    }
  }

  // ---------- Capacidad ----------
  let capWeek = null;
  const CAP_DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const CAP_STATUS = { corto: 'Corto', ok: 'Ok', sobra: 'Sobra' };

  async function loadCapacity(weekParam) {
    try {
      const d = await api('GET', `/api/capacidad${weekParam ? `?week=${encodeURIComponent(weekParam)}` : ''}`);
      setError('');
      capWeek = d.weekStart;
      const fmt = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      $('#cap-label').textContent = `${fmt(d.days[0])} – ${fmt(d.days[6])}`;
      $('#subtitle').textContent = `${d.stores.filter((s) => s.days.some((x) => x.status === 'corto')).length} tiendas con días cortos`;
      $('#cap-table').innerHTML = `
        <thead><tr><th>Tienda</th><th class="num">Mín.</th>${d.days.map((day, i) => `<th class="num">${CAP_DAYS[i]}<div class="small muted">${fmt(day)}</div></th>`).join('')}</tr></thead>
        <tbody>${d.stores.map((s) => `
          <tr>
            <td><strong>${esc(s.name)}</strong></td>
            <td class="num">${s.minStaff}</td>
            ${s.days.map((x) => `<td class="num"><span class="sched-status ${x.status}">${x.people} · ${CAP_STATUS[x.status]}</span></td>`).join('')}
          </tr>`).join('')}</tbody>`;
    } catch (err) {
      setError(err.message);
    }
  }

  function shiftCapWeek(dir) {
    const d = new Date(`${capWeek}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7 * dir);
    loadCapacity(d.toISOString().slice(0, 10));
  }

  // ---------- Arranque ----------
  async function init() {
    const tabParam = new URL(location.href).searchParams.get('tab') || 'resumen';
    try {
      me = await Shell.mount('comercial-' + tabParam);
    } catch (err) {
      $('#subtitle').textContent = 'No se pudo cargar la sesión';
      return setError(err.message || 'No se pudo cargar la página. Recarga e intenta de nuevo.');
    }
    if (!me) return;
    if (!['admin', 'administrativo', 'comercial'].includes(me.role)) return (location.href = Shell.HOME[me.role] || '/tienda');
    // Si la configuración del CRM falla, la página sigue funcionando y muestra el motivo
    try {
      await loadCrmConfig();
    } catch (err) {
      setError(`No se pudo cargar la configuración del CRM: ${err.message}`);
    }

    $('#nav').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) show(b.dataset.tab);
    });
    document.querySelectorAll('[data-sub]').forEach((b) => b.addEventListener('click', () => {
      sub = b.dataset.sub;
      renderCrm();
      $('#stage-filter').hidden = sub !== 'opps';
      $('#contact-search').hidden = sub !== 'contacts';
    }));
    $('#stage-filter').addEventListener('change', renderCrm);
    bindKanban();
    $('#contact-search').addEventListener('input', renderCrm);
    $('#new-crm').addEventListener('click', () => (sub === 'opps' ? oppModal(null) : contactModal(null)));
    $('#new-order').addEventListener('click', () => orderModal(null));
    $('#cap-prev').addEventListener('click', () => shiftCapWeek(-1));
    $('#cap-next').addEventListener('click', () => shiftCapWeek(1));

    $('#crm-table').addEventListener('click', (e) => {
      const eo = e.target.closest('[data-edit-opp]');
      const ec = e.target.closest('[data-edit-contact]');
      if (eo) oppModal(opps.find((o) => o.id === eo.dataset.editOpp));
      if (ec) contactModal(contacts.find((c) => c.id === ec.dataset.editContact));
    });
    $('#crm-table').addEventListener('change', async (e) => {
      const sel = e.target.closest('[data-stage]');
      if (!sel) return;
      try {
        await api('PATCH', `/api/comercial/opportunities/${encodeURIComponent(sel.dataset.stage)}`, { stage: sel.value });
        toast(`Etapa: ${STAGE_LABEL[sel.value]}`);
        loadCrm();
      } catch (err) {
        toast(err.message);
      }
    });

    $('#orders-table').addEventListener('click', (e) => {
      const adv = e.target.closest('[data-advance]');
      const edit = e.target.closest('[data-edit-order]');
      if (adv) return setOrderStatus(adv.dataset.advance, adv.dataset.to);
      if (edit) orderModal(orders.find((o) => o.id === edit.dataset.editOrder));
    });
    $('#orders-table').addEventListener('change', (e) => {
      const st = e.target.closest('[data-status]');
      if (st) return setOrderStatus(st.dataset.status, st.value);
      const pr = e.target.closest('[data-proof]');
      if (pr && pr.files?.[0]) uploadProof(pr.dataset.proof, pr.files[0]);
    });

    $('#k-prev').addEventListener('click', () => scrollKanban(-1));
    $('#k-next').addEventListener('click', () => scrollKanban(1));
    $('#k-range').addEventListener('input', (e) => {
      const b = kBoard();
      if (!b) return;
      b.scrollLeft = (Number(e.target.value) / 100) * (b.scrollWidth - b.clientWidth);
    });
    // Captura: el evento de desplazamiento no sube por el DOM, pero sí llega con captura
    $('#kanban').addEventListener('scroll', syncKNav, true);
    window.addEventListener('resize', syncKNav);

    const initial = new URL(location.href).searchParams.get('tab');
    show(['resumen', 'crm', 'pedidos', 'capacidad'].includes(initial) ? initial : 'resumen');
  }

  init().catch((err) => {
    $('#subtitle').textContent = 'No se pudo cargar';
    setError(err.message || 'Error inesperado. Recarga la página.');
  });
})();
