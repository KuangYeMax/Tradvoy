// 用户管理的弹窗：邀请成员、新建用户、改角色、重置密码。
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { roleLabel } from "../../lib/roles";
import { api, ApiError } from "../../lib/api";
import type { Member, Role } from "../../lib/types";
import { useToast } from "../../ui/feedback";
import { Alert, Button, Dialog, Field, Input, Textarea } from "../../ui/primitives";
import { Select } from "../../ui/select";

const roleHint = "管理员：配置一切、看一切 · 销售经理：看改全部销售记录、指派、导出 · 销售人员：看团队记录、改自己的";

function FormDialog(props: {
  title: string;
  submit: string;
  width?: number;
  onClose: () => void;
  onSubmit: (f: FormData) => Promise<void>;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const handle = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await props.onSubmit(new FormData(e.currentTarget));
    } catch (err) {
      setError(err instanceof ApiError ? [err.message, ...err.details.map((d) => d.message)].join("；") : "操作失败");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={props.title} onClose={props.onClose} width={props.width}>
      <form className="grid gap-4" onSubmit={handle} noValidate>
        {props.children}
        {error && <Alert tone="warning">{error}</Alert>}
        <div
          data-slot="dialog-footer"
          className="-mx-6 -mb-6 flex flex-col-reverse gap-3 rounded-b-xl border-t bg-muted/30 px-6 py-4 sm:flex-row sm:justify-end"
        >
          <Button variant="cancel" onClick={props.onClose}>
            取消
          </Button>
          <Button type="submit" disabled={busy}>
            {props.submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function RoleSelect({ roles, value, name = "roleId" }: { roles: Role[]; value?: string; name?: string }) {
  const fallback = roles.find((r) => r.key === "sales-representative")?.id;
  const [v, setV] = useState(value ?? fallback ?? "");
  return (
    <Select name={name} value={v || fallback} onValueChange={setV} options={roles.map((r) => [r.id, roleLabel(r)] as [string, string])} aria-label="角色" />
  );
}

export function InviteDialog({ roles, tenantName, onClose }: { roles: Role[]; tenantName: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [emails, setEmails] = useState("");
  const [links, setLinks] = useState<{ email: string; link: string }[]>();
  const list = emails.split(/[\s,，;；]+/).filter(Boolean);
  if (links)
    return (
      <Dialog title="邀请已创建" onClose={onClose} width={560}>
        <div className="grid gap-3">
          <Alert tone="muted">邮件发送在接入邮箱（M3）后启用。现在请复制链接，自己发给对方。链接一次有效，7 天过期。</Alert>
          {links.map((l) => (
            <div key={l.email} className="flex items-center gap-2">
              <span className="w-48 truncate text-sm font-medium">{l.email}</span>
              <Input readOnly value={l.link} className="flex-1 font-mono text-xs" />
              <Button variant="outline" small icon="copy" onClick={() => navigator.clipboard?.writeText(l.link).then(() => toast("已复制链接"))}>
                复制
              </Button>
            </div>
          ))}
        </div>
      </Dialog>
    );
  return (
    <FormDialog
      title={`邀请成员加入「${tenantName}」`}
      submit={list.length > 1 ? `创建 ${list.length} 份邀请` : "创建邀请"}
      width={560}
      onClose={onClose}
      onSubmit={async (f) => {
        const out: { email: string; link: string }[] = [];
        for (const email of list) {
          const r = await api.post<{ link: string }>("/v1/invitations", { email, roleId: f.get("roleId") });
          out.push({ email, link: r.link });
        }
        await qc.invalidateQueries({ queryKey: ["invitations"] });
        setLinks(out);
      }}
    >
      <Field label="邮箱" hint="已经是其他公司成员的人也可以邀请，他会在顶栏多出一个可切换的公司。">
        <Textarea className="min-h-20" placeholder="一行一个，或用逗号分隔" value={emails} onChange={(e) => setEmails(e.target.value)} />
      </Field>
      <Field label="角色" hint={roleHint}>
        <RoleSelect roles={roles} />
      </Field>
      <Alert tone="muted">邀请链接一次有效，7 天过期。可以重发、撤销，也可以复制链接自己转发。</Alert>
    </FormDialog>
  );
}

export function CreateUserDialog({ roles, onClose }: { roles: Role[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  return (
    <FormDialog
      title="新建用户"
      submit="创建"
      onClose={onClose}
      onSubmit={async (f) => {
        const username = String(f.get("username") ?? "").trim();
        await api.post("/v1/members", {
          name: f.get("name"),
          email: f.get("email"),
          username: username || undefined,
          password: f.get("password"),
          roleId: f.get("roleId"),
        });
        await qc.invalidateQueries({ queryKey: ["members"] });
        toast("已创建用户");
        onClose();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="姓名">
          <Input name="name" required />
        </Field>
        <Field label="邮箱">
          <Input name="email" type="email" required />
        </Field>
        <Field label="用户名" hint="可选，可用于登录">
          <Input name="username" />
        </Field>
        <Field label="初始密码" hint="至少 8 位，含字母和数字">
          <Input name="password" type="password" autoComplete="new-password" required />
        </Field>
      </div>
      <Field label="角色" hint={roleHint}>
        <RoleSelect roles={roles} />
      </Field>
    </FormDialog>
  );
}

export function RoleDialog({ roles, member, onClose }: { roles: Role[]; member: Member; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  return (
    <FormDialog
      title={`修改 ${member.name} 的角色`}
      submit="保存"
      width={440}
      onClose={onClose}
      onSubmit={async (f) => {
        await api.patch(`/v1/members/${member.userId}`, { roleId: f.get("roleId") });
        await qc.invalidateQueries({ queryKey: ["members"] });
        toast("已修改角色");
        onClose();
      }}
    >
      <Field label="角色" hint={roleHint}>
        <RoleSelect roles={roles} value={member.roleId} />
      </Field>
    </FormDialog>
  );
}

export function ResetPasswordDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const toast = useToast();
  return (
    <FormDialog
      title={`重置 ${member.name} 的密码`}
      submit="重置并退出其登录"
      width={440}
      onClose={onClose}
      onSubmit={async (f) => {
        await api.post(`/v1/members/${member.userId}/reset-password`, { newPassword: f.get("newPassword") });
        toast("已重置密码，此人的登录已全部失效");
        onClose();
      }}
    >
      <Field label="新密码" hint="重置后对方现有的登录全部失效。">
        <Input name="newPassword" type="password" autoComplete="new-password" required />
      </Field>
    </FormDialog>
  );
}
