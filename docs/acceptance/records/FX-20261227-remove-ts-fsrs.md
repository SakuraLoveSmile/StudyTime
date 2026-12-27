# FX-20261227 删除未引用的 ts-fsrs

- 质量通道：最小修复 · 轻量档（只删 `package.json` 与 `package-lock.json` 里的未引用依赖；源码、接口、DB、架构不变；用户已定「删」）。
- 改动：`npm uninstall ts-fsrs --ignore-scripts` 删除 `package.json` 的 `ts-fsrs: 6.0.1` 与 lock 中对应条目；lock 同步更新 npm 的 dev/peer 标记。全仓（除 lock 自身）不再引用 `ts-fsrs`。
- 验收：`grep -rn 'ts-fsrs' package.json package-lock.json src scripts e2e` 无输出；Node 24.21.0、临时 SHIXI_DB、SHIXI_FAKE_MODEL=1 下 `npm run typecheck` 0、`npm run lint` 0、`npm test` 86 文件 661 条通过。
