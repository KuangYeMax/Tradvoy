// 弹出层（原型 tv-menu / tv-pop 样式）：挂到 body，按触发元素定位（下方放不下就翻到上方），点外面或 Esc 关。
// 下拉框、筛选、列配置等都用它，不会被表格、弹窗的 overflow 裁掉。
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useOverlayHost } from "./overlayHost";

type Props = {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: "start" | "end";
  matchWidth?: boolean;
  className?: string;
};

export function Popover({ anchor, open, onClose, children, align = "start", matchWidth, className = "tv-menu" }: Props) {
  const host = useOverlayHost();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth?: number; maxHeight: number }>();
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const place = () => {
      const r = anchor.current!.getBoundingClientRect();
      const h = ref.current?.offsetHeight ?? 0;
      const w = ref.current?.offsetWidth ?? 0;
      const below = window.innerHeight - r.bottom - 8;
      const up = below < Math.min(h, 240) && r.top > below;
      const left = align === "end" ? Math.max(8, r.right - w) : Math.min(r.left, window.innerWidth - w - 8);
      setPos({
        top: up ? Math.max(8, r.top - 4 - h) : r.bottom + 4,
        left,
        minWidth: matchWidth ? r.width : undefined,
        maxHeight: Math.max(160, up ? r.top - 16 : below),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchor, align, matchWidth]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
        return;
      }
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close, true);
    };
  }, [open, onClose, anchor]);
  if (!open) return null;
  return createPortal(
    <div
      ref={ref}
      className={`${className} fixed z-50 overflow-y-auto`}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, minWidth: pos?.minWidth, maxHeight: pos?.maxHeight }}
    >
      {children}
    </div>,
    host,
  );
}
