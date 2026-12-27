// Contenido de la landing. Todo lo que aparece en la página sale de aquí.
// Completar: productos (granos y bolsas), historia (fotos y textos), prensa (artículos).
window.NEIRA = {
  // Productos: solo granos y bolsas. "status": 'ejemplo' hasta reemplazar con el catálogo real.
  products: [
    { id: 'ejemplo-1', status: 'ejemplo', name: { es: 'Café de especialidad (ejemplo)', en: 'Specialty coffee (sample)' }, format: { es: 'Grano · bolsa 1 kg', en: 'Whole bean · 1 kg bag' }, origin: { es: 'Origen por confirmar', en: 'Origin to confirm' }, notes: { es: 'Notas por confirmar', en: 'Tasting notes to confirm' }, price: null, image: null, color: '#d6f26b' },
    { id: 'ejemplo-2', status: 'ejemplo', name: { es: 'Café molido (ejemplo)', en: 'Ground coffee (sample)' }, format: { es: 'Molido · bolsa 250 g', en: 'Ground · 250 g bag' }, origin: { es: 'Origen por confirmar', en: 'Origin to confirm' }, notes: { es: 'Notas por confirmar', en: 'Tasting notes to confirm' }, price: null, image: null, color: '#b9b2f6' },
    { id: 'ejemplo-3', status: 'ejemplo', name: { es: 'Blend de casa (ejemplo)', en: 'House blend (sample)' }, format: { es: 'Grano · bolsa 500 g', en: 'Whole bean · 500 g bag' }, origin: { es: 'Origen por confirmar', en: 'Origin to confirm' }, notes: { es: 'Notas por confirmar', en: 'Tasting notes to confirm' }, price: null, image: null, color: '#ffd29d' },
  ],
  // Historia: fotos y textos de Harry Neira y Neira Café Lab. Llenar con fuentes verificadas.
  history: {
    photos: [],   // [{ src: 'img/harry-1.jpg', alt: { es: '...', en: '...' } }]
    timeline: [], // [{ year: '2020', text: { es: '...', en: '...' } }]
    bio: { es: '', en: '' },
  },
  // Prensa: artículos sobre Neira. Agregar { title, outlet, date, url }.
  press: [],
};
