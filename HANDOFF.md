# HANDOFF

最終更新: **2026-11-28**

**このファイルだけ読めば再開できる**状態を保つこと。古くなった記述は消して書き直す。履歴は git log にある。

---

## 現在の状況

**公開済み。記事は 32 本。**

| | |
|---|---|
| サイト名 | 家計の制度ログ |
| 公開URL | **https://kakei.nexeed-lab.com/** |
| リポジトリ | github.com/oshima0627/kakei（private）。`main` が本番 |
| デプロイ | **`main` への push で自動**（Cloudflare Workers Builds）。約1〜2分 |
| 記事 | **32 本**（`zeikin` 8 ／ `kyoikuhi` 9 ／ `nenkin` 4 ／ `shisan` 4 ／ `sozoku` 7） |
| 広告 | `affiliateEnabled` は `true`。もしも（media 687816）で発行した11本が `links.json` にある。寸法帳(689246)・ドッグフード(7748)・Amazon(170)は使わない |
| 計測 | Cloudflare Web Analytics 稼働中 |

## 2026-11-28 に入れたもの（本人指示の臨時1本）

- 新記事: `kyoikuhi/daisanshi-1000man-teigen`（「第3子に1000万円」は2026-11-27の自民党人口戦略本部の提言案で未決定。報道5社〈時事・テレ朝・日テレ・産経・福島民友（共同配信）〉の表現差と未決定事項、いま使える児童手当・出産育児一時金・幼保無償化をこども家庭庁・厚労省の原文で）。引用25/25、広告5（本文3＋左右レール2。MFは不使用）。アイキャッチは新規生成の写真。
- 自民党の公式サイトに提言の文書は見つからず、提言の中身は報道の記述として書いた（記事にも明記）。時事は www.jiji.com が冒頭のみのため、全文は sp.m.jiji.com を sources に追加。
- revisionAt: 2027-01-01（政府が年末にまとめる人口総合戦略と、提言の首相提出後の報道を見て書き換える。出典を取り直して checkedAt と一緒に更新）。
- 本文のみ追記した相互リンク: 児童手当（jidouteate）・保育無償化（hoiku-mushouka）→新記事。
- 記録は `/workspace/kakei-research/growth-actions-2026-10-28.md` の §11。

## 2026-11-23 に入れたもの（第4週の2本。記事計画の8本はこれで完了）

- 新記事: `kyoikuhi/kyouiku-shikin-ikkatsu-zouyo`（教育資金の一括贈与の非課税。国税庁No.4510と文科省Q&A令和8年4月現在の原文で「令和8年3月31日までの適用期限が延長されず終了、同日までに適用を受けた分は継続」を確認してから執筆。引用19/19、広告5）、`sozoku/akiya-3000man-koujo`（空き家の3,000万円特別控除。国税庁No.3306、引用35/35、広告5）。
- アイキャッチは新規の写真を生成できなかったため、既存ベース写真（大学・小規模宅地の家屋）を左右反転して流用。次に画像生成が使えるときに差し替える。
- 本文のみ追記した相互リンク: 小規模宅地・相続登記・基礎控除→空き家控除、生前贈与・大学無償化・教育ローン→教育資金の一括贈与。
- revisionAt: 空き家 2027-01-01（令和9年度税制改正大綱で適用期限・要件を確認）、教育資金の一括贈与 2027-04-01。
- 記録は `/workspace/kakei-research/growth-actions-2026-10-28.md` の §10。

## 2026-11-18 に入れたもの

- 新記事: `sozoku/seizen-zouyo-7nen`（生前贈与の110万円と相続開始前7年以内の加算。国税庁No.4161/4402/4408＋e-Gov相続税法（第19条・令5改正法附則19条）、引用20/20）、`kyoikuhi/kuni-kyouiku-loan`（国の教育ローン＝教育一般貸付。公庫の ippan/sim/shorui/金利ページ、引用32/32。金利は「令和8年11月2日現在」年4.60％）。どちらも写真アイキャッチ。commit e38cc54。
- 本文のみ追記した相互リンク: 基礎控除・相続放棄・死亡保険金→生前贈与、就学援助・高校無償化・大学無償化・奨学金返還→教育ローン。
- revisionAt: 生前贈与 2027-01-01（令5改正法附則19条3項の施行日。e-Govに条文が載ったら照合し直す）、教育ローン 2027-04-01（遅延損害金9.10％の適用期間が令和9年3月31日まで。金利は随時変わるので取得日を更新）。
- 広告: 生前贈与は既存相続記事と同じ（af=5）、教育ローンは既存教育費記事と同じマーカーなし（af=3）。
- 記録は `/workspace/kakei-research/growth-actions-2026-10-28.md` の §9。

## 2026-11-16 に入れたもの

- 新記事: `sozoku/sozoku-houki-kigen`（相続放棄の期限・期間の伸長。裁判所3ページ＋e-Gov民法＋国税庁No.4152/4114、引用37/37）、`kyoikuhi/shuugaku-enjo`（就学援助制度。文科省ポータル・概要PDF・実施状況・補助金要綱別記＋e-Gov学校教育法/生活保護法/就学奨励法、引用16/16）。どちらも写真アイキャッチ。commit 3dd51a1。
- 本文のみ追記した相互リンク: 基礎控除・相続登記・死亡保険金→相続放棄、高校無償化・児童手当→就学援助。
- revisionAt: 両記事 2027-04-01。就学援助の「新入学児童生徒学用品費等」単価（小64,300円・中81,000円）は令和8年度予算の国の補助単価。令和9年度の概要PDFが出たら差し替える。
- 記録は `/workspace/kakei-research/growth-actions-2026-10-28.md` の §8。

## 2026-11-02 に入れたもの

- 新記事: `sozoku/sozokuzei-kiso-koujo`（相続税の基礎控除と申告が必要な条件）、`sozoku/sozoku-touki-gimuka`（相続登記の義務化と過料）。どちらも写真アイキャッチ。commit af36bee。
- `sozoku` 4本の間で相互リンク（既存2本は本文だけ追記）。
- revisionAt: 基礎控除 2027-01-01、相続登記 2027-04-01。この日を過ぎるとビルドが落ちるので、出典を取り直して checkedAt と一緒に更新する。
- 記録は `/workspace/kakei-research/growth-actions-2026-10-28.md` の §7。第2週以降の計画は同ファイル §3。

## 2026-10-28 に入れたもの

- 新記事: `zeikin/furusato-kakutei-shinkoku`、`shisan/ideco-nenmatsu-chosei`（どちらも写真アイキャッチ）。
- 改稿（URL・title・slug は据え置き）:
  - `shisan/ideco-jougen`: **第3号被保険者の12月以降の上限は引き上げなしで23,000円**（以前の記事は62,000円と誤記していた。訂正済み）。
  - `shisan/taishoku-shotoku`: 引用の不一致を解消。iDeCo一時金と退職金を別の年に受け取る場合の重複期間（4年／9年／19年）を追加。
  - `zeikin/jutaku-loan-koujo`: 国税庁No.1211-1が令和8年4月1日現在に更新されたので、出典と文面を差し替え。
  - `kyoikuhi/koukou-mushouka`: 404だった出典を文科省の現行ページ・PDFに差し替え。奨学給付金の令和8年度給付額を作り直し。
- 本文の内部リンクを追加（被リンク0の5記事と新2記事へ）。広告ゼロだった3記事（学生納付特例・寡婦年金・繰上げ繰下げ）に本文広告を1本ずつ。
- 実施内容・GSC基準値・今後4週の記事計画・外部リンク文面案（未公開）は `/workspace/kakei-research/growth-actions-2026-10-28.md`（リポジトリ外）。

## 守ること（要点。詳細は CLAUDE.md）

- **title の変更は 2026-11-10 まで凍結**（commit 80ee5a7）。description も事実の誤りが無い限り変えない。新記事の title/description は自由。
- 数字・日付・条件は一次資料（国税庁・厚労省・総務省・文科省・国交省・財務省・iDeCo公式など）を取得し直して確認する。引用は `tools/verify-quotes.py` と一致させる。
- FP相談リンク（fp-madoguchi・hoken-total-pro）は **遺族年金と退職所得の2記事のみ**。「相談窓口の例」と書き、比較・おすすめにしない。
- 本文の改行は句点（。！？）の直後だけ。読点では切らない。`breakJapaneseSentences` が自動で `<br>` にする。
- 広告は ASP 発行のものだけ。1記事 4〜5本が目安。h1より上には出さない。レールは縦長のみ。

## 公開前の確認

```
cd site && node --test test/guards.test.mjs    # 41 pass（`npm test` は node20 で glob が展開されず失敗する）
node build.mjs
cd .. && python3 tools/verify-quotes.py <ファイル名>.md   # 例: zeikin-jutaku-loan-koujo.md
git checkout tools/__pycache__                  # verify-quotes が pyc を書き換えるため、commit に入れない
git push origin main
```

- `revisionAt` は **ビルド日より後**でないとビルドが落ちる（落ちると本番デプロイが止まる）。直近の期日は下の表。
- 環境によっては `git push` の認証ヘルパー（`/usr/bin/gh`）が無い。その場合は `git -c credential.helper='!/home/box/.local/bin/gh auth git-credential' push origin main` を指定する。コミットの author が未設定なら `-c user.name=oshima0627 -c user.email=oshima0627@users.noreply.github.com` を付ける。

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

- 公開・大幅更新した URL は Search Console の URL 検査でインデックス登録をリクエストする（新2本＋改稿4本）。
- 4週間後（目安 2026-11-25）に GSC を同じ窓で取り直し、基準値と比べる。
- 記事計画（相続・教育費の8本）は上記 growth-actions に候補と一次資料URLがある。着手前に一次資料を取得し直す。
- `revisionAt` 接近: iDeCo 3本（2026-12-01）。施行後に実際の運用を一次資料で確認して更新する。
- 楽天ふるさと納税の「どこでもリンク」は、もしも管理画面で発行されたタグが手元に無いため未登録。
