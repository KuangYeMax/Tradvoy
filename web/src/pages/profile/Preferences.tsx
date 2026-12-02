// 个人设置 → 偏好设置：界面语言、外观（浅色 / 深色 / 跟随系统）、密度。
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../../lib/api";
import { meKey, useMe } from "../../lib/session";
import { usePage } from "../../shell/AppShell";
import { useToast } from "../../ui/feedback";
import { Page } from "../../ui/page";
import { Card, Field, Select } from "../../ui/primitives";
import { localeOptions } from "../settings/options";

export function Preferences() {
  usePage([{ label: "个人设置", to: "/profile" }, { label: "偏好设置" }]);
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  if (!me) return null;
  const appearance = me.user.appearance as { mode?: string; density?: string };
  const save = async (patch: object) => {
    try {
      await api.patch("/v1/me", patch);
      await qc.invalidateQueries({ queryKey: meKey });
      toast("已保存");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "保存失败", "error");
    }
  };
  return (
    <Page title="偏好设置" desc="界面语言和外观，只影响你本人。">
      <Card title="界面" className="max-w-none">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="界面语言" hint="不选则跟随公司默认语言">
            <Select value={me.user.locale ?? ""} onChange={(e) => save({ locale: e.target.value || null })}>
              <option value="">跟随公司默认</option>
              {localeOptions.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="外观">
            <Select value={appearance.mode ?? "system"} onChange={(e) => save({ appearance: { ...appearance, mode: e.target.value } })}>
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </Select>
          </Field>
          <Field label="密度">
            <Select value={appearance.density ?? "compact"} onChange={(e) => save({ appearance: { ...appearance, density: e.target.value } })}>
              <option value="compact">紧凑（默认）</option>
              <option value="default">宽松</option>
            </Select>
          </Field>
        </div>
      </Card>
    </Page>
  );
}
