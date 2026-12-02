// 设置 → 通用（原版「通用设置」）：业务配置 + 审批开关（新增，默认关；关着时全站没有审批入口）。
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, ApiError } from "../../lib/api";
import { meKey } from "../../lib/session";
import type { Tenant } from "../../lib/types";
import { usePage } from "../../shell/AppShell";
import { useToast } from "../../ui/feedback";
import { Page } from "../../ui/page";
import { Button, Card, Dialog, Field, Select, Switch } from "../../ui/primitives";
import { currencyOptions, localeOptions, timeZoneOptions } from "./options";

export function useTenant() {
  return useQuery({ queryKey: ["tenant"], queryFn: () => api.get<Tenant>("/v1/tenant") });
}

function BusinessCard({ tenant }: { tenant: Tenant }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ currency: tenant.currency, timeZone: tenant.timeZone, defaultLocale: tenant.defaultLocale });
  const dirty = form.currency !== tenant.currency || form.timeZone !== tenant.timeZone || form.defaultLocale !== tenant.defaultLocale;
  const save = async () => {
    try {
      qc.setQueryData(["tenant"], await api.patch<Tenant>("/v1/tenant", form));
      await qc.invalidateQueries({ queryKey: meKey });
      toast("已保存");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "保存失败", "error");
    }
  };
  return (
    <Card title="业务配置">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="币种">
          <Select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
            {currencyOptions.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="业务时区">
          <Select value={form.timeZone} onChange={(e) => setForm({ ...form, timeZone: e.target.value })}>
            {timeZoneOptions.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </Select>
        </Field>
        <Field label="AI 工作语言" hint="AI 整理线索、写邮件草稿默认用这个语言；也是新成员的默认界面语言">
          <Select value={form.defaultLocale} onChange={(e) => setForm({ ...form, defaultLocale: e.target.value })}>
            {localeOptions.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex items-center justify-end gap-3">
        <Button variant="save" disabled={!dirty} onClick={save}>
          保存
        </Button>
      </div>
    </Card>
  );
}

function ApprovalCard({ tenant }: { tenant: Tenant }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState<boolean>();
  const apply = async (on: boolean) => {
    try {
      qc.setQueryData(["tenant"], await api.patch<Tenant>("/v1/tenant", { approvalsEnabled: on }));
      await qc.invalidateQueries({ queryKey: meKey });
      toast(
        on ? "已启用审批。侧栏的审批入口已出现；商机、工作台上的入口随 M2 上线后生效。" : "已关闭审批。所有审批入口已隐藏，已有审批数据保留，重新启用后恢复。",
      );
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "操作失败", "error");
    } finally {
      setConfirming(undefined);
    }
  };
  return (
    <Card title="审批">
      <div className="flex items-start justify-between gap-6">
        <div className="max-w-xl text-sm leading-6">
          <div className="font-medium">启用审批</div>
          <p className="text-muted-foreground">
            默认关闭。打开后：侧栏出现「审批」，商机上可以发起审批，工作台出现「待提交」「待我审批」，设置里出现「审批流程」。关闭时这些入口全部隐藏，已有的审批数据保留，重新打开后恢复。只有公司管理员能切换，每次切换写入审计。
          </p>
          <p className="text-muted-foreground">
            当前版本已生效：侧栏「审批」和设置里「审批流程」两个入口的显示 / 隐藏；审批页面本身、商机和工作台上的入口随 M2 交付后生效。
          </p>
        </div>
        <Switch checked={tenant.approvalsEnabled} label="启用审批" onChange={(v) => setConfirming(v)} />
      </div>
      {confirming !== undefined && (
        <Dialog
          title={confirming ? "启用审批？" : "关闭审批？"}
          width={460}
          onClose={() => setConfirming(undefined)}
          footer={
            <>
              <Button variant="cancel" onClick={() => setConfirming(undefined)}>
                取消
              </Button>
              <Button onClick={() => apply(confirming)}>{confirming ? "启用" : "关闭"}</Button>
            </>
          }
        >
          <p className="text-sm leading-6">
            {confirming
              ? "启用后，全公司成员都会看到侧栏的「审批」入口；商机上的「发起审批」和工作台的「待提交」「待我审批」随 M2 上线后出现。"
              : "关闭后，所有审批入口立即隐藏；已有的审批记录保留，重新启用后恢复。"}
          </p>
        </Dialog>
      )}
    </Card>
  );
}

export function General() {
  usePage([{ label: "系统设置", to: "/settings" }, { label: "通用" }]);
  const { data: tenant } = useTenant();
  return (
    <Page title="通用设置" desc="配置业务选项和提醒。">
      {tenant && (
        <>
          <BusinessCard key={tenant.currency + tenant.timeZone + tenant.defaultLocale} tenant={tenant} />
          <ApprovalCard tenant={tenant} />
        </>
      )}
    </Page>
  );
}
