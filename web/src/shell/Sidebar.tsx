// 侧栏：结构和类名照原版快照；应用页和设置页两套导航共用这一个组件。
import { Link, useLocation } from "react-router";
import { Icon } from "../ui/icons";
import { useMe } from "../lib/session";
import { N } from "../ui/noco.gen";
import { Logo } from "./Logo";
import type { NavGroup } from "./nav";

const isActive = (to: string, path: string) => (["/", "/settings", "/profile"].includes(to) ? path === to : path === to || path.startsWith(to + "/"));

function Group({ group, path, mode }: { group: NavGroup; path: string; mode: "app" | "settings" | "profile" }) {
  const button = mode === "app" ? N.menuButtonApp : N.menuButtonSettings;
  return (
    <div data-slot="sidebar-group" data-sidebar="group" className={N.sidebarGroup} aria-label={group.label}>
      {group.label && (
        <div data-slot="sidebar-group-label" data-sidebar="group-label" className={N.sidebarGroupLabel}>
          {group.label}
        </div>
      )}
      <div data-slot="sidebar-group-content" data-sidebar="group-content" className={N.sidebarGroupContent}>
        <ul data-slot="sidebar-menu" data-sidebar="menu" className={N.sidebarMenu}>
          {group.items.map((item) => {
            const on = isActive(item.to, path);
            return (
              <li key={item.to} data-slot="sidebar-menu-item" data-sidebar="menu-item" className={N.sidebarMenuItem}>
                <Link
                  to={item.to}
                  data-slot="sidebar-menu-button"
                  data-sidebar="menu-button"
                  data-size="default"
                  {...(on ? { "data-active": "", "aria-current": "page" as const } : {})}
                  className={button}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                  {item.isNew && <span className="tv-new">新</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export function Sidebar({ groups, mode }: { groups: NavGroup[]; mode: "app" | "settings" | "profile" }) {
  const { pathname } = useLocation();
  const label = mode === "app" ? "应用导航" : mode === "profile" ? "个人设置导航" : "设置导航";
  return (
    <div className={N.sidebar} data-state="expanded" data-collapsible="" data-variant="sidebar" data-side="left" data-slot="sidebar">
      <div data-slot="sidebar-gap" className={N.sidebarGap} />
      <div data-slot="sidebar-container" data-side="left" className={N.sidebarContainer} role="complementary" aria-label={label}>
        <div data-sidebar="sidebar" data-slot="sidebar-inner" className={N.sidebarInner}>
          <div data-slot="sidebar-header" data-sidebar="header" className={N.sidebarHeader}>
            <Logo />
          </div>
          <div data-slot="sidebar-content" data-sidebar="content" className={N.sidebarContent}>
            {mode !== "app" && (
              <div data-slot="sidebar-group" data-sidebar="group" className={N.sidebarGroup}>
                <div data-slot="sidebar-group-content" data-sidebar="group-content" className={N.sidebarGroupContent}>
                  <ul data-slot="sidebar-menu" data-sidebar="menu" className={N.sidebarMenuLoose}>
                    <li data-slot="sidebar-menu-item" data-sidebar="menu-item" className={N.sidebarMenuItem}>
                      <Link to="/" data-slot="sidebar-menu-button" data-sidebar="menu-button" data-size="default" className={N.menuButtonBack}>
                        <Icon name="arrow-left" />
                        <span>返回</span>
                      </Link>
                    </li>
                  </ul>
                  {mode === "profile" && <ProfileCard />}
                </div>
              </div>
            )}
            <nav aria-label={label}>
              {groups.map((g, i) => (
                <Group key={g.label ?? i} group={g} path={pathname} mode={mode} />
              ))}
            </nav>
          </div>
          <div data-slot="sidebar-footer" data-sidebar="footer" className={N.sidebarFooter}>
            <div className={N.footerRow}>
              <span className={N.footerIcon} data-slot="tooltip-trigger">
                <Icon name="shield-check" className="size-4" />
              </span>
              <div className={N.footerText}>
                <p className={N.footerTitle}>AI + Tradvoy</p>
                <p className={N.footerSub}>外贸团队的 AI 工作台</p>
                <p className={N.footerVersion} title="Tradvoy v0.1.0 · © 2026 况野">
                  Tradvoy v0.1.0 · © 2026 况野
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// 个人设置侧栏顶部的本人卡片（原版 38）
function ProfileCard() {
  const { data: me } = useMe();
  if (!me) return null;
  const initials = me.user.name.slice(0, 2).toUpperCase();
  return (
    <div className="mt-1 flex items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2">
      <span className="size-8 shrink-0">
        <span className={N.accountAvatar}>{initials}</span>
      </span>
      <span className="grid min-w-0 leading-tight">
        <span className="truncate text-sm font-medium">{me.user.name}</span>
        <span className="truncate text-xs text-muted-foreground">个人设置</span>
      </span>
    </div>
  );
}
