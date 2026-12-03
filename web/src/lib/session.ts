// 当前登录身份（/v1/auth/me）。取到后把本标签页绑定到 me.tenant：之后的业务请求带这家公司的 X-Tenant-Id，查询缓存也按公司分区。
// 切公司：服务端切换 → 清空全部缓存 → 通知同源的其他标签页（它们整页回到首页，丢掉旧公司的界面和表单）。
import { useQuery } from "@tanstack/react-query";
import { api, ApiError, beginSwitch, bindTenant, endSwitch } from "./api";
import { rootQueryClient } from "./query";
import type { Me } from "./types";

export const meKey = ["me"] as const;
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("tv-session");

export function useMe() {
  return useQuery(
    {
      queryKey: meKey,
      queryFn: async () => {
        try {
          const me = await api.get<Me>("/v1/auth/me");
          bindTenant(me.tenant?.id ?? null);
          return me;
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            bindTenant(null);
            return null;
          }
          throw e;
        }
      },
      staleTime: 60_000,
    },
    rootQueryClient,
  ); // 身份放根客户端：公司页面里调用也读同一份
}

/** 公司资料、偏好等改完后刷新身份（根客户端）。 */
export const refreshMe = () => rootQueryClient.invalidateQueries({ queryKey: meKey });

/** 退出、接受邀请等身份变化后：清掉全部缓存重取。 */
export function useResetSession() {
  return () => {
    rootQueryClient.clear();
    channel?.postMessage({ type: "session" });
  };
}

/** 切到另一家公司：缓存（按公司分区）清空，本标签页重新绑定，其他标签页收到通知后整页刷新。 */
export function useSwitchTenant() {
  return async (tenantId: string) => {
    beginSwitch(); // 切换期间旧公司页面的请求不发、晚到的响应丢弃
    try {
      await api.post("/v1/auth/switch-tenant", { tenantId });
      bindTenant(tenantId);
      // 旧公司的缓存客户端由 AppShell 随公司切换丢弃；这里刷新身份
      await rootQueryClient.invalidateQueries({ queryKey: meKey });
    } finally {
      endSwitch();
    }
    channel?.postMessage({ type: "tenant", tenantId });
  };
}

/** 其他标签页切了公司 / 退出，或服务端回 TENANT_MISMATCH：整页回到首页，按会话当前公司重新加载。 */
export function onSessionChangedElsewhere(handler: () => void): () => void {
  const fn = () => handler();
  channel?.addEventListener("message", fn);
  return () => channel?.removeEventListener("message", fn);
}
