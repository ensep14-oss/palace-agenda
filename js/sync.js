// sync.js — moves orders between the two devices as one small JSON file.
// The file travels by Bluetooth / Quick Share (Wi‑Fi Direct) / USB, no internet.
// It also carries the list of orders this device already holds, so the
// other device can mark its own orders as "copy on other device" (Backup 2).
import * as DB from './db.js';

const APP = 'palace-agenda';

function b64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
function unb64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function pendingCount() {
  return (DB.one('SELECT COUNT(*) AS n FROM orders WHERE peer_ver < updated_at')?.n) || 0;
}

export async function buildPackage(all, device) {
  const rows = DB.q(all ? 'SELECT * FROM orders' : 'SELECT * FROM orders WHERE peer_ver < updated_at');
  const orders = [];
  for (const o of rows) {
    const r = {};
    for (const c of DB.ORDER_COLS) r[c] = o[c];
    r.images = o.deleted ? [] : (await DB.images(o.id)).map(i => ({ id: i.id, mime: i.mime, data: b64(i.data) }));
    orders.push(r);
  }
  const has = DB.q('SELECT id, updated_at FROM orders').map(o => [o.id, o.updated_at]);
  return {
    app: APP, kind: 'sync', v: 1,
    from: { id: device.id, name: device.name },
    at: Date.now(),
    flavors: DB.flavors(),
    orders, has
  };
}

export function fileName(device) {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const safe = (device.name || 'equipo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'equipo';
  return `palace-sync-${safe}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

// Applies a package from the other device. Returns counts and the ids touched.
export async function importPackage(text, myId) {
  let pkg;
  try { pkg = JSON.parse(text); } catch (e) { throw new Error('bad'); }
  if (!pkg || pkg.app !== APP || pkg.kind !== 'sync' || !Array.isArray(pkg.orders) || !Array.isArray(pkg.has)) throw new Error('bad');
  if (pkg.from && pkg.from.id && pkg.from.id === myId) throw new Error('self');
  let added = 0, updated = 0, confirmed = 0;
  const touched = [];
  const imageJobs = [];
  DB.tx(() => {
    for (const o of pkg.orders) {
      if (!o || typeof o.id !== 'string' || !o.date || typeof o.updated_at !== 'number') continue;
      const local = DB.getOrder(o.id);
      if (!local || o.updated_at > local.updated_at) {
        const row = {};
        for (const c of DB.ORDER_COLS) row[c] = o[c];
        row.origin = local ? local.origin : (pkg.from && pkg.from.name) || 'peer';
        DB.importOrder(row);
        DB.run('UPDATE orders SET peer_ver=? WHERE id=?', [o.updated_at, o.id]);
        const imgs = (o.images || []).filter(i => i && i.id && i.data).map(i => ({ id: String(i.id), mime: String(i.mime || 'image/jpeg'), data: unb64(i.data) }));
        imageJobs.push([o.id, o.deleted ? [] : imgs]);
        if (local) updated++; else if (!o.deleted) added++;
        touched.push(o.id);
      } else if (o.updated_at === local.updated_at) {
        DB.run('UPDATE orders SET peer_ver=MAX(peer_ver,?) WHERE id=?', [o.updated_at, o.id]);
      }
    }
    // The other device lists what it holds: confirm our copies there (Backup 2)
    for (const pair of pkg.has) {
      if (!Array.isArray(pair)) continue;
      const [id, ver] = pair;
      const local = DB.getOrder(String(id));
      if (local && Number(ver) >= local.updated_at && local.peer_ver < local.updated_at) {
        DB.run('UPDATE orders SET peer_ver=? WHERE id=?', [local.updated_at, local.id]);
        confirmed++;
      }
    }
    const have = new Set(DB.flavors());
    let pos = have.size;
    for (const f of pkg.flavors || []) {
      if (typeof f === 'string' && f.trim() && !have.has(f)) { DB.run('INSERT OR IGNORE INTO flavors(name,pos) VALUES(?,?)', [f, pos++]); have.add(f); }
    }
  });
  for (const [id, imgs] of imageJobs) await DB.setImages(id, imgs);
  DB.touch();
  return { added, updated, confirmed, touched, from: (pkg.from && pkg.from.name) || '?' };
}
