// 顶栏：收起导航、面包屑、切换公司（新增）、问 AI、账户菜单。原版的「演示模式」徽标按设计稿去掉。
import { Fragment } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../lib/api";
import { useMe, useResetSession } from "../lib/session";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";
import { Logo } from "./Logo";
import { Menu, useMenu, type MenuEntry } from "./Menu";

export type Crumb = { label: string; to?: string };

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
}

function TenantSwitcher() {
  const { data: me } = useMe();
  const menu = useMenu();
  const reset = useResetSession();
  const navigate = useNavigate();
  if (!me?.tenant && !me?.user.isPlatformAdmin) return null;
  const isAdmin = me.role?.key === "admin";
  const entries: MenuEntry[] = [
    { label: "切换公司" },
    ...me.tenants.map((t) => ({
      text: t.name,
      icon: "building-2",
      right: (
        <>
          <span className="text-xs text-muted-foreground">{t.roleName}</span>
          {t.id === me.tenant?.id && <Icon name="check" className="size-4 text-primary" />}
        </>
      ),
      onSelect: async () => {
        if (t.id === me.tenant?.id) return;
        await api.post("/v1/auth/switch-tenant", { tenantId: t.id });
        reset();
        navigate("/");
      },
    })),
    ...(isAdmin
      ? ([
          "-",
          { text: "公司信息", icon: "settings", onSelect: () => navigate("/settings/company") },
          { text: "邀请成员", icon: "user-plus", onSelect: () => navigate("/settings/users?invite=1") },
        ] as MenuEntry[])
      : []),
    ...(me.user.isPlatformAdmin
      ? ([
          "-",
          {
            text: "平台管理：公司开通",
            icon: "shield",
            right: <span className="text-xs text-muted-foreground">平台管理员</span>,
            onSelect: () => navigate("/platform"),
          },
        ] as MenuEntry[])
      : []),
  ];
  return (
    <div className="relative" ref={menu.ref}>
      <button
        type="button"
        data-slot="button"
        className={`${N.c_btnOutline} tv-tenant`}
        aria-label="切换公司"
        aria-expanded={menu.open}
        onClick={() => menu.setOpen(!menu.open)}
      >
        <Icon name="building-2" />
        <span>{me.tenant?.name ?? "未进入公司"}</span>
        <Icon name="chevron-down" className="text-muted-foreground" />
      </button>
      {menu.open && <Menu entries={entries} onClose={() => menu.setOpen(false)} />}
    </div>
  );
}

function AccountMenu() {
  const { data: me } = useMe();
  const menu = useMenu();
  const reset = useResetSession();
  const navigate = useNavigate();
  if (!me) return null;
  const entries: MenuEntry[] = [
    { label: `${me.user.name} · ${me.user.email}` },
    { text: "个人设置", icon: "user", onSelect: () => navigate("/profile") },
    ...(me.role?.key === "admin" ? [{ text: "系统设置", icon: "settings", onSelect: () => navigate("/settings") }] : []),
    "-",
    {
      text: "退出登录",
      icon: "log-out",
      onSelect: async () => {
        await api.post("/v1/auth/logout");
        reset();
        navigate("/login");
      },
    },
  ];
  return (
    <div className="relative" ref={menu.ref}>
      <button
        type="button"
        data-slot="dropdown-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        aria-label="打开账户菜单"
        className={N.accountButton}
        onClick={() => menu.setOpen(!menu.open)}
      >
        <span className={N.accountAvatar}>{initials(me.user.name)}</span>
      </button>
      {menu.open && <Menu entries={entries} onClose={() => menu.setOpen(false)} />}
    </div>
  );
}

export function Header({ crumbs, onToggle }: { crumbs: Crumb[]; onToggle: () => void }) {
  const parent = crumbs.length > 1 ? crumbs[crumbs.length - 2] : undefined;
  return (
    <header className={N.header}>
      <div className={N.headerLeft}>
        <button type="button" data-slot="button" aria-label="收起导航" className={N.collapseButton} onClick={onToggle}>
          <Icon name="panel-left" />
        </button>
        <div className={N.mobileLogo}>
          <Logo />
        </div>
        <div className={N.headerSpacer} />
        <nav aria-label="面包屑" data-slot="breadcrumb" className={N.breadcrumb}>
          <ol data-slot="breadcrumb-list" className={N.breadcrumbList}>
            {parent?.to && (
              <li data-slot="breadcrumb-item" className={N.breadcrumbBack}>
                <Link data-slot="breadcrumb-link" aria-label={`返回${parent.label}`} className={N.breadcrumbBackLink} to={parent.to}>
                  <Icon name="chevron-left" />
                </Link>
              </li>
            )}
            {crumbs.map((c, i) => (
              <Fragment key={i}>
                {i > 0 && (
                  <li data-slot="breadcrumb-separator" role="presentation" aria-hidden="true" className={N.breadcrumbSeparator}>
                    <Icon name="chevron-right" />
                  </li>
                )}
                <li data-slot="breadcrumb-item" className={i === crumbs.length - 1 ? "inline-flex items-center gap-1.5 min-w-0" : N.breadcrumbItem}>
                  {i < crumbs.length - 1 && c.to ? (
                    <Link data-slot="breadcrumb-link" className={N.breadcrumbLink} to={c.to}>
                      {c.label}
                    </Link>
                  ) : (
                    <span data-slot="breadcrumb-page" role="link" aria-disabled="true" aria-current="page" className={N.breadcrumbPage}>
                      {c.label}
                    </span>
                  )}
                </li>
              </Fragment>
            ))}
          </ol>
        </nav>
      </div>
      <div className={N.headerRight} data-testid="header-actions">
        <TenantSwitcher />
        <div className={N.askAiOuter} data-header-action="crm-assistant">
          <button type="button" data-slot="tooltip-trigger" aria-label="问 AI" title="问 AI（AI 助手随 M4 交付）" className={N.askAiButton}>
            <Icon name="sparkles" />
          </button>
        </div>
        <AccountMenu />
      </div>
    </header>
  );
}
