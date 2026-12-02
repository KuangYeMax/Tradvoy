# 主要查询的 EXPLAIN (ANALYZE, BUFFERS)

> `pnpm perf:explain` 生成。数据：tradvoy_perf（每家公司 1 万线索 / 3 千公司 / 2 万商机）。以应用角色 tradvoy_app、带公司上下文执行，行级安全条件已包含在计划里。
> 门禁：业务大表不得出现 Seq Scan，单条执行不超过 200ms。

## 线索列表第 1 页（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.30..13.59 rows=20 width=1169) (actual time=0.015..0.021 rows=20 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using leads_recent on leads  (cost=0.30..6644.80 rows=10000 width=1169) (actual time=0.015..0.019 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=5
Planning Time: 0.132 ms
Execution Time: 0.035 ms
```

## 线索列表第 1 页（1.47 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.455..1.455 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.009..0.979 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.072 ms
Execution Time: 1.466 ms
```

## 线索列表第 1 页（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.015..0.028 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.014..0.017 rows=3 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a,cbc06110-7c33-496a-a567-32132f54472b}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.005 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.010 rows=3 loops=1)
        Filter: ((id = ANY ('{4e7e5bae-7979-4817-b38d-f86ddd1c029b,78d3a967-ad83-4ba5-bf51-573d1405a9cd,9ddb6506-731a-435e-b3b0-4eb9e4b392a3}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.160 ms
Execution Time: 0.045 ms
```

## 线索列表末页（2.87 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=6631.51..6644.80 rows=20 width=1169) (actual time=2.846..2.854 rows=20 loops=1)
  Buffers: shared hit=966
  ->  Index Scan using leads_recent on leads  (cost=0.30..6644.80 rows=10000 width=1169) (actual time=0.009..2.409 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=966
Planning:
  Buffers: shared hit=5
Planning Time: 0.087 ms
Execution Time: 2.867 ms
```

## 线索列表末页（1.35 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.338..1.339 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.014..0.872 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.112 ms
Execution Time: 1.353 ms
```

## 线索列表末页（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.014..0.026 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.014..0.016 rows=3 loops=1)
        Filter: ((id = ANY ('{a73b382a-8df3-4d47-88c8-ae894315e18a,97f7dcef-a4a2-40f5-bb71-4f94a5966c23,cbc06110-7c33-496a-a567-32132f54472b}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{9ddb6506-731a-435e-b3b0-4eb9e4b392a3,4e7e5bae-7979-4817-b38d-f86ddd1c029b,78d3a967-ad83-4ba5-bf51-573d1405a9cd}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.156 ms
Execution Time: 0.042 ms
```

## 线索名称搜索（6.11 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "name" ilike $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=6.089..6.091 rows=11 loops=1)
  Buffers: shared hit=874
  ->  Sort  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=6.087..6.089 rows=11 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 36kB
        Buffers: shared hit=874
        ->  Bitmap Heap Scan on leads  (cost=111.30..2090.30 rows=1 width=1169) (actual time=0.744..6.064 rows=11 loops=1)
              Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Filter: ((deleted_at IS NULL) AND (name ~~* '%Lead 777%'::text))
              Rows Removed by Filter: 9989
              Heap Blocks: exact=865
              Buffers: shared hit=874
              ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.193..0.193 rows=10000 loops=1)
                    Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.096 ms
Execution Time: 6.105 ms
```

## 线索名称搜索（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.013..0.025 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.013..0.015 rows=3 loops=1)
        Filter: ((id = ANY ('{a73b382a-8df3-4d47-88c8-ae894315e18a,97f7dcef-a4a2-40f5-bb71-4f94a5966c23,cbc06110-7c33-496a-a567-32132f54472b}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{9ddb6506-731a-435e-b3b0-4eb9e4b392a3,4e7e5bae-7979-4817-b38d-f86ddd1c029b,78d3a967-ad83-4ba5-bf51-573d1405a9cd}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.162 ms
Execution Time: 0.040 ms
```

## 线索按自定义字段筛选（0.47 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=0.30..1334.20 rows=20 width=1169) (actual time=0.012..0.462 rows=20 loops=1)
  Buffers: shared hit=91
  ->  Index Scan using leads_recent on leads  (cost=0.30..6669.80 rows=100 width=1169) (actual time=0.012..0.460 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (custom @> '{"cf_perf0001": "v7"}'::jsonb)
        Rows Removed by Filter: 936
        Buffers: shared hit=91
Planning:
  Buffers: shared hit=5
Planning Time: 0.089 ms
Execution Time: 0.473 ms
```

## 线索按自定义字段筛选（4.08 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb
```

```
Aggregate  (cost=2090.57..2090.58 rows=1 width=8) (actual time=4.061..4.062 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=111.32..2090.32 rows=100 width=0) (actual time=0.258..4.044 rows=200 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (custom @> '{"cf_perf0001": "v7"}'::jsonb))
        Rows Removed by Filter: 9800
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.180..0.180 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.069 ms
Execution Time: 4.076 ms
```

## 线索按自定义字段筛选（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.015..0.028 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.015..0.017 rows=3 loops=1)
        Filter: ((id = ANY ('{a73b382a-8df3-4d47-88c8-ae894315e18a,cbc06110-7c33-496a-a567-32132f54472b,97f7dcef-a4a2-40f5-bb71-4f94a5966c23}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.005 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.010 rows=3 loops=1)
        Filter: ((id = ANY ('{9ddb6506-731a-435e-b3b0-4eb9e4b392a3,78d3a967-ad83-4ba5-bf51-573d1405a9cd,4e7e5bae-7979-4817-b38d-f86ddd1c029b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.191 ms
Execution Time: 0.044 ms
```

## 线索按来源筛选 + 名称排序（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2) order by "name" asc, "id" asc limit $3 offset $4
```

```
Limit  (cost=0.42..27.80 rows=20 width=1169) (actual time=0.018..0.031 rows=20 loops=1)
  Buffers: shared hit=16
  ->  Index Scan using leads_by_name on leads  (cost=0.42..6845.92 rows=5000 width=1169) (actual time=0.017..0.028 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (source = ANY ('{website,ai}'::text[]))
        Rows Removed by Filter: 21
        Buffers: shared hit=16
Planning:
  Buffers: shared hit=5
Planning Time: 0.108 ms
Execution Time: 0.045 ms
```

## 线索按来源筛选 + 名称排序（2.92 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2)
```

```
Aggregate  (cost=2104.05..2104.06 rows=1 width=8) (actual time=2.906..2.907 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=112.55..2091.55 rows=5000 width=0) (actual time=0.283..2.657 rows=5000 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (source = ANY ('{website,ai}'::text[])))
        Rows Removed by Filter: 5000
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.190..0.191 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.071 ms
Execution Time: 2.920 ms
```

## 线索按来源筛选 + 名称排序（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.016..0.028 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.016..0.018 rows=3 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a,cbc06110-7c33-496a-a567-32132f54472b}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.005 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{4e7e5bae-7979-4817-b38d-f86ddd1c029b,78d3a967-ad83-4ba5-bf51-573d1405a9cd,9ddb6506-731a-435e-b3b0-4eb9e4b392a3}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.191 ms
Execution Time: 0.046 ms
```

## 我负责的线索（0.06 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.84..51.76 rows=20 width=1169) (actual time=0.039..0.042 rows=20 loops=1)
  Buffers: shared hit=9
  ->  Incremental Sort  (cost=2.84..4080.78 rows=1667 width=1169) (actual time=0.038..0.039 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 45kB  Peak Memory: 45kB
        Buffers: shared hit=9
        ->  Index Scan using leads_owner on leads  (cost=0.42..4005.76 rows=1667 width=1169) (actual time=0.018..0.024 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = '97f7dcef-a4a2-40f5-bb71-4f94a5966c23'::uuid))
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.122 ms
Execution Time: 0.058 ms
```

## 我负责的线索（0.64 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1
```

```
Aggregate  (cost=121.93..121.94 rows=1 width=8) (actual time=0.622..0.622 rows=1 loops=1)
  Buffers: shared hit=45
  ->  Index Only Scan using leads_owner on leads  (cost=0.42..117.76 rows=1667 width=0) (actual time=0.013..0.430 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = '97f7dcef-a4a2-40f5-bb71-4f94a5966c23'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=45
Planning:
  Buffers: shared hit=5
Planning Time: 0.093 ms
Execution Time: 0.635 ms
```

## 我负责的线索（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.017..0.030 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.017..0.019 rows=2 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.009 rows=1 loops=1)
        Filter: ((id = ANY ('{4e7e5bae-7979-4817-b38d-f86ddd1c029b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.206 ms
Execution Time: 0.050 ms
```

## 商机列表（0.02 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.42..0.66 rows=1 width=288) (actual time=0.014..0.014 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using opportunities_recent on opportunities  (cost=0.42..4649.54 rows=19996 width=288) (actual time=0.013..0.013 rows=1 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=3
Planning Time: 0.118 ms
Execution Time: 0.023 ms
```

## 商机列表（2.37 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true
```

```
Aggregate  (cost=608.22..608.23 rows=1 width=8) (actual time=2.358..2.358 rows=1 loops=1)
  Buffers: shared hit=53
  ->  Index Only Scan using opportunities_company on opportunities  (cost=0.30..558.23 rows=19996 width=0) (actual time=0.009..1.401 rows=20000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=53
Planning:
  Buffers: shared hit=3
Planning Time: 0.057 ms
Execution Time: 2.367 ms
```

## 商机列表（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.015..0.024 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.014..0.016 rows=2 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.008 rows=1 loops=1)
        Filter: ((id = ANY ('{5566cebd-b8b3-44b7-a269-f0344cd718b3}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.163 ms
Execution Time: 0.040 ms
```

## 商机列表（0.02 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1)
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.010..0.011 rows=1 loops=1)
  Index Cond: (id = '710623c5-c0d8-4f34-ac51-f3cb4f3b7e1c'::uuid)
  Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.069 ms
Execution Time: 0.016 ms
```

## 商机按阶段筛选（0.08 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.41..42.81 rows=20 width=288) (actual time=0.061..0.064 rows=20 loops=1)
  Buffers: shared hit=7
  ->  Incremental Sort  (cost=2.41..3246.80 rows=1606 width=288) (actual time=0.060..0.062 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=7
        ->  Index Scan using opportunities_stage on opportunities  (cost=0.42..3174.53 rows=1606 width=288) (actual time=0.018..0.048 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '5566cebd-b8b3-44b7-a269-f0344cd718b3'::uuid))
              Buffers: shared hit=7
Planning:
  Buffers: shared hit=3
Planning Time: 0.164 ms
Execution Time: 0.083 ms
```

## 商机按阶段筛选（0.67 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1
```

```
Aggregate  (cost=116.56..116.57 rows=1 width=8) (actual time=0.651..0.651 rows=1 loops=1)
  Buffers: shared hit=46
  ->  Index Only Scan using opportunities_stage on opportunities  (cost=0.42..112.55 rows=1606 width=0) (actual time=0.017..0.458 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '5566cebd-b8b3-44b7-a269-f0344cd718b3'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=46
Planning:
  Buffers: shared hit=3
Planning Time: 0.114 ms
Execution Time: 0.670 ms
```

## 商机按阶段筛选（0.06 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.022..0.038 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.021..0.023 rows=2 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.003..0.007 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.005..0.013 rows=1 loops=1)
        Filter: ((id = ANY ('{5566cebd-b8b3-44b7-a269-f0344cd718b3}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.219 ms
Execution Time: 0.060 ms
```

## 商机按阶段筛选（0.12 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
```

```
Bitmap Heap Scan on companies  (cost=65.03..97.38 rows=10 width=33) (actual time=0.096..0.104 rows=20 loops=1)
  Recheck Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{710623c5-c0d8-4f34-ac51-f3cb4f3b7e1c,7968137c-c291-49a4-ab7e-c5c8de2bffa6,c8ac7924-049e-4d9d-8a4e-7eda55c1b15d,f1d038a4-4a7f-4bc2-9e21-7e723b97ddc8,f9d649aa-97cf-437b-beba-43d7e444314b,9393f13c-cc47-47ca-9a66-096b0e425a03,de7947c3-2115-4e92-965b-751fade2813d,a323ca33-8f23-4fce-99aa-27db18106c10,b0c8c081-a100-4a60-a2eb-67a6832a2042,99d2ea0f-a12e-40cb-ad5a-9fd49021429b,6664984d-7cec-4b46-afb0-83b16069ef07,99d19d47-cc21-4753-90cc-fc4c6dd6dabb,e1e12ed1-f757-42c1-8255-d640056276eb,42e49cad-4bf2-4dc8-b417-c2cbc4ee235e,458165b6-2d73-4ed4-968d-48e4077e034c,4e489929-c4b0-4ad5-b8fd-9ccde4722fc4,09ab1d8d-88d6-4589-bb57-979fde4bb972,3baa4d5b-f4a2-4ddd-9a96-4344d7e92766,d4e13ac2-5a7f-46ba-89a2-f7b36ffb2e58,89f4e2b1-f0f9-4dd8-9fe7-a67ea8370a97}'::uuid[])))
  Heap Blocks: exact=3
  Buffers: shared hit=31
  ->  Bitmap Index Scan on companies_tenant_id_id_key  (cost=0.00..64.98 rows=10 width=0) (actual time=0.089..0.089 rows=20 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{710623c5-c0d8-4f34-ac51-f3cb4f3b7e1c,7968137c-c291-49a4-ab7e-c5c8de2bffa6,c8ac7924-049e-4d9d-8a4e-7eda55c1b15d,f1d038a4-4a7f-4bc2-9e21-7e723b97ddc8,f9d649aa-97cf-437b-beba-43d7e444314b,9393f13c-cc47-47ca-9a66-096b0e425a03,de7947c3-2115-4e92-965b-751fade2813d,a323ca33-8f23-4fce-99aa-27db18106c10,b0c8c081-a100-4a60-a2eb-67a6832a2042,99d2ea0f-a12e-40cb-ad5a-9fd49021429b,6664984d-7cec-4b46-afb0-83b16069ef07,99d19d47-cc21-4753-90cc-fc4c6dd6dabb,e1e12ed1-f757-42c1-8255-d640056276eb,42e49cad-4bf2-4dc8-b417-c2cbc4ee235e,458165b6-2d73-4ed4-968d-48e4077e034c,4e489929-c4b0-4ad5-b8fd-9ccde4722fc4,09ab1d8d-88d6-4589-bb57-979fde4bb972,3baa4d5b-f4a2-4ddd-9a96-4344d7e92766,d4e13ac2-5a7f-46ba-89a2-f7b36ffb2e58,89f4e2b1-f0f9-4dd8-9fe7-a67ea8370a97}'::uuid[])))
        Buffers: shared hit=28
Planning:
  Buffers: shared hit=2
Planning Time: 0.101 ms
Execution Time: 0.115 ms
```

## 公司列表（0.04 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.29..4.84 rows=20 width=499) (actual time=0.017..0.023 rows=20 loops=1)
  Buffers: shared hit=3
  ->  Index Scan using companies_recent on companies  (cost=0.29..682.90 rows=3000 width=499) (actual time=0.016..0.020 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.121 ms
Execution Time: 0.035 ms
```

## 公司列表（0.64 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.617..0.618 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.016..0.411 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.098 ms
Execution Time: 0.635 ms
```

## 公司列表（0.06 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.021..0.039 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.021..0.023 rows=3 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a,cbc06110-7c33-496a-a567-32132f54472b}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.003..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.005..0.014 rows=3 loops=1)
        Filter: ((id = ANY ('{b5009727-eb6c-4680-aafb-2fde850b1101,bbbb1607-e06f-4780-8792-5b74d8f7c43c,56b6882f-9228-429e-9b1b-09baadc19cb0}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.245 ms
Execution Time: 0.063 ms
```

## 线索详情（0.03 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.014..0.015 rows=1 loops=1)
  Index Cond: (id = 'c6c541f6-2a45-40e1-bbde-5c39c12fcbec'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.127 ms
Execution Time: 0.026 ms
```

## 线索详情（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.019..0.033 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.018..0.020 rows=2 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.011 rows=1 loops=1)
        Filter: ((id = ANY ('{4e7e5bae-7979-4817-b38d-f86ddd1c029b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.206 ms
Execution Time: 0.054 ms
```

## 线索动态（0.03 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.014..0.015 rows=1 loops=1)
  Index Cond: (id = 'c6c541f6-2a45-40e1-bbde-5c39c12fcbec'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.144 ms
Execution Time: 0.026 ms
```

## 线索动态（0.09 ms）

```sql
select "a"."id", "a"."action", "a"."actor_id", "u"."name", "a"."changes", "a"."at" from "app"."audit_log" as "a" left join "app"."users" as "u" on "u"."id" = "a"."actor_id" where "a"."object" = $1 and "a"."record_id" = $2 order by "a"."at" desc, "a"."id" desc limit $3 offset $4
```

```
Limit  (cost=17.72..17.76 rows=2 width=86) (actual time=0.060..0.062 rows=3 loops=1)
  Buffers: shared hit=10
  ->  Incremental Sort  (cost=17.72..17.76 rows=2 width=86) (actual time=0.060..0.061 rows=3 loops=1)
        Sort Key: a.at DESC, a.id DESC
        Presorted Key: a.at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 25kB  Peak Memory: 25kB
        Buffers: shared hit=10
        ->  Nested Loop Left Join  (cost=0.43..17.71 rows=1 width=86) (actual time=0.040..0.053 rows=3 loops=1)
              Join Filter: (u.id = a.actor_id)
              Rows Removed by Join Filter: 3
              Buffers: shared hit=10
              ->  Index Scan using audit_log_record on audit_log a  (cost=0.43..8.45 rows=1 width=75) (actual time=0.018..0.023 rows=3 loops=1)
                    Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (object = 'leads'::text) AND (record_id = 'c6c541f6-2a45-40e1-bbde-5c39c12fcbec'::uuid))
                    Buffers: shared hit=6
              ->  Seq Scan on users u  (cost=0.00..9.21 rows=4 width=27) (actual time=0.007..0.008 rows=2 loops=3)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Rows Removed by Filter: 1
                    Buffers: shared hit=4
                    SubPlan 2
                      ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.003..0.006 rows=3 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=1
Planning:
  Buffers: shared hit=4
Planning Time: 0.318 ms
Execution Time: 0.094 ms
```

## 线索评论（0.03 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.012..0.013 rows=1 loops=1)
  Index Cond: (id = 'c6c541f6-2a45-40e1-bbde-5c39c12fcbec'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.137 ms
Execution Time: 0.025 ms
```

## 线索评论（0.07 ms）

```sql
select "m"."id", "m"."body", "m"."created_by", "u"."name", "m"."created_at", "m"."updated_at" from "app"."comments" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."created_by" where "m"."object" = $1 and "m"."record_id" = $2 and "m"."deleted_at" is null order by "m"."created_at" desc limit $3 offset $4
```

```
Limit  (cost=0.42..17.70 rows=1 width=96) (actual time=0.039..0.041 rows=1 loops=1)
  Buffers: shared hit=6
  ->  Nested Loop  (cost=0.42..17.70 rows=1 width=96) (actual time=0.038..0.040 rows=1 loops=1)
        Join Filter: (m.created_by = u.id)
        Rows Removed by Join Filter: 1
        Buffers: shared hit=6
        ->  Index Scan using comments_record on comments m  (cost=0.42..8.44 rows=1 width=85) (actual time=0.017..0.018 rows=1 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (object = 'leads'::text) AND (record_id = 'c6c541f6-2a45-40e1-bbde-5c39c12fcbec'::uuid))
              Filter: (deleted_at IS NULL)
              Buffers: shared hit=4
        ->  Seq Scan on users u  (cost=0.00..9.21 rows=4 width=27) (actual time=0.018..0.019 rows=2 loops=1)
              Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
              Rows Removed by Filter: 1
              Buffers: shared hit=2
              SubPlan 2
                ->  Seq Scan on memberships m_1  (cost=0.00..1.14 rows=3 width=16) (actual time=0.003..0.007 rows=3 loops=1)
                      Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                      Rows Removed by Filter: 3
                      Buffers: shared hit=1
Planning:
  Buffers: shared hit=4
Planning Time: 0.327 ms
Execution Time: 0.072 ms
```

## 线索按状态分组计数（看板列头）（2.42 ms）

```sql
select "status_id"::text as "value", count(*) as "count" from "app"."leads" where "deleted_at" is null and true group by "status_id"
```

```
GroupAggregate  (cost=0.42..705.51 rows=6 width=56) (actual time=0.813..2.401 rows=3 loops=1)
  Group Key: status_id
  Buffers: shared hit=111
  ->  Index Only Scan using leads_status on leads  (cost=0.42..655.42 rows=10000 width=16) (actual time=0.017..1.523 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=111
Planning:
  Buffers: shared hit=5
Planning Time: 0.125 ms
Execution Time: 2.419 ms
```

## 线索按状态分组计数（看板列头）（0.03 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3)
```

```
Seq Scan on options  (cost=0.00..4.68 rows=2 width=26) (actual time=0.007..0.018 rows=3 loops=1)
  Filter: ((id = ANY ('{4e7e5bae-7979-4817-b38d-f86ddd1c029b,78d3a967-ad83-4ba5-bf51-573d1405a9cd,9ddb6506-731a-435e-b3b0-4eb9e4b392a3}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 99
  Buffers: shared hit=2
Planning Time: 0.078 ms
Execution Time: 0.025 ms
```

## 线索按状态分组计数（看板列头）（0.02 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3)
```

```
Seq Scan on users  (cost=0.00..9.23 rows=2 width=27) (actual time=0.005..0.005 rows=0 loops=1)
  Filter: ((id = ANY ('{4e7e5bae-7979-4817-b38d-f86ddd1c029b,78d3a967-ad83-4ba5-bf51-573d1405a9cd,9ddb6506-731a-435e-b3b0-4eb9e4b392a3}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
  Rows Removed by Filter: 7
  Buffers: shared hit=1
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (never executed)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning Time: 0.158 ms
Execution Time: 0.020 ms
```

## 线索按负责人分组计数（2.31 ms）

```sql
select "owner_id"::text as "value", count(*) as "count" from "app"."leads" where "deleted_at" is null and true group by "owner_id"
```

```
GroupAggregate  (cost=0.42..705.51 rows=6 width=56) (actual time=0.779..2.297 rows=3 loops=1)
  Group Key: owner_id
  Buffers: shared hit=111
  ->  Index Only Scan using leads_owner on leads  (cost=0.42..655.42 rows=10000 width=16) (actual time=0.014..1.452 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=111
Planning:
  Buffers: shared hit=5
Planning Time: 0.109 ms
Execution Time: 2.315 ms
```

## 线索按负责人分组计数（0.02 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3)
```

```
Seq Scan on options  (cost=0.00..4.68 rows=2 width=26) (actual time=0.016..0.016 rows=0 loops=1)
  Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a,cbc06110-7c33-496a-a567-32132f54472b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 102
  Buffers: shared hit=2
Planning Time: 0.081 ms
Execution Time: 0.023 ms
```

## 线索按负责人分组计数（0.04 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3)
```

```
Seq Scan on users  (cost=0.00..9.23 rows=2 width=27) (actual time=0.017..0.020 rows=3 loops=1)
  Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a,cbc06110-7c33-496a-a567-32132f54472b}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
  Rows Removed by Filter: 4
  Buffers: shared hit=2
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.003..0.007 rows=3 loops=1)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 3
          Buffers: shared hit=1
Planning Time: 0.166 ms
Execution Time: 0.036 ms
```

## 商机按阶段分组 + 金额合计（9.92 ms）

```sql
select "stage_id"::text as "value", count(*) as "count", sum(amount) as "amount" from "app"."opportunities" where "deleted_at" is null and true group by "stage_id"
```

```
HashAggregate  (cost=1817.15..1817.36 rows=12 width=88) (actual time=9.891..9.895 rows=6 loops=1)
  Group Key: stage_id
  Batches: 1  Memory Usage: 24kB
  Buffers: shared hit=514
  ->  Bitmap Heap Scan on opportunities  (cost=223.27..1667.18 rows=19996 width=22) (actual time=0.564..5.763 rows=20000 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (deleted_at IS NULL)
        Heap Blocks: exact=497
        Buffers: shared hit=514
        ->  Bitmap Index Scan on opportunities_creator  (cost=0.00..218.27 rows=19996 width=0) (actual time=0.503..0.503 rows=20000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=17
Planning:
  Buffers: shared hit=3
Planning Time: 0.116 ms
Execution Time: 9.922 ms
```

## 商机按阶段分组 + 金额合计（0.03 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3, $4, $5, $6)
```

```
Seq Scan on options  (cost=0.00..5.06 rows=3 width=26) (actual time=0.010..0.024 rows=6 loops=1)
  Filter: ((id = ANY ('{5566cebd-b8b3-44b7-a269-f0344cd718b3,a150c2c3-89e4-44b2-ad2b-16e1fc5ac944,77d5919c-4571-46c6-8a32-bf2b22442368,247b53da-7978-41d2-bd44-327c426f7807,e5b90fb7-67b4-46c3-9a59-7b58fa60f422,62095d99-aed4-4778-8c86-b657d05683af}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 96
  Buffers: shared hit=2
Planning Time: 0.102 ms
Execution Time: 0.032 ms
```

## 商机按阶段分组 + 金额合计（0.03 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3, $4, $5, $6)
```

```
Seq Scan on users  (cost=0.00..9.26 rows=3 width=27) (actual time=0.008..0.008 rows=0 loops=1)
  Filter: ((id = ANY ('{5566cebd-b8b3-44b7-a269-f0344cd718b3,a150c2c3-89e4-44b2-ad2b-16e1fc5ac944,77d5919c-4571-46c6-8a32-bf2b22442368,247b53da-7978-41d2-bd44-327c426f7807,e5b90fb7-67b4-46c3-9a59-7b58fa60f422,62095d99-aed4-4778-8c86-b657d05683af}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
  Rows Removed by Filter: 7
  Buffers: shared hit=1
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (never executed)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning Time: 0.180 ms
Execution Time: 0.025 ms
```

## 公司按名称排序（0.03 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "name" asc, "id" asc limit $1 offset $2
```

```
Limit  (cost=0.29..0.54 rows=1 width=499) (actual time=0.018..0.019 rows=1 loops=1)
  Buffers: shared hit=3
  ->  Index Scan using companies_by_name on companies  (cost=0.29..750.90 rows=3000 width=499) (actual time=0.018..0.018 rows=1 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.136 ms
Execution Time: 0.033 ms
```

## 公司按名称排序（0.60 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.583..0.584 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.018..0.401 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.109 ms
Execution Time: 0.600 ms
```

## 公司按名称排序（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.019..0.031 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.019..0.020 rows=2 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.003..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.009 rows=1 loops=1)
        Filter: ((id = ANY ('{b5009727-eb6c-4680-aafb-2fde850b1101}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.226 ms
Execution Time: 0.052 ms
```

## 公司下的联系人（0.04 ms）

```sql
select * from "app"."contacts" where "deleted_at" is null and true and "company_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=8.32..8.33 rows=1 width=304) (actual time=0.029..0.030 rows=2 loops=1)
  Buffers: shared hit=4
  ->  Sort  (cost=8.32..8.33 rows=1 width=304) (actual time=0.028..0.028 rows=2 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=4
        ->  Index Scan using contacts_company on contacts  (cost=0.29..8.31 rows=1 width=304) (actual time=0.018..0.021 rows=2 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (company_id = '5742410b-c58a-4930-a286-8c689c482a24'::uuid))
              Buffers: shared hit=4
Planning:
  Buffers: shared hit=1
Planning Time: 0.153 ms
Execution Time: 0.043 ms
```

## 公司下的联系人（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.53 rows=2 width=70) (actual time=0.020..0.030 rows=2 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.019..0.021 rows=2 loops=1)
        Filter: ((id = ANY ('{97f7dcef-a4a2-40f5-bb71-4f94a5966c23,a73b382a-8df3-4d47-88c8-ae894315e18a}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.003..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.30 rows=1 width=80) (actual time=0.007..0.007 rows=0 loops=1)
        Filter: ((id = ANY ('{}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 102
        Buffers: shared hit=2
Planning Time: 0.231 ms
Execution Time: 0.052 ms
```

## 公司下的联系人（0.02 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1)
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.013..0.014 rows=1 loops=1)
  Index Cond: (id = '5742410b-c58a-4930-a286-8c689c482a24'::uuid)
  Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.080 ms
Execution Time: 0.022 ms
```

## 公司下的商机（0.05 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true and "company_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=15.26..15.27 rows=3 width=288) (actual time=0.029..0.030 rows=6 loops=1)
  Buffers: shared hit=8
  ->  Sort  (cost=15.26..15.27 rows=3 width=288) (actual time=0.028..0.029 rows=6 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 26kB
        Buffers: shared hit=8
        ->  Index Scan using opportunities_company on opportunities  (cost=0.30..15.24 rows=3 width=288) (actual time=0.014..0.022 rows=6 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (company_id = '5742410b-c58a-4930-a286-8c689c482a24'::uuid))
              Buffers: shared hit=8
Planning:
  Buffers: shared hit=3
Planning Time: 0.126 ms
Execution Time: 0.046 ms
```

## 公司下的商机（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.65 rows=2 width=70) (actual time=0.018..0.031 rows=2 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.018..0.019 rows=1 loops=1)
        Filter: ((id = ANY ('{a73b382a-8df3-4d47-88c8-ae894315e18a}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 6
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.005..0.011 rows=1 loops=1)
        Filter: ((id = ANY ('{62095d99-aed4-4778-8c86-b657d05683af}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.211 ms
Execution Time: 0.052 ms
```

## 公司下的商机（0.02 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1)
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.012..0.013 rows=1 loops=1)
  Index Cond: (id = '5742410b-c58a-4930-a286-8c689c482a24'::uuid)
  Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.065 ms
Execution Time: 0.019 ms
```

**通过**：52 条查询，没有大表顺序扫描，全部低于 200ms。
