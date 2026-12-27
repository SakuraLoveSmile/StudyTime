# FX-20261227 采纳只处理页面列出过的草稿

- 当前状态：实现中（待独立评审）
- 质量通道：最小修复。七条严格条件未命中：只改采纳动作与导入页内部传参，DB 结构/对外 HTTP/CLI/模型/依赖都不变；没有新的模块或数据来源。倾向项「跨多个组件」，取最小修复理由：根因和改法唯一（把页面列出的 id 传进去，只处理交集）。
- 计划档：完整档（跨 `src/app/actions/drafts.ts`、`src/app/(app)/import/ImportPageClient.tsx`、`src/components/import/ImportScreen.tsx`、`src/components/import/DraftsReview.tsx`）
- 工作树：`/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-study/20261227-fix-fx20261227-adopt-listed`
- 分支：`fix/20261227-fx20261227-adopt-listed`，从 `main` `57889dc` 切出；约定合入 `main`。授权：第二批全部按建议。

## 目标

旧待审页点「采纳」只处理页面打开时列出过的草稿：勾选的变成已采纳，列出但没勾的丢弃；页面打开后才新增的待审草稿保留 pending，不无提示消失。仍有待审时来源保持 `review`（`progress 100`、`failReason null`），全部处理完才 `ready`。

## 做法

- `adoptDrafts(sourceId, checkedIds, listedIds)` 增加必填的 `listedIds`；循环只处理 `listedIds` 里的 pending 卡，未列出的计数保留；`sources.status = remaining > 0 ? 'review' : 'ready'`，`progress = 100`、`failReason = null`。`href` 仍返回 `/lesson/<sourceId>`。`ready` 来源保持原来的早退行为。
- `DraftsReview` 的 `onAdopt(checkedIds, listedIds)` 传 `rows.map(row => row.id)`；`ImportScreen` / `ImportPageClient` 透传，`ImportPageClient` 调 `adoptDrafts(view.sourceId, ids, listedIds)`。
- 所有现有测试/其它调用方补上第三个参数。
- 文件：`src/app/actions/drafts.ts`、`src/app/(app)/import/ImportPageClient.tsx`、`src/components/import/ImportScreen.tsx`、`src/components/import/DraftsReview.tsx`；测试 `src/app/actions/drafts.test.ts`、`src/components/import/ImportScreen.test.tsx`、`src/app/api/import/route.test.ts`、`src/lib/distill/followup.test.ts`。

## 架构变动

- 新模块（含职责、调用关系或数据流变化）：无。仅让采纳动作多接收页面列出的 id。
- 公共接口：无。`adoptDrafts` 是内部 server action，签名随调用方一起改；不存在对外 HTTP/CLI/DB 接口。
- 数据迁移：无。
- 新依赖：无。

## 验证

- 先写失败测试：`src/app/actions/drafts.test.ts` 的新用例在改前失败（页面打开后插入的待审卡被改为 discarded），改后通过。
- 改后：`npx vitest run src/app/actions/drafts.test.ts src/components/import/ImportScreen.test.tsx src/app/api/import/route.test.ts src/lib/distill/followup.test.ts` → 4 文件 54 条通过。
- `npm run typecheck`、`npm run lint` 退出 0（Node 24.21.0、临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1`）。
- NOT RUN：整批合入后的全量门禁；独立评审。

## 独立评审与回应

待做。

## 下一步

独立评审 → 回应 → 合入 main（需要时同步 F 的新 `onRerun` 改动）→ 受影响检查。
