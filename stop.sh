#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
./scripts/compose.sh stop
printf '\n服務已停止，資料已保留。\n'
