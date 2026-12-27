# FX-20261223 换一份资料再点「开始萃取」跑的还是旧资料

- 当前状态：待体验（复评认可，已合入 main）
- 质量通道：最小修复。七条严格条件未命中：不改接口形状、DB、依赖；不改模型调用；不是架构重构。两个客户端组件之间加一个可选的内部回调、去掉 `start` 里的错误 rerun 判断，职责与对外行为不变。倾向项命中「跨多个模块」，取最小修复的理由：改动集中在导入页的两个组件，根因和交互路径已经明确。
- 计划档：完整档（跨 `src/app/(app)/import/ImportPageClient.tsx` 与 `src/components/import/ImportScreen.tsx` 两个组件，不满足轻量档的「单模块」）
- 工作树：`/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-study/20261223-fix-fx20261223-second-import`
- 分支：`fix/20261223-fx20261223-second-import`，从 `main` `57889dc` 切出；约定合入本仓库 `main`
- 授权：用户 2026-12-27 批准执行第二批（全部按建议）；提交、合入 main 属于本批授权；推送不在内。

## 目标

在 `/import?source=A` 把表单换成另一份链接、正文或 PDF，再点按钮时，按当前表单开始一份新资料；只有表单没变时才「重新萃取」A。
- 新导入成功后，立即把页面切到新资料的进行中状态，清掉 A 的草稿/日志，不能先再点一次而导入两份。
- 从左侧「导入」或浏览器后退进入不同 source 的导入页时，采用服务器给的 `initialView` 并重建表单；`router.replace` 给出的就是正在导入的新 source，不重置表单，已选 PDF 文件不丢。
- PDF 上传成功后才记下 `submittedFile`；上传失败时按钮仍按「开始萃取」显示，不误显示「重新萃取」。
- 选项在 rerun 时仍按库里旧选项（第 2 批已定：改选项单独立任务，不在本项）。

## 根因

`ImportPageClient.start` 只看 `view.sourceId` 和 `phase === review/error` 就调用旧资料的 `/rerun`，不看表单是否仍匹配。`ImportScreen` 的按钮文字用了正确的 `matchesSource` / `runButton` 判断，但没有把这个判断传给提交行为。另有两个相关缺口：`ImportPageClient` 的 `useState(initialView)` 不会随服务器新 prop 更新；导入成功后在第一条 SSE 消息前页面仍显示旧 view。

## 做法

- `ImportScreen` 增加可选 `onRerun?: () => Promise<void>`。提交时 `run.key === 'import.run.again'` 且有 `onRerun` 才调它，否则仍调 `onStart(input, options)`；没有给 `onStart` 加参数（B-05 的精确参数断言不变）。
- `submittedFile` 改到 `await onStart(...)` 成功之后才记，上传失败不记。
- `ImportPageClient.start` 永远 POST `/api/import` 表单（mode/url/text/file/deck/kind/size），删除旧的 rerun 判断；rerun 由 `rerun()` 发给当前 `view.sourceId`，成功后把 view 置 running 并加 nonce 重连 SSE。
- 新导入成功后立即 `setView` 为 running 的新资料（sourceId、输入、选项、空日志），并 `router.replace('/import?source=新编号')`。
- `activeSourceRef` 与 `initialView.sourceId` 比较：服务器 initialView 换了另一个 source 才采用它、切 activeSource、`formKey + 1` 重建 `ImportScreen`；`router.replace` 的新 source 已先写入 ref，所以不重置。左侧「导入」到 `/import`（sourceId undefined）会采用空表单；后退到 A 会重建 A。
- 文件：`src/app/(app)/import/ImportPageClient.tsx`、`src/components/import/ImportScreen.tsx`、新增 `src/app/(app)/import/ImportPageClient.test.tsx`、`e2e/flows/import.spec.ts` 新增一条 e2e。

## 架构变动

- 新模块（含职责、调用关系或数据流变化）：无。只在现有导入页两个组件之间加一个内部回调并修正状态更新。
- 公共接口：无（HTTP/DB/CLI 不变）。
- 数据迁移：无。
- 新依赖：无。

## 验证

环境：Node 24.21.0，临时 `SHIXI_DB`，`SHIXI_FAKE_MODEL=1`；e2e 时 `SHIXI_MODEL=` 置空、临时端口。

- 先写测试（未改代码时）：`npx vitest run "src/app/(app)/import/ImportPageClient.test.tsx"` 退出 1，8 失败 / 4 通过（red 日志 `/tmp/shixi-f-red.log`）；失败点正是旧资料 rerun、成功后未立即 running、新 PDF 失败误显示「重新萃取」、initialView 不更新。
- 改后：`npx vitest run "src/app/(app)/import/ImportPageClient.test.tsx" src/components/import/ImportScreen.test.tsx` → 初始 48/48；修评审次要意见并加两条迟到响应测试后 **50/50**（14 + 36）。
- `npm run typecheck` 退出 0；`npm run lint` 退出 0。
- 新增 e2e：`npx playwright test --project=e2e --grep "F starts the new text import"` → 1 passed（3.6s）。测试先在 A 的待审草稿上改题（临时库），点左侧「导入」回空表单，用另一段正文导入 B，确认 URL 换了新 source，再回到 A 看到改过的草稿仍在。旧的对话框内编辑版本在本环境超时，未作为本次验收证据（改用临时库直接改 A 的草稿）。
- NOT RUN：全批合入后的全量 build/e2e/测试；本项独立评审未做。

## 独立评审与回应

2026-12-27，独立评审一号（W16，版本 `12f0807`，初始提交）：**通过，重要 0 条**；核对最小修复·完整档成立，主流程（rerun 判定、成功立即 running、同 source 不重建、失败不记 submittedFile、旧选项行为）通过；独立复跑 48/48 测试、typecheck、改动文件 lint、新增 e2e 1 passed，另在临时副本补测浏览器后退重建后仍可 rerun。
- 次要意见（边界时序）：`start` / `rerun` 的异步结果没有校验请求发出后页面 source 是否已变；点「重新萃取」后不等返回就点「导入」，旧 `/rerun` 的迟到响应会把空表单设成 running。→ **已修**：`navEpochRef` 在采用服务器新 initialView 时递增；`start` / `rerun` 发出前记录 epoch，await 后若变了就丢弃状态提交和 `router.replace`。新增两条组件测试（迟到的 rerun / 迟到的 start 均不改当前画面），现 50/50 通过。该修正涉及已评文件，送评审一号复评受影响部分。

## 合入前同步

2026-12-27 把 main `e8c680a` 合入本分支（merge `f5f89b5`）；仅在 `src/components/import/ImportScreen.tsx` 的 props 冲突里合入本项 `onRerun?` 与 main 的 `onAdopt?: (checkedIds, listedIds)`。同步后 typecheck、lint 与四个相关测试文件 62 条通过。评审过的改动（迟到响应 guard）在 `209b680`，同步后请评审一号对受影响部分复看。

- 复评结论（评审一号 W19，版本 `c76c63e`）：**认可**；迟到 start/rerun 测试与合并结果通过，无新重要问题、无维持项。

## 合入与整批门禁

- 合入 main：`565916af2a8878ba9ba0ceff2c429e8c2278980b`（父 `e8c680a` + `c76c63e`）。
- 整批门禁（main `565916a`，Node 24.21.0，临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1`、`SHIXI_MODEL=` 置空）：typecheck 0、lint 0、vitest **88 文件 678 条通过**、build 0、e2e **202 passed (1.3m)**。
- 之后仅有本批记录状态更新的文档提交，未再改源码。

## 下一步

等用户验收；只有用户明确确认后才写「已验收」。
