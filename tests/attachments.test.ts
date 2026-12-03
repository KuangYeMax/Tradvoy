// 附件和关联名称继承目标记录的权限（PR #2 审查 3）：RLS 只管公司隔离，公司内按角色范围再裁剪。
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { config } from "../server/config.ts";
import { receiveUpload } from "../server/modules/attachments/receive.ts";
import { admin, app, as, j, ownOnly, type Client } from "./helpers.ts";

type Created = { data: { id: string } };
const upload = (who: Client, object: string, recordId?: string, size = 16) => {
  const fd = new FormData();
  fd.set("object", object);
  if (recordId) fd.set("recordId", recordId);
  fd.set("file", new File([new Uint8Array(size)], "报价单.pdf", { type: "application/pdf" }));
  return app.request("/v1/attachments", { method: "POST", headers: who.auth, body: fd });
};

describe("附件权限", () => {
  it("只能看自己负责记录的销售：别人记录的附件既传不上也下不了", async () => {
    const boss = await as("a", "admin");
    const { who: rep } = await ownOnly(boss);
    const lead = await j<Created>(await boss.post("/v1/records/leads", { name: "老板的线索", source: "exhibition" }));
    expect((await upload(rep, "leads", lead.data.id)).status).toBe(404);
    const att = await upload(boss, "leads", lead.data.id);
    expect(att.status).toBe(201);
    const id = (await j<Created>(att)).data.id;
    expect((await rep.get(`/v1/attachments/${id}/download`)).status).toBe(404);
    const ok = await boss.get(`/v1/attachments/${id}/download`);
    expect(ok.status).toBe(200);
    expect((await ok.arrayBuffer()).byteLength).toBe(16);
  });

  it("目标记录不存在、没指定记录、非管理员传 Logo 都拒绝", async () => {
    const boss = await as("a", "admin");
    const rep = await as("a", "sales-representative");
    expect((await upload(boss, "leads", "00000000-0000-0000-0000-000000000000")).status).toBe(404);
    expect((await upload(boss, "leads")).status).toBe(400);
    expect((await upload(rep, "tenant-logo")).status).toBe(403);
    expect((await upload(boss, "comments", "00000000-0000-0000-0000-000000000000")).status).toBe(404);
  });
});

describe("关联名称按目标对象的可见范围", () => {
  it("销售负责的商机挂在别人的公司上：销售看不到公司名，管理员看得到", async () => {
    const boss = await as("a", "admin");
    const { who: rep, id: repId } = await ownOnly(boss);
    const co = await j<Created>(await boss.post("/v1/records/companies", { name: "老板的大客户", source: "website" }));
    const opp = await j<Created>(
      await boss.post("/v1/records/opportunities", {
        name: "转给销售的商机",
        companyId: co.data.id,
        source: "website",
        ownerId: repId,
      }),
    );
    type Labeled = { data: { companyId: string | null }; labels: { records: Record<string, string> } };
    const mine = await j<Labeled>(await rep.get(`/v1/records/opportunities/${opp.data.id}`));
    expect(mine.labels.records[co.data.id]).toBeUndefined();
    expect(mine.data.companyId).toBeNull();
    const all = await j<Labeled>(await boss.get(`/v1/records/opportunities/${opp.data.id}`));
    expect(all.labels.records[co.data.id]).toBe("老板的大客户");
    expect(all.data.companyId).toBe(co.data.id);
    // 列表同样不露引用
    const list = await j<{ data: { id: string; companyId: string | null }[]; labels: { records: Record<string, string> } }>(
      await rep.get(`/v1/records/opportunities?pageSize=100`),
    );
    expect(list.data.find((r) => r.id === opp.data.id)?.companyId).toBeNull();
    expect(list.labels.records[co.data.id]).toBeUndefined();
    // 按公司分组：看不到的公司并进「空」组
    const g = await j<{ data: { value: string | null; count: number }[]; labels: { records: Record<string, string> } }>(
      await rep.get(`/v1/records/opportunities/groups?by=companyId`),
    );
    expect(g.data.some((r) => r.value === co.data.id)).toBe(false);
    expect(g.data.find((r) => r.value === null)?.count).toBeGreaterThanOrEqual(1);
    const bg = await j<{ data: { value: string | null }[]; labels: { records: Record<string, string> } }>(
      await boss.get(`/v1/records/opportunities/groups?by=companyId`),
    );
    expect(bg.labels.records[co.data.id]).toBe("老板的大客户");
  });
});

describe("附件流式上传", () => {
  it("字段排在文件后面直接拒绝；Logo 超过 2MB 边收边拒，不留半截文件", async () => {
    const boss = await as("a", "admin");
    const lead = await j<Created>(await boss.post("/v1/records/leads", { name: "流式上传", source: "exhibition" }));
    const late = new FormData();
    late.set("file", new File([new Uint8Array(8)], "a.txt"));
    late.set("object", "leads");
    late.set("recordId", lead.data.id);
    expect((await app.request("/v1/attachments", { method: "POST", headers: boss.auth, body: late })).status).toBe(400);
    const logo = new FormData();
    logo.set("object", "tenant-logo");
    logo.set("file", new File([new Uint8Array(3 * 1024 * 1024)], "logo.png", { type: "image/png" }));
    const r = await app.request("/v1/attachments", { method: "POST", headers: boss.auth, body: logo });
    expect(r.status).toBe(413);
  });
});

describe("附件接收边界（PR #2 复审 1）", () => {
  const B = "----tvboundary";
  const part = (name: string, value: string | Uint8Array, file?: string) =>
    Buffer.concat([
      Buffer.from(`--${B}\r\nContent-Disposition: form-data; name="${name}"${file ? `; filename="${file}"\r\nContent-Type: text/plain` : ""}\r\n\r\n`),
      typeof value === "string" ? Buffer.from(value) : Buffer.from(value),
      Buffer.from("\r\n"),
    ]);
  const end = Buffer.from(`--${B}--\r\n`);
  const files = async () => (await readdir(config.storageDir, { recursive: true, withFileTypes: true }).catch(() => [])).filter((d) => d.isFile()).length;
  const rows = async () => Number((await admin((c) => c.query<{ n: string }>("SELECT count(*) AS n FROM app.attachments"))).rows[0]!.n);
  // 不带 Content-Length 的流式请求体（分块），模拟客户端谎报 / 不报长度
  const send = (who: Client, chunks: Buffer[], failAfter?: number) =>
    app.request("/v1/attachments", {
      method: "POST",
      headers: { ...who.auth, "content-type": `multipart/form-data; boundary=${B}` },
      body: new ReadableStream({
        start(ctl) {
          chunks.forEach((c, i) => (failAfter !== undefined && i >= failAfter ? undefined : ctl.enqueue(new Uint8Array(c))));
          if (failAfter !== undefined) ctl.error(new Error("客户端断开"));
          else ctl.close();
        },
      }),
      duplex: "half",
    } as RequestInit);

  it("正常文件落盘一份、记一行；超限、表单后半段不合法、中途断开都不留文件和记录", async () => {
    const boss = await as("a", "admin");
    const lead = await j<{ data: { id: string } }>(await boss.post("/v1/records/leads", { name: "接收边界", source: "exhibition" }));
    const head = [part("object", "leads"), part("recordId", lead.data.id)];
    const [f0, r0] = [await files(), await rows()];

    const okRes = await send(boss, [...head, part("file", "hello", "a.txt"), end]);
    expect(okRes.status).toBe(201);
    expect([await files(), await rows()]).toEqual([f0 + 1, r0 + 1]);

    // 文件本身没超，但后面再塞一个 21MB 的多余文件：整个请求体超限
    const big = new Uint8Array(21 * 1024 * 1024);
    const tooBig = await send(boss, [...head, part("file", "hello", "a.txt"), part("extra", big, "b.bin"), end]);
    expect(tooBig.status).toBe(413);
    // 文件后面跟一个超长字段：表单整体不合法，文件不落盘
    const badTail = await send(boss, [...head, part("file", "hello", "a.txt"), part("note", "x".repeat(500)), end]);
    expect(badTail.status).toBe(400);
    // 文件传到一半客户端断开
    const aborted = await send(boss, [...head, part("file", new Uint8Array(512 * 1024), "c.bin"), part("file2", "y"), end], 3);
    expect(aborted.status).toBeGreaterThanOrEqual(400);

    expect([await files(), await rows()]).toEqual([f0 + 1, r0 + 1]);
    const tmp = await readdir(`${config.storageDir}/.tmp`).catch(() => []);
    expect(tmp).toEqual([]);
  });

  // 先发字段和一截文件（服务端此时已核对过目标），停一下做手脚，再发剩下的
  const sendWithPause = (who: Client, head: Buffer[], tail: Buffer[], meanwhile: () => Promise<unknown>) =>
    app.request("/v1/attachments", {
      method: "POST",
      headers: { ...who.auth, "content-type": `multipart/form-data; boundary=${B}` },
      body: new ReadableStream({
        async start(ctl) {
          for (const c of head) ctl.enqueue(new Uint8Array(c));
          await new Promise((r) => setTimeout(r, 300));
          await meanwhile();
          for (const c of tail) ctl.enqueue(new Uint8Array(c));
          ctl.close();
        },
      }),
      duplex: "half",
    } as RequestInit);
  const fileHead = (name: string) =>
    Buffer.from(`--${B}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: text/plain\r\n\r\nfirst-half `);
  const fileTail = [Buffer.from("second-half\r\n"), end];

  it("上传过程中目标记录被删、成员被停用：登记时复核失败，不留文件和记录", async () => {
    const boss = await as("a", "admin");
    const { who: rep, id: repId } = await ownOnly(boss);
    const lead = await j<{ data: { id: string } }>(await rep.post("/v1/records/leads", { name: "上传中被删", source: "exhibition" }));
    const [f0, r0] = [await files(), await rows()];
    const gone = await sendWithPause(rep, [part("object", "leads"), part("recordId", lead.data.id), fileHead("a.txt")], fileTail, () =>
      admin((c) => c.query("UPDATE app.leads SET deleted_at = now() WHERE id = $1", [lead.data.id])),
    );
    expect(gone.status).toBe(404);
    const lead2 = await j<{ data: { id: string } }>(await rep.post("/v1/records/leads", { name: "上传中被停用", source: "exhibition" }));
    const disabled = await sendWithPause(rep, [part("object", "leads"), part("recordId", lead2.data.id), fileHead("b.txt")], fileTail, () =>
      admin((c) => c.query("UPDATE app.memberships SET status = 'disabled' WHERE user_id = $1", [repId])),
    );
    expect(disabled.status).toBe(403);
    expect([await files(), await rows()]).toEqual([f0, r0]);
    expect(await readdir(`${config.storageDir}/.tmp`).catch(() => [])).toEqual([]);
  });

  it("上传期间公司更新数据规则，登记按更新后的规则决定是否保留附件", async () => {
    const boss = await as("a", "admin");
    const { who: rep, id } = await ownOnly(boss);
    const lead = await j<{ data: { id: string } }>(await rep.post("/v1/records/leads", { name: "权限复核", source: "exhibition" }));
    const [f0, r0] = [await files(), await rows()];
    const result = await sendWithPause(rep, [part("object", "leads"), part("recordId", lead.data.id), fileHead("rule.txt")], fileTail, async () => {
      const response = await boss.post("/v1/data-rules", {
        key: `upload-${randomUUID().slice(0, 12)}`,
        name: "上传期间更新编辑范围",
        object: "leads",
        kind: "restrict",
        userIds: [id],
        roleIds: [],
        ops: { edit: { type: "filter", filter: { field: "source", op: "eq", value: "website" } } },
      });
      expect(response.status).toBe(201);
    });
    expect(result.status).toBe(403);
    expect([await files(), await rows()]).toEqual([f0, r0]);
    expect(await readdir(`${config.storageDir}/.tmp`).catch(() => [])).toEqual([]);
  });

  it("上传时限：卡住的连接到点中止，记一条中止原因，临时文件删掉", async () => {
    const aborted: string[] = [];
    const req = new Request("http://local/v1/attachments", {
      method: "POST",
      headers: { "content-type": `multipart/form-data; boundary=${B}` },
      body: new ReadableStream({ start: (ctl) => ctl.enqueue(new Uint8Array(Buffer.concat([part("object", "leads"), fileHead("slow.txt")]))) }), // 之后再不发
      duplex: "half",
    } as RequestInit);
    const started = Date.now();
    await expect(
      receiveUpload(req, 1024 * 1024, async () => ({ maxBytes: 1024, maxLabel: "1KB" }), {
        timeoutMs: 300,
        onAbort: (r, bytes) => aborted.push(`${r}:${bytes}`),
      }),
    ).rejects.toMatchObject({ code: "UPLOAD_TIMEOUT" });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(aborted).toHaveLength(1);
    expect(aborted[0]).toMatch(/^UPLOAD_TIMEOUT:\d+$/);
    expect(await readdir(`${config.storageDir}/.tmp`).catch(() => [])).toEqual([]);
  });
});
