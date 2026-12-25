// db.js — SQLite (sql.js) database kept on the device.
// The database file is written to two alternating slots (A/B) and a small
// meta file points at the last good one, so a crash mid-write never loses data.
// Every order is also written as its own JSON file (Backup 1).
import * as FS from './storage.js';

let SQL = null;
let db = null;
let slot = 'a';
let dirty = false;
let timer = null;
let chain = Promise.resolve();
export let recovered = 0;     // orders rebuilt from JSON files on start

const SCHEMA = `
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', type TEXT DEFAULT '',
  size TEXT DEFAULT '', flavor TEXT DEFAULT '', deco TEXT DEFAULT '', date TEXT NOT NULL,
  time TEXT DEFAULT '', addr TEXT DEFAULT '', price REAL DEFAULT 0, dep REAL DEFAULT 0,
  status TEXT DEFAULT 'pending', notes TEXT DEFAULT '', created_at INTEGER, updated_at INTEGER,
  deleted INTEGER DEFAULT 0, peer_ver INTEGER DEFAULT 0, json_ver INTEGER DEFAULT 0, origin TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_orders_date ON orders(date);
CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY, order_id TEXT NOT NULL, mime TEXT, data BLOB, created_at INTEGER);
CREATE INDEX IF NOT EXISTS ix_images_order ON images(order_id);
CREATE TABLE IF NOT EXISTS flavors(name TEXT PRIMARY KEY, pos INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS backup_log(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, unit TEXT, file TEXT, auto INTEGER, ok INTEGER, note TEXT);
`;
export const ORDER_COLS = ['id', 'name', 'phone', 'type', 'size', 'flavor', 'deco', 'date', 'time', 'addr', 'price', 'dep', 'status', 'notes', 'created_at', 'updated_at', 'deleted', 'origin'];
const DEFAULT_FLAVORS = ['Tres leches', 'Vainilla', 'Chocolate', 'Arequipe', 'Naranja', 'Frutos rojos', 'Maracuyá', 'Mora'];

function tryOpen(bytes) {
  try {
    const d = new SQL.Database(bytes);
    const r = d.exec('PRAGMA quick_check');
    if (r[0] && r[0].values[0][0] === 'ok') return d;
    d.close();
  } catch (e) { /* bad file */ }
  return null;
}

export async function open() {
  await FS.init();
  // eslint-disable-next-line no-undef
  SQL = await initSqlJs({ locateFile: f => 'vendor/' + f });
  let meta = null;
  try { meta = JSON.parse(await FS.get('db-meta.json', 'text') || 'null'); } catch (e) { meta = null; }
  const tryOrder = meta && meta.slot === 'b' ? ['b', 'a'] : ['a', 'b'];
  for (const s of tryOrder) {
    const bytes = await FS.get('db-' + s + '.sqlite');
    if (!bytes || !bytes.length) continue;
    const d = tryOpen(bytes);
    if (d) { db = d; slot = s; break; }
  }
  const fresh = !db;
  if (!db) db = new SQL.Database();
  db.exec(SCHEMA);
  if (fresh) {
    // No usable database: rebuild from the per-order JSON files if they exist.
    recovered = await rebuildFromFiles();
    if (!one('SELECT name FROM flavors LIMIT 1')) {
      DEFAULT_FLAVORS.forEach((f, i) => run('INSERT OR IGNORE INTO flavors(name,pos) VALUES(?,?)', [f, i]));
    }
    touch();
    await flush();
  }
}

async function rebuildFromFiles() {
  const names = await FS.list('orders');
  let n = 0;
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      const o = JSON.parse(await FS.get('orders/' + name, 'text'));
      if (!o || !o.id || !o.date) continue;
      upsertRow(o);
      run('UPDATE orders SET json_ver=updated_at WHERE id=?', [o.id]);
      for (const im of o.images || []) {
        const bytes = await FS.get('images/' + im.id);
        if (bytes) run('INSERT OR REPLACE INTO images(id,order_id,mime,data,created_at) VALUES(?,?,?,NULL,?)', [im.id, o.id, im.mime || 'image/jpeg', im.created_at || Date.now()]);
      }
      for (const f of o.flavorList || []) run('INSERT OR IGNORE INTO flavors(name,pos) VALUES(?,?)', [f, 99]);
      n++;
    } catch (e) { /* skip broken file */ }
  }
  return n;
}

// ---------- low level ----------
export function q(sql, params = []) {
  const st = db.prepare(sql);
  const out = [];
  try {
    st.bind(params);
    while (st.step()) out.push(st.getAsObject());
  } finally { st.free(); }
  return out;
}
export function one(sql, params = []) { return q(sql, params)[0] || null; }
export function run(sql, params = []) { db.run(sql, params); }
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function touch() {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(() => { flush(); }, 400);
}
async function doFlush() {
  if (!dirty) return;
  dirty = false;
  const bytes = db.export();
  const next = slot === 'a' ? 'b' : 'a';
  await FS.put('db-' + next + '.sqlite', bytes);
  await FS.put('db-meta.json', JSON.stringify({ slot: next, at: Date.now() }));
  slot = next;
}
export function flush() {
  clearTimeout(timer);
  chain = chain.then(doFlush).catch(e => { dirty = true; console.error('save failed', e); });
  return chain;
}
export function exportBytes() { return db.export(); }

export async function replaceWith(bytes) {
  const d = tryOpen(bytes);
  if (!d) throw new Error('invalid');
  d.exec(SCHEMA);
  db.close();
  db = d;
  dirty = true;
  await flush();
  // rewrite Backup 1 files so they match the restored data, drop stale ones
  const ids = new Set(q('SELECT id FROM orders').map(r => r.id));
  for (const name of await FS.list('orders')) if (name.endsWith('.json') && !ids.has(name.slice(0, -5))) await FS.del('orders/' + name);
  for (const id of ids) await writeOrderFile(id);
}
export function validBytes(bytes) { const d = tryOpen(bytes); if (d) { d.close(); return true; } return false; }

// ---------- settings ----------
export function getSetting(key, def) {
  const r = one('SELECT value FROM settings WHERE key=?', [key]);
  if (!r) return def;
  try { return JSON.parse(r.value); } catch (e) { return def; }
}
export function setSetting(key, value) {
  run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)', [key, JSON.stringify(value)]);
  touch();
}

// ---------- flavors ----------
export function flavors() { return q('SELECT name FROM flavors ORDER BY pos, name').map(r => r.name); }
export function setFlavors(list) {
  tx(() => {
    run('DELETE FROM flavors');
    list.forEach((f, i) => run('INSERT OR IGNORE INTO flavors(name,pos) VALUES(?,?)', [f, i]));
  });
  touch();
}

// ---------- orders ----------
function upsertRow(o) {
  const vals = ORDER_COLS.map(c => {
    const v = o[c];
    if (c === 'price' || c === 'dep') return Number(v) || 0;
    if (c === 'deleted') return v ? 1 : 0;
    if (c === 'created_at' || c === 'updated_at') return Number(v) || Date.now();
    return v == null ? '' : String(v);
  });
  run(`INSERT INTO orders(${ORDER_COLS.join(',')}) VALUES(${ORDER_COLS.map(() => '?').join(',')})
       ON CONFLICT(id) DO UPDATE SET ${ORDER_COLS.filter(c => c !== 'id').map(c => c + '=excluded.' + c).join(',')}`, vals);
}
export function getOrder(id) { return one('SELECT * FROM orders WHERE id=?', [id]); }

export function saveOrder(o) {
  const now = Date.now();
  const old = o.id ? getOrder(o.id) : null;
  const row = { ...o, id: o.id || uid(), created_at: old ? old.created_at : now, updated_at: Math.max(now, old ? old.updated_at + 1 : 0), deleted: 0, origin: old ? old.origin : (o.origin || '') };
  upsertRow(row);
  touch();
  return row.id;
}
export async function deleteOrder(id) {
  const old = getOrder(id);
  if (!old) return;
  run('UPDATE orders SET deleted=1, updated_at=? WHERE id=?', [Math.max(Date.now(), old.updated_at + 1), id]);
  touch();
  await setImages(id, []);
}
export function importOrder(o) { upsertRow(o); touch(); }

// Backup 1: one JSON file per order (plus its pictures as files)
export async function writeOrderFile(id) {
  const o = getOrder(id);
  if (!o) return;
  const imgs = q('SELECT id, mime, created_at FROM images WHERE order_id=?', [id]);
  const json = { ...o };
  delete json.json_ver; delete json.peer_ver;
  json.images = imgs.map(i => ({ id: i.id, mime: i.mime, created_at: i.created_at }));
  json.flavorList = o.flavor ? [o.flavor] : [];
  await FS.put('orders/' + id + '.json', JSON.stringify(json, null, 1));
  run('UPDATE orders SET json_ver=? WHERE id=?', [o.updated_at, id]);
  touch();
}

// ---------- images ----------
// Pictures live as their own files (images/<id>); the table keeps only their list,
// so the database stays small and quick to save.
export async function images(orderId) {
  const out = [];
  for (const r of q('SELECT id, mime, data FROM images WHERE order_id=? ORDER BY created_at', [orderId])) {
    let data = await FS.get('images/' + r.id);
    if (!data && r.data && r.data.length) data = r.data;
    if (data) out.push({ id: r.id, mime: r.mime || 'image/jpeg', data });
  }
  return out;
}
export function imageMeta() { return q('SELECT id, order_id, mime, created_at FROM images'); }
export async function setImages(orderId, list) {
  // list: [{id, mime, data}] — replaces the order's whole picture set
  const keep = new Set(list.map(i => i.id));
  for (const r of q('SELECT id FROM images WHERE order_id=?', [orderId])) {
    if (!keep.has(r.id)) { run('DELETE FROM images WHERE id=?', [r.id]); await FS.del('images/' + r.id); }
  }
  for (const i of list) {
    if (!one('SELECT id FROM images WHERE id=?', [i.id])) {
      await FS.put('images/' + i.id, i.data);
      run('INSERT INTO images(id,order_id,mime,data,created_at) VALUES(?,?,?,NULL,?)', [i.id, orderId, i.mime || 'image/jpeg', Date.now()]);
    }
  }
  touch();
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
