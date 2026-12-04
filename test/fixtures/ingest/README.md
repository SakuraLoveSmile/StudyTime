# 解析样例（test/fixtures/ingest/）

只给单元测试与自检清单用的本地样例，测试与脚本都不访问外网。
真实资料清单是设计包里的 `acceptance/corpus.md`（仓库外），只在 G3 按用户要求运行，不复制进仓库。

| 文件 | 用途 | 说明 |
|---|---|---|
| `blog-qa.html` | 网页提取、分节、正文清洗 | 中文面试题博客：站点头部导航、侧栏广告、评论区、页脚都在正文之外 |
| `docs-page.html` | 网页提取（英文） | 官方文档页：左侧导航、正文、页脚 |
| `login-wall.html` | 登录墙 | 抓取测试把它当作 401/403 的响应体，判定 `login` |
| `script-shell.html` | 正文太少 | 只有脚本外壳，Readability 取不到正文，判定 `thin` |
| `pdf-source.html` | `text.pdf` 的来源 | 用 Chrome 无头打印成带顶层书签的文字版 PDF |
| `text.pdf` | PDF 文字提取、书签分节、引用归一化 | 2 页，顶层书签「第三章 示例章节：缓存的三种失效」 |
| `pdf-scanned-source.html` | `scanned.pdf` 的来源 | 先截成图片，再转成没有文字层的 PDF |
| `scanned.pdf` | 扫描版判定 | 1 页，没有文字层，判定 `scanned` |
| `corpus.sample.md` | 自检清单 | 只列上面这些本地样例，格式与真实清单相同 |

## 生成命令

文字版 PDF（Chrome 158 实测；`--generate-pdf-document-outline` 让标题变顶层书签）：

```sh
cd test/fixtures/ingest
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --disable-gpu \
  --no-pdf-header-footer --generate-pdf-document-outline --virtual-time-budget=2000 \
  --print-to-pdf="text.pdf" "file://$PWD/pdf-source.html"
```

扫描版 PDF（先截图成 PNG，再用 sips 转成没有文字层的 PDF；PNG 是中间产物，不提交）：

```sh
cd test/fixtures/ingest
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --disable-gpu \
  --virtual-time-budget=2000 --window-size=1240,900 \
  --screenshot="scanned-source.png" "file://$PWD/pdf-scanned-source.html"
sips -s format pdf scanned-source.png --out scanned.pdf
rm scanned-source.png
```

## 已知现象

Chrome 打印的 PDF 里，部分汉字在文字层被映射成康熙部首码位（例如「示」提取出来是「⽰」）。
SPEC §5.10 的引用校验先做 NFKC 归一化，两者归一化后相同，所以引用校验不受影响；
样例报告里的正文按提取结果原样显示。
