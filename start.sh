#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
./scripts/compose.sh up --build -d --wait --wait-timeout 180
printf '\n不幹了已啟動：http://localhost:4319\n展示帳號：student / student2 / admin\n展示密碼：BuganleLocal!2026\n'
