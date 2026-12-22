# Builds the image, starts VOICEVOX, and runs the doctor.

$ErrorActionPreference = 'Stop'
$pluginRoot = Split-Path -Parent $PSScriptRoot
$image = 'json-video-studio'
$doctor = @('run', '--rm', '--init', '--network', 'json-video-studio', $image, 'doctor')

function Invoke-Docker {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "docker $($args -join ' ') failed." }
}

Invoke-Docker compose version | Out-Null

Write-Host "Building $image ..."
Invoke-Docker build --tag $image --file (Join-Path $pluginRoot 'mcp-server/Dockerfile') $pluginRoot

Write-Host 'Starting the VOICEVOX Engine ...'
Invoke-Docker compose --file (Join-Path $pluginRoot 'mcp-server/compose.yml') up --detach

Write-Host 'Waiting for the runtime doctor to pass ...'
foreach ($attempt in 1..60) {
    & docker @doctor 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 2
}
Invoke-Docker @doctor

Write-Host 'Validating the bundled minimal project ...'
Invoke-Docker run --rm --init -e JSON_VIDEO_WORKSPACE_ROOT=/app/examples $image validate minimal.video-project.json

Write-Host ''
Write-Host 'Setup completed.'
Write-Host "Claude Code: /plugin install json-video-studio --marketplace $pluginRoot"
Write-Host "Codex:       codex plugin marketplace add $pluginRoot"
Write-Host 'Check the Remotion license (https://www.remotion.dev/docs/license) and the VOICEVOX character terms before publishing.'
exit 0
