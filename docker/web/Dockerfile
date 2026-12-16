# syntax=docker/dockerfile:1
#
# AiAdmin 前端镜像（多阶段）
#
#   构建上下文 = **仓根**：
#     docker build -f docker/web/Dockerfile -t ai-admin-web .
#
#   阶段 1（builder）：node 24 → npm ci → max build ⇒ frontend/dist
#   阶段 2（runtime）：nginx 托管 dist（**镜像里只有构建产物**）
#
#   ⚠️ 构建阶段**不连后端、不读 .env** ⇒ 不需要任何私有凭据。
# ============================================================

ARG NODE_VERSION=24
ARG NGINX_VERSION=1.27

# ─────────────────────────── 构建阶段 ───────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim AS builder

WORKDIR /app

# HUSKY=0：容器里没有 .git ⇒ 不装 git hooks
# CI=true：按 CI 模式构建
# NODE_OPTIONS：照抄仓库 CI 的构建参数（utoopack 打包吃内存）
ENV HUSKY=0 \
    CI=true \
    NODE_OPTIONS=--max_old_space_size=4096

# 可选：注入构建版本（frontend/config/config.ts 认 COMMIT_HASH；不给也不报错）
ARG COMMIT_HASH=""
ENV COMMIT_HASH=${COMMIT_HASH}

# ① 依赖层：先只拷清单文件 ⇒ 改源码不会让 npm ci 这一层失效
#
# ⚠️ **必须带上 frontend/.npmrc**（内容：`legacy-peer-deps=true`）：
#    本仓的 package-lock.json 是**按 legacy-peer-deps 生成的**（不自动装 peer 依赖）。
#    少了这个 .npmrc ⇒ npm 会按「自动装 peer」算出一棵不同的树 ⇒
#    `npm ci` 直接 EUSAGE 失败（Invalid: lock file's xxx does not satisfy ... / Missing: ... from lock file）。
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./frontend/

# 打印版本 + **钉住 npm 版本**（构建日志里能看出用的是什么 node/npm）
#
# ⚠️ **为什么钉 npm 10.9.9**：
#    node:24 默认带 **npm 11** ⇒ 它的「package.json 与 package-lock.json 必须同步」
#    检查比 npm 10 严 ⇒ 本仓现有的 frontend/package-lock.json（npm 10 生成的）
#    会被 npm 11 判为不同步 ⇒ `npm ci` 直接 EUSAGE 失败
#    （报错长这样：Invalid: lock file's xxx does not satisfy ... / Missing: ... from lock file）。
#    ⇒ 钉到 **仓库 CI 正在用的 npm 10.9.9**（见 .github/workflows/ci.yml）⇒ 镜像与 CI 装出同一棵树。
RUN node -v && npm install -g npm@10.9.9 && npm -v

# ⚠️ --ignore-scripts：此刻源码还没拷进来，root 包的 prepare（husky + max setup）
#    会因为找不到 config/ 而失败 ⇒ 跳过脚本；esbuild 的安装脚本随后用 rebuild 补回来。
RUN cd frontend && npm ci --ignore-scripts --no-audit --no-fund

# ② 源码层
COPY frontend/ ./frontend/

# ②b **构建输入（cheatsheet 的两个 markdown）现在在 `frontend/src/pages/` 里**
#     （issue #396：原先在 `docs/legacy/ant-design-pro/`，已搬到它的唯一使用方旁边
#      ⇒ 上面那行 `COPY frontend/ ./frontend/` 就把它们带进来了）
#     ⇒ 镜像构建**不再需要 docs/ 的任何东西** ⇒ docs/ 可以整个排掉（见 .dockerignore）。
#     ⚠️ utoopack 的 `*.md` loader（frontend/config/config.ts 的 utoopack.module.rules['*.md']）
#        ⇒ `Welcome.tsx` 里 `import enUS from './cheatsheet.en-US.md'` 解析成字符串。

# ②c **仓根的 package.json + package-lock.json 也要拷进来**（与本地构建同构）：
#     utoopack 找「项目根」的规则（@utoo/pack 的 findRootDir）：
#       从 cwd 往上找**最近的 lock 文件**，再往上找**还有 lock 文件的目录**，
#       最顶层那个 lock 所在目录 = 项目根。
#     本地：frontend/package-lock.json → 仓根还有 package-lock.json ⇒ 根 = **仓根**
#           ⇒ 镜像里与本地是**同一个根** ⇒ 解析行为一致。
#     镜像（若不拷根 lock）：只找到 frontend/package-lock.json ⇒ 根 = frontend/。
#     ⇒ 把根的 lock 也拷进来 ⇒ 根 = /app ⇒ 与本地一致。
COPY package.json package-lock.json ./

# esbuild 的安装脚本负责把平台二进制就位（--ignore-scripts 跳过了它 ⇒ 补回来）
RUN cd frontend && npm rebuild esbuild

# ③ 构建：产物在 frontend/dist（= UMI_OUTPUT_PATH=dist max build）
#    先 ls 一下构建输入（frontend/src/pages/cheatsheet.*.md）⇒ 报 “Can't resolve” 时能一眼看出是不是文件没进镜像
RUN cd frontend && ls -la config src/pages && npm run build

# ─────────────────────────── 运行阶段 ───────────────────────────
FROM nginx:${NGINX_VERSION}-alpine AS runtime

LABEL org.opencontainers.image.title="ai-admin-web" \
      org.opencontainers.image.description="AiAdmin 前端静态站点（Umi 4 构建产物 + nginx 托管）" \
      org.opencontainers.image.source="https://github.com/wenanguo/ai-admin-com"

# 镜像自带的默认站点用不到（我们整份替换 nginx.conf）⇒ 删掉，免得误以为生效
RUN rm -f /etc/nginx/conf.d/default.conf

# 站点配置（整份主配置：日志到 stdout、gzip、安全头、缓存策略）
COPY docker/web/nginx.conf /etc/nginx/nginx.conf
COPY docker/web/snippets/ /etc/nginx/snippets/

# 站点（server 块）模板 ⇒ 容器启动时由 nginx 官方 entrypoint 做 envsubst：
#   /etc/nginx/templates/default.conf.template → /etc/nginx/conf.d/default.conf
#   ⇒ 上游地址（AiAdmin）**用环境变量改**，不用重构建镜像。
COPY docker/web/templates/ /etc/nginx/templates/

# ⚠️ **占位符必须有默认值**：envsubst 只替换**已定义**的环境变量；
#    未定义时 `${XXX}` 会原样留在配置里 ⇒ nginx 启动报 `unknown "XXX" variable` ⇒ 容器起不来。
#    ⇒ 这里给默认值（compose 里可覆盖）：
#      AIADMIN_PROXY_TARGET —— `/api/` 的上游（**站点根**，不含 /api/v1）
ENV AIADMIN_PROXY_TARGET=https://www.pmdict.cn

# 只有构建产物进镜像（没有 node_modules、没有源码、没有凭据）
COPY --from=builder /app/frontend/dist /usr/share/nginx/html

EXPOSE 80

# 健康检查：打 /healthz（固定内容，不含版本信息）
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1

STOPSIGNAL SIGQUIT

CMD ["nginx", "-g", "daemon off;"]
