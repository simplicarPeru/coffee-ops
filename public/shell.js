// Menú lateral compartido por las pantallas de administración (Operaciones, Comercial, Configuración).
window.Shell = (() => {
  const SECTIONS = [
    {
      key: 'checklists',
      title: 'Checklists',
      roles: ['admin', 'administrativo', 'calidad'],
      links: [
        { id: 'checklists', label: 'Checklists', href: '/checklists' },
      ],
    },
    {
      key: 'operaciones',
      title: 'Operaciones',
      roles: ['admin', 'administrativo'],
      links: [
        { id: 'tiendas', label: 'Tiendas', href: '/operaciones' },
        { id: 'reportes', label: 'Reportes', href: '/operaciones?view=reportes' },
        { id: 'avisos', label: 'Avisos de almacén', href: '/avisos' },
        { id: 'documentos', label: 'Documentos municipales', href: '/documentos' },
      ],
    },
    {
      key: 'comercial',
      title: 'Comercial',
      roles: ['admin', 'administrativo', 'comercial'],
      links: [
        { id: 'comercial-resumen', label: 'Resumen', href: '/comercial?tab=resumen' },
        { id: 'comercial-crm', label: 'CRM', href: '/comercial?tab=crm' },
        { id: 'comercial-pedidos', label: 'Pedidos B2B', href: '/comercial?tab=pedidos' },
        { id: 'comercial-capacidad', label: 'Capacidad', href: '/comercial?tab=capacidad' },
      ],
    },
    {
      key: 'almacen',
      title: 'Almacén',
      roles: ['tostaduria'],
      links: [
        { id: 'avisos', label: 'Avisos de almacén', href: '/avisos' },
        { id: 'documentos', label: 'Documentos municipales', href: '/documentos' },
      ],
    },
    {
      key: 'configuracion',
      title: 'Configuración',
      roles: ['admin'],
      links: [
        { id: 'config-usuarios', label: 'Usuarios', href: '/configuracion?tab=usuarios' },
        { id: 'config-tiendas', label: 'Tiendas', href: '/configuracion?tab=tiendas' },
        { id: 'config-crm', label: 'CRM', href: '/configuracion?tab=crm' },
        { id: 'config-catalogo', label: 'Catálogo', href: '/configuracion?tab=catalogo' },
        { id: 'config-plataforma', label: 'Plataforma', href: '/configuracion?tab=plataforma' },
      ],
    },
  ];

  // Página a la que cada rol entra por defecto
  // Íconos de línea para cada opción del menú
  const ICON_PATHS = {
    tiendas: '<path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/>',
    reportes: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
    avisos: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9"/><path d="M10 21h4"/>',
    'comercial-resumen': '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    'comercial-crm': '<rect x="3" y="4" width="4" height="16" rx="1"/><rect x="10" y="4" width="4" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>',
    'comercial-pedidos': '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4"/><path d="M12 11v10"/>',
    'config-usuarios': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    'config-tiendas': '<path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/>',
    'config-crm': '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M1 14h6"/><path d="M9 8h6"/><path d="M17 16h6"/>',
    'config-catalogo': '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 12V3h9l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1"/>',
    'config-plataforma': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  };
  const icon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[id] || '<circle cx="12" cy="12" r="8"/>'}</svg>`;

  const HOME = { admin: '/operaciones', administrativo: '/operaciones', comercial: '/comercial', tostaduria: '/avisos', calidad: '/checklists?tab=ejecutar' };

  // Datos del usuario en caché de sesión del navegador (5 min) para no esperar /api/me en cada pantalla
  const ME_KEY = 'coffee-ops:me';
  const ME_TTL_MS = 5 * 60 * 1000;
  async function currentUser() {
    const token = App.token();
    try {
      const c = JSON.parse(sessionStorage.getItem(ME_KEY) || 'null');
      if (c && c.token === token && Date.now() - c.at < ME_TTL_MS) return c.user;
    } catch (e) { /* sin almacenamiento: se consulta siempre */ }
    const { user } = await App.api('GET', '/api/me');
    try { sessionStorage.setItem(ME_KEY, JSON.stringify({ token, at: Date.now(), user })); } catch (e) {}
    return user;
  }

  // Ocultar/mostrar el menú lateral para dar más espacio al contenido (se recuerda en este navegador)
  const NAV_KEY = 'coffee-ops:nav-hidden';
  function setNavHidden(hidden) {
    document.body.classList.toggle('nav-hidden', hidden);
    try { localStorage.setItem(NAV_KEY, hidden ? '1' : '0'); } catch (e) {}
  }
  function setupNavToggle() {
    const sidebar = document.getElementById('sidebar');
    if (!document.getElementById('side-hide')) {
      const hide = document.createElement('button');
      hide.id = 'side-hide';
      hide.className = 'side-hide';
      hide.setAttribute('aria-label', 'Ocultar menú');
      hide.title = 'Ocultar menú';
      hide.textContent = '‹';
      hide.addEventListener('click', () => setNavHidden(true));
      sidebar.prepend(hide);

      const show = document.createElement('button');
      show.id = 'side-show';
      show.className = 'side-show';
      show.setAttribute('aria-label', 'Mostrar menú');
      show.title = 'Mostrar menú';
      show.textContent = '☰';
      show.addEventListener('click', () => setNavHidden(false));
      document.body.appendChild(show);
    }
    let hidden = false;
    try { hidden = localStorage.getItem(NAV_KEY) === '1'; } catch (e) {}
    document.body.classList.toggle('nav-hidden', hidden);
  }

  // Monta el menú en #sidebar y devuelve el usuario. Redirige si el rol no tiene acceso a la sección.
  async function mount(activeLinkId) {
    if (!App.token()) {
      location.href = '/login';
      return null;
    }
    const user = await currentUser();
    const sidebar = document.getElementById('sidebar');
    const visible = SECTIONS.filter((sec) => sec.roles.includes(user.role));
    if (!visible.length) {
      // Roles de tienda (líder y barista) no usan el menú: van a Mi tienda
      Perms.lock(user.role);
      return null;
    }
    sidebar.innerHTML = `
      <a class="side-brand" href="${HOME[user.role] || '/app'}">
        <span class="brand-mark">☕</span><span>Neira OS</span>
      </a>
      ${visible.map((sec) => `
        <div class="side-section">
          <div class="side-title">${App.esc(sec.title)}</div>
          ${sec.links.map((l) => `<a class="side-link ${l.id === activeLinkId ? 'active' : ''}" href="${App.esc(l.href)}"><span class="ico">${icon(l.id)}</span><span>${App.esc(l.label)}</span></a>`).join('')}
        </div>`).join('')}
      <div class="side-foot">
        <button class="side-tour" id="tour-btn">Ver recorrido</button>
        <div class="side-user">${App.esc(user.name)}</div>
        <div class="side-role">${App.esc(user.role)}</div>
        <button class="side-logout" id="logout">Salir</button>
      </div>`;
    document.getElementById('logout').addEventListener('click', App.signOut);
    setupNavToggle();
    document.getElementById('tour-btn').addEventListener('click', () => window.Tour && Tour.start(user));
    if (!Perms.require(user.role, document.querySelector('.main'))) return null;
    if (window.Tour) Tour.autostart(user);
    return user;
  }

  return { mount, HOME, SECTIONS };
})();
