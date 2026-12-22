#!/bin/sh
# Starts the MCP server for clients without Claude Code's .mcp.json variables (Codex).
# The directory the client was started in is mounted as the workspace.
set -eu
data="$HOME/.json-video-studio"
mkdir -p "$data"
exec docker run --rm -i --init --entrypoint node --network json-video-studio \
  -v "$PWD:/workspace" -v "$data:/data" json-video-studio /app/dist/mcp/index.js
