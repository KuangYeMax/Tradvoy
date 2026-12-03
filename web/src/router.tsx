// 路由表。地址去掉原版的 /crm 前缀，其余照原版。
import { createBrowserRouter } from "react-router";
import { Login } from "./pages/Login";
import { Invite } from "./pages/Invite";
import { Placeholder } from "./pages/Placeholder";
import { Tenants } from "./pages/platform/Tenants";
import { Account } from "./pages/profile/Account";
import { ApiKeys } from "./pages/profile/ApiKeys";
import { Preferences } from "./pages/profile/Preferences";
import { Company } from "./pages/settings/Company";
import { General } from "./pages/settings/General";
import { Users } from "./pages/settings/Users";
import { AppShell } from "./shell/AppShell";

export const router = createBrowserRouter([
  { path: "/login", element: <Login /> },
  { path: "/invite", element: <Invite /> },
  {
    element: <AppShell mode="settings" />,
    children: [
      { path: "/settings", element: <General /> },
      { path: "/settings/company", element: <Company /> },
      { path: "/settings/options", lazy: () => import("./pages/settings/BusinessOptions").then((m) => ({ Component: m.BusinessOptions })) },
      { path: "/settings/users", element: <Users /> },
      { path: "/platform", element: <Tenants /> },
      { path: "/settings/*", element: <Placeholder /> },
    ],
  },
  {
    element: <AppShell mode="profile" />,
    children: [
      { path: "/profile", element: <Account /> },
      { path: "/profile/preferences", element: <Preferences /> },
      { path: "/profile/api-keys", element: <ApiKeys /> },
      { path: "/profile/*", element: <Placeholder /> },
    ],
  },
  {
    element: <AppShell mode="app" />,
    children: [
      { path: "/:object", lazy: () => import("./records/ListPage").then((m) => ({ Component: m.RecordListRoute })) },
      { path: "/:object/:id", lazy: () => import("./records/DetailPage").then((m) => ({ Component: m.RecordDetailRoute })) },
      { path: "*", element: <Placeholder /> },
    ],
  },
]);
