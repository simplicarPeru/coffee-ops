(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast } = App;

  const MOMENT_KEYS = ['opening', 'midday', 'closing'];
  const STATE_LABEL = { complete: 'Completo', in_progress: 'En curso', late: 'Atrasado', incomplete: 'Incompleto', pending: 'Pendiente' };
  const ORDER_LABEL = { pendiente: 'Pendiente', preparando: 'Preparando', en_ruta: 'En ruta', entregado: 'Entregado', cancelado: 'Cancelado' };
  const ORDER_PILL = { pendiente: 'pending', preparando: 'in_progress', en_ruta: 'in_progress', entregado: 'complete', cancelado: 'late' };
  const ROLE_LABEL = { admin: 'Administrador', administrativo: 'Administrativo', comercial: 'Comercial', tostaduria: 'Tostaduría', leader: 'Líder', barista: 'Barista' };

  let me = null;
  let storeId = null;
  let data = null;

  const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' }) : '');
  const fmtDate = (iso) => App.fmtDate(iso);
  const canApprove = () => me?.role === 'administrativo';

  function pill(state, labels = STATE_LABEL, map = null) {
    const cls = map ? map[state] : state;
    return `<span class="pill ${cls}">${esc(labels[state] || state)}</span>`;
  }

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  // ---------- Estado de la apertura y aprobación ----------
  function renderStatus() {
    const o = data.moments.opening;
    const approval = data.approval;
    let time = o.state === 'complete' && data.openedAt
      ? `Abrió a las ${data.openedAt} · ${data.onTime ? 'a tiempo' : `tarde (límite ${data.openBy})`}`
      : `Hora de apertura: ${data.openBy}`;

    let banner = '';
    if (data.status === 'approved') banner = `<div class="banner ok">Aprobada por ${esc(approval.byName)} (${esc(ROLE_LABEL[approval.role] || '')}) a las ${fmtTime(approval.at)}</div>`;
    else if (data.status === 'rejected') banner = `<div class="banner bad">Rechazada por ${esc(approval.byName)}: “${esc(approval.note)}”</div>`;
    else if (data.status === 'awaiting') banner = `<div class="banner warn">Apertura completa. ${canApprove() ? 'Revisa y aprueba abajo.' : 'Pendiente de revisión administrativa.'}</div>`;

    const actions = data.status === 'awaiting' && canApprove()
      ? `<div class="actions"><button class="btn approve" data-approve>Aprobar apertura</button><button class="btn reject" data-reject>Rechazar</button></div>`
      : '';

    $('#status-card').innerHTML = `
      <div class="status-head">
        <div>
          <div class="label-sm">Apertura de hoy</div>
          <div class="status-big">${pill(data.status, { ...STATE_LABEL, approved: 'Aprobada', awaiting: 'Por aprobar', rejected: 'Rechazada', not_opened: 'No abierta' }, { approved: 'complete', awaiting: 'in_progress', rejected: 'late', not_opened: 'incomplete', in_progress: 'in_progress', late: 'late', pending: 'pending' })}</div>
        </div>
        <div class="status-meta">
          <div><span class="muted">Líder</span> ${esc(data.leader || '—')}</div>
          <div><span class="muted">Baristas</span> ${esc(data.baristas.join(', ') || '—')}</div>
          <div class="small muted">${esc(time)}</div>
        </div>
      </div>
      ${banner}
      ${actions}`;
  }

  // ---------- Momentos y puntos del checklist ----------
  function renderMoments() {
    $('#moments').innerHTML = MOMENT_KEYS.map((key) => {
      const m = data.moments[key];
      const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
      const items = m.items.map((item) => {
        const who = item.done
          ? (item.type === 'check'
            ? `Marcado por ${esc(item.by)} · ${fmtTime(item.at)}`
            : `${item.photos.length} foto(s) · última ${fmtTime(item.photos.at(-1)?.at)} por ${esc(item.photos.at(-1)?.by)}`)
          : 'Pendiente';
        const photos = item.photos.length
          ? `<div class="photo-grid">${item.photos.map((p) => `
              <a href="${esc(p.url)}" target="_blank" rel="noopener" title="${esc(p.by)} · ${fmtTime(p.at)}">
                <img src="${esc(p.url)}" alt="${esc(item.label)}" loading="lazy">
              </a>`).join('')}</div>`
          : '';
        return `
          <div class="item-row">
            <span class="tick ${item.done ? 'on' : ''}">${item.done ? '✓' : ''}</span>
            <div class="item-body">
              <div>${esc(item.label)}</div>
              <div class="who">${who}</div>
              ${photos}
            </div>
          </div>`;
      }).join('');
      return `
        <section class="card row-card moment-card">
          <header>
            <h3>${esc(m.label)}</h3>
            ${pill(m.state)}
          </header>
          <div class="progress ${m.state}"><span style="width:${pct}%"></span></div>
          <p class="small muted" style="margin:0">${m.done} de ${m.total} puntos · límite ${esc(m.deadline)}${m.lastAt ? ` · último registro ${fmtTime(m.lastAt)}` : ''}</p>
          ${items}
        </section>`;
    }).join('');
  }

  // ---------- Presencia ----------
  function renderPresence() {
    const p = data.presence;
    $('#presence-card').innerHTML = `
      <header><h3>Personal</h3><span class="small muted">${p.present} / ${p.total} dentro</span></header>
      <div class="roster">${p.members.map((m) => `
        <span class="chip ${m.present ? 'in' : ''}">${esc(m.name)} <span class="role">${m.role === 'leader' ? 'líder' : 'barista'}${m.present ? ` · ${m.since} · ${m.method === 'foto' ? 'foto' : 'ubicación'}` : ''}</span>
          ${m.photoUrl ? `<a href="${esc(m.photoUrl)}" target="_blank" rel="noopener" class="small">ver foto</a>` : ''}
        </span>`).join('') || '<span class="empty">Sin personal asignado</span>'}
      </div>`;
  }

  // ---------- Pedidos de insumos ----------
  async function renderSupply() {
    try {
      const d = await api('GET', `/api/stores/${encodeURIComponent(storeId)}/supply-orders`);
      $('#supply-list').innerHTML = d.orders.map((o) => `
        <div class="supply-row">
          <div>
            <div><strong>${o.deliveryDate || 'Sin fecha'}</strong> ${pill(o.status, ORDER_LABEL, ORDER_PILL)}</div>
            <div class="small muted">${o.items.map((i) => `${i.qty} × ${esc(i.product)}`).join(', ')}</div>
          </div>
          <div class="num small">S/ ${Number(o.total).toFixed(2)}</div>
        </div>`).join('') || '<p class="empty">Esta tienda no ha pedido insumos.</p>';
    } catch (err) {
      $('#supply-list').innerHTML = `<p class="empty">${esc(err.message)}</p>`;
    }
  }

  // ---------- Línea de tiempo ----------
  async function renderTimeline() {
    try {
      const d = await api('GET', `/api/stores/${encodeURIComponent(storeId)}/events`);
      const today = data.date;
      const items = d.events.filter((e) => e.date === today).reverse();
      $('#timeline').innerHTML = items.map((e) => `
        <div class="tl-item"><time>${fmtTime(e.at)}</time><div>${esc(eventText(e))}</div></div>`).join('') || '<p class="empty">Sin actividad este día.</p>';
    } catch (err) {
      $('#timeline').innerHTML = `<p class="empty">${esc(err.message)}</p>`;
    }
  }

  function eventText(e) {
    const who = e.userName ? `${e.userName}: ` : '';
    const map = {
      'item.checked': () => `${who}${e.detail?.done ? 'marcó' : 'desmarcó'} “${e.detail?.label || ''}”`,
      'photo.added': () => `${who}subió una foto · ${e.detail?.label || ''}`,
      'photo.deleted': () => `${who}eliminó una foto`,
      'moment.completed': () => `${who}completó ${e.moment === 'opening' ? 'la apertura' : e.moment === 'midday' ? 'el mediodía' : 'el cierre'}`,
      'moment.reopened': () => `Se reabrió ${e.moment === 'opening' ? 'la apertura' : e.moment}`,
      'presence.in': () => `${who}entró a la tienda`,
      'presence.out': () => `${who}salió de la tienda`,
      'approval.approved': () => `${who}aprobó la apertura`,
      'approval.rejected': () => `${who}rechazó la apertura${e.detail?.note ? `: “${e.detail.note}”` : ''}`,
      'approval.invalidated': () => 'La aprobación se invalidó por un cambio en la apertura',
    };
    return (map[e.type] || (() => e.type))();
  }

  // ---------- Carga y acciones ----------
  async function load() {
    const date = $('#date').value || App.todayISO();
    try {
      data = await api('GET', `/api/stores/${encodeURIComponent(storeId)}/checks?date=${encodeURIComponent(date)}`);
      setError('');
      $('#store-title').textContent = data.name;
      $('#store-sub').textContent = `${fmtDate(data.date)} · líder ${data.leader || 'sin asignar'}`;
      renderStatus();
      renderMoments();
      renderPresence();
      await Promise.all([renderSupply(), renderTimeline()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function decide(decision) {
    let note = '';
    if (decision === 'reject') {
      note = prompt('Motivo del rechazo (lo verá el líder):') || '';
      if (!note.trim()) return;
    }
    try {
      await api('POST', `/api/stores/${encodeURIComponent(storeId)}/approval`, { date: data.date, decision: decision === 'approve' ? 'approve' : 'reject', note });
      toast(decision === 'approve' ? 'Apertura aprobada' : 'Apertura rechazada');
      load();
    } catch (err) {
      toast(err.message);
    }
  }

  async function init() {
    if (!App.token()) return (location.href = '/login');
    try {
      me = await Shell.mount('operaciones');
    } catch {
      return;
    }
    if (!me) return;
    if (!['admin', 'administrativo'].includes(me.role)) return (location.href = me.role === 'comercial' ? '/comercial' : me.role === 'tostaduria' ? '/avisos' : '/tienda');

    storeId = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
    $('#who').textContent = `${me.name} · ${ROLE_LABEL[me.role]}`;
    const urlDate = new URL(location.href).searchParams.get('date');
    $('#date').value = /^\d{4}-\d{2}-\d{2}$/.test(urlDate || '') ? urlDate : App.todayISO();
    $('#back').href = `/operaciones?date=${encodeURIComponent($('#date').value)}`;

    $('#date').addEventListener('change', () => {
      history.replaceState(null, '', `/tiendas/${encodeURIComponent(storeId)}?date=${$('#date').value}`);
      $('#back').href = `/operaciones?date=${encodeURIComponent($('#date').value)}`;
      load();
    });
    $('#today').addEventListener('click', () => { $('#date').value = App.todayISO(); $('#date').dispatchEvent(new Event('change')); });
    $('#logout').addEventListener('click', App.signOut);
    $('#status-card').addEventListener('click', (e) => {
      if (e.target.closest('[data-approve]')) decide('approve');
      if (e.target.closest('[data-reject]')) decide('reject');
    });

    await load();
  }

  init();
})();
