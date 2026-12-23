# JSON Video Studio

構造化JSONから音声付き動画を作るClaude Code・Codex用プラグインです。レンダリングと音声合成はDocker内で実行します。

## 導入

1. Docker Desktop（LinuxはDocker EngineとCompose v2）を入れて、起動しておきます。
2. プラグインを入れます。

   Claude Code:

   ```text
   /plugin install json-video-studio --marketplace m-hikichi/json-video-studio
   ```

   Codex（追加したあと、`/plugins`から`json-video-studio`を導入）:

   ```sh
   codex plugin marketplace add m-hikichi/json-video-studio
   ```

これで終わりです。リポジトリの取得やセットアップの操作は要りません。

## 最初に動画を頼んだとき

残りの準備は、AIが次の命令を1つずつ実行して済ませます。`<root>`は、導入されたプラグインの場所です。

| 命令 | 何をするか |
|---|---|
| `docker version` | Dockerが動いているかを見る |
| `docker build --tag json-video-studio --file "<root>/runtime/Dockerfile" "<root>"` | 動画を作る環境を、プラグインの中身から組み立てる |
| `docker compose --file "<root>/runtime/compose.yml" up --detach` | 声を作るソフト（VOICEVOX）を起動する |
| `docker run --rm --network json-video-studio json-video-studio doctor` | 全部がそろったかを確かめる |

初回だけ、必要なソフトのダウンロードに時間がかかります。命令をまとめたシェルスクリプトは使いません。制作中の処理も、すべて次の形の命令を1つずつ実行します。

```text
docker run --rm --init --network json-video-studio --volume "<作業プロジェクト>:/workspace" --volume json-video-studio-data:/data json-video-studio <処理> <原稿JSON>
```

- 読み書きするのは、開いている作業プロジェクトと、作った声を使い回すためのDockerのボリューム`json-video-studio-data`だけです。処理用のコンテナは、1回ごとに終了して消えます。
- VOICEVOXは、起動したまま残り、Dockerの起動時にも立ち上がります。止めるときは`docker stop json-video-studio-voicevox`を実行します。
- MCPサーバ・フック・専用エージェント・コマンドは登録しません。
- プラグインを手元のフォルダから試す場合は、`claude --plugin-dir /absolute/path/to/json-video-studio`で起動します。

## 動画を作る

スキルに動画の説明、または作業プロジェクト内の原稿JSONのパスを渡します。

```text
/json-video-studio:create-video 初心者向けにJSONの仕組みを説明する約1分の動画を作ってください。
/json-video-studio:create-video videos/demo/video-project.json
```

Codexでは`$create-video`に続けて同じ内容を書きます。独立レビューにはサブエージェントと画像の閲覧が必要です。

原稿・素材はClaude Code・Codexで開いている作業プロジェクト内に置きます。**企画と場面の設計 → 台本レビュー → JSON検証・機械チェック → 音声生成 → 読みのレビュー → 絵コンテを初見の視聴者役が確認 → 絵コンテレビュー → レンダリング → 完成動画レビュー**の順に制作します。視聴者は、指定がなければ「題材を初めて知る人」として企画します。台本と画面の作り方は、評価されている解説動画の作り手の方法と教材設計の研究をまとめた`skills/create-video/references/explainer-principles.md`に従います。

- [音声・工程アニメーションの例](examples/animated-flow.video-project.json)
- [板の型（board。動画サイト向けの解説の既定）の無音例](examples/board.video-project.json)
- [最小の無音例](examples/minimal.video-project.json)
- [資料型レイアウト（deck・slide）の無音例](examples/deck-slide.video-project.json)
- [図解（接続図・入れ子・タイムライン・コードの行強調）の無音例](examples/diagrams.video-project.json)
- [原稿JSONの定義](schemas/video-project.schema.json)
- [画面の選び方（意味と形式の対応）](skills/create-video/references/visual-guidelines.md)
- [品質基準（技術・視認性・説明・映像）](skills/create-video/references/quality-criteria.md)

技術的な出力検査（`inspect`）と、動画としての品質評価（レビュー担当による視認性・説明・映像の判定）は別のものとして扱います。完成動画の検査は静止フレームで行うため、動きの滑らかさと音声の聴感は、視聴・聴取しない限り「未確認」と報告されます。

出力は原稿JSONの所在ディレクトリ配下の`dist/<project-id>/<lock-hash>/`です。動画・絵コンテ・クレジット・検証情報を保存し、字幕・章・サムネイルはJSONで選択します。作業用の音声・lock・レビューは`.json-video-work/`に保存します。既存出力は上書きしません。

動画は1920×1080・30fps。ローカル素材、VOICEVOXまたは提供音声、15種類の固定visual、章の進捗表示（`navigation`）、資料型レイアウト枠（`theme.frame`）、音声に合わせた字幕の分割表示に対応します。VOICEVOXは`http://127.0.0.1:50021`です。複数のセッションから同時に制作できます（同じ原稿JSONを同時に編集する使い方は除く）。CLIのコンテナは1回の処理ごとに起動・終了します。

ナレーションは既定で1人です。「2人の掛け合いで」のように頼むと、説明役と聞き手の2人に切り替わります。キャラクターは既定では出ません。「キャラクターを出して」と頼むと画面の左右に立ち、「この画像を使って」「猫にして」のように好みの絵へ変えられます。

素材は原稿からの相対パスを使います。外部URL・任意コードの埋め込みはできません。作者・出典・ライセンスをJSONに記録し、出力のクレジットを保持してください。公開前にRemotionのライセンスとVOICEVOXキャラクターの利用規約を確認してください。本プラグイン固有コードには公開ライセンスを付与していません。

## 構成

```text
.claude-plugin/   Claude Codeのプラグイン定義・マーケットプレイス
plugin.json       Codexのプラグイン定義
skills/           制作手順（create-video）と独立レビュー担当の指示書
schemas/          原稿JSON・lockの定義
examples/         原稿JSONの例
runtime/          CLIの実装・テスト・Docker構築
```

## 既存プロジェクトとの互換性

原稿JSONの`schemaVersion`は`1.0.0`のままで、追加した項目はすべて任意です。既存の原稿・lock・review（8 gateの従来形式）はそのまま使えます。再レンダリングすると次の見た目が変わります。

- 表紙・終了画面・サムネイルは背景が全面になり、下部の白い帯はロゴ（`coverLogoAssetId`）があるときだけ描かれます。
- 強調されていない要素が濃くなります（読める濃さを保つため）。
- ページ切替は、前のページをフェードアウトさせず、次のページを短く表示させる形になります。
- `slide`の`steps`の見出しは「第N章」から番号になります。章として見せる場合は`"numbering": "chapter"`を指定します。
- 再resolveすると、1行に収まらない字幕が文ごとに分割されます。従来どおり全文を出す場合は`theme.subtitleStyle.split: "none"`を指定します。

### MCPからCLIへの移行

- MCPサーバ・`/json-video-studio:video`コマンド・専用エージェントを廃止し、スキル`create-video`がCLIを直接呼び出す形にしました。更新後はClaude Code・Codexを再起動してください。イメージは、次に動画を頼んだときに作り直されます。Codexで登録した`json-video-studio`のMCPは`codex mcp remove json-video-studio`で外します。
- 原稿JSONは通常のファイルとして編集します（revisionによる更新は廃止）。
- 音声キャッシュの場所が、Dockerのボリューム`json-video-studio-data`に変わりました。以前のキャッシュは使われず、初回のresolveで合成し直します。
- 原稿JSON・lock・レビュー記録の形式は変わっていません。

イメージを作り直したあとは、lock生成とレビューをやり直してください。

VOICEVOXの状態は`docker logs json-video-studio-voicevox`で確認できます。手動構築とテストは[runtime/README.md](runtime/README.md)を参照してください。
