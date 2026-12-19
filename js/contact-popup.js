/**
 * PC向け お問い合わせポップアップ
 *
 * tel: / mailto: リンクは、PCに電話アプリやメールソフトが設定されていないと
 * クリックしても何も起きない（Gmail・Yahoo!メールをブラウザで使う人はほぼ該当）。
 * そこでマウス操作の端末（PC）だけ、クリック時に番号/アドレスを大きく表示して
 * コピーできるポップアップを出す。スマホ・タブレット（タッチ操作）は従来どおり
 * 電話アプリ・メールアプリが直接開く。
 *
 * 番号・アドレスはクリックされたリンクの href から読むので、管理画面で
 * 電話番号を変えて tel: リンクが書き換わっても自動で追従する。
 */
(function () {
  'use strict';

  var isPointerDevice = window.matchMedia &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!isPointerDevice) return;

  var PRIMARY = '#1A2E44';
  var GOLD = '#C1A36A';
  var overlay = null;
  var lastFocus = null;

  function el(tag, style, text) {
    var e = document.createElement(tag);
    if (style) e.style.cssText = style;
    if (text != null) e.textContent = text;
    return e;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = el('textarea', 'position:fixed;top:-1000px;opacity:0');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); } catch (err) { reject(err); }
      document.body.removeChild(ta);
    });
  }

  function close() {
    if (!overlay) return;
    document.removeEventListener('keydown', onKey, true);
    overlay.parentNode.removeChild(overlay);
    overlay = null;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
  }

  function open(kind, value, href) {
    close();
    lastFocus = document.activeElement;
    var isTel = kind === 'tel';

    overlay = el('div',
      'position:fixed;inset:0;z-index:9999;background:rgba(15,23,35,.6);' +
      'display:flex;align-items:center;justify-content:center;padding:24px;' +
      'font-family:"Noto Sans JP",sans-serif');
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });

    var card = el('div',
      'position:relative;background:#fff;max-width:440px;width:100%;padding:40px 32px 32px;' +
      'text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.25);color:' + PRIMARY);
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', isTel ? 'お電話でのお問い合わせ' : 'メールでのお問い合わせ');

    var closeBtn = el('button',
      'position:absolute;top:8px;right:12px;background:none;border:0;font-size:28px;' +
      'line-height:1;color:#94a3b8;cursor:pointer;padding:4px 8px', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '閉じる');
    closeBtn.addEventListener('click', close);

    var title = el('p',
      'font-weight:700;font-size:15px;letter-spacing:.1em;margin:0 0 16px;color:' + GOLD,
      isTel ? 'お電話でのお問い合わせ' : 'メールでのお問い合わせ');

    var valueEl = el('p',
      'font-family:"Noto Serif JP",serif;font-weight:700;margin:0 0 20px;word-break:break-all;' +
      'font-size:' + (isTel ? '34px' : '22px'), value);
    valueEl.style.userSelect = 'all';

    var copyBtn = el('button',
      'display:block;width:100%;background:' + GOLD + ';color:#fff;border:0;padding:14px;' +
      'font-weight:700;font-size:16px;cursor:pointer;margin-bottom:12px',
      isTel ? '電話番号をコピー' : 'メールアドレスをコピー');
    copyBtn.type = 'button';
    var copyLabel = copyBtn.textContent;
    copyBtn.addEventListener('click', function () {
      copyText(value).then(function () {
        copyBtn.textContent = 'コピーしました ✓';
        copyBtn.style.background = PRIMARY;
        setTimeout(function () {
          copyBtn.textContent = copyLabel;
          copyBtn.style.background = GOLD;
        }, 2000);
      }, function () {
        copyBtn.textContent = '上の文字を選択してコピーしてください';
      });
    });

    card.appendChild(closeBtn);
    card.appendChild(title);
    card.appendChild(valueEl);
    card.appendChild(copyBtn);

    if (!isTel) {
      var mailBtn = el('a',
        'display:block;width:100%;box-sizing:border-box;border:1px solid ' + PRIMARY + ';color:' + PRIMARY +
        ';padding:13px;font-weight:700;font-size:15px;text-decoration:none;margin-bottom:12px',
        'メールソフトで開く');
      mailBtn.href = href;
      card.appendChild(mailBtn);
    }

    card.appendChild(el('p', 'font-size:13px;line-height:1.7;color:#64748b;margin:8px 0 0',
      isTel
        ? 'パソコンからは発信できないため、お手元の電話からおかけください。'
        : 'メールソフトが開かない場合は、アドレスをコピーして、お使いのメール（Gmail・Yahoo!メールなど）の宛先に貼り付けてください。'));

    overlay.appendChild(card);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey, true);
    copyBtn.focus();
  }

  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    var a = e.target.closest && e.target.closest('a[href^="tel:"], a[href^="mailto:"]');
    if (!a || (overlay && overlay.contains(a))) return;

    var href = a.getAttribute('href');
    var isTel = href.indexOf('tel:') === 0;
    var value = decodeURIComponent(href.replace(/^(tel|mailto):/, '').split('?')[0]);
    if (!value) return;

    e.preventDefault();
    open(isTel ? 'tel' : 'mail', value, href);
  });
})();
