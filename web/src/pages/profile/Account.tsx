// 个人设置 → 账号与安全（原版 38）：登录信息、修改密码。登录过的设备列表随会话管理接口补上。
import { useState } from "react";
import { api, ApiError } from "../../lib/api";
import { useMe } from "../../lib/session";
import { usePage } from "../../shell/AppShell";
import { useToast } from "../../ui/feedback";
import { Page } from "../../ui/page";
import { Devices } from "./Devices";
import { Alert, Button, Card, Dialog, Field, Input } from "../../ui/primitives";

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: "", newPassword: "" });
  const [error, setError] = useState<string>();
  const submit = async () => {
    try {
      await api.post("/v1/auth/password", form);
      toast("已修改密码，其他设备上的登录已退出");
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "修改失败");
    }
  };
  return (
    <Dialog
      title="修改密码"
      width={440}
      onClose={onClose}
      footer={
        <>
          <Button variant="cancel" onClick={onClose}>
            取消
          </Button>
          <Button disabled={!form.currentPassword || !form.newPassword} onClick={submit}>
            保存
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="当前密码">
          <Input
            type="password"
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
          />
        </Field>
        <Field label="新密码" hint="至少 8 位，含字母和数字">
          <Input type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
        </Field>
        {error && <Alert tone="warning">{error}</Alert>}
      </div>
    </Dialog>
  );
}

export function Account() {
  usePage([{ label: "个人设置", to: "/profile" }, { label: "账号与安全" }]);
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  if (!me) return null;
  return (
    <Page title="账号与安全" desc="你的登录信息、密码和登录过的设备。只影响你本人。">
      <Card title="登录信息" className="max-w-none">
        <dl className="grid grid-cols-[100px_1fr] gap-y-2 text-sm">
          <dt className="text-muted-foreground">用户名</dt>
          <dd>{me.user.username ?? "—"}</dd>
          <dt className="text-muted-foreground">邮箱</dt>
          <dd>{me.user.email}</dd>
        </dl>
        <p className="text-xs text-muted-foreground">修改用户名或邮箱请联系管理员。</p>
      </Card>
      <Card className="max-w-none">
        <div className="flex items-center justify-between gap-4">
          <div className="text-sm font-medium">密码</div>
          <Button variant="outline" small onClick={() => setOpen(true)}>
            修改密码
          </Button>
        </div>
      </Card>
      <Devices />
      {open && <PasswordDialog onClose={() => setOpen(false)} />}
    </Page>
  );
}
