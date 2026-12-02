// 结构化日志（JSON）。每条请求日志带 tenantId 和 requestId；密钥、密码、令牌、邮件正文一律脱敏。
import pino from "pino";
import { config } from "../config.ts";

export const redactPaths = [
  "password",
  "*.password",
  "newPassword",
  "*.newPassword",
  "currentPassword",
  "*.currentPassword",
  "token",
  "*.token",
  "apiKey",
  "*.apiKey",
  "authorization",
  "*.authorization",
  "headers.cookie",
  "*.headers.cookie",
  "body",
  "*.body",
  "secret",
  "*.secret",
];

export const logger = pino({
  level: config.logLevel,
  base: { service: "tradvoy" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: { paths: redactPaths, censor: "[已脱敏]" },
});
export type Logger = typeof logger;
