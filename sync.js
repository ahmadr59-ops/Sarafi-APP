'use strict';
// ============================================================
// «صرافی» v3.0 — Storage, PIN lock, GitHub backup & «سرمایه» bridge
// ============================================================
const DBN = 'sarafi', STORE = 'kv';
let _dbP = null;
function idb() {
  if (!_dbP) {
    _dbP = new Promise((res, rej) => {
      const r = indexedDB.open(DBN, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => { r.result.onclose = () => { _dbP = null; }; res(r.result); };
      r.onerror = () => { _dbP = null; rej(r.error); };
    });
  }
  return _dbP;
}
async function dbGet(k) {
  const db = await idb();
  return new Promise((res, rej) => {
    const q = db.transaction(STORE, 'readonly').objectStore(STORE).get(k);
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
// Keep the exact disk image before normalization. Compare and replace in one
// IndexedDB transaction, including for old ledgers without a revision field.
let diskImage, writeBlocked=false, restoring=false, editing=false;
function stopWrites(message) {
  writeBlocked=true;
  clearTimeout(ghTimer);clearTimeout(pubTimer);
  const box=typeof document!=='undefined'&&document.getElementById('write-alert');
  if(box){
    box.hidden=false;
    box.textContent=message+' ';
    const reload=document.createElement('button');
    reload.className='btn';reload.textContent='بازگشایی آخرین دفتر';
    reload.onclick=()=>location.reload();box.append(reload);
  }
  return Error(message);
}
function staleBook(){
  return stopWrites('نسخهٔ دیگری از دفتر ذخیره شده است. تغییر این پنجره ثبت نشد. مبلغ را یادداشت کنید و دفتر را دوباره باز کنید.');
}
function imageOf(raw){return JSON.stringify(raw??null);}
async function requireCurrentBook(){
  if(writeBlocked||restoring)throw Error('دفتر را دوباره باز کنید.');
  if(diskImage===undefined)return;
  const current=await dbGet('state');
  if(imageOf(current)!==diskImage)throw staleBook();
}
async function dbSet(k, v) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store=tx.objectStore(STORE);
    let conflict=false;
    if(k!=='state')store.put(v,k);
    else {
      const read=store.get(k);
      read.onsuccess=()=>{
        if(writeBlocked || diskImage===undefined || imageOf(read.result)!==diskImage){
          conflict=true;tx.abort();return;
        }
        store.put(v,k);
      };
    }
    tx.oncomplete=()=>{if(k==='state')diskImage=imageOf(v);res();};
    tx.onabort=()=>rej(conflict?staleBook():tx.error);
  });
}

// This tab must never borrow another tab's newer write permission.
function readFxBase(){
  try { return JSON.parse(localStorage.getItem('sarafi_pub') || 'null'); } catch { return null; }
}
let fxBase = readFxBase(), fxIssue = '';
function forgetFxBase(){
  fxBase=null; fxIssue='';
  localStorage.removeItem('sarafi_pub');
}
function rememberFx(ctx,sha,st){
  assertCurrent(ctx);
  const next={checked:Date.now(),ref:ctx.link.ref,dest:ctx.link.dest,sha,revision:st.revision,at:st.at,target:st.target};
  localStorage.setItem('sarafi_pub',JSON.stringify(next));
  fxBase=next;
  localStorage.removeItem('sarafi_bridge_invalid');
  fxNotice('');
}
function fxNotice(message){
  fxIssue=message;
  if(typeof $==='function'){
    for(const id of ['fx-alert','fx-attention']){
      const status=$(id);
      if(status){status.textContent=message;status.hidden=!message;}
    }
  }
  return false;
}
async function loadState() {
  fxBase=readFxBase();
  let raw = null;
  try {
    raw = await dbGet('state');
    diskImage=imageOf(raw);
  } catch (e) {
    try { raw = JSON.parse(localStorage.getItem('sarafi_state') || 'null'); } catch (_) {}
    stopWrites('دسترسی به دفتر اصلی ممکن نیست. این نمایش فقط خواندنی است. فضای ذخیره‌سازی را بررسی کنید.');
  }
  // Keep untouched copies before one-time major upgrades
  if (raw && !(raw.v >= 2)) { try { await dbSet('state_v1_backup', JSON.parse(JSON.stringify(raw))); } catch (e) {} }
  if (raw && raw.v === 2) { try { await dbSet('state_v2_backup', JSON.parse(JSON.stringify(raw))); } catch (e) {} }
  if(raw?.v===3&&!writeBlocked){
    try{if(!await dbGet('state_v3_backup'))await dbSet('state_v3_backup',JSON.parse(JSON.stringify(raw)));}
    catch{stopWrites('ذخیرهٔ نسخهٔ قبل از ارتقا ممکن نشد. فضای دستگاه را بررسی کنید.');}
  }
  ST = normalize(raw);
  reopenDetachedPayments();
  if (!writeBlocked && raw && !(raw.v >= 3)) await sv();
}

let UNDO = null, saveQueue = Promise.resolve();
function sv(strict=false) {
  const snap = JSON.parse(JSON.stringify(ST));
  const run = saveQueue.then(async () => {
    if(writeBlocked||restoring)throw Error('دفتر آمادهٔ نوشتن نیست.');
    try { await dbSet('state',snap); }
    catch(e){
      if(!writeBlocked&&(!strict||!editing||saveQueue!==scheduled))stopWrites('ذخیره تأیید نشد. فضای دستگاه را بررسی کنید و دفتر را دوباره باز کنید.');
      throw e;
    }
  });
  const scheduled=saveQueue = run.catch(() => {});
  return run.then(() => {

    if (typeof ghSchedule === 'function') ghSchedule();
    if (typeof schedulePublish === 'function') schedulePublish();
    return true;
  },e=>{
    if(strict)throw e;
    ntf(e.message);return false;
  });
}
async function commit(fn, msg) {
  if(editing||restoring)return false;
  if(writeBlocked){ntf('ثبت انجام نشد. دفتر را دوباره باز کنید.');return false;}
  editing=true;
  try {return await commitOnce(fn,msg);}
  finally {editing=false;}
}
async function commitOnce(fn,msg) {
  const before = JSON.stringify(ST);
  try { fn();reopenDetachedPayments(); } catch (e) { ST=JSON.parse(before);ntf(e.message); return false; }
  const owner=ST,write=sv(true),pending=saveQueue;
  try { await write; } catch (e) {
    if (ST===owner && pending===saveQueue) ST=JSON.parse(before);
    ntf(writeBlocked?e.message:'ثبت روی دستگاه تأیید نشد. فضای ذخیره‌سازی را بررسی کنید.');
    return false;
  }
  UNDO = before;
  closeSheet();
  render();
  ntf(msg, true);
  return true;
}
async function undo() {
  if (!UNDO||editing||restoring||writeBlocked) return;
  const previous=UNDO;
  if(await commit(()=>{ST=normalize(JSON.parse(previous));},'بازگردانی شد')){
    UNDO=null;ntf('بازگردانی شد');
  }
}

async function downloadOrShare(text, name, mime, title) {
  const file = new File([text], name, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}
async function doBackup() {
  const t = today();
  if (await downloadOrShare(JSON.stringify({ type: 'sarafi-backup', version: 4, exportedAt: Date.now(), state: ST }), `sarafi-backup-${t.y}-${t.m + 1}-${t.d}.json`, 'application/json', 'پشتیبان صرافی')) {
    ST.settings.lastBackup = Date.now();
    if(await sv())ntf('فایل پشتیبان آماده شد');
  }
}
// Validate before replacement. The old ledger stays visible until IndexedDB confirms the write.
function restoreCandidate(d){
  const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)&&!Object.hasOwn(x,'__proto__');
  const arrays=['openings','rates','deals','moves','spends','swaps','counts','bridge'];
  if(!obj(d)||d.sarafiEnc!=null||!Array.isArray(d.deals)||(d.v!=null&&![1,2,3,4].includes(d.v))||
    (d.settings!=null&&!obj(d.settings))||(d.bridgeDone!=null&&!obj(d.bridgeDone))||
    arrays.some(k=>(Object.hasOwn(d,k)||d.v>=3)&&(!Array.isArray(d[k])||!d[k].every(obj))))
    throw Error('ساختار نسخهٔ پشتیبان معتبر نیست.');
  const ledger=normalize(d);
  if(ledger.fxLinks!=null&&(!obj(ledger.fxLinks)||Object.entries(ledger.fxLinks).some(([id,row])=>
    !obj(row)||!obj(row.source)||!validateInbox({items:{[id]:row.source}})||
    (row.payment&&(!row.deal||!obj(row.date)||!Number.isFinite(row.amount))))))throw Error('اطلاعات تطبیق پشتیبان معتبر نیست.');
  reopenDetachedPayments(ledger);
  delete ledger.fxCleanup; // a backup cannot authorize remote inbox removal
  return ledger;
}
async function replaceLedger(next,backupKey,valid){
  const queue=saveQueue,owner=ST;
  const check=()=>{
    if(__appLocked||owner!==ST||queue!==saveQueue||!valid())throw Error('دفتر یا اتصال تغییر کرد. دوباره بررسی کنید.');
  };
  await queue;check();
  if(editing||restoring||writeBlocked)throw Error('دفتر آماده نیست.');
  await dbSet(backupKey,JSON.parse(JSON.stringify(owner)));check();
  clearTimeout(ghTimer);clearTimeout(pubTimer);
  if(ghRawCfg().owner){
    localStorage.setItem(GH_CONFLICT,'1');localStorage.removeItem(GH_SHA);
  }
  forgetFxBase();
  restoring=true;
  try {await dbSet('state',next);ST=next;UNDO=null;}
  finally {restoring=false;}
  if(!__appLocked){applyTheme();closeSheet();render();}
}
async function restoreFile(input) {
  try {
    const f=input.files[0];if(!f)return;
    const owner=ST,queue=saveQueue;
    const d=JSON.parse(await f.text());
    if(d.type!=='sarafi-backup'||!d.state||d.version>4)throw Error();
    const next=restoreCandidate(d.state);
    if(!confirm('همهٔ داده‌های فعلی با فایل پشتیبان جایگزین شود؟'))return;
    await replaceLedger(next,'state_before_restore',()=>ST===owner&&queue===saveQueue);
    ntf('بازیابی انجام شد');
  }catch{ntf('بازیابی تأیید نشد. فایل و فضای ذخیره‌سازی را بررسی کنید.');}
  finally{input.value='';}
}

// ============================================================
// GITHUB PRIVATE-REPO BACKUP + APP PIN LOCK (reachable in Iran without VPN)
// Same repo/token as «سرمایه» works (different file). Config is device-only
// (localStorage) — never inside ST or any backup. Each backup = one commit.
// ============================================================
const GH_KEY = 'sarafi_gh_cfg', GH_LAST = 'sarafi_gh_last', GH_SHA = 'sarafi_gh_sha', GH_CONFLICT = 'sarafi_gh_conflict', GH_FILE = 'sarafi-backup.json', PIN_KEY = 'sarafi_pin';
let ghTimer = null, ghBusy = false, ghQueue = Promise.resolve(), __appLocked = false, __pinWrapKey = null, __ghSecretCache = null;

function ghRun(fn) { const p = ghQueue.then(fn, fn); ghQueue = p.catch(() => {}); return p; }
function pinCfg() { try { const p = JSON.parse(localStorage.getItem(PIN_KEY) || 'null'); return p && p.hash ? p : null; } catch (e) { return null; } }
function pinEnabled() { return !!pinCfg(); }
async function pinDeriveHash(pin, saltB64) {
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(normDigits(pin)), { name: 'PBKDF2' }, false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: s2b(saltB64), iterations: 200000, hash: 'SHA-256' }, km, 256);
  return b2s(bits);
}
async function pinDeriveWrapKey(pin, wrapSaltB64) {
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(normDigits(pin)), { name: 'PBKDF2' }, false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: s2b(wrapSaltB64), iterations: 200000, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function ghRawCfg() { try { return JSON.parse(localStorage.getItem(GH_KEY) || '{}') || {}; } catch (e) { return {}; } }
let ghGeneration = 0;
const ghDest = c => (c.owner + '/' + c.repo).toLowerCase();
const ghStamp = () => localStorage.getItem(GH_KEY);
function ghCfg() {
  if (__appLocked) return {};
  const raw = ghRawCfg() || {};
  const sec = __ghSecretCache?.stamp === ghStamp() ? __ghSecretCache : null;
  const meta = { owner: raw.owner || '', repo: raw.repo || '' };
  if (sec) return { ...meta, ...sec.values };
  // Old installations can hold the only copy of a recovery password.
  // Never send from an old unconfirmed configuration or silently erase it.
  if (!raw.enc && !raw.session && raw.token) return { ...meta, token: raw.token, pass: raw.pass || '' };
  return meta;
}
function stopGh() {
  ghGeneration++;
  clearTimeout(ghTimer);clearTimeout(pubTimer);
  __ghSecretCache = null;
}
function clearTracking(){
  forgetFxBase();
  for (const k of [GH_SHA, GH_CONFLICT, GH_LAST, 'sarafi_pub','sarafi_bridge_invalid','sarafi_backup_failed']) localStorage.removeItem(k);
}
async function persistGhCfg(c, current = () => true) {
  const clean = { owner:c.owner, repo:c.repo };
  const secrets = { token:c.token, pass:c.pass || '', approved:c.approved===true, share:c.share===true };
  const stamp=ghStamp(),generation=ghGeneration;
  if (pinEnabled()) {
    if (!__pinWrapKey || !crypto.subtle) throw Error('قفل را دوباره باز کنید.');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(ghDest(clean))},
      __pinWrapKey,new TextEncoder().encode(JSON.stringify(secrets)));
    clean.enc = {v:2,iv:b2s(iv),data:b2s(ct)};
  } else {
    clean.session = b2s(crypto.getRandomValues(new Uint8Array(16)));
  }
  if (!current() || stamp!==ghStamp() || generation!==ghGeneration || __appLocked) throw Error('تنظیمات تغییر کرد.');
  const encoded = JSON.stringify(clean);
  localStorage.setItem(GH_KEY,encoded);
  stopGh();
  __ghSecretCache = {stamp:encoded,values:secrets};
}
async function unlockGhSecrets(wrapKey) {
  const raw=ghRawCfg(),stamp=ghStamp();
  if (!raw?.enc || !wrapKey) return;
  try {
    const alg={name:'AES-GCM',iv:s2b(raw.enc.iv)};
    if (raw.enc.v===2) alg.additionalData=new TextEncoder().encode(ghDest(raw));
    else if (raw.enc.v!==1) throw Error();
    const pt=await crypto.subtle.decrypt(alg,wrapKey,s2b(raw.enc.data));
    const sec=JSON.parse(new TextDecoder().decode(pt));
    if (stamp===ghStamp()) __ghSecretCache={stamp,values:{token:sec.token,pass:sec.pass||'',
      approved:raw.enc.v===2 && sec.approved===true,share:raw.enc.v===2 && sec.share===true}};
  } catch { __ghSecretCache=null; }
}
async function switchPin(next,key,previous) {
  if (ghRawCfg()?.enc && !previous.token) return ntf('ابتدا دسترسی به رمز پشتیبان قبلی را بررسی کنید.');
  const old=localStorage.getItem(PIN_KEY),prevKey=__pinWrapKey;
  if (!next && previous.token && !confirm('پس از حذف قفل، توکن و رمز پشتیبان فقط تا بستن برنامه در حافظه می‌مانند. نسخهٔ رمز را دارید؟')) return false;
  try {
    if (next) localStorage.setItem(PIN_KEY,JSON.stringify(next));else localStorage.removeItem(PIN_KEY);
    __pinWrapKey=key;
    if (previous.token) await persistGhCfg(previous);
    return true;
  } catch {
    __pinWrapKey=__appLocked?null:prevKey;
    if (old) localStorage.setItem(PIN_KEY,old);else localStorage.removeItem(PIN_KEY);
    ntf('تغییر قفل انجام نشد. فضای ذخیره‌سازی را بررسی کنید.');return false;
  }
}

function openPinSheet() {
  const on = pinEnabled();
  openSheet(`${sheetHead(on ? 'تغییر / حذف رمز ورود' : 'تنظیم رمز ورود', 'برای باز کردن دفتر روی این دستگاه')}
  ${on ? field('رمز فعلی', `<input id="pin_cur" type="password" inputmode="numeric" autocomplete="off">`) : ''}
  ${field(on ? 'رمز جدید (برای تغییر)' : 'رمز ورود (حداقل ۴ کاراکتر یا رقم)', `<input id="pin_new" type="password" inputmode="numeric" autocomplete="off">`)}
  ${field('تکرار رمز جدید', `<input id="pin_new2" type="password" inputmode="numeric" autocomplete="off">`)}
  <button class="btn pri" onclick="savePin()">${on ? 'تغییر رمز' : 'فعال‌سازی قفل'}</button>
  ${on ? `<button class="btn danger" onclick="disablePin()">حذف قفل برنامه</button>` : ''}
  <button class="btn" onclick="openSettings()">بازگشت</button>`);
}
async function savePin() {
  const cfg = pinCfg();
  const prevGh = ghCfg();
  if (cfg) {
    const cur = normDigits(val('pin_cur'));
    if (!cur) return errIn('pin_cur', 'رمز فعلی را وارد کنید');
    if (await pinDeriveHash(cur, cfg.salt) !== cfg.hash) return errIn('pin_cur', 'رمز فعلی اشتباه است');
  }
  const p1 = normDigits(val('pin_new')).trim(), p2 = normDigits(val('pin_new2')).trim();
  if (p1.length < 4) return errIn('pin_new', 'رمز باید حداقل ۴ کاراکتر باشد');
  if (p1 !== p2) return errIn('pin_new2', 'تکرار رمز مطابقت ندارد');
  const salt = b2s(crypto.getRandomValues(new Uint8Array(16))), wrapSalt = b2s(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await pinDeriveHash(p1, salt);
  const wk = await pinDeriveWrapKey(p1, wrapSalt);
  if (!await switchPin({v:1,salt,wrapSalt,hash},wk,prevGh)) return;
  closeSheet();
  render();
  ntf('قفل برنامه فعال شد');
}
async function disablePin() {
  const cfg = pinCfg(); if (!cfg) return;
  const cur = normDigits(val('pin_cur'));
  if (!cur) return errIn('pin_cur', 'رمز فعلی را وارد کنید');
  if (await pinDeriveHash(cur, cfg.salt) !== cfg.hash) return errIn('pin_cur', 'رمز فعلی اشتباه است');
  const prevGh = ghCfg();
  if (!await switchPin(null,null,prevGh)) return;
  closeSheet();
  render();
  ntf('قفل برنامه حذف شد');
}
function lockNow() {
  if (!pinEnabled()) return;
  closeSheet();
  stopGh();
  __appLocked = true;
  __pinWrapKey = null;
  __ghSecretCache = null;
  $('view').innerHTML = '';
  const errEl = $('lock-err'); if (errEl) errEl.style.display = 'none';
  $('lock-in').value = '';
  $('lock-ov').classList.add('on');
  setTimeout(() => { const i = $('lock-in'); if (i) i.focus(); }, 50);
}
async function unlockApp() {
  const pin = normDigits(val('lock-in'));
  const cfg = pinCfg();
  const errEl = $('lock-err');
  if (!cfg || !pin) { if (errEl) { errEl.textContent = 'رمز را وارد کنید'; errEl.style.display = 'block'; } return; }
  try {
    const h = await pinDeriveHash(pin, cfg.salt);
    if (h !== cfg.hash) {
      if (errEl) { errEl.textContent = 'رمز اشتباه است'; errEl.style.display = 'block'; }
      $('lock-in').value = '';
      $('lock-in').focus();
      return;
    }
    __pinWrapKey = await pinDeriveWrapKey(pin, cfg.wrapSalt);
    await unlockGhSecrets(__pinWrapKey);
    __appLocked = false;
    if (errEl) errEl.style.display = 'none';
    $('lock-in').value = '';
    $('lock-ov').classList.remove('on');
    render();
    setTimeout(() => { if (!__appLocked && typeof fetchMarketRates === 'function') fetchMarketRates(false); }, 1200);
    if (ghOn()) {
      setTimeout(() => { if (!__appLocked && backupOn() && (Date.now() - (+localStorage.getItem(GH_LAST) || 0)) > 6 * 3600e3) ghBackup(true); }, 6000);
      scheduleFxSync();
    }
  } catch (e) {
    if (errEl) { errEl.textContent = 'خطا در بررسی رمز'; errEl.style.display = 'block'; }
  }
}
function resetLockOnly() {
  if (!confirm('قفل برنامه و تنظیمات GitHub روی این دستگاه حذف می‌شود؛ داده‌های دفتر ارز در این دستگاه حفظ می‌ماند. ادامه؟')) return;
  FxChannel.forget(ghDest(ghRawCfg()));stopGh();clearTracking();
  localStorage.removeItem(PIN_KEY);
  localStorage.removeItem(GH_KEY);
  localStorage.removeItem(GH_LAST);
  localStorage.removeItem(GH_SHA);
  localStorage.removeItem(GH_CONFLICT);
  __appLocked = false;
  __pinWrapKey = null;
  __ghSecretCache = null;
  $('lock-in').value = '';
  $('lock-ov').classList.remove('on');
  render();
  ntf('قفل و توکن دستگاه حذف شد');
}

function ghOn() { const c = ghCfg(); return !!(c.approved && c.owner && c.repo && c.token); }
function backupOn(){return ghOn()&&!!ghCfg().pass?.trim();}
function fxStopped(){return localStorage.getItem('sarafi-fx-paused')==='1';}
function bridgeOn(){return !fxStopped()&&ghOn()&&ghCfg().share===true&&!!FxChannel.active(ghDest(ghCfg()));}
const b2s = b => { let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const s2b = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function ghKey(pass, salt, use, iter) {
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), { name: 'PBKDF2' }, false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter || 600000, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, [use]);
}
async function ghEnc(obj, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await ghKey(pass, salt, 'encrypt', 600000), new TextEncoder().encode(JSON.stringify(obj)));
  return { sarafiEnc: 2, salt: b2s(salt), iv: b2s(iv), data: b2s(ct) };
}
async function ghDec(e, pass) {
  const iter = e.sarafiEnc >= 2 ? 600000 : 50000;
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s2b(e.iv) }, await ghKey(pass, s2b(e.salt), 'decrypt', iter), s2b(e.data));
  return JSON.parse(new TextDecoder().decode(pt));
}
function ghContext(){
  const cfg=ghCfg();
  if (!ghOn()) throw Error('اتصال خصوصی GitHub را در تنظیمات تأیید کنید.');
  return {cfg,generation:ghGeneration,stamp:ghStamp()};
}
function assertCurrent(ctx){
  if (writeBlocked || restoring || __appLocked || ctx.generation!==ghGeneration || ctx.stamp!==ghStamp() || ctx.link&&fxStopped() || ctx.link&&FxChannel.active(ctx.link.dest)!==ctx.link.ref || ctx.valid && !ctx.valid())
    throw Error('اتصال یا دفتر تغییر کرد. دوباره بررسی کنید.');
}
async function ghRequest(ctx,path,opt={}){
  assertCurrent(ctx);
  const c=ctx.cfg;
  if (!/^[a-zA-Z0-9-]+$/.test(c.owner)||!/^[a-zA-Z0-9_.-]+$/.test(c.repo)||/^\.{1,2}$/.test(c.repo)||!c.token)
    throw Error('نام مالک، نام مخزن و توکن را بررسی کنید.');
  const headers={Authorization:'Bearer '+c.token, Accept:opt.accept||'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
  if(opt.body)headers['Content-Type']='application/json';
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),15000);
  try{
    const r=await fetch('https://api.github.com/repos/'+c.owner+'/'+c.repo+path,{
      method:opt.method||'GET',body:opt.body,headers,cache:'no-store',signal:ctrl.signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'
    });
    const text=r.ok?await r.text():'';
    assertCurrent(ctx);
    return {ok:r.ok,status:r.status,json:()=>JSON.parse(text),text:()=>text};
  }finally{clearTimeout(timer);}
}
async function verifyPrivate(ctx){
  const r=await ghRequest(ctx,'');
  if(!r.ok)throw Error(ghErr(r));
  const repo=r.json();
  if(repo.private!==true || repo.full_name?.toLowerCase()!==ghDest(ctx.cfg)) throw Error('فقط مخزن خصوصی با نام دقیق پذیرفته می‌شود.');
}
async function ghFetch(ctx,path,opt){
  await verifyPrivate(ctx);
  return ghRequest(ctx,path,opt);
}

function ghErr(r) {
  return r.status === 401 ? 'توکن نامعتبر یا منقضی است'
    : r.status === 403 ? 'مجوز دسترسی یا محدودیت GitHub را بررسی کنید'
    : r.status === 404 ? 'ریپو پیدا نشد یا توکن به آن دسترسی ندارد'
    : 'خطای GitHub (' + r.status + ')';
}
function ghBackup(silent) {
  if(silent&&automaticBackupPaused())return Promise.resolve(false);
  if (!backupOn()) { if (!silent) ntf('ابتدا تنظیمات اتصال و رمز پشتیبان را ذخیره کنید.'); return Promise.resolve(false); }
  const ctx=ghContext();
  return ghRun(async () => {
    if (!backupOn() || ghBusy || ctx.generation!==ghGeneration) return false;
    ghBusy = true;
    try {
      await saveQueue;
      await requireCurrentBook();
      const hasData = !!(ST.started || ST.deals.length || ST.openings.length || ST.spends.length || ST.swaps.length);
      if (silent && !hasData) return false;
      assertCurrent(ctx);
      const owner=ST,queue=saveQueue;
      ctx.valid=()=>owner===ST && queue===saveQueue&&!writeBlocked&&!restoring;
      const snapshot=JSON.parse(JSON.stringify(ST));
      const payload=JSON.stringify(await ghEnc(snapshot,ctx.cfg.pass));
      const knownSha = localStorage.getItem(GH_SHA) || '';
      const review=localStorage.getItem(GH_CONFLICT)==='1';
      if(review&&silent)return false;
      let approvedSha=null;
      for (let i = 0; i < 3; i++) {
        let sha;
        const g = await ghFetch(ctx,'/contents/' + GH_FILE);
        if (g.ok) {
          const info=g.json();
          if(info.type!=='file'||!/^[a-f0-9]{40}$/.test(info.sha))throw Error('نسخهٔ مقصد معتبر نیست.');
          sha=info.sha;
        }
        else if (g.status !== 404) throw new Error(ghErr(g));
        if ((review||(sha||'')!==knownSha) && approvedSha!==(sha||'')) {
          localStorage.setItem(GH_CONFLICT,'1');
          if (silent || i>0 || !confirm('نسخهٔ مقصد تغییر کرده یا حذف شده است. پشتیبان فعلی جای آن نوشته شود؟')) return false;
          approvedSha=sha||'';
        }
        await requireCurrentBook();
        const t = today();
        const p = await ghFetch(ctx,'/contents/' + GH_FILE, {
          method: 'PUT',
          body: JSON.stringify({
            message: `صرافی ${t.y}/${t.m + 1}/${t.d} ${new Date().toTimeString().slice(0, 5)} — ${APP_VERSION}`,
            content: b2s(new TextEncoder().encode(payload)),
            sha
          })
        });
        if (p.ok) {
          const newSha=p.json()?.content?.sha;
          if (!/^[a-f0-9]{40}$/.test(newSha)) throw Error('ثبت پشتیبان تأیید نشد.');
          assertCurrent(ctx);
          localStorage.setItem(GH_SHA,newSha);
          localStorage.removeItem(GH_CONFLICT);localStorage.removeItem('sarafi_backup_failed');
          localStorage.setItem(GH_LAST, String(Date.now()));
          const el = $('gh-status'); if (el) el.textContent = ghStatusText();
          if (!silent) ntf('پشتیبان در GitHub ذخیره شد');
          return true;
        }
        if (p.status !== 409 && p.status !== 422) throw new Error(ghErr(p));
      }
      throw new Error('تداخل هم‌زمان در GitHub؛ دوباره تلاش کنید');
    } catch (e) {
      try{assertCurrent(ctx);localStorage.setItem('sarafi_backup_failed','1');}catch{}
      if (!silent) ntf('پشتیبان GitHub: ' + ((e && e.name === 'AbortError') ? 'زمان اتصال تمام شد' : (e.message || 'اتصال برقرار نشد')));
      return false;
    } finally {
      ghBusy = false;
      const status=$('gh-status');if(status)status.textContent=ghStatusText();
    }
  });
}

// FX1. Both PWAs use the same format, separate device key stores and explicit pairing.
const FxChannel=(()=>{
 const storeName='sarafi-fx1',pointer=storeName+'-current';
 const fail=()=>{throw Error('کد اتصال صرافی یا فایل رمزدار معتبر نیست.');};
 const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
 const encode=a=>{let s='';const b=new Uint8Array(a);for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s);};
 const compact=b=>encode(b).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const utf=s=>new TextEncoder().encode(s);
 const parse=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
 const generate=()=> 'FX1-'+compact(crypto.getRandomValues(new Uint8Array(32)));
 async function derive(code,dest){
   if(!dest||!/^FX1-[A-Za-z0-9_-]{43}$/.test(code))fail();
   const raw=bytes(code.slice(4).replace(/-/g,'+').replace(/_/g,'/')+'=');
   if(compact(raw)!==code.slice(4))fail();
   const ref=compact(await crypto.subtle.digest('SHA-256',raw)).slice(0,22);
   const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
   raw.fill(0);return {dest,key,ref};
 }
 function path(l,kind){
   if(!['proof','inbox','status'].includes(kind)||!/^[a-zA-Z0-9_-]{22}$/.test(l.ref))fail();
   return '/contents/fx1-'+l.ref+'-'+kind+'.json';
 }
 const aad=(l,kind)=>utf('FX1|'+l.dest+'|'+path(l,kind));
 async function seal(l,kind,data){
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const plain=utf(JSON.stringify({unit:'IRT',data}));
   if(plain.length>700000)throw Error('حجم تبادل از ظرفیت یک فایل بیشتر است.');
   const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(l,kind)},l.key,plain);
   return encode(utf(JSON.stringify({v:1,iv:encode(iv),ct:encode(ct)})));
 }
 async function open(l,kind,file){
   try{
     if(file?.type!=='file'||file.encoding!=='base64'||!/^[a-f0-9]{40}$/.test(file.sha)||
       typeof file.content!=='string'||file.content.length>1400000)fail();
     const e=parse(bytes(file.content));
     if(e.v!==1||typeof e.iv!=='string'||typeof e.ct!=='string'||bytes(e.iv).length!==12)fail();
     const p=parse(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(e.iv),additionalData:aad(l,kind)},l.key,bytes(e.ct)));
     if(p.unit!=='IRT'||!p.data)fail();
     return p.data;
   }catch{fail();}
 }
 function device(op,value){
   return new Promise((resolve,reject)=>{
     const req=indexedDB.open(storeName,1);
     req.onupgradeneeded=()=>req.result.createObjectStore('links');
     req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('storage blocked'));
     req.onsuccess=()=>{
       const db=req.result;
       try{
         const tx=db.transaction('links',op==='get'?'readonly':'readwrite'),os=tx.objectStore('links');
         const r=op==='put'?os.put(value,value.ref):os[op](value);
         tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);
       }catch(e){reject(e);}finally{db.close();}
     };
   });
 }
 function active(dest){
   try{const p=JSON.parse(localStorage.getItem(pointer));return p&&p.dest===dest?p.ref:null;}catch{return null;}
 }
 async function load(dest){
   const ref=active(dest);if(!ref)throw Error('اتصال رمزدار صرافی را تنظیم کنید.');
   const l=await device('get',ref);
   if(!l?.key||l.ref!==ref||l.dest!==dest||active(dest)!==ref)fail();
   return l;
 }
 async function bind(l,valid){
   const before=localStorage.getItem(pointer),old=active(l.dest);
   await device('put',l);
   const saved=await device('get',l.ref);
   if(!saved?.key||saved.key.extractable||!valid()||before!==localStorage.getItem(pointer))fail();
   localStorage.setItem(pointer,JSON.stringify({ref:l.ref,dest:l.dest}));
   if(old&&old!==l.ref)device('delete',old).catch(()=>{});
 }
 function forget(dest){
   const ref=active(dest);if(!ref)return;
   localStorage.removeItem(pointer);device('delete',ref).catch(()=>{});
 }
 return {registered:()=>!!localStorage.getItem(pointer),generate,derive,active,path,seal,open,load,bind,forget};
})();

function validateInbox(data) {
  const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
  return obj(data)&&Object.keys(data).length===1&&obj(data.items)&&Object.entries(data.items).every(([id,it])=>{
    const d=it?.date;
    return /^[\w.:-]{1,249}$/.test(id)&&!Object.hasOwn(Object.prototype,id)&&obj(it)&&it.id===id&&
      (it.rev==null||Number.isSafeInteger(it.rev)&&it.rev>=0)&&['pay','recv'].includes(it.kind)&&Number.isSafeInteger(it.a)&&it.a>0&&obj(d)&&
      [d.y,d.m,d.d].every(Number.isInteger)&&d.y>=1300&&d.y<1500&&d.m>=0&&d.m<12&&d.d>=1&&d.d<=jMonthLen(d.y,d.m)&&
      typeof it.bank==='string'&&typeof it.acc==='string'&&Number.isSafeInteger(it.createdAt)&&it.createdAt>0;
  });
}
function validStatus(st){
  if(!st||st.v!==2||!Number.isSafeInteger(st.at)||st.at<=0||st.at>Date.now()+300000||
    !Number.isSafeInteger(st.target)||!Array.isArray(st.spends))return false;
  const seen=new Set();
  for(const x of st.spends){
    const d=x?.date;
    if(!x?.id||seen.has(x.id)||!Number.isFinite(x.toman)||x.toman<=0||!d||
      ![d.y,d.m,d.d].every(Number.isInteger)||d.y<1380||d.y>=1500||d.m<0||d.m>11||d.d<1||d.d>jMonthLen(d.y,d.m))return false;
    seen.add(x.id);
  }
  if(st.receipts==null)return st.phase==null&&st.revision==null;
  if(st.phase==='receipts'&&(st.ready!==false||st.target!==0||st.spends.length))return false;
  if(!['active','cleared','advance','receipts'].includes(st.phase)||(st.phase==='cleared'&&st.target!==0)||
    !Number.isSafeInteger(st.revision)||st.revision<1)return false;
  const refs=new Set();
  for(const k of ['settled','waiting','ignored']){
    if(!Array.isArray(st.receipts[k]))return false;
    for(const id of st.receipts[k]){
      if(typeof id!=='string'||!id||refs.has(id))return false;
      refs.add(id);
    }
  }
  const {review=[],stamps=[],waiting}=st.receipts;
  if(!Array.isArray(review)||!Array.isArray(stamps))return false;
  const open=new Set(waiting),seenStamp=new Set();
  if(new Set(review).size!==review.length||review.some(id=>!open.has(id)))return false;
  for(const pair of stamps){
    if(!Array.isArray(pair)||pair.length!==2||typeof pair[1]!=='string'||
        !refs.has(pair[0])||open.has(pair[0])||seenStamp.has(pair[0]))return false;
    seenStamp.add(pair[0]);
  }
  return true;
}
async function fxSession(ctx){
  const dest=ghDest(ctx.cfg);
  if(!ctx.link)ctx.link=await FxChannel.load(dest);
  assertCurrent(ctx);
  return ctx.link;
}
async function ghFileRead(ctx,file,legacy=false) {
  if (!bridgeOn()) throw Error('تبادل غیرفعال است');
  const l=await fxSession(ctx),kind=file==='sarafi-inbox.json'?'inbox':'status';
  if(legacy&&kind!=='inbox')throw Error();
  const g=await ghFetch(ctx,legacy?'/contents/sarafi-inbox.json':FxChannel.path(l,kind));
  if(g.status===404)return {sha:null,data:null};
  if(!g.ok)throw Error(ghErr(g));
  const j=g.json();
  if(j.type!=='file'||j.encoding!=='base64'||!/^[a-f0-9]{40}$/.test(j.sha)||!j.content)throw Error('فایل مقصد معتبر نیست');
  const data=legacy?JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(s2b(j.content))):await FxChannel.open(l,kind,j);
  if(file==='sarafi-inbox.json'?!validateInbox(data):!validStatus(data))throw Error('ساختار فایل پشتیبانی نمی‌شود');
  assertCurrent(ctx);
  return {sha:j.sha,data};
}
async function ghFileWrite(ctx,file,obj,msg,sha) {
  if(!bridgeOn()||!['sarafi-inbox.json','sarafi-status.json'].includes(file))throw Error('تبادل غیرفعال است');
  const l=await fxSession(ctx),kind=file==='sarafi-inbox.json'?'inbox':'status';
  const content=await FxChannel.seal(l,kind,obj);
  const result=await ghFetch(ctx,FxChannel.path(l,kind),{method:'PUT',body:JSON.stringify({message:msg,content,sha:sha||undefined})});
  if(result.ok&&!/^[a-f0-9]{40}$/.test(result.json()?.content?.sha))throw Error('ارسال تأیید نشد');
  assertCurrent(ctx);
  return result;
}
async function fetchSfInbox(manual=false,legacy=false) {
  if (!bridgeOn() || __appLocked) return 0;
  try {
    const ctx=ghContext(),owner=ST;ctx.valid=()=>ST===owner;
    const { data } = await ghFileRead(ctx,'sarafi-inbox.json',legacy);
    assertCurrent(ctx);
    const items = (data && data.items) || {};
    if(editing||restoring||writeBlocked)return 0;
    const before=JSON.stringify(ST);
    let n=0;
    for(const it of Object.values(items)){
      const pending=ST.bridge.find(b=>b.id===it.id);
      const previous=pending||ST.fxLinks?.[it.id]?.source;
      if(pending||ST.bridgeDone[it.id]){
        // Only an explicitly newer bank correction can reopen an item.
        if(!it.rev||it.rev<=(previous?.rev||0))continue;
        delete ST.bridgeDone[it.id];
        if(ST.fxCleanup)delete ST.fxCleanup[it.id];
        ST.bridge=ST.bridge.filter(b=>b.id!==it.id);
      }
      ST.bridge.push({...it,review:!!it.rev});n++;
    }
    if(n){
      UNDO=null;
      try{await sv(true);}catch(e){if(ST===owner)ST=JSON.parse(before);throw e;}
      if(!__appLocked)render();
    }
    return n;
  } catch (e) { if(manual)throw e;return 0; }
}
function sfInboxRemove(id,expected) {
  if (!bridgeOn() || __appLocked) return Promise.resolve(false);
  const ctx=ghContext();
  return ghRun(async () => {
    assertCurrent(ctx);
    ctx.valid=()=>!!ST.bridgeDone[id];
    for (let i = 0; i < 3; i++) {
      const { sha, data } = await ghFileRead(ctx,'sarafi-inbox.json');
      if (!data || !data.items || !data.items[id]) return true;
      const item=data.items[id];
      if(!expected||expected.id!==id||(expected.rev||0)!==(item.rev||0)||['a','kind','bank','acc','createdAt'].some(k=>item[k]!==expected[k])||
        ['y','m','d'].some(k=>item.date[k]!==expected.date?.[k]))return false;
      delete data.items[id];
      const p = await ghFileWrite(ctx,'sarafi-inbox.json', data, 'صندوق صرافی — ثبت شد', sha);
      if (p.ok) return true;
      if (p.status !== 409 && p.status !== 422) return false;
    }
    return false;
  });
}
let pubTimer = null;
function canSendFx(){
  return bridgeReady()||!!(ST.started&&(ST.bridge.length||Object.keys(ST.bridgeDone).length));
}
function publishStatus() {
  if (!bridgeOn() || __appLocked || !canSendFx()) return Promise.resolve(false);
  const ctx=ghContext();
  return ghRun(async () => {
    assertCurrent(ctx);
    if (!bridgeOn() || __appLocked || !canSendFx()) return false;
    await requireCurrentBook();
    const by = {}; let value = 0, cost = 0; const sc = {};
    FX_CODES.forEach(c => {
      const v = vault(c); sc[c] = v.spendCost;
      if (!v.amt && !v.cost) return;
      by[c] = { amt: v.amt, mkt: v.mkt, value: v.value, cost: v.cost };
      value += v.value; cost += v.cost;
    });
    const E = vault('EUR');
    const st = {
      v: 2, target: bridgeTarget(), eur: E.amt, mkt: E.mkt, value, cost, byCur: by,
      spends: ST.spends.map(s => ({ id: s.id, date: s.date, cur: s.cur, amt: s.amt, toman: sc[s.cur][s.id] || 0, cat: s.cat })),
      // Amount and acknowledgements must describe the same in-memory snapshot.
      receipts: settlementReceipt(),
      phase: !bridgeReady()?'receipts':bridgeFunded()?'active':bridgeAdvance()?'advance':'cleared',
      ready: bridgeReady(), at: Date.now()
    };
    const owner=ST, queue=saveQueue;
    ctx.valid=()=>ST===owner&&queue===saveQueue;
    const { sha, data: prev } = await ghFileRead(ctx,'sarafi-status.json');
    if (ST!==owner || queue!==saveQueue || !bridgeOn() || __appLocked) return false;
    assertCurrent(ctx);
    // A later wall clock is not evidence of a later ledger. Only the exact
    // encrypted version this device acknowledged may be replaced (Git CAS).
    const conflict=()=>fxNotice('گزارش متفاوت است. دفتر صرافی دو دستگاه را بررسی کنید.');
    const base=fxBase, link=ctx.link;
    if(!link)return false;
    if(!sha && (base?.ref===link.ref && base.dest===link.dest || base?.at&&!base.ref))
      return fxNotice('گزارش قبلی پیدا نشد. اتصال را بررسی کنید.');
    if(sha){
      if(st.phase==='receipts'&&prev?.phase!=='receipts')return conflict();
      if(!prev?.at||base?.ref===link.ref&&base.dest===link.dest&&base.revision>prev.revision)return conflict();
      const ours=base?.ref===link.ref && base.dest===link.dest && base.sha===sha &&
        base.revision===prev.revision && base.at===prev.at;
      const same=Object.keys(st).every(k=>k==='at'||JSON.stringify(st[k])===JSON.stringify(prev[k]));
      // A matching report can bootstrap a migrated device or recover a lost PUT reply.
      if(same && (!ours || Date.now()-prev.at<12*3600000)){
        rememberFx(ctx,sha,prev);
        return true;
      }
      if(!ours)return conflict();
      const known=new Set([...st.receipts.settled,...st.receipts.ignored,...st.receipts.waiting]);
      if(prev.receipts && [...prev.receipts.settled,...prev.receipts.ignored].some(id=>!known.has(id)))
        return fxNotice('وضعیت پرداخت‌های قبلی را بررسی کنید.');
      st.at=Math.max(st.at,prev.at+1);
    }
    st.revision = Math.max(st.at,(Number.isSafeInteger(prev?.revision)?prev.revision:0)+1);
    if(!validStatus(st)){
      localStorage.setItem('sarafi_bridge_invalid','1');
      return fxNotice('تاریخ و بهای خرج‌های ارزی را بررسی کنید.');
    }
    await requireCurrentBook();
    const p = await ghFileWrite(ctx,'sarafi-status.json', st, 'وضعیت صرافی', sha);
    if (p.ok) {
      rememberFx(ctx,p.json().content.sha,st);
      if (typeof TAB !== 'undefined' && TAB === 'vault') render();
      return true;
    }
    return fxNotice('گزارش تأیید نشد. اتصال و نسخهٔ دفتر را بررسی کنید.');
  });
}
let fxRunning=false,fxAgain=false;
function scheduleFxSync(){
  if(__appLocked||!bridgeOn())return;
  clearTimeout(pubTimer);
  pubTimer=setTimeout(syncFx,1200);
}
function schedulePublish(){ scheduleFxSync(); }
async function syncFx(manual=false){
  if(writeBlocked||restoring||__appLocked||!bridgeOn()||!manual&&document.hidden||navigator.onLine===false){
    if(manual&&typeof paintFxState==='function')paintFxState();return;
  }
  if(fxRunning){fxAgain=true;return;}
  fxRunning=true;if(typeof paintFxState==='function')paintFxState();
  const ctx=ghContext();
  try{
    await saveQueue;
    assertCurrent(ctx);
    await fetchSfInbox(true);
    assertCurrent(ctx);
    if(canSendFx()){
      if(await publishStatus()){
        assertCurrent(ctx);
        await retireFxReceipts(ctx);
      }
    }else fxNotice('');
  }catch{
    if(!__appLocked&&ctx.generation===ghGeneration)
      fxNotice('ارتباط با سرمایه برقرار نشد. دوباره تلاش می‌کنیم.');
  }finally{
    fxRunning=false;if(typeof paintFxState==='function')paintFxState();
    if(fxAgain){fxAgain=false;scheduleFxSync();}
  }
}
// Save the original identity with the accounting edit. Reconnects retry
// cleanup only after the publication is confirmed, including after restart.
function queueFxReceipt(item,result,deal,payment){
  const source={id:item.id,kind:item.kind,a:item.a,date:{...item.date},createdAt:item.createdAt,bank:'',acc:'',rev:item.rev||0};
  const link={source};
  if(result!=='ignored'){
    if(!payment||!deal||!bridgeDirection(item,deal))throw Error('پرداخت را دوباره بررسی کنید.');
    Object.assign(link,{deal:deal.id,payment:payment.id,amount:payment.amount,date:{...payment.date}});
  }
  (ST.fxLinks??={})[item.id]=link;
  ST.bridgeDone[item.id]=result;
  if(!bridgeOn()||item.acc||item.bank)return;
  const dest=ghDest(ghCfg()),ref=FxChannel.active(dest);
  (ST.fxCleanup??={})[item.id]={dest,ref,item};
}
async function retireFxReceipts(ctx){
  const dest=ghDest(ctx.cfg),ref=FxChannel.active(dest);
  const pending=Object.entries(ST.fxCleanup||{});
  let changed=false;
  for(const [id,row] of pending){
    assertCurrent(ctx);
    if(!row||row.dest!==dest||row.ref!==ref||row.item?.id!==id||!ST.bridgeDone[id])continue;
    if(ref!==FxChannel.active(dest))return;
    if(!await sfInboxRemove(id,row.item))continue;
    assertCurrent(ctx);
    if(ST.fxCleanup?.[id]===row){delete ST.fxCleanup[id];changed=true;}
  }
  if(changed)await sv(true);
}
function automaticBackupPaused(){return localStorage.getItem(GH_KEY+'-pause-auto')==='1';}
function toggleAutoBackup(){
 if(ghBusy)return ntf('پس از پایان پشتیبان‌گیری دوباره بزنید.');
 try{
   if(automaticBackupPaused())localStorage.removeItem(GH_KEY+'-pause-auto');
   else localStorage.setItem(GH_KEY+'-pause-auto','1');
 }catch{return ntf('ذخیرهٔ وضعیت ممکن نشد.');}
 clearTimeout(ghTimer);
 if(!automaticBackupPaused())ghSchedule();
 openBackups();
}
function autoBackupControl(){
 return ghOn()&&ghCfg().pass?`<div class="link-row"><strong>پشتیبان خودکار GitHub</strong><button role="switch" type="button" aria-checked="${!automaticBackupPaused()}" aria-label="پشتیبان خودکار GitHub" onclick="toggleAutoBackup()"></button></div>`:'';
}
function ghSchedule() {
  if (!backupOn()||automaticBackupPaused()) return;
  clearTimeout(ghTimer);ghTimer=setTimeout(()=>ghBackup(true),15000);
}
function ghStatusText() {
  const c=ghCfg();
  if (!ghOn()) return c.owner?'برای ادامه، اتصال خصوصی را در تنظیمات تأیید کنید.':'غیرفعال';
  if (!backupOn()) return 'ارسال پشتیبان متوقف است. رمز پشتیبان را تنظیم کنید.';
  if (localStorage.getItem(GH_CONFLICT)==='1') return 'نسخهٔ مقصد تغییر کرده است. قبل از ارسال، تاریخچه را بررسی کنید.';
  if(automaticBackupPaused())return 'پشتیبان خودکار متوقف است. می‌توانید دستی پشتیبان بگیرید.';
  const last=+localStorage.getItem(GH_LAST)||0;
  return (localStorage.getItem('sarafi_backup_failed')?'آخرین تلاش تأیید نشد. اتصال و مجوز مخزن را بررسی کنید. ':'')+'پشتیبان رمزدار'+(pinEnabled()?'':' تا بستن اپ')+' · '+(last?'آخرین ارسال تأییدشده '+new Date(last).toLocaleString('fa-IR'):'هنوز ارسالی تأیید نشده است.');
}
function fxControls(){
 if(!ghOn()||!ghCfg().share)return '';
 const ready=!!FxChannel.active(ghDest(ghCfg()));
 return `<section class="list" id="fx-panel">
 <h3>ارتباط رمزدار با سرمایه</h3>
 <p class="dim">${ready?'کلید این دستگاه ثبت شده است.':'یک کد بسازید و در سرمایه، بیشتر ← صرافی وارد کنید. کد مانند رمز است. آن را خصوصی نگه دارید.'}</p>
 <p id="fx-alert" role="status" ${fxIssue?'':'hidden'}>${esc(fxIssue)}</p>
 ${ready?'<details><summary>تنظیمات پیشرفته و بررسی اتصال</summary>':''}
 <button class="btn" onclick="fxStart(this)">${ready?'ساخت کد جایگزین':'ساخت کد اتصال'}</button>
 <div id="fx-out" hidden><input readonly type="password" dir="ltr" id="fx-code" autocomplete="off" aria-label="کد محرمانهٔ صرافی">
 <button class="btn" onclick="fxCopy()">کپی کد اتصال</button></div>
 <details><summary>استفاده از کد قبلی روی این دستگاه</summary>
 <input id="fx-in" type="password" dir="ltr" autocomplete="off" autocapitalize="off" placeholder="FX1-…">
 <button class="btn" onclick="fxStart(this,true)">بررسی و اتصال</button></details>
 ${ready?'<button class="btn" onclick="fxRefresh(this)">بررسی دوباره</button><details><summary>انتقال از نسخهٔ قبلی</summary><p class="dim">فقط ردیف‌های باقی‌ماندهٔ صندوق قدیمی خوانده می‌شوند. فایل قدیمی و تاریخچهٔ آن روی مخزن می‌ماند.</p><button class="btn" onclick="fxRefresh(this,true)">خواندن صندوق قدیمی</button></details><button class="btn" onclick="fxForget()">حذف کلید این دستگاه</button></details>':''}
 <p class="dim" role="status" id="fx-note"></p></section>`;
}
async function fxCopy(){
 const input=$('fx-code'),note=$('fx-note');
 try{await navigator.clipboard.writeText(input.value);note.textContent='کپی شد. در سرمایه وارد کنید و سپس متن دیگری کپی کنید.';}
 catch{input.type='text';input.focus();input.select();note.textContent='کد را دستی کپی کنید. آن را برای کسی نفرستید.';}
}
function fxForget(){
 if(!confirm('تبادل در این دستگاه متوقف می‌شود. کلید و فایل‌های دستگاه‌های دیگر باقی می‌مانند. ادامه؟'))return;
 FxChannel.forget(ghDest(ghCfg()));localStorage.removeItem('sarafi-fx-paused');forgetFxBase();openConnections();
}
async function fxStart(btn,recover=false){
 const panel=$('fx-panel'),note=$('fx-note');
 if(!ghOn()||!ghCfg().share||panel.dataset.pending)return;
 if(FxChannel.registered()&&!confirm('ابتدا صف قبلی را در هر دو اپ بررسی کنید. کد جدید، صندوق جدا می‌سازد و باید دوباره در سرمایه وارد شود. ادامه؟'))return;
 const ctx=ghContext(),dest=ghDest(ctx.cfg);
 ctx.valid=()=>panel.isConnected&&$('ov').classList.contains('on')&&!$('gh-save')?.disabled;
 panel.dataset.pending='1';btn.disabled=true;note.textContent='در حال بررسی مخزن خصوصی…';
 try{
   const code=recover?val('fx-in').trim():FxChannel.generate();
   const l=await FxChannel.derive(code,dest);
   const p=FxChannel.path(l,'proof');
   if(!recover){
     const content=await FxChannel.seal(l,'proof',{purpose:'pair'});
     const r=await ghFetch(ctx,p,{method:'PUT',body:JSON.stringify({message:'FX pairing',content})});
     if(!r.ok)throw Error(ghErr(r));
   }
   const read=await ghFetch(ctx,p);
   if(!read.ok||(await FxChannel.open(l,'proof',read.json())).purpose!=='pair')throw Error();
   assertCurrent(ctx);
   await FxChannel.bind(l,()=>{assertCurrent(ctx);return true;});
   localStorage.removeItem('sarafi-fx-paused');forgetFxBase();scheduleFxSync();
   openConnections();$('fx-manual').open=true;
   if(!recover){const advanced=$('fx-out').closest('details');if(advanced)advanced.open=true;$('fx-out').hidden=false;$('fx-code').value=code;}
   $('fx-note').textContent=recover?'کلید بررسی و ذخیره شد.':'کد فقط در این صفحه در دسترس است. قبل از بستن، آن را کپی کنید.';
 }catch{note.textContent='اتصال تأیید نشد. مخزن خصوصی، مجوز، کد و اینترنت را بررسی کنید.';}
 finally{delete panel.dataset.pending;btn.disabled=false;}
}
async function fxRefresh(btn,legacy=false){
 const n=$('fx-note');btn.disabled=true;n.textContent='در حال بررسی…';
 try{
   const count=await fetchSfInbox(true,legacy);
   const sent=!legacy&&await publishStatus();
   if(sent)scheduleFxSync();
   n.textContent='ردیف جدید '+toFa(count)+(legacy?' · صندوق قدیمی تغییر نکرد.':sent?' · ارسال وضعیت تأیید شد.':' · ارسال وضعیت تأیید نشد. موجودی، هزینه‌ها و اتصال را بررسی کنید.');
 }catch{n.textContent='تبادل تأیید نشد. اینترنت، کد و مخزن خصوصی را بررسی کنید.';}
 finally{btn.disabled=false;}
}

function openGhSheet(message='',accessOnly=false) {
  if (__appLocked) return;
  const c=ghCfg();
  openSheet(`${sheetHead(accessOnly?'دسترسی خصوصی':'پشتیبان GitHub')}
  <p class="dim" id="gh-status">${accessOnly?'برای اتصال دستی، همان مخزن خصوصی سرمایه را انتخاب کنید.':esc(ghStatusText())}</p>
  <div id="gh-fields" data-access="${accessOnly}">
  ${field('مالک مخزن', `<input id="gh-owner" dir="ltr" autocapitalize="none" value="${esc(c.owner||'')}">`)}
  ${field('نام مخزن خصوصی', `<input id="gh-repo" dir="ltr" autocapitalize="none" value="${esc(c.repo||'')}">`)}
  ${field('توکن دسترسی', `<input id="gh-token" type="password" dir="ltr" autocomplete="off" placeholder="${c.token?'برای حفظ توکن خالی بگذارید':''}">`, 'فقط برای همین مخزن با دسترسی خواندن و نوشتن Contents')}
  <button class="btn" id="gh-test" onclick="saveGh(false)">آزمایش اتصال بدون ارسال دادهٔ مالی</button>
  <p class="dim" role="status" id="gh-feedback">${esc(message)}</p>
  <div style="${accessOnly?'display:none':''}">${field('رمز جداگانهٔ پشتیبان', `<input id="gh-pass" type="password" autocomplete="new-password" placeholder="${c.pass?'برای حفظ رمز خالی بگذارید':''}">`, 'بدون رمز ارسال پشتیبان متوقف است. رمز را در جای امن نگه دارید.')}
  ${field('تکرار رمز جدید', '<input id="gh-repeat" type="password" autocomplete="new-password">')}
  <p class="dim">${pinEnabled()?'توکن و رمز با کلید قفل برنامه ذخیره می‌شوند.':'بدون قفل برنامه، توکن و رمز فقط تا بستن اپ در حافظه می‌مانند.'}</p>
  </div>
  ${accessOnly&&!pinEnabled()?'<p class="dim">بدون قفل، دسترسی فقط تا بستن برنامه فعال است.</p>':''}
  <button class="btn pri" id="gh-save" onclick="saveGh(true)">ذخیرهٔ تنظیمات و فعال‌سازی</button></div>
  ${!accessOnly&&ghOn()?`<div class="acts"><button class="btn" id="gh-now" onclick="ghBackup(false)" ${backupOn()?'':'disabled'}>پشتیبان رمزدار الآن</button><button class="btn" id="gh-history" onclick="ghHist()">نسخه‌ها و بازیابی</button></div><div id="gh-hist"></div>`:''}
  ${c.owner?'<button class="btn danger" onclick="ghOff()">قطع اتصال در این دستگاه</button>':''}
  <button class="btn" onclick="openSettings()">بازگشت به تنظیمات</button>`);
  $('gh-fields').oninput=()=>{
    $('gh-feedback').textContent='تغییرات هنوز ذخیره نشده است.';
    if($('fx-panel'))$('fx-panel').remove();
    for(const id of ['gh-now','gh-history']) if($(id)) $(id).disabled=true;
    if($('gh-hist'))$('gh-hist').textContent='';
  };
}
async function saveGh(activate=false) {
  const panel=$('gh-fields'),feedback=$('gh-feedback');
  if(!panel||__appLocked||$('gh-test').disabled)return false;
  const old=ghCfg(),cfg={owner:val('gh-owner').trim(),repo:val('gh-repo').trim(),token:val('gh-token').trim()};
  const same=ghDest(cfg)===ghDest(old);
  if(!cfg.token&&same)cfg.token=old.token;
  const ctx={cfg,stamp:ghStamp(),generation:ghGeneration,valid:()=>panel.isConnected&&$('ov').classList.contains('on')};
  const fields=[...panel.querySelectorAll('input,button')];fields.forEach(el=>el.disabled=true);
  try{
    if(activate){
      if(ghRawCfg().enc&&!old.token)throw Error('رمز قبلی باز نشد. پیش از جایگزینی، رمز بازیابی را نگه دارید و اتصال قدیمی را قطع کنید.');
      const pass=val('gh-pass');
      if(pass!==val('gh-repeat')||pass&&!pass.trim())throw Error('رمز و تکرار آن را بررسی کنید.');
      cfg.pass=pass||(same&&old.pass)||'';
      const accessOnly=panel.dataset?.access==='true';
      if(accessOnly&&!same&&old.token)throw Error('تغییر مخزن را از تنظیمات پیشرفتهٔ پشتیبان انجام دهید.');
      cfg.share=accessOnly||same&&old.share===true;cfg.approved=true;
      if(!accessOnly&&!cfg.pass&&!confirm('بدون رمز، ارسال پشتیبان فعال نمی‌شود. تنظیمات برای بازیابی یا تبادل ذخیره شود؟'))return false;
      if(old.pass&&(old.pass!==cfg.pass||!pinEnabled()&&ghRawCfg().token)&&!confirm('رمز قبلی برای بازیابی لازم است. پیش از ادامه مطمئن شوید آن را در جای امن دارید.'))return false;
    }
    feedback.textContent='در حال بررسی مخزن خصوصی…';
    await verifyPrivate(ctx);assertCurrent(ctx);
    if(!activate){feedback.textContent='خصوصی بودن مخزن تأیید شد. مجوز نوشتن بررسی نشد و تنظیمات تغییری نکرد.';return true;}
    await persistGhCfg(cfg,ctx.valid);
    if(!same||!old.approved)clearTracking();
    scheduleFxSync();
    if(panel.dataset?.access==='true'){openConnections();$('fx-manual').open=true;return true;}
    openGhSheet(cfg.pass?'تنظیمات ذخیره شد. برای بررسی اولین ارسال، پشتیبان رمزدار را بزنید.':'تنظیمات ذخیره شد. ارسال پشتیبان تا تعیین رمز غیرفعال است.');
    return true;
  }catch(e){
    feedback.textContent=/[آ-ی]/.test(e.message)?e.message:'اتصال یا ذخیره تأیید نشد. اینترنت و فضای دستگاه را بررسی کنید.';
    return false;
  }finally{fields.forEach(el=>el.disabled=false);}
}
function ghOff() {
  if(!confirm('دسترسی GitHub و اتصال سرمایه از این دستگاه حذف می‌شوند. رمز بازیابی را نگه دارید. فایل‌های GitHub باقی می‌مانند. ادامه؟'))return;
  FxChannel.forget(ghDest(ghCfg()));localStorage.removeItem('sarafi-fx-paused');stopGh();localStorage.removeItem(GH_KEY);clearTracking();openSettings();
}

async function ghHist() {
  const b = $('gh-hist'); b.innerHTML = '<p class="dim">در حال دریافت…</p>';
  try {
    const ctx=ghContext();
    const r = await ghFetch(ctx,'/commits?path=' + GH_FILE + '&per_page=15');
    if (!r.ok) throw new Error(ghErr(r));
    const H=r.json();assertCurrent(ctx);
    if(!Array.isArray(H)||H.some(h=>!/^[a-f0-9]{40}$/.test(h.sha)))throw Error('تاریخچهٔ معتبر دریافت نشد');
    b.innerHTML = H.length ? `<div class="list">${H.map(h => `<button class="row tap" onclick="ghRestore('${h.sha}')"><div class="rb"><b>${esc(new Date(h.commit.committer.date).toLocaleString('fa-IR'))}</b><small>${esc(h.commit.message)}</small></div></button>`).join('')}</div>` : '<p class="dim">هنوز نسخه‌ای وجود ندارد</p>';
  } catch (e) { b.innerHTML = `<p class="owe">${esc(e.message || 'اتصال برقرار نشد')}</p>`; }
}
async function ghRestore(sha) {
  try {
    if(!/^[a-f0-9]{40}$/.test(sha))return;
    const ctx=ghContext(),owner=ST,queue=saveQueue;
    ctx.valid=()=>owner===ST&&queue===saveQueue;
    const r = await ghFetch(ctx,'/contents/' + GH_FILE + '?ref=' + sha, { accept: 'application/vnd.github.raw+json' });
    if (!r.ok) throw new Error(ghErr(r));
    let d=JSON.parse(r.text());assertCurrent(ctx);
    if(d.sarafiEnc===1||d.sarafiEnc===2){
      let plain=null;
      if(ctx.cfg.pass)try{plain=await ghDec(d,ctx.cfg.pass);}catch{}
      assertCurrent(ctx);
      if(!plain){
        const pass=prompt('رمز همین نسخهٔ پشتیبان را وارد کنید');
        if(!pass)return;
        try{plain=await ghDec(d,pass);}catch{return ntf('رمز نادرست یا فایل آسیب‌دیده است');}
      }
      d=plain;
    }
    assertCurrent(ctx);
    const next=restoreCandidate(d);
    if(!confirm('داده‌های فعلی این دستگاه با این نسخه جایگزین شود؟'))return;
    await replaceLedger(next,'state_before_gh_restore',()=>{assertCurrent(ctx);return true;});
    ntf('بازیابی از GitHub انجام شد');
  }catch{ntf('بازیابی تأیید نشد. فایل، اتصال و فضای ذخیره‌سازی را بررسی کنید.');}
}

// ============================================================
// DAILY MARKET RATES FEED (GitHub `rates` branch -> rates.json)
// ============================================================
const MARKET_KEY = 'sarafi_market_cache';
let marketBusy = false;

function marketCache() {
  try {
    const d = JSON.parse(localStorage.getItem(MARKET_KEY) || 'null');
    return d && d.rates ? d : null;
  } catch (e) { return null; }
}

function marketFeedUrls() {
  const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
  let owner = 'ahmadr59-ops', repo = 'Sarafi-APP';
  if (location.hostname.endsWith('.github.io')) {
    owner = location.hostname.replace(/\.github\.io$/i, '');
    const seg = location.pathname.split('/').filter(Boolean)[0];
    if (seg) repo = seg;
  }
  const remote = [
    { url: `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/rates/rates.json` },
    { url: `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/rates.json?ref=rates`, headers: { 'Accept': 'application/vnd.github.raw+json' } }
  ];
  return isLocal ? [{ url: './rates.json' }, ...remote] : [...remote, { url: './rates.json' }];
}

const IRAN_MARKET_URL = 'https://raw.githubusercontent.com/iran-market/iran-market.github.io/main/data/latest.json';
let marketNotice = '';
async function getMarketDocument(src, parse) {
  const ctrl = new AbortController();
  const tm = setTimeout(()=>ctrl.abort(), 7000);
  try {
    const response = await fetch(src.url, {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
      redirect:'error', headers:src.headers || {}, signal:ctrl.signal});
    if (!response.ok || Number(response.headers.get('content-length')) > 3000000) return null;
    const body = await response.text();
    return body.length <= 3000000 ? parse(JSON.parse(body)) : null;
  } catch { return null; }
  finally { clearTimeout(tm); }
}
function wantedRates(){
  const keys=[...curs(),...ST.settings.watch.filter(k=>Object.hasOwn(MARKET_SPECS,k))];
  if(keys.includes('BTC'))keys.push('USD');
  return [...new Set(keys)];
}
function marketComplete(feed) {
  return wantedRates().every(k=>feed?.rates?.[k] &&
    freshMarketItem(feed,feed.rates[k]) && validMarketValue(k,feed.rates[k]));
}
async function collectMarket(manual,cached) {
  const [first,...others] = marketFeedUrls();
  const secondary = () => getMarketDocument({url:IRAN_MARKET_URL},readIranMarket);
  const started = manual ? secondary() : null;
  const primary = await getMarketDocument(first,readMarketBoard);
  const complete = primary && wantedRates().every(k=>primary.rates[k]);
  const checkBackup = manual || !complete || Date.now()-primary.observed > 1800000;
  const [backup,...mirrors] = await Promise.all([
    started || (checkBackup ? secondary() : null),
    ...(complete ? [] : others.map(src=>getMarketDocument(src,readMarketBoard)))
  ]);
  const boards = [primary,...mirrors].filter(Boolean);
  const sources = [...boards,backup].filter(Boolean);
  const observed = Math.max(0,...sources.map(s=>s.observed));
  const rates = selectMarketRates(boards,backup,marketCache() || cached);
  const updatedMs = Math.max(0,...Object.values(rates).map(q=>q.fetchedMs));
  const gotQuotes = sources.some(s=>Object.keys(s.rates).length);
  if (!observed) marketNotice = navigator.onLine === false ? 'اینترنت قطع است. آخرین اطلاعات ذخیره‌شده حفظ شد.' :
    'دریافت قیمت معتبر از منابع بازار ممکن نشد. اتصال را بررسی کنید.';
  else if (!gotQuotes) marketNotice = !marketToday(observed) ?
    'تاریخ قیمت دریافتی قدیمی است. نرخ معتبر امروز دریافت نشد.' : 'منابع نرخ مستقیم و معتبر برای امروز نداشتند.';
  else if (wantedRates().some(k=>!rates[k])) marketNotice = 'برای بعضی موارد نرخ معتبر امروز در دسترس نیست.';
  else marketNotice = '';
  const stored = {v:3, rates, updatedMs, observed:observed || cached?.observed || cached?.updatedMs || 0,
    _fetchedAt:gotQuotes ? Date.now() : 0};
  try { localStorage.setItem(MARKET_KEY,JSON.stringify(stored)); }
  catch { marketNotice = 'ذخیرهٔ تابلو ممکن نشد. فضای دستگاه را بررسی کنید.'; }
  return stored;
}
async function fetchMarketRates(manual) {
  if (__appLocked || restoring) return null;
  if(!manual&&ST.settings.autoRate===false&&!ST.settings.watch.length)return null;
  if (marketBusy) {
    if (manual) ntf('دریافت قیمت‌ها در جریان است.');
    return null;
  }
  const owner = ST, cached = marketCache();
  const age = Date.now() - (cached?._fetchedAt || 0);
  const reuse = !manual && cached?.v === 3 && marketComplete(cached) && age >= 0 && age < 1800000;
  marketBusy = true;
  try {
    if (manual) ntf('در حال بررسی قیمت‌ها…');
    const stored = reuse ? cached : await collectMarket(manual,cached);
    if (__appLocked || restoring || owner !== ST) return null;
    let message = '';
    if (stored._fetchedAt && (manual || ST.settings.autoRate !== false)) {
      if (editing || writeBlocked) message = 'ثبت نرخ در دفتر فعلاً ممکن نیست.';
      else {
        const before = JSON.stringify(ST.rates);
        const res = applyAutoRates(stored,{codes:curs()});
        if (manual && res.skippedGuard.length) {
          const msg = res.skippedGuard.map(g => `${CUR[g.cur].n}: ${nf(g.rate)} در مقابل ${nf(g.prev)}`).join('\n');
          if (confirm(`نرخ دریافتی بیش از ۱۵٪ با آخرین نرخ ثبت‌شده تفاوت دارد:\n${msg}\n\nبا این حال اعمال شود؟`)) {
            res.applied.push(...applyAutoRates(stored, {force:true,codes:curs()}).applied);
          } else message = 'نرخ دارای اختلاف بیش از ۱۵٪ ثبت نشد.';
        }
        if (res.applied.length) {
          const saved = sv(), pending = saveQueue;
          if (!await saved) {
            if (owner === ST && pending === saveQueue) ST.rates = JSON.parse(before);
            message = 'ذخیرهٔ نرخ در دفتر تأیید نشد.';
          }
        }
        if (!message && manual) {
          const c = CV();
          if (res.skippedManual.includes(c)) message = 'نرخ دستی امروز حفظ شد.';
          else if (res.applied.includes(c)) message = 'نرخ ' + CUR[c].n + ' به‌روز شد.';
          else if (stored.rates[c]) message = 'نرخ جدیدتری برای ' + CUR[c].n + ' موجود نیست.';
          else message = 'نرخ معتبر امروز برای ' + CUR[c].n + ' موجود نیست.';
        }
      }
    }
    if (__appLocked || restoring || owner !== ST) return null;
    if (TAB === 'home' || manual) {
      const typed = val('hr_v');
      render();
      if (typed && $('hr_v')) $('hr_v').value = typed;
    }
    if (manual) ntf(marketNotice || message);
    return stored;
  } finally { marketBusy = false; }
}
