// PR #3 复审：公司绑定白名单之外的入口在真实页面里可用——改密码（走公司密码策略，要带绑定）、公司 Logo 预览（受控请求取图）。
// 运行：服务在 TV_BASE（默认 8817），admin.a 是管理员。用临时成员改密码，结束时删掉；Logo 改完还原。
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { deflateSync } from "node:zlib";
const base = process.env.TV_BASE ?? "http://localhost:8817";
const shots = process.env.TV_SHOTS ?? "docs/screenshots";
const fail = (m: string) => {
  throw new Error(m);
};
const login = await fetch(`${base}/v1/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identifier: "admin.a@tradvoy.local", password: "Tradvoy#2026" }),
});
const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
const me = (await login.json()) as { tenant: { id: string } };
const h = { cookie, "x-tenant-id": me.tenant.id, "content-type": "application/json" };
const roles = (await (await fetch(`${base}/v1/roles`, { headers: h })).json()) as { data: { id: string; key: string }[] };
const tag = randomUUID().slice(0, 6);
const email = `pw.${tag}@example.com`;
const member = (await (
  await fetch(`${base}/v1/members`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ name: "改密码测试", email, password: "Start#2026a", roleId: roles.data.find((r) => r.key === "sales-representative")!.id }),
  })
).json()) as { userId: string };

const browser = await chromium.launch({ executablePath: `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` });
const errors: string[] = [];
try {
  // ── 改密码 ──
  const c1 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
  const p = await c1.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${base}/login`);
  await p.fill("input[name=identifier]", email);
  await p.fill("input[name=password]", "Start#2026a");
  await p.keyboard.press("Enter");
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  await p.goto(`${base}/profile`);
  await p.getByRole("button", { name: "修改密码" }).click();
  await p.locator("input[autocomplete=current-password]").fill("Start#2026a");
  await p.locator("input[autocomplete=new-password]").fill("Changed#2026b");
  const resP = p.waitForResponse((r) => r.url().endsWith("/v1/auth/password"));
  await p.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  const res = await resP;
  if (res.status() !== 200) fail(`改密码返回 ${res.status()} ${await res.text()}`);
  if (!res.request().headers()["x-tenant-id"]) fail("改密码请求没带公司绑定");
  await p.getByText("已修改密码").waitFor();
  await p.screenshot({ path: `${shots}/审查3-3-改密码成功.png` });
  const relog = await fetch(`${base}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: email, password: "Changed#2026b" }),
  });
  if (relog.status !== 200) fail(`新密码登录失败 ${relog.status}`);
  console.log("✓ 改密码：页面保存成功（请求带 X-Tenant-Id），新密码能登录");

  // ── Logo 预览 ──
  const tenant = (await (await fetch(`${base}/v1/tenant`, { headers: h })).json()) as { logoAttachmentId: string | null };
  const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
  const a = await c2.newPage();
  a.on("pageerror", (e) => errors.push(e.message));
  await a.goto(`${base}/login`);
  await a.fill("input[name=identifier]", "admin.a@tradvoy.local");
  await a.fill("input[name=password]", "Tradvoy#2026");
  await a.keyboard.press("Enter");
  await a.waitForURL((u) => !u.pathname.startsWith("/login"));
  await a.goto(`${base}/settings/company`);
  await a.locator("input[type=file]").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png(96, 32) });
  const img = a.locator("img[alt='公司 Logo']");
  await img.waitFor();
  const loaded = async () =>
    img.evaluate(
      (el: HTMLImageElement) =>
        new Promise<{ src: string; w: number }>((ok) =>
          el.complete ? ok({ src: el.src, w: el.naturalWidth }) : (el.onload = () => ok({ src: el.src, w: el.naturalWidth })),
        ),
    );
  const first = await loaded();
  if (!first.src.startsWith("blob:") || first.w !== 96) fail(`上传后预览没显示出来：${JSON.stringify(first)}`);
  await a.getByRole("button", { name: /保存/ }).first().click();
  await a.getByText("已保存公司信息").waitFor();
  await a.reload(); // 刷新页面后预览照样经受控请求取图
  await img.waitFor();
  const again = await loaded();
  if (!again.src.startsWith("blob:") || again.w !== 96) fail(`刷新后预览没显示出来：${JSON.stringify(again)}`);
  await a.screenshot({ path: `${shots}/审查3-4-Logo预览.png` });
  console.log("✓ Logo 预览：上传后、刷新后都经带绑定的请求显示（96×32）");
  await fetch(`${base}/v1/tenant`, { method: "PATCH", headers: h, body: JSON.stringify({ logoAttachmentId: tenant.logoAttachmentId }) });
} finally {
  await fetch(`${base}/v1/members/${member.userId}`, { method: "DELETE", headers: h });
  await browser.close();
}
if (errors.length) fail(`页面报错：${errors.join(" | ")}`);

/** 生成一张纯色 PNG（不依赖图片库）。 */
function png(w: number, hgt: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(hgt, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x3c)]);
  const raw = Buffer.concat(Array.from({ length: hgt }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
