// 生成接口契约：docs/openapi.json（由 zod schema 生成）和 docs/error-codes.md（由 shared/errors.ts 生成）。
// --check：生成结果和仓库里的不一致就失败（CI 门禁：代码改了接口但没更新契约）。另外检查每个接口都在 /v1 下且有说明。
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { Kysely, PostgresDialect } from "kysely";
import { buildApp } from "../server/app.ts";
import { config } from "../server/config.ts";
import type { DB } from "../server/db/schema.ts";
import { errorCatalog } from "../shared/errors.ts";

// 生成契约不连数据库：连接池是惰性的，没有查询就不会连。
const app = buildApp(new Kysely<DB>({ dialect: new PostgresDialect({ pool: new pg.Pool() }) }));
const doc = app.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "Tradvoy API", version: "v1" } });
const problems: string[] = [];
for (const [path, ops] of Object.entries(doc.paths ?? {})) {
  if (!path.startsWith("/v1/")) problems.push(`${path}：对外接口必须带 /v1 前缀`);
  for (const [method, op] of Object.entries(ops as Record<string, { summary?: string }>))
    if (!op.summary) problems.push(`${method.toUpperCase()} ${path}：缺 summary`);
}
const openapi = JSON.stringify(doc, null, 2) + "\n";
const rows = Object.entries(errorCatalog).map(([code, e]) => `| \`${code}\` | ${e.status} | ${e.zh} | ${e.when} |`);
const errors = `# 错误码表

> 由 \`shared/errors.ts\` 生成（\`pnpm gen:contract\`），不要手改。接口出错时统一返回：

\`\`\`json
{ "error": { "code": "NOT_FOUND", "message": "按请求语言给出的提示", "requestId": "…", "details": [{ "path": "字段", "message": "原因" }] } }
\`\`\`

| 码 | HTTP 状态 | 提示（中文） | 什么时候出现 |
|---|---|---|---|
${rows.join("\n")}
`;
const targets: [string, string][] = [
  [resolve(config.root, "docs/openapi.json"), openapi],
  [resolve(config.root, "docs/error-codes.md"), errors],
];
if (process.argv.includes("--check")) {
  for (const [file, content] of targets) {
    let cur = "";
    try {
      cur = readFileSync(file, "utf8");
    } catch {
      /* 缺文件同样算不一致 */
    }
    if (cur !== content) problems.push(`${file.replace(config.root + "/", "")} 与代码不一致，请运行 pnpm gen:contract`);
  }
} else {
  for (const [file, content] of targets) writeFileSync(file, content);
}
const count = Object.values(doc.paths ?? {}).reduce((n, ops) => n + Object.keys(ops as object).length, 0);
if (problems.length) {
  for (const p of problems) console.error("✗", p);
  process.exit(1);
}
console.log(`✓ 接口契约：${count} 个接口，${Object.keys(errorCatalog).length} 个错误码`);
