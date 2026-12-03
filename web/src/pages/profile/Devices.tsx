// 「登录过的设备」（原版个人设置 · 账号与安全）：当前设备排第一，其余可单独退出或一键全部退出。
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { describeAgent } from "../../lib/agent";
import { api } from "../../lib/api";
import type { Session } from "../../lib/types";
import { useConfirm } from "../../ui/confirm";
import { useToast } from "../../ui/feedback";
import { Icon } from "../../ui/icons";
import { Badge, Button } from "../../ui/primitives";

function useLastUsed() {
  const { t } = useTranslation();
  return (iso: string) => {
    const d = new Date(iso);
    const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    return t("devices.lastUsed", { at: t("devices.date", { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), hm }) });
  };
}

export function Devices() {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const lastUsed = useLastUsed();
  const q = useQuery({ queryKey: ["me", "sessions"], queryFn: () => api.get<{ data: Session[] }>("/v1/me/sessions") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["me", "sessions"] });
  const revoke = useMutation({ mutationFn: (id: string) => api.del(`/v1/me/sessions/${id}`), onSuccess: refresh });
  const revokeOthers = useMutation({ mutationFn: () => api.post("/v1/me/sessions/revoke-others", {}), onSuccess: refresh });
  const rows = q.data?.data ?? [];
  const others = rows.filter((s) => !s.current).length;

  const one = async (s: Session) => {
    if (!(await confirm({ title: t("devices.signOut"), body: t("devices.confirmOne"), confirmText: t("devices.signOut"), danger: true }))) return;
    await revoke.mutateAsync(s.id);
    toast(t("devices.done"));
  };
  const all = async () => {
    if (!(await confirm({ title: t("devices.signOutOthers"), body: t("devices.confirmOthers"), confirmText: t("devices.signOutOthers"), danger: true })))
      return;
    await revokeOthers.mutateAsync();
    toast(t("devices.done"));
  };

  return (
    <section data-slot="card" className="max-w-none overflow-hidden rounded-xl border border-border bg-card text-sm shadow-xs">
      <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
        <div className="flex items-baseline gap-2">
          <span className="font-medium">{t("devices.title")}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{t("devices.count", { n: rows.length })}</span>
        </div>
        <Button variant="outline" small danger disabled={!others || revokeOthers.isPending} onClick={all}>
          {t("devices.signOutOthers")}
        </Button>
      </div>
      <ul>
        {rows.map((s) => {
          const ua = describeAgent(s.userAgent);
          return (
            <li key={s.id} className="flex items-center gap-3 border-b px-3 py-2 last:border-0">
              <Icon name={ua.mobile ? "smartphone" : "laptop"} className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">{ua.label ?? t("devices.unknown")}</div>
                <div className="text-xs text-muted-foreground tabular-nums">{s.ip ?? "—"}</div>
              </div>
              {s.current ? (
                <Badge variant="success">{t("devices.current")}</Badge>
              ) : (
                <>
                  <span className="text-xs text-muted-foreground tabular-nums">{lastUsed(s.lastSeenAt)}</span>
                  <Button variant="outline" small disabled={revoke.isPending} onClick={() => one(s)}>
                    {t("devices.signOut")}
                  </Button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
