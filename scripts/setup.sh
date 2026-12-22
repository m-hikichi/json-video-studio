#!/bin/sh
# Builds the image, starts VOICEVOX, and runs the doctor.
set -eu

plugin_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
image=json-video-studio
doctor() { docker run --rm --init --network json-video-studio "$image" doctor; }

docker compose version >/dev/null

echo "Building $image ..."
docker build --tag "$image" --file "$plugin_root/mcp-server/Dockerfile" "$plugin_root"

echo 'Starting the VOICEVOX Engine ...'
docker compose --file "$plugin_root/mcp-server/compose.yml" up --detach

echo 'Waiting for the runtime doctor to pass ...'
attempt=1
until doctor >/dev/null 2>&1 || [ "$attempt" -ge 60 ]; do
  attempt=$((attempt + 1))
  sleep 2
done
doctor

echo 'Validating the bundled minimal project ...'
docker run --rm --init -e JSON_VIDEO_WORKSPACE_ROOT=/app/examples "$image" validate minimal.video-project.json

echo
echo 'Setup completed.'
echo "Claude Code: /plugin install json-video-studio --marketplace $plugin_root"
echo "Codex:       codex plugin marketplace add $plugin_root  and  codex mcp add json-video-studio -- sh $plugin_root/scripts/mcp.sh"
echo 'Check the Remotion license (https://www.remotion.dev/docs/license) and the VOICEVOX character terms before publishing.'
