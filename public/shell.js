// Menú lateral compartido por las pantallas de administración (Operaciones, Comercial, Configuración).
window.Shell = (() => {
  const SECTIONS = [
    {
      key: 'operaciones',
      title: 'Operaciones',
      roles: ['admin', 'administrativo'],
      links: [
        { id: 'tiendas', label: 'Tiendas', href: '/operaciones' },
        { id: 'reportes', label: 'Reportes', href: '/operaciones?view=reportes' },
        { id: 'avisos', label: 'Avisos de central', href: '/avisos' },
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
  const HOME = { admin: '/operaciones', administrativo: '/operaciones', comercial: '/comercial', tostaduria: '/avisos' };

  // Monta el menú en #sidebar y devuelve el usuario. Redirige si el rol no tiene acceso a la sección.
  async function mount(activeLinkId) {
    if (!App.token()) {
      location.href = '/login';
      return null;
    }
    const { user } = await App.api('GET', '/api/me');
    const sidebar = document.getElementById('sidebar');
    const visible = SECTIONS.filter((sec) => sec.roles.includes(user.role));
    if (!visible.length) {
      location.href = user.role === 'leader' || user.role === 'barista' ? '/tienda' : '/login';
      return user;
    }
    sidebar.innerHTML = `
      <a class="side-brand" href="${HOME[user.role] || '/'}">
        <span class="brand-mark">☕</span><span>Operación de tiendas</span>
      </a>
      ${visible.map((sec) => `
        <div class="side-section">
          <div class="side-title">${App.esc(sec.title)}</div>
          ${sec.links.map((l) => `<a class="side-link ${l.id === activeLinkId ? 'active' : ''}" href="${App.esc(l.href)}">${App.esc(l.label)}</a>`).join('')}
        </div>`).join('')}
      <div class="side-foot">
        <div class="side-user">${App.esc(user.name)}</div>
        <div class="side-role">${App.esc(user.role)}</div>
        <button class="side-logout" id="logout">Salir</button>
      </div>`;
    document.getElementById('logout').addEventListener('click', App.signOut);
    return user;
  }

  return { mount, HOME, SECTIONS };
})();
