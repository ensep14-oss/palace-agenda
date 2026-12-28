// backup.js — general backup (.zip), backup drives (USB 1, USB 2…), restore, CSV.
import * as DB from './db.js';
import * as FS from './storage.js';

export const supportsFolders = typeof window.showDirectoryPicker === 'function';
const KEEP_INTERNAL = 12;

const pad = n => String(n).padStart(2, '0');
export function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

// ---------- the zip ----------
export async function makeZip(settings) {
  await DB.flush();
  // eslint-disable-next-line no-undef
  const zip = new JSZip();
  zip.file('palace.sqlite', DB.exportBytes());
  const orders = DB.q('SELECT * FROM orders');
  const imgs = DB.imageMeta();
  zip.file('orders.json', JSON.stringify({
    app: 'palace-agenda', kind: 'full', v: 1, created: new Date().toISOString(),
    flavors: DB.flavors(), settings: { cur: settings.cur, rate: settings.rate, lang: settings.lang },
    orders, images: imgs
  }, null, 1));
  const od = zip.folder('orders');
  for (const o of orders) {
    const j = { ...o };
    delete j.json_ver; delete j.peer_ver;
    j.images = imgs.filter(i => i.order_id === o.id).map(i => ({ id: i.id, mime: i.mime, created_at: i.created_at }));
    od.file(o.id + '.json', JSON.stringify(j, null, 1));
  }
  const imd = zip.folder('images');
  for (const i of imgs) {
    const data = await FS.get('images/' + i.id);
    if (data) imd.file(i.id + (i.mime === 'image/png' ? '.png' : '.jpg'), data);
  }
  zip.file('LEEME.txt', 'Respaldo de The Palace Agenda - El Palacio de la Hojuela\n\npalace.sqlite: base de datos completa\norders.json: todos los pedidos en JSON\norders/: un archivo por pedido\nimages/: fotos de los pedidos\n\nPara restaurar: Respaldo > Restaurar desde un respaldo, y elige este .zip.\n');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

// ---------- units ----------
export async function addUnit(name) {
  const handle = await window.showDirectoryPicker({ id: 'palace-backup', mode: 'readwrite' });
  const id = 'u' + Date.now().toString(36);
  await FS.saveHandle(id, handle);
  return { id, name: name || handle.name };
}
export async function removeUnit(id) { await FS.delHandle(id); }

export async function permission(id, ask) {
  if (id === 'internal' || id === 'downloads') return 'granted';
  const h = await FS.getHandle(id);
  if (!h) return 'missing';
  try {
    let p = await h.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted' && ask) p = await h.requestPermission({ mode: 'readwrite' });
    return p;
  } catch (e) { return 'denied'; }
}

async function writeInternal(name, blob) {
  await FS.put('backups/' + name, blob);
  const all = (await FS.list('backups')).filter(n => n.endsWith('.zip')).sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_INTERNAL))) await FS.del('backups/' + old);
}
export async function internalCount() { return (await FS.list('backups')).filter(n => n.endsWith('.zip')).length; }

export function download(blob, name) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export async function share(blob, name, title, text) {
  try {
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share(text ? { files: [file], title, text } : { files: [file], title });
      return 'shared';
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return 'cancelled';
  }
  download(blob, name);
  return 'downloaded';
}

// Writes one backup to the chosen unit. Falls back to internal storage when
// the USB is unplugged or permission is missing, and logs the result.
export async function run({ unitId, unitName, auto, settings, fromClick }) {
  const name = 'palacio_respaldo_' + stamp() + '.zip';
  const blob = await makeZip(settings);
  let used = unitId, ok = 1, note = '';
  try {
    if (unitId === 'internal') await writeInternal(name, blob);
    else if (unitId === 'downloads') {
      if (auto) { await writeInternal(name, blob); used = 'internal'; note = 'auto-internal'; }
      else download(blob, name);
    } else {
      const perm = await permission(unitId, !!fromClick);
      if (perm !== 'granted') throw Object.assign(new Error('perm'), { code: 'perm' });
      const h = await FS.getHandle(unitId);
      const fh = await h.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(blob);
      await w.close();
    }
  } catch (e) {
    await writeInternal(name, blob);
    used = 'internal';
    ok = 0;
    note = e.code === 'perm' ? 'perm' : 'unavailable';
  }
  DB.run('INSERT INTO backup_log(at,unit,file,auto,ok,note) VALUES(?,?,?,?,?,?)', [Date.now(), used === unitId ? unitName : 'internal', name, auto ? 1 : 0, ok, note]);
  DB.run('DELETE FROM backup_log WHERE id NOT IN (SELECT id FROM backup_log ORDER BY id DESC LIMIT 30)');
  DB.touch();
  return { ok: !!ok, name, used, note, blob };
}

export function log() { return DB.q('SELECT * FROM backup_log ORDER BY id DESC LIMIT 10'); }

// ---------- restore ----------
// returns { db: Uint8Array, images: [{id, data}] }
export async function readBackup(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  // .sqlite file directly
  if (buf.length > 16 && String.fromCharCode(...buf.subarray(0, 15)) === 'SQLite format 3') return { db: buf, images: [] };
  // eslint-disable-next-line no-undef
  const zip = await JSZip.loadAsync(buf);
  const f = zip.file('palace.sqlite');
  if (!f) throw new Error('nodb');
  const images = [];
  for (const name of Object.keys(zip.files)) {
    const m = /^images\/([^/]+?)\.(jpg|jpeg|png)$/i.exec(name);
    if (m && !zip.files[name].dir) images.push({ id: m[1], data: await zip.files[name].async('uint8array') });
  }
  return { db: await f.async('uint8array'), images };
}
export async function restoreImages(images) { for (const i of images) await FS.put('images/' + i.id, i.data); }

// ---------- CSV for Excel ----------
export function csv(rows, labels, money) {
  const esc = v => {
    const s = String(v == null ? '' : v);
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = ['sep=;', labels.join(';')];
  for (const o of rows) {
    lines.push([o.date, o.time, o.name, o.phone, o.type, o.size, o.flavor, o.deco, o.addr, money(o.price), money(o.dep), money(o.price - o.dep), o.statusLabel, o.notes].map(esc).join(';'));
  }
  return new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}
