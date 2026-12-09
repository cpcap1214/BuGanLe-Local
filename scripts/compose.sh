#!/bin/sh
set -eu
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$task_root"
if ! command -v docker >/dev/null 2>&1; then
 echo '請先安裝 Docker Desktop，或 Docker CLI + Colima。' >&2
 exit 1
fi
if docker info >/dev/null 2>&1; then
 task_endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}' "$(docker context show)")
elif docker --context colima-buganle info >/dev/null 2>&1; then
 task_endpoint=$(docker context inspect colima-buganle --format '{{.Endpoints.docker.Host}}')
elif command -v colima >/dev/null 2>&1; then
 colima start buganle --activate=false --cpus 2 --memory 3 --disk 8 --root-disk 8 --downloader curl
 task_endpoint=$(docker context inspect colima-buganle --format '{{.Endpoints.docker.Host}}')
else
 echo 'Docker 引擎尚未啟動，請先開啟 Docker Desktop。' >&2
 exit 1
fi
# Keep this public-image project independent of stale Docker Desktop credentials.
mkdir -p .runtime/docker-config
python3 - <<'PY'
import json,shutil
from pathlib import Path
paths=['/opt/homebrew/lib/docker/cli-plugins','/usr/local/lib/docker/cli-plugins',str(Path.home()/'.docker/cli-plugins')]
Path('.runtime/docker-config/config.json').write_text(json.dumps({'cliPluginsExtraDirs':paths}))
PY
env -u DOCKER_CONTEXT DOCKER_HOST="$task_endpoint" DOCKER_CONFIG="$task_root/.runtime/docker-config" docker compose "$@"
