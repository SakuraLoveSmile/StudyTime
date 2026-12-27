# FX-20261227 采纳只处理页面列出过的草稿

- 当前状态：待体验（独立评审通过，已合入 main）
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

- 先写失败测试（版本 `e5adfe5` 的父提交上，未改实现）：`npx vitest run src/app/actions/drafts.test.ts` 退出 1，5 passed / 1 failed；失败为「expected [...] to deeply equal [...]」多出后来插入的卡（它被错误改成 discarded），日志 `/tmp/shixi-l-red.log`。改后（`e5adfe5`）通过。
- 改后（`e5adfe5`）：`npx vitest run src/app/actions/drafts.test.ts src/components/import/ImportScreen.test.tsx src/app/api/import/route.test.ts src/lib/distill/followup.test.ts` → 4 文件 54 条通过。
- `npm run typecheck`、`npm run lint` 退出 0（Node 24.21.0、临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1`）。
- NOT RUN：整批合入后的全量门禁；独立评审。

## 独立评审与回应

2026-12-27，独立评审三号（W18，版本 `e5adfe5`）：**通过，重要 0 条**，核对通道/档位成立，逻辑与调用方完整，独立复跑 4 文件 54 条 + tsc + 改动文件 eslint 通过。
- 次要 1：验证记录没写版本、改前失败输出与证据位置。→ **已修**：本节上方的验证已补版本 `e5adfe5`、改前退出码和失败断言、日志位置。
- 次要 2：只测了 `checkedIds ⊆ listedIds`，没测 checked 里有、listed 里没有的 id 不应被采纳。→ **已修**：新增调用 `adoptDrafts(sourceId, [later.id], [])` 后断言后来那张卡仍 pending、来源仍 review；随后正常采纳，测试通过。均为测试/记录修正，实现未变；按最小修复·完整档由执行方自核，改动只加强证据，不需要复评。

## 合入前同步

2026-12-27 把 main `fc70bf6` 干净合入本分支（merge `bd89d5c`，无冲突；已含 I/J/K 与 ts-fsrs 删除）。同步后重跑 typecheck、lint 和四个相关测试：4 文件 55 条通过（多出 I 的 1 条）。评审过的 L 文件未变，评审仍有效。

## 合入与整批门禁

- 合入 main：`e8c680ac7840a32a01e3300b502a52bcbcb0754b`（父 `fc70bf6` + `1489eab`）。
- 整批门禁（main `565916a`，Node 24.21.0，临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1`、`SHIXI_MODEL=` 置空）：typecheck 0、lint 0、vitest **88 文件 678 条通过**、build 0、e2e **202 passed (1.3m)**。
- 后续 F 合入（`565916a`）时 `ImportScreen` 的 props 已把 F 的 `onRerun?` 与本项 `onAdopt(checkedIds, listedIds)` 合并，见 F 记录。

## 下一步

等用户验收；只有用户明确确认后才写「已验收」。
