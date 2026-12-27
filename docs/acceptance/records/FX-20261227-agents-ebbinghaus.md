# FX-20261227 AGENTS.md 的复习算法与分工

- 质量通道：最小修复 · 轻量档（只改 `AGENTS.md` 文案；根因是文档与代码不符，未命中严格条件）
- 改动：第 3 行「按 FSRS 复习」改为「按固定的艾宾浩斯阶梯复习（`src/lib/srs/scheduler.ts`）」；新增分工一句：Claude 只改设计包；代码、测试、提交和合入由其他 Harness 做。
- 验收：`sed -n '3,5p' AGENTS.md` 显示新文案；`git diff --check` 无输出；typecheck/lint 不受文档影响（NOT RUN 本项）。
