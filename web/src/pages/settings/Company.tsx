// 设置 → 公司信息（新增，MT-01）：基本资料、地址、税号、Logo；成员概况。
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api, ApiError, upload } from "../../lib/api";
import { useAttachmentUrl } from "../../lib/attachment";
import { refreshMe } from "../../lib/session";
import type { Invitation, Member, Tenant } from "../../lib/types";
import { usePage } from "../../shell/AppShell";
import { useToast } from "../../ui/feedback";
import { Page } from "../../ui/page";
import { Badge, Button, Card, Field, Input, Select } from "../../ui/primitives";
import { useTenant } from "./General";
import { currencyOptions, localeOptions, timeZoneOptions } from "./options";

type Form = Pick<Tenant, "name" | "defaultLocale" | "timeZone" | "currency" | "address" | "taxId" | "logoAttachmentId">;

function ProfileCard({ tenant }: { tenant: Tenant }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const activeUpload = useRef<symbol | null>(null);
  const [uploading, setUploading] = useState(false);
  useEffect(
    () => () => {
      activeUpload.current = null;
    },
    [],
  );
  const initial: Form = {
    name: tenant.name,
    defaultLocale: tenant.defaultLocale,
    timeZone: tenant.timeZone,
    currency: tenant.currency,
    address: tenant.address,
    taxId: tenant.taxId,
    logoAttachmentId: tenant.logoAttachmentId,
  };
  const [form, setForm] = useState<Form>(initial);
  const logoUrl = useAttachmentUrl(form.logoAttachmentId);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    setForm((draft) => ({ ...draft, [k]: value }));
  };
  const save = async () => {
    try {
      qc.setQueryData(["tenant"], await api.patch<Tenant>("/v1/tenant", form));
      await refreshMe();
      toast("已保存公司信息");
    } catch (e) {
      toast(e instanceof ApiError ? [e.message, ...e.details.map((d) => d.message)].join("；") : "保存失败", "error");
    }
  };
  const onLogo = async (file?: File) => {
    if (!file || activeUpload.current) return;
    const request = Symbol();
    activeUpload.current = request;
    setUploading(true);
    try {
      const a = await upload(file, "tenant-logo");
      if (activeUpload.current === request) setForm((draft) => ({ ...draft, logoAttachmentId: a.id }));
    } catch (e) {
      if (activeUpload.current === request) toast(e instanceof ApiError ? e.message : "上传失败", "error");
    } finally {
      if (activeUpload.current === request) {
        activeUpload.current = null;
        setUploading(false);
      }
    }
  };
  return (
    <Card title="基本资料">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="公司名称">
          <Input value={form.name} onChange={set("name")} />
        </Field>
        <Field label="公司编号" hint="系统生成，不能改">
          <Input readOnly value={String(tenant.no).padStart(4, "0")} className="text-muted-foreground" />
        </Field>
        <Field label="默认界面语言" hint="新成员默认用这个语言，个人可以自己改">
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
        <Field label="状态">
          <div className="flex h-9 items-center">{tenant.status === "active" ? <Badge variant="success">启用</Badge> : <Badge>停用</Badge>}</div>
        </Field>
        <Field label="公司地址" hint="生成报价单 PDF 时用作抬头地址">
          <Input value={form.address} onChange={set("address")} />
        </Field>
        <Field label="税号" hint="生成报价单 PDF 时印在抬头，没有就留空">
          <Input value={form.taxId} onChange={set("taxId")} />
        </Field>
        <Field label="公司 Logo" hint="生成报价单 PDF 时用在抬头。产品界面左上角的 Logo 仍是占位，等定稿后统一替换。">
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img alt="公司 Logo" src={logoUrl} style={{ width: 96, height: 32, objectFit: "contain", borderRadius: 6 }} />
            ) : (
              <div
                style={{ width: 96, height: 32, background: "var(--muted)", borderRadius: 6 }}
                className="grid place-items-center text-xs text-muted-foreground"
              >
                Logo 占位
              </div>
            )}
            <Button variant="outline" small disabled={uploading} aria-busy={uploading || undefined} onClick={() => fileRef.current?.click()}>
              上传
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              hidden
              disabled={uploading}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                void onLogo(file);
              }}
            />
          </div>
        </Field>
      </div>
      <div className="flex items-center justify-end gap-3">
        <Button variant="save" disabled={!dirty || uploading} onClick={save}>
          保存
        </Button>
      </div>
    </Card>
  );
}

function MembersCard() {
  const navigate = useNavigate();
  // 成员总数用服务端聚合（meta.total），不拿列表长度
  const members = useQuery({ queryKey: ["members", "count"], queryFn: () => api.get<{ data: Member[]; meta: { total: number } }>("/v1/members?pageSize=1") });
  const invitations = useQuery({ queryKey: ["invitations"], queryFn: () => api.get<{ data: Invitation[] }>("/v1/invitations") });
  return (
    <Card title="成员">
      <div className="flex items-center justify-between gap-4">
        <div className="text-sm leading-6">
          <b className="font-medium">{members.data?.meta.total ?? "–"}</b> 位成员 · <b className="font-medium">{invitations.data?.data.length ?? "–"}</b>{" "}
          个待接受的邀请
          <div className="text-muted-foreground">同一个人可以加入多家公司，在每家公司里的角色互不影响。</div>
        </div>
        <Button variant="outline" icon="user-plus" onClick={() => navigate("/settings/users?invite=1")}>
          邀请成员
        </Button>
      </div>
    </Card>
  );
}

export function Company() {
  usePage([{ label: "系统设置", to: "/settings" }, { label: "公司信息" }]);
  const { data: tenant } = useTenant();
  return (
    <Page title="公司信息" desc="这家公司的基本资料。每家公司的数据、选项、AI 密钥、邮箱和 WhatsApp 号码都单独一套，互相看不到。">
      {tenant && <ProfileCard key={tenant.id + tenant.name} tenant={tenant} />}
      <MembersCard />
    </Page>
  );
}
