// 下拉框：关闭态用原版 select-trigger 的类名，展开是原型 tv-menu 样式的列表（取代原生 <select>）。
// 键盘：↑↓ 移动，Enter 选中，Esc 关闭；选项多时可输入过滤。
import { useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./icons";
import { N } from "./noco.gen";
import { Popover } from "./popover";
import { cx } from "./primitives";

export type SelectOption = { value: string; label: string; hint?: string };
type Props = {
  value: string | null | undefined;
  onValueChange: (v: string) => void;
  options: SelectOption[] | [string, string][] | string[];
  placeholder?: string;
  disabled?: boolean;
  size?: "default" | "sm";
  className?: string;
  name?: string;
  "aria-label"?: string;
  /** 远程搜索：给了就总显示搜索框、不在本地过滤，输入交给调用方去查 */
  onSearch?: (q: string) => void;
  /** 当前值不在 options 里时（远程搜索结果没包含它）显示的名字 */
  valueLabel?: string;
};

const norm = (o: Props["options"]): SelectOption[] =>
  o.map((x) => (typeof x === "string" ? { value: x, label: x } : Array.isArray(x) ? { value: x[0], label: x[1] } : x));

export function Select({ value, onValueChange, options, placeholder, disabled, size = "default", className, name, onSearch, valueLabel, ...rest }: Props) {
  const { t } = useTranslation();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const all = norm(options);
  const shown =
    query && !onSearch ? all.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()) || o.value.toLowerCase().includes(query.toLowerCase())) : all;
  const current = all.find((o) => o.value === (value ?? ""));
  const pick = (v: string) => {
    onValueChange(v);
    setOpen(false);
    setQuery("");
    onSearch?.("");
    anchor.current?.focus();
  };
  const show = () => {
    if (disabled) return;
    setActive(
      Math.max(
        0,
        all.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "Tab") return setOpen(false);
    if (!["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) return;
    e.preventDefault();
    if (e.key === "ArrowDown") setActive((i) => Math.min(shown.length - 1, i + 1));
    else if (e.key === "ArrowUp") setActive((i) => Math.max(0, i - 1));
    else if (shown[active]) pick(shown[active].value);
  };
  return (
    <>
      <button
        ref={anchor}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        data-slot="select-trigger"
        data-size={size}
        data-placeholder={current ? undefined : ""}
        disabled={disabled}
        className={cx(N.t_selectTrigger_select_trigger, "w-full", className)}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
        {...rest}
      >
        <span data-slot="select-value" className="truncate">
          {current?.label ?? (value ? valueLabel : undefined) ?? placeholder ?? ""}
        </span>
        <Icon name="chevron-down" className="pointer-events-none size-4 text-muted-foreground" />
      </button>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      <Popover anchor={anchor} open={open} onClose={() => (setOpen(false), setQuery(""), onSearch?.(""))} matchWidth>
        <div role="listbox" onKeyDown={onKey}>
          {(all.length > 12 || onSearch) && (
            <input
              autoFocus
              className={cx(N.c_input, "mb-1 h-7")}
              placeholder={t("common.search")}
              value={query}
              onChange={(e) => (setQuery(e.target.value), setActive(0), onSearch?.(e.target.value))}
            />
          )}
          {shown.length === 0 && <div className="tv-menu-label">{t("common.noResults")}</div>}
          {shown.map((o, i) => (
            <div
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={cx("tv-menu-item", i === active && "bg-muted")}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o.value)}
            >
              <span className="flex-1 truncate">{o.label}</span>
              {o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}
              {o.value === value && <Icon name="check" />}
            </div>
          ))}
        </div>
      </Popover>
    </>
  );
}
