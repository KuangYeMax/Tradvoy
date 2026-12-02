// §2.3 第 5 条：列表不能 N+1——取 2 条和取 10 条（都是满页），发出的 SQL 条数必须一样。
import { Kysely, PostgresDialect } from "kysely";
import { describe, expect, it } from "vitest";
import { buildApp } from "../server/app.ts";
import type { DB } from "../server/db/schema.ts";
import { as, fixtures, j, login, pool } from "./helpers.ts";

describe("查询条数", () => {
  it("线索、商机列表的 SQL 条数和行数无关", async () => {
    await fixtures();
    const boss = await as("a", "admin");
    const company = await j<{ data: { id: string } }>(await boss.post("/v1/records/companies", { name: "计数客户", source: "ai" }));
    for (let i = 0; i < 12; i++) {
      await boss.post("/v1/records/leads", { name: `计数线索 ${i}`, source: "website" });
      await boss.post("/v1/records/opportunities", { name: `计数商机 ${i}`, companyId: company.data.id, source: "ai" });
      await boss.post("/v1/records/companies", { name: `计数客户 ${i}`, source: "ai" });
    }
    let n = 0;
    const counted = new Kysely<DB>({ dialect: new PostgresDialect({ pool }), log: (e) => void (e.level === "query" && n++) });
    const app = buildApp(counted);
    const { cookie } = await login((await fixtures()).tenants.a.users.admin.email);
    const count = async (path: string) => {
      n = 0;
      expect((await app.request(path, { headers: { cookie } })).status).toBe(200);
      return n;
    };
    for (const object of ["leads", "opportunities", "companies"]) {
      expect(await count(`/v1/records/${object}?pageSize=2`)).toBe(await count(`/v1/records/${object}?pageSize=10`));
    }
  });
});
