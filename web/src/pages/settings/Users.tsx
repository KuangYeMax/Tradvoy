// 用户管理（原版 1:1）+ 邀请成员与待接受的邀请（新增，按公司）。
import { useConfirm } from "../../ui/confirm";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { roleLabel } from "../../lib/roles";
import { api, ApiError } from "../../lib/api";
import { useMe } from "../../lib/session";
import type { Invitation, Member, Page as PageResult } from "../../lib/types";
import { usePage } from "../../shell/AppShell";
import { Menu, useMenu } from "../../shell/Menu";
import { useToast } from "../../ui/feedback";
import { Icon } from "../../ui/icons";
import { N } from "../../ui/noco.gen";
import { Page } from "../../ui/page";
import { Badge, Button, Card, IconButton, Input } from "../../ui/primitives";
import { DataTable, RowMenuButton } from "../../ui/table";
import { useRolePage } from "./RoleSelect";
import { CreateUserDialog, InviteDialog, ResetPasswordDialog, RoleDialog } from "./UserDialogs";

type Dialog = { kind: "invite" } | { kind: "create" } | { kind: "role"; member: Member } | { kind: "reset"; member: Member } | undefined;

function RowActions({ member, onDialog }: { member: Member; onDialog: (d: Dialog) => void }) {
  const menu = useMenu();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
      await qc.invalidateQueries({ queryKey: ["members"] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "操作失败", "error");
    }
  };
  const disabled = member.status === "disabled";
  return (
    <div className="relative flex justify-end" ref={menu.ref}>
      <RowMenuButton label={`${member.name} 的操作`} onClick={() => menu.setOpen(!menu.open)} />
      {menu.open && (
        <Menu
          onClose={() => menu.setOpen(false)}
          entries={[
            { text: "修改角色", icon: "shield", onSelect: () => onDialog({ kind: "role", member }) },
            { text: "重置密码", icon: "key-round", onSelect: () => onDialog({ kind: "reset", member }) },
            {
              text: "退出所有登录",
              icon: "log-out",
              onSelect: () => run(() => api.post(`/v1/members/${member.userId}/revoke-sessions`), `已让 ${member.name} 的登录全部失效`),
            },
            {
              text: disabled ? "启用" : "停用",
              icon: disabled ? "check" : "x",
              onSelect: () =>
                run(() => api.patch(`/v1/members/${member.userId}`, { status: disabled ? "active" : "disabled" }), disabled ? "已启用" : "已停用"),
            },
            "-",
            {
              text: "移出本公司",
              icon: "x",
              danger: true,
              onSelect: async () => {
                if (await confirm({ title: `把 ${member.name} 移出本公司？`, body: "移出后 TA 不能再进入本公司。", confirmText: "移出", danger: true }))
                  await run(() => api.del(`/v1/members/${member.userId}`), `已移出 ${member.name}`);
              },
            },
          ]}
        />
      )}
    </div>
  );
}

function PendingInvitations({ tenantName }: { tenantName: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [paging, setPaging] = useState({ page: 1, pageSize: 20 });
  const { page, pageSize } = paging;
  const { data, isPending, isError } = useQuery({
    queryKey: ["invitations", page, pageSize],
    queryFn: () => api.get<Required<PageResult<Invitation>>>(`/v1/invitations?page=${page}&pageSize=${pageSize}`),
  });
  const act = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "resend" | "revoke" }) => api.post<{ link?: string }>(`/v1/invitations/${id}/${action}`),
    onSuccess: async (res, v) => {
      if (v.action === "resend" && res?.link) await navigator.clipboard?.writeText(res.link).catch(() => {});
      toast(v.action === "resend" ? "已重新生成邀请链接，并复制到剪贴板" : "已撤销邀请");
      if (v.action === "revoke" && page > 1 && data?.data.length === 1)
        setPaging((current) => (current.page === page && current.pageSize === pageSize ? { ...current, page: page - 1 } : current));
      await qc.invalidateQueries({ queryKey: ["invitations"] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "操作失败", "error"),
  });
  const rows = data?.data ?? [];
  if (!rows.length && !isError && !isPending && page === 1) return null;
  const fmt = (s: string) => new Date(s).toLocaleString("zh-CN", { hour12: false });
  return (
    <Card title="待接受的邀请" desc={`邀请只对「${tenantName}」有效。`} className="max-w-none">
      <DataTable
        footer={page > 1 || (data?.meta.total ?? 0) > pageSize}
        server={{ ...paging, total: data?.meta.total ?? 0, onChange: (next) => setPaging({ page: next.page, pageSize: next.pageSize }) }}
        empty={isPending ? "加载中…" : isError ? "加载失败，请重试" : "暂无邀请"}
        rowKey={(r) => r.id}
        rows={rows}
        columns={[
          { key: "email", title: "邮箱", render: (r) => r.email },
          { key: "role", title: "角色", render: (r) => roleLabel({ key: r.roleKey, name: r.roleName }) },
          {
            key: "at",
            title: "发出时间",
            render: (r) => (
              <time dateTime={r.createdAt} className="whitespace-nowrap tabular-nums">
                {fmt(r.createdAt)}
              </time>
            ),
          },
          {
            key: "exp",
            title: "过期时间",
            render: (r) =>
              new Date(r.expiresAt) < new Date() ? (
                <span className="text-destructive">已过期</span>
              ) : (
                <time dateTime={r.expiresAt} className="whitespace-nowrap tabular-nums">
                  {fmt(r.expiresAt)}
                </time>
              ),
          },
          {
            key: "ops",
            title: "",
            align: "right",
            render: (r) => (
              <div className="flex justify-end gap-1">
                <Button variant="outline" small onClick={() => act.mutate({ id: r.id, action: "resend" })}>
                  重发并复制链接
                </Button>
                <Button variant="outline" small onClick={() => act.mutate({ id: r.id, action: "revoke" })}>
                  撤销
                </Button>
              </div>
            ),
          },
        ]}
      />
    </Card>
  );
}

export function Users() {
  usePage([{ label: "系统设置", to: "/settings" }, { label: "用户管理" }]);
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog>(params.get("invite") ? { kind: "invite" } : undefined);
  // 翻页、每页行数、排序、筛选都是服务端查询（成员可能远多于一页）
  const [query, setQuery] = useState<{ page: number; pageSize: number; sort?: string; status?: string; roleId?: string; q?: string }>({
    page: 1,
    pageSize: 20,
    sort: "name",
  });
  const qs = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]]))).toString();
  const members = useQuery({
    queryKey: ["members", query],
    queryFn: () => api.get<{ data: Member[]; meta: { total: number } }>(`/v1/members?${qs}`),
    placeholderData: keepPreviousData,
  });
  const roles = useRolePage();
  const rows = members.data?.data ?? [];
  const total = members.data?.meta.total ?? 0;
  const filter = useMenu();
  const close = () => {
    setDialog(undefined);
    if (params.get("invite")) setParams({});
  };

  return (
    <Page
      title="用户管理"
      desc="管理账户、角色及登录会话。新账户默认选中成员角色，可替换或移除；没有角色的账户仅保留账户基础功能。"
      actions={
        <>
          <div className="relative" ref={filter.ref}>
            <IconButton
              icon="funnel"
              label="筛选"
              className={N.filterButton}
              aria-pressed={Boolean(query.status || query.roleId || query.q)}
              onClick={() => filter.setOpen(!filter.open)}
            />
            {filter.open && (
              <Menu
                onClose={() => filter.setOpen(false)}
                header={
                  <form
                    role="search"
                    className="flex items-center gap-2 p-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const q = String(new FormData(e.currentTarget).get("q") ?? "").trim() || undefined;
                      setQuery((current) => ({ ...current, q, page: 1 }));
                      filter.setOpen(false);
                      filter.ref.current?.querySelector("button")?.focus();
                    }}
                  >
                    <Input name="q" type="search" maxLength={100} aria-label="姓名、用户名或邮箱" placeholder="姓名、用户名或邮箱" defaultValue={query.q} />
                    <Button type="submit" variant="outline" small>
                      搜索
                    </Button>
                    {query.q && (
                      <Button
                        variant="outline"
                        small
                        onClick={() => {
                          setQuery((current) => ({ ...current, q: undefined, page: 1 }));
                          filter.setOpen(false);
                        }}
                      >
                        清除
                      </Button>
                    )}
                  </form>
                }
                entries={[
                  { label: "状态" },
                  ...(
                    [
                      [undefined, "全部"],
                      ["active", "启用"],
                      ["disabled", "停用"],
                    ] as const
                  ).map(([v, text]) => ({
                    text,
                    right: query.status === v ? <Icon name="check" className="size-4 text-primary" /> : undefined,
                    onSelect: () => setQuery({ ...query, page: 1, status: v }),
                  })),
                  "-",
                  { label: "角色" },
                  {
                    text: "全部角色",
                    right: !query.roleId ? <Icon name="check" className="size-4 text-primary" /> : undefined,
                    onSelect: () => setQuery({ ...query, page: 1, roleId: undefined }),
                  },
                  ...roles.roles.map((r) => ({
                    text: roleLabel(r),
                    right: query.roleId === r.id ? <Icon name="check" className="size-4 text-primary" /> : undefined,
                    onSelect: () => setQuery({ ...query, page: 1, roleId: r.id }),
                  })),
                  ...(roles.status ? [{ label: roles.status }] : []),
                  ...(roles.hasPrevious ? [{ text: "上一页角色", keepOpen: true, onSelect: roles.previous }] : []),
                  ...(roles.hasNext ? [{ text: "下一页角色", keepOpen: true, onSelect: roles.next }] : []),
                ]}
              />
            )}
          </div>
          <Button variant="outline" icon="mail" onClick={() => setDialog({ kind: "invite" })}>
            邀请用户
          </Button>
          <Button icon="plus" onClick={() => setDialog({ kind: "create" })}>
            新建用户
          </Button>
        </>
      }
    >
      <DataTable
        rowKey={(r) => r.userId}
        rows={rows}
        server={{ page: query.page, pageSize: query.pageSize, total, sort: query.sort, onChange: (next) => setQuery({ ...query, ...next }) }}
        empty={members.isLoading ? "加载中…" : "暂无用户"}
        columns={[
          { key: "name", title: "姓名", render: (r) => r.name, sort: (r) => r.name },
          { key: "username", title: "用户名", render: (r) => r.username ?? "—" },
          { key: "email", title: "邮箱", render: (r) => r.email },
          { key: "status", title: "状态", render: (r) => (r.status === "active" ? <Badge variant="success">启用</Badge> : <Badge>停用</Badge>) },
          { key: "role", title: "已分配角色", render: (r) => roleLabel({ key: r.roleKey, name: r.roleName }) },
          { key: "ops", title: <span className="sr-only">操作</span>, render: (r) => <RowActions member={r} onDialog={setDialog} /> },
        ]}
      />
      <PendingInvitations tenantName={me?.tenant?.name ?? ""} />
      <p className={N.pageNote}>共 {total} 位用户</p>
      {dialog?.kind === "invite" && <InviteDialog tenantName={me?.tenant?.name ?? ""} onClose={close} />}
      {dialog?.kind === "create" && <CreateUserDialog onClose={close} />}
      {dialog?.kind === "role" && <RoleDialog member={dialog.member} onClose={close} />}
      {dialog?.kind === "reset" && <ResetPasswordDialog member={dialog.member} onClose={close} />}
    </Page>
  );
}
