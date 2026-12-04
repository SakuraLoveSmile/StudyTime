# G2c · P0-04 资料库与课程页

## 第 1 轮 · 2026-12-04

### 1. 问题与用户裁定

**B-17 原网页定位**。Chrome 打开本地提供的中文原文样例时，旧规则生成的首尾各八字片段停在页首，引用段落位于视口以下。使用完整引文后，同段成功进入视口。用户原话如下。

> 网页已校验引用统一用完整引文，同时更新仓库内规格与回归测试（推荐）

已同步仓库副本的 SPEC §5.13 和 P0-04 计划，以及展示函数和回归测试。长短引用共用完整文本片段，替换原 URL 已有片段并保留查询参数。正式环境的第三方站点取决于浏览器支持、原文是否仍存在。本轮使用本地样例验证定位。[旧策略复现](../../../artifacts/g2c/fragment-e2e-before.log) · [新策略复验](../../../artifacts/g2c/fragment-e2e-after.log)

### 2. 状态

**已验收。** 2026-12-04，用户确认 P0-04 的 33 帧全部一致，0 个缺陷，G2c 通过。执行者为 Codex，分支 `wp/p0-04-library-lesson`，基线 `6b3596e`。

2026-12-04 用户并排验收汇总原文如下。

> Fidelity review: 32 match, 0 explained, 0 defect, 58 not reviewed, of 90 frames.

用户先在对比页将 §5 表中 28 张常规帧和 4 张桌面悬停帧标为 Match，随后在对话中确认第 33 帧（390 宽、125% 字号、深色课程卡片展开态）一致，并签字通过。[查看最后一帧](http://127.0.0.1:4801/compare/compare.html?frame=app-390-scale125.lesson-open.dark&mode=side)

> 最后一帧一致，G2c 通过

[资料库预览](http://127.0.0.1:4800/dev/frames?state=library) · [课程精读预览](http://127.0.0.1:4800/dev/frames?state=lesson-read) · [课程速记预览](http://127.0.0.1:4800/dev/frames?state=lesson-cheat) · [G2c 并排验收](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.library.light&mode=side)

工作树内 Chrome 对比页位于 `/Users/sakurasep/Documents/Code/Project/Personal Project/Study-worktrees/p0-04-library-lesson/docs/design/mvp/2026-12-03/compare/compare.html`。

### 3. 可见行为与契约

资料库展示分组资料与空状态。课程页提供精读与速记、可点击的章节目录、独立展开的题卡、三级答案和原文上下文。切换答案、收起或重新展开卡片会保留该卡片的标签和原文状态。未校验引用显示原句，文本来源省略外部链接，PDF 指向本地文件页码。

P0-05 可直接复用 `AnswerBlock({ card, initialTab })`。必填参数为 `CardView`，可选的 `initialTab` 接受 `one | pts | deep`，默认 `one`。追问芯片按 OD3 禁用。课程卡片由 `LessonScreen({ view, initialOpen? })` 渲染，开发帧用 `initialOpen` 还原目标状态。

### 4. 主要文件

- [资料库组件与测试](../../../src/components/library/) · [资料库展示规则](../../../src/lib/derive/library.ts)
- [课程组件与测试](../../../src/components/lesson/) · [课程展示规则](../../../src/lib/derive/lesson.ts) · [共用答案块](../../../src/components/answer/AnswerBlock.tsx)
- [浏览器排版与引用定位测试](../../../e2e/layout/lesson.spec.ts) · [已校正规格](../../design/mvp/2026-12-03/SPEC.md) · [对应计划](../../design/mvp/2026-12-03/plans/P0-04-资料库与课程页.md)

### 5. SPEC §4.4–§4.7 核对表

每个状态均包含下表链接的目标与实现帧。悬停与放大帧单列。

| 状态 | 1280 浅 / 深 | 390 浅 / 深 | 附加帧 |
|---|---|---|---|
| 资料库 | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.library.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.library.dark&mode=side) | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-390.library.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-390.library.dark&mode=side) | 悬停 [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280-hover.library.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280-hover.library.dark&mode=side) |
| 空资料库 | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.library-empty.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.library-empty.dark&mode=side) | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-390.library-empty.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-390.library-empty.dark&mode=side) | — |
| 精读 | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-read.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-read.dark&mode=side) | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-read.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-read.dark&mode=side) | 悬停 [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280-hover.lesson-read.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280-hover.lesson-read.dark&mode=side) |
| 展开 | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-open.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-open.dark&mode=side) | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-open.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-open.dark&mode=side) | 125% [深](http://127.0.0.1:4801/compare/compare.html?frame=app-390-scale125.lesson-open.dark&mode=side) |
| 深挖 | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-deep.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-deep.dark&mode=side) | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-deep.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-deep.dark&mode=side) | — |
| 原文 | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-source.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-source.dark&mode=side) | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-source.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-source.dark&mode=side) | — |
| 速记 | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-cheat.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-1280.lesson-cheat.dark&mode=side) | [浅](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-cheat.light&mode=side) / [深](http://127.0.0.1:4801/compare/compare.html?frame=app-390.lesson-cheat.dark&mode=side) | — |

| 规格项 | 自检内容 | 对应帧组 |
|---|---|---|
| ☑ `LB-TITLE` | 两态均显示标题 | 资料库、空资料库 |
| ☑ `LB-SUB` | 按资料数与非空主题数显示副标题 | 资料库与悬停 |
| ☑ `LB-IMPORT` | 右侧主按钮链接到导入页 | 资料库与悬停 |
| ☑ `LB-GROUP` | 按主题创建顺序显示名称、卡数和掌握率 | 资料库与悬停 |
| ☑ `LB-ROW` | 每组内按导入日期倒序，整行按来源状态决定去向 | 资料库与悬停 |
| ☑ `LB-EMPTY` | 仅显示标题、说明及导入操作 | 空资料库 |
| ☑ `LS-CRUMB` | 显示资料库和主题 | 五种课程状态 |
| ☑ `LS-TITLE` | 来源标题可换行 | 五种课程状态 |
| ☑ `LS-SRC` | 来源、资料类型和日期依次显示 | 五种课程状态 |
| ☑ `LS-VIEW` | 精读与速记分别链接到对应视图 | 五种课程状态 |
| ☑ `LS-TOC` | 目录显示各节标题和题数，窄屏可横向滚动 | 五种课程状态 |
| ☑ `LS-SUM` | 有序列出三句话 | 精读、展开、深挖、原文 |
| ☑ `LS-MAST` | 按已掌握、学习中、未学排列，末尾显示总数 | 精读、展开、深挖、原文 |
| ☑ `LS-SEC` | 按来源顺序渲染含卡片的章节 | 精读、展开、深挖、原文 |
| ☑ `LS-CARD` | 每卡独立展开，题目右侧显示难度和掌握等级 | 精读、展开、深挖、原文、悬停 |
| ☑ `LS-CARD-BODY` | 展开后显示答案和原文按钮 | 展开、深挖、原文，含 125% 展开帧 |
| ☑ `LS-SRCBTN` | 显示引用出处或收起按钮 | 展开、深挖、原文，含 125% 展开帧 |
| ☑ `LS-ORIG` | 显示出处、上下文及已校验引用高亮，原网页在新标签打开 | 原文 |
| ☑ `AN-TABS` | 三个标签具有选中语义和左右键焦点移动 | 展开、深挖、原文，含 125% 展开帧 |
| ☑ `AN-PANE` | 按标签显示段落、有序列表或含行内代码的深挖文字 | 展开、深挖、原文，含 125% 展开帧 |
| ☑ `AN-FU` | 有追问才显示标签与不可用芯片 | 展开、深挖、原文，含 125% 展开帧 |
| ☑ `LS-CHEAT` | 每张卡一行，按章节与卡片顺序显示问答 | 速记 |
| ☑ `LS-CHEAT-NOTE` | 表格下方显示速记说明 | 速记 |

### 6. 断言与测试

| 断言 | 用例及观察 |
|---|---|
| S-01、S-16、S-17 | LibraryScreen.test.tsx 的四组资料、空状态与导航断言。LessonScreen.test.tsx 的五态共同核对「资料库」为当前导航。 |
| S-18、B-15、B-16 | LessonScreen.test.tsx 的 `renders the read header, anchors, mastery and closed cards` 检查目录、标题、卡片、视图链接。浏览器 `jumps directly to the section` 在精读与速记中验证锚点、可见性和无平滑滚动。 |
| S-19、S-20、S-21、B-14 | LessonScreen.test.tsx 的 `renders … from initialOpen / by interaction` 六例从预设状态和点击进入展开、深挖、原文；键盘测试还验证多卡独立、收起再展开。 |
| B-11 | `keeps tab and quote state independently across keyboard collapses` 检查追问芯片不可用，点击保留答案状态。 |
| B-17 | lesson.test.ts 验证短、长及多码位字符引用、PDF、文本和未校验来源。组件测试验证渲染与链接属性。浏览器 `opens the verified Chinese quotation at its position` 打开新的标签页并断言引文进入视口。 |
| S-22 | `lists every card in order in the cheat view` 检查逐卡问答、目录、说明和精读控件显隐。 |
| S-27 | lesson.spec.ts 的 7 个 390px 用例核对整页宽度；五种课程状态还核对目录项顶边对齐。 |

### 7. 门禁

| 门禁 | 本轮结果 |
|---|---|
| Lint、类型检查 | 通过。[Lint](../../../artifacts/g2c/lint.log) · [类型检查](../../../artifacts/g2c/typecheck.log) |
| `npm test` | 17 个文件，85 项通过。[单元与组件测试](../../../artifacts/g2c/test.log) |
| `SHIXI_PORT_BASE=4700 npm run e2e` | 63 项通过，含中文原文定位回归。[端到端测试](../../../artifacts/g2c/e2e.log) |
| `npm run build` | 生产构建通过。[构建日志](../../../artifacts/g2c/build.log) |
| `SHIXI_PORT_BASE=4700 npm run capture` | 33 帧全部生成，文件名、物理尺寸、复制内容已核对。原文链接修订后重截相关帧，与已对比的图像逐字节一致。[截帧](../../../artifacts/g2c/capture.log) · [最终校验](../../../artifacts/g2c/final-sha256-check.log) |
| `render-targets.mjs --check` | 46 组，0 个问题。[设计包校验](../../../artifacts/g2c/target-check.log) |
| Chrome 实机交互 | 390px 实测键盘展开、切换答案、Tab 焦点和卡片状态保留。[浏览器日志](../../../artifacts/g2c/browser-check.log) |

### 8. Chrome 逐帧对比

通过 Chrome 的并排和差异模式核对 33 帧，以下为执行者自检。正式截图与目标存在字体抗锯齿及像素取整差异。按目标图的 Chrome 参数复核，21 帧逐像素一致，12 帧只差底部 1–2 行物理像素。DPR 为 2，最大差异为 1 个 CSS 像素，帧高度相同。按 SPEC §10 的取整容差记录。[像素记录](../../../artifacts/g2c/pixels.json) · [Chrome 完整汇总](../../../artifacts/g2c/compare-summary.md)

Fidelity review: 0 match, 33 explained, 0 defect, 57 not reviewed, of 90 frames.

| Frame | Verdict | Note |
|---|---|---|
| `app-1280.library.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-1280.library.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-1280.library-empty.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-1280.library-empty.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-1280.lesson-read.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 1 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280.lesson-read.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 1 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280.lesson-open.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 2 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280.lesson-open.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 2 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280.lesson-deep.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 2 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280.lesson-deep.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 2 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280.lesson-source.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 1 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280.lesson-source.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 1 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280.lesson-cheat.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-1280.lesson-cheat.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.library.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.library.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.library-empty.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.library-empty.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-read.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-read.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 2 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-390.lesson-open.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-open.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-deep.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-deep.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-source.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-source.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-cheat.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-390.lesson-cheat.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-1280-hover.library.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-1280-hover.library.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，应用与目标逐像素一致。 |
| `app-1280-hover.lesson-read.light` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 1 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-1280-hover.lesson-read.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 1 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |
| `app-390-scale125.lesson-open.dark` | Explained | SPEC §10、FD1、FD8。正式截帧存在字体抗锯齿和边缘取整差异。以目标图参数复核，剩余差异只在底端 1 行物理像素（最多 1 CSS px），画板裁切边缘与应用底色或侧栏结束位置不同。 |

### 9. 交接

P0-07 接入正式资料库、课程路由和真实数据，届时验证跨页导航及速记视图刷新。PDF 文件服务由数据接线阶段验证。本包的展示与交互使用设计夹具。工作树保留至提交、合并及验证结束。设计规格修订按规约在提交放行后独立提交。
