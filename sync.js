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
async function dbSet(k, v) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(v, k);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

async function loadState() {
  let raw = null;
  try { raw = await dbGet('state'); } catch (e) { try { raw = JSON.parse(localStorage.getItem('sarafi_state') || 'null'); } catch (_) {} }
  // Keep untouched copies before one-time major upgrades
  if (raw && !(raw.v >= 2)) { try { await dbSet('state_v1_backup', JSON.parse(JSON.stringify(raw))); } catch (e) {} }
  if (raw && raw.v === 2) { try { await dbSet('state_v2_backup', JSON.parse(JSON.stringify(raw))); } catch (e) {} }
  ST = normalize(raw);
  if (raw && !(raw.v >= 3)) await sv();
}

let UNDO = null, saveQueue = Promise.resolve();
function sv() {
  const snap = JSON.parse(JSON.stringify(ST));
  const run = saveQueue.then(async () => {
    try { await dbSet('state', snap); }
    catch (e) { try { localStorage.setItem('sarafi_state', JSON.stringify(snap)); } catch (_) { ntf('ذخیره انجام نشد'); } }
  });
  saveQueue = run.catch(() => {});
  return run.then(() => {
    if (typeof ghSchedule === 'function') ghSchedule();
    if (typeof schedulePublish === 'function') schedulePublish();
  });
}
async function commit(fn, msg) {
  const before = JSON.stringify(ST);
  try { fn(); } catch (e) { ntf(e.message); return false; }
  UNDO = before;
  await sv();
  closeSheet();
  render();
  ntf(msg, true);
  return true;
}
async function undo() {
  if (!UNDO) return;
  ST = normalize(JSON.parse(UNDO));
  UNDO = null;
  await sv();
  render();
  ntf('بازگردانی شد');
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
  if (await downloadOrShare(JSON.stringify({ type: 'sarafi-backup', version: 3, exportedAt: Date.now(), state: ST }), `sarafi-backup-${t.y}-${t.m + 1}-${t.d}.json`, 'application/json', 'پشتیبان صرافی')) {
    ST.settings.lastBackup = Date.now();
    await sv();
    ntf('فایل پشتیبان آماده شد');
  }
}
async function restoreFile(input) {
  try {
    const f = input.files[0]; if (!f) return;
    const d = JSON.parse(await f.text());
    if (d.type !== 'sarafi-backup' || !d.state) throw new Error('این فایل پشتیبان «صرافی» نیست');
    if (!confirm('همهٔ داده‌های فعلی با فایل پشتیبان جایگزین شود؟')) return;
    await dbSet('state_before_restore', JSON.parse(JSON.stringify(ST)));
    ST = normalize(d.state);
    applyTheme();
    await sv();
    closeSheet();
    render();
    ntf('بازیابی انجام شد');
  } catch (e) {
    ntf(e.message || 'فایل نامعتبر است');
  } finally {
    input.value = '';
  }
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
function ghCfg() {
  if (__appLocked) return {};
  const raw = ghRawCfg();
  if (raw && raw.enc) {
    const sec = __ghSecretCache || {};
    return { owner: raw.owner || '', repo: raw.repo || '', token: sec.token || '', pass: sec.pass || '' };
  }
  return raw;
}
async function persistGhCfg(c) {
  const clean = { owner: c.owner || '', repo: c.repo || '' };
  __ghSecretCache = { token: c.token || '', pass: c.pass || '' };
  if (pinEnabled() && __pinWrapKey && crypto && crypto.subtle) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, __pinWrapKey, new TextEncoder().encode(JSON.stringify(__ghSecretCache)));
    localStorage.setItem(GH_KEY, JSON.stringify({ ...clean, enc: { v: 1, iv: b2s(iv), data: b2s(ct) } }));
  } else {
    localStorage.setItem(GH_KEY, JSON.stringify({ ...clean, token: c.token || '', pass: c.pass || '' }));
  }
}
async function unlockGhSecrets(wrapKey) {
  const raw = ghRawCfg();
  if (raw && raw.enc && wrapKey) {
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s2b(raw.enc.iv) }, wrapKey, s2b(raw.enc.data));
      const sec = JSON.parse(new TextDecoder().decode(pt));
      __ghSecretCache = { token: sec.token || '', pass: sec.pass || '' };
    } catch (e) { __ghSecretCache = null; }
  } else if (raw && (raw.token || raw.pass) && wrapKey && pinEnabled()) {
    await persistGhCfg(raw);
  }
}

function openPinSheet() {
  const on = pinEnabled();
  openSheet(`${sheetHead(on ? 'تغییر / حذف رمز ورود' : 'تنظیم رمز ورود', 'محافظت از اپ و رمزنگاری توکن GitHub روی این دستگاه')}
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
  localStorage.setItem(PIN_KEY, JSON.stringify({ v: 1, salt, wrapSalt, hash }));
  __pinWrapKey = wk;
  if (prevGh && (prevGh.owner || prevGh.token)) await persistGhCfg(prevGh);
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
  localStorage.removeItem(PIN_KEY);
  __pinWrapKey = null;
  if (prevGh && (prevGh.owner || prevGh.token)) await persistGhCfg(prevGh);
  closeSheet();
  render();
  ntf('قفل برنامه حذف شد');
}
function lockNow() {
  if (!pinEnabled()) return;
  closeSheet();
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
      setTimeout(() => { if (!__appLocked && ghOn() && (Date.now() - (+localStorage.getItem(GH_LAST) || 0)) > 6 * 3600e3) ghBackup(true); }, 6000);
      setTimeout(() => { if (!__appLocked && ghOn()) { fetchSfInbox(); publishStatus().catch(() => {}); } }, 3000);
    }
  } catch (e) {
    if (errEl) { errEl.textContent = 'خطا در بررسی رمز'; errEl.style.display = 'block'; }
  }
}
function resetLockOnly() {
  if (!confirm('قفل برنامه و تنظیمات GitHub روی این دستگاه حذف می‌شود؛ داده‌های دفتر ارز در این دستگاه حفظ می‌ماند. ادامه؟')) return;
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

function ghOn() { const c = ghCfg(); return !!(c.owner && c.repo && c.token); }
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
function ghFetch(path, opt) {
  const c = ghCfg(); opt = opt || {};
  const h = { 'Authorization': 'Bearer ' + c.token, 'Accept': opt.accept || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (opt.body) h['Content-Type'] = 'application/json';
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 15000);
  return fetch('https://api.github.com/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo) + path, {
    method: opt.method || 'GET', cache: 'no-store', headers: h, body: opt.body, signal: ctrl.signal
  }).finally(() => clearTimeout(tm));
}
function ghErr(r) {
  return r.status === 401 ? 'توکن نامعتبر یا منقضی است'
    : r.status === 403 ? 'توکن اجازهٔ نوشتن در این ریپو را ندارد'
    : r.status === 404 ? 'ریپو پیدا نشد یا توکن به آن دسترسی ندارد'
    : 'خطای GitHub (' + r.status + ')';
}
function ghBackup(silent) {
  if (!ghOn() || __appLocked) return Promise.resolve(false);
  return ghRun(async () => {
    if (!ghOn() || __appLocked || ghBusy) return false;
    ghBusy = true;
    try {
      await saveQueue;
      const hasData = !!(ST.started || ST.deals.length || ST.openings.length || ST.spends.length || ST.swaps.length);
      if (silent && !hasData) return false;
      const c = ghCfg();
      const payload = JSON.stringify(c.pass ? await ghEnc(ST, c.pass) : ST);
      const knownSha = localStorage.getItem(GH_SHA) || '';
      let forceOverwrite = false;
      for (let i = 0; i < 3; i++) {
        let sha;
        const g = await ghFetch('/contents/' + GH_FILE);
        if (g.ok) sha = (await g.json()).sha;
        else if (g.status !== 404) throw new Error(ghErr(g));
        if (i === 0 && sha && sha !== knownSha) {
          if (silent) {
            localStorage.setItem(GH_CONFLICT, '1');
            const el = $('gh-status'); if (el) el.textContent = ghStatusText();
            return false;
          }
          if (!confirm('نسخهٔ GitHub از دستگاه دیگری تغییر کرده است. با نسخهٔ این دستگاه جایگزین شود؟')) return false;
          forceOverwrite = true;
        }
        if (i > 0 && sha && sha !== knownSha && !forceOverwrite) {
          localStorage.setItem(GH_CONFLICT, '1');
          const el = $('gh-status'); if (el) el.textContent = ghStatusText();
          if (!silent) ntf('تعارض نسخه در GitHub؛ دوباره تلاش کنید');
          return false;
        }
        const t = today();
        const p = await ghFetch('/contents/' + GH_FILE, {
          method: 'PUT',
          body: JSON.stringify({
            message: `صرافی ${t.y}/${t.m + 1}/${t.d} ${new Date().toTimeString().slice(0, 5)} — ${APP_VERSION}`,
            content: b2s(new TextEncoder().encode(payload)),
            sha
          })
        });
        if (p.ok) {
          const res = await p.json().catch(() => null);
          const newSha = res && res.content && res.content.sha;
          if (newSha) localStorage.setItem(GH_SHA, newSha); else localStorage.removeItem(GH_SHA);
          localStorage.removeItem(GH_CONFLICT);
          localStorage.setItem(GH_LAST, String(Date.now()));
          const el = $('gh-status'); if (el) el.textContent = ghStatusText();
          if (!silent) ntf('پشتیبان در GitHub ذخیره شد');
          return true;
        }
        if (p.status !== 409 && p.status !== 422) throw new Error(ghErr(p));
      }
      throw new Error('تداخل هم‌زمان در GitHub؛ دوباره تلاش کنید');
    } catch (e) {
      if (!silent) ntf('پشتیبان GitHub: ' + ((e && e.name === 'AbortError') ? 'زمان اتصال تمام شد' : (e.message || 'اتصال برقرار نشد')));
      return false;
    } finally {
      ghBusy = false;
    }
  });
}

// Bridge with «سرمایه» (same private repo; plaintext JSON required by Sarmaye-APP)
async function ghFileRead(file) {
  const g = await ghFetch('/contents/' + file);
  if (g.status === 404) return { sha: null, data: null };
  if (!g.ok) throw new Error(ghErr(g));
  const j = await g.json();
  let data = null;
  try { data = JSON.parse(new TextDecoder().decode(s2b(j.content.replace(/\n/g, '')))); } catch (e) {}
  return { sha: j.sha, data };
}
async function ghFileWrite(file, obj, msg, sha) {
  return ghFetch('/contents/' + file, {
    method: 'PUT',
    body: JSON.stringify({ message: msg, content: b2s(new TextEncoder().encode(JSON.stringify(obj))), sha: sha || undefined })
  });
}
async function fetchSfInbox() {
  if (!ghOn() || __appLocked) return 0;
  try {
    const { data } = await ghFileRead('sarafi-inbox.json');
    const items = (data && data.items) || {};
    let n = 0;
    Object.values(items).forEach(it => {
      if (!ST.bridgeDone[it.id] && !ST.bridge.some(b => b.id === it.id)) { ST.bridge.push(it); n++; }
    });
    if (n) { await sv(); render(); }
    return n;
  } catch (e) { return 0; }
}
function sfInboxRemove(id) {
  if (!ghOn() || __appLocked) return Promise.resolve(false);
  return ghRun(async () => {
    for (let i = 0; i < 3; i++) {
      const { sha, data } = await ghFileRead('sarafi-inbox.json');
      if (!data || !data.items || !data.items[id]) return true;
      delete data.items[id];
      const p = await ghFileWrite('sarafi-inbox.json', data, 'صندوق صرافی — ثبت شد', sha);
      if (p.ok) return true;
      if (p.status !== 409 && p.status !== 422) return false;
    }
    return false;
  });
}
let pubTimer = null;
function publishStatus() {
  if (!ghOn() || __appLocked || !bridgeReady()) return Promise.resolve(false);
  return ghRun(async () => {
    if (!ghOn() || __appLocked || !bridgeReady()) return false;
    const by = {}; let value = 0, cost = 0; const sc = {};
    ['EUR', 'USD'].forEach(c => {
      const v = vault(c); sc[c] = v.spendCost;
      if (!v.amt && !v.cost) return;
      by[c] = { amt: v.amt, mkt: v.mkt, value: v.value, cost: v.cost };
      value += v.value; cost += v.cost;
    });
    const E = vault('EUR');
    const st = {
      v: 2, target: bridgeTarget(), eur: E.amt, mkt: E.mkt, value, cost, byCur: by,
      spends: ST.spends.map(s => ({ id: s.id, date: s.date, cur: s.cur, amt: s.amt, toman: sc[s.cur][s.id] || 0, cat: s.cat, note: s.note })),
      // Amount and acknowledgements must describe the same in-memory snapshot.
      receipts: settlementReceipt(),
      phase: bridgeFunded() ? 'active' : bridgeAdvance() ? 'advance' : 'cleared',
      ready: true, at: Date.now()
    };
    const owner=ST, queue=saveQueue;
    const { sha, data: prev } = await ghFileRead('sarafi-status.json');
    if (ST!==owner || queue!==saveQueue || !ghOn() || __appLocked) return false;
    // Never retry a stale snapshot over another writer's newer confirmation.
    if (sha && (!prev || !Number.isSafeInteger(prev.at))) return false;
    if (prev?.at) {
      let last;
      try { last = JSON.parse(localStorage.getItem('sarafi_pub') || 'null'); } catch {}
      const ours = last?.at === prev.at;
      if (!ours && (prev.at >= st.at || prev.phase === 'cleared' ||
          (st.phase !== 'active' && prev.target !== 0))) return false;
      const known = new Set([...st.receipts.settled, ...st.receipts.ignored]);
      if (ours) st.receipts.waiting.forEach(id => known.add(id)); // explicit undo
      if (prev.receipts && [...prev.receipts.settled, ...prev.receipts.ignored].some(id => !known.has(id))) return false;
      st.at = Math.max(st.at, prev.at + 1);
    }
    st.revision = (Number.isSafeInteger(prev?.revision) ? prev.revision : 0) + 1;
    const p = await ghFileWrite('sarafi-status.json', st, 'وضعیت صرافی', sha);
    if (p.ok) {
      try { localStorage.setItem('sarafi_pub', JSON.stringify({ at: st.at, target: st.target })); } catch (e) {}
      if (typeof TAB !== 'undefined' && TAB === 'vault') render();
      return true;
    }
    return false;
  });
}
function schedulePublish() { if (!ghOn() || __appLocked) return; clearTimeout(pubTimer); pubTimer = setTimeout(() => publishStatus().catch(() => {}), 20000); }
function copyTok(id) {
  const v = val(id); if (!v) return ntf('توکنی وارد نشده');
  (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject())
    .then(() => ntf('توکن کپی شد؛ در اپ دیگر بچسبانید'))
    .catch(() => { const el = $(id); el.type = 'text'; el.select(); ntf('توکن را انتخاب و کپی کنید'); });
}
function ghSchedule() { if (!ghOn() || __appLocked) return; clearTimeout(ghTimer); ghTimer = setTimeout(() => ghBackup(true), 15000); }
function ghStatusText() {
  if (!ghOn()) return 'غیرفعال — بدون VPN کار می‌کند';
  if (localStorage.getItem(GH_CONFLICT) === '1') return '⚠️ تعارض: نسخهٔ جدیدتری در GitHub هست — قبل از پشتیبان بررسی یا بازیابی کنید';
  const c = ghCfg(); const l = +localStorage.getItem(GH_LAST) || 0;
  return `فعال — ${c.owner}/${c.repo}${c.pass ? '، رمزنگاری‌شده' : ''}؛ ` + (l ? 'آخرین پشتیبان ' + new Date(l).toLocaleString('fa-IR') : 'هنوز پشتیبانی ثبت نشده');
}
function openGhSheet() {
  let c = ghCfg();
  if (!c.token) {
    for (const k of ['srm_gh_cfg', 'amlak_gh_cfg']) {
      try { const s = JSON.parse(localStorage.getItem(k) || '{}'); if (s.token) { c = { owner: s.owner, repo: s.repo, token: s.token }; break; } } catch (e) {}
    }
  }
  openSheet(`${sheetHead('پشتیبان GitHub', 'بدون VPN؛ هر پشتیبان یک نسخه در تاریخچه')}
  <details><summary class="dim" style="cursor:pointer">راهنمای یک‌باره</summary><p class="dim" style="line-height:2">همان ریپوی خصوصی و توکنی که برای «سرمایه» ساخته‌اید کافی است (صرافی در فایل جداگانهٔ <code>sarafi-backup.json</code> ذخیره می‌شود). اگر هنوز نساخته‌اید: ریپوی Private ← Fine-grained token فقط برای همان ریپو با Contents: Read and write.</p></details>
  ${field('نام کاربری GitHub', `<input id="gh-owner" dir="ltr" value="${esc(c.owner || '')}" placeholder="username">`)}
  ${field('نام ریپو', `<input id="gh-repo" dir="ltr" value="${esc(c.repo || '')}" placeholder="sarafi-backup">`)}
  ${field('توکن دسترسی', `<input id="gh-token" type="password" dir="ltr" value="${esc(c.token || '')}">`, 'فقط روی همین دستگاه ذخیره می‌شود')}
  <button class="btn" onclick="copyTok('gh-token')">📋 کپی توکن (برای «سرمایه» و «املاک»)</button>
  ${field('رمز رمزنگاری (اختیاری)', `<input id="gh-pass" type="password" dir="ltr" value="${esc(c.pass || '')}">`, 'اگر فراموش شود، پشتیبان‌ها قابل بازیابی نیستند')}
  <button class="btn pri" onclick="saveGh()">ذخیره و آزمایش اتصال</button>
  <div class="acts"><button class="btn" onclick="ghBackup(false)">پشتیبان الان</button><button class="btn" onclick="ghHist()">نسخه‌ها و بازیابی</button></div>
  <div id="gh-hist"></div>
  ${ghOn() ? `<button class="btn danger" onclick="ghOff()">غیرفعال کردن روی این دستگاه</button>` : ''}
  <button class="btn" onclick="openSettings()">بازگشت به تنظیمات</button>`);
}
async function saveGh() {
  const c = { owner: val('gh-owner').trim(), repo: val('gh-repo').trim(), token: val('gh-token').trim(), pass: val('gh-pass') };
  if (!c.owner || !c.repo || !c.token) return ntf('نام کاربری، ریپو و توکن را وارد کنید');
  await persistGhCfg(c);
  ntf('آزمایش اتصال…');
  if (await ghBackup(false)) openGhSheet();
}
function ghOff() {
  if (!confirm('پشتیبان GitHub روی این دستگاه غیرفعال شود؟')) return;
  localStorage.removeItem(GH_KEY);
  localStorage.removeItem(GH_LAST);
  localStorage.removeItem(GH_SHA);
  localStorage.removeItem(GH_CONFLICT);
  __ghSecretCache = null;
  openSettings();
}
async function ghHist() {
  const b = $('gh-hist'); b.innerHTML = '<p class="dim">در حال دریافت…</p>';
  try {
    const r = await ghFetch('/commits?path=' + GH_FILE + '&per_page=15');
    if (!r.ok) throw new Error(ghErr(r));
    const H = await r.json();
    b.innerHTML = H.length ? `<div class="list">${H.map(h => `<button class="row tap" onclick="ghRestore('${h.sha}')"><div class="rb"><b>${esc(new Date(h.commit.committer.date).toLocaleString('fa-IR'))}</b><small>${esc(h.commit.message)}</small></div></button>`).join('')}</div>` : '<p class="dim">هنوز نسخه‌ای وجود ندارد</p>';
  } catch (e) { b.innerHTML = `<p class="owe">${esc(e.message || 'اتصال برقرار نشد')}</p>`; }
}
async function ghRestore(sha) {
  try {
    const r = await ghFetch('/contents/' + GH_FILE + '?ref=' + sha, { accept: 'application/vnd.github.raw+json' });
    if (!r.ok) throw new Error(ghErr(r));
    let d = JSON.parse(await r.text());
    if (d.sarafiEnc === 1 || d.sarafiEnc === 2) {
      const pass = ghCfg().pass || prompt('رمز رمزنگاری پشتیبان:');
      if (!pass) return;
      try { d = await ghDec(d, pass); } catch (e) { return ntf('رمز اشتباه است'); }
    }
    if (!Array.isArray(d.deals)) return ntf('این نسخه فایل معتبر صرافی نیست');
    if (!confirm('داده‌های فعلی این دستگاه با این نسخه جایگزین شود؟')) return;
    await dbSet('state_before_gh_restore', JSON.parse(JSON.stringify(ST)));
    try {
      const hd = await ghFetch('/contents/' + GH_FILE);
      if (hd.ok) { const hj = await hd.json(); if (hj && hj.sha) localStorage.setItem(GH_SHA, hj.sha); }
      else if (hd.status === 404) localStorage.removeItem(GH_SHA);
    } catch (_) {}
    localStorage.removeItem(GH_CONFLICT);
    ST = normalize(d);
    applyTheme();
    await sv();
    closeSheet();
    render();
    ntf('بازیابی از GitHub انجام شد');
  } catch (e) { ntf('بازیابی GitHub: ' + (e.message || 'اتصال برقرار نشد')); }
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

async function fetchMarketRates(manual) {
  if (marketBusy || __appLocked) return null;
  if (!manual) {
    const cached = marketCache();
    if (cached && cached._fetchedAt && (Date.now() - cached._fetchedAt) < 30 * 60e3) {
      if (ST.settings.autoRate !== false) {
        const res = applyAutoRates(cached, { force: false });
        if (res.applied.length) { await sv(); render(); }
      }
      return cached;
    }
  }
  marketBusy = true;
  try {
    let feed = null;
    for (const src of marketFeedUrls()) {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 8000);
      try {
        const r = await fetch(src.url, { cache: 'no-store', headers: src.headers || {}, signal: ctrl.signal });
        if (!r.ok) continue;
        const d = await r.json();
        if (d && d.rates && typeof d.rates === 'object') { feed = d; break; }
      } catch (e) {
        continue;
      } finally {
        clearTimeout(tm);
      }
    }
    if (!feed) {
      if (manual) ntf('دریافت نرخ بازار انجام نشد؛ اتصال اینترنت را بررسی کنید');
      return null;
    }
    const stored = { ...feed, _fetchedAt: Date.now() };
    try { localStorage.setItem(MARKET_KEY, JSON.stringify(stored)); } catch (e) {}

    if (ST.settings.autoRate !== false || manual) {
      const res = applyAutoRates(stored, { force: false });
      if (manual && res.skippedGuard.length) {
        const msg = res.skippedGuard.map(g => `${CUR[g.cur].n}: ${nf(g.rate)} در مقابل ${nf(g.prev)}`).join('\n');
        if (confirm(`نرخ دریافتی بیش از ۱۵٪ با آخرین نرخ ثبت‌شده تفاوت دارد:\n${msg}\n\nبا این حال اعمال شود؟`)) {
          const forced = applyAutoRates(stored, { force: true });
          forced.applied.forEach(c => { if (!res.applied.includes(c)) res.applied.push(c); });
        }
      }
      if (res.applied.length > 0) {
        await sv();
        render();
        if (manual) ntf('نرخ‌های بازار و ارز به‌روز شد');
      } else {
        render();
        if (manual) {
          if (res.skippedManual.length) ntf('تابلوی بازار به‌روز شد (نرخ دستی امروز حفظ شد)');
          else ntf('تابلو بررسی شد. نرخ ارزی تازه‌ای در دفتر ثبت نشد.');
        }
      }
    } else {
      render();
      if (manual) ntf('تابلوی قیمت بازار به‌روز شد');
    }
    return stored;
  } finally {
    marketBusy = false;
  }
}
