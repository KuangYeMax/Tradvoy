# 资源上限实测

由 `pnpm perf:limits` 生成。服务进程 `taskset -c 0,1`（2 核）、`--max-old-space-size=384`，库 tradvoy_perf。

| 项目 | 结果 |
|---|---|
| 空闲内存 | 114 MB |
| 20 个并发 19MB 上传 | 201×20，用时 3088ms（闸门同时 2 个，其余排队 / 超出队列 429） |
| 上传后内存峰值 | 187 MB |
| 21MB 上传 | 413 |
| 60 次错误登录（3 个账号轮流） | 401×30、429×30 |
| 服务进程内存峰值（VmHWM） | 212 MB（上限 500MB） |
| 登录计数清理（20 万条积压，2 个清理者并发，每批 ≤1000） | 删 200000 条，202 批，单批 p95 23.9ms / 最长 50.4ms |
| 清理期间 正常登录 200（60 次） | p50 42ms / p95 74ms / 最长 78ms |
| 清理期间 密码错误 401（70 次） | p50 41ms / p95 73ms / 最长 87ms |
| 清理期间 限流 429（263 次） | p50 2ms / p95 7ms / 最长 29ms |

清理查询的计划（默认规划参数，20 万行、已 ANALYZE）：`Limit  (cost=0.30..38.37 rows=1000 width=26) → ->  LockRows  (cost=0.30..7615.41 rows=200004 width=26) → ->  Index Scan using login_attempts_window on login_attempts  (cost=0.30..5615.37 rows=200004 width=26) → Index Cond: (window_start < (now() - '01:00:00'::interval))`

**通过**。
