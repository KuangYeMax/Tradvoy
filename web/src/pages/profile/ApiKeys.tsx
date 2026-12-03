// 个人设置 → API 密钥：新建时只显示一次完整密钥，之后只显示末 4 位。
import { useConfirm } from "../../ui/confirm";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, ApiError } from "../../lib/api";
import type { ApiKey, Page as PageResult } from "../../lib/types";
import { usePage } from "../../shell/AppShell";
import { useToast } from "../../ui/feedback";
import { Page } from "../../ui/page";
import { Alert, Button, Dialog, Field, Input } from "../../ui/primitives";
import { DataTable } from "../../ui/table";

export function ApiKeys() {
  usePage([{ label: "个人设置", to: "/profile" }, { label: "API 密钥" }]);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [paging, setPaging] = useState({ page: 1, pageSize: 20 });
  const { page, pageSize } = paging;
  const keys = useQuery({
    queryKey: ["api-keys", page, pageSize],
    queryFn: () => api.get<Required<PageResult<ApiKey>>>(`/v1/me/api-keys?page=${page}&pageSize=${pageSize}`),
  });
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [token, setToken] = useState<string>();
  const create = async () => {
    try {
      const r = await api.post<{ token: string }>("/v1/me/api-keys", { name, expiresInDays: null });
      setToken(r.token);
      setPaging((current) => ({ ...current, page: 1 }));
      await qc.invalidateQueries({ queryKey: ["api-keys"] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "创建失败", "error");
    }
  };
  const revoke = async (k: ApiKey) => {
    if (!(await confirm({ title: `吊销「${k.name}」？`, body: "用这个密钥的程序会立即失效。", confirmText: "吊销", danger: true }))) return;
    try {
      await api.del(`/v1/me/api-keys/${k.id}`);
      if (page > 1 && keys.data?.data.length === 1)
        setPaging((current) => (current.page === page && current.pageSize === pageSize ? { ...current, page: page - 1 } : current));
      await qc.invalidateQueries({ queryKey: ["api-keys"] });
      toast("已吊销");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "吊销失败", "error");
    }
  };
  const close = () => {
    setCreating(false);
    setToken(undefined);
    setName("");
  };
  return (
    <Page
      title="API 密钥"
      desc="用你的身份调用 Tradvoy 接口（Authorization: Bearer …）。权限和你本人一样。"
      actions={
        <Button icon="plus" onClick={() => setCreating(true)}>
          新建密钥
        </Button>
      }
    >
      <DataTable
        rowKey={(k) => k.id}
        rows={keys.data?.data ?? []}
        server={{ ...paging, total: keys.data?.meta.total ?? 0, onChange: (next) => setPaging({ page: next.page, pageSize: next.pageSize }) }}
        empty={keys.isPending ? "正在加载…" : keys.isError ? "加载失败，请重试" : "还没有 API 密钥"}
        columns={[
          { key: "name", title: "名称", render: (k) => k.name },
          { key: "key", title: "密钥", render: (k) => <span className="tv-mono text-muted-foreground">tvk_••••{k.last4}</span> },
          { key: "at", title: "创建时间", render: (k) => k.createdAt.slice(0, 10) },
          { key: "used", title: "最近使用", render: (k) => k.lastUsedAt?.slice(0, 10) ?? "从未" },
          {
            key: "ops",
            title: "",
            align: "right",
            render: (k) => (
              <Button variant="outline" small danger onClick={() => revoke(k)}>
                吊销
              </Button>
            ),
          },
        ]}
      />
      {creating && (
        <Dialog
          title={token ? "密钥已创建" : "新建 API 密钥"}
          width={520}
          onClose={close}
          footer={
            token ? (
              <Button onClick={close}>完成</Button>
            ) : (
              <>
                <Button variant="cancel" onClick={close}>
                  取消
                </Button>
                <Button disabled={!name.trim()} onClick={create}>
                  创建
                </Button>
              </>
            )
          }
        >
          {token ? (
            <div className="grid gap-3">
              <Alert tone="warning">完整密钥只显示这一次，关闭后只能看到末 4 位。请现在复制保存。</Alert>
              <div className="flex gap-2">
                <Input readOnly value={token} className="flex-1 font-mono text-xs" />
                <Button variant="outline" icon="copy" onClick={() => navigator.clipboard?.writeText(token).then(() => toast("已复制"))}>
                  复制
                </Button>
              </div>
            </div>
          ) : (
            <Field label="名称" hint="例如：Zapier、内部脚本">
              <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </Field>
          )}
        </Dialog>
      )}
    </Page>
  );
}
