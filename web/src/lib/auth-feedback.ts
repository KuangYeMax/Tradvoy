import { errorMessage } from "../../../shared/errors.ts";
import { ApiError } from "./api.ts";

// 登录和邀请当前是中文页面；浏览器或账号语言不同也要使用同一份中文错误文案。
export function authFeedback(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  const { code } = error;
  if (code === "AUTH_INVALID_CREDENTIALS" || code === "AUTH_WRONG_PASSWORD" || code === "INVITATION_INVALID") return errorMessage(code, "zh-CN");
  return error.message;
}
