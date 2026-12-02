// MT-10 隔离测试：A 公司账号请求 B 公司每一类记录的读、改、删、列表、搜索，全部 404；数据库层面不设公司 0 行、跨公司写入被拒。
import { describe, expect, it } from "vitest";
import { appPool } from "../server/db/pool.ts";
import { config } from "../server/config.ts";
import { as, fixtures, j } from "./helpers.ts";

type Created = { data: { id: string } };

async function seedB() {
  const b = await as("b", "admin");
  const company = await j<Created>(await b.post("/v1/records/companies", { name: "B 公司的客户", source: "website" }));
  const contact = await j<Created>(await b.post("/v1/records/contacts", { name: "B 的联系人", companyId: company.data.id, gender: "male" }));
  const opp = await j<Created>(await b.post("/v1/records/opportunities", { name: "B 的商机", companyId: company.data.id, source: "website" }));
  const lead = await j<Created>(await b.post("/v1/records/leads", { name: "B 的线索", source: "ai" }));
  const task = await j<Created>(await b.post("/v1/records/tasks", { name: "B 的任务", status: "open" }));
  return { companies: company.data.id, contacts: contact.data.id, opportunities: opp.data.id, leads: lead.data.id, tasks: task.data.id };
}

describe("多公司隔离（MT-10）", () => {
  it("A 公司读 / 改 / 删 / 列表 / 搜索 B 公司每一类记录都看不到", async () => {
    const ids = await seedB();
    const a = await as("a", "admin");
    for (const [object, id] of Object.entries(ids)) {
      expect((await a.get(`/v1/records/${object}/${id}`)).status, `${object} 读`).toBe(404);
      expect((await a.patch(`/v1/records/${object}/${id}`, { name: "改了" })).status, `${object} 改`).toBe(404);
      expect((await a.del(`/v1/records/${object}/${id}`)).status, `${object} 删`).toBe(404);
      expect((await a.get(`/v1/records/${object}/${id}/timeline`)).status, `${object} 时间线`).toBe(404);
      const list = await j<{ data: { id: string }[] }>(await a.get(`/v1/records/${object}?q=B&pageSize=200`));
      expect(
        list.data.map((r) => r.id),
        `${object} 列表/搜索`,
      ).not.toContain(id);
    }
  });

  it("A 公司不能把记录挂到 B 公司的客户 / 负责人 / 选项上（复合外键）", async () => {
    const f = await fixtures();
    const ids = await seedB();
    const a = await as("a", "admin");
    const r1 = await a.post("/v1/records/contacts", { name: "越界", companyId: ids.companies, gender: "male" });
    expect(r1.status).toBe(400);
    expect((await j<{ error: { code: string } }>(r1)).error.code).toBe("REFERENCE_INVALID");
    const r2 = await a.post("/v1/records/leads", { name: "越界负责人", source: "ai", ownerId: f.tenants.b.users.admin.id });
    expect(r2.status).toBe(400);
    const bOpts = await j<{ data: { id: string }[] }>(await (await as("b", "admin")).get("/v1/options?set=leadStatus"));
    const r3 = await a.post("/v1/records/leads", { name: "越界选项", source: "ai", statusId: bOpts.data[0].id });
    expect(r3.status).toBe(400);
  });

  it("A 公司读不到 B 公司的自定义字段定义，也改不了", async () => {
    const b = await as("b", "admin");
    const def = await j<{ data: { id: string } }>(await b.post("/v1/custom-fields", { object: "leads", name: "B 的字段", type: "text" }));
    const a = await as("a", "admin");
    const list = await j<{ data: { id: string }[] }>(await a.get("/v1/custom-fields?object=leads"));
    expect(list.data.map((d) => d.id)).not.toContain(def.data.id);
    expect((await a.patch(`/v1/custom-fields/${def.data.id}`, { name: "改" })).status).toBe(404);
  });

  it("数据库层：应用账号不设公司查任何业务表 0 行；跨公司写入被行级安全拒绝", async () => {
    const f = await fixtures();
    await seedB();
    const pool = appPool(config.pg.testDatabase, 1);
    const c = await pool.connect();
    try {
      for (const t of [
        "leads",
        "companies",
        "contacts",
        "opportunities",
        "tasks",
        "options",
        "roles",
        "memberships",
        "audit_log",
        "custom_field_defs",
        "tenants",
        "users",
      ]) {
        expect((await c.query(`SELECT count(*)::int AS n FROM app.${t}`)).rows[0].n, t).toBe(0);
      }
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [f.tenants.a.id, f.tenants.a.users.admin.id]);
      const bLeads = (await c.query("SELECT count(*)::int AS n FROM app.leads WHERE tenant_id = $1", [f.tenants.b.id])).rows[0].n;
      expect(bLeads).toBe(0);
      await expect(c.query("INSERT INTO app.audit_log (tenant_id, action, object) VALUES ($1, 'x', 'y')", [f.tenants.b.id])).rejects.toThrow(
        /row-level security/,
      );
      await c.query("ROLLBACK");
    } finally {
      c.release();
      await pool.end();
    }
  });
});
