# 开发约定（人和 AI 都照这个来）

## 复刻铁规矩（况野 2026-12-05 拍板 #30，先读这条）

凡是涉及 NocoCRM（锁定版本 `v1.0.0-beta.94` / `03a276e2`）已有的功能，**前端和后端都先 1:1 复刻原版**：

- 布局、配色、字体字号、组件尺寸留白圆角阴影、图标
- 交互行为：侧栏收起、手机抽屉、保存失败保留输入、加载 / 空 / 无结果 / 失败各自提示、快捷键、排序默认方向等
- 接口与数据规则、校验和报错

不确定时以原版源码和 demo 为准。代码结构可以不同，但用户看到的和用到的必须一样。

任何偏离原版的地方必须写进 [`docs/复刻/差异清单.md`](docs/复刻/差异清单.md)，只有况野确认保留的才算合规。「只会更好清单」G-01～G-38 仍有效，不必再抄进差异清单。以前设计稿里的例外（如自托管 Inter 字体、`tv-btn-sm` 13px 等）在复刻阶段不再作数，一律对齐原版。中文化、多公司等顶层文档已拍板的非 NocoCRM 功能不受此限。

验收时除 CI 外，要对照原版 demo 点一遍交互；没进差异清单（也不在 G-01～G-38 里）的差异视为不通过。

先读 `ARCHITECTURE.md`。改了目录、流程、接口，同一个 PR 里更新它。开工必读入口还在 `docs/复刻/README.md`。

## 本地运行

```bash
pnpm install
bash scripts/make-env.sh          # 生成 .env（随机口令，不进仓库）
pnpm db:up                        # 起本仓库自己的 PG17（.pgdata，端口 55447），不碰共享集群
pnpm seed                         # 迁移 + 演示账号（admin.a@tradvoy.local / Tradvoy#2026 等）
pnpm dev:server & pnpm dev:web    # 接口 8817，前端开发服务器代理 /v1
pnpm check                        # 提交前：lint、format、typecheck、行数、契约、行级安全、测试
```

## 编码

- TypeScript 严格模式；文件名小写短横线；React 组件 PascalCase；类型用 `type`。
- **单文件不超过 500 行**（生成文件、词条除外），`pnpm check:lines` 卡住。超了就按职责拆。
- **同一段逻辑只留一处**。记录类对象（线索、公司、联系人、商机、任务）共用 `server/modules/records/`，差异写在字段登记表 `shared/objects.ts`。
- 注释只写「为什么」，不复述代码。
- 表名、列名只能来自字段登记表，绝不拼接用户输入。
- 不写定时全量重读；统计用 SQL 聚合；列表必须分页且有索引（需求 §2.3）。

## 错误处理

- 统一用 `AppError(code)` 抛出，码在 `shared/errors.ts` 登记（HTTP 状态、中英文提示、什么时候出现）。新码要跑 `pnpm gen:contract`。
- **只在边界捕获**：HTTP 由 `app.onError` 统一转成 `{ error: { code, message, requestId, details } }`；数据库错误由 `fromDatabase` 翻译。业务代码里不要 try/catch 后吞掉。
- 校验失败统一 `VALIDATION_FAILED`，`details` 给出字段和中文原因。

## 日志

- pino 结构化 JSON；请求日志自动带 `requestId`、`tenantId`、`userId`。
- 用 `c.var.log`，不要 `console.log`。
- **禁止记录**密码、令牌、API 密钥、Cookie、邮件正文；`server/http/logger.ts` 的脱敏列表兜底，`tests/logging.test.ts` 验证。

## 数据库

- 迁移放 `db/migrations/NNN_说明.sql`，一个文件一个事务；已合入主分支的迁移不改，只追加。
- 新业务表必须：`tenant_id`、复合外键、每个外键有索引、RLS + FORCE + 策略、给 `tradvoy_app` 的最小授权。`pnpm check:rls` 会查。
- 只用 `tradvoy_` 开头的库；`scripts/reset-db.sh` 拒绝别的库名。

## 接口

- 当前公开接口统一用 `/v1` 前缀，用 `defineRoute` 定义（自动带上统一错误响应），输入输出都是 zod schema，必须写 `summary`。
- **同一主版本保持向后兼容**：可新增接口、可选请求字段和不破坏既有解析的响应字段。删除或重命名字段、改类型或含义、增加必填项、改变既有状态码或错误码含义，均按破坏性变更处理；扩充响应枚举也要检查旧客户端。
- **破坏性变更另开主版本**（如 `/v2`）。PR 说明受影响的调用方、旧新接口并行期、迁移步骤和下线条件；通知并确认迁移之后，才能移除旧版本。安全修复不能为了兼容而继续放行越权，需记录影响并补回归。
- **契约变更需测现有调用**：测试输出形状、状态码、错误码和主要行为；同一主版本的旧调用不应需要改代码。
- 改了接口跑 `pnpm gen:contract`，把 `docs/openapi.json`、`docs/error-codes.md` 一起提交；CI 的 `check:contract` 发现漂移就失败。

## 测试

- 集成测试连真数据库 `tradvoy_test`（每次测试前重建），测接口行为，不测内部实现。
- 涉及隔离、权限的功能必须有「别家公司 / 无权限的人做不到」的用例。

## 提交与分支

- 中文 Conventional Commits：`feat: 线索转化一次提交`、`fix: 邮件匹配未走索引`、`perf:`、`docs:`、`test:`、`chore:`。
- main 只通过 PR 合入，CI 不过不能合；每个里程碑一个分支（`m0-foundation`、`m1-...`），堆叠 PR 只用 merge 更新，不 force-push。
- 密钥只放环境变量，`.env.example` 列出名字，不提交 `.env`。

## 前端样式

- 只用原版类名：结构类从 `web/src/ui/noco.gen.ts` 取；手写类名提交前跑 `pnpm check:classes`（Tailwind 生成不了、自有样式里也没有的会报错）；不引入原版的编译样式表，主题变量在 `web/src/styles/theme.css`。
- 原版页面改动要附并排对照截图（`pnpm screenshots` + `scripts/design/side_by_side.py`）。
