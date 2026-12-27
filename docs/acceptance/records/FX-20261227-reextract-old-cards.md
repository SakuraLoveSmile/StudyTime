# FX-20261227 重新萃取后旧采纳卡的归节与启动回填

- 当前状态：待体验（两次独立评审收口，用户证据批准后已合入 main）
- 质量通道：严格质量。依据：涉及真实数据的回填且会改变课程页/搜索的可见结果。
- 计划档：完整档
- 工作树：`/Users/sakurasep/Documents/Code/Project/Project Worktree/personal-study/20261227-fix-fx20261227-reextract-old-cards`
- 分支：`fix/20261227-fx20261227-reextract-old-cards`，从 `main` `57889dc` 起步，已干净同步 main `1912b1b`（merge `4d0dace`）；约定合入 `main`。
- 计划确认：2026-12-27 用户确认「G 和 H 都同意按已提交的计划执行」（严格质量·完整档，各自两次独立评审），由鲸鲸 W20 转达。
- 证据批准：2026-12-27 用户选择「批准 G 和 H，按顺序合入」，批准版本 `baaca38`（代码/评审 `c47f796`）。
- 已确认决定：旧卡按原文位置归到离它最近的新卡那一节，原文找不到的放最后一节；更新后首次启动每进程一次幂等回填，只写 `lesson_section_id`。

## 目标与影响

重新萃取（`setLesson` 会删掉旧 `lesson_sections`，外键把旧卡的 `lesson_section_id` 置空）后，已采纳的旧卡要从课程页和搜索重新出现；复习队列不动。升级前已经丢了节引用的旧采纳卡，在更新后第一次访问视图或搜索时补回节引用。

只影响 `cards.lesson_section_id` 一列：不改 `status`、复习进度、`due`、`where`、引用、已删/已丢弃的卡、`pending` 草稿。不改数据库结构，不新增表/迁移号。

## 实现

- 新增 `src/lib/distill/lesson-links.ts`：
  - `pickLessonSectionId(start, anchors, lastSectionId)`：选 `|start - anchor.start|` 最小的锚点；距离相同取位置较小的锚点，再同位置取 `lessonSections.idx` 较小者；`start === null`（引用在原文找不到）或无锚点时用 `lastSectionId`；没有节时为 `null`。
  - `repairOrphanedLessonSections(db, sourceId?)`：在一个事务内选出 `status='adopted' && deleted_at IS NULL && lesson_section_id IS NULL` 的卡；按来源读取课节（按 idx）、`source_texts` 文本和已有节引用的未删除卡作锚点；每个来源只 `normalizeWithMap(text)` 一次，所有锚点/旧卡复用这一份归一化文本（引用本身仍经 `normalizeText`）；逐张 `UPDATE ... SET lesson_section_id = ? WHERE id = ? AND source_id = ? AND status='adopted' AND deleted_at IS NULL AND lesson_section_id IS NULL`。没有引用/无锚点/无原文归最后一节；无课节保持 null；`paused` 的已采纳卡也补；已删、已丢弃、pending 不动。返回更新行数。
- `src/lib/distill/pipeline.ts`：`setLesson` 后给本轮新卡分节的事务之后调用 `repairOrphanedLessonSections(db, sourceId)`，用本轮新卡作锚点（它们已拿到新节 id）。
- `src/lib/view/live.ts`：`ensureStartup(db = getDb())` 导出，在 `markInterruptedRuns(db)` 之后调用 `repairOrphanedLessonSections(db)`；模块级 `started` 保证每进程只跑一次；只写 NULL 卡使后续启动无新写入。不加持久化标记、不加表/迁移。
- `src/app/api/search/route.ts`：调用 `searchCards` 前调用 `ensureStartup()`，直接搜 API（尚未渲染视图）也会触发共享回填；`route.test.ts` 用 mock 断言调用。
- 已知限制（非阻塞）：同一引用在原文多次出现时，`findQuote` 按第一次出现定位；不使用 `quoteBefore/quoteAfter` 消歧。若旧卡本来就来自后一处，可能归到较前的那一节。需要精确时可另立任务用上下文消歧。

## 架构变动

- 新模块（含职责、调用关系或数据流变化）：有。新增 `src/lib/distill/lesson-links.ts`；`pipeline.ts` 在重建课程后调用它，`view/live.ts` 的启动流程也调用它，搜索 API 触发该启动流程。
- 公共接口：无（DB 结构、HTTP、CLI 不变）。
- 数据迁移：有。代码内的幂等回填只写既有 `cards.lesson_section_id`，不建表、不改迁移号。
- 新依赖：无。

## 验证（Node 24.21.0，临时 SHIXI_DB，SHIXI_FAKE_MODEL=1）

- 先写失败测试（首版）：`lesson-links.ts` 不存在时模块测试/启动回填/管线三处失败；启动回填 `tie` 旧卡 `lesson_section_id` 为 null（预期 s1）；重新萃取后旧采纳卡为 null（预期回到新节）。red 日志 `/tmp/shixi-g-red.log`（exit 1）。
- 首版实现后：3 文件 23/23；全量 90 文件 687 条。
- 首评后补齐/修正（当前版本）：
  - `live-repair.test.ts` 另加 `paused` 已采纳孤儿卡（pausedAt 非空 → 补到 s1）与 `status='discarded'` 孤儿卡（保持 null）；另加无 `source_texts` → 最后一节、无课节 → 保持 null 用例（调用 `repairOrphanedLessonSections` 直测）。
  - `pipeline.test.ts` 改成整行比较（除 `lessonSectionId` 外所有列与改前相等），不再只比 6 列。
  - 性能：每个来源只归一化一次原文（评审指出原实现每张锚点/孤儿各归一化整篇）；事务外选孤儿改为事务内选，UPDATE 增加 `source_id`/`status`/`deleted_at` 边界条件。
  - 搜索 API 触发共享 `ensureStartup`，`search/route.test.ts` 断言调用。
  - 当前验证：`npx vitest run src/lib/distill/lesson-links.test.ts src/lib/view/live-repair.test.ts src/lib/distill/pipeline.test.ts src/app/api/search/route.test.ts` → 4 文件 **29 条通过**；全量 `npm test` **90 文件 688 条通过**；`npm run typecheck` 0、`npm run lint` 0。
- NOT RUN：合入 main 后的 build/e2e/整批门禁；未触碰 `data/` 真实库。
- 真实数据提醒：合入 main 后、用户首次在真实库启动前先备份 `data/shixi.db`；首次访问视图或搜索会自动回填只写 `lesson_section_id`。

## 独立评审与回应

### 评审一号（W21，版本 `a38501f`）：需改，2 条重要

- 重要 1：测试没有构造 `discarded` 与 `paused` 孤儿卡，记录却写成已断言；管线测试只比 6 列却写成其它列不变。→ **已修**：测试补 `paused`（应补到 s1）与 `discarded`（保持 null）；新增无原文/无课节用例；pipeline 改为整行比较（去掉 lessonSectionId）；记录已按实际测试改写。
- 次要 1：首次回填反复 `findQuote` 全量归一化原文，可能阻塞首屏。→ **已修**：`repairOrphanedLessonSections` 每个来源只调用 `normalizeWithMap(text)` 一次并复用；引用本身仍 `normalizeText`。
- 次要 2：回填失败时同进程后续视图不会重试；`setLesson`/新卡分节/回填不在同一事务。→ **另立任务**（罕见 DB 失败）：本次已把孤儿选择放入事务、UPDATE 加边界条件；但把 `setLesson` + 新卡分节 + 回填合并为一个事务或增加失败重试标记会改管线事务结构，不在本次收口内捆绑，列入后续质量改进。

### 评审二号（W22，版本 `a38501f`）：通过，重要 0

- 次要 1：UPDATE 条件没有再次限定边界。→ **已修**：孤儿选择已在事务内；UPDATE 的 WHERE 增加 source_id、status='adopted'、deleted_at IS NULL、lesson_section_id IS NULL。
- 次要 2：直接 POST /api/search 不经过 view 的 `ensureStartup`。→ **已修**：导出 `ensureStartup(db=getDb())`，搜索路由在 `searchCards` 前调用；搜索路由测试 mock 并断言调用。
- 次要 3：重复引用按首次出现定位。→ **有意保留并记录**：见「已知限制」；后续可用 quoteBefore/After 消歧另立任务。
- 次要 4：回填性能随卡片数线性放大。→ **已修**：同「评审一号次要 1」，每来源一次归一化。
- 次要 5：记录测试断言与测试不一致。→ **已修**：补齐用例并更正记录（同评审一号重要 1）。

### 复评收口（版本 `c47f796`）

- 评审一号（W25）认可 W21 全部意见已处理：重要项测试缺口已补、性能一次归一化、事务/UPDATE 边界与搜索入口新增，回填失败重试另立任务。
- 评审二号（W26）认可 W22 五条：事务与 UPDATE 边界、搜索 API 调 `ensureStartup`、重复引用首次出现记为已知限制；性能探针 2.47s → 78.5ms；测试与记录一致。
- 两位评审复评均无新增重要问题、无维持项。

以上修改后送两位评审复评受影响部分；复评已收口，交用户证据批准。

## 合入与整批门禁（2026-12-27）

- 用户证据批准（鲸鲸 W20 转达，2026-12-27）后按顺序合入 G、H。
- G 合入 main：`0769875db2d5d267bd875c8636536b3ce8f3e64d`（父 `1912b1b` + `baaca38`）。
- H 合入 main：`45cbe9c3d1e00b1965a1766e8ddca99a907580f0`（父 `0769875` + `9f8d4bf`）。
- 在最终 main `45cbe9c` 上跑全量门禁（Node 24.21.0、临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1`、`SHIXI_MODEL=` 置空）：typecheck 0、lint 0、**vitest 92 文件 698 条通过**、build 0、**e2e 203 passed（1.3m）**。
- 之后仅有记录状态/门禁结果的文档提交，未再改源码。清理：本任务 worktree 与本地分支已删。

## 下一步

等用户验收；只有用户明确确认后才写「已验收」。真实库首次启动前仍须备份 `data/shixi.db`。

