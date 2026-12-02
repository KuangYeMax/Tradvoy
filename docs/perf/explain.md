# 主要查询的 EXPLAIN (ANALYZE, BUFFERS)

> `pnpm perf:explain` 生成。数据：tradvoy_perf（每家公司 1 万线索 / 3 千公司 / 2 万商机）。以应用角色 tradvoy_app、带公司上下文执行，行级安全条件已包含在计划里。
> 门禁：业务大表不得出现 Seq Scan，单条执行不超过 200ms。

## 线索列表第 1 页（0.03 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.30..13.59 rows=20 width=1169) (actual time=0.010..0.016 rows=20 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using leads_recent on leads  (cost=0.30..6644.80 rows=10000 width=1169) (actual time=0.010..0.014 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=5
Planning Time: 0.094 ms
Execution Time: 0.025 ms
```

## 线索列表第 1 页（1.58 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.567..1.568 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.008..1.046 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.062 ms
Execution Time: 1.578 ms
```

## 线索列表第 1 页（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.014..0.026 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.013..0.015 rows=3 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d,ffb4761a-31d6-4a0b-abfd-f4a058931cc3}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.005 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{1224a678-7c04-4d7b-9859-3a3e76c52575,c30dbe9a-a484-4b0c-90d7-30b5d6a9cb8a,520c7eda-da6b-4282-8e7c-1eb571deaf21}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.182 ms
Execution Time: 0.044 ms
```

## 成员候选（前 50 个）（0.05 ms）

```sql
select "u"."id", "u"."name", "m"."status" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" order by "u"."name", "u"."id" limit $1
```

```
Limit  (cost=10.41..10.42 rows=2 width=34) (actual time=0.032..0.034 rows=3 loops=1)
  Buffers: shared hit=3
  ->  Sort  (cost=10.41..10.42 rows=2 width=34) (actual time=0.032..0.033 rows=3 loops=1)
        Sort Key: u.name, u.id
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=3
        ->  Hash Join  (cost=1.17..10.40 rows=2 width=34) (actual time=0.021..0.025 rows=3 loops=1)
              Hash Cond: (u.id = m.user_id)
              Buffers: shared hit=3
              ->  Seq Scan on users u  (cost=0.00..9.21 rows=4 width=27) (actual time=0.011..0.014 rows=3 loops=1)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Rows Removed by Filter: 4
                    Buffers: shared hit=2
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=1
              ->  Hash  (cost=1.14..1.14 rows=3 width=23) (actual time=0.006..0.006 rows=3 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=1
                    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=23) (actual time=0.001..0.004 rows=3 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=8
Planning Time: 0.192 ms
Execution Time: 0.052 ms
```

## 成员候选按姓名搜索（0.07 ms）

```sql
select "u"."id", "u"."name", "m"."status" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" where ("u"."name" ilike $1 or "u"."username" ilike $2 or "u"."email" ilike $3) order by "u"."name", "u"."id" limit $4
```

```
Limit  (cost=10.46..10.47 rows=2 width=34) (actual time=0.042..0.044 rows=3 loops=1)
  Buffers: shared hit=3
  ->  Sort  (cost=10.46..10.47 rows=2 width=34) (actual time=0.042..0.043 rows=3 loops=1)
        Sort Key: u.name, u.id
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=3
        ->  Hash Join  (cost=1.17..10.45 rows=2 width=34) (actual time=0.034..0.040 rows=3 loops=1)
              Hash Cond: (u.id = m.user_id)
              Buffers: shared hit=3
              ->  Seq Scan on users u  (cost=0.00..9.26 rows=4 width=27) (actual time=0.026..0.030 rows=3 loops=1)
                    Filter: (((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))) AND ((name ~~* '%a%'::text) OR (username ~~* '%a%'::citext) OR (email ~~* '%a%'::citext)))
                    Rows Removed by Filter: 4
                    Buffers: shared hit=2
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=1
              ->  Hash  (cost=1.14..1.14 rows=3 width=23) (actual time=0.006..0.006 rows=3 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=1
                    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=23) (actual time=0.002..0.004 rows=3 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=8
Planning Time: 0.171 ms
Execution Time: 0.071 ms
```

## 线索列表末页（2.60 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=6631.51..6644.80 rows=20 width=1169) (actual time=2.584..2.591 rows=20 loops=1)
  Buffers: shared hit=966
  ->  Index Scan using leads_recent on leads  (cost=0.30..6644.80 rows=10000 width=1169) (actual time=0.010..2.235 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=966
Planning:
  Buffers: shared hit=5
Planning Time: 0.097 ms
Execution Time: 2.603 ms
```

## 线索列表末页（1.36 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.354..1.355 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.011..0.883 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.080 ms
Execution Time: 1.365 ms
```

## 线索列表末页（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.013..0.026 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.013..0.016 rows=3 loops=1)
        Filter: ((id = ANY ('{5842bd18-09b7-4992-b795-f47b9d7b196d,2b813968-8aed-4eb2-ad03-b52f6495707e,ffb4761a-31d6-4a0b-abfd-f4a058931cc3}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{520c7eda-da6b-4282-8e7c-1eb571deaf21,1224a678-7c04-4d7b-9859-3a3e76c52575,c30dbe9a-a484-4b0c-90d7-30b5d6a9cb8a}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.161 ms
Execution Time: 0.041 ms
```

## 线索名称搜索（6.18 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "name" ilike $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=6.168..6.171 rows=11 loops=1)
  Buffers: shared hit=874
  ->  Sort  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=6.167..6.169 rows=11 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 36kB
        Buffers: shared hit=874
        ->  Bitmap Heap Scan on leads  (cost=111.30..2090.30 rows=1 width=1169) (actual time=0.704..6.159 rows=11 loops=1)
              Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Filter: ((deleted_at IS NULL) AND (name ~~* '%Lead 777%'::text))
              Rows Removed by Filter: 9989
              Heap Blocks: exact=865
              Buffers: shared hit=874
              ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.182..0.182 rows=10000 loops=1)
                    Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.088 ms
Execution Time: 6.185 ms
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
        Filter: ((id = ANY ('{5842bd18-09b7-4992-b795-f47b9d7b196d,2b813968-8aed-4eb2-ad03-b52f6495707e,ffb4761a-31d6-4a0b-abfd-f4a058931cc3}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{520c7eda-da6b-4282-8e7c-1eb571deaf21,1224a678-7c04-4d7b-9859-3a3e76c52575,c30dbe9a-a484-4b0c-90d7-30b5d6a9cb8a}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.166 ms
Execution Time: 0.041 ms
```

## 线索按自定义字段筛选（0.39 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=0.30..1334.20 rows=20 width=1169) (actual time=0.013..0.382 rows=20 loops=1)
  Buffers: shared hit=91
  ->  Index Scan using leads_recent on leads  (cost=0.30..6669.80 rows=100 width=1169) (actual time=0.012..0.379 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (custom @> '{"cf_perf0001": "v7"}'::jsonb)
        Rows Removed by Filter: 936
        Buffers: shared hit=91
Planning:
  Buffers: shared hit=5
Planning Time: 0.084 ms
Execution Time: 0.393 ms
```

## 线索按自定义字段筛选（3.85 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb
```

```
Aggregate  (cost=2090.57..2090.58 rows=1 width=8) (actual time=3.838..3.839 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=111.32..2090.32 rows=100 width=0) (actual time=0.265..3.823 rows=200 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (custom @> '{"cf_perf0001": "v7"}'::jsonb))
        Rows Removed by Filter: 9800
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.177..0.178 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.078 ms
Execution Time: 3.854 ms
```

## 线索按自定义字段筛选（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.013..0.025 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.013..0.015 rows=3 loops=1)
        Filter: ((id = ANY ('{5842bd18-09b7-4992-b795-f47b9d7b196d,ffb4761a-31d6-4a0b-abfd-f4a058931cc3,2b813968-8aed-4eb2-ad03-b52f6495707e}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{520c7eda-da6b-4282-8e7c-1eb571deaf21,c30dbe9a-a484-4b0c-90d7-30b5d6a9cb8a,1224a678-7c04-4d7b-9859-3a3e76c52575}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.163 ms
Execution Time: 0.040 ms
```

## 线索按来源筛选 + 名称排序（0.03 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2) order by "name" asc, "id" asc limit $3 offset $4
```

```
Limit  (cost=0.42..27.80 rows=20 width=1169) (actual time=0.012..0.023 rows=20 loops=1)
  Buffers: shared hit=16
  ->  Index Scan using leads_by_name on leads  (cost=0.42..6845.92 rows=5000 width=1169) (actual time=0.011..0.021 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (source = ANY ('{website,ai}'::text[]))
        Rows Removed by Filter: 21
        Buffers: shared hit=16
Planning:
  Buffers: shared hit=5
Planning Time: 0.090 ms
Execution Time: 0.033 ms
```

## 线索按来源筛选 + 名称排序（2.90 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2)
```

```
Aggregate  (cost=2104.05..2104.06 rows=1 width=8) (actual time=2.890..2.891 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=112.55..2091.55 rows=5000 width=0) (actual time=0.233..2.650 rows=5000 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (source = ANY ('{website,ai}'::text[])))
        Rows Removed by Filter: 5000
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.158..0.158 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.059 ms
Execution Time: 2.904 ms
```

## 线索按来源筛选 + 名称排序（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.012..0.022 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.012..0.013 rows=3 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d,ffb4761a-31d6-4a0b-abfd-f4a058931cc3}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.002..0.008 rows=3 loops=1)
        Filter: ((id = ANY ('{1224a678-7c04-4d7b-9859-3a3e76c52575,c30dbe9a-a484-4b0c-90d7-30b5d6a9cb8a,520c7eda-da6b-4282-8e7c-1eb571deaf21}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.157 ms
Execution Time: 0.036 ms
```

## 我负责的线索（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.84..51.76 rows=20 width=1169) (actual time=0.031..0.033 rows=20 loops=1)
  Buffers: shared hit=9
  ->  Incremental Sort  (cost=2.84..4080.78 rows=1667 width=1169) (actual time=0.030..0.031 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 45kB  Peak Memory: 45kB
        Buffers: shared hit=9
        ->  Index Scan using leads_owner on leads  (cost=0.42..4005.76 rows=1667 width=1169) (actual time=0.015..0.019 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = '2b813968-8aed-4eb2-ad03-b52f6495707e'::uuid))
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.090 ms
Execution Time: 0.044 ms
```

## 我负责的线索（0.54 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1
```

```
Aggregate  (cost=121.93..121.94 rows=1 width=8) (actual time=0.525..0.525 rows=1 loops=1)
  Buffers: shared hit=45
  ->  Index Only Scan using leads_owner on leads  (cost=0.42..117.76 rows=1667 width=0) (actual time=0.021..0.363 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = '2b813968-8aed-4eb2-ad03-b52f6495707e'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=45
Planning:
  Buffers: shared hit=5
Planning Time: 0.140 ms
Execution Time: 0.540 ms
```

## 我负责的线索（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.015..0.025 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.015..0.016 rows=2 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.005 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.008 rows=1 loops=1)
        Filter: ((id = ANY ('{1224a678-7c04-4d7b-9859-3a3e76c52575}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.197 ms
Execution Time: 0.042 ms
```

## 线索列表按状态分组（按状态排序，每页 50）（1.86 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "status_id" asc, "id" asc limit $1 offset $2
```

```
Limit  (cost=1175.87..1205.88 rows=50 width=1169) (actual time=1.835..1.842 rows=50 loops=1)
  Buffers: shared hit=918
  ->  Incremental Sort  (cost=1175.87..7178.24 rows=10000 width=1169) (actual time=1.834..1.837 rows=50 loops=1)
        Sort Key: status_id, id
        Presorted Key: status_id
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 90kB  Peak Memory: 90kB
        Pre-sorted Groups: 1  Sort Method: top-N heapsort  Average Memory: 101kB  Peak Memory: 101kB
        Buffers: shared hit=918
        ->  Index Scan using leads_status on leads  (cost=0.42..6720.92 rows=10000 width=1169) (actual time=0.013..0.834 rows=3335 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=918
Planning:
  Buffers: shared hit=5
Planning Time: 0.112 ms
Execution Time: 1.860 ms
```

## 线索列表按状态分组（按状态排序，每页 50）（1.39 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.383..1.383 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.008..0.902 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.080 ms
Execution Time: 1.394 ms
```

## 线索列表按状态分组（按状态排序，每页 50）（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.013..0.023 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.013..0.014 rows=2 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.008 rows=1 loops=1)
        Filter: ((id = ANY ('{1224a678-7c04-4d7b-9859-3a3e76c52575}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.174 ms
Execution Time: 0.038 ms
```

## 看板一列：某状态的线索（每列 50）（0.06 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "status_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.84..125.15 rows=50 width=1169) (actual time=0.030..0.043 rows=50 loops=1)
  Buffers: shared hit=16
  ->  Incremental Sort  (cost=2.84..4080.78 rows=1667 width=1169) (actual time=0.030..0.039 rows=50 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 2  Sort Method: quicksort  Average Memory: 57kB  Peak Memory: 57kB
        Buffers: shared hit=16
        ->  Index Scan using leads_status on leads  (cost=0.42..4005.76 rows=1667 width=1169) (actual time=0.010..0.020 rows=51 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (status_id = '1224a678-7c04-4d7b-9859-3a3e76c52575'::uuid))
              Buffers: shared hit=16
Planning:
  Buffers: shared hit=5
Planning Time: 0.089 ms
Execution Time: 0.056 ms
```

## 看板一列：某状态的线索（每列 50）（0.50 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "status_id" = $1
```

```
Aggregate  (cost=121.93..121.94 rows=1 width=8) (actual time=0.490..0.490 rows=1 loops=1)
  Buffers: shared hit=45
  ->  Index Only Scan using leads_status on leads  (cost=0.42..117.76 rows=1667 width=0) (actual time=0.008..0.328 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (status_id = '1224a678-7c04-4d7b-9859-3a3e76c52575'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=45
Planning:
  Buffers: shared hit=5
Planning Time: 0.056 ms
Execution Time: 0.499 ms
```

## 看板一列：某状态的线索（每列 50）（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.012..0.021 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.012..0.013 rows=2 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.002..0.007 rows=1 loops=1)
        Filter: ((id = ANY ('{1224a678-7c04-4d7b-9859-3a3e76c52575}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.155 ms
Execution Time: 0.036 ms
```

## 关联候选：公司按名称前 200（0.08 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "name" asc, "id" asc limit $1 offset $2
```

```
Limit  (cost=0.29..50.33 rows=200 width=499) (actual time=0.009..0.060 rows=200 loops=1)
  Buffers: shared hit=48
  ->  Index Scan using companies_by_name on companies  (cost=0.29..750.90 rows=3000 width=499) (actual time=0.009..0.046 rows=200 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=48
Planning:
  Buffers: shared hit=2
Planning Time: 0.088 ms
Execution Time: 0.076 ms
```

## 关联候选：公司按名称前 200（0.44 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.431..0.431 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.009..0.285 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.049 ms
Execution Time: 0.439 ms
```

## 关联候选：公司按名称前 200（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.012..0.023 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.011..0.013 rows=3 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d,ffb4761a-31d6-4a0b-abfd-f4a058931cc3}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.009 rows=3 loops=1)
        Filter: ((id = ANY ('{b5ef8bb1-15dc-48b0-8eb7-348e16e1940d,e5e929a3-abb8-482d-bbef-0df6db6fd8fd,de7c49e1-b9af-41ea-97a3-6f23072b3e01}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.150 ms
Execution Time: 0.037 ms
```

## 商机列表（0.02 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.42..0.66 rows=1 width=288) (actual time=0.012..0.012 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using opportunities_recent on opportunities  (cost=0.42..4649.06 rows=19968 width=288) (actual time=0.011..0.012 rows=1 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=3
Planning Time: 0.091 ms
Execution Time: 0.019 ms
```

## 商机列表（2.40 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true
```

```
Aggregate  (cost=587.66..587.67 rows=1 width=8) (actual time=2.389..2.389 rows=1 loops=1)
  Buffers: shared hit=48
  ->  Index Only Scan using opportunities_company on opportunities  (cost=0.30..537.74 rows=19968 width=0) (actual time=0.009..1.383 rows=20000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=48
Planning:
  Buffers: shared hit=3
Planning Time: 0.049 ms
Execution Time: 2.397 ms
```

## 商机列表（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.013..0.023 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.013..0.014 rows=2 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.007 rows=1 loops=1)
        Filter: ((id = ANY ('{7c307d78-5288-40ae-975b-8cf80a7e335b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.174 ms
Execution Time: 0.037 ms
```

## 商机列表（0.01 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1) and "deleted_at" is null
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.009..0.010 rows=1 loops=1)
  Index Cond: (id = 'cddb2374-5211-476a-897b-8c802a1a3cd1'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.066 ms
Execution Time: 0.015 ms
```

## 商机按阶段筛选（0.04 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.40..42.48 rows=20 width=288) (actual time=0.026..0.028 rows=20 loops=1)
  Buffers: shared hit=7
  ->  Incremental Sort  (cost=2.40..3287.47 rows=1639 width=288) (actual time=0.025..0.026 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=7
        ->  Index Scan using opportunities_stage on opportunities  (cost=0.42..3213.71 rows=1639 width=288) (actual time=0.009..0.017 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '7c307d78-5288-40ae-975b-8cf80a7e335b'::uuid))
              Buffers: shared hit=7
Planning:
  Buffers: shared hit=3
Planning Time: 0.088 ms
Execution Time: 0.038 ms
```

## 商机按阶段筛选（0.50 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1
```

```
Aggregate  (cost=121.30..121.31 rows=1 width=8) (actual time=0.493..0.493 rows=1 loops=1)
  Buffers: shared hit=46
  ->  Index Only Scan using opportunities_stage on opportunities  (cost=0.42..117.21 rows=1639 width=0) (actual time=0.006..0.337 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '7c307d78-5288-40ae-975b-8cf80a7e335b'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=46
Planning:
  Buffers: shared hit=3
Planning Time: 0.052 ms
Execution Time: 0.501 ms
```

## 商机按阶段筛选（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.011..0.021 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.011..0.012 rows=2 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.001..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.007 rows=1 loops=1)
        Filter: ((id = ANY ('{7c307d78-5288-40ae-975b-8cf80a7e335b}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.146 ms
Execution Time: 0.035 ms
```

## 商机按阶段筛选（0.07 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) and "deleted_at" is null
```

```
Bitmap Heap Scan on companies  (cost=65.03..97.38 rows=10 width=33) (actual time=0.053..0.061 rows=20 loops=1)
  Recheck Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{cddb2374-5211-476a-897b-8c802a1a3cd1,9be6bdf1-f7f7-46b1-8c2f-c427a1da077b,afe7a91a-65ea-452e-9b98-8c45d2f3a754,8ad4ece1-9897-43e8-929b-d1c7c600ada3,2539d061-7d07-48ef-82b4-3f4b1fd9e0ac,aed13c9c-9da1-4e2c-a0d6-c62b341d7527,169c304d-9f4c-4f17-bd0d-fc5f4a44a284,cd0e93ea-3147-4f22-8899-c73c9357e889,3323c429-235b-42ae-b6ec-0081a1ecef91,b74e6c10-1290-447f-afff-b691a1298d35,43e78fa2-f231-4887-9c09-bb4f7e37c3cd,7fa610d4-3030-47be-babd-442a85bf8e28,5e9007d4-c8fc-41d8-8b73-c39e054a5aff,0290b021-8993-406f-a29c-b369040b236b,ef4ce81c-e04e-40fd-8eac-edd6ac3940a7,464ea284-e7e9-48f3-85fd-b13d6974f130,47c9fa92-234d-4616-a5fa-87ed465e70cb,8159333f-9927-49b3-99e7-dcd42a3b8020,295821b6-4a19-4d78-bf8a-ce04bd9bcf11,5b9a8b57-e6a5-437a-bb5c-e8035dcf027f}'::uuid[])))
  Filter: (deleted_at IS NULL)
  Heap Blocks: exact=3
  Buffers: shared hit=33
  ->  Bitmap Index Scan on companies_tenant_id_id_key  (cost=0.00..64.98 rows=10 width=0) (actual time=0.049..0.049 rows=20 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{cddb2374-5211-476a-897b-8c802a1a3cd1,9be6bdf1-f7f7-46b1-8c2f-c427a1da077b,afe7a91a-65ea-452e-9b98-8c45d2f3a754,8ad4ece1-9897-43e8-929b-d1c7c600ada3,2539d061-7d07-48ef-82b4-3f4b1fd9e0ac,aed13c9c-9da1-4e2c-a0d6-c62b341d7527,169c304d-9f4c-4f17-bd0d-fc5f4a44a284,cd0e93ea-3147-4f22-8899-c73c9357e889,3323c429-235b-42ae-b6ec-0081a1ecef91,b74e6c10-1290-447f-afff-b691a1298d35,43e78fa2-f231-4887-9c09-bb4f7e37c3cd,7fa610d4-3030-47be-babd-442a85bf8e28,5e9007d4-c8fc-41d8-8b73-c39e054a5aff,0290b021-8993-406f-a29c-b369040b236b,ef4ce81c-e04e-40fd-8eac-edd6ac3940a7,464ea284-e7e9-48f3-85fd-b13d6974f130,47c9fa92-234d-4616-a5fa-87ed465e70cb,8159333f-9927-49b3-99e7-dcd42a3b8020,295821b6-4a19-4d78-bf8a-ce04bd9bcf11,5b9a8b57-e6a5-437a-bb5c-e8035dcf027f}'::uuid[])))
        Buffers: shared hit=30
Planning:
  Buffers: shared hit=2
Planning Time: 0.075 ms
Execution Time: 0.069 ms
```

## 公司列表（0.02 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.29..4.84 rows=20 width=499) (actual time=0.008..0.012 rows=20 loops=1)
  Buffers: shared hit=3
  ->  Index Scan using companies_recent on companies  (cost=0.29..682.90 rows=3000 width=499) (actual time=0.008..0.010 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.066 ms
Execution Time: 0.020 ms
```

## 公司列表（0.41 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.403..0.403 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.006..0.266 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.044 ms
Execution Time: 0.411 ms
```

## 公司列表（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.94 rows=4 width=70) (actual time=0.011..0.023 rows=6 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.23 rows=2 width=59) (actual time=0.011..0.013 rows=3 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d,ffb4761a-31d6-4a0b-abfd-f4a058931cc3}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 4
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.001..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.008 rows=3 loops=1)
        Filter: ((id = ANY ('{b5ef8bb1-15dc-48b0-8eb7-348e16e1940d,e5e929a3-abb8-482d-bbef-0df6db6fd8fd,de7c49e1-b9af-41ea-97a3-6f23072b3e01}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.142 ms
Execution Time: 0.036 ms
```

## 线索详情（0.01 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.008..0.008 rows=1 loops=1)
  Index Cond: (id = 'bcd25daf-f53d-4a3b-a198-36eb2d212694'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.071 ms
Execution Time: 0.014 ms
```

## 线索详情（0.04 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.015..0.024 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.014..0.016 rows=2 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.007 rows=1 loops=1)
        Filter: ((id = ANY ('{1224a678-7c04-4d7b-9859-3a3e76c52575}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.187 ms
Execution Time: 0.043 ms
```

## 线索动态（0.01 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.009..0.009 rows=1 loops=1)
  Index Cond: (id = 'bcd25daf-f53d-4a3b-a198-36eb2d212694'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.073 ms
Execution Time: 0.015 ms
```

## 线索动态（0.06 ms）

```sql
select "a"."id", "a"."action", "a"."actor_id", "u"."name", "a"."changes", "a"."at" from "app"."audit_log" as "a" left join "app"."users" as "u" on "u"."id" = "a"."actor_id" where "a"."object" = $1 and "a"."record_id" = $2 order by "a"."at" desc, "a"."id" desc limit $3 offset $4
```

```
Limit  (cost=17.72..17.76 rows=2 width=86) (actual time=0.040..0.041 rows=3 loops=1)
  Buffers: shared hit=10
  ->  Incremental Sort  (cost=17.72..17.76 rows=2 width=86) (actual time=0.040..0.040 rows=3 loops=1)
        Sort Key: a.at DESC, a.id DESC
        Presorted Key: a.at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 25kB  Peak Memory: 25kB
        Buffers: shared hit=10
        ->  Nested Loop Left Join  (cost=0.43..17.71 rows=1 width=86) (actual time=0.025..0.034 rows=3 loops=1)
              Join Filter: (u.id = a.actor_id)
              Rows Removed by Join Filter: 3
              Buffers: shared hit=10
              ->  Index Scan using audit_log_record on audit_log a  (cost=0.43..8.45 rows=1 width=75) (actual time=0.013..0.017 rows=3 loops=1)
                    Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (object = 'leads'::text) AND (record_id = 'bcd25daf-f53d-4a3b-a198-36eb2d212694'::uuid))
                    Buffers: shared hit=6
              ->  Seq Scan on users u  (cost=0.00..9.21 rows=4 width=27) (actual time=0.004..0.005 rows=2 loops=3)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Rows Removed by Filter: 1
                    Buffers: shared hit=4
                    SubPlan 2
                      ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=1
Planning:
  Buffers: shared hit=4
Planning Time: 0.195 ms
Execution Time: 0.059 ms
```

## 线索评论（0.01 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.006..0.006 rows=1 loops=1)
  Index Cond: (id = 'bcd25daf-f53d-4a3b-a198-36eb2d212694'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.077 ms
Execution Time: 0.012 ms
```

## 线索评论（0.04 ms）

```sql
select "m"."id", "m"."body", "m"."created_by", "u"."name", "m"."created_at", "m"."updated_at" from "app"."comments" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."created_by" where "m"."object" = $1 and "m"."record_id" = $2 and "m"."deleted_at" is null order by "m"."created_at" desc limit $3 offset $4
```

```
Limit  (cost=0.42..17.70 rows=1 width=96) (actual time=0.023..0.024 rows=1 loops=1)
  Buffers: shared hit=6
  ->  Nested Loop  (cost=0.42..17.70 rows=1 width=96) (actual time=0.022..0.023 rows=1 loops=1)
        Join Filter: (m.created_by = u.id)
        Rows Removed by Join Filter: 1
        Buffers: shared hit=6
        ->  Index Scan using comments_record on comments m  (cost=0.42..8.44 rows=1 width=85) (actual time=0.011..0.012 rows=1 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (object = 'leads'::text) AND (record_id = 'bcd25daf-f53d-4a3b-a198-36eb2d212694'::uuid))
              Filter: (deleted_at IS NULL)
              Buffers: shared hit=4
        ->  Seq Scan on users u  (cost=0.00..9.21 rows=4 width=27) (actual time=0.010..0.010 rows=2 loops=1)
              Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
              Rows Removed by Filter: 1
              Buffers: shared hit=2
              SubPlan 2
                ->  Seq Scan on memberships m_1  (cost=0.00..1.14 rows=3 width=16) (actual time=0.001..0.004 rows=3 loops=1)
                      Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                      Rows Removed by Filter: 3
                      Buffers: shared hit=1
Planning:
  Buffers: shared hit=4
Planning Time: 0.191 ms
Execution Time: 0.042 ms
```

## 线索按状态分组计数（看板列头）（1.47 ms）

```sql
select "status_id"::text as "value", count(*) as "count" from "app"."leads" where "deleted_at" is null and true group by "status_id"
```

```
GroupAggregate  (cost=0.42..705.51 rows=6 width=56) (actual time=0.495..1.461 rows=3 loops=1)
  Group Key: status_id
  Buffers: shared hit=111
  ->  Index Only Scan using leads_status on leads  (cost=0.42..655.42 rows=10000 width=16) (actual time=0.010..0.903 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=111
Planning:
  Buffers: shared hit=5
Planning Time: 0.073 ms
Execution Time: 1.473 ms
```

## 线索按状态分组计数（看板列头）（0.01 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3)
```

```
Seq Scan on options  (cost=0.00..4.68 rows=2 width=26) (actual time=0.004..0.010 rows=3 loops=1)
  Filter: ((id = ANY ('{1224a678-7c04-4d7b-9859-3a3e76c52575,520c7eda-da6b-4282-8e7c-1eb571deaf21,c30dbe9a-a484-4b0c-90d7-30b5d6a9cb8a}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 99
  Buffers: shared hit=2
Planning Time: 0.043 ms
Execution Time: 0.015 ms
```

## 线索按状态分组计数（看板列头）（0.01 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3)
```

```
Seq Scan on users  (cost=0.00..9.23 rows=2 width=27) (actual time=0.003..0.003 rows=0 loops=1)
  Filter: ((id = ANY ('{1224a678-7c04-4d7b-9859-3a3e76c52575,520c7eda-da6b-4282-8e7c-1eb571deaf21,c30dbe9a-a484-4b0c-90d7-30b5d6a9cb8a}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
  Rows Removed by Filter: 7
  Buffers: shared hit=1
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (never executed)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning Time: 0.096 ms
Execution Time: 0.012 ms
```

## 线索按负责人分组计数（1.44 ms）

```sql
select "owner_id"::text as "value", count(*) as "count" from "app"."leads" where "deleted_at" is null and true group by "owner_id"
```

```
GroupAggregate  (cost=0.42..705.51 rows=6 width=56) (actual time=0.489..1.430 rows=3 loops=1)
  Group Key: owner_id
  Buffers: shared hit=111
  ->  Index Only Scan using leads_owner on leads  (cost=0.42..655.42 rows=10000 width=16) (actual time=0.012..0.887 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=111
Planning:
  Buffers: shared hit=5
Planning Time: 0.062 ms
Execution Time: 1.441 ms
```

## 线索按负责人分组计数（0.01 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3)
```

```
Seq Scan on options  (cost=0.00..4.68 rows=2 width=26) (actual time=0.008..0.009 rows=0 loops=1)
  Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d,ffb4761a-31d6-4a0b-abfd-f4a058931cc3}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 102
  Buffers: shared hit=2
Planning Time: 0.042 ms
Execution Time: 0.013 ms
```

## 线索按负责人分组计数（0.02 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3)
```

```
Seq Scan on users  (cost=0.00..9.23 rows=2 width=27) (actual time=0.010..0.011 rows=3 loops=1)
  Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d,ffb4761a-31d6-4a0b-abfd-f4a058931cc3}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
  Rows Removed by Filter: 4
  Buffers: shared hit=2
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 3
          Buffers: shared hit=1
Planning Time: 0.093 ms
Execution Time: 0.020 ms
```

## 商机按阶段分组 + 金额合计（6.41 ms）

```sql
select "stage_id"::text as "value", count(*) as "count", sum(amount) as "amount" from "app"."opportunities" where "deleted_at" is null and true group by "stage_id"
```

```
HashAggregate  (cost=1816.09..1816.30 rows=12 width=88) (actual time=6.386..6.388 rows=6 loops=1)
  Group Key: stage_id
  Batches: 1  Memory Usage: 24kB
  Buffers: shared hit=514
  ->  Bitmap Heap Scan on opportunities  (cost=223.05..1666.33 rows=19968 width=22) (actual time=0.340..3.732 rows=20000 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (deleted_at IS NULL)
        Heap Blocks: exact=497
        Buffers: shared hit=514
        ->  Bitmap Index Scan on opportunities_creator  (cost=0.00..218.06 rows=19968 width=0) (actual time=0.292..0.292 rows=20000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=17
Planning:
  Buffers: shared hit=3
Planning Time: 0.079 ms
Execution Time: 6.407 ms
```

## 商机按阶段分组 + 金额合计（0.02 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3, $4, $5, $6)
```

```
Seq Scan on options  (cost=0.00..5.06 rows=3 width=26) (actual time=0.006..0.013 rows=6 loops=1)
  Filter: ((id = ANY ('{c70cebbf-dbfd-471a-8a51-76738e6ed356,7c307d78-5288-40ae-975b-8cf80a7e335b,a8d0dd0a-02ac-4c46-b3d0-c6e8e90c5d3a,d4f44ce8-bca6-4812-89f0-dc642e6a8d5f,c79962be-8f08-4938-a602-ef3c3c9c3df4,0200d4ac-238e-43d7-a60b-2c714188a174}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 96
  Buffers: shared hit=2
Planning Time: 0.062 ms
Execution Time: 0.018 ms
```

## 商机按阶段分组 + 金额合计（0.01 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3, $4, $5, $6)
```

```
Seq Scan on users  (cost=0.00..9.26 rows=3 width=27) (actual time=0.003..0.003 rows=0 loops=1)
  Filter: ((id = ANY ('{c70cebbf-dbfd-471a-8a51-76738e6ed356,7c307d78-5288-40ae-975b-8cf80a7e335b,a8d0dd0a-02ac-4c46-b3d0-c6e8e90c5d3a,d4f44ce8-bca6-4812-89f0-dc642e6a8d5f,c79962be-8f08-4938-a602-ef3c3c9c3df4,0200d4ac-238e-43d7-a60b-2c714188a174}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
  Rows Removed by Filter: 7
  Buffers: shared hit=1
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (never executed)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning Time: 0.109 ms
Execution Time: 0.012 ms
```

## 公司按名称排序（0.02 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "name" asc, "id" asc limit $1 offset $2
```

```
Limit  (cost=0.29..0.54 rows=1 width=499) (actual time=0.010..0.010 rows=1 loops=1)
  Buffers: shared hit=3
  ->  Index Scan using companies_by_name on companies  (cost=0.29..750.90 rows=3000 width=499) (actual time=0.009..0.009 rows=1 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.073 ms
Execution Time: 0.018 ms
```

## 公司按名称排序（0.41 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.402..0.402 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.009..0.266 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.045 ms
Execution Time: 0.410 ms
```

## 公司按名称排序（0.05 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.66 rows=2 width=70) (actual time=0.016..0.027 rows=3 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.016..0.017 rows=2 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.002..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.008 rows=1 loops=1)
        Filter: ((id = ANY ('{b5ef8bb1-15dc-48b0-8eb7-348e16e1940d}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.203 ms
Execution Time: 0.048 ms
```

## 公司下的联系人（0.03 ms）

```sql
select * from "app"."contacts" where "deleted_at" is null and true and "company_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=8.32..8.33 rows=1 width=304) (actual time=0.017..0.018 rows=2 loops=1)
  Buffers: shared hit=4
  ->  Sort  (cost=8.32..8.33 rows=1 width=304) (actual time=0.017..0.017 rows=2 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=4
        ->  Index Scan using contacts_company on contacts  (cost=0.29..8.31 rows=1 width=304) (actual time=0.010..0.012 rows=2 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (company_id = '46cf9cca-3e86-4bc2-8245-7d7721f9ff73'::uuid))
              Buffers: shared hit=4
Planning:
  Buffers: shared hit=1
Planning Time: 0.095 ms
Execution Time: 0.028 ms
```

## 公司下的联系人（0.03 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.53 rows=2 width=70) (actual time=0.010..0.016 rows=2 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.010..0.011 rows=2 loops=1)
        Filter: ((id = ANY ('{2b813968-8aed-4eb2-ad03-b52f6495707e,5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 5
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.001..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.30 rows=1 width=80) (actual time=0.004..0.004 rows=0 loops=1)
        Filter: ((id = ANY ('{}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 102
        Buffers: shared hit=2
Planning Time: 0.143 ms
Execution Time: 0.028 ms
```

## 公司下的联系人（0.01 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1) and "deleted_at" is null
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.008..0.008 rows=1 loops=1)
  Index Cond: (id = '46cf9cca-3e86-4bc2-8245-7d7721f9ff73'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.058 ms
Execution Time: 0.013 ms
```

## 公司下的商机（0.03 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true and "company_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=15.26..15.27 rows=3 width=288) (actual time=0.018..0.020 rows=6 loops=1)
  Buffers: shared hit=8
  ->  Sort  (cost=15.26..15.27 rows=3 width=288) (actual time=0.018..0.019 rows=6 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 26kB
        Buffers: shared hit=8
        ->  Index Scan using opportunities_company on opportunities  (cost=0.30..15.24 rows=3 width=288) (actual time=0.008..0.015 rows=6 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (company_id = '46cf9cca-3e86-4bc2-8245-7d7721f9ff73'::uuid))
              Buffers: shared hit=8
Planning:
  Buffers: shared hit=3
Planning Time: 0.083 ms
Execution Time: 0.028 ms
```

## 公司下的商机（0.03 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.00..13.65 rows=2 width=70) (actual time=0.010..0.018 rows=2 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on users  (cost=0.00..9.22 rows=1 width=59) (actual time=0.010..0.011 rows=1 loops=1)
        Filter: ((id = ANY ('{5842bd18-09b7-4992-b795-f47b9d7b196d}'::uuid[])) AND ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))))
        Rows Removed by Filter: 6
        Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..1.14 rows=3 width=16) (actual time=0.001..0.004 rows=3 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=1
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.006 rows=1 loops=1)
        Filter: ((id = ANY ('{c79962be-8f08-4938-a602-ef3c3c9c3df4}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.135 ms
Execution Time: 0.030 ms
```

## 公司下的商机（0.01 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1) and "deleted_at" is null
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.006..0.007 rows=1 loops=1)
  Index Cond: (id = '46cf9cca-3e86-4bc2-8245-7d7721f9ff73'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.055 ms
Execution Time: 0.011 ms
```

## 平台公司列表第 1 页（特权函数内部，4.76 ms）

```
duration: 0.009 ms  plan:
Query Text: SELECT set_config('app.user_id', $1, true)
Query Parameters: $1 = '17a57d66-9900-447e-8f7d-2806868bd3de'
Result  (cost=0.00..0.01 rows=1 width=32) (actual time=0.007..0.007 rows=1 loops=1)

duration: 0.011 ms  plan:
Query Text: NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false)
Result  (cost=1.16..1.17 rows=1 width=1) (actual time=0.010..0.010 rows=1 loops=1)
  Buffers: shared hit=1
  InitPlan 1
    ->  Seq Scan on users u  (cost=0.00..1.16 rows=1 width=1) (actual time=0.005..0.008 rows=1 loops=1)
          Filter: (id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 6
          Buffers: shared hit=1

duration: 0.236 ms  plan:
Query Text: SELECT app.require_platform_admin()
Result  (cost=0.00..0.26 rows=1 width=4) (actual time=0.234..0.234 rows=1 loops=1)
  Buffers: shared hit=37

duration: 1.001 ms  plan:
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
Sort  (cost=196.31..196.36 rows=20 width=260) (actual time=0.985..0.997 rows=20 loops=1)
  Sort Key: p.no
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=229
  CTE page
    ->  Limit  (cost=0.28..2.31 rows=20 width=107) (actual time=0.010..0.262 rows=20 loops=1)
          Buffers: shared hit=77
          ->  Index Scan using tenants_no_key on tenants x  (cost=0.28..304.31 rows=3002 width=107) (actual time=0.009..0.259 rows=20 loops=1)
                Buffers: shared hit=77
  InitPlan 2
    ->  Aggregate  (cost=185.53..185.54 rows=1 width=4) (actual time=0.514..0.514 rows=1 loops=1)
          Buffers: shared hit=148
          ->  Seq Scan on tenants x_1  (cost=0.00..178.02 rows=3002 width=0) (actual time=0.003..0.361 rows=3002 loops=1)
                Buffers: shared hit=148
  ->  Hash Left Join  (cost=7.45..8.04 rows=20 width=260) (actual time=0.951..0.977 rows=20 loops=1)
        Hash Cond: (p.id = pa.tenant_id)
        Buffers: shared hit=229
        ->  Hash Left Join  (cost=5.99..6.51 rows=20 width=224) (actual time=0.409..0.429 rows=20 loops=1)
              Hash Cond: (p.id = fa.tenant_id)
              Buffers: shared hit=81
              ->  Hash Left Join  (cost=1.91..2.37 rows=20 width=192) (actual time=0.320..0.332 rows=20 loops=1)
                    Hash Cond: (p.id = mc.tenant_id)
                    Buffers: shared hit=78
                    ->  CTE Scan on page p  (cost=0.00..0.40 rows=20 width=188) (actual time=0.011..0.014 rows=20 loops=1)
                          Buffers: shared hit=3
                    ->  Hash  (cost=1.88..1.88 rows=2 width=20) (actual time=0.294..0.296 rows=2 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 9kB
                          Buffers: shared hit=75
                          ->  Subquery Scan on mc  (cost=1.84..1.88 rows=2 width=20) (actual time=0.290..0.293 rows=2 loops=1)
                                Buffers: shared hit=75
                                ->  HashAggregate  (cost=1.84..1.86 rows=2 width=20) (actual time=0.290..0.292 rows=2 loops=1)
                                      Group Key: m.tenant_id
                                      Batches: 1  Memory Usage: 24kB
                                      Buffers: shared hit=75
                                      ->  Hash Semi Join  (cost=0.65..1.81 rows=6 width=16) (actual time=0.282..0.286 rows=6 loops=1)
                                            Hash Cond: (m.tenant_id = page.id)
                                            Buffers: shared hit=75
                                            ->  Seq Scan on memberships m  (cost=0.00..1.07 rows=6 width=16) (actual time=0.005..0.007 rows=6 loops=1)
                                                  Filter: (status = 'active'::text)
                                                  Buffers: shared hit=1
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.264..0.264 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  Buffers: shared hit=74
                                                  ->  CTE Scan on page  (cost=0.00..0.40 rows=20 width=16) (actual time=0.002..0.259 rows=20 loops=1)
                                                        Buffers: shared hit=74
              ->  Hash  (cost=4.06..4.06 rows=2 width=48) (actual time=0.076..0.080 rows=2 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=3
                    ->  Subquery Scan on fa  (cost=4.03..4.06 rows=2 width=48) (actual time=0.072..0.077 rows=2 loops=1)
                          Buffers: shared hit=3
                          ->  Unique  (cost=4.03..4.04 rows=2 width=56) (actual time=0.072..0.076 rows=2 loops=1)
                                Buffers: shared hit=3
                                ->  Sort  (cost=4.03..4.03 rows=2 width=56) (actual time=0.071..0.075 rows=2 loops=1)
                                      Sort Key: m_1.tenant_id, m_1.created_at
                                      Sort Method: quicksort  Memory: 25kB
                                      Buffers: shared hit=3
                                      ->  Hash Semi Join  (cost=2.87..4.02 rows=2 width=56) (actual time=0.058..0.063 rows=2 loops=1)
                                            Hash Cond: (r.tenant_id = page_1.id)
                                            Buffers: shared hit=3
                                            ->  Hash Join  (cost=2.22..3.34 rows=2 width=65) (actual time=0.038..0.042 rows=2 loops=1)
                                                  Hash Cond: (u.id = m_1.user_id)
                                                  Buffers: shared hit=3
                                                  ->  Seq Scan on users u  (cost=0.00..1.07 rows=7 width=41) (actual time=0.002..0.003 rows=7 loops=1)
                                                        Buffers: shared hit=1
                                                  ->  Hash  (cost=2.20..2.20 rows=2 width=56) (actual time=0.023..0.024 rows=2 loops=1)
                                                        Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                        Buffers: shared hit=2
                                                        ->  Hash Join  (cost=1.10..2.20 rows=2 width=56) (actual time=0.019..0.022 rows=2 loops=1)
                                                              Hash Cond: ((m_1.tenant_id = r.tenant_id) AND (m_1.role_id = r.id))
                                                              Buffers: shared hit=2
                                                              ->  Seq Scan on memberships m_1  (cost=0.00..1.06 rows=6 width=56) (actual time=0.003..0.004 rows=6 loops=1)
                                                                    Buffers: shared hit=1
                                                              ->  Hash  (cost=1.07..1.07 rows=2 width=32) (actual time=0.005..0.005 rows=2 loops=1)
                                                                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                                    Buffers: shared hit=1
                                                                    ->  Seq Scan on roles r  (cost=0.00..1.07 rows=2 width=32) (actual time=0.002..0.003 rows=2 loops=1)
                                                                          Filter: (key = 'admin'::text)
                                                                          Rows Removed by Filter: 4
                                                                          Buffers: shared hit=1
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.005..0.006 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page page_1  (cost=0.00..0.40 rows=20 width=16) (actual time=0.000..0.002 rows=20 loops=1)
        ->  Hash  (cost=1.44..1.44 rows=1 width=48) (actual time=0.014..0.016 rows=0 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 8kB
              ->  Subquery Scan on pa  (cost=1.43..1.44 rows=1 width=48) (actual time=0.014..0.016 rows=0 loops=1)
                    ->  Unique  (cost=1.43..1.43 rows=1 width=56) (actual time=0.014..0.015 rows=0 loops=1)
                          ->  Sort  (cost=1.43..1.43 rows=1 width=56) (actual time=0.014..0.015 rows=0 loops=1)
                                Sort Key: i.tenant_id, i.created_at DESC
                                Sort Method: quicksort  Memory: 25kB
                                ->  Nested Loop  (cost=0.13..1.42 rows=1 width=56) (actual time=0.005..0.006 rows=0 loops=1)
                                      Join Filter: ((r_1.tenant_id = i.tenant_id) AND (r_1.id = i.role_id))
                                      ->  Nested Loop Semi Join  (cost=0.00..0.65 rows=1 width=88) (actual time=0.004..0.004 rows=0 loops=1)
                                            Join Filter: (i.tenant_id = page_2.id)
                                            ->  Seq Scan on invitations i  (cost=0.00..0.00 rows=1 width=72) (actual time=0.004..0.004 rows=0 loops=1)
                                                  Filter: ((accepted_at IS NULL) AND (revoked_at IS NULL))
                                            ->  CTE Scan on page page_2  (cost=0.00..0.40 rows=20 width=16) (never executed)
                                      ->  Index Scan using roles_tenant_id_key_key on roles r_1  (cost=0.13..0.75 rows=1 width=32) (never executed)
                                            Index Cond: ((tenant_id = page_2.id) AND (key = 'admin'::text))

duration: 4.757 ms  plan:
Query Text: SELECT * FROM app.platform_list_tenants(NULL, NULL, 20, 0)
Function Scan on platform_list_tenants  (cost=0.25..10.25 rows=1000 width=260) (actual time=4.735..4.737 rows=20 loops=1)
  Buffers: shared hit=966
```

## 平台公司列表按名称搜索（特权函数内部，3.85 ms）

```
duration: 0.005 ms  plan:
Query Text: SELECT set_config('app.user_id', $1, true)
Query Parameters: $1 = '17a57d66-9900-447e-8f7d-2806868bd3de'
Result  (cost=0.00..0.01 rows=1 width=32) (actual time=0.004..0.004 rows=1 loops=1)

duration: 0.017 ms  plan:
Query Text: NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false)
Result  (cost=1.16..1.17 rows=1 width=1) (actual time=0.016..0.016 rows=1 loops=1)
  Buffers: shared hit=1
  InitPlan 1
    ->  Seq Scan on users u  (cost=0.00..1.16 rows=1 width=1) (actual time=0.011..0.014 rows=1 loops=1)
          Filter: (id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 6
          Buffers: shared hit=1

duration: 0.078 ms  plan:
Query Text: SELECT app.require_platform_admin()
Result  (cost=0.00..0.26 rows=1 width=4) (actual time=0.070..0.070 rows=1 loops=1)
  Buffers: shared hit=1

duration: 1.913 ms  plan:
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
Sort  (cost=276.07..276.12 rows=20 width=260) (actual time=1.900..1.909 rows=20 loops=1)
  Sort Key: p.no
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=286
  CTE page
    ->  Limit  (cost=0.28..3.05 rows=20 width=107) (actual time=0.300..0.311 rows=20 loops=1)
          Buffers: shared hit=85
          ->  Index Scan using tenants_no_key on tenants x  (cost=0.28..415.33 rows=3002 width=107) (actual time=0.299..0.308 rows=20 loops=1)
                Filter: ((name ~~* '%Perf%'::text) OR ((no)::text = 'Perf'::text))
                Rows Removed by Filter: 2
                Buffers: shared hit=85
  InitPlan 2
    ->  Aggregate  (cost=264.55..264.56 rows=1 width=4) (actual time=1.443..1.443 rows=1 loops=1)
          Buffers: shared hit=197
          ->  Seq Scan on tenants x_1  (cost=0.00..257.04 rows=3002 width=0) (actual time=0.165..1.304 rows=3000 loops=1)
                Filter: ((name ~~* '%Perf%'::text) OR ((no)::text = 'Perf'::text))
                Rows Removed by Filter: 2
                Buffers: shared hit=197
  ->  Hash Left Join  (cost=7.45..8.04 rows=20 width=260) (actual time=1.878..1.897 rows=20 loops=1)
        Hash Cond: (p.id = pa.tenant_id)
        Buffers: shared hit=286
        ->  Hash Left Join  (cost=5.99..6.51 rows=20 width=224) (actual time=0.418..0.432 rows=20 loops=1)
              Hash Cond: (p.id = fa.tenant_id)
              Buffers: shared hit=89
              ->  Hash Left Join  (cost=1.91..2.37 rows=20 width=192) (actual time=0.353..0.361 rows=20 loops=1)
                    Hash Cond: (p.id = mc.tenant_id)
                    Buffers: shared hit=86
                    ->  CTE Scan on page p  (cost=0.00..0.40 rows=20 width=188) (actual time=0.303..0.305 rows=20 loops=1)
                          Buffers: shared hit=85
                    ->  Hash  (cost=1.88..1.88 rows=2 width=20) (actual time=0.041..0.043 rows=0 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 8kB
                          Buffers: shared hit=1
                          ->  Subquery Scan on mc  (cost=1.84..1.88 rows=2 width=20) (actual time=0.041..0.042 rows=0 loops=1)
                                Buffers: shared hit=1
                                ->  HashAggregate  (cost=1.84..1.86 rows=2 width=20) (actual time=0.041..0.042 rows=0 loops=1)
                                      Group Key: m.tenant_id
                                      Batches: 1  Memory Usage: 24kB
                                      Buffers: shared hit=1
                                      ->  Hash Semi Join  (cost=0.65..1.81 rows=6 width=16) (actual time=0.039..0.040 rows=0 loops=1)
                                            Hash Cond: (m.tenant_id = page.id)
                                            Buffers: shared hit=1
                                            ->  Seq Scan on memberships m  (cost=0.00..1.07 rows=6 width=16) (actual time=0.004..0.006 rows=6 loops=1)
                                                  Filter: (status = 'active'::text)
                                                  Buffers: shared hit=1
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.024..0.025 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page  (cost=0.00..0.40 rows=20 width=16) (actual time=0.004..0.018 rows=20 loops=1)
              ->  Hash  (cost=4.06..4.06 rows=2 width=48) (actual time=0.053..0.055 rows=0 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 8kB
                    Buffers: shared hit=3
                    ->  Subquery Scan on fa  (cost=4.03..4.06 rows=2 width=48) (actual time=0.053..0.055 rows=0 loops=1)
                          Buffers: shared hit=3
                          ->  Unique  (cost=4.03..4.04 rows=2 width=56) (actual time=0.053..0.055 rows=0 loops=1)
                                Buffers: shared hit=3
                                ->  Sort  (cost=4.03..4.03 rows=2 width=56) (actual time=0.052..0.054 rows=0 loops=1)
                                      Sort Key: m_1.tenant_id, m_1.created_at
                                      Sort Method: quicksort  Memory: 25kB
                                      Buffers: shared hit=3
                                      ->  Hash Semi Join  (cost=2.87..4.02 rows=2 width=56) (actual time=0.047..0.049 rows=0 loops=1)
                                            Hash Cond: (r.tenant_id = page_1.id)
                                            Buffers: shared hit=3
                                            ->  Hash Join  (cost=2.22..3.34 rows=2 width=65) (actual time=0.031..0.034 rows=2 loops=1)
                                                  Hash Cond: (u.id = m_1.user_id)
                                                  Buffers: shared hit=3
                                                  ->  Seq Scan on users u  (cost=0.00..1.07 rows=7 width=41) (actual time=0.002..0.002 rows=7 loops=1)
                                                        Buffers: shared hit=1
                                                  ->  Hash  (cost=2.20..2.20 rows=2 width=56) (actual time=0.022..0.022 rows=2 loops=1)
                                                        Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                        Buffers: shared hit=2
                                                        ->  Hash Join  (cost=1.10..2.20 rows=2 width=56) (actual time=0.018..0.020 rows=2 loops=1)
                                                              Hash Cond: ((m_1.tenant_id = r.tenant_id) AND (m_1.role_id = r.id))
                                                              Buffers: shared hit=2
                                                              ->  Seq Scan on memberships m_1  (cost=0.00..1.06 rows=6 width=56) (actual time=0.002..0.002 rows=6 loops=1)
                                                                    Buffers: shared hit=1
                                                              ->  Hash  (cost=1.07..1.07 rows=2 width=32) (actual time=0.008..0.008 rows=2 loops=1)
                                                                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                                    Buffers: shared hit=1
                                                                    ->  Seq Scan on roles r  (cost=0.00..1.07 rows=2 width=32) (actual time=0.004..0.005 rows=2 loops=1)
                                                                          Filter: (key = 'admin'::text)
                                                                          Rows Removed by Filter: 4
                                                                          Buffers: shared hit=1
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.007..0.007 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page page_1  (cost=0.00..0.40 rows=20 width=16) (actual time=0.000..0.003 rows=20 loops=1)
        ->  Hash  (cost=1.44..1.44 rows=1 width=48) (actual time=0.007..0.009 rows=0 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 8kB
              ->  Subquery Scan on pa  (cost=1.43..1.44 rows=1 width=48) (actual time=0.007..0.009 rows=0 loops=1)
                    ->  Unique  (cost=1.43..1.43 rows=1 width=56) (actual time=0.007..0.009 rows=0 loops=1)
                          ->  Sort  (cost=1.43..1.43 rows=1 width=56) (actual time=0.007..0.008 rows=0 loops=1)
                                Sort Key: i.tenant_id, i.created_at DESC
                                Sort Method: quicksort  Memory: 25kB
                                ->  Nested Loop  (cost=0.13..1.42 rows=1 width=56) (actual time=0.001..0.002 rows=0 loops=1)
                                      Join Filter: ((r_1.tenant_id = i.tenant_id) AND (r_1.id = i.role_id))
                                      ->  Nested Loop Semi Join  (cost=0.00..0.65 rows=1 width=88) (actual time=0.001..0.002 rows=0 loops=1)
                                            Join Filter: (i.tenant_id = page_2.id)
                                            ->  Seq Scan on invitations i  (cost=0.00..0.00 rows=1 width=72) (actual time=0.001..0.001 rows=0 loops=1)
                                                  Filter: ((accepted_at IS NULL) AND (revoked_at IS NULL))
                                            ->  CTE Scan on page page_2  (cost=0.00..0.40 rows=20 width=16) (never executed)
                                      ->  Index Scan using roles_tenant_id_key_key on roles r_1  (cost=0.13..0.75 rows=1 width=32) (never executed)
                                            Index Cond: ((tenant_id = page_2.id) AND (key = 'admin'::text))

duration: 3.847 ms  plan:
Query Text: SELECT * FROM app.platform_list_tenants('Perf', NULL, 20, 0)
Function Scan on platform_list_tenants  (cost=0.25..10.25 rows=1000 width=260) (actual time=3.828..3.830 rows=20 loops=1)
  Buffers: shared hit=440
```

**通过**：65 条查询，没有大表顺序扫描，全部低于 200ms。
