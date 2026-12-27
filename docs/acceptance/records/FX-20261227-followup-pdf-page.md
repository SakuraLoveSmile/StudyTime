# FX-20261227 追问草稿的 PDF 页码按原文重新计算

- 质量通道：最小修复 · 轻量档（单模块 `src/lib/distill/followup.ts`；根因是第 168 行取小节首页，未命中严格条件；按已定决定不改 DB 结构）
- 改动：引用命中后从已存 PDF（`data/files/<编号>.pdf`）重新提取 `pageStarts`；提取文本与库中原文逐字一致时，用 `match.start` 经 `pageOfOffset` 取实际页；文件缺失或文本不一致时退回原来的 `quoteSection.pageStart`。
- 验收：`src/lib/distill/followup.test.ts` 新增两页 PDF 用例（`text.pdf` 第二节起点 `pageStarts[1]=756`，引用在第 2 页），改前失败「预期 2 实得 1」、改后通过；`npx vitest run src/lib/distill/followup.test.ts` 7/7、typecheck 0、lint 0（Node 24.21.0、临时 SHIXI_DB、SHIXI_FAKE_MODEL=1）。
