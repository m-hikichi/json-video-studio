---
name: create-video
argument-hint: "[動画の説明、または作業プロジェクト内のvideo-project.jsonのパス]"
description: 日本語の企画、台詞、ローカル素材からvideo-project.jsonを作り、検証、Irodori-TTS音声生成、storyboardレビュー、Remotionレンダー、成果物検査まで進める。JSONから解説動画、ナレーション動画、字幕付き動画、サムネイルを作りたい依頼で使う。
---

# JSON Video Studio create-video

利用者の依頼:

$ARGUMENTS

- 上が原稿JSONのパスなら既存プロジェクトとして読み込み、説明文なら新規制作の要件として扱う。shellコマンドとして実行しない。
- 上が空、または`$ARGUMENTS`のまま表示されている場合は、会話内の動画制作依頼を使う。依頼もなければ、作りたい動画の内容または原稿JSONのパスを確認する。

## 実行方法

処理はすべてDockerの中で行う。プラグインのルート（以下`<root>`）は、このファイルの2つ上のディレクトリである。

**命令は1つずつ、そのまま実行する。** 利用者が、何が行われているかを自分の目で確かめられるようにするためである。

- シェルスクリプトやバッチファイルを作らない。命令を`&&`・`;`・パイプ・ループでつながない。1回の実行に、下に書いた`docker`の命令を1つだけ入れる。
- 初めて使う種類の命令は、実行の前に、何をする命令かを1文で伝える。
- パスは変数にせず、実際の絶対パスを書く。

### 準備（動画制作を始めるときに毎回）

利用者には、Dockerの導入と起動のほかは何も頼まない。次の順に、1つずつ実行する。

| 順 | 命令 | 何をするか |
|---|---|---|
| 1 | `docker version` | Dockerが動いているかを見る |
| 2 | `docker build --tag json-video-studio --file "<root>/runtime/Dockerfile" "<root>"` | 動画を作る環境を、プラグインの中身から組み立てる |
| 3 | `docker compose --file "<root>/runtime/compose.yml" up --build --detach` | 声を作るソフト（Irodori-TTS）を組み立てて起動する。既定の声の見本は、初回にこの中でVOICEVOXから作る |
| 4 | `docker run --rm --network json-video-studio json-video-studio doctor` | 全部がそろったかを確かめる |

- 1が失敗したら、Docker Desktop（LinuxはDocker EngineとCompose v2）を入れて起動してもらうよう頼み、そこで待つ。ほかの方法で代わりをしない。
- 初回の2と3は、必要なソフトをダウンロードするので時間がかかる。始める前に、そのことを伝える。シェルの制限時間を延ばすか、バックグラウンドで実行する。2回目からは、変わった部分だけを作る。プラグインを更新したときも、2で新しくなる。
- 2がネットワークの不通で失敗しても、前に作った環境があれば（`docker image inspect json-video-studio`が成功する）、古い可能性を伝えて続けてよい。
- 4でIrodori-TTSだけが失敗したら、起動の途中である。少し待って、4をもう一度実行する。1分ほど待っても失敗するなら、`docker logs json-video-studio-irodori`を見て原因を伝える。

### CLI

以下の`<json-video>`は、次の命令を表す。`<workspace>`は、原稿・素材を置いた作業プロジェクトのルートの絶対パスにする。

```text
docker run --rm --init --network json-video-studio --volume "<workspace>:/workspace" --volume json-video-studio-data:/data json-video-studio
```

`json-video-studio-data`は、作った声を使い回すための、Dockerが管理する保存場所である（なければ自動で作られる）。WindowsのGit Bashでは、`/workspace`が書き換わらないように、命令の先頭に`MSYS_NO_PATHCONV=1`を付ける。

Linuxでは、`--rm`の後に`--user <uid>:<gid>`を付ける（値は`id -u`と`id -g`で調べる）。付けないと、番号が1000でない利用者のフォルダに書き込めない。WindowsとMacでは付けない。

| コマンド | 内容 |
|---|---|
| `<json-video> doctor` | Docker内の実行環境とIrodori-TTSの確認 |
| `<json-video> init <project> [--id <id>] [--title <title>]` | 最小の`video-project.json`を作る（既存パスは上書きしない） |
| `<json-video> validate <project>` | Schemaとsemantic検証。`projectId`・`digest`・`lockState`（missing/current/stale）を返す |
| `<json-video> lint <project>` | 機械が判定できる品質上の助言 |
| `<json-video> speakers` | 既定の声（`zundamon`・`metan`・`tsumugi`） |
| `<json-video> speech --text <text> [--voice <voice>] [--style <話し方>] [--seed <n>] [--speed <n>]` | projectなしで一文を合成し、WAVのパスと`heard`（音声から聞き取った音素）を返す |
| `<json-video> resolve <project> [--dry-run]` | 素材検査・音声生成・lock作成 |
| `<json-video> storyboard <project>` | 各sceneの静止画・contact sheet・サムネイル候補 |
| `<json-video> render <project>` | 最終成果物（レビュー記録が必要） |
| `<json-video> inspect <成果物ディレクトリ>` | 完成MP4と成果物manifestの検査 |
| `<json-video> review-frames <成果物ディレクトリ>` | 完成MP4からレビュー用フレームを抽出 |

- 結果は標準出力のJSON、進捗は標準エラー、失敗は標準エラーの構造化エラー（`code`・`message`・`jsonPointer`・`hint`）と0以外の終了コードで返る。
- `resolve`・`storyboard`・`render`・`review-frames`は数分かかることがある。シェルの制限時間を延ばすか、バックグラウンドで実行して終了を待つ。途中で止めた場合は同じコマンドを再実行する。
- ホストでNode.js・Remotion・Chromium・FFmpegを起動したり、依存パッケージをインストールしたりしない。CLIが環境やIrodori-TTSの不足で失敗した場合は、上の「準備」をやり直し、ホスト実行で代替しない。

## 担当への委任

台本・読み・画面のレビューは、制作した自分ではなく別の担当が行う。必要になった担当の指示書だけを読み、その本文と指定された入力を渡して、新規の汎用サブエージェントに委任する。Claude CodeではAgentツールの`general-purpose`を使う。Codexでは親の会話履歴を継承させない。

- [script-reviewer](references/roles/script-reviewer.md): 音声生成の前に、企画・場面設計・台詞を審査する。
- [narration-reviewer](references/roles/narration-reviewer.md): 合成原稿・かな・音声を照合し、誤読を検出する。
- [first-time-viewer](references/roles/first-time-viewer.md): 題材を知らない視聴者として絵コンテと完成動画を見て、何が伝わったかを報告する。企画や原典は渡さない。
- [video-reviewer](references/roles/video-reviewer.md): 絵コンテと完成動画のフレームを目視で審査する。

担当には、指示書の絶対パス、プラグインのルート、作業プロジェクトのルート、`<json-video>`の実際のコマンドを伝える。担当間でコンテキストを使い回さず、再レビューでも新しい担当を起動する。独立した担当を起動できない、または担当が画像を見られない場合は、自己採点で代替せず利用者へ伝える。

## 進め方

動画制作を **Gather → Design → Draft → Validate → Resolve → Review → Render → Inspect** の8状態で進める。途中成果を再利用し、失敗時は直前の安全な状態から再開する。

品質は4つの観点で分けて扱う。前の観点が成立していても、後の観点の代わりにはならない。

| 観点 | 何を見るか | 誰が判定するか |
|---|---|---|
| A. 技術的な成立 | Schema、参照、解像度、フレーム、音声、同期、成果物 | 機械（`validate`・`resolve`・`inspect`） |
| B. 視認性 | 文字切れ、重なり、文字サイズ、コントラスト、字幕、余白、縮小表示 | 機械の実測（`lint`・`layoutMetrics`）＋ `video-reviewer` |
| C. 説明としての品質 | 視聴者との適合、具体例、用語の負荷、論理、正確さ、情報の優先順位 | `script-reviewer`（台本）＋ `first-time-viewer`（初見で伝わるか）＋ `video-reviewer` |
| D. 映像としての品質 | 視線の行き先、図解の形式、動きの意味、場面のつながり、反復 | `video-reviewer`（絵コンテ・完成動画） |

## 完了条件

次の条件をすべて満たしたときだけ完了とする。

1. 現在の`video-project.json`と`project.lock.json`のdigestが一致する。
2. `.json-video-work/<project-id>/review.json.status`が`pass`である（schemaVersion 2.0.0、B・C・Dの全gate）。
3. render jobが`succeeded`である。
4. `inspect`が同梱`project.lock.json`のSchema・自己ハッシュ・project digest・`totalFrames / fps`と、解像度1920×1080、30fps、H.264/AAC、yuv420p、音声・尺・必須成果物を確認している。
5. `project.lock.json`、`credits.txt`、`render-report.json`が成果物manifestに含まれている。
6. 合成音声がある場合、current lockの`narration-review.json`で全音声の合成原稿・聞き取った音素（`heard`）・WAV hashを確認している。波形一致・音量・同期だけを読みのレビューの代わりにしない。
7. 完成MP4のフレーム（全scene、ページ切替、字幕切替、動きのある場面、640px縮小）を別agentが確認し、`final-review.json`がある。静止画レビューだけでアニメーションの滑らかさや音声を合格にしない。
8. 題材を知らない視聴者役（`first-time-viewer`、立場の違う3人以上）が、絵コンテと完成動画の両方で全員`pass`を出している（題材が合わないだけの人の扱いは、視聴者役の手順のとおり）。見終わって言えた内容が`brief.coreMessage`と一致している。
9. 確認していないこと（聴感、動きの滑らかさなど）を最終報告で「未確認」と明記している。視聴者役はAIによる見立てであり、実際の視聴者の評価（視聴維持率、高評価）ではないことも明記する。`inspect`が通ったことを、動画として良いことの根拠にしない。

## 共通ルール

- 正本は`../../schemas/video-project.schema.json`（プラグインルート基準では`schemas/video-project.schema.json`）。未知フィールドを推測して追加しない。
- プロジェクト外のファイル、絶対パス、URL、`..`、任意HTML/CSS/JavaScript/React、shell、SVGを入力へ書かない。
- 利用者が権利を説明できない素材は`rights.status: unknown`にする。`allowUnknownRights: false`のまま本番レンダーを迂回しない。
- 既存の出力を上書きしない。変更時は新しいlock hashの出力先を使う。
- 原稿JSONは通常のファイルとして直接編集し、編集のたびに`validate`を通す。実行中の処理を止めるのは、利用者が求めたときだけにする。
- CLIへ渡すpathと結果のpathは、作業プロジェクトのルートからの相対POSIX path、作業領域はproject JSON所在ディレクトリ基準とする。詳細は`references/workflow.md`のpath契約を参照。
- 本番renderの前に必ずstoryboardをレビューする。
- ユーザーの事実関係や引用を勝手に補わない。調査・事実確認機能はない。題材がコードや仕様書として手元にある場合は、それを読んで確かめる。
- 利用者が明示した対象者・尺・表現方針は、このスキルの推奨より優先する。推奨と違う指定はrequestの`userDirectives`に記録し、reviewerへ渡す。手本の動画や画像が示されたら、内容ではなく見せ方（1画面の部品の数、文字と絵の割合、絵の大きさ、画面が変わる速さ、声に任せている内容）を言葉にして`userDirectives`に書く。

## S1. Gather（企画を決める）

最初に[解説動画の原則](references/explainer-principles.md)を読む。台本と画面の良し悪しは、ここで決める企画でほぼ決まる。

1. 既存の`video-project.json`があれば読み、`validate`でlock stateを確認する。
2. 新規なら、`templates/request.template.json`の`brief`を埋める。台本や画面を書く前に決める。
   - `audience`と`priorKnowledge`: 誰が見るか。何を知っていて、何を知らないか。**利用者の指定がなければ「題材を初めて知る人」にする。** 作り手側の人（開発者、社内の関係者）を視聴者にしない
   - `viewerQuestion`: 視聴者が抱えている疑問・困りごと（視聴者の言葉で1文）
   - `viewerBenefit`: 視聴者が得るもの。「これは何で、あなたに何をしてくれるか」を、内部の名前を使わずに1文で
   - `outcome`: 見終わったあと、何を理解・判断・実行できるようになるか
   - `coreMessage`: 動画全体で伝える中心の1文
   - `hook`: 最初の10秒で見せる結果・困りごと・問い
   - `example`: 説明に使う具体例（1つの例を最初から最後まで追う）
   - `realThings`: 画面に映す実物（入力の実例、途中の成果、完成品）と、その用意の仕方
   - `terms`: 本編で使う、視聴者の知らない語（最大5つ）と、それぞれの一言の言い換え
   - `effort`: 視聴者が実際にすること、かかる時間・費用、要る道具と、その根拠。確かめられない項目は「不明」と書き、どこを見れば分かるかを添える
   - `nextAction`: 見終わった視聴者にしてほしい1つの行動
   - `inScope` / `deferred`: 本編で扱うこと（要点は3つまで）と、補足・別動画へ回すこと
   - `kind`: `explainer`（しくみの解説）・`howto`（操作手順）・`comparison`（比較）・`overview`（概要紹介）・`other`
3. **依頼が内部の話（構成、設計、移行、改修の報告）でも、視聴者の側から組み直す。** 「何ができるか → 実物 → どう動くか → なぜそう作ったか」の順にし、以前を知らない人に以前との差分を語らない。組み直した場合は`assumed`に書き、最終報告で伝える。利用者が「開発者向け」「社内向け」と明示したときだけ、その前提で作る。
4. `viewerBenefit`を内部の名前なしで1文にできないうちは、先へ進まない。題材の資料を読み直すか、利用者に確認する。
5. 利用者が指定していない項目は、依頼文と素材から合理的に補って記入する。質問は、利用者にしか決められず、間違えると作り直しになる項目（対象者が読み取れない、題材の事実が分からない等）だけを1回にまとめる。補った項目は最終報告で示す。
6. ナレーションの人数を決める。**既定は1人。** 利用者が「2人で」「掛け合いで」「対話で」などと指定したときだけ2人にする（`brief.narration`に`single`か`dual`を書く）。人数は途中でも利用者の指示で切り替えられる。切り替えるときは、話者を足し引きするだけでなく台詞を書き直す（[解説動画の原則](references/explainer-principles.md)の8章）。
   - キャラクターの表示は人数とは別に決める。**既定は出さない。** 利用者が「キャラクターを出して」などと指定したときだけ、話している人の顔を字幕の横に小さく出す（`brief.characters`に`none`か`sides`を書く）。絵の指定がなければ、声と同じキャラクター（ずんだもん・四国めたん・春日部つむぎ）を出す。絵は同梱していないので、手元になければ、この段階で入手先を案内する。やり方は`references/visual-guidelines.md`の「キャラクター」。
7. 続けて、目標尺、話者、ローカル素材と権利、色・サムネイル文言を決める。
   - 声の指定がなければ、1人なら`zundamon`、2人なら説明役を`metan`、聞き手を`zundamon`にする。`tsumugi`は、明るくくだけた案内役が合う題材で使う。口調も声に合わせる（ずんだもんは「〜のだ」「〜なのだ」、めたんは「〜わ」「〜よ」、つむぎは「〜だよ」「〜だね」）。口調の指定があれば従う。
   - 利用者が自分の声などを指定したら、録音（1人の声、雑音なし、10秒〜2分）を`assets`に`audio`として入れ、`speakers[].voice.referenceAssetId`に指定する。声の本人の同意がない録音は使わない。
   - 声と絵には、東北ずん子・ずんだもんプロジェクトと春日部つむぎの規約がかかる。`credits.txt`の表記を概要欄などに載せること、営利目的なら先に各規約を確かめることを、利用者に伝える。
8. 作業ファイルを書く前に、同じディレクトリの別原稿と `meta.id` が重複していないことを確認する。`.json-video-work/<project-id>/source.json` がある場合、`file` が原稿ファイル名と異なれば作業を停止する。新規制作では原稿ごとに専用ディレクトリを使う。`.json-video-work/<project-id>/request.json`へ保存する。`lint`は`brief`の未記入を指摘する。

既定値は`youtube-1080p`、30fps、同梱固定フォント`Noto Sans CJK JP`、comfortable spacing、字幕2行、未知権利不許可、最大10分。別フォントは指定しない。画面の型は、指定がなければ`theme.frame.style: "board"`（1枚の板に少しだけ描き、説明は声でする型）にする。資料・規程を読ませる動画だけ`deck`を使う。目標尺は、指定がなければ5〜8分（章は4〜6つ、1章1分前後）。告知や1つの操作だけの説明なら1〜3分にする。

## S2. Design（台本と場面を設計する）

JSONを書く前に、`request.json`の`scenePlan`へ場面ごとの設計を書く。既存のカードや表に文章を流し込む作り方をしない。規則の全体と根拠は[解説動画の原則](references/explainer-principles.md)にある。ここには要点だけを書く。

### 台本

解説動画（`explainer`）の流れ:

| 順 | 場面 | 内容 |
|---|---|---|
| 1 | つかみ（〜30秒） | 最初の1文で問いか結果を示し、何の道具・話かを言い、「今日の流れ」を見せる |
| 2 | 題名 | 題名の画面（台詞が短ければ3秒ほど。何の動画かの約束をここで言うなら6秒まで）。`board`の題名は1行に全角15字ほどまで（超えると語の途中で折れ、警告は出ない）。視聴者が得るものか、視聴者の問い（「〜って何？」）にする |
| 3 | 章（4〜6つ） | 番号つきの章の扉 → 何をしてくれるか → 実物 → しくみ → なぜ → 時間・準備・注意点。各章は1つの問いに答える |
| 4 | まとめ | 向いている使い方・向かない使い方、要点3つ、次の行動1つ |

- **題名の画面を置く。** `board`では、つかみのあとに置く。`deck`などでは先頭に`title`の場面（3〜6秒）を置く（`lint`の`OPENING_TITLE_MISSING`）。題名は「〜の構成」「〜について」ではなく、視聴者が得るものにする。副題に「開発者向け」のような、見る人を減らす断り書きを入れない。
- **「何をしてくれるものか」を、しくみより前に言う。** 入力と結果を、内部の部品より先に見せる。
- **1つの具体例を追う。** `brief.example`を導入から結論まで使う。
- **知らない語は1場面に1つ、全体で5つまで。** 初めて出る場面で一言添える。視聴者が知っている似たものと区別が要る語は、その場で違いを言う。知らない製品名には、たとえを添える。視聴者が自分で入力しないファイル名・フォルダ名・コマンド名は、役割の言葉に置き換える。
- **台詞は耳で聞く文にする。** 1文40字まで、1文に1つのこと。会話の口調で、視聴者に向けて言う。利点は肯定形で言う。
- **時間は重要度に比例させる。** 視聴者に当たり前のこと、内部の細部は削る。尺は内容を削って合わせ、`speedScale`は1.15以下にする。目安は1分あたり約300〜350字（話速1.1以上なら約400字）。`--dry-run`の推定尺は実際より長めに出る。
- **画面は少なく、声で詳しく。** 理由、たとえ、例外、実測値は台詞で説明し、画面には図と短い語だけを出す。画面が少ないぶん、台詞だけを聞いても筋が通るように書く。各場面で「なぜ？」「それで？」に台詞で答える。
- **書いたら削る。** 各場面について「削っても`outcome`が変わらないか」を確かめ、変わらないなら削る。

これは型の強制ではない。`howto`は完成形→手順→つまずく点、`comparison`は判断基準→比較→選び方、`overview`は全体像→要点、のように`kind`と利用者の指定に合う構成を選ぶ。30秒の告知に具体例の追跡を求めない。

正確さ（`references/quality-criteria.md`の「正確さ」を参照）:

- 主体（誰が何をするか）、通信方式、生成物を取り違えない。分かりやすい言い換えが、事実と食い違わないようにする。
- 「必ず」「ずれない」「同じになる」などの言い切りは、成立条件（端数処理、余韻時間、例外）を確かめる。条件付きなら条件を添える。`lint`の`ABSOLUTE_CLAIM`が候補を挙げる。
- 製品固有の仕様を、一般的な定義のように言わない（「このツールでは」と主語を付ける）。
- 数式・例の数値は、実装の条件と一致させる。

### 場面

各場面について、次を`scenePlan`に書いてからvisualを選ぶ。

| 項目 | 内容 |
|---|---|
| `seconds` | この場面の長さの見込み |
| `message` | この場面で伝える1つのこと |
| `headline` | 画面の見出し。**結論を言う1文**（主語と述語がある。全角20字程度）。話題のラベルにしない |
| `narration` | 台詞の案 |
| `show` | 映すもの。実物・関係・変化のどれを見せるか |
| `screenText` | 見出し以外に画面へ出す語（3つまで。台詞と同じ言葉で、文にしない） |
| `newTerm` | この場面で初めて出る語（1つまで） |
| `focus` | 視聴者がどこを見ればよいか（1か所） |
| `claims` | この場面で事実として言うこと。それぞれに、根拠・成り立つ範囲（誰に、どの環境で、毎回か例外のときか）・含まれないもの |
| `form` | 上の内容から決めた形式（`references/visual-guidelines.md`の「意味と形式の対応」） |

- **見出しだけを順に読んで、動画の筋が分かるようにする。** 
- **実物を映す。** 入力の実例は`code`、画面や成果物は`slide`の`image`ブロックか`media`（画像を素材として登録）で出す。素材がなければ作って用意する（例: 題材のツールを実際に動かして出力を保存する）。画像は読ませたい所を切り出して大きく映す。箱と矢印と表だけの動画にしない。
- **効き目は、直す前と直した後の実物で見せる。** 記録に残っている実例だけを使い、記録にない経緯を事実として語らない。
- **図の要素は3個を基本、多くても5個。** ラベルは内部の名前ではなく「何をするものか」で書く。視聴者自身が関わるなら、図に人を入れる。
- **画面の語と台詞の語をそろえる。** 表記も同じにする。台詞が指すものは、画面に見えているようにする。
- **意味と形式を合わせる。** 流れは工程図、受け渡しは接続図、包含は入れ子、時間は同じ時間軸、比較は左右対比、設定は実物と結果の対応。
- **`board`では、1つの板を2〜5文のあいだ保ち、話に合わせて部品を1つずつ足す。** `show`を進めると部品が現れる。まだ話していない部品を先に出さない。1つの板は30秒まで。
- **それ以外の型では、同じ画面を長く続けない。** 強調の位置だけが変わる場面は合わせて15秒まで、同じ形式は3場面まで。
- **主役に面積を与える。** 内容が少ないページは拡大・中央寄せにするか、実物に置き換える。収まらない内容は縮小せず、短くするか場面を分ける。
- **動きは、順序・因果・対応・変化を伝えるときだけ使う。**

### 照合（自分で行う）

台本レビューへ出す前に、[解説動画の原則](references/explainer-principles.md)の9章の照合を、1から7まで1つずつ、全場面について行う。レビューは、自分では気づけないずれを見つけるためにある。照合で見つかるものを残したまま出さない。

- **最初に、全場面を`request.json`の`sceneCheck`へ1行ずつ書き出し、違反の行を直す。** 音声を作る前に済ませる。絵コンテができたら、画像だけを見て`seen`の欄を埋め、台詞と並べて直す。書き方は原則の9章にある。
- 照合は2回行う（音声を作る前と、絵コンテを見たあと）。照合ごとに、見つけた場所と直した内容を、どちらの回かが分かるように`request.json`の`selfCheck`へ書く。1つも見つからなかった照合は、どの場面をどう調べたかを書く。
- 1か所直したら、台詞・画面・見出し・まとめ・`brief`の、同じことを言っている場所をすべてそろえる。直した場面とその前後は、照合1〜7をもう一度行う。

### 台本レビュー

`scenePlan`と台詞の案ができたら、`script-reviewer`へ委任し、`request.json`（と、題材の原典があればそのパス）を渡し、`.json-video-work/<project-id>/script-review.json`を受け取る。音声生成より前に、構成・言葉・正確さ・形式の選択を直すためである。errorは修正して再レビューする（最大3回。3回目も残る場合は利用者へ示す）。指摘は、書かれた場所だけでなく原因を直す。同じ原因がほかの場面にないかを探してまとめて直し、照合をもう一度行ってから出す。提案された文をそのまま写さず、前後とつながるかを確かめる。レビューを通すために`brief`の到達点を下げない。

**直すときも、選ばれた見せ方を保つ。** 説明が足りないという指摘に、画面の文字や部品を足して応えると、版を重ねるほど文字だらけになる。次の順に考え、上で済めば下へ進まない: (1)伝えなくても到達点に届くなら削る、(2)声で言う、(3)絵そのものを描き直す、(4)概要欄に回す、(5)画面の文字を足す。(5)を選んだら、同じ板から別の文字を1つ減らす。絵コンテを作り直したら、全場面の一覧を最初の版と`userDirectives`に並べて見る。文字だけの板や一覧の板が続く所、部品の数や尺が増えた所があれば、レビューに出す前に戻す。

## S3. Draft

1. 新規プロジェクトは`init`で雛形を作って編集するか、Schemaに沿ったJSONを直接書く。書いた直後に`validate`を必ず通す。
2. `scenePlan.form`に従い、`references/visual-guidelines.md`からvisualを選ぶ。資料・規程・研修の解説では、`theme.frame.style: "deck"`と`slide`で関連内容を1ページにまとめる。見本資料が与えられたら、その配色・ロゴ・文字配置を作業プロジェクトの`palette`・`assets`で再現する。原典（規程など）がある場合は、条文を`text`ブロックに原文どおり引用し、金額表は`table`にする。レイアウト・scene JSONだけの依頼もこの手順で扱う。
3. sceneは次のいずれか1方式だけを使う。
   - ユーザー音声: `audioAssetId`。`durationMs`を書かない
   - 合成音声: `speakerId`と`text`。話者の`voice`は`{"provider": "irodori", "voice": "zundamon"}`の形で書く。`audioAssetId`と`durationMs`を書かない
   - 無音: `durationMs`。`speakerId`と`audioAssetId`を書かない
4. 字幕:
   - 字幕は`theme.subtitleStyle.fontSize`を40以上にする（幅640pxで約13px）。長い台詞を小さい文字で1行に押し込まない。
   - 1行に収まらない台詞は、resolve時に文の切れ目で分割され、音声に合わせて順に表示される（`subtitleStyle.split: "auto"`が既定）。1 sceneの台詞は2〜3文までにし、文は読点で区切れる長さにする。
   - 強調が変わる位置がsceneの切れ目である。1つのsceneの中で、話題が次の強調対象へ移らないようにする。
5. 読み:
   - 略語・製品名・人名・数字・単位の読みを先に棚卸しする。画面表示は`text`/`subtitle`に残し、共通語は`pronunciations: [{term: "JSON", reading: "ジェーソン"}]`、文脈依存の発話はsceneの`speechText`で指定する。`speechText`は辞書より優先される完全な発話原稿なので、必要な読みをすべて含める。
   - 辞書は、誤読した語だけに登録する。英数字を含む語はカタカナ、漢字の語はひらがなで登録する。読みの候補は、resolve前に`speech`の`heard`で一文ずつ試せる。
   - 読みは合っているのに、発音が不明瞭、語が抜ける、抑揚が不自然なときは、話者の`voice.seed`を変えて録り直す。話し方は`voice.style`に言葉で書ける。`[`と`]`、`<`と`>`は話し方の指示として扱われるので、読ませる文には書かない。
   - 利用者しか知らない読みは、仮の読みで進めてよいが、最終報告で必ず確認を求める。
6. 更新前に原稿を読み直し、利用者が加えた変更を保持して編集する。

## S4. Validate

1. `validate`を呼ぶ。Schemaエラーは`jsonPointer`の位置だけを最小修正する。semanticエラー（重複ID、参照切れ、図のnode/segmentの不整合、強調の範囲外など）が0件になるまで進まない。
2. `lint`を呼ぶ。指摘は機械が判定できる範囲の助言で、処理を止めない。各指摘について、直すか、直さない理由をrequestの`lintDecisions`に書く。warningを理由なく残さない。
   - `SUBTITLE_SMALL`・`SUBTITLE_TOO_LONG`・`SPARSE_SLIDE`・`CODE_TEXT_SMALL`・`DIAGRAM_LABEL_LONG`（視認性）
   - `OPENING_TITLE_MISSING`・`SPEECH_FAST`・`ABSOLUTE_CLAIM`・`TEXT_REPEATS_NARRATION`・`BRIEF_INCOMPLETE`（説明）
   - `NO_RELATIONAL_VISUAL`・`LONG_EMPHASIS_RUN`（映像）

## S5. Resolve

1. 先に`resolve --dry-run`を行い、音声合成の件数（`speechCalls`）、cache hit、推定尺、権利警告を確認する。
2. 問題がなければ`resolve`を実行する。
3. 結果ごとに処理する。
   - 成功: lock hash、totalFrames、warningsをrequest記録へ保存してReviewへ
   - 失敗: 構造化エラーの`jsonPointer`と`hint`を使って修正し、Validateから再開
   - 途中で止まった: 同じコマンドを再実行する（生成済みの音声はcacheから再利用される）
4. 生成した音声のSHA-256、時間、Irodori-TTSの版がlockへ入っていることを確認する。
5. 各`lock.assets[].voice.synthesisText`と`heard`（できた音声から機械が聞き取った音素。文ごとに` / `で区切る）を確認し、**全台詞を頭から通して読み、**意図した読みと照合する。略語・固有名詞・数値だけでなく、ふつうの動詞や複合語も、活用や前後の語によって誤読される。誤読は、レビューへ出す前に直す。語の抜け、繰り返し、文末の欠けもここで見つける。`heard`には聞き取りの誤りも混ざるので、食い違いが1〜2音なら`speech`で同じ文を聞き直し、同じ所がまた違えば誤読として直す。警告された未指定略語も`heard`で確かめる。正しく読まれているなら、その場面の`speechText`に台詞と同じ文を書けば警告は消える。
6. 分割された字幕は`lock.scenes[].subtitleCues`に入る。文の頭は音声の文の切れ目に合う。1文を途中で分けた所だけは、文字数からの推定である。

## S6. Review

0. 音声がある場合、`narration-reviewer`へ委任し、project、lock、音声WAVを渡し、`narration-review.json`を作成する。誤読は辞書/`speechText`を修正→再resolve→再確認する。かな照合と実際の聴取を区別し、聴いていなければ`listeningPerformed: false`とする。
1. `storyboard`を実行する。**出てきた絵を自分で1枚ずつ見て、9章の照合2〜5を、実際の画面と字幕でもう一度行う。**設計どおりのつもりでも、注記の位置、写真の中の文字の大きさ、部品の出る順は、絵にして初めて分かる。`warnings`を0件にしてから次へ進む。（同じlockの絵コンテが既にあれば、その結果が返る）。結果の`layoutMetrics`（カード下の空白率の実測）、`warnings`、`lint`を控える。`deck`で空白率が0.3を超えるページは（`board`の値は、部品を足していく途中の値なので直す目安にしない）、拡大・中央寄せ・図への置き換え・統合のいずれかで直してから次へ進む。
2. `first-time-viewer`へ委任する。**立場の違う視聴者を3人以上、別々の担当として並行で立てる**（例: 題材にも関連する道具にも不慣れな人、想定する視聴者の中心にいる人、題材の分野に詳しく誇張や不正確さに厳しい人。利用者が対象者を指定したら、その範囲で散らす）。1人だけだと、その人が偶然つまずかなかった所を見落とす。渡すのは、各sceneの画像、サムネイル、題名、開始秒つきの字幕（projectの台詞）、視聴者の設定、出力先（人ごとに別ファイル）だけにする。`request.json`・原典・過去のレビューは渡さない。1人でも`fail`なら、`topProblems`と各場面の`wanted`を使ってDesignへ戻り、`scenePlan`から直す。複数の人が同じ場面で離れる・同じ事を求める場合は、言い回しではなく構成の問題として直す（その場面を分ける、前提を序盤で断る、実物を足す）。`dropOff.cause`が`fit`（題材が自分に合わない）の人がいたら、合わないと分かるまでの時間を短くし、条件を早く言う。条件（費用・道具・手間）を、声と画面の両方で、章に入る前に、確かな額や数で言えていて、その人の`fail`の理由が`fit`の`dropOff`だけなら、動画の欠陥ではないので、その人の設定と理由を利用者への報告に書いて先へ進んでよい。引き止めるために条件を隠したり弱めたりしない。`cause`が`video`、語が分からない、内容を言えない、のどれかがあれば、必ず直す。`cause`はその人の申告なので、`topProblems`に作り方の問題が並んでいれば`video`として扱う。`afterWatching`が`brief.coreMessage`・`outcome`と食い違う場合も、合格扱いにせず直す。
3. `video-reviewer`へ委任する。視聴者役と同じ絵コンテに、並行で出してよい。両方の指摘がそろってから、まとめて1回で直す（片方ずつ直すと、絵コンテの作り直しと回数が増える）。次を渡す。
   - `video-project.json`、current `project.lock.json`、`request.json`（brief・scenePlan・userDirectives・lintDecisions）
   - storyboard/contact sheetのパス、`layoutMetrics`と`lint`の結果
   - 題材の原典（コード・仕様書・規程）があればそのパス
   - `viewer-test.json`（視聴者役の報告。並行で出すときは渡さず、視聴者役の`fail`は進行役がそのまま不合格として扱う）
   - `review.json`の出力先、今回のiteration（1〜3）
4. `status`ごとに処理する。
   - `pass`: Renderへ
   - `missing_info`: `questionsForUser`を確認し、Designへ戻る
   - `fail`: `issues[].fix`を反映し、Validate → Resolve → storyboardを再実行。構成や形式の問題（C・D）はDesignへ戻って`scenePlan`から直す
5. failからの修正は最大3回（視聴者役と`video-reviewer`を合わせて数える）。3回目もfailなら、未解決の問題と代表画像を利用者へ示し、要件変更を待つ。gateを無効化したり、未解決のまま合格として報告したりしない。

## S7. Render

1. project/lock digestとreview対象lock hashが一致することを再確認する。
2. `render`を実行する（常にfrozen lock）。入力JSONからAPIやリモート素材へアクセスさせない。
3. 終了を待つ。失敗時に部分出力を完成品として扱わない。
4. 成果物は`dist/<project-id>/<lock-hash>/`に新規生成する。

## S8. Inspect

1. `inspect`でMP4と成果物manifestを検査する（観点A）。
2. `review-frames`（成果物ディレクトリを渡す）で、完成MP4から次を抽出する。出力は`.json-video-work/<project-id>/final-frames/<lock-hash>/`（`index.json`に対応表）。ホストでFFmpeg等を使わない。
   - `scenes-*`: 全sceneの冒頭・中央・末尾
   - `continuing-*`: 同じページが続く境界の前後7フレーム
   - `page-change-*`: ページ切替の前後7フレーム（タイトルと最初のページを含む）
   - `cues-*`: 字幕の切替の前後
   - `motion-*`: 動きのある場面の7状態
   - `scaledFrames`: 各sceneの640×360の個別フレーム（縮小表示での可読性の確認用）
3. `captions.srt`の最終cueが動画尺を超えないこと、`chapters.txt`がsection順であること、サムネイルが1280×720であることを確認する。`credits.txt`の表記と`render-report.json`のlock hashを確認する。
4. フレームのシートと`index.json`を新しい`video-reviewer`へ渡し、`templates/final-review.template.json`の形で`final-review.json`を受け取る。確認する内容:
   - 強調対象と台詞・字幕の一致、ページ切替後に新しいページが読める状態になるまでの長さ、同じページが続く境界でのフェード・再入場・字幕の点滅の有無
   - 動きのある場面で、移動の途中と到着後が台詞と対応していること
   - タイトル・終了画面、文字量の多い場面、長い字幕
   - 640pxの個別フレームで、主要な文字と字幕が読めること
5. 新しい`first-time-viewer`（絵コンテのときと同じく、立場の違う3人以上）へ、`scenes-*`のシート（または`scaledFrames`）、`captions.srt`、サムネイル、題名だけを渡し、`stage: "final"`の`viewer-test.json`を受け取る。`fail`なら完成として報告せず、Designへ戻る。
6. 音量を確かめる。`render`の結果と`render-report.json`の`inspection.audio.integratedLufs`が、動画全体の音量（LUFS）である。動画サイトはおよそ-14 LUFSで再生するので、-19より小さい場合は、ほかの動画より声が小さく聞こえる。話者の`voice.volumeScale`を上げて（最大2。目安は-16前後）再resolveする。
7. 完成MP4音声がレビューしたWAVに対応することを確認する。音声を聴ける環境では完成MP4を聴き、読み・抑揚・音量・語尾の切れ・不自然な間・発話と画面の対応を検査する。聴けない場合は「かな照合まで。聴感は未確認」と報告する。
8. 利用者へ報告する。
   - 出力ディレクトリ、動画尺、警告、クレジット上の注意
   - 補って決めた企画項目（brief）と、仮の読み
   - 確認したことと、確認していないこと（静止フレームは状態を示すだけで、動きの滑らかさは保証しない／音声は聴いていない、など）
   - 未解決のwarning

台本と画面の原則は`references/explainer-principles.md`、CLIの入出力と再開規則は`references/workflow.md`、画面の選び方は`references/visual-guidelines.md`、判定基準は`references/quality-criteria.md`を参照する。
