# FX-20261227 复习结束页不显示「今日」角标

- 当前状态：待体验（独立评审通过，已合入 main）
- 质量通道：最小修复。七条严格条件未命中：不改 DB/接口/依赖/模型；只是一处界面状态。倾向项命中「跨多个组件」，取最小修复的理由：状态只在 AppShell 与 ReviewScreen 之间，不改数据来源。
- 计划档：完整档（`src/app/(app)/AppShell.tsx` 与 `src/components/review/ReviewScreen.tsx` 两个组件）
- 工作树：`/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-study/20261227-fix-fx20261227-review-done-badge`
- 分支：`fix/20261227-fx20261227-review-done-badge`，从 `main` `57889dc` 切出；约定合入 `main`。授权：第二批全部按建议。

## 目标与根因

规格 `mvp/SPEC.md` §2 的 `SH-NAV-BADGE`：结束页没有「今日」旁的数字。实际 `AppShell` 把服务端快照 `getDue()` 的 `due` 传给 `Shell`，进入复习后到 done 状态时没人更新它。`ReviewScreen.test.tsx` 的 done/empty 用例能过，是因为 `fixture/shell.ts` 对 `review-done`/`review-empty` 把 shell 的 `due` 写成了 0，掩盖了真实页面。

## 做法

- `AppShell` 内建一个内部 context（挂在原文件，不新增模块）：当前屏幕可申请隐藏今日角标；`Shell` 收到的 `due` 在隐藏时为 0，所以 `NavItem` 不渲染 `sh-nav-badge`。
- 导出 `useReviewDoneBadge(done)`；`ReviewScreen` 在 `view.phase === 'done'` 时调用，卸载时自动恢复（只要不在 done 页面就显示原来的角标）。不改 props、接口、数据。
- 新增 `src/components/review/ReviewDoneBadge.test.tsx`：用真实 `AppShell due={23}` 渲染 done 的 `ReviewScreen`，要求角标不存在；切回 question 与切走屏幕后角标回到 23。改前该测试失败（有 23），改后通过。

## 架构变动

- 新模块（含职责、调用关系或数据流变化）：无。context 写在原 `AppShell.tsx`，仅用于当前界面隐藏今日数字。
- 公共接口：无。
- 数据迁移：无。
- 新依赖：无。

## 验证

- 改前：`npx vitest run src/components/review/ReviewDoneBadge.test.tsx` 失败（done 页面仍有 `sh-nav-badge` 23）；改后该文件 1 条、`ReviewScreen.test.tsx` 8 条、`ReviewSession.test.tsx` 4 条通过。
- `npm run typecheck`、`npm run lint` 退出 0（Node 24.21.0，临时 `SHIXI_DB`，`SHIXI_FAKE_MODEL=1`）。
- NOT RUN：全量 build/e2e（整批末尾跑）；独立评审。

## 独立评审与回应

2026-12-27，独立评审二号（W17，版本 `209cab4`）：**通过，重要 0 条**。通道/架构判断成立；独立在临时副本跑 typecheck、eslint、目标 3 文件 13 条、全量单测 87 文件 662 条、next build 均通过；e2e 未跑并如实写在报告里。
- 次要 1：`useEffect` 在提交后才隐藏，结束页首帧可能闪一下角标（测试只验证稳定态）。→ **另立任务**：这是单帧视觉细节，不改正确性；后续可改 `useLayoutEffect` 并在浏览器实测，未与本次合并捆绑。
- 次要 2：`ReviewScreen` 反向从 `src/app/(app)/AppShell.tsx` 导入 hook，通用组件依赖 app 布局。→ **另立任务**：无环、build 通过，后续把 context/hook 移到 `src/components/shell/` 中性模块。
自核（最小修复·完整档由执行方）：原评审代码未改；两条次要均另立任务并有具体方向，无重要意见。未新增验证缺口。

## 合入与整批门禁

- 合入 main：`fc70bf6`（父 `2e8a03b` + `d0b4533`）。
- 整批门禁（main `565916a`，Node 24.21.0，临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1`、`SHIXI_MODEL=` 置空）：typecheck 0、lint 0、vitest **88 文件 678 条通过**、build 0、e2e **202 passed (1.3m)**。

## 下一步

等用户验收；只有用户明确确认后才写「已验收」。
