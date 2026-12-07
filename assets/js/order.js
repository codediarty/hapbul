/*! 문서빌드업 결제 후 의뢰 접수 (/order/)
 * 아임웹 결제 완료 화면의 공통 코드가 /order/?no=주문번호&p=bu-분야&c=주문코드&from=pay 로 돌려보낸다.
 * 이 화면은 결제 전에 이 브라우저에 맡겨 둔 의뢰서(요청사항, 참고 파일)를 주문번호와 함께 접수 서버로 보낸다.
 * 서버는 아임웹에서 결제를 확인한 뒤 운영자에게 의뢰서와 파일을, 고객에게 접수 확인 메일을 보낸다.
 */
(function () {
  'use strict';
  var B = window.BU || { cats: {} }, S = window.BUStore, U = window.BUUtil;
  var root = document.getElementById('orderPage');
  if (!root || !U || !S) return;
  var $ = function (id) { return document.getElementById(id); }, esc = U.esc, ls = U.ls, ss = U.ss;
  var LEGACY = { report: '합불 합격예측', care: '합불 첨삭(Edit)', bizReport: '합불 사업계획서 합격예측', bizCare: '합불 사업계획서 첨삭(Edit)' };
  var TTL = 3 * 86400000;
  function clean(v) { return String(v || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 40); }
  var q = new URLSearchParams(location.search), qNo = clean(q.get('no')), qP = String(q.get('p') || ''), qC = String(q.get('c') || '').replace(/[^0-9A-Za-z_-]/g, '').slice(0, 60);
  var qCat = /^bu-/.test(qP) && B.cats[qP.slice(3)] ? qP.slice(3) : '', qLegacy = !qCat && LEGACY[qP] ? qP : '';

  function catInfo(cat, legacy) {
    if (legacy) return { key: legacy, name: LEGACY[legacy], priceText: '', days: 3, legacy: true };
    var c = B.cats[cat] || B.cats.report; c.key = B.cats[cat] ? cat : 'report'; return c;
  }
  function show(id) { ['oWork', 'oForm', 'oDone'].forEach(function (k) { $(k).hidden = k !== id; }); }
  function rows(list) { return list.filter(function (x) { return x[1]; }).map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join(''); }
  function firstLine(t) { var s = String(t || '').split('\n').filter(function (x) { return x.trim(); })[0] || ''; return s.length > 60 ? s.slice(0, 58) + '…' : s; }
  function filesText(rec) {
    var n = (rec.files || []).length, tot = (rec.files || []).reduce(function (s, f) { return s + (f.size || 0); }, 0);
    return n ? n + '개 (' + U.size(tot) + ')' : '없음';
  }
  // 영업일(토, 일 제외) n일 뒤 날짜. 공휴일은 따로 빼지 않는다
  function dueText(n) {
    var t = new Date(Date.now() + 9 * 3600000), k = 0;
    while (k < n) { t = new Date(t.getTime() + 86400000); var w = t.getUTCDay(); if (w !== 0 && w !== 6) k++; }
    return (t.getUTCMonth() + 1) + '월 ' + t.getUTCDate() + '일(' + '일월화수목금토'.charAt(t.getUTCDay()) + ')';
  }
  function b64(f) {
    return new Promise(function (res) {
      try {
        var fr = new FileReader();
        fr.onload = function () { res(String(fr.result).split(',')[1] || ''); };
        fr.onerror = function () { res(''); };
        fr.readAsDataURL(f.buf instanceof Blob ? f.buf : new Blob([f.buf], { type: f.type || 'application/octet-stream' }));
      } catch (e) { res(''); }
    });
  }

  /* ---------- 서버로 보내기 ---------- */
  // 답을 못 읽으면(브라우저 정책, 느린 응답) 한 번 더 보내 두고 보낸 것으로 본다. 같은 접수번호는 서버가 거른다
  function post(body) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 60000 + Math.round(body.length / 30000) * 1000);
    return fetch(B.notifyUrl, { method: 'POST', body: body, signal: ctl ? ctl.signal : undefined }).then(function (r) { return r.text(); }).then(function (t) {
      clearTimeout(timer); t = String(t || '').trim();
      // ok:sent | ok:waiting | ok:queued | ok:manual | ok:canceled | dup:<상태> | used | busy | limit | skip | error
      var m = /^(ok|dup)(?::(\w+))?$/.exec(t), st = m ? (m[2] || 'manual') : t;
      return { ok: !!m && st !== 'canceled', status: st };
    }, function () {
      clearTimeout(timer);
      if (navigator.onLine === false) return { ok: false, status: 'offline' };
      try { fetch(B.notifyUrl, { method: 'POST', mode: 'no-cors', body: body }).catch(function () {}); } catch (e) { /* 무시 */ }
      return { ok: true, status: 'unconfirmed' };
    });
  }
  // 진행 막대: 올리는 양으로 걸릴 시간을 어림해 천천히 채운다
  var barT = 0;
  function bar(bytes) {
    var el = $('oBar'), t0 = Date.now(), est = 5000 + bytes / 350;
    clearInterval(barT); el.style.width = '4%';
    barT = setInterval(function () { el.style.width = Math.round(4 + 88 * (1 - Math.exp(-(Date.now() - t0) / est))) + '%'; }, 250);
    return function (ok) { clearInterval(barT); el.style.width = ok ? '100%' : '0'; };
  }
  function send(rec, no, code, via) {
    var c = catInfo(rec.cat, rec.legacy);
    return Promise.all((rec.files || []).map(function (f) { return b64(f).then(function (data) { return { name: f.name, type: f.type, size: f.size, data: data }; }); })).then(function (files) {
      var body = JSON.stringify({
        v: 1, kind: 'bu', receipt: rec.receipt, cat: c.key, legacy: c.legacy ? 1 : 0, catName: c.name, price: c.priceText || '', paid: qCat || qLegacy || '',
        orderNo: no, orderCode: code || '', req: rec.req, files: files.filter(function (f) { return f.data; }), lost: rec.lost || [],
        at: rec.at || 0, sent: Date.now(), via: via, page: location.href.split('?')[0]
      });
      return post(body);
    });
  }
  function done(rec, no, res) {
    ls('bu:sent', JSON.stringify({ no: no, receipt: rec.receipt, cat: rec.cat, legacy: rec.legacy || '', status: res.status, files: (rec.files || []).length, at: Date.now() }));
    S.del('pending'); ls('bu:pend', null); ss('bu:pay', null);
    if (!rec.legacy) ls('bu:req:' + rec.cat, null);
  }
  function failMsg(res) {
    var mail = esc(B.contact || 'contact@skkc.co.kr');
    return res && res.status === 'offline' ? '인터넷 연결이 끊겨 보내지 못했어요. 연결을 확인하고 다시 보내 주세요.'
      : res && res.status === 'limit' ? '지금 접수가 몰려 있어요. 1분 뒤 다시 보내 주세요.'
      : res && res.status === 'busy' ? '접수가 몰리고 있어요. 잠시 뒤 다시 보내 주세요.'
      : res && res.status === 'used' ? '이 주문번호로는 이미 다른 의뢰서가 접수됐어요. 주문 하나에 의뢰 하나를 받습니다. 착오라면 ' + mail + ' 로 주문번호를 알려 주세요.'
      : res && res.status === 'canceled' ? '취소된 주문이에요. 다시 결제한 뒤 접수해 주세요.'
      : res && res.status === 'skip' ? '요청사항이 비어 있거나 접수번호가 올바르지 않아요. 아래에서 다시 적어 보내 주세요.'
      : '의뢰서를 보내지 못했어요. 다시 보내 주세요. 계속 안 되면 ' + mail + ' 로 주문번호와 요청사항을 보내 주시면 바로 시작합니다.';
  }

  /* ---------- 접수 끝 화면 ---------- */
  var poll = 0;
  function finished(info) {
    show('oDone');
    var c = catInfo(info.cat, info.legacy), st = info.status, wait = st === 'waiting' || st === 'queued', due = dueText(c.days || 3), h, t, steps;
    if (st === 'sent') {
      h = '의뢰가 접수됐어요';
      t = '결제를 확인했고, 결제하신 이메일로 접수 확인 메일을 보냈어요. 이제 사람이 요청사항을 읽고 초안을 쓰기 시작합니다. 메일이 보이지 않으면 스팸함도 확인해 주세요.';
      steps = [['결제 완료', '', 1], ['의뢰서 접수', '요청사항과 참고 파일이 작성자에게 전달됐어요.', 1], ['사람이 초안 작성', '요청사항과 자료를 읽고 처음부터 씁니다.', 2], ['카피킬러 검수', '표절률과 AI 작성률을 확인합니다.', 0], ['이메일로 전달', '늦어도 ' + due + '까지 보내 드려요.', 0]];
    } else if (st === 'waiting') {
      h = '입금을 기다리고 있어요';
      t = '의뢰서는 접수됐어요. 입금이 확인되면 바로 작업을 시작하고, 결제하신 이메일로 접수 확인 메일을 보내 드려요. 이 창은 닫아도 돼요.';
      steps = [['의뢰서 접수', '요청사항과 참고 파일을 받았어요.', 1], ['입금 확인', '입금이 확인되면 바로 시작합니다.', 2], ['사람이 초안 작성', '', 0], ['카피킬러 검수', '', 0], ['이메일로 전달', '입금 확인 뒤 영업일 ' + (c.days || 3) + '일 안에 보내 드려요.', 0]];
    } else {
      h = st === 'queued' ? '결제를 확인하고 있어요' : '의뢰서가 접수됐어요';
      t = st === 'queued' ? '의뢰서는 접수됐어요. 결제가 확인되면 몇 분 안에 결제하신 이메일로 접수 확인 메일을 보내 드려요. 이 창은 닫아도 돼요.'
        : '결제를 확인한 뒤 결제하신 이메일로 접수 확인 메일을 보내 드려요. 확인되는 대로 바로 작업을 시작합니다.';
      steps = [['의뢰서 접수', '요청사항과 참고 파일을 받았어요.', 1], ['결제 확인', '', 2], ['사람이 초안 작성', '', 0], ['카피킬러 검수', '', 0], ['이메일로 전달', '영업일 ' + (c.days || 3) + '일 안에 보내 드려요.', 0]];
    }
    $('oDoneH').textContent = h; $('oDoneT').textContent = t;
    $('oDone').classList.toggle('is-wait', wait);
    $('oDoneSum').innerHTML = rows([['주문번호', esc(info.no || '입력 없음')], ['분야', esc(c.name + (c.priceText ? ', ' + c.priceText : ''))], ['접수번호', esc(info.receipt)], ['참고 파일', info.files != null ? (info.files ? info.files + '개' : '없음') : '']]);
    $('oTl').innerHTML = steps.map(function (s) { return '<li class="' + (s[2] === 1 ? 'is-done' : s[2] === 2 ? 'is-now' : '') + '"><b>' + esc(s[0]) + '</b>' + (s[1] ? esc(s[1]) : '') + '</li>'; }).join('');
    try { $('oDone').focus(); } catch (e) { /* 무시 */ }
    clearInterval(poll);
    if (wait && B.notifyUrl && info.no) {
      var n = 0;
      poll = setInterval(function () {
        if (++n > 40) { clearInterval(poll); return; }
        fetch(B.notifyUrl + '?s=' + encodeURIComponent(info.no) + '&r=' + encodeURIComponent(info.receipt)).then(function (x) { return x.text(); }).then(function (x) {
          var m = /^st:(\w+)/.exec(String(x || '')); if (!m || m[1] === info.status) return;
          if (m[1] === 'sent' || m[1] === 'manual') { info.status = m[1]; var s0 = JSON.parse(ls('bu:sent') || '{}'); s0.status = m[1]; ls('bu:sent', JSON.stringify(s0)); finished(info); }
        }).catch(function () {});
      }, 20000);
    }
  }

  /* ---------- 1) 맡겨 둔 의뢰서가 있으면: 주문번호가 있으면 바로 보내고, 없으면 주문번호를 묻는다 ---------- */
  var pend = null;
  function workView(rec, title) {
    var c = catInfo(rec.cat, rec.legacy);
    show('oWork');
    $('oWorkH').textContent = title;
    $('oWorkSum').innerHTML = rows([['주문번호', esc(qNo || '')], ['분야', esc(c.name)], ['요청사항', esc(firstLine(rec.req))], ['참고 파일', esc(filesText(rec))]]);
    $('oErr').hidden = true; $('oRetryBox').hidden = true; $('oAsk').hidden = true;
  }
  function sendPending(rec, no, code) {
    workView(rec, '의뢰서를 보내고 있어요');
    $('oWorkSum').innerHTML = rows([['주문번호', esc(no)], ['분야', esc(catInfo(rec.cat, rec.legacy).name)], ['요청사항', esc(firstLine(rec.req))], ['참고 파일', esc(filesText(rec))]]);
    $('oMsg').textContent = (rec.files || []).length ? '참고 파일을 함께 올리고 있어요. 창을 닫지 말고 잠시만 기다려 주세요.' : '잠시만 기다려 주세요. 창을 닫지 마세요.';
    $('oMsg').hidden = false; $('oBar').parentNode.hidden = false;
    var stop = bar((rec.files || []).reduce(function (s, f) { return s + (f.size || 0); }, 0) * 1.35 + rec.req.length);
    send(rec, no, code, no === qNo && qNo ? 'auto' : 'ask').then(function (res) {
      stop(res.ok);
      if (!res.ok) { $('oErr').innerHTML = failMsg(res); $('oErr').hidden = false; $('oRetryBox').hidden = res.status === 'used' || res.status === 'canceled'; $('oMsg').hidden = true; return; }
      done(rec, no, res);
      var lost = (rec.lost || []).length;
      finished({ no: no, receipt: rec.receipt, cat: rec.cat, legacy: rec.legacy, status: res.status, files: (rec.files || []).length });
      if (lost) { $('oDoneT').textContent += ' 참고 파일 ' + lost + '개(' + rec.lost.join(', ') + ')는 이 브라우저에 남지 않았어요. 접수 확인 메일에 답장으로 보내 주세요.'; }
    });
  }
  function askNo(rec) {
    workView(rec, '결제를 마치셨나요?');
    $('oBar').parentNode.hidden = true;
    $('oMsg').textContent = '써 두신 의뢰서가 이 브라우저에 남아 있어요. 결제를 마쳤다면 주문번호를 적어 보내 주세요. 바로 접수돼요.'; $('oMsg').hidden = false;
    $('oAsk').hidden = false;
  }
  $('oAskSend').addEventListener('click', function () {
    var no = clean($('oAskNo').value);
    if (no.length < 6) { $('oErr').textContent = '결제 완료 화면이나 주문 확인 문자, 메일에 있는 주문번호를 적어 주세요.'; $('oErr').hidden = false; $('oAskNo').focus(); return; }
    $('oAsk').hidden = true; sendPending(pend, no, '');
  });
  $('oAskNew').addEventListener('click', function () { openForm(); });
  $('oRetry').addEventListener('click', function () { sendPending(pend, clean($('oAskNo').value) || qNo, qC); });

  /* ---------- 2) 의뢰서가 이 브라우저에 없으면: 주문번호와 의뢰 내용을 받는다 ---------- */
  var files = [], sel = $('oCat'), oReq = $('oReq');
  function openForm() {
    show('oForm');
    if (qLegacy) {
      sel.insertAdjacentHTML('afterbegin', '<option value="legacy:' + esc(qLegacy) + '">' + esc(LEGACY[qLegacy]) + '</option>');
      sel.value = 'legacy:' + qLegacy;
      oReq.placeholder = '첨삭받을 문서를 아래에 파일로 올리고, 지원처와 직무, 원하는 방향을 적어 주세요.';
    } else if (qCat) sel.value = qCat;
    if (qNo) $('oNo').value = qNo;
    fill();
  }
  function fill() {
    var v = sel.value; if (/^legacy:/.test(v) || oReq.value.trim()) return;
    var saved = ls('bu:req:' + v); if (saved) oReq.value = saved;
    var c = B.cats[v]; if (c) oReq.placeholder = c.ph;
  }
  sel.addEventListener('change', fill);
  function renderFiles() {
    $('oFiles').innerHTML = files.map(function (f, i) { return '<li><span class="fn">' + esc(f.name) + '</span><span class="fs">' + U.size(f.size) + '</span><button type="button" data-rm="' + i + '" aria-label="' + esc(f.name) + ' 빼기">' + (B.icons ? B.icons.x : '×') + '</button></li>'; }).join('');
  }
  function addFiles(list) {
    var err = $('oFormErr'), total = files.reduce(function (s, f) { return s + f.size; }, 0), msg = '';
    Array.prototype.forEach.call(list || [], function (f) {
      if (!f || !f.size || files.some(function (x) { return x.name === f.name && x.size === f.size; })) return;
      if (files.length >= B.maxFiles) { msg = '참고 파일은 ' + B.maxFiles + '개까지 올릴 수 있어요.'; return; }
      if (total + f.size > B.maxBytes) { msg = '참고 파일은 모두 합쳐 ' + Math.round(B.maxBytes / 1048576) + 'MB까지 올릴 수 있어요. 더 큰 자료는 접수 확인 메일에 답장으로 보내 주세요.'; return; }
      files.push(f); total += f.size;
    });
    renderFiles(); err.textContent = msg; err.hidden = !msg;
  }
  var dz = $('oDrop'), fi = $('oFile');
  dz.addEventListener('click', function () { fi.click(); });
  fi.addEventListener('change', function () { addFiles(fi.files); fi.value = ''; });
  ['dragenter', 'dragover'].forEach(function (t) { dz.addEventListener(t, function (ev) { ev.preventDefault(); dz.classList.add('is-over'); }); });
  ['dragleave', 'dragend', 'drop'].forEach(function (t) { dz.addEventListener(t, function () { dz.classList.remove('is-over'); }); });
  dz.addEventListener('drop', function (ev) { ev.preventDefault(); if (ev.dataTransfer) addFiles(ev.dataTransfer.files); });
  $('oFiles').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-rm]'); if (!b) return; files.splice(Number(b.getAttribute('data-rm')), 1); renderFiles(); });
  $('oForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var err = $('oFormErr'), no = clean($('oNo').value), text = oReq.value.trim(), v = sel.value, legacy = /^legacy:/.test(v) ? v.slice(7) : '';
    err.hidden = true;
    if (no.length < 6) { err.textContent = '주문번호를 적어 주세요. 결제 완료 화면이나 주문 확인 문자, 메일에 있는 번호예요.'; err.hidden = false; $('oNo').focus(); return; }
    if (text.replace(/\s/g, '').length < (B.minReq || 15)) { err.textContent = '요청사항을 조금 더 자세히 적어 주세요. 주제, 분량, 마감일을 알려 주시면 바로 시작할 수 있어요.'; err.hidden = false; oReq.focus(); return; }
    var btn = $('oSend'); btn.disabled = true; btn.textContent = '보내고 있어요';
    var rec = { v: 1, receipt: U.receipt(), cat: legacy ? 'legacy' : v, legacy: legacy, req: text, at: Date.now(), files: files.map(function (f) { return { name: f.name, type: f.type || '', size: f.size, buf: f }; }) };
    send(rec, no, no === qNo ? qC : '', 'form').then(function (res) {
      btn.disabled = false; btn.textContent = '의뢰서 보내기';
      if (!res.ok) { err.innerHTML = failMsg(res); err.hidden = false; return; }
      done(rec, no, res);
      finished({ no: no, receipt: rec.receipt, cat: rec.cat, legacy: legacy, status: res.status, files: rec.files.length });
    });
  });

  /* ---------- 시작 ---------- */
  var sent = null; try { sent = JSON.parse(ls('bu:sent') || 'null'); } catch (e) { sent = null; }
  S.get('pending').then(function (rec) {
    if (!rec || !rec.req) { try { rec = JSON.parse(ls('bu:pend') || 'null'); } catch (e) { rec = null; } }
    var fresh = rec && rec.req && Date.now() - (rec.at || 0) < TTL ? rec : null;
    var last = sent && sent.no && Date.now() - (sent.at || 0) < 7 * 86400000 && (!qNo || sent.no === qNo) && (!fresh || (sent.at || 0) > fresh.at) ? sent : null;
    if (last) finished(last);                          // 이미 보낸 접수 (새로 고침, 뒤로 가기)
    else if (fresh) { pend = fresh; if (qNo) sendPending(fresh, qNo, qC); else askNo(fresh); }   // 결제하고 돌아옴: 자동 접수
    else openForm();                                   // 다른 기기, 다른 브라우저: 의뢰 내용을 새로 받는다
  });
})();
