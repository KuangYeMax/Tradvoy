// 前端纯函数：设备名解析、选项徽标颜色（照原版）。
import { describe, expect, it } from "vitest";
import { describeAgent } from "../web/src/lib/agent.ts";
import { badgeVariant } from "../web/src/lib/badge.ts";

describe("describeAgent", () => {
  it("认出常见浏览器和系统", () => {
    expect(describeAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toEqual({
      label: "Chrome · Linux",
      mobile: false,
    });
    expect(describeAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0").label).toBe("Edge · Windows");
    expect(describeAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1")).toEqual({
      label: "Safari · iOS",
      mobile: true,
    });
  });
  it("认不出就返回空", () => {
    expect(describeAgent(null).label).toBeNull();
    expect(describeAgent("node").label).toBeNull();
  });
});

describe("badgeVariant", () => {
  const o = (set: string, key: string, kind = "open", color = "default") => ({ set, key, kind, color, builtin: true });
  it("内置状态照原版：进行中蓝、培育中橙、成交绿、无效红、潜在客户灰", () => {
    expect(badgeVariant(o("leadStatus", "working", "open", "orange"))).toBe("info");
    expect(badgeVariant(o("leadStatus", "nurturing", "open", "purple"))).toBe("warning");
    expect(badgeVariant(o("leadStatus", "converted", "converted"))).toBe("success");
    expect(badgeVariant(o("leadStatus", "invalid", "invalid"))).toBe("destructive");
    expect(badgeVariant(o("companyStatus", "prospect", "open", "blue"))).toBe("outline");
    expect(badgeVariant(o("stage", "paused", "paused"))).toBe("warning");
  });
  it("自建选项按颜色", () => {
    expect(badgeVariant(o("stage", "sample", "open", "green"))).toBe("success");
    expect(badgeVariant(undefined)).toBe("outline");
  });
});
