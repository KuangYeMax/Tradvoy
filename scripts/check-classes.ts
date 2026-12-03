// 手写类名检查：web/src 里写的每个类名（className / cx() / noco.gen.ts 的类名串）都必须能生成样式——
// 要么是 Tailwind 工具类（按 web/src/styles/theme.css 的主题判定），要么在我们自己的样式文件里有定义。拼错的类名在这里报出来。
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { __unstable__loadDesignSystem } from "tailwindcss";

const STYLES = "web/src/styles";
const PACKAGES: Record<string, string> = {
  tailwindcss: "node_modules/tailwindcss/index.css",
  "tw-animate-css": "node_modules/tw-animate-css/dist/tw-animate.css",
};
const ds = await __unstable__loadDesignSystem(`@import "tailwindcss"; @import "tw-animate-css"; @import "./theme.css";`, {
  base: STYLES,
  async loadStylesheet(id: string, base: string) {
    const path = id.startsWith(".") ? join(base, id) : PACKAGES[id];
    if (!path) throw new Error(`不认识的样式包 ${id}`);
    return { path, base: path.replace(/\/[^/]*$/, ""), content: readFileSync(path, "utf8") };
  },
});

const own = ["extra.css", "tv.css", "components.css"].map((f) => readFileSync(join(STYLES, f), "utf8")).join("\n");
const esc = (c: string) => c.replace(/[^a-zA-Z0-9_-]/g, (m) => `\\${m}`);
const ownDefines = (c: string) => new RegExp(`\\.${esc(esc(c))}(?![\\w-])`).test(own);
const marker = (c: string) => /^(group|peer)(\/[\w-]+)?$/.test(c) || /^lucide(-[\w-]+)?$/.test(c) || HOOKS.has(c);
// 原版页面结构里只做定位钩子、本身没有样式的类名（图标库自带的 lucide-* 类也是钩子）
const HOOKS = new Set(["crm-page-main"]);
// 模板拼出来的前缀（如 tv-alert-${tone}）：自有样式里有这个前缀的类就算有
const prefixDefined = (c: string) => c.endsWith("-") && own.includes(`.${c}`);

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
const used = new Map<string, Set<string>>();
for (const f of files("web/src")) {
  if (!/\.tsx$/.test(f) && !f.endsWith("noco.gen.ts")) continue;
  const s = readFileSync(f, "utf8");
  const texts = f.endsWith(".gen.ts")
    ? [...s.matchAll(/:\s*"([^"]*)"/g)].map((m) => m[1])
    : [...s.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})|cx\(([^)]*)\)/g)].map(
        (m) => m[1] ?? (m[2] ? m[2].replace(/\$\{[^}]*\}/g, " ") : [...(m[3] ?? "").matchAll(/"([^"]*)"/g)].map((x) => x[1]).join(" ")),
      );
  for (const t of texts) for (const c of t.split(/\s+/).filter(Boolean)) (used.get(c) ?? used.set(c, new Set()).get(c)!).add(f);
}
const names = [...used.keys()];
const css = ds.candidatesToCss(names);
const missing = names.filter((c, i) => css[i] === null && !marker(c) && !ownDefines(c) && !prefixDefined(c)).sort();
for (const c of missing) console.log(`${c.padEnd(40)} ${[...used.get(c)!].sort().join(", ")}`);
if (missing.length) {
  console.error(`✗ ${missing.length} 个类名生成不了样式：拼错了，或者需要在 web/src/styles/tv.css 里定义`);
  process.exit(1);
}
console.log(`✓ ${names.length} 个手写类名都能生成样式`);
