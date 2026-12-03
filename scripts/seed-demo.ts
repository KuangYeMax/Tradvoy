// pnpm seed:demo：通过 HTTP 接口给 a 公司灌一批演示记录（公司、联系人、线索、商机），供截图和手动试用。
// 名字照原版演示数据，邮箱一律用 .example 域名。只在本机开发服务上跑；已有线索就跳过。
const base = process.env.TV_URL ?? "http://127.0.0.1:8817";
const login = await fetch(`${base}/v1/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identifier: "admin.a@tradvoy.local", password: "Tradvoy#2026" }),
});
if (!login.ok) throw new Error(`登录失败 ${login.status} ${await login.text()}`);
const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`${base}${path}`, { method, headers: { cookie, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
};

const count = async (o: string) => (await call<{ meta: { total: number } }>("GET", `/v1/records/${o}?pageSize=1`)).meta.total;
const opts = (await call<{ data: { id: string; set: string; key: string }[] }>("GET", "/v1/options")).data;
const opt = (set: string, key: string) => opts.find((o) => o.set === set && o.key === key)!.id;
const members = (await call<{ data: { id: string; name: string }[] }>("GET", "/v1/members/options")).data;
const owner = (i: number) => members[i % members.length]!.id;

const companies: [string, string, string, string, string][] = [
  ["SF Express", "CN", "logistics", "customer", "sf-express.example"],
  ["NARI Technology", "CN", "energy", "customer", "nari.example"],
  ["United Family Healthcare", "CN", "healthcare", "qualified", "ufh.example"],
  ["Xi'an Jiaotong-Liverpool University", "CN", "education", "qualified", "xjtlu.example"],
  ["Digital China", "CN", "technology", "customer", "digitalchina.example"],
  ["H World Group", "CN", "hospitality", "prospect", "hworld.example"],
  ["Shanghai Electric", "CN", "manufacturing", "qualified", "shanghai-electric.example"],
  ["Intime Department Store", "CN", "retail", "prospect", "intime.example"],
  ["New Hope Group", "CN", "agriculture", "customer", "newhope.example"],
  ["GAC Group", "CN", "automotive", "prospect", "gac.example"],
];
const have = new Map((await call<{ data: { id: string; name: string }[] }>("GET", "/v1/records/companies?pageSize=200")).data.map((c) => [c.name, c.id]));
const companyIds: string[] = [];
for (const [i, [name, country, industry, status, domain]] of companies.entries()) {
  if (have.has(name)) {
    companyIds.push(have.get(name)!);
    continue;
  }
  const r = await call<{ data: { id: string } }>("POST", "/v1/records/companies", {
    name,
    country,
    industry,
    website: `https://www.${domain}`,
    statusId: opt("companyStatus", status),
    type: "direct",
    source: (["website", "exhibition", "customerReferral", "search"] as const)[i % 4],
    employees: (["5000+", "5000+", "1001-5000", "1001-5000", "5000+", "1001-5000", "5000+", "5000+", "5000+", "5000+"] as const)[i],
    ownerId: owner(i),
  });
  companyIds.push(r.data.id);
}

const people = [
  "Kevin Liang",
  "Chloe Adams",
  "Hannah Price",
  "Natalie Shaw",
  "Oliver Hayes",
  "Sophie Bennett",
  "Daniel Brooks",
  "Emily Carter",
  "Lucas Wright",
  "Grace Turner",
  "Ethan Cole",
  "Mia Foster",
];
const jobs = [
  "Operations Digitalisation Manager, South China",
  "IT Director",
  "Head of Procurement",
  "CIO",
  "Digital Transformation Lead",
  "Supply Chain Manager",
];
if (!(await count("contacts")))
  for (const [i, name] of people.slice(0, 10).entries()) {
    const ci = i % companies.length;
    await call("POST", "/v1/records/contacts", {
      name,
      companyId: companyIds[ci],
      jobTitle: jobs[i % jobs.length],
      email: `${name.split(" ")[0]!.toLowerCase()}@${companies[ci]![4]}`,
      phone: `1380160${String(4220 + i)}`,
      gender: i % 3 === 1 ? "female" : "male",
      ownerId: owner(i),
    });
  }

const leadStatus = ["new", "new", "working", "working", "nurturing", "new", "working", "converted", "invalid", "new", "nurturing", "working"];
const leadCompanies = [
  "SF Express",
  "Intime Department Store",
  "Freshippo (Hema)",
  "COFCO",
  "Midea Group",
  "Haier",
  "BYD",
  "Anta Sports",
  "Li Ning",
  "Yonghui Superstores",
  "JD Logistics",
  "Luckin Coffee",
];
if (!(await count("leads")))
  for (const [i, name] of people.entries()) {
    await call("POST", "/v1/records/leads", {
      name,
      company: leadCompanies[i],
      jobTitle: jobs[i % jobs.length],
      country: ["CN", "CN", "CN", "HK", "SG", "CN", "DE", "CN", "US", "CN", "GB", "CN"][i],
      email: `${name.split(" ")[0]!.toLowerCase()}@lead${i}.example`,
      source: (["website", "exhibition", "marketing", "search", "ai", "customerReferral"] as const)[i % 6],
      statusId: opt("leadStatus", leadStatus[i]!),
      ownerId: owner(i),
      message:
        i === 0
          ? "Hello, this is SF Express's South China operations centre. Inspection records and incident tickets for our 300+ outlets still move through spreadsheets and group chats."
          : undefined,
    });
  }

const deals: [number, string, string, number][] = [
  [1, "Safety training system (Standard + Analytics)", "contact", 18000],
  [2, "Custom patient follow-up app", "contact", 38000],
  [3, "Admissions and enrolment portal", "contact", 21000],
  [1, "Inspection data dashboard (Professional)", "qualification", 24500],
  [3, "Admissions data analytics", "qualification", 12500],
  [8, "Feed mill quality check extension", "qualification", 16000],
  [4, "Integrator annual project licences (Professional)", "validation", 40000],
  [4, "Client project: branch performance app", "validation", 31800],
  [5, "Store operations and ticketing platform", "proposal", 42000],
  [6, "Production management platform", "proposal", 36000],
  [7, "Supplier collaboration portal", "proposal", 25000],
  [9, "Dealer collaboration platform", "negotiation", 55000],
  [0, "Outlet inspection platform", "won", 120000],
];
if (!(await count("opportunities")))
  for (const [i, [ci, name, stage, amount]] of deals.entries()) {
    await call("POST", "/v1/records/opportunities", {
      name,
      companyId: companyIds[ci],
      stageId: opt("stage", stage),
      amount,
      currency: "USD",
      businessType: "newBusiness",
      source: "website",
      expectedCloseAt: `2026-12-${String(3 + i * 2).padStart(2, "0")}`,
      ownerId: owner(i),
    });
  }
console.log(`已灌入：公司 ${companies.length}、联系人 10、线索 ${people.length}、商机 ${deals.length}`);
