// app.js — The Palace Agenda (El Palacio de la Hojuela)
import * as DB from './db.js';
import * as FS from './storage.js';
import * as BK from './backup.js';
import * as SY from './sync.js';
import * as P2P from './p2p.js';
import { T } from './i18n.js';

const $ = id => document.getElementById(id);
const ICON = n => `<svg class="i"><use href="icons/ui.svg#i-${n}"/></svg>`;
const PASS = 'mirllery';
const TWO_H = 2 * 60 * 60 * 1000;
const MAX_PHOTOS = 6;

const PAL = {
  pClassic: { pending: '#d97706', ready: '#db2777', delivered: '#15803d', badge: '#c2410c', accent: '#ea6a12' },
  pBerry: { pending: '#ea580c', ready: '#be185d', delivered: '#047857', badge: '#be185d', accent: '#f472b6' },
  pMint: { pending: '#d97706', ready: '#1d4ed8', delivered: '#0f766e', badge: '#1d4ed8', accent: '#2dd4bf' }
};
const DEF = {
  lang: (navigator.language || 'es').toLowerCase().startsWith('en') ? 'en' : 'es',
  dark: false, icon: 'M', font: 'M', narr: false, fb: true, dev: null, input: null, max: 3,
  col: { ...PAL.pClassic }, cur: 'COP', rate: 4000, bg: 'warm', unit: 'internal', units: [],
  auto: true, lastAuto: 0, showPrint: true, deviceId: '', deviceName: '',
  printer: 'sheet', posPhotos: false, posFooter: null, remOn: true, remMin: 60, keepAwake: true, peer: null, ice: null
};
let S = { ...DEF };

// ---------- helpers ----------
const t = (k, vars) => {
  let s = (T[S.lang] && T[S.lang][k]) ?? T.es[k] ?? k;
  if (vars && typeof s === 'string') for (const [a, b] of Object.entries(vars)) s = s.split('{' + a + '}').join(String(b));
  return s;
};
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const todayIso = () => iso(new Date());
const loc = () => (S.lang === 'es' ? 'es-CO' : 'en-US');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const rate = () => (Number(S.rate) > 0 ? Number(S.rate) : 4000);
const money = cop => S.cur === 'USD'
  ? 'US$' + (Number(cop || 0) / rate()).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  : '$' + Math.round(Number(cop || 0)).toLocaleString('es-CO');
const toDisp = cop => (S.cur === 'USD' ? (Math.round(Number(cop || 0) / rate() * 100) / 100) : Math.round(Number(cop || 0)));
const fromDisp = v => (S.cur === 'USD' ? Math.round(v * rate()) : Math.round(v));
const plainMoney = cop => (S.cur === 'USD' ? (Number(cop || 0) / rate()).toFixed(2) : String(Math.round(Number(cop || 0))));
const dayName = (d, short) => {
  const x = new Date(d + 'T12:00:00');
  if (isNaN(x)) return d;
  return (d === todayIso() ? t('today') + ' · ' : '') + cap(x.toLocaleDateString(loc(), short ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long', year: x.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }));
};
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
const inkFor = hex => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return '#ffffff';
  const L = lum(hex), cw = 1.05 / (L + 0.05), cd = (L + 0.05) / (lum('#2a180c') + 0.05);
  return cw >= cd ? '#ffffff' : '#2a180c';
};

let sTimer = null;
function saveS() {
  DB.setSetting('app', S);
  // a copy outside the database, used if the database ever has to be rebuilt
  clearTimeout(sTimer);
  sTimer = setTimeout(() => { FS.put('settings.json', JSON.stringify(S)).catch(() => {}); }, 500);
}

// ---------- feedback / narrator / toasts ----------
function speak(txt) {
  if (!S.narr || !txt || !('speechSynthesis' in window)) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(String(txt).replace(/<[^>]+>/g, '')); u.lang = S.lang === 'es' ? 'es-CO' : 'en-US'; speechSynthesis.speak(u); } catch (e) { /* no voice */ }
}
let actx = null;
function tick() {
  if (!S.fb) return;
  try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* not supported */ }
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = 660;
    g.gain.setValueAtTime(0.06, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.08);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.09);
  } catch (e) { /* no audio */ }
}
function toast(msg, onClick, ms = 4200) {
  const box = $('toasts');
  for (const old of [...box.children]) if (old.textContent === msg) old.remove();
  while (box.children.length >= 3) box.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  if (onClick) {
    const b = document.createElement('button');
    b.textContent = msg;
    b.onclick = () => { el.remove(); onClick(); };
    el.appendChild(b);
  } else el.textContent = msg;
  $('toasts').appendChild(el);
  speak(msg);
  if (ms) setTimeout(() => el.remove(), ms);
}
document.addEventListener('click', e => {
  const b = e.target.closest('button, .unit, a.btn');
  if (!b) return;
  tick();
  if (S.narr) speak(b.dataset.say ? t(b.dataset.say) : (b.getAttribute('aria-label') || b.textContent.trim()));
}, true);

// ---------- settings → look ----------
let bgUrl = null;
async function loadBg() {
  if (bgUrl) { URL.revokeObjectURL(bgUrl); bgUrl = null; }
  const blob = await FS.get('bg.jpg', 'blob');
  if (blob) bgUrl = URL.createObjectURL(blob);
}
function applySet(renderToo = true) {
  const h = document.documentElement;
  h.classList.toggle('dark', !!S.dark);
  h.classList.toggle('dev-pc', S.dev === 'pc');
  h.classList.toggle('dev-tablet', S.dev !== 'pc');
  h.classList.toggle('in-mouse', S.input === 'mouse');
  h.lang = S.lang;
  const st = h.style, c = S.col;
  st.setProperty('--ic', { S: '18px', M: '24px', L: '30px', XL: '36px' }[S.icon] || '24px');
  st.setProperty('--fs', { S: '14px', M: '16px', L: '19px', XL: '22px' }[S.font] || '16px');
  for (const k of ['pending', 'ready', 'delivered']) st.setProperty('--c-' + k, c[k]);
  st.setProperty('--acc', c.accent); st.setProperty('--accInk', inkFor(c.accent));
  st.setProperty('--badge', c.badge); st.setProperty('--badgeInk', inkFor(c.badge));
  const home = $('home');
  home.classList.toggle('bg-warm', S.bg === 'warm');
  home.classList.toggle('bg-img', S.bg === 'img' && !!bgUrl);
  home.style.setProperty('--img', bgUrl ? `url("${bgUrl}")` : 'none');
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
  const al = { helpB: 'help', setB: 'settings', setB2: 'settings', homeB: 'home', prevM: 'prevM', nextM: 'nextM' };
  for (const [id, k] of Object.entries(al)) $(id).setAttribute('aria-label', t(k));
  $('q').placeholder = t('search');
  $('q').setAttribute('aria-label', t('search'));
  $('prB').classList.toggle('hide', !S.showPrint);
  if (renderToo) render();
}

// ---------- screens ----------
let screen = 'home';
function go(s) {
  screen = s;
  $('home').classList.toggle('hide', s !== 'home');
  $('agenda').classList.toggle('hide', s !== 'agenda');
  if (s === 'agenda') render();
}
let view = 'list';
function setView(v) {
  view = v;
  $('vList').classList.toggle('on', v === 'list'); $('vList').setAttribute('aria-selected', v === 'list');
  $('vCal').classList.toggle('on', v === 'cal'); $('vCal').setAttribute('aria-selected', v === 'cal');
  $('listWrap').classList.toggle('hide', v !== 'list');
  $('calWrap').classList.toggle('hide', v !== 'cal');
  render();
}

// ---------- list view ----------
const F = { q: '', st: 'all', when: 'up', hour: '', flavor: '', size: '', sort: 'date', limit: 0 };
const pageSize = () => (S.dev === 'pc' ? 400 : 150);
const ST_ICON = { pending: 'pending', ready: 'done', delivered: 'delivery' };

function whereSQL() {
  const w = ['deleted=0'], p = [];
  if (F.st !== 'all') { w.push('status=?'); p.push(F.st); }
  if (F.when === 'up') { w.push('date>=?'); p.push(todayIso()); }
  if (F.flavor) { w.push('flavor=?'); p.push(F.flavor); }
  if (F.size) { w.push('size=?'); p.push(F.size); }
  if (F.hour === 'm') w.push("time<>'' AND time<'12:00'");
  if (F.hour === 'a') w.push("time>='12:00' AND time<'18:00'");
  if (F.hour === 'e') w.push("time>='18:00'");
  const q = F.q.trim();
  if (q) {
    const like = '%' + q.replace(/[\\%_]/g, m => '\\' + m) + '%';
    const cols = ['name', 'phone', 'type', 'flavor', 'size', 'deco', 'addr', 'notes'];
    w.push('(' + cols.map(c => c + " LIKE ? ESCAPE '\\'").join(' OR ') + ')');
    cols.forEach(() => p.push(like));
  }
  return [w.join(' AND '), p];
}
const ORDER_BY = {
  date: "date, CASE WHEN time='' THEN 1 ELSE 0 END, time", dateD: 'date DESC, time DESC',
  hour: "CASE WHEN time='' THEN 1 ELSE 0 END, time, date",
  priceH: 'price DESC, date, time', priceL: 'price ASC, date, time'
};
const SELECT_ORDERS = 'SELECT *, (SELECT COUNT(*) FROM images WHERE images.order_id=orders.id) AS nimg FROM orders';

function card(o, showDate) {
  const b1 = o.json_ver >= o.updated_at, b2 = o.peer_ver >= o.updated_at;
  return `<button class="ord" style="--c:var(--c-${esc(o.status)})" data-id="${esc(o.id)}">
<span class="t">${esc(o.time || '—')}</span><span class="n">${esc(o.name)}</span>
<span class="bd">${ICON(ST_ICON[o.status] || 'pending')}${esc(t(o.status))}</span>
<span class="d">${showDate ? esc(dayName(o.date, true)) + ' · ' : ''}${esc([o.type, o.size, o.flavor].filter(Boolean).join(' · '))}</span>
<span class="bk"><span class="${b1 ? 'y' : ''}">${ICON(b1 ? 'done' : 'pending')}${t('b1')}</span><span class="${b2 ? 'y' : ''}">${ICON(b2 ? 'done' : 'pending')}${t('b2')}</span>${o.nimg ? `<span>${ICON('image')}${o.nimg}</span>` : ''}<span class="money">${t('bal')} ${money(o.price - o.dep)}</span></span></button>`;
}
function opts(sel, list, val) {
  sel.innerHTML = list.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  sel.value = val;
  if (sel.value !== val) sel.value = list[0][0];
  return sel.value;
}
function renderList() {
  $('chips').innerHTML = ['all', 'pending', 'ready', 'delivered'].map(f => `<button class="chip ${F.st === f ? 'on' : ''}" data-st="${f}">${f !== 'all' ? `<span class="dot" style="--c:var(--c-${f})"></span>` : ''}${esc(t(f))}</button>`).join('')
    + `<button class="chip ${F.when === 'up' ? 'on' : ''}" data-when="${F.when === 'up' ? 'all' : 'up'}">${esc(t(F.when === 'up' ? 'fromToday' : 'allDates'))}</button>`;
  opts($('fHour'), [['', t('anyHour')], ['m', t('morning')], ['a', t('afternoon')], ['e', t('evening')]], F.hour);
  const flv = [...new Set([...DB.flavors(), ...DB.q("SELECT DISTINCT flavor FROM orders WHERE deleted=0 AND flavor<>''").map(r => r.flavor)])];
  F.flavor = opts($('fFlavor'), [['', t('anyFlavor')], ...flv.map(v => [v, v])], F.flavor);
  const sizes = DB.q("SELECT DISTINCT size FROM orders WHERE deleted=0 AND size<>'' ORDER BY size").map(r => r.size);
  F.size = opts($('fSize'), [['', t('anySize')], ...sizes.map(v => [v, v])], F.size);
  opts($('fSort'), [['date', t('sDate')], ['dateD', t('sDateD')], ['hour', t('sHour')], ['priceH', t('sPriceH')], ['priceL', t('sPriceL')]], F.sort);
  const [w, p] = whereSQL();
  const total = DB.one(`SELECT COUNT(*) AS n FROM orders WHERE ${w}`, p).n;
  const lim = F.limit || pageSize();
  const rows = DB.q(`${SELECT_ORDERS} WHERE ${w} ORDER BY ${ORDER_BY[F.sort] || ORDER_BY.date} LIMIT ${lim}`, p);
  const grouped = F.sort === 'date' || F.sort === 'dateD';
  let h = '', last = '';
  for (const o of rows) {
    if (grouped && o.date !== last) { h += `<div class="day">${esc(dayName(o.date))}</div>`; last = o.date; }
    h += card(o, !grouped);
  }
  const anyOrders = DB.one('SELECT COUNT(*) AS n FROM orders WHERE deleted=0').n > 0;
  $('list').innerHTML = h || `<div class="empty">${esc(anyOrders ? t('none') : t('firstRun'))}</div>`;
  $('count').textContent = total + ' ' + t('found');
  const any = F.q || F.st !== 'all' || F.hour || F.flavor || F.size || F.when !== 'up';
  $('clr').textContent = any ? t('clear') : '';
  $('clr').classList.toggle('hide', !any);
  $('moreB').classList.toggle('hide', rows.length >= total);
}

// ---------- agenda (calendar) view ----------
let cm = new Date(); cm.setDate(1);
let sel = todayIso();
function renderCal() {
  const y = cm.getFullYear(), m = cm.getMonth();
  const first = (new Date(y, m, 1).getDay() + 6) % 7, dim = new Date(y, m + 1, 0).getDate();
  const mx = Math.max(1, Math.min(99, parseInt(S.max, 10) || 3));
  $('mName').textContent = cap(cm.toLocaleDateString(loc(), { month: 'long', year: 'numeric' }));
  const counts = {};
  for (const r of DB.q('SELECT date, COUNT(*) AS n FROM orders WHERE deleted=0 AND date>=? AND date<=? GROUP BY date', [`${y}-${pad(m + 1)}-01`, `${y}-${pad(m + 1)}-${pad(dim)}`])) counts[r.date] = r.n;
  const wd = S.lang === 'es' ? ['L', 'M', 'M', 'J', 'V', 'S', 'D'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const td = todayIso();
  let c = wd.map(w => `<div class="h" aria-hidden="true">${w}</div>`).join('') + '<div></div>'.repeat(first);
  for (let d = 1; d <= dim; d++) {
    const ds = `${y}-${pad(m + 1)}-${pad(d)}`, n = counts[ds] || 0;
    c += `<button class="${ds === sel ? 'sel' : ''} ${ds === td ? 'td' : ''}" data-day="${ds}" aria-label="${esc(dayName(ds))}: ${n}">${d}${n ? `<i>${n > mx ? mx + '+' : n}</i>` : ''}</button>`;
  }
  $('cal').innerHTML = c;
  const D = DB.q(`${SELECT_ORDERS} WHERE deleted=0 AND date=? ORDER BY CASE WHEN time='' THEN 1 ELSE 0 END, time`, [sel]);
  $('dayList').innerHTML = `<div class="day">${esc(dayName(sel))} · ${D.length}</div>` + (D.map(o => card(o, false)).join('') || `<div class="empty">${esc(t('none'))}</div>`);
}
function render() {
  if (screen !== 'agenda') return;
  updateSyncBadge();
  if (view === 'list') renderList(); else renderCal();
}

// ---------- dialogs ----------
let curSheet = null, cleanup = [];
function openSheet(name, ...args) {
  closeSheet(true);
  curSheet = name;
  $('scrim').classList.remove('hide');
  SHEETS[name](...args);
  const first = $('sheet').querySelector('h3');
  if (first) speak(first.textContent);
}
function closeSheet(silent) {
  cleanup.forEach(f => { try { f(); } catch (e) { /* ignore */ } });
  cleanup = [];
  curSheet = null;
  $('scrim').classList.add('hide');
  $('sheet').innerHTML = '';
  if (!silent) render();
}
const head = title => `<h3><span>${esc(title)}</span><button class="ib" data-act="close" aria-label="${esc(t('close'))}">${ICON('x')}</button></h3>`;
function confirmBox(text, yesLabel, onYes) {
  const sc = document.createElement('div');
  sc.className = 'scrim'; sc.style.zIndex = 25;
  sc.innerHTML = `<div class="sheet" role="alertdialog" aria-modal="true" style="max-width:480px"><p style="font-weight:700;font-size:1.05em">${esc(text)}</p><div class="acts"><button class="btn danger w" data-y>${esc(yesLabel)}</button><button class="btn alt w" data-n>${esc(t('cancel'))}</button></div></div>`;
  document.body.appendChild(sc);
  speak(text);
  const done = () => sc.remove();
  sc.querySelector('[data-n]').onclick = done;
  sc.addEventListener('click', e => { if (e.target === sc) done(); });
  sc.querySelector('[data-y]').onclick = () => { done(); onYes(); };
  sc.querySelector('[data-n]').focus();
}
const seg = (key, list) => `<div class="seg">${list.map(([v, l, ic]) => `<button class="${S[key] === v ? 'on' : ''}" data-act="set" data-k="${key}" data-v="${esc(v)}">${ic ? ICON(ic) : ''}${esc(l)}</button>`).join('')}</div>`;
const sw = (key, label) => `<button class="sw ${S[key] ? 'on' : ''}" role="switch" aria-checked="${!!S[key]}" aria-label="${esc(label)}" data-act="flip" data-k="${key}"></button>`;

let adminOk = false;
const SHEETS = {
  settings() {
    $('sheet').innerHTML = head(t('settings')) +
      `<div class="row"><label>${esc(t('lang'))}</label>${seg('lang', [['es', 'Español'], ['en', 'English']])}</div>
       <div class="row"><label>${esc(t('theme'))}</label>${sw('dark', t('theme'))}</div>
       <div class="acts"><button class="btn alt w" data-act="admin">${ICON('lock')}${esc(t('admin'))}</button></div>`;
  },
  help() {
    $('sheet').innerHTML = head(t('helpT')) + `<ol class="help">${t('helpL').map(l => `<li>${l}</li>`).join('')}</ol>`;
  },
  admin() {
    if (!adminOk) {
      $('sheet').innerHTML = head(t('admin')) + `<form data-form="pass"><label class="f"><span>${esc(t('pass'))}</span><input class="inp" type="password" id="pw" autocomplete="current-password"></label><div class="err" id="pwErr" role="alert"></div><button class="btn w">${esc(t('enter'))}</button></form>`;
      setTimeout(() => $('pw') && $('pw').focus(), 60);
      return;
    }
    const sizes = ['S', 'M', 'L', 'XL'].map(v => [v, t(v)]);
    const cl = [['pending', t('pending')], ['ready', t('ready')], ['delivered', t('delivered')], ['badge', t('badge')], ['accent', t('accent')]];
    const flv = DB.flavors();
    $('sheet').innerHTML = head(t('admin')) +
      `<div class="sec">${esc(t('secDevice'))}</div>
       <div class="row"><div><b>${esc(t('devT'))}</b><small>${esc(t('devH'))}</small></div>${seg('dev', [['tablet', t('tablet'), 'tablet'], ['pc', t('pc'), 'pc']])}</div>
       <div class="row"><div><b>${esc(t('inT'))}</b><small>${esc(t('inH'))}</small></div>${seg('input', [['touch', t('touch'), 'hand'], ['mouse', t('mouse'), 'mouse']])}</div>
       <div class="row"><div><label for="devName">${esc(t('devName'))}</label><small>${esc(t('devNameH'))}</small></div><input class="inp" style="max-width:260px" id="devName" maxlength="40" value="${esc(S.deviceName)}" data-change="devName"></div>
       <div class="sec">${esc(t('secAgenda'))}</div>
       <div class="row"><div><label for="mx">${esc(t('maxT'))}</label><small>${esc(t('maxH'))}</small></div><input class="num" id="mx" type="number" min="1" max="99" inputmode="numeric" value="${S.max}" data-change="max"></div>
       <div class="sec">${esc(t('secMoney'))}</div>
       <div class="row"><div><b>${esc(t('curT'))}</b><small>${esc(t('curH'))}</small></div>${seg('cur', [['COP', 'COP $'], ['USD', 'USD US$']])}</div>
       <div class="row"><div><label for="rate">${esc(t('rate'))}</label><small>${esc(t('rateH'))}</small></div><input class="num" id="rate" type="number" min="1" step="1" inputmode="numeric" value="${rate()}" data-change="rate"></div>
       <div class="sec">${esc(t('secFlav'))}</div>
       <div class="flv">${flv.length ? flv.map((f, i) => `<div><input class="inp" value="${esc(f)}" aria-label="${esc(t('rename'))}" data-change="flavRename" data-i="${i}"><button class="ib" data-act="flavMove" data-i="${i}" data-d="-1" aria-label="${esc(t('up'))}" ${i === 0 ? 'disabled' : ''}>↑</button><button class="ib" data-act="flavMove" data-i="${i}" data-d="1" aria-label="${esc(t('down'))}" ${i === flv.length - 1 ? 'disabled' : ''}>↓</button><button class="ib" data-act="flavDel" data-i="${i}" aria-label="${esc(t('del'))} ${esc(f)}">${ICON('trash')}</button></div>`).join('') : `<p class="hint">${esc(t('flavEmpty'))}</p>`}
       <form data-form="flavAdd" style="display:flex;gap:6px;margin-top:4px"><input class="inp" id="flvNew" maxlength="40" placeholder="${esc(t('flavPh'))}" aria-label="${esc(t('flavPh'))}"><button class="btn">${ICON('plus')}${esc(t('flavAdd'))}</button></form><div class="err" id="flvErr" role="alert"></div></div>
       <div class="sec">${esc(t('secHome'))}</div>
       <div class="row"><b>${esc(t('bgT'))}</b>${seg('bg', [['none', t('bgNone')], ['warm', t('bgWarm')], ['img', t('bgImg')]])}</div>
       <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 0">${bgUrl ? `<img src="${bgUrl}" alt="" style="width:96px;height:60px;object-fit:cover;border-radius:10px;border:2px solid var(--line)">` : ''}<button class="btn alt" data-act="bgPick">${ICON('image')}${esc(t('bgPick'))}</button></div>
       <div class="sec">${esc(t('secLook'))}</div>
       <div class="row"><label>${esc(t('icon'))}</label>${seg('icon', sizes)}</div>
       <div class="row"><label>${esc(t('font'))}</label>${seg('font', sizes)}</div>
       <div class="row"><label>${esc(t('narr'))}</label>${sw('narr', t('narr'))}</div>
       <div class="row"><label>${esc(t('fb'))}</label>${sw('fb', t('fb'))}</div>
       <div class="row" style="display:block"><b>${esc(t('colT'))}</b>
         <div class="cols" style="margin-top:8px">${cl.map(([k, l]) => `<label><input type="color" value="${esc(S.col[k])}" data-input="col" data-k="${k}">${esc(l)}</label>`).join('')}</div>
         <div style="margin-top:10px"><b>${esc(t('palT'))}</b></div>
         <div class="pal">${Object.keys(PAL).map(p => `<button class="btn alt" data-act="pal" data-p="${p}"><i>${['pending', 'ready', 'delivered', 'accent'].map(k => `<span style="background:${PAL[p][k]}"></span>`).join('')}</i>${esc(p === 'pClassic' ? t('reset') : t(p))}</button>`).join('')}</div></div>
       <div class="sec">${esc(t('secRem'))}</div>
       <div class="row"><div><label>${esc(t('remOn'))}</label><small>${esc(t('remOnH'))}</small></div>${sw('remOn', t('remOn'))}</div>
       <div class="row"><div><label for="remMin">${esc(t('remMin'))}</label><small>${esc(t('remMinH'))}</small></div><input class="num" id="remMin" type="number" min="1" max="720" inputmode="numeric" value="${S.remMin}" data-change="remMin"></div>
       <div class="row"><div><b>${esc(t('remNotif'))}</b><small>${esc(t('remNotifH'))}</small></div>${notifState() === 'default' ? `<button class="btn alt" data-act="notifAsk">${esc(t('remAllow'))}</button>` : `<span class="hint">${esc(t({ granted: 'remAllowed', denied: 'remBlocked', none: 'remNoSupport' }[notifState()]))}</span>`}</div>
       <div class="acts"><button class="btn alt w" data-act="remTest">${ICON('pending')}${esc(t('remTest'))}</button></div>
       <div class="sec">${esc(t('secPrint'))}</div>
       <div class="row"><div><label>${esc(t('printShow'))}</label><small>${esc(t('printShowH'))}</small></div>${sw('showPrint', t('printShow'))}</div>
       <div class="row"><div><b>${esc(t('prType'))}</b><small>${esc(t('prTypeH'))}</small></div>${seg('printer', [['sheet', t('prSheet')], ['pos58', t('pos58')], ['pos80', t('pos80')]])}</div>
       ${S.printer !== 'sheet' ? `<div class="row"><label>${esc(t('posPhotos'))}</label>${sw('posPhotos', t('posPhotos'))}</div>
       <div class="row"><div><label for="posFooter">${esc(t('posFooter'))}</label><small>${esc(t('posFooterH'))}</small></div><input class="inp" style="max-width:300px" id="posFooter" maxlength="80" value="${esc(S.posFooter == null ? t('posFooterDef') : S.posFooter)}" data-change="posFooter"></div>` : ''}
       <p class="hint">${esc(t('posAndroid'))}</p>`;
  },
  order(id) { return orderSheet(id); },
  sync(state, data) {
    const when = ts => (ts ? new Date(ts).toLocaleString(loc(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : t('never'));
    if (state === 'sent') {
      $('sheet').innerHTML = head(t('syncT')) +
        `<div class="done-hd">${ICON('done')}<b>${esc(t('sentT'))}</b></div>
         <p>${esc(data.how === 'downloaded' ? t('sentDownloaded', { f: data.name }) : t('sentShared'))}</p>
         <ol class="next"><li>${esc(t('nextA'))}</li><li>${esc(t('nextB'))}</li></ol>
         <p class="hint">${esc(t('nextTip'))}</p>
         <div class="acts"><button class="btn w" data-act="close">${esc(t('done'))}</button></div>`;
      return;
    }
    if (state === 'received') {
      const r = data;
      const chips = [[r.added, 'recvNew'], [r.updated, 'recvUpd'], [r.deleted, 'recvDel'], [r.confirmed, 'recvConf']].filter(([n]) => n).map(([n, k]) => `<span class="pill">${esc(t(n === 1 ? k + '1' : k, { n }))}</span>`).join('');
      $('sheet').innerHTML = head(t('syncT')) +
        `<div class="done-hd">${ICON('done')}<b>${esc(t('recvT', { dev: r.from }))}</b></div>
         <div class="pills">${chips || `<span class="pill">${esc(t('recvNothing'))}</span>`}</div>
         ${r.names.length ? `<ul class="names">${r.names.slice(0, 8).map(n => `<li>${esc(n)}</li>`).join('')}${r.names.length > 8 ? `<li>+${r.names.length - 8}</li>` : ''}</ul>` : ''}
         <div class="acts">
           <button class="bigopt primary" data-act="send" data-all="0">${ICON('share')}<span><b>${esc(t('replyB'))}</b><small>${esc(t('replyH'))}</small></span></button>
           <button class="btn alt w" data-act="close">${esc(t('done'))}</button>
         </div>`;
      return;
    }
    const n = SY.pendingCount();
    const canLink = P2P.supported();
    const paired = S.peer && S.peer.u;
    const livePanel = LIVE ? `<div class="live-panel"><div class="live-hd"><i class="dot"></i><b>${esc(t('liveOn', { dev: LIVE.peer }))}</b></div>
         <p>${esc(t('liveAuto'))}</p>
         <p class="hint">${esc(t('liveSince', { t: when(LIVE.since) }))}${LIVE.lastSync ? ' · ' + esc(t('liveLast', { t: when(LIVE.lastSync) })) : ''}</p>
         <div class="row"><label>${esc(t('keepAwake'))}</label>${sw('keepAwake', t('keepAwake'))}</div>
         <div class="acts"><button class="btn w" data-act="livePush">${ICON('sync')}${esc(t('livePushB'))}</button><button class="btn alt w" data-act="liveStop">${esc(t('liveStopB'))}</button></div></div>` : '';
    $('sheet').innerHTML = head(t('syncT')) +
      `<div class="status ${n ? 'warn' : 'ok'}">${ICON(n ? 'pending' : 'done')}<span>${esc(n ? t(n === 1 ? 'syncPend1' : 'syncPend', { n }) : t('syncOk'))}</span></div>
       ${livePanel}
       ${canLink && !LIVE ? `<p style="margin:10px 0 6px;font-weight:700">${esc(paired ? t('linkIntroPaired', { dev: S.peer.name }) : t('linkIntro'))}</p>
       <div class="duo">
         <button class="bigopt primary" data-act="linkHost">${ICON('qr')}<span><b>${esc(t('linkHost'))}</b><small>${esc(t('linkHostS'))}</small></span></button>
         <button class="bigopt" data-act="linkJoin">${ICON('scan')}<span><b>${esc(t('linkJoin'))}</b><small>${esc(t('linkJoinS'))}</small></span></button>
       </div>
       <p class="hint">${esc(t('linkNet'))}</p>
       ${paired ? `<div class="how"><div><i>1</i><b>${esc(t('how1'))}</b><small>${esc(t('how1s'))}</small></div><div><i>2</i><b>${esc(t('how2'))}</b><small>${esc(t('how2s'))}</small></div><div><i>3</i><b>${esc(t('qhow3'))}</b><small>${esc(t('qhow3s'))}</small></div></div>`
         : `<div class="how"><div><i>1</i><b>${esc(t('how1'))}</b><small>${esc(t('how1s'))}</small></div><div><i>2</i><b>${esc(t('how2'))}</b><small>${esc(t('how2s'))}</small></div><div><i>3</i><b>${esc(t('how3'))}</b><small>${esc(t('how3s'))}</small></div></div>`}` : ''}
       <div class="sum" style="font-weight:600;flex-wrap:wrap"><span>${esc(t('lastSent'))}: <b>${esc(when(S.lastSent))}</b></span><span>${esc(t('lastRecv'))}: <b>${esc(S.lastRecv ? when(S.lastRecv.at) + ' · ' + S.lastRecv.from : t('never'))}</b></span></div>
       <details class="more" ${canLink ? '' : 'open'}><summary>${esc(t('moreOpts'))}</summary>
         <p class="hint">${esc(t('fileH'))}</p>
         <div class="acts">
           <button class="btn alt w" data-act="send" data-all="0">${ICON('share')}${esc(t('sendBig'))}${n ? ' (' + n + ')' : ''}</button>
           <button class="btn alt w" data-act="recv">${ICON('download')}${esc(t('recvBig'))}</button>
           <button class="btn alt w" data-act="send" data-all="1">${ICON('share')}${esc(t('sendAllB'))}</button>
         </div>
         ${S.input === 'mouse' ? `<div class="drop">${esc(t('dropHere'))}</div>` : ''}
         ${paired && !LIVE ? `<div class="acts"><button class="btn alt w" data-act="linkNew">${esc(t('linkNewB'))}</button><button class="btn alt w" data-act="unpair">${esc(t('unpairB', { dev: S.peer.name }))}</button></div>` : ''}
         <div class="row"><div><label for="devName2">${esc(t('devName'))}</label><small>${esc(t('devNameH'))}</small></div><input class="inp" style="max-width:240px" id="devName2" maxlength="40" value="${esc(S.deviceName)}" data-change="devName"></div>
       </details>`;
  },
  link(state, data) {
    const back = `<button class="lnk" data-act="linkBack">${esc(t('cancel'))}</button>`;
    let h = head(t('linkT'));
    const tx = d => (d && typeof d === 'object' ? t(d.key, d) : t(d));
    if (state === 'busy') h += `<div class="lk-wait">${ICON('pending')}<b>${esc(tx(data || 'preparing'))}</b></div>${back}`;
    else if (state === 'hostShow' && data.quick) h += `<div class="lk-step">${esc(t('quickShowT', { dev: data.peer }))}</div><div class="qr">${qrSvg(data.code)}</div>
        <p class="hint" style="text-align:center">${esc(t('quickShowH', { dev: data.peer }))}</p>
        <div class="lk-wait">${ICON('pending')}<b>${esc(t('waitingPeer', { dev: data.peer }))}</b></div>
        <div class="acts"><button class="btn alt w" data-act="linkNew">${esc(t('linkNewB'))}</button></div>${back}`;
    else if (state === 'hostShow') h += `<div class="lk-step">${esc(t('hostShowT'))}</div><div class="qr">${qrSvg(data.code)}</div>
        <p class="hint" style="text-align:center">${esc(t('hostShowH'))}</p>
        <div class="acts"><button class="bigopt primary" data-act="linkScanAnswer">${ICON('scan')}<span><b>${esc(t('scanAnswerB'))}</b><small>${esc(t('scanAnswerH'))}</small></span></button></div>${back}`;
    else if (state === 'scan') h += `<div class="lk-step">${esc(t(data.purpose === 'answer' ? 'scanAnswerT' : 'scanOfferT'))}</div>
        <div class="cam"><video id="lkVid" playsinline muted autoplay></video><div class="aim"></div></div>
        <p class="hint" style="text-align:center">${esc(t('scanHint'))}</p>${back}`;
    else if (state === 'joinShow') h += `<div class="lk-step">${esc(t('joinShowT'))}</div><div class="qr">${qrSvg(data.code)}</div>
        <p class="hint" style="text-align:center">${esc(t('joinShowH'))}</p>
        <div class="lk-wait">${ICON('pending')}<b>${esc(t('waitingPeer', { dev: data.peer.name || '' }))}</b></div>${back}`;
    else if (state === 'transfer') h += `<div class="done-hd" style="color:inherit">${ICON('sync')}<b>${esc(t('transferT', { dev: data.peer || '' }))}</b></div>
        <div class="lk-bar"><span id="lkSendL">${esc(t('sending0'))}</span><div class="prog"><div id="lkSend"></div></div></div>
        <div class="lk-bar"><span id="lkRecvL">${esc(t('receiving'))}</span><div class="prog"><div id="lkRecv"></div></div></div>
        <p class="hint">${esc(t('keepOpen'))}</p>
        <div class="acts"><button class="btn alt w" data-act="close">${esc(t('liveHide'))}</button></div>`;
    else if (state === 'done') {
      const r = data.received;
      const chips = [[data.sentCount, 'linkSent'], [r.added, 'recvNew'], [r.updated, 'recvUpd'], [r.deleted, 'recvDel'], [data.confirmed + r.confirmed, 'recvConf']].filter(([n]) => n).map(([n, k]) => `<span class="pill">${esc(t(n === 1 ? k + '1' : k, { n }))}</span>`).join('');
      h += `<div class="done-hd">${ICON('done')}<b>${esc(t('linkDoneT'))}</b></div>
        <p style="margin:0 0 8px">${esc(t('linkWith', { dev: r.from }))}</p>
        <div class="pills">${chips || `<span class="pill">${esc(t('recvNothing'))}</span>`}</div>
        ${r.names.length ? `<ul class="names">${r.names.slice(0, 8).map(x => `<li>${esc(x)}</li>`).join('')}${r.names.length > 8 ? `<li>+${r.names.length - 8}</li>` : ''}</ul>` : ''}
        <div class="status ok" style="margin-top:6px">${ICON('sync')}<span>${esc(t('liveStays'))}</span></div>
        <div class="acts"><button class="btn w" data-act="close">${esc(t('done'))}</button><button class="btn alt w" data-act="liveStop">${esc(t('liveStopB'))}</button></div>`;
    } else if (state === 'error') h += `<div class="status warn">${ICON('pending')}<span>${esc(tx(data))}</span></div>
        <div class="acts"><button class="btn w" data-act="linkRetry">${esc(t('retry'))}</button>
        ${S.peer ? `<button class="btn alt w" data-act="linkNew">${esc(t('linkNewB'))}</button>` : ''}
        <button class="btn alt w" data-act="linkFile">${ICON('share')}${esc(t('useFile'))}</button></div>`;
    $('sheet').innerHTML = h;
  },
  async backup() {
    const units = unitList();
    const perms = {};
    for (const u of units) perms[u.id] = await BK.permission(u.id, false);
    if (curSheet !== 'backup') return;
    const nx = new Date((S.lastAuto || Date.now()) + TWO_H).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
    const lg = BK.log();
    const internalN = await BK.internalCount();
    if (curSheet !== 'backup') return;
    $('sheet').innerHTML = head(t('bkT')) + `<p>${esc(t('bkIntro'))}</p>
      <b>${esc(t('unitsT'))}</b>
      <div class="units">${units.map(u => `<div class="unitRow"><button class="unit ${S.unit === u.id ? 'on' : ''}" data-act="unit" data-id="${esc(u.id)}">${ICON(u.id === 'internal' ? 'device' : u.id === 'downloads' ? 'download' : 'usb')}<span>${esc(u.label)}<small>${u.id === 'internal' ? esc(t('storedCopies', { n: internalN })) : perms[u.id] === 'granted' ? '' : esc(t('needPerm'))}</small></span></button>${u.custom ? `<button class="ib" data-act="unitDel" data-id="${esc(u.id)}" aria-label="${esc(t('removeUnit'))} ${esc(u.label)}">${ICON('trash')}</button>` : ''}</div>`).join('')}</div>
      ${BK.supportsFolders ? `<form data-form="unitAdd" style="display:flex;gap:6px;flex-wrap:wrap"><input class="inp" id="unitName" maxlength="30" style="flex:1 1 140px" value="${esc(t('unitNameDef') + ' ' + (S.units.length + 1))}" aria-label="${esc(t('unitName'))}"><button class="btn alt">${ICON('plus')}${esc(t('addUnit'))}</button></form><p class="hint">${esc(t('addUnitH'))}</p>` : `<p class="hint">${esc(t('noFolderSupport'))}</p>`}
      <div class="acts"><button class="btn w" data-act="bkNow">${ICON('save')}${esc(t('dlNow'))}</button></div>
      <div class="prog hide" id="bkProg"><div style="width:60%"></div></div>
      <div class="row"><div><b>${esc(t('autoT'))}</b><small>${esc(t('autoH'))}${S.auto ? ' · ' + esc(t('next')) + ': ' + esc(nx) : ''}</small></div>${sw('auto', t('autoT'))}</div>
      <div class="sum"><span>${esc(t('lastBk'))}</span><span>${lg[0] ? esc(new Date(lg[0].at).toLocaleString(loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) : esc(t('never'))}</span></div>
      ${lg.length ? `<b>${esc(t('hist'))}</b><ul class="log">${lg.map(l => `<li class="${l.ok ? '' : 'bad'}"><span>${esc(l.file)} → ${esc(l.unit === 'internal' ? t('unitInternal') : l.unit)}</span><span>${esc(new Date(l.at).toLocaleString(loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))} · ${esc(t(l.auto ? 'autoL' : 'manualL'))}${l.ok ? '' : ' · ' + esc(t('failL'))}</span></li>`).join('')}</ul>` : ''}
      <div class="sec">${esc(t('exportT'))}</div>
      <div class="acts">
        <button class="btn alt w" data-act="csv">${ICON('excel')}${esc(t('csvB'))}</button>
        <button class="btn alt w" data-act="json">${ICON('download')}${esc(t('jsonB'))}</button>
        <button class="btn alt w" data-act="shareBk">${ICON('share')}${esc(t('shareB'))}</button>
      </div>
      <div class="sec">${esc(t('restoreT'))}</div>
      <div class="acts"><button class="btn danger w" data-act="restore">${ICON('restore')}${esc(t('restoreB'))}</button></div>`;
  },
  print(day) {
    const d = day || (view === 'cal' ? sel : todayIso());
    const D = DB.q("SELECT * FROM orders WHERE deleted=0 AND date=? ORDER BY CASE WHEN time='' THEN 1 ELSE 0 END, time", [d]);
    $('sheet').innerHTML = head(t('print')) +
      `<label class="f"><span>${esc(t('date'))}</span><input class="inp" type="date" value="${esc(d)}" data-change="printDay"></label>
       <div class="sec">${esc(t('printDay'))}: ${esc(dayName(d))} · ${D.length}</div>
       <p class="hint">${esc(t('printHint'))}</p>
       <div class="acts"><button class="btn w" data-act="printDay" data-d="${esc(d)}" ${D.length ? '' : 'disabled'}>${ICON('print')}${esc(t('print'))}</button></div>`;
  }
};

// ---------- units ----------
function unitList() {
  return [
    { id: 'internal', label: t('unitInternal') },
    { id: 'downloads', label: t('unitDownloads') },
    ...S.units.map(u => ({ id: u.id, label: u.name, custom: true }))
  ];
}
const unitLabel = id => (unitList().find(u => u.id === id) || { label: id }).label;

// ---------- order editor ----------
let ED = null;
async function orderSheet(id) {
  const o = id ? DB.getOrder(id) : null;
  if (id && !o) { closeSheet(); return; }
  const loaded = o ? await DB.images(o.id) : [];
  if (curSheet !== 'order') return;
  const base = o || { id: '', name: '', phone: '', type: '', size: '', flavor: '', deco: '', date: view === 'cal' ? sel : todayIso(), time: '', addr: '', price: 0, dep: 0, status: 'pending', notes: '' };
  ED = { id: base.id, imgs: loaded.map(i => ({ ...i, url: URL.createObjectURL(new Blob([i.data], { type: i.mime })) })), price: base.price, dep: base.dep, priceShown: String(toDisp(base.price)), depShown: String(toDisp(base.dep)) };
  cleanup.push(() => { if (ED) ED.imgs.forEach(i => URL.revokeObjectURL(i.url)); ED = null; });
  const flv = DB.flavors();
  const inList = !base.flavor || flv.includes(base.flavor);
  const sizes = DB.q("SELECT DISTINCT size FROM orders WHERE deleted=0 AND size<>'' ORDER BY size").map(r => r.size);
  const step = S.cur === 'USD' ? '0.01' : '1000';
  const Fi = (k, lbl, type = 'text', extra = '') => `<label class="f"><span>${esc(t(lbl))}</span><input class="inp" id="o_${k}" type="${type}" value="${esc(base[k])}" ${extra}></label>`;
  $('sheet').innerHTML = head(t(o ? 'editT' : 'newT')) +
    `<form data-form="order" novalidate>
     <div class="sec">${esc(t('cust'))}</div>
     <div class="g2">${Fi('name', 'name', 'text', 'maxlength="80" required autocomplete="off"')}${Fi('phone', 'phoneF', 'tel', 'inputmode="tel" maxlength="20" autocomplete="off"')}</div>
     <div class="sec">${esc(t('cake'))}</div>
     ${Fi('type', 'type', 'text', 'maxlength="80" required')}
     <div class="g2">${Fi('size', 'size', 'text', 'list="dlSize" maxlength="40"')}
       <label class="f"><span>${esc(t('flavor'))}</span><select id="o_flavorSel" data-change="flavSel">
         <option value="">—</option>${flv.map(f => `<option value="${esc(f)}" ${f === base.flavor ? 'selected' : ''}>${esc(f)}</option>`).join('')}
         <option value="__other" ${inList ? '' : 'selected'}>${esc(t('flavOther'))}</option></select>
         <input class="inp ${inList ? 'hide' : ''}" id="o_flavorTxt" maxlength="40" value="${inList ? '' : esc(base.flavor)}" aria-label="${esc(t('flavor'))}"></label></div>
     <datalist id="dlSize">${sizes.map(v => `<option value="${esc(v)}">`).join('')}</datalist>
     ${Fi('deco', 'deco', 'text', 'maxlength="160"')}
     <div class="sec">${esc(t('deliv'))}</div>
     <div class="g2">${Fi('date', 'date', 'date', 'required')}${Fi('time', 'time', 'time')}</div>
     ${Fi('addr', 'addr', 'text', 'maxlength="160"')}
     <div class="sec">${esc(t('pay'))} (${S.cur})</div>
     <div class="g2"><label class="f"><span>${esc(t('price'))}</span><input class="inp" id="o_price" type="number" min="0" step="${step}" inputmode="decimal" value="${esc(ED.priceShown)}" data-input="bal"></label>
       <label class="f"><span>${esc(t('dep'))}</span><input class="inp" id="o_dep" type="number" min="0" step="${step}" inputmode="decimal" value="${esc(ED.depShown)}" data-input="bal"></label></div>
     <div class="sum"><span>${esc(t('bal'))}</span><span id="balV">${money(base.price - base.dep)}</span></div>
     <label class="f"><span>${esc(t('status'))}</span><select id="o_status">${['pending', 'ready', 'delivered'].map(s => `<option value="${s}" ${base.status === s ? 'selected' : ''}>${esc(t(s))}</option>`).join('')}</select></label>
     <label class="f"><span>${esc(t('notes'))}</span><textarea class="inp" id="o_notes" maxlength="1000">${esc(base.notes)}</textarea></label>
     <div class="sec">${esc(t('photos'))}</div>
     <div class="photos" id="photos"></div>
     <div class="err" id="oErr" role="alert"></div>
     <div class="acts"><button class="btn w" type="submit">${ICON('save')}${esc(t('saveB'))}</button>
     ${o ? `<a class="btn wa w" id="waL" href="#" target="_blank" rel="noopener">${ICON('wa')}${esc(t('sendWa'))}</a>
       ${S.showPrint ? `<button type="button" class="btn alt w" data-act="printOrder">${ICON('print')}${esc(t('printOrder'))}</button>` : ''}
       <button type="button" class="btn danger w" data-act="delOrder">${ICON('trash')}${esc(t('del'))}</button>` : ''}</div>
     </form>`;
  renderPhotos();
  if (!o && S.input === 'mouse') $('o_name').focus();
}
function renderPhotos() {
  if (!ED) return;
  $('photos').innerHTML = ED.imgs.map((i, n) => `<div class="ph"><img src="${i.url}" alt="${n + 1}" data-act="viewImg" data-n="${n}"><button type="button" data-act="rmImg" data-n="${n}" aria-label="${esc(t('removePhoto'))}">${ICON('x')}</button></div>`).join('')
    + (ED.imgs.length < MAX_PHOTOS ? `<button type="button" class="addPh" data-act="addImg">${ICON('image')}<span>${esc(t('addPhoto'))}</span></button>` : `<p class="hint">${esc(t('maxPhotos'))}</p>`);
}
function readForm() {
  const g = k => ($('o_' + k).value || '').trim();
  const fs = $('o_flavorSel').value;
  const flavor = fs === '__other' ? g('flavorTxt') : fs;
  const pv = $('o_price').value.trim(), dv = $('o_dep').value.trim();
  const price = pv === ED.priceShown ? ED.price : fromDisp(Number(pv || 0));
  const dep = dv === ED.depShown ? ED.dep : fromDisp(Number(dv || 0));
  return {
    id: ED.id, name: g('name'), phone: g('phone'), type: g('type'), size: g('size'), flavor, deco: g('deco'),
    date: g('date'), time: g('time'), addr: g('addr'), price, dep, status: $('o_status').value, notes: ($('o_notes').value || '').trim(),
    _badNum: (pv !== '' && !isFinite(Number(pv))) || (dv !== '' && !isFinite(Number(dv))) || Number(pv) < 0 || Number(dv) < 0
  };
}
let saving = false;
async function saveOrderForm() {
  if (saving) return;
  const r = readForm();
  const err = m => { $('oErr').textContent = m; speak(m); };
  if (!r.name || !r.date || !r.type || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return err(t('req'));
  if (r._badNum) return err(t('numErr'));
  if (r.dep > r.price) return err(t('depErr'));
  delete r._badNum;
  saving = true;
  try {
  const id = DB.saveOrder(r);
  await DB.setImages(id, ED.imgs.map(i => ({ id: i.id, mime: i.mime, data: i.data })));
  try { await DB.writeOrderFile(id); } catch (e) { console.error(e); }
  await DB.flush();
  sel = r.date;
  closeSheet();
  toast(t('saved'));
  liveNotify();
  } finally { saving = false; }
}
async function fileToJpeg(file, maxSide = 1280, quality = 0.82) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch (e) {
    bmp = await new Promise((res, rej) => { const im = new Image(); const u = URL.createObjectURL(file); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); }; im.src = u; });
  }
  const sc = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * sc)); c.height = Math.max(1, Math.round(bmp.height * sc));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('img');
  return new Uint8Array(await blob.arrayBuffer());
}
function waHref() {
  const r = readForm();
  const ph = r.phone.replace(/\D/g, '');
  if (!ph) return null;
  const num = ph.length === 10 && ph.startsWith('3') ? '57' + ph : ph;
  const es = S.lang === 'es';
  const lines = [
    '*EL PALACIO DE LA HOJUELA*',
    es ? `Hola ${r.name}, este es tu pedido:` : `Hi ${r.name}, here is your order:`,
    `• ${[r.type, r.size].filter(Boolean).join(' – ')}`,
    r.flavor && `• ${t('flavor')}: ${r.flavor}`,
    r.deco && `• ${t('deco')}: ${r.deco}`,
    `• ${t('deliv')}: ${dayName(r.date).replace(t('today') + ' · ', '')}${r.time ? ' ' + r.time : ''}`,
    r.addr && `• ${t('addr')}: ${r.addr}`,
    `• ${t('price')}: ${money(r.price)} | ${t('dep')}: ${money(r.dep)} | ${t('bal')}: ${money(r.price - r.dep)}`
  ].filter(Boolean);
  return 'https://wa.me/' + num + '?text=' + encodeURIComponent(lines.join('\n'));
}

// ---------- printing ----------
// Normal page, or POS ticket for thermal printers (58 mm / 80 mm roll).
const PAPER = { pos58: { paper: 58, print: 48, base: 9.5, h1: 13 }, pos80: { paper: 80, print: 72, base: 11, h1: 15.5 } };
function pageCss(css) {
  let el = $('pageCss');
  if (!el) { el = document.createElement('style'); el.id = 'pageCss'; document.head.appendChild(el); }
  el.textContent = css;
}
const shortId = id => String(id || '').replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();
const stamp = () => new Date().toLocaleString(loc(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const tkRow = (a, b, strong) => `<div class="tr${strong ? ' big' : ''}"><span>${a}</span><span>${b}</span></div>`;
function imgsHtml(list, urls) {
  return list.map(i => { const u = URL.createObjectURL(new Blob([i.data], { type: i.mime })); urls.push(u); return `<img src="${u}" alt="">`; }).join('');
}
function ticketOrder(o, pics, urls) {
  const day = dayName(o.date).replace(t('today') + ' · ', '');
  const imgs = S.posPhotos ? imgsHtml(pics, urls) : '';
  return `<div class="tk">
    <div class="c b">${esc(t('tkOrder'))} #${esc(shortId(o.id))}</div>
    <div class="c">${esc(t('deliv'))}: <b>${esc(day)}${o.time ? ' · ' + esc(o.time) : ''}</b></div>
    <hr>
    <div><b>${esc(t('cust'))}:</b> ${esc(o.name)}</div>
    ${o.phone ? `<div><b>${esc(t('tkPhone'))}:</b> ${esc(o.phone)}</div>` : ''}
    ${o.addr ? `<div><b>${esc(t('tkPlace'))}:</b> ${esc(o.addr)}</div>` : ''}
    <hr>
    <div class="b">${esc(o.type)}</div>
    ${o.size ? `<div>${esc(t('size'))}: ${esc(o.size)}</div>` : ''}
    ${o.flavor ? `<div>${esc(t('flavor'))}: ${esc(o.flavor)}</div>` : ''}
    ${o.deco ? `<div>${esc(t('deco'))}: ${esc(o.deco)}</div>` : ''}
    ${o.notes ? `<div>${esc(t('notes'))}: ${esc(o.notes)}</div>` : ''}
    ${imgs ? `<div class="pics">${imgs}</div>` : ''}
    <hr>
    ${tkRow(esc(t('price')), money(o.price))}${tkRow(esc(t('dep')), money(o.dep))}${tkRow(esc(t('bal')).toUpperCase(), money(o.price - o.dep), true)}
    <hr>
    <div>${esc(t('status'))}: ${esc(t(o.status))}</div>
    <div class="sm">${esc(t('tkPrinted'))}: ${esc(stamp())}</div>
    ${S.posFooter !== '' ? `<div class="c foot">${esc(S.posFooter == null ? t('posFooterDef') : S.posFooter)}</div>` : ''}
  </div>`;
}
function ticketDay(rows, title) {
  const total = rows.reduce((a, o) => a + (o.price - o.dep), 0);
  return `<div class="c">${esc(title)}</div><hr>` + rows.map(o => `<div class="tko">
      <div class="b">${esc(o.time || '—')} · ${esc(o.name)}</div>
      <div>${esc([o.type, o.size, o.flavor].filter(Boolean).join(' · '))}</div>
      ${o.deco ? `<div class="sm">${esc(o.deco)}</div>` : ''}
      ${tkRow(esc(t(o.status)), esc(t('bal')) + ' ' + money(o.price - o.dep))}
    </div><hr>`).join('') +
    tkRow(esc(t('tkCount')), String(rows.length)) + tkRow(esc(t('tkTotalBal')), money(total), true) +
    `<div class="sm">${esc(t('tkPrinted'))}: ${esc(stamp())}</div>`;
}
function sheetHtml(rows, title, pics, urls) {
  return `<div class="sub">${esc(title)}</div>` + rows.map(o => {
    const imgs = imgsHtml(pics[o.id], urls);
    return `<div class="po"><b>${esc(o.time || '—')} · ${esc(o.name)}</b>${o.phone ? ' · ' + esc(o.phone) : ''}<br>
      ${esc([o.type, o.size, o.flavor].filter(Boolean).join(' · '))}<br>
      ${o.deco ? esc(t('deco')) + ': ' + esc(o.deco) + '<br>' : ''}${o.addr ? esc(t('addr')) + ': ' + esc(o.addr) + '<br>' : ''}
      ${esc(t('price'))}: ${money(o.price)} · ${esc(t('dep'))}: ${money(o.dep)} · <b>${esc(t('bal'))}: ${money(o.price - o.dep)}</b> · ${esc(t(o.status))}
      ${o.notes ? '<br>' + esc(t('notes')) + ': ' + esc(o.notes) : ''}${imgs ? '<div>' + imgs + '</div>' : ''}</div>`;
  }).join('');
}
async function printOrders(rows, title, single) {
  const urls = [];
  const pics = {};
  for (const o of rows) pics[o.id] = await DB.images(o.id);
  const P = PAPER[S.printer];
  const box = $('print');
  box.className = P ? 'pos ' + S.printer : '';
  const head = '<h1>EL PALACIO DE LA HOJUELA</h1>';
  box.innerHTML = head + (P ? (single ? ticketOrder(rows[0], pics[rows[0].id], urls) : ticketDay(rows, title)) : sheetHtml(rows, title, pics, urls));
  await Promise.all([...box.querySelectorAll('img')].map(im => (im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; }))));
  if (P) {
    // measure the ticket so the page is exactly as long as the receipt
    box.style.setProperty('--pw', P.print + 'mm');
    box.style.setProperty('--fb', P.base + 'pt');
    box.style.setProperty('--fh', P.h1 + 'pt');
    box.classList.add('measure');
    const hmm = Math.ceil(box.getBoundingClientRect().height * 25.4 / 96) + 8;
    box.classList.remove('measure');
    pageCss(`@media print{@page{size:${P.paper}mm ${Math.max(40, hmm)}mm;margin:0}}`);
  } else {
    pageCss('@media print{@page{margin:14mm}}');
  }
  const done = () => { urls.forEach(u => URL.revokeObjectURL(u)); box.innerHTML = ''; box.className = ''; };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
}

// ---------- sync / backup actions ----------
const deliver = (blob, name, title, text) => (S.dev === 'pc' ? (BK.download(blob, name), 'downloaded') : BK.share(blob, name, title, text));
function pickFile(accept, multiple = false) {
  return new Promise(res => {
    const inp = $('fileIn');
    inp.value = ''; inp.accept = accept; inp.multiple = multiple;
    inp.onchange = () => res([...inp.files]);
    inp.click();
  });
}
async function doBackup(auto) {
  const unitId = unitList().some(u => u.id === S.unit) ? S.unit : 'internal';
  const label = unitLabel(unitId);
  if (!auto && $('bkProg')) $('bkProg').classList.remove('hide');
  try {
    const r = await BK.run({ unitId, unitName: label, auto, settings: S, fromClick: !auto });
    if (r.ok) {
      if (!auto) toast(r.used === 'downloads' ? t('downloadedOk', { f: r.name }) : t('savedIn', { u: r.used === 'internal' ? t('unitInternal') : label, f: r.name }));
    } else {
      toast(r.note === 'perm' ? t('permLost', { u: label }) : t('bkFallback', { u: label }), () => openSheet('backup'), 8000);
    }
  } catch (e) {
    console.error(e);
    toast(t('bkFallback', { u: label }));
  }
  if (auto) { S.lastAuto = Date.now(); saveS(); }
  await DB.flush();
  if (curSheet === 'backup') SHEETS.backup();
}
function checkAuto() {
  if (!S.auto) return;
  if (!S.lastAuto) { S.lastAuto = Date.now(); saveS(); return; }
  if (Date.now() - S.lastAuto >= TWO_H) doBackup(true);
}

// ---------- direct connection (QR + local network) ----------
let LINK = null;
const me = () => ({ id: S.deviceId, name: S.deviceName });
function qrSvg(text) {
  // eslint-disable-next-line no-undef
  const q = qrcode(0, 'L');
  q.addData(text, 'Byte');
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 4, scalable: true, alt: 'QR' });
}
function stopCam() {
  if (!LINK) return;
  if (LINK.raf) { cancelAnimationFrame(LINK.raf); LINK.raf = 0; }
  if (LINK.stream) { LINK.stream.getTracks().forEach(tr => tr.stop()); LINK.stream = null; }
}
function linkCleanup() {
  if (!LINK) return;
  stopCam();
  LINK.timers.forEach(clearTimeout);
  if (LINK.pc) P2P.close(LINK.pc);
  if (LINK.lock) LINK.lock.release().catch(() => {});
  LINK = null;
}
async function linkBegin(role) {
  if (curSheet !== 'link') { openSheet('link', 'busy'); cleanup.push(linkCleanup); }
  linkCleanup();
  LINK = { role, timers: [], stream: null, raf: 0, pc: null };
  try { if (navigator.wakeLock) LINK.lock = await navigator.wakeLock.request('screen'); } catch (e) { /* not available */ }
  return LINK;
}
const linkAlive = L => L && LINK === L && curSheet === 'link';
function linkError(L, e) {
  if (!linkAlive(L)) return;
  const m = (e && e.message) || '';
  console.warn('link', m);
  const key = m === 'cam' ? 'linkErrCam' : m === 'notcode' ? 'linkErrCode' : m === 'self' ? 'linkErrSelf' : m === 'bothHost' ? 'linkErrBothHost' : m === 'isAnswer' ? 'linkErrIsAnswer' : m === 'notForMe' ? { key: 'linkErrNotFor', dev: e.peerName || '' } : m.startsWith('peer:') ? 'linkErrPeer' : (L.quick || (L.role === 'join' && m === 'timeout')) ? 'linkErrQuick' : 'linkErrNet';
  stopCam();
  if (L.pc) { P2P.close(L.pc); L.pc = null; }
  SHEETS.link('error', key);
}
function watchPc(L, pc) {
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') linkError(L, new Error('failed')); });
}
async function camPrime() {
  // a camera permission lets the browser share real local addresses, which connects more reliably
  try { const st = await navigator.mediaDevices.getUserMedia({ video: true }); st.getTracks().forEach(tr => tr.stop()); } catch (e) { /* no camera: still works on most networks */ }
}
async function scanInto(L, onCode) {
  const vid = $('lkVid');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) { throw new Error('cam'); }
  if (!linkAlive(L)) { stream.getTracks().forEach(tr => tr.stop()); return; }
  L.stream = stream;
  vid.srcObject = stream;
  try { await vid.play(); } catch (e) { /* autoplay */ }
  let det = null;
  try {
    // eslint-disable-next-line no-undef
    if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) det = new BarcodeDetector({ formats: ['qr_code'] });
  } catch (e) { det = null; }
  const c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true });
  let last = 0, busy = false;
  const tick = async ts => {
    if (!linkAlive(L) || !L.stream) return;
    L.raf = requestAnimationFrame(tick);
    if (busy || ts - last < 160 || vid.readyState < 2 || !vid.videoWidth) return;
    last = ts; busy = true;
    try {
      let text = null;
      if (det) { const r = await det.detect(vid); if (r && r[0]) text = r[0].rawValue; }
      if (!text) {
        const sc = Math.min(1, 960 / Math.max(vid.videoWidth, vid.videoHeight));
        c.width = Math.round(vid.videoWidth * sc); c.height = Math.round(vid.videoHeight * sc);
        ctx.drawImage(vid, 0, 0, c.width, c.height);
        // eslint-disable-next-line no-undef
        const r = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
        if (r) text = r.data;
      }
      if (text && P2P.isCode(text) && linkAlive(L) && L.stream) { stopCam(); tick2(); onCode(text); }
    } catch (e) { /* keep scanning */ } finally { busy = false; }
  };
  const tick2 = () => { if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { /* ignore */ } };
  L.raf = requestAnimationFrame(tick);
}
const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
let CERT = null;
async function identity() {
  if (!CERT) CERT = await P2P.certificate(() => FS.getHandle('rtc-cert'), c => FS.saveHandle('rtc-cert', c));
  if (!S.ice || !S.ice.u || !S.ice.p) { S.ice = P2P.newCreds(); saveS(); }
  return { cert: CERT, creds: S.ice, fp: P2P.fingerprint(CERT) };
}
async function linkHost(forceNew) {
  const L = await linkBegin('host');
  SHEETS.link('busy');
  await camPrime();
  try {
    const idt = await identity();
    const peer = !forceNew && S.peer && S.peer.u ? S.peer : null;
    const h = await P2P.host(me(), idt.cert, peer);
    if (!linkAlive(L)) { P2P.close(h.pc); return; }
    L.pc = h.pc; L.h = h; L.quick = h.quick; watchPc(L, h.pc);
    SHEETS.link('hostShow', { code: h.code, quick: h.quick, peer: peer ? peer.name : '' });
    if (h.quick) {
      const dc = await P2P.opened(await h.channel, 180000);
      await linkRun(L, dc, peer.name);
    }
  } catch (e) { linkError(L, e); }
}
async function linkScanAnswer() {
  const L = LINK;
  if (!L || !L.h || L.quick) return;
  SHEETS.link('scan', { purpose: 'answer' });
  try {
    await scanInto(L, async text => {
      try {
        SHEETS.link('busy', 'connecting');
        const peer = await L.h.accept(text);
        const dc = await P2P.opened(await L.h.channel, 25000);
        await linkRun(L, dc, peer.name);
      } catch (e) { linkError(L, e); }
    });
  } catch (e) { linkError(L, e); }
}
async function linkJoin() {
  const L = await linkBegin('join');
  SHEETS.link('scan', { purpose: 'offer' });
  try {
    const idt = await identity();
    await scanInto(L, async text => {
      try {
        SHEETS.link('busy');
        const j = await P2P.join(text, me(), idt.cert, idt.creds);
        if (!linkAlive(L)) { P2P.close(j.pc); return; }
        L.pc = j.pc; watchPc(L, j.pc);
        if (j.quick) SHEETS.link('busy', { key: 'connectingTo', dev: j.peer.name });
        else SHEETS.link('joinShow', { code: j.code, peer: j.peer });
        const dc = await P2P.opened(await within(j.channel, j.quick ? 30000 : 180000), 30000);
        await linkRun(L, dc, j.peer.name);
      } catch (e) {
        if (e && e.message === 'notForMe') { L.notFor = e.peerName; }
        linkError(L, e);
      }
    });
  } catch (e) { linkError(L, e); }
}
// The link screen hands the open connection over to the live session.
async function linkRun(L, dc, peerName) {
  if (!linkAlive(L)) return;
  const pc = L.pc;
  L.pc = null;          // the live session owns it now; closing the screen keeps it
  stopCam();
  if (L.lock) { L.lock.release().catch(() => {}); L.lock = null; }
  SHEETS.link('transfer', { peer: peerName });
  liveStart(pc, dc, peerName);
}

// ---------- live connection: stays open, passes changes by itself ----------
let LIVE = null;
function liveStart(pc, dc, peerName) {
  if (LIVE) liveStop('replaced');
  const pct = (a, b) => (b ? Math.min(100, Math.round(a / b * 100)) : 100) + '%';
  const lv = { pc, dc, peer: peerName, since: Date.now(), lastSync: 0, timer: null, lock: null, synced: false };
  LIVE = lv;
  lv.session = new P2P.Session(dc, {
    makePackage: () => SY.buildZip(false, me()),
    receivePackage: async blob => {
      const r = await SY.importFile(blob, S.deviceId);
      for (const id of r.touched) await DB.writeOrderFile(id);
      await DB.flush();
      return r;
    },
    hasList: SY.hasList,
    applyHas: list => { const n = SY.applyHas(list); DB.flush(); return n; },
    pairInfo: () => ({ id: S.deviceId, name: S.deviceName, u: S.ice.u, p: S.ice.p, fp: P2P.fingerprint(CERT) }),
    onEvent: (type, d) => liveEvent(lv, type, d, pct)
  });
  pc.addEventListener('connectionstatechange', () => { if (['failed', 'closed'].includes(pc.connectionState) && LIVE === lv) liveStop('lost'); });
  lv.session.start();
  liveAwake();
  updateLive();
}
function liveEvent(lv, type, d, pct) {
  if (LIVE !== lv) return;
  if (type === 'pair') {
    if (d.id && d.u && d.p && d.fp) { S.peer = { id: String(d.id), name: String(d.name || ''), u: String(d.u), p: String(d.p), fp: String(d.fp) }; lv.peer = S.peer.name || lv.peer; saveS(); updateLive(); }
  } else if (type === 'progress') {
    if (d.total != null && $('lkSend')) { $('lkSend').style.width = pct(d.sent, d.total); if ($('lkSendL')) $('lkSendL').textContent = d.count ? t(d.count === 1 ? 'sendingN1' : 'sendingN', { n: d.count }) : t('sending0'); }
    if (d.gotTotal != null && $('lkRecv')) $('lkRecv').style.width = pct(d.got, d.gotTotal);
    if (d.peerCount != null && $('lkRecvL')) $('lkRecvL').textContent = t('receiving') + ' · ' + d.peerCount;
  } else if (type === 'synced') {
    lv.synced = true; lv.lastSync = Date.now();
    S.lastSent = Date.now(); S.lastRecv = { at: Date.now(), from: d.received.from }; saveS();
    render(); updateLive();
    if (curSheet === 'link') SHEETS.link('done', d);
    else toast(t('linkDoneT'));
  } else if (type === 'received') {
    lv.lastSync = Date.now();
    S.lastRecv = { at: Date.now(), from: d.from }; saveS();
    render(); updateLive();
    const parts = [[d.added, 'recvNew'], [d.updated, 'recvUpd'], [d.deleted, 'recvDel']].filter(([n]) => n).map(([n, k]) => t(n === 1 ? k + '1' : k, { n }));
    if (parts.length) toast(t('liveGot', { dev: lv.peer, what: parts.join(', ') }), null, 6000);
    if (curSheet === 'sync') SHEETS.sync();
  } else if (type === 'sent' || type === 'confirmed') {
    lv.lastSync = Date.now();
    if (type === 'sent') { S.lastSent = Date.now(); saveS(); }
    render(); updateLive();
    if (curSheet === 'sync') SHEETS.sync();
  } else if (type === 'closed') {
    const was = lv.peer;
    if (LIVE === lv) { LIVE = null; liveAwake(); P2P.close(lv.pc); }
    updateLive();
    if (d.reason !== 'user' && d.reason !== 'replaced') toast(t('liveLost', { dev: was }), () => openSheet('sync'), 9000);
    if (curSheet === 'sync') SHEETS.sync();
    if (curSheet === 'link' && d.reason !== 'user' && !lv.synced) SHEETS.link('error', 'linkErrNet');
  } else if (type === 'problem') console.warn('live', d);
}
function liveStop(reason) {
  if (!LIVE) return;
  const lv = LIVE;
  lv.session.close(reason || 'user');
  if (LIVE === lv) { LIVE = null; P2P.close(lv.pc); }
  liveAwake(); updateLive();
}
function liveNotify() {
  if (!LIVE) return;
  const lv = LIVE;
  clearTimeout(lv.timer);
  lv.timer = setTimeout(() => { if (LIVE === lv) lv.session.push(); }, 1200);
}
async function liveAwake() {
  const want = !!LIVE && S.keepAwake !== false && document.visibilityState === 'visible';
  if (want && !window.__wl) { try { window.__wl = await navigator.wakeLock.request('screen'); window.__wl.addEventListener('release', () => { window.__wl = null; }); } catch (e) { /* not available */ } }
  if (!want && window.__wl) { try { await window.__wl.release(); } catch (e) { /* ignore */ } window.__wl = null; }
}
function updateLive() {
  const b = $('liveB');
  if (!b) return;
  b.classList.toggle('hide', !LIVE);
  if (LIVE) { b.querySelector('span').textContent = t('liveShort'); b.title = t('liveOn', { dev: LIVE.peer }); b.setAttribute('aria-label', t('liveOn', { dev: LIVE.peer })); }
}

// ---------- receiving orders ----------
async function receiveFile(file) {
  try {
    const res = await SY.importFile(file, S.deviceId);
    for (const id of res.touched) await DB.writeOrderFile(id);
    S.lastRecv = { at: Date.now(), from: res.from }; saveS();
    await DB.flush();
    liveNotify();
    if (screen !== 'agenda') go('agenda'); else render();
    if (curSheet !== 'sync') openSheet('sync', 'received', res); else SHEETS.sync('received', res);
    return true;
  } catch (e) {
    const m = e && e.message;
    if (m === 'self') toast(t('selfFile'), null, 7000);
    else if (m === 'backup') toast(t('backupFile'), null, 8000);
    else { if (m !== 'bad') console.error(e); toast(t('badFile'), null, 6000); }
    return false;
  }
}
// Files shared to the app from Android's share menu (installed app only)
async function checkInbox() {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open('palace-inbox');
    const keys = await cache.keys();
    for (const req of keys) {
      const resp = await cache.match(req);
      await cache.delete(req);
      if (resp) await receiveFile(await resp.blob());
    }
  } catch (e) { console.error(e); }
  if (/[?&](received|share-target)/.test(location.search)) history.replaceState(null, '', location.pathname);
}
function wireDrop() {
  let ov = null, depth = 0;
  const hasFile = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  document.addEventListener('dragenter', e => {
    if (!hasFile(e)) return;
    e.preventDefault(); depth++;
    if (!ov) { ov = document.createElement('div'); ov.className = 'dropov'; ov.textContent = t('dropOverlay'); document.body.appendChild(ov); }
  });
  document.addEventListener('dragover', e => { if (hasFile(e)) e.preventDefault(); });
  document.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth && ov) { ov.remove(); ov = null; } });
  document.addEventListener('drop', e => {
    if (!hasFile(e)) return;
    e.preventDefault(); depth = 0;
    if (ov) { ov.remove(); ov = null; }
    const f = e.dataTransfer.files[0];
    if (f) receiveFile(f);
  });
}
function updateSyncBadge() {
  const n = SY.pendingCount();
  const b = $('syncCnt');
  if (!b) return;
  b.textContent = n > 99 ? '99+' : String(n);
  b.classList.toggle('hide', !n);
  $('syncB').setAttribute('aria-label', t('sync') + (n ? ' · ' + t('syncCountAria', { n }) : ''));
}

// ---------- order reminder ----------
// Every S.remMin minutes (while the app is open) shows today's orders that are
// not delivered yet, with a chime, the narrator and, if allowed, a system notice.
let lastRem = Date.now();
const notifState = () => (!('Notification' in window) ? 'none' : Notification.permission);
function chime() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    [0, 0.22, 0.44].forEach((d, i) => {
      const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime + d;
      o.frequency.value = [880, 1175, 1568][i];
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.22);
    });
  } catch (e) { /* no audio */ }
  try { if (navigator.vibrate) navigator.vibrate([120, 80, 120]); } catch (e) { /* not supported */ }
}
function closeReminder() { const r = $('rem'); if (r) r.remove(); }
function showReminder(force) {
  const td = todayIso();
  const tm = new Date(); tm.setDate(tm.getDate() + 1);
  const rows = DB.q("SELECT id, name, time, type, size, flavor, status FROM orders WHERE deleted=0 AND date=? AND status<>'delivered' ORDER BY CASE WHEN time='' THEN 1 ELSE 0 END, time", [td]);
  const tomorrow = DB.one("SELECT COUNT(*) AS n FROM orders WHERE deleted=0 AND date=? AND status<>'delivered'", [iso(tm)]).n;
  if (!rows.length && !force) return false;
  const now = pad(new Date().getHours()) + ':' + pad(new Date().getMinutes());
  closeReminder();
  const el = document.createElement('div');
  el.id = 'rem'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', t('remTitle'));
  el.innerHTML = `<h4>${ICON('pending')}<span>${esc(t('remTitle'))}</span></h4>
    <div>${rows.length ? esc(t('remToday', { n: rows.length })) : esc(t('remNone'))}</div>
    <ul>${rows.slice(0, 8).map(o => `<li><button data-id="${esc(o.id)}" style="--c:var(--c-${esc(o.status)})"><b>${esc(o.time || t('remNoTime'))}</b><span>${esc(o.name)}${o.time && o.time < now ? ` · <span class="late">${esc(t('remLate'))}</span>` : ''}</span><small>${esc([o.type, o.size, o.flavor].filter(Boolean).join(' · '))} · ${esc(t(o.status))}</small></button></li>`).join('')}</ul>
    ${rows.length > 8 ? `<div class="hint">+${rows.length - 8}</div>` : ''}
    <div class="foot"><span>${tomorrow ? esc(t('remTomorrow', { n: tomorrow })) : ''}${S.remOn ? (tomorrow ? ' · ' : '') + esc(t('remNext', { n: S.remMin })) : ''}</span><button class="btn" data-ok>${esc(t('remOk'))}</button></div>`;
  document.body.appendChild(el);
  el.querySelector('[data-ok]').onclick = closeReminder;
  el.querySelector('ul').addEventListener('click', e => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    closeReminder();
    if (screen !== 'agenda') go('agenda');
    openSheet('order', b.dataset.id);
  });
  chime();
  const msg = rows.length ? t('remToday', { n: rows.length }) + (rows[0].time ? ' · ' + rows[0].time + ' ' + rows[0].name : '') : t('remNone');
  speak(t('remTitle') + '. ' + msg);
  if (rows.length && notifState() === 'granted' && document.visibilityState === 'hidden' && navigator.serviceWorker && navigator.serviceWorker.controller) {
    navigator.serviceWorker.ready.then(reg => reg.showNotification(t('remTitle'), {
      body: rows.slice(0, 4).map(o => (o.time || t('remNoTime')) + ' · ' + o.name).join('\n'),
      icon: 'icons/icon-192.png', badge: 'icons/icon-48.png', tag: 'palace-reminder', renotify: true
    })).catch(() => {});
  }
  return true;
}
function checkReminder() {
  if (!S.remOn) return;
  const every = Math.max(1, parseInt(S.remMin, 10) || 60) * 60000;
  if (Date.now() - lastRem >= every) { lastRem = Date.now(); showReminder(false); }
}

// ---------- event wiring: sheet ----------
const ACT = {
  close: () => closeSheet(),
  admin: () => openSheet('admin'),
  set: b => {
    const k = b.dataset.k, v = b.dataset.v;
    S[k] = v;
    if (k === 'dev') S.input = v === 'pc' ? 'mouse' : 'touch';
    if (k === 'dev') F.limit = 0;
    saveS(); applySet(); SHEETS[curSheet]();
  },
  flip: b => {
    const k = b.dataset.k;
    S[k] = !S[k];
    if (k === 'auto' && S[k]) S.lastAuto = Date.now();
    if (k === 'remOn') lastRem = Date.now();
    if (k === 'keepAwake') liveAwake();
    saveS(); applySet(); SHEETS[curSheet]();
  },
  pal: b => { S.col = { ...PAL[b.dataset.p] }; saveS(); applySet(); SHEETS.admin(); },
  bgPick: async () => {
    const [f] = await pickFile('image/*');
    if (!f) return;
    try {
      const bytes = await fileToJpeg(f, 1920, 0.85);
      await FS.put('bg.jpg', bytes);
      await loadBg();
      S.bg = 'img'; saveS(); applySet(); SHEETS.admin();
    } catch (e) { toast(t('bgErr')); }
  },
  flavMove: b => {
    const l = DB.flavors(), i = +b.dataset.i, j = i + +b.dataset.d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    DB.setFlavors(l); SHEETS.admin();
  },
  flavDel: b => { const l = DB.flavors(); l.splice(+b.dataset.i, 1); DB.setFlavors(l); SHEETS.admin(); },
  send: async b => {
    if (b.disabled) return;
    b.disabled = true;
    const keep = b.innerHTML;
    b.innerHTML = `${ICON('pending')}<span><b>${esc(t('working'))}</b></span>`;
    let res;
    try { res = await SY.buildZip(b.dataset.all === '1', { id: S.deviceId, name: S.deviceName }); }
    catch (e) { console.error(e); toast(t('sendErr')); b.disabled = false; b.innerHTML = keep; return; }
    const name = SY.fileName({ name: S.deviceName });
    const how = await deliver(res.blob, name, t('shareTitle'), t('shareText'));
    if (curSheet !== 'sync') return;
    if (how === 'cancelled') { b.disabled = false; b.innerHTML = keep; return; }
    S.lastSent = Date.now(); saveS();
    SHEETS.sync('sent', { how, name });
  },
  linkHost: () => linkHost(false),
  linkNew: () => { const role = LINK ? LINK.role : 'host'; if (role === 'join' && curSheet === 'link') { linkJoin(); } else linkHost(true); },
  liveStop: () => { liveStop('user'); if (curSheet === 'link') closeSheet(); else if (curSheet === 'sync') SHEETS.sync(); },
  livePush: () => { if (LIVE) { LIVE.session.push(); toast(t('livePushing')); } },
  unpair: () => confirmBox(t('unpairQ', { dev: S.peer ? S.peer.name : '' }), t('unpairYes'), () => { S.peer = null; saveS(); if (curSheet === 'sync') SHEETS.sync(); }),
  linkJoin: () => linkJoin(),
  linkScanAnswer: () => linkScanAnswer(),
  linkBack: () => { linkCleanup(); openSheet('sync'); },
  linkRetry: () => { const role = LINK ? LINK.role : 'host'; const fresh = LINK && LINK.quick === false && role === 'host'; linkCleanup(); if (role === 'join') linkJoin(); else linkHost(fresh); },
  linkFile: () => { linkCleanup(); openSheet('sync'); const d = $('sheet').querySelector('details.more'); if (d) d.open = true; },
  recv: async () => {
    const [f] = await pickFile('.zip,.json,application/zip,application/json');
    if (f) await receiveFile(f);
  },
  unit: async b => {
    const id = b.dataset.id;
    S.unit = id; saveS();
    if (id !== 'internal' && id !== 'downloads') await BK.permission(id, true);
    SHEETS.backup();
  },
  unitDel: b => {
    const id = b.dataset.id;
    const u = S.units.find(x => x.id === id);
    confirmBox(t('removeUnit') + ': ' + (u ? u.name : ''), t('removeUnit'), async () => {
      await BK.removeUnit(id);
      S.units = S.units.filter(x => x.id !== id);
      if (S.unit === id) S.unit = 'internal';
      saveS(); SHEETS.backup();
    });
  },
  bkNow: () => doBackup(false),
  csv: () => {
    const rows = DB.q('SELECT * FROM orders WHERE deleted=0 ORDER BY date, time').map(o => ({ ...o, statusLabel: t(o.status) }));
    const labels = [t('date'), t('time'), t('name'), t('phoneF'), t('type'), t('size'), t('flavor'), t('deco'), t('addr'), t('price') + ' ' + S.cur, t('dep') + ' ' + S.cur, t('bal') + ' ' + S.cur, t('status'), t('notes')];
    const blob = BK.csv(rows, labels, plainMoney);
    deliver(blob, 'palacio_pedidos_' + BK.stamp() + '.csv', 'Excel');
  },
  json: () => {
    const data = { app: 'palace-agenda', kind: 'full', v: 1, created: new Date().toISOString(), flavors: DB.flavors(), orders: DB.q('SELECT * FROM orders') };
    deliver(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), 'palacio_pedidos_' + BK.stamp() + '.json', 'JSON');
  },
  shareBk: async b => {
    b.disabled = true;
    try {
      const blob = await BK.makeZip(S);
      await BK.share(blob, 'palacio_respaldo_' + BK.stamp() + '.zip', 'The Palace Agenda');
    } finally { b.disabled = false; }
  },
  restore: async () => {
    const [f] = await pickFile('.zip,.sqlite,application/zip');
    if (!f) return;
    let bk;
    try { bk = await BK.readBackup(f); if (!DB.validBytes(bk.db)) throw new Error('bad'); } catch (e) { toast(t('restoreBad')); return; }
    confirmBox(t('restoreConfirm'), t('yes'), async () => {
      const keep = { deviceId: S.deviceId, deviceName: S.deviceName, units: S.units, unit: S.unit, dev: S.dev, input: S.input, lastAuto: S.lastAuto };
      try {
        await BK.restoreImages(bk.images);
        await DB.replaceWith(bk.db);
        S = { ...DEF, ...DB.getSetting('app', {}), ...keep };
        S.col = { ...PAL.pClassic, ...(S.col || {}) };
        saveS();
        await DB.flush();
        applySet();
        closeSheet();
        toast(t('restoreDone'));
      } catch (e) { console.error(e); toast(t('restoreBad')); }
    });
  },
  printDay: b => { const d = b.dataset.d; closeSheet(); printOrders(DB.q("SELECT * FROM orders WHERE deleted=0 AND date=? ORDER BY CASE WHEN time='' THEN 1 ELSE 0 END, time", [d]), t('printDay') + ' · ' + dayName(d).replace(t('today') + ' · ', '')); },
  notifAsk: async () => {
    try { await Notification.requestPermission(); } catch (e) { /* ignore */ }
    SHEETS.admin();
  },
  remTest: () => showReminder(true),
  printOrder: () => { if (ED && ED.id) { const o = DB.getOrder(ED.id); printOrders([o], dayName(o.date).replace(t('today') + ' · ', ''), true); } },
  delOrder: () => {
    const id = ED && ED.id;
    if (!id) return;
    confirmBox(t('confirmDel'), t('del'), async () => {
      await DB.deleteOrder(id);
      try { await DB.writeOrderFile(id); } catch (e) { console.error(e); }
      await DB.flush();
      closeSheet();
      toast(t('deletedT'));
      liveNotify();
    });
  },
  addImg: async () => {
    const files = await pickFile('image/*', true);
    if (!ED) return;
    for (const f of files) {
      if (ED.imgs.length >= MAX_PHOTOS) { toast(t('maxPhotos')); break; }
      try {
        const data = await fileToJpeg(f);
        if (!ED) return;
        ED.imgs.push({ id: DB.uid(), mime: 'image/jpeg', data, url: URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })) });
      } catch (e) { toast(t('bgErr')); }
    }
    renderPhotos();
  },
  rmImg: b => { const n = +b.dataset.n; const [im] = ED.imgs.splice(n, 1); if (im) URL.revokeObjectURL(im.url); renderPhotos(); },
  viewImg: b => {
    const v = document.createElement('div');
    v.className = 'viewer'; v.innerHTML = `<img src="${b.src}" alt="">`;
    v.onclick = () => v.remove();
    document.body.appendChild(v);
  }
};
const CHANGE = {
  devName: el => { S.deviceName = el.value.trim().slice(0, 40) || S.deviceName; el.value = S.deviceName; saveS(); },
  max: el => { const n = Math.min(99, Math.max(1, parseInt(el.value, 10) || 1)); S.max = n; el.value = n; saveS(); },
  rate: el => { const n = Number(el.value); if (n > 0 && isFinite(n)) S.rate = n; el.value = rate(); saveS(); },
  flavRename: el => {
    const l = DB.flavors(), i = +el.dataset.i, v = el.value.trim();
    if (!v) { el.value = l[i]; return; }
    if (v !== l[i] && l.includes(v)) { $('flvErr').textContent = t('flavDup'); el.value = l[i]; return; }
    l[i] = v; DB.setFlavors(l);
  },
  flavSel: el => { const other = el.value === '__other'; $('o_flavorTxt').classList.toggle('hide', !other); if (other) $('o_flavorTxt').focus(); },
  printDay: el => { if (/^\d{4}-\d{2}-\d{2}$/.test(el.value)) SHEETS.print(el.value); },
  remMin: el => { const n = Math.min(720, Math.max(1, parseInt(el.value, 10) || 60)); S.remMin = n; el.value = n; lastRem = Date.now(); saveS(); },
  posFooter: el => { S.posFooter = el.value.trim().slice(0, 80); saveS(); }
};
const INPUT = {
  col: el => { S.col[el.dataset.k] = el.value; applySet(false); },
  bal: () => {
    const r = readForm();
    $('balV').textContent = money((r.price || 0) - (r.dep || 0));
  }
};
const FORMS = {
  pass: () => {
    if ($('pw').value === PASS) { adminOk = true; SHEETS.admin(); }
    else { $('pwErr').textContent = t('wrong'); speak(t('wrong')); $('pw').select(); }
  },
  flavAdd: () => {
    const v = $('flvNew').value.trim();
    if (!v) return;
    const l = DB.flavors();
    if (l.includes(v)) { $('flvErr').textContent = t('flavDup'); return; }
    l.push(v); DB.setFlavors(l); SHEETS.admin();
    setTimeout(() => $('flvNew') && $('flvNew').focus(), 30);
  },
  unitAdd: async () => {
    const name = $('unitName').value.trim() || t('unitNameDef');
    try {
      const u = await BK.addUnit(name);
      S.units = [...S.units, u];
      S.unit = u.id;
      saveS();
      SHEETS.backup();
    } catch (e) { if (e && e.name !== 'AbortError') toast(t('noFolderSupport')); }
  },
  order: () => saveOrderForm()
};
function wireSheet() {
  const sh = $('sheet');
  sh.addEventListener('click', e => {
    const wa = e.target.closest('#waL');
    if (wa) {
      const href = waHref();
      if (!href) { e.preventDefault(); $('oErr').textContent = t('noPhone'); speak(t('noPhone')); }
      else wa.href = href;
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const f = ACT[b.dataset.act];
    if (f) { e.preventDefault(); Promise.resolve(f(b, e)).catch(err => { console.error(err); }); }
  });
  sh.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && CHANGE[el.dataset.change]) CHANGE[el.dataset.change](el); });
  sh.addEventListener('input', e => {
    const el = e.target.closest('[data-input]');
    if (el && INPUT[el.dataset.input]) INPUT[el.dataset.input](el);
  });
  sh.addEventListener('change', e => { const el = e.target.closest('[data-input="col"]'); if (el) saveS(); });
  sh.addEventListener('submit', e => { e.preventDefault(); const fm = e.target.closest('[data-form]'); if (fm && FORMS[fm.dataset.form]) Promise.resolve(FORMS[fm.dataset.form]()).catch(err => console.error(err)); });
  $('scrim').addEventListener('click', e => { if (e.target === $('scrim') && curSheet !== 'order') closeSheet(); });
}

// ---------- event wiring: screens ----------
function wireScreens() {
  $('helpB').onclick = () => openSheet('help');
  $('setB').onclick = $('setB2').onclick = () => openSheet('settings');
  $('openB').onclick = () => go('agenda');
  $('homeB').onclick = () => go('home');
  $('vList').onclick = () => setView('list');
  $('vCal').onclick = () => setView('cal');
  $('prevM').onclick = () => { cm = new Date(cm.getFullYear(), cm.getMonth() - 1, 1); render(); };
  $('nextM').onclick = () => { cm = new Date(cm.getFullYear(), cm.getMonth() + 1, 1); render(); };
  $('todayB').onclick = () => { const d = new Date(); cm = new Date(d.getFullYear(), d.getMonth(), 1); sel = todayIso(); render(); };
  $('newB').onclick = () => openSheet('order');
  $('syncB').onclick = () => openSheet('sync');
  $('bkB').onclick = () => openSheet('backup');
  $('prB').onclick = () => openSheet('print');
  $('liveB').onclick = () => openSheet('sync');
  $('moreB').onclick = () => { F.limit = (F.limit || pageSize()) + pageSize(); renderList(); };
  $('clr').onclick = () => { Object.assign(F, { q: '', st: 'all', when: 'up', hour: '', flavor: '', size: '', limit: 0 }); $('q').value = ''; renderList(); };
  let qt = null;
  $('q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { F.q = $('q').value; F.limit = 0; renderList(); }, 150); });
  $('chips').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.st) F.st = b.dataset.st;
    if (b.dataset.when) F.when = b.dataset.when;
    F.limit = 0; renderList();
  });
  const fl = { fHour: 'hour', fFlavor: 'flavor', fSize: 'size', fSort: 'sort' };
  for (const [id, k] of Object.entries(fl)) $(id).addEventListener('change', () => { F[k] = $(id).value; F.limit = 0; renderList(); });
  const openCard = e => { const c = e.target.closest('.ord'); if (c) openSheet('order', c.dataset.id); };
  $('list').addEventListener('click', openCard);
  $('dayList').addEventListener('click', openCard);
  $('cal').addEventListener('click', e => { const b = e.target.closest('[data-day]'); if (b) { sel = b.dataset.day; renderCal(); } });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const v = document.querySelector('.viewer'); if (v) { v.remove(); return; }
      if ($('rem')) { closeReminder(); return; }
      const c = [...document.querySelectorAll('.scrim')].find(s => s.id !== 'scrim'); if (c) { c.remove(); return; }
      if (curSheet) { closeSheet(); return; }
      return;
    }
    if (S.input !== 'mouse' || curSheet || document.querySelector('.scrim:not(#scrim)')) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (/INPUT|SELECT|TEXTAREA/.test(tag)) { if (e.key === 'Enter' && document.activeElement.id === 'q') document.activeElement.blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (screen === 'home') { if (k === 'enter') { e.preventDefault(); go('agenda'); } return; }
    const act = {
      n: () => openSheet('order'), l: () => setView('list'), a: () => setView('cal'),
      t: () => { setView('cal'); $('todayB').click(); }, '/': () => { setView('list'); $('q').focus(); },
      arrowleft: () => view === 'cal' && $('prevM').click(), arrowright: () => view === 'cal' && $('nextM').click()
    }[k];
    if (act) { e.preventDefault(); act(); }
  });
}

// ---------- install / offline ----------
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('installB').classList.remove('hide'); });
window.addEventListener('appinstalled', () => { installEvt = null; $('installB').classList.add('hide'); });
function wireInstall() {
  $('installB').onclick = async () => {
    if (!installEvt) return;
    installEvt.prompt();
    try { await installEvt.userChoice; } catch (e) { /* ignore */ }
    installEvt = null; $('installB').classList.add('hide');
  };
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(reg => {
      const ask = w => toast(t('updateReady'), () => w.postMessage('skip'), 0);
      if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ask(w); });
      });
    }).catch(e => console.warn('sw', e));
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
}

// ---------- start ----------
async function start() {
  try {
    await DB.open();
  } catch (e) {
    console.error(e);
    if (window.__palaceStarted) window.__palaceStarted();
    document.body.innerHTML = '<div style="padding:24px;font:16px/1.5 sans-serif"><h2>The Palace Agenda</h2><p>No se pudo abrir la base de datos en este navegador. Usa Google Chrome o Microsoft Edge actualizados.</p><p>The database could not be opened in this browser. Use an up-to-date Google Chrome or Microsoft Edge.</p></div>';
    return;
  }
  let saved = DB.getSetting('app', null);
  if (!saved) { try { saved = JSON.parse(await FS.get('settings.json', 'text') || 'null'); } catch (e) { saved = null; } }
  saved = saved || {};
  S = { ...DEF, ...saved, col: { ...PAL.pClassic, ...(saved.col || {}) } };
  if (!Array.isArray(S.units)) S.units = [];
  if (!S.dev) S.dev = (matchMedia('(pointer:fine)').matches && innerWidth >= 1024) ? 'pc' : 'tablet';
  if (!S.input) S.input = S.dev === 'pc' ? 'mouse' : 'touch';
  if (!S.deviceId) S.deviceId = DB.uid();
  if (!S.deviceName) S.deviceName = (S.dev === 'pc' ? 'Computador ' : 'Tablet ') + S.deviceId.slice(0, 4).toUpperCase();
  saveS();
  await loadBg();
  wireScreens(); wireSheet(); wireInstall(); wireDrop();
  applySet();
  if (window.__palaceStarted) window.__palaceStarted();
  if (DB.recovered) toast(t('recovered', { n: DB.recovered }), null, 9000);
  if (navigator.storage && navigator.storage.persist) {
    try { const ok = await navigator.storage.persisted() || await navigator.storage.persist(); if (!ok && !S.persistWarned && !matchMedia('(display-mode: standalone)').matches) { S.persistWarned = true; saveS(); toast(t('persistNo'), null, 7000); } } catch (e) { /* ignore */ }
  }
  // make sure every order has its own JSON file (Backup 1)
  for (const r of DB.q('SELECT id FROM orders WHERE json_ver < updated_at')) { try { await DB.writeOrderFile(r.id); } catch (e) { console.error(e); } }
  await DB.flush();
  await checkInbox();
  setInterval(checkAuto, 60 * 1000);
  setInterval(checkReminder, 15 * 1000);
  setTimeout(checkAuto, 5000);
  const save = () => { DB.flush(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); liveAwake(); });
  window.addEventListener('pagehide', () => { save(); if (LIVE) liveStop('user'); });
  window.__palace = { DB, live: () => LIVE, S: () => S, showReminder, checkReminder, setLastRem: v => { lastRem = v; } };
}
start();
