// 日志：每条请求日志带 requestId / tenantId / userId；密码、令牌、cookie 不出现在日志里。
import { Writable } from "node:stream";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { buildApp } from "../server/app.ts";
import { redactPaths } from "../server/http/logger.ts";
import { DEMO_PASSWORD } from "../scripts/fixtures.ts";
import { db, fixtures } from "./helpers.ts";

describe("结构化日志", () => {
  it("请求日志带 requestId、tenantId、userId，且不含密码和会话令牌", async () => {
    const f = await fixtures();
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const app = buildApp(db, { logger: pino({ level: "info", redact: { paths: redactPaths, censor: "[已脱敏]" } }, sink) });
    const login = await app.request("/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": "req-login-1" },
      body: JSON.stringify({ identifier: f.tenants.a.users.admin.email, password: DEMO_PASSWORD }),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const token = cookie.split("=")[1];
    const tenant = { "x-tenant-id": f.tenants.a.id };
    await app.request("/v1/records/leads", { headers: { cookie, ...tenant, "x-request-id": "req-list-1" } });
    await app.request("/v1/records/leads/00000000-0000-0000-0000-000000000000", { headers: { cookie, ...tenant } });
    const boss = await app.request("/v1/invitations", {
      method: "POST",
      headers: { cookie, ...tenant, "content-type": "application/json" },
      body: JSON.stringify({
        email: `log.${Date.now()}@example.com`,
        roleId: (await (await app.request("/v1/roles", { headers: { cookie, ...tenant } })).json()).data[0].id,
      }),
    });
    const invite = ((await boss.json()) as { link: string }).link.split("#")[1];
    await app.request("/v1/public/invitations/peek", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: invite }),
    });
    await app.request(`/v1/public/invitations/${invite}`, { method: "GET" }); // 旧式路径：即使有人这样请求，日志也不留令牌
    const all = lines.join("");
    expect(invite.length).toBeGreaterThan(20);
    expect(all).not.toContain(invite);
    const routes = lines
      .map((l) => JSON.parse(l))
      .filter((l) => l.msg === "request")
      .map((l) => l.route);
    expect(routes).toContain("/v1/public/invitations/peek");
    expect(routes).toContain("(未匹配)");
    expect(all).not.toContain(DEMO_PASSWORD);
    expect(all).not.toContain(token);
    const list = lines.map((l) => JSON.parse(l)).find((l) => l.requestId === "req-list-1" && l.msg === "request");
    expect(list).toMatchObject({ msg: "request", route: "/v1/records/leads", status: 200, tenantId: f.tenants.a.id, userId: f.tenants.a.users.admin.id });
    expect(lines.map((l) => JSON.parse(l)).find((l) => l.requestId === "req-login-1" && l.msg === "request")).toMatchObject({ status: 200 });
  });

  it("出错的响应带 requestId，方便对日志", async () => {
    const res = await buildApp(db).request("/v1/nope", { headers: { "x-request-id": "abc-123" } });
    expect(res.status).toBe(404);
    expect(res.headers.get("x-request-id")).toBe("abc-123");
    expect(((await res.json()) as { error: { requestId: string } }).error.requestId).toBe("abc-123");
  });
});
