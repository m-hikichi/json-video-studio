# JSON Video Studio runtime

JSONから動画を生成するCLI（`json-video`）です。Node.js、Remotion、Chromium、FFmpeg、フォントはイメージ内にインストールするため、ホストにはDockerとCompose v2だけが必要です。

- `Dockerfile`：`runtime`（CLI）と`test`のイメージを構築。ビルドコンテキストはプラグインルート（`schemas/`と`examples/`を同梱するため）。
- `compose.yml`：Irodori-TTSと共通ネットワーク`json-video-studio`を起動。
- `voice/`：Irodori-TTSのイメージ。[irodori-cpu](https://github.com/nyosegawa/irodori-cpu)でIrodori-TTS v5-Small-MFをCPUだけで動かし、できた音声の音素を聞き取って返します。既定の声の見本は、ビルド中にVOICEVOXで合成します（規約により音声を配布できないため）。
- `src/`：実装（`cli/`・`core/`・`render/`）。`tests/`はvitest。

通常は、スキルが最初の依頼のときに次の命令を1つずつ実行します。手動で行う場合は、プラグインルートで実行します。

```sh
docker build -t json-video-studio -f runtime/Dockerfile .
docker compose -f runtime/compose.yml up --build -d
docker run --rm --network json-video-studio json-video-studio doctor
```

コマンドは`init`・`doctor`・`validate`・`lint`・`speakers`・`speech`・`resolve`・`storyboard`・`render`・`inspect`・`review-frames`です。作業プロジェクトのルートを`/workspace`へマウントし、パスはそこからの相対で渡します。結果は標準出力のJSON、進捗は標準エラーに出ます。レンダリングにはレビュー記録（`review.json`・`narration-review.json`）が必要です。

```sh
docker run --rm --init --network json-video-studio --volume "/path/to/project:/workspace" --volume json-video-studio-data:/data json-video-studio lint videos/demo/video-project.json
```

Linuxでは、作業フォルダに書き込めるように`--user "$(id -u):$(id -g)"`も付けます。

コンテナは1回の処理ごとに起動・終了し、ホストへポートを公開しないため、複数の処理を並行して実行できます（音声合成は1件ずつ順に行います）。Irodori-TTSはコンテナ間の`http://irodori:8080`だけで待ち受けます。

## テスト

```sh
docker build -t json-video-studio-test -f runtime/Dockerfile --target test .
docker run --rm --init json-video-studio-test
```

Remotion以外のツール（Node.js 24系、Chromium、FFmpeg、フォントなど）は、irodori-cpuを除いて版を固定せず、ビルド・pull時点の最新版を使います。実際の版はproject lockに記録されるため、更新後はlock生成とレビューをやり直します。基準画像（`tests/fixtures/golden/`）は、`examples/deck-slide`と`examples/diagrams`のstoryboardを描画し、目視で確認したうえで置き換えます。板の型（`board-*.png`）は、`JSON_VIDEO_UPDATE_GOLDEN=1`を付けて`tests/golden-board.test.ts`を実行すると、コンテナ内の画像が書き換わるので、`docker cp`で取り出して確認します。画像比較テストは軽微な描画差を許容します。基準画像との完全一致も検査する場合は`JSON_VIDEO_REQUIRE_EXACT_GOLDEN=1`を指定します。

## Docker の停止方法と作業ファイルの管理

Irodori-TTS は動画の完成後も起動しています。停止するにはターミナルで次のコマンドを実行します。

```sh
docker stop json-video-studio-irodori
```

作業用の音声、lock、レビュー記録は原稿と同じフォルダの `.json-video-work/` に保存されます。

複数セッションで並行して制作するときは、原稿ごとに別のディレクトリか異なる `meta.id` を使ってください。同じ原稿の同時編集には対応していません。

初回の作業時に、原稿のファイル名を `.json-video-work/<project-id>/source.json` に記録します。別の原稿が同じ作業領域を使おうとすると `PROJECT_ID_CONFLICT` で停止します。原稿を改名する場合は、制作を停止してから `source.json` の `file` も新しいファイル名に変更してください。

Irodori-TTS の状態は `docker logs json-video-studio-irodori` で確認できます。独立レビューにはサブエージェントと画像の閲覧機能が必要です。

## 既存プロジェクトとの互換性

### VOICEVOXからIrodori-TTSへの移行

- 合成音声を使う原稿は、`speakers[].voice`を`{"provider": "irodori", "voice": "metan"}`の形に書き換え、resolveとレビューをやり直します。`speakerUuid`・`styleId`・`pitchScale`・`intonationScale`は廃止しました。無音の原稿と、録音だけを使う原稿はそのまま使えます。
- 以前のVOICEVOXのコンテナが残っていれば、`docker rm -f json-video-studio-voicevox`で消せます。

### 見た目の変更

原稿JSONの`schemaVersion`は`1.0.0`のままで、review（8 gateの従来形式）はそのまま使えます。再レンダリングすると次の見た目が変わります。

- 表紙・終了画面・サムネイルは背景が全面になり、下部の白い帯はロゴ（`coverLogoAssetId`）があるときだけ描かれます。
- 強調されていない要素が濃くなります（読める濃さを保つため）。
- ページ切替は、前のページをフェードアウトさせず、次のページを短く表示させる形になります。
- `slide`の`steps`の見出しは「第N章」から番号になります。章として見せる場合は`"numbering": "chapter"`を指定します。
- 再resolveすると、1行に収まらない字幕が文ごとに分割されます。従来どおり全文を出す場合は`theme.subtitleStyle.split: "none"`を指定します。

### 廃止した指定

- 素材の`type: "font"`を廃止しました（描画には使われていませんでした）。原稿に残っていると検証エラーになるので、その素材を消してください。
- `storyboard`と`render`の`--output`を廃止しました。保存先は既定の場所だけです。

### MCPからCLIへの移行

- MCPサーバ・`/json-video-studio:video`コマンド・専用エージェントを廃止し、スキル`create-video`がCLIを直接呼び出す形にしました。更新後はClaude Code・Codexを再起動してください。イメージは、次に動画を頼んだときに作り直されます。Codexで登録した`json-video-studio`のMCPは`codex mcp remove json-video-studio`で外します。
- 原稿JSONは通常のファイルとして編集します（revisionによる更新は廃止）。
- 音声キャッシュの場所が、Dockerのボリューム`json-video-studio-data`に変わりました。以前のキャッシュは使われず、初回のresolveで合成し直します。
- 原稿JSON・lock・レビュー記録の形式は変わっていません。

イメージを作り直したあとは、lock生成とレビューをやり直してください。

本プラグイン固有のコードには公開ライセンスを付与していません。
