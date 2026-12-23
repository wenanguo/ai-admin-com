# AI 风险建议 + 会议纪要总结（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。
> v3.3 · AI 整体接入（dsh · 只在本仓）的**第 3 条**（#523）。

## 目标

- **关联**：issue #523 · PR #540
- **一句话**：两件**同构**的 AI 能力 —— **风险建议**（AI 给某项目的风险建议 ⇒ 采纳后用**现有** `pm_risk/create` 落库）与**会议纪要总结**（会议记录 ⇒ AI 抽 decisions / actions / risks / questions ⇒ 「一键建任务」用**现有** `pm_task/create`、「一键建风险」用**现有** `pm_risk/create`）。

## 状态

已完成（代码 + 单测 + 静态守卫全绿；PR 待人 review）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(ai)` | `ai/src/schemas/risk_suggest.mjs` + `ai/src/schemas/meeting_summary.mjs` 两个能力 schema，并在 `ai/src/schemas/registry.mjs` **登记**（带 capability 与 issue `#523`） |
| `feat(ai)` | `ai/test/schemas-ai-523.test.mjs`：两个 schema 的字段 / 枚举 / 1..5 整数 / 缺段判红 |
| `feat(frontend)` | `frontend/src/components/pm/ai/`：**共用的骨架**（`structured.ts` 打结构化接口 · `riskCategory.ts` 分类映射 · `riskDraft.ts` 风险草稿 · `meetingDraft.ts` 会议草稿） |
| `feat(frontend)` | `frontend/src/components/pm/risk/AiRiskSuggestionModal.tsx`：「AI 给建议」弹窗（可编辑 + 可勾选 ⇒ 逐条 `createRisk`） |
| `feat(frontend)` | `frontend/src/components/pm/meeting/AiMeetingSummaryModal.tsx`：「AI 总结」弹窗（四段 ⇒ actions 建任务 / risks 建风险） |
| `feat(frontend)` | 接线：风险列表工具栏多一个「AI 给建议」（**只在项目详情页的页签**里）· 会议记录列表多一列「AI 总结」 |
| `test(frontend)` | 5 个前端测试文件（映射 28 条断言 + 两个弹窗的落库 / 失败路径） |
| `docs(notes)` | 本篇 |

**下一步（具体到文件与命令）**：

```
本单已完成 ⇒ 下一棒可以做：
  · #524 / #525 / #526（v3.3 的其余几条）⇒ 沿用 frontend/src/components/pm/ai/ 这套骨架
    （新建 ai/src/schemas/<能力>.mjs ⇒ 在 registry.mjs 登记 ⇒ 前端只传 id）
  · 后端仓的 B20 / B21（见 docs/notes/v3/2026-12-22-给后端仓的需求清单.md）
    ⇒ 本单**不依赖**它们（本单走 ai/ + 现有端点）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **本单不调用后端的 `/pm/risk/ai-suggest` 与 `/pm/comment/ai-summarize`** | 那两个端点**后端没有** ⇒ 已在 #499 的 B20 / B21 交接给后端仓 ⇒ 本单走「前端取上下文 → 喂 `ai/` → 拿结构化结果 → 用**现有**端点落库」⇒ **纯本仓可做** | 调不存在的端点 ⇒ 每次都 404 ⇒ 功能完全不可用 |
| **两个能力各出一个 schema**（`risk_suggest` / `meeting_summary`），都在 `ai/src/schemas/` 登记 | 守卫 `scripts/e2e/ai-structured-schema.static.cjs` 要求「**一个能力一个 schema**」+「每个文件都要登记」+「前端只许传 id」 | 抄一份 schema 到前端 ⇒ 守卫红；搞「通用大 schema」⇒ 等于没挡 |
| **`category` 在 schema 里就用 `enum`**（schedule / scope / quality / resource / compliance） | PRD §6.5 的 `category` 只有这五个合法值 ⇒ 模型给别的值 ⇒ 建出来的风险**字典不认** ⇒ 用枚举在**服务端**就卡住 ⇒ 不合规 ⇒ 重试 ⇒ 仍不合规 ⇒ 422 | 自由字符串 ⇒ 建出一堆字典不认的分类 ⇒ 风险显示不出来 |
| **`probability` / `impact` 用 `integer` + `minimum/maximum`（1..5）** | PRD §6.5 的校验就是 1..5 ⇒ `0` / `7` / `3.5` 一律不合规 ⇒ 服务端重试 ⇒ 仍不合规 ⇒ 422 | 小数 / 越界值落库 ⇒ 后端与热力图口径全乱 |
| **⛔ 建风险时**不传 `score`**（展示层仍算得出那个数） | PRD §6.5 / INV-08 规定 `score` = 概率 × 影响**由后端算** ⇒ 前端传了会**覆盖**后端算出来的值 ⇒ ⇒ 入参里**不许有这个键**（`RiskCreateParams.score` 改成可选 ⇒ 人工新增/编辑的既有行为一字未动） | 传了 ⇒ 后端算出来的值被前端盖掉 ⇒ 与热力图 / 等级口径对不上 |
| **AI 建的风险 `created_via_code = 'ai_suggested'`**（人工登记仍是 `manual`） | PRD §6.5 的 `created_via` 枚举就是 `manual` / `ai_suggested` ⇒ 能看出这条风险是 AI 建议来的 | 全写 `manual` ⇒ 采纳率（PRD §7.3 的评测指标）没法统计 |
| **风险的负责人 = 当前登录用户**（`owner_id` 是后端 NOT NULL） | `RiskModalForm` 的既有口径（`owner_id` 必填）⇒ 本单**没有**做「选负责人」的表单 ⇒ 用当前用户最省事 | 拿不到当前用户 ⇒ **一条都不建**（而不是发一个 `owner_id: null` 上去换 500） |
| **建任务的类型/状态/优先级用固定默认值**（`feature` / `todo` / `P3`） | 与 `TaskModalForm` 的 `DEFAULT_*_CODE` **逐字一致** ⇒ 后端种子数据里的真实值 ⇒ 不用等字典加载 | 用模型给的英文（`high`）⇒ 字典不认 ⇒ 422 |
| **⭐ 失败不落半截：先把**所有**勾选行都校验一遍 ⇒ 有任何一条不合规 ⇒ 一条都不建** | issue #523 的验收标准明写「模型不可用 / schema 不合规 ⇒ **零风险零任务被创建**」⇒ 逐条边校验边建 ⇒ 会在第 3 条炸掉时留下前 2 条 | 半截数据 ⇒ 用户以为采纳成功 ⇒ 还得手工删 |
| **模型不可用 / 返回不合规 ⇒ 不渲染任何草稿** | 渲染出来再报错 ⇒ 用户会以为「AI 给了建议但有点问题」⇒ 其实一条都不能用 | 误导 |
| **AI 给的 `owner` / `due` / `priority` 只是**线索**，不当 id / 日期入库** | 模型给的是「张三」这种**名字** ⇒ 当 id 塞给后端必然 422 ⇒ 与 #522（AI 拆任务）的口径一致 | 建出一堆指不到人的任务 |
| **分类映射失败 ⇒ 整批不建（而不是「跳过这一条」）** | 同一个口径的失败 ⇒ 半截落库最难受 | — |
| **风险建议的入口放在**风险列表工具栏**，且**只在传了 `projectId` 时**出现 | AI 需要**一个项目**的上下文 ⇒ 独立页（`/pm/risk` · 全部项目）给不出上下文 ⇒ 不给入口 | 独立页也能点 ⇒ 上下文是空的 ⇒ 建议没意义 |
| **会议总结的入口是**每条会议**的一列按钮**（不是页签级按钮） | PRD §7.5 是「针对某条会议」⇒ 会议内容从**列表行**取（打开时不请求详情接口 ⇒ 与「详情」抽屉同一口径） | — |
| **共用件放 `frontend/src/components/pm/ai/`**（而不是塞进 risk / meeting 目录各一份） | 两件事**同构** ⇒ 共用一套骨架 ⇒ 「风险建议」与「会议里的 risks 段」共用 `riskDraft.ts` ⇒ 映射 / 校验 / 落库只有一份 | 两份实现 ⇒ 必然漂 |
| **`decisions` / `questions` 只展示不落库** | 本仓**没有**落它们的地方（后端那两个端点才有）⇒ 硬塞进 `ai_suggestion` 之类的字段是滥用 | — |
| **第一版只吃文本**（会议内容可粘贴） | issue 的「不做」栏明写「不做文件上传与转写」⇒ 不碰上传与 ASR | — |
| **不引入内联 schema**（前端只传字符串 id） | 守卫明写「前端只许传 schema 字符串 id」⇒ schema 的唯一出处是 `ai/src/schemas/` | 守卫红 |

## 怎么验

```bash
# ① ai/ 的单测（两个新 schema + 登记表）
cd ai && node --test test/

# ② 前端单测（本单新增的 5 个文件）
cd frontend && npx vitest run src/components/pm/ai src/components/pm/risk/AiRiskSuggestionModal.test.tsx src/components/pm/meeting/AiMeetingSummaryModal.test.tsx

# ③ 前端全量单测（⚠️ 整仓有 4 条**同族既有 flaky** ⇒ 机器一忙就红 ⇒ 与本单无关）
cd frontend && npx vitest run

# ④ lint（Biome + tsc）
npm run lint

# ⑤ 静态守卫（含「schema 唯一出处」「浏览器不许直连后端端口」「会议记录页签」「风险列表工具栏」…）
npm run e2e:static
```

## 坑与提醒

- ⛔ **后端那两个端点不存在**（`/pm/risk/ai-suggest/{project_id}` · `/pm/comment/ai-summarize/{id}`）⇒ 本单**没有**调用它们 ⇒ 已交接给后端仓（#499 的 B20 / B21）。
- ⛔ **风险的建议要拿当前登录用户当负责人** ⇒ 拿不到用户 ⇒ **一条都不建**（弹窗里明确提示）。
- ⚠️ **建风险时不传 `score`**（PRD §6.5 / INV-08 ⇒ 由后端按 概率 × 影响 算）⇒ 展示层要这个数 ⇒ 走 `computeRiskScore`（**只给人看**）。
- 📌 **范围外的发现（需求人员的合并前确认点）**：仓里 `services/api/pm/risk.ts` 与 `RiskModalForm` 的注释写的是「后端**只存不算**、由前端算好传入」，而 PRD §6.5 / INV-08 写的是「**由后端算**（auto = p × i）」⇒ 两者矛盾 ⇒ 本单按 **PRD / INV-08** 口径办（AI 这条路径**不传** `score`），但**人工新增 / 编辑**那条路径（`RiskModalForm`）仍会带上（**不在本单范围** ⇒ 建议另开一单一起对齐）；⚠️ 另外实查后端（`D:/project/AiAdmin/backend/app/plugin/module_pm_risk/pm_risk/schema.py`）的 `ModulePmRiskCreateSchema.score` 目前是 `Field(default=...)`（**必填**）且该列 **NOT NULL** ⇒ ⇒ **后端那条「自己算 score」的改动落地之前，AI 这条路径的 create 会 422** ⇒ ⇒ 需要后端配合（已在本 PR 正文里写明）。
- ⚠️ **`pm_task/create` 的三列是 NOT NULL**（`reporter_id` / `sort_order` / `created_via_code`）⇒ 与 `TaskModalForm.toCreatePayload` 同一口径。
- ⚠️ **字典 `module_pm_risk_category` 没加载出来时**，分类映射会退回 PRD §6.5 的线上码（五个枚举值）；字典**加载出来**但没有这一类 ⇒ 映射失败 ⇒ 整批不建。
- ⚠️ **`useDictOptions` 有模块级缓存** ⇒ 单测里要 `clearDictOptionsCache()` 做用例隔离。
- ⚠️ **vitest 是浏览器模式**（`vitest-browser-react` + Playwright）⇒ 点击要 `userEvent.click(locator, { force: true })`（跳过「元素稳定」那一闸 ⇒ 机器忙时不会挂死；理由见 `frontend/src/pages/ai/index.test.tsx` 的说明）。
- ⚠️ **工作区的 `node_modules` 是 junction**（接主 checkout 的）⇒ `ai/node_modules` 与 `frontend/node_modules` 都要接；`frontend/src/.umi` 要从主 checkout 拷一份（否则 `tsc` 报 `@umijs/max` 类型缺失）。
- 📌 **范围外的发现**：整仓另有 4 条**同族既有 flaky**（`ProjectTransitionModal` / `PermissionModal` / `AI 对话页` / `ProjectFilterPopover`）⇒ 本单在**未改动的 `origin/main`** 上跑全量单测也会红 ⇒ 与本单无关（PR #533 / #534 在修）。
