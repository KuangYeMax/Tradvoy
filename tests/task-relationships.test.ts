import { describe, expect, it } from "vitest";
import { as, j } from "./helpers.ts";

type Created = { data: { id: string } };
type ErrorResult = { error: { code: string } };

describe("父记录删除与任务关联", () => {
  it.each(["companies", "leads", "opportunities"] as const)("并发创建任务和删除 %s 不留下活跃孤儿", async (object) => {
    const who = await as("a", "admin");
    const company = await j<Created>(await who.post("/v1/records/companies", { name: "任务测试公司", source: "website" }));
    const parent =
      object === "companies"
        ? company
        : await j<Created>(
            await who.post(`/v1/records/${object}`, {
              name: "任务测试父记录",
              source: "website",
              ...(object === "opportunities" ? { companyId: company.data.id } : {}),
            }),
          );
    const field = { companies: "companyId", leads: "leadId", opportunities: "opportunityId" }[object];
    const [task, deletion] = await Promise.all([
      who.post("/v1/records/tasks", { name: "并发任务", status: "open", [field]: parent.data.id }),
      who.del(`/v1/records/${object}/${parent.data.id}`),
    ]);
    expect(deletion.status).toBe(200);
    if (task.status === 201) {
      const { data } = await j<Created>(task);
      expect((await who.get(`/v1/records/tasks/${data.id}`)).status).toBe(404);
    } else {
      expect(task.status).toBe(400);
      expect((await j<ErrorResult>(task)).error.code).toBe("REFERENCE_INVALID");
    }
  });

  it("单条和批量改任务关联都拒绝无效父记录，且不改原任务", async () => {
    const who = await as("a", "admin");
    const company = await j<Created>(await who.post("/v1/records/companies", { name: "已删除目标公司", source: "website" }));
    const a = await j<Created>(await who.post("/v1/records/tasks", { name: "任务一", status: "open" }));
    const b = await j<Created>(await who.post("/v1/records/tasks", { name: "任务二", status: "open" }));
    const patch = { companyId: company.data.id };
    expect((await who.del(`/v1/records/companies/${company.data.id}`)).status).toBe(200);
    expect((await who.patch(`/v1/records/tasks/${a.data.id}`, patch)).status).toBe(400);
    const ids = [a.data.id, b.data.id];
    expect((await who.post("/v1/records/tasks/bulk", { action: "update", ids, patch })).status).toBe(400);
    for (const id of ids) {
      const body = await j<{ data: { companyId: string | null } }>(await who.get(`/v1/records/tasks/${id}`));
      expect(body.data.companyId).toBeNull();
    }
  });
});
