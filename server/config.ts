// 运行配置：只从环境变量读（.env 由 scripts/make-env.sh 生成，不进仓库）。缺必填项时启动即报错。
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");

function loadDotEnv() {
  const file = resolve(root, ".env");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
loadDotEnv();

const env = (key: string, fallback?: string): string => {
  const v = process.env[key];
  if (v !== undefined && v !== "") return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`缺少环境变量 ${key}（见 .env.example）`);
};

export const config = {
  root,
  port: Number(env("TV_PORT", "8817")),
  publicOrigin: env("TV_PUBLIC_ORIGIN", "http://localhost:8817"),
  logLevel: env("TV_LOG_LEVEL", "info"),
  /** 前面有反向代理时设 1：登录设备的 IP 取 X-Forwarded-For 第一个 */
  trustProxy: process.env.TV_TRUST_PROXY === "1",
  storageDir: resolve(root, env("TV_STORAGE_DIR", "./storage")),
  pg: {
    host: env("TV_PGHOST", resolve(root, ".pgrun")),
    port: Number(env("TV_PGPORT", "55447")),
    database: env("TV_DB", "tradvoy_dev"),
    testDatabase: env("TV_TEST_DB", "tradvoy_test"),
    superuser: env("TV_PGSUPERUSER", "postgres"),
    superPassword: process.env.TV_PGSUPERPASSWORD || undefined,
    appPassword: () => env("TV_APP_PASSWORD"),
  },
  masterKey: () => env("TV_MASTER_KEY"),
  session: { ttlSeconds: 7 * 24 * 3600, cookie: "tv_session" },
};
