# JSON Video Studio

テーマや手元の資料から、図解とナレーション付きの解説動画を作る Claude Code・Codex 用プラグインです。誰に何を伝えたいかを書くと、台本と絵コンテを作り、音声を付けて MP4 に書き出します。JSON 原稿は自動で作成され、後から編集できます。

## 作成例｜台本が動画になるまで

動画サイト向けの解説で使う、標準の画面です。[サンプル原稿](examples/board.video-project.json)から生成した絵コンテをクリックすると拡大できます。

[![台本、声、動画を矢印でつないだ板と、下の字幕](runtime/tests/fixtures/golden/board-002-board.png)](runtime/tests/fixtures/golden/board-002-board.png)

<details>
<summary>ほかの作例を見る（章の扉・資料型）</summary>

章の始まりには、題名を横長の帯で出します。

[![「第1章 動画になるまで」の題名を帯で出した章の扉](runtime/tests/fixtures/golden/board-001-card.png)](runtime/tests/fixtures/golden/board-001-card.png)

研修や規程の説明など、資料を読ませる動画では、白いカードの資料型を使います（[サンプル原稿](examples/diagrams.video-project.json)）。

[![お客さん、レジ、厨房を矢印でつなぎ、レジから厨房へ渡す伝票を強調した図](runtime/tests/fixtures/golden/diagram-001-request.png)](runtime/tests/fixtures/golden/diagram-001-request.png)

</details>

## インストール

Git と Docker Desktop（Linux では Docker Engine と Compose v2）を用意し、Docker を起動します。初回の動画制作時に必要なソフトをダウンロードします。

**Claude Code** では、次の2行を順に実行します。

```text
/plugin marketplace add m-hikichi/json-video-studio
/plugin install json-video-studio@json-video-studio
```

**Codex** では、ターミナルで次の2行を順に実行します。

```sh
codex plugin marketplace add m-hikichi/json-video-studio
codex plugin add json-video-studio@json-video-studio
```

## 使い方

動画を保存したいフォルダで新しいセッションを開き、視聴者、テーマ、希望の長さを伝えます。Codex では先頭の `/json-video-studio:create-video` を `$create-video` に置き換えてください。

```text
/json-video-studio:create-video 飲食店の新人向けに、注文から配膳までを1分で解説してください。新人が質問し、先輩が図を使って答える構成にしてください。
```

手元の資料を使うときは、作業フォルダに置いて「注文マニュアル.md と images/レジ画面.png を使って」と添えます。修正するときは、原稿のパスと変更点を伝えます。

```text
$create-video videos/demo/video-project.json の伝票を送る場面で、厨房に向かう矢印を強調してください。
```

声は [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) で作ります。指定がなければ、ずんだもん・四国めたん・春日部つむぎの声になります。「つむぎの声で」「この録音の声で」のように指定できます。

「キャラクターを出して」と添えると、話しているキャラクターの顔が字幕の横に出ます。絵は再配布の許可を得ていないため、プラグインには入っていません。坂本アヒル氏の立ち絵素材を使う場合は、次の手順で用意してください。

1. 配布元（[ずんだもん](https://www.pixiv.net/artworks/92641351)・[四国めたん](https://www.pixiv.net/artworks/92641379)・[春日部つむぎ](https://www.pixiv.net/artworks/95429376)）で規約を読み、PSD をダウンロードします。
2. [PSDTool](https://oov.github.io/psdtool/) などで PSD を開き、口を閉じた絵と開けた絵を PNG で書き出します。
3. 作業フォルダ（動画を保存するフォルダ）に、`zundamon.png`（閉じた口）と `zundamon-open.png`（開けた口）のような名前で置きます。四国めたんは `metan`、春日部つむぎは `tsumugi` にします。
4. 次のように頼みます。大きさは自動で合わせます。

```text
/json-video-studio:create-video 飲食店の新人向けに、注文から配膳までを1分で解説してください。ずんだもんを出して、絵は zundamon.png と zundamon-open.png を使ってください。
```

別の作業フォルダで動画を作るときは、そのフォルダにも絵を置いてください。

お持ちの別の絵も使えます。背景が透明な縦長の PNG が合います。

## 完成した動画

原稿と同じフォルダの `dist/<project-id>/<lock-hash>/` に、動画（`video.mp4`、1920 × 1080、30 fps）、絵コンテ、クレジットが保存されます。字幕ファイル、章一覧、サムネイルも依頼できます。

公開前に動画を再生して音声と動きを確認し、素材のクレジットと Remotion のライセンスを確認してください。

既定の声は、お使いのパソコンの中で VOICEVOX から作った短い見本を Irodori-TTS でまねたものです。`credits.txt` の表記を概要欄などに載せ、[ずんだもん・四国めたんの音源](https://zunko.jp/con_ongen_kiyaku.html)、[キャラクター](https://zunko.jp/guideline.html)、[春日部つむぎ](https://tsumugi-official.studio.site/rule)の規約に従ってください。キャラクターの絵を使うときは、配布元の利用条件にも従ってください。録音から声を作るときは、声の本人の同意が必要です。

[サンプル原稿集](examples/) · [Docker の停止方法・開発者向けガイド](runtime/README.md)
