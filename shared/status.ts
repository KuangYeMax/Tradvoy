// 进入哪类状态 / 阶段时必须选原因（前后端共用）：键是选项的 kind，值是原因字段。
import type { ObjectKey } from "./permissions.ts";

export const STATUS_REASONS: Partial<Record<ObjectKey, Partial<Record<string, string>>>> = {
  leads: { invalid: "invalidReasonId" },
  companies: { churned: "churnReasonId" },
  opportunities: { lost: "lostReasonId", paused: "pauseReasonId" },
};
