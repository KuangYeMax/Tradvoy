// 外壳：侧栏 + 顶栏 + 主区滚动容器（结构和类名照原版）。页面用 usePage 设置面包屑。
import { createContext, useContext, useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { setLocale } from "../i18n";
import { useMe } from "../lib/session";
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
                <Outlet />
              </div>
            </main>
          </div>
        </div>
      </div>
    </CrumbContext.Provider>
  );
}
