/*! 문서빌드업 글자수 세기: 입력한 글은 이 브라우저 안에서만 센다 (서버로 보내지 않음) */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ta = $('cntText'); if (!ta) return;
  var LKEY = 'bu:cntLimit';
  var fmt = function (n) { return n.toLocaleString('ko-KR'); };

  function stats(t) {
    t = t.replace(/\r/g, '');
    var chars = Array.from ? Array.from(t) : t.split('');
    var all = chars.length, nl = 0, ws = 0, b2 = 0;
    for (var i = 0; i < chars.length; i++) {
      var c = chars[i];
      if (c === '\n') { nl++; b2 += 2; continue; }
      if (/\s/.test(c)) ws++;
      b2 += c.charCodeAt(0) <= 0x7f ? 1 : 2;
    }
    var utf8 = 0;
    try { utf8 = new TextEncoder().encode(t).length; } catch (e) { utf8 = unescape(encodeURIComponent(t)).length; }
    return { with: all - nl, without: all - nl - ws, withNl: all, b2: b2, utf8: utf8 };
  }

  var limitIn = $('cntLimit'), basisIn = $('cntBasis');
  try { var saved = +localStorage.getItem(LKEY); if (saved > 0) limitIn.value = saved; } catch (e) { /* 무시 */ }

  function render() {
    var s = stats(ta.value);
    $('cWith').textContent = fmt(s.with); $('cWithout').textContent = fmt(s.without); $('cNl').textContent = fmt(s.withNl);
    $('cB2').textContent = fmt(s.b2); $('cB3').textContent = fmt(s.utf8);
    $('cPaper').textContent = s.with ? (Math.ceil(s.with / 20) / 10).toLocaleString('ko-KR') : '0';
    var lim = Math.max(0, Math.round(+limitIn.value || 0)), basis = basisIn.value;
    var v = basis === 'without' ? s.without : basis === 'b2' ? s.b2 : s.with, unit = basis === 'b2' ? '바이트' : '자';
    var bar = $('cntFill'), box = $('cntBox'), msg = $('cntMsg');
    Array.prototype.forEach.call(document.querySelectorAll('[data-lim]'), function (b) { b.setAttribute('aria-pressed', String(+b.getAttribute('data-lim') === lim)); });
    if (!lim) { bar.style.width = '0'; box.className = 'cnt-limit'; msg.textContent = '글자 수 제한을 고르면 몇 %를 채웠는지 보여 드려요.'; return; }
    var pct = v / lim, w = Math.min(100, pct * 100);
    bar.style.width = w + '%';
    box.className = 'cnt-limit ' + (!v ? '' : pct > 1 ? 'is-over' : pct >= 0.8 ? 'is-ok' : pct >= 0.7 ? 'is-mid' : 'is-low');
    var p = Math.round(pct * 100), need80 = Math.max(0, Math.ceil(lim * 0.8) - v);
    if (!v) msg.textContent = '글을 붙여 넣으면 제한 ' + fmt(lim) + unit + ' 대비 분량을 바로 보여 드려요.';
    else if (pct > 1) msg.textContent = '제한보다 ' + fmt(v - lim) + unit + ' 많아요. 꾸밈말과 겹치는 문장부터 줄여 보세요.';
    else if (pct >= 0.8) msg.textContent = '제한의 ' + p + '%예요. 알맞은 분량이에요.';
    else if (pct >= 0.7) msg.textContent = '제한의 ' + p + '%예요. ' + fmt(need80) + unit + ' 더 쓰면 권장 분량(80%)에 닿아요.';
    else msg.textContent = '제한의 ' + p + '%예요. ' + fmt(need80) + unit + ' 더 쓰면 권장 분량(80%)에 닿아요.';
  }
  function setLimit(n) { limitIn.value = n; try { localStorage.setItem(LKEY, String(n)); } catch (e) { /* 무시 */ } render(); }

  ta.addEventListener('input', render);
  limitIn.addEventListener('input', function () { try { localStorage.setItem(LKEY, String(Math.round(+limitIn.value || 0))); } catch (e) { /* 무시 */ } render(); });
  basisIn.addEventListener('change', render);
  Array.prototype.forEach.call(document.querySelectorAll('[data-lim]'), function (b) { b.addEventListener('click', function () { setLimit(+b.getAttribute('data-lim')); }); });
  $('cntClear').addEventListener('click', function () { ta.value = ''; render(); ta.focus(); });
  $('cntCopy').addEventListener('click', function () {
    var b = this, ok = function () { var t = b.textContent; b.textContent = '복사했어요'; setTimeout(function () { b.textContent = t; }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(ok, function () {});
    else { ta.select(); try { document.execCommand('copy'); ok(); } catch (e) { /* 무시 */ } }
  });
  render();
})();
