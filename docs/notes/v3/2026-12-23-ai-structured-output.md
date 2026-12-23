# `ai/` 结构化输出能力（JSON schema + 校验 + 错误可读）（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #521 · PR （本单）
- **一句话**：给 `ai/` 服务加「按 schema 出结构化结果」的能力 ⇒ `POST /chat/structured` ⇒ **服务端必校验** ⇒ ⛔ 不合规的 JSON **绝不**返回给前端 ⇒ 四类错误各有可读中文 ⇒ schema 定义在本仓**只有一处**。

## 状态

已完成（待合并）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `5d1772d` | schema 登记表 + `tasks` schema + 错误码常量 + 自研校验器（ajv 交叉验证）+ 结构化输出层 + `POST /chat/structured` |
| `968709c` | 静态守卫（schema 唯一出处 · 登记表完备 · 运行时零 ajv） |
| `3fd38fa` | 真模型验收脚本（真调模型 · 不合规被挡住 · 快照纪律 · 不落库实测） |

**下一步（具体到文件与命令）**：

```
① #522–#525：各自往 ai/src/schemas/ 加一个能力 schema ⇒ 登记进 registry.mjs ⇒ 补它自己的正反例单测
② 前端（别的单）：只许传 schema id（⛔ 不许内联）⇒ 按 error.code 分支提示
③ v3.4（后端仓需求）：会话持久化 + 模型切换
```

---

## 一、HTTP 契约

### 1.1 新端点 `POST /chat/structured`

请求体：

```jsonc
{ "message": "一句话", "schema": "tasks" }                          // schema 传 id（前端只许这样）
{ "message": "一句话", "schema": { /* 内联 JSON Schema */ } }      // 内联：后端/脚本场景（前端不许用）
```

成功 `200`：

```jsonc
{ "ok": true, "data": { /* 符合 schema 的对象 */ }, "model": "...", "provider": "...", "durationMs": 1234 }
```

失败（**统一** `{ ok: false, error: "<可读中文>", code: "<机器可读枚举>" }`）：

| HTTP | `code` | 触发 | 中文文案（`ai/src/schemas/errors.mjs` 的唯一出处） |
| ---- | ------ | ---- | -------------------------------------------------- |
| `400` | `bad_request` | 请求体不是合法 JSON / 缺 `message` / 缺 `schema` / `schema` 既不是字符串也不是对象 / 内联 schema 不合法 | 请求不对：请检查请求体（需要 message 与 schema）。 |
| `404` | `schema_not_found` | 传了**未登记**的 schema id | 没有这个 schema：请确认 schema id 已在服务端的登记表里。 |
| `422` | `invalid_output` | 输出不合规且**重试已用尽** | 模型这次没有给出符合要求的结果（已重试仍不合规）⇒ 请稍后再试，或换一种问法。 |
| `502` | `llm_unavailable` | 模型不可用（调用抛错 / 拿不到回复） | 模型暂时不可用（调用失败）⇒ 请稍后再试。 |
| `504` | `timeout` | 超时（默认 60s） | 模型响应超时 ⇒ 请稍后再试，或把问题拆小一点。 |

⛔ **原始报错 / stack 不进响应体** ⇒ 只进服务端日志（`errorText(code)` 是用户唯一看到的东西）。

### 1.2 既有端点**一字未改**

`GET /health` 与 `POST /chat` 的契约**原样**（#483/#484 不受影响）⇒ `ai/test/server-structured.test.mjs`
里有一条用例专门钉住它们没坏。

---

## 二、schema 的唯一出处（怎么守）

```
ai/src/schemas/
├── errors.mjs      # 错误码 + 中文文案（唯一一处）
├── validate.mjs    # 校验器（自研）
├── registry.mjs    # 唯一登记表（id → { schema, capability, issue }）
└── tasks.mjs       # 能力 schema：tasks（PRD §7.1）
```

规矩：

- **每种能力一个文件** ⛔ 不搞「通用大 schema」（字段含义不许互相污染 ⇒ 太松的 schema 等于没挡）；
- `registry.mjs` 是**唯一登记表** ⇒ 传字符串 id 时只从这里取；
- 登记表里**每个 id 写清它对应哪个能力**（`capability` + `issue` ⇒ 前端不许猜）：
  `tasks` ⇒ 「NL 建 / 拆任务（PRD §7.1 的 tasks[]）」· 归属 **#522**；
- ⛔ 不许把 schema 定义写到 `ai/src/schemas/` 之外；
- 本单**不实现** #522–#525 各自的 schema（那是别的单）⇒ 但登记表与目录结构能直接加。

### 2.1 ⭐ 静态守卫（`scripts/e2e/ai-structured-schema.static.cjs`）

被 `npm run e2e:static` 自动收编（放进 `scripts/e2e/` ⇒ 聚合脚本按文件名扫 `*.static.cjs`）。

| # | 断言 |
| - | ---- |
| ① | schema 的特征字段（`assignee_hint` / `estimate_hours`）**只许**出现在允许区（`ai/src/schemas/` · `ai/test/` · `docs/` · `ai/README.md` · 守卫自己）⇒ 别处出现**且带 JSON Schema 形状** ⇒ 红 |
| ② | `registry.mjs` 存在 ⇒ 每个 schema 文件都已登记（**不登记 = 红**）⇒ 登记的每个 id 都有对应文件 + 都有 `capability`/`issue` |
| ③ | `ai/src/**` **不许** import `ajv`（运行时零依赖） |
| ④ | 别处不许有 `*_SCHEMA` 的定义 |

> ⚠️ 断言 ① 为什么还要「**且带 JSON Schema 形状**」：`estimate_hours` 在**既有的**前端 TypeScript 数据模型里早就存在（`frontend/src/services/api/pm/task.ts` 等）⇒ 只扫字段名会误伤一堆既有代码 ⇒ 所以判据是「特征字段 **+** `additionalProperties` / `type: 'object'` 这类 schema 形状」⇒ 复制一份**真的 schema** 才红。

### 2.2 ⭐ 反向验的实跑证据（守卫「有牙」）

```
① 复制一份 schema 到别处（ai/src/tmp-duplicate-schema.mjs）
   ⇒ ✗ schema 的特征字段「assignee_hint」出现在 ai/src/tmp-duplicate-schema.mjs（且带 JSON Schema 形状）…
   ⇒ ✗ schema 的特征字段「estimate_hours」出现在 ai/src/tmp-duplicate-schema.mjs（且带 JSON Schema 形状）…
   ⇒ ✗ ai/src/tmp-duplicate-schema.mjs 里定义了 schema（*_SCHEMA）…
   ✗ 结构化输出守卫失败：3 条   （exit=1）

② 撤掉 ⇒ ✓ 结构化输出守卫通过（schema 唯一出处 · 登记表完备 · 运行时零 ajv）   （exit=0）

③ 加一个未登记的 schema 文件（ai/src/schemas/unregistered.mjs）
   ⇒ ✗ ai/src/schemas/unregistered.mjs 没有登记进 registry.mjs ⇒ 不登记 = 红
   ✗ 结构化输出守卫失败：1 条   （exit=1）
   ⇒ 撤掉 ⇒ ✓ 通过（exit=0）

④ 在运行时文件里 import ajv（ai/src/schemas/errors.mjs 追加一行）
   ⇒ ✗ ai/src/schemas/errors.mjs import 了 ajv ⇒ 运行时零依赖
   ✗ 结构化输出守卫失败：1 条   （exit=1）
   ⇒ 撤掉 ⇒ ✓ 通过（exit=0）
```

---

## 三、⭐ dsh 是否原生支持 JSON schema —— 核实结论（含文件与行号）

> 结论（2026-12-23 实查 `ai/node_modules/`）：**我们这条调用链上，dsh 没有任何「按 JSON schema 约束助手文本输出」的出口** ⇒ 走「提示词约束 + 服务端校验 + 有限重试」。

| 查了什么 | 结果 |
| -------- | ---- |
| `ai/node_modules/@deepseek-ai/dsh-sdk-client/lib/types/api.d.ts:69` | `run(input: string \| SdkPromptContentBlock[], options?: RunOptions)` ⇒ **入参只有文本/内容块**，没有 schema / responseFormat 参数 |
| `ai/node_modules/@deepseek-ai/dsh-sdk-client/lib/types/types.d.ts:55-68` | `DeepSeekHarnessOptions` 只有 `cwd / provider / model / reasoningEffort / maxTokens / approvalRequests` ⇒ **没有结构化输出开关**（父类 `HarnessClientOptions` 也没有 `tools` 出口） |
| `ai/node_modules/@deepseek-ai/dsh-sdk-client/lib/types/types.d.ts:69-83` | `RunResult` 只有 `sessionId / finalResponse / finishReason / events / notifications` ⇒ 拿到的仍是**纯文本** |
| `ai/node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/**` | grep `responseFormat` / `json_schema` / `response_format` / `structuredOutput` ⇒ **零命中** |
| `ai/node_modules/@earendil-works/pi-ai/dist/types.d.ts:558-573` | 有 `ConstrainedSamplingConfig { type: "json_schema" }` ⇒ 但它挂在 **`Tool`（工具定义）** 上 ⇒ 约束的是**工具调用参数**，不是助手最终文本；且 `DeepSeekHarness` 不暴露 tools ⇒ **这条路用不起来** |
| `ai/node_modules/@deepseek-ai/dsh-tools/lib/types/schema.js:297-304` | `output.schema` ⇒ 是**工具返回值**的校验 schema ⇒ 同理不是模型文本输出约束；且 `dsh-tools` 不是 `ai/` 的依赖 ⇒ 不许 import |

### 3.1 考虑过但没选（别让它以后被重新发明一遍）

| 方案 | 做法 | 为什么没选 |
| ---- | ---- | ---- |
| **甲** ⭐ 提示词约束 + 服务端校验 + 有限重试 | schema 拼进提示词 ⇒ 剥围栏 ⇒ 解析 ⇒ 校验 ⇒ 不过带错误重试 | **选它**：零新依赖；服务端校验永远在；dsh 侧没出口（§3） |
| **乙** | 用 dsh / pi-ai 原生的 JSON schema 约束输出 | **不可用**（§3 的逐条核实） |
| **丙** | 在 `ai/` 里直接用 ajv 做**运行时**校验 | **不许** ⇒ 运行时零依赖。⭐ 依据：需求人员在 issue #521 上的两条裁定评论（「PM 口径裁定」与「ajv 补充裁定」）⇒ ajv **只进 `ai/package.json` 的 `devDependencies`**（锁 `8.20.0`）⇒ 运行时任何文件都**不许** import ajv（守卫 ③ 盯着）⇒ ajv 只做**开发期交叉验证**（§4） |
| **丁** | 把**工具调用**当结构化输出的通道 | **技术上可行**（需求人员逐条查过）：① `dsh-tools` 的工具参数本身就是 JSON Schema（`dsh-tools/lib/types/schema.js` 附近：`options.parameters` ⇒ `parameterSchemaSpecToJsonSchema(...)`）⇒ 我们的 schema 可直接当工具参数；② 事件流里读得到工具调用（`dsh-session/lib/types/index.d.ts` 导出 `ToolHistory` / `ToolResultMessage` / `ToolCallRecovery` ⇒ `RunResult.events` 里能拿到）⇒ 不用剥围栏、不用重试碰运气；③ pi-ai 那层还有保险：`Tool.constrainedSampling = { type: "json_schema", strict: "require" }` ⇒ 若 provider 支持 ⇒ schema 由 provider 侧强制，比提示词可靠。<br>**为什么现在不选**：要**在 profile 里挂工具插件** + 要**从事件流里解析工具调用** ⇒ 链路比「提示词 + 校验 + 重试」绕 ⇒ 而主人这轮定的路线是「最简单」。<br>**⚠️ 但它是留给将来的一条路**：将来若做「agent 调工具去写 PM 数据」（PRD §7 的工具调用方向），这条路就通了、而且比提示词可靠得多 ⇒ **别让它以后被重新发明一遍**。 |

---

## 四、校验器（自研 + ajv 交叉验证）

`ai/src/schemas/validate.mjs` —— JSON Schema 的**子集**：
`type`（`string` / `number` / `integer` / `boolean` / `object` / `array` / `null`）· `required` ·
`properties` · `additionalProperties: false` · `items` · `enum` · `minimum` / `maximum` · `nullable`。

错误说得清**哪里错了**，例如：

```
tasks[0].estimate_hours 期望 number，实际是 string
tasks[0].priority 不在可选值里（实际值："high"，可选："low" / "medium" / "high"）
tasks[0].foo 多了字段（这个对象不许有额外字段）
```

### 4.1 ⭐ ajv 交叉验证（只在开发期）

- `ajv` 锁 `8.20.0`，**只进 `ai/package.json` 的 `devDependencies`** ⇒ 运行时零依赖（守卫 ③ 盯着）；
- 测试向量**固化在仓里** ⇒ `ai/test/fixtures/json-schema-vectors.json`（**14 条**：合规 / 缺字段 / 类型错 /
  多余字段 / 枚举越界 / 嵌套 items / 嵌套 items 里类型错 / nullable（null·有值·类型错）/ 数组类型错 /
  minimum·maximum 越界 / boolean·null）；
- `ai/test/schemas-validate.test.mjs` 把**同一组向量**同时喂给**自研校验器**与 **ajv** ⇒ 断言两者
  **判定一致**（**有一条不一致就不算通过**）⇒ 并且断言向量自身标的 `valid` 与自研判定一致。

---

## 五、结构化输出怎么拿（重试策略）

1. **提示词约束** —— schema（JSON 字符串）拼进提示词 + 「只回一个 JSON 对象，不要围栏、不要解释」；
2. **剥围栏** —— ⭐ **同时支持 ` ```json `（带语言标记）与裸 ` ``` `**（模型爱给带语言标记的）
   ⇒ 剥完仍不是合法 JSON ⇒ 才算「不合规」；
3. **解析** —— `JSON.parse`；
4. **校验** —— 自研校验器 ⇒ 过 ⇒ 返回 `data`；
5. **有限重试** —— 不过 ⇒ **把校验错误信息带回提示词**再试（模型才有机会改对）
   ⇒ 默认**最多重试 2 次**（共 3 次尝试）⇒ `AI_STRUCTURED_MAX_RETRIES` 可配（`0` ⇒ 不重试）
   ⇒ 仍不过 ⇒ `422 invalid_output`；
6. **超时** —— 每次模型调用有超时（默认 `60000`ms ⇒ `AI_STRUCTURED_TIMEOUT_MS` 可配）⇒ 超时 ⇒ `504 timeout`。

---

## 六、落盘纪律的**实测**结论（⭐ 如实记录 · 不许写假断言）

`scripts/e2e/ai-structured-service.cjs` 跑前/跑后各快照一次 ⇒ 实跑输出：

```
▶ 快照（前）~/.dsh：7049 个文件
▶ 快照（前）.scratch/dispatch/dsh-home：0 个文件
▶ 快照（前）AI_DSH_HOME（本模块自己的）：11721 个文件
▶ 快照（前）工作区：53182 个文件
…
▶ 快照（后）~/.dsh：7049 个文件 → 7049 个文件 · 新增 0 · 删除 0 · 改动 0 · ✅ 零变化
▶ 快照（后）.scratch/dispatch/dsh-home：0 个文件 → 0 个文件 · 新增 0 · 删除 0 · 改动 0 · ✅ 零变化
▶ 快照（后）AI_DSH_HOME（本模块自己的）：11721 个文件 → 11729 个文件 · 新增 8 · 删除 0 · 改动 2 · ❌ 有变化
▶ 落盘实测（AI_DSH_HOME）：新增 8 个 · 改动 2 个 ⇒ 其中 dsh 运行时自己写的（会话/投影缓存）：8 个
  · profile 自举写的（#483 既有行为 · 幂等）：2 个 ⇒ **我们这一层（结构化输出）不写任何会话/历史到磁盘**
    · 新增：sessions/--D-…--/session-<id>/session.v4.jsonl.zstd   （×4）
    · 新增：storages/session_projcache/sessions/session-<id>.json  （×4）
    · 改动：profiles/sdk/cordis.yml
    · 改动：profiles/sdk/pnpm-workspace.yaml
▶ 工作区文件清单：53182 个（跑前 53182 个） ⇒ 新增 0 · 删除 0
```

**如实结论（三类分开说，不许混）**：

| 谁写的 | 是什么 | 是不是「会话/历史」 |
| ------ | ------ | ------------------ |
| **dsh 运行时自己写的** | `sessions/**` 的 session 日志 + `storages/session_projcache/**` 的投影缓存 | 是 dsh 的地盘（它自己的持久化）⇒ **不是我们写的** |
| **profile 自举写的**（#483 既有行为 · 幂等） | `profiles/sdk/cordis.yml` · `profiles/sdk/pnpm-workspace.yaml` | 不是会话/历史 |
| **我们这一层（`ai/src` 的结构化输出路径）** | **零** | — |

⇒ ✅ **我们这一层不写任何会话/历史到磁盘**（v3.3 明确不做会话持久化 ⇒ 排 v3.4）；
⇒ ✅ **主人的 `~/.dsh` 与派活链路的 `.scratch/dispatch/dsh-home` 零变化**；
⇒ ✅ **工作区零新增文件**（53182 → 53182）。

---

## 七、决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| 走「提示词约束 + 服务端校验 + 重试」，**不**追 dsh 原生 | §3 逐条核实：SDK client 无 responseFormat 出口；pi-ai 的 `constrainedSampling` 只管工具参数 | 若 dsh 后续支持 ⇒ 有一段重复的提示词工程（但**校验器**仍必须留 ⇒ 沉没成本可控） |
| 校验器自研，ajv 只做**开发期**交叉验证 | 运行时零依赖（issue 边界 + 需求人员两条裁定） | 自研子集覆盖不全 ⇒ 用 ajv 交叉验证 + 固化向量把「漏判」钉住 |
| schema 传 id（前端）/ 内联（后端脚本） | 前端不许另写一份 ⇒ 单一事实源 | 后端脚本要自己维护一份内联 ⇒ 登记 id 才是正解 |
| 错误码集中在 `ai/src/schemas/errors.mjs` | 前后端各一份会漂 ⇒ 前端按 `code` 分支（不是按 HTTP 状态码硬猜） | 无 |
| 每个能力一个 schema 文件 | 太松的通用 schema 等于没挡 | 字段多了要拆文件（但一个能力一个文件 ⇒ 拆得动） |
| 守卫断言 ① 要「特征字段 **+** JSON Schema 形状」 | `estimate_hours` 是**既有**的前端数据字段 ⇒ 只扫字段名会误伤一堆既有代码 | 有人只复制字段名不带形状 ⇒ 漏检（但那也不是一份 schema） |
| 内联 schema 只许后端/脚本用 | 前端不许自己另写一份 | 无 |
| 重试默认 2 次 + 把错误带回提示词 | 模型第一次不合规很常见 ⇒ 带上错误它才有机会改对 | 次数太多 ⇒ 慢 ⇒ 可用 `AI_STRUCTURED_MAX_RETRIES` 配 |

---

## 八、怎么验

```bash
# ① 单测（ai/ 全量）
npm run test:ai
#   ⇒ tests 80 · pass 80 · fail 0

# ② 静态守卫（结构化输出 + 全仓 static）
node scripts/e2e/ai-structured-schema.static.cjs
npm run e2e:static

# ③ 真模型验收（要凭据 ⇒ 运行时从 pi 的 ~/.pi/agent/models.json 取 provider "ppu"）
node scripts/e2e/ai-structured-service.cjs
#   ⇒ ✓ 验收通过：真调模型拿到符合 schema 的结构化 JSON + 不合规输出被挡住 + 主人 dsh home 零变化
```

---

## 九、坑与提醒

- ⛔ **别 `git add .`** ⇒ 提交前逐条核 `git status --porcelain`；
- ⛔ **运行时永远不许 import ajv** ⇒ 它只在 `devDependencies`（守卫 ③ 盯着）；
- ⛔ **不许把 schema 定义写到 `ai/src/schemas/` 之外** ⇒ 守卫 ①②④ 盯着；
- ⛔ **本单不落库** ⇒ 但**别写成「DSH_HOME 零新增文件」** ⇒ dsh 运行时自己会写 session 日志
  ⇒ 验收脚本会**如实分开列**（§6）⇒ 别写假断言；
- ⚠️ `estimate_hours` / `assignee_hint` 是**既有**的前端字段名 ⇒ 守卫必须带「JSON Schema 形状」一起判
  （否则一开局就误伤 38 个既有文件）；
- ⚠️ 模型爱给 ` ```json ` 围栏 ⇒ 剥围栏要**认语言标记**（` ```json ` / ` ``` ` 都行）；
- ⚠️ 端到端脚本里「故意装不下的 schema」要用**互相矛盾的 `minimum`/`maximum`**
  （`minimum: 100` + `maximum: 1`）⇒ 否则模型可能「恰好」答对 ⇒ 测不出「被挡住」。

---

## 十、范围外的发现

- 📌 **PRD §7.6「降级与回退总表」**里写的是**大写**错误码（`LLM_UNAVAILABLE`）⇒ 本仓的 `code` 是**小写**
  （`llm_unavailable`）⇒ **大小写口径不一致** ⇒ 前端/后端对接时要么统一大小写，要么明确「前端按小写 `code` 分支」
  ⇒ **建议后端仓（AiAdmin）在自己的错误码枚举里也用小写**（或前端做大小写无关匹配）⇒ **需要需求人员拍板**。
- 📌 **内联 schema 允许后端/脚本用** ⇒ 这意味着「单一事实源」在**后端脚本**那里靠自觉 ⇒
  ⇒ 若要更硬 ⇒ 后续可以只留 id（把内联关掉）⇒ 本单按 issue 口径**保留内联**（后端/脚本场景）⇒ 未扩大范围。
- 📌 **丁（工具调用当结构化输出通道）** 是留给将来的路（§3.1）⇒ 本单**只记进文档**，**不改实现**。
