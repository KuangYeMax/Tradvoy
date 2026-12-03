// 弹出菜单（原型 tv-menu 样式）：点按钮开，点外面或按 Esc 关。
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../ui/icons";

export type MenuEntry =
  "-" | { label: string } | { text: string; icon?: string; right?: ReactNode; onSelect?: () => void; danger?: boolean; keepOpen?: boolean };

export function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return { open, setOpen, ref };
}

export function Menu({ entries, onClose, header }: { entries: MenuEntry[]; onClose: () => void; header?: ReactNode }) {
  const items = entries.map((e, i) => {
    if (e === "-") return <div key={i} className="tv-menu-sep" />;
    if ("label" in e)
      return (
        <div key={i} className="tv-menu-label">
          {e.label}
        </div>
      );
    const pick = () => {
      if (!e.keepOpen) onClose();
      e.onSelect?.();
    };
    return (
      <div
        key={i}
        role="menuitem"
        tabIndex={0}
        className={`tv-menu-item ${e.danger ? "text-destructive" : ""}`}
        onClick={pick}
        onKeyDown={(k) => k.key === "Enter" && pick()}
      >
        {e.icon && <Icon name={e.icon} />}
        <span className="flex-1">{e.text}</span>
        {e.right}
      </div>
    );
  });
  return (
    <div className="tv-menu absolute top-full right-0 z-50 mt-1" role={header ? undefined : "menu"}>
      {header}
      {header ? <div role="menu">{items}</div> : items}
    </div>
  );
}
