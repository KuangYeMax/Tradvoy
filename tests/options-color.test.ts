import { describe, expect, it } from "vitest";
import type { Option } from "../server/modules/options/routes.ts";
import { badgeVariant } from "../web/src/lib/badge.ts";
import { admin, as, j } from "./helpers.ts";
import type { z } from "zod";

type Item = z.infer<typeof Option>;

describe("选项的公司自选主题色", () => {
  it("保持出厂颜色和系统含义，后台仅管理员可改，隔离且无变化不记审计", async () => {
    const owner = await as("a", "admin");
    const sales = await as("a", "sales-manager");
    const outsider = await as("b", "admin");
    const read = async (who: typeof owner, set = "stage") => (await j<{ data: Item[] }>(await who.get("/v1/options?set=" + set))).data;
    const old = await read(owner);
    const originalElsewhere = await read(outsider);
    const item = old.find((o) => o.key === "proposal")!;
    const builtin = old.find((o) => o.key === "won")!;
    const other = (await read(owner, "lostReason")).find((o) => o.key === "other")!;
    const url = (o: Item) => `/v1/options/${o.id}/color`;
    expect(badgeVariant(item)).toBe("info");
    expect(badgeVariant(builtin)).toBe("success");
    expect(item).not.toHaveProperty("colorOverride");
    expect((await sales.patch(url(item), { color: "purple" })).status).toBe(403);
    expect((await outsider.patch(url(item), { color: "purple" })).status).toBe(404);
    expect((await owner.patch(url(builtin), { color: "purple" })).status).toBe(403);
    expect((await owner.patch(url(other), { color: "purple" })).status).toBe(403);
    expect((await owner.patch(url(item), { color: "#2bdd75" })).status).toBe(400);
    expect((await owner.patch(url(item), { color: "purple", probability: 0.9 })).status).toBe(400);
    expect(await read(owner)).toEqual(old);

    const set = await owner.patch(url(item), { color: "purple" });
    expect(set.status).toBe(200);
    expect((await j<{ data: Item }>(set)).data).toEqual({ ...item, colorOverride: "purple" });
    expect(badgeVariant((await read(owner)).find((o) => o.id === item.id))).toBe("ai");
    expect(await read(outsider)).toEqual(originalElsewhere);
    expect((await owner.patch(url(item), { color: "purple" })).status).toBe(200);
    expect((await owner.patch(url(item), { color: null })).status).toBe(200);
    expect(await read(owner)).toEqual(old);
    const rows = await admin(
      async (db) => (await db.query("select changes from app.audit_log where action='option.recolor' and record_id=$1 order by id", [item.id])).rows,
    );
    expect(rows).toEqual([{ changes: { colorOverride: [null, "purple"] } }, { changes: { colorOverride: ["purple", null] } }]);
  });
});
