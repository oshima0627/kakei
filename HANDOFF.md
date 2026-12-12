# HANDOFF

最終更新: **2026-12-13**

**このファイルだけ読めば再開できる**状態を保つこと。古くなった記述は消して書き直す。履歴は git log にある。

---

## 現在の状況

**記事は 32 本。** 期間限定キャンペーンは Kindle 3件に Audible と Amazon Music Unlimited を足して 5件。`main` へマージすると Cloudflare が本番へ出す。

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

**今日の JST は 2026-12-13。** iDeCo 3本は施行済みの書き方に直し、`checkedAt` は 2026-12-13。`node build.mjs` は通る。Kindle 3件は終了日時を過ぎているので HTML には出ない（設定は残す）。出るのは Audible と Amazon Music Unlimited の2件。

## 期間限定キャンペーン（2026-12-01）

記事本文の広告カード（最大3）と左右レールには数えない別枠。見出しは「Amazonの期間限定キャンペーン」。

- 設定: `site/content/campaigns.json`。`enabled: true` かつ `trackingId: kakeinoseido-22`。どちらかを外すと、リンクも「Amazonのアソシエイトとして…」も出ない。
- 配置: トップとカテゴリは記事カードの下。記事は関連記事の下。いずれも `<h1>` より下。サイトマップと 404 にはリンクを置かない。
- 開示: 枠の末尾、全ページのフッター、運営者情報とプライバシーの `<!-- amazon-disclosure -->`。原稿と `site.json` の `affiliateDisclosure` には直書きしない。
- 自動非表示: 件ごとの `endsAt`。過ぎたビルドはその件の HTML を出さない。閲覧中に期限を跨いだら、ページ末尾のスクリプトが `Date.now()` と各要素の `data-hide-after` を比べてその件だけ消す。枠と開示の `data-hide-after` は、そのビルドで出している件のいちばん遅い終了。件がゼロになったら枠も消す。同時刻ちょうどは表示し、1ミリ秒後から消す。
- URL へは `tag=kakeinoseido-22` を `URL.searchParams` で足す。ホストは `www.amazon.co.jp` だけ。

| id | 終了 | リンク先（tag を付与する前） |
|---|---|---|
| `kindle-plus-99` / `kindle-bf-80off` / `kindle-bf-50point` | `2026-12-07T23:59:59+09:00` | 既存の3件のまま |
| `audible-premium-99` | `2026-12-23T23:59:59+09:00` | `https://www.amazon.co.jp/hz/audible/mlp` |
| `music-unlimited-3months` | `2027-01-11T23:59:59+09:00` | `https://www.amazon.co.jp/music/unlimited` |

確認日は 2026-12-01（ページ取得は 2026-11-30 22:33 UTC）。

- **Audible（公式で確認できた）:** amazon.co.jp の注意事項 `https://www.amazon.co.jp/b?ie=UTF8&node=224513005051` と、同じ文の `https://www.audible.co.jp/ep/BlackFriday_2026_TC`。受付は 2026-11-17 10:00 から 2026-12-23（水）23:59（日本時間）。プレミアムプランの最初の3か月が月額99円。対象者に500円分のギフトカード。30日間無料体験とは併用不可。4か月目から月額1,500円で自動更新。対象は、キャンペーンが出ている申込画面から登録した人。リンクは amazon.co.jp のキャンペーンページ（`/hz/audible/mlp`）。`tag` はリダイレクト先でも残る。audible.co.jp は使っていない（このモジュールは `www.amazon.co.jp` 以外を拒否する。この環境から audible.co.jp を開くと audible.com へ飛び、`tag` はアソシエイト用のクエリとして残らなかった）。
- **Music（公式で確認できたことと、できなかったこと）:** `https://www.amazon.co.jp/music/unlimited` に「最初の3か月0円」「期間限定 1/11まで。」「新規会員登録のみ」。規約 `https://www.amazon.co.jp/music/i/unlimited-offer-terms` は個人プラン（月額）、新規登録のみ、終了後は月額1,180円（プライム会員は1,080円、税込）で自動更新、他キャンペーンと併用不可。**年も時刻も公式ページには無い。** 終了は、確認日の次の1月11日として 2027-01-11 23:59:59+09:00（表示は「23:59まで」。秒は Kindle と同じく、23:59 ちょうどを含むため）。**開始日時の記載は無い。** `startsAt` はページが公開中だった 2026-12-01 0:00 JST で、公式の開始日ではない。

止めるときは `campaigns.json` の `enabled` を `false` にするか、`trackingId` を空にする。期限後は何もしなくても、切れた件から出なくなる。

## 守ること（要点。詳細は CLAUDE.md）

- **title の変更は 2026-11-10 まで凍結**（commit 80ee5a7）。description も事実の誤りが無い限り変えない。新記事の title/description は自由。
- 数字・日付・条件は一次資料を取得し直して確認する。引用は `tools/verify-quotes.py` と一致させる。
- FP相談リンク（fp-madoguchi・hoken-total-pro）は **遺族年金と退職所得の2記事のみ**。
- 本文の改行は句点（。！？）の直後だけ。広告は ASP 発行のものだけ（Amazon の tag 付与はこのキャンペーン枠に限る）。1記事のもしも広告は本文3＋レール2が上限。h1 より上には出さない。レールは縦長のみ。

## 公開前の確認

```
cd site && node --test test/guards.test.mjs    # 2026-12-13 は 50 pass
node build.mjs                                   # 32本。キャンペーンは期限内の2件（Audible・Music）
cd .. && python3 tools/verify-quotes.py <ファイル名>.md
git checkout tools/__pycache__                  # verify-quotes が pyc を書き換えるため、commit に入れない
```

iDeCo 3本の引用は 2026-12-13 に取り直して 77行とも一致。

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

- キャンペーンは件ごとに消える。Kindle は 2026-12-07 を過ぎたので出ていない。Audible は 2026-12-23、Music は 2027-01-11（いずれも 23:59:59 JST まで表示）。仕組みは残す。
- 公開・大幅更新した URL は Search Console の URL 検査でインデックス登録をリクエストする。
- 楽天ふるさと納税の「どこでもリンク」は、もしも管理画面で発行されたタグが手元に無いため未登録。
