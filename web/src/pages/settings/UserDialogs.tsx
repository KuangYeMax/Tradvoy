// 用户管理的弹窗：邀请成员、新建用户、改角色、重置密码。
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError } from "../../lib/api";
import type { Member } from "../../lib/types";
import { useToast } from "../../ui/feedback";
import { Alert, Button, Dialog, Field, Input, Textarea } from "../../ui/primitives";

import { RoleSelect } from "./RoleSelect";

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

type InviteLink = { email: string; link: string };
type InviteFailure = { email: string; message: string };

function InviteLinks({ links }: { links: InviteLink[] }) {
  const toast = useToast();
  if (!links.length) return null;
  return (
    <div className="grid gap-3">
      <Alert tone="muted">邮件发送在接入邮箱（M3）后启用。现在请复制链接，自己发给对方。链接一次有效，7 天过期。</Alert>
      {links.map(({ email, link }) => (
        <div key={email} className="flex items-center gap-2">
          <span className="w-48 truncate text-sm font-medium">{email}</span>
          <Input readOnly value={link} aria-label={`${email} 的邀请链接`} className="flex-1 font-mono text-xs" />
          <Button variant="outline" small icon="copy" onClick={() => navigator.clipboard?.writeText(link).then(() => toast("已复制链接"))}>
            复制
          </Button>
        </div>
      ))}
    </div>
  );
}

export function InviteDialog({ tenantName, onClose }: { tenantName: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [emails, setEmails] = useState("");
  const [links, setLinks] = useState<InviteLink[]>([]);
  const [failures, setFailures] = useState<InviteFailure[]>([]);
  // 成功或结果未确认的地址不在重试框中，避免重复生成链接。
  const [processed, setProcessed] = useState<string[]>([]);
  const list = [
    ...new Set(
      emails
        .toLowerCase()
        .split(/[\s,，;；]+/)
        .filter(Boolean),
    ),
  ].filter((email) => !processed.includes(email));
  if (links.length && !failures.length)
    return (
      <Dialog title="邀请已创建" onClose={onClose} width={560}>
        <InviteLinks links={links} />
      </Dialog>
    );
  return (
    <FormDialog
      title={links.length ? "部分邀请已创建" : `邀请成员加入「${tenantName}」`}
      submit={failures.length ? "重试未完成邀请" : list.length > 1 ? `创建 ${list.length} 份邀请` : "创建邀请"}
      width={560}
      onClose={onClose}
      onSubmit={async (f) => {
        if (!list.length) {
          setFailures([{ email: "", message: "请输入至少一个尚未处理的邮箱" }]);
          return;
        }
        const roleId = f.get("roleId");
        if (!roleId) {
          setFailures([{ email: "", message: "请先选择邀请角色" }]);
          return;
        }
        const out: InviteLink[] = [];
        const errors: InviteFailure[] = [];
        const retries: string[] = [];
        const attempted: string[] = [];
        for (const [index, email] of list.entries()) {
          try {
            const result = await api.post<{ link: string }>("/v1/invitations", { email, roleId });
            out.push({ email, link: result.link });
            attempted.push(email);
          } catch (e) {
            if (e instanceof ApiError && e.status === 400) {
              errors.push({ email, message: [e.message, ...e.details.map((d) => d.message)].join("；") });
              retries.push(email);
              continue;
            }
            // 掉线或服务错误不代表未落库；先停这一批，不能默默重发这一个地址。
            if (!(e instanceof ApiError) || e.status >= 500) {
              errors.push({ email, message: "创建结果未确认，请先在待接受邀请中核对" });
              attempted.push(email);
            } else {
              errors.push({ email, message: e.message });
              retries.push(email);
            }
            const unsent = list.slice(index + 1);
            errors.push(...unsent.map((address) => ({ email: address, message: "未提交" })));
            retries.push(...unsent);
            break;
          }
        }
        setLinks((current) => [...current, ...out]);
        setFailures(errors);
        setProcessed((current) => [...current, ...attempted]);
        setEmails(retries.join("\n"));
        if (attempted.length) await qc.invalidateQueries({ queryKey: ["invitations"] });
      }}
    >
      <InviteLinks links={links} />
      {failures.length > 0 && (
        <div role="alert">
          <Alert tone="warning">
            <ul>
              {failures.map(({ email, message }) => (
                <li key={email}>{email ? `${email}：${message}` : message}</li>
              ))}
            </ul>
          </Alert>
        </div>
      )}
      <Field label="邮箱" hint="已经是其他公司成员的人也可以邀请，他会在顶栏多出一个可切换的公司。">
        <Textarea className="min-h-20" placeholder="一行一个，或用逗号分隔" value={emails} onChange={(e) => setEmails(e.target.value)} />
      </Field>
      <Field label="角色" hint={roleHint}>
        <RoleSelect />
      </Field>
      <Alert tone="muted">邀请链接一次有效，7 天过期。可以重发、撤销，也可以复制链接自己转发。</Alert>
    </FormDialog>
  );
}

export function CreateUserDialog({ onClose }: { onClose: () => void }) {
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
        <RoleSelect />
      </Field>
    </FormDialog>
  );
}

export function RoleDialog({ member, onClose }: { member: Member; onClose: () => void }) {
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
        <RoleSelect initial={{ id: member.roleId, key: member.roleKey, name: member.roleName }} />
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
