import { expect, it } from "vitest";
import { bound, client, fixtures, j, login } from "./helpers.ts";

it("邀请注册使用受邀公司的口令要求，拒绝后原邀请仍有效", async () => {
  const platform = await login((await fixtures()).platformAdmin.email);
  const openCompany = async (name: string, email: string) => {
    const response = await platform.post("/v1/platform/tenants", { name, adminEmail: email });
    expect(response.status).toBe(201);
    const { link } = await j<{ link: string }>(response);
    const first = await client().post("/v1/public/invitations/accept", {
      token: link.split("/invite#")[1],
      name: "初始管理员",
      password: "Bootstrap#2026",
    });
    expect(first.status).toBe(200);
    return bound(first.headers.get("set-cookie")!.split(";")[0]);
  };
  const a = await openCompany("较长口令规则测试公司", "strict-admin@invite.example");
  const b = await openCompany("默认口令规则测试公司", "default-admin@invite.example");
  expect((await a.patch("/v1/tenant", { passwordPolicy: { minLength: 14, requireLetterAndDigit: true } })).status).toBe(200);
  expect((await b.patch("/v1/tenant", { passwordPolicy: { minLength: 8, requireLetterAndDigit: false } })).status).toBe(200);

  const invite = async (boss: typeof a, email: string) => {
    const { data } = await j<{ data: { id: string; key: string }[] }>(await boss.get("/v1/roles"));
    const roleId = data.find((r) => r.key === "sales-representative")!.id;
    const response = await boss.post("/v1/invitations", { email, roleId });
    expect(response.status).toBe(201);
    return (await j<{ link: string }>(response)).link.split("/invite#")[1];
  };
  const first = await invite(a, "strong-policy@invite.example");
  const second = await invite(b, "default-policy@invite.example");
  const accept = (token: string, password: string) => client().post("/v1/public/invitations/accept", { token, name: "口令规则测试", password });

  for (const password of ["Short#123", "LongLettersOnly"]) {
    const rejected = await accept(first, password);
    expect(rejected.status).toBe(400);
    expect(rejected.headers.get("set-cookie")).toBeNull();
    expect(await j(rejected)).toMatchObject({ error: { code: "PASSWORD_TOO_WEAK" } });
  }
  expect((await j(await client().post("/v1/public/invitations/peek", { token: first }))).hasAccount).toBe(false);
  expect((await accept(second, "Short#123")).status).toBe(200);
  const strong = await accept(first, "SufficientPass#2026");
  expect(strong.status).toBe(200);
  expect(strong.headers.get("set-cookie")).not.toBeNull();
});
