# 时习 Docker 部署（单人私有版）

## 适用范围与验证状态

这份定义用于 **Linux Docker Engine + Docker Compose v2.24 或更新版**，从当前主线源码构建，不依赖 Mac 上的 `node_modules`、`.next`、数据库或 PDF。建议先在专用测试服务器上验证，然后再迁入真实数据。Node 使用 24；Playwright 和其他 npm 依赖由 `package-lock.json` 锁定，安装与其匹配的 Linux Chromium headless shell。

2026-12-18：GitHub Linux x86-64 构建和两次断网空卷容器替换测试通过，包含 SQLite/PDF 持久化、Chromium、回环访问及备份 ZIP。验证记录：https://github.com/SakuraLoveSmile/StudyTime/actions/runs/50266145536 。2026-12-19 补充经用户授权的 GHCR 发布：只从测试分支显式触发，发布作业在独立 Linux runner 上重新构建、完成同一组测试后再上传，且验证按 digest 拉取。没有连接服务器或迁移真实数据库。

本版维持应用原来的单用户/回环边界：容器使用 `network_mode: host`，应用仍只监听 `127.0.0.1:3000`，没有 `ports:`，不能从公网直接访问。管理者通过 SSH 隧道访问。导出接口的 Host/Origin/真实回环连接检查保留不变；**不要改为 `0.0.0.0`、把域名反代请求伪装成本机，或为了部署关闭检查**。

公开的部署代码位于 `ci/docker-build` 测试分支，而非远端 main。直接检出旧 main 不会得到完整 P1-05～08 和 Docker 配方。此分支只含净代码快照与部署文件，没有开发机验收记录、真实数据或本机私有路径；本地主线的 G6 改动不在分支内。

Docker Desktop 的 host networking 需要较新版本和手工启用，且有平台差异；本文件不以它作为受支持的生产目标，也不会自动修改 Desktop 设置。镜像可在有适配能力的 Docker Desktop 上构建，但运行验收以 Linux 为准。Mac ARM 构建的镜像不能直接当作 x86 服务器镜像：优先在目标 Linux 上构建，跨架构时显式指定 `--platform` 并重新测试。

## 1. 首次使用：在 Linux 构建

先把已审核源码放到服务器工作目录；不要上传开发机的 `.env.local`、`data/`、设计包或私钥。`.dockerignore` 和 Dockerfile 的显式 COPY 白名单会同时限制构建输入。

```sh
cp deploy/docker/runtime.env.example deploy/docker/runtime.env
chmod 600 deploy/docker/runtime.env
# 用本机编辑器填写模型 API 地址、模型 ID 和密钥；不要贴到聊天或 git。
docker build --build-arg VCS_REF="$(git rev-parse HEAD)" -t shixi:local .
```

若收到的是净构建上下文压缩包而非 Git 工作树，包内有 `SOURCE_REVISION`；把上面 `$(git rev-parse HEAD)` 改为 `$(cat SOURCE_REVISION)`。后文 Compose 的 `SHIXI_VCS_REF` 同理。压缩包不是镜像，可在有 Docker 的目标 Linux 解压后构建。

模型配置只在运行时传入，不能放在 build args 或镜像层。示例中的 `your-model-id` 必须替换。服务器的 `127.0.0.1` 指服务器，不是 Mac；如果模型网关只在 Mac 上运行，服务器不会自动连到它。先安排服务器能访问的网关，或者使用可达的 HTTPS API。不要把模型密钥写入 Dockerfile。

恢复旧数据库后，已保存的设置可能优先于 `SHIXI_MODEL`；需要在设置页核对实际模型，不要以为换环境变量就覆盖已有选择。

`node:24-bookworm-slim` 是可更新的基础标签，不是不可变摘要。正式发布时把已验证的基础镜像 digest 记录下来，也可构建时传 `--build-arg NODE_IMAGE=node:24-bookworm-slim@sha256:实际摘要`。首次构建需要拉取基础镜像、npm 包、Chromium 和系统依赖；运行不再下载浏览器，但模型调用和网页抓取仍需要网络。

## 2. 先跑无真实数据的容器冒烟

下面新建一个仅供测试的命名卷，在 `--network none` 中连续启动两次容器。没有 API 密钥、没有外部模型或真实网页，也不映射主机文件。

```sh
SMOKE_VOLUME="shixi-smoke-$(date +%s)"
docker volume create "$SMOKE_VOLUME"
docker run --rm --init --network none --read-only \
  --tmpfs /tmp:rw,nosuid,nodev,size=512m,mode=1777 \
  --tmpfs /app/.next/cache:rw,nosuid,nodev,size=128m,uid=1000,gid=1000,mode=0755 \
  --shm-size=1g --cap-drop ALL --security-opt no-new-privileges:true \
  --mount "type=volume,source=$SMOKE_VOLUME,target=/app/data" \
  -e SHIXI_DOCKER_SMOKE=1 --entrypoint node shixi:local deploy/docker/smoke.mjs seed
docker run --rm --init --network none --read-only \
  --tmpfs /tmp:rw,nosuid,nodev,size=512m,mode=1777 \
  --tmpfs /app/.next/cache:rw,nosuid,nodev,size=128m,uid=1000,gid=1000,mode=0755 \
  --shm-size=1g --cap-drop ALL --security-opt no-new-privileges:true \
  --mount "type=volume,source=$SMOKE_VOLUME,target=/app/data" \
  -e SHIXI_DOCKER_SMOKE=1 --entrypoint node shixi:local deploy/docker/smoke.mjs verify
# 确认仅是上面创建的测试卷后清理；绝不替换成生产卷。
docker volume rm "$SMOKE_VOLUME"
```

两次应都退出 0，输出 `production/sqlite/pdfVolume/backup/originGuard/chromium` 为 true。它通过真实生产启动器验证：SQLite 原生模块和 FTS 迁移、设置页、合成 PDF 的文件路由、备份 ZIP、拒绝外来 Origin、本镜像内的 Chromium，以及替换容器后 DB/PDF/标记仍在。此合成 PDF 只验证文件路由与持久化，不替代已批准的完整 PDF 预览/G6。脚本拒绝含 `data/shixi.db` 的卷，禁止对真实卷运行。

## 3. 启动与访问

冒烟通过、运行环境配置完成后：

```sh
docker compose config --quiet
SHIXI_VCS_REF="$(git rev-parse HEAD)" docker compose up -d --build
docker compose ps
docker compose logs --tail=80 shixi
```

在 Mac 终端保持：

```sh
ssh -N -L 3000:127.0.0.1:3000 用户@服务器
```

然后浏览器打开 `http://localhost:3000`。因为导出要求精确同源，隧道两端应使用同一个端口：如果 3000 冲突，在服务器 `SHIXI_PORT=3300 docker compose up -d`，对应隧道 `-L 3300:127.0.0.1:3300`，再用 `http://localhost:3300`。不要使用不同的本地/服务器端口后尝试伪造请求头。

不新增公网应用端口、防火墙放行、域名或登录系统。服务器 SSH 认证、最小权限账号和访问控制由部署环境保障；不要让不可信用户共享这台服务器。

## 4. 数据、升级与回退

- Compose 的 `shixi-data` 命名卷挂到 `/app/data`，默认包含 `shixi.db` 和 `data/files` 对应的 `/app/data/files`。两者需要一起保留；单独导出 SQLite/JSON **不包含原始 PDF 文件**。不挂载源码或宿主机家目录。
- 镜像运行用户是 `node`（UID/GID 1000），根文件系统只读；临时目录和 Next cache 为临时存储。新命名卷从镜像复制初始目录权限。若自行改为绑定目录，须事先给 UID 1000 正确权限；不要 `chmod 777` 或改成 root 运行。
- 日常 `docker compose down` 不删除命名卷；**不要运行 `docker compose down -v`，它会删除数据卷**。停止服务不会自动备份，更新镜像也不是备份。
- 升级前先做完整离线数据备份：停止应用后复制整个卷的内容到受保护位置（包括 DB、WAL/SHM 若有、files）。然后在全新测试卷恢复，检查来源/卡片/复习记录关联及 PDF。真实数据迁移/恢复需要另行确认，不在这次构建定义里执行。
- 应用首次打开数据库会自动执行迁移；旧镜像回退不保证能读已迁移数据。保留旧镜像标签和升级前完整数据备份，用隔离卷验证后才可回退，不要让两版同时写同一个 SQLite 文件。
- 源码构建使用 `compose.yaml` 和本地 `shixi:local`；从 GHCR 拉取使用独立的 `compose.ghcr.yaml`，要求显式设置镜像 digest，不会意外重新构建。只支持已验证的 Linux x86-64。

## 5. 安全限制

非 root、只读文件系统和去除 capabilities 不代表浏览器已被完整隔离。当前应用抓取路径没有统一的私网地址/重定向阻断；Playwright 的默认 `chromium.launch` 不等于启用 Chromium sandbox。`host` 网络还允许容器访问宿主机私网/回环服务，因此只限本人导入可信 URL 的专用私有服务器。不应输入来历不明的 URL，也不要部署在放有敏感内网服务的共享主机上。

如以后要给多人使用、公开域名或抓取不可信网页，应先作为独立变更设计认证/租户隔离、SSRF 与重定向策略、出站网络隔离和浏览器 sandbox；本版不通过放宽现有回环边界解决这些问题。

## 6. GitHub 云端验证与 GHCR 发布

普通 `ci/docker-build` 推送和手动运行只构建及测试。发布需要该分支 push 的尖端提交说明显式带发布标记。`[publish-ghcr-20261219]` 是 2026-12-19 的一次性授权（首次 GHCR 发布）；`[publish-ghcr-20261230]` 是 2026-12-30 用户授权的一次性发布标记（P2-09 复习时改卡，验收基线 gen 75 / `147968a`）。每个标记只对当次发布有效，不要在后续普通提交复用；新的发布需要用户另行授权并新增标记。手动 dispatch 不发布。没有 pull_request_target。默认测试 job 只有 contents:read；独立发布 job 在前者通过后才运行，只有 contents:read/packages:write，GITHUB_TOKEN 仅注入 registry 登录步骤，运行结束移除临时 Docker 登录配置。未使用个人 PAT 或生产密钥。

发布 job 再次构建和复验全部冒烟，推送其刚刚验证的镜像到 `ghcr.io/sakuralovesmile/studytime:sha-<完整提交SHA>`。若源码标签已经存在，拒绝覆盖。没有 latest 或自动晋级主线；正常更新由用户决定。发布后会检查 registry manifest，移除本地镜像标签，再按 registry digest 实际拉取，并核对源码标签。Actions summary 给出精确 digest 和 pull 命令。已验证的平台仅 linux/amd64，不承诺 ARM64。

GHCR 首次发布默认私有，即使源码仓库公开也不会自动公开镜像。本流程不改变包可见性或仓库权限。如果服务器拉取需要认证，使用具有 read:packages 的账号凭据，在该服务器通过 Docker 的 password-stdin 或凭据助手操作；不要把 PAT 放进 Compose、代码、镜像或聊天。匿名可拉取必须在另行确认公开包可见性后独立验证。

## 7. 从发布镜像启动（不在服务器构建）

先取得该发布提交里的 `compose.ghcr.yaml` 与 `deploy/docker/runtime.env.example`，目录结构保持不变。创建和编辑私有运行配置后，用 Actions summary 给出的完整 digest：

```sh
cp deploy/docker/runtime.env.example deploy/docker/runtime.env
chmod 600 deploy/docker/runtime.env
# 在服务器本地编辑 runtime.env，不把 API 密钥提交或发到聊天
export SHIXI_IMAGE=ghcr.io/sakuralovesmile/studytime@sha256:实际已发布摘要
# 私有包须先在服务器完成受保护的 docker login ghcr.io
docker compose -f compose.ghcr.yaml config --quiet
docker compose -f compose.ghcr.yaml pull
docker compose -f compose.ghcr.yaml up -d --no-build --wait
docker compose -f compose.ghcr.yaml ps
```

不要直接执行含「实际已发布摘要」占位符的命令。运行定义、回环访问、SSH 同端口隧道、数据命名卷、非 root/只读根目录以及上面的备份/恢复限制全部不变。仍不开放公网端口、不绕过导出安全检查，也不替代 G6。服务停止使用同一个 `-f compose.ghcr.yaml`，不要加 `-v`。

官方参考：[Docker host networking](https://docs.docker.com/engine/network/drivers/host/)、[Playwright Docker](https://playwright.dev/docs/docker)、[Docker volumes](https://docs.docker.com/engine/storage/volumes/)、[GitHub Container Registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)。

## 发布记录

### 2026-12-30 · P2-09 复习时改卡

- 验收基线：gen 75 / `147968a`（设计第 10 版 `86288ae2`，Owner 2026-12-30 签字）。
- 发布提交：`fa4d249a0f45dea4a17f691afb88b46d9a60d644`（`ci/docker-build` 快照，代码树 = `147968a`，只多 workflow 与本文档的发布标记改动）。
- 行为：上线 P2-09 复习时改卡（标记/撤回、待处理列表、写自写卡、编辑对话框）；首次启动自动执行迁移 0008，追加 `cards.marked_at`、`review_sessions.last_step` 与 `cards.kind = 'own'`。
- 授权标注：Owner 2026-12-30 批准新增一次性发布标记 `[publish-ghcr-20261230]`，不复用 2026-12-19 的标记。
- Actions：<https://github.com/SakuraLoveSmile/StudyTime/actions/runs/52691030745>（`build-and-smoke` + `publish-ghcr` 均成功）。
- 镜像：`ghcr.io/sakuralovesmile/studytime@sha256:998e4587820c28e93c8d9b13b05f939638db560313bd7e89b18c7d5fb821796f`（`org.opencontainers.image.revision` = `fa4d249`）。
- 生产实际运行：`blog-prod` 的 `studytime-private-shixi-1` 运行同一个 digest（healthy），仍挂外部卷 `studytime-private_shixi-data-r7e33d54`、端口 7300。
- 回退用旧 digest：`ghcr.io/sakuralovesmile/studytime@sha256:14ec1b0ec31fed279ecd833750e0debdec53a65d68316b9fa139ea2e2301f02f`（revision `7e33d54`，仍在服务器本地）。
- 升级前备份：数据卷全量 `/home/ubuntu/shixi-backups/shixi-data-20261230-before-p2-09.tar.gz`；原 compose 存为 `compose.yaml.bak-20261230`。回退时先停容器、恢复旧镜像行，再 `docker compose -p studytime-private up -d --no-build`；数据库已迁移到 0008，回退镜像读不了新列，需要时用上面的卷备份恢复。
- 上线冒烟：`/`、`/settings`、`/library`、`/import`、`/review`（真实数据，今日 24 张）、`/review/marked` 均 200；`POST /api/exports/backup` 200 且 zip 可读（`shixi.sqlite` + `shixi.json`）；只读查库确认迁移 0008 已应用、88 张卡未丢；容器日志无错误。
