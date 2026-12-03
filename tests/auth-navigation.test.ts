import { describe, expect, it } from "vitest";
import { ApiError } from "../web/src/lib/api.ts";
import { authFeedback } from "../web/src/lib/auth-feedback.ts";
import { afterLogin, inviteFragment } from "../web/src/lib/auth-navigation.ts";

describe("邀请和登录页面的交接", () => {
  const fragment = `#${"a".repeat(43)}`;
  it("只在邀请页面交接片段，不把它拼进查询参数", () => {
    expect(inviteFragment(fragment)).toBe(fragment);
    expect(afterLogin("/invite", fragment)).toBe(`/invite${fragment}`);
    expect(afterLogin("/settings/users?invite=1", fragment)).toBe("/settings/users?invite=1");
    expect(afterLogin("/invite", "#过期链接")).toBe("/invite");
  });
  it("中英文浏览器看到的三类认证错误都与中文表单一致", () => {
    expect(authFeedback(new ApiError(401, "AUTH_INVALID_CREDENTIALS", "Incorrect username or password"), "")).toMatch(/密码/);
    expect(authFeedback(new ApiError(400, "AUTH_WRONG_PASSWORD", "The current password is incorrect"), "")).toBe("当前密码不正确");
    expect(authFeedback(new ApiError(404, "INVITATION_INVALID", "This invitation is no longer valid"), "")).toMatch(/邀请链接已失效/);
  });
});
