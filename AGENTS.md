# 时习 agent guide

时习是本机学习工具，基于 Next.js 16 与 SQLite：导入网页或 PDF，经模型提炼成卡片，按固定的艾宾浩斯阶梯复习（`src/lib/srs/scheduler.ts`），并支持 Anki CSV 导出与快照备份。许可证为 PolyForm Noncommercial 1.0.0。

分工：Claude 只改设计包；代码、测试、提交和合入由其他 Harness 做。

<!-- development-workflow:begin v2 -->

```text
Project-ID: personal-study
Worktree-Root: /Users/sakurasep/Documents/Code/Project/Project Worktree/personal-study
通用流程见 `~/.codex/guidance/development-workflow.md`：分支、worktree、状态、收尾、签字以它为准。
设计包只在本机 Project/Design/shixi/，不进仓库，代码和测试不读设计包路径。
```

<!-- development-workflow:end -->

## 常用命令

在仓库根目录运行。Node 版本以 `.nvmrc` 为准（当前为 24）。

- `npm run dev`：本机启动（`scripts/start-local.mjs`）
- `npm run typecheck`：`tsc --noEmit`
- `npm run lint`：`eslint .`
- `npm test`：`vitest run`
- `npm run build`：`next build`
- `npm run e2e`：Playwright，`e2e` 与 `layout` 两个项目
- `npm run ingest:check`：`scripts/ingest-check.ts`，会抓取网页，运行前确认网络范围
- `npm run db:generate`：Drizzle 生成迁移；`npm run db:seed`：写入种子数据
- `npm run capture`、`npm run capture:pdf`：截图与 PDF 预览脚本

## 本项目更严格的要求

- 测试与检查不调用真实模型：测试中设 `SHIXI_FAKE_MODEL=1`，或对路由做 mock（见 `docs/acceptance/records/P1-05.md`）。
- 组件和路由文件不写 CJK 字面量（S-29，见 `src/copy/no-literals.test.ts`）；中文文案放在 `src/copy/`。
- 验收记录写入 `docs/acceptance/records/`；未运行的检查写 `NOT RUN`，不写成通过。
- 公开仓库：文件中只写本机路径，不写凭据、邮箱或其他私人信息。

## 已授权的操作

提交、合入、发布都需用户授权。本文件不预先授权任何操作。
