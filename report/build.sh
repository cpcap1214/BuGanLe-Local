#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if ! command -v tectonic >/dev/null 2>&1; then
  echo '請先安裝 Tectonic，安裝方式見 report/README.md。' >&2
  exit 1
fi
mkdir -p build
tectonic --keep-logs --outdir build main.tex
cp build/main.pdf BuGanLe_final_report.pdf
printf '\n報告已產生：report/BuGanLe_final_report.pdf\n'
