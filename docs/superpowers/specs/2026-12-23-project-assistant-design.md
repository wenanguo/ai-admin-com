# 项目助理（意图识别 + 前端取上下文喂 AI）—— 设计文档

> issue #524 · v3.0 的 `/ai` 从「一个聊天页」扩成**项目助理**
> 依据：PRD-v2 §7.4（智能问答 / 项目助理）· §7.6（降级与回退总表）
> 状态：**已实现**（设计 → 计划 → 代码在同一条分支 `feat/524-project-assistant`）

---

## 1. 目标 / 非目标

### 1.1 目标

一句话进 ⇒ **识别意图** ⇒ **前端按意图取好数据** ⇒ **喂给 `ai/`** ⇒ **拿到带引用的回答**。

- 意图分类在 `ai/`（本仓的独立包）；
- 数据获取在**前端**（本仓）；
- ⛔ **不做会话持久化** · ⛔ **不做模型切换** · ⛔ **不做 RAG / pgvector** · ⛔ **不做后端工具调用**。

### 1.2 非目标（issue 的「不做」栏，原样照抄）

| 不做 | 原因 |
| ---- | ---- |
| 会话持久化 | 人 2026-12-22 定 ⇒ 排 v3.4 ⇒ 对话只在页面内存里 ⇒ 刷新即清空 |
| 模型切换 | 同上 ⇒ 固定 `deepseek-v4-flash` |
| RAG / pgvector 检索 | pgvector 在后端 ⇒ 属于后端仓 ⇒ PRD §7.6 的降级档「文档检索 → 关键词」本单也不做 |
| 后端工具调用 | 不在本仓 |
| **依赖查询** 意图 | 数据源 `module_pm_task_dependency` **端点不存在**（后端仓） |
| **历史查询** 意图 | 数据源 `ai_action_log` **不存在**（后端仓） |
| **文档查询** 意图 | PRD 标注 v2 ⇒ 本单不做 |

---

## 2. ⭐ 口径裁定：**10 类枚举 + 7 类可用**

> 需求人员 2026-12-23 拍板（口径原文）：
> 「枚举**不要砍成 7 个**：按 PRD 的 10 类一次建全，缺的 3 类标 `supported: false`
> ⇒ 后端补上时只翻 `supported` 开关，**不改枚举、不改文案**。」

| 枚举 id（PRD 原名） | 界面文案 | `supported` | 数据源（全部是**现有的 list 端点**） |
| -------------------- | -------- | ----------- | ---------------------------------------- |
| `progress_query` | 进度查询 | ✅ | `module_pm_task` + `module_pm_milestone` |
| `owner_query` | **负责人查询** | ✅ | `module_pm_task.assignee_id` |
| `risk_query` | 风险查询 | ✅ | `module_pm_risk` |
| `workload_query` | 负载查询 | ✅ | `module_pm_task`（按 assignee 分组） |
| `dependency_query` | 依赖查询 | ❌ | `module_pm_task_dependency`（**端点没有**） |
| `history_query` | 历史查询 | ❌ | `ai_action_log`（**没有**） |
| `summary_query` | 总结查询 | ✅ | 跨表聚合（task + milestone + risk） |
| `sla_query` | SLA 查询 | ✅ | `module_pm_task.due_date` vs now |
| `document_query` | 文档查询 | ❌ | PRD 标 v2 |
| `suggestion_query` | 建议查询 | ✅ | 综合多个数据源 |

**三条派生规则**：

1. **降级下拉只列 7 个可用的**（不许出现依赖 / 历史 / 文档）；
2. **用户问到那 3 类 ⇒ 如实说「这个我现在查不到」**（⛔ 不许瞎编）⇒
   ⇒ 分类器仍**能**返回这 3 类 ⇒ 前端识别出 `supported: false` ⇒ 直接如实回话（**不走降级下拉**）；
3. **枚举按 PRD 顺序**（表格行序）⇒ `ai/` 与前端两份清单**顺序也一致** ⇒ 静态守卫逐字比对。

---

## 3. 方案对比（approaches）

| 方案 | 做法 | 取舍 | 结论 |
| ---- | ---- | ---- | ---- |
| **A. 意图分类在 `ai/`，取数在前端** | `ai/` 只出「意图 + 需要什么上下文」；前端按意图取数再喂回去 | 整条链路在本仓 ⇒ 不碰后端；代价是**每次提问前端都要现取数据**（没有服务端会话） | ✅ **采用**（issue 已裁定） |
| B. 意图分类放前端 | 前端自己调模型分类 | 分类能力散进前端 ⇒ 与 `ai/` 已有的结构化输出能力重复 ⇒ 两套提示词两套校验 | ❌ |
| C. 后端做工具调用 | 后端按意图自己取数 | 工具要能读 PM 数据 ⇒ 工具落在后端 ⇒ **不在本仓** ⇒ 与「只改当前仓」冲突 | ❌（issue 已排除） |

⇒ **采用 A**。本仓的边界（意图分类 + 取数 + 喂上下文 + 带引用）全部落在本仓内。

---

## 4. 契约

### 4.1 意图分类的 schema（`ai/` 侧）

- **schema id**：`intent`（登记在 `ai/src/schemas/registry.mjs` ⇒ **前端只许传这个 id**）；
- **定义位置**：`ai/src/schemas/intent.mjs`（静态守卫 `scripts/e2e/ai-structured-schema.static.cjs` 盯着）
  ⇒ ⛔ 前端**不许**另写一份 JSON Schema；
- **调用方式**：`POST /chat/structured`（前端打 `/ai-api/chat/structured` ⇒ 走 dev 代理）
  ⇒ `{ message, schema: 'intent' }` ⇒ `{ ok, data: { intent, need, query }, model, provider, durationMs }`；
- **不合规 ⇒ 422 `invalid_output`**（服务端校验 + 有限重试 ⇒ **前端拿不到不合法 JSON**）。

**三个字段的语义**：

| 字段 | 类型 | 含义 |
| ---- | ---- | ---- |
| `intent` | 枚举（**10 个**，见 §2） | 识别出的意图（**含 3 个第一版不可用的**） |
| `need` | 字符串数组（词表 = `project` / `tasks` / `milestones` / `risks`） | **需要的上下文清单**（要哪几类数据） |
| `query` | 字符串 | **归一化后的问题**（去掉口语、保留实体词）⇒ 喂给回答模型时用 |

**`need` 的词表为什么只有 4 个词**：它就是**前端取数函数的词表**（§4.2）
⇒ ⇒ 词表与取数函数**一一对应** ⇒ 前端不需要「猜」某个词要调哪个端点。

**模型怎么知道每个 intent 是什么意思**：JSON Schema 的 `enum` 之外还写 `description`
⇒ `description` 会被 `structured.mjs` 的提示词原样带进模型 ⇒ 模型看得懂中文释义。
（`description` 是 JSON Schema 的注解关键字 ⇒ 自研校验器**忽略**它 ⇒ 不影响校验。）

### 4.2 前端取数的抽象

**两层**：

1. **映射表**（`frontend/src/components/pm/assistant/intents.ts`）

   ```ts
   export const INTENT_RECIPES: Record<SupportedIntent, ContextNeed[]> = {
     progress_query: ['project', 'tasks', 'milestones'],
     owner_query:    ['project', 'tasks'],
     risk_query:     ['project', 'risks'],
     workload_query: ['project', 'tasks'],
     summary_query:  ['project', 'tasks', 'milestones', 'risks'],
     sla_query:      ['project', 'tasks'],
     suggestion_query: ['project', 'tasks', 'milestones', 'risks'],
   };
   ```

   ⇒ **每个意图有自己的一份取数配方**（`need` 词表的组合不同 ⇒ 取到的数据不同）。
   ⇒ ⭐ **加一类 = 加一条映射 +（必要时）一个取数函数** ⇒ 别处不动。

2. **取数函数**（`frontend/src/components/pm/assistant/context.ts`）—— 一个 `need` 词 ⇒ 一个函数：

   | need | 函数 | 端点（**现有的，不新增任何 API 路径**） |
   | ---- | ---- | ------------------------------------ |
   | `project` | `fetchProject` | `GET /pm_project/pm_project/detail/{id}` |
   | `tasks` | `fetchTasks` | `GET /pm_project/pm_task/list?project_id=…` |
   | `milestones` | `fetchMilestones` | `GET /pm_project/pm_milestone/list?project_id=…` |
   | `risks` | `fetchRisks` | `GET /pm_risk/pm_risk/list?project_id=…` |

   > ⚠️ 项目本身用的是 **detail** 端点（不是 list）——**它是现有的端点**，本单**不新增任何后端路径**。
   > list 端点无法按 id 过滤项目（`ProjectListParams` 里没有 `id`）⇒ 只能用 detail。

**实际取哪几类数据** = `INTENT_RECIPES[intent]` **∪** 模型给的 `need`（词表内的）
⇒ ⇒ 模型只能**加**不能减 ⇒ 配方永远是下界 ⇒ 行为确定、可测。

> ⚠️ `INTENT_RECIPES` **只给 7 个可用的意图**⇒ `supported: false` 的 3 类**没有配方**
> ⇒ ⇒ 前端遇到它们 ⇒ **直接如实说「这个我现在查不到」** ⇒ **不取数、不调模型**。

**上下文对象**（`AssistantContext`）：项目 + 三张列表 + 每一类的「取到了吗 / 共几条 / 报错信息」。
⇒ **取数失败**（接口报错）⇒ 记 `*Error`；**取到但为空** ⇒ 记 `total = 0`
⇒ 两种情况在喂给模型的上下文里**都明说「查不到」**（§7）。

**上下文喂给 AI 的格式**（人可读 + 结构化**两段**）：

```
【项目】名称（编码 CODE，id=12）
【任务】共 5 条
  - #31 修复登录态失效（负责人=张三 · 状态=todo · 截止=2026-01-05）
  …
【里程碑】查不到：该项目的里程碑列表为空（0 条）
【风险】共 1 条
  - #7 依赖上游接口（负责人=李四 · 等级=高）
```

后面再附一段**结构化 JSON**（同一份数据的机器可读形态）⇒ 模型既能读人话、也能读结构。

### 4.3 回答带引用

- **模型侧**：提示词硬要求「引用数据来源（项目名 / 任务标题 + 任务 ID）」；
- **界面侧（保证性）**：AI 气泡下方**固定渲染「引用」块** ⇒ 列出本次喂进去的数据来源
  （项目 + 任务 + 里程碑 + 风险，各带 `id` 与标题）⇒ ⇒ **即使模型忘了引用，界面上也看得出数据来自哪个项目 / 哪些任务**。

### 4.4 降级路径（PRD §7.4 ⑦ / §7.6）

```
用户发一句话
   │
   ├─ 意图分类成功 ⇒ 用它 ⇒ 取数 ⇒ 回答
   │
   └─ 意图分类失败（网络 / 400 / 422 / 返回不合规）
          ⇒ 提示「意图识别失败，请从下拉里选一个意图」
          ⇒ **意图下拉（7 项）出现并高亮** ⇒ 人工选一个 ⇒ 再点发送
          ⇒ ⇒ **跳过分类，直接取数 + 提问**
```

⇒ 意图下拉**始终可见**（允许人工覆盖模型的判断）⇒ 分类失败时额外给一条红色提示。
⇒ ⛔ 下拉**只列 7 个可用的**（依赖 / 历史 / 文档**不许出现**）。

### 4.5 入口（不依赖侧边栏）

- **项目详情页**（`/pm/project/:id`）的 Card `extra` 区 ⇒ 一个「**问本项目**」按钮
  ⇒ 打开 `Modal` ⇒ 里面就是 `<AssistantChat projectId={projectId} />`
  ⇒ ⇒ **直接带 `project_id`** ⇒ **不依赖侧边栏**（侧边栏没有 AI 入口是已知边界）；
- **`/ai` 页**：保留自由对话；带上 `?project_id=` 时进入「项目助理」模式
  ⇒ ⇒ 「问本项目」之外还有一条**可手输 URL** 的路。

### 4.6 不做会话持久化

- 对话只在 `useState` 里 ⇒ **刷新即清空**；
- 界面**必须写明**：输入框上方一行灰字
  「对话只保存在当前页面内存里，刷新即清空（本版不做会话持久化）」。

---

## 5. 涉及的文件

### `ai/`（独立包）

| 文件 | 做什么 |
| ---- | ------ |
| `ai/src/schemas/intent.mjs` | **新**：`intent` schema（**10 个**意图的 enum + 4 个 need 的 enum + `query`）+ 导出的清单常量（含 `supported` 开关） |
| `ai/src/schemas/registry.mjs` | **改**：登记 `intent`（带 `capability` 与 `issue: '#524'`） |
| `ai/test/schemas-intent.test.mjs` | **新**：单测（词表 / schema 形状 / 登记表） |

### `frontend/`

| 文件 | 做什么 |
| ---- | ------ |
| `src/components/pm/assistant/intents.ts` | **新**：意图清单（10 个 · 含 `supported`）+ `need` 词表 + `INTENT_RECIPES` 映射表（7 个可用的）（纯函数） |
| `src/components/pm/assistant/intents.test.ts` | **新** |
| `src/components/pm/assistant/context.ts` | **新**：取数（4 个 `need` 各一个函数）+ 上下文格式化 + 提示词组装 + 引用清单（纯函数为主） |
| `src/components/pm/assistant/context.test.ts` | **新**：含「mock 空列表 ⇒ 回答里不许出现编造的项目名」 |
| `src/components/pm/assistant/classify.ts` | **新**：调 `/ai-api/chat/structured`（`schema: 'intent'`）⇒ `{intent, need, query}` |
| `src/components/pm/assistant/AssistantChat.tsx` | **新**：聊天 UI（自由对话 / 项目助理双模式 · 意图下拉 · 引用块 · 「刷新即清空」提示） |
| `src/components/pm/assistant/AssistantChat.test.tsx` | **新**：意图识别 / 降级 / 引用 / 查不到 |
| `src/pages/ai/index.tsx` | **改**：换成 `<AssistantChat />`（自由对话的 testid 与行为**一字不动**） |
| `src/pages/module_pm/project/detail.tsx` | **改**：加「问本项目」按钮 + Modal |
| `src/pages/module_pm/project/detail.test.tsx` | **改**：加「入口存在」的断言（**不删**既有断言） |

### 守卫

| 文件 | 做什么 |
| ---- | ------ |
| `scripts/e2e/project-assistant.static.cjs` | **新**：`ai/` 的意图清单（id + 文案 + `supported`）**必须**与前端的那份**逐字一致**（防两边漂移）+ 前端不许新增 API 路径 |

---

## 6. 测试策略（TDD）

| 层 | 测什么 | 怎么测 |
| -- | ------ | ------ |
| `ai/` 单测 | 意图 schema 的 enum / 词表 / 登记表登记 | `node --test ai/test/` |
| 前端纯函数 | 配方映射、`need` 解析、**上下文格式化**、**提示词组装**、引用清单 | vitest（浏览器模式） |
| 前端组件 | 意图识别成功 / **分类失败 ⇒ 降级到下拉** / 引用块 / 自由对话回归 | vitest（浏览器模式） |

⭐ **「不许编造」这条怎么钉死**：单测喂**空列表**的上下文 ⇒ 断言
（a）格式化后的上下文里出现「查不到」；
（b）上下文里**不出现**任何编造的项目名 / 任务名（只有真实传入的那个项目名）；
（c）提示词里带着「查不到就必须说查不到、禁止编造」的硬约束。

---

## 7. ⭐「取不到就如实说查不到」的机制

三层，缺一不可：

1. **取数层**：接口报错 ⇒ `*Error`；返回空 ⇒ `total = 0` ⇒ **两种都不产出任何条目**；
2. **上下文层**：每一类数据都有一段人类可读的说明
   - 取到 ⇒ 「【任务】共 N 条」+ 逐条明细；
   - 取到但为空 ⇒ 「【任务】**查不到**：该项目的任务列表为空（0 条）」；
   - 取失败 ⇒ 「【任务】**查不到**：取数失败（<错误信息>）」；
3. **提示词层**：硬约束
   > 「只能依据上面的『项目上下文』回答。上下文里标了『查不到』的部分，
   > 必须明确回答『查不到』，**禁止编造任何项目名 / 任务名 / 人名 / 数字**。」

⇒ 模型即便想编，也没有可编的素材（上下文里只有「查不到」四个字）。

---

## 8. 已知不足 / 后续

- ⭐ **枚举按 PRD 建全 10 类，但第一版只有 7 类可用** ⇒
  缺的 3 类（依赖 / 历史 / 文档）标 `supported: false` ⇒
  ⇒ 前端遇到它们 ⇒ **如实说「这个我现在查不到」** ⇒
  ⇒ **后端补上端点时**：翻 `supported` 开关（`ai/` 与前端各一份 ⇒ 静态守卫盯着两份一致）+ 加一条取数配方
  ⇒ ⇒ **枚举不变 · 文案不变**。

- **不做会话持久化** ⇒ 刷新即清空（issue 明确要求 ⇒ 排 v3.4）；
- **任务/里程碑/风险一次最多取 200 条**（`page_size=200`）⇒ 超出的项目只按前 200 条作答
  ⇒ 上下文里会写明「共 N 条（本次取到前 M 条）」；
- **意图分类与回答用同一个模型**（PRD 说分类用 Haiku/mini）⇒ 本仓只有一个模型（`deepseek-v4-flash`）
  ⇒ 等有第二个模型再拆（排 v3.4 的「不做模型切换」解除后）；
- **引用是文本 + id**，不做「点回原始对象」的深链（PRD §7.4 ⑤ 的「能点回去」这一条未做）。
