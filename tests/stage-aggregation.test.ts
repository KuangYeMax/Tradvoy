import { Kysely, PostgresDialect } from "kysely";
import { expect, it } from "vitest";
import { buildApp } from "../server/app.ts";
import type { DB } from "../server/db/schema.ts";
import { as, j, pool } from "./helpers.ts";

type Created = { data: { id: string } };
type Result = { data: { count: number; amounts: { currency: string; amount: string }[] }[] };

it("阶段看板只复用同快照、同身份、同筛选的聚合；更新后立即读到新金额", async () => {
  const a = await as("a", "admin");
  const b = await as("b", "admin");
  const company = (await j<Created>(await a.post("/v1/records/companies", { name: "聚合快照", source: "website" }))).data.id;
  const opp = (
    await j<Created>(await a.post("/v1/records/opportunities", { name: "聚合快照商机", companyId: company, source: "website", amount: 100, currency: "USD" }))
  ).data.id;
  let aggregates = 0;
  const app = buildApp(
    new Kysely<DB>({
      dialect: new PostgresDialect({ pool }),
      log: (event) => {
        if (event.level === "query" && event.query.sql.includes("sum(amount)")) aggregates++;
      },
    }),
  );
  const path = `/v1/records/opportunities/groups?by=stageId&q=${encodeURIComponent("聚合快照商机")}`;
  const read = (user: typeof a, url = path) => app.request(url, { headers: user.auth });
  const total = async (result: Response) => (await j<Result>(result)).data.flatMap((g) => g.amounts.map((x) => Number(x.amount)));
  expect(await total(await read(a))).toEqual([100]);
  expect(await total(await read(a))).toEqual([100]);
  expect(aggregates).toBe(1);
  expect(await total(await read(b))).toEqual([]);
  expect(await total(await read(a, path + "不存在"))).toEqual([]);
  expect(aggregates).toBe(3);
  expect((await a.patch(`/v1/records/opportunities/${opp}`, { amount: 220 })).status).toBe(200);
  expect(await total(await read(a))).toEqual([220]);
  expect(aggregates).toBe(4);
});
