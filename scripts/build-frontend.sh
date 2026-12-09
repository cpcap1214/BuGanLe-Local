#!/bin/sh
set -eu
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$task_root/Website"
npm ci --no-audit --no-fund
npm run build
cd "$task_root"
node scripts/build-recommendation.mjs
python3 - <<'PY'
from pathlib import Path
import shutil
src=Path('Website/dist/client');dst=Path('web-dist')
if dst.exists():shutil.rmtree(dst)
shutil.copytree(src,dst)
PY
