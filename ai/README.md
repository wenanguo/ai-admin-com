# `ai/` —— AI 服务（issue #483）

> **独立包**：自己的 `package.json` · 自己的 `node_modules` · 自己的 `package-lock.json`
> ⇒ **不依赖 `frontend/node_modules`**。
>
> 干什么：**起一个真的 dsh 运行时**（子进程）⇒ 通过 HTTP **真调模型**完成一次对话。
> 第一版只做**最小契约**：`POST /chat` + `GET /health`。

---

## 1. 跑法

```bash
# ① 装依赖（精确版本 · 磁盘纪律 ⇒ cache 在 D 盘）
cd ai
npm install --cache D:/npm-cache

# ② 起服务（开发期：运行时从 pi 的 models.json 取 provider 路由 ⇒ key 只进环境变量）
node ai/scripts/dev-route.mjs
#   ⇒ http://127.0.0.1:3100（POST /chat · GET /health）
```

也可以手动给凭据（⛔ **只走环境变量**，不许写进文件）：

```bash
AI_LLM_API_KEY=<key> AI_LLM_BASE_URL=<openai 兼容网关的 /v1> node ai/src/start.mjs
```

### 环境变量

| 变量 | 缺省 | 干什么 |
| ---- | ---- | ------ |
| `AI_PORT` | `3100` | 监听端口（`127.0.0.1` ⇒ 不变） |
| `AI_HOST` | `127.0.0.1` | 监听地址（⛔ `0.0.0.0` / `::` **直接抛错**） |
| `AI_DSH_HOME` | `D:/dsh-ai-home` | **本模块自己的** dsh home（⛔ 不许指向 `~/.dsh` 或派活链路的 home） |
| `AI_LLM_API_KEY` | —— | 模型 key（**只从环境变量读**） |
| `AI_LLM_BASE_URL` | —— | OpenAI 兼容网关的根地址 |
| `AI_LLM_API_KEY_ENV` / `AI_LLM_BASE_URL_ENV` | 上面的名字 | 换环境变量名用 |
| `AI_MODEL` | `deepseek-v4-flash` | 模型 id |
| `AI_PROVIDER` | `ppu` | provider 路由名（= 补丁里的那个） |
| `AI_PROFILE` | `sdk` | dsh profile 名 |
| `AI_DSH_BIN` | 本包 / 全局安装的 dsh | dsh 二进制（`lib/bin.js`） |

---

## 2. HTTP 契约

| 方法 | 路径 | 请求 | 响应 |
| ---- | ---- | ---- | ---- |
| `GET` | `/health` | —— | `{ ok: true, dshVersion, model, provider }` |
| `POST` | `/chat` | `{ "message": "一句话" }` | `{ ok: true, reply, model, provider, durationMs }` |

- `POST /chat` ⇒ **真调模型**（dsh 子进程 ⇒ OpenAI 兼容网关）⇒ 返回**模型真实回复**（**不是 mock**）。
- 第一版**整段返回**（⛔ 不做 SSE / 不做逐字流式）· ⛔ 不做会话历史持久化。
- 缺 `message` / 非法 JSON ⇒ `400`；模型调用失败 ⇒ `502`（错误文本可读）。

### ⭐ 本版**没有鉴权**（**有意为之**，不是遗漏）

`/chat` 与 `/health` **都不做令牌校验** ⇒ 本机任何进程都能调它 ⇒
**唯一的门是「只绑回环 + 前端代理」**：

- ⛔ **不许监听 `0.0.0.0` / `::`**（`config.mjs` 的 `FORBIDDEN_HOSTS` **直接抛错** ⇒ 绑到非回环地址就起不来）；
- 前端**必须经 `/ai-api/` 代理**打这个服务（浏览器**不能**直连 `127.0.0.1:3100`）；
- 等它不再只经前端代理（独立部署 / 上公网）时 ⇒ **另开一条**补鉴权（共享令牌或沿用 AiAdmin 登录态）。

---

## 3. dsh 自举（幂等 · 失败可读）

`src/bootstrap.mjs` 的 `ensureProfile()`：

1. **建 profile** —— `<DSH_HOME>/profiles/<profile>` 不存在 ⇒ `dsh --profile <name> --dump-config`（用 dsh 自带的 `sdk` 模板）⇒ 失败 ⇒ **可读错误**（带 dsh 的输出）。
2. **装 provider 适配包** —— profile 是**独立 pnpm 工程** ⇒ `@deepseek-ai/dsh-llm-pi-ai` 必须先 `pnpm add` 进 profile，loader 才认得它 ⇒ **否则静默不加载** ⇒ 已在且版本精确 ⇒ **跳过**（幂等）。
3. **校验可解析** —— 装完**必须**能解析到该包 ⇒ 解析不到 ⇒ **可读错误**（点名「静默不加载」）。
4. **注入模型路由** —— 路由在**仓里的 YAML**（`profiles/provider.patch.yml`）⇒ 以 `--patch` 交给 dsh。

**幂等**：目录在就不建 profile；依赖表里版本对上了就不 `pnpm add` ⇒ **第二次启动零动作**。

### 两个 dsh 的坑（实测）

| 坑 | 症状 | 本仓的处理 |
| -- | ---- | ---------- |
| ① 插件静默不加载 | 插件没进 profile ⇒ loader 解析不到 ⇒ **不报错**、工具/路由凭空消失 | 自举第 ② 步 `pnpm add` + 第 ③ 步**校验可解析**（失败 ⇒ 可读错误） |
| ② patch 语法 | 写 `- id: 新名字` ⇒ loader 拒：`patch: entry "xxx" not found` | **改已有条目**用 `- id: llm-pi-ai`；**没有该条目**时用 `- insert: [ { id, name, config } ]` ⇒ 自举时 `--dump-config` **探测**后自动选（`profiles/provider.patch.yml` / `profiles/provider.insert.patch.yml`） |

### 另一个 Windows 上的坑

- `pnpm` 是 `.cmd` ⇒ 只能经 shell 起；⛔ **node 不能经 shell**（`C:\Program Files\...` 会被 cmd 的空格拆开 ⇒ `'C:\Program' 不是内部或外部命令`）⇒ `bootstrap.mjs` 的执行器**只给 pnpm 开 shell**。
- pnpm 11 的 `ERR_PNPM_IGNORED_BUILDS` 会让 `pnpm add` **非零退出** ⇒ profile 的 `pnpm-workspace.yaml` 里显式 `allowBuilds: … false`。

---

## 4. provider 路由（声明式 ⇒ 可评审）

`profiles/provider.patch.yml`：

```yaml
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      ppu:
        apiKeyEnv: AI_LLM_API_KEY          # ⛔ 不写死 key
        baseURL: !!js process.env.AI_LLM_BASE_URL
        api: openai-completions
        models:
          - id: deepseek-v4-flash
            contextWindow: 131072
            maxTokens: 8192
```

---

## 5. 凭据（⛔ 不入库）

- **只走环境变量** ⇒ 仓里**没有任何 key 字面量**（守卫：`scripts/e2e/ai-no-secrets.static.cjs`）。
- 开发期取 key ⇒ `scripts/dev-route.mjs` **运行时**读 pi 的 `~/.pi/agent/models.json` 的 provider `ppu`
  ⇒ 塞进**子进程的环境变量** ⇒ **不落盘、不进命令行、不进进程列表**。
- ⛔ **不采用**「复用 `~/.dsh/openai-gateway/` 里现成的 provider profile」⇒ 那是主人的 dsh home ⇒ **只读也算碰**。

---

## 6. 纪律（硬约束）

| 纪律 | 怎么保证 |
| ---- | -------- |
| **只监听 `127.0.0.1`** | `config.mjs` 的 `FORBIDDEN_HOSTS` ⇒ `0.0.0.0` / `::` **直接抛错** |
| **端口** | 默认 `3100`（`AI_PORT` 可配）⇒ 禁占 `8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514` ⇒ **直接抛错** |
| **`DSH_HOME` 显式** | 默认 `D:/dsh-ai-home` ⇒ 目标是 `~/.dsh` 或 `<repo>/.scratch/dispatch/dsh-home` ⇒ **直接抛错** |
| **磁盘** | npm cache `D:/npm-cache` · pnpm store `D:/pnpm-store` · `ai/node_modules` 是**实体目录**（不做 junction） |
| **不碰别人的 dsh home** | 验收脚本**前后各快照一次** `~/.dsh` 与 dispatch home ⇒ **必须零变化** |

---

## 7. 怎么验

```bash
# 单测
node --test ai/test/

# 端到端（⭐ 真调模型 · 要凭据）
node scripts/e2e/ai-chat-service.cjs

# 守卫（版本锁 / 凭据不入库）
node scripts/e2e/ai-versions-lock.static.cjs
node scripts/e2e/ai-no-secrets.static.cjs
```

---

## 8. 版本锁

`dsh-versions.lock.json` 是**唯一**出处（全部**精确版本**，不带 `^` / `~`）：

| 包 | 版本 |
| -- | ---- |
| `@deepseek-ai/dsh` | `0.2.2-rc.5` |
| `@deepseek-ai/dsh-sdk-client` | `0.2.2-rc.5` |
| `@deepseek-ai/dsh-llm-pi-ai` | `0.2.2-rc.5` |

升级 = **单独一条 issue**（不顺手升）⇒ 改它要同步改本 README 的版本表 + `package.json`。

---

## 9. 不做（issue #483 的「不做」栏）

SSE / 逐字流式 · 会话历史持久化 · 工具 / MCP / 审批 · 命令层 · 智能体 / 技能 / MCP 管理面 · 多模型切换 ·
⛔ 不碰 `scripts/agent/` · ⛔ 不共用派活链路的 dsh profile · ⛔ 不动 `~/.dsh` · ⛔ 不改 `docker/`。
