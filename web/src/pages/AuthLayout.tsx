// 登录、接受邀请共用的左右布局（类名照原版登录页）。
import type { ReactNode } from "react";
import { Logo } from "../shell/Logo";
import { N } from "../ui/noco.gen";
import { LoginAside } from "./LoginAside";

export function AuthLayout({ title, sub, children }: { title: ReactNode; sub: ReactNode; children: ReactNode }) {
  return (
    <div className={N.loginRoot}>
      <div className={N.loginGrid}>
        <div className={N.loginLeft}>
          <div className={N.loginBrand}>
            <span className={N.loginBrandInner}>
              <Logo />
            </span>
          </div>
          <main className={N.loginMain}>
            <div className={N.loginBox}>
              <header className={N.loginHeader}>
                <h1 className={N.loginTitle}>{title}</h1>
                <p className={N.loginSub}>{sub}</p>
              </header>
              <div className={N.loginBody}>{children}</div>
            </div>
          </main>
        </div>
        <LoginAside />
      </div>
    </div>
  );
}
