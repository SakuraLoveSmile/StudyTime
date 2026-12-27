# FX-20261227 追问生成改为路由处理器

- 当前状态：待体验（两次独立评审收口，用户证据批准后已合入 main）
- 质量通道：严格质量。依据：新增 HTTP 路由（公共接口/架构变动）。
- 计划档：完整档
- 工作树：`/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-study/20261227-fix-fx20261227-followup-route`
- 分支：`fix/20261227-fx20261227-followup-route`，从 `main` `57889dc` 起步，已干净同步 main `1912b1b`（merge `a551c28`）；约定合入 `main`。
- 计划确认：2026-12-27 用户确认「G 和 H 都同意按已提交的计划执行」（严格质量·完整档，各自两次独立评审），由鲸鲸 W20 转达。
- 证据批准：2026-12-27 用户选择「批准 G 和 H，按顺序合入」，批准版本 `9f8d4bf`（运行时源码 `b5b52b3`）。
- 已知安全边界：新路由不做 Origin/Host/CSRF 校验（同仓 import/rerun/browser POST 也没有）；应用只监听 127.0.0.1，需要猜中 sourceId+cardId+question。后续统一给会调模型/写库的 POST 路由加同源校验和请求体上限，另立任务。

## 目标与根因

B-FU-07：复习页生成追问时不能阻塞显示答案与评分。原来 `src/app/actions/followups.ts` 是 server action，与评分 action 被浏览器串行执行（实测各等 6 秒）。改成普通路由处理器，生成走独立 `fetch`，不再排在 server action 队列里。

## 做法

- 新增 `src/app/api/followups/route.ts`：`POST`，JSON body `{sourceId, cardId, question}`。解析失败/非对象/字段不是字符串 → `400` `{state:'failed', reason:'unexpected'}`；合法请求调用 `executeFollowup(sourceId.trim(), cardId.trim(), question)` 并返回其结果；异常捕获后 `200` `{state:'failed', reason:'unexpected'}`（旧 action 的失败形状）。
- 新增 `src/lib/followup/request.ts`：`requestFollowupDraft` 用 `fetch('/api/followups', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({sourceId,cardId,question}) })`；非 2xx 抛错（AnswerBlock 现有 catch 会显示网络失败），成功返回 JSON。
- `src/components/answer/AnswerBlock.tsx` 默认 `onGenerate = requestFollowupDraft`，去掉 server action 导入；删除 `src/app/actions/followups.ts`（无其他调用方）。
- `executeFollowup` 及离开当前卡不取消生成、回来按数据库状态推导的既有逻辑不变；不改 DB、CLI、依赖。
- 实际文件：新增 `route.ts`、`request.ts`、`route.test.ts`、`request.test.ts`；改 `AnswerBlock.tsx`、`e2e/flows/review.spec.ts`；删 `src/app/actions/followups.ts`。测试 7 + 3 条新增。

## 架构变动

- 新模块（含职责、调用关系或数据流变化）：有。新增 `/api/followups` 路由与 `src/lib/followup/request.ts`；`AnswerBlock` 的默认生成从 server action 改走独立 fetch。
- 公共接口：有。新增应用内 `POST /api/followups`；删除内部 server action `generateFollowupDraft`。不改 DB / CLI / 冻结规格。
- 数据迁移：无。
- 新依赖：无。

## 验证（Node 24.21.0，临时 SHIXI_DB，SHIXI_FAKE_MODEL=1）

- 先写失败测试（首评版本前）：route/request 两个新测试文件因 `route.ts` / `request.ts` 不存在而失败（exit 1，`Cannot find module` / `Failed to resolve import`；日志 `/tmp/shixi-h-red.log`）。
- 实现后（版本 `b5b52b3`）：`npx vitest run src/app/api/followups/route.test.ts src/lib/followup/request.test.ts src/lib/distill/followup.test.ts src/components/answer/followup.test.tsx src/components/review/ReviewSession.test.tsx` → 5 文件 32 条通过（日志 `/tmp/shixi-h-green2.log`）。
- `npm run typecheck`、`npm run lint` 退出 0。
- 新增 e2e `B-FU-07 rating is sent while followup generation is still pending`：临时库给复习演示来源补了 `source_texts`/`source_sections`（种子里原来没有原文），点追问芯片后立即点赞评分；首版曾断言 `/api/followups` 响应未达时评分请求已发出；评审三号指出依赖 400ms 假延迟后改为 `page.route` 挂起响应，等评分请求和 2/23 张后放行。定向重跑 **1 passed（980ms）**（日志 `/tmp/shixi-h-e2e6.log`）。
- 全量 `npm test`（H 分支，Node 24、临时 SHIXI_DB、SHIXI_FAKE_MODEL=1）：**90 文件 688 条通过**（日志 `/tmp/shixi-h-test-full.log`）。
- NOT RUN：整批合入后的 typecheck/test/build/e2e 与 main 门禁；评审复看已收口（见下）。

## 独立评审与回应

- **评审三号 W23（版本 `b5b52b3`）：通过，重要 0 条。** 次要 1 同源/CSRF/Content-Type 校验 → **有意保留本地边界并另立任务**：说明见上「已知安全边界」，与现有 POST 路由一致，非本任务单独补。次要 2 顺序断言依赖 400ms 假延迟可能偶发 → **已修**：e2e 用 `page.route('**/api/followups')` 截住响应，等看到评分请求和进度 2/23 后再放行，断言不依赖机器快慢；重跑定向 e2e 1 passed（980ms）。次要 3 记录没写版本/失败输出/证据 → **已修**：本节与验证段补上首评版本 `b5b52b3`、改前 import 失败、测试/日志位置和本次定向结果。
- **评审四号 W24（版本 `b5b52b3`）：通过，重要 0 条。** 次要 1 非 2xx 一律映射 network，而坏 body 的 400 是 failed 结构 → **另立任务**：当前唯一调用方总发合法 JSON，坏 body 仅异常调用者；后续让 request 优先采用合法失败 JSON 或区分 4xx。次要 2 同源/Content-Type/body 上限 → 同上「已知安全边界」并另立任务。次要 3 e2e 依赖假延迟 → **已修**（同上）。
- 自核：两次评审均无重要意见；本次只改了 e2e 夹具的等待方式与记录（未改运行时源码）。e2e 重跑通过；按流程把新版本送评审复看受影响部分。
- **复评收口（版本 `2610684`）**：评审三号（W27）认可三条次要，`B-FU-07 --repeat-each=2` 通过（1.1s / 912ms）；评审四号（W28）认可三条次要（非 2xx 映射另立任务；无 Origin/Host 等按已知本地边界另立任务；e2e 时序已修），`B-FU-07` 1 passed（23.8s）。两位评审无新增重要问题、无维持项。

## 合入与整批门禁（2026-12-27）

- 用户证据批准（鲸鲸 W20 转达，2026-12-27）后按顺序合入 G、H。
- G 合入 main：`0769875db2d5d267bd875c8636536b3ce8f3e64d`（父 `1912b1b` + `baaca38`）。
- H 合入 main：`45cbe9c3d1e00b1965a1766e8ddca99a907580f0`（父 `0769875` + `9f8d4bf`）。
- 在最终 main `45cbe9c` 上跑全量门禁（Node 24.21.0、临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1`、`SHIXI_MODEL=` 置空）：typecheck 0、lint 0、**vitest 92 文件 698 条通过**、build 0、**e2e 203 passed（1.3m）**。
- 之后仅有记录状态/门禁结果的文档提交，未再改源码。清理：本任务 worktree 与本地分支已删。

## 下一步

等用户验收；只有用户明确确认后才写「已验收」。

