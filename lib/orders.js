// Pedidos unificados (B2B de comercial e insumos de tienda), catálogo y notificaciones.
import crypto from 'node:crypto';
import { query, tx } from './db.js';

const iso = (v) => (v instanceof Date ? v.toISOString() : v);

// ---------- Catálogo ----------
export async function listTypes() {
  return (await query('select * from product_types order by name')).map((r) => ({
    id: r.id, name: r.name, description: r.description, active: r.active,
  }));
}

export async function insertType(t) {
  await query('insert into product_types (id, name, description) values ($1, $2, $3)', [t.id, t.name, t.description]);
}

export async function listProducts() {
  return (await query(
    `select p.*, t.name as type_name from products p left join product_types t on t.id = p.type_id order by p.name`,
  )).map((r) => ({
    id: r.id, sku: r.sku, name: r.name, typeId: r.type_id, typeName: r.type_name,
    unit: r.unit, price: Number(r.price), active: r.active,
  }));
}

export async function insertProduct(p) {
  await query(
    'insert into products (id, sku, name, type_id, unit, price) values ($1, $2, $3, $4, $5, $6)',
    [p.id, p.sku, p.name, p.typeId, p.unit, p.price],
  );
}

const PRODUCT_COLS = { sku: 'sku', name: 'name', typeId: 'type_id', unit: 'unit', price: 'price', active: 'active' };

export async function updateProduct(id, patch) {
  const sets = [];
  const params = [];
  for (const [k, col] of Object.entries(PRODUCT_COLS)) {
    if (patch[k] !== undefined) {
      params.push(patch[k]);
      sets.push(`${col} = $${params.length}`);
    }
  }
  if (!sets.length) return;
  params.push(id);
  await query(`update products set ${sets.join(', ')} where id = $${params.length}`, params);
}

// ---------- Pedidos ----------
const mapOrderRow = (r, items) => ({
  id: r.id,
  source: r.source,
  customer: r.customer,
  storeId: r.store_id,
  contactName: r.contact_name,
  phone: r.phone,
  address: r.address,
  items,
  total: Number(r.total),
  status: r.status,
  deliveryDate: r.delivery_date,
  deliveryWindow: r.delivery_window,
  assignedTo: r.assigned_to,
  notes: r.notes,
  proof: r.proof || null,
  deliveredAt: iso(r.delivered_at),
  requestedBy: r.requested_by,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
});

const mapItem = (r) => ({
  id: r.id,
  productId: r.product_id,
  product: r.product_name,
  qty: r.qty,
  unitPrice: Number(r.unit_price),
  lineTotal: Number(r.line_total),
});

// Filtros: source, storeId, status (texto o lista), excludeStatus (lista), from/to (fecha de entrega)
export async function listOrders(f = {}) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (f.source) add('source = ?', f.source);
  if (f.storeId) add('store_id = ?', f.storeId);
  if (f.status) add('status = ?', f.status);
  if (f.excludeStatus?.length) add('not (status = any(?))', f.excludeStatus);
  if (f.from) add('delivery_date >= ?', f.from);
  if (f.to) add('delivery_date <= ?', f.to);
  const sql = `select * from orders ${where.length ? `where ${where.join(' and ')}` : ''}
    order by delivery_date nulls last, created_at`;
  const rows = await query(sql, params);
  if (!rows.length) return [];

  const items = await query('select * from order_items where order_id = any($1) order by order_id, seq', [rows.map((r) => r.id)]);
  const byOrder = new Map();
  for (const it of items) {
    if (!byOrder.has(it.order_id)) byOrder.set(it.order_id, []);
    byOrder.get(it.order_id).push(mapItem(it));
  }
  return rows.map((r) => mapOrderRow(r, byOrder.get(r.id) || []));
}

export async function getOrder(id) {
  const r = (await query('select * from orders where id = $1', [id]))[0];
  if (!r) return null;
  const items = (await query('select * from order_items where order_id = $1 order by seq', [id])).map(mapItem);
  return mapOrderRow(r, items);
}

function itemRows(orderId, items) {
  return items.map((it, i) => ({
    id: crypto.randomUUID(),
    orderId,
    productId: it.productId || null,
    product: it.product,
    qty: it.qty,
    unitPrice: it.unitPrice,
    lineTotal: Math.round(it.qty * it.unitPrice * 100) / 100,
    seq: i + 1,
  }));
}

export async function insertOrder(o) {
  await tx(async (q) => {
    await q(
      `insert into orders (id, source, customer, store_id, contact_name, phone, address, status,
         delivery_date, delivery_window, assigned_to, notes, total, requested_by, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [o.id, o.source, o.customer, o.storeId ?? null, o.contactName ?? '', o.phone ?? '', o.address ?? '',
        o.status ?? 'pendiente', o.deliveryDate ?? null, o.deliveryWindow ?? '', o.assignedTo ?? '',
        o.notes ?? '', o.total ?? 0, o.requestedBy ?? null, o.createdBy ?? null],
    );
    for (const row of itemRows(o.id, o.items || [])) {
      await q(
        `insert into order_items (id, order_id, product_id, product_name, qty, unit_price, line_total, seq)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [row.id, row.orderId, row.productId, row.product, row.qty, row.unitPrice, row.lineTotal, row.seq],
      );
    }
  });
}

const ORDER_COLS = {
  customer: 'customer', contactName: 'contact_name', phone: 'phone', address: 'address',
  deliveryDate: 'delivery_date', deliveryWindow: 'delivery_window', assignedTo: 'assigned_to',
  notes: 'notes', status: 'status', deliveredAt: 'delivered_at', total: 'total',
};

// Si patch.items viene, reemplaza las líneas del pedido
export async function updateOrder(id, patch) {
  await tx(async (q) => {
    const sets = [];
    const params = [];
    for (const [k, col] of Object.entries(ORDER_COLS)) {
      if (patch[k] !== undefined) {
        params.push(patch[k]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (patch.proof !== undefined) {
      params.push(JSON.stringify(patch.proof));
      sets.push(`proof = $${params.length}::jsonb`);
    }
    if (sets.length) {
      params.push(id);
      await q(`update orders set ${sets.join(', ')}, updated_at = now() where id = $${params.length}`, params);
    }
    if (patch.items !== undefined) {
      await q('delete from order_items where order_id = $1', [id]);
      for (const row of itemRows(id, patch.items)) {
        await q(
          `insert into order_items (id, order_id, product_id, product_name, qty, unit_price, line_total, seq)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [row.id, row.orderId, row.productId, row.product, row.qty, row.unitPrice, row.lineTotal, row.seq],
        );
      }
    }
  });
}

// ---------- Notificaciones ----------
const mapNotification = (r, userId) => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  orderId: r.order_id,
  audience: r.audience,
  createdAt: iso(r.created_at),
  read: (r.read_by || []).includes(userId),
});

export async function insertNotification(n) {
  await query(
    'insert into notifications (id, audience, kind, title, body, order_id) values ($1, $2, $3, $4, $5, $6)',
    [crypto.randomUUID(), n.audience, n.kind, n.title, n.body || '', n.orderId || null],
  );
}

// role admin ve todas; el resto, solo las dirigidas a su rol
export async function listNotifications(role, userId, limit = 50) {
  const rows = role === 'admin'
    ? await query('select * from notifications order by created_at desc limit $1', [limit])
    : await query('select * from notifications where $1 = any(audience) order by created_at desc limit $2', [role, limit]);
  return rows.map((r) => mapNotification(r, userId));
}

export async function markNotificationsRead(ids, userId) {
  if (!ids.length) return;
  await query(
    `update notifications set read_by = array_append(read_by, $1)
     where id = any($2) and not ($1 = any(read_by))`,
    [userId, ids],
  );
}
