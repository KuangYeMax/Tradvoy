// 个人设置 → 偏好设置：界面语言、外观（浅色 / 深色 / 跟随系统）、密度。
import { useRef, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { refreshMe, useMe } from "../../lib/session";
import { usePage } from "../../shell/AppShell";
import { useToast } from "../../ui/feedback";
import { Page } from "../../ui/page";
import { Card, Field } from "../../ui/primitives";
import { Select } from "../../ui/select";
import { localeOptions } from "../settings/options";

type Preference = "locale" | "mode" | "density";

export function Preferences() {
  usePage([{ label: "个人设置", to: "/profile" }, { label: "偏好设置" }]);
  const { data: me } = useMe();
  const toast = useToast();
  const active = useRef(new Set<Preference>());
  const [pending, setPending] = useState<Preference[]>([]);
  if (!me) return null;
  const appearance = me.user.appearance as { mode?: string; density?: string };
  const save = async (field: Preference, value: string) => {
    if (active.current.has(field)) return;
    active.current.add(field);
    setPending([...active.current]);
    const patch = field === "locale" ? { locale: value || null } : { appearance: { [field]: value } };
    try {
      await api.patch("/v1/me", patch);
      toast("已保存");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "保存失败", "error");
    } finally {
      active.current.delete(field);
      // 不让先返回的 PATCH 刷出一份另一项尚未落库的身份快照。
      if (active.current.size === 0) await refreshMe();
      setPending([...active.current]);
    }
  };
  return (
    <Page title="偏好设置" desc="界面语言和外观，只影响你本人。">
      <Card title="界面" className="max-w-none">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="界面语言" hint="不选则跟随公司默认语言">
            <Select
              aria-label="界面语言"
              value={me.user.locale ?? ""}
              disabled={pending.includes("locale")}
              onValueChange={(v) => void save("locale", v)}
              options={[["", "跟随公司默认"], ...localeOptions]}
            />
          </Field>
          <Field label="外观">
            <Select
              value={appearance.mode ?? "system"}
              aria-label="外观"
              disabled={pending.includes("mode")}
              onValueChange={(v) => void save("mode", v)}
              options={[
                ["system", "跟随系统"],
                ["light", "浅色"],
                ["dark", "深色"],
              ]}
            />
          </Field>
          <Field label="密度">
            <Select
              value={appearance.density ?? "compact"}
              aria-label="密度"
              disabled={pending.includes("density")}
              onValueChange={(v) => void save("density", v)}
              options={[
                ["compact", "紧凑（默认）"],
                ["default", "宽松"],
              ]}
            />
          </Field>
        </div>
      </Card>
    </Page>
  );
}
