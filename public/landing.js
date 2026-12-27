// Idioma: cambio instantáneo en la misma página (sin recargar), recordado en este navegador.
(() => {
  const T = {
    es: {
      brand: 'Neira Café Lab', navProducts: 'Productos', navStory: 'Historia', navContact: 'Contacto', appBtn: 'Entrar a Neira OS',
      heroTitle: 'Café de especialidad, tostado en Lima.', heroText: 'Granos y café molido de nuestras cafeterías, para llevar a casa.',
      heroCta: 'Ver productos', heroCta2: 'Nuestra historia',
      prodTitle: 'Productos', p1Name: 'Café de especialidad 1 kg (grano)', p1Desc: 'Tostado semanal, para espresso y filtro.',
      p2Name: 'Café molido 250 g', p2Desc: 'Molienda lista para tu cafetera.', p3Name: 'Filtro V60 (caja de 100)', p3Desc: 'Para preparar en casa como en la tienda.',
      soon: 'Próximamente',
      storyTitle: 'Neira Café Lab', storyText: 'Nacimos como cafetería y llevamos el mismo cuidado de cada tienda a tu casa.',
      f1Title: 'Envíos a domicilio', f1Text: 'Pronto disponible en Lima.', f2Title: 'Tostado semanal', f2Text: 'Café fresco en cada entrega.', f3Title: 'Atención', f3Text: 'Escríbenos para pedidos especiales.',
      footer: 'Tienda en línea en preparación',
    },
    en: {
      brand: 'Neira Café Lab', navProducts: 'Products', navStory: 'Story', navContact: 'Contact', appBtn: 'Enter Neira OS',
      heroTitle: 'Specialty coffee, roasted in Lima.', heroText: 'Beans and ground coffee from our cafés, to take home.',
      heroCta: 'See products', heroCta2: 'Our story',
      prodTitle: 'Products', p1Name: 'Specialty coffee 1 kg (whole bean)', p1Desc: 'Roasted weekly, for espresso and filter.',
      p2Name: 'Ground coffee 250 g', p2Desc: 'Ground and ready for your brewer.', p3Name: 'V60 filters (box of 100)', p3Desc: 'Brew at home the way we do in the café.',
      soon: 'Coming soon',
      storyTitle: 'Neira Café Lab', storyText: 'We started as a café and bring the same care from every store to your home.',
      f1Title: 'Home delivery', f1Text: 'Coming soon in Lima.', f2Title: 'Weekly roast', f2Text: 'Fresh coffee in every delivery.', f3Title: 'Support', f3Text: 'Write to us for special orders.',
      footer: 'Online store in preparation',
    },
  };

  function apply(lang) {
    const dict = T[lang] || T.es;
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const v = dict[el.dataset.i18n];
      if (v !== undefined) el.textContent = v;
    });
    document.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
    document.title = lang === 'en' ? 'Neira Café Lab' : 'Neira Café Lab';
  }

  // Por defecto español; solo cambia si la persona eligió EN antes en este navegador
  let lang = 'es';
  try { lang = localStorage.getItem('neira-lang') || 'es'; } catch (e) {}
  if (!T[lang]) lang = 'es';
  apply(lang);

  document.querySelector('.lang').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b) return;
    try { localStorage.setItem('neira-lang', b.dataset.lang); } catch (err) {}
    apply(b.dataset.lang);
  });
})();
