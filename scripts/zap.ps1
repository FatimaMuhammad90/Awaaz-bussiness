# OWASP ZAP baseline scan. The app must be running (docker compose up -d).
$root = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Force -Path (Join-Path $root "docs\zap") | Out-Null
$name = if ($args[0]) { $args[0] } else { "before" }
docker run --rm -v "$($root)\docs\zap:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t http://host.docker.internal:8080 -r "$name.html"
