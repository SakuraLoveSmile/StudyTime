# FIX-20261222 截图导出元素清单

- 当前状态：待体验（两次独立评审已收口，已合入 main）
- 质量通道：严格质量。依据：`npm run capture` 默认多写出 `inventory.json`（改 CLI 输出行为），并且新增一段注入页面的脚本、改了截图脚本的保存数据流。
- 计划档：完整档
- 工作树：`/Users/sakurasep/Documents/Code/Project/Personal Project/Study-worktrees/capture-inventory`
- 分支：`wp/capture-inventory`。原提交 `992c8a15718694c0000063e3868b2f62684268e9`（基于 `a48d404`，2026-12-22）；2026-12-27 把 `main`（`784885125a665f5bbc3b6f4b6b6724de61702906`）合入本分支，merge commit `4a5661019386820de492052a82cc2953dbcdf928`。约定合入本仓库 `main`。
- 授权：用户 2026-12-27 批准执行第一批，D 走严格质量·完整档、两次独立评审；推送不包含在内。

## 计划确认（2026-12-27）

`鲸鲸` 转达用户确认：「D 的严格质量计划确认：同意。用户此前已明确“全部按建议”，D 按严格质量·完整档执行，两次独立评审、同一版本、两个互不可见的会话。你的计划（以 main 的 capture-frames 为主体，保留 main 全部行为；默认用仓库内 dump-inventory.js；舍弃复用已有 dev server 以保持临时 SHIXI_DB 隔离；测试不读设计包路径）符合要求，按此送评审。」本记录补上这一步，供严格质量关卡核对。

## 目标

设计包做逐元素对比时要看实现元素的位置、字号、文字和状态属性。`npm run capture` 在保存 PNG 的同时，按 `<family>.<state>` 每个键只 dump 一次，把清单写到输出目录的 `inventory.json`（有 `--copy-to` 时也写一份）。没在这次运行里的旧键保留，键的顺序按 manifest 的 frame 顺序、其余键随后。

## 原提交与本次合入

- 原提交 `992c8a1` 的说明：90 帧、46 条清单；Node 24.21.0 下 typecheck、lint、49 文件 298 条单测、并行 e2e 96/96 通过。这些是当时的历史证据，本次没有当作用户认证。
- `main` 在这 23 个提交里已经把截图脚本扩成设置/导出/管理弹层/搜索定位都要处理，并有 `--out`、`--settings`、`--copy-to`、`--dump-inventory`、`--inventory-out` 和隔离的临时 `SHIXI_DB`。合入时以 main 的脚本为主体：
  - 保留 main 的全部截图分支、参数与临时数据库隔离；**没有**采用分支里“复用已有 dev server 并退回默认数据库”的写法。
  - 保留 main 的 `--dump-inventory <脚本>` + `--inventory-out <文件>` 用法：仍可按传入脚本和路径导出；不传时默认用仓库内的 `scripts/dump-inventory.js`（与 ui-design-handoff skill 的脚本逐字节相同，SHA-256 `f651b9af12e1c79ca5e1c3eeacbf25ecded36e25b28242954af10ec52f0ffc8e`）。
  - 每个 `<family>.<state>` 键首次捕获时 dump 一次（同键的另一主题复用第一次的几何结果）；`dumpInventory` 增加可选的脚本路径参数，默认即仓库内副本。hooks 是 `readHooks(packageDir)`：包内有 `inventory/hooks.json` 就原样使用（允许省略 `root`，由页面脚本按 `document.body` 取证），没有才用默认 root `[data-testid="sh-app"]`、`testid-lower`；capture 再补一个默认 `frame: 'app'`，与 main 原来的清单字段一致。
  - 保存统一走 `saveInventory`（合并旧文件、按 manifest 排序、末尾换行）：旧 `inventory.json` 不存在就新建；存在但不是合法 JSON 对象时明确报错且不覆盖原文件；写入先写同目录临时文件再 rename 原子替换，失败清理临时文件。有 `--inventory-out` 只写该路径；显式 `--dump-inventory` 且没有 `--inventory-out` 时仍写 `--copy-to` 或输出目录下的 `inventory.json`；默认情况写输出目录和 `--copy-to` 两处。
  - 半途失败也会像 PNG 一样把已经 dump 的条目写出来；捕获错误、`browser.close()` 错误、保存错误各自保留：先抛原始捕获错误，关闭/保存失败不会覆盖它，也不会因关闭失败跳过保存。
  - 原提交里的 `startServer` 分支（端口被同目录 dev server 占用时直接复用）在合入时舍弃：它不设临时 `SHIXI_DB`，会碰默认库，和 main 的隔离行为、项目不碰 `data/` 的约束冲突。
  - 原提交新增的两条测试原本读 `scripts/frame-matrix` 的 `designDir`（设计包路径）。main 的 AGENTS.md 要求测试不读设计包路径，所以改成仓库内写死的 46 个键和临时目录里的 hooks；其余 chromium 内的 dump 测试保留。
  - 文件清单：`scripts/capture-frames.ts`、`scripts/capture-page.ts`、`scripts/capture-frames.test.ts`、新增 `scripts/dump-inventory.js`。

## 架构变动

- 新模块（含职责、调用关系或数据流变化）：有。`scripts/dump-inventory.js` 会注入页面；`scripts/capture-page.ts` 新增 `dumpInventory`/`readHooks`/`mergeInventory`/`saveInventory`；`scripts/capture-frames.ts` 每次捕获后写 `inventory.json`。
- 公共接口：有。`npm run capture` 默认新增输出 `inventory.json`；原 CLI 参数保持。
- 数据迁移：无。
- 新依赖：无。

## 验收清单

1. `npm run typecheck`、`npm run lint` 退出码 0。
2. `npx vitest run scripts/capture-frames.test.ts` 通过（含 main 的 2 条帧名断言和分支新增的清单/Chromium dump 测试）。
3. 用隔离端口和临时 `SHIXI_DB` 实际运行 `npx tsx scripts/capture-frames.ts --only app-390.today --out /tmp/...`，PNG 与 `inventory.json` 都生成，清单键为 `app-390.today`、`app-390.today-edge`，`frame` 为 `app`，`width` 为 390。
4. 自检 `scripts/dump-inventory.js` 与 skill 的脚本逐字节相同。
5. 合入 main 后跑整批门禁（typecheck、lint、test、build、e2e）。
6. 两次独立评审收口（不同会话，后一个看不到前一个的报告）。

## 已做验证（2026-12-27，Node 24.21.0）

- `npm run typecheck` 退出 0；`npm run lint` 退出 0。
- `npx vitest run scripts/capture-frames.test.ts`：13 条通过（review 修正后）。
- 烟雾运行：`SHIXI_PORT_BASE=8800 SHIXI_FAKE_MODEL=1 npx tsx scripts/capture-frames.ts --only app-390.today --out /tmp/shixi-d-capture-out` 退出 0；`Captured 4 frames`、`Saved the element inventory of 2 states`；`inventory.json` 有 2 个键、`frame` 都是 `app`、`width` 都是 390（输出已临时保存，未进仓库）。
- 评审方的实际运行（按评审报告分别记）：评审二号（W9）在临时副本验证了 typecheck/lint/目标测试、默认写出、`--copy-to` 双写、旧键合并、`--settings`、默认全量 90 帧/46 键、`frame`/宽度字段与脚本哈希；评审一号（W8）在临时副本验证了 typecheck、改动文件 lint、目标测试 11 条、`--only app-390.today`（4 帧/2 键）和 `--settings --only app-1280.settings-default`（2 帧/1 键），**没有运行全量 90 帧/46 键（NOT RUN）**。详见下面的回应和复审。
- NOT RUN（此时）：全量单测、build、e2e 在合入 main 后跑；评审复看未做。

## 独立评审与回应

### 评审一号（W8，版本 `cf7181b`）：通过，重要 0

- 次要 1：`readHooks()` 包内有 `hooks.json` 时不应强合 `defaultHooks`，会改变 main 原先允许省略 root 的语义。→ **已修**：有文件时原样返回；`dumpInventory` 只在 `root` 存在时检查唯一匹配，缺省交给页面脚本用 `document.body`；单测补了原样读取和无 root 的 dump。
- 次要 2：补 CLI 层集成测试锁定默认双写、`--copy-to`、失败落盘、旧参数。→ **部分已做 + 其余另立任务**：本次补了 hooks 原样、损坏文件保护、无 root 的常驻单测；完整 CLI 参数矩阵的自动测试另立任务（评审二号实际跑过默认双写、`--copy-to`、旧键合并、`--settings`、全量捕获；评审一号只跑了 `--only app-390.today` 和 `--settings --only app-1280.settings-default`，全量捕获 NOT RUN）。另：记录已补计划确认与架构变动说明。

### 评审二号（W9，版本 `cf7181b`）：通过，重要 0

- 次要 1：`saveInventory` 直接读 JSON 后覆盖写、非原子。→ **已修**：见上，损坏文件明确报错不覆盖，临时文件 + rename 原子替换。
- 次要 2：`saveInventories` 在 finally 中，关闭抛错会跳过保存、保存抛错会覆盖原错误。→ **已修**：捕获 / close / 保存分别捕获，保留原始错误且三项都尝试。
- 次要 3：补默认双写、`--inventory-out`、`--dump-inventory`、失败保存的回归测试。→ **另立任务**（同评审一号的次要 2；本评审的实际运行证据见上）。
- 次要 4：记录写「每次捕获后都 dump 一条」不准确，同键只 dump 一次。→ **已修**：改为「每个键首次捕获时 dump 一次」。

两位评审意见均无「重要」意见；以上修正后送两位复看受影响部分。

## 复审与记录修正（2026-12-27）

- 评审二号（W13）复审版本 `72e7205`：原 4 条次要意见全部认可，无新重要问题；复核未发现残留 `.tmp`，工作树干净。
- 评审一号（W12）复审版本 `72e7205`：原 W8 三条均已认可（计划确认已补、readHooks 已改、CLI 自动测试同意另立任务）；但新发现 1 条**重要证据问题**：记录第 52/60 行把两位评审写成各自跑了全量 90 帧/46 键，与事实不符——W8 实际只跑了 `--only app-390.today`（4 帧/2 键）和 `--settings --only app-1280.settings-default`（2 帧/1 键），没有跑全量；全量 90 帧/46 键只由 W9 实际运行。→ **已修**：本记录按评审分别写实际运行，W8 的全量捕获明确记为 NOT RUN；下文和已做验证处不再把 W8 记成全量验证。本次只改记录，未改任何源码。
- 评审一号本次复验：临时副本、Node 24.21.0、临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1` 下目标测试 13/13、typecheck、改动文件 lint、`--out`/`--copy-to` 双写烟雾通过（4 帧/2 键，`frame=app`、`width=390`）；全量 test/build/e2e 仍为 NOT RUN。
- 评审一号（W12）最终收口（版本 `05bb51ee0b25d7c51bf9b22cd725113091bd4ca1`）：认可。`72e7205..05bb51e` 只改任务记录，源码和测试不变；重要证据问题已解决，剩余意见清空，无维持项。
- 合入（2026-12-27）：main 合并提交 `5b94a3b302ac5581d6f3ee86df0d55c62cf88d48`（父 `7848851` + `05bb51e`）。整批门禁在 main 的 `ab6d7dd`（含紧接着合入的 E）上跑：Node 24.21.0、临时 `SHIXI_DB`、`SHIXI_FAKE_MODEL=1`、`SHIXI_MODEL=` 置空，typecheck 0、lint 0、test 86 文件 661 条通过、build 0、e2e 201 通过（1.2m）。
- 清理（2026-12-27）：D 的 worktree 与本地分支已删；被忽略的 `artifacts/frames` 已复制到主检出 `artifacts/worktrees/capture-inventory/`（未进 git），`node_modules`、`.next` 等随 worktree 删除。

## 下一步

等用户验收；只有用户明确确认后才写「已验收」。
