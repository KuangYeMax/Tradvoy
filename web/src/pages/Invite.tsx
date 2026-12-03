// 接受邀请：新账号填姓名和密码；已有活跃公司的账号先登录；无活跃公司的老账号用原密码接受。
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { api, ApiError } from "../lib/api";
import { useMe } from "../lib/session";
import type { InvitationPeek } from "../lib/types";
import { N } from "../ui/noco.gen";
import { AuthField, AuthInput, PasswordInput, SubmitButton } from "./AuthFields";
import { AuthLayout } from "./AuthLayout";

// 令牌在链接的 # 片段里（浏览器不发给服务器，访问日志里没有）；去登录再回来时暂存在本标签页的 sessionStorage，不放进网址。
const KEY = "tv_invite_token";

export function Invite() {
  const { hash } = useLocation();
  const fromHash = decodeURIComponent(hash.replace(/^#/, ""));
  if (fromHash) sessionStorage.setItem(KEY, fromHash);
  const token = fromHash || sessionStorage.getItem(KEY) || "";
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const peek = useQuery({
    queryKey: ["invite", token],
    queryFn: () => api.post<InvitationPeek>("/v1/public/invitations/peek", { token }),
    retry: false,
    enabled: Boolean(token),
  });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (peek.isLoading) return null;
  if (!token || peek.error || !peek.data)
    return (
      <AuthLayout title="邀请链接不可用" sub={peek.error instanceof ApiError ? peek.error.message : "链接已失效"}>
        <Link className={N.loginSubmit} data-slot="button" to="/login">
          去登录
        </Link>
      </AuthLayout>
    );
  const p = peek.data;
  const recover = p.hasAccount && p.requiresExistingPassword && !me;
  const accept = async (e?: FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    const f = e ? new FormData(e.currentTarget) : undefined;
    setBusy(true);
    setError(undefined);
    try {
      await api.post("/v1/public/invitations/accept", f ? { token, ...(recover ? {} : { name: f.get("name") }), password: f.get("password") } : { token });
      sessionStorage.removeItem(KEY);
      await qc.resetQueries();
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "接受邀请失败，请稍后再试");
    } finally {
      setBusy(false);
    }
  };
  const title = `加入「${p.tenantName}」`;
  if (p.hasAccount && !me && !recover)
    return (
      <AuthLayout title={title} sub={`${p.email} 已有 Tradvoy 账号，请先登录，再回到这个链接接受邀请。`}>
        <Link className={N.loginSubmit} data-slot="button" to={`/login?next=${encodeURIComponent("/invite")}`}>
          登录后接受邀请
        </Link>
      </AuthLayout>
    );
  if (p.hasAccount && !recover)
    return (
      <AuthLayout title={title} sub={`以 ${me?.user.email} 的身份加入。加入后可以在顶栏切换公司。`}>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void accept();
          }}
        >
          {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
          <SubmitButton busy={busy}>接受邀请</SubmitButton>
        </form>
      </AuthLayout>
    );
  return (
    <AuthLayout title={title} sub={recover ? `输入 ${p.email} 的原密码，接受邀请后直接进入。` : `为 ${p.email} 设置姓名和密码，完成后直接进入。`}>
      <form data-slot="feedback-form" noValidate onSubmit={accept}>
        <div data-slot="field-group" className={N.fieldGroup}>
          {!recover && <AuthField label="姓名">{(id) => <AuthInput id={id} name="name" autoComplete="name" required autoFocus />}</AuthField>}
          <AuthField label={recover ? "原密码" : "密码"} error={error}>
            {(id) => <PasswordInput id={id} name="password" autoComplete={recover ? "current-password" : "new-password"} autoFocus={recover} required />}
          </AuthField>
          <SubmitButton busy={busy}>{busy ? "正在加入…" : "接受邀请并进入"}</SubmitButton>
        </div>
      </form>
    </AuthLayout>
  );
}
