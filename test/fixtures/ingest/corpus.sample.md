# 解析自检清单（样例）

本清单只列 `test/fixtures/ingest/` 里的本地样例，供 `npm run ingest:check -- --corpus test/fixtures/ingest/corpus.sample.md` 自检用。
真实清单是设计包里的 `acceptance/corpus.md`（仓库外，不进提交），只在 G3 按用户要求运行。
表格格式与真实清单一致：脚本读「链接或文件」一列，相对路径按本文件所在目录解析；空行跳过。

| # | 类型 | 链接或文件 | 预期 | 用于 |
|---|---|---|---|---|
| 1 | 中文面试题合集（问答列表） | blog-qa.html | 正文完整，识别为面试题集 | G3 自检 |
| 2 | 英文官方文档页 | docs-page.html | 正文完整 | G3 自检 |
| 3 | 只有脚本外壳的页面 | script-shell.html | 正文太少 | G3 自检 |
| 4 | 文字版 PDF（带顶层书签） | text.pdf | 正文完整，按书签分节 | G3 自检 |
| 5 | 扫描版 PDF | scanned.pdf | 扫描版 PDF | G3 自检 |
