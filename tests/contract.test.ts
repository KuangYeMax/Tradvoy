// 接口契约：OpenAPI 3.1 可取到；校验失败统一返回 VALIDATION_FAILED + 字段明细；错误提示跟随语言。
import { describe, expect, it } from "vitest";
import { Writable } from "node:stream";
import pino from "pino";
import { buildApp } from "../server/app.ts";
import { as, client, db, j } from "./helpers.ts";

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
  it("JSON 无法解析时返回结构化 400，不记录请求体；应用内部语法错误仍为 500", async () => {
    const logs: string[] = [];
    const sink = new Writable({
      write(chunk, _encoding, done) {
        logs.push(String(chunk));
        done();
      },
    });
    const app = buildApp(db, { logger: pino(sink) });
    app.get("/v1/test-internal-syntax-error", () => {
      throw new SyntaxError("test-only internal error");
    });
    const res = await app.request("/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "accept-language": "en-US", "x-request-id": "malformed-json-test" },
      body: '{"identifier":"private-body-marker",',
    });

    expect(res.status).toBe(400);
    expect(res.headers.get("x-request-id")).toBe("malformed-json-test");
    expect(await j(res)).toEqual({ error: { code: "VALIDATION_FAILED", message: "Some fields are invalid", requestId: "malformed-json-test" } });
    expect(logs.map((line) => JSON.parse(line))).toEqual([expect.objectContaining({ msg: "request", status: 400, requestId: "malformed-json-test" })]);
    expect(logs.join("")).not.toContain("private-body-marker");

    const failed = await app.request("/v1/test-internal-syntax-error");
    expect(failed.status).toBe(500);
    expect(await j(failed)).toMatchObject({ error: { code: "INTERNAL" } });
  });
  it.each(["text/plain", "application/jason", undefined])("JSON 接口不接受错误媒体类型 %s，返回统一 400", async (contentType) => {
    const logs: string[] = [];
    const sink = new Writable({
      write(chunk, _encoding, done) {
        logs.push(String(chunk));
        done();
      },
    });
    const app = buildApp(db, { logger: pino(sink) });
    const headers = new Headers({ "accept-language": "en-US", "x-request-id": "media-type-test" });
    if (contentType) headers.set("content-type", contentType);
    // 二进制请求体不会被 Fetch 自动加上 text/plain，保留真正缺少头部的用例。
    const res = await app.request("/v1/auth/login", {
      method: "POST",
      headers,
      body: new TextEncoder().encode('{"identifier":"synthetic-marker"}'),
    });
    expect(res.status).toBe(400);
    expect(res.headers.get("x-request-id")).toBe("media-type-test");
    expect(await j(res)).toEqual({ error: { code: "VALIDATION_FAILED", message: "Some fields are invalid", requestId: "media-type-test" } });
    expect(logs.map((line) => JSON.parse(line))).toEqual([expect.objectContaining({ msg: "request", status: 400, requestId: "media-type-test" })]);
    expect(logs.join("")).not.toContain("synthetic-marker");
  });
});
