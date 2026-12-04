# Tradvoy 项目地图

面向十来人外贸公司的多公司 CRM。第一阶段 1:1 复刻 NocoCRM（需求见需求库 `外贸工作台/模块/00 NocoCRM 复刻/10. 需求方案.md`），界面以对方演示站和设计稿为准。

**每批交付都要同步更新本文件**：新目录、新流程、新接口写进来；和代码不一致的批次不通过。

## 技术栈

| 层     | 用什么                                                               | 为什么                                                              |
| ------ | -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 服务端 | Node 24 + Hono + @hono/zod-openapi                                   | 接口输入输出都是 zod schema，OpenAPI 由 schema 生成，不会和代码脱节 |
| 数据库 | PostgreSQL 17 + Kysely                                               | 行级安全（ENABLE + FORCE RLS）做公司隔离；Kysely 类型安全、不藏 SQL |
| 前端   | React 19 + Vite + TypeScript + Tailwind 4 + Base UI + TanStack Query | 主题变量照搬 NocoCRM，字体自托管                                    |
| 测试   | Vitest（真数据库、真应用，`app.request` 不走网络）                   | 测行为不测实现                                                      |

## 目录

```
server/
  main.ts            进程入口：起 HTTP、托管前端构建产物
  app.ts             组装应用：请求编号 → 语言 → 日志 → 鉴权 → /v1 路由；错误只在 onError 统一处理
  config.ts          只读环境变量（.env.example 列全）
  db/                连接池（pool）、表类型（schema）、公司上下文事务（tx：inTenant / asUser）
  http/              跨模块的 HTTP 基础：错误类型、鉴权中间件、日志、OpenAPI 帮手、口令与令牌
  modules/<模块>/    一个业务模块一个目录，routes.ts 是入口；在 modules/index.ts 登记
    auth/            登录、退出、切换公司、忘记 / 重置密码
    me/              个人设置：资料、语言、外观、API 密钥
    tenant/          当前公司资料（地址、Logo、税号、币种、时区、审批开关）
    members/ invitations/ roles/   用户管理、邀请、角色与权限（角色列表按页）、权限检查
    platform/        平台管理员开通 / 停用公司
    options/         选项字典（状态、阶段、原因等）；M0 只读，增改 / 合并 / 归档随选项配置页交付
    custom-fields/   自定义字段定义与取值校验
    records/         线索 / 公司 / 联系人 / 商机 / 任务的通用增删改查（字段登记表驱动）
    attachments/     附件与 Logo 上传
    audit/           审计日志与字段变更 diff（动态时间线的数据源）
shared/              前后端共用：错误码表（errors.ts）、权限模型（permissions.ts）、字段登记表（objects.ts）
db/migrations/       按序号执行的 SQL 迁移（一个文件一个事务）
scripts/             迁移、种子数据、门禁（行数、契约、行级安全）、本地数据库启停
perf/                压测数据生成、300 并发压测、EXPLAIN 报告
tests/               集成测试
web/                 前端（M0 起：登录、外壳、设置页；见 web/src 下各目录）
docs/                生成的契约（openapi.json、error-codes.md）、压测报告（perf/）、截图（screenshots/）
```

规划文档（尚未实现）：[背调设计](docs/背调-核心竞争力设计.md)定义开发前判断与询盘初筛的采购路径、条件对照和下一步；[研究依据](docs/背调-互联网研究-2026-12-04.md)保留来源与待验证边界，[双三角汇总](docs/双三角汇总.md)对应六类能力。[本轮文档验收](docs/背调-文档验收-2026-12-04.md)只验文档，不表示新增运行流程或接口。

模块边界：模块之间只通过 `shared/` 和 `server/db`、`server/http` 交互，不互相 import 路由文件；记录类对象的共同逻辑只在 `records/` 一处（避免对方「线索跟进 / 商机跟进两套代码」的问题）。

数据权限（P-10/P-11）：记录列表、详情、关联名称、编辑与删除都用 `records/scope.ts` 的同一数据库权限判定，上传附件在最终登记事务按当前成员、角色和规则重新判定。`data-rules/` 负责规则及主体绑定；成员、角色用同公司复合外键。每公司最多 64 条规则（含禁用），管理列表按页读取；权限检查使用成员 ID 或 API 密钥记录 ID，不接收密钥原文。

## 前端（web/）

界面要和原版 1:1，所以不是自己用 Tailwind 重新写一套样式，而是：

- 样式：Tailwind 4 按源码里的类名编译工具类；`theme.css` 是自有主题（设计变量取值对照原版：颜色、圆角、阴影、紧凑主题间距，含深色）；`components.css` 按 `data-slot` 统一表格、徽标、弹窗、焦点环、滚动条等外观；`extra.css` 是原型补充的样式（弹层、菜单、提示条等 `tv-*` 类）；`tv.css` 补极少数自有样式。不引入原版的编译样式表（况野 2026-12-03 决定）。
- `web/src/ui/noco.gen.ts`：从原版页面快照里按选择器抽出来的完整类名串（`N.sidebar`、`N.c_btnPrimary`…），JSX 只用这些常量拼结构。由 `scripts/design/extract_noco_classes.py` 生成，不手改。
- 手写的类名必须能生成样式（Tailwind 工具类或自有样式里定义的类），`pnpm check:classes`（`scripts/check-classes.ts`）把关，拼错的类名会报出来。
- 原版默认是紧凑主题：`<html data-theme="compact">`（`--spacing: .225rem`）。个人设置里「密度：宽松」切到 `data-theme="default"`。
- 字体：Inter + 苹方 / 微软雅黑，兜底自托管 Noto Sans SC（@fontsource 按 unicode-range 分片），不连 Google Fonts。

```
web/src/
  main.tsx  router.tsx      入口和路由表（地址去掉原版的 /crm 前缀）
  i18n.ts  locales/         多语言：i18next；zh-CN、en-US 随包，其余语言文件按需加载，缺键回落 en-US → zh-CN
  lib/                      api.ts（请求 + ApiError）、session.ts（当前用户）、types.ts（从后端 zod schema 推出的类型，只做 type import）、
                            dict.ts（字段名 / 选项名 / 国家名翻译）、badge.ts（选项 → 徽标颜色，内置状态照原版）、agent.ts（UA → 「Chrome · Linux」）
  ui/                       primitives（按钮、输入、勾选框、开关、弹窗…）、select（原版样式下拉框，取代原生 <select>）、
                            popover（弹层定位）、confirm（useConfirm()，取代 confirm()）、table（原版 data-table）、icons（lucide 白名单）、noco.gen.ts
  records/                  线索 / 公司 / 联系人 / 商机共用的页面：config.ts（每类对象的列、看板字段、详情卡片、表单、页签）、
                            ListPage（页头 + 视图栏 + 表格 / 看板）、toolbar（筛选、分组、列、批量）、Kanban、DetailPage（标题、卡片就地编辑、页签）、
                            activity（评论 + 时间线）、form（新建弹窗）、editors（按字段类型的输入控件）、state.ts（界面状态都在地址栏）
  shell/                    外壳：Sidebar、Header（切换公司、账户菜单、面包屑）、nav.ts（三套侧栏：应用 / 系统设置 / 个人设置）
  pages/                    Login、Invite、settings/*、platform/*、profile/*、Placeholder（未交付的页面写明在哪个里程碑）
```

用户管理的角色选择、成员与待接受邀请，以及个人 API 密钥，使用服务端分页。角色下拉翻页时保留当前选择；邀请角色显示由当前公司内同一条查询返回，不逐条查角色。平台公司按名称使用服务端查询与分页。已有账户登录后接受邀请时，令牌只随两个页面的 URL 片段传递，不进入 HTTP 请求网址或本地存储。

截图：`pnpm screenshots`、`pnpm screenshots:records`（服务先跑在 8817；记录页先 `pnpm seed:demo` 灌演示数据），并排对照图：`python3 scripts/design/side_by_side.py <设计目录>`。
记录页冒烟（真浏览器走新建、改状态、评论、批量、看板拖动、删除）：`npx tsx scripts/smoke-records.ts`。

记录页约定：

- 线索、公司、联系人和商机标题栏普通筛选共用紧凑菜单，按对象选择维度即选即用（线索及公司：状态、负责人、来源；联系人：负责人、在职、来源；商机的「状态」筛对应阶段、另有负责人和来源）；关键词沿用输入法和地址栏逻辑。负责人在菜单内按名查询，每次返回有限选项。视图栏的高级筛选独立保留。

- 列表的筛选、分组、排序、列、页码、批量都写进地址栏（`?f=…&group=…&sort=…&cols=…&bulk=1`），刷新和分享链接都能还原；列的选择另存本机。
- 看板每列单独查（每列 50 条，按更新时间倒序），列头条数 / 金额来自 `/groups`；拖到别的列就是改状态 / 阶段的 PATCH。
- 详情侧栏普通字段（R-07）：单击保留查看和选字；双击、铅笔、Enter/F2 才编辑。触屏用可见铅笔；保存走既有 PATCH，权限与只读规则不变。组合编辑和标题走各自的组件。
- 详情标题（R-07）：文本与侧栏共用编辑手势；真实只读和关联链接不变。标题编辑保留单行输入语义，Enter 或离开提交、Esc 取消；保存失败保留草稿。
- 详情组合金额（R-07）：金额与币种共用一个弹层，Enter 或离开时一次写入两项，Esc 不写；金额保留十进制字符串。联系人卡片内的营收按关联公司自身的编辑权限和记录写入。
- 详情链接：官网显示域名、LinkedIn 显示域名和路径；打开和复制保留完整地址。仅接受可解析的 HTTP(S) 跳转；列表单元格显示不变。
- 标题下的线索原始信息、公司介绍和商机描述（R-07）：长文可展开、可复制；可写者用双击、快捷键或铅笔编辑，输入保留换行，离开时保存，Esc 取消。继续按原文字段和读写权限处理。
- 一律不用浏览器原生 `<select>` / `confirm()`：下拉用 `ui/select.tsx`，确认用 `useConfirm()`。

## 公司隔离（多租户）

1. 每张业务表都有 `tenant_id`，开启 `ENABLE` + `FORCE ROW LEVEL SECURITY`，策略 `tenant_id = app.tenant_id()`（读写都限制）。
2. 应用以 `tradvoy_app` 角色连库（NOBYPASSRLS）。每个业务请求在一个事务里先执行 `set_config('app.tenant_id', …, true)`、`set_config('app.user_id', …, true)`，见 `server/db/tx.ts` 的 `inTenant`。没设公司时查询返回 0 行。
3. 外键都是复合键 `(tenant_id, x_id) → parent(tenant_id, id)`，一条记录不可能指向别家公司的数据。
4. 跨公司的少数操作（登录、会话解析、邀请、平台开通）走 `SECURITY DEFINER` 函数（属主 `tradvoy_auth`，`search_path` 固定），见 `db/migrations/005`、`006`。
5. `pnpm check:rls` 是门禁：每张表必须有 RLS + FORCE + 策略 + tenant_id 索引，应用角色不得 BYPASSRLS、读不到口令哈希、不能硬删软删除表、每个外键都有索引，并以应用角色实测「不带公司读 0 行」。

记录关联事务：`records/project.ts` 负责关联可见性与父节点锁；`records/company-relationships.ts` 实施 C-10、K-04 和 O-12，副作用在数据库集合处理并留审计。商机阶段金额按公司、阶段、币种、来源在原写事务内增量汇总。全量可见且不筛选或仅筛来源时读取汇总；其余按原权限条件精确聚合。名称三字符索引只缩小少量候选，回表仍校验原模糊匹配和权限；短词或宽匹配保留原查询。无其他筛选的阶段搜索，只对同一数据库快照、同公司且各自拥有全部查看权限的账号复用精确金额和计数；不共享权限、明细或关联名称。

线索查重提示 L-13：线索详情请求可选 includeDuplicates=true；复用同一个只读快照中已通过查看权限的源线索，再按公司内邮箱、电话、LinkedIn 及人名＋公司的派生键索引取候选，同样应用查看权限和 RLS。电话使用至少七位的双向后缀比较，不改保存格式；接口最多返回五条和命中理由，不返回匹配字段原值。这里只显示和导航，不修改或合并记录。L-14 与 CF-03 附加字段待各自交付。

线索 L-07（评论入口）：能看这条线索的人沿用既有评论权限。评论与「新线索 → 跟进中」在锁住该线索后的同一事务落库；只按本公司状态键条件更新并追加一次动态。关闭的状态不会被重开，未启用「跟进中」时保留评论。任务完成、邮件与 WhatsApp 入口不在此切片。

商机联系人 O-11 由 `records/opportunity-contacts.ts` 实现：两组均用游标分页；角色写入只修改一条关系并留审计。每页批量核对联系人编辑范围，主要联系人星标仍走联系人原有的 C-10 写入规则。隔离演示库可用 `TV_CHROME=/path/to/chromium npx tsx scripts/e2e-opportunity-contacts.ts` 回归。

## 鉴权

- 网页：登录后发 `tv_session` Cookie（httpOnly、SameSite=Lax），库里只存 sha256；写请求再校验 Origin。
- 接口：个人 API 密钥，`Authorization: Bearer tvk_…`，只存哈希，只显示末 4 位。
- 中间件 `server/http/auth.ts` 解析出 `Auth`（用户、当前公司、角色、权限），路由里用 `requireTenant / requireAdmin / requirePlatformAdmin`。
- 权限照 NocoCRM 默认：管理员全部；销售经理看 / 改全部、删自己创建的，能分配、审批、导出、发 WhatsApp；销售人员看全部、改 / 删自己负责的。记录范围在服务端生效（`records/scope.ts`）。

## 核心流程

| 流程                                                                                                 | 状态                     | 代码                                  |
| ---------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------- |
| 平台开通公司 → 写入出厂角色与选项 → 第一个管理员接受邀请                                             | M0 已有                  | `platform/`、`db/migrations/004、006` |
| 登录 → 选公司 → 会话；切换公司                                                                       | M0 已有                  | `auth/`                               |
| 记录增删改查：校验选项 / 归档选项 / 自定义字段 / 唯一值 → 写库 → 审计 diff                           | M0 已有（接口），页面 M1 | `records/service.ts`                  |
| 线索 → 公司 / 联系人 → 商机 → 成交（转化一次提交、阶段推进、赢单回写公司状态）                       | M1                       | `records/`（转化另立 `conversion/`）  |
| 邮件到达 → 按发件 / 收件地址、域名走索引找线索 / 联系人 / 公司 / 商机 → 归集（事件驱动，不轮询全量） | M3                       | `mail/`（规划）                       |
| AI 助手：销售专家对话、后台岗位、确认单                                                              | M4–M5                    | `ai/`（规划）                         |

接受邀请与创建或切换网页会话在同一数据库事务内；只有事务提交后才发新的会话 Cookie。

## 关键接口（/v1）

完整清单见 `docs/openapi.json`（运行时 `GET /v1/openapi.json`），错误码见 `docs/error-codes.md`。

| 路径                                                                               | 说明                                                                            |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `POST /v1/auth/login`、`/logout`、`/switch-tenant`、`/password`、`GET /v1/auth/me` | 登录、退出、切换公司、改密码、当前身份（含可切换的公司）                        |
| `GET/PATCH /v1/tenant`                                                             | 公司资料、审批开关                                                              |
| `/v1/members`、`/v1/invitations`、`/v1/public/invitations/peek                     | accept`                                                                         | 用户管理（改角色、停用、踢下线、重置密码）与邀请 |
| `/v1/roles`、`/v1/roles/check`                                                     | 角色与权限（角色列表按页）、权限检查                                            |
| `/v1/platform/tenants`                                                             | 平台管理员开通 / 停用公司                                                       |
| `GET /v1/options?set=…`                                                            | 选项字典（M0 只读）                                                             |
| `/v1/custom-fields`                                                                | 自定义字段                                                                      |
| `/v1/records/{leads,companies,contacts,opportunities,tasks}`                       | 列表（分页、搜索、筛选、排序、团队 / 我的）、详情、新建、修改、删除、动态时间线 |
| `/v1/attachments`                                                                  | 上传、下载                                                                      |
| `/v1/me`、`/v1/me/api-keys`                                                        | 个人资料 / 语言 / 外观、个人 API 密钥（列表按页，仅本人、当前公司）             |

**内部路径约定**：对外一律 `/v1/...`；记录类统一为 `/v1/records/{object}`，不沿用 NocoCRM 的 `/main/api/...` 写法。破坏性变更开 `/v2`。

> 邀请注册按目标公司的口令规则校验；公司状态、口令规则和会话写入在同一事务内确认。已有账号不通过邀请改密码。没有启用公司的非平台老账号，凭有效邀请及原密码接受，复用登录失败额度；预览的 `requiresExistingPassword` 标识该分支。签发、重发、接受和移出成员在公司内先取得同一事务锁；加入或移出后，作废同公司同邮箱的其余未处理邀请。

## 性能规矩怎么落地（需求 §2.3）

- 列表服务端分页；取页和计数分两条 SQL（取页走 `(tenant_id, 排序列, id)` 索引，计数走仅索引扫描），不用 `count(*) OVER ()`。
- 线索名称包含搜索先按公司和三字符片段查候选，再用原 ILIKE、角色可见范围和精确分页校对；改名或归档时在同一事务同步候选。短词、带转义字符或没有合适片段的词走原查询。
- 启用数据范围的线索列表在只读 REPEATABLE READ 事务中读取规则、计数和取页；仅在数据库实例、可见快照、公司、查看人和实际查询均相同的情况下，在当前服务进程短时复用精确总数（有容量上限、副本不复用）。提交写入后新快照不会命中旧总数。深页可从较近的一端按完全反向顺序取页并翻回；不缓存记录、附件或权限。
- 线索单个自定义字段的简单等值条件先按公司、字段和定长摘要查候选，再用原 JSONB 条件复核；多条件和对象、数组继续走原查询。索引随写入事务更新，不存值原文。 有数据规则且索引候选不超过 512 条时，只按候选 ID 查权限和原条件，过多时保留普通查询。邮箱摘要仅加速候选，真正的比较仍由 PostgreSQL citext 判定。
- 关联名称一次 `ANY($ids)` 取回，`tests/query-count.test.ts` 断言列表 SQL 条数与行数无关。
- `pnpm perf:explain` 抓应用真实 SQL 跑 EXPLAIN，大表 Seq Scan 或 >200ms 即失败；`pnpm perf:load` 300 并发压测并采样内存。混合负载、隔离造数、硬限取证及启动命令见 `docs/perf/mixed-load.md`。
- 没有定时全量重读；报表统计用 SQL 聚合（M2 起）。
