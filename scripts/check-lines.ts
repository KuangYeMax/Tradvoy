// 单文件不超过 500 行（生成文件、词条、迁移外的 SQL 除外）。CI 门禁。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { config } from "../server/config.ts";

const LIMIT = 500;
const ROOTS = ["server", "shared", "web/src", "scripts", "perf", "tests", "db/migrations"];
const SKIP = [/\/locales\//, /\.gen\./, /^web\/src\/assets\//, /^web\/src\/styles\/(noco|extra)\.css$/]; // noco/extra.css：原版编译样式原样引入
const EXT = /\.(ts|tsx|sql|css)$/;

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (EXT.test(name)) yield p;
  }
}
const over: string[] = [];
let files = 0;
for (const r of ROOTS) {
  const abs = join(config.root, r);
  try {
    statSync(abs);
  } catch {
    continue;
  }
  for (const f of walk(abs)) {
    const rel = relative(config.root, f);
    if (SKIP.some((re) => re.test(rel))) continue;
    files++;
    const n = readFileSync(f, "utf8").split("\n").length;
    if (n > LIMIT) over.push(`${rel}：${n} 行`);
  }
}
if (over.length) {
  console.error(`✗ 以下文件超过 ${LIMIT} 行，请拆分：`);
  for (const o of over) console.error("  ", o);
  process.exit(1);
}
console.log(`✓ 文件行数：${files} 个文件都不超过 ${LIMIT} 行`);
