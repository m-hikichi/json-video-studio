# JSON Video Studio

テーマや手元の資料から、図解とナレーション付きの解説動画を作る Claude Code・Codex 用プラグインです。誰に何を伝えたいかを書くと、台本と絵コンテを作り、音声を付けて MP4 に書き出します。JSON 原稿は自動で作成され、後から編集できます。

## 作成例｜注文が料理になるまで

レジで受けた注文が厨房に届くまでを図解した場面です。[サンプル原稿](examples/diagrams.video-project.json)から生成した絵コンテをクリックすると拡大できます。

[![お客さん、レジ、厨房を矢印でつなぎ、レジから厨房へ渡す伝票を強調した図](runtime/tests/fixtures/golden/diagram-001-request.png)](runtime/tests/fixtures/golden/diagram-001-request.png)

<details>
<summary>ほかの作例を見る（タイムライン・コードの行強調）</summary>

厨房と客席の動きを並べると、お客さんが前菜を食べている間に主菜を焼いていることが分かります。

[![8分から20分の間に主菜の調理と前菜の食事が並行して進むタイムライン](runtime/tests/fixtures/golden/diagram-004-timeline.png)](runtime/tests/fixtures/golden/diagram-004-timeline.png)

注文票の `"course": "lunch"` と、注文した「昼のコース」を並べて示します。

[![注文票のcourseの行と、選ばれた昼のコースを並べた画面](runtime/tests/fixtures/golden/diagram-005-slide-code.png)](runtime/tests/fixtures/golden/diagram-005-slide-code.png)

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

## 完成した動画

原稿と同じフォルダの `dist/<project-id>/<lock-hash>/` に、動画（`video.mp4`、1920 × 1080、30 fps）、絵コンテ、クレジットが保存されます。字幕ファイル、章一覧、サムネイルも依頼できます。

公開前に動画を再生して音声と動きを確認し、素材のクレジット、Remotion のライセンス、VOICEVOX キャラクターの利用規約を確認してください。

[サンプル原稿集](examples/) · [Docker の停止方法・開発者向けガイド](runtime/README.md)
