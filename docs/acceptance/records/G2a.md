# G2a 外壳与今日页

## 第 1 轮 · 2026-12-03

- 工作包 P0-02，分支 `wp/p0-02-shell-today`，基线 `d701224`。执行者为 Codex 主会话，本次独立 Harness 未能启动，由主会话实施并复验。
- P0-02 状态为 **已验收**。2026-12-03，用户确认 G2a 通过。本包 14 张帧全部为 Match，缺陷为 0。
- 预览走开发截帧路由。打开后可在桌面和窄屏间切换，主题随系统设置。[今日](http://127.0.0.1:4200/dev/frames?state=today) · [首次使用](http://127.0.0.1:4200/dev/frames?state=first-run) · [长文本与大数字](http://127.0.0.1:4200/dev/frames?state=today-edge)
- Chrome 已保存本工作树的逐帧结论。三个重点帧可直接并排打开。[桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏长文本](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) · [深色首次使用](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.first-run.dark&mode=side)

### 1. 问题与用户裁定

1. SPEC §11，截帧高度。原脚本按整数滚动高度截屏，4 张窄屏长页从 780 × 2336 少到 780 × 2334。用户原话为「A · 允许在当前工作树修截帧脚本，补回归后复验（推荐）」。修复后，截帧器在整数滚动高度会裁掉页面末端、且内容横向适配时，使用整个文档根元素的真实边界截图，保留原视口和 DPR。14 张原始输出与验收目录的同名文件逐字节相同，全部与目标同尺寸。[失败回归](../../../artifacts/g2a/capture-red.log) · [修复后浏览器回归](../../../artifacts/g2a/e2e.log)
2. SPEC §3.1、§10，`app-390.today.dark` 和 `app-390.today-edge.dark`。用目标图的设备缩放参数独立截图，唯一差异位于底部 3 行物理像素。参考画板外层为 `#05060c`，应用使用规格定义的背景令牌 `#0e1020`。用户原话为「按应用底色验收，记录画板边缘为已解释差异（推荐）」。已写入这两帧的 Chrome 备注。[像素核对](../../../artifacts/g2a/browser-check/final-comparison.json)

本轮视觉验收事项均已确认。代码提交及合并按工作包约定另行放行。

### 2. 可见行为与代码

- 外壳在桌面显示侧栏，在 760px 及以下显示顶栏。今日到期徽标支持零值隐藏和 `999+`。课程页对应的当前导航是资料库。[Shell](../../../src/components/shell/Shell.tsx) · [NavItem](../../../src/components/shell/NavItem.tsx)
- 今日页包含日期和复习入口、连续学习热力图、七日预报、主题掌握度及最近三份资料。首次使用仅显示日期和导入引导。有资料但零到期时保留四个内容区，依 FD10 决定明日提示并隐藏开始按钮。[今日入口](../../../src/components/today/TodayScreen.tsx) · [展示规则](../../../src/lib/derive/today.ts)
- `Shell` 接收 `ShellView` 和子内容，`TodayScreen` 接收 `TodayView`。本轮使用夹具，正式首页、持久化数据和导航后的真实业务由 P0-07 接线。链接目标已经通过组件断言。
- 经授权调整了共享的整页截帧调用，新增取整回归，覆盖矮于视口、整像素长页、小数像素长页三种输入。[脚本入口](../../../scripts/capture-frames.ts) · [页面截图](../../../scripts/capture-page.ts) · [浏览器回归](../../../e2e/layout/capture.spec.ts)

### 3. SPEC §4 逐行核对

下面每个帧名都链接到该帧的设计目标和实现并排图。FD10、FD2 的跨页面或非矩阵输入另有测试。

| 核对项 | 已核对的行为 | 帧对 |
|---|---|---|
| ✓ SH-APP | 应用网格与今日屏状态 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today.light&mode=side) |
| ✓ SH-SIDE | 侧栏切换为顶栏 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today.light&mode=side) |
| ✓ SH-LOGO | 桌面标记及名称，窄屏隐藏 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today.light&mode=side) |
| ✓ SH-NAV-ITEM | 四项顺序、当前页及导入悬停，课程归资料库另有 B-01 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [悬停](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280-hover.today.dark&mode=side) |
| ✓ SH-NAV-BADGE | 23、999+、零值隐藏，保留原始计数 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) · [深色首用](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.first-run.dark&mode=side) |
| ✓ SH-MAIN | 桌面内容在侧栏右侧，窄屏在顶栏下方 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today.light&mode=side) |
| ✓ TD-HEAD | 有资料时显示复习标题区，首用时隐藏 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [深色首用](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.first-run.dark&mode=side) |
| ✓ TD-DATE | 常规状态与首次使用的日期位置 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [深色首用](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.first-run.dark&mode=side) |
| ✓ TD-TITLE | 常规与千位计数，FD10 零到期标题另有测试 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-SUB | 复习数、新卡数与预计分钟，FD10 明日提示另有测试 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-START | 桌面按钮靠右，390 宽时在副标题下方 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today.light&mode=side) |
| ✓ TD-STREAK | 连续学习盒及窄屏单栏位置 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today.light&mode=side) |
| ✓ TD-STREAK-NUM | 常规 12 天、边界 0 天 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-HEAT | 112 个单元，夹具顺序及四档强度 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-FC | 七列预报，宽窄屏位置 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today.light&mode=side) |
| ✓ TD-FC-TOTAL | 常规 96 张，边界 1,448 张 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-FC-COL | 日期、计数及柱高，零值列保留计数并隐藏柱 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-DECKS | 四个主题按创建顺序展示 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-DECK-ROW | 长名称截断，张数及百分比完整显示，包含零卡主题 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-RECENT | 最多展示最近三份资料，附额外旧资料的排序测试 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-REC-ROW | 整行链接、来源说明、不同状态及窄屏截断 | [桌面今日](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.today.light&mode=side) · [窄屏边界](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.today-edge.light&mode=side) |
| ✓ TD-EMPTY | 首次使用的标题、正文及导入入口 | [深色首用](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.first-run.dark&mode=side) · [窄屏首用](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.first-run.light&mode=side) |

### 4. S/B 与用例

| 编号 | 测试文件及用例名 |
|---|---|
| S-01 | [Shell.test](../../../src/components/shell/Shell.test.tsx) · `S-01 navigation order and current page in %s`，三个今日状态 |
| S-02 | Shell.test · `S-02 due badge in %s` |
| S-03 | Shell.test · `S-03 logo has the mark and app name`。[today.spec](../../../e2e/layout/today.spec.ts) · `S-03 logo visibility at …px` |
| S-04 | [TodayScreen.test](../../../src/components/today/TodayScreen.test.tsx) · `S-04 exact header in %s`、`S-04 FD10 keeps the boxes and shows only applicable header copy at zero due`。[today.test](../../../src/lib/derive/today.test.ts) · `S-04 derives the review estimate and FD10 header visibility` |
| S-05 | TodayScreen.test · `S-05 streak and 112 cells in %s`。today.test · `S-05 preserves heat levels in fixture order` |
| S-06 | TodayScreen.test · `S-06 seven daily values and forecast total`、`S-06 zero day keeps its number and omits its bar`。today.test · `S-06 derives the seven days, scaled bars, and zero day` |
| S-07 | TodayScreen.test · `S-07 ordered deck names, counts and mastery in %s`。today.test · `S-07 formats deck counts and mastery in creation order` |
| S-08 | TodayScreen.test · `S-08 recent source rows, metadata, status and links in %s`。today.test · `S-08 derives recent metadata, status and destinations for the three newest sources` |
| S-09 | TodayScreen.test · `S-09 first run contains the date and welcome block` |
| S-27 | today.spec · `S-27 narrow layout for today`、`S-27 narrow layout for today-edge`，检查按钮换行、页面宽度及长文本省略 |
| B-01 | Shell.test · `B-01 navigation destinations and library current on a lesson` |
| B-02 | TodayScreen.test · `B-02 start and welcome actions have the correct destinations` |

### 5. 实际验证

| 门禁或实测 | 本轮结果 |
|---|---|
| `npm run lint`、`npm run typecheck` | 均通过。[lint](../../../artifacts/g2a/lint.log) · [类型检查](../../../artifacts/g2a/typecheck.log) |
| `npm test` | 11 个文件，44 项通过。常规、首用、边界状态的组件测试以真实外壳承载今日组件。[单元与组件测试](../../../artifacts/g2a/test.log) |
| `SHIXI_PORT_BASE=4100 npm run e2e` | 46 项通过，包括新截帧回归。旧实现曾把高 950.25 CSS 像素的样例截为 1900 物理像素，修复后为 1902。[浏览器测试](../../../artifacts/g2a/e2e.log) |
| `npm run build` | 生产构建通过。[构建日志](../../../artifacts/g2a/build.log) |
| `SHIXI_PORT_BASE=4100 npm run capture` | 按计划过滤五个前缀并用 `--copy-to` 放入 `impl/`，本包 14 帧全部生成。逐一核对文件名、物理尺寸和复制内容。[截帧日志](../../../artifacts/g2a/capture.log) |
| `node docs/design/mvp/2026-12-03/tools/render-targets.mjs --check` | 46 组布局和清单中 90 张目标图检查通过，差错 0。[设计包校验](../../../artifacts/g2a/render-targets.log) |
| 浏览器体验 | 在 390 宽用 Tab 实走四个导航项、复习入口和三条最近资料，共八个焦点，实测均为可见的 2px 实线焦点框。已查看深浅色、长文本、首用和悬停图。[焦点与栅格化复核](../../../artifacts/g2a/matched-engines.log) |

### 6. Chrome Build summary

以下为 Chrome 生成的汇总首行和本包全部逐帧记录。汇总的其余 76 帧属于其他工作包。[Chrome 原始 90 行汇总](../../../artifacts/g2a/compare-summary.md)

Fidelity review: 0 match, 14 explained, 0 defect, 76 not reviewed, of 90 frames.

| Frame | Verdict | Note |
|---|---|---|
| `app-1280.today.light` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-1280.today.dark` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-1280.first-run.light` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-1280.first-run.dark` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-1280.today-edge.light` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-1280.today-edge.dark` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-390.today.light` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-390.today.dark` | Explained | SPEC §10、FD1、FD16。除抗锯齿和边缘取整外，目标图底部 3 行物理像素透出画板外底色。用户裁定按应用底色验收。 |
| `app-390.first-run.light` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-390.first-run.dark` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-390.today-edge.light` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-390.today-edge.dark` | Explained | SPEC §10、FD1、FD16。除抗锯齿和边缘取整外，目标图底部 3 行物理像素透出画板外底色。用户裁定按应用底色验收。 |
| `app-1280-hover.today.light` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |
| `app-1280-hover.today.dark` | Explained | SPEC §10、FD1。字体抗锯齿及边缘取整有差异。同引擎下页面与画板逐像素一致，按目标图的渲染参数复核也一致。 |

### 7. 交接

工作树保留于 `Study-worktrees/p0-02-shell-today`。签字后的提交授权见文末。合并方式及工作树清理等待后续安排。

### 用户视觉验收反馈

2026-12-03，用户原话「视觉验收我已经给出我我的验收意见」，随后在对话中提供了逐帧汇总。用户导出的计数原文如下。

> Fidelity review: 8 match, 0 explained, 0 defect, 82 not reviewed, of 90 frames.

| 本包帧名 | 用户导出结论 |
|---|---|
| `app-1280.today.light` | Match |
| `app-1280.today.dark` | Match |
| `app-1280.first-run.light` | Match |
| `app-1280.first-run.dark` | Match |
| `app-1280.today-edge.light` | Match |
| `app-1280.today-edge.dark` | Match |
| `app-1280-hover.today.light` | Match |
| `app-1280-hover.today.dark` | Match |
| `app-390.today.light` | Not reviewed |
| `app-390.today.dark` | Not reviewed |
| `app-390.first-run.light` | Not reviewed |
| `app-390.first-run.dark` | Not reviewed |
| `app-390.today-edge.light` | Not reviewed |
| `app-390.today-edge.dark` | Not reviewed |

本包 14 帧的备注栏均为空。未评的 82 帧中，6 帧属于本包窄屏，另 76 帧属于其他工作包。两张窄屏深色帧的底边继续沿用第 1 节第 2 项的用户裁定。G2a 整体签字待用户确认。

### 用户逐帧复核结果 · 2026-12-03

> Fidelity review: 14 match, 0 explained, 0 defect, 76 not reviewed, of 90 frames.

| 本次补评的 390px 状态 | 浅色 | 深色 |
|---|---|---|
| `app-390.today` | Match | Match |
| `app-390.first-run` | Match | Match |
| `app-390.today-edge` | Match | Match |

两次导出中，8 张桌面帧均为 Match。最新导出中，本包 14 张全部为 Match，备注栏均为空，缺陷为 0。其余 76 张属于其他工作包。

### G2a 用户签字 · 2026-12-03

> G2a 通过

验收范围为 P0-02 外壳与今日页。

### 本地提交放行 · 2026-12-03

用户原话「可以提交」。按计划在 `wp/p0-02-shell-today` 分支提交 C1–C4。经授权修正的截帧脚本与小数高度回归用例一同纳入 C4。
