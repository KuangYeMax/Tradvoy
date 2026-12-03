import { expect, it } from "vitest";
import { as, fixtures, j, login } from "./helpers.ts";

type Page = { data: unknown[]; meta: { page: number; pageSize: number; total: number } };

it("成员超出末页仍保留过滤后的总数", async () => {
  const f = await fixtures();
  const boss = await as("a", "admin");
  const filter = `pageSize=1&status=active&q=${encodeURIComponent(f.tenants.a.users["sales-manager"].email)}`;
  const first = await j<Page>(await boss.get(`/v1/members?${filter}`));
  expect(first.data).toHaveLength(1);
  expect(first.meta.total).toBe(1);
  const beyond = await j<Page>(await boss.get(`/v1/members?${filter}&page=2`));
  expect(beyond).toEqual({ data: [], meta: { page: 2, pageSize: 1, total: 1 } });
  const other = await j<Page>(await (await as("b", "admin")).get(`/v1/members?${filter}&page=2`));
  expect(other).toEqual({ data: [], meta: { page: 2, pageSize: 1, total: 0 } });
});

it("平台公司超出末页仍保留过滤总数，不返回空公司行", async () => {
  const platform = await login((await fixtures()).platformAdmin.email);
  const name = "超页总数回归专用公司";
  expect((await platform.post("/v1/platform/tenants", { name, adminEmail: "list-total@example.test" })).status).toBe(201);
  const filter = `q=${encodeURIComponent(name)}&pageSize=1&status=active`;
  const first = await j<Page>(await platform.get(`/v1/platform/tenants?${filter}`));
  expect(first.data).toHaveLength(1);
  expect(first.meta.total).toBe(1);
  const beyond = await j<Page>(await platform.get(`/v1/platform/tenants?${filter}&page=2`));
  expect(beyond).toEqual({ data: [], meta: { page: 2, pageSize: 1, total: 1 } });
  const disabled = await j<Page>(await platform.get(`/v1/platform/tenants?q=${encodeURIComponent(name)}&pageSize=1&status=disabled&page=2`));
  expect(disabled).toEqual({ data: [], meta: { page: 2, pageSize: 1, total: 0 } });
  expect((await (await as("a", "admin")).get(`/v1/platform/tenants?${filter}&page=2`)).status).toBe(403);
});
