import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../lib/api";
import { roleLabel } from "../../lib/roles";
import type { Page, Role } from "../../lib/types";
import { Button, Select } from "../../ui/primitives";

const pageSize = 20;
type RoleChoice = Pick<Role, "id" | "key" | "name">;

export function useRolePage() {
  const [page, setPage] = useState(1);
  const roles = useQuery({
    queryKey: ["roles", page, pageSize],
    queryFn: () => api.get<Required<Page<Role>>>(`/v1/roles?page=${page}&pageSize=${pageSize}`),
  });
  const pages = Math.max(1, Math.ceil((roles.data?.meta.total ?? 0) / pageSize));
  return {
    page,
    roles: roles.data?.data ?? [],
    hasPrevious: page > 1,
    hasNext: page < pages,
    previous: () => setPage((p) => Math.max(1, p - 1)),
    next: () => setPage((p) => Math.min(p + 1, pages)),
    status: roles.isError ? "角色加载失败" : roles.isPending ? "正在加载角色…" : undefined,
  };
}

/** 按需取一页角色；翻页时保留已选项，不能把现有角色静默换成首项。 */
export function RoleSelect({ initial }: { initial?: RoleChoice }) {
  const { page, roles, hasPrevious, hasNext, previous, next, status } = useRolePage();
  const [choice, setChoice] = useState(initial);
  const [defaultChoice, setDefaultChoice] = useState<RoleChoice>();
  const fallback = defaultChoice ?? roles.find((r) => r.key === "sales-representative");
  const selected = choice ?? fallback;
  const options = selected && !roles.some((r) => r.id === selected.id) ? [selected, ...roles] : roles;
  return (
    <div className="grid gap-2">
      <Select
        name="roleId"
        aria-label="角色"
        disabled={!selected && (!roles.length || Boolean(status))}
        value={selected?.id ?? ""}
        onChange={(e) => setChoice(options.find((r) => r.id === e.target.value))}
      >
        {!selected && <option value="">{status ?? "请选择角色"}</option>}
        {options.map((r) => (
          <option key={r.id} value={r.id}>
            {roleLabel(r)}
          </option>
        ))}
      </Select>
      {(hasPrevious || hasNext) && (
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" small disabled={!hasPrevious} onClick={previous}>
            上一页角色
          </Button>
          <span aria-live="polite">第 {page} 页</span>
          <Button
            type="button"
            variant="outline"
            small
            disabled={!hasNext}
            onClick={() => {
              setDefaultChoice(fallback);
              next();
            }}
          >
            下一页角色
          </Button>
        </div>
      )}
      {status && <span role="status">{status}</span>}
    </div>
  );
}
