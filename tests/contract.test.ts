// 接口契约：OpenAPI 3.1 可取到；校验失败统一返回 VALIDATION_FAILED + 字段明细；错误提示跟随语言。
import { describe, expect, it } from "vitest";
import { as, client, j } from "./helpers.ts";

describe("接口契约", () => {
  it("/v1/openapi.json 是 3.1，且每个接口都有统一错误响应", async () => {
    const doc = await j<{ openapi: string; paths: Record<string, Record<string, { responses: Record<string, unknown> }>> }>(
      await client().get("/v1/openapi.json"),
    );
    expect(doc.openapi).toBe("3.1.0");
    const ops = Object.values(doc.paths).flatMap((p) => Object.values(p));
    expect(ops.length).toBeGreaterThan(50);
    for (const op of ops) expect(Object.keys(op.responses)).toContain("500");
  });

  it("参数不对返回 400 VALIDATION_FAILED 带字段；英文请求得到英文提示", async () => {
    const boss = await as("a", "admin");
    const bad = await j<{ error: { code: string; details: { path: string }[] } }>(await boss.post("/v1/records/leads", { source: "exhibition" }));
    expect(bad.error.code).toBe("VALIDATION_FAILED");
    expect(bad.error.details.map((d) => d.path)).toContain("name");
    const en = await client("", { "accept-language": "en-US" }).get("/v1/auth/me");
    expect(((await en.json()) as { error: { message: string } }).error.message).toMatch(/sign in/i);
  });
});
