// content/articles/*.md → dist/<slug>/index.html
// content/pages/*.md    → dist/<slug>/index.html（運営者情報などの固定ページ）
//
// 依存は marked のみ。フレームワークは入れていない。
// 実行: node build.mjs   （出力先 dist/ は .gitignore 済み）

import fs from 'node:fs';
import path from 'node:path';
import { marked } from 'marked';
import { toJstDateString } from './lib/date.mjs';
import { applyDisclosureMarker, assertNoRawAmazon, loadCampaigns, loadReadingPaths } from './lib/campaigns.mjs';

/**
 * **テスト専用の環境変数を、テスト以外では決定論的に落とす。**
 *
 * なぜコメントでは足りないか:
 *   - `KAKEI_DIST` が環境に残っていると、`node build.mjs` は別ディレクトリへ書き、
 *     続く `wrangler deploy` は `assets.directory: ./dist` 固定なので**古い `dist/` を
 *     そのままアップロードする。** ビルドもデプロイも成功し、誰も気づかない
 *     （`dist/` は .gitignore 済みなので、ローカルには常に前回の生成物が残っている）
 *   - `KAKEI_TODAY` が残っていれば期限切れガードが黙り、
 *     `KAKEI_CONTENT` が残っていれば fixture がデプロイされる
 *
 * テストからは `KAKEI_TEST=1` を併せて渡す（test/guards.test.mjs の runBuild）。
 */
const TEST_MODE = process.env.KAKEI_TEST === '1';
for (const k of ['KAKEI_TODAY', 'KAKEI_CONTENT', 'KAKEI_DIST', 'KAKEI_NOW']) {
  if (process.env[k] && !TEST_MODE) {
    throw new Error(
      `${k} が設定されています。これはテスト専用の上書きで、ビルド・デプロイでは使えません` +
        '（テストからは KAKEI_TEST=1 を併せて渡す）',
    );
  }
}

/**
 * `YYYY-MM-DD` の書式で、かつ**実在する日付**かを判定する。
 *
 * 桁数だけを見ると `2026-13-40` が通り、`Date.parse` が NaN になって
 * 経過日数の警告（warnIfStale）が黙って死ぬ。
 */
function isRealDate(s) {
  const v = String(s ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

if (process.env.KAKEI_TODAY && !isRealDate(process.env.KAKEI_TODAY)) {
  throw new Error(`KAKEI_TODAY は実在する日付を YYYY-MM-DD で指定します → ${process.env.KAKEI_TODAY}`);
}
if (process.env.KAKEI_NOW && !Number.isFinite(Date.parse(process.env.KAKEI_NOW))) {
  throw new Error(`KAKEI_NOW は ISO 8601 の日時で指定します → ${process.env.KAKEI_NOW}`);
}

const ROOT = import.meta.dirname;
// テストから content と出力先を差し替えられるようにする（KAKEI_TEST=1 が要る。上のガードを参照）。
const CONTENT = process.env.KAKEI_CONTENT ? path.resolve(process.env.KAKEI_CONTENT) : path.join(ROOT, 'content');
const DIST = process.env.KAKEI_DIST ? path.resolve(process.env.KAKEI_DIST) : path.join(ROOT, 'dist');

const site = JSON.parse(fs.readFileSync(path.join(CONTENT, 'site.json'), 'utf8'));

// 広告リンクの台帳。ASPが発行したURLだけをここに置く（本文には直書きさせない）。
const links = JSON.parse(fs.readFileSync(path.join(CONTENT, 'links.json'), 'utf8'));
const baseTpl = fs.readFileSync(path.join(ROOT, 'templates/base.html'), 'utf8');

const ORIGIN = site.origin.replace(/\/$/, '');
const catName = (slug) => site.categories.find((c) => c.slug === slug)?.name;

// ビルド日。テストから KAKEI_TODAY で固定できる（KAKEI_TEST=1 が要る。上のガードを参照）。
const BUILD_DATE = process.env.KAKEI_TODAY || toJstDateString(Date.now());
const CHECKED_WARN_DAYS = 180;

// ---------------------------------------------------------------- utilities

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 最小限の front matter パーサ。`key: value` の1行ペアだけを見る。 */
function parseFrontMatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) throw new Error('front matter がありません');
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const i = line.indexOf(':');
    if (i < 0) throw new Error(`front matter の書式が不正: ${line}`);
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: raw.slice(m[0].length) };
}

const render = (tpl, vars) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in vars ? vars[k] : ''));

/**
 * キャンペーンの「今」。テストだけ KAKEI_NOW（ISO 8601）で固定できる。
 * 未指定なら実行時刻。終了判定は campaigns.json の +09:00 を絶対時刻に直して比べる。
 */
function campaignNowMs() {
  if (!process.env.KAKEI_NOW) return Date.now();
  return Date.parse(process.env.KAKEI_NOW);
}

const campaignProgram = loadCampaigns(CONTENT, campaignNowMs());
const readingPaths = loadReadingPaths(CONTENT);

/**
 * フッターの開示文言。affiliateEnabled=false のうちは、もしも側の文は出さない。
 * リンクが1本も無いのに収入を得ているとは書かない。
 *
 * Amazon の定型開示はここには置かない。campaigns.json が有効で、期限内の
 * キャンペーンが1件以上あるときだけ campaignProgram.disclosureHtml を足す。
 *
 * ⚠️ ここが止めるのは**出力側だけ**。原稿に同じことを書いたら素通りするので、
 * 原稿側は assertNoPrematureDisclosure と assertNoRawAmazon が見ている。
 */
const disclosureHtml =
  (site.affiliateEnabled ? `<p class="disclosure">${esc(site.affiliateDisclosure)}</p>` : '') +
  campaignProgram.disclosureHtml;

/**
 * 広告であることの表示（ステマ規制）。**広告リンクを含むページに必ず付ける。**
 * affiliateEnabled=false のあいだは、リンクが無いことをそのまま書く。
 * 期間限定キャンペーンだけが出るページは、pending 文だと「リンクは無い」と嘘になるので実表記にする。
 *
 * 付け忘れは assertAdDisclosure が出力HTMLを見て落とす。
 */
const prNoticeReal = `<p class="pr-notice">${esc(site.prLabel)}</p>`;
const prNoticePending =
  '<p class="pr-notice pr-notice--pending">現在このページに広告リンクはありません（ASPと提携する前の状態です）。</p>';
const prNoticeHtml = site.affiliateEnabled ? prNoticeReal : prNoticePending;

/**
 * Cloudflare Web Analytics のビーコン。ここで測るのは訪問の数だけ。
 * site.json の webAnalyticsToken が空のうちは出力しない（＝計測しない）。
 * トークンはHTMLに出る公開値で、秘密情報ではない。
 */
const analyticsHtml = site.webAnalyticsToken
  ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${site.webAnalyticsToken}"}'></script>`
  : '';

/**
 * 本文中の [[AF:キー]] を、content/links.json に登録した広告リンクに変換する。
 *
 * なぜ URL を記事本文に直書きさせないのか:
 *   - ASP が発行するリンクの URL は、こちらで組み立てられない。**発行されたものを貼るしかない。**
 *     本文に直書きすると、推測で作った URL が混ざっても誰も気づけない
 *   - 台帳に集約すれば、プログラム終了・URL変更のときに1か所直せば全記事が直る
 *   - **未登録のキーはビルドを落とす。**「リンクのつもりが素のテキストだった」は起きない
 *
 * 書き方:
 *   [[AF:example]]                … バナー付きなら H2 間自動挿入のプールに入る（本文末のマーカーは剥がす）
 *   [[AF:example::無料で申し込む]] … 表示文言だけ差し替える（固定ページ等・resolveLinks 経路）
 *   [[AFSide:example]]            … 右サイドバーへ出す（本文には出さない・連続掲載を避ける）
 *   [[AFLeft:example]]            … 左レールへ出す（本文には出さない・右と別キー）
 *   [[AFHere:example]]            … 段落単独で書いた位置に本文バナーを1枚（直後のH2間自動挿入は飛ばす）
 *
 * 記事本文では、[[AF:]] / [[AFSide:]] / [[AFLeft:]] のバナー付きキーを出現順プールにし、
 * consecutive な content H2 のあいだにバナーカード（バッジ「広告」＋バナーのみ）を1本ずつ挟む。
 * 本文の [[AF:]] マーカー自体はビルド時に剥がし、末尾固まりの二重掲載を避ける。
 *
 * ⚠️ 区切りは `|` ではなく `::`。resolveLinks は Markdown → HTML の**後**に走るので、
 * 表の行に `|` を書くとセルの区切りとして先に解釈され、表が壊れる。
 *
 * affiliateEnabled が false の間、および url が空のキーは、リンクにせずプレースホルダを出す。
 * **存在しないリンクを出さないための安全弁**で、これがあるので提携前の案件も先に書いておける。
 */

/**
 * 本文の [[AFSide:キー]] を抜き出し、右サイドバー用のカードHTMLにする。
 * 本文に広告を2連で積むとくどいので、対になる案件はサイドへ散らす。
 * 抜き出したマーカーは本文から削除する（空のリスト項目も掃除）。
 */
function extractSideAds(md) {
  const sides = [];
  let body = md.replace(/\[\[AFSide:([^\]]+)\]\]/g, (_, raw) => {
    const [key, label] = raw.split('::').map((x) => x.trim());
    if (!key) throw new Error(`[[AFSide:...]] のキーが空です: ${raw}`);
    sides.push({ key, label });
    return '';
  });
  // マーカーだけだったリスト行・余分な空行を軽く整える
  body = body.replace(/^[ \t]*-[ \t]*\n/gm, '');
  body = body.replace(/\n{3,}/g, '\n\n');
  return { body, sides };
}

/** links.json の1件を公式バナーカードにする（本文・サイド共用）。
 * サイド／左レール（side=true）: bannerHtmlSide（160x600 縦長）があればそれ、無ければ bannerHtml。
 * 本文（side=false）: bannerHtml のみ（横長バナー優先。skyscraper=bannerHtmlSide は本文に出さない）。
 * バナーありのとき下のテキストCTAは出さない（サイドは枠・バッジもなし。本文はバッジ＋枠のみ。開示はバッジと冒頭PR）。
 */
/** バナーHTMLから width/height を読む（計測1x1は無視したいので最初の img を対象）。 */
function bannerGeometry(html) {
  const m = String(html).match(/<img\b[^>]*>/i);
  if (!m) return null;
  const tag = m[0];
  const w = Number((tag.match(/\bwidth=["']?(\d+)/i) || [])[1] || 0);
  const h = Number((tag.match(/\bheight=["']?(\d+)/i) || [])[1] || 0);
  if (!w || !h) return null;
  return { w, h };
}

/** 広告の img をすべて遅延読み込みにする（ASP発行HTMLの属性追加のみ。URL・サイズは変えない）。 */
function lazyAdImgs(html) {
  return String(html).replace(/<img\b(?![^>]*\bloading=)/gi, '<img loading="lazy"');
}

/** 1記事あたりの広告画像の上限（本文＋左右レール）。レール2枚＋本文3枚＝5。 */
const AF_MAX_BODY_ADS = 3;

/** レール可の縦長（160x600 / 120x600 / 300x600）か。 */
const RAIL_SIZES = new Set(['160x600', '120x600', '300x600']);
function isVerticalBanner(html) {
  const g = bannerGeometry(html);
  return Boolean(g && RAIL_SIZES.has(`${g.w}x${g.h}`));
}

function renderAfCard(entry, label, { side = false, eager = false } = {}) {
  const text = label || entry.label;
  if (!text) throw new Error('AF card: label がありません');
  if (!site.affiliateEnabled || !entry.url) {
    return `<span class="link-todo" title="広告リンク未設定">${esc(text)}</span>`;
  }
  const cta = `<a class="buy" href="${esc(entry.url)}" rel="nofollow sponsored noopener" target="_blank">${esc(text)}</a>`;
  // 本文: bannerHtml のみ。左右レール: bannerHtmlSide（160x600）のみ。横長のフォールバック禁止。
  if (side) {
    const banner = entry.bannerHtmlSide;
    if (!banner) return ''; // 縦長が無い案件はレールに出さない（呼び出し側で代替キーへ）
    if (!isVerticalBanner(banner)) return ''; // 正方形・横長はレールに出さない（160x600/120x600/300x600のみ）
    return `<div class="af-banner-only">${lazyAdImgs(banner)}</div>`;
  }
  let banner = entry.bannerHtml;
  if (banner) {
    // ファーストビュー用だけ lazy を外す。計測1x1が遅延のままだと、見えているのにimpに乗らない。
    if (eager) banner = banner.replace(/\sloading=(["'])lazy\1/gi, '');
    else banner = lazyAdImgs(banner);
    const geom = bannerGeometry(banner);
    const landscape = geom && geom.w > geom.h * 1.15;
    const largeLandscape = landscape && geom.w >= 700; // 728x90 等。小さい横長は引き伸ばさない
    // （side 分岐は上で return 済み）
    // 本文: 728系だけカラム内で最大表示。468系は実寸中央。300x250等は box。
    let cardCls = 'af-card af-card--box';
    if (largeLandscape) cardCls = 'af-card af-card--wide';
    else if (landscape) cardCls = 'af-card af-card--wide-sm';
    return (
      `<aside class="${cardCls}">` +
        `<p class="af-card__badge">広告</p>` +
        `<div class="af-card__banner">${banner}</div>` +
      `</aside>`
    );
  }
  return cta;
}

function sideAdsWidget(sides) {
  if (!sides.length) return '';
  const cards = sides.map(({ key, label }) => {
    const entry = links[key];
    if (!entry) {
      throw new Error(
        `[[AFSide:${key}]] が content/links.json にありません` +
          ' / 対処: content/links.json にキーを足す',
      );
    }
    return renderAfCard(entry, label, { side: true });
  });
  // 可視の「広告」文字は出さない（aria-label のみ）。開示は記事冒頭PR表記。
  return `<div class="af-rail" aria-label="広告">${cards.join('\n')}</div>`;
}

/**
 * 本文の [[AFLeft:キー]] を抜き出し、左レール用のカードHTMLにする。
 * 右サイド（AFSide）と対になる別案件を左に置き、本文の連続掲載を避ける。
 * 抜き出したマーカーは本文から削除する。
 */
function extractLeftAds(md) {
  const lefts = [];
  let body = md.replace(/\[\[AFLeft:([^\]]+)\]\]/g, (_, raw) => {
    const [key, label] = raw.split('::').map((x) => x.trim());
    if (!key) throw new Error(`[[AFLeft:...]] のキーが空です: ${raw}`);
    lefts.push({ key, label });
    return '';
  });
  body = body.replace(/^[ \t]*-[ \t]*\n/gm, '');
  body = body.replace(/\n{3,}/g, '\n\n');
  return { body, lefts };
}

function leftAdsWidget(lefts) {
  if (!lefts.length) return '';
  const cards = lefts.map(({ key, label }) => {
    const entry = links[key];
    if (!entry) {
      throw new Error(
        `[[AFLeft:${key}]] が content/links.json にありません` +
          ' / 対処: content/links.json にキーを足す',
      );
    }
    return renderAfCard(entry, label, { side: true });
  });
  // 可視の「広告」文字は出さない（aria-label のみ）。開示は記事冒頭PR表記。
  return `<div class="af-rail" aria-label="広告">${cards.join('\n')}</div>`;
}


/**
 * 本文の読みやすさ用に、句点のあとを改行する。
 * 「行の途中から次の文が始まる」のを避け、文の切れ目で視線が戻るようにする。
 * リンクや強調を含む段落でも、テキスト中の 。！？ の直後だけを対象にする。
 */
/**
 * 日本語本文の改行ルール（2026-09-17 決定）:
 *   - 句点（。！？）のあとは必ず改行する
 *   - 読点（、）では改行しない（一行に収まる文を途中で割らない）
 *   - ブラウザ幅で自然に折り返す分は、こちらで <br> を入れない
 */
function breakJapaneseSentences(html) {
  const breakInner = (inner) => {
    // ブロック要素を内包する場合は触らない
    if (/<(?:div|aside|ul|ol|table|pre|blockquote)\b/i.test(inner)) return null;
    let out = inner;
    // 原稿で句点のあと改行して書いた文（1文1行）も <br> にする。
    // marked（breaks: false）はソースの改行を空白として扱うため、これが無いと画面上は1行につながっていた。
    out = out.replace(/([。！？][」』）]?)[ \t]*\n(?=\S)/g, '$1<br>\n');
    // 句点のあとで必ず改行（次の文が行の途中から始まらないように）
    out = out.replace(/([。！？])(?!(?:<\/|$|<br\s*\/?>))(?=\S)/g, '$1<br>');
    out = out.replace(/([。！？][」』）])(?!(?:<\/|$|<br\s*\/?>))(?=\S)/g, '$1<br>');
    return out;
  };
  return html
    .replace(/<p>([\s\S]*?)<\/p>/g, (full, inner) => {
      const out = breakInner(inner);
      return out == null ? full : `<p>${out}</p>`;
    })
    .replace(/<li>([\s\S]*?)<\/li>/g, (full, inner) => {
      // ネストしたリストやブロックは触らない
      if (/<(?:ul|ol|div|aside|p)\b/i.test(inner)) return full;
      const out = breakInner(inner);
      return out == null ? full : `<li>${out}</li>`;
    });
}

function resolveLinks(html) {
  let out = html.replace(/\[\[AF:([^\]]+)\]\]/g, (_, raw) => {
    const [key, label] = raw.split('::').map((x) => x.trim());
    if (!key) throw new Error(`[[AF:...]] のキーが空です: ${raw}`);
    const entry = links[key];
    if (!entry) {
      throw new Error(
        `[[AF:${key}]] が content/links.json にありません` +
          ' / 対処: content/links.json にキーを足す（url はまだ空でよい）',
      );
    }
    return renderAfCard(entry, label, { side: false });
  });
  // marked がインライン扱いした [[AF:]] を <p> が包むので、ブロックの aside を外に出す
  out = out.replace(/<p>\s*(<aside class="af-card[\s\S]*?<\/aside>)\s*<\/p>/g, '$1');
  return out;
}

/**
 * 記事の [[AF:]] / [[AFSide:]] / [[AFLeft:]] から、本文用バナー付きキーの出現順ユニークなプールを作る。
 * H2 セクション間への自動挿入に使う。bannerHtml があるキーのみ（side-only / bannerHtmlSide のみは除外）。
 * 本文バナーは横長（landscape）優先。URL は links.json にあるものだけ（ここで組み立てない）。
 */
function collectAfBannerPool(md) {
  const seen = new Set();
  const pool = [];
  const re = /\[\[(?:AF|AFSide|AFLeft):([^\]]+)\]\]/g;
  let m;
  while ((m = re.exec(md)) !== null) {
    const key = m[1].split('::')[0].trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const entry = links[key];
    if (!entry) continue; // 未登録は extract / strip 側で落とす
    if (entry.bannerHtml) pool.push(key);
  }
  return pool;
}


/**
 * マーカー無し記事向けの本文バナープール（links.json に bannerHtml があるキーのみ）。
 * カテゴリ／スラッグでテーマに合うキーだけを返す（全カタログは後付けしない）。
 * URL は組み立てない。bannerHtmlSide のみのキーは本文に入れない。
 */
function defaultAfBodyPool(article) {
  const hay = `${article.category || ''} ${article.slug || ''}`;
  let keys = [];
  if (/furusato/.test(hay)) {
    // ニッポンは469x60しか無い。同じふるさとで面積の大きいポケマル（592x203・実寸）を上部の1枚にする。
    keys = ['pokemaru-furusato', 'furusato-nippon', 'rakuten-ichiba'];
  } else if (/sozoku|shoukibo|seimeihoken/.test(hay)) {
    keys = ['zeirishi-dotcom', 'zeirishi-agent'];
  } else if (/izoku/.test(hay)) {
    // FP相談（fp-madoguchi / hoken-total-pro）は遺族年金と退職所得の2記事だけ（2026-10-06 方針）。
    keys = ['fp-madoguchi', 'hoken-total-pro'];
  } else if (/kafu/.test(hay)) {
    // 寡婦年金・死亡一時金: FP相談は出さない。テーマの合う既存案件が無いので本文バナーは空。
    keys = [];
  } else if (/kyoikuhi/.test(hay)) {
    // 教育費: 学資金相談だけ。FP相談は出さない。
    keys = ['garden-gakushi'];
  } else if (/ideco/.test(hay)) {
    // iDeCo: 資産形成スクールと、掛金控除の確定申告（MF）。FP相談は出さない。
    keys = ['financial-academy', 'mf-kakuteishinkoku'];
  } else if (/gakusei|kuriage|kurisage/.test(hay)) {
    // 学生納付特例・繰上げ繰下げ: 学資・FP相談はテーマ外。合う既存案件が無いので本文バナーは空。
    keys = [];
  } else if (/taishoku/.test(hay)) {
    keys = ['financial-academy', 'yayoi-kakuteishinkoku', 'mf-kakuteishinkoku', 'fp-madoguchi', 'hoken-total-pro'];
  } else if (/zeikin|fuyou|iryou|jutaku|kougaku/.test(hay)) {
    keys = ['yayoi-kakuteishinkoku', 'mf-kakuteishinkoku'];
  } else {
    // テーマ未判定時の短いフォールバック（確定申告ソフトのみ）
    keys = ['yayoi-kakuteishinkoku', 'mf-kakuteishinkoku'];
  }
  const seen = new Set();
  const ordered = [];
  for (const key of keys) {
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = links[key];
    if (entry && entry.bannerHtml) ordered.push(key);
  }
  return ordered;
}

/**
 * 右サイド用デフォルト（bannerHtmlSide 必須）。記事テーマで優先キーを寄せる。
 * 縦長クリエイティブがあるのは yayoi / mf / zeirishi-dotcom のみ。
 */
function defaultSideAds(article) {
  const hay = `${article?.category || ''} ${article?.slug || ''}`;
  let prefer;
  if (/sozoku|shoukibo|seimeihoken/.test(hay)) {
    prefer = ['zeirishi-dotcom', 'mf-kakuteishinkoku', 'yayoi-kakuteishinkoku'];
  } else {
    // 税・退職・iDeCo・その他（ふるさと／教育費／遺族年金含む）: 右は MF
    prefer = ['mf-kakuteishinkoku', 'yayoi-kakuteishinkoku', 'zeirishi-dotcom'];
  }
  for (const key of prefer) {
    const entry = links[key];
    if (entry && entry.url && entry.bannerHtmlSide && isVerticalBanner(entry.bannerHtmlSide)) return [{ key }];
  }
  return [];
}

/**
 * 左レール用デフォルト（bannerHtmlSide 必須）。記事テーマで優先キーを寄せる。
 */
function defaultLeftAds(article) {
  const hay = `${article?.category || ''} ${article?.slug || ''}`;
  let prefer;
  if (/sozoku|shoukibo|seimeihoken/.test(hay)) {
    prefer = ['zeirishi-dotcom', 'yayoi-kakuteishinkoku', 'mf-kakuteishinkoku'];
  } else {
    // 左は弥生（右 MF と対になる）。縦長が無いテーマも最終手段で yayoi/mf。
    prefer = ['yayoi-kakuteishinkoku', 'mf-kakuteishinkoku', 'zeirishi-dotcom'];
  }
  for (const key of prefer) {
    const entry = links[key];
    if (entry && entry.url && entry.bannerHtmlSide && isVerticalBanner(entry.bannerHtmlSide)) return [{ key }];
  }
  return [];
}

/**
 * 左右レール用キーを縦長バナー必須で解決する。
 * AFLeft/AFSide に横長しか無いキー（ふるさと・楽天など）が来たら、テーマ既定の縦長へ差し替える。
 */
function resolveRailAds(items, article, which) {
  const fallbacks = which === 'left' ? defaultLeftAds(article) : defaultSideAds(article);
  const out = [];
  const seen = new Set();
  for (const item of items || []) {
    const key = item.key;
    const entry = links[key];
    if (entry && entry.bannerHtmlSide && isVerticalBanner(entry.bannerHtmlSide) && entry.url) {
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
      continue;
    }
    for (const fb of fallbacks) {
      if (!seen.has(fb.key)) {
        seen.add(fb.key);
        out.push(fb);
        break;
      }
    }
  }
  if (!out.length) {
    for (const fb of fallbacks) {
      if (!seen.has(fb.key)) {
        seen.add(fb.key);
        out.push(fb);
      }
    }
  }
  return out;
}


/**
 * 本文カード用の [[AF:...]] を Markdown から外す（H2 間自動挿入に任せるため）。
 * AFSide / AFLeft は extract 済み前提。キー未登録は従来どおりビルドを落とす。
 */
function stripBodyAfMarkers(md) {
  let body = md.replace(/\[\[AF:([^\]]+)\]\]/g, (_, raw) => {
    const [key] = raw.split('::').map((x) => x.trim());
    if (!key) throw new Error(`[[AF:...]] のキーが空です: ${raw}`);
    if (!links[key]) {
      throw new Error(
        `[[AF:${key}]] が content/links.json にありません` +
          ' / 対処: content/links.json にキーを足す（url はまだ空でよい）',
      );
    }
    return '';
  });
  body = body.replace(/^[ \t]*-[ \t]*\n/gm, '');
  body = body.replace(/\n{3,}/g, '\n\n');
  return body;
}

/**
 * 本文の決まった位置に1枚だけバナーを置く: 段落単独の [[AFHere:キー]]。
 * 末尾固まりの [[AF:]] と違い剥がさず、その場で bannerHtml のカードにする（H2間プールには入らない）。
 * 直後の H2 間には自動挿入しない（insertAdsBetweenH2s が AF_INLINE_MARK を見て飛ばす）ので、広告が連続しない。
 * 未登録・bannerHtml の無いキーはビルドを落とす（URL は links.json の発行分だけ）。
 */
const AF_INLINE_MARK = '<!--af-inline:';
function renderInlineAds(html) {
  return html.replace(/<p>\s*\[\[AFHere:([^\]]+)\]\]\s*<\/p>/g, (_, raw) => {
    const key = raw.trim();
    const entry = links[key];
    if (!entry) {
      throw new Error(`[[AFHere:${key}]] が content/links.json にありません / 対処: content/links.json にキーを足す`);
    }
    if (!entry.bannerHtml) {
      throw new Error(`[[AFHere:${key}]] に本文用 bannerHtml がありません / 対処: 横長バナーのあるキーを使う`);
    }
    return `${AF_INLINE_MARK}${key}-->` + renderAfCard(entry, entry.label, { side: false });
  });
}

/** 段落単独でない [[AFHere:]]（文中に書いた等）が素のテキストで残っていたらビルドを落とす。 */
function assertNoRawInlineAd(html, file) {
  const m = html.match(/\[\[AFHere:[^\]]*\]\]/);
  if (m) throw new Error(`${file}: ${m[0]} は段落単独の行に書いてください（前後を空行にする）`);
}

/** 直後の H2 が見出しスキップ対象なら、その直前には広告を挟まない。 */
const AF_H2_SKIP_RE = /出典|確認できなかった|未確認|広告を含みます|選択肢（広告|相談窓口の例/;

/**
 * consecutive な content H2 のあいだに、プールのバナー広告を1本ずつ挟む（回転）。
 * 記事上部の1枚は呼び出し側で先に出す。startIndex はその次のキーから回し、直上と同じバナーが続かないようにする。
 * プールが空なら何もしない。
 */
function insertAdsBetweenH2s(html, pool, startIndex = 0, leadKey = '', maxAds = AF_MAX_BODY_ADS) {
  if (!pool.length) return html;
  // [[AFHere:]] で置いた本文広告も上限に数える
  let placed = (html.match(/<!--af-inline:/g) || []).length;
  const parts = html.split(/(?=<h2\b)/i);
  if (parts.length < 2) return html;
  let rotate = startIndex;
  // 直前に出した広告のキー（上部の1枚・[[AFHere:]] を含む）。同じバナーを2回続けて出さない。
  // プールが1キーだけの記事で、同じバナーが全H2間に並ぶのを防ぐ（2キー以上の回転では起きない）。
  let lastKey = leadKey;
  const out = [parts[0]];
  for (let i = 1; i < parts.length; i++) {
    const prev = parts[i - 1];
    const next = parts[i];
    const prevIsContent = /^<h2\b/i.test(prev);
    const nextIsContent = /^<h2\b/i.test(next);
    const inline = prev.match(/<!--af-inline:([^>]*?)-->/g);
    if (inline) lastKey = inline[inline.length - 1].slice(AF_INLINE_MARK.length, -3);
    if (prevIsContent && nextIsContent && !inline) {
      const hm = next.match(/^<h2[^>]*>([\s\S]*?)<\/h2>/i);
      const h2text = hm ? hm[1].replace(/<[^>]+>/g, '') : '';
      if (!AF_H2_SKIP_RE.test(h2text) && placed < maxAds) {
        const key = pool[rotate % pool.length];
        rotate += 1;
        if (key === lastKey) {
          out.push(next);
          continue;
        }
        lastKey = key;
        const entry = links[key];
        if (!entry) {
          throw new Error(
            `H2間広告のキー ${key} が content/links.json にありません` +
              ' / 対処: content/links.json にキーを足す',
          );
        }
        placed += 1;
        out.push(renderAfCard(entry, entry.label, { side: false }));
      }
    }
    out.push(next);
  }
  return out.join('');
}

/**
 * 強調記法が解釈されずに残っていないか検査する。
 * CommonMark の flanking ルールは約物（「」。、）を punctuation として扱うため、
 * 「**〜「深さ」**です」のように閉じ側が約物の直後にあると太字にならず ** が本文に出る。
 * 日本語では踏みやすいので、黙って公開されないようビルドを落とす。
 */
function assertNoRawEmphasis(html, file) {
  const m = html.match(/.{0,40}\*\*.{0,40}/);
  if (m) {
    throw new Error(
      `${file}: 太字記法が解釈されずに残っています（CommonMark の flanking ルール）。` +
        ` 該当箇所: ${m[0]}` +
        ' / 対処: 閉じの ** が約物（」。、）の直後に来ないよう、「です。」等を強調の内側に入れる',
    );
  }
}

/**
 * ```seido フェンスを制度カードに変換する。
 *
 * 制度 / 根拠 / 確認日 は必須。それ以外の行は数字の spec として扱い、
 * assertCardNumbers で同じ記事の表と突き合わせる。
 */
function renderSeidoCards(body, file) {
  return body.replace(/^```seido\r?\n([\s\S]*?)^```[ \t]*$/gm, (_, block) => {
    const spec = [];
    let name = '';
    let source = '';
    let checked = '';
    let lead = '';
    for (const line of block.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const i = line.indexOf(':');
      if (i < 0) throw new Error(`${file}: seido の行に : がありません → ${line}`);
      const k = line.slice(0, i).trim();
      const v = line.slice(i + 1).trim();
      if (k === '制度') name = v;
      else if (k === '根拠') source = v;
      else if (k === '確認日') checked = v;
      else if (k === 'lead') lead = v;
      else spec.push([k, v]);
    }
    if (!name) throw new Error(`${file}: seido に 制度 がありません`);
    if (!source.startsWith('https://')) {
      throw new Error(`${file}: seido の 根拠 は https:// で始まる公式ページのURLにします → ${source}`);
    }
    if (!isRealDate(checked)) {
      throw new Error(`${file}: seido の 確認日 は実在する日付を YYYY-MM-DD で書きます → ${checked}`);
    }
    if (!spec.length) throw new Error(`${file}: seido に数字が1つもありません（${name}）`);
    assertCardNumbers(name, spec, body, file);
    const dl = spec.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    return (
      `<aside class="pcard">` +
      (lead ? `<p class="pcard__lead">${esc(lead)}</p>` : '') +
      `<p class="pcard__name">${esc(name)}</p>` +
      `<dl class="pcard__spec">${dl}</dl>` +
      `<p class="pcard__note">出典: <a href="${esc(source)}" rel="nofollow noopener">${esc(source)}</a>` +
      `（${esc(checked)} 確認）。制度は改定されます。手続きの前に必ず出典ページで確認してください。</p>` +
      `</aside>\n`
    );
  });
}

/**
 * **カードの数字が、その記事の表と食い違っていないかを検査する。**
 *
 * 制度の金額・要件・上限は改定される。表だけ直してカードに古い数字が残る事故は、
 * 目視では見つからない。転記ミスはビルドで落とす。
 * 判定は「カードの数字（数値トークン）が、その制度名を含む表の行にすべて現れるか」。
 *
 * ⚠️ **突き合わせは数値トークンの集合で行う。文字列の部分一致にしてはいけない。**
 * 連結した文字列に `includes` をかけると、表が `123万円` のときカードの `12万円` も
 * `1万円` も `23万円` も通ってしまう。**桁落ち・桁増し（103万 → 1030万、150万 → 15万）は
 * 制度記事でいちばん起きやすい転記ミス**で、それがこのガードの主戦場である。
 */
function assertCardNumbers(seidoName, spec, body, file) {
  const rows = body
    .split(/\r?\n/)
    .filter((l) => l.trimStart().startsWith('|') && l.includes(seidoName));
  if (!rows.length) {
    throw new Error(`${file}: カードの制度「${seidoName}」が、この記事のどの表にもありません`);
  }
  // カンマ区切り（1,230）を落としてから数値トークンだけを取り出し、集合で比較する。
  const hayNums = new Set(rows.join(' ').replace(/,/g, '').match(/\d+(?:\.\d+)?/g) || []);
  for (const [k, v] of spec) {
    for (const num of v.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) || []) {
      if (!hayNums.has(num)) {
        throw new Error(
          `${file}: カードの数字が表にありません → ${seidoName} の「${k}: ${v}」の ${num}` +
            ' / 対処: 表の値と合わせるか、表のほうを直す',
        );
      }
    }
  }
}

/**
 * **広告リンクが出ているページに、PR表記が無い状態を落とす。**
 *
 * ステマ規制（景品表示法・2023-10-01 施行）で要るのは「広告であることの表示」で、
 * これが無い広告ページを1枚でも出したら、その時点で違反になる。
 * PR表記を出すかどうかを人の記憶に任せない。**出力されたHTMLを見て機械が判定する。**
 *
 * 判定は「実リンク（class="buy"）があるのに pr-notice が無いか」。
 * affiliateEnabled=false のあいだ [[AF:]] はプレースホルダ（link-todo）になるので、そこでは発火しない。
 * 発火するのは、原稿に生HTMLで `<a class="buy">` を直書きした場合（＝links.json の台帳を迂回した場合）。
 *
 * ⚠️ affi サイトでは、運営者情報に広告リンクを1本置くだけで無表示の広告ページができていた。
 */
function assertAdDisclosure(html, file) {
  if (html.includes('class="buy"') && !html.includes('class="pr-notice')) {
    throw new Error(
      `${file}: 広告リンクがあるのにPR表記がありません（ステマ規制）` +
        ' / 対処: このページにも prNoticeHtml を出力する',
    );
  }
}

/**
 * **リンクが1本も無いのに「広告に参加している／収入を得ている」と本文に書くのを落とす。**
 *
 * affiliateEnabled のフラグが止めていたのは「リンクを出すか」だけで、
 * **本文に書いた文章は素通りしていた**（2026-09-01 のレビューで、affi の固定ページ2枚が実際にそうなっていた）。
 * 開示の文言は原稿側にも書けてしまうので、原稿の段階で照合する。
 *
 * 対象の言い回しは content/site.json の disclosureOnlyPhrases に置く。
 * わざと素朴な部分一致にしてある。**誤検知したら、その文を書き直すほうが正しい。**
 */
function assertNoPrematureDisclosure(docs) {
  if (site.affiliateEnabled) return;
  const phrases = [...(site.disclosureOnlyPhrases || []), site.affiliateDisclosure].filter(Boolean);
  for (const doc of docs) {
    for (const phrase of phrases) {
      if (doc.body.includes(phrase)) {
        throw new Error(
          `${doc.file}: affiliateEnabled=false（広告リンク0本）なのに「${phrase}」と書かれています` +
            ' / 対処: 事実に合わせて本文を書き直す。リンクを出したくなったなら links.json に発行済みURLを入れてから affiliateEnabled を true にする',
        );
      }
    }
  }
}

/**
 * **計測の有無と、原稿に書いてある説明が食い違っていないかを検査する。**
 *
 * 2026-09-01 のレビューで、プライバシーポリシーが「アクセス解析は導入していません」と
 * 書いたまま、そのページ自身が Cloudflare Web Analytics のビーコンを読み込んでいた。
 * **同じ誤りが affi サイトでも起きている。**フラグと原稿がずれても誰も気づかないので機械で止める。
 *
 * 言い回しは content/site.json の analyticsPhrases に置く。
 * disclosureOnlyPhrases と同じく、わざと素朴な部分一致にしてある。
 */
function assertAnalyticsClaims(docs) {
  const phrases = site.analyticsPhrases || {};
  const measuring = Boolean(site.webAnalyticsToken);
  const wrong = measuring ? phrases.absent || [] : phrases.present || [];
  const state = measuring
    ? 'webAnalyticsToken が入っている（＝全ページでビーコンを読み込んでいる）'
    : 'webAnalyticsToken が空（＝計測していない）';
  for (const doc of docs) {
    for (const phrase of wrong) {
      if (doc.body.includes(phrase)) {
        throw new Error(
          `${doc.file}: ${state}のに「${phrase}」と書かれています` +
            ' / 対処: 事実に合わせて本文を書き直す。計測をやめたいなら site.json の webAnalyticsToken を空にする',
        );
      }
    }
  }
}

/**
 * **記事が1本も無いカテゴリが site.json に残っていないかを検査する。**
 *
 * 空のカテゴリページが sitemap に載り、Google に薄いページとして拾われる。
 * 2026-08-31 に affi サイトで実際に起きた（記事0本の asp カテゴリが sitemap に載っていた）。
 * 目視では気づけないのでビルドで落とす。
 */
function assertNoEmptyCategories(articles) {
  const used = new Set(articles.map((a) => a.category));
  const empty = site.categories.filter((c) => !used.has(c.slug));
  if (empty.length) {
    throw new Error(
      `content/site.json に記事が0本のカテゴリがあります → ${empty.map((c) => c.slug).join(', ')}` +
        ' / 対処: 1本目が書けるまで site.json の categories から外す',
    );
  }
}

/**
 * **記事の数字に、出典URLと確認日が付いているかを検査する。**
 *
 * 制度の金額・要件は改定される。出典が書かれていない数字は、あとから
 * 「どこで確かめたのか」が復元できず、古いのか正しいのかを判定できなくなる。
 */
function assertSources(meta, file) {
  const urls = meta.sources.split('|').map((s) => s.trim()).filter(Boolean);
  if (!urls.length) {
    throw new Error(`${file}: sources が空です / 対処: 出典URLを | 区切りで並べる`);
  }
  for (const u of urls) {
    if (!u.startsWith('https://')) {
      throw new Error(
        `${file}: sources は https:// で始まるURLだけを | で区切って並べます → ${u}` +
          ' / 対処: 公的機関の公式ページのURLを入れる（まとめ記事は根拠にしない）',
      );
    }
  }
  // 桁数だけを見ると 2026-13-40 が通り、Date.parse が NaN になって warnIfStale が黙る。
  if (!isRealDate(meta.checkedAt)) {
    throw new Error(`${file}: checkedAt は実在する日付を YYYY-MM-DD で書きます → ${meta.checkedAt}`);
  }
  // **未来日はもっと重い。** checkedAt: 2099-01-01 と書くと warnIfStale が永久に沈黙する。
  // 陳腐化のシグナルはこれしか無いので、死なせない。
  if (meta.checkedAt > BUILD_DATE) {
    throw new Error(
      `${file}: checkedAt（${meta.checkedAt}）がビルド日（${BUILD_DATE}）より未来です` +
        ' / 対処: 実際に出典ページを確認した日を書く（未来日は経過日数の警告を永久に黙らせる）',
    );
  }
}

/**
 * **改定予定日を過ぎた記事があると、ビルドを落とす。**
 *
 * 「確認日が古い」は主観だが、「改定日を過ぎた」は事実として判定できる。
 * 育休給付金の上限は毎年8月1日、扶養の壁は税制改正、児童手当は改正法の施行日——
 * 改定日が分かっている制度なら、機械が「この記事はもう嘘かもしれない」と言える。
 *
 * ⚠️ 対処は「出典を取得し直して本文を確認し、checkedAt と revisionAt を両方更新する」。
 * revisionAt だけを先に進めると、このガードは意味を失う。
 */
function assertNotExpired(meta, file) {
  // **「書き忘れ」と「書いたが空」は別の事故。** 後者はエディタで値を消したときに起きる。
  // キーが無いときだけ許す（改定日が公表されていない制度があるため revisionAt は任意項目）。
  // `revisionAt:` とだけ書いた記事は、この下の書式検査で落ちる。
  if (!('revisionAt' in meta)) return;
  if (!isRealDate(meta.revisionAt)) {
    throw new Error(`${file}: revisionAt は実在する日付を YYYY-MM-DD で書きます → ${meta.revisionAt}`);
  }
  if (meta.revisionAt <= BUILD_DATE) {
    throw new Error(
      `${file}: revisionAt（${meta.revisionAt}）を過ぎています。記事の数字が古い可能性があります` +
        ' / 対処: sources のページを取得し直して本文を確認し、checkedAt と revisionAt を両方更新する。' +
        'revisionAt だけを先に進めない',
    );
  }
}

/** 最終確認から日数が経った記事を警告する（落とさない）。 */
function warnIfStale(meta, file) {
  const days = Math.round((Date.parse(BUILD_DATE) - Date.parse(meta.checkedAt)) / 86400000);
  if (days >= CHECKED_WARN_DAYS) {
    console.warn(`注意: ${file} は最終確認から ${days} 日経過しています（checkedAt: ${meta.checkedAt}）`);
  }
}

/** 表は横スクロールできる箱に入れる（スマホで本文が横に伸びるのを防ぐ）。 */
const wrapTables = (html) =>
  html.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>');

/** 本文中の画像を figure にして、alt をキャプションとして見せる。 */
const wrapFigures = (html) =>
  html.replace(
    /<p>(<img src="([^"]+)" alt="([^"]*)"[^>]*>)<\/p>/g,
    (_, img, src, alt) =>
      `<figure class="fig"><img src="${src}" alt="${alt}" loading="lazy" decoding="async">` +
      (alt ? `<figcaption>${alt}</figcaption>` : '') +
      '</figure>',
  );

/** h2 / h3 に id を振り、目次の材料を集める。marked v15 は id を付けないので採番する。 */
function addHeadingIds(html) {
  const headings = [];
  let n = 0;
  const out = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_, lvl, inner) => {
    n += 1;
    headings.push({ level: Number(lvl), id: `s${n}`, text: inner.replace(/<[^>]+>/g, '').trim() });
    return `<h${lvl} id="s${n}">${inner}</h${lvl}>`;
  });
  return { html: out, headings };
}

/** 目次。h2 を親、h3 を子にした入れ子リストにする。 */
function tocList(headings) {
  const parts = ['<ol>'];
  let subOpen = false;
  for (const h of headings) {
    if (h.level === 2) {
      if (subOpen) { parts.push('</ol></li>'); subOpen = false; }
      parts.push(`<li><a href="#${h.id}">${esc(h.text)}</a></li>`);
    } else {
      if (!subOpen) {
        parts.push(parts.pop().replace(/<\/li>$/, ''), '<ol>');
        subOpen = true;
      }
      parts.push(`<li><a href="#${h.id}">${esc(h.text)}</a></li>`);
    }
  }
  if (subOpen) parts.push('</ol></li>');
  parts.push('</ol>');
  return parts.join('');
}

/** 見出しが少ない記事に目次を出しても邪魔なだけなので出さない。 */
const hasToc = (headings) => headings.filter((h) => h.level === 2).length >= 3;

/** SNSシェア。JS を使わず、各サービスの共有URLへのリンクだけを置く。 */
function shareButtons(title, url) {
  const t = encodeURIComponent(title);
  const u = encodeURIComponent(url);
  const items = [
    ['X', `https://x.com/intent/tweet?text=${t}&url=${u}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
    ['はてブ', `https://b.hatena.ne.jp/entry/panel/?url=${u}&title=${t}`],
    ['LINE', `https://social-plugins.line.me/lineit/share?url=${u}`],
  ];
  return `<div class="share"><p class="share__title">この記事をシェア</p><ul>${items
    .map(([label, href]) => `<li><a href="${href}" target="_blank" rel="noopener nofollow">${label}</a></li>`)
    .join('')}</ul></div>`;
}

function writeFile(rel, contents) {
  const full = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, contents);
}

function copyDir(from, to) {
  if (!fs.existsSync(from)) return;
  fs.cpSync(from, to, { recursive: true });
}

/**
 * 記事のアイキャッチ（eyecatch）が実在し、SNSのカードとして使える形かを見る。
 *
 * 記事画像は tools/article-images/build.py が作る。front matter に書いただけで
 * 画像を作り忘れると、記事一覧のサムネイルと og:image が壊れたまま公開される。
 * パスの打ち間違いは目視では気づけないので、**実ファイルの存在まで見る。**
 *
 * 寸法（1200×630）は生成側 build.py が書き出す前に検査している。ここでは見ない。
 */
function assertEyecatch(meta, file) {
  const src = meta.eyecatch;
  if (!src.startsWith('/')) {
    throw new Error(
      `${file}: eyecatch はサイト内の絶対パスで書きます → ${src}` +
        ' / 対処: /img/og/<slug>.png のように / から始める',
    );
  }
  const abs = path.join(ROOT, 'public', src.replace(/^\//, ''));
  if (!fs.existsSync(abs)) {
    throw new Error(
      `${file}: eyecatch の画像が public にありません → ${src}` +
        ' / 対処: python tools/article-images/build.py で作る（SLIDES に記事を足す）',
    );
  }
  // og:image は front matter の ogImage が優先。実際にSNSへ出るほうを見る。
  const card = meta.ogImage || src;
  if (!/\.(png|jpe?g)$/i.test(card)) {
    throw new Error(
      `${file}: og:image になる画像が PNG/JPG ではありません → ${card}` +
        ' / 対処: SNSのカードは SVG を受け付けない。PNG か JPG を指す（本文の図版だけ SVG にしたいなら ogImage に PNG を書く）',
    );
  }
}

/**
 * **アイキャッチの代替テキスト（eyecatchAlt）が、図の中身を伝える形で書かれているかを見る。**
 *
 * これを書き忘れても画像は出るので、目視では気づけない。**気づけるのは読み上げで聞く人だけ**で、
 * その人には図が丸ごと存在しないことになる。以前は書き忘れると黙って alt="" になっていた。
 *
 * タイトルの流用も落とす。alt がタイトルと同じだと、**直前の h1 と同じ文が二度読み上げられる**だけで、
 * 図の中身（何のグラフか・凡例の色が何を指すか・単位）は伝わらない。
 *
 * ⚠️ **「中身を説明できているか」は機械では判定できない。** ここで止められるのは
 * 「書いていない」と「タイトルを貼っただけ」の2つだけで、質は人が見るしかない。
 */
function assertEyecatchAlt(meta, file) {
  const alt = (meta.eyecatchAlt || '').trim();
  if (!alt) {
    throw new Error(
      `${file}: front matter に eyecatchAlt がありません` +
        ' / 対処: 図の中身を書く（何の図か・凡例の色が何を指すか・単位）。記事タイトルを書かない',
    );
  }
  if (alt === meta.title.trim()) {
    throw new Error(
      `${file}: eyecatchAlt が記事タイトルと同じです` +
        ' / 対処: 直前の h1 と同じ文が二度読み上げられるだけになる。図の中身を書く',
    );
  }
}

function readDocs(dir, extraRequired = []) {
  const full = path.join(CONTENT, dir);
  if (!fs.existsSync(full)) return [];
  return fs
    .readdirSync(full)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((file) => {
      const { meta, body } = parseFrontMatter(fs.readFileSync(path.join(full, file), 'utf8'));
      for (const key of ['title', 'description', 'slug', 'published', 'updated', ...extraRequired]) {
        if (!meta[key]) throw new Error(`${file}: front matter に ${key} がありません`);
      }
      const slug = meta.slug.replace(/^\/|\/$/g, '');
      return { ...meta, file, slug, body, url: `${ORIGIN}/${slug}/` };
    });
}

// ---------------------------------------------------------------- build

// dist ごと削除せず中身だけ消す。wrangler dev が監視している間、
// Windows ではディレクトリ自体の削除が EPERM で失敗する。
fs.mkdirSync(DIST, { recursive: true });
for (const entry of fs.readdirSync(DIST)) {
  try {
    fs.rmSync(path.join(DIST, entry), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (err) {
    console.warn(`clean: dist/${entry} を削除できませんでした（${err.code}）。上書きで続行します。`);
  }
}

marked.setOptions({ gfm: true, breaks: false });

const articles = readDocs('articles', ['category', 'sources', 'checkedAt', 'eyecatch']);
const pages = readDocs('pages');
assertNoPrematureDisclosure([...articles, ...pages]);
assertNoRawAmazon([...articles, ...pages], site.affiliateDisclosure);
assertAnalyticsClaims([...articles, ...pages]);
assertNoEmptyCategories(articles);
for (const a of articles) {
  assertSources(a, a.file);
  assertEyecatch(a, a.file);
  assertEyecatchAlt(a, a.file);
  assertNotExpired(a, a.file);
  warnIfStale(a, a.file);
}

// category が空でないことは readDocs の必須キー検査が済ませている。ここでは値の妥当性だけ見る。
for (const a of articles) {
  if (!catName(a.category)) throw new Error(`${a.file}: 未定義のカテゴリ「${a.category}」（site.json の categories に追加してください）`);
}

const byRecent = [...articles].sort((a, b) => (a.updated < b.updated ? 1 : -1));

// ---- 共通パーツ

/**
 * カテゴリが1つしかない間は、ナビにもサイドバーにもカテゴリを出さない。
 *
 * カテゴリが1つしか無い状態では、カテゴリ名はサイト名とほぼ同義で情報量がゼロになる。
 * 2つ目のカテゴリを site.json に足した時点で自動的に出る。
 *
 * ⚠️ この値が false の間、カテゴリページは noindex になり sitemap.xml にも載らない
 * （下の robots / urls を参照）。Search Console にカテゴリページが出てこないのは仕様。
 */
const showCategoryNav = site.categories.length >= 2;

const navHtml = [
  ...(showCategoryNav ? site.categories.map((c) => ({ path: `/${c.slug}/`, label: c.name })) : []),
  ...site.nav,
]
  .map((n) => `<a href="${n.path}">${esc(n.label)}</a>`)
  .join('');

function widget(title, inner) {
  // 見た目だけの見出しにしない。スクリーンリーダーの見出しジャンプで飛べるようにする。
  // ⚠️ .widget__title は font-size / font-weight / margin を自分で持っているので、
  // p から h2 に変えても見た目は変わらない（styles.css の詳細度の罠に注意）。
  return `<div class="widget"><h2 class="widget__title">${esc(title)}</h2>${inner}</div>`;
}

function postListHtml(list, cls = '') {
  if (!list.length) return '<p>まだありません。</p>';
  return `<ul class="${cls}">${list
    .map(
      (a) =>
        `<li><a href="/${a.slug}/">${esc(a.title)}</a><time datetime="${esc(a.updated)}">${esc(a.updated)}</time></li>`,
    )
    .join('')}</ul>`;
}

const categoryWidget = showCategoryNav
  ? widget(
      'カテゴリー',
      `<ul>${site.categories
        .map((c) => {
          const n = articles.filter((a) => a.category === c.slug).length;
          return `<li><a href="/${c.slug}/">${esc(c.name)}</a><time>${n}記事</time></li>`;
        })
        .join('')}</ul>`,
    )
  : '';

const aboutWidget = widget('このサイトについて', `<p>${esc(site.description)}</p><p class="widget__more"><a href="/about/">運営者情報と数値の作り方 →</a></p>`);

/**
 * フッターの X へのリンク。site.json の xHandle を空にすると出力しない。
 * 外部リンクなので rel="me" を付けて、サイトとアカウントが同一運営であることを示す。
 */
const snsHtml = site.xHandle
  ? `<p class="sns"><a href="https://x.com/${encodeURIComponent(site.xHandle)}" rel="me noopener" target="_blank">X @${esc(site.xHandle)}</a></p>`
  : '';

const common = {
  lang: site.lang,
  siteName: esc(site.name),
  tagline: esc(site.tagline),
  nav: navHtml,
  robots: '',
  disclosure: disclosureHtml,
  sns: snsHtml,
  analytics: analyticsHtml,
  campaignScript: campaignProgram.script,
  ogImage: ORIGIN + site.defaultOgImage,
};

/**
 * パンくずの構造化データ（BreadcrumbList）。見た目の crumbs() と同じ items から作り、食い違わせない。
 * 最後の項目（現在ページ）は path を持たないので、canonical の URL を item に入れる。
 */
function breadcrumbLd(items, currentUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.label,
      item: it.path ? ORIGIN + it.path : currentUrl,
    })),
  };
}

function crumbs(items) {
  const parts = items.map((it, i) =>
    i === items.length - 1 ? `<span>${esc(it.label)}</span>` : `<a href="${it.path}">${esc(it.label)}</a>`,
  );
  return `<nav class="crumbs" aria-label="パンくずリスト">${parts.join(' › ')}</nav>`;
}

// ---- 記事ページ

for (const a of articles) {
  // 本文末尾に固めた [[AF:]] は H2 間自動挿入の素材にし、本文カードとしては出さない（二重掲載防止）。
  // マーカーが無い記事は links.json の既存キーでデフォルト配置（URL は組み立てない）。
  let afPool = collectAfBannerPool(a.body);
  const sideExtract = extractSideAds(a.body);
  const leftExtract = extractLeftAds(sideExtract.body);
  let sides = sideExtract.sides;
  let lefts = leftExtract.lefts;
  if (site.affiliateEnabled) {
    if (!afPool.length) afPool = defaultAfBodyPool(a);
    if (!sides.length) sides = defaultSideAds(a);
    if (!lefts.length) lefts = defaultLeftAds(a);
    // マーカーがあっても縦長が無ければ既定の縦長へ（左・右とも横長禁止）
    sides = resolveRailAds(sides, a, 'side');
    lefts = resolveRailAds(lefts, a, 'left');
  }
  const bodyMd = stripBodyAfMarkers(leftExtract.body);
  const parsed = addHeadingIds(wrapFigures(wrapTables(marked.parse(renderSeidoCards(bodyMd, a.file)))));
  const sideAdsHtml = sideAdsWidget(sides);
  const leftAdsHtml = leftAdsWidget(lefts);
  assertNoRawEmphasis(parsed.html, a.file);
  // 上部1枚: テーマプールの先頭（その案件の bannerHtml。728は幅いっぱい、468/592は実寸）。アイキャッチより前。
  // 左レール（.l-rail）は 1280px 未満で display:none。縦長160は本文へ移さず、テーマの横長をここに出す。
  const leadKey = afPool[0] || '';
  const leadEntry = leadKey ? links[leadKey] : null;
  // 2026-10-13: h1 直下（アイキャッチ前）の1枚は廃止。最初の本文広告は1つ目のH2セクションの後（H2間挿入）に出す。
  void leadEntry;
  const leadAdHtml = '';
  const html = insertAdsBetweenH2s(
    renderInlineAds(breakJapaneseSentences(resolveLinks(parsed.html))),
    afPool,
    0,
    '',
  );
  // 広告が1つも描画されない記事に「広告が含まれます」とは書かない（台帳にバナーが無い検査用も含む）。
  const campaignSlots = [...(campaignProgram.slots || [])];
  const campaignPlaced = insertCampaignSlotsIntoBody(html, campaignSlots);
  const bodyWithCampaigns = campaignPlaced.html;
  // 本の検索リンクはキャンペーン枠の件数に数えない。h1 より下、関連記事の直後。
  const readingHtml = readingPaths.htmlFor(a.slug, campaignProgram.active);
  const articleHasAd =
    Boolean(leadAdHtml || campaignProgram.active || readingHtml) ||
    bodyWithCampaigns.includes('class="af-card') ||
    bodyWithCampaigns.includes('class="buy"') ||
    bodyWithCampaigns.includes('af-banner-only');
  // キャンペーン枠は本文の H2 間広告（最大3）にも左右レールにも数えない。
  const articlePr = site.affiliateEnabled
    ? (articleHasAd ? prNoticeReal : '')
    : (campaignProgram.active ? prNoticeReal : prNoticePending);
  const cname = catName(a.category);

  // 関連記事は同じカテゴリを優先し、足りない分だけ他カテゴリで埋める。
  // カテゴリが2件以上になると、そうしないと無関係な記事が並ぶ。
  const others = byRecent.filter((x) => x.slug !== a.slug);
  const related = [
    ...others.filter((x) => x.category === a.category),
    ...others.filter((x) => x.category !== a.category),
  ].slice(0, 5);

  // alt に記事タイトルを入れない。直前の h1 と同じ文字列が二度読み上げられるだけで、
  // 図の中身（何のグラフか・凡例・単位）は何も伝わらない。
  // front matter の eyecatchAlt に図の内容を書く。assertEyecatchAlt が空とタイトル流用を落とすので、
  // ここで空文字へ落とす退避は置かない（退避があると、書き忘れが黙って alt="" になる）。
  const eyecatch = a.eyecatch
    ? `<p class="eyecatch"><img src="${a.eyecatch}" alt="${esc(a.eyecatchAlt)}" width="1200" height="630" decoding="async"></p>`
    : '';

  const articleHtml =
    `<article class="post">` +
    `<p class="cat-label"><a href="/${a.category}/">${esc(cname)}</a></p>` +
    `<h1>${esc(a.title)}</h1>` +
    `<p class="dates"><time datetime="${esc(a.published)}">公開 ${esc(a.published)}</time>${
      a.updated !== a.published ? ` ／ <time datetime="${esc(a.updated)}">更新 ${esc(a.updated)}</time>` : ''
    }</p>` +
    `<p class="verify"><span class="badge badge--checked">✓確認日 <time datetime="${esc(a.checkedAt)}">${esc(a.checkedAt)}</time></span>` +
    `<span class="badge">出典${sourceCount(a)}件</span></p>` +
    pointsBox(a) +
    // PR表記: affiliateEnabled 時は広告（マーカー or デフォルト or キャンペーン）がある記事だけ出す。
    // affiliateEnabled=false でキャンペーンも無いあいだは pending 版の注記を出す。
    // 広告1枚は見出し直下（アイキャッチの前）。画像と目次の下に置くとモバイルではフォールド下になる。
    articlePr +
    leadAdHtml +
    eyecatch +
    (hasToc(parsed.headings) ? `<nav class="toc"><p class="toc__title">目次</p>${tocList(parsed.headings)}</nav>` : '') +
    bodyWithCampaigns +
    shareButtons(a.title, a.url) +
    // 記事が1本しかないうちは「関連記事」の枠だけ出しても意味がないので省く
    (related.length
      ? `<section class="related"><h2 class="related__title">関連記事</h2>${postListHtml(related, 'related__list')}</section>`
      : '') +
    // 本文の隙間に入り切らなかった1件だけ、関連記事のあとへ置く。次の一歩がある記事では連続するので置かない。
    (!readingHtml && related.length && campaignPlaced.remaining.length
      ? campaignPlaced.remaining.shift()
      : '') +
    readingHtml +
    `</article>`;
  assertNoRawInlineAd(articleHtml, a.file);
  assertNoConsecutivePromos(articleHtml, a.file);
  const articleCrumbs = [
    { path: '/', label: 'ホーム' },
    { path: `/${a.category}/`, label: cname },
    { label: a.title },
  ];
  assertAdDisclosure(articleHtml, a.file);

  writeFile(
    `${a.slug}/index.html`,
    render(baseTpl, {
      ...common,
      title: `${esc(a.title)} | ${esc(site.name)}`,
      description: esc(a.description),
      canonical: a.url,
      ogType: 'article',
      // og:image は PNG（front matter の ogImage）を優先する。
      // 本文の図版（eyecatch）は SVG のままでよいが、SNS のカードは SVG を受け付けない。
      ogImage: ORIGIN + (a.ogImage || a.eyecatch || site.defaultOgImage),
      jsonLd: JSON.stringify([{
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: a.title,
        description: a.description,
        image: ORIGIN + (a.ogImage || a.eyecatch || site.defaultOgImage),
        datePublished: a.published,
        dateModified: a.updated,
        articleSection: cname,
        inLanguage: site.lang,
        mainEntityOfPage: { '@type': 'WebPage', '@id': a.url },
        ...(site.author
          ? { author: { '@type': 'Person', name: site.author.name, url: ORIGIN + site.author.url } }
          : {}),
        publisher: { '@type': 'Organization', name: site.name },
      }, breadcrumbLd(articleCrumbs, a.url)]),
      breadcrumb: crumbs(articleCrumbs),
      sidebarLeft: '',
      sidebar: '',
      content: articleHtml,
      year: BUILD_DATE.slice(0, 4),
    }),
  );
}

// ---- 固定ページ

for (const p of pages) {
  const parsed = addHeadingIds(wrapFigures(wrapTables(marked.parse(p.body))));
  assertNoRawEmphasis(parsed.html, p.file);

  // 記事と違い、固定ページは広告リンクを置いたときだけPR表記を出す。
  // 運営者情報に広告リンクを1本置くだけで無表示の広告ページができる、というのが affi で起きた事故。
  const pageHtml =
    `<article class="post"><h1>${esc(p.title)}</h1>` +
    `<p class="dates"><time datetime="${esc(p.updated)}">更新 ${esc(p.updated)}</time></p>` +
    (p.body.includes('[[AF:') ? prNoticeHtml : '') +
    `${applyDisclosureMarker(breakJapaneseSentences(resolveLinks(parsed.html)), campaignProgram.disclosureHtml)}</article>`;
  assertAdDisclosure(pageHtml, p.file);

  writeFile(
    `${p.slug}/index.html`,
    render(baseTpl, {
      ...common,
      title: `${esc(p.title)} | ${esc(site.name)}`,
      description: esc(p.description),
      canonical: p.url,
      ogType: 'website',
      jsonLd: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: p.title,
        description: p.description,
        url: p.url,
        inLanguage: site.lang,
      }),
      breadcrumb: crumbs([{ path: '/', label: 'ホーム' }, { label: p.title }]),
      sidebarLeft: '',
      sidebar: '',
      content: pageHtml,
      year: BUILD_DATE.slice(0, 4),
    }),
  );
}

const AGENCY_BY_HOST = [
  ['nta.go.jp', '国税庁'],
  ['mhlw.go.jp', '厚生労働省'],
  ['mext.go.jp', '文部科学省'],
  ['cfa.go.jp', 'こども家庭庁'],
  ['nenkin.go.jp', '日本年金機構'],
  ['soumu.go.jp', '総務省'],
  ['jasso.go.jp', 'JASSO'],
  ['mlit.go.jp', '国土交通省'],
  ['mof.go.jp', '財務省'],
  ['moj.go.jp', '法務省'],
  ['courts.go.jp', '裁判所'],
  ['jfc.go.jp', '日本政策金融公庫'],
  ['ideco-koushiki.jp', 'iDeCo公式'],
  ['e-gov.go.jp', 'e-Gov'],
  ['cao.go.jp', '内閣府'],
];

function sourceAgencies(a) {
  const names = [];
  for (const raw of String(a.sources || '').split('|')) {
    try {
      const host = new URL(raw.trim()).hostname.replace(/^www\./, '');
      const hit = AGENCY_BY_HOST.find(([suffix]) => host === suffix || host.endsWith(`.${suffix}`));
      const name = hit ? hit[1] : '';
      if (name && !names.includes(name)) names.push(name);
    } catch {
      /* sources の https 検査は assertSources 済み */
    }
  }
  return names.slice(0, 2).join('・') || '公式一次情報';
}

/** カードの金額バッジ。記事の題名・概要・seido に実際にある数字だけを使う。無いときは分類名。 */
const CARD_BADGES = {
  'kyoikuhi/koukou-mushouka': { text: '私立上限 457,200円', kind: 'amount' },
  'kyoikuhi/jidouteate': { text: '第3子以降 月30,000円', kind: 'amount' },
  'kyoikuhi/daigaku-mushouka': { text: '国公立授業料 年54万円', kind: 'amount' },
  'kyoikuhi/kuni-kyouiku-loan': { text: '子ども1人 350万円', kind: 'amount' },
  'kyoikuhi/kyouiku-shikin-ikkatsu-zouyo': { text: '非課税 1,500万円', kind: 'amount' },
  'kyoikuhi/hoiku-mushouka': { text: '3〜5歳児クラス', kind: 'topic' },
  'kyoikuhi/daisanshi-1000man-teigen': { text: '提言案・未決定', kind: 'topic' },
  'kyoikuhi/shogakukin-henkan': { text: '返還総額は減らない', kind: 'topic' },
  'kyoikuhi/shuugaku-enjo': { text: '実施主体は市町村', kind: 'topic' },
  'zeikin/fuyou-no-kabe': { text: '所得税 178万円', kind: 'amount' },
  'zeikin/jutaku-loan-koujo': { text: '控除率 0.7％', kind: 'amount' },
  'zeikin/kougaku-ryouyouhi': { text: '年間上限 530,000円', kind: 'amount' },
  'zeikin/iryouhi-koujo': { text: '下限 10万円', kind: 'amount' },
  'zeikin/seimei-hokenryo-koujo': { text: '上限 12万円', kind: 'amount' },
  'zeikin/furusato-nozei-jogen': { text: '実質負担 2,000円', kind: 'amount' },
  'zeikin/furusato-onestop': { text: '寄附先 5団体以内', kind: 'amount' },
  'zeikin/furusato-kakutei-shinkoku': { text: '自己負担 2,000円', kind: 'amount' },
  'nenkin/kuriage-kurisage': { text: '繰下げ 月0.7％', kind: 'amount' },
  'nenkin/izoku-nenkin': { text: '2028年4月見直し', kind: 'topic' },
  'nenkin/kafu-nenkin': { text: '老齢基礎の4分の3', kind: 'amount' },
  'nenkin/gakusei-nofu-tokurei': { text: '受給資格期間に入る', kind: 'topic' },
  'shisan/ideco-jougen': { text: '会社員 月62,000円', kind: 'amount' },
  'shisan/ideco-kaisei-tetsuzuki': { text: '2026年12月1日施行', kind: 'topic' },
  'shisan/ideco-nenmatsu-chosei': { text: '掛金の全額控除', kind: 'topic' },
  'shisan/taishoku-shotoku': { text: '勤続20年以下 年40万円', kind: 'amount' },
  'sozoku/shoukibo-takuchi': { text: '評価額 80％減額', kind: 'amount' },
  'sozoku/seimeihoken-hikazei': { text: '500万円×法定相続人', kind: 'amount' },
  'sozoku/sozokuzei-kiso-koujo': { text: '3,000万円＋600万円×人数', kind: 'amount' },
  'sozoku/akiya-3000man-koujo': { text: '最高3,000万円', kind: 'amount' },
  'sozoku/seizen-zouyo-7nen': { text: '加算期間 7年', kind: 'amount' },
  'sozoku/sozoku-houki-kigen': { text: '期間 3か月', kind: 'amount' },
  'sozoku/sozoku-touki-gimuka': { text: '期限 3年以内', kind: 'amount' },
};

function cardBadge(a) {
  return CARD_BADGES[a.slug] || { text: catName(a.category) || '制度', kind: 'topic' };
}

const LIFE_EVENTS = [
  {
    id: 'life-kosodate',
    icon: 'baby',
    title: '出産・子育て',
    sub: '児童手当・保育',
    href: '/#life-kosodate',
    slugs: ['kyoikuhi/jidouteate', 'kyoikuhi/hoiku-mushouka', 'kyoikuhi/daisanshi-1000man-teigen'],
  },
  {
    id: 'life-shingaku',
    icon: 'cap',
    title: '進学・学費',
    sub: '高校・大学無償化',
    href: '/#life-shingaku',
    slugs: [
      'kyoikuhi/koukou-mushouka',
      'kyoikuhi/daigaku-mushouka',
      'kyoikuhi/kuni-kyouiku-loan',
      'kyoikuhi/shogakukin-henkan',
      'kyoikuhi/shuugaku-enjo',
      'kyoikuhi/kyouiku-shikin-ikkatsu-zouyo',
      'nenkin/gakusei-nofu-tokurei',
    ],
  },
  {
    id: 'life-home',
    icon: 'home',
    title: 'マイホーム',
    sub: '住宅ローン0.7%',
    href: '/zeikin/jutaku-loan-koujo/',
    slugs: ['zeikin/jutaku-loan-koujo'],
  },
  {
    id: 'life-iryou',
    icon: 'heart',
    title: '医療・入院',
    sub: '高額療養費・控除',
    href: '/#life-iryou',
    slugs: ['zeikin/kougaku-ryouyouhi', 'zeikin/iryouhi-koujo', 'zeikin/seimei-hokenryo-koujo'],
  },
  {
    id: 'life-rougo',
    icon: 'clock',
    title: '老後・年金',
    sub: 'iDeCo・繰下げ',
    href: '/#life-rougo',
    slugs: [
      'nenkin/kuriage-kurisage',
      'nenkin/izoku-nenkin',
      'nenkin/kafu-nenkin',
      'shisan/ideco-jougen',
      'shisan/ideco-kaisei-tetsuzuki',
      'shisan/ideco-nenmatsu-chosei',
    ],
  },
  {
    id: 'life-sozoku',
    icon: 'scale',
    title: '相続・退職',
    sub: '80%減額・非課税',
    href: '/#life-sozoku',
    slugs: [
      'sozoku/shoukibo-takuchi',
      'sozoku/seimeihoken-hikazei',
      'sozoku/sozokuzei-kiso-koujo',
      'sozoku/akiya-3000man-koujo',
      'sozoku/seizen-zouyo-7nen',
      'sozoku/sozoku-houki-kigen',
      'sozoku/sozoku-touki-gimuka',
      'shisan/taishoku-shotoku',
    ],
  },
];

const LIFE_ICONS = {
  baby: '<circle cx="12" cy="7" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  cap: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c0 2 2.7 3.5 6 3.5s6-1.5 6-3.5v-5"/>',
  home: '<path d="m3 10.5 9-7.5 9 7.5"/><path d="M5 9.5V20h14V9.5"/>',
  heart: '<path d="M12 20s-7-4.5-8.5-9A5 5 0 0 1 12 6a5 5 0 0 1 8.5 5c-1.5 4.5-8.5 9-8.5 9z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  scale: '<path d="M12 3v18M5 7h14M6 7l-2.5 6h5zM18 7l-2.5 6h5zM8 21h8"/>',
};

function lifeIcon(name) {
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${LIFE_ICONS[name]}</svg>`;
}

function articlesForLifeEvent(list, event) {
  const want = new Set(event.slugs);
  return list.filter((a) => want.has(a.slug));
}

function leftoverArticles(list) {
  const used = new Set(LIFE_EVENTS.flatMap((ev) => ev.slugs));
  return list.filter((a) => !used.has(a.slug));
}

function homeHeroHtml(articleCount) {
  const tiles = LIFE_EVENTS.map(
    (ev, i) =>
      `<a class="ev${i < 2 ? ' ev--hot' : ''}" href="${ev.href}">` +
      `<span class="ev-ic">${lifeIcon(ev.icon)}</span>` +
      `<span><b>${esc(ev.title)}</b><span>${esc(ev.sub)}</span></span></a>`,
  ).join('');
  return (
    `<section class="hero-c" id="life-events">` +
    `<div class="hero-c__left">` +
    `<h1>今のライフイベントから、使えるお金の制度を探す</h1>` +
    `<p class="hero-c__lead">難しい制度名を知らなくても大丈夫。国税庁・厚労省・文科省の公式原文から要件と金額を確認できます。</p>` +
    `<div class="events">${tiles}</div>` +
    `</div>` +
    `<aside class="calc" aria-label="2026年 制度の金額早わかり">` +
    `<div class="calc-h"><span>2026年 制度の金額早わかり</span><span class="calc-tag">公式一次情報</span></div>` +
    `<div class="crows">` +
    `<a class="crow" href="/kyoikuhi/koukou-mushouka/"><span>高校無償化（私立上限）</span><b>年 457,200円</b><small>令和8年度〜所得制限なし</small></a>` +
    `<a class="crow" href="/kyoikuhi/jidouteate/"><span>児童手当（第3子以降）</span><b>月 30,000円</b><small>22歳年度末までの兄姉を数える</small></a>` +
    `<a class="crow" href="/shisan/ideco-jougen/"><span>iDeCo（会社員上限）</span><b>月 62,000円</b><small>2026年12月から一本化</small></a>` +
    `<a class="crow" href="/zeikin/kougaku-ryouyouhi/"><span>高額療養費（年間上限）</span><b>年 530,000円</b><small>2026年8月から新設</small></a>` +
    `</div>` +
    `<p class="calc-f"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#7dd3fc" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3z"/><path d="m9 12 2 2 4-4"/></svg> 全${articleCount}制度を出典URL・確認日つきで解説</p>` +
    `</aside>` +
    `</section>` +
    `<div class="calc-strip">` +
    `<a href="/kyoikuhi/koukou-mushouka/"><span>高校無償化</span><b>45.7万円</b></a>` +
    `<a href="/kyoikuhi/jidouteate/"><span>児童手当3子</span><b>月3万円</b></a>` +
    `<a href="/shisan/ideco-jougen/"><span>iDeCo会社員</span><b>月6.2万円</b></a>` +
    `</div>`
  );
}

// ---- カテゴリーページ

for (const c of site.categories) {
  const list = byRecent.filter((a) => a.category === c.slug);
  const url = `${ORIGIN}/${c.slug}/`;
  writeFile(
    `${c.slug}/index.html`,
    render(baseTpl, {
      ...common,
      title: `${esc(c.name)}の記事一覧 | ${esc(site.name)}`,
      // サイト固有の文言は site.json から引く（ハードコードすると、サイトを増やしたとき
      // 姉妹サイトの文言がそのまま残る事故が起きる）。
      description: `${esc(c.name)}に関する記事の一覧です。${esc(site.tagline)}——金額・要件には、出典URLと確認日を添えています。`,
      canonical: url,
      ogType: 'website',
      jsonLd: JSON.stringify([{
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: `${c.name}の記事一覧`,
        url,
        inLanguage: site.lang,
      }, breadcrumbLd([{ path: '/', label: 'ホーム' }, { label: c.name }], url)]),
      breadcrumb: crumbs([{ path: '/', label: 'ホーム' }, { label: c.name }]),
      // カテゴリが1つの間、このページはトップページと中身がほぼ同じになる。
      // 重複コンテンツとして competing させたくないので noindex にしておく
      // （follow なので記事へのリンクはたどられる）。2つ目のカテゴリができたら自動で index される。
      robots: showCategoryNav ? '' : '<meta name="robots" content="noindex,follow">',
      sidebarLeft: '',
      sidebar: '',
      content:
        `<h1>${esc(c.name)}の記事一覧</h1>` +
        categoryTabs(c.slug) +
        `<p class="lead">${esc(c.name)}に関する記事の一覧です。金額・要件には、出典URLと確認日を添えています。</p>` +
        cardsWithCampaignSlots(list, campaignProgram.slots),
      year: BUILD_DATE.slice(0, 4),
    }),
  );
  assertNoConsecutivePromos(
    `<h1>${esc(c.name)}の記事一覧</h1>` + cardsWithCampaignSlots(list, campaignProgram.slots),
    `${c.slug}/index.html`,
  );
}

// ---- 記事カード（トップ・カテゴリー共通）

/** sources（| 区切り）の件数。カードと記事上部の「出典○件」に使う。 */
function sourceCount(a) {
  return String(a.sources || '').split('|').map((s) => s.trim()).filter(Boolean).length;
}

/**
 * 任意の front matter `points`（| 区切り）。要点ボックスは値があるときだけ出す。
 * ⚠️ 新しい事実を書かない。本文（結論の節など）の文をそのまま写す。
 */
function pointsBox(a) {
  const pts = String(a.points || '').split('|').map((s) => s.trim()).filter(Boolean);
  if (!pts.length) return '';
  return `<div class="points"><p class="points__title">要点</p><ul>${pts.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
}

/** カテゴリタブ（既存のカテゴリページへのリンク。JS なし）。current は slug、トップは '' */
function categoryTabs(current) {
  if (!showCategoryNav) return '';
  const tab = (href, label, on) =>
    `<a class="tabs__item${on ? ' is-current' : ''}" href="${href}"${on ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  return `<nav class="tabs" aria-label="カテゴリー">${tab('/', 'すべて', current === '')}${site.categories
    .map((c) => tab(`/${c.slug}/`, c.name, current === c.slug))
    .join('')}</nav>`;
}


function articleCards(list) {
  if (!list.length) return '<p>記事はまだありません。</p>';
  return `<ul class="card-grid">${list
    .map((a) => {
      const badge = cardBadge(a);
      const amtClass = badge.kind === 'amount' ? 'card__amt' : 'card__amt card__amt--topic';
      return (
        `<li class="card"><a class="card__link" href="/${a.slug}/">` +
        `<span class="card__thumbwrap">` +
        (a.eyecatch ? `<img class="card__thumb" src="${a.eyecatch}" alt="" width="1200" height="630" loading="lazy" decoding="async">` : '') +
        `<span class="${amtClass}">${esc(badge.text)}</span>` +
        `</span>` +
        `<span class="card__body">` +
        `<span class="card__title">${esc(a.title)}</span>` +
        `<span class="card__meta"><span>${esc(catName(a.category))}</span><span>${esc(sourceAgencies(a))}</span></span>` +
        `</span></a></li>`
      );
    })
    .join('')}</ul>`;
}

function endsWithPromo(html) {
  const trimmed = String(html).replace(/\s+$/g, '');
  if (!/<\/aside>$/.test(trimmed)) return false;
  const last = trimmed.slice(trimmed.lastIndexOf('<aside'));
  return /^<aside class="[^"]*\b(?:af-card|campaign|reading)\b/.test(last);
}

function assertNoConsecutivePromos(html, where) {
  const re = /<aside class="(?:af-card\b[^"]*|campaign\b[^"]*|reading)"[\s\S]*?<\/aside>/g;
  let prevEnd = -1;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (prevEnd !== -1 && html.slice(prevEnd, m.index).trim() === '') {
      throw new Error(`${where}: 広告・キャンペーン・PR枠が連続しています`);
    }
    prevEnd = m.index + m[0].length;
  }
}

function splitEvenly(list, parts) {
  const n = Math.max(1, Math.min(parts, list.length || 1));
  if (!list.length) return [[]];
  const chunks = [];
  let start = 0;
  for (let i = 0; i < n; i++) {
    const end = Math.round(((i + 1) * list.length) / n);
    chunks.push(list.slice(start, Math.max(end, start + 1)));
    start = Math.max(end, start + 1);
  }
  return chunks.filter((chunk) => chunk.length);
}

/**
 * 記事カードの塊のあいだに、キャンペーン枠を1件ずつ挟む。
 * 塊が足りないときは置ける件数だけ出し、余りを末尾に積まない。
 */
function cardsWithCampaignSlots(list, slots) {
  const live = slots || [];
  if (!live.length) return articleCards(list);
  if (!list.length) return articleCards(list);
  const chunkCount = Math.min(list.length, live.length);
  const chunks = splitEvenly(list, chunkCount);
  let html = '';
  let i = 0;
  for (const chunk of chunks) {
    html += articleCards(chunk);
    if (i < live.length) html += live[i++];
  }
  return html;
}

/** トップはカテゴリごとの記事一覧のあいだに1件ずつ置く。カテゴリが足りなければカード分割へ落とす。 */
function homeListWithCampaignSlots(articles, slots) {
  const live = slots || [];
  const groups = LIFE_EVENTS
    .map((ev) => ({ id: ev.id, title: ev.title, list: articlesForLifeEvent(articles, ev) }))
    .filter((g) => g.list.length);
  const rest = leftoverArticles(articles);
  if (rest.length) groups.push({ id: 'life-kakei', title: '家計の税金・控除', list: rest });
  if (!groups.length) return categoryTabs('') + articleCards(articles);
  if (!live.length || groups.length < live.length) {
    let html = categoryTabs('');
    if (!live.length) {
      for (const g of groups) {
        html +=
          `<section class="home-cat" id="${g.id}">` +
          `<h2 class="home-cat__title">${esc(g.title)}</h2>` +
          articleCards(g.list) +
          `</section>`;
      }
      return html;
    }
    return categoryTabs('') + cardsWithCampaignSlots(articles, live);
  }
  let html = categoryTabs('');
  let i = 0;
  for (const g of groups) {
    html +=
      `<section class="home-cat" id="${g.id}">` +
      `<h2 class="home-cat__title">${esc(g.title)}</h2>` +
      articleCards(g.list) +
      `</section>`;
    if (i < live.length) html += live[i++];
  }
  return html;
}

/**
 * 本文の H2 区切りへキャンペーンを1件ずつ入れる。
 * 直前が広告・キャンペーンならその隙間は使わない。置けなかった分は呼び出し側へ返す。
 */
function insertCampaignSlotsIntoBody(html, slots) {
  const live = [...(slots || [])];
  if (!live.length) return { html, remaining: [] };
  const parts = html.split(/(?=<h2\b)/i);
  const out = [parts[0]];
  for (let i = 1; i < parts.length; i++) {
    // 最初の本文 H2 の直前には置かない。導入と目次の直後に広告が来ると読み始めが重い。
    if (i > 1 && live.length && !endsWithPromo(out[out.length - 1])) {
      out.push(live.shift());
    }
    out.push(parts[i]);
  }
  let joined = out.join('');
  if (live.length && !endsWithPromo(joined)) {
    joined += live.shift();
  }
  return { html: joined, remaining: live };
}


// ---- トップページ

writeFile(
  'index.html',
  render(baseTpl, {
    ...common,
    title: `${esc(site.name)} — ${esc(site.tagline)}`,
    description: esc(site.description),
    canonical: `${ORIGIN}/`,
    ogType: 'website',
    jsonLd: JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: site.name,
      description: site.description,
      url: `${ORIGIN}/`,
      inLanguage: site.lang,
    }),
    breadcrumb: '',
    sidebarLeft: '',
    sidebar: '',
    content: homeHeroHtml(articles.length) + homeListWithCampaignSlots(byRecent, campaignProgram.slots),
    year: BUILD_DATE.slice(0, 4),
  }),
);
assertNoConsecutivePromos(
  homeHeroHtml(articles.length) + homeListWithCampaignSlots(byRecent, campaignProgram.slots),
  'index.html',
);

// ---- サイトマップ（HTML）

writeFile(
  'sitemap/index.html',
  render(baseTpl, {
    ...common,
    title: `サイトマップ | ${esc(site.name)}`,
    description: `${esc(site.name)}の全ページ一覧です。`,
    canonical: `${ORIGIN}/sitemap/`,
    ogType: 'website',
    jsonLd: '',
    breadcrumb: crumbs([{ path: '/', label: 'ホーム' }, { label: 'サイトマップ' }]),
    sidebarLeft: '',
    sidebar: '',
    content:
      '<article class="post"><h1>サイトマップ</h1>' +
      site.categories
        .map(
          (c) =>
            `<h2>${esc(c.name)}</h2>` +
            postListHtml(byRecent.filter((a) => a.category === c.slug)),
        )
        .join('') +
      '<h2>このサイトについて</h2><ul>' +
      site.nav.map((n) => `<li><a href="${n.path}">${esc(n.label)}</a></li>`).join('') +
      '</ul></article>',
    year: BUILD_DATE.slice(0, 4),
  }),
);

// ---- 404

writeFile(
  '404.html',
  render(baseTpl, {
    ...common,
    title: `ページが見つかりません | ${esc(site.name)}`,
    description: 'お探しのページは見つかりませんでした。',
    canonical: '',
    ogType: 'website',
    jsonLd: '',
    breadcrumb: '',
    sidebarLeft: '',
    sidebar: '',
    content: '<h1>ページが見つかりません</h1><p><a href="/">トップへ戻る</a></p><p><a href="/sitemap/">サイトマップから探す</a></p>',
    year: BUILD_DATE.slice(0, 4),
  }),
);

// ---- sitemap.xml / robots.txt

const urls = [
  { loc: `${ORIGIN}/`, lastmod: byRecent[0]?.updated },
  // noindex のカテゴリページは sitemap に載せない
  ...(showCategoryNav ? site.categories.map((c) => ({ loc: `${ORIGIN}/${c.slug}/`, lastmod: byRecent[0]?.updated })) : []),
  ...byRecent.map((a) => ({ loc: a.url, lastmod: a.updated })),
  ...pages.map((p) => ({ loc: p.url, lastmod: p.updated })),
  { loc: `${ORIGIN}/sitemap/`, lastmod: byRecent[0]?.updated },
];

writeFile(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`)
    .join('\n')}\n</urlset>\n`,
);

// robots.txt
//
// 2026-08-24 に Cloudflare の「Managed robots.txt」をオフにしたので、
// ここで出力するものが本番の robots.txt そのものになる
// （以前は Cloudflare が管理ブロックをこの上に差し込んでいた）。
//
// 何を許可するかは content/site.json の robots で決める。判断の基準は
// 「そのクローラを許可すると何が返ってくるか」で、理由は site.json のコメントに書く。
const robotsLines = [
  '# AI学習クローラは既定で拒否。allowAI に入れたものだけ許可している。',
  '# 理由は content/site.json の robots.allowAI のコメントを参照。',
  '',
  ...site.robots.allowAI.flatMap((ua) => [`User-agent: ${ua}`, 'Allow: /', '']),
  ...site.robots.denyAI.flatMap((ua) => [`User-agent: ${ua}`, 'Disallow: /', '']),
  'User-agent: *',
  'Allow: /',
  '',
  `Sitemap: ${ORIGIN}/sitemap.xml`,
  '',
];

writeFile('robots.txt', robotsLines.join('\n'));

// ---- 静的ファイル

copyDir(path.join(ROOT, 'public'), DIST);

console.log(`built: ${articles.length} article(s), ${pages.length} page(s), ${site.categories.length} category page(s)`);
for (const a of articles) console.log(`  /${a.slug}/  ${a.title}`);
if (!site.affiliateEnabled) console.log('\n注意: affiliateEnabled=false のため、リンク位置はプレースホルダで出力しています。');
if (campaignProgram.reason === 'live') {
  console.log(`キャンペーン: ${campaignProgram.count}件（tag=${campaignProgram.trackingId}）`);
} else if (campaignProgram.reason === 'gated') {
  console.log('注意: 期間限定キャンペーンは enabled と trackingId が揃っていないため出力していません。');
} else if (campaignProgram.reason === 'expired' || campaignProgram.reason === 'outside') {
  console.log('注意: 期間限定キャンペーンは表示期間の外のため出力していません。');
}
