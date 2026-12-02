# docker —— 部署手册（前端）

> **一句话**：这份文档的目标是 —— **换一台机器，也能照着它把整套跑起来**。
>
> 本目录管一件事：**把前端镜像跑起来**（`docker-compose.yaml` + `deploy.sh` + 本文档）。
>
> ⚠️ **AiAdmin 后端（FastAPI）在另一个仓**（`wenanguo/AiAdmin`）⇒ 本部署**只连、不装**。
> ⚠️ **v2.0（issue #238）：AI 服务已从本仓去掉** ⇒ 下面只讲前端这一层。

---

## 1. 两个东西的分工（先分清）

| 部件 | 在哪 | 本部署管不管 | 说明 |
| ---- | ---- | ------------ | ---- |
| **前端静态站** | `docker/web/` ⇒ 镜像 `ai-admin-web` | ✅ **管**（构建 + nginx 托管） | Umi 4 构建出的 `frontend/dist`，纯静态 |
| **AiAdmin 后端** | **另一个仓**（`D:/project/AiAdmin`） | ❌ **只连不装** | 业务事实源（用户、权限、任务…）。本部署用 `AIADMIN_PROXY_TARGET` 指向它 |

**流量长什么样**（公网唯一入口是 nginx 的 80）：

```
浏览器 ──► nginx（ai-admin-web，:80）
            ├── /            → 前端静态（dist）+ SPA fallback
            └── /api/...     → AiAdmin 后端（**不 rewrite**，路径原样透传）
```

---

## 2. 目录结构

```
仓库根/
├─ .dockerignore                 # 构建上下文卫生（排除 node_modules / 产物 / 凭据）
├─ frontend/                     # 前端源码（Umi Max 4 / React 19）
└─ docker/                       # ★ 本目录：部署相关
   ├─ README.md                  #   ← 你正在看的这份（部署手册）
   ├─ .env.example               #   ★ 环境变量清单（**只有占位**；真值进 .env）
   ├─ .env                       #   真值文件（**不入库**，已被 .gitignore 覆盖）
   ├─ .last-deploy               #   上次成功部署的 commit（**不入库**；回退提示用）
   ├─ docker-compose.yaml        #   ★ 编排：web 一个服务
   ├─ docker-compose.ci.yaml     #   验收夹具（只在 CI 用：多起一个 AiAdmin 桩）
   ├─ deploy.sh                  #   部署脚本（默认只检查；--yes 才动手）
   ├─ deploy.bat                 #   Windows 版（简化版）
   └─ web/
      ├─ Dockerfile              #   前端的多阶段镜像
      ├─ nginx.conf              #   nginx 主配置（http 层）
      ├─ templates/
      │  └─ default.conf.template#   nginx 站点（server 块）—— 启动时按环境变量替换
      └─ snippets/
         └─ security-headers.conf#   安全头片段
```

---

## 3. 环境变量清单

> 真值放 **`docker/.env`**（复制 `.env.example` 改）⇒ **不入库**（仓根 `.gitignore` 的 `**/.env` 覆盖它）。
> 下面这张表是**占位 + 说明**，**没有任何真值**。

| 变量 | 谁用 | 干什么 | 示例/占位 | 是凭据吗 |
| ---- | ---- | ------ | --------- | -------- |
| `WEB_PORT` | compose | 宿主机上 nginx 的端口（容器内恒 80） | `8080` | 否 |
| `AIADMIN_PROXY_TARGET` | **nginx** | `/api/` 转到哪。⚠️ 必须是**站点根**（**不含 `/api/v1`**） | `https://www.pmdict.cn` | 否（但别写内网细节到公网文档） |
| `AIADMIN_BASE_URL` | 本地调试 | 调 AiAdmin 用的 base。⚠️ **含 `/api/v1`** | `https://www.pmdict.cn/api/v1` | 否 |
| `AIADMIN_MCP_URL` | 本地调试 | AiAdmin 的 MCP 端点 | 空 | 否 |

### 凭据从哪来 / 放哪

| 凭据 | 哪来 | 放哪 | ⚠️ 注意 |
| ---- | ---- | ---- | ---- |
| AiAdmin 的登录 token | 用户登录 AiAdmin 时拿 | 浏览器（前端带 `Authorization` 头） | 不落盘 |

⚠️ **本部署不挂任何凭据进容器** ⇒ 镜像里只有静态产物。

---

## 4. 启动步骤

### 4.1 前置

- **Docker Engine / Docker Desktop**（含 `docker compose` 插件）✅
- **git** ✅
- **node ≥ 24.9**：⚠️ **部署本身不需要**（构建在镜像里做）；但要在本机跑验收脚本（`scripts/e2e/**`）就需要。

```bash
docker compose version     # 有输出 ⇒ compose 插件在
```

### 4.2 准备配置

```bash
cp docker/.env.example docker/.env
$EDITOR docker/.env        # 至少填：AIADMIN_PROXY_TARGET
```

### 4.3 起服务

```bash
# 方式一（推荐）：部署脚本 —— 默认只检查，确认后再动手
bash docker/deploy.sh          # 只检查：报缺什么 + 列出将要做的
bash docker/deploy.sh --yes    # 真执行：拉代码 → 构建 → 起 → 等 healthy → 出摘要

# 方式二：手敲 compose
docker compose -f docker/docker-compose.yaml up -d --build
docker compose -f docker/docker-compose.yaml ps
docker compose -f docker/docker-compose.yaml logs --tail 100 web
```

### 4.4 访问地址

| 地址 | 是谁 | 说明 |
| ---- | ---- | ---- |
| `http://<服务器 IP>:8080/` | 前端 | 容器内 80 ⇒ 宿主机 `${WEB_PORT}`（默认 8080） |
| `http://<服务器 IP>:8080/healthz` | 前端健康检查 | 固定 `{"status":"ok"}`（**不含版本信息**） |

---

## 5. 常见故障与排查

| 症状 | 大概率原因 | 怎么办 |
| ---- | ---------- | ------ |
| nginx **502**（`/api/`） | 上游地址错 / 上游没监听 `0.0.0.0` | `docker compose logs web` 看 nginx 错误 |
| 浏览器打开是 **nginx 默认页** | 镜像里没有产物（构建没跑成功） | `docker compose exec web ls /usr/share/nginx/html | head` ⇒ 空 ⇒ 重新 `up -d --build` |
| 前端刷新路由**白屏/404** | SPA fallback 没生效 | `curl -I http://127.0.0.1:8080/pm/task` ⇒ 应 200 + `text/html` |
| 发了新版但**用户还是旧页面** | `index.html` 被缓存 | `curl -I .../index.html` ⇒ 应有 `Cache-Control: no-store, no-cache, must-revalidate` |
| 部署中途失败，**不知道怎么办** | —— | `bash docker/deploy.sh --yes` 失败时会打印**回退命令**（`git reset --hard <上一个 commit>` + `docker compose up -d --build`） |

---

## 6. 已知坑（都是真踩过的）

1. **`/api/` 不能 rewrite**
   ⇒ AiAdmin 的 `root_path` 是 `/api/v1`，而前端 baseURL **已经含** `/api/v1`
   ⇒ nginx 的 `proxy_pass` **必须不带 URI 部分**（带了会把 `/api/` 前缀吃掉 ⇒ 404）。

2. **本仓不挂任何 `.env` 进容器**
   ⇒ 全部走 compose 的 `environment:` ⇒ 不会有「读到 dev 配置」的机会。

3. **`/api/` 那条路由关了 `proxy_buffering`**
   ⇒ 业务接口不缓存 ⇒ 前端拿到的永远是最新数据（代价：带宽略高）。

---

## 7. 镜像与构建

| 镜像 | 构建命令（**仓根**执行） | 内容 |
| ---- | ----------------------- | ---- |
| `ai-admin-web` | `docker build -f docker/web/Dockerfile -t ai-admin-web .` | 只有 `frontend/dist`（无 `node_modules`、无源码、无凭据） |

⚠️ **构建上下文 = 仓根**（`.dockerignore` 在仓根）⇒ 命令在**仓根**跑。
⚠️ 构建阶段**不连后端、不读 `.env`、不带任何凭据** ⇒ 构建机上不需要私有信息。

---

## 8. 验收脚本（都能复跑）

```bash
node scripts/e2e/compose.static.cjs    # 静态断言（不需要 docker）
node scripts/e2e/compose.cjs           # 真起 compose 验路由（需要 docker）
node scripts/e2e/deploy.cjs            # 端到端部署验收（需要 docker；独立 project name，不污染本地）
node scripts/e2e/deploy-script.cjs     # 部署脚本本身的行为验收（只需要 bash）
node scripts/e2e/web-container.static.cjs
node scripts/e2e/web-container.cjs
```

CI 里会跑这些（`.github/workflows/docker-compose.yml`、`.github/workflows/docker-web.yml`）。

---

## 9. 部署脚本（一条命令）

```bash
bash docker/deploy.sh          # **默认只检查**（不改任何东西）
bash docker/deploy.sh --check  # 同上（显式写法）
bash docker/deploy.sh --yes    # 真执行
```

`--yes` 会做：**拉最新代码 → 构建镜像（层缓存，没变化不重建）→ `compose up -d` → 等容器 healthy → 写 `docker/.last-deploy` + 打印摘要**。

- **幂等**：再跑一次不报错，也不重建没变化的东西。
- **失败可回退**：任何一步失败都会打印**怎么回退**（`git reset --hard <上一个 commit>` + `docker compose up -d --build`）。
- **不把凭据写进日志**：只打印环境变量的**名字**，不打印值。
- **状态记录**：`docker/.last-deploy`（记录上次成功部署的 commit ⇒ 回退提示用；**已 gitignore**）。

Windows（只有 Docker Desktop 的机器）：用 `docker\deploy.bat`（bash 版的简化版；**推荐在 Git Bash / WSL 里用 `deploy.sh`**）。
