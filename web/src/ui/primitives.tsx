// 基础组件：类名全部来自原版（noco.gen.ts），只负责结构和交互。
import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { useOverlayHost } from "./overlayHost";
import { Icon } from "./icons";
import { N } from "./noco.gen";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const variants = { primary: N.c_btnPrimary, save: N.c_btnSave, outline: N.c_btnOutline, cancel: N.c_btnCancel, ghost: N.c_btnIconGhost, dark: N.c_btnDark };
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants; icon?: string; small?: boolean; danger?: boolean };
export function Button({ variant = "primary", icon, small, danger, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} data-slot="button" className={cx(variants[variant], small && "tv-btn-sm", danger && "tv-danger", className)} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function IconButton({ icon, label, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string }) {
  return (
    <button type="button" data-slot="button" aria-label={label} title={label} className={cx(N.c_btnIconGhost, className)} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input data-slot="input" className={cx(N.c_input, className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea data-slot="textarea" className={cx(N.c_textarea, className)} {...rest} />;
}

/** 关着时和原版下拉一模一样；展开用系统列表（M0 先这样，键盘和读屏都可用）。 */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  const state = checked ? { "data-checked": "" } : { "data-unchecked": "" };
  return (
    <span
      role="switch"
      tabIndex={0}
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-slot="switch"
      data-size="default"
      {...state}
      className={N.t_switchOn_switch}
      onClick={() => !disabled && onChange(!checked)}
      onKeyDown={(e) => {
        if (!disabled && (e.key === " " || e.key === "Enter")) {
          e.preventDefault();
          onChange(!checked);
        }
      }}
    >
      <span data-slot="switch-thumb" {...state} className={N.t_switchOn_switch_thumb} />
    </span>
  );
}

const badgeClass = {
  outline: N.c_badge_outline,
  success: N.c_badge_success,
  warning: N.c_badge_warning,
  info: N.c_badge_info,
  destructive: N.c_badge_destructive,
  ai: N.c_badge_ai,
};
export function Badge({ variant = "outline", children }: { variant?: keyof typeof badgeClass; children: ReactNode }) {
  return (
    <span data-slot="badge" data-variant={variant} className={badgeClass[variant]}>
      {children}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx(N.c_label, className)}>
      <span className="font-medium">{label}</span>
      {children}
      {error ? <span className="text-xs text-destructive">{error}</span> : hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export function Card({
  title,
  desc,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  desc?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div data-slot="card" data-size="default" className={cx(N.c_card, className)}>
      {title && (
        <div data-slot="card-header" className={N.c_card_header}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div data-slot="card-title" className={N.c_card_title}>
                {title}
              </div>
              {desc && <div className="mt-1 text-sm text-muted-foreground">{desc}</div>}
            </div>
            {actions}
          </div>
        </div>
      )}
      <div data-slot="card-content" className={N.c_card_content}>
        {children}
      </div>
    </div>
  );
}

export function Dialog({
  title,
  onClose,
  children,
  footer,
  width = 512,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const host = useOverlayHost();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // 挂到 body 上：放在批量条这类有 transform 的容器里时，fixed 定位不会跟着容器跑出视野
  return createPortal(
    <div className="tv-layer">
      <div data-slot="dialog-overlay" data-open="" className={N.c_dialog_overlay} onClick={onClose} />
      <div role="dialog" aria-modal="true" data-slot="dialog-content" data-open="" className={cx(N.c_dialog_content, "tv-dlg")} style={{ maxWidth: width }}>
        <div data-slot="dialog-header" className={N.c_dialog_header}>
          <h2 data-slot="dialog-title" className={N.c_dialog_title}>
            {title}
          </h2>
        </div>
        {children}
        {footer && (
          <div data-slot="dialog-footer" className={N.c_dialog_footer}>
            {footer}
          </div>
        )}
        <IconButton icon="x" label="关闭" className="absolute top-2 right-2" onClick={onClose} />
      </div>
    </div>,
    host,
  );
}

export function Alert({ tone = "info", children }: { tone?: "info" | "warning" | "muted"; children: ReactNode }) {
  return (
    <div className={`tv-alert tv-alert-${tone}`} role={tone === "warning" ? "alert" : undefined}>
      <Icon name={tone === "warning" ? "circle-alert" : "info"} />
      <div>{children}</div>
    </div>
  );
}

export function Toast({ children }: { children: ReactNode }) {
  return (
    <div className="tv-toast" role="status">
      {children}
    </div>
  );
}

/** 勾选框（原版 checkbox 结构：button[role=checkbox] + data-checked）。 */
export function Checkbox({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  const state = checked ? { "data-checked": "" } : { "data-unchecked": "" };
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      data-slot="checkbox"
      {...state}
      className={cx(N.t_checkbox_checkbox, className)}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      {checked && (
        <span data-slot="checkbox-indicator" className={N.t_checkbox_checkbox_indicator}>
          <Icon name="check" />
        </span>
      )}
    </button>
  );
}
