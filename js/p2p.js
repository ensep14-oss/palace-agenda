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
  return PREFIX + 'c' + [obj.k, String(obj.id || '').slice(0, 8), name, x.u, x.p, x.f, x.s, x.c.join(',')].join(SEP);
}
export async function unpack(text) {
  if (typeof text !== 'string' || !text.startsWith(PREFIX)) throw new Error('notcode');
  const mode = text[PREFIX.length], body = text.slice(PREFIX.length + 1);
  if (mode === 'c') {
    const f = body.split(SEP);
    if (f.length !== 8 || (f[0] !== 'o' && f[0] !== 'a')) throw new Error('notcode');
    let n = '';
    try { n = decodeURIComponent(f[2]); } catch (e) { n = ''; }
    return { k: f[0], id: f[1], n, sdp: rebuild({ u: f[3], p: f[4], f: f[5], s: f[6], c: f[7] ? f[7].split(',') : [] }) };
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
function newPc() { return new RTCPeerConnection({ iceServers: [] }); }

export const supported = () => typeof RTCPeerConnection === 'function';

// Device that starts: makes the first code and later reads the answer.
export async function host(me) {
  const pc = newPc();
  const dc = pc.createDataChannel('palace', { ordered: true });
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  const code = await pack({ k: 'o', sdp: pc.localDescription.sdp, id: me.id, n: me.name });
  return {
    pc, code, channel: Promise.resolve(dc),
    async accept(text) {
      const a = await unpack(text);
      if (a.k === 'o') throw new Error(a.id === short(me.id) ? 'self' : 'bothHost');
      if (a.k !== 'a' || !a.sdp) throw new Error('notcode');
      await pc.setRemoteDescription({ type: 'answer', sdp: a.sdp });
      return { id: a.id, name: a.n };
    }
  };
}

// Device that joins: reads the first code and makes the answer.
export async function join(text, me) {
  const o = await unpack(text);
  if (o.k === 'a') throw new Error('isAnswer');
  if (o.k !== 'o' || !o.sdp) throw new Error('notcode');
  if (o.id === short(me.id)) throw new Error('self');
  const pc = newPc();
  const channel = new Promise(res => { pc.ondatachannel = e => res(e.channel); });
  await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  const code = await pack({ k: 'a', sdp: pc.localDescription.sdp, id: me.id, n: me.name });
  return { pc, code, channel, peer: { id: o.id, name: o.n } };
}

export function opened(dc, ms) {
  return new Promise((res, rej) => {
    if (dc.readyState === 'open') return res(dc);
    const tm = setTimeout(() => rej(new Error('timeout')), ms);
    dc.addEventListener('open', () => { clearTimeout(tm); res(dc); }, { once: true });
    dc.addEventListener('close', () => { clearTimeout(tm); rej(new Error('closed')); }, { once: true });
  });
}

// Both sides run this at the same time once the channel is open.
// hooks: makePackage() → Blob, receivePackage(Blob) → result, hasList(), applyHas(list) → n, progress({sent, total, got, gotTotal})
export function exchange(dc, hooks) {
  dc.binaryType = 'arraybuffer';
  dc.bufferedAmountLowThreshold = 256 * 1024;
  return new Promise((resolve, reject) => {
    const st = { got: [], gotBytes: 0, gotTotal: 0, result: null, confirmed: 0, theirHas: false, myHasSent: false, sentCount: 0, done: false, peerDone: false };
    const fail = e => { if (!st.done) { st.done = true; reject(e); } };
    const finish = () => {
      if (st.done || !st.result || !st.theirHas || !st.myHasSent) return;
      try { dc.send(JSON.stringify({ t: 'bye' })); } catch (e) { /* closing */ }
      st.done = true;
      resolve({ received: st.result, confirmed: st.confirmed, sentCount: st.sentCount });
    };
    const sendCtl = o => dc.send(JSON.stringify(o));
    const waitLow = () => new Promise(r => {
      if (dc.bufferedAmount <= dc.bufferedAmountLowThreshold) return r();
      dc.addEventListener('bufferedamountlow', r, { once: true });
    });
    dc.onmessage = async ev => {
      try {
        if (typeof ev.data !== 'string') {
          st.got.push(ev.data); st.gotBytes += ev.data.byteLength;
          hooks.progress({ got: st.gotBytes, gotTotal: st.gotTotal });
          return;
        }
        const m = JSON.parse(ev.data);
        if (m.t === 'pkg') { st.gotTotal = m.size || 0; st.got = []; st.gotBytes = 0; hooks.progress({ got: 0, gotTotal: st.gotTotal, peerCount: m.count }); }
        else if (m.t === 'pkgEnd') {
          st.result = await hooks.receivePackage(new Blob(st.got, { type: 'application/zip' }));
          st.got = [];
          sendCtl({ t: 'has', has: hooks.hasList() });
          st.myHasSent = true;
          finish();
        } else if (m.t === 'has') {
          st.confirmed = hooks.applyHas(m.has || []);
          st.theirHas = true;
          finish();
        } else if (m.t === 'error') fail(new Error('peer:' + (m.msg || '')));
      } catch (e) { try { sendCtl({ t: 'error', msg: e.message }); } catch (x) { /* ignore */ } fail(e); }
    };
    dc.onclose = () => { if (!st.done) fail(new Error('closed')); };
    (async () => {
      try {
        const { blob, count } = await hooks.makePackage();
        st.sentCount = count;
        const buf = new Uint8Array(await blob.arrayBuffer());
        sendCtl({ t: 'pkg', size: buf.length, count });
        for (let i = 0; i < buf.length; i += CHUNK) {
          await waitLow();
          dc.send(buf.slice(i, i + CHUNK).buffer);
          hooks.progress({ sent: Math.min(buf.length, i + CHUNK), total: buf.length });
        }
        sendCtl({ t: 'pkgEnd' });
      } catch (e) { fail(e); }
    })();
  });
}

export function close(pc) { try { pc.close(); } catch (e) { /* already closed */ } }
