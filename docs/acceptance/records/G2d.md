# G2d · P0-05 复习页

## 第 1 轮 · 2026-12-04

### 1. 问题与决定

本轮无待裁定的规格问题。macOS 的 ControlCenter 占用 5000 端口，本轮端到端测试使用空闲的 5002 和 5202。正式截帧仍使用工作包规定的基数 5000。

### 2. 状态

**已验收。** 2026-12-04，用户确认 P0-05 复习页通过 G2d。执行者为 Codex。分支 `wp/p0-05-review-ui`，起点为 P0-04 已验收并合入 `main` 的 `b718a81`。

> G2d 通过

[并排验收](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-question.light&mode=side) · [两张样例卡的可操作会话](http://127.0.0.1:5103/) · [无卡状态](http://127.0.0.1:5100/dev/frames?state=review-empty)

归档后可从主检出打开[本地对比页](../../design/mvp/2026-12-03/compare/compare.html)。如需复用报告中的逐帧链接，在仓库根目录运行 `python3 -m http.server 5101 --bind 127.0.0.1 --directory docs/design/mvp/2026-12-03`。

### 3. 可见行为与契约

提问态可输入答案，输入框外按空格揭示答案。答案态可用 1–4 或按钮评分。选「忘了」的卡回队尾一次。评分成功后进入下一题并清空输入。评分请求进行中忽略重复操作，写入失败保留当前答案供重试。完成页按不同卡片和首次评分统计，明天到期数取自最后一次成功的评分回调。无卡页仅在明天有到期卡时显示数量。

### 4. 主要文件

- [ReviewScreen](../../../src/components/review/ReviewScreen.tsx) 接收 `view` 和可选的 `onType`、`onReveal`、`onRate`。四个视图共用既有答案块、进度条、按钮、数字和键帽。
- [ReviewSession](../../../src/components/review/ReviewSession.tsx) 连接键盘和视图。[useReviewSession](../../../src/components/review/useReviewSession.ts) 在会话开始时固定队列、预览四个间隔、提交评分并计算完成统计。
- [展示规则](../../../src/lib/derive/review.ts) 复用课程出处与已有的间隔格式化规则。

### 5. SPEC §4.8 核对表

| 帧组 | 1280 | 390 | 附加帧 |
|---|---|---|---|
| 提问 | [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-question.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-question.dark&mode=side) | [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-390.review-question.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-390.review-question.dark&mode=side) | — |
| 答案 | [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-answer.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-answer.dark&mode=side) | [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-390.review-answer.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-390.review-answer.dark&mode=side) | 悬停 [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-1280-hover.review-answer.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-1280-hover.review-answer.dark&mode=side)，放大 [390 深色 125%](http://127.0.0.1:5101/compare/compare.html?frame=app-390-scale125.review-answer.dark&mode=side) |
| 完成 | [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-done.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-done.dark&mode=side) | [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-390.review-done.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-390.review-done.dark&mode=side) | — |
| 无卡 | [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-empty.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-1280.review-empty.dark&mode=side) | [浅](http://127.0.0.1:5101/compare/compare.html?frame=app-390.review-empty.light&mode=side) / [深](http://127.0.0.1:5101/compare/compare.html?frame=app-390.review-empty.dark&mode=side) | — |

| 规格项 | 已核对的内容 | 帧组 |
|---|---|---|
| ☑ RV-PROG | 左侧序号与总数，右侧主题和章节，进度条数值等于已评张数 | 提问、答案 |
| ☑ RV-CARD | 题卡边框、阴影与揭示状态 | 提问、答案 |
| ☑ RV-Q | 题目文字与换行 | 提问、答案，含放大 |
| ☑ RV-INPUT-LABEL | 作答提示与文本框关联 | 提问 |
| ☑ RV-INPUT | 空白多行文本框，高度与底色 | 提问 |
| ☑ RV-REVEAL | 左对齐主按钮，桌面显示空格键帽 | 提问 |
| ☑ RV-MINE | 非空作答逐字回显，位于答案标签之前 | 答案 |
| ☑ RV-SRC | 共用答案块和追问下方显示出处 | 答案 |
| ☑ RV-RATES | 四档评分、间隔与悬停边框，390 宽排为两行两列 | 答案，含悬停与放大 |
| ☑ RV-KEYS | 桌面底部居中，窄屏隐藏 | 提问、答案 |
| ☑ RV-DONE | 标题、三个统计和返回今日按钮居中 | 完成 |
| ☑ RV-EMPTY | 标题、到期说明、导入与返回今日操作 | 无卡 |

### 6. 断言与测试

| 断言 | 用例与证据 |
|---|---|
| S-01、S-02、S-23–S-26 | [ReviewScreen.test.tsx](../../../src/components/review/ReviewScreen.test.tsx) 使用四个设计夹具核对导航、徽标、文案、组件顺序、评分间隔及链接。 |
| B-18、B-19 | [ReviewSession.test.tsx](../../../src/components/review/ReviewSession.test.tsx) 验证输入空格、输入法组合事件、揭示时计算间隔、键盘评分与推进。断言评分回调的完整参数只有卡 ID 与评分。 |
| B-21、B-24 | 同一会话测试覆盖重新渲染时队列固定、忘记卡只追加一次、首次评分统计、双击与数字键同时触发，以及失败后重试。 |
| S-27 | [review.spec.ts](../../../e2e/layout/review.spec.ts) 检查桌面与 390 宽的键帽显隐、双列评分及页面宽度。 |

### 7. 门禁

| 命令或操作 | 本轮结果 |
|---|---|
| `npm run lint`、`npm run typecheck` | 均通过。[Lint](../../../artifacts/g2d/lint.log) · [类型检查](../../../artifacts/g2d/typecheck.log) |
| `npm test` | 19 个测试文件共 97 项通过。[单元与组件测试](../../../artifacts/g2d/test.log) |
| `SHIXI_PORT_BASE=5002 npm run e2e` | 65 项通过。[端到端测试](../../../artifacts/g2d/e2e.log) |
| `npm run build` | 生产构建通过。[构建记录](../../../artifacts/g2d/build.log) |
| `SHIXI_PORT_BASE=5000 npm run capture` | 每个帧族按复习状态前缀截取，共 19 帧，复制到 `impl/`。名称与物理尺寸逐帧核对。[截帧记录](../../../artifacts/g2d/capture.log) |
| `render-targets.mjs --check` | 46 组，0 个问题。[设计包校验](../../../artifacts/g2d/target-check.log) |
| Chrome 实机交互 | 运行真实 ReviewSession 和本地样例回调。实测键盘焦点和空格、忘记、悬停与点击评分、窄屏操作、返回今日。两张卡共评三次，完成、记得及以上、明天到期依次为 2、1、1。[浏览器记录](../../../artifacts/g2d/experience.log) |

### 8. 执行者逐帧对比

正式实现帧与目标 PNG 尺寸全部一致。Chrome 中逐帧查看并排与差异模式，19 帧均记录为已解释。同一个 Chrome、视口、DPR 与字号下重截画板和实现，19 对图像均达到逐像素一致，所有可见规格元素的位置、尺寸、字号和字重也一致。[逐帧像素与元素度量](../../../artifacts/g2d/pixels.json) · [对比页完整汇总](../../../artifacts/g2d/compare-summary.md)

Fidelity review: 0 match, 19 explained, 0 defect, 71 not reviewed, of 90 frames.

| Frame | Verdict | Note |
|---|---|---|
| `app-1280.review-question.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280.review-question.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280.review-answer.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280.review-answer.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280.review-done.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280.review-done.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280.review-empty.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280.review-empty.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390.review-question.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390.review-question.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390.review-answer.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390.review-answer.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390.review-done.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390.review-done.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390.review-empty.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390.review-empty.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280-hover.review-answer.light` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-1280-hover.review-answer.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |
| `app-390-scale125.review-answer.dark` | Explained | SPEC §10、FD1。正式截帧有浏览器栅格化差异，用同一 Chrome 参数渲染画板和应用后像素一致，元素边界与字重一致。 |

### 9. P0-07 交接

`ReviewSession({ queue, preview, rate, nextDue })` 按计划接收排好序的 `ReviewCard[]`。揭示时调用同步的 `preview(cardId, now)` 取得四个毫秒间隔。评分调用 `rate(cardId, rating)`，等待 `Promise<{ dueTomorrow: number }>`。作答只驻留在本次会话内存中。正式复习路由、真实调度和持久化由 P0-07 接入。本地交互样例使用固定间隔和到期数，供 G2d 体验。
