// 平台管理 → 公司开通（新增，MT-06）。平台管理员看不到任何公司的业务数据。
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, ApiError } from "../../lib/api";
import type { PlatformTenant } from "../../lib/types";
import { usePage } from "../../shell/AppShell";
import { useToast } from "../../ui/feedback";
import { Page } from "../../ui/page";
import { Alert, Badge, Button, Dialog, Field, Input, Select } from "../../ui/primitives";
import { DataTable, RowMenuButton } from "../../ui/table";
import { Menu, useMenu } from "../../shell/Menu";
import { currencyOptions, localeOptions, timeZoneOptions } from "../settings/options";

function TenantActions({ tenant, onToggle }: { tenant: PlatformTenant; onToggle: (t: PlatformTenant) => void }) {
  const menu = useMenu();
  const active = tenant.status === "active";
  return (
    <div className="relative flex justify-end" ref={menu.ref}>
      <RowMenuButton label={`${tenant.name} 的操作`} onClick={() => menu.setOpen(!menu.open)} />
      {menu.open && (
        <Menu
          onClose={() => menu.setOpen(false)}
          entries={[{ text: active ? "停用" : "启用", icon: active ? "x" : "check", danger: active, onSelect: () => onToggle(tenant) }]}
        />
      )}
    </div>
  );
}

function ProvisionDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: "", defaultLocale: "zh-CN", timeZone: "Asia/Shanghai", currency: "USD", adminEmail: "" });
  const [error, setError] = useState<string>();
  const [link, setLink] = useState<string>();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async () => {
    try {
      const r = await api.post<{ link: string }>("/v1/platform/tenants", form);
      await qc.invalidateQueries({ queryKey: ["platform-tenants"] });
      setLink(r.link);
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...e.details.map((d) => d.message)].join("；") : "开通失败");
    }
  };
  if (link)
    return (
      <Dialog title="已开通" onClose={onClose} width={600} footer={<Button onClick={onClose}>完成</Button>}>
        <div className="grid gap-3">
          <p className="text-sm leading-6">「{form.name}」已开通。把下面的邀请链接发给第一个管理员（邮件发送在接入邮箱后启用）：</p>
          <div className="flex gap-2">
            <Input readOnly value={link} className="flex-1 font-mono text-xs" />
            <Button variant="outline" icon="copy" onClick={() => navigator.clipboard?.writeText(link)}>
              复制
            </Button>
          </div>
        </div>
      </Dialog>
    );
  return (
    <Dialog
      title="开通公司"
      onClose={onClose}
      width={600}
      footer={
        <>
          <Button variant="cancel" onClick={onClose}>
            取消
          </Button>
          <Button disabled={!form.name || !form.adminEmail} onClick={submit}>
            开通并生成邀请
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="公司名称">
          <Input value={form.name} onChange={set("name")} placeholder="例如：况野贸易" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="默认语言">
            <Select value={form.defaultLocale} onChange={set("defaultLocale")}>
              {localeOptions.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="业务时区">
            <Select value={form.timeZone} onChange={set("timeZone")}>
              {timeZoneOptions.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </Select>
          </Field>
          <Field label="默认币种">
            <Select value={form.currency} onChange={set("currency")}>
              {currencyOptions.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="第一个管理员的邮箱" hint="系统生成邀请链接，一次有效，7 天过期。之后由这位管理员邀请其他成员。">
          <Input type="email" value={form.adminEmail} onChange={set("adminEmail")} placeholder="name@company.com" />
        </Field>
        <Alert tone="muted">
          新公司会复制一套出厂默认的选项（线索/公司状态、商机阶段、各种原因、联系人角色、赢率），审批默认关闭。AI 模型和密钥由这家公司的管理员自己配置。
        </Alert>
        {error && <Alert tone="warning">{error}</Alert>}
      </div>
    </Dialog>
  );
}

export function Tenants() {
  usePage([{ label: "系统设置", to: "/settings" }, { label: "平台" }, { label: "公司开通" }]);
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  // 公司列表服务端分页（平台级，公司数不设上限）
  const [paging, setPaging] = useState({ page: 1, pageSize: 20 });
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const applySearch = (value: string) => {
    setQ(value.trim());
    setPaging((current) => ({ ...current, page: 1 }));
  };
  const query = new URLSearchParams({ page: String(paging.page), pageSize: String(paging.pageSize) });
  if (q) query.set("q", q);
  const { data, isPending, isError } = useQuery({
    queryKey: ["platform-tenants", paging, q],
    queryFn: () => api.get<{ data: PlatformTenant[]; meta: { total: number } }>(`/v1/platform/tenants?${query}`),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const toggle = async (t: PlatformTenant) => {
    const stop = t.status === "active";
    if (stop && !confirm(`停用「${t.name}」？停用后这家公司的成员都不能再登录，数据保留，重新启用后恢复。`)) return;
    try {
      await api.post(`/v1/platform/tenants/${t.id}/status`, { status: stop ? "disabled" : "active" });
      await qc.invalidateQueries({ queryKey: ["platform-tenants"] });
      toast(stop ? "已停用" : "已启用");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "操作失败", "error");
    }
  };
  const lang = (v: string) => localeOptions.find(([k]) => k === v)?.[1] ?? v;
  return (
    <Page
      title="公司开通"
      desc="平台管理员在这里开通和停用公司。平台管理员看不到任何公司的业务数据（线索、客户、邮件、聊天、AI 密钥）。"
      actions={
        <Button icon="plus" onClick={() => setOpen(true)}>
          开通公司
        </Button>
      }
    >
      <form
        role="search"
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          applySearch(search);
        }}
      >
        <Input type="search" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} aria-label="公司名称" placeholder="搜索公司名称" />
        <Button type="submit" variant="outline">
          搜索
        </Button>
        {q && (
          <Button
            variant="outline"
            onClick={() => {
              setSearch("");
              applySearch("");
            }}
          >
            清除
          </Button>
        )}
      </form>
      <DataTable
        empty={isPending ? "加载中…" : isError ? "加载失败，请重试" : q ? "没有匹配的公司" : "暂无公司"}
        rowKey={(t) => t.id}
        rows={rows}
        server={{ page: paging.page, pageSize: paging.pageSize, total: data?.meta.total ?? 0, onChange: ({ page, pageSize }) => setPaging({ page, pageSize }) }}
        columns={[
          { key: "name", title: "公司", render: (t) => <div className="font-medium">{t.name}</div> },
          { key: "no", title: "公司编号", render: (t) => <span className="tv-mono text-muted-foreground">{String(t.no).padStart(4, "0")}</span> },
          { key: "admin", title: "第一个管理员", render: (t) => t.firstAdminEmail ?? t.pendingAdminEmail ?? "—" },
          { key: "members", title: "成员", render: (t) => <span className="tabular-nums">{t.memberCount}</span> },
          { key: "lang", title: "默认语言", render: (t) => lang(t.defaultLocale) },
          { key: "tz", title: "业务时区", render: (t) => t.timeZone },
          { key: "cur", title: "币种", render: (t) => t.currency },
          {
            key: "status",
            title: "状态",
            render: (t) =>
              t.status !== "active" ? (
                <Badge>停用</Badge>
              ) : t.memberCount === 0 ? (
                <Badge variant="warning">邀请中</Badge>
              ) : (
                <Badge variant="success">启用</Badge>
              ),
          },
          { key: "at", title: "开通时间", render: (t) => <span className="tabular-nums text-muted-foreground">{t.createdAt.slice(0, 10)}</span> },
          {
            key: "ops",
            title: "",
            align: "right",
            render: (t) => <TenantActions tenant={t} onToggle={toggle} />,
          },
        ]}
      />
      <p className="text-sm text-muted-foreground">共 {data?.meta.total ?? 0} 家公司</p>
      {open && <ProvisionDialog onClose={() => setOpen(false)} />}
    </Page>
  );
}
