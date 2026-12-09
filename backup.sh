#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
task_stamp=$(TZ=Asia/Taipei date +%Y%m%d-%H%M%S)
task_backup="backups/$task_stamp"
mkdir -p "$task_backup"
./scripts/compose.sh stop app >/dev/null
trap './scripts/compose.sh up --no-build -d --wait --wait-timeout 120 app >/dev/null' EXIT HUP INT TERM
./scripts/compose.sh exec -T postgres pg_dump -U buganle -d buganle --format=custom > "$task_backup/postgres.dump"
./scripts/compose.sh exec -T mongo mongodump --db=buganle --archive --gzip > "$task_backup/mongo.archive.gz"
./scripts/compose.sh run --rm --no-deps -T app tar -C /app/resume-data -czf - . > "$task_backup/resume-data.tar.gz"
cp data/manifest.json "$task_backup/data-manifest.json"
printf '\n已備份至 %s\n' "$task_backup"
