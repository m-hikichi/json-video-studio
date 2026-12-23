# Irodori-TTS on the CPU, with the default voices built on this machine.
FROM voicevox/voicevox_engine:cpu-latest AS voicevox

FROM python:3.12-slim-trixie AS irodori
ARG TARGETARCH
ENV PYTHONUNBUFFERED=1 HF_HOME=/opt/huggingface
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
RUN set -eux; \
    case "${TARGETARCH}" in \
      amd64) arch=x64; sum=536ce2c9130ad984146b5cc87dc073e5e08a3a456c22694e6a162f185af539fd ;; \
      arm64) arch=arm64; sum=384765a6e2239fef7cea77ccb06482d5eabf71c202d251df463befee52913160 ;; \
      *) echo "unsupported architecture: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    curl -fsSL -o /tmp/irodori.tar.gz "https://github.com/nyosegawa/irodori-cpu/releases/download/v0.2.1/irodori-cpu-0.2.1-linux-${arch}.tar.gz"; \
    echo "${sum}  /tmp/irodori.tar.gz" | sha256sum -c -; \
    mkdir /tmp/irodori; \
    tar -xzf /tmp/irodori.tar.gz -C /tmp/irodori; \
    install -m 755 "$(find /tmp/irodori -type f -name irodori-cpu | head -n 1)" /usr/local/bin/irodori-cpu; \
    rm -r /tmp/irodori /tmp/irodori.tar.gz
RUN irodori-cpu pull irodori-tts-v5-mf

# The character terms forbid redistributing VOICEVOX audio, so the reference
# clips are synthesized here instead of being shipped with the plugin.
FROM irodori AS voices
COPY --from=voicevox /opt/voicevox_engine /opt/voicevox_engine
COPY make_voices.py /app/
RUN python /app/make_voices.py /voices

FROM irodori
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch \
    && pip install --no-cache-dir transformers
RUN python -c "from transformers import AutoProcessor, HubertForCTC; m = 'prj-beatrice/japanese-hubert-base-phoneme-ctc-v4'; AutoProcessor.from_pretrained(m); HubertForCTC.from_pretrained(m)"
COPY --from=voices /voices /voices
COPY server.py /app/
ENV HF_HUB_OFFLINE=1
RUN python /app/server.py --check
EXPOSE 8080
CMD ["python", "/app/server.py"]
