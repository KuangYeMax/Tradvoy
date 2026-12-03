import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { DEMO_PASSWORD } from "./fixtures.ts";

export const base = new URL(process.env.TV_BASE ?? "http://127.0.0.1:8817");
assert(["localhost", "127.0.0.1"].includes(base.hostname), "只允许隔离本地环境");
const executablePath = process.env.TV_CHROME;
assert(executablePath, "请指定 Chromium");
export const launchSavedViewBrowser = () => chromium.launch({ executablePath, args: ["--no-sandbox"] });
export async function login(page: Page, identifier: string) {
  await page.goto(new URL("/login", base).href);
  await page.locator('input[name="identifier"]').fill(identifier);
  await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname !== "/login");
  const me = (await (await page.request.get(new URL("/v1/auth/me", base).href)).json()) as { tenant: { id: string } };
  return { "x-tenant-id": me.tenant.id };
}
