// 密码规则（A-06）：公司管理员在 设置 → 安全 里设；默认至少 8 位。
import { AppError } from "../../http/errors.ts";

export type PasswordPolicy = { minLength: number; requireLetterAndDigit: boolean };
export const defaultPolicy: PasswordPolicy = { minLength: 8, requireLetterAndDigit: false };

export function policyOf(settings: Record<string, unknown> | undefined): PasswordPolicy {
  const p = (settings?.passwordPolicy ?? {}) as Partial<PasswordPolicy>;
  return { ...defaultPolicy, ...p };
}

export function assertPassword(pw: string, policy: PasswordPolicy): void {
  if (pw.length < policy.minLength) throw new AppError("PASSWORD_TOO_WEAK", { rule: `至少 ${policy.minLength} 位` });
  if (policy.requireLetterAndDigit && !(/[A-Za-z]/.test(pw) && /\d/.test(pw)))
    throw new AppError("PASSWORD_TOO_WEAK", { rule: "同时包含字母和数字" });
}
