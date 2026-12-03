// 还没交付的页面：说明在哪个里程碑交付（入口照原版保留，避免侧栏和原版对不上）。
import { Navigate, useLocation } from "react-router";
import { useMe } from "../lib/session";
import { usePage } from "../shell/AppShell";
import { appNav, profileNav, settingsNav } from "../shell/nav";
import { Page } from "../ui/page";

const milestone: [RegExp, string][] = [
  [/^\/(leads|companies|contacts|opportunities|tasks)/, "M1"],
  [/^\/(approvals|reports|dashboards|inbox)|^\/settings\/(options|fields|validation|unique|trash|approval-flow)/, "M2"],
  [/^\/(mail|whatsapp)|^\/settings\/(mail|notifications|intake|mail-rules)|^\/profile\/(mail|notifications)/, "M3"],
  [/^\/(agent-work|guidance)|^\/settings\/(agents|models|skills|usage)|^\/profile\/agents/, "M4"],
];

export function Placeholder() {
  const { pathname } = useLocation();
  const { data: me } = useMe();
  const all = [...appNav, ...settingsNav, ...profileNav].flatMap((g) => g.items);
  const item = all.find((i) => i.to === pathname);
  const area = pathname.startsWith("/settings")
    ? { label: "系统设置", to: "/settings" }
    : pathname.startsWith("/profile")
      ? { label: "个人设置", to: "/profile" }
      : undefined;
  usePage([...(area ? [area] : []), { label: item?.label ?? (pathname === "/" ? "工作台" : "没有这个页面") }]);
  if (pathname === "/" && me && !me.tenant && me.user.isPlatformAdmin) return <Navigate to="/platform" replace />;
  const m = milestone.find(([re]) => re.test(pathname))?.[1] ?? "后续里程碑";
  return (
    <Page
      title={item?.label ?? (pathname === "/" ? "工作台" : "没有这个页面")}
      desc={item || pathname === "/" ? `这一页按计划在 ${m} 交付。` : "地址不对，或这一页不存在。"}
    />
  );
}
