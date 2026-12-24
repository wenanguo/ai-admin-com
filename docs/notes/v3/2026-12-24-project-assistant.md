# 项目助理：意图识别 + 前端取上下文喂 AI（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #524 · PR #566（**已合并** · squash `87921cd`）
- **一句话**：把 v3.0 的 `/ai` 从「一个聊天页」扩成**项目助理** ——
  `NL → 意图分类（ai/）→ 前端按意图取数 → 喂给 ai/ → 带引用的回答`，
  **整条链路都在本仓**（不做会话持久化 · 不做模型切换 · 不做 RAG · 不做后端工具调用）。

## 状态

**已合并**（2026-12-24 合并进 `main`，squash 提交 `87921cd`；PR #566 · issue #524 已随之关闭）。代码与测试全绿；**未做真模型实测** —— 见「坑与提醒」。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `821cd96b` | 设计文档（`docs/superpowers/specs/2026-12-23-project-assistant-design.md`）+ 实施计划 |
| `774c1a7b` | `ai/src/schemas/intent.mjs`（意图分类 schema）⇒ 登记进 `registry.mjs`（`intent`） |
| `7fcd98e2` | 意图枚举按 PRD §7.4 **建全 10 类** + `supported` 开关（**7 类可用**） |
| `89dbf497` | 前端 `intents.ts`（清单 + 取数配方）· `context.ts`（取数 + 上下文组装 + 引用） |
| `347b79cd` | `AssistantChat.tsx` / `classify.ts` + `/ai` 页改造 + 项目详情页「问本项目」入口（承接上一轮的半成品） |
| （本单） | 修两处测试（antd Select 选不中 · `/ai` 页测试导入失败）· 补「空列表不许编造」用例 · `ai/test/intent-classification.test.mjs` · `scripts/e2e/project-assistant.static.cjs` · 本 note + INDEX 登记 |

### 代码地图（下一棒先看这里）

| 文件 | 干什么 |
| ---- | ------ |
| `ai/src/schemas/intent.mjs` | ⭐ **意图清单的唯一出处**（10 类枚举 + 文案 + `supported`） |
| `ai/src/schemas/registry.mjs` | schema 登记表（`intent` 在这里 ⇒ 前端只传字符串 id） |
| `frontend/src/components/pm/assistant/intents.ts` | 前端那份**同内容**的清单 + **意图 → 取数配方** |
| `frontend/src/components/pm/assistant/classify.ts` | 调 `/ai-api/chat/structured`（`schema: 'intent'`）⇒ 出 `{intent, need, query}` |
| `frontend/src/components/pm/assistant/context.ts` | ⭐ **按意图取数**（只用现有 list 端点）+ 组装上下文 + 产出**引用** |
| `frontend/src/components/pm/assistant/AssistantChat.tsx` | 聊天 UI（自由对话 / 项目助理两种模式）+ **降级下拉** + **引用块** |
| `frontend/src/pages/ai/index.tsx` | `/ai`（不带 `project_id` ⇒ 自由对话；带 ⇒ 项目助理） |
| `frontend/src/pages/module_pm/project/detail.tsx` | **「问本项目」入口**（弹窗里带 `project_id` ⇒ 不依赖侧边栏） |
| `scripts/e2e/project-assistant.static.cjs` | 静态守卫（两份清单逐字一致 · 10/7 类 · 下拉只列 7 类 · 写明刷新清空 · 不新增 API 路径） |

**下一步（具体到文件与命令）**：

```
例：后端补上「任务依赖」端点 ⇒ ⇒ 只把 ai/src/schemas/intent.mjs 与
    frontend/src/components/pm/assistant/intents.ts 里的 dependency_query
    的 supported 改成 true ⇒ ⇒ 再给 INTENT_RECIPES 加一条配方 ⇒ ⇒
    静态守卫会提醒两份清单要同步改 ⇒ ⇒ 其余别动。
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **意图分类放 `ai/`（出 `{intent, need, query}`），取数放前端** | PRD §7.4 的「工具调用」要落在**后端**才能读 PM 数据 ⇒ 与「只改当前仓」冲突 ⇒ ⇒ 工具 = 「前端把该意图需要的数据取来喂进去」⇒ 整条链路在本仓 | 若改成后端工具调用 ⇒ 要改后端仓（不在本单范围）⇒ 本单白做 |
| **枚举按 PRD 建全 10 类，缺的 3 类标 `supported: false`**（不是砍成 7 个名字） | 后端补上依赖端点 / `ai_action_log` 时**只翻开关** ⇒ 枚举不变 · 文案不变 · 前端清单不变 | 若砍成 7 个 ⇒ 后端补齐时要改枚举 + 文案 + 前端映射 ⇒ 前后端一起动 |
| **降级下拉只列可用的 7 类** | PRD §7.6 的降级口径 ⇒ 下拉里**不许**出现点不动的选项（依赖 / 历史 / 文档的数据源不在本仓） | 若三者也列进去 ⇒ 用户选了 ⇒ 前端只能说「查不到」⇒ 体验是「选项骗人」 |
| **用户问到那 3 类 ⇒ 如实说「这个我查不到」**（**不走**降级下拉） | 分类器**能**返回这 3 类（枚举里有）⇒ 识别出来就该如实回 ⇒ 不该假装「识别失败」 | 若也走降级 ⇒ 用户永远等不到「这个能力没数据源」的实话 |
| **取数只用现有 list 端点**（`pm_task/list` · `pm_milestone/list` · `pm_risk/list` + `pm_project` 详情） | issue 明写「前端不新增 API 路径」⇒ ⇒ 静态守卫盯死「助手目录里不许出现硬编码 `/api/...`」 | 若新增端点 ⇒ 要改后端仓 ⇒ 超出本单边界 |
| **取不到 ⇒ 上下文里明说「查不到」+ 提示词里写「禁止编造」** | 「不许编造」不能只靠模型自觉 ⇒ ⇒ **上下文里没有可编的素材**才是硬保证 ⇒ ⇒ 空列表 ⇒ 上下文里**没有任何项目名 / 任务名** | 若只写一句「查不到」而素材还在 ⇒ 模型照样能编 ⇒ 验收标准「回答里不许出现编造的项目名」会挂 |
| **回答带引用块**（项目 / 任务 / 里程碑 / 风险 + id） | PRD §7.4 的「含引用卡片」⇒ ⇒ 人能核对 ⇒ ⇒ 引用**由前端产出**（数据是前端取的 ⇒ 引用不该由模型编） | 若让模型自己写引用 ⇒ 编号可能对不上 ⇒ 人核不了 |
| **不做会话持久化 ⇒ 对话只在 `useState` 里 ⇒ 界面上写明「刷新即清空」** | 人 2026-12-22 定的边界 ⇒ ⇒ 且**界面上必须写明**（否则用户以为对话被存下来） | 若不写明 ⇒ 用户以为有历史 ⇒ 刷新后一脸懵 |
| **`/ai` 的 `project_id` 从 `window.location.search` 读**（不是 `useSearchParams`） | 既有 `/ai` 单测是**直接渲染组件**的（**没有 Router 上下文**）⇒ ⇒ 用 router hook 会把既有测试炸掉 | 若用 router hook ⇒ 要么改既有测试（不许删）⇒ 要么加 Router 包装 ⇒ 都是多余改动 |
| **意图下拉的测试用「DOM 派发 mousedown / click」**（不是 Playwright 点击） | antd 6 的 Select 是 **mousedown 打开**的 ⇒ 下拉渲染在 body 的 portal ⇒ 手机宽视口（414×896）下选项**落在视口外** ⇒ Playwright 报「Element is outside of the viewport」⇒ ⇒ 沿用仓里既有做法（`MilestoneListView.test.tsx` 等）⇒ 不依赖视口 | 若继续用 Playwright 点击 ⇒ 这条用例会随机红 |

## 怎么验

```bash
# ① AI 服务单测（意图分类那条链路在内）
cd ai && npm test

# ② 前端相关单测（助理 UI · /ai 页 · 项目详情页入口）
cd frontend && npx vitest run src/components/pm/assistant src/pages/ai src/pages/module_pm/project/detail.test.tsx

# ③ 静态守卫（含新加的「项目助理守卫」）
node scripts/e2e/project-assistant.static.cjs
npm run e2e:static

# ④ lint（biome + tsc）
cd frontend && npm run lint
```

## 坑与提醒

- ⛔ **真模型实测没做** —— 需要 `DISPATCH_API_KEY` / `DEEPSEEK_API_KEY`（本机与 CI 都没有）⇒
  ⇒ `ai/test/intent-classification.test.mjs` 里的「模型」是**假模型**（按关键词作答）⇒
  ⇒ 它验的是**链路**（登记册 → 提示词 → 解析 → 校验 → HTTP 契约），
  **不是**「模型答得准不准」⇒ 别把它当成准确率证据。
  ⇒ 要做真模型实测：在有凭据的机器上起 `ai/`（`npm --prefix ai start` ⇒ 绑 `127.0.0.1:3100`）
  ⇒ 打 `POST /chat/structured`（body `{"message":"...","schema":"intent"}`）⇒ 逐句看 `data.intent`。
- ⚠️ **两份意图清单必须同步改** —— `ai/src/schemas/intent.mjs` 与
  `frontend/src/components/pm/assistant/intents.ts` ⇒ 静态守卫会**逐字比对** ⇒ 改一处不改另一处 ⇒ 守卫变红。
- ⚠️ **`/ai` 页的单测要 mock 掉四个取数 service**（`pm/task` · `pm/milestone` · `pm/project` · `pm/risk`）
  ⇒ 不 mock ⇒ `@umijs/max` 会被打进浏览器 ⇒ `process is not defined` ⇒ **整个测试文件导入失败**。
- ⚠️ **浏览器模式的测试视口是手机宽（414×896）**（`frontend/vitest.config.ts` 全局设定）
  ⇒ 需要宽视口的测试文件**自己声明**（`page.viewport(1440, 900)`）。
- ⚠️ **`AssistantChat` 的 `loadContext` 是可注入的** ⇒ 单测不打后端 ⇒ 组件默认值才是真取数。
- ⛔ **端口纪律**：`ai/` 只绑 `127.0.0.1:3100`（`AI_PORT` 可配）⇒ 不许占 8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514。
- ⛔ **不做会话持久化 / 模型切换 / RAG / 后端工具调用**；⛔ **不改后端仓**（`D:/project/AiAdmin` 只读）。
- ⛔ **不动 `docs/pm/log.md`**（那是需求人员的账本）。

## 范围外的发现

- **本单没做真模型实测**（无凭据）⇒ 「模型能不能把中文口语准确映射到 10 类意图」**没有真机证据**
  ⇒ ⇒ 接棒的人若在有凭据的机器上跑一轮，**很可能要调 `intent.mjs` 里那段中文 `description`**（它会原样进模型的眼睛）⇒
  ⇒ 那是**改一个文件**的事（改完记得两份清单同步 + 守卫仍绿）。
- **「依赖 / 历史 / 文档」三类要真做，得后端先有端点**（`module_pm_task_dependency` / `ai_action_log`）
  ⇒ 本单只能如实说「这个我查不到」⇒ 后端补齐后**只翻 `supported` 开关**即可。
- **`ai_action_log` 这类「历史」数据源在哪个仓还没核实** ⇒ 本单按「不在本仓」处理 ⇒ 若其实在 AiAdmin 那个仓，前端接入路径与本单假设不同。
