# `ai/` —— AI 服务（issue #483）

> **独立包**：自己的 `package.json` · 自己的 `node_modules` · 自己的 `package-lock.json`
> ⇒ **不依赖 `frontend/node_modules`**。
>
> 干什么：**起一个真的 dsh 运行时**（子进程）⇒ 通过 HTTP **真调模型**完成一次对话。
> 第一版只做**最小契约**：`POST /chat` + `GET /health`；v3.3 起加 `POST /chat/structured`（结构化输出）。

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
| `AI_MODEL` | `deepseek-v4.1-flash` | 模型 id（**必须在 provider 路由的模型清单里** ⇒ 不在 ⇒ 启动即失败 ⇒ 见 §4.1） |
| `AI_PROVIDER` | `ppu` | provider 路由名（= 补丁里的那个） |
| `AI_PROFILE` | `sdk` | dsh profile 名 |
| `AI_DSH_BIN` | 本包 / 全局安装的 dsh | dsh 二进制（`lib/bin.js`） |
| `AI_STRUCTURED_MAX_RETRIES` | `2` | 结构化输出的最多重试次数（`0` ⇒ 不重试） |
| `AI_STRUCTURED_TIMEOUT_MS` | `60000` | 结构化输出里单次模型调用的超时（毫秒） |

---

## 2. HTTP 契约

| 方法 | 路径 | 请求 | 响应 |
| ---- | ---- | ---- | ---- |
| `GET` | `/health` | —— | `{ ok: true, dshVersion, model, provider }` |
| `POST` | `/chat` | `{ "message": "一句话" }` | `{ ok: true, reply, model, provider, durationMs }` |
| `POST` | `/chat/structured` | `{ "message": "一句话", "schema": "tasks" \| <内联 schema> }` | `{ ok: true, data, model, provider, durationMs }` |

- `POST /chat` ⇒ **真调模型**（dsh 子进程 ⇒ OpenAI 兼容网关）⇒ 返回**模型真实回复**（**不是 mock**）。
- 第一版**整段返回**（⛔ 不做 SSE / 不做逐字流式）· ⛔ 不做会话历史持久化。
- 缺 `message` / 非法 JSON ⇒ `400`；模型调用失败 ⇒ `502`（错误文本可读）。

### 2.1 ⭐ `POST /chat/structured`（issue #521 · 结构化输出）

**做什么**：按 **JSON Schema** 出结构化结果 ⇒ **服务端必校验** ⇒ ⛔ **不合规的 JSON 绝不返回给前端**。

请求体：

```jsonc
{ "message": "一句话", "schema": "tasks" }                          // schema 传 id（前端只许这样）
{ "message": "一句话", "schema": { /* 内联 JSON Schema */ } }      // 内联：后端/脚本场景（前端不许用）
```

成功 `200` ⇒ `{ ok: true, data: <符合 schema 的对象>, model, provider, durationMs }`。

失败 ⇒ `{ ok: false, error: "<可读中文>", code: "<机器可读枚举>" }`：

| HTTP | `code` | 什么时候 |
| ---- | ------ | -------- |
| `400` | `bad_request` | 请求体不是合法 JSON / 缺 `message` / 缺 `schema` / `schema` 类型不对 / 内联 schema 不合法 |
| `404` | `schema_not_found` | 传了**未登记**的 schema id |
| `422` | `invalid_output` | 输出不合规且**重试已用尽** |
| `502` | `llm_unavailable` | 模型不可用 |
| `504` | `timeout` | 超时（默认 60s） |

**错误码的唯一出处** ⇒ `ai/src/schemas/errors.mjs`（`ERROR_CODES` + `errorText(code)`）
⇒ **前端按 `code` 分支提示**（⛔ 不是按 HTTP 状态码硬猜）· ⛔ 原始报错 / stack **不进响应体**（只进日志）。

**schema 的唯一出处** ⇒ `ai/src/schemas/`：

| 文件 | 干什么 |
| ---- | ------ |
| `tasks.mjs` | 能力 schema：**NL 建/拆任务**（PRD §7.1 的 `tasks[]`）· 归属 #522 |
| `registry.mjs` | **唯一登记表**（id → `{ schema, capability, issue }`）⇒ 每个 id 写清对应哪个能力 ⇒ **前端不许猜** |
| `validate.mjs` | 自研 JSON Schema **子集**校验器（运行时零依赖） |
| `errors.mjs` | 错误码 + 可读中文文案 |

⚠️ **前端只许传 schema id**（⛔ 不许自己另写一份 schema ⇒ 那是第二份事实源 ⇒ 会漂）
⇒ 守卫 `scripts/e2e/ai-structured-schema.static.cjs` 盯着（特征字段全仓扫描 + 登记表完备 + 运行时零 ajv）。

**怎么拿到的**（已核实：dsh 在我们这条调用链上**没有**原生 JSON schema 约束输出的出口 ⇒ 见
`docs/notes/v3/2026-12-23-ai-structured-output.md` §3）：**提示词约束 → 剥围栏（认 ` ```json ` 语言标记）→
解析 → 自研校验器校验 → 不过则带错误信息重试**（默认重试 2 次 ⇒ `AI_STRUCTURED_MAX_RETRIES` 可配）
⇒ 仍不过 ⇒ `422`。

⚠️ **不落库**：本层**不写任何会话/历史到磁盘**（v3.3 明确不做会话持久化 ⇒ 排 v3.4）。
⚠️ **ajv 只在 `devDependencies`**（锁 `8.20.0`）⇒ 用来做**开发期交叉验证**（测试向量固化在
`ai/test/fixtures/json-schema-vectors.json`）⇒ ⛔ **运行时任何文件都不许 import ajv**（守卫盯着）。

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
          - id: deepseek-v4.1-flash        # ← 缺省用的那个（AI_MODEL）
            contextWindow: 131072
            maxTokens: 8192
          - id: glm-5.2
            contextWindow: 131072
            maxTokens: 8192
          # …（清单见文件）
```

### 4.1 ⭐ 模型清单与切换

**模型清单的唯一出处 = 补丁 YAML 的 `models:` 段**（`provider.patch.yml`
⇒ 声明式 ⇒ 可评审；`provider.insert.patch.yml` 是兜底变体 ⇒ **两份必须逐条一致** ⇒ 单测钉住）。

| 想做什么 | 怎么做 |
| -------- | ------ |
| **切模型** | `AI_MODEL=<清单里的 id>`（例：`AI_MODEL=glm-5.2`）⇒ **不用改代码、不用改文件** |
| **加一个网关上刚出现的模型** | 在**两份**补丁的 `models:` 里各加一条 `- id: <id>`（⛔ 不许只加一份 ⇒ 单测会红） |
| **用清单外的模型** | ⛔ **启动即失败**（可读错误 + 列出清单）⇒ 见下 |

为什么「启动即失败」：pi-ai **只认清单里声明过的模型** ⇒ 选一个没声明的 ⇒ 它在**模型调用时**
抛 `provider "ppu" has no configured model "xxx"`（要等几秒、且长得像「模型不回答」）⇒ 难定位。
⇒ 现在 `ai/src/models.mjs` 在**启动时**解析清单并校验 `AI_MODEL` ⇒ 不在 ⇒ **直接拒启动**：

```
AI_MODEL="no-such-model" 不在 provider 路由的模型清单里（清单：deepseek-v4.1-flash / glm-5.2 / …）
修法：① 换 AI_MODEL=<清单里的某一个>；② 在 …\provider.patch.yml 的 models: 里加一条（id: no-such-model）
```

⚠️ `contextWindow` / `maxTokens` 是**我们声明的预算上限**（用于 token 预算），**不是厂商标称值**。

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
node --test ai/test/*.test.mjs      # ⚠️ 给文件 glob，不给目录（Node 24 不认目录）

# 端到端（⭐ 真调模型 · 要凭据）
node scripts/e2e/ai-chat-service.cjs
node scripts/e2e/ai-structured-service.cjs

# 守卫（版本锁 / 凭据不入库 / 结构化输出 schema 唯一出处）
node scripts/e2e/ai-versions-lock.static.cjs
node scripts/e2e/ai-no-secrets.static.cjs
node scripts/e2e/ai-structured-schema.static.cjs
```

### 7.1 换模型验一把

```bash
# ① 启动日志里会打出「模型清单：…（当前：…）」⇒ 看一眼就知道在用哪个
node ai/scripts/dev-route.mjs

# ② 切一个清单里的另一个模型
AI_MODEL=glm-5.2 node ai/scripts/dev-route.mjs

# ③ 选一个清单外的模型 ⇒ 启动就拒（不等模型调用时才炸）
AI_MODEL=no-such-model node ai/scripts/dev-route.mjs
# ⇒ AI_MODEL="no-such-model" 不在 provider 路由的模型清单里（清单：…）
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

SSE / 逐字流式 · 会话历史持久化 · 工具 / MCP / 审批 · 命令层 · 智能体 / 技能 / MCP 管理面 ·
⛔ 不碰 `scripts/agent/` · ⛔ 不共用派活链路的 dsh profile · ⛔ 不动 `~/.dsh` · ⛔ 不改 `docker/`。

⚠️ **「多模型切换」的现状**（issue #627 之后）：**启动期**切（`AI_MODEL=<清单里的 id>` ⇒ §4.1）
⇒ 但**运行期**切（接口/UI 里改当前会话的模型）**仍不做** ⇒ 且**不做会话持久化** ⇒
⇒ 「刷新即清空 + 重选模型」是当前口径。
