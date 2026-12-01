(() => {
  const $ = (sel) => document.querySelector(sel);
  const { api, esc, toast, modal } = App;

  const ROLE_LABEL = { admin: 'Administrador', administrativo: 'Administrativo', comercial: 'Comercial', tostaduria: 'Tostaduría y logística', leader: 'Líder', barista: 'Barista' };
  const FIELD_LABEL = { text: 'Texto', number: 'Número', date: 'Fecha', select: 'Lista' };
  const KIND_LABEL = { open: 'Abierta', won: 'Ganada', lost: 'Perdida' };
  const TABS = ['usuarios', 'tiendas', 'crm', 'catalogo', 'logistica', 'plataforma'];

  const MANDATORY_STAGE_IDS = ['oportunidad', 'rechazada', 'ganada'];
  let state = { users: [], stores: [], stages: [], fields: [], types: [], products: [], settings: {} };
  let tab = 'usuarios';

  function setError(msg) {
    $('#error').hidden = !msg;
    $('#error').textContent = msg || '';
  }

  async function go(fn) {
    try {
      setError('');
      await fn();
    } catch (err) {
      toast(err.message);
    }
  }

  function show(name) {
    tab = TABS.includes(name) ? name : 'usuarios';
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    for (const t of TABS) $(`#tab-${t}`).hidden = t !== tab;
    const url = new URL(location.href);
    url.searchParams.set('tab', tab);
    history.replaceState(null, '', url);
    ({ usuarios: loadUsers, tiendas: loadStores, crm: loadCrm, catalogo: loadCatalog, logistica: loadLogistica, plataforma: loadPlatform })[tab]();
  }

  // ---------- Logística: días de entrega por tienda ----------
  const DAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  async function loadLogistica() {
    await go(async () => {
      const d = await api('GET', '/api/stores');
      state.logStores = d.stores;
      $('#logistica-table').innerHTML = `
        <thead><tr><th>Tienda</th>${DAY_SHORT.map((n) => `<th class="num">${n}</th>`).join('')}<th></th></tr></thead>
        <tbody>${d.stores.map((s) => `
          <tr data-log-store="${esc(s.id)}">
            <td><strong>${esc(s.name)}</strong></td>
            ${DAY_SHORT.map((n, i) => `<td class="num"><input type="checkbox" data-log-day="${i + 1}" ${(s.supplyDays || [1]).includes(i + 1) ? 'checked' : ''} aria-label="${esc(n)} para ${esc(s.name)}"></td>`).join('')}
            <td class="num"><button class="btn ghost small" data-log-save="${esc(s.id)}">Guardar</button></td>
          </tr>`).join('') || '<tr><td colspan="9" class="empty">No hay tiendas.</td></tr>'}</tbody>`;
    });
  }

  function bindLogistica() {
    $('#logistica-table').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-log-save]');
      if (!b) return;
      const row = b.closest('[data-log-store]');
      const supplyDays = [...row.querySelectorAll('[data-log-day]')].filter((c) => c.checked).map((c) => Number(c.dataset.logDay));
      try {
        await api('PATCH', `/api/stores/${encodeURIComponent(b.dataset.logSave)}`, { supplyDays });
        toast('Días de entrega guardados');
        loadLogistica();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  // ---------- Usuarios ----------
  async function loadUsers() {
    await go(async () => {
      state.users = (await api('GET', '/api/users')).users;
      $('#users-table').innerHTML = `
        <thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Tienda</th><th>Estado</th><th></th></tr></thead>
        <tbody>${state.users.map((u) => `
          <tr>
            <td>${esc(u.name)}</td>
            <td>${esc(u.username)}</td>
            <td>${esc(ROLE_LABEL[u.role])}</td>
            <td>${esc(u.storeName || '—')}</td>
            <td>${u.active ? '<span class="pill complete">Activo</span>' : '<span class="pill pending">Inactivo</span>'}</td>
            <td class="num"><button class="btn ghost small" data-edit-user="${esc(u.id)}">Editar</button></td>
          </tr>`).join('')}</tbody>`;
    });
  }

  function userForm(user) {
    const roles = Object.entries(ROLE_LABEL).map(([v, l]) => `<option value="${v}" ${user?.role === v ? 'selected' : ''}>${l}</option>`).join('');
    return `
      <label class="field"><span>Nombre</span><input class="input" name="name" required maxlength="60" value="${esc(user?.name || '')}"></label>
      ${user ? '' : '<label class="field"><span>Usuario para entrar</span><input class="input" name="username" required maxlength="30" autocapitalize="none"></label>'}
      <label class="field"><span>Rol</span><select class="select" name="role">${roles}</select></label>
      <label class="field"><span>${user ? 'Nuevo PIN (dejar vacío para no cambiar)' : 'PIN (4 a 6 números)'}</span><input class="input" name="pin" inputmode="numeric" pattern="[0-9]*" ${user ? '' : 'required'} maxlength="6"></label>
      ${user ? `<label class="field" style="grid-template-columns:auto 1fr;align-items:center"><input type="checkbox" name="active" ${user.active ? 'checked' : ''}> <span>Activo</span></label>` : ''}`;
  }

  function editUser(user) {
    modal(user ? `Editar ${user.name}` : 'Nuevo usuario', userForm(user), async (fd) => {
      if (user) {
        const body = { name: fd.get('name'), role: fd.get('role'), active: fd.get('active') === 'on' };
        if (fd.get('pin')) body.pin = fd.get('pin');
        await api('PATCH', `/api/users/${encodeURIComponent(user.id)}`, body);
      } else {
        await api('POST', '/api/users', { name: fd.get('name'), username: fd.get('username'), role: fd.get('role'), pin: fd.get('pin') });
      }
      toast(user ? 'Usuario actualizado' : 'Usuario creado');
      loadUsers();
    }, user ? 'Guardar' : 'Crear usuario');
  }

  // ---------- Tiendas ----------
  async function loadStores() {
    await go(async () => {
      const [{ stores }, { users }, platform] = await Promise.all([
        api('GET', '/api/stores'), api('GET', '/api/users'), api('GET', '/api/config/platform'),
      ]);
      state.stores = stores;
      state.users = users;
      state.settings = platform.settings;
      $('#store-list').innerHTML = stores.map((s) => `
        <div class="card row-card">
          <header>
            <h3>${esc(s.name)}</h3>
            <button class="btn ghost small" data-edit-store="${esc(s.id)}">Editar</button>
          </header>
          <div class="small muted">Hora de apertura: <strong>${esc(s.openBy)}</strong> · Ubicación: ${s.lat != null ? `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)} · radio ${s.radius} m` : '<span class="muted">sin configurar (entrada con foto)</span>'}</div>
          <div class="small">Líder: ${s.leader ? `<strong>${esc(s.leader)}</strong>` : '<span class="muted">sin asignar</span>'}</div>
          <div class="small">Baristas: ${s.baristas.length ? s.baristas.map((b) => esc(b.name)).join(', ') : '<span class="muted">sin asignar</span>'}</div>
        </div>`).join('') || '<p class="empty">No hay tiendas.</p>';
    });
  }

  function storeForm(store) {
    const d = state.settings;
    const users = state.users.filter((u) => u.active);
    const leaders = users.filter((u) => u.role === 'leader' || u.id === store?.leaderId);
    const baristaCandidates = users.filter((u) => u.role === 'barista' || store?.baristaIds?.includes(u.id));
    const leaderOpts = leaders.map((u) => `<option value="${esc(u.id)}" ${store?.leaderId === u.id ? 'selected' : ''}>${esc(u.name)} · ${esc(ROLE_LABEL[u.role])}</option>`).join('');
    const baristas = baristaCandidates.map((u) => `
      <label><input type="checkbox" name="baristaIds" value="${esc(u.id)}" ${store?.baristaIds?.includes(u.id) ? 'checked' : ''}> ${esc(u.name)} <span class="muted small">· ${esc(ROLE_LABEL[u.role])}</span></label>`).join('');
    return `
      <label class="field"><span>Nombre de la tienda</span><input class="input" name="name" required maxlength="60" value="${esc(store?.name || '')}"></label>
      <label class="field"><span>Hora de apertura</span><input class="input" type="time" name="openBy" required value="${esc(store?.openBy || d.default_open_by || '07:00')}"></label>
      <fieldset class="field" style="border:0;padding:0;margin:0"><legend class="small muted">Días de entrega de almacén</legend>
        <div class="controls" style="gap:12px">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((n, i) => `
          <label><input type="checkbox" name="supplyDays" value="${i + 1}" ${(store?.supplyDays || [1]).includes(i + 1) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
      </fieldset>
      <div class="field"><span>Ubicación de la tienda (para verificar la entrada)</span>
        <div class="controls" style="gap:8px">
          <input class="input" name="lat" inputmode="decimal" placeholder="Latitud" value="${esc(store?.lat ?? '')}" style="flex:1;min-width:120px">
          <input class="input" name="lng" inputmode="decimal" placeholder="Longitud" value="${esc(store?.lng ?? '')}" style="flex:1;min-width:120px">
        </div>
        <div class="controls" style="gap:8px;margin-top:6px">
          <button type="button" class="btn ghost small" data-use-loc>Usar mi ubicación actual</button>
          <input class="input" name="radius" type="number" min="30" max="1000" value="${esc(store?.radius ?? d.default_radius ?? 150)}" style="width:110px" aria-label="Radio en metros">
          <span class="small muted">metros</span>
        </div>
        <p class="hint" style="margin-top:6px">Pon las coordenadas estando en la tienda, o pégalas desde Google Maps. Bancos y locales grandes: sube el radio.</p>
      </div>
      <label class="field"><span>Líder</span><select class="select" name="leaderId"><option value="">— sin líder —</option>${leaderOpts}</select></label>
      <div class="field"><span>Baristas</span><div class="checks">${baristas || '<span class="muted">Crea usuarios primero.</span>'}</div></div>
      <p class="hint">Cada persona solo puede estar asignada a una tienda.</p>`;
  }

  function collectStore(form) {
    const fd = new FormData(form);
    const num = (v) => (v === '' || v == null ? null : Number(v));
    return {
      name: fd.get('name'),
      openBy: fd.get('openBy'),
      lat: num(fd.get('lat')),
      lng: num(fd.get('lng')),
      radius: num(fd.get('radius')) ?? 150,
      leaderId: fd.get('leaderId') || null,
      baristaIds: fd.getAll('baristaIds'),
      supplyDays: fd.getAll('supplyDays').map(Number),
    };
  }

  function editStore(store) {
    const { form } = modal(store ? `Editar ${store.name}` : 'Nueva tienda', storeForm(store), async (fd, f) => {
      const body = collectStore(f);
      if (store) await api('PATCH', `/api/stores/${encodeURIComponent(store.id)}`, body);
      else await api('POST', '/api/stores', body);
      toast(store ? 'Tienda actualizada' : 'Tienda creada');
      loadStores();
    }, store ? 'Guardar cambios' : 'Crear tienda');

    form.querySelector('[data-use-loc]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Buscando…';
      const loc = await App.getLocation(15000);
      btn.disabled = false;
      btn.textContent = 'Usar mi ubicación actual';
      if (!loc) return toast('No pudimos obtener tu ubicación. Revisa el permiso del navegador o escribe las coordenadas.');
      form.lat.value = loc.lat.toFixed(6);
      form.lng.value = loc.lng.toFixed(6);
      toast(`Ubicación tomada (precisión ±${Math.round(loc.accuracy)} m)`);
    });
  }

  // ---------- CRM: etapas y campos ----------
  async function loadCrm() {
    await go(async () => {
      const d = await api('GET', '/api/config/crm');
      state.stages = d.stages;
      state.fields = d.fields;
      $('#stages-table').innerHTML = `
        <thead><tr><th>Etapa</th><th>Tipo</th><th>Color</th><th class="num">Posición</th><th></th></tr></thead>
        <tbody>${state.stages.map((s) => `
          <tr>
            <td><span class="swatch" style="background:${esc(s.color)}"></span> ${esc(s.label)}</td>
            <td>${esc(KIND_LABEL[s.kind])}</td>
            <td class="small muted">${esc(s.color)}</td>
            <td class="num">${s.position}</td>
            <td class="num">
              <button class="btn ghost small" data-edit-stage="${esc(s.id)}">Editar</button>
              <button class="btn ghost small" data-del-stage="${esc(s.id)}" ${MANDATORY_STAGE_IDS.includes(s.id) ? 'disabled title="Columna obligatoria"' : ''} style="color:#b3263f">Borrar</button>
            </td>
          </tr>`).join('')}</tbody>`;
      $('#fields-table').innerHTML = `
        <thead><tr><th>Campo</th><th>Clave</th><th>Tipo</th><th>Opciones</th><th class="num">Posición</th><th></th></tr></thead>
        <tbody>${state.fields.map((f) => `
          <tr>
            <td>${esc(f.label)}</td>
            <td class="small muted">${esc(f.key)}</td>
            <td>${esc(FIELD_LABEL[f.type])}</td>
            <td class="small">${f.type === 'select' ? f.options.map(esc).join(', ') : '—'}</td>
            <td class="num">${f.position}</td>
            <td class="num"><button class="btn ghost small" data-edit-field="${esc(f.id)}">Editar</button></td>
          </tr>`).join('') || '<tr><td colspan="6" class="empty">Sin campos personalizados todavía.</td></tr>'}</tbody>`;
    });
  }

  function stageForm(stage) {
    return `
      <label class="field"><span>Nombre de la etapa</span><input class="input" name="label" required maxlength="40" value="${esc(stage?.label || '')}"></label>
      <label class="field"><span>Tipo</span><select class="select" name="kind">
        ${Object.entries(KIND_LABEL).map(([v, l]) => `<option value="${v}" ${stage?.kind === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>
      <label class="field"><span>Color</span><input class="input" type="color" name="color" value="${esc(stage?.color || '#635bff')}"></label>
      ${stage ? `<label class="field"><span>Posición en el embudo</span><input class="input" type="number" min="1" name="position" value="${stage.position}"></label>` : ''}
      <p class="hint">Las oportunidades en etapas "Abierta" cuentan para el pipeline. "Ganada" y "Perdida" cierran la oportunidad.</p>`;
  }

  // Borrar una etapa: sus oportunidades se mueven a otra etapa que se elige aquí
  function deleteStage(stage) {
    if (!stage) return;
    const others = state.stages.filter((s) => s.id !== stage.id);
    if (!others.length) return toast('No se puede borrar la única etapa');
    const options = others.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
    modal(`Borrar etapa ${stage.label}`, `
      <p class="small muted" style="margin:0 0 12px">Las oportunidades de esta etapa se pasarán a la etapa que elijas. Esta acción no se puede deshacer.</p>
      <label class="field"><span>Mover sus oportunidades a</span><select class="select" name="moveTo" required>${options}</select></label>`, async (fd) => {
      await api('DELETE', `/api/config/crm/stages/${encodeURIComponent(stage.id)}`, { moveTo: fd.get('moveTo') });
      toast('Etapa borrada');
      loadCrm();
    }, 'Borrar etapa');
  }

  function editStage(stage) {
    modal(stage ? `Editar etapa ${stage.label}` : 'Nueva etapa', stageForm(stage), async (fd) => {
      if (stage) {
        await api('PATCH', `/api/config/crm/stages/${encodeURIComponent(stage.id)}`, {
          label: fd.get('label'), kind: fd.get('kind'), color: fd.get('color'), position: Number(fd.get('position')),
        });
      } else {
        await api('POST', '/api/config/crm/stages', { label: fd.get('label'), kind: fd.get('kind'), color: fd.get('color') });
      }
      toast(stage ? 'Etapa actualizada' : 'Etapa creada');
      loadCrm();
    }, stage ? 'Guardar' : 'Crear etapa');
  }

  function fieldForm(field) {
    return `
      <label class="field"><span>Nombre del campo</span><input class="input" name="label" required maxlength="40" value="${esc(field?.label || '')}"></label>
      ${field ? '' : `<label class="field"><span>Tipo</span><select class="select" name="type">
        ${Object.entries(FIELD_LABEL).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
      </select></label>`}
      <label class="field"><span>Opciones (solo para listas, separadas por coma)</span>
        <input class="input" name="options" value="${esc((field?.options || []).join(', '))}" placeholder="Feria, Referido, Web">
      </label>
      ${field ? `<label class="field"><span>Posición</span><input class="input" type="number" min="1" name="position" value="${field.position}"></label>` : ''}`;
  }

  function editField(field) {
    modal(field ? `Editar ${field.label}` : 'Nuevo campo', fieldForm(field), async (fd) => {
      if (field) {
        await api('PATCH', `/api/config/crm/fields/${encodeURIComponent(field.id)}`, {
          label: fd.get('label'), options: fd.get('options'), position: Number(fd.get('position')),
        });
      } else {
        await api('POST', '/api/config/crm/fields', { label: fd.get('label'), type: fd.get('type'), options: fd.get('options') });
      }
      toast(field ? 'Campo actualizado' : 'Campo creado');
      loadCrm();
    }, field ? 'Guardar' : 'Crear campo');
  }

  // ---------- Catálogo ----------
  async function loadCatalog() {
    await go(async () => {
      const d = await api('GET', '/api/catalog');
      state.types = d.types;
      state.products = d.products;
      $('#products-table').innerHTML = `
        <thead><tr><th>Producto</th><th>Tipo</th><th>Unidad</th><th class="num">Precio</th><th>Estado</th><th></th></tr></thead>
        <tbody>${state.products.map((p) => `
          <tr>
            <td>${esc(p.name)}</td>
            <td>${esc(p.typeName || 'Sin tipo')}</td>
            <td>${esc(p.unit)}</td>
            <td class="num">S/ ${Number(p.price).toFixed(2)}</td>
            <td>${p.active ? '<span class="pill complete">Activo</span>' : '<span class="pill pending">Inactivo</span>'}</td>
            <td class="num"><button class="btn ghost small" data-edit-product="${esc(p.id)}">Editar</button></td>
          </tr>`).join('') || '<tr><td colspan="6" class="empty">No hay productos.</td></tr>'}</tbody>`;
    });
  }

  function productForm(p) {
    return `
      <label class="field"><span>Nombre del producto</span><input class="input" name="name" required maxlength="120" value="${esc(p?.name || '')}"></label>
      <label class="field"><span>Tipo</span><select class="select" name="typeId"><option value="">— sin tipo —</option>
        ${state.types.map((t) => `<option value="${esc(t.id)}" ${p?.typeId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
      </select></label>
      <div class="grid-2 tight">
        <label class="field"><span>Unidad</span><input class="input" name="unit" maxlength="20" value="${esc(p?.unit || 'unidad')}"></label>
        <label class="field"><span>Precio (S/)</span><input class="input" type="number" min="0" step="0.01" name="price" value="${esc(p?.price ?? 0)}"></label>
      </div>
      ${p ? `<label class="field" style="grid-template-columns:auto 1fr;align-items:center"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> <span>Activo</span></label>` : ''}`;
  }

  function editProduct(p) {
    modal(p ? `Editar ${p.name}` : 'Nuevo producto', productForm(p), async (fd) => {
      const body = { name: fd.get('name'), typeId: fd.get('typeId') || null, unit: fd.get('unit'), price: Number(fd.get('price')) };
      if (p) {
        body.active = fd.get('active') === 'on';
        await api('PATCH', `/api/catalog/products/${encodeURIComponent(p.id)}`, body);
      } else {
        await api('POST', '/api/catalog/products', body);
      }
      toast(p ? 'Producto actualizado' : 'Producto creado');
      loadCatalog();
    }, p ? 'Guardar' : 'Crear producto');
  }

  function typeForm() {
    return `<label class="field"><span>Nombre del tipo</span><input class="input" name="name" required maxlength="60" placeholder="Ej.: Café en grano"></label>
      <label class="field"><span>Descripción</span><input class="input" name="description" maxlength="200"></label>`;
  }

  // ---------- Plataforma ----------
  async function loadDemoStatus() {
    try {
      const d = await api('GET', '/api/demo/status');
      $('#demo-status').textContent = d.active ? 'Hay datos de demostración cargados.' : 'No hay datos de demostración cargados.';
    } catch (err) {
      $('#demo-status').textContent = err.message;
    }
  }

  async function seedDemo() {
    const btn = $('#demo-seed');
    btn.disabled = true;
    try {
      const d = await api('POST', '/api/demo/seed');
      const rows = d.users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${esc(ROLE_LABEL[u.role])}</td><td><strong>${esc(u.pin)}</strong></td></tr>`).join('');
      modal('Datos de demostración listos', `
        <p class="hint" style="margin:0">Estos son los accesos de las personas de demostración. Guárdalos: el PIN solo se muestra esta vez.</p>
        <div class="table-wrap"><table class="data"><thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>PIN</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="hint" style="margin:0">Después se inicia el recorrido guiado para tu usuario.</p>`, async () => {
        loadDemoStatus();
        if (window.Tour && window._me) Tour.start(window._me);
      }, 'Entendido');
      toast('Datos de demostración cargados');
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  async function clearDemo() {
    if (!confirm('¿Borrar todos los datos de demostración? No afecta datos reales.')) return;
    try {
      await api('POST', '/api/demo/clear');
      toast('Datos de demostración borrados');
      loadDemoStatus();
    } catch (err) {
      toast(err.message);
    }
  }

  async function loadPlatform() {
    loadDemoStatus();
    await go(async () => {
      const { settings } = await api('GET', '/api/config/platform');
      const f = $('#platform-form');
      f.default_open_by.value = settings.default_open_by || '07:00';
      f.default_radius.value = settings.default_radius || 150;
    });
  }

  async function savePlatform(e) {
    e.preventDefault();
    const f = e.currentTarget;
    await go(async () => {
      await api('PATCH', '/api/config/platform', {
        default_open_by: f.default_open_by.value,
        default_radius: Number(f.default_radius.value),
      });
      toast('Valores guardados');
    });
  }

  // ---------- Arranque ----------
  async function init() {
    const user = await Shell.mount('config-' + (new URL(location.href).searchParams.get('tab') || 'usuarios'));
    window._me = user;
    if (!user) return;

    $('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) show(b.dataset.tab);
    });
    $('#new-user').addEventListener('click', () => editUser(null));
    $('#users-table').addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit-user]');
      if (b) editUser(state.users.find((u) => u.id === b.dataset.editUser));
    });
    $('#new-store').addEventListener('click', () => editStore(null));
    $('#store-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit-store]');
      if (b) editStore(state.stores.find((s) => s.id === b.dataset.editStore));
    });
    $('#new-stage').addEventListener('click', () => editStage(null));
    bindLogistica();
    $('#stages-table').addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit-stage]');
      if (b) editStage(state.stages.find((s) => s.id === b.dataset.editStage));
      const d = e.target.closest('[data-del-stage]');
      if (d) deleteStage(state.stages.find((s) => s.id === d.dataset.delStage));
    });
    $('#new-field').addEventListener('click', () => editField(null));
    $('#fields-table').addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit-field]');
      if (b) editField(state.fields.find((f) => f.id === b.dataset.editField));
    });
    $('#new-type').addEventListener('click', () => {
      modal('Nuevo tipo de producto', typeForm(), async (fd) => {
        await api('POST', '/api/catalog/types', { name: fd.get('name'), description: fd.get('description') });
        toast('Tipo creado');
        loadCatalog();
      }, 'Crear tipo');
    });
    $('#new-product').addEventListener('click', () => editProduct(null));
    $('#products-table').addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit-product]');
      if (b) editProduct(state.products.find((p) => p.id === b.dataset.editProduct));
    });
    $('#platform-form').addEventListener('submit', savePlatform);
    $('#demo-seed').addEventListener('click', seedDemo);
    $('#demo-clear').addEventListener('click', clearDemo);
    $('#demo-tour').addEventListener('click', () => window.Tour && Tour.start(window._me));

    show(new URL(location.href).searchParams.get('tab') || 'usuarios');
  }

  init();
})();
