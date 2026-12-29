// Documentos municipales por tienda: estado, vencimientos y alertas.
import crypto from 'node:crypto';
import { query } from './db.js';

const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

export async function listDocTypes() {
  return (await query('select * from municipal_doc_types where active order by position, name')).map((r) => ({
    id: r.id, name: r.name, expires: r.expires, alertDays: r.alert_days,
  }));
}

// Crea los documentos vacíos de una tienda (al crearla o al arrancar)
export async function ensureStoreDocuments(storeId) {
  const types = await query('select id from municipal_doc_types where active');
  for (const t of types) {
    await query(
      `insert into store_documents (id, store_id, doc_type_id) values ($1, $2, $3) on conflict (store_id, doc_type_id) do nothing`,
      [crypto.randomUUID(), storeId, t.id],
    );
  }
}

// Estado según la fecha de hoy (hora de Lima)
export function docStatus(doc, today) {
  if (!doc.fileName && !doc.expiresOn) return { code: 'sin_documento', label: 'Sin documento', days: null };
  if (!doc.expires) return { code: 'vigente', label: 'No vence', days: null };
  if (!doc.expiresOn) return { code: 'sin_fecha', label: 'Falta fecha de vencimiento', days: null };
  const days = Math.round((new Date(`${doc.expiresOn}T12:00:00Z`) - new Date(`${today}T12:00:00Z`)) / 86400000);
  if (days < 0) return { code: 'vencido', label: `Vencido hace ${-days} día(s)`, days };
  if (days <= doc.alertDays) return { code: 'por_vencer', label: `Vence en ${days} día(s)`, days };
  return { code: 'vigente', label: `Vigente · vence en ${days} día(s)`, days };
}

export async function storeDocuments(storeId, today) {
  const rows = await query(
    `select d.*, t.name as type_name, t.expires, t.alert_days from store_documents d
     join municipal_doc_types t on t.id = d.doc_type_id
     where d.store_id = $1 and t.active order by t.position, t.name`,
    [storeId],
  );
  return rows.map((r) => {
    const doc = {
      id: r.id, typeId: r.doc_type_id, typeName: r.type_name, expires: r.expires, alertDays: r.alert_days,
      number: r.number, issuer: r.issuer, issuedOn: iso(r.issued_on), expiresOn: iso(r.expires_on),
      fileName: r.file_name, hasFile: !!r.file_path, version: r.version, updatedBy: r.updated_by_name, updatedAt: r.updated_at,
    };
    return { ...doc, status: docStatus(doc, today) };
  });
}

// Resumen de todas las tiendas: cuántos documentos están bien y cuáles hay que atender
export async function documentsSummary(today) {
  const rows = await query(
    `select d.*, t.name as type_name, t.expires, t.alert_days, s.name as store_name from store_documents d
     join municipal_doc_types t on t.id = d.doc_type_id join stores s on s.id = d.store_id
     where t.active order by s.name, t.position`,
  );
  return rows.map((r) => {
    const doc = {
      id: r.id, storeId: r.store_id, storeName: r.store_name, typeId: r.doc_type_id, typeName: r.type_name,
      expires: r.expires, alertDays: r.alert_days, expiresOn: iso(r.expires_on), fileName: r.file_name,
    };
    return { ...doc, status: docStatus(doc, today) };
  });
}

// Renovar: deja la versión anterior en el historial y guarda la nueva (solo admin, desde la app)
export async function renewDocument(doc, { number, issuer, issuedOn, expiresOn, filePath, fileName, byName }) {
  const version = (doc.version || 0) + 1;
  await query(
    `insert into store_document_versions (id, store_document_id, version, number, issued_on, expires_on, file_path, file_name, renewed_by_name)
     select $1, id, version, number, issued_on, expires_on, file_path, file_name, updated_by_name from store_documents where id = $2 and version > 0`,
    [crypto.randomUUID(), doc.id],
  );
  await query(
    `update store_documents set number = $2, issuer = $3, issued_on = $4, expires_on = $5, file_path = coalesce($6, file_path),
       file_name = coalesce($7, file_name), version = $8, updated_by_name = $9, updated_at = now() where id = $1`,
    [doc.id, number, issuer, issuedOn || null, expiresOn || null, filePath || null, fileName || null, version, byName],
  );
  return version;
}

export async function getStoreDocument(id) {
  const [r] = await query('select * from store_documents where id = $1', [id]);
  return r || null;
}
