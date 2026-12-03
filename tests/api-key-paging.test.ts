import { expect, it } from "vitest";
import { admin, as, fixtures, j } from "./helpers.ts";

type KeyPage = { data: { id: string; expiresAt: string | null }[]; meta: { page: number; pageSize: number; total: number } };

it("个人密钥列表分页只含本人本公司未吊销的密钥，同时间按 ID 排序", async () => {
  const f = await fixtures();
  const a = f.tenants.a;
  const b = f.tenants.b;
  const owner = a.users["sales-representative"].id;
  const peer = a.users["sales-manager"].id;
  const issued = await admin(async (c) => {
    const { rows } = await c.query<{ id: string; seq: number }>(
      `INSERT INTO app.api_keys (tenant_id, user_id, id, name, token_hash, last4, created_at, expires_at, revoked_at)
       SELECT $1, $2, ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
              '分页测试', 'page-test-' || n, '0000', '2026-01-01',
              CASE WHEN n = 22 THEN '2000-01-01'::timestamptz END,
              CASE WHEN n = 23 THEN '2000-01-01'::timestamptz END
       FROM generate_series(1,23) n RETURNING id, right(id::text,2)::int AS seq`,
      [a.id, owner],
    );
    await c.query(
      `INSERT INTO app.api_keys (tenant_id, user_id, name, token_hash, last4)
       VALUES ($1, $2, '同公司其他用户', 'page-test-peer', '0000'),
              ($3, $4, '另一公司', 'page-test-other-tenant', '0000')`,
      [a.id, peer, b.id, b.users["sales-representative"].id],
    );
    return rows.filter((r) => r.seq !== 23).sort((x, y) => y.seq - x.seq);
  });
  const user = await as("a", "sales-representative");
  const path = "/v1/me/api-keys";
  const first = await j<KeyPage>(await user.get(path));
  expect(first.meta).toEqual({ page: 1, pageSize: 20, total: 22 });
  expect(first.data.map((key) => key.id)).toEqual(issued.slice(0, 20).map((r) => r.id));
  expect(first.data[0]?.expiresAt).not.toBeNull();
  expect(first.data[0]).toEqual({
    id: issued[0]?.id,
    name: "分页测试",
    last4: "0000",
    createdAt: expect.any(String),
    lastUsedAt: null,
    expiresAt: expect.any(String),
  });
  const second = await j<KeyPage>(await user.get(path + "?page=2"));
  expect(second.data.map((key) => key.id)).toEqual(issued.slice(20).map((r) => r.id));
  expect(second.meta).toEqual({ page: 2, pageSize: 20, total: 22 });
  const empty = await j<KeyPage>(await user.get(path + "?page=3"));
  expect(empty).toEqual({ data: [], meta: { page: 3, pageSize: 20, total: 22 } });
  for (const query of ["page=0", "page=1000001", "pageSize=201"]) expect((await user.get(path + "?" + query)).status).toBe(400);
});
