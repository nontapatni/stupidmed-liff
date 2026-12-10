/* AutofillSMARTMED — LIFF app (หน้าเดียว, ?p=หน้า) */
(function () {
  'use strict';
  const C = window.APP_CONFIG, O = window.OPT;
  const $ = s => document.querySelector(s);
  const app = $('#app');
  const S = { me: null, dash: null, idToken: '', uid: '', ready: null };

  // ------------------------------------------------------------ helpers
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // log book / EPA ของเคส: เคสระบุเอง ('1'/'0') ไม่งั้นใช้ค่าบล็อก — บล็อกว่าง = เก็บ log book, ไม่เก็บ EPA (Pai 5 ธ.ค.)
  const lbOf = (c, b) => c && (c.logBook === '1' || c.logBook === '0') ? c.logBook : (b && b.logBook === '0' ? '0' : '1');
  const epaOf = (c, b) => c && (c.epa === '1' || c.epa === '0') ? c.epa : (b && b.epa === '1' ? '1' : '0');
  const lbTags = (c, b) => (lbOf(c, b) === '0' ? '<span class="tag gray">ไม่เก็บ log book</span>' : '') + (epaOf(c, b) === '1' ? '<span class="tag gray">เก็บ EPA</span>' : '');
  const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const be = iso => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${+m[3]} ${TH_M[+m[2] - 1]} ${String(+m[1] + 543).slice(2)}` : '—'; };
  /** ช่วงวันแบบสั้น: เดือนเดียวกัน → "3–28 พ.ย. 69" */
  const shortRange = (a, b) => { const x = String(a || '').split('-'), y = String(b || '').split('-'); if (x.length === 3 && y.length === 3 && x[0] === y[0] && x[1] === y[1]) return `${+x[2]}–${+y[2]} ${TH_M[+x[1] - 1]} ${String(+x[0] + 543).slice(2)}`; return range(a, b); };
  /** วันเวลาแบบสั้น: "2026-12-10 14:05:33" → "10 ธ.ค. 69 14:05" */
  const beT = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); return m ? `${be(s)} ${m[4]}:${m[5]}` : (s ? be(s) : ''); };
  /** ชื่ออาจารย์ของเคส (ของเคส ไม่มีใช้ของบล็อก — ตรงกับที่กรอก SMART) ตัดคำนำหน้า (Pai 10 ธ.ค.) */
  const advOf = (c, b) => { const a = String((c && c.advisor) || (b && b.advisor) || '').trim(); return a.replace(/^\s*(?:(?:ศ|รศ|ผศ|อ|อจ|นพ|พญ|ทพ|ทพญ|ภก|ภญ|ดร|น\.ส)\.\s*|อ\s+|(?:อาจารย์|คุณ|นางสาว|นาง|นาย|dr\.?|prof\.?)\s*)+/i, '').trim() || a; };
  const advTag = (c, b) => { const a = advOf(c, b); return a ? `<span class="tag gray"><i class="fas fa-user-doctor"></i> อ.${esc(a)}</span>` : ''; };
  const range = (a, b) => (a && b && a !== b) ? `${be(a)} – ${be(b)}` : be(a || b);
  const optText = (list, v) => { const o = (list || []).find(x => x.value === v); return o ? o.text : (v || ''); };
  const options = (list, sel, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') +
    list.map(o => `<option value="${esc(o.value)}"${o.value === sel ? ' selected' : ''}>${esc(o.text)}</option>`).join('');
  const params = () => Object.fromEntries(new URLSearchParams(location.search));
  const ADVISORS = new Set(O.advisors);
  const STATUS_BADGE = { pending_slip: 'warn', slip_review: 'warn', paid: '', in_progress: '', done: 'ok', cancelled: 'gray' };
  const ACTIVE = ['pending_slip', 'slip_review', 'paid', 'in_progress'];
  const store = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

  let toastT;
  function toast(msg, err) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, err ? 4500 : 2200);
  }
  function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.t = btn.innerHTML; btn.innerHTML = '<i class="fas fa-circle-notch spin"></i> กำลังบันทึก'; } else if (btn.dataset.t) btn.innerHTML = btn.dataset.t; }

  const READS = ['me', 'boot', 'dashboard', 'getEmrDraft', 'adminOrders', 'adminOrderDetail', 'adminSlip', 'adminCred', 'adminUsers', 'adminUser', 'adminStats', 'orderQuote', 'adminPromos'];
  let mutSeq = 0;
  async function api(action, data) {
    await S.ready;   // หน้าที่แสดงจากแคชก่อน LIFF พร้อม จะรอ token ตรงนี้
    if (READS.indexOf(action) < 0) mutSeq++;
    const res = await fetch(C.API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action, idToken: S.idToken }, data || {})),
    });
    const j = await res.json();
    if (!j.ok) {
      // เปิดหน้าค้างไว้นานเกิน ~1 ชม. token จะหมดอายุกลางทาง → login ใหม่ให้เอง
      if (/IdToken expired|token หมดอายุ/i.test(j.error || '') && relogin()) return new Promise(() => {});
      throw new Error(j.error || 'เกิดข้อผิดพลาด');
    }
    return j.data;
  }
  // ---- ID token ของ LINE อายุ ~1 ชม. ในเบราว์เซอร์คอม LIFF SDK เก็บ token เดิมไว้ใน localStorage
  // และ isLoggedIn() ยังเป็น true แม้ token หมดอายุแล้ว → ต้องเช็ก exp เอง แล้ว logout+login ใหม่
  function tokenFresh() {
    const d = (liff.getDecodedIDToken && liff.getDecodedIDToken()) || {};
    return !d.exp || d.exp * 1000 > Date.now() + 60e3;   // เหลือน้อยกว่า 1 นาที = ถือว่าหมด
  }
  function relogin() {
    // กันวนลูป: ถ้าเพิ่ง login ใหม่ไปไม่ถึง 30 วิ ไม่ทำซ้ำ (ให้ขึ้นข้อความผิดพลาดแทน)
    const last = Number(sessionStorage.getItem('smd:relogin') || 0);
    if (Date.now() - last < 30e3) return false;
    sessionStorage.setItem('smd:relogin', String(Date.now()));
    if (liff.isInClient && liff.isInClient()) { location.reload(); return true; }   // ในแอป LINE เปิดใหม่ก็ได้ token ใหม่
    try { liff.logout(); } catch (e) {}
    liff.login({ redirectUri: location.href });
    return true;
  }
  // ---- แคชข้อมูล: แสดงของเดิมทันที แล้วดึงใหม่เบื้องหลัง (เก็บใน localStorage ของเครื่องผู้ใช้เอง)
  const CK = uid => 'smd:v1:' + uid;
  function saveCache() { if (S.uid && S.me) store.set(CK(S.uid), JSON.stringify({ me: S.me, dash: S.dash })); }
  function readCache(uid) { try { return JSON.parse(store.get(CK(uid), 'null')); } catch (e) { return null; } }
  let dashAt = 0, dashP = null, viewSeq = 0;
  function setDash(d) { S.dash = d; dashAt = Date.now(); saveCache(); }
  function fetchDash() {
    if (!dashP) {
      const m = mutSeq;
      dashP = api('dashboard').then(d => {
        if (m === mutSeq) setDash(d); else dashAt = 0;   // มีการแก้ข้อมูลระหว่างโหลด → ข้อมูลชุดนี้อาจเก่า ไม่ทับ
        return S.dash || d;
      }).finally(() => { dashP = null; });
    }
    return dashP;
  }
  async function loadDash() { return fetchDash(); }
  /** ใช้ข้อมูลที่มีอยู่ทันที ถ้าเก่ากว่า 15 วิ ค่อยดึงใหม่เบื้องหลัง */
  async function dash() {
    if (S.dash) { if (Date.now() - dashAt > 15000) bgRefresh(); return S.dash; }
    return fetchDash();
  }
  function bgRefresh() {
    const before = JSON.stringify(S.dash), seq = viewSeq;
    fetchDash().then(() => { if (JSON.stringify(S.dash) !== before) quietRerender(seq); }).catch(() => {});
  }
  /** วาดหน้าเดิมใหม่เงียบ ๆ เฉพาะหน้าที่เป็นรายการ (ไม่ทับฟอร์มที่กำลังกรอก) */
  function quietRerender(seq) {
    if (seq !== viewSeq) return;
    const p = params(), page = p.p || 'home';
    if (!(page === 'home' || page === 'cases' || (page === 'order' && p.o))) return;
    const y = window.scrollY;
    render(true).then(() => window.scrollTo(0, y));
  }
  function recalcMissing() {
    const bm = {};
    S.dash.blocks.forEach(b => { bm[b.blockId] = b; });
    S.dash.cases.forEach(c => { c.missing = bm[c.blockId] ? missing(c, bm[c.blockId]) : ['ไม่พบบล็อก']; });
  }
  /** แก้ข้อมูลในเครื่องตามผลที่เซิร์ฟเวอร์ตอบ — ไม่ต้องรอโหลดทั้งหมดใหม่ */
  function patchDash(fn) {
    if (!S.dash) return;
    fn(S.dash); recalcMissing(); saveCache(); dashAt = 0;   // ครั้งหน้าที่เปิดหน้ารายการจะดึงของจริงเบื้องหลัง
  }
  const upsert = (arr, key, o) => { const i = arr.findIndex(x => x[key] === o[key]); if (i >= 0) arr[i] = Object.assign({}, arr[i], o); else arr.push(o); };
  const ST_TH = { pending_slip: 'รอชำระเงิน / ส่งสลิป', slip_review: 'รอตรวจสลิป', paid: 'ชำระแล้ว รอคิวกรอก', in_progress: 'กำลังกรอก', done: 'กรอกเสร็จแล้ว', cancelled: 'ยกเลิก', merged: 'รวมเข้างานเดิมแล้ว' };
  // โหลดไฟล์ที่ใช้เฉพาะบางหน้า (ICD แนะนำ, QR) เมื่อจำเป็น
  const libs = {};
  function lib(src) {
    if (!libs[src]) libs[src] = new Promise((ok, bad) => { const sc = document.createElement('script'); sc.src = src + '?v=4'; sc.charset = 'utf-8'; sc.onload = ok; sc.onerror = () => { delete libs[src]; bad(new Error('โหลดไฟล์ไม่สำเร็จ ลองใหม่')); }; document.head.appendChild(sc); });
    return libs[src];
  }
  const showWho = () => { $('#who').textContent = S.me && S.me.user ? S.me.user.fullName.split(' ')[0] : ''; };
  const blockById = id => (S.dash && S.dash.blocks.find(b => b.blockId === id)) || null;
  const activeBlocks = () => (S.dash ? S.dash.blocks.filter(b => b.archived !== '1') : []).slice().reverse();

  // กฎความครบ — ต้องตรงกับ missing_() ใน Code.gs
  const BLOCK_REQ = { course: 'รายวิชา', rotStart: 'วันเริ่ม rotation', rotEnd: 'วันจบ rotation', site: 'สถานที่' };
  const CASE_REQ = { ptType: 'ประเภทผู้ป่วย', hn: 'HN', careStart: 'วันเริ่มดูแล', careEnd: 'วันที่ D/C', diagnosis: 'Diagnosis', icd10: 'ICD-10', diseaseGroup: 'กลุ่มโรค', setting: 'Clinical setting', category: 'Category', complexity: 'Complexity', advisor: 'อาจารย์', detail: 'รายละเอียด' };
  function missing(c, b) {
    const out = [];
    Object.keys(BLOCK_REQ).forEach(k => { if (!b[k]) out.push(BLOCK_REQ[k] + ' (บล็อก)'); });
    const e = Object.assign({}, c, { setting: c.setting || b.setting, category: c.category || b.category, complexity: c.complexity || b.complexity, advisor: c.advisor || b.advisor, detail: c.detail || b.detail || '-' });
    Object.keys(CASE_REQ).forEach(k => { if (!e[k]) out.push(CASE_REQ[k]); });
    if (e.careStart && e.careEnd && e.careStart > e.careEnd) out.push('วันเริ่มดูแลอยู่หลังวันสิ้นสุด');
    if (b.rotStart && b.rotEnd && b.rotStart > b.rotEnd) out.push('วันเริ่ม rotation อยู่หลังวันจบ (บล็อก)');
    return out;
  }
  const SETTING_BY_CODE = [[/^อย/, 'Medicine'], [/^ศธ/, 'Orthopedics'], [/^ศศ/, 'Surgery'], [/^กม/, 'Pediatrics'], [/^สน/, 'OB GYN'], [/^จษ/, 'Eye'], [/^สล/, 'ENT'], [/^วฟ/, 'Rehabilitation'], [/^พศก58/, 'Family Medicine'], [/^จว/, 'Psychiatry'], [/^ฉก|^ฉุก/, 'ER']];
  const guessSetting = code => { const h = SETTING_BY_CODE.find(([re]) => re.test(code || '')); return h ? h[1] : ''; };

  // ------------------------------------------------------------ router
  const TITLES = { home: 'StupidMED', register: 'ลงทะเบียน', block: 'สร้างบล็อก', case: 'เคส', cases: 'เคสของฉัน', order: 'สั่งกรอก', admin: 'Admin' };
  function go(page, p, replace) {
    const q = new URLSearchParams(Object.assign({ p: page }, p || {}));
    history[replace ? 'replaceState' : 'pushState'](null, '', location.pathname + '?' + q.toString());
    window.scrollTo(0, 0);
    render();
  }
  window.addEventListener('popstate', render);
  $('#backBtn').onclick = () => { if (history.length > 1) history.back(); else go('home'); };

  async function render(quiet) {
    const seq = ++viewSeq;
    const p = params();
    const page = p.p || 'home';
    $('#title').textContent = TITLES[page] || TITLES.home;
    $('#backBtn').hidden = page === 'home';
    headNav(page, p);
    document.querySelectorAll('.sticky-bottom').forEach(n => n.remove());
    document.body.classList.toggle('wide', page === 'admin' || page === 'home' || page === 'cases');
    document.body.dataset.page = page;
    app.onkeydown = null; app.oninput = null; app.onchange = null;
    if (!S.me.user && page !== 'register' && page !== 'admin') return go('register', {}, true);
    if (page === 'admin' && !S.me.isAdmin) { app.innerHTML = '<div class="card empty"><div class="ic"><i class="fas fa-lock"></i></div><b>ไม่มีสิทธิ์เข้าหน้านี้</b></div>'; return; }
    if (!quiet) app.innerHTML = '<div class="loading">กำลังโหลด</div>';
    try {
      await (PAGES[page] || PAGES.home)(p);
    } catch (e) {
      if (seq !== viewSeq) return;   // ผู้ใช้เปลี่ยนหน้าไปแล้ว
      app.innerHTML = `<div class="card"><b>เกิดข้อผิดพลาด</b><div class="muted">${esc(e.message)}</div><div class="btns"><button class="btn" onclick="location.reload()">ลองใหม่</button></div></div>`;
    }
  }
  /** ทางลัดบนหัวเว็บ (Pai 1 ธ.ค.) — หน้าผู้ใช้: หน้าแรก / เคส / เพิ่มเคส / สั่งกรอก (+ Admin) · หน้า Admin: คิวงาน / ผู้ใช้ / โปร / ภาพรวม / หน้าผู้ใช้ */
  function headNav(page, p) {
    const n = $('#hnav');
    if (!n) return;
    if (!S.me || !S.me.user) { n.innerHTML = ''; n.onclick = null; return; }
    const b = (pg, ic, label, q, on, cls) => `<button class="hn${on ? ' on' : ''}${cls ? ' ' + cls : ''}" data-hn="${pg}" data-hq="${esc(JSON.stringify(q || {}))}" title="${label}" aria-label="${label}"><i class="fas fa-${ic}"></i><span>${label}</span></button>`;
    let h;
    if (page === 'admin') {
      const t = p.t || (p.o || p.u ? '' : 'orders');
      h = b('admin', 'list-check', 'คิวงาน', {}, t === 'orders') + b('admin', 'users', 'ผู้ใช้ทั้งหมด', { t: 'users' }, t === 'users' || !!p.u) +
        b('admin', 'tags', 'โปร', { t: 'promos' }, t === 'promos') + b('admin', 'chart-column', 'ภาพรวม', { t: 'stats' }, t === 'stats') +
        b('home', 'house', 'หน้าผู้ใช้', {}, false);
    } else {
      h = b('home', 'house', 'หน้าแรก', {}, page === 'home') + b('cases', 'list-ul', 'เคสของฉัน', {}, page === 'cases') +
        b('case', 'plus', 'เพิ่มเคส', {}, page === 'case' && !p.c && !p.id && !p.draft) + b('order', 'paper-plane', 'สั่งกรอก', {}, page === 'order') + b('register', 'user', 'ฉัน', {}, page === 'register', 'dk') +
        (S.me.isAdmin ? b('admin', 'shield-halved', 'Admin', {}, false) : '');
    }
    n.innerHTML = h;
    n.onclick = e => {
      const x = e.target.closest('[data-hn]');
      if (!x || x.classList.contains('on')) return;
      let q = {}; try { q = JSON.parse(x.dataset.hq || '{}'); } catch (err) {}
      go(x.dataset.hn, q);
    };
  }
  function bottom(html) {
    const d = document.createElement('div');
    d.className = 'sticky-bottom'; d.innerHTML = `<div class="inner">${html}</div>`;
    document.body.appendChild(d);
    return d;
  }
  function fillAdvisorList() {
    const dl = $('#advisorList');
    if (!dl.childElementCount) dl.innerHTML = O.advisors.map(a => `<option value="${esc(a)}">`).join('');
  }
  function checkAdvisor(input) {
    const v = input.value.trim();
    const bad = v && !ADVISORS.has(v);
    input.classList.toggle('bad', !!bad);
    return !bad;
  }

  const PAGES = {};

  // ------------------------------------------------------------ หน้าแรก (แดชบอร์ด)
  const todayIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const ORDER_STEP = { pending_slip: 1, slip_review: 1, paid: 2, in_progress: 3, done: 4 };
  function blockStats(b) {
    const cs = S.dash.cases.filter(c => c.blockId === b.blockId);
    const open = cs.filter(c => c.status === 'open');
    return { all: cs.length, ready: open.filter(c => !c.missing.length).length, bad: open.filter(c => c.missing.length).length,
      ordered: cs.filter(c => c.status === 'ordered').length, filled: cs.filter(c => c.status === 'filled').length };
  }
  function tabbar(active) {
    const t = (k, ic, label) => `<button class="${k === active ? 'on' : ''}" data-tab="${k}"><i class="fas fa-${ic}"></i><span>${label}</span></button>`;
    const d = document.createElement('nav');
    d.className = 'tabbar sticky-bottom'; d.setAttribute('aria-label', 'เมนูหลัก');
    d.innerHTML = `<div class="inner">${t('home', 'house', 'หน้าแรก')}${t('cases', 'list-ul', 'เคส')}
      <button class="fab" data-tab="case" aria-label="เพิ่มเคส"><i class="fas fa-plus"></i></button>${t('order', 'paper-plane', 'สั่งกรอก')}${t('register', 'user', 'ฉัน')}</div>`;
    d.onclick = e => { const b = e.target.closest('[data-tab]'); if (b && b.dataset.tab !== active) go(b.dataset.tab); };
    document.body.appendChild(d);
  }
  PAGES.home = async function () {
    await dash();
    const d = S.dash, blocks = activeBlocks(), archived = d.blocks.filter(b => b.archived === '1');
    const today = todayIso();
    const cur = blocks.find(b => b.rotStart && b.rotEnd && b.rotStart <= today && today <= b.rotEnd) || blocks[0] || null;
    const inLine = window.liff && liff.isInClient && liff.isInClient();
    const first = esc((S.me.user.fullName || '').split(' ')[0]);
    const hr = new Date().getHours(), hello = hr < 12 ? 'สวัสดีตอนเช้า' : hr < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น';

    // ---- v6 (Pai 1 ธ.ค.): หลายบล็อก = การ์ดทุกบล็อกที่ยังทำอยู่ + ส่วน admin บนหน้าแรก
    const blockLive = b => { const x = blockStats(b); return x.all === 0 || x.filled < x.all || !(b.rotEnd && b.rotEnd < today); };
    const live = blocks.filter(blockLive).sort((a, b) => (a === cur ? -1 : b === cur ? 1 : String(b.rotStart).localeCompare(String(a.rotStart))));
    const ended = blocks.filter(b => !blockLive(b));
    const head = `<section class="greet"><div><div class="greet-hi">${hello}</div><div class="greet-name">${first}</div></div>
      <span class="greet-pill">ปี ${esc(S.me.user.year)}${S.me.user.rotation ? ' · กลุ่ม ' + esc(S.me.user.rotation) : ''}</span></section>`;
    const bcard = b => {
      const x = blockStats(b), left = b.rotEnd ? daysBetween(today, b.rotEnd) : null, soon = b.rotStart && b.rotStart > today;
      const chip = soon ? `<span class="bc-chip">เริ่มอีก ${daysBetween(today, b.rotStart)} วัน</span>` : left == null ? '' : left > 0 ? `<span class="bc-chip${left <= 7 ? ' hot' : ''}">เหลือ ${left} วันลงกอง</span>` : left === 0 ? '<span class="bc-chip hot">ลงกองวันนี้</span>' : '<span class="bc-chip past">ลงกองแล้ว</span>';
      const seg = (n, c) => n ? `<i style="flex:${n}" class="s-${c}"></i>` : '';
      const st = (c, n, t) => `<div><span class="s-dot s-${c}"></span><b>${n}</b><span>${t}</span></div>`;
      return `<article class="bcard${b === cur ? ' now' : ''}">
        <button class="bc-top" data-list="${b.blockId}"><span class="bc-code">${esc(String(b.course).replace(/\d+$/, '')) || '—'}</span>
          <span class="bc-t"><span class="bc-eye">${b === cur ? 'บล็อกปัจจุบัน · ' : ''}${esc(b.course)}</span><b>${esc(b.courseName || b.course)}</b>
          <span class="bc-sub">${shortRange(b.rotStart, b.rotEnd)} · ${esc(optText(O.site, b.site))}</span></span>${chip}</button>
        ${x.all ? `<div class="bc-bar" role="img" aria-label="กรอกแล้ว ${x.filled} จาก ${x.all}">${seg(x.filled, 'fill')}${seg(x.ordered, 'ord')}${seg(x.ready, 'ready')}${seg(x.bad, 'bad')}</div>
        <div class="bc-stats">${st('fill', x.filled, 'กรอกแล้ว')}${st('ord', x.ordered, 'สั่งแล้ว')}${st('ready', x.ready, 'พร้อมสั่ง')}${st('bad', x.bad, 'ไม่ครบ')}</div>`
        : '<div class="bc-empty">ยังไม่มีเคส — ส่งรูป EMR ในแชท หรือกดเพิ่มเคส</div>'}
        <div class="bc-acts"><button class="btn sm ghost" data-add="${b.blockId}"><i class="fas fa-plus"></i>เพิ่มเคส</button>
          <button class="btn sm ghost" data-list="${b.blockId}"><i class="fas fa-list-ul"></i>${x.all} เคส</button>
          <button class="btn sm cta" data-order="${b.blockId}"${x.ready ? '' : ' disabled'}><i class="fas fa-paper-plane"></i>สั่งกรอก${x.ready ? ' ' + x.ready : ''}</button>
          <button class="btn sm ghost icon" data-edit="${b.blockId}" aria-label="แก้บล็อก"><i class="fas fa-pen"></i></button></div>
      </article>`;
    };
    const quick = `<section class="quick"><button data-act="emr"><span><i class="fas fa-camera"></i></span>ส่งรูป EMR</button><button data-add="${cur ? cur.blockId : ''}"${cur ? '' : ' data-go="block"'}><span><i class="fas fa-plus"></i></span>เพิ่มเคส</button>
      <button data-go="cases"><span><i class="fas fa-list-ul"></i></span>เคสทั้งหมด</button><button data-go="block"><span><i class="fas fa-layer-group"></i></span>บล็อกใหม่</button></section>`;
    const emptyB = `<section class="card empty-b"><div class="eb-ic"><i class="fas fa-layer-group"></i></div><b>เริ่มจากสร้างบล็อก</b>
      <p>สร้างครั้งเดียวต่อ rotation แล้วส่งรูป EMR ในแชทหรือเพิ่มเคสได้เรื่อย ๆ — พิมพ์ "สร้างบล็อก" ในแชทก็ได้</p><button class="btn" data-go="block"><i class="fas fa-plus"></i>สร้างบล็อกแรก</button></section>`;

    // ---- ต้องทำ (ทุกบล็อกที่ยังใช้งาน)
    const todo = [];
    const badAll = d.cases.filter(c => c.status === 'open' && c.missing.length && blocks.some(b => b.blockId === c.blockId));
    const noHn = badAll.filter(c => !c.hn);
    if (noHn.length) todo.push({ cls: 'red', ic: 'id-card', t: `${noHn.length} เคสยังไม่มี HN`, sub: 'พิมพ์ HN ในแชท หรือแตะเพื่อแก้', attr: noHn.length === 1 ? `data-case="${noHn[0].caseId}"` : `data-list="${noHn[0].blockId}"` });
    const otherBad = badAll.filter(c => c.hn);
    if (otherBad.length) todo.push({ cls: 'amber', ic: 'pen-to-square', t: `${otherBad.length} เคสข้อมูลไม่ครบ`, sub: 'ขาด ' + [...new Set(otherBad.flatMap(c => c.missing))].slice(0, 3).join(', '), attr: otherBad.length === 1 ? `data-case="${otherBad[0].caseId}"` : `data-list="${otherBad[0].blockId}"` });
    if (!S.me.user.rotation && ((S.me.rotGroups || {})[S.me.user.year] || []).length) todo.push({ cls: 'amber', ic: 'users', t: 'เลือกกลุ่ม rotation', sub: 'ปี ' + esc(S.me.user.year) + ' มีหลายกลุ่ม เลือกให้ตรงตาราง', attr: 'data-go="register"' });
    if (S.me.smart && !S.me.smart.has) todo.push({ cls: 'amber', ic: 'key', t: 'ใส่บัญชี SMART', sub: 'ครั้งเดียว ใช้ทุกครั้งที่สั่งกรอก', attr: 'data-go="register"' });
    d.orders.filter(o => o.status === 'pending_slip').forEach(o => todo.push({ cls: 'amber', ic: 'receipt', t: `ชำระเงินงาน ${esc(o.orderId)}`, sub: `${o.caseCount} เคส${Number(o.amount) ? ' · ' + o.amount + ' บาท' : ''} · ส่งสลิปในแชทได้เลย`, attr: `data-pay="${esc(o.orderId)}"` }));
    const todoHtml = todo.length ? `<div class="sec-h outside"><h3>ต้องทำ <span class="count">${todo.length}</span></h3></div><section class="card flush">
      ${todo.map(x => `<button class="todo2 ${x.cls}" ${x.attr}><span class="t2-ic"><i class="fas fa-${x.ic}"></i></span><span class="todo-t"><b>${x.t}</b><span>${x.sub}</span></span><i class="fas fa-chevron-right chev"></i></button>`).join('')}</section>` : '';

    // ---- งานสั่งกรอกล่าสุด
    const orders = d.orders.filter(o => o.status !== 'cancelled' && o.status !== 'merged');
    const lo = orders[0];
    const step = lo ? ORDER_STEP[lo.status] || 1 : 0;
    const stepHtml = (i, t) => `<div class="${i < step || step === 4 ? 'done' : i === step ? 'now' : ''}"><span>${i < step || step === 4 ? '<i class="fas fa-check"></i>' : i}</span>${t}</div>`;
    const orderHtml = lo ? `<div class="sec-h outside"><h3>งานสั่งกรอก</h3></div><section class="card">
      <button class="order-row" data-pay="${esc(lo.orderId)}"><div><b class="mono">${esc(lo.orderId)}</b><div class="muted small">${esc((blockById(lo.blockId) || {}).course || '')} · ${lo.caseCount} เคส${Number(lo.amount) ? ' · ' + lo.amount + ' บาท' : ''}</div></div>
        <span class="badge ${STATUS_BADGE[lo.status] || ''}">${esc(lo.statusText)}</span></button>
      ${lo.note ? `<div class="miss">${esc(lo.note)}</div>` : ''}
      <div class="stepper">${stepHtml(1, 'สั่งแล้ว')}${stepHtml(2, 'ชำระแล้ว')}${stepHtml(3, 'กำลังกรอก')}${stepHtml(4, 'เสร็จ')}</div>
      ${orders.length > 1 ? `<details><summary>งานก่อนหน้า (${orders.length - 1})</summary>${orders.slice(1, 6).map(o => `<button class="order-row sm" data-pay="${esc(o.orderId)}"><div><b class="mono">${esc(o.orderId)}</b> <span class="muted small">${esc((blockById(o.blockId) || {}).course || '')} · ${o.caseCount} เคส</span></div><span class="badge ${STATUS_BADGE[o.status] || ''}">${esc(o.statusText)}</span></button>`).join('')}</details>` : ''}</section>` : '';

    // ---- บล็อกที่จบแล้ว (กรอกครบ + ลงกองแล้ว) / เก็บแล้ว
    const brow = b => {
      const x = blockStats(b);
      return `<div class="brow"><button class="brow-main" data-list="${b.blockId}"><span class="brow-ic">${esc(String(b.course).replace(/\d+$/, ''))}</span>
        <span class="brow-t"><b>${esc(b.course)} ${esc(b.courseName)}</b><span class="muted small">${shortRange(b.rotStart, b.rotEnd)} · กรอกแล้ว ${x.filled}/${x.all}</span></span>
        ${b.archived === '1' ? '<span class="tag gray">เก็บแล้ว</span>' : '<span class="tag ok"><i class="fas fa-check"></i> ครบ</span>'}</button>
        <button class="btn sm ghost icon" data-edit="${b.blockId}" aria-label="แก้บล็อก"><i class="fas fa-pen"></i></button></div>`;
    };
    const past = ended.concat(archived);

    app.innerHTML = `<div class="home">${head}
      ${S.me.isAdmin ? '<section class="apanel" id="apanel"><div class="ap-h"><span><i class="fas fa-shield-halved"></i> Admin</span><button data-go="admin">เปิดหน้า Admin <i class="fas fa-arrow-right"></i></button></div><div class="ap-grid sk">' + '<div></div>'.repeat(4) + '</div></section>' : ''}
      <div class="h-side">${quick}${todoHtml}<div class="h-ord">${orderHtml}</div></div>
      <div class="h-main"><div class="sec-h outside"><h3>บล็อกที่กำลังทำ${live.length > 1 ? ` <span class="count gray">${live.length}</span>` : ''}</h3><button class="link" data-go="block"><i class="fas fa-plus"></i> บล็อกใหม่</button></div>
      <div class="bgrid">${live.length ? live.map(bcard).join('') : emptyB}</div>
      ${past.length ? `<details class="past"><summary>บล็อกที่จบ / เก็บแล้ว (${past.length})</summary><section class="card flush" style="margin-top:10px">${past.map(brow).join('')}</section></details>` : ''}</div>
      <p class="foot">${esc(S.me.user.fullName)} · ปี ${esc(S.me.user.year)} · <a href="#" data-go="register">แก้ข้อมูล</a></p></div>`;
    if (S.me.isAdmin) homeAdmin();
    app.onclick = e => {
      const t = e.target.closest('[data-go],[data-edit],[data-list],[data-add],[data-order],[data-pay],[data-case],[data-act]');
      if (!t || t.disabled) return;
      e.preventDefault();
      if (t.dataset.go) go(t.dataset.go);
      else if (t.dataset.edit) go('block', { id: t.dataset.edit });
      else if (t.dataset.list) go('cases', { block: t.dataset.list });
      else if (t.dataset.add) go('case', { block: t.dataset.add });
      else if (t.dataset.order) go('order', { block: t.dataset.order });
      else if (t.dataset.pay) go('order', { o: t.dataset.pay });
      else if (t.dataset.case) go('case', { id: t.dataset.case });
      else if (t.dataset.act === 'emr') { if (inLine) liff.closeWindow(); else toast('ส่งรูป EMR ในแชท LINE ของ StupidMED ได้เลย'); }
    };
    tabbar('home');
  };

  /** ส่วน admin บนหน้าแรก — ใช้แคชคิวงานของหน้า Admin (AC['L:active']) แล้วดึงใหม่เบื้องหลัง */
  function homeAdmin() {
    const seq = viewSeq;
    const draw = list => {
      const el = $('#apanel');
      if (!el || seq !== viewSeq) return;
      const n = st => list.filter(o => o.status === st).length;
      const q = list.filter(o => o.status !== 'pending_slip').reduce((s, o) => s + (Number(o.caseCount) || 0), 0);
      const tile = (cls, ic, v, t, f) => `<button class="ap-t ${cls}${v ? '' : ' zero'}" data-af="${f}"><i class="fas fa-${ic}"></i><b>${v}</b><span>${t}</span></button>`;
      const urgent = list.filter(o => o.status === 'slip_review').concat(list.filter(o => o.status === 'paid' && !o.assignee)).slice(0, 3);
      el.innerHTML = `<div class="ap-h"><span><i class="fas fa-shield-halved"></i> Admin · ${q} เคสในคิว</span><button data-go="admin">เปิดหน้า Admin <i class="fas fa-arrow-right"></i></button></div>
        <div class="ap-grid">${tile('red', 'receipt', n('slip_review'), 'สลิปรอตรวจ', 'slip_review')}${tile('blue', 'hand', n('paid'), 'รอรับงาน', 'paid')}${tile('amber', 'keyboard', n('in_progress'), 'กำลังกรอก', 'in_progress')}${tile('gray', 'hourglass-half', n('pending_slip'), 'รอโอน', 'pending_slip')}</div>
        ${urgent.length ? `<div class="ap-list">${urgent.map(o => `<button data-ao="${esc(o.orderId)}"><span class="ap-dot ${o.status === 'slip_review' ? 'red' : 'blue'}"></span><span class="ap-l"><b>${o.status === 'slip_review' ? 'ตรวจสลิป' : 'เริ่มกรอก'} · ${withLine(o.userName, o.lineName)}</b><span>${esc(o.course)} · ${o.caseCount} เคส${Number(o.amount) ? ' · ' + Number(o.amount).toLocaleString() + ' บาท' : ''}</span></span><i class="fas fa-chevron-right"></i></button>`).join('')}</div>` : '<div class="ap-ok"><i class="fas fa-mug-hot"></i> ไม่มีงานด่วน</div>'}`;
      el.onclick = e => {
        const a = e.target.closest('[data-ao],[data-af],[data-go]'); if (!a) return;
        e.stopPropagation();
        if (a.dataset.ao) go('admin', { o: a.dataset.ao }); else if (a.dataset.af) go('admin', { f: a.dataset.af }); else go('admin');
      };
    };
    if (AC['L:active']) draw(AC['L:active']);
    api('adminOrders', { status: 'active' }).then(l => { AC['L:active'] = l; draw(l); }).catch(() => { const el = $('#apanel .ap-grid'); if (el) el.outerHTML = '<div class="ap-ok">โหลดคิวงานไม่สำเร็จ — เปิดหน้า Admin</div>'; });
  }

  // ------------------------------------------------------------ ลงทะเบียน
  PAGES.register = async function (p) {
    const u = S.me.user || {};
    const sm = S.me.smart || { has: false, user: '' };
    const isNew = !S.me.user;
    app.onclick = null;
    app.innerHTML = `<div class="card">
      <div class="muted">ข้อมูลนี้ใช้ให้ทีมงานรู้ว่าเคสเป็นของใคร และเลือกรายวิชาให้ตรงชั้นปี</div>
      <label>ชื่อ-นามสกุล <span class="req">*</span></label><input id="fn" value="${esc(u.fullName || S.me.lineName || '')}">
      <label>รหัสนิสิต <span class="req">*</span></label><input id="sid" inputmode="numeric" value="${esc(u.studentId || '')}">
      <label>ชั้นปี <span class="req">*</span></label>
      <div class="seg" id="yr">${['4', '5', '6'].map(y => `<button type="button" data-y="${y}" class="${u.year === y ? 'on' : ''}">ปี ${y}</button>`).join('')}</div>
      <div id="rotBox"></div>
    </div>
    <h2 id="smartH"><i class="fas fa-key"></i> บัญชี SMART</h2>
    <div class="card">
      ${!isNew && !sm.has ? '<div class="box warnbox"><i class="fas fa-circle-exclamation"></i><div>ยังไม่ได้ใส่บัญชี SMART — ใส่ครั้งเดียว แล้วสั่งกรอกได้ทุกบล็อกโดยไม่ต้องกรอกอีก</div></div>' : ''}
      <div class="muted small">ใส่ครั้งเดียว ทีมงานใช้ login เข้า SMART เฉพาะตอนกรอกงานที่คุณสั่งและชำระแล้ว ไม่ต้องกรอกซ้ำทุกครั้งที่สั่ง แก้หรือลบออกได้ทุกเมื่อที่หน้านี้</div>
      <label>Username <span class="req">*</span></label><input id="su" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(sm.user || '')}">
      <label>Password ${sm.has ? '' : '<span class="req">*</span>'}</label><div class="row"><input id="sp" type="password" autocomplete="off" placeholder="${sm.has ? 'เว้นว่าง = ใช้รหัสเดิม' : ''}"><button type="button" class="btn sm ghost" id="eye" style="flex:0 0 auto"><i class="fas fa-eye"></i></button></div>
      ${sm.has ? '' : '<label class="check"><input type="checkbox" id="agree"> ยินยอมให้ทีมงานใช้บัญชีนี้กรอกเคสที่ฉันสั่ง</label>'}
      ${sm.has ? '<button type="button" class="link" id="delSmart" style="margin-top:10px;color:var(--maroon)"><i class="fas fa-trash"></i> ลบบัญชี SMART ออกจากระบบ</button>' : ''}
    </div>`;
    let year = u.year || '', rot = u.rotation || '';
    // กลุ่ม rotation: admin ตั้งต่อชั้นปี (ปีที่ไม่มีกลุ่ม = ไม่ถาม)
    const RG = S.me.rotGroups || {};
    const rotList = () => RG[year] || [];
    const drawRot = () => {
      const list = rotList();
      if (rot && list.indexOf(rot) < 0) rot = '';
      $('#rotBox').innerHTML = list.length ? `<label>กลุ่ม rotation <span class="req">*</span></label>
        <div class="seg wrap" id="rot">${list.map(g => `<button type="button" data-r="${esc(g)}" class="${g === rot ? 'on' : ''}">${esc(g)}</button>`).join('')}</div>
        <div class="hint">ตามตารางวน rotation ของชั้นปี</div>` : '';
    };
    drawRot();
    $('#yr').onclick = e => { const b = e.target.closest('button'); if (!b) return; year = b.dataset.y; [...$('#yr').children].forEach(x => x.classList.toggle('on', x === b)); drawRot(); };
    $('#rotBox').onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; rot = b.dataset.r; [...$('#rot').children].forEach(x => x.classList.toggle('on', x === b)); };
    $('#eye').onclick = () => { const i = $('#sp'); i.type = i.type === 'password' ? 'text' : 'password'; $('#eye').innerHTML = i.type === 'password' ? '<i class="fas fa-eye"></i>' : '<i class="fas fa-eye-slash"></i>'; };
    if ($('#delSmart')) $('#delSmart').onclick = async () => {
      if (!confirm('ลบบัญชี SMART ออกจากระบบ?\nงานที่ยังไม่เสร็จ ทีมงานจะกรอกไม่ได้จนกว่าจะใส่ใหม่')) return;
      try { S.me.smart = await api('deleteSmart'); saveCache(); toast('ลบบัญชีแล้ว'); render(); } catch (err) { toast(err.message, true); }
    };
    if (p && p.smart) setTimeout(() => { $('#smartH').scrollIntoView({ behavior: 'smooth' }); $('#su').focus(); }, 50);
    bottom(`<button class="btn" id="save">${isNew ? 'ลงทะเบียน' : 'บันทึก'}</button>`);
    $('#save').onclick = async e => {
      const su = $('#su').value.trim(), sp = $('#sp').value;
      if (!$('#sid').value.trim()) return toast('กรอกรหัสนิสิต', true);
      if (!year) return toast('เลือกชั้นปี', true);
      if (rotList().length && !rot) { $('#rotBox').scrollIntoView({ behavior: 'smooth', block: 'center' }); return toast('เลือกกลุ่ม rotation', true); }
      if (!su) return toast('กรอก username ของ SMART', true);
      if (!sm.has && !sp) return toast('กรอก password ของ SMART', true);
      if ($('#agree') && !$('#agree').checked) return toast('ติ๊กยินยอมก่อน', true);
      busy(e.target, true);
      try {
        const r = await api('register', { fullName: $('#fn').value, studentId: $('#sid').value, year, rotation: rot, smartUser: su, smartPass: sp, consent: !!($('#agree') ? $('#agree').checked : sm.has) });
        $('#sp').value = '';
        S.me.smart = r.smart || { has: true, user: su };
        delete r.smart;
        S.me.user = r;
        saveCache(); showWho();
        toast('บันทึกแล้ว');
        if (p && p.back === 'order') go('order', p.block ? { block: p.block } : {}, true); else go('home', {}, true);
      } catch (err) { toast(err.message, true); busy(e.target, false); }
    };
  };

  // ------------------------------------------------------------ สร้าง/แก้บล็อก
  PAGES.block = async function (p) {
    await dash();
    fillAdvisorList();
    const b = p.id ? blockById(p.id) : null;
    if (p.id && !b) throw new Error('ไม่พบบล็อก');
    $('#title').textContent = b ? 'แก้บล็อก' : 'สร้างบล็อก';
    const v = Object.assign({ course: '', courseName: '', rotStart: '', rotEnd: '', site: 'ONG', setting: '', category: '', complexity: 'Average', advisor: '', detail: '-', logBook: '1', epa: '0' }, b || {});   // บล็อกใหม่ติ๊ก log book ไว้ก่อน
    if (v.logBook !== '0') v.logBook = '1';   // ว่าง = เก็บ log book (ค่าเริ่ม — Pai 5 ธ.ค.)
    const yr = S.me.user.year, courses = S.me.courses;
    // ศศ511/อย511 (ปฏิบัติการทางคลินิก) ขึ้นก่อน ศศ501/อย501 (ทฤษฎี) เสมอ
    const PREF = { 'ศศ511': 'ศศ501', 'อย511': 'อย501' };
    const prefSort = list => { const out = list.filter(c => Object.values(PREF).indexOf(c.code) < 0);
      Object.keys(PREF).forEach(k => { const i = out.findIndex(c => c.code === k), th = list.find(c => c.code === PREF[k]); if (th) { if (i >= 0) out.splice(i + 1, 0, th); else out.push(th); } }); return out; };
    const mine = prefSort(courses.filter(c => c.year === yr)), others = prefSort(courses.filter(c => c.year !== yr));
    const known = courses.some(c => c.code === v.course);
    const copt = c => `<option value="${esc(c.code)}" data-name="${esc(c.name)}"${c.code === v.course ? ' selected' : ''}>${esc(c.code)} ${esc(c.name)}</option>`;
    app.onclick = null;
    app.innerHTML = `<div class="card">
      <label>รายวิชา <span class="req">*</span></label>
      <select id="course"><option value="">— เลือกรายวิชา —</option>
        ${mine.length ? `<optgroup label="ปี ${esc(yr)}">${mine.map(copt).join('')}</optgroup>` : ''}
        ${others.length ? `<optgroup label="ชั้นปีอื่น">${others.map(copt).join('')}</optgroup>` : ''}
        <option value="__other"${v.course && !known ? ' selected' : ''}>อื่น ๆ (พิมพ์รหัสวิชาเอง)</option></select>
      <div id="otherBox" ${v.course && !known ? '' : 'hidden'}><div class="row"><div><label>รหัสวิชา</label><input id="ocode" value="${esc(known ? '' : v.course)}" placeholder="เช่น อย601"></div>
        <div><label>ชื่อวิชา</label><input id="oname" value="${esc(known ? '' : v.courseName)}"></div></div>
        <div class="hint">พิมพ์รหัสให้ตรงกับใน SMART (เช่น อย601)</div></div>
      <div class="row"><div><label>วันเริ่ม rotation <span class="req">*</span></label><input type="date" id="rotStart" value="${esc(v.rotStart)}"></div>
        <div><label>วันจบ rotation <span class="req">*</span></label><input type="date" id="rotEnd" value="${esc(v.rotEnd)}"></div></div>
      <label>สถานปฏิบัติงาน <span class="req">*</span></label><select id="site">${options(O.site, v.site, '— เลือก —')}</select>
    </div>
    <h2><i class="fas fa-sliders"></i> ค่าเริ่มต้นของทุกเคสในบล็อกนี้</h2>
    <div class="card">
      <div class="muted small">เคสไหนไม่ได้ระบุ จะใช้ค่าเหล่านี้</div>
      <label>Clinical setting</label><select id="setting">${options(O.setting, v.setting, '— เลือก —')}</select>
      <div class="row"><div><label>Category</label><select id="category">${options(O.category, v.category, '— เลือก —')}</select></div>
        <div><label>Complexity</label><select id="complexity">${options(O.complexity, v.complexity, '— เลือก —')}</select></div></div>
      <label>อาจารย์ที่ปรึกษา (default)</label><input id="advisor" list="advisorList" value="${esc(v.advisor)}" placeholder="พิมพ์ชื่อแล้วเลือกจากรายการ" autocomplete="off">
      <div class="hint">ต้องเลือกจากรายชื่อใน SMART เพื่อให้กรอกได้ตรงคน</div>
      <label>รายละเอียด (default)</label><input id="detail" value="${esc(v.detail)}">
      <label class="check"><input type="checkbox" id="logBook"${v.logBook === '1' ? ' checked' : ''}> เก็บ log book</label>
      <label class="check"><input type="checkbox" id="epa"${v.epa === '1' ? ' checked' : ''}> เก็บ EPA</label>
      <div class="hint">ค่าเริ่มของทุกเคส — เปลี่ยนเป็นรายเคสได้ในหน้าแก้เคส</div>
    </div>
    ${b ? `<button class="btn ghost block" id="arch"><i class="fas fa-box-archive"></i> ${b.archived === '1' ? 'นำบล็อกกลับมาใช้' : 'เก็บบล็อกนี้ (จบ rotation แล้ว)'}</button>
      <button class="btn danger block" id="delBlock"><i class="fas fa-trash"></i> ลบบล็อกนี้และเคสทั้งหมด</button>` : ''}`;
    let settingAuto = !v.setting;
    $('#course').onchange = () => {
      const val = $('#course').value;
      $('#otherBox').hidden = val !== '__other';
      if (settingAuto && val && val !== '__other') { const g = guessSetting(val); if (g) { $('#setting').value = g; $('#setting').classList.add('auto'); } }
    };
    $('#setting').onchange = () => { settingAuto = false; $('#setting').classList.remove('auto'); };
    $('#advisor').oninput = () => $('#advisor').classList.remove('bad');
    $('#advisor').onblur = () => checkAdvisor($('#advisor'));
    if ($('#arch')) $('#arch').onclick = async () => {
      try { const nb = await api('archiveBlock', { blockId: b.blockId, archived: b.archived !== '1' }); patchDash(d => upsert(d.blocks, 'blockId', nb)); toast('เรียบร้อย'); go('home', {}, true); }
      catch (err) { toast(err.message, true); }
    };
    if ($('#delBlock')) $('#delBlock').onclick = async e => {
      const n = S.dash.cases.filter(c => c.blockId === b.blockId).length;
      if (!confirm(`ลบบล็อก ${b.course} ${b.courseName || ''} และเคสทั้งหมด ${n} เคส?\nลบแล้วกู้คืนไม่ได้`)) return;
      busy(e.target, true);
      try {
        const r = await api('deleteBlock', { blockId: b.blockId });
        patchDash(d => { d.blocks = d.blocks.filter(x => x.blockId !== b.blockId); d.cases = d.cases.filter(c => c.blockId !== b.blockId); });
        toast(`ลบบล็อกแล้ว (${r.cases} เคส)`); go('home', {}, true);
      } catch (err) { busy(e.target, false); toast(err.message, true); }
    };
    bottom(`<button class="btn" id="save">บันทึกบล็อก</button>`);
    $('#save').onclick = async e => {
      const sel = $('#course');
      let course = sel.value, courseName = sel.selectedOptions[0] ? sel.selectedOptions[0].dataset.name || '' : '';
      if (course === '__other') { course = $('#ocode').value.trim(); courseName = $('#oname').value.trim(); }
      if (!course) return toast('เลือกรายวิชา', true);
      if (!checkAdvisor($('#advisor'))) return toast('ชื่ออาจารย์ต้องเลือกจากรายการ', true);
      const blk = { blockId: b ? b.blockId : '', course, courseName, rotStart: $('#rotStart').value, rotEnd: $('#rotEnd').value, site: $('#site').value,
        setting: $('#setting').value, category: $('#category').value, complexity: $('#complexity').value, advisor: $('#advisor').value.trim(),
        detail: $('#detail').value, logBook: $('#logBook').checked, epa: $('#epa').checked };
      busy(e.target, true);
      try {
        const saved = await api('saveBlock', { block: blk });
        patchDash(d => upsert(d.blocks, 'blockId', saved)); toast('บันทึกบล็อกแล้ว');
        if (b) go('home', {}, true); else go('case', { block: saved.blockId }, true);
      } catch (err) { toast(err.message, true); busy(e.target, false); }
    };
  };

  // ------------------------------------------------------------ เพิ่ม/แก้เคส
  PAGES.case = async function (p) {
    await dash();
    if (p.block && !blockById(p.block)) await fetchDash();
    fillAdvisorList();
    await lib('icd.js');
    const blocks = activeBlocks();
    // เคสที่เพิ่งบันทึกในแชท (ส่งรูป/พิมพ์) ยังไม่อยู่ในข้อมูลที่จำไว้ในเครื่อง → ดึงใหม่จากเซิร์ฟเวอร์ก่อนบอกว่าไม่พบ
    let editing = p.id ? S.dash.cases.find(c => c.caseId === p.id) : null;
    if (p.id && !editing) { await fetchDash(); editing = S.dash.cases.find(c => c.caseId === p.id) || null; }
    if (p.id && !editing) throw new Error('ไม่พบเคสนี้ (อาจถูกลบไปแล้ว)');
    // เปิดจากปุ่ม "แก้ไข" บนการ์ดอ่านเคสจากรูป EMR
    let draft = null;
    if (p.draft && !editing) draft = await api('getEmrDraft', { draftId: p.draft });
    if (draft && draft.blockId && !blockById(draft.blockId)) await fetchDash();
    if (!blocks.length && !editing) {
      app.onclick = null;
      app.innerHTML = `<div class="card empty"><div class="ic"><i class="fas fa-layer-group"></i></div><b>ต้องสร้างบล็อกก่อนเพิ่มเคส</b><div class="btns"><button class="btn" id="gb"><i class="fas fa-sliders"></i> สร้างบล็อก</button></div></div>`;
      $('#gb').onclick = () => go('block', {}, true);
      return;
    }
    $('#title').textContent = editing ? 'แก้เคส' : (draft ? 'ตรวจเคสจากรูป' : 'เพิ่มเคส');
    const locked = editing && editing.status !== 'open';
    let blockId = editing ? editing.blockId : draft && blockById(draft.blockId) ? draft.blockId : (p.block && blockById(p.block) ? p.block : (blockById(store.get('lastBlock')) && blockById(store.get('lastBlock')).archived !== '1' ? store.get('lastBlock') : blocks[0].blockId));
    const v = Object.assign({ ptType: store.get('lastPt', 'ผู้ป่วยใน'), hn: '', careStart: '', careEnd: '', diagnosis: '', icd10: '', diseaseGroup: '', detail: '', advisor: '', setting: '', category: '', complexity: '', logBook: '', epa: '' }, editing || draft || {});
    if (draft && !draft.ptType) v.ptType = store.get('lastPt', 'ผู้ป่วยใน');
    let icdAuto = false, dgAuto = !v.diseaseGroup, ptType = v.ptType, lbTouched = false;
    const blockList = editing && !blocks.some(b => b.blockId === blockId) ? blocks.concat([blockById(blockId)]) : blocks;

    app.onclick = null;
    app.innerHTML = `
      ${draft ? `<div class="box warnbox"><i class="fas fa-wand-magic-sparkles"></i><div>ข้อมูลนี้อ่านจากรูปโดย AI ตรวจ <b>HN</b> และ<b>วันที่</b>กับเวชระเบียนก่อนบันทึก${draft.warnings && draft.warnings.length ? '<br><span class="small">' + draft.warnings.map(esc).join('<br>') + '</span>' : ''}</div></div>` : ''}
      ${locked ? `<div class="box warnbox"><i class="fas fa-lock"></i><div>เคสนี้อยู่ในงาน ${esc(editing.orderId)} แล้ว แก้ไม่ได้ ถ้าต้องแก้ ให้ยกเลิกงานก่อน</div></div>` : ''}
      <div class="card">
        <label>บล็อก</label><select id="block">${blockList.map(b => `<option value="${b.blockId}"${b.blockId === blockId ? ' selected' : ''}>${esc(b.course)} ${esc(b.courseName)} (${range(b.rotStart, b.rotEnd)})</option>`).join('')}</select>
        <div class="hint" id="blockInfo"></div>
        <label>ประเภทผู้ป่วย <span class="req">*</span></label>
        <div class="seg" id="pt">${O.ptType.map(o => `<button type="button" data-v="${esc(o.value)}" class="${o.value === ptType ? 'on' : ''}">${esc(o.text)}</button>`).join('')}</div>
        <label>HN <span class="req">*</span></label><input id="hn" value="${esc(v.hn)}" autocomplete="off" placeholder="เลข HN">
        <div class="row"><div><label>วันเริ่มดูแล <span class="req">*</span></label><input type="date" id="careStart" value="${esc(v.careStart)}"></div>
          <div><label>วันที่ D/C <span class="req">*</span></label><input type="date" id="careEnd" value="${esc(v.careEnd)}"></div></div>
      </div>
      <div class="card">
        <label>Diagnosis <span class="req">*</span></label><textarea id="dx" placeholder="เช่น Acute appendicitis s/p appendectomy">${esc(v.diagnosis)}</textarea>
        <div class="chips" id="sug"></div>
        <div class="row"><div><label>ICD-10 <span class="req">*</span></label><input id="icd" value="${esc(v.icd10)}" placeholder="K35.8" autocapitalize="characters" autocomplete="off"></div>
          <div style="flex:1.6"><label>กลุ่มโรค <span class="req">*</span></label><select id="dg">${options(O.diseaseGroup.map(g => ({ value: g.value, text: g.value + ' ' + g.text })), v.diseaseGroup, '— เลือก —')}</select></div></div>
        <div class="hint">ICD-10 ที่ระบบแนะนำเป็นแค่คำแนะนำ ตรวจก่อนบันทึกเสมอ</div>
        <label>รายละเอียด</label><textarea id="detail" style="min-height:50px">${esc(v.detail)}</textarea>
        <label>อาจารย์</label><input id="advisor" list="advisorList" value="${esc(v.advisor)}" autocomplete="off">
        <label>Log book / EPA</label>
        <div class="row lbrow"><label class="check"><input type="checkbox" id="lb"> เก็บ log book</label><label class="check"><input type="checkbox" id="epaC"> เก็บ EPA</label></div>
        <div class="hint" id="lbHint"></div>
        <details ${v.setting || v.category || v.complexity ? 'open' : ''}><summary>Setting / Category / Complexity (ถ้าต่างจากบล็อก)</summary>
          <label>Clinical setting</label><select id="setting"></select>
          <div class="row"><div><label>Category</label><select id="category"></select></div><div><label>Complexity</label><select id="complexity"></select></div></div>
        </details>
      </div>
      <div class="box warnbox" id="missBox" hidden></div>
      ${editing && !locked ? `<button class="btn danger block" id="del"><i class="fas fa-trash"></i> ลบเคสนี้</button>` : ''}`;

    const blk = () => blockById($('#block').value) || {};
    function syncBlock() {
      const b = blk();
      $('#blockInfo').textContent = `ค่า default: ${b.setting || '—'} · ${optText(O.category, b.category) || '—'} · ${b.complexity || '—'} · อ.${b.advisor ? b.advisor.replace(/^(อาจารย์|อ\.)\s*/, '') : ' —'}`;
      $('#detail').placeholder = `เว้นว่าง = ใช้ค่าบล็อก (${b.detail || '-'})`;
      $('#advisor').placeholder = b.advisor ? `เว้นว่าง = ${b.advisor}` : 'พิมพ์ชื่อแล้วเลือกจากรายการ';
      $('#setting').innerHTML = options(O.setting, v.setting, `(ใช้ค่าบล็อก: ${b.setting || '—'})`);
      $('#category').innerHTML = options(O.category, v.category, `(ใช้ค่าบล็อก: ${optText(O.category, b.category) || '—'})`);
      $('#complexity').innerHTML = options(O.complexity, v.complexity, `(ใช้ค่าบล็อก: ${b.complexity || '—'})`);
      if (!lbTouched) { $('#lb').checked = lbOf(v, b) === '1'; $('#epaC').checked = epaOf(v, b) === '1'; }
      $('#lbHint').textContent = `ค่าเริ่มของบล็อก: log book ${lbOf(null, b) === '1' ? 'เก็บ' : 'ไม่เก็บ'} · EPA ${epaOf(null, b) === '1' ? 'เก็บ' : 'ไม่เก็บ'} — ติ๊กเปลี่ยนเฉพาะเคสนี้ได้`;
      refreshMissing();
    }
    function current() {
      return { caseId: editing ? editing.caseId : '', blockId: $('#block').value, ptType, hn: $('#hn').value.trim(), careStart: $('#careStart').value, careEnd: $('#careEnd').value,
        diagnosis: $('#dx').value.trim(), icd10: $('#icd').value.trim().toUpperCase(), diseaseGroup: $('#dg').value, detail: $('#detail').value.trim(),
        advisor: $('#advisor').value.trim(), setting: $('#setting').value, category: $('#category').value, complexity: $('#complexity').value,
        logBook: $('#lb').checked ? '1' : '0', epa: $('#epaC').checked ? '1' : '0' };
    }
    function refreshMissing() {
      const m = missing(current(), blk());
      $('#missBox').hidden = !m.length;
      $('#missBox').innerHTML = '<i class="fas fa-triangle-exclamation"></i><div>ยังขาด: ' + esc(m.join(', ')) + '<br><span class="small">บันทึกไว้ก่อนได้ แต่จะสั่งกรอกได้เมื่อครบ</span></div>';
    }
    function setIcd(code, auto) {
      $('#icd').value = code; icdAuto = auto; $('#icd').classList.toggle('auto', auto);
      if (dgAuto) { const g = ICD.icdToGroup(code); if (g) { $('#dg').value = g; $('#dg').classList.add('auto'); } }
      refreshMissing();
    }
    let sugT;
    function suggest() {
      const list = ICD.suggestICD($('#dx').value);
      $('#sug').innerHTML = list.map(s => `<button type="button" class="chip${s.code === $('#icd').value ? ' on' : ''}" data-code="${esc(s.code)}"><b>${esc(s.code)}</b> ${esc(s.label)}</button>`).join('');
      if (list.length && (!$('#icd').value || icdAuto)) setIcd(list[0].code, true);
      if (!list.length && icdAuto) setIcd('', false);
    }
    $('#block').onchange = () => { v.setting = v.category = v.complexity = ''; syncBlock(); };
    $('#lb').onchange = $('#epaC').onchange = () => { lbTouched = true; };
    $('#pt').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      ptType = b.dataset.v; [...$('#pt').children].forEach(x => x.classList.toggle('on', x === b));
      if (ptType === 'ผู้ป่วยนอก' && $('#careStart').value && !$('#careEnd').value) $('#careEnd').value = $('#careStart').value;
      refreshMissing();
    };
    $('#careStart').onchange = () => { if (ptType === 'ผู้ป่วยนอก' || !$('#careEnd').value) { if (ptType === 'ผู้ป่วยนอก') $('#careEnd').value = $('#careStart').value; } refreshMissing(); };
    $('#dx').oninput = () => { clearTimeout(sugT); sugT = setTimeout(suggest, 250); refreshMissing(); };
    $('#sug').onclick = e => { const c = e.target.closest('[data-code]'); if (c) { setIcd(c.dataset.code, false); suggest(); } };
    $('#icd').oninput = () => { icdAuto = false; $('#icd').classList.remove('auto'); if (dgAuto) { const g = ICD.icdToGroup($('#icd').value); if (g) { $('#dg').value = g; $('#dg').classList.add('auto'); } } refreshMissing(); };
    $('#dg').onchange = () => { dgAuto = false; $('#dg').classList.remove('auto'); refreshMissing(); };
    $('#advisor').oninput = () => { $('#advisor').classList.remove('bad'); refreshMissing(); };
    $('#advisor').onblur = () => checkAdvisor($('#advisor'));
    ['hn', 'careEnd', 'detail', 'setting', 'category', 'complexity'].forEach(id => { $('#' + id).addEventListener('input', refreshMissing); $('#' + id).addEventListener('change', refreshMissing); });
    syncBlock();
    if (v.diagnosis) { const list = ICD.suggestICD(v.diagnosis); $('#sug').innerHTML = list.map(s => `<button type="button" class="chip${s.code === v.icd10 ? ' on' : ''}" data-code="${esc(s.code)}"><b>${esc(s.code)}</b> ${esc(s.label)}</button>`).join(''); }
    if (locked) app.querySelectorAll('input,select,textarea,.seg button').forEach(n => { if (n.id !== 'block') n.disabled = true; });
    if (locked) $('#block').disabled = true;

    if ($('#del')) $('#del').onclick = async () => {
      if (!confirm('ลบเคส HN ' + editing.hn + ' ?')) return;
      try { await api('deleteCase', { caseId: editing.caseId }); patchDash(d => { d.cases = d.cases.filter(x => x.caseId !== editing.caseId); }); toast('ลบแล้ว'); history.back(); } catch (err) { toast(err.message, true); }
    };
    if (locked) return;

    async function save(btn, again, allowDuplicate) {
      const c = current();
      if (!c.hn) return toast('กรอก HN', true);
      if (!checkAdvisor($('#advisor'))) return toast('ชื่ออาจารย์ต้องเลือกจากรายการ', true);
      busy(btn, true);
      try {
        const saved = await api('saveCase', { case: c, allowDuplicate: !!allowDuplicate, draftId: draft ? draft.draftId : '' });
        if (draft) { draft = null; history.replaceState(null, '', location.pathname + '?p=case&block=' + encodeURIComponent(c.blockId)); }
        store.set('lastBlock', c.blockId); store.set('lastPt', c.ptType);
        patchDash(d => upsert(d.cases, 'caseId', saved));
        toast(saved.missing.length ? `บันทึกแล้ว (ยังขาด ${saved.missing.length} ช่อง)` : 'บันทึกแล้ว ครบทุกช่อง');
        busy(btn, false);
        if (again) {
          ['hn', 'dx', 'icd', 'detail', 'advisor'].forEach(id => { $('#' + id).value = ''; $('#' + id).classList.remove('auto', 'bad'); });
          $('#dg').value = ''; $('#dg').classList.remove('auto'); $('#sug').innerHTML = ''; icdAuto = false; dgAuto = true;
          lbTouched = false; v.logBook = v.epa = ''; $('#lb').checked = lbOf(null, blk()) === '1'; $('#epaC').checked = epaOf(null, blk()) === '1';
          window.scrollTo(0, 0); $('#hn').focus(); refreshMissing();
        } else history.back();
      } catch (err) {
        busy(btn, false);
        if (err.message.startsWith('DUP:')) { if (confirm(err.message.slice(4) + '\nบันทึกซ้ำอีกเคส?')) save(btn, again, true); }
        else toast(err.message, true);
      }
    }
    bottom(editing ? `<button class="btn" id="s1">บันทึก</button>` : `<button class="btn ghost" id="s2">บันทึก + เพิ่มต่อ</button><button class="btn" id="s1">บันทึก</button>`);
    $('#s1').onclick = e => save(e.target, false);
    if ($('#s2')) $('#s2').onclick = e => save(e.target, true);
  };

  // ------------------------------------------------------------ รายการเคส
  PAGES.cases = async function (p) {
    await dash();
    if (p.block && !blockById(p.block)) await fetchDash();   // บล็อกที่เพิ่งสร้างในแชท
    const d = S.dash;
    const blocks = d.blocks.slice().reverse();
    let bid = p.block || (activeBlocks()[0] || {}).blockId || '';
    let filt = p.f || 'all', q = '', built = false;
    const FILTERS = [['all', 'ทั้งหมด'], ['bad', 'ไม่ครบ'], ['ready', 'พร้อมสั่ง'], ['ordered', 'สั่งแล้ว'], ['filled', 'กรอกแล้ว']];
    const kind = c => c.status === 'filled' ? 'filled' : c.status === 'ordered' ? 'ordered' : c.missing.length ? 'bad' : 'ready';
    const pt = c => c.ptType === 'ผู้ป่วยนอก' ? '<span class="tag opd">OPD</span>' : c.ptType === 'ผู้ป่วยใน' ? '<span class="tag ipd">IPD</span>' : '<span class="tag gray">ไม่ระบุ</span>';
    function row(c) {
      const k = kind(c);
      if (k === 'filled') return `<button class="crow filled" data-id="${c.caseId}"><span class="crow-ok"><i class="fas fa-check"></i></span>
        <span class="crow-b"><b>${esc(c.diagnosis || '—')}</b><span class="muted small num">HN ${esc(c.hn)} · ${esc(c.icd10 || '')} · ${range(c.careStart, c.careEnd)}${advOf(c, blockById(c.blockId)) ? ' · อ.' + esc(advOf(c, blockById(c.blockId))) : ''}</span></span></button>`;
      const badge = k === 'ordered' ? '<span class="badge warn">สั่งแล้ว</span>' : k === 'bad' ? `<span class="badge bad">ขาด ${c.missing.length}</span>` : '<span class="badge ok">ครบ</span>';
      return `<button class="crow ${k}" data-id="${c.caseId}"><span class="crow-b">
        <span class="crow-top">${c.hn ? `<span class="hn mono">HN ${esc(c.hn)}</span>` : '<span class="hn none">ไม่มี HN</span>'}${pt(c)}<span class="muted small num">${range(c.careStart, c.careEnd)}</span></span>
        <b class="crow-dx${c.diagnosis ? '' : ' none'}">${esc(c.diagnosis || 'ยังไม่มี Diagnosis')}</b>
        <span class="chips">${c.icd10 ? `<code class="mono pill">${esc(c.icd10)}</code>` : ''}${advTag(c, blockById(c.blockId))}${lbTags(c, blockById(c.blockId))}</span>
        ${k === 'bad' ? `<span class="miss"><i class="fas fa-triangle-exclamation"></i>ขาด: ${esc(c.missing.join(', '))}</span>` : ''}</span>${badge}</button>`;
    }
    function draw() {
      const b = blockById(bid);
      const all = d.cases.filter(c => c.blockId === bid).sort((a, x) => (x.careStart || '').localeCompare(a.careStart || ''));
      const cnt = { all: all.length }; FILTERS.slice(1).forEach(([k]) => { cnt[k] = all.filter(c => kind(c) === k).length; });
      const ql = q.toLowerCase();
      const cs = all.filter(c => (filt === 'all' || kind(c) === filt) && (!ql || [c.hn, c.diagnosis, c.icd10].some(v => String(v || '').toLowerCase().includes(ql))));
      const groups = [['bad', 'ต้องแก้ก่อนสั่ง'], ['ready', 'พร้อมสั่งกรอก'], ['ordered', 'สั่งแล้ว รอทีมงานกรอก'], ['filled', 'กรอกแล้ว']]
        .map(([k, t]) => [k, t, cs.filter(c => kind(c) === k)]).filter(g => g[2].length);
      if (!built) {
        built = true;
        app.innerHTML = `
        <section class="card blockhead">
          <select id="bsel" aria-label="เลือกบล็อก">${blocks.map(x => `<option value="${x.blockId}"${x.blockId === bid ? ' selected' : ''}>${esc(x.course)} ${esc(x.courseName)}${x.archived === '1' ? ' (เก็บแล้ว)' : ''}</option>`).join('')}</select>
          <div class="muted small" id="bmeta" style="margin-top:8px"></div>
          <label class="search"><i class="fas fa-magnifying-glass"></i><input id="q" placeholder="ค้นหา HN, Diagnosis, ICD-10" aria-label="ค้นหาเคส" autocomplete="off"></label>
        </section>
        <div class="filters" id="flt"></div><div id="clist"></div>`;
        $('#bsel').onchange = () => { bid = $('#bsel').value; filt = 'all'; history.replaceState(null, '', '?p=cases&block=' + bid); draw(); };
        $('#q').oninput = () => { q = $('#q').value; draw(); };
      }
      $('#bmeta').innerHTML = b ? `<i class="fas fa-calendar-days"></i> ${range(b.rotStart, b.rotEnd)} · <i class="fas fa-location-dot"></i> ${esc(optText(O.site, b.site))} <a href="#" data-edit="${b.blockId}" style="float:right">แก้บล็อก</a>` : '';
      $('#flt').innerHTML = FILTERS.map(([k, t]) => `<button class="chip${k === filt ? ' on' : ''}${k === 'bad' && cnt.bad ? ' warn' : ''}" data-f="${k}">${t} <b>${cnt[k]}</b></button>`).join('');
      $('#clist').innerHTML = groups.length ? groups.map(([k, t, list]) => `<div class="grp-h">${t} (${list.length})</div><div class="clist">${list.map(row).join('')}</div>`).join('')
          : `<div class="card empty"><div class="ic"><i class="fas fa-notes-medical"></i></div><b>${all.length ? 'ไม่พบเคสตามที่เลือก' : 'ยังไม่มีเคสในบล็อกนี้'}</b>${all.length ? '' : '<span class="small">ส่งรูป EMR ในแชท หรือกดเพิ่มเคส</span>'}</div>`;
      const ready = cnt.ready;
      $('#ordSum').innerHTML = ready ? `<b class="num">พร้อมสั่ง ${ready} เคส</b><span>ทีมงานกรอก SMART ให้ · ส่งสลิปในแชท</span>` : `<b>ยังไม่มีเคสพร้อมสั่ง</b><span>${cnt.bad ? 'เติมข้อมูลเคสที่ไม่ครบก่อน' : 'เพิ่มเคสหรือส่งรูป EMR'}</span>`;
      $('#ord').disabled = !ready;
    }
    if (!blocks.length) { app.innerHTML = '<div class="card empty"><div class="ic"><i class="fas fa-layer-group"></i></div><b>ยังไม่มีบล็อก</b><div class="btns"><button class="btn" id="mk">สร้างบล็อก</button></div></div>'; app.onclick = null; $('#mk').onclick = () => go('block'); return; }
    const bar = bottom(`<div class="ordbar-t" id="ordSum"></div><button class="btn sm ghost" id="add" aria-label="เพิ่มเคส"><i class="fas fa-plus"></i></button><button class="btn" id="ord"><i class="fas fa-paper-plane"></i> สั่งกรอก</button>`);
    bar.classList.add('ordbar');
    draw();
    app.onclick = e => {
      const f = e.target.closest('[data-f]'); if (f) { filt = f.dataset.f; return draw(); }
      const ed = e.target.closest('[data-edit]'); if (ed) { e.preventDefault(); return go('block', { id: ed.dataset.edit }); }
      const t = e.target.closest('[data-id]'); if (t) go('case', { id: t.dataset.id });
    };
    $('#add').onclick = () => go('case', { block: bid });
    $('#ord').onclick = () => go('order', { block: bid });
  };

  // ------------------------------------------------------------ สั่งกรอก + ชำระเงิน
  PAGES.order = async function (p) {
    await dash();
    if (p.o && !S.dash.orders.some(x => x.orderId === p.o)) await loadDash();
    if (p.o) return payView(p.o);
    if (p.block && !blockById(p.block)) await fetchDash();
    const d = S.dash;
    const blocks = activeBlocks().filter(b => d.cases.some(c => c.blockId === b.blockId && c.status === 'open'));
    if (!blocks.length) { app.onclick = null; app.innerHTML = '<div class="card empty"><div class="ic"><i class="fas fa-inbox"></i></div><b>ยังไม่มีเคสที่รอสั่งกรอก</b><span class="small">เพิ่มเคสก่อน แล้วค่อยกลับมาสั่ง</span></div>'; return; }
    let bid = blocks.some(b => b.blockId === p.block) ? p.block : blocks[0].blockId;
    const pay = S.me.pay;
    const smartHas = !!(S.me.smart && S.me.smart.has);
    app.onclick = null;
    let claimed = ((pay.promo || {}).promos || []).find(x => x.claimed) || null;
    app.innerHTML = `<div class="card"><label>เลือกบล็อก</label><select id="bsel">${blocks.map(b => `<option value="${b.blockId}"${b.blockId === bid ? ' selected' : ''}>${esc(b.course)} ${esc(b.courseName)}</option>`).join('')}</select><div id="sum"></div></div>
      <div class="card codebox" id="codeBox"></div>
      <div class="card" id="smartBox">${smartHas
        ? `<div class="between" style="align-items:center"><div><div class="muted small"><i class="fas fa-key"></i> บัญชี SMART ที่ใช้กรอก</div><b class="mono">${esc(S.me.smart.user)}</b></div><button class="btn sm light" data-acc="1">แก้ไข</button></div>`
        : `<div class="box warnbox" style="margin:0"><i class="fas fa-key"></i><div><b>ยังไม่ได้ใส่บัญชี SMART</b><div class="small">ใส่ครั้งเดียวในหน้า "ฉัน" แล้วสั่งกรอกได้ทุกบล็อก</div></div></div>
           <div class="btns"><button class="btn" data-acc="1">ใส่บัญชี SMART</button></div>`}</div>`;
    // ยอด / โปร / กฎรวมงาน คำนวณที่เซิร์ฟเวอร์ (API.orderQuote → orderPlan_ ตัวเดียวกับตอนสั่งจริง)
    let qseq = 0, codeOpen = false;
    function sum() {
      const b = blockById(bid);
      const open = d.cases.filter(c => c.blockId === bid && c.status === 'open');
      const ready = open.filter(c => !c.missing.length), notReady = open.filter(c => c.missing.length);
      $('#sum').innerHTML = `<div class="muted small" style="margin-top:6px">${range(b.rotStart, b.rotEnd)} · ${esc(optText(O.site, b.site))}</div>
        <div id="qbox">${ready.length ? '<div class="muted small qload"><i class="fas fa-circle-notch spin"></i> กำลังคำนวณยอด</div>' : ''}</div>
        ${ready.length ? `<div class="box warnbox chkbox"><i class="fas fa-triangle-exclamation"></i><div><b>เช็กรายละเอียดเคสก่อนยืนยัน</b><br><span class="small">ดู HN วันที่ Dx IPD/OPD และ log book / EPA ให้ถูกต้อง — ยืนยันแล้วจะแก้ไขเคสเองไม่ได้ (ต้องติดต่อทีมงาน) แตะเคสเพื่อแก้</span></div></div>` : ''}
        <div class="list-item"><b>${ready.length} เคสที่ครบ</b> จะถูกส่งกรอก<span id="qamt"></span>
          ${ready.length ? `<div class="olist">${ready.slice().sort((a, x) => (a.careStart || '').localeCompare(x.careStart || '')).map(c => `<a href="#" class="orow" data-case="${c.caseId}">
            <span class="orow-t"><span class="mono">HN ${esc(c.hn)}</span>${c.ptType === 'ผู้ป่วยนอก' ? '<span class="tag opd">OPD</span>' : '<span class="tag ipd">IPD</span>'}<span class="muted small num">${range(c.careStart, c.careEnd)}</span></span>
            <span class="orow-dx">${esc(c.diagnosis || '—')}${c.icd10 ? ` <code class="mono pill">${esc(c.icd10)}</code>` : ''}</span>
            <span class="small muted">log book ${lbOf(c, b) === '1' ? '✓' : '✗'} · EPA ${epaOf(c, b) === '1' ? '✓' : '✗'}${c.advisor || b.advisor ? ' · ' + esc(c.advisor || b.advisor) : ''}</span></a>`).join('')}</div>` : '<div class="muted small">—</div>'}</div>
        ${notReady.length ? `<div class="list-item"><span class="badge warn">ยังไม่ครบ ${notReady.length} เคส</span> <span class="muted small">— ไม่ถูกส่งรอบนี้</span>
          ${notReady.map(c => `<div class="miss">HN ${esc(c.hn)}: ขาด ${esc(c.missing.join(', '))}</div>`).join('')}</div>` : ''}`;
      $('#go').disabled = true;
      if (!ready.length) return;
      const my = ++qseq;
      api('orderQuote', { blockId: bid }).then(q => { if (my === qseq) drawQuote(q); })
        .catch(err => { if (my === qseq) $('#qbox').innerHTML = `<div class="box errbox"><i class="fas fa-circle-exclamation"></i><div>${esc(err.message)}</div></div>`; });
    }
    function drawQuote(q) {
      const bt = n => Number(n || 0).toLocaleString();
      let h = '';
      if (q.error) {
        const od = (q.error.match(/OD\d{6}-\d{4}/) || [])[0];
        h = `<div class="box warnbox"><i class="fas fa-ban"></i><div>${esc(q.error)}${od ? ` <a href="#" data-pay="${od}">ดูงาน</a>` : ''}</div></div>`;
      } else {
        const p = q.parent;
        if (q.afterFree) h += `<div class="box infobox"><i class="fas fa-gift"></i><div>${esc(q.afterFreeText || 'บล็อกนี้ใช้สิทธิ์กรอกฟรีไปแล้ว — เคสที่สั่งเพิ่มคิดราคาปกติ')}</div></div>`;
        if (q.mode === 'merge' && p) h += `<div class="box infobox"><i class="fas fa-layer-group"></i><div><b>รวมเป็นงานเดียวกัน</b><br>รวมเข้างาน ${esc(p.orderId)} ที่ยังไม่โอน → รวม ${p.caseCount + q.ready} เคส${q.amount ? ` ยอดใหม่ทั้งงาน ${bt(q.amount)} บาท` : ''}${q.parentPromo ? ` (ราคาตาม${esc(q.parentPromo)})` : ''}</div></div>`;
        if (q.mode === 'topup' && p) h += `<div class="box infobox"><i class="fas fa-layer-group"></i><div><b>รวมเป็นงานเดียวกัน</b><br>งาน ${esc(p.orderId)} ${esc(p.statusText)} — ${q.amount ? `โอนเพิ่ม ${bt(q.amount)} บาท แล้ว` : ''}ระบบรวมเคสเข้างานเดิมให้${q.parentPromo ? ` (ราคาตาม${esc(q.parentPromo)})` : ''}</div></div>`;
        if (q.promo) h += `<div class="promo-hit"><span class="ph-ic"><i class="fas fa-tags"></i></span><div><b>${esc(q.promo.name)}</b><span>${q.promo.free ? 'กรอกฟรีทั้งงาน ไม่ต้องโอน' : `${esc(q.promo.text || '')} · ลด ${bt(q.promo.discount)} บาท`}</span>
            ${q.promo.free && q.skipped ? `<span class="warn-t">ใช้สิทธิ์ฟรีได้ครั้งเดียว — อีก ${q.skipped} เคสที่ยังไม่ครบ ถ้าสั่งเพิ่มทีหลังคิดราคาปกติ</span>` : ''}</div></div>`;
        const other = (q.promos || []).filter(x => !q.promo || x.id !== q.promo.id);
        if (other.length) h += `<div class="promo-other">${other.map(x => `<div><i class="fas fa-tag"></i> <b>${esc(x.name)}</b> ${esc(x.text)}${x.why ? ` — <span class="muted">${esc(x.why)}</span>` : ' — <span class="muted">ใช้โปรที่คุ้มกว่าแล้ว</span>'}</div>`).join('')}</div>`;
      }
      $('#qbox').innerHTML = h;
      const amt = $('#qamt');
      if (amt && !q.error) amt.innerHTML = q.promo && q.promo.free ? ' · <b class="ok-t">ฟรี</b>' : q.amount ? ` · ${q.promo && q.promo.full > q.amount ? `<s class="muted">${bt(q.promo.full)}</s> ` : ''}<b>${bt(q.amount)} บาท</b>` : '';
      $('#go').disabled = !!q.error || !smartHas;
    }
    function drawCode() {
      const box = $('#codeBox');
      if (claimed) {
        box.innerHTML = `<div class="between" style="align-items:center"><div><div class="muted small"><i class="fas fa-ticket"></i> โค้ดส่วนลด</div><b>${esc(claimed.name)}</b> <span class="muted small">${esc(claimed.text || '')}</span></div><button class="btn sm ghost" data-uncode="1">เอาออก</button></div>`;
      } else if (!codeOpen) {
        box.innerHTML = `<button class="link" data-code-open="1"><i class="fas fa-ticket"></i> มีโค้ดส่วนลด?</button>`;
      } else {
        box.innerHTML = `<label style="margin-top:0">โค้ดส่วนลด</label><div class="row"><input id="codeIn" placeholder="เช่น SWU50" autocomplete="off" autocapitalize="characters" maxlength="20"><button class="btn sm" data-code="1" style="flex:0 0 auto">ใช้โค้ด</button></div>`;
        setTimeout(() => { const i = $('#codeIn'); if (i) i.focus(); }, 0);
      }
    }
    const setClaim = c => { claimed = c; const pr = S.me.pay.promo || (S.me.pay.promo = {}); pr.promos = (pr.promos || []).filter(x => !x.claimed).concat(c ? [Object.assign({ claimed: true }, c)] : []); saveCache(); drawCode(); sum(); };
    async function useCode(btn) {
      const v = ($('#codeIn').value || '').trim();
      if (!v) return $('#codeIn').focus();
      busy(btn, true);
      try { const r = await api('redeemCode', { code: v }); toast('ใช้โค้ดแล้ว'); setClaim(r.promo); }
      catch (err) { busy(btn, false); toast(err.message, true); }
    }
    $('#codeBox').onclick = async e => {
      if (e.target.closest('[data-code-open]')) { codeOpen = true; return drawCode(); }
      const u = e.target.closest('[data-code]'); if (u) return useCode(u);
      if (e.target.closest('[data-uncode]')) { try { await api('redeemCode', { code: '' }); setClaim(null); } catch (err) { toast(err.message, true); } }
    };
    $('#codeBox').onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'codeIn') { e.preventDefault(); useCode($('#codeBox [data-code]')); } };
    bottom(`<button class="btn wine" id="go">ยืนยันสั่งกรอก</button>`);
    drawCode();
    sum();
    $('#bsel').onchange = () => { bid = $('#bsel').value; sum(); };
    $('#sum').onclick = e => {
      const t = e.target.closest('[data-pay]'); if (t) { e.preventDefault(); return go('order', { o: t.dataset.pay }); }
      const k = e.target.closest('[data-case]'); if (k) { e.preventDefault(); go('case', { id: k.dataset.case }); }
    };
    $('#smartBox').onclick = e => { if (e.target.closest('[data-acc]')) go('register', { smart: 1, back: 'order', block: bid }); };
    $('#go').onclick = async e => {
      if (!smartHas) return go('register', { smart: 1, back: 'order', block: bid });
      if (!confirm('ตรวจรายละเอียดเคสถูกต้องแล้วใช่ไหม?\n(HN วันที่ Dx IPD/OPD log book / EPA)\n\nยืนยันแล้วจะแก้ไขเคสเองไม่ได้')) return;
      busy(e.target, true);
      try {
        const r = await api('createOrder', { blockId: bid });
        const ids = String(r.order.caseIds || '').split(',');
        patchDash(d => { const row = Object.assign({ statusText: ST_TH[r.order.status] || r.order.status }, r.order, { promo: r.promoId != null ? r.promoId : r.order.promo }); if (d.orders.some(o => o.orderId === row.orderId)) upsert(d.orders, 'orderId', row); else d.orders.unshift(row); d.cases.forEach(c => { if (ids.indexOf(c.caseId) >= 0) { c.status = 'ordered'; c.orderId = r.order.orderId; } }); });
        if (r.promoId && claimed && r.promoId === claimed.id && S.me.pay.promo) { S.me.pay.promo.promos = (S.me.pay.promo.promos || []).filter(x => !x.claimed); saveCache(); }
        toast(r.mode === 'merge' || r.mode === 'added' ? 'รวมเข้างานเดิมแล้ว' : r.mode === 'topup' ? 'สร้างงานจ่ายเพิ่มแล้ว' : 'สร้างงานแล้ว'); go('order', { o: r.order.orderId }, true);
      } catch (err) {
        if (/^NOSMART:/.test(err.message)) { S.me.smart = { has: false, user: '' }; saveCache(); toast(err.message.slice(8), true); return go('register', { smart: 1, back: 'order', block: bid }); }
        toast(err.message, true); busy(e.target, false);
      }
    };
  };

  async function payView(orderId) {
    const o = S.dash.orders.find(x => x.orderId === orderId);
    if (!o) throw new Error('ไม่พบงาน');
    const b = blockById(o.blockId) || {};
    const pay = S.me.pay, amt = Number(o.amount);
    // QR รูปเดียวกับที่ส่งในแชท LINE (qr-pay.png) — กดค้างบันทึกรูปไปสแกนในแอปธนาคารได้
    const qr = o.status === 'pending_slip' ? `<div class="qr-img"><img src="qr-pay.png?v=1" alt="QR ชำระเงิน StupidMED" loading="eager"></div>` : '';
    app.onclick = null;
    app.innerHTML = `<div class="card"><div class="between"><div><b class="mono" style="color:var(--navy);font-size:14px">${esc(o.orderId)}</b><div class="muted">${esc(b.course || '')} ${esc(b.courseName || '')} · ${o.caseCount} เคส</div></div>
      <span class="badge ${STATUS_BADGE[o.status] || ''}">${esc(o.statusText)}</span></div>
      ${o.note ? `<div class="box warnbox"><i class="fas fa-circle-exclamation"></i><div>${esc(o.note)}</div></div>` : ''}</div>
      ${o.status === 'pending_slip' ? `
        <div class="card">
          <div style="text-align:center">${amt ? `<div class="muted">ยอดชำระ</div><div class="big">${amt.toLocaleString()} บาท</div>` : '<div class="muted">โอนตามยอดที่ตกลงกับทีมงาน</div>'}</div>
          ${qr || '<div class="box warnbox"><i class="fas fa-circle-exclamation"></i><div>ยังไม่ได้ตั้งค่าบัญชีรับเงิน ติดต่อทีมงาน</div></div>'}
          ${pay.note ? `<div class="box infobox"><i class="fas fa-circle-info"></i><div>${esc(pay.note)}</div></div>` : ''}
          <div class="box infobox"><i class="fas fa-receipt"></i><div><b>ขั้นต่อไป</b><ol class="steps"><li>กดค้างที่รูป QR เพื่อบันทึก (หรือแคปหน้าจอ)</li><li>สแกนในแอปธนาคาร / TrueMoney แล้วโอนตามยอดด้านบน</li><li><b>ส่งรูปสลิปในแชท LINE นี้</b> ระบบผูกสลิปกับงานให้เอง</li></ol></div></div>
        </div>` : ''}
      ${o.status === 'slip_review' ? '<div class="box infobox"><i class="fas fa-hourglass-half"></i><div>ได้รับสลิปแล้ว รอทีมงานตรวจ จะแจ้งในแชทครับ</div></div>' : ''}
      ${o.status === 'paid' || o.status === 'in_progress' ? '<div class="box okbox"><i class="fas fa-circle-check"></i><div>ชำระเงินแล้ว งานอยู่ในคิวกรอก</div></div>' : ''}
      ${o.status === 'pending_slip' ? '<button class="btn danger block" id="cancel"><i class="fas fa-ban"></i> ยกเลิกงานนี้</button>' : ''}`;
    const inLine = window.liff && liff.isInClient && liff.isInClient();
    if (o.status === 'pending_slip' || o.status === 'slip_review') {
      bottom(`<button class="btn" id="chat">${inLine ? 'กลับไปแชทเพื่อส่งสลิป' : 'กลับหน้าแรก'}</button>`);
      $('#chat').onclick = () => { if (inLine) liff.closeWindow(); else go('home'); };
    }
    if ($('#cancel')) $('#cancel').onclick = async () => {
      if (!confirm('ยกเลิกงาน ' + o.orderId + ' ? เคสจะกลับไปอยู่ในรายการ')) return;
      try {
        await api('cancelOrder', { orderId: o.orderId });
        patchDash(d => { const x = d.orders.find(y => y.orderId === o.orderId); if (x) { x.status = 'cancelled'; x.statusText = ST_TH.cancelled; } d.cases.forEach(c => { if (c.orderId === o.orderId) { c.status = 'open'; c.orderId = ''; } }); });
        toast('ยกเลิกแล้ว'); go('home', {}, true);
      } catch (err) { toast(err.message, true); }
    };
  }

  // ------------------------------------------------------------ Admin
  const ADMIN_FILTERS = [['active', 'งานค้าง'], ['slip_review', 'รอตรวจสลิป'], ['paid', 'รอเริ่มกรอก'], ['in_progress', 'กำลังกรอก'], ['done', 'เสร็จแล้ว'], ['', 'ทั้งหมด']];
  PAGES.admin = async function (p) {
    if (p.o) return adminOrder(p.o);
    if (p.u && p.ec) return adminCaseEdit(p.u, p.ec);
    if (p.u) return adminUser(p.u);
    if (p.t === 'users') return adminUsers(p);
    if (p.t === 'stats') return adminStats(p);
    if (p.t === 'settings') return adminSettings();
    if (p.t === 'promos') return p.id ? adminPromoEdit(p.id, p.tpl) : adminPromos();
    const f = p.f == null ? 'active' : p.f;
    const key = 'L:' + f, seq = viewSeq;
    if (AC[key]) {   // แสดงรายการเดิมทันที แล้วดึงใหม่เบื้องหลัง
      drawAdminList(f, AC[key]);
      api('adminOrders', { status: f }).then(l => { const ch = JSON.stringify(l) !== JSON.stringify(AC[key]); AC[key] = l; if (ch && seq === viewSeq) drawAdminList(f, l); }).catch(() => {});
      return;
    }
    AC[key] = await api('adminOrders', { status: f });
    if (seq === viewSeq) drawAdminList(f, AC[key]);
  };
  const AC = {};   // แคชหน้า admin (ในหน่วยความจำเท่านั้น ไม่เก็บลงเครื่อง)
  function drawAdminList(f, list0) {
    const list = list0.slice();
    const inLine = window.liff && liff.isInClient && liff.isInClient();
    const order = { slip_review: 0, paid: 1, in_progress: 2, pending_slip: 3 };
    if (f === 'active') list.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
    const act = AC['L:active'] || (f === 'active' ? list0 : null);
    const n = st => act ? act.filter(o => o.status === st).length : '—';
    const kpi = (cls, ic, label, v, sub) => `<div class="kpi"><div class="kpi-h"><span class="kpi-ic ${cls}"><i class="fas fa-${ic}"></i></span>${label}</div><b class="${cls}">${v}</b><span>${sub}</span></div>`;
    const todo = act ? [
      ...act.filter(o => o.status === 'slip_review').map(o => ({ cls: 'red', t: `ตรวจสลิป ${esc(o.orderId)}`, sub: `${withLine(o.userName, o.lineName)} · ${Number(o.amount) || 0} บาท`, tag: 'สลิป', o: o.orderId })),
      ...act.filter(o => o.status === 'paid' && !o.assignee).map(o => ({ cls: 'amber', t: `รับงาน ${esc(o.orderId)}`, sub: `${esc(o.course)} · ${o.caseCount} เคส · ยังไม่มีคนรับ`, tag: 'รอรับ', o: o.orderId })),
    ] : [];
    const actBtn = o => o.status === 'slip_review' ? '<span class="tag purple">ตรวจสลิป</span>' : o.status === 'paid' ? '<span class="tag blue">รับงาน</span>' : o.status === 'in_progress' ? '<span class="tag ok">CSV</span>' : '<span class="tag gray">ดู</span>';
    app.innerHTML = `
      ${adminTabs('orders')}
      ${inLine ? `<div class="box infobox"><i class="fas fa-desktop"></i><div>ดาวน์โหลด CSV สะดวกกว่าบนคอม <a href="#" id="ext">เปิดในเบราว์เซอร์</a></div></div>` : ''}
      <section class="kpis four">
        ${kpi('red', 'receipt', 'สลิปรอตรวจ', n('slip_review'), 'รอแอดมินดู')}
        ${kpi('blue', 'hand', 'รอรับงาน', n('paid'), 'ชำระแล้ว')}
        ${kpi('amber', 'clock', 'กำลังกรอก', n('in_progress'), 'มีคนรับแล้ว')}
        ${kpi('navy', 'notes-medical', 'เคสในคิว', act ? act.filter(o => o.status !== 'pending_slip').reduce((s, o) => s + (Number(o.caseCount) || 0), 0) : '—', 'ยังไม่เสร็จ')}
      </section>
      ${todo.length ? `<section class="card flush"><div class="sec-h pad"><h3>ต้องทำตอนนี้ <span class="count">${todo.length}</span></h3></div>
        ${todo.map(x => `<button class="todo ${x.cls}" data-o="${esc(x.o)}"><span class="todo-t"><b>${x.t}</b><span>${x.sub}</span></span><span class="todo-tag">${x.tag}</span><i class="fas fa-chevron-right chev"></i></button>`).join('')}</section>` : ''}
      <div class="sec-h outside"><h3>คิวงานสั่งกรอก</h3></div>
      <div class="filters">${ADMIN_FILTERS.map(([k, t]) => `<button class="chip${k === f ? ' on' : ''}" data-f="${k}">${t}</button>`).join('')}</div>
      ${list.length ? `<div class="card flush"><table class="otable"><thead><tr><th>งาน</th><th>ผู้ใช้</th><th>วิชา</th><th>เคส</th><th>ยอด</th><th>สถานะ</th><th></th></tr></thead><tbody>
        ${list.map(o => `<tr class="${o.status === 'slip_review' ? 'hl' : ''}" data-o="${esc(o.orderId)}" tabindex="0">
          <td data-l="งาน"><b class="mono">${esc(o.orderId)}</b><div class="muted small num"><i class="fas fa-inbox"></i> เข้า ${esc(beT(o.createdAt) || '—')}</div>${o.claimedAt ? `<div class="muted small num"><i class="fas fa-hand"></i> รับ ${esc(beT(o.claimedAt))}</div>` : ''}</td>
          <td data-l="ผู้ใช้"><b>${esc(o.userName)}</b>${lineTag(o.lineName, o.userName)} <span class="muted small">ปี ${esc(o.year)}${o.rotation ? ' · ' + esc(o.rotation) : ''}</span>${o.assignee ? `<div class="muted small"><i class="fas fa-user-check"></i> ${esc(o.assignee)}</div>` : ''}</td>
          <td data-l="วิชา">${esc(o.course)} <span class="muted small">${esc(o.courseName)}</span></td>
          <td data-l="เคส" class="num">${o.caseCount}</td><td data-l="ยอด" class="num">${o.waived === '1' ? 'ฟรี' : (Number(o.amount) || 0) + ' บาท'}</td>
          <td data-l="สถานะ"><span class="badge ${STATUS_BADGE[o.status] || ''}">${esc(o.statusText)}</span></td>
          <td class="octa">${actBtn(o)}<i class="fas fa-chevron-right chev"></i></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="card empty"><div class="ic"><i class="fas fa-mug-hot"></i></div><b>ไม่มีงาน</b></div>'}`;
    app.onclick = e => {
      const tb = e.target.closest('[data-atab]'); if (tb) return atabGo(tb.dataset.atab);
      const c = e.target.closest('[data-f]'); if (c) return go('admin', { f: c.dataset.f }, true);
      const t = e.target.closest('[data-o]'); if (t) return go('admin', { o: t.dataset.o });
      if (e.target.id === 'ext') { e.preventDefault(); liff.openWindow({ url: location.href, external: true }); }
    };
    app.onkeydown = e => { const t = e.target.closest && e.target.closest('tr[data-o]'); if (t && e.key === 'Enter') go('admin', { o: t.dataset.o }); };
    if (!AC['L:active'] && f !== 'active') api('adminOrders', { status: 'active' }).then(l => { AC['L:active'] = l; if (params().p === 'admin' && !params().o && (params().f ?? 'active') === f) drawAdminList(f, AC['L:' + f] || list0); }).catch(() => {});
  }

  function adminTabs(on) {
    const t = (k, ic, label) => `<button class="chip${k === on ? ' on' : ''}" data-atab="${k}"><i class="fas fa-${ic}"></i> ${label}</button>`;
    return `<div class="filters" style="margin-bottom:12px">${t('orders', 'list-check', 'คิวงาน')}${t('stats', 'chart-column', 'ภาพรวม')}${t('promos', 'tags', 'โปร')}${t('users', 'users', 'ผู้ใช้ทั้งหมด')}${t('settings', 'gear', 'ตั้งค่า')}</div>`;
  }
  const atabGo = k => go('admin', k === 'orders' ? {} : { t: k }, true);

  const initial = n => esc(String(n || '?').trim().charAt(0).toUpperCase());
  // ชื่อ LINE ต่อท้ายชื่อจริง (ไม่ซ้ำถ้าเหมือนกัน) — Pai 5 ธ.ค.
  const lineTag = (ln, real) => ln && ln !== real ? ` <span class="muted small"><i class="fab fa-line"></i> ${esc(ln)}</span>` : '';
  const withLine = (real, ln) => esc(real) + (ln && ln !== real ? ' (' + esc(ln) + ')' : '');
  const ptShort = c => c.ptType === 'ผู้ป่วยนอก' ? 'OPD' : c.ptType === 'ผู้ป่วยใน' ? 'IPD' : 'ไม่ระบุ';
  const ptCls = c => c.ptType === 'ผู้ป่วยนอก' ? 'opd' : c.ptType === 'ผู้ป่วยใน' ? 'ipd' : 'gray';   // IPD ชมพู / OPD ฟ้า (Pai 1 ธ.ค.)

  async function adminUsers(p) {
    const seq = viewSeq;
    const draw = list => {
      if (seq !== viewSeq) return;
      const q = (p.q || '').toLowerCase();
      const rows = list.filter(u => !q || (u.name + ' ' + u.displayName + ' ' + u.studentId).toLowerCase().indexOf(q) >= 0);
      const stat = (ic, n, label) => `<span class="ustat-i"><i class="fas fa-${ic}"></i><b>${n}</b> ${label}</span>`;
      app.innerHTML = `${adminTabs('users')}
        <label class="search"><i class="fas fa-magnifying-glass"></i><input id="uq" placeholder="ค้นหาชื่อ / รหัสนิสิต" value="${esc(p.q || '')}" autocomplete="off"></label>
        <div class="muted small" style="margin:10px 2px 8px">ผู้ใช้ ${rows.length} คน</div>
        ${rows.length ? `<div class="card flush">${rows.map(u => `
          <button class="urow-btn" data-u="${esc(u.userId)}">
            <span class="uav">${initial(u.name)}</span>
            <span class="ubody">
              <span class="uname"><b>${esc(u.name)}</b>${lineTag(u.displayName, u.name)}${u.live ? `<span class="tag purple">งานค้าง ${u.live}</span>` : ''}</span>
              <span class="muted small">ปี ${esc(u.year || '—')}${u.rotation ? ' · กลุ่ม ' + esc(u.rotation) : ''} · รหัส ${esc(u.studentId || '—')}</span>
              <span class="ustats">${stat('layer-group', u.blocks, 'บล็อก')}${stat('notes-medical', u.cases, 'เคส')}${stat('receipt', u.orders, 'งาน')}</span>
            </span>
            <i class="fas fa-chevron-right chev"></i>
          </button>`).join('')}</div>`
          : '<div class="card empty"><div class="ic"><i class="fas fa-user-slash"></i></div><b>ไม่พบผู้ใช้</b></div>'}`;
      const inp = $('#uq');
      inp.oninput = () => { history.replaceState(null, '', location.pathname + '?' + new URLSearchParams({ p: 'admin', t: 'users', q: inp.value })); p.q = inp.value; const pos = inp.selectionStart; draw(list); const n = $('#uq'); n.focus(); n.setSelectionRange(pos, pos); };
      app.onclick = e => {
        const tb = e.target.closest('[data-atab]'); if (tb) return atabGo(tb.dataset.atab);
        const r = e.target.closest('[data-u]'); if (r) return go('admin', { u: r.dataset.u });
      };
    };
    if (AC.users) { draw(AC.users); api('adminUsers').then(l => { const ch = JSON.stringify(l) !== JSON.stringify(AC.users); AC.users = l; if (ch) draw(l); }).catch(() => {}); return; }
    AC.users = await api('adminUsers');
    draw(AC.users);
  }

  // ------------------------------------------------------------ admin: ภาพรวม (แดชบอร์ดสถิติ)
  // ข้อมูลดิบจาก adminStats (Admin.gs) — คำนวณในเครื่อง เปลี่ยนเดือนได้ทันที
  const MON_TH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const ym = iso => String(iso || '').slice(0, 7);
  const ymAdd = (m, k) => { let [y, mo] = m.split('-').map(Number); mo += k; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return y + '-' + String(mo).padStart(2, '0'); };
  const ymLabel = (m, short) => { const [y, mo] = m.split('-').map(Number); return short ? `${TH_M[mo - 1]} ${String(y + 543).slice(2)}` : `${MON_TH[mo - 1]} ${y + 543}`; };
  const baht = n => Math.round(n || 0).toLocaleString('th-TH');
  const pct = (a, b) => b ? Math.round(a / b * 100) : null;
  const PAID_ST = ['paid', 'in_progress', 'done'];   // ชำระแล้ว (รวมงานฟรี) — ไม่นับ merged เพราะยอดรวมเข้างานแม่แล้ว
  const sum = (arr, f) => arr.reduce((s, x) => s + (f(x) || 0), 0);
  let statNF = 'all';   // ตัวกรองรายการ "ยังไม่เคยจ่าย"

  /** ป้าย % เทียบเดือนก่อน */
  function delta(a, b) {
    if (!b) return a ? '<span class="delta up">ใหม่</span>' : '<span class="delta">—</span>';
    const p = Math.round((a - b) / b * 100);
    return `<span class="delta ${p > 0 ? 'up' : p < 0 ? 'down' : ''}">${p ? `<i class="fas fa-arrow-${p > 0 ? 'up' : 'down'}"></i>` : ''}${Math.abs(p)}%</span>`;
  }
  /** กราฟแท่ง (SVG) — rows: [{m, label, v, v2, on}]; v2 = ส่วนซ้อนด้านบน (ส่วนลด) */
  function barSvg(rows, fmt) {
    const W = 360, H = 176, T = 22, B = 24, ih = H - T - B;
    const max = Math.max(1, ...rows.map(r => r.v + (r.v2 || 0)));
    const bw = W / rows.length;
    const g = rows.map((r, i) => {
      const x = i * bw + bw * 0.2, w = bw * 0.6;
      const h1 = r.v / max * ih, h2 = (r.v2 || 0) / max * ih;
      const y1 = T + ih - h1, y2 = y1 - h2, tot = r.v + (r.v2 || 0);
      return `<g class="${r.on ? 'on' : ''}" data-m="${r.m}"><title>${esc(r.label)}: ${fmt(r.v)}${r.v2 ? ' + ส่วนลด ' + fmt(r.v2) : ''}</title>
        <rect x="${i * bw}" y="0" width="${bw}" height="${H}" fill="transparent"/>
        ${h1 ? `<rect class="b1" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${w.toFixed(1)}" height="${h1.toFixed(1)}" rx="3"/>` : ''}
        ${h2 ? `<rect class="b2" x="${x.toFixed(1)}" y="${y2.toFixed(1)}" width="${w.toFixed(1)}" height="${h2.toFixed(1)}" rx="3"/>` : ''}
        <text class="v" x="${(x + w / 2).toFixed(1)}" y="${(y2 - 6).toFixed(1)}" text-anchor="middle">${tot ? fmt(tot) : ''}</text>
        <text x="${(x + w / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(r.label)}</text></g>`;
    }).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img"><line class="base" x1="0" x2="${W}" y1="${T + ih + .5}" y2="${T + ih + .5}"/>${g}</svg>`;
  }

  async function adminStats(p) {
    const seq = viewSeq;
    const draw = d => { if (seq === viewSeq) drawStats(d, p); };
    if (AC.stats) { draw(AC.stats); api('adminStats').then(d => { const ch = JSON.stringify(d) !== JSON.stringify(AC.stats); AC.stats = d; if (ch) draw(d); }).catch(() => {}); return; }
    AC.stats = await api('adminStats');
    draw(AC.stats);
  }

  function drawStats(d, p) {
    const cur = ym(d.today);
    let m = /^\d{4}-\d{2}$/.test(p.m || '') ? p.m : cur;
    if (m > cur) m = cur;
    const prev = ymAdd(m, -1);
    const listPrice = n => Math.max(d.price.min, n * d.price.perCase);
    const isFreeP = id => !!id && ((d.promos || {})[id] || { t: id === 'free1' ? 'free' : '' }).t === 'free';
    const paid = d.orders.filter(o => PAID_ST.indexOf(o.s) >= 0);
    const payM = o => ym(o.pa || o.c);
    const disc = o => Math.max(0, listPrice(o.n) - o.a);
    const inMonth = mm => paid.filter(o => payM(o) === mm);
    const pm = inMonth(m), pp = inMonth(prev);

    // ---- ผู้ใช้
    const newOf = mm => d.users.filter(u => ym(u.c) === mm).length;
    const newM = newOf(m), newP = newOf(prev);
    const before = d.users.filter(u => ym(u.c) && ym(u.c) < m).length;
    const totalEnd = d.users.filter(u => !ym(u.c) || ym(u.c) <= m).length;
    const growth = pct(newM, before);

    // ---- รายได้ / ส่วนลด
    const incM = sum(pm, o => o.a), incP = sum(pp, o => o.a), incAll = sum(paid, o => o.a);
    const discM = sum(pm, disc), discP = sum(pp, disc);
    const freeM = pm.filter(o => isFreeP(o.p)), promoM = pm.filter(o => o.p);
    const waivedM = pm.filter(o => o.w && !o.p);   // ทีมงานให้ฟรี (ไม่คิดเงิน) — เซิร์ฟเวอร์ส่ง a = 0 มาแล้ว
    const discFreeM = sum(promoM, disc), discWaivedM = sum(waivedM, disc), discOtherM = discM - discFreeM - discWaivedM;
    const casesM = sum(pm, o => o.n);
    const paidJobsM = pm.filter(o => o.a > 0);
    const aov = paidJobsM.length ? incM / paidJobsM.length : 0;
    const owe = d.orders.filter(o => o.s === 'pending_slip' || o.s === 'slip_review');
    const oweAmt = sum(owe, o => o.a);

    // ---- การใช้ซ้ำ (นับถึงสิ้นเดือนที่เลือก)
    const upto = paid.filter(o => payM(o) <= m);
    const by = {};
    upto.forEach(o => { (by[o.u] = by[o.u] || []).push(o); });
    const buyers = Object.keys(by);
    const n1 = buyers.filter(id => by[id].length === 1).length, n2 = buyers.filter(id => by[id].length === 2).length, n3 = buyers.filter(id => by[id].length >= 3).length;
    const rep = n2 + n3, repRate = pct(rep, buyers.length);
    const buyersM = [...new Set(pm.map(o => o.u))];
    const backM = buyersM.filter(id => by[id].some(o => payM(o) < m)).length;
    const freeUsers = buyers.filter(id => by[id].some(o => isFreeP(o.p)));
    const conv = freeUsers.filter(id => by[id].some(o => !isFreeP(o.p) && o.a > 0)).length;

    // ---- ผู้ใช้ที่ยังไม่เคยจ่าย (สถานะปัจจุบัน)
    const everPaid = new Set(paid.filter(o => o.a > 0).map(o => o.u));
    const usedFree = new Set(paid.filter(o => isFreeP(o.p)).map(o => o.u));
    const pendingU = new Set(owe.map(o => o.u));
    const never = d.users.filter(u => !everPaid.has(u.id))
      .map(u => Object.assign({}, u, { kind: pendingU.has(u.id) ? 'pending' : usedFree.has(u.id) ? 'free' : 'none' }))
      .sort((a, b) => (b.c || '').localeCompare(a.c || ''));
    const KIND = { none: ['ยังไม่เคยสั่ง', 'gray'], free: ['ใช้แต่โปรฟรี', 'blue'], pending: ['ค้างชำระ', 'amber'] };
    const nk = k => never.filter(u => u.kind === k).length;
    if (statNF !== 'all' && !KIND[statNF]) statNF = 'all';
    const nevShow = never.filter(u => statNF === 'all' || u.kind === statNF);

    // ---- กราฟ 6 เดือน
    const months = [-5, -4, -3, -2, -1, 0].map(k => ymAdd(m, k));
    const incRows = months.map(mm => { const os = inMonth(mm); return { m: mm, label: ymLabel(mm, true).split(' ')[0], v: sum(os, o => o.a), v2: sum(os, disc), on: mm === m }; });
    const userRows = months.map(mm => ({ m: mm, label: ymLabel(mm, true).split(' ')[0], v: newOf(mm), on: mm === m }));
    const kfmt = n => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'k' : baht(n);

    // ---- ชั้นปี / rotation
    const yrs = ['4', '5', '6'].map(y => {
      const us = d.users.filter(u => u.y === y);
      const groups = (d.rotGroups[y] || []).map(g => [g, us.filter(u => u.r === g).length]);
      const none = us.filter(u => !u.r || (d.rotGroups[y] || []).indexOf(u.r) < 0).length;
      return { y, n: us.length, groups, none };
    });

    const kpi = (cls, ic, label, v, sub) => `<div class="kpi"><div class="kpi-h"><span class="kpi-ic ${cls}"><i class="fas fa-${ic}"></i></span>${label}</div><b class="${cls}">${v}</b><span>${sub}</span></div>`;
    const leg = (c, t, n) => `<div><span class="dot" style="background:${c}"></span><span>${t}</span><b>${n}</b></div>`;
    const seg = (n, c) => n ? `<span style="flex:${n};background:${c}"></span>` : '';
    const noPrice = !d.price.perCase && !d.price.min;

    app.innerHTML = `${adminTabs('stats')}
      <div class="mnav">
        <button data-m="${prev}" aria-label="เดือนก่อน"><i class="fas fa-chevron-left"></i></button>
        <b>${ymLabel(m)}</b>
        <button data-m="${ymAdd(m, 1)}" aria-label="เดือนถัดไป"${m >= cur ? ' disabled' : ''}><i class="fas fa-chevron-right"></i></button>
        ${m !== cur ? `<button class="link" data-m="${cur}">กลับเดือนนี้</button>` : `<span class="muted small mnav-r">ข้อมูลถึง ${be(d.today)}</span>`}
      </div>
      ${noPrice ? '<div class="box infobox"><i class="fas fa-circle-info"></i><div>ยังไม่ได้ตั้งราคา (Settings: pricePerCase / minPrice) — รายได้และส่วนลดจะเป็น 0 จนกว่าจะตั้ง</div></div>' : ''}

      <section class="hero stat-hero">
        <div class="hero-top"><span>รายได้สุทธิ · ${ymLabel(m)}</span>${delta(incM, incP)}</div>
        <div class="sh-big">฿${baht(incM)}</div>
        <div class="hero-sub">${ymLabel(prev, true)} ฿${baht(incP)} · รวมทั้งหมด ฿${baht(incAll)}</div>
        <div class="sh-grid">
          <div><b>${pm.length}</b><span>งานที่ชำระ${freeM.length ? ` (ฟรี ${freeM.length})` : ''}</span></div>
          <div><b>${casesM}</b><span>เคสที่สั่งกรอก</span></div>
          <div><b>฿${baht(aov)}</b><span>เฉลี่ยต่องานที่จ่าย</span></div>
          <div><b>฿${baht(discM)}</b><span>ส่วนลดที่ให้</span></div>
        </div>
      </section>

      <section class="kpis four">
        ${kpi('navy', 'user-plus', 'ผู้ใช้ใหม่', newM, `${delta(newM, newP)} เทียบ ${ymLabel(prev, true)} (${newP})`)}
        ${kpi('blue', 'arrow-trend-up', 'ฐานผู้ใช้โต', growth == null ? '—' : '+' + growth + '%', `รวม ${totalEnd} คน ณ สิ้นเดือน`)}
        ${kpi('amber', 'rotate', 'อัตราการใช้ซ้ำ', repRate == null ? '—' : repRate + '%', `${rep} จาก ${buyers.length} คน สั่ง ≥ 2 งาน`)}
        ${kpi('red', 'user-clock', 'ยังไม่เคยจ่าย', never.length, `${pct(never.length, d.users.length) ?? 0}% ของผู้ใช้ทั้งหมด`)}
      </section>

      <div class="grid2">
        <section class="card">
          <div class="sec-h"><h3>รายได้ 6 เดือน</h3><span class="muted small">แตะแท่งเพื่อดูเดือนนั้น</span></div>
          ${barSvg(incRows, kfmt)}
          <div class="legend one">${leg('var(--blue)', 'รายได้สุทธิ', '฿' + baht(sum(incRows, r => r.v)))}${leg('var(--orange)', 'ส่วนลด', '฿' + baht(sum(incRows, r => r.v2)))}</div>
        </section>
        <section class="card">
          <div class="sec-h"><h3>ผู้ใช้ใหม่ 6 เดือน</h3><span class="muted small">${sum(userRows, r => r.v)} คน</span></div>
          ${barSvg(userRows, n => String(n))}
          <div class="kv"><span>เคสที่ผู้ใช้บันทึกเดือนนี้</span><b>${d.caseMon[m] || 0}</b></div>
        </section>

        <section class="card">
          <div class="sec-h"><h3>การใช้ซ้ำ</h3><span class="muted small">ถึงสิ้น${ymLabel(m, true)}</span></div>
          <div class="big-n">${repRate == null ? '—' : repRate + '%'}</div>
          <div class="muted small" style="margin-bottom:12px">ของผู้ที่เคยสั่งงาน (${buyers.length} คน) กลับมาสั่งงานที่ 2 ขึ้นไป</div>
          ${buyers.length ? `<div class="stack">${seg(n1, 'var(--track)')}${seg(n2, '#74e6ca')}${seg(n3, 'var(--blue)')}</div>
          <div class="legend">${leg('var(--line-strong)', 'สั่ง 1 งาน', n1)}${leg('#74e6ca', 'สั่ง 2 งาน', n2)}${leg('var(--blue)', 'สั่ง 3 งานขึ้นไป', n3)}</div>` : '<div class="muted small">ยังไม่มีงานที่ชำระ</div>'}
          <div class="kv" style="margin-top:10px"><span>ลูกค้าเก่ากลับมาสั่งเดือนนี้</span><b>${backM} / ${buyersM.length} คน</b></div>
          <div class="kv"><span>ใช้โปรฟรีแล้วจ่ายต่อ</span><b>${conv} / ${freeUsers.length} คน${freeUsers.length ? ` · ${pct(conv, freeUsers.length)}%` : ''}</b></div>
        </section>

        <section class="card">
          <div class="sec-h"><h3>รายได้ & ส่วนลด</h3><span class="muted small">${ymLabel(m, true)}</span></div>
          <div class="kv"><span>มูลค่าเต็ม (ราคาปกติ)</span><b>฿${baht(incM + discM)}</b></div>
          <div class="kv"><span>ส่วนลดจากโปรโมชั่น <span class="tag blue">${promoM.length} งาน</span></span><button class="link" data-atab="promos" style="margin-left:6px">จัดการโปร</button><b class="neg">−฿${baht(discFreeM)}</b></div>
          ${waivedM.length ? `<div class="kv"><span>ทีมงานให้ฟรี (ไม่คิดเงิน) <span class="tag gray">${waivedM.length} งาน</span></span><b class="neg">−฿${baht(discWaivedM)}</b></div>` : ''}
          <div class="kv"><span>ส่วนลดอื่น ๆ</span><b class="neg">−฿${baht(discOtherM)}</b></div>
          <div class="kv total"><span>รายได้สุทธิ</span><b>฿${baht(incM)}</b></div>
          <div class="kv"><span>ส่วนลดเทียบ ${ymLabel(prev, true)}</span><b>฿${baht(discP)} ${delta(discM, discP)}</b></div>
          <div class="kv"><span>ยอดค้างชำระตอนนี้ <span class="tag amber">${owe.length} งาน</span></span><b>฿${baht(oweAmt)}</b></div>
          <div class="hint">ส่วนลด = ราคาตามจำนวนเคส (ราคาปัจจุบัน ${d.price.perCase} บาท/เคส${d.price.min ? `, ขั้นต่ำ ${d.price.min}` : ''}) − ยอดที่เก็บจริง</div>
        </section>
      </div>

      <section class="card flush">
        <div class="sec-h pad"><h3>ผู้ใช้ที่ยังไม่เคยจ่าย <span class="count">${never.length}</span></h3></div>
        <div class="filters pad-x">${[['all', 'ทั้งหมด', never.length], ['none', KIND.none[0], nk('none')], ['free', KIND.free[0], nk('free')], ['pending', KIND.pending[0], nk('pending')]]
          .map(([k, t, n]) => `<button class="chip${statNF === k ? ' on' : ''}" data-nf="${k}">${t} <b>${n}</b></button>`).join('')}</div>
        ${nevShow.length ? nevShow.slice(0, 50).map(u => `<button class="urow-btn" data-u="${esc(u.id)}">
            <span class="uav">${initial(u.n)}</span>
            <span class="ubody"><span class="uname"><b>${esc(u.n || 'ไม่มีชื่อ')}</b><span class="tag ${KIND[u.kind][1]}">${KIND[u.kind][0]}</span></span>
              <span class="muted small">ปี ${esc(u.y || '—')}${u.r ? ' · กลุ่ม ' + esc(u.r) : ''} · สมัคร ${be(u.c)} · ${u.cs} เคส</span></span>
            <i class="fas fa-chevron-right chev"></i></button>`).join('')
          + (nevShow.length > 50 ? `<div class="muted small pad-x" style="padding-bottom:12px">และอีก ${nevShow.length - 50} คน</div>` : '')
          : '<div class="empty small" style="padding:18px"><b>ไม่มี</b></div>'}
      </section>

      <section class="card">
        <div class="sec-h"><h3>ผู้ใช้ตามชั้นปี / กลุ่ม rotation</h3><button class="link" data-atab="settings"><i class="fas fa-gear"></i> ตั้งกลุ่ม</button></div>
        ${yrs.map(x => `<div class="yrow"><div class="yrow-h"><b>ปี ${x.y}</b><span class="muted small">${x.n} คน</span></div>
          <div class="chips">${x.groups.map(([g, n]) => `<span class="chip static">${esc(g)} <b>${n}</b></span>`).join('')}${x.none ? `<span class="chip static muted-chip">${x.groups.length ? 'ยังไม่เลือก' : 'ยังไม่ตั้งกลุ่ม'} <b>${x.none}</b></span>` : ''}</div></div>`).join('')}
      </section>
      <p class="foot">รายได้ = งานที่ชำระแล้ว (นับตามวันอนุมัติสลิป) · อัตราการใช้ซ้ำนับงานฟรีเป็น 1 งาน</p>`;

    app.onclick = e => {
      const tb = e.target.closest('[data-atab]'); if (tb) return atabGo(tb.dataset.atab);
      const mb = e.target.closest('[data-m]'); if (mb && !mb.disabled) { const q = { t: 'stats' }; if (mb.dataset.m !== cur) q.m = mb.dataset.m; return go('admin', q, true); }
      const nf = e.target.closest('[data-nf]'); if (nf) { statNF = nf.dataset.nf; const y = window.scrollY; drawStats(d, p); window.scrollTo(0, y); return; }
      const r = e.target.closest('[data-u]'); if (r) return go('admin', { u: r.dataset.u });
    };
  }

  // ------------------------------------------------------------ admin: ตั้งค่า (กลุ่ม rotation ต่อชั้นปี)
  async function adminSettings() {
    const seq = viewSeq;
    document.querySelectorAll('.sticky-bottom').forEach(n => n.remove());
    if (!AC.stats) AC.stats = await api('adminStats');
    if (seq !== viewSeq) return;
    const st = AC.stats;
    const G = {};
    ['4', '5', '6'].forEach(y => { G[y] = (st.rotGroups[y] || []).slice(); });
    const saved = JSON.stringify(G);
    const cnt = (y, g) => st.users.filter(u => u.y === y && u.r === g).length;
    // "A-F" → A..F, "A,B,C" / "A B C" → แยก
    const parse = v => String(v || '').split(/[,\s]+/).filter(Boolean).flatMap(t => {
      const r = t.match(/^([A-Za-z])[-–]([A-Za-z])$/);
      if (!r) return [t];
      const a = r[1].toUpperCase().charCodeAt(0), b = r[2].toUpperCase().charCodeAt(0), out = [];
      for (let c = Math.min(a, b); c <= Math.max(a, b); c++) out.push(String.fromCharCode(c));
      return out;
    });
    const draw = () => {
      app.innerHTML = `${adminTabs('settings')}
        <h2><i class="fas fa-people-group"></i> กลุ่ม rotation</h2>
        <div class="muted small" style="margin:-4px 2px 12px">ผู้ใช้เลือกกลุ่มในหน้าลงทะเบียน — ตั้งแยกแต่ละชั้นปีได้ ปีที่ไม่มีกลุ่มจะไม่ถาม · พิมพ์ <b>A-F</b> หรือ <b>A,B,C</b> เพื่อเพิ่มทีละหลายกลุ่ม</div>
        ${['4', '5', '6'].map(y => {
          const nUsers = st.users.filter(u => u.y === y).length;
          return `<div class="card rotcard">
            <div class="sec-h"><h3>ปี ${y}</h3><span class="muted small">${G[y].length} กลุ่ม · ผู้ใช้ ${nUsers} คน</span></div>
            ${G[y].length ? `<div class="rchips">${G[y].map((g, i) => `<span class="rchip"><b>${esc(g)}</b><span class="muted small">${cnt(y, g)} คน</span><button type="button" data-del="${y}|${i}" aria-label="ลบกลุ่ม ${esc(g)}"><i class="fas fa-xmark"></i></button></span>`).join('')}</div>`
              : '<div class="muted small" style="margin-bottom:10px">ยังไม่มีกลุ่ม — ไม่ถาม rotation ในหน้าลงทะเบียนของปีนี้</div>'}
            <div class="row"><input data-in="${y}" placeholder="เช่น A หรือ A-F" autocomplete="off" autocapitalize="characters"><button type="button" class="btn sm" data-add="${y}" style="flex:0 0 auto"><i class="fas fa-plus"></i> เพิ่ม</button></div>
            ${G[y].length ? `<button type="button" class="link" data-clear="${y}" style="margin-top:8px;color:var(--text-3)">ล้างทั้งหมดของปี ${y}</button>` : ''}
          </div>`;
        }).join('')}
        <div style="height:70px"></div>`;
      sync();
    };
    const bar = bottom('<button class="btn" id="saveRot" disabled>บันทึก</button>');
    const btn = bar.querySelector('#saveRot');
    const sync = () => { const dirty = JSON.stringify(G) !== saved; btn.disabled = !dirty; btn.textContent = dirty ? 'บันทึกกลุ่ม rotation' : 'บันทึกแล้ว'; };
    const add = y => {
      const inp = app.querySelector(`[data-in="${y}"]`);
      const items = parse(inp.value).map(s => s.slice(0, 20));
      if (!items.length) return inp.focus();
      items.forEach(g => { if (G[y].indexOf(g) < 0) G[y].push(g); });
      draw();
      app.querySelector(`[data-in="${y}"]`).focus();
    };
    app.onclick = e => {
      const tb = e.target.closest('[data-atab]'); if (tb) { if (!btn.disabled && !confirm('ยังไม่ได้บันทึก — ออกจากหน้านี้?')) return; return atabGo(tb.dataset.atab); }
      const a = e.target.closest('[data-add]'); if (a) return add(a.dataset.add);
      const dl = e.target.closest('[data-del]');
      if (dl) {
        const [y, i] = dl.dataset.del.split('|'), g = G[y][+i], n = cnt(y, g);
        if (n && !confirm(`กลุ่ม ${g} (ปี ${y}) มีผู้ใช้เลือกอยู่ ${n} คน\nลบกลุ่มแล้ว คนเหล่านี้ต้องเลือกใหม่ตอนแก้ข้อมูล`)) return;
        G[y].splice(+i, 1); return draw();
      }
      const cl = e.target.closest('[data-clear]');
      if (cl) { if (!confirm(`ล้างกลุ่ม rotation ทั้งหมดของปี ${cl.dataset.clear}?`)) return; G[cl.dataset.clear] = []; return draw(); }
    };
    app.onkeydown = e => { const inp = e.target.closest && e.target.closest('[data-in]'); if (inp && e.key === 'Enter') { e.preventDefault(); add(inp.dataset.in); } };
    btn.onclick = async () => {
      busy(btn, true);
      try {
        const r = await api('adminSaveRotGroups', { groups: G });
        st.rotGroups = r; S.me.rotGroups = r; saveCache();
        toast('บันทึกกลุ่ม rotation แล้ว');
        adminSettings();
      } catch (err) { busy(btn, false); toast(err.message, true); }
    };
    draw();
  }

  // ------------------------------------------------------------ admin: โปรโมชั่น (สร้าง/แก้/เปิดปิด/ประกาศ — Promo.gs)
  const PST = { on: ['เปิดอยู่', 'ok'], off: ['ปิดอยู่', 'gray'], soon: ['รอเริ่ม', 'warn'], ended: ['หมดเขต', 'gray'], full: ['สิทธิ์เต็ม', 'warn'] };
  const PTYPE = [['free', 'ฟรีทั้งงาน'], ['percent', 'ลด %'], ['baht', 'ลดบาท'], ['perCase', 'ราคาต่อเคส']];
  const promoBig = p => p.type === 'free' ? 'ฟรี' : p.type === 'percent' ? '−' + p.value + '%' : p.type === 'baht' ? '−฿' + baht(p.value) : '฿' + baht(p.value);
  const promoSmall = p => p.type === 'perCase' ? 'ต่อเคส' : p.type === 'free' ? 'ทั้งงาน' : 'ส่วนลด';
  const promoWho = p => [p.who === 'new' ? 'สมาชิกใหม่' : 'ทุกคน', p.years ? 'ปี ' + p.years.split(',').join(', ') : '', p.rots ? 'กลุ่ม ' + p.rots.split(',').join(', ') : ''].filter(Boolean);
  const PROMO_TPL = {
    newfree: { name: 'สมาชิกใหม่ กรอกฟรี 1 บล็อก', desc: 'ไม่จำกัดจำนวนเคส · ไม่ต้องโอน', type: 'free', value: '', who: 'new', perUser: '1', code: '' },
    pct: { name: 'ลด 20% ทุกงาน', desc: '', type: 'percent', value: '20', who: 'all', perUser: '0', code: '' },
    code: { name: 'โค้ดลด 50 บาท', desc: '', type: 'baht', value: '50', who: 'all', perUser: '1', code: 'SAVE50', total: '30' },
    bulk: { name: 'สั่ง 10 เคสขึ้นไป เคสละ 15 บาท', desc: '', type: 'perCase', value: '15', who: 'all', perUser: '0', minCases: '10', code: '' },
  };

  async function promosData() {
    if (!AC.promos) AC.promos = await api('adminPromos');
    return AC.promos;
  }
  async function adminPromos() {
    const seq = viewSeq;
    document.querySelectorAll('.sticky-bottom').forEach(n => n.remove());
    const draw = d => { if (seq === viewSeq) drawPromos(d); };
    if (AC.promos) { draw(AC.promos); api('adminPromos').then(d => { const ch = JSON.stringify(d) !== JSON.stringify(AC.promos); AC.promos = d; if (ch) draw(d); }).catch(() => {}); return; }
    draw(await promosData());
  }
  function drawPromos(d) {
    const live = d.promos.filter(p => p.status === 'on').length;
    const noPrice = !d.price.perCase && !d.price.min;
    const card = p => {
      const st = PST[p.status] || PST.off;
      const period = p.start || p.end ? (p.start ? be(p.start) : 'ตอนนี้') + ' – ' + (p.end ? be(p.end) : 'ไม่มีกำหนด') : 'ไม่มีกำหนด';
      return `<div class="card pcard${p.status === 'on' ? '' : ' dim'}">
        <div class="pc-top">
          <div class="pc-badge t-${p.type}"><b>${esc(promoBig(p))}</b><span>${promoSmall(p)}</span></div>
          <div class="pc-main"><b>${esc(p.name)}</b><span class="muted small">${esc(p.text)}${p.desc ? ' · ' + esc(p.desc) : ''}</span>
            <div class="chips"><span class="badge ${st[1]}">${st[0]}</span>${promoWho(p).map(t => `<span class="chip static">${esc(t)}</span>`).join('')}
              ${p.code ? `<span class="chip static code-chip"><i class="fas fa-ticket"></i> ${esc(p.code)}</span>` : '<span class="chip static"><i class="fas fa-bolt"></i> อัตโนมัติ</span>'}
              <span class="chip static"><i class="far fa-calendar"></i> ${period}</span></div></div>
          <label class="switch" aria-label="เปิด/ปิดโปร ${esc(p.name)}"><input type="checkbox" data-tog="${esc(p.promoId)}"${p.active === '1' ? ' checked' : ''}><span></span></label>
        </div>
        <div class="pc-stats">
          <div><b>${p.uses}${p.total && p.total !== '0' ? `<small>/${p.total}</small>` : ''}</b><span>งานที่ใช้</span></div>
          <div><b>${p.people}</b><span>คน</span></div>
          <div><b>฿${baht(p.discount)}</b><span>ส่วนลดรวม</span></div>
          <div><b>${p.perUser === '0' ? '∞' : p.perUser}</b><span>ครั้ง/คน</span></div>
        </div>
        ${p.code && p.claims ? `<div class="muted small" style="margin-top:8px"><i class="fas fa-hourglass-half"></i> กรอกโค้ดแล้วรอสั่งงาน ${p.claims} คน</div>` : ''}
        ${p.status === 'on' && (p.left != null || p.daysLeft != null) ? `<div class="pc-left"><i class="fas fa-hourglass-half"></i> ${[p.left != null ? `เหลือ <b>${p.left}</b> สิทธิ์` : '', p.daysLeft != null ? (p.daysLeft <= 1 ? '<b>วันนี้</b>วันสุดท้าย' : `หมดเขตอีก <b>${p.daysLeft}</b> วัน`) : ''].filter(Boolean).join(' · ')}</div>` : ''}
        <div class="pc-acts">
          <button class="btn sm light" data-edit="${esc(p.promoId)}"><i class="fas fa-pen"></i> แก้ไข</button>
          <button class="btn sm ghost" data-ann="${esc(p.promoId)}"${p.status === 'on' ? '' : ' disabled'}><i class="fas fa-bullhorn"></i> ส่งการ์ดประกาศ</button>
          ${p.status === 'on' && (p.left != null || p.daysLeft != null) ? `<button class="btn sm ghost warn-btn" data-ann="${esc(p.promoId)}" data-kind="remind"><i class="fas fa-hourglass-half"></i> ส่งการ์ดเตือนใกล้หมด</button>` : ''}
          ${p.code ? `<button class="btn sm ghost" data-copy="${esc(p.code)}"><i class="far fa-copy"></i> คัดลอกโค้ด</button>` : ''}
        </div></div>`;
    };
    app.innerHTML = `${adminTabs('promos')}
      <div class="between" style="align-items:center;margin:2px 2px 6px"><h2 style="margin:0"><i class="fas fa-tags"></i> โปรโมชั่น</h2><button class="btn sm" data-new="1"><i class="fas fa-plus"></i> สร้างโปร</button></div>
      <div class="muted small" style="margin:0 2px 12px">เปิดอยู่ ${live} จาก ${d.promos.length} โปร · ใครได้หลายโปรพร้อมกัน ระบบใช้โปรที่ถูกที่สุดให้เอง (ไม่ซ้อนกัน)</div>
      ${noPrice ? '<div class="box infobox"><i class="fas fa-circle-info"></i><div>ยังไม่ได้ตั้งราคา (Settings: pricePerCase / minPrice) — โปรลด % / ลดบาท ยังไม่มีผลจนกว่าจะตั้งราคา (โปรฟรีใช้ได้เลย)</div></div>' : ''}
      ${d.promos.length ? d.promos.map(card).join('') : `<div class="card empty"><div class="ic"><i class="fas fa-tags"></i></div><b>ยังไม่มีโปร</b><span class="small">เริ่มจากแบบสำเร็จรูปได้เลย</span>
          <div class="chips" style="justify-content:center">${tplChips()}</div></div>`}
      <p class="foot">สมาชิกใหม่ = ได้สิทธิ์ตอนลงทะเบียนช่วงที่โปรเปิด (รายคน เช็กข้ามบัญชี LINE ด้วยรหัสนิสิต) · งานที่ยกเลิกไม่นับสิทธิ์</p>`;
    app.onclick = async e => {
      const tb = e.target.closest('[data-atab]'); if (tb) return atabGo(tb.dataset.atab);
      if (e.target.closest('[data-new]')) return go('admin', { t: 'promos', id: 'new' });
      const tp = e.target.closest('[data-tpl]'); if (tp) return go('admin', { t: 'promos', id: 'new', tpl: tp.dataset.tpl });
      const ed = e.target.closest('[data-edit]'); if (ed) return go('admin', { t: 'promos', id: ed.dataset.edit });
      const cp = e.target.closest('[data-copy]');
      if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); toast('คัดลอกโค้ด ' + cp.dataset.copy + ' แล้ว'); } catch (err) { prompt('คัดลอกโค้ด', cp.dataset.copy); } return; }
      const an = e.target.closest('[data-ann]');
      if (an && !an.disabled) {
        const p = d.promos.find(x => x.promoId === an.dataset.ann);
        const kind = an.dataset.kind || 'announce';
        busy(an, true);
        try {
          const q = await api('adminAnnouncePromo', { promoId: p.promoId, kind, dry: 1 });
          busy(an, false);
          if (!q.count) return toast('ไม่มีผู้ใช้ที่ยังใช้สิทธิ์โปรนี้ได้', true);
          const what = kind === 'remind' ? `การ์ดเตือน "${p.name} ใกล้หมด" (${[q.left != null ? 'เหลือ ' + q.left + ' สิทธิ์' : '', q.days != null ? (q.days <= 1 ? 'วันนี้วันสุดท้าย' : 'อีก ' + q.days + ' วัน') : ''].filter(Boolean).join(' · ')})` : `การ์ดโปร "${p.name}"`;
          if (!confirm(`ส่ง${what} ทางแชท ให้ผู้ใช้ที่ยังใช้สิทธิ์ได้ ${q.count} คน?\n(ใช้โควตาข้อความ LINE ${q.count} ข้อความ — ส่งแล้วยกเลิกไม่ได้)`)) return;
          busy(an, true);
          const r = await api('adminAnnouncePromo', { promoId: p.promoId, kind });
          toast((kind === 'remind' ? 'ส่งการ์ดเตือนแล้ว ' : 'ส่งการ์ดแล้ว ') + r.count + ' คน');
        } catch (err) { toast(err.message, true); }
        busy(an, false);
      }
    };
    app.onchange = async e => {
      const t = e.target.closest('[data-tog]'); if (!t) return;
      t.disabled = true;
      try { AC.promos = await api('adminSavePromo', { promo: { promoId: t.dataset.tog, active: t.checked ? '1' : '0' } }); toast(t.checked ? 'เปิดโปรแล้ว' : 'ปิดโปรแล้ว'); drawPromos(AC.promos); }
      catch (err) { t.checked = !t.checked; t.disabled = false; toast(err.message, true); }
    };
  }
  const tplChips = () => [['newfree', 'สมาชิกใหม่ฟรี 1 บล็อก'], ['pct', 'ลด 20% ทุกงาน'], ['code', 'โค้ดลด 50 บาท'], ['bulk', 'สั่งเยอะ ราคาพิเศษ']]
    .map(([k, t]) => `<button type="button" class="chip" data-tpl="${k}"><i class="fas fa-wand-magic-sparkles"></i> ${t}</button>`).join('');

  async function adminPromoEdit(id, tpl) {
    const seq = viewSeq;
    const d = await promosData();
    if (seq !== viewSeq) return;
    const cur = id === 'new' ? null : d.promos.find(p => p.promoId === id);
    if (id !== 'new' && !cur) throw new Error('ไม่พบโปรนี้ (อาจถูกลบไปแล้ว)');
    $('#title').textContent = cur ? 'แก้ไขโปร' : 'สร้างโปร';
    const blank = { name: '', desc: '', type: 'percent', value: '', who: 'all', years: '', rots: '', code: '', minCases: '', perUser: '1', total: '', start: '', end: '', active: '1' };
    const v = Object.assign({}, blank, cur || {}, !cur && PROMO_TPL[tpl] ? PROMO_TPL[tpl] : {});
    const saved = JSON.stringify(v);
    let useCode = !!v.code;
    const set = k => new Set(String(v[k] || '').split(',').filter(Boolean));
    const rotAll = () => { const ys = set('years'); const out = []; ['4', '5', '6'].forEach(y => { if (!ys.size || ys.has(y)) (d.rotGroups[y] || []).forEach(g => { if (out.indexOf(g) < 0) out.push(g); }); }); return out; };
    const unit = { percent: '%', baht: 'บาท', perCase: 'บาท / เคส' };
    const collect = () => { app.querySelectorAll('[data-k]').forEach(i => { v[i.dataset.k] = i.type === 'checkbox' ? (i.checked ? '1' : '0') : i.value.trim(); }); if (!useCode) v.code = ''; else v.code = String(v.code || '').toUpperCase(); };
    const priceOf = n => Math.max(d.price.min, n * d.price.perCase);
    const amountOf = n => { const full = priceOf(n), x = Number(v.value) || 0; return v.type === 'free' ? 0 : v.type === 'percent' ? Math.round(full * (100 - Math.min(100, x)) / 100) : v.type === 'baht' ? Math.max(0, full - x) : (full ? Math.min(full, n * x) : n * x); };
    function preview() {
      const n = Math.max(Number(v.minCases) || 0, 5);
      const text = v.type === 'free' ? 'กรอกฟรีทั้งงาน ไม่จำกัดเคส' : v.type === 'percent' ? `ลด ${v.value || '?'}%` : v.type === 'baht' ? `ลด ${v.value || '?'} บาท` : `เคสละ ${v.value || '?'} บาท`;
      const lim = [Number(v.minCases) > 1 ? `ขั้นต่ำ ${v.minCases} เคส` : '', v.perUser === '0' || v.perUser === '' ? 'ใช้ได้ไม่จำกัดครั้ง' : `ใช้ได้ ${v.perUser} ครั้ง/คน`, Number(v.total) ? `${v.total} สิทธิ์แรก` : '', v.end ? 'ถึง ' + be(v.end) : ''].filter(Boolean);
      const ex = d.price.perCase || d.price.min ? `<div class="kv"><span>ตัวอย่าง ${n} เคส</span><b>${v.type === 'free' ? 'ฟรี' : `<s class="muted">฿${baht(priceOf(n))}</s> ฿${baht(amountOf(n))}`}</b></div>` : '';
      const pv = $('#pv');
      if (pv) pv.innerHTML = `<div class="pv-card"><span class="pv-k">ผู้ใช้จะเห็น</span><b>${esc(v.name || 'ชื่อโปร')}</b><span>${esc(text)}${v.desc ? ' · ' + esc(v.desc) : ''}</span><span class="muted small">${esc(lim.join(' · '))}</span>
        <span class="muted small">${useCode ? `พิมพ์ "โค้ด ${esc(v.code || '…')}" ในแชท หรือกรอกตอนสั่งกรอก` : 'ระบบใช้ให้อัตโนมัติตอนสั่งกรอก'}</span></div>${ex}`;
      const dirty = JSON.stringify(Object.assign({}, v, { code: useCode ? v.code : '' })) !== saved;
      if (btn) { btn.disabled = !dirty || !v.name; btn.textContent = cur ? (dirty ? 'บันทึกการแก้ไข' : 'บันทึกแล้ว') : 'สร้างโปร'; }
    }
    function draw() {
      const ys = set('years'), rs = set('rots'), rots = rotAll();
      app.innerHTML = `
        ${!cur ? `<div class="card"><div class="sec-h"><h3>เริ่มจากแบบสำเร็จรูป</h3></div><div class="chips">${tplChips()}</div></div>` : ''}
        <div class="card">
          <div class="sec-h"><h3>ส่วนลด</h3></div>
          <label style="margin-top:4px">ชื่อโปร <span class="req">*</span></label><input data-k="name" value="${esc(v.name)}" maxlength="40" placeholder="เช่น ลดรับเปิดเทอม 20%">
          <label>ประเภท</label>
          <div class="seg four" id="ptype">${PTYPE.map(([k, t]) => `<button type="button" data-type="${k}" class="${v.type === k ? 'on' : ''}">${t}</button>`).join('')}</div>
          ${v.type === 'free' ? '<div class="hint"><i class="fas fa-circle-info"></i>งานฟรีไม่ต้องโอน เข้าคิวกรอกทันที · ฟรี 1 งาน — สั่งเคสเพิ่มในบล็อกเดิมทีหลังได้ คิดราคาปกติ</div>'
            : `<label>${v.type === 'percent' ? 'ลดกี่เปอร์เซ็นต์' : v.type === 'baht' ? 'ลดกี่บาท (ต่องาน)' : 'ราคาต่อเคส'} <span class="req">*</span></label>
               <div class="suffix"><input data-k="value" type="number" inputmode="decimal" min="0" value="${esc(v.value)}" placeholder="0"><span>${unit[v.type]}</span></div>`}
          <label>ข้อความเพิ่มเติมที่ผู้ใช้เห็น <span class="muted small">(ไม่บังคับ)</span></label><input data-k="desc" value="${esc(v.desc)}" maxlength="120" placeholder="เช่น ฉลองเปิดภาคเรียน">
        </div>
        <div class="card">
          <div class="sec-h"><h3>ใครได้สิทธิ์</h3></div>
          <div class="seg" id="pwho"><button type="button" data-who="all" class="${v.who !== 'new' ? 'on' : ''}">ทุกคน</button><button type="button" data-who="new" class="${v.who === 'new' ? 'on' : ''}">สมาชิกใหม่</button></div>
          <div class="hint">${v.who === 'new' ? 'ได้สิทธิ์ตอนลงทะเบียนช่วงที่โปรเปิด (รายคน) — คนที่สมัครก่อนเปิดโปรไม่ได้ · ใช้ได้จนโปรหมดเขต' : 'ทุกคนที่ลงทะเบียนแล้ว'}</div>
          <label>ชั้นปี <span class="muted small">(ไม่เลือก = ทุกปี)</span></label>
          <div class="chips">${['4', '5', '6'].map(y => `<button type="button" class="chip${ys.has(y) ? ' on' : ''}" data-yr="${y}">ปี ${y}</button>`).join('')}</div>
          <label>กลุ่ม rotation <span class="muted small">(ไม่เลือก = ทุกกลุ่ม)</span></label>
          ${rots.length ? `<div class="chips">${rots.map(g => `<button type="button" class="chip${rs.has(g) ? ' on' : ''}" data-rot="${esc(g)}">${esc(g)}</button>`).join('')}</div>`
            : '<div class="hint">ยังไม่ได้ตั้งกลุ่ม rotation ของปีที่เลือก (ตั้งที่แท็บ ตั้งค่า)</div>'}
        </div>
        <div class="card">
          <div class="sec-h"><h3>วิธีใช้สิทธิ์</h3></div>
          <div class="seg" id="pmode"><button type="button" data-mode="auto" class="${useCode ? '' : 'on'}"><i class="fas fa-bolt"></i> อัตโนมัติ</button><button type="button" data-mode="code" class="${useCode ? 'on' : ''}"><i class="fas fa-ticket"></i> ต้องกรอกโค้ด</button></div>
          ${useCode ? `<label>โค้ด</label><div class="row"><input data-k="code" class="mono" value="${esc(v.code)}" maxlength="20" placeholder="เช่น SWU50" autocapitalize="characters" autocomplete="off"><button type="button" class="btn sm ghost" data-rand="1" style="flex:0 0 auto"><i class="fas fa-shuffle"></i> สุ่ม</button></div>
            <div class="hint">A-Z 0-9 - _ ยาว 3–20 ตัว · ผู้ใช้พิมพ์โค้ดในแชท หรือกรอกในหน้าสั่งกรอก</div>` : '<div class="hint">คนที่เข้าเงื่อนไขได้ส่วนลดทันทีตอนสั่งกรอก ไม่ต้องทำอะไร</div>'}
        </div>
        <div class="card">
          <div class="sec-h"><h3>เงื่อนไข & ช่วงเวลา</h3></div>
          <div class="row three">
            <div><label>ขั้นต่ำ (เคส)</label><input data-k="minCases" type="number" inputmode="numeric" min="0" value="${esc(v.minCases === '0' ? '' : v.minCases)}" placeholder="ไม่มี"></div>
            <div><label>ครั้ง / คน</label><input data-k="perUser" type="number" inputmode="numeric" min="0" value="${esc(v.perUser)}" placeholder="0"></div>
            <div><label>สิทธิ์ทั้งหมด</label><input data-k="total" type="number" inputmode="numeric" min="0" value="${esc(v.total === '0' ? '' : v.total)}" placeholder="ไม่จำกัด"></div>
          </div>
          <div class="hint">ครั้ง/คน ใส่ 0 = ไม่จำกัด · สิทธิ์ทั้งหมด = ให้เฉพาะ N งานแรก</div>
          <div class="row"><div><label>เริ่ม</label><input data-k="start" type="date" value="${esc(v.start)}"></div><div><label>สิ้นสุด</label><input data-k="end" type="date" value="${esc(v.end)}"></div></div>
          <div class="hint">ไม่ใส่ = ไม่กำหนด</div>
          <label class="check"><input type="checkbox" data-k="active"${v.active === '1' ? ' checked' : ''}> เปิดใช้งานโปรนี้</label>
        </div>
        <div id="pv" class="card pv"></div>
        ${cur ? `<div class="card"><div class="muted small" style="margin-bottom:8px">ใช้ไปแล้ว ${cur.uses} งาน${cur.uses ? ' — ลบไม่ได้ (เก็บประวัติ) ปิดโปรแทนได้' : ''}</div>
          ${cur.uses ? '' : '<button type="button" class="btn danger block" data-del="1"><i class="fas fa-trash"></i> ลบโปรนี้</button>'}</div>` : ''}
        <div style="height:70px"></div>`;
      preview();
    }
    const bar = bottom(`<button class="btn ghost" id="pcancel" style="flex:0 0 auto">ยกเลิก</button><button class="btn" id="psave">บันทึก</button>`);
    const btn = bar.querySelector('#psave');
    bar.querySelector('#pcancel').onclick = () => go('admin', { t: 'promos' }, true);
    app.oninput = () => { collect(); preview(); };
    app.onchange = () => { collect(); preview(); };
    app.onclick = e => {
      const tp = e.target.closest('[data-tpl]'); if (tp) { Object.assign(v, blank, PROMO_TPL[tp.dataset.tpl]); useCode = !!v.code; return draw(); }
      const pick = (attr, fn) => { const el = e.target.closest('[' + attr + ']'); if (!el) return false; collect(); fn(el.getAttribute(attr)); draw(); return true; };
      if (pick('data-type', k => { v.type = k; if (k === 'free') v.value = ''; })) return;
      if (pick('data-who', k => { v.who = k; })) return;
      if (pick('data-mode', k => { useCode = k === 'code'; if (useCode && !v.code) v.code = randCode(); })) return;
      if (pick('data-rand', () => { v.code = randCode(); })) return;
      const tog = (k, x) => { const s0 = set(k); s0.has(x) ? s0.delete(x) : s0.add(x); v[k] = [...s0].join(','); };
      if (pick('data-yr', y => { tog('years', y); const ok = rotAll(); v.rots = [...set('rots')].filter(g => ok.indexOf(g) >= 0).join(','); })) return;
      if (pick('data-rot', g => tog('rots', g))) return;
      if (e.target.closest('[data-del]')) {
        if (!confirm(`ลบโปร "${cur.name}"?`)) return;
        api('adminDeletePromo', { promoId: cur.promoId }).then(r => { AC.promos = r; toast('ลบโปรแล้ว'); go('admin', { t: 'promos' }, true); }).catch(err => toast(err.message, true));
      }
    };
    btn.onclick = async () => {
      collect();
      if (v.type !== 'free' && !(Number(v.value) > 0)) return toast('ใส่ตัวเลขส่วนลด', true);
      if (useCode && !/^[A-Z0-9_-]{3,20}$/.test(v.code)) return toast('โค้ดใช้ได้เฉพาะ A-Z 0-9 - _ ยาว 3–20 ตัว', true);
      busy(btn, true);
      try {
        const r = await api('adminSavePromo', { promo: Object.assign({}, v, { promoId: cur ? cur.promoId : '' }) });
        AC.promos = r; toast(cur ? 'บันทึกแล้ว' : 'สร้างโปรแล้ว'); go('admin', { t: 'promos' }, true);
      } catch (err) { busy(btn, false); toast(err.message, true); }
    };
    draw();
  }
  const randCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)]; return s; };

  async function adminUser(uid) {
    const d = await api('adminUser', { userId: uid });
    const u = d.user;
    const name = u.fullName || u.displayName || 'ผู้ใช้';
    $('#title').textContent = name;
    const sel = { b: new Set(), c: new Set(), o: new Set() };
    const bIds = new Set(d.blocks.map(b => b.blockId));
    const caseRow = c => `<label class="urow${c.locked ? ' locked' : ''}">
        <input type="checkbox" class="ck" data-c="${esc(c.caseId)}" data-cb="${esc(c.blockId)}"${c.locked ? ' disabled' : ''}>
        <span class="ubody">
          <span class="uname"><b class="mono">HN ${esc(c.hn)}</b><span class="tag ${ptCls(c)}">${ptShort(c)}</span>
            ${c.status === 'open' ? (c.missing.length ? '<span class="tag amber">ยังไม่ครบ</span>' : '<span class="tag ok">พร้อมสั่ง</span>') : `<span class="tag gray">${c.status === 'filled' ? 'กรอกแล้ว' : 'สั่งแล้ว'}</span>`}</span>
          <span class="small">${esc(c.diagnosis || 'ไม่มี Dx')}${c.icd10 ? ` <span class="mono muted">${esc(c.icd10)}</span>` : ''}</span>
          <span class="muted small">${range(c.careStart, c.careEnd)}</span>
          ${c.status === 'open' && c.missing.length ? `<span class="miss">ขาด: ${esc(c.missing.join(', '))}</span>` : ''}
          ${c.locked ? `<span class="lockline"><i class="fas fa-lock"></i> ${esc(c.locked)}</span>` : ''}
        </span>
        <button class="btn sm light" data-edit="${esc(c.caseId)}" type="button" aria-label="แก้ไขเคส"><i class="fas fa-pen"></i></button></label>`;
    const blockCard = b => {
      const cs = d.cases.filter(c => c.blockId === b.blockId);
      return `<div class="card ublock">
        <label class="urow head${b.locked ? ' locked' : ''}">
          <input type="checkbox" class="ck" data-b="${esc(b.blockId)}"${b.locked ? ' disabled' : ''}>
          <span class="ubody">
            <span class="uname"><b>${esc(b.course)}</b> <span>${esc(b.courseName)}</span>${b.archived === '1' ? '<span class="tag gray">เก็บแล้ว</span>' : ''}</span>
            <span class="muted small"><i class="far fa-calendar"></i> ${range(b.rotStart, b.rotEnd)} · <i class="fas fa-location-dot"></i> ${esc(optText(O.site, b.site) || '—')}</span>
            <span class="muted small"><i class="fas fa-user-doctor"></i> ${esc(b.advisor || 'ไม่ระบุอาจารย์')} · ${cs.length} เคส</span>
            ${b.locked ? `<span class="lockline"><i class="fas fa-lock"></i> มีงานค้าง ${esc(b.locked)} — ยกเลิกงานก่อนจึงลบได้</span>` : '<span class="hint" style="margin:0">ติ๊กบล็อก = ลบบล็อกพร้อมเคสทั้งหมดข้างใน</span>'}
          </span></label>
        ${cs.length ? `<div class="usub">${cs.map(caseRow).join('')}</div>` : ''}</div>`;
    };
    const orderRow = o => `<label class="urow${o.live ? ' locked' : ''}">
        <input type="checkbox" class="ck" data-od="${esc(o.orderId)}"${o.live ? ' disabled' : ''}>
        <span class="ubody">
          <span class="uname"><b class="mono">${esc(o.orderId)}</b><span class="badge ${STATUS_BADGE[o.status] || ''}">${esc(o.statusText)}</span></span>
          <span class="muted small">${o.caseCount} เคส · ${o.waived === '1' ? 'ฟรี (ทีมงาน)' : (Number(o.amount) || 0) + ' บาท'} · ${be(o.createdAt)}</span>
          ${o.live ? '<span class="lockline"><i class="fas fa-lock"></i> ยังไม่จบ — เปิดงานแล้วกดยกเลิกก่อนจึงลบได้</span>' : ''}
        </span>
        <button class="btn sm light" data-open="${esc(o.orderId)}" type="button" aria-label="เปิดงาน"><i class="fas fa-arrow-up-right-from-square"></i></button></label>`;
    const orphans = d.cases.filter(c => !bIds.has(c.blockId));
    const kpi = (cls, ic, label, v) => `<div class="kpi"><div class="kpi-h"><span class="kpi-ic ${cls}"><i class="fas fa-${ic}"></i></span>${label}</div><b class="${cls}">${v}</b></div>`;
    app.onclick = null;
    app.innerHTML = `
      <div class="card"><div class="uhead">
          <span class="uav lg">${initial(name)}</span>
          <span class="ubody"><b style="font-size:17px">${esc(name)}</b>
            <span class="muted small">ปี ${esc(u.year || '—')}${u.rotation ? ' · กลุ่ม ' + esc(u.rotation) : ''} · รหัส ${esc(u.studentId || '—')} · LINE ${esc(u.displayName || '—')}</span>
            <span class="muted small">สมัคร ${be(u.createdAt)}</span></span>
          <span class="badge ${d.smart.has ? 'ok' : 'gray'}">${d.smart.has ? 'มีบัญชี SMART' : 'ไม่มีบัญชี SMART'}</span></div></div>
      <section class="kpis three">
        ${kpi('navy', 'layer-group', 'บล็อก', d.blocks.length)}${kpi('blue', 'notes-medical', 'เคส', d.cases.length)}${kpi('amber', 'receipt', 'งานสั่งกรอก', d.orders.length)}
      </section>
      <div class="utool">
        <button class="btn sm light" id="selAll" type="button"><i class="fas fa-check-double"></i> เลือกทั้งหมดที่ลบได้</button>
        <button class="btn sm light" id="selReady" type="button"><i class="fas fa-circle-check"></i> เลือกเคสพร้อมสั่ง</button>
        <button class="btn sm ghost" id="selNone" type="button">ล้าง</button>
        <label class="unotify"><input type="checkbox" id="notify" class="ck" checked> แจ้งผู้ใช้ในแชท</label>
      </div>
      <div class="sec-h outside"><h3>บล็อกและเคส</h3><span class="muted small">${d.blocks.length} บล็อก</span></div>
      ${d.blocks.length ? d.blocks.map(blockCard).join('') : '<div class="card empty small"><b>ไม่มีบล็อก</b></div>'}
      ${orphans.length ? `<div class="sec-h outside"><h3>เคสที่ไม่มีบล็อก</h3><span class="muted small">${orphans.length} เคส</span></div><div class="card ublock"><div class="usub" style="border:0;margin:0;padding:0">${orphans.map(caseRow).join('')}</div></div>` : ''}
      <div class="sec-h outside"><h3>งานสั่งกรอก</h3><span class="muted small">${d.orders.length} งาน · ลบงานไม่ลบเคส</span></div>
      ${d.orders.length ? `<div class="card ublock"><div class="usub" style="border:0;margin:0;padding:0">${d.orders.map(orderRow).join('')}</div></div>` : '<div class="card empty small"><b>ไม่มีงาน</b></div>'}
      <div style="height:84px"></div>`;
    const bar = bottom('<button class="btn light" id="csvSel" disabled><i class="fas fa-file-csv"></i> CSV</button>' +
      '<button class="btn" id="jobSel" disabled><i class="fas fa-play"></i> สร้างงาน</button>' +
      '<button class="btn danger" id="delSel" disabled><i class="fas fa-trash"></i> ลบ</button>');
    // เคสที่เลือก (ติ๊กบล็อก = ทุกเคสในบล็อก) — ใช้ทำ CSV / สร้างงานกรอกเอง
    const pickedCases = () => d.cases.filter(c => sel.c.has(c.caseId) || sel.b.has(c.blockId));
    const sync = () => {
      document.querySelectorAll('[data-c]').forEach(x => {
        const c = d.cases.find(y => y.caseId === x.dataset.c);
        const viaBlock = sel.b.has(x.dataset.cb);
        x.checked = viaBlock || sel.c.has(x.dataset.c);
        x.disabled = viaBlock || !!c.locked;
        x.closest('.urow').classList.toggle('on', x.checked);
      });
      document.querySelectorAll('[data-b],[data-od]').forEach(x => x.closest('.urow').classList.toggle('on', x.checked));
      const nCases = [...sel.c].filter(id => { const c = d.cases.find(x => x.caseId === id); return c && !sel.b.has(c.blockId); }).length;
      const n = sel.b.size + nCases + sel.o.size;
      const btn = $('#delSel');
      btn.disabled = !n;
      btn.innerHTML = n ? `<i class="fas fa-trash"></i> ลบ ${[sel.b.size ? sel.b.size + ' บล็อก' : '', nCases ? nCases + ' เคส' : '', sel.o.size ? sel.o.size + ' งาน' : ''].filter(Boolean).join(' · ')}` : '<i class="fas fa-trash"></i> ลบ';
      const pc = pickedCases(), pReady = pc.filter(c => c.status === 'open' && !c.missing.length);
      $('#csvSel').disabled = !pc.length;
      $('#csvSel').innerHTML = `<i class="fas fa-file-csv"></i> CSV${pc.length ? ' ' + pc.length : ''}`;
      $('#jobSel').disabled = !pReady.length;
      $('#jobSel').innerHTML = `<i class="fas fa-play"></i> สร้างงาน${pReady.length ? ' ' + pReady.length : ''}`;
    };
    app.onchange = e => {
      const x = e.target;
      if (x.dataset.b) { x.checked ? sel.b.add(x.dataset.b) : sel.b.delete(x.dataset.b); }
      else if (x.dataset.c) { x.checked ? sel.c.add(x.dataset.c) : sel.c.delete(x.dataset.c); }
      else if (x.dataset.od) { x.checked ? sel.o.add(x.dataset.od) : sel.o.delete(x.dataset.od); }
      sync();
    };
    app.onclick = e => {
      const op = e.target.closest('[data-open]'); if (op) { e.preventDefault(); return go('admin', { o: op.dataset.open }); }
      const ed = e.target.closest('[data-edit]'); if (ed) { e.preventDefault(); return go('admin', { u: uid, ec: ed.dataset.edit }); }
      const t = e.target.closest('#selAll,#selNone,#selReady');
      if (t) {
        sel.b.clear(); sel.c.clear(); sel.o.clear();
        if (t.id === 'selReady') d.cases.filter(c => c.status === 'open' && !c.missing.length).forEach(c => sel.c.add(c.caseId));
        if (t.id === 'selAll') {
          d.blocks.filter(b => !b.locked).forEach(b => sel.b.add(b.blockId));
          d.cases.filter(c => !c.locked).forEach(c => sel.c.add(c.caseId));
          d.orders.filter(o => !o.live).forEach(o => sel.o.add(o.orderId));
        }
        document.querySelectorAll('[data-b]').forEach(x => { x.checked = sel.b.has(x.dataset.b); });
        document.querySelectorAll('[data-od]').forEach(x => { x.checked = sel.o.has(x.dataset.od); });
        sync();
      }
    };
    const dlCsv = f => {
      const url = URL.createObjectURL(new Blob([f.csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = f.csvName; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    };
    const makeCsv = async (btn, order) => {
      const pc = order ? pickedCases().filter(c => c.status === 'open' && !c.missing.length) : pickedCases();
      if (!pc.length) return;
      const nb = new Set(pc.map(c => c.blockId)).size;
      if (order && !confirm(`สร้างงานกรอกเอง ${pc.length} เคส (${nb} บล็อก) ของ ${name}?\n• ไม่คิดเงิน · สถานะ "กำลังกรอก" ผู้รับงาน = คุณ\n• เคสเปลี่ยนเป็น "สั่งแล้ว" (ผู้ใช้แก้ไม่ได้)\n• กรอกเสร็จ → เปิดงานแล้วกด "กรอกเสร็จ" ผู้ใช้ได้แจ้งในแชท${$('#notify').checked ? '\n• แจ้งผู้ใช้ในแชทว่าทีมงานรับเคสไปกรอกแล้ว' : ''}`)) return;
      busy(btn, true);
      try {
        const r = await api('adminMakeCsv', { userId: uid, caseIds: pc.map(c => c.caseId), order: !!order, notify: $('#notify').checked });
        r.files.forEach((f, i) => setTimeout(() => dlCsv(f), i * 400));
        const miss = r.files.reduce((a, f) => a.concat(f.missing || []), []);
        toast(order ? `สร้างงานแล้ว ${r.files.map(f => f.orderId).join(', ')} · โหลด CSV ${r.files.length} ไฟล์` : `โหลด CSV ${r.files.length} ไฟล์ (${pc.length} เคส)${r.started && r.started.length ? ' · เริ่มกรอกงาน ' + r.started.join(', ') : ''}`, !!(r.skipped.length || miss.length));
        if (r.started && r.started.length) Object.keys(AC).forEach(k => delete AC[k]);
        if (r.skipped.length || miss.length) alert([r.skipped.length ? 'ข้าม:\n' + r.skipped.join('\n') : '', miss.length ? 'ข้อมูลยังไม่ครบ (อยู่ใน CSV แต่ต้องเติมเอง):\n' + miss.join(', ') : ''].filter(Boolean).join('\n\n'));
        if (order) { Object.keys(AC).forEach(k => delete AC[k]); go('admin', { u: uid }, true); } else busy(btn, false);
      } catch (err) { toast(err.message, true); busy(btn, false); }
    };
    bar.querySelector('#csvSel').onclick = ev => makeCsv(ev.currentTarget, false);
    bar.querySelector('#jobSel').onclick = ev => makeCsv(ev.currentTarget, true);
    bar.querySelector('#delSel').onclick = async ev => {
      const btn = ev.currentTarget;
      const caseIds = [...sel.c].filter(id => { const c = d.cases.find(x => x.caseId === id); return c && !sel.b.has(c.blockId); });
      const nb = d.blocks.filter(b => sel.b.has(b.blockId));
      const nCaseInBlocks = d.cases.filter(c => sel.b.has(c.blockId)).length;
      const msg = `ลบข้อมูลของ ${name}?\n` +
        (nb.length ? `• ${nb.length} บล็อก (${nb.map(b => b.course).join(', ')}) พร้อม ${nCaseInBlocks} เคสในบล็อก\n` : '') +
        (caseIds.length ? `• ${caseIds.length} เคส\n` : '') + (sel.o.size ? `• ${sel.o.size} งาน\n` : '') + 'ลบแล้วกู้คืนไม่ได้';
      if (!confirm(msg)) return;
      busy(btn, true);
      try {
        const r = await api('adminDeleteItems', { userId: uid, blockIds: [...sel.b], caseIds, orderIds: [...sel.o], notify: $('#notify').checked });
        Object.keys(AC).forEach(k => delete AC[k]);
        toast(`ลบแล้ว ${r.blocks} บล็อก · ${r.cases} เคส · ${r.orders} งาน` + (r.skipped.length ? ` (ข้าม ${r.skipped.length})` : ''), !!r.skipped.length);
        if (r.skipped.length) alert('ลบไม่ได้:\n' + r.skipped.join('\n'));
        go('admin', { u: uid }, true);
      } catch (err) { toast(err.message, true); busy(btn, false); }
    };
    sync();
  }

  /** admin แก้เคสของผู้ใช้ (ทุกสถานะ — เคสที่สั่งกรอกแล้วย้ายบล็อกไม่ได้) */
  async function adminCaseEdit(uid, caseId) {
    const d = await api('adminUser', { userId: uid });
    const c = d.cases.find(x => x.caseId === caseId);
    if (!c) throw new Error('ไม่พบเคส (อาจถูกลบไปแล้ว)');
    const name = d.user.fullName || d.user.displayName || 'ผู้ใช้';
    $('#title').textContent = 'แก้เคส HN ' + c.hn;
    fillAdvisorList();
    let pt = c.ptType;
    const open = c.status === 'open';
    app.onclick = null; app.onchange = null;
    app.innerHTML = `
      <div class="card">
        <div class="muted small"><i class="fas fa-user"></i> ${esc(name)} · ปี ${esc(d.user.year || '—')} · รหัส ${esc(d.user.studentId || '—')}</div>
        ${!open ? `<div class="box warnbox" style="margin-top:10px">${esc(c.locked || (c.status === 'filled' ? 'เคสนี้กรอกเข้า SMART แล้ว' : 'เคสนี้สั่งกรอกแล้ว'))} — แก้แล้วดาวน์โหลด CSV ใหม่ / แก้ใน SMART ให้ตรงกันด้วย</div>` : ''}
        <label>บล็อก</label><select id="block"${open ? '' : ' disabled'}>${d.blocks.map(b => `<option value="${esc(b.blockId)}"${b.blockId === c.blockId ? ' selected' : ''}>${esc(b.course)} ${esc(b.courseName)} (${range(b.rotStart, b.rotEnd)})</option>`).join('')}</select>
        <label>ประเภทผู้ป่วย</label>
        <div class="seg" id="pt">${O.ptType.map(o => `<button type="button" data-v="${esc(o.value)}" class="${o.value === pt ? 'on' : ''}">${esc(o.text)}</button>`).join('')}</div>
        <label>HN</label><input id="hn" value="${esc(c.hn)}" autocomplete="off">
        <div class="row"><div><label>วันเริ่มดูแล</label><input type="date" id="careStart" value="${esc(c.careStart)}"></div>
          <div><label>วันที่ D/C</label><input type="date" id="careEnd" value="${esc(c.careEnd)}"></div></div>
      </div>
      <div class="card">
        <label>Diagnosis</label><textarea id="dx">${esc(c.diagnosis)}</textarea>
        <div class="row"><div><label>ICD-10</label><input id="icd" value="${esc(c.icd10)}" autocapitalize="characters" autocomplete="off"></div>
          <div style="flex:1.6"><label>กลุ่มโรค</label><select id="dg">${options(O.diseaseGroup.map(g => ({ value: g.value, text: g.value + ' ' + g.text })), c.diseaseGroup, '— เลือก —')}</select></div></div>
        <label>รายละเอียด</label><textarea id="detail" style="min-height:50px">${esc(c.detail)}</textarea>
        <label>อาจารย์</label><input id="advisor" list="advisorList" value="${esc(c.advisor)}" autocomplete="off" placeholder="เว้นว่าง = ใช้ค่าบล็อก">
        <label>Clinical setting</label><select id="setting">${options(O.setting, c.setting, '(ใช้ค่าบล็อก)')}</select>
        <div class="row"><div><label>Category</label><select id="category">${options(O.category, c.category, '(ใช้ค่าบล็อก)')}</select></div>
          <div><label>Complexity</label><select id="complexity">${options(O.complexity, c.complexity, '(ใช้ค่าบล็อก)')}</select></div></div>
        <label>Log book / EPA</label>
        <div class="row lbrow"><label class="check"><input type="checkbox" id="lb"${lbOf(c, d.blocks.find(b => b.blockId === c.blockId)) === '1' ? ' checked' : ''}> เก็บ log book</label><label class="check"><input type="checkbox" id="epaC"${epaOf(c, d.blocks.find(b => b.blockId === c.blockId)) === '1' ? ' checked' : ''}> เก็บ EPA</label></div>
        ${open && c.missing && c.missing.length ? `<div class="miss" style="margin-top:10px">ขาด: ${esc(c.missing.join(', '))}</div>` : ''}
      </div>
      <label class="unotify" style="margin:2px 4px"><input type="checkbox" id="notify" class="ck"> แจ้งผู้ใช้ในแชทว่าทีมงานแก้เคสนี้</label>
      <div style="height:84px"></div>`;
    $('#pt').onclick = e => {
      const bt = e.target.closest('button'); if (!bt) return;
      pt = bt.dataset.v;
      $('#pt').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === bt));
    };
    const bar = bottom('<button class="btn ghost" id="cancelEdit">ยกเลิก</button><button class="btn" id="saveEdit"><i class="fas fa-check"></i> บันทึก</button>');
    bar.querySelector('#cancelEdit').onclick = () => go('admin', { u: uid }, true);
    bar.querySelector('#saveEdit').onclick = async ev => {
      const btn = ev.currentTarget;
      busy(btn, true);
      try {
        const r = await api('adminSaveCase', { userId: uid, notify: $('#notify').checked, case: {
          caseId, blockId: $('#block').value, ptType: pt, hn: $('#hn').value.trim(), careStart: $('#careStart').value, careEnd: $('#careEnd').value,
          diagnosis: $('#dx').value.trim(), icd10: $('#icd').value.trim(), diseaseGroup: $('#dg').value, detail: $('#detail').value.trim(),
          advisor: $('#advisor').value.trim(), setting: $('#setting').value, category: $('#category').value, complexity: $('#complexity').value,
          logBook: $('#lb').checked ? '1' : '0', epa: $('#epaC').checked ? '1' : '0' } });
        Object.keys(AC).forEach(k => delete AC[k]);
        toast(r.changed.length ? 'บันทึกแล้ว · แก้ ' + r.changed.join(', ') : 'ไม่มีอะไรเปลี่ยน');
        go('admin', { u: uid }, true);
      } catch (err) { toast(err.message, true); busy(btn, false); }
    };
  }

  async function adminOrder(orderId) {
    const d = await api('adminOrderDetail', { orderId });
    const o = d.order, u = d.user, b = d.block;
    $('#title').textContent = o.orderId;
    const st = o.status;
    const btn = (id, cls, t) => `<button class="btn ${cls}" id="${id}">${t}</button>`;
    const stage = { pending_slip: 1, slip_review: 1, paid: 2, in_progress: 3, done: 4 }[st] || 0;
    const waived = o.waived === '1';
    const free = waived || o.promoFree || o.promo === 'free1';
    const name = u.fullName || u.displayName || o.userId;
    const info = (ic, label, v) => v ? `<div class="od-row"><i class="fas fa-${ic}"></i><span>${label}</span><b>${v}</b></div>` : '';
    const steps = ['สั่งงาน', 'ชำระเงิน', 'กรอก', 'เสร็จ'];
    app.onclick = null;
    app.innerHTML = `
      <section class="od-hero${st === 'cancelled' ? ' off' : ''}">
        <div class="od-top"><span class="mono">${esc(o.orderId)}</span><span class="od-st">${esc(st === 'paid' ? 'ชำระแล้ว รอเริ่มกรอก' : o.statusText)}</span></div>
        <div class="od-user"><span class="uav lg">${initial(name)}</span><div><b>${esc(name)}</b>${u.displayName && u.displayName !== name ? `<span><i class="fab fa-line"></i> ${esc(u.displayName)}</span>` : ''}<span>ปี ${esc(u.year || '—')} · รหัส ${esc(u.studentId || '—')}</span></div></div>
        <div class="od-course"><b>${esc(b.course || '')}</b> ${esc(b.courseName || '')}</div>
        <div class="od-nums">
          <div><b>${o.caseCount}</b><span>เคส</span></div>
          <div><b>${free ? 'ฟรี' : (Number(o.amount) || 0).toLocaleString()}</b><span>${waived ? 'ไม่คิดเงิน' : free ? esc(o.promoName || 'โปร') : o.promoName ? 'บาท · ' + esc(o.promoName) : 'บาท'}</span></div>
          <div><b>${esc(shortRange(b.rotStart, b.rotEnd))}</b><span>วันวน</span></div>
        </div>
        ${st !== 'cancelled' ? `<div class="od-track">${steps.map((t, i) => `<div class="${i < stage ? 'on' : ''}${i === stage - 1 ? ' cur' : ''}"><i></i><span>${t}</span></div>`).join('')}</div>` : ''}
      </section>
      ${o.note ? `<div class="box warnbox"><i class="fas fa-circle-exclamation"></i><div>${esc(o.note)}</div></div>` : ''}

      ${o.slipFileId ? `<div class="card slip"><div class="between"><b>สลิป</b>${d.slip ? '' : '<button class="btn sm light" id="loadSlip">ดูสลิป</button>'}</div>
        ${o.slipCheck && o.slipCheck !== 'checking' ? `<div class="box ${o.slipCheck === 'pass' ? 'okbox' : 'warnbox'} small"><i class="fas fa-${o.slipCheck === 'pass' ? 'circle-check' : 'triangle-exclamation'}"></i><div><b>ตรวจอัตโนมัติ: ${esc({ pass: 'ผ่าน', flag: 'ต้องตรวจ', retry: 'รอธนาคาร ตรวจซ้ำอัตโนมัติ', noqr: 'ไม่พบ QR', manual: 'ตรวจอัตโนมัติไม่ได้' }[o.slipCheck] || o.slipCheck)}</b>${o.slipCheckNote ? '<br>' + esc(o.slipCheckNote) : ''}</div></div>` : ''}
        <div id="slipBox">${d.slip ? `<img src="${d.slip}" alt="slip" style="margin-top:8px">` : ''}</div></div>` : ''}

      ${['slip_review', 'pending_slip', 'paid', 'in_progress'].indexOf(st) >= 0 ? `<div class="card od-act">
        ${st === 'slip_review' ? `<div class="od-act-h">ตรวจสลิปแล้วเลือก</div><div class="btns two">${btn('approve', '', '<i class="fas fa-circle-check"></i> สลิปถูกต้อง')}${btn('reject', 'danger', '<i class="fas fa-xmark"></i> ไม่ผ่าน')}</div>` : ''}
        ${st === 'pending_slip' ? `<div class="od-act-h">รอผู้ใช้โอนเงิน</div><div class="btns two">${btn('approve', 'ghost', 'อนุมัติโดยไม่มีสลิป')}${btn('waiveApprove', 'ghost', '<i class="fas fa-gift"></i> อนุมัติฟรี ไม่คิดเงิน')}</div>` : ''}
        ${st === 'slip_review' ? `<div class="btns">${btn('waiveApprove', 'ghost', '<i class="fas fa-gift"></i> อนุมัติฟรี ไม่คิดเงิน (ไม่ใช้สลิปนี้)')}</div>` : ''}
        ${st === 'paid' ? `<div class="od-act-h" id="actH"><i class="fas fa-hourglass-half"></i> รอเริ่มกรอก — กดรับงาน หรือดาวน์โหลด/คัดลอก CSV / แสดงบัญชี SMART (รับงานให้อัตโนมัติ)</div><button class="btn block big-btn" id="claim"><i class="fas fa-hand"></i> รับงานนี้</button>` : ''}
        ${st === 'in_progress' ? `<div class="od-act-h"><i class="fas fa-user-check"></i> ${esc(o.assignee || '—')} กำลังกรอก</div>` : ''}
        ${st === 'paid' || st === 'in_progress' ? `<div class="btns two">${btn('done', 'green', '<i class="fas fa-check-double"></i> กรอกเสร็จแล้ว')}${st === 'in_progress' ? btn('release', 'ghost', '<i class="fas fa-rotate-left"></i> ปล่อยงาน') : ''}</div>` : ''}
      </div>` : ''}

      ${st === 'paid' || st === 'in_progress' ? `<div class="card"><div class="od-h"><i class="fas fa-file-csv"></i> ไฟล์และบัญชี SMART</div>
        <div class="btns two">${btn('dl', '', '<i class="fas fa-file-arrow-down"></i> ดาวน์โหลด CSV')}${btn('copy', 'light', '<i class="fas fa-copy"></i> คัดลอก CSV')}</div>
        <div class="btns">${d.hasCred ? btn('cred', 'wine', '<i class="fas fa-key"></i> แสดงบัญชี SMART') : '<span class="muted">ผู้ใช้ยังไม่ได้ใส่บัญชี SMART</span>'}</div><div id="credBox"></div>
        <details class="od-steps"><summary><i class="fas fa-list-check"></i> ขั้นตอนกรอก</summary><ol class="steps"><li>เปิด Chrome profile สำหรับลูกค้า แล้ว login SMART ด้วยบัญชีด้านบน</li><li>เปิดเมนู "บันทึกผู้ป่วยใน/ผู้ป่วยนอก"</li><li>Autofill StupidMED: นำเข้า CSV, ตรวจ, รันออโต้</li><li>ตรวจในตาราง SMART ว่าครบ แล้ว logout และกด "กรอกเสร็จแล้ว"</li></ol></details></div>` : ''}

      <div class="card"><div class="od-h"><i class="fas fa-layer-group"></i> บล็อก</div>
        ${info('calendar-plus', 'วันขึ้นกอง', esc(be(b.rotStart) || ''))}
        ${info('calendar-check', 'วันลงกอง', esc(be(b.rotEnd) || ''))}
        ${info('location-dot', 'สถานที่', esc(optText(O.site, b.site) || ''))}
        ${info('stethoscope', 'Setting', esc(b.setting || ''))}
        ${info('user-doctor', 'อาจารย์', esc(b.advisor || 'ไม่ระบุ'))}
        ${info('book', 'Log book / EPA', (b.logBook === '1' ? 'เก็บ' : 'ไม่เก็บ') + ' / ' + (b.epa === '1' ? 'เก็บ' : 'ไม่เก็บ'))}
        ${info('inbox', 'งานเข้า', esc(beT(o.createdAt)))}
        ${info('receipt', 'ส่งสลิป', esc(beT(o.slipAt)))}
        ${info('circle-check', 'อนุมัติโดย', esc((o.approvedBy || '') + (o.approvedAt ? ' · ' + beT(o.approvedAt) : '')))}
        ${info('hand', 'กดรับงาน', esc(beT(o.claimedAt)))}
        ${info('user-check', 'ผู้รับงาน', esc(o.assignee || ''))}
        ${info('flag-checkered', 'กรอกเสร็จ', esc(beT(o.doneAt)))}
        ${waived ? info('gift', 'ค่าบริการ', 'ฟรี — ไม่นับรวมยอด') : ''}
      </div>

      <div class="card flush"><div class="od-h pad"><i class="fas fa-notes-medical"></i> เคส <span class="count">${d.cases.length}</span></div>
        ${d.cases.map((c, i) => `<div class="od-case">
          <span class="od-n">${i + 1}</span>
          <div class="od-cb">
            <div class="od-c1"><b class="mono">HN ${esc(c.hn)}</b><span class="tag ${ptCls(c)}">${ptShort(c)}</span><span class="muted small">${range(c.careStart, c.careEnd)}</span></div>
            <div class="od-dx">${esc(c.diagnosis || 'ไม่มี Dx')}</div>
            <div class="od-c3"><span class="mono">${esc(c.icd10 || '—')}</span> · กลุ่ม ${esc(c.diseaseGroup || '—')}${c.advisor && c.advisor !== b.advisor ? ' · ' + esc(c.advisor) : ''}</div>
            ${c.missing.length ? `<div class="miss">ขาด: ${esc(c.missing.join(', '))}</div>` : ''}
          </div></div>`).join('')}
      </div>

      <div class="card flush od-more">
        <button class="od-li" id="toUser"><i class="fas fa-user-gear"></i><span>จัดการบล็อก/เคส/งานทั้งหมดของผู้ใช้คนนี้</span><i class="fas fa-chevron-right chev"></i></button>
        ${['paid', 'in_progress', 'done'].indexOf(st) >= 0 ? `<button class="od-li" id="waive"><i class="fas fa-gift"></i><span>${waived ? 'ยกเลิกงานฟรี (กลับไปคิดเงินตามยอด)' : 'ทำเป็นงานฟรี ไม่คิดเงิน'}<small>${waived ? 'ยอด ' + (Number(o.amount) || 0).toLocaleString() + ' บาท จะกลับไปนับในรายได้' : 'ไม่นับยอดงานนี้ในรายได้ (ไม่แจ้งผู้ใช้)'}</small></span><i class="fas fa-chevron-right chev"></i></button>` : ''}
        ${st !== 'done' && st !== 'cancelled' ? `<button class="od-li danger" id="cancel"><i class="fas fa-ban"></i><span>ยกเลิกงาน (คืนเคสให้ผู้ใช้)</span><i class="fas fa-chevron-right chev"></i></button>` : ''}
        ${(st === 'done' || st === 'cancelled') ? `<button class="od-li" id="delOrder"><i class="fas fa-trash-can"></i><span>ลบงานนี้ออกจากรายการ</span><i class="fas fa-chevron-right chev"></i></button>` : ''}
        ${(st === 'done' || st === 'cancelled') && b.blockId ? `<button class="od-li danger" id="delBlock"><i class="fas fa-trash"></i><span>ลบบล็อก ${esc(b.course)} ของผู้ใช้ (รวมเคสทั้งหมด)<small>ลบ HN/Dx ออกจากระบบ แจ้งผู้ใช้ในแชท ประวัติงานยังอยู่</small></span><i class="fas fa-chevron-right chev"></i></button>` : ''}
      </div>`;

    const act = (id, fn) => { const n = $('#' + id); if (n) n.onclick = async () => { try { n.disabled = true; await fn(); } catch (err) { toast(err.message, true); n.disabled = false; } }; };
    const reload = () => { Object.keys(AC).forEach(k => delete AC[k]); go('admin', { o: orderId }, true); };
    act('loadSlip', async () => { $('#slipBox').innerHTML = '<div class="muted">กำลังโหลด…</div>'; const src = await api('adminSlip', { orderId }); $('#slipBox').innerHTML = `<img src="${src}" alt="slip" style="margin-top:8px">`; });
    act('approve', async () => { if (st === 'pending_slip' && !confirm('อนุมัติโดยยังไม่มีสลิป?')) throw new Error('ยกเลิก'); await api('adminApprove', { orderId }); toast('อนุมัติแล้ว แจ้งผู้ใช้แล้ว'); reload(); });
    act('reject', async () => { const note = prompt('เหตุผลที่สลิปไม่ผ่าน (ส่งให้ผู้ใช้)', 'ยอดเงินไม่ตรง'); if (note == null) throw new Error('ยกเลิก'); await api('adminReject', { orderId, note }); toast('แจ้งผู้ใช้แล้ว'); reload(); });
    act('waiveApprove', async () => {
      if (!confirm(`อนุมัติงาน ${o.orderId} แบบฟรี?\n• ไม่ต้องโอน เข้าคิวกรอกทันที (แจ้งผู้ใช้ในแชท)\n• ไม่นับยอดงานนี้ในรายได้`)) throw new Error('ยกเลิก');
      await api('adminWaive', { orderId, on: true }); toast('อนุมัติฟรีแล้ว แจ้งผู้ใช้แล้ว'); reload();
    });
    act('waive', async () => {
      if (!confirm(waived ? `ยกเลิกงานฟรี ${o.orderId}? ยอด ${(Number(o.amount) || 0).toLocaleString()} บาทจะกลับไปนับในรายได้` : `ทำงาน ${o.orderId} เป็นงานฟรี ไม่คิดเงิน?\nยอดงานนี้จะไม่ถูกนับรวมในรายได้`)) throw new Error('ยกเลิก');
      await api('adminWaive', { orderId, on: !waived }); toast(waived ? 'กลับไปคิดเงินแล้ว' : 'ทำเป็นงานฟรีแล้ว'); reload();
    });
    // เริ่มกรอก (ดาวน์โหลด/คัดลอก CSV / แสดงบัญชี) = รับงานอัตโนมัติ
    let seen = d.cases.map(c => c.caseId);
    const started = r => {
      if (r && r.caseIds) seen = r.caseIds;
      if (r && r.started) {
        toast('เริ่มกรอกแล้ว — รับงานให้อัตโนมัติ');
        Object.keys(AC).forEach(k => delete AC[k]);
        const h = $('#actH'); if (h) h.innerHTML = `<i class="fas fa-user-check"></i> ${esc(S.me.lineName || 'คุณ')} กำลังกรอก`;
        const t = $('.od-st'); if (t) t.textContent = ST_TH.in_progress;
        const cb = $('#claim'); if (cb) cb.remove();
      }
    };
    act('claim', async () => { await api('adminClaim', { orderId }); toast('รับงานแล้ว — เคสที่ผู้ใช้สั่งเพิ่มจะเป็นงานใหม่'); reload(); });
    act('release', async () => { if (!confirm(`ปล่อยงาน ${o.orderId} กลับไปรอเริ่มกรอก?\n(ใช้เมื่อยังไม่ได้เริ่มกรอกจริง — ผู้ใช้สั่งเคสเพิ่มจะรวมเข้างานนี้ได้อีก)`)) throw new Error('ยกเลิก'); await api('adminRelease', { orderId }); reload(); });
    act('done', async () => { const note = prompt('ปิดงาน — หมายเหตุถึงผู้ใช้ (เว้นว่างได้)', ''); if (note == null) throw new Error('ยกเลิก'); await api('adminDone', { orderId, note, seen }); toast('ปิดงานแล้ว'); reload(); });
    act('delBlock', async () => {
      if (!confirm(`ลบบล็อก ${b.course} ${b.courseName || ''} ของ ${u.fullName || u.displayName || ''} และเคสทั้งหมด?\nลบแล้วกู้คืนไม่ได้`)) throw new Error('ยกเลิก');
      const r = await api('adminDeleteBlock', { blockId: b.blockId });
      toast(`ลบแล้ว (${r.cases} เคส) แจ้งผู้ใช้แล้ว`); reload();
    });
    act('toUser', async () => go('admin', { u: o.userId }));
    act('delOrder', async () => {
      if (!confirm(`ลบงาน ${o.orderId} ออกจากรายการ?\n(ไม่ลบบล็อก/เคส — ลบเคสได้ในหน้าจัดการผู้ใช้)`)) throw new Error('ยกเลิก');
      await api('adminDeleteItems', { userId: o.userId, orderIds: [o.orderId], notify: false });
      Object.keys(AC).forEach(k => delete AC[k]); toast('ลบงานแล้ว'); go('admin', {}, true);
    });
    act('cancel', async () => { const note = prompt('เหตุผลที่ยกเลิก (ส่งให้ผู้ใช้)', ''); if (note == null) throw new Error('ยกเลิก'); await api('adminCancel', { orderId, note }); toast('ยกเลิกแล้ว'); reload(); });
    act('dl', async () => {
      const r = await api('adminStart', { orderId });   // CSV ล่าสุด (เผื่อมีเคสรวมเข้ามาหลังเปิดหน้า)
      const url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = r.csvName; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000); $('#dl').disabled = false;
      started(r); if (r.csv !== d.csv) toast(`งานนี้มีเคสเปลี่ยนไป (ตอนนี้ ${r.caseIds.length} เคส) — โหลดหน้าใหม่เพื่อดูรายการ`, true);
    });
    act('copy', async () => {
      await navigator.clipboard.writeText(d.csv.replace(/^﻿/, ''));   // คัดลอกก่อน (ต้องอยู่ในจังหวะกดปุ่ม)
      const r = await api('adminStart', { orderId });
      if (r.csv !== d.csv) { try { await navigator.clipboard.writeText(r.csv.replace(/^﻿/, '')); } catch (e) {} toast(`งานนี้มีเคสเปลี่ยนไป (ตอนนี้ ${r.caseIds.length} เคส) — คัดลอกชุดใหม่แล้ว โหลดหน้าใหม่เพื่อดูรายการ`, true); }
      else toast('คัดลอกแล้ว');
      started(r); $('#copy').disabled = false;
    });
    act('cred', async () => {
      const c = await api('adminCred', { orderId });
      started(c);
      $('#credBox').innerHTML = `<div class="cred"><div class="lbl">Username</div><div class="between" style="align-items:center"><span class="mono">${esc(c.smartUser)}</span><button class="btn sm light" data-cp="u"><i class="fas fa-copy"></i></button></div>
        <div class="lbl" style="margin-top:10px">Password</div><div class="between" style="align-items:center"><span class="mono">${esc(c.smartPass)}</span><button class="btn sm light" data-cp="p"><i class="fas fa-copy"></i></button></div></div>`;
      $('#credBox').onclick = async e => { const t = e.target.closest('[data-cp]'); if (t) { await navigator.clipboard.writeText(t.dataset.cp === 'u' ? c.smartUser : c.smartPass); toast('คัดลอกแล้ว'); } };
    });
    if (st === 'slip_review' && !d.slip && $('#loadSlip')) $('#loadSlip').click();
  }

  // ------------------------------------------------------------ boot
  async function boot() {
    let ready, fail;
    S.ready = new Promise((a, b) => { ready = a; fail = b; });
    S.ready.catch(() => {});
    // เปิดผ่าน liff.line.me รอบแรกจะมี liff.state แล้ว LINE พาไปหน้าจริงอีกรอบ → ไม่ต้องวาดจากแคชรอบนี้
    const firstHop = /[?&]liff\.state=/.test(location.search);
    const lastUid = store.get('smd:lastUid', '');
    const cached = !firstHop && lastUid ? readCache(lastUid) : null;
    let shown = false;
    if (cached && cached.me) {   // วาดจากข้อมูลเดิมในเครื่องทันที ไม่ต้องรอ LINE/เซิร์ฟเวอร์
      S.uid = lastUid; S.me = cached.me; S.dash = cached.dash || null; dashAt = Date.now();   // boot จะดึงใหม่ให้เอง
      showWho(); render(); shown = true;
    }
    try {
      if (C.MOCK_LIFF) {
        const uid = new URLSearchParams(location.search).get('mockUser') || store.get('mockUser', 'Ustu');
        store.set('mockUser', uid);
        window.liff = { init: async () => {}, isLoggedIn: () => true, getIDToken: () => 'mock:' + uid + ':' + uid, getDecodedIDToken: () => ({ sub: uid }), isInClient: () => false, closeWindow: () => {}, openWindow: o => window.open(o.url) };
      }
      await liff.init({ liffId: C.LIFF_ID });
      if (!liff.isLoggedIn()) { liff.login({ redirectUri: location.href }); return; }
      if (!tokenFresh() && relogin()) return;   // token เก่าค้างในเครื่อง (เปิดในคอมแล้วทิ้งไว้เกิน 1 ชม.)
      S.idToken = liff.getIDToken();
      const tokUid = (liff.getDecodedIDToken && liff.getDecodedIDToken() || {}).sub || '';
      ready();
      const sameUser = !shown || !tokUid || tokUid === lastUid;
      if (!sameUser) { S.me = null; S.dash = null; }
      const before = JSON.stringify([S.me, S.dash]);
      const m = mutSeq;
      let r;
      try { r = await api('boot'); }
      catch (err) {   // Code.gs ตัวเก่ายังไม่มี boot → เรียกแบบเดิม 2 รอบ
        if (!/unknown action/.test(err.message)) throw err;
        const me = await api('me');
        r = { me, dash: me.user ? await api('dashboard') : null };
      }
      S.uid = r.me.userId; store.set('smd:lastUid', S.uid);
      S.me = r.me;
      if (m === mutSeq) { if (r.dash) setDash(r.dash); else { S.dash = null; saveCache(); } }
      showWho();
      if (!shown || !sameUser) render();
      else if (JSON.stringify([S.me, S.dash]) !== before) quietRerender(viewSeq);
    } catch (e) {
      fail(e);
      if (shown) return toast(e.message, true);
      app.innerHTML = `<div class="card"><b>เปิดไม่สำเร็จ</b><div class="muted">${esc(e.message)}</div><div class="btns"><button class="btn" onclick="location.reload()">ลองใหม่</button></div></div>`;
    }
  }
  boot();
})();
