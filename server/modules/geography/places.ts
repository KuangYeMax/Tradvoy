import { countryCodes } from "../../../shared/countries.ts";
import { subdivisions } from "./isodata.ts";

export type Place = { country: string; state: string | null; label: string };
type Locale = "en" | "zh-CN";
type Candidate = { country: string; state: string | null; labels: Record<Locale, string>; terms: string[] };

const en = new Intl.DisplayNames(["en"], { type: "region" });
const zh = new Intl.DisplayNames(["zh-CN"], { type: "region" });
function fold(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase()
    .replace(/\s+(province|municipality|sheng|shi)$/u, "")
    .replace(/(?:特别行政区|自治区|省|市)$/u, "")
    .trim();
}
const terms = (...values: string[]) => [...new Set(values.map(fold).filter(Boolean))];

// 静态目录启动时整理一次；不逐请求翻译或读库。只返回排名最高的十个结果。
const index = countryCodes.flatMap((country): Candidate[] => {
  const name = en.of(country) ?? country;
  const nameZh = zh.of(country) ?? country;
  return [
    { country, state: null, labels: { en: name, "zh-CN": nameZh }, terms: terms(name, nameZh, country) },
    ...subdivisions(country).map((sub) => ({
      country,
      state: sub.code,
      labels: { en: `${sub.name}, ${name}`, "zh-CN": `${nameZh} ${sub.zhName ?? sub.name}` },
      terms: terms(sub.code, sub.name, sub.zhName ?? ""),
    })),
  ];
});

export function searchPlaces(query: string, locale: Locale): Place[] {
  const q = fold(query);
  if (!q) return [];
  const groups: Place[][] = [[], [], [], [], [], []];
  const seen = groups.map(() => new Set<string>());
  for (const p of index) {
    const score = p.terms.includes(q) ? 0 : p.terms.some((s) => s.startsWith(q)) ? 2 : p.terms.some((s) => s.includes(q)) ? 4 : -1;
    if (score < 0) continue;
    const rank = score + Number(p.state !== null);
    const label = p.labels[locale];
    if (groups[rank].length < 10 && !seen[rank].has(label)) {
      seen[rank].add(label);
      groups[rank].push({ country: p.country, state: p.state, label });
    }
  }
  const labels = new Set<string>();
  return groups
    .flat()
    .filter(({ label }) => !labels.has(label) && labels.add(label))
    .slice(0, 10);
}
