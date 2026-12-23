"""HTTP front of irodori-cpu: speech, where each sentence ends, and the reading heard in the audio."""
import base64
import hashlib
import http.server
import io
import json
import pathlib
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import wave

import numpy
import torch
from transformers import AutoProcessor, HubertForCTC

MODEL = "irodori-tts-v5-mf"
RECOGNIZER = "prj-beatrice/japanese-hubert-base-phoneme-ctc-v4"
IRODORI = "http://127.0.0.1:8081"
VOICES = pathlib.Path("/voices")
VERSION = subprocess.run(["irodori-cpu", "--version"], capture_output=True, text=True, check=True).stdout.strip() + f" {MODEL}"
# Audio is cached under this version, so it also names this code and the bundled voices (registered ones are named by a hash).
VERSION += " " + hashlib.sha256(b"".join(path.read_bytes() for path in [pathlib.Path(__file__), *sorted(VOICES.glob("*.gguf"))] if len(path.stem) != 64)).hexdigest()[:12]
# irodori-cpu joins sentences with 0.3 s (paragraphs with 0.7 s) of digital silence.
JOIN_SECONDS = 0.29
VOICED_RMS = 0.16
PEAK = 0.89
MAX_BODY = 32 * 1024 * 1024

processor = AutoProcessor.from_pretrained(RECOGNIZER)
recognizer = HubertForCTC.from_pretrained(RECOGNIZER).eval()
lock = threading.Lock()
engine = None


def start_engine():
    global engine
    if engine:
        engine.terminate()
        engine.wait()
    voices = [f"--add-voice={path.stem}={path}" for path in sorted(VOICES.glob("*.gguf"))]
    engine = subprocess.Popen(["irodori-cpu", "serve", MODEL, "--host", "127.0.0.1", "--port", "8081", *voices])
    for _ in range(300):
        if engine.poll() is not None:
            raise RuntimeError("irodori-cpu stopped while starting")
        try:
            urllib.request.urlopen(IRODORI + "/health", timeout=2).close()
            return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError("irodori-cpu did not start")


def sentences(samples, rate):
    """(start, end) sample ranges between the runs of digital silence that join sentences."""
    silent = numpy.concatenate(([False], samples == 0, [False]))
    edges = numpy.flatnonzero(silent[1:] != silent[:-1])
    ranges, start = [], 0
    for begin, end in zip(edges[::2], edges[1::2]):
        if end - begin >= JOIN_SECONDS * rate and begin > start and end < len(samples):
            ranges.append((start, int(begin)))
            start = int(end)
    return [*ranges, (start, len(samples))]


def hear(samples, rate):
    """Phonemes recognized in the audio itself, so a misreading shows up as what was really said."""
    # Without silence around it, the recognizer misses the first word.
    samples = numpy.pad(samples, rate // 2)
    audio = torch.from_numpy(samples.astype(numpy.float32) / 32768)[None, None]
    audio = torch.nn.functional.interpolate(audio, scale_factor=16000 / rate, mode="linear", antialias=False)[0, 0] if rate != 16000 else audio[0, 0]
    inputs = processor(audio.numpy(), sampling_rate=16000, return_tensors="pt")
    with torch.inference_mode():
        ids = recognizer(**inputs).logits.argmax(-1)
    return processor.batch_decode(ids)[0].strip()


def level(samples, volume):
    """Bring every line to the same loudness, so scenes and speakers do not jump in volume."""
    audio = samples.astype(numpy.float32) / 32768
    voiced = audio[numpy.abs(audio) > 0.01]
    if not len(voiced):
        return samples
    gain = VOICED_RMS / float(numpy.sqrt(numpy.mean(voiced ** 2))) * volume
    gain = min(gain, PEAK / float(numpy.abs(audio).max()))
    return numpy.round(audio * gain * 32767).astype("<i2")


def synthesize(request):
    if engine.poll() is not None:
        start_engine()
    body = {"model": MODEL, "input": request["text"], "voice": request["voice"], "response_format": "wav",
            "seed": request.get("seed", 0), "speed": request.get("speed", 1)}
    if request.get("style"):
        body["instructions"] = request["style"]
    call = urllib.request.Request(IRODORI + "/v1/audio/speech", json.dumps(body).encode(), {"content-type": "application/json"})
    with urllib.request.urlopen(call, timeout=600) as response:
        audio = response.read()
    with wave.open(io.BytesIO(audio)) as source:
        rate = source.getframerate()
        samples = numpy.frombuffer(source.readframes(source.getnframes()), dtype="<i2")
    samples = level(samples, request.get("volume", 1))
    output = io.BytesIO()
    with wave.open(output, "wb") as target:
        target.setparams((1, 2, rate, len(samples), "NONE", "not compressed"))
        target.writeframes(samples.tobytes())
    return {
        "audio": base64.b64encode(output.getvalue()).decode(),
        "sentences": [{"startMs": start * 1000 / rate, "endMs": end * 1000 / rate, "heard": hear(samples[start:end], rate)}
                      for start, end in sentences(samples, rate)],
    }


class Handler(http.server.BaseHTTPRequestHandler):
    def reply(self, status, value):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        length = int(self.headers.get("content-length", 0))
        if not 0 < length <= MAX_BODY:
            raise ValueError("The request body is empty or too large.")
        return self.rfile.read(length)

    def do_GET(self):
        if self.path == "/voices":
            self.reply(200, {"version": VERSION, "voices": sorted(path.stem for path in VOICES.glob("*.gguf"))})
        else:
            self.reply(404, {"error": "Not found."})

    def do_POST(self):
        try:
            if self.path != "/synthesis":
                return self.reply(404, {"error": "Not found."})
            request = json.loads(self.body())
            with lock:
                self.reply(200, synthesize(request))
        except urllib.error.HTTPError as error:
            self.reply(error.code, {"error": error.read().decode("utf-8", "replace")[:1000]})
        except (KeyError, ValueError) as error:
            self.reply(400, {"error": f"Invalid request: {error}"})
        except Exception as error:
            self.reply(500, {"error": str(error)})

    def do_PUT(self):
        """Register reference audio (WAV) as a voice named by its SHA-256."""
        try:
            match = re.fullmatch(r"/voices/([0-9a-f]{64})", self.path)
            if not match:
                return self.reply(404, {"error": "Not found."})
            audio = self.body()
            target = VOICES / f"{match[1]}.gguf"
            with lock:
                if not target.exists():
                    with tempfile.TemporaryDirectory() as directory:
                        source = pathlib.Path(directory, "reference.wav")
                        source.write_bytes(audio)
                        made = subprocess.run(["irodori-cpu", "voice", str(source), str(target)], capture_output=True, text=True)
                    if made.returncode:
                        target.unlink(missing_ok=True)
                        return self.reply(400, {"error": made.stderr[-1000:]})
                    try:
                        start_engine()
                    except RuntimeError:
                        # A voice the engine cannot load would stop every later start.
                        target.unlink()
                        raise
            self.reply(200, {"voice": match[1]})
        except ValueError as error:
            self.reply(400, {"error": str(error)})
        except Exception as error:
            self.reply(500, {"error": str(error)})


def check():
    """Run while the image is built: subtitle times rely on the silence irodori-cpu puts between sentences."""
    request = {"text": "こんにちは。今日は晴れです。", "voice": "zundamon"}
    for _ in range(2):
        spoken = synthesize(request)["sentences"]
        assert len(spoken) == 2 and all(sentence["heard"] for sentence in spoken), spoken
        # The second round must bring a dead engine back.
        engine.kill()
        engine.wait()


if __name__ == "__main__":
    start_engine()
    if "--check" in sys.argv:
        check()
        sys.exit()
    http.server.ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
