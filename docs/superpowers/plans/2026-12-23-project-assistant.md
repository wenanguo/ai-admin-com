# 项目助理（意图识别 + 前端取上下文喂 AI）实现计划（issue #524）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 v3.0 的 `/ai` 从「一个聊天页」扩成**项目助理** —— 意图分类（`ai/` 侧 · 新 schema id `intent`）⇒ 前端按意图取数（**只用现有 list 端点**）⇒ 喂给 `ai/` ⇒ 拿到**带引用**的回答；**不做会话持久化**（刷新即清空）· **不做模型切换**。

**Architecture:** `ai/` 侧只加一个 schema（`ai/src/schemas/intent.mjs` + 登记册一条）⇒ 前端 `POST /ai-api/chat/structured` 拿到 `{intent, need, query}`；前端按 `INTENT_RECIPES[intent]` 取数（`need` 词表 = 4 个取数函数）⇒ 拼成「人可读 + 结构化」两段上下文 ⇒ 连同硬约束喂 `/ai-api/chat` ⇒ 回答下方**固定渲染引用块**。

**Tech Stack:** Node ≥ 24.9 · ESM `.mjs`（`ai/`）· React 19 · antd 6 · Umi Max 4 · vitest（浏览器模式）· `node --test`（`ai/`）。

**Spec:** `docs/superpowers/specs/2026-12-23-project-assistant-design.md`

## Global Constraints

- ⛔ 不改后端仓 `D:/project/AiAdmin`（**只读**）。
- ⛔ 不动 `docs/pm/log.md`（需求人员的账本）。
- ⛔ **前端不新增任何后端 API 路径**（只用 `frontend/src/services/api/pm/` 里已有的 service）。
- ⛔ 不删既有测试（`ai/test/*.test.mjs` 与 `frontend/src/**/*.test.tsx` 一个都不许删）。
- ⛔ 不做会话持久化（**不落 localStorage / sessionStorage / 任何存储**）· 不做模型切换（固定 `deepseek-v4-flash`）· 不做 RAG / pgvector。
- ⛔ 不做「依赖查询 / 历史查询 / 文档查询」三类意图（数据源不在本仓）⇒ **第一版 7 类**。
- ⛔ 浏览器**不直连后端端口**：AI 侧一律打相对路径 `/ai-api/...`。
- ⛔ 端口纪律：AI 服务绑 `127.0.0.1` · 默认 `3100` ⇒ 禁占 `8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514`。

## Review Focus

- ⭐ **取不到数据时如实说查不到** ⇒ 空列表 ⇒ 上下文里出现「查不到」且**不出现任何编造的项目名 / 任务名** —— Task 5。
- ⭐ **意图分类失败 ⇒ 降级到意图下拉** ⇒ 人工选一个 ⇒ 直接取数 + 提问 —— Task 7。
- ⭐ **回答带引用** ⇒ 界面固定渲染「引用」块（项目 / 任务 / 里程碑 / 风险，带 id）—— Task 7。
- ⭐ **刷新即清空** ⇒ 对话只在 `useState` ⇒ 界面写明 —— Task 7。
- ⭐ **只用现有 list 端点** ⇒ 前端不新增 API 路径 —— Task 4 + Task 9（静态守卫）。
- ⭐ **`ai/` 与前端的意图词表不许漂移** ⇒ 静态守卫逐字比对 —— Task 9。
- 既有 `/ai` 页的自由对话行为**一字不动**（既有单测必须照旧绿）—— Task 7。

---

### Task 1: `ai/` 侧的 `intent` schema + 登记

**Files:**
- Create: `ai/src/schemas/intent.mjs`
- Modify: `ai/src/schemas/registry.mjs`
- Test: `ai/test/schemas-intent.test.mjs`

**Interfaces:**
- Produces:
  - `intent.mjs`：`export const INTENT_SCHEMA_ID = 'intent'` · `export const INTENT_SCHEMA`（JSON Schema）· `export const ASSISTANT_INTENTS`（`['progress','owner','risk','workload','summary','sla','suggestion']`）· `export const CONTEXT_NEEDS`（`['project','tasks','milestones','risks']`）。
  - `registry.mjs`：登记 `intent`（`capability` = 意图分类（PRD §7.4 的 ③）· `issue` = `'#524'`）。

- [ ] **Step 1: 写失败测试** `ai/test/schemas-intent.test.mjs`
  - `INTENT_SCHEMA_ID === 'intent'`；`getSchema('intent')` 返回 schema；`listSchemaIds()` 含 `'intent'`。
  - `INTENT_SCHEMA.required` 含 `intent` / `need` / `query`；`additionalProperties === false`。
  - `intent` 属性的 `enum` **恰好**是 7 个（不多不少）。
  - `need` 属性的 `items.enum` 恰好是 4 个。
  - 登记项带 `capability` 与 `issue`（`issue` 形状 `#\d+`）。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现** `intent.mjs` + 登记册加一条。
- [ ] **Step 4: 跑测试 ⇒ 绿**（`node --test ai/test/`）
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(ai): 意图分类的 schema（intent）+ 登记进册 (#524)"`

---

### Task 2: 前端意图枚举 + 取数配方映射表（纯函数）

**Files:**
- Create: `frontend/src/components/pm/assistant/intents.ts`
- Test: `frontend/src/components/pm/assistant/intents.test.ts`

**Interfaces:**
- Produces:
  - `type AssistantIntent`（7 个字面量）· `ASSISTANT_INTENTS: {value, label}[]`。
  - `type ContextNeed`（4 个字面量）· `CONTEXT_NEEDS: {value, label}[]`。
  - `INTENT_RECIPES: Record<AssistantIntent, ContextNeed[]>`。
  - `isAssistantIntent(v): v is AssistantIntent` · `isContextNeed(v): v is ContextNeed`。
  - `resolveNeeds(intent, modelNeed): ContextNeed[]`（配方 ∪ 模型给的合法 need）。

- [ ] **Step 1: 写失败测试**
  - 7 个意图齐全且**各有中文标签**；`ASSISTANT_INTENTS` 的 value 集合与 `INTENT_RECIPES` 的 key 集合**完全一致**。
  - 每个意图的配方**非空**且只含 4 个合法 need。
  - `resolveNeeds('risk', [])` ⇒ `['project','risks']`；`resolveNeeds('risk',['tasks'])` ⇒ 含 `project`/`risks`/`tasks`（模型只能加不能减）；`resolveNeeds('risk',['bogus'])` ⇒ 非法词被丢掉。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现** `intents.ts`
- [ ] **Step 4: 跑测试 ⇒ 绿**
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(pm): 项目助理的意图枚举 + 取数配方映射表 (#524)"`

---

### Task 3: 上下文格式化 + 提示词组装 + 引用清单（纯函数）

**Files:**
- Create: `frontend/src/components/pm/assistant/context.ts`
- Test: `frontend/src/components/pm/assistant/context.test.ts`

**Interfaces:**
- Produces:
  - `type AssistantContext`（`projectId` · `intent` · `needs` · `project` · `tasks` · `milestones` · `risks` · 各自的 `total` 与 `error`）。
  - `formatAssistantContext(ctx): string`（人可读段）。
  - `buildAssistantPrompt({question, query, ctx}): string`（人可读段 + 结构化 JSON 段 + 硬约束）。
  - `buildCitations(ctx): Citation[]`（`{kind, id, label}`）。

- [ ] **Step 1: 写失败测试**
  - ⭐ **空列表**：`tasks=[]` ⇒ `formatAssistantContext` 里出现「查不到」且出现「0 条」。
  - ⭐ **不许编造**：上下文里**只出现**真实传入的项目名 ⇒ 不出现别的项目名 / 任务名。
  - 取数失败（`tasks.error='接口炸了'`）⇒ 上下文里有「查不到」+ 错误信息。
  - `buildAssistantPrompt` 含：用户原话 · 归一化 query · 上下文 · 「查不到」硬约束 · 「禁止编造」。
  - `buildCitations`：有任务 ⇒ 引用里有该任务的 `id` 与标题；任务为空 ⇒ 引用里**没有**任务条目。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现** `context.ts`（纯函数，不碰网络）
- [ ] **Step 4: 跑测试 ⇒ 绿**
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(pm): 项目助理的上下文格式化 + 提示词组装 + 引用清单 (#524)"`

---

### Task 4: 前端取数（4 个 need 各一个函数）

**Files:**
- Modify: `frontend/src/components/pm/assistant/context.ts`（追加取数部分）
- Test: `frontend/src/components/pm/assistant/context.test.ts`（追加）

**Interfaces:**
- Produces: `fetchAssistantContext({projectId, intent, needs}): Promise<AssistantContext>`
  —— 内部按 `needs` 调 `getProjectDetail` / `listTasks` / `listMilestones` / `listRisks`（**现有 service**）
  ⇒ 单个端点失败**不抛**，只记 `error`。

- [ ] **Step 1: 写失败测试**（`vi.mock('@umijs/max')` ⇒ 拦 `request`）
  - `needs=['tasks']` ⇒ 只请求了 `/pm_project/pm_task/list`（且带 `project_id`）⇒ **不请求**里程碑 / 风险。
  - 某个端点 reject ⇒ `ctx.tasks.error` 有值，**其余字段照常**，`fetchAssistantContext` **不抛**。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑测试 ⇒ 绿**
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(pm): 项目助理的前端取数（只用现有端点）(#524)"`

---

### Task 5: 意图分类调用（`/ai-api/chat/structured`）

**Files:**
- Create: `frontend/src/components/pm/assistant/classify.ts`
- Test: `frontend/src/components/pm/assistant/classify.test.ts`

**Interfaces:**
- Produces: `INTENT_SCHEMA_ID = 'intent'` · `classifyIntent(message): Promise<IntentClassification>`
  （`IntentClassification = { intent, need, query }`）—— **失败就抛**（⇒ 上层降级）。

- [ ] **Step 1: 写失败测试**
  - 请求打的是**相对路径** `/ai-api/chat/structured`，body 是 `{message, schema:'intent'}`。
  - 成功 ⇒ 返回 `{intent, need, query}`（`need` 只保留词表内的）。
  - 失败（HTTP 422 / 非 JSON / 网络错）⇒ **抛错**（不静默）。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑测试 ⇒ 绿**
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(pm): 意图分类调用（走 ai/ 的结构化输出）(#524)"`

---

### Task 6: 聊天 UI（自由对话 / 项目助理双模式）

**Files:**
- Create: `frontend/src/components/pm/assistant/AssistantChat.tsx`
- Test: `frontend/src/components/pm/assistant/AssistantChat.test.tsx`

**Interfaces:**
- Produces: `AssistantChat({ projectId?, projectName?, loadContext? })`
  —— `loadContext` 可注入（默认真实现）⇒ 单测不必打后端。

- [ ] **Step 1: 写失败测试**
  - **自由对话**（无 `projectId`）：发一句话 ⇒ 打 `/ai-api/chat` ⇒ 显示回复（**既有 testid 一字不动**：`ai-chat-input` / `ai-chat-send` / `ai-chat-list` / `ai-chat-bubble` / `ai-chat-thinking`）。
  - **项目助理**（有 `projectId`）：发一句话 ⇒ 先打 `/ai-api/chat/structured` ⇒ 再打 `/ai-api/chat` ⇒ 回答下方出现「引用」块（含项目名与任务标题）。
  - **降级**：结构化接口 422 ⇒ 出现「意图识别失败」提示 + 意图下拉 ⇒ 选一个意图再发 ⇒ **不再打结构化接口**，直接取数 + 回答。
  - **查不到**：`loadContext` 返回空任务 ⇒ 喂给模型的提示词里含「查不到」⇒ 界面提示里出现「查不到」。
  - **刷新即清空**：对话只在内存 ⇒ 断言渲染后**没有**任何持久化调用（`localStorage` / `sessionStorage` 的 `setItem` 未被调用）⇒ 且界面写明「刷新即清空」。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现** `AssistantChat.tsx`
- [ ] **Step 4: 跑测试 ⇒ 绿**
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(pm): 项目助理的聊天 UI（意图下拉 + 引用 + 降级）(#524)"`

---

### Task 7: `/ai` 页接入 + 项目详情页「问本项目」入口

**Files:**
- Modify: `frontend/src/pages/ai/index.tsx`
- Modify: `frontend/src/pages/module_pm/project/detail.tsx`
- Test: `frontend/src/pages/module_pm/project/detail.test.tsx`（**追加**断言，不删既有）

**Interfaces:**
- `/ai` 页 ⇒ 渲染 `<AssistantChat />`（自由对话行为与既有单测**一字不变**）。
  带 `?project_id=` ⇒ 进入项目助理模式（**用 `window.location.search` 读，不引 router hook** ⇒ 既有单测不炸）。
- 项目详情页 Card `extra` ⇒ 「**问本项目**」按钮 ⇒ `Modal` ⇒ `<AssistantChat projectId={projectId} />`。

- [ ] **Step 1: 写失败测试**
  - 项目详情页存在「问本项目」按钮（`data-testid="pm-project-ask-assistant"`）⇒ 点开 ⇒ 出现 Modal 里的助手。
  - `/ai` 页既有单测**照旧全绿**（不改它们）。
- [ ] **Step 2: 跑测试 ⇒ 红**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑测试 ⇒ 绿**（含**既有** `frontend/src/pages/ai/index.test.tsx`）
- [ ] **Step 5: 提交** ⇒ `git commit -m "feat(pm): /ai 页接入项目助理 + 项目详情页「问本项目」入口 (#524)"`

---

### Task 8: 静态守卫（意图词表不许漂移 + 前端不新增 API 路径）

**Files:**
- Create: `scripts/e2e/project-assistant.static.cjs`

- [ ] **Step 1: 写守卫**
  - 加载 `ai/src/schemas/intent.mjs` ⇒ 取 `intent` 属性的 `enum`；
  - 读 `frontend/src/components/pm/assistant/intents.ts` ⇒ 取 7 个意图字面量；
  - ⇒ **逐字一致**（顺序也一致）否则红。
  - 前端新增的 service 目录里**不许**出现新的后端路径前缀（只许 `paths.ts` 里已登记的那几个）。
- [ ] **Step 2: 跑 ⇒ 绿**（`npm run e2e:static`）
- [ ] **Step 3: 提交** ⇒ `git commit -m "test(e2e): 项目助理的静态守卫（意图词表不许漂移）(#524)"`

---

### Task 9: 交接文档 + 索引登记

**Files:**
- Create: `docs/notes/v3/2026-12-24-project-assistant.md`
- Modify: `docs/notes/INDEX.md`

- [ ] **Step 1: 写 note**（决策记录：为什么意图分类放 `ai/` · 数据取数放前端 · **10 类枚举 / 7 类可用（3 类 `supported: false`）的口径与理由** · 引用怎么做 · 降级怎么做 · 查不到怎么做）
- [ ] **Step 2: 更新 `docs/notes/INDEX.md`**（**篇数按磁盘实数自数** ⇒ 先 `ls docs/notes/v3 | wc -l`）
- [ ] **Step 3: 全量验证**
  - `node --test ai/test/`
  - `npm --prefix frontend run test`
  - `npm run lint`（biome + tsc ⇒ exit 0）
  - `npm run e2e:static`（全绿）
- [ ] **Step 4: 提交** ⇒ `git commit -m "docs(notes): 项目助理的交接文档 + 索引登记 (#524)"`

---

### Task 10: 自审 + push

- [ ] **Step 1: `requesting-code-review` 自审**（逐条对照 issue 的验收标准）
- [ ] **Step 2: `verification-before-completion`**（每条命令都真跑一遍，贴真实输出）
- [ ] **Step 3: push** ⇒ `git push -u origin feat/524-project-assistant`
- [ ] **Step 4: 报告**（改动清单 · 文档路径 · 验证证据 · 范围外的发现 · 已知不足）⇒ `worker_done`
