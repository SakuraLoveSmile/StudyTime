# FX-20261227 追问生成改为路由处理器

- 当前状态：实现中（待两次独立评审）
- 质量通道：严格质量。依据：新增 HTTP 路由（公共接口/架构变动）。
- 计划档：完整档
- 工作树：`/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-study/20261227-fix-fx20261227-followup-route`
- 分支：`fix/20261227-fx20261227-followup-route`，从 `main` `57889dc` 起步，已干净同步 main `1912b1b`（merge `a551c28`）；约定合入 `main`。
- 计划确认：2026-12-27 用户确认「G 和 H 都同意按已提交的计划执行」（严格质量·完整档，各自两次独立评审），由鲸鲸 W20 转达。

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

- 先写失败测试：route/request 两个新测试文件因 `route.ts` / `request.ts` 不存在而失败（exit 1）。
- 实现后：`npx vitest run src/app/api/followups/route.test.ts src/lib/followup/request.test.ts src/lib/distill/followup.test.ts src/components/answer/followup.test.tsx src/components/review/ReviewSession.test.tsx` → 5 文件 32 条通过。
- `npm run typecheck`、`npm run lint` 退出 0。
- 新增 e2e `B-FU-07 rating is sent while followup generation is still pending`：临时库给复习演示来源补了 `source_texts`/`source_sections`（种子里原来没有原文），点追问芯片后立即点赞评分；断言评分请求在 `/api/followups` 响应之前发出、页面进入第 2 / 23 张、最终返回 `{state:'added'}` 且数据库出现 pending 追问卡。定向运行 1 passed（1.2s）。
- NOT RUN：整批合入后的全量 typecheck/test/build/e2e；两次独立评审。

## 独立评审与回应

待做（待评审一号/二号）。

## 下一步

送两次独立评审；通过后按用户证据批准再合入 main、跑整批门禁。
