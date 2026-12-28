// sync.js — moves orders between the two devices, no internet.
// Format v2: one small .zip (accepted by Android Bluetooth, Quick Share, USB)
// holding palace-sync.json (the orders as JSON) and images/<id> (photos).
// v1 plain .json files (with photos in base64) are still accepted.
// The package also lists every order this device holds, so the other device
// can mark its own orders as "copy on other device" (Backup 2).
import * as DB from './db.js';

const APP = 'palace-agenda';

function unb64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// list of [id, version] of every order this device holds
export function hasList() { return DB.q('SELECT id, updated_at FROM orders').map(o => [o.id, o.updated_at]); }
function confirmHas(list) {
  let n = 0;
  for (const pair of list || []) {
    if (!Array.isArray(pair)) continue;
    const local = DB.getOrder(String(pair[0]));
    if (local && Number(pair[1]) >= local.updated_at && local.peer_ver < local.updated_at) {
      DB.run('UPDATE orders SET peer_ver=? WHERE id=?', [local.updated_at, local.id]);
      n++;
    }
  }
  return n;
}
// after a direct exchange: the other device's full list, sent once it applied ours
export function applyHas(list) {
  const n = DB.tx(() => confirmHas(list));
  DB.touch();
  return n;
}

export function pendingCount() {
  return (DB.one('SELECT COUNT(*) AS n FROM orders WHERE peer_ver < updated_at')?.n) || 0;
}

export async function buildZip(all, device) {
  const rows = DB.q(all ? 'SELECT * FROM orders' : 'SELECT * FROM orders WHERE peer_ver < updated_at');
  // eslint-disable-next-line no-undef
  const zip = new JSZip();
  const orders = [];
  for (const o of rows) {
    const r = {};
    for (const c of DB.ORDER_COLS) r[c] = o[c];
    r.images = [];
    if (!o.deleted) {
      for (const i of await DB.images(o.id)) {
        r.images.push({ id: i.id, mime: i.mime });
        zip.file('images/' + i.id, i.data);
      }
    }
    orders.push(r);
  }
  const pkg = {
    app: APP, kind: 'sync', v: 2,
    from: { id: device.id, name: device.name },
    at: Date.now(),
    flavors: DB.flavors(),
    orders,
    has: hasList()
  };
  zip.file('palace-sync.json', JSON.stringify(pkg));
  zip.file('LEEME.txt', 'Pedidos de The Palace Agenda (El Palacio de la Hojuela).\nPara recibirlos: abre la app > Enviar / recibir > Recibir del otro equipo, y elige este archivo.\n');
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { blob, count: orders.length };
}

export function fileName(device) {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const safe = (device.name || 'equipo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'equipo';
  return `palace-pedidos-${safe}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`;
}

// Reads a received file (.zip v2 or .json v1) and applies it.
export async function importFile(blob, myId) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b) {
    let zip;
    // eslint-disable-next-line no-undef
    try { zip = await JSZip.loadAsync(buf); } catch (e) { throw new Error('bad'); }
    const j = zip.file('palace-sync.json');
    if (!j) throw new Error(zip.file('palace.sqlite') ? 'backup' : 'bad');
    let pkg;
    try { pkg = JSON.parse(await j.async('string')); } catch (e) { throw new Error('bad'); }
    return applyPackage(pkg, myId, async img => { const f = zip.file('images/' + img.id); return f ? f.async('uint8array') : null; });
  }
  let pkg;
  try { pkg = JSON.parse(new TextDecoder().decode(buf)); } catch (e) { throw new Error('bad'); }
  if (pkg && pkg.app === APP && pkg.kind === 'full') throw new Error('backup');
  return applyPackage(pkg, myId, async img => (img.data ? unb64(img.data) : null));
}

async function applyPackage(pkg, myId, loadImage) {
  if (!pkg || pkg.app !== APP || pkg.kind !== 'sync' || !Array.isArray(pkg.orders) || !Array.isArray(pkg.has)) throw new Error('bad');
  if (pkg.from && pkg.from.id && pkg.from.id === myId) throw new Error('self');
  // 1. decide what to take and load its photos (async, outside the transaction)
  const take = [];
  for (const o of pkg.orders) {
    if (!o || typeof o.id !== 'string' || !o.date || typeof o.updated_at !== 'number') continue;
    const local = DB.getOrder(o.id);
    if (!local || o.updated_at > local.updated_at) {
      const imgs = [];
      if (!o.deleted) {
        for (const im of o.images || []) {
          if (!im || !im.id) continue;
          const data = await loadImage(im);
          if (data && data.length) imgs.push({ id: String(im.id), mime: String(im.mime || 'image/jpeg'), data });
        }
      }
      take.push({ o, local, imgs });
    } else if (o.updated_at === local.updated_at) {
      take.push({ o, local, same: true });
    }
  }
  // 2. apply in one transaction
  let added = 0, updated = 0, deleted = 0, confirmed = 0;
  const touched = [], names = [];
  DB.tx(() => {
    for (const x of take) {
      if (x.same) { DB.run('UPDATE orders SET peer_ver=MAX(peer_ver,?) WHERE id=?', [x.o.updated_at, x.o.id]); continue; }
      const row = {};
      for (const c of DB.ORDER_COLS) row[c] = x.o[c];
      row.origin = x.local ? x.local.origin : (pkg.from && pkg.from.name) || 'peer';
      DB.importOrder(row);
      DB.run('UPDATE orders SET peer_ver=? WHERE id=?', [x.o.updated_at, x.o.id]);
      if (x.o.deleted) { if (x.local && !x.local.deleted) deleted++; }
      else if (x.local && !x.local.deleted) { updated++; names.push(x.o.name); }
      else { added++; names.push(x.o.name); }
      touched.push(x.o.id);
    }
    // the other device lists what it holds: confirm our copies there (Backup 2)
    confirmed = confirmHas(pkg.has);
    const have = new Set(DB.flavors());
    let pos = have.size;
    for (const f of pkg.flavors || []) {
      if (typeof f === 'string' && f.trim() && !have.has(f)) { DB.run('INSERT OR IGNORE INTO flavors(name,pos) VALUES(?,?)', [f, pos++]); have.add(f); }
    }
  });
  for (const x of take) if (!x.same) await DB.setImages(x.o.id, x.o.deleted ? [] : x.imgs);
  DB.touch();
  return { added, updated, deleted, confirmed, touched, names, from: (pkg.from && pkg.from.name) || '?' };
}
