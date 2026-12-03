# 主要查询的 EXPLAIN (ANALYZE, BUFFERS)

> `pnpm perf:explain` 生成。数据：tradvoy_perf（每家公司 1 万线索 / 3 千公司 / 2 万商机）。以应用角色 tradvoy_app、带公司上下文执行，行级安全条件已包含在计划里。
> 门禁：业务大表不得出现 Seq Scan，单条执行不超过 200ms。

## 线索列表第 1 页（0.03 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.30..13.59 rows=20 width=1169) (actual time=0.013..0.020 rows=20 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using leads_recent on leads  (cost=0.30..6644.80 rows=10000 width=1169) (actual time=0.012..0.018 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=5
Planning Time: 0.159 ms
Execution Time: 0.034 ms
```

## 线索列表第 1 页（1.96 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.943..1.943 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.009..1.307 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.094 ms
Execution Time: 1.956 ms
```

## 线索列表第 1 页（0.34 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.297..0.318 rows=6 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.296..0.299 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.011..0.011 rows=3 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.006..0.209 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.006..0.017 rows=3 loops=1)
        Filter: ((id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd,8994824f-49fa-4739-9330-2708c87d0b1c,ee95c70d-e05e-4054-a942-3c6fd8640fab}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.225 ms
Execution Time: 0.340 ms
```

## 成员候选（前 50 个）（1.18 ms）

```sql
select "u"."id", "u"."name", "m"."status" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" order by "u"."name", "u"."id" limit $1
```

```
Limit  (cost=100.16..100.18 rows=6 width=34) (actual time=1.150..1.158 rows=51 loops=1)
  Buffers: shared hit=917
  ->  Sort  (cost=100.16..100.18 rows=6 width=34) (actual time=1.149..1.153 rows=51 loops=1)
        Sort Key: u.name, u.id
        Sort Method: top-N heapsort  Memory: 29kB
        Buffers: shared hit=917
        ->  Nested Loop  (cost=0.27..100.08 rows=6 width=34) (actual time=0.258..1.039 rows=303 loops=1)
              Buffers: shared hit=917
              ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=23) (actual time=0.005..0.182 rows=303 loops=1)
                    Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Rows Removed by Filter: 3
                    Buffers: shared hit=4
              ->  Index Scan using users_pkey on users u  (cost=0.27..7.89 rows=1 width=27) (actual time=0.002..0.002 rows=1 loops=303)
                    Index Cond: (id = m.user_id)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Buffers: shared hit=913
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.182 rows=303 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=4
Planning:
  Buffers: shared hit=16
Planning Time: 0.246 ms
Execution Time: 1.181 ms
```

## 成员候选按姓名搜索（1.68 ms）

```sql
select "u"."id", "u"."name", "m"."status" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" where ("u"."name" ilike $1 or "u"."username" ilike $2 or "u"."email" ilike $3) order by "u"."name", "u"."id" limit $4
```

```
Limit  (cost=100.25..100.27 rows=6 width=34) (actual time=1.644..1.648 rows=21 loops=1)
  Buffers: shared hit=917
  ->  Sort  (cost=100.25..100.27 rows=6 width=34) (actual time=1.643..1.645 rows=21 loops=1)
        Sort Key: u.name, u.id
        Sort Method: top-N heapsort  Memory: 27kB
        Buffers: shared hit=917
        ->  Nested Loop  (cost=0.27..100.17 rows=6 width=34) (actual time=0.331..1.536 rows=303 loops=1)
              Buffers: shared hit=917
              ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=23) (actual time=0.005..0.207 rows=303 loops=1)
                    Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Rows Removed by Filter: 3
                    Buffers: shared hit=4
              ->  Index Scan using users_pkey on users u  (cost=0.27..7.90 rows=1 width=27) (actual time=0.004..0.004 rows=1 loops=303)
                    Index Cond: (id = m.user_id)
                    Filter: (((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))) AND ((name ~~* '%a%'::text) OR (username ~~* '%a%'::citext) OR (email ~~* '%a%'::citext)))
                    Buffers: shared hit=913
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.244 rows=303 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=4
Planning:
  Buffers: shared hit=16
Planning Time: 0.284 ms
Execution Time: 1.684 ms
```

## 线索列表末页（2.67 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=6631.51..6644.80 rows=20 width=1169) (actual time=2.646..2.652 rows=20 loops=1)
  Buffers: shared hit=966
  ->  Index Scan using leads_recent on leads  (cost=0.30..6644.80 rows=10000 width=1169) (actual time=0.012..2.262 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=966
Planning:
  Buffers: shared hit=5
Planning Time: 0.135 ms
Execution Time: 2.666 ms
```

## 线索列表末页（1.85 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=1.836..1.837 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.015..1.215 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.130 ms
Execution Time: 1.852 ms
```

## 线索列表末页（0.31 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.270..0.289 rows=6 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.269..0.272 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{a229d0d1-575f-4623-aced-ef4a0d9c84bb,0a031a43-e117-4bdc-9828-2c9b446da2b8,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.010..0.011 rows=3 loops=1)
              Index Cond: (id = ANY ('{a229d0d1-575f-4623-aced-ef4a0d9c84bb,0a031a43-e117-4bdc-9828-2c9b446da2b8,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.005..0.185 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.005..0.015 rows=3 loops=1)
        Filter: ((id = ANY ('{ee95c70d-e05e-4054-a942-3c6fd8640fab,6fc8083e-7bfa-424e-9175-f4959de228fd,8994824f-49fa-4739-9330-2708c87d0b1c}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.243 ms
Execution Time: 0.311 ms
```

## 线索名称搜索（8.83 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "name" ilike $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=8.808..8.812 rows=11 loops=1)
  Buffers: shared hit=874
  ->  Sort  (cost=2090.31..2090.31 rows=1 width=1169) (actual time=8.807..8.809 rows=11 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 36kB
        Buffers: shared hit=874
        ->  Bitmap Heap Scan on leads  (cost=111.30..2090.30 rows=1 width=1169) (actual time=1.031..8.795 rows=11 loops=1)
              Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Filter: ((deleted_at IS NULL) AND (name ~~* '%Lead 777%'::text))
              Rows Removed by Filter: 9989
              Heap Blocks: exact=865
              Buffers: shared hit=874
              ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.254..0.254 rows=10000 loops=1)
                    Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.134 ms
Execution Time: 8.829 ms
```

## 线索名称搜索（0.33 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.289..0.308 rows=6 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.289..0.291 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{a229d0d1-575f-4623-aced-ef4a0d9c84bb,0a031a43-e117-4bdc-9828-2c9b446da2b8,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.010..0.010 rows=3 loops=1)
              Index Cond: (id = ANY ('{a229d0d1-575f-4623-aced-ef4a0d9c84bb,0a031a43-e117-4bdc-9828-2c9b446da2b8,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.005..0.202 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.005..0.015 rows=3 loops=1)
        Filter: ((id = ANY ('{ee95c70d-e05e-4054-a942-3c6fd8640fab,6fc8083e-7bfa-424e-9175-f4959de228fd,8994824f-49fa-4739-9330-2708c87d0b1c}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.235 ms
Execution Time: 0.331 ms
```

## 线索按自定义字段筛选（0.64 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=0.30..1334.20 rows=20 width=1169) (actual time=0.017..0.624 rows=20 loops=1)
  Buffers: shared hit=91
  ->  Index Scan using leads_recent on leads  (cost=0.30..6669.80 rows=100 width=1169) (actual time=0.017..0.621 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (custom @> '{"cf_perf0001": "v7"}'::jsonb)
        Rows Removed by Filter: 936
        Buffers: shared hit=91
Planning:
  Buffers: shared hit=5
Planning Time: 0.135 ms
Execution Time: 0.637 ms
```

## 线索按自定义字段筛选（5.32 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and custom @> $1::jsonb
```

```
Aggregate  (cost=2090.57..2090.58 rows=1 width=8) (actual time=5.297..5.298 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=111.32..2090.32 rows=100 width=0) (actual time=0.363..5.279 rows=200 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (custom @> '{"cf_perf0001": "v7"}'::jsonb))
        Rows Removed by Filter: 9800
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.265..0.266 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.095 ms
Execution Time: 5.315 ms
```

## 线索按自定义字段筛选（0.24 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.198..0.212 rows=6 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.198..0.200 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45,0a031a43-e117-4bdc-9828-2c9b446da2b8}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.010..0.010 rows=3 loops=1)
              Index Cond: (id = ANY ('{a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45,0a031a43-e117-4bdc-9828-2c9b446da2b8}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.132 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.003..0.011 rows=3 loops=1)
        Filter: ((id = ANY ('{ee95c70d-e05e-4054-a942-3c6fd8640fab,8994824f-49fa-4739-9330-2708c87d0b1c,6fc8083e-7bfa-424e-9175-f4959de228fd}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.213 ms
Execution Time: 0.245 ms
```

## 线索按来源筛选 + 名称排序（0.04 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2) order by "name" asc, "id" asc limit $3 offset $4
```

```
Limit  (cost=0.42..27.80 rows=20 width=1169) (actual time=0.011..0.027 rows=20 loops=1)
  Buffers: shared hit=16
  ->  Index Scan using leads_by_name on leads  (cost=0.42..6845.92 rows=5000 width=1169) (actual time=0.010..0.025 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (source = ANY ('{website,ai}'::text[]))
        Rows Removed by Filter: 21
        Buffers: shared hit=16
Planning:
  Buffers: shared hit=5
Planning Time: 0.106 ms
Execution Time: 0.036 ms
```

## 线索按来源筛选 + 名称排序（5.03 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "source" in ($1, $2)
```

```
Aggregate  (cost=2104.05..2104.06 rows=1 width=8) (actual time=5.009..5.010 rows=1 loops=1)
  Buffers: shared hit=874
  ->  Bitmap Heap Scan on leads  (cost=112.55..2091.55 rows=5000 width=0) (actual time=0.359..4.649 rows=5000 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: ((deleted_at IS NULL) AND (source = ANY ('{website,ai}'::text[])))
        Rows Removed by Filter: 5000
        Heap Blocks: exact=865
        Buffers: shared hit=874
        ->  Bitmap Index Scan on leads_creator  (cost=0.00..111.30 rows=10000 width=0) (actual time=0.265..0.266 rows=10000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.095 ms
Execution Time: 5.026 ms
```

## 线索按来源筛选 + 名称排序（0.31 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.274..0.292 rows=6 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.274..0.277 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.010..0.011 rows=3 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.005..0.191 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.004..0.014 rows=3 loops=1)
        Filter: ((id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd,8994824f-49fa-4739-9330-2708c87d0b1c,ee95c70d-e05e-4054-a942-3c6fd8640fab}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.223 ms
Execution Time: 0.314 ms
```

## 我负责的线索（0.05 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.84..51.76 rows=20 width=1169) (actual time=0.035..0.038 rows=20 loops=1)
  Buffers: shared hit=9
  ->  Incremental Sort  (cost=2.84..4080.78 rows=1667 width=1169) (actual time=0.034..0.036 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 45kB  Peak Memory: 45kB
        Buffers: shared hit=9
        ->  Index Scan using leads_owner on leads  (cost=0.42..4005.76 rows=1667 width=1169) (actual time=0.015..0.020 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = '0a031a43-e117-4bdc-9828-2c9b446da2b8'::uuid))
              Buffers: shared hit=9
Planning:
  Buffers: shared hit=5
Planning Time: 0.132 ms
Execution Time: 0.053 ms
```

## 我负责的线索（0.64 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "owner_id" = $1
```

```
Aggregate  (cost=121.93..121.94 rows=1 width=8) (actual time=0.624..0.625 rows=1 loops=1)
  Buffers: shared hit=45
  ->  Index Only Scan using leads_owner on leads  (cost=0.42..117.76 rows=1667 width=0) (actual time=0.012..0.432 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (owner_id = '0a031a43-e117-4bdc-9828-2c9b446da2b8'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=45
Planning:
  Buffers: shared hit=5
Planning Time: 0.082 ms
Execution Time: 0.637 ms
```

## 我负责的线索（0.29 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.263..0.276 rows=3 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.262..0.264 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.006..0.006 rows=2 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.190 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.011 rows=1 loops=1)
        Filter: ((id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.189 ms
Execution Time: 0.293 ms
```

## 线索列表按状态分组（按状态排序，每页 50）（2.34 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true order by "status_id" asc, "id" asc limit $1 offset $2
```

```
Limit  (cost=1175.87..1205.88 rows=50 width=1169) (actual time=2.306..2.315 rows=50 loops=1)
  Buffers: shared hit=918
  ->  Incremental Sort  (cost=1175.87..7178.24 rows=10000 width=1169) (actual time=2.305..2.310 rows=50 loops=1)
        Sort Key: status_id, id
        Presorted Key: status_id
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 90kB  Peak Memory: 90kB
        Pre-sorted Groups: 1  Sort Method: top-N heapsort  Average Memory: 96kB  Peak Memory: 96kB
        Buffers: shared hit=918
        ->  Index Scan using leads_status on leads  (cost=0.42..6720.92 rows=10000 width=1169) (actual time=0.012..1.032 rows=3335 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=918
Planning:
  Buffers: shared hit=5
Planning Time: 0.117 ms
Execution Time: 2.340 ms
```

## 线索列表按状态分组（按状态排序，每页 50）（2.03 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true
```

```
Aggregate  (cost=604.30..604.31 rows=1 width=8) (actual time=2.019..2.020 rows=1 loops=1)
  Buffers: shared hit=75
  ->  Index Only Scan using leads_recent on leads  (cost=0.30..579.30 rows=10000 width=0) (actual time=0.012..1.339 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=75
Planning:
  Buffers: shared hit=5
Planning Time: 0.107 ms
Execution Time: 2.033 ms
```

## 线索列表按状态分组（按状态排序，每页 50）（0.32 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.280..0.293 rows=3 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.279..0.281 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.008..0.008 rows=2 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.005..0.199 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.011 rows=1 loops=1)
        Filter: ((id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.213 ms
Execution Time: 0.315 ms
```

## 看板一列：某状态的线索（每列 50）（0.07 ms）

```sql
select * from "app"."leads" where "deleted_at" is null and true and "status_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.84..125.15 rows=50 width=1169) (actual time=0.038..0.058 rows=50 loops=1)
  Buffers: shared hit=16
  ->  Incremental Sort  (cost=2.84..4080.78 rows=1667 width=1169) (actual time=0.037..0.052 rows=50 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 2  Sort Method: quicksort  Average Memory: 57kB  Peak Memory: 57kB
        Buffers: shared hit=16
        ->  Index Scan using leads_status on leads  (cost=0.42..4005.76 rows=1667 width=1169) (actual time=0.012..0.026 rows=51 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (status_id = '6fc8083e-7bfa-424e-9175-f4959de228fd'::uuid))
              Buffers: shared hit=16
Planning:
  Buffers: shared hit=5
Planning Time: 0.124 ms
Execution Time: 0.075 ms
```

## 看板一列：某状态的线索（每列 50）（0.74 ms）

```sql
select count(*) as "n" from "app"."leads" where "deleted_at" is null and true and "status_id" = $1
```

```
Aggregate  (cost=121.93..121.94 rows=1 width=8) (actual time=0.729..0.729 rows=1 loops=1)
  Buffers: shared hit=45
  ->  Index Only Scan using leads_status on leads  (cost=0.42..117.76 rows=1667 width=0) (actual time=0.011..0.464 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (status_id = '6fc8083e-7bfa-424e-9175-f4959de228fd'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=45
Planning:
  Buffers: shared hit=5
Planning Time: 0.084 ms
Execution Time: 0.741 ms
```

## 看板一列：某状态的线索（每列 50）（0.32 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.286..0.300 rows=3 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.285..0.287 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.007..0.007 rows=2 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.206 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.005..0.011 rows=1 loops=1)
        Filter: ((id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.206 ms
Execution Time: 0.320 ms
```

## 关联候选：公司按名称前 200（0.10 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "name" asc, "id" asc limit $1 offset $2
```

```
Limit  (cost=0.29..50.33 rows=200 width=499) (actual time=0.013..0.085 rows=200 loops=1)
  Buffers: shared hit=48
  ->  Index Scan using companies_by_name on companies  (cost=0.29..750.90 rows=3000 width=499) (actual time=0.012..0.066 rows=200 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=48
Planning:
  Buffers: shared hit=2
Planning Time: 0.115 ms
Execution Time: 0.105 ms
```

## 关联候选：公司按名称前 200（0.58 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.570..0.570 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.011..0.380 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.063 ms
Execution Time: 0.581 ms
```

## 关联候选：公司按名称前 200（0.32 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.286..0.303 rows=6 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.285..0.288 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.008..0.008 rows=3 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.202 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.004..0.014 rows=3 loops=1)
        Filter: ((id = ANY ('{6d2810c8-c11f-4792-ab0a-cc0c59bc482d,e666c002-1ce4-4211-a6c8-59f6f72d2c51,87d82d78-ee39-4418-8421-e1514a51dce6}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.204 ms
Execution Time: 0.324 ms
```

## 商机列表（0.03 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.42..0.66 rows=1 width=288) (actual time=0.019..0.019 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using opportunities_recent on opportunities  (cost=0.42..4649.18 rows=19975 width=288) (actual time=0.018..0.018 rows=1 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=3
Planning Time: 0.100 ms
Execution Time: 0.027 ms
```

## 商机列表（2.49 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true
```

```
Aggregate  (cost=603.80..603.81 rows=1 width=8) (actual time=2.477..2.477 rows=1 loops=1)
  Buffers: shared hit=49
  ->  Index Only Scan using opportunities_company on opportunities  (cost=0.30..553.86 rows=19975 width=0) (actual time=0.010..1.464 rows=20000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=49
Planning:
  Buffers: shared hit=3
Planning Time: 0.052 ms
Execution Time: 2.487 ms
```

## 商机列表（0.22 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.194..0.204 rows=3 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.194..0.195 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.006..0.006 rows=2 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.134 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.008 rows=1 loops=1)
        Filter: ((id = ANY ('{8d705747-83a8-42aa-a937-2cbbeee4438d}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.165 ms
Execution Time: 0.220 ms
```

## 商机列表（0.01 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1) and "deleted_at" is null
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.008..0.009 rows=1 loops=1)
  Index Cond: (id = 'b6d401a5-71f5-4889-a469-f0569893eb08'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.069 ms
Execution Time: 0.014 ms
```

## 商机按阶段筛选（0.04 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=2.37..41.87 rows=20 width=288) (actual time=0.028..0.031 rows=20 loops=1)
  Buffers: shared hit=6
  ->  Incremental Sort  (cost=2.37..3342.69 rows=1691 width=288) (actual time=0.028..0.029 rows=20 loops=1)
        Sort Key: updated_at DESC, id DESC
        Presorted Key: updated_at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 30kB  Peak Memory: 30kB
        Buffers: shared hit=6
        ->  Index Scan using opportunities_stage on opportunities  (cost=0.42..3266.59 rows=1691 width=288) (actual time=0.011..0.018 rows=21 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '8d705747-83a8-42aa-a937-2cbbeee4438d'::uuid))
              Buffers: shared hit=6
Planning:
  Buffers: shared hit=3
Planning Time: 0.103 ms
Execution Time: 0.042 ms
```

## 商机按阶段筛选（0.49 ms）

```sql
select count(*) as "n" from "app"."opportunities" where "deleted_at" is null and true and "stage_id" = $1
```

```
Aggregate  (cost=122.47..122.48 rows=1 width=8) (actual time=0.479..0.479 rows=1 loops=1)
  Buffers: shared hit=46
  ->  Index Only Scan using opportunities_stage on opportunities  (cost=0.42..118.25 rows=1691 width=0) (actual time=0.006..0.331 rows=3334 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (stage_id = '8d705747-83a8-42aa-a937-2cbbeee4438d'::uuid))
        Heap Fetches: 0
        Buffers: shared hit=46
Planning:
  Buffers: shared hit=3
Planning Time: 0.054 ms
Execution Time: 0.487 ms
```

## 商机按阶段筛选（0.19 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.170..0.179 rows=3 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.170..0.171 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.005..0.005 rows=2 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.118 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.007 rows=1 loops=1)
        Filter: ((id = ANY ('{8d705747-83a8-42aa-a937-2cbbeee4438d}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.132 ms
Execution Time: 0.193 ms
```

## 商机按阶段筛选（0.06 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) and "deleted_at" is null
```

```
Bitmap Heap Scan on companies  (cost=69.33..101.67 rows=10 width=33) (actual time=0.046..0.053 rows=20 loops=1)
  Recheck Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{b6d401a5-71f5-4889-a469-f0569893eb08,582f0508-0e35-4fa2-9579-af8463aec392,0ad90f3c-1630-422e-b97e-35d46248125b,62740067-a624-41fc-ade5-e232615dc265,37cd70d5-b68d-46e7-9997-6a5fdd504021,50a81c70-da41-493f-845b-9a87bb393284,dbe91941-cf8b-4ecc-8068-c5cef40a939a,d0f8f2a1-7610-4e5c-aa29-084e95f00f5f,a507c0be-27aa-49a6-a0d6-74cb16e3d42c,3b62da8e-dc19-4f41-9560-1d16e05dd8ea,f14364fa-a422-46c0-a5b6-c978a4bb320c,dc49d435-16f6-40b2-b104-d6904677c1c8,d153c25f-0649-431c-9c0f-7020379a90d5,8ce9a139-e8c0-4279-a0c0-cbd76fadec96,d76fa1ed-689f-448c-909c-d72a06fcf6a2,c16214a9-fe86-49bc-9c3a-0de51340b638,f380b445-cc2a-4c9c-becb-d98453dbc8e3,b7125081-e2ff-4b50-81a2-33bef2c5f09e,0583d010-6441-4b31-9d3a-bfb13be17717,d0caab7e-ed3d-4a54-9f41-954d1c718291}'::uuid[])))
  Filter: (deleted_at IS NULL)
  Heap Blocks: exact=3
  Buffers: shared hit=30
  ->  Bitmap Index Scan on companies_tenant_id_id_key  (cost=0.00..69.28 rows=10 width=0) (actual time=0.043..0.043 rows=20 loops=1)
        Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (id = ANY ('{b6d401a5-71f5-4889-a469-f0569893eb08,582f0508-0e35-4fa2-9579-af8463aec392,0ad90f3c-1630-422e-b97e-35d46248125b,62740067-a624-41fc-ade5-e232615dc265,37cd70d5-b68d-46e7-9997-6a5fdd504021,50a81c70-da41-493f-845b-9a87bb393284,dbe91941-cf8b-4ecc-8068-c5cef40a939a,d0f8f2a1-7610-4e5c-aa29-084e95f00f5f,a507c0be-27aa-49a6-a0d6-74cb16e3d42c,3b62da8e-dc19-4f41-9560-1d16e05dd8ea,f14364fa-a422-46c0-a5b6-c978a4bb320c,dc49d435-16f6-40b2-b104-d6904677c1c8,d153c25f-0649-431c-9c0f-7020379a90d5,8ce9a139-e8c0-4279-a0c0-cbd76fadec96,d76fa1ed-689f-448c-909c-d72a06fcf6a2,c16214a9-fe86-49bc-9c3a-0de51340b638,f380b445-cc2a-4c9c-becb-d98453dbc8e3,b7125081-e2ff-4b50-81a2-33bef2c5f09e,0583d010-6441-4b31-9d3a-bfb13be17717,d0caab7e-ed3d-4a54-9f41-954d1c718291}'::uuid[])))
        Buffers: shared hit=27
Planning:
  Buffers: shared hit=2
Planning Time: 0.065 ms
Execution Time: 0.059 ms
```

## 公司列表（0.02 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "updated_at" desc, "id" desc limit $1 offset $2
```

```
Limit  (cost=0.29..4.84 rows=20 width=499) (actual time=0.008..0.011 rows=20 loops=1)
  Buffers: shared hit=3
  ->  Index Scan using companies_recent on companies  (cost=0.29..682.90 rows=3000 width=499) (actual time=0.007..0.009 rows=20 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.064 ms
Execution Time: 0.019 ms
```

## 公司列表（0.41 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.398..0.398 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.006..0.261 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.044 ms
Execution Time: 0.406 ms
```

## 公司列表（0.23 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.56..32.17 rows=4 width=70) (actual time=0.197..0.214 rows=6 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=59) (actual time=0.197..0.200 rows=3 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.006..0.006 rows=3 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.135 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.68 rows=2 width=80) (actual time=0.004..0.013 rows=3 loops=1)
        Filter: ((id = ANY ('{6d2810c8-c11f-4792-ab0a-cc0c59bc482d,e666c002-1ce4-4211-a6c8-59f6f72d2c51,87d82d78-ee39-4418-8421-e1514a51dce6}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 99
        Buffers: shared hit=2
Planning Time: 0.143 ms
Execution Time: 0.229 ms
```

## 线索详情（0.01 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.008..0.008 rows=1 loops=1)
  Index Cond: (id = 'f0d1b364-8fb6-4601-b302-c70f00a0fe58'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.073 ms
Execution Time: 0.014 ms
```

## 线索详情（0.30 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.263..0.275 rows=3 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.262..0.264 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.007..0.007 rows=2 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.186 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.010 rows=1 loops=1)
        Filter: ((id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.192 ms
Execution Time: 0.296 ms
```

## 线索动态（0.02 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.009..0.009 rows=1 loops=1)
  Index Cond: (id = 'f0d1b364-8fb6-4601-b302-c70f00a0fe58'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.106 ms
Execution Time: 0.017 ms
```

## 线索动态（0.07 ms）

```sql
select "a"."id", "a"."action", "a"."actor_id", "u"."name", "a"."changes", "a"."at" from "app"."audit_log" as "a" left join "app"."users" as "u" on "u"."id" = "a"."actor_id" where "a"."object" = $1 and "a"."record_id" = $2 order by "a"."at" desc, "a"."id" desc limit $3 offset $4
```

```
Limit  (cost=22.68..22.73 rows=2 width=86) (actual time=0.038..0.039 rows=3 loops=1)
  Buffers: shared hit=15
  ->  Incremental Sort  (cost=22.68..22.73 rows=2 width=86) (actual time=0.037..0.038 rows=3 loops=1)
        Sort Key: a.at DESC, a.id DESC
        Presorted Key: a.at
        Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 25kB  Peak Memory: 25kB
        Buffers: shared hit=15
        ->  Nested Loop Left Join  (cost=0.69..22.67 rows=1 width=86) (actual time=0.021..0.031 rows=3 loops=1)
              Buffers: shared hit=15
              ->  Index Scan using audit_log_record on audit_log a  (cost=0.43..8.45 rows=1 width=75) (actual time=0.015..0.019 rows=3 loops=1)
                    Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (object = 'leads'::text) AND (record_id = 'f0d1b364-8fb6-4601-b302-c70f00a0fe58'::uuid))
                    Buffers: shared hit=6
              ->  Index Scan using users_pkey on users u  (cost=0.27..12.89 rows=1 width=27) (actual time=0.002..0.002 rows=1 loops=3)
                    Index Cond: (id = a.actor_id)
                    Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                    Buffers: shared hit=9
                    SubPlan 2
                      ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (never executed)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning:
  Buffers: shared hit=8
Planning Time: 0.304 ms
Execution Time: 0.066 ms
```

## 线索评论（0.01 ms）

```sql
select * from "app"."leads" where "id" = $1 and "deleted_at" is null and true
```

```
Index Scan using leads_pkey on leads  (cost=0.29..8.32 rows=1 width=1169) (actual time=0.007..0.007 rows=1 loops=1)
  Index Cond: (id = 'f0d1b364-8fb6-4601-b302-c70f00a0fe58'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=5
Planning Time: 0.107 ms
Execution Time: 0.015 ms
```

## 线索评论（0.03 ms）

```sql
select "m"."id", "m"."body", "m"."created_by", "u"."name", "m"."created_at", "m"."updated_at" from "app"."comments" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."created_by" where "m"."object" = $1 and "m"."record_id" = $2 and "m"."deleted_at" is null order by "m"."created_at" desc limit $3 offset $4
```

```
Limit  (cost=0.69..22.67 rows=1 width=96) (actual time=0.015..0.017 rows=1 loops=1)
  Buffers: shared hit=7
  ->  Nested Loop  (cost=0.69..22.67 rows=1 width=96) (actual time=0.015..0.016 rows=1 loops=1)
        Buffers: shared hit=7
        ->  Index Scan using comments_record on comments m  (cost=0.42..8.44 rows=1 width=85) (actual time=0.011..0.012 rows=1 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (object = 'leads'::text) AND (record_id = 'f0d1b364-8fb6-4601-b302-c70f00a0fe58'::uuid))
              Filter: (deleted_at IS NULL)
              Buffers: shared hit=4
        ->  Index Scan using users_pkey on users u  (cost=0.27..12.89 rows=1 width=27) (actual time=0.002..0.003 rows=1 loops=1)
              Index Cond: (id = m.created_by)
              Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
              Buffers: shared hit=3
              SubPlan 2
                ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (never executed)
                      Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning:
  Buffers: shared hit=8
Planning Time: 0.193 ms
Execution Time: 0.033 ms
```

## 线索按状态分组计数（看板列头）（1.42 ms）

```sql
select "status_id"::text as "value", count(*) as "count" from "app"."leads" where "deleted_at" is null and true group by "status_id"
```

```
GroupAggregate  (cost=0.42..705.51 rows=6 width=56) (actual time=0.478..1.403 rows=3 loops=1)
  Group Key: status_id
  Buffers: shared hit=111
  ->  Index Only Scan using leads_status on leads  (cost=0.42..655.42 rows=10000 width=16) (actual time=0.010..0.867 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=111
Planning:
  Buffers: shared hit=5
Planning Time: 0.070 ms
Execution Time: 1.415 ms
```

## 线索按状态分组计数（看板列头）（0.02 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3)
```

```
Seq Scan on options  (cost=0.00..4.68 rows=2 width=26) (actual time=0.006..0.011 rows=3 loops=1)
  Filter: ((id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd,8994824f-49fa-4739-9330-2708c87d0b1c,ee95c70d-e05e-4054-a942-3c6fd8640fab}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 99
  Buffers: shared hit=2
Planning Time: 0.044 ms
Execution Time: 0.017 ms
```

## 线索按状态分组计数（看板列头）（0.02 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3)
```

```
Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=27) (actual time=0.008..0.008 rows=0 loops=1)
  Recheck Cond: (id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd,8994824f-49fa-4739-9330-2708c87d0b1c,ee95c70d-e05e-4054-a942-3c6fd8640fab}'::uuid[]))
  Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
  Buffers: shared hit=4
  ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.007..0.007 rows=0 loops=1)
        Index Cond: (id = ANY ('{6fc8083e-7bfa-424e-9175-f4959de228fd,8994824f-49fa-4739-9330-2708c87d0b1c,ee95c70d-e05e-4054-a942-3c6fd8640fab}'::uuid[]))
        Buffers: shared hit=4
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (never executed)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning Time: 0.102 ms
Execution Time: 0.019 ms
```

## 线索按负责人分组计数（1.51 ms）

```sql
select "owner_id"::text as "value", count(*) as "count" from "app"."leads" where "deleted_at" is null and true group by "owner_id"
```

```
GroupAggregate  (cost=0.42..705.51 rows=6 width=56) (actual time=0.568..1.497 rows=3 loops=1)
  Group Key: owner_id
  Buffers: shared hit=111
  ->  Index Only Scan using leads_owner on leads  (cost=0.42..655.42 rows=10000 width=16) (actual time=0.010..0.913 rows=10000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=111
Planning:
  Buffers: shared hit=5
Planning Time: 0.067 ms
Execution Time: 1.508 ms
```

## 线索按负责人分组计数（0.01 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3)
```

```
Seq Scan on options  (cost=0.00..4.68 rows=2 width=26) (actual time=0.009..0.009 rows=0 loops=1)
  Filter: ((id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 102
  Buffers: shared hit=2
Planning Time: 0.044 ms
Execution Time: 0.013 ms
```

## 线索按负责人分组计数（0.23 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3)
```

```
Bitmap Heap Scan on users  (cost=8.56..27.47 rows=2 width=27) (actual time=0.210..0.213 rows=3 loops=1)
  Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
  Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
  Heap Blocks: exact=1
  Buffers: shared hit=7
  ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.56 rows=3 width=0) (actual time=0.006..0.006 rows=3 loops=1)
        Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb,bc5cbe7c-a40a-47bf-98cc-0e9a44d9bf45}'::uuid[]))
        Buffers: shared hit=2
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.155 rows=303 loops=1)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 3
          Buffers: shared hit=4
Planning Time: 0.092 ms
Execution Time: 0.225 ms
```

## 商机按阶段分组 + 金额合计（7.26 ms）

```sql
select "stage_id"::text as "value", count(*) as "count", currency as "currency", sum(amount) as "amount" from "app"."opportunities" where "deleted_at" is null and true group by "currency", "stage_id"
```

```
HashAggregate  (cost=1866.29..1866.50 rows=12 width=92) (actual time=7.233..7.235 rows=6 loops=1)
  Group Key: currency, stage_id
  Batches: 1  Memory Usage: 24kB
  Buffers: shared hit=514
  ->  Bitmap Heap Scan on opportunities  (cost=223.11..1666.54 rows=19975 width=26) (actual time=0.351..3.748 rows=20000 loops=1)
        Recheck Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Filter: (deleted_at IS NULL)
        Heap Blocks: exact=497
        Buffers: shared hit=514
        ->  Bitmap Index Scan on opportunities_creator  (cost=0.00..218.11 rows=19975 width=0) (actual time=0.302..0.303 rows=20000 loops=1)
              Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Buffers: shared hit=17
Planning:
  Buffers: shared hit=6
Planning Time: 0.106 ms
Execution Time: 7.257 ms
```

## 商机按阶段分组 + 金额合计（0.02 ms）

```sql
select "id", "label", "key" from "app"."options" where "id" in ($1, $2, $3, $4, $5, $6)
```

```
Seq Scan on options  (cost=0.00..5.06 rows=3 width=26) (actual time=0.006..0.014 rows=6 loops=1)
  Filter: ((id = ANY ('{62f05f21-a6be-41c2-8fed-98332a6242f6,878384ca-4587-46e0-8f44-46715bee507f,9ff3d519-00ef-4481-bdaa-32c55f52eab8,e0588234-d424-4d6f-9b8e-9badf5d1b430,8d705747-83a8-42aa-a937-2cbbeee4438d,41302b43-b239-4f5f-b980-7860263828c4}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 96
  Buffers: shared hit=2
Planning Time: 0.061 ms
Execution Time: 0.019 ms
```

## 商机按阶段分组 + 金额合计（0.02 ms）

```sql
select "id", "name" from "app"."users" where "id" in ($1, $2, $3, $4, $5, $6)
```

```
Bitmap Heap Scan on users  (cost=8.58..41.62 rows=3 width=27) (actual time=0.010..0.011 rows=0 loops=1)
  Recheck Cond: (id = ANY ('{62f05f21-a6be-41c2-8fed-98332a6242f6,878384ca-4587-46e0-8f44-46715bee507f,9ff3d519-00ef-4481-bdaa-32c55f52eab8,e0588234-d424-4d6f-9b8e-9badf5d1b430,8d705747-83a8-42aa-a937-2cbbeee4438d,41302b43-b239-4f5f-b980-7860263828c4}'::uuid[]))
  Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
  Buffers: shared hit=4
  ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.57 rows=6 width=0) (actual time=0.010..0.010 rows=0 loops=1)
        Index Cond: (id = ANY ('{62f05f21-a6be-41c2-8fed-98332a6242f6,878384ca-4587-46e0-8f44-46715bee507f,9ff3d519-00ef-4481-bdaa-32c55f52eab8,e0588234-d424-4d6f-9b8e-9badf5d1b430,8d705747-83a8-42aa-a937-2cbbeee4438d,41302b43-b239-4f5f-b980-7860263828c4}'::uuid[]))
        Buffers: shared hit=4
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (never executed)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
Planning Time: 0.104 ms
Execution Time: 0.023 ms
```

## 公司按名称排序（0.02 ms）

```sql
select * from "app"."companies" where "deleted_at" is null and true order by "name" asc, "id" asc limit $1 offset $2
```

```
Limit  (cost=0.29..0.54 rows=1 width=499) (actual time=0.009..0.010 rows=1 loops=1)
  Buffers: shared hit=3
  ->  Index Scan using companies_by_name on companies  (cost=0.29..750.90 rows=3000 width=499) (actual time=0.009..0.009 rows=1 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.078 ms
Execution Time: 0.017 ms
```

## 公司按名称排序（0.46 ms）

```sql
select count(*) as "n" from "app"."companies" where "deleted_at" is null and true
```

```
Aggregate  (cost=188.29..188.30 rows=1 width=8) (actual time=0.452..0.452 rows=1 loops=1)
  Buffers: shared hit=25
  ->  Index Only Scan using companies_recent on companies  (cost=0.29..180.79 rows=3000 width=0) (actual time=0.010..0.305 rows=3000 loops=1)
        Index Cond: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Heap Fetches: 0
        Buffers: shared hit=25
Planning:
  Buffers: shared hit=2
Planning Time: 0.049 ms
Execution Time: 0.461 ms
```

## 公司按名称排序（0.21 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.44 rows=2 width=70) (actual time=0.185..0.194 rows=3 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.184..0.186 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.005..0.005 rows=2 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.127 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.003..0.007 rows=1 loops=1)
        Filter: ((id = ANY ('{6d2810c8-c11f-4792-ab0a-cc0c59bc482d}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.145 ms
Execution Time: 0.209 ms
```

## 公司下的联系人（0.03 ms）

```sql
select * from "app"."contacts" where "deleted_at" is null and true and "company_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=8.32..8.33 rows=1 width=304) (actual time=0.017..0.017 rows=2 loops=1)
  Buffers: shared hit=4
  ->  Sort  (cost=8.32..8.33 rows=1 width=304) (actual time=0.016..0.017 rows=2 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 25kB
        Buffers: shared hit=4
        ->  Index Scan using contacts_company on contacts  (cost=0.29..8.31 rows=1 width=304) (actual time=0.010..0.012 rows=2 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (company_id = '5c6fbe46-6eb1-4fa6-9207-e207133dde16'::uuid))
              Buffers: shared hit=4
Planning:
  Buffers: shared hit=1
Planning Time: 0.094 ms
Execution Time: 0.027 ms
```

## 公司下的联系人（0.22 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=8.55..26.31 rows=2 width=70) (actual time=0.197..0.204 rows=2 loops=1)
  Buffers: shared hit=9
  ->  Bitmap Heap Scan on users  (cost=8.55..22.00 rows=1 width=59) (actual time=0.197..0.198 rows=2 loops=1)
        Recheck Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Heap Blocks: exact=1
        Buffers: shared hit=7
        ->  Bitmap Index Scan on users_pkey  (cost=0.00..8.54 rows=2 width=0) (actual time=0.005..0.005 rows=2 loops=1)
              Index Cond: (id = ANY ('{0a031a43-e117-4bdc-9828-2c9b446da2b8,a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
              Buffers: shared hit=2
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.137 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.30 rows=1 width=80) (actual time=0.005..0.005 rows=0 loops=1)
        Filter: ((id = ANY ('{}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 102
        Buffers: shared hit=2
Planning Time: 0.154 ms
Execution Time: 0.220 ms
```

## 公司下的联系人（0.01 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1) and "deleted_at" is null
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.009..0.009 rows=1 loops=1)
  Index Cond: (id = '5c6fbe46-6eb1-4fa6-9207-e207133dde16'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.074 ms
Execution Time: 0.015 ms
```

## 公司下的商机（0.03 ms）

```sql
select * from "app"."opportunities" where "deleted_at" is null and true and "company_id" = $1 order by "updated_at" desc, "id" desc limit $2 offset $3
```

```
Limit  (cost=15.26..15.27 rows=3 width=288) (actual time=0.021..0.023 rows=6 loops=1)
  Buffers: shared hit=8
  ->  Sort  (cost=15.26..15.27 rows=3 width=288) (actual time=0.021..0.021 rows=6 loops=1)
        Sort Key: updated_at DESC, id DESC
        Sort Method: quicksort  Memory: 26kB
        Buffers: shared hit=8
        ->  Index Scan using opportunities_company on opportunities  (cost=0.30..15.24 rows=3 width=288) (actual time=0.008..0.017 rows=6 loops=1)
              Index Cond: ((tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid) AND (company_id = '5c6fbe46-6eb1-4fa6-9207-e207133dde16'::uuid))
              Buffers: shared hit=8
Planning:
  Buffers: shared hit=3
Planning Time: 0.096 ms
Execution Time: 0.033 ms
```

## 公司下的商机（0.21 ms）

```sql

      SELECT 'u' AS kind, id, name AS label FROM app.users WHERE id = ANY($1::uuid[])
      UNION ALL
      SELECT 'o', id, coalesce(nullif(label, ''), key) FROM app.options WHERE id = ANY($2::uuid[])
```

```
Append  (cost=0.27..17.33 rows=2 width=70) (actual time=0.188..0.197 rows=2 loops=1)
  Buffers: shared hit=9
  ->  Index Scan using users_pkey on users  (cost=0.27..12.89 rows=1 width=59) (actual time=0.188..0.188 rows=1 loops=1)
        Index Cond: (id = ANY ('{a229d0d1-575f-4623-aced-ef4a0d9c84bb}'::uuid[]))
        Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
        Buffers: shared hit=7
        SubPlan 2
          ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.132 rows=303 loops=1)
                Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                Rows Removed by Filter: 3
                Buffers: shared hit=4
  ->  Seq Scan on options  (cost=0.00..4.42 rows=1 width=80) (actual time=0.004..0.008 rows=1 loops=1)
        Filter: ((id = ANY ('{9ff3d519-00ef-4481-bdaa-32c55f52eab8}'::uuid[])) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 101
        Buffers: shared hit=2
Planning Time: 0.149 ms
Execution Time: 0.212 ms
```

## 公司下的商机（0.01 ms）

```sql
select "id", "name" from "app"."companies" where "id" in ($1) and "deleted_at" is null
```

```
Index Scan using companies_pkey on companies  (cost=0.28..8.31 rows=1 width=33) (actual time=0.005..0.006 rows=1 loops=1)
  Index Cond: (id = '5c6fbe46-6eb1-4fa6-9207-e207133dde16'::uuid)
  Filter: ((deleted_at IS NULL) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Buffers: shared hit=3
Planning:
  Buffers: shared hit=2
Planning Time: 0.055 ms
Execution Time: 0.010 ms
```

## 公司下的商机（0.20 ms）

```sql
select "id", "name", "email", "username", "locale", "appearance", "is_platform_admin" from "app"."users" where "id" = $1
```

```
Index Scan using users_pkey on users  (cost=0.27..12.89 rows=1 width=101) (actual time=0.185..0.186 rows=1 loops=1)
  Index Cond: (id = 'a229d0d1-575f-4623-aced-ef4a0d9c84bb'::uuid)
  Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
  Buffers: shared hit=7
  SubPlan 2
    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.003..0.133 rows=303 loops=1)
          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 3
          Buffers: shared hit=4
Planning Time: 0.095 ms
Execution Time: 0.197 ms
```

## 公司下的商机（0.01 ms）

```sql
select "id", "no", "name", "default_locale", "time_zone", "currency", "approvals_enabled" from "app"."tenants"
```

```
Seq Scan on tenants  (cost=0.00..1.04 rows=1 width=77) (actual time=0.003..0.004 rows=1 loops=1)
  Filter: (id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
  Rows Removed by Filter: 1
  Buffers: shared hit=1
Planning Time: 0.032 ms
Execution Time: 0.008 ms
```

## 公司下的商机（0.01 ms）

```sql
select "id", "key", "name" from "app"."roles" where "id" = $1
```

```
Seq Scan on roles  (cost=0.00..1.15 rows=1 width=30) (actual time=0.004..0.005 rows=1 loops=1)
  Filter: ((id = '7e83b6a7-abff-44f0-8807-c53d1095687a'::uuid) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
  Rows Removed by Filter: 5
  Buffers: shared hit=1
Planning Time: 0.034 ms
Execution Time: 0.008 ms
```

## 成员列表第 1 页（加入时间倒序）（0.99 ms）

```sql
select "u"."id" as "userId", "u"."name", "u"."email", "u"."username", "m"."role_id" as "roleId", "r"."key" as "roleKey", "r"."name" as "roleName", "m"."status", "m"."created_at" as "joinedAt" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" inner join "app"."roles" as "r" on "r"."id" = "m"."role_id" order by "m"."created_at" asc, "u"."id" limit $1 offset $2
```

```
Limit  (cost=101.57..101.59 rows=6 width=108) (actual time=0.967..0.970 rows=20 loops=1)
  Buffers: shared hit=918
  ->  Sort  (cost=101.57..101.59 rows=6 width=108) (actual time=0.966..0.968 rows=20 loops=1)
        Sort Key: m.created_at, u.id
        Sort Method: top-N heapsort  Memory: 32kB
        Buffers: shared hit=918
        ->  Nested Loop  (cost=0.27..101.50 rows=6 width=108) (actual time=0.190..0.842 rows=303 loops=1)
              Join Filter: (m.role_id = r.id)
              Rows Removed by Join Filter: 303
              Buffers: shared hit=918
              ->  Nested Loop  (cost=0.27..100.08 rows=6 width=94) (actual time=0.186..0.739 rows=303 loops=1)
                    Buffers: shared hit=917
                    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=47) (actual time=0.003..0.131 rows=303 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=4
                    ->  Index Scan using users_pkey on users u  (cost=0.27..7.89 rows=1 width=63) (actual time=0.002..0.002 rows=1 loops=303)
                          Index Cond: (id = m.user_id)
                          Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                          Buffers: shared hit=913
                          SubPlan 2
                            ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.129 rows=303 loops=1)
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
Planning Time: 0.284 ms
Execution Time: 0.995 ms
```

## 成员列表第 1 页（加入时间倒序）（0.15 ms）

```sql
select count(*) as "n" from "app"."memberships" as "m"
```

```
Aggregate  (cost=4.57..4.58 rows=1 width=8) (actual time=0.144..0.144 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=0) (actual time=0.004..0.128 rows=303 loops=1)
        Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
        Rows Removed by Filter: 3
        Buffers: shared hit=4
Planning Time: 0.039 ms
Execution Time: 0.151 ms
```

## 成员列表按状态筛选（0.84 ms）

```sql
select "u"."id" as "userId", "u"."name", "u"."email", "u"."username", "m"."role_id" as "roleId", "r"."key" as "roleKey", "r"."name" as "roleName", "m"."status", "m"."created_at" as "joinedAt" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" inner join "app"."roles" as "r" on "r"."id" = "m"."role_id" where "m"."status" = $1 order by "m"."created_at" asc, "u"."id" limit $2 offset $3
```

```
Limit  (cost=101.63..101.65 rows=6 width=108) (actual time=0.812..0.815 rows=20 loops=1)
  Buffers: shared hit=819
  ->  Sort  (cost=101.63..101.65 rows=6 width=108) (actual time=0.811..0.813 rows=20 loops=1)
        Sort Key: m.created_at, u.id
        Sort Method: top-N heapsort  Memory: 32kB
        Buffers: shared hit=819
        ->  Nested Loop  (cost=0.27..101.56 rows=6 width=108) (actual time=0.180..0.729 rows=270 loops=1)
              Join Filter: (m.role_id = r.id)
              Rows Removed by Join Filter: 270
              Buffers: shared hit=819
              ->  Nested Loop  (cost=0.27..100.14 rows=6 width=94) (actual time=0.176..0.643 rows=270 loops=1)
                    Buffers: shared hit=818
                    ->  Seq Scan on memberships m  (cost=0.00..4.60 rows=12 width=47) (actual time=0.003..0.121 rows=270 loops=1)
                          Filter: ((status = 'active'::text) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
                          Rows Removed by Filter: 36
                          Buffers: shared hit=4
                    ->  Index Scan using users_pkey on users u  (cost=0.27..7.89 rows=1 width=63) (actual time=0.002..0.002 rows=1 loops=270)
                          Index Cond: (id = m.user_id)
                          Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                          Buffers: shared hit=814
                          SubPlan 2
                            ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.121 rows=303 loops=1)
                                  Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                                  Rows Removed by Filter: 3
                                  Buffers: shared hit=4
              ->  Materialize  (cost=0.00..1.15 rows=3 width=30) (actual time=0.000..0.000 rows=2 loops=270)
                    Buffers: shared hit=1
                    ->  Seq Scan on roles r  (cost=0.00..1.14 rows=3 width=30) (actual time=0.002..0.003 rows=3 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Buffers: shared hit=1
Planning:
  Buffers: shared hit=20
Planning Time: 0.259 ms
Execution Time: 0.836 ms
```

## 成员列表按状态筛选（0.13 ms）

```sql
select count(*) as "n" from "app"."memberships" as "m" where "m"."status" = $1
```

```
Aggregate  (cost=4.63..4.64 rows=1 width=8) (actual time=0.128..0.128 rows=1 loops=1)
  Buffers: shared hit=4
  ->  Seq Scan on memberships m  (cost=0.00..4.60 rows=12 width=0) (actual time=0.003..0.115 rows=270 loops=1)
        Filter: ((status = 'active'::text) AND (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid))
        Rows Removed by Filter: 36
        Buffers: shared hit=4
Planning Time: 0.037 ms
Execution Time: 0.134 ms
```

## 成员列表按姓名排序 + 搜索（1.63 ms）

```sql
select "u"."id" as "userId", "u"."name", "u"."email", "u"."username", "m"."role_id" as "roleId", "r"."key" as "roleKey", "r"."name" as "roleName", "m"."status", "m"."created_at" as "joinedAt" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" inner join "app"."roles" as "r" on "r"."id" = "m"."role_id" where ("u"."name" ilike $1 or "u"."email" ilike $2 or "u"."username" ilike $3) order by "u"."name" asc, "u"."id" limit $4 offset $5
```

```
Limit  (cost=100.85..100.85 rows=1 width=108) (actual time=1.594..1.598 rows=20 loops=1)
  Buffers: shared hit=1217
  ->  Sort  (cost=100.85..100.85 rows=1 width=108) (actual time=1.594..1.596 rows=20 loops=1)
        Sort Key: u.name, u.id
        Sort Method: top-N heapsort  Memory: 31kB
        Buffers: shared hit=1217
        ->  Nested Loop  (cost=0.28..100.84 rows=1 width=108) (actual time=0.206..1.506 rows=300 loops=1)
              Join Filter: (m.role_id = r.id)
              Rows Removed by Join Filter: 300
              Buffers: shared hit=1217
              ->  Nested Loop  (cost=0.28..99.67 rows=1 width=94) (actual time=0.203..1.082 rows=300 loops=1)
                    Buffers: shared hit=917
                    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=47) (actual time=0.003..0.132 rows=303 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=4
                    ->  Memoize  (cost=0.28..7.91 rows=1 width=63) (actual time=0.003..0.003 rows=1 loops=303)
                          Cache Key: m.user_id
                          Cache Mode: logical
                          Hits: 0  Misses: 303  Evictions: 0  Overflows: 0  Memory Usage: 51kB
                          Buffers: shared hit=913
                          ->  Index Scan using users_pkey on users u  (cost=0.27..7.90 rows=1 width=63) (actual time=0.002..0.002 rows=1 loops=303)
                                Index Cond: (id = m.user_id)
                                Filter: (((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))) AND ((name ~~* '%成员%'::text) OR (email ~~* '%成员%'::citext) OR (username ~~* '%成员%'::citext)))
                                Rows Removed by Filter: 0
                                Buffers: shared hit=913
                                SubPlan 2
                                  ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.124 rows=303 loops=1)
                                        Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                                        Rows Removed by Filter: 3
                                        Buffers: shared hit=4
              ->  Seq Scan on roles r  (cost=0.00..1.14 rows=3 width=30) (actual time=0.001..0.001 rows=2 loops=300)
                    Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                    Buffers: shared hit=300
Planning:
  Buffers: shared hit=20
Planning Time: 0.258 ms
Execution Time: 1.633 ms
```

## 成员列表按姓名排序 + 搜索（1.01 ms）

```sql
select count(*) as "n" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" where ("u"."name" ilike $1 or "u"."email" ilike $2 or "u"."username" ilike $3)
```

```
Aggregate  (cost=99.67..99.68 rows=1 width=8) (actual time=0.975..0.976 rows=1 loops=1)
  Buffers: shared hit=917
  ->  Nested Loop  (cost=0.28..99.67 rows=1 width=0) (actual time=0.209..0.957 rows=300 loops=1)
        Buffers: shared hit=917
        ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=16) (actual time=0.004..0.137 rows=303 loops=1)
              Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
              Rows Removed by Filter: 3
              Buffers: shared hit=4
        ->  Memoize  (cost=0.28..7.91 rows=1 width=16) (actual time=0.003..0.003 rows=1 loops=303)
              Cache Key: m.user_id
              Cache Mode: logical
              Hits: 0  Misses: 303  Evictions: 0  Overflows: 0  Memory Usage: 38kB
              Buffers: shared hit=913
              ->  Index Scan using users_pkey on users u  (cost=0.27..7.90 rows=1 width=16) (actual time=0.002..0.002 rows=1 loops=303)
                    Index Cond: (id = m.user_id)
                    Filter: (((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1))) AND ((name ~~* '%成员%'::text) OR (email ~~* '%成员%'::citext) OR (username ~~* '%成员%'::citext)))
                    Rows Removed by Filter: 0
                    Buffers: shared hit=913
                    SubPlan 2
                      ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.132 rows=303 loops=1)
                            Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                            Rows Removed by Filter: 3
                            Buffers: shared hit=4
Planning:
  Buffers: shared hit=16
Planning Time: 0.234 ms
Execution Time: 1.006 ms
```

## 成员列表末页（1.17 ms）

```sql
select "u"."id" as "userId", "u"."name", "u"."email", "u"."username", "m"."role_id" as "roleId", "r"."key" as "roleKey", "r"."name" as "roleName", "m"."status", "m"."created_at" as "joinedAt" from "app"."memberships" as "m" inner join "app"."users" as "u" on "u"."id" = "m"."user_id" inner join "app"."roles" as "r" on "r"."id" = "m"."role_id" order by "m"."created_at" asc, "u"."id" limit $1 offset $2
```

```
Limit  (cost=101.59..101.59 rows=1 width=108) (actual time=1.136..1.137 rows=3 loops=1)
  Buffers: shared hit=918
  ->  Sort  (cost=101.57..101.59 rows=6 width=108) (actual time=1.112..1.126 rows=303 loops=1)
        Sort Key: m.created_at, u.id
        Sort Method: quicksort  Memory: 101kB
        Buffers: shared hit=918
        ->  Nested Loop  (cost=0.27..101.50 rows=6 width=108) (actual time=0.218..0.913 rows=303 loops=1)
              Join Filter: (m.role_id = r.id)
              Rows Removed by Join Filter: 303
              Buffers: shared hit=918
              ->  Nested Loop  (cost=0.27..100.08 rows=6 width=94) (actual time=0.212..0.805 rows=303 loops=1)
                    Buffers: shared hit=917
                    ->  Seq Scan on memberships m  (cost=0.00..4.54 rows=12 width=47) (actual time=0.006..0.142 rows=303 loops=1)
                          Filter: (tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)
                          Rows Removed by Filter: 3
                          Buffers: shared hit=4
                    ->  Index Scan using users_pkey on users u  (cost=0.27..7.89 rows=1 width=63) (actual time=0.002..0.002 rows=1 loops=303)
                          Index Cond: (id = m.user_id)
                          Filter: ((id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid) OR (ANY (id = (hashed SubPlan 2).col1)))
                          Buffers: shared hit=913
                          SubPlan 2
                            ->  Seq Scan on memberships m_1  (cost=0.00..4.54 rows=12 width=16) (actual time=0.002..0.134 rows=303 loops=1)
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
Planning Time: 0.330 ms
Execution Time: 1.165 ms
```

## 平台公司列表第 1 页（特权函数内部，4.55 ms）

```
duration: 0.008 ms  plan:
Query Text: SELECT set_config('app.user_id', $1, true)
Query Parameters: $1 = '1c9fb0b1-2cf9-43e9-b109-d52f823af6d3'
Result  (cost=0.00..0.01 rows=1 width=32) (actual time=0.006..0.006 rows=1 loops=1)

duration: 0.127 ms  plan:
Query Text: NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false)
Result  (cost=5.79..5.80 rows=1 width=1) (actual time=0.125..0.126 rows=1 loops=1)
  Buffers: shared hit=5
  InitPlan 1
    ->  Seq Scan on users u  (cost=0.00..5.79 rows=1 width=1) (actual time=0.006..0.124 rows=1 loops=1)
          Filter: (id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 306
          Buffers: shared hit=5

duration: 0.336 ms  plan:
Query Text: SELECT app.require_platform_admin()
Result  (cost=0.00..0.26 rows=1 width=4) (actual time=0.334..0.334 rows=1 loops=1)
  Buffers: shared hit=41

duration: 0.848 ms  plan:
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
Sort  (cost=107.80..107.85 rows=20 width=260) (actual time=0.837..0.844 rows=20 loops=1)
  Sort Key: p.no
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=74
  CTE page
    ->  Limit  (cost=0.28..1.23 rows=20 width=107) (actual time=0.013..0.017 rows=20 loops=1)
          Buffers: shared hit=3
          ->  Index Scan using tenants_no_key on tenants x  (cost=0.28..142.31 rows=3002 width=107) (actual time=0.011..0.015 rows=20 loops=1)
                Buffers: shared hit=3
  InitPlan 2
    ->  Aggregate  (cost=87.52..87.54 rows=1 width=4) (actual time=0.414..0.415 rows=1 loops=1)
          Buffers: shared hit=50
          ->  Seq Scan on tenants x_1  (cost=0.00..80.02 rows=3002 width=0) (actual time=0.002..0.243 rows=3002 loops=1)
                Buffers: shared hit=50
  ->  Hash Left Join  (cost=18.01..18.60 rows=20 width=260) (actual time=0.803..0.820 rows=20 loops=1)
        Hash Cond: (p.id = pa.tenant_id)
        Buffers: shared hit=74
        ->  Hash Left Join  (cost=16.55..17.08 rows=20 width=224) (actual time=0.362..0.375 rows=20 loops=1)
              Hash Cond: (p.id = fa.tenant_id)
              Buffers: shared hit=24
              ->  Hash Left Join  (cost=5.68..6.14 rows=20 width=192) (actual time=0.169..0.177 rows=20 loops=1)
                    Hash Cond: (p.id = mc.tenant_id)
                    Buffers: shared hit=7
                    ->  CTE Scan on page p  (cost=0.00..0.40 rows=20 width=188) (actual time=0.014..0.016 rows=20 loops=1)
                          Buffers: shared hit=3
                    ->  Hash  (cost=5.58..5.58 rows=8 width=20) (actual time=0.140..0.142 rows=2 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 9kB
                          Buffers: shared hit=4
                          ->  Subquery Scan on mc  (cost=5.40..5.58 rows=8 width=20) (actual time=0.137..0.139 rows=2 loops=1)
                                Buffers: shared hit=4
                                ->  HashAggregate  (cost=5.40..5.50 rows=8 width=20) (actual time=0.137..0.138 rows=2 loops=1)
                                      Group Key: m.tenant_id
                                      Batches: 1  Memory Usage: 24kB
                                      Buffers: shared hit=4
                                      ->  Hash Semi Join  (cost=0.65..5.28 rows=24 width=16) (actual time=0.038..0.106 rows=273 loops=1)
                                            Hash Cond: (m.tenant_id = page.id)
                                            Buffers: shared hit=4
                                            ->  Seq Scan on memberships m  (cost=0.00..4.30 rows=24 width=16) (actual time=0.007..0.042 rows=273 loops=1)
                                                  Filter: (status = 'active'::text)
                                                  Rows Removed by Filter: 33
                                                  Buffers: shared hit=4
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.016..0.016 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page  (cost=0.00..0.40 rows=20 width=16) (actual time=0.002..0.009 rows=20 loops=1)
              ->  Hash  (cost=10.77..10.77 rows=8 width=48) (actual time=0.179..0.181 rows=2 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                    Buffers: shared hit=17
                    ->  Subquery Scan on fa  (cost=10.65..10.77 rows=8 width=48) (actual time=0.175..0.178 rows=2 loops=1)
                          Buffers: shared hit=17
                          ->  Unique  (cost=10.65..10.69 rows=8 width=56) (actual time=0.175..0.178 rows=2 loops=1)
                                Buffers: shared hit=17
                                ->  Sort  (cost=10.65..10.67 rows=8 width=56) (actual time=0.175..0.176 rows=2 loops=1)
                                      Sort Key: m_1.tenant_id, m_1.created_at
                                      Sort Method: quicksort  Memory: 25kB
                                      Buffers: shared hit=17
                                      ->  Hash Join  (cost=4.97..10.53 rows=8 width=56) (actual time=0.122..0.165 rows=2 loops=1)
                                            Hash Cond: (u.id = m_1.user_id)
                                            Buffers: shared hit=17
                                            ->  Seq Scan on users u  (cost=0.00..5.35 rows=35 width=41) (actual time=0.004..0.025 rows=307 loops=1)
                                                  Buffers: shared hit=5
                                            ->  Hash  (cost=4.87..4.87 rows=8 width=40) (actual time=0.105..0.106 rows=2 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  Buffers: shared hit=12
                                                  ->  Nested Loop  (cost=1.04..4.87 rows=8 width=40) (actual time=0.053..0.103 rows=2 loops=1)
                                                        Join Filter: ((m_1.tenant_id = r.tenant_id) AND (r.id = m_1.role_id))
                                                        Rows Removed by Join Filter: 304
                                                        Buffers: shared hit=12
                                                        ->  Hash Join  (cost=0.90..2.00 rows=2 width=48) (actual time=0.037..0.039 rows=2 loops=1)
                                                              Hash Cond: (r.tenant_id = page_1.id)
                                                              Buffers: shared hit=1
                                                              ->  Seq Scan on roles r  (cost=0.00..1.07 rows=2 width=32) (actual time=0.007..0.008 rows=2 loops=1)
                                                                    Filter: (key = 'admin'::text)
                                                                    Rows Removed by Filter: 4
                                                                    Buffers: shared hit=1
                                                              ->  Hash  (cost=0.65..0.65 rows=20 width=16) (actual time=0.018..0.018 rows=20 loops=1)
                                                                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                                    ->  HashAggregate  (cost=0.45..0.65 rows=20 width=16) (actual time=0.009..0.011 rows=20 loops=1)
                                                                          Group Key: page_1.id
                                                                          Batches: 1  Memory Usage: 24kB
                                                                          ->  CTE Scan on page page_1  (cost=0.00..0.40 rows=20 width=16) (actual time=0.000..0.003 rows=20 loops=1)
                                                        ->  Index Scan using memberships_tenant_status on memberships m_1  (cost=0.14..1.39 rows=3 width=56) (actual time=0.008..0.021 rows=153 loops=2)
                                                              Index Cond: (tenant_id = page_1.id)
                                                              Buffers: shared hit=11
        ->  Hash  (cost=1.44..1.44 rows=1 width=48) (actual time=0.011..0.013 rows=0 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 8kB
              ->  Subquery Scan on pa  (cost=1.43..1.44 rows=1 width=48) (actual time=0.011..0.013 rows=0 loops=1)
                    ->  Unique  (cost=1.43..1.43 rows=1 width=56) (actual time=0.011..0.012 rows=0 loops=1)
                          ->  Sort  (cost=1.43..1.43 rows=1 width=56) (actual time=0.011..0.012 rows=0 loops=1)
                                Sort Key: i.tenant_id, i.created_at DESC
                                Sort Method: quicksort  Memory: 25kB
                                ->  Nested Loop  (cost=0.13..1.42 rows=1 width=56) (actual time=0.002..0.003 rows=0 loops=1)
                                      Join Filter: ((r_1.tenant_id = i.tenant_id) AND (r_1.id = i.role_id))
                                      ->  Nested Loop Semi Join  (cost=0.00..0.65 rows=1 width=88) (actual time=0.002..0.003 rows=0 loops=1)
                                            Join Filter: (i.tenant_id = page_2.id)
                                            ->  Seq Scan on invitations i  (cost=0.00..0.00 rows=1 width=72) (actual time=0.002..0.002 rows=0 loops=1)
                                                  Filter: ((accepted_at IS NULL) AND (revoked_at IS NULL))
                                            ->  CTE Scan on page page_2  (cost=0.00..0.40 rows=20 width=16) (never executed)
                                      ->  Index Scan using roles_tenant_id_key_key on roles r_1  (cost=0.13..0.75 rows=1 width=32) (never executed)
                                            Index Cond: ((tenant_id = page_2.id) AND (key = 'admin'::text))

duration: 4.547 ms  plan:
Query Text: SELECT * FROM app.platform_list_tenants(NULL, NULL, 20, 0)
Function Scan on platform_list_tenants  (cost=0.25..10.25 rows=1000 width=260) (actual time=4.527..4.528 rows=20 loops=1)
  Buffers: shared hit=830
```

## 平台公司列表按名称搜索（特权函数内部，3.89 ms）

```
duration: 0.006 ms  plan:
Query Text: SELECT set_config('app.user_id', $1, true)
Query Parameters: $1 = '1c9fb0b1-2cf9-43e9-b109-d52f823af6d3'
Result  (cost=0.00..0.01 rows=1 width=32) (actual time=0.004..0.004 rows=1 loops=1)

duration: 0.181 ms  plan:
Query Text: NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false)
Result  (cost=5.79..5.80 rows=1 width=1) (actual time=0.180..0.180 rows=1 loops=1)
  Buffers: shared hit=5
  InitPlan 1
    ->  Seq Scan on users u  (cost=0.00..5.79 rows=1 width=1) (actual time=0.015..0.178 rows=1 loops=1)
          Filter: (id = (NULLIF(current_setting('app.user_id'::text, true), ''::text))::uuid)
          Rows Removed by Filter: 306
          Buffers: shared hit=5

duration: 0.267 ms  plan:
Query Text: SELECT app.require_platform_admin()
Result  (cost=0.00..0.26 rows=1 width=4) (actual time=0.253..0.253 rows=1 loops=1)
  Buffers: shared hit=5

duration: 1.763 ms  plan:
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
Sort  (cost=187.56..187.61 rows=20 width=260) (actual time=1.753..1.760 rows=20 loops=1)
  Sort Key: p.no
  Sort Method: quicksort  Memory: 27kB
  Buffers: shared hit=174
  CTE page
    ->  Limit  (cost=0.28..1.97 rows=20 width=107) (actual time=0.244..0.254 rows=20 loops=1)
          Buffers: shared hit=68
          ->  Index Scan using tenants_no_key on tenants x  (cost=0.28..253.33 rows=3002 width=107) (actual time=0.243..0.251 rows=20 loops=1)
                Filter: ((name ~~* '%Perf%'::text) OR ((no)::text = 'Perf'::text))
                Rows Removed by Filter: 2
                Buffers: shared hit=68
  InitPlan 2
    ->  Aggregate  (cost=166.54..166.56 rows=1 width=4) (actual time=1.328..1.329 rows=1 loops=1)
          Buffers: shared hit=99
          ->  Seq Scan on tenants x_1  (cost=0.00..159.04 rows=3002 width=0) (actual time=0.024..1.185 rows=3000 loops=1)
                Filter: ((name ~~* '%Perf%'::text) OR ((no)::text = 'Perf'::text))
                Rows Removed by Filter: 2
                Buffers: shared hit=99
  ->  Hash Left Join  (cost=18.01..18.60 rows=20 width=260) (actual time=1.729..1.743 rows=20 loops=1)
        Hash Cond: (p.id = pa.tenant_id)
        Buffers: shared hit=174
        ->  Hash Left Join  (cost=16.55..17.08 rows=20 width=224) (actual time=0.385..0.396 rows=20 loops=1)
              Hash Cond: (p.id = fa.tenant_id)
              Buffers: shared hit=75
              ->  Hash Left Join  (cost=5.68..6.14 rows=20 width=192) (actual time=0.336..0.343 rows=20 loops=1)
                    Hash Cond: (p.id = mc.tenant_id)
                    Buffers: shared hit=72
                    ->  CTE Scan on page p  (cost=0.00..0.40 rows=20 width=188) (actual time=0.247..0.248 rows=20 loops=1)
                          Buffers: shared hit=68
                    ->  Hash  (cost=5.58..5.58 rows=8 width=20) (actual time=0.080..0.081 rows=0 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 8kB
                          Buffers: shared hit=4
                          ->  Subquery Scan on mc  (cost=5.40..5.58 rows=8 width=20) (actual time=0.079..0.080 rows=0 loops=1)
                                Buffers: shared hit=4
                                ->  HashAggregate  (cost=5.40..5.50 rows=8 width=20) (actual time=0.079..0.080 rows=0 loops=1)
                                      Group Key: m.tenant_id
                                      Batches: 1  Memory Usage: 24kB
                                      Buffers: shared hit=4
                                      ->  Hash Semi Join  (cost=0.65..5.28 rows=24 width=16) (actual time=0.077..0.078 rows=0 loops=1)
                                            Hash Cond: (m.tenant_id = page.id)
                                            Buffers: shared hit=4
                                            ->  Seq Scan on memberships m  (cost=0.00..4.30 rows=24 width=16) (actual time=0.008..0.036 rows=273 loops=1)
                                                  Filter: (status = 'active'::text)
                                                  Rows Removed by Filter: 33
                                                  Buffers: shared hit=4
                                            ->  Hash  (cost=0.40..0.40 rows=20 width=16) (actual time=0.017..0.017 rows=20 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                  ->  CTE Scan on page  (cost=0.00..0.40 rows=20 width=16) (actual time=0.001..0.013 rows=20 loops=1)
              ->  Hash  (cost=10.77..10.77 rows=8 width=48) (actual time=0.040..0.041 rows=0 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 8kB
                    Buffers: shared hit=3
                    ->  Subquery Scan on fa  (cost=10.65..10.77 rows=8 width=48) (actual time=0.039..0.041 rows=0 loops=1)
                          Buffers: shared hit=3
                          ->  Unique  (cost=10.65..10.69 rows=8 width=56) (actual time=0.039..0.041 rows=0 loops=1)
                                Buffers: shared hit=3
                                ->  Sort  (cost=10.65..10.67 rows=8 width=56) (actual time=0.039..0.040 rows=0 loops=1)
                                      Sort Key: m_1.tenant_id, m_1.created_at
                                      Sort Method: quicksort  Memory: 25kB
                                      Buffers: shared hit=3
                                      ->  Hash Join  (cost=4.97..10.53 rows=8 width=56) (actual time=0.035..0.036 rows=0 loops=1)
                                            Hash Cond: (u.id = m_1.user_id)
                                            Buffers: shared hit=3
                                            ->  Seq Scan on users u  (cost=0.00..5.35 rows=35 width=41) (actual time=0.003..0.003 rows=1 loops=1)
                                                  Buffers: shared hit=2
                                            ->  Hash  (cost=4.87..4.87 rows=8 width=40) (actual time=0.025..0.026 rows=0 loops=1)
                                                  Buckets: 1024  Batches: 1  Memory Usage: 8kB
                                                  Buffers: shared hit=1
                                                  ->  Nested Loop  (cost=1.04..4.87 rows=8 width=40) (actual time=0.025..0.026 rows=0 loops=1)
                                                        Join Filter: ((m_1.tenant_id = r.tenant_id) AND (r.id = m_1.role_id))
                                                        Buffers: shared hit=1
                                                        ->  Hash Join  (cost=0.90..2.00 rows=2 width=48) (actual time=0.025..0.026 rows=0 loops=1)
                                                              Hash Cond: (r.tenant_id = page_1.id)
                                                              Buffers: shared hit=1
                                                              ->  Seq Scan on roles r  (cost=0.00..1.07 rows=2 width=32) (actual time=0.002..0.003 rows=2 loops=1)
                                                                    Filter: (key = 'admin'::text)
                                                                    Rows Removed by Filter: 4
                                                                    Buffers: shared hit=1
                                                              ->  Hash  (cost=0.65..0.65 rows=20 width=16) (actual time=0.013..0.014 rows=20 loops=1)
                                                                    Buckets: 1024  Batches: 1  Memory Usage: 9kB
                                                                    ->  HashAggregate  (cost=0.45..0.65 rows=20 width=16) (actual time=0.008..0.010 rows=20 loops=1)
                                                                          Group Key: page_1.id
                                                                          Batches: 1  Memory Usage: 24kB
                                                                          ->  CTE Scan on page page_1  (cost=0.00..0.40 rows=20 width=16) (actual time=0.000..0.002 rows=20 loops=1)
                                                        ->  Index Scan using memberships_tenant_status on memberships m_1  (cost=0.14..1.39 rows=3 width=56) (never executed)
                                                              Index Cond: (tenant_id = page_1.id)
        ->  Hash  (cost=1.44..1.44 rows=1 width=48) (actual time=0.007..0.008 rows=0 loops=1)
              Buckets: 1024  Batches: 1  Memory Usage: 8kB
              ->  Subquery Scan on pa  (cost=1.43..1.44 rows=1 width=48) (actual time=0.006..0.007 rows=0 loops=1)
                    ->  Unique  (cost=1.43..1.43 rows=1 width=56) (actual time=0.006..0.007 rows=0 loops=1)
                          ->  Sort  (cost=1.43..1.43 rows=1 width=56) (actual time=0.006..0.007 rows=0 loops=1)
                                Sort Key: i.tenant_id, i.created_at DESC
                                Sort Method: quicksort  Memory: 25kB
                                ->  Nested Loop  (cost=0.13..1.42 rows=1 width=56) (actual time=0.001..0.002 rows=0 loops=1)
                                      Join Filter: ((r_1.tenant_id = i.tenant_id) AND (r_1.id = i.role_id))
                                      ->  Nested Loop Semi Join  (cost=0.00..0.65 rows=1 width=88) (actual time=0.001..0.001 rows=0 loops=1)
                                            Join Filter: (i.tenant_id = page_2.id)
                                            ->  Seq Scan on invitations i  (cost=0.00..0.00 rows=1 width=72) (actual time=0.001..0.001 rows=0 loops=1)
                                                  Filter: ((accepted_at IS NULL) AND (revoked_at IS NULL))
                                            ->  CTE Scan on page page_2  (cost=0.00..0.40 rows=20 width=16) (never executed)
                                      ->  Index Scan using roles_tenant_id_key_key on roles r_1  (cost=0.13..0.75 rows=1 width=32) (never executed)
                                            Index Cond: ((tenant_id = page_2.id) AND (key = 'admin'::text))

duration: 3.894 ms  plan:
Query Text: SELECT * FROM app.platform_list_tenants('Perf', NULL, 20, 0)
Function Scan on platform_list_tenants  (cost=0.25..10.25 rows=1000 width=260) (actual time=3.876..3.877 rows=20 loops=1)
  Buffers: shared hit=338
```

**通过**：75 条查询，没有大表顺序扫描，全部低于 200ms。
