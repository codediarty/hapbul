/*! 문서빌드업: 메뉴, 의뢰 창(분야 고르기, 요청사항, 참고 파일), 결제 이동
 * 결제 전에는 아무것도 서버로 보내지 않는다. 요청사항과 참고 파일은 이 브라우저(IndexedDB)에만 잠시 맡겨 두고
 * 성균관컨설팅(아임웹) 결제 페이지로 간다. 결제를 마치고 /order/ 로 돌아오면 order.js 가 주문번호와 함께 접수한다.
 */
(function () {
  'use strict';
  var B = window.BU || { cats: {}, order: [] }, d = document, root = d.documentElement;
  var $ = function (id) { return d.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ls = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };
  var ss = function (k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } };
  function size(n) { return n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB'; }

  /* ---------- 결제 전 의뢰서 보관 (IndexedDB, 안 되면 글만 localStorage) ---------- */
  var Store = (function () {
    var NAME = 'buildup', ST = 'req', db = null;
    function open() {
      return new Promise(function (res, rej) {
        if (db) { res(db); return; }
        if (!window.indexedDB) { rej(new Error('noidb')); return; }
        var r;
        try { r = indexedDB.open(NAME, 1); } catch (e) { rej(e); return; }
        r.onupgradeneeded = function () { try { r.result.createObjectStore(ST); } catch (e) { /* 이미 있음 */ } };
        r.onsuccess = function () { db = r.result; res(db); };
        r.onerror = function () { rej(r.error || new Error('idb')); };
        r.onblocked = function () { rej(new Error('blocked')); };
      });
    }
    function tx(mode, fn) {
      return open().then(function (x) {
        return new Promise(function (res, rej) {
          var t = x.transaction(ST, mode), q = fn(t.objectStore(ST)), out;
          if (q) q.onsuccess = function () { out = q.result; };
          t.oncomplete = function () { res(out); };
          t.onerror = t.onabort = function () { rej(t.error || new Error('tx')); };
        });
      });
    }
    return {
      put: function (k, v) { return tx('readwrite', function (s) { return s.put(v, k); }); },
      get: function (k) { return tx('readonly', function (s) { return s.get(k); }).catch(function () { return null; }); },
      del: function (k) { return tx('readwrite', function (s) { return s.delete(k); }).catch(function () { return null; }); }
    };
  })();
  function receipt() {
    var day = new Date(Date.now() + 9 * 3600000).toISOString().slice(2, 10).replace(/-/g, ''), r = '';
    try { var a = new Uint8Array(2); crypto.getRandomValues(a); r = ('0' + a[0].toString(16)).slice(-2) + ('0' + a[1].toString(16)).slice(-2); }
    catch (e) { r = ('000' + Math.floor(Math.random() * 65536).toString(16)).slice(-4); }
    return 'BU-' + day + '-' + r.toUpperCase();
  }
  function readBuf(f) {
    if (f.arrayBuffer) return f.arrayBuffer();
    return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = function () { rej(fr.error); }; fr.readAsArrayBuffer(f); });
  }
  window.BUStore = Store;
  window.BUUtil = { esc: esc, ls: ls, ss: ss, size: size, readBuf: readBuf, receipt: receipt };

  /* ---------- 머리글: 스크롤 그림자, 모바일 메뉴 ---------- */
  var top = d.querySelector('.top'), nav = $('nav'), menuBtn = $('menuBtn');
  function onScroll() { if (top) top.classList.toggle('is-scrolled', (window.scrollY || root.scrollTop) > 4); }
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  function menu(open) {
    if (!nav || !menuBtn) return;
    nav.classList.toggle('is-open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
  }
  if (menuBtn) menuBtn.addEventListener('click', function () { menu(!nav.classList.contains('is-open')); });
  d.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && nav && nav.classList.contains('is-open')) { menu(false); menuBtn.focus(); } });
  d.addEventListener('click', function (ev) { if (nav && nav.classList.contains('is-open') && !ev.target.closest('.nav, #menuBtn')) menu(false); });

  /* ---------- 의뢰 창 ---------- */
  var sheet = $('sheet'), form = $('shForm');
  if (!sheet || !form) return;
  var req = $('shReq'), payBtn = $('shPay'), fileIn = $('shFile'), drop = $('shDrop');
  var cur = '', files = [], pushed = false, hashOpen = false, saveT = 0;
  var pageCat = (function () { var a = d.querySelector('a[href="#order"][data-cat]'); return a ? a.getAttribute('data-cat') : ''; })();
  var LOGO = $('shIco') ? $('shIco').innerHTML : '';

  function showErr(id, msg) { var el = $(id); if (!el) return; el.innerHTML = msg || ''; el.hidden = !msg; el.classList.remove('is-info'); }
  function count() {
    var n = req.value.trim().length, el = $('shCount');
    el.textContent = n ? n.toLocaleString('ko-KR') + '자' + (req.value.replace(/\s/g, '').length < B.minReq ? ', 조금만 더 적어 주세요' : '') : '0자';
  }
  function pickStep() {
    cur = '';
    $('shPick').hidden = false; $('shWrite').hidden = true; $('shFoot').hidden = true; $('shBack').hidden = true;
    $('shIco').innerHTML = LOGO; $('shIco').classList.add('is-mark');
    $('shTitle').textContent = '무엇을 맡기시겠어요?';
    $('shSub').textContent = '분야를 고르면 바로 요청사항을 적을 수 있어요.';
  }
  function writeStep(cat) {
    var c = B.cats[cat]; if (!c) { pickStep(); return; }
    cur = cat;
    $('shPick').hidden = true; $('shWrite').hidden = false; $('shFoot').hidden = false; $('shBack').hidden = false;
    $('shIco').innerHTML = c.icon; $('shIco').classList.remove('is-mark');
    $('shTitle').textContent = c.name + ' 초안 의뢰';
    $('shSub').innerHTML = '<b>' + esc(c.priceText) + '</b>, 보통 ' + c.days + '일 안에 받아요';
    $('shChips').innerHTML = c.chips.map(function (x) { return '<button type="button" data-chip="' + esc(x) + '">' + esc(x) + '</button>'; }).join('');
    req.placeholder = c.ph;
    req.value = ls('bu:req:' + cat) || '';
    req.classList.remove('is-bad');
    showErr('shErr', ''); showErr('shFileErr', '');
    payBtn.disabled = false;
    payBtn.innerHTML = esc(c.priceText) + ' 결제하고 의뢰하기';
    count(); renderFiles();
    sheet.querySelector('.sh-b').scrollTop = 0;
  }
  function openSheet(cat) {
    if (cat && B.cats[cat]) writeStep(cat); else pickStep();
    if (!sheet.open) {
      if (typeof sheet.showModal === 'function') { try { sheet.showModal(); } catch (e) { sheet.setAttribute('open', ''); } }
      else sheet.setAttribute('open', '');
      root.classList.add('sheet-open');
      hashOpen = location.hash === '#order';
      if (!hashOpen) { try { history.pushState({ buSheet: 1 }, '', location.pathname + location.search + '#order'); pushed = true; } catch (e) { pushed = false; } }
    }
    setTimeout(function () {
      try {
        if (cur && !req.value) req.focus({ preventScroll: true });
        else if (cur) { req.focus({ preventScroll: true }); req.setSelectionRange(req.value.length, req.value.length); }
        else { var first = sheet.querySelector('.sh-pick .pk'); if (first) first.focus({ preventScroll: true }); }
      } catch (e) { /* 무시 */ }
    }, matchMedia('(max-width: 760px)').matches ? 320 : 60);
  }
  function closeSheet(fromPop) {
    if (!sheet.open) return;
    if (typeof sheet.close === 'function') { try { sheet.close(); } catch (e) { sheet.removeAttribute('open'); } } else sheet.removeAttribute('open');
    root.classList.remove('sheet-open');
    if (pushed && !fromPop) { pushed = false; try { history.back(); } catch (e) { /* 무시 */ } }
    else if (hashOpen || location.hash === '#order') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* 무시 */ } }
    pushed = false; hashOpen = false;
  }
  addEventListener('popstate', function () { if (sheet.open) { pushed = false; closeSheet(true); } });
  sheet.addEventListener('cancel', function (ev) { ev.preventDefault(); closeSheet(); });
  sheet.addEventListener('click', function (ev) {
    if (ev.target !== sheet) return;
    var r = sheet.getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) closeSheet();
  });
  $('shClose').addEventListener('click', function () { closeSheet(); });
  $('shBack').addEventListener('click', function () { pickStep(); var f = sheet.querySelector('.sh-pick .pk'); if (f) f.focus(); });

  // 분야 카드, 의뢰 버튼: 링크라서 스크립트가 없으면 분야 안내 화면으로 간다
  d.addEventListener('click', function (ev) {
    var a = ev.target.closest('[data-cat]');
    if (!a || ev.defaultPrevented || ev.button > 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    var cat = a.getAttribute('data-cat') || '';
    if (a.closest('#sheet')) { if (cat) { ev.preventDefault(); writeStep(cat); setTimeout(function () { try { req.focus({ preventScroll: true }); } catch (e) { req.focus(); } }, 30); } return; }
    ev.preventDefault();
    if (nav) menu(false);
    openSheet(cat || (a.closest('.dock') ? pageCat : ''));
  });

  // 자주 쓰는 항목 넣기
  $('shChips').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-chip]'); if (!b) return;
    var label = b.getAttribute('data-chip'), v = req.value, re = new RegExp('(^|\\n)' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:[^\\n]*', ''), m = re.exec(v), pos;
    if (m) pos = m.index + m[0].length;
    else { var pre = v && !/\n$/.test(v) ? '\n' : ''; req.value = v + pre + label + ': '; pos = req.value.length; }
    try { req.focus({ preventScroll: true }); } catch (e) { req.focus(); }
    req.setSelectionRange(pos, pos);
    save(); count();
  });
  function save() { if (cur) ls('bu:req:' + cur, req.value ? req.value : null); }
  req.addEventListener('input', function () { req.classList.remove('is-bad'); showErr('shErr', ''); count(); clearTimeout(saveT); saveT = setTimeout(save, 250); });

  // 참고 파일
  function renderFiles() {
    var el = $('shFiles');
    el.innerHTML = files.map(function (f, i) {
      return '<li><span class="fn">' + esc(f.name) + '</span><span class="fs">' + size(f.size) + '</span><button type="button" data-rm="' + i + '" aria-label="' + esc(f.name) + ' 빼기">' + (B.icons ? B.icons.x : '×') + '</button></li>';
    }).join('');
  }
  function addFiles(list) {
    showErr('shFileErr', '');
    var msg = '', total = files.reduce(function (s, f) { return s + f.size; }, 0);
    Array.prototype.forEach.call(list || [], function (f) {
      if (!f || !f.size) { msg = '빈 파일은 올릴 수 없어요.'; return; }
      if (files.some(function (x) { return x.name === f.name && x.size === f.size; })) return;
      if (files.length >= B.maxFiles) { msg = '참고 파일은 ' + B.maxFiles + '개까지 올릴 수 있어요. 여러 파일은 압축(zip)해서 하나로 올려 주세요.'; return; }
      if (total + f.size > B.maxBytes) { msg = '참고 파일은 모두 합쳐 ' + Math.round(B.maxBytes / 1048576) + 'MB까지 올릴 수 있어요. 더 큰 자료는 결제 뒤 받는 접수 확인 메일에 답장으로 보내 주세요.'; return; }
      files.push(f); total += f.size;
    });
    renderFiles();
    if (msg) showErr('shFileErr', msg);
  }
  drop.addEventListener('click', function () { fileIn.click(); });
  fileIn.addEventListener('change', function () { addFiles(fileIn.files); fileIn.value = ''; });
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (ev) { ev.preventDefault(); drop.classList.add('is-over'); }); });
  ['dragleave', 'dragend', 'drop'].forEach(function (t) { drop.addEventListener(t, function () { drop.classList.remove('is-over'); }); });
  drop.addEventListener('drop', function (ev) { ev.preventDefault(); if (ev.dataTransfer) addFiles(ev.dataTransfer.files); });
  sheet.addEventListener('dragover', function (ev) { ev.preventDefault(); });
  sheet.addEventListener('drop', function (ev) { ev.preventDefault(); if (cur && ev.dataTransfer && !ev.target.closest('#shDrop')) addFiles(ev.dataTransfer.files); });
  $('shFiles').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-rm]'); if (!b) return; files.splice(Number(b.getAttribute('data-rm')), 1); renderFiles(); showErr('shFileErr', ''); });

  // 결제하고 의뢰하기
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var c = B.cats[cur]; if (!c) return;
    var text = req.value.trim();
    if (text.replace(/\s/g, '').length < B.minReq) {
      req.classList.add('is-bad');
      showErr('shErr', text ? '조금만 더 자세히 적어 주세요. 주제, 분량, 마감일을 알려 주시면 바로 시작할 수 있어요.' : '무엇이 필요한지 요청사항을 적어 주세요. 위의 항목을 눌러 채우면 쉬워요.');
      try { req.focus(); } catch (e) { /* 무시 */ }
      return;
    }
    if (!c.payUrl) {
      // 결제 상품이 아직 없을 때: 요청사항을 담은 메일을 열어 운영자에게 보내게 한다
      var mail = 'mailto:' + B.contact + '?subject=' + encodeURIComponent('[문서빌드업 의뢰] ' + c.name + ' ' + c.priceText) + '&body=' + encodeURIComponent(text + '\n\n(참고 파일이 있으면 이 메일에 첨부해 주세요)');
      showErr('shErr', '지금 결제 연결을 마무리하고 있어요. <a href="' + mail + '">이 요청사항을 메일로 보내기</a>를 누르면 결제 안내를 바로 보내 드릴게요.');
      $('shErr').classList.add('is-info');
      return;
    }
    save();
    payBtn.disabled = true; payBtn.textContent = '결제 페이지로 이동하고 있어요';
    var rec = { v: 1, receipt: receipt(), cat: cur, req: text, at: Date.now(), files: [] };
    var list = files.slice();
    Promise.all(list.map(function (f) { return readBuf(f).then(function (buf) { return { name: f.name, type: f.type || '', size: f.size, buf: buf }; }); }))
      .then(function (arr) { rec.files = arr; return Store.put('pending', rec); })
      .then(function () { ls('bu:pend', null); }, function () {
        // 이 브라우저가 파일을 맡아 두지 못하면 글만 남긴다. 파일은 접수 화면에서 다시 올린다
        var lite = { v: 1, receipt: rec.receipt, cat: rec.cat, req: rec.req, at: rec.at, files: [], lost: list.map(function (f) { return f.name; }) };
        ls('bu:pend', JSON.stringify(lite));
        return Store.put('pending', lite).catch(function () { return null; });
      })
      .then(function () {
        ss('bu:pay', JSON.stringify({ receipt: rec.receipt, cat: rec.cat, at: rec.at }));
        location.href = c.payUrl;
      });
  });
  // 결제 화면에서 뒤로 돌아왔을 때 버튼을 되살린다
  addEventListener('pageshow', function (ev) { if (ev.persisted && cur && B.cats[cur]) { payBtn.disabled = false; payBtn.innerHTML = esc(B.cats[cur].priceText) + ' 결제하고 의뢰하기'; } });

  /* ---------- 모바일 아래 버튼 ---------- */
  var dock = $('dock'), anchor = $('pick') || d.querySelector('.ph') || d.querySelector('.hero');
  if (dock && anchor && 'IntersectionObserver' in window) {
    var footer = d.querySelector('.foot'), inView = true, footView = false;
    var upd = function () { var on = !inView && !footView && !d.getElementById('orderPage'); dock.classList.toggle('is-on', on); d.body.classList.toggle('has-dock', !d.getElementById('orderPage')); };
    new IntersectionObserver(function (es) { inView = es[0].isIntersecting; upd(); }, { rootMargin: '0px 0px -10% 0px' }).observe(anchor);
    if (footer) new IntersectionObserver(function (es) { footView = es[0].isIntersecting; upd(); }).observe(footer);
  }

  // 주소가 #order 로 끝나면(결제 화면에서 돌아옴, 공유 링크) 이 화면의 분야로 의뢰 창을 연다
  if (location.hash === '#order') openSheet(pageCat);
})();


/* 실시간 현황판 신호(2026.11.26 · 현황판 1.0.0): 들어옴 · 화면을 보는 동안 30초마다 머묾 · 나감.
   글 · 이름 · 메일 · 토큰 코드는 보내지 않음(이 브라우저의 무작위 번호 · 본 쪽 주소 · 들어온 사이트 이름만). 검색 로봇은 보내지 않음. 실패해도 화면에 영향 없음 */
(function () {
  try {
    if (window.__lvOn) return; window.__lvOn = 1;
    if (Date.now() < Date.UTC(2026, 10, 26, 15, 0)) return;   // 2026.11.27 00:00(한국)부터 셈(대표 11.27 결정, 개인정보처리방침 11.26 알림 · 처음엔 12.03)
    var U = "https://script.google.com/macros/s/AKfycbynqa4gSpMjYlnOHPH6xaM3d2vys7aVMJHLuxQL_9osna0026p-Z6uywH2d4d0fzUbK_w/exec";
    var d = document, l = location, nav = navigator, S = null;
    if (nav.webdriver || /bot|crawl|spider|slurp|lighthouse|headless|facebookexternalhit|yeti|daumoa/i.test(nav.userAgent || "")) return;
    var host = l.hostname.replace(/^www\./, "");
    if (!/\./.test(host) || /localhost|127\.0\.0\.1|github\.io$/.test(host)) return;
    try { S = window.localStorage; } catch (e0) { S = null; }
    var gt = function (k) { try { return S ? S.getItem(k) : null; } catch (e) { return null; } };
    var st = function (k, v) { try { if (S) S.setItem(k, v); } catch (e) { /* 무시 */ } };
    var v = gt("lv_id"), f = 0;
    if (!v) { v = (Math.random().toString(36).slice(2, 10) + Date.now().toString(36)).slice(0, 16); f = 1; }   // 1.1: 저장은 들어옴을 보낼 때
    var day = new Date(Date.now() + 324e5).toISOString().slice(0, 10), n = gt("lv_day") !== day ? 1 : 0;
    var rf = ""; try { rf = d.referrer ? new URL(d.referrer).hostname.replace(/^www\./, "") : ""; } catch (e1) { rf = ""; }
    if (rf === host) rf = "";
    var send = function (t, x) {
      var q = U + "?a=h&t=" + t + "&s=" + encodeURIComponent(host) + "&v=" + v + "&p=" + encodeURIComponent(l.pathname.slice(0, 80)) + (x || "");
      try { if (nav.sendBeacon && nav.sendBeacon(q)) return; } catch (e2) { /* 아래로 */ }
      try { fetch(q, { method: "POST", mode: "no-cors", keepalive: true }); } catch (e3) { /* 무시 */ }
    };
    var c = 0, timer = 0, on = false;
    var beat = function () { if (d.visibilityState !== "visible") return; if (++c > 120) { clearInterval(timer); return; } send("h"); };
    var start = function () { if (on) return; on = true; if (f) st("lv_id", v); if (n) st("lv_day", day); send("v", "&n=" + n + "&f=" + f + "&r=" + encodeURIComponent(rf)); timer = setInterval(beat, 30000); };
    d.addEventListener("visibilitychange", function () { if (!on) return; send(d.visibilityState === "visible" ? "h" : "x"); });
    addEventListener("pagehide", function () { if (!on && !d.prerendering) start(); if (on) send("x"); });   // 1.1: 다 뜨기 전에 나가도 들어옴은 보냄
    var go = function () { setTimeout(start, 300); };
    var ready = function () { if (d.prerendering) d.addEventListener("prerenderingchange", go, { once: true }); else go(); };   // 1.1: 미리 열어 둔 쪽은 실제로 볼 때부터
    if (d.readyState === "loading") d.addEventListener("DOMContentLoaded", ready); else ready();   // 1.1: 쪽이 다 뜨기(load)를 기다리지 않음
  } catch (e) { /* 신호 실패는 무시 */ }
})();
