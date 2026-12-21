// ローカル検証用: gas/Admin.html に「本物の gas/Code.gs ＋ スプレッドシートのモック」を差し込んだ
// _admin_test.html を生成する（本番には含めない一時ファイル。.gitignore 済み）。
//
//   node scripts/_gen-admin-test.js
//   → リポジトリ直下の _admin_test.html をローカルサーバーで開く（パスワードは test）
//
// google.script.run の呼び出しは、ブラウザ内で Code.gs の関数をそのまま実行する。
// 保存・変更履歴・元に戻すをサーバー側のロジックごと確かめられる。
// spreadsheet-data/ の TSV / seed があれば、それを初期データに使う。
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'spreadsheet-data');

let html = fs.readFileSync(path.join(ROOT, 'gas', 'Admin.html'), 'utf8');
const code = fs.readFileSync(path.join(ROOT, 'gas', 'Code.gs'), 'utf8');
if (/<\/script/i.test(code)) throw new Error('Code.gs に </script が含まれていてインライン化できません');

function tsv(file) {
  const p = path.join(DATA, file);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, 'utf8').replace(/\r/g, '').split('\n').filter(Boolean).map((l) => l.split('\t'));
}
function objs2grid(headers, rows) {
  return [headers].concat(rows.map((r) => headers.map((h) => (r[h] == null ? '' : r[h]))));
}

const sheets = {};
sheets['料理プラン'] = objs2grid(
  ['id', 'label', 'price', 'note', 'description', 'image', 'badgeText', 'badgeColor', 'sortOrder', 'active', 'venueIncluded'], [
  { id: 'kaiseki', label: '会席料理', price: 5700, note: 'コース料理・個別提供', description: 'お一人おひとりにサービスする形式です。前菜〜デザートまでのコース料理です。', image: 'images/会席料理.webp', badgeText: '個別提供', badgeColor: 'primary', sortOrder: 1, active: true, venueIncluded: true },
  { id: 'sitting', label: 'シッティング（卓盛）', price: 5200, note: '大皿盛り・スタッフ取り分け', description: '大皿盛り込み料理となります。', image: 'images/シッティング.webp', badgeText: 'スタッフ配膳', badgeColor: 'accent-gold', sortOrder: 2, active: true, venueIncluded: true },
  { id: 'buffet', label: 'ビュッフェ料理（立食・着席）', price: 5200, note: '20名様以上〜', description: '', image: 'images/ビュッフェ料理.webp', badgeText: 'セルフサービス', badgeColor: 'gray-800', sortOrder: 3, active: true, venueIncluded: true },
  { id: 'bento_banquet', label: '弁当宴会', price: 4000, note: '開宴前に全品提供', description: '', image: 'images/弁当宴会.webp', badgeText: '宴会向け', badgeColor: 'primary', sortOrder: 4, active: true, venueIncluded: true },
  { id: 'warigo', label: '割子弁当', price: 3000, note: '会議後の昼食・持ち帰り可', description: '', image: 'images/割子弁当.webp', badgeText: '会議向け', badgeColor: 'primary', sortOrder: 5, active: true, venueIncluded: false },
  { id: 'wedding', label: '披露宴のお料理', price: 10000, note: '披露宴・ウェディング向け', description: '', image: '', badgeText: '披露宴', badgeColor: 'accent-gold', sortOrder: 6, active: true, venueIncluded: true }
]);
sheets['コース'] = objs2grid(['id', 'categoryId', 'label', 'price', 'images', 'description', 'sortOrder', 'active'], [
  { id: 'kaiseki_5700', categoryId: 'kaiseki', label: '5,700円コース', price: 5700, images: JSON.stringify(['images/会席料理.webp']), description: '前菜、椀物、造里…', sortOrder: 1, active: true }
]);
sheets['フリードリンク'] = objs2grid(['price', 'duration', 'description', 'image'], [
  { price: 2800, duration: '110分', description: 'ビール・ノンアルコールビール・日本酒・焼酎・ウィスキー・梅酒・ウーロン茶', image: 'images/フリードリンク.webp' }
]);
const venue = tsv('03_会場.tsv');
sheets['会場'] = venue
  ? [venue[0].concat(['floor', 'layouts', 'foodPlans'])].concat(venue.slice(1).map((r) => r.concat(['2F', JSON.stringify({ 'スクール': 28, '円卓': 40 }), ''])))
  : objs2grid(['id', 'label', 'area', 'base', 'extra', 'sortOrder', 'floor', 'layouts', 'foodPlans'], []);
sheets['備品'] = tsv('04_備品.tsv') || [['id', 'label', 'price', 'sortOrder']];
sheets['飲物'] = tsv('05_飲物.tsv') || [['id', 'label', 'price', 'sortOrder']];
sheets['設定'] = tsv('06_設定.tsv') || [['key', 'value']];
const seedPath = path.join(DATA, '07_文面.seed.json');
const texts = fs.existsSync(seedPath) ? JSON.parse(fs.readFileSync(seedPath, 'utf8')) : [];
sheets['文面'] = objs2grid(['key', 'page', 'section', 'label', 'value', 'note'], texts);
sheets['SEO'] = objs2grid(['page', 'title', 'description', 'ogImage', 'noindex'], [
  { page: 'index', title: '【公式】バンケットサービス | 岐阜キャッスルイン 宴会・会議・法要', description: '岐阜市・名鉄岐阜駅から徒歩1分。', ogImage: '', noindex: false },
  { page: 'cuisine', title: 'お料理プラン | 岐阜キャッスルイン バンケットサービス', description: '会席・ビュッフェなど選べるお料理プラン。', ogImage: '', noindex: false }
]);

const mock = `
<script>
// ===== スプレッドシートのモック（Sheets と同じく、数字の文字列は数値・TRUE/FALSE は真偽値として入る） =====
var __SHEETS = ${JSON.stringify(sheets)};
window.__CALLS = [];
function __parse(v) {
  if (typeof v === 'string') {
    if (/^-?\\d+(\\.\\d+)?$/.test(v.trim())) return Number(v);
    if (/^(true|false)$/i.test(v.trim())) return v.trim().toUpperCase() === 'TRUE';
  }
  return v;
}
function __Sheet(name, grid) {
  var data = grid.map(function(r) { return r.map(__parse); });
  var width = function() { return data.length ? data[0].length : 0; };
  var cell = function(r, c) { var row = data[r - 1] || []; return row[c - 1] === undefined ? '' : row[c - 1]; };
  var ensure = function(r) { while (data.length < r) data.push([]); };
  var range = function(r, c, nr, nc) {
    nr = nr || 1; nc = nc || 1;
    return {
      getValues: function() { var o = []; for (var i = 0; i < nr; i++) { var row = []; for (var j = 0; j < nc; j++) row.push(cell(r + i, c + j)); o.push(row); } return o; },
      setValues: function(v) { for (var i = 0; i < nr; i++) { ensure(r + i); for (var j = 0; j < nc; j++) data[r + i - 1][c + j - 1] = __parse(v[i][j]); } return this; },
      setValue: function(v) { ensure(r); data[r - 1][c - 1] = __parse(v); return this; }
    };
  };
  return {
    _data: data, getName: function() { return name; },
    getDataRange: function() { return range(1, 1, data.length, width()); },
    getRange: range,
    appendRow: function(a) { data.push(a.map(__parse)); },
    deleteRow: function(i) { data.splice(i - 1, 1); },
    deleteRows: function(i, n) { data.splice(i - 1, n); },
    getLastRow: function() { return data.length; },
    getLastColumn: function() { return width(); }
  };
}
var __book = {};
Object.keys(__SHEETS).forEach(function(n) { __book[n] = __Sheet(n, __SHEETS[n]); });
var SpreadsheetApp = { getActiveSpreadsheet: function() { return {
  getSheetByName: function(n) { return __book[n] || null; },
  insertSheet: function(n) { __book[n] = __Sheet(n, []); return __book[n]; }
}; } };
var LockService = { getScriptLock: function() { return { waitLock: function() {}, releaseLock: function() {} }; } };
var PropertiesService = { getScriptProperties: function() { return { getProperty: function(k) {
  return { ADMIN_PASSWORD: 'test', GITHUB_PAT: (window.__NO_PAT ? '' : 'dummy') }[k] || null; } }; } };
var UrlFetchApp = { fetch: function(url, opt) { window.__CALLS.push(['fetch', url]); return { getResponseCode: function() { return 204; }, getContentText: function() { return ''; } }; } };
var Utilities = { formatDate: function(d, tz, f) {
  var p = function(n) { return (n < 10 ? '0' : '') + n; };
  return f.replace('yyyy', d.getFullYear()).replace('MM', p(d.getMonth() + 1)).replace('dd', p(d.getDate()))
    .replace('HH', p(d.getHours())).replace('mm', p(d.getMinutes())).replace('ss', p(d.getSeconds()))
    .replace('M月', (d.getMonth() + 1) + '月').replace('d日', d.getDate() + '日').replace('H:', d.getHours() + ':');
} };
</script>
<script>
${code}
</script>
<script>
// google.script.run → 上の Code.gs の関数をそのまま呼ぶ（非同期・例外は failure へ）
window.google = { script: { get run() {
  var ok = function() {}, ng = function() {};
  var api = new Proxy({}, { get: function(_, name) {
    if (name === 'withSuccessHandler') return function(f) { ok = f; return api; };
    if (name === 'withFailureHandler') return function(f) { ng = f; return api; };
    return function() {
      var args = Array.prototype.slice.call(arguments);
      window.__CALLS.push([name].concat(args.slice(1)));
      setTimeout(function() {
        try { var r = JSON.parse(JSON.stringify(window[name].apply(null, args) || null)); ok(r); }
        catch (e) { console.warn(name, e); ng({ message: e.message }); }
      }, 60);
    };
  } });
  return api;
} } };
</script>
`;

// 本番は renderAdminPage_() が viewport を付けるので、テストでも同じにする
html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">');
html = html.replace('</head>', mock + '</head>');
fs.writeFileSync(path.join(ROOT, '_admin_test.html'), html);
console.log('_admin_test.html を生成しました（パスワード: test）');
