// 外壳：侧栏 + 顶栏 + 主区滚动容器（结构和类名照原版）。页面用 usePage 设置面包屑。
import { QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { setLocale } from "../i18n";
import { TENANT_MISMATCH_EVENT } from "../lib/api";
import { retireQueryClient, tenantQueryClient } from "../lib/query";
import { onSessionChangedElsewhere, useMe } from "../lib/session";
import { N } from "../ui/noco.gen";
import { Header, type Crumb } from "./Header";
import { appNav, profileNav, settingsNav, visible } from "./nav";
import { Sidebar } from "./Sidebar";

const CrumbContext = createContext<(c: Crumb[]) => void>(() => {});

/** 页面声明自己的面包屑和标签页标题。 */
export function usePage(crumbs: Crumb[]) {
  const set = useContext(CrumbContext);
  const key = JSON.stringify(crumbs);
  useEffect(() => {
    const list = JSON.parse(key) as Crumb[];
    set(list);
    document.title = `${list[list.length - 1]?.label ?? "Tradvoy"} · Tradvoy`;
  }, [key, set]);
}

export function AppShell({ mode }: { mode: "app" | "settings" | "profile" }) {
  const { data: me, isLoading } = useMe();
  const location = useLocation();
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  // 每家公司一个缓存客户端（公司 id 固定在查询键里）；换公司时旧的整体丢弃
  const tenantKey = me?.tenant?.id ?? "platform";
  const tenantClient = useMemo(() => tenantQueryClient(tenantKey), [tenantKey]);
  useEffect(() => () => retireQueryClient(tenantClient), [tenantClient]);
  const appearance = me?.user.appearance as { mode?: string; density?: string } | undefined;
  const theme = appearance?.mode ?? "system";
  const density = appearance?.density === "default" ? "default" : "compact";
  useEffect(() => {
    const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.dataset.theme = density; // 原版默认紧凑
    const lng = me?.user.locale ?? me?.tenant?.defaultLocale ?? "zh-CN";
    document.documentElement.lang = lng;
    void setLocale(lng);
  }, [theme, density, me?.user.locale, me?.tenant?.defaultLocale]);
  // 别的标签页切了公司 / 退出，或服务端回 TENANT_MISMATCH：整页回首页，丢掉旧公司的界面、缓存和没提交的表单。
  useEffect(() => {
    const reload = () => window.location.replace("/");
    window.addEventListener(TENANT_MISMATCH_EVENT, reload);
    const off = onSessionChangedElsewhere(reload);
    return () => {
      window.removeEventListener(TENANT_MISMATCH_EVENT, reload);
      off();
    };
  }, []);
  if (isLoading) return null;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  const ctx = { approvalsEnabled: Boolean(me.tenant?.approvalsEnabled), isAdmin: me.role?.key === "admin", isPlatformAdmin: me.user.isPlatformAdmin };
  // 系统设置只给管理员；平台公司开通只给平台管理员
  if (mode === "settings" && !(location.pathname === "/platform" ? ctx.isPlatformAdmin : ctx.isAdmin)) return <Navigate to="/" replace />;
  const groups = visible(mode === "app" ? appNav : mode === "profile" ? profileNav : settingsNav, ctx);
  return (
    <CrumbContext.Provider value={setCrumbs}>
      <div
        data-slot="sidebar-wrapper"
        className={N.wrapper}
        style={{ "--sidebar-width": "calc(var(--spacing) * 64)", "--sidebar-width-icon": "calc(var(--spacing) * 12)" } as React.CSSProperties}
      >
        {!collapsed && <Sidebar groups={groups} mode={mode} />}
        <div className={N.column}>
          <Header crumbs={crumbs} onToggle={() => setCollapsed(!collapsed)} />
          <div className={N.scroll}>
            <main className={N.main}>
              <div className={N.mainInner}>
                {/* 按公司挂载：切公司后页面和表单状态整体重建 */}
                <QueryClientProvider client={tenantClient}>
                  <Outlet key={tenantKey} />
                </QueryClientProvider>
              </div>
            </main>
          </div>
        </div>
      </div>
    </CrumbContext.Provider>
  );
}
