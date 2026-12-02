# 主要查询的 EXPLAIN (ANALYZE, BUFFERS)

> `pnpm perf:explain` 生成。数据：tradvoy_perf（每家公司 1 万线索 / 3 千公司 / 2 万商机）。以应用角色 tradvoy_app、带公司上下文执行，行级安全条件已包含在计划里。
> 门禁：业务大表不得出现 Seq Scan，单条执行不超过 200ms。

## 线索列表第 1 页（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.30..13.59 rows=20 width=1169) (actual time=0.018..0.025 rows=20 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using leads_recent on leads  (cost=0.30..6644.80 rows=10000 width=1169) (actual time=0.017..0.022 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=5
Planning Time: 0.197 ms
Execution Time: 0.042 ms
```

## 线索列表第 1 页（1.51 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.500..1.500 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.012..1.002 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.104 ms
Execution Time: 1.512 ms
```

## 线索列表第 1 页（0.28 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.236..0.254 rows=6 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.236..0.238 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.014..0.014 rows=3 loops=1)
              Index Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.150 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.005..0.014 rows=3 loops=1)
        Filter: ((id = ANY ('{4f331763-be97-47ca-8222-2b3cacd81a47,e6caeadd-31cb-4f14-b80d-0fbc9b2c4eb8,e0238a04-ae84-488c-a56d-99157bc25154}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.238 ms
Execution Time: 0.279 ms
```

## 成员候选（前 50 个）（0.97 ms）

```sql
select "u"."id", "u"."name", "m"."status" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" order by "u"."name", "u"."id" limit $1
```

```
Limit  (cost=100.16..100.18 rows=6 width=34) (actual time=0.942..0.948 rows=51 loops=1)
  Buffers: shared hit=917
  ->  Sort  (cost=100.16..100.18 rows=6 width=34) (actual time=0.941..0.944 rows=51 loops=1)
        Sort Key: u.name, u.id
        Sort Method: top-N heapsort  Memory: 29kB
        Buffers: shared hit=917
        ->  Nested Loop  (cost=0.27..100.08 rows=6 width=34) (actual time=0.229..0.860 rows=303 loops=1)
              Buffers: shared hit=917
              ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=23) (actual time=0.005..0.179 rows=303 loops=1)
                    Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Rows Removed by Filter: 3
                    Buffers: shared hit=4
              ->  Index Scan using users_pkey on users u  (cost=0.27..7.89 rows=1 width=27) (actual time=0.002..0.002 rows=1 loops=303)
                    Index Cond: (id = m.user_id)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Buffers: shared hit=913
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.136 rows=303 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=4
Planning:
  Buffers: shared hit=16
Planning Time: 0.284 ms
Execution Time: 0.969 ms
```

## 成员候选按姓名搜索（1.15 ms）

```sql
select "u"."id", "u"."name", "m"."status" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" where ("u"."name" ilike $1 or "u"."username" ilike $2 or "u"."email" ilike $3) order by "u"."name", "u"."id" limit $4
```

```
Limit  (cost=100.25..100.27 rows=6 width=34) (actual time=1.120..1.123 rows=21 loops=1)
  Buffers: shared hit=917
  ->  Sort  (cost=100.25..100.27 rows=6 width=34) (actual time=1.120..1.121 rows=21 loops=1)
        Sort Key: u.name, u.id
        Sort Method: top-N heapsort  Memory: 27kB
        Buffers: shared hit=917
        ->  Nested Loop  (cost=0.27..100.17 rows=6 width=34) (actual time=0.207..1.055 rows=303 loops=1)
              Buffers: shared hit=917
              ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=23) (actual time=0.004..0.158 rows=303 loops=1)
                    Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Rows Removed by Filter: 3
                    Buffers: shared hit=4
              ->  Index Scan using users_pkey on users u  (cost=0.27..7.90 rows=1 width=27) (actual time=0.003..0.003 rows=1 loops=303)
                    Index Cond: (id = m.user_id)
                    Filter: (((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))) AND ((name ~~* '%a%'::text) OR (username ~~* '%a%'::citext) OR (email ~~* '%a%'::citext)))
                    Buffers: shared hit=913
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.136 rows=303 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=4
Planning:
  Buffers: shared hit=16
Planning Time: 0.222 ms
Execution Time: 1.149 ms
```

## 线索列表末页（2.76 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=6631.51..6644.80 rows=20 width=1169) (actual time=2.744..2.749 rows=20 loops=1)
  Buffers: shared hit=966
  ->  Index Scan using leads_recent on leads  (cost=0.30..6644.80 rows=10000 width=1169) (actual time=0.018..2.386 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=966
Planning:
  Buffers: shared hit=5
Planning Time: 0.157 ms
Execution Time: 2.764 ms
```

## 线索列表末页（1.49 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.482..1.482 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.009..0.969 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.082 ms
Execution Time: 1.493 ms
```

## 线索列表末页（0.31 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.270..0.286 rows=6 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.270..0.272 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{d06218f5-8ba5-4fa0-bbba-5142bce0b949,f29abed5-e35e-4988-9d76-c823f16a8b53,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.016..0.016 rows=3 loops=1)
              Index Cond: (id = ANY ('{d06218f5-8ba5-4fa0-bbba-5142bce0b949,f29abed5-e35e-4988-9d76-c823f16a8b53,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.006..0.165 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.005..0.012 rows=3 loops=1)
        Filter: ((id = ANY ('{e0238a04-ae84-488c-a56d-99157bc25154,4f331763-be97-47ca-8222-2b3cacd81a47,e6caeadd-31cb-4f14-b80d-0fbc9b2c4eb8}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.406 ms
Execution Time: 0.309 ms
```

## 线索名称搜索（7.07 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "name" ilike $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=7.056..7.059 rows=11 loops=1)
  Buffers: shared hit=874
  ->  Sort  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=7.055..7.057 rows=11 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 36kB
        Buffers: shared hit=874
        ->  Bitmap Heap Scan on leads  (cost=111.30..2090.30 rows=1 width=1169) (actual time=1.008..7.047 rows=11 loops=1)
              Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Filter: ((deleted_at IS NULL) AND (name ~~* '%Lead 777%'::text))
              Rows Removed by Filter: 9989
              Heap Blocks: exact=865
              Buffers: shared hit=874
              ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.257..0.257 rows=10000 loops=1)
                    Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.139 ms
Execution Time: 7.074 ms
```

## 线索名称搜索（0.41 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.341..0.367 rows=6 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.341..0.344 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{d06218f5-8ba5-4fa0-bbba-5142bce0b949,f29abed5-e35e-4988-9d76-c823f16a8b53,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.012..0.012 rows=3 loops=1)
              Index Cond: (id = ANY ('{d06218f5-8ba5-4fa0-bbba-5142bce0b949,f29abed5-e35e-4988-9d76-c823f16a8b53,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.005..0.226 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.006..0.021 rows=3 loops=1)
        Filter: ((id = ANY ('{e0238a04-ae84-488c-a56d-99157bc25154,4f331763-be97-47ca-8222-2b3cacd81a47,e6caeadd-31cb-4f14-b80d-0fbc9b2c4eb8}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.263 ms
Execution Time: 0.413 ms
```

## 线索按自定义字段筛选（0.60 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=0.30..1334.20 rows=20 width=1169) (actual time=0.020..0.588 rows=20 loops=1)
  Buffers: shared hit=91
  ->  Index Scan using leads_recent on leads  (cost=0.30..6669.80 rows=100 width=1169) (actual time=0.019..0.584 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (custom @> '{"cf_perf0001": "v7"}'::jsonb)
        Rows Removed by Filter: 936
        Buffers: shared hit=91
Planning:
  Buffers: shared hit=5
Planning Time: 0.170 ms
Execution Time: 0.604 ms
```

## 线索按自定义字段筛选（4.62 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb
```

```
Aggregate  (cost=2090.57..2090.58 rows=1 width=8) (actual time=4.600..4.601 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=111.32..2090.32 rows=100 width=0) (actual time=0.381..4.579 rows=200 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (custom @> '{"cf_perf0001": "v7"}'::jsonb))
        Rows Removed by Filter: 9800
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.283..0.283 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.125 ms
Execution Time: 4.623 ms
```

## 线索按自定义字段筛选（0.22 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.186..0.200 rows=6 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.186..0.188 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{d06218f5-8ba5-4fa0-bbba-5142bce0b949,d22a9c44-4e18-4fc3-a125-6537874bdded,f29abed5-e35e-4988-9d76-c823f16a8b53}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.008..0.008 rows=3 loops=1)
              Index Cond: (id = ANY ('{d06218f5-8ba5-4fa0-bbba-5142bce0b949,d22a9c44-4e18-4fc3-a125-6537874bdded,f29abed5-e35e-4988-9d76-c823f16a8b53}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.124 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.004..0.011 rows=3 loops=1)
        Filter: ((id = ANY ('{e0238a04-ae84-488c-a56d-99157bc25154,e6caeadd-31cb-4f14-b80d-0fbc9b2c4eb8,4f331763-be97-47ca-8222-2b3cacd81a47}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.194 ms
Execution Time: 0.217 ms
```

## 线索按来源筛选 + 名称排序（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2) order by "name" asc, "id" asc limit $3 offset $4
```

```
Limit  (cost=0.42..27.80 rows=20 width=1169) (actual time=0.017..0.029 rows=20 loops=1)
  Buffers: shared hit=16
  ->  Index Scan using leads_by_name on leads  (cost=0.42..6845.92 rows=5000 width=1169) (actual time=0.017..0.027 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (source = ANY ('{website,ai}'::text[]))
        Rows Removed by Filter: 21
        Buffers: shared hit=16
Planning:
  Buffers: shared hit=5
Planning Time: 0.134 ms
Execution Time: 0.040 ms
```

## 线索按来源筛选 + 名称排序（3.50 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2)
```

```
Aggregate  (cost=2104.05..2104.06 rows=1 width=8) (actual time=3.481..3.482 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=112.55..2091.55 rows=5000 width=0) (actual time=0.280..3.178 rows=5000 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (source = ANY ('{website,ai}'::text[])))
        Rows Removed by Filter: 5000
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.183..0.183 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.102 ms
Execution Time: 3.499 ms
```

## 线索按来源筛选 + 名称排序（0.23 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.200..0.214 rows=6 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.200..0.202 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.010..0.010 rows=3 loops=1)
              Index Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.131 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.004..0.010 rows=3 loops=1)
        Filter: ((id = ANY ('{4f331763-be97-47ca-8222-2b3cacd81a47,e6caeadd-31cb-4f14-b80d-0fbc9b2c4eb8,e0238a04-ae84-488c-a56d-99157bc25154}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.228 ms
Execution Time: 0.232 ms
```

## 我负责的线索（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.84..51.76 rows=20 width=1169) (actual time=0.029..0.031 rows=20 loops=1)
  Buffers: shared hit=9
  ->  Incremental Sort  (cost=2.84..4080.78 rows=1667 width=1169) (actual time=0.028..0.029 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 45kB  Peak Memory: 45kB
        Buffers: shared hit=9
        ->  Index Scan using leads_owner on leads  (cost=0.42..4005.76 rows=1667 width=1169) (actual time=0.013..0.017 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = 'f29abed5-e35e-4988-9d76-c823f16a8b53'::uuid))
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.145 ms
Execution Time: 0.044 ms
```

## 我负责的线索（0.61 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1
```

```
Aggregate  (cost=121.93..121.94 rows=1 width=8) (actual time=0.591..0.591 rows=1 loops=1)
  Buffers: shared hit=28
  ->  Index Only Scan using leads_owner on leads  (cost=0.42..117.76 rows=1667 width=0) (actual time=0.011..0.396 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = 'f29abed5-e35e-4988-9d76-c823f16a8b53'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=28
Planning:
  Buffers: shared hit=5
Planning Time: 0.101 ms
Execution Time: 0.608 ms
```

## 我负责的线索（0.22 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.188..0.198 rows=3 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.188..0.189 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.007..0.007 rows=2 loops=1)
              Index Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.122 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.008 rows=1 loops=1)
        Filter: ((id = ANY ('{4f331763-be97-47ca-8222-2b3cacd81a47}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.173 ms
Execution Time: 0.216 ms
```

## 商机列表（0.04 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.42..0.66 rows=1 width=288) (actual time=0.023..0.023 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using opportunities_recent on opportunities  (cost=0.42..4649.49 rows=19993 width=288) (actual time=0.022..0.022 rows=1 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=3
Planning Time: 0.155 ms
Execution Time: 0.043 ms
```

## 商机列表（3.37 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true
```

```
Aggregate  (cost=588.16..588.17 rows=1 width=8) (actual time=3.346..3.347 rows=1 loops=1)
  Buffers: shared hit=46
  ->  Index Only Scan using opportunities_company on opportunities  (cost=0.30..538.18 rows=19993 width=0) (actual time=0.017..2.020 rows=20000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=46
Planning:
  Buffers: shared hit=3
Planning Time: 0.135 ms
Execution Time: 3.367 ms
```

## 商机列表（0.26 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.230..0.242 rows=3 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.230..0.232 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.014..0.014 rows=2 loops=1)
              Index Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.005..0.141 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.005..0.010 rows=1 loops=1)
        Filter: ((id = ANY ('{9beb3cee-9bef-48ed-8717-7b99ef85137a}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.221 ms
Execution Time: 0.263 ms
```

## 商机列表（0.02 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1) and "deleted_at" is null
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.010..0.010 rows=1 loops=1)
  Index Cond: (id = '45c6b6b6-7626-4d95-b90f-ba29507ef568'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.111 ms
Execution Time: 0.016 ms
```

## 商机按阶段筛选（0.04 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.38..42.23 rows=20 width=288) (actual time=0.030..0.033 rows=20 loops=1)
  Buffers: shared hit=6
  ->  Incremental Sort  (cost=2.38..3309.59 rows=1660 width=288) (actual time=0.030..0.031 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=6
        ->  Index Scan using opportunities_stage on opportunities  (cost=0.42..3234.89 rows=1660 width=288) (actual time=0.011..0.017 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '9beb3cee-9bef-48ed-8717-7b99ef85137a'::uuid))
              Buffers: shared hit=6
Planning:
  Buffers: shared hit=3
Planning Time: 0.096 ms
Execution Time: 0.044 ms
```

## 商机按阶段筛选（0.57 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1
```

```
Aggregate  (cost=121.78..121.79 rows=1 width=8) (actual time=0.556..0.556 rows=1 loops=1)
  Buffers: shared hit=46
  ->  Index Only Scan using opportunities_stage on opportunities  (cost=0.42..117.63 rows=1660 width=0) (actual time=0.008..0.383 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '9beb3cee-9bef-48ed-8717-7b99ef85137a'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=46
Planning:
  Buffers: shared hit=3
Planning Time: 0.066 ms
Execution Time: 0.569 ms
```

## 商机按阶段筛选（0.22 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.191..0.201 rows=3 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.191..0.192 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.006..0.006 rows=2 loops=1)
              Index Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.130 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.008 rows=1 loops=1)
        Filter: ((id = ANY ('{9beb3cee-9bef-48ed-8717-7b99ef85137a}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.160 ms
Execution Time: 0.217 ms
```

## 商机按阶段筛选（0.09 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) and "deleted_at" is null
```

```
Bitmap Heap Scan on companies  (cost=65.03..97.38 rows=10 width=33) (actual time=0.061..0.070 rows=20 loops=1)
  Recheck Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{45c6b6b6-7626-4d95-b90f-ba29507ef568,5b5ebb03-51fc-41e2-a488-6b92f7bdc06e,754edbe6-d4c4-4599-88ca-66d58e0341ea,aef3a3b3-44f0-4523-ad7e-e2134b6cdbb5,dd95892d-6196-41b0-b6a4-f50c73412392,60bc86b2-a446-4ab9-8cf2-9d07b6168413,3c4a99fd-41f8-496a-b18d-edd7c09e1dec,b10ec625-e069-4de3-b872-29feab71eaf6,a6f30108-8437-4e73-bf30-0756af72abac,c1dde999-30d5-46f2-bfcb-11565ad4c9e7,d750a709-8ce4-47ba-ad4d-b8698388e0eb,9dcb9196-180b-4886-ac11-a7b4dbedd9e5,8a80eebf-5f65-4f92-92b1-ba3bf50fd6cc,60505de9-35af-461e-b868-33489af934a0,fde9a9eb-705a-4e3c-8981-9487c1712697,9468bfa6-30bd-4480-8e17-af034b068b2f,4aae7551-1a36-48ef-bd52-4f5d37beda5e,5ed8738a-c654-4e54-8323-a37e81127bcc,d9b74535-2f4d-4567-bd5d-d4e34ec9a7ba,6dae2e0f-662c-4e5c-8800-7a1b82dcff2c}'::uuid[])))
  Filter: (deleted_at IS NULL)
  Heap Blocks: exact=3
  Buffers: shared hit=26
  ->  Bitmap Index Scan on companies_tenant_id_id_key  (cost=0.00..64.98 rows=10 width=0) (actual time=0.055..0.055 rows=20 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{45c6b6b6-7626-4d95-b90f-ba29507ef568,5b5ebb03-51fc-41e2-a488-6b92f7bdc06e,754edbe6-d4c4-4599-88ca-66d58e0341ea,aef3a3b3-44f0-4523-ad7e-e2134b6cdbb5,dd95892d-6196-41b0-b6a4-f50c73412392,60bc86b2-a446-4ab9-8cf2-9d07b6168413,3c4a99fd-41f8-496a-b18d-edd7c09e1dec,b10ec625-e069-4de3-b872-29feab71eaf6,a6f30108-8437-4e73-bf30-0756af72abac,c1dde999-30d5-46f2-bfcb-11565ad4c9e7,d750a709-8ce4-47ba-ad4d-b8698388e0eb,9dcb9196-180b-4886-ac11-a7b4dbedd9e5,8a80eebf-5f65-4f92-92b1-ba3bf50fd6cc,60505de9-35af-461e-b868-33489af934a0,fde9a9eb-705a-4e3c-8981-9487c1712697,9468bfa6-30bd-4480-8e17-af034b068b2f,4aae7551-1a36-48ef-bd52-4f5d37beda5e,5ed8738a-c654-4e54-8323-a37e81127bcc,d9b74535-2f4d-4567-bd5d-d4e34ec9a7ba,6dae2e0f-662c-4e5c-8800-7a1b82dcff2c}'::uuid[])))
        Buffers: shared hit=23
Planning:
  Buffers: shared hit=2
Planning Time: 0.111 ms
Execution Time: 0.085 ms
```

## 公司列表（0.02 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.29..4.84 rows=20 width=499) (actual time=0.009..0.013 rows=20 loops=1)
  Buffers: shared hit=3
  ->  Index Scan using companies_recent on companies  (cost=0.29..682.90 rows=3000 width=499) (actual time=0.009..0.011 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.079 ms
Execution Time: 0.022 ms
```

## 公司列表（0.45 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.440..0.440 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.006..0.297 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.046 ms
Execution Time: 0.449 ms
```

## 公司列表（0.25 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.219..0.232 rows=6 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.218..0.221 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.006..0.006 rows=3 loops=1)
              Index Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949,d22a9c44-4e18-4fc3-a125-6537874bdded}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.145 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.004..0.010 rows=3 loops=1)
        Filter: ((id = ANY ('{dfe0910a-6f34-491f-ab2e-aeef7476c874,83fc0e78-523e-4c4b-a9d7-3f2b3295e4e6,692bf971-6fc9-4580-91b8-6c2de5ddb9f1}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.147 ms
Execution Time: 0.250 ms
```

## 线索详情（0.01 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.008..0.008 rows=1 loops=1)
  Index Cond: (id = 'dbdad013-1f43-474e-8c9a-0811c272f970'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.078 ms
Execution Time: 0.014 ms
```

## 线索详情（0.20 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.179..0.189 rows=3 loops=1)
  Buffers: shared hit=11
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.179..0.180 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=9
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.005..0.005 rows=2 loops=1)
              Index Cond: (id = ANY ('{f29abed5-e35e-4988-9d76-c823f16a8b53,d06218f5-8ba5-4fa0-bbba-5142bce0b949}'::uuid[]))
              Buffers: shared hit=4
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.122 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.007 rows=1 loops=1)
        Filter: ((id = ANY ('{4f331763-be97-47ca-8222-2b3cacd81a47}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.143 ms
Execution Time: 0.204 ms
```

## 线索动态（0.02 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.006..0.006 rows=1 loops=1)
  Index Cond: (id = 'dbdad013-1f43-474e-8c9a-0811c272f970'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.089 ms
Execution Time: 0.022 ms
```

## 线索动态（0.09 ms）

```sql
select "a"."id", "a"."action", "a"."actor_id", "u"."name", "a"."changes", "a"."at" from "app"."audit_log" as "a" left join "app"."users" as "u" on "u"."id" = "a"."actor_id" where "a"."object" = $1 and "a"."record_id" = $2 order by "a"."at" desc, "a"."id" desc limit $3 offset $4
```

```
Limit  (cost=22.68..22.73 rows=2 width=86) (actual time=0.048..0.050 rows=3 loops=1)
  Buffers: shared hit=15
  ->  Incremental Sort  (cost=22.68..22.73 rows=2 width=86) (actual time=0.047..0.048 rows=3 loops=1)
        Sort Key: a.at DESC, a.id DESC
        Presorted Key: a.at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 25kB  Peak Memory: 25kB
        Buffers: shared hit=15
        ->  Nested Loop Left Join  (cost=0.69..22.67 rows=1 width=86) (actual time=0.027..0.040 rows=3 loops=1)
              Buffers: shared hit=15
              ->  Index Scan using audit_log_record on audit_log a  (cost=0.43..8.45 rows=1 width=75) (actual time=0.020..0.025 rows=3 loops=1)
                    Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (object = 'leads'::text) AND (record_id = 'dbdad013-1f43-474e-8c9a-0811c272f970'::uuid))
                    Buffers: shared hit=6
              ->  Index Scan using users_pkey on users u  (cost=0.27..12.89 rows=1 width=27) (actual time=0.003..0.003 rows=1 loops=3)
                    Index Cond: (id = a.actor_id)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Buffers: shared hit=9
                    SubPlan 2
                      ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (never executed)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning:
  Buffers: shared hit=8
Planning Time: 0.403 ms
Execution Time: 0.091 ms
```

## 线索动态（0.19 ms）

```sql
select "id", "name", "email", "username", "locale", "appearance", "is_platform_admin" from "app"."users" where "id" = $1
```

```
Index Scan using users_pkey on users  (cost=0.27..12.89 rows=1 width=101) (actual time=0.180..0.181 rows=1 loops=1)
  Index Cond: (id = 'd06218f5-8ba5-4fa0-bbba-5142bce0b949'::uuid)
  Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
  Buffers: shared hit=7
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.124 rows=303 loops=1)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 3
          Buffers: shared hit=4
Planning Time: 0.106 ms
Execution Time: 0.193 ms
```

## 线索动态（0.01 ms）

```sql
select "id", "no", "name", "default_locale", "time_zone", "currency", "approvals_enabled" from "app"."tenants"
```

```
Seq Scan on tenants  (cost=0.00..1.04 rows=1 width=77) (actual time=0.004..0.005 rows=1 loops=1)
  Filter: (id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
  Rows Removed by Filter: 1
  Buffers: shared hit=1
Planning Time: 0.054 ms
Execution Time: 0.010 ms
```

## 线索动态（0.01 ms）

```sql
select "id", "key", "name" from "app"."roles" where "id" = $1
```

```
Seq Scan on roles  (cost=0.00..1.15 rows=1 width=30) (actual time=0.004..0.005 rows=1 loops=1)
  Filter: ((id = '35fa2f76-f47f-4b22-af1e-b1eac35b7404'::uuid) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 5
  Buffers: shared hit=1
Planning Time: 0.037 ms
Execution Time: 0.010 ms
```

## 成员列表第 1 页（加入时间倒序）（1.19 ms）

```sql
select "u"."id" as "userId", "u"."name", "u"."email", "u"."username", "m"."role_id" as "roleId", "r"."key" as "roleKey", "r"."name" as "roleName", "m"."status", "m"."created_at" as "joinedAt" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" inner join "app"."roles" as "r" on "r"."id" = "m"."role_id" order by "m"."created_at" asc, "u"."id" limit $1 offset $2
```

```
Limit  (cost=101.57..101.59 rows=6 width=108) (actual time=1.163..1.166 rows=20 loops=1)
  Buffers: shared hit=918
  ->  Sort  (cost=101.57..101.59 rows=6 width=108) (actual time=1.162..1.164 rows=20 loops=1)
        Sort Key: m.created_at, u.id
        Sort Method: top-N heapsort  Memory: 32kB
        Buffers: shared hit=918
        ->  Nested Loop  (cost=0.27..101.50 rows=6 width=108) (actual time=0.266..1.038 rows=303 loops=1)
              Join Filter: (m.role_id = r.id)
              Rows Removed by Join Filter: 303
              Buffers: shared hit=918
              ->  Nested Loop  (cost=0.27..100.08 rows=6 width=94) (actual time=0.260..0.920 rows=303 loops=1)
                    Buffers: shared hit=917
                    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=47) (actual time=0.004..0.142 rows=303 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=4
                    ->  Index Scan using users_pkey on users u  (cost=0.27..7.89 rows=1 width=63) (actual time=0.002..0.002 rows=1 loops=303)
                          Index Cond: (id = m.user_id)
                          Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                          Buffers: shared hit=913
                          SubPlan 2
                            ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.142 rows=303 loops=1)
                                  Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                                  Rows Removed by Filter: 3
                                  Buffers: shared hit=4
              ->  Materialize  (cost=0.00..1.15 rows=3 width=30) (actual time=0.000..0.000 rows=2 loops=303)
                    Buffers: shared hit=1
                    ->  Seq Scan on roles r  (cost=0.00..1.14 rows=3 width=30) (actual time=0.002..0.003 rows=3 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=20
Planning Time: 0.332 ms
Execution Time: 1.194 ms
```

## 成员列表第 1 页（加入时间倒序）（0.15 ms）

```sql
select count(*) as "n" from "app"."memberships" as "m"
```

```
Aggregate  (cost=4.57..4.58 rows=1 width=8) (actual time=0.140..0.140 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=0) (actual time=0.004..0.124 rows=303 loops=1)
        Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Rows Removed by Filter: 3
        Buffers: shared hit=4
Planning Time: 0.060 ms
Execution Time: 0.148 ms
```

## 成员列表按状态筛选（0.92 ms）

```sql
select "u"."id" as "userId", "u"."name", "u"."email", "u"."username", "m"."role_id" as "roleId", "r"."key" as "roleKey", "r"."name" as "roleName", "m"."status", "m"."created_at" as "joinedAt" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" inner join "app"."roles" as "r" on "r"."id" = "m"."role_id" where "m"."status" = $1 order by "m"."created_at" asc, "u"."id" limit $2 offset $3
```

```
Limit  (cost=101.63..101.65 rows=6 width=108) (actual time=0.889..0.892 rows=20 loops=1)
  Buffers: shared hit=837
  ->  Sort  (cost=101.63..101.65 rows=6 width=108) (actual time=0.888..0.890 rows=20 loops=1)
        Sort Key: m.created_at, u.id
        Sort Method: top-N heapsort  Memory: 32kB
        Buffers: shared hit=837
        ->  Nested Loop  (cost=0.27..101.56 rows=6 width=108) (actual time=0.247..0.796 rows=276 loops=1)
              Join Filter: (m.role_id = r.id)
              Rows Removed by Join Filter: 276
              Buffers: shared hit=837
              ->  Nested Loop  (cost=0.27..100.14 rows=6 width=94) (actual time=0.241..0.705 rows=276 loops=1)
                    Buffers: shared hit=836
                    ->  Seq Scan on memberships m  (cost=0.00..4.60 rows=12 width=47) (actual time=0.004..0.119 rows=276 loops=1)
                          Filter: ((status = 'active'::text) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
                          Rows Removed by Filter: 30
                          Buffers: shared hit=4
                    ->  Index Scan using users_pkey on users u  (cost=0.27..7.89 rows=1 width=63) (actual time=0.002..0.002 rows=1 loops=276)
                          Index Cond: (id = m.user_id)
                          Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                          Buffers: shared hit=832
                          SubPlan 2
                            ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.155 rows=303 loops=1)
                                  Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                                  Rows Removed by Filter: 3
                                  Buffers: shared hit=4
              ->  Materialize  (cost=0.00..1.15 rows=3 width=30) (actual time=0.000..0.000 rows=2 loops=276)
                    Buffers: shared hit=1
                    ->  Seq Scan on roles r  (cost=0.00..1.14 rows=3 width=30) (actual time=0.002..0.003 rows=3 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=20
Planning Time: 0.310 ms
Execution Time: 0.923 ms
```

## 成员列表按状态筛选（0.17 ms）

```sql
select count(*) as "n" from "app"."memberships" as "m" where "m"."status" = $1
```

```
Aggregate  (cost=4.63..4.64 rows=1 width=8) (actual time=0.162..0.163 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on memberships m  (cost=0.00..4.60 rows=12 width=0) (actual time=0.004..0.145 rows=276 loops=1)
        Filter: ((status = 'active'::text) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 30
        Buffers: shared hit=4
Planning Time: 0.059 ms
Execution Time: 0.170 ms
```

## 成员列表按姓名排序 + 搜索（1.89 ms）

```sql
select "u"."id" as "userId", "u"."name", "u"."email", "u"."username", "m"."role_id" as "roleId", "r"."key" as "roleKey", "r"."name" as "roleName", "m"."status", "m"."created_at" as "joinedAt" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" inner join "app"."roles" as "r" on "r"."id" = "m"."role_id" where ("u"."name" ilike $1 or "u"."email" ilike $2 or "u"."username" ilike $3) order by "u"."name" asc, "u"."id" limit $4 offset $5
```

```
Limit  (cost=100.85..100.85 rows=1 width=108) (actual time=1.840..1.843 rows=20 loops=1)
  Buffers: shared hit=1217
  ->  Sort  (cost=100.85..100.85 rows=1 width=108) (actual time=1.839..1.841 rows=20 loops=1)
        Sort Key: u.name, u.id
        Sort Method: top-N heapsort  Memory: 31kB
        Buffers: shared hit=1217
        ->  Nested Loop  (cost=0.28..100.84 rows=1 width=108) (actual time=0.243..1.728 rows=300 loops=1)
              Join Filter: (m.role_id = r.id)
              Rows Removed by Join Filter: 300
              Buffers: shared hit=1217
              ->  Nested Loop  (cost=0.28..99.67 rows=1 width=94) (actual time=0.235..1.253 rows=300 loops=1)
                    Buffers: shared hit=917
                    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=47) (actual time=0.004..0.148 rows=303 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=4
                    ->  Memoize  (cost=0.28..7.91 rows=1 width=63) (actual time=0.003..0.003 rows=1 loops=303)
                          Cache Key: m.user_id
                          Cache Mode: logical
                          Hits: 0  Misses: 303  Evictions: 0  Overflows: 0  Memory Usage: 51kB
                          Buffers: shared hit=913
                          ->  Index Scan using users_pkey on users u  (cost=0.27..7.90 rows=1 width=63) (actual time=0.003..0.003 rows=1 loops=303)
                                Index Cond: (id = m.user_id)
                                Filter: (((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))) AND ((name ~~* '%成员%'::text) OR (email ~~* '%成员%'::citext) OR (username ~~* '%成员%'::citext)))
                                Rows Removed by Filter: 0
                                Buffers: shared hit=913
                                SubPlan 2
                                  ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.140 rows=303 loops=1)
                                        Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                                        Rows Removed by Filter: 3
                                        Buffers: shared hit=4
              ->  Seq Scan on roles r  (cost=0.00..1.14 rows=3 width=30) (actual time=0.001..0.001 rows=2 loops=300)
                    Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Buffers: shared hit=300
Planning:
  Buffers: shared hit=20
Planning Time: 0.384 ms
Execution Time: 1.890 ms
```

## 成员列表按姓名排序 + 搜索（1.38 ms）

```sql
select count(*) as "n" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" where ("u"."name" ilike $1 or "u"."email" ilike $2 or "u"."username" ilike $3)
```

```
Aggregate  (cost=99.67..99.68 rows=1 width=8) (actual time=1.343..1.343 rows=1 loops=1)
  Buffers: shared hit=917
  ->  Nested Loop  (cost=0.28..99.67 rows=1 width=0) (actual time=0.286..1.311 rows=300 loops=1)
        Buffers: shared hit=917
        ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.009..0.170 rows=303 loops=1)
              Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Rows Removed by Filter: 3
              Buffers: shared hit=4
        ->  Memoize  (cost=0.28..7.91 rows=1 width=16) (actual time=0.004..0.004 rows=1 loops=303)
              Cache Key: m.user_id
              Cache Mode: logical
              Hits: 0  Misses: 303  Evictions: 0  Overflows: 0  Memory Usage: 38kB
              Buffers: shared hit=913
              ->  Index Scan using users_pkey on users u  (cost=0.27..7.90 rows=1 width=16) (actual time=0.003..0.003 rows=1 loops=303)
                    Index Cond: (id = m.user_id)
                    Filter: (((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))) AND ((name ~~* '%成员%'::text) OR (email ~~* '%成员%'::citext) OR (username ~~* '%成员%'::citext)))
                    Rows Removed by Filter: 0
                    Buffers: shared hit=913
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.178 rows=303 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=4
Planning:
  Buffers: shared hit=16
Planning Time: 0.323 ms
Execution Time: 1.377 ms
```

## 成员列表末页（1.21 ms）

```sql
select "u"."id" as "userId", "u"."name", "u"."email", "u"."username", "m"."role_id" as "roleId", "r"."key" as "roleKey", "r"."name" as "roleName", "m"."status", "m"."created_at" as "joinedAt" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" inner join "app"."roles" as "r" on "r"."id" = "m"."role_id" order by "m"."created_at" asc, "u"."id" limit $1 offset $2
```

```
Limit  (cost=101.59..101.59 rows=1 width=108) (actual time=1.186..1.188 rows=3 loops=1)
  Buffers: shared hit=918
  ->  Sort  (cost=101.57..101.59 rows=6 width=108) (actual time=1.164..1.177 rows=303 loops=1)
        Sort Key: m.created_at, u.id
        Sort Method: quicksort  Memory: 101kB
        Buffers: shared hit=918
        ->  Nested Loop  (cost=0.27..101.50 rows=6 width=108) (actual time=0.206..0.969 rows=303 loops=1)
              Join Filter: (m.role_id = r.id)
              Rows Removed by Join Filter: 303
              Buffers: shared hit=918
              ->  Nested Loop  (cost=0.27..100.08 rows=6 width=94) (actual time=0.200..0.857 rows=303 loops=1)
                    Buffers: shared hit=917
                    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=47) (actual time=0.004..0.148 rows=303 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=4
                    ->  Index Scan using users_pkey on users u  (cost=0.27..7.89 rows=1 width=63) (actual time=0.002..0.002 rows=1 loops=303)
                          Index Cond: (id = m.user_id)
                          Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                          Buffers: shared hit=913
                          SubPlan 2
                            ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.127 rows=303 loops=1)
                                  Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                                  Rows Removed by Filter: 3
                                  Buffers: shared hit=4
              ->  Materialize  (cost=0.00..1.15 rows=3 width=30) (actual time=0.000..0.000 rows=2 loops=303)
                    Buffers: shared hit=1
                    ->  Seq Scan on roles r  (cost=0.00..1.14 rows=3 width=30) (actual time=0.002..0.003 rows=3 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=20
Planning Time: 0.325 ms
Execution Time: 1.211 ms
```

## 平台公司列表第 1 页（特权函数内部，5.29 ms）

```
duration: 0.006 ms  plan:
Query Text: SELECT set_config('app.user_id', $1, true)
Query Parameters: $1 = '3f26b933-8e1b-4723-92cd-c034160d304f'
Result  (cost=0.00..0.01 rows=1 width=32) (actual time=0.005..0.005 rows=1 loops=1)

duration: 0.159 ms  plan:
Query Text: NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false)
Result  (cost=5.79..5.80 rows=1 width=1) (actual time=0.157..0.158 rows=1 loops=1)
  Buffers: shared hit=5
  InitPlan 1
    ->  Seq Scan on users u  (cost=0.00..5.79 rows=1 width=1) (actual time=0.007..0.156 rows=1 loops=1)
          Filter: (id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 306
          Buffers: shared hit=5

duration: 0.410 ms  plan:
Query Text: SELECT app.require_platform_admin()
Result  (cost=0.00..0.26 rows=1 width=4) (actual time=0.408..0.409 rows=1 loops=1)
  Buffers: shared hit=41

duration: 0.924 ms  plan:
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
Sort  (cost=107.80..107.85 rows=20 width=260) (actual time=0.912..0.920 rows=20 loops=1)
  Sort Key: p.no
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=74
  CTE page
    ->  Limit  (cost=0.28..1.23 rows=20 width=107) (actual time=0.015..0.021 rows=20 loops=1)
          Buffers: shared hit=3
          ->  Index Scan using tenants_no_key on tenants x  (cost=0.28..142.31 rows=3002 width=107) (actual time=0.014..0.018 rows=20 loops=1)
                Buffers: shared hit=3
  InitPlan 2
    ->  Aggregate  (cost=87.52..87.54 rows=1 width=4) (actual time=0.411..0.411 rows=1 loops=1)
          Buffers: shared hit=50
          ->  Seq Scan on tenants x_1  (cost=0.00..80.02 rows=3002 width=0) (actual time=0.002..0.256 rows=3002 loops=1)
                Buffers: shared hit=50
  ->  Hash Left Join  (cost=18.01..18.60 rows=20 width=260) (actual time=0.880..0.898 rows=20 loops=1)
        Hash Cond: (p.id = pa.tenant_id)
        Buffers: shared hit=74
        ->  Hash Left Join  (cost=16.55..17.08 rows=20 width=224) (actual time=0.441..0.455 rows=20 loops=1)
              Hash Cond: (p.id = fa.tenant_id)
              Buffers: shared hit=24
              ->  Hash Left Join  (cost=5.68..6.14 rows=20 width=192) (actual time=0.224..0.233 rows=20 loops=1)
                    Hash Cond: (p.id = mc.tenant_id)
                    Buffers: shared hit=7
                    ->  CTE Scan on page p  (cost=0.00..0.40 rows=20 width=188) (actual time=0.016..0.018 rows=20 loops=1)
                          Buffers: shared hit=3
                    ->  Hash  (cost=5.58..5.58 rows=8 width=20) (actual time=0.191..0.194 rows=2 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 9kB
                          Buffers: shared hit=4
                          ->  Subquery Scan on mc  (cost=5.40..5.58 rows=8 width=20) (actual time=0.186..0.189 rows=2 loops=1)
                                Buffers: shared hit=4
                                ->  HashAggregate  (cost=5.40..5.50 rows=8 width=20) (actual time=0.186..0.188 rows=2 loops=1)
                                      Group Key: m.tenant_id
                                      Batches: 1  Memory Usage: 24kB
                                      Buffers: shared hit=4
                                      ->  Hash Semi Join  (cost=0.65..5.28 rows=24 width=16) (actual time=0.044..0.142 rows=279 loops=1)
                                            Hash Cond: (m.tenant_id = page.id)
                                            Buffers: shared hit=4
                                            ->  Seq Scan on memberships m  (cost=0.00..4.30 rows=24 width=16) (actual time=0.007..0.055 rows=279 loops=1)
                                                  Filter: (status = 'active'::text)
                                                  Rows Removed by Filter: 27
                                                  Buffers: shared hit=4
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.020..0.021 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page  (cost=0.00..0.40 rows=20 width=16) (actual time=0.003..0.012 rows=20 loops=1)
              ->  Hash  (cost=10.77..10.77 rows=8 width=48) (actual time=0.201..0.202 rows=2 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=17
                    ->  Subquery Scan on fa  (cost=10.65..10.77 rows=8 width=48) (actual time=0.197..0.200 rows=2 loops=1)
                          Buffers: shared hit=17
                          ->  Unique  (cost=10.65..10.69 rows=8 width=56) (actual time=0.196..0.199 rows=2 loops=1)
                                Buffers: shared hit=17
                                ->  Sort  (cost=10.65..10.67 rows=8 width=56) (actual time=0.196..0.197 rows=2 loops=1)
                                      Sort Key: m_1.tenant_id, m_1.created_at
                                      Sort Method: quicksort  Memory: 25kB
                                      Buffers: shared hit=17
                                      ->  Hash Join  (cost=4.97..10.53 rows=8 width=56) (actual time=0.141..0.183 rows=2 loops=1)
                                            Hash Cond: (u.id = m_1.user_id)
                                            Buffers: shared hit=17
                                            ->  Seq Scan on users u  (cost=0.00..5.35 rows=35 width=41) (actual time=0.006..0.026 rows=307 loops=1)
                                                  Buffers: shared hit=5
                                            ->  Hash  (cost=4.87..4.87 rows=8 width=40) (actual time=0.120..0.121 rows=2 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  Buffers: shared hit=12
                                                  ->  Nested Loop  (cost=1.04..4.87 rows=8 width=40) (actual time=0.069..0.118 rows=2 loops=1)
                                                        Join Filter: ((m_1.tenant_id = r.tenant_id) AND (r.id = m_1.role_id))
                                                        Rows Removed by Join Filter: 304
                                                        Buffers: shared hit=12
                                                        ->  Hash Join  (cost=0.90..2.00 rows=2 width=48) (actual time=0.055..0.057 rows=2 loops=1)
                                                              Hash Cond: (r.tenant_id = page_1.id)
                                                              Buffers: shared hit=1
                                                              ->  Seq Scan on roles r  (cost=0.00..1.07 rows=2 width=32) (actual time=0.002..0.004 rows=2 loops=1)
                                                                    Filter: (key = 'admin'::text)
                                                                    Rows Removed by Filter: 4
                                                                    Buffers: shared hit=1
                                                              ->  Hash  (cost=0.65..0.65 rows=20 width=16) (actual time=0.019..0.019 rows=20 loops=1)
                                                                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                                    ->  HashAggregate  (cost=0.45..0.65 rows=20 width=16) (actual time=0.010..0.012 rows=20 loops=1)
                                                                          Group Key: page_1.id
                                                                          Batches: 1  Memory Usage: 24kB
                                                                          ->  CTE Scan on page page_1  (cost=0.00..0.40 rows=20 width=16) (actual time=0.001..0.004 rows=20 loops=1)
                                                        ->  Index Scan using memberships_tenant_status on memberships m_1  (cost=0.14..1.39 rows=3 width=56) (actual time=0.006..0.019 rows=153 loops=2)
                                                              Index Cond: (tenant_id = page_1.id)
                                                              Buffers: shared hit=11
        ->  Hash  (cost=1.44..1.44 rows=1 width=48) (actual time=0.013..0.014 rows=0 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 8kB
              ->  Subquery Scan on pa  (cost=1.43..1.44 rows=1 width=48) (actual time=0.013..0.013 rows=0 loops=1)
                    ->  Unique  (cost=1.43..1.43 rows=1 width=56) (actual time=0.012..0.013 rows=0 loops=1)
                          ->  Sort  (cost=1.43..1.43 rows=1 width=56) (actual time=0.012..0.013 rows=0 loops=1)
                                Sort Key: i.tenant_id, i.created_at DESC
                                Sort Method: quicksort  Memory: 25kB
                                ->  Nested Loop  (cost=0.13..1.42 rows=1 width=56) (actual time=0.003..0.004 rows=0 loops=1)
                                      Join Filter: ((r_1.tenant_id = i.tenant_id) AND (r_1.id = i.role_id))
                                      ->  Nested Loop Semi Join  (cost=0.00..0.65 rows=1 width=88) (actual time=0.003..0.003 rows=0 loops=1)
                                            Join Filter: (i.tenant_id = page_2.id)
                                            ->  Seq Scan on invitations i  (cost=0.00..0.00 rows=1 width=72) (actual time=0.003..0.003 rows=0 loops=1)
                                                  Filter: ((accepted_at IS NULL) AND (revoked_at IS NULL))
                                            ->  CTE Scan on page page_2  (cost=0.00..0.40 rows=20 width=16) (never executed)
                                      ->  Index Scan using roles_tenant_id_key_key on roles r_1  (cost=0.13..0.75 rows=1 width=32) (never executed)
                                            Index Cond: ((tenant_id = page_2.id) AND (key = 'admin'::text))

duration: 5.291 ms  plan:
Query Text: SELECT * FROM app.platform_list_tenants(NULL, NULL, 20, 0)
Function Scan on platform_list_tenants  (cost=0.25..10.25 rows=1000 width=260) (actual time=5.270..5.272 rows=20 loops=1)
  Buffers: shared hit=831
```

## 平台公司列表按名称搜索（特权函数内部，5.61 ms）

```
duration: 0.007 ms  plan:
Query Text: SELECT set_config('app.user_id', $1, true)
Query Parameters: $1 = '3f26b933-8e1b-4723-92cd-c034160d304f'
Result  (cost=0.00..0.01 rows=1 width=32) (actual time=0.005..0.005 rows=1 loops=1)

duration: 0.154 ms  plan:
Query Text: NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false)
Result  (cost=5.79..5.80 rows=1 width=1) (actual time=0.152..0.153 rows=1 loops=1)
  Buffers: shared hit=5
  InitPlan 1
    ->  Seq Scan on users u  (cost=0.00..5.79 rows=1 width=1) (actual time=0.016..0.151 rows=1 loops=1)
          Filter: (id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 306
          Buffers: shared hit=5

duration: 0.223 ms  plan:
Query Text: SELECT app.require_platform_admin()
Result  (cost=0.00..0.26 rows=1 width=4) (actual time=0.215..0.215 rows=1 loops=1)
  Buffers: shared hit=5

duration: 2.935 ms  plan:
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
Sort  (cost=187.56..187.61 rows=20 width=260) (actual time=2.913..2.931 rows=20 loops=1)
  Sort Key: p.no
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=174
  CTE page
    ->  Limit  (cost=0.28..1.97 rows=20 width=107) (actual time=0.344..0.363 rows=20 loops=1)
          Buffers: shared hit=68
          ->  Index Scan using tenants_no_key on tenants x  (cost=0.28..253.33 rows=3002 width=107) (actual time=0.343..0.359 rows=20 loops=1)
                Filter: ((name ~~* '%Perf%'::text) OR ((no)::text = 'Perf'::text))
                Rows Removed by Filter: 2
                Buffers: shared hit=68
  InitPlan 2
    ->  Aggregate  (cost=166.54..166.56 rows=1 width=4) (actual time=2.271..2.271 rows=1 loops=1)
          Buffers: shared hit=99
          ->  Seq Scan on tenants x_1  (cost=0.00..159.04 rows=3002 width=0) (actual time=0.056..2.052 rows=3000 loops=1)
                Filter: ((name ~~* '%Perf%'::text) OR ((no)::text = 'Perf'::text))
                Rows Removed by Filter: 2
                Buffers: shared hit=99
  ->  Hash Left Join  (cost=18.01..18.60 rows=20 width=260) (actual time=2.873..2.909 rows=20 loops=1)
        Hash Cond: (p.id = pa.tenant_id)
        Buffers: shared hit=174
        ->  Hash Left Join  (cost=16.55..17.08 rows=20 width=224) (actual time=0.581..0.608 rows=20 loops=1)
              Hash Cond: (p.id = fa.tenant_id)
              Buffers: shared hit=75
              ->  Hash Left Join  (cost=5.68..6.14 rows=20 width=192) (actual time=0.484..0.500 rows=20 loops=1)
                    Hash Cond: (p.id = mc.tenant_id)
                    Buffers: shared hit=72
                    ->  CTE Scan on page p  (cost=0.00..0.40 rows=20 width=188) (actual time=0.349..0.352 rows=20 loops=1)
                          Buffers: shared hit=68
                    ->  Hash  (cost=5.58..5.58 rows=8 width=20) (actual time=0.122..0.126 rows=0 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 8kB
                          Buffers: shared hit=4
                          ->  Subquery Scan on mc  (cost=5.40..5.58 rows=8 width=20) (actual time=0.121..0.125 rows=0 loops=1)
                                Buffers: shared hit=4
                                ->  HashAggregate  (cost=5.40..5.50 rows=8 width=20) (actual time=0.120..0.123 rows=0 loops=1)
                                      Group Key: m.tenant_id
                                      Batches: 1  Memory Usage: 24kB
                                      Buffers: shared hit=4
                                      ->  Hash Semi Join  (cost=0.65..5.28 rows=24 width=16) (actual time=0.118..0.121 rows=0 loops=1)
                                            Hash Cond: (m.tenant_id = page.id)
                                            Buffers: shared hit=4
                                            ->  Seq Scan on memberships m  (cost=0.00..4.30 rows=24 width=16) (actual time=0.012..0.055 rows=279 loops=1)
                                                  Filter: (status = 'active'::text)
                                                  Rows Removed by Filter: 27
                                                  Buffers: shared hit=4
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.029..0.030 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page  (cost=0.00..0.40 rows=20 width=16) (actual time=0.001..0.024 rows=20 loops=1)
              ->  Hash  (cost=10.77..10.77 rows=8 width=48) (actual time=0.085..0.091 rows=0 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 8kB
                    Buffers: shared hit=3
                    ->  Subquery Scan on fa  (cost=10.65..10.77 rows=8 width=48) (actual time=0.085..0.090 rows=0 loops=1)
                          Buffers: shared hit=3
                          ->  Unique  (cost=10.65..10.69 rows=8 width=56) (actual time=0.085..0.089 rows=0 loops=1)
                                Buffers: shared hit=3
                                ->  Sort  (cost=10.65..10.67 rows=8 width=56) (actual time=0.084..0.088 rows=0 loops=1)
                                      Sort Key: m_1.tenant_id, m_1.created_at
                                      Sort Method: quicksort  Memory: 25kB
                                      Buffers: shared hit=3
                                      ->  Hash Join  (cost=4.97..10.53 rows=8 width=56) (actual time=0.078..0.082 rows=0 loops=1)
                                            Hash Cond: (u.id = m_1.user_id)
                                            Buffers: shared hit=3
                                            ->  Seq Scan on users u  (cost=0.00..5.35 rows=35 width=41) (actual time=0.003..0.004 rows=1 loops=1)
                                                  Buffers: shared hit=2
                                            ->  Hash  (cost=4.87..4.87 rows=8 width=40) (actual time=0.052..0.056 rows=0 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 8kB
                                                  Buffers: shared hit=1
                                                  ->  Nested Loop  (cost=1.04..4.87 rows=8 width=40) (actual time=0.052..0.055 rows=0 loops=1)
                                                        Join Filter: ((m_1.tenant_id = r.tenant_id) AND (r.id = m_1.role_id))
                                                        Buffers: shared hit=1
                                                        ->  Hash Join  (cost=0.90..2.00 rows=2 width=48) (actual time=0.052..0.053 rows=0 loops=1)
                                                              Hash Cond: (r.tenant_id = page_1.id)
                                                              Buffers: shared hit=1
                                                              ->  Seq Scan on roles r  (cost=0.00..1.07 rows=2 width=32) (actual time=0.004..0.005 rows=2 loops=1)
                                                                    Filter: (key = 'admin'::text)
                                                                    Rows Removed by Filter: 4
                                                                    Buffers: shared hit=1
                                                              ->  Hash  (cost=0.65..0.65 rows=20 width=16) (actual time=0.025..0.026 rows=20 loops=1)
                                                                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                                    ->  HashAggregate  (cost=0.45..0.65 rows=20 width=16) (actual time=0.015..0.018 rows=20 loops=1)
                                                                          Group Key: page_1.id
                                                                          Batches: 1  Memory Usage: 24kB
                                                                          ->  CTE Scan on page page_1  (cost=0.00..0.40 rows=20 width=16) (actual time=0.001..0.003 rows=20 loops=1)
                                                        ->  Index Scan using memberships_tenant_status on memberships m_1  (cost=0.14..1.39 rows=3 width=56) (never executed)
                                                              Index Cond: (tenant_id = page_1.id)
        ->  Hash  (cost=1.44..1.44 rows=1 width=48) (actual time=0.009..0.011 rows=0 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 8kB
              ->  Subquery Scan on pa  (cost=1.43..1.44 rows=1 width=48) (actual time=0.008..0.010 rows=0 loops=1)
                    ->  Unique  (cost=1.43..1.43 rows=1 width=56) (actual time=0.008..0.010 rows=0 loops=1)
                          ->  Sort  (cost=1.43..1.43 rows=1 width=56) (actual time=0.008..0.009 rows=0 loops=1)
                                Sort Key: i.tenant_id, i.created_at DESC
                                Sort Method: quicksort  Memory: 25kB
                                ->  Nested Loop  (cost=0.13..1.42 rows=1 width=56) (actual time=0.002..0.003 rows=0 loops=1)
                                      Join Filter: ((r_1.tenant_id = i.tenant_id) AND (r_1.id = i.role_id))
                                      ->  Nested Loop Semi Join  (cost=0.00..0.65 rows=1 width=88) (actual time=0.002..0.002 rows=0 loops=1)
                                            Join Filter: (i.tenant_id = page_2.id)
                                            ->  Seq Scan on invitations i  (cost=0.00..0.00 rows=1 width=72) (actual time=0.001..0.002 rows=0 loops=1)
                                                  Filter: ((accepted_at IS NULL) AND (revoked_at IS NULL))
                                            ->  CTE Scan on page page_2  (cost=0.00..0.40 rows=20 width=16) (never executed)
                                      ->  Index Scan using roles_tenant_id_key_key on roles r_1  (cost=0.13..0.75 rows=1 width=32) (never executed)
                                            Index Cond: ((tenant_id = page_2.id) AND (key = 'admin'::text))

duration: 5.614 ms  plan:
Query Text: SELECT * FROM app.platform_list_tenants('Perf', NULL, 20, 0)
Function Scan on platform_list_tenants  (cost=0.25..10.25 rows=1000 width=260) (actual time=5.588..5.590 rows=20 loops=1)
  Buffers: shared hit=339
```

**通过**：46 条查询，没有大表顺序扫描，全部低于 200ms。
