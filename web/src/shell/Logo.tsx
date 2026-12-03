// 占位 Logo（正式 Logo 未定，按设计稿先用占位）。
import { Link } from "react-router";
import { N } from "../ui/noco.gen";

export function Logo() {
  return (
    <Link aria-label="Tradvoy 首页" className={N.logoLink} to="/">
      <span className="flex h-5 items-center gap-2" style={{ lineHeight: 1 }}>
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
          <path d="M3.2 6.2 12 2.2l8.8 4v11.6L12 21.8l-8.8-4z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path d="M7.2 8.4h9.6M12 8.4v9.2" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M7 15.6c2.6 1.6 7.4 1.6 10 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span style={{ fontSize: 19, letterSpacing: "-.02em" }}>
          <b style={{ fontWeight: 750 }}>Trad</b>
          <span style={{ fontWeight: 300 }}>voy</span>
        </span>
      </span>
    </Link>
  );
}
