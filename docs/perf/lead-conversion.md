# 线索转化：可重跑的验收负载

先按 [共用混压说明](mixed-load.md) 在一次性的本地 PostgreSQL 造合成数据，并在同一盒子内启动 PostgreSQL、API 和仅回环反代。记录同一 SHA、API/数据库/反代 PID 与限额。测试端放在限额组之外，按共用说明采集启动前与结束后的 `box-evidence.sh`；未收齐共享限额证据，不能当成正式通过。

在共用说明的终端 B 保持相同本地 `TV_PGHOST`、`TV_PGPORT` 和代理端口后运行：

```sh
TV_DB=tradvoy_perf TV_PERF_API_PID="$api" TV_PERF_PORT=8879 \
  TV_PERF_CONN=300 TV_PERF_SECONDS=30 TV_PERF_OUT="$box/lead-conversion.json" \
  node --import tsx perf/lead-conversion-load.ts
```

脚本只使用本人可读且指向隔离库的 API。租户各 1 万线索；三个合成成员会话覆盖两个租户，不等于 300 个独立账号。预检实际唯一关联和建议上限；计时阶段包含多条无匹配、唯一匹配、多匹配、列表、详情以及约 15% 的真实修改和新建。记录各类 P95，预览按角色拆分，任何缺样本、失败、超时或总体写入占比偏离都不能算通过。脚本的 P95/应用 RSS 判断与 2 GiB 硬限证据分开；绝不以局部结果替代后者。

本脚本不是提交转化的并发门禁。业务测试独立覆盖同一线索只成功一次、任务改挂及事务回滚。迁移用已有合成数据另验，保留变更前后的行数、执行计划和写入代价。切勿指向生产或已有演示环境。
