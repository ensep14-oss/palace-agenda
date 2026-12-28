// p2p.js — direct connection between the two devices, inside the app.
// The devices meet on the same local network (Wi‑Fi router or a hotspot made by
// one of the devices, over Wi‑Fi or Bluetooth tethering; no internet needed).
// They introduce themselves by scanning each other's QR code (WebRTC offer and
// answer), then talk over an encrypted data channel.

const PREFIX = 'PAL1:';
const CHUNK = 16 * 1024;

function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function pipe(bytes, Stream) {
  const s = new Blob([bytes]).stream().pipeThrough(new Stream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
// The QR code carries only what the other side needs (ICE user/password,
// DTLS fingerprint, setup role and local UDP addresses); the full SDP is
// rebuilt from a fixed template. This keeps the code small and easy to scan.
const SEP = '|';
function hexToB64(hex) { return b64url(new Uint8Array(hex.split(':').map(h => parseInt(h, 16)))); }
function b64ToHex(b) { return [...unb64url(b)].map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(':'); }
function compact(sdp) {
  const get = re => { const m = sdp.match(re); return m ? m[1].trim() : ''; };
  const cands = [];
  for (const line of sdp.split(/\r?\n/)) {
    const m = /^a=candidate:\S+ (\d) (udp) \d+ (\S+) (\d+) typ (host|srflx|prflx)/i.exec(line);
    if (m && m[1] === '1' && !cands.includes(m[3] + '_' + m[4])) cands.push(m[3] + '_' + m[4]);
  }
  return { u: get(/a=ice-ufrag:(.+)/), p: get(/a=ice-pwd:(.+)/), f: hexToB64(get(/a=fingerprint:sha-256 (.+)/)), s: get(/a=setup:(.+)/), c: cands.slice(0, 6) };
}
function rebuild(x) {
  const L = ['v=0', 'o=- ' + Date.now() + ' 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0'];
  x.c.forEach((c, i) => {
    const k = c.lastIndexOf('_');
    L.push(`a=candidate:${i + 1} 1 udp ${2122260223 - i * 10} ${c.slice(0, k)} ${c.slice(k + 1)} typ host generation 0`);
  });
  L.push('a=ice-ufrag:' + x.u, 'a=ice-pwd:' + x.p, 'a=fingerprint:sha-256 ' + b64ToHex(x.f), 'a=setup:' + x.s,
    'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144');
  return L.join('\r\n') + '\r\n';
}
async function pack(obj) {
  const x = compact(obj.sdp);
  if (!x.u || !x.p || !x.f || !x.s) throw new Error('sdp');
  const name = encodeURIComponent(String(obj.n || '').slice(0, 24));
  const f = [obj.k, String(obj.id || '').slice(0, 8), name, x.u, x.p, x.f, x.s, x.c.join(',')];
  if (obj.to) f.push(String(obj.to).slice(0, 8));
  return PREFIX + 'c' + f.join(SEP);
}
export async function unpack(text) {
  if (typeof text !== 'string' || !text.startsWith(PREFIX)) throw new Error('notcode');
  const mode = text[PREFIX.length], body = text.slice(PREFIX.length + 1);
  if (mode === 'c') {
    const f = body.split(SEP);
    if ((f.length !== 8 && f.length !== 9) || !['o', 'a', 'q'].includes(f[0])) throw new Error('notcode');
    let n = '';
    try { n = decodeURIComponent(f[2]); } catch (e) { n = ''; }
    return { k: f[0], id: f[1], n, to: f[8] || '', sdp: rebuild({ u: f[3], p: f[4], f: f[5], s: f[6], c: f[7] ? f[7].split(',') : [] }) };
  }
  if (mode === 'z' || mode === 'j') {
    let bytes = unb64url(body);
    if (mode === 'z') bytes = await pipe(bytes, DecompressionStream);
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  throw new Error('notcode');
}
export const isCode = text => typeof text === 'string' && text.startsWith(PREFIX);
const short = id => String(id || '').slice(0, 8);

function gathered(pc, ms = 4000) {
  return new Promise(res => {
    if (pc.iceGatheringState === 'complete') return res();
    const tm = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(tm); res(); } });
  });
}
function newPc(cert) { return new RTCPeerConnection(cert ? { iceServers: [], certificates: [cert] } : { iceServers: [] }); }
export const supported = () => typeof RTCPeerConnection === 'function';
export const shortId = short;

// ---- device identity kept between connections (for one-scan reconnect) ----
// A permanent DTLS certificate and fixed ICE user/password: a paired device
// that knows them can rebuild this device's answer without scanning it.
export async function certificate(load, save) {
  let c = null;
  try { c = await load(); } catch (e) { c = null; }
  if (!c || !c.expires || c.expires < Date.now() + 86400000) {
    c = await RTCPeerConnection.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256', expires: 360 * 86400000 });
    try { await save(c); } catch (e) { /* kept for this session only */ }
  }
  return c;
}
export function fingerprint(cert) {
  const f = (cert.getFingerprints() || []).find(x => x.algorithm === 'sha-256');
  return f ? hexToB64(f.value.toUpperCase()) : '';
}
export function newCreds() {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const r = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => A[x % A.length]).join('');
  return { u: r(8), p: r(24) };
}
function mungeCreds(sdp, creds) {
  return sdp.replace(/a=ice-ufrag:.*\r?\n/g, 'a=ice-ufrag:' + creds.u + '\r\n').replace(/a=ice-pwd:.*\r?\n/g, 'a=ice-pwd:' + creds.p + '\r\n');
}

// Device that starts. With `peer` (a paired device) the code is a one-scan
// code: the answer is rebuilt here from the pairing data and the other device
// connects as soon as it scans. Without it, the other device's reply is scanned.
export async function host(me, cert, peer) {
  const pc = newPc(cert);
  const dc = pc.createDataChannel('palace', { ordered: true });
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  if (peer) {
    await pc.setRemoteDescription({ type: 'answer', sdp: rebuild({ u: peer.u, p: peer.p, f: peer.fp, s: 'active', c: [] }) });
    const code = await pack({ k: 'q', sdp: pc.localDescription.sdp, id: me.id, n: me.name, to: peer.id });
    return { pc, code, channel: Promise.resolve(dc), quick: true };
  }
  const code = await pack({ k: 'o', sdp: pc.localDescription.sdp, id: me.id, n: me.name });
  return {
    pc, code, channel: Promise.resolve(dc), quick: false,
    async accept(text) {
      const a = await unpack(text);
      if (a.k === 'o' || a.k === 'q') throw new Error(a.id === short(me.id) ? 'self' : 'bothHost');
      if (a.k !== 'a' || !a.sdp) throw new Error('notcode');
      await pc.setRemoteDescription({ type: 'answer', sdp: a.sdp });
      return { id: a.id, name: a.n };
    }
  };
}

// Device that scans. Always answers with its permanent certificate and fixed
// credentials, so the other device can reconnect with one scan next time.
export async function join(text, me, cert, creds) {
  const o = await unpack(text);
  if (o.k === 'a') throw new Error('isAnswer');
  if (o.k !== 'o' && o.k !== 'q') throw new Error('notcode');
  if (o.id === short(me.id)) throw new Error('self');
  if (o.k === 'q' && o.to !== short(me.id)) throw Object.assign(new Error('notForMe'), { peerName: o.n });
  const pc = newPc(cert);
  const channel = new Promise(res => { pc.ondatachannel = e => res(e.channel); });
  await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
  const ans = await pc.createAnswer();
  await pc.setLocalDescription({ type: 'answer', sdp: mungeCreds(ans.sdp, creds) });
  await gathered(pc);
  const quick = o.k === 'q';
  const code = quick ? '' : await pack({ k: 'a', sdp: pc.localDescription.sdp, id: me.id, n: me.name });
  return { pc, code, channel, quick, peer: { id: o.id, name: o.n } };
}

export function opened(dc, ms) {
  return new Promise((res, rej) => {
    if (dc.readyState === 'open') return res(dc);
    const tm = setTimeout(() => rej(new Error('timeout')), ms);
    dc.addEventListener('open', () => { clearTimeout(tm); res(dc); }, { once: true });
    dc.addEventListener('close', () => { clearTimeout(tm); rej(new Error('closed')); }, { once: true });
  });
}

// A connection that stays open. Both sides push their new/changed orders
// whenever something changes; the receiver answers with its list (copy 2).
// hooks: makePackage() → {blob, count}, receivePackage(Blob) → result,
//        hasList(), applyHas(list) → n, pairInfo() → object,
//        onEvent(type, data): pair | progress | received | confirmed | synced | closed
export class Session {
  constructor(dc, hooks) {
    this.dc = dc; this.h = hooks;
    this.closed = false; this.sending = false; this.again = false;
    this.lastSeen = Date.now(); this.inQ = Promise.resolve();
    this.got = []; this.gotBytes = 0; this.gotTotal = 0;
    this.first = { received: null, confirmed: 0, sentCount: 0, gotFirst: false, firstHas: false, pushed: false, done: false };
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = 256 * 1024;
    dc.onmessage = ev => this.onMessage(ev);
    dc.onclose = () => this.close('closed', true);
    dc.onerror = () => this.close('error', true);
  }
  start() {
    this.hb = setInterval(() => {
      if (Date.now() - this.lastSeen > 35000) this.close('timeout');
      else this.ctl({ t: 'ping' });
    }, 10000);
    this.ctl({ t: 'pair', ...this.h.pairInfo() });
    this.push(true);
  }
  ctl(o) { if (!this.closed && this.dc.readyState === 'open') this.dc.send(JSON.stringify(o)); }
  waitLow() {
    return new Promise(r => {
      if (this.dc.bufferedAmount <= this.dc.bufferedAmountLowThreshold) return r();
      this.dc.addEventListener('bufferedamountlow', r, { once: true });
    });
  }
  async push(initial) {
    if (this.closed) return;
    if (this.sending) { this.again = true; return; }
    this.sending = true;
    try {
      let firstRound = !!initial;
      do {
        this.again = false;
        const { blob, count } = await this.h.makePackage();
        if (this.closed) return;
        if (!count && !firstRound) continue;
        const buf = new Uint8Array(await blob.arrayBuffer());
        this.ctl({ t: 'pkg', size: buf.length, count, initial: firstRound });
        for (let i = 0; i < buf.length; i += CHUNK) {
          await this.waitLow();
          if (this.closed) return;
          this.dc.send(buf.slice(i, i + CHUNK).buffer);
          this.h.onEvent('progress', { sent: Math.min(buf.length, i + CHUNK), total: buf.length, count });
        }
        this.ctl({ t: 'pkgEnd' });
        if (firstRound) { this.first.sentCount = count; this.first.pushed = true; }
        else this.h.onEvent('sent', { count });
        firstRound = false;
      } while (this.again && !this.closed);
    } catch (e) {
      this.close('error');
    } finally { this.sending = false; }
  }
  onMessage(ev) {
    this.lastSeen = Date.now();
    if (typeof ev.data !== 'string') {
      this.got.push(ev.data); this.gotBytes += ev.data.byteLength;
      this.h.onEvent('progress', { got: this.gotBytes, gotTotal: this.gotTotal });
      return;
    }
    let m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.t === 'ping') this.ctl({ t: 'pong' });
    else if (m.t === 'pair') this.h.onEvent('pair', m);
    else if (m.t === 'pkg') { this.got = []; this.gotBytes = 0; this.gotTotal = m.size || 0; this.incomingInitial = !!m.initial; this.h.onEvent('progress', { got: 0, gotTotal: this.gotTotal, peerCount: m.count }); }
    else if (m.t === 'pkgEnd') {
      const blob = new Blob(this.got, { type: 'application/zip' });
      const initial = this.incomingInitial;
      this.got = [];
      this.inQ = this.inQ.then(async () => {
        if (this.closed) return;
        try {
          const r = await this.h.receivePackage(blob);
          this.ctl({ t: 'has', has: this.h.hasList() });
          if (initial && !this.first.gotFirst) { this.first.received = r; this.first.gotFirst = true; this.checkFirst(); }
          else this.h.onEvent('received', r);
        } catch (e) {
          this.ctl({ t: 'error', msg: e.message });
          this.h.onEvent('problem', e);
        }
      });
    } else if (m.t === 'has') {
      const n = this.h.applyHas(m.has || []);
      if (!this.first.firstHas && this.first.pushed) { this.first.firstHas = true; this.first.confirmed = n; this.checkFirst(); }
      else this.h.onEvent('confirmed', { n });
    } else if (m.t === 'bye') this.close('peer', true);
    else if (m.t === 'error') this.h.onEvent('problem', new Error('peer:' + (m.msg || '')));
  }
  checkFirst() {
    const f = this.first;
    if (f.done || !f.gotFirst || !f.firstHas) return;
    f.done = true;
    this.h.onEvent('synced', { received: f.received, confirmed: f.confirmed, sentCount: f.sentCount });
  }
  close(reason, fromPeer) {
    if (this.closed) return;
    if (!fromPeer) { try { this.ctl({ t: 'bye' }); } catch (e) { /* closing */ } }
    this.closed = true;
    clearInterval(this.hb);
    try { this.dc.close(); } catch (e) { /* closed */ }
    this.h.onEvent('closed', { reason });
  }
}

export function close(pc) { try { pc.close(); } catch (e) { /* already closed */ } }
