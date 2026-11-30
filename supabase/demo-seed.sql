-- Datos de ejemplo: contactos, oportunidades (eventos y ventas B2B), pedidos B2B y un pedido de insumos.
-- Todos los ids empiezan con 'demo-' para poder borrarlos después:
--   delete from order_items where order_id like 'demo-%';
--   delete from orders where id like 'demo-%';
--   delete from crm_opportunities where id like 'demo-%';
--   delete from crm_contacts where id like 'demo-%';
-- Se puede ejecutar varias veces sin duplicar (on conflict do nothing).

insert into crm_contacts (id, name, company, role_title, phone, email, source, tags, notes) values
  ('demo-c-marco', 'Marco Rivas', 'Feria Gastro Lima', 'Coordinador de stands', '+51 999 111 222', 'marco@gastrolima.example', 'evento', '{feria,demo}', 'Quiere café de especialidad para 6 stands.'),
  ('demo-c-rosa', 'Rosa Quispe', 'Cafetería Los Andes', 'Dueña', '+51 988 777 666', 'rosa@losandes.example', 'referido', '{cliente,demo}', 'Compra cada 2 semanas. Prefiere molido para espresso.'),
  ('demo-c-diego', 'Diego Ramírez', 'Hotel Miraflores Suites', 'Gerente de alimentos y bebidas', '+51 977 333 444', 'diego@hotelmiraflores.example', 'web', '{hotel,demo}', 'Evalúa proveedor para desayunos y eventos del salón.'),
  ('demo-c-carla', 'Carla Ponce', 'Lima Coffee Week', 'Productora', '+51 966 555 888', 'carla@limacoffeeweek.example', 'evento', '{evento,demo}', 'Necesita barra de café para 800 asistentes.')
on conflict (id) do nothing;

insert into crm_opportunities (id, title, contact_id, event_name, event_date, stage, estimated_value, probability, expected_close, next_action, next_action_date, notes) values
  ('demo-o-feria', 'Café para 6 stands en Feria Gastro Lima', 'demo-c-marco', 'Feria Gastro Lima', '2026-12-12', 'propuesta', 2400, 60, '2026-12-03', 'Confirmar cantidades por stand', '2026-11-28', 'Entrega en 2 partes: 3 y 3 stands.'),
  ('demo-o-hotel', 'Desayunos y eventos del Hotel Miraflores', 'demo-c-diego', 'Eventos del salón', null, 'negociacion', 3800, 40, '2026-12-10', 'Enviar propuesta de precios por volumen', '2026-12-01', 'Piden muestra de 3 cafés antes de decidir.'),
  ('demo-o-andes', 'Recompra quincenal Cafetería Los Andes', 'demo-c-rosa', '', null, 'ganado', 1300, 100, '2026-11-20', 'Programar siguiente pedido', '2026-12-05', 'Cliente recurrente.'),
  ('demo-o-coffeeweek', 'Barra de café para Lima Coffee Week', 'demo-c-carla', 'Lima Coffee Week', '2027-02-14', 'contactado', 9000, 25, '2027-01-15', 'Visita para ver el espacio', '2026-11-25', 'Evento grande: pedir cotización por 3 días.'),
  ('demo-o-catering', 'Catering para oficina (abril)', null, 'Evento corporativo', '2027-04-10', 'lead', 1500, 15, null, 'Llamar para entender el alcance', '2026-12-02', 'Lead entrante de la web.'),
  ('demo-o-perdido', 'Pedido para evento de universidad', null, 'Feria universitaria', '2026-11-18', 'perdido', 800, 0, null, '', null, 'Se fueron con otro proveedor por precio.')
on conflict (id) do nothing;

insert into orders (id, source, customer, store_id, contact_name, phone, address, status, delivery_date, delivery_window, assigned_to, notes, total, requested_by, created_by) values
  ('demo-p-andes', 'b2b', 'Cafetería Los Andes', null, 'Rosa Quispe', '+51 988 777 666', 'Av. Larco 123, Miraflores', 'preparando', '2026-12-01', '9:00–11:00', 'Diego', 'Pedido quincenal habitual.', 180, null, null),
  ('demo-p-feria', 'b2b', 'Feria Gastro Lima', null, 'Marco Rivas', '+51 999 111 222', 'Centro de Exposiciones, Jesús María', 'pendiente', '2026-12-02', '14:00–16:00', '', 'Primera entrega: 3 stands.', 510, null, null),
  ('demo-p-hotel', 'b2b', 'Hotel Miraflores Suites', null, 'Diego Ramírez', '+51 977 333 444', 'Av. Malecón 800, Miraflores', 'en_ruta', '2026-11-30', '7:00–8:30', 'Lucía', 'Entrega de muestras de café.', 100.5, null, null),
  ('demo-p-tienda', 'tienda', 'Tienda 01', 'tienda-01', 'Ana Barista', '', '', 'pendiente', '2026-12-01', '', '', 'Bajo stock de vasos.', 285, null, null)
on conflict (id) do nothing;

insert into order_items (id, order_id, product_id, product_name, qty, unit_price, line_total, seq) values
  ('demo-i-andes-1', 'demo-p-andes', null, 'Café de especialidad 1 kg (grano)', 2, 65, 130, 1),
  ('demo-i-andes-2', 'demo-p-andes', null, 'Filtro V60 (caja de 100)', 4, 12.5, 50, 2),
  ('demo-i-feria-1', 'demo-p-feria', null, 'Café de especialidad 250 g (molido)', 15, 22, 330, 1),
  ('demo-i-feria-2', 'demo-p-feria', null, 'Vasos 12 oz (paquete de 50)', 10, 18, 180, 2),
  ('demo-i-hotel-1', 'demo-p-hotel', null, 'Café de especialidad 250 g (molido)', 4, 22, 88, 1),
  ('demo-i-hotel-2', 'demo-p-hotel', null, 'Filtro V60 (caja de 100)', 1, 12.5, 12.5, 2),
  ('demo-i-tienda-1', 'demo-p-tienda', null, 'Vasos 12 oz (paquete de 50)', 5, 18, 90, 1),
  ('demo-i-tienda-2', 'demo-p-tienda', null, 'Café de especialidad 1 kg (grano)', 3, 65, 195, 2)
on conflict (id) do nothing;
