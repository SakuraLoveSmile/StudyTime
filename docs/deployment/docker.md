# 时习 Docker 部署（单人私有版）

## 适用范围与验证状态

这份定义用于 **Linux Docker Engine + Docker Compose v2.24 或更新版**，从当前主线源码构建，不依赖 Mac 上的 `node_modules`、`.next`、数据库或 PDF。建议先在专用测试服务器上验证，然后再迁入真实数据。Node 使用 24；Playwright 和其他 npm 依赖由 `package-lock.json` 锁定，安装与其匹配的 Linux Chromium headless shell。

2026-12-18：已完成部署文件静态契约测试、YAML 解析和脚本语法检查，并从净源码构建输入在隔离目录通过宿主机生产构建；生成的无 TypeScript 运行配置已实际启动，设置页、空库备份和拒绝外来 Origin 均通过。此补充验证运行于 Mac Node 22，并非 Linux Node 24 容器验证。本机 Docker CLI 是指向已不存在 Docker.app 的旧链接，未能执行镜像构建或 Linux 容器冒烟。**定义可供构建，不代表镜像已构建或服务器已验证。** 下面的 Linux 冒烟必须通过才可迁入数据。本次没有安装 Docker、推送镜像、连接服务器或改动现有数据库。

本版维持应用原来的单用户/回环边界：容器使用 `network_mode: host`，应用仍只监听 `127.0.0.1:3000`，没有 `ports:`，不能从公网直接访问。管理者通过 SSH 隧道访问。导出接口的 Host/Origin/真实回环连接检查保留不变；**不要改为 `0.0.0.0`、把域名反代请求伪装成本机，或为了部署关闭检查**。

这些 Docker 包装文件目前是本地未提交改动；`git checkout ebad9f7` 只有应用源码，不会自动带上它们。移交时需包含当前的 `Dockerfile`、`.dockerignore`、`compose.yaml`、`deploy/docker/{runtime.env.example,healthcheck.mjs,smoke.mjs}` 和本文；仓库另有 `.gitignore` 的运行密钥文件忽略规则与 `scripts/docker-deployment.test.ts`。不要提交现有未提交的 G6 文档来凑部署包。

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
- 当前 Compose 使用本地 `shixi:local`，未推送仓库。以后需要可分发镜像时，先通过目标架构验收、固定版本标签/摘要，再决定 registry、凭据和推送范围。

## 5. 安全限制

非 root、只读文件系统和去除 capabilities 不代表浏览器已被完整隔离。当前应用抓取路径没有统一的私网地址/重定向阻断；Playwright 的默认 `chromium.launch` 不等于启用 Chromium sandbox。`host` 网络还允许容器访问宿主机私网/回环服务，因此只限本人导入可信 URL 的专用私有服务器。不应输入来历不明的 URL，也不要部署在放有敏感内网服务的共享主机上。

如以后要给多人使用、公开域名或抓取不可信网页，应先作为独立变更设计认证/租户隔离、SSRF 与重定向策略、出站网络隔离和浏览器 sandbox；本版不通过放宽现有回环边界解决这些问题。

## 6. GitHub 云端验证

`.github/workflows/docker-build.yml` 可以在 GitHub 的 Linux runner 上从提交源码构建镜像，执行两次断网容器冒烟，再经 Linux Compose 的回环入口验证设置、备份和 ZIP 完整性。只用空库、合成 PDF 与临时卷，不需要仓库 secrets，不连接服务器，也不上传镜像或备份。工作流启动后可在仓库的 **Actions → Docker build and smoke** 查看日志。

在经确认的 `ci/docker-build` 分支推送会自动触发；无需先更新远端 `main`。工作流进入默认分支后，也可在 Actions 页面手动运行。将尚未发布的源码、集成提交和构建配置推到公开仓库前，先核对范围。工作流本身没有 Registry 登录、上传、推送或部署权限。

当前 CI 产物只留在临时 runner，不会生成服务器可拉取的镜像。验证通过后，服务器可以继续按前文从已确认源码构建；若要直接 `docker pull`，需另行决定是否把镜像发布到 GHCR、公开范围、版本标签以及 CPU 架构。本工作流只验证 Linux x86-64；如果服务器是 ARM，还需单独构建和验收 ARM64 镜像。

官方参考：[Docker host networking](https://docs.docker.com/engine/network/drivers/host/)、[Playwright Docker](https://playwright.dev/docs/docker)、[Playwright browsers](https://playwright.dev/docs/browsers)、[Docker volumes](https://docs.docker.com/engine/storage/volumes/)。
