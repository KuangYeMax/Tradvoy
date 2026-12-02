#!/usr/bin/env bash
# 本地 PostgreSQL 17：在仓库里起一个独立实例（数据 .pgdata，socket .pgrun），不碰机器上其他实例。
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/17/bin 2>/dev/null || dirname "$(command -v pg_ctl)")}
[ -f .env ] || bash scripts/make-env.sh
set -a; . ./.env; set +a
PORT=${TV_PGPORT:-55447}
DATA="$ROOT/.pgdata"; RUN="$ROOT/.pgrun"
up() {
  mkdir -p "$RUN"
  if [ ! -d "$DATA" ]; then
    "$PGBIN/initdb" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null
    cat >> "$DATA/postgresql.conf" <<CONF
listen_addresses = ''
unix_socket_directories = '$RUN'
port = $PORT
max_connections = 200
shared_buffers = 128MB
log_min_duration_statement = 200
CONF
  fi
  "$PGBIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1 || "$PGBIN/pg_ctl" -D "$DATA" -l "$RUN/postgres.log" -w start >/dev/null
  for db in "${TV_DB:-tradvoy_dev}" "${TV_TEST_DB:-tradvoy_test}"; do
    "$PGBIN/psql" -h "$RUN" -p "$PORT" -U postgres -d postgres -Atqc "select 1 from pg_database where datname='$db'" | grep -q 1 \
      || "$PGBIN/createdb" -h "$RUN" -p "$PORT" -U postgres "$db"
  done
  echo "PostgreSQL 17 已启动：socket $RUN，端口 $PORT"
}
down() { "$PGBIN/pg_ctl" -D "$DATA" -w stop >/dev/null 2>&1 || true; echo "PostgreSQL 已停止"; }
case "${1:-up}" in
  up) up ;;
  down) down ;;
  *) echo "用法: dev-db.sh up|down"; exit 1 ;;
esac
