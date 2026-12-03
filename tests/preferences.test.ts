import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";
import { admin, as, fixtures, j } from "./helpers.ts";

it("并发更新各自的外观设置，不覆盖另一项及已有偏好", async () => {
  const member = await as("a", "sales-representative");
  const id = (await fixtures()).tenants.a.users["sales-representative"].id;
  const before = { mode: "light", density: "compact", extra: "keep" };
  await admin(async (c) => {
    await c.query("UPDATE app.users SET appearance = $2::jsonb WHERE id = $1", [id, JSON.stringify(before)]);
    await c.query("BEGIN");
    await c.query("SELECT id FROM app.users WHERE id = $1 FOR UPDATE", [id]);
    const responses = Promise.all([member.patch("/v1/me", { appearance: { mode: "dark" } }), member.patch("/v1/me", { appearance: { density: "default" } })]);
    try {
      // 两个请求的 UPDATE 都就绪后才释放行锁，旧代码会写回两份各自读取的旧快照。
      let waiting = 0;
      for (let i = 0; i < 100 && waiting < 2; i++) {
        await delay(20);
        await c.query("SELECT pg_stat_clear_snapshot()");
        const result = await c.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE $1",
          ['update "app"."users"%'],
        );
        waiting = result.rows[0].n;
      }
      expect(waiting).toBe(2);
    } finally {
      await c.query("ROLLBACK");
      const patches = await responses;
      expect(patches.map((res) => res.status)).toEqual([200, 200]);
    }
  });
  const me = await member.get("/v1/auth/me");
  expect(me.status).toBe(200);
  expect((await j<{ user: { appearance: object } }>(me)).user.appearance).toEqual({ mode: "dark", density: "default", extra: "keep" });
}, 10_000);
