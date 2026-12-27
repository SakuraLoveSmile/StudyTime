# FIX-20261222 截图导出元素清单

- 当前状态：实现中（冲突已解，待两次独立评审）
- 质量通道：严格质量。依据：`npm run capture` 默认多写出 `inventory.json`（改 CLI 输出行为），并且新增一段注入页面的脚本、改了截图脚本的保存数据流。
- 计划档：完整档
- 工作树：`/Users/sakurasep/Documents/Code/Project/Personal Project/Study-worktrees/capture-inventory`
- 分支：`wp/capture-inventory`。原提交 `992c8a15718694c0000063e3868b2f62684268e9`（基于 `a48d404`，2026-12-22）；2026-12-27 把 `main`（`784885125a665f5bbc3b6f4b6b6724de61702906`）合入本分支，merge commit `4a5661019386820de492052a82cc2953dbcdf928`。约定合入本仓库 `main`。
- 授权：用户 2026-12-27 批准执行第一批，D 走严格质量·完整档、两次独立评审；推送不包含在内。

## 目标

设计包做逐元素对比时要看实现元素的位置、字号、文字和状态属性。`npm run capture` 在保存 PNG 的同时，按 `<family>.<state>` 每个键只 dump 一次，把清单写到输出目录的 `inventory.json`（有 `--copy-to` 时也写一份）。没在这次运行里的旧键保留，键的顺序按 manifest 的 frame 顺序、其余键随后。

## 原提交与本次合入

- 原提交 `992c8a1` 的说明：90 帧、46 条清单；Node 24.21.0 下 typecheck、lint、49 文件 298 条单测、并行 e2e 96/96 通过。这些是当时的历史证据，本次没有当作用户认证。
- `main` 在这 23 个提交里已经把截图脚本扩成设置/导出/管理弹层/搜索定位都要处理，并有 `--out`、`--settings`、`--copy-to`、`--dump-inventory`、`--inventory-out` 和隔离的临时 `SHIXI_DB`。合入时以 main 的脚本为主体：
  - 保留 main 的全部截图分支、参数与临时数据库隔离；**没有**采用分支里“复用已有 dev server 并退回默认数据库”的写法。
  - 保留 main 的 `--dump-inventory <脚本>` + `--inventory-out <文件>` 用法：仍可按传入脚本和路径导出；不传时默认用仓库内的 `scripts/dump-inventory.js`（与 ui-design-handoff skill 的脚本逐字节相同，SHA-256 `f651b9af12e1c79ca5e1c3eeacbf25ecded36e25b28242954af10ec52f0ffc8e`）。
  - 每次捕获后都 dump 一条；`dumpInventory` 增加可选的脚本路径参数，默认即仓库内副本。hooks 是 `readHooks(packageDir)`（包内有 `inventory/hooks.json` 就用它，否则默认 root `[data-testid="sh-app"]`、`testid-lower`），并补一个默认 `frame: 'app'`，与 main 原来的清单字段一致。
  - 保存统一走 `saveInventory`（合并旧文件、按 manifest 排序、末尾换行）；有 `--inventory-out` 只写该路径；显式 `--dump-inventory` 且没有 `--inventory-out` 时仍写 `--copy-to` 或输出目录下的 `inventory.json`；默认情况写输出目录和 `--copy-to` 两处。
  - 半途失败也会像 PNG 一样把已经 dump 的条目写出来；浏览器关闭后保存。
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
- `npx vitest run scripts/capture-frames.test.ts`：11 条通过。
- 烟雾运行：`SHIXI_PORT_BASE=8800 SHIXI_FAKE_MODEL=1 npx tsx scripts/capture-frames.ts --only app-390.today --out /tmp/shixi-d-capture-out` 退出 0；`Captured 4 frames`、`Saved the element inventory of 2 states`；`inventory.json` 有 2 个键、`frame` 都是 `app`、`width` 都是 390（输出已临时保存，未进仓库）。
- NOT RUN（此时）：全量单测、build、e2e 在合入 main 后跑；两次独立评审未做。

## 独立评审与回应

待做。

## 下一步

两次独立评审；逐条回应并收口；在 main 合入后再跑受影响检查；状态改为待体验，等用户验收。
