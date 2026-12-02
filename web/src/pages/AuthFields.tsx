// 登录页的输入框、密码框、提交按钮（原版 field / input-group 结构）。
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Icon } from "../ui/icons";
import { N } from "../ui/noco.gen";

export function AuthField({ label, error, children }: { label: string; error?: string; children: (id: string) => ReactNode }) {
  const id = `f-${label}`;
  return (
    <div role="group" data-slot="field" data-orientation="vertical" data-invalid={error ? "true" : undefined} className={N.field}>
      <div className={N.fieldLabelRow}>
        <label data-slot="field-label" className={N.fieldLabel} htmlFor={id}>
          {label}
        </label>
      </div>
      {children(id)}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function AuthInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input data-slot="input" className={N.loginInput} {...props} />;
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div data-slot="input-group" role="group" className={N.inputGroup}>
      <input data-slot="input-group-control" type={show ? "text" : "password"} className={N.inputGroupControl} {...props} />
      <div role="group" data-slot="input-group-addon" data-align="inline-end" className={N.inputGroupAddon}>
        <button
          type="button"
          data-slot="button"
          data-size="icon-xs"
          aria-label={show ? "隐藏密码" : "显示密码"}
          aria-pressed={show}
          className={N.eyeButton}
          onClick={() => setShow(!show)}
        >
          <Icon name={show ? "eye-off" : "eye"} />
        </button>
      </div>
    </div>
  );
}

export function SubmitButton({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <div role="group" data-slot="field" data-orientation="vertical" className={N.field}>
      <button type="submit" data-slot="button" className={N.loginSubmit} disabled={busy}>
        {children}
      </button>
    </div>
  );
}
