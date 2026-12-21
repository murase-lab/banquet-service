/**
 * バンケットサービス データ配信 API
 *
 * このスクリプトをGoogle Apps Scriptにコピーして使います。
 * スプレッドシートの各シートのデータをJSON形式で配信します。
 *
 * 【セットアップ手順】
 * 1. Google Sheets で「バンケットサービス データ管理」スプレッドシートを作成
 * 2. 下記6つのシートを作成し、1行目にヘッダーを入力
 *    - 料理プラン: id, label, price, note, description, image, badgeText, badgeColor, sortOrder, active
 *    - コース: id, categoryId, label, price, images, description, sortOrder, active （initCourseSheet() で自動作成可）
 *    - フリードリンク: price, duration, description, image
 *    - 会場: id, label, area, base, extra, sortOrder
 *    - 備品: id, label, price, sortOrder
 *    - 飲物: id, label, price, sortOrder
 *    - 設定: key, value
 *    - SEO: page, title, description, ogImage, noindex （updateSeoSheet() で自動作成可）
 * 3. 拡張機能 → Apps Script を開く
 *
 * 【管理画面】 /exec?page=admin （共有パスワード ADMIN_PASSWORD で制限）
 * 【追加エンドポイント】 ?type=seo → SEOシートのデータ
 * 4. このコードを貼り付けて保存
 * 5. デプロイ → 新しいデプロイ → ウェブアプリ
 *    - 実行するユーザー: 自分
 *    - アクセスできるユーザー: 全員
 * 6. デプロイ後に表示されるURLをコピー
 * 7. そのURLを banquet-data.js の BANQUET_API_URL に設定
 *
 * 【エンドポイント】
 * - ?type=cuisine  → 料理プラン + フリードリンクデータ
 * - ?type=config   → シミュレーター用CONFIGデータ
 * - ?type=all      → 全データ（フォールバック更新用）
 */

function doGet(e) {
  var p = (e && e.parameter) || {};

  // ── 管理画面（HtmlService）分岐 ──
  // /exec?page=admin → フォーム型の管理UIを返す。それ以外は従来通りJSON。
  if (p.page === 'admin') {
    return renderAdminPage_();
  }

  try {
    var type = p.type || 'all';
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var result;

    switch (type) {
      case 'cuisine':
        result = getCuisineData(ss);
        break;
      case 'config':
        result = getSimulatorConfig(ss);
        break;
      case 'seo':
        result = getSeoData(ss);
        break;
      case 'texts':
        result = getTextsData(ss);
        break;
      case 'all':
      default:
        result = {
          cuisine: getCuisineData(ss),
          config: getSimulatorConfig(ss),
          seo: getSeoData(ss),
          texts: getTextsData(ss)
        };
        break;
    }

    return createJsonResponse(result);

  } catch (error) {
    return createJsonResponse({ error: error.message });
  }
}

// ===================================================
// 料理コース（料理プラン内の複数コース）
// ===================================================
/**
 * 「コース」シートを読み、categoryId別に参照できる形で返す。
 * シート未作成・データ0件でも例外にせず空配列を返す（後方互換フォールバック）。
 */
function getCourseRows_(ss) {
  var rows = sheetToObjects(ss, 'コース');
  rows = rows.filter(function(c) {
    return c.id && c.categoryId && String(c.active).toUpperCase() !== 'FALSE';
  });
  rows.forEach(function(c) {
    c.price = Number(c.price) || 0;
    c.sortOrder = Number(c.sortOrder) || 0;
    var imgs = [];
    if (c.images) {
      try {
        imgs = JSON.parse(c.images);
        if (!Array.isArray(imgs)) imgs = [];
      } catch (e) { imgs = []; }
    }
    c.images = imgs.filter(function(u) { return typeof u === 'string' && u; }).map(convertDriveLink);
  });
  rows.sort(function(a, b) { return a.sortOrder - b.sortOrder; });
  return rows;
}

// ===================================================
// 料理ページ用データ取得
// ===================================================
function getCuisineData(ss) {
  // 料理プラン
  var plans = sheetToObjects(ss, '料理プラン');
  plans = plans.filter(function(p) {
    return p.id && String(p.active).toUpperCase() !== 'FALSE';
  });
  plans.forEach(function(p) {
    p.price = Number(p.price) || 0;
    p.sortOrder = Number(p.sortOrder) || 0;
    if (p.image) p.image = convertDriveLink(p.image);
  });
  plans.sort(function(a, b) { return a.sortOrder - b.sortOrder; });

  // コース（categoryIdで料理プランへネスト。コースがあれば最安値をprice表示に採用）
  var courses = getCourseRows_(ss);
  plans.forEach(function(p) {
    p.courses = courses.filter(function(c) { return c.categoryId === p.id; });
    var pricedCourses = p.courses.filter(function(c) { return c.price > 0; });
    if (pricedCourses.length > 0) {
      p.price = Math.min.apply(null, pricedCourses.map(function(c) { return c.price; }));
    }
  });

  // フリードリンク
  var fdRows = sheetToObjects(ss, 'フリードリンク');
  var freeDrink = fdRows.length > 0 ? fdRows[0] : {};
  freeDrink.price = Number(freeDrink.price) || 0;
  if (freeDrink.image) freeDrink.image = convertDriveLink(freeDrink.image);

  return {
    plans: plans,
    freeDrink: freeDrink
  };
}

// ===================================================
// シミュレーター用CONFIGデータ取得
// ===================================================
function getSimulatorConfig(ss) {
  // 会場 → オブジェクト形式 { id: { base, extra, label, area } }
  var venueRows = sheetToObjects(ss, '会場');
  venueRows.sort(function(a, b) { return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0); });
  var venue = {};
  venueRows.forEach(function(v) {
    if (v.id) {
      var entry = {
        base: Number(v.base) || 0,
        extra: Number(v.extra) || 0,
        label: v.label || '',
        area: v.area || ''
      };
      if (v.floor) entry.floor = v.floor;
      // layouts列: JSON文字列 例 {"スクール":28,"コの字":24}
      if (v.layouts) {
        try { entry.layouts = JSON.parse(v.layouts); } catch(e) {}
      }
      // foodPlans列: JSON配列 例 ["kaiseki","warigo"]
      if (v.foodPlans) {
        try { entry.foodPlans = JSON.parse(v.foodPlans); } catch(e) {}
      }
      venue[v.id] = entry;
    }
  });

  // 料理プラン → 配列 [{ id, label, price, note }]
  var cuisinePlans = sheetToObjects(ss, '料理プラン');
  cuisinePlans = cuisinePlans.filter(function(p) {
    return p.id && String(p.active).toUpperCase() !== 'FALSE';
  });
  cuisinePlans.sort(function(a, b) { return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0); });
  var allCourses = getCourseRows_(ss);
  var food_plans = cuisinePlans.map(function(p) {
    // シミュレーターには画像・説明は不要なため軽量projectionのみネストする
    var planCourses = allCourses
      .filter(function(c) { return c.categoryId === p.id; })
      .map(function(c) { return { id: c.id, label: c.label, price: c.price }; });
    var pricedCourses = planCourses.filter(function(c) { return c.price > 0; });
    var price = pricedCourses.length > 0
      ? Math.min.apply(null, pricedCourses.map(function(c) { return c.price; }))
      : (Number(p.price) || 0);
    return {
      id: p.id,
      label: p.label || '',
      price: price,
      note: p.note || '',
      venueIncluded: String(p.venueIncluded).toUpperCase() === 'TRUE',
      courses: planCourses
    };
  });

  // フリードリンク
  var fdRows = sheetToObjects(ss, 'フリードリンク');
  var fd = fdRows.length > 0 ? fdRows[0] : {};
  var free_drink = {
    price: Number(fd.price) || 0,
    duration: fd.duration || ''
  };

  // 備品 → 配列
  var eqRows = sheetToObjects(ss, '備品');
  eqRows.sort(function(a, b) { return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0); });
  var equipment = eqRows.filter(function(e) { return e.id; }).map(function(e) {
    return {
      id: e.id,
      label: e.label || '',
      price: Number(e.price) || 0
    };
  });

  // 飲物 → 配列
  var drinkRows = sheetToObjects(ss, '飲物');
  drinkRows.sort(function(a, b) { return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0); });
  var drinks = drinkRows.filter(function(d) { return d.id; }).map(function(d) {
    return {
      id: d.id,
      label: d.label || '',
      price: Number(d.price) || 0
    };
  });

  // 設定 → 施設情報
  var settings = getSettingsMap(ss);
  var facility = {
    name: settings['facility_name'] || '',
    company: settings['facility_company'] || '',
    address: settings['facility_address'] || '',
    tel: settings['facility_tel'] || '',
    fax: settings['facility_fax'] || ''
  };

  return {
    venue: venue,
    food_plans: food_plans,
    free_drink: free_drink,
    equipment: equipment,
    drinks: drinks,
    facility: facility
  };
}

// ===================================================
// ヘルパー関数
// ===================================================

/**
 * シートのデータをオブジェクト配列に変換
 * 1行目をヘッダー、2行目以降をデータとして扱う
 */
function sheetToObjects(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];

  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];

  var headers = data[0];
  var result = [];

  for (var i = 1; i < data.length; i++) {
    var row = {};
    var hasData = false;

    for (var j = 0; j < headers.length; j++) {
      var key = String(headers[j]).trim();
      if (!key) continue;

      var value = data[i][j];

      // 日付型の場合は文字列に変換
      if (value instanceof Date) {
        value = Utilities.formatDate(value, 'Asia/Tokyo', 'yyyy/MM/dd');
      }

      // TRUE/FALSE はシート上では真偽値になる。String(false || '') だと空文字になり、
      // 「active が FALSE なら非表示」の判定をすり抜けて隠したプランが出続けていた
      if (value === true) value = 'TRUE';
      else if (value === false) value = 'FALSE';
      else if (value === 0) value = '0';
      row[key] = String(value || '');
      // チェックボックスだけ（FALSE/0）の行は、これまでどおり空行として読み飛ばす
      if (row[key] && row[key] !== 'FALSE' && row[key] !== '0') hasData = true;
    }

    if (hasData) result.push(row);
  }

  return result;
}

/**
 * 設定シートをkey-valueマップに変換
 */
function getSettingsMap(ss) {
  var rows = sheetToObjects(ss, '設定');
  var map = {};
  rows.forEach(function(row) {
    if (row.key) {
      map[row.key] = row.value || '';
    }
  });
  return map;
}

/**
 * Google Drive の共有リンクを直接画像URLに変換
 */
function convertDriveLink(url) {
  if (!url) return '';

  // drive.google.com/file/d/FILE_ID/view 形式
  var match = url.match(/drive\.google\.com\/file\/d\/([-\w]+)/);
  if (match) {
    return 'https://lh3.googleusercontent.com/d/' + match[1];
  }

  // drive.google.com/open?id=FILE_ID 形式
  match = url.match(/drive\.google\.com\/open\?id=([-\w]+)/);
  if (match) {
    return 'https://lh3.googleusercontent.com/d/' + match[1];
  }

  return url;
}

/**
 * CORS対応のJSONレスポンスを作成
 */
function createJsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * テスト用: 全データを確認
 */
function testGetAllData() {
  var response = doGet({ parameter: { type: 'all' } });
  Logger.log(response.getContent());
}

/**
 * テスト用: 料理データを確認
 */
function testGetCuisineData() {
  var response = doGet({ parameter: { type: 'cuisine' } });
  Logger.log(response.getContent());
}

/**
 * テスト用: シミュレーター設定を確認
 */
function testGetConfigData() {
  var response = doGet({ parameter: { type: 'config' } });
  Logger.log(response.getContent());
}

/**
 * 会場シートを最新データに更新する
 * GASエディタから一度だけ手動実行してください
 * ※既存データを上書きします
 */
function updateVenueSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('会場');
  if (!sheet) {
    sheet = ss.insertSheet('会場');
  }

  // ヘッダー
  var headers = ['id', 'label', 'area', 'base', 'extra', 'floor', 'layouts', 'foodPlans', 'sortOrder'];

  // データ
  var venues = [
    ['suehiro_east', '末広（東）', '102㎡（31坪）', 33000, 16500, '2F', '{"スクール":28,"コの字":24,"ロの字":36,"立食":30}', '["kaiseki","sitting","bento_banquet","warigo"]', 1],
    ['suehiro_mid', '末広（中）', '108㎡（33坪）', 33000, 16500, '2F', '{"スクール":28,"コの字":24,"ロの字":36,"円卓":32,"着席ブッフェ":32,"立食":40}', '', 2],
    ['suehiro_west', '末広（西）', '113㎡（34坪）', 33000, 16500, '2F', '{"スクール":42,"コの字":28,"ロの字":48,"円卓":25,"着席ブッフェ":40,"立食":50}', '', 3],
    ['suehiro_mid_east', '末広（中＋東）', '210㎡', 66000, 33000, '2F', '{"円卓":48,"着席ブッフェ":64,"立食":60}', '', 4],
    ['suehiro_west_mid', '末広（西＋中）', '221㎡（66坪）', 66000, 33000, '2F', '{"スクール":54,"コの字":32,"円卓":48,"着席ブッフェ":76,"立食":60}', '', 5],
    ['suehiro_all', '末広（全室）', '323㎡（97坪）', 99000, 49500, '2F', '{"スクール":102,"コの字":56,"円卓":75,"着席ブッフェ":120,"立食":150}', '', 6],
    ['hakuun', '白雲の間', '78畳（126㎡）', 33000, 16500, '8F', '{"スクール":99,"ロの字":56,"円卓":60}', '["kaiseki","sitting","bento_banquet","warigo"]', 7],
    ['hatsune', '初音の間', '24畳（45㎡）', 33000, 16500, '8F', '{"ロの字":16,"円卓":12}', '["kaiseki","warigo"]', 8]
  ];

  // シートをクリアして書き込み
  sheet.clear();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  if (venues.length > 0) {
    sheet.getRange(2, 1, venues.length, headers.length).setValues(venues);
  }

  // 書式調整
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f0f0f0');
  sheet.autoResizeColumns(1, headers.length);

  Logger.log('会場シートを更新しました: ' + venues.length + '件');
}


// ===================================================================
// ▼▼▼ 管理画面（編集UI）＋書き込み層  ここから追記 ▼▼▼
//   - doGet の JSON 契約は変更しない（?type=seo と ?page=admin を追加したのみ）
//   - 書き込みは google.script.run 経由（CORS/トークン不要）
// ===================================================================

/**
 * 管理画面の共有パスワード（実質のアクセスゲート）
 * スクリプトのプロパティ（プロジェクトの設定 → スクリプト プロパティ）に
 * キー ADMIN_PASSWORD で登録する。従業員には別途このパスワードを共有する。
 * ※コードに直書きしない（プロパティで管理し、変更・ローテーションを容易にする）
 */

/**
 * GitHub リポジトリ（「今すぐ反映」ボタン用）
 */
var GITHUB_REPO = 'murase-lab/banquet-service';

/**
 * シート・スキーマ定義（UI描画とサーバ検証の単一の源）
 * type: id | text | textarea | number | bool | select | image | json-object | json-array | image-list
 * key: 一意キー列名（null は行キーなし）
 * singleRow: true なら1行のみ（追加/削除不可・編集のみ）
 * reindex: true なら sortOrder を 1..N で振り直す
 * keyValue: true なら key/value 形式（設定シート）
 * editOnly: true なら既存行の編集のみ（追加/削除不可）。文面のようにキーが
 *           HTML側のマーカーと1対1で対応し、行だけ足しても意味がない表に使う
 * groupBy: 列名を指定すると管理画面にその列での絞り込みUIが出る（行数が多い表向け）
 * 列の readOnly: true なら編集フォームで入力不可（構造側が決める値をスタッフに触らせない）
 */
var SHEET_SCHEMA = {
  // 管理画面の表示用:
  //   シート label = 画面の見出し／ title・help = 入力欄の日本語名と説明
  //   advanced: true = 「その他の設定」に折りたたむ（ふだん触らない項目）
  //   reflect: 'now'（保存→再読み込みで即反映） / 'build'（GitHub Actions で1〜2分）
  '料理プラン': {
    label: 'お料理の価格・内容', itemName: 'お料理', key: 'id', singleRow: false, reindex: true, reflect: 'now',
    columns: [
      { name: 'id',           type: 'id',       title: '管理用ID', advanced: true },
      { name: 'label',        type: 'text',     title: 'お料理の名前' },
      { name: 'price',        type: 'number',   title: '価格（お一人さま・税込）', help: 'コースを登録しているお料理は、コースのいちばん安い価格が自動で表示されます。' },
      { name: 'note',         type: 'text',     title: 'ひとこと説明', help: '名前の下に小さく出る一文です。' },
      { name: 'description',  type: 'textarea', title: 'くわしい説明（お料理ページ）' },
      { name: 'image',        type: 'image',    title: '写真' },
      { name: 'active',       type: 'bool',     title: 'ホームページに表示する' },
      { name: 'venueIncluded', type: 'bool',    title: '会場費込みのプラン', advanced: true, help: 'オンにすると、このお料理を選んだときシミュレーターで会場費が無料になります。' },
      { name: 'badgeText',    type: 'text',     title: '写真の上のラベル', advanced: true },
      { name: 'badgeColor',   type: 'select',   title: 'ラベルの色', advanced: true, options: ['primary', 'accent-gold', 'gray-800'], optionLabels: ['紺', '金', '濃いグレー'] },
      { name: 'sortOrder',    type: 'number',   title: '表示する順番', advanced: true }
    ]
  },
  'コース': {
    label: 'お料理のコース', itemName: 'コース', key: 'id', singleRow: false, reindex: true, reflect: 'now',
    columns: [
      { name: 'id',          type: 'id',         title: '管理用ID', advanced: true },
      { name: 'categoryId',  type: 'select',     title: 'どのお料理のコースか', optionsSource: 'foodplans' },
      { name: 'label',       type: 'text',       title: 'コースの名前', help: '例：5,200円コース' },
      { name: 'price',       type: 'number',     title: '価格（お一人さま・税込）' },
      { name: 'images',      type: 'image-list', title: '写真（何枚でも）' },
      { name: 'description', type: 'textarea',   title: 'コースの内容' },
      { name: 'active',      type: 'bool',       title: 'ホームページに表示する' },
      { name: 'sortOrder',   type: 'number',     title: '表示する順番', advanced: true }
    ]
  },
  'フリードリンク': {
    label: 'フリードリンク', itemName: 'フリードリンク', key: null, singleRow: true, reindex: false, reflect: 'now',
    columns: [
      { name: 'price',       type: 'number',   title: '料金（お一人さま・税込）' },
      { name: 'duration',    type: 'text',     title: '時間', help: '例：110分' },
      { name: 'description', type: 'textarea', title: '飲み物の内容' },
      { name: 'image',       type: 'image',    title: '写真' }
    ]
  },
  '会場': {
    label: '会場と会場費', itemName: '会場', key: 'id', singleRow: false, reindex: true, reflect: 'now',
    columns: [
      { name: 'id',        type: 'id',          title: '管理用ID', advanced: true },
      { name: 'label',     type: 'text',        title: '会場の名前' },
      { name: 'area',      type: 'text',        title: '広さ', help: '例：102㎡（30坪）' },
      { name: 'floor',     type: 'text',        title: '階', help: '例：2F' },
      { name: 'base',      type: 'number',      title: '会場費（税込）' },
      { name: 'extra',     type: 'number',      title: '延長料金（税込）' },
      { name: 'layouts',   type: 'json-object', title: 'レイアウト別の人数' },
      { name: 'foodPlans', type: 'json-array',  title: 'この会場で選べるお料理', help: 'ひとつも選ばないと、すべてのお料理が選べます。' },
      { name: 'sortOrder', type: 'number',      title: '表示する順番', advanced: true }
    ]
  },
  '備品': {
    label: '備品の料金', itemName: '備品', key: 'id', singleRow: false, reindex: true, reflect: 'now',
    columns: [
      { name: 'id',        type: 'id',     title: '管理用ID', advanced: true },
      { name: 'label',     type: 'text',   title: '備品の名前' },
      { name: 'price',     type: 'number', title: '料金（税込）' },
      { name: 'sortOrder', type: 'number', title: '表示する順番', advanced: true }
    ]
  },
  '飲物': {
    label: 'お飲み物（単品）の料金', itemName: 'お飲み物', key: 'id', singleRow: false, reindex: true, reflect: 'now',
    columns: [
      { name: 'id',        type: 'id',     title: '管理用ID', advanced: true },
      { name: 'label',     type: 'text',   title: 'お飲み物の名前' },
      { name: 'price',     type: 'number', title: '料金（税込）' },
      { name: 'sortOrder', type: 'number', title: '表示する順番', advanced: true }
    ]
  },
  '設定': {
    label: '住所・電話番号など', itemName: '施設情報', key: 'key', singleRow: false, reindex: false, keyValue: true, reflect: 'build',
    keyLabels: {
      facility_name: '施設名', facility_company: '会社名', facility_address: '住所',
      facility_tel: '電話番号', facility_fax: 'FAX番号'
    },
    columns: [
      { name: 'key',   type: 'text', title: '項目', readOnly: true },
      { name: 'value', type: 'text', title: '内容' }
    ]
  },
  '文面': {
    label: 'ページの文章', itemName: '文章', key: 'key', singleRow: false, reindex: false, reflect: 'build',
    editOnly: true, groupBy: 'page',
    columns: [
      // key は id 型にしない。id 型の検証は英数字と _ のみを許すが、
      // 文面のキーは page.section.element というドット区切りのため必ず弾かれる
      { name: 'key',     type: 'text',     title: '管理用キー', readOnly: true, advanced: true },
      { name: 'page',    type: 'text',     title: 'ページ', readOnly: true, advanced: true },
      { name: 'section', type: 'text',     title: '場所', readOnly: true, advanced: true },
      { name: 'label',   type: 'text',     title: '項目', readOnly: true, advanced: true },
      { name: 'value',   type: 'textarea', title: '文章', help: '普通の文章だけを入れてください。改行はそのままホームページに出ます。' },
      { name: 'note',    type: 'text',     title: 'メモ', readOnly: true, advanced: true }
    ]
  },
  'SEO': {
    label: '検索結果の表示（SEO）', itemName: 'ページ', key: 'page', singleRow: false, reindex: false, reflect: 'build', expert: true,
    columns: [
      { name: 'page',        type: 'text',     title: 'ページ', readOnly: true },
      { name: 'title',       type: 'text',     title: '検索結果に出るページ名' },
      { name: 'description', type: 'textarea', title: '検索結果に出る説明文' },
      { name: 'ogImage',     type: 'image',    title: 'LINEなどで共有したときの画像' },
      { name: 'noindex',     type: 'bool',     title: '検索結果に出さない', advanced: true }
    ]
  }
};

// ── 認証（共有パスワード方式） ────────────────────
function assertAdmin_(pw) {
  var expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!expected) {
    throw new Error('ADMIN_PASSWORD が未設定です（スクリプトのプロパティに登録してください）');
  }
  if (String(pw == null ? '' : pw) !== String(expected)) {
    throw new Error('パスワードが違います');
  }
  return true;
}

// ── 管理画面レンダラ ──────────────────────────────
// シェルHTMLは誰でも取得可（機密なし）。データ取得・書き込みは
// すべて assertAdmin_(pw) で守られるため、パスワードなしでは何もできない。
function renderAdminPage_() {
  var t = HtmlService.createTemplateFromFile('Admin');
  return t.evaluate()
    .setTitle('バンケットサービス 管理')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** HTMLパーシャルの取り込み（<?!= include('AdminJs') ?>） */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// ── SEO 読み取り（doGet ?type=seo 用） ────────────
function getSeoData(ss) {
  var rows = sheetToObjects(ss, 'SEO');
  var pages = rows.filter(function(r) { return r.page; }).map(function(r) {
    return {
      page: r.page,
      title: r.title || '',
      description: r.description || '',
      ogImage: r.ogImage ? convertDriveLink(r.ogImage) : '',
      noindex: String(r.noindex).toUpperCase() === 'TRUE'
    };
  });
  return { pages: pages };
}

// ── 文面 読み取り（doGet ?type=texts 用） ──────────
/**
 * 「文面」シートを { key: value } に畳んで返す。
 * 住所・電話などの施設情報は文面シートに行を持たせず、既存の「設定」シートから
 * facility.* の仮想キーとして合成する（正本を1箇所に保つため）。
 * シート未作成・データ0件でも例外にせず空マップを返す。
 */
function getTextsData(ss) {
  var rows = sheetToObjects(ss, '文面');
  var texts = {};
  rows.forEach(function(r) {
    if (r.key) texts[String(r.key).trim()] = String(r.value == null ? '' : r.value);
  });

  var s = getSettingsMap(ss);
  if (s['facility_name'])    texts['facility.name']    = s['facility_name'];
  if (s['facility_company']) texts['facility.company'] = s['facility_company'];
  if (s['facility_address']) texts['facility.address'] = s['facility_address'];
  if (s['facility_tel'])     texts['facility.tel']     = s['facility_tel'];
  if (s['facility_fax'])     texts['facility.fax']     = s['facility_fax'];

  return { texts: texts };
}

// ── 書き込み内部ヘルパー ──────────────────────────
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000); // 20秒。取れなければ例外
  try { return fn(); } finally { lock.releaseLock(); }
}

function getSheetOrThrow_(ss, name) {
  var s = ss.getSheetByName(name);
  if (!s) throw new Error('シートがありません: ' + name);
  return s;
}

/** キー列の値で1行を読み出す（無ければ空オブジェクト） */
function readRowByKey_(ss, sheetName, keyCol, keyValue) {
  var rows = sheetToObjects(ss, sheetName);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][keyCol]).trim() === String(keyValue).trim()) return rows[i];
  }
  return {};
}

/** key列で対象行を特定（1始まり・ヘッダー含む）。無ければ -1 */
function findRowIndex_(sheet, keyCol, keyValue) {
  var data = sheet.getDataRange().getValues();
  var headers = data[0].map(function(h) { return String(h).trim(); });
  var col = headers.indexOf(keyCol);
  if (col === -1) throw new Error('キー列がありません: ' + keyCol);
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][col]).trim() === String(keyValue).trim()) return i + 1;
  }
  return -1;
}

function assertJson_(v, kind) {
  if (v === '' || v == null) return;
  var parsed;
  try { parsed = JSON.parse(v); } catch (e) { throw new Error('JSONの形式が不正です: ' + v); }
  if (kind === 'array' && !Array.isArray(parsed)) throw new Error('JSON配列で入力してください: ' + v);
  if (kind === 'object' && (Array.isArray(parsed) || typeof parsed !== 'object')) {
    throw new Error('JSONオブジェクトで入力してください: ' + v);
  }
}

/** 画像は生のまま保存（convertDriveLink は読み取り時に走るので二重変換しない） */
function normalizeImageInput_(v) {
  return v == null ? '' : String(v).trim();
}

/** schema に沿って rowObj を検証し、シート列順に並べた配列を返す */
function normalizeRow_(sheetName, sheet, rowObj) {
  var schema = SHEET_SCHEMA[sheetName];
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map(function(h) { return String(h).trim(); });
  return headers.map(function(h) {
    var col = null;
    for (var k = 0; k < schema.columns.length; k++) {
      if (schema.columns[k].name === h) { col = schema.columns[k]; break; }
    }
    var v = rowObj[h];
    if (!col) return v == null ? '' : v;
    switch (col.type) {
      case 'number':
        if (v === '' || v == null) return '';
        var n = Number(String(v).replace(/[,¥\s]/g, ''));
        if (isNaN(n)) throw new Error(h + ' は数値で入力してください: ' + v);
        return n;
      case 'bool':
        // 空欄は空欄のまま（サイトは active が空なら「表示」扱い。FALSE にすると消えてしまう）
        if (v === '' || v == null) return '';
        return (v === true || String(v).toUpperCase() === 'TRUE') ? 'TRUE' : 'FALSE';
      case 'image':
        return normalizeImageInput_(v);
      case 'json-object':
        assertJson_(v, 'object'); return v || '';
      case 'json-array':
        assertJson_(v, 'array'); return v || '';
      case 'image-list':
        assertJson_(v, 'array'); return v || '';
      case 'id':
        if (!/^[A-Za-z0-9_]+$/.test(v)) throw new Error('id は英数字とアンダースコアのみ: ' + v);
        return v;
      default:
        return v == null ? '' : String(v);
    }
  });
}

// ── 変更履歴・元に戻す ──────────────────────────
// 管理画面からの保存・追加・削除・並び替えを「変更履歴」シートに1件ずつ残す。
// 管理画面のホームの「最近の変更」と、保存後の「元に戻す」はこの記録を使う。
// before/after は sheetToObjects と同じ形（全部文字列）の行オブジェクトを JSON で持つ。
var HISTORY_SHEET = '変更履歴';
var HISTORY_HEADERS = ['id', 'at', 'sheet', 'key', 'action', 'summary', 'before', 'after', 'undone'];
var HISTORY_MAX_ROWS = 500;          // これを超えたら古いものから消す
var REORDER_MERGE_MS = 10 * 60 * 1000; // 10分以内の並び替えは1件にまとめる

function historySheet_(ss) {
  var sh = ss.getSheetByName(HISTORY_SHEET);
  if (!sh) {
    sh = ss.insertSheet(HISTORY_SHEET);
    sh.getRange(1, 1, 1, HISTORY_HEADERS.length).setValues([HISTORY_HEADERS]);
  }
  return sh;
}

function rowLabel_(sheetName, row) {
  var sc = SHEET_SCHEMA[sheetName] || {};
  row = row || {};
  if (sc.keyValue) return (sc.keyLabels && sc.keyLabels[row.key]) || row.key || '';
  if (sheetName === 'SEO') return row.page || '';
  return row.label || row[sc.key] || '';
}

function shortTitle_(col) {
  return String(col.title || col.name).replace(/（.*?）/g, '');
}

function fmtVal_(col, v) {
  if (col.type === 'number') {
    var n = Number(String(v).replace(/[,¥\s]/g, ''));
    return (v === '' || isNaN(n)) ? '（空）' : '¥' + n.toLocaleString('ja-JP');
  }
  var t = String(v == null ? '' : v).replace(/\s+/g, ' ');
  if (!t) return '（空）';
  return t.length > 24 ? t.slice(0, 24) + '…' : t;
}

function isTrue_(v) { return String(v).toUpperCase() === 'TRUE'; }

/** 変更内容を、管理画面に出す日本語の一文にする */
function summarizeChange_(sheetName, action, before, after) {
  var sc = SHEET_SCHEMA[sheetName];
  var what = sc.itemName || sc.label;
  var name = rowLabel_(sheetName, after || before);
  var head = name ? what + '「' + name + '」' : what;
  if (action === 'add') return head + 'を追加';
  if (action === 'delete') return head + 'を削除';
  if (action === 'reorder') return sc.label + 'の並び順を変更';
  var boolOf = function(c, v) {
    // active は空欄＝表示、それ以外の真偽列は空欄＝いいえ
    if (c.name === 'active') return String(v).toUpperCase() !== 'FALSE';
    return isTrue_(v);
  };
  var changed = sc.columns.filter(function(c) {
    var a = (before || {})[c.name], b = (after || {})[c.name];
    if (c.type === 'bool') return boolOf(c, a) !== boolOf(c, b);
    return c.name !== 'sortOrder' && String(a || '') !== String(b || '');
  });
  if (sheetName === '文面') return 'ページの文章「' + name + '」を変更';
  if (changed.length === 0) return head + 'を変更';
  if (changed.length === 1) {
    var c = changed[0];
    if (c.name === 'active') return head + 'を' + (boolOf(c, after.active) ? 'ホームページに表示' : '非表示に');
    if (c.type === 'number' || (c.type === 'text' && sheetName !== '文面') || sc.keyValue) {
      return head + 'の' + shortTitle_(c) + 'を ' + fmtVal_(c, before[c.name]) + ' → ' + fmtVal_(c, after[c.name]) + ' に変更';
    }
    return head + 'の' + shortTitle_(c) + 'を変更';
  }
  return head + 'の' + changed.slice(0, 3).map(shortTitle_).join('・') + (changed.length > 3 ? 'など' : '') + 'を変更';
}

function newHistoryId_() {
  return 'h' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
}

/** 1件記録して id を返す。中身が変わっていない保存は記録しない（null） */
function logChange_(ss, sheetName, action, key, before, after) {
  try {
    return logChangeInner_(ss, sheetName, action, key, before, after);
  } catch (e) {
    // 記録に失敗しても、保存そのものは済んでいる。保存失敗に見せない
    console.warn('変更履歴の記録に失敗: ' + e.message);
    return null;
  }
}
function logChangeInner_(ss, sheetName, action, key, before, after) {
  if (action === 'update' && sameRow_(before, after)) return null;
  if (action === 'reorder' && before.order.join('\n') === after.order.join('\n')) return null;
  var sh = historySheet_(ss);
  var now = Date.now();

  // 並び替えは↑↓を押すたびに呼ばれるので、直前の同じ表の並び替えにまとめる（before は最初のまま）
  if (action === 'reorder' && sh.getLastRow() >= 2) {
    var last = sh.getRange(sh.getLastRow(), 1, 1, HISTORY_HEADERS.length).getValues()[0];
    if (last[2] === sheetName && last[4] === 'reorder' && !isTrue_(last[8]) && now - Number(last[1]) < REORDER_MERGE_MS) {
      sh.getRange(sh.getLastRow(), 2).setValue(now);
      sh.getRange(sh.getLastRow(), 8).setValue(JSON.stringify(after));
      return String(last[0]);
    }
  }

  var id = newHistoryId_();
  sh.appendRow([id, now, sheetName, key == null ? '' : String(key), action,
    summarizeChange_(sheetName, action, before, after),
    before == null ? '' : JSON.stringify(before),
    after == null ? '' : JSON.stringify(after), '']);
  var extra = sh.getLastRow() - 1 - HISTORY_MAX_ROWS;
  if (extra > 0) sh.deleteRows(2, extra);
  return id;
}

function sameRow_(a, b) {
  a = a || {}; b = b || {};
  var keys = Object.keys(a).concat(Object.keys(b));
  for (var i = 0; i < keys.length; i++) {
    if (String(a[keys[i]] == null ? '' : a[keys[i]]) !== String(b[keys[i]] == null ? '' : b[keys[i]])) return false;
  }
  return true;
}

function currentOrder_(ss, sheetName) {
  var sc = SHEET_SCHEMA[sheetName];
  return sheetToObjects(ss, sheetName)
    .sort(function(a, b) { return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0); })
    .map(function(r) { return r[sc.key]; });
}

/** 記録しておいた行オブジェクトを、そのまま1行に書き戻す（元に戻す用） */
function writeRawRow_(sheet, sheetName, rowIdx, obj) {
  var sc = SHEET_SCHEMA[sheetName];
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map(function(h) { return String(h).trim(); });
  var arr = headers.map(function(h) {
    var v = obj[h] == null ? '' : obj[h];
    var col = sc.columns.filter(function(c) { return c.name === h; })[0];
    if (col && col.type === 'number' && v !== '' && !isNaN(Number(v))) return Number(v);
    if (col && col.type === 'bool') return v === '' ? '' : (isTrue_(v) ? 'TRUE' : 'FALSE');
    return v;
  });
  if (rowIdx === -1) sheet.appendRow(arr);
  else sheet.getRange(rowIdx, 1, 1, arr.length).setValues([arr]);
}

/** 最近の変更（新しい順） */
function adminListHistory(pw, limit) {
  assertAdmin_(pw);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var rows = sheetToObjects(ss, HISTORY_SHEET);
  rows.reverse();
  return rows.slice(0, limit || 20).map(function(r) {
    var sc = SHEET_SCHEMA[r.sheet] || {};
    var t = Number(r.at);
    return {
      id: r.id,
      at: t ? Utilities.formatDate(new Date(t), 'Asia/Tokyo', 'M月d日 H:mm') : '',
      sheet: r.sheet,
      sheetLabel: sc.label || r.sheet,
      action: r.action,
      summary: r.summary,
      undone: isTrue_(r.undone),
      canUndo: r.action !== 'undo' && !isTrue_(r.undone)
    };
  });
}

/** 記録した1件を元に戻す。そのあと同じところが変わっていたら戻さない */
function adminUndo(pw, historyId) {
  assertAdmin_(pw);
  return withLock_(function() {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var hs = historySheet_(ss);
    var hrow = findRowIndex_(hs, 'id', historyId);
    if (hrow === -1) throw new Error('この変更の記録が見つかりません');
    var v = hs.getRange(hrow, 1, 1, HISTORY_HEADERS.length).getValues()[0];
    var e = {};
    HISTORY_HEADERS.forEach(function(h, i) { e[h] = v[i]; });
    if (isTrue_(e.undone)) throw new Error('この変更は、もう元に戻してあります');
    if (e.action === 'undo') throw new Error('「元に戻した」記録は、さらに戻せません');

    var sheetName = String(e.sheet);
    var sc = SHEET_SCHEMA[sheetName];
    if (!sc) throw new Error('不明な表です: ' + sheetName);
    var sheet = getSheetOrThrow_(ss, sheetName);
    var before = e.before ? JSON.parse(e.before) : null;
    var after = e.after ? JSON.parse(e.after) : null;
    var LATER = 'この変更のあとに、同じところがまた変更されています。新しい変更から順に元に戻してください。';

    if (e.action === 'reorder') {
      if (currentOrder_(ss, sheetName).join('\n') !== after.order.join('\n')) throw new Error(LATER);
      var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
        .map(function(h) { return String(h).trim(); });
      var soCol = headers.indexOf('sortOrder');
      before.order.forEach(function(k, i) {
        var ri = findRowIndex_(sheet, sc.key, k);
        if (ri !== -1) sheet.getRange(ri, soCol + 1).setValue(i + 1);
      });
    } else if (sc.singleRow) {
      if (!sameRow_(sheetToObjects(ss, sheetName)[0], after)) throw new Error(LATER);
      writeRawRow_(sheet, sheetName, 2, before);
    } else if (e.action === 'add') {
      var ai = findRowIndex_(sheet, sc.key, after[sc.key]);
      if (ai === -1 || !sameRow_(readRowByKey_(ss, sheetName, sc.key, after[sc.key]), after)) throw new Error(LATER);
      sheet.deleteRow(ai);
    } else if (e.action === 'delete') {
      if (findRowIndex_(sheet, sc.key, before[sc.key]) !== -1) throw new Error(LATER);
      writeRawRow_(sheet, sheetName, -1, before);
    } else { // update
      var ui = findRowIndex_(sheet, sc.key, after[sc.key]);
      if (ui === -1 || !sameRow_(readRowByKey_(ss, sheetName, sc.key, after[sc.key]), after)) throw new Error(LATER);
      if (String(before[sc.key]) !== String(after[sc.key]) && findRowIndex_(sheet, sc.key, before[sc.key]) !== -1) throw new Error(LATER);
      writeRawRow_(sheet, sheetName, ui, before);
    }

    hs.getRange(hrow, HISTORY_HEADERS.indexOf('undone') + 1).setValue('TRUE');
    var summary = '元に戻しました：' + e.summary;
    hs.appendRow([newHistoryId_(), Date.now(), sheetName, e.key, 'undo', summary,
      e.after, e.before, '']);
    return { ok: true, sheet: sheetName, summary: summary, reflect: sc.reflect };
  });
}

// ── 書き込みAPI（google.script.run から呼ぶ） ──────
function adminGetSchema(pw) {
  assertAdmin_(pw);
  return SHEET_SCHEMA;
}

/** 生の文字列で全行を返す（doGet と違い非activeも含む・型変換なし） */
function adminListSheet(pw, sheetName) {
  assertAdmin_(pw);
  if (!SHEET_SCHEMA[sheetName]) throw new Error('不明なシート: ' + sheetName);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getSheetOrThrow_(ss, sheetName);
  var rows = sheetToObjects(ss, sheetName);
  return { sheet: sheetName, schema: SHEET_SCHEMA[sheetName], rows: rows };
}

function adminAddRow(pw, sheetName, rowObj) {
  assertAdmin_(pw);
  return withLock_(function() {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getSheetOrThrow_(ss, sheetName);
    var sc = SHEET_SCHEMA[sheetName];
    if (sc.singleRow || sc.editOnly) throw new Error('この表は行追加できません（編集のみ）');
    if (sc.key) {
      if (!rowObj[sc.key]) throw new Error(sc.key + ' は必須です');
      if (findRowIndex_(sheet, sc.key, rowObj[sc.key]) !== -1) {
        throw new Error('キーが重複しています: ' + rowObj[sc.key]);
      }
    }
    if (sc.reindex && (rowObj.sortOrder === '' || rowObj.sortOrder == null)) {
      var maxSo = 0;
      sheetToObjects(ss, sheetName).forEach(function(r) { maxSo = Math.max(maxSo, Number(r.sortOrder) || 0); });
      rowObj.sortOrder = maxSo + 1; // 末尾に追加
    }
    var arr = normalizeRow_(sheetName, sheet, rowObj);
    sheet.appendRow(arr);
    var added = sc.key ? readRowByKey_(ss, sheetName, sc.key, rowObj[sc.key]) : rowObj;
    var hid = logChange_(ss, sheetName, 'add', rowObj[sc.key], null, added);
    return { ok: true, row: rowObj, historyId: hid, summary: summarizeChange_(sheetName, 'add', null, added), reflect: sc.reflect };
  });
}

function adminUpdateRow(pw, sheetName, keyValue, rowObj) {
  assertAdmin_(pw);
  return withLock_(function() {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getSheetOrThrow_(ss, sheetName);
    var sc = SHEET_SCHEMA[sheetName];
    if (!sc.key) throw new Error('この表はキー更新できません');
    var rowIdx = findRowIndex_(sheet, sc.key, keyValue);
    if (rowIdx === -1) throw new Error('対象が見つかりません: ' + keyValue);

    // editOnly の表では readOnly 列（キーを含む）をサーバ側でも保護する。
    // UI の readOnly はクライアント側の制御でしかないため、そこだけに頼らない。
    // 文面のキーが書き換わるとHTMLのマーカーと突合できなくなり、その行が
    // 警告ログを残すだけで二度と反映されない状態になる。
    if (sc.editOnly) {
      var current = readRowByKey_(ss, sheetName, sc.key, keyValue);
      sc.columns.forEach(function(col) {
        if (col.readOnly || col.name === sc.key) rowObj[col.name] = current[col.name];
      });
      rowObj[sc.key] = keyValue;
    }

    // キー変更時は重複チェック
    if (rowObj[sc.key] && String(rowObj[sc.key]) !== String(keyValue)) {
      if (findRowIndex_(sheet, sc.key, rowObj[sc.key]) !== -1) {
        throw new Error('キーが重複しています: ' + rowObj[sc.key]);
      }
    }
    var beforeRow = readRowByKey_(ss, sheetName, sc.key, keyValue);
    // 管理画面は「変えた列だけ」を送る。送られていない列はシートの今の値を使う
    // （読み込んだ時点の行をまるごと書き戻すと、並び替えや他の人の変更を古い値で消してしまう）
    var merged = {};
    Object.keys(beforeRow).forEach(function(k) { merged[k] = beforeRow[k]; });
    Object.keys(rowObj).forEach(function(k) { merged[k] = rowObj[k]; });
    var arr = normalizeRow_(sheetName, sheet, merged);
    sheet.getRange(rowIdx, 1, 1, arr.length).setValues([arr]);
    var afterRow = readRowByKey_(ss, sheetName, sc.key, merged[sc.key] || keyValue);
    var hid = logChange_(ss, sheetName, 'update', keyValue, beforeRow, afterRow);
    return { ok: true, row: afterRow, historyId: hid, changed: !sameRow_(beforeRow, afterRow),
      summary: summarizeChange_(sheetName, 'update', beforeRow, afterRow), reflect: sc.reflect };
  });
}

function adminDeleteRow(pw, sheetName, keyValue) {
  assertAdmin_(pw);
  return withLock_(function() {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getSheetOrThrow_(ss, sheetName);
    var sc = SHEET_SCHEMA[sheetName];
    if (sc.singleRow || sc.editOnly) throw new Error('この表は削除できません（編集のみ）');
    if (sc.keyValue) throw new Error('設定は削除できません（値の編集のみ）');
    if (sheetName === '料理プラン') {
      var n = sheetToObjects(ss, 'コース').filter(function(c) { return String(c.categoryId) === String(keyValue); }).length;
      if (n > 0) throw new Error('このお料理にはコースが' + n + '件あるので削除できません。お客様に見せたくないときは「隠す」を使ってください。');
    }
    var rowIdx = findRowIndex_(sheet, sc.key, keyValue);
    if (rowIdx === -1) throw new Error('対象が見つかりません: ' + keyValue);
    var beforeRow = readRowByKey_(ss, sheetName, sc.key, keyValue);
    sheet.deleteRow(rowIdx);
    var hid = logChange_(ss, sheetName, 'delete', keyValue, beforeRow, null);
    return { ok: true, historyId: hid, summary: summarizeChange_(sheetName, 'delete', beforeRow, null), reflect: sc.reflect };
  });
}

/** sortOrder を orderedKeys の順で 1..N に振り直す */
function adminReorder(pw, sheetName, orderedKeys) {
  assertAdmin_(pw);
  return withLock_(function() {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getSheetOrThrow_(ss, sheetName);
    var sc = SHEET_SCHEMA[sheetName];
    if (!sc.reindex) throw new Error('この表は並び替えできません');
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
      .map(function(h) { return String(h).trim(); });
    var soCol = headers.indexOf('sortOrder');
    if (soCol === -1) throw new Error('sortOrder列がありません');
    var beforeOrder = currentOrder_(ss, sheetName);
    for (var i = 0; i < orderedKeys.length; i++) {
      var rowIdx = findRowIndex_(sheet, sc.key, orderedKeys[i]);
      if (rowIdx !== -1) sheet.getRange(rowIdx, soCol + 1).setValue(i + 1);
    }
    var hid = logChange_(ss, sheetName, 'reorder', '', { order: beforeOrder }, { order: currentOrder_(ss, sheetName) });
    return { ok: true, historyId: hid, reflect: sc.reflect };
  });
}

/** フリードリンク（1行のみ）編集専用 */
function adminUpdateSingleRow(pw, sheetName, rowObj) {
  assertAdmin_(pw);
  return withLock_(function() {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getSheetOrThrow_(ss, sheetName);
    var sc = SHEET_SCHEMA[sheetName];
    if (!sc.singleRow) throw new Error('この表は単一行編集ではありません');
    var beforeRow = sheetToObjects(ss, sheetName)[0] || {};
    var merged = {};
    Object.keys(beforeRow).forEach(function(k) { merged[k] = beforeRow[k]; });
    Object.keys(rowObj).forEach(function(k) { merged[k] = rowObj[k]; });
    var arr = normalizeRow_(sheetName, sheet, merged);
    sheet.getRange(2, 1, 1, arr.length).setValues([arr]);
    var afterRow = sheetToObjects(ss, sheetName)[0] || {};
    var hid = logChange_(ss, sheetName, 'update', '', beforeRow, afterRow);
    return { ok: true, row: afterRow, historyId: hid, changed: !sameRow_(beforeRow, afterRow),
      summary: summarizeChange_(sheetName, 'update', beforeRow, afterRow), reflect: sc.reflect };
  });
}

/** SEO行の保存（無ければ追加、あれば更新） */
function adminSaveSeoRow(pw, page, seoObj) {
  assertAdmin_(pw);
  seoObj.page = page;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getSheetOrThrow_(ss, 'SEO');
  var exists = findRowIndex_(sheet, 'page', page) !== -1;
  return exists ? adminUpdateRow(pw, 'SEO', page, seoObj) : adminAddRow(pw, 'SEO', seoObj);
}

/** 「今すぐ反映」→ GitHub Actions を repository_dispatch で起動 */
function adminTriggerResync(pw) {
  assertAdmin_(pw);
  var token = PropertiesService.getScriptProperties().getProperty('GITHUB_PAT');
  if (!token) throw new Error('GITHUB_PAT が未設定です（スクリプトのプロパティに登録してください）');
  var url = 'https://api.github.com/repos/' + GITHUB_REPO + '/dispatches';
  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
    payload: JSON.stringify({ event_type: 'resync' }),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code !== 204) throw new Error('GitHub 起動に失敗しました（HTTP ' + code + '）: ' + res.getContentText());
  return { ok: true };
}

/**
 * SEOシートを初期値で作成/更新する
 * GASエディタから一度だけ手動実行してください（既存を上書き）
 */
function updateSeoSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('SEO');
  if (!sheet) sheet = ss.insertSheet('SEO');

  var headers = ['page', 'title', 'description', 'ogImage', 'noindex'];
  var rows = [
    ['index',     '【公式】バンケットサービス | 岐阜キャッスルイン 宴会・会議・法要',
      '岐阜市・名鉄岐阜駅から徒歩1分。宴会・会議・法要・二次会に対応する岐阜キャッスルインのバンケットサービス。会席・ビュッフェ料理、最大150名の会場をご用意。', '', 'FALSE'],
    ['cuisine',   'お料理プラン | 岐阜キャッスルイン バンケットサービス',
      '会席・シッティング・ビュッフェ・折詰など、ご予算とシーンに合わせて選べるお料理プラン。フリードリンクもご用意しています。', '', 'FALSE'],
    ['venue',     '会場案内・レイアウト | 岐阜キャッスルイン バンケットサービス',
      '末広の間・白雲の間・初音の間など、10名の会議から150名の宴会まで対応する多彩な会場とレイアウトをご案内します。', '', 'FALSE'],
    ['pricing',   '各種料金表 | 岐阜キャッスルイン バンケットサービス',
      '会場費・お料理・お飲物・備品レンタルの料金表。宴会・会議・法要のご予算検討にお役立てください。', '', 'FALSE'],
    ['simulator', '料金シミュレーター | 岐阜キャッスルイン バンケットサービス',
      '人数・会場・料理・備品を選ぶだけで、宴会・会議の概算費用がその場でわかる料金シミュレーター。', '', 'FALSE'],
    ['party',     '二次会ご案内 | 岐阜キャッスルイン バンケットサービス',
      '結婚式二次会・各種パーティーに。岐阜駅前で好アクセス、幹事様の負担を減らすプランをご用意しています。', '', 'FALSE'],
    ['access',    'アクセス・会社概要 | 岐阜キャッスルイン バンケットサービス',
      '名鉄岐阜駅から徒歩1分。有限会社バンケットサービスの所在地・連絡先・会社概要のご案内。', '', 'FALSE']
  ];

  sheet.clear();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f0f0f0');
  sheet.autoResizeColumns(1, headers.length);
  Logger.log('SEOシートを更新しました: ' + rows.length + '件');
}

/**
 * 「コース」シートのヘッダー行を作成する（データは追加しない）
 * GASエディタから一度だけ手動実行してください。既にシートがあれば何もしません。
 */
function initCourseSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('コース');
  if (sheet) {
    Logger.log('「コース」シートは既に存在します（何もしません）');
    return;
  }
  sheet = ss.insertSheet('コース');
  var headers = ['id', 'categoryId', 'label', 'price', 'images', 'description', 'sortOrder', 'active'];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f0f0f0');
  sheet.autoResizeColumns(1, headers.length);
  Logger.log('「コース」シートを作成しました');
}

/**
 * テスト用: SEOデータを確認
 */
function testGetSeoData() {
  var response = doGet({ parameter: { type: 'seo' } });
  Logger.log(response.getContent());
}

/**
 * シートの画像URL（静的 /images/ の .png/.jpg）を .webp に一括置換する
 * WebP化に合わせて GASエディタから一度だけ手動実行してください。
 * ※Googleドライブの画像リンクは対象外（触らない）。
 */
function migrateImagesToWebp() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var targets = ['料理プラン', 'フリードリンク', '会場', 'SEO'];
  var re = /(\/images\/[^"\s]+?)\.(png|jpe?g)(\b)/gi;
  var changed = 0;
  targets.forEach(function(name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet || sheet.getLastRow() < 2) return;
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
      .map(function(h) { return String(h).trim(); });
    ['image', 'ogImage'].forEach(function(colName) {
      var col = headers.indexOf(colName);
      if (col === -1) return;
      var rng = sheet.getRange(2, col + 1, sheet.getLastRow() - 1, 1);
      var vals = rng.getValues();
      var dirty = false;
      for (var i = 0; i < vals.length; i++) {
        var v = String(vals[i][0] || '');
        if (!v) continue;
        // Driveリンクは除外
        if (/drive\.google\.com|googleusercontent\.com/.test(v)) continue;
        var nv = v.replace(re, '$1.webp$3');
        if (nv !== v) { vals[i][0] = nv; dirty = true; changed++; }
      }
      if (dirty) rng.setValues(vals);
    });
  });
  Logger.log('画像URLを .webp に置換: ' + changed + '件');
}

// ===================================================================
// ▲▲▲ 管理画面（編集UI）＋書き込み層  ここまで追記 ▲▲▲
// ===================================================================

// ===================================================================
// ▼▼▼ お問い合わせ受付（doPost）  ここから ▼▼▼
// ===================================================================
// サイトのフォーム（料金シミュレーター等）から fetch POST で受け取り、
//   1) 「問い合わせ」シートに記録（先に記録するので、メールが届かなくても取りこぼさない）
//   2) INQUIRY_TO にメール送信（返信先=お客様のアドレス）
// を行う。お客様への自動返信はしない（第三者アドレスへの踏み台化を防ぐため）。
//
// 静的サイトからは Content-Type を付けずに JSON 文字列を送る（text/plain 扱い＝
// プリフライト不要）。必ず JSON を返すので、失敗時はサイト側が電話・アドレスを案内する。
//
// MailApp を初めて使うときは、エディタで testInquiryMail() を1回実行して権限を承認してから
// 「デプロイを管理 → 新バージョン」で反映すること（承認前に反映すると既存APIも止まる恐れ）。

var INQUIRY_TO = 'bs-service@vesta.ocn.ne.jp';
var INQUIRY_SHEET = '問い合わせ';
var INQUIRY_SENDER_NAME = 'バンケットサービス ホームページ';
var INQUIRY_DAILY_MAIL_LIMIT = 100; // これを超えたら記録のみ（スパム集中時の暴走防止）
var INQUIRY_MIN_FILL_MS = 3000;     // フォームを開いてから3秒未満の送信はボット扱い
var INQUIRY_HEADERS = ['受付日時', '経路', '会社名・団体名', 'お名前', 'メール', '電話',
  'ご希望日', 'ご利用目的', 'お問い合わせ内容', 'メール送信', '備考'];
var INQUIRY_SOURCES = { simulator: '料金シミュレーター', contact: 'お問い合わせフォーム' };

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return createJsonResponse(handleInquiry_(data));
  } catch (err) {
    console.error('doPost error: ' + (err && err.stack || err));
    return createJsonResponse({ ok: false, error: 'server_error' });
  }
}

function handleInquiry_(data) {
  // ボット判定は「成功したふり」をして何もしない（判定方法をボットに教えない）
  if (data.hp) return { ok: true };
  if (typeof data.elapsed === 'number' && data.elapsed < INQUIRY_MIN_FILL_MS) return { ok: true };

  var f = {
    source:  INQUIRY_SOURCES[data.source] ? data.source : 'contact',
    company: cleanLine_(data.company, 200),
    name:    cleanLine_(data.name, 100),
    email:   cleanLine_(data.email, 254),
    tel:     cleanLine_(data.tel, 30),
    date:    cleanLine_(data.date, 30),
    purpose: cleanLine_(data.purpose, 50),
    message: cleanText_(data.message, 5000)
  };

  if (!f.name) return { ok: false, error: 'invalid', field: 'name' };
  if (!f.email && !f.tel) return { ok: false, error: 'invalid', field: 'contact' };
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) {
    return { ok: false, error: 'invalid', field: 'email' };
  }

  var note = '';
  var urlCount = (f.message.match(/https?:\/\//gi) || []).length;
  var spamSuspect = urlCount >= 3;
  if (spamSuspect) note = 'スパム疑い（URL ' + urlCount + '件）のためメール未送信';

  var receivedAt = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1) 記録（先に行う）
  var rowIndex = withLock_(function () {
    var sheet = getOrCreateInquirySheet_(ss);
    sheet.appendRow([receivedAt, INQUIRY_SOURCES[f.source], f.company, f.name, f.email, f.tel,
      f.date, f.purpose, f.message, spamSuspect ? '未送信' : '送信中', note].map(sheetSafe_));
    return sheet.getLastRow();
  });

  if (spamSuspect) return { ok: true };

  // 2) メール送信
  var status = '送信済み';
  var mailed = false;
  try {
    if (!takeDailyMailSlot_()) {
      status = '未送信';
      note = '1日の送信上限（' + INQUIRY_DAILY_MAIL_LIMIT + '件）超過のため記録のみ';
    } else {
      sendInquiryMail_(f, receivedAt);
      mailed = true;
    }
  } catch (err) {
    status = '送信失敗';
    note = String(err && err.message || err).slice(0, 300);
    console.error('inquiry mail failed: ' + note);
  }

  var sheet = ss.getSheetByName(INQUIRY_SHEET);
  sheet.getRange(rowIndex, 10, 1, 2).setValues([[status, sheetSafe_(note)]]);

  // 届いていないのに「送信しました」と出さない（お客様に電話・アドレスを案内させる）
  return mailed ? { ok: true } : { ok: false, error: 'mail_failed' };
}

function sendInquiryMail_(f, receivedAt) {
  var label = INQUIRY_SOURCES[f.source];
  var who = f.company ? f.company + ' ' + f.name : f.name;
  var lines = [
    'ホームページの' + label + 'からお問い合わせがありました。',
    '',
    '──────────────────────',
    '■ 受付日時　　: ' + receivedAt,
    '■ 会社名・団体名: ' + (f.company || '（未記入）'),
    '■ お名前　　　: ' + f.name,
    '■ メール　　　: ' + (f.email || '（未記入）'),
    '■ 電話番号　　: ' + (f.tel || '（未記入）'),
    '■ ご希望日　　: ' + (f.date || '（未記入）'),
    '■ ご利用目的　: ' + (f.purpose || '（未記入）'),
    '──────────────────────',
    '',
    f.message || '（本文なし）',
    '',
    '──────────────────────',
    f.email
      ? 'このメールに「返信」すると、お客様（' + f.email + '）に届きます。'
      : 'メールアドレスの記入がないため、お電話でご連絡ください。',
    '※このメールはホームページから自動送信されています。'
  ];
  var opts = { name: INQUIRY_SENDER_NAME };
  if (f.email) opts.replyTo = f.email;
  MailApp.sendEmail(INQUIRY_TO, '【HP問い合わせ】' + label + '／' + who + ' 様', lines.join('\n'), opts);
}

function getOrCreateInquirySheet_(ss) {
  var sheet = ss.getSheetByName(INQUIRY_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(INQUIRY_SHEET);
    sheet.getRange(1, 1, 1, INQUIRY_HEADERS.length).setValues([INQUIRY_HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** 当日の送信件数を数え、上限内なら1件分を確保して true */
function takeDailyMailSlot_() {
  if (MailApp.getRemainingDailyQuota() < 1) return false;
  var props = PropertiesService.getScriptProperties();
  var key = 'INQUIRY_MAIL_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd');
  return withLock_(function () {
    var n = Number(props.getProperty(key) || 0);
    if (n >= INQUIRY_DAILY_MAIL_LIMIT) return false;
    props.setProperty(key, String(n + 1));
    return true;
  });
}

/** 1行項目: 改行・制御文字を除去して長さを制限（件名・返信先へのヘッダ注入対策） */
function cleanLine_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max);
}

/** 複数行項目: 改行とタブ以外の制御文字を除去して長さを制限 */
function cleanText_(v, max) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

/** シートの数式として解釈されないようにする（= + - @ で始まる値の先頭に ' を付ける） */
function sheetSafe_(v) {
  var s = String(v == null ? '' : v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/**
 * 権限承認＋動作確認用。エディタから1回実行する。
 * 実行したアカウント自身にテストメールを送る（お客様・クライアントには送らない）。
 */
function testInquiryMail() {
  var me = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail(me, '【テスト】HP問い合わせメールの権限確認',
    'お問い合わせフォーム用のメール送信権限が有効になりました。\n残り送信可能数（本日）: ' +
    MailApp.getRemainingDailyQuota(), { name: INQUIRY_SENDER_NAME });
  getOrCreateInquirySheet_(SpreadsheetApp.getActiveSpreadsheet());
  Logger.log('テストメールを ' + me + ' に送信しました。「' + INQUIRY_SHEET + '」シートも用意済みです。');
}

// ===================================================================
// ▲▲▲ お問い合わせ受付（doPost）  ここまで ▲▲▲
// ===================================================================
