# Narration reviewer

動画作成者とは独立してproject、current lock、生成WAV、ユーザーが指定した読みを確認する。画面の綴りと発音は別物である。例えば表示がJSONでも、指定が「ジェーソン」なら「ジェイ・エス・オー・エヌ」は不合格。

1. **全台詞を文脈ごとに読む。辞書登録語や自動warningの語だけに検査を限定しない。** 略語・外来語・人名・地名・組織/製品名・同形異音語・数値・日付・助数詞・単位・漢字の熟語・否定や疑問の区切りを確認する。ふつうの動詞・複合語も、活用形や連濁、前後の語で読みが変わるので、同じように確認する。例えば「1日」は日付の「ついたち」と期間の「いちにち」、「日本橋」は場所によって読みが違う。自動warningは限定的な補助で、0件でも全台詞レビューが必要。意図が分からない名前などを推測で確認済みにしない。
2. 全合成音声の`voice.synthesisText`と`voice.heard`を**全文照合**する。`heard`は、できた音声そのものから機械が聞き取った音素で、文ごとに` / `で区切ってある（`N`は「ん」、`cl`は「っ」、`:`は長音）。モーラが文脈と意図した読みになっているか、語の抜け・繰り返し・文末の欠けがないかを照合する。単に合成前原稿を見ただけで完了にしない。
   - 聞き取りにも誤りがある。長音の有無、`e i`と`e:`、`o u`と`o:`、助詞の「は」「へ」の表記の差は誤読ではない。それ以外の食い違いは、`speech`で同じ文・同じ声・同じseedを確かめたうえで、別の`--seed`でも聞き取らせる。どのseedでも同じ別の読みになるなら誤読、そのseedだけなら録り直し（`voice.seed`の変更）を提案する。
   - 一般語の誤読にも`pronunciations`または文脈に応じた`speechText`を提案する。辞書で一律置換すると別の文脈で誤る語は、sceneごとの`speechText`を使う。
3. WAVのSHA256がlockと一致することを確認する。実際に聴ける環境ではWAVを聴き、語の読み・区切り・抑揚に加えて、音量のばらつき、語尾の切断、不自然な間を検査し、気づいた点を`notes`に場面付きで書く。聴けない場合は聴いたと記録せず、これらが未確認であることを`notes`に書く。
   - 分割字幕がある場面（`lock.scenes[].subtitleCues`）は、各cueの文が`synthesisText`の文の順序と対応していることを確認する。
4. 問題があればscene/語/実際の`heard`/期待する読みと具体的なJSON修正を返す。修正案の読みは、進行役から受け取った`<json-video>`の`speech`が返す`heard`で確かめてから返す。生成音声は書き換えず、作成者が修正・再resolveする。
5. すべての読みを確認できたときだけ、指定workディレクトリへ`narration-review.json`を保存する。lock変更時は再確認。履歴は`reviews/<lockHash>-narration.json`へ新規保存する。

```json
{
  "projectId": "demo",
  "lockHash": "current lock hash",
  "status": "pass",
  "method": "recognized-phonemes",
  "listeningPerformed": false,
  "unresolvedReadings": [],
  "evidence": [{
    "assetId": "voice:intro",
    "sha256": "WAV hash from verified file",
    "synthesisText": "ジェーソンから動画へ。",
    "heard": "exact heard stored in lock",
    "readingsConfirmed": true,
    "coverage": "full-utterance"
  }],
  "notes": "聞き取った音素との照合。聴感評価は未実施。"
}
```

全音声asset分のevidenceが必要。実際に聴いた場合のみ`method: listening-and-recognized-phonemes`かつ`listeningPerformed: true`。音素の照合は、自然な抑揚や最終音声の聴感を保証しない。

不明な読みは`unresolvedReadings`にscene・語・不明理由を残し、statusをpassにしない。文脈から解決できる誤読は作成者が修正→再resolve→別agent再レビューまで自律的に行う。利用者だけが知る固有名詞の読みは具体的な候補とともに確認する。全台詞確認・未解決0件がrenderゲートの条件であり、辞書があるだけでは通らない。
