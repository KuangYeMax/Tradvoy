// 登录（原版登录页 1:1）：用户名或邮箱 + 密码。
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router";
import { api } from "../lib/api";
import { authFeedback } from "../lib/auth-feedback";
import { afterLogin } from "../lib/auth-navigation";
import { useMe } from "../lib/session";
import { N } from "../ui/noco.gen";
import { AuthField, AuthInput, PasswordInput, SubmitButton } from "./AuthFields";
import { AuthLayout } from "./AuthLayout";

export function Login() {
  const { data: me } = useMe();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const next = afterLogin(params.get("next"), hash);
  if (me) return <Navigate to={next} replace />;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await api.post("/v1/auth/login", { identifier: f.get("identifier"), password: f.get("password") });
      await qc.resetQueries();
      navigate(next, { replace: true });
    } catch (err) {
      setError(authFeedback(err, "登录失败，请稍后再试"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout title="欢迎回来" sub="使用用户名或邮箱和密码登录。">
      <form data-slot="feedback-form" noValidate onSubmit={submit}>
        <div data-slot="field-group" className={N.fieldGroup}>
          <AuthField label="用户名或邮箱">{(id) => <AuthInput id={id} name="identifier" autoComplete="username" required autoFocus />}</AuthField>
          <AuthField label="密码" error={error}>
            {(id) => <PasswordInput id={id} name="password" autoComplete="current-password" required />}
          </AuthField>
          <SubmitButton busy={busy}>{busy ? "正在登录…" : "登录"}</SubmitButton>
        </div>
      </form>
    </AuthLayout>
  );
}
