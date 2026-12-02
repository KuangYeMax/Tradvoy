#!/usr/bin/env bash
# 删掉并重建本仓库自己的库（只认 tradvoy_ 开头的库名），再迁移。只用于本地开发和测试库。
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
for db in "$@"; do
  [[ "$db" == tradvoy_* ]] || { echo "拒绝：$db 不是 tradvoy_ 开头"; exit 1; }
  psql -h "${TV_PGHOST:-$PWD/.pgrun}" -p "${TV_PGPORT:-55447}" -U "${TV_PGSUPERUSER:-postgres}" -d postgres -qc "DROP DATABASE IF EXISTS $db WITH (FORCE)" -c "CREATE DATABASE $db"
  pnpm -s tsx scripts/migrate.ts "$db" >/dev/null
  echo "已重建 $db"
done
