import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import { toJstDateString } from '../lib/date.mjs';
import { campaignHideScript } from '../lib/campaigns.mjs';

const SITE = path.resolve(import.meta.dirname, '..');

/**
 * fixture の content ディレクトリを使って build.mjs を1回走らせる。
 *
 * KAKEI_TEST=1 が要る。これが無いと build.mjs は KAKEI_CONTENT / KAKEI_DIST /
 * KAKEI_TODAY を見つけた時点で落ちる（本番のビルド・デプロイで残っていると、
 * 古い dist/ がそのままデプロイされるため）。
 */
export function runBuild(fixture, env = {}) {
  const content = path.join(SITE, 'test/fixtures', fixture);
  const dist = path.join(SITE, 'test/.out', fixture);
  fs.rmSync(dist, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(SITE, 'build.mjs')], {
    cwd: SITE,
    encoding: 'utf8',
    env: { ...process.env, KAKEI_TEST: '1', KAKEI_CONTENT: content, KAKEI_DIST: dist, ...env },
  });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

/** KAKEI_TEST を渡さずに build.mjs を走らせる（環境変数ガードそのものの検査用）。 */
function runBuildWithoutTestMode(env) {
  const e = { ...process.env, ...env };
  delete e.KAKEI_TEST;
  const r = spawnSync(process.execPath, [path.join(SITE, 'build.mjs')], {
    cwd: SITE,
    encoding: 'utf8',
    env: e,
  });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

test('記事が0本のカテゴリが site.json にあるとビルドが落ちる', () => {
  const r = runBuild('empty-category');
  assert.notEqual(r.code, 0, 'ビルドは失敗しなければならない');
  assert.match(r.stderr, /記事が0本のカテゴリ/);
  assert.match(r.stderr, /zeikin/);
});

test('記事に sources が無いとビルドが落ちる', () => {
  const r = runBuild('no-sources');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /sources がありません/);
});

test('sources が https のURLでないとビルドが落ちる', () => {
  const r = runBuild('bad-source-url');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /https:\/\/ で始まるURL/);
});

test('記事に eyecatch が無いとビルドが落ちる（記事画像の作り忘れ）', () => {
  const r = runBuild('no-eyecatch');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /eyecatch がありません/);
});

test('eyecatch の画像が public に無いとビルドが落ちる（パスの打ち間違い・作り忘れ）', () => {
  const r = runBuild('eyecatch-missing-file');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /public にありません/);
  assert.match(r.stderr, /dare-mo-tsukutte-inai\.png/);
});

test('og:image になる画像が PNG でないとビルドが落ちる（SNSのカードは SVG を受け付けない）', () => {
  const r = runBuild('eyecatch-not-png');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /PNG\/JPG ではありません/);
});

test('eyecatchAlt が無いとビルドが落ちる（書き忘れると黙って alt="" になっていた）', () => {
  const r = runBuild('no-eyecatch-alt');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /eyecatchAlt がありません/);
});

test('eyecatchAlt が記事タイトルと同じだとビルドが落ちる', () => {
  // 直前の h1 と同じ文が二度読み上げられるだけで、図の中身は伝わらない。
  const r = runBuild('eyecatch-alt-is-title');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /eyecatchAlt が記事タイトルと同じです/);
});

test('eyecatchAlt を書けば、その文がアイキャッチの alt に出る', () => {
  // 落ちる側だけでは「eyecatchAlt があれば落ちる」ガードでもテストが通ってしまう。
  // 通る側と、書いた文が実際に出力へ入ることを併せて固定する。
  const r = runBuild('seido-ok', { KAKEI_TODAY: '2026-09-01' });
  assert.equal(r.code, 0, r.stderr);
  const html = fs.readFileSync(
    path.join(SITE, 'test/.out/seido-ok/zeikin/seido-ok/index.html'),
    'utf8',
  );
  assert.match(html, /<img src="\/img\/og\/site\.png" alt="ガードの検査用の図。青い棒が3本、左から高い順に並んでいる。単位は万円。"/);
});

test('revisionAt を過ぎているとビルドが落ちる', () => {
  const r = runBuild('expired', { KAKEI_TODAY: '2027-01-02' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /revisionAt/);
  assert.match(r.stderr, /2027-01-01/);
});

test('revisionAt が改定日ちょうど（当日）でもビルドが落ちる', () => {
  // このガードの意味は `revisionAt <= BUILD_DATE` の `<=` 1文字に乗っている。
  // R5 でこの境界が一度壊れた実績があるので、境界そのものを固定する。
  const r = runBuild('expired', { KAKEI_TODAY: '2027-01-01' });
  assert.notEqual(r.code, 0, '改定日当日は「もう改定された」側として落とす');
  assert.match(r.stderr, /revisionAt/);
  assert.match(r.stderr, /2027-01-01/);
});

test('revisionAt がまだ先ならビルドは通る', () => {
  const r = runBuild('expired', { KAKEI_TODAY: '2026-12-31' });
  assert.equal(r.code, 0, r.stderr);
});

test('checkedAt が古い記事は警告が出るが、ビルドは通る', () => {
  const r = runBuild('expired', { KAKEI_TODAY: '2026-12-31' });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr + r.stdout, /最終確認から/);
});

test('BUILD_DATE の既定値はUTCではなくJSTで日付を決める（UTCでは前日、JSTでは当日の時刻）', () => {
  // 2026-08-31T23:30:00Z は JST では 2026-09-01T08:30:00（+9時間）。
  // toISOString() をそのまま使う実装だと、ここが 2026-08-31 のままになる
  // （＝日本時間の朝、期限切れガードが素通りするバグの再現ケース）。
  const ms = Date.parse('2026-08-31T23:30:00Z');
  assert.equal(toJstDateString(ms), '2026-09-01');
});

test('BUILD_DATE の既定値はUTCとJSTが同じ日になる時刻でも正しい', () => {
  // 2026-09-01T05:00:00Z は JST では 2026-09-01T14:00:00。UTC の日付も 2026-09-01 で一致する。
  const ms = Date.parse('2026-09-01T05:00:00Z');
  assert.equal(toJstDateString(ms), '2026-09-01');
});

test('seido カードの数字が表と食い違うとビルドが落ちる', () => {
  const r = runBuild('seido-mismatch', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /カードの数字が表にありません/);
});

test('seido フェンスに 制度 が無いとビルドが落ちる', () => {
  const r = runBuild('seido-missing-name', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /seido に 制度 がありません/);
});

test('seido フェンスの 根拠 が https で始まらないとビルドが落ちる', () => {
  const r = runBuild('seido-bad-source', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /seido の 根拠 は https:\/\/ で始まる公式ページのURLにします/);
});

test('seido フェンスの 確認日 が YYYY-MM-DD でないとビルドが落ちる', () => {
  const r = runBuild('seido-bad-date', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /seido の 確認日 は実在する日付を YYYY-MM-DD で書きます/);
});

test('正しい seido フェンスは、出典URL・確認日・制度名・数字を含むカードとして出力される', () => {
  const r = runBuild('seido-ok', { KAKEI_TODAY: '2026-09-01' });
  assert.equal(r.code, 0, r.stderr);
  const html = fs.readFileSync(
    path.join(SITE, 'test/.out/seido-ok/zeikin/seido-ok/index.html'),
    'utf8',
  );
  assert.match(html, /<a href="https:\/\/www\.nta\.go\.jp\/example"[^>]*>https:\/\/www\.nta\.go\.jp\/example<\/a>/);
  assert.match(html, /2026-09-01 確認/);
  assert.match(html, /基礎控除の壁/);
  assert.match(html, /123万円/);
});

test('カードの数字が桁落ちしていてもビルドが落ちる（123万円 の表に 12万円 のカード）', () => {
  // 文字列の部分一致で突き合わせていたときは、これが通ってしまっていた。
  // 桁落ち・桁増しは制度記事でいちばん起きやすい転記ミスで、このガードの主戦場。
  const r = runBuild('seido-digit-drop', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /カードの数字が表にありません/);
  assert.match(r.stderr, /12万円/);
});

// ---- 広告まわり（affi サイトから移植したガード）

test('リンクが0本なのに原稿に開示文言を書くとビルドが落ちる', () => {
  // affiliateEnabled が止めていたのは「リンクを出すか」だけで、原稿に書いた文章は素通りしていた。
  // 2026-09-01 のレビューで、affi の固定ページ2枚が実際にこの状態だった。
  const r = runBuild('premature-disclosure', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /広告リンク0本）なのに/);
  assert.match(r.stderr, /収入を得ています/);
});

test('広告リンクがあるのにPR表記が無いページはビルドが落ちる（ステマ規制）', () => {
  // links.json の台帳を迂回して生HTMLで <a class="buy"> を直書きした場合の経路。
  // 表記の有無を人の記憶に任せず、出力されたHTMLを見て機械が判定する。
  const r = runBuild('ad-no-pr-notice', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /広告リンクがあるのにPR表記がありません/);
});

test('[[AF:]] を置いた固定ページには、広告リンクとPR表記の両方が出る', () => {
  // 記事と違い固定ページは常時PR表記を出さない。リンクを置いたときだけ付くことを確かめる。
  const r = runBuild('page-af-link', { KAKEI_TODAY: '2026-09-01' });
  assert.equal(r.code, 0, r.stderr);
  const html = fs.readFileSync(path.join(SITE, 'test/.out/page-af-link/about/index.html'), 'utf8');
  assert.match(html, /class="buy"/);
  assert.match(html, /class="pr-notice"/);
});

test('affiliateEnabled=true でも、[[AF:]] を置いていない記事にはPR表記が出ない', () => {
  // 2026-09-16 にリンクを出し始めたとき、全記事に「この記事には広告が含まれます」が付いていた。
  // 広告の無い記事に広告があると書くのは事実に反するので、置いた記事だけに出す。
  const r = runBuild('page-af-link', { KAKEI_TODAY: '2026-09-01' });
  assert.equal(r.code, 0, r.stderr);
  const html = fs.readFileSync(path.join(SITE, 'test/.out/page-af-link/zeikin/seido-ok/index.html'), 'utf8');
  assert.doesNotMatch(html, /class="buy"/);
  assert.doesNotMatch(html, /class="pr-notice/);
});

test('checkedAt が実在しない日付だとビルドが落ちる', () => {
  const r = runBuild('checked-bad-date', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /checkedAt は実在する日付を YYYY-MM-DD で書きます/);
  assert.match(r.stderr, /2026-13-40/);
});

test('checkedAt がビルド日より未来だとビルドが落ちる', () => {
  // 未来日は warnIfStale を永久に沈黙させる。陳腐化のシグナルはこれしか無い。
  const r = runBuild('checked-future', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /より未来です/);
  assert.match(r.stderr, /2099-01-01/);
});

test('revisionAt が空文字だとビルドが落ちる（キーを書いていないのとは別扱い）', () => {
  const r = runBuild('revision-empty', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /revisionAt は実在する日付を YYYY-MM-DD で書きます/);
});

test('revisionAt を書いていない記事はビルドが通る（任意項目）', () => {
  const r = runBuild('seido-ok', { KAKEI_TODAY: '2026-09-01' });
  assert.equal(r.code, 0, r.stderr);
});

test('KAKEI_TEST 無しで KAKEI_TODAY を渡すとビルドが落ちる', () => {
  const r = runBuildWithoutTestMode({ KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /KAKEI_TODAY が設定されています/);
});

test('KAKEI_TEST 無しで KAKEI_DIST を渡すとビルドが落ちる（古い dist を本番へ出す経路）', () => {
  const r = runBuildWithoutTestMode({ KAKEI_DIST: path.join(SITE, 'test/.out/should-not-exist') });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /KAKEI_DIST が設定されています/);
  assert.equal(fs.existsSync(path.join(SITE, 'test/.out/should-not-exist')), false, '落ちる前に書き出してはいけない');
});

test('KAKEI_TEST 無しで KAKEI_CONTENT を渡すとビルドが落ちる（fixture がデプロイされる経路）', () => {
  const r = runBuildWithoutTestMode({ KAKEI_CONTENT: path.join(SITE, 'test/fixtures/seido-ok') });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /KAKEI_CONTENT が設定されています/);
});

test('KAKEI_TODAY が実在しない日付だとビルドが落ちる', () => {
  const r = runBuild('seido-ok', { KAKEI_TODAY: '2026-13-40' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /KAKEI_TODAY は実在する日付を YYYY-MM-DD で指定します/);
});

test('計測しているのに「アクセス解析は導入していません」と書いてあるとビルドが落ちる', () => {
  const r = runBuild('analytics-measuring-denied');
  assert.notEqual(r.code, 0, 'ビルドは失敗しなければならない');
  assert.match(r.stderr, /アクセス解析は導入していません/);
  assert.match(r.stderr, /webAnalyticsToken が入っている/);
});

test('計測していないのに「アクセス解析を導入しています」と書いてあるとビルドが落ちる', () => {
  const r = runBuild('analytics-absent-claimed');
  assert.notEqual(r.code, 0, 'ビルドは失敗しなければならない');
  assert.match(r.stderr, /アクセス解析を導入しています/);
  assert.match(r.stderr, /webAnalyticsToken が空/);
});

test('計測していて、そう書いてあればビルドは通る', () => {
  const r = runBuild('analytics-claim-ok');
  assert.equal(r.code, 0, r.stderr);
});

/**
 * 日本語の太字は、開きの `**` の直後・閉じの `**` の直前に約物（「」。、）を置くと
 * CommonMark の flanking ルールで強調にならず、`**` がそのまま本文に出る。
 * ガード（assertNoRawEmphasis）は前からあったが、テストが無かったので固定する。
 */
test('約物に挟まれた太字は強調にならず、ビルドが落ちる（CommonMark の flanking）', () => {
  const r = runBuild('raw-emphasis', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0, 'ビルドは失敗しなければならない');
  assert.match(r.stderr, /太字記法が解釈されずに残っています/);
  assert.match(r.stderr, /103万円/);
});

test('約物を強調の内側に入れた太字はビルドが通る', () => {
  // 落ちる側だけだと「** があれば落ちる」ガードでもテストが通ってしまうので、
  // 正しく書いた同じ文が通ることを並べて固定する。
  const r = runBuild('raw-emphasis-ok', { KAKEI_TODAY: '2026-09-01' });
  assert.equal(r.code, 0, r.stderr);
});

test('[[AFHere:]] に未登録のキーを書くとビルドが落ちる', () => {
  const r = runBuild('af-inline-unknown', { KAKEI_TODAY: '2026-09-01' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /\[\[AFHere:not-registered\]\] が content\/links\.json にありません/);
});

test('記事ページに BreadcrumbList の構造化データが出る（見た目のパンくずと同じ項目）', () => {
  const r = runBuild('seido-ok', { KAKEI_TODAY: '2026-09-01' });
  assert.equal(r.code, 0, r.stderr);
  const html = fs.readFileSync(path.join(SITE, 'test/.out/seido-ok/zeikin/seido-ok/index.html'), 'utf8');
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, 'JSON-LD がない');
  const ld = JSON.parse(m[1]);
  const bc = (Array.isArray(ld) ? ld : [ld]).find((x) => x['@type'] === 'BreadcrumbList');
  assert.ok(bc, 'BreadcrumbList がない');
  assert.equal(bc.itemListElement.length, 3);
  assert.equal(bc.itemListElement[2].name, '正しい制度カードの記事');
  assert.match(bc.itemListElement[2].item, /\/zeikin\/seido-ok\/$/);
});

test('左右レールとトップ横長バナーは出さず、案Cの単カラムにする', () => {
  const r = spawnSync(process.execPath, ['build.mjs'], { cwd: SITE, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const dist = path.join(SITE, 'dist');
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name === 'index.html') files.push(p); } };
  walk(dist);
  for (const f of files) {
    const html = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(html, /class="l-rail"/, `${f}: 左レールが残っている`);
    assert.doesNotMatch(html, /class="l-side"/, `${f}: 右サイドが残っている`);
    assert.doesNotMatch(html, /class="af-rail"/, `${f}: 縦長レール広告が残っている`);
    assert.doesNotMatch(html, /width="160" height="600"/, `${f}: 160x600 バナーが残っている`);
    const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
    assert.match(footer, /&copy; 2026 家計の制度ログ/, `${f}: フッター著作権`);
    assert.doesNotMatch(footer, /Nexeed Lab/, `${f}: フッターに Nexeed Lab`);
    assert.doesNotMatch(footer, /大島/, `${f}: フッターに大島`);
    assert.match(footer, /href="\/about\/"/, `${f}: フッターに運営者情報`);
    assert.match(footer, /href="\/privacy\/"/, `${f}: フッターにプライバシー`);
  }
  const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const h1 = home.search(/<h1[\s>]/);
  const firstCard = home.indexOf('class="af-card');
  if (firstCard !== -1) assert.ok(firstCard > h1, 'トップの広告が h1 より前にある');
  assert.match(home, /今のライフイベントから、使えるお金の制度を探す/);
  assert.match(home, /2026年 制度の金額早わかり/);
  assert.match(home, /公式一次情報/);
  assert.match(home, /全32制度を出典URL・確認日つきで解説/);
  assert.match(home, /年 457,200円/);
  assert.match(home, /月 30,000円/);
  assert.match(home, /月 62,000円/);
  assert.match(home, /年 530,000円/);
  assert.doesNotMatch(home, /全21制度/);
  const articleDirs = fs.readdirSync(path.join(SITE, 'content/articles')).filter((f) => f.endsWith('.md'));
  assert.equal(articleDirs.length, 32);
  const sitemap = fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8');
  assert.equal((sitemap.match(/<loc>/g) || []).length, 41);
  const css = fs.readFileSync(path.join(SITE, 'public/styles.css'), 'utf8');
  assert.match(css, /#f4f9fd/i);
  assert.match(css, /#0284c7/i);
  assert.match(css, /#ea580c/i);
  assert.match(css, /#0c2340/i);
  assert.doesNotMatch(css, /\.l-rail/);
});

// ---- 期間限定キャンペーン（Amazon）。本番の campaigns.json を重ね、フラグと時刻だけ変える。

const KINDLE_END = '2026-12-07T23:59:59+09:00';
const AUDIBLE_END = '2026-12-23T23:59:59+09:00';
const MUSIC_END = '2027-01-11T23:59:59+09:00';
const BOOKS_XMAS_END = '2026-12-24T23:59:59+09:00';
const IMPRESS_END = '2026-12-27T23:59:59+09:00';
const IMPRESS_199_END = '2027-01-03T23:59:59+09:00';
const DASHX_END = '2027-01-04T23:59:59+09:00';
const KADOKAWA_END = '2027-01-07T23:59:59+09:00';
const KINDLE_END_MS = Date.parse(KINDLE_END);
const AUDIBLE_END_MS = Date.parse(AUDIBLE_END);
const MUSIC_END_MS = Date.parse(MUSIC_END);
const BOOKS_XMAS_END_MS = Date.parse(BOOKS_XMAS_END);
const IMPRESS_END_MS = Date.parse(IMPRESS_END);
const IMPRESS_199_END_MS = Date.parse(IMPRESS_199_END);
const DASHX_END_MS = Date.parse(DASHX_END);
const KADOKAWA_END_MS = Date.parse(KADOKAWA_END);
const DISCLOSURE = 'Amazonのアソシエイトとして、家計の制度ログは適格販売により収入を得ています。';

const ABOUT_FIXTURE = `---
title: 運営者情報
description: キャンペーン枠の検査用です。
slug: about
published: 2026-09-01
updated: 2026-09-01
---

## 広告について

検査用の固定ページです。

<!-- amazon-disclosure -->
`;

function htmlFiles(dist) {
  const files = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.html')) files.push(p);
    }
  };
  walk(dist);
  return files;
}

function buildCampaignCase(name, overrides, env = {}, prepare) {
  const content = path.join(SITE, 'test/.out', `campaign-content-${name}`);
  const dist = path.join(SITE, 'test/.out', `campaign-dist-${name}`);
  fs.rmSync(content, { recursive: true, force: true });
  fs.rmSync(dist, { recursive: true, force: true });
  fs.cpSync(path.join(SITE, 'test/fixtures/seido-ok'), content, { recursive: true });
  fs.mkdirSync(path.join(content, 'pages'));
  fs.writeFileSync(path.join(content, 'pages/about.md'), ABOUT_FIXTURE);
  // キャンペーンを1件ずつ挟むには、一覧に記事の塊が要る。検査用に同じ形式の記事を足す。
  for (let i = 2; i <= 6; i++) {
    fs.writeFileSync(
      path.join(content, 'articles', `a${i}.md`),
      `---
title: 検査用の記事${i}
description: キャンペーン枠の分散検査用です。
slug: zeikin/seido-ok-${i}
category: zeikin
eyecatch: /img/og/site.png
eyecatchAlt: ガードの検査用の図。青い棒が3本並んでいる。
published: 2026-09-0${i}
updated: 2026-09-0${i}
sources: https://www.nta.go.jp/example
checkedAt: 2026-09-01
---

## 表

検査用の本文です。
`,
    );
  }
  const base = JSON.parse(fs.readFileSync(path.join(SITE, 'content/campaigns.json'), 'utf8'));
  fs.writeFileSync(path.join(content, 'campaigns.json'), JSON.stringify({ ...base, ...overrides }));
  if (prepare) prepare(content);
  const r = spawnSync(process.execPath, [path.join(SITE, 'build.mjs')], {
    cwd: SITE,
    encoding: 'utf8',
    env: { ...process.env, KAKEI_TEST: '1', KAKEI_CONTENT: content, KAKEI_DIST: dist, ...env },
  });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '', dist };
}

function assertNoAmazon(html, where) {
  assert.doesNotMatch(html, /amazon\.co\.jp/, where);
  assert.doesNotMatch(html, /アソシエイトとして/, where);
  assert.doesNotMatch(html, /kakeinoseido-22/, where);
  assert.doesNotMatch(html, /data-campaign-root/, where);
  assert.doesNotMatch(html, /data-hide-after/, where);
  assert.doesNotMatch(html, /amazon-disclosure/, where);
}

function amazonHrefs(html) {
  return [...html.matchAll(/href="([^"]+)"/g)]
    .map((m) => m[1].replaceAll('&amp;', '&'))
    .filter((href) => href.includes('amazon.co.jp'));
}

function campaignNames(html) {
  return [...html.matchAll(/<p class="campaign__name">([^<]*)<\/p>/g)].map((m) => m[1]);
}

function campaignRoots(html) {
  return [...html.matchAll(/<aside class="campaign\b[^"]*"[^>]*>[\s\S]*?<\/aside>/g)].map((m) => m[0]);
}

function assertNoConsecutivePromos(html, where) {
  const mainStart = html.indexOf('<main');
  const mainEnd = html.indexOf('</main>');
  const scope = mainStart !== -1 && mainEnd !== -1 ? html.slice(mainStart, mainEnd) : html;
  const re = /<aside class="(?:af-card[^"]*|campaign[^"]*|reading)"[\s\S]*?<\/aside>/g;
  let prevEnd = -1;
  let m;
  while ((m = re.exec(scope)) !== null) {
    if (prevEnd !== -1 && scope.slice(prevEnd, m.index).trim() === '') {
      assert.fail(`${where}: 広告・キャンペーン・PR枠が連続しています`);
    }
    prevEnd = m.index + m[0].length;
  }
}

function assertDistributedCampaignSlots(html, where) {
  const roots = campaignRoots(html);
  assert.ok(roots.length >= 1, `${where}: キャンペーン枠がない`);
  for (const block of roots) {
    assert.match(block, /data-campaign-root/, where);
    assert.match(block, /data-hide-after="\d+"/, where);
    assert.match(block, /tag=kakeinoseido-22/, where);
    assert.match(block, /campaign__kicker">広告</, where);
    assert.match(block, /期間限定/, where);
    assert.equal((block.match(/<p class="campaign__name">/g) || []).length, 1, `${where}: 1枠に複数件`);
    assert.equal((block.match(/<aside class="campaign\b/g) || []).length, 1, where);
  }
  const campaigns = roots.length;
  const names = campaignNames(html);
  assert.equal(names.length, campaigns, `${where}: 枠数と件名数が違う`);
  assertNoConsecutivePromos(html, where);
}

function assertCampaignBelowH1(html, where) {
  const h1 = html.search(/<h1[\s>]/);
  const camp = html.indexOf('data-campaign-root');
  const headerEnd = html.indexOf('</header>');
  assert.ok(h1 !== -1, `${where}: h1 がない`);
  assert.ok(camp !== -1, `${where}: キャンペーン枠がない`);
  assert.ok(headerEnd !== -1 && camp > headerEnd, `${where}: ヘッダー内にキャンペーンがある`);
  assert.ok(camp > h1, `${where}: キャンペーンが h1 より前にある`);
}

test('KAKEI_TEST 無しで KAKEI_NOW を渡すとビルドが落ちる', () => {
  const r = runBuildWithoutTestMode({ KAKEI_NOW: '2026-11-29T12:00:00+09:00' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /KAKEI_NOW が設定されています/);
});

test('キャンペーンが enabled:false なら、trackingId があっても Amazon リンクと開示は出ない', () => {
  const r = buildCampaignCase('off', { enabled: false, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-11-29T12:00:00+09:00',
  });
  assert.equal(r.code, 0, r.stderr);
  for (const f of htmlFiles(r.dist)) assertNoAmazon(fs.readFileSync(f, 'utf8'), f);
});

test('キャンペーンが enabled:true でも trackingId が空なら出ない', () => {
  const r = buildCampaignCase('no-id', { enabled: true, trackingId: '' }, {
    KAKEI_NOW: '2026-11-29T12:00:00+09:00',
  });
  assert.equal(r.code, 0, r.stderr);
  for (const f of htmlFiles(r.dist)) assertNoAmazon(fs.readFileSync(f, 'utf8'), f);
});

test('期限内は5キャンペーンが tag 付きで出て、h1 より下・開示と終了日時と対象者注記がある', () => {
  const r = buildCampaignCase('live', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-01T12:00:00+09:00',
  });
  assert.equal(r.code, 0, r.stderr);
  const home = fs.readFileSync(path.join(r.dist, 'index.html'), 'utf8');
  const article = fs.readFileSync(path.join(r.dist, 'zeikin/seido-ok/index.html'), 'utf8');
  const category = fs.readFileSync(path.join(r.dist, 'zeikin/index.html'), 'utf8');
  const about = fs.readFileSync(path.join(r.dist, 'about/index.html'), 'utf8');
  assertCampaignBelowH1(home, 'home');
  assertCampaignBelowH1(article, 'article');
  assertCampaignBelowH1(category, 'category');

  for (const html of [home, category]) {
    const hrefs = amazonHrefs(html);
    assert.equal(hrefs.length, 5, hrefs.join('\n'));
    const urls = hrefs.map((href) => new URL(href));
    for (const u of urls) {
      assert.equal(u.protocol, 'https:');
      assert.equal(u.hostname, 'www.amazon.co.jp');
      assert.equal(u.searchParams.get('tag'), 'kakeinoseido-22');
    }
    const plus = urls.find((u) => u.pathname.includes('/kindle-dbs/hz/subscribe/ku/ref=abptr_tw_s_ajpk_jp_kuhve_BFCM26_11201207'));
    const off = urls.find((u) => u.searchParams.get('node') === '224494087051');
    const point = urls.find((u) => u.searchParams.get('node') === '224493902051');
    const audible = urls.find((u) => u.pathname === '/hz/audible/mlp');
    const music = urls.find((u) => u.pathname === '/music/unlimited');
    assert.ok(plus, 'Kindle+ のURLがない');
    assert.equal([...plus.searchParams.keys()].join(','), 'tag');
    assert.ok(off, '80%OFF のURLがない');
    assert.equal(off.searchParams.get('_encoding'), 'UTF8');
    assert.ok(point, '50%ポイントのURLがない');
    assert.equal(point.searchParams.get('_encoding'), 'UTF8');
    assert.ok(audible, 'Audible のURLがない');
    assert.equal([...audible.searchParams.keys()].join(','), 'tag');
    assert.ok(music, 'Music Unlimited のURLがない');
    assert.equal([...music.searchParams.keys()].join(','), 'tag');
    assert.match(html, /Kindle\+（旧Kindle Unlimited）/);
    assert.match(html, /最初の3か月/);
    assert.match(html, /最大80%OFF/);
    assert.match(html, /50%ポイント還元/);
    assert.match(html, /Audibleプレミアムプラン/);
    assert.match(html, /月額/);
    assert.match(html, /Amazon Music Unlimited/);
    assert.match(html, /campaign__offer-num campaign__nowrap">99</);
    assert.match(html, /campaign__offer-num campaign__nowrap">0</);
    assert.match(html, /2026年12月7日（月）/);
    assert.match(html, /2026年12月23日（水）/);
    assert.match(html, /2027年1月11日（月）/);
    assert.match(html, /23:59まで/);
    assert.match(html, /class="campaign__head"/);
    assert.match(html, /class="campaign__kicker">広告</);
    assert.match(html, /class="campaign__link"/);
    assert.match(html, /ご注意/);
    assert.match(html, /通常月額980円/);
    assert.match(html, /月額1,500円/);
    assert.match(html, /月額1,180円/);
    assert.match(html, /月額1,080円/);
    assert.match(html, /500円分のAmazonギフトカード/);
    assert.match(html, /30日間の無料体験とは併用できません/);
    assert.match(html, /新規会員登録のみ/);
    assert.match(html, /自動更新/);
    assert.match(html, /ログイン後の登録画面により異なります/);
    assert.match(html, /個別の書籍の価格は掲載していません/);
    assert.match(html, new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.doesNotMatch(html, /誰でも99円/);
    assert.match(html, /target="_blank"/);
    assert.match(html, /rel="sponsored noopener noreferrer"/);
    assert.match(html, new RegExp(`data-hide-after="${KINDLE_END_MS}"`));
    assert.match(html, new RegExp(`data-hide-after="${AUDIBLE_END_MS}"`));
    assert.match(html, new RegExp(`data-campaign-root data-campaign-id="music-unlimited-3months" data-hide-after="${MUSIC_END_MS}"`));
    assert.match(html, /Date\.now\(\)/);
    assert.doesNotMatch(html, /class="buy"[^>]*amazon\.co\.jp|amazon\.co\.jp[^"]*class="buy"/);
    for (const block of campaignRoots(html)) {
      assert.doesNotMatch(block, /class="af-card|class="buy"/);
      assert.doesNotMatch(block, /誰でも/);
      assert.doesNotMatch(block, /必ず/);
    }
    assertDistributedCampaignSlots(html, 'live list');
  }
  assert.ok(amazonHrefs(article).length >= 1, 'article: キャンペーンが1件もない');
  assert.ok(amazonHrefs(article).length <= 5);
  for (const href of amazonHrefs(article)) {
    const u = new URL(href);
    assert.equal(u.searchParams.get('tag'), 'kakeinoseido-22');
  }
  assertDistributedCampaignSlots(article, 'live article');
  assert.match(article, /class="campaign__head"/);
  assert.match(article, /アソシエイトとして/);

  assert.match(article, /この記事には広告（アフィリエイトリンク）が含まれます/);
  assert.doesNotMatch(article, /広告リンクはありません/);
  assert.match(about, new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(about, /amazon\.co\.jp/);
  assert.doesNotMatch(about, /<!--\s*amazon-disclosure\s*-->/);
  assert.doesNotMatch(about, /<aside class="campaign\b/);
  const gone = fs.readFileSync(path.join(r.dist, '404.html'), 'utf8');
  assert.match(gone, /アソシエイトとして/);
  assert.doesNotMatch(gone, /<aside class="campaign\b/);
  assert.doesNotMatch(gone, /amazon\.co\.jp/);
});

test('終了日時ちょうどはその件を表示し、1ミリ秒後はその件だけ消える', () => {
  const atKindleEnd = buildCampaignCase('at-kindle-end', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: KINDLE_END,
  });
  assert.equal(atKindleEnd.code, 0, atKindleEnd.stderr);
  const atEndHtml = fs.readFileSync(path.join(atKindleEnd.dist, 'index.html'), 'utf8');
  assert.equal(campaignNames(atEndHtml).length, 5);
  assert.match(atEndHtml, /Kindle\+（旧Kindle Unlimited）/);

  const plus1 = buildCampaignCase('kindle-plus-1ms', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-07T23:59:59.001+09:00',
  });
  assert.equal(plus1.code, 0, plus1.stderr);
  const plusHtml = fs.readFileSync(path.join(plus1.dist, 'index.html'), 'utf8');
  const names = campaignNames(plusHtml);
  assert.deepEqual(names, [
    'Audibleプレミアムプラン',
    'Amazon Music Unlimited',
  ]);
  assert.match(plusHtml, /アソシエイトとして/);
  assert.doesNotMatch(plusHtml, /Kindle/);

  const atMusicEnd = buildCampaignCase('at-music-end', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: MUSIC_END,
  });
  assert.equal(atMusicEnd.code, 0, atMusicEnd.stderr);
  const musicEndHtml = fs.readFileSync(path.join(atMusicEnd.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(musicEndHtml), ['Amazon Music Unlimited']);
  assert.match(musicEndHtml, /tag=kakeinoseido-22/);

  const afterMusic = buildCampaignCase('music-plus-1ms', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2027-01-11T23:59:59.001+09:00',
  });
  assert.equal(afterMusic.code, 0, afterMusic.stderr);
  for (const f of htmlFiles(afterMusic.dist)) assertNoAmazon(fs.readFileSync(f, 'utf8'), f);
});

test('インプレス第2弾と紙書籍クリスマスポイントフェアは開始前に出さず、終了ちょうどは出し、1ミリ秒後は消す', () => {
  const beforeImpress = buildCampaignCase('before-impress', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-20T23:59:59+09:00',
  });
  assert.equal(beforeImpress.code, 0, beforeImpress.stderr);
  const beforeHtml = fs.readFileSync(path.join(beforeImpress.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(beforeHtml), [
    'Audibleプレミアムプラン',
    'Amazon Music Unlimited',
    '紙書籍クリスマスポイントフェア',
  ]);
  assert.doesNotMatch(beforeHtml, /インプレスグループ年末年始大感謝祭/);
  assert.match(beforeHtml, /最大50%還元/);
  assert.match(beforeHtml, /Kindle本は対象外/);
  assert.match(beforeHtml, /在庫がなくなり次第終了/);
  assert.match(beforeHtml, /2026年12月24日（木）/);

  const atImpressStart = buildCampaignCase('at-impress-start', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-21T00:00:00+09:00',
  });
  assert.equal(atImpressStart.code, 0, atImpressStart.stderr);
  const startHtml = fs.readFileSync(path.join(atImpressStart.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(startHtml), [
    'Audibleプレミアムプラン',
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '紙書籍クリスマスポイントフェア',
  ]);
  const startUrls = amazonHrefs(startHtml).map((href) => new URL(href));
  const impress = startUrls.find((u) => u.searchParams.get('node') === '223982038051');
  const books = startUrls.find((u) => u.searchParams.get('node') === '224781739051');
  assert.ok(impress, 'インプレス第2弾のURLがない');
  assert.equal(impress.searchParams.get('tag'), 'kakeinoseido-22');
  assert.equal(impress.hostname, 'www.amazon.co.jp');
  assert.ok(books, '紙書籍クリスマスポイントフェアのURLがない');
  assert.equal(books.searchParams.get('tag'), 'kakeinoseido-22');
  assert.equal(books.hostname, 'www.amazon.co.jp');
  assert.match(startHtml, /campaign__offer-num campaign__nowrap">499</);
  assert.match(startHtml, /円均一/);
  assert.match(startHtml, /公式ページ掲載タイトルのみ/);
  assert.match(startHtml, /公式ページに記載のタイトルのみ/);
  assert.match(startHtml, /2026年12月27日（日）/);
  assert.match(startHtml, /aria-label="2026年12月27日（日）23:59まで"/);
  assert.match(startHtml, /aria-label="2026年12月24日（木）23:59まで"/);
  assert.match(startHtml, new RegExp(`data-hide-after="${IMPRESS_END_MS}"`));
  assert.match(startHtml, new RegExp(`data-hide-after="${BOOKS_XMAS_END_MS}"`));
  assert.match(startHtml, /Date\.now\(\)/);

  const atBooksEnd = buildCampaignCase('at-books-xmas-end', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: BOOKS_XMAS_END,
  });
  assert.equal(atBooksEnd.code, 0, atBooksEnd.stderr);
  const booksEndHtml = fs.readFileSync(path.join(atBooksEnd.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(booksEndHtml), [
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '紙書籍クリスマスポイントフェア',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
  ]);

  const afterBooks = buildCampaignCase('books-xmas-plus-1ms', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-24T23:59:59.001+09:00',
  });
  assert.equal(afterBooks.code, 0, afterBooks.stderr);
  const afterBooksHtml = fs.readFileSync(path.join(afterBooks.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(afterBooksHtml), [
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
  ]);
  assert.doesNotMatch(afterBooksHtml, /紙書籍クリスマスポイントフェア/);
  assert.doesNotMatch(afterBooksHtml, /カドカワ祭ニューイヤー2027 第1弾/);
  assert.doesNotMatch(afterBooksHtml, new RegExp(`data-hide-after="${BOOKS_XMAS_END_MS}"`));
  assert.match(afterBooksHtml, /tag=kakeinoseido-22/);

  const atImpressEnd = buildCampaignCase('at-impress-end', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: IMPRESS_END,
  });
  assert.equal(atImpressEnd.code, 0, atImpressEnd.stderr);
  const impressEndHtml = fs.readFileSync(path.join(atImpressEnd.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(impressEndHtml), [
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
    'カドカワ祭ニューイヤー2027 第1弾',
  ]);
  assert.match(impressEndHtml, /公式ページ掲載タイトルのみ/);

  const afterImpress = buildCampaignCase('impress-plus-1ms', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-27T23:59:59.001+09:00',
  });
  assert.equal(afterImpress.code, 0, afterImpress.stderr);
  const afterImpressHtml = fs.readFileSync(path.join(afterImpress.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(afterImpressHtml), [
    'Amazon Music Unlimited',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
    'カドカワ祭ニューイヤー2027 第1弾',
  ]);
  assert.doesNotMatch(afterImpressHtml, /インプレスグループ年末年始大感謝祭/);
  assert.doesNotMatch(afterImpressHtml, /第3弾/);
  assert.doesNotMatch(afterImpressHtml, /node=223982039051/);
  assert.doesNotMatch(afterImpressHtml, new RegExp(`data-hide-after="${IMPRESS_END_MS}"`));
  assert.doesNotMatch(afterImpressHtml, new RegExp(`data-hide-after="${IMPRESS_199_END_MS}"`));
  assert.match(afterImpressHtml, /アソシエイトとして/);
});

test('インプレス第3弾は開始前に出さず、終了ちょうどは出し、1ミリ秒後は消す', () => {
  const beforeImpress199 = buildCampaignCase('before-impress-199', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-27T23:59:59+09:00',
  });
  assert.equal(beforeImpress199.code, 0, beforeImpress199.stderr);
  const beforeHtml = fs.readFileSync(path.join(beforeImpress199.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(beforeHtml), [
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
    'カドカワ祭ニューイヤー2027 第1弾',
  ]);
  assert.doesNotMatch(beforeHtml, /インプレスグループ年末年始大感謝祭 第3弾/);
  assert.doesNotMatch(beforeHtml, /node=223982039051/);
  assert.doesNotMatch(beforeHtml, new RegExp(`data-hide-after="${IMPRESS_199_END_MS}"`));

  const atImpress199Start = buildCampaignCase('at-impress-199-start', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-28T00:00:00+09:00',
  });
  assert.equal(atImpress199Start.code, 0, atImpress199Start.stderr);
  const startHtml = fs.readFileSync(path.join(atImpress199Start.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(startHtml), [
    'Amazon Music Unlimited',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
    'カドカワ祭ニューイヤー2027 第1弾',
    'インプレスグループ年末年始大感謝祭 第3弾',
  ]);
  const startUrls = amazonHrefs(startHtml).map((href) => new URL(href));
  const impress199 = startUrls.find((u) => u.searchParams.get('node') === '223982039051');
  assert.ok(impress199, 'インプレス第3弾のURLがない');
  assert.equal(impress199.searchParams.get('tag'), 'kakeinoseido-22');
  assert.equal(impress199.searchParams.get('_encoding'), 'UTF8');
  assert.equal(impress199.hostname, 'www.amazon.co.jp');
  assert.match(startHtml, /https:\/\/www\.amazon\.co\.jp\/b\?_encoding=UTF8&amp;node=223982039051&amp;tag=kakeinoseido-22/);
  assert.match(startHtml, /campaign__offer-num campaign__nowrap">199</);
  assert.match(startHtml, /円均一/);
  assert.match(startHtml, /公式ページ掲載タイトルのみ/);
  assert.match(startHtml, /2026年12月14日時点のKindle価格基準/);
  assert.match(startHtml, /対象商品は公式ページに記載のタイトルのみ/);
  assert.match(startHtml, /2026年12月14日（月）時点のKindleストア価格が基準/);
  assert.match(startHtml, /2027年1月3日（日）/);
  assert.match(startHtml, /aria-label="2027年1月3日（日）23:59まで"/);
  assert.match(startHtml, new RegExp(`data-hide-after="${IMPRESS_199_END_MS}"`));
  assert.match(startHtml, /Date\.now\(\)/);
  assert.match(startHtml, new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(startHtml, /インプレスグループ年末年始大感謝祭 第2弾/);
  assert.doesNotMatch(startHtml, /node=223982038051/);
  assert.doesNotMatch(startHtml, /499円均一/);
  assert.doesNotMatch(startHtml, /￥/);
  assertDistributedCampaignSlots(startHtml, 'impress 199 start');

  const atImpress199End = buildCampaignCase('at-impress-199-end', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: IMPRESS_199_END,
  });
  assert.equal(atImpress199End.code, 0, atImpress199End.stderr);
  const impress199EndHtml = fs.readFileSync(path.join(atImpress199End.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(impress199EndHtml), [
    'Amazon Music Unlimited',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
    'カドカワ祭ニューイヤー2027 第1弾',
    'インプレスグループ年末年始大感謝祭 第3弾',
  ]);
  assert.match(impress199EndHtml, /campaign__offer-num campaign__nowrap">199</);
  assert.match(impress199EndHtml, new RegExp(`data-hide-after="${IMPRESS_199_END_MS}"`));

  const afterImpress199 = buildCampaignCase('impress-199-plus-1ms', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2027-01-03T23:59:59.001+09:00',
  });
  assert.equal(afterImpress199.code, 0, afterImpress199.stderr);
  const afterImpress199Html = fs.readFileSync(path.join(afterImpress199.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(afterImpress199Html), [
    'Amazon Music Unlimited',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
    'カドカワ祭ニューイヤー2027 第1弾',
  ]);
  assert.doesNotMatch(afterImpress199Html, /インプレスグループ年末年始大感謝祭 第3弾/);
  assert.doesNotMatch(afterImpress199Html, /node=223982039051/);
  assert.doesNotMatch(afterImpress199Html, new RegExp(`data-hide-after="${IMPRESS_199_END_MS}"`));
  assert.match(afterImpress199Html, /アソシエイトとして/);
});

test('集英社ダッシュエックス文庫キャンペーンは開始前に出さず、終了ちょうどは出し、1ミリ秒後は消す', () => {
  const beforeDashx = buildCampaignCase('before-dashx', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-21T23:59:59+09:00',
  });
  assert.equal(beforeDashx.code, 0, beforeDashx.stderr);
  const beforeHtml = fs.readFileSync(path.join(beforeDashx.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(beforeHtml), [
    'Audibleプレミアムプラン',
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '紙書籍クリスマスポイントフェア',
  ]);
  assert.doesNotMatch(beforeHtml, /集英社ダッシュエックス文庫創刊12周年記念キャンペーン/);
  assert.doesNotMatch(beforeHtml, /node=224657415051/);

  const atDashxStart = buildCampaignCase('at-dashx-start', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-22T00:00:00+09:00',
  });
  assert.equal(atDashxStart.code, 0, atDashxStart.stderr);
  const startHtml = fs.readFileSync(path.join(atDashxStart.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(startHtml), [
    'Audibleプレミアムプラン',
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '紙書籍クリスマスポイントフェア',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
  ]);
  const startUrls = amazonHrefs(startHtml).map((href) => new URL(href));
  const dashx = startUrls.find((u) => u.searchParams.get('node') === '224657415051');
  assert.ok(dashx, 'ダッシュエックス文庫キャンペーンのURLがない');
  assert.equal(dashx.searchParams.get('tag'), 'kakeinoseido-22');
  assert.equal(dashx.hostname, 'www.amazon.co.jp');
  assert.match(startHtml, /https:\/\/www\.amazon\.co\.jp\/b\?node=224657415051&amp;tag=kakeinoseido-22/);
  assert.match(startHtml, /最大70%OFF/);
  assert.match(startHtml, /公式ページ掲載タイトルのみ/);
  assert.match(startHtml, /2026年12月8日時点のKindle価格基準/);
  assert.match(startHtml, /公式ページに記載のタイトルのみ/);
  assert.match(startHtml, /2026年12月8日（火）時点のKindleストア価格が基準/);
  assert.match(startHtml, /2027年1月4日（月）/);
  assert.match(startHtml, /aria-label="2027年1月4日（月）23:59まで"/);
  assert.match(startHtml, new RegExp(`data-hide-after="${DASHX_END_MS}"`));
  assert.match(startHtml, /Date\.now\(\)/);
  assert.match(startHtml, new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(startHtml, /Kindle 価格/);
  assert.doesNotMatch(startHtml, /￥/);

  const atDashxEnd = buildCampaignCase('at-dashx-end', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: DASHX_END,
  });
  assert.equal(atDashxEnd.code, 0, atDashxEnd.stderr);
  const dashxEndHtml = fs.readFileSync(path.join(atDashxEnd.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(dashxEndHtml), [
    'Amazon Music Unlimited',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
    'カドカワ祭ニューイヤー2027 第1弾',
  ]);
  assert.match(dashxEndHtml, /最大70%OFF/);
  assert.match(dashxEndHtml, new RegExp(`data-hide-after="${DASHX_END_MS}"`));

  const afterDashx = buildCampaignCase('dashx-plus-1ms', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2027-01-04T23:59:59.001+09:00',
  });
  assert.equal(afterDashx.code, 0, afterDashx.stderr);
  const afterDashxHtml = fs.readFileSync(path.join(afterDashx.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(afterDashxHtml), [
    'Amazon Music Unlimited',
    'カドカワ祭ニューイヤー2027 第1弾',
  ]);
  assert.doesNotMatch(afterDashxHtml, /集英社ダッシュエックス文庫創刊12周年記念キャンペーン/);
  assert.doesNotMatch(afterDashxHtml, /node=224657415051/);
  assert.doesNotMatch(afterDashxHtml, new RegExp(`data-hide-after="${DASHX_END_MS}"`));
  assert.match(afterDashxHtml, /アソシエイトとして/);
});

test('カドカワ祭ニューイヤー2027 第1弾は開始前に出さず、終了ちょうどは出し、1ミリ秒後は消す', () => {
  const beforeKadokawa = buildCampaignCase('before-kadokawa', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-24T23:59:59+09:00',
  });
  assert.equal(beforeKadokawa.code, 0, beforeKadokawa.stderr);
  const beforeHtml = fs.readFileSync(path.join(beforeKadokawa.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(beforeHtml), [
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '紙書籍クリスマスポイントフェア',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
  ]);
  assert.doesNotMatch(beforeHtml, /カドカワ祭ニューイヤー2027 第1弾/);
  assert.doesNotMatch(beforeHtml, /node=223981656051/);

  const atKadokawaStart = buildCampaignCase('at-kadokawa-start', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-25T00:00:00+09:00',
  });
  assert.equal(atKadokawaStart.code, 0, atKadokawaStart.stderr);
  const startHtml = fs.readFileSync(path.join(atKadokawaStart.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(startHtml), [
    'Amazon Music Unlimited',
    'インプレスグループ年末年始大感謝祭 第2弾',
    '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
    'カドカワ祭ニューイヤー2027 第1弾',
  ]);
  const startUrls = amazonHrefs(startHtml).map((href) => new URL(href));
  const kadokawa = startUrls.find((u) => u.searchParams.get('node') === '223981656051');
  assert.ok(kadokawa, 'カドカワ祭ニューイヤー2027 第1弾のURLがない');
  assert.equal(kadokawa.searchParams.get('tag'), 'kakeinoseido-22');
  assert.equal(kadokawa.searchParams.get('_encoding'), 'UTF8');
  assert.equal(kadokawa.hostname, 'www.amazon.co.jp');
  assert.match(startHtml, /https:\/\/www\.amazon\.co\.jp\/b\?_encoding=UTF8&amp;node=223981656051&amp;tag=kakeinoseido-22/);
  assert.match(startHtml, /対象Kindle本セール/);
  assert.match(startHtml, /公式ページ掲載タイトルのみ/);
  assert.match(startHtml, /2026年12月11日時点のKindle価格基準/);
  assert.match(startHtml, /対象商品は公式ページに記載のタイトルのみ/);
  assert.match(startHtml, /2026年12月11日（金）時点のKindleストア価格が基準/);
  assert.match(startHtml, /2027年1月7日（木）/);
  assert.match(startHtml, /aria-label="2027年1月7日（木）23:59まで"/);
  assert.match(startHtml, new RegExp(`data-hide-after="${KADOKAWA_END_MS}"`));
  assert.match(startHtml, /Date\.now\(\)/);
  assert.match(startHtml, new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(startHtml, /最大80%OFF/);
  assert.doesNotMatch(startHtml, /最大80％割引/);
  assert.doesNotMatch(startHtml, /￥/);
  assertDistributedCampaignSlots(startHtml, 'kadokawa start');

  const atKadokawaEnd = buildCampaignCase('at-kadokawa-end', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: KADOKAWA_END,
  });
  assert.equal(atKadokawaEnd.code, 0, atKadokawaEnd.stderr);
  const kadokawaEndHtml = fs.readFileSync(path.join(atKadokawaEnd.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(kadokawaEndHtml), [
    'Amazon Music Unlimited',
    'カドカワ祭ニューイヤー2027 第1弾',
  ]);
  assert.match(kadokawaEndHtml, /対象Kindle本セール/);
  assert.match(kadokawaEndHtml, new RegExp(`data-hide-after="${KADOKAWA_END_MS}"`));

  const afterKadokawa = buildCampaignCase('kadokawa-plus-1ms', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2027-01-07T23:59:59.001+09:00',
  });
  assert.equal(afterKadokawa.code, 0, afterKadokawa.stderr);
  const afterKadokawaHtml = fs.readFileSync(path.join(afterKadokawa.dist, 'index.html'), 'utf8');
  assert.deepEqual(campaignNames(afterKadokawaHtml), ['Amazon Music Unlimited']);
  assert.doesNotMatch(afterKadokawaHtml, /カドカワ祭ニューイヤー2027 第1弾/);
  assert.doesNotMatch(afterKadokawaHtml, /node=223981656051/);
  assert.doesNotMatch(afterKadokawaHtml, new RegExp(`data-hide-after="${KADOKAWA_END_MS}"`));
  assert.match(afterKadokawaHtml, /アソシエイトとして/);
});

test('件ごとに期限が切れる。12月8日はAudibleとMusic、12月24日は紙書籍とインプレス第2弾とダッシュエックスとMusic、12月25日はインプレス第2弾とダッシュエックスとカドカワとMusic、12月28日はインプレス第3弾とダッシュエックスとカドカワとMusic、2027年1月12日は出さない', () => {
  const cases = [
    {
      name: 'dec-8',
      now: '2026-12-08T00:00:00+09:00',
      names: [
        'Audibleプレミアムプラン',
        'Amazon Music Unlimited',
      ],
      hideAfter: [AUDIBLE_END_MS, MUSIC_END_MS],
      forbidKindle: true,
    },
    {
      name: 'dec-24',
      now: '2026-12-24T00:00:00+09:00',
      names: [
        'Amazon Music Unlimited',
        'インプレスグループ年末年始大感謝祭 第2弾',
        '紙書籍クリスマスポイントフェア',
        '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
      ],
      hideAfter: [MUSIC_END_MS, IMPRESS_END_MS, BOOKS_XMAS_END_MS, DASHX_END_MS],
      forbidKindle: false,
    },
    {
      name: 'dec-25',
      now: '2026-12-25T00:00:00+09:00',
      names: [
        'Amazon Music Unlimited',
        'インプレスグループ年末年始大感謝祭 第2弾',
        '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
        'カドカワ祭ニューイヤー2027 第1弾',
      ],
      hideAfter: [MUSIC_END_MS, IMPRESS_END_MS, DASHX_END_MS, KADOKAWA_END_MS],
      forbidKindle: true,
    },
    {
      name: 'dec-28',
      now: '2026-12-28T00:00:00+09:00',
      names: [
        'Amazon Music Unlimited',
        '集英社ダッシュエックス文庫創刊12周年記念キャンペーン',
        'カドカワ祭ニューイヤー2027 第1弾',
        'インプレスグループ年末年始大感謝祭 第3弾',
      ],
      hideAfter: [MUSIC_END_MS, DASHX_END_MS, KADOKAWA_END_MS, IMPRESS_199_END_MS],
      forbidKindle: true,
    },
  ];
  for (const c of cases) {
    const r = buildCampaignCase(c.name, { enabled: true, trackingId: 'kakeinoseido-22' }, { KAKEI_NOW: c.now });
    assert.equal(r.code, 0, r.stderr);
    const home = fs.readFileSync(path.join(r.dist, 'index.html'), 'utf8');
    const article = fs.readFileSync(path.join(r.dist, 'zeikin/seido-ok/index.html'), 'utf8');
    assert.deepEqual(campaignNames(home), c.names, c.name);
    assertDistributedCampaignSlots(home, c.name);
    const articleNames = campaignNames(article);
    assert.ok(articleNames.length >= 1, `${c.name}: 記事にキャンペーンがない`);
    for (const name of articleNames) assert.ok(c.names.includes(name), `${c.name}: ${name}`);
    assertNoConsecutivePromos(article, `${c.name} article`);
    for (const html of [home, article]) {
      if (c.forbidKindle) {
        assert.doesNotMatch(html, /Kindle\+（旧Kindle Unlimited）/, c.name);
        assert.doesNotMatch(html, /Kindle本ブラックフライデーセール/, c.name);
        assert.doesNotMatch(html, /Kindle本 50%ポイント還元/, c.name);
        assert.doesNotMatch(html, /node=224494087051/, c.name);
        assert.doesNotMatch(html, /node=224493902051/, c.name);
      }
      assert.match(html, /アソシエイトとして/, c.name);
      if (campaignNames(html).includes('Amazon Music Unlimited')) {
        assert.match(html, new RegExp(`data-campaign-root data-campaign-id="music-unlimited-3months" data-hide-after="${MUSIC_END_MS}"`), c.name);
      }
      if (html === home) {
        for (const ms of c.hideAfter) {
          assert.match(html, new RegExp(`data-hide-after="${ms}"`), `${c.name} ${ms}`);
        }
      }
      if (!c.hideAfter.includes(KINDLE_END_MS)) {
        assert.doesNotMatch(html, new RegExp(`data-hide-after="${KINDLE_END_MS}"`), c.name);
      }
      if (!c.hideAfter.includes(BOOKS_XMAS_END_MS)) {
        assert.doesNotMatch(html, new RegExp(`data-hide-after="${BOOKS_XMAS_END_MS}"`), c.name);
      }
      if (!c.hideAfter.includes(IMPRESS_END_MS)) {
        assert.doesNotMatch(html, new RegExp(`data-hide-after="${IMPRESS_END_MS}"`), c.name);
      }
      if (!c.hideAfter.includes(DASHX_END_MS)) {
        assert.doesNotMatch(html, new RegExp(`data-hide-after="${DASHX_END_MS}"`), c.name);
      }
      if (!c.hideAfter.includes(KADOKAWA_END_MS)) {
        assert.doesNotMatch(html, new RegExp(`data-hide-after="${KADOKAWA_END_MS}"`), c.name);
      }
      if (!c.hideAfter.includes(IMPRESS_199_END_MS)) {
        assert.doesNotMatch(html, new RegExp(`data-hide-after="${IMPRESS_199_END_MS}"`), c.name);
      }
      if (c.name === 'dec-28') {
        assert.doesNotMatch(html, /インプレスグループ年末年始大感謝祭 第2弾/, c.name);
        assert.doesNotMatch(html, /node=223982038051/, c.name);
      }
    }
  }

  const gone = buildCampaignCase('jan-12', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2027-01-12T00:00:00+09:00',
  });
  assert.equal(gone.code, 0, gone.stderr);
  for (const f of htmlFiles(gone.dist)) assertNoAmazon(fs.readFileSync(f, 'utf8'), f);
});

test('どのキャンペーンも始まる前は出さない', () => {
  const r = buildCampaignCase('before', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-11-17T09:59:59+09:00',
  });
  assert.equal(r.code, 0, r.stderr);
  for (const f of htmlFiles(r.dist)) assertNoAmazon(fs.readFileSync(f, 'utf8'), f);
});

test('閲覧中に終了日時を過ぎると、クライアント側スクリプトが枠と開示を消す', () => {
  class El {
    constructor(attrs, kids = []) {
      this.attrs = { ...attrs };
      this.kids = kids;
      this.removed = false;
    }
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    }
    querySelector(sel) {
      return walk(this).find((el) => !el.removed && matches(el, sel)) || null;
    }
    remove() {
      this.removed = true;
    }
  }
  const matches = (el, sel) => el.getAttribute(sel.slice(1, -1)) != null;
  const walk = (el) => el.kids.flatMap((kid) => [kid, ...walk(kid)]);
  const itemEarly = new El({ 'data-campaign-item': '', 'data-hide-after': '1000' });
  const itemLate = new El({ 'data-campaign-item': '', 'data-hide-after': '2000' });
  const root = new El({ 'data-campaign-root': '', 'data-hide-after': '2000' }, [itemEarly, itemLate]);
  const footer = new El({ 'data-amazon-disclosure': '', 'data-hide-after': '2000' });
  const document = {
    querySelectorAll(sel) {
      return [root, footer, ...walk(root), ...walk(footer)].filter((el) => !el.removed && matches(el, sel));
    },
  };
  const run = (now) => vm.runInNewContext(campaignHideScript(), { document, Date: { now: () => now } });

  run(1000);
  assert.equal(itemEarly.removed, false);
  assert.equal(footer.removed, false);
  run(1001);
  assert.equal(itemEarly.removed, true);
  assert.equal(itemLate.removed, false);
  assert.equal(root.removed, false);
  assert.equal(footer.removed, false);
  run(2001);
  assert.equal(itemLate.removed, true);
  assert.equal(footer.removed, true);
  assert.equal(root.removed, true);
});

test('本番コンテンツは trackingId kakeinoseido-22 で、期限内なら5件と開示が出る', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(SITE, 'content/campaigns.json'), 'utf8'));
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.trackingId, 'kakeinoseido-22');
  assert.equal(cfg.campaigns.length, 10);
  assert.equal(cfg.campaigns.filter((c) => c.endsAt === KINDLE_END).length, 3);
  assert.equal(cfg.campaigns.find((c) => c.id === 'audible-premium-99').endsAt, AUDIBLE_END);
  assert.equal(cfg.campaigns.find((c) => c.id === 'music-unlimited-3months').endsAt, MUSIC_END);
  assert.equal(cfg.campaigns.find((c) => c.id === 'impress-yearend-499').startsAt, '2026-12-21T00:00:00+09:00');
  assert.equal(cfg.campaigns.find((c) => c.id === 'impress-yearend-499').endsAt, IMPRESS_END);
  assert.equal(cfg.campaigns.find((c) => c.id === 'books-christmas-50point').startsAt, '2026-12-11T00:00:00+09:00');
  assert.equal(cfg.campaigns.find((c) => c.id === 'books-christmas-50point').endsAt, BOOKS_XMAS_END);
  assert.equal(cfg.campaigns.find((c) => c.id === 'shueisha-dashx-12th-70off').startsAt, '2026-12-22T00:00:00+09:00');
  assert.equal(cfg.campaigns.find((c) => c.id === 'shueisha-dashx-12th-70off').endsAt, DASHX_END);
  assert.equal(cfg.campaigns.find((c) => c.id === 'shueisha-dashx-12th-70off').url, 'https://www.amazon.co.jp/b?node=224657415051');
  assert.equal(cfg.campaigns.find((c) => c.id === 'kadokawa-newyear-2027-p1').startsAt, '2026-12-25T00:00:00+09:00');
  assert.equal(cfg.campaigns.find((c) => c.id === 'kadokawa-newyear-2027-p1').endsAt, KADOKAWA_END);
  assert.equal(cfg.campaigns.find((c) => c.id === 'kadokawa-newyear-2027-p1').url, 'https://www.amazon.co.jp/b?_encoding=UTF8&node=223981656051');
  assert.equal(cfg.campaigns.find((c) => c.id === 'kadokawa-newyear-2027-p1').offer.headline, '対象Kindle本セール');
  assert.equal(cfg.campaigns.find((c) => c.id === 'impress-yearend-199').startsAt, '2026-12-28T00:00:00+09:00');
  assert.equal(cfg.campaigns.find((c) => c.id === 'impress-yearend-199').endsAt, IMPRESS_199_END);
  assert.equal(cfg.campaigns.find((c) => c.id === 'impress-yearend-199').url, 'https://www.amazon.co.jp/b?_encoding=UTF8&node=223982039051');
  assert.equal(cfg.campaigns.find((c) => c.id === 'impress-yearend-199').offer.amount, '199');
  assert.equal(cfg.campaigns.find((c) => c.id === 'impress-yearend-199').offer.unit, '円均一');
  const site = JSON.parse(fs.readFileSync(path.join(SITE, 'content/site.json'), 'utf8'));
  assert.doesNotMatch(site.affiliateDisclosure, /Amazonのアソシエイト/);

  const dist = path.join(SITE, 'test/.out/campaign-prod');
  fs.rmSync(dist, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(SITE, 'build.mjs')], {
    cwd: SITE,
    encoding: 'utf8',
    env: {
      ...process.env,
      KAKEI_TEST: '1',
      KAKEI_CONTENT: path.join(SITE, 'content'),
      KAKEI_DIST: dist,
      KAKEI_NOW: '2026-12-01T12:00:00+09:00',
    },
  });
  assert.equal(r.status, 0, r.stderr);
  const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  assertCampaignBelowH1(home, 'prod home');
  const hrefs = amazonHrefs(home);
  assert.equal(hrefs.length, 5);
  assert.deepEqual([...new Set(hrefs.map((href) => new URL(href).searchParams.get('tag')))], ['kakeinoseido-22']);
  assert.match(home, /2026年12月7日（月）/);
  assert.match(home, /2026年12月23日（水）/);
  assert.match(home, /2027年1月11日（月）/);
  assert.match(home, /23:59まで/);
  assert.match(home, /aria-label="2026年12月7日（月）23:59まで"/);
  assert.match(home, /aria-label="2026年12月23日（水）23:59まで"/);
  assert.match(home, /aria-label="2027年1月11日（月）23:59まで"/);
  assert.match(home, /ログイン後の登録画面により異なります/);
  assert.match(home, new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const about = fs.readFileSync(path.join(dist, 'about/index.html'), 'utf8');
  const privacy = fs.readFileSync(path.join(dist, 'privacy/index.html'), 'utf8');
  assert.match(about, /適格販売により収入を得ています/);
  assert.match(privacy, /適格販売により収入を得ています/);
  assert.doesNotMatch(about, /<!--\s*amazon-disclosure\s*-->/);
  const article = htmlFiles(dist).find((f) => f.includes(`${path.sep}zeikin${path.sep}`) && !f.endsWith(`${path.sep}zeikin${path.sep}index.html`));
  assert.ok(article, '記事HTMLがない');
  const articleHtml = fs.readFileSync(article, 'utf8');
  assertCampaignBelowH1(articleHtml, article);
  const main = articleHtml.slice(articleHtml.indexOf('<main'), articleHtml.indexOf('</main>'));
  const cards = main.match(/<aside class="af-card\b/g) || [];
  assert.ok(cards.length <= 3, `本文広告カードが3を超えている: ${cards.length} ${article}`);
  assert.ok((main.match(/<aside class="campaign\b/g) || []).length >= 1);
  assertDistributedCampaignSlots(home, 'prod home');
  assertNoConsecutivePromos(articleHtml, article);
  assert.doesNotMatch(home, /class="reading"/);

  const disclosureRe = new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const readingCases = [
    ['shisan/ideco-nenmatsu-chosei/index.html', 'iDeCo'],
    ['shisan/taishoku-shotoku/index.html', '退職所得'],
    ['zeikin/seimei-hokenryo-koujo/index.html', '生命保険料控除'],
    ['kyoikuhi/kuni-kyouiku-loan/index.html', '教育ローン'],
    ['sozoku/sozoku-houki-kigen/index.html', '相続放棄'],
  ];
  for (const [rel, keyword] of readingCases) {
    const html = fs.readFileSync(path.join(dist, rel), 'utf8');
    const h1 = html.search(/<h1[\s>]/);
    const start = html.indexOf('<aside class="reading"');
    assert.ok(start > h1, `${rel}: 次の一歩が h1 より前`);
    const block = html.slice(start, html.indexOf('</aside>', start));
    assert.match(block, /広告/, rel);
    assert.match(block, disclosureRe, rel);
    assert.doesNotMatch(block, /\d+円/, rel);
    const urls = amazonHrefs(block).map((href) => new URL(href));
    assert.equal(urls.length, 1, rel);
    assert.equal(urls[0].protocol, 'https:');
    assert.equal(urls[0].hostname, 'www.amazon.co.jp');
    assert.equal(urls[0].searchParams.get('tag'), 'kakeinoseido-22');
    assert.equal(urls[0].searchParams.get('i'), 'stripbooks');
    assert.equal(urls[0].searchParams.get('k'), keyword);
    assert.match(block, /rel="sponsored noopener noreferrer"/);
    assert.match(html, /期間限定の案内を出しているあいだは/);
    assert.ok(html.indexOf('<aside class="campaign') > html.search(/<h1[\s>]/), `${rel}: キャンペーンが h1 より前`);
    assert.ok(html.indexOf('<aside class="campaign') < start, `${rel}: キャンペーンが次の一歩より後だけにある`);
    assertNoConsecutivePromos(html, rel);
  }
  const seizen = fs.readFileSync(path.join(dist, 'sozoku/seizen-zouyo-7nen/index.html'), 'utf8');
  const seizenStart = seizen.indexOf('<aside class="reading"');
  assert.ok(seizenStart > seizen.search(/<h1[\s>]/));
  const seizenBlock = seizen.slice(seizenStart, seizen.indexOf('</aside>', seizenStart));
  assert.doesNotMatch(seizenBlock, /amazon\.co\.jp/);
  assert.doesNotMatch(seizenBlock, /アソシエイトとして/);
  assert.match(seizenBlock, /期間限定の案内を出しているあいだは/);
  const idecoMd = fs.readFileSync(path.join(SITE, 'content/articles/shisan-ideco-nenmatsu-chosei.md'), 'utf8');
  assert.doesNotMatch(idecoMd, /amazon\.co\.jp|アソシエイトとして/);
});

const READING_FIXTURE = {
  heading: '読み終えたあとの次の一歩',
  note: '個別の書籍の題名・著者・価格は載せていません。検索結果の並び、在庫、価格はリンク先の画面で確認してください。',
  paths: [
    {
      slug: 'zeikin/seido-ok',
      paragraphs: ['制度を確認したあとに、本で読み返す人もいます。'],
      mentionCampaign: true,
      links: [{ label: 'Amazonで「テスト」の本を探す', url: 'https://www.amazon.co.jp/s?k=test&i=stripbooks' }],
    },
  ],
};

test('reading-paths は enabled:false ならリンクも枠も出さない', () => {
  const r = buildCampaignCase('reading-off', { enabled: false, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-01T12:00:00+09:00',
  }, (content) => {
    fs.writeFileSync(path.join(content, 'reading-paths.json'), JSON.stringify(READING_FIXTURE));
  });
  assert.equal(r.code, 0, r.stderr);
  for (const f of htmlFiles(r.dist)) assertNoAmazon(fs.readFileSync(f, 'utf8'), f);
  const article = fs.readFileSync(path.join(r.dist, 'zeikin/seido-ok/index.html'), 'utf8');
  assert.doesNotMatch(article, /class="reading"/);
});

test('reading-paths は tag と開示を付け、h1 より下・キャンペーン枠の外に出す', () => {
  const r = buildCampaignCase('reading-on', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-01T12:00:00+09:00',
  }, (content) => {
    fs.writeFileSync(path.join(content, 'reading-paths.json'), JSON.stringify(READING_FIXTURE));
  });
  assert.equal(r.code, 0, r.stderr);
  const html = fs.readFileSync(path.join(r.dist, 'zeikin/seido-ok/index.html'), 'utf8');
  const h1 = html.search(/<h1[\s>]/);
  const start = html.indexOf('<aside class="reading"');
  assert.ok(start > h1);
  const block = html.slice(start, html.indexOf('</aside>', start));
  const urls = amazonHrefs(block).map((href) => new URL(href));
  assert.equal(urls.length, 1);
  assert.equal(urls[0].hostname, 'www.amazon.co.jp');
  assert.equal(urls[0].searchParams.get('tag'), 'kakeinoseido-22');
  assert.equal(urls[0].searchParams.get('k'), 'test');
  assert.equal(urls[0].searchParams.get('i'), 'stripbooks');
  assert.match(block, new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(block, /\d+円/);
  assert.ok((html.match(/<aside class="campaign\b/g) || []).length >= 1);
  assert.ok(amazonHrefs(html).length >= 2);
  assert.ok(html.indexOf('<aside class="campaign') < start, 'キャンペーンが次の一歩の直前に固まっていない');
  assertNoConsecutivePromos(html, 'reading-on article');
  const home = fs.readFileSync(path.join(r.dist, 'index.html'), 'utf8');
  assert.equal(amazonHrefs(home).length, 5);
  assert.doesNotMatch(home, /class="reading"/);
});

test('キャンペーンの表示用フィールドから title / detail の数字が欠けるとビルドが落ちる', () => {
  const r = buildCampaignCase('drop-digit', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-01T12:00:00+09:00',
  }, (content) => {
    const cfg = JSON.parse(fs.readFileSync(path.join(content, 'campaigns.json'), 'utf8'));
    const audible = cfg.campaigns.find((c) => c.id === 'audible-premium-99');
    audible.notes = audible.notes.replace('1,500円', '月額');
    fs.writeFileSync(path.join(content, 'campaigns.json'), JSON.stringify(cfg));
  });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /1,500/);
});

test('トップと記事でキャンペーン枠は連続せず、各枠が tag と期限で独立して消える', () => {
  const dist = path.join(SITE, 'test/.out/campaign-prod-slots');
  fs.rmSync(dist, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(SITE, 'build.mjs')], {
    cwd: SITE,
    encoding: 'utf8',
    env: {
      ...process.env,
      KAKEI_TEST: '1',
      KAKEI_CONTENT: path.join(SITE, 'content'),
      KAKEI_DIST: dist,
      KAKEI_NOW: '2026-12-22T12:00:00+09:00',
    },
  });
  assert.equal(r.status, 0, r.stderr);
  const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const article = fs.readFileSync(path.join(dist, 'zeikin/furusato-nozei-jogen/index.html'), 'utf8');
  const other = fs.readFileSync(path.join(dist, 'shisan/ideco-nenmatsu-chosei/index.html'), 'utf8');
  for (const [html, where] of [[home, 'home'], [article, 'furusato'], [other, 'ideco']]) {
    assertCampaignBelowH1(html, where);
    assertDistributedCampaignSlots(html, where);
    assert.equal(campaignNames(html).length, 5, where);
    for (const href of amazonHrefs(html)) {
      assert.equal(new URL(href).searchParams.get('tag'), 'kakeinoseido-22', href);
    }
  }
  assert.match(home, /home-cat__title/);
  const hide = campaignHideScript();
  assert.match(hide, /data-hide-after/);
  assert.match(hide, /data-campaign-root/);
});

test('案Cでは左右レール用のCSSを置かず、単カラムのままにする', () => {
  const css = fs.readFileSync(path.join(SITE, 'public/styles.css'), 'utf8');
  assert.doesNotMatch(css, /\.l-rail/);
  assert.doesNotMatch(css, /\.l-side/);
  assert.doesNotMatch(css, /\.af-rail/);
  assert.match(css, /\.hero-c/);
  assert.match(css, /\.calc/);
});

test('ふるさと納税の申込先は空欄ではなく、楽天のリンク切れ案内も残さない', () => {
  const dist = path.join(SITE, 'test/.out/campaign-prod-furusato');
  fs.rmSync(dist, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(SITE, 'build.mjs')], {
    cwd: SITE,
    encoding: 'utf8',
    env: {
      ...process.env,
      KAKEI_TEST: '1',
      KAKEI_CONTENT: path.join(SITE, 'content'),
      KAKEI_DIST: dist,
      KAKEI_NOW: '2026-12-22T12:00:00+09:00',
    },
  });
  assert.equal(r.status, 0, r.stderr);
  for (const slug of ['furusato-nozei-jogen', 'furusato-onestop', 'furusato-kakutei-shinkoku']) {
    const html = fs.readFileSync(path.join(dist, `zeikin/${slug}/index.html`), 'utf8');
    const start = html.indexOf('申込先の例（広告を含みます）</h2>');
    assert.ok(start !== -1, slug);
    const section = html.slice(start, html.indexOf('<h2', start + 1));
    assert.match(section, /class="af-card/, `${slug}: 申込先に広告カードがない`);
    assert.match(section, /p_id=54/, `${slug}: 楽天市場のASPリンクがない`);
    assert.doesNotMatch(html, /右の欄には楽天市場の例もあります/, slug);
    assert.match(section, /楽天市場の中に「楽天ふるさと納税」があります/, slug);
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    const cards = main.match(/<aside class="af-card\b/g) || [];
    assert.ok(cards.length <= 3, `${slug}: 本文広告が3を超えている`);
  }
  const links = JSON.parse(fs.readFileSync(path.join(SITE, 'content/links.json'), 'utf8'));
  assert.equal(links['rakuten-ichiba'].promotionId, 54);
  assert.ok(links['rakuten-ichiba'].url.includes('af.moshimo.com'));
  assert.equal(links['7748'], undefined);
  assert.equal(links['170'], undefined);
});

test('本番HTMLは ASP 発行リンクだけを使い、FP相談は遺族年金と退職所得だけに出す', () => {
  const dist = path.join(SITE, 'test/.out/plan-c-prod');
  fs.rmSync(dist, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(SITE, 'build.mjs')], {
    cwd: SITE,
    encoding: 'utf8',
    env: {
      ...process.env,
      KAKEI_TEST: '1',
      KAKEI_CONTENT: path.join(SITE, 'content'),
      KAKEI_DIST: dist,
      KAKEI_NOW: '2026-12-22T12:00:00+09:00',
    },
  });
  assert.equal(r.status, 0, r.stderr);
  const files = htmlFiles(dist);
  for (const f of files) {
    const html = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(html, /p_id=170\b/, f);
    assert.doesNotMatch(html, /p_id=7748\b/, f);
    assert.doesNotMatch(html, /ガーデン｜/, f);
    const h1 = html.search(/<h1[\s>]/);
    const ad = html.search(/class="(?:af-card|campaign|reading|pr-notice)\b/);
    if (h1 !== -1 && ad !== -1) assert.ok(ad > h1, `${f}: 広告・PRが h1 より前`);
    assertNoConsecutivePromos(html, f);
  }
  const izoku = fs.readFileSync(path.join(dist, 'nenkin/izoku-nenkin/index.html'), 'utf8');
  const taishoku = fs.readFileSync(path.join(dist, 'shisan/taishoku-shotoku/index.html'), 'utf8');
  const ideco = fs.readFileSync(path.join(dist, 'shisan/ideco-nenmatsu-chosei/index.html'), 'utf8');
  assert.match(izoku, /fp-madoguchi|p_id=5352|hoken-total-pro|p_id=1831/);
  assert.match(taishoku, /p_id=5352|p_id=1831/);
  assert.doesNotMatch(ideco, /p_id=5352/);
  assert.doesNotMatch(ideco, /p_id=1831/);
  const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  assert.match(home, /お得ポイント/);
  assert.match(home, /data-hide-after/);
  assert.match(home, /tag=kakeinoseido-22/);
  assert.match(home, /Amazonのアソシエイトとして、家計の制度ログは適格販売により収入を得ています。/);
});

test('reading-paths の url が www.amazon.co.jp 以外ならビルドが落ちる', () => {
  const bad = structuredClone(READING_FIXTURE);
  bad.paths[0].links[0].url = 'https://example.com/s?k=test';
  const r = buildCampaignCase('reading-bad-host', { enabled: true, trackingId: 'kakeinoseido-22' }, {
    KAKEI_NOW: '2026-12-01T12:00:00+09:00',
  }, (content) => {
    fs.writeFileSync(path.join(content, 'reading-paths.json'), JSON.stringify(bad));
  });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /www\.amazon\.co\.jp/);
});
