// storage.js — small file store kept on the device.
// Uses the browser's private file system (OPFS); falls back to IndexedDB
// when OPFS writing is not available. Also keeps folder handles (USB units).

let mode = null;       // 'opfs' | 'idb'
let root = null;       // OPFS root directory handle
let idbP = null;       // IndexedDB promise

function idb() {
  if (!idbP) {
    idbP = new Promise((res, rej) => {
      const r = indexedDB.open('palace-agenda', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('files');
        r.result.createObjectStore('handles');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return idbP;
}
async function idbReq(store, how, fn) {
  const d = await idb();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, how);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

async function dirFor(path, create) {
  const parts = path.split('/').filter(Boolean);
  const name = parts.pop();
  let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return [d, name];
}

function toBlob(data) {
  if (data instanceof Blob) return data;
  if (typeof data === 'string') return new Blob([data], { type: 'text/plain' });
  return new Blob([data]);
}

export async function init() {
  if (mode) return mode;
  try {
    if (navigator.storage && navigator.storage.getDirectory) {
      root = await navigator.storage.getDirectory();
      const [d, n] = await dirFor('.probe', true);
      const fh = await d.getFileHandle(n, { create: true });
      const w = await fh.createWritable();
      await w.write('ok');
      await w.close();
      mode = 'opfs';
      return mode;
    }
  } catch (e) { /* fall through to IndexedDB */ }
  await idb();
  mode = 'idb';
  return mode;
}

export function kind() { return mode; }

export async function put(path, data) {
  if (mode === 'opfs') {
    const [d, n] = await dirFor(path, true);
    const fh = await d.getFileHandle(n, { create: true });
    const w = await fh.createWritable();
    await w.write(toBlob(data));
    await w.close();
  } else {
    const blob = toBlob(data);
    await idbReq('files', 'readwrite', s => s.put(blob, path));
  }
}

// as: 'bytes' (Uint8Array) | 'text' | 'blob'
export async function get(path, as = 'bytes') {
  let blob = null;
  try {
    if (mode === 'opfs') {
      const [d, n] = await dirFor(path, false);
      blob = await (await d.getFileHandle(n)).getFile();
    } else {
      blob = await idbReq('files', 'readonly', s => s.get(path));
    }
  } catch (e) { return null; }
  if (!blob) return null;
  if (as === 'blob') return blob;
  if (as === 'text') return blob.text();
  return new Uint8Array(await blob.arrayBuffer());
}

export async function del(path) {
  try {
    if (mode === 'opfs') {
      const [d, n] = await dirFor(path, false);
      await d.removeEntry(n);
    } else {
      await idbReq('files', 'readwrite', s => s.delete(path));
    }
  } catch (e) { /* already gone */ }
}

// names of files directly inside dir (no trailing slash)
export async function list(dir) {
  const out = [];
  try {
    if (mode === 'opfs') {
      const [d, n] = await dirFor(dir + '/x', false);
      void n;
      for await (const [name, h] of d.entries()) if (h.kind === 'file') out.push(name);
    } else {
      const keys = await idbReq('files', 'readonly', s => s.getAllKeys());
      const pre = dir + '/';
      for (const k of keys || []) if (k.startsWith(pre) && !k.slice(pre.length).includes('/')) out.push(k.slice(pre.length));
    }
  } catch (e) { /* empty */ }
  return out.sort();
}

// ---- folder handles for backup units (USB 1, USB 2...) ----
export async function saveHandle(id, value) { await idbReq('handles', 'readwrite', s => s.put(value, id)); }
export async function getHandle(id) { try { return await idbReq('handles', 'readonly', s => s.get(id)); } catch (e) { return null; } }
export async function delHandle(id) { await idbReq('handles', 'readwrite', s => s.delete(id)); }
