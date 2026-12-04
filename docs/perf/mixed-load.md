# M0：300 在线 / 两核两 GiB 混合压测

仅用于隔离 Linux 测试环境。不读、写生产数据。需要 Node 24、pnpm、PostgreSQL 17，以及启用了 cgroup v2 的 systemd 用户会话。无需购买服务器；macOS 直接运行不算 Linux 硬限证据。

## 1. 启动同组服务（终端 A）

先在专用 checkout 检出待验的完整提交，执行 `pnpm install --frozen-lockfile`、`bash scripts/make-env.sh`。选未占用的端口。进入两核、2 GiB、禁 swap 的 cgroup：

```bash
systemd-run --user --scope -p CPUQuota=200% -p MemoryMax=2G -p MemorySwapMax=0 bash
```

**在上条命令打开的 shell 中**，先启动全新数据库，再启动受测 API 与仅回环可访问的验收反代：

```bash
set -euo pipefail
umask 077
export TV_PORT=8817 TV_PERF_PORT=8879 TV_PGPORT=55477 TV_PG_POOL=20
export TV_PGSUPERUSER=postgres TV_DB=tradvoy_perf TV_HOST=127.0.0.1
export TV_PUBLIC_ORIGIN="http://127.0.0.1:$TV_PERF_PORT" TV_LOG_LEVEL=warn
export PGBIN="${PGBIN:-/usr/lib/postgresql/17/bin}"
box=$(mktemp -d /tmp/tradvoy-perf.XXXXXX)
export TV_PGHOST="$box" TV_STORAGE_DIR="$box/storage"
"$PGBIN/initdb" -D "$box/pg" -U postgres --auth=trust --locale=C.UTF-8 --encoding=UTF8
"$PGBIN/pg_ctl" -D "$box/pg" -l "$box/pg.log" -o "-c listen_addresses='' -k '$box' -p $TV_PGPORT -c max_connections=60 -c shared_buffers=256MB -c work_mem=8MB" -w start
trap 'kill "${api:-}" "${proxy:-}" 2>/dev/null || true; "$PGBIN/pg_ctl" -D "$box/pg" -m fast -w stop' EXIT
TV_PERF_RESET=1 pnpm perf:seed
node --import tsx --import ./perf/pool-sample.ts server/main.ts > "$box/api.log" 2>&1 & api=$!
node --import tsx perf/loopback-proxy.ts > "$box/proxy.log" 2>&1 & proxy=$!
pg=$(head -n1 "$box/pg/postmaster.pid")
printf "box=%s api=%s pg=%s proxy=%s\n" "$box" "$api" "$pg" "$proxy"
wait
```

`TV_PERF_RESET=1` 只用于上面新建的本机隔离实例：它会删建 `tradvoy_perf`。每家生成 1 万线索、2 万商机、3 千客户和 20 个自定义字段，跑完保留原始输出，不将合成库或日志提交进 Git。

## 2. 在组外跑压测（终端 B）

在同一 checkout，把上面打印的 `box`、`api`、`pg`、`proxy` 值填成实际值。终端 B 不进入终端 A 创建的 cgroup。

```bash
bash perf/box-evidence.sh "$api" "$pg" "$proxy" | tee "$box/before.txt"
TV_PERF_API_PID="$api" TV_PERF_PORT=8879 TV_PGHOST="$box" TV_PGPORT=55477 \
  TV_PG_POOL=20 TV_PERF_CONN=300 TV_PERF_SECONDS=30 \
  TV_PERF_OUT="$box/load.md" node --import tsx perf/load.ts
# 即使上一条超标退出 1，也须采集结束证据。不要提前停止终端 A。
bash perf/box-evidence.sh "$api" "$pg" "$proxy" | tee "$box/after.txt"
grep '"event":"perf.pool"' "$box/api.log" > "$box/pool.jsonl"
```

把 `before.txt`、`after.txt`、`load.md`、`pool.jsonl` 一起附到验收评论。检查确切 SHA、三进程同组、组内总内存峰值和 `oom` / `oom_kill` 增量、API 独立 RSS、各路 p50/p95 和错误。首尾证据都要成功；普通烟测和脚本自己的成功提示都不能替代它。

在线档逐个测列表、筛选、详情，再测含约 15% 修改/新建的混合场景，报告实际修改、新建尝试数。只看已实现接口，M0 不声称仪表盘或邮件匹配达标。阈值仍是列表 p95 ≤200ms、API 空闲 ≤150MB、峰值 ≤500MB、整个组在 2 GiB 内无 OOM。若试跑只部署 API+PG，记录为部分验证。收集完在终端 A 结束 shell，停止这一套临时进程；保留日志供复核。


验收带 `/v1/records/leads/board-initial` 的候选时，在第 2 步命令上加 `TV_PERF_INCLUDE_BOARD=1`。脚本保留原有混合场景，另跑看板首屏和包含约 15% 看板读、15% 写入的混合场景；单独记录后者的看板请求数、p95、非 2xx 和失败，不能用总 p95 代替。在线档任何看板回退或无效响应都判不通过，不纳入正常首屏耗时。须同时保留同 SHA 的资源证据。
