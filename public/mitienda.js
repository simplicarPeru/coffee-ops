// Mi tienda: módulo del líder y de los baristas (pedidos, apertura, horarios y personal).
(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast, modal } = App;

  const ROLE_LABEL = { leader: 'Líder', barista: 'Barista' };
  const STATUS = {
    approved: ['Aprobada', 'ok'],
    awaiting: ['Por aprobar', 'pending'],
    rejected: ['Rechazada', 'bad'],
  };

  let me = null;
  let data = null;
  let catalog = [];

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  // ---------- Encabezado y secciones ----------
  function renderHead() {
    $('#store-name').textContent = data.store.name;
    $('#store-date').textContent = `${App.fmtDate(data.today)} · apertura hasta ${data.store.openBy}`;
    $('#who-name').textContent = me.name;
  }

  function showTab(name) {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    for (const t of ['pedidos', 'apertura', 'horarios', 'personal']) $(`#tab-${t}`).hidden = t !== name;
    const url = new URL(location.href);
    url.searchParams.set('tab', name);
    history.replaceState(null, '', url);
    if (name === 'pedidos') loadSupply();
    if (name === 'apertura') renderApertura();
    if (name === 'personal') renderStaff();
  }

  // ---------- Pedidos al almacén ----------
  async function loadSupply() {
    try {
      const [cat, mine] = await Promise.all([
        api('GET', '/api/catalog'),
        api('GET', `/api/stores/${encodeURIComponent(data.store.id)}/supply-orders`),
      ]);
      catalog = cat.products.filter((p) => p.active);
      $('#supply-products').innerHTML = catalog.map((p) => `
        <div class="supply-line">
          <span>${esc(p.name)} <span class="small muted">${esc(p.unit || '')}</span></span>
          <input class="input" type="number" min="0" max="999" value="0" data-product="${esc(p.id)}" aria-label="Cantidad de ${esc(p.name)}">
        </div>`).join('') || '<p class="empty">No hay productos disponibles todavía.</p>';
      $('#supply-list').innerHTML = mine.orders.map((o) => `
        <div class="supply-row">
          <strong>${esc(o.customer)}</strong>
          <span class="small muted">${o.deliveryDate ? `entrega ${App.fmtDate(o.deliveryDate)}` : 'entrega por definir'}</span>
          <span class="pill">${esc(o.status)}</span>
        </div>`).join('') || '<p class="empty">Aún no hay pedidos.</p>';
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendSupply() {
    const items = [...document.querySelectorAll('[data-product]')]
      .map((el) => ({ productId: el.dataset.product, qty: Number(el.value) }))
      .filter((l) => l.qty > 0);
    if (!items.length) return toast('Agrega al menos un producto');
    const btn = $('#supply-send');
    btn.disabled = true;
    try {
      await api('POST', `/api/stores/${encodeURIComponent(data.store.id)}/supply-orders`, {
        items,
        deliveryDate: $('#supply-date').value || null,
        notes: $('#supply-notes').value,
      });
      toast('Pedido enviado al almacén');
      $('#supply-notes').value = '';
      document.querySelectorAll('[data-product]').forEach((el) => (el.value = 0));
      loadSupply();
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Apertura ----------
  function renderApertura() {
    $('#apertura-date').textContent = App.fmtDate(data.today);
    const a = data.approval;
    if (!a) {
      $('#apertura-status').innerHTML = '<p class="muted">La apertura de hoy todavía no se ha completado.</p>';
      return;
    }
    const [label, tone] = STATUS[a.status] || [a.status, ''];
    $('#apertura-status').innerHTML = `
      <p><span class="pill ${tone}">${esc(label)}</span>
      ${a.byName ? `<span class="small muted"> · por ${esc(a.byName)}</span>` : ''}</p>
      ${a.note ? `<p class="small muted">${esc(a.note)}</p>` : ''}`;
  }

  // ---------- Personal ----------
  function renderStaff() {
    const canManage = data.canManage;
    $('#new-staff').hidden = !canManage;
    $('#staff-list').innerHTML = data.staff.map((p) => `
      <div class="supply-row">
        <div>
          <strong>${esc(p.name)}</strong>
          <div class="small muted">${esc(ROLE_LABEL[p.role] || p.role)} · ${esc(p.username)}</div>
        </div>
        ${canManage && p.role !== 'leader' ? `
          <div class="controls">
            <button class="btn ghost small" data-edit-staff="${esc(p.id)}">Editar</button>
            <button class="btn ghost small" data-remove-staff="${esc(p.id)}">Quitar</button>
          </div>` : ''}
      </div>`).join('') || '<p class="empty">Sin personal asignado.</p>';
  }

  function staffForm(p) {
    return `
      <label class="field"><span>Nombre</span><input class="input" name="name" required maxlength="60" value="${esc(p?.name || '')}"></label>
      ${p ? '' : `<label class="field"><span>Usuario</span><input class="input" name="username" required maxlength="30" autocapitalize="none" placeholder="ej. ana.lopez"></label>`}
      <label class="field"><span>${p ? 'Nuevo PIN (déjalo vacío para no cambiarlo)' : 'PIN de 4 a 6 números'}</span>
        <input class="input" name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="6" ${p ? '' : 'required'}></label>`;
  }

  function newStaff() {
    modal('Nuevo barista', staffForm(null), async (fd) => {
      await api('POST', '/api/mi-tienda/personal', {
        name: fd.get('name'),
        username: fd.get('username'),
        pin: fd.get('pin'),
      });
      toast('Barista agregado');
      await load();
      showTab('personal');
    }, 'Agregar');
  }

  function editStaff(p) {
    modal(`Editar ${p.name}`, staffForm(p), async (fd) => {
      const body = { name: fd.get('name') };
      if (fd.get('pin')) body.pin = fd.get('pin');
      await api('PATCH', `/api/mi-tienda/personal/${encodeURIComponent(p.id)}`, body);
      toast('Datos actualizados');
      await load();
      showTab('personal');
    }, 'Guardar');
  }

  async function removeStaff(p) {
    if (!confirm(`¿Quitar a ${p.name} de la tienda? Ya no podrá entrar.`)) return;
    try {
      await api('PATCH', `/api/mi-tienda/personal/${encodeURIComponent(p.id)}`, { remove: true });
      toast('Persona quitada de la tienda');
      await load();
      showTab('personal');
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- Carga ----------
  async function load() {
    data = await api('GET', '/api/mi-tienda');
    setError('');
    renderHead();
  }

  async function init() {
    if (!App.token()) return (location.href = '/login');
    try {
      me = await api('GET', '/api/me');
      me = me.user;
    } catch (err) {
      return setError(err.message);
    }
    if (!['leader', 'barista'].includes(me.role)) return (location.href = '/');

    try {
      await load();
    } catch (err) {
      $('#store-name').textContent = 'Mi tienda';
      return setError(err.message);
    }

    document.querySelector('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) showTab(b.dataset.tab);
    });
    $('#supply-send').addEventListener('click', sendSupply);
    $('#new-staff').addEventListener('click', newStaff);
    $('#staff-list').addEventListener('click', (e) => {
      const ed = e.target.closest('[data-edit-staff]');
      const rm = e.target.closest('[data-remove-staff]');
      if (ed) editStaff(data.staff.find((p) => p.id === ed.dataset.editStaff));
      if (rm) removeStaff(data.staff.find((p) => p.id === rm.dataset.removeStaff));
    });
    $('#logout').addEventListener('click', App.signOut);

    const initial = new URL(location.href).searchParams.get('tab');
    showTab(['pedidos', 'apertura', 'horarios', 'personal'].includes(initial) ? initial : 'pedidos');
  }

  init();
})();
