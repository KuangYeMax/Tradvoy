# 第三方产物登记

| 文件 / 依赖                        | 来源                                                                          | 版本 / 校验         | 许可依据                  |
| ---------------------------------- | ----------------------------------------------------------------------------- | ------------------- | ------------------------- |
| `tailwindcss`、`@tailwindcss/vite` | npm，构建时按源码类名生成工具类                                               | 见 `pnpm-lock.yaml` | MIT                       |
| `tw-animate-css`                   | npm，弹层进出场动画工具类                                                     | 见 `pnpm-lock.yaml` | MIT                       |
| `web/src/styles/extra.css`         | 设计稿原型 `方案-1比1/_src/extra.css`（本项目设计官产出）                     | 随设计稿            | 本项目自有                |
| 字体 Inter、Noto Sans SC           | npm `@fontsource-variable/inter`、`@fontsource-variable/noto-sans-sc`，自托管 | 见 `pnpm-lock.yaml` | SIL Open Font License 1.1 |

## 已移除

- `web/src/styles/noco.css`（从 NocoCRM 演示站抓下的 Tailwind 编译样式表，使用许可未确认）：按况野 2026-12-03 的决定不再分发，当前源码与构建已移除。早期私有 PR 提交仍保留旧产物；本 PR 不通过保留这些祖先的 merge commit 将其带入 main，验收后使用 squash，不改写既有分支。
  替代：`web/src/styles/theme.css`（自有主题，设计变量的取值对照原版：颜色、圆角、阴影、紧凑主题间距）和 `web/src/styles/components.css`（自写的组件外观规则），工具类由 Tailwind 按我们自己的源码生成。
  替换前后在 13 个界面状态（浅色 / 深色、弹窗、焦点）逐元素比对计算样式一致、截图逐像素一致。

`web/src/ui/noco.gen.ts` 由 `scripts/design/extract_noco_classes.py` 从设计稿的页面快照抽取类名串生成（只有类名，不含样式）；`pnpm check:classes` 校验手写类名都能生成样式。
