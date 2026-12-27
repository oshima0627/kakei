# HANDOFF

最終更新: **2026-12-28**

**このファイルだけ読めば再開できる**状態を保つこと。古くなった記述は消して書き直す。履歴は git log にある。

---

## 現在の状況

**記事は 32 本。** 作業ブランチは `cursor/impress-yearend-199-65e5`。PR は `main` 向けで、マージしない。

| | |
|---|---|
| サイト名 | 家計の制度ログ |
| 公開URL | **https://kakei.nexeed-lab.com/** |
| リポジトリ | github.com/oshima0627/kakei。`main` が本番 |
| デプロイ | **`main` への push で自動**（Cloudflare Workers Builds）。約1〜2分 |
| 記事 | **32 本**（`zeikin` 8 ／ `kyoikuhi` 9 ／ `nenkin` 4 ／ `shisan` 4 ／ `sozoku` 7） |
| 広告 | `affiliateEnabled` は `true`。もしも（media 687816）で発行した11本が `links.json` にある。寸法帳(689246)・ドッグフード(7748)・もしも経由の Amazon(170) は使わない |
| Amazon | アソシエイト直掲載。トラッキングID `kakeinoseido-22`。スイッチは `site/content/campaigns.json`。記事末の本の検索は `site/content/reading-paths.json` |
| 計測 | Cloudflare Web Analytics 稼働中 |
| UI | **案C**（家族のライフイベント別・即診断＆試算ガイド型）。ソフトスカイ `#F4F9FD` ／ スカイブルー `#0284C7` ／ コーラル `#EA580C` ／ ネイビー `#0C2340` |

**今日の JST は 2026-12-28。** `node build.mjs` は通る。インプレス第2弾は 2026-12-27 23:59:59 JST で終了済み。出るのは Amazon Music Unlimited、集英社ダッシュエックス文庫創刊12周年記念キャンペーン、カドカワ祭ニューイヤー2027 第1弾、インプレスグループ年末年始大感謝祭 第3弾の4件。

## 今回直したこと（2026-12-28）

`site/content/campaigns.json` に `impress-yearend-199` を追加した。既存9件はそのまま残している。第2弾（`impress-yearend-499`）は履歴として残し、2026-12-28 以降のビルドでは出さない。

- 公式ページ `https://www.amazon.co.jp/b?_encoding=UTF8&node=223982039051` を 2026-12-28 に取得して確認した。見出しは「インプレスグループ年末年始大感謝祭 第3弾」「199円均一 1/3まで」。期間は「2026年12月28日00時00分 ～ 2027年01月03日23時59分（日本時間）」。割引率は 2026年12月14日(月)時点のKindleストアでの価格を基準。対象商品は本ページに記載のタイトルのみ。
- URL の `tag=kakeinoseido-22` は `campaigns.mjs` が付ける。
- `site/test/guards.test.mjs` に、開始前（2026-12-27 23:59:59）は出さない・開始ちょうどは出す・終了ちょうどは出す・1ミリ秒後は消す検査を足した。2026-12-27 23:59:59.001 は第3弾の開始前なので、その時刻の表示は Music・ダッシュエックス・カドカワの3件のまま。2026-12-28 の表示件数は4件。

配置ルールは前回のまま。1件ずつ独立した枠、`<h1>` より下、連続させない。`data-hide-after` と `tag=kakeinoseido-22` は維持。

## 守ること（要点。詳細は CLAUDE.md）

- 数字・日付・条件は一次資料を取得し直して確認する。引用は `tools/verify-quotes.py` と一致させる。
- FP相談リンク（fp-madoguchi・hoken-total-pro）は **遺族年金と退職所得の2記事のみ**。iDeCo には出さない。
- 本文の改行は句点（。！？）の直後だけ。広告は ASP 発行のものだけ。1記事のもしも広告は本文3が上限。h1 より上には出さない。
- 教育費の本文バナーは学資金相談（garden-gakushi）だけ。
- ふるさと納税の申込先は `[[AFHere:]]` でポケマル・ふるさと納税ニッポン・楽天市場をその場に出す。

## 公開前の確認

```
cd site && node --test test/guards.test.mjs    # 2026-12-28 は 62 pass
node build.mjs                                   # 32本。2026-12-28 はキャンペーン4件
cd .. && python3 tools/verify-quotes.py <ファイル名>.md
git checkout tools/__pycache__                  # verify-quotes が pyc を書き換えるため、commit に入れない
```

- `revisionAt` は **ビルド日（JST）より後**でないとビルドが落ちる。直近の期日は下の表。

### revisionAt が近い記事

| slug | revisionAt |
|---|---|
| `shisan/ideco-jougen` | **2027-12-01**（施行から1年。限度額のページを読み直す） |
| `shisan/ideco-kaisei-tetsuzuki`、`shisan/ideco-nenmatsu-chosei` | **2027-10-01**（回数特例の終了2027-11-30の前、および令和9年分の控除証明書の時期の前） |
| `kyoikuhi/daisanshi-1000man-teigen` | **2027-01-01**（人口総合戦略・提言の続報で書き換え） |
| `sozoku/akiya-3000man-koujo`、`shisan/taishoku-shotoku`、`zeikin/fuyou-no-kabe`、`zeikin/iryouhi-koujo`、`sozoku/sozokuzei-kiso-koujo`、`sozoku/seizen-zouyo-7nen` | 2027-01-01 |
| `zeikin/furusato-kakutei-shinkoku` | 2027-02-01 |
| ほか | 2027-04-01 以降 |

## 既存の照合不一致（今回の変更とは無関係・要保守）

2026-12-22 に全記事を1本ずつ照合した。今回触っていない記事で次が残っている。

- `zeikin/iryouhi-koujo`: 引用3行不一致
- `kyoikuhi/daigaku-mushouka`: 出典取得が 404
- `kyoikuhi/daisanshi-1000man-teigen`: 出典取得が 406
- `kyoikuhi/hoiku-mushouka`: 引用1行不一致
- `nenkin-izoku-nenkin`: 引用1行不一致
- `zeikin/fuyou-no-kabe`: 引用1行不一致

全件一括の `python3 tools/verify-quotes.py` は、最初の 404 で止まる。

## 次にやること

- この PR はレビュー後に `main` へ入れる。マージするまで本番のキャンペーン枠は旧のまま。
- キャンペーンは件ごとに消える。インプレス第3弾は 2027-01-03、ダッシュエックス文庫は 2027-01-04、カドカワ祭ニューイヤー2027 第1弾は 2027-01-07、Music は 2027-01-11（いずれも 23:59:59 JST まで表示）。
- 生前贈与の本の検索URLは未確認。開ける環境で `www.amazon.co.jp` の検索を取り、`reading-paths.json` の `sozoku/seizen-zouyo-7nen` に足す。題名・価格は書かない。
- 楽天ふるさと納税の「どこでもリンク」は、もしも管理画面で発行されたタグが手元に無いため未登録。今出しているのは楽天市場の既存リンク。
- 上の照合不一致は、出典を取り直して記事側を直す。
- 判断待ち: カドカワ祭のカードに、公式ページ見出しの「最大80％割引」を載せるか。前回の依頼では割引率を書かず、「対象Kindle本セール」にした。
