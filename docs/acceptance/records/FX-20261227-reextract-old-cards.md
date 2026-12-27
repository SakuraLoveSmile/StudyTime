# FX-20261227 重新萃取后旧采纳卡的归节与启动回填

- 当前状态：实现中（两次独立评审待做）
- 质量通道：严格质量。依据：涉及真实数据的回填且会改变课程页/搜索的可见结果。
- 计划档：完整档
- 工作树：`/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-study/20261227-fix-fx20261227-reextract-old-cards`
- 分支：`fix/20261227-fx20261227-reextract-old-cards`，从 `main` `57889dc` 起步，已干净同步 main `1912b1b`（merge `4d0dace`）；约定合入 `main`。
- 计划确认：2026-12-27 用户确认「G 和 H 都同意按已提交的计划执行」（严格质量·完整档，各自两次独立评审），由鲸鲸 W20 转达。
- 已确认决定：旧卡按原文位置归到离它最近的新卡那一节，原文找不到的放最后一节；更新后首次启动每进程一次幂等回填，只写 `lesson_section_id`。

## 目标与影响

重新萃取（`setLesson` 会删掉旧 `lesson_sections`，外键把旧卡的 `lesson_section_id` 置空）后，已采纳的旧卡要从课程页和搜索重新出现；复习队列不动。升级前已经丢了节引用的旧采纳卡，在更新后第一次访问视图时补回节引用。

只影响 `cards.lesson_section_id` 一列：不改 `status`、复习进度、`due`、`where`、引用、已删/已丢弃的卡、`pending` 草稿。不改数据库结构，不新增表/迁移号。

## 实现

- 新增 `src/lib/distill/lesson-links.ts`：
  - `pickLessonSectionId(start, anchors, lastSectionId)`：选 `|start - anchor.start|` 最小的锚点；距离相同取位置较小的锚点，再同位置取 `lessonSections.idx` 较小者；`start === null`（引用在原文找不到）或无锚点时用 `lastSectionId`；没有节时为 `null`。
  - `repairOrphanedLessonSections(db, sourceId?)`：只选 `status='adopted' && deleted_at IS NULL && lesson_section_id IS NULL` 的卡；按来源读取课节（按 idx）、`source_texts` 文本和已有节引用的未删除卡作锚点（锚点自己的引用也用 `findQuote` 求原文 start）；逐张 `UPDATE cards SET lesson_section_id = ? WHERE id = ? AND lesson_section_id IS NULL`。没有引用/无锚点归最后一节；无课节保持 null；无 `source_texts` 时文本为空，所有旧卡归最后一节。`paused` 的已采纳卡也补；已删、已丢弃、pending 不动。返回更新行数。
- `src/lib/distill/pipeline.ts`：`setLesson` 后给本轮新卡分节的事务之后调用 `repairOrphanedLessonSections(db, sourceId)`，用本轮新卡作锚点（它们已拿到新节 id）。
- `src/lib/view/live.ts`：`ensureStartup(db)` 在 `markInterruptedRuns(db)` 之后调用 `repairOrphanedLessonSections(db)`；模块级 `started` 保证每进程只跑一次；只写 NULL 卡使后续启动无新写入。不加持久化标记、不加表/迁移。

## 架构变动

- 新模块（含职责、调用关系或数据流变化）：有。新增 `src/lib/distill/lesson-links.ts`；`pipeline.ts` 在重建课程后调用它，`view/live.ts` 的启动流程也调用它。
- 公共接口：无（DB 结构、HTTP、CLI 不变）。
- 数据迁移：有。代码内的幂等回填只写既有 `cards.lesson_section_id`，不建表、不改迁移号。
- 新依赖：无。

## 验证（Node 24.21.0，临时 SHIXI_DB，SHIXI_FAKE_MODEL=1）

- 先写失败测试：`lesson-links.ts` 不存在时模块测试/启动回填/管线三处失败；启动回填 `tie` 旧卡的 `lesson_section_id` 为 null（预期 s1）；重新萃取后旧采纳卡 `lesson_section_id` 为 null（预期回到新节）。red 日志 `/tmp/shixi-g-red.log`。
- 实现后：
  - `npx vitest run src/lib/distill/lesson-links.test.ts src/lib/view/live-repair.test.ts src/lib/distill/pipeline.test.ts` → 3 文件 23 条通过。
  - 启动回填测试断言：距离并列取较早锚点→s1；与 S2 锚点同引用→s2；原文找不到→最后一节 s3；已删/已丢弃/pending 仍为 null；除 `lesson_section_id` 外所有列前后相同；再次调用 `getDue` 整个 cards 表无变化。
  - 管线测试断言：重新萃取后旧采纳卡回到新节 id（不再 null）、找不到引用的旧卡归最后一节、其它列不变。
  - `npm run typecheck` 0、`npm run lint` 0、全量 `npm test` **90 文件 687 条通过**。
- NOT RUN：合入 main 后的 build/e2e/整批门禁；两次独立评审。未触碰 `data/` 真实库。
- 真实数据提醒：合入 main 后、用户首次在真实库启动前先备份 `data/shixi.db`；首次访问视图会自动回填只写 `lesson_section_id`。

## 独立评审与回应

待做（待评审一号/二号）。

## 下一步

送两次独立评审；通过后按用户证据批准再合入 main、跑整批门禁。
