'use strict';
// ============================================================
// «صرافی» v3.0 — UI Layer
// ============================================================
let TAB = 'home', SHOW = false, DF = 'open', DF_KIND = 'all', DF_CUR = 'ALL', DF_Q = '', FLOWALL = false;
const $ = id => document.getElementById(id);
const val = id => { const e = $(id); return e ? e.value : ''; };

function ntf(m, canUndo) {
  const t = $('toast');
  t.innerHTML = esc(m) + (canUndo ? ' <button onclick="undo()" style="margin-inline-start:10px;background:none;border:0;color:inherit;font:inherit;font-weight:800;text-decoration:underline">↶ بازگردانی</button>' : '');
  t.classList.add('on');
  clearTimeout(ntf._t);
  ntf._t = setTimeout(() => { t.classList.remove('on'); if (canUndo) UNDO = null; }, canUndo ? 6000 : 2600);
}
let sheetOpener=null;
function openSheet(html){
  const panel=$('sheet'),overlay=$('ov');
  if(!overlay.classList.contains('on'))sheetOpener=document.activeElement;

  panel.classList.remove('split-panel');
  panel.innerHTML=html;overlay.classList.add('on');document.body.classList.add('sheet-open');
  panel.scrollTop=0;panel.tabIndex=-1;
  panel.setAttribute('aria-label',panel.querySelector('h2')?.textContent||'جزئیات');
  const first=panel.querySelector('[data-start]')||panel;
  first.focus({preventScroll:true});
  if(first.tagName==='INPUT')first.select();
}
function closeSheet(){
  if(!$('ov').classList.contains('on'))return;

  if($('link-setup'))QuickLink.cancel();
  if ($('gh-fields')||$('link-setup')||$('fx-panel')||$('pin_new')) $('sheet').replaceChildren();
  $('ov').classList.remove('on');document.body.classList.remove('sheet-open');
  const old=sheetOpener;sheetOpener=null;
  (old?.isConnected&&old!==document.body?old:document.querySelector('.tabs .on'))?.focus({preventScroll:true});
}
document.addEventListener('keydown',e=>{
  if(e.key!=='Tab'||!$('ov').classList.contains('on'))return;
  const panel=$('sheet'),items=[...panel.querySelectorAll('button,input,select,textarea,summary,a[href],[tabindex]')]
    .filter(x=>!x.disabled&&x.tabIndex>=0&&x.getClientRects().length&&getComputedStyle(x).visibility!=='hidden'&&
      (!x.closest('details:not([open])')||x===x.closest('details:not([open])').querySelector('summary')));
  const at=items.indexOf(document.activeElement);
  if(at<0||(e.shiftKey?at===0:at===items.length-1)){
    e.preventDefault();(items[e.shiftKey?items.length-1:0]||panel).focus();
  }
});
function fmtIn(el) { const v = toLn(el.value); el.value = v ? nf(v) : ''; }
function money(id, v, ph, extra) { return `<input id="${id}" inputmode="numeric" autocomplete="off" placeholder="${ph || '۰'}" value="${v ? nf(v) : ''}" oninput="fmtIn(this);${extra || ''}">`; }
function decIn(id, v, extra) { return `<input id="${id}" inputmode="decimal" autocomplete="off" placeholder="۰" value="${v ? toFa(v) : ''}"${extra ? ` oninput="${extra}"` : ''}>`; }
function dateIn(id, d) {
  d = d || today();
  return `<div class="dt"><input id="${id}_d" inputmode="numeric" value="${toFa(d.d)}" aria-label="روز"><select id="${id}_m" aria-label="ماه">${MFA.map((n, i) => `<option value="${i}"${i === d.m ? ' selected' : ''}>${n}</option>`).join('')}</select><input id="${id}_y" inputmode="numeric" value="${toFa(d.y)}" aria-label="سال"></div>`;
}
function readDate(id) {
  const d = parseInt(normDigits(val(id + '_d'))), m = parseInt(val(id + '_m')), y = parseInt(normDigits(val(id + '_y')));
  if (!(y > 1300 && y < 1500) || isNaN(m) || !(d >= 1 && d <= jMonthLen(y, m))) return null;
  return { y, m, d };
}
function field(label, inner, hint) { return `<label class="f"><span>${label}</span>${inner}${hint ? `<small>${hint}</small>` : ''}</label>`; }
function sheetHead(t, sub) { return `<div class="sh-h"><div><h2>${t}</h2>${sub ? `<p>${sub}</p>` : ''}</div><button class="x" onclick="closeSheet()" aria-label="بستن">✕</button></div>`; }
function errIn(id, msg) { ntf(msg); const e = $(id) || $(id + '_d'); if (e) { e.classList.add('err'); e.focus(); setTimeout(() => e.classList.remove('err'), 1800); } }
function applyTheme() {
  const pref = ST.settings.theme || 'auto';
  const dark = pref === 'dark' || (pref === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = dark ? '#0A1222' : '#15243F';
}

const ICO = {
  late: '<path d="M12 8v5M12 16.5h.01"/><circle cx="12" cy="12" r="9"/>',
  up: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  in: '<path d="M12 4v13M6 11l6 6 6-6"/><path d="M4 20h16"/>',
  out: '<path d="M12 20V7M6 13l6-6 6 6"/><path d="M4 4h16"/>',
  move: '<path d="M17 3l4 4-4 4M21 7H9M7 21l-4-4 4-4M3 17h12"/>',
  spend: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>',
  swap: '<path d="M7 7h11l-3-3m3 3-3 3M17 17H6l3-3m-3 3 3 3"/>'
};
const svg = (k, cls) => `<svg class="${cls || 'ic'}" viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg>`;

// Isolated (FSI...PDI) so currency symbols never get scrambled inside Persian sentences
const fx = (n, c) => '\u2068' + toFa(r2(n).toLocaleString('en-US').replace(/,/g, '٬')) + ' ' + CUR[c || CV()].s + '\u2069';
const mask = s => SHOW ? s : '••••••';
const kindL = d => d.kind === 'buy' ? 'خرید' : 'فروش';
const stepTxt = (kind, loc) => kind === 'buy' ? `تحویل در «${locName(loc)}»` : `پرداخت از «${locName(loc)}»`;
const dealHint = (kind, loc) => kind === 'buy'
  ? `ارز وارد «${locName(loc)}» می‌شود؛ شما تومان را می‌پردازید.`
  : `ارز از «${locName(loc)}» تحویل می‌شود؛ طرف به شما تومان واریز می‌کند.`;

function curSeg() {
  const c = CV();
  if(!multi())return '';
  if(curs().length>3)return `<select class="currency-bar" aria-label="ارز دفتر" onchange="setCV(this.value)">${currencyOptions(c)}</select>`;
  return `<div class="seg cur">${curs().map(k => `<button class="${k === c ? 'on' : ''}" onclick="setCV('${k}')">${CUR[k].s} ${CUR[k].n}</button>`).join('')}</div>`;
}
async function setCV(c) { if(editing||restoring||writeBlocked)return; ST.settings.cur=c; if(await sv())render(); }
function segPick(id, opts, cur, on) {
  return `<div class="seg" id="${id}" data-v="${cur}">${opts.map(([k, l]) => `<button type="button" data-k="${k}" class="${k === cur ? 'on' : ''}" onclick="segSet('${id}','${k}');${on || ''}">${l}</button>`).join('')}</div>`;
}
function segSet(id, k) { const s = $(id); if (!s) return; s.dataset.v = k; s.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === k)); }
const segVal = (id, dflt) => { const s = $(id); return s ? s.dataset.v : dflt; };
const curOpts = () => curs().map(k => [k,CUR[k].n]);
const currencyOptions=(current,codes=curs())=>codes.map(k=>`<option value="${k}"${k===current?' selected':''}>${CUR[k].n} · ${k}</option>`).join('');
function currencyPicker(id,c,change,all=false){
  const codes=all?FX_CODES:curs();
  if(codes.length<2)return `<p class="note" id="${id}" data-v="${c}">ارز · ${CUR[c].n} (${c})</p>`;
  return field('ارز',`<select id="${id}" data-v="${c}" onchange="this.dataset.v=this.value;${change}">${currencyOptions(c,codes)}</select>`);
}

function toggleShow() {
  SHOW = !SHOW;
  const b = $('eye-btn');
  if (b) {
    b.setAttribute('aria-label', SHOW ? 'پنهان کردن مبالغ' : 'نمایش مبالغ');
    b.innerHTML = SHOW
      ? '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/></svg>';
  }
  render();
}
function render() {
  document.querySelectorAll('.tabs button[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === TAB));
  $('view').innerHTML = ({ home: vHome, deals: vDeals, vault: vVault, report: vReport }[TAB])();
}
function go(t) { TAB = t; render(); window.scrollTo(0, 0); }

// ---------------- Home ----------------
function startCurrency(c){
  const list=curs();
  const currencies=list.length===1&&!inBook(ST,list[0])?[c]:[...new Set([...list,c])];
  return preferences({cur:c,currencies});
}
function vHome() {
  if (!ST.started) {
    return `<section class="start-card">
      <div class="start-top">${svg('spend')}<strong>دفتر ارز</strong></div>
      <h2>با کدام ارز شروع می‌کنید؟</h2>
      <p>بعداً می‌توانید ارزهای دیگری هم اضافه کنید.</p>
      ${field('ارز دفتر',`<select id="first-cur" onchange="startCurrency(this.value)">${currencyOptions(CV(),FX_CODES)}</select>`)}
      <button class="btn pri" onclick="openOpening(val('first-cur'))">ثبت موجودی اولیه</button>
      <button class="btn" onclick="commit(()=>{ST.started=true},'دفتر آماده شد')">شروع با موجودی صفر</button></section>`;
  }
  const c = CV(), v = vault(c), e = exposures(), r = lastRate(c), ls = getLocs();
  const vMap = { [c]: v };
  const getV = k => vMap[k] || (vMap[k] = vault(k));
  const rows = [], who = d => esc(d.party || 'بدون نام');
  e.iOwe.forEach(x => rows.push(row('late', `${x.over ? 'اضافه‌دریافت در معاملهٔ' : 'تومانی که بدهکارم —'} ${who(x.d)}`, `${mask(nf(x.amt) + ' تومان')}؛ ${mask(fx(x.d.amt, x.d.cur))} ${x.over ? 'تحویل شده' : fmtD(x.d.doneDate || x.d.date) + ' رسیده'}`, `openDealView('${x.d.id}')`, x.over ? 'بررسی' : 'پرداخت')));
  e.fxOwedMe.forEach(x => rows.push(row('late', `ارزی که طلبکارم — ${who(x.d)}`, `${mask(fx(x.amt, x.d.cur))}؛ تومان پرداخت شده، در «${esc(locName(x.d.loc))}» هنوز تأیید نشده`, `openDealView('${x.d.id}')`, 'تأیید')));
  e.owedMe.forEach(x => rows.push(row('up', `${x.over ? 'اضافه‌پرداخت در معاملهٔ' : 'تومانی که طلبکارم —'} ${who(x.d)}`, `${mask(nf(x.amt) + ' تومان')}؛ ${mask(fx(x.d.amt, x.d.cur))} ${x.over ? 'خرید' : 'تحویل شده'}`, `openDealView('${x.d.id}')`, x.over ? 'بررسی' : 'دریافت')));
  e.fxIOwe.forEach(x => rows.push(row('up', `ارزی که بدهکارم — ${who(x.d)}`, `${mask(fx(x.amt, x.d.cur))}؛ تومان دریافت شده، ارز هنوز تحویل نشده`, `openDealView('${x.d.id}')`, 'تحویل')));
  const open = ST.deals.filter(d => !isDone(d)).sort((a, b) => cmpD(b.date, a.date));
  const totV = multi() ? curs().reduce((s, k) => { const x = getV(k); return s + (x.mkt ? x.value : x.cost); }, 0) : 0;
  const showLocSplit = ls.length > 1 && ls.slice(1).some(l => Math.abs(v.L[l.id] || 0) > 0.001);
  return `${curSeg()}<div class="daily-grid"><div><section class="hero">
    <p class="hero-l">موجودی ${CUR[c].n}</p>
    <p class="hero-n">${mask(fx(v.amt, c))}</p>
    ${showLocSplit ? `<p class="hero-s">${ls.map(l => `${esc(l.name)}: <b>${mask(fx(v.L[l.id] || 0, c))}</b>`).join(' · ')}</p>` : ''}
    <p class="hero-s">ارزش روز: <b>${v.mkt ? mask(nf(v.value) + ' تومان') : '— (نرخ ثبت نشده)'}</b>${r ? ` · با نرخ ${nf(r.rate)} (${rateAge(r)})` : ''}</p>
    ${multi() ? `<p class="hero-s">ارزش کل همهٔ ارزها: <b>${mask(nf(totV) + ' تومان')}</b></p>` : ''}
    <div class="hkpis"><div><small>میانگین بهای هر ${CUR[c].n}</small><b>${mask(nf(v.avg))}</b></div><div><small>نرخ روز</small><b>${r ? nf(r.rate) : '—'}</b></div><div><small>سود/زیان ارزش (تومان)</small><b class="${v.unreal < 0 ? 'is-late' : ''}">${v.unreal == null ? '—' : mask((v.unreal < 0 ? '−' : '+') + nf(Math.abs(v.unreal)))}</b></div></div>
  </section>
  ${!bridgeFunded() && bridgeAdvance() ? '<p class="note">در انتظار اولین تحویل ارز · پیش‌پرداخت در محاسبهٔ تسویه منظور شده است.</p>' : ''}
  <div class="${ls.length>1?'acts':''}"><button class="btn" onclick="openSpend()">💳 خرج ارزی</button>${ls.length>1?'<button class="btn" onclick="openMove()">⇄ جابه‌جایی</button>':''}</div>
  ${multi() ? `<button class="btn" onclick="openSwap()">🔄 تبدیل ارز</button>` : ''}
  ${rateCard(c)}
  ${ST.settings.watch.length?marketWatchCard():''}
  </div><div>
  <button class="note" type="button" id="fx-attention" onclick="openGhSheet()" ${bridgeOn()&&fxIssue?'':'hidden'}>${esc(fxIssue)}</button>
  ${ST.bridge.length ? `<h3 class="sec">پرداخت‌های ارسالی از «سرمایه»</h3><div class="list">${ST.bridge.map(b => `<button class="row tap" onclick="openSfBridge('${b.id}')"><span class="ri r-up">${svg(b.kind === 'pay' ? 'out' : 'in')}</span><div class="rb"><b>${b.kind === 'pay' ? 'پرداخت' : 'دریافت'} ${mask(nf(b.a) + ' تومان')}</b><small>${esc(b.bank || '')}${b.acc ? ' · ' + esc(b.acc) : ''} · ${fmtD(b.date)} — ${(m => m ? `<b style="color:var(--ok)">✓ ظاهراً در معاملهٔ «${esc(m.d.party || 'بدون نام')}» ثبت شده</b>` : 'لمس کنید تا به معامله وصل شود')(bridgeMatch(b))}</small></div></button>`).join('')}</div>` : ''}
  <h3 class="sec">کارهای من</h3><div class="list">${rows.length ? rows.join('') : `<div class="row"><span class="ri r-ok">${svg('ok')}</span><div class="rb"><b>کاری باقی نمانده است</b></div></div>`}</div>
  <h3 class="sec">معاملات باز</h3>${open.length ? `<div class="list">${open.map(d => dealRow(d, getV(d.cur))).join('')}</div>` : '<p class="dim">معاملهٔ بازی ندارید.</p>'}
  <button class="btn pri" onclick="openDeal()">➕ معاملهٔ جدید</button>
  </div></div>`;
}
function row(ic, title, sub, act, btn) {
  return `<div class="row"><span class="ri ${ic === 'late' ? 'r-late' : ic === 'ok' ? 'r-ok' : 'r-up'}">${svg(ic === 'late' ? 'late' : 'up')}</span><div class="rb"><b>${title}</b><small>${sub}</small></div><div class="ra"><button class="mini ok" onclick="${act}">${btn}</button></div></div>`;
}
function dealRow(d, v) {
  const rem = remT(d), settled = Math.abs(rem) <= 1;
  const tLabel = settled ? 'تومان تسویه ✓' : (rem > 1 ? 'تومان مانده ' + mask(nf(rem)) : (d.kind === 'buy' ? 'اضافه‌پرداخت ' : 'اضافه‌دریافت ') + mask(nf(-rem)));
  const warn = d.kind === 'sell' && d.done && v && v.sellNoStock && v.sellNoStock[d.id];
  const firstLoc = getLocs()[0].id;
  const chips = `<span class="chip ${d.done ? 'ok' : 'bad'}">${d.kind === 'buy' ? 'ارز رسید' : 'ارز تحویل'} ${d.done ? '✓' : '✗'}</span><span class="chip ${settled ? 'ok' : 'bad'}">${tLabel}</span>${d.fee > 0 ? `<span class="chip warn">کارمزد ${mask(nf(d.fee))}</span>` : ''}${warn ? '<span class="chip bad">⚠️ بدون موجودی قبلی</span>' : ''}`;
  return `<button class="row tap" data-row-id="${esc(d.id)}" onclick="openDealView('${d.id}')"><span class="ri ${d.kind === 'buy' ? 'r-ok' : 'r-up'}">${svg(d.kind === 'buy' ? 'in' : 'out')}</span><div class="rb"><b>${kindL(d)} ${mask(fx(d.amt, d.cur))} · ${esc(d.party || 'بدون نام')}</b><small>${fmtD(d.date)} · نرخ ${nf(d.rate)} · ${mask(nf(tom(d)) + ' تومان')}${d.loc !== firstLoc ? ' · ' + esc(locName(d.loc)) : ''}</small><div class="chips">${chips}</div></div></button>`;
}

// ---------------- Deals (Search & Filter) ----------------
function filteredDealsHtml() {
  const vMap = {}; const getV = k => vMap[k] || (vMap[k] = vault(k));
  const q = normDigits(DF_Q || '').trim().toLowerCase();
  const L = ST.deals.filter(d => {
    if (DF === 'open' && isDone(d)) return false;
    if (DF_KIND !== 'all' && d.kind !== DF_KIND) return false;
    if (multi() && DF_CUR !== 'ALL' && d.cur !== DF_CUR) return false;
    if (q) {
      const hay = normDigits([d.party, d.note, fmtD(d.date), locName(d.loc), d.amt, d.rate].filter(Boolean).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => cmpD(b.date, a.date) || (b.at || 0) - (a.at || 0));
  return {
    count: L.length,
    html: L.length ? `<div class="list">${L.map(d => dealRow(d, getV(d.cur))).join('')}</div>`
      : `<p class="dim">${q || DF_KIND !== 'all' || (multi() && DF_CUR !== 'ALL') ? 'معامله‌ای با این فیلتر پیدا نشد.' : (DF === 'open' ? 'معاملهٔ بازی ندارید.' : 'هنوز معامله‌ای ثبت نشده.')}</p>`
  };
}
function renderDealsList() {
  const res = filteredDealsHtml();
  const el = $('deals-list'), cnt = $('deals-count');
  if (el) el.innerHTML = res.html;
  if (cnt) cnt.textContent = toFa(res.count) + ' مورد';
}
function vDeals() {
  const res = filteredDealsHtml();
  return `<div class="search-bar"><input id="deal-q" type="search" value="${esc(DF_Q)}" placeholder="جستجوی طرف معامله، یادداشت یا تاریخ…" oninput="DF_Q=this.value;renderDealsList()" autocomplete="off"></div>
  <div class="flt-row">
    <div class="seg"><button class="${DF === 'open' ? 'on' : ''}" onclick="DF='open';render()">باز</button><button class="${DF === 'all' ? 'on' : ''}" onclick="DF='all';render()">همه</button></div>
    <div class="seg"><button class="${DF_KIND === 'all' ? 'on' : ''}" onclick="DF_KIND='all';render()">همه نوع</button><button class="${DF_KIND === 'buy' ? 'on' : ''}" onclick="DF_KIND='buy';render()">خرید</button><button class="${DF_KIND === 'sell' ? 'on' : ''}" onclick="DF_KIND='sell';render()">فروش</button></div>
    ${multi() ? `<select aria-label="فیلتر ارز" onchange="DF_CUR=this.value;render()"><option value="ALL">همهٔ ارزها</option>${currencyOptions(DF_CUR)}</select>` : ''}
    <span class="dim" id="deals-count">${toFa(res.count)} مورد</span>
  </div>
  <div id="deals-list" style="margin-top:12px">${res.html}</div>
  <button class="btn pri" onclick="openDeal()">➕ معاملهٔ جدید</button>`;
}

function openDeal(id, bid) {
  const d = id ? byId(ST.deals, id) : null;
  const bb = (!d && bid) ? ST.bridge.find(x => x.id === bid) : null;
  const k = d ? d.kind : bb ? (bb.kind === 'pay' ? 'buy' : 'sell') : 'buy';
  const c = d ? d.cur : CV();
  const l = d ? d.loc : defLoc(c);
  const r = lastRate(c);
  openSheet(`${sheetHead(d ? 'ویرایش معامله' : 'معاملهٔ جدید')}
  ${segPick('d_kind', [['buy', 'خرید ارز'], ['sell', 'فروش ارز']], k, 'dSync()')}
  ${currencyPicker('d_cur',c,'dSync(1)',!ST.started)}
  <div style="margin-top:8px">${segPick('d_loc', locOpts(), l, 'dSync()')}</div>
  <p class="dim" id="k_hint" style="margin:8px 2px 10px">${dealHint(k, l)}</p>
  ${bb ? `<p class="note">پس از ذخیره، ${bb.kind === 'pay' ? 'پرداخت' : 'دریافت'} ${nf(bb.a)} تومان (${fmtD(bb.date)}) از «سرمایه» خودکار به این معامله وصل و از فهرست برداشته می‌شود؛ لازم نیست آن را دستی وارد کنید.</p>` : ''}
  <label class="f"><span id="d_amt_l">مقدار ${CUR[c].n}</span>${decIn('d_amt', d ? d.amt : 0, 'dCalc()').replace('<input','<input data-start')}</label>
  <label class="f"><span id="d_rate_l">نرخ شما (تومان برای هر ${CUR[c].n})</span>${money('d_rate', d ? d.rate : 0, '', 'dCalc()')}<small id="d_rate_h">${r ? `نرخ روز: ${nf(r.rate)} (${fmtD(r.date)})` : 'نرخ روز ثبت نشده'}</small></label>
  ${field('تاریخ', dateIn('d_date', d ? d.date : bb ? bb.date : today()))}
  <details id="deal-extra" class="optional" ${d && (d.party || d.fee || d.note) ? 'open' : ''}>
  <summary>کارمزد، طرف معامله، نرخ بازار و یادداشت</summary>
  ${field('نام طرف', `<input id="d_party" value="${esc(d ? d.party : '')}" autocomplete="off">`)}
  ${field('کارمزد انتقال / صرافی (تومان، اختیاری)', money('d_fee', d ? d.fee : 0, '', 'dCalc()'), 'در خرید به بهای تمام‌شده اضافه و در فروش از سود کم می‌شود')}
  <label><input type="checkbox" id="d_incl" onchange="dCalc()" ${d?.feeInSettlement===true?'checked':''}> کارمزد در مبلغ تسویه با طرف معامله است</label>
  <p class="dim">برای کارمزد جداگانه خالی بگذارید. با انتخاب، کارمزد به پرداخت خرید اضافه و از دریافتی فروش کم می‌شود.</p>
  ${field('نرخ بازار در همان روز (اختیاری)', money('d_mkt', d ? d.mkt : (r ? r.rate : 0)))}
  ${field('یادداشت', `<input id="d_note" value="${esc(d ? d.note : '')}">`)}
  </details><div class="confirm-bar"><div class="impact" id="d_total" role="status"></div>
  <button id="deal-submit" class="btn pri" onclick="saveDeal('${id || ''}')">ذخیره</button></div>
  ${d ? `<button class="btn danger" onclick="delDeal('${id}')">حذف معامله</button>` : ''}`);
  window._bid = bb ? bb.id : '';
  dCalc();
}
function dSync(curChanged) {
  const k = segVal('d_kind', 'buy'), c = segVal('d_cur', CV());
  if (curChanged) {
    $('d_rate').value='';
    segSet('d_loc', defLoc(c));
    const r = lastRate(c);
    $('d_amt_l').textContent = 'مقدار ' + CUR[c].n;
    $('d_rate_l').textContent = `نرخ شما (تومان برای هر ${CUR[c].n})`;
    $('d_rate_h').textContent = r ? `نرخ روز: ${nf(r.rate)} (${fmtD(r.date)})` : 'نرخ روز ثبت نشده';
    $('d_mkt').value = r ? nf(r.rate) : '';
  }
  $('k_hint').textContent = dealHint(k, segVal('d_loc', defLoc(c)));
  dCalc();
}
function dCalc() {
  const t = Math.round(toDec(val('d_amt')) * toLn(val('d_rate')));
  const fee = toLn(val('d_fee'));
  const settle = t + ($('d_incl').checked ? fee * (segVal('d_kind','buy')==='buy'?1:-1) : 0);
  const buy=segVal('d_kind','buy')==='buy';
  $('deal-submit').textContent=buy?'ذخیرهٔ خرید':'ذخیرهٔ فروش';
  const detail=fee?` · کارمزد ${nf(fee)} تومان ${$('d_incl').checked?'در تسویه':'جداگانه'}`:'';
  $('d_total').textContent=t ? `${buy?'پرداخت':'دریافت'} ${nf(settle)} تومان${detail}` : '';
}
async function saveDeal(id) {
  const date = readDate('d_date'); if (!date) return errIn('d_date', 'تاریخ نامعتبر است');
  const amt = toDec(val('d_amt')), rate = toLn(val('d_rate')), fee = toLn(val('d_fee'));
  if (!(amt > 0)) return errIn('d_amt', 'مقدار ارز را وارد کنید');
  if (!(rate > 0)) return errIn('d_rate', 'نرخ را وارد کنید');
  const cur = segVal('d_cur', CV()), loc = segVal('d_loc', defLoc(cur));
  const x = { kind: segVal('d_kind', 'buy'), cur, loc, date, party: val('d_party'), amt, rate, fee, feeInSettlement:$('d_incl').checked, mkt: toLn(val('d_mkt')), note: val('d_note') };
  if (x.kind==='sell' && x.feeInSettlement && fee>=Math.round(amt*rate)) {
    $('deal-extra').open=true;
    return errIn('d_fee','کارمزد باید کمتر از مبلغ فروش باشد');
  }
  if (id) {
    const saved=await commit(() => {
      const d = byId(ST.deals, id);
      Object.assign(d, { kind: x.kind, cur: x.cur, loc: x.loc, date, party: x.party.trim(), amt, rate, fee, feeInSettlement:x.feeInSettlement, mkt: x.mkt, note: x.note.trim() });
      ST.settings.loc[x.cur] = x.loc;
    }, 'معامله ویرایش شد');
    if(saved)openDealView(id);
  } else {
    let nd; const bid = window._bid || ''; const b = bid ? ST.bridge.find(z => z.id === bid) : null;
    if (bid && (!b || !bridgeDirection(b,x))) return ntf('جهت معامله با انتقال سرمایه سازگار نیست');
    const ok = await commit(() => {
      if(!ST.started){
        if(curs().length===1&&!inBook(ST,CV()))ST.settings.currencies=[cur];
        ST.settings.cur=cur;ST.started=true;
      }
      nd = addDeal(x);
      ST.settings.loc[x.cur] = x.loc;
      if (b) {
        const payment=addPay(nd.id, { date: b.date, amount: b.a, ref: [b.bank, b.acc].filter(Boolean).join(' · ') });
        ST.bridge = ST.bridge.filter(z => z.id !== bid);
        queueFxReceipt(b,1,nd,payment);
      }
    }, b ? 'معامله ثبت شد و پرداخت به آن وصل شد' : 'معامله ثبت شد');
    if(!ok)return;
    window._bid = '';
    if (b) scheduleFxSync();
    if (nd) openDealView(nd.id);
  }
}
async function delDeal(id) { if (!confirm('این معامله حذف شود؟')) return; await commit(() => { editBridgePosition(() => { ST.deals = ST.deals.filter(d => d.id !== id); }); }, 'معامله حذف شد'); }

function openDealView(id) {
  const d = byId(ST.deals, id); if (!d) return;
  const rem = remT(d), settled = Math.abs(rem) <= 1, buy = d.kind === 'buy';
  const v = d.done && !buy ? vault(d.cur) : null;
  const g = v ? v.dealGain[d.id] : null;
  const noStk = v && v.sellNoStock && v.sellNoStock[d.id];
  const tHead = settled ? 'تسویه ✓' : (rem > 1 ? 'مانده ' + nf(rem) : (buy ? 'اضافه‌پرداخت ' : 'اضافه‌دریافت ') + nf(-rem));
  openSheet(`${sheetHead(`${kindL(d)} ${CUR[d.cur].n} · ${fx(d.amt, d.cur)}`, `${esc(d.party || 'بدون نام')} · ${fmtD(d.date)} · ${esc(locName(d.loc))}`)}
  <div class="kpis"><div><small>نرخ شما</small><b>${nf(d.rate)}</b></div><div><small>مبلغ تومانی</small><b>${nf(tom(d))}</b></div>
   ${d.fee > 0 ? `<div><small>تسویه ${d.feeInSettlement?'با کارمزد':'بدون کارمزد'}</small><b>${nf(settlementT(d))}</b></div>` : ''}
   ${d.fee > 0 ? `<div><small>کارمزد</small><b>${nf(d.fee)}</b></div>` : ''}
   ${d.mkt ? `<div><small>نرخ بازار</small><b>${nf(d.mkt)}</b></div><div><small>${buy ? 'تخفیف نسبت به بازار' : 'اختلاف با بازار'}</small><b>${nf(Math.round(d.amt * (buy ? d.mkt - d.rate : d.rate - d.mkt)))}</b></div>` : ''}
   ${g != null ? `<div><small>سود این فروش (نسبت به میانگین خرید)</small><b class="${g < 0 ? 'is-late' : ''}">${(g < 0 ? '−' : '+') + nf(Math.abs(g))}</b></div>` : ''}</div>
  ${noStk ? `<p class="note" style="color:var(--late);font-weight:700">⚠️ موجودی ارز در تاریخ تأیید کافی نبود؛ سود بر اساس میانگین کل حساب شد — تاریخ تأیید خرید/فروش را بررسی کنید.</p>` : ''}
  <h3 class="sec">۱) ارز (${esc(stepTxt(d.kind, d.loc))})</h3>
  ${d.done ? `<div class="row"><span class="ri r-ok">${svg('ok')}</span><div class="rb"><b>تأیید شد</b><small>${fmtD(d.doneDate || d.date)}</small></div><div class="ra"><button class="mini" onclick="const e=$('dn_edit');e.style.display=e.style.display==='none'?'block':'none'">تغییر تاریخ</button><button class="mini" onclick="doneToggle('${id}',false)">لغو</button></div></div>
    <div id="dn_edit" style="display:none;margin-top:8px">${field('تاریخ تحویل / تأیید ارز', dateIn('dn_date', d.doneDate || d.date))}<button class="btn" onclick="saveDoneDate('${id}')">ذخیره تاریخ تأیید</button></div>`
    : `<div class="row"><span class="ri r-late">${svg('late')}</span><div class="rb"><b>هنوز تأیید نشده</b></div><div class="ra"><button class="mini ok" onclick="doneToggle('${id}',true)">تأیید</button></div></div>
    <div style="margin-top:8px">${field('تاریخ تحویل / تأیید ارز', dateIn('dn_date', today()))}</div>`}
  <h3 class="sec">۲) تومان ${buy ? '(شما پرداخت می‌کنید)' : '(طرف واریز می‌کند)'} — ${tHead}</h3>
  ${d.pays.length ? `<div class="list">${d.pays.map(p => `<div class="row"><span class="ri r-ok">${svg('ok')}</span><div class="rb"><b>${nf(p.amount)} تومان</b><small>${fmtD(p.date)}${p.ref ? ' · ' + esc(p.ref) : ''}</small></div><div class="ra">${Object.values(ST.fxLinks||{}).some(x=>x.deal===id&&x.payment===p.id)?`<button class="mini" onclick="detachFxPayment('${id}','${p.id}')">لغو اتصال</button>`:''}<button class="mini" onclick="delPay('${id}','${p.id}')">حذف</button></div></div>`).join('')}</div>` : ''}
  ${rem > 1 ? `<div class="g2">${field('مبلغ', money('p_amt', rem, '', "updatePaymentLabel()"))}${field(buy ? 'به کارت / حساب' : 'از / به حساب', `<input id="p_ref" placeholder="${buy ? 'مثلاً کارت ۶۰۳۷…' : 'مثلاً تجارت'}">`)}</div>
    ${field('تاریخ', dateIn('p_date', today()))}<div class="confirm-bar"><button class="btn pri" id="payment-action" data-title="ثبت ${buy ? 'پرداخت' : 'دریافت'}" onclick="savePay('${id}')">ثبت ${buy ? 'پرداخت' : 'دریافت'} · ${nf(rem)} تومان</button></div>` : ''}
  ${d.note ? `<p class="note">${esc(d.note)}</p>` : ''}
  <div class="acts"><button class="btn" onclick="openDeal('${id}')">ویرایش</button><button class="btn" onclick="shareDeal('${id}')">اشتراک‌گذاری</button></div>`);
  if(TAB==='deals')showRelatedRows(id);
}
function showRelatedRows(id){
  if(!window.matchMedia?.('(min-width:1024px)').matches)return;
  const panel=$('sheet'),list=document.createElement('nav'),detail=document.createElement('div');
  list.className='related-rows';list.setAttribute('aria-label','معاملات');
  let selected;
  for(const row of document.querySelectorAll('#view [data-row-id]')){
    const button=row.cloneNode(true);
    if(row.dataset.rowId===String(id)){selected=button;button.setAttribute('aria-current','true');}
    list.append(button);
  }
  if(!selected)return;
  detail.className='selected-row';
  detail.append(...panel.childNodes);
  panel.classList.add('split-panel');
  panel.append(detail,list);
  list.scrollTop=selected.offsetTop-list.clientHeight/3;
}
function updatePaymentLabel(){
  const btn=$('payment-action'),amount=toLn(val('p_amt'));
  btn.textContent=btn.dataset.title+(amount>0?' · '+nf(amount)+' تومان':'');
}
async function doneToggle(id, on) {
  let dt = null;
  if (on) {
    if ($('dn_date_d')) { dt = readDate('dn_date'); if (!dt) return errIn('dn_date', 'تاریخ تأیید نامعتبر است'); }
    else dt = today();
  }
  await commit(() => editBridgePosition(() => setDone(id, on, dt)), on ? 'تأیید ارز ثبت شد' : 'تأیید ارز لغو شد');
  openDealView(id);
}
async function saveDoneDate(id) {
  const dt = readDate('dn_date'); if (!dt) return errIn('dn_date', 'تاریخ تأیید نامعتبر است');
  await commit(() => { const d = byId(ST.deals, id); if (d) { d.done = true; d.doneDate = dt; } }, 'تاریخ تأیید ذخیره شد');
  openDealView(id);
}
async function savePay(id) {
  const date = readDate('p_date'); if (!date) return errIn('p_date', 'تاریخ نامعتبر است');
  const a = toLn(val('p_amt')); if (!(a > 0)) return errIn('p_amt', 'مبلغ را وارد کنید');
  if (a > remT(byId(ST.deals, id)) + 1 && !confirm('مبلغ از باقی‌مانده بیشتر است. ثبت شود؟')) return;
  const button=$('payment-action');
  if(!button||button.disabled||editing)return;
  button.disabled=true;
  try{
    const ref=val('p_ref');
    if(await commit(()=>addPay(id,{date,amount:a,ref}),'ثبت شد'))openDealView(id);
  }finally{button.disabled=false;}
}
async function detachFxPayment(deal,payment){
  const entry=Object.entries(ST.fxLinks||{}).find(([,x])=>x.deal===deal&&x.payment===payment);
  if(!entry||!confirm('اتصال لغو شود؟ پرداخت و گردش بانک حفظ می‌شوند. گردش به صف بررسی برمی‌گردد.'))return;
  const [id,link]=entry;
  await commit(()=>{
    delete ST.bridgeDone[id];
    delete ST.fxLinks[id];
    if(ST.fxCleanup)delete ST.fxCleanup[id];
    if(!ST.bridge.some(x=>x.id===id))ST.bridge.push({...link.source,review:true});
  },'اتصال لغو شد. هر دو ثبت محفوظ‌اند.');
}
async function delPay(id, pid) {
  const linked=Object.values(ST.fxLinks||{}).some(l=>l.deal===id&&l.payment===pid);
  if (!confirm(linked?'این پرداخت به سرمایه متصل است. گردش بانک حفظ و برای تطبیق دوباره باز شود؟':'این ردیف حذف شود؟')) return;
  if(await commit(() => { const d = byId(ST.deals, id); editBridgePosition(() => { d.pays = d.pays.filter(p => p.id !== pid); }); }, 'ردیف حذف شد'))openDealView(id);
}
async function shareDeal(id) {
  const d = byId(ST.deals, id);
  const txt = `${kindL(d)} ${CUR[d.cur].n}: ${fx(d.amt, d.cur)}\nنرخ: ${nf(d.rate)} تومان\nمبلغ: ${nf(tom(d))} تومان${d.fee > 0 ? '\nکارمزد: ' + nf(d.fee) + ' تومان' : ''}\nتاریخ: ${fmtD(d.date)}\nپرداخت/دریافت: ${nf(paidT(d))} — مانده ${nf(Math.max(0, remT(d)))}`;
  try { if (navigator.share) await navigator.share({ text: txt }); else { await navigator.clipboard.writeText(txt); ntf('متن کپی شد'); } } catch (e) {}
}

// ---------------- Bridge («سرمایه») ----------------
function bridgeMatch(b, dealId) {
  return matchingPayments(b,dealId)[0] || null;
}
// A corrected bank transfer must not silently create a second payment.
async function confirmFxCorrection(id){
  const b=ST.bridge.find(x=>x.id===id),match=linkedPayment(id);
  if(!b?.review||!match||!bridgeDirection(b,match.d))return;
  if(!confirm('مبلغ و تاریخ پرداخت قبلی مطابق بانک اصلاح شود؟ پرداخت تازه ساخته نمی‌شود.'))return;
  await commit(()=>{
    match.p.amount=b.a;match.p.date={...b.date};
    ST.bridge=ST.bridge.filter(x=>x.id!==id);
    queueFxReceipt(b,1,match.d,match.p);
  },'پرداخت قبلی اصلاح شد');
}
function openSfBridge(id) {
  const b = ST.bridge.find(x => x.id === id); if (!b) return;
  const match=linkedPayment(id);
  if(b.review&&match){
    const {d,p}=match;
    return openSheet(`${sheetHead('بررسی اصلاح بانک',esc(d.party||'بدون نام'))}
      <p>پرداخت قبلی ${nf(p.amount)} تومان · ${fmtD(p.date)}</p>
      <p>گردش بانک ${nf(b.a)} تومان · ${fmtD(b.date)}</p>
      ${bridgeDirection(b,d)?`<button class="btn pri" onclick="confirmFxCorrection('${id}')">اصلاح همین پرداخت</button>`:'<p>جهت معامله تغییر کرده است. ردیف قبلی را بررسی کنید.</p>'}
      <button class="btn" onclick="openDealView('${d.id}')">مشاهدهٔ معامله</button>`);
  }
  const kind = b.kind === 'pay' ? 'buy' : 'sell';
  const L = ST.deals.filter(d => d.kind === kind && remT(d) > 1).sort((p, q) => Math.abs(remT(p) - b.a) - Math.abs(remT(q) - b.a));
  openSheet(`${sheetHead((b.kind === 'pay' ? 'پرداخت ' : 'دریافت ') + nf(b.a) + ' تومان', esc(b.bank || '') + ' · ' + fmtD(b.date))}
  ${b.review?'<p class="note">این گردش نیاز به بررسی دوباره دارد. ثبت بانک محفوظ است.</p>':''}
  <p class="dim">این ${b.kind === 'pay' ? 'پرداخت' : 'دریافت'} مربوط به کدام معامله است؟ معاملهٔ هم‌مبلغ بالای فهرست است.</p>
  ${L.length ? `<div class="list">${L.map(d => `<button class="row tap" onclick="sfAssign('${id}','${d.id}')"><div class="rb"><b>${esc(d.party || 'بدون نام')} · ${fx(d.amt, d.cur)}</b><small>${fmtD(d.date)} · مانده ${nf(remT(d))} تومان${remT(d) === b.a ? ' · ✓ هم‌مبلغ' : ''}</small></div></button>`).join('')}</div>` : '<p class="note">معاملهٔ بازی با این نوع نیست. ابتدا پرداخت‌های مشابه را بررسی کنید.</p>'}
  ${matchingPayments(b).map(({d,p}) => `<p class="note">${b.kind === 'pay' ? 'پرداخت' : 'دریافت'} مشابه · ${fmtD(p.date)} · ${esc(d.party || 'بدون نام')} · ${fx(d.amt,d.cur)}</p>
  <button class="btn" onclick="sfDone('${id}','${d.id}','${p.id}')">اتصال به همین پرداخت قبلی</button>`).join('')}
  <div class="acts"><button class="btn" onclick="closeSheet();openDeal('','${id}')">معاملهٔ جدید (همین پرداخت به آن وصل می‌شود)</button><button class="btn" onclick="sfIgnore('${id}')">نادیده</button></div>`);
}
async function sfAssign(id, dealId) {
  const b = ST.bridge.find(x => x.id === id); if (!b) return;
  if(b.review&&linkedPayment(id))return openSfBridge(id);
  if (!bridgeDirection(b, ST.deals.find(d => d.id === dealId))) return ntf('جهت انتقال با معامله سازگار نیست');
  const m = bridgeMatch(b, dealId);
  if (m && !confirm(`⚠️ در این معامله پرداختی با همین مبلغ (${nf(m.p.amount)} تومان، ${fmtD(m.p.date)}) ثبت شده است.\nدوباره ثبت شود؟\n\n(اگر همان پرداخت است، «لغو» و سپس «اتصال به همین پرداخت قبلی» را بزنید.)`)) return;
  const ok = await commit(() => {
    const payment=addPay(dealId, { date: b.date, amount: b.a, ref: [b.bank, b.acc].filter(Boolean).join(' · ') });
    ST.bridge = ST.bridge.filter(x => x.id !== id);
    queueFxReceipt(b,1,byId(ST.deals,dealId),payment);
  }, 'به معامله وصل شد');
  if (ok) scheduleFxSync();
}
async function sfDone(id,dealId,paymentId) {
  const b = ST.bridge.find(x => x.id === id);
  if (!b || !matchingPayments(b,dealId).some(m=>m.p.id===paymentId)) return;
  const deal=byId(ST.deals,dealId),payment=byId(deal.pays,paymentId);
  const ok=await commit(()=>{
    ST.bridge=ST.bridge.filter(x=>x.id!==id);
    queueFxReceipt(b,1,deal,payment);
  },'اتصال ثبت شد. پرداخت قبلی محفوظ است.');
  if (ok) scheduleFxSync();
}
async function sfIgnore(id) {
  const b=ST.bridge.find(x=>x.id===id);if(!b)return;
  const ok = await commit(() => { ST.bridge = ST.bridge.filter(x => x.id !== id); queueFxReceipt(b,'ignored'); }, 'نادیده گرفته شد');
  if (ok) scheduleFxSync();
}

// ---------------- Today's Rate ----------------
function marketStamp(at, withDate=false) {
  if (!marketTimeValid(at)) return '';
  const options = {timeZone:'Asia/Tehran', hour:'2-digit', minute:'2-digit', hourCycle:'h23'};
  if (withDate) Object.assign(options,{year:'numeric', month:'2-digit', day:'2-digit'});
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', options).format(at);
}
function rateAge(r) {
  if (!r) return '';
  if (r.auto && marketTimeValid(r.at)) return marketStamp(r.at,true) + ' تهران';
  const dd = dayNum(today()) - dayNum(r.date);
  if (dd <= 0) {
    const h = r.at ? new Date(r.at) : null;
    return 'امروز' + (h && dd === 0 ? ' ساعت ' + toFa(String(h.getHours()).padStart(2, '0') + ':' + String(h.getMinutes()).padStart(2, '0')) : '');
  }
  return dd === 1 ? 'دیروز' : toFa(dd) + ' روز پیش';
}
function rateCard(c) {
  const r = lastRate(c);
  const stale = !r || (r.auto ? !marketToday(r.at) : dayNum(today()) - dayNum(r.date) >= 1);
  const autoTag = r && r.auto ? `<span class="chip" style="margin-inline-start:6px">خودکار${r.fallback ? ' · پشتیبان' : ''}${r.source ? ' · ' + esc(r.source) : ''}</span>` : '';
  return `<section class="ratebox${stale ? ' stale' : ''}">
    <div class="rb-top"><div style="display:flex;justify-content:space-between;align-items:center;width:100%;gap:8px"><small style="flex-basis:auto">نرخ روز ${CUR[c].n} (تومان)${autoTag}</small><button class="mini" style="flex:none" onclick="fetchMarketRates(true)" title="بروزرسانی نرخ روز">↻ بروزرسانی</button></div><b>${r ? nf(r.rate) : '—'}</b><em>${r ? 'آخرین ثبت: ' + rateAge(r) : 'هنوز ثبت نشده'}</em></div>
    <div class="rb-in"><input id="hr_v" inputmode="numeric" placeholder="نرخ جدید (اختیاری)" autocomplete="off" oninput="fmtIn(this)" onkeydown="if(event.key==='Enter')saveHomeRate()"><button class="btn pri" onclick="saveHomeRate()">ثبت</button></div>
    ${stale ? `<p class="rb-warn">${r ? `نرخ امروز ثبت نشده است. ارزش و سود/زیان با آخرین نرخ ثبت‌شده محاسبه می‌شود.` : 'برای محاسبهٔ ارزش و سود/زیان، نرخ روز را وارد کنید.'}</p>` : ''}
  </section>`;
}
function marketWatchCard() {
  const feed = typeof marketCache === 'function' ? marketCache() : null;
  const r = feed?.rates && Object.fromEntries(Object.entries(feed.rates).filter(([k,q])=>
    Object.hasOwn(MARKET_SPECS,k) && freshMarketItem(feed,q) && validMarketValue(k,q)));
  const fallback = ST.settings.watch.some(k=>r?.[k]?.fallback);
  const stamp = k => r?.[k] ? ' · ' + marketStamp(r[k].fetchedMs) + (r[k].fallback ? ' *' : '') : '';
  const latest = feed?.updatedMs || feed?.observed;
  const notice = marketNotice || (latest && !marketToday(latest) ? 'آخرین اطلاعات مربوط به امروز نیست. برای دریافت نرخ امروز به‌روزرسانی کنید.' :
    r && wantedRates().some(k=>!r[k]) ? 'برای بعضی موارد نرخ معتبر امروز در دسترس نیست.' : '');
  const fmtUsd = (n, dec) => '\u2068' + toFa(Number(n).toLocaleString('en-US', { maximumFractionDigits: dec || 0 }).replace(/,/g, '٬')) + ' $\u2069';
  return `<details class="mktbox" ${ST.settings.folded?'':'open'} ontoggle="watchFold(this)"><summary>تابلوی بازار</summary>
    <div class="mkt-hdr">
      <small>وقت تهران</small>
      <div class="mkt-meta">${latest ? `<span>${marketStamp(latest,true)}</span>` : ''}<button class="mini" onclick="fetchMarketRates(true)">↻ بروزرسانی</button></div>
    </div>
    ${notice ? `<p class="rb-warn" role="status">${esc(notice)}</p>` : ''}
    ${r ? `<div class="mkt-grid">
      ${ST.settings.watch.filter(k=>WATCH[k]).map(k=>{
        const item=r[k],dollar=k==='ONS'||k==='BTC';
        const price=!item?'—':dollar?fmtUsd(item.usd,k==='BTC'?0:2):nf(item.toman)+' تومان';
        const sub=k==='BTC'&&item?.toman?nf(item.toman)+' تومان':k==='GOLD18'?'هر گرم':k==='SEKE'?'طرح جدید':dollar?'بازار جهانی':'هر واحد';
        return `<div class="mkt-item"><small>${WATCH[k]}${stamp(k)}</small><b>${price}</b><em>${sub}</em></div>`;
      }).join('')}
    </div>
    ${fallback ? '<p class="dim" style="margin:8px 0 0">* از منبع پشتیبان ایران‌مارکت</p>' : ''}
    ` : `<p class="dim" style="margin-top:8px">نرخ‌های بازار هنوز دریافت نشده — دکمهٔ بروزرسانی را بزنید.</p>`}
  </details>`;
}
function rateGuard(v, c) {
  const r = lastRate(c);
  return !(r && Math.abs(v - r.rate) / r.rate > 0.15) || confirm(`نرخ جدید ${CUR[c].n} (${nf(v)}) با نرخ قبلی ${nf(r.rate)} بیش از ۱۵٪ فرق دارد (شاید یک صفر کم یا زیاد شده). درست است؟`);
}
async function saveHomeRate() {
  const c = CV(), v = toLn(val('hr_v'));
  if (!(v > 0)) return errIn('hr_v', 'نرخ را وارد کنید');
  if (!rateGuard(v, c)) return;
  await commit(() => addRate(v, today(), c), `نرخ روز ${CUR[c].n} ثبت شد: ${nf(v)}`);
}
function openRate(c) {
  c = c || CV();
  const r = lastRate(c);
  openSheet(`${sheetHead('نرخ روز ' + CUR[c].n, 'نرخ بازار آزاد (مثلاً از اپ «چند»)')}
  ${field(`نرخ هر ${CUR[c].n} (تومان)`, money('r_v', r ? r.rate : 0))}${field('تاریخ', dateIn('r_d', today()))}<button class="btn pri" onclick="saveRate('${c}')">ثبت</button>
  ${ST.rates.some(x => x.cur === c) ? `<h3 class="sec">نرخ‌های اخیر</h3><div class="list">${ST.rates.filter(x => x.cur === c).sort((a, b) => cmpD(b.date, a.date) || b.at - a.at).slice(0, 15).map(x => `<div class="row"><div class="rb"><b>${nf(x.rate)}</b><small>${fmtD(x.date)}${x.auto ? ' · خودکار' + (x.source ? ' (' + esc(x.source) + ')' : '') : ''}</small></div><div class="ra"><button class="mini bad" onclick="delRate('${x.id}','${c}')">حذف</button></div></div>`).join('')}</div>` : ''}`);
}
async function saveRate(c) {
  const d = readDate('r_d'); if (!d) return errIn('r_d', 'تاریخ نامعتبر است');
  const v = toLn(val('r_v')); if (!(v > 0)) return errIn('r_v', 'نرخ را وارد کنید');
  if (!rateGuard(v, c)) return;
  await commit(() => addRate(v, d, c), 'نرخ روز ثبت شد');
}
async function delRate(id, c) {
  if (!confirm('این نرخ حذف شود؟')) return;
  await commit(() => { ST.rates = ST.rates.filter(r => r.id !== id); }, 'نرخ حذف شد');
  openRate(c);
}

// ---------------- Opening / Count ----------------
function openOpening(c) {
  c = c || CV();
  const ls = getLocs();
  const o = ST.openings.find(x => x.cur === c) || { bals: {}, cost: 0, date: today() };
  const bals = o.bals || {};
  openSheet(`${sheetHead('موجودی اولیهٔ ' + CUR[c].n, 'ارزی که در شروع کار داشتید')}
  <div class="g2">${ls.map(l => field(esc(l.name), decIn('o_loc_' + l.id, bals[l.id] || 0))).join('')}</div>
  ${field('بهای تمام‌شدهٔ کل (تومان)', money('o_cost', o.cost), 'جمع تومانی که بابت همین مقدار پرداخت کرده‌اید')}
  ${field('تاریخ', dateIn('o_d', o.date))}<button class="btn pri" onclick="saveOpening('${c}')">ذخیره</button>`);
}
async function saveOpening(c) {
  const d = readDate('o_d'); if (!d) return errIn('o_d', 'تاریخ نامعتبر است');
  const ls = getLocs(), bals = {};
  let sum = 0;
  ls.forEach(l => { const v = toDec(val('o_loc_' + l.id)); if (v) { bals[l.id] = v; sum += v; } });
  const cost = toLn(val('o_cost'));
  await commit(() => {
    editBridgePosition(() => {
      ST.openings = ST.openings.filter(x => x.cur !== c);
      if (sum || cost) ST.openings.push({ cur: c, bals, cost, date: d });
    });
    ST.started = true;
  }, 'موجودی اولیه ثبت شد');
}
function openCount(c, loc) {
  c = c || CV();
  const v = vault(c), ls = getLocs();
  loc = loc || (ls.find(l => (v.L[l.id] || 0) > 0) || ls[0]).id;
  const recent = ST.counts.filter(k => k.cur === c).sort((a, b) => cmpD(b.date, a.date) || (b.at || 0) - (a.at || 0)).slice(0, 10);
  openSheet(`${sheetHead('شمارش صندوق', 'مقدار واقعیِ ارز را بشمارید و وارد کنید')}
  ${segPick('c_loc', locOpts(), loc, `$('c_book').textContent=fx(vault('${c}').L[segVal('c_loc','${ls[0].id}')]||0,'${c}')`)}
  <p class="note">موجودی طبق دفتر: <b id="c_book">${fx(v.L[loc] || 0, c)}</b></p>
  ${field(`${CUR[c].n} شمارش‌شده`, decIn('c_amt', 0))}${field('تاریخ', dateIn('c_d', today()))}
  <button class="btn pri" onclick="saveCount('${c}')">ثبت</button>
  ${recent.length ? `<h3 class="sec">شمارش‌های اخیر</h3><div class="list">${recent.map(k => {
    const okk = Math.abs(k.amt - k.expected) < 0.001;
    return `<div class="row"><div class="rb"><b>${esc(locName(k.loc))}: ${fx(k.amt, c)}</b><small>${fmtD(k.date)} · ${okk ? 'برابر با دفتر ✓' : 'اختلاف: ' + fx(k.amt - k.expected, c)}</small></div><div class="ra"><button class="mini bad" onclick="delCount('${k.id}','${c}')">حذف</button></div></div>`;
  }).join('')}</div>` : ''}`);
}
async function saveCount(c) {
  const raw = val('c_amt'), e = toDec(raw);
  if (!String(raw).trim() || !(e >= 0)) return errIn('c_amt', 'عدد را وارد کنید');
  const d = readDate('c_d'); if (!d) return errIn('c_d', 'تاریخ نامعتبر است');
  let k;
  await commit(() => { k = addCount(e, d, c, segVal('c_loc', getLocs()[0].id)); }, 'شمارش ثبت شد');
  if (k && Math.abs(k.amt - k.expected) > 0.001) {
    setTimeout(() => alert(`اختلاف با دفتر (${locName(k.loc)}): ${fx(k.amt - k.expected, c)}\nیک معامله، خرج یا جابه‌جایی جا افتاده، یا شمارش دوباره لازم است.`), 300);
  }
}
async function delCount(id, reopenCur) {
  if (!confirm('این شمارش حذف شود؟')) return;
  await commit(() => { ST.counts = ST.counts.filter(k => k.id !== id); }, 'شمارش حذف شد');
  if (reopenCur) openCount(reopenCur);
}

// ---------------- Spend / Move / Swap ----------------
function openSpend(id) {
  const s = id ? byId(ST.spends, id) : null;
  const c = s ? s.cur : CV();
  const v = vault(c), ls = getLocs();
  const loc = s ? s.loc : (ls.find(l => (v.L[l.id] || 0) > 0) || ls[0]).id;
  openSheet(`${sheetHead(s ? 'ویرایش خرج ارزی' : 'خرج ارزی', bridgeOn()?'پس از همگام‌سازی، هزینه در «سرمایه» ثبت می‌شود.':'مبلغ از موجودی ارز کم می‌شود.')}
  ${currencyPicker('s_cur',c,'spCalc()')}
  <div style="margin-top:8px">${segPick('s_loc', locOpts(), loc, 'spCalc()')}</div>
  ${field('مبلغ', decIn('s_amt', s ? s.amt : 0, 'spCalc()').replace('<input','<input data-start'))}<p class="note" id="s_info"></p>
  ${field('دسته', `<select id="s_cat">${SPEND_CATS.map(k => `<option${(s ? s.cat : 'سفر') === k ? ' selected' : ''}>${k}</option>`).join('')}</select>`)}
  ${field('توضیح', `<input id="s_note" value="${esc(s ? s.note : '')}" autocomplete="off">`)}
  ${field('تاریخ', dateIn('s_d', s ? s.date : today()))}
  <div class="confirm-bar"><button class="btn pri" onclick="saveSpend('${id || ''}')">ذخیرهٔ خرج ارزی</button></div>
  ${s ? `<button class="btn danger" onclick="delSpend('${id}')">حذف</button>` : ''}`);
  window._spId = id || '';
  ['s_d_d', 's_d_m', 's_d_y'].forEach(k => { const e = $(k); if (e) { e.addEventListener('input', spCalc); e.addEventListener('change', spCalc); } });
  spCalc();
}
function spAt(c, loc, d) {
  const id = window._spId || ''; const keep = ST.spends;
  if (id) ST.spends = ST.spends.filter(x => x.id !== id);
  try { const g = ledger(c, d); return { bal: g.L[loc] || 0, avg: g.avgNow }; } finally { ST.spends = keep; }
}
function spCalc() {
  const c = segVal('s_cur', CV()), l = segVal('s_loc', getLocs()[0].id), a = toDec(val('s_amt')), d = readDate('s_d') || today();
  const x = spAt(c, l, d);
  const short = a > 0 && a > x.bal + 0.001;
  $('s_info').innerHTML = `موجودی «${esc(locName(l))}» در این تاریخ: <b>${fx(x.bal, c)}</b>${a && x.avg ? ` · ≈ <b>${nf(a * x.avg)}</b> تومان به میانگین خرید` : ''}`
    + (short ? `<br><b style="color:var(--late)">⚠️ در این تاریخ این مقدار ارز در «${esc(locName(l))}» ثبت نشده؛ تاریخ خرید/تأیید یا محل را بررسی کنید.</b>` : '');
}
async function saveSpend(id) {
  const c = segVal('s_cur', CV()), loc = segVal('s_loc', getLocs()[0].id), a = toDec(val('s_amt')), d = readDate('s_d');
  if (!(a > 0)) return errIn('s_amt', 'مبلغ را وارد کنید');
  if (!d) return errIn('s_d', 'تاریخ نامعتبر است');
  const old = id ? byId(ST.spends, id) : null;
  window._spId = id || '';
  const bal = spAt(c, loc, d).bal;
  if (a > bal + 0.001 && !confirm(`در تاریخ ${fmtD(d)} فقط ${fx(bal, c)} در «${locName(loc)}» ثبت شده (کمتر از مبلغ).\nتاریخ خرید یا تأیید را بررسی کنید.\n\nبا این حال ثبت شود؟ (معادل تومانی با آخرین میانگین خرید حساب می‌شود)`)) return;
  const x = { cur: c, loc, amt: a, date: d, cat: val('s_cat'), note: val('s_note') };
  await commit(() => { if (old) Object.assign(old, { cur: c, loc, amt: a, date: d, cat: x.cat, note: x.note.trim() }); else addSpend(x); }, 'خرج ارزی ثبت شد');
}
async function delSpend(id) { if (!confirm('این خرج حذف شود؟ (از «سرمایه» هم حذف می‌شود)')) return; await commit(() => { ST.spends = ST.spends.filter(s => s.id !== id); }, 'خرج حذف شد'); }

function openMove(id) {
  const ls = getLocs();
  if (ls.length < 2) {
    openSheet(`${sheetHead('جابه‌جایی ارز')}<p class="note">برای جابه‌جایی حداقل دو محل نگهداری لازم است. یک محل نگهداری دیگر به صندوق اضافه کنید.</p><button class="btn pri" onclick="openLocsSheet()">مدیریت محل‌های نگهداری</button>`);
    return;
  }
  const m = id ? byId(ST.moves, id) : null;
  const c = m ? m.cur : CV(), v = vault(c);
  const from = m ? m.from : (ls.find(l => (v.L[l.id] || 0) > 0) || ls[0]).id;
  const to = m ? m.to : (ls.find(l => l.id !== from) || ls[0]).id;
  openSheet(`${sheetHead(m ? 'ویرایش جابه‌جایی' : 'جابه‌جایی ارز', 'بین محل‌های نگهداری؛ روی بهای تمام‌شده اثری ندارد')}
  ${currencyPicker('m_cur',c,'mvInfo()')}
  <div class="g2" style="margin-top:8px">
    ${field('از محل', `<select id="m_from" onchange="mvSyncTo()">${ls.map(l => `<option value="${esc(l.id)}"${l.id === from ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`)}
    ${field('به محل', `<select id="m_to" onchange="mvInfo()">${ls.map(l => `<option value="${esc(l.id)}"${l.id === to ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`)}
  </div>
  ${field('مقدار', decIn('m_amt', m ? m.amt : 0))}<p class="note" id="m_info"></p>
  ${field('توضیح', `<input id="m_note" value="${esc(m ? m.note : '')}" autocomplete="off">`)}
  ${field('تاریخ', dateIn('m_d', m ? m.date : today()))}
  <button class="btn pri" onclick="saveMove('${id || ''}')">ذخیره</button>
  ${m ? `<button class="btn danger" onclick="delMove('${id}')">حذف</button>` : ''}`);
  mvInfo();
}
function mvSyncTo() {
  const ls = getLocs(), f = val('m_from');
  if (ls.length === 2 || val('m_to') === f) {
    const other = ls.find(l => l.id !== f);
    if (other && $('m_to')) $('m_to').value = other.id;
  }
  mvInfo();
}
function mvInfo() {
  const c = segVal('m_cur', CV()), f = val('m_from') || getLocs()[0].id;
  $('m_info').innerHTML = `موجودی «${esc(locName(f))}»: <b>${fx(vault(c).L[f] || 0, c)}</b>`;
}
async function saveMove(id) {
  const c = segVal('m_cur', CV()), from = val('m_from'), to = val('m_to'), a = toDec(val('m_amt')), d = readDate('m_d');
  if (!from || !to || from === to) return errIn('m_to', 'مبدأ و مقصد باید متفاوت باشند');
  if (!(a > 0)) return errIn('m_amt', 'مقدار را وارد کنید');
  if (!d) return errIn('m_d', 'تاریخ نامعتبر است');
  const old = id ? byId(ST.moves, id) : null;
  const bal = (vault(c).L[from] || 0) + (old && old.cur === c && old.from === from ? old.amt : 0);
  if (a > bal + 0.001 && !confirm(`موجودی «${locName(from)}» در دفتر ${fx(bal, c)} است (کمتر از مقدار). ثبت شود؟`)) return;
  await commit(() => {
    if (old) Object.assign(old, { cur: c, from, to, amt: a, date: d, note: val('m_note').trim() });
    else addMove({ cur: c, from, to, amt: a, date: d, note: val('m_note') });
  }, 'جابه‌جایی ثبت شد');
}
async function delMove(id) { if (!confirm('این جابه‌جایی حذف شود؟')) return; await commit(() => { ST.moves = ST.moves.filter(m => m.id !== id); }, 'جابه‌جایی حذف شد'); }

function openSwap(id) {
  const w = id ? byId(ST.swaps, id) : null;
  if(!multi())return openCurrencies();
  const fromCur=w?w.fromCur:CV(),toCur=w?w.toCur:curs().find(k=>k!==fromCur);
  const ls = getLocs();
  const fromLoc = w ? w.fromLoc : defLoc(fromCur);
  const toLoc = w ? w.toLoc : defLoc(toCur);
  openSheet(`${sheetHead(w ? 'ویرایش تبدیل ارز' : 'تبدیل مستقیم ارز', 'بهای تمام‌شده به ارز جدید منتقل می‌شود')}
  <div class="g2">
    ${field('از ارز',`<select id="sw-from" onchange="swSync()">${currencyOptions(fromCur)}</select>`)}
    ${field('به ارز',`<select id="sw-to" onchange="swSync()">${currencyOptions(toCur,curs().filter(k=>k!==fromCur))}</select>`)}
  </div>
  <div class="g2" style="margin-top:10px">
    ${field(`<span id="sw_fl_l">از محل (${CUR[fromCur].n})</span>`, `<select id="sw_floc" onchange="swCalc()">${ls.map(l => `<option value="${esc(l.id)}"${l.id === fromLoc ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`)}
    ${field(`<span id="sw_tl_l">به محل (${CUR[toCur].n})</span>`, `<select id="sw_tloc">${ls.map(l => `<option value="${esc(l.id)}"${l.id === toLoc ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`)}
  </div>
  <div class="g2">
    <label class="f"><span id="sw_fa_l">مقدار خروجی (${CUR[fromCur].n})</span>${decIn('sw_famt', w ? w.fromAmt : 0, 'swCalc()')}</label>
    <label class="f"><span id="sw_ta_l">مقدار دریافتی (${CUR[toCur].n})</span>${decIn('sw_tamt', w ? w.toAmt : 0, 'swCalc()')}</label>
  </div>
  <p class="note" id="sw_info"></p>
  ${field('توضیح', `<input id="sw_note" value="${esc(w ? w.note : '')}" autocomplete="off">`)}
  ${field('تاریخ', dateIn('sw_d', w ? w.date : today()))}
  <button class="btn pri" onclick="saveSwap('${id || ''}')">ذخیره</button>
  ${w ? `<button class="btn danger" onclick="delSwap('${id}')">حذف</button>` : ''}`);
  window._swId = id || '';
  ['sw_d_d', 'sw_d_m', 'sw_d_y'].forEach(k => { const e = $(k); if (e) { e.addEventListener('input', swCalc); e.addEventListener('change', swCalc); } });
  swCalc();
}
function swSync() {
  const choices=curs().filter(k=>k!==val('sw-from'));
  $('sw-to').innerHTML=currencyOptions(val('sw-to'),choices);
  const fc=val('sw-from'),tc=val('sw-to');
  if ($('sw_fl_l')) $('sw_fl_l').textContent = `از محل (${CUR[fc].n})`;
  if ($('sw_tl_l')) $('sw_tl_l').textContent = `به محل (${CUR[tc].n})`;
  if ($('sw_fa_l')) $('sw_fa_l').textContent = `مقدار خروجی (${CUR[fc].n})`;
  if ($('sw_ta_l')) $('sw_ta_l').textContent = `مقدار دریافتی (${CUR[tc].n})`;
  swCalc();
}
function swAt(c, loc, d) {
  const id = window._swId || ''; const keep = ST.swaps;
  if (id) ST.swaps = ST.swaps.filter(x => x.id !== id);
  try { const g = ledger(c, d); return { bal: g.L[loc] || 0, avg: g.avgNow }; } finally { ST.swaps = keep; }
}
function swCalc() {
  const fc=val('sw-from'),tc=val('sw-to');
  const floc = val('sw_floc') || defLoc(fc);
  const fa = toDec(val('sw_famt')), ta = toDec(val('sw_tamt')), d = readDate('sw_d') || today();
  const x = swAt(fc, floc, d);
  const short = fa > 0 && fa > x.bal + 0.001;
  const cross = fa > 0 && ta > 0 ? ` · نرخ تبدیل: ۱ ${CUR[fc].s} = ${toFa((ta / fa).toFixed(3).replace('.', '٫'))} ${CUR[tc].s}` : '';
  const tomCost = fa > 0 && x.avg ? ` · بهای انتقالی: <b>${nf(fa * x.avg)}</b> تومان` : '';
  $('sw_info').innerHTML = `موجودی «${esc(locName(floc))}» در این تاریخ: <b>${fx(x.bal, fc)}</b>${cross}${tomCost}`
    + (short ? `<br><b style="color:var(--late)">⚠️ در این تاریخ این مقدار ${CUR[fc].n} در «${esc(locName(floc))}» ثبت نشده است.</b>` : '');
}
async function saveSwap(id) {
  if(val('sw-from')===val('sw-to'))return ntf('دو ارز متفاوت انتخاب کنید');
  const fc=val('sw-from'),tc=val('sw-to');
  const floc = val('sw_floc') || defLoc(fc), tloc = val('sw_tloc') || defLoc(tc);
  const fa = toDec(val('sw_famt')), ta = toDec(val('sw_tamt')), d = readDate('sw_d');
  if (!(fa > 0)) return errIn('sw_famt', 'مقدار خروجی را وارد کنید');
  if (!(ta > 0)) return errIn('sw_tamt', 'مقدار دریافتی را وارد کنید');
  if (!d) return errIn('sw_d', 'تاریخ نامعتبر است');
  const old = id ? byId(ST.swaps, id) : null;
  window._swId = id || '';
  const bal = swAt(fc, floc, d).bal;
  if (fa > bal + 0.001 && !confirm(`در تاریخ ${fmtD(d)} فقط ${fx(bal, fc)} در «${locName(floc)}» ثبت شده است. با این حال ثبت شود؟`)) return;
  const x = { fromCur: fc, fromAmt: fa, fromLoc: floc, toCur: tc, toAmt: ta, toLoc: tloc, date: d, note: val('sw_note') };
  await commit(() => {
    if (old) Object.assign(old, { ...x, note: x.note.trim() });
    else addSwap(x);
  }, 'تبدیل ارز ثبت شد');
}
async function delSwap(id) { if (!confirm('این تبدیل ارز حذف شود؟')) return; await commit(() => { editBridgePosition(() => { ST.swaps = ST.swaps.filter(w => w.id !== id); }); }, 'تبدیل حذف شد'); }

// ---------------- Vault ----------------
function vVault() {
  const c = CV(), v = vault(c), o = ST.openings.find(x => x.cur === c), ls = getLocs();
  const lastC = l => ST.counts.filter(k => k.cur === c && k.loc === l).sort((a, b) => cmpD(b.date, a.date) || b.at - a.at)[0];
  const cRow = l => {
    const k = lastC(l); if (!k) return '';
    const okk = Math.abs(k.amt - k.expected) < 0.001;
    return `<div class="row"><span class="ri ${okk ? 'r-ok' : 'r-late'}">${svg(okk ? 'ok' : 'late')}</span><div class="rb"><b>${esc(locName(l))}: ${mask(fx(k.amt, c))} در ${fmtD(k.date)}</b><small>${okk ? 'با دفتر برابر بود ✓' : 'اختلاف با دفتر: ' + mask(fx(k.amt - k.expected, c))}</small></div><div class="ra"><button class="mini bad" onclick="delCount('${k.id}')">حذف</button></div></div>`;
  };
  const sc = v.spendCost, swc = v.swapCost;
  const flow = [
    ...ST.spends.filter(s => s.cur === c).map(s => ({ t: 's', x: s })),
    ...ST.moves.filter(m => m.cur === c).map(m => ({ t: 'm', x: m })),
    ...ST.swaps.filter(w => w.fromCur === c || w.toCur === c).map(w => ({ t: 'w', x: w }))
  ].sort((a, b) => cmpD(b.x.date, a.x.date) || (b.x.at || 0) - (a.x.at || 0));
  const flowN = flow.length; if (!FLOWALL) flow.splice(12);
  const openDesc = o ? ls.filter(l => o.bals && (+o.bals[l.id] || 0) !== 0).map(l => `${esc(l.name)} ${mask(fx(o.bals[l.id], c))}`).join(' · ') || mask(fx(0, c)) : 'ثبت نشده';
  return `${curSeg()}<section class="hero"><div style="display:flex;justify-content:space-between;align-items:center"><p class="hero-l">صندوق ${CUR[c].n}</p>${bridgeReady() ? `<button class="info inv" onclick="openBridgeInfo()" aria-label="ارزش در «سرمایه»">ⓘ</button>` : ''}</div><p class="hero-n">${mask(fx(v.amt, c))}</p>
    <p class="hero-s">${ls.map(l => `${esc(l.name)}: <b>${mask(fx(v.L[l.id] || 0, c))}</b>`).join(' · ')}</p>
    <p class="hero-s">بهای تمام‌شده: <b>${mask(nf(v.cost))}</b> تومان · میانگین هر ${CUR[c].n} <b>${mask(nf(v.avg))}</b></p></section>
  <div class="kpis" style="margin-top:12px"><div><small>ارزش روز</small><b>${v.mkt ? mask(nf(v.value)) : '—'}</b></div><div><small>سود/زیان ارزش (تحقق‌نیافته)</small><b class="${v.unreal < 0 ? 'is-late' : ''}">${v.unreal == null ? '—' : mask((v.unreal < 0 ? '−' : '+') + nf(Math.abs(v.unreal)))}</b></div>
   <div><small>سود فروش‌ها (تحقق‌یافته)</small><b>${mask(nf(v.realized))}</b></div><div><small>نرخ روز</small><b>${v.mkt ? nf(v.mkt) : '—'}</b></div></div>
  <div class="${ls.length>1?'acts':''}"><button class="btn" onclick="openSpend()">💳 خرج ارزی</button>${ls.length>1?'<button class="btn" onclick="openMove()">⇄ جابه‌جایی</button>':''}</div>
  ${multi() ? `<button class="btn" onclick="openSwap()">🔄 تبدیل ارز</button>` : ''}
  ${flow.length ? `<h3 class="sec">خرج‌ها، جابه‌جایی‌ها و تبدیل‌ها</h3><div class="list">${flow.map(f => {
    if (f.t === 's') return `<button class="row tap" onclick="openSpend('${f.x.id}')"><span class="ri r-late">${svg('spend')}</span><div class="rb"><b>خرج ${mask(fx(f.x.amt, c))} · ${esc(f.x.cat)}</b><small>${fmtD(f.x.date)} · ${esc(locName(f.x.loc))}${f.x.note ? ' · ' + esc(f.x.note) : ''} · ≈ ${mask(nf(sc[f.x.id] || 0))} تومان${v.noStock[f.x.id] ? ' · <b style="color:var(--late)">⚠️ موجودی آن تاریخ کافی نبود</b>' : ''}</small></div></button>`;
    if (f.t === 'm') return `<button class="row tap" onclick="openMove('${f.x.id}')"><span class="ri r-up">${svg('move')}</span><div class="rb"><b>جابه‌جایی ${mask(fx(f.x.amt, c))}</b><small>${fmtD(f.x.date)} · از ${esc(locName(f.x.from))} به ${esc(locName(f.x.to))}${f.x.note ? ' · ' + esc(f.x.note) : ''}</small></div></button>`;
    const w = f.x;
    return `<button class="row tap" onclick="openSwap('${w.id}')"><span class="ri r-ok">${svg('swap')}</span><div class="rb"><b>تبدیل ${mask(fx(w.fromAmt, w.fromCur))} ← ${mask(fx(w.toAmt, w.toCur))}</b><small>${fmtD(w.date)} · ${esc(locName(w.fromLoc))} به ${esc(locName(w.toLoc))} · ≈ ${mask(nf(swc[w.id] || 0))} تومان${w.note ? ' · ' + esc(w.note) : ''}${w.fromCur === c && v.swapNoStock[w.id] ? ' · <b style="color:var(--late)">⚠️ موجودی آن تاریخ کافی نبود</b>' : ''}</small></div></button>`;
  }).join('')}</div>
    ${flowN > 12 ? `<button class="btn" onclick="FLOWALL=!FLOWALL;render()">${FLOWALL ? 'نمایش ۱۲ مورد آخر' : 'نمایش همه (' + toFa(flowN) + ')'}</button>` : ''}` : ''}
  <button class="btn" onclick="openLocsSheet()">مدیریت محل‌های نگهداری</button>
  <h3 class="sec">شمارش صندوق <button class="info" onclick="openCountInfo()" aria-label="شمارش صندوق یعنی چه؟">ⓘ</button></h3>${ls.map(l => cRow(l.id)).join('') ? `<div class="list">${ls.map(l => cRow(l.id)).join('')}</div>` : '<p class="dim">هنوز شمارشی ثبت نشده.</p>'}
  <div class="acts"><button class="btn" onclick="openCount()">ثبت شمارش</button><button class="btn" onclick="openRate()">نرخ روز</button></div>
  <h3 class="sec">موجودی اولیه</h3><div class="list"><div class="row"><div class="rb"><b>${openDesc}</b><small>${o ? mask(nf(o.cost)) + ' تومان · ' + fmtD(o.date) : ''}</small></div><div class="ra"><button class="mini" onclick="openOpening()">ویرایش</button></div></div></div>`;
}
function openBridgeInfo() { openSheet(sheetHead('ارزش ارز در «سرمایه»', 'چرا با «ارزش روز» این اپ فرق دارد') + bridgeCard()); }
function openCountInfo() {
  openSheet(`${sheetHead('شمارش صندوق یعنی چه؟')}
  <p class="note" style="line-height:2">هر چند وقت یک بار، ارزِ هر محل نگهداری <b>واقعاً شمرده</b> می‌شود و عدد را این‌جا وارد می‌کنید. اپ آن را با <b>موجودی دفتر</b> (معاملات تأییدشده، خرج‌ها، جابه‌جایی‌ها و تبدیل‌ها) مقایسه می‌کند.</p>
  <p class="note" style="line-height:2">✓ اگر برابر بود، دفتر کامل و درست است.<br>⚠️ اگر فرق داشت، یعنی معامله، خرج یا جابه‌جایی‌ای ثبت نشده، تأییدی جا افتاده، یا شمارش باید تکرار شود.</p>
  <button class="btn pri" onclick="openCount()">ثبت شمارش</button>`);
}
function bridgeCard() {
  if (!bridgeReady()) return '';
  const p = bridgeParts();
  let pub = null; try { pub = JSON.parse(localStorage.getItem('sarafi_pub') || 'null'); } catch (e) {}
  const line = (l, v, sign) => v ? `<div style="display:flex;justify-content:space-between;padding:4px 0"><span>${l}</span><b>${sign}${nf(v)}</b></div>` : '';
  return `<div class="note" style="line-height:1.9">
    ${p.bases.map(b => line(`${fx(b.amt, b.c)} ${b.atCost ? '(به بهای خرید؛ نرخ روز ثبت نشده)' : 'به نرخ روز'}`, b.v, '')).join('')}
    ${line('تومانِ پرداخت‌شده برای ارزِ هنوز نرسیده', p.paidInTransit, '+ ')}
    ${line('تومانی که هنوز بدهکارم', p.owedByMe, '− ')}
    ${line('تومانی که هنوز طلبکارم', p.owedToMe, '+ ')}
    ${line('تومانِ دریافتی برای ارزِ هنوز تحویل‌نشده', p.receivedEarly, '− ')}
    <div style="display:flex;justify-content:space-between;border-top:1px solid var(--line);margin-top:6px;padding-top:6px"><span>= حساب «ارز» در سرمایه</span><b>${nf(p.target)}</b></div>
    <small class="dim">${!bridgeOn() ? 'تبادل با سرمایه از این دستگاه خاموش است.' : fxIssue ? esc(fxIssue) : localStorage.getItem('sarafi_bridge_invalid')?'گزارش جدید ارسال نشد. تاریخ و بهای خرج‌ها و وضعیت تطبیق را بررسی کنید.': pub ? 'آخرین ارسال تأییدشده به صندوق · '+new Date(pub.at).toLocaleString('fa-IR')+' · دریافت در سرمایه جداگانه بررسی می‌شود.' : 'ارسال به صندوق هنوز تأیید نشده است.'}</small></div>`;
}

// ---------------- Report & CSV Export ----------------
function vReport() {
  const c = CV(), t = today(), months = [];
  for (let k = 0; k < 6; k++) { let m = t.m - k, y = t.y; while (m < 0) { m += 12; y--; } months.push({ y, m }); }
  const v = vault(c);
  const cell = (a, tm) => a ? mask(fx(a, c)) + '<small>' + mask(nf(tm)+' تومان') + '</small>' : '—';
  const mktSum = marketDiffSummary(c);
  const cats = spendByCategory(c, v);
  const fmtSigned = n => n === 0 ? '۰' : mask((n < 0 ? '−' : '+') + nf(Math.abs(n)));
  return `${curSeg()}<div class="daily-grid"><div><div class="kpis" style="margin-top:16px"><div><small>سود فروش‌ها (تومان)</small><b>${mask(nf(v.realized))}</b></div><div><small>سود/زیان ارزش (تومان)</small><b class="${v.unreal < 0 ? 'is-late' : ''}">${v.unreal == null ? '—' : mask((v.unreal < 0 ? '−' : '+') + nf(Math.abs(v.unreal)))}</b></div></div>
  <h3 class="sec">شش ماه اخیر — ${CUR[c].n}</h3><div class="tbl report-rows"><table><thead><tr><th>ماه</th><th>خرید</th><th>فروش</th><th>سود فروش</th><th>خرج</th></tr></thead><tbody>
  ${months.map(x => {
    const s = monthSummary(x.y, x.m, c, v);
    const rz = s.realized ? `<b class="${s.realized < 0 ? 'is-late' : ''}">${fmtSigned(s.realized)}</b>` : '—';
    return `<tr><td>${MFA[x.m]} ${toFa(x.y)}</td><td data-title="خرید">${cell(s.buyA, s.buyT)}</td><td data-title="فروش">${cell(s.sellA, s.sellT)}</td><td data-title="سود فروش">${rz}${s.realized?' تومان':''}</td><td data-title="خرج">${cell(s.spA, s.spT)}</td></tr>`;
  }).join('')}
  </tbody></table></div>
  </div><div>
  ${mktSum.count > 0 ? `<h3 class="sec">عملکرد نسبت به نرخ بازار (${toFa(mktSum.count)} معامله)</h3><div class="kpis">
    <div><small>صرفه‌جویی در خرید (${toFa(mktSum.buyCount)})</small><b class="${mktSum.buyDiff < 0 ? 'is-late' : ''}">${fmtSigned(mktSum.buyDiff)}</b></div>
    <div><small>برتری در فروش (${toFa(mktSum.sellCount)})</small><b class="${mktSum.sellDiff < 0 ? 'is-late' : ''}">${fmtSigned(mktSum.sellDiff)}</b></div>
  </div><p class="note">جمع کل اختلاف با نرخ بازار: <b class="${mktSum.netDiff < 0 ? 'is-late' : ''}">${fmtSigned(mktSum.netDiff)} تومان</b></p>` : ''}
  ${cats.length ? `<h3 class="sec">خرج‌های ارزی به تفکیک دسته</h3><div class="list">${cats.map(k => `<div class="row"><div class="rb"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(k.cat)} (${toFa(k.pct)}٪)</b><span>${mask(fx(k.amt, c))} · ${mask(nf(k.toman))} تومان</span></div><div class="bar-wrap"><div class="bar-fill" style="width:${Math.max(4, k.pct)}%"></div></div></div></div>`).join('')}</div>` : ''}
  <button class="btn" style="margin-top:16px" onclick="exportCSV()">📥 خروجی اکسل (CSV)</button>
  <p class="dim" style="margin-top:8px">تغییر ارزش ارز تا فروش «تحقق‌نیافته» است و جزو سود حساب نمی‌شود. مبلغ تومانی خرج‌ها به میانگین بهای خرید است.</p></div></div>`;
}
async function exportCSV() {
  const t = today();
  const csv = buildExportCSV();
  if (await downloadOrShare(csv, `sarafi-export-${t.y}-${t.m + 1}-${t.d}.csv`, 'text/csv;charset=utf-8', 'خروجی صرافی')) {
    ntf('فایل CSV آماده شد');
  }
}

// ---------------- Dynamic Locations Management ----------------
function openLocsSheet() {
  const ls = getLocs();
  openSheet(`${sheetHead('محل‌های نگهداری ارز', 'کیف پول، حساب یا فرد امین')}
  <div class="list">${ls.map(l => {
    const used = locInUse(l.id);
    return `<div class="row"><div class="rb"><input id="loc_n_${esc(l.id)}" value="${esc(l.name)}" style="width:100%;padding:7px 10px;border-radius:9px;border:1px solid var(--line);background:var(--paper)"></div><div class="ra"><button class="mini ok" onclick="saveRenameLoc('${esc(l.id)}')">ذخیره</button>${ls.length > 1 && !used ? `<button class="mini bad" onclick="delLocRow('${esc(l.id)}')">حذف</button>` : ''}</div></div>`;
  }).join('')}</div>
  <h3 class="sec">افزودن محل جدید</h3>
  <div class="rb-in"><input id="loc_new" placeholder="مثلاً گاوصندوق، بانک…" autocomplete="off" onkeydown="if(event.key==='Enter')saveNewLoc()"><button class="btn pri" onclick="saveNewLoc()">افزودن</button></div>
  <button class="btn" onclick="closeSheet();go('vault')">بازگشت به صندوق</button>`);
}
async function saveNewLoc() {
  const name = val('loc_new');
  if (!String(name).trim()) return errIn('loc_new', 'نام محل را وارد کنید');
  await commit(() => addLoc(name), 'محل نگهداری اضافه شد');
  openLocsSheet();
}
async function saveRenameLoc(id) {
  const name = val('loc_n_' + id);
  if (!String(name).trim()) return errIn('loc_n_' + id, 'نام محل را وارد کنید');
  await commit(() => renameLoc(id, name), 'نام محل تغییر یافت');
  openLocsSheet();
}
async function delLocRow(id) {
  if (!confirm('این محل نگهداری حذف شود؟')) return;
  await commit(() => removeLoc(id), 'محل حذف شد');
  openLocsSheet();
}

// ---------------- Settings ----------------
const WATCH={...Object.fromEntries(FX_CODES.map(c=>[c,CUR[c].n])),GOLD18:'طلای ۱۸ عیار',SEKE:'سکه امامی',BTC:'بیت‌کوین',ONS:'اونس جهانی طلا'};
const APPEARANCE={auto:'مطابق سیستم',light:'روشن',dark:'تیره'};
const settingIcons={
  look:'<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 3a9 9 0 0 1 0 18" fill="currentColor"/>',
  rate:'<circle cx="9" cy="9" r="6"/><path d="M9 6v6m1.6-5H8.5a1 1 0 0 0 0 2h1a1 1 0 1 1 0 2H7.4M9 17a6 6 0 1 0 8-8"/>',
  pin:'<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  copy:'<path d="M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13 1 4.5 4.5 0 0 1 0 9M12 21v-9m-3 3 3-3 3 3"/>',
  link:'<path d="m10 14 4-4m-3-3 2-2a4.2 4.2 0 0 1 6 6l-2 2m-4 4-2 2a4.2 4.2 0 0 1-6-6l2-2"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>'
};
function prefRow(icon,title,status,action){
  return `<button class="pref-row" onclick="${action}"><span class="pref-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${settingIcons[icon]}</svg></span><strong>${title}</strong><small>${esc(status)}</small><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>`;
}
const prefBack='<button class="btn back-pref" onclick="openSettings()">بازگشت به تنظیمات</button>';
function openSettings(){
  const list=curs(), c=ghCfg();
  const needs=localStorage.getItem(GH_CONFLICT)==='1'||localStorage.getItem('sarafi_backup_failed');
  const backup=needs?'نیاز به بررسی':backupOn()&&automaticBackupPaused()?'دستی':backupOn()?(localStorage.getItem(GH_LAST)?'خودکار':'در انتظار ارسال'):c.owner?'نیاز به تنظیم':'دستی';
  openSheet(sheetHead('تنظیمات')+`<div class="pref-group">
    ${prefRow('look','ظاهر برنامه',APPEARANCE[ST.settings.theme]||APPEARANCE.auto,'openAppearance()')}
    ${prefRow('rate','ارزها و نرخ‌ها',list.length>2?toFa(list.length)+' ارز':list.map(k=>CUR[k].n).join(' و '),'openCurrencies()')}
    ${prefRow('pin','امنیت و قفل',pinEnabled()?'فعال':'غیرفعال','openSecurity()')}
    </div><div class="pref-group">
    ${prefRow('copy','پشتیبان و بازیابی',backup,'openBackups()')}
    ${prefRow('link','اتصال به برنامه‌ها',bridgeOn()?(fxIssue?'نیاز به بررسی':'سرمایه'):fxStopped()?'متوقف':FxChannel.registered()?'نیاز به بررسی':'اختیاری','openConnections()')}
    ${prefRow('info','دربارهٔ برنامه',APP_VERSION,'openAbout()')}</div>`);
}
async function preferences(patch,redraw=true){
  if(editing||restoring||writeBlocked||__appLocked){ntf('ذخیرهٔ تنظیمات فعلاً ممکن نیست.');return false;}
  const owner=ST,prior=ST.settings;
  ST.settings={...prior,...patch};
  const draft=ST.settings;
  const saved=await sv();
  if(!saved&&ST===owner&&ST.settings===draft)ST.settings=prior;
  if(ST!==owner||__appLocked)return false;
  if(patch.theme)applyTheme();
  if(redraw)render();
  if(saved&&(patch.autoRate||patch.currencies||patch.watch))fetchMarketRates(false);
  return saved;
}
function openAppearance(){
  openSheet(sheetHead('ظاهر برنامه')+'<div class="pref-group">'+Object.entries(APPEARANCE).map(([id,name])=>
    `<button class="pref-choice" aria-pressed="${ST.settings.theme===id}" onclick="setAppearance('${id}')">${name}<span aria-hidden="true">${ST.settings.theme===id?'✓':''}</span></button>`).join('')+'</div>'+prefBack);
}
async function setAppearance(theme){
  await preferences({theme});
  if($('sheet').querySelector('.pref-choice')&&$('ov').classList.contains('on'))openAppearance();
}
function watchFold(el){
  if(el.isConnected&&el.open===!!ST.settings.folded)preferences({folded:!el.open},false);
}
function switchRow(title,checked,fn,note='',locked=false){
  return `<label class="setting-toggle"><span>${title}${note?`<small>${note}</small>`:''}</span><input type="checkbox" role="switch" ${checked?'checked':''} ${locked?'disabled':''} onchange="${fn}"></label>`;
}
function openCurrencies(){
  const list=curs();
  openSheet(sheetHead('ارزها و نرخ‌ها')+
    switchRow('به‌روزرسانی خودکار نرخ‌ها',ST.settings.autoRate!==false,'preferences({autoRate:this.checked})','نرخ دستی امروز حفظ می‌شود.')+
    `<h3 class="sec">ارزهای دفتر</h3><div class="pref-group">
      ${FX_CODES.map(c=>switchRow(CUR[c].n,list.includes(c),`toggleCurrency(this,'${c}')`,c+(inBook(ST,c)?' · دارای سابقه':''),inBook(ST,c))).join('')}
    </div>`+prefRow('rate','تابلوی بازار',ST.settings.watch.length?toFa(ST.settings.watch.length)+' مورد':'خاموش','openWatch()')+prefBack);
}
async function toggleCurrency(el,c){
  const next=el.checked?[...curs(),c]:curs().filter(k=>k!==c);
  if(!next.length||inBook(ST,c)){el.checked=true;ntf('حداقل یک ارز باید فعال باشد.');return;}
  DF_CUR='ALL';
  if(!await preferences({currencies:next,cur:next.includes(CV())?CV():next[0]}))el.checked=curs().includes(c);
}
function openWatch(){
  openSheet(sheetHead('تابلوی بازار','فقط موارد انتخابی در خانه نمایش داده می‌شوند.')+
    '<div class="pref-group">'+Object.entries(WATCH).map(([k,name])=>switchRow(name,ST.settings.watch.includes(k),`setWatch(this,'${k}')`)).join('')+
    '</div><button class="btn" onclick="preferences({watch:[]});openCurrencies()">پنهان کردن تابلو</button><button class="btn" onclick="openCurrencies()">بازگشت به ارزها و نرخ‌ها</button>');
}
async function setWatch(el,k){
  const watch=ST.settings.watch.filter(x=>x!==k);
  if(el.checked)watch.push(k);
  if(!await preferences({watch,folded:false}))el.checked=ST.settings.watch.includes(k);
}
function openSecurity(){
  if(!pinEnabled())return openPinSheet();
  openSheet(sheetHead('امنیت و قفل','قفل برنامه فعال است')+'<button class="btn pri" onclick="lockNow()">قفل فوری</button><button class="btn" onclick="openPinSheet()">تغییر یا حذف رمز</button>'+prefBack);
}
function openBackups(){
  const at=ST.settings.lastBackup;
  openSheet(sheetHead('پشتیبان و بازیابی')+`
    <h3 class="sec">فایل روی دستگاه</h3>
    <p class="dim">${at?'آخرین تهیهٔ فایل '+new Date(at).toLocaleString('fa-IR'):'فایل را در محلی امن نگه دارید.'}</p>
    <button class="btn pri" onclick="doBackup()">تهیهٔ فایل پشتیبان</button>
    <label class="btn" style="position:relative">بازیابی از فایل<input type="file" aria-label="بازیابی از فایل" accept=".json,application/json" onchange="restoreFile(this)" style="position:absolute;inset:0;opacity:0;width:100%"></label>
    <h3 class="sec">پشتیبان آنلاین</h3>${autoBackupControl()}
    <p class="dim" id="gh-status">${ghCfg().owner?esc(ghStatusText()):'پشتیبان خودکار فعال نیست.'}</p>
    ${ghOn()?`<button class="btn" onclick="ghBackup(false)" ${backupOn()?'':'disabled'}>پشتیبان رمزدار الآن</button><button class="btn" onclick="ghHist()">تاریخچه و بازیابی</button><div id="gh-hist"></div>`:''}
    <button class="btn" onclick="openGhSheet()">تنظیمات پیشرفتهٔ پشتیبان</button>`+prefBack);
}
// A user-initiated browser handoff. Only the designated hub window receives a port.
const QuickLink=(()=>{
 const app='Sarafi',gh='https://ahmadr59-ops.github.io';
 const supported=location.origin===gh&&location.pathname.startsWith('/'+app+'-APP/') ||
   app==='Amlak'&&location.origin==='https://amlak-ahmadr59.web.app';
 const hub=location.origin===gh?gh+'/Sarmaye-APP/':'https://finational-managment.web.app/';
 const origin=new URL(hub).origin;
 let stop=null;
 function start(){
   const note=document.getElementById('link-setup');
   const say=t=>{if(note)note.textContent=t;};
   const fallback='اتصال سریع در دسترس نیست. از «اتصال با کد» استفاده کنید.';
   if(!supported||window.top!==window||!window.MessageChannel)return say(fallback);
   if(stop)stop();
   const before=ghCfg(),dest=before.owner&&before.repo?(before.owner+'/'+before.repo).toLowerCase():'';
   const needsToken=!ghOn();
   const resume=app==='Sarafi'&&needsToken&&dest&&FxChannel.active(dest)||'';
   const win=window.open(hub+'#approve-'+app,'_blank');
   if(!win)return say(fallback);
   let port,started=false,ended=false;
   const end=(text='')=>{
     ended=true;clearTimeout(timer);window.removeEventListener('message',hello);
     window.removeEventListener('pagehide',cancel);port?.close();stop=null;if(text)say(text);
   };
   const cancel=()=>end();
   const timer=setTimeout(()=>end('زمان تأیید پایان یافت. وضعیت اتصال را بررسی کنید.'),180000);
   const valid=()=>!ended&&note?.isConnected&&document.getElementById('ov').classList.contains('on')&&
       !writeBlocked&&before.token===ghCfg().token&&before.owner===ghCfg().owner&&before.repo===ghCfg().repo;
   function hello(event){
     if(event.origin!==origin||event.source!==win||event.data!=='suite-ready-'+app||port||!valid())return;
     const channel=new MessageChannel();port=channel.port1;
     port.onmessage=async({data})=>{
       if(ended)return;
       if(data?.result){
         end(data.result==='ok'?'اتصال در سرمایه تأیید شد.':'اتصال کامل نشد. وضعیت هر دو برنامه را بررسی کنید.');
         if(data.result==='ok')finishQuickLink();
         return;
       }
       if(started||!valid()||!data||data.app!==app)return;
       started=true;
       try{
         if(!/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(data.dest)||dest&&dest!==data.dest||
            (needsToken&&(!data.token||typeof data.token!=='string')))throw Error();
         const [owner,repo]=data.dest.split('/');
         // Retain the local backup password. It is never sent through this channel.
         await acceptQuickLink({owner,repo,token:needsToken?data.token:before.token,pass:before.pass||''},data.code,valid,resume);
         port.postMessage({ready:true});
       }catch{port.postMessage({ready:false});end('اتصال کامل نشد. اینترنت و تنظیمات قبلی را بررسی کنید.');}
     };
     win.postMessage({app,dest,needsToken,resume},origin,[channel.port2]);
   }
   window.addEventListener('message',hello);window.addEventListener('pagehide',cancel);
   stop=cancel;
   say('در سرمایه، درخواست اتصال را تأیید کنید. اگر پنجره باز نشد، از «اتصال با کد» استفاده کنید.');
 }
 return {start,cancel(){stop?.();}};
})();
async function acceptQuickLink(c,key,valid,resume){
 if(resume){
   if(!valid()||__appLocked||restoring||ghBusy||fxRunning||ghRawCfg().enc||ghOn()||resume!==FxChannel.active(ghDest(c)))throw Error();
   const ctx={cfg:c,stamp:ghStamp(),generation:ghGeneration,valid};
   const l=await FxChannel.load(ghDest(c));
   const read=await ghFetch(ctx,FxChannel.path(l,'proof'));
   if(!read.ok||(await FxChannel.open(l,'proof',read.json())).purpose!=='pair')throw Error();
   assertCurrent(ctx);
   await persistGhCfg({...c,approved:true,share:true},valid);
   return;
 }
 if(!/^FX1-[A-Za-z0-9_-]{43}$/.test(key)||!valid()||__appLocked||restoring||ghBusy||fxRunning||
    FxChannel.registered()||!ghOn()&&(ghRawCfg().enc||ghRawCfg().token))throw Error();
 const ctx={cfg:c,stamp:ghStamp(),generation:ghGeneration,valid};
 await verifyPrivate(ctx);assertCurrent(ctx);
 const dest=ghDest(c),l=await FxChannel.derive(key,dest);
 const path=FxChannel.path(l,'proof');
 const content=await FxChannel.seal(l,'proof',{purpose:'pair'});
 const proof=await ghFetch(ctx,path,{method:'PUT',body:JSON.stringify({message:'FX pairing',content})});
 if(!proof.ok)throw Error();
 const read=await ghFetch(ctx,path);
 if(!read.ok||(await FxChannel.open(l,'proof',read.json())).purpose!=='pair')throw Error();
 assertCurrent(ctx);
 if(FxChannel.registered())throw Error();
 await persistGhCfg({...c,approved:true,share:true},valid);
 const current=ghContext();
 await FxChannel.bind(l,()=>{assertCurrent(current);return !FxChannel.registered();});
 forgetFxBase();localStorage.removeItem('sarafi-fx-paused');
 await syncFx(true);
}
function finishQuickLink(){
 if($('link-setup')&&$('ov').classList.contains('on'))openConnections();
 scheduleFxSync();
}
function fxToggle(){
 if(fxRunning||ghBusy)return;
 if(!ghOn()||!ghCfg().share){
   if(!ghOn()&&(ghRawCfg().token||ghRawCfg().enc)){
     openGhSheet('دسترسی قبلی را تأیید کنید. پیش از ذخیره، رمز بازیابی قبلی را نگه دارید.',true);return;
   }
   if(FxChannel.registered()&&(ghOn()||!ghRawCfg().session))return openGhSheet('',true);
   return QuickLink.start();
 }
 if(!FxChannel.active(ghDest(ghCfg())))return QuickLink.start();
 try{
   if(fxStopped())localStorage.removeItem('sarafi-fx-paused');
   else localStorage.setItem('sarafi-fx-paused','1');
 }catch{return ntf('ذخیرهٔ وضعیت ممکن نشد.');}
 clearTimeout(pubTimer);fxAgain=false;
 openConnections();
 if(!fxStopped())syncFx(true);
}
async function useExistingAccess(){
 if(!ghOn()||__appLocked)return;
 const ctx=ghContext();
 try{
   await verifyPrivate(ctx);assertCurrent(ctx);
   await persistGhCfg({...ctx.cfg,share:true},()=>$('ov').classList.contains('on')&&!!$('link-setup'));
   openConnections();$('fx-manual').open=true;
 }catch{ntf('دسترسی تأیید نشد.');}
}
function fxState(){
 const cfg=ghCfg(),known=FxChannel.registered();
 const active=bridgeOn(),ref=FxChannel.active(ghDest(cfg));
 const last=ref&&fxBase?.ref===ref&&fxBase.dest===ghDest(cfg)?fxBase.checked:0;
 const text=fxRunning?'در حال بررسی…':!known?'هنوز متصل نشده':!ghOn()&&ghRawCfg().session?'دسترسی این نشست پایان یافته، برای تمدید کلید را بزنید.':!ghOn()||!ref||!cfg.share?'دسترسی را بررسی کنید':
   fxStopped()?'متوقف در این دستگاه':navigator.onLine===false?'آفلاین':fxIssue?'نیاز به بررسی':
   last?'تبادل خودکار روشن است':'در انتظار اولین گزارش';
 return `<div class="link-row"><strong>اتصال به سرمایه</strong>
   <button role="switch" type="button" aria-label="تبادل با سرمایه" aria-checked="${!!active}" onclick="fxToggle()" ${fxRunning?'disabled':''}></button></div>
   <div class="link-state" role="status">${text}${last?`<small>آخرین تأیید گزارش · ${new Date(last).toLocaleString('fa-IR')}</small>`:''}
   ${fxIssue&&active?`<small>${esc(fxIssue)}</small>`:''}</div>
   ${active?`<button class="btn" onclick="syncFx(true)" ${fxRunning?'disabled':''}>همگام‌سازی اکنون</button>`:''}`;
}
function paintFxState(){
 const node=$('fx-state');if(node?.isConnected)node.innerHTML=fxState();
}
function openConnections(){
 const known=FxChannel.registered();
 openSheet(sheetHead('اتصال به برنامه‌ها')+`<div id="fx-state">${fxState()}</div>
   ${!known?'<p class="dim">برای تبادل موجودی، خرج‌ها و انتقال‌های انتخابی، کلید را روشن و در سرمایه تأیید کنید.</p>':''}
   ${!pinEnabled()?'<small class="dim">برای حفظ دسترسی پس از بستن صرافی، قفل برنامه را فعال کنید.</small>':''}
   <p id="link-setup" role="status" class="dim"></p>
   <details id="fx-manual" class="link-tools"><summary>${known?'جزئیات و تنظیمات پیشرفته':'اتصال با کد'}</summary>
   ${ghOn()&&ghCfg().share?fxControls():ghOn()?'<button class="btn" onclick="useExistingAccess()">استفاده از دسترسی فعلی</button>':''}
   <button class="btn" onclick="openGhSheet('',true)">دسترسی به مخزن خصوصی</button></details>`+prefBack);
}
function openAbout(){
  openSheet(sheetHead('دربارهٔ برنامه')+`<div class="start-card"><h2>صرافی</h2><p>دفتر شخصی خرید، فروش و نگهداری ارز</p><bdi>${APP_VERSION}</bdi><p class="credit" dir="ltr">Creator · Ahmad Rezazadeh</p></div>`+prefBack);
}

// ---------------- Boot ----------------
async function boot() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await loadState();
  applyTheme();
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (ST.settings.theme === 'auto') applyTheme(); });
  const t = today();
  $('hdate').textContent = `${t.wd || ''} ${fmtD(t)}`;
  if (pinEnabled()) {
    __appLocked = true;
    $('view').innerHTML = '';
    $('lock-ov').classList.add('on');
    setTimeout(() => { const i = $('lock-in'); if (i) i.focus(); }, 50);
  } else {
    render();
    setTimeout(() => { if (!__appLocked && typeof fetchMarketRates === 'function') fetchMarketRates(false); }, 1200);
    setTimeout(() => { if (backupOn() && (Date.now() - (+localStorage.getItem(GH_LAST) || 0)) > 6 * 3600e3) ghBackup(true); }, 6000);
    scheduleFxSync();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !__appLocked) {
      if (typeof fetchMarketRates === 'function') fetchMarketRates(false);
      scheduleFxSync();
    }
  });
  window.addEventListener('online',()=>{ scheduleFxSync(); if (!__appLocked) fetchMarketRates(false); });
  window.addEventListener('pageshow',scheduleFxSync);
  setInterval(()=>{if(!document.hidden)scheduleFxSync();},300000);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
