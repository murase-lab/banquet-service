// お問い合わせフォーム（contact.html）
// 送信先は GAS の doPost（js/banquet-data.js の BANQUET_INQUIRY_URL）。
// GAS がシートに記録し、bs-service@vesta.ocn.ne.jp にメールを送る（返信先＝お客様）。
(function () {
  'use strict';

  // banquet-data.js が古い版でキャッシュされていても送れるよう、既定値もここに持つ
  var FALLBACK_URL = 'https://script.google.com/macros/s/AKfycbzCwjy06os_gvbIRYfe6xY2GMdcaluBgWsNd8iOP-fW3T5B1IGvlRNuVjcDaB7ZAPfy/exec';
  var MAIL = 'bs-service@vesta.ocn.ne.jp';
  // 電話番号・受付時間は文面CMSで書き換わるページ上の表示から読む（読めなければ既定値）
  var telLink = document.querySelector('main a[href^="tel:"]');
  var TEL = telLink ? telLink.getAttribute('href').replace(/^tel:/, '') : '058-212-3277';
  var hoursEl = document.querySelector('[data-cf-hours]');
  var HOURS = hoursEl ? hoursEl.textContent.trim() : '受付時間：9時〜18時';

  var form = document.getElementById('contact-form');
  if (!form) return;
  var openedAt = Date.now();
  var btn = document.getElementById('cf-submit');
  var errBox = document.getElementById('cf-error');
  var doneBox = document.getElementById('cf-done');
  var FIELDS = ['cf-name', 'cf-email', 'cf-tel', 'cf-message', 'cf-privacy'];
  var BAD = ['!border-red-500', '!ring-1', '!ring-red-500'];

  // ご希望日は今日以降
  (function () {
    var d = new Date(), pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var dateEl = document.getElementById('cf-date');
    if (dateEl) dateEl.min = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  })();

  function el(id) { return document.getElementById(id); }
  function val(id) { var e = el(id); return e && e.value ? e.value.trim() : ''; }

  // エラー文を出す場所（該当欄のすぐ下）
  function messageAnchor(ids) {
    if (ids.length > 1) return el(ids[0]).closest('.grid');   // メール＋電話の組
    if (ids[0] === 'cf-privacy') return el('cf-privacy').parentNode;
    return el(ids[0]).parentNode;
  }

  function clearInvalid() {
    FIELDS.forEach(function (id) {
      BAD.forEach(function (c) { el(id).classList.remove(c); });
      el(id).removeAttribute('aria-invalid');
      el(id).removeAttribute('aria-describedby');
    });
    Array.prototype.forEach.call(form.querySelectorAll('.cf-field-err'), function (n) { n.parentNode.removeChild(n); });
    errBox.classList.add('hidden');
  }

  // 未記入・形式エラーの表示（入力欄を赤枠＋直下に文言、送信ボタン上にも同じ文言、最初の欄へフォーカス）
  function markInvalid(ids, message) {
    clearInvalid();
    if (!ids.length) return;
    var msg = document.createElement('p');
    msg.id = 'cf-field-err';
    msg.className = 'cf-field-err text-xs font-bold text-red-600 mt-2';
    msg.textContent = message;
    var anchor = messageAnchor(ids);
    if (ids[0] === 'cf-privacy') anchor.parentNode.insertBefore(msg, anchor.nextSibling);
    else anchor.appendChild(msg);
    ids.forEach(function (id) {
      BAD.forEach(function (c) { el(id).classList.add(c); });
      el(id).setAttribute('aria-invalid', 'true');
      el(id).setAttribute('aria-describedby', 'cf-field-err');
    });
    errBox.innerHTML = '';
    var p = document.createElement('p');
    p.className = 'font-bold text-red-700';
    p.textContent = message;
    errBox.appendChild(p);
    errBox.classList.remove('hidden');
    el(ids[0]).focus({ preventScroll: true });
    el(ids[0]).scrollIntoView({ block: 'center' });
  }

  // 全角数字を半角に
  function toHalf(str) { return str.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); }

  function validate() {
    if (!val('cf-name')) return markInvalid(['cf-name'], 'お名前をご記入ください。'), false;
    var email = val('cf-email'), tel = val('cf-tel');
    if (!email && !tel) return markInvalid(['cf-email', 'cf-tel'], 'メールアドレスか電話番号のどちらかをご記入ください。'), false;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return markInvalid(['cf-email'], 'メールアドレスの形式をご確認ください。'), false;
    if (tel && toHalf(tel).replace(/[^0-9]/g, '').length < 6) return markInvalid(['cf-tel'], '電話番号をご確認ください。'), false;
    if (!val('cf-message')) return markInvalid(['cf-message'], 'お問い合わせ内容をご記入ください。'), false;
    if (!el('cf-privacy').checked) return markInvalid(['cf-privacy'], 'プライバシーポリシーへの同意にチェックをお願いします。'), false;
    clearInvalid();
    return true;
  }

  function buildPayload() {
    var people = toHalf(val('cf-people')).replace(/[^0-9]/g, '').replace(/^0+/, '');
    var message = val('cf-message');
    if (people) message = '■ ご人数：' + people + '名\n\n' + message;
    return {
      source: 'contact',
      company: val('cf-company'),
      name: val('cf-name'),
      email: val('cf-email'),
      tel: val('cf-tel'),
      date: val('cf-date'),
      purpose: val('cf-purpose'),
      message: message,
      hp: val('cf-hp'),
      elapsed: Date.now() - openedAt
    };
  }

  // 送信できなかったとき：入力内容は残したまま、電話・メールでの連絡方法を案内する
  function showSendError(payload, field) {
    var fieldMsg = {
      name: 'お名前をご確認ください。',
      email: 'メールアドレスの形式をご確認ください。',
      contact: 'メールアドレスか電話番号をご記入ください。'
    };
    if (field && fieldMsg[field]) {
      var ids = { name: ['cf-name'], email: ['cf-email'], contact: ['cf-email', 'cf-tel'] }[field];
      markInvalid(ids, '送信できませんでした。' + fieldMsg[field]);
      return;
    }
    errBox.innerHTML = '';
    var p = function (text, cls) { var e = document.createElement('p'); e.textContent = text; if (cls) e.className = cls; errBox.appendChild(e); return e; };
    p('申し訳ございません。送信できませんでした。', 'font-bold text-red-700 mb-2');
    p('お手数ですが、お電話またはメールでお問い合わせください（ご入力内容は消えていません）。', 'mb-3');
    var tel = p('電話：', 'mb-1');
    var a1 = document.createElement('a'); a1.href = 'tel:' + TEL; a1.className = 'font-bold text-primary underline'; a1.textContent = TEL;
    tel.appendChild(a1); tel.appendChild(document.createTextNode('（' + HOURS + '）'));
    var mail = p('メール：', 'mb-3');
    var a2 = document.createElement('a'); a2.href = 'mailto:' + MAIL; a2.className = 'font-bold text-primary underline break-all'; a2.textContent = MAIL;
    mail.appendChild(a2);

    var text = '【お問い合わせ内容】\n'
      + '■ お名前：' + payload.name + '\n'
      + '■ 会社名・団体名：' + (payload.company || '（未記入）') + '\n'
      + '■ メールアドレス：' + (payload.email || '（未記入）') + '\n'
      + '■ 電話番号：' + (payload.tel || '（未記入）') + '\n'
      + '■ ご希望日：' + (payload.date || '（未記入）') + '\n'
      + '■ ご利用目的：' + (payload.purpose || '（未記入）') + '\n\n'
      + payload.message;
    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'bg-accent-gold text-white font-bold py-2 px-5 rounded-lg text-sm';
    copyBtn.textContent = 'お問い合わせ内容をコピー';
    copyBtn.onclick = function () {
      var done = function () { copyBtn.textContent = 'コピーしました ✓'; };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done, function () {});
      } else {
        var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); done(); } catch (e) {}
        document.body.removeChild(ta);
      }
    };
    errBox.appendChild(copyBtn);
    errBox.classList.remove('hidden');
    errBox.focus();
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    if (!validate()) return;

    var payload = buildPayload();
    btn.disabled = true;
    btn.textContent = '送信中…';

    var finish = function (ok, field) {
      btn.disabled = false;
      btn.textContent = '送信する';
      if (ok) {
        form.reset();
        form.classList.add('hidden');
        doneBox.classList.remove('hidden');
        doneBox.scrollIntoView({ block: 'center' });
        doneBox.focus({ preventScroll: true });
      } else {
        showSendError(payload, field);
      }
    };

    var url = (typeof BANQUET_INQUIRY_URL !== 'undefined' && BANQUET_INQUIRY_URL) || FALLBACK_URL;
    // GAS はプリフライト（OPTIONS）に応答しないため Content-Type を付けずに送る（text/plain 扱い）
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 30000);
    fetch(url, { method: 'POST', body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) { return res.json(); })
      .then(function (r) { clearTimeout(timer); finish(!!(r && r.ok), r && r.field); })
      .catch(function () { clearTimeout(timer); finish(false); });
  });
})();
