# `ai/` 结构化输出能力 —— 设计（issue #521）

> 规模：**中**（一个新端点 + 一个校验器 + 一套 schema 目录）⇒ 短设计。
> 需求与口径来源：issue #521 正文 + 开发侧口径 + 需求人员 2026-12-23 的裁定（schema 传 id / 校验器自研 / ajv 交叉验证）。

## 1. 目标与非目标

**目标**：给 `ai/` 服务加一个「按 schema 出结构化结果」的能力 ⇒
`POST /chat/structured` ⇒ 传 `{ message, schema }` ⇒ 拿回**符合 schema** 的 `data`。

**非目标（issue #521 的「不做」栏 ⛔ 一条都不碰）**：

- ⛔ 不做会话持久化（v3.4）⇒ **不落库**（我们这一层不写任何会话/历史到磁盘）；
- ⛔ 不做模型切换（v3.4）⇒ 固定 `deepseek-v4-flash`；
- ⛔ 不做 SSE / 流式（第一版整段返回）；
- ⛔ 不改前端（`frontend/**` 一行不动）⇒ 前端只许传 **schema id**；
- ⛔ 不碰后端仓；
- ⛔ 不引入新的**运行时**依赖（`ai/` 的 `dependencies` 仍只有 `@deepseek-ai/dsh-llm-pi-ai` 与 `@deepseek-ai/dsh-sdk-client`）。

## 2. 现状（已核实）

| 事实 | 位置 |
| ---- | ---- |
| HTTP 契约只有 `GET /health` + `POST /chat` | `ai/src/server.mjs` |
| `/chat` 只回自由文本（`reply` = dsh 的 `finalResponse` 原文） | `ai/src/chat.mjs` |
| 凭据只走环境变量 | `ai/src/credentials.mjs` |
| 只绑回环 + 端口纪律 + `DSH_HOME` 纪律 | `ai/src/config.mjs` |

## 3.  Approaches（考虑过的三条路）

| 方案 | 做法 | 评价 |
| ---- | ---- | ---- |
| **甲** ⭐ 提示词约束 + 服务端校验 + 有限重试 | 把 schema 写进提示词 ⇒ 解析模型输出（剥围栏）⇒ 自研校验器校验 ⇒ 不过带错误信息重试 ⇒ 仍不过 `422` | **选它**：不依赖任何新依赖；服务端校验**永远**在（不信提示词）；dsh 侧没有可用的原生出口（见 §4） |
| 乙 | 用 dsh / pi-ai 原生的 JSON schema 约束输出 | **不可用**：核实结论见 §4 ⇒ SDK client 的 `run()` 没有 responseFormat 出口；pi-ai 的 `constrainedSampling` 只作用于**工具调用参数**，且我们这条链路是「发一段文本 ⇒ 拿 finalResponse」 |
| 丙 | 在 `ai/` 里直接用 ajv 做运行时校验 | **不许**（依据：需求人员在 issue #521 上的两条裁定评论「PM 口径裁定」与「ajv 补充裁定」+ issue 边界）：运行时零依赖 ⇒ 校验器自研；ajv 只进 `devDependencies` 做**开发期交叉验证** |
| 丁 | 把**工具调用**当结构化输出的通道（profile 侧挂一个「参数就是我们的 schema」的工具 ⇒ 从 `RunResult.events` 里读工具调用参数） | **技术上可行**（`dsh-tools` 的工具参数就是 JSON Schema；事件流里读得到 `ToolHistory`；pi-ai 还有 `Tool.constrainedSampling`）⇒ 但要**在 profile 里挂工具插件** + **从事件流解析工具调用** ⇒ 链路更绕 ⇒ 主人这轮定的路线是「最简单」⇒ ⇒ **只记进文档，不改实现** ⇒ 留给将来「agent 调工具去写 PM 数据」那条路（别让它以后被重新发明一遍） |

## 4. ⭐ dsh 是否原生支持 JSON schema —— 核实结论（含文件与行号）

> 结论（2026-12-23 实查 `ai/node_modules/`）：**我们这条调用链上，dsh 没有任何「按 JSON schema 约束助手文本输出」的出口** ⇒ 走方案甲。

| 查了什么 | 结果 |
| -------- | ---- |
| `ai/node_modules/@deepseek-ai/dsh-sdk-client/lib/types/api.d.ts:69` | `run(input: string \| SdkPromptContentBlock[], options?: RunOptions)` ⇒ **入参只有文本/内容块**，没有 schema / responseFormat 参数 |
| `ai/node_modules/@deepseek-ai/dsh-sdk-client/lib/types/types.d.ts:55-68` | `DeepSeekHarnessOptions` 只有 `cwd / provider / model / reasoningEffort / maxTokens / approvalRequests` ⇒ **没有结构化输出开关** |
| `ai/node_modules/@deepseek-ai/dsh-sdk-client/lib/types/types.d.ts:69-83` | `RunResult` 只有 `sessionId / finalResponse / finishReason / events / notifications` ⇒ 拿到的仍是**纯文本** |
| `ai/node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/**` | grep `responseFormat` / `json_schema` / `response_format` / `structuredOutput` ⇒ **零命中** |
| `ai/node_modules/@earendil-works/pi-ai/dist/types.d.ts:558-573` | 有 `ConstrainedSamplingConfig { type: "json_schema" }` ⇒ 但它挂在 **`Tool`（工具定义）** 上 ⇒ 约束的是**工具调用参数**，不是助手最终文本；且 `DeepSeekHarness` 不暴露 tools ⇒ **这条路用不起来** |
| `ai/node_modules/@deepseek-ai/dsh-tools/lib/types/schema.js:297-304` | `output.schema` ⇒ 是**工具返回值**的校验 schema ⇒ 同理不是模型文本输出约束；且 `dsh-tools` 不是 `ai/` 的依赖 ⇒ 不许 import |

⇒ **决定**：提示词约束 + 服务端校验 + 有限重试（§6）。⚠️ 无论走哪条路，**服务端校验都必须存在**（不能只信提示词）。

## 5. HTTP 契约（新增端点；既有 `/chat` 与 `/health` 一字不改）

### 5.1 `POST /chat/structured`

请求体：

```jsonc
{ "message": "一句话", "schema": "tasks" }        // schema 传 id（前端只许这样）
{ "message": "一句话", "schema": { /* 内联 JSON Schema */ } }  // 内联：后端/脚本场景（前端不许用）
```

成功 `200`：

```jsonc
{ "ok": true, "data": { /* 符合 schema 的对象 */ }, "model": "...", "provider": "...", "durationMs": 1234 }
```

失败（**四类可读中文错误**）：

| HTTP | `code` | 触发 |
| ---- | ------ | ---- |
| `400` | `bad_request` | 请求体不是合法 JSON / 缺 `message` / 缺 `schema` / `schema` 既不是字符串也不是对象 / 内联 schema 本身不是合法 schema |
| `404` | `schema_not_found` | 传了**未登记**的 schema id |
| `422` | `invalid_output` | 输出不合规且**重试已用尽** ⇒ ⛔ 绝不把不合法 JSON 塞给前端 |
| `502` | `llm_unavailable` | 模型不可用（调用抛错 / 拿不到回复） |
| `504` | `timeout` | 超时（默认 60s，可用 env 配） |

失败体统一：`{ "ok": false, "error": "<可读中文>", "code": "<机器可读枚举>" }`
⇒ ⛔ 不许把 stack / 原始报错糊给用户（原始信息只进服务端日志）。

### 5.2 错误码只有一处

`ai/src/schemas/errors.mjs` 导出**唯一**的 `ERROR_CODES`（`bad_request` / `schema_not_found` /
`invalid_output` / `llm_unavailable` / `timeout`）与各码的**中文文案** ⇒
前后端各一份会漂 ⇒ 前端按 `code` 分支提示，不是按 HTTP 状态码硬猜。
（本单不改前端 ⇒ 前端那一份是后续 #522+ 的事。）

## 6. 结构化输出怎么拿

1. **提示词**：把 schema（JSON 字符串）拼进提示词 ⇒ 要求「只回一个 JSON 对象，不要围栏、不要解释」。
2. **解析**：剥围栏（**同时支持 ` ```json ` 语言标记**与裸 ` ``` `）⇒ 剥完 `JSON.parse` ⇒ 失败 ⇒ 算「不合规」。
3. **校验**：自研校验器（§7）⇒ 过 ⇒ 返回 `data`；不过 ⇒ **带错误信息重试**。
4. **重试**：默认**最多重试 2 次**（共 3 次尝试）⇒ `AI_STRUCTURED_MAX_RETRIES` 可配（0 ⇒ 不重试）。
5. **超时**：每次模型调用有超时（默认 `60000`ms ⇒ `AI_STRUCTURED_TIMEOUT_MS` 可配）⇒ 超时 ⇒ `504`。

## 7. 校验器（自研 · 运行时零依赖）

`ai/src/schemas/validate.mjs` —— JSON Schema 的**子集**：

- `type`：`string` / `number` / `integer` / `boolean` / `object` / `array` / `null`；
- `required` · `properties` · `additionalProperties: false` · `items` · `enum` ·
  `minimum` / `maximum` · `nullable`（`nullable: true` ⇒ 该字段可为 `null`）。

失败要说得清**哪里错了**，例如：

```
tasks[0].estimate_hours 期望 number，实际是 string
tasks[0].priority 不在可选值里（实际值："high"，可选：low / medium / high）
tasks[0] 多了字段 "foo"（这个对象不许有额外字段）
```

### 7.1 ajv 交叉验证（只在开发期）

`ajv` 只进 `ai/package.json` 的 **devDependencies** ⇒ ⛔ 运行时任何文件都**不许** import ajv
（守卫 `scripts/e2e/ai-structured-schema.static.cjs` 盯着）。
`ai/test/schemas-validate.test.mjs` 用一组**标准 JSON Schema 测试向量**（合规 / 缺字段 / 类型错 /
多余字段 / 枚举越界 / 嵌套 items / nullable）⇒ **同时喂给自研校验器与 ajv** ⇒ 断言两者判定**一致**。

## 8. schema 的唯一出处（`ai/src/schemas/`）

```
ai/src/schemas/
├── errors.mjs      # 错误码 + 中文文案（唯一一处）
├── validate.mjs    # 校验器（自研）
├── registry.mjs    # 唯一登记表（id → schema）
└── tasks.mjs       # 能力 schema：tasks（PRD §7.1）
```

规则：

- **每种能力一个文件** ⛔ 不搞「通用大 schema」（字段含义不许互相污染 ⇒ 太松的 schema 等于没挡）；
- `registry.mjs` 是**唯一登记表** ⇒ 传字符串 id 时只从这里取；
- 登记表里**每个 id 写清它对应哪个能力**（注明 #522 / #523 / #525 各自用哪个 id ⇒ 前端不许猜）；
- ⛔ 不许把 schema 定义写在 `ai/src/schemas/` 之外（校验器与守卫都在同目录 ⇒ 允许）；
- 本单**不实现** #522–#525 各自的 schema（那是别的单）⇒ 但登记表与目录结构能直接加。

`tasks` schema（PRD §7.1 的 `tasks[]`）：

```
{ tasks: [ { title, description, type, priority, estimate_hours, labels, assignee_hint, dependencies } ] }
```

⇒ 字段：`title`（string·必填）· `description`（string·必填）· `type`（string·必填）·
`priority`（enum）· `estimate_hours`（number·可空）· `labels`（array of string）·
`assignee_hint`（string·可空）· `dependencies`（array of string）。

## 9. 静态守卫（`scripts/e2e/ai-structured-schema.static.cjs`）

1. schema 定义**只**出现在 `ai/src/schemas/`（特征字段名 `assignee_hint` / `estimate_hours` 全仓扫描；
   `docs/**` 与守卫脚本自身除外）；
2. `registry.mjs` 存在 ⇒ 且 `ai/src/schemas/` 下**每个** schema 文件都在登记表里（不登记 = 红）；
3. `ai/src/**` 与 `ai/test/**` **不许** import `ajv`（⛔ 运行时零依赖）；
4. **反向验**：临时在别处复制一份 schema ⇒ 守卫**必须变红** ⇒ 跑完撤掉 ⇒ 「红→撤掉→绿」实跑证据写进 note。

守卫能被 `npm run e2e:static` 自动收编（放进 `scripts/e2e/` ⇒ 聚合脚本按文件名扫 `*.static.cjs`）。

## 10. 真模型验收脚本（`scripts/e2e/ai-structured-service.cjs`）

沿用 `scripts/e2e/ai-chat-service.cjs` 的既有约定（凭据读取方式 / 端口纪律 / 快照纪律 / 日志风格）：

- 端口默认 `3100`（`AI_PORT` 可配 ⇒ 禁占名单由 `ai/src/config.mjs` 统一拒）；
- **前后各快照一次** `~/.dsh` 与 `<repo>/.scratch/dispatch/dsh-home` ⇒ 必须**零变化**；
- 真调一次 `/chat/structured` ⇒ 断言拿到**符合 schema** 的结构化 JSON；
- ⭐ 「不落库」**实测**：跑完把 `AI_DSH_HOME`（默认 `D:/dsh-ai-home`）与工作区的文件清单变化**如实记录**
  （dsh 运行时自己写的 session 日志 vs 我们写的 ⇒ 分清楚 ⇒ **不许写假断言**）。

## 11. 文档

- `ai/README.md`：新契约 + 「前端只许传 id」+ 「不落库」+ ajv 只是 devDependency；
- `docs/notes/v3/2026-12-23-ai-structured-output.md`：按 `docs/notes/TEMPLATE.md`；
- `docs/notes/INDEX.md`：登记一条（篇数按磁盘实数自数）。

## 12. 决策记录

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| 走「提示词约束 + 服务端校验 + 重试」，**不**追 dsh 原生 | §4 核实：SDK client 无 responseFormat 出口；pi-ai 的 `constrainedSampling` 只管工具参数 | 若 dsh 后续支持了 ⇒ 我们会有一段重复的提示词工程（但**校验器**仍必须留 ⇒ 沉没成本可控） |
| 校验器自研，ajv 只做开发期交叉验证 | 运行时零依赖（issue 边界 + 需求人员裁定） | 自研子集覆盖不全 ⇒ 用 ajv 交叉验证把「漏判」钉住 |
| schema 传 id（前端）/ 内联（后端脚本） | 前端不许另写一份 ⇒ 单一事实源 | 后端脚本要自己维护一份内联 ⇒ 登记 id 才是正解 |
| 错误码集中在 `errors.mjs` | 前后端各一份会漂 | 无 |
| 每个能力一个 schema 文件 | 太松的通用 schema 等于没挡 | 字段多了要拆多个文件（但一个能力一个文件 ⇒ 拆得动） |
