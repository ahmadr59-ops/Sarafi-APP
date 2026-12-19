'use strict';
// ============================================================
// «صرافی» v3.0 — Personal foreign-currency ledger core.
// Rules:
//   • The currency side counts only once confirmed (done);
//   • Cost basis = ONE pooled moving average per currency, shared across all custody locations;
//   • Buy fees add to cost basis; sell fees reduce realized profit;
//   • A sale realises (net toman proceeds − average cost × amount);
//   • A spend costs (amount × average cost) and is reported to «سرمایه» as an expense;
//   • A direct FX swap transfers average Toman cost from source currency to target currency;
//   • Revaluation is never income.
// All internal months are 0-based.
// ============================================================
const APP_VERSION = 'v4.0.0';
const FA = '۰۱۲۳۴۵۶۷۸۹';
const MFA = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const WD = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
const CUR = {
  EUR:{n:'یورو',s:'€'}, USD:{n:'دلار آمریکا',s:'$'}, AED:{n:'درهم امارات',s:'AED'},
  TRY:{n:'لیر ترکیه',s:'₺'}, GBP:{n:'پوند انگلیس',s:'£'}, CAD:{n:'دلار کانادا',s:'CAD'}, CNY:{n:'یوان چین',s:'CNY'}
};
const FX_CODES=Object.keys(CUR);
function currencyCode(c) {
  if(!FX_CODES.includes(c))throw Error('ارز پشتیبانی نمی‌شود');
  return c;
}
function inBook(book,c){
  return ['deals','openings','spends','moves','counts'].some(k=>book[k].some(x=>x.cur===c)) ||
    book.swaps.some(w=>w.fromCur===c||w.toCur===c);
}
function bookCurrencies(book){
  const selected=book.settings.currencies;
  const list=FX_CODES.filter(c=>selected.includes(c)||inBook(book,c));
  return list.length?list:['USD'];
}
const SPEND_CATS = ['سفر', 'خرید', 'خوراک', 'هدیه', 'درمان', 'آموزش', 'سایر'];

function toFa(s) { return String(s).replace(/[0-9]/g, d => FA[d]); }
function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function nf(n) { const r = Math.round(n || 0); const w = Math.abs(r).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '٬'); return toFa((r < 0 ? '-' : '') + w); }
function normDigits(s) { return String(s == null ? '' : s).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }
function toLn(s) { return parseFloat(normDigits(s).replace(/[,،٬\s]/g, '')) || 0; }
function toDec(s) {
  let t = normDigits(s).replace(/[٬\s]/g, '').replace(/[٫/]/g, '.');
  if (!t.includes('.') && /^[^,]*,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  return parseFloat(t.replace(/,/g, '')) || 0;
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
const r2 = n => Math.round(n * 100) / 100;

// ---------------- Jalali calendar ----------------
function gToJ(gy, gm, gd) {
  const g = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979; gy -= gy <= 1600 ? 621 : 1600;
  const g2 = gm > 2 ? gy + 1 : gy;
  let d = (365 * gy) + Math.floor((g2 + 3) / 4) - Math.floor((g2 + 99) / 100) + Math.floor((g2 + 399) / 400) - 80 + gd + g[gm - 1];
  jy += 33 * Math.floor(d / 12053); d %= 12053; jy += 4 * Math.floor(d / 1461); d %= 1461;
  if (d > 365) { jy += Math.floor((d - 1) / 365); d = (d - 1) % 365; }
  const jm = d < 186 ? 1 + Math.floor(d / 31) : 7 + Math.floor((d - 186) / 30);
  const jd = 1 + (d < 186 ? d % 31 : (d - 186) % 30);
  return { y: jy, m: jm, d: jd };
}
// Jalali -> UTC Date, verified against gToJ (returns null for an impossible date)
function jToG(jy, jm0, jd) {
  const off = (jm0 < 6 ? jm0 * 31 : 186 + (jm0 - 6) * 30) + (jd - 1);
  const base = Date.UTC(jy + 621, 2, 21) + off * 864e5;
  for (const k of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
    const dt = new Date(base + k * 864e5);
    const j = gToJ(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    if (j.y === jy && j.m === jm0 + 1 && j.d === jd) return dt;
  }
  return null;
}
function jMonthLen(y, m0) { if (m0 < 6) return 31; if (m0 < 11) return 30; return jToG(y, 11, 30) ? 30 : 29; }
function dayNum(d) { const g = jToG(d.y, d.m, Math.min(d.d, jMonthLen(d.y, d.m))); return Math.round(g.getTime() / 864e5); }
function cmpD(a, b) { return (a.y - b.y) || (a.m - b.m) || (a.d - b.d); }
let NOW_OVERRIDE = null; // tests only
function today() {
  if (NOW_OVERRIDE) return { ...NOW_OVERRIDE };
  const n = new Date(); const j = gToJ(n.getFullYear(), n.getMonth() + 1, n.getDate());
  return { y: j.y, m: j.m - 1, d: j.d, wd: WD[n.getDay()] };
}
function fmtD(d) { return d ? `${toFa(d.d)} ${MFA[d.m]} ${toFa(d.y)}` : '—'; }

// ---------------- State & Migration ----------------
function def() {
  return {
    v: 4,
    settings: {
      theme: 'auto',
      lastBackup: 0,
      currencies: ['USD'],
      watch: [],
      autoRate: true,
      cur: 'USD',
      loc: {},
      locs: [{id:'me',name:'کیف پول'}]
    },
    started: false,
    openings: [],
    rates: [],
    deals: [],
    moves: [],
    spends: [],
    swaps: [],
    counts: [],
    bridge: [],
    bridgeDone: {}
  };
}
let ST = def();

// v1 (euro only) -> v2
function migrateV1(s) {
  if (s.opening) {
    s.openings = [{ cur: 'EUR', sahar: +s.opening.eur || 0, me: 0, cost: +s.opening.cost || 0, date: s.opening.date }];
    s.started = true;
  }
  (s.deals || []).forEach(d => {
    if (d.amt == null) d.amt = +d.eur || 0;
    d.cur = d.cur || 'EUR'; d.loc = d.loc || 'sahar';
    if (d.done == null) d.done = !!(d.eurDone);
    if (d.doneDate === undefined) d.doneDate = d.eurDate || null;
    delete d.eur; delete d.eurDone; delete d.eurDate;
  });
  (s.rates || []).forEach(r => { r.cur = r.cur || 'EUR'; });
  (s.counts || []).forEach(c => {
    if (c.amt == null) c.amt = +c.eur || 0;
    c.cur = c.cur || 'EUR'; c.loc = c.loc || 'sahar';
    delete c.eur;
  });
  delete s.opening;
  s.v = 2;
  return s;
}

function normalize(s) {
  if(!s||!Object.keys(s).length)return def();
  const raw = s;
  const wasPreV3 = !!(raw && Object.keys(raw).length && !(raw.v >= 3));
  if (!(raw.v >= 2)) migrateV1(raw);
  const base = def();
  const o = Object.assign({},base,raw);
  o.settings = Object.assign(base.settings, raw.settings || {});
  if (!o.settings.loc || typeof o.settings.loc !== 'object') o.settings.loc = {};
  ['openings', 'rates', 'deals', 'moves', 'spends', 'swaps', 'counts', 'bridge'].forEach(k => {
    if (!Array.isArray(o[k])) o[k] = [];
  });
  if (!o.bridgeDone || typeof o.bridgeDone !== 'object') o.bridgeDone = {};

  // Dynamic custody locations migration: preserve 'sahar'/'me' for pre-v3 data; clean defaults for fresh v3 state
  const hasSaharRef = () =>
    o.openings.some(x => +x.sahar || (x.bals && +x.bals.sahar)) ||
    o.deals.some(x => x.loc === 'sahar') ||
    o.moves.some(x => x.from === 'sahar' || x.to === 'sahar') ||
    o.spends.some(x => x.loc === 'sahar') ||
    o.counts.some(x => x.loc === 'sahar') ||
    o.swaps.some(x => x.fromLoc === 'sahar' || x.toLoc === 'sahar');

  if (raw.settings && Array.isArray(raw.settings.locs) && raw.settings.locs.length) {
    o.settings.locs = raw.settings.locs
      .filter(l => l && l.id)
      .map(l => ({ id: String(l.id), name: String(l.name || l.id) }));
  } else if (wasPreV3 || hasSaharRef()) {
    o.settings.locs = [{ id: 'sahar', name: 'نزد سحر' }, { id: 'me', name: 'نزد خودم' }];
  } else {
    o.settings.locs = [{ id: 'me', name: 'نزد خودم' }, { id: 'safe', name: 'صندوق / امانت' }];
  }

  const ensureLoc = id => {
    if (!id) return;
    if (!o.settings.locs.some(l => l.id === id)) {
      const defName = id === 'sahar' ? 'نزد سحر' : id === 'me' ? 'نزد خودم' : id === 'safe' ? 'صندوق / امانت' : id;
      o.settings.locs.push({ id, name: defName });
    }
  };

  o.openings.forEach(op => {
    if (!op.cur) op.cur = 'EUR';
    if (!op.bals || typeof op.bals !== 'object') {
      op.bals = {};
      if (+op.sahar) op.bals.sahar = +op.sahar;
      if (+op.me) op.bals.me = +op.me;
    }
    Object.keys(op.bals).forEach(k => { if (+op.bals[k]) ensureLoc(k); });
  });

  const firstLoc = o.settings.locs[0].id;
  o.deals.forEach(d => {
    if (!Array.isArray(d.pays)) d.pays = [];
    if (!d.cur) d.cur = 'EUR';
    if (!d.loc) d.loc = firstLoc;
    d.fee = +d.fee || 0;
    ensureLoc(d.loc);
  });
  o.rates.forEach(r => { if (!r.cur) r.cur = 'EUR'; });
  o.moves.forEach(m => { if (!m.cur) m.cur = 'EUR'; ensureLoc(m.from); ensureLoc(m.to); });
  o.spends.forEach(sp => { if (!sp.cur) sp.cur = 'EUR'; if (!sp.loc) sp.loc = firstLoc; ensureLoc(sp.loc); });
  o.counts.forEach(k => { if (!k.cur) k.cur = 'EUR'; if (!k.loc) k.loc = firstLoc; ensureLoc(k.loc); });
  o.swaps.forEach(w => {
    if (!w.fromCur) w.fromCur = 'EUR';
    if (!w.toCur) w.toCur = w.fromCur === 'EUR' ? 'USD' : 'EUR';
    if (!w.fromLoc) w.fromLoc = firstLoc;
    if (!w.toLoc) w.toLoc = firstLoc;
    ensureLoc(w.fromLoc);
    ensureLoc(w.toLoc);
  });

  if (!o.started && o.openings.length) o.started = true;
  for(const key of ['openings','deals','moves','spends','counts','rates'])o[key].forEach(x=>currencyCode(x.cur));
  for(const w of o.swaps){
    if(currencyCode(w.fromCur)===currencyCode(w.toCur))throw Error('ارزهای تبدیل باید متفاوت باشند');
  }
  const pref=o.settings;
  const old=!(raw.v>=4);
  if(old){
    pref.currencies=pref.usd||raw.settings?.cur==='USD'?['EUR','USD']:['EUR'];
    pref.cur=raw.settings?.cur==='USD'?'USD':'EUR';
    pref.watch=['GOLD18','SEKE','BTC','ONS'];
  }
  if(!Array.isArray(pref.currencies))pref.currencies=[];
  pref.currencies=bookCurrencies(o);
  if(!pref.currencies.includes(pref.cur))pref.cur=pref.currencies[0];
  if(!Array.isArray(pref.watch))pref.watch=[];
  delete pref.usd;
  o.v=4;
  return o;
}

// ---------------- Dynamic Location Helpers ----------------
function getLocs() {
  const ls = ST && ST.settings && Array.isArray(ST.settings.locs) ? ST.settings.locs : [];
  return ls.length ? ls : [{ id: 'me', name: 'نزد خودم' }];
}
function locName(id) {
  const f = getLocs().find(l => l.id === id);
  if (f) return f.name;
  return id === 'sahar' ? 'نزد سحر' : id === 'me' ? 'نزد خودم' : id === 'safe' ? 'صندوق / امانت' : (id || '—');
}
const locOpts = () => getLocs().map(l => [l.id, l.name]);
function defLoc(c) {
  const ls = getLocs();
  const saved = ST && ST.settings && ST.settings.loc && ST.settings.loc[c];
  if (saved && ls.some(l => l.id === saved)) return saved;
  return ls[0].id;
}
function locInUse(id) {
  return ST.openings.some(o => o.bals && (+o.bals[id] || 0) !== 0) ||
    ST.deals.some(d => d.loc === id) ||
    ST.moves.some(m => m.from === id || m.to === id) ||
    ST.spends.some(s => s.loc === id) ||
    ST.counts.some(k => k.loc === id) ||
    ST.swaps.some(w => w.fromLoc === id || w.toLoc === id);
}
function addLoc(name) {
  const n = String(name || '').trim();
  if (!n) throw new Error('نام محل را وارد کنید');
  if (getLocs().some(l => l.name === n)) throw new Error('محلی با این نام وجود دارد');
  const loc = { id: 'loc_' + uid(), name: n };
  ST.settings.locs.push(loc);
  return loc;
}
function renameLoc(id, name) {
  const n = String(name || '').trim();
  if (!n) throw new Error('نام محل را وارد کنید');
  const l = getLocs().find(x => x.id === id);
  if (!l) throw new Error('محل پیدا نشد');
  l.name = n;
  return l;
}
function removeLoc(id) {
  if (getLocs().length <= 1) throw new Error('حداقل یک محل نگهداری باید وجود داشته باشد');
  if (locInUse(id)) throw new Error('این محل در سوابق استفاده شده و قابل حذف نیست');
  ST.settings.locs = ST.settings.locs.filter(l => l.id !== id);
  FX_CODES.forEach(c => {
    if (ST.settings.loc && ST.settings.loc[c] === id) ST.settings.loc[c] = ST.settings.locs[0].id;
  });
}

// ---------------- Helpers & Queries ----------------
const byId = (arr, id) => arr.find(x => x.id === id);
const tom = d => Math.round((d.amt || 0) * (d.rate || 0));
const paidT = d => d.pays.reduce((s, p) => s + (p.amount || 0), 0);
// Older deals settle at face value. A separate fee affects basis only.
const settlementT = d => tom(d) + (d.feeInSettlement === true ? (d.kind === 'buy' ? 1 : -1) * (+d.fee || 0) : 0);
const remT = d => settlementT(d) - paidT(d);
const openSum = o => {
  if (o && o.bals && typeof o.bals === 'object') return Object.values(o.bals).reduce((s, v) => s + (+v || 0), 0);
  return (+o.sahar || 0) + (+o.me || 0);
};
// Recorded currencies remain accessible even when omitted from preferences.
const curs=()=>bookCurrencies(ST);
const multi=()=>curs().length>1;
function CV(){const list=curs();return list.includes(ST.settings.cur)?ST.settings.cur:list[0];}
function lastRate(c) { c = c || CV(); return ST.rates.filter(r => r.cur === c).sort((a, b) => cmpD(b.date, a.date) || (b.at || 0) - (a.at || 0))[0] || null; }

const sumLocs = L => Object.values(L).reduce((s, v) => s + (+v || 0), 0);

// Chronological replay of ALL currencies together so swaps transfer exact Toman cost basis.
function ledgerAll(upTo) {
  const locIds = getLocs().map(l => l.id);
  const mkState = () => {
    const L = {};
    locIds.forEach(id => { L[id] = 0; });
    return { L, cost: 0, realized: 0, lastAvg: 0, dealGain: {}, spendCost: {}, swapCost: {}, noStock: {}, sellNoStock: {}, swapNoStock: {} };
  };
  const S = Object.fromEntries(FX_CODES.map(c=>[c,mkState()]));
  const fallAvg = {};

  FX_CODES.forEach(c => {
    let fA = 0, fC = 0;
    ST.openings.filter(o => o.cur === c).forEach(o => { fA += openSum(o); fC += +o.cost || 0; });
    ST.deals.filter(d => d.cur === c && d.kind === 'buy' && d.done).forEach(d => { fA += d.amt; fC += tom(d) + (+d.fee || 0); });
    fallAvg[c] = fA > 0 ? fC / fA : 0;
  });

  const ev = [];
  ST.openings.forEach(o => ev.push({ t: 'open', d: o.date || { y: 1300, m: 0, d: 1 }, at: -1, x: o }));
  ST.deals.filter(d => d.done).forEach(d => ev.push({ t: 'deal', d: d.doneDate || d.date, at: d.at || 0, x: d }));
  ST.moves.forEach(m => ev.push({ t: 'move', d: m.date, at: m.at || 0, x: m }));
  ST.spends.forEach(s => ev.push({ t: 'spend', d: s.date, at: s.at || 0, x: s }));
  ST.swaps.forEach(w => ev.push({ t: 'swap', d: w.date, at: w.at || 0, x: w }));
  ev.sort((a, b) => cmpD(a.d, b.d) || a.at - b.at);

  for (const e of ev) {
    if (upTo && cmpD(e.d, upTo) > 0) break;
    const x = e.x;
    if (e.t === 'open') {
      const st = S[x.cur || 'EUR'];
      if (x.bals && typeof x.bals === 'object') {
        Object.keys(x.bals).forEach(k => { st.L[k] = (st.L[k] || 0) + (+x.bals[k] || 0); });
      } else {
        if (+x.sahar) st.L.sahar = (st.L.sahar || 0) + (+x.sahar || 0);
        if (+x.me) st.L.me = (st.L.me || 0) + (+x.me || 0);
      }
      st.cost += +x.cost || 0;
    } else if (e.t === 'deal') {
      const st = S[x.cur || 'EUR'];
      const tot = sumLocs(st.L), avg = tot > 0.005 ? st.cost / tot : 0;
      if (avg > 0) st.lastAvg = avg;
      const fee = +x.fee || 0;
      if (x.kind === 'buy') {
        const effCost = tom(x) + fee;
        if (tot < -0.005 && x.amt > 0) {
          const newTot = tot + x.amt;
          const u = effCost / x.amt;
          st.cost = newTot > 0.005 ? newTot * u : 0;
        } else {
          st.cost += effCost;
        }
        st.L[x.loc] = (st.L[x.loc] || 0) + x.amt;
      } else {
        const effProc = tom(x) - fee;
        if (!(avg > 0) || (st.L[x.loc] || 0) < x.amt - 0.005 || tot < x.amt - 0.005) st.sellNoStock[x.id] = 1;
        const p = avg > 0 ? avg : (st.lastAvg || fallAvg[x.cur || 'EUR']);
        const c0 = p * x.amt;
        const gain = effProc - c0;
        st.realized += gain;
        st.dealGain[x.id] = Math.round(gain);
        st.L[x.loc] = (st.L[x.loc] || 0) - x.amt;
        const newTot = sumLocs(st.L);
        st.cost = newTot > 0.005 ? Math.max(0, st.cost - c0) : 0;
      }
    } else if (e.t === 'move') {
      const st = S[x.cur || 'EUR'];
      st.L[x.from] = (st.L[x.from] || 0) - x.amt;
      st.L[x.to] = (st.L[x.to] || 0) + x.amt;
    } else if (e.t === 'spend') {
      const st = S[x.cur || 'EUR'];
      const tot = sumLocs(st.L), avg = tot > 0.005 ? st.cost / tot : 0;
      if (avg > 0) st.lastAvg = avg;
      if (!(avg > 0) || (st.L[x.loc] || 0) < x.amt - 0.005) st.noStock[x.id] = 1;
      const p = avg > 0 ? avg : (st.lastAvg || fallAvg[x.cur || 'EUR']);
      const c0 = p * x.amt;
      st.spendCost[x.id] = Math.round(c0);
      st.L[x.loc] = (st.L[x.loc] || 0) - x.amt;
      const newTot = sumLocs(st.L);
      st.cost = newTot > 0.005 ? Math.max(0, st.cost - c0) : 0;
    } else if (e.t === 'swap') {
      const from = S[x.fromCur], to = S[x.toCur];
      const fromTot = sumLocs(from.L), avg = fromTot > 0.005 ? from.cost / fromTot : 0;
      if (avg > 0) from.lastAvg = avg;
      if (!(avg > 0) || (from.L[x.fromLoc] || 0) < x.fromAmt - 0.005 || fromTot < x.fromAmt - 0.005) from.swapNoStock[x.id] = 1;
      const p = avg > 0 ? avg : (from.lastAvg || fallAvg[x.fromCur]);
      const c0 = p * x.fromAmt;
      from.swapCost[x.id] = Math.round(c0);
      from.L[x.fromLoc] = (from.L[x.fromLoc] || 0) - x.fromAmt;
      const newFromTot = sumLocs(from.L);
      from.cost = newFromTot > 0.005 ? Math.max(0, from.cost - c0) : 0;

      const toTot = sumLocs(to.L), toAvg = toTot > 0.005 ? to.cost / toTot : 0;
      if (toAvg > 0) to.lastAvg = toAvg;
      if (toTot < -0.005 && x.toAmt > 0) {
        const newToTot = toTot + x.toAmt;
        const u = c0 / x.toAmt;
        to.cost = newToTot > 0.005 ? newToTot * u : 0;
      } else {
        to.cost += c0;
      }
      to.L[x.toLoc] = (to.L[x.toLoc] || 0) + x.toAmt;
      to.swapCost[x.id] = Math.round(c0);
    }
  }

  FX_CODES.forEach(c => {
    const st = S[c];
    Object.keys(st.L).forEach(k => { st.L[k] = r2(st.L[k]); });
    const tot = sumLocs(st.L);
    st.cost = Math.abs(tot) < 0.005 ? 0 : st.cost;
    st.avgNow = tot > 0.005 ? st.cost / tot : (st.lastAvg || fallAvg[c]);
  });
  return S;
}

function ledger(c, upTo) { return ledgerAll(upTo)[c || CV()]; }

function vault(c) {
  c = c || CV();
  const g = ledger(c);
  const amt = r2(sumLocs(g.L));
  const r = lastRate(c), mkt = r ? r.rate : 0;
  return {
    cur: c, amt, L: g.L, sahar: g.L.sahar || 0, me: g.L.me || 0,
    cost: Math.round(g.cost), avg: amt > 0 ? Math.round(g.cost / amt) : 0,
    realized: Math.round(g.realized), mkt, value: Math.round(amt * mkt),
    unreal: mkt ? Math.round(amt * mkt - g.cost) : null,
    dealGain: g.dealGain, spendCost: g.spendCost, swapCost: g.swapCost,
    noStock: g.noStock, sellNoStock: g.sellNoStock, swapNoStock: g.swapNoStock
  };
}

// What is still open between you and the other side
function exposures() {
  const o = { iOwe: [], owedMe: [], fxOwedMe: [], fxIOwe: [] };
  ST.deals.forEach(d => {
    const rem = remT(d), pd = paidT(d);
    if (d.kind === 'buy') {
      if (d.done) { if (rem > 1) o.iOwe.push({ d, amt: rem }); else if (rem < -1) o.owedMe.push({ d, amt: -rem, over: true }); }
      if (!d.done && pd > 0) o.fxOwedMe.push({ d, amt: d.amt });
    } else {
      if (d.done) { if (rem > 1) o.owedMe.push({ d, amt: rem }); else if (rem < -1) o.iOwe.push({ d, amt: -rem, over: true }); }
      if (!d.done && pd > 0) o.fxIOwe.push({ d, amt: d.amt });
    }
  });
  return o;
}
const isDone = d => d.done && Math.abs(remT(d)) <= 1;

function addDeal(x) {
  const amt = +x.amt, rate = +x.rate;
  if (!(amt > 0)) throw new Error('مقدار ارز را وارد کنید');
  if (!(rate > 0)) throw new Error('نرخ را وارد کنید');
  const d = {
    id: uid(),
    kind: x.kind === 'sell' ? 'sell' : 'buy',
    cur: currencyCode(x.cur||CV()),
    loc: x.loc || defLoc(currencyCode(x.cur||CV())),
    date: x.date,
    party: (x.party || '').trim(),
    amt,
    rate,
    fee: +x.fee || 0, feeInSettlement: x.feeInSettlement === true,
    mkt: +x.mkt || 0,
    note: (x.note || '').trim(),
    done: false,
    doneDate: null,
    pays: [],
    at: Date.now()
  };
  ST.deals.push(d);
  return d;
}
function addPay(dealId, p) {
  const d = byId(ST.deals, dealId); if (!d) throw new Error('معامله پیدا نشد');
  const a = +p.amount; if (!(a > 0)) throw new Error('مبلغ نامعتبر است');
  const r = { id: uid(), date: p.date, amount: a, ref: (p.ref || '').trim() };
  d.pays.push(r);
  return r;
}
function setDone(dealId, done, date) { const d = byId(ST.deals, dealId); d.done = !!done; d.doneDate = done ? (date || today()) : null; }
function addRate(rate, date, c) { const r = +rate; if (!(r > 0)) throw new Error('نرخ نامعتبر است'); ST.rates.push({ id: uid(), cur: currencyCode(c||CV()), date: date || today(), rate: r, at: Date.now() }); }
function addCount(amt, date, c, loc) { c=currencyCode(c||CV()); const g = ledger(c, date); const k = { id: uid(), cur: c, loc, date: date || today(), amt: +amt, expected: g.L[loc] || 0, at: Date.now() }; ST.counts.push(k); return k; }
function addMove(x) {
  const a = +x.amt; if (!(a > 0)) throw new Error('مقدار را وارد کنید');
  const ls = getLocs();
  const to = x.to || (ls.find(l => l.id !== x.from) || ls[0]).id;
  if (!x.from || !to || x.from === to) throw new Error('مبدأ و مقصد باید متفاوت باشند');
  const m = { id: uid(), cur: currencyCode(x.cur||CV()), amt: a, from: x.from, to, date: x.date, note: (x.note || '').trim(), at: Date.now() };
  ST.moves.push(m);
  return m;
}
function addSpend(x) {
  const a = +x.amt; if (!(a > 0)) throw new Error('مبلغ را وارد کنید');
  const s = { id: uid(), cur: currencyCode(x.cur||CV()), amt: a, loc: x.loc || defLoc(x.cur), date: x.date, cat: x.cat || 'سایر', note: (x.note || '').trim(), at: Date.now() };
  ST.spends.push(s);
  return s;
}
function addSwap(x) {
  const fromAmt = +x.fromAmt, toAmt = +x.toAmt;
  if (!(fromAmt > 0) || !(toAmt > 0)) throw new Error('مقدار هر دو ارز را وارد کنید');
  const fromCur = currencyCode(x.fromCur);
  const toCur = currencyCode(x.toCur);
  if (fromCur === toCur) throw new Error('ارز مبدأ و مقصد باید متفاوت باشند');
  const w = {
    id: uid(), fromCur, fromAmt, fromLoc: x.fromLoc || defLoc(fromCur),
    toCur, toAmt, toLoc: x.toLoc || defLoc(toCur),
    date: x.date, note: (x.note || '').trim(), at: Date.now()
  };
  ST.swaps.push(w);
  return w;
}

// Net currency position in toman for «سرمایه» bridge
function bridgeParts() {
  const p = { bases: [], paidInTransit: 0, owedByMe: 0, owedToMe: 0, receivedEarly: 0 };
  let base = 0;
  FX_CODES.forEach(c => {
    const v = vault(c);
    if (!v.amt && !v.cost) return;
    const b = v.mkt ? v.value : v.cost;
    base += b;
    p.bases.push({ c, amt: v.amt, v: b, atCost: !v.mkt });
  });
  ST.deals.forEach(d => {
    const pd = paidT(d), rem = remT(d);
    if (d.kind === 'buy') {
      if (d.done) { if (rem > 1) p.owedByMe += rem; else if (rem < -1) p.owedToMe += -rem; }
      else p.paidInTransit += pd;
    } else {
      if (d.done) { if (rem > 1) p.owedToMe += rem; else if (rem < -1) p.owedByMe += -rem; }
      else p.receivedEarly += pd;
    }
  });
  p.target = Math.round(base + p.paidInTransit - p.owedByMe + p.owedToMe - p.receivedEarly);
  return p;
}
const bridgeTarget = () => bridgeParts().target;
// A new or uninitialised vault must never publish a zero over a live ledger.
const bridgeFunded = () => ST.openings.some(o => openSum(o) > 0) || ST.deals.some(d => d.done) || !!ST.swaps.length;
const bridgeAdvance = () => ST.deals.some(d => !d.done && paidT(d) > 0);
const bridgeReady = () => !!(ST.started && (bridgeFunded() || bridgeAdvance() || ST.bridgeCleared === true));
function editBridgePosition(change) {
  const active = bridgeFunded() || bridgeAdvance();
  change();
  if (bridgeFunded() || bridgeAdvance()) delete ST.bridgeCleared;
  else if (active) ST.bridgeCleared = true;
}
function bridgeDirection(b,d) {
  return !!d && ((b.kind === 'pay' && d.kind === 'buy') || (b.kind === 'recv' && d.kind === 'sell'));
}
// Keep the source identity and payment locally. The shared report only
// needs the source signature, never the party, account or payment note.
function fxStamp(b){
  return [b.kind,b.a,b.date.y,b.date.m,b.date.d,b.rev||0].join('|');
}
function linkedPayment(id,state=ST){
  const link=state.fxLinks?.[id];
  const d=link&&byId(state.deals,link.deal);
  const p=d&&byId(d.pays,link.payment);
  return p?{d,p}:null;
}
function reopenDetachedPayments(state=ST){
  for(const [id,link] of Object.entries(state.fxLinks||{})){
    if(!state.bridgeDone[id]||!link.payment)continue;
    const match=linkedPayment(id,state);
    if(match&&bridgeDirection(link.source,match.d)&&match.p.amount===link.amount&&
        cmpD(match.p.date,link.date)===0)continue;
    delete state.bridgeDone[id];
    if(state.fxCleanup)delete state.fxCleanup[id];
    if(!state.bridge.some(x=>x.id===id))state.bridge.push({...link.source,review:true});
  }
}
function matchingPayments(b,dealId) {
  const matches = [], day = dayNum(b.date);
  for (const d of ST.deals) {
    if (!bridgeDirection(b,d) || (dealId && d.id !== dealId)) continue;
    for (const p of d.pays || []) {
      if(Object.entries(ST.fxLinks||{}).some(([id,x])=>id!==b.id&&x.payment===p.id&&x.deal===d.id))continue;
      if (Math.abs(p.amount-b.a)<=1 && Math.abs(dayNum(p.date)-day)<=2) matches.push({d,p});
    }
  }
  return matches;
}
function settlementReceipt() {
  const settled = [], ignored = [];
  for (const [id,state] of Object.entries(ST.bridgeDone)) {
    if (state) (state === 'ignored' ? ignored : settled).push(id);
  }
  const result={settled,ignored,waiting:ST.bridge.map(b=>b.id)};
  const stamps=[];
  for(const id of [...settled,...ignored]){
    const source=ST.fxLinks?.[id]?.source;
    if(source)stamps.push([id,fxStamp(source)]);
  }
  if(stamps.length)result.stamps=stamps;
  const review=ST.bridge.filter(b=>b.review).map(b=>b.id);
  if(review.length)result.review=review;
  return result;
}

// ---------------- Reports & Export ----------------
function monthSummary(y, m, c, vOpt) {
  const v = vOpt || vault(c);
  const L = ST.deals.filter(d => d.cur === c && d.date.y === y && d.date.m === m);
  const S = ST.spends.filter(s => s.cur === c && s.date.y === y && s.date.m === m);
  const sc = v.spendCost, dg = v.dealGain;
  const realized = ST.deals
    .filter(d => d.cur === c && d.kind === 'sell' && d.done && (d.doneDate || d.date).y === y && (d.doneDate || d.date).m === m)
    .reduce((s, d) => s + (dg[d.id] || 0), 0);
  return {
    buyA: L.filter(d => d.kind === 'buy').reduce((s, d) => s + d.amt, 0),
    buyT: L.filter(d => d.kind === 'buy').reduce((s, d) => s + tom(d), 0),
    sellA: L.filter(d => d.kind === 'sell').reduce((s, d) => s + d.amt, 0),
    sellT: L.filter(d => d.kind === 'sell').reduce((s, d) => s + tom(d), 0),
    spA: S.reduce((s, x) => s + x.amt, 0),
    spT: S.reduce((s, x) => s + (sc[x.id] || 0), 0),
    realized
  };
}

function spendByCategory(c, vOpt) {
  const v = vOpt || vault(c);
  const sc = v.spendCost;
  const map = {};
  let totT = 0, totA = 0;
  ST.spends.filter(s => s.cur === c).forEach(s => {
    const k = s.cat || 'سایر';
    if (!map[k]) map[k] = { cat: k, amt: 0, toman: 0, count: 0 };
    const tm = sc[s.id] || 0;
    map[k].amt = r2(map[k].amt + s.amt);
    map[k].toman += tm;
    map[k].count += 1;
    totT += tm;
    totA += s.amt;
  });
  return Object.values(map)
    .map(x => ({ ...x, pct: totT > 0 ? Math.round((x.toman / totT) * 100) : (totA > 0 ? Math.round((x.amt / totA) * 100) : 0) }))
    .sort((a, b) => b.toman - a.toman || b.amt - a.amt);
}

function marketDiffSummary(c) {
  let buyCount = 0, buyDiff = 0, sellCount = 0, sellDiff = 0;
  ST.deals.filter(d => d.cur === c && d.mkt > 0).forEach(d => {
    if (d.kind === 'buy') { buyCount++; buyDiff += Math.round(d.amt * (d.mkt - d.rate)); }
    else { sellCount++; sellDiff += Math.round(d.amt * (d.rate - d.mkt)); }
  });
  return { count: buyCount + sellCount, buyCount, buyDiff, sellCount, sellDiff, netDiff: buyDiff + sellDiff };
}

function buildExportCSV() {
  const vMap = Object.fromEntries(curs().map(c=>[c,vault(c)]));
  const csvCell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const isoJ = d => d ? `${d.y}/${String(d.m + 1).padStart(2, '0')}/${String(d.d).padStart(2, '0')}` : '';
  const rows = [];

  ST.deals.forEach(d => {
    const rem = remT(d);
    const st = (d.done ? 'ارز تأیید' : 'ارز در انتظار') + ' · ' + (Math.abs(rem) <= 1 ? 'تومان تسویه' : rem > 1 ? 'مانده ' + rem : 'اضافه ' + (-rem));
    const desc = [st, d.note].filter(Boolean).join(' — ');
    rows.push({
      d: d.date, at: d.at || 0,
      cols: [d.kind === 'buy' ? 'خرید' : 'فروش', isoJ(d.date), d.cur, d.amt, d.rate, d.fee || 0, tom(d), d.mkt || '', locName(d.loc), d.party || '', desc]
    });
  });

  ST.spends.forEach(s => {
    rows.push({
      d: s.date, at: s.at || 0,
      cols: ['خرج', isoJ(s.date), s.cur, s.amt, '', '', vMap[s.cur].spendCost[s.id] || 0, '', locName(s.loc), s.cat || 'سایر', s.note || '']
    });
  });

  ST.moves.forEach(m => {
    rows.push({
      d: m.date, at: m.at || 0,
      cols: ['جابه‌جایی', isoJ(m.date), m.cur, m.amt, '', '', '', '', `${locName(m.from)} -> ${locName(m.to)}`, '', m.note || '']
    });
  });

  ST.swaps.forEach(w => {
    rows.push({
      d: w.date, at: w.at || 0,
      cols: ['تبدیل ارز', isoJ(w.date), `${w.fromCur}->${w.toCur}`, `${w.fromAmt}->${w.toAmt}`, r2(w.toAmt / w.fromAmt), '', vMap[w.fromCur].swapCost[w.id] || 0, '', `${locName(w.fromLoc)} -> ${locName(w.toLoc)}`, '', w.note || '']
    });
  });

  rows.sort((a, b) => cmpD(a.d, b.d) || a.at - b.at);
  const header = ['نوع', 'تاریخ', 'ارز', 'مقدار', 'نرخ', 'کارمزد (تومان)', 'مبلغ تومانی', 'نرخ بازار', 'محل', 'طرف / دسته', 'وضعیت / توضیح'];
  return '\uFEFF' + [header.map(csvCell).join(','), ...rows.map(r => r.cols.map(csvCell).join(','))].join('\r\n');
}

// ---------------- Auto Market Rates ----------------
const MARKET_SPECS = {
  CNY: ['CNY_IRR_FREE','unit','IRR',1000,15000000],
  TRY: ['TRY_IRR_FREE','unit','IRR',100,15000000],
  AED: ['AED_IRR_FREE','unit','IRR',1000,15000000],
  GBP: ['GBP_IRR_FREE','unit','IRR',10000,15000000],
  CAD: ['CAD_IRR_FREE','unit','IRR',10000,15000000],
  EUR: ['EUR_IRR_FREE', 'unit', 'IRR', 10000, 15000000],
  USD: ['USD_IRR_FREE', 'unit', 'IRR', 10000, 10000000],
  GOLD18: ['GOLD_18K_IRR', 'gram', 'IRR', 100000, 500000000],
  SEKE: ['COIN_EMAMI_IRR', 'coin', 'IRR', 1000000, 5000000000],
  ONS: ['XAU_USD', 'troy_ounce', 'USD', 500, 20000],
  BTC: ['BTC_USD', 'unit', 'USD', 1000, 2000000]
};
const marketDay = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Tehran'});
function marketTimeValid(at) {
  return Number.isSafeInteger(at) && at > 0 && at <= Date.now()+300000;
}
function marketToday(at) {
  return marketTimeValid(at) && marketDay.format(at) === marketDay.format(Date.now());
}
function validMarketValue(code, q) {
  const [, , currency, min, max] = MARKET_SPECS[code];
  const value = currency === 'IRR' ? q.toman : q.usd;
  return (currency === 'IRR' ? Number.isSafeInteger(value) : Number.isFinite(value)) &&
    value >= min && value <= max &&
    (q.source === 'TGJU' || (code === 'BTC' && ['Coinbase','CoinGecko','Binance'].includes(q.source)));
}
// Only accept direct, timestamped v2 observations. An old file can supply a
// diagnostic timestamp but cannot make any of its prices current.
function readMarketBoard(feed) {
  const rates = {};
  if (feed?.v !== 2 || !marketTimeValid(feed.updatedMs) ||
      Date.parse(feed.updatedAt) !== Math.floor(feed.updatedMs/1000)*1000 || !feed.rates) return null;
  const j = gToJ(...marketDay.format(feed.updatedMs).split('-').map(Number));
  if (feed.jalali?.y !== j.y || feed.jalali.m !== j.m-1 || feed.jalali.d !== j.d) return null;
  for (const code of Object.keys(MARKET_SPECS)) {
    const q = feed.rates[code];
    if (q?.stale !== false || q.proxy !== false || q.fetchedMs !== feed.updatedMs ||
        !marketToday(q.fetchedMs) || !validMarketValue(code,q)) continue;
    rates[code] = {source:q.source, fetchedMs:q.fetchedMs, stale:false, proxy:false,
      ...(MARKET_SPECS[code][2] === 'IRR' ? {toman:q.toman} : {usd:q.usd})};
  }
  return {rates, observed:feed.updatedMs};
}
function readIranMarket(json) {
  const rows = Object.values(json?.data?.categories || {}).flat();
  const rates = {};
  let observed = 0;
  for (const [code,[symbol,unit,currency]] of Object.entries(MARKET_SPECS)) {
    const matches = rows.filter(row => row?.symbol === symbol);
    if (matches.length !== 1) continue;
    const x = matches[0], at = Date.parse(x.timestamp);
    if (!marketTimeValid(at) || typeof x.timestamp !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(x.timestamp)) continue;
    observed = Math.max(observed,at);
    if (!marketToday(at) || x.stale !== false || !Array.isArray(x.quality) || x.quality.length ||
        x.currency !== currency || x.unit !== unit || x.unit_size !== 1 || !Number.isFinite(x.price)) continue;
    const q = {source:x.source === 'tgju' ? 'TGJU' : x.source === 'binance' ? 'Binance' : '',
      fallback:true, fetchedMs:at, stale:false, proxy:false,
      ...(currency === 'IRR' ? {toman:x.price/10} : {usd:x.price})};
    if (validMarketValue(code,q)) rates[code] = q;
  }
  return observed ? {rates, observed} : null;
}
// Mixed snapshots are local only. Never assign the newest timestamp to another symbol.
function selectMarketRates(boards, backup, cache) {
  const rates = {};
  for (const code of Object.keys(MARKET_SPECS)) {
    const ref = boards.map(b=>b?.rates[code]).filter(Boolean).sort((a,b)=>b.fetchedMs-a.fetchedMs)[0];
    const alt = backup?.rates[code];
    const old = cache?.rates?.[code];
    let best = ref;
    if (alt && (!ref || (alt.fetchedMs > ref.fetchedMs &&
        Math.abs((alt.toman ?? alt.usd)/(ref.toman ?? ref.usd)-1) <= 0.05))) best = alt;
    if (old && freshMarketItem(cache,old) && validMarketValue(code,old) &&
        (!best || old.fetchedMs > best.fetchedMs)) best = old;
    if (best) rates[code] = {...best};
  }
  if (rates.BTC) {
    delete rates.BTC.toman;
    if (rates.USD) rates.BTC.toman = Math.round(rates.BTC.usd * rates.USD.toman);
  }
  return rates;
}

function freshMarketItem(feed, item) {
  if (feed?.v === 3) return !!item && item.stale === false && item.proxy === false &&
    marketToday(item.fetchedMs) && item.fetchedMs <= feed.updatedMs && marketToday(feed.updatedMs);
  if (!item || feed.v !== 2 || item.stale !== false || item.proxy !== false ||
      !Number.isSafeInteger(item.fetchedMs) || item.fetchedMs !== feed.updatedMs ||
      item.fetchedMs > Date.now()+300000 || Date.now()-item.fetchedMs > 86400000) return false;
  const day = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran'});
  return day.format(item.fetchedMs) === day.format(Date.now()) && feed.jalali && cmpD(feed.jalali,today()) === 0;
}
function applyAutoRates(feed, opts) {
  opts = opts || {};
  const res = { applied: [], skippedManual: [], skippedGuard: [] };
  if (!feed || !feed.rates || typeof feed.rates !== 'object') return res;
  const {y,m,d:day} = today(), d = {y,m,d:day};
  for (const c of opts.codes||FX_CODES) {
    const item = feed.rates[c];
    if (!freshMarketItem(feed,item) || !validMarketValue(c,item)) continue;
    const rate = item.toman;
    const hasManualToday = ST.rates.some(r => r.cur === c && !r.auto && cmpD(r.date, d) === 0);
    if (hasManualToday) { res.skippedManual.push(c); continue; }
    const existing = ST.rates.find(r => r.cur === c && r.auto && cmpD(r.date, d) === 0);
    if (existing && (existing.at > item.fetchedMs ||
        (existing.at === item.fetchedMs && existing.rate === rate && existing.source === item.source))) continue;
    const prev = existing || lastRate(c);
    if (prev?.auto && prev.at > item.fetchedMs) continue;
    if (prev && Math.abs(rate - prev.rate) / prev.rate > 0.15 && !opts.force) {
      res.skippedGuard.push({ cur: c, rate, prev: prev.rate });
      continue;
    }
    const src = item.source;
    if (existing) {
      existing.rate = rate;
      existing.at = item.fetchedMs;
      existing.source = src;
      existing.fallback = !!item.fallback;
    } else {
      ST.rates.push({ id: uid(), cur: c, date: d, rate, at: item.fetchedMs, auto: true, source: src, fallback: !!item.fallback });
    }
    res.applied.push(c);
  }
  return res;
}
