# JSON Video Studio runtime

JSONから動画を生成するCLI（`json-video`）です。Node.js、Remotion、Chromium、FFmpeg、フォントはイメージ内にインストールするため、ホストにはDockerとCompose v2だけが必要です。

- `Dockerfile`：`runtime`（CLI）と`test`のイメージを構築。ビルドコンテキストはプラグインルート（`schemas/`と`examples/`を同梱するため）。
- `compose.yml`：VOICEVOX Engineと共通ネットワーク`json-video-studio`を起動。
- `src/`：実装（`cli/`・`core/`・`render/`）。`tests/`はvitest。
- `../scripts/run-cli.sh`・`run-cli.ps1`：スキルが使うランチャー。実行したディレクトリを`/workspace`、`~/.json-video-studio`（音声キャッシュ）を`/data`へマウントして`json-video-studio`イメージを起動する。

通常の導入は[プラグインREADME](../README.md#セットアップ)のセットアップを使います。手動で行う場合はプラグインルートで実行します。

```sh
docker build -t json-video-studio -f runtime/Dockerfile .
docker compose -f runtime/compose.yml up -d
docker run --rm --network json-video-studio json-video-studio doctor
```

コマンドは`init`・`doctor`・`validate`・`lint`・`speakers`・`speech`・`resolve`・`storyboard`・`render`・`inspect`・`review-frames`です。作業プロジェクトのルートでランチャーを実行し、パスはそこからの相対で渡します。結果は標準出力のJSON、進捗は標準エラーに出ます。レンダリングにはレビュー記録（`review.json`・`narration-review.json`）が必要です。

```sh
sh /path/to/json-video-studio/scripts/run-cli.sh lint videos/demo/video-project.json
sh /path/to/json-video-studio/scripts/run-cli.sh review-frames videos/demo/dist/<project-id>/<lock-hash>
```

コンテナは1回の処理ごとに起動・終了し、ホストへポートを公開しないため、複数の処理を並行して実行できます。VOICEVOXはホストの`127.0.0.1:50021`、コンテナ間では`http://voicevox:50021`です。

## テスト

```sh
docker build -t json-video-studio-test -f runtime/Dockerfile --target test .
docker run --rm --init json-video-studio-test
```

Remotion以外のツール（Node.js 24系、Chromium、FFmpeg、フォント、VOICEVOX）は版を固定せず、ビルド・pull時点の最新版を使います。実際の版はproject lockに記録されるため、更新後はlock生成とレビューをやり直します。基準画像（`tests/fixtures/golden/`）は、`examples/deck-slide`と`examples/diagrams`のstoryboardを描画し、目視で確認したうえで置き換えます。画像比較テストは軽微な描画差を許容します。基準画像との完全一致も検査する場合は`JSON_VIDEO_REQUIRE_EXACT_GOLDEN=1`を指定します。
