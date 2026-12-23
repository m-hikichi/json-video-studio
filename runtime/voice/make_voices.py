"""Build the default Irodori-TTS voices from short VOICEVOX clips (image build only)."""
import json
import pathlib
import subprocess
import sys
import time
import urllib.parse
import urllib.request

ENGINE = "http://127.0.0.1:50021"
# voice id: (VOICEVOX "normal" style id, reference lines in the character's manner)
VOICES = {
    "zundamon": (3, [
        "こんにちは、ぼくはずんだもんなのだ。今日は、みんなが気になっていることを、いっしょに見ていくのだ。",
        "まずは、全体の流れをつかむのだ。細かいところは、あとからゆっくり確かめればいいのだ。",
        "えっ、そんなに簡単なのだ？それなら、ぼくにもできそうなのだ！",
        "ここが一番大事なところなのだ。写真と見くらべながら、順番に進めていくのだ。",
    ]),
    "metan": (2, [
        "こんにちは、四国めたんよ。今日は、知っておくと役に立つ話を、わかりやすく紹介するわね。",
        "まずは、全体の流れを見てみましょう。細かいところは、あとからゆっくり確かめれば大丈夫よ。",
        "いい質問ね。実は、そこには、ちゃんとした理由があるの。",
        "ここが一番大事なところよ。写真と見くらべながら、順番に進めていきましょう。",
    ]),
    "tsumugi": (8, [
        "こんにちは、春日部つむぎです。今日は、みんなが気になっていることを、いっしょに見ていくね。",
        "まずは、全体の流れをつかもう。細かいところは、あとからゆっくり確かめれば大丈夫だよ。",
        "えっ、そんなに簡単なの？それなら、あーしにもできそう！",
        "ここが一番大事なところだよ。写真と見くらべながら、順番に進めていこうね。",
    ]),
}


def post(path, body=b""):
    request = urllib.request.Request(ENGINE + path, data=body, headers={"content-type": "application/json"})
    with urllib.request.urlopen(request, timeout=300) as response:
        return response.read()


def main(output):
    output.mkdir(parents=True, exist_ok=True)
    engine = subprocess.Popen(["/opt/voicevox_engine/run", "--host", "127.0.0.1"])
    try:
        for _ in range(120):
            try:
                urllib.request.urlopen(ENGINE + "/version", timeout=2).close()
                break
            except OSError:
                time.sleep(1)
        for name, (style, lines) in VOICES.items():
            clips = []
            for index, line in enumerate(lines):
                query = json.loads(post("/audio_query?" + urllib.parse.urlencode({"text": line, "speaker": style})))
                query["outputSamplingRate"] = 48000
                clip = pathlib.Path(f"/tmp/{name}-{index}.wav")
                clip.write_bytes(post(f"/synthesis?speaker={style}", json.dumps(query).encode()))
                clips.append(str(clip))
            subprocess.run(["irodori-cpu", "voice", *clips, str(output / f"{name}.gguf")], check=True)
    finally:
        engine.terminate()
        engine.wait()


main(pathlib.Path(sys.argv[1]))
