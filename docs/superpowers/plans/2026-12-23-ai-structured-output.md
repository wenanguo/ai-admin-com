# `ai/` 结构化输出能力 实现计划（issue #521）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 `ai/` 服务加 `POST /chat/structured`（按 schema 出结构化 JSON + 服务端校验 + 可读中文错误），并让 schema 定义在本仓**只有一处**（`ai/src/schemas/`）。

**Architecture:** 新增 `ai/src/schemas/`（校验器 + 登记表 + 每能力一个 schema + 错误码）与 `ai/src/structured.mjs`（提示词 → 剥围栏 → 解析 → 校验 → 有限重试）；`ai/src/server.mjs` 新增一条路由（既有 `/chat` 与 `/health` 零改动）。

**Tech Stack:** Node ≥ 24.9 · ESM `.mjs` · `node --test` · 运行时零新依赖（ajv 只在 devDependencies 做交叉验证）。

**Spec:** `docs/superpowers/specs/2026-12-23-ai-structured-output-design.md`

## Global Constraints

- ⛔ 不改 `frontend/**`（一行都不许动）· ⛔ 不改 `docs/pm/log.md` · ⛔ 不碰后端仓 `D:/project/AiAdmin`。
- ⛔ 不删既有测试（`ai/test/*.test.mjs` 一个都不许动，只许新增文件）。
- ⛔ `ai/` 的 `dependencies` **不变**（只有 `@deepseek-ai/dsh-llm-pi-ai` 与 `@deepseek-ai/dsh-sdk-client`）⇒ ajv 只进 `devDependencies`。
- ⛔ 运行时（`ai/src/**`）**零** import ajv。
- ⛔ 不做会话持久化（不落库）· 不做模型切换（固定 `deepseek-v4-flash`）· 不做 SSE。
- 端口默认 `3100`（`AI_PORT` 可配）⇒ 禁占 `8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514`。
- `AI_DSH_HOME` 默认 `D:/dsh-ai-home` ⇒ 不许指向 `~/.dsh` 或 `<repo>/.scratch/dispatch/dsh-home`。

## Review Focus

- 模型输出带 ` ```json ` 语言标记围栏 ⇒ 必须能剥（issue 验收隐含）——由 Task 3 的围栏用例覆盖。
- 模型输出**完全不是 JSON** ⇒ 必须算「不合规」而不是崩溃 ——由 Task 3 覆盖。
- 重试时把**校验错误信息**带回提示词 ⇒ 模型才有机会改对 ——由 Task 3 覆盖（断言第二次尝试的 prompt 含错误文本）。
- schema 传了**未登记的 id** ⇒ `404`（不是 `422`）——由 Task 4 覆盖。
- 内联 schema 传了个**乱七八糟的对象** ⇒ `400`（不是 `422`）——由 Task 4 覆盖。
- `additionalProperties: false` 时模型多给一个字段 ⇒ 必须被拒 ——由 Task 2 覆盖。

---

### Task 1: schema 登记表 + `tasks` schema + 错误码常量

**Files:**
- Create: `ai/src/schemas/registry.mjs`
- Create: `ai/src/schemas/tasks.mjs`
- Create: `ai/src/schemas/errors.mjs`
- Test: `ai/test/schemas-tasks.test.mjs`

**Interfaces:**
- Produces:
  - `registry.mjs`：`export const SCHEMA_REGISTRY`（`id → { schema, capability, issue }`）· `export function getSchema(id)`（未登记 ⇒ `undefined`）· `export function listSchemaIds()`。
  - `tasks.mjs`：`export const TASKS_SCHEMA`（JSON Schema 对象）· `export const TASKS_SCHEMA_ID = 'tasks'`。
  - `errors.mjs`：`export const ERROR_CODES`（对象）· `export function errorText(code)`（可读中文）。

- [ ] **Step 1: 写失败测试** `ai/test/schemas-tasks.test.mjs`
  - `getSchema('tasks')` 返回 schema；`getSchema('nope')` 返回 `undefined`。
  - `listSchemaIds()` 含 `tasks`。
  - 登记项带 `capability` 与 `issue` 字段（前端不许猜 ⇒ 必须能查到哪个能力用哪个 id）。
  - `TASKS_SCHEMA.properties.tasks.items.properties` 含 `title / description / type / priority / estimate_hours / labels / assignee_hint / dependencies`。
  - `TASKS_SCHEMA.properties.tasks.items.required` 含 `title` 与 `description`。
  - `TASKS_SCHEMA.properties.tasks.items.additionalProperties === false`。
  - `ERROR_CODES` 含五个码：`bad_request / schema_not_found / invalid_output / llm_unavailable / timeout`；每个码的 `errorText(code)` 是**非空中文**。
- [ ] **Step 2: 跑测试 ⇒ 红**（`node --test ai/test/schemas-tasks.test.mjs` ⇒ 模块不存在）
- [ ] **Step 3: 实现** 三个文件（`registry.mjs` 登记 `tasks` ⇒ capability `拆任务（NL 建/拆任务）` · issue `#522`；`tasks.mjs` 按 PRD §7.1 字段；`errors.mjs` 五个码 + 中文文案）。
- [ ] **Step 4: 跑测试 ⇒ 绿**
- [ ] **Step 5: 提交** `git add` 三个源文件 + 一个测试文件 ⇒ `git commit -m "feat(ai): schema 登记表 + tasks schema + 错误码常量 (#521)"`

### Task 2: 自研校验器（JSON Schema 子集）+ ajv 交叉验证

**Files:**
- Create: `ai/src/schemas/validate.mjs`
- Test: `ai/test/schemas-validate.test.mjs`

**Interfaces:**
- Produces: `export function validateAgainstSchema(value, schema)` ⇒ `{ ok: true }` 或 `{ ok: false, errors: string[] }`；错误文案含**字段路径**（如 `tasks[0].estimate_hours 期望 number，实际是 string`）。

- [ ] **Step 1: 写失败测试** `ai/test/schemas-validate.test.mjs`
  - 正例：合规对象 ⇒ `ok === true`。
  - 反例：缺字段 / 类型错 / 多余字段（`additionalProperties:false`）/ 枚举越界 / 嵌套 items / nullable。
  - 错误文案断言：含字段路径 `tasks[0].estimate_hours`；含「期望 number」；含「多了字段」。
  - **ajv 交叉验证**：一组测试向量（合规 + 上述 5 类反例 + 嵌套 `items` + `nullable`）⇒ 同时喂自研校验器与 `ajv`（`import Ajv from 'ajv'`）⇒ 断言两者**判定一致**（ok 一致；反例时 ajv 的 `errors` 存在性与自研的 `errors.length > 0` 一致）。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现** `validate.mjs`：递归校验 `type` / `required` / `properties` / `additionalProperties:false` / `items` / `enum` / `minimum` / `maximum` / `nullable`。
- [ ] **Step 4: 跑测试 ⇒ 绿**
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(ai): 自研 JSON Schema 子集校验器 + ajv 交叉验证 (#521)"`

### Task 3: 结构化输出那一层（提示词 → 剥围栏 → 解析 → 校验 → 重试）

**Files:**
- Create: `ai/src/structured.mjs`
- Test: `ai/test/structured.test.mjs`

**Interfaces:**
- Produces: `export function createStructured(options)` ⇒ 返回
  `async (message, schema) => { data, model, provider, durationMs }`。
  `options`：`{ config, chat, maxRetries?, timeoutMs?, now? }`；`chat(message)` ⇒ `{ reply, model, provider, durationMs }`（可注入 ⇒ 单测不碰真模型）。
  失败 ⇒ 抛 `StructuredError`（带 `code` 与可读 `message`）。

- [ ] **Step 1: 写失败测试** `ai/test/structured.test.mjs`
  - 合法输出 ⇒ 返回 `data`（等于模型给的对象）。
  - 输出带 ` ```json ` 围栏 ⇒ 剥掉后解析成功（**语言标记**也要能剥）。
  - 输出带裸 ` ``` ` 围栏 ⇒ 剥掉后解析成功。
  - 输出**完全不是 JSON** ⇒ 抛错 `code === 'invalid_output'`。
  - 第一次不合规、第二次合规 ⇒ 成功 ⇒ 且**第二次的 prompt 含第一次的校验错误文本**。
  - 一直不合规 ⇒ 重试次数 = `maxRetries + 1`（默认 3 次）⇒ 抛 `invalid_output`。
  - `chat` 抛错 ⇒ 抛 `code === 'llm_unavailable'`。
  - `chat` 超过 `timeoutMs` ⇒ 抛 `code === 'timeout'`。
  - `maxRetries: 0` ⇒ 只调 1 次。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现** `structured.mjs`：
  - `buildPrompt(message, schema, feedback?)` ⇒ 把 schema JSON 拼进提示词 + 「只回一个 JSON 对象」+（重试时）上次的错误信息；
  - `stripFences(text)` ⇒ 支持 ` ```json ` / ` ``` ` / 裸文本；
  - `parseJson(text)` ⇒ 剥围栏后 `JSON.parse`（失败 ⇒ 抛不合规）；
  - 超时 ⇒ 用 `Promise.race` + 定时器实现（默认 `60000`ms ⇒ `AI_STRUCTURED_TIMEOUT_MS` 可配 ⇒ `config.mjs` 读它）。
- [ ] **Step 4: 跑测试 ⇒ 绿**
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(ai): 结构化输出（提示词约束 + 剥围栏 + 校验 + 有限重试） (#521)"`

### Task 4: HTTP 端点 `POST /chat/structured`（契约 + 四类可读错误）

**Files:**
- Modify: `ai/src/server.mjs`（**只加**一条路由 ⇒ `/chat` 与 `/health` 零改动）
- Modify: `ai/src/start.mjs`（装配 `structured` ⇒ 传进 `createServer`）
- Modify: `ai/src/config.mjs`（加 `structuredMaxRetries` / `structuredTimeoutMs` 两个 env）
- Test: `ai/test/server-structured.test.mjs`

**Interfaces:**
- Consumes: Task 1 的 `getSchema` / Task 3 的 `createStructured`。
- Produces: `POST /chat/structured` ⇒ `{ ok:true, data, model, provider, durationMs }` / `{ ok:false, error, code }`。

- [ ] **Step 1: 写失败测试** `ai/test/server-structured.test.mjs`
  - 成功 ⇒ `200` + `ok:true` + `data` + `model` + `provider` + `durationMs`。
  - 缺 `message` ⇒ `400` + `code=bad_request` + 中文 `error`。
  - 缺 `schema` ⇒ `400` + `code=bad_request`。
  - `schema` 是数字 ⇒ `400` + `code=bad_request`。
  - 请求体不是合法 JSON ⇒ `400` + `code=bad_request`。
  - `schema` 传未登记的 id（`'nope'`）⇒ `404` + `code=schema_not_found`。
  - 内联 schema 不合法（`{ type: 'nonsense' }`）⇒ `400` + `code=bad_request`。
  - 模型不可用 ⇒ `502` + `code=llm_unavailable`。
  - 超时 ⇒ `504` + `code=timeout`。
  - 输出不合规且重试用尽 ⇒ `422` + `code=invalid_output` ⇒ **响应体里没有 `data`**。
  - 既有端点没坏：`GET /health` 仍 200 且四字段齐全；`POST /chat` 仍按原契约返回 `reply`。
  - 未知路径 ⇒ 404（既有行为不变）。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现**：`server.mjs` 加路由（错误 ⇒ 按 `StructuredError.code` 映射 HTTP 状态；非法请求体 ⇒ 400 `bad_request`；未登记 id ⇒ 404）；`config.mjs` 加 `AI_STRUCTURED_MAX_RETRIES`（默认 2）/ `AI_STRUCTURED_TIMEOUT_MS`（默认 60000）；`start.mjs` 装配。
- [ ] **Step 4: 跑测试 ⇒ 绿**（并跑全量 `npm run test:ai` ⇒ 既有测试一条不许红）
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(ai): POST /chat/structured 端点 + 四类可读错误 (#521)"`

### Task 5: 静态守卫（schema 唯一出处 + 运行时零 ajv）

**Files:**
- Create: `scripts/e2e/ai-structured-schema.static.cjs`

**Interfaces:**
- 独立跑：`node scripts/e2e/ai-structured-schema.static.cjs` ⇒ 退出码 0/1；被 `npm run e2e:static` 自动收编。

- [ ] **Step 1: 写守卫脚本**（先写断言，脚本本身即测试）：
  - 断言 1：schema 特征字段名（`assignee_hint` / `estimate_hours`）只出现在 `ai/src/schemas/`（排除 `docs/**` 与守卫脚本自身）⇒ 别处出现 ⇒ 红。
  - 断言 2：`ai/src/schemas/registry.mjs` 存在 ⇒ 且 `ai/src/schemas/` 下每个 schema 文件都已在登记表里（不登记 = 红）⇒ 反向验：临时加一个未登记的 `ai/src/schemas/xxx.mjs` ⇒ 必须红。
  - 断言 3：`ai/src/**` 与 `ai/test/**` 不许 import `ajv`（运行时零依赖）。
  - 断言 4：`ai/src/schemas/` 外不许有第二份 schema 定义（断言 1 的面）。
- [ ] **Step 2: 跑 ⇒ 绿**（`node scripts/e2e/ai-structured-schema.static.cjs`）
- [ ] **Step 3: ⭐ 反向验**（实跑证据写进 note）：
  - 在 `ai/src/structured.mjs` 之外的地方（例如 `ai/src/tmp-duplicate.mjs`）复制一份含 `assignee_hint` 的 schema ⇒ 跑守卫 ⇒ **必须红** ⇒ 记录输出 ⇒ 删掉临时文件 ⇒ 再跑 ⇒ **必须绿**。
  - 加一个未登记的 `ai/src/schemas/unregistered.mjs` ⇒ 跑守卫 ⇒ **必须红** ⇒ 记录 ⇒ 删掉 ⇒ 再跑 ⇒ **绿**。
- [ ] **Step 4: 提交** ⇒ `git commit -m "test(e2e): 结构化输出静态守卫（schema 唯一出处 + 运行时零 ajv） (#521)"`

### Task 6: 真模型验收脚本（结构化输出 + 快照纪律 + 不落库实测）

**Files:**
- Create: `scripts/e2e/ai-structured-service.cjs`

**Interfaces:**
- 跑：`node scripts/e2e/ai-structured-service.cjs`（端口 `AI_PORT` 可配 · 默认 3100）。

- [ ] **Step 1: 写脚本**（沿用 `ai-chat-service.cjs` 的约定：凭据读取（`AI_LLM_API_KEY` / pi 的 `~/.pi/agent/models.json` provider `ppu`）· 端口纪律 · 前后快照 `~/.dsh` 与 `<repo>/.scratch/dispatch/dsh-home` ⇒ 零变化）：
  - 起 `ai/src/start.mjs` ⇒ 等 `/health`。
  - `POST /chat/structured`（`schema: "tasks"` + 一句「拆任务」的话）⇒ 断言 `ok:true` ⇒ `data.tasks` 是数组 ⇒ 每项有 `title` ⇒ 用自研校验器再校验一次 `data`（真模型输出 ⇒ 真断言）。
  - ⭐ **不落库实测**：跑前/跑后各快照一次 `AI_DSH_HOME`（默认 `D:/dsh-ai-home`）与工作区文件清单 ⇒ **如实打印差异**（哪些是 dsh 自己写的、哪些是我们写的）⇒ **只报告、不做假断言**。
- [ ] **Step 2: 跑 ⇒ 绿**（需真凭据 ⇒ `AI_LLM_API_KEY` / `AI_LLM_BASE_URL` 或 pi 的 models.json）
- [ ] **Step 3: 提交** ⇒ `git commit -m "test(e2e): 真模型结构化输出验收（+ 快照纪律 + 不落库实测） (#521)"`

### Task 7: 文档（README + note + INDEX）

**Files:**
- Modify: `ai/README.md`（新契约 · 前端只许传 id · 不落库 · ajv 只 devDependency）
- Create: `docs/notes/v3/2026-12-23-ai-structured-output.md`
- Modify: `docs/notes/INDEX.md`（登记一条；篇数按磁盘实数自数）

- [ ] **Step 1: 写 note**（按 `docs/notes/TEMPLATE.md`）⇒ 必须含：契约表 · schema 唯一出处怎么守 · **dsh 原生支持的核实结论（含文件与行号）** · 重试策略 · 四类错误文案 · 落盘纪律的**实测结论** · **反向验守卫的实跑证据**。
- [ ] **Step 2: 改 README**
- [ ] **Step 3: 改 INDEX**（篇数自数：改完后 `docs/notes/v3/` 与各子目录的实数一致 ⇒ 用命令数一遍）
- [ ] **Step 4: 验证**：`npm run e2e:static` 全绿（含 `notes-links.static.cjs` 校验链接）⇒ `npm run test:ai` 全绿。
- [ ] **Step 5: 提交** ⇒ `git commit -m "docs(notes): ai/ 结构化输出能力交接文档 (#521)"`

### Task 8: 自审 + 提 PR

- [ ] **Step 1: 逐条核验收标准**（对着 issue #521 的 7 条验收标准 ⇒ 每条写出**实际命令与实际输出**）。
- [ ] **Step 2: 跑全量验证**：`npm run test:ai` · `npm run e2e:static` · `node scripts/e2e/ai-structured-service.cjs` ⇒ 贴真实输出。
- [ ] **Step 3: 推分支**：`git push -u origin feat/521-ai-structured-output`
- [ ] **Step 4: 开 PR**（`gh pr create`）⇒ 正文四栏齐全：`## 做了什么`（契约表 · 文件清单 · dsh 核实结论一句话）· `## 怎么验`（可复制命令 + 实际输出摘要）· `Closes #521` · **单独一行** `高风险：无`。
- [ ] **Step 5: 报告协调者**（`orca orchestration send --type worker_done`）⇒ PR 号 · 提交号 · 每条验收标准的实际证据 · 范围外的发现。
