# 主要查询的 EXPLAIN (ANALYZE, BUFFERS)

> `pnpm perf:explain` 生成。数据：tradvoy_perf（每家公司 1 万线索 / 3 千公司 / 2 万商机）。以应用角色 tradvoy_app、带公司上下文执行，行级安全条件已包含在计划里。
> 门禁：业务大表不得出现 Seq Scan，单条执行不超过 200ms。

## 线索列表第 1 页（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.30..8.26 rows=20 width=1169) (actual time=0.014..0.022 rows=20 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using leads_recent on leads  (cost=0.30..3981.30 rows=10000 width=1169) (actual time=0.014..0.019 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=5
Planning Time: 0.121 ms
Execution Time: 0.035 ms
```

## 线索列表第 1 页（1.52 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=492.30..492.31 rows=1 width=8) (actual time=1.507..1.508 rows=1 loops=1)
  Buffers: shared hit=74
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..467.30 rows=10000 width=0) (actual time=0.016..1.006 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=74
Planning:
  Buffers: shared hit=5
Planning Time: 0.112 ms
Execution Time: 1.521 ms
```

## 线索列表第 1 页（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.014..0.027 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.014..0.016 rows=3 loops=1)
        Filter: ((id = ANY ('{2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,fcdde809-da04-48ac-86c7-0201f1afa292,5835a20f-cda9-4780-98d0-4f38b98301ef}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.010 rows=3 loops=1)
        Filter: ((id = ANY ('{f7f639e6-dfae-4355-b067-74dac871323b,c00e5ca1-5c30-4f72-81b3-4310b4f0c2b6,762e4642-fb35-46df-899d-fe02d349f5ed}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.181 ms
Execution Time: 0.045 ms
```

## 成员候选（前 50 个）（0.05 ms）

```sql
select "u"."id", "u"."name", "m"."status" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" order by "u"."name", "u"."id" limit $1
```

```
Limit  (cost=10.41..10.42 rows=2 width=34) (actual time=0.031..0.032 rows=3 loops=1)
  Buffers: shared hit=3
  ->  Sort  (cost=10.41..10.42 rows=2 width=34) (actual time=0.030..0.031 rows=3 loops=1)
        Sort Key: u.name, u.id
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=3
        ->  Hash Join  (cost=1.17..10.40 rows=2 width=34) (actual time=0.020..0.024 rows=3 loops=1)
              Hash Cond: (u.id = m.user_id)
              Buffers: shared hit=3
              ->  Seq Scan on users u  (cost=0.00..9.21 rows=4 width=27) (actual time=0.012..0.015 rows=3 loops=1)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Rows Removed by Filter: 4
                    Buffers: shared hit=2
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=1
              ->  Hash  (cost=1.14..1.14 rows=3 width=23) (actual time=0.005..0.005 rows=3 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=1
                    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=23) (actual time=0.001..0.004 rows=3 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=8
Planning Time: 0.215 ms
Execution Time: 0.051 ms
```

## 成员候选按姓名搜索（0.06 ms）

```sql
select "u"."id", "u"."name", "m"."status" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" where ("u"."name" ilike $1 or "u"."username" ilike $2 or "u"."email" ilike $3) order by "u"."name", "u"."id" limit $4
```

```
Limit  (cost=10.46..10.47 rows=2 width=34) (actual time=0.034..0.036 rows=3 loops=1)
  Buffers: shared hit=3
  ->  Sort  (cost=10.46..10.47 rows=2 width=34) (actual time=0.034..0.035 rows=3 loops=1)
        Sort Key: u.name, u.id
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=3
        ->  Hash Join  (cost=1.17..10.45 rows=2 width=34) (actual time=0.025..0.031 rows=3 loops=1)
              Hash Cond: (u.id = m.user_id)
              Buffers: shared hit=3
              ->  Seq Scan on users u  (cost=0.00..9.26 rows=4 width=27) (actual time=0.018..0.022 rows=3 loops=1)
                    Filter: (((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))) AND ((name ~~* '%a%'::text) OR (username ~~* '%a%'::citext) OR (email ~~* '%a%'::citext)))
                    Rows Removed by Filter: 4
                    Buffers: shared hit=2
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..1.14 rows=3 width=16) (actual time=0.001..0.004 rows=3 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=1
              ->  Hash  (cost=1.14..1.14 rows=3 width=23) (actual time=0.005..0.006 rows=3 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=1
                    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=23) (actual time=0.002..0.004 rows=3 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=8
Planning Time: 0.183 ms
Execution Time: 0.064 ms
```

## 线索列表末页（2.54 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=3973.34..3981.30 rows=20 width=1169) (actual time=2.523..2.528 rows=20 loops=1)
  Buffers: shared hit=965
  ->  Index Scan using leads_recent on leads  (cost=0.30..3981.30 rows=10000 width=1169) (actual time=0.010..2.173 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=965
Planning:
  Buffers: shared hit=5
Planning Time: 0.090 ms
Execution Time: 2.540 ms
```

## 线索列表末页（1.42 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=492.30..492.31 rows=1 width=8) (actual time=1.405..1.406 rows=1 loops=1)
  Buffers: shared hit=74
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..467.30 rows=10000 width=0) (actual time=0.013..0.918 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=74
Planning:
  Buffers: shared hit=5
Planning Time: 0.089 ms
Execution Time: 1.418 ms
```

## 线索列表末页（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.014..0.028 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.014..0.016 rows=3 loops=1)
        Filter: ((id = ANY ('{fcdde809-da04-48ac-86c7-0201f1afa292,2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,5835a20f-cda9-4780-98d0-4f38b98301ef}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.010 rows=3 loops=1)
        Filter: ((id = ANY ('{762e4642-fb35-46df-899d-fe02d349f5ed,f7f639e6-dfae-4355-b067-74dac871323b,c00e5ca1-5c30-4f72-81b3-4310b4f0c2b6}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.169 ms
Execution Time: 0.044 ms
```

## 线索名称搜索（6.03 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "name" ilike $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=6.009..6.012 rows=11 loops=1)
  Buffers: shared hit=874
  ->  Sort  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=6.008..6.010 rows=11 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 36kB
        Buffers: shared hit=874
        ->  Bitmap Heap Scan on leads  (cost=111.30..2090.30 rows=1 width=1169) (actual time=0.716..5.998 rows=11 loops=1)
              Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Filter: ((deleted_at IS NULL) AND (name ~~* '%Lead 777%'::text))
              Rows Removed by Filter: 9989
              Heap Blocks: exact=865
              Buffers: shared hit=874
              ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.196..0.196 rows=10000 loops=1)
                    Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.091 ms
Execution Time: 6.027 ms
```

## 线索名称搜索（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.014..0.026 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.013..0.016 rows=3 loops=1)
        Filter: ((id = ANY ('{fcdde809-da04-48ac-86c7-0201f1afa292,2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,5835a20f-cda9-4780-98d0-4f38b98301ef}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{762e4642-fb35-46df-899d-fe02d349f5ed,f7f639e6-dfae-4355-b067-74dac871323b,c00e5ca1-5c30-4f72-81b3-4310b4f0c2b6}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.174 ms
Execution Time: 0.043 ms
```

## 线索按自定义字段筛选（0.37 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=0.30..801.50 rows=20 width=1169) (actual time=0.012..0.361 rows=20 loops=1)
  Buffers: shared hit=90
  ->  Index Scan using leads_recent on leads  (cost=0.30..4006.30 rows=100 width=1169) (actual time=0.012..0.359 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (custom @> '{"cf_perf0001": "v7"}'::jsonb)
        Rows Removed by Filter: 936
        Buffers: shared hit=90
Planning:
  Buffers: shared hit=5
Planning Time: 0.084 ms
Execution Time: 0.370 ms
```

## 线索按自定义字段筛选（4.27 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb
```

```
Aggregate  (cost=2090.57..2090.58 rows=1 width=8) (actual time=4.247..4.249 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=111.32..2090.32 rows=100 width=0) (actual time=0.381..4.231 rows=200 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (custom @> '{"cf_perf0001": "v7"}'::jsonb))
        Rows Removed by Filter: 9800
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.275..0.275 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.120 ms
Execution Time: 4.268 ms
```

## 线索按自定义字段筛选（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.016..0.029 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.016..0.018 rows=3 loops=1)
        Filter: ((id = ANY ('{fcdde809-da04-48ac-86c7-0201f1afa292,5835a20f-cda9-4780-98d0-4f38b98301ef,2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.005 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.010 rows=3 loops=1)
        Filter: ((id = ANY ('{762e4642-fb35-46df-899d-fe02d349f5ed,c00e5ca1-5c30-4f72-81b3-4310b4f0c2b6,f7f639e6-dfae-4355-b067-74dac871323b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.248 ms
Execution Time: 0.048 ms
```

## 线索按来源筛选 + 名称排序（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2) order by "name" asc, "id" asc limit $3 offset $4
```

```
Limit  (cost=0.42..17.60 rows=20 width=1169) (actual time=0.015..0.028 rows=20 loops=1)
  Buffers: shared hit=16
  ->  Index Scan using leads_by_name on leads  (cost=0.42..4294.42 rows=5000 width=1169) (actual time=0.014..0.026 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (source = ANY ('{website,ai}'::text[]))
        Rows Removed by Filter: 21
        Buffers: shared hit=16
Planning:
  Buffers: shared hit=5
Planning Time: 0.126 ms
Execution Time: 0.040 ms
```

## 线索按来源筛选 + 名称排序（3.67 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2)
```

```
Aggregate  (cost=2104.05..2104.06 rows=1 width=8) (actual time=3.653..3.653 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=112.55..2091.55 rows=5000 width=0) (actual time=0.250..3.400 rows=5000 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (source = ANY ('{website,ai}'::text[])))
        Rows Removed by Filter: 5000
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.169..0.169 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.069 ms
Execution Time: 3.667 ms
```

## 线索按来源筛选 + 名称排序（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.014..0.027 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.014..0.016 rows=3 loops=1)
        Filter: ((id = ANY ('{2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,fcdde809-da04-48ac-86c7-0201f1afa292,5835a20f-cda9-4780-98d0-4f38b98301ef}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{f7f639e6-dfae-4355-b067-74dac871323b,c00e5ca1-5c30-4f72-81b3-4310b4f0c2b6,762e4642-fb35-46df-899d-fe02d349f5ed}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.177 ms
Execution Time: 0.044 ms
```

## 我负责的线索（0.05 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=1.73..28.54 rows=20 width=1169) (actual time=0.031..0.034 rows=20 loops=1)
  Buffers: shared hit=9
  ->  Incremental Sort  (cost=1.73..2236.78 rows=1667 width=1169) (actual time=0.030..0.032 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 45kB  Peak Memory: 45kB
        Buffers: shared hit=9
        ->  Index Scan using leads_owner on leads  (cost=0.42..2161.76 rows=1667 width=1169) (actual time=0.012..0.017 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = '2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e'::uuid))
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.100 ms
Execution Time: 0.046 ms
```

## 我负责的线索（0.55 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1
```

```
Aggregate  (cost=113.93..113.94 rows=1 width=8) (actual time=0.535..0.536 rows=1 loops=1)
  Buffers: shared hit=45
  ->  Index Only Scan using leads_owner on leads  (cost=0.42..109.76 rows=1667 width=0) (actual time=0.011..0.368 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = '2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=45
Planning:
  Buffers: shared hit=5
Planning Time: 0.096 ms
Execution Time: 0.546 ms
```

## 我负责的线索（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.019..0.030 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.019..0.020 rows=2 loops=1)
        Filter: ((id = ANY ('{2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,fcdde809-da04-48ac-86c7-0201f1afa292}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.009 rows=1 loops=1)
        Filter: ((id = ANY ('{f7f639e6-dfae-4355-b067-74dac871323b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.228 ms
Execution Time: 0.052 ms
```

## 商机列表（0.03 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.42..0.58 rows=1 width=288) (actual time=0.017..0.018 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using opportunities_recent on opportunities  (cost=0.42..3002.83 rows=19980 width=288) (actual time=0.017..0.017 rows=1 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=3
Planning Time: 0.131 ms
Execution Time: 0.029 ms
```

## 商机列表（3.39 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true
```

```
Aggregate  (cost=587.90..587.91 rows=1 width=8) (actual time=3.381..3.381 rows=1 loops=1)
  Buffers: shared hit=47
  ->  Index Only Scan using opportunities_company on opportunities  (cost=0.30..537.95 rows=19980 width=0) (actual time=0.017..2.043 rows=20000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=47
Planning:
  Buffers: shared hit=3
Planning Time: 0.077 ms
Execution Time: 3.393 ms
```

## 商机列表（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.017..0.031 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.016..0.018 rows=2 loops=1)
        Filter: ((id = ANY ('{2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,fcdde809-da04-48ac-86c7-0201f1afa292}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.005..0.011 rows=1 loops=1)
        Filter: ((id = ANY ('{79d20672-4963-4da6-af50-ff64572c5405}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.220 ms
Execution Time: 0.051 ms
```

## 商机列表（0.02 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1) and "deleted_at" is null
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.011..0.012 rows=1 loops=1)
  Index Cond: (id = '6d6be196-e0ef-4c1f-bc97-3de2bcd28e3a'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.102 ms
Execution Time: 0.019 ms
```

## 商机按阶段筛选（0.05 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=1.47..23.09 rows=20 width=288) (actual time=0.034..0.038 rows=20 loops=1)
  Buffers: shared hit=6
  ->  Incremental Sort  (cost=1.47..1791.38 rows=1656 width=288) (actual time=0.034..0.035 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=6
        ->  Index Scan using opportunities_stage on opportunities  (cost=0.42..1716.86 rows=1656 width=288) (actual time=0.014..0.021 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '79d20672-4963-4da6-af50-ff64572c5405'::uuid))
              Buffers: shared hit=6
Planning:
  Buffers: shared hit=3
Planning Time: 0.130 ms
Execution Time: 0.053 ms
```

## 商机按阶段筛选（0.73 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1
```

```
Aggregate  (cost=113.69..113.70 rows=1 width=8) (actual time=0.720..0.721 rows=1 loops=1)
  Buffers: shared hit=46
  ->  Index Only Scan using opportunities_stage on opportunities  (cost=0.42..109.55 rows=1656 width=0) (actual time=0.010..0.499 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '79d20672-4963-4da6-af50-ff64572c5405'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=46
Planning:
  Buffers: shared hit=3
Planning Time: 0.088 ms
Execution Time: 0.733 ms
```

## 商机按阶段筛选（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.015..0.029 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.015..0.017 rows=2 loops=1)
        Filter: ((id = ANY ('{2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,fcdde809-da04-48ac-86c7-0201f1afa292}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.006 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.011 rows=1 loops=1)
        Filter: ((id = ANY ('{79d20672-4963-4da6-af50-ff64572c5405}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.208 ms
Execution Time: 0.048 ms
```

## 商机按阶段筛选（0.10 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) and "deleted_at" is null
```

```
Index Scan using companies_tenant_id_id_key on companies  (cost=0.29..84.83 rows=10 width=33) (actual time=0.019..0.085 rows=20 loops=1)
  Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{6d6be196-e0ef-4c1f-bc97-3de2bcd28e3a,94d83c45-a991-4e2e-9347-8de647506fa8,0e07cd65-4524-42fc-88a9-0cc83f190bc1,135de12d-d2ba-434b-b3ab-e063eeaa6c0d,d6d85e94-e6ee-440b-8f1b-55d83d0ce0db,0ab12a1b-76dd-40fc-9539-7f25eba01f52,86d1c8ec-f076-4d2a-a7d9-8663abd8f71d,b47d8482-39d5-4737-83b6-47539e0eda0f,61f53cce-3b74-425f-9bb0-674dbd60cbba,d93d8dcb-8d2e-44b2-a4ee-c2206f6b640b,a0257540-b8e2-498b-9b45-5a39d310ba41,8baaad01-d0d7-4c94-8804-ce7b044fe9b8,667070f4-ba3d-47d2-98a6-656d1d213b88,334aca3e-c11a-4490-94a3-9b11a4ff810d,71660f2a-dcbe-4df9-a805-514c40050a09,4132ca1d-4534-49b3-86bc-e30ec26efdd1,3bd39e8c-c38a-494a-8eb5-ee360c87bd60,05e65a41-a7da-4164-a2e1-20641a87c58d,435d44ba-72c7-43ac-9dda-9f18eed6290b,7d8aee7f-ee2c-4f0f-950e-3ea76bbfb859}'::uuid[])))
  Filter: (deleted_at IS NULL)
  Buffers: shared hit=37
Planning:
  Buffers: shared hit=2
Planning Time: 0.158 ms
Execution Time: 0.096 ms
```

## 公司列表（0.03 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.29..3.21 rows=20 width=499) (actual time=0.013..0.019 rows=20 loops=1)
  Buffers: shared hit=3
  ->  Index Scan using companies_recent on companies  (cost=0.29..437.23 rows=3000 width=499) (actual time=0.013..0.016 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.100 ms
Execution Time: 0.031 ms
```

## 公司列表（0.47 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=152.29..152.30 rows=1 width=8) (actual time=0.458..0.459 rows=1 loops=1)
  Buffers: shared hit=24
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..144.79 rows=3000 width=0) (actual time=0.017..0.303 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=24
Planning:
  Buffers: shared hit=2
Planning Time: 0.120 ms
Execution Time: 0.472 ms
```

## 公司列表（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.015..0.027 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.014..0.016 rows=3 loops=1)
        Filter: ((id = ANY ('{2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,fcdde809-da04-48ac-86c7-0201f1afa292,5835a20f-cda9-4780-98d0-4f38b98301ef}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.005 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.010 rows=3 loops=1)
        Filter: ((id = ANY ('{aae8712b-7c28-45ab-be36-dfc2668f59f4,f06dc974-1906-476f-8ccf-b4a2a9eb5be2,a78a0a55-c6e3-44e0-addc-30d06d511c46}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.171 ms
Execution Time: 0.043 ms
```

## 线索详情（0.02 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.010..0.010 rows=1 loops=1)
  Index Cond: (id = '4bba1fc5-0375-44a9-a208-f119b5f7c179'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.080 ms
Execution Time: 0.017 ms
```

## 线索详情（0.03 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.011..0.019 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.010..0.012 rows=2 loops=1)
        Filter: ((id = ANY ('{2ee65401-61b6-49bb-91f5-9dbbeaaf4d0e,fcdde809-da04-48ac-86c7-0201f1afa292}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.002..0.007 rows=1 loops=1)
        Filter: ((id = ANY ('{f7f639e6-dfae-4355-b067-74dac871323b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.141 ms
Execution Time: 0.033 ms
```

## 线索动态（0.02 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.010..0.011 rows=1 loops=1)
  Index Cond: (id = '4bba1fc5-0375-44a9-a208-f119b5f7c179'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.112 ms
Execution Time: 0.021 ms
```

## 线索动态（0.11 ms）

```sql
select "a"."id", "a"."action", "a"."actor_id", "u"."name", "a"."changes", "a"."at" from "app"."audit_log" as "a" left join "app"."users" as "u" on "u"."id" = "a"."actor_id" where "a"."object" = $1 and "a"."record_id" = $2 order by "a"."at" desc, "a"."id" desc limit $3 offset $4
```

```
Limit  (cost=17.72..17.76 rows=2 width=86) (actual time=0.088..0.091 rows=20 loops=1)
  Buffers: shared hit=27
  ->  Incremental Sort  (cost=17.72..17.76 rows=2 width=86) (actual time=0.087..0.089 rows=20 loops=1)
        Sort Key: a.at DESC, a.id DESC
        Presorted Key: a.at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=27
        ->  Nested Loop Left Join  (cost=0.43..17.71 rows=1 width=86) (actual time=0.035..0.079 rows=21 loops=1)
              Join Filter: (u.id = a.actor_id)
              Rows Removed by Join Filter: 21
              Buffers: shared hit=27
              ->  Index Scan using audit_log_record on audit_log a  (cost=0.43..8.45 rows=1 width=75) (actual time=0.021..0.025 rows=21 loops=1)
                    Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (object = 'leads'::text) AND (record_id = '4bba1fc5-0375-44a9-a208-f119b5f7c179'::uuid))
                    Buffers: shared hit=5
              ->  Seq Scan on users u  (cost=0.00..9.21 rows=4 width=27) (actual time=0.002..0.002 rows=2 loops=21)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Rows Removed by Filter: 1
                    Buffers: shared hit=22
                    SubPlan 2
                      ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=1
Planning:
  Buffers: shared hit=4
Planning Time: 0.206 ms
Execution Time: 0.112 ms
```

## 平台公司列表第 1 页（特权函数内部，4.89 ms）

```
duration: 0.007 ms  plan:
Query Text: SELECT set_config('app.user_id', $1, true)
Query Parameters: $1 = 'a0b79efb-d94e-4e66-8636-a9e2a5fec801'
Result  (cost=0.00..0.01 rows=1 width=32) (actual time=0.005..0.006 rows=1 loops=1)

duration: 0.013 ms  plan:
Query Text: NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false)
Result  (cost=1.16..1.17 rows=1 width=1) (actual time=0.011..0.012 rows=1 loops=1)
  Buffers: shared hit=1
  InitPlan 1
    ->  Seq Scan on users u  (cost=0.00..1.16 rows=1 width=1) (actual time=0.006..0.010 rows=1 loops=1)
          Filter: (id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 6
          Buffers: shared hit=1

duration: 0.254 ms  plan:
Query Text: SELECT app.require_platform_admin()
Result  (cost=0.00..0.26 rows=1 width=4) (actual time=0.246..0.246 rows=1 loops=1)
  Buffers: shared hit=37

duration: 0.745 ms  plan:
Query Text: WITH page AS (
    -- 按编号走唯一索引取一页；搜索走名称三元组索引
    SELECT x.* FROM app.tenants x
    WHERE (p_status IS NULL OR x.status = p_status)
      AND (q IS NULL OR x.name ILIKE '%' || q || '%' OR x.no::text = q)
    ORDER BY x.no LIMIT p_limit OFFSET p_offset
  ), mc AS (
    SELECT m.tenant_id, count(*)::int AS n FROM app.memberships m
    WHERE m.tenant_id IN (SELECT page.id FROM page) AND m.status = 'active' GROUP BY m.tenant_id
  ), fa AS (
    SELECT DISTINCT ON (m.tenant_id) m.tenant_id, u.email::text AS email
    FROM app.memberships m JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id JOIN app.users u ON u.id = m.user_id
    WHERE m.tenant_id IN (SELECT page.id FROM page) AND r.key = 'admin' ORDER BY m.tenant_id, m.created_at
  ), pa AS (
    SELECT DISTINCT ON (i.tenant_id) i.tenant_id, i.email::text AS email
    FROM app.invitations i JOIN app.roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
    WHERE i.tenant_id IN (SELECT page.id FROM page) AND r.key = 'admin' AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    ORDER BY i.tenant_id, i.created_at DESC
  )
  SELECT p.id, p.no, p.name, p.status, p.default_locale, p.time_zone, p.currency, p.created_at,
         coalesce(mc.n, 0), fa.email, pa.email,
         (SELECT count(*)::int FROM app.tenants x WHERE (p_status IS NULL OR x.status = p_status)
            AND (q IS NULL OR x.name ILIKE '%' || q || '%' OR x.no::text = q))
  FROM page p LEFT JOIN mc ON mc.tenant_id = p.id LEFT JOIN fa ON fa.tenant_id = p.id LEFT JOIN pa ON pa.tenant_id = p.id
  ORDER BY p.no
Sort  (cost=98.08..98.13 rows=20 width=260) (actual time=0.729..0.740 rows=20 loops=1)
  Sort Key: p.no
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=58
  CTE page
    ->  Limit  (cost=0.28..2.08 rows=20 width=107) (actual time=0.019..0.029 rows=20 loops=1)
          Buffers: shared hit=4
          ->  Index Scan using tenants_no_key on tenants x  (cost=0.28..270.31 rows=3002 width=107) (actual time=0.018..0.026 rows=20 loops=1)
                Buffers: shared hit=4
  InitPlan 2
    ->  Aggregate  (cost=87.52..87.54 rows=1 width=4) (actual time=0.407..0.407 rows=1 loops=1)
          Buffers: shared hit=50
          ->  Seq Scan on tenants x_1  (cost=0.00..80.02 rows=3002 width=0) (actual time=0.003..0.259 rows=3002 loops=1)
                Buffers: shared hit=50
  ->  Hash Left Join  (cost=7.45..8.04 rows=20 width=260) (actual time=0.689..0.711 rows=20 loops=1)
        Hash Cond: (p.id = pa.tenant_id)
        Buffers: shared hit=58
        ->  Hash Left Join  (cost=5.99..6.51 rows=20 width=224) (actual time=0.234..0.251 rows=20 loops=1)
              Hash Cond: (p.id = fa.tenant_id)
              Buffers: shared hit=8
              ->  Hash Left Join  (cost=1.91..2.37 rows=20 width=192) (actual time=0.104..0.112 rows=20 loops=1)
                    Hash Cond: (p.id = mc.tenant_id)
                    Buffers: shared hit=5
                    ->  CTE Scan on page p  (cost=0.00..0.40 rows=20 width=188) (actual time=0.021..0.022 rows=20 loops=1)
                          Buffers: shared hit=3
                    ->  Hash  (cost=1.88..1.88 rows=2 width=20) (actual time=0.062..0.064 rows=2 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 9kB
                          Buffers: shared hit=2
                          ->  Subquery Scan on mc  (cost=1.84..1.88 rows=2 width=20) (actual time=0.059..0.061 rows=2 loops=1)
                                Buffers: shared hit=2
                                ->  HashAggregate  (cost=1.84..1.86 rows=2 width=20) (actual time=0.059..0.060 rows=2 loops=1)
                                      Group Key: m.tenant_id
                                      Batches: 1  Memory Usage: 24kB
                                      Buffers: shared hit=2
                                      ->  Hash Semi Join  (cost=0.65..1.81 rows=6 width=16) (actual time=0.050..0.054 rows=6 loops=1)
                                            Hash Cond: (m.tenant_id = page.id)
                                            Buffers: shared hit=2
                                            ->  Seq Scan on memberships m  (cost=0.00..1.07 rows=6 width=16) (actual time=0.009..0.010 rows=6 loops=1)
                                                  Filter: (status = 'active'::text)
                                                  Buffers: shared hit=1
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.021..0.021 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  Buffers: shared hit=1
                                                  ->  CTE Scan on page  (cost=0.00..0.40 rows=20 width=16) (actual time=0.001..0.015 rows=20 loops=1)
                                                        Buffers: shared hit=1
              ->  Hash  (cost=4.06..4.06 rows=2 width=48) (actual time=0.115..0.121 rows=2 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=3
                    ->  Subquery Scan on fa  (cost=4.03..4.06 rows=2 width=48) (actual time=0.111..0.118 rows=2 loops=1)
                          Buffers: shared hit=3
                          ->  Unique  (cost=4.03..4.04 rows=2 width=56) (actual time=0.110..0.117 rows=2 loops=1)
                                Buffers: shared hit=3
                                ->  Sort  (cost=4.03..4.03 rows=2 width=56) (actual time=0.110..0.116 rows=2 loops=1)
                                      Sort Key: m_1.tenant_id, m_1.created_at
                                      Sort Method: quicksort  Memory: 25kB
                                      Buffers: shared hit=3
                                      ->  Hash Semi Join  (cost=2.87..4.02 rows=2 width=56) (actual time=0.093..0.101 rows=2 loops=1)
                                            Hash Cond: (r.tenant_id = page_1.id)
                                            Buffers: shared hit=3
                                            ->  Hash Join  (cost=2.22..3.34 rows=2 width=65) (actual time=0.061..0.068 rows=2 loops=1)
                                                  Hash Cond: (u.id = m_1.user_id)
                                                  Buffers: shared hit=3
                                                  ->  Seq Scan on users u  (cost=0.00..1.07 rows=7 width=41) (actual time=0.003..0.004 rows=7 loops=1)
                                                        Buffers: shared hit=1
                                                  ->  Hash  (cost=2.20..2.20 rows=2 width=56) (actual time=0.036..0.041 rows=2 loops=1)
                                                        Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                        Buffers: shared hit=2
                                                        ->  Hash Join  (cost=1.10..2.20 rows=2 width=56) (actual time=0.028..0.031 rows=2 loops=1)
                                                              Hash Cond: ((m_1.tenant_id = r.tenant_id) AND (m_1.role_id = r.id))
                                                              Buffers: shared hit=2
                                                              ->  Seq Scan on memberships m_1  (cost=0.00..1.06 rows=6 width=56) (actual time=0.002..0.002 rows=6 loops=1)
                                                                    Buffers: shared hit=1
                                                              ->  Hash  (cost=1.07..1.07 rows=2 width=32) (actual time=0.008..0.008 rows=2 loops=1)
                                                                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                                    Buffers: shared hit=1
                                                                    ->  Seq Scan on roles r  (cost=0.00..1.07 rows=2 width=32) (actual time=0.004..0.006 rows=2 loops=1)
                                                                          Filter: (key = 'admin'::text)
                                                                          Rows Removed by Filter: 4
                                                                          Buffers: shared hit=1
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.014..0.014 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page page_1  (cost=0.00..0.40 rows=20 width=16) (actual time=0.000..0.002 rows=20 loops=1)
        ->  Hash  (cost=1.44..1.44 rows=1 width=48) (actual time=0.019..0.019 rows=0 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 8kB
              ->  Subquery Scan on pa  (cost=1.43..1.44 rows=1 width=48) (actual time=0.018..0.019 rows=0 loops=1)
                    ->  Unique  (cost=1.43..1.43 rows=1 width=56) (actual time=0.018..0.019 rows=0 loops=1)
                          ->  Sort  (cost=1.43..1.43 rows=1 width=56) (actual time=0.018..0.018 rows=0 loops=1)
                                Sort Key: i.tenant_id, i.created_at DESC
                                Sort Method: quicksort  Memory: 25kB
                                ->  Nested Loop  (cost=0.13..1.42 rows=1 width=56) (actual time=0.002..0.003 rows=0 loops=1)
                                      Join Filter: ((r_1.tenant_id = i.tenant_id) AND (r_1.id = i.role_id))
                                      ->  Nested Loop Semi Join  (cost=0.00..0.65 rows=1 width=88) (actual time=0.002..0.002 rows=0 loops=1)
                                            Join Filter: (i.tenant_id = page_2.id)
                                            ->  Seq Scan on invitations i  (cost=0.00..0.00 rows=1 width=72) (actual time=0.002..0.002 rows=0 loops=1)
                                                  Filter: ((accepted_at IS NULL) AND (revoked_at IS NULL))
                                            ->  CTE Scan on page page_2  (cost=0.00..0.40 rows=20 width=16) (never executed)
                                      ->  Index Scan using roles_tenant_id_key_key on roles r_1  (cost=0.13..0.75 rows=1 width=32) (never executed)
                                            Index Cond: ((tenant_id = page_2.id) AND (key = 'admin'::text))

duration: 4.888 ms  plan:
Query Text: SELECT * FROM app.platform_list_tenants(NULL, NULL, 20, 0)
Function Scan on platform_list_tenants  (cost=0.25..10.25 rows=1000 width=260) (actual time=4.866..4.868 rows=20 loops=1)
  Buffers: shared hit=790
```

## 平台公司列表按名称搜索（特权函数内部，4.11 ms）

```
duration: 0.005 ms  plan:
Query Text: SELECT set_config('app.user_id', $1, true)
Query Parameters: $1 = 'a0b79efb-d94e-4e66-8636-a9e2a5fec801'
Result  (cost=0.00..0.01 rows=1 width=32) (actual time=0.003..0.004 rows=1 loops=1)

duration: 0.015 ms  plan:
Query Text: NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false)
Result  (cost=1.16..1.17 rows=1 width=1) (actual time=0.014..0.014 rows=1 loops=1)
  Buffers: shared hit=1
  InitPlan 1
    ->  Seq Scan on users u  (cost=0.00..1.16 rows=1 width=1) (actual time=0.009..0.013 rows=1 loops=1)
          Filter: (id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 6
          Buffers: shared hit=1

duration: 0.079 ms  plan:
Query Text: SELECT app.require_platform_admin()
Result  (cost=0.00..0.26 rows=1 width=4) (actual time=0.069..0.069 rows=1 loops=1)
  Buffers: shared hit=1

duration: 1.882 ms  plan:
Query Text: WITH page AS (
    -- 按编号走唯一索引取一页；搜索走名称三元组索引
    SELECT x.* FROM app.tenants x
    WHERE (p_status IS NULL OR x.status = p_status)
      AND (q IS NULL OR x.name ILIKE '%' || q || '%' OR x.no::text = q)
    ORDER BY x.no LIMIT p_limit OFFSET p_offset
  ), mc AS (
    SELECT m.tenant_id, count(*)::int AS n FROM app.memberships m
    WHERE m.tenant_id IN (SELECT page.id FROM page) AND m.status = 'active' GROUP BY m.tenant_id
  ), fa AS (
    SELECT DISTINCT ON (m.tenant_id) m.tenant_id, u.email::text AS email
    FROM app.memberships m JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id JOIN app.users u ON u.id = m.user_id
    WHERE m.tenant_id IN (SELECT page.id FROM page) AND r.key = 'admin' ORDER BY m.tenant_id, m.created_at
  ), pa AS (
    SELECT DISTINCT ON (i.tenant_id) i.tenant_id, i.email::text AS email
    FROM app.invitations i JOIN app.roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
    WHERE i.tenant_id IN (SELECT page.id FROM page) AND r.key = 'admin' AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    ORDER BY i.tenant_id, i.created_at DESC
  )
  SELECT p.id, p.no, p.name, p.status, p.default_locale, p.time_zone, p.currency, p.created_at,
         coalesce(mc.n, 0), fa.email, pa.email,
         (SELECT count(*)::int FROM app.tenants x WHERE (p_status IS NULL OR x.status = p_status)
            AND (q IS NULL OR x.name ILIKE '%' || q || '%' OR x.no::text = q))
  FROM page p LEFT JOIN mc ON mc.tenant_id = p.id LEFT JOIN fa ON fa.tenant_id = p.id LEFT JOIN pa ON pa.tenant_id = p.id
  ORDER BY p.no
Sort  (cost=177.84..177.89 rows=20 width=260) (actual time=1.871..1.877 rows=20 loops=1)
  Sort Key: p.no
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=172
  CTE page
    ->  Limit  (cost=0.28..2.82 rows=20 width=107) (actual time=0.254..0.266 rows=20 loops=1)
          Buffers: shared hit=69
          ->  Index Scan using tenants_no_key on tenants x  (cost=0.28..381.33 rows=3002 width=107) (actual time=0.253..0.263 rows=20 loops=1)
                Filter: ((name ~~* '%Perf%'::text) OR ((no)::text = 'Perf'::text))
                Rows Removed by Filter: 2
                Buffers: shared hit=69
  InitPlan 2
    ->  Aggregate  (cost=166.54..166.56 rows=1 width=4) (actual time=1.426..1.427 rows=1 loops=1)
          Buffers: shared hit=99
          ->  Seq Scan on tenants x_1  (cost=0.00..159.04 rows=3002 width=0) (actual time=0.025..1.274 rows=3000 loops=1)
                Filter: ((name ~~* '%Perf%'::text) OR ((no)::text = 'Perf'::text))
                Rows Removed by Filter: 2
                Buffers: shared hit=99
  ->  Hash Left Join  (cost=7.45..8.04 rows=20 width=260) (actual time=1.840..1.856 rows=20 loops=1)
        Hash Cond: (p.id = pa.tenant_id)
        Buffers: shared hit=172
        ->  Hash Left Join  (cost=5.99..6.51 rows=20 width=224) (actual time=0.400..0.413 rows=20 loops=1)
              Hash Cond: (p.id = fa.tenant_id)
              Buffers: shared hit=73
              ->  Hash Left Join  (cost=1.91..2.37 rows=20 width=192) (actual time=0.321..0.329 rows=20 loops=1)
                    Hash Cond: (p.id = mc.tenant_id)
                    Buffers: shared hit=70
                    ->  CTE Scan on page p  (cost=0.00..0.40 rows=20 width=188) (actual time=0.260..0.261 rows=20 loops=1)
                          Buffers: shared hit=69
                    ->  Hash  (cost=1.88..1.88 rows=2 width=20) (actual time=0.045..0.046 rows=0 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 8kB
                          Buffers: shared hit=1
                          ->  Subquery Scan on mc  (cost=1.84..1.88 rows=2 width=20) (actual time=0.045..0.046 rows=0 loops=1)
                                Buffers: shared hit=1
                                ->  HashAggregate  (cost=1.84..1.86 rows=2 width=20) (actual time=0.044..0.045 rows=0 loops=1)
                                      Group Key: m.tenant_id
                                      Batches: 1  Memory Usage: 24kB
                                      Buffers: shared hit=1
                                      ->  Hash Semi Join  (cost=0.65..1.81 rows=6 width=16) (actual time=0.043..0.044 rows=0 loops=1)
                                            Hash Cond: (m.tenant_id = page.id)
                                            Buffers: shared hit=1
                                            ->  Seq Scan on memberships m  (cost=0.00..1.07 rows=6 width=16) (actual time=0.006..0.007 rows=6 loops=1)
                                                  Filter: (status = 'active'::text)
                                                  Buffers: shared hit=1
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.026..0.026 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page  (cost=0.00..0.40 rows=20 width=16) (actual time=0.001..0.020 rows=20 loops=1)
              ->  Hash  (cost=4.06..4.06 rows=2 width=48) (actual time=0.069..0.071 rows=0 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 8kB
                    Buffers: shared hit=3
                    ->  Subquery Scan on fa  (cost=4.03..4.06 rows=2 width=48) (actual time=0.069..0.071 rows=0 loops=1)
                          Buffers: shared hit=3
                          ->  Unique  (cost=4.03..4.04 rows=2 width=56) (actual time=0.069..0.071 rows=0 loops=1)
                                Buffers: shared hit=3
                                ->  Sort  (cost=4.03..4.03 rows=2 width=56) (actual time=0.069..0.070 rows=0 loops=1)
                                      Sort Key: m_1.tenant_id, m_1.created_at
                                      Sort Method: quicksort  Memory: 25kB
                                      Buffers: shared hit=3
                                      ->  Hash Semi Join  (cost=2.87..4.02 rows=2 width=56) (actual time=0.057..0.058 rows=0 loops=1)
                                            Hash Cond: (r.tenant_id = page_1.id)
                                            Buffers: shared hit=3
                                            ->  Hash Join  (cost=2.22..3.34 rows=2 width=65) (actual time=0.041..0.043 rows=2 loops=1)
                                                  Hash Cond: (u.id = m_1.user_id)
                                                  Buffers: shared hit=3
                                                  ->  Seq Scan on users u  (cost=0.00..1.07 rows=7 width=41) (actual time=0.003..0.004 rows=7 loops=1)
                                                        Buffers: shared hit=1
                                                  ->  Hash  (cost=2.20..2.20 rows=2 width=56) (actual time=0.027..0.028 rows=2 loops=1)
                                                        Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                        Buffers: shared hit=2
                                                        ->  Hash Join  (cost=1.10..2.20 rows=2 width=56) (actual time=0.023..0.026 rows=2 loops=1)
                                                              Hash Cond: ((m_1.tenant_id = r.tenant_id) AND (m_1.role_id = r.id))
                                                              Buffers: shared hit=2
                                                              ->  Seq Scan on memberships m_1  (cost=0.00..1.06 rows=6 width=56) (actual time=0.002..0.002 rows=6 loops=1)
                                                                    Buffers: shared hit=1
                                                              ->  Hash  (cost=1.07..1.07 rows=2 width=32) (actual time=0.008..0.009 rows=2 loops=1)
                                                                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                                    Buffers: shared hit=1
                                                                    ->  Seq Scan on roles r  (cost=0.00..1.07 rows=2 width=32) (actual time=0.004..0.006 rows=2 loops=1)
                                                                          Filter: (key = 'admin'::text)
                                                                          Rows Removed by Filter: 4
                                                                          Buffers: shared hit=1
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.006..0.006 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page page_1  (cost=0.00..0.40 rows=20 width=16) (actual time=0.000..0.002 rows=20 loops=1)
        ->  Hash  (cost=1.44..1.44 rows=1 width=48) (actual time=0.006..0.007 rows=0 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 8kB
              ->  Subquery Scan on pa  (cost=1.43..1.44 rows=1 width=48) (actual time=0.006..0.007 rows=0 loops=1)
                    ->  Unique  (cost=1.43..1.43 rows=1 width=56) (actual time=0.006..0.006 rows=0 loops=1)
                          ->  Sort  (cost=1.43..1.43 rows=1 width=56) (actual time=0.005..0.006 rows=0 loops=1)
                                Sort Key: i.tenant_id, i.created_at DESC
                                Sort Method: quicksort  Memory: 25kB
                                ->  Nested Loop  (cost=0.13..1.42 rows=1 width=56) (actual time=0.002..0.002 rows=0 loops=1)
                                      Join Filter: ((r_1.tenant_id = i.tenant_id) AND (r_1.id = i.role_id))
                                      ->  Nested Loop Semi Join  (cost=0.00..0.65 rows=1 width=88) (actual time=0.002..0.002 rows=0 loops=1)
                                            Join Filter: (i.tenant_id = page_2.id)
                                            ->  Seq Scan on invitations i  (cost=0.00..0.00 rows=1 width=72) (actual time=0.001..0.001 rows=0 loops=1)
                                                  Filter: ((accepted_at IS NULL) AND (revoked_at IS NULL))
                                            ->  CTE Scan on page page_2  (cost=0.00..0.40 rows=20 width=16) (never executed)
                                      ->  Index Scan using roles_tenant_id_key_key on roles r_1  (cost=0.13..0.75 rows=1 width=32) (never executed)
                                            Index Cond: ((tenant_id = page_2.id) AND (key = 'admin'::text))

duration: 4.106 ms  plan:
Query Text: SELECT * FROM app.platform_list_tenants('Perf', NULL, 20, 0)
Function Scan on platform_list_tenants  (cost=0.25..10.25 rows=1000 width=260) (actual time=4.087..4.089 rows=20 loops=1)
  Buffers: shared hit=306
```

**通过**：36 条查询，没有大表顺序扫描，全部低于 200ms。
