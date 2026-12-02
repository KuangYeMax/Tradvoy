// 登录页右侧介绍区：由原版登录页 DOM 快照转写（类名不改），文案换成中文；去掉「审批」标签（审批默认关）。
import { Icon } from "../ui/icons";

export function LoginAside() {
  return (
    <aside aria-label="关于 Tradvoy" className="relative isolate hidden overflow-hidden border-l bg-muted xl:block">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(color-mix(in_oklch,var(--foreground)_14%,transparent)_1px,transparent_1px)] [background-size:16px_16px] -z-10 [mask-image:linear-gradient(to_bottom,black,transparent)]"
      />
      <div className="absolute inset-0 flex flex-col justify-center gap-8 p-12">
        <header className="max-w-md space-y-2">
          <h2 className="text-2xl leading-tight font-semibold tracking-tight">从第一条线索到签下合同。</h2>
          <p className="text-sm text-muted-foreground">AI 销售团队跟进每一条线索和商机，准备好每一次会议，拍板的永远是你。</p>
        </header>
        <div aria-hidden="true" className="grid w-full max-w-md gap-4">
          <ol className="flex items-center gap-2">
            <li className="flex items-center gap-2">
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors duration-500 bg-primary text-primary-foreground">
                线索
              </span>
            </li>
            <li className="flex items-center gap-2">
              <Icon name="chevron-right" className="size-4 text-muted-foreground/60" />
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors duration-500 bg-card text-muted-foreground shadow-xs">
                商机
              </span>
            </li>
            <li className="flex items-center gap-2">
              <Icon name="chevron-right" className="size-4 text-muted-foreground/60" />
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors duration-500 bg-card text-muted-foreground shadow-xs">
                成交
              </span>
            </li>
          </ol>
          <article className="rounded-2xl border border-border bg-card p-6 shadow-sm">
            <div className="h-28">
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">线索</p>
                    <h3 className="mt-1 truncate text-lg font-semibold">Emma Walsh / Northwind Logistics</h3>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground">车队调度，200 辆卡车 · 来自一封邮件</p>
                  </div>
                </div>
                <div className="mt-5">
                  <ol className="grid gap-1.5" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
                    <li className="grid gap-1.5">
                      <span className="h-1.5 rounded-full transition-colors duration-500 bg-primary" />
                      <span className="truncate text-xs transition-colors duration-500 font-medium text-foreground">新线索</span>
                    </li>
                    <li className="grid gap-1.5">
                      <span className="h-1.5 rounded-full transition-colors duration-500 bg-muted" />
                      <span className="truncate text-xs transition-colors duration-500 text-muted-foreground">跟进中</span>
                    </li>
                    <li className="grid gap-1.5">
                      <span className="h-1.5 rounded-full transition-colors duration-500 bg-muted" />
                      <span className="truncate text-xs transition-colors duration-500 text-muted-foreground">已转化</span>
                    </li>
                  </ol>
                </div>
              </div>
            </div>
            <div className="mt-4 border-t border-border pt-4">
              <p className="mb-3 text-xs font-medium text-muted-foreground">动态</p>
              <ol className="grid h-40 content-start gap-3 overflow-hidden">
                <li className="flex animate-in items-start gap-2.5 duration-500 fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                    <Icon name="sparkles" className="size-3.5" />
                  </span>
                  <span className="min-w-0 pt-0.5 text-sm leading-5">
                    <span className="font-medium">AI</span>
                    <span className="text-muted-foreground">从邮件里整理出了这条线索</span>
                  </span>
                </li>
              </ol>
            </div>
            <div className="mt-4 border-t border-border pt-4">
              <div className="flex items-center gap-3">
                <div className="flex -space-x-1">
                  <span className="relative grid size-7 place-items-center border-2 border-card text-[0.6875rem] font-medium transition-all duration-500 rounded-full bg-muted text-muted-foreground opacity-45">
                    SB
                  </span>
                  <span className="relative grid size-7 place-items-center border-2 border-card text-[0.6875rem] font-medium transition-all duration-500 rounded-lg bg-primary/10 text-primary z-10 scale-110 ring-2 ring-primary">
                    <Icon name="sparkles" className="size-3.5" />
                  </span>
                  <span className="relative grid size-7 place-items-center border-2 border-card text-[0.6875rem] font-medium transition-all duration-500 rounded-lg bg-primary/10 text-primary opacity-45">
                    <Icon name="square-check-big" className="size-3.5" />
                  </span>
                  <span className="relative grid size-7 place-items-center border-2 border-card text-[0.6875rem] font-medium transition-all duration-500 rounded-lg bg-primary/10 text-primary opacity-45">
                    <Icon name="sparkles" className="size-3.5" />
                  </span>
                  <span className="relative grid size-7 place-items-center border-2 border-card text-[0.6875rem] font-medium transition-all duration-500 rounded-lg bg-primary/10 text-primary opacity-45">
                    <Icon name="shield-check" className="size-3.5" />
                  </span>
                  <span className="relative grid size-7 place-items-center border-2 border-card text-[0.6875rem] font-medium transition-all duration-500 rounded-full bg-muted text-muted-foreground opacity-45">
                    DB
                  </span>
                  <span className="relative grid size-7 place-items-center border-2 border-card text-[0.6875rem] font-medium transition-all duration-500 rounded-full bg-info/10 text-info opacity-45">
                    EW
                  </span>
                </div>
                <span className="min-w-0 animate-in truncate text-xs font-medium duration-300 fade-in motion-reduce:animate-none">AI 跟进线索</span>
              </div>
            </div>
          </article>
          <ul className="flex flex-wrap gap-2">
            <li className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-500 border-primary/30 bg-primary/10 text-primary">
              <Icon name="inbox" className="size-3.5" />
              AI 收集
            </li>
            <li className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-500 border-border bg-card text-muted-foreground">
              <Icon name="sparkles" className="size-3.5" />
              AI 跟进
            </li>
            <li className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-500 border-border bg-card text-muted-foreground">
              <Icon name="kanban" className="size-3.5" />
              销售管道
            </li>
            <li className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-500 border-border bg-card text-muted-foreground">
              <Icon name="square-check-big" className="size-3.5" />
              任务准备
            </li>
            <li className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-500 border-border bg-card text-muted-foreground">
              <Icon name="mail" className="size-3.5" />
              邮件
            </li>
          </ul>
        </div>
      </div>
    </aside>
  );
}
