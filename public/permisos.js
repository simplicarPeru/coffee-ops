// Permisos por pantalla: qué roles pueden abrir cada página.
// Si un rol entra a una pantalla que no le corresponde, ve un aviso con su pantalla de inicio (no un salto silencioso).
window.Perms = (() => {
  const RULES = [
    { path: '/operaciones', roles: ['admin', 'administrativo'] },
    { path: '/tiendas/', roles: ['admin', 'administrativo'], prefix: true },
    { path: '/comercial', roles: ['admin', 'administrativo', 'comercial'] },
    { path: '/avisos', roles: ['admin', 'administrativo', 'tostaduria'] },
    { path: '/checklists', roles: ['admin', 'administrativo', 'calidad'] },
    { path: '/documentos', roles: ['admin', 'administrativo', 'tostaduria'] },
    { path: '/configuracion', roles: ['admin'] },
    { path: '/mitienda', roles: ['leader', 'barista'] },
    { path: '/tienda', roles: ['leader', 'barista'] },
  ];
  const HOME = { admin: '/operaciones', administrativo: '/operaciones', comercial: '/comercial', tostaduria: '/avisos', calidad: '/checklists?tab=ejecutar', leader: '/mitienda', barista: '/mitienda' };
  const LABEL = { admin: 'Administrador', administrativo: 'Administrativo', comercial: 'Comercial', tostaduria: 'Tostaduría y almacén', calidad: 'Calidad', leader: 'Líder de tienda', barista: 'Barista' };

  function ruleFor(pathname) {
    return RULES.find((r) => (r.prefix ? pathname.startsWith(r.path) : pathname === r.path));
  }

  function allowed(role, pathname = location.pathname) {
    const r = ruleFor(pathname);
    return !r || r.roles.includes(role);
  }

  // Muestra el aviso dentro del contenedor indicado (o en toda la página)
  function lock(role, container) {
    const target = container || document.querySelector('.main') || document.querySelector('.store-app') || document.body;
    target.innerHTML = `
      <div class="lock-card card">
        <div class="lock-ico" aria-hidden="true">🔒</div>
        <h2>Esta pantalla no está disponible para tu rol</h2>
        <p class="muted">Estás en sesión como <strong>${LABEL[role] || role}</strong>. Las pantallas que aparecen en el menú son las que tienes permitidas.</p>
        <a class="btn" href="${HOME[role] || '/login'}">Ir a mi pantalla</a>
      </div>`;
  }

  // Devuelve true si el rol puede estar aquí; si no, muestra el aviso y devuelve false
  function require(role, container) {
    if (allowed(role)) return true;
    lock(role, container);
    return false;
  }

  return { allowed, require, lock, HOME, LABEL };
})();
