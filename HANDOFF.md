# HANDOFF

最終更新: **2026-11-29**

**このファイルだけ読めば再開できる**状態を保つこと。古くなった記述は消して書き直す。履歴は git log にある。

---

## 現在の状況

**記事は 32 本。** 期間限定キャンペーン（Amazon Kindle）を `site/content/campaigns.json` で有効にしている。`main` へマージすると Cloudflare が本番へ出す。

| | |
|---|---|
| サイト名 | 家計の制度ログ |
| 公開URL | **https://kakei.nexeed-lab.com/** |
| リポジトリ | github.com/oshima0627/kakei（private）。`main` が本番 |
| デプロイ | **`main` への push で自動**（Cloudflare Workers Builds）。約1〜2分 |
| 記事 | **32 本**（`zeikin` 8 ／ `kyoikuhi` 9 ／ `nenkin` 4 ／ `shisan` 4 ／ `sozoku` 7） |
| 広告 | `affiliateEnabled` は `true`。もしも（media 687816）で発行した11本が `links.json` にある。寸法帳(689246)・ドッグフード(7748)・もしも経由の Amazon(170) は使わない |
| Amazon | アソシエイト直掲載。トラッキングID `kakeinoseido-22`（`kakei.nexeed-lab.com` 登録済み）。スイッチは `site/content/campaigns.json` だけ |
| 計測 | Cloudflare Web Analytics 稼働中 |

## 期間限定キャンペーン（2026-11-29）

Kindle ブラックフライデー（終了 `2026-12-07T23:59:59+09:00`）を、記事本文の広告カード（最大3）と左右レールには数えない別枠で出している。

- 設定: `site/content/campaigns.json`。`enabled: true` かつ `trackingId: kakeinoseido-22`。どちらかを外すと、リンクも「Amazonのアソシエイトとして…」も出ない。
- 配置: トップとカテゴリは記事カードの下。記事は関連記事の下。いずれも `<h1>` より下。サイトマップと 404 にはリンクを置かない。
- 開示: 枠の末尾、全ページのフッター、運営者情報とプライバシーの `<!-- amazon-disclosure -->`。原稿と `site.json` の `affiliateDisclosure` には直書きしない（直書きするとビルドが落ちる）。
- 自動非表示: 終了日時を過ぎたビルドは HTML を出さない。再ビルド前に期限を跨いだら、ページ末尾のスクリプトが `Date.now()` と `data-hide-after`（終了日時の UNIX エポックミリ秒）を比べて枠と開示を消す。同時刻ちょうどは表示し、1ミリ秒後から消す。
- 対象3件: Kindle+ 最初の3か月99円（通常月額980円・自動更新・ログイン後の登録画面で対象が変わる。誰でも99円とは書かない）、Kindle本 最大80%OFF、Kindle本 50%ポイント還元。URL へは `tag=kakeinoseido-22` を `URL.searchParams` で足す。
- 開始日時は公式URLの `BFCM26_11201207` から 2026-11-20 00:00 JST とした。終了日時は案内どおり 2026-12-07 23:59:59 JST。

止めるときは `campaigns.json` の `enabled` を `false` にするか、`trackingId` を空にする。期限後は何もしなくても出なくなる。

## 守ること（要点。詳細は CLAUDE.md）

- **title の変更は 2026-11-10 まで凍結**（commit 80ee5a7）。description も事実の誤りが無い限り変えない。新記事の title/description は自由。
- 数字・日付・条件は一次資料を取得し直して確認する。引用は `tools/verify-quotes.py` と一致させる。
- FP相談リンク（fp-madoguchi・hoken-total-pro）は **遺族年金と退職所得の2記事のみ**。
- 本文の改行は句点（。！？）の直後だけ。広告は ASP 発行のものだけ（Amazon の tag 付与はこのキャンペーン枠に限る）。1記事のもしも広告は本文3＋レール2が上限。h1 より上には出さない。レールは縦長のみ。

## 公開前の確認

```
cd site && node --test test/guards.test.mjs    # 49 pass（`npm test` は node20 で glob が展開されず失敗する）
node build.mjs
cd .. && python3 tools/verify-quotes.py <ファイル名>.md
git checkout tools/__pycache__                  # verify-quotes が pyc を書き換えるため、commit に入れない
```

- `revisionAt` は **ビルド日より後**でないとビルドが落ちる。直近の期日は下の表。
- 環境によっては `git push` の認証ヘルパー（`/usr/bin/gh`）が無い。その場合は `git -c credential.helper='!/home/box/.local/bin/gh auth git-credential' push origin main` を指定する。

### revisionAt が近い記事

| slug | revisionAt |
|---|---|
| `shisan/ideco-jougen`、`shisan/ideco-kaisei-tetsuzuki`、`shisan/ideco-nenmatsu-chosei` | **2026-12-01**（iDeCo上限改正の施行日） |
| `kyoikuhi/daisanshi-1000man-teigen` | **2027-01-01**（人口総合戦略・提言の続報で書き換え） |
| `sozoku/akiya-3000man-koujo`、`shisan/taishoku-shotoku`、`zeikin/fuyou-no-kabe`、`zeikin/iryouhi-koujo`、`sozoku/sozokuzei-kiso-koujo`、`sozoku/seizen-zouyo-7nen` | 2027-01-01 |
| `zeikin/furusato-kakutei-shinkoku` | 2027-02-01 |
| ほか | 2027-04-01 以降 |

## 既存の照合不一致（今回の変更とは無関係・要保守）

- `zeikin/iryouhi-koujo`: 引用3行不一致（セルフメディケーション税制の文2行・医療費控除の明細書の文1行。国税庁側の文言変更と思われる）
- `kyoikuhi/daigaku-mushouka`: 引用5行不一致

## 次にやること

- iDeCo 3本の `revisionAt` は **2026-12-01**。施行後に一次資料で確認して `checkedAt` と一緒に更新する。過ぎるとビルドが落ち、本番デプロイが止まる。
- キャンペーンは 2026-12-07 23:59 JST を過ぎると自動で消える。残す仕事は無い。
- 公開・大幅更新した URL は Search Console の URL 検査でインデックス登録をリクエストする。
- 楽天ふるさと納税の「どこでもリンク」は、もしも管理画面で発行されたタグが手元に無いため未登録。
