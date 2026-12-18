// 期間限定キャンペーン（Amazonアソシエイト）。
//
// 出力条件は次の両方が真のときだけ（二重ガード）:
//   1. campaigns.json の enabled が真偽値の true
//   2. trackingId が Amazon.co.jp のトラッキングID（英字で始まり -22 で終わる）
// さらに各キャンペーンは startsAt 以上 endsAt 以下のときだけ出す。
// endsAt を過ぎたらビルド時に HTML を出さない。閲覧中に期限を跨いだ場合は
// ページ末尾のスクリプトが data-hide-after（UNIXエポックミリ秒）を見て消す。
// 終了日時は ISO 8601 の +09:00 で持つ。比較は絶対時刻なので、閲覧者のタイムゾーンには依存しない。

import fs from 'node:fs';
import path from 'node:path';

/** Amazonアソシエイト・プログラム運営規約の定型開示。この文を欠いたままリンクは出さない。 */
export const AMAZON_DISCLOSURE =
  'Amazonのアソシエイトとして、家計の制度ログは適格販売により収入を得ています。';

const TRACKING_ID = /^[A-Za-z][A-Za-z0-9]{0,40}-22$/;
const JST_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/;
const REQUIRED_KEYS = ['id', 'title', 'url', 'startsAt', 'endsAt', 'endsLabel', 'detail', 'linkLabel'];

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function isValidTrackingId(id) {
  return typeof id === 'string' && TRACKING_ID.test(id);
}

function emptyProgram(reason) {
  return {
    active: false,
    reason,
    html: '',
    disclosureHtml: '',
    script: '',
    count: 0,
    trackingId: '',
  };
}

function parseJstInstant(value, label) {
  if (typeof value !== 'string' || !JST_INSTANT.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error(`${label} は YYYY-MM-DDTHH:mm:ss+09:00 で書きます → ${value}`);
  }
  return Date.parse(value);
}

function amazonUrl(raw, label) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`${label} の url が不正です → ${raw}`);
  }
  if (u.protocol !== 'https:' || u.hostname !== 'www.amazon.co.jp') {
    throw new Error(`${label} の url は https://www.amazon.co.jp/ のみです → ${raw}`);
  }
  return u;
}

/** 既存のクエリを残したまま tag を付ける。同じキーがあれば上書きする。 */
export function withAssociateTag(rawUrl, trackingId) {
  const u = amazonUrl(rawUrl, 'campaigns.json');
  u.searchParams.set('tag', trackingId);
  return u.toString();
}

function readCampaigns(config) {
  if (config.campaigns == null) return [];
  if (!Array.isArray(config.campaigns)) {
    throw new Error('campaigns.json: campaigns は配列で書きます');
  }
  const seen = new Set();
  return config.campaigns.map((c, i) => {
    const where = `campaigns.json: campaigns[${i}]`;
    if (c == null || typeof c !== 'object') throw new Error(`${where} がオブジェクトではありません`);
    for (const key of REQUIRED_KEYS) {
      if (typeof c[key] !== 'string' || !c[key].trim()) {
        throw new Error(`${where} の ${key} が空です`);
      }
    }
    if (seen.has(c.id)) throw new Error(`${where} の id が重複しています → ${c.id}`);
    seen.add(c.id);
    if (`${c.title}${c.detail}${c.endsLabel}`.includes('誰でも99円')) {
      throw new Error(`${where} に「誰でも99円」と書けません。対象になるかはログイン後の登録画面によります`);
    }
    const startMs = parseJstInstant(c.startsAt, `${where} の startsAt`);
    const endMs = parseJstInstant(c.endsAt, `${where} の endsAt`);
    if (endMs < startMs) throw new Error(`${where} の endsAt が startsAt より前です`);
    amazonUrl(c.url, where);
    return { ...c, startMs, endMs };
  });
}

/**
 * 終了日時を過ぎたノードを消す。ビルド前に期限を跨いだ静的HTML用。
 * data-hide-after は終了日時の UNIX エポックミリ秒。同時刻ちょうどはまだ表示し、過ぎたら消す。
 */
export function campaignHideScript() {
  return `(function () {
  var now = Date.now();
  var nodes = document.querySelectorAll('[data-hide-after]');
  for (var i = 0; i < nodes.length; i++) {
    var end = Number(nodes[i].getAttribute('data-hide-after'));
    if (Number.isFinite(end) && now > end) nodes[i].remove();
  }
  var roots = document.querySelectorAll('[data-campaign-root]');
  for (var j = 0; j < roots.length; j++) {
    if (!roots[j].querySelector('[data-campaign-item]')) roots[j].remove();
  }
})();`;
}

function disclosureParagraph(className, hideAfter, text) {
  return (
    `<p class="${className}" data-amazon-disclosure data-hide-after="${hideAfter}">${esc(text)}</p>`
  );
}

/**
 * campaigns.json を解釈して、出す HTML を決める。
 * ファイルの中身が不正なら、無効でもビルドを落とす（公開スイッチを入れる前に気づくため）。
 */
export function renderCampaignProgram(config, nowMs) {
  if (config == null || typeof config !== 'object') {
    throw new Error('campaigns.json: オブジェクトである必要があります');
  }
  if (config.enabled !== true && config.enabled !== false) {
    throw new Error('campaigns.json: enabled は true か false です');
  }
  if (config.trackingId != null && typeof config.trackingId !== 'string') {
    throw new Error('campaigns.json: trackingId は文字列です');
  }
  const trackingId = config.trackingId ?? '';
  if (typeof config.associateDisclosure !== 'string' || !config.associateDisclosure.includes(AMAZON_DISCLOSURE)) {
    throw new Error(
      'campaigns.json: associateDisclosure に「' + AMAZON_DISCLOSURE + '」がありません',
    );
  }
  const campaigns = readCampaigns(config);
  if (campaigns.length && (typeof config.priceNote !== 'string' || !config.priceNote.trim())) {
    throw new Error('campaigns.json: priceNote が空です');
  }
  const heading =
    typeof config.heading === 'string' && config.heading.trim()
      ? config.heading.trim()
      : '期間限定のキャンペーン';

  const open = config.enabled === true && isValidTrackingId(trackingId);
  if (!open) return emptyProgram('gated');

  const live = campaigns.filter((c) => nowMs >= c.startMs && nowMs <= c.endMs);
  if (!live.length) {
    const expired = campaigns.length > 0 && campaigns.every((c) => nowMs > c.endMs);
    return emptyProgram(expired ? 'expired' : 'outside');
  }

  const hideAfter = Math.max(...live.map((c) => c.endMs));
  const items = live
    .map((c) => {
      const href = withAssociateTag(c.url, trackingId);
      return (
        `<li class="campaign__item" data-campaign-item data-hide-after="${c.endMs}">` +
        `<p class="campaign__name">${esc(c.title)}</p>` +
        `<p class="campaign__detail">${esc(c.detail)}</p>` +
        `<p class="campaign__until">${esc(c.endsLabel)}</p>` +
        `<p class="campaign__action"><a class="campaign__link" href="${esc(href)}" target="_blank" rel="sponsored noopener noreferrer">${esc(c.linkLabel)}</a></p>` +
        `</li>`
      );
    })
    .join('');

  const html =
    `<aside class="campaign" data-campaign-root data-hide-after="${hideAfter}" aria-label="期間限定の広告">` +
    `<p class="campaign__kicker">広告</p>` +
    `<h2 class="campaign__title">${esc(heading)}</h2>` +
    `<ul class="campaign__list">${items}</ul>` +
    `<p class="campaign__note">${esc(config.priceNote.trim())}</p>` +
    disclosureParagraph('campaign__disclosure', hideAfter, config.associateDisclosure.trim()) +
    `</aside>`;

  return {
    active: true,
    reason: 'live',
    html,
    disclosureHtml: disclosureParagraph('disclosure disclosure--amazon', hideAfter, config.associateDisclosure.trim()),
    script: `<script>${campaignHideScript()}</script>`,
    count: live.length,
    trackingId,
  };
}

export function loadCampaigns(contentDir, nowMs) {
  const file = path.join(contentDir, 'campaigns.json');
  if (!fs.existsSync(file)) return emptyProgram('missing');
  let json;
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`campaigns.json を読めません: ${err.message}`);
  }
  return renderCampaignProgram(json, nowMs);
}

/**
 * 記事末の「次の一歩」。キャンペーン枠とは別で、特定の本は選ばない。
 * 出す条件は campaigns.json の enabled と有効な trackingId（期限切れの件が残っていても、本の検索リンクは出す）。
 * 原稿に amazon.co.jp もアソシエイト表記も書かない。リンクと開示はこの関数が組む。
 * リンクが1本も無い枠には、開示文を出さない。
 */
export function loadReadingPaths(contentDir) {
  const file = path.join(contentDir, 'reading-paths.json');
  if (!fs.existsSync(file)) return { htmlFor: () => '' };
  const raw = fs.readFileSync(file, 'utf8');
  if (raw.includes('Amazonのアソシエイト')) {
    throw new Error(
      'reading-paths.json にアソシエイト表記があります' +
        ' / 対処: 表記は campaigns.json の associateDisclosure から、リンクがあるときだけ出す',
    );
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(`reading-paths.json を読めません: ${err.message}`);
  }
  const campFile = path.join(contentDir, 'campaigns.json');
  if (!fs.existsSync(campFile)) return { htmlFor: () => '' };
  let campaigns;
  try {
    campaigns = JSON.parse(fs.readFileSync(campFile, 'utf8'));
  } catch (err) {
    throw new Error(`campaigns.json を読めません: ${err.message}`);
  }
  const trackingId = campaigns.trackingId ?? '';
  const open = campaigns.enabled === true && isValidTrackingId(trackingId);
  const disclosure = String(campaigns.associateDisclosure || '').trim();
  if (open && !disclosure.includes(AMAZON_DISCLOSURE)) {
    throw new Error('reading-paths を出すには、campaigns.json の associateDisclosure が必要です');
  }
  const bySlug = readReadingPaths(data);
  return {
    htmlFor(slug, campaignActive) {
      if (!open) return '';
      const entry = bySlug.get(slug);
      if (!entry) return '';
      return renderReadingPath(entry, data, { trackingId, disclosure, campaignActive: campaignActive === true });
    },
  };
}

function readReadingPaths(data) {
  if (data == null || typeof data !== 'object') {
    throw new Error('reading-paths.json: オブジェクトである必要があります');
  }
  if (typeof data.heading !== 'string' || !data.heading.trim()) {
    throw new Error('reading-paths.json: heading が空です');
  }
  if (typeof data.note !== 'string' || !data.note.trim()) {
    throw new Error('reading-paths.json: note が空です');
  }
  if (!Array.isArray(data.paths) || !data.paths.length) {
    throw new Error('reading-paths.json: paths は1件以上の配列です');
  }
  const bySlug = new Map();
  data.paths.forEach((entry, i) => {
    const where = `reading-paths.json: paths[${i}]`;
    if (entry == null || typeof entry !== 'object') throw new Error(`${where} がオブジェクトではありません`);
    if (typeof entry.slug !== 'string' || !entry.slug.trim()) throw new Error(`${where} の slug が空です`);
    if (bySlug.has(entry.slug)) throw new Error(`${where} の slug が重複しています → ${entry.slug}`);
    if (!Array.isArray(entry.paragraphs) || !entry.paragraphs.length) {
      throw new Error(`${where} の paragraphs が空です`);
    }
    for (const p of entry.paragraphs) {
      if (typeof p !== 'string' || !p.trim()) throw new Error(`${where} の paragraph が空です`);
      assertReadingProse(p, where);
    }
    if (entry.mentionCampaign !== true && entry.mentionCampaign !== false) {
      throw new Error(`${where} の mentionCampaign は true か false です`);
    }
    if (!Array.isArray(entry.links)) throw new Error(`${where} の links は配列です`);
    const links = entry.links.map((link, j) => {
      const at = `${where} の links[${j}]`;
      if (link == null || typeof link !== 'object') throw new Error(`${at} がオブジェクトではありません`);
      if (typeof link.label !== 'string' || !link.label.trim()) throw new Error(`${at} の label が空です`);
      assertReadingProse(link.label, at);
      amazonUrl(link.url, at);
      return { label: link.label.trim(), url: link.url };
    });
    bySlug.set(entry.slug, {
      slug: entry.slug,
      paragraphs: entry.paragraphs.map((p) => p.trim()),
      mentionCampaign: entry.mentionCampaign,
      links,
    });
  });
  return bySlug;
}

function assertReadingProse(text, where) {
  if (/amazon\.co\.jp|アソシエイトとして|おすすめ|ランキング/.test(text) || /\d+円/.test(text)) {
    throw new Error(
      `${where} にURL・開示文・価格・おすすめは書けません → ${text}` +
        ' / 対処: リンクは url だけに書き、開示と tag はビルドが付ける。特定の本は選ばない',
    );
  }
}

function sentenceBreak(text) {
  return esc(text).replace(/([。！？])(?=\S)/g, '$1<br>');
}

function renderReadingPath(entry, data, { trackingId, disclosure, campaignActive }) {
  const showCampaign = entry.mentionCampaign && campaignActive;
  if (!entry.links.length && !showCampaign) return '';
  const paras = entry.paragraphs
    .map((p) => `<p class="reading__lead">${sentenceBreak(p)}</p>`)
    .join('');
  const campaignLine = showCampaign
    ? `<p class="reading__lead">${sentenceBreak('期間限定の案内を出しているあいだは、直後の枠にもリンクがあります。')}</p>`
    : '';
  const items = entry.links
    .map((link) => {
      const href = withAssociateTag(link.url, trackingId);
      return (
        `<li class="reading__item">` +
        `<a class="reading__link" href="${esc(href)}" target="_blank" rel="sponsored noopener noreferrer">${esc(link.label)}</a>` +
        `</li>`
      );
    })
    .join('');
  const list = items ? `<ul class="reading__list">${items}</ul>` : '';
  const note = items ? `<p class="reading__note">${sentenceBreak(data.note.trim())}</p>` : '';
  // 本の検索リンクに終了日時は無い。data-hide-after を空にすると、閲覧時スクリプトが即消す。
  const disc = items
    ? `<p class="reading__disclosure" data-amazon-disclosure>${esc(disclosure)}</p>`
    : '';
  return (
    `<aside class="reading" aria-label="読み終えたあとの案内">` +
    `<p class="reading__kicker">広告</p>` +
    `<h2 class="reading__title">${esc(data.heading.trim())}</h2>` +
    paras +
    campaignLine +
    list +
    note +
    disc +
    `</aside>`
  );
}

/** 固定ページの <!-- amazon-disclosure --> を、出してよいときだけ開示段落に置き換える。 */
export function applyDisclosureMarker(html, disclosureHtml) {
  return String(html).replace(/<!--\s*amazon-disclosure\s*-->/g, disclosureHtml || '');
}

/**
 * アソシエイト表記と Amazon の URL を原稿へ直書きしない。
 * 出すときはこのモジュールが campaigns.json から組む。フラグを戻したあとも原稿に残り続けないようにする。
 */
export function assertNoRawAmazon(docs, affiliateDisclosure) {
  if (String(affiliateDisclosure || '').includes('Amazonのアソシエイト')) {
    throw new Error(
      'content/site.json の affiliateDisclosure にAmazonアソシエイト表記があります' +
        ' / 対処: 表記は content/campaigns.json の associateDisclosure に置く。有効なときだけビルドがフッターとキャンペーン枠へ出す',
    );
  }
  for (const doc of docs) {
    if (doc.body.includes('Amazonのアソシエイト') || doc.body.includes('amazon.co.jp')) {
      throw new Error(
        `${doc.file}: Amazonのリンクかアソシエイト表記が原稿に直書きされています` +
          ' / 対処: キャンペーンは content/campaigns.json に書き、固定ページの開示位置は <!-- amazon-disclosure --> だけにする',
      );
    }
  }
}
