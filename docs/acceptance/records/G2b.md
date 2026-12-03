# G2b · P0-03 导入页

**当前状态：已验收。** 2026-12-03，用户确认导入页视觉验收完成，24 帧全部为 Match。

## 第 1 轮 · 2026-12-03

### 1. 问题与裁定

未决规格问题：无。

1. **IM-RUN**。G0 裁定原话「A」。空 PDF、空正文遵循 SPEC §3.2、§5.8、B-05，按钮禁用，不透明度为 0.55。按 G0 记录校正仓库副本的画板并更新 8 张目标图。[G0 记录](G0.md)
2. **IM-DR-TITLE**。用户原话「按规格用 600，并校正仓库内画板、清单和这 4 张目标图（推荐）」。画板、宽窄两组元素清单和组件均采用 600。用设计包工具重新渲染两种宽度、深浅色共 4 张待审图，新 PNG 与仓库已有文件逐字节相同。[重渲日志](../../../artifacts/g2b/design-render.log)

### 2. 状态

**待体验 · 等待用户并排签字。** 执行者为 Codex，分支 `wp/p0-03-import-ui`，基线 `d3a1fc9`。下文逐帧结论为执行者自检，用户的本轮签字待录入。

[导入预览](http://127.0.0.1:4500/dev/frames?state=import-link) · [从首张导入帧开始并排验收](http://127.0.0.1:4501/compare/compare.html?frame=app-1280.import-link.light&mode=side)

工作树里的对比页也可用 Chrome 本地打开：`/Users/sakurasep/Documents/Code/Project/Personal Project/Study-worktrees/p0-03-import-ui/docs/design/mvp/2026-12-03/compare/compare.html`。

### 3. 可见行为与组件契约

六个状态覆盖选择来源、运行、待审和失败。切来源保留输入和选项；PDF 接受选取或拖入，正文需至少 200 个非空白字符。开始与采纳在各自回调执行期间防止重复提交。勾选会更新采纳数，来源变更时重置为默认选择。符合条件的链接失败可一键切至正文并聚焦。

`ImportScreen` 的接口与工作包计划一致。

```ts
view: ImportView
onStart?(input: { mode: ImportMode; url: string; text: string; file?: File },
         options: Pick<ImportView['options'], 'deck' | 'kind' | 'size'>): Promise<void>
onAdopt?(checkedIds: string[]): Promise<void>
onOpenLesson?(): void
```

`view` 提供 phase、log、summary、drafts 和 error。未传回调时仍可操作本地表单、切换来源和勾选，点击开始、采纳或打开课程页无外部副作用。

### 4. 主要文件

- [导入页及五个子组件与 CSS Modules](../../../src/components/import/)。
- [按钮、日志、选中计数与错误展示规则](../../../src/lib/derive/import.ts)。
- [组件测试](../../../src/components/import/ImportScreen.test.tsx)、[展示规则测试](../../../src/lib/derive/import.test.ts)、[浏览器排版测试](../../../e2e/layout/import.spec.ts)。
- 本次设计裁定涉及仓库副本的 [画板](../../design/mvp/2026-12-03/canvas/reference.html)、[元素清单](../../design/mvp/2026-12-03/inventory/inventory.json) 和[目标帧](../../design/mvp/2026-12-03/frames/target/)。提交放行后，设计校正单独纳入 `docs(design)`。

### 5. SPEC §4.3 逐项核对

下表每个状态有四组目标与实现帧，分别对应 1280 / 390、浅色 / 深色。核对项中写明适用状态。

| 状态 | 桌面浅色 | 桌面深色 | 窄屏浅色 | 窄屏深色 |
|---|---|---|---|---|
| 链接 | [1280 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-link.light&mode=side) | [1280 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-link.dark&mode=side) | [390 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-link.light&mode=side) | [390 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-link.dark&mode=side) |
| PDF | [1280 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-pdf.light&mode=side) | [1280 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-pdf.dark&mode=side) | [390 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-pdf.light&mode=side) | [390 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-pdf.dark&mode=side) |
| 粘贴正文 | [1280 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-text.light&mode=side) | [1280 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-text.dark&mode=side) | [390 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-text.light&mode=side) | [390 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-text.dark&mode=side) |
| 萃取中 | [1280 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-running.light&mode=side) | [1280 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-running.dark&mode=side) | [390 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-running.light&mode=side) | [390 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-running.dark&mode=side) |
| 待审 | [1280 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-review.light&mode=side) | [1280 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-review.dark&mode=side) | [390 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-review.light&mode=side) | [390 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-review.dark&mode=side) |
| 失败 | [1280 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-error.light&mode=side) | [1280 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-error.dark&mode=side) | [390 light](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-error.light&mode=side) | [390 dark](../../design/mvp/2026-12-03/compare/compare.html?frame=app-390.import-error.dark&mode=side) |

| 核对项 | 自检结果 | 适用帧组 |
|---|---|---|
| ☑ `IM-TITLE` | 显示「导入资料」。 | 全部六组 |
| ☑ `IM-FORM` | 来源、选项、开始按钮按顺序排列。 | 全部六组 |
| ☑ `IM-MODE` | 链接、PDF、粘贴正文依次显示，当前项带 `aria-pressed`。 | 全部六组 |
| ☑ `IM-SRC-LABEL` | 链接和正文各显示对应标签。 | [链接][link]、[粘贴正文][text]、[萃取中][running]、[待审][review]、[失败][error] |
| ☑ `IM-URL` | 等宽 URL 输入框保留当前值，超长截断，空值无占位文字。 | [链接][link]、[萃取中][running]、[待审][review]、[失败][error] |
| ☑ `IM-PDF` | 整块可拖放、可打开系统选取器，选中后显示文件名。 | [PDF][pdf] |
| ☑ `IM-TEXT` | 原生多行正文框显示规定的占位文字。 | [粘贴正文][text] |
| ☑ `IM-OPTS` | 主题、识别方式、卡片数量各用带标签的原生 select。 | 全部六组 |
| ☑ `IM-RUN` | 随输入与运行状态显示开始、萃取中或重新萃取。无有效输入或正在运行时禁用。 | 全部六组 |
| ☑ `IM-LOG` | 深底日志按当前状态设置 `data-phase`。 | 全部六组 |
| ☑ `IM-LOG-PH` | 首次运行前日志内仅显示占位文字。 | [链接][link]、[PDF][pdf]、[粘贴正文][text] |
| ☑ `IM-LOG-LINE` | 每个已开始的步骤显示状态、名称和详情。完成的步骤在桌面显示时长，窄屏隐藏时长。 | [萃取中][running]、[待审][review]、[失败][error] |
| ☑ `IM-LOG-SUM` | 完成时显示耗时与费用，失败时显示停止摘要。 | [待审][review]、[失败][error] |
| ☑ `IM-DRAFTS` | 有待审卡时显示计数标题、提示、草稿与操作。 | [待审][review] |
| ☑ `IM-DR-ROW` | 未校验行在前且默认不勾选，已校验行默认勾选，逐行显示问答、引用和编辑芯片。 | [待审][review] |
| ☑ `IM-DR-ACTIONS` | 采纳按钮显示实时计数，打开课程页有独立回调。 | [待审][review] |
| ☑ `IM-ERR` | 日志下展示失败原因，符合条件的链接失败可切换到粘贴正文。 | [失败][error] |

[link]: ../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-link.light&mode=side
[pdf]: ../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-pdf.light&mode=side
[text]: ../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-text.light&mode=side
[running]: ../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-running.light&mode=side
[review]: ../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-review.light&mode=side
[error]: ../../design/mvp/2026-12-03/compare/compare.html?frame=app-1280.import-error.light&mode=side

### 6. 断言与测试

下表对应第 4 节的测试文件。名称列为可检索的用例名开头。

| 断言 | 测试文件与用例 |
|---|---|
| S-01 | ImportScreen.test.tsx · `S-01 marks Import current`，六个状态 |
| S-10、S-11、S-12 | ImportScreen.test.tsx · `S-10 renders the link form`、`S-11 renders the PDF drop zone`、`S-12 renders the empty text area` |
| S-13、S-14、S-15 | ImportScreen.test.tsx · `S-13 shows only steps reached`、`S-14 shows the finished log`、`S-15 renders a stopped run`。import.test.ts 补验按钮文案、符号、排序与汇总。 |
| S-27 导入部分 | e2e/layout/import.spec.ts · `S-27 import-… fits the narrow viewport` 六例；`S-13 shows completed-step times on desktop` 验证桌面时长 |
| B-04 | ImportScreen.test.tsx · `B-04 keeps input and all option values` |
| B-05 | import.test.ts · `B-05 validates absolute HTTP URLs`。ImportScreen.test.tsx · `B-05 ignores invalid inputs`、`B-05 shows Retry only for the PDF still held` |
| B-08 | import.test.ts · `S-14 B-08 sorts unverified drafts`。ImportScreen.test.tsx · `B-08 toggles by click and Space` |
| B-11 | ImportScreen.test.tsx · `B-11 keeps Edit inert` |
| B-12 | import.test.ts · `B-12 limits switching to text`。ImportScreen.test.tsx · `B-12 switches from a failed link` |
| B-24 导入部分 | ImportScreen.test.tsx · `B-24 locks Start while the callback is pending` |
| B-09、B-10 回调部分 | ImportScreen.test.tsx · `B-09 B-10 forwards selected draft IDs only once`。存储与跳转随 P0-08 接线验证。 |

### 7. 本轮门禁与实测

| 检查 | 结果 |
|---|---|
| `npm run lint`、`npm run typecheck` | 均通过。[Lint](../../../artifacts/g2b/lint.log) · [类型检查](../../../artifacts/g2b/typecheck.log) |
| `npm test` | 13 个测试文件，69 项通过。PDF 同文件重试回归先复现后修复。[首次失败](../../../artifacts/g2b/pdf-regression-before.log) · [全量结果](../../../artifacts/g2b/test.log) |
| `SHIXI_PORT_BASE=4400 npm run e2e` | 53 项通过，含六态窄屏无横向溢出与日志时长显隐。[日志](../../../artifacts/g2b/e2e.log) |
| `npm run build` | 生产构建通过。[日志](../../../artifacts/g2b/build.log) |
| `SHIXI_PORT_BASE=4400 npm run capture` | 按两个导入帧前缀截取各 12 张。24 张均为 DPR 2，逐一验证文件名、目标尺寸及复制内容。[截帧](../../../artifacts/g2b/capture.log) · [核对结果](../../../artifacts/g2b/pixels.log) |
| `node docs/design/mvp/2026-12-03/tools/render-targets.mjs --check` | 46 组检查，0 个问题。[设计包校验](../../../artifacts/g2b/targets.log) |
| 系统 Chrome 操作 | 390 宽实测 PDF 选取、原生下拉、199/200 字符边界、空格切换勾选、失败切正文和 Tab 到主题选框的可见焦点。[实测日志](../../../artifacts/g2b/browser-check.log) |

### 8. Chrome 逐帧对比

使用独立 Chrome 会话逐帧打开并排与差异模式。正式截图由仓库脚本生成，差异表现为文字抗锯齿与边缘取整。用目标图对应的 Chrome 参数另截真实页面，24 张均与目标逐像素一致。下列结论由对比页的 Build summary 导出。[完整 90 行汇总](../../../artifacts/g2b/compare-summary.md) · [尺寸与像素核对](../../../artifacts/g2b/pixels.log)

Fidelity review: 0 match, 24 explained, 0 defect, 66 not reviewed, of 90 frames.

| Frame | Verdict | Note |
|---|---|---|
| `app-1280.import-link.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-link.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-pdf.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-pdf.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-text.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-text.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-running.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-running.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-review.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-review.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-error.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-1280.import-error.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-link.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-link.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-pdf.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-pdf.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-text.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-text.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-running.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-running.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-review.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-review.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-error.light` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |
| `app-390.import-error.dark` | Explained | SPEC §0 原生输入与下拉选框、§10。正式截帧与目标图存在抗锯齿和像素取整差异。以目标图的 Chrome 参数复核，本帧逐像素一致。 |

### 9. 后续接线与签字

- P0-08 提供真实导入、日志推送、数据库写入和课程页跳转。异常由调用方转成 `ImportView.error` 和日志；成功后以新视图驱动页面。真实运行需传全部草稿及其 ID。帧夹具的 34 张只展示 4 行，默认计数 33。
- OD3 的编辑芯片保持不可用。FD11 规定选中的 PDF 显示文件名，FD12 的零卡结果由 P0-08 送入 `empty` 失败态。
- 本地保留工作树及预览以供 G2b 体验。下一项为用户并排签字。提交与合并按本包放行记录执行。

## 第 2 轮 · 2026-12-03 · 来源切换回归

用户反馈「A component is changing a controlled input to be uncontrolled.」。Chrome 上从链接切到 PDF 可复现该警告，切回链接还会触发反向警告。React 在两种模式之间复用了同一个输入元素。为 PDF 选择器设置独立的 React key 后，两种输入分别挂载。

- B-04 新增浏览器回归，编辑 URL、选取 PDF、往返切换，检查 URL、文件名和 React 警告。已在修复前复现两条警告，修复后导入页 8 项浏览器测试全部通过。[首次复现](../../../artifacts/g2b/source-switch-regression-before.log) · [修复后结果](../../../artifacts/g2b/source-switch-regression-after.log)
- 系统 Chrome 实测链接、PDF、正文之间的切换，三种输入保留正常，未出现 React 警告或页面异常。Lint、类型检查及 69 项单元与组件测试通过。[Chrome 操作](../../../artifacts/g2b/source-switch-browser-after.log) · [测试结果](../../../artifacts/g2b/source-switch-unit.log)
- 重截 24 张导入帧，与第 1 轮交付的实现帧逐字节一致。G2b 状态为待体验，等待用户并排签字。[帧复核](../../../artifacts/g2b/source-switch-frames.log)

## 用户视觉验收 · 2026-12-03

> 视觉验收已经完成

用户导出的汇总原文：

> Fidelity review: 24 match, 0 explained, 0 defect, 66 not reviewed, of 90 frames.

| 导入页状态 | 1280 浅色 | 1280 深色 | 390 浅色 | 390 深色 |
|---|---|---|---|---|
| 链接 `import-link` | Match | Match | Match | Match |
| PDF `import-pdf` | Match | Match | Match | Match |
| 粘贴正文 `import-text` | Match | Match | Match | Match |
| 萃取中 `import-running` | Match | Match | Match | Match |
| 待审 `import-review` | Match | Match | Match | Match |
| 失败 `import-error` | Match | Match | Match | Match |

24 帧的备注均为空。其余 66 帧属于其他工作包。G2b 通过。

## 本地提交授权 · 2026-12-03

用户原话「可以提交」。在 `wp/p0-03-import-ui` 上单独提交设计校正，再按工作包计划提交 C1–C4。

提交前用暂存源码的独立副本复验。Lint、类型检查、生产构建、69 项单元与组件测试、54 项端到端测试全部通过。新增的第 54 项覆盖链接与 PDF 往返切换时的 React 警告。[单元与组件测试](../../../artifacts/g2b/commit-c4-test.log) · [端到端测试](../../../artifacts/g2b/commit-c4-e2e.log)
