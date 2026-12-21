# HANDOFF

最終更新: **2026-12-22**

**このファイルだけ読めば再開できる**状態を保つこと。古くなった記述は消して書き直す。履歴は git log にある。

---

## 現在の状況

**記事は 32 本。** 期間限定キャンペーンは設定 8件。作業ブランチは `cursor/shueisha-dashx-campaign-a02d`。`main` へ入るまで本番はダッシュエックス文庫キャンペーン無しのまま。PR はレビュー待ちで、マージしない。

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

**今日の JST は 2026-12-22。** `node build.mjs` は通る。Kindle 3件は終了日時を過ぎているので HTML には出ない（設定は残す）。出るのは Audible、Amazon Music Unlimited、インプレスグループ年末年始大感謝祭 第2弾、紙書籍クリスマスポイントフェア、集英社ダッシュエックス文庫創刊12周年記念キャンペーンの5件。

Search Console（28日、2026-12-11まで）は 1クリック / 2,330表示 / 平均順位 26.8。表示の多い記事6本の title・見出し・冒頭を、検索語に寄せて書き換えた（2026-12-19、大島さんの承認）。title 凍結（2026-11-10まで）は期限が切れている。これ以外の title は、事実の誤りか同じ承認が無い限り動かさない。

書き換えた slug: `shisan/ideco-nenmatsu-chosei`、`shisan/taishoku-shotoku`、`zeikin/seimei-hokenryo-koujo`、`kyoikuhi/kuni-kyouiku-loan`、`sozoku/sozoku-houki-kigen`、`sozoku/seizen-zouyo-7nen`。

`zeikin/seimei-hokenryo-koujo` の新旧契約の合算は、国税庁 No.1140 の表が変わっていた。2026-12-19 に取得した表へ引用を合わせ、`checkedAt` もその日。23歳未満の扶養親族がいる生命保険料の欄は、6万円超と6万円以下の2行にまたがる。

## キャンペーン枠の見た目（2026-12-20、案A）

大島さん承認の案A（独立カード＋お得度ハイライト）。事実の金額・期限・条件は変えていない。

- 見出しは「広告」＋「Amazonの期間限定キャンペーン」。件ごとに白カード。
- 表示用の分割は `campaigns.json` の `serviceName` / `offer` / `chips` / `notes`。`title` と `detail` は原文のまま残す。表示側から数字が欠けるとビルドが落ちる。
- 「99円」「0円」など数値＋単位は途中で改行しない。CTA は `#0f766e` の全幅・高さ約48px。
- モバイルのグローバルナビは2行に折り返し、「運営者情報」を右端で切らない。
- モバイルの「↑」は本文に重ねず、ページ末尾に置く。デスクトップは従来どおり固定し、右と下に余白を取る。

## 記事末の「次の一歩」（2026-12-19）

関連記事の直後、キャンペーン枠の直前。`reading-paths.json` に slug がある記事だけ。`enabled: true` かつ `trackingId` が有効なときだけ出す。期限切れでキャンペーン件がゼロでも、本の検索リンクは残る（開示もその枠に出す）。`enabled` を外すか `trackingId` を空にすると、リンクも枠も消える。

- 原稿に `amazon.co.jp` と「Amazonのアソシエイトとして…」は書かない。tag と開示は `campaigns.mjs` が付ける。
- 特定の本の題名・著者・ASIN・価格は載せない。リンクは取得して確認した `www.amazon.co.jp` の本の検索（`i=stripbooks`）だけ。
- 2026-12-19 に検索結果を確認した語: `iDeCo`、`退職所得`、`生命保険料控除`、`教育ローン`、`相続放棄`。
- **生前贈与の検索は、この環境から開けなかった（503）。** `sozoku/seizen-zouyo-7nen` には URL を置かず、キャンペーンが生きているときだけ直後の枠への文を出す。開示文もその枠には出さない（リンクが無いため）。
- キャンペーンが1件でも出ているときは、「直後の枠にもリンクがあります」と書く。

## 期間限定キャンペーン（2026-12-22 更新）

記事本文の広告カード（最大3）と左右レールには数えない別枠。見出しは「Amazonの期間限定キャンペーン」。次の一歩の枠とも別。

- 設定: `site/content/campaigns.json`。`enabled: true` かつ `trackingId: kakeinoseido-22`。どちらかを外すと、キャンペーンのリンクもフッターの「Amazonのアソシエイトとして…」も出ない。
- 配置: トップとカテゴリは記事カードの下。記事は関連記事と次の一歩の下。いずれも `<h1>` より下。サイトマップと 404 にはリンクを置かない。
- 開示: キャンペーン枠の末尾、全ページのフッター、運営者情報とプライバシーの `<!-- amazon-disclosure -->`。本の検索リンクがある記事は、その枠にも同じ文を出す。原稿と `site.json` の `affiliateDisclosure` には直書きしない。
- 自動非表示: 件ごとの `endsAt`。過ぎたビルドはその件の HTML を出さない。閲覧中に期限を跨いだら、ページ末尾のスクリプトが `Date.now()` と各要素の `data-hide-after` を比べてその件だけ消す。本の検索リンクに `data-hide-after` は付けない（空だと即消える）。
- URL へは `tag=kakeinoseido-22` を `URL.searchParams` で足す。ホストは `www.amazon.co.jp` だけ。

| id | 開始 | 終了 | リンク先（tag を付与する前） |
|---|---|---|---|
| `kindle-plus-99` / `kindle-bf-80off` / `kindle-bf-50point` | 既存のまま | `2026-12-07T23:59:59+09:00` | 既存の3件のまま |
| `audible-premium-99` | 既存のまま | `2026-12-23T23:59:59+09:00` | `https://www.amazon.co.jp/hz/audible/mlp` |
| `music-unlimited-3months` | 既存のまま | `2027-01-11T23:59:59+09:00` | `https://www.amazon.co.jp/music/unlimited` |
| `books-christmas-50point` | `2026-12-11T00:00:00+09:00` | `2026-12-24T23:59:59+09:00` | `https://www.amazon.co.jp/b?node=224781739051` |
| `impress-yearend-499` | `2026-12-21T00:00:00+09:00` | `2026-12-27T23:59:59+09:00` | `https://www.amazon.co.jp/b?node=223982038051` |
| `shueisha-dashx-12th-70off` | `2026-12-22T00:00:00+09:00` | `2027-01-04T23:59:59+09:00` | `https://www.amazon.co.jp/b?node=224657415051` |

2026-12-22 に公式ページを取得して確認した内容（集英社ダッシュエックス文庫）:

- 見出し: 「集英社ダッシュエックス文庫創刊12周年記念キャンペーン」「対象作品最大70%OFF　1月4日まで」
- 期間: 「キャンペーン期間：2026年12月22日00時00分 ～ 2027年01月04日23時59分（日本時間）」
- 「※割引率は2026年12月08日(火)時点のKindleストアでの価格を基準としています。」
- 「※本キャンペーンの対象商品は、本ページに記載のタイトルのみに限られます。」
- 個別の書籍価格は掲載していない。

2026-12-21 に公式ページを取得して確認した内容:

- インプレス第2弾: 「499円均一 12/27まで」。期間は 2026年12月21日00時00分 ～ 2026年12月27日23時59分（日本時間）。対象は本ページに記載のタイトルのみ。
- 紙書籍クリスマスポイントフェア: 「最大50%還元」。期間は 2026年12月11日(金) 00時00分 ～ 2026年12月24日(木) 23時59分（日本時間）。対象は Amazon.co.jp が販売する書籍。マーケットプレイス、アウトレット、Kindle本、Audible は対象外。在庫がなくなり次第終了。

Audible と Music の条件の内訳は git log の 2026-12-01 の記述を見る。Music の終了年は公式ページに無く、確認日の次の1月11日としている。

止めるときは `campaigns.json` の `enabled` を `false` にするか、`trackingId` を空にする。期限後は何もしなくても、切れた件から出なくなる。本の検索まで止めるときも、同じスイッチで消える。

## 守ること（要点。詳細は CLAUDE.md）

- 数字・日付・条件は一次資料を取得し直して確認する。引用は `tools/verify-quotes.py` と一致させる。
- FP相談リンク（fp-madoguchi・hoken-total-pro）は **遺族年金と退職所得の2記事のみ**。iDeCo には出さない。
- 本文の改行は句点（。！？）の直後だけ。広告は ASP 発行のものだけ（Amazon の tag 付与はキャンペーン枠と `reading-paths.json` に限る）。1記事のもしも広告は本文3＋レール2が上限。h1 より上には出さない。レールは縦長のみ。
- 教育費の本文バナーは学資金相談（garden-gakushi）だけ。同じバナーは繰り返さないので、国の教育ローンは本文1＋レール2のまま。

## 公開前の確認

```
cd site && node --test test/guards.test.mjs    # 2026-12-22 は 56 pass
node build.mjs                                   # 32本。キャンペーンは期限内の5件（Audible・Music・インプレス第2弾・紙書籍クリスマスポイントフェア・ダッシュエックス文庫）
cd .. && python3 tools/verify-quotes.py <ファイル名>.md
git checkout tools/__pycache__                  # verify-quotes が pyc を書き換えるため、commit に入れない
```

2026-12-19 に照合し、触った6本は不一致 0。内訳: iDeCo年末調整 24、退職所得 25、生命保険料控除 24、国の教育ローン 32、相続放棄 37、生前贈与 20。今回のキャンペーン追加では記事本文は触っていない。

- `revisionAt` は **ビルド日（JST）より後**でないとビルドが落ちる。直近の期日は下の表。
- 環境によっては `git push` の認証ヘルパー（`/usr/bin/gh`）が無い。その場合は `git -c credential.helper='!/home/box/.local/bin/gh auth git-credential' push origin main` を指定する。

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

- `zeikin/iryouhi-koujo`: 引用3行不一致（セルフメディケーション税制の文2行・医療費控除の明細書の文1行。国税庁側の文言変更と思われる）
- `kyoikuhi/daigaku-mushouka`: 引用5行不一致

## 次にやること

- キャンペーンは件ごとに消える。Kindle は 2026-12-07 を過ぎたので出ていない。Audible は 2026-12-23、紙書籍クリスマスポイントフェアは 2026-12-24、インプレス第2弾は 2026-12-27、ダッシュエックス文庫は 2027-01-04、Music は 2027-01-11（いずれも 23:59:59 JST まで表示）。仕組みは残す。
- 今回のキャンペーン追加は `cursor/shueisha-dashx-campaign-a02d` で PR する。レビュー後に `main` へ入れる。マージするまで本番は旧内容。
- 生前贈与の本の検索URLは未確認。開ける環境で `www.amazon.co.jp` の検索を取り、`reading-paths.json` の `sozoku/seizen-zouyo-7nen` に足す。題名・価格は書かない。
- 公開・大幅更新した URL は Search Console の URL 検査でインデックス登録をリクエストする。
- 楽天ふるさと納税の「どこでもリンク」は、もしも管理画面で発行されたタグが手元に無いため未登録。
- 2026-12-21 に公式ページで確認できたが、枠には載せていないもの: 講談社88円セール（マンガ、12/31 23:59まで）、ゼライズCOMICS（価格が99円と253円で混在）、紙書籍まとめ買い（冊数ごとの還元率が取得本文に無かった）、ポイント祭り（総合通販）、翔泳社Kindleクリスマス（「12/24まで」だけで時刻なし）、Kindle年末年始セール最大80%OFF（終了日時がページに無かった）、スマイルSale（取得本文に期間が無かった）。
