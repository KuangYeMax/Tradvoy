// 页面骨架：标题、说明、右上角操作（类名照原版 section/header）。
import type { ReactNode } from "react";
import { N } from "./noco.gen";

export function Page({ title, desc, actions, children }: { title: ReactNode; desc?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className={N.page}>
      <header className={N.pageHeader}>
        <div className={N.pageHeading}>
          <h1 className={N.pageTitle}>{title}</h1>
          {desc && <p className={N.pageDesc}>{desc}</p>}
        </div>
        {actions && <div className={N.pageActions}>{actions}</div>}
      </header>
      {children}
    </section>
  );
}
