# Build context is the plugin root (schemas/ and examples/ are bundled).
FROM node:24-bookworm-slim AS build

WORKDIR /app

COPY runtime/package.json runtime/package-lock.json ./
RUN npm ci

COPY runtime/ ./
COPY schemas/ /schemas/

RUN npm run build

FROM build AS production-dependencies

RUN npm ci --omit=dev

FROM node:24-bookworm-slim AS runtime-base

ENV DEBIAN_FRONTEND=noninteractive \
    NODE_ENV=production \
    JSON_VIDEO_SCHEMA_PATH=/app/schemas/video-project.schema.json \
    JSON_VIDEO_WORKSPACE_ROOT=/workspace \
    JSON_VIDEO_DATA_ROOT=/data \
    JSON_VIDEO_IRODORI_URL=http://irodori:8080 \
    CHROME_BIN=/usr/bin/chromium

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        chromium \
        ffmpeg \
        fontconfig \
        fonts-noto-cjk \
        fonts-noto-mono \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --chown=node:node schemas ./schemas
COPY --chown=node:node examples ./examples

FROM runtime-base AS test

ENV NODE_ENV=test

COPY --from=build --chown=node:node /app ./
COPY --chown=node:node schemas /schemas
COPY --chown=node:node examples /examples

USER node
ENTRYPOINT ["npm"]
CMD ["test"]

FROM runtime-base AS runtime

COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json

# On Linux the container runs with the caller's own user id, which must be able to write the cache and a home.
ENV HOME=/tmp
RUN mkdir -p /workspace /data && chown node:node /workspace /data && chmod 1777 /data

USER node
ENTRYPOINT ["node", "/app/dist/cli/index.js"]
CMD ["--help"]
